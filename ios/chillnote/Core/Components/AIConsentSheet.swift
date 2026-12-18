import SwiftUI
import UIKit

struct AIConsentSheet: View {
    @ObservedObject var consentManager: AIConsentManager
    let prompt: AIConsentManager.Prompt
    @Binding var measuredHeight: CGFloat
    var onAccept: (() -> Void)? = nil
    var onDecline: (() -> Void)? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 6) {
                    Image(systemName: "sparkles")
                        .font(.system(size: 11, weight: .semibold))
                    Text(L10n.text("ai_consent.badge"))
                        .font(.caption.weight(.semibold))
                }
                .foregroundColor(.accentPrimaryText)
                .padding(.horizontal, 10)
                .padding(.vertical, 4)
                .background(Color.brandBlueSoft, in: Capsule())

                Text(prompt.trigger.title)
                    .font(.displaySmall)
                    .foregroundColor(.textMain)

                Text(prompt.trigger.summary)
                    .font(.bodyMedium)
                    .foregroundColor(.textSub)
                    .fixedSize(horizontal: false, vertical: true)
            }

            VStack(alignment: .leading, spacing: 14) {
                AIConsentPointRow(
                    systemImage: "mic.fill",
                    iconBackground: .brandBlueSoft,
                    iconForeground: .brandBlueText,
                    title: L10n.text("ai_consent.point.on_demand.title"),
                    detail: L10n.text("ai_consent.point.on_demand.body")
                )

                AIConsentPointRow(
                    systemImage: "lock.fill",
                    iconBackground: .brandTealSoft,
                    iconForeground: .brandTealText,
                    title: L10n.text("ai_consent.point.processors.title"),
                    detail: L10n.text("ai_consent.point.processors.body")
                )

                AIConsentPointRow(
                    systemImage: "checkmark.shield.fill",
                    iconBackground: .brandHoneySoft,
                    iconForeground: .brandHoneyText,
                    title: L10n.text("ai_consent.point.no_training.title"),
                    detail: L10n.text("ai_consent.point.no_training.body")
                )
            }

            HStack(spacing: 12) {
                Button(action: {
                    if let onDecline {
                        onDecline()
                    } else {
                        consentManager.declineAIDataConsent(promptID: prompt.id)
                    }
                }) {
                    Text(L10n.text("ai_consent.not_now"))
                        .font(.bodySmall)
                        .foregroundColor(.textMain)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 13)
                        .background(Color.bgSecondary)
                        .overlay(
                            RoundedRectangle(cornerRadius: 16)
                                .stroke(Color.black.opacity(0.05), lineWidth: 1)
                        )
                        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                }
                .buttonStyle(.plain)

                Button(action: {
                    if let onAccept {
                        onAccept()
                    } else {
                        consentManager.acceptAIDataConsent(promptID: prompt.id)
                    }
                }) {
                    Text(L10n.text("ai_consent.agree_and_continue"))
                        .font(.bodySmall)
                        .foregroundColor(.white)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 13)
                        .background(
                            LinearGradient(
                                colors: [Color.accentPrimary, Color.accentPrimary.opacity(0.88)],
                                startPoint: .leading,
                                endPoint: .trailing
                            )
                        )
                        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                        .shadow(color: Color.accentPrimary.opacity(0.18), radius: 10, x: 0, y: 4)
                }
                .buttonStyle(.plain)
            }

            Button(action: openPrivacyPolicy) {
                Text(L10n.text("ai_consent.view_privacy_policy"))
                    .font(.chillCaption)
                    .foregroundColor(.accentPrimaryText)
                    .underline()
            }
            .buttonStyle(.plain)
            .frame(maxWidth: .infinity, alignment: .center)
        }
        .padding(22)
        .background(
            GeometryReader { geometry in
                Color.clear
                    .preference(key: AIConsentSheetHeightPreferenceKey.self, value: geometry.size.height)
            }
        )
        .background(
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .fill(Color.white.opacity(0.9))
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
                .shadow(color: Color.shadowColor.opacity(0.9), radius: 20, x: 0, y: 10)
        )
        .padding(.horizontal, 16)
        .presentationBackground(.clear)
        .presentationDragIndicator(.visible)
        .onPreferenceChange(AIConsentSheetHeightPreferenceKey.self) { height in
            let adjustedHeight = height + 36
            if abs(measuredHeight - adjustedHeight) > 1 {
                measuredHeight = adjustedHeight
            }
        }
    }

    private func openPrivacyPolicy() {
        guard let url = URL(string: "https://www.chillnoteai.com/privacy") else { return }
        UIApplication.shared.open(url)
    }
}

private struct AIConsentPointRow: View {
    let systemImage: String
    let iconBackground: Color
    let iconForeground: Color
    let title: String
    let detail: String

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            ZStack {
                RoundedRectangle(cornerRadius: 11, style: .continuous)
                    .fill(iconBackground)
                    .frame(width: 34, height: 34)
                Image(systemName: systemImage)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundColor(iconForeground)
            }
            .padding(.top, 2)
            .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.subheadline.weight(.semibold))
                    .foregroundColor(.textMain)
                    .fixedSize(horizontal: false, vertical: true)
                Text(detail)
                    .font(.caption)
                    .foregroundColor(.textSub)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

private struct AIConsentSheetHeightPreferenceKey: PreferenceKey {
    static var defaultValue: CGFloat = 360

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = nextValue()
    }
}
