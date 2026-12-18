import Foundation
import SwiftUI
import AuthenticationServices
import GoogleSignIn
import OSLog
import Supabase
import CryptoKit

private enum AuthServiceError: LocalizedError {
    case invalidNonceLength
    case nonceGenerationFailed(OSStatus)

    var errorDescription: String? {
        switch self {
        case .invalidNonceLength:
            return L10n.text("error.auth.invalid_nonce_length")
        case .nonceGenerationFailed:
            return L10n.text("error.auth.nonce_generation_failed")
        }
    }
}

enum AuthState: Equatable {
    case checking
    case signedOut
    case signingIn
    case signedIn(userId: String)
}

enum AccountDeletionResult: Equatable {
    case deleted
    case cancelled
    case failed
}

struct AppleAccountIdentitySummary: Equatable {
    let isAppleLinked: Bool
    let expectedAppleSubs: Set<String>
}

enum AppleAccountIdentityInspector {
    static func inspect(user: User) -> AppleAccountIdentitySummary {
        let identityProviders = (user.identities ?? []).map(\.provider)
        var subs = Set<String>()
        for identity in user.identities ?? [] where identity.provider.caseInsensitiveCompare("apple") == .orderedSame {
            let trimmedId = identity.id.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmedId.isEmpty {
                subs.insert(trimmedId)
            }
            if let dataSub = identity.identityData?["sub"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines),
               !dataSub.isEmpty {
                subs.insert(dataSub)
            }
        }

        let appMetadataProvider = user.appMetadata["provider"]?.stringValue
        let appMetadataProviders = user.appMetadata["providers"]?.arrayValue?.compactMap(\.stringValue) ?? []
        return inspect(
            identityProviders: identityProviders,
            appleSubs: subs,
            appMetadataProvider: appMetadataProvider,
            appMetadataProviders: appMetadataProviders
        )
    }

    static func inspect(
        identityProviders: [String],
        appleSubs: Set<String>,
        appMetadataProvider: String?,
        appMetadataProviders: [String]
    ) -> AppleAccountIdentitySummary {
        let hasAppleIdentity = identityProviders.contains {
            $0.caseInsensitiveCompare("apple") == .orderedSame
        }
        let hasAppleAppProvider = appMetadataProvider?.caseInsensitiveCompare("apple") == .orderedSame
        let hasAppleAppProviders = appMetadataProviders.contains {
            $0.caseInsensitiveCompare("apple") == .orderedSame
        }
        return AppleAccountIdentitySummary(
            isAppleLinked: hasAppleIdentity || hasAppleAppProvider || hasAppleAppProviders,
            expectedAppleSubs: appleSubs
        )
    }
}

enum AccountDeletionRequestBuilder {
    private struct Payload: Encodable {
        let appleAuthorizationCode: String
    }

    static func makeRequest(
        baseURLString: String,
        accessToken: String,
        appleAuthorizationCode: String?
    ) throws -> URLRequest? {
        guard let url = URL(string: baseURLString + "/auth/account") else { return nil }
        var request = URLRequest(url: url)
        request.httpMethod = "DELETE"
        request.timeoutInterval = 30
        request.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization")

        if let trimmedCode = appleAuthorizationCode?.trimmingCharacters(in: .whitespacesAndNewlines),
           !trimmedCode.isEmpty {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(Payload(appleAuthorizationCode: trimmedCode))
        }
        return request
    }

    static func userFacingErrorMessage(from responseData: Data) -> String? {
        struct ErrorEnvelope: Decodable {
            let code: String?
        }
        guard let envelope = try? JSONDecoder().decode(ErrorEnvelope.self, from: responseData),
              let code = envelope.code else {
            return nil
        }
        switch code {
        case "ACCOUNT_APPLE_IDENTITY_MISMATCH":
            return AppErrorCode.authAppleIdentityMismatch.message
        case "ACCOUNT_APPLE_REVOKE_FAILED", "ACCOUNT_APPLE_REVOKE_NOT_CONFIGURED":
            return AppErrorCode.authAppleRevokeFailed.message
        default:
            return nil
        }
    }
}

