import Foundation

struct AppConfig {
    private static func nonEmptyString(_ value: String?) -> String? {
        guard let value else { return nil }
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }

    private static func stringConfig(_ key: String) -> String? {
        if let env = nonEmptyString(ProcessInfo.processInfo.environment[key]) {
            return env
        }
        if let plistValue = Bundle.main.object(forInfoDictionaryKey: key) as? String {
            return nonEmptyString(plistValue)
        }
        return nil
    }

    static let backendBaseURL: String = {
        if let env = ProcessInfo.processInfo.environment["BACKEND_BASE_URL"], !env.isEmpty {
            return env
        }
        return "https://api.chillnoteai.com"
    }()
    
    // Supabase Configuration
    static let supabaseURL = URL(string: "https://qsyhkpaeyzhjojdvbntq.supabase.co")!
    static let supabaseAnonKey = "sb_publishable_smWWadjejdbKYvmg3fidsg_41XPu70e" 

    // RevenueCat public Apple SDK key. It is safe to ship in the app bundle.
    // Keep the plist value empty until the RevenueCat project key is available.
    static var revenueCatIOSAPIKey: String? {
        guard let key = stringConfig("REVENUECAT_IOS_API_KEY"),
              key.hasPrefix("appl_"),
              !key.contains("REPLACE") else {
            return nil
        }
        return key
    }

    // Only selects the Supabase sign-in method. The server verifies the password and membership.
    static func usesReviewPassword(_ email: String) -> Bool {
        email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == "appreview@chillnoteai.com"
    }
}
