import StoreKit
import SwiftUI
import SwiftData

struct HomeView: View {
    @Environment(\.modelContext) var modelContext
    @EnvironmentObject var authService: AuthService
    @EnvironmentObject var syncManager: SyncManager
    @Environment(\.scenePhase) var scenePhase
    @Environment(\.requestReview) private var requestReview
    @ObservedObject var ratingService = AppRatingService.shared
    @StateObject var homeViewModel = HomeViewModel()
    @StateObject private var storeService = StoreService.shared
    @StateObject var notificationInbox = NotificationInboxStore()
    @StateObject var firstActionGuide = FirstActionGuideService.shared

    var currentUserId: String? {
        authService.currentUserId
    }

    var availableTagsForCurrentUser: [Tag] {
        guard let userId = currentUserId else { return [] }
        return availableTags.filter { $0.userId == userId }
    }

    @StateObject var speechRecognizer = SpeechRecognizer()
    @State var selectedTab: HomePrimaryTab = .library
    @State var showQuickCaptureSheet = false
    @State var navigationPath = NavigationPath()
    @State var showingSettings = false
    @State var isVoiceMode = true
    @State var pendingVoiceNoteByPath: [String: UUID] = [:]

    @State var isSelectionMode = false
    @State var selectedNotes: Set<UUID> = []
    @State var showDeleteConfirmation = false

