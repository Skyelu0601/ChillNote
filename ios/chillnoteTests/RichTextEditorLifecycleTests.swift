import XCTest
import SwiftUI
import SwiftData
@testable import chillnote

@MainActor
final class RichTextEditorLifecycleTests: XCTestCase {
    func testTeardownStagesPendingTextWithoutReadingOrWritingBindings() async {
        var isDetached = false
        var markdown = "Original"
        var finalMarkdown: String?
        var previousMarkdown: String?
        let editor = RichTextEditorView(
            text: Binding(get: { XCTAssertFalse(isDetached); return markdown }, set: { XCTAssertFalse(isDetached); markdown = $0 }),
            selection: Binding(get: { XCTAssertFalse(isDetached); return .init() }, set: { _ in XCTAssertFalse(isDetached) }),
            controller: RichTextEditorController(),
            isEditing: Binding(get: { XCTAssertFalse(isDetached); return false }, set: { _ in XCTAssertFalse(isDetached) }),
            onFinalTextCommit: { finalMarkdown = $0; previousMarkdown = $1 }
        )
        let coordinator = editor.makeCoordinator()
        let textView = InteractiveTextView(usingTextLayoutManager: true)
        coordinator.textView = textView
        textView.delegate = coordinator
        let snapshot = coordinator.editorSession.applyExternalMarkdown(markdown, to: textView, markdownSelection: nil)
        coordinator.acceptExternalMarkdown(markdown, snapshot: snapshot)
        textView.attributedText = NSAttributedString(string: "Last keystroke")
        coordinator.textViewDidChange(textView)
        isDetached = true
        RichTextEditorView.dismantleUIView(textView, coordinator: coordinator)
        coordinator.textViewDidEndEditing(textView)
        coordinator.textViewDidChangeSelection(textView)
        coordinator.flushPendingChanges()
        XCTAssertNil(textView.delegate)
        XCTAssertNil(coordinator.textView)
        XCTAssertEqual(finalMarkdown, "Last keystroke")
        XCTAssertEqual(previousMarkdown, "Original")
        XCTAssertEqual(markdown, "Original")
        // Exercise both deferred commit and selection work after removal.
        try? await Task.sleep(for: .milliseconds(550))
    }

    func testUninitializedEditorNeverErasesExistingNote() {
        var markdown = "Existing content"
        let editor = RichTextEditorView(text: Binding(get: { markdown }, set: { markdown = $0 }),
                                       controller: RichTextEditorController(),
                                       onFinalTextCommit: { _, _ in XCTFail("Uninitialized editor cannot commit") })
        let coordinator = editor.makeCoordinator()
        let textView = InteractiveTextView(usingTextLayoutManager: true)
        coordinator.textView = textView
        coordinator.flushPendingChanges()
        RichTextEditorView.dismantleUIView(textView, coordinator: coordinator)
        XCTAssertEqual(markdown, "Existing content")
    }

    func testStagedKeystrokeIsSavedBeforeEmptyNoteCleanup() throws {
        let container = try ModelContainer(for: Note.self, Tag.self, ChecklistItem.self,
                                           configurations: ModelConfiguration(isStoredInMemoryOnly: true))
        let note = Note(content: "", userId: "test")
        container.mainContext.insert(note)
        let model = NoteDetailViewModel(note: note)
        model.configureForTesting(modelContext: container.mainContext)
        model.stageFinalEditorText("First keystroke", "")
        XCTAssertEqual(note.content, "")
        XCTAssertTrue(model.commitPendingEdits())
        XCTAssertEqual(note.content, "First keystroke")
        XCTAssertEqual(try container.mainContext.fetchCount(FetchDescriptor<Note>()), 1)
        XCTAssertFalse(container.mainContext.hasChanges)
    }

    func testStaleEditorCannotOverwriteNewerContent() throws {
        let note = Note(content: "Original", userId: "test")
        let model = NoteDetailViewModel(note: note)
        model.stageFinalEditorText("Old editor value", "Original")
        note.updateContent("Newer content")
        model.commitPendingEdits()
        XCTAssertEqual(note.content, "Newer content")
    }

    func testEditorReflowsAcrossWindowWidthsWithoutChangingTextOrSelection() {
        let textView = InteractiveTextView(usingTextLayoutManager: true)
        textView.setEditorScrollingEnabled(false)
        textView.font = .systemFont(ofSize: 17)
        textView.text = String(repeating: "Keep writing while the window changes size. ", count: 24)
        textView.selectedRange = NSRange(location: 12, length: 7)
        let originalText = textView.text
        let originalSelection = textView.selectedRange

        textView.bounds.size = CGSize(width: 280, height: 200)
        textView.layoutIfNeeded()
        let narrowHeight = textView.intrinsicContentSize.height

        textView.bounds.size.width = 720
        textView.setNeedsLayout()
        textView.layoutIfNeeded()
        let wideHeight = textView.intrinsicContentSize.height

        XCTAssertGreaterThan(narrowHeight, wideHeight)
        XCTAssertEqual(textView.text, originalText)
        XCTAssertEqual(textView.selectedRange, originalSelection)

        textView.bounds.size.width = 280
        textView.setNeedsLayout()
        textView.layoutIfNeeded()
        XCTAssertEqual(textView.intrinsicContentSize.height, narrowHeight, accuracy: 1)
    }
}
