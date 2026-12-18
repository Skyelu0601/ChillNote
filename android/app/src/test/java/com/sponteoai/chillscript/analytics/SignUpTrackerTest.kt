package com.sponteoai.chillscript.analytics

import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class SignUpTrackerTest {
    private val start = Instant.parse("2026-10-31T12:00:00Z").toEpochMilli()
    private val recorded = mutableSetOf<String>()
    private val events = mutableListOf<String>()
    private fun tracker(emit: (String) -> Unit = events::add) = SignUpTracker(
        recorded::contains, { recorded.add(it) }, emit,
    )

    private fun record(
        userId: String = "private-user-id",
        createdAt: String? = Instant.ofEpochMilli(start + 1_000).toString(),
        method: String = "google",
        flowStart: Long? = start,
        completed: Long = start + 2_000,
        serverIssued: Long? = completed,
        target: SignUpTracker = tracker(),
    ) = target.record(userId, createdAt, method, flowStart, completed, serverIssued)

    @Test fun newAccountIsEmittedOnceAcrossTrackerRecreationWithoutSendingIdentity() {
        record()
        record(target = tracker())
        assertEquals(listOf("google"), events)
        assertEquals(1, recorded.size)
        assertFalse(recorded.single().contains("private-user-id"))
    }

    @Test fun oldAccountsAndEvenRecentlyCreatedReturningAccountsAreExcluded() {
        record(createdAt = "2025-01-01T00:00:00Z")
        record(createdAt = Instant.ofEpochMilli(start - 1).toString())
        assertEquals(emptyList<String>(), events)
    }

    @Test fun emailCreationBeforeCodeVerificationAndAppleOAuthAreSupported() {
        record(userId = "email-user", method = "email", completed = start + 60_000)
        record(userId = "apple-user", method = "apple", completed = start + 20_000)
        assertEquals(listOf("email", "apple"), events)
    }

    @Test fun missingInvalidFutureAndExpiredEvidenceIsExcluded() {
        record(createdAt = null)
        record(createdAt = "invalid")
        record(flowStart = null)
        record(createdAt = Instant.ofEpochMilli(start + 3_000).toString())
        record(completed = start - 1)
        record(completed = start + SignUpTracker.MAX_FLOW_AGE_MS + 1)
        record(serverIssued = null)
        record(serverIssued = start - 60_000)
        record(method = "restore")
        record(userId = "")
        assertEquals(emptyList<String>(), events)
        assertEquals(emptySet<String>(), recorded)
    }

    @Test fun timestampOffsetsAreComparedAsInstants() {
        record(createdAt = "2026-10-31T20:00:01+08:00")
        assertEquals(listOf("google"), events)
    }

    @Test fun smallDeviceClockSkewWithinThresholdStillEmitsSignUp() {
        // Device clock is 2s ahead of server clock (within 5s tolerance).
        record(
            userId = "skew-fast",
            createdAt = Instant.ofEpochMilli(start - 1_000).toString(),
            flowStart = start,
            completed = start + 2_000,
            serverIssued = start,
        )
        // Device clock is 2s behind server clock (within 5s tolerance).
        record(
            userId = "skew-slow",
            createdAt = Instant.ofEpochMilli(start + 3_000).toString(),
            flowStart = start,
            completed = start + 2_000,
            serverIssued = start + 4_000,
        )
        assertEquals(listOf("google", "google"), events)
    }

    @Test fun unsuccessfulQueueDoesNotConsumeDeduplication() {
        runCatching { record(target = tracker { throw IllegalStateException("unavailable") }) }
        assertEquals(emptySet<String>(), recorded)
        record()
        assertEquals(listOf("google"), events)
    }
}
