import SwiftUI
import UIKit
import AVFoundation

struct OnboardingFlowView: View {
    let onFinish: () -> Void

    @State private var currentPage = 0
    @State private var saveVideoDemoCompleted = false
    @State private var extractIdeasDemoCompleted = false
    @State private var generateHooksDemoCompleted = false
    @State private var showsLockedSwipeHint = false
    @State private var lockedSwipeHintRequest = 0
    @State private var hasLoggedCompletion = false
    @State private var isEmailLoginActive = false

    private let pages: [OnboardingPage] = [
        .hero,
        .saveVideo,
        .extractIdeas,
        .captureShowcase,
        .following,
        .generateHooks,
        .aiSkills,
        .signIn
    ]

    private var isLastPage: Bool {
        currentPage == pages.count - 1
    }

    private var isSignInPage: Bool {
        pages.indices.contains(currentPage) && pages[currentPage] == .signIn
    }

    private var isAISkillsPage: Bool {
        pages.indices.contains(currentPage) && pages[currentPage] == .aiSkills
    }

    private var isHeroPage: Bool {
        pages.indices.contains(currentPage) && pages[currentPage] == .hero
    }

    private var isDemoLocked: Bool {
        guard pages.indices.contains(currentPage) else { return false }
        return isDemoLocked(for: pages[currentPage])
    }

    private func isDemoLocked(for page: OnboardingPage) -> Bool {
        switch page {
        case .saveVideo:
            return !saveVideoDemoCompleted
        case .extractIdeas:
            return !extractIdeasDemoCompleted
        case .generateHooks:
            return !generateHooksDemoCompleted
        case .hero, .captureShowcase, .following, .aiSkills, .signIn:
            return false
        }
    }

    private func reservedBottomActionBarInset(for page: OnboardingPage) -> CGFloat {
        if page == .signIn || isDemoLocked(for: page) {
            return 0
        }
        return page == .hero ? 132 : 88
    }

    private var firstIncompleteDemoPageIndex: Int? {
        if !saveVideoDemoCompleted {
            return pages.firstIndex(of: .saveVideo)
        }
        if !extractIdeasDemoCompleted {
            return pages.firstIndex(of: .extractIdeas)
        }
        if !generateHooksDemoCompleted {
            return pages.firstIndex(of: .generateHooks)
        }
        return nil
    }

    init(initialPage: Int = 0, onFinish: @escaping () -> Void) {
        self.onFinish = onFinish
        let clampedPage = max(0, min(initialPage, pages.count - 1))
        _currentPage = State(initialValue: clampedPage)
    }

    var body: some View {
        ZStack {
            BrandBackground()

            TabView(selection: pageSelection) {
                ForEach(Array(pages.enumerated()), id: \.element.id) { index, page in
                    Group {
                        if page == .signIn {
                            LoginView(
                                onBack: {
                                    withAnimation(.spring(response: 0.35, dampingFraction: 0.82)) {
                                        requestPage(max(0, index - 1))
                                    }
                                },
                                isEmbeddedInOnboarding: true,
                                onEmailModeChanged: { isEmailLoginActive = $0 }
                            )
                            .accessibilityIdentifier("onboarding.page.sign_in")
                        } else {
                            GeometryReader { geometry in
                                let bottomBarInset = reservedBottomActionBarInset(for: page)
                                let contentHeight = max(0, geometry.size.height - BrandTokens.Space.s4 - BrandTokens.Space.s2 - bottomBarInset)
                                ScrollView(.vertical, showsIndicators: false) {
                                    OnboardingPageViewportLayout(availableHeight: contentHeight) {
                                        pageView(for: page, isActive: currentPage == index, availableHeight: contentHeight)
                                    }
                                    .frame(maxWidth: 560)
                                    .padding(.horizontal, BrandTokens.Space.s4)
                                    .padding(.top, BrandTokens.Space.s4)
                                    .padding(.bottom, BrandTokens.Space.s2 + bottomBarInset)
                                    .frame(maxWidth: .infinity)
                                }
                                .scrollBounceBehavior(.basedOnSize)
                            }
                        }
                    }
                    .tag(index)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
        }
        .background(Color.bgPrimary.ignoresSafeArea())
        .overlay(alignment: .bottom) {
            if !isDemoLocked && !isSignInPage {
                actionBar
                    .frame(maxWidth: 560)
                    .padding(.horizontal, BrandTokens.Space.s4)
                    .padding(.top, BrandTokens.Space.s2)
                    .padding(.bottom, BrandTokens.Space.s3)
                    .frame(maxWidth: .infinity)
                    .background(
                        LinearGradient(
                            colors: [
                                Color.bgPrimary.opacity(0.0),
                                Color.bgPrimary.opacity(0.92),
                                Color.bgPrimary
                            ],
                            startPoint: .top,
                            endPoint: .bottom
                        )
                        .ignoresSafeArea(edges: .bottom)
                    )
                    .transition(.opacity.combined(with: .move(edge: .bottom)))
            }
        }
        .animation(.easeOut(duration: 0.22), value: isDemoLocked)
        .animation(.easeOut(duration: 0.22), value: isSignInPage)
        .overlay(alignment: .bottom) {
            if showsLockedSwipeHint {
                OnboardingLockedSwipeHint()
                    .padding(.bottom, BrandTokens.Space.s4)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .allowsHitTesting(false)
            }
        }
        .task(id: lockedSwipeHintRequest) {
            guard showsLockedSwipeHint else { return }
            try? await Task.sleep(nanoseconds: 1_200_000_000)
            guard !Task.isCancelled else { return }
            withAnimation(.easeOut(duration: 0.2)) {
                showsLockedSwipeHint = false
            }
        }
        .onAppear {
            ProductAnalytics.shared.capture("onboarding_started", properties: [
                "step_id": pages[currentPage].analyticsID,
                "surface": "main_app"
            ])
            if isSignInPage {
                StoreService.shared.preloadStoreKitCatalogIfNeeded()
            }
        }
        .onChange(of: currentPage) { _, newPage in
            if pages.indices.contains(newPage), pages[newPage] == .signIn {
                recordOnboardingCompletionIfNeeded()
                StoreService.shared.preloadStoreKitCatalogIfNeeded()
            }
        }
    }

    @ViewBuilder
    private func pageView(for page: OnboardingPage, isActive: Bool, availableHeight: CGFloat) -> some View {
        switch page {
        case .hero:
            OnboardingHeroPage()
        case .saveVideo:
            OnboardingSaveVideoPage(isActive: isActive, isFlowComplete: $saveVideoDemoCompleted)
        case .extractIdeas:
            OnboardingExtractIdeasPage(isActive: isActive, isFlowComplete: $extractIdeasDemoCompleted)
        case .captureShowcase:
            OnboardingCaptureShowcasePage()
        case .following:
            OnboardingFollowingPage(isActive: isActive)
        case .generateHooks:
            OnboardingGenerateHooksPage(isActive: isActive, isFlowComplete: $generateHooksDemoCompleted)
        case .aiSkills:
            OnboardingAISkillsPage(isActive: isActive, availableHeight: availableHeight)
        case .signIn:
            EmptyView()
        }
    }

    private var actionBar: some View {
        VStack(spacing: BrandTokens.Space.s2) {
            Button {
                OnboardingHaptics.primaryAction(isFinalStep: isAISkillsPage)
                handlePrimaryAction()
            } label: {
                HStack(spacing: BrandTokens.Space.s1) {
                    Text(L10n.text(primaryActionTitleKey))
                        .id(primaryActionTitleKey)
                        .transition(.opacity.combined(with: .move(edge: .bottom)))
                    if shouldShowNextArrow {
                        Image(systemName: "arrow.right")
                            .font(.system(size: 13, weight: .bold))
                            .transition(.opacity.combined(with: .scale(scale: 0.82)))
                    }
                }
                .brandPrimaryCTAStyle()
            }
            .buttonStyle(OnboardingPressButtonStyle(scale: 0.97))

            if isHeroPage {
                Button {
                    OnboardingHaptics.lightTap()
                    onFinish()
                } label: {
                    (Text(L10n.text("onboarding.flow.login.prompt")) +
                     Text(verbatim: " ") +
                     Text(L10n.text("onboarding.flow.login.action")).fontWeight(.bold))
                    .font(.brandBody)
                    .foregroundStyle(Color.textSub)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, BrandTokens.Space.s1)
                }
                .buttonStyle(OnboardingPressButtonStyle(scale: 0.97))
                .accessibilityLabel(Text(L10n.text("onboarding.flow.login.accessibility")))
            }
        }
        .animation(.spring(response: 0.28, dampingFraction: 0.86), value: primaryActionTitleKey)
    }

    private var primaryActionTitleKey: String {
        guard pages.indices.contains(currentPage) else { return "common.next" }
        switch pages[currentPage] {
        case .hero:
            return "onboarding.flow.action.get_started"
        case .generateHooks:
            return "onboarding.flow.action.explore_creator_skills"
        case .aiSkills, .signIn:
            return "onboarding.flow.action.start_creating"
        case .saveVideo, .extractIdeas, .captureShowcase, .following:
            return "common.next"
        }
    }

    private var shouldShowNextArrow: Bool {
        !isHeroPage && !isSignInPage
    }

    private var pageSelection: Binding<Int> {
        Binding(
            get: { currentPage },
            set: requestPage
        )
    }

    private func requestPage(_ requestedPage: Int) {
        guard pages.indices.contains(requestedPage) else { return }
        if isSignInPage && isEmailLoginActive && requestedPage != currentPage {
            return
        }
        guard let firstIncompleteDemoPageIndex,
              requestedPage > firstIncompleteDemoPageIndex else {
            showsLockedSwipeHint = false
            if requestedPage > currentPage {
                ProductAnalytics.shared.capture("onboarding_step_completed", properties: [
                    "step_id": pages[currentPage].analyticsID,
                    "step_index": currentPage,
                    "surface": "main_app"
                ])
            }
            currentPage = requestedPage
            return
        }

        OnboardingHaptics.waitingHint()
        lockedSwipeHintRequest += 1
        withAnimation(.easeOut(duration: 0.2)) {
            showsLockedSwipeHint = true
        }
    }

    private func handlePrimaryAction() {
        guard !isDemoLocked else { return }
        if isLastPage {
            recordOnboardingCompletionIfNeeded()
            onFinish()
            return
        }
        withAnimation(.spring(response: 0.35, dampingFraction: 0.82)) {
            requestPage(currentPage + 1)
        }
    }

    private func recordOnboardingCompletionIfNeeded() {
        guard !hasLoggedCompletion else { return }
        hasLoggedCompletion = true
        ProductAnalytics.shared.capture("onboarding_completed", properties: ["surface": "main_app"])
    }
}

private enum OnboardingPage: Int {
    case hero
    case saveVideo
    case extractIdeas
    case captureShowcase
    case following
    case generateHooks
    case aiSkills
    case signIn

