import StoreKit
import SwiftUI
import SwiftData

struct NoteDetailView: View {
    private struct VoiceAlertState: Identifiable {
        let id = UUID()
        let title: String
        let message: String
    }

    private struct RatingPresentation: Equatable {
        let invitationID: UUID
        let workspacePage: NoteDetailWorkspacePage
    }

    @Bindable var note: Note
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var modelContext
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.requestReview) private var requestReview
    @EnvironmentObject private var syncManager: SyncManager
    @ObservedObject private var firstActionGuide: FirstActionGuideService
    @StateObject private var recipeManager = RecipeManager.shared
    @StateObject private var storeService = StoreService.shared
    @ObservedObject private var ratingService = AppRatingService.shared

    @StateObject private var viewModel: NoteDetailViewModel
    @State private var isSkillManagerPresented = false
    @State private var isChilloPresented = false
    @State private var activeVoiceAlert: VoiceAlertState?
    @State private var editorController = RichTextEditorController()
    @State private var workspacePage: NoteDetailWorkspacePage = .script
    @State private var isEditorActive = false
    @State private var pendingLinkImportUpgrade = false
    @State private var hasViewedTranscript = false
    @State private var activeSearchQuery: String
    @State private var searchMatchCount: Int = 0
    @State private var currentSearchMatchIndex: Int = 0

    private var teleprompterScript: String {
        TeleprompterScript.fromNote(note.content)
    }

    private var noteContentBinding: Binding<String> {
        Binding(
            get: { note.content },
            set: { note.updateContent($0) }
        )
    }

    private struct GuideDockConfiguration {
        let step: Int
        let message: String
        let actionTitle: String?
        let dismissTitle: String
        let onAction: (() -> Void)?
        let onDismiss: () -> Void
    }

    private var firstActionSpotlight: FirstActionGuideSpotlightConfiguration? {
        guard firstActionGuide.targetNoteID == note.id,
              firstActionGuide.stage == .tapTeleprompter,
              workspacePage == .record else {
            return nil
        }

        return FirstActionGuideSpotlightConfiguration(
            target: .teleprompter,
            message: L10n.text("onboarding.first_action.record.prompt"),
            step: 4,
            showsBubble: false,
            cornerRadius: 28,
            ringExpansion: 3
        )
    }

    private var firstActionGuideDock: GuideDockConfiguration? {
        guard firstActionGuide.targetNoteID == note.id,
              !isEditorActive else {
            return nil
        }

        switch firstActionGuide.stage {
        case .reviewTranscript, .tapCreateTab:
            if workspacePage == .create {
                return GuideDockConfiguration(
                    step: 3,
                    message: L10n.text("onboarding.first_action.ai_skills"),
                    actionTitle: nil,
                    dismissTitle: L10n.text("common.skip"),
                    onAction: nil,
                    onDismiss: { firstActionGuide.dismiss() }
                )
            }
            return GuideDockConfiguration(
                step: 3,
                message: L10n.text("onboarding.first_action.create.prompt"),
                actionTitle: L10n.text("note_detail.workspace.tab.create"),
                dismissTitle: L10n.text("common.skip"),
                onAction: { selectWorkspacePage(.create) },
                onDismiss: { firstActionGuide.dismiss() }
            )

        case .tapAISkills:
            if workspacePage != .create {
                return GuideDockConfiguration(
                    step: 3,
                    message: L10n.text("onboarding.first_action.create.prompt"),
                    actionTitle: L10n.text("note_detail.workspace.tab.create"),
                    dismissTitle: L10n.text("common.skip"),
                    onAction: { selectWorkspacePage(.create) },
                    onDismiss: { firstActionGuide.dismiss() }
                )
            }
            return GuideDockConfiguration(
                step: 3,
                message: L10n.text("onboarding.first_action.ai_skills"),
                actionTitle: nil,
                dismissTitle: L10n.text("common.skip"),
                onAction: nil,
                onDismiss: { firstActionGuide.dismiss() }
            )

        case .tapRecordTab:
            return GuideDockConfiguration(
                step: 4,
                message: L10n.text("onboarding.first_action.record_tab"),
                actionTitle: L10n.text("note_detail.workspace.tab.record"),
                dismissTitle: L10n.text("common.skip"),
                onAction: { selectWorkspacePage(.record) },
                onDismiss: { firstActionGuide.dismiss() }
            )

        case .tapTeleprompter:
            if workspacePage != .record {
                return GuideDockConfiguration(
                    step: 4,
                    message: L10n.text("onboarding.first_action.record_tab"),
                    actionTitle: L10n.text("note_detail.workspace.tab.record"),
                    dismissTitle: L10n.text("common.skip"),
                    onAction: { selectWorkspacePage(.record) },
                    onDismiss: { firstActionGuide.dismiss() }
                )
            }
            return GuideDockConfiguration(
                step: 4,
                message: L10n.text("onboarding.first_action.record.prompt"),
                actionTitle: nil,
                dismissTitle: L10n.text("common.done"),
                onAction: nil,
                onDismiss: { firstActionGuide.complete() }
            )

        default:
            return nil
        }
    }

    @MainActor
    init(note: Note, isNewBlankDraft: Bool = false,
         dependencies: NoteDetailViewModel.Dependencies = .init(),
         firstActionGuide: FirstActionGuideService? = nil,
         initialWorkspace: NoteDetailWorkspacePage = .script,
         initialSearchQuery: String? = nil) {
        self.note = note
        _firstActionGuide = ObservedObject(wrappedValue: firstActionGuide ?? .shared)
        _viewModel = StateObject(wrappedValue: NoteDetailViewModel(note: note, isNewBlankDraft: isNewBlankDraft, dependencies: dependencies))
        _workspacePage = State(initialValue: initialWorkspace)
        _activeSearchQuery = State(initialValue: initialSearchQuery?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "")
    }

    var body: some View {
        ZStack {
            Color.bgPrimary.ignoresSafeArea()

            VStack(alignment: .leading, spacing: 0) {
                NoteDetailHeaderView(
                    isDeleted: viewModel.isDeleted,
                    onBack: {
                        editorController.endEditing()
                        sendAfterFlushing(.backTapped)
                    },
                    onRestore: { viewModel.send(.restoreTapped) },
                    onAddTopic: { viewModel.resetNewTagInput() },
                    onExport: { sendAfterFlushing(.exportTapped) },
                    onDelete: { viewModel.cancelAISkill(); sendAfterFlushing(.deleteTapped) }
                )
                .padding(.horizontal, 20)
                .padding(.top, 10)

                if let trashCountdownText = viewModel.trashCountdownText {
                    HStack(spacing: 10) {
                        Image(systemName: "trash")
                            .font(.system(size: 14))
                            .foregroundColor(.red.opacity(0.8))
                        Text(trashCountdownText)
                            .font(.system(size: 13, weight: .medium))
                            .foregroundColor(.textSub)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(Color.red.opacity(0.08))
                    .clipShape(RoundedRectangle(cornerRadius: 12))
                    .padding(.horizontal, 20)
                    .padding(.top, 8)
                }

                NoteDetailWorkspacePicker(
                    selection: workspacePage,
                    isCreateEnabled: viewModel.isAISkillsEnabled,
                    onSelect: selectWorkspacePage
                )

                if workspacePage == .script && !activeSearchQuery.isEmpty && searchMatchCount > 0 {
                    HStack(spacing: 10) {
                        Text(
                            L10n.text(
                                "note_detail.search_match.summary",
                                activeSearchQuery,
                                currentSearchMatchIndex + 1,
                                searchMatchCount
                            )
                        )
                        .font(.chillCaption.weight(.semibold))
                        .foregroundColor(.brandBlueText)
                        .lineLimit(1)

                        Spacer(minLength: 4)

                        if searchMatchCount > 1 {
                            Button {
                                stepSearchMatch(delta: -1)
                            } label: {
                                Image(systemName: "chevron.up")
                                    .font(.system(size: 12, weight: .bold))
                                    .foregroundColor(.brandBlue)
                                    .frame(width: 28, height: 26)
                                    .background(Color.bgSecondary, in: RoundedRectangle(cornerRadius: 7, style: .continuous))
                            }
                            .buttonStyle(.plain)

                            Button {
                                stepSearchMatch(delta: 1)
                            } label: {
                                Image(systemName: "chevron.down")
                                    .font(.system(size: 12, weight: .bold))
                                    .foregroundColor(.brandBlue)
                                    .frame(width: 28, height: 26)
                                    .background(Color.bgSecondary, in: RoundedRectangle(cornerRadius: 7, style: .continuous))
                            }
                            .buttonStyle(.plain)
                        }

                        Button {
                            dismissInPageSearch()
                        } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 12, weight: .bold))
                                .foregroundColor(.brandBlue)
                                .frame(width: 26, height: 26)
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)
                    .background(Color.brandBlue.opacity(0.08))
                    .overlay(alignment: .bottom) {
                        Rectangle()
                            .fill(Color.brandBlue.opacity(0.16))
                            .frame(height: 1)
                    }
                }

                GeometryReader { geometry in
                    if workspacePage == .create {
                        ScrollView {
                            NoteDetailCreatePageView(
                                recipes: workspaceRecipes,
                                isEnabled: viewModel.isAISkillsEnabled,
                                canTalkToChillo: viewModel.isAISkillsEnabled && !note.isEmptyNote
                                    && (note.importStatus == .none || note.importStatus == .completed),
                                minimumHeight: max(120, geometry.size.height),
                                onTalkToChillo: openChillo,
                                onSelect: startAISkill,
                                onManageSkills: { isSkillManagerPresented = true }
                            )
                        }
                    } else {
                        ScrollView(.vertical, showsIndicators: false) {
                            let minimumContentHeight = max(120, geometry.size.height)
                            switch workspacePage {
                            case .script:
                                VStack(alignment: .leading, spacing: 6) {
                                    if shouldShowContextSection {
                                        NoteDetailContextSectionView(
                                            note: note,
                                            isDeleted: viewModel.isDeleted,
                                            creditActionTitle: L10n.text(
                                                storeService.currentTier == .pro
                                                    ? "common.try_again"
                                                    : "sidebar.membership.upgrade"
                                            ),
                                            onResolveImportCredits: resolveImportCredits,
                                            onRemoveTag: { viewModel.send(.removeTagTapped($0)) }
                                        )
                                        .padding(.horizontal, 20)
                                        .padding(.top, 6)
                                        .padding(.bottom, 4)
                                    }

                                    NoteDetailEditorSectionView(
                                        noteContent: noteContentBinding,
                                        editorSelection: $viewModel.editorSelection,
                                        editorController: editorController,
                                        isDeleted: viewModel.isDeleted,
                                        isProcessing: viewModel.isProcessing,
                                        isVoiceProcessing: viewModel.isVoiceProcessing,
                                        minimumHeight: minimumContentHeight,
                                        isEditing: $isEditorActive,
                                        onFinalTextCommit: viewModel.stageFinalEditorText,
                                        onTextCopied: { registerScriptUse(wasShared: false) }
                                    )
                                }
                            case .create:
                                EmptyView()
                            case .record:
                                NoteDetailRecordPageView(
                                    script: teleprompterScript,
                                    isEnabled: viewModel.isInteractionEnabled,
                                    minimumHeight: minimumContentHeight,
                                    onStartRecording: openTeleprompter
                                )
                            }
                        }
                        .scrollDismissesKeyboard(.interactively)
                    }
                }

            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)

            NoteDetailOverlaysView(
                viewModel: viewModel,
                onBeforeContentAction: editorController.flush
            )
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if let dock = firstActionGuideDock {
                FirstActionGuideDockView(
                    step: dock.step,
                    message: dock.message,
                    actionTitle: dock.actionTitle,
                    dismissTitle: dock.dismissTitle,
                    onAction: dock.onAction,
                    onDismiss: dock.onDismiss
                )
                .padding(.horizontal, 16)
                .padding(.bottom, 10)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.spring(response: 0.36, dampingFraction: 0.86), value: firstActionGuide.stage)
        .animation(.spring(response: 0.36, dampingFraction: 0.86), value: workspacePage)
        .firstActionGuideSpotlight(
            configuration: firstActionSpotlight,
            onSkip: { firstActionGuide.dismiss() }
        )
        .navigationBarHidden(true)
        .navigationDestination(isPresented: $isChilloPresented) {
            ChilloView(contextNote: ChilloNoteContext(note))
        }
        .fullScreenCover(isPresented: $viewModel.showTeleprompterCamera) {
            TeleprompterCameraView(initialScript: teleprompterScript) { [noteID = note.id, userID = note.userId] videoID in
                guard AuthService.shared.currentUserId == userID else { return }
                ratingService.registerSuccessfulVideoSave(videoID: videoID, noteID: noteID, userID: userID)
            }
        }
        .noteDetailAlertsAndSheets(
            viewModel: viewModel,
            showsFirstActionHint: firstActionGuide.targetNoteID == note.id
                && firstActionGuide.stage == .waitingForAISkillsDismissal,
            onAISkillApplied: { workspacePage = .script },
            onScriptCopied: { registerScriptUse(wasShared: false) },
            onScriptShared: { registerScriptUse(wasShared: true) }
        )
        .sheet(isPresented: $isSkillManagerPresented) { CreatorSkillsManagementSheet() }
        .onChange(of: viewModel.voiceProcessingErrorMessage) { _, message in
            guard let message else { return }
            AppInteractionFeedback.error()
            activeVoiceAlert = VoiceAlertState(
                title: VoiceErrorPresentation.transcriptionFailedTitle,
                message: VoiceErrorPresentation.userMessage(for: message)
            )
        }
        .onChange(of: viewModel.showAISkillTranslateSheet) { _, _ in advanceFirstActionGuideAfterAISkillsIfReady() }
        .onChange(of: viewModel.aiSkillPreview?.id) { _, _ in advanceFirstActionGuideAfterAISkillsIfReady() }
        .onChange(of: viewModel.isProcessing) { _, _ in advanceFirstActionGuideAfterAISkillsIfReady() }
        .onChange(of: viewModel.isAwaitingAIConsent) { _, _ in advanceFirstActionGuideAfterAISkillsIfReady() }
        .onChange(of: isChilloPresented) { _, presented in
            if !presented {
                advanceFirstActionGuideAfterAISkillsIfReady()
            }
        }
        .onChange(of: storeService.currentTier) { _, tier in
            guard tier == .pro, pendingLinkImportUpgrade else { return }
            pendingLinkImportUpgrade = false
            viewModel.retryInsufficientCreditsLinkImport()
        }
        .onChange(of: isEditorActive) { _, editing in
            if editing, !activeSearchQuery.isEmpty {
                dismissInPageSearch()
            }
        }
        .task(id: activeSearchQuery) {
            guard !activeSearchQuery.isEmpty, workspacePage == .script else { return }
            try? await Task.sleep(nanoseconds: 160_000_000)
            guard !Task.isCancelled else { return }
            applyInPageSearchHighlight(index: 0)
        }
        .onChange(of: scenePhase) { _, newPhase in
            if newPhase != .active {
                editorController.flush()
                viewModel.commitPendingEdits()
            }
        }
        .onChange(of: firstActionGuide.stage) { _, _ in
            syncWorkspaceWithFirstActionGuide()
        }
        .animation(.easeInOut(duration: 0.2), value: isEditorActive)
        .alert(item: $activeVoiceAlert) { alert in
            Alert(
                title: Text(alert.title),
                message: Text(alert.message),
                dismissButton: .default(Text(L10n.text("common.ok"))) {
                    viewModel.send(.dismissVoiceProcessingErrorTapped)
                }
            )
        }
        .onAppear {
            AppInteractionFeedback.prepare()
            viewModel.configure(
                modelContext: modelContext,
                syncManager: syncManager,
                dismissAction: { dismiss() }
            )
            syncWorkspaceWithFirstActionGuide()
            advanceFirstActionGuideAfterAISkillsIfReady()
        }
        .task(id: isTranscriptVisible) {
            guard isTranscriptVisible, !hasViewedTranscript else { return }
            try? await Task.sleep(for: .seconds(2))
            guard !Task.isCancelled else { return }
            hasViewedTranscript = true
        }
        .task(id: ratingPresentation) { [ratingPresentation] in
            guard let ratingPresentation else { return }
            await ratingService.requestReviewAfterPause(invitationID: ratingPresentation.invitationID) {
                guard self.ratingPresentation == ratingPresentation else { return false }
                requestReview()
                return true
            }
        }
        .onDisappear { [noteID = note.id, userID = note.userId] in
            viewModel.cancelAISkill()
            editorController.flush()
            viewModel.commitPendingEdits()
            guard AuthService.shared.currentUserId == userID else { return }
            if viewModel.isDeleted {
                ratingService.discardInvitation(forNote: noteID)
            } else if hasViewedTranscript, !isChilloPresented, !viewModel.showTeleprompterCamera, !note.isEmptyNote {
                ratingService.transcriptDismissed(noteID: noteID, userID: userID, isLinkImport: note.hasCompletedLinkTranscript)
            }
        }
    }

    private var isReviewSurfaceIdle: Bool {
        scenePhase == .active
            && viewModel.isInteractionEnabled
            && !isEditorActive && !isChilloPresented && !isSkillManagerPresented
            && !viewModel.showTeleprompterCamera && !viewModel.showSubscription
            && !viewModel.showAddTagAlert && !viewModel.showDeleteConfirmation
            && !viewModel.showExportSheet && !viewModel.showExportError
            && !viewModel.showAISkillTranslateSheet
            && viewModel.aiSkillPreview == nil && viewModel.aiSkillErrorMessage == nil
            && activeVoiceAlert == nil && !viewModel.showAIToolbar
    }

    private var ratingPresentation: RatingPresentation? {
        guard let invitationID = ratingService.invitationID(for: note.userId, inNote: note.id),
              isReviewSurfaceIdle, firstActionSpotlight == nil, firstActionGuideDock == nil else { return nil }
        return RatingPresentation(invitationID: invitationID, workspacePage: workspacePage)
    }

    private var isTranscriptVisible: Bool {
        isReviewSurfaceIdle
            && workspacePage == .script
            && !note.isEmptyNote
            && (note.sourceURL == nil || note.hasCompletedLinkTranscript)
    }

    private func registerScriptUse(wasShared: Bool) {
        guard !viewModel.isDeleted, !note.isEmptyNote, AuthService.shared.currentUserId == note.userId else { return }
        ratingService.registerSuccessfulScriptUse(noteID: note.id, userID: note.userId, wasShared: wasShared)
    }

    private func sendAfterFlushing(_ action: NoteDetailViewModel.NoteDetailAction) {
        editorController.flush()
        viewModel.send(action)
    }

    private func resolveImportCredits() {
        if storeService.currentTier == .pro {
            viewModel.retryInsufficientCreditsLinkImport()
        } else {
            InsufficientCreditsPromptManager.shared.present(trigger: .linkImport) {
                pendingLinkImportUpgrade = true
                viewModel.showSubscription = true
            }
        }
    }

    private func selectWorkspacePage(_ page: NoteDetailWorkspacePage) {
        guard page != workspacePage else { return }
        AppInteractionFeedback.selectionChanged()
        if page != .script {
            editorController.endEditing()
            editorController.flush()
        }
        withAnimation(.easeInOut(duration: 0.2)) {
            workspacePage = page
        }

        switch page {
        case .create:
            firstActionGuide.markCreateTabTapped(in: note.id)
        case .record:
            firstActionGuide.markRecordTabTapped(in: note.id)
        case .script:
            break
        }
    }

    private func startAISkill(_ recipe: AgentRecipe) {
        editorController.endEditing()
        editorController.flush()
        firstActionGuide.markAISkillsTapped(in: note.id)
        viewModel.startAISkill(recipe)
    }

    private func openChillo() {
        editorController.endEditing()
        editorController.flush()
        viewModel.commitPendingEdits()
        AppInteractionFeedback.selectionChanged()
        firstActionGuide.markAISkillsTapped(in: note.id)
        isChilloPresented = true
    }

    private func openTeleprompter() {
        editorController.endEditing()
        editorController.flush()
        firstActionGuide.markTeleprompterTapped(in: note.id)
        viewModel.send(.teleprompterTapped)
    }

    private var workspaceRecipes: [AgentRecipe] {
        let installed = recipeManager.visibleRecipes(for: AuthService.shared.currentUserId)

        if !installed.isEmpty {
            return installed
        }

        guard firstActionGuide.targetNoteID == note.id,
              [.reviewTranscript, .tapCreateTab, .tapAISkills].contains(firstActionGuide.stage),
              let starterSkill = AgentRecipe.allRecipes.first(where: { $0.id == "hook_generator" }) else {
            return []
        }
        return [starterSkill]
    }

    private var shouldShowContextSection: Bool {
        note.sourceMetadata != nil
            || note.importStatus == .queued
            || note.importStatus == .processing
            || note.importStatus == .failed
            || note.tags.contains { $0.deletedAt == nil }
    }

    private func advanceFirstActionGuideAfterAISkillsIfReady() {
        guard !isChilloPresented,
              !viewModel.showAISkillTranslateSheet,
              viewModel.aiSkillPreview == nil, viewModel.pendingAISkillRecipe == nil,
              viewModel.queuedAISkill == nil, !viewModel.isProcessing,
              !viewModel.isAwaitingAIConsent else { return }
        firstActionGuide.markAISkillsFlowDismissed(in: note.id)
    }

    private func syncWorkspaceWithFirstActionGuide() {
        guard firstActionGuide.targetNoteID == note.id else { return }

        let page: NoteDetailWorkspacePage?
        switch firstActionGuide.stage {
        case .reviewTranscript, .tapCreateTab:
            page = .script
        case .tapAISkills, .waitingForAISkillsDismissal, .reviewAIReply:
            page = .create
        case .tapRecordTab:
            page = nil
        case .tapTeleprompter:
            page = .record
        default:
            page = nil
        }

        guard let page, workspacePage != page else { return }
        withAnimation(.easeInOut(duration: 0.2)) {
            workspacePage = page
        }
    }

    private func applyInPageSearchHighlight(index: Int) {
        let count = editorController.highlightSearchMatches(query: activeSearchQuery, activeIndex: index)
        searchMatchCount = count
        if count > 0 {
            currentSearchMatchIndex = ((index % count) + count) % count
        } else {
            currentSearchMatchIndex = 0
        }
    }

    private func stepSearchMatch(delta: Int) {
        guard searchMatchCount > 0 else { return }
        let nextIndex = ((currentSearchMatchIndex + delta) % searchMatchCount + searchMatchCount) % searchMatchCount
        applyInPageSearchHighlight(index: nextIndex)
    }

    private func dismissInPageSearch() {
        editorController.clearSearchHighlights()
        activeSearchQuery = ""
        searchMatchCount = 0
        currentSearchMatchIndex = 0
    }

}

