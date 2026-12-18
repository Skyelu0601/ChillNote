import Foundation
import AVFoundation
import OSLog

extension Notification.Name {
    static let pendingRecordingsDidChange = Notification.Name("PendingRecordingsDidChange")
    /// Posted after a pending recording is successfully saved as a Note.
    /// userInfo key "noteID": UUID of the newly created Note.
    static let pendingRecordingNoteCreated = Notification.Name("PendingRecordingNoteCreated")
}

/// Manages the lifecycle of recording files with crash recovery support
/// Files are stored in a "safe" directory and cleaned up after successful transcription
final class RecordingFileManager {
    static let shared = RecordingFileManager()
    private static let logger = Logger(subsystem: "com.chillnote.app", category: "recording-files")
    
    // MARK: - Constants
    
    private let pendingRecordingsKey = "PendingRecordings"
    /// Maps the container-independent filename → Note UUID string for crash-recovery linking.
    private let pendingNoteIDsKey = "PendingRecordingNoteIDs"
    private let maxFileAgeHours: TimeInterval = 24 * 7
    private let userDefaults: UserDefaults
    private let metadataLock = NSRecursiveLock()
    private let directoryOverride: URL?

    init(
        userDefaults: UserDefaults = .standard,
        directoryOverride: URL? = nil
    ) {
        self.userDefaults = userDefaults
        self.directoryOverride = directoryOverride
    }

    // MARK: - Directory

    /// Directory for pending recordings (Library/Application Support/PendingRecordings)
    /// Not backed up to iCloud, but persists across app launches
    private var pendingRecordingsDirectory: URL {
        get throws {
            let recordingsDir: URL
            if let directoryOverride {
                recordingsDir = directoryOverride
            } else {
                let appSupport = try FileManager.default.url(
                    for: .applicationSupportDirectory,
                    in: .userDomainMask,
                    appropriateFor: nil,
                    create: true
                )
                recordingsDir = appSupport.appendingPathComponent("PendingRecordings", isDirectory: true)
            }

            // Create directory if it doesn't exist
            if !FileManager.default.fileExists(atPath: recordingsDir.path) {
                try FileManager.default.createDirectory(
                    at: recordingsDir,
                    withIntermediateDirectories: true
                )
            }

            var directory = recordingsDir
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? directory.setResourceValues(values)
            return directory
        }
    }
    
    // MARK: - Public API
    
    /// Creates a new recording file URL.
    /// - parameter markPending: whether to immediately add this path to recovery tracking.
    func createRecordingURL(ext: String = "m4a", markPending: Bool = true, ownerUserId: String? = nil) throws -> URL {
        let directory = try pendingRecordingsDirectory
        let fileName = "\(UUID().uuidString)_\(Date().timeIntervalSince1970).\(ext)"
        let fileURL = directory.appendingPathComponent(fileName)
        
        if let ownerUserId, !ownerUserId.isEmpty {
            userDefaults.set(ownerUserId, forKey: ownerKey(fileURL))
        }
        if markPending {
            markAsPending(fileURL: fileURL)
        }
        
        Self.logger.debug("Created recording at \(fileURL.path, privacy: .private)")
        return fileURL
    }

    /// Marks an existing recording file path as pending (for crash recovery).
    func markPending(fileURL: URL) {
        markAsPending(fileURL: fileURL)
    }

    /// Associates a Note ID with a pending recording so it can be found on recovery.
    func setNoteID(_ noteID: UUID, for fileURL: URL) {
        metadataLock.lock()
        defer { metadataLock.unlock() }
        var mapping = noteIDMapping()
        mapping[fileURL.lastPathComponent] = noteID.uuidString
        userDefaults.set(mapping, forKey: pendingNoteIDsKey)
        Self.logger.debug("Linked note \(noteID.uuidString, privacy: .private) to recording \(fileURL.lastPathComponent, privacy: .private)")
    }

