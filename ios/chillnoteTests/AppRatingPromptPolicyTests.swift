import XCTest
@testable import chillnote

final class AppRatingPromptPolicyTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 2_000_000_000)
    private let userID = "test-user"

    func testFirstSuccessfulEventIsEligible() {
        XCTAssertTrue(
            AppRatingPromptPolicy.shouldRequest(
                successfulEventCount: 1,
                attemptDates: [],
                lastAttemptEventCount: 0,
                now: now
            )
        )
    }

    func testRetryRequiresThirtyDaysAndThreeAdditionalEvents() {
        let previousAttempt = now.addingTimeInterval(-AppRatingPromptPolicy.repeatInterval)

        XCTAssertFalse(
            AppRatingPromptPolicy.shouldRequest(
                successfulEventCount: 3,
                attemptDates: [previousAttempt],
                lastAttemptEventCount: 1,
                now: now
            )
        )
        XCTAssertTrue(
            AppRatingPromptPolicy.shouldRequest(
                successfulEventCount: 4,
                attemptDates: [previousAttempt],
                lastAttemptEventCount: 1,
                now: now
            )
        )
    }

    func testRetryDoesNotRequestBeforeThirtyDays() {
        XCTAssertFalse(
            AppRatingPromptPolicy.shouldRequest(
                successfulEventCount: 10,
                attemptDates: [now.addingTimeInterval(-AppRatingPromptPolicy.repeatInterval + 1)],
                lastAttemptEventCount: 1,
                now: now
            )
        )
    }

    func testStopsAfterThreeAttemptsInWindow() {
        let dates = [30.0, 60.0, 90.0].map {
            now.addingTimeInterval(-$0 * 24 * 60 * 60)
        }

        XCTAssertFalse(
            AppRatingPromptPolicy.shouldRequest(
                successfulEventCount: 20,
                attemptDates: dates,
                lastAttemptEventCount: 10,
                now: now
            )
        )
    }

    @MainActor
    func testPendingTranscriptSurvivesUnavailableSceneAndServiceRestart() throws {
        let suiteName = "AppRatingPromptPolicyTests.\(UUID())"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }
        let service = AppRatingService(defaults: defaults)
        let transcriptID = UUID()
        service.registerSuccessfulLinkImportCompletion(noteID: transcriptID, now: now)

        service.transcriptDismissed(noteID: UUID(), userID: userID, isLinkImport: false, now: now)
        XCTAssertNil(service.invitationID(for: userID))
        service.transcriptDismissed(noteID: transcriptID, userID: userID, isLinkImport: true, now: now)
        XCTAssertNil(service.invitationID(for: userID, inNote: transcriptID))
        let invitationID = try XCTUnwrap(service.invitationID(for: userID))
        var checkedForScene = false
        service.requestReview(invitationID: invitationID, userID: userID, now: now) {
            checkedForScene = true
            return false
        }
        XCTAssertTrue(checkedForScene)
        XCTAssertEqual(service.invitationID(for: userID), invitationID)

        let restartedService = AppRatingService(defaults: defaults)
        XCTAssertNil(restartedService.invitationID(for: userID))
        restartedService.transcriptDismissed(noteID: transcriptID, userID: userID, isLinkImport: true, now: now)
        let restartedInvitationID = try XCTUnwrap(restartedService.invitationID(for: userID))
        var requestCount = 0
        for _ in 0..<2 {
            restartedService.requestReview(invitationID: restartedInvitationID, userID: userID, now: now) {
                requestCount += 1
                return true
            }
        }
        XCTAssertEqual(requestCount, 1)
    }

    @MainActor
    func testCooldownStartsWhenTheRequestIsIssued() throws {
        let suiteName = "AppRatingPromptPolicyTests.\(UUID())"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }
        let service = AppRatingService(defaults: defaults)
        let firstTranscriptID = UUID()
        service.registerSuccessfulVoiceNoteSave(noteID: firstTranscriptID, now: now)
        service.transcriptDismissed(noteID: firstTranscriptID, userID: userID, isLinkImport: false, now: now)
        let invitationID = try XCTUnwrap(service.invitationID(for: userID))
        let requestDate = now.addingTimeInterval(60)
        service.requestReview(invitationID: invitationID, userID: userID, now: requestDate) { true }

        let beforeCooldown = now.addingTimeInterval(AppRatingPromptPolicy.repeatInterval)
        for _ in 0..<3 {
            service.registerSuccessfulLinkImportCompletion(noteID: UUID(), now: beforeCooldown)
        }
        let retryTranscriptID = UUID()
        service.registerSuccessfulLinkImportCompletion(noteID: retryTranscriptID, now: beforeCooldown)
        service.transcriptDismissed(noteID: retryTranscriptID, userID: userID, isLinkImport: true, now: beforeCooldown)
        service.registerSuccessfulVideoSave(videoID: "early", noteID: UUID(), userID: userID, now: beforeCooldown)
        XCTAssertNil(service.invitationID(for: userID), "All triggers share the cooldown from the last request")

        let afterCooldown = requestDate.addingTimeInterval(AppRatingPromptPolicy.repeatInterval)
        let newTranscriptID = UUID()
        service.registerSuccessfulLinkImportCompletion(noteID: newTranscriptID, now: afterCooldown)
        service.transcriptDismissed(noteID: newTranscriptID, userID: userID, isLinkImport: true, now: afterCooldown)
        let retryInvitationID = try XCTUnwrap(service.invitationID(for: userID))
        var didRequest = false
        service.requestReview(invitationID: retryInvitationID, userID: userID, now: afterCooldown) {
            didRequest = true
            return true
        }
        XCTAssertTrue(didRequest)
    }

    @MainActor
    func testScriptUseCanRequestFromItsNoteOrHomeForTheSameAccount() throws {
        let suiteName = "AppRatingPromptPolicyTests.\(UUID())"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }
        let service = AppRatingService(defaults: defaults)
        let noteID = UUID()

        service.registerSuccessfulScriptUse(noteID: noteID, userID: userID, wasShared: true, now: now)
        let invitationID = try XCTUnwrap(service.invitationID(for: userID, inNote: noteID))
        XCTAssertEqual(service.invitationID(for: userID), invitationID)
        XCTAssertNil(service.invitationID(for: userID, inNote: UUID()))
        XCTAssertNil(service.invitationID(for: "another-user", inNote: noteID))
        service.requestReview(invitationID: invitationID, userID: "another-user", now: now) {
            XCTFail("An invitation belongs to the account that earned it")
            return true
        }

        service.registerSuccessfulScriptUse(noteID: noteID, userID: userID, wasShared: false, now: now)
        XCTAssertEqual(service.invitationID(for: userID, inNote: noteID), invitationID)
        service.discardInvitation(forNote: noteID)
        XCTAssertNil(service.invitationID(for: userID))
    }

    @MainActor
    func testVideoCountsOnceAcrossPreviewsAndServiceRestarts() throws {
        let suiteName = "AppRatingPromptPolicyTests.\(UUID())"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        defer { defaults.removePersistentDomain(forName: suiteName) }
        let service = AppRatingService(defaults: defaults)
        let noteID = UUID()

        service.registerSuccessfulVideoSave(videoID: "first-video", noteID: noteID, userID: userID, now: now)
        let invitationID = try XCTUnwrap(service.invitationID(for: userID, inNote: noteID))
        service.registerSuccessfulVideoSave(videoID: "first-video", noteID: noteID, userID: userID, now: now)
        XCTAssertEqual(service.invitationID(for: userID), invitationID)

        let restartedService = AppRatingService(defaults: defaults)
        restartedService.registerSuccessfulVideoSave(videoID: "first-video", noteID: noteID, userID: userID, now: now)
        XCTAssertNil(restartedService.invitationID(for: userID))
        restartedService.registerSuccessfulVideoSave(videoID: "second-video", noteID: noteID, userID: userID, now: now)
        XCTAssertNotNil(restartedService.invitationID(for: userID, inNote: noteID))
    }
}