    var id: Int { rawValue }

    var analyticsID: String {
        switch self {
        case .hero: return "hero"
        case .saveVideo: return "save_video"
        case .extractIdeas: return "extract_ideas"
        case .captureShowcase: return "capture_showcase"
        case .following: return "following"
        case .generateHooks: return "generate_hooks"
        case .aiSkills: return "ai_skills"
        case .signIn: return "sign_in"
        }
    }
}

private struct OnboardingPressButtonStyle: ButtonStyle {
    let scale: CGFloat

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? scale : 1)
            .animation(.spring(response: 0.22, dampingFraction: 0.72), value: configuration.isPressed)
    }
}

private enum OnboardingHaptics {
    static func lightTap() {
        let generator = UIImpactFeedbackGenerator(style: .light)
        generator.impactOccurred(intensity: 0.55)
    }

    static func primaryAction(isFinalStep: Bool) {
        if isFinalStep {
            let generator = UINotificationFeedbackGenerator()
            generator.notificationOccurred(.success)
        } else {
            let generator = UISelectionFeedbackGenerator()
            generator.selectionChanged()
        }
    }

    static func playDemo() {
        let generator = UIImpactFeedbackGenerator(style: .light)
        generator.impactOccurred(intensity: 0.45)
    }

    static func ctaReady() {
        let generator = UIImpactFeedbackGenerator(style: .soft)
        generator.impactOccurred(intensity: 0.62)
    }

    static func revealSection() {
        UISelectionFeedbackGenerator().selectionChanged()
    }

    static func waitingHint() {
        let generator = UIImpactFeedbackGenerator(style: .soft)
        generator.impactOccurred(intensity: 0.38)
    }
}

private func onboardingOptionalTitleText(_ key: String) -> String {
    let value = L10n.text(key)
    guard value != key, !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
        return ""
    }
    return value
}

private enum OnboardingPhoneFrameMetrics {
    static let outerCornerRadius: CGFloat = 28
    static let screenCornerRadius: CGFloat = 22
    static let horizontalBezel: CGFloat = 6
    static let verticalBezel: CGFloat = 7
}

private struct OnboardingLockedSwipeHint: View {
    var body: some View {
        Text(L10n.text("onboarding.flow.demo.almost_done"))
            .font(.brandBody.weight(.semibold))
            .foregroundStyle(Color.white)
            .padding(.horizontal, BrandTokens.Space.s3)
            .padding(.vertical, BrandTokens.Space.s2)
            .background(
                Capsule()
                    .fill(Color.black.opacity(0.76))
            )
            .shadow(color: Color.black.opacity(0.14), radius: 10, x: 0, y: 5)
            .accessibilityAddTraits(.isStaticText)
    }
}

// A ScrollView proposes an unlimited height. Restore the viewport proposal so
// flexible illustrations shrink to fit, while taller text can still scroll.
private struct OnboardingPageViewportLayout: Layout {
    let availableHeight: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let content = subviews.first else { return .zero }
        let size = content.sizeThatFits(ProposedViewSize(width: proposal.width, height: availableHeight))
        return CGSize(width: size.width, height: max(availableHeight, size.height))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(
            at: bounds.origin,
            anchor: .topLeading,
            proposal: ProposedViewSize(width: bounds.width, height: bounds.height)
        )
    }
}

// MARK: - Hero Page

private struct OnboardingHeroPage: View {
    var body: some View {
        VStack(alignment: .center, spacing: 0) {
            LaunchScreenWordmark()

            Text(L10n.text("onboarding.flow.page1.subtitle"))
                .font(.brandTitle2)
                .foregroundStyle(Color.textMain.opacity(0.72))
                .padding(.top, BrandTokens.Space.s2)
                .lineSpacing(3)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: 330)

            Spacer(minLength: 24)

            LoopingDemoPhoneView(resourceName: "demo1")
                .frame(maxWidth: 270, minHeight: 180)

            Spacer(minLength: 28)
        }
        .frame(maxWidth: .infinity, alignment: .top)
        .padding(.top, 28)
        .accessibilityIdentifier("onboarding.page.hero")
    }
}

private struct LoopingDemoPhoneView: View {
    let resourceName: String
    @StateObject private var player: LoopingDemoVideoPlayer

    init(resourceName: String) {
        self.resourceName = resourceName
        _player = StateObject(wrappedValue: LoopingDemoVideoPlayer(resourceName: resourceName, ext: "mov"))
    }

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: OnboardingPhoneFrameMetrics.outerCornerRadius, style: .continuous)
                .fill(Color.black)
                .overlay(alignment: .top) {
                    Capsule()
                        .fill(Color.black)
                        .frame(width: 92, height: 25)
                        .padding(.top, 10)
                }

            ZStack {
                if let avPlayer = player.player {
                    VideoPlayerLayerView(player: avPlayer, videoGravity: .resizeAspectFill)
                } else {
                    ProgressView()
                        .tint(.white)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: OnboardingPhoneFrameMetrics.screenCornerRadius, style: .continuous))
            .padding(.horizontal, OnboardingPhoneFrameMetrics.horizontalBezel)
            .padding(.vertical, OnboardingPhoneFrameMetrics.verticalBezel)
        }
        .aspectRatio(0.56, contentMode: .fit)
        .overlay {
            RoundedRectangle(cornerRadius: OnboardingPhoneFrameMetrics.outerCornerRadius, style: .continuous)
                .stroke(
                    LinearGradient(
                        colors: [
                            Color.white.opacity(0.34),
                            Color.white.opacity(0.05),
                            Color.black.opacity(0.42)
                        ],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    ),
                    lineWidth: 1.2
                )
                .padding(0.5)
        }
        .shadow(color: Color.shadowColor.opacity(0.34), radius: 24, x: 0, y: 16)
        .accessibilityHidden(true)
        .task { await player.play() }
        .onDisappear { player.pause() }
    }
}

@MainActor
private final class LoopingDemoVideoPlayer: ObservableObject {
    @Published private(set) var player: AVPlayer?
    private var endObserver: NSObjectProtocol?

    init(resourceName: String, ext: String) {
        guard let url = Bundle.main.url(forResource: resourceName, withExtension: ext) else { return }
        let item = AVPlayerItem(url: url)
        let player = AVPlayer(playerItem: item)
        player.isMuted = true
        player.actionAtItemEnd = .none
        self.player = player

        endObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime,
            object: item,
            queue: .main
        ) { [weak player] _ in
            player?.seek(to: .zero)
            player?.play()
        }
    }

    func play() async {
        guard let player, !Task.isCancelled else { return }
        try? await AudioSessionQueue.run {
            try AVAudioSession.sharedInstance().setCategory(.ambient, mode: .default, options: [.mixWithOthers])
        }
        guard !Task.isCancelled else { return }
        player.play()
    }

    func pause() {
        player?.pause()
    }

    deinit {
        if let endObserver {
            NotificationCenter.default.removeObserver(endObserver)
        }
    }
}

// MARK: - Capture Showcase