struct AuthSessionSnapshot: Equatable, Sendable {
    let userId: String
    let token: String
    let generation: UInt64
}

struct AuthSessionIdentity: Equatable, Sendable {
    let userId: String?
    let generation: UInt64
}

enum AuthSessionSnapshotResolver {
    static func resolve(
        initial: AuthSessionIdentity,
        fetchedUserId: String,
        token: String,
        current: AuthSessionIdentity
    ) -> AuthSessionSnapshot? {
        guard !token.isEmpty,
              let initialUserId = initial.userId,
              initial == current,
              fetchedUserId.caseInsensitiveCompare(initialUserId) == .orderedSame else {
            return nil
        }
        return AuthSessionSnapshot(
            userId: initialUserId,
            token: token,
            generation: initial.generation
        )
    }
}

@MainActor
final class AuthService: ObservableObject {
    static let shared = AuthService()
    static let cachedSessionTokenKey = "syncAuthToken"
    static let lastAuthenticatedUserIdKey = "auth.lastAuthenticatedUserId"
    private static let logger = Logger(subsystem: "com.chillnote.app", category: "auth")

    // Initialize Supabase Client
    let supabase = SupabaseClient(
        supabaseURL: AppConfig.supabaseURL,
        supabaseKey: AppConfig.supabaseAnonKey,
        options: SupabaseClientOptions(
            auth: SupabaseClientOptions.AuthOptions(
                storage: MigratingAuthLocalStorage(
                    primary: SharedAuthSessionStorage.sharedKeychain,
                    fallback: KeychainLocalStorage()
                ),
                autoRefreshToken: true,
                emitLocalSessionAsInitialSession: true
            )
        )
    )

    private var syncSessionGeneration: UInt64 = 0
    private var isSignOutInProgress = false
    @Published private(set) var state: AuthState = .checking {
        didSet {
            if oldValue != state {
                syncSessionGeneration &+= 1
                FollowingStore.shared.reset()
                switch state {
                case .signedIn(let userId): ProductAnalytics.shared.synchronizeUser(userId)
                case .signedOut: ProductAnalytics.shared.synchronizeUser(nil)
                case .checking, .signingIn: break
                }
            }
        }
    }
    @Published var errorMessage: String?
    @Published var currentUser: User?
    
    // To prevent replay attacks with Apple Sign In
    var currentNonce: String?
    private var activeAppleReauthCoordinator: AppleSignInCoordinator?

    var isSignedIn: Bool {
        if case .signedIn = state { return true }
        return false
    }

    /// If we have a local auth token, we can show home first while verifying session in background.
    var canOptimisticallyEnterHome: Bool {
        guard case .checking = state else { return false }
        return hasCachedSessionToken && lastAuthenticatedUserId != nil
    }

    /// Whether to render signed-in UI surfaces (account section, sign-out button, etc.).
    /// Returns true both when the session is confirmed (.signedIn) and when we are still
    /// checking but have a cached token, so the Settings page doesn't flash "Sign in"
    /// for users who are already logged in.
    var shouldShowSignedInUI: Bool {
        isSignedIn || canOptimisticallyEnterHome
    }
    
    var currentUserId: String? {
        if case .signedIn(let userId) = state {
            return userId
        }
        if case .checking = state {
            return lastAuthenticatedUserId
        }
        return nil
    }

    var confirmedUserId: String? {
        guard !isSignOutInProgress else { return nil }
        if case .signedIn(let userId) = state {
            return userId
        }
        return nil
    }
    
    var loginProvider: String {
        guard let user = currentUser else { return "email" }
        return user.identities?.first?.provider ?? "email"
    }

    private var hasCachedSessionToken: Bool {
        guard let token = UserDefaults.standard.string(forKey: Self.cachedSessionTokenKey)
            ?? SharedImportQueue.sharedDefaults()?.string(forKey: Self.cachedSessionTokenKey) else {
            return false
        }
        return !token.isEmpty
    }

    private var lastAuthenticatedUserId: String? {
        guard let userId = UserDefaults.standard.string(forKey: Self.lastAuthenticatedUserIdKey)
            ?? SharedImportQueue.sharedDefaults()?.string(forKey: Self.lastAuthenticatedUserIdKey) else {
            return nil
        }
        return userId.isEmpty ? nil : userId
    }

