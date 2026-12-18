import SwiftUI

enum InsufficientCreditsTrigger: String, Equatable {
    case linkImport = "link_import"
    case voice = "voice"
    case aiSkill = "ai_skill"
    case general = "general"

    var subtitleKey: String {
        switch self {
        case .linkImport: return "credits_upgrade.subtitle.link_import"
        case .voice: return "credits_upgrade.subtitle.voice"
        case .aiSkill: return "credits_upgrade.subtitle.ai_skill"
        case .general: return "credits_upgrade.subtitle.general"
        }
    }

    var heroIconName: String {
        switch self {
        case .linkImport: return "play.rectangle.fill"
        case .voice: return "waveform"
        case .aiSkill: return "wand.and.stars"
        case .general: return "sparkles"
        }
    }
}

@MainActor
final class InsufficientCreditsPromptManager: ObservableObject {
    static let shared = InsufficientCreditsPromptManager()

    struct Prompt: Identifiable {
        let id = UUID()
        let trigger: InsufficientCreditsTrigger
        let onUpgrade: @MainActor () -> Void
    }

    @Published private(set) var activePrompt: Prompt?
    private var pendingUpgradeAction: (@MainActor () -> Void)?

    func present(trigger: InsufficientCreditsTrigger, onUpgrade: @escaping @MainActor () -> Void) {
        guard activePrompt == nil else { return }
        let prompt = Prompt(trigger: trigger, onUpgrade: onUpgrade)
        activePrompt = prompt
        ProductAnalytics.shared.capture(
            "credits_upgrade_prompt_viewed",
            properties: ["trigger": trigger.rawValue, "surface": "main_app"]
        )
    }

    func chooseUpgrade(promptID: UUID) {
        guard let prompt = activePrompt, prompt.id == promptID else { return }
        ProductAnalytics.shared.capture(
            "credits_upgrade_prompt_cta_tapped",
            properties: ["trigger": prompt.trigger.rawValue, "surface": "main_app"]
        )
        pendingUpgradeAction = prompt.onUpgrade
        activePrompt = nil
    }

    func dismiss(promptID: UUID) {
        guard let prompt = activePrompt, prompt.id == promptID else { return }
        ProductAnalytics.shared.capture(
            "credits_upgrade_prompt_dismissed",
            properties: ["trigger": prompt.trigger.rawValue, "surface": "main_app"]
        )
        pendingUpgradeAction = nil
        activePrompt = nil
    }

    func handleSheetDisappear() {
        guard let action = pendingUpgradeAction else { return }
        pendingUpgradeAction = nil
        action()
    }
}

struct InsufficientCreditsPresentation: ViewModifier {
    @ObservedObject var manager: InsufficientCreditsPromptManager
    @State private var measuredHeight: CGFloat = 420

    func body(content: Content) -> some View {
        content.sheet(item: promptBinding, onDismiss: { manager.handleSheetDisappear() }) { prompt in
            InsufficientCreditsSheet(
                manager: manager,
                prompt: prompt,
                measuredHeight: $measuredHeight
            )
            .presentationDetents([.height(max(measuredHeight, 360))])
            .presentationCornerRadius(32)
            .presentationBackground(Color.cardBackground)
            .presentationDragIndicator(.visible)
        }
    }

    private var promptBinding: Binding<InsufficientCreditsPromptManager.Prompt?> {
        Binding(
            get: { manager.activePrompt },
            set: { newValue in
                if newValue == nil, let prompt = manager.activePrompt {
                    manager.dismiss(promptID: prompt.id)
                }
            }
        )
    }
}

struct InsufficientCreditsSheet: View {
    @ObservedObject var manager: InsufficientCreditsPromptManager
    let prompt: InsufficientCreditsPromptManager.Prompt
    @Binding var measuredHeight: CGFloat

