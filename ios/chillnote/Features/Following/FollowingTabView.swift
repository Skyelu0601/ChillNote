import SwiftUI
import SwiftData

struct FollowingTabView: View {
    @Environment(\.modelContext) private var modelContext
    @EnvironmentObject private var syncManager: SyncManager
    @ObservedObject var store: FollowingStore = .shared
    @ObservedObject private var authService = AuthService.shared
    @StateObject private var storeService = StoreService.shared
    let onOpenUpgrade: () -> Void
    var onOpenInbox: (() -> Void)? = nil

    @State private var showAddSheet = false
    @State private var selectedChannel: FollowedChannelItem?
    @State private var toastMessage: String?

    private var isPro: Bool {
        storeService.currentTier == .pro
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                header

                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        if let toastMessage {
                            HStack(spacing: 8) {
                                Image(systemName: "checkmark.circle.fill")
                                    .foregroundColor(.cobaltGlass)
                                Text(toastMessage)
                                    .font(.chillCaption.weight(.medium))
                                    .foregroundColor(.textMain)
                                Spacer(minLength: 0)
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 10)
                            .liquidGlassSurface(in: RoundedRectangle(cornerRadius: 14, style: .continuous), interactive: false, subtle: true)
                        }

                        if store.isLoading && store.channels.isEmpty {
                            ProgressView()
                                .tint(.cobaltGlass)
                                .frame(maxWidth: .infinity)
                                .padding(.top, 56)
                        } else if store.hasLoadError && store.channels.isEmpty {
                            VStack(spacing: 12) {
                                Image(systemName: "wifi.exclamationmark")
                                    .font(.system(size: 30))
                                    .foregroundColor(.textSub.opacity(0.7))
                                Text(L10n.text("following.error.generic"))
                                    .font(.subheadline)
                                    .foregroundColor(.textSub)
                                Button(L10n.text("common.try_again")) {
                                    Task { await store.load(force: true) }
                                }
                                .font(.subheadline.weight(.semibold))
                                .foregroundColor(.white)
                                .padding(.horizontal, 18)
                                .padding(.vertical, 10)
                                .background(Color.cobaltGlass, in: Capsule())
                            }
                            .padding(.vertical, 44)
                            .frame(maxWidth: .infinity)
                        } else if store.channels.isEmpty {
                            emptyState
                        } else {
                            VStack(spacing: 0) {
                                ForEach(Array(store.channels.enumerated()), id: \.element.id) { index, channel in
                                    if index > 0 {
                                        Divider()
                                            .overlay(Color.borderSubtle.opacity(0.75))
                                            .padding(.leading, 72)
                                    }
                                    channelRow(channel)
                                }
                            }
                            .editorialCardSurface(cornerRadius: 20)

                            Text(L10n.text("following.footer.hint"))
                                .font(.system(size: 12))
                                .foregroundColor(.textTertiary)
                                .multilineTextAlignment(.center)
                                .frame(maxWidth: .infinity)
                                .padding(.top, 4)
                                .padding(.horizontal, 16)
                        }
                    }
                    .padding(.horizontal, 20)
                    .padding(.top, 8)
                    .padding(.bottom, 120)
                }
                .refreshable {
                    guard let userID = authService.confirmedUserId else { return }
                    await store.load(force: true)
                    guard !Task.isCancelled, userID == authService.confirmedUserId else { return }
                    guard !store.hasLoadError else {
                        showToast(L10n.text("following.error.generic"))
                        return
                    }
                    let activeChannels = store.channels.filter(\.enabled)
                    guard storeService.currentTier == .pro, !activeChannels.isEmpty else { return }
                    var totalNewCount = 0
                    var incomplete = 0
                    var firstErrorCode: String?
                    for channel in activeChannels {
                        let response = await store.checkNow(channel)
                        guard !Task.isCancelled, userID == authService.confirmedUserId else { return }
                        totalNewCount += response?.newCount ?? 0
                        if response?.checked != true || response?.errorCode == "feed_fetch_failed" {
                            incomplete += 1
                        }
                        firstErrorCode = firstErrorCode ?? response?.errorCode
                    }
                    if incomplete > 0 && incomplete < activeChannels.count {
                        showToast(L10n.text("following.status.check_partial"))
                    } else if incomplete > 0 {
                        showToast(L10n.text("following.status.check_failed"))
                    } else if let code = firstErrorCode {
                        showToast(followingStatusMessage(code))
                    } else if totalNewCount > 0 {
                        showToast(L10n.text("following.toast.new_episodes", totalNewCount))
                    } else {
                        showToast(L10n.text("following.toast.up_to_date"))
                    }
                }
            }
            .background(Color.bgPrimary.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(item: $selectedChannel) { channel in
                FollowedChannelEpisodesView(
                    channel: store.channels.first(where: { $0.id == channel.id }) ?? channel,
                    store: store,
                    isPro: isPro,
                    onOpenUpgrade: onOpenUpgrade,
                    onOpenInbox: {
                        selectedChannel = nil
                        onOpenInbox?()
                    }
                )
            }
        }
        .task(id: authService.confirmedUserId) {
            guard authService.confirmedUserId != nil else { return }
            await store.load()
        }
        .onChange(of: store.shouldPromptUpgrade) { _, shouldPrompt in
            guard shouldPrompt else { return }
            store.shouldPromptUpgrade = false
            onOpenUpgrade()
        }
        .sheet(isPresented: $showAddSheet) {
            AddFollowingChannelSheet(store: store) { result in
                if let code = result.importErrorCode {
                    showToast(followingStatusMessage(code))
                } else {
                    showToast(L10n.text("following.toast.added"))
                }
            }
        }
        .alert(
            L10n.text("following.error.title"),
            isPresented: Binding(
                get: { !showAddSheet && store.errorMessage != nil },
                set: { if !$0 { store.errorMessage = nil } }
            )
        ) {
            Button(L10n.text("common.ok"), role: .cancel) {
                store.errorMessage = nil
            }
        } message: {
            Text(store.errorMessage ?? "")
        }
    }

    private var header: some View {
        HStack(spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(L10n.text("following.title"))
                    .font(.system(size: 26, weight: .bold, design: .default))
                    .tracking(-0.5)
                    .foregroundColor(.textMain)

                if store.limit > 0 {
                    Text(verbatim: "\(store.activeCount) / \(store.limit)")
                        .font(.system(size: 13, weight: .medium).monospacedDigit())
                        .foregroundColor(.textTertiary)
                }
            }

            Spacer()

            LiquidGlassCircleButton(
                systemImage: isPro ? "plus" : "lock.fill",
                size: 38,
                iconSize: isPro ? 17 : 15,
                iconWeight: .semibold,
                accessibilityLabel: L10n.text("following.action.add"),
                action: {
                    if isPro {
                        showAddSheet = true
                    } else {
                        onOpenUpgrade()
                    }
                }
            )
        }
        .padding(.horizontal, 20)
        .padding(.top, 12)
        .padding(.bottom, 8)
        .background(Color.bgPrimary)
    }

    private var emptyState: some View {
        VStack(spacing: 16) {
            Image(systemName: "dot.radiowaves.left.and.right")
                .font(.system(size: 24, weight: .medium))
                .foregroundColor(.cobaltGlass)
                .frame(width: 56, height: 56)
                .liquidGlassSurface(in: Circle(), interactive: false)

            VStack(spacing: 6) {
                Text(L10n.text("following.empty.title"))
                    .font(.headline)
                    .foregroundColor(.textMain)

                Text(L10n.text("following.empty.message"))
                    .font(.subheadline)
                    .foregroundColor(.textSub)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 20)
            }

            Button {
                if isPro {
                    showAddSheet = true
                } else {
                    onOpenUpgrade()
                }
            } label: {
                Label(L10n.text("following.empty.cta"), systemImage: isPro ? "plus" : "lock.fill")
                    .font(.subheadline.weight(.semibold))
                    .foregroundColor(.white)
                    .padding(.horizontal, 20)
                    .padding(.vertical, 11)
                    .liquidGlassTinted(.cobaltGlass, in: Capsule(), interactive: true)
            }
            .buttonStyle(.bouncy)
            .padding(.top, 4)
        }
        .padding(.vertical, 52)
        .frame(maxWidth: .infinity)
    }

    private func channelRow(_ channel: FollowedChannelItem) -> some View {
        HStack(alignment: .center, spacing: 10) {
            Button {
                selectedChannel = channel
            } label: {
                HStack(alignment: .top, spacing: 12) {
                    channelIcon(channel)
                        .opacity(channel.enabled ? 1.0 : 0.5)

                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 6) {
                            Text(channel.title)
                                .font(.system(size: 15, weight: .semibold))
                                .foregroundColor(.textMain)
                                .opacity(channel.enabled ? 1.0 : 0.55)
                                .lineLimit(1)

                            if store.checkingChannelIDs.contains(channel.id) {
                                ProgressView()
                                    .controlSize(.mini)
                                    .tint(.cobaltGlass)
                            } else if channel.unreadCount > 0 {
                                Text(L10n.text("following.card.new_badge", channel.unreadCount))
                                    .font(.system(size: 11, weight: .semibold))
                                    .foregroundColor(.cobaltGlass)
                                    .padding(.horizontal, 7)
                                    .padding(.vertical, 2)
                                    .background(Color.cobaltGlass.opacity(0.12), in: Capsule())
                            } else if channel.enabled {
                                Circle()
                                    .fill(Color.cobaltGlass)
                                    .frame(width: 6, height: 6)
                            } else {
                                Text(L10n.text("following.status.paused_badge"))
                                    .font(.system(size: 11, weight: .medium))
                                    .foregroundColor(.textSub)
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(Color.bgPrimary, in: Capsule())
                            }
                        }

                        Text(channelSubtitle(channel))
                            .font(.system(size: 12.5))
                            .foregroundColor(.textSub)
                            .lineLimit(1)

                        if let errorCode = channel.lastErrorCode, !errorCode.isEmpty {
                            Text(followingStatusMessage(errorCode))
                                .font(.system(size: 12))
                                .foregroundColor(.orange)
                                .lineLimit(2)
                                .padding(.top, 2)
                        } else if let latestTitle = channel.lastSeenItemTitle, !latestTitle.isEmpty {
                            Text(L10n.text("following.card.latest_episode", latestTitle))
                                .font(.system(size: 12.5))
                                .foregroundColor(.textTertiary)
                                .lineLimit(1)
                                .padding(.top, 2)
                        }
                    }

                    Spacer(minLength: 4)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            HStack(spacing: 4) {
                Menu {
                    Button {
                        checkChannelNow(channel)
                    } label: {
                        Label(L10n.text("following.action.check_now"), systemImage: "arrow.clockwise")
                    }
                    .disabled(!channel.enabled || store.checkingChannelIDs.contains(channel.id))

                    Button {
                        if !channel.enabled && !isPro {
                            onOpenUpgrade()
                            return
                        }
                        Task { await store.toggleEnabled(channel) }
                    } label: {
                        Label(
                            L10n.text(channel.enabled ? "following.action.pause" : "following.action.resume"),
                            systemImage: channel.enabled ? "pause.circle" : "play.circle"
                        )
                    }

                    Divider()

                    Button(role: .destructive) {
                        Task { await store.remove(channel) }
                    } label: {
                        Label(L10n.text("following.action.unfollow"), systemImage: "trash")
                    }
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundColor(.textTertiary)
                        .frame(width: 30, height: 30)
                        .contentShape(Circle())
                }
                .accessibilityLabel(L10n.text("note_detail.header.accessibility.more_actions"))

                Image(systemName: "chevron.right")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundColor(.textTertiary.opacity(0.65))
                    .onTapGesture {
                        selectedChannel = channel
                    }
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 14)
    }

    private func checkChannelNow(_ channel: FollowedChannelItem) {
        guard isPro else {
            onOpenUpgrade()
            return
        }
        Task {
            if let result = await store.checkNow(channel) {
                if result.errorCode == "pro_required" {
                    onOpenUpgrade()
                } else if let code = result.errorCode {
                    showToast(followingStatusMessage(code))
                } else if !result.checked {
                    showToast(L10n.text("following.status.check_failed"))
                } else if let newCount = result.newCount, newCount > 0 {
                    showToast(L10n.text("following.toast.new_episodes", newCount))
                } else {
                    showToast(L10n.text("following.toast.up_to_date"))
                }
            }
        }
    }

    @ViewBuilder
    private func channelIcon(_ channel: FollowedChannelItem) -> some View {
        if let artwork = channel.artworkUrl, let url = URL(string: artwork) {
            AsyncImage(url: url) { image in
                image.resizable().scaledToFill()
            } placeholder: {
                defaultPlatformIcon(platform: channel.platform)
            }
            .frame(width: 44, height: 44)
            .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 11, style: .continuous)
                    .strokeBorder(Color.black.opacity(0.08), lineWidth: 0.75)
            )
        } else {
            defaultPlatformIcon(platform: channel.platform)
        }
    }

    private func defaultPlatformIcon(platform: String) -> some View {
        let isYouTube = platform == "youtube"
        return ZStack {
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(isYouTube ? Color(red: 1.0, green: 0.0, blue: 0.0) : Color(red: 0.91, green: 0.435, blue: 0.227))
                .frame(width: 44, height: 44)

            Image(systemName: isYouTube ? "play.fill" : "waveform")
                .font(.system(size: 18, weight: .semibold))
                .foregroundColor(.white)
        }
    }

    private func channelSubtitle(_ channel: FollowedChannelItem) -> String {
        let platformLabel = channel.platform == "youtube" ? "YouTube" : L10n.text("following.platform.podcast")
        if let author = channel.authorName?.trimmingCharacters(in: .whitespacesAndNewlines),
           !author.isEmpty,
           author.caseInsensitiveCompare(channel.title) != .orderedSame {
            return "\(author) · \(platformLabel)"
        }
        return platformLabel
    }

    private func showToast(_ text: String) {
        withAnimation {
            toastMessage = text
        }
        Task {
            try? await Task.sleep(nanoseconds: 3_000_000_000)
            await MainActor.run {
                withAnimation {
                    if toastMessage == text {
                        toastMessage = nil
                    }
                }
            }
        }
    }
}