private struct OnboardingCaptureShowcasePage: View {
    @State private var revealPhase = 0
    @State private var animateVoice = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(highlightedTitle)
                .font(.brandDisplay)
                .foregroundStyle(Color.textMain)
                .lineSpacing(2)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, BrandTokens.Space.s5)

            Spacer(minLength: 22)

            IdeaCaptureBoard(
                revealPhase: revealPhase,
                animateVoice: animateVoice
            )

            Spacer(minLength: 18)
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .accessibilityIdentifier("onboarding.page.capture")
        .task(id: revealPhase >= 2) {
            guard revealPhase >= 2, !animateVoice else { return }
            try? await Task.sleep(nanoseconds: 100_000_000)
            guard !Task.isCancelled else { return }
            withAnimation(.easeInOut(duration: 0.55).repeatForever(autoreverses: true)) {
                animateVoice = true
            }
        }
        .task {
            guard revealPhase == 0 else { return }
            let reveals: [(phase: Int, delay: UInt64)] = [
                (1, 120_000_000),
                (2, 320_000_000),
                (6, 480_000_000)
            ]
            for reveal in reveals {
                let phase = reveal.phase
                let delay = reveal.delay
                try? await Task.sleep(nanoseconds: delay)
                withAnimation(.easeOut(duration: 0.2)) {
                    revealPhase = phase
                }
            }
        }
    }

    private var highlightedTitle: AttributedString {
        var prefix = AttributedString(L10n.text("onboarding.flow.capture.title.prefix"))
        prefix.foregroundColor = Color.textMain

        var highlight = AttributedString(L10n.text("onboarding.flow.capture.title.highlight"))
        highlight.foregroundColor = Color.accentPrimary

        var suffix = AttributedString(onboardingOptionalTitleText("onboarding.flow.capture.title.suffix"))
        suffix.foregroundColor = Color.textMain

        return prefix + highlight + suffix
    }
}

private struct IdeaCaptureBoard: View {
    let revealPhase: Int
    let animateVoice: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            IdeaCaptureMethodRow(
                kind: .text,
                isVisible: revealPhase >= 1,
                animateVoice: animateVoice
            )

            Divider()
                .opacity(revealPhase >= 2 ? 1 : 0)

            IdeaCaptureMethodRow(
                kind: .voice,
                isVisible: revealPhase >= 2,
                animateVoice: animateVoice
            )

            Divider()
                .opacity(revealPhase >= 6 ? 1 : 0)

            IdeaCaptureMethodRow(
                kind: .links,
                isVisible: revealPhase >= 6,
                animateVoice: animateVoice
            )
        }
        .frame(maxWidth: .infinity)
        .padding(14)
        .background(
            RoundedRectangle(cornerRadius: BrandTokens.Radius.card, style: .continuous)
                .fill(Color.white.opacity(0.96))
                .brandShadow(BrandTokens.Shadow.card)
        )
    }
}

private struct IdeaCaptureMethodRow: View {
    let kind: IdeaCaptureMethodKind
    let isVisible: Bool
    let animateVoice: Bool

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            IdeaCaptureMethodIcon(kind: kind, animateVoice: kind == .voice && isVisible && animateVoice)
                .padding(.top, 2)

            VStack(alignment: .leading, spacing: 7) {
                Text(L10n.text(kind.titleKey))
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(Color.textMain)

                if kind == .voice {
                    VStack(alignment: .leading, spacing: 7) {
                        ForEach(IdeaVoiceCapability.allCases) { capability in
                            IdeaVoiceCapabilityChip(
                                titleKey: capability.titleKey
                            )
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    .padding(.top, 1)
                } else {
                    Text(L10n.text(kind.bodyKey))
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(Color.textSub)
                        .lineSpacing(2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .layoutPriority(1)
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(kind.background(isVisible: isVisible))
        .opacity(isVisible ? 1 : 0)
        .scaleEffect((kind == .voice || isVisible) ? 1 : 0.98)
        .accessibilityHidden(!isVisible)
    }
}

private enum IdeaCaptureMethodKind {
    case text
    case voice
    case links

    var iconName: String {
        switch self {
        case .text: return "pencil.line"
        case .voice: return "waveform"
        case .links: return "link"
        }
    }

    var titleKey: String {
        switch self {
        case .text: return "onboarding.flow.capture.text.title"
        case .voice: return "onboarding.flow.capture.voice.title"
        case .links: return "onboarding.flow.capture.links.title"
        }
    }

    var bodyKey: String {
        switch self {
        case .text: return "onboarding.flow.capture.text.body"
        case .voice: return ""
        case .links: return "onboarding.flow.capture.links.body"
        }
    }

    func background(isVisible: Bool) -> some View {
        RoundedRectangle(cornerRadius: 18, style: .continuous)
            .fill(backgroundColor(isVisible: isVisible))
            .overlay(
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .stroke(strokeColor(isVisible: isVisible), lineWidth: 1)
            )
    }

    private func backgroundColor(isVisible: Bool) -> Color {
        guard isVisible else { return Color.bgSecondary.opacity(0.45) }
        switch self {
        case .text:
            return Color.bgSecondary.opacity(0.82)
        case .voice:
            return Color.accentPrimary.opacity(0.08)
        case .links:
            return Color(red: 0.18, green: 0.62, blue: 0.42).opacity(0.08)
        }
    }

    private func strokeColor(isVisible: Bool) -> Color {
        guard isVisible else { return Color.black.opacity(0.03) }
        switch self {
        case .text:
            return Color.black.opacity(0.05)
        case .voice:
            return Color.accentPrimary.opacity(0.18)
        case .links:
            return Color(red: 0.18, green: 0.62, blue: 0.42).opacity(0.16)
        }
    }

    var tint: Color {
        switch self {
        case .text:
            return Color.textMain
        case .voice:
            return Color.accentPrimary
        case .links:
            return Color(red: 0.18, green: 0.62, blue: 0.42)
        }
    }
}

private struct IdeaCaptureMethodIcon: View {
    let kind: IdeaCaptureMethodKind
    let animateVoice: Bool

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 13, style: .continuous)
                .fill(kind.tint.opacity(0.12))
                .frame(width: 40, height: 40)

            switch kind {
            case .voice:
                HStack(spacing: 2) {
                    ForEach(0..<4, id: \.self) { index in
                        Capsule()
                            .fill(kind.tint)
                            .frame(width: 3, height: animateVoice ? CGFloat([14, 20, 12, 18][index]) : CGFloat([18, 12, 20, 14][index]))
                    }
                }
                .frame(height: 22)
            case .text, .links:
                Image(systemName: kind.iconName)
                    .font(.system(size: 17, weight: .bold))
                    .foregroundStyle(kind.tint)
            }
        }
    }
}

private enum IdeaVoiceCapability: String, CaseIterable, Identifiable {
    case removeFiller
    case extractTodos
    case fixGrammar
    case clarifyThoughts

    var id: String { rawValue }

    var titleKey: String {
        switch self {
        case .removeFiller: return "onboarding.flow.capture.voice.capability.remove_filler"
        case .extractTodos: return "onboarding.flow.capture.voice.capability.extract_todos"
        case .fixGrammar: return "onboarding.flow.capture.voice.capability.fix_grammar"
        case .clarifyThoughts: return "onboarding.flow.capture.voice.capability.clarify_thoughts"
        }
    }
}

private struct IdeaVoiceCapabilityChip: View {
    let titleKey: String

    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(Color.accentPrimary)

            Text(L10n.text(titleKey))
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(Color.textMain)
                .lineLimit(1)
                .minimumScaleFactor(0.78)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 6)
        .background(
            Capsule()
                .fill(Color.white.opacity(0.88))
                .overlay(
                    Capsule()
                        .stroke(Color.accentPrimary.opacity(0.16), lineWidth: 1)
                )
        )
    }
}

private struct OnboardingFollowingPage: View {
    let isActive: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var revealPhase = 0

    private static let finalPhase = 6

    private struct PreviewShow: Identifiable {
        let id: String
        let monogram: String
        let title: String
        let subtitle: String
        let latestKey: String
        let isYouTube: Bool
        let coverTopHex: String
        let coverBottomHex: String
    }

    private let shows: [PreviewShow] = [
        .init(
            id: "huberman",
            monogram: "HL",
            title: "Huberman Lab",
            subtitle: "Andrew Huberman · Podcasts",
            latestKey: "onboarding.flow.following.preview.latest_focus",
            isYouTube: false,
            coverTopHex: "1F2937",
            coverBottomHex: "4B5563"
        ),
        .init(
            id: "ali",
            monogram: "AA",
            title: "Ali Abdaal",
            subtitle: "YouTube",
            latestKey: "onboarding.flow.following.preview.latest_workflow",
            isYouTube: true,
            coverTopHex: "EA580C",
            coverBottomHex: "F59E0B"
        ),
        .init(
            id: "diary",
            monogram: "DC",
            title: "Diary of a CEO",
            subtitle: "Steven Bartlett · Podcasts",
            latestKey: "onboarding.flow.following.preview.latest_storytelling",
            isYouTube: false,
            coverTopHex: "312E81",
            coverBottomHex: "6366F1"
        )
    ]

