import Foundation
import OSLog
import StoreKit
import RevenueCat

enum SubscriptionTier: String, CaseIterable {
    case free
    case pro
}

enum CreditFeature: String {
    case voice
    case agentRecipe = "agent_recipe"
    case chat
    case `import` = "import"
}

enum CreditAuthorizationResult: Equatable {
    case authorized
    case insufficientCredits
    case unavailable
}

struct SubscriptionPeriodDescriptor: Equatable {
    enum Unit: Equatable {
        case day
        case week
        case month
        case year
    }

    let unit: Unit
    let value: Int

    init(unit: Unit, value: Int) {
        self.unit = unit
        self.value = value
    }

    init?(storeKitPeriod: Product.SubscriptionPeriod?) {
        guard let storeKitPeriod else { return nil }

        let mappedUnit: Unit
        switch storeKitPeriod.unit {
        case .day:
            mappedUnit = .day
        case .week:
            mappedUnit = .week
        case .month:
            mappedUnit = .month
        case .year:
            mappedUnit = .year
        @unknown default:
            return nil
        }

        self.init(unit: mappedUnit, value: storeKitPeriod.value)
    }

    var totalMonths: Int? {
        switch unit {
        case .month:
            return value
        case .year:
            return value * 12
        case .day, .week:
            return nil
        }
    }

    var isAnnual: Bool {
        totalMonths == 12
    }

    var isWeekly: Bool {
        unit == .week && value == 1
    }

    var trialDayCount: Int? {
        switch unit {
        case .day:
            return value
        case .week:
            return value * 7
        case .month, .year:
            return nil
        }
    }

    func localizedDuration(locale: Locale = .current) -> String? {
        let formatter = DateComponentsFormatter()
        formatter.unitsStyle = .full
        formatter.maximumUnitCount = 1
        var calendar = Calendar.autoupdatingCurrent
        calendar.locale = locale
        formatter.calendar = calendar

        let components: DateComponents
        switch unit {
        case .day:
            formatter.allowedUnits = [.day]
            components = DateComponents(day: value)
        case .week:
            formatter.allowedUnits = [.weekOfMonth]
            components = DateComponents(weekOfMonth: value)
        case .month:
            formatter.allowedUnits = [.month]
            components = DateComponents(month: value)
        case .year:
            formatter.allowedUnits = [.year]
            components = DateComponents(year: value)
        }

        return formatter.string(from: components)
    }
}

struct IntroductoryOfferDescriptor: Equatable {
    enum PaymentMode: Equatable {
        case freeTrial
        case payAsYouGo
        case payUpFront
    }

    let paymentMode: PaymentMode
    let period: SubscriptionPeriodDescriptor

    init(paymentMode: PaymentMode, period: SubscriptionPeriodDescriptor) {
        self.paymentMode = paymentMode
        self.period = period
    }

    init?(storeKitOffer: Product.SubscriptionOffer?) {
        guard let storeKitOffer,
              let period = SubscriptionPeriodDescriptor(storeKitPeriod: storeKitOffer.period) else {
            return nil
        }

        let mappedMode: PaymentMode
        switch storeKitOffer.paymentMode {
        case .freeTrial:
            mappedMode = .freeTrial
        case .payAsYouGo:
            mappedMode = .payAsYouGo
        case .payUpFront:
            mappedMode = .payUpFront
        default:
            return nil
        }

        self.init(paymentMode: mappedMode, period: period)
    }

    var isFreeTrial: Bool {
        paymentMode == .freeTrial
    }
}

struct SubscriptionDisplayInfo: Equatable {
    let isAnnual: Bool
    let isWeekly: Bool
    let badgeText: String
    let ctaText: String
    let billingPeriodText: String
    let equivalentMonthlyText: String?
    let equivalentWeeklyText: String?
    let renewalText: String?
    let trialDurationText: String?
    let trialDayCount: Int?

    var hasFreeTrial: Bool {
        trialDurationText != nil
    }

    static func build(
        price: Decimal,
        priceFormatStyle: Decimal.FormatStyle.Currency,
        billingPeriod: SubscriptionPeriodDescriptor?,
        introductoryOffer: IntroductoryOfferDescriptor?,
        isEligibleForIntroOffer: Bool,
        locale: Locale = .current
    ) -> SubscriptionDisplayInfo {
        let priceText = price.formatted(priceFormatStyle)
        let isAnnual = billingPeriod?.isAnnual == true
        let isWeekly = billingPeriod?.isWeekly == true
        let billingPeriodText = String(
            localized: isAnnual ? "subscription.billing_period.yearly" : "subscription.billing_period.weekly",
            locale: locale
        )

        let eligibleFreeTrial = isAnnual
            && isEligibleForIntroOffer
            && introductoryOffer?.isFreeTrial == true
        let trialDurationText = eligibleFreeTrial
            ? introductoryOffer?.period.localizedDuration(locale: locale)
            : nil
        let trialDayCount = eligibleFreeTrial
            ? introductoryOffer?.period.trialDayCount
            : nil

        let badgeText: String
        if let trialDurationText {
            badgeText = String(
                localized: "subscription.badge.free_trial",
                locale: locale
            )
            .replacingOccurrences(of: "%@", with: trialDurationText.uppercased(with: locale))
        } else {
            badgeText = String(
                localized: isAnnual ? "subscription.badge.best_value" : "subscription.badge.flexible",
                locale: locale
            )
        }

        let ctaText: String
        if let trialDurationText {
            ctaText = String(
                localized: "subscription.cta.start_free_trial",
                locale: locale
            )
            .replacingOccurrences(of: "%@", with: trialDurationText)
        } else {
            ctaText = String(
                localized: isAnnual ? "subscription.cta.start_annual" : "subscription.cta.start_weekly",
                locale: locale
            )
        }

        let equivalentMonthlyText: String?
        if isAnnual,
           let monthCount = billingPeriod?.totalMonths,
           monthCount > 0 {
            let monthlyPrice = price / Decimal(monthCount)
            let monthlyPriceText = monthlyPrice.formatted(priceFormatStyle)
            let template = String(
                localized: "subscription.equivalent_monthly_billed_yearly",
                locale: locale
            )
            equivalentMonthlyText = String(format: template, locale: locale, monthlyPriceText)
        } else {
            equivalentMonthlyText = nil
        }

        let equivalentWeeklyText: String?
        if isAnnual {
            let weeklyPrice = price / Decimal(52)
            equivalentWeeklyText = weeklyPrice.formatted(priceFormatStyle)
        } else {
            equivalentWeeklyText = nil
        }

        let renewalText: String?
        if let trialDurationText {
            let billedYearlyTemplate = String(
                localized: "subscription.price_per_year",
                locale: locale
            )
            let billedYearlyText = String(format: billedYearlyTemplate, locale: locale, priceText)
            let renewalTemplate = String(
                localized: "subscription.free_trial_then_price",
                locale: locale
            )
            renewalText = String(format: renewalTemplate, locale: locale, trialDurationText, billedYearlyText)
        } else {
            renewalText = nil
        }

        return SubscriptionDisplayInfo(
            isAnnual: isAnnual,
            isWeekly: isWeekly,
            badgeText: badgeText,
            ctaText: ctaText,
            billingPeriodText: billingPeriodText,
            equivalentMonthlyText: equivalentMonthlyText,
            equivalentWeeklyText: equivalentWeeklyText,
            renewalText: renewalText,
            trialDurationText: trialDurationText,
            trialDayCount: trialDayCount
        )
    }
}

