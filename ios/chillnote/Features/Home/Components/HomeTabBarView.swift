import SwiftUI
import UIKit

enum HomePrimaryTab: String, CaseIterable, Hashable, Identifiable {
    case library
    case following
    case chillo

    var id: String { rawValue }

    var title: String {
        switch self {
        case .library:
            return L10n.text("home.tab.library")
        case .following:
            return L10n.text("home.tab.following")
        case .chillo:
            return L10n.text("chillo.title")
        }
    }

    var systemImage: String {
        switch self {
        case .library:
            return "doc.text"
        case .following:
            return "dot.radiowaves.left.and.right"
        case .chillo:
            return "bubble.left"
        }
    }

    var selectedSystemImage: String {
        switch self {
        case .library:
            return "doc.text.fill"
        case .following:
            return "dot.radiowaves.left.and.right"
        case .chillo:
            return "bubble.left.fill"
        }
    }
}

struct HomeBottomTabBar: View {
    let selectedTab: HomePrimaryTab
    let onSelectTab: (HomePrimaryTab) -> Void
    let onTapQuickCapture: () -> Void

    @Namespace private var activeTabNamespace

    var body: some View {
        HStack(spacing: 10) {
            HStack(spacing: 4) {
                ForEach(HomePrimaryTab.allCases) { tab in
                    tabButton(tab)
                }
            }
            .padding(6)
            .frame(height: 60)
            .liquidGlassSurface(in: Capsule(), interactive: true)

            Button {
                AppInteractionFeedback.selectionChanged()
                onTapQuickCapture()
            } label: {
                Image(systemName: "plus")
                    .font(.system(size: 21, weight: .semibold))
                    .foregroundColor(.white)
                    .frame(width: 58, height: 58)
                    .contentShape(Circle())
                    .liquidGlassTinted(.cobaltGlass, in: Circle(), interactive: true)
            }
            .buttonStyle(.bouncy)
            .accessibilityLabel(L10n.text("home.tab.quick_capture"))
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 6)
    }

    private func tabButton(_ tab: HomePrimaryTab) -> some View {
        let isSelected = selectedTab == tab
        return Button {
            AppInteractionFeedback.selectionChanged()
            withAnimation(.spring(response: 0.32, dampingFraction: 0.82)) {
                onSelectTab(tab)
            }
        } label: {
            VStack(spacing: 3) {
                Image(systemName: isSelected ? tab.selectedSystemImage : tab.systemImage)
                    .font(.system(size: 18, weight: isSelected ? .semibold : .regular))
                Text(tab.title)
                    .font(.system(size: 11, weight: isSelected ? .semibold : .medium))
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .foregroundColor(isSelected ? .cobaltGlass : .textSub)
            .frame(maxWidth: .infinity)
            .frame(maxHeight: .infinity)
            .background {
                if isSelected {
                    Capsule(style: .continuous)
                        .fill(Color.cobaltGlass.opacity(0.11))
                        .overlay(
                            Capsule(style: .continuous)
                                .strokeBorder(Color.white.opacity(0.65), lineWidth: 0.75)
                        )
                        .matchedGeometryEffect(id: "active-tab-lens", in: activeTabNamespace)
                }
            }
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

struct QuickCaptureSheetView: View {
    @Environment(\.dismiss) private var dismiss
    @ObservedObject private var storeService = StoreService.shared
    var isProMember: Bool = true
    var creditBalance: Int = 0
    var onOpenUpgrade: () -> Void = {}
    let onPasteLink: (URL) -> Void
    let onStartVoice: () -> Void
    let onCreateBlankNote: () -> Void

    @State private var manualLinkText = ""
    @State private var showManualLinkField = false
    @State private var linkErrorText: String?

    private var creditStatusColor: Color {
        if creditBalance == 0 { return .red }
        if creditBalance <= 10 { return .orange }
        return .brandBlue
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 8) {
                Text(L10n.text("quick_capture.sheet.title"))
                    .font(.headline)
                    .foregroundColor(.textMain)

                if !isProMember && storeService.hasFetchedCreditBalanceFromBackend {
                    Button {
                        AppInteractionFeedback.selectionChanged()
                        dismiss()
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.22) {
                            onOpenUpgrade()
                        }
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: creditBalance == 0 ? "lock.fill" : "bolt.fill")
                                .font(.system(size: 10.5, weight: .semibold))
                            Text(
                                creditBalance == 0
                                    ? L10n.text("sidebar.credits.locked")
                                    : L10n.text("sidebar.credits.remaining", Int64(creditBalance))
                            )
                            .font(.system(size: 12, weight: .medium).monospacedDigit())
                        }
                        .foregroundColor(creditBalance > 10 ? .textSub : creditStatusColor)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(L10n.text("home.header.accessibility.credits_pill", Int64(creditBalance)))
                }

                Spacer()
                Button(L10n.text("common.close")) {
                    dismiss()
                }
                .font(.subheadline)
                .foregroundColor(.textSub)
            }
            .padding(.top, 4)

            // 1. Paste Link (Primary Highlight)
            Button {
                handlePasteLinkTap()
            } label: {
                HStack(spacing: 14) {
                    ZStack {
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .fill(Color.brandBlue)
                            .frame(width: 42, height: 42)
                        Image(systemName: "link")
                            .font(.system(size: 18, weight: .semibold))
                            .foregroundColor(.white)
                    }

                    VStack(alignment: .leading, spacing: 3) {
                        Text(L10n.text("quick_capture.sheet.paste_link.title"))
                            .font(.bodyMedium.weight(.semibold))
                            .foregroundColor(.brandBlueText)
                        Text(L10n.text("quick_capture.sheet.paste_link.subtitle"))
                            .font(.chillCaption)
                            .foregroundColor(.textSub)
                            .lineLimit(2)
                    }

                    Spacer(minLength: 4)

                    Image(systemName: "chevron.right")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundColor(.brandBlue.opacity(0.65))
                }
                .padding(14)
                .background(Color.brandBlue.opacity(0.08), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .strokeBorder(Color.brandBlue.opacity(0.18), lineWidth: 1)
                )
            }
            .buttonStyle(.plain)

            if showManualLinkField {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 8) {
                        TextField(L10n.text("quick_capture.sheet.paste_link.input_placeholder"), text: $manualLinkText)
                            .keyboardType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.go)
                            .onSubmit { submitManualLink() }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 10)
                            .background(Color.bgPrimary, in: RoundedRectangle(cornerRadius: 12, style: .continuous))

                        Button(L10n.text("quick_capture.sheet.paste_link.import_button")) {
                            submitManualLink()
                        }
                        .font(.subheadline.weight(.semibold))
                        .foregroundColor(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(Color.brandBlue, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }

                    if let linkErrorText {
                        Text(linkErrorText)
                            .font(.chillCaption)
                            .foregroundColor(.red)
                    }
                }
                .transition(.opacity.combined(with: .move(edge: .top)))
            }

