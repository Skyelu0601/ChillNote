import Foundation

struct ChilloSource: Decodable, Identifiable {
    let number: Int
    let noteId: String
    let availability: String
    let title: String
    let excerpt: String
    let platform: String?
    var id: Int { number }
}

struct ChilloTurn: Decodable, Identifiable {
    let id: String
    let request: String
    let answer: String
    let status: String
    let errorCode: String?
    let sources: [ChilloSource]
    let sourcesChanged: Bool
    let draftNoteId: String?
    var isActive: Bool { status == "queued" || status == "running" }
}

struct ChilloConversation: Decodable, Identifiable {
    let id: String
    let title: String
}

struct ChilloDetail: Decodable {
    let id: String
    let turns: [ChilloTurn]
    let pinnedIds: [String]
    let excludedIds: [String]
    let olderCursor: String?
}

struct ChilloLibrary: Decodable {
    let total: Int
    let available: Int
    let indexed: Int
    let pending: Int
    let consentVersion: Int
}

protocol ChilloServiceProtocol {
    func request<T: Decodable>(_ path: String, method: String, body: [String: Any]?) async throws -> T
}

extension ChilloServiceProtocol {
    func request<T: Decodable>(_ path: String, method: String = "GET", body: [String: Any]? = nil) async throws -> T {
        try await request(path, method: method, body: body)
    }
}

struct ChilloService: ChilloServiceProtocol {
    struct Failure: Error { let code: String }
    func request<T: Decodable>(_ path: String, method: String = "GET", body: [String: Any]? = nil) async throws -> T {
        try Task.checkCancellation()
        let token = await AuthService.shared.getSessionToken()
        try Task.checkCancellation()
        guard let token, !token.isEmpty,
              let url = URL(string: AppConfig.backendBaseURL + "/chillo" + path) else { throw Failure(code: "UNAUTHORIZED") }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = 30
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        if let body {
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let response = response as? HTTPURLResponse, (200..<300).contains(response.statusCode) else {
            let error = (try? JSONSerialization.jsonObject(with: data)) as? [String: String]
            throw Failure(code: error?["error"] ?? "REQUEST_FAILED")
        }
        return try JSONDecoder().decode(T.self, from: data)
    }
}

@MainActor
final class ChilloStore: ObservableObject {
    @Published private(set) var conversationID: String?
    @Published private(set) var turns: [ChilloTurn] = []
    @Published private(set) var history: [ChilloConversation] = []
    @Published private(set) var library: ChilloLibrary?
    @Published private(set) var busy = false
    @Published private(set) var loading = false
    @Published var error: String?
    @Published private(set) var submissionFailed = false
    @Published private(set) var creditPromptEventID: String?
    @Published var input = ""
    @Published private(set) var composerRevision = 0
    @Published private(set) var submittingMessage: String?
    @Published private(set) var olderCursor: String?
    @Published private(set) var historyCursor: String?
    @Published private(set) var pinnedIds: [String]
    private var excludedIds: [String] = []
    private var pendingConversationID: String?
    // Keep a failed/ambiguous submission's ID so a network retry cannot create another turn.
    private var pendingSubmission: (id: String, message: String)?
    private let service: any ChilloServiceProtocol
    private let nowProvider: () -> Date
    private let reloadCooldown: TimeInterval
    private let pollInterval: Duration
    private let pollFailureThreshold: Int
    private var lastLoadedAt: Date?
    private var inFlightLoadTask: Task<Void, Never>?
    private let hasAcceptedAppAIConsent: @MainActor () -> Bool
    private let ensureAppAIConsent: @MainActor () async -> Bool
    private let onServerConsentAccepted: @MainActor () -> Void
    var generating: Bool { turns.contains(where: \.isActive) }
    var needsConsent: Bool { library?.consentVersion != 1 }
    private struct OK: Decodable { }
    private struct History: Decodable { let conversations: [ChilloConversation]; let nextCursor: String? }
    private struct Draft: Decodable { let noteId: String }
    private struct CreatedConversation: Decodable { let pinnedIds: [String]? }

