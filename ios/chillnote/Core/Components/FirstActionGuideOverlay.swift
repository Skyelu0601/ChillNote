import SwiftUI
import UIKit

enum FirstActionGuideTarget: Hashable {
    case importedNote(UUID)
    case teleprompter
}

struct FirstActionGuideSpotlightConfiguration {
    let target: FirstActionGuideTarget
    let message: String
    let step: Int
    let totalSteps: Int
    let showsBubble: Bool
    let cornerRadius: CGFloat
    let ringExpansion: CGFloat

    init(
        target: FirstActionGuideTarget,
        message: String,
        step: Int,
        totalSteps: Int = FirstActionGuideService.totalSteps,
        showsBubble: Bool = true,
        cornerRadius: CGFloat = 20,
        ringExpansion: CGFloat = 2
    ) {
        self.target = target
        self.message = message
        self.step = step
        self.totalSteps = totalSteps
        self.showsBubble = showsBubble
        self.cornerRadius = cornerRadius
        self.ringExpansion = ringExpansion
    }
}

private struct FirstActionGuideTargetPreferenceKey: PreferenceKey {
    static var defaultValue: [FirstActionGuideTarget: Anchor<CGRect>] = [:]

    static func reduce(
        value: inout [FirstActionGuideTarget: Anchor<CGRect>],
        nextValue: () -> [FirstActionGuideTarget: Anchor<CGRect>]
    ) {
        value.merge(nextValue(), uniquingKeysWith: { _, latest in latest })
    }
}

extension View {
    func firstActionGuideTarget(_ target: FirstActionGuideTarget?) -> some View {
        anchorPreference(key: FirstActionGuideTargetPreferenceKey.self, value: .bounds) { anchor in
            guard let target else { return [:] }
            return [target: anchor]
        }
    }

    func firstActionGuideSpotlight(
        configuration: FirstActionGuideSpotlightConfiguration?,
        onSkip: @escaping () -> Void
    ) -> some View {
        overlayPreferenceValue(FirstActionGuideTargetPreferenceKey.self) { anchors in
            GeometryReader { proxy in
                if let configuration,
                   let anchor = anchors[configuration.target] {
                    FirstActionGuideFocusOverlay(
                        targetRect: proxy[anchor],
                        configuration: configuration,
                        containerSize: proxy.size,
                        onSkip: onSkip
                    )
                }
            }
        }
    }
}

// MARK: - Shared Step Progress Header

private struct FirstActionGuideProgressHeader: View {
    let step: Int
    let totalSteps: Int
    let dismissTitle: String
    let onDismiss: () -> Void

    var body: some View {
        HStack(spacing: 8) {
            HStack(spacing: 7) {
                Text("\(step) / \(totalSteps)")
                    .font(.system(size: 11.5, weight: .semibold).monospacedDigit())
                    .foregroundStyle(Color.brandBlueText)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(Color.brandBlue.opacity(0.12), in: Capsule())

                HStack(spacing: 4) {
                    ForEach(1...max(totalSteps, 1), id: \.self) { index in
                        Capsule(style: .continuous)
                            .fill(index <= step ? Color.brandBlue : Color.textMain.opacity(0.12))
                            .frame(width: index == step ? 16 : 6, height: 4)
                    }
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(
                L10n.text("onboarding.first_action.step_progress", Int64(step), Int64(totalSteps))
            )

            Spacer(minLength: 8)

            Button(action: onDismiss) {
                Text(dismissTitle)
                    .font(.system(size: 12.5, weight: .medium))
                    .foregroundStyle(Color.textTertiary)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 4)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(dismissTitle)
        }
    }
}

// MARK: - Step 1 / 4: Floating Liquid Glass Share + Quick Paste Card

struct FirstActionSharePromptView: View {
    let onPasteLink: () -> Void
    let onSkip: () -> Void

    init(
        onPasteLink: @escaping () -> Void = {},
        onSkip: @escaping () -> Void
    ) {
        self.onPasteLink = onPasteLink
        self.onSkip = onSkip
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            FirstActionGuideProgressHeader(
                step: 1,
                totalSteps: FirstActionGuideService.totalSteps,
                dismissTitle: L10n.text("common.skip"),
                onDismiss: onSkip
            )

            VStack(alignment: .leading, spacing: 5) {
                Text(L10n.text("onboarding.first_action.share.title"))
                    .font(.system(size: 18, weight: .bold))
                    .tracking(-0.3)
                    .foregroundStyle(Color.textMain)

                Text(L10n.text("onboarding.first_action.share.subtitle"))
                    .font(.system(size: 13.5, weight: .regular))
                    .foregroundStyle(Color.textSub)
                    .lineSpacing(2)
                    .fixedSize(horizontal: false, vertical: true)
            }

            shareDiagram

            Button(action: onPasteLink) {
                HStack(spacing: 7) {
                    Image(systemName: "link")
                        .font(.system(size: 13.5, weight: .semibold))
                    Text(L10n.text("onboarding.first_action.share.paste_link"))
                        .font(.system(size: 14.5, weight: .semibold))
                }
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity)
                .frame(height: 46)
                .background(Color.brandBlue, in: Capsule())
                .shadow(color: Color.black.opacity(0.06), radius: 6, x: 0, y: 2)
            }
            .buttonStyle(.bouncy)
            .accessibilityIdentifier("first-action-paste-link")
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 16)
        .liquidGlassSurface(
            in: RoundedRectangle(cornerRadius: 26, style: .continuous),
            interactive: false
        )
        .accessibilityElement(children: .contain)
    }

