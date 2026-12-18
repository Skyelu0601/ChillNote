import SwiftUI

struct NoteDetailHeaderView: View {
    var title: String? = nil
    let isDeleted: Bool
    let onBack: () -> Void
    let onRestore: () -> Void
    let onAddTopic: () -> Void
    let onExport: () -> Void
    let onDelete: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            LiquidGlassCircleButton(
                systemImage: "chevron.left",
                size: 38,
                iconSize: 16,
                iconWeight: .semibold,
                accessibilityLabel: L10n.text("note_detail.header.accessibility.back"),
                action: onBack
            )

            if let title {
                Text(title)
                    .font(.subheadline.weight(.semibold))
                    .foregroundColor(.textMain)
                    .lineLimit(1)
                    .frame(maxWidth: .infinity)
            } else {
                Spacer()
            }

            if isDeleted {
                Button(action: onRestore) {
                    Label(L10n.text("home.notes.action.restore"), systemImage: "arrow.uturn.left")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundColor(.cobaltGlass)
                        .padding(.horizontal, 14)
                        .frame(height: 38)
                        .liquidGlassSurface(in: Capsule(), interactive: true)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(L10n.text("note_detail.header.accessibility.restore_note"))
            } else {
                Menu {
                    Button(action: onAddTopic) {
                        Label(L10n.text("note_detail.tag.add"), systemImage: "tag")
                    }

                    Divider()

                    Button(action: onExport) {
                        Label(L10n.text("note_detail.header.action.export_markdown"), systemImage: "square.and.arrow.up")
                    }

                    Button(role: .destructive, action: onDelete) {
                        Label(L10n.text("note_detail.header.action.delete_note"), systemImage: "trash")
                    }
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundColor(.textMain)
                        .frame(width: 40, height: 40)
                        .contentShape(Circle())
                        .liquidGlassSurface(in: Circle(), interactive: true)
                }
                .accessibilityLabel(L10n.text("note_detail.header.accessibility.more_actions"))
            }
        }
        .frame(minHeight: 42)
    }
}
