import Foundation

@MainActor
final class AIConsentManager: ObservableObject {
    static let shared = AIConsentManager()

    static let currentConsentVersion = "v1"
    static let acceptedVersionKey = "ai_data_consent_version_accepted"
    static let acceptedAtKey = "ai_data_consent_accepted_at"
    static let proactivelyPromptedByUserKey = "ai_data_consent_proactively_prompted_by_user"

    enum Trigger: Equatable {
        case audio
        case text
        case linkImport
        case onboarding
        case settings

        var title: String {
            L10n.text("ai_consent.before_using_ai")
        }

        var summary: String {
            L10n.text("ai_consent.subtitle")
        }

        var analyticsName: String {
            switch self {
            case .audio:
                return "audio"
            case .text:
                return "text"
            case .linkImport:
                return "link_import"
            case .onboarding:
                return "onboarding"
            case .settings:
                return "settings"
            }
        }
    }

    struct Prompt: Identifiable, Equatable {
        let id = UUID()
        let trigger: Trigger
    }

    @Published private(set) var activePrompt: Prompt?
    @Published private(set) var hasAcceptedConsent: Bool = false

    private let userDefaults: UserDefaults
    private let sharedDefaults: UserDefaults?
    private var pendingContinuations: [UUID: CheckedContinuation<Bool, Never>] = [:]
    private let capture: @MainActor (String, [String: Any]) -> Void

    var hasAcceptedAIDataConsent: Bool {
        userDefaults.string(forKey: Self.acceptedVersionKey) == Self.currentConsentVersion
    }

    init(
        userDefaults: UserDefaults = .standard,
        sharedDefaults: UserDefaults? = SharedImportQueue.sharedDefaults(),
        capture: @escaping @MainActor (String, [String: Any]) -> Void = {
            ProductAnalytics.shared.capture($0, properties: $1)
        }
    ) {
        self.userDefaults = userDefaults
        self.sharedDefaults = sharedDefaults
        self.capture = capture
        let accepted = userDefaults.string(forKey: Self.acceptedVersionKey) == Self.currentConsentVersion
        self.hasAcceptedConsent = accepted
        if accepted {
            sharedDefaults?.set(Self.currentConsentVersion, forKey: Self.acceptedVersionKey)
        }
    }

    func promptProactivelyIfNeeded(for userId: String) async {
        let normalizedUserId = userId.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !normalizedUserId.isEmpty, !hasAcceptedAIDataConsent else { return }

        var promptedMap = userDefaults.dictionary(forKey: Self.proactivelyPromptedByUserKey) as? [String: Bool] ?? [:]
        guard promptedMap[normalizedUserId] != true else { return }
        promptedMap[normalizedUserId] = true
        userDefaults.set(promptedMap, forKey: Self.proactivelyPromptedByUserKey)

        _ = await ensureConsentIfNeeded(for: .onboarding)
    }

    func ensureConsentIfNeeded(for trigger: Trigger) async -> Bool {
        guard !Task.isCancelled else { return false }
        guard !hasAcceptedAIDataConsent else { return true }
        let requestID = UUID()
        return await withTaskCancellationHandler {
            await withCheckedContinuation { continuation in
                guard !Task.isCancelled else {
                    continuation.resume(returning: false)
                    return
                }
                pendingContinuations[requestID] = continuation
                if activePrompt == nil {
                    let prompt = Prompt(trigger: trigger)
                    activePrompt = prompt
                    capture("ai_consent_prompted", properties(for: prompt))
                }
            }
        } onCancel: {
            Task { @MainActor in self.cancelRequest(requestID) }
        }
    }

    func acceptAIDataConsent(promptID: UUID? = nil) {
        guard let prompt = activePrompt, promptID == nil || promptID == prompt.id else { return }
        persistConsentAcceptance()
        capture("ai_consent_accepted", properties(for: prompt))
        completePendingRequests(with: true)
    }

    func markAcceptedFromServerIfNeeded() {
        guard !hasAcceptedAIDataConsent else { return }
        persistConsentAcceptance()
    }

    func declineAIDataConsent(promptID: UUID? = nil) {
        guard let prompt = activePrompt, promptID == nil || promptID == prompt.id else { return }
        capture("ai_consent_declined", properties(for: prompt))
        completePendingRequests(with: false)
    }

    func acceptDirectly(trigger: Trigger = .settings) {
        persistConsentAcceptance()
        capture("ai_consent_accepted", [
            "trigger": trigger.analyticsName,
            "consent_version": Self.currentConsentVersion,
            "diagnostic_schema": 2
        ])
        completePendingRequests(with: true)
    }

    func revokeConsent() {
        userDefaults.removeObject(forKey: Self.acceptedVersionKey)
        userDefaults.removeObject(forKey: Self.acceptedAtKey)
        sharedDefaults?.removeObject(forKey: Self.acceptedVersionKey)
        sharedDefaults?.removeObject(forKey: Self.acceptedAtKey)
        hasAcceptedConsent = false
        capture("ai_consent_revoked", [
            "trigger": Trigger.settings.analyticsName,
            "consent_version": Self.currentConsentVersion,
            "diagnostic_schema": 2
        ])
        completePendingRequests(with: false)
    }

    func resetConsent() {
        userDefaults.removeObject(forKey: Self.acceptedVersionKey)
        userDefaults.removeObject(forKey: Self.acceptedAtKey)
        userDefaults.removeObject(forKey: Self.proactivelyPromptedByUserKey)
        sharedDefaults?.removeObject(forKey: Self.acceptedVersionKey)
        sharedDefaults?.removeObject(forKey: Self.acceptedAtKey)
        hasAcceptedConsent = false
        completePendingRequests(with: false)
    }

    private func persistConsentAcceptance() {
        let now = Date().timeIntervalSince1970
        userDefaults.set(Self.currentConsentVersion, forKey: Self.acceptedVersionKey)
        userDefaults.set(now, forKey: Self.acceptedAtKey)
        sharedDefaults?.set(Self.currentConsentVersion, forKey: Self.acceptedVersionKey)
        sharedDefaults?.set(now, forKey: Self.acceptedAtKey)
        hasAcceptedConsent = true
    }

    private func properties(for prompt: Prompt) -> [String: Any] {
        ["trigger": prompt.trigger.analyticsName,
         "consent_version": Self.currentConsentVersion, "diagnostic_schema": 2]
    }

    private func cancelRequest(_ id: UUID) {
        let continuation = pendingContinuations.removeValue(forKey: id)
        if pendingContinuations.isEmpty { activePrompt = nil }
        continuation?.resume(returning: false)
    }

    private func completePendingRequests(with value: Bool) {
        let continuations = Array(pendingContinuations.values)
        pendingContinuations.removeAll()
        activePrompt = nil
        continuations.forEach { $0.resume(returning: value) }
    }
}
