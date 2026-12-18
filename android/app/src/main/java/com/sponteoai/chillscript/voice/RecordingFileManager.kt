package com.sponteoai.chillscript.voice

import android.content.Context
import android.content.SharedPreferences
import android.media.MediaMetadataRetriever
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.time.Duration
import java.time.Instant
import java.util.UUID

data class PendingRecording(
    val file: File,
    val createdAt: Instant,
    val durationMillis: Long,
    val mimeType: String = "audio/mp4",
    val origin: PendingRecordingOrigin = PendingRecordingOrigin.VoiceRecording,
    val originalDisplayName: String? = null,
    val originalVideoMimeType: String? = null,
    val sourcePackage: String? = null,
    val ownerUserId: String? = null,
) {
    val durationText: String
        get() {
            val totalSeconds = (durationMillis / 1_000).coerceAtLeast(0)
            return "%d:%02d".format(totalSeconds / 60, totalSeconds % 60)
    }
}

enum class PendingRecordingOrigin(val persistedValue: String) {
    VoiceRecording("voice_recording"),
    SharedVideo("shared_video");

    companion object {
        fun fromPersistedValue(value: String?): PendingRecordingOrigin =
            entries.firstOrNull { it.persistedValue == value } ?: VoiceRecording
    }
}

/** Result reported back to the pending-recordings row that started the save. */
enum class PendingRecordingSaveOutcome {
    Saved,
    ConsentDeclined,
    Error,
}

