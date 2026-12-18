package com.sponteoai.chillscript.domain

import com.sponteoai.chillscript.data.local.NoteEntity
import com.sponteoai.chillscript.data.remote.extractCreatorMediaUrl
import com.sponteoai.chillscript.ui.home.GlobalSearchSourceFilter
import com.sponteoai.chillscript.ui.home.matchesSourceFilter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PodcastLinkRecognitionTest {
    @Test
    fun resolvesCrossAppPodcastLinksToNeutralPodcastPlatform() {
        val podcastUrls = listOf(
            "https://podcasts.apple.com/us/podcast/huberman-lab/id1545953110?i=1000678901234",
            "https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk",
            "https://open.spotify.com/show/79CkJF3UJTHFV8Dse3Oy0P",
            "https://pca.st/episode/abc123",
            "https://overcast.fm/+AbCdEfGh",
            "https://www.xiaoyuzhoufm.com/episode/6700abc",
            "https://feeds.megaphone.fm/hubermanlab",
            "https://cdn.example.com/episodes/ep12.mp3",
        )
        for (url in podcastUrls) {
            val platform = SourcePlatformResolver.resolve(url)
            assertEquals("Expected podcast id for $url", "podcast", platform.id)
            assertEquals("Expected neutral Podcast displayName for $url", "Podcast", platform.displayName)
            assertNotNull("Expected creator media URL acceptance for $url", extractCreatorMediaUrl(url))
        }
    }

    @Test
    fun rejectsSpotifyMusicTracksAsCreatorMediaUrls() {
        val trackUrl = "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT"
        assertEquals("spotify", SourcePlatformResolver.resolve(trackUrl).id)
        assertNull(extractCreatorMediaUrl(trackUrl))
    }

    @Test
    fun globalSearchSourceFilterMatchesBothPodcastAndLegacyApplePodcasts() {
        fun sampleNote(platformId: String?, sourceUrl: String? = "https://example.com/ep") = NoteEntity(
            id = "n1",
            userId = "u1",
            content = "transcript",
            previewPlainText = "transcript",
            section = "inbox",
            sourceUrl = sourceUrl,
            sourcePlatformId = platformId,
            sourcePlatformName = "Podcast",
            createdAt = "2026-12-16T00:00:00Z",
            updatedAt = "2026-12-16T00:00:00Z",
        )

        assertTrue(sampleNote("podcast").matchesSourceFilter(GlobalSearchSourceFilter.PODCAST))
        assertTrue(sampleNote("apple_podcasts").matchesSourceFilter(GlobalSearchSourceFilter.PODCAST))
        assertFalse(sampleNote("youtube").matchesSourceFilter(GlobalSearchSourceFilter.PODCAST))
        assertTrue(sampleNote(null, sourceUrl = null).matchesSourceFilter(GlobalSearchSourceFilter.NOTES))
    }
}
