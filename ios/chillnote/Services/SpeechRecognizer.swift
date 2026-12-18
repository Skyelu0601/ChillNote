import Foundation
import AVFoundation
import UIKit
import OSLog

struct TranscriptionEvent: Identifiable, Equatable {
    enum Result: Equatable {
        case success(String)
        case failure(reason: TranscriptionFailureReason, message: String)
    }

    let id: UUID
    let fileURL: URL
    let result: Result
    let createdAt: Date
}

enum TranscriptionFailureReason: Equatable {
    case networkUnavailable
    case timeout
    case authenticationRequired
    case serviceUnavailable
    case serviceConfiguration
    case quotaReached
    case audioEmpty
    case localFileIssue
    case unknown
}

@MainActor
final class SpeechRecognizer: NSObject, ObservableObject {
    private static let logger = Logger(subsystem: "com.chillnote.app", category: "speech")
    static let maxRecordingDuration: TimeInterval = 10 * 60

    // MARK: - Types
    
    enum RecordingState: Equatable {
        case idle
        case recording
        case processing
        case error(String)
    }
    
    enum StopReason: Equatable {
        case user
        case finished
        case interruption
        case error(String)
        case cancelled
    }

    private enum RecordingStartup {
        case idle
        case starting
        case cancelled
    }
    
    // MARK: - Published Properties
    
    @Published var transcript: String = ""
    @Published var permissionGranted: Bool = false
    @Published var recordingState: RecordingState = .idle
    @Published var recordingStartTime: Date?
    @Published private(set) var completedTranscriptions: [TranscriptionEvent] = []
    @Published private(set) var processingQueueCount: Int = 0
    @Published private(set) var activeTranscriptionFilePaths: Set<String> = []
    
    // MARK: - Private Properties
    
    private var audioRecorder: AVAudioRecorder?
    private var audioFileURL: URL?
    private var transcriptionCountUsageByFilePath: [String: Bool] = [:]
    private var analyticsOperationIDsByFilePath: [String: String] = [:]
    private var analyticsTranscriptionStartedAt: [UUID: Date] = [:]
    private var recordingStartup = RecordingStartup.idle
    private var isStopping = false
    private var activeTranscriptionJobIDs: Set<UUID> = []
    private var maxDurationTask: Task<Void, Never>?
    private let maxAudioBytes = 25 * 1024 * 1024 // 25MB limit (plenty for M4A)
    private let fileManager = RecordingFileManager.shared
    
    // MARK: - Computed Properties
    
    var isRecording: Bool {
        recordingState == .recording
    }

    var isStartingRecording: Bool {
        recordingStartup != .idle
    }

    var isProcessing: Bool {
        processingQueueCount > 0
    }
    
    func getCurrentAudioFileURL() -> URL? {
        return audioFileURL
    }

    func analyticsOperationID(for fileURL: URL) -> String? {
        analyticsOperationIDsByFilePath[fileURL.path]
    }
    
    // MARK: - Initialization
    
    override init() {
        super.init()
        checkPermissions()
        setupNotifications()
    }
    
    deinit {
        maxDurationTask?.cancel()
        NotificationCenter.default.removeObserver(self)
    }
    
    // MARK: - Setup
    
