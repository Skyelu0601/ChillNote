import Foundation
import PostHog

/// Product metadata only. Never pass note content, URLs, email, audio, or error messages.
@MainActor
final class ProductAnalytics {
    static let shared = ProductAnalytics()
    private let identityKey = "analytics.posthog.userID"
    private let firstOpenKey = "analytics.posthog.firstOpenCaptured"
    private let completedOperations = AnalyticsOperationLedger(key: "analytics.posthog.completedOperations")
    private let shareEventQueueKey = "analytics.posthog.shareEventQueue"
    private let appGroupIdentifier = "group.com.sponteoai.chillnote"
    private var configured = false
    private lazy var importAnalytics = LinkImportAnalyticsTracker(creations: completedOperations)

    private struct QueuedShareEvent: Codable {
        let name: String
        let properties: [String: String]
        let occurredAt: Date
    }

    func configure(userID: String?) {
        guard !configured,
              ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] == nil,
              ProcessInfo.processInfo.environment["XCODE_RUNNING_FOR_PREVIEWS"] != "1",
              !ProcessInfo.processInfo.arguments.contains(where: { $0.contains("design-preview") }) else { return }
        // Public ingestion token, not a personal/admin API key.
        let config = PostHogConfig(
            projectToken: "phc_pYcofJNTakcLUaB2pC6jAEDyiz53CVkoULFu6SpAeWkM",
            host: "https://us.i.posthog.com"
        )
        config.captureApplicationLifecycleEvents = true
        config.captureScreenViews = false
        config.captureElementInteractions = false
        config.enableSwizzling = false
        config.sessionReplay = false
        config.errorTrackingConfig.autoCapture = true
        config.surveys = false
        config.preloadFeatureFlags = false
        config.setBeforeSend { event in
            event.properties["platform"] = "ios"
            event.properties["schema_version"] = 1
            event.properties["$geoip_disable"] = true
#if DEBUG
            event.properties["environment"] = "development"
#else
            event.properties["environment"] = "production"
#endif
            if event.event == "$exception" {
                event.properties = CrashEventSanitizer.sanitize(event.properties)
            }
            return event
        }
        _ = importAnalytics
        PostHogSDK.shared.setup(config)
        configured = true
        synchronizeUser(userID)
        if !UserDefaults.standard.bool(forKey: firstOpenKey) {
            let existingInstall = UserDefaults.standard.bool(forKey: "onboarding.introViewedOnDevice")
                || userID != nil
            if !existingInstall {
                capture("app_first_opened", properties: ["surface": "main_app"])
            }
            UserDefaults.standard.set(true, forKey: firstOpenKey)
        }
        drainShareExtensionEvents()
#if DEBUG
        // Opt-in simulator smoke test. Launch without a debugger, then relaunch without this argument.
        if ProcessInfo.processInfo.arguments.contains("--posthog-crash-smoke-test") {
            DispatchQueue.main.asyncAfter(deadline: .now() + 10) {
                fatalError("PostHog crash smoke test")
            }
        }
#endif
    }

    func synchronizeUser(_ userID: String?) {
        guard configured else { return }
        let normalizedID = userID?.lowercased()
        let previousID = UserDefaults.standard.string(forKey: identityKey)
        if previousID != nil && previousID != normalizedID {
            PostHogSDK.shared.reset()
        }
        if let normalizedID {
            // Lowercase UUIDs match Android for cross-platform identity.
            PostHogSDK.shared.identify(normalizedID)
        }
        UserDefaults.standard.set(normalizedID, forKey: identityKey)
    }

    func capture(_ event: String, properties: [String: Any] = [:]) {
        guard configured else { return }
        PostHogSDK.shared.capture(event, properties: properties)
    }

    /// Sends events queued by the share extension when the main app becomes active.
    func flushPendingShareExtensionEvents() {
        guard configured else { return }
        drainShareExtensionEvents()
    }

    /// Emits one durable creation success per business operation, even if UI callbacks repeat.
    func captureCreationCompleted(
        operationID: String,
        type: String,
        entryPoint: String,
        properties: [String: Any] = [:]
    ) {
        guard configured else { return }
        guard completedOperations.claim(operationID) else { return }
        TrialRetentionReminderManager.shared.recordCreationActivity()
        capture(
            "creation_completed",
            properties: properties.merging([
                "operation_id": operationID,
                "creation_type": type,
                "entry_point": entryPoint,
                "surface": "main_app"
            ]) { current, _ in current }
        )
    }

    func captureLinkImportResult(_ note: Note) {
        guard configured else { return }
        for event in importAnalytics.observe(note) {
            if event.name == "creation_completed" {
                TrialRetentionReminderManager.shared.recordCreationActivity()
            }
            capture(event.name, properties: event.properties)
        }
    }

    private func drainShareExtensionEvents() {
        guard let sharedDefaults = UserDefaults(suiteName: appGroupIdentifier),
              let data = sharedDefaults.data(forKey: shareEventQueueKey),
              let events = try? JSONDecoder().decode([QueuedShareEvent].self, from: data),
              !events.isEmpty else { return }

        sharedDefaults.removeObject(forKey: shareEventQueueKey)
        for event in events {
            var properties: [String: Any] = event.properties
            properties["surface"] = "ios_share_extension"
            properties["occurred_at"] = ISO8601DateFormatter().string(from: event.occurredAt)
            capture(event.name, properties: properties)
        }
    }
}

