import SwiftUI

struct HomeSectionPicker: View {
    let selectedSection: NoteSection
    let onSelect: (NoteSection) -> Void

    @Namespace private var indicatorNamespace

    var body: some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            // Native iOS 26 segmented Picker provides real Liquid Glass magnifying-lens
            // press and fluid water-ripple drag physics automatically.
            Picker(
                selection: Binding(
                    get: { selectedSection },
                    set: { newValue in
                        guard newValue != selectedSection else { return }
                        AppInteractionFeedback.selectionChanged()
                        withAnimation(.spring(response: 0.34, dampingFraction: 0.82)) {
                            onSelect(newValue)
                        }
                    }
                )
            ) {
                ForEach(NoteSection.allCases) { section in
                    Text(verbatim: section.title).tag(section)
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

    private var fallbackPicker: some View {
        HStack(spacing: 4) {
            ForEach(NoteSection.allCases) { section in
                sectionButton(for: section)
            }
        }
        .padding(4)
        .liquidGlassSurface(in: Capsule(), interactive: true, subtle: true)
    }

    private func sectionButton(for section: NoteSection) -> some View {
        let isSelected = selectedSection == section

        return Button {
            guard !isSelected else { return }
            AppInteractionFeedback.selectionChanged()
            withAnimation(.spring(response: 0.34, dampingFraction: 0.82)) {
                onSelect(section)
            }
        } label: {
            Text(verbatim: section.title)
                .font(.system(size: 13.5, weight: isSelected ? .semibold : .medium))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .foregroundColor(isSelected ? .textMain : .textSub)
                .frame(maxWidth: .infinity)
                .frame(height: 32)
                .background {
                    if isSelected {
                        Capsule(style: .continuous)
                            .fill(Color.white.opacity(0.94))
                            .shadow(color: Color.black.opacity(0.08), radius: 6, x: 0, y: 2)
                            .overlay(
                                Capsule(style: .continuous)
                                    .strokeBorder(Color.white, lineWidth: 0.75)
                            )
                            .matchedGeometryEffect(id: "section-indicator", in: indicatorNamespace)
                    }
                }
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(section.title)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}