    init(
        contextNoteID: String? = nil,
        service: any ChilloServiceProtocol = ChilloService(),
        nowProvider: @escaping () -> Date = Date.init,
        reloadCooldown: TimeInterval = 30,
        pollInterval: Duration = .seconds(2),
        pollFailureThreshold: Int = 3,
        hasAcceptedAppAIConsent: @escaping @MainActor () -> Bool = { AIConsentManager.shared.hasAcceptedAIDataConsent },
        ensureAppAIConsent: @escaping @MainActor () async -> Bool = { await AIConsentManager.shared.ensureConsentIfNeeded(for: .text) },
        onServerConsentAccepted: @escaping @MainActor () -> Void = { AIConsentManager.shared.markAcceptedFromServerIfNeeded() }
    ) {
        pinnedIds = contextNoteID.map { [$0] } ?? []
        self.service = service
        self.nowProvider = nowProvider
        self.reloadCooldown = reloadCooldown
        self.pollInterval = pollInterval
        self.pollFailureThreshold = max(1, pollFailureThreshold)
        self.hasAcceptedAppAIConsent = hasAcceptedAppAIConsent
        self.ensureAppAIConsent = ensureAppAIConsent
        self.onServerConsentAccepted = onServerConsentAccepted
    }

    #if DEBUG
    private var isStoreScreenshotFixture = false

    /// Local example content for store artwork; never reads an account or calls the service.
    static func storeScreenshotFixture() -> ChilloStore {
        let store = ChilloStore()
        store.isStoreScreenshotFixture = true
        store.conversationID = "store-screenshot-conversation"
        store.library = ChilloLibrary(total: 24, available: 24, indexed: 24, pending: 0, consentVersion: 1)
        store.turns = [ChilloTurn(
            id: "store-screenshot-turn",
            request: "Find ideas worth writing about in my notes",
            answer: """
            Your notes contain a wealth of inspiration for content creation. Based on your library, here are three distinct angles you could write about right now:

            1. **The 'Pain-First' Strategy:** You have strong material on why creators struggle with 'robotic' AI content. You could write a piece on shifting from asking AI for 'topics' to asking it for 'audience pain points' to create more resonant content.

            2. **The 'Content Library' Workflow:** You have several notes detailing how you use ChillScript to turn saved videos into structured scripts. You could share a 'behind-the-scenes' look at how you move from a passive scroll to an active content production system, emphasizing the importance of not letting saved ideas die in a folder.

            3. **Curated AI Toolkits:** You have documented
            """,
            status: "completed",
            errorCode: nil,
            sources: [],
            sourcesChanged: false,
            draftNoteId: nil
        )]
        return store
    }
    #endif

    func load(force: Bool = false, showErrorOnFailure: Bool = false) async {
        #if DEBUG
        guard !isStoreScreenshotFixture else { return }
        #endif
        if let existingTask = inFlightLoadTask {
            await existingTask.value
            return
        }
        if !force,
           library != nil,
           error == nil,
           let lastLoadedAt,
           nowProvider().timeIntervalSince(lastLoadedAt) < reloadCooldown {
            return
        }

        let task = Task { @MainActor [weak self] in
            guard let self else { return }
            self.loading = true
            defer {
                self.loading = false
                self.inFlightLoadTask = nil
            }
            do {
                let loadedLibrary: ChilloLibrary = try await self.service.request("/library")
                self.library = loadedLibrary
                if loadedLibrary.consentVersion == 1 {
                    self.onServerConsentAccepted()
                } else if self.hasAcceptedAppAIConsent() {
                    let _: OK = try await self.service.request("/consent", method: "PUT", body: ["version": 1])
                    self.library = try await self.service.request("/library")
                }
                try await self.refreshHistory()
                self.lastLoadedAt = self.nowProvider()
                self.error = nil
            } catch where Self.isCancellation(error) {
                return
            } catch let failure as ChilloService.Failure {
                if showErrorOnFailure {
                    self.error = Self.errorText(failure.code)
                }
            } catch {
                if showErrorOnFailure {
                    self.error = L10n.text("chillo.error.connection")
                }
            }
        }
        inFlightLoadTask = task
        await task.value
    }

    func consent(_ accepted: Bool) async {
        await perform {
            let _: OK = try await self.service.request("/consent", method: "PUT", body: ["version": accepted ? 1 : 0])
            self.library = try await self.service.request("/library")
            if !accepted { try await self.refresh() }
        }
    }

    func newConversation() {
        guard !busy else { return }
        composerRevision += 1
        conversationID = nil; turns = []; input = ""; pinnedIds = []; excludedIds = []
        pendingConversationID = nil; pendingSubmission = nil; olderCursor = nil; error = nil
    }

