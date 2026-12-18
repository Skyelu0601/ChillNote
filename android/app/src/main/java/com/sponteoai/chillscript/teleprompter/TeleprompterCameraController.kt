package com.sponteoai.chillscript.teleprompter

import android.Manifest
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Matrix
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.media.MediaMuxer
import android.os.Build
import android.provider.MediaStore
import android.util.Log
import androidx.camera.core.CameraSelector
import androidx.camera.core.DynamicRange
import androidx.camera.core.MirrorMode
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.video.FileOutputOptions
import androidx.camera.video.Quality
import androidx.camera.video.QualitySelector
import androidx.camera.video.Recorder
import androidx.camera.video.Recording
import androidx.camera.video.VideoCapture
import androidx.camera.video.VideoRecordEvent
import androidx.camera.view.PreviewView
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.LifecycleOwner
import com.sponteoai.chillscript.R
import java.io.File
import java.nio.ByteBuffer
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

data class TeleprompterClip(
    val id: String,
    val file: File,
    val durationMillis: Long,
    val thumbnail: Bitmap?,
)

class TeleprompterCameraController(
    private val context: Context,
    private val lifecycleOwner: LifecycleOwner,
) {
    val clips = mutableStateListOf<TeleprompterClip>()
    var isRecording by mutableStateOf(false)
        private set
    var recordedMillis by mutableLongStateOf(0L)
        private set
    var isFrontCamera by mutableStateOf(true)
        private set
    var quality by mutableStateOf(Quality.FHD)
        private set
    var supportedQualities by mutableStateOf<List<Quality>>(emptyList())
        private set
    var errorMessage by mutableStateOf<String?>(null)
    var exporting by mutableStateOf(false)
        private set
    var exportedFile by mutableStateOf<File?>(null)
        private set

    private var provider: ProcessCameraProvider? = null
    private var previewView: PreviewView? = null
    private var videoCapture: VideoCapture<Recorder>? = null
    private var activeRecording: Recording? = null
    private var exportedTempFile: File? = null
    private var isCleaningUp = false
    private var bindRequestId = 0

    fun attach(view: PreviewView) {
        previewView = view
        val hasCamera = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        val hasMicrophone = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        if (hasCamera && hasMicrophone) bind()
    }

    fun onPermissionsGranted() = bind()

    fun switchCamera() {
        if (isRecording || clips.isNotEmpty()) return
        isFrontCamera = !isFrontCamera
        supportedQualities = emptyList()
        videoCapture = null
        provider?.unbindAll()
        bind()
    }

    fun updateQuality(next: Quality) {
        if (isRecording || clips.isNotEmpty() || next == quality || next !in supportedQualities) return
        bind(requestedQuality = next)
    }

    fun startRecording(onRecordingStarted: () -> Unit = {}) {
        if (isCleaningUp) return
        val capture = videoCapture ?: run {
            errorMessage = context.getString(R.string.teleprompter_error_camera_unavailable)
            return
        }
        if (activeRecording != null) return
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED
        ) {
            errorMessage = context.getString(R.string.teleprompter_error_permission_required)
            return
        }
        if (clips.size >= MAX_CLIP_COUNT) {
            errorMessage = context.getString(R.string.teleprompter_error_too_many_clips)
            return
        }
        if (context.cacheDir.usableSpace <= MINIMUM_FREE_DISK_BYTES) {
            errorMessage = context.getString(R.string.teleprompter_error_low_storage)
            return
        }
        val dir = File(context.cacheDir, "teleprompter").apply { mkdirs() }
        val file = File(dir, "clip-${UUID.randomUUID()}.mp4")
        var pending = capture.output.prepareRecording(context, FileOutputOptions.Builder(file).build())
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            pending = pending.withAudioEnabled()
        }
        recordedMillis = 0
        activeRecording = pending.start(ContextCompat.getMainExecutor(context)) { event ->
            when (event) {
                is VideoRecordEvent.Start -> {
                    isRecording = true
                    onRecordingStarted()
                }
                is VideoRecordEvent.Status -> {
                    recordedMillis = event.recordingStats.recordedDurationNanos / 1_000_000
                    if (recordedMillis >= MAX_CLIP_DURATION_MILLIS) activeRecording?.stop()
                }
                is VideoRecordEvent.Finalize -> {
                    isRecording = false
                    activeRecording = null
                    if (isCleaningUp) {
                        file.delete()
                    } else if (!event.hasError() && file.length() > 0) {
                        val clipId = UUID.randomUUID().toString()
                        val durationMillis = event.recordingStats.recordedDurationNanos / 1_000_000
                        clips += TeleprompterClip(
                            id = clipId,
                            file = file,
                            durationMillis = durationMillis,
                            thumbnail = null,
                        )
                        java.util.concurrent.Executors.newSingleThreadExecutor().let { exec ->
                            exec.execute {
                                val thumb = runCatching { thumbnailFor(file) }.getOrNull()
                                ContextCompat.getMainExecutor(context).execute {
                                    if (!isCleaningUp && thumb != null) {
                                        val index = clips.indexOfFirst { it.id == clipId }
                                        if (index >= 0) {
                                            clips[index] = clips[index].copy(thumbnail = thumb)
                                        }
                                    }
                                }
                                exec.shutdown()
                            }
                        }
                    } else {
                        file.delete()
                        event.cause?.let { Log.w(TAG, "Video recording failed", it) }
                        errorMessage = context.getString(R.string.teleprompter_error_record_failed)
                    }
                }
            }
        }
    }

    fun stopRecording() {
        activeRecording?.stop()
    }

    fun removeClip(clip: TeleprompterClip) {
        if (isRecording) return
        clips.removeAll { it.id == clip.id }
        clip.file.delete()
    }

    fun moveClip(from: Int, to: Int) {
        if (from !in clips.indices || to !in clips.indices || from == to) return
        val clip = clips.removeAt(from)
        clips.add(to, clip)
    }

    suspend fun export(): File? {
        if (clips.isEmpty() || isRecording || exporting) return null
        exporting = true
        errorMessage = null
        return try {
            val dir = File(context.filesDir, "exports").apply { mkdirs() }
            val output = File(dir, "ChillScript-${System.currentTimeMillis()}.mp4")
            withContext(Dispatchers.IO) {
                if (clips.size == 1) clips.first().file.copyTo(output, overwrite = true)
                else VideoClipMerger.merge(clips.map { it.file }, output)
            }
            exportedTempFile?.takeIf { it != output }?.delete()
            exportedTempFile = output
            exportedFile = output
            output
        } catch (error: Throwable) {
            Log.w(TAG, "Video export failed", error)
            errorMessage = context.getString(R.string.teleprompter_error_export_failed)
            null
        } finally {
            exporting = false
        }
    }

    fun clearExport() {
        exportedFile = null
    }

    fun handleAppDeactivation() {
        if (!isRecording) return
        stopRecording()
        errorMessage = context.getString(R.string.teleprompter_error_recording_interrupted)
    }

    fun cleanup() {
        if (isCleaningUp) return
        isCleaningUp = true
        bindRequestId += 1
        activeRecording?.stop()
        activeRecording = null
        provider?.unbindAll()
        videoCapture = null
        supportedQualities = emptyList()
        clips.forEach { it.file.delete() }
        clips.clear()
        exportedTempFile?.delete()
        exportedTempFile = null
        exportedFile = null
    }

    private fun bind(requestedQuality: Quality = quality) {
        val view = previewView ?: return
        val requestId = ++bindRequestId
        val future = ProcessCameraProvider.getInstance(context)
        future.addListener({
            if (isCleaningUp || requestId != bindRequestId) return@addListener
            runCatching {
                val cameraProvider = future.get()
                val selector = if (isFrontCamera) CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
                val cameraInfo = cameraProvider.getCameraInfo(selector)
                val capabilities = Recorder.getVideoCapabilities(cameraInfo)
                val availableQualities = SELECTABLE_QUALITIES.filter { candidate ->
                    capabilities.isQualitySupported(candidate, DynamicRange.SDR)
                }
                val appliedQuality = requestedQuality.takeIf(availableQualities::contains)
                    ?: availableQualities.firstOrNull()
                val preview = Preview.Builder().build().also { it.surfaceProvider = view.surfaceProvider }

                videoCapture = null
                cameraProvider.unbindAll()
                if (appliedQuality == null) {
                    cameraProvider.bindToLifecycle(lifecycleOwner, selector, preview)
                    provider = cameraProvider
                    supportedQualities = emptyList()
                    return@runCatching
                }

                val recorder = Recorder.Builder().setQualitySelector(
                    QualitySelector.from(appliedQuality),
                ).build()
                val capture = VideoCapture.Builder(recorder)
                    .setDynamicRange(DynamicRange.SDR)
                    .setMirrorMode(MirrorMode.MIRROR_MODE_ON_FRONT_ONLY)
                    .build()
                cameraProvider.bindToLifecycle(lifecycleOwner, selector, preview, capture)
                provider = cameraProvider
                videoCapture = capture
                quality = appliedQuality
                supportedQualities = availableQualities
            }.onFailure {
                if (requestId != bindRequestId) return@onFailure
                Log.w(TAG, "Camera binding failed", it)
                videoCapture = null
                supportedQualities = emptyList()
                errorMessage = context.getString(R.string.teleprompter_error_record_failed)
            }
        }, ContextCompat.getMainExecutor(context))
    }

    private fun thumbnailFor(file: File): Bitmap? = runCatching {
        val retriever = MediaMetadataRetriever()
        try {
            retriever.setDataSource(file.absolutePath)
            retriever.getFrameAtTime(0L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)?.let { frame ->
                val rotation = retriever
                    .extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)
                    ?.toFloatOrNull()
                    ?: 0f
                val oriented = if (rotation == 0f) {
                    frame
                } else {
                    Bitmap.createBitmap(
                        frame,
                        0,
                        0,
                        frame.width,
                        frame.height,
                        Matrix().apply { postRotate(rotation) },
                        true,
                    ).also { rotated ->
                        if (rotated !== frame) frame.recycle()
                    }
                }
                Bitmap.createScaledBitmap(oriented, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT, true).also { scaled ->
                    if (scaled !== oriented) oriented.recycle()
                }
            }
        } finally {
            retriever.release()
        }
    }.onFailure {
        Log.w(TAG, "Could not generate clip thumbnail", it)
    }.getOrNull()

    private companion object {
        const val TAG = "TeleprompterCamera"
        const val MAX_CLIP_COUNT = 24
        const val MAX_CLIP_DURATION_MILLIS = 180_000L
        const val MINIMUM_FREE_DISK_BYTES = 250L * 1024L * 1024L
        const val THUMBNAIL_WIDTH = 108
        const val THUMBNAIL_HEIGHT = 192
        val SELECTABLE_QUALITIES = listOf(Quality.HD, Quality.FHD, Quality.UHD)
    }
}

