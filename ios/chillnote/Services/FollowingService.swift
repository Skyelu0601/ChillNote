import Foundation
import SwiftUI

struct FollowedChannelItem: Codable, Identifiable, Equatable, Hashable {
    let id: String
    let platform: String
    let channelKey: String
    let title: String
    let authorName: String?
    let feedUrl: String
    let sourceUrl: String
    let artworkUrl: String?
    let enabled: Bool
    let contentLocale: String
    let lastSeenItemTitle: String?
    let lastSeenPublishedAt: String?
    let lastCheckedAt: String?
    let lastImportedAt: String?
    let lastErrorCode: String?
    var newEpisodeCount: Int? = nil
    let createdAt: String
    let updatedAt: String

    var unreadCount: Int {
        max(0, newEpisodeCount ?? 0)
    }
}

struct FollowedEpisodeItem: Codable, Identifiable, Equatable {
    let id: String
    let itemKey: String
    let title: String
    let description: String?
    let url: String
    let publishedAt: String?
    let durationSec: Int?
    let thumbnailUrl: String?
    let hasFreeTranscript: Bool
    let isNew: Bool
    let status: String
    let noteId: String?
    let errorCode: String?
}

struct FollowedEpisodesResponse: Decodable {
    let channel: FollowedChannelItem
    let episodes: [FollowedEpisodeItem]
    let refreshErrorCode: String?
}

struct FollowedEpisodeTranscribeResponse: Decodable {
    let episode: FollowedEpisodeItem
    let noteId: String
    let queued: Bool
    let alreadyExists: Bool?
}

struct PodcastSearchCandidate: Codable, Identifiable, Equatable {
    let platform: String
    let channelKey: String
    let collectionId: String
    let title: String
    let authorName: String?
    let feedUrl: String
    let sourceUrl: String
    let artworkUrl: String?

    var id: String { channelKey }
}

struct FollowingListResponse: Decodable {
    let channels: [FollowedChannelItem]
    let limit: Int
    let activeCount: Int
    let tier: String
}

struct PodcastSearchResponse: Decodable {
    let results: [PodcastSearchCandidate]
}

struct FollowResolveChannelPayload: Decodable {
    let platform: String
    let channelKey: String
    let title: String
    let authorName: String?
    let feedUrl: String
    let sourceUrl: String
    let artworkUrl: String?
    let latestItemTitle: String?
}

struct FollowResolveResponse: Decodable {
    let channel: FollowResolveChannelPayload
    let isFollowing: Bool
    let existingChannelId: String?
}

struct FollowCreateResponse: Decodable {
    let channel: FollowedChannelItem
    let importedLatest: Bool?
    let noteId: String?
    let importErrorCode: String?
}

struct FollowUpdateResponse: Decodable {
    let channel: FollowedChannelItem
}

struct FollowCheckResponse: Decodable {
    let checked: Bool
    let imported: Bool
    let newCount: Int?
    let noteId: String?
    let latestTitle: String?
    let errorCode: String?
    let channel: FollowedChannelItem?
}

enum FollowingServiceError: LocalizedError {
    case unauthorized
    case proRequired
    case limitReached(limit: Int, tier: String)
    case feedReason(String, fallbackMessage: String?)
    case serverMessage(String)
    case requestFailed

    static func localizedMessage(forFeedReason reason: String, fallbackMessage: String? = nil) -> String {
        switch reason {
        case "feed_access_restricted":
            return L10n.text("following.error.feed_access_restricted")
        case "feed_too_large":
            return L10n.text("following.error.feed_too_large")
        case "feed_no_audio_episodes":
            return L10n.text("following.error.feed_no_audio")
        case "feed_unavailable":
            return L10n.text("following.error.feed_unavailable")
        case "podcast_exclusive_unavailable":
            return L10n.text("following.error.platform_exclusive")
        case "unsupported_channel_url":
            return L10n.text("following.error.invalid_link")
        case "monthly_auto_limit_reached", "episode_too_long", "insufficient_credits":
            return followingStatusMessage(reason)
        default:
            if let fallbackMessage, !fallbackMessage.isEmpty {
                return fallbackMessage
            }
            return L10n.text("following.error.generic")
        }
    }

    var errorDescription: String? {
        switch self {
        case .unauthorized:
            return L10n.text("common.error.sign_in_required")
        case .proRequired:
            return nil
        case .limitReached(let limit, _):
            return L10n.text("following.error.limit_reached", limit)
        case .feedReason(let reason, let fallbackMessage):
            return Self.localizedMessage(forFeedReason: reason, fallbackMessage: fallbackMessage)
        case .serverMessage(let message):
            return message
        case .requestFailed:
            return L10n.text("following.error.generic")
        }
    }
}

