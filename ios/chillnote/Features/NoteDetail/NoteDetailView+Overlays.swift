import SwiftUI

struct NoteDetailOverlaysView: View {
    @ObservedObject var viewModel: NoteDetailViewModel
    let onBeforeContentAction: () -> Void
    @ObservedObject private var voiceService = VoiceProcessingService.shared

    var body: some View {
        ZStack {
            if let stage = viewModel.processingStage {
                VStack {
                    Spacer()
                    VoiceProcessingWorkflowView(
                        currentStage: stage,
                        style: .detailed,
                        showPersistentHint: true
                    )
                    .padding(.horizontal, 20)
                    .padding(.bottom, 20)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                }
                .zIndex(50)
            }

            if viewModel.completedOriginalText != nil {
                refinedOverlay
            }

            if viewModel.showAIToolbar {
                aiToolbarOverlay
            }

            if viewModel.isProcessing && !viewModel.showAIToolbar {
                aiProcessingOverlay
                    .zIndex(60)
            }
        }
    }

    private var aiProcessingOverlay: some View {
        ZStack {
            Color.black.opacity(0.18)
                .ignoresSafeArea()

            VStack(spacing: 14) {
                ProgressView()
                    .controlSize(.regular)
                    .tint(.accentPrimary)

                Text(L10n.text("common.loading"))
                    .font(.subheadline.weight(.semibold))
                    .foregroundColor(.textMain)

                Button {
                    viewModel.cancelAISkill()
                } label: {
                    Text(L10n.text("common.cancel"))
                        .font(.chillCaption.weight(.semibold))
                        .foregroundColor(.textSub)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 6)
                        .background(Color.bgPrimary, in: Capsule())
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 28)
            .padding(.vertical, 22)
            .background(
                RoundedRectangle(cornerRadius: 20, style: .continuous)
                    .fill(Color.bgSecondary)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 20, style: .continuous)
                    .strokeBorder(Color.borderSubtle, lineWidth: 1)
            )
            .shadow(color: Color.black.opacity(0.12), radius: 20, y: 8)
        }
        .transition(.opacity)
    }

    private var refinedOverlay: some View {
        VStack {
            Spacer()
            HStack(spacing: 12) {
                Image(systemName: "wand.and.stars")
                    .font(.system(size: 14))
                    .foregroundStyle(
                        LinearGradient(
                            colors: [.accentPrimary, .purple],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )

                Text(L10n.text("note_detail.overlay.refined"))
                    .font(.subheadline)
                    .fontWeight(.semibold)
                    .foregroundColor(.primary)

                ContainerRelativeShape()
                    .fill(Color.primary.opacity(0.1))
                    .frame(width: 1, height: 16)
                    .padding(.horizontal, 4)

                Button(action: restoreOriginalVoiceResult) {
                    Text(L10n.text("note_detail.overlay.show_original"))
                        .font(.subheadline)
                        .fontWeight(.bold)
                        .foregroundColor(.accentPrimary)
                }
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
            .background(.ultraThinMaterial)
            .clipShape(Capsule())
            .shadow(color: Color.black.opacity(0.1), radius: 10, y: 5)
            .overlay(
                Capsule()
                    .strokeBorder(
                        LinearGradient(
                            colors: [Color.accentPrimary.opacity(0.4), Color.purple.opacity(0.4)],
                            startPoint: .leading,
                            endPoint: .trailing
                        ),
                        lineWidth: 1.5
                    )
            )
            .padding(.bottom, 40)
            .transition(.move(edge: .bottom).combined(with: .opacity))
            .onAppear {
                viewModel.triggerVoiceRefinedHaptic()
            }
        }
    }

    private var aiToolbarOverlay: some View {
        VStack {
            Spacer()
            HStack {
                Spacer()
                AIPreviewCard(
                    isRetrying: viewModel.isProcessing,
                    onRetry: {
                        onBeforeContentAction()
                        viewModel.send(.aiRetryTapped)
                    },
                    onUndo: {
                        onBeforeContentAction()
                        viewModel.send(.aiUndoTapped)
                    },
                    onDismiss: {
                        onBeforeContentAction()
                        viewModel.send(.aiDismissToolbarTapped)
                    }
                )
                .frame(maxWidth: 360)
                Spacer()
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 20)
            .transition(.move(edge: .bottom).combined(with: .opacity))
        }
    }

    private func restoreOriginalVoiceResult() {
        onBeforeContentAction()
        viewModel.restoreOriginalVoiceResultIfAvailable()
    }
}