    private var sessionCheckGeneration = 0

    private init() {
        // Listen to Auth State Changes
        Task {
            for await (_, session) in supabase.auth.authStateChanges {
                await handleAuthStateChange(session)
            }
        }
        
        Task {
            await checkSession()
        }
    }

    func checkSession() async {
        sessionCheckGeneration += 1
        let generation = sessionCheckGeneration

        do {
            let session = try await supabase.auth.session
            guard generation == sessionCheckGeneration else { return }
            
            applyAuthenticatedSession(session)
            await StoreService.shared.refreshSubscriptionStatus()
        } catch {
            guard generation == sessionCheckGeneration else { return }
            handleSessionLookupFailure(error)
        }
    }

    func waitForSessionResolution(timeout: TimeInterval = 2.0) async {
        let deadline = Date().addingTimeInterval(timeout)
        while case .checking = state {
            guard Date() < deadline else { return }
            try? await Task.sleep(nanoseconds: 50_000_000)
        }
    }

    private func handleAuthStateChange(_ session: Session?) async {
        guard let session else {
            state = .signedOut
            clearCachedSession()
            return
        }

        if session.isExpired {
            await checkSession()
            return
        }

        applyAuthenticatedSession(session)
        await StoreService.shared.refreshSubscriptionStatus()
    }

    private func applyAuthenticatedSession(_ session: Session) {
        guard !isSignOutInProgress else { return }
        persistSession(session)
        state = .signedIn(userId: session.user.id.uuidString)
        currentUser = session.user
    }

    private func handleSessionLookupFailure(_ error: Error) {
        if isMissingSessionError(error) || !hasCachedSessionToken {
            state = .signedOut
            clearCachedSession()
        }
    }

    private func isMissingSessionError(_ error: Error) -> Bool {
        let text = "\(error) \(error.localizedDescription)".lowercased()
        return text.contains("sessionnotfound")
            || text.contains("session not found")
            || text.contains("auth session missing")
            || text.contains("missing session")
    }
    
    // MARK: - Apple Sign In
    
    // Call this from SignInWithAppleButton.onRequest
    func handleAppleRequest(_ request: ASAuthorizationAppleIDRequest) {
        let nonce: String
        do {
            nonce = try randomNonceString()
        } catch {
            currentNonce = nil
            errorMessage = AppErrorCode.authAppleInitFailed.message
            return
        }
        currentNonce = nonce
        request.requestedScopes = [.fullName, .email]
        request.nonce = sha256(nonce)
    }

    func signInWithApple(_ credential: ASAuthorizationAppleIDCredential) async -> Bool {
        ProductAnalytics.shared.capture("login_started", properties: ["provider": "apple"])
        errorMessage = nil
        state = .signingIn
        
        guard let idTokenData = credential.identityToken,
              let idToken = String(data: idTokenData, encoding: .utf8),
              let nonce = currentNonce else {
            ProductAnalytics.shared.capture("login_failed", properties: [
                "provider": "apple", "error_code": "credential_missing",
                "error_stage": "credential", "error_category": "authentication", "diagnostic_schema": 2
            ])
            errorMessage = AppErrorCode.authInvalidAppleCredential.message
            state = .signedOut
            return false
        }
        
        do {
            try await supabase.auth.signInWithIdToken(credentials: .init(
                provider: .apple,
                idToken: idToken,
                nonce: nonce
            ))
            await checkSession()
            ProductAnalytics.shared.capture(
                isSignedIn ? "login_completed" : "login_failed",
                properties: ["provider": "apple", "error_code": isSignedIn ? "none" : "session_missing"]
            )
            return isSignedIn
        } catch {
            let failure = ClientFailureAnalytics.login(error, stage: "token_exchange")
            ProductAnalytics.shared.capture("login_\(failure.outcome)", properties:
                failure.properties.merging(["provider": "apple"]) { _, new in new })
            Self.logger.error("Apple sign in failed: \(error.localizedDescription, privacy: .public)")
            errorMessage = failure.outcome == "cancelled" ? nil : error.localizedDescription
            state = .signedOut
            return false
        }
    }
    
