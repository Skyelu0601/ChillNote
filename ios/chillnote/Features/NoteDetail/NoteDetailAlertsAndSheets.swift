import SwiftData
import SwiftUI

struct NoteDetailAlertsAndSheets: ViewModifier {
    @ObservedObject var viewModel: NoteDetailViewModel
    let showsFirstActionHint: Bool
    let onAISkillApplied: () -> Void
    let onScriptCopied: () -> Void
    let onScriptShared: () -> Void

    func body(content: Content) -> some View {
        content
            .sheet(isPresented: $viewModel.showAddTagAlert) {
                AddTagSheetView(initialColorHex: viewModel.newTagColorHex) { name, colorHex in
                    viewModel.confirmTag(name, preferredColorHex: colorHex)
                }
            }
            .sheet(isPresented: $viewModel.showAISkillTranslateSheet, onDismiss: viewModel.aiSkillTranslateSheetDidDismiss) {
                TranslateSheetView(
                    translateLanguages: TranslateLanguage.defaultLanguages,
                    onSelect: { viewModel.startPendingTranslateAISkill(targetLanguage: $0) },
                    onCancel: { viewModel.cancelPendingTranslateAISkill() }
                )
            }
            .sheet(item: $viewModel.aiSkillPreview) { preview in
                NoteDetailAISkillPreviewSheet(
                    preview: preview,
                    showsFirstActionHint: showsFirstActionHint,
                    onApply: {
                        viewModel.applyAISkillPreview(preview, mode: $0)
                        onAISkillApplied()
                    },
                    onScriptCopied: onScriptCopied
                )
            }
            .alert(L10n.text("note_detail.alert.delete.title"), isPresented: $viewModel.showDeleteConfirmation) {
                Button(L10n.text("common.cancel"), role: .cancel) { }
                Button(L10n.text("common.delete"), role: .destructive) {
                    viewModel.confirmDeleteNote()
                }
            } message: {
                Text(L10n.text("note_detail.alert.delete.message"))
            }
            .alert(L10n.text("note_detail.alert.export_failed.title"), isPresented: $viewModel.showExportError) {
                Button(L10n.text("common.ok"), role: .cancel) { }
            } message: {
                Text(viewModel.exportErrorMessage)
            }
            .alert(L10n.text("note_detail.ai_skills.error.title"), isPresented: Binding(
                get: { viewModel.aiSkillErrorMessage != nil },
                set: { isPresented in
                    if !isPresented {
                        viewModel.aiSkillErrorMessage = nil
                    }
                }
            )) {
                Button(L10n.text("common.ok"), role: .cancel) { }
            } message: {
                Text(viewModel.aiSkillErrorMessage ?? "")
            }
            .sheet(isPresented: $viewModel.showExportSheet) {
                if let exportURL = viewModel.exportURL {
                    ShareSheet(activityItems: [exportURL], onCompleted: onScriptShared)
                }
            }
            .sheet(isPresented: $viewModel.showSubscription) {
                SubscriptionView()
            }
    }
}

extension View {
    func noteDetailAlertsAndSheets(
        viewModel: NoteDetailViewModel,
        showsFirstActionHint: Bool,
        onAISkillApplied: @escaping () -> Void,
        onScriptCopied: @escaping () -> Void,
        onScriptShared: @escaping () -> Void
    ) -> some View {
        modifier(
            NoteDetailAlertsAndSheets(
                viewModel: viewModel,
                showsFirstActionHint: showsFirstActionHint,
                onAISkillApplied: onAISkillApplied,
                onScriptCopied: onScriptCopied,
                onScriptShared: onScriptShared
            )
        )
    }
}

struct AddTagSheetView: View {
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject private var authService: AuthService
    @Query(filter: #Predicate<Tag> { $0.deletedAt == nil }, sort: \Tag.name) private var allActiveTags: [Tag]
    @State private var newTagName = ""
    @State private var newTagColorHex: String

    let onAdd: (_ name: String, _ colorHex: String) -> Void

    private let columns = [GridItem(.adaptive(minimum: 42), spacing: 12)]

    private var userTags: [Tag] {
        guard let userId = authService.currentUserId else { return [] }
        return allActiveTags.filter { $0.userId == userId }
    }

    private var trimmedName: String {
        newTagName.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    init(
        initialColorHex: String = TagColorService.defaultColorHex,
        onAdd: @escaping (_ name: String, _ colorHex: String) -> Void
    ) {
        _newTagColorHex = State(initialValue: TagColorService.normalizedHex(initialColorHex))
        self.onAdd = onAdd
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    if !userTags.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            Text(L10n.text("sidebar.tags.title"))
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundColor(.textSub)

                            FlowLayout(spacing: 8) {
                                ForEach(userTags) { tag in
                                    Button {
                                        onAdd(tag.name, tag.colorHex)
                                        AppInteractionFeedback.success()
                                        dismiss()
                                    } label: {
                                        HStack(spacing: 6) {
                                            Circle()
                                                .fill(tag.color)
                                                .frame(width: 7, height: 7)
                                            Text(tag.name)
                                                .font(.system(size: 14, weight: .medium))
                                                .foregroundColor(tag.labelColor)
                                        }
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 6)
                                        .background(Capsule().fill(tag.badgeBackgroundColor))
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    }

                    TextField(L10n.text("note_detail.add_tag.name_placeholder"), text: $newTagName)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .padding(.horizontal, 12)
                        .padding(.vertical, 10)
                        .background(
                            RoundedRectangle(cornerRadius: 10)
                                .fill(Color.bgSecondary)
                        )

                    VStack(alignment: .leading, spacing: 10) {
                        Text(L10n.text("note_detail.add_tag.color_label"))
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundColor(.textSub)

                        LazyVGrid(columns: columns, spacing: 12) {
                            ForEach(TagColorService.paletteHexes, id: \.self) { hex in
                                let normalized = TagColorService.normalizedHex(hex)
                                let isSelected = newTagColorHex == normalized
                                Button {
                                    guard newTagColorHex != normalized else { return }
                                    newTagColorHex = normalized
                                    AppInteractionFeedback.selectionChanged()
                                } label: {
                                    Circle()
                                        .fill(TagColorService.color(for: normalized))
                                        .frame(width: 30, height: 30)
                                        .overlay(
                                            Circle()
                                                .stroke(Color.white.opacity(0.9), lineWidth: 1.5)
                                                .padding(4)
                                        )
                                        .padding(4)
                                        .background(
                                            Circle()
                                                .stroke(isSelected ? Color.textMain : Color.clear, lineWidth: 2)
                                        )
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel(
                                    L10n.text("tag.color.accessibility", normalized)
                                )
                            }
                        }
                    }

                    HStack(spacing: 8) {
                        Text(L10n.text("note_detail.add_tag.preview_label"))
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundColor(.textSub)

                        Text(trimmedName.isEmpty ? L10n.text("note_detail.add_tag.new_tag_label") : trimmedName)
                            .font(.system(size: 14, weight: .medium))
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(
                                Capsule()
                                    .fill(TagColorService.color(for: newTagColorHex).opacity(TagColorService.tagBackgroundOpacity))
                            )
                            .foregroundColor(TagColorService.textColor(for: newTagColorHex))
                    }
                }
                .padding(16)
            }
            .navigationTitle(L10n.text("note_detail.add_tag.title"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.text("common.cancel")) {
                        dismiss()
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.text("common.add")) {
                        onAdd(trimmedName, newTagColorHex)
                        AppInteractionFeedback.success()
                        dismiss()
                    }
                    .disabled(trimmedName.isEmpty)
                }
            }
        }
    }
}
