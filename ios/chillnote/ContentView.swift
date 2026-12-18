import SwiftUI
import SwiftData

enum IntroPaywallDecision {
    case wait, present, home

    func resolve(confirmedFree: Bool, tier: SubscriptionTier) -> Self {
        if tier == .pro { return .home }
        guard self == .wait else { return self }
        return confirmedFree ? .present : .home
    }
}

struct ContentView: View {
    @Environment(\.scenePhase) private var scenePhase
    @EnvironmentObject private var authService: AuthService
    @EnvironmentObject private var aiConsentManager: AIConsentManager
    @StateObject private var storeService = StoreService.shared
    @StateObject private var insufficientCreditsPrompt = InsufficientCreditsPromptManager.shared
    @State private var introDecision: IntroPaywallDecision = .wait
    @State private var hasCompletedOnboarding = false
    @State private var hasViewedIntroOnDevice = OnboardingStateStore.hasViewedIntroOnDevice()
    @State private var isShowingOnboardingPreview = AppLaunchOptions.isOnboardingScreenshotMode
    // A timeout resolves only this session and does not mark the paywall as seen.
    private var introPaywallResolved: Bool { introDecision == .home }

    var body: some View {
        rootView
            .onChange(of: scenePhase) { _, phase in
                if phase == .active, authService.currentUserId != nil {
                    Task { await storeService.refreshSubscriptionStatus() }
                }
            }
            .task(id: authService.currentUserId) {
                guard !Task.isCancelled else { return }
                guard let userId = authService.currentUserId else {
                    TrialRetentionReminderManager.shared.cancelAll()
                    hasCompletedOnboarding = false
                    introDecision = .wait
                    return
                }

                // Onboarding now runs before login, so any signed-in user has implicitly
                // completed it. Seal both the device-level intro flag and per-user flag.
                if !hasViewedIntroOnDevice {
                    OnboardingStateStore.setHasViewedIntroOnDevice(true)
                    hasViewedIntroOnDevice = true
                }
                if !OnboardingStateStore.hasCompleted(for: userId) {
                    OnboardingStateStore.setHasCompleted(true, for: userId)
                }
                hasCompletedOnboarding = true
                introDecision = OnboardingStateStore.hasShownIntroPaywall(for: userId) ? .home : .wait

                guard !introPaywallResolved else { return }

                await resolvePostOnboardingDestination(for: userId)
            }
            .onChange(of: storeService.currentTier) { _, tier in
                if introDecision == .present {
                    introDecision = introDecision.resolve(confirmedFree: false, tier: tier)
                }
            }
            .modifier(AIConsentPresentation(manager: aiConsentManager))
            .modifier(InsufficientCreditsPresentation(manager: insufficientCreditsPrompt))
            .fullScreenCover(isPresented: Binding(
                get: { introDecision == .present },
                set: { if !$0 { introDecision = .home } }
            ), onDismiss: markIntroPaywallSeen) {
                SubscriptionView(context: .onboardingTrial)
            }
            .task(id: proactiveAIConsentTriggerKey) {
                guard !Task.isCancelled,
                      let userId = authService.confirmedUserId,
                      introPaywallResolved,
                      !isShowingOnboardingPreview else { return }
                await aiConsentManager.promptProactivelyIfNeeded(for: userId)
            }
    }

    private var proactiveAIConsentTriggerKey: String {
        guard let userId = authService.confirmedUserId,
              introPaywallResolved else {
            return ""
        }
        return userId
    }

    @ViewBuilder
    private var rootView: some View {
        #if DEBUG
        if AppLaunchOptions.isSubscriptionScreenshotMode {
            SubscriptionView(context: .onboardingTrial)
        } else {
            onboardingOrAuthenticatedRootView
        }
        #else
        onboardingOrAuthenticatedRootView
        #endif
    }

    @ViewBuilder
    private var onboardingOrAuthenticatedRootView: some View {
        if isShowingOnboardingPreview {
            OnboardingFlowView(initialPage: AppLaunchOptions.onboardingScreenshotPage) {
                hasViewedIntroOnDevice = true
                isShowingOnboardingPreview = false
            }
            .statusBarHidden()
            .persistentSystemOverlays(.hidden)
        } else {
            authenticatedRootView
        }
    }