    var body: some View {
        let showsCaption = revealPhase >= 5
        let showsHighlight = revealPhase >= 6

        VStack(alignment: .leading, spacing: 0) {
            Text(highlightedTitle)
                .font(.brandDisplay)
                .foregroundStyle(Color.textMain)
                .lineSpacing(2)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, BrandTokens.Space.s5)

            Spacer(minLength: 16)

            miniPhonePreview
                .frame(maxWidth: .infinity, alignment: .center)

            OnboardingGenerateHooksTransition(
                brushProgress: showsHighlight ? 1 : 0,
                messageKey: "onboarding.flow.following.transition",
                highlightKey: "onboarding.flow.following.transition.highlight",
                brushDelay: 0
            )
            .opacity(showsCaption ? 1 : 0)
            .offset(y: showsCaption || reduceMotion ? 0 : 6)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.26), value: showsCaption)
            .accessibilityHidden(!showsCaption)

            Spacer(minLength: 18)
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .accessibilityIdentifier("onboarding.page.following")
        .task(id: isActive) {
            guard isActive, revealPhase < Self.finalPhase else { return }
            if reduceMotion {
                revealPhase = Self.finalPhase
                return
            }

            let steps: [(phase: Int, delayMs: Int)] = [
                (1, 260), // Toast
                (2, 140), // Creator 1
                (3, 140), // Creator 2
                (4, 140), // Creator 3 + footer
                (5, 220), // Bottom caption
                (6, 320)  // Yellow highlight after caption settles
            ]

            for step in steps where step.phase > revealPhase {
                try? await Task.sleep(for: .milliseconds(step.delayMs))
                guard !Task.isCancelled else { return }
                revealPhase = step.phase
            }
        }
    }

    private var miniPhonePreview: some View {
        ZStack {
            RoundedRectangle(cornerRadius: OnboardingPhoneFrameMetrics.outerCornerRadius, style: .continuous)
                .fill(Color.black)

            VStack(spacing: 0) {
                // Header mirroring FollowingTabView
                HStack(spacing: 6) {
                    HStack(alignment: .firstTextBaseline, spacing: 4) {
                        Text(L10n.text("following.title"))
                            .font(.system(size: 13.5, weight: .bold))
                            .tracking(-0.3)
                            .foregroundStyle(Color.textMain)
                        Text(verbatim: "3 / 5")
                            .font(.system(size: 9, weight: .medium).monospacedDigit())
                            .foregroundStyle(Color.textTertiary)
                    }
                    Spacer()
                    ZStack {
                        Circle()
                            .fill(Color.white)
                            .overlay(Circle().stroke(Color.black.opacity(0.08), lineWidth: 0.6))
                            .frame(width: 22, height: 22)
                        Image(systemName: "plus")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(Color.textMain)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.top, 12)
                .padding(.bottom, 7)

                // Subtle glass toast mirroring FollowingTabView.toastMessage
                let showsToast = revealPhase >= 1
                HStack(spacing: 5) {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(Color.accentPrimary)
                    Text(L10n.text("onboarding.flow.following.preview.toast"))
                        .font(.system(size: 8.5, weight: .medium))
                        .foregroundStyle(Color.textMain)
                        .lineLimit(1)
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 5)
                .background(Color.white.opacity(0.95), in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 9, style: .continuous)
                        .stroke(Color.black.opacity(0.06), lineWidth: 0.6)
                )
                .padding(.horizontal, 9)
                .padding(.bottom, 7)
                .opacity(showsToast ? 1 : 0)
                .offset(y: showsToast || reduceMotion ? 0 : 4)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.22), value: showsToast)

                // Editorial white card with 3 rich artwork rows
                VStack(spacing: 0) {
                    ForEach(Array(shows.enumerated()), id: \.element.id) { index, show in
                        let rowVisible = revealPhase >= index + 2
                        if index > 0 {
                            Divider()
                                .overlay(Color.black.opacity(0.06))
                                .padding(.leading, 44)
                                .opacity(rowVisible ? 1 : 0)
                                .animation(reduceMotion ? nil : .easeOut(duration: 0.20), value: rowVisible)
                        }
                        HStack(alignment: .top, spacing: 8) {
                            ZStack(alignment: .bottomTrailing) {
                                RoundedRectangle(cornerRadius: 7, style: .continuous)
                                    .fill(
                                        LinearGradient(
                                            colors: [Color(hex: show.coverTopHex), Color(hex: show.coverBottomHex)],
                                            startPoint: .topLeading,
                                            endPoint: .bottomTrailing
                                        )
                                    )
                                    .frame(width: 30, height: 30)
                                    .overlay(
                                        Text(verbatim: show.monogram)
                                            .font(.system(size: 9, weight: .heavy))
                                            .foregroundStyle(.white)
                                    )
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 7, style: .continuous)
                                            .stroke(Color.black.opacity(0.08), lineWidth: 0.5)
                                    )

                                Circle()
                                    .fill(show.isYouTube ? Color(hex: "FF0000") : Color(hex: "8C40E0"))
                                    .frame(width: 11, height: 11)
                                    .overlay(
                                        Image(systemName: show.isYouTube ? "play.fill" : "waveform")
                                            .font(.system(size: 5.5, weight: .bold))
                                            .foregroundStyle(.white)
                                    )
                                    .offset(x: 2, y: 2)
                            }

                            VStack(alignment: .leading, spacing: 1.5) {
                                HStack(spacing: 4) {
                                    Text(verbatim: show.title)
                                        .font(.system(size: 9.5, weight: .semibold))
                                        .foregroundStyle(Color.textMain)
                                        .lineLimit(1)
                                    Circle()
                                        .fill(Color.accentPrimary)
                                        .frame(width: 4.5, height: 4.5)
                                }
                                Text(verbatim: show.subtitle)
                                    .font(.system(size: 7.5))
                                    .foregroundStyle(Color.textSub)
                                    .lineLimit(1)
                                Text(L10n.text(show.latestKey))
                                    .font(.system(size: 7.5))
                                    .foregroundStyle(Color.textTertiary)
                                    .lineLimit(1)
                                    .padding(.top, 0.5)
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(.horizontal, 9)
                        .padding(.vertical, 8)
                        .opacity(rowVisible ? 1 : 0)
                        .offset(y: rowVisible || reduceMotion ? 0 : 5)
                        .animation(reduceMotion ? nil : .easeOut(duration: 0.22), value: rowVisible)
                    }
                }
                .background(Color.white, in: RoundedRectangle(cornerRadius: 13, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 13, style: .continuous)
                        .stroke(Color.black.opacity(0.06), lineWidth: 0.6)
                )
                .padding(.horizontal, 9)

                let showsFooter = revealPhase >= 4
                Text(L10n.text("onboarding.flow.following.preview.footer"))
                    .font(.system(size: 7.5))
                    .foregroundStyle(Color.textTertiary)
                    .multilineTextAlignment(.center)
                    .padding(.top, 6)
                    .padding(.horizontal, 10)
                    .opacity(showsFooter ? 1 : 0)
                    .animation(reduceMotion ? nil : .easeOut(duration: 0.22), value: showsFooter)

                Spacer(minLength: 6)

                // Floating Notes / Following pill tab bar
                HStack(spacing: 4) {
                    Text(L10n.text("onboarding.flow.following.preview.tab_notes"))
                        .font(.system(size: 8.5, weight: .semibold))
                        .foregroundStyle(Color.textTertiary)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 4)

                    Text(L10n.text("following.title"))
                        .font(.system(size: 8.5, weight: .semibold))
                        .foregroundStyle(Color.accentPrimary)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 4)
                        .background(Color.accentPrimary.opacity(0.12), in: Capsule())
                }
                .padding(3)
                .background(Color.white.opacity(0.96), in: Capsule())
                .overlay(Capsule().stroke(Color.black.opacity(0.08), lineWidth: 0.6))
                .shadow(color: Color.black.opacity(0.06), radius: 6, x: 0, y: 2)
                .padding(.horizontal, 18)
                .padding(.bottom, 9)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .background(Color.bgPrimary)
            .clipShape(RoundedRectangle(cornerRadius: OnboardingPhoneFrameMetrics.screenCornerRadius, style: .continuous))
            .padding(.horizontal, OnboardingPhoneFrameMetrics.horizontalBezel)
            .padding(.vertical, OnboardingPhoneFrameMetrics.verticalBezel)
        }
        .aspectRatio(0.55, contentMode: .fit)
        .frame(maxWidth: 214, minHeight: 280)
        .shadow(color: Color.shadowColor.opacity(0.45), radius: 16, x: 0, y: 9)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(L10n.text("onboarding.flow.following.transition")))
    }

    private var highlightedTitle: AttributedString {
        var prefix = AttributedString(L10n.text("onboarding.flow.following.title.prefix"))
        prefix.foregroundColor = Color.textMain

        var highlight = AttributedString(L10n.text("onboarding.flow.following.title.highlight"))
        highlight.foregroundColor = Color.accentPrimary

        var suffix = AttributedString(onboardingOptionalTitleText("onboarding.flow.following.title.suffix"))
        suffix.foregroundColor = Color.textMain

        return prefix + highlight + suffix
    }
}

private struct OnboardingGenerateHooksPage: View {
    let isActive: Bool
    @Binding var isFlowComplete: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var revealStarted = false
    @State private var videoCompleted = false
    @State private var videoCompacted = false

    private var canReveal: Bool {
        isActive && videoCompleted && scenePhase == .active
    }