            // 2. Voice Note
            Button {
                dismiss()
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                    onStartVoice()
                }
            } label: {
                HStack(spacing: 14) {
                    ZStack {
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .fill(Color.bgSecondary)
                            .frame(width: 42, height: 42)
                            .overlay(
                                RoundedRectangle(cornerRadius: 12, style: .continuous)
                                    .strokeBorder(Color.borderSubtle, lineWidth: 1)
                            )
                        Image(systemName: "mic.fill")
                            .font(.system(size: 17, weight: .semibold))
                            .foregroundColor(.textMain)
                    }

                    VStack(alignment: .leading, spacing: 2) {
                        Text(L10n.text("quick_capture.sheet.voice.title"))
                            .font(.bodyMedium.weight(.semibold))
                            .foregroundColor(.textMain)
                        Text(L10n.text("quick_capture.sheet.voice.subtitle"))
                            .font(.chillCaption)
                            .foregroundColor(.textSub)
                    }

                    Spacer()
                }
                .padding(14)
                .background(Color.bgPrimary, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            }
            .buttonStyle(.plain)

            // 3. Blank Note
            Button {
                dismiss()
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) {
                    onCreateBlankNote()
                }
            } label: {
                HStack(spacing: 14) {
                    ZStack {
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .fill(Color.bgSecondary)
                            .frame(width: 42, height: 42)
                            .overlay(
                                RoundedRectangle(cornerRadius: 12, style: .continuous)
                                    .strokeBorder(Color.borderSubtle, lineWidth: 1)
                            )
                        Image(systemName: "square.and.pencil")
                            .font(.system(size: 17, weight: .semibold))
                            .foregroundColor(.textMain)
                    }

                    VStack(alignment: .leading, spacing: 2) {
                        Text(L10n.text("quick_capture.sheet.blank.title"))
                            .font(.bodyMedium.weight(.semibold))
                            .foregroundColor(.textMain)
                        Text(L10n.text("quick_capture.sheet.blank.subtitle"))
                            .font(.chillCaption)
                            .foregroundColor(.textSub)
                    }

                    Spacer()
                }
                .padding(14)
                .background(Color.bgPrimary, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            }
            .buttonStyle(.plain)

            Spacer(minLength: 0)
        }
        .padding(.horizontal, 20)
        .padding(.top, 16)
        .padding(.bottom, 12)
        .background(Color.bgSecondary.ignoresSafeArea())
        .animation(.spring(response: 0.3, dampingFraction: 0.85), value: showManualLinkField)
        .presentationDetents([showManualLinkField ? .height(390) : .height(320)])
        .presentationDragIndicator(.visible)
    }

    private func handlePasteLinkTap() {
        let pastedText = UIPasteboard.general.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let candidate = pastedText.isEmpty ? (UIPasteboard.general.url?.absoluteString ?? "") : pastedText
        if let url = QuickCaptureLinkParser.extractCreatorMediaURL(from: candidate)
            ?? QuickCaptureLinkParser.extractWebURL(from: candidate) {
            dismiss()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) {
                onPasteLink(url)
            }
            return
        }
        showManualLinkField = true
        linkErrorText = nil
    }

    private func submitManualLink() {
        if let url = QuickCaptureLinkParser.extractCreatorMediaURL(from: manualLinkText)
            ?? QuickCaptureLinkParser.extractWebURL(from: manualLinkText) {
            dismiss()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) {
                onPasteLink(url)
            }
        } else {
            linkErrorText = L10n.text("quick_capture.sheet.paste_link.invalid")
        }
    }
}
