package com.sponteoai.chillscript.following

import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.launch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private class FakeFollowingDataSource : FollowingDataSource {
    var fetchGate: CompletableDeferred<Unit>? = null
    var fetchCount = 0
    var listResponse = FollowingListResponse(channels = emptyList(), limit = 5, activeCount = 0, tier = "pro")
    var searchResults = emptyList<PodcastSearchCandidate>()
    var nextFollowError: Throwable? = null
    var followResult: FollowCreateResponse? = null
    var checkResult: FollowCheckResponse? = null
    var episodesResult: FollowedEpisodesResponse? = null
    var transcribeResult: FollowedEpisodeTranscribeResponse? = null

    override suspend fun fetchList(): FollowingListResponse {
        fetchCount += 1
        fetchGate?.await()
        return listResponse
    }

    override suspend fun searchPodcasts(query: String): List<PodcastSearchCandidate> = searchResults

    override suspend fun followUrl(url: String, importLatest: Boolean, contentLocale: String): FollowCreateResponse {
        nextFollowError?.let { throw it }
        return requireNotNull(followResult)
    }

    override suspend fun followCandidate(
        candidate: PodcastSearchCandidate,
        importLatest: Boolean,
        contentLocale: String,
    ): FollowCreateResponse {
        nextFollowError?.let { throw it }
        return requireNotNull(followResult)
    }

    override suspend fun setEnabled(id: String, enabled: Boolean): FollowedChannelItem {
        val existing = listResponse.channels.first { it.id == id }
        return existing.copy(enabled = enabled)
    }

    override suspend fun remove(id: String) = Unit

    override suspend fun checkNow(id: String): FollowCheckResponse = requireNotNull(checkResult)

    override suspend fun fetchEpisodes(channelId: String, refresh: Boolean): FollowedEpisodesResponse =
        requireNotNull(episodesResult)

    override suspend fun transcribeEpisode(
        channelId: String,
        itemId: String,
        contentLocale: String,
    ): FollowedEpisodeTranscribeResponse = requireNotNull(transcribeResult)
}

class FollowingControllerTest {
    private val sampleChannel = FollowedChannelItem(
        id = "ch-1",
        platform = "podcast",
        channelKey = "podcast:itunes:1545953110",
        title = "Huberman Lab",
        authorName = "Andrew Huberman",
        feedUrl = "https://feeds.megaphone.fm/hubermanlab",
        sourceUrl = "https://open.spotify.com/show/79CkJF3UJTHFV8Dse3Oy0P",
        enabled = true,
    )

    @Test
    fun forcedRefreshJoinsInFlightLoad() = runTest {
        val gate = CompletableDeferred<Unit>()
        val fake = FakeFollowingDataSource().apply { fetchGate = gate }
        val controller = FollowingController(api = fake)
        val first = launch(start = CoroutineStart.UNDISPATCHED) { controller.load("user") }
        val second = launch(start = CoroutineStart.UNDISPATCHED) { controller.load("user", force = true) }
        gate.complete(Unit)
        first.join()
        second.join()
        assertEquals(1, fake.fetchCount)
        assertFalse(controller.state.value.isLoading)
    }

    @Test
    fun loadRespectsCooldownAndForceRefresh() = runTest {
        val fake = FakeFollowingDataSource()
        fake.listResponse = FollowingListResponse(channels = listOf(sampleChannel), limit = 5, activeCount = 1, tier = "pro")
        var now = 1_000L
        val controller = FollowingController(api = fake, nowMillis = { now }, reloadCooldownMillis = 30_000L)

        controller.load("user-1")
        assertEquals(1, fake.fetchCount)
        assertEquals(1, controller.state.value.channels.size)

        now += 5_000L
        controller.load("user-1")
        assertEquals(1, fake.fetchCount)

        controller.load("user-1", force = true)
        assertEquals(2, fake.fetchCount)
    }

