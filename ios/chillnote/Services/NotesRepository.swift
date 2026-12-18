import Foundation
import SwiftData

enum GlobalSearchSourceFilter: String, CaseIterable, Identifiable {
    case all
    case podcast
    case tiktok
    case youtube
    case instagram
    case notes

    var id: String { rawValue }

    var title: String {
        switch self {
        case .all:
            return L10n.text("search.filter.all")
        case .podcast:
            return L10n.text("search.filter.podcasts")
        case .tiktok:
            return "TikTok"
        case .youtube:
            return "YouTube"
        case .instagram:
            return "Instagram"
        case .notes:
            return L10n.text("search.filter.notes")
        }
    }

    func predicate(userId: String) -> Predicate<Note> {
        switch self {
        case .all:
            return #Predicate { $0.userId == userId && $0.deletedAt == nil }
        case .notes:
            return #Predicate {
                $0.userId == userId && $0.deletedAt == nil && ($0.sourceURL == nil || $0.sourceURL == "")
            }
        case .podcast, .tiktok, .youtube, .instagram:
            return #Predicate<Note> {
                $0.userId == userId && $0.deletedAt == nil && $0.sourceURL != nil && $0.sourceURL != ""
            }
        }
    }

    func matches(sourcePlatformID: String?, sourceURL: String?) -> Bool {
        switch self {
        case .all:
            return true
        case .notes:
            return sourceURL?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true
        case .podcast, .tiktok, .youtube, .instagram:
            let normalizedID = sourcePlatformID?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
            let target = rawValue
            if normalizedID == target || normalizedID == title.lowercased() {
                return true
            }
            if self == .podcast && normalizedID == "apple_podcasts" {
                return true
            }
            if self == .instagram && normalizedID == "instagram reels" {
                return true
            }
            if let sourceURL, let url = URL(string: sourceURL) {
                let resolved = NoteSourcePlatformResolver.platform(for: url).id.lowercased()
                if resolved == target || (self == .podcast && resolved == "apple_podcasts") {
                    return true
                }
            }
            return false
        }
    }
}

enum NotesFeedMode: Equatable {
    case active(section: NoteSection?)
    case trash

    var section: NoteSection? {
        guard case .active(let section) = self else { return nil }
        return section
    }
}

struct NotesPage {
    let items: [Note]
    let nextCursor: Int?
    let total: Int
}

enum NotesRepositoryError: LocalizedError, Equatable {
    case contextUnavailable

    var errorDescription: String? {
        switch self {
        case .contextUnavailable:
            return "The notes database is unavailable."
        }
    }
}

@MainActor
protocol NotesRepository {
    func fetchPage(userId: String, mode: NotesFeedMode, tagId: UUID?, cursor: Int?, limit: Int) async throws -> NotesPage
    func searchPage(userId: String, query: String, mode: NotesFeedMode, tagId: UUID?, cursor: Int?, limit: Int) async throws -> NotesPage
    func count(userId: String, mode: NotesFeedMode, tagId: UUID?, query: String?) async throws -> Int
    func fetchByIDs(userId: String, ids: [UUID]) async throws -> [Note]
}

@MainActor
final class SwiftDataNotesRepository: NotesRepository {
    private let contextProvider: () -> ModelContext?

    init(contextProvider: @escaping () -> ModelContext?) {
        self.contextProvider = contextProvider
    }

    func fetchPage(userId: String, mode: NotesFeedMode, tagId: UUID?, cursor: Int?, limit: Int) async throws -> NotesPage {
        guard let context = contextProvider() else {
            throw NotesRepositoryError.contextUnavailable
        }

        let startOffset = cursor ?? 0

        if let tagId {
            return try fetchPageWithTagFilter(
                context: context,
                userId: userId,
                mode: mode,
                tagId: tagId,
                startOffset: startOffset,
                limit: limit
            )
        }

        let total = try await count(userId: userId, mode: mode, tagId: nil, query: nil)
        guard total > startOffset else {
            return NotesPage(items: [], nextCursor: nil, total: total)
        }

        var descriptor = FetchDescriptor<Note>(sortBy: sortDescriptors())
        descriptor.fetchOffset = startOffset
        descriptor.fetchLimit = limit
        descriptor.predicate = basePredicate(userId: userId, mode: mode)

        let items = try context.fetch(descriptor)
        let nextOffset = startOffset + items.count
        return NotesPage(items: items, nextCursor: nextOffset < total ? nextOffset : nil, total: total)
    }

    func searchPage(userId: String, query: String, mode: NotesFeedMode, tagId: UUID?, cursor: Int?, limit: Int) async throws -> NotesPage {
        guard let context = contextProvider() else {
            throw NotesRepositoryError.contextUnavailable
        }

        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return try await fetchPage(userId: userId, mode: mode, tagId: tagId, cursor: cursor, limit: limit)
        }

        let includeDeleted = mode == .trash
        let startOffset = cursor ?? 0

