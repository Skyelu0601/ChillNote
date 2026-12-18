package com.sponteoai.chillscript.teleprompter

import java.io.File
import java.io.IOException
import java.io.OutputStream
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext

/** All provider calls and file access run off the UI thread, including failure cleanup. */
internal suspend fun <T : Any> writeGalleryVideo(
    file: File,
    insert: () -> T,
    open: (T) -> OutputStream?,
    publish: (T) -> Unit,
    delete: (T) -> Unit,
): Boolean = withContext(Dispatchers.IO) {
    var entry: T? = null
    try {
        currentCoroutineContext().ensureActive()
        val destination = insert().also { entry = it }
        val output = open(destination) ?: throw IOException("Gallery output stream unavailable")
        output.use { target ->
            file.inputStream().use { source ->
                val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
                while (true) {
                    currentCoroutineContext().ensureActive()
                    val count = source.read(buffer)
                    if (count < 0) break
                    target.write(buffer, 0, count)
                }
            }
        }
        currentCoroutineContext().ensureActive()
        publish(destination)
        true
    } catch (error: Exception) {
        entry?.let { runCatching { delete(it) } }
        if (error is CancellationException) throw error
        false
    }
}
