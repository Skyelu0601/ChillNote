import SwiftUI

// MARK: - Brand Blue Glass Accent

extension Color {
    /// Unified with ChillScript's design system `brandBlue` (#2F86FF) / `brandBlueText` (#176BCB).
    static let cobaltGlass = Color.brandBlue
    static let cobaltGlassDeep = Color.brandBlueText
}

// MARK: - iOS 26 Liquid Glass Modifiers (with iOS 17-18 Material Fallback)

private struct LiquidGlassSurfaceModifier<S: InsettableShape>: ViewModifier {
    let shape: S
    let interactive: Bool
    let subtle: Bool

    func body(content: Content) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            content
                .glassEffect(
                    interactive ? .regular.interactive() : .regular,
                    in: shape
                )
        } else {
            fallback(content)
        }
        #else
        fallback(content)
        #endif
    }

    private func fallback(_ content: Content) -> some View {
        content
            .background {
                ZStack {
                    shape.fill(subtle ? .thinMaterial : .ultraThinMaterial)
                    shape.fill(
                        LinearGradient(
                            colors: [
                                Color.white.opacity(subtle ? 0.56 : 0.72),
                                Color.white.opacity(subtle ? 0.34 : 0.44),
                                Color.white.opacity(subtle ? 0.46 : 0.58)
                            ],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )
                }
            }
            .overlay {
                shape
                    .strokeBorder(
                        LinearGradient(
                            colors: [
                                Color.white.opacity(0.95),
                                Color.white.opacity(0.55),
                                Color.black.opacity(0.06)
                            ],
                            startPoint: .top,
                            endPoint: .bottom
                        ),
                        lineWidth: 1
                    )
            }
            .shadow(
                color: Color.black.opacity(subtle ? 0.05 : 0.09),
                radius: subtle ? 10 : 18,
                x: 0,
                y: subtle ? 4 : 8
            )
    }
}

private struct LiquidGlassTintedOrbModifier<S: InsettableShape>: ViewModifier {
    let shape: S
    let tint: Color
    let interactive: Bool

    func body(content: Content) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            content
                .glassEffect(
                    interactive ? .regular.tint(tint).interactive() : .regular.tint(tint),
                    in: shape
                )
        } else {
            fallback(content)
        }
        #else
        fallback(content)
        #endif
    }

    private func fallback(_ content: Content) -> some View {
        content
            .background {
                shape.fill(
                    LinearGradient(
                        colors: [
                            tint.opacity(0.90),
                            Color.cobaltGlassDeep.opacity(0.96)
                        ],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                )
            }
            .overlay {
                shape
                    .strokeBorder(
                        LinearGradient(
                            colors: [
                                Color.white.opacity(0.48),
                                Color.white.opacity(0.16),
                                Color.black.opacity(0.10)
                            ],
                            startPoint: .top,
                            endPoint: .bottom
                        ),
                        lineWidth: 1
                    )
            }
            .shadow(color: tint.opacity(0.28), radius: 14, x: 0, y: 6)
            .shadow(color: Color.black.opacity(0.08), radius: 3, x: 0, y: 1.5)
    }
}

extension View {
    func liquidGlassSurface<S: InsettableShape>(
        in shape: S = Capsule(),
        interactive: Bool = true,
        subtle: Bool = false
    ) -> some View {
        modifier(LiquidGlassSurfaceModifier(shape: shape, interactive: interactive, subtle: subtle))
    }

    func liquidGlassTinted<S: InsettableShape>(
        _ tint: Color = .cobaltGlass,
        in shape: S = Circle(),
        interactive: Bool = true
    ) -> some View {
        modifier(LiquidGlassTintedOrbModifier(shape: shape, tint: tint, interactive: interactive))
    }

    /// Standard calm editorial card on bgPrimary (hairline border + whisper elevation).
    func editorialCardSurface(cornerRadius: CGFloat = 20) -> some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        return self
            .background(Color.white.opacity(0.92), in: shape)
            .overlay(
                shape.strokeBorder(Color.black.opacity(0.055), lineWidth: 0.75)
            )
            .shadow(color: Color.black.opacity(0.028), radius: 4, x: 0, y: 1.5)
    }
}

// MARK: - Reusable Glass Chrome Controls

struct LiquidGlassOrbButton<Label: View>: View {
    var size: CGFloat = 38
    var prominentTint: Color? = nil
    var accessibilityLabel: String
    let action: () -> Void
    @ViewBuilder let label: () -> Label

    var body: some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            // Native .buttonStyle(.glass) / .glassProminent share identical circular padding
            // so matching innerSize guarantees pixel-identical diameters across sibling orbs.
            let innerSize = max(24, size - 12)
            if let prominentTint {
                Button(action: action) {
                    label()
                        .frame(width: innerSize, height: innerSize)
                        .contentShape(Circle())
                }
                .buttonStyle(.glassProminent)
                .buttonBorderShape(.circle)
                .tint(prominentTint)
                .accessibilityLabel(accessibilityLabel)
            } else {
                Button(action: action) {
                    label()
                        .frame(width: innerSize, height: innerSize)
                        .contentShape(Circle())
                }
                .buttonStyle(.glass)
                .buttonBorderShape(.circle)
                .accessibilityLabel(accessibilityLabel)
            }
        } else {
            fallbackButton
        }
        #else
        fallbackButton
        #endif
    }

    private var fallbackButton: some View {
        Button(action: action) {
            label()
                .frame(width: size, height: size)
                .contentShape(Circle())
                .background {
                    if let prominentTint {
                        Circle()
                            .fill(prominentTint)
                            .overlay(
                                Circle()
                                    .strokeBorder(Color.white.opacity(0.85), lineWidth: 1.25)
                            )
                            .shadow(color: Color.black.opacity(0.14), radius: 6, x: 0, y: 2)
                    }
                }
                .modifier(ConditionalGlassFallbackModifier(enabled: prominentTint == nil))
        }
        .buttonStyle(.bouncy)
        .accessibilityLabel(accessibilityLabel)
    }
}

private struct ConditionalGlassFallbackModifier: ViewModifier {
    let enabled: Bool

    func body(content: Content) -> some View {
        if enabled {
            content.liquidGlassSurface(in: Circle(), interactive: true)
        } else {
            content
        }
    }
}

struct LiquidGlassCircleButton: View {
    let systemImage: String
    var size: CGFloat = 38
    var iconSize: CGFloat = 17
    var iconWeight: Font.Weight = .medium
    var foreground: Color = .textMain
    var accessibilityLabel: String
    let action: () -> Void

    var body: some View {
        LiquidGlassOrbButton(
            size: size,
            accessibilityLabel: accessibilityLabel,
            action: action
        ) {
            Image(systemName: systemImage)
                .font(.system(size: iconSize, weight: iconWeight))
                .foregroundColor(foreground)
        }
    }
}

struct LiquidGlassEdgeScrim: View {
    enum EdgePosition {
        case top
        case bottom
    }

    let edge: EdgePosition
    var height: CGFloat = 104

    var body: some View {
        LinearGradient(
            colors: edge == .top
                ? [Color.bgPrimary.opacity(0.95), Color.bgPrimary.opacity(0.75), Color.bgPrimary.opacity(0)]
                : [Color.bgPrimary.opacity(0), Color.bgPrimary.opacity(0.72), Color.bgPrimary.opacity(0.96)],
            startPoint: .top,
            endPoint: .bottom
        )
        .frame(height: height)
        .allowsHitTesting(false)
    }
}