#Preview {
    NoteDetailView(note: Note(content: "Hello", userId: "preview-user"))
        .environmentObject(SpeechRecognizer())
        .modelContainer(DataService.shared.container!)
        .environmentObject(SyncManager())
}

#if DEBUG
struct NoteDetailWorkspaceDesignPreview: View {
    @StateObject private var model = NoteDetailPreviewModel()

    var body: some View {
        NavigationStack {
            NoteDetailView(note: model.note, dependencies: model.dependencies,
                           firstActionGuide: model.guide,
                           initialWorkspace: model.guidePreview ? .script : (model.chatPreview ? .create : .script))
        }
        .modelContainer(model.container)
        .environmentObject(AuthService.shared)
        .environmentObject(SyncManager())
    }
}

@MainActor
private final class NoteDetailPreviewModel: ObservableObject {
    let note: Note
    let container: ModelContainer
    var dependencies = NoteDetailViewModel.Dependencies()
    let guide: FirstActionGuideService
    let guidePreview = ProcessInfo.processInfo.arguments.contains("-note-chat-guide-preview")
    let chatPreview = ProcessInfo.processInfo.arguments.contains("-note-chat-design-preview")

    init() {
        let previewContent = "Tier three countries tend to be the cheapest with the most purchasing power. If you want to optimize your budget, start with tier two and tier three countries and keep testing.\n\nToday's guest runs multiple apps, and one of them just reached more than $10,000 in the last month."
        let content = ProcessInfo.processInfo.arguments.contains("-note-detail-design-preview-long")
            ? Array(repeating: previewContent, count: 6).joined(separator: "\n\n")
            : previewContent
        let previewNote = Note(
            content: content,
            userId: "design-preview-user"
        )

        if ProcessInfo.processInfo.arguments.contains("-note-detail-design-preview-video") {
            previewNote.applySourceMetadata(
                NoteSourceMetadata(
                    url: "https://www.youtube.com/watch?v=preview",
                    title: "I Built a $10K/Month App With Only Apple Ads",
                    platformID: "youtube",
                    platformName: "YouTube",
                    host: "youtube.com",
                    authorName: "Arthur Spalanzani"
                )
            )
        }

        note = previewNote
        container = try! ModelContainer(for: Note.self, Tag.self, ChecklistItem.self,
            configurations: ModelConfiguration(isStoredInMemoryOnly: true))
        container.mainContext.insert(previewNote)
        guide = FirstActionGuideService(defaults: UserDefaults(suiteName: "guide-preview-" + UUID().uuidString)!)
        if guidePreview {
            guide.configure(userId: "preview", accountCreatedAt: Date())
            guide.registerSharedVideoImport(noteID: previewNote.id)
            guide.updateTargetImportStatus(.completed)
            guide.markImportedNoteOpened(previewNote.id)
        }
        if chatPreview {
            dependencies.ensureAIConsent = { true }
            dependencies.refreshCredits = {}
            dependencies.capture = { _, _ in }
            dependencies.generateAISkill = { _, _, _ in
                try await Task.sleep(for: .milliseconds(200))
                return "1. Great ideas rarely arrive on schedule.\n\n2. Capture the thought before it disappears.\n\n3. Shape it into a story later."
            }
        }
    }

}

#endif