        if FeatureFlags.useLocalFTSSearch, mode.section == nil {
            do {
                var collected: [Note] = []
                var searchOffset = startOffset
                let total = try await NotesSearchIndexer.shared.countMatches(userId: userId, query: trimmed, includeDeleted: includeDeleted)

                while collected.count < limit {
                    let chunkSize = limit - collected.count
                    let ids = try await NotesSearchIndexer.shared.searchNoteIDs(
                        userId: userId,
                        query: trimmed,
                        includeDeleted: includeDeleted,
                        offset: searchOffset,
                        limit: chunkSize
                    )
                    if ids.isEmpty {
                        break
                    }

                    let fetched = try await fetchByIDs(userId: userId, ids: ids)
                    let filtered: [Note]
                    if let tagId {
                        filtered = fetched.filter { note in
                            note.tags.contains(where: { $0.id == tagId })
                        }
                    } else {
                        filtered = fetched
                    }
                    collected.append(contentsOf: filtered)
                    searchOffset += ids.count

                    if ids.count < chunkSize {
                        break
                    }
                }

                let finalItems = Array(collected.prefix(limit))
                let nextCursor = searchOffset < max(total, startOffset + finalItems.count) ? searchOffset : nil
                return NotesPage(items: finalItems, nextCursor: nextCursor, total: max(total, finalItems.count))
            } catch {
                PerformanceTelemetry.mark("search.fts_failed", detail: error.localizedDescription)
            }
        }

