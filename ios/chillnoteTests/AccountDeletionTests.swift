import XCTest
import SwiftData
import Supabase
@testable import chillnote

@MainActor
final class AccountDeletionTests: XCTestCase {
    private var tempRoot: URL!
    private var defaultsSuiteName: String!
    private var defaults: UserDefaults!

    func testLegacyRecordingSurvivesContainerChangeAndRequiresOwnership() throws {
        let dir = tempRoot.appendingPathComponent("PendingRecordings", isDirectory: true)
        let manager = RecordingFileManager(userDefaults: defaults, directoryOverride: dir)
        let file = try manager.createRecordingURL(markPending: false)
        try Data("audio".utf8).write(to: file)
        let legacy = "/old/Library/Application Support/PendingRecordings/" + file.lastPathComponent
        let id = UUID()
        defaults.set([legacy, file.path, "../bad"], forKey: "PendingRecordings")
        defaults.set([legacy: id.uuidString], forKey: "PendingRecordingNoteIDs")
        manager.restoreLegacyOwners(for: "b") { _ in false }
        XCTAssertTrue(manager.pendingRecordings(for: "b").isEmpty)
        manager.restoreLegacyOwners(for: "a") { $0 == id }
        XCTAssertEqual(manager.pendingRecordings(for: "a").map(\.fileURL), [file])
        XCTAssertEqual(manager.noteID(for: file), id)
        XCTAssertEqual(defaults.stringArray(forKey: "PendingRecordings"), [file.lastPathComponent])
        manager.clearPendingRecordings(for: "b", matching: [id])
        XCTAssertTrue(FileManager.default.fileExists(atPath: file.path))
        manager.completeRecording(fileURL: file)
        XCTAssertNil(manager.noteID(for: file))
        XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
    }

    func testLegacyAbsoluteOwnerKeyAndRelativePathMigrateSafely() throws {
        let dir = tempRoot.appendingPathComponent("PendingRecordings", isDirectory: true)
        let manager = RecordingFileManager(userDefaults: defaults, directoryOverride: dir)
        let file = try manager.createRecordingURL(markPending: false)
        try Data("audio".utf8).write(to: file)

        let resourceValues = try dir.resourceValues(forKeys: [.isExcludedFromBackupKey])
        XCTAssertEqual(resourceValues.isExcludedFromBackup, true)

        let legacyAbsPath = "/var/mobile/Containers/Data/Application/OLD-UUID/Library/Application Support/PendingRecordings/" + file.lastPathComponent
        let legacyOwnerKey = "pendingRecording.owner." + legacyAbsPath
        defaults.set(["PendingRecordings/" + file.lastPathComponent], forKey: "PendingRecordings")
        defaults.set("user-alpha", forKey: legacyOwnerKey)

        XCTAssertTrue(manager.pendingRecordings(for: "user-beta").isEmpty)
        XCTAssertEqual(manager.pendingRecordings(for: "user-alpha").map(\.fileURL), [file])
        XCTAssertNil(defaults.string(forKey: legacyOwnerKey))
        XCTAssertEqual(defaults.string(forKey: "pendingRecording.owner." + file.lastPathComponent), "user-alpha")
        XCTAssertEqual(defaults.stringArray(forKey: "PendingRecordings"), [file.lastPathComponent])
    }