private enum RevenueCatPurchaseTarget {
    case package(RevenueCat.Package)
    case product(RevenueCat.StoreProduct)
}

struct SubscriptionProduct: Identifiable {
    fileprivate let storeKitProduct: StoreKit.Product

    var id: String { storeKitProduct.id }
    var price: Decimal { storeKitProduct.price }
    var displayPrice: String { storeKitProduct.displayPrice }
    var priceFormatStyle: Decimal.FormatStyle.Currency { storeKitProduct.priceFormatStyle }
    var subscription: StoreKit.Product.SubscriptionInfo? { storeKitProduct.subscription }
}

@MainActor
class StoreService: ObservableObject {
    static let shared = StoreService()
    nonisolated private static let logger = Logger(subsystem: "com.chillnote.app", category: "store")

    @Published var currentTier: SubscriptionTier = .free
    @Published private(set) var subscriptionSyncRevision = 0
    @Published private var loadedProducts: [SubscriptionProduct] = []
    var availableProducts: [SubscriptionProduct] {
        productUserID == AuthService.shared.currentUserId ? loadedProducts : []
    }
    @Published var isPurchasing = false
    @Published var errorMessage: String?
    @Published var isLoadingProducts = false
    @Published var productsErrorMessage: String?
    @Published private(set) var introductoryOfferEligibleProductIds: Set<String> = []
    @Published private var pendingIntroductoryOfferProductIDs: Set<String> = []

    func isCheckingIntroductoryOffer(for product: SubscriptionProduct) -> Bool {
        productUserID == AuthService.shared.currentUserId && pendingIntroductoryOfferProductIDs.contains(product.id)
    }

    // Subscription Details
    @Published var subscriptionExpirationDate: Date?
    @Published var activeSubscriptionProductId: String?
    @Published private(set) var hasAppleBillingIssue = false

    // MARK: - Credit System
    /// Remaining AI credits for free users. Default 50 (new-user grant) — overwritten on first server sync.
    @Published var creditBalance: Int = 50
    @Published var hasFetchedCreditBalanceFromBackend = false

    private static let creditBalanceCacheKey = "cached_credit_balance"

    // MARK: - Credit API

    private func cancelBackgroundCreditRefresh() {
        backgroundCreditRefresh?.cancel()
        backgroundCreditRefresh = nil
    }