    var body: some View {
        let messageVisible = isFlowComplete || revealStarted
        let compact = isFlowComplete || videoCompacted

        VStack(alignment: .leading, spacing: 0) {
            Text(highlightedTitle)
                .font(.brandDisplay)
                .foregroundStyle(Color.textMain)
                .lineSpacing(2)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, BrandTokens.Space.s5)

            ShareDemoStageView(
                step: .generateHooks,
                isActive: isActive,
                maxPhoneWidth: compact ? 180 : 260,
                onComplete: complete
            )
            .frame(maxWidth: .infinity, alignment: .center)
            .padding(.top, BrandTokens.Space.s4)

            if compact {
                OnboardingGenerateHooksTransition(brushProgress: messageVisible ? 1 : 0)
                    .padding(.top, BrandTokens.Space.s4)
                    .opacity(messageVisible ? 1 : 0)
                    .offset(y: messageVisible || reduceMotion ? 0 : 6)
                    .accessibilityHidden(!messageVisible)
            }

            Spacer(minLength: 18)
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .accessibilityIdentifier("onboarding.page.generate_hooks")
        .task(id: canReveal) {
            await revealTransition()
        }
    }

    private func revealTransition() async {
        guard canReveal, !isFlowComplete else { return }
        guard !reduceMotion else {
            isFlowComplete = true
            return
        }

        withAnimation(.easeInOut(duration: 0.35)) {
            videoCompacted = true
        }
        // Finish resizing before revealing the message beneath the demo.
        try? await Task.sleep(for: .milliseconds(350))
        guard !Task.isCancelled else { return }

        if !revealStarted {
            withAnimation(.easeOut(duration: 0.20)) {
                revealStarted = true
            }
            // Finish the text and underline reveal, then pause before showing the CTA.
            try? await Task.sleep(for: .milliseconds(700))
            guard !Task.isCancelled else { return }
        }
        withAnimation(.easeOut(duration: 0.18)) {
            isFlowComplete = true
        }
        OnboardingHaptics.ctaReady()
    }

    private func complete() {
        videoCompleted = true
    }

    private var highlightedTitle: AttributedString {
        var prefix = AttributedString(L10n.text("onboarding.flow.generate_hooks.title.prefix"))
        prefix.foregroundColor = Color.textMain

        var highlight = AttributedString(L10n.text("onboarding.flow.generate_hooks.title.highlight"))
        highlight.foregroundColor = Color.accentPrimary

        var suffix = AttributedString(onboardingOptionalTitleText("onboarding.flow.generate_hooks.title.suffix"))
        suffix.foregroundColor = Color.textMain

        return prefix + highlight + suffix
    }
}

private struct OnboardingGenerateHooksTransition: View {
    let brushProgress: Double
    var messageKey: String = "onboarding.flow.generate_hooks.transition"
    var highlightKey: String = "onboarding.flow.generate_hooks.transition.highlight"
    var brushDelay: Double = 0.12
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        message
            .font(.system(size: 20, weight: .medium))
            .foregroundStyle(Color.textMain)
            .multilineTextAlignment(.center)
            .lineSpacing(3)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: 302)
            .frame(maxWidth: .infinity)
            .padding(.top, 28)
            .padding(.bottom, 4)
    }

    @ViewBuilder
    private var message: some View {
        if #available(iOS 18.0, *) {
            let renderer = CreatorSkillsUnderline(progress: brushProgress)
            formattedMessage { $0.customAttribute(CreatorSkillsHighlight()) }
                .textRenderer(renderer)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.34).delay(brushDelay), value: brushProgress)
                // Keep the visible text centered after expanding the brush's drawing area.
                .offset(x: -renderer.displayPadding.leading)
        } else {
            formattedMessage { $0.underline(brushProgress > 0, color: .inspirationAccent) }
        }
    }

    private func formattedMessage(highlight: (Text) -> Text) -> Text {
        let message = L10n.text(messageKey)
        let phrase = L10n.text(highlightKey)
        guard !phrase.isEmpty, let range = message.range(of: phrase) else {
            return Text(verbatim: message)
        }

        let prefix = Text(verbatim: String(message[..<range.lowerBound]))
        let emphasizedPhrase = highlight(Text(verbatim: String(message[range])).fontWeight(.semibold))
        let suffix = Text(verbatim: String(message[range.upperBound...]))
        // The fragments already come from a localized sentence. Combine them without another lookup.
        return prefix + emphasizedPhrase + suffix
    }
}

@available(iOS 18.0, *)
private struct CreatorSkillsHighlight: TextAttribute {}

@available(iOS 18.0, *)
private struct CreatorSkillsUnderline: TextRenderer {
    var progress: Double

    var animatableData: Double {
        get { progress }
        set { progress = newValue }
    }

    var displayPadding: EdgeInsets {
        EdgeInsets(top: 0, leading: 9, bottom: 8, trailing: 11)
    }

    func draw(layout: Text.Layout, in context: inout GraphicsContext) {
        for line in layout {
            for run in line where progress > 0 && run[CreatorSkillsHighlight.self] != nil {
                drawBrushStroke(under: run.typographicBounds.rect, in: context)
            }
            context.draw(line)
        }
    }

    private func drawBrushStroke(under bounds: CGRect, in context: GraphicsContext) {
        let left = bounds.minX - 7
        let right = bounds.maxX + 9
        let width = right - left
        let bottom = bounds.maxY

        var stroke = Path()
        stroke.move(to: CGPoint(x: left, y: bottom - 2))
        stroke.addCurve(
            to: CGPoint(x: right - 1, y: bottom - 5),
            control1: CGPoint(x: left + width * 0.24, y: bottom - 16),
            control2: CGPoint(x: left + width * 0.68, y: bottom - 19)
        )
        stroke.addQuadCurve(
            to: CGPoint(x: right - 2, y: bottom + 5),
            control: CGPoint(x: right + 3, y: bottom + 1)
        )
        stroke.addCurve(
            to: CGPoint(x: left + 1, y: bottom + 8),
            control1: CGPoint(x: left + width * 0.70, y: bottom + 1),
            control2: CGPoint(x: left + width * 0.28, y: bottom + 6)
        )
        stroke.addQuadCurve(
            to: CGPoint(x: left, y: bottom - 2),
            control: CGPoint(x: left - 3, y: bottom + 4)
        )
        stroke.closeSubpath()

        let yellow = Color(hex: "FFCB60")
        let gradient = Gradient(stops: [
            .init(color: yellow.opacity(0.18), location: 0),
            .init(color: yellow.opacity(0.61), location: 0.14),
            .init(color: yellow.opacity(0.86), location: 0.50),
            .init(color: yellow.opacity(0.65), location: 0.77),
            .init(color: yellow.opacity(0.20), location: 1)
        ])
        var brushContext = context
        var visibleBounds = stroke.boundingRect
        visibleBounds.size.width *= CGFloat(progress)
        brushContext.clip(to: Path(visibleBounds))
        brushContext.fill(stroke, with: .linearGradient(
            gradient,
            startPoint: CGPoint(x: left, y: bottom),
            endPoint: CGPoint(x: right, y: bottom)
        ))
    }
}

// MARK: - AI Skills Page

private struct OnboardingAISkillsPage: View {
    let isActive: Bool
    let availableHeight: CGFloat
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var revealPhase = 1

    var body: some View {
        pageContent(isCompactHeight: availableHeight <= 600)
        .accessibilityIdentifier("onboarding.page.ai_skills")
        .task(id: isActive) {
            await revealSkills()
        }
    }

    private func pageContent(isCompactHeight: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(highlightedTitle)
                .font(.brandDisplay)
                .foregroundStyle(Color.textMain)
                .lineSpacing(2)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, BrandTokens.Space.s5)

            AISkillsDesignedDemoCard(
                isCompactHeight: isCompactHeight,
                revealPhase: revealPhase
            )
            .padding(.top, isCompactHeight ? 16 : 32)

            Spacer(minLength: isCompactHeight ? 18 : 28)
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }

    private func revealSkills() async {
        let finalPhase = AISkillsLibraryPreviewItem.previewItems.count + 2
        guard isActive, revealPhase < finalPhase else { return }

        guard !reduceMotion else {
            revealPhase = finalPhase
            return
        }

        try? await Task.sleep(nanoseconds: 300_000_000)

        for phase in (revealPhase + 1)...finalPhase {
            guard !Task.isCancelled else { return }
            withAnimation(.easeOut(duration: 0.24)) {
                revealPhase = phase
            }
            try? await Task.sleep(
                nanoseconds: phase == finalPhase ? 280_000_000 : 220_000_000
            )
        }
    }

    private var highlightedTitle: AttributedString {
        var title = AttributedString(L10n.text("onboarding.flow.ai_skills.title"))
        title.foregroundColor = Color.textMain
        let highlight = L10n.text("onboarding.flow.ai_skills.title.highlight")

        if let highlightRange = title.range(of: highlight) {
            title[highlightRange].foregroundColor = Color.accentPrimary
        }

        return title
    }
}

private struct AISkillsDesignedDemoCard: View {
    let isCompactHeight: Bool
    let revealPhase: Int