    func open(_ id: String) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        await perform {
            let detail: ChilloDetail = try await self.service.request("/conversations/\(id)")
            self.conversationID = id; self.turns = detail.turns; self.olderCursor = detail.olderCursor
            self.pinnedIds = detail.pinnedIds; self.excludedIds = detail.excludedIds
            self.composerRevision += 1
            self.input = ""; self.pendingConversationID = nil; self.pendingSubmission = nil
        }
    }

    func updateComposerInput(_ text: String, revision: Int) {
        guard revision == composerRevision else { return }
        input = text
    }

    func send(prepareContext: (String) async throws -> Void) async {
        #if DEBUG
        guard !isStoreScreenshotFixture else { return }
        #endif
        guard !busy, !generating else { return }
        let message = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !message.isEmpty, message.count <= 16000 else { return }
        busy = true
        defer { busy = false; submittingMessage = nil }
        if !hasAcceptedAppAIConsent() {
            let accepted = await ensureAppAIConsent()
            guard accepted else { return }
        }
        submittingMessage = message
        error = nil
        submissionFailed = false
        let originalInput = input
        composerRevision += 1
        input = ""
        do {
            if needsConsent {
                let _: OK = try await service.request("/consent", method: "PUT", body: ["version": 1])
                self.library = try await service.request("/library")
            }
            let conversationID = try await ensureConversation(prepareContext: prepareContext)
            if pendingSubmission?.message != message { pendingSubmission = (UUID().uuidString.lowercased(), message) }
            let turn: ChilloTurn = try await service.request("/conversations/\(conversationID)/turns", method: "POST", body: ["id": pendingSubmission!.id, "message": message, "locale": L10n.contentLocaleIdentifier])
            submittingMessage = nil
            if !turns.contains(where: { $0.id == turn.id }) { turns.append(turn) }
            pendingSubmission = nil
            error = nil
            submissionFailed = false
            try? await refreshHistory()
        } catch where Self.isCancellation(error) {
            restoreInput(originalInput)
        } catch let failure as ChilloService.Failure {
            restoreInput(originalInput)
            submissionFailed = true
            error = Self.errorText(failure.code)
            if failure.code == "INSUFFICIENT_CREDITS" {
                creditPromptEventID = "send:\(UUID().uuidString)"
            }
        } catch {
            restoreInput(originalInput)
            submissionFailed = true
            self.error = L10n.text("chillo.error.connection")
        }
    }

    private func ensureConversation(prepareContext: (String) async throws -> Void) async throws -> String {
        if let conversationID { return conversationID }

        let id = pendingConversationID ?? UUID().uuidString.lowercased()
        pendingConversationID = id
        let contextNoteID = pinnedIds.first
        var body = ["id": id]
        if let contextNoteID {
            try await prepareContext(contextNoteID)
            body["contextNoteId"] = contextNoteID
        }
        let created: CreatedConversation = try await service.request("/conversations", method: "POST", body: body)
        if let contextNoteID, created.pinnedIds?.contains(where: { $0.caseInsensitiveCompare(contextNoteID) == .orderedSame }) != true {
            throw ChilloService.Failure(code: "CONTEXT_UNAVAILABLE")
        }

        pinnedIds = created.pinnedIds ?? []
        conversationID = id
        pendingConversationID = nil
        return id
    }

    private func restoreInput(_ original: String) {
        input = input.isEmpty ? original : original + "\n" + input
    }

    func poll() async {
        #if DEBUG
        guard !isStoreScreenshotFixture else { return }
        #endif
        var consecutiveFailures = 0
        while !Task.isCancelled {
            do {
                try await Task.sleep(for: pollInterval)
                if generating && !busy {
                    try await refresh()
                    consecutiveFailures = 0
                }
            } catch where Self.isCancellation(error) || Task.isCancelled {
                return
            } catch {
                consecutiveFailures += 1
                if consecutiveFailures >= pollFailureThreshold {
                    self.error = L10n.text("chillo.error.connection")
                }
            }
        }
    }

    func reload() async { await perform { try await self.refresh() } }