    private enum PerkAccessory {
        case unlimited
        case pro
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            // Top bar: zero-credits lock badge + close button
            HStack(alignment: .center) {
                HStack(spacing: 6) {
                    Image(systemName: "lock.fill")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundColor(Color(hex: "E5484D"))
                    Text(L10n.text("credits_upgrade.status.zero"))
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundColor(Color(hex: "D9383E"))
                }
                .padding(.horizontal, 11)
                .padding(.vertical, 6)
                .background(Color(hex: "FEF1F1"), in: Capsule())

                Spacer()

                Button(action: { manager.dismiss(promptID: prompt.id) }) {
                    Image(systemName: "xmark")
                        .font(.system(size: 12, weight: .bold))
                        .foregroundColor(.textSub)
                        .frame(width: 32, height: 32)
                        .background(Color.bgPrimary, in: Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(L10n.text("common.close"))
            }

            // Headline
            Text(L10n.text("credits_upgrade.title"))
                .font(.system(size: 24, weight: .bold))
                .tracking(-0.4)
                .foregroundColor(.textMain)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, -4)

            // Hairline divider
            Rectangle()
                .fill(Color.separator.opacity(0.75))
                .frame(height: 1)
                .padding(.vertical, -4)

            // 4 airy single-line perks directly on pure white
            VStack(alignment: .leading, spacing: 14) {
                perkRow(
                    icon: "play.rectangle.fill",
                    iconColor: .brandBlueText,
                    textKey: "credits_upgrade.perk.transcripts",
                    accessory: .unlimited
                )
                perkRow(
                    icon: "wand.and.stars",
                    iconColor: .brandTealText,
                    textKey: "credits_upgrade.perk.ai_skills",
                    accessory: .unlimited
                )
                perkRow(
                    icon: "waveform",
                    iconColor: .brandHoneyText,
                    textKey: "credits_upgrade.perk.voice",
                    accessory: .unlimited
                )
                perkRow(
                    icon: "person.wave.2.fill",
                    iconColor: Color(hex: "5B4DC7"),
                    textKey: "credits_upgrade.perk.following",
                    accessory: .pro
                )
            }

            // Ink-black pill CTA + Not now
            VStack(spacing: 8) {
                Button(action: { manager.chooseUpgrade(promptID: prompt.id) }) {
                    Text(L10n.text("credits_upgrade.cta.upgrade"))
                        .font(.brandButton)
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity)
                        .frame(height: 54)
                        .background(Color.textMain, in: Capsule())
                        .shadow(color: Color.textMain.opacity(0.16), radius: 14, x: 0, y: 6)
                }
                .buttonStyle(.bouncy)

                Button(action: { manager.dismiss(promptID: prompt.id) }) {
                    Text(L10n.text("credits_upgrade.cta.not_now"))
                        .font(.subheadline.weight(.medium))
                        .foregroundColor(.textSub)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            .padding(.top, 4)
        }
        .padding(.horizontal, 24)
        .padding(.top, 26)
        .padding(.bottom, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            GeometryReader { geometry in
                Color.clear
                    .preference(key: InsufficientCreditsSheetHeightPreferenceKey.self, value: geometry.size.height)
            }
        )
        .onPreferenceChange(InsufficientCreditsSheetHeightPreferenceKey.self) { height in
            let adjustedHeight = height + 16
            if abs(measuredHeight - adjustedHeight) > 1 {
                measuredHeight = adjustedHeight
            }
        }
    }

    private func perkRow(
        icon: String,
        iconColor: Color,
        textKey: String,
        accessory: PerkAccessory
    ) -> some View {
        HStack(spacing: 12) {
            ZStack {
                Circle()
                    .fill(Color.bgPrimary)
                    .frame(width: 34, height: 34)
                Image(systemName: icon)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundColor(iconColor)
            }
            .accessibilityHidden(true)

            Text(L10n.text(textKey))
                .font(.system(size: 15, weight: .medium))
                .foregroundColor(.textMain)
                .lineLimit(1)
                .minimumScaleFactor(0.88)

            Spacer(minLength: 8)

            switch accessory {
            case .unlimited:
                Image(systemName: "infinity")
                    .font(.system(size: 14, weight: .medium))
                    .foregroundColor(.textTertiary)
                    .accessibilityHidden(true)
            case .pro:
                Text(verbatim: "PRO")
                    .font(.system(size: 10, weight: .bold))
                    .tracking(0.6)
                    .foregroundColor(.textMain)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(Color.bgPrimary, in: Capsule())
            }
        }
    }
}

private struct InsufficientCreditsSheetHeightPreferenceKey: PreferenceKey {
    static var defaultValue: CGFloat = 420

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = nextValue()
    }
}
