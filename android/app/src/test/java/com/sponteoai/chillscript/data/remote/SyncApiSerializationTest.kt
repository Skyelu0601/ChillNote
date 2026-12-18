package com.sponteoai.chillscript.data.remote

import com.sponteoai.chillscript.data.local.NoteEntity
import com.sponteoai.chillscript.data.local.shouldKeepDeletedImportInTrash
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SyncApiSerializationTest {
    @Test
    fun alwaysEncodesProtocolVersionFourAndClearableNullFields() {
        val api = SyncApi()
        val payload = SyncPayload(
            protocolVersion = 4,
            cursor = "12",
            deviceId = "android-test-device",
            notes = listOf(
                NoteDto(
                    id = "note-1",
                    content = "Updated note",
                    createdAt = "2026-12-16T00:00:00Z",
                    updatedAt = "2026-12-16T00:01:00Z",
                    deletedAt = null,
                    pinnedAt = null,
                    tagIds = emptyList(),
                    version = null,
                    baseVersion = 0,
                    mutationId = "mut-1",
                    previousMutationId = null,
                    clientUpdatedAt = "2026-12-16T00:01:00Z",
                    lastModifiedByDeviceId = "android-test-device",
                    sourceURL = null,
                    section = "inbox",
                    importStatus = null,
                    importJobId = null,
                    importErrorCode = null,
                    importStartedAt = null,
                    importCompletedAt = null,
                ),
            ),
            tags = listOf(
                TagDto(
                    id = "tag-1",
                    name = "Ideas",
                    colorHex = "#123456",
                    createdAt = "2026-12-16T00:00:00Z",
                    updatedAt = "2026-12-16T00:01:00Z",
                    lastUsedAt = null,
                    sortOrder = 0,
                    parentId = null,
                    deletedAt = null,
                    version = null,
                    baseVersion = 0,
                    mutationId = "tag-mut-1",
                    previousMutationId = null,
                    clientUpdatedAt = "2026-12-16T00:01:00Z",
                    lastModifiedByDeviceId = "android-test-device",
                ),
            ),
        )

        val encoded = api.encodePayload(payload)
        val root = Json.parseToJsonElement(encoded).jsonObject

        assertEquals(4, root["protocolVersion"]?.jsonPrimitive?.int)

        val noteJson = root["notes"]!!.jsonArray.single().jsonObject
        assertEquals(JsonNull, noteJson["deletedAt"])
        assertEquals(JsonNull, noteJson["pinnedAt"])
        assertEquals(JsonNull, noteJson["sourceURL"])
        assertEquals(JsonNull, noteJson["importStatus"])
        assertEquals(JsonNull, noteJson["importJobId"])
        assertEquals(JsonNull, noteJson["importErrorCode"])
        assertEquals(0, noteJson["baseVersion"]?.jsonPrimitive?.int)
        assertFalse("version must be omitted when null for server compatibility", "version" in noteJson)

        val tagJson = root["tags"]!!.jsonArray.single().jsonObject
        assertEquals(JsonNull, tagJson["parentId"])
        assertEquals(JsonNull, tagJson["deletedAt"])
        assertEquals(JsonNull, tagJson["lastUsedAt"])
        assertEquals(0, tagJson["baseVersion"]?.jsonPrimitive?.int)
        assertFalse("tag version must be omitted when null for server compatibility", "version" in tagJson)
    }

    @Test
    fun keepsDeletedInProgressImportInTrashWhenServerForcesCompletion() {
        val trashedImport = NoteEntity(
            id = "import-1",
            userId = "user-1",
            content = "placeholder",
            createdAt = "2026-12-16T00:00:00Z",
            updatedAt = "2026-12-16T00:01:00Z",
            deletedAt = "2026-12-16T00:01:00Z",
            importStatus = "queued",
            importJobId = "job-1",
            needsSync = true,
        )

        // Deleted during in-flight sync
        assertTrue(
            shouldKeepDeletedImportInTrash(
                local = trashedImport,
                remoteDeletedAt = null,
                isForced = true,
                isConflicted = false,
                wasUploadedUnchanged = false,
            ),
        )

        // Deleted before upload (already cleared needsSync by markNoteSyncedIfUnchanged)
        assertTrue(
            shouldKeepDeletedImportInTrash(
                local = trashedImport.copy(needsSync = false),
                remoteDeletedAt = null,
                isForced = true,
                isConflicted = false,
                wasUploadedUnchanged = true,
            ),
        )

        // Confirmed version conflict still resolves with server version
        assertFalse(
            shouldKeepDeletedImportInTrash(
                local = trashedImport,
                remoteDeletedAt = null,
                isForced = true,
                isConflicted = true,
                wasUploadedUnchanged = true,
            ),
        )

        // Already completed non-in-progress note is not intercepted
        assertFalse(
            shouldKeepDeletedImportInTrash(
                local = trashedImport.copy(importStatus = "completed"),
                remoteDeletedAt = null,
                isForced = true,
                isConflicted = false,
                wasUploadedUnchanged = true,
            ),
        )
    }
}
