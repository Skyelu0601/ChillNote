package com.sponteoai.chillscript.data.remote

import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable

@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class NoteDto(
    val id: String,
    val content: String,
    val createdAt: String,
    val updatedAt: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val deletedAt: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val pinnedAt: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val tagIds: List<String>? = null,
    val version: Int? = null,
    val baseVersion: Int? = null,
    val mutationId: String? = null,
    val previousMutationId: String? = null,
    val clientUpdatedAt: String? = null,
    val lastModifiedByDeviceId: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val sourceURL: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val sourceTitle: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val sourcePlatformID: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val sourcePlatformName: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val sourceHost: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val sourceAuthorName: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val sourceAuthorHandle: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val sourceCapturedAt: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val section: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val importStatus: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val importJobId: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val importErrorCode: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val importStartedAt: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val importCompletedAt: String? = null,
)

@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class TagDto(
    val id: String,
    val name: String,
    val colorHex: String,
    val createdAt: String,
    val updatedAt: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val lastUsedAt: String? = null,
    val sortOrder: Int,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val parentId: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val deletedAt: String? = null,
    val version: Int? = null,
    val baseVersion: Int? = null,
    val mutationId: String? = null,
    val previousMutationId: String? = null,
    val clientUpdatedAt: String? = null,
    val lastModifiedByDeviceId: String? = null,
)

@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class SyncPayload(
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val protocolVersion: Int = 4,
    val cursor: String? = null,
    val deviceId: String? = null,
    val notes: List<NoteDto>,
    val tags: List<TagDto> = emptyList(),
    val hardDeletedNoteIds: List<String>? = null,
    val hardDeletedTagIds: List<String>? = null,
    val preferences: Map<String, String>? = null,
)

@Serializable
data class SyncChanges(
    val notes: List<NoteDto>,
    val tags: List<TagDto> = emptyList(),
    val hardDeletedNoteIds: List<String> = emptyList(),
    val hardDeletedTagIds: List<String> = emptyList(),
    val preferences: Map<String, String>? = null,
)

@Serializable
data class ConflictDto(
    val entityType: String,
    val id: String,
    val serverVersion: Int,
    val serverContent: String? = null,
    val clientContent: String? = null,
    val message: String,
)

@Serializable
data class SyncResponse(
    val cursor: String,
    val changes: SyncChanges,
    val conflicts: List<ConflictDto>,
    val forcedNoteIds: List<String> = emptyList(),
    val forcedTagIds: List<String> = emptyList(),
    val serverTime: String,
)