    @State var taggingNote: Note?
    @Query(filter: #Predicate<Tag> { $0.deletedAt == nil }, sort: \Tag.name) var availableTags: [Tag]

    @State var showSubscription = false
    @State var pendingLinkImportUpgradeNoteID: UUID?

    @State var selectedTag: Tag? = nil
    @State var selectedSection: NoteSection? = .inbox
    @State var isTrashSelected = false
    @State var showEmptyTrashConfirmation = false

    @State var isSearchVisible = false

    @State var pendingRecordings: [PendingRecording] = []
    @State var latestTranscriptionFailureMessage = ""
    @State var showTranscriptionFailureAlert = false
    @State var recentLinkImportURLs: [String: Date] = [:]
    @State var clipboardLinkImportErrorMessage = ""
    @State var showClipboardLinkImportErrorAlert = false
    @State var showImportNotificationPermissionPrompt = false

    @State var lastMaintenanceAt: Date?
    let minimumMaintenanceInterval: TimeInterval = 30

    @ObservedObject var voiceService = VoiceProcessingService.shared

    @State var scheduledReloadTask: Task<Void, Never>?
    @State var bootstrappingUserId: String?
    @State var lastBootstrappedUserId: String?
    @State var shouldReloadAfterSync = false
    @State var isBootstrappingNotesSync = false

    var homeSyncPollingTaskID: String {
        let userId = currentUserId ?? "signed-out"
        let isHomeVisible = scenePhase == .active && navigationPath.isEmpty
        return "\(userId)|\(isHomeVisible)"
    }

    var pendingLinkImportIDs: [UUID] {
        homeViewModel.items
            .filter(\.isLinkImportInProgress)
            .map(\.id)
            .sorted { $0.uuidString < $1.uuidString }
    }

    var headerTitle: String {
        if isTrashSelected {
            return L10n.text("sidebar.nav.recycle_bin")
        }
        return selectedTag?.name ?? "ChillScript"
    }

    var accountInitials: String? {
        guard let rawEmail = authService.currentUser?.email?.trimmingCharacters(in: .whitespacesAndNewlines),
              !rawEmail.isEmpty else {
            return nil
        }
        let localPart = rawEmail.split(separator: "@").first.map(String.init) ?? rawEmail
        let parts = localPart
            .components(separatedBy: CharacterSet.alphanumerics.inverted)
            .filter { !$0.isEmpty }
        if parts.count >= 2,
           let first = parts[0].first,
           let second = parts[1].first {
            return String([first, second]).uppercased()
        }
        let letters = localPart.filter { $0.isLetter }
        if letters.count >= 2 {
            return String(letters.prefix(2)).uppercased()
        }
        return letters.first.map { String($0).uppercased() }
    }

    var screenState: HomeScreenState {
        HomeScreenState(
            selectedTab: selectedTab,
            showQuickCaptureSheet: showQuickCaptureSheet,
            navigationPath: navigationPath,
            isSelectionMode: isSelectionMode,
            isSearchVisible: isSearchVisible,
            isTrashSelected: isTrashSelected,
            showingSettings: showingSettings,
            showDeleteConfirmation: showDeleteConfirmation,
            showEmptyTrashConfirmation: showEmptyTrashConfirmation,
            taggingNote: taggingNote,
            selectedTag: selectedTag,
            selectedSection: selectedSection,
            selectedNotes: selectedNotes,
            isVoiceMode: isVoiceMode,
            isProMember: storeService.currentTier == .pro,
            creditBalance: storeService.creditBalance,
            cachedVisibleNotes: homeViewModel.items,
            isLoadingNotes: homeViewModel.isLoading,
            isInitialNotesSync: isBootstrappingNotesSync
                && currentUserId.map { !syncManager.hasCompletedSync(for: $0) } == true
                && !homeViewModel.sectionCounts.values.contains(where: { $0 > 0 }),
            hasLoadedNotesAtLeastOnce: homeViewModel.hasLoadedAtLeastOnce,
            notesLoadErrorMessage: homeViewModel.loadErrorMessage,
            availableTags: availableTagsForCurrentUser,
            speechRecognizer: speechRecognizer,
            syncManager: syncManager,
            headerTitle: headerTitle,
            accountInitials: accountInitials,
            pendingRecordings: pendingRecordings
        )
    }

    var body: some View {
        homeViewWithModals
    }

    private var homeRootView: some View {
        HomeBodyView(
            state: screenState,
            dispatch: dispatch,
            firstActionGuide: firstActionGuide,
            notificationInbox: notificationInbox
        )
    }

    private var homeViewLifecyclePhaseOne: AnyView {
        AnyView(
            homeRootView
        .task(id: "\(currentUserId ?? "signed-out")-\(storeService.currentTier)-\(storeService.subscriptionSyncRevision)-\(scenePhase == .active)") {
            await notificationInbox.reload()
        }
        .onChange(of: speechRecognizer.recordingState) { _, newState in
            if case .error = newState, isVoiceMode {
                isVoiceMode = false
                speechRecognizer.dismissError()
            }

            if case .recording = newState {
                return
            }

            Task { @MainActor in
                await checkForPendingRecordingsAsync()
            }
        }
        .onChange(of: speechRecognizer.completedTranscriptions) { _, _ in
            handleCompletedTranscriptions()
        }
        .onReceive(NotificationCenter.default.publisher(for: .pendingRecordingsDidChange)) { _ in
            Task { @MainActor in
                await checkForPendingRecordingsAsync()
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .pendingRecordingNoteCreated)) { notification in
            Task { @MainActor in
                await checkForPendingRecordingsAsync()
                await homeViewModel.reload(keepItemsWhileLoading: true)

                if let noteID = notification.userInfo?["noteID"] as? UUID,
                   let note = homeViewModel.note(with: noteID) {
                    navigationPath.append(note)
                }
            }
        }
        )
    }

    private var homeViewLifecyclePhaseTwo: AnyView {
        AnyView(
            homeViewLifecyclePhaseOne
        .onChange(of: authService.isSignedIn) { _, isSignedIn in
            guard !isSignedIn else { return }
            showingSettings = false
            isVoiceMode = false
            bootstrappingUserId = nil
            lastBootstrappedUserId = nil
            selectedTab = .library
            showQuickCaptureSheet = false
            FollowingStore.shared.reset()
            firstActionGuide.resetForSignedOutUser()
        }
        .onChange(of: isTrashSelected) { _, newValue in
            if newValue {
                exitSelectionMode()
            }
            Task {
                await homeViewModel.switchMode(newValue ? .trash : .active(section: selectedSection))
                clampSelectionToCurrentFilter()
            }
        }
        .onChange(of: selectedTag) { _, _ in
            Task {
                await homeViewModel.switchTag(selectedTag?.id)
                clampSelectionToCurrentFilter()
            }
        }
        .onChange(of: selectedSection) { _, newValue in
            exitSelectionMode()
            Task {
                await homeViewModel.switchMode(
                    isTrashSelected ? .trash : .active(section: newValue),
                    keepItemsWhileLoading: true
                )
                clampSelectionToCurrentFilter()
            }
        }
        .onChange(of: authService.currentUserId) { _, newUserId in
            guard let userId = newUserId else { return }
            Task {
                await PushNotificationManager.shared.refreshRegistration()
                await bootstrapHome(for: userId, source: .authChanged)
                configureFirstActionGuide()
                await evaluateImportNotificationPermissionPrompt()
            }
        }
        .onChange(of: authService.currentUser?.createdAt) { _, _ in
            configureFirstActionGuide()
        }
        )
    }

    private var homeViewWithLifecycleHandlers: AnyView {
        AnyView(
            homeViewLifecyclePhaseTwo
        .onChange(of: syncManager.isSyncing) { _, isSyncing in
            guard !isBootstrappingNotesSync else { return }
            if isSyncing {
                shouldReloadAfterSync = true
                return
            }
            guard shouldReloadAfterSync else { return }
            shouldReloadAfterSync = false
            requestReload(delayNanoseconds: 60_000_000, keepItemsWhileLoading: true)
        }
        .onChange(of: showingSettings) { _, isPresented in
            guard !isPresented else { return }
            guard let userId = currentUserId else { return }
            Task {
                homeViewModel.configure(context: modelContext, userId: userId)
                await homeViewModel.reload()
                clampSelectionToCurrentFilter()
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: NSNotification.Name("StartRecording"))) { _ in
            Task {
                let hasConsent = await AIConsentManager.shared.ensureConsentIfNeeded(for: .audio)
                guard hasConsent else { return }

                let authorization = await StoreService.shared.authorizeVoiceRecordingStart()
                guard authorization == .authorized else {
                    await MainActor.run {
                        if authorization == .insufficientCredits {
                            InsufficientCreditsPromptManager.shared.present(trigger: .voice) {
                                showSubscription = true
                            }
                        } else {
                            clipboardLinkImportErrorMessage = L10n.text("common.error.unknown")
                            showClipboardLinkImportErrorAlert = true
                        }
                    }
                    return
                }
                await MainActor.run {
                    isVoiceMode = true
                }
                await speechRecognizer.startRecording(countsTowardQuota: false)
                if !speechRecognizer.isRecording && !speechRecognizer.isStartingRecording {
                    await MainActor.run {
                        isVoiceMode = false
                    }
                }
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .sharedImportsRequested)) { _ in
            ProductAnalytics.shared.flushPendingShareExtensionEvents()
            configureFirstActionGuide()
            importPendingSharedNotes()
        }
        .onReceive(NotificationCenter.default.publisher(for: .pushNotificationDestinationRequested)) { _ in
            handlePendingPushNotificationDestination()
        }
        .onChange(of: scenePhase) { _, newPhase in
            guard newPhase == .active else { return }
            ProductAnalytics.shared.flushPendingShareExtensionEvents()
            importPendingSharedNotes()
            scheduleMaintenance(reason: .foreground)
            Task {
                await PushNotificationManager.shared.refreshRegistration()
            }
        }
        .onChange(of: storeService.currentTier) { _, newTier in
            guard newTier == .pro, let noteID = pendingLinkImportUpgradeNoteID else { return }
            pendingLinkImportUpgradeNoteID = nil
            retryInsufficientCreditsLinkImport(noteID: noteID)
        }
        .task {
            await checkForPendingRecordingsAsync()
            guard let userId = currentUserId else { return }
            await PushNotificationManager.shared.refreshRegistration()
            await bootstrapHome(for: userId, source: .initialTask)
            configureFirstActionGuide()
            importPendingSharedNotes()
            await evaluateImportNotificationPermissionPrompt()
            handlePendingPushNotificationDestination()
        }
        .task(id: pendingLinkImportIDs) {
            reconcileFirstActionGuideImport()
            guard !pendingLinkImportIDs.isEmpty else { return }
            await monitorLinkImportProgress()
        }
        .task(id: homeSyncPollingTaskID) {
            await pollSyncWhileHomeIsVisible()
        }
        .task(id: homeRatingInvitationID) { [homeRatingInvitationID] in
            guard let homeRatingInvitationID else { return }
            await ratingService.requestReviewAfterPause(invitationID: homeRatingInvitationID) {
                guard self.homeRatingInvitationID == homeRatingInvitationID else { return false }
                requestReview()
                return true
            }
        }
        )
    }

    private var homeViewWithModals: some View {
        homeViewWithLifecycleHandlers
        .sheet(isPresented: $showSubscription) {
            SubscriptionView()
        }
        .alert(VoiceErrorPresentation.transcriptionFailedTitle, isPresented: $showTranscriptionFailureAlert) {
            Button(L10n.text("common.ok"), role: .cancel) { }
        } message: {
            Text(latestTranscriptionFailureMessage)
        }
        .alert(L10n.text("quick_capture.error.title"), isPresented: $showClipboardLinkImportErrorAlert) {
            Button(L10n.text("common.ok"), role: .cancel) { }
        } message: {
            Text(clipboardLinkImportErrorMessage)
        }
        .alert(
            L10n.text("notification.permission.import.title"),
            isPresented: $showImportNotificationPermissionPrompt
        ) {
            Button(L10n.text("notification.permission.import.enable")) {
                markImportNotificationPermissionPromptSeen()
                Task {
                    await PushNotificationManager.shared.requestImportCompletionAlerts()
                }
            }
            Button(L10n.text("notification.permission.import.not_now"), role: .cancel) {
                markImportNotificationPermissionPromptSeen()
            }
        } message: {
            Text(L10n.text("notification.permission.import.message"))
        }
    }

    func dispatch(_ action: HomeScreenAction) {
        switch action {
        case .selectTab(let tab):
            if selectedTab != tab {
                exitSelectionMode()
                hideKeyboard()
                if tab != .library {
                    isSearchVisible = false
                }
                selectedTab = tab
            }
        case .setShowQuickCaptureSheet(let value):
            showQuickCaptureSheet = value
        case .startQuickVoiceCapture:
            NotificationCenter.default.post(name: NSNotification.Name("StartRecording"), object: nil)
        case .openSearchMatch(let note, let query):
            let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty {
                navigationPath.append(note)
            } else {
                navigationPath.append(SearchMatchNoteRoute(note: note, searchQuery: trimmed))
            }
        case .setNavigationPath(let value):
            navigationPath = value
        case .setVoiceMode(let value):
            isVoiceMode = value
        case .setShowingSettings(let value):
            showingSettings = value
        case .refreshPendingRecordings:
            Task {
                await checkForPendingRecordingsAsync()
                await homeViewModel.reload(keepItemsWhileLoading: true)
            }
        case .setShowDeleteConfirmation(let value):
            showDeleteConfirmation = value
        case .setShowEmptyTrashConfirmation(let value):
            showEmptyTrashConfirmation = value
        case .setTaggingNote(let note):
            taggingNote = note
        case .setSelectedTag(let value):
            selectedTag = value
        case .setSelectedSection(let value):
            selectedSection = value
        case .setTrashSelected(let value):
            isTrashSelected = value
        case .selectSection(let section):
            selectedTag = nil
            selectedSection = section
            isTrashSelected = false

        case .enterSelectionMode:
            enterSelectionMode()
        case .toggleSearch:
            withAnimation(.spring(response: 0.3, dampingFraction: 0.8)) {
                isSearchVisible.toggle()
                if !isSearchVisible {
                    hideKeyboard()
                }
            }
        case .exitSelectionMode:
            exitSelectionMode()
        case .selectAll:
            selectAllNotes()
        case .deselectAll:
            selectedNotes.removeAll()

        case .restoreNote(let note):
            restoreNote(note)
        case .deleteNotePermanently(let note):
            deleteNotePermanently(note)
        case .togglePin(let note):
            togglePin(note)
        case .moveNote(let note, let section):
            moveNote(note, to: section)
        case .deleteNote(let note):
            deleteNote(note)
        case .loadMoreIfNeeded(let note):
            homeViewModel.loadMoreIfNeeded(currentItem: note)
        case .retryLoadNotes:
            Task { await homeViewModel.reload() }
        case .toggleNoteSelection(let note):
            toggleNoteSelection(note)

        case .cancelVoice:
            speechRecognizer.stopRecording(reason: .cancelled)
        case .confirmVoice:
            handleVoiceConfirmation()
        case .pasteLink(let url):
            if let importedNote = createLinkImportNote(url), firstActionGuide.isWaitingForSharedVideo {
                firstActionGuide.registerSharedVideoImport(noteID: importedNote.id)
                reconcileFirstActionGuideImport()
            }
        case .createBlankNote:
            createAndOpenBlankNote()

        case .deleteSelectedNotes:
            deleteSelectedNotes()
        case .emptyTrash:
            emptyTrash()
        case .addTag(let note, let name, let colorHex):
            addTag(named: name, colorHex: colorHex, to: note)
        case .hideKeyboard:
            hideKeyboard()

        case .showSettings:
            showingSettings = true
        case .openSubscription:
            showSubscription = true
        case .resolveLinkImportCredits(let note):
            if storeService.currentTier == .pro {
                retryInsufficientCreditsLinkImport(noteID: note.id)
            } else {
                InsufficientCreditsPromptManager.shared.present(trigger: .linkImport) {
                    pendingLinkImportUpgradeNoteID = note.id
                    showSubscription = true
                }
            }
        case .noteDetailDisappear(let note):
            let isVisibleInCurrentMode = isNoteVisibleInCurrentMode(note)
            if !isVisibleInCurrentMode {
                homeViewModel.removeNoteLocally(id: note.id)
            }
            requestReload(keepItemsWhileLoading: true)
        }
    }

    func requestReload(delayNanoseconds: UInt64 = 120_000_000, keepItemsWhileLoading: Bool = false) {
        scheduledReloadTask?.cancel()
        scheduledReloadTask = Task {
            if delayNanoseconds > 0 {
                try? await Task.sleep(nanoseconds: delayNanoseconds)
            }
            guard !Task.isCancelled else { return }
            await homeViewModel.reload(keepItemsWhileLoading: keepItemsWhileLoading)
            clampSelectionToCurrentFilter()
        }
    }

    enum HomeBootstrapSource {
        case initialTask
        case authChanged
    }

    @MainActor
    func bootstrapHome(for userId: String, source: HomeBootstrapSource) async {
        if bootstrappingUserId == userId { return }
        if source == .initialTask, lastBootstrappedUserId == userId { return }

        bootstrappingUserId = userId
        defer {
            bootstrappingUserId = nil
            lastBootstrappedUserId = userId
        }

        homeViewModel.configure(context: modelContext, userId: userId)
        await homeViewModel.switchMode(isTrashSelected ? .trash : .active(section: selectedSection))
        await homeViewModel.switchTag(selectedTag?.id)
        await homeViewModel.reload()
        clampSelectionToCurrentFilter()

        isBootstrappingNotesSync = true
        await runMaintenance(
            reason: source == .authChanged ? .userChanged : .initial
        )
        await homeViewModel.reload(keepItemsWhileLoading: true)
        clampSelectionToCurrentFilter()
        isBootstrappingNotesSync = false

        await storeService.fetchCreditBalance()

        Task(priority: .utility) {
            let delay: UInt64 = source == .initialTask ? 1_200_000_000 : 300_000_000
            try? await Task.sleep(nanoseconds: delay)
            await NotesSearchIndexer.shared.rebuildIfNeeded(context: modelContext, userId: userId)
        }
    }

}

#Preview {
    HomeView()
        .modelContainer(DataService.shared.container!)
        .environmentObject(AuthService.shared)
        .environmentObject(SyncManager())
}
