import SwiftUI

/// Compact AI preview card shown after AI content replacement.
struct AIPreviewCard: View {
    var isRetrying: Bool = false
    let onRetry: () -> Void
    let onUndo: () -> Void
    let onDismiss: () -> Void

    var body: some View {
        HStack(spacing: 4) {
            // Retry action
            Button(action: onRetry) {
                VStack(spacing: 2) {
                    if isRetrying {
                        ProgressView()
                            .controlSize(.small)
                            .frame(height: 18)
                    } else {
                        Image(systemName: "arrow.clockwise")
                            .font(.system(size: 18))
                    }
                    Text(L10n.text("common.retry"))
                        .font(.system(size: 10))
                }
                .foregroundColor(.accentSecondaryText)
                .frame(width: 60, height: 50)
            }
            .disabled(isRetrying)

            Divider()
                .frame(height: 30)
                .background(Color.textSub.opacity(0.2))

            // Undo action
            Button(action: onUndo) {
                VStack(spacing: 2) {
                    Image(systemName: "arrow.uturn.backward")
                        .font(.system(size: 18))
                    Text(L10n.text("common.undo"))
                        .font(.system(size: 10))
                }
                .foregroundColor(.accentSecondaryText)
                .frame(width: 60, height: 50)
            }
            .disabled(isRetrying)

            Divider()
                .frame(height: 30)
                .background(Color.textSub.opacity(0.2))

            // Dismiss action (changes are already auto-saved)
            Button(action: onDismiss) {
                Image(systemName: "xmark")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundColor(.textSub)
                    .frame(width: 44, height: 50)
            }
            .accessibilityLabel(L10n.text("common.close"))
        }
        .padding(.horizontal, 8)
        .frame(height: 60)
        .background(
            ZStack {
                Color.white

                LinearGradient(
                    colors: [
                        Color.secondaryHighlight.opacity(0.45),
                        Color.accentSecondary.opacity(0.08),
                        Color.clear
                    ],
                    startPoint: .leading,
                    endPoint: .trailing
                )
            }
        )
        .cornerRadius(16)
        .shadow(color: Color.black.opacity(0.1), radius: 12, x: 0, y: -4)
    }
}

#Preview {
    ZStack {
        Color.bgPrimary.ignoresSafeArea()

        VStack {
            Spacer()
            AIPreviewCard(
                onRetry: {},
                onUndo: {},
                onDismiss: {}
            )
            .padding(.horizontal, 16)
            .padding(.bottom, 20)
        }
    }
}