    private var shareDiagram: some View {
        HStack(spacing: 10) {
            diagramTile(
                title: L10n.text("onboarding.first_action.share.step_tap_share")
            ) {
                Image(systemName: "square.and.arrow.up")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(Color.textMain)
                    .frame(width: 34, height: 34)
                    .background(Color.bgPrimary, in: Circle())
            }

            Image(systemName: "arrow.right")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(Color.textTertiary)
                .accessibilityHidden(true)

            diagramTile(
                title: "ChillScript"
            ) {
                Text(verbatim: "CS")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 34, height: 34)
                    .background(Color.brandBlue, in: Circle())
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(L10n.text("onboarding.first_action.share.message"))
    }

    private func diagramTile<Badge: View>(
        title: String,
        @ViewBuilder badge: () -> Badge
    ) -> some View {
        VStack(spacing: 6) {
            badge()

            Text(title)
                .font(.system(size: 12.5, weight: .semibold))
                .foregroundStyle(Color.textMain)
                .lineLimit(1)
                .minimumScaleFactor(0.85)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 10)
        .padding(.horizontal, 8)
        .background(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .fill(Color.white.opacity(0.76))
        )
        .overlay {
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(Color.white.opacity(0.95), lineWidth: 1)
        }
    }
}

// MARK: - Steps 3 & 4: Floating Liquid Glass Bottom Guide Dock

struct FirstActionGuideDockView: View {
    let step: Int
    let totalSteps: Int
    let message: String
    let actionTitle: String?
    let dismissTitle: String
    let onAction: (() -> Void)?
    let onDismiss: () -> Void