func followingStatusMessage(_ code: String) -> String {
    switch code {
    case "monthly_auto_limit_reached": return L10n.text("following.status.monthly_limit")
    case "episode_too_long": return L10n.text("following.status.too_long")
    case "insufficient_credits": return L10n.text("following.status.insufficient_credits")
    case "pro_required": return L10n.text("following.status.pro_required")
    default: return L10n.text("following.status.check_failed")
    }
}

@MainActor
struct FollowingService {
    private func perform<T: Decodable>(
        _ path: String,
        method: String = "GET",
        body: [String: Any]? = nil
    ) async throws -> T {
        try Task.checkCancellation()
        let session = await AuthService.shared.syncSessionSnapshot()
        try Task.checkCancellation()
        guard let session,
              let url = URL(string: AppConfig.backendBaseURL + path) else {
            throw FollowingServiceError.unauthorized
        }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = 15
        request.setValue("Bearer \(session.token)", forHTTPHeaderField: "Authorization")
        if let preferredLanguage = Locale.preferredLanguages.first {
            request.setValue(preferredLanguage, forHTTPHeaderField: "Accept-Language")
        }
        if let body {
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }

        let (data, response) = try await URLSession.shared.data(for: request)
        guard AuthService.shared.isCurrentSyncSession(session) else { throw CancellationError() }
        guard let http = response as? HTTPURLResponse else {
            throw FollowingServiceError.requestFailed
        }

        if (200..<300).contains(http.statusCode) {
            return try JSONDecoder().decode(T.self, from: data)
        }

        if http.statusCode == 401 {
            throw FollowingServiceError.unauthorized
        }

        if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            let errorCode = json["error"] as? String
            if errorCode == "pro_required" {
                throw FollowingServiceError.proRequired
            }
            if errorCode == "follow_limit_reached", let limit = json["limit"] as? Int {
                let tier = json["tier"] as? String ?? "free"
                throw FollowingServiceError.limitReached(limit: limit, tier: tier)
            }
            let message = json["message"] as? String
            if let reason = json["reason"] as? String, !reason.isEmpty {
                throw FollowingServiceError.feedReason(reason, fallbackMessage: message)
            }
            if let message, !message.isEmpty {
                throw FollowingServiceError.serverMessage(message)
            }
        }
        throw FollowingServiceError.requestFailed
    }

    func fetchList() async throws -> FollowingListResponse {
        try await perform("/following")
    }

    static func searchPath(query: String) -> String? {
        var components = URLComponents()
        components.path = "/following/search"
        components.queryItems = [URLQueryItem(name: "q", value: query)]
        // Express reads a literal plus as a space in form-encoded queries.
        return components.string?.replacingOccurrences(of: "+", with: "%2B")
    }

    func searchPodcasts(query: String) async throws -> [PodcastSearchCandidate] {
        guard let encodedPath = Self.searchPath(query: query) else {
            return []
        }
        let response: PodcastSearchResponse = try await perform(encodedPath)
        return response.results
    }

    func resolve(url: String) async throws -> FollowResolveResponse {
        try await perform("/following/resolve", method: "POST", body: ["url": url])
    }

    func follow(url: String, importLatest: Bool = false) async throws -> FollowCreateResponse {
        try await perform(
            "/following",
            method: "POST",
            body: [
                "url": url,
                "importLatest": importLatest,
                "contentLocale": L10n.contentLocaleIdentifier
            ]
        )
    }

    func follow(candidate: PodcastSearchCandidate, importLatest: Bool = false) async throws -> FollowCreateResponse {
        var channelPayload: [String: Any] = [
            "platform": candidate.platform,
            "channelKey": candidate.channelKey,
            "title": candidate.title,
            "feedUrl": candidate.feedUrl,
            "sourceUrl": candidate.sourceUrl
        ]
        if let authorName = candidate.authorName {
            channelPayload["authorName"] = authorName
        }
        if let artworkUrl = candidate.artworkUrl {
            channelPayload["artworkUrl"] = artworkUrl
        }
        return try await perform(
            "/following",
            method: "POST",
            body: [
                "channel": channelPayload,
                "importLatest": importLatest,
                "contentLocale": L10n.contentLocaleIdentifier
            ]
        )
    }

    func setEnabled(id: String, enabled: Bool) async throws -> FollowedChannelItem {
        let response: FollowUpdateResponse = try await perform(
            "/following/\(id)",
            method: "PATCH",
            body: ["enabled": enabled]
        )
        return response.channel
    }

    func remove(id: String) async throws {
        struct DeleteResp: Decodable { let deleted: Bool }
        let _: DeleteResp = try await perform("/following/\(id)", method: "DELETE")
    }

    func checkNow(id: String) async throws -> FollowCheckResponse {
        try await perform("/following/\(id)/check", method: "POST")
    }

    func fetchEpisodes(channelId: String, refresh: Bool = false) async throws -> FollowedEpisodesResponse {
        let suffix = refresh ? "?refresh=1" : ""
        return try await perform("/following/\(channelId)/episodes\(suffix)")
    }

    func transcribeEpisode(channelId: String, itemId: String) async throws -> FollowedEpisodeTranscribeResponse {
        try await perform(
            "/following/\(channelId)/episodes/\(itemId)/transcribe",
            method: "POST",
            body: ["contentLocale": L10n.contentLocaleIdentifier]
        )
    }
}

