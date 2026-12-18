import SwiftUI
import SwiftData
import UIKit

struct ChilloRoute: Hashable { }

struct ChilloNoteContext {
    let id: String
    let title: String

    init(_ note: Note) {
        id = note.id.uuidString.lowercased()
        title = note.sourceMetadata?.title
            ?? note.displayText.split(whereSeparator: \.isNewline).first.map { String($0.prefix(120)) }
            ?? L10n.text("note_detail.workspace.tab.note")
    }
}

private struct ChilloPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .scaleEffect(configuration.isPressed ? 0.9 : 1)
            .animation(.spring(response: 0.22, dampingFraction: 0.65), value: configuration.isPressed)
    }
}

struct ChilloView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var modelContext
    @EnvironmentObject private var authService: AuthService
    @EnvironmentObject private var syncManager: SyncManager
    @StateObject private var store: ChilloStore
    private let contextNote: ChilloNoteContext?
    private let showsBackButton: Bool
    private let bottomTabBarClearance: CGFloat
    private let onComposerFocusChange: ((Bool) -> Void)?
    @State private var contextTitle: String?
    @State private var sheet: Sheet?
    @State private var note: Note?
    @State private var deleteID: String?
    @State private var showSubscription = false
    @FocusState private var focused: Bool
    init(
        contextNote: ChilloNoteContext? = nil,
        showsBackButton: Bool = true,
        bottomTabBarClearance: CGFloat = 0,
        onComposerFocusChange: ((Bool) -> Void)? = nil
    ) {
        self.contextNote = contextNote
        self.showsBackButton = showsBackButton
        self.bottomTabBarClearance = bottomTabBarClearance
        self.onComposerFocusChange = onComposerFocusChange
        _store = StateObject(wrappedValue: ChilloStore(contextNoteID: contextNote?.id))
        _contextTitle = State(initialValue: contextNote?.title)
        #if DEBUG
        isLocalPreview = contextNote != nil && ProcessInfo.processInfo.arguments.contains("-note-detail-design-preview")
        #endif
    }

    #if DEBUG
    private var isLocalPreview = false

    fileprivate init(screenshotStore: ChilloStore) {
        contextNote = nil
        showsBackButton = true
        bottomTabBarClearance = 0
        onComposerFocusChange = nil
        _store = StateObject(wrappedValue: screenshotStore)
        isLocalPreview = true
    }
    #endif
    private enum Sheet: Identifiable {
        case history, sources(ChilloTurn)
        var id: String {
            switch self { case .history: return "history"; case .sources(let turn): return turn.id }
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            header
            messages
        }
        .background(Color.bgPrimary.ignoresSafeArea())
        .foregroundStyle(Color.textMain)
        .tint(.cobaltGlass)
        .preferredColorScheme(.light)
        .navigationBarHidden(true)
        .safeAreaInset(edge: .bottom, spacing: 0) { composer }
        .onChange(of: focused) { _, isFocused in
            onComposerFocusChange?(isFocused)
        }
        .onDisappear {
            onComposerFocusChange?(false)
        }
        .task(id: authService.confirmedUserId) {
            #if DEBUG
            guard !isLocalPreview else { return }
            #endif
            guard authService.confirmedUserId != nil else { return }
            await store.load()
            guard !Task.isCancelled else { return }
            if let id = store.conversationID { await store.open(id) }
            guard !Task.isCancelled else { return }
            if contextNote == nil {
                _ = await syncManager.syncNow(context: modelContext)
            }
            guard !Task.isCancelled else { return }
            await store.poll()
        }
        .onChange(of: store.pinnedIds, initial: true) { _, ids in
            contextTitle = ids.first.map(titleForContextNote)
        }
        .onChange(of: authService.currentUserId) { _, _ in
            #if DEBUG
            guard !isLocalPreview else { return }
            #endif
            dismiss()
        }
        .onChange(of: store.creditPromptEventID) { _, eventID in
            guard eventID != nil else { return }
            InsufficientCreditsPromptManager.shared.present(trigger: .aiSkill) {
                showSubscription = true
            }
        }
        .sheet(isPresented: $showSubscription) {
            SubscriptionView()
        }
        .sheet(item: $sheet) { destination in
            NavigationStack {
                sheetContent(destination)
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) {
                            Button(L10n.text("common.close")) { sheet = nil }
                        }
                    }
            }
            .presentationDragIndicator(.visible)
            .presentationDetents([.medium, .large])
        }
        .navigationDestination(item: $note) { note in NoteDetailView(note: note) }
        .alert(L10n.text("chillo.delete.title"), isPresented: Binding(get: { deleteID != nil }, set: { if !$0 { deleteID = nil } })) {
            Button(L10n.text("common.cancel"), role: .cancel) { deleteID = nil }
            Button(L10n.text("common.delete"), role: .destructive) {
                if let id = deleteID { Task { await store.remove(id) } }
                deleteID = nil
            }
        } message: { Text(L10n.text("chillo.delete.body")) }
    }

    private var header: some View {
        HStack(spacing: 12) {
            if showsBackButton {
                LiquidGlassCircleButton(
                    systemImage: "chevron.left",
                    size: 38,
                    iconSize: 16,
                    iconWeight: .semibold,
                    accessibilityLabel: L10n.text("common.back"),
                    action: { dismiss() }
                )

                Spacer()

                Button { focused = false; sheet = .history } label: {
                    HStack(spacing: 5) {
                        Text(L10n.text("chillo.title"))
                            .font(.system(size: 19, weight: .semibold))
                            .foregroundColor(.textMain)
                        Image(systemName: "chevron.down")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(.secondary)
                    }
                    .frame(minHeight: 40)
                }
                .accessibilityLabel(L10n.text("chillo.history"))

                Spacer()

                LiquidGlassCircleButton(
                    systemImage: "square.and.pencil",
                    size: 38,
                    iconSize: 16,
                    iconWeight: .medium,
                    accessibilityLabel: L10n.text("chillo.new"),
                    action: { store.newConversation() }
                )
                .disabled(store.busy)
            } else {
                Text(L10n.text("chillo.title"))
                    .font(.system(size: 26, weight: .bold, design: .default))
                    .tracking(-0.5)
                    .foregroundColor(.textMain)

                Spacer()

                chilloActionPill
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 12)
        .padding(.bottom, 8)
    }

    @ViewBuilder
    private var chilloActionPill: some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            GlassEffectContainer(spacing: 8) {
                HStack(spacing: 8) {
                    LiquidGlassCircleButton(
                        systemImage: "clock",
                        size: 38,
                        iconSize: 16,
                        iconWeight: .medium,
                        accessibilityLabel: L10n.text("chillo.history"),
                        action: {
                            focused = false
                            sheet = .history
                        }
                    )

                    LiquidGlassCircleButton(
                        systemImage: "square.and.pencil",
                        size: 38,
                        iconSize: 16,
                        iconWeight: .medium,
                        accessibilityLabel: L10n.text("chillo.new"),
                        action: { store.newConversation() }
                    )
                    .disabled(store.busy)
                }
            }
        } else {
            legacyChilloActionPill
        }
        #else
        legacyChilloActionPill
        #endif
    }

    private var legacyChilloActionPill: some View {
        HStack(spacing: 2) {
            Button {
                focused = false
                sheet = .history
            } label: {
                Image(systemName: "clock")
                    .font(.system(size: 16, weight: .medium))
                    .foregroundColor(.textMain)
                    .frame(width: 36, height: 32)
                    .contentShape(Circle())
            }
            .accessibilityLabel(L10n.text("chillo.history"))

            Rectangle()
                .fill(Color.black.opacity(0.08))
                .frame(width: 1, height: 16)

            Button {
                store.newConversation()
            } label: {
                Image(systemName: "square.and.pencil")
                    .font(.system(size: 16, weight: .medium))
                    .foregroundColor(.textMain)
                    .frame(width: 36, height: 32)
                    .contentShape(Circle())
            }
            .disabled(store.busy)
            .accessibilityLabel(L10n.text("chillo.new"))
        }
        .padding(.horizontal, 4)
        .frame(height: 38)
        .liquidGlassSurface(in: Capsule(), interactive: true)
    }

    private var messages: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 28) {
                    if store.turns.isEmpty && store.submittingMessage == nil { emptyState }
                    if store.olderCursor != nil {
                        Button(L10n.text("chillo.more")) { Task { await store.loadOlder() } }
                    }
                    ForEach(store.turns) { turn in
                        turnView(turn).id(turn.id)
                    }
                    if let message = store.submittingMessage {
                        VStack(alignment: .leading, spacing: 16) {
                            HStack {
                                Spacer(minLength: 44)
                                Text(message).font(.system(size: 15.5)).lineSpacing(4)
                                    .foregroundStyle(.white)
                                    .padding(.horizontal, 16).padding(.vertical, 12)
                                    .background(Color.cobaltGlass, in: RoundedRectangle(cornerRadius: 21, style: .continuous))
                            }
                            ProgressView().tint(.cobaltGlass).frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .id("submitting")
                    }
                    if let error = store.error {
                        VStack(alignment: .leading, spacing: 8) {
                            Text(error).font(.footnote).foregroundStyle(.secondary)
                            Button(L10n.text("chillo.retry")) {
                                retryAfterError()
                            }
                            .font(.footnote)
                        }
                    }
                    Color.clear.frame(height: 1).id("bottom")
                }
                .padding(.horizontal, 22).padding(.vertical, 26)
            }
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: store.turns.last?.id) { _, _ in withAnimation { proxy.scrollTo("bottom", anchor: .bottom) } }
            .onChange(of: store.submittingMessage) { _, message in
                if message != nil { withAnimation(.easeOut(duration: 0.2)) { proxy.scrollTo("submitting", anchor: .bottom) } }
            }
            .onChange(of: store.turns.last?.status) { _, _ in
                if store.turns.last?.status == "completed", let id = store.turns.last?.id { withAnimation { proxy.scrollTo(id, anchor: .top) } }
            }
        }
    }

    private var emptyState: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text(L10n.text(store.pinnedIds.isEmpty ? "chillo.empty.title" : "chillo.context.title"))
                .font(.system(size: 24, weight: .semibold))
            if store.pinnedIds.isEmpty {
                Text(L10n.text("chillo.empty.body")).font(.system(size: 15)).foregroundStyle(.secondary).lineSpacing(4)
                ForEach(["chillo.suggestion.ideas", "chillo.suggestion.connect"], id: \.self) { key in
                    Button { store.input = L10n.text(key); focused = true } label: {
                        Text(L10n.text(key))
                            .font(.system(size: 14, weight: .medium))
                            .multilineTextAlignment(.leading)
                            .foregroundStyle(Color.textMain)
                            .padding(.horizontal, 15)
                            .padding(.vertical, 11)
                            .background(Color.bgSecondary, in: Capsule())
                            .overlay(
                                Capsule()
                                    .strokeBorder(Color.borderSubtle, lineWidth: 1)
                            )
                    }
                    .buttonStyle(.plain)
                }
            }
        }.padding(.top, 68).padding(.bottom, 24)
    }

    private func turnView(_ turn: ChilloTurn) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack {
                Spacer(minLength: 44)
                Text(turn.request).font(.system(size: 15.5)).lineSpacing(4)
                    .foregroundStyle(.white)
                    .padding(.horizontal, 16).padding(.vertical, 12)
                    .background(Color.cobaltGlass, in: RoundedRectangle(cornerRadius: 21, style: .continuous))
                    .textSelection(.enabled)
            }
            if turn.isActive {
                HStack(spacing: 10) { ProgressView(); Text(L10n.text("chillo.working")).font(.subheadline).foregroundStyle(.secondary) }
            } else if turn.sourcesChanged {
                Text(L10n.text("chillo.sources.changed")).font(.subheadline).foregroundStyle(.secondary)
            } else if !turn.answer.isEmpty {
                ChilloAnswerText(answer: turn.answer)
                HStack(spacing: 20) {
                    if !turn.sources.isEmpty {
                        Button { sheet = .sources(turn) } label: {
                            Label(L10n.text("chillo.sources.count", Int64(Set(turn.sources.map(\.noteId)).count)), systemImage: "doc.text")
                        }.font(.footnote)
                    }
                    Spacer(minLength: 0)
                    Button { UIPasteboard.general.string = ChilloCitationRenderer.plainAnswer(turn.answer) } label: { Image(systemName: "doc.on.doc") }
                        .accessibilityLabel(L10n.text("chillo.copy"))
                    Button { Task { if let id = await store.action("draft", turn: turn) { await openNote(id) } } } label: {
                        Image(systemName: turn.draftNoteId == nil ? "square.and.arrow.down" : "checkmark")
                    }.disabled(store.busy).accessibilityLabel(L10n.text(turn.draftNoteId == nil ? "chillo.save" : "chillo.open.draft"))
                }.font(.system(size: 16)).foregroundStyle(.secondary)
            } else {
                Text(turn.status == "cancelled" ? L10n.text("chillo.stopped") : ChilloStore.errorText(turn.errorCode)).font(.subheadline).foregroundStyle(.secondary)
                if turn.id == store.turns.last?.id {
                    Button(L10n.text("chillo.retry")) { Task { _ = await store.action("retry", turn: turn) } }.disabled(store.busy)
                }
            }
        }
    }

    private var composer: some View {
        let canSend = !store.busy && (store.generating || (!store.input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && store.input.count <= 16000))
        return VStack(alignment: .leading, spacing: 6) {
            if let contextTitle {
                Label {
                    Text(verbatim: contextTitle).lineLimit(1)
                } icon: {
                    Image(systemName: "doc.text")
                }
                .font(.footnote.weight(.medium))
                .foregroundStyle(Color.cobaltGlassDeep)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(Color.cobaltGlass.opacity(0.10), in: Capsule())
                .padding(.horizontal, 18)
            }

            HStack(alignment: .bottom, spacing: 8) {
                TextField(L10n.text("chillo.placeholder"), text: composerInput(for: store.composerRevision), axis: .vertical)
                    .lineLimit(1...6)
                    .font(.system(size: 15.5))
                    .foregroundStyle(Color.textMain)
                    .focused($focused)
                    .id(store.composerRevision)
                    .padding(.vertical, 10)
                    .padding(.leading, 12)

                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    if let turn = store.turns.last, turn.isActive { Task { _ = await store.action("cancel", turn: turn) } }
                    else { Task { await store.send(prepareContext: syncContextNote) } }
                } label: {
                    Image(systemName: store.generating ? "stop.fill" : "arrow.up")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(width: 36, height: 36)
                        .liquidGlassTinted(.cobaltGlass, in: Circle(), interactive: true)
                        .frame(width: 40, height: 40)
                }
                .buttonStyle(ChilloPressStyle())
                .disabled(!canSend)
                .opacity((store.input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !store.generating) ? 0.35 : 1)
                .accessibilityLabel(L10n.text(store.generating ? "chillo.stop" : "chillo.send"))
            }
            .padding(.horizontal, 6)
            .padding(.vertical, 4)
            .liquidGlassSurface(in: RoundedRectangle(cornerRadius: 26, style: .continuous), interactive: true)
            .padding(.horizontal, 16)
            .padding(.top, 4)
            .padding(.bottom, focused ? 10 : (bottomTabBarClearance > 0 ? bottomTabBarClearance : 10))
            .animation(.spring(response: 0.3, dampingFraction: 0.85), value: focused)
        }
    }

    private func retryAfterError() {
        Task {
            if store.submissionFailed && !store.input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                await store.send(prepareContext: syncContextNote)
            } else {
                await store.load(force: true, showErrorOnFailure: true)
                await store.reload()
            }
        }
    }

    private func syncContextNote(_ id: String) async throws {
        guard let userID = authService.confirmedUserId else {
            throw ChilloService.Failure(code: "CONTEXT_SYNC_FAILED")
        }
        let deadline = ContinuousClock.now + .seconds(30)
        while syncManager.isSyncing && ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(150))
        }
        guard authService.confirmedUserId == userID, !syncManager.isSyncing,
              await syncManager.syncNow(context: modelContext),
              authService.confirmedUserId == userID, let note = localNote(id), !note.isEmptyNote else {
            throw ChilloService.Failure(code: "CONTEXT_SYNC_FAILED")
        }
    }

    private func titleForContextNote(_ id: String) -> String {
        if let contextNote, contextNote.id == id.lowercased() { return contextNote.title }
        return localNote(id).map { ChilloNoteContext($0).title } ?? L10n.text("note_detail.workspace.tab.note")
    }

    private func composerInput(for revision: Int) -> Binding<String> {
        Binding(
            get: { store.input },
            set: { store.updateComposerInput($0, revision: revision) }
        )
    }

    @ViewBuilder private func sheetContent(_ destination: Sheet) -> some View {
        switch destination {
        case .history:
            List {
                ForEach(store.history) { conversation in
                    Button(conversation.title.isEmpty ? L10n.text("chillo.new") : conversation.title) {
                        sheet = nil; Task { await store.open(conversation.id) }
                    }.foregroundStyle(.primary)
                    .swipeActions { Button(role: .destructive) { deleteID = conversation.id } label: { Label(L10n.text("common.delete"), systemImage: "trash") } }
                }
                if store.historyCursor != nil { Button(L10n.text("chillo.more")) { Task { await store.moreHistory() } } }
            }.navigationTitle(L10n.text("chillo.history")).navigationBarTitleDisplayMode(.inline)
        case .sources(let turn):
            List(uniqueChilloSources(turn.sources)) { source in
                VStack(alignment: .leading, spacing: 10) {
                    Button { sheet = nil; Task { await openNote(source.noteId) } } label: {
                        Text(verbatim: source.title).font(.headline)
                    }.disabled(source.availability == "unavailable")
                    Text(source.availability == "active" ? source.excerpt : L10n.text("chillo.sources.changed"))
                        .font(.subheadline).foregroundStyle(.secondary).textSelection(.enabled)
                    Button(L10n.text("chillo.exclude")) { Task { await store.exclude(source); sheet = nil } }.font(.footnote).disabled(store.generating)
                }.padding(.vertical, 8)
            }.navigationTitle(L10n.text("chillo.sources")).navigationBarTitleDisplayMode(.inline)
        }
    }

    private func openNote(_ id: String) async {
        #if DEBUG
        guard !isLocalPreview else { return }
        #endif
        guard UUID(uuidString: id) != nil, authService.currentUserId != nil else { return }
        _ = await syncManager.syncNow(context: modelContext)
        if let found = localNote(id) { note = found }
        else { store.error = L10n.text("chillo.note.unavailable") }
    }

    private func localNote(_ id: String) -> Note? {
        guard let uuid = UUID(uuidString: id), let userID = authService.currentUserId else { return nil }
        let descriptor = FetchDescriptor<Note>(predicate: #Predicate { $0.id == uuid && $0.userId == userID && $0.deletedAt == nil })
        return try? modelContext.fetch(descriptor).first
    }
}

