import SwiftUI
import SwiftData
import UIKit

struct HomeBodyView: View {
    let state: HomeScreenState
    let dispatch: (HomeScreenAction) -> Void
    @ObservedObject var firstActionGuide: FirstActionGuideService
    @ObservedObject var notificationInbox: NotificationInboxStore

    @State private var sectionSlideDirection: Edge = .trailing
    @State private var isChilloInputFocused = false

    private var oppositeSectionSlideDirection: Edge {
        sectionSlideDirection == .trailing ? .leading : .trailing
    }

    private var navigationPathBinding: Binding<NavigationPath> {
        Binding(
            get: { state.navigationPath },
            set: { dispatch(.setNavigationPath($0)) }
        )
    }

    private var showingSettingsBinding: Binding<Bool> {
        Binding(
            get: { state.showingSettings },
            set: { dispatch(.setShowingSettings($0)) }
        )
    }

    private var showDeleteConfirmationBinding: Binding<Bool> {
        Binding(
            get: { state.showDeleteConfirmation },
            set: { dispatch(.setShowDeleteConfirmation($0)) }
        )
    }

    private var showEmptyTrashConfirmationBinding: Binding<Bool> {
        Binding(
            get: { state.showEmptyTrashConfirmation },
            set: { dispatch(.setShowEmptyTrashConfirmation($0)) }
        )
    }

    private var taggingNoteBinding: Binding<Note?> {
        Binding(
            get: { state.taggingNote },
            set: { dispatch(.setTaggingNote($0)) }
        )
    }

    private var showQuickCaptureSheetBinding: Binding<Bool> {
        Binding(
            get: { state.showQuickCaptureSheet },
            set: { dispatch(.setShowQuickCaptureSheet($0)) }
        )
    }

    private var voiceModeBinding: Binding<Bool> {
        Binding(
            get: { state.isVoiceMode },
            set: { dispatch(.setVoiceMode($0)) }
        )
    }

    private var shouldShowSharePromptGuide: Bool {
        firstActionGuide.isWaitingForSharedVideo
            && state.selectedTab == .library
            && !state.isSearchVisible
            && !state.isTrashSelected
            && !state.isSelectionMode
            && !state.isVoiceMode
            && !state.speechRecognizer.isRecording
    }

    private var firstActionSpotlight: FirstActionGuideSpotlightConfiguration? {
        guard firstActionGuide.stage == .openImportedNote,
              state.selectedTab == .library,
              !state.isSearchVisible,
              !state.isTrashSelected,
              let noteID = firstActionGuide.targetNoteID else {
            return nil
        }

        return FirstActionGuideSpotlightConfiguration(
            target: .importedNote(noteID),
            message: L10n.text("onboarding.first_action.open_note"),
            step: 2,
            showsBubble: true,
            cornerRadius: 20,
            ringExpansion: 2
        )
    }

    var body: some View {
        NavigationStack(path: navigationPathBinding) {
            rootContainer
        }
    }

    private enum NativeTabBarItem: Hashable {
        case library
        case following
        case chillo
        case quickCapture

        init(_ tab: HomePrimaryTab) {
            switch tab {
            case .library: self = .library
            case .following: self = .following
            case .chillo: self = .chillo
            }
        }
    }

    private var shouldShowFloatingTabBar: Bool {
        !state.isSelectionMode
            && !state.speechRecognizer.isRecording
            && !state.isSearchVisible
            && !state.isTrashSelected
            && !(state.selectedTab == .chillo && isChilloInputFocused)
    }

    private var nativeTabSelectionBinding: Binding<NativeTabBarItem> {
        Binding(
            get: { NativeTabBarItem(state.selectedTab) },
            set: { newValue in
                switch newValue {
                case .library:
                    dispatch(.selectTab(.library))
                case .following:
                    dispatch(.selectTab(.following))
                case .chillo:
                    dispatch(.selectTab(.chillo))
                case .quickCapture:
                    AppInteractionFeedback.selectionChanged()
                    dispatch(.setShowQuickCaptureSheet(true))
                }
            }
        )
    }