    init(
        step: Int,
        totalSteps: Int = FirstActionGuideService.totalSteps,
        message: String,
        actionTitle: String? = nil,
        dismissTitle: String = L10n.text("common.skip"),
        onAction: (() -> Void)? = nil,
        onDismiss: @escaping () -> Void
    ) {
        self.step = step
        self.totalSteps = totalSteps
        self.message = message
        self.actionTitle = actionTitle
        self.dismissTitle = dismissTitle
        self.onAction = onAction
        self.onDismiss = onDismiss
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            FirstActionGuideProgressHeader(
                step: step,
                totalSteps: totalSteps,
                dismissTitle: dismissTitle,
                onDismiss: onDismiss
            )

            if let actionTitle, let onAction {
                HStack(alignment: .center, spacing: 12) {
                    Text(message)
                        .font(.system(size: 13.5, weight: .semibold))
                        .foregroundStyle(Color.textMain)
                        .lineSpacing(2)
                        .fixedSize(horizontal: false, vertical: true)

                    Spacer(minLength: 4)

                    Button(action: onAction) {
                        HStack(spacing: 5) {
                            Text(actionTitle)
                                .font(.system(size: 13, weight: .semibold))
                            Image(systemName: "arrow.right")
                                .font(.system(size: 11, weight: .bold))
                        }
                        .foregroundStyle(.white)
                        .padding(.horizontal, 14)
                        .frame(height: 36)
                        .background(Color.brandBlue, in: Capsule())
                        .shadow(color: Color.black.opacity(0.06), radius: 5, x: 0, y: 2)
                    }
                    .buttonStyle(.bouncy)
                    .accessibilityIdentifier("note-guide-primary-action")
                }
            } else {
                Text(message)
                    .font(.system(size: 13.5, weight: .semibold))
                    .foregroundStyle(Color.textMain)
                    .lineSpacing(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
        .liquidGlassSurface(
            in: RoundedRectangle(cornerRadius: 24, style: .continuous),
            interactive: false
        )
        .accessibilityElement(children: .contain)
        .onAppear {
            UIAccessibility.post(notification: .announcement, argument: message)
        }
    }
}

// MARK: - Subtle Brand Blue Focus Ring & Liquid Glass Pointer Bubble (Zero Black Mask)

private struct FirstActionGuideFocusOverlay: View {
    let targetRect: CGRect
    let configuration: FirstActionGuideSpotlightConfiguration
    let containerSize: CGSize
    let onSkip: () -> Void

    private var ringRect: CGRect {
        targetRect.insetBy(dx: -configuration.ringExpansion, dy: -configuration.ringExpansion)
    }

    private var bubbleWidth: CGFloat {
        min(324, max(220, containerSize.width - 32))
    }

    private var bubbleEstimatedHeight: CGFloat {
        92
    }

    private var placesBubbleBelow: Bool {
        let bottomClearance: CGFloat = 112
        return ringRect.maxY + 14 + bubbleEstimatedHeight <= containerSize.height - bottomClearance
    }

    private var bubbleOriginX: CGFloat {
        let desired = ringRect.midX - bubbleWidth / 2
        return min(max(16, desired), max(16, containerSize.width - bubbleWidth - 16))
    }

    private var bubbleOriginY: CGFloat {
        if placesBubbleBelow {
            return ringRect.maxY + 10
        } else {
            return max(64, ringRect.minY - 10 - bubbleEstimatedHeight)
        }
    }

    private var pointerLeadingOffset: CGFloat {
        let targetAnchorX = min(max(ringRect.minX + 34, bubbleOriginX + 26), bubbleOriginX + bubbleWidth - 36)
        return targetAnchorX - bubbleOriginX
    }

    var body: some View {
        ZStack(alignment: .topLeading) {
            // Subtle editorial focus ring — no black screen mask, no neon pulsing border.
            RoundedRectangle(cornerRadius: configuration.cornerRadius, style: .continuous)
                .stroke(Color.brandBlue, lineWidth: 1.75)
                .frame(width: ringRect.width, height: ringRect.height)
                .shadow(color: Color.brandBlue.opacity(0.18), radius: 14, x: 0, y: 6)
                .offset(x: ringRect.minX, y: ringRect.minY)
                .allowsHitTesting(false)

            if configuration.showsBubble {
                pointerBubble
                    .frame(width: bubbleWidth, alignment: .leading)
                    .offset(x: bubbleOriginX, y: bubbleOriginY)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .onAppear {
            guard configuration.showsBubble else { return }
            UIAccessibility.post(notification: .announcement, argument: configuration.message)
        }
    }

    private var pointerBubble: some View {
        VStack(alignment: .leading, spacing: 0) {
            if placesBubbleBelow {
                caret(pointingUp: true)
                    .padding(.leading, pointerLeadingOffset)
            }

            VStack(alignment: .leading, spacing: 8) {
                FirstActionGuideProgressHeader(
                    step: configuration.step,
                    totalSteps: configuration.totalSteps,
                    dismissTitle: L10n.text("common.skip"),
                    onDismiss: onSkip
                )

                Text(configuration.message)
                    .font(.system(size: 13.5, weight: .semibold))
                    .foregroundStyle(Color.textMain)
                    .lineSpacing(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 13)
            .frame(maxWidth: .infinity, alignment: .leading)
            .liquidGlassSurface(
                in: RoundedRectangle(cornerRadius: 22, style: .continuous),
                interactive: false
            )

            if !placesBubbleBelow {
                caret(pointingUp: false)
                    .padding(.leading, pointerLeadingOffset)
            }
        }
        .accessibilityElement(children: .contain)
    }

    private func caret(pointingUp: Bool) -> some View {
        PointerTriangle(pointingUp: pointingUp)
            .fill(Color.white.opacity(0.88))
            .frame(width: 14, height: 7)
            .shadow(color: Color.black.opacity(0.06), radius: 2, x: 0, y: pointingUp ? -1 : 1)
    }
}

private struct PointerTriangle: Shape {
    let pointingUp: Bool

    func path(in rect: CGRect) -> Path {
        var path = Path()
        if pointingUp {
            path.move(to: CGPoint(x: rect.midX, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
            path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY))
        } else {
            path.move(to: CGPoint(x: rect.minX, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.midX, y: rect.maxY))
        }
        path.closeSubpath()
        return path
    }
}

#if DEBUG
struct FirstActionGuideSpotlightDesignPreview: View {
    var body: some View {
        VStack(spacing: 0) {
            Spacer()

            FirstActionGuideDockView(
                step: 3,
                message: L10n.text("onboarding.first_action.create.prompt"),
                actionTitle: L10n.text("note_detail.workspace.tab.create"),
                dismissTitle: L10n.text("common.skip"),
                onAction: {},
                onDismiss: {}
            )
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.bgPrimary.ignoresSafeArea())
    }
}
#endif