        PerformanceTelemetry.mark("search.fts_fallback")
        return try fallbackSearchPage(context: context, userId: userId, query: trimmed, mode: mode, tagId: tagId, startOffset: startOffset, limit: limit)
    }

    func count(userId: String, mode: NotesFeedMode, tagId: UUID?, query: String?) async throws -> Int {
        guard let context = contextProvider() else {
            throw NotesRepositoryError.contextUnavailable
        }

        if let query, !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, FeatureFlags.useLocalFTSSearch, tagId == nil {
            do {
                return try await NotesSearchIndexer.shared.countMatches(
                    userId: userId,
                    query: query,
                    includeDeleted: mode == .trash
                )
            } catch {
                PerformanceTelemetry.mark("search.fts_count_failed", detail: error.localizedDescription)
            }
        }

        var descriptor = FetchDescriptor<Note>()
        descriptor.predicate = basePredicate(userId: userId, mode: mode)

        if tagId == nil, query == nil || query?.isEmpty == true {
            return try context.fetchCount(descriptor)
        }

        let notes = try context.fetch(descriptor)
        return notes.filter { note in
            let passesTag: Bool
            if let tagId {
                passesTag = note.tags.contains(where: { $0.id == tagId })
            } else {
                passesTag = true
            }

            let passesQuery: Bool
            if let query, !query.isEmpty {
                passesQuery = note.content.localizedCaseInsensitiveContains(query) || note.tags.contains { $0.name.localizedCaseInsensitiveContains(query) }
            } else {
                passesQuery = true
            }
            return passesTag && passesQuery
        }.count
    }

    func fetchByIDs(userId: String, ids: [UUID]) async throws -> [Note] {
        guard !ids.isEmpty else { return [] }
        guard let context = contextProvider() else {
            throw NotesRepositoryError.contextUnavailable
        }

        var descriptor = FetchDescriptor<Note>()
        descriptor.predicate = #Predicate<Note> { note in
            note.userId == userId && ids.contains(note.id)
        }

        let fetched = try context.fetch(descriptor)
        let map = Dictionary(uniqueKeysWithValues: fetched.map { ($0.id, $0) })
        return ids.compactMap { map[$0] }
    }

    // Keep only IDs for the result set. Load full transcript bodies as cards become visible.
    func globalMatchIDs(userId: String, query: String, filter: GlobalSearchSourceFilter) async throws -> [UUID] {
        guard let context = contextProvider() else { throw NotesRepositoryError.contextUnavailable }
        let mode = NotesFeedMode.active(section: nil)
        var descriptor = FetchDescriptor<Note>(sortBy: sortDescriptors())
        descriptor.predicate = filter.predicate(userId: userId)
        descriptor.propertiesToFetch = filter == .all || filter == .notes
            ? [\.id]
            : [\.id, \.sourcePlatformID, \.sourceURL]
        descriptor.fetchLimit = 250
        var eligible: [UUID] = []
        while true {
            try Task.checkCancellation()
            let batch = try context.fetch(descriptor)
            if filter == .all || filter == .notes {
                eligible.append(contentsOf: batch.map(\.id))
            } else {
                eligible.append(contentsOf: batch.compactMap { note in
                    filter.matches(sourcePlatformID: note.sourcePlatformID, sourceURL: note.sourceURL) ? note.id : nil
                })
            }
            if batch.count < 250 { break }
            descriptor.fetchOffset = (descriptor.fetchOffset ?? 0) + batch.count
            await Task.yield()
        }
        guard !query.isEmpty, !eligible.isEmpty else { return eligible }
        let allowed = Set(eligible)
        if FeatureFlags.useLocalFTSSearch {
            do {
                var ranked: [UUID] = []
                var offset = 0
                while true {
                    try Task.checkCancellation()
                    let ids = try await NotesSearchIndexer.shared.searchNoteIDs(
                        userId: userId, query: query, includeDeleted: false, offset: offset, limit: 250
                    )
                    ranked.append(contentsOf: ids.filter(allowed.contains))
                    if ids.count < 250 { return ranked }
                    offset += ids.count
                }
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                PerformanceTelemetry.mark("search.fts_failed", detail: error.localizedDescription)
            }
        }
        return try fallbackSearchPage(
            context: context, userId: userId, query: query, mode: mode, tagId: nil,
            startOffset: 0, limit: Int.max
        ).items.map(\.id).filter(allowed.contains)
    }

    private func fetchPageWithTagFilter(
        context: ModelContext,
        userId: String,
        mode: NotesFeedMode,
        tagId: UUID,
        startOffset: Int,
        limit: Int
    ) throws -> NotesPage {
        let tagDescriptor = FetchDescriptor<Tag>(predicate: #Predicate { $0.id == tagId })
        guard let tag = try context.fetch(tagDescriptor).first, tag.deletedAt == nil else {
            return NotesPage(items: [], nextCursor: nil, total: 0)
        }

        let filtered = filteredAndSortedNotes(for: tag, userId: userId, mode: mode)
        let total = filtered.count
        guard total > startOffset else {
            return NotesPage(items: [], nextCursor: nil, total: total)
        }

        let end = min(total, startOffset + limit)
        let page = Array(filtered[startOffset..<end])
        let nextCursor = end < total ? end : nil
        return NotesPage(items: page, nextCursor: nextCursor, total: total)
    }

    private func fallbackSearchPage(
        context: ModelContext,
        userId: String,
        query: String,
        mode: NotesFeedMode,
        tagId: UUID?,
        startOffset: Int,
        limit: Int
    ) throws -> NotesPage {
        var descriptor = FetchDescriptor<Note>(sortBy: sortDescriptors())
        descriptor.predicate = basePredicate(userId: userId, mode: mode)
        let notes = try context.fetch(descriptor)

        let filtered = notes.filter { note in
            let tagPass: Bool
            if let tagId {
                tagPass = note.tags.contains(where: { $0.id == tagId })
            } else {
                tagPass = true
            }

            let queryPass = note.content.localizedCaseInsensitiveContains(query) || note.tags.contains { $0.name.localizedCaseInsensitiveContains(query) }
            return tagPass && queryPass
        }

        let end = min(filtered.count, startOffset + limit)
        guard startOffset < end else {
            return NotesPage(items: [], nextCursor: nil, total: filtered.count)
        }

        let page = Array(filtered[startOffset..<end])
        let nextCursor = end < filtered.count ? end : nil
        return NotesPage(items: page, nextCursor: nextCursor, total: filtered.count)
    }

    private func basePredicate(userId: String, mode: NotesFeedMode) -> Predicate<Note> {
        switch mode {
        case .active(let section):
            if let section {
                let sectionRaw = section.rawValue
                if section == .inbox {
                    return #Predicate<Note> { note in
                        note.userId == userId && note.deletedAt == nil && (note.sectionRaw == nil || note.sectionRaw == sectionRaw)
                    }
                } else {
                    return #Predicate<Note> { note in
                        note.userId == userId && note.deletedAt == nil && note.sectionRaw == sectionRaw
                    }
                }
            }
            return #Predicate<Note> { note in
                note.userId == userId && note.deletedAt == nil
            }
        case .trash:
            return #Predicate<Note> { note in
                note.userId == userId && note.deletedAt != nil
            }
        }
    }

    private func sortDescriptors() -> [SortDescriptor<Note>] {
        [
            SortDescriptor(\Note.pinnedAt, order: .reverse),
            SortDescriptor(\Note.createdAt, order: .reverse),
            SortDescriptor(\Note.id, order: .reverse)
        ]
    }

    private func filteredAndSortedNotes(for tag: Tag, userId: String, mode: NotesFeedMode) -> [Note] {
        let filtered = tag.notes.filter { note in
            guard note.userId == userId else { return false }
            switch mode {
            case .active(let section):
                guard note.deletedAt == nil else { return false }
                guard let section else { return true }
                return note.section == section
            case .trash:
                return note.deletedAt != nil
            }
        }

        return filtered.sorted(by: isOrderedForFeed(_:_:))
    }

    private func isOrderedForFeed(_ lhs: Note, _ rhs: Note) -> Bool {
        let lhsPinned = lhs.pinnedAt?.timeIntervalSinceReferenceDate ?? -Double.greatestFiniteMagnitude
        let rhsPinned = rhs.pinnedAt?.timeIntervalSinceReferenceDate ?? -Double.greatestFiniteMagnitude
        if lhsPinned != rhsPinned {
            return lhsPinned > rhsPinned
        }

        if lhs.createdAt != rhs.createdAt {
            return lhs.createdAt > rhs.createdAt
        }

        return lhs.id.uuidString > rhs.id.uuidString
    }
}