    // MARK: - Google Sign In
    func signInWithGoogle() async -> Bool {
        ProductAnalytics.shared.capture("login_started", properties: ["provider": "google"])
        errorMessage = nil
        state = .signingIn
        
        guard let windowScene = UIApplication.shared.connectedScenes.first as? UIWindowScene,
              let rootViewController = windowScene.windows.first?.rootViewController else {
            ProductAnalytics.shared.capture("login_failed", properties: [
                "provider": "google", "error_code": "presentation_unavailable",
                "error_stage": "presentation", "error_category": "configuration", "diagnostic_schema": 2
            ])
            errorMessage = AppErrorCode.authRootViewControllerMissing.message
            state = .signedOut
            return false
        }
        
        var stage = "provider"
        do {
            let result = try await GIDSignIn.sharedInstance.signIn(withPresenting: rootViewController)
            guard let idToken = result.user.idToken?.tokenString else {
                ProductAnalytics.shared.capture("login_failed", properties: [
                    "provider": "google", "error_code": "credential_missing",
                    "error_stage": "credential", "error_category": "authentication", "diagnostic_schema": 2
                ])
                errorMessage = AppErrorCode.authGoogleTokenMissing.message
                state = .signedOut
                return false
            }
            
            stage = "token_exchange"
            try await supabase.auth.signInWithIdToken(credentials: .init(
                provider: .google,
                idToken: idToken
            ))
            await checkSession()
            ProductAnalytics.shared.capture(
                isSignedIn ? "login_completed" : "login_failed",
                properties: ["provider": "google", "error_code": isSignedIn ? "none" : "session_missing"]
            )
            return isSignedIn
        } catch {
            let failure = ClientFailureAnalytics.login(error, stage: stage)
            ProductAnalytics.shared.capture("login_\(failure.outcome)", properties:
                failure.properties.merging(["provider": "google"]) { _, new in new })
            if failure.outcome == "cancelled" {
                errorMessage = nil
                state = .signedOut
                return false
            }
            Self.logger.error("Google sign in failed: \(error.localizedDescription, privacy: .public)")
            errorMessage = error.localizedDescription
            state = .signedOut
            return false
        }
    }
    
    func signOut() {
        guard !isSignOutInProgress else { return }
        // Stop new sync work and invalidate every captured auth snapshot before
        // awaiting push cleanup or the Supabase network request. Otherwise a
        // response can pass its final generation check after the user already
        // tapped Sign Out.
        isSignOutInProgress = true
        syncSessionGeneration &+= 1
        Task {
            await PushNotificationManager.shared.deactivateCurrentDevice()
            do {
                try await supabase.auth.signOut()
            } catch {
                Self.logger.error("Supabase sign out failed: \(error.localizedDescription, privacy: .public)")
            }
            state = .signedOut
            currentUser = nil
            clearCachedSession()
            isSignOutInProgress = false
        }
    }
    