@Suppress("UseKtx") // These writes need the boolean result from SharedPreferences.commit().
class RecordingFileManager internal constructor(
    private val directory: File,
    private val noteLinks: SharedPreferences,
    private val mediaMetadata: SharedPreferences,
    private val durationReader: (File) -> Long,
) {
    constructor(context: Context) : this(
        directory = File(context.filesDir, "PendingRecordings"),
        noteLinks = context.getSharedPreferences("pending_recording_note_links", Context.MODE_PRIVATE),
        mediaMetadata = context.getSharedPreferences("pending_recording_media_metadata", Context.MODE_PRIVATE),
        durationReader = ::readAudioDurationMillis,
    )

    fun createRecordingFile(ownerUserId: String? = null): File {
        ensureDirectory()
        val file = File(directory, "${UUID.randomUUID()}_${System.currentTimeMillis()}.m4a")
        if (!ownerUserId.isNullOrBlank()) {
            setOwnerUserId(file, ownerUserId)
        }
        return file
    }

    suspend fun pendingRecordingsForUser(
        ownerUserId: String,
        now: Instant = Instant.now(),
    ): List<PendingRecording> = pendingRecordings(now).filter { it.ownerUserId == ownerUserId }

    suspend fun claimLegacyUnownedRecordingsOnce(ownerUserId: String) = withContext(Dispatchers.IO) {
        if (mediaMetadata.getBoolean(KEY_LEGACY_OWNER_MIGRATION_DONE, false)) return@withContext
        ensureDirectory()
        val files = directory.listFiles { file -> file.isFile && file.extension.equals("m4a", ignoreCase = true) }
            ?: return@withContext
        files.forEach { file ->
            if (ownerUserId(file) == null) {
                setOwnerUserId(file, ownerUserId)
            }
        }
        mediaMetadata.edit().putBoolean(KEY_LEGACY_OWNER_MIGRATION_DONE, true).commit()
    }

    suspend fun clearUnownedRecordings() = withContext(Dispatchers.IO) {
        ensureDirectory()
        val files = directory.listFiles { file -> file.isFile && file.extension.equals("m4a", ignoreCase = true) }
            ?: emptyArray()
        var firstFailure: IOException? = null
        files.forEach { file ->
            if (ownerUserId(file) == null) {
                try {
                    deleteFileAndMetadata(file)
                } catch (error: IOException) {
                    if (firstFailure == null) firstFailure = error
                }
            }
        }
        mediaMetadata.edit().putBoolean(KEY_LEGACY_OWNER_MIGRATION_DONE, true).commit()
        firstFailure?.let { throw it }
    }

    suspend fun clearForUser(ownerUserId: String) = withContext(Dispatchers.IO) {
        ensureDirectory()
        val files = directory.listFiles { file -> file.isFile && file.extension.equals("m4a", ignoreCase = true) }
            ?: emptyArray()
        var firstFailure: IOException? = null
        files.forEach { file ->
            val recordedOwner = ownerUserId(file)
            if (recordedOwner == ownerUserId || recordedOwner == null) {
                try {
                    deleteFileAndMetadata(file)
                } catch (error: IOException) {
                    if (firstFailure == null) firstFailure = error
                }
            }
        }
        mediaMetadata.edit().putBoolean(KEY_LEGACY_OWNER_MIGRATION_DONE, true).commit()
        firstFailure?.let { throw it }
    }

    suspend fun pendingRecordings(now: Instant = Instant.now()): List<PendingRecording> = withContext(Dispatchers.IO) {
        ensureDirectory()
        val cutoff = now.minus(Duration.ofDays(7))
        val files = directory.listFiles { file -> file.isFile && file.extension.equals("m4a", ignoreCase = true) }
            ?: throw IOException("Could not list pending recordings directory")
        files
            .forEach { file ->
                if (Instant.ofEpochMilli(file.lastModified()).isBefore(cutoff)) {
                    if (file.delete() || !file.exists()) clearMetadata(file)
                }
            }
        files
            .filter { file -> file.isFile && file.length() > 0L }
            .map { file -> pendingRecording(file) }
            .sortedByDescending { it.createdAt }
    }

    fun setOwnerUserId(file: File, userId: String) {
        val saved = mediaMetadata.edit().putString(metadataKey(file, KEY_OWNER_USER_ID), userId).commit()
        if (!saved) throw IOException("Could not save pending recording owner")
    }

    fun ownerUserId(file: File): String? =
        mediaMetadata.getString(metadataKey(file, KEY_OWNER_USER_ID), null)

    fun mimeType(file: File): String =
        mediaMetadata.getString(metadataKey(file, KEY_MIME_TYPE), null) ?: "audio/mp4"

    fun setNoteId(file: File, noteId: String) {
        if (!noteLinks.edit().putString(file.name, noteId).commit()) {
            throw IOException("Could not save pending recording note link")
        }
    }

    fun noteId(file: File): String? = noteLinks.getString(file.name, null)

    fun complete(file: File) {
        deleteFileAndMetadata(file)
    }

    fun cancel(file: File) {
        deleteFileAndMetadata(file)
    }

    fun clearAll() {
        ensureDirectory()
        val files = directory.listFiles() ?: throw IOException("Could not list pending recordings directory")
        var firstFailure: IOException? = null
        files.forEach { file ->
            try {
                deleteFileAndMetadata(file)
            } catch (error: IOException) {
                if (firstFailure == null) firstFailure = error
            }
        }
        firstFailure?.let { throw it }
        val noteLinksCleared = noteLinks.edit().clear().commit()
        val mediaMetadataCleared = mediaMetadata.edit().clear().commit()
        if (!noteLinksCleared || !mediaMetadataCleared) {
            throw IOException("Could not clear pending recording metadata")
        }
    }

    private fun pendingRecording(file: File): PendingRecording {
        val persistedDuration = mediaMetadata.getLong(metadataKey(file, KEY_DURATION_MILLIS), -1L)
        return PendingRecording(
            file = file,
            createdAt = Instant.ofEpochMilli(file.lastModified()),
            durationMillis = persistedDuration.takeIf { it >= 0L } ?: durationReader(file),
            mimeType = mimeType(file),
            origin = PendingRecordingOrigin.fromPersistedValue(
                mediaMetadata.getString(metadataKey(file, KEY_ORIGIN), null),
            ),
            originalDisplayName = mediaMetadata.getString(metadataKey(file, KEY_ORIGINAL_NAME), null),
            originalVideoMimeType = mediaMetadata.getString(metadataKey(file, KEY_ORIGINAL_VIDEO_MIME), null),
            sourcePackage = mediaMetadata.getString(metadataKey(file, KEY_SOURCE_PACKAGE), null),
            ownerUserId = mediaMetadata.getString(metadataKey(file, KEY_OWNER_USER_ID), null),
        )
    }

    private fun deleteFileAndMetadata(file: File) {
        if (file.exists() && !file.delete()) {
            throw IOException("Could not remove pending recording ${file.name}")
        }
        clearMetadata(file)
    }

    private fun clearMetadata(file: File) {
        val noteLinkCleared = noteLinks.edit().remove(file.name).commit()
        val mediaMetadataCleared = mediaMetadata.edit()
            .remove(metadataKey(file, KEY_ORIGIN))
            .remove(metadataKey(file, KEY_MIME_TYPE))
            .remove(metadataKey(file, KEY_ORIGINAL_NAME))
            .remove(metadataKey(file, KEY_ORIGINAL_VIDEO_MIME))
            .remove(metadataKey(file, KEY_SOURCE_PACKAGE))
            .remove(metadataKey(file, KEY_OWNER_USER_ID))
            .remove(metadataKey(file, KEY_DURATION_MILLIS))
            .commit()
        if (!noteLinkCleared || !mediaMetadataCleared) {
            throw IOException("Could not clear pending recording metadata")
        }
    }

    private fun metadataKey(file: File, field: String) = "${file.name}:$field"

    private fun ensureDirectory() {
        if (directory.isDirectory) return
        if (!directory.mkdirs() && !directory.isDirectory) {
            throw IOException("Could not create pending recordings directory")
        }
    }

    private companion object {
        const val KEY_ORIGIN = "origin"
        const val KEY_MIME_TYPE = "mime_type"
        const val KEY_ORIGINAL_NAME = "original_name"
        const val KEY_ORIGINAL_VIDEO_MIME = "original_video_mime"
        const val KEY_SOURCE_PACKAGE = "source_package"
        const val KEY_OWNER_USER_ID = "owner_user_id"
        const val KEY_DURATION_MILLIS = "duration_millis"
        const val KEY_LEGACY_OWNER_MIGRATION_DONE = "__legacy_owner_migration_done__"

        private fun readAudioDurationMillis(file: File): Long {
            val retriever = MediaMetadataRetriever()
            return try {
                retriever.setDataSource(file.absolutePath)
                retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0
            } catch (_: Throwable) {
                0
            } finally {
                runCatching { retriever.release() }
            }
        }
    }
}