    private var visibleSkills: [AISkillsLibraryPreviewItem] {
        let visibleCount = min(max(revealPhase, 1), AISkillsLibraryPreviewItem.previewItems.count)
        return AISkillsLibraryPreviewItem.previewItems.prefix(visibleCount).compactMap { item in
            guard let recipe = AgentRecipe.allRecipes.first(where: { $0.id == item.recipeID }) else {
                return nil
            }
            return AISkillsLibraryPreviewItem(
                recipeID: item.recipeID,
                status: item.status,
                recipe: recipe
            )
        }
    }

    private var showsBuildYourOwn: Bool {
        revealPhase > AISkillsLibraryPreviewItem.previewItems.count
    }

    private var showsLibrarySummary: Bool {
        revealPhase > AISkillsLibraryPreviewItem.previewItems.count + 1
    }

    var body: some View {
        VStack(alignment: .leading, spacing: isCompactHeight ? 10 : 12) {
            HStack(alignment: .center, spacing: 10) {
                Text(L10n.text("recipes.section.library"))
                    .font(.system(size: 11, weight: .bold))
                    .foregroundStyle(Color.textSub)
                    .tracking(0.5)
                    .textCase(.uppercase)

                Spacer(minLength: 0)

                if showsLibrarySummary {
                    AISkillsLibraryIconStack()
                        .transition(.opacity.combined(with: .move(edge: .trailing)))
                }
            }

            VStack(spacing: 0) {
                ForEach(Array(visibleSkills.enumerated()), id: \.element.id) { index, item in
                    AISkillsLibraryPreviewRow(item: item, isCompactHeight: isCompactHeight)
                        .transition(.opacity.combined(with: .move(edge: .bottom)))

                    if index < visibleSkills.count - 1 {
                        Divider()
                            .padding(.leading, isCompactHeight ? 52 : 58)
                            .transition(.opacity)
                    }
                }
            }
            .background(Color.white)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .stroke(Color.black.opacity(0.06), lineWidth: 1)
            )

            if showsBuildYourOwn {
                AISkillsBuildYourOwnRow()
                    .transition(.opacity.combined(with: .move(edge: .bottom)))
            }
        }
        .padding(isCompactHeight ? 12 : 14)
        .background(
            RoundedRectangle(cornerRadius: BrandTokens.Radius.card, style: .continuous)
                .fill(Color.white.opacity(0.96))
                .brandShadow(BrandTokens.Shadow.card)
        )
    }
}

private struct AISkillsLibraryPreviewItem: Identifiable {
    enum Status {
        case installed
        case new
    }

    let recipeID: String
    let status: Status
    var recipe: AgentRecipe?

    var id: String { recipeID }

    static let previewItems: [AISkillsLibraryPreviewItem] = [
        .init(recipeID: "hook_generator", status: .installed),
        .init(recipeID: "why_viral", status: .installed),
        .init(recipeID: "rewrite", status: .installed),
        .init(recipeID: "caption_pack", status: .installed),
        .init(recipeID: "repurpose_pack", status: .installed),
        .init(recipeID: "style_match", status: .installed)
    ]
}

private struct AISkillsLibraryPreviewRow: View {
    let item: AISkillsLibraryPreviewItem
    let isCompactHeight: Bool

    var body: some View {
        if let recipe = item.recipe {
            HStack(spacing: isCompactHeight ? 10 : 12) {
                CreatorSkillIcon(
                    recipe: recipe,
                    size: isCompactHeight ? 16 : 18,
                    container: isCompactHeight ? 36 : 40
                )

                Text(recipe.localizedName)
                    .font(.system(size: isCompactHeight ? 14 : 15, weight: .semibold))
                    .foregroundStyle(Color.textMain)
                    .lineLimit(1)
                    .minimumScaleFactor(0.86)

                Spacer(minLength: 8)

                AISkillsLibraryStatusBadge(status: item.status)
            }
            .frame(minHeight: isCompactHeight ? 43 : 48)
            .padding(.horizontal, isCompactHeight ? 10 : 12)
            .padding(.vertical, isCompactHeight ? 4 : 5)
        }
    }
}

private struct AISkillsBuildYourOwnRow: View {
    var body: some View {
        HStack(spacing: 12) {
            ZStack {
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .fill(Color.secondaryHighlight)
                Image(systemName: "sparkles")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(Color.accentSecondary)
            }
            .frame(width: 40, height: 40)

            Text(L10n.text("onboarding.flow.ai_skills.demo.build_your_own"))
                .font(.system(size: 14, weight: .bold))
                .foregroundStyle(Color.textMain)
                .lineLimit(1)
                .minimumScaleFactor(0.82)

            Text(L10n.text("recipes.custom.create.badge"))
                .font(.system(size: 10.5, weight: .bold))
                .foregroundStyle(Color.accentPrimary)
                .padding(.horizontal, 7)
                .padding(.vertical, 3)
                .background(Capsule().fill(Color.selectionHighlight))

            Spacer(minLength: 0)

            Image(systemName: "plus.circle.fill")
                .font(.system(size: 20, weight: .semibold))
                .foregroundStyle(Color.accentPrimary)
        }
        .frame(minHeight: 54)
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .background(
            RoundedRectangle(cornerRadius: 15, style: .continuous)
                .fill(Color.white.opacity(0.90))
                .overlay(
                    RoundedRectangle(cornerRadius: 15, style: .continuous)
                        .stroke(Color.black.opacity(0.05), lineWidth: 1)
                )
        )
    }
}

private struct AISkillsLibraryStatusBadge: View {
    let status: AISkillsLibraryPreviewItem.Status

    var body: some View {
        Text(title)
            .font(.system(size: 10.5, weight: .bold))
            .foregroundStyle(foreground)
            .lineLimit(1)
            .minimumScaleFactor(0.82)
            .padding(.horizontal, 7)
            .padding(.vertical, 3)
            .background(Capsule().fill(background))
    }

    private var title: String {
        switch status {
        case .installed:
            return L10n.text("recipes.section.installed")
        case .new:
            return L10n.text("common.new")
        }
    }

    private var foreground: Color {
        switch status {
        case .installed:
            return Color.accentPrimary
        case .new:
            return Color.accentSecondary
        }
    }

    private var background: Color {
        switch status {
        case .installed:
            return Color.selectionHighlight
        case .new:
            return Color.secondaryHighlight
        }
    }
}

private struct AISkillsLibraryIconStack: View {
    private var recipes: [AgentRecipe] {
        ["hook_generator", "rewrite", "caption_pack", "repurpose_pack"].compactMap { id in
            AgentRecipe.allRecipes.first { $0.id == id }
        }
    }

    var body: some View {
        HStack(spacing: -7) {
            ForEach(recipes) { recipe in
                CreatorSkillIcon(recipe: recipe, size: 13, container: 28)
                    .background(Circle().fill(Color.white))
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                    .shadow(color: Color.shadowColor.opacity(0.18), radius: 4, x: 0, y: 2)
            }

            Text(verbatim: "10+")
                .font(.system(size: 10, weight: .black))
                .foregroundStyle(Color.accentPrimary)
                .frame(width: 31, height: 28)
                .background(
                    Capsule()
                        .fill(Color.accentPrimary.opacity(0.10))
                        .overlay(Capsule().stroke(Color.accentPrimary.opacity(0.16), lineWidth: 1))
                )
                .padding(.leading, 3)
        }
    }
}

// MARK: - Share Extension Page

private struct OnboardingSaveVideoPage: View {
    let isActive: Bool
    @Binding var isFlowComplete: Bool
    @State private var revealVideo = false
    @State private var platformRevealPhase = 0
    @State private var videoCompleted = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(highlightedTitle)
                .font(.brandDisplay)
                .foregroundStyle(Color.textMain)
                .lineSpacing(2)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, BrandTokens.Space.s5)

            ShareDemoStageView(
                step: .share,
                isActive: isActive,
                onComplete: complete
            )
            .frame(maxWidth: .infinity, alignment: .center)
            .padding(.top, BrandTokens.Space.s3)
            .opacity(revealVideo ? 1 : 0)
            .offset(y: revealVideo ? 0 : 10)
            .allowsHitTesting(revealVideo)
            .accessibilityHidden(!revealVideo)

            if platformRevealPhase > 0 {
                VStack(spacing: 12) {
                    if platformRevealPhase >= 1 {
                        Text(L10n.text("onboarding.flow.save_video.platforms"))
                            .font(.brandBody.weight(.semibold))
                            .foregroundStyle(Color.textMain)
                            .multilineTextAlignment(.center)
                            .fixedSize(horizontal: false, vertical: true)
                            .transition(.opacity.combined(with: .scale(scale: 0.98)))
                    }

                    ShareSupportedPlatformsRow(visibleCount: max(0, platformRevealPhase - 1))
                }
                .frame(maxWidth: .infinity)
                .padding(.top, BrandTokens.Space.s3)
                .transition(.opacity.combined(with: .scale(scale: 0.98)))
            }

            Spacer(minLength: 18)
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .accessibilityIdentifier("onboarding.page.save_video")
        .animation(.spring(response: 0.34, dampingFraction: 0.86), value: revealVideo)
        .animation(.easeOut(duration: 0.24), value: platformRevealPhase)
        .task {
            guard !revealVideo else { return }
            withAnimation(.spring(response: 0.34, dampingFraction: 0.86)) {
                revealVideo = true
            }
        }
        .task(id: videoCompleted) {
            guard videoCompleted, !isFlowComplete else { return }
            for phase in 1...(ShareSupportedPlatform.allCases.count + 1) {
                try? await Task.sleep(nanoseconds: phase == 1 ? 160_000_000 : 280_000_000)
                withAnimation(.easeOut(duration: 0.24)) {
                    platformRevealPhase = phase
                }
            }
            try? await Task.sleep(nanoseconds: 260_000_000)
            OnboardingHaptics.ctaReady()
            isFlowComplete = true
        }
    }

    private func complete() {
        videoCompleted = true
    }

    private var highlightedTitle: AttributedString {
        var prefix = AttributedString(L10n.text("onboarding.flow.save_video.title.prefix"))
        prefix.foregroundColor = Color.textMain

        var highlight = AttributedString(L10n.text("onboarding.flow.save_video.title.highlight"))
        highlight.foregroundColor = Color.accentPrimary

        var suffix = AttributedString(onboardingOptionalTitleText("onboarding.flow.save_video.title.suffix"))
        suffix.foregroundColor = Color.textMain

        return prefix + highlight + suffix
    }
}

