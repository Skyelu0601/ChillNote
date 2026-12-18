import SwiftUI

struct HomeHeaderView: View {
    let isSelectionMode: Bool
    let isTrashSelected: Bool
    let isSearchVisible: Bool
    let isRecording: Bool
    let headerTitle: String
    let selectedNotesCount: Int
    let visibleNotesCount: Int
    var hasUnreadNotifications: Bool = false
    var showsSearchButton: Bool = true
    var showsBackToLibrary: Bool = false
    var accountInitials: String? = nil
    var isProMember: Bool = true
    var creditBalance: Int = 0
    var onOpenSubscription: () -> Void = {}
    var onOpenAccount: () -> Void = {}
    var onBackToLibrary: () -> Void = {}

    let onToggleSearch: () -> Void
    let onExitSelectionMode: () -> Void
    let onSelectAll: () -> Void
    let onDeselectAll: () -> Void
    let onShowDeleteConfirmation: () -> Void
    let onShowEmptyTrashConfirmation: () -> Void

    var body: some View {
        Group {
            if isSelectionMode {
                HStack {
                    Button(L10n.text("common.cancel")) {
                        onExitSelectionMode()
                    }
                    .font(.bodyMedium)
                    .foregroundColor(.textSub)

                    Spacer()

                    HStack(spacing: 20) {
                        if selectedNotesCount < visibleNotesCount {
                            Button(L10n.text("home.header.select_all")) {
                                onSelectAll()
                            }
                            .font(.bodyMedium)
                            .foregroundColor(.cobaltGlass)
                        } else {
                            Button(L10n.text("home.header.deselect_all")) {
                                onDeselectAll()
                            }
                            .font(.bodyMedium)
                            .foregroundColor(.cobaltGlass)
                        }

                        Button(action: onShowDeleteConfirmation) {
                            Image(systemName: "trash")
                                .font(.system(size: 18, weight: .medium))
                                .foregroundColor(.red.opacity(0.85))
                        }
                        .disabled(selectedNotesCount == 0)
                        .opacity(selectedNotesCount == 0 ? 0.3 : 1.0)
                    }
                }
                .padding(.vertical, 8)
            } else {
                HStack(spacing: 12) {
                    if showsBackToLibrary || isTrashSelected {
                        LiquidGlassCircleButton(
                            systemImage: "chevron.left",
                            size: 38,
                            iconSize: 16,
                            iconWeight: .semibold,
                            accessibilityLabel: L10n.text("common.back"),
                            action: onBackToLibrary
                        )
                    }

                    titleView
                        .lineLimit(1)
                        .minimumScaleFactor(0.75)

                    Spacer(minLength: 8)

                    trailingTools
                }
                .frame(minHeight: 42)
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 12)
        .padding(.bottom, 6)
    }

    @ViewBuilder
    private var titleView: some View {
        if headerTitle == "ChillScript" {
            HStack(alignment: .lastTextBaseline, spacing: 3) {
                Text(verbatim: "ChillScript")
                    .font(.system(size: 25, weight: .bold, design: .default))
                    .tracking(-0.6)
                    .foregroundColor(.textMain)

                Circle()
                    .fill(Color.cobaltGlass)
                    .frame(width: 6, height: 6)
                    .offset(y: -2)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(verbatim: "ChillScript"))
        } else {
            Text(headerTitle)
                .font(.system(size: 24, weight: .bold, design: .default))
                .tracking(-0.5)
                .foregroundColor(.textMain)
        }
    }

    @ViewBuilder
    private var trailingTools: some View {
        Group {
            if isTrashSelected {
                LiquidGlassCircleButton(
                    systemImage: "trash.slash",
                    size: 38,
                    iconSize: 16,
                    iconWeight: .semibold,
                    foreground: .red.opacity(0.85),
                    accessibilityLabel: L10n.text("home.header.accessibility.empty_recycle_bin"),
                    action: onShowEmptyTrashConfirmation
                )
            } else {
                HStack(spacing: 10) {
                    if !isProMember {
                        freeCreditsButton
                            .disabled(isRecording)
                    }

                    #if compiler(>=6.2)
                    if #available(iOS 26.0, *) {
                        GlassEffectContainer(spacing: 8) {
                            libraryOrbButtons
                        }
                    } else {
                        libraryOrbButtons
                    }
                    #else
                    libraryOrbButtons
                    #endif
                }
            }
        }
        .opacity(isRecording ? 0.3 : 1.0)
    }

    private var libraryOrbButtons: some View {
        HStack(spacing: 8) {
            if showsSearchButton {
                LiquidGlassCircleButton(
                    systemImage: "magnifyingglass",
                    size: 38,
                    iconSize: 16,
                    iconWeight: .semibold,
                    foreground: isSearchVisible ? .cobaltGlass : .textMain,
                    accessibilityLabel: L10n.text("home.header.accessibility.search"),
                    action: onToggleSearch
                )
                .disabled(isRecording)
            }

            accountAvatarButton
                .disabled(isRecording)
        }
    }

    private var creditAccentColor: Color {
        if creditBalance == 0 { return .red }
        if creditBalance <= 10 { return .orange }
        return .textSub
    }

    private var freeCreditsButton: some View {
        Button {
            AppInteractionFeedback.selectionChanged()
            onOpenSubscription()
        } label: {
            HStack(spacing: 3) {
                Image(systemName: creditBalance == 0 ? "lock.fill" : "bolt.fill")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundColor(creditBalance > 10 ? .textTertiary : creditAccentColor)

                Text(verbatim: "\(creditBalance)")
                    .font(.system(size: 13.5, weight: .semibold).monospacedDigit())
                    .foregroundColor(creditAccentColor)
                    .lineLimit(1)
            }
            .padding(.horizontal, 4)
            .frame(height: 36)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(L10n.text("home.header.accessibility.credits_pill", Int64(creditBalance)))
    }

    private var accountAvatarButton: some View {
        LiquidGlassOrbButton(
            size: 38,
            prominentTint: .textMain,
            accessibilityLabel: L10n.text("home.header.accessibility.account"),
            action: {
                AppInteractionFeedback.selectionChanged()
                onOpenAccount()
            }
        ) {
            if let initials = accountInitials, !initials.isEmpty {
                Text(verbatim: initials)
                    .font(.system(size: 13.5, weight: .semibold))
                    .tracking(-0.2)
                    .foregroundColor(.white)
                    .lineLimit(1)
                    .minimumScaleFactor(0.75)
            } else {
                Image(systemName: "person.fill")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundColor(.white)
            }
        }
        .overlay(alignment: .topTrailing) {
            if hasUnreadNotifications {
                Circle()
                    .fill(Color.cobaltGlass)
                    .frame(width: 9, height: 9)
                    .overlay(
                        Circle()
                            .strokeBorder(Color.bgPrimary, lineWidth: 1.5)
                    )
                    .offset(x: -1, y: 1)
                    .allowsHitTesting(false)
            }
        }
    }
}
