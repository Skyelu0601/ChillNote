package com.sponteoai.chillscript.analytics

import java.security.MessageDigest
import java.time.Instant
import kotlin.math.abs

/** Count successful authentication only when Auth created the account during this flow. */
internal class SignUpTracker(
    private val alreadyRecorded: (String) -> Boolean,
    private val markRecorded: (String) -> Unit,
    private val emit: (String) -> Unit,
) {
    @Synchronized
    fun record(
        userId: String,
        createdAt: String?,
        method: String,
        flowStartedAt: Long?,
        completedAt: Long,
        serverIssuedAt: Long?,
    ) {
        if (userId.isBlank() || method !in setOf("email", "google", "apple")) return
        val start = flowStartedAt ?: return
        val created = runCatching { Instant.parse(createdAt).toEpochMilli() }.getOrNull() ?: return
        // No age-based fallback: a recently created account can still be a returning login.
        if (start > completedAt || completedAt - start > MAX_FLOW_AGE_MS) return
        if (serverIssuedAt == null || abs(completedAt - serverIssuedAt) > MAX_CLOCK_DIFFERENCE_MS) return
        // Translate local device start/end timestamps into server clock domain so normal
        // sub-5s device clock skew does not drop genuine sign-ups.
        val clockOffset = serverIssuedAt - completedAt
        val adjustedStart = start + clockOffset
        val adjustedCompleted = serverIssuedAt
        if (created < adjustedStart || created > adjustedCompleted) return
        val key = MessageDigest.getInstance("SHA-256").digest(userId.toByteArray())
            .joinToString("") { "%02x".format(it) }
        if (alreadyRecorded(key)) return
        emit(method)
        markRecorded(key)
    }

    companion object {
        const val MAX_FLOW_AGE_MS = 60 * 60 * 1_000L
        // Session timestamps have second precision; skip visibly unsynchronised device clocks.
        const val MAX_CLOCK_DIFFERENCE_MS = 5_000L
    }
}