private struct OnboardingExtractIdeasPage: View {
    let isActive: Bool
    @Binding var isFlowComplete: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var sectionRevealPhase = 0
    @State private var videoCompleted = false

    private var canRevealSections: Bool {
        isActive && videoCompleted && scenePhase == .active
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(highlightedTitle)
                .font(.brandDisplay)
                .foregroundStyle(Color.textMain)
                .lineSpacing(2)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, BrandTokens.Space.s5)

            ShareDemoStageView(
                step: .importNote,
                isActive: isActive,
                onComplete: complete
            )
            .frame(maxWidth: .infinity, alignment: .center)
            .padding(.top, BrandTokens.Space.s4)

            if sectionRevealPhase > 0 || isFlowComplete {
                ExtractedVideoSectionsGrid(
                    visibleCount: isFlowComplete ? ExtractedVideoSection.allCases.count : sectionRevealPhase - 1
                )
                    .padding(.top, BrandTokens.Space.s3)
                    .transition(reduceMotion ? .identity : .opacity)
            }

            Spacer(minLength: 18)
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .accessibilityIdentifier("onboarding.page.extract_ideas")
        .task(id: canRevealSections) {
            await revealSections()
        }
    }

    private func revealSections() async {
        guard canRevealSections, !isFlowComplete else { return }
        guard !reduceMotion else {
            isFlowComplete = true
            return
        }

        let finalPhase = ExtractedVideoSection.allCases.count + 1
        for phase in (sectionRevealPhase + 1)..<(finalPhase + 1) {
            try? await Task.sleep(for: .milliseconds(phase == 1 ? 160 : 260))
            guard !Task.isCancelled else { return }
            withAnimation(.easeOut(duration: 0.24)) {
                sectionRevealPhase = phase
            }
            if phase > 1 {
                OnboardingHaptics.revealSection()
            }
        }
        try? await Task.sleep(for: .milliseconds(260))
        guard !Task.isCancelled else { return }
        isFlowComplete = true
    }

    private func complete() {
        videoCompleted = true
    }

    private var highlightedTitle: AttributedString {
        var title = AttributedString(L10n.text("onboarding.flow.extract_ideas.title"))
        title.foregroundColor = Color.textMain
        let highlight = L10n.text("onboarding.flow.extract_ideas.title.highlight")

        if let highlightRange = title.range(of: highlight) {
            title[highlightRange].foregroundColor = Color.accentPrimary
        }

        return title
    }
}

private enum ExtractedVideoSection: String, CaseIterable {
    case description = "onboarding.flow.extract_ideas.section.description"
    case author = "onboarding.flow.extract_ideas.section.author"
    case link = "onboarding.flow.extract_ideas.section.link"
    case transcript = "onboarding.flow.extract_ideas.section.transcript"

    var symbol: String {
        switch self {
        case .description: "doc.text"
        case .author: "person"
        case .link: "link"
        case .transcript: "waveform"
        }
    }

    var tint: Color {
        switch self {
        case .description, .transcript: .accentPrimary
        case .author, .link: Color(hex: "587E9E")
        }
    }
}

private struct ExtractedVideoSectionsGrid: View {
    let visibleCount: Int

    var body: some View {
        VStack(alignment: .leading, spacing: BrandTokens.Space.s2) {
            Text(L10n.text("onboarding.flow.extract_ideas.saved_as"))
                .font(.brandLabel)
                .foregroundStyle(Color.textSub)
                .padding(.leading, 6)

            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: BrandTokens.Space.s1) {
                ForEach(Array(ExtractedVideoSection.allCases.enumerated()), id: \.element) { index, section in
                    let isVisible = index < visibleCount

                    HStack(spacing: 10) {
                        Image(systemName: section.symbol)
                            .font(.system(size: 16, weight: .medium))
                            .foregroundStyle(section.tint)
                            .frame(width: 26, height: 26)
                            .background(Color(hex: "E5F1FA"), in: RoundedRectangle(cornerRadius: 8))
                            .accessibilityHidden(true)

                        Text(L10n.text(section.rawValue))
                            .font(.brandBodySmall.weight(.semibold))
                            .foregroundStyle(Color.textMain)
                            .lineLimit(2)
                            .minimumScaleFactor(0.85)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, BrandTokens.Space.s2)
                    .padding(.vertical, 7)
                    .background(Color(hex: "FFF8F1").opacity(0.88), in: RoundedRectangle(cornerRadius: 14))
                    .opacity(isVisible ? 1 : 0)
                    .offset(y: isVisible ? 0 : 6)
                    .accessibilityHidden(!isVisible)
                }
            }
        }
        .padding(.horizontal, BrandTokens.Space.s1)
        .padding(.vertical, 10)
    }
}

private struct ShareSupportedPlatformsRow: View {
    var visibleCount = ShareSupportedPlatform.allCases.count

    var body: some View {
        HStack(spacing: BrandTokens.Space.s1) {
            ForEach(Array(ShareSupportedPlatform.allCases.enumerated()), id: \.element) { index, platform in
                let isVisible = index < visibleCount

                HStack(spacing: 5) {
                    platform.logo
                        .frame(width: 20, height: 20)
                        .accessibilityHidden(true)

                    Text(verbatim: platform.rawValue)
                        .font(.brandBodySmall.weight(.semibold))
                        .foregroundStyle(Color.textMain)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                .frame(maxWidth: .infinity)
                .opacity(isVisible ? 1 : 0)
                .scaleEffect(isVisible ? 1 : 0.96)
                .accessibilityHidden(!isVisible)
                .animation(
                    .easeOut(duration: 0.22).delay(Double(index) * 0.025),
                    value: visibleCount
                )
            }
        }
        .padding(.vertical, 4)
        .frame(maxWidth: 364)
        .frame(maxWidth: .infinity, alignment: .center)
        .accessibilityElement(children: .combine)
    }
}

private enum ShareSupportedPlatform: String, CaseIterable {
    case tiktok = "TikTok"
    case youtube = "YouTube"
    case reels = "Reels"
    case podcasts = "Podcasts"

    @ViewBuilder
    var logo: some View {
        switch self {
        case .tiktok:
            let mark = Image("TikTokBrandLogo").resizable().scaledToFit()
            ZStack {
                mark.foregroundStyle(Color(hex: "25F4EE")).offset(x: -0.7, y: -0.7)
                mark.foregroundStyle(Color(hex: "FE2C55")).offset(x: 0.7, y: 0.7)
                mark.foregroundStyle(Color.textMain)
            }
        case .youtube:
            Image("YouTubeBrandLogo")
                .resizable()
                .scaledToFit()
                .foregroundStyle(Color(hex: "FF0000"))
        case .reels:
            Image("InstagramBrandLogo")
                .resizable()
                .scaledToFit()
                .foregroundStyle(
                    LinearGradient(
                        colors: [Color(hex: "833AB4"), Color(hex: "E1306C"), Color(hex: "FCAF45")],
                        startPoint: .topTrailing,
                        endPoint: .bottomLeading
                    )
                )
        case .podcasts:
            ZStack {
                RoundedRectangle(cornerRadius: 5, style: .continuous)
                    .fill(
                        LinearGradient(
                            colors: [Color(hex: "F28C4E"), Color(hex: "DC5A26")],
                            startPoint: .top,
                            endPoint: .bottom
                        )
                    )
                Image(systemName: "waveform")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundStyle(.white)
            }
        }
    }
}

private enum ShareDemoStep: String, Identifiable {
    case share
    case importNote
    case generateHooks

    var id: String { rawValue }

    var resourceName: String {
        switch self {
        case .share: return "demo1"
        case .importNote: return "demo2"
        case .generateHooks: return "demo3"
        }
    }

}

private struct ShareDemoStageView: View {
    let step: ShareDemoStep
    let isActive: Bool
    let onComplete: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    let maxPhoneWidth: CGFloat
    private var phoneAspectRatio: CGFloat {
        step == .generateHooks ? 0.52 : 0.56
    }