@MainActor
final class FollowingStore: ObservableObject {
    static let shared = FollowingStore()

    @Published private(set) var channels: [FollowedChannelItem] = []
    @Published private(set) var limit: Int = 5
    @Published private(set) var activeCount: Int = 0
    @Published private(set) var isLoading = false
    @Published private(set) var hasLoadError = false
    @Published private(set) var checkingChannelIDs: Set<String> = []
    @Published private(set) var episodesByChannelID: [String: [FollowedEpisodeItem]] = [:]
    @Published private(set) var loadingEpisodesChannelIDs: Set<String> = []
    @Published private(set) var episodesLoadErrorByChannelID: [String: String] = [:]
    @Published private(set) var transcribingEpisodeIDs: Set<String> = []
    @Published var errorMessage: String?
    @Published var shouldPromptUpgrade = false

    private let service: FollowingService
    private let fetchListHandler: () async throws -> FollowingListResponse
    private let fetchEpisodesHandler: (String, Bool) async throws -> FollowedEpisodesResponse
    private let transcribeEpisodeHandler: (String, String) async throws -> FollowedEpisodeTranscribeResponse
    private let confirmedUserIdProvider: () -> String?
    private let hasAnyUserSessionProvider: () -> Bool
    private let nowProvider: () -> Date
    private let reloadCooldown: TimeInterval
    private let transientRetryDelay: Duration
    private var loadedUserId: String?
    private var lastLoadedAt: Date?
    private var inFlightLoadTask: Task<Void, Never>?
    private var generation = 0
    private var resolvedChannelCache: [String: String?] = [:]

    convenience init() {
        let service = FollowingService()
        self.init(
            service: service,
            fetchListHandler: { try await service.fetchList() },
            fetchEpisodesHandler: { channelId, refresh in
                try await service.fetchEpisodes(channelId: channelId, refresh: refresh)
            },
            transcribeEpisodeHandler: { channelId, itemId in
                try await service.transcribeEpisode(channelId: channelId, itemId: itemId)
            },
            confirmedUserIdProvider: { AuthService.shared.confirmedUserId },
            hasAnyUserSessionProvider: { AuthService.shared.currentUserId != nil },
            nowProvider: Date.init,
            reloadCooldown: 30,
            transientRetryDelay: .milliseconds(800)
        )
    }

    init(
        service: FollowingService? = nil,
        fetchListHandler: @escaping () async throws -> FollowingListResponse,
        fetchEpisodesHandler: ((String, Bool) async throws -> FollowedEpisodesResponse)? = nil,
        transcribeEpisodeHandler: ((String, String) async throws -> FollowedEpisodeTranscribeResponse)? = nil,
        confirmedUserIdProvider: @escaping () -> String?,
        hasAnyUserSessionProvider: @escaping () -> Bool = { true },
        nowProvider: @escaping () -> Date = Date.init,
        reloadCooldown: TimeInterval = 30,
        transientRetryDelay: Duration = .milliseconds(800)
    ) {
        let resolvedService = service ?? FollowingService()
        self.service = resolvedService
        self.fetchListHandler = fetchListHandler
        self.fetchEpisodesHandler = fetchEpisodesHandler ?? { channelId, refresh in
            try await resolvedService.fetchEpisodes(channelId: channelId, refresh: refresh)
        }
        self.transcribeEpisodeHandler = transcribeEpisodeHandler ?? { channelId, itemId in
            try await resolvedService.transcribeEpisode(channelId: channelId, itemId: itemId)
        }
        self.confirmedUserIdProvider = confirmedUserIdProvider
        self.hasAnyUserSessionProvider = hasAnyUserSessionProvider
        self.nowProvider = nowProvider
        self.reloadCooldown = reloadCooldown
        self.transientRetryDelay = transientRetryDelay
    }

