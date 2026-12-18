import SwiftUI

struct NoteDetailEditorSectionView: View {
    @Binding var noteContent: String
    @Binding var editorSelection: RichTextEditorSelection
    let editorController: RichTextEditorController
    let isDeleted: Bool
    let isProcessing: Bool
    let isVoiceProcessing: Bool
    let minimumHeight: CGFloat
    @Binding var isEditing: Bool
    let onFinalTextCommit: (String, String) -> Void
    let onTextCopied: () -> Void

    var body: some View {
        RichTextEditorView(
            text: $noteContent,
            selection: $editorSelection,
            controller: editorController,
            isEditable: !isProcessing && !isVoiceProcessing && !isDeleted,
            font: .systemFont(ofSize: 17),
            textColor: UIColor(Color.textMain),
            bottomInset: 40,
            isScrollEnabled: false,
            isEditing: $isEditing,
            onFinalTextCommit: onFinalTextCommit,
            onTextCopied: onTextCopied
        )
        .opacity(isProcessing ? 0.6 : 1)
        .frame(minHeight: max(120, minimumHeight), alignment: .topLeading)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct NoteDetailContextSectionView: View {
    let note: Note
    let isDeleted: Bool
    let creditActionTitle: String
    let onResolveImportCredits: () -> Void
    let onRemoveTag: (Tag) -> Void

    @ObservedObject private var authService = AuthService.shared
    @ObservedObject private var followingStore = FollowingStore.shared
    @StateObject private var storeService = StoreService.shared
    @State private var isFollowBusy = false
    @State private var resolvedChannelID: String?
    @State private var showFollowUpgradePaywall = false

    private var supportsChannelFollow: Bool {
        guard !isDeleted, let source = note.sourceMetadata else { return false }
        let id = source.platformID.lowercased()
        return id == "podcast" || id == "apple_podcasts" || id == "youtube"
    }

    private var isCurrentlyFollowing: Bool {
        if let resolvedChannelID {
            return followingStore.channels.first { $0.id == resolvedChannelID }?.enabled == true
        }
        guard let url = note.sourceMetadata?.url else { return false }
        return followingStore.isFollowing(sourceURL: url)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let source = note.sourceMetadata {
                HStack(spacing: 8) {
                    NoteSourceCard(source: source)
                        .opacity(isDeleted ? 0.5 : 1)
                        .allowsHitTesting(!isDeleted)

                    if supportsChannelFollow {
                        Button {
                            toggleFollowChannel(sourceURL: source.url)
                        } label: {
                            HStack(spacing: 4) {
                                if isFollowBusy {
                                    ProgressView().controlSize(.mini)
                                } else {
                                    Image(systemName: isCurrentlyFollowing ? "checkmark" : "plus")
                                        .font(.system(size: 11, weight: .bold))
                                }
                                Text(
                                    isCurrentlyFollowing
                                        ? L10n.text("following.action.following")
                                        : L10n.text("following.action.follow")
                                )
                                .font(.chillCaption.weight(.semibold))
                                .lineLimit(1)
                            }
                            .foregroundColor(isCurrentlyFollowing ? .textSub : .cobaltGlass)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(
                                isCurrentlyFollowing ? Color.bgPrimary : Color.cobaltGlass.opacity(0.10),
                                in: Capsule()
                            )
                            .overlay(
                                Capsule()
                                    .strokeBorder(
                                        isCurrentlyFollowing ? Color.borderSubtle : Color.cobaltGlass.opacity(0.24),
                                        lineWidth: 1
                                    )
                            )
                        }
                        .buttonStyle(.plain)
                        .disabled(isFollowBusy)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 2)
                .editorialCardSurface(cornerRadius: 16)
                .task(id: [source.url, authService.confirmedUserId ?? "", storeService.currentTier == .pro ? "pro" : "free"]) {
                    resolvedChannelID = nil
                    guard supportsChannelFollow, authService.confirmedUserId != nil, storeService.currentTier == .pro else { return }
                    await followingStore.load()
                    guard !Task.isCancelled, !isFollowBusy else { return }
                    if let local = followingStore.channel(matchingSourceURL: source.url) {
                        resolvedChannelID = local.id
                        return
                    }
                    if let existingId = await followingStore.resolveExistingChannelID(for: source.url),
                       !Task.isCancelled, !isFollowBusy, resolvedChannelID == nil {
                        resolvedChannelID = existingId
                    }
                }
                .alert(L10n.text("following.error.title"), isPresented: Binding(
                    get: { supportsChannelFollow && followingStore.errorMessage != nil },
                    set: { if !$0 { followingStore.errorMessage = nil } }
                )) {
                    Button(L10n.text("common.ok"), role: .cancel) {}
                } message: {
                    Text(followingStore.errorMessage ?? "")
                }
                .sheet(isPresented: $showFollowUpgradePaywall) {
                    SubscriptionView()
                }
                .onChange(of: followingStore.shouldPromptUpgrade) { _, shouldPrompt in
                    guard shouldPrompt else { return }
                    followingStore.shouldPromptUpgrade = false
                    showFollowUpgradePaywall = true
                }
            }

            if note.importStatus == .queued || note.importStatus == .processing {
                NoteDetailImportStatusBanner(
                    iconName: "link.badge.plus",
                    text: L10n.text("quick_capture.link_import.status.processing")
                )
            } else if note.importStatus == .failed {
                NoteDetailImportStatusBanner(
                    iconName: "exclamationmark.triangle.fill",
                    text: L10n.text(
                        note.importErrorCode == "insufficient_credits"
                            ? "quick_capture.link_import.status.insufficient_credits"
                            : "quick_capture.link_import.status.failed"
                    ),
                    actionTitle: note.importErrorCode == "insufficient_credits"
                        ? creditActionTitle
                        : nil,
                    onAction: onResolveImportCredits
                )
            }

            if note.tags.contains(where: { $0.deletedAt == nil }) {
                TagBannerView(
                    tags: note.tags,
                    onRemove: onRemoveTag
                )
                .opacity(isDeleted ? 0.5 : 1)
                .allowsHitTesting(!isDeleted)
            }
        }
    }

    private func toggleFollowChannel(sourceURL: String) {
        guard storeService.currentTier == .pro else {
            showFollowUpgradePaywall = true
            return
        }
        guard !isFollowBusy else { return }
        isFollowBusy = true
        Task {
            defer { isFollowBusy = false }
            if isCurrentlyFollowing {
                let existing = resolvedChannelID.flatMap { id in
                    followingStore.channels.first { $0.id == id }
                } ?? followingStore.channel(matchingSourceURL: sourceURL)
                if let existing, existing.enabled {
                    await followingStore.toggleEnabled(existing)
                }
            } else if let response = await followingStore.follow(url: sourceURL) {
                resolvedChannelID = response.channel.id
                followingStore.cacheResolvedChannelID(response.channel.id, for: sourceURL)
            }
        }
    }
}

private struct NoteDetailImportStatusBanner: View {
    let iconName: String
    let text: String
    var actionTitle: String? = nil
    var onAction: () -> Void = {}

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: iconName)
                .font(.system(size: 13, weight: .semibold))
                .foregroundColor(.accentPrimary)
            Text(text)
                .font(.chillCaption)
                .foregroundColor(.textSub)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 4)
            if let actionTitle {
                Button(actionTitle, action: onAction)
                    .font(.chillCaption.weight(.semibold))
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.accentPrimary.opacity(0.08))
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
    }
}