    /// Returns the Note ID previously linked to this recording file, if any.
    func noteID(for fileURL: URL) -> UUID? {
        guard let uuidString = noteIDMapping()[fileURL.lastPathComponent] else { return nil }
        return UUID(uuidString: uuidString)
    }
    
    /// Marks a recording as successfully processed and deletes it
    func completeRecording(fileURL: URL) {
        // Remove from pending list
        clearPending(fileURL: fileURL)
        
        // Delete the file
        removeRecordingFile(fileURL, action: "complete")
        Self.logger.debug("Cleaned up recording \(fileURL.lastPathComponent, privacy: .private)")
    }
    
    /// Cancels a recording and deletes it
    func cancelRecording(fileURL: URL) {
        clearPending(fileURL: fileURL)
        removeRecordingFile(fileURL, action: "cancel")
        Self.logger.debug("Cancelled recording \(fileURL.lastPathComponent, privacy: .private)")
    }
    
    /// Checks for any pending recordings from previous sessions (crash recovery)
    func checkForPendingRecordings() -> [PendingRecording] {
        guard let directory = try? pendingRecordingsDirectory else { return [] }
        let pendingPaths = pendingNames()
        var validRecordings: [PendingRecording] = []
        
        for name in pendingPaths {
            let url = directory.appendingPathComponent(name)
            let path = url.path

            guard FileManager.default.fileExists(atPath: path) else {
                Self.logger.debug("Pending recording no longer exists: \(url.lastPathComponent, privacy: .private)")
                continue
            }

            do {
                let attributes = try FileManager.default.attributesOfItem(atPath: path)
                guard attributes[.type] as? FileAttributeType == .typeRegular,
                      let creationDate = attributes[.creationDate] as? Date else {
                    Self.logger.warning("Pending recording has no creation date: \(url.lastPathComponent, privacy: .private)")
                    continue
                }

                validRecordings.append(PendingRecording(
                    fileURL: url,
                    createdAt: creationDate,
                    duration: recordingDuration(for: url) ?? 0
                ))
            } catch {
                Self.logger.error("Unable to read pending recording attributes: \(error.localizedDescription, privacy: .public)")
            }
        }
        
        return validRecordings
    }

    func isOwned(_ file: URL, by userId: String) -> Bool {
        guard !userId.isEmpty, let owner = ownerUserId(for: file) else { return false }
        return owner.caseInsensitiveCompare(userId) == .orderedSame
    }

    // Only an existing note belonging to this account can identify an unowned legacy file.
    func restoreLegacyOwners(for userId: String, ownsNote: (UUID) -> Bool) {
        guard !userId.isEmpty, let directory = try? pendingRecordingsDirectory else { return }
        let links = noteIDMapping()
        for name in pendingNames() {
            let file = directory.appendingPathComponent(name)
            guard ownerUserId(for: file) == nil,
                  let value = links[name], let id = UUID(uuidString: value), ownsNote(id) else { continue }
            metadataLock.withLock {
                if ownerUserId(for: file) == nil, noteID(for: file) == id {
                    userDefaults.set(userId, forKey: ownerKey(file))
                }
            }
        }
    }

    /// Returns current pending recordings after cleanup, with optional filtering and sorting.
    func pendingRecordings(for userId: String, excludingPath: String? = nil, sortedByNewest: Bool = false) -> [PendingRecording] {
        cleanupOldRecordings()

        var pending = checkForPendingRecordings().filter {
            isOwned($0.fileURL, by: userId)
        }

        if let excludingPath {
            pending.removeAll { $0.fileURL.path == excludingPath }
        }

        if sortedByNewest {
            pending.sort { $0.createdAt > $1.createdAt }
        }

        return pending
    }
    
