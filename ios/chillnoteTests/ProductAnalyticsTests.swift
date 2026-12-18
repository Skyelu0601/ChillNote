import XCTest
@testable import chillnote

@MainActor
final class ProductAnalyticsTests: XCTestCase {
    private var defaults: UserDefaults!
    private var suite: String!
    private let cutoff = Date(timeIntervalSince1970: 1_000)

    override func setUp() {
        suite = "ProductAnalyticsTests.\(UUID())"
        defaults = UserDefaults(suiteName: suite)!
    }

    override func tearDown() { defaults.removePersistentDomain(forName: suite) }

    func testCompletedOperationsSurviveLargeRescansAndRestart() {
        let key = "analytics.posthog.completedOperations"
        defaults.set(["legacy"], forKey: key)
        let ledger = AnalyticsOperationLedger(key: key, defaults: defaults)
        XCTAssertFalse(ledger.claim("legacy"))
        for index in 0..<600 { XCTAssertTrue(ledger.claim("operation-\(index)")) }
        let restarted = AnalyticsOperationLedger(key: key, defaults: UserDefaults(suiteName: suite)!)
        for index in 0..<600 { XCTAssertFalse(restarted.claim("operation-\(index)")) }
        XCTAssertFalse(restarted.claim("legacy"))
    }

    private func importedNote(status: NoteImportStatus = .completed, completedAt: Date? = nil) -> Note {
        let note = Note(content: "Saved transcript", userId: "account")
        note.sourceURL = "https://example.com/private-video"
        note.importJobId = UUID().uuidString
        note.importStatus = status
        note.importCompletedAt = completedAt ?? cutoff.addingTimeInterval(1)
        return note
    }

    func testHistoricalImportsAreSeededWithoutNewCreationOrTranscriptionEvents() {
        let tracker = LinkImportAnalyticsTracker(defaults: defaults, now: cutoff)
        let old = importedNote(completedAt: cutoff.addingTimeInterval(-10))
        XCTAssertTrue(tracker.observe(old).isEmpty)
        let ledger = AnalyticsOperationLedger(key: "analytics.posthog.completedOperations", defaults: defaults)
        XCTAssertFalse(ledger.claim(old.id.uuidString.lowercased()))
        let restarted = LinkImportAnalyticsTracker(defaults: defaults, now: cutoff.addingTimeInterval(10))
        XCTAssertTrue(restarted.observe(old).isEmpty)
    }

    func testCompletionAndFailureAreReportedOncePerJobAndEmptyResultsStayPending() {
        let tracker = LinkImportAnalyticsTracker(defaults: defaults, now: cutoff)
        let note = importedNote()
        note.content = " \n"
        XCTAssertTrue(tracker.observe(note).isEmpty)
        note.content = "Saved transcript"
        let events = tracker.observe(note)
        XCTAssertEqual(events.map(\.name), ["video_transcription_completed", "creation_completed"])
        XCTAssertEqual(events.first?.properties["attempt_id"] as? String, note.importJobId)
        XCTAssertFalse(String(describing: events).contains("private-video"))
        XCTAssertTrue(tracker.observe(note).isEmpty)
        let restarted = LinkImportAnalyticsTracker(defaults: defaults, now: cutoff.addingTimeInterval(10))
        XCTAssertTrue(restarted.observe(note).isEmpty)
        let failed = importedNote(status: .failed)
        failed.importErrorCode = "a private backend error message"
        let failure = restarted.observe(failed)
        XCTAssertEqual(failure.map(\.name), ["video_transcription_failed"])
        XCTAssertEqual(failure.first?.properties["error_code"] as? String, "import_failed")
        XCTAssertTrue(restarted.observe(failed).isEmpty)
        let knownFailed = importedNote(status: .failed)
        knownFailed.importErrorCode = "private_or_unavailable_video"
        let knownFailure = restarted.observe(knownFailed)
        XCTAssertEqual(knownFailure.map(\.name), ["video_transcription_failed"])
        XCTAssertEqual(knownFailure.first?.properties["error_code"] as? String, "private_or_unavailable_video")
        // Retrying the same note creates a new job, but only one saved creation.
        failed.importJobId = UUID().uuidString
        failed.importStatus = .completed
        XCTAssertEqual(restarted.observe(failed).map(\.name), ["video_transcription_completed", "creation_completed"])
    }
}
