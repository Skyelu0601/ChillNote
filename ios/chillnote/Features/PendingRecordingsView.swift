import SwiftUI
import SwiftData
import AVFoundation
import OSLog

private let pendingRecordingsLogger = Logger(subsystem: "com.chillnote.app", category: "pending-recordings")

// MARK: - Playback Controller

@MainActor
final class PendingRecordingPlaybackController: NSObject, ObservableObject, AVAudioPlayerDelegate {
    @Published private(set) var playingPath: String?

    private var player: AVAudioPlayer?

    func togglePlayback(fileURL: URL) throws {
        let path = fileURL.path
        if playingPath == path {
            stop()
            return
        }

        stop()

        AudioSessionQueue.queue.sync {
            let session = AVAudioSession.sharedInstance()
            try? session.setCategory(.playback, mode: .default, options: [])
            try? session.setActive(true)
        }

        let player = try AVAudioPlayer(contentsOf: fileURL)
        player.delegate = self
        guard player.prepareToPlay() else {
            throw NSError(
                domain: "PendingRecordingPlaybackController",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: L10n.text("pending_recordings.error.unable_to_prepare_playback")]
            )
        }
        guard player.play() else {
            throw NSError(
                domain: "PendingRecordingPlaybackController",
                code: 2,
                userInfo: [NSLocalizedDescriptionKey: L10n.text("pending_recordings.error.unable_to_start_playback")]
            )
        }

        self.player = player
        playingPath = path
    }

    func stop() {
        player?.stop()
        player = nil
        playingPath = nil
    }

    func stopIfPlaying(path: String) {
        guard playingPath == path else { return }
        stop()
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor [weak self] in
            self?.player = nil
            self?.playingPath = nil
        }
    }
}

// MARK: - Inline Home Failed Recording Cards

struct InlinePendingRecordingsSection: View {
    let recordings: [PendingRecording]
    let onRecordingsChanged: () -> Void

    @Environment(\.modelContext) private var modelContext
    @Environment(\.scenePhase) private var scenePhase
    @EnvironmentObject private var authService: AuthService
    @StateObject private var playbackController = PendingRecordingPlaybackController()
    @State private var processingPaths: Set<String> = []
    @State private var alertMessage = ""
    @State private var showAlert = false
    @State private var showSubscription = false

    private var currentUserId: String? {
        authService.currentUserId
    }

    var body: some View {
        LazyVStack(spacing: 12) {
            ForEach(recordings) { recording in
                let path = recording.fileURL.path
                InlineFailedRecordingCard(
                    recording: recording,
                    isPlaying: playbackController.playingPath == path,
                    isRetrying: processingPaths.contains(path),
                    onPlayToggle: { togglePlayback(recording) },
                    onRetry: { retryRecording(recording) },
                    onDelete: { deleteRecording(recording) }
                )
            }
        }
        .padding(.horizontal, 20)
        .onDisappear {
            playbackController.stop()
        }
        .onChange(of: currentUserId) { _, _ in playbackController.stop() }
        .onChange(of: scenePhase) { _, newPhase in
            if newPhase != .active {
                playbackController.stop()
            }
        }
        .alert(L10n.text("transcription.failure.title"), isPresented: $showAlert) {
            Button(L10n.text("common.ok"), role: .cancel) { }
        } message: {
            Text(alertMessage)
        }
        .sheet(isPresented: $showSubscription) {
            SubscriptionView()
        }
    }

    private func togglePlayback(_ recording: PendingRecording) {
        guard let owner = currentUserId, RecordingFileManager.shared.isOwned(recording.fileURL, by: owner) else { return }
        do {
            try playbackController.togglePlayback(fileURL: recording.fileURL)
        } catch {
            alertMessage = VoiceErrorPresentation.userMessage(for: error.localizedDescription)
            showAlert = true
        }
    }

    private func deleteRecording(_ recording: PendingRecording) {
        guard let owner = currentUserId, RecordingFileManager.shared.isOwned(recording.fileURL, by: owner) else { return }
        playbackController.stopIfPlaying(path: recording.fileURL.path)
        let linkedNoteID = RecordingFileManager.shared.noteID(for: recording.fileURL)
        RecordingFileManager.shared.cancelRecording(fileURL: recording.fileURL)
        if let linkedNoteID, let linkedNote = fetchNote(id: linkedNoteID),
           linkedNote.isEmptyNote && linkedNote.deletedAt == nil {
            let noteOwner = linkedNote.userId
            linkedNote.tags.removeAll()
            modelContext.delete(linkedNote)
            if (try? modelContext.save()) != nil {
                HardDeleteQueueStore.enqueue(noteIDs: [linkedNoteID], for: noteOwner)
            }
        }
        onRecordingsChanged()
    }