    /// Clean up old recordings (older than maxFileAgeHours)
    func cleanupOldRecordings() {
        let directory: URL
        do {
            directory = try pendingRecordingsDirectory
        } catch {
            Self.logger.error("Unable to resolve pending recordings directory: \(error.localizedDescription, privacy: .public)")
            return
        }
        
        let fileManager = FileManager.default
        let files: [URL]
        do {
            files = try fileManager.contentsOfDirectory(
                at: directory,
                includingPropertiesForKeys: [.creationDateKey],
                options: [.skipsHiddenFiles]
            )
        } catch {
            Self.logger.error("Unable to list pending recordings: \(error.localizedDescription, privacy: .public)")
            return
        }
        
        let now = Date()
        var cleanedCount = 0
        
        for fileURL in files {
            let attributes: [FileAttributeKey: Any]
            do {
                attributes = try fileManager.attributesOfItem(atPath: fileURL.path)
            } catch {
                Self.logger.error("Unable to read recording attributes during cleanup: \(error.localizedDescription, privacy: .public)")
                continue
            }

            guard let creationDate = attributes[.creationDate] as? Date else {
                Self.logger.warning("Recording has no creation date during cleanup: \(fileURL.lastPathComponent, privacy: .private)")
                continue
            }
            
            let ageInHours = now.timeIntervalSince(creationDate) / 3600
            
            if ageInHours > maxFileAgeHours {
                removeRecordingFile(fileURL, action: "cleanup")
                clearPending(fileURL: fileURL)
                cleanedCount += 1
                Self.logger.debug("Cleaned up old recording \(fileURL.lastPathComponent, privacy: .private)")
            }
        }
        
        if cleanedCount > 0 {
            Self.logger.info("Cleaned up \(cleanedCount, privacy: .public) old recordings")
        }
    }

    private static let ownerKeyPrefix = "pendingRecording.owner."

    private func ownerKey(_ file: URL) -> String {
        Self.ownerKeyPrefix + file.lastPathComponent
    }

    private func ownerUserId(for file: URL) -> String? {
        metadataLock.lock()
        defer { metadataLock.unlock() }
        let canonicalKey = ownerKey(file)
        if let owner = userDefaults.string(forKey: canonicalKey), !owner.isEmpty {
            return owner
        }
        let targetName = file.lastPathComponent
        guard !targetName.isEmpty else { return nil }
        for (key, value) in userDefaults.dictionaryRepresentation() {
            guard key.hasPrefix(Self.ownerKeyPrefix), key != canonicalKey,
                  let owner = value as? String, !owner.isEmpty else { continue }
            let storedPath = String(key.dropFirst(Self.ownerKeyPrefix.count))
            if recordingName(storedPath) == targetName {
                userDefaults.set(owner, forKey: canonicalKey)
                userDefaults.removeObject(forKey: key)
                return owner
            }
        }
        return nil
    }

    func clearPendingRecordings(for userId: String, matching noteIDs: Set<UUID>) {
        guard !userId.isEmpty, let directory = try? pendingRecordingsDirectory else { return }
        let paths = pendingNames()
        let links = noteIDMapping()
        for path in Set(paths).union(links.keys) {
            let file = directory.appendingPathComponent(path)
            // Older recordings have no owner. Only a link to a deleted note proves ownership.
            if let owner = ownerUserId(for: file) {
                guard owner.caseInsensitiveCompare(userId) == .orderedSame else { continue }
            } else {
                guard let id = noteID(for: file), noteIDs.contains(id) else { continue }
            }
            removeRecordingFile(file, action: "account_deletion")
            if !FileManager.default.fileExists(atPath: file.path) { clearPending(fileURL: file) }
        }
    }

    // MARK: - Private Helpers
    
    private func markAsPending(fileURL: URL) {
        metadataLock.lock()
        defer { metadataLock.unlock() }
        var pending = pendingNames()
        let path = fileURL.lastPathComponent
        
        if !pending.contains(path) {
            pending.append(path)
            userDefaults.set(pending, forKey: pendingRecordingsKey)
            Self.logger.debug("Marked recording as pending \(fileURL.lastPathComponent, privacy: .private)")
            NotificationCenter.default.post(name: .pendingRecordingsDidChange, object: nil)
        }
    }
    