    @Test
    fun proRequiredTriggersUpgradePromptWithoutErrorDialog() = runTest {
        val fake = FakeFollowingDataSource()
        fake.nextFollowError = FollowingApiException.ProRequired()
        val controller = FollowingController(api = fake)

        val result = controller.followUrl("https://open.spotify.com/show/abc", importLatest = false)
        assertNull(result)
        assertTrue(controller.state.value.shouldPromptUpgrade)
        assertNull(controller.state.value.error)
    }

    @Test
    fun followToggleAndRemoveKeepActiveCountInSync() = runTest {
        val fake = FakeFollowingDataSource()
        fake.listResponse = FollowingListResponse(channels = listOf(sampleChannel), limit = 5, activeCount = 1, tier = "pro")
        fake.followResult = FollowCreateResponse(channel = sampleChannel, importedLatest = true, noteId = "note-1")
        val controller = FollowingController(api = fake)

        val created = controller.followUrl("https://feeds.megaphone.fm/hubermanlab", importLatest = true)
        assertTrue(created?.importedLatest == true)
        assertEquals(1, controller.state.value.activeCount)
        assertTrue(controller.state.value.isFollowing(sampleChannel.channelKey))

        assertTrue(controller.toggleEnabled(sampleChannel))
        assertEquals(0, controller.state.value.activeCount)
        assertFalse(controller.state.value.isFollowing(sampleChannel.channelKey))

        assertTrue(controller.remove(sampleChannel))
        assertEquals(0, controller.state.value.channels.size)
    }

    @Test
    fun feedReasonAndLimitReachedExposeTypedErrors() = runTest {
        val fake = FakeFollowingDataSource()
        val controller = FollowingController(api = fake)

        fake.nextFollowError = FollowingApiException.FeedReason("feed_access_restricted", "Restricted by host")
        assertNull(controller.followUrl("https://feed.xyzfm.space/demo", importLatest = false))
        assertEquals(
            FollowingError.FeedReason("feed_access_restricted", "Restricted by host"),
            controller.state.value.error,
        )

        fake.nextFollowError = FollowingApiException.LimitReached(limit = 5, tier = "pro")
        assertNull(controller.followUrl("https://feeds.megaphone.fm/demo", importLatest = false))
        assertEquals(FollowingError.LimitReached(5), controller.state.value.error)
    }

    @Test
    fun loadEpisodesAndTranscribeUpdateChannelAndEpisodeState() = runTest {
        val fake = FakeFollowingDataSource()
        val channelWithNew = sampleChannel.copy(newEpisodeCount = 2)
        val clearedChannel = sampleChannel.copy(newEpisodeCount = 0)
        val ep = FollowedEpisodeItem(
            id = "ep-1",
            itemKey = "key-1",
            title = "Episode 1",
            description = "Notes",
            url = "https://example.com/1",
            durationSec = 1800,
            hasFreeTranscript = true,
            isNew = true,
            status = "available",
        )
        val queued = ep.copy(status = "transcribing", isNew = false, noteId = "note-1")
        fake.listResponse = FollowingListResponse(channels = listOf(channelWithNew), limit = 5, activeCount = 1, tier = "pro")
        fake.episodesResult = FollowedEpisodesResponse(channel = clearedChannel, episodes = listOf(ep))
        fake.transcribeResult = FollowedEpisodeTranscribeResponse(episode = queued, noteId = "note-1", queued = true)

        val controller = FollowingController(api = fake)
        controller.load("user-1")
        assertEquals(2, controller.state.value.channels.first().newEpisodeCount)

        val loaded = controller.loadEpisodes(sampleChannel.id)
        assertEquals(listOf(ep), loaded?.episodes)
        assertEquals(0, controller.state.value.channels.first().newEpisodeCount)
        assertEquals(listOf(ep), controller.state.value.episodesByChannelId[sampleChannel.id])

        val res = controller.transcribeEpisode(sampleChannel.id, ep.id)
        assertEquals("note-1", res?.noteId)
        assertEquals("transcribing", controller.state.value.episodesByChannelId[sampleChannel.id]?.first()?.status)
    }
}