    private func retryRecording(_ recording: PendingRecording) {
        guard let owner = currentUserId, RecordingFileManager.shared.isOwned(recording.fileURL, by: owner) else { return }
        let path = recording.fileURL.path
        guard !processingPaths.contains(path) else { return }

        playbackController.stopIfPlaying(path: path)
        processingPaths.insert(path)

        Task {
            do {
                let text = try await GeminiService.shared.transcribeAudio(
                    audioFileURL: recording.fileURL,
                    countUsage: false
                )
                let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !trimmed.isEmpty else {
                    throw NSError(
                        domain: "InlinePendingRecordingsSection",
                        code: 3,
                        userInfo: [NSLocalizedDescriptionKey: L10n.text("transcription.failure.empty_result_retry")]
                    )
                }
                let userId = try await MainActor.run { () throws -> String in
                    guard let userId = currentUserId, userId == owner else {
                        throw NSError(
                            domain: "InlinePendingRecordingsSection",
                            code: 4,
                            userInfo: [NSLocalizedDescriptionKey: L10n.text("common.error.sign_in_required")]
                        )
                    }
                    return userId
                }

                await MainActor.run {
                    guard currentUserId == owner, RecordingFileManager.shared.isOwned(recording.fileURL, by: owner) else {
                        processingPaths.remove(path)
                        return
                    }
                    let note: Note
                    if let existingID = RecordingFileManager.shared.noteID(for: recording.fileURL),
                       let existingNote = fetchNote(id: existingID), existingNote.deletedAt == nil, existingNote.isEmptyNote {
                        existingNote.updateContent(trimmed)
                        existingNote.updatedAt = Date()
                        note = existingNote
                    } else {
                        note = Note(content: trimmed, userId: userId)
                        modelContext.insert(note)
                    }
                    do {
                        try modelContext.save()
                    } catch {
                        pendingRecordingsLogger.error("Failed to save retried recording note: \(error.localizedDescription, privacy: .public)")
                        processingPaths.remove(path)
                        alertMessage = L10n.text("pending_recordings.toast.save_failed")
                        showAlert = true
                        return
                    }

                    VoiceProcessingService.shared.processingStates[note.id] = .processing(stage: .refining)
                    Task {
                        _ = await VoiceProcessingService.shared.startProcessing(
                            note: note,
                            rawTranscript: trimmed,
                            context: modelContext
                        )
                    }

                    RecordingFileManager.shared.completeRecording(fileURL: recording.fileURL)
                    processingPaths.remove(path)
                    onRecordingsChanged()
                    NotificationCenter.default.post(
                        name: .pendingRecordingNoteCreated,
                        object: nil,
                        userInfo: ["noteID": note.id]
                    )
                }
            } catch {
                if let geminiError = error as? GeminiError {
                    if case .consentDeclined = geminiError {
                        await MainActor.run {
                            processingPaths.remove(path)
                        }
                        return
                    }
                    if geminiError.isInsufficientCredits {
                        await MainActor.run {
                            processingPaths.remove(path)
                            InsufficientCreditsPromptManager.shared.present(trigger: .voice) {
                                showSubscription = true
                            }
                        }
                        return
                    }
                }
                await MainActor.run {
                    processingPaths.remove(path)
                    alertMessage = VoiceErrorPresentation.userMessage(for: error.localizedDescription)
                    showAlert = true
                }
            }
        }
    }

    private func fetchNote(id: UUID) -> Note? {
        let targetID = id
        let descriptor = FetchDescriptor<Note>(predicate: #Predicate<Note> { $0.id == targetID })
        guard let userId = currentUserId else { return nil }
        return try? modelContext.fetch(descriptor).first { $0.userId == userId }
    }
}

private struct InlineFailedRecordingCard: View {
    let recording: PendingRecording
    let isPlaying: Bool
    let isRetrying: Bool
    let onPlayToggle: () -> Void
    let onRetry: () -> Void
    let onDelete: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Image(systemName: "exclamationmark.triangle.fill")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundColor(.orange)

                Text(VoiceErrorPresentation.transcriptionFailedTitle)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundColor(.textMain)
                    .lineLimit(1)

                Spacer(minLength: 4)

                Text(recording.createdAt.relativeFormatted())
                    .font(.caption)
                    .foregroundColor(.textSub)

                Button(role: .destructive, action: onDelete) {
                    Image(systemName: "trash")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundColor(.textSub.opacity(0.7))
                        .frame(width: 28, height: 28)
                }
                .buttonStyle(.plain)
                .disabled(isRetrying)
                .accessibilityLabel(L10n.text("common.delete"))
            }

            HStack(spacing: 12) {
                Button(action: onPlayToggle) {
                    HStack(spacing: 6) {
                        Image(systemName: isPlaying ? "stop.fill" : "play.fill")
                            .font(.system(size: 12, weight: .semibold))
                        Text(recording.durationText)
                            .font(.system(size: 13, weight: .medium, design: .monospaced))
                    }
                    .foregroundColor(.accentPrimary)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(Color.accentPrimary.opacity(0.10))
                    .clipShape(Capsule())
                }
                .buttonStyle(.plain)
                .disabled(isRetrying)
                .accessibilityLabel(L10n.text(isPlaying ? "pending_recordings.accessibility.stop_playback" : "pending_recordings.accessibility.play_recording"))

                Spacer(minLength: 8)

                Button(action: onRetry) {
                    HStack(spacing: 6) {
                        if isRetrying {
                            ProgressView()
                                .tint(.white)
                                .scaleEffect(0.8)
                        } else {
                            Image(systemName: "arrow.clockwise")
                                .font(.system(size: 12, weight: .semibold))
                        }
                        Text(L10n.text(isRetrying ? "pending_recordings.saving" : "common.retry"))
                            .font(.system(size: 13, weight: .semibold))
                    }
                    .foregroundColor(.white)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 8)
                    .background(Color.accentPrimary)
                    .clipShape(Capsule())
                }
                .buttonStyle(.plain)
                .disabled(isRetrying)
            }
        }
        .padding(16)
        .background(Color.cardBackground)
        .cornerRadius(16)
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(Color.orange.opacity(0.25), lineWidth: 1)
        )
        .shadow(color: Color.shadowColor, radius: 8, y: 4)
    }
}