    private func setupNotifications() {
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAudioSessionInterruption),
            name: AVAudioSession.interruptionNotification,
            object: AVAudioSession.sharedInstance()
        )

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAppDidBecomeActive),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )
    }
    
    // MARK: - Permissions
    
    func checkPermissions() {
        if #available(iOS 17.0, *) {
            AVAudioApplication.requestRecordPermission { [weak self] allowed in
                // Use DispatchQueue to avoid publishing changes during view updates
                DispatchQueue.main.async {
                    self?.permissionGranted = allowed
                }
            }
        } else {
            AVAudioSession.sharedInstance().requestRecordPermission { [weak self] allowed in
                // Use DispatchQueue to avoid publishing changes during view updates
                DispatchQueue.main.async {
                    self?.permissionGranted = allowed
                }
            }
        }
    }
    
    // MARK: - Recording Control
    
    /// Call this after successfully saving the transcription to clean up the recording file
    func completeRecording() {
        guard let fileURL = audioFileURL else { return }
        completeRecording(fileURL: fileURL)
    }

    /// Complete and clean up a specific recording file.
    func completeRecording(fileURL: URL) {
        fileManager.completeRecording(fileURL: fileURL)
        transcriptionCountUsageByFilePath.removeValue(forKey: fileURL.path)
        analyticsOperationIDsByFilePath.removeValue(forKey: fileURL.path)
        if audioFileURL?.path == fileURL.path {
            audioFileURL = nil
        }
    }

    func consumeCompletedTranscription(eventID: UUID) {
        completedTranscriptions.removeAll { $0.id == eventID }
    }
    
    func startRecording(countsTowardQuota: Bool = true) async {
        guard !Task.isCancelled else { return }
        Self.logger.debug("Starting recording")
        ProductAnalytics.shared.capture("recording_requested", properties: ["entry_point": "home_voice"])
        
        // Validation
        guard permissionGranted else {
            ProductAnalytics.shared.capture("recording_blocked", properties: ["error_code": "microphone_permission"])
            checkPermissions()
            setError(L10n.text("speech_recognizer.error.microphone_permission_required"))
            return
        }
        
        guard !isRecording, !isStartingRecording else {
            Self.logger.debug("Start recording ignored because recorder is already active")
            return
        }

        recordingStartup = .starting
        defer { recordingStartup = .idle }
        
        // Reset state
        let shouldClearTranscript = !transcript.isEmpty

        do {
            let inputAvailable = try await Self.configureRecordingAudioSession()
            guard recordingStartup == .starting, !Task.isCancelled else {
                cleanupRecordingSession()
                return
            }
            guard inputAvailable else {
                throw NSError(
                    domain: "SpeechRecognizer",
                    code: 10,
                    userInfo: [NSLocalizedDescriptionKey: L10n.text("speech_recognizer.error.no_microphone_available")]
                )
            }
            try startRecordingInternal()
            if let path = audioFileURL?.path {
                transcriptionCountUsageByFilePath[path] = countsTowardQuota
                let operationID = UUID().uuidString.lowercased()
                analyticsOperationIDsByFilePath[path] = operationID
                ProductAnalytics.shared.capture("recording_started", properties: [
                    "operation_id": operationID,
                    "entry_point": "home_voice"
                ])
            }
            recordingState = .recording
            recordingStartTime = Date()
            maxDurationTask?.cancel()
            maxDurationTask = Task { [weak self] in
                try? await Task.sleep(for: .seconds(Self.maxRecordingDuration))
                guard !Task.isCancelled else { return }
                self?.stopRecording(reason: .finished)
            }
            if shouldClearTranscript {
                transcript = ""
            }
            Self.logger.debug("Recording started successfully")
        } catch {
            guard recordingStartup == .starting, !Task.isCancelled else {
                cleanupRecordingSession()
                return
            }
            ProductAnalytics.shared.capture("recording_blocked", properties: ["error_code": "recorder_start_failed"])
            Self.logger.error("Recording failed: \(self.describeError(error), privacy: .public)")
            Self.logger.debug("Audio session snapshot: \(self.debugAudioSessionSnapshot(), privacy: .private)")
            cleanupRecordingSession()
            setError(
                L10n.text("speech_recognizer.error.failed_to_start_recording", error.localizedDescription)
            )
        }
    }

    @discardableResult
    func startRecordingIfPermitted(countsTowardQuota: Bool = true) async -> Bool {
        let hasConsent = await AIConsentManager.shared.ensureConsentIfNeeded(for: .audio)
        guard hasConsent, !Task.isCancelled else { return false }
        await startRecording(countsTowardQuota: countsTowardQuota)
        return true
    }

    /// Retry transcribing the existing audio file without re-recording
    /// Useful for network errors or timeouts
    func retryTranscription() {
        if let fileURL = audioFileURL {
            retryTranscription(fileURL: fileURL)
            return
        }

        if let failedFileURL = completedTranscriptions.last(where: {
            if case .failure = $0.result { return true }
            return false
        })?.fileURL {
            retryTranscription(fileURL: failedFileURL)
            return
        }

        setError(L10n.text("speech_recognizer.error.no_recording_to_retry"))
    }

    func retryTranscription(fileURL: URL) {
        Self.logger.debug("Retrying transcription for \(fileURL.lastPathComponent, privacy: .private)")
        scheduleTranscription(for: fileURL)
    }

    /// Dismisses the current error state without deleting the recording file.
    /// The recording file remains in the pending recordings list for later recovery
    /// via Settings → Pending Recordings.
    func dismissError() {
        guard case .error = recordingState else { return }
        // Detach the file URL so it becomes a standalone pending recording
        audioFileURL = nil
        recordingState = activeTranscriptionJobIDs.isEmpty ? .idle : .processing
        Self.logger.debug("Recording error dismissed; pending recording preserved")
    }
    
    func stopRecording(reason: StopReason = .user) {
        Self.logger.debug("Stopping recording, reason: \(String(describing: reason), privacy: .public)")

        if isStartingRecording {
            recordingStartup = .cancelled
            return
        }
        
        guard !isStopping else { return }
        isStopping = true
        
        let fileURL = audioFileURL
        let recordedDuration = recordingStartTime.map { Date().timeIntervalSince($0) }

        maxDurationTask?.cancel()
        maxDurationTask = nil

        audioRecorder?.stop()
        audioRecorder = nil
        cleanupRecordingSession()
        recordingStartTime = nil

        isStopping = false

        if recordingState == .recording {
            recordingState = activeTranscriptionJobIDs.isEmpty ? .idle : .processing
        }
        
        // Handle different stop reasons
        switch reason {
        case .cancelled:
            if let fileURL {
                ProductAnalytics.shared.capture("recording_cancelled", properties: [
                    "operation_id": analyticsOperationIDsByFilePath[fileURL.path] ?? "unknown"
                ])
            }
            // Clean up the cancelled recording
            if let fileURL = fileURL {
                fileManager.cancelRecording(fileURL: fileURL)
                transcriptionCountUsageByFilePath.removeValue(forKey: fileURL.path)
                audioFileURL = nil
            }
            refreshRecordingStateAfterBackgroundWork()
            return
            
        case .interruption:
            // CRITICAL FIX: Save recording on interruption instead of deleting
            Self.logger.info("Recording interrupted; keeping file for processing")
            break // Fall through to processing logic
            
        case .error(let message):
            setError(message)
            // If we have a valid file url, we might want to try to keep it as a pending recording
            // instead of deleting it immediately, depending on the error severity.
            // For now, if it's a recording error, it might be corrupt, but let's be safe.
            if let fileURL = fileURL {
                 // Check if file exists and has data
                 if let attr = try? FileManager.default.attributesOfItem(atPath: fileURL.path),
                    let size = attr[.size] as? Int, size > 1024 {
                     Self.logger.info("Recording error left a valid file; keeping it for recovery")
                 } else {
                     fileManager.cancelRecording(fileURL: fileURL)
                     transcriptionCountUsageByFilePath.removeValue(forKey: fileURL.path)
                     audioFileURL = nil
                 }
            }
            return
            
        case .user, .finished:
            if let fileURL {
                var properties: [String: Any] = [
                    "operation_id": analyticsOperationIDsByFilePath[fileURL.path] ?? "unknown",
                    "stop_reason": reason == .user ? "user" : "max_duration"
                ]
                if let recordedDuration { properties["duration_seconds"] = Int(recordedDuration) }
                ProductAnalytics.shared.capture("recording_stopped", properties: properties)
            }
            break
        }
        
        guard let fileURL else {
            refreshRecordingStateAfterBackgroundWork()
            return
        }

        // Give the OS a moment to flush the final audio chunks to disk.
        scheduleTranscription(for: fileURL, initialDelayNanoseconds: 150_000_000)
    }
    
    // MARK: - Transcription
    
    private func transcribeAudio(jobID: UUID, fileURL: URL) async {
        Self.logger.debug("Starting transcription")
        defer {
            finishTranscriptionJob(jobID, filePath: fileURL.path)
        }

        // Validate file
        guard let fileSize = try? FileManager.default.attributesOfItem(atPath: fileURL.path)[.size] as? NSNumber else {
            // Only discard if we truly can't read it
            discardUnusableRecording(fileURL: fileURL)
            publishFailureEvent(
                fileURL: fileURL,
                reason: .localFileIssue,
                message: L10n.text("speech_recognizer.error.could_not_read_audio_file")
            )
            return
        }
        
        let size = fileSize.intValue
        
        if size < 512 {
            discardUnusableRecording(fileURL: fileURL)
            publishFailureEvent(
                fileURL: fileURL,
                reason: .audioEmpty,
                message: L10n.text("speech_recognizer.error.no_audio_captured")
            )
            return
        }
        
        // WARNING: File is huge. We still try to process it,
        // but it might fail at the API level. Better than deleting user data.
        if size > maxAudioBytes {
            Self.logger.warning("Audio file is large (\(size, privacy: .public) bytes); attempting transcription anyway")
        }
        
        Self.logger.debug("Audio file size: \(size, privacy: .public) bytes")
        
        // Transcribe using Gemini
        do {
            let countUsage = transcriptionCountUsageByFilePath[fileURL.path] ?? true
            let text = try await withTimeout(seconds: 300) {
                try await GeminiService.shared.transcribeAudio(
                    audioFileURL: fileURL,
                    countUsage: countUsage
                )
            }
            
            Self.logger.debug("Transcription complete")
            var analyticsProperties: [String: Any] = [
                "operation_id": analyticsOperationIDsByFilePath[fileURL.path] ?? "unknown",
                "attempt_id": jobID.uuidString.lowercased()
            ]
            if let startedAt = analyticsTranscriptionStartedAt[jobID] {
                analyticsProperties["latency_ms"] = Int(Date().timeIntervalSince(startedAt) * 1_000)
            }
            ProductAnalytics.shared.capture("audio_transcription_completed", properties: analyticsProperties)
            
            transcript = text.trimmingCharacters(in: .whitespacesAndNewlines)
            completedTranscriptions.append(
                TranscriptionEvent(
                    id: UUID(),
                    fileURL: fileURL,
                    result: .success(transcript),
                    createdAt: Date()
                )
            )
            
        } catch is TimeoutError {
            publishFailureEvent(
                fileURL: fileURL,
                reason: .timeout,
                message: L10n.text("speech_recognizer.error.transcription_timed_out")
            )
            
        } catch let error as GeminiError {
            guard ClientFailureAnalytics.ai(error).outcome != "cancelled" else { return }
            let reason: TranscriptionFailureReason
            switch error {
            case .networkError:
                reason = .networkUnavailable
            case .missingAPIKey, .invalidURL:
                reason = .serviceConfiguration
            case .invalidResponse:
                reason = .serviceUnavailable
            case .apiError(let apiMessage):
                reason = classifyAPIErrorMessage(apiMessage)
            case .consentDeclined:
                // Keep the recording available for a later consented retry.
                return
            case .authenticationRequired:
                reason = .authenticationRequired
            case .httpError(let status):
                reason = status == 401 ? .authenticationRequired : .serviceUnavailable
            case .insufficientCredits:
                reason = .quotaReached
            case .rateLimited:
                reason = .serviceUnavailable
            }
            publishFailureEvent(fileURL: fileURL, reason: reason, message: message(for: error))
            
        } catch is CancellationError {
            return
        } catch {
            publishFailureEvent(
                fileURL: fileURL,
                reason: .unknown,
                message: L10n.text("speech_recognizer.error.transcription_failed", error.localizedDescription)
            )
        }
    }
    
    // MARK: - Error Handling

    private func message(for error: GeminiError) -> String {
        switch error {
        case .missingAPIKey:
            return L10n.text("speech_recognizer.error.service_key_not_configured")
        case .apiError(let apiMessage):
            return L10n.text("speech_recognizer.error.service_error", apiMessage)
        case .networkError(let networkError):
            return L10n.text("speech_recognizer.error.network_error", networkError.localizedDescription)
        case .invalidResponse:
            return L10n.text("speech_recognizer.error.invalid_response")
        case .invalidURL:
            return L10n.text("speech_recognizer.error.invalid_configuration_url")
        case .consentDeclined:
            return L10n.text("speech_recognizer.error.ai_permission_not_granted")
        case .insufficientCredits:
            return L10n.text("error.recording.pending.quota_reached")
        case .rateLimited:
            return L10n.text("auth.login.error.too_many_requests")
        case .authenticationRequired, .httpError:
            return error.localizedDescription
        }
    }
    
    private func setError(_ message: String) {
        Self.logger.error("Recording error: \(message, privacy: .public)")
        recordingState = .error(message)
    }

    private func publishFailureEvent(fileURL: URL, reason: TranscriptionFailureReason, message: String) {
        ProductAnalytics.shared.capture("audio_transcription_failed", properties: [
            "operation_id": analyticsOperationIDsByFilePath[fileURL.path] ?? "unknown",
            "error_code": reason.analyticsCode
        ])
        completedTranscriptions.append(
            TranscriptionEvent(
                id: UUID(),
                fileURL: fileURL,
                result: .failure(reason: reason, message: message),
                createdAt: Date()
            )
        )
        if recordingState != .recording {
            setError(message)
        }
    }

    private func classifyAPIErrorMessage(_ message: String) -> TranscriptionFailureReason {
        let lowered = message.lowercased()
        if lowered.contains("network error") {
            return .networkUnavailable
        }
        if lowered.contains("timed out") || lowered.contains("timeout") || lowered.contains("504") {
            return .timeout
        }
        if lowered.contains("sign in required")
            || lowered.contains("missing token")
            || lowered.contains("invalid token")
            || lowered.contains("unauthorized")
            || lowered.contains("session expired")
            || lowered.contains("auth") {
            return .authenticationRequired
        }
        if lowered.contains("daily free voice limit reached")
            || lowered.contains("daily voice limit reached")
            || lowered.contains("too many requests")
            || lowered.contains("rate limit")
            || lowered.contains("quota")
            || lowered.contains("429") {
            return .quotaReached
        }
        if lowered.contains("service key")
            || lowered.contains("api key")
            || lowered.contains("not configured")
            || lowered.contains("invalid configuration") {
            return .serviceConfiguration
        }
        if lowered.contains("no audio captured")
            || lowered.contains("audio empty")
            || lowered.contains("transcription result was empty")
            || TranscriptionContentValidator.looksLikeProviderEmptyResponse(lowered) {
            return .audioEmpty
        }
        if lowered.contains("provider error")
            || lowered.contains("internal server error")
            || lowered.contains("status code: 5")
            || lowered.contains("500")
            || lowered.contains("502")
            || lowered.contains("503") {
            return .serviceUnavailable
        }
        return .unknown
    }

    private func discardUnusableRecording(fileURL: URL) {
        fileManager.cancelRecording(fileURL: fileURL)
        transcriptionCountUsageByFilePath.removeValue(forKey: fileURL.path)
        if audioFileURL?.path == fileURL.path {
            audioFileURL = nil
        }
    }

    private func scheduleTranscription(for fileURL: URL, initialDelayNanoseconds: UInt64 = 0) {
        let jobID = UUID()
        analyticsTranscriptionStartedAt[jobID] = Date()
        ProductAnalytics.shared.capture("audio_transcription_started", properties: [
            "operation_id": analyticsOperationIDsByFilePath[fileURL.path] ?? "unknown",
            "attempt_id": jobID.uuidString.lowercased()
        ])
        activeTranscriptionJobIDs.insert(jobID)
        activeTranscriptionFilePaths.insert(fileURL.path)
        processingQueueCount = activeTranscriptionJobIDs.count
        if recordingState != .recording {
            recordingState = .processing
        }

        Task { [weak self] in
            guard let self else { return }
            if initialDelayNanoseconds > 0 {
                try? await Task.sleep(nanoseconds: initialDelayNanoseconds)
            }
            await self.transcribeAudio(jobID: jobID, fileURL: fileURL)
        }
    }

    private func finishTranscriptionJob(_ jobID: UUID, filePath: String) {
        analyticsTranscriptionStartedAt.removeValue(forKey: jobID)
        activeTranscriptionJobIDs.remove(jobID)
        activeTranscriptionFilePaths.remove(filePath)
        processingQueueCount = activeTranscriptionJobIDs.count
        refreshRecordingStateAfterBackgroundWork()
    }

    private func refreshRecordingStateAfterBackgroundWork() {
        if recordingState == .recording {
            return
        }
        if case .error = recordingState, activeTranscriptionJobIDs.isEmpty {
            return
        }
        recordingState = activeTranscriptionJobIDs.isEmpty ? .idle : .processing
    }
    
    // MARK: - Timeout Helper
    
    private struct TimeoutError: Error {}
    
    private func withTimeout<T>(
        seconds: TimeInterval,
        operation: @escaping () async throws -> T
    ) async throws -> T {
        try await withThrowingTaskGroup(of: T.self) { group in
            group.addTask {
                try await operation()
            }
            group.addTask {
                try await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
                throw TimeoutError()
            }
            defer { group.cancelAll() }
            return try await group.next()!
        }
    }
    
    // MARK: - Notification Handlers
    
    @objc private func handleAudioSessionInterruption(notification: Notification) {
        guard let info = notification.userInfo,
              let typeValue = info[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: typeValue) else {
            return
        }
        
        if type == .began, isRecording || isStartingRecording {
            stopRecording(reason: .interruption)
        }
    }
    
    

    
    @objc private func handleAppDidBecomeActive() {
        checkPermissions()
    }
}