private struct AddFollowingChannelSheet: View {
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: FollowingStore
    let onFollowed: (FollowCreateResponse) -> Void

    @State private var searchQuery = ""
    @State private var searchResults: [PodcastSearchCandidate] = []
    @State private var isSearching = false
    @State private var searchTask: Task<Void, Never>?

    @State private var channelURLText = ""
    @State private var submittingKey: String?
    @State private var searchError: String?
    @State private var hasSearched = false
    @State private var searchFollowError: String?
    @State private var localError: String?
    @State private var alertErrorMessage: String?
    @FocusState private var isSearchFieldFocused: Bool

    private var isAtActiveLimit: Bool {
        store.limit > 0 && store.activeCount >= store.limit
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    if isAtActiveLimit {
                        followingBannerCard(
                            icon: "exclamationmark.circle.fill",
                            tint: .orange,
                            text: L10n.text("following.add.limit_reached_banner", store.activeCount, store.limit)
                        )
                    }

                    // Option 1: Search public podcasts by name
                    VStack(alignment: .leading, spacing: 10) {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(L10n.text("following.add.search_title"))
                                .font(.subheadline.weight(.semibold))
                                .foregroundColor(.textMain)

                            Text(L10n.text("following.add.search_hint"))
                                .font(.chillCaption)
                                .foregroundColor(.textSub)
                        }

                        HStack(spacing: 10) {
                            Image(systemName: "magnifyingglass")
                                .foregroundColor(.textSub)
                            TextField(L10n.text("following.add.search_placeholder"), text: $searchQuery)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .submitLabel(.search)
                                .focused($isSearchFieldFocused)
                                .onSubmit {
                                    scheduleSearch(searchQuery, immediate: true)
                                }
                            if !searchQuery.isEmpty {
                                Button {
                                    searchQuery = ""
                                    searchResults = []
                                    searchError = nil
                                    searchFollowError = nil
                                    hasSearched = false
                                } label: {
                                    Image(systemName: "xmark.circle.fill")
                                        .foregroundColor(.textSub)
                                }
                            }
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        .background(Color.bgSecondary, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .strokeBorder(Color.borderSubtle, lineWidth: 1)
                        )

                        if let searchFollowError {
                            followingBannerCard(
                                icon: "exclamationmark.triangle.fill",
                                tint: .red,
                                text: searchFollowError,
                                onDismiss: { self.searchFollowError = nil }
                            )
                            .padding(.top, 2)
                        }

                        if isSearching {
                            HStack(spacing: 8) {
                                ProgressView().controlSize(.small)
                                Text(L10n.text("following.add.searching"))
                                    .font(.chillCaption)
                                    .foregroundColor(.textSub)
                            }
                            .padding(.top, 4)
                        } else if let searchError {
                            followingBannerCard(
                                icon: "exclamationmark.triangle.fill",
                                tint: .red,
                                text: searchError
                            )
                            .padding(.top, 4)
                        } else if !searchResults.isEmpty {
                            VStack(spacing: 0) {
                                ForEach(searchResults) { candidate in
                                    if candidate.id != searchResults.first?.id {
                                        Divider().overlay(Color.borderSubtle)
                                    }
                                    candidateRow(candidate)
                                }
                            }
                            .background(Color.bgSecondary, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 16, style: .continuous)
                                    .strokeBorder(Color.borderSubtle, lineWidth: 1)
                            )
                        } else if hasSearched && searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).count >= 2 {
                            Text(L10n.text("search.global.no_results.title"))
                                .font(.chillCaption)
                                .foregroundColor(.textSub)
                                .padding(.top, 4)
                        }
                    }

                    Divider().overlay(Color.borderSubtle)

                    // Option 2: Paste YouTube channel, Apple Podcasts, or RSS URL
                    VStack(alignment: .leading, spacing: 10) {
                        Text(L10n.text("following.add.paste_title"))
                            .font(.subheadline.weight(.semibold))
                            .foregroundColor(.textMain)

                        TextField(L10n.text("following.add.paste_placeholder"), text: $channelURLText)
                            .keyboardType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.done)
                            .onSubmit {
                                submitURL()
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 12)
                            .background(Color.bgSecondary, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 14, style: .continuous)
                                    .strokeBorder(Color.borderSubtle, lineWidth: 1)
                            )

                        if let localError {
                            VStack(alignment: .leading, spacing: 8) {
                                followingBannerCard(
                                    icon: "exclamationmark.triangle.fill",
                                    tint: .red,
                                    text: localError,
                                    onDismiss: { self.localError = nil }
                                )

                                Button {
                                    isSearchFieldFocused = true
                                } label: {
                                    Text(L10n.text("following.add.search_instead"))
                                        .font(.chillCaption.weight(.semibold))
                                        .foregroundColor(.cobaltGlass)
                                }
                                .buttonStyle(.plain)
                            }
                        }

                        Button {
                            submitURL()
                        } label: {
                            HStack(spacing: 8) {
                                if submittingKey == "url" {
                                    ProgressView().tint(.white).controlSize(.small)
                                }
                                Text(L10n.text("following.add.follow_link_cta"))
                                    .font(.bodyMedium.weight(.semibold))
                            }
                            .foregroundColor(.white)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 13)
                            .background(Color.brandBlue, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        }
                        .disabled(channelURLText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || submittingKey != nil)
                        .opacity(channelURLText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? 0.5 : 1)
                    }
                }
                .padding(20)
            }
            .background(Color.bgPrimary.ignoresSafeArea())
            .navigationTitle(L10n.text("following.add.title"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.text("common.close")) {
                        dismiss()
                    }
                }
            }
            .onChange(of: searchQuery) { _, newValue in
                scheduleSearch(newValue)
            }
            .onDisappear {
                searchTask?.cancel()
            }
            .alert(
                L10n.text("following.error.title"),
                isPresented: Binding(
                    get: { alertErrorMessage != nil },
                    set: { if !$0 { alertErrorMessage = nil } }
                )
            ) {
                Button(L10n.text("common.ok"), role: .cancel) {
                    alertErrorMessage = nil
                }
            } message: {
                Text(alertErrorMessage ?? "")
            }
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
    }

    private func followingBannerCard(
        icon: String,
        tint: Color,
        text: String,
        onDismiss: (() -> Void)? = nil
    ) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: icon)
                .font(.system(size: 15, weight: .semibold))
                .foregroundColor(tint)
                .padding(.top, 1)

            Text(text)
                .font(.chillCaption)
                .foregroundColor(.textMain)
                .fixedSize(horizontal: false, vertical: true)

            Spacer(minLength: 0)

            if let onDismiss {
                Button(action: onDismiss) {
                    Image(systemName: "xmark")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundColor(.textSub)
                        .padding(4)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(L10n.text("common.close"))
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(tint.opacity(0.1), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(tint.opacity(0.28), lineWidth: 1)
        )
    }

    private func candidateRow(_ candidate: PodcastSearchCandidate) -> some View {
        let alreadyFollowed = store.isFollowing(channelKey: candidate.channelKey)
        return HStack(spacing: 12) {
            Group {
                if let artwork = candidate.artworkUrl, let url = URL(string: artwork) {
                    AsyncImage(url: url) { image in
                        image.resizable().scaledToFill()
                    } placeholder: {
                        candidateArtworkPlaceholder
                    }
                } else {
                    candidateArtworkPlaceholder
                }
            }
            .frame(width: 40, height: 40)
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))

            VStack(alignment: .leading, spacing: 2) {
                Text(candidate.title)
                    .font(.subheadline.weight(.semibold))
                    .foregroundColor(.textMain)
                    .lineLimit(1)
                if let author = candidate.authorName, !author.isEmpty {
                    Text(author)
                        .font(.chillCaption)
                        .foregroundColor(.textSub)
                        .lineLimit(1)
                }
            }

            Spacer(minLength: 8)

            Button {
                guard !alreadyFollowed else { return }
                submittingKey = candidate.channelKey
                searchFollowError = nil
                localError = nil
                Task {
                    let result = await store.follow(candidate: candidate, importLatest: false)
                    submittingKey = nil
                    if let result {
                        onFollowed(result)
                        dismiss()
                    } else if store.shouldPromptUpgrade {
                        dismiss()
                    } else {
                        let err = store.consumeErrorMessage() ?? L10n.text("following.error.generic")
                        searchFollowError = err
                        alertErrorMessage = err
                    }
                }
            } label: {
                if submittingKey == candidate.channelKey {
                    ProgressView().controlSize(.small)
                } else {
                    Text(alreadyFollowed ? L10n.text("following.action.following") : L10n.text("following.action.follow"))
                        .font(.chillCaption.weight(.semibold))
                        .foregroundColor(alreadyFollowed ? .textSub : .white)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 7)
                        .background(alreadyFollowed ? Color.bgPrimary : Color.brandBlue, in: Capsule())
                }
            }
            .disabled(alreadyFollowed || submittingKey != nil)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
    }

    private var candidateArtworkPlaceholder: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(Color(red: 0.91, green: 0.435, blue: 0.227).opacity(0.16))
            Image(systemName: "waveform")
                .font(.system(size: 16, weight: .semibold))
                .foregroundColor(Color(red: 0.91, green: 0.435, blue: 0.227))
        }
    }

    private func scheduleSearch(_ query: String, immediate: Bool = false) {
        searchTask?.cancel()
        searchError = nil
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count >= 2 else {
            searchResults = []
            hasSearched = false
            isSearching = false
            return
        }
        searchTask = Task { @MainActor in
            if !immediate {
                try? await Task.sleep(nanoseconds: 350_000_000)
            }
            guard !Task.isCancelled else { return }
            isSearching = true
            defer { isSearching = false }
            do {
                let results = try await store.searchPodcasts(query: trimmed)
                guard !Task.isCancelled else { return }
                searchResults = results
                hasSearched = true
            } catch {
                guard !Task.isCancelled else { return }
                searchResults = []
                hasSearched = true
                searchError = (error as? LocalizedError)?.errorDescription ?? L10n.text("following.error.generic")
            }
        }
    }

    private func submitURL() {
        let trimmed = channelURLText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        submittingKey = "url"
        localError = nil
        searchFollowError = nil
        Task {
            let result = await store.follow(url: trimmed, importLatest: false)
            submittingKey = nil
            if let result {
                onFollowed(result)
                dismiss()
            } else if store.shouldPromptUpgrade {
                dismiss()
            } else {
                let err = store.consumeErrorMessage() ?? L10n.text("following.error.invalid_link")
                localError = err
                alertErrorMessage = err
            }
        }
    }
}

