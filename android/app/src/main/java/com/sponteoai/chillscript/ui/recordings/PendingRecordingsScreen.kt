package com.sponteoai.chillscript.ui.recordings

import android.media.MediaPlayer
import android.text.format.DateUtils
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Stop
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sponteoai.chillscript.R
import com.sponteoai.chillscript.ui.theme.ChillColors
import com.sponteoai.chillscript.voice.PendingRecording
import com.sponteoai.chillscript.voice.PendingRecordingSaveOutcome

internal enum class PendingRecordingRowSaveState {
    Idle,
    Saving,
    Saved,
}

internal fun rowStateAfter(
    outcome: PendingRecordingSaveOutcome,
): PendingRecordingRowSaveState = when (outcome) {
    PendingRecordingSaveOutcome.Saved -> PendingRecordingRowSaveState.Saved
    PendingRecordingSaveOutcome.ConsentDeclined,
    PendingRecordingSaveOutcome.Error -> PendingRecordingRowSaveState.Idle
}

@Stable
class InlinePendingRecordingPlayerState {
    var playingPath by mutableStateOf<String?>(null)
        private set
    var playbackErrorRes by mutableStateOf<Int?>(null)
    private var mediaPlayer: MediaPlayer? = null

    fun toggle(recording: PendingRecording) {
        val path = recording.file.absolutePath
        if (playingPath == path) {
            stop()
            return
        }
        stop()
        try {
            val player = MediaPlayer().apply {
                setDataSource(path)
                setOnPreparedListener { prepared ->
                    if (mediaPlayer === prepared && playingPath == path) {
                        runCatching { prepared.start() }.onFailure {
                            stop()
                            playbackErrorRes = R.string.pending_recordings_error_unable_to_start_playback
                        }
                    } else {
                        runCatching { prepared.release() }
                    }
                }
                setOnCompletionListener {
                    playingPath = null
                    runCatching { release() }
                    mediaPlayer = null
                }
                setOnErrorListener { _, _, _ ->
                    stop()
                    playbackErrorRes = R.string.pending_recordings_error_unable_to_start_playback
                    true
                }
                prepareAsync()
            }
            mediaPlayer = player
            playingPath = path
        } catch (_: Throwable) {
            stop()
            playbackErrorRes = R.string.pending_recordings_error_unable_to_start_playback
        }
    }

    fun stopIfPlaying(path: String) {
        if (playingPath == path) stop()
    }

    fun stop() {
        runCatching { mediaPlayer?.stop() }
        runCatching { mediaPlayer?.release() }
        mediaPlayer = null
        playingPath = null
    }
}

@Composable
fun rememberInlinePendingRecordingPlayer(): InlinePendingRecordingPlayerState {
    val state = remember { InlinePendingRecordingPlayerState() }
    DisposableEffect(state) {
        onDispose { state.stop() }
    }
    state.playbackErrorRes?.let { messageRes ->
        AlertDialog(
            onDismissRequest = { state.playbackErrorRes = null },
            title = { Text(stringResource(R.string.transcription_failure_title)) },
            text = { Text(stringResource(messageRes)) },
            confirmButton = {
                TextButton(onClick = { state.playbackErrorRes = null }) {
                    Text(stringResource(R.string.common_ok))
                }
            },
        )
    }
    return state
}

@Composable
fun InlineFailedRecordingCard(
    recording: PendingRecording,
    isPlaying: Boolean,
    isRetrying: Boolean,
    onTogglePlay: () -> Unit,
    onRetry: () -> Unit,
    onDelete: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val relativeTime = remember(recording.createdAt) {
        DateUtils.getRelativeTimeSpanString(
            recording.createdAt.toEpochMilli(),
            System.currentTimeMillis(),
            DateUtils.MINUTE_IN_MILLIS,
            DateUtils.FORMAT_ABBREV_RELATIVE,
        ).toString()
    }
    val playLabel = stringResource(
        if (isPlaying) R.string.pending_recordings_pause
        else R.string.pending_recordings_play,
    )
    val shape = RoundedCornerShape(16.dp)
    val warningAccent = Color(0xFFE58B2A)

    Column(
        modifier = modifier
            .fillMaxWidth()
            .shadow(
                elevation = 8.dp,
                shape = shape,
                ambientColor = Color.Black.copy(alpha = 0.06f),
                spotColor = Color.Black.copy(alpha = 0.06f),
            )
            .clip(shape)
            .background(ChillColors.CardBackground)
            .border(1.dp, warningAccent.copy(alpha = 0.28f), shape)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(
                imageVector = Icons.Outlined.WarningAmber,
                contentDescription = null,
                tint = warningAccent,
                modifier = Modifier.size(16.dp),
            )
            Text(
                text = stringResource(R.string.transcription_failure_title),
                color = ChillColors.TextMain,
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Text(
                text = relativeTime,
                color = ChillColors.TextSub,
                fontSize = 12.sp,
                maxLines = 1,
            )
            IconButton(
                onClick = onDelete,
                enabled = !isRetrying,
                modifier = Modifier.size(28.dp),
            ) {
                Icon(
                    imageVector = Icons.Outlined.Delete,
                    contentDescription = stringResource(R.string.common_delete),
                    tint = ChillColors.TextSub.copy(alpha = 0.7f),
                    modifier = Modifier.size(16.dp),
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(
                modifier = Modifier
                    .clip(CircleShape)
                    .background(ChillColors.BrandBlue.copy(alpha = 0.10f))
                    .semantics {
                        contentDescription = playLabel
                        role = Role.Button
                    }
                    .clickable(enabled = !isRetrying, onClick = onTogglePlay)
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Icon(
                    imageVector = if (isPlaying) Icons.Outlined.Stop else Icons.Outlined.PlayArrow,
                    contentDescription = null,
                    tint = ChillColors.BrandBlue,
                    modifier = Modifier.size(16.dp),
                )
                Text(
                    text = recording.durationText,
                    color = ChillColors.BrandBlue,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium,
                    fontFamily = FontFamily.Monospace,
                )
            }

            Row(
                modifier = Modifier
                    .clip(CircleShape)
                    .background(
                        if (isRetrying) ChillColors.BrandBlue.copy(alpha = 0.65f)
                        else ChillColors.BrandBlue,
                    )
                    .clickable(enabled = !isRetrying, role = Role.Button, onClick = onRetry)
                    .padding(horizontal = 14.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (isRetrying) {
                    CircularProgressIndicator(
                        color = Color.White,
                        strokeWidth = 2.dp,
                        modifier = Modifier.size(14.dp),
                    )
                } else {
                    Icon(
                        imageVector = Icons.Outlined.Refresh,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(15.dp),
                    )
                }
                Text(
                    text = stringResource(
                        if (isRetrying) R.string.pending_recordings_saving else R.string.common_retry,
                    ),
                    color = Color.White,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
    }
}