    override func setUpWithError() throws {
        try super.setUpWithError()
        tempRoot = FileManager.default.temporaryDirectory
            .appendingPathComponent("AccountDeletionTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempRoot, withIntermediateDirectories: true)

        defaultsSuiteName = "AccountDeletionTests.\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: defaultsSuiteName)!
        defaults.removePersistentDomain(forName: defaultsSuiteName)
    }

    override func tearDownWithError() throws {
        if let defaultsSuiteName {
            defaults?.removePersistentDomain(forName: defaultsSuiteName)
        }
        if let tempRoot {
            try? FileManager.default.removeItem(at: tempRoot)
        }
        try super.tearDownWithError()
    }

    func testPurgeDeletedAccountRemovesAllTargetUserLocalDataAndPreservesOtherUser() async throws {
        let deletedUser = "USER-DELETE-1"
        let deletedUserLower = deletedUser.lowercased()
        let survivingUser = "USER-KEEP-2"

        let container = try ModelContainer(
            for: Note.self, Tag.self, ChecklistItem.self,
            configurations: ModelConfiguration(isStoredInMemoryOnly: true)
        )
        let context = container.mainContext

        // 1. Seed note images
        let deletedImageURL = tempRoot.appendingPathComponent("deleted-note-image.png")
        let survivingImageURL = tempRoot.appendingPathComponent("surviving-note-image.png")
        try Data("deleted-img".utf8).write(to: deletedImageURL)
        try Data("keep-img".utf8).write(to: survivingImageURL)

        // 2. Seed SwiftData notes, tags, and checklist items for both accounts
        let deletedTag = Tag(name: "SecretTag", userId: deletedUserLower)
        let survivingTag = Tag(name: "KeepTag", userId: survivingUser)
        context.insert(deletedTag)
        context.insert(survivingTag)

        let deletedNote = Note(
            content: "Private deleted note ![img](\(deletedImageURL.absoluteString))",
            userId: deletedUserLower
        )
        deletedNote.tags = [deletedTag]
        let deletedChecklist = ChecklistItem(text: "Private task", isDone: false, sortOrder: 0, note: deletedNote)
        deletedNote.checklistItems = [deletedChecklist]
        context.insert(deletedNote)

        let survivingNote = Note(
            content: "Surviving account note ![img](\(survivingImageURL.absoluteString))",
            userId: survivingUser
        )
        survivingNote.tags = [survivingTag]
        let survivingChecklist = ChecklistItem(text: "Keep task", isDone: false, sortOrder: 0, note: survivingNote)
        survivingNote.checklistItems = [survivingChecklist]
        context.insert(survivingNote)
        try context.save()

        // 3. Seed FTS search index
        let searchDBURL = tempRoot.appendingPathComponent("search.sqlite")
        let sqliteIndex = SQLiteFTSNotesSearchIndex(databaseURL: searchDBURL)
        let searchIndexer = NotesSearchIndexer(index: sqliteIndex, defaults: defaults)
        try await sqliteIndex.upsert(documents: [
            NoteSearchDocument(
                noteId: deletedNote.id,
                userId: deletedUserLower,
                contentPlain: "Private deleted note",
                tagsPlain: "SecretTag",
                updatedAt: Date().timeIntervalSince1970,
                deletedAt: nil
            ),
            NoteSearchDocument(
                noteId: survivingNote.id,
                userId: survivingUser,
                contentPlain: "Surviving account note",
                tagsPlain: "KeepTag",
                updatedAt: Date().timeIntervalSince1970,
                deletedAt: nil
            )
        ])
        defaults.set(Date().timeIntervalSince1970, forKey: "searchIndex.lastIndexedAt.\(deletedUserLower)")
        defaults.set(Date().timeIntervalSince1970, forKey: "searchIndex.lastIndexedAt.\(survivingUser)")

        // 4. Seed pending recordings
        let recordingsDir = tempRoot.appendingPathComponent("PendingRecordings", isDirectory: true)
        let recordingManager = RecordingFileManager(userDefaults: defaults, directoryOverride: recordingsDir)
        let pendingRecordingURL = try recordingManager.createRecordingURL(ext: "m4a", markPending: true)
        try Data("audio-bytes".utf8).write(to: pendingRecordingURL)
        recordingManager.setNoteID(deletedNote.id, for: pendingRecordingURL)
        let keepURL = try recordingManager.createRecordingURL(ownerUserId: survivingUser)
        recordingManager.setNoteID(survivingNote.id, for: keepURL)
        let unlinkedURL = try recordingManager.createRecordingURL(ownerUserId: deletedUserLower)
        let unknownURL = try recordingManager.createRecordingURL()
        for url in [keepURL, unlinkedURL, unknownURL] {
            try Data("audio".utf8).write(to: url)
        }
        XCTAssertFalse(recordingManager.pendingRecordings(for: deletedUser).contains { $0.fileURL == keepURL })

        // 5. Seed App Group shared imports
        let sharedImportsDir = tempRoot.appendingPathComponent("PendingShareImports", isDirectory: true)
        try FileManager.default.createDirectory(at: sharedImportsDir, withIntermediateDirectories: true)
        let deletedImportFile = sharedImportsDir.appendingPathComponent("deleted-import.json")
        let survivingImportFile = sharedImportsDir.appendingPathComponent("surviving-import.json")
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        try encoder.encode(makePendingImport(userId: deletedUserLower)).write(to: deletedImportFile)
        try encoder.encode(makePendingImport(userId: survivingUser)).write(to: survivingImportFile)

        // 6. Seed legacy NoteConversationArchive
        let conversationsDir = tempRoot.appendingPathComponent("NoteConversations", isDirectory: true)
        let deletedArchive = NoteConversationArchive(userID: deletedUserLower, noteID: deletedNote.id, directory: conversationsDir)
        try FileManager.default.createDirectory(at: deletedArchive.url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("{\"messages\":[]}".utf8).write(to: deletedArchive.url)
        let survivingArchive = NoteConversationArchive(userID: survivingUser, noteID: survivingNote.id, directory: conversationsDir)
        try FileManager.default.createDirectory(at: survivingArchive.url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("{\"messages\":[]}".utf8).write(to: survivingArchive.url)

        // 7. Seed sync checkpoints, hard delete queue, welcome/onboarding, guide, consent, custom recipes, reminders
        UserSyncCheckpointStore.save(
            UserSyncCheckpointState(
                lastSyncAtTimestamp: 12345,
                cursor: "cursor-deleted",
                hasUploadedLocal: true,
                hasCompletedBootstrap: true,
                lastKnownLocalEntityCount: 5
            ),
            for: deletedUserLower,
            defaults: defaults
        )
        UserSyncCheckpointStore.save(
            UserSyncCheckpointState(
                lastSyncAtTimestamp: 99999,
                cursor: "cursor-keep",
                hasUploadedLocal: true,
                hasCompletedBootstrap: true,
                lastKnownLocalEntityCount: 2
            ),
            for: survivingUser,
            defaults: defaults
        )
        defaults.set([deletedUserLower, survivingUser], forKey: "syncCompletedUserIDs")
        defaults.set([deletedUserLower: [deletedNote.id.uuidString], survivingUser: [survivingNote.id.uuidString]], forKey: "syncHardDeleteNotesByUser")
        defaults.set([deletedUserLower: true, survivingUser: true], forKey: "welcomeNoteSeededByUserId")
        defaults.set(true, forKey: "hasSeededWelcomeNote")
        defaults.set([deletedUserLower: true, survivingUser: true], forKey: "onboarding.completedByUserId")
        defaults.set([deletedUserLower: true, survivingUser: true], forKey: "onboarding.introPaywallShownByUserId")
        defaults.set(true, forKey: "onboarding.introViewedOnDevice")

        let firstActionGuide = FirstActionGuideService(defaults: defaults)
        firstActionGuide.configure(userId: deletedUserLower, accountCreatedAt: Date())

        let aiConsent = AIConsentManager(userDefaults: defaults, capture: { _, _ in })
        aiConsent.markAcceptedFromServerIfNeeded()
        XCTAssertTrue(aiConsent.hasAcceptedAIDataConsent)

        let recipeManager = RecipeManager(userDefaults: defaults)
        let customRecipe = recipeManager.addCustomRecipe(
            name: "My Private Skill",
            systemIcon: "sparkles",
            prompt: "Secret prompt", ownerUserId: deletedUserLower
        )
        XCTAssertTrue(recipeManager.customRecipes.contains(where: { $0.id == customRecipe.id }))

        let keepSkill = recipeManager.addCustomRecipe(name: "Keep", systemIcon: "star", prompt: "B", ownerUserId: survivingUser)
        let oldSkill = recipeManager.addCustomRecipe(name: "Legacy", systemIcon: "star", prompt: "old")
        XCTAssertFalse(recipeManager.visibleRecipes(for: deletedUser).contains { $0.id == keepSkill.id })

        let reminderManager = TrialRetentionReminderManager(userDefaults: defaults)
        defaults.set("2026-12-16", forKey: "trialRetentionReminder.lastCreationDayKey")

        let appRating = AppRatingService(defaults: defaults)
        var cleanedExternalUserIds: [String] = []

        let cleaner = AccountLocalDataCleaner(
            modelContainerProvider: { container },
            searchIndexer: searchIndexer,
            recordingFileManager: recordingManager,
            aiConsentManager: aiConsent,
            recipeManager: recipeManager,
            firstActionGuideService: firstActionGuide,
            trialRetentionReminderManager: reminderManager,
            appRatingService: appRating,
            defaults: defaults,
            sharedImportsDirectoryURL: sharedImportsDir,
            noteConversationsDirectoryURL: conversationsDir,
            allowedImageRoots: [tempRoot],
            clearExternalCaches: { cleanedExternalUserIds.append($0) }
        )

        // Execute purge using uppercase userId to verify case-insensitive cleanup
        await cleaner.purgeDeletedAccount(userId: deletedUser)

        // Verify SwiftData
        let remainingNotes = try context.fetch(FetchDescriptor<Note>())
        XCTAssertEqual(remainingNotes.map(\.id), [survivingNote.id])

        let remainingTags = try context.fetch(FetchDescriptor<Tag>())
        XCTAssertEqual(remainingTags.map(\.id), [survivingTag.id])

        let remainingChecklists = try context.fetch(FetchDescriptor<ChecklistItem>())
        XCTAssertEqual(remainingChecklists.map(\.text), ["Keep task"])

        // Verify local note images
        XCTAssertFalse(FileManager.default.fileExists(atPath: deletedImageURL.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: survivingImageURL.path))

        // Verify FTS search index
        let deletedMatches = try await searchIndexer.searchNoteIDs(
            userId: deletedUserLower,
            query: "Private",
            includeDeleted: false,
            offset: 0,
            limit: 10
        )
        XCTAssertTrue(deletedMatches.isEmpty)
        let survivingMatches = try await searchIndexer.searchNoteIDs(
            userId: survivingUser,
            query: "Surviving",
            includeDeleted: false,
            offset: 0,
            limit: 10
        )
        XCTAssertEqual(survivingMatches, [survivingNote.id])
        XCTAssertEqual(defaults.double(forKey: "searchIndex.lastIndexedAt.\(deletedUserLower)"), 0)
        XCTAssertGreaterThan(defaults.double(forKey: "searchIndex.lastIndexedAt.\(survivingUser)"), 0)

        // Verify pending recordings
        XCTAssertFalse(FileManager.default.fileExists(atPath: pendingRecordingURL.path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: unlinkedURL.path))
        XCTAssertEqual(Set(recordingManager.checkForPendingRecordings().map { $0.fileURL.path }), [keepURL.path, unknownURL.path])
        XCTAssertEqual(recordingManager.noteID(for: keepURL), survivingNote.id)
        XCTAssertNil(recordingManager.noteID(for: pendingRecordingURL))

        // Verify App Group shared imports
        XCTAssertFalse(FileManager.default.fileExists(atPath: deletedImportFile.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: survivingImportFile.path))

        // Verify NoteConversationArchive
        XCTAssertFalse(FileManager.default.fileExists(atPath: deletedArchive.url.path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: survivingArchive.url.path))

        // Verify sync checkpoints & hard-delete queue
        XCTAssertEqual(UserSyncCheckpointStore.state(for: deletedUserLower, defaults: defaults).cursor, "")
        XCTAssertEqual(UserSyncCheckpointStore.state(for: survivingUser, defaults: defaults).cursor, "cursor-keep")
        XCTAssertEqual(defaults.stringArray(forKey: "syncCompletedUserIDs"), [survivingUser])
        let remainingHardDeleteMap = defaults.dictionary(forKey: "syncHardDeleteNotesByUser") as? [String: [String]]
        XCTAssertNil(remainingHardDeleteMap?[deletedUserLower])
        XCTAssertEqual(remainingHardDeleteMap?[survivingUser], [survivingNote.id.uuidString])

        // Verify welcome, onboarding (device intro preserved), guide, consent, custom recipes, reminders
        let welcomeMap = defaults.dictionary(forKey: "welcomeNoteSeededByUserId") as? [String: Bool]
        XCTAssertNil(welcomeMap?[deletedUserLower])
        XCTAssertEqual(welcomeMap?[survivingUser], true)
        XCTAssertFalse(defaults.bool(forKey: "hasSeededWelcomeNote"))

        let onboardingMap = defaults.dictionary(forKey: "onboarding.completedByUserId") as? [String: Bool]
        XCTAssertNil(onboardingMap?[deletedUserLower])
        XCTAssertEqual(onboardingMap?[survivingUser], true)
        XCTAssertTrue(defaults.bool(forKey: "onboarding.introViewedOnDevice"))

        XCTAssertEqual(firstActionGuide.stage, .inactive)
        XCTAssertFalse(aiConsent.hasAcceptedAIDataConsent)
        let reopened = RecipeManager(userDefaults: defaults)
        XCTAssertEqual(Set(reopened.customRecipes.map { $0.id }), [keepSkill.id, oldSkill.id])
        XCTAssertFalse(reopened.savedRecipes.contains { $0.id == customRecipe.id })
        XCTAssertTrue(reopened.visibleRecipes(for: survivingUser).contains { $0.id == keepSkill.id })
        XCTAssertFalse(recipeManager.savedRecipes.isEmpty)
        XCTAssertNil(defaults.string(forKey: "trialRetentionReminder.lastCreationDayKey"))
        XCTAssertEqual(cleanedExternalUserIds, [deletedUser])
    }

    func testDeletionRejectsDifferentSessionOrChangedGeneration() {
        let initial = AuthSessionIdentity(userId: "account-a", generation: 1)
        XCTAssertNil(AuthSessionSnapshotResolver.resolve(initial: initial, fetchedUserId: "account-b", token: "token", current: initial))
        XCTAssertNil(AuthSessionSnapshotResolver.resolve(initial: initial, fetchedUserId: "account-a", token: "token",
            current: AuthSessionIdentity(userId: "account-a", generation: 2)))
        XCTAssertNotNil(AuthSessionSnapshotResolver.resolve(initial: initial, fetchedUserId: "ACCOUNT-A", token: "token", current: initial))
    }

    func testAppleAccountIdentityInspectorDetectsAppleAndNonAppleAccounts() {
        let appleViaIdentity = AppleAccountIdentityInspector.inspect(
            identityProviders: ["apple"],
            appleSubs: ["001234.apple.sub"],
            appMetadataProvider: nil,
            appMetadataProviders: []
        )
        XCTAssertTrue(appleViaIdentity.isAppleLinked)
        XCTAssertEqual(appleViaIdentity.expectedAppleSubs, ["001234.apple.sub"])

        let appleViaMetadata = AppleAccountIdentityInspector.inspect(
            identityProviders: [],
            appleSubs: [],
            appMetadataProvider: "apple",
            appMetadataProviders: []
        )
        XCTAssertTrue(appleViaMetadata.isAppleLinked)

        let appleViaProvidersList = AppleAccountIdentityInspector.inspect(
            identityProviders: ["email"],
            appleSubs: [],
            appMetadataProvider: "email",
            appMetadataProviders: ["email", "apple"]
        )
        XCTAssertTrue(appleViaProvidersList.isAppleLinked)

        let googleOnly = AppleAccountIdentityInspector.inspect(
            identityProviders: ["google"],
            appleSubs: [],
            appMetadataProvider: "google",
            appMetadataProviders: ["google"]
        )
        XCTAssertFalse(googleOnly.isAppleLinked)
    }

    func testAccountDeletionRequestBuilderIncludesAppleCodeOnlyWhenProvided() throws {
        let appleRequest = try XCTUnwrap(
            AccountDeletionRequestBuilder.makeRequest(
                baseURLString: "https://api.example.com",
                accessToken: "jwt-token",
                appleAuthorizationCode: "apple-code-123"
            )
        )
        XCTAssertEqual(appleRequest.httpMethod, "DELETE")
        XCTAssertEqual(appleRequest.value(forHTTPHeaderField: "Authorization"), "Bearer jwt-token")
        XCTAssertEqual(appleRequest.value(forHTTPHeaderField: "Content-Type"), "application/json")
        let bodyData = try XCTUnwrap(appleRequest.httpBody)
        let json = try JSONSerialization.jsonObject(with: bodyData) as? [String: String]
        XCTAssertEqual(json?["appleAuthorizationCode"], "apple-code-123")

        let nonAppleRequest = try XCTUnwrap(
            AccountDeletionRequestBuilder.makeRequest(
                baseURLString: "https://api.example.com",
                accessToken: "jwt-token",
                appleAuthorizationCode: nil
            )
        )
        XCTAssertEqual(nonAppleRequest.httpMethod, "DELETE")
        XCTAssertNil(nonAppleRequest.httpBody)

        let revokeErrorData = Data(#"{"code":"ACCOUNT_APPLE_REVOKE_FAILED"}"#.utf8)
        XCTAssertEqual(
            AccountDeletionRequestBuilder.userFacingErrorMessage(from: revokeErrorData),
            AppErrorCode.authAppleRevokeFailed.message
        )
        let mismatchErrorData = Data(#"{"code":"ACCOUNT_APPLE_IDENTITY_MISMATCH"}"#.utf8)
        XCTAssertEqual(
            AccountDeletionRequestBuilder.userFacingErrorMessage(from: mismatchErrorData),
            AppErrorCode.authAppleIdentityMismatch.message
        )
    }

    func testMigratingAuthLocalStorageRemovesFallbackEvenWhenPrimaryThrows() {
        final class FailingPrimaryStorage: AuthLocalStorage {
            struct SampleError: Error {}
            func store(key: String, value: Data) throws {}
            func retrieve(key: String) throws -> Data? { nil }
            func remove(key: String) throws { throw SampleError() }
        }

        final class InMemoryStorage: AuthLocalStorage {
            var values: [String: Data] = [:]
            func store(key: String, value: Data) throws { values[key] = value }
            func retrieve(key: String) throws -> Data? { values[key] }
            func remove(key: String) throws { values.removeValue(forKey: key) }
        }

        let fallback = InMemoryStorage()
        fallback.values["session"] = Data("secret".utf8)
        let storage = MigratingAuthLocalStorage(primary: FailingPrimaryStorage(), fallback: fallback)

        XCTAssertThrowsError(try storage.remove(key: "session"))
        XCTAssertNil(fallback.values["session"])
    }

    private func makePendingImport(userId: String) -> SharedImportQueue.PendingImport {
        SharedImportQueue.PendingImport(
            id: UUID(),
            kind: .linkImport,
            noteText: nil,
            source: .init(
                url: "https://www.tiktok.com/@creator/video/123",
                title: "Clip",
                platformID: "tiktok",
                platformName: "TikTok",
                host: "www.tiktok.com",
                authorName: nil,
                authorHandle: nil
            ),
            importJobId: "job-\(UUID().uuidString)",
            importStatus: "queued",
            createdAt: Date(),
            userId: userId
        )
    }
}