private struct FollowedChannelEpisodesView: View {
    @Environment(\.modelContext) private var modelContext
    @EnvironmentObject private var syncManager: SyncManager
    let channel: FollowedChannelItem
    @ObservedObject var store: FollowingStore
    let isPro: Bool
    let onOpenUpgrade: () -> Void
    let onOpenInbox: () -> Void

    @State private var expandedEpisodeIDs: Set<String> = []
    @State private var toastMessage: String?

    private var episodes: [FollowedEpisodeItem] {
        store.episodesByChannelID[channel.id] ?? []
    }

    private var isLoading: Bool {
        store.loadingEpisodesChannelIDs.contains(channel.id)
    }

    private var loadError: String? {
        store.episodesLoadErrorByChannelID[channel.id]
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let toastMessage {
                    Button {
                        onOpenInbox()
                    } label: {
                        HStack(spacing: 8) {
                            Image(systemName: "checkmark.circle.fill")
                                .foregroundColor(.cobaltGlass)
                            Text(toastMessage)
                                .font(.chillCaption.weight(.medium))
                                .foregroundColor(.textMain)
                                .multilineTextAlignment(.leading)
                            Spacer(minLength: 4)
                            Text(L10n.text("following.episodes.action.in_inbox"))
                                .font(.chillCaption.weight(.semibold))
                                .foregroundColor(.cobaltGlass)
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .liquidGlassSurface(in: RoundedRectangle(cornerRadius: 14, style: .continuous), interactive: false, subtle: true)
                    }
                    .buttonStyle(.plain)
                }

                channelHeaderCard

                if isLoading && episodes.isEmpty {
                    ProgressView()
                        .tint(.cobaltGlass)
                        .frame(maxWidth: .infinity)
                        .padding(.top, 48)
                } else if let loadError, episodes.isEmpty {
                    VStack(spacing: 12) {
                        Image(systemName: "wifi.exclamationmark")
                            .font(.system(size: 28))
                            .foregroundColor(.textSub.opacity(0.7))
                        Text(loadError)
                            .font(.subheadline)
                            .foregroundColor(.textSub)
                            .multilineTextAlignment(.center)
                        Button(L10n.text("common.try_again")) {
                            Task { await store.loadEpisodes(for: channel.id, refresh: true) }
                        }
                        .font(.subheadline.weight(.semibold))
                        .foregroundColor(.white)
                        .padding(.horizontal, 18)
                        .padding(.vertical, 10)
                        .background(Color.cobaltGlass, in: Capsule())
                    }
                    .padding(.vertical, 40)
                    .frame(maxWidth: .infinity)
                } else if episodes.isEmpty {
                    Text(L10n.text("following.episodes.empty"))
                        .font(.subheadline)
                        .foregroundColor(.textSub)
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 44)
                        .padding(.horizontal, 16)
                } else {
                    ForEach(episodes) { episode in
                        episodeCard(episode)
                    }
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 10)
            .padding(.bottom, 120)
        }
        .background(Color.bgPrimary.ignoresSafeArea())
        .navigationTitle(channel.title)
        .navigationBarTitleDisplayMode(.inline)
        .refreshable {
            let response = await store.loadEpisodes(for: channel.id, refresh: true)
            if response?.refreshErrorCode != nil {
                showToast(L10n.text("following.status.check_failed"))
            }
        }
        .task(id: channel.id) {
            await store.loadEpisodes(for: channel.id, refresh: false)
        }
    }

    private var channelHeaderCard: some View {
        HStack(spacing: 12) {
            headerArtwork
            VStack(alignment: .leading, spacing: 3) {
                Text(channel.title)
                    .font(.system(size: 16, weight: .bold))
                    .foregroundColor(.textMain)
                    .lineLimit(2)

                Text(headerSubtitle)
                    .font(.system(size: 12.5))
                    .foregroundColor(.textSub)
                    .lineLimit(1)

                Text(L10n.text("following.episodes.subtitle"))
                    .font(.system(size: 12))
                    .foregroundColor(.textTertiary)
                    .lineLimit(2)
                    .padding(.top, 1)
            }
            Spacer(minLength: 0)
        }
        .padding(14)
        .editorialCardSurface(cornerRadius: 20)
    }

    @ViewBuilder
    private var headerArtwork: some View {
        if let artwork = channel.artworkUrl, let url = URL(string: artwork) {
            AsyncImage(url: url) { image in
                image.resizable().scaledToFill()
            } placeholder: {
                defaultHeaderIcon
            }
            .frame(width: 52, height: 52)
            .clipShape(RoundedRectangle(cornerRadius: 13, style: .continuous))
        } else {
            defaultHeaderIcon
        }
    }

    private var defaultHeaderIcon: some View {
        let isYouTube = channel.platform == "youtube"
        return ZStack {
            RoundedRectangle(cornerRadius: 13, style: .continuous)
                .fill(isYouTube ? Color.red : Color(red: 0.91, green: 0.435, blue: 0.227))
                .frame(width: 52, height: 52)
            Image(systemName: isYouTube ? "play.fill" : "waveform")
                .font(.system(size: 20, weight: .semibold))
                .foregroundColor(.white)
        }
    }

    private var headerSubtitle: String {
        let platformLabel = channel.platform == "youtube" ? "YouTube" : L10n.text("following.platform.podcast")
        if let author = channel.authorName?.trimmingCharacters(in: .whitespacesAndNewlines),
           !author.isEmpty,
           author.caseInsensitiveCompare(channel.title) != .orderedSame {
            return "\(author) · \(platformLabel)"
        }
        return platformLabel
    }

    private func episodeCard(_ episode: FollowedEpisodeItem) -> some View {
        let isExpanded = expandedEpisodeIDs.contains(episode.id)
        let isSubmitting = store.transcribingEpisodeIDs.contains(episode.id)
        return VStack(alignment: .leading, spacing: 10) {
            if channel.platform == "youtube",
               let thumb = episode.thumbnailUrl,
               let thumbURL = URL(string: thumb) {
                AsyncImage(url: thumbURL) { image in
                    image
                        .resizable()
                        .scaledToFill()
                } placeholder: {
                    Rectangle().fill(Color.bgPrimary)
                }
                .frame(height: 156)
                .frame(maxWidth: .infinity)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            }

            HStack(spacing: 8) {
                let metaLine = episodeMetadataLine(episode)
                if !metaLine.isEmpty {
                    Text(metaLine)
                        .font(.system(size: 12, weight: .medium))
                        .foregroundColor(.textTertiary)
                        .lineLimit(1)
                }

                if episode.isNew {
                    Text(L10n.text("following.episodes.new_tag"))
                        .font(.system(size: 10.5, weight: .bold))
                        .foregroundColor(.cobaltGlass)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Color.cobaltGlass.opacity(0.12), in: Capsule())
                }

                Spacer(minLength: 4)

                if episode.hasFreeTranscript && episode.status == "available" {
                    Text(L10n.text("following.episodes.free_transcript_tag"))
                        .font(.system(size: 11, weight: .medium))
                        .foregroundColor(.cobaltGlass)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(Color.cobaltGlass.opacity(0.1), in: Capsule())
                }
            }

            Text(episode.title)
                .font(.system(size: 15, weight: .semibold))
                .foregroundColor(.textMain)
                .fixedSize(horizontal: false, vertical: true)

            if let desc = episode.description, !desc.isEmpty {
                Text(desc)
                    .font(.system(size: 13))
                    .foregroundColor(.textSub)
                    .lineLimit(isExpanded ? nil : 2)
                    .fixedSize(horizontal: false, vertical: true)
            }

            if episode.status == "failed", let code = episode.errorCode, !code.isEmpty {
                Text(followingStatusMessage(code))
                    .font(.system(size: 12))
                    .foregroundColor(.orange)
                    .fixedSize(horizontal: false, vertical: true)
            }

            HStack(spacing: 12) {
                if let desc = episode.description, !desc.isEmpty {
                    Button {
                        withAnimation(.easeInOut(duration: 0.2)) {
                            if isExpanded {
                                expandedEpisodeIDs.remove(episode.id)
                            } else {
                                expandedEpisodeIDs.insert(episode.id)
                            }
                        }
                    } label: {
                        Text(L10n.text(isExpanded ? "following.episodes.show_less" : "following.episodes.show_more"))
                            .font(.system(size: 12.5, weight: .medium))
                            .foregroundColor(.textSub)
                    }
                    .buttonStyle(.plain)
                }

                Spacer(minLength: 0)

                episodeActionButton(episode, isSubmitting: isSubmitting)
            }
            .padding(.top, 2)
        }
        .padding(14)
        .editorialCardSurface(cornerRadius: 18)
    }

    @ViewBuilder
    private func episodeActionButton(_ episode: FollowedEpisodeItem, isSubmitting: Bool) -> some View {
        switch episode.status {
        case "completed":
            Button {
                Task { _ = await syncManager.syncNow(context: modelContext) }
                onOpenInbox()
            } label: {
                HStack(spacing: 5) {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 12, weight: .semibold))
                    Text(L10n.text("following.episodes.action.in_inbox"))
                        .font(.system(size: 12.5, weight: .semibold))
                }
                .foregroundColor(Color(red: 0.08, green: 0.5, blue: 0.24))
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .background(Color(red: 0.91, green: 0.97, blue: 0.93), in: Capsule())
            }
            .buttonStyle(.plain)

        case "transcribing":
            Button {
                Task { _ = await syncManager.syncNow(context: modelContext) }
                onOpenInbox()
            } label: {
                HStack(spacing: 6) {
                    ProgressView()
                        .controlSize(.mini)
                        .tint(.cobaltGlass)
                    Text(L10n.text("following.episodes.action.transcribing"))
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundColor(.cobaltGlass)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .background(Color.cobaltGlass.opacity(0.12), in: Capsule())
            }
            .buttonStyle(.plain)

        default:
            Button {
                startTranscribe(episode)
            } label: {
                HStack(spacing: 6) {
                    if isSubmitting {
                        ProgressView()
                            .controlSize(.mini)
                            .tint(.white)
                    }
                    Text(L10n.text(episode.status == "failed" ? "following.episodes.action.retry" : "following.episodes.action.transcribe"))
                        .font(.system(size: 12.5, weight: .semibold))
                }
                .foregroundColor(.white)
                .padding(.horizontal, 14)
                .padding(.vertical, 7)
                .background(
                    (episode.hasFreeTranscript ? Color.cobaltGlass : Color.textMain),
                    in: Capsule()
                )
            }
            .buttonStyle(.plain)
            .disabled(isSubmitting)
        }
    }

    private func startTranscribe(_ episode: FollowedEpisodeItem) {
        guard isPro else {
            onOpenUpgrade()
            return
        }
        Task {
            guard await AIConsentManager.shared.ensureConsentIfNeeded(for: .linkImport) else { return }
            if let result = await store.transcribeEpisode(channelId: channel.id, episode: episode) {
                Task { _ = await syncManager.syncNow(context: modelContext) }
                if result.alreadyExists == true {
                    onOpenInbox()
                } else {
                    showToast(L10n.text("following.toast.transcribe_queued"))
                }
            }
        }
    }

    private func episodeMetadataLine(_ episode: FollowedEpisodeItem) -> String {
        var parts: [String] = []
        if let publishedAt = episode.publishedAt, let date = Self.parseISO8601(publishedAt) {
            parts.append(date.formatted(.dateTime.month(.abbreviated).day()))
        }
        if let durationSec = episode.durationSec, durationSec > 0 {
            let totalMinutes = max(1, Int((Double(durationSec) / 60.0).rounded()))
            if totalMinutes >= 60 {
                parts.append(L10n.text("following.episodes.duration_hours_minutes", totalMinutes / 60, totalMinutes % 60))
            } else {
                parts.append(L10n.text("following.episodes.duration_minutes", totalMinutes))
            }
        }
        return parts.joined(separator: " · ")
    }

    private static func parseISO8601(_ raw: String) -> Date? {
        let withFractional = ISO8601DateFormatter()
        withFractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let parsed = withFractional.date(from: raw) {
            return parsed
        }
        let standard = ISO8601DateFormatter()
        standard.formatOptions = [.withInternetDateTime]
        return standard.date(from: raw)
    }

    private func showToast(_ text: String) {
        withAnimation {
            toastMessage = text
        }
        Task {
            try? await Task.sleep(nanoseconds: 3_500_000_000)
            await MainActor.run {
                withAnimation {
                    if toastMessage == text {
                        toastMessage = nil
                    }
                }
            }
        }
    }
}
