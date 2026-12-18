import SwiftUI

enum NoteDetailWorkspacePage: String, CaseIterable, Identifiable {
    case script
    case create
    case record

    var id: String { rawValue }

    var title: String {
        switch self {
        case .script:
            return L10n.text("note_detail.workspace.tab.note")
        case .create:
            return L10n.text("note_detail.workspace.tab.create")
        case .record:
            return L10n.text("note_detail.workspace.tab.record")
        }
    }
}

struct NoteDetailWorkspacePicker: View {
    let selection: NoteDetailWorkspacePage
    let isCreateEnabled: Bool
    let onSelect: (NoteDetailWorkspacePage) -> Void

    @Namespace private var indicatorNamespace

    private var canUseNativeSegmentedPicker: Bool {
        isCreateEnabled
    }

    var body: some View {
        Group {
            #if compiler(>=6.2)
            if #available(iOS 26.0, *), canUseNativeSegmentedPicker {
                Picker(
                    selection: Binding(
                        get: { selection },
                        set: { newValue in
                            guard newValue != selection else { return }
                            onSelect(newValue)
                        }
                    )
                ) {
                    ForEach(NoteDetailWorkspacePage.allCases) { page in
                        Text(verbatim: page.title).tag(page)
                    }
                } label: {
                    EmptyView()
                }
                .pickerStyle(.segmented)
                .controlSize(.large)
                .labelsHidden()
            } else {
                fallbackPicker
            }
            #else
            fallbackPicker
            #endif
        }
        .padding(.horizontal, 20)
        .padding(.top, 8)
        .padding(.bottom, 10)
    }

    private var fallbackPicker: some View {
        HStack(spacing: 4) {
            ForEach(NoteDetailWorkspacePage.allCases) { page in
                let isSelected = selection == page
                Button {
                    onSelect(page)
                } label: {
                    Text(verbatim: page.title)
                        .font(.system(size: 14, weight: isSelected ? .semibold : .medium))
                        .lineLimit(1)
                        .minimumScaleFactor(0.82)
                        .foregroundColor(isSelected ? .textMain : .textSub)
                        .frame(maxWidth: .infinity)
                        .frame(height: 36)
                        .background {
                            if isSelected {
                                Capsule(style: .continuous)
                                    .fill(Color.white.opacity(0.95))
                                    .shadow(color: Color.black.opacity(0.08), radius: 6, x: 0, y: 2)
                                    .matchedGeometryEffect(id: "workspace-indicator", in: indicatorNamespace)
                            }
                        }
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .disabled(isDisabled(page))
                .opacity(isDisabled(page) ? 0.45 : 1)
                .accessibilityAddTraits(isSelected ? .isSelected : [])
            }
        }
        .padding(4)
        .liquidGlassSurface(in: Capsule(), interactive: true, subtle: true)
    }

    private func isDisabled(_ page: NoteDetailWorkspacePage) -> Bool {
        page == .create && !isCreateEnabled
    }
}

struct NoteDetailCreatePageView: View {
    let recipes: [AgentRecipe]
    let isEnabled: Bool
    let canTalkToChillo: Bool
    let minimumHeight: CGFloat
    let onTalkToChillo: () -> Void
    let onSelect: (AgentRecipe) -> Void
    let onManageSkills: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            talkToChilloButton

            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .firstTextBaseline) {
                    Text(L10n.text("note_detail.ai_skills.sheet.title"))
                        .font(.system(size: 12, weight: .semibold))
                        .textCase(.uppercase)
                        .tracking(0.5)
                        .foregroundColor(.textTertiary)

                    Spacer()

                    Button(action: onManageSkills) {
                        Text(L10n.text("settings.account.manage"))
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundColor(.cobaltGlass)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(L10n.text("note_detail.ai_skills.manage"))
                }
                .padding(.horizontal, 4)

                if recipes.isEmpty {
                    VStack(alignment: .leading, spacing: 10) {
                        Image(systemName: "sparkles")
                            .font(.system(size: 24, weight: .semibold))
                            .foregroundColor(.cobaltGlass)

                        Text(L10n.text("note_detail.ai_skills.empty.title"))
                            .font(.headline)
                            .foregroundColor(.textMain)

                        Text(L10n.text("note_detail.ai_skills.empty.message"))
                            .font(.subheadline)
                            .foregroundColor(.textSub)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(18)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .editorialCardSurface(cornerRadius: 20)
                } else {
                    LazyVStack(spacing: 0) {
                        ForEach(recipes) { recipe in
                            if recipe.id != recipes.first?.id {
                                Divider()
                                    .overlay(Color.borderSubtle.opacity(0.75))
                                    .padding(.leading, 58)
                            }
                            skillButton(recipe)
                        }
                    }
                    .editorialCardSurface(cornerRadius: 20)
                }
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 10)
        .padding(.bottom, 32)
        .frame(maxWidth: .infinity, minHeight: minimumHeight, alignment: .top)
    }

    private var talkToChilloButton: some View {
        Button(action: onTalkToChillo) {
            Label(L10n.text("note_detail.workspace.talk_to_chillo"), systemImage: "bubble.left")
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity)
                .frame(height: 52)
                .background(Color.brandBlue, in: Capsule())
                .shadow(color: Color.black.opacity(0.06), radius: 6, x: 0, y: 2)
        }
        .buttonStyle(.bouncy)
        .disabled(!canTalkToChillo)
        .opacity(canTalkToChillo ? 1 : 0.45)
    }

    private func skillButton(_ recipe: AgentRecipe) -> some View {
        Button {
            onSelect(recipe)
        } label: {
            HStack(spacing: 12) {
                CreatorSkillIcon(recipe: recipe, size: 16, container: 34)

                Text(recipe.localizedName)
                    .font(.system(size: 15, weight: .medium))
                    .foregroundColor(.textMain)
                    .multilineTextAlignment(.leading)

                Spacer(minLength: 8)

                Image(systemName: "chevron.right")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundColor(.textTertiary)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, minHeight: 54)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!isEnabled)
        .opacity(isEnabled ? 1 : 0.5)
    }
}