private extension TranscriptionFailureReason {
    var analyticsCode: String {
        switch self {
        case .networkUnavailable: return "network_unavailable"
        case .timeout: return "timeout"
        case .authenticationRequired: return "authentication_required"
        case .serviceUnavailable: return "service_unavailable"
        case .serviceConfiguration: return "service_configuration"
        case .quotaReached: return "quota_reached"
        case .audioEmpty: return "audio_empty"
        case .localFileIssue: return "local_file_issue"
        case .unknown: return "unknown"
        }
    }
}

// MARK: - Recording Internals

private extension SpeechRecognizer {
    nonisolated static func configureRecordingAudioSession() async throws -> Bool {
        try await AudioSessionQueue.run {
            let audioSession = AVAudioSession.sharedInstance()
            try audioSession.setCategory(
                .playAndRecord,
                mode: .spokenAudio,
                options: [.duckOthers, .defaultToSpeaker]
            )
            try? audioSession.setPreferredInputNumberOfChannels(1)
            // The recorder also sets its own sample rate because this preference is best effort.
            try? audioSession.setPreferredSampleRate(16_000)
            if let builtInMic = audioSession.availableInputs?.first(where: { $0.portType == .builtInMic }) {
                try? audioSession.setPreferredInput(builtInMic)
            }
            try audioSession.setActive(true)
            return audioSession.isInputAvailable
        }
    }