    private func clearPending(fileURL: URL) {
        metadataLock.lock()
        defer { metadataLock.unlock() }
        var pending = pendingNames()
        let path = fileURL.lastPathComponent
        
        userDefaults.removeObject(forKey: ownerKey(fileURL))
        for key in userDefaults.dictionaryRepresentation().keys where key.hasPrefix(Self.ownerKeyPrefix) {
            let storedPath = String(key.dropFirst(Self.ownerKeyPrefix.count))
            if recordingName(storedPath) == path {
                userDefaults.removeObject(forKey: key)
            }
        }
        if pending.contains(path) || noteIDMapping()[path] != nil {
            pending.removeAll { $0 == path }
            userDefaults.set(pending, forKey: pendingRecordingsKey)

            // Also remove the noteID link
            var mapping = noteIDMapping()
            mapping.removeValue(forKey: path)
            userDefaults.set(mapping, forKey: pendingNoteIDsKey)

            Self.logger.debug("Cleared pending recording \(fileURL.lastPathComponent, privacy: .private)")
            NotificationCenter.default.post(name: .pendingRecordingsDidChange, object: nil)
        }
    }

    // Rebase old absolute or relative PendingRecordings paths without touching anything outside our directory.
    private func recordingName(_ value: String) -> String? {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !trimmed.contains("..") else { return nil }
        let name = (trimmed as NSString).lastPathComponent
        guard !name.isEmpty, ![".", "..", "/"].contains(name) else { return nil }
        let parent = (trimmed as NSString).deletingLastPathComponent
        let isAllowedLocation = trimmed == name
            || parent == "PendingRecordings"
            || (trimmed.hasPrefix("/") && parent.hasSuffix("/PendingRecordings"))
        return isAllowedLocation ? name : nil
    }

    private func pendingNames() -> [String] {
        metadataLock.lock()
        defer { metadataLock.unlock() }
        let stored = userDefaults.stringArray(forKey: pendingRecordingsKey) ?? []
        var seen = Set<String>()
        let names = stored.compactMap(recordingName).filter { seen.insert($0).inserted }
        if names != stored { userDefaults.set(names, forKey: pendingRecordingsKey) }
        return names
    }

    private func noteIDMapping() -> [String: String] {
        metadataLock.lock()
        defer { metadataLock.unlock() }
        let stored = userDefaults.dictionary(forKey: pendingNoteIDsKey) as? [String: String] ?? [:]
        var links: [String: String] = [:]
        for (path, id) in stored {
            guard let name = recordingName(path) else { continue }
            links[name] = stored[name] ?? id
        }
        if links != stored { userDefaults.set(links, forKey: pendingNoteIDsKey) }
        return links
    }

    private func removeRecordingFile(_ fileURL: URL, action: String) {
        do {
            try FileManager.default.removeItem(at: fileURL)
        } catch CocoaError.fileNoSuchFile {
            Self.logger.debug("Recording already removed during \(action, privacy: .public): \(fileURL.lastPathComponent, privacy: .private)")
        } catch {
            Self.logger.error("Failed to remove recording during \(action, privacy: .public): \(error.localizedDescription, privacy: .public)")
        }
    }

    private func recordingDuration(for fileURL: URL) -> TimeInterval? {
        guard let audioPlayer = try? AVAudioPlayer(contentsOf: fileURL) else {
            return nil
        }
        let seconds = audioPlayer.duration
        guard seconds.isFinite, seconds > 0 else { return nil }
        return seconds
    }
}

// MARK: - Data Types

struct PendingRecording: Identifiable {
    let id = UUID()
    let fileURL: URL
    let createdAt: Date
    let duration: TimeInterval
    
    var fileName: String {
        fileURL.lastPathComponent
    }
    
    var durationText: String {
        let totalSeconds = max(0, Int(duration.rounded()))
        let minutes = totalSeconds / 60
        let seconds = totalSeconds % 60
        return String(format: "%d:%02d", minutes, seconds)
    }
}