    func load(force: Bool = false) async {
        guard let userId = confirmedUserIdProvider() else {
            if !hasAnyUserSessionProvider() {
                reset()
            }
            return
        }
        if loadedUserId != nil && loadedUserId != userId {
            reset()
        }
        if let existingTask = inFlightLoadTask {
            await existingTask.value
            return
        }
        if !force,
           loadedUserId == userId,
           !hasLoadError,
           let lastLoadedAt,
           nowProvider().timeIntervalSince(lastLoadedAt) < reloadCooldown {
            return
        }

        let request = generation
        let task = Task { @MainActor [weak self] in
            guard let self else { return }
            self.isLoading = true
            self.hasLoadError = false
            defer {
                if self.generation == request {
                    self.isLoading = false
                    self.inFlightLoadTask = nil
                }
            }
            for attempt in 0...1 {
                do {
                    let response = try await self.fetchListHandler()
                    guard self.generation == request else { return }
                    if Set(self.channels.map(\.id)) != Set(response.channels.map(\.id)) {
                        self.resolvedChannelCache.removeAll()
                    }
                    self.channels = response.channels
                    self.limit = response.limit
                    self.activeCount = response.activeCount
                    self.loadedUserId = userId
                    self.lastLoadedAt = self.nowProvider()
                    self.hasLoadError = false
                    return
                } catch {
                    guard self.generation == request else { return }
                    if Self.isCancellation(error) {
                        return
                    }
                    if attempt == 0 {
                        do {
                            try await Task.sleep(for: self.transientRetryDelay)
                        } catch {
                            return
                        }
                        guard self.generation == request else { return }
                        continue
                    }
                    self.hasLoadError = true
                }
            }
        }
        loadedUserId = userId
        inFlightLoadTask = task
        await task.value
    }

    func reset() {
        generation &+= 1
        inFlightLoadTask?.cancel()
        inFlightLoadTask = nil
        lastLoadedAt = nil
        isLoading = false
        hasLoadError = false
        shouldPromptUpgrade = false
        checkingChannelIDs = []
        episodesByChannelID = [:]
        loadingEpisodesChannelIDs = []
        episodesLoadErrorByChannelID = [:]
        transcribingEpisodeIDs = []
        limit = 5
        channels = []
        activeCount = 0
        loadedUserId = nil
        errorMessage = nil
        resolvedChannelCache.removeAll()
    }

    func consumeErrorMessage() -> String? {
        let message = errorMessage
        errorMessage = nil
        return message
    }

    func searchPodcasts(query: String) async throws -> [PodcastSearchCandidate] {
        try await service.searchPodcasts(query: query)
    }

    func resolve(url: String) async throws -> FollowResolveResponse {
        try await service.resolve(url: url)
    }

    func channel(matchingSourceURL sourceURL: String) -> FollowedChannelItem? {
        let normalized = sourceURL.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !normalized.isEmpty else { return nil }
        return channels.first { channel in
            channel.sourceUrl.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == normalized
            || channel.feedUrl.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == normalized
        }
    }

    func resolveExistingChannelID(for sourceURL: String) async -> String? {
        let normalized = sourceURL.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !normalized.isEmpty else { return nil }
        if let local = channel(matchingSourceURL: sourceURL) {
            resolvedChannelCache[normalized] = local.id
            return local.id
        }
        if let cached = resolvedChannelCache[normalized] {
            if let id = cached, !channels.contains(where: { $0.id == id }) {
                resolvedChannelCache.removeValue(forKey: normalized)
            } else {
                return cached
            }
        }
        let request = generation
        guard let resolved = try? await service.resolve(url: sourceURL),
              request == generation else {
            return nil
        }
        resolvedChannelCache[normalized] = resolved.existingChannelId
        return resolved.existingChannelId
    }

    func cacheResolvedChannelID(_ id: String?, for sourceURL: String) {
        let normalized = sourceURL.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !normalized.isEmpty else { return }
        resolvedChannelCache[normalized] = id
    }

    func follow(url: String, importLatest: Bool = false) async -> FollowCreateResponse? {
        await saveFollow { try await service.follow(url: url, importLatest: importLatest) }
    }

    func follow(candidate: PodcastSearchCandidate, importLatest: Bool = false) async -> FollowCreateResponse? {
        await saveFollow { try await service.follow(candidate: candidate, importLatest: importLatest) }
    }

