import XCTest
@testable import chillnote

@MainActor
final class AIConsentManagerTests: XCTestCase {
    func testConsentAcceptedForCurrentVersion() async {
        let defaults = UserDefaults(suiteName: #function)!
        defaults.removePersistentDomain(forName: #function)

        let manager = AIConsentManager(userDefaults: defaults)
        XCTAssertFalse(manager.hasAcceptedAIDataConsent)

        let request = Task { await manager.ensureConsentIfNeeded(for: .text) }
        await Task.yield()
        manager.acceptAIDataConsent()
        _ = await request.value

        XCTAssertTrue(manager.hasAcceptedAIDataConsent)
        XCTAssertEqual(
            defaults.string(forKey: AIConsentManager.acceptedVersionKey),
            AIConsentManager.currentConsentVersion
        )
        XCTAssertNotNil(defaults.object(forKey: AIConsentManager.acceptedAtKey))
    }

    func testEnsureConsentWaitsUntilAccepted() async {
        let defaults = UserDefaults(suiteName: #function)!
        defaults.removePersistentDomain(forName: #function)

        let manager = AIConsentManager(userDefaults: defaults)
        let task = Task { await manager.ensureConsentIfNeeded(for: .text) }

        await Task.yield()
        XCTAssertNotNil(manager.activePrompt)

        manager.acceptAIDataConsent()
        let result = await task.value

        XCTAssertTrue(result)
        XCTAssertNil(manager.activePrompt)
    }

    func testEnsureConsentReturnsFalseWhenDeclined() async {
        let defaults = UserDefaults(suiteName: #function)!
        defaults.removePersistentDomain(forName: #function)

        let manager = AIConsentManager(userDefaults: defaults)
        let task = Task { await manager.ensureConsentIfNeeded(for: .audio) }

        await Task.yield()
        manager.declineAIDataConsent()

        let result = await task.value
        XCTAssertFalse(result)
        XCTAssertFalse(manager.hasAcceptedAIDataConsent)
    }

    func testDeclinePromptsAgainAndStaleDismissalCannotDeclineNewPrompt() async throws {
        let defaults = UserDefaults(suiteName: #function)!
        defaults.removePersistentDomain(forName: #function)
        var events: [String] = []
        let manager = AIConsentManager(userDefaults: defaults, capture: { events.append($0); _ = $1 })
        let first = Task { await manager.ensureConsentIfNeeded(for: .text) }
        await Task.yield()
        let firstID = try XCTUnwrap(manager.activePrompt?.id)
        manager.declineAIDataConsent(promptID: firstID)
        let firstResult = await first.value
        XCTAssertFalse(firstResult)
        let second = Task { await manager.ensureConsentIfNeeded(for: .text) }
        await Task.yield()
        let secondID = try XCTUnwrap(manager.activePrompt?.id)
        XCTAssertNotEqual(firstID, secondID)
        manager.declineAIDataConsent(promptID: firstID)
        XCTAssertEqual(manager.activePrompt?.id, secondID)
        manager.acceptAIDataConsent(promptID: secondID)
        let secondResult = await second.value
        XCTAssertTrue(secondResult)
        let recreated = AIConsentManager(userDefaults: defaults)
        let persistedResult = await recreated.ensureConsentIfNeeded(for: .audio)
        XCTAssertTrue(persistedResult)
        XCTAssertNil(recreated.activePrompt)
        XCTAssertEqual(events, ["ai_consent_prompted", "ai_consent_declined", "ai_consent_prompted", "ai_consent_accepted"])
    }

    func testConcurrentRequestsKeepSamePromptAndCancelledRequestDoesNotRun() async throws {
        let defaults = UserDefaults(suiteName: #function)!
        defaults.removePersistentDomain(forName: #function)
        let manager = AIConsentManager(userDefaults: defaults)
        let first = Task { await manager.ensureConsentIfNeeded(for: .text) }
        await Task.yield()
        let id = try XCTUnwrap(manager.activePrompt?.id)
        let second = Task { await manager.ensureConsentIfNeeded(for: .audio) }
        await Task.yield()
        XCTAssertEqual(manager.activePrompt?.id, id)
        first.cancel()
        let firstResult = await first.value
        XCTAssertFalse(firstResult)
        XCTAssertEqual(manager.activePrompt?.id, id)
        manager.acceptAIDataConsent(promptID: id)
        let secondResult = await second.value
        XCTAssertTrue(secondResult)
    }

    func testCancelledLastRequestDismissesPromptWithoutSavingConsent() async {
        let defaults = UserDefaults(suiteName: #function)!
        defaults.removePersistentDomain(forName: #function)
        defaults.set("old-version", forKey: AIConsentManager.acceptedVersionKey)
        let manager = AIConsentManager(userDefaults: defaults)
        let task = Task { await manager.ensureConsentIfNeeded(for: .text) }
        await Task.yield()
        XCTAssertNotNil(manager.activePrompt)
        task.cancel()
        _ = await task.value
        XCTAssertNil(manager.activePrompt)
        manager.acceptAIDataConsent()
        XCTAssertFalse(manager.hasAcceptedAIDataConsent)
    }

    func testProactivePromptRunsOncePerUserAndMirrorsToSharedDefaults() async throws {
        let defaultsName = #function + ".local"
        let sharedName = #function + ".shared"
        let defaults = UserDefaults(suiteName: defaultsName)!
        let shared = UserDefaults(suiteName: sharedName)!
        defaults.removePersistentDomain(forName: defaultsName)
        shared.removePersistentDomain(forName: sharedName)
        defer {
            defaults.removePersistentDomain(forName: defaultsName)
            shared.removePersistentDomain(forName: sharedName)
        }

        var triggers: [String] = []
        let manager = AIConsentManager(
            userDefaults: defaults,
            sharedDefaults: shared,
            capture: { event, props in
                if event == "ai_consent_prompted", let trigger = props["trigger"] as? String {
                    triggers.append(trigger)
                }
            }
        )

        // First proactive prompt appears and user declines.
        let firstPrompt = Task { await manager.promptProactivelyIfNeeded(for: "user-1") }
        await Task.yield()
        XCTAssertEqual(manager.activePrompt?.trigger, .onboarding)
        manager.declineAIDataConsent()
        await firstPrompt.value
        XCTAssertFalse(manager.hasAcceptedAIDataConsent)
        XCTAssertNil(shared.string(forKey: AIConsentManager.acceptedVersionKey))

        // Second proactive call for same user does not nag again.
        await manager.promptProactivelyIfNeeded(for: "user-1")
        XCTAssertNil(manager.activePrompt)
        XCTAssertEqual(triggers, ["onboarding"])

        // Explicit link import trigger still prompts and mirrors acceptance to shared defaults.
        let linkImportTask = Task { await manager.ensureConsentIfNeeded(for: .linkImport) }
        await Task.yield()
        XCTAssertEqual(manager.activePrompt?.trigger, .linkImport)
        manager.acceptAIDataConsent()
        let accepted = await linkImportTask.value
        XCTAssertTrue(accepted)
        XCTAssertEqual(shared.string(forKey: AIConsentManager.acceptedVersionKey), AIConsentManager.currentConsentVersion)
        XCTAssertEqual(triggers, ["onboarding", "link_import"])

        manager.resetConsent()
        XCTAssertFalse(manager.hasAcceptedAIDataConsent)
        XCTAssertNil(shared.string(forKey: AIConsentManager.acceptedVersionKey))
    }

    func testAcceptDirectlyAndRevokeConsentPreservesProactivePromptState() async throws {
        let defaultsName = #function + ".local"
        let sharedName = #function + ".shared"
        let defaults = UserDefaults(suiteName: defaultsName)!
        let shared = UserDefaults(suiteName: sharedName)!
        defaults.removePersistentDomain(forName: defaultsName)
        shared.removePersistentDomain(forName: sharedName)
        defer {
            defaults.removePersistentDomain(forName: defaultsName)
            shared.removePersistentDomain(forName: sharedName)
        }

        var events: [String] = []
        let manager = AIConsentManager(
            userDefaults: defaults,
            sharedDefaults: shared,
            capture: { event, _ in events.append(event) }
        )

        // First mark user as proactively prompted (e.g. declined on Home once).
        let proactive = Task { await manager.promptProactivelyIfNeeded(for: "user-settings") }
        await Task.yield()
        manager.declineAIDataConsent()
        await proactive.value
        XCTAssertFalse(manager.hasAcceptedConsent)

        // Turning toggle ON in Settings accepts directly and mirrors to App Group.
        manager.acceptDirectly(trigger: .settings)
        XCTAssertTrue(manager.hasAcceptedConsent)
        XCTAssertTrue(manager.hasAcceptedAIDataConsent)
        XCTAssertEqual(shared.string(forKey: AIConsentManager.acceptedVersionKey), AIConsentManager.currentConsentVersion)

        // Turning toggle OFF in Settings revokes acceptance + clears App Group, without clearing proactive flag.
        manager.revokeConsent()
        XCTAssertFalse(manager.hasAcceptedConsent)
        XCTAssertFalse(manager.hasAcceptedAIDataConsent)
        XCTAssertNil(shared.string(forKey: AIConsentManager.acceptedVersionKey))

        // Returning to Home must NOT re-nag proactively.
        await manager.promptProactivelyIfNeeded(for: "user-settings")
        XCTAssertNil(manager.activePrompt)

        // Triggering an explicit AI feature after revocation DOES prompt again.
        let explicitTask = Task { await manager.ensureConsentIfNeeded(for: .text) }
        await Task.yield()
        XCTAssertEqual(manager.activePrompt?.trigger, .text)
        manager.declineAIDataConsent()
        let allowed = await explicitTask.value
        XCTAssertFalse(allowed)

        XCTAssertTrue(events.contains("ai_consent_accepted"))
        XCTAssertTrue(events.contains("ai_consent_revoked"))
    }
}
