import SwiftUI
import SwiftData

struct SearchMatchNoteRoute: Hashable {
    let note: Note
    let searchQuery: String
}

struct HomeSearchTabView: View {
    @Environment(\.modelContext) private var modelContext
    @EnvironmentObject private var authService: AuthService
    @EnvironmentObject private var syncManager: SyncManager
    var availableTags: [Tag] = []
    var onSelectTag: ((Tag) -> Void)? = nil
    var onClose: () -> Void
    let onOpenMatch: (Note, String) -> Void

    @State private var query = ""
    @State private var selectedFilter: GlobalSearchSourceFilter = .all
    @State private var results: [Note] = []
    @State private var recentNotes: [Note] = []
    @State private var isLoading = false
    @State private var hasSearched = false
    @State private var searchTask: Task<Void, Never>?
    @State private var renamingTag: Tag?
    @State private var renameTagText = ""
    @State private var deletingTag: Tag?
    @FocusState private var isQueryFocused: Bool

    @State private var matchingIDs: [UUID] = []
    @State private var loadedCount = 0

    var body: some View {
        VStack(spacing: 0) {
            searchHeader

            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)

                    if trimmed.isEmpty && selectedFilter == .all {
                        zeroQueryContent
                    } else if isLoading && results.isEmpty {
                        ProgressView()
                            .tint(.cobaltGlass)
                            .frame(maxWidth: .infinity)
                            .padding(.top, 48)
                    } else if results.isEmpty && hasSearched {
                        emptyResultState
                    } else {
                        Text(L10n.text("search.global.result_count", matchingIDs.count))
                            .font(.chillCaption.weight(.semibold))
                            .foregroundColor(.textSub)
                            .padding(.horizontal, 4)

                        LazyVStack(spacing: 12) {
                            ForEach(results) { note in
                                searchResultCard(note: note, query: trimmed)
                            }
                            if loadedCount < matchingIDs.count {
                                ProgressView()
                                    .tint(.cobaltGlass)
                                    .task(id: loadedCount) { await loadNextPage() }
                            }
                        }
                    }
                }
                .padding(.horizontal, 20)
                .padding(.top, 8)
                .padding(.bottom, 40)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .background(Color.bgPrimary.ignoresSafeArea())
        .task(id: authService.currentUserId) {
            await loadRecentNotes()
        }
        .onAppear {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
                isQueryFocused = true
            }
        }
        .onChange(of: query) { _, newValue in
            scheduleSearch(newValue)
        }
        .onChange(of: selectedFilter) { _, _ in
            scheduleSearch(query, delayNanoseconds: 0)
        }
    }

    private var searchHeader: some View {
        VStack(spacing: 12) {
            HStack(spacing: 10) {
                HStack(spacing: 9) {
                    Image(systemName: "magnifyingglass")
                        .foregroundColor(.textSub)
                        .font(.system(size: 15, weight: .semibold))

                    TextField(L10n.text("search.global.placeholder"), text: $query)
                        .font(.bodyMedium)
                        .foregroundColor(.textMain)
                        .focused($isQueryFocused)
                        .submitLabel(.search)

                    if !query.isEmpty {
                        Button {
                            query = ""
                            results = []
                            hasSearched = false
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .foregroundColor(.textTertiary)
                                .font(.system(size: 16))
                        }
                    }
                }
                .padding(.horizontal, 14)
                .frame(height: 42)
                .liquidGlassSurface(in: Capsule(), interactive: true)

                LiquidGlassCircleButton(
                    systemImage: "xmark",
                    size: 40,
                    iconSize: 15,
                    iconWeight: .semibold,
                    accessibilityLabel: L10n.text("common.close"),
                    action: {
                        isQueryFocused = false
                        onClose()
                    }
                )
            }
            .padding(.horizontal, 20)
            .padding(.top, 12)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(GlobalSearchSourceFilter.allCases) { filter in
                        let isSelected = selectedFilter == filter
                        Button {
                            AppInteractionFeedback.selectionChanged()
                            selectedFilter = filter
                        } label: {
                            Text(filter.title)
                                .font(.system(size: 13, weight: isSelected ? .semibold : .medium))
                                .foregroundColor(isSelected ? .white : .textSub)
                                .padding(.horizontal, 13)
                                .padding(.vertical, 7)
                                .background {
                                    if isSelected {
                                        Capsule(style: .continuous)
                                            .fill(Color.cobaltGlass)
                                    } else {
                                        Capsule(style: .continuous)
                                            .fill(Color.white.opacity(0.62))
                                            .overlay(
                                                Capsule(style: .continuous)
                                                    .strokeBorder(Color.white.opacity(0.85), lineWidth: 0.75)
                                            )
                                    }
                                }
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 2)
            }
        }
        .padding(.bottom, 8)
        .background(Color.bgPrimary)
    }

    @ViewBuilder
    private var zeroQueryContent: some View {
        if !availableTags.isEmpty, let onSelectTag {
            VStack(alignment: .leading, spacing: 8) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(availableTags.prefix(20)) { tag in
                            Button {
                                isQueryFocused = false
                                onSelectTag(tag)
                            } label: {
                                Text(verbatim: "#\(tag.name)")
                                    .font(.chillCaption.weight(.semibold))
                                    .foregroundColor(tag.labelColor)
                                    .padding(.horizontal, 11)
                                    .padding(.vertical, 6)
                                    .background(tag.badgeBackgroundColor, in: Capsule())
                            }
                            .buttonStyle(.plain)
                            .contextMenu {
                                Button {
                                    renamingTag = tag
                                    renameTagText = tag.name
                                } label: {
                                    Label(L10n.text("tag.action.rename"), systemImage: "pencil")
                                }
                                Button(role: .destructive) {
                                    deletingTag = tag
                                } label: {
                                    Label(L10n.text("common.delete"), systemImage: "trash")
                                }
                            }
                        }
                    }
                }
            }
            .padding(.bottom, 4)
            .alert(
                L10n.text("tag.rename.title"),
                isPresented: Binding(
                    get: { renamingTag != nil },
                    set: { if !$0 { renamingTag = nil } }
                )
            ) {
                TextField(L10n.text("tag.rename.placeholder"), text: $renameTagText)
                Button(L10n.text("common.cancel"), role: .cancel) {
                    renamingTag = nil
                }
                Button(L10n.text("common.save")) {
                    if let tag = renamingTag {
                        renameTag(tag, to: renameTagText)
                    }
                    renamingTag = nil
                }
            }
            .alert(
                L10n.text("tag.delete.confirm.title"),
                isPresented: Binding(
                    get: { deletingTag != nil },
                    set: { if !$0 { deletingTag = nil } }
                )
            ) {
                Button(L10n.text("common.cancel"), role: .cancel) {
                    deletingTag = nil
                }
                Button(L10n.text("common.delete"), role: .destructive) {
                    if let tag = deletingTag {
                        deleteTag(tag)
                    }
                    deletingTag = nil
                }
            } message: {
                Text(L10n.text("tag.delete.confirm.message", deletingTag?.name ?? ""))
            }
        }

        if !recentNotes.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                Text(L10n.text("search.global.recent"))
                    .font(.system(size: 12, weight: .semibold))
                    .textCase(.uppercase)
                    .tracking(0.5)
                    .foregroundColor(.textTertiary)
                    .padding(.horizontal, 4)

                VStack(spacing: 0) {
                    ForEach(Array(recentNotes.enumerated()), id: \.element.id) { index, note in
                        if index > 0 {
                            Divider()
                                .overlay(Color.borderSubtle.opacity(0.75))
                                .padding(.leading, 16)
                        }
                        recentNoteRow(note)
                    }
                }
                .editorialCardSurface(cornerRadius: 20)
            }
        }
    }

    private func recentNoteRow(_ note: Note) -> some View {
        Button {
            isQueryFocused = false
            onOpenMatch(note, "")
        } label: {
            VStack(alignment: .leading, spacing: 6) {
                Text(verbatim: noteHeadline(note))
                    .font(.system(size: 14.5, weight: .medium))
                    .foregroundColor(.textMain)
                    .lineLimit(1)

                HStack(spacing: 6) {
                    if let source = note.sourceMetadata {
                        Text(source.authorDisplayName ?? source.platformName)
                            .font(.chillCaption)
                            .foregroundColor(.textSub)
                            .lineLimit(1)
                    } else {
                        Text(note.createdAt.relativeFormatted())
                            .font(.chillCaption)
                            .foregroundColor(.textSub)
                    }

                    Spacer(minLength: 8)

                    Text(verbatim: note.section.title)
                        .font(.system(size: 12, weight: .medium))
                        .foregroundColor(.textTertiary)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 13)
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var emptyResultState: some View {
        VStack(spacing: 6) {
            Text(L10n.text("search.global.no_results.title"))
                .font(.headline)
                .foregroundColor(.textMain)

            Text(L10n.text("search.global.no_results.message"))
                .font(.subheadline)
                .foregroundColor(.textSub)
                .multilineTextAlignment(.center)
        }
        .padding(.vertical, 56)
        .frame(maxWidth: .infinity)
    }

    private func searchResultCard(note: Note, query: String) -> some View {
        let preview = SearchHighlightFormatter.makePreviewText(
            content: note.displayText,
            query: query
        )
        let highlighted = SearchHighlightFormatter.makeHighlightedText(
            text: preview,
            query: query,
            baseColor: .textMain,
            highlightColor: .cobaltGlassDeep,
            highlightBackground: Color.cobaltGlass.opacity(0.14),
            highlightFont: .bodyMedium.weight(.semibold)
        )

        return Button {
            isQueryFocused = false
            onOpenMatch(note, query)
        } label: {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    if let source = note.sourceMetadata {
                        Text(source.authorDisplayName ?? source.platformName)
                            .font(.chillCaption.weight(.semibold))
                            .foregroundColor(.textSub)
                            .lineLimit(1)
                    } else {
                        Text(note.createdAt.relativeFormatted())
                            .font(.chillCaption)
                            .foregroundColor(.textSub)
                    }

                    Spacer(minLength: 8)

                    Text(verbatim: note.section.title)
                        .font(.system(size: 12, weight: .medium))
                        .foregroundColor(.textTertiary)
                }

                Text(highlighted)
                    .font(.bodyMedium)
                    .lineLimit(4)
                    .multilineTextAlignment(.leading)

                if let source = note.sourceMetadata {
                    NoteSourceCard(source: source, compact: true, showsTrailingArrow: false)
                        .allowsHitTesting(false)
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .editorialCardSurface(cornerRadius: 18)
        }
        .buttonStyle(.plain)
    }

    private func noteHeadline(_ note: Note) -> String {
        let lines = note.displayText
            .split(whereSeparator: \.isNewline)
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        if let first = lines.first {
            return first
        }
        return note.sourceMetadata?.title ?? note.createdAt.relativeFormatted()
    }

    private func renameTag(_ tag: Tag, to newName: String) {
        let trimmed = newName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed != tag.name else { return }
        tag.name = trimmed
        tag.updatedAt = Date()
        try? modelContext.save()
        Task { _ = await syncManager.syncNow(context: modelContext) }
    }

    private func deleteTag(_ tag: Tag) {
        let now = Date()
        for note in tag.notes {
            note.tags.removeAll { $0.id == tag.id }
            note.updatedAt = now
        }
        tag.deletedAt = now
        tag.updatedAt = now
        try? modelContext.save()
        Task { _ = await syncManager.syncNow(context: modelContext) }
    }

    @MainActor
    private func loadRecentNotes() async {
        guard let userId = authService.currentUserId else {
            recentNotes = []
            return
        }
        var descriptor = FetchDescriptor<Note>(
            predicate: #Predicate { $0.userId == userId && $0.deletedAt == nil },
            sortBy: [SortDescriptor(\Note.createdAt, order: .reverse)]
        )
        descriptor.fetchLimit = 20
        let fetched = (try? modelContext.fetch(descriptor)) ?? []
        recentNotes = Array(fetched.filter { !$0.isEmptyNote }.prefix(5))
    }

    private func scheduleSearch(_ text: String, delayNanoseconds: UInt64 = 180_000_000) {
        searchTask?.cancel()
        results = []
        matchingIDs = []
        loadedCount = 0
        hasSearched = false
        isLoading = true
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty || selectedFilter != .all else {
            results = []
            hasSearched = false
            isLoading = false
            return
        }

        searchTask = Task {
            if delayNanoseconds > 0 {
                try? await Task.sleep(nanoseconds: delayNanoseconds)
            }
            guard !Task.isCancelled else { return }
            await performSearch(query: trimmed)
        }
    }

    @MainActor
    private func performSearch(query: String) async {
        guard let userId = authService.currentUserId else {
            results = []
            isLoading = false
            return
        }
        let repo = SwiftDataNotesRepository(contextProvider: { modelContext })
        do {
            let ids = try await repo.globalMatchIDs(userId: userId, query: query, filter: selectedFilter)
            guard !Task.isCancelled, userId == authService.currentUserId else { return }
            matchingIDs = ids
            await loadNextPage()
        } catch {
            guard !Task.isCancelled else { return }
            results = []
        }
        guard !Task.isCancelled else { return }
        isLoading = false
        hasSearched = true
    }

    @MainActor
    private func loadNextPage() async {
        guard let userId = authService.currentUserId else { return }
        let offset = loadedCount
        let ids = Array(matchingIDs.dropFirst(offset).prefix(50))
        guard !ids.isEmpty else { return }
        let repo = SwiftDataNotesRepository(contextProvider: { modelContext })
        do {
            let page = try await repo.fetchByIDs(userId: userId, ids: ids)
            guard !Task.isCancelled, offset == loadedCount, userId == authService.currentUserId else { return }
            results.append(contentsOf: page.filter { $0.deletedAt == nil })
            loadedCount += ids.count
        } catch {
            if !Task.isCancelled { loadedCount = matchingIDs.count }
        }
    }
}
