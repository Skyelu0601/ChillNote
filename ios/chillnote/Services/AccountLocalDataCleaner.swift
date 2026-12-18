import Foundation
import OSLog
import SwiftData

@MainActor
final class AccountLocalDataCleaner {
    static let shared = AccountLocalDataCleaner()

    nonisolated private static let logger = Logger(
        subsystem: "com.chillnote.app",
        category: "account-local-cleaner"
    )

    private let modelContainerProvider: @MainActor () -> ModelContainer?
    private let searchIndexer: NotesSearchIndexer
    private let recordingFileManager: RecordingFileManager
    private let aiConsentManager: AIConsentManager
    private let recipeManager: RecipeManager
    private let firstActionGuideService: FirstActionGuideService
    private let trialRetentionReminderManager: TrialRetentionReminderManager
    private let appRatingService: AppRatingService
    private let defaults: UserDefaults
    private let sharedImportsDirectoryURL: URL?
    private let noteConversationsDirectoryURL: URL?
    private let allowedImageRoots: [URL]
    private let clearExternalCaches: @MainActor (String) -> Void

    init(
        modelContainerProvider: @escaping @MainActor () -> ModelContainer? = { DataService.shared.container },
        searchIndexer: NotesSearchIndexer = .shared,
        recordingFileManager: RecordingFileManager = .shared,
        aiConsentManager: AIConsentManager = .shared,
        recipeManager: RecipeManager = .shared,
        firstActionGuideService: FirstActionGuideService = .shared,
        trialRetentionReminderManager: TrialRetentionReminderManager = .shared,
        appRatingService: AppRatingService = .shared,
        defaults: UserDefaults = .standard,
        sharedImportsDirectoryURL: URL? = nil,
        noteConversationsDirectoryURL: URL? = nil,
        allowedImageRoots: [URL]? = nil,
        clearExternalCaches: (@MainActor (String) -> Void)? = nil
    ) {
        self.modelContainerProvider = modelContainerProvider
        self.searchIndexer = searchIndexer
        self.recordingFileManager = recordingFileManager
        self.aiConsentManager = aiConsentManager
        self.recipeManager = recipeManager
        self.firstActionGuideService = firstActionGuideService
        self.trialRetentionReminderManager = trialRetentionReminderManager
        self.appRatingService = appRatingService
        self.defaults = defaults
        self.sharedImportsDirectoryURL = sharedImportsDirectoryURL
        self.noteConversationsDirectoryURL = noteConversationsDirectoryURL
        self.allowedImageRoots = allowedImageRoots ?? Self.defaultAllowedImageRoots()
        self.clearExternalCaches = clearExternalCaches ?? { userId in
            StoreService.shared.clearCachedUserData(for: userId, defaults: defaults)
            RevenueCatService.shared.clearCachedMigrationFlag(for: userId, defaults: defaults)
            PushNotificationManager.shared.clearLocalRegistration()
            FollowingStore.shared.reset()
        }
    }

    func purgeDeletedAccount(userId: String) async {
        let trimmedUserId = userId.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedUserId.isEmpty else { return }

        var deletedNoteIDs = Set<UUID>()
        purgeSwiftDataAndNoteImages(for: trimmedUserId, deletedNoteIDs: &deletedNoteIDs)
        recordingFileManager.clearPendingRecordings(for: trimmedUserId, matching: deletedNoteIDs)
        await searchIndexer.removeAll(forUserId: trimmedUserId)

        SharedImportQueue.removePendingImports(for: trimmedUserId, directoryURL: sharedImportsDirectoryURL)

        do {
            try NoteConversationArchive.removeAccount(trimmedUserId, directory: noteConversationsDirectoryURL)
        } catch {
            Self.logger.warning("Failed to remove legacy note conversations: \(error.localizedDescription, privacy: .public)")
        }

        UserSyncCheckpointStore.remove(for: trimmedUserId, defaults: defaults)
        HardDeleteQueueStore.removeAll(for: trimmedUserId, defaults: defaults)
        WelcomeNoteFlagStore.clear(for: trimmedUserId, defaults: defaults)
        OnboardingStateStore.clearUserData(for: trimmedUserId, defaults: defaults)
        firstActionGuideService.clearUserData(for: trimmedUserId)
        aiConsentManager.resetConsent()
        recipeManager.clearUserData(for: trimmedUserId)
        trialRetentionReminderManager.clearAllData()
        appRatingService.clearPendingInvitation(for: trimmedUserId)
        clearExternalCaches(trimmedUserId)
    }

    private func purgeSwiftDataAndNoteImages(for userId: String, deletedNoteIDs: inout Set<UUID>) {
        guard let container = modelContainerProvider() else {
            Self.logger.warning("SwiftData container unavailable during account deletion cleanup")
            return
        }

        let context = container.mainContext
        var deletedImageURLs: [URL] = []
        var survivingImageURLs = Set<URL>()

        do {
            let allNotes = try context.fetch(FetchDescriptor<Note>())
            for note in allNotes {
                let imageURLs = NoteImageStorage.markdownImageFileURLs(in: note.content)
                if note.userId.caseInsensitiveCompare(userId) == .orderedSame {
                    deletedNoteIDs.insert(note.id)
                    deletedImageURLs.append(contentsOf: imageURLs)
                    note.tags.removeAll()
                    context.delete(note)
                } else {
                    for url in imageURLs {
                        survivingImageURLs.insert(url.standardizedFileURL)
                    }
                }
            }

            let allTags = try context.fetch(FetchDescriptor<Tag>())
            for tag in allTags where tag.userId.caseInsensitiveCompare(userId) == .orderedSame {
                tag.parent = nil
                tag.children.removeAll()
                tag.notes.removeAll()
                context.delete(tag)
            }

            let allChecklistItems = try context.fetch(FetchDescriptor<ChecklistItem>())
            for item in allChecklistItems {
                if let ownerId = item.note?.userId,
                   ownerId.caseInsensitiveCompare(userId) == .orderedSame {
                    context.delete(item)
                }
            }

            try context.save()
        } catch {
            Self.logger.error("Failed to purge SwiftData records for deleted account: \(error.localizedDescription, privacy: .public)")
            return
        }

        let uniqueCandidateURLs = Set(deletedImageURLs.map(\.standardizedFileURL))
        for fileURL in uniqueCandidateURLs {
            guard !survivingImageURLs.contains(fileURL),
                  isInsideAllowedImageRoot(fileURL) else {
                continue
            }
            do {
                if FileManager.default.fileExists(atPath: fileURL.path) {
                    try FileManager.default.removeItem(at: fileURL)
                }
            } catch {
                Self.logger.warning("Failed to remove note image during account deletion: \(error.localizedDescription, privacy: .public)")
            }
        }
    }

    private func isInsideAllowedImageRoot(_ url: URL) -> Bool {
        let candidatePath = url.standardizedFileURL.path
        return allowedImageRoots.contains { root in
            let rootPath = root.standardizedFileURL.path
            let prefix = rootPath.hasSuffix("/") ? rootPath : rootPath + "/"
            return candidatePath.hasPrefix(prefix)
        }
    }

    private static func defaultAllowedImageRoots() -> [URL] {
        var roots: [URL] = [
            URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true),
            FileManager.default.temporaryDirectory
        ]
        if let appGroupURL = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: SharedImportQueue.appGroupIdentifier
        ) {
            roots.append(appGroupURL)
        }
        return roots
    }
}