object TeleprompterVideoFiles {
    fun share(context: Context, file: File) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
        context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
            type = "video/mp4"
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }, null))
    }

    fun preview(context: Context, file: File) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
        context.startActivity(Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "video/mp4")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        })
    }

    suspend fun saveToGallery(context: Context, file: File): Boolean {
        val resolver = context.applicationContext.contentResolver
        return writeGalleryVideo(
            file = file,
            insert = {
                val values = ContentValues().apply {
                    put(MediaStore.Video.Media.DISPLAY_NAME, file.name)
                    put(MediaStore.Video.Media.MIME_TYPE, "video/mp4")
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        put(MediaStore.Video.Media.RELATIVE_PATH, "Movies/ChillScript")
                        put(MediaStore.Video.Media.IS_PENDING, 1)
                    }
                }
                requireNotNull(resolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values))
            },
            open = { resolver.openOutputStream(it) },
            publish = { uri ->
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    check(resolver.update(uri, ContentValues().apply {
                        put(MediaStore.Video.Media.IS_PENDING, 0)
                    }, null, null) > 0)
                }
            },
            delete = { resolver.delete(it, null, null) },
        )
    }

}

private object VideoClipMerger {
    fun merge(inputs: List<File>, output: File): File {
        require(inputs.isNotEmpty())
        val outputTracks = mutableMapOf<String, Int>()
        val trackOrder = mutableListOf<String>()
        var muxer: MediaMuxer? = null
        var muxerStarted = false
        var wroteSample = false
        val first = MediaExtractor()
        try {
            first.setDataSource(inputs.first().absolutePath)
            val createdMuxer = MediaMuxer(output.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            muxer = createdMuxer
            repeat(first.trackCount) { index ->
                val format = first.getTrackFormat(index)
                val mime = format.getString(MediaFormat.KEY_MIME) ?: return@repeat
                outputTracks[mime] = createdMuxer.addTrack(format)
                trackOrder += mime
                if (format.containsKey(MediaFormat.KEY_ROTATION)) {
                    createdMuxer.setOrientationHint(format.getInteger(MediaFormat.KEY_ROTATION))
                }
            }
            require(outputTracks.isNotEmpty())
            createdMuxer.start()
            muxerStarted = true
        } finally {
            runCatching { first.release() }
            if (!muxerStarted) {
                runCatching { muxer?.release() }
            }
        }

        val activeMuxer = requireNotNull(muxer)
        val buffer = ByteBuffer.allocateDirect(4 * 1024 * 1024)
        val info = MediaCodec.BufferInfo()
        var clipOffsetUs = 0L
        try {
            inputs.forEach { file ->
                val globalFirst = trackOrder.mapNotNull { mime -> firstSampleTime(file, mime) }.minOrNull() ?: 0L
                var clipEndUs = clipOffsetUs
                trackOrder.forEach { mime ->
                    val extractor = MediaExtractor()
                    try {
                        extractor.setDataSource(file.absolutePath)
                        val trackIndex = (0 until extractor.trackCount).firstOrNull {
                            extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME) == mime
                        }
                        if (trackIndex != null) {
                            extractor.selectTrack(trackIndex)
                            while (true) {
                                buffer.clear()
                                val size = extractor.readSampleData(buffer, 0)
                                if (size < 0) break
                                info.offset = 0
                                info.size = size
                                info.presentationTimeUs = clipOffsetUs + (extractor.sampleTime - globalFirst).coerceAtLeast(0)
                                val sampleFlags = extractor.sampleFlags
                                info.flags = 0
                                if (sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0) {
                                    info.flags = info.flags or MediaCodec.BUFFER_FLAG_KEY_FRAME
                                }
                                if (sampleFlags and MediaExtractor.SAMPLE_FLAG_PARTIAL_FRAME != 0) {
                                    info.flags = info.flags or MediaCodec.BUFFER_FLAG_PARTIAL_FRAME
                                }
                                activeMuxer.writeSampleData(requireNotNull(outputTracks[mime]), buffer, info)
                                wroteSample = true
                                clipEndUs = maxOf(clipEndUs, info.presentationTimeUs)
                                extractor.advance()
                            }
                        }
                    } finally {
                        runCatching { extractor.release() }
                    }
                }
                clipOffsetUs = clipEndUs + 33_333L
            }
        } finally {
            if (muxerStarted && wroteSample) {
                runCatching { activeMuxer.stop() }
            }
            runCatching { activeMuxer.release() }
        }
        return output
    }

    private fun firstSampleTime(file: File, mime: String): Long? {
        val extractor = MediaExtractor().apply { setDataSource(file.absolutePath) }
        return try {
            val index = (0 until extractor.trackCount).firstOrNull { extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME) == mime } ?: return null
            extractor.selectTrack(index)
            extractor.sampleTime.takeIf { it >= 0 }
        } finally {
            extractor.release()
        }
    }
}