/// Keep durable operation IDs: evicting a completed ID makes later sync scans
/// count the same saved result again. Reads also preserve the existing key.
@MainActor
final class AnalyticsOperationLedger {
    private let key: String
    private let defaults: UserDefaults
    private var completed: Set<String>

    init(key: String, defaults: UserDefaults = .standard) {
        self.key = key
        self.defaults = defaults
        completed = Set(defaults.stringArray(forKey: key) ?? [])
    }

    @discardableResult
    func claim(_ operationID: String) -> Bool {
        guard completed.insert(operationID).inserted else { return false }
        defaults.set(Array(completed), forKey: key)
        return true
    }
}

@MainActor
final class LinkImportAnalyticsTracker {
    struct Event {
        let name: String
        let properties: [String: Any]
    }
    private let startedAt: Date
    private let results: AnalyticsOperationLedger
    private let creations: AnalyticsOperationLedger

    init(defaults: UserDefaults = .standard, now: Date = Date(), creations: AnalyticsOperationLedger? = nil) {
        let key = "analytics.posthog.linkImportObservationStartedAt"
        startedAt = defaults.object(forKey: key) as? Date ?? now
        defaults.set(startedAt, forKey: key)
        results = AnalyticsOperationLedger(key: "analytics.posthog.linkImportResults", defaults: defaults)
        self.creations = creations ?? AnalyticsOperationLedger(key: "analytics.posthog.completedOperations", defaults: defaults)
    }

    func observe(_ note: Note) -> [Event] {
        guard note.sourceURL != nil, note.deletedAt == nil,
              let jobID = note.importJobId, !jobID.isEmpty,
              note.importStatus == .completed || note.importStatus == .failed else { return [] }
        let operationID = note.id.uuidString.lowercased()
        // A sync/rating scan includes historical notes, including notes created
        // on another device. Establish a cutoff instead of inventing new results.
        guard let completedAt = note.importCompletedAt, completedAt >= startedAt else {
            if note.importStatus == .completed { creations.claim(operationID) }
            return []
        }
        guard note.importStatus != .completed || !note.content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              results.claim(jobID) else { return [] }
        var properties: [String: Any] = [
            "operation_id": operationID, "attempt_id": jobID,
            "source_platform": note.sourcePlatformID ?? "unknown", "surface": "main_app",
            "outcome_source": "client_observed", "diagnostic_schema": 3
        ]
        if note.importStatus == .failed {
            // Backend codes are not arbitrary diagnostic strings.
            let allowed: Set<String> = [
                "insufficient_credits",
                "job_start_failed",
                "transcription_failed",
                "unsupported_url",
                "timeout",
                "episode_too_long",
                "invalid_tiktok_url",
                "resolver_not_configured",
                "short_link_resolve_failed",
                "metadata_fetch_failed",
                "media_fetch_failed",
                "media_fetch_forbidden",
                "media_fetch_login_required",
                "media_fetch_rate_limited",
                "media_too_large",
                "live_stream_unavailable",
                "photo_no_text",
                "transcription_timeout",
                "transcription_empty",
                "private_or_unavailable_video",
                "rate_limited",
                "server_configuration_error"
            ]
            properties["error_code"] = allowed.contains(note.importErrorCode ?? "") ? note.importErrorCode : "import_failed"
            return [Event(name: "video_transcription_failed", properties: properties)]
        }
        var events = [Event(name: "video_transcription_completed", properties: properties)]
        if creations.claim(operationID) {
            properties["creation_type"] = "video_transcript"
            properties["entry_point"] = "shared_link"
            events.append(Event(name: "creation_completed", properties: properties))
        }
        return events
    }
}
