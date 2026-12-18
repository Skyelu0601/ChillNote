import XCTest
@testable import chillnote

@MainActor
final class FollowingStoreTests: XCTestCase {
    private func makeChannel(id: String = "ch-1") -> FollowedChannelItem {
        FollowedChannelItem(
            id: id,
            platform: "youtube",
            channelKey: "yt:\(id)",
            title: "Test Channel",
            authorName: "Author",
            feedUrl: "https://example.com/feed.xml",
            sourceUrl: "https://youtube.com/@test",
            artworkUrl: nil,
            enabled: true,
            contentLocale: "en",
            lastSeenItemTitle: nil,
            lastSeenPublishedAt: nil,
            lastCheckedAt: nil,
            lastImportedAt: nil,
            lastErrorCode: nil,
            createdAt: "2026-12-15T00:00:00Z",
            updatedAt: "2026-12-15T00:00:00Z"
        )
    }

    func testRapidTabSwitchCancellationDoesNotSetErrorMessageAndCompletesLoad() async {
        var fetchCount = 0
        let channel = makeChannel()
        var resumeFetch: CheckedContinuation<FollowingListResponse, Error>?

        let store = FollowingStore(
            fetchListHandler: {
                fetchCount += 1
                guard fetchCount == 1 else { throw CancellationError() }
                return try await withCheckedThrowingContinuation { continuation in
                    resumeFetch = continuation
                }
            },
            confirmedUserIdProvider: { "user-1" }
        )

        let tabTask = Task {
            await store.load()
        }

        // Wait until the request has started, then simulate quickly switching away from Following.
        while resumeFetch == nil {
            await Task.yield()
        }
        tabTask.cancel()
        await Task.yield()

        resumeFetch?.resume(returning: FollowingListResponse(
            channels: [channel],
            limit: 5,
            activeCount: 1,
            tier: "pro"
        ))
        await tabTask.value

        XCTAssertEqual(fetchCount, 1)
        XCTAssertNil(store.errorMessage)
        XCTAssertFalse(store.hasLoadError)
        XCTAssertEqual(store.channels, [channel])
    }

    func testCancelledFetchErrorIsSilentlyIgnored() async {
        let store = FollowingStore(
            fetchListHandler: {
                throw URLError(.cancelled)
            },
            confirmedUserIdProvider: { "user-1" }
        )

        await store.load(force: true)

        XCTAssertNil(store.errorMessage)
        XCTAssertFalse(store.hasLoadError)
        XCTAssertFalse(store.isLoading)
    }

    func testLoadFailureSetsHasLoadErrorWithoutAlertErrorMessage() async {
        var fetchCount = 0
        let store = FollowingStore(
            fetchListHandler: {
                fetchCount += 1
                throw FollowingServiceError.requestFailed
            },
            confirmedUserIdProvider: { "user-1" },
            transientRetryDelay: .zero
        )

        await store.load(force: true)

        XCTAssertEqual(fetchCount, 2)
        XCTAssertTrue(store.hasLoadError)
        XCTAssertNil(store.errorMessage)
        XCTAssertFalse(store.isLoading)
    }

    func testLoadRecoversSilentlyFromSingleTransientFailure() async {
        var fetchCount = 0
        let channel = makeChannel()
        let store = FollowingStore(
            fetchListHandler: {
                fetchCount += 1
                if fetchCount == 1 {
                    throw URLError(.timedOut)
                }
                return FollowingListResponse(
                    channels: [channel],
                    limit: 5,
                    activeCount: 1,
                    tier: "pro"
                )
            },
            confirmedUserIdProvider: { "user-1" },
            transientRetryDelay: .zero
        )

        await store.load(force: true)

        XCTAssertEqual(fetchCount, 2)
        XCTAssertFalse(store.hasLoadError)
        XCTAssertNil(store.errorMessage)
        XCTAssertEqual(store.channels, [channel])
    }

    func testRapidReloadWithinCooldownSkipsDuplicateFetchEvenWhenEmpty() async {
        var fetchCount = 0
        var now = Date(timeIntervalSince1970: 1_000)

        let store = FollowingStore(
            fetchListHandler: {
                fetchCount += 1
                return FollowingListResponse(channels: [], limit: 5, activeCount: 0, tier: "pro")
            },
            confirmedUserIdProvider: { "user-1" },
            nowProvider: { now },
            reloadCooldown: 30
        )

        await store.load()
        await store.load()
        XCTAssertEqual(fetchCount, 1)

        // Force reload always fetches.
        await store.load(force: true)
        XCTAssertEqual(fetchCount, 2)

        // Advancing beyond cooldown triggers a fresh load.
        now = now.addingTimeInterval(31)
        await store.load()
        XCTAssertEqual(fetchCount, 3)
    }

    func testSearchPreservesPlusAndQueryDelimiters() {
        XCTAssertEqual(FollowingService.searchPath(query: "C++ Q&A=x%2B"),
                       "/following/search?q=C%2B%2B%20Q%26A%3Dx%252B")
    }