    private func saveFollow(_ operation: () async throws -> FollowCreateResponse) async -> FollowCreateResponse? {
        let request = generation
        do {
            let response = try await operation()
            guard request == generation else { return nil }
            upsertLocally(response.channel)
            errorMessage = nil
            return response
        } catch {
            if request == generation { handle(error) }
            return nil
        }
    }

    @discardableResult
    func toggleEnabled(_ channel: FollowedChannelItem) async -> FollowedChannelItem? {
        let request = generation
        do {
            let updated = try await service.setEnabled(id: channel.id, enabled: !channel.enabled)
            guard request == generation else { return nil }
            upsertLocally(updated)
            errorMessage = nil
            return updated
        } catch {
            if request == generation { handle(error) }
            return nil
        }
    }

    func remove(_ channel: FollowedChannelItem) async {
        let request = generation
        do {
            try await service.remove(id: channel.id)
            guard request == generation else { return }
            channels.removeAll { $0.id == channel.id }
            episodesByChannelID.removeValue(forKey: channel.id)
            episodesLoadErrorByChannelID.removeValue(forKey: channel.id)
            resolvedChannelCache = resolvedChannelCache.filter { $0.value != channel.id }
            activeCount = channels.filter(\.enabled).count
            errorMessage = nil
        } catch {
            if request == generation { handle(error) }
        }
    }

    @discardableResult
    func loadEpisodes(for channelId: String, refresh: Bool = false) async -> FollowedEpisodesResponse? {
        guard !loadingEpisodesChannelIDs.contains(channelId) else { return nil }
        let request = generation
        loadingEpisodesChannelIDs.insert(channelId)
        episodesLoadErrorByChannelID.removeValue(forKey: channelId)
        defer {
            if request == generation {
                loadingEpisodesChannelIDs.remove(channelId)
            }
        }

        do {
            let response = try await fetchEpisodesHandler(channelId, refresh)
            guard request == generation else { return nil }
            episodesByChannelID[channelId] = response.episodes
            upsertLocally(response.channel)
            return response
        } catch {
            guard request == generation else { return nil }
            if !Self.isCancellation(error) {
                episodesLoadErrorByChannelID[channelId] = error.localizedDescription
            }
            return nil
        }
    }

    @discardableResult
    func transcribeEpisode(channelId: String, episode: FollowedEpisodeItem) async -> FollowedEpisodeTranscribeResponse? {
        guard !transcribingEpisodeIDs.contains(episode.id) else { return nil }
        let request = generation
        transcribingEpisodeIDs.insert(episode.id)
        defer {
            if request == generation {
                transcribingEpisodeIDs.remove(episode.id)
            }
        }

        do {
            let response = try await transcribeEpisodeHandler(channelId, episode.id)
            guard request == generation else { return nil }
            if var list = episodesByChannelID[channelId],
               let idx = list.firstIndex(where: { $0.id == episode.id }) {
                list[idx] = response.episode
                episodesByChannelID[channelId] = list
            }
            errorMessage = nil
            return response
        } catch {
            if request == generation { handle(error) }
            return nil
        }
    }

    func checkNow(_ channel: FollowedChannelItem) async -> FollowCheckResponse? {
        guard !checkingChannelIDs.contains(channel.id) else { return nil }
        let request = generation
        checkingChannelIDs.insert(channel.id)
        defer { checkingChannelIDs.remove(channel.id) }

        do {
            let response = try await service.checkNow(id: channel.id)
            guard request == generation else { return nil }
            if let updated = response.channel {
                upsertLocally(updated)
            }
            return response
        } catch {
            if request == generation { handle(error) }
            return nil
        }
    }

    func isFollowing(channelKey: String) -> Bool {
        channels.contains { $0.channelKey == channelKey && $0.enabled }
    }

    func isFollowing(sourceURL: String) -> Bool {
        channel(matchingSourceURL: sourceURL)?.enabled == true
    }

    private func upsertLocally(_ channel: FollowedChannelItem) {
        if let index = channels.firstIndex(where: { $0.id == channel.id }) {
            channels[index] = channel
        } else {
            resolvedChannelCache = resolvedChannelCache.filter { $0.value != nil }
            channels.insert(channel, at: 0)
        }
        activeCount = channels.filter(\.enabled).count
    }

    private func handle(_ error: Error) {
        if Self.isCancellation(error) {
            return
        }
        switch error {
        case FollowingServiceError.proRequired:
            errorMessage = nil
            shouldPromptUpgrade = true
        default:
            errorMessage = error.localizedDescription
        }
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
}
