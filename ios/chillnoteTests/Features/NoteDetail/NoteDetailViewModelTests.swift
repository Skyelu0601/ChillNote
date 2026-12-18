import XCTest
import SwiftData
@testable import chillnote

@MainActor
final class NoteDetailViewModelTests: XCTestCase {
    private var container: ModelContainer!
    private var context: ModelContext!

    override func setUpWithError() throws {
        let schema = Schema([Note.self, Tag.self, ChecklistItem.self])
        let config = ModelConfiguration(isStoredInMemoryOnly: true)
        container = try ModelContainer(for: schema, configurations: [config])
        context = container.mainContext
    }

    override func tearDownWithError() throws {
        container = nil
        context = nil
    }

    func testUpdateTimestampAndDismissWhenContentChanged() {
        let originalTime = Date(timeIntervalSince1970: 100)
        let updatedTime = Date(timeIntervalSince1970: 200)
        let note = Note(content: "old", userId: "u1")
        note.updatedAt = originalTime
        context.insert(note)

        var didDismiss = false
        var deps = NoteDetailViewModel.Dependencies()
        deps.now = { updatedTime }

        let viewModel = NoteDetailViewModel(note: note, dependencies: deps)
        viewModel.configureForTesting(modelContext: context) {
            didDismiss = true
        }

        note.content = "new"
        viewModel.updateTimestampAndDismiss()

        XCTAssertEqual(note.updatedAt, updatedTime)
        XCTAssertTrue(didDismiss)
    }

    func testCommitPendingEditsSavesWithoutDismissingAndIsIdempotent() throws {
        let originalTime = Date(timeIntervalSince1970: 100)
        let committedTime = Date(timeIntervalSince1970: 200)
        let note = Note(content: "old", userId: "u1")
        note.updatedAt = originalTime
        context.insert(note)
        try context.save()

        var didDismiss = false
        var nowCallCount = 0
        var deps = NoteDetailViewModel.Dependencies()
        deps.now = {
            nowCallCount += 1
            return committedTime
        }
        let viewModel = NoteDetailViewModel(note: note, dependencies: deps)
        viewModel.configureForTesting(modelContext: context) {
            didDismiss = true
        }

        note.updateContent("edited before background")

        XCTAssertTrue(viewModel.commitPendingEdits())
        XCTAssertEqual(note.updatedAt, committedTime)
        XCTAssertEqual(viewModel.initialContent, "edited before background")
        XCTAssertFalse(didDismiss)
        XCTAssertFalse(context.hasChanges)

        XCTAssertFalse(viewModel.commitPendingEdits())
        XCTAssertEqual(nowCallCount, 1)
        XCTAssertFalse(didDismiss)
    }

    func testUpdateTimestampAndDismissSyncsChecklistStructureAfterManualEdit() {
        let note = Note(content: "old", userId: "u1")
        context.insert(note)

        let viewModel = NoteDetailViewModel(note: note)
        viewModel.configureForTesting(modelContext: context)

        note.content = "- [ ] Buy milk\n- [x] Walk home"
        viewModel.updateTimestampAndDismiss()

        XCTAssertTrue(note.isChecklist)
        XCTAssertEqual(note.checklistItems.count, 2)
        XCTAssertEqual(note.checklistItems.sorted { $0.sortOrder < $1.sortOrder }.map(\.text), ["Buy milk", "Walk home"])
        XCTAssertEqual(note.checklistItems.sorted { $0.sortOrder < $1.sortOrder }.map(\.isDone), [false, true])
    }

    func testUpdateTimestampAndDismissPreservesExistingNoteWhenContentEmpty() throws {
        let note = Note(content: "text", userId: "u1")
        context.insert(note)

        var didDismiss = false
        let viewModel = NoteDetailViewModel(note: note)
        viewModel.configureForTesting(modelContext: context) {
            didDismiss = true
        }

        note.content = "   \n"
        viewModel.updateTimestampAndDismiss()

        let notes = try context.fetch(FetchDescriptor<Note>())
        XCTAssertEqual(notes.count, 1)
        XCTAssertEqual(notes.first?.content, "   \n")
        XCTAssertNil(notes.first?.deletedAt)
        XCTAssertTrue(didDismiss)
    }

