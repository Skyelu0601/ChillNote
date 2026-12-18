import XCTest
import UIKit
@testable import chillnote

final class ChilloModelsTests: XCTestCase {
    @MainActor
    func testNoteContextStartsUnsentAndClearsOnNewConversation() {
        let store = ChilloStore(contextNoteID: "note-id")
        XCTAssertEqual(store.pinnedIds, ["note-id"])
        XCTAssertNil(store.conversationID)
        XCTAssertTrue(store.turns.isEmpty)
        XCTAssertTrue(store.input.isEmpty)

        store.newConversation()
        XCTAssertTrue(store.pinnedIds.isEmpty)
    }

    func testTurnDecodesDurableJobAndSourceMetadata() throws {
        let data = Data(#"{"id":"turn","request":"Write a script","answer":"A fact [1]","status":"completed","sources":[{"number":1,"noteId":"note","availability":"active","title":"Source","excerpt":"Original text","platform":null}],"sourcesChanged":false,"draftNoteId":null,"errorCode":null}"#.utf8)
        let turn = try JSONDecoder().decode(ChilloTurn.self, from: data)
        XCTAssertFalse(turn.isActive)
        XCTAssertEqual(turn.sources.first?.noteId, "note")
        XCTAssertNil(turn.draftNoteId)
    }

    func testQueuedAndRunningAreTheOnlyActiveStatuses() throws {
        for status in ["queued", "running", "completed", "failed", "cancelled"] {
            let json = #"{"id":"turn","request":"Hi","answer":"","status":"STATUS","sources":[],"sourcesChanged":false}"#.replacingOccurrences(of: "STATUS", with: status)
            let turn = try JSONDecoder().decode(ChilloTurn.self, from: Data(json.utf8))
            XCTAssertEqual(turn.isActive, status == "queued" || status == "running")
        }
    }

    func testCitationsAreRemovedFromRenderedAnswer() {
        let rendered = ChilloCitationRenderer.render(
            answer: "**Bold heading:** supporting text [4](chillo-source://4)."
        )

        XCTAssertEqual(rendered.string, "Bold heading: supporting text.")
    }

    func testGroupedCitationsAreRemovedFromRenderedAnswer() {
        let rendered = ChilloCitationRenderer.render(
            answer: "Supported [4, 8]. Orphaned [9]."
        )

        XCTAssertEqual(rendered.string, "Supported. Orphaned.")
    }

    func testCreateAnswerRendersHeadingsBoldAndBulletsWithoutRemovingNumbers() {
        let rendered = ChilloCitationRenderer.richText("# Title\n#### Detail\n**Bold**\n* First\n+ Second\nKeep [42]")
        XCTAssertEqual(rendered.string, "Title\nDetail\nBold\n• First\n• Second\nKeep [42]")
        let font = rendered.attribute(.font, at: 0, effectiveRange: nil) as? UIFont
        XCTAssertTrue(font?.fontDescriptor.symbolicTraits.contains(.traitBold) == true)
    }

    func testNotesUsedAreDeduplicatedByNote() {
        let first = ChilloSource(number: 1, noteId: "note", availability: "active", title: "Source", excerpt: "First", platform: nil)
        let second = ChilloSource(number: 4, noteId: "note", availability: "active", title: "Source", excerpt: "Second", platform: nil)
        let third = ChilloSource(number: 8, noteId: "other", availability: "active", title: "Other", excerpt: "Third", platform: nil)

        XCTAssertEqual(uniqueChilloSources([first, second, third]).map(\.noteId), ["note", "other"])
    }

    @MainActor
    func testOldComposerCannotRestoreClearedText() {
        let store = ChilloStore()
        let oldRevision = store.composerRevision
        store.updateComposerInput("hi", revision: oldRevision)
        store.newConversation()

        store.updateComposerInput("hi", revision: oldRevision)
        XCTAssertEqual(store.input, "")

        store.updateComposerInput("next idea", revision: store.composerRevision)
        XCTAssertEqual(store.input, "next idea")
    }

    @MainActor
    func testPassiveLoadCancellationAndTransientErrorDoNotShowConnectionBanner() async {
        final class StubService: ChilloServiceProtocol {
            var errorToThrow: Error = URLError(.cancelled)
            func request<T: Decodable>(_ path: String, method: String, body: [String: Any]?) async throws -> T {
                throw errorToThrow
            }
        }

        let service = StubService()
        let store = ChilloStore(service: service)

        // Cancelled request on quick tab switch must never set error.
        await store.load()
        XCTAssertNil(store.error)

        // Passive tab load failure also stays silent so tab switches don't flash connection errors.
        service.errorToThrow = URLError(.timedOut)
        await store.load()
        XCTAssertNil(store.error)

        // Explicit user retry surfaces real connection failures.
        await store.load(force: true, showErrorOnFailure: true)
        XCTAssertEqual(store.error, L10n.text("chillo.error.connection"))

        // Cancelling open() via URLError(.cancelled) does not overwrite error state.
        store.newConversation()
        service.errorToThrow = URLError(.cancelled)
        await store.open("conv-1")
        XCTAssertNil(store.error)
    }

    @MainActor
    func testPollToleratesTransientFailuresBeforeShowingError() async {
        final class PollStubService: ChilloServiceProtocol {
            var refreshAttempts = 0
            var failuresBeforeSuccess = 2

            func request<T: Decodable>(_ path: String, method: String, body: [String: Any]?) async throws -> T {
                if path == "/conversations/conv-1" && refreshAttempts == 0 {
                    refreshAttempts += 1
                    let json = #"{"id":"conv-1","turns":[{"id":"t1","request":"Hi","answer":"","status":"running","sources":[],"sourcesChanged":false}],"pinnedIds":[],"excludedIds":[]}"#
                    return try JSONDecoder().decode(T.self, from: Data(json.utf8))
                }
                refreshAttempts += 1
                if refreshAttempts <= 1 + failuresBeforeSuccess {
                    throw URLError(.networkConnectionLost)
                }
                let json = #"{"id":"conv-1","turns":[{"id":"t1","request":"Hi","answer":"Done","status":"completed","sources":[],"sourcesChanged":false}],"pinnedIds":[],"excludedIds":[]}"#
                return try JSONDecoder().decode(T.self, from: Data(json.utf8))
            }
        }

        let service = PollStubService()
        let store = ChilloStore(
            service: service,
            pollInterval: .milliseconds(10),
            pollFailureThreshold: 3
        )
        await store.open("conv-1")
        XCTAssertTrue(store.generating)

        let pollTask = Task { await store.poll() }
        for _ in 0..<50 where store.generating {
            try? await Task.sleep(for: .milliseconds(15))
        }
        pollTask.cancel()
        await pollTask.value

        XCTAssertFalse(store.generating)
        XCTAssertNil(store.error)
        XCTAssertEqual(store.turns.first?.answer, "Done")
    }

    func testChilloCancellationClassification() {
        XCTAssertTrue(ChilloStore.isCancellation(CancellationError()))
        XCTAssertTrue(ChilloStore.isCancellation(URLError(.cancelled)))
        XCTAssertTrue(ChilloStore.isCancellation(NSError(domain: NSURLErrorDomain, code: NSURLErrorCancelled)))
        XCTAssertFalse(ChilloStore.isCancellation(URLError(.timedOut)))
    }
}