    private func refresh() async throws {
        guard let id = conversationID else { return }
        let previousTurnsByID = Dictionary(uniqueKeysWithValues: turns.map { ($0.id, $0) })
        let detail: ChilloDetail = try await service.request("/conversations/\(id)")
        guard conversationID == id else { return }
        // Preserve already paged-in history while replacing the latest turn states.
        let ids = Set(detail.turns.map(\.id))
        turns = turns.filter { !ids.contains($0.id) } + detail.turns
        if turns.count <= 40 { olderCursor = detail.olderCursor }
        if let latest = detail.turns.last,
           latest.errorCode == "INSUFFICIENT_CREDITS",
           let prev = previousTurnsByID[latest.id],
           prev.errorCode != "INSUFFICIENT_CREDITS" {
            creditPromptEventID = "turn:\(latest.id):\(UUID().uuidString)"
        }
        error = nil
    }

    func loadOlder() async {
        guard let id = conversationID, let cursor = olderCursor else { return }
        await perform {
            let detail: ChilloDetail = try await self.service.request("/conversations/\(id)?cursor=\(cursor)")
            guard self.conversationID == id else { return }
            let ids = Set(self.turns.map(\.id))
            self.turns = detail.turns.filter { !ids.contains($0.id) } + self.turns
            self.olderCursor = detail.olderCursor
        }
    }

    func moreHistory() async { await perform { try await self.refreshHistory(more: true) } }
    private func refreshHistory(more: Bool = false) async throws {
        let suffix = more ? historyCursor.map { "?cursor=\($0)" } ?? "" : ""
        let result: History = try await service.request("/conversations" + suffix)
        history = more ? history + result.conversations.filter { item in !history.contains(where: { $0.id == item.id }) } : result.conversations
        historyCursor = result.nextCursor
    }

    func remove(_ id: String) async {
        await perform {
            let _: OK = try await self.service.request("/conversations/\(id)", method: "DELETE")
            self.history.removeAll { $0.id == id }
            if self.conversationID == id { self.newConversation() }
        }
    }

    func action(_ action: String, turn: ChilloTurn) async -> String? {
        #if DEBUG
        guard !isStoreScreenshotFixture else { return nil }
        #endif
        guard let id = conversationID, !busy else { return nil }
        busy = true; defer { busy = false }
        var noteID: String?
        await perform {
            let path = "/conversations/\(id)/turns/\(turn.id)/\(action)"
            if action == "draft" {
                let result: Draft = try await self.service.request(path, method: "POST")
                noteID = result.noteId
            } else { let _: OK = try await self.service.request(path, method: "POST") }
            try await self.refresh()
        }
        return noteID
    }

    func exclude(_ source: ChilloSource) async {
        guard let id = conversationID, !generating, !busy else { return }
        busy = true
        defer { busy = false }
        await perform {
            let updated = Array(Set(self.excludedIds + [source.noteId]))
            let pins = self.pinnedIds.filter { $0.caseInsensitiveCompare(source.noteId) != .orderedSame }
            let _: OK = try await self.service.request("/conversations/\(id)", method: "PATCH", body: ["pinnedIds": pins, "excludedIds": updated])
            self.pinnedIds = pins
            self.excludedIds = updated
        }
    }

    private func perform(_ action: () async throws -> Void) async {
        #if DEBUG
        guard !isStoreScreenshotFixture else { return }
        #endif
        do { try await action(); error = nil }
        catch where Self.isCancellation(error) || Task.isCancelled { }
        catch let failure as ChilloService.Failure {
            error = Self.errorText(failure.code)
            if failure.code == "INSUFFICIENT_CREDITS" {
                creditPromptEventID = "action:\(UUID().uuidString)"
            }
        }
        catch { self.error = L10n.text("chillo.error.connection") }
    }

    nonisolated static func isCancellation(_ error: Error) -> Bool {
        if error is CancellationError {
            return true
        }
        if let urlError = error as? URLError, urlError.code == .cancelled {
            return true
        }
        let nsError = error as NSError
        return nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled
    }

    static func errorText(_ code: String?) -> String {
        switch code {
        case "CONSENT_REQUIRED": return L10n.text("chillo.consent.body")
        case "INSUFFICIENT_CREDITS": return L10n.text("chillo.error.credits")
        case "CONTEXT_UNAVAILABLE": return L10n.text("chillo.error.context_unavailable")
        case "BUSY": return L10n.text("chillo.working")
        case "SOURCES_CHANGED": return L10n.text("chillo.sources.changed")
        case "DRAFT_DELETED": return L10n.text("chillo.draft.deleted")
        default: return L10n.text("chillo.error.connection")
        }
    }
}
