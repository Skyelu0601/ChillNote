package com.sponteoai.chillscript.voice

import android.content.SharedPreferences
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class RecordingFileManagerIsolationTest {
    @Test
    fun isolatesPendingRecordingsByOwnerUserId() = runBlocking {
        val manager = newManager()
        val fileA = manager.createRecordingFile(ownerUserId = "user-a").apply { writeBytes(byteArrayOf(1, 2, 3)) }
        val fileB = manager.createRecordingFile(ownerUserId = "user-b").apply { writeBytes(byteArrayOf(4, 5, 6)) }
        val legacy = manager.createRecordingFile().apply { writeBytes(byteArrayOf(7, 8, 9)) }

        assertEquals("user-a", manager.ownerUserId(fileA))
        assertEquals("user-b", manager.ownerUserId(fileB))
        assertNull(manager.ownerUserId(legacy))

        assertEquals(listOf(fileA), manager.pendingRecordingsForUser("user-a").map { it.file })
        assertEquals(listOf(fileB), manager.pendingRecordingsForUser("user-b").map { it.file })
        assertTrue(manager.pendingRecordingsForUser("user-c").isEmpty())
    }

    @Test
    fun claimsLegacyUnownedRecordingsOnceForExistingSignedInUserOnly() = runBlocking {
        val manager = newManager()
        val legacy = manager.createRecordingFile().apply { writeBytes(byteArrayOf(1, 2, 3)) }
        val ownedByB = manager.createRecordingFile(ownerUserId = "user-b").apply { writeBytes(byteArrayOf(4, 5, 6)) }

        manager.claimLegacyUnownedRecordingsOnce("user-a")
        assertEquals("user-a", manager.ownerUserId(legacy))
        assertEquals("user-b", manager.ownerUserId(ownedByB))

        // A later unowned file must not be claimed once the one-time upgrade migration finished.
        val unexpectedUnowned = manager.createRecordingFile().apply { writeBytes(byteArrayOf(9, 9)) }
        manager.claimLegacyUnownedRecordingsOnce("user-c")
        assertNull(manager.ownerUserId(unexpectedUnowned))
        assertTrue(manager.pendingRecordingsForUser("user-c").isEmpty())
    }

    @Test
    fun clearUnownedRemovesLegacyFilesWithoutTouchingOwnedRecordings() = runBlocking {
        val manager = newManager()
        val ownedByA = manager.createRecordingFile(ownerUserId = "user-a").apply { writeBytes(byteArrayOf(1, 2)) }
        val legacy = manager.createRecordingFile().apply { writeBytes(byteArrayOf(3, 4)) }

        manager.clearUnownedRecordings()

        assertTrue(ownedByA.exists())
        assertFalse(legacy.exists())
        assertEquals(listOf(ownedByA), manager.pendingRecordingsForUser("user-a").map { it.file })
        assertTrue(manager.pendingRecordingsForUser("user-b").isEmpty())
    }

    @Test
    fun clearForUserDeletesOnlyTargetUsersAndUnownedRecordings() = runBlocking {
        val manager = newManager()
        val fileA = manager.createRecordingFile(ownerUserId = "user-a").apply { writeBytes(byteArrayOf(1, 2)) }
        val fileB = manager.createRecordingFile(ownerUserId = "user-b").apply { writeBytes(byteArrayOf(3, 4)) }
        val legacy = manager.createRecordingFile().apply { writeBytes(byteArrayOf(5, 6)) }

        manager.clearForUser("user-a")

        assertFalse(fileA.exists())
        assertFalse(legacy.exists())
        assertTrue(fileB.exists())
        assertTrue(manager.pendingRecordingsForUser("user-a").isEmpty())
        assertEquals(listOf(fileB), manager.pendingRecordingsForUser("user-b").map { it.file })
    }

    private fun newManager(): RecordingFileManager {
        val dir = Files.createTempDirectory("pending-recordings-isolation").toFile()
        return RecordingFileManager(
            directory = dir,
            noteLinks = InMemorySharedPreferences(),
            mediaMetadata = InMemorySharedPreferences(),
            durationReader = { 12_000L },
        )
    }

    private class InMemorySharedPreferences : SharedPreferences {
        private val values = LinkedHashMap<String, Any?>()

        override fun getAll(): MutableMap<String, *> = LinkedHashMap(values)
        override fun getString(key: String?, defValue: String?): String? = values[key] as? String ?: defValue
        @Suppress("UNCHECKED_CAST")
        override fun getStringSet(key: String?, defValues: MutableSet<String>?): MutableSet<String>? =
            (values[key] as? Set<String>)?.toMutableSet() ?: defValues
        override fun getInt(key: String?, defValue: Int): Int = values[key] as? Int ?: defValue
        override fun getLong(key: String?, defValue: Long): Long = values[key] as? Long ?: defValue
        override fun getFloat(key: String?, defValue: Float): Float = values[key] as? Float ?: defValue
        override fun getBoolean(key: String?, defValue: Boolean): Boolean = values[key] as? Boolean ?: defValue
        override fun contains(key: String?): Boolean = values.containsKey(key)
        override fun edit(): SharedPreferences.Editor = Editor(values)
        override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit
        override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener?) = Unit

        private class Editor(private val target: MutableMap<String, Any?>) : SharedPreferences.Editor {
            private var clearAll = false
            private val updates = LinkedHashMap<String, Any?>()
            private val removals = LinkedHashSet<String>()

            override fun putString(key: String?, value: String?): SharedPreferences.Editor = apply {
                if (key != null) updates[key] = value
            }
            override fun putStringSet(key: String?, values: MutableSet<String>?): SharedPreferences.Editor = apply {
                if (key != null) updates[key] = values?.toSet()
            }
            override fun putInt(key: String?, value: Int): SharedPreferences.Editor = apply {
                if (key != null) updates[key] = value
            }
            override fun putLong(key: String?, value: Long): SharedPreferences.Editor = apply {
                if (key != null) updates[key] = value
            }
            override fun putFloat(key: String?, value: Float): SharedPreferences.Editor = apply {
                if (key != null) updates[key] = value
            }
            override fun putBoolean(key: String?, value: Boolean): SharedPreferences.Editor = apply {
                if (key != null) updates[key] = value
            }
            override fun remove(key: String?): SharedPreferences.Editor = apply {
                if (key != null) {
                    updates.remove(key)
                    removals.add(key)
                }
            }
            override fun clear(): SharedPreferences.Editor = apply {
                clearAll = true
                updates.clear()
                removals.clear()
            }
            override fun commit(): Boolean {
                apply()
                return true
            }
            override fun apply() {
                if (clearAll) target.clear()
                removals.forEach { target.remove(it) }
                updates.forEach { (k, v) ->
                    if (v == null) target.remove(k) else target[k] = v
                }
            }
        }
    }
}