    @StateObject private var loader: ShareDemoVideoLoader

    init(step: ShareDemoStep, isActive: Bool, maxPhoneWidth: CGFloat = 260, onComplete: @escaping () -> Void) {
        self.step = step
        self.isActive = isActive
        self.maxPhoneWidth = maxPhoneWidth
        self.onComplete = onComplete
        _loader = StateObject(wrappedValue: ShareDemoVideoLoader(resourceName: step.resourceName, ext: "mov", onComplete: onComplete))
    }

    var body: some View {
        Button {
            OnboardingHaptics.playDemo()
            loader.togglePlayback()
        } label: {
            ZStack {
                RoundedRectangle(cornerRadius: OnboardingPhoneFrameMetrics.outerCornerRadius, style: .continuous)
                    .fill(Color.black)
                    .overlay(alignment: .top) {
                        Capsule()
                            .fill(Color.black)
                            .frame(width: 94, height: 26)
                            .padding(.top, 10)
                    }

                ZStack {
                    if let player = loader.player {
                        VideoPlayerLayerView(player: player, videoGravity: .resizeAspectFill)
                    } else {
                        ProgressView()
                            .tint(.white)
                    }

                    if loader.playbackState == .idle || loader.playbackState == .paused || loader.playbackState == .completed {
                        Circle()
                            .fill(Color.accentPrimary)
                            .frame(width: 68, height: 68)
                            .shadow(color: Color.accentPrimary.opacity(0.28), radius: 16, x: 0, y: 8)
                            .overlay {
                                Image(systemName: loader.playbackState == .completed ? "arrow.counterclockwise" : "play.fill")
                                    .font(.system(size: 23, weight: .bold))
                                    .foregroundStyle(Color.white)
                                    .offset(x: loader.playbackState == .paused ? 2 : 0)
                            }
                            .transition(.opacity.combined(with: .scale(scale: 0.9)))
                    }
                }
                .overlay(alignment: .bottom) {
                    OnboardingVideoProgressBar(progress: loader.progress)
                        .padding(.horizontal, 3)
                        .padding(.bottom, 3)
                }
                .clipShape(RoundedRectangle(cornerRadius: OnboardingPhoneFrameMetrics.screenCornerRadius, style: .continuous))
                .padding(.horizontal, OnboardingPhoneFrameMetrics.horizontalBezel)
                .padding(.vertical, OnboardingPhoneFrameMetrics.verticalBezel)
            }
            .aspectRatio(phoneAspectRatio, contentMode: .fit)
            .frame(maxWidth: maxPhoneWidth, minHeight: 180)
            .shadow(color: Color.shadowColor.opacity(0.45), radius: 16, x: 0, y: 9)
        }
        .buttonStyle(OnboardingPressButtonStyle(scale: 0.985))
        .disabled(!isActive)
        .accessibilityLabel(Text(L10n.text(accessibilityLabelKey)))
        .accessibilityValue(Text(L10n.text("onboarding.flow.demo.accessibility.progress", Int(loader.progress * 100))))
        .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: loader.playbackState)
        .task(id: isActive) {
            guard isActive else {
                loader.resetIfIncomplete()
                return
            }

            loader.prepareIfNeeded()

            if loader.playbackState == .failed {
                onComplete()
                return
            }

#if DEBUG
            // UI tests start playback explicitly so they can measure the initial layout.
            if ProcessInfo.processInfo.arguments.contains("-onboarding-demo-manual-start") { return }
#endif
            try? await Task.sleep(nanoseconds: 300_000_000)
            guard !Task.isCancelled,
                  isActive,
                  loader.playbackState == .idle,
                  UIAccessibility.isVideoAutoplayEnabled else { return }
            loader.playFromBeginning()
        }
        .onDisappear {
            loader.pause()
        }
    }

    private var accessibilityLabelKey: String {
        switch loader.playbackState {
        case .playing:
            return "onboarding.flow.demo.accessibility.pause"
        case .completed:
            return "onboarding.flow.demo.accessibility.replay"
        case .idle, .paused, .failed:
            return "onboarding.flow.demo.accessibility.play"
        }
    }
}

private struct OnboardingVideoProgressBar: View {
    let progress: Double

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule()
                    .fill(Color.white.opacity(0.24))

                Capsule()
                    .fill(Color.accentPrimary)
                    .frame(width: proxy.size.width * min(max(progress, 0), 1))
            }
        }
        .frame(height: 3)
        .accessibilityHidden(true)
    }
}

private enum ShareDemoPlaybackState: Equatable {
    case idle
    case playing
    case paused
    case completed
    case failed
}

private struct VideoPlayerLayerView: UIViewRepresentable {
    let player: AVPlayer
    var videoGravity: AVLayerVideoGravity = .resizeAspect

    func makeUIView(context: Context) -> PlayerContainerView {
        let view = PlayerContainerView()
        view.playerLayer.player = player
        view.playerLayer.videoGravity = videoGravity
        view.backgroundColor = .black
        return view
    }

    func updateUIView(_ uiView: PlayerContainerView, context: Context) {
        uiView.playerLayer.player = player
        uiView.playerLayer.videoGravity = videoGravity
    }
}

private final class PlayerContainerView: UIView {
    override static var layerClass: AnyClass { AVPlayerLayer.self }
    var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }
}

@MainActor
private final class ShareDemoVideoLoader: ObservableObject {
    @Published private(set) var player: AVPlayer?
    @Published private(set) var progress: Double = 0
    @Published private(set) var playbackState: ShareDemoPlaybackState = .idle

    private let resourceName: String
    private let ext: String
    private let onComplete: () -> Void
    private var endObserver: NSObjectProtocol?
    private nonisolated(unsafe) var timeObserver: Any?
    private nonisolated(unsafe) var observedPlayer: AVPlayer?
    private var hasCompleted = false
    private var hasPrepared = false

    init(resourceName: String, ext: String, onComplete: @escaping () -> Void) {
        self.resourceName = resourceName
        self.ext = ext
        self.onComplete = onComplete
    }

    func prepareIfNeeded() {
        guard !hasPrepared else { return }
        hasPrepared = true
        guard let url = Bundle.main.url(forResource: resourceName, withExtension: ext) else {
            playbackState = .failed
            return
        }
        let item = AVPlayerItem(url: url)
        let player = AVPlayer(playerItem: item)
        player.isMuted = true
        player.actionAtItemEnd = .pause
        self.player = player
        observedPlayer = player

        timeObserver = player.addPeriodicTimeObserver(
            forInterval: CMTime(seconds: 0.05, preferredTimescale: 600),
            queue: .main
        ) { [weak self, weak player] time in
            Task { @MainActor in
                guard let self, let player else { return }
                let duration = player.currentItem?.duration.seconds ?? 0
                guard duration.isFinite, duration > 0 else { return }
                self.progress = min(max(time.seconds / duration, 0), 1)
            }
        }

        endObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime,
            object: item,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor in
                self?.completeIfNeeded()
            }
        }
    }

    func togglePlayback() {
        prepareIfNeeded()
        switch playbackState {
        case .playing:
            pause()
        case .paused:
            resume()
        case .idle, .completed:
            playFromBeginning()
        case .failed:
            break
        }
    }

    func playFromBeginning() {
        prepareIfNeeded()
        guard let player else { return }
        try? AVAudioSession.sharedInstance().setCategory(.ambient, mode: .default, options: [.mixWithOthers])
        progress = 0
        playbackState = .playing
        player.seek(to: .zero)
        player.play()
    }

    private func resume() {
        guard let player else { return }
        try? AVAudioSession.sharedInstance().setCategory(.ambient, mode: .default, options: [.mixWithOthers])
        playbackState = .playing
        player.play()
    }

    func pause() {
        guard playbackState == .playing else { return }
        player?.pause()
        playbackState = .paused
    }

    func resetIfIncomplete() {
        guard !hasCompleted, playbackState != .failed else { return }
        player?.pause()
        player?.seek(to: .zero)
        progress = 0
        playbackState = .idle
    }

    private func completeIfNeeded() {
        let shouldNotifyCompletion = !hasCompleted
        hasCompleted = true
        progress = 1
        playbackState = .completed
        player?.pause()
        if shouldNotifyCompletion {
            onComplete()
        }
    }

    deinit {
        if let timeObserver, let observedPlayer {
            observedPlayer.removeTimeObserver(timeObserver)
        }
        if let endObserver {
            NotificationCenter.default.removeObserver(endObserver)
        }
    }
}

// MARK: - Shared visual helpers

private struct LaunchScreenWordmark: View {
    var body: some View {
        HStack(spacing: 0) {
            Text(verbatim: "Chill")
                .font(.custom("AvenirNext-DemiBold", size: 60))
                .foregroundColor(Color(red: 0.184, green: 0.525, blue: 1.0))

            Text(verbatim: "Script")
                .font(.custom("AvenirNext-HeavyItalic", size: 62))
                .foregroundColor(Color(red: 0.365, green: 0.569, blue: 0.961))
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: "ChillScript"))
    }
}

#Preview {
    OnboardingFlowView(onFinish: {})
        .environmentObject(AuthService.shared)
}