    /// Fetch current credit balance from the backend and update `creditBalance`.
    func fetchCreditBalance() async {
        // Pro users have unlimited access — no balance needed.
        if currentTier == .pro { return }

        let userID = AuthService.shared.currentUserId
        let token = await AuthService.shared.getSessionToken()
        guard !Task.isCancelled, AuthService.shared.currentUserId == userID else { return }
        guard let token, !token.isEmpty else {
            // Unauthenticated: restore from cache.
            let cached = UserDefaults.standard.integer(forKey: Self.creditBalanceCacheKey)
            creditBalance = cached
            hasFetchedCreditBalanceFromBackend = false
            return
        }

        let url = URL(string: "\(AppConfig.backendBaseURL)/credits/balance")!
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard !Task.isCancelled, AuthService.shared.currentUserId == userID else { return }
            guard let http = response as? HTTPURLResponse else { return }

            if http.statusCode == 401 {
                creditBalance = 0
                hasFetchedCreditBalanceFromBackend = false
                UserDefaults.standard.set(0, forKey: Self.creditBalanceCacheKey)
                return
            }
            guard (200...299).contains(http.statusCode) else { return }

            if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let balance = json["balance"] as? Int {
                creditBalance = balance
                hasFetchedCreditBalanceFromBackend = true
                UserDefaults.standard.set(balance, forKey: Self.creditBalanceCacheKey)
            }
        } catch {
            guard !Task.isCancelled, AuthService.shared.currentUserId == userID else { return }
            // Network failure: keep current (cached) value — fail open.
            let cached = UserDefaults.standard.integer(forKey: Self.creditBalanceCacheKey)
            creditBalance = cached
            hasFetchedCreditBalanceFromBackend = false
        }
    }

    func applyBackendCreditBalance(_ balance: Int?, tier: String?) {
        guard tier?.lowercased() != SubscriptionTier.pro.rawValue,
              let balance else { return }
        cancelBackgroundCreditRefresh()
        creditBalance = balance
        hasFetchedCreditBalanceFromBackend = true
        UserDefaults.standard.set(balance, forKey: Self.creditBalanceCacheKey)
    }

    /// Authorizes a metered feature without confusing service failures with exhausted credits.
    func consumeCredits(feature: CreditFeature) async -> CreditAuthorizationResult {
        await ensureSubscriptionStatusReadyForFeatureGate()

        if currentTier == .pro { return .authorized }

        guard AuthService.shared.confirmedUserId != nil else { return .unavailable }
        guard let token = await AuthService.shared.getSessionToken(), !token.isEmpty else { return .unavailable }

        let url = URL(string: "\(AppConfig.backendBaseURL)/credits/consume")!
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")

        let payload: [String: Any] = ["feature": feature.rawValue]
        request.httpBody = try? JSONSerialization.data(withJSONObject: payload)

        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse else { return .unavailable }

            if http.statusCode == 402 {
                // Insufficient credits.
                cancelBackgroundCreditRefresh()
                creditBalance = 0
                UserDefaults.standard.set(0, forKey: Self.creditBalanceCacheKey)
                if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                   let message = json["error"] as? String {
                    self.errorMessage = message
                }
                return .insufficientCredits
            }

            if (200...299).contains(http.statusCode),
               let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let newBalance = json["balance"] as? Int {
                cancelBackgroundCreditRefresh()
                creditBalance = newBalance
                UserDefaults.standard.set(newBalance, forKey: Self.creditBalanceCacheKey)
            }

            return (200...299).contains(http.statusCode) ? .authorized : .unavailable
        } catch {
            return .unavailable
        }
    }

    func authorizeVoiceRecordingStart() async -> CreditAuthorizationResult {
        await consumeCredits(feature: .voice)
    }
    
    // Product Identifiers
    private let recognizedProductIds: Set<String> = [
        "com.chillnote.pro.weekly",
        "com.chillnote.pro.yearly49",
        "com.chillnote.pro.yearly",
        "com.chillnote.pro.monthly"
    ]
    
    private var transactionListener: Task<Void, Error>?
    private struct BackendSubscriptionStatus: Decodable {
        let tier: String?
        let expiresAt: String?
        let activeProductId: String?
        let billingIssue: BackendBillingIssue?
    }

    private struct BackendBillingIssue: Decodable {
        let store: String
    }

    private struct CachedBackendSubscriptionStatus: Codable {
        let tier: String
        let expiresAt: String?
    }

    private struct BackendSubscriptionSnapshot {
        let tier: SubscriptionTier
        let expiresAt: Date?
        let isFreshFromBackend: Bool
        let hasAppleBillingIssue: Bool
        var explicitlyFree = false
    }

    private static let legacyBackendTierCacheKey = "cached_backend_subscription_tier"
    private static let backendTierCacheKeyPrefix = "cached_backend_subscription_tier."
    private var lastFreshSubscriptionStatusUserId: String?
    private var subscriptionStatusRefresh: (userID: String?, task: Task<Bool, Never>)?
    private var productUserID: String?
    private var productsLoadTask: Task<Void, Never>?
    private var productsLoadedAt: Date?
    private struct StoreKitCatalog {
        let products: [SubscriptionProduct]
        let trialProductIDs: Set<String>
        let trialEligibility: Task<Set<String>, Never>
    }
    private var storeKitPreload: (startedAt: Date, task: Task<StoreKitCatalog, Error>)?
    private var revenueCatIdentification: (userID: String, task: Task<Void, Never>)?
    private var backgroundCreditRefresh: Task<Void, Never>?
    
    init() {
        hydrateCachedSubscriptionStatusForLastAuthenticatedUser()
        preloadStoreKitCatalogIfNeeded()

        // Hydrate credit balance from cache immediately so UI is correct before first server sync.
        let cachedBalance = UserDefaults.standard.integer(forKey: Self.creditBalanceCacheKey)
        // If key has never been written, integer(forKey:) returns 0 — treat as new user with full grant.
        creditBalance = cachedBalance > 0 ? cachedBalance : 50

        // Start listening for transaction updates
        transactionListener = listenForTransactions()
        RevenueCatService.shared.setCustomerInfoObserver { [weak self] snapshot in
            self?.applyRevenueCatSnapshot(snapshot)
            Task { await self?.syncRevenueCatWithBackend(for: snapshot.appUserID) }
        }

        Task {
            await refreshSubscriptionStatus()
            if !hasFetchedCreditBalanceFromBackend { await fetchCreditBalance() }
        }
    }
    
    deinit {
        transactionListener?.cancel()
    }
    
    // MARK: - Transaction Listener
    
    private func listenForTransactions() -> Task<Void, Error> {
        return Task.detached {
            for await result in Transaction.updates {
                do {
                    let transaction = try self.checkVerified(result)
                    
                    // Keep the local UI in sync, but avoid rebinding subscriptions
                    // to whichever ChillScript account is currently signed in.
                    await self.updateSubscriptionStatus(syncActiveTransactionToBackend: false)

                    // Always finish a transaction
                    await transaction.finish()
                } catch {
                    Self.logger.error("Transaction verification failed: \(error.localizedDescription, privacy: .public)")
                }
            }
        }
    }
    
    // MARK: - Purchasing
    
    func purchase(
        _ product: SubscriptionProduct,
        analyticsPlacement: String = "unknown",
        paywallViewID: String? = nil
    ) async {
        guard !isPurchasing, currentTier != .pro,
              let userID = AuthService.shared.confirmedUserId else { return }
        guard AnnualPriceExperiment.newPurchaseVariant.allowedProductIdentifiers.contains(product.id) else {
            productsErrorMessage = L10n.text("store.error.no_subscription_products")
            return
        }
        guard let product = availableProducts.first(where: { $0.id == product.id }),
              !isCheckingIntroductoryOffer(for: product) else { return }
        isPurchasing = true
        defer { isPurchasing = false }
        errorMessage = nil

        await prepareRevenueCat(for: userID)?.value
        guard !Task.isCancelled, AuthService.shared.confirmedUserId == userID, currentTier != .pro else { return }
        let target = await revenueCatPurchaseTarget(for: product.id, userID: userID)
        guard !Task.isCancelled, AuthService.shared.confirmedUserId == userID, currentTier != .pro else { return }

        let attemptID = UUID().uuidString.lowercased()
        var analyticsProperties: [String: Any] = [
            "paywall_placement": analyticsPlacement,
            "purchase_attempt_id": attemptID,
            "plan_id": product.id
        ]
        if let paywallViewID { analyticsProperties["paywall_view_id"] = paywallViewID }
        ProductAnalytics.shared.capture("purchase_started", properties: analyticsProperties)
        do {
            if let target, RevenueCatService.shared.isIdentified(as: userID) {
                RevenueCatService.shared.setPurchaseAttribution(
                    placement: analyticsPlacement,
                    paywallViewID: paywallViewID,
                    purchaseAttemptID: attemptID
                )
                let result: (snapshot: RevenueCatEntitlementSnapshot, userCancelled: Bool)
                switch target {
                case .package(let package):
                    result = try await RevenueCatService.shared.purchase(package: package)
                case .product(let storeProduct):
                    result = try await RevenueCatService.shared.purchase(product: storeProduct)
                }
                guard !result.userCancelled else {
                    ProductAnalytics.shared.capture("purchase_cancelled", properties: analyticsProperties)
                    return
                }
                applyRevenueCatSnapshot(result.snapshot)
                // Keep the legacy Apple verifier populated during the migration
                // window, so a RevenueCat outage cannot strand an existing user.
                await updateSubscriptionStatus(syncActiveTransactionToBackend: true)
                await syncRevenueCatWithBackend(for: result.snapshot.appUserID)
            } else {
                let result = try await product.storeKitProduct.purchase()
                switch result {
                case .success(let verification):
                    let transaction = try checkVerified(verification)
                    await syncSubscriptionWithBackendIfNeeded(transaction)
                    await updateSubscriptionStatus(syncActiveTransactionToBackend: false)
                    await transaction.finish()
                case .userCancelled:
                    ProductAnalytics.shared.capture("purchase_cancelled", properties: analyticsProperties)
                case .pending:
                    break
                @unknown default:
                    break
                }
            }
        } catch {
            ProductAnalytics.shared.capture(
                "purchase_failed",
                properties: analyticsProperties.merging(ClientFailureAnalytics.purchase(
                    error, provider: target != nil ? "revenuecat" : "storekit2"
                )) { _, new in new }
            )
            errorMessage = String(
                format: L10n.text("store.error.purchase_failed"),
                error.localizedDescription
            )
        }
    }
    
    func restorePurchases() async {
        guard !isPurchasing, let userID = AuthService.shared.confirmedUserId else { return }
        isPurchasing = true
        defer { isPurchasing = false }
        errorMessage = nil

        await prepareRevenueCat(for: userID)?.value
        guard !Task.isCancelled, AuthService.shared.confirmedUserId == userID else { return }

        do {
            if RevenueCatService.shared.isIdentified(as: userID) {
                let snapshot = try await RevenueCatService.shared.restorePurchases()
                applyRevenueCatSnapshot(snapshot)
                await updateSubscriptionStatus(syncActiveTransactionToBackend: true)
                await syncRevenueCatWithBackend(for: snapshot.appUserID)
            } else {
                try await AppStore.sync()
                await updateSubscriptionStatus(syncActiveTransactionToBackend: true)
            }
        } catch {
            errorMessage = String(
                format: L10n.text("store.error.restore_failed"),
                error.localizedDescription
            )
        }
    }

    func refreshSubscriptionStatus(waitForCreditBalance: Bool = true) async {
        guard !Task.isCancelled else { return }
        let userID = AuthService.shared.currentUserId
        let task = sharedSubscriptionStatusRefresh(for: userID)
        _ = await task.value
        if waitForCreditBalance, !Task.isCancelled, AuthService.shared.currentUserId == userID {
            await backgroundCreditRefresh?.value
        }
    }

    func confirmedFreeForIntroPaywall(userID: String) async -> Bool {
        guard AuthService.shared.currentUserId == userID else { return false }
        let confirmedFree = await sharedSubscriptionStatusRefresh(for: userID).value
        return confirmedFree && AuthService.shared.confirmedUserId == userID && currentTier == .free
    }

    private func sharedSubscriptionStatusRefresh(for userID: String?) -> Task<Bool, Never> {
        if let subscriptionStatusRefresh, subscriptionStatusRefresh.userID == userID {
            return subscriptionStatusRefresh.task
        }
        cancelSubscriptionStatusRefresh()
        let task = Task {
            defer { if !Task.isCancelled { subscriptionStatusRefresh = nil } }
            guard !Task.isCancelled, AuthService.shared.currentUserId == userID else { return false }
            return await updateSubscriptionStatus(syncActiveTransactionToBackend: false, isSharedRefresh: true)
        }
        subscriptionStatusRefresh = (userID, task)
        return task
    }

    private func cancelSubscriptionStatusRefresh() {
        subscriptionStatusRefresh?.task.cancel()
        subscriptionStatusRefresh = nil
    }

    private func prepareRevenueCat(for userID: String) -> Task<Void, Never>? {
        guard RevenueCatService.shared.configured else { return nil }
        if let revenueCatIdentification, revenueCatIdentification.userID == userID {
            return revenueCatIdentification.task
        }
        revenueCatIdentification?.task.cancel()
        let task = Task {
            await refreshSubscriptionStatus(waitForCreditBalance: false)
            guard !Task.isCancelled, AuthService.shared.currentUserId == userID else { return }
            let snapshot = await RevenueCatService.shared.identify(
                userID: userID,
                migrateLegacyPurchase: currentTier == .pro
            )
            if snapshot == nil, !Task.isCancelled, AuthService.shared.currentUserId == userID {
                revenueCatIdentification = nil
            }
        }
        revenueCatIdentification = (userID, task)
        return task
    }

    func ensureSubscriptionStatusReadyForFeatureGate() async {
        hydrateCachedSubscriptionStatusForCurrentUserIfNeeded()

        guard currentTier != .pro else { return }
        guard AuthService.shared.currentUserId != nil else { return }

        if AuthService.shared.confirmedUserId == nil {
            await AuthService.shared.waitForSessionResolution()
        }

        guard statusNeedsBackendConfirmationForCurrentUser else { return }
        await refreshSubscriptionStatus()
    }

    func resetForSignedOut() {
        cancelSubscriptionStatusRefresh()
        revenueCatIdentification?.task.cancel()
        revenueCatIdentification = nil
        currentTier = .free
        subscriptionExpirationDate = nil
        activeSubscriptionProductId = nil
        hasAppleBillingIssue = false
        resetProductLoading(for: nil)
        cancelBackgroundCreditRefresh()
        lastFreshSubscriptionStatusUserId = nil
        creditBalance = 0
        hasFetchedCreditBalanceFromBackend = false
        UserDefaults.standard.removeObject(forKey: Self.legacyBackendTierCacheKey)
        UserDefaults.standard.removeObject(forKey: Self.creditBalanceCacheKey)
    }

    func clearCachedUserData(for userId: String, defaults: UserDefaults = .standard) {
        for key in defaults.dictionaryRepresentation().keys where key.hasPrefix(Self.backendTierCacheKeyPrefix) {
            let storedUserId = String(key.dropFirst(Self.backendTierCacheKeyPrefix.count))
            if storedUserId.caseInsensitiveCompare(userId) == .orderedSame {
                defaults.removeObject(forKey: key)
            }
        }
        defaults.removeObject(forKey: Self.legacyBackendTierCacheKey)
        defaults.removeObject(forKey: Self.creditBalanceCacheKey)
        resetForSignedOut()
    }

    func refreshProducts() async {
        guard !Task.isCancelled else { return }
        guard let userID = AuthService.shared.currentUserId, !userID.isEmpty else {
            productsErrorMessage = L10n.text("store.error.no_subscription_products")
            return
        }
        if productUserID != userID {
            resetProductLoading(for: userID)
        }
        _ = prepareRevenueCat(for: userID)
        if let productsLoadTask {
            await productsLoadTask.value
            return
        }
        // Reuse a recent preload when the paywall opens right after sign-in.
        if let productsLoadedAt, productsLoadedAt.timeIntervalSinceNow > -60 {
            return
        }

        isLoadingProducts = loadedProducts.isEmpty
        productsErrorMessage = nil
        let task = Task {
            if !Task.isCancelled, AuthService.shared.currentUserId == userID {
                await fetchProducts(for: userID)
            }
            if !Task.isCancelled {
                productsLoadTask = nil
                isLoadingProducts = false
            }
        }
        productsLoadTask = task
        await task.value
    }

    private func resetProductLoading(for userID: String?) {
        productsLoadTask?.cancel()
        productsLoadTask = nil
        productUserID = userID
        productsLoadedAt = nil
        loadedProducts = []
        introductoryOfferEligibleProductIds = []
        pendingIntroductoryOfferProductIDs = []
        isLoadingProducts = false
        productsErrorMessage = nil
    }

    func subscriptionDisplayInfo(for product: SubscriptionProduct, locale: Locale = .current) -> SubscriptionDisplayInfo {
        let billingPeriod = SubscriptionPeriodDescriptor(storeKitPeriod: product.subscription?.subscriptionPeriod)
        let introductoryOffer = IntroductoryOfferDescriptor(storeKitOffer: product.subscription?.introductoryOffer)
        return SubscriptionDisplayInfo.build(
            price: product.price,
            priceFormatStyle: product.priceFormatStyle,
            billingPeriod: billingPeriod,
            introductoryOffer: introductoryOffer,
            isEligibleForIntroOffer: introductoryOfferEligibleProductIds.contains(product.id),
            locale: locale
        )
    }
    
    // MARK: - Data Fetching

    func preloadStoreKitCatalogIfNeeded() {
        if let storeKitPreload, storeKitPreload.startedAt.timeIntervalSinceNow > -60 { return }
        storeKitPreload?.task.cancel()
        // StoreKit can load the catalog while the user signs in.
        storeKitPreload = (Date(), Task { try await Self.loadStoreKitCatalog() })
    }

    private func revenueCatPurchaseTarget(for productID: String, userID: String) async -> RevenueCatPurchaseTarget? {
        let revenueCat = RevenueCatService.shared
        guard revenueCat.isIdentified(as: userID) else { return nil }
        do {
            let packages = try await revenueCat.packages(
                offeringIdentifier: AnnualPriceExperiment.newPurchaseVariant.offeringIdentifier
            )
            if let package = packages.first(where: {
                Self.baseProductIdentifier($0.storeProduct.productIdentifier) == productID
            }) {
                return .package(package)
            }
            // Keep the same App Store product when the configured offering has no matching package.
            guard !Task.isCancelled, revenueCat.isIdentified(as: userID) else { return nil }
            let products = await revenueCat.storeProducts(identifiers: [productID])
            return products.first(where: { Self.baseProductIdentifier($0.productIdentifier) == productID })
                .map(RevenueCatPurchaseTarget.product)
        } catch {
            Self.logger.warning("Assigned RevenueCat Offering unavailable; keeping same-price StoreKit fallback: \(error.localizedDescription, privacy: .public)")
            return nil
        }
    }

    private func fetchProducts(for userID: String) async {
        do {
            let preload = storeKitPreload
            storeKitPreload = nil
            let catalog: StoreKitCatalog
            if let preload, preload.startedAt.timeIntervalSinceNow > -60,
               let preloaded = try? await preload.task.value, !preloaded.products.isEmpty {
                catalog = preloaded
            } else {
                preload?.task.cancel()
                guard !Task.isCancelled else { return }
                catalog = try await Self.loadStoreKitCatalog()
            }
            guard !Task.isCancelled, AuthService.shared.currentUserId == userID else { return }
            introductoryOfferEligibleProductIds = []
            pendingIntroductoryOfferProductIDs = catalog.trialProductIDs
            loadedProducts = catalog.products
            isLoadingProducts = false
            if loadedProducts.isEmpty {
                productsLoadedAt = nil
                productsErrorMessage = L10n.text("store.error.no_subscription_products")
            } else {
                productsLoadedAt = Date()
            }
            let eligibleProductIDs = await withTaskCancellationHandler {
                await catalog.trialEligibility.value
            } onCancel: {
                catalog.trialEligibility.cancel()
            }
            guard !Task.isCancelled, AuthService.shared.currentUserId == userID else { return }
            introductoryOfferEligibleProductIds = eligibleProductIDs
            pendingIntroductoryOfferProductIDs = []
        } catch {
            guard !Task.isCancelled, AuthService.shared.currentUserId == userID else { return }
            Self.logger.error("Failed to fetch products: \(error.localizedDescription, privacy: .public)")
            loadedProducts = []
            introductoryOfferEligibleProductIds = []
            pendingIntroductoryOfferProductIDs = []
            productsLoadedAt = nil
            productsErrorMessage = L10n.text("store.error.unable_to_load_prices")
        }
    }

    private static func loadStoreKitCatalog() async throws -> StoreKitCatalog {
        let allowedProductIDs = AnnualPriceExperiment.newPurchaseVariant.allowedProductIdentifiers
        let products = try await Product.products(for: allowedProductIDs)
            .filter { allowedProductIDs.contains($0.id) }
            .sorted { $0.price < $1.price }
        try Task.checkCancellation()
        let trialSubscriptions = products.compactMap { product -> (id: String, subscription: Product.SubscriptionInfo)? in
            guard let subscription = product.subscription,
                  IntroductoryOfferDescriptor(storeKitOffer: subscription.introductoryOffer)?.isFreeTrial == true else { return nil }
            return (product.id, subscription)
        }
        let trialEligibility = Task {
            var eligibleIDs: Set<String> = []
            for (id, subscription) in trialSubscriptions {
                guard !Task.isCancelled else { break }
                if await subscription.isEligibleForIntroOffer { eligibleIDs.insert(id) }
            }
            return eligibleIDs
        }
        return StoreKitCatalog(
            products: products.map { SubscriptionProduct(storeKitProduct: $0) },
            trialProductIDs: Set(trialSubscriptions.map(\.id)),
            trialEligibility: trialEligibility
        )
    }

    private static func baseProductIdentifier(_ identifier: String) -> String {
        identifier.split(separator: ":", maxSplits: 1).first.map(String.init) ?? identifier
    }

    private func applyRevenueCatSnapshot(_ snapshot: RevenueCatEntitlementSnapshot) {
        guard let currentUserID = AuthService.shared.currentUserId,
              RevenueCatIdentity.matches(snapshot.appUserID, currentUserID) else { return }

        guard snapshot.isActive else {
            TrialRetentionReminderManager.shared.cancelAll()
            applyCachedSubscriptionStatus(for: currentUserID)
            activeSubscriptionProductId = nil
            return
        }
        if currentTier != .pro { cancelSubscriptionStatusRefresh() }
        currentTier = .pro
        if let expirationDate = snapshot.expirationDate {
            subscriptionExpirationDate = max(subscriptionExpirationDate ?? .distantPast, expirationDate)
        }
        activeSubscriptionProductId = snapshot.productIdentifier ?? activeSubscriptionProductId
        TrialRetentionReminderManager.shared.syncTrialState(
            userID: currentUserID,
            isActiveTrial: snapshot.isTrial,
            expiresAt: snapshot.expirationDate
        )
    }

    private func syncRevenueCatWithBackend(for expectedUserID: String) async {
        guard RevenueCatIdentity.matches(AuthService.shared.confirmedUserId, expectedUserID),
              let token = await AuthService.shared.getSessionToken(),
              !token.isEmpty else { return }
        guard RevenueCatIdentity.matches(AuthService.shared.confirmedUserId, expectedUserID) else { return }
        var request = URLRequest(url: URL(string: "\(AppConfig.backendBaseURL)/subscription/revenuecat/sync")!)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else { return }
            let decoded = try JSONDecoder().decode(BackendSubscriptionStatus.self, from: data)
            guard RevenueCatIdentity.matches(AuthService.shared.confirmedUserId, expectedUserID) else { return }
            cancelSubscriptionStatusRefresh()
            let expiresAt = parseBackendDate(decoded.expiresAt)
            let tier = backendTier(from: decoded.tier, expiresAt: expiresAt)
            currentTier = tier
            subscriptionExpirationDate = tier == .pro ? expiresAt ?? subscriptionExpirationDate : nil
            activeSubscriptionProductId = tier == .pro
                ? decoded.activeProductId ?? activeSubscriptionProductId
                : nil
            hasAppleBillingIssue = decoded.billingIssue?.store == "app_store"
            cacheBackendStatus(tier: tier, expiresAt: decoded.expiresAt, for: expectedUserID)
            lastFreshSubscriptionStatusUserId = expectedUserID
            // Home may have fetched its inbox before backend verification created the trial confirmation.
            subscriptionSyncRevision += 1
        } catch {
            Self.logger.warning("RevenueCat backend sync failed: \(error.localizedDescription, privacy: .public)")
        }
    }
    
    @discardableResult
    private func updateSubscriptionStatus(
        syncActiveTransactionToBackend: Bool,
        isSharedRefresh: Bool = false
    ) async -> Bool {
        if !isSharedRefresh { cancelSubscriptionStatusRefresh() }
        hydrateCachedSubscriptionStatusForCurrentUserIfNeeded()
        let userIdAtStart = AuthService.shared.currentUserId
        let activeTransaction: Transaction?
        let backendStatus: BackendSubscriptionSnapshot
        if syncActiveTransactionToBackend {
            activeTransaction = await activeStoreKitTransaction()
            guard !Task.isCancelled, AuthService.shared.currentUserId == userIdAtStart else { return false }
            if let activeTransaction { await syncSubscriptionWithBackendIfNeeded(activeTransaction) }
            backendStatus = await fetchBackendSubscriptionStatus(for: userIdAtStart)
        } else {
            async let localTransaction = activeStoreKitTransaction()
            backendStatus = await fetchBackendSubscriptionStatus(for: userIdAtStart)
            activeTransaction = await localTransaction
        }
        guard !Task.isCancelled, AuthService.shared.currentUserId == userIdAtStart else { return false }
        if !isSharedRefresh { cancelSubscriptionStatusRefresh() }

        self.currentTier = backendStatus.tier
        self.hasAppleBillingIssue = backendStatus.isFreshFromBackend && backendStatus.hasAppleBillingIssue
        self.subscriptionExpirationDate = activeTransaction?.expirationDate
        self.activeSubscriptionProductId = activeTransaction?.productID
        if backendStatus.tier == .pro {
            self.subscriptionExpirationDate = backendStatus.expiresAt ?? self.subscriptionExpirationDate
        }
        if backendStatus.isFreshFromBackend {
            lastFreshSubscriptionStatusUserId = userIdAtStart
            if !isSharedRefresh {
                await fetchCreditBalance()
            } else if currentTier != .pro, backgroundCreditRefresh == nil {
                backgroundCreditRefresh = Task {
                    await fetchCreditBalance()
                    if !Task.isCancelled { backgroundCreditRefresh = nil }
                }
            }
        }
        return backendStatus.explicitlyFree && activeTransaction == nil
    }

    private func activeStoreKitTransaction() async -> Transaction? {
        var activeTransaction: Transaction?
        for await result in Transaction.currentEntitlements {
            guard !Task.isCancelled else { return nil }
            do {
                let transaction = try checkVerified(result)
                if recognizedProductIds.contains(transaction.productID),
                   let expirationDate = transaction.expirationDate, expirationDate > Date() {
                    activeTransaction = transaction
                }
            } catch {
                Self.logger.error("Failed to verify entitlement: \(error.localizedDescription, privacy: .public)")
            }
        }
        return activeTransaction
    }

    private func fetchBackendSubscriptionStatus(for userId: String?) async -> BackendSubscriptionSnapshot {
        guard let userId else {
            UserDefaults.standard.removeObject(forKey: Self.legacyBackendTierCacheKey)
            return BackendSubscriptionSnapshot(tier: .free, expiresAt: nil, isFreshFromBackend: false, hasAppleBillingIssue: false)
        }

        guard let token = await AuthService.shared.getSessionToken(), !token.isEmpty else {
            return cachedBackendStatus(for: userId)
        }
        guard !Task.isCancelled, AuthService.shared.currentUserId == userId else { return cachedBackendStatus(for: userId) }

        let url = URL(string: "\(AppConfig.backendBaseURL)/subscription/status")!
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard !Task.isCancelled, AuthService.shared.currentUserId == userId else { return cachedBackendStatus(for: userId) }
            guard let http = response as? HTTPURLResponse else {
                return cachedBackendStatus(for: userId)
            }
            guard (200...299).contains(http.statusCode) else {
                if http.statusCode == 401 || http.statusCode == 403 {
                    cacheBackendStatus(tier: .free, expiresAt: nil, for: userId)
                    return BackendSubscriptionSnapshot(tier: .free, expiresAt: nil, isFreshFromBackend: true, hasAppleBillingIssue: false)
                }
                return cachedBackendStatus(for: userId)
            }
            let decoded = try JSONDecoder().decode(BackendSubscriptionStatus.self, from: data)
            let expiresAt = parseBackendDate(decoded.expiresAt)
            let tier = backendTier(from: decoded.tier, expiresAt: expiresAt)
            // Cache successful result for offline fallback
            cacheBackendStatus(tier: tier, expiresAt: decoded.expiresAt, for: userId)
            UserDefaults.standard.removeObject(forKey: Self.legacyBackendTierCacheKey)
            return BackendSubscriptionSnapshot(tier: tier, expiresAt: expiresAt, isFreshFromBackend: true,
                                               hasAppleBillingIssue: decoded.billingIssue?.store == "app_store",
                                               explicitlyFree: decoded.tier?.lowercased() == "free")
        } catch {
            // Network failure: return last known backend tier
            return cachedBackendStatus(for: userId)
        }
    }

    private var statusNeedsBackendConfirmationForCurrentUser: Bool {
        guard let userId = AuthService.shared.currentUserId else { return false }
        return lastFreshSubscriptionStatusUserId != userId
    }

    private func hydrateCachedSubscriptionStatusForLastAuthenticatedUser() {
        guard let userId = UserDefaults.standard.string(forKey: AuthService.lastAuthenticatedUserIdKey),
              !userId.isEmpty else {
            return
        }
        applyCachedSubscriptionStatus(for: userId)
    }

    private func hydrateCachedSubscriptionStatusForCurrentUserIfNeeded() {
        guard let userId = AuthService.shared.currentUserId else { return }
        guard currentTier != .pro || lastFreshSubscriptionStatusUserId != userId else { return }
        applyCachedSubscriptionStatus(for: userId)
    }

    private func applyCachedSubscriptionStatus(for userId: String) {
        let cached = cachedBackendStatus(for: userId)
        currentTier = cached.tier
        if cached.tier == .pro {
            subscriptionExpirationDate = cached.expiresAt
        } else {
            subscriptionExpirationDate = nil
        }
    }

    private func backendTierCacheKey(for userId: String) -> String {
        Self.backendTierCacheKeyPrefix + userId
    }

    private func cacheBackendStatus(tier: SubscriptionTier, expiresAt: String?, for userId: String) {
        let cached = CachedBackendSubscriptionStatus(tier: tier.rawValue, expiresAt: expiresAt)
        guard let data = try? JSONEncoder().encode(cached),
              let json = String(data: data, encoding: .utf8) else {
            return
        }
        UserDefaults.standard.set(json, forKey: backendTierCacheKey(for: userId))
    }

    private func cachedBackendStatus(for userId: String) -> BackendSubscriptionSnapshot {
        let raw = UserDefaults.standard.string(forKey: backendTierCacheKey(for: userId)) ?? SubscriptionTier.free.rawValue
        if let data = raw.data(using: .utf8),
           let cached = try? JSONDecoder().decode(CachedBackendSubscriptionStatus.self, from: data) {
            let expiresAt = parseBackendDate(cached.expiresAt)
            return BackendSubscriptionSnapshot(
                tier: backendTier(from: cached.tier, expiresAt: expiresAt),
                expiresAt: expiresAt,
                isFreshFromBackend: false,
                hasAppleBillingIssue: false
            )
        }

        let tier = SubscriptionTier(rawValue: raw) ?? .free
        return BackendSubscriptionSnapshot(tier: tier, expiresAt: nil, isFreshFromBackend: false,
                                           hasAppleBillingIssue: false)
    }

    private func backendTier(from rawTier: String?, expiresAt: Date?) -> SubscriptionTier {
        guard rawTier?.lowercased() == SubscriptionTier.pro.rawValue else { return .free }
        guard let expiresAt else { return .pro }
        return expiresAt > Date() ? .pro : .free
    }

    private func parseBackendDate(_ value: String?) -> Date? {
        guard let value, !value.isEmpty else { return nil }
        let fractionalFormatter = ISO8601DateFormatter()
        fractionalFormatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = fractionalFormatter.date(from: value) {
            return date
        }
        return ISO8601DateFormatter().date(from: value)
    }

    private func syncSubscriptionWithBackendIfNeeded(_ transaction: Transaction) async {
        guard AuthService.shared.confirmedUserId != nil else { return }

        do {
            try await verifySubscriptionWithBackend(transaction)
        } catch {
            if let urlError = error as? URLError, urlError.code == .dataNotAllowed {
                Self.logger.info("Backend verification skipped: network data not allowed")
            } else if String(describing: error).localizedCaseInsensitiveContains("userCancelled") {
                Self.logger.info("Backend verification skipped: user cancelled")
            } else {
                Self.logger.warning("Backend verification warning: \(error.localizedDescription, privacy: .public)")
            }
        }
    }
    
    private func verifySubscriptionWithBackend(_ transaction: Transaction) async throws {
        guard AuthService.shared.confirmedUserId != nil else { return }
        guard let token = await AuthService.shared.getSessionToken() else { return }
        
        let url = URL(string: "\(AppConfig.backendBaseURL)/subscription/verify")!
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        
        // Build the verification payload.
        // On iOS 18+ the legacy app receipt is unavailable, so we send transaction
        // metadata directly. The backend should accept the request with or without
        // receiptData and can verify the transaction via Apple's Server-to-Server
        // Notifications or the App Store Server API using the transaction IDs.
        var body: [String: Any] = [
            "transactionId": String(transaction.id),
            "originalTransactionId": String(transaction.originalID),
            "productId": transaction.productID,
            "expiresDate": transaction.expirationDate?.ISO8601Format() ?? ""
        ]
        
        // Include the legacy receipt if available (pre-iOS 18).
        if let receiptData = fetchAppReceiptData() {
            body["receiptData"] = receiptData
        }
        
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        
        let (data, response) = try await URLSession.shared.data(for: request)
        
        guard let httpResponse = response as? HTTPURLResponse else {
             throw URLError(.badServerResponse)
        }
        
        if httpResponse.statusCode != 200 {
            // Handle specific errors like 409 (Bound to another user)
            if httpResponse.statusCode == 409 {
                 self.errorMessage = L10n.text("store.error.subscription_linked_elsewhere")
            } else if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let message = json["error"] as? String {
                self.errorMessage = message
                Self.logger.error("Subscription verify failed status=\(httpResponse.statusCode, privacy: .public) message=\(message, privacy: .public)")
            } else if let text = String(data: data, encoding: .utf8), !text.isEmpty {
                Self.logger.error("Subscription verify failed status=\(httpResponse.statusCode, privacy: .public) body=\(text, privacy: .public)")
            } else {
                Self.logger.error("Subscription verify failed status=\(httpResponse.statusCode, privacy: .public)")
            }
            throw URLError(.badServerResponse)
        }
        
        // Success
        Self.logger.info("Subscription verified with backend")
    }

    private func fetchAppReceiptData() -> String? {
        if #available(iOS 18.0, *) {
            // appStoreReceiptURL is deprecated on iOS 18+; skip legacy receipt flow.
            // Current backend still supports receipt verification via pre-iOS 18 path.
            return nil
        } else {
            guard let receiptURL = Bundle.main.appStoreReceiptURL else {
                return nil
            }

            // Apple verifyReceipt expects the raw app receipt (PKCS7) in base64 form.
            guard let data = try? Data(contentsOf: receiptURL), !data.isEmpty else {
                return nil
            }
            return data.base64EncodedString()
        }
    }
    
    nonisolated private func checkVerified<T>(_ result: StoreKit.VerificationResult<T>) throws -> T {
        switch result {
        case .unverified:
            throw StoreError.failedVerification
        case .verified(let safe):
            return safe
        }
    }

}

enum StoreError: Error {
    case failedVerification
}