    func testUpdateTimestampAndDismissForDeletedNoteDismissesDirectly() {
        let note = Note(content: "x", userId: "u1")
        note.deletedAt = Date()
        context.insert(note)

        var didDismiss = false
        let viewModel = NoteDetailViewModel(note: note)
        viewModel.configureForTesting(modelContext: context) {
            didDismiss = true
        }

        viewModel.updateTimestampAndDismiss()
        XCTAssertTrue(didDismiss)
    }

    func testConfirmTagUsesExistingTagOnlyOnce() {
        let note = Note(content: "content", userId: "u1")
        let existingTag = Tag(name: "Work", userId: "u1")
        context.insert(note)
        context.insert(existingTag)

        let viewModel = NoteDetailViewModel(note: note)
        viewModel.configureForTesting(modelContext: context)

        viewModel.confirmTag("Work")
        viewModel.confirmTag("Work")

        XCTAssertEqual(note.tags.filter { $0.id == existingTag.id }.count, 1)
    }

    func testConfirmTagDoesNotReuseSameNameTagFromAnotherUser() throws {
        let note = Note(content: "content", userId: "u1")
        let otherUserTag = Tag(name: "Work", userId: "u2")
        context.insert(note)
        context.insert(otherUserTag)

        let viewModel = NoteDetailViewModel(note: note)
        viewModel.configureForTesting(modelContext: context)

        viewModel.confirmTag("Work")

        let tags = try context.fetch(FetchDescriptor<Tag>())
        let currentUserTags = tags.filter { $0.userId == "u1" }
        XCTAssertEqual(currentUserTags.count, 1)
        XCTAssertEqual(currentUserTags.first?.name, "Work")
        XCTAssertEqual(note.tags.map(\.id), currentUserTags.map(\.id))
        XCTAssertFalse(note.tags.contains { $0.id == otherUserTag.id })
    }

    func testMakeExportFilenameSanitizesAndLimitsLength() {
        let note = Note(content: "content", userId: "u1")
        let viewModel = NoteDetailViewModel(note: note)

        let longTitle = String(repeating: "a", count: 80) + "/:*?\"<>|"
        let markdown = "\(longTitle)\nbody"
        let fileName = viewModel.makeExportFilename(
            from: markdown,
            createdAt: Date(timeIntervalSince1970: 0),
            noteId: UUID(uuidString: "12345678-1234-1234-1234-123456789abc")!
        )

        XCTAssertTrue(fileName.hasSuffix("-123456.md"))
        XCTAssertFalse(fileName.contains("/"))
        XCTAssertFalse(fileName.contains(":"))
        XCTAssertLessThanOrEqual(fileName.count, 60 + "-19700101-000000-123456.md".count)
    }

    func testAISkillPreviewOnlyOffersAppendAndReplaceEntireNote() {
        let recipe = AgentRecipe(
            id: "test",
            systemIcon: "sparkles",
            name: "Test",
            description: "Test",
            prompt: "Test",
            category: .shape
        )

        for selection in [
            RichTextEditorSelection(location: 0, length: 0, selectedText: ""),
            RichTextEditorSelection(location: 0, length: 4, selectedText: "Text")
        ] {
            let preview = NoteAISkillPreview(
                analyticsRunID: "test-run",
                recipe: recipe,
                result: "Result",
                sourceContent: "Text",
                sourceSelection: selection,
                instruction: nil
            )

            XCTAssertEqual(preview.availableApplyModes, [.appendToEnd, .replaceAll])
        }
    }
    func testSkillApplyRetryAndUndoPreserveOriginalNote() async throws {
        let note = Note(content: "Original transcript", userId: "test")
        context.insert(note)
        var calls = 0
        var deps = NoteDetailViewModel.Dependencies()
        deps.ensureAIConsent = { true }
        deps.refreshCredits = {}
        deps.capture = { _, _ in }
        deps.generateAISkill = { _, _, _ in calls += 1; return "Result \(calls)" }
        let model = NoteDetailViewModel(note: note, dependencies: deps)
        model.configureForTesting(modelContext: context)
        let recipe = try XCTUnwrap(AgentRecipe.allRecipes.first { $0.id == "hook_generator" })
        await model.generateAISkillPreview(recipe: recipe)
        let preview = try XCTUnwrap(model.aiSkillPreview)
        model.applyAISkillPreview(preview, mode: .appendToEnd)
        XCTAssertEqual(note.content, "Original transcript\n\nResult 1")
        await model.retryLastAITransformation()
        XCTAssertEqual(note.content, "Original transcript\n\nResult 2")
        model.undoAIContent()
        XCTAssertEqual(note.content, "Original transcript")
        XCTAssertFalse(model.showAIToolbar)
    }