struct NoteDetailRecordPageView: View {
    let script: String
    let isEnabled: Bool
    let minimumHeight: CGFloat
    let onStartRecording: () -> Void

    @State private var selectedPreviewPage = 0

    private var previewPages: [String] {
        Self.makePreviewPages(from: script)
    }

    var body: some View {
        VStack(spacing: 0) {
            scriptPreview
                .padding(.top, 18)

            startRecordingButton
                .padding(.top, 28)
        }
        .padding(.horizontal, 24)
        .padding(.bottom, 32)
        .frame(maxWidth: .infinity, minHeight: minimumHeight, alignment: .top)
        .onChange(of: previewPages.count) { _, pageCount in
            selectedPreviewPage = min(selectedPreviewPage, max(pageCount - 1, 0))
        }
        .onChange(of: selectedPreviewPage) { oldPage, newPage in
            guard oldPage != newPage else { return }
            AppInteractionFeedback.selectionChanged()
        }
    }

    private var startRecordingButton: some View {
        Button(action: onStartRecording) {
            HStack(spacing: 10) {
                Circle()
                    .fill(Color.white)
                    .frame(width: 9, height: 9)
                Text(L10n.text("note_detail.record.action.start"))
                    .font(.system(size: 16, weight: .semibold))
            }
            .foregroundColor(.white)
            .frame(maxWidth: .infinity)
            .frame(height: 54)
            .background(Color.brandBlue, in: Capsule())
            .shadow(color: Color.black.opacity(0.06), radius: 6, x: 0, y: 2)
        }
        .buttonStyle(.bouncy)
        .disabled(!isEnabled)
        .opacity(isEnabled ? 1 : 0.45)
        .accessibilityLabel(L10n.text("note_detail.record.action.start"))
        .firstActionGuideTarget(.teleprompter)
    }

    private var scriptPreview: some View {
        VStack(spacing: 0) {
            Text(L10n.text("note_detail.record.metadata"))
                .font(.system(size: 11.5, weight: .medium))
                .foregroundColor(.white.opacity(0.68))
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(Color.white.opacity(0.10), in: Capsule())
                .padding(.top, 16)

            TabView(selection: $selectedPreviewPage) {
                ForEach(Array(previewPages.enumerated()), id: \.offset) { index, page in
                    Text(page)
                        .font(.system(size: 17.5, weight: .medium))
                        .lineSpacing(6)
                        .foregroundColor(.white)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                        .padding(.horizontal, 20)
                        .padding(.top, 20)
                        .padding(.bottom, 12)
                        .mask(
                            LinearGradient(
                                stops: [
                                    .init(color: .white, location: 0),
                                    .init(color: .white, location: 0.50),
                                    .init(color: .white.opacity(0.32), location: 0.80),
                                    .init(color: .clear, location: 1)
                                ],
                                startPoint: .top,
                                endPoint: .bottom
                            )
                        )
                        .tag(index)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))

            if previewPages.count > 1 {
                HStack(spacing: 8) {
                    ForEach(previewPages.indices, id: \.self) { index in
                        Circle()
                            .fill(index == selectedPreviewPage ? Color.white : Color.white.opacity(0.28))
                            .frame(width: 6, height: 6)
                            .accessibilityHidden(true)
                    }
                }
                .frame(height: 26)
                .padding(.bottom, 6)
            } else {
                Spacer(minLength: 16)
            }
        }
        .frame(width: 232, height: 354)
        .background(
            LinearGradient(
                colors: [Color(hex: "181A20"), Color(hex: "101216")],
                startPoint: .top,
                endPoint: .bottom
            )
        )
        .clipShape(RoundedRectangle(cornerRadius: 28, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 28, style: .continuous)
                .strokeBorder(
                    LinearGradient(
                        colors: [Color.white.opacity(0.22), Color.white.opacity(0.08)],
                        startPoint: .top,
                        endPoint: .bottom
                    ),
                    lineWidth: 1
                )
        }
        .shadow(color: Color.black.opacity(0.18), radius: 18, x: 0, y: 10)
        .accessibilityHidden(true)
    }

    private static func makePreviewPages(from script: String) -> [String] {
        let plain = RichTextConverter.markdownToAttributedString(script).string
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard !plain.isEmpty else {
            return [L10n.text("teleprompter.script.empty_placeholder")]
        }

        let words = plain
            .split(whereSeparator: { $0.isWhitespace })
            .map(String.init)

        // CJK or space-less scripts have very few whitespace-delimited tokens; paginate by characters instead.
        if words.count <= 12 && plain.count > 160 {
            let compact = plain.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
            let chars = Array(compact)
            let pageCount = min(3, max(1, (chars.count + 139) / 140))
            let pageSize = (chars.count + pageCount - 1) / pageCount
            return stride(from: 0, to: chars.count, by: pageSize).map { start in
                let end = min(start + pageSize, chars.count)
                return String(chars[start..<end]).trimmingCharacters(in: .whitespacesAndNewlines)
            }
        }

        let pageCount = min(3, max(1, (words.count + 69) / 70))
        let pageSize = (words.count + pageCount - 1) / pageCount

        return stride(from: 0, to: words.count, by: pageSize).map { start in
            let end = min(start + pageSize, words.count)
            return words[start..<end].joined(separator: " ")
        }
    }
}