#if DEBUG
@MainActor
struct ChilloStoreScreenshotPreview: View {
    @StateObject private var store = ChilloStore.storeScreenshotFixture()

    var body: some View {
        ChilloView(screenshotStore: store)
    }
}
#endif

struct ChilloAnswerText: View {
    let answer: String
    var removesCitations = true
    var body: some View {
        Text(rendered).font(.system(size: 16)).lineSpacing(6).textSelection(.enabled)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
    private var rendered: AttributedString {
        AttributedString(ChilloCitationRenderer.richText(removesCitations ? ChilloCitationRenderer.plainAnswer(answer) : answer))
    }
}

enum ChilloCitationRenderer {
    static func plainAnswer(_ answer: String) -> String {
        let normalized = answer.replacingOccurrences(
            of: #"\[(\d+)\]\(\s*chillo-source:\/\/\d+\s*\)"#,
            with: "[$1]",
            options: .regularExpression
        )
        return normalized.replacingOccurrences(
            of: #"[ \t]*\[\s*\d+(?:\s*,\s*\d+)*\s*\]"#,
            with: "",
            options: .regularExpression
        )
        .replacingOccurrences(of: #"[ \t]+([,.;:!?])"#, with: "$1", options: .regularExpression)
        .replacingOccurrences(of: #"[ \t]{2,}"#, with: " ", options: .regularExpression)
        .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func render(answer: String) -> NSAttributedString {
        richText(plainAnswer(answer))
    }

    /// Shared display conversion for library chat and the note's Create conversation.
    /// Keep the original answer untouched for saving and copying.
    static func richText(_ answer: String) -> NSAttributedString {
        let normalized = answer
            .replacingOccurrences(of: #"(?m)^([ \t]*)#{4,6}[ \t]+"#, with: "$1### ", options: .regularExpression)
            .replacingOccurrences(of: #"(?m)^([ \t]*)\+[ \t]+"#, with: "$1- ", options: .regularExpression)
        return RichTextConverter.markdownToAttributedString(
            normalized,
            baseFont: .systemFont(ofSize: 16),
            textColor: .black
        )
    }
}

func uniqueChilloSources(_ sources: [ChilloSource]) -> [ChilloSource] {
    var seen = Set<String>()
    return sources.filter { source in
        seen.insert(source.noteId).inserted
    }
}