    @ViewBuilder
    private var authenticatedRootView: some View {
        switch authService.state {
        case .checking:
            if authService.canOptimisticallyEnterHome, hasCompletedOnboarding {
                signedInView
            } else {
                ProgressView(L10n.text("auth.session.checking"))
            }
        case .signedIn:
            signedInView
        case .signedOut, .signingIn:
            if hasViewedIntroOnDevice {
                loginView
            } else {
                OnboardingFlowView {
                    OnboardingStateStore.setHasViewedIntroOnDevice(true)
                    hasViewedIntroOnDevice = true
                }
            }
        }
    }

    private var loginView: some View {
        LoginView()
            .onAppear { storeService.preloadStoreKitCatalogIfNeeded() }
    }

    /// On first sign-in we want the user to see the trial paywall before Home —
    /// not Home flashing underneath while the paywall slides in. Until the intro
    /// paywall has been resolved (shown or skipped because user is already Pro),
    /// render a quiet brand-colored placeholder. The fullScreenCover for the
    /// paywall layers on top.
    @ViewBuilder
    private var signedInView: some View {
        if authService.currentUserId != nil, !introPaywallResolved {
            introPaywallGateView
        } else {
            HomeView()
                .safeAreaInset(edge: .top) {
                    if storeService.hasAppleBillingIssue {
                        Link(destination: URL(string: "https://apps.apple.com/account/billing")!) {
                            HStack(spacing: 10) {
                                Image(systemName: "exclamationmark.circle.fill")
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(L10n.text("subscription.billing_issue.title"))
                                        .font(.subheadline.weight(.semibold))
                                    Text(L10n.text("subscription.billing_issue.action"))
                                        .font(.caption)
                                }
                                Spacer(minLength: 0)
                                Image(systemName: "arrow.up.right")
                            }
                            .foregroundColor(.primary)
                            .padding(12)
                            .frame(maxWidth: .infinity)
                            .background(Color.orange.opacity(0.15), in: RoundedRectangle(cornerRadius: 12))
                            .padding(.horizontal, 16)
                        }
                    }
                }
        }
    }

    private var introPaywallGateView: some View {
        ZStack {
            BrandBackground()
            ProgressView()
                .tint(Color.accentPrimary)
                .scaleEffect(1.2)
        }
        .ignoresSafeArea()
    }

    private func markIntroPaywallSeen() {
        guard let userId = authService.currentUserId else { return }
        OnboardingStateStore.setHasShownIntroPaywall(true, for: userId)
        introDecision = .home
        completeOnboarding(for: userId)
    }

    private func completeOnboarding(for userId: String) {
        OnboardingStateStore.setHasCompleted(true, for: userId)
        hasCompletedOnboarding = true
    }

    private func resolvePostOnboardingDestination(for userId: String) async {
        // Resolve the screen independently of the shared refresh when the network is slow.
        let deadline = Task {
            do { try await Task.sleep(for: .seconds(3)) } catch { return }
            finishPostOnboardingResolution(for: userId, confirmedFree: false)
        }
        defer { deadline.cancel() }
        let confirmedFree = await withTaskCancellationHandler {
            await storeService.confirmedFreeForIntroPaywall(userID: userId)
        } onCancel: {
            deadline.cancel()
        }
        guard !Task.isCancelled else { return }
        finishPostOnboardingResolution(for: userId, confirmedFree: confirmedFree)
    }

    private func finishPostOnboardingResolution(for userId: String, confirmedFree: Bool) {
        guard authService.currentUserId == userId, introDecision == .wait else { return }
        guard OnboardingStateStore.hasCompleted(for: userId) else { return }
        if storeService.currentTier == .pro {
            OnboardingStateStore.setHasShownIntroPaywall(true, for: userId)
        }
        introDecision = introDecision.resolve(
            confirmedFree: confirmedFree && !OnboardingStateStore.hasShownIntroPaywall(for: userId),
            tier: storeService.currentTier
        )
    }
}

#Preview {
    ContentView()
        .modelContainer(DataService.shared.container!)
        .environmentObject(AuthService.shared)
        .environmentObject(AIConsentManager.shared)
}
