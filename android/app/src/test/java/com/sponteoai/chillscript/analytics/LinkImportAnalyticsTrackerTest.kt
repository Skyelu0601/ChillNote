package com.sponteoai.chillscript.analytics

import com.sponteoai.chillscript.data.local.NoteEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.util.UUID

class LinkImportAnalyticsTrackerTest {
    private class FakeStore : LinkImportAnalyticsStore {
        private var startMillis: Long? = null
        val results = mutableSetOf<String>()
        val creations = mutableSetOf<String>()

        override fun getOrSetObservationStartMillis(nowMillis: Long): Long {
            return startMillis ?: nowMillis.also { startMillis = it }
        }

        override fun claimResult(jobId: String): Boolean = results.add(jobId)

        override fun claimCreation(operationId: String): Boolean = creations.add(operationId)
    }

    private val cutoff = Instant.parse("2026-12-16T03:00:00Z")

    private fun importedNote(
        id: String = UUID.randomUUID().toString(),
        status: String = "completed",
        content: String = "Saved transcript",
        jobId: String? = UUID.randomUUID().toString(),
        errorCode: String? = null,
        completedAt: Instant? = cutoff.plusSeconds(1),
        sourcePlatformId: String? = "tiktok",
    ) = NoteEntity(
        id = id,
        userId = "account",
        content = content,
        createdAt = cutoff.toString(),
        updatedAt = cutoff.toString(),
        sourceUrl = "https://example.com/private-video",
        sourcePlatformId = sourcePlatformId,
        importStatus = status,
        importJobId = jobId,
        importErrorCode = errorCode,
        importCompletedAt = completedAt?.toString(),
    )

    @Test
    fun historicalImportsSeedCreationLedgerWithoutEmittingEvents() {
        val store = FakeStore()
        val tracker = LinkImportAnalyticsTracker(store, nowMillis = cutoff.toEpochMilli())
        val old = importedNote(completedAt = cutoff.minusSeconds(10))

        assertTrue(tracker.observe(old).isEmpty())
        assertFalse(store.claimCreation(old.id.lowercase()))

        val restarted = LinkImportAnalyticsTracker(store, nowMillis = cutoff.plusSeconds(10).toEpochMilli())
        assertTrue(restarted.observe(old).isEmpty())
    }

    @Test
    fun completionAndFailureEmitOncePerJobAndSanitizeErrorCodes() {
        val store = FakeStore()
        val tracker = LinkImportAnalyticsTracker(store, nowMillis = cutoff.toEpochMilli())

        val blankNote = importedNote(content = " \n ")
        assertTrue(tracker.observe(blankNote).isEmpty())

        val completedNote = blankNote.copy(content = "Saved transcript")
        val events = tracker.observe(completedNote)
        assertEquals(listOf("video_transcription_completed", "creation_completed"), events.map { it.name })
        assertEquals(completedNote.importJobId, events.first().properties["attempt_id"])
        assertEquals("tiktok", events.first().properties["source_platform"])
        assertEquals("video_transcript", events[1].properties["creation_type"])
        assertEquals("shared_link", events[1].properties["entry_point"])
        assertFalse(events.toString().contains("private-video"))
        assertTrue(tracker.observe(completedNote).isEmpty())

        val restarted = LinkImportAnalyticsTracker(store, nowMillis = cutoff.plusSeconds(10).toEpochMilli())
        assertTrue(restarted.observe(completedNote).isEmpty())

        val rawErrorNote = importedNote(status = "failed", errorCode = "a private backend error message")
        val rawFailure = restarted.observe(rawErrorNote)
        assertEquals(listOf("video_transcription_failed"), rawFailure.map { it.name })
        assertEquals("import_failed", rawFailure.first().properties["error_code"])
        assertTrue(restarted.observe(rawErrorNote).isEmpty())

        val knownErrorNote = importedNote(status = "failed", errorCode = "private_or_unavailable_video")
        val knownFailure = restarted.observe(knownErrorNote)
        assertEquals(listOf("video_transcription_failed"), knownFailure.map { it.name })
        assertEquals("private_or_unavailable_video", knownFailure.first().properties["error_code"])

        // Retrying a failed note with a new job ID emits completion + one creation_completed.
        val retried = rawErrorNote.copy(
            importJobId = UUID.randomUUID().toString(),
            importStatus = "completed",
            importErrorCode = null,
        )
        val retryEvents = restarted.observe(retried)
        assertEquals(listOf("video_transcription_completed", "creation_completed"), retryEvents.map { it.name })

        // A second completion on the same note does not double-count creation_completed.
        val reprocessed = retried.copy(importJobId = UUID.randomUUID().toString())
        assertEquals(listOf("video_transcription_completed"), restarted.observe(reprocessed).map { it.name })
    }
}
