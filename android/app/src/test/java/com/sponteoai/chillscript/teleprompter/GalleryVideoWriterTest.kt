package com.sponteoai.chillscript.teleprompter

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class GalleryVideoWriterTest {
    @get:Rule val temporary = TemporaryFolder()
    private fun video() = temporary.newFile().apply { writeBytes(ByteArray(32_768) { it.toByte() }) }

    @Test fun `provider calls and copy run off caller thread and publish only after close`() = runBlocking {
        val caller = Thread.currentThread()
        val file = video()
        var closed = false
        var published = false
        val output = object : ByteArrayOutputStream() {
            override fun write(bytes: ByteArray, offset: Int, length: Int) {
                assertNotSame(caller, Thread.currentThread())
                super.write(bytes, offset, length)
            }
            override fun close() { closed = true }
        }
        assertTrue(writeGalleryVideo(file,
            insert = { assertNotSame(caller, Thread.currentThread()); "entry" },
            open = { assertNotSame(caller, Thread.currentThread()); output },
            publish = {
                assertNotSame(caller, Thread.currentThread())
                assertTrue(closed)
                assertArrayEquals(file.readBytes(), output.toByteArray())
                published = true
            },
            delete = { fail("Successful save must not be deleted") },
        ))
        assertTrue(published)
    }

    @Test fun `missing output stream fails and removes inserted entry`() = runBlocking {
        var deleted = false
        assertFalse(writeGalleryVideo(video(), { "entry" }, { null },
            { fail("Must not publish missing output") }, { deleted = true }))
        assertTrue(deleted)
    }

    @Test fun `disk failure closes stream and removes partial video off caller thread`() = runBlocking {
        val caller = Thread.currentThread()
        var closed = false
        var deleted = false
        val output = object : OutputStream() {
            override fun write(value: Int) { throw IOException("Disk full") }
            override fun close() { closed = true }
        }
        assertFalse(writeGalleryVideo(video(), { "entry" }, { output },
            { fail("Must not publish partial output") }, {
                assertNotSame(caller, Thread.currentThread())
                deleted = true
            }))
        assertTrue(closed)
        assertTrue(deleted)
    }

    @Test fun `publication failure removes copied entry`() = runBlocking {
        var deleted = false
        assertFalse(writeGalleryVideo(video(), { "entry" }, { ByteArrayOutputStream() },
            { throw IOException("Publish failed") }, { deleted = true }))
        assertTrue(deleted)
    }

    @Test fun `cancellation stops copying and cleans up without reporting success`() = runBlocking {
        val file = video()
        var deleted = false
        var closed = false
        val save = async {
            val job = currentCoroutineContext()[Job]!!
            val output = object : ByteArrayOutputStream() {
                override fun write(bytes: ByteArray, offset: Int, length: Int) {
                    super.write(bytes, offset, length)
                    job.cancel()
                }
                override fun close() { closed = true }
            }
            writeGalleryVideo(file, { "entry" }, { output },
                { fail("Cancelled copy must not publish") }, { deleted = true })
        }
        try {
            save.await()
            fail("Cancellation must propagate")
        } catch (_: CancellationException) { }
        assertTrue(deleted)
        assertTrue(closed)
    }
}