    func testUndoSkillRestoresChecklistStructure() throws {
        let note = Note(content: "- [ ] Keep this task", userId: "test")
        context.insert(note)
        let model = NoteDetailViewModel(note: note)
        model.configureForTesting(modelContext: context)
        let preview = NoteAISkillPreview(analyticsRunID: "test", recipe: AgentRecipe.allRecipes[0],
            result: "Plain script", sourceContent: note.content, sourceSelection: .init(), instruction: nil)
        model.applyAISkillPreview(preview, mode: .replaceAll)
        XCTAssertFalse(note.isChecklist)
        model.undoAIContent()
        XCTAssertTrue(note.isChecklist)
        XCTAssertEqual(note.checklistItems.map(\.text), ["Keep this task"])
    }

    func testPermanentDeletionEnqueuesHardDeleteAndSyncPayloadWithoutTouchingDeletedModel() throws {
        let userId = "test-perm-delete-\(UUID().uuidString)"
        defer { HardDeleteQueueStore.removeAll(for: userId) }

        let note = Note(content: "   ", userId: userId)
        let noteID = note.id
        let tag = Tag(name: "Temporary", userId: userId)
        note.tags = [tag]
        context.insert(tag)
        context.insert(note)
        try context.save()

        var didDismiss = false
        let viewModel = NoteDetailViewModel(note: note)
        viewModel.configureForTesting(modelContext: context) {
            didDismiss = true
        }

        viewModel.confirmDeleteNote()

        XCTAssertTrue(didDismiss)
        XCTAssertTrue(viewModel.isDeleted)
        XCTAssertFalse(viewModel.isVoiceProcessing)
        XCTAssertNil(viewModel.processingStage)
        XCTAssertNil(viewModel.completedOriginalText)
        XCTAssertNil(viewModel.voiceProcessingErrorMessage)
        XCTAssertNil(viewModel.trashCountdownText)
        XCTAssertFalse(viewModel.commitPendingEdits())
        viewModel.send(.restoreTapped)

        let remainingNotes = try context.fetch(FetchDescriptor<Note>())
        XCTAssertTrue(remainingNotes.isEmpty)
        XCTAssertNotNil(tag.deletedAt)

        let queuedHardDeletes = HardDeleteQueueStore.noteIDs(for: userId)
        XCTAssertEqual(queuedHardDeletes, [noteID.uuidString])

        let payload = try SyncEngine().makePayload(
            context: context,
            since: nil,
            userId: userId,
            cursor: "1",
            deviceId: "test-device",
            hardDeletedNoteIds: queuedHardDeletes,
            hardDeletedTagIds: []
        )
        XCTAssertEqual(payload.hardDeletedNoteIds, [noteID.uuidString])
        XCTAssertTrue(payload.notes.isEmpty)
    }

    func testDiscardingNewBlankDraftEnqueuesHardDeleteForSync() throws {
        let userId = "test-blank-draft-\(UUID().uuidString)"
        defer { HardDeleteQueueStore.removeAll(for: userId) }

        let note = Note(content: "", userId: userId)
        let noteID = note.id
        context.insert(note)
        try context.save()

        var didDismiss = false
        let viewModel = NoteDetailViewModel(note: note, isNewBlankDraft: true)
        viewModel.configureForTesting(modelContext: context) {
            didDismiss = true
        }

        viewModel.updateTimestampAndDismiss()

        XCTAssertTrue(didDismiss)
        XCTAssertTrue(viewModel.isDeleted)
        XCTAssertEqual(try context.fetchCount(FetchDescriptor<Note>()), 0)
        XCTAssertEqual(HardDeleteQueueStore.noteIDs(for: userId), [noteID.uuidString])
    }

}