    func startRecordingInternal() throws {
        let fileURL = try makeAudioURL(ext: "m4a")
        Self.logger.debug("Recording to \(fileURL.path, privacy: .private)")
        try? FileManager.default.removeItem(at: fileURL)
        let recorder = try Self.makeRecorder(fileURL: fileURL)
        recorder.delegate = self
        recorder.isMeteringEnabled = true

        guard recorder.prepareToRecord() else {
            throw NSError(
                domain: "SpeechRecognizer",
                code: 11,
                userInfo: [NSLocalizedDescriptionKey: L10n.text("speech_recognizer.error.failed_to_prepare_recorder")]
            )
        }

        guard recorder.record() else {
            throw NSError(
                domain: "SpeechRecognizer",
                code: 12,
                userInfo: [NSLocalizedDescriptionKey: L10n.text("speech_recognizer.error.failed_to_start_recording_short")]
            )
        }

        audioRecorder = recorder
        fileManager.markPending(fileURL: fileURL)
        audioFileURL = fileURL
    }

    func cleanupRecordingSession() {
        AudioSessionQueue.queue.async {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }

    nonisolated static func makeRecorder(fileURL: URL) throws -> AVAudioRecorder {
        // AAC (M4A) compression for much smaller file sizes while maintaining quality.
        let settings: [String: Any] = [
            AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
            AVSampleRateKey: 16_000,
            AVNumberOfChannelsKey: 1,
            AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue
        ]
        return try AVAudioRecorder(url: fileURL, settings: settings)
    }

    func makeAudioURL(ext: String) throws -> URL {
        let ownerUserId = AuthService.shared.confirmedUserId ?? AuthService.shared.currentUserId
        return try fileManager.createRecordingURL(ext: ext, ownerUserId: ownerUserId)
    }
}

// MARK: - AVAudioRecorderDelegate

extension SpeechRecognizer: AVAudioRecorderDelegate {
    nonisolated func audioRecorderEncodeErrorDidOccur(_ recorder: AVAudioRecorder, error: Error?) {
        let message = error?.localizedDescription ?? L10n.text("speech_recognizer.error.unknown_audio_encoder_error")
        Task { @MainActor in
            self.audioRecorder = nil
            if let error {
                Self.logger.error("Recorder encode error: \(self.describeError(error), privacy: .public)")
                Self.logger.debug("Audio session snapshot: \(self.debugAudioSessionSnapshot(), privacy: .private)")
            }
            self.cleanupRecordingSession()
            self.setError(L10n.text("speech_recognizer.error.recording_failed", message))
        }
    }
}

// MARK: - Debug Helpers

private extension SpeechRecognizer {
    func describeError(_ error: Error) -> String {
        let ns = error as NSError
        return "\(type(of: error)) domain=\(ns.domain) code=\(ns.code) desc=\(ns.localizedDescription)"
    }

