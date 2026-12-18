import Foundation

struct OnboardingStateStore {
    private static let completedGlobalKey = "onboarding.hasCompleted"
    private static let completedPerUserKey = "onboarding.completedByUserId"
    private static let paywallGlobalKey = "onboarding.hasShownIntroPaywall"
    private static let paywallPerUserKey = "onboarding.introPaywallShownByUserId"
    private static let introViewedDeviceKey = "onboarding.introViewedOnDevice"

    /// Device-level: has the pre-login intro flow been viewed at least once on this device?
    /// Used to decide whether a signed-out user sees onboarding or jumps straight to login.
    static func hasViewedIntroOnDevice() -> Bool {
        UserDefaults.standard.bool(forKey: introViewedDeviceKey)
    }

    static func setHasViewedIntroOnDevice(_ value: Bool) {
        UserDefaults.standard.set(value, forKey: introViewedDeviceKey)
    }

    static func hasCompleted(for userId: String?) -> Bool {
        value(for: userId, perUserKey: completedPerUserKey, globalKey: completedGlobalKey)
    }

    static func setHasCompleted(_ value: Bool, for userId: String?) {
        setValue(value, for: userId, perUserKey: completedPerUserKey, globalKey: completedGlobalKey)
    }

    static func hasShownIntroPaywall(for userId: String?) -> Bool {
        return value(for: userId, perUserKey: paywallPerUserKey, globalKey: paywallGlobalKey)
    }

    static func setHasShownIntroPaywall(_ value: Bool, for userId: String?) {
        setValue(value, for: userId, perUserKey: paywallPerUserKey, globalKey: paywallGlobalKey)
    }

    static func clearUserData(for userId: String, defaults: UserDefaults = .standard) {
        for perUserKey in [completedPerUserKey, paywallPerUserKey] {
            if var map = defaults.dictionary(forKey: perUserKey) as? [String: Bool] {
                for key in map.keys where key.caseInsensitiveCompare(userId) == .orderedSame {
                    map.removeValue(forKey: key)
                }
                defaults.set(map, forKey: perUserKey)
            }
        }
        defaults.removeObject(forKey: completedGlobalKey)
        defaults.removeObject(forKey: paywallGlobalKey)
    }

    private static func value(for userId: String?, perUserKey: String, globalKey: String) -> Bool {
        let defaults = UserDefaults.standard

        if let userId,
           let map = defaults.dictionary(forKey: perUserKey) as? [String: Bool],
           let value = map[userId] {
            return value
        }

        if userId != nil {
            return false
        }

        return defaults.bool(forKey: globalKey)
    }

    private static func setValue(_ value: Bool, for userId: String?, perUserKey: String, globalKey: String) {
        let defaults = UserDefaults.standard

        if let userId {
            var map = defaults.dictionary(forKey: perUserKey) as? [String: Bool] ?? [:]
            map[userId] = value
            defaults.set(map, forKey: perUserKey)
        }

        defaults.set(value, forKey: globalKey)
    }
}