    #if compiler(>=6.2)
    @available(iOS 26.0, *)
    private var quickCaptureTabRole: TabRole {
        if #available(iOS 27.0, *) {
            return .prominent
        }
        return .search
    }
    #endif

    private var rootContainer: some View {
        Group {
            #if compiler(>=6.2)
            if #available(iOS 26.0, *) {
                nativeLiquidGlassRoot
            } else {
                legacyFloatingTabRoot
            }
            #else
            legacyFloatingTabRoot
            #endif
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.bgPrimary.ignoresSafeArea())
        .navigationBarHidden(true)
        .sheet(isPresented: showQuickCaptureSheetBinding) {
            QuickCaptureSheetView(
                isProMember: state.isProMember,
                creditBalance: state.creditBalance,
                onOpenUpgrade: {
                    dispatch(.openSubscription)
                },
                onPasteLink: { url in
                    dispatch(.selectTab(.library))
                    dispatch(.pasteLink(url))
                },
                onStartVoice: {
                    dispatch(.selectTab(.library))
                    dispatch(.startQuickVoiceCapture)
                },
                onCreateBlankNote: {
                    dispatch(.selectTab(.library))
                    dispatch(.createBlankNote)
                }
            )
        }
        .navigationDestination(for: Note.self) { note in
            NoteDetailView(note: note)
                .environmentObject(state.speechRecognizer)
                .onDisappear {
                    dispatch(.noteDetailDisappear(note))
                }
        }
        .navigationDestination(for: SearchMatchNoteRoute.self) { route in
            NoteDetailView(note: route.note, initialSearchQuery: route.searchQuery)
                .environmentObject(state.speechRecognizer)
                .onDisappear {
                    dispatch(.noteDetailDisappear(route.note))
                }
        }
        .navigationDestination(for: NewBlankNoteRoute.self) { route in
            NoteDetailView(note: route.note, isNewBlankDraft: true)
                .environmentObject(state.speechRecognizer)
                .onDisappear {
                    dispatch(.noteDetailDisappear(route.note))
                }
        }
        .navigationDestination(for: ChilloRoute.self) { _ in
            ChilloView().environmentObject(state.speechRecognizer)
        }
        .firstActionGuideSpotlight(
            configuration: firstActionSpotlight,
            onSkip: { firstActionGuide.dismiss() }
        )
        .overlay(alignment: .bottom) {
            if shouldShowSharePromptGuide {
                FirstActionSharePromptView(
                    onPasteLink: {
                        AppInteractionFeedback.selectionChanged()
                        dispatch(.setShowQuickCaptureSheet(true))
                    },
                    onSkip: { firstActionGuide.dismiss() }
                )
                .padding(.horizontal, BrandTokens.Space.s3)
                .padding(.bottom, 100)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.spring(response: 0.38, dampingFraction: 0.86), value: firstActionGuide.stage)
        .sheet(isPresented: showingSettingsBinding) {
            SettingsView(
                notificationInbox: notificationInbox,
                onOpenRecycleBin: {
                    dispatch(.selectTab(.library))
                    dispatch(.setSelectedTag(nil))
                    dispatch(.setSelectedSection(nil))
                    dispatch(.setTrashSelected(true))
                }
            )
            .presentationDragIndicator(.visible)
        }
        .alert(L10n.text("home.alert.delete_notes.title"), isPresented: showDeleteConfirmationBinding) {
            Button(L10n.text("common.cancel"), role: .cancel) { }
            Button(deleteNotesButtonTitle, role: .destructive) {
                dispatch(.deleteSelectedNotes)
            }
        } message: {
            Text(deleteNotesMessage)
        }
        .alert(L10n.text("home.alert.empty_recycle_bin.title"), isPresented: showEmptyTrashConfirmationBinding) {
            Button(L10n.text("common.cancel"), role: .cancel) { }
            Button(L10n.text("home.alert.empty_recycle_bin.confirm"), role: .destructive) {
                dispatch(.emptyTrash)
            }
        } message: {
            Text(L10n.text("home.alert.empty_recycle_bin.message"))
        }
        .sheet(item: taggingNoteBinding) { note in
            AddTagSheetView(
                initialColorHex: TagColorService.autoColorHex(
                    for: "",
                    existingTags: state.availableTags
                ),
                onAdd: { name, colorHex in
                    dispatch(.addTag(note, name, colorHex))
                }
            )
        }
    }

    private var showsSectionPicker: Bool {
        !state.isSelectionMode && !state.isTrashSelected && state.selectedTag == nil
    }

    private var scrollContentTopPadding: CGFloat {
        16
    }

    #if compiler(>=6.2)
    @available(iOS 26.0, *)
    private var nativeLiquidGlassRoot: some View {
        ZStack(alignment: .bottom) {
            TabView(selection: nativeTabSelectionBinding) {
                Tab(
                    HomePrimaryTab.library.title,
                    systemImage: HomePrimaryTab.library.systemImage,
                    value: NativeTabBarItem.library
                ) {
                    libraryTabView
                        .toolbar(shouldShowFloatingTabBar ? .visible : .hidden, for: .tabBar)
                }

                Tab(
                    HomePrimaryTab.following.title,
                    systemImage: HomePrimaryTab.following.systemImage,
                    value: NativeTabBarItem.following
                ) {
                    FollowingTabView(
                        onOpenUpgrade: { dispatch(.openSubscription) },
                        onOpenInbox: { dispatch(.selectTab(.library)) }
                    )
                    .toolbar(shouldShowFloatingTabBar ? .visible : .hidden, for: .tabBar)
                }

                Tab(
                    HomePrimaryTab.chillo.title,
                    systemImage: HomePrimaryTab.chillo.systemImage,
                    value: NativeTabBarItem.chillo
                ) {
                    ChilloView(
                        showsBackButton: false,
                        bottomTabBarClearance: 0,
                        onComposerFocusChange: { isFocused in
                            isChilloInputFocused = isFocused
                        }
                    )
                    .environmentObject(state.speechRecognizer)
                    .toolbar(shouldShowFloatingTabBar ? .visible : .hidden, for: .tabBar)
                }

                Tab(
                    L10n.text("home.tab.quick_capture"),
                    systemImage: "plus",
                    value: NativeTabBarItem.quickCapture,
                    role: quickCaptureTabRole
                ) {
                    Color.bgPrimary.ignoresSafeArea()
                        .toolbar(shouldShowFloatingTabBar ? .visible : .hidden, for: .tabBar)
                }
            }
            .tint(.cobaltGlass)

            if state.speechRecognizer.isRecording {
                floatingVoiceInput
            }
        }
    }
    #endif

    private var legacyFloatingTabRoot: some View {
        ZStack(alignment: .bottom) {
            tabContent

            if state.speechRecognizer.isRecording {
                floatingVoiceInput
            } else if shouldShowFloatingTabBar {
                VStack(spacing: 0) {
                    Spacer(minLength: 0)
                    HomeBottomTabBar(
                        selectedTab: state.selectedTab,
                        onSelectTab: { tab in
                            dispatch(.selectTab(tab))
                        },
                        onTapQuickCapture: {
                            dispatch(.setShowQuickCaptureSheet(true))
                        }
                    )
                }
                .background(alignment: .bottom) {
                    LiquidGlassEdgeScrim(edge: .bottom, height: 112)
                        .ignoresSafeArea(edges: .bottom)
                }
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.spring(response: 0.3, dampingFraction: 0.86), value: shouldShowFloatingTabBar)
    }

    @ViewBuilder
    private var libraryTabView: some View {
        if state.isSearchVisible {
            HomeSearchTabView(
                availableTags: state.availableTags,
                onSelectTag: { tag in
                    dispatch(.toggleSearch)
                    dispatch(.setTrashSelected(false))
                    dispatch(.setSelectedTag(tag))
                },
                onClose: { dispatch(.toggleSearch) },
                onOpenMatch: { note, query in
                    dispatch(.openSearchMatch(note, query))
                }
            )
            .transition(.opacity)
        } else {
            mainContent
        }
    }

    @ViewBuilder
    private var tabContent: some View {
        switch state.selectedTab {
        case .library:
            libraryTabView
        case .following:
            FollowingTabView(
                onOpenUpgrade: { dispatch(.openSubscription) },
                onOpenInbox: { dispatch(.selectTab(.library)) }
            )
        case .chillo:
            ChilloView(
                showsBackButton: false,
                bottomTabBarClearance: 76,
                onComposerFocusChange: { isFocused in
                    isChilloInputFocused = isFocused
                }
            )
            .environmentObject(state.speechRecognizer)
        }
    }

    private var mainContent: some View {
        VStack(spacing: 0) {
            let visiblePendingRecordings = shouldShowInlinePendingRecordings ? state.pendingRecordings : []
            let linkedPlaceholderNoteIDs = Set(visiblePendingRecordings.compactMap {
                RecordingFileManager.shared.noteID(for: $0.fileURL)
            })
            let displayNotes = linkedPlaceholderNoteIDs.isEmpty
                ? state.cachedVisibleNotes
                : state.cachedVisibleNotes.filter { note in
                    !(note.isEmptyNote && linkedPlaceholderNoteIDs.contains(note.id))
                }

            HomeHeaderView(
                isSelectionMode: state.isSelectionMode,
                isTrashSelected: state.isTrashSelected,
                isSearchVisible: state.isSearchVisible,
                isRecording: state.speechRecognizer.isRecording,
                headerTitle: state.headerTitle,
                selectedNotesCount: state.selectedNotes.count,
                visibleNotesCount: displayNotes.count,
                hasUnreadNotifications: notificationInbox.hasUnread,
                showsSearchButton: !state.isTrashSelected,
                showsBackToLibrary: state.selectedTag != nil || state.isTrashSelected,
                accountInitials: state.accountInitials,
                isProMember: state.isProMember,
                creditBalance: state.creditBalance,
                onOpenSubscription: { dispatch(.openSubscription) },
                onOpenAccount: { dispatch(.showSettings) },
                onBackToLibrary: {
                    dispatch(.setTrashSelected(false))
                    dispatch(.setSelectedTag(nil))
                    dispatch(.selectSection(.inbox))
                },
                onToggleSearch: { dispatch(.toggleSearch) },
                onExitSelectionMode: { dispatch(.exitSelectionMode) },
                onSelectAll: { dispatch(.selectAll) },
                onDeselectAll: { dispatch(.deselectAll) },
                onShowDeleteConfirmation: { dispatch(.setShowDeleteConfirmation(true)) },
                onShowEmptyTrashConfirmation: { dispatch(.setShowEmptyTrashConfirmation(true)) }
            )
            .background(Color.bgPrimary)
            .zIndex(2)

            if showsSectionPicker {
                HomeSectionPicker(
                    selectedSection: state.selectedSection ?? .inbox,
                    onSelect: { newSection in
                        let current = state.selectedSection ?? .inbox
                        let oldIdx = NoteSection.allCases.firstIndex(of: current) ?? 0
                        let newIdx = NoteSection.allCases.firstIndex(of: newSection) ?? 0
                        sectionSlideDirection = newIdx >= oldIdx ? .trailing : .leading
                        dispatch(.selectSection(newSection))
                    }
                )
                .padding(.horizontal, 20)
                .padding(.top, 4)
                .padding(.bottom, 6)
                .background(Color.bgPrimary)
                .zIndex(1)
            }

            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if !visiblePendingRecordings.isEmpty {
                        InlinePendingRecordingsSection(
                            recordings: visiblePendingRecordings,
                            onRecordingsChanged: { dispatch(.refreshPendingRecordings) }
                        )
                    }

                    HomeNotesListView(
                        cachedVisibleNotes: displayNotes,
                        searchQuery: "",
                        isLoading: state.isLoadingNotes,
                        isInitialSyncing: state.isInitialNotesSync,
                        hasLoadedAtLeastOnce: state.hasLoadedNotesAtLeastOnce,
                        loadErrorMessage: state.notesLoadErrorMessage,
                        isTrashSelected: state.isTrashSelected,
                        selectedSection: state.selectedSection ?? .inbox,
                        isSelectionMode: state.isSelectionMode,
                        selectedNotes: state.selectedNotes,
                        showDefaultEmptyStateMessage: !firstActionGuide.isWaitingForSharedVideo && visiblePendingRecordings.isEmpty,
                        onReachBottom: { dispatch(.loadMoreIfNeeded($0)) },
                        onRetryLoad: { dispatch(.retryLoadNotes) },
                        onToggleNoteSelection: { dispatch(.toggleNoteSelection($0)) },
                        onEnterSelectionMode: { dispatch(.enterSelectionMode) },
                        onRestoreNote: { dispatch(.restoreNote($0)) },
                        onDeleteNotePermanently: { dispatch(.deleteNotePermanently($0)) },
                        onTogglePin: { dispatch(.togglePin($0)) },
                        onManageTags: { dispatch(.setTaggingNote($0)) },
                        onMoveNote: { dispatch(.moveNote($0, $1)) },
                        onDeleteNote: { dispatch(.deleteNote($0)) },
                        isProMember: state.isProMember,
                        onResolveCredits: { dispatch(.resolveLinkImportCredits($0)) },
                        guideTargetNoteID: firstActionGuide.stage == .openImportedNote
                            ? firstActionGuide.targetNoteID
                            : nil,
                        onGuideTargetNoteOpened: { firstActionGuide.markImportedNoteOpened($0) }
                    )
                }
                .padding(.top, scrollContentTopPadding)
                .contentShape(Rectangle())
                .onTapGesture {
                    dispatch(.hideKeyboard)
                }
                .id(state.selectedSection ?? .inbox)
                .transition(.asymmetric(
                    insertion: .move(edge: sectionSlideDirection).combined(with: .opacity),
                    removal: .move(edge: oppositeSectionSlideDirection).combined(with: .opacity)
                ))
                .animation(
                    .spring(response: 0.42, dampingFraction: 0.86),
                    value: state.selectedSection
                )
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .background(Color.bgPrimary.ignoresSafeArea())
    }

    private var deleteNotesButtonTitle: String {
        if state.selectedNotes.count == 1 {
            return L10n.text("home.alert.delete_notes.button.one")
        }
        return L10n.text("home.alert.delete_notes.button.other", state.selectedNotes.count)
    }

    private var deleteNotesMessage: String {
        if state.selectedNotes.count == 1 {
            return L10n.text("home.alert.delete_notes.message.one")
        }
        return L10n.text("home.alert.delete_notes.message.other", state.selectedNotes.count)
    }

    private var floatingVoiceInput: some View {
        Group {
            if !state.isSelectionMode && !state.isTrashSelected {
                ChatInputBar(
                    isVoiceMode: voiceModeBinding,
                    speechRecognizer: state.speechRecognizer,
                    onCancelVoice: {
                        dispatch(.cancelVoice)
                    },
                    onConfirmVoice: {
                        dispatch(.confirmVoice)
                    },
                    onPasteLink: {
                        dispatch(.pasteLink($0))
                    },
                    onCreateBlankNote: {
                        dispatch(.createBlankNote)
                    },
                    highlightIdleMic: false
                )
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
    }

    private var shouldShowInlinePendingRecordings: Bool {
        !state.isTrashSelected
            && !state.isSelectionMode
            && state.selectedTag == nil
            && (state.selectedSection ?? .inbox) == .inbox
    }

}