    func debugAudioSessionSnapshot() -> String {
        let s = AVAudioSession.sharedInstance()

        let recordPermission: String = {
            if #available(iOS 17.0, *) {
                switch AVAudioApplication.shared.recordPermission {
                case .undetermined: return "undetermined"
                case .denied: return "denied"
                case .granted: return "granted"
                @unknown default: return "unknown"
                }
            } else {
                switch s.recordPermission {
                case .undetermined: return "undetermined"
                case .denied: return "denied"
                case .granted: return "granted"
                @unknown default: return "unknown"
                }
            }
        }()

        let routeInputs = s.currentRoute.inputs.map { "\($0.portType.rawValue)(\($0.portName))" }.joined(separator: ", ")
        let routeOutputs = s.currentRoute.outputs.map { "\($0.portType.rawValue)(\($0.portName))" }.joined(separator: ", ")
        let availableInputs = s.availableInputs?.map { "\($0.portType.rawValue)(\($0.portName))" }.joined(separator: ", ") ?? "(nil)"

        return [
            "🔎 AudioSession snapshot:",
            "   recordPermission=\(recordPermission) inputAvailable=\(s.isInputAvailable) otherAudioPlaying=\(s.isOtherAudioPlaying)",
            "   category=\(s.category.rawValue) mode=\(s.mode.rawValue)",
            "   sampleRate=\(String(format: "%.0f", s.sampleRate))Hz ioBuffer=\(String(format: "%.4f", s.ioBufferDuration))s",
            "   routeIn=[\(routeInputs)] routeOut=[\(routeOutputs)]",
            "   availableInputs=[\(availableInputs)]"
        ].joined(separator: "\n")
    }
}
