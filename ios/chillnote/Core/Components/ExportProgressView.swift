import SwiftUI

struct ExportProgressView: View {
    let progress: ExportProgress
    let isExporting: Bool
    let onCancel: () -> Void

    private var percentageText: String {
        if progress.total <= 0 { return "0%" }
        return "\(Int(progress.fraction * 100))%"
    }

    private var elapsedText: String {
        let totalSeconds = Int(progress.elapsed.rounded())
        let minutes = totalSeconds / 60
        let seconds = totalSeconds % 60
        return String(format: "%02d:%02d", minutes, seconds)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .center, spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(progress.message)
                        .font(.system(size: 14, weight: .medium))
                        .foregroundColor(.textMain)
                        .lineLimit(1)

                    HStack(spacing: 6) {
                        Text(
                            L10n.text(
                                "export.progress.summary",
                                Int64(progress.processed),
                                Int64(progress.total),
                                percentageText
                            )
                        )
                        Text(verbatim: "·")
                            .foregroundColor(.textTertiary)
                        Text(elapsedText)
                    }
                    .font(.system(size: 12.5, weight: .regular).monospacedDigit())
                    .foregroundColor(.textSub)
                }

                Spacer(minLength: 8)

                if isExporting {
                    Button(role: .cancel, action: onCancel) {
                        Text(L10n.text("common.cancel"))
                            .font(.system(size: 13, weight: .medium))
                            .foregroundColor(.textSub)
                            .padding(.horizontal, 11)
                            .padding(.vertical, 6)
                            .background(
                                RoundedRectangle(cornerRadius: 8, style: .continuous)
                                    .fill(Color.textMain.opacity(0.05))
                            )
                    }
                    .buttonStyle(.tactile)
                }
            }

            GeometryReader { proxy in
                let fraction = min(1, max(0, CGFloat(progress.fraction)))
                ZStack(alignment: .leading) {
                    Capsule()
                        .fill(Color.textMain.opacity(0.07))
                    Capsule()
                        .fill(Color.brandBlue)
                        .frame(width: max(fraction > 0 ? 6 : 0, proxy.size.width * fraction))
                        .animation(.easeOut(duration: 0.25), value: fraction)
                }
            }
            .frame(height: 6)
        }
        .padding(16)
        .editorialCardSurface(cornerRadius: BrandTokens.Radius.card)
    }
}