    func deleteAccount() async -> AccountDeletionResult {
        errorMessage = nil
        guard let userID = confirmedUserId, !userID.isEmpty else { return .failed }
        let initial = AuthSessionIdentity(userId: userID, generation: syncSessionGeneration)

        let session: Session
        do {
            session = try await supabase.auth.session
        } catch {
            Self.logger.error("Failed to load session before account deletion: \(error.localizedDescription, privacy: .public)")
            errorMessage = shouldRetryAuthNetworkError(error) ? L10n.text("auth.login.error.network") : nil
            return .failed
        }

        guard let snapshot = AuthSessionSnapshotResolver.resolve(
            initial: initial,
            fetchedUserId: session.user.id.uuidString,
            token: session.accessToken,
            current: AuthSessionIdentity(userId: confirmedUserId, generation: syncSessionGeneration)
        ) else { return .failed }
        let inspectedUser: User
        if session.user.identities == nil {
            inspectedUser = (try? await supabase.auth.user()) ?? session.user
        } else {
            inspectedUser = session.user
        }

        guard inspectedUser.id == session.user.id, isCurrentSyncSession(snapshot) else { return .failed }
        let appleSummary = AppleAccountIdentityInspector.inspect(user: inspectedUser)
        var appleAuthorizationCode: String?

        if appleSummary.isAppleLinked {
            switch await requestAppleReauthorizationCode(expectedAppleSubs: appleSummary.expectedAppleSubs) {
            case .code(let code):
                appleAuthorizationCode = code
            case .cancelled:
                return .cancelled
            case .failed(let message):
                errorMessage = message
                return .failed
            }
        }

        // Apple authentication can outlive the session that opened Settings.
        guard isCurrentSyncSession(snapshot) else { return .failed }
        guard let request = try? AccountDeletionRequestBuilder.makeRequest(
            baseURLString: AppConfig.backendBaseURL,
            accessToken: session.accessToken,
            appleAuthorizationCode: appleAuthorizationCode
        ) else {
            return .failed
        }

        // Block concurrent background syncs from committing stale data while
        // account deletion is executing on the server.
        isSignOutInProgress = true
        syncSessionGeneration &+= 1

        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse else {
                isSignOutInProgress = false
                return .failed
            }

            guard http.statusCode == 200 else {
                isSignOutInProgress = false
                errorMessage = AccountDeletionRequestBuilder.userFacingErrorMessage(from: data)
                Self.logger.error("Delete account failed with HTTP \(http.statusCode, privacy: .public)")
                return .failed
            }

            await completeLocalAccountDeletionCleanup(userID: snapshot.userId)
            return .deleted
        } catch {
            isSignOutInProgress = false
            Self.logger.error("Delete account failed: \(error.localizedDescription, privacy: .public)")
            if shouldRetryAuthNetworkError(error) {
                errorMessage = L10n.text("auth.login.error.network")
            }
            return .failed
        }
    }

    private enum AppleReauthorizationOutcome {
        case code(String)
        case cancelled
        case failed(String)
    }

    private func requestAppleReauthorizationCode(
        expectedAppleSubs: Set<String>
    ) async -> AppleReauthorizationOutcome {
        let nonce: String
        do {
            nonce = try randomNonceString()
        } catch {
            return .failed(AppErrorCode.authAppleInitFailed.message)
        }

        let coordinator = AppleSignInCoordinator()
        activeAppleReauthCoordinator = coordinator
        defer { activeAppleReauthCoordinator = nil }

        let result: Result<ASAuthorization, Error> = await withCheckedContinuation { continuation in
            coordinator.start(
                configure: { request in
                    // Re-authentication for token revocation does not need email/name scopes.
                    request.requestedScopes = []
                    request.nonce = self.sha256(nonce)
                },
                onCompletion: { authorizationResult in
                    continuation.resume(returning: authorizationResult)
                }
            )
        }

        switch result {
        case .failure(let error):
            if let authError = error as? ASAuthorizationError, authError.code == .canceled {
                return .cancelled
            }
            Self.logger.error("Apple re-authentication failed before account deletion: \(error.localizedDescription, privacy: .public)")
            return .failed(AppErrorCode.authAppleRevokeFailed.message)

        case .success(let authorization):
            guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
                  let codeData = credential.authorizationCode,
                  let code = String(data: codeData, encoding: .utf8)?
                    .trimmingCharacters(in: .whitespacesAndNewlines),
                  !code.isEmpty else {
                return .failed(AppErrorCode.authInvalidAppleCredential.message)
            }

            if !expectedAppleSubs.isEmpty && !expectedAppleSubs.contains(credential.user) {
                Self.logger.warning("Apple re-authentication returned a different Apple account than the signed-in user")
                return .failed(AppErrorCode.authAppleIdentityMismatch.message)
            }

            return .code(code)
        }
    }

    private func completeLocalAccountDeletionCleanup(userID: String) async {
        await AccountLocalDataCleaner.shared.purgeDeletedAccount(userId: userID)
        guard currentUserId?.caseInsensitiveCompare(userID) == .orderedSame else {
            isSignOutInProgress = false
            return
        }

        await RevenueCatService.shared.logOutIfNeeded()
        GIDSignIn.sharedInstance.signOut()

        do {
            // The backend has already deleted the Supabase Auth user, so clear local
            // session & Keychain state without a doomed remote logout call.
            try await supabase.auth.signOut(scope: .local)
        } catch {
            Self.logger.error("Local Supabase sign out failed after account deletion: \(error.localizedDescription, privacy: .public)")
        }

        state = .signedOut
        currentUser = nil
        clearCachedSession()
        isSignOutInProgress = false
    }
    
    // MARK: - Helpers
    
    private func randomNonceString(length: Int = 32) throws -> String {
        guard length > 0 else {
            throw AuthServiceError.invalidNonceLength
        }
        var randomBytes = [UInt8](repeating: 0, count: length)
        let errorCode = SecRandomCopyBytes(kSecRandomDefault, randomBytes.count, &randomBytes)
        if errorCode != errSecSuccess {
            throw AuthServiceError.nonceGenerationFailed(errorCode)
        }
        
        let charset: [Character] = Array("0123456789ABCDEFGHIJKLMNOPQRSTUVXYZabcdefghijklmnopqrstuvwxyz-._")
        
        let nonce = randomBytes.map { byte in
            charset[Int(byte) % charset.count]
        }.reduce("") { partialResult, char in
            partialResult + String(char)
        }
        
        return nonce
    }

    private func sha256(_ input: String) -> String {
        let inputData = Data(input.utf8)
        let hashedData = SHA256.hash(data: inputData)
        let hashString = hashedData.compactMap {
            return String(format: "%02x", $0)
        }.joined()
        return hashString
    }
    
    // MARK: - Email OTP Sign In

    private func normalizeEmail(_ email: String) -> String {
        email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    private func normalizeCode(_ code: String) -> String {
        code.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func userFacingEmailOTPErrorMessage(for error: Error) -> String {
        let message = error.localizedDescription.lowercased()

        if message.contains("token")
            || message.contains("otp")
            || message.contains("code")
            || message.contains("expired")
            || message.contains("invalid") {
            return L10n.text("auth.login.error.invalid_verification_code")
        }

        return L10n.text("auth.login.error.verification_failed")
    }

    private func userFacingEmailOTPRequestErrorMessage(for error: Error) -> String {
        if shouldRetryAuthNetworkError(error) {
            return L10n.text("auth.login.error.network")
        }

        let message = error.localizedDescription.lowercased()
        if message.contains("rate limit")
            || message.contains("too many requests")
            || message.contains("429") {
            return L10n.text("auth.login.error.too_many_requests")
        }

        return L10n.text("auth.login.error.send_failed")
    }

    private func shouldRetryAuthNetworkError(_ error: Error) -> Bool {
        let nsError = error as NSError
        guard nsError.domain == NSURLErrorDomain else { return false }

        switch nsError.code {
        case NSURLErrorNetworkConnectionLost,
             NSURLErrorTimedOut,
             NSURLErrorCannotConnectToHost,
             NSURLErrorCannotFindHost,
             NSURLErrorNotConnectedToInternet:
            return true
        default:
            return false
        }
    }

    private func retryAuthRequest(
        maxAttempts: Int = 3,
        operation: () async throws -> Void
    ) async throws {
        var lastError: Error?

        for attempt in 1...maxAttempts {
            do {
                try await operation()
                return
            } catch {
                lastError = error
                guard attempt < maxAttempts, shouldRetryAuthNetworkError(error) else {
                    throw error
                }

                let delay = UInt64(attempt) * 700_000_000
                try? await Task.sleep(nanoseconds: delay)
            }
        }

        if let lastError {
            throw lastError
        }
    }

    func signInWithEmailOTP(email: String) async -> Bool {
        errorMessage = nil
        let normalizedEmail = normalizeEmail(email)

        if AppConfig.usesReviewPassword(normalizedEmail) {
            // For App Review accounts, skip sending real email OTP.
            return true
        }
        
        do {
            try await retryAuthRequest {
                try await supabase.auth.signInWithOTP(email: normalizedEmail)
            }
            return true
        } catch {
            Self.logger.error("Email OTP request failed: \(error.localizedDescription, privacy: .public)")
            errorMessage = userFacingEmailOTPRequestErrorMessage(for: error)
            return false
        }
    }
    
    func verifyEmailOTP(email: String, code: String) async -> Bool {
        ProductAnalytics.shared.capture("login_started", properties: ["provider": "email_otp"])
        errorMessage = nil
        let normalizedEmail = normalizeEmail(email)
        let normalizedCode = normalizeCode(code)

        do {
            if AppConfig.usesReviewPassword(normalizedEmail) {
                try await supabase.auth.signIn(email: normalizedEmail, password: normalizedCode)
            } else {
                try await retryAuthRequest {
                    try await supabase.auth.verifyOTP(
                        email: normalizedEmail,
                        token: normalizedCode,
                        type: .email
                    )
                }
            }
            await checkSession()
            ProductAnalytics.shared.capture(
                isSignedIn ? "login_completed" : "login_failed",
                properties: ["provider": "email_otp", "error_code": isSignedIn ? "none" : "session_missing"]
            )
            return isSignedIn
        } catch {
            ProductAnalytics.shared.capture("login_failed", properties: [
                "provider": "email_otp",
                "error_code": "verification_failed"
            ])
            Self.logger.error("Email OTP verification failed: \(error.localizedDescription, privacy: .public)")
            errorMessage = userFacingEmailOTPErrorMessage(for: error)
            return false
        }
    }
    // MARK: - Token Helper

    /// Captures account identity and bearer token as one logical auth snapshot.
    /// If an account transition occurs while Supabase is loading/refreshing the
    /// session, no snapshot is returned and sync must not start.
    func syncSessionSnapshot() async -> AuthSessionSnapshot? {
        let initial = AuthSessionIdentity(
            userId: confirmedUserId,
            generation: syncSessionGeneration
        )
        guard initial.userId != nil else { return nil }

        do {
            let session = try await supabase.auth.session
            let current = AuthSessionIdentity(
                userId: confirmedUserId,
                generation: syncSessionGeneration
            )
            guard let snapshot = AuthSessionSnapshotResolver.resolve(
                initial: initial,
                fetchedUserId: session.user.id.uuidString,
                token: session.accessToken,
                current: current
            ) else {
                return nil
            }
            persistSession(session)
            return snapshot
        } catch {
            handleSessionLookupFailure(error)
            return nil
        }
    }

    func isCurrentSyncSession(_ snapshot: AuthSessionSnapshot) -> Bool {
        syncSessionGeneration == snapshot.generation
            && confirmedUserId?.caseInsensitiveCompare(snapshot.userId) == .orderedSame
    }
    
    func getSessionToken() async -> String? {
        do {
            let session = try await supabase.auth.session
            if let confirmedUserId,
               session.user.id.uuidString.caseInsensitiveCompare(confirmedUserId) != .orderedSame {
                return nil
            }
            persistSession(session)
            if !isSignedIn {
                applyAuthenticatedSession(session)
            }
            return session.accessToken
        } catch {
            handleSessionLookupFailure(error)
            return nil
        }
    }

    private func persistSession(_ session: Session) {
        UserDefaults.standard.set(session.accessToken, forKey: Self.cachedSessionTokenKey)
        UserDefaults.standard.set(session.user.id.uuidString, forKey: Self.lastAuthenticatedUserIdKey)
        SharedImportQueue.sharedDefaults()?.set(session.accessToken, forKey: Self.cachedSessionTokenKey)
        SharedImportQueue.sharedDefaults()?.set(session.user.id.uuidString, forKey: Self.lastAuthenticatedUserIdKey)
    }

    private func clearCachedSession() {
        currentUser = nil
        UserDefaults.standard.removeObject(forKey: Self.cachedSessionTokenKey)
        UserDefaults.standard.removeObject(forKey: Self.lastAuthenticatedUserIdKey)
        SharedImportQueue.sharedDefaults()?.removeObject(forKey: Self.cachedSessionTokenKey)
        SharedImportQueue.sharedDefaults()?.removeObject(forKey: Self.lastAuthenticatedUserIdKey)
        StoreService.shared.resetForSignedOut()
    }
}