    func testConcurrentLoadCallsDeduplicateSingleRequest() async {
        var fetchCount = 0
        var resumeFetch: CheckedContinuation<FollowingListResponse, Error>?

        let store = FollowingStore(
            fetchListHandler: {
                fetchCount += 1
                guard fetchCount == 1 else { throw CancellationError() }
                return try await withCheckedThrowingContinuation { continuation in
                    resumeFetch = continuation
                }
            },
            confirmedUserIdProvider: { "user-1" }
        )

        let first = Task { await store.load() }
        while resumeFetch == nil {
            await Task.yield()
        }
        let second = Task { await store.load(force: true) }
        await Task.yield()

        resumeFetch?.resume(returning: FollowingListResponse(
            channels: [makeChannel()],
            limit: 5,
            activeCount: 1,
            tier: "pro"
        ))

        await first.value
        await second.value

        XCTAssertEqual(fetchCount, 1)
        XCTAssertEqual(store.channels.count, 1)
    }

    func testResetIgnoresStaleInFlightLoadResult() async {
        var resumeFetch: CheckedContinuation<FollowingListResponse, Error>?

        let store = FollowingStore(
            fetchListHandler: {
                return try await withCheckedThrowingContinuation { continuation in
                    resumeFetch = continuation
                }
            },
            confirmedUserIdProvider: { "user-1" }
        )

        let loadTask = Task { await store.load() }
        while resumeFetch == nil {
            await Task.yield()
        }

        store.reset()

        resumeFetch?.resume(returning: FollowingListResponse(
            channels: [makeChannel()],
            limit: 5,
            activeCount: 1,
            tier: "pro"
        ))
        await loadTask.value

        XCTAssertTrue(store.channels.isEmpty)
        XCTAssertNil(store.errorMessage)
        XCTAssertFalse(store.hasLoadError)
    }

    func testIsCancellationClassification() {
        XCTAssertTrue(FollowingStore.isCancellation(CancellationError()))
        XCTAssertTrue(FollowingStore.isCancellation(URLError(.cancelled)))
        XCTAssertTrue(FollowingStore.isCancellation(NSError(domain: NSURLErrorDomain, code: NSURLErrorCancelled)))
        XCTAssertFalse(FollowingStore.isCancellation(URLError(.notConnectedToInternet)))
        XCTAssertFalse(FollowingStore.isCancellation(FollowingServiceError.requestFailed))
    }

    func testFeedReasonLocalizedMessagesMapKnownReasonsAndFallback() {
        for reason in [
            "feed_access_restricted",
            "feed_too_large",
            "feed_no_audio_episodes",
            "feed_unavailable",
            "podcast_exclusive_unavailable",
            "unsupported_channel_url"
        ] {
            let text = FollowingServiceError.feedReason(reason, fallbackMessage: nil).errorDescription
            XCTAssertNotNil(text)
            XCTAssertFalse(text?.isEmpty ?? true)
            XCTAssertNotEqual(text, "following.error.\(reason)")
        }

        let fallback = FollowingServiceError.feedReason("future_reason", fallbackMessage: "Host error detail").errorDescription
        XCTAssertEqual(fallback, "Host error detail")
    }

    func testLoadEpisodesAndTranscribeUpdateStoreState() async {
        var channel = makeChannel(id: "ch-ep")
        channel.newEpisodeCount = 2
        let episode = FollowedEpisodeItem(
            id: "ep-1",
            itemKey: "key-1",
            title: "Episode 1",
            description: "Summary",
            url: "https://example.com/ep1",
            publishedAt: "2026-12-16T00:00:00Z",
            durationSec: 1800,
            thumbnailUrl: nil,
            hasFreeTranscript: true,
            isNew: true,
            status: "available",
            noteId: nil,
            errorCode: nil
        )
        let queuedEpisode = FollowedEpisodeItem(
            id: "ep-1",
            itemKey: "key-1",
            title: "Episode 1",
            description: "Summary",
            url: "https://example.com/ep1",
            publishedAt: "2026-12-16T00:00:00Z",
            durationSec: 1800,
            thumbnailUrl: nil,
            hasFreeTranscript: true,
            isNew: false,
            status: "transcribing",
            noteId: "note-1",
            errorCode: nil
        )
        var clearedChannel = channel
        clearedChannel.newEpisodeCount = 0

        let store = FollowingStore(
            fetchListHandler: {
                FollowingListResponse(channels: [channel], limit: 5, activeCount: 1, tier: "pro")
            },
            fetchEpisodesHandler: { channelId, _ in
                XCTAssertEqual(channelId, "ch-ep")
                return FollowedEpisodesResponse(channel: clearedChannel, episodes: [episode], refreshErrorCode: nil)
            },
            transcribeEpisodeHandler: { channelId, itemId in
                XCTAssertEqual(channelId, "ch-ep")
                XCTAssertEqual(itemId, "ep-1")
                return FollowedEpisodeTranscribeResponse(episode: queuedEpisode, noteId: "note-1", queued: true, alreadyExists: false)
            },
            confirmedUserIdProvider: { "user-1" }
        )

        await store.load(force: true)
        XCTAssertEqual(store.channels.first?.unreadCount, 2)

        let loaded = await store.loadEpisodes(for: "ch-ep")
        XCTAssertEqual(loaded?.episodes, [episode])
        XCTAssertEqual(store.episodesByChannelID["ch-ep"], [episode])
        XCTAssertEqual(store.channels.first?.unreadCount, 0)

        let transcribed = await store.transcribeEpisode(channelId: "ch-ep", episode: episode)
        XCTAssertEqual(transcribed?.noteId, "note-1")
        XCTAssertEqual(store.episodesByChannelID["ch-ep"]?.first?.status, "transcribing")
    }
}
