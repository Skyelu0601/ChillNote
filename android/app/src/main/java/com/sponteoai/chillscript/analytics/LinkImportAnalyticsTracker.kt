package com.sponteoai.chillscript.analytics

import android.content.SharedPreferences
import com.sponteoai.chillscript.data.local.NoteEntity
import java.time.Instant
import java.util.Locale

data class AnalyticsEvent(
    val name: String,
    val properties: Map<String, Any>,
)

internal interface LinkImportAnalyticsStore {
    fun getOrSetObservationStartMillis(nowMillis: Long): Long
    fun claimResult(jobId: String): Boolean
    fun claimCreation(operationId: String): Boolean
}

internal class SharedPreferencesLinkImportAnalyticsStore(
    private val preferences: SharedPreferences,
    private val completedOperationsKey: String,
) : LinkImportAnalyticsStore {
    override fun getOrSetObservationStartMillis(nowMillis: Long): Long {
        if (preferences.contains(ObservationStartKey)) {
            return preferences.getLong(ObservationStartKey, nowMillis)
        }
        preferences.edit().putLong(ObservationStartKey, nowMillis).apply()
        return nowMillis
    }

    override fun claimResult(jobId: String): Boolean = claim(LinkImportResultsKey, jobId)

    override fun claimCreation(operationId: String): Boolean = claim(completedOperationsKey, operationId)

    private fun claim(key: String, id: String): Boolean {
        val claimed = preferences.getStringSet(key, emptySet()).orEmpty().toMutableSet()
        if (!claimed.add(id)) return false
        preferences.edit().putStringSet(key, claimed).apply()
        return true
    }

    companion object {
        private const val ObservationStartKey = "link_import_observation_started_at_ms"
        private const val LinkImportResultsKey = "link_import_results"
    }
}

/**
 * Mirrors iOS LinkImportAnalyticsTracker so Android link imports report completion,
 * failure diagnostics, and deduplicated creation_completed without leaking URLs or raw errors.
 */
internal class LinkImportAnalyticsTracker(
    private val store: LinkImportAnalyticsStore,
    nowMillis: Long = System.currentTimeMillis(),
) {
    private val startedAtMillis: Long = store.getOrSetObservationStartMillis(nowMillis)

    fun observe(note: NoteEntity): List<AnalyticsEvent> {
        val jobId = note.importJobId?.trim().orEmpty()
        if (note.sourceUrl == null || note.deletedAt != null || jobId.isEmpty()) return emptyList()
        if (note.importStatus != "completed" && note.importStatus != "failed") return emptyList()

        val operationId = note.id.lowercase(Locale.ROOT)
        val completedAtMillis = note.importCompletedAt?.let { raw ->
            runCatching { Instant.parse(raw).toEpochMilli() }.getOrNull()
        }
        // A sync scan includes historical notes from before this install observed imports.
        if (completedAtMillis == null || completedAtMillis < startedAtMillis) {
            if (note.importStatus == "completed") store.claimCreation(operationId)
            return emptyList()
        }

        if (note.importStatus == "completed" && note.content.isBlank()) return emptyList()
        if (!store.claimResult(jobId)) return emptyList()

        val baseProperties = mapOf<String, Any>(
            "operation_id" to operationId,
            "attempt_id" to jobId,
            "source_platform" to (note.sourcePlatformId?.takeIf { it.isNotBlank() } ?: "unknown"),
            "surface" to "main_app",
            "outcome_source" to "client_observed",
            "diagnostic_schema" to 3,
        )

        if (note.importStatus == "failed") {
            val errorCode = sanitizeImportErrorCode(note.importErrorCode)
            return listOf(
                AnalyticsEvent(
                    name = "video_transcription_failed",
                    properties = baseProperties + ("error_code" to errorCode),
                ),
            )
        }

        val events = mutableListOf(
            AnalyticsEvent(
                name = "video_transcription_completed",
                properties = baseProperties,
            ),
        )
        if (store.claimCreation(operationId)) {
            events += AnalyticsEvent(
                name = "creation_completed",
                properties = baseProperties + mapOf(
                    "creation_type" to "video_transcript",
                    "entry_point" to "shared_link",
                ),
            )
        }
        return events
    }

    companion object {
        // Bounded server/client reason codes only; arbitrary strings collapse to import_failed.
        val AllowedImportErrorCodes: Set<String> = setOf(
            "insufficient_credits",
            "job_start_failed",
            "transcription_failed",
            "unsupported_url",
            "timeout",
            "episode_too_long",
            "invalid_tiktok_url",
            "resolver_not_configured",
            "short_link_resolve_failed",
            "metadata_fetch_failed",
            "media_fetch_failed",
            "media_fetch_forbidden",
            "media_fetch_login_required",
            "media_fetch_rate_limited",
            "media_too_large",
            "live_stream_unavailable",
            "photo_no_text",
            "transcription_timeout",
            "transcription_empty",
            "private_or_unavailable_video",
            "rate_limited",
            "server_configuration_error",
        )

        fun sanitizeImportErrorCode(rawCode: String?): String =
            if (rawCode != null && rawCode in AllowedImportErrorCodes) rawCode else "import_failed"
    }
}
