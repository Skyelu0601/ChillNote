package com.sponteoai.chillscript.following

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.GraphicEq
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.PauseCircleOutline
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material.icons.outlined.PlayCircleOutline
import androidx.compose.material.icons.outlined.Podcasts
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sponteoai.chillscript.R
import com.sponteoai.chillscript.ui.theme.ChillColors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.roundToInt

private val PodcastAccentColor = Color(0xFFE86F3A)

private object ArtworkBitmapCache {
    private const val MAX_CACHE_BYTES = 8 * 1024 * 1024
    private val cache = object : LruCache<String, Bitmap>(MAX_CACHE_BYTES) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.allocationByteCount.coerceAtLeast(1)
    }

    fun get(url: String): Bitmap? = cache.get(url)

    fun put(url: String, bitmap: Bitmap) {
        cache.put(url, bitmap)
    }
}

private fun downloadArtworkBytes(rawUrl: String, maxBytes: Int = 4 * 1024 * 1024): ByteArray? {
    var currentUrl = rawUrl
    repeat(4) {
        val connection = URL(currentUrl).openConnection() as HttpURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 8_000
            connection.readTimeout = 8_000
            val code = connection.responseCode
            if (code in 300..399) {
                val location = connection.getHeaderField("Location")?.trim().orEmpty()
                if (location.isEmpty()) return null
                val next = URL(URL(currentUrl), location)
                if (next.protocol !in setOf("http", "https")) return null
                currentUrl = next.toString()
                return@repeat
            }
            if (code !in 200..299) return null
            val contentLength = connection.contentLength
            if (contentLength > maxBytes) return null
            connection.inputStream.use { input ->
                val out = java.io.ByteArrayOutputStream()
                val buf = ByteArray(16 * 1024)
                var total = 0
                while (true) {
                    val read = input.read(buf)
                    if (read <= 0) break
                    total += read
                    if (total > maxBytes) return null
                    out.write(buf, 0, read)
                }
                return out.toByteArray()
            }
        } finally {
            connection.disconnect()
        }
    }
    return null
}

private fun decodeSampledBitmap(bytes: ByteArray, reqPx: Int = 240): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    var sampleSize = 1
    while (bounds.outWidth / sampleSize > reqPx * 2 && bounds.outHeight / sampleSize > reqPx * 2) {
        sampleSize *= 2
    }
    val decodeOptions = BitmapFactory.Options().apply { inSampleSize = sampleSize }
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, decodeOptions)
}

@Composable
private fun rememberRemoteArtwork(url: String?): ImageBitmap? {
    val cleanUrl = url?.trim().takeUnless { it.isNullOrEmpty() } ?: return null
    val bitmap by produceState<Bitmap?>(initialValue = ArtworkBitmapCache.get(cleanUrl), key1 = cleanUrl) {
        val cached = ArtworkBitmapCache.get(cleanUrl)
        value = cached
        if (cached != null) return@produceState
        value = withContext(Dispatchers.IO) {
            runCatching {
                val bytes = downloadArtworkBytes(cleanUrl) ?: return@runCatching null
                val decoded = decodeSampledBitmap(bytes) ?: return@runCatching null
                ArtworkBitmapCache.put(cleanUrl, decoded)
                decoded
            }.getOrNull()
        }
    }
    return remember(bitmap) { bitmap?.asImageBitmap() }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FollowingScreen(
    controller: FollowingController,
    userId: String?,
    isProMember: Boolean,
    onOpenUpgrade: () -> Unit,
    onNotesImported: () -> Unit,
    onOpenInbox: () -> Unit = {},
    bottomBarPadding: Dp = 104.dp,
    modifier: Modifier = Modifier,
) {
    val state by controller.state.collectAsState()
    val scope = rememberCoroutineScope()
    var showAddSheet by remember { mutableStateOf(false) }
    var selectedChannelId by remember { mutableStateOf<String?>(null) }
    var toastMessage by remember { mutableStateOf<String?>(null) }
    var isRefreshing by remember { mutableStateOf(false) }

    val selectedChannel = remember(selectedChannelId, state.channels) {
        selectedChannelId?.let { id -> state.channels.firstOrNull { it.id == id } }
    }
    LaunchedEffect(selectedChannelId, state.channels) {
        if (selectedChannelId != null && selectedChannel == null) {
            selectedChannelId = null
        }
    }
    BackHandler(enabled = selectedChannel != null) {
        selectedChannelId = null
    }

    fun showToast(message: String) {
        toastMessage = message
        scope.launch {
            delay(3_000L)
            if (toastMessage == message) toastMessage = null
        }
    }

    LaunchedEffect(userId) {
        controller.load(userId)
    }

    LaunchedEffect(state.shouldPromptUpgrade) {
        if (state.shouldPromptUpgrade) {
            showAddSheet = false
            controller.consumeUpgradePrompt()
            onOpenUpgrade()
        }
    }

    val errorDialogText = state.error?.let { followingErrorText(it) }
    if (!showAddSheet && errorDialogText != null) {
        AlertDialog(
            onDismissRequest = controller::clearError,
            title = { Text(stringResource(R.string.following_error_title)) },
            text = { Text(errorDialogText) },
            confirmButton = {
                TextButton(onClick = controller::clearError) {
                    Text(stringResource(R.string.common_ok))
                }
            },
        )
    }

    val statusLookup = rememberStatusTextLookup()

    if (showAddSheet) {
        AddFollowingChannelSheet(
            controller = controller,
            state = state,
            statusLookup = statusLookup,
            onDismiss = { showAddSheet = false },
            onFollowed = { showAddSheet = false },
            onToast = ::showToast,
            onNotesImported = onNotesImported,
        )
    }

    if (selectedChannel != null) {
        FollowedChannelEpisodesScreen(
            channel = selectedChannel,
            state = state,
            controller = controller,
            isProMember = isProMember,
            statusLookup = statusLookup,
            onBack = { selectedChannelId = null },
            onOpenUpgrade = onOpenUpgrade,
            onNotesImported = onNotesImported,
            onOpenInbox = {
                selectedChannelId = null
                onOpenInbox()
            },
            bottomBarPadding = bottomBarPadding,
            modifier = modifier,
        )
        return
    }

    Column(
        modifier
            .fillMaxSize()
            .background(ChillColors.BackgroundPrimary)
            .statusBarsPadding(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                verticalAlignment = Alignment.Bottom,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    text = stringResource(R.string.following_title),
                    color = ChillColors.TextMain,
                    fontSize = 26.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = (-0.5).sp,
                )
                if (state.limit > 0) {
                    Text(
                        text = "${state.activeCount} / ${state.limit}",
                        color = ChillColors.TextSub.copy(alpha = 0.72f),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.padding(bottom = 3.dp),
                    )
                }
            }
            Spacer(Modifier.weight(1f))
            Surface(
                onClick = { if (isProMember) showAddSheet = true else onOpenUpgrade() },
                shape = CircleShape,
                color = Color.White,
                shadowElevation = 2.dp,
                modifier = Modifier.size(38.dp),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = if (isProMember) Icons.Outlined.Add else Icons.Outlined.Lock,
                        contentDescription = stringResource(R.string.following_action_add),
                        tint = ChillColors.TextMain,
                        modifier = Modifier.size(if (isProMember) 20.dp else 16.dp),
                    )
                }
            }
        }

        val toastUpToDate = stringResource(R.string.following_toast_up_to_date)
        val toastPartial = stringResource(R.string.following_status_check_partial)
        val toastRefreshError = stringResource(R.string.following_error_generic)
        val resources = LocalResources.current
        PullToRefreshBox(
            isRefreshing = isRefreshing,
            onRefresh = {
                if (!isRefreshing) scope.launch {
                    isRefreshing = true
                    try {
                        controller.load(userId, force = true)
                        val refreshed = controller.state.value
                        if (refreshed.hasLoadError) {
                            showToast(toastRefreshError)
                            return@launch
                        }
                        val activeChannels = refreshed.channels.filter { it.enabled }
                        if (!isProMember || activeChannels.isEmpty()) return@launch
                        var totalNewCount = 0
                        var incomplete = 0
                        var firstErrorCode: String? = null
                        for (channel in activeChannels) {
                            val result = controller.checkNow(channel)
                            totalNewCount += result?.newCount ?: 0
                            if (result?.checked != true || result.errorCode == "feed_fetch_failed") incomplete++
                            firstErrorCode = firstErrorCode ?: result?.errorCode
                        }
                        when {
                            incomplete in 1 until activeChannels.size -> showToast(toastPartial)
                            incomplete > 0 -> showToast(statusLookup("feed_fetch_failed"))
                            firstErrorCode != null -> showToast(statusLookup(firstErrorCode))
                            totalNewCount > 0 -> showToast(
                                resources.getString(R.string.following_toast_new_episodes, totalNewCount),
                            )
                            else -> showToast(toastUpToDate)
                        }
                    } finally {
                        isRefreshing = false
                    }
                }
            },
            modifier = Modifier.weight(1f),
        ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(
                    start = 20.dp,
                    end = 20.dp,
                    top = 6.dp,
                    bottom = bottomBarPadding,
                ),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                toastMessage?.let { msg ->
                    item(key = "toast") {
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = Color.White,
                            border = androidx.compose.foundation.BorderStroke(0.75.dp, ChillColors.BorderSubtle),
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Icon(
                                    Icons.Outlined.CheckCircle,
                                    contentDescription = null,
                                    tint = ChillColors.BrandBlue,
                                    modifier = Modifier.size(18.dp),
                                )
                                Text(
                                    text = msg,
                                    color = ChillColors.TextMain,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Medium,
                                )
                            }
                        }
                    }
                }

                when {
                    state.isLoading && state.channels.isEmpty() -> {
                        item(key = "loading") {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(top = 64.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                CircularProgressIndicator(color = ChillColors.BrandBlue)
                            }
                        }
                    }

                    state.hasLoadError && state.channels.isEmpty() -> {
                        item(key = "load-error") {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 48.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                Icon(
                                    Icons.Outlined.WifiOff,
                                    contentDescription = null,
                                    tint = ChillColors.TextSub.copy(alpha = 0.7f),
                                    modifier = Modifier.size(32.dp),
                                )
                                Text(
                                    text = stringResource(R.string.following_error_generic),
                                    color = ChillColors.TextSub,
                                    fontSize = 14.sp,
                                )
                                Button(
                                    onClick = { scope.launch { controller.load(userId, force = true) } },
                                    shape = CircleShape,
                                    colors = ButtonDefaults.buttonColors(containerColor = ChillColors.BrandBlue),
                                ) {
                                    Text(stringResource(R.string.notifications_retry))
                                }
                            }
                        }
                    }

                    state.channels.isEmpty() -> {
                        item(key = "empty") {
                            FollowingEmptyState(
                                isProMember = isProMember,
                                onAdd = { if (isProMember) showAddSheet = true else onOpenUpgrade() },
                            )
                        }
                    }

                    else -> {
                        item(key = "channels-card") {
                            Surface(
                                shape = RoundedCornerShape(20.dp),
                                color = Color.White,
                                border = androidx.compose.foundation.BorderStroke(0.75.dp, Color.Black.copy(alpha = 0.06f)),
                            ) {
                                Column(Modifier.fillMaxWidth()) {
                                    state.channels.forEachIndexed { index, channel ->
                                        key(channel.id) {
                                            if (index > 0) {
                                                HorizontalDivider(
                                                    modifier = Modifier.padding(start = 72.dp),
                                                    color = ChillColors.BorderSubtle.copy(alpha = 0.75f),
                                                )
                                            }
                                            val toastUpToDate = stringResource(R.string.following_toast_up_to_date)
                                            val statusText = channel.lastErrorCode?.takeIf { it.isNotBlank() }?.let {
                                                statusLookup(it)
                                            }
                                            FollowedChannelRow(
                                                channel = channel,
                                                isChecking = channel.id in state.checkingChannelIds,
                                                statusMessage = statusText,
                                                onOpenEpisodes = { selectedChannelId = channel.id },
                                                onCheckNow = {
                                                    if (!isProMember) {
                                                        onOpenUpgrade()
                                                        return@FollowedChannelRow
                                                    }
                                                    scope.launch {
                                                        val res = controller.checkNow(channel) ?: return@launch
                                                        when {
                                                            res.errorCode == "pro_required" -> onOpenUpgrade()
                                                            !res.errorCode.isNullOrBlank() -> showToast(statusLookup(res.errorCode))
                                                            !res.checked -> showToast(statusLookup("feed_fetch_failed"))
                                                            res.newCount > 0 -> showToast(
                                                                resources.getString(R.string.following_toast_new_episodes, res.newCount),
                                                            )
                                                            else -> showToast(toastUpToDate)
                                                        }
                                                    }
                                                },
                                                onToggleEnabled = {
                                                    if (!channel.enabled && !isProMember) {
                                                        onOpenUpgrade()
                                                        return@FollowedChannelRow
                                                    }
                                                    scope.launch { controller.toggleEnabled(channel) }
                                                },
                                                onRemove = {
                                                    scope.launch { controller.remove(channel) }
                                                },
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        item(key = "footer-hint") {
                            Text(
                                text = stringResource(R.string.following_footer_hint),
                                color = ChillColors.TextSub.copy(alpha = 0.72f),
                                fontSize = 12.sp,
                                textAlign = TextAlign.Center,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 16.dp, vertical = 4.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FollowingEmptyState(
    isProMember: Boolean,
    onAdd: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 52.dp, horizontal = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Surface(
            shape = CircleShape,
            color = Color.White,
            shadowElevation = 2.dp,
            modifier = Modifier.size(56.dp),
        ) {
            Box(contentAlignment = Alignment.Center) {
                Icon(
                    imageVector = Icons.Outlined.Podcasts,
                    contentDescription = null,
                    tint = ChillColors.BrandBlue,
                    modifier = Modifier.size(26.dp),
                )
            }
        }
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(
                text = stringResource(R.string.following_empty_title),
                color = ChillColors.TextMain,
                fontSize = 17.sp,
                fontWeight = FontWeight.SemiBold,
            )
            Text(
                text = stringResource(R.string.following_empty_message),
                color = ChillColors.TextSub,
                fontSize = 14.sp,
                lineHeight = 20.sp,
                textAlign = TextAlign.Center,
            )
        }
        Button(
            onClick = onAdd,
            shape = CircleShape,
            colors = ButtonDefaults.buttonColors(containerColor = ChillColors.BrandBlue),
            contentPadding = PaddingValues(horizontal = 20.dp, vertical = 12.dp),
        ) {
            Icon(
                imageVector = if (isProMember) Icons.Outlined.Add else Icons.Outlined.Lock,
                contentDescription = null,
                modifier = Modifier.size(18.dp),
            )
            Spacer(Modifier.width(6.dp))
            Text(
                text = stringResource(R.string.following_empty_cta),
                fontWeight = FontWeight.SemiBold,
            )
        }
    }
}

@Composable
private fun FollowedChannelRow(
    channel: FollowedChannelItem,
    isChecking: Boolean,
    statusMessage: String?,
    onOpenEpisodes: () -> Unit,
    onCheckNow: () -> Unit,
    onToggleEnabled: () -> Unit,
    onRemove: () -> Unit,
) {
    var menuExpanded by remember { mutableStateOf(false) }
    val platformLabel = if (channel.platform == "youtube") {
        "YouTube"
    } else {
        stringResource(R.string.following_platform_podcast)
    }
    val subtitle = channel.authorName
        ?.trim()
        ?.takeIf { it.isNotEmpty() && !it.equals(channel.title, ignoreCase = true) }
        ?.let { "$it · $platformLabel" }
        ?: platformLabel

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onOpenEpisodes)
            .padding(horizontal = 14.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        ChannelArtwork(
            artworkUrl = channel.artworkUrl,
            platform = channel.platform,
            size = 44.dp,
            modifier = Modifier.alpha(if (channel.enabled) 1f else 0.5f),
        )

        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = channel.title,
                    color = ChillColors.TextMain.copy(alpha = if (channel.enabled) 1f else 0.55f),
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                when {
                    isChecking -> CircularProgressIndicator(
                        modifier = Modifier.size(12.dp),
                        strokeWidth = 1.75.dp,
                        color = ChillColors.BrandBlue,
                    )
                    channel.newEpisodeCount > 0 -> Text(
                        text = stringResource(R.string.following_card_new_badge, channel.newEpisodeCount),
                        color = ChillColors.BrandBlue,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier
                            .background(ChillColors.BrandBlue.copy(alpha = 0.12f), CircleShape)
                            .padding(horizontal = 7.dp, vertical = 2.dp),
                    )
                    channel.enabled -> Box(
                        Modifier
                            .size(6.dp)
                            .clip(CircleShape)
                            .background(ChillColors.BrandBlue),
                    )
                    else -> Text(
                        text = stringResource(R.string.following_status_paused_badge),
                        color = ChillColors.TextSub,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier
                            .background(ChillColors.BackgroundPrimary, CircleShape)
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    )
                }
            }

            Text(
                text = subtitle,
                color = ChillColors.TextSub,
                fontSize = 12.5.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )

            if (statusMessage != null) {
                Text(
                    text = statusMessage,
                    color = Color(0xFFD97706),
                    fontSize = 12.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 2.dp),
                )
            } else if (!channel.lastSeenItemTitle.isNullOrBlank()) {
                Text(
                    text = stringResource(R.string.following_card_latest_episode, channel.lastSeenItemTitle),
                    color = ChillColors.TextSub.copy(alpha = 0.72f),
                    fontSize = 12.5.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }

        Box {
            IconButton(
                onClick = { menuExpanded = true },
                modifier = Modifier.size(32.dp),
            ) {
                Icon(
                    imageVector = Icons.Outlined.MoreHoriz,
                    contentDescription = stringResource(R.string.note_header_accessibility_more_actions),
                    tint = ChillColors.TextSub,
                )
            }
            DropdownMenu(
                expanded = menuExpanded,
                onDismissRequest = { menuExpanded = false },
            ) {
                DropdownMenuItem(
                    text = { Text(stringResource(R.string.following_action_check_now)) },
                    leadingIcon = { Icon(Icons.Outlined.Refresh, null, Modifier.size(18.dp)) },
                    enabled = channel.enabled && !isChecking,
                    onClick = {
                        menuExpanded = false
                        onCheckNow()
                    },
                )
                DropdownMenuItem(
                    text = {
                        Text(
                            stringResource(
                                if (channel.enabled) R.string.following_action_pause
                                else R.string.following_action_resume,
                            ),
                        )
                    },
                    leadingIcon = {
                        Icon(
                            if (channel.enabled) Icons.Outlined.PauseCircleOutline else Icons.Outlined.PlayCircleOutline,
                            null,
                            Modifier.size(18.dp),
                        )
                    },
                    onClick = {
                        menuExpanded = false
                        onToggleEnabled()
                    },
                )
                HorizontalDivider()
                DropdownMenuItem(
                    text = {
                        Text(
                            stringResource(R.string.following_action_unfollow),
                            color = Color(0xFFD14343),
                        )
                    },
                    leadingIcon = {
                        Icon(Icons.Outlined.Delete, null, tint = Color(0xFFD14343), modifier = Modifier.size(18.dp))
                    },
                    onClick = {
                        menuExpanded = false
                        onRemove()
                    },
                )
            }
        }

        Icon(
            imageVector = Icons.AutoMirrored.Outlined.KeyboardArrowRight,
            contentDescription = null,
            tint = ChillColors.TextSub.copy(alpha = 0.55f),
            modifier = Modifier.size(18.dp),
        )
    }
}

@Composable
private fun ChannelArtwork(
    artworkUrl: String?,
    platform: String,
    size: Dp,
    modifier: Modifier = Modifier,
) {
    val image = rememberRemoteArtwork(artworkUrl)
    val shape = RoundedCornerShape(11.dp)
    if (image != null) {
        Image(
            bitmap = image,
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = modifier
                .size(size)
                .clip(shape)
                .border(0.75.dp, Color.Black.copy(alpha = 0.08f), shape),
        )
    } else {
        val isYouTube = platform == "youtube"
        Box(
            modifier = modifier
                .size(size)
                .clip(shape)
                .background(if (isYouTube) Color(0xFFFF0000) else PodcastAccentColor),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = if (isYouTube) Icons.Outlined.PlayArrow else Icons.Outlined.GraphicEq,
                contentDescription = null,
                tint = Color.White,
                modifier = Modifier.size(if (size >= 44.dp) 20.dp else 18.dp),
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddFollowingChannelSheet(
    controller: FollowingController,
    state: FollowingUiState,
    statusLookup: (String) -> String,
    onDismiss: () -> Unit,
    onFollowed: () -> Unit,
    onToast: (String) -> Unit,
    onNotesImported: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val searchFocusRequester = remember { FocusRequester() }

    var searchQuery by remember { mutableStateOf("") }
    var searchResults by remember { mutableStateOf<List<PodcastSearchCandidate>>(emptyList()) }
    var isSearching by remember { mutableStateOf(false) }
    var hasSearched by remember { mutableStateOf(false) }
    var searchError by remember { mutableStateOf<String?>(null) }
    var searchFollowError by remember { mutableStateOf<String?>(null) }
    var searchTrigger by remember { mutableStateOf(0) }

    var channelUrl by remember { mutableStateOf("") }
    var submittingKey by remember { mutableStateOf<String?>(null) }
    var localError by remember { mutableStateOf<String?>(null) }
    var alertErrorMessage by remember { mutableStateOf<String?>(null) }

    val toastAdded = stringResource(R.string.following_toast_added)
    val toastImported = stringResource(R.string.following_toast_imported_latest)
    val invalidLinkText = stringResource(R.string.following_error_invalid_link)
    val genericErrorText = stringResource(R.string.following_error_generic)
    val signInRequiredText = stringResource(R.string.following_error_sign_in_required)
    val resources = LocalResources.current

    fun resolveFeedReasonText(reason: String, fallbackMessage: String?, defaultFallback: String): String = when (reason) {
        "feed_access_restricted" -> resources.getString(R.string.following_error_feed_access_restricted)
        "feed_too_large" -> resources.getString(R.string.following_error_feed_too_large)
        "feed_no_audio_episodes" -> resources.getString(R.string.following_error_feed_no_audio)
        "feed_unavailable" -> resources.getString(R.string.following_error_feed_unavailable)
        "podcast_exclusive_unavailable" -> resources.getString(R.string.following_error_platform_exclusive)
        "unsupported_channel_url" -> invalidLinkText
        else -> fallbackMessage?.takeIf { it.isNotBlank() } ?: defaultFallback
    }

    fun resolveFollowError(err: FollowingError?, fallback: String): String = when (err) {
        is FollowingError.FeedReason -> resolveFeedReasonText(err.reason, err.fallbackMessage, fallback)
        is FollowingError.ServerMessage -> err.message
        is FollowingError.LimitReached -> resources.getString(R.string.following_error_limit_reached, err.limit)
        FollowingError.Unauthorized -> signInRequiredText
        FollowingError.Generic, null -> fallback
    }

    LaunchedEffect(searchQuery, searchTrigger) {
        searchError = null
        val trimmed = searchQuery.trim()
        if (trimmed.length < 2) {
            searchResults = emptyList()
            hasSearched = false
            isSearching = false
            return@LaunchedEffect
        }
        if (searchTrigger == 0) delay(350L)
        isSearching = true
        val outcome = runCatching { controller.searchPodcasts(trimmed) }
        isSearching = false
        hasSearched = true
        outcome.onSuccess { list ->
            searchResults = list
        }.onFailure { err ->
            searchResults = emptyList()
            searchError = when (err) {
                is FollowingApiException.Unauthorized -> signInRequiredText
                is FollowingApiException.ServerMessage -> err.serverMessage
                else -> genericErrorText
            }
        }
    }

    fun handleSuccess(result: FollowCreateResponse) {
        when {
            !result.importErrorCode.isNullOrBlank() -> onToast(statusLookup(result.importErrorCode))
            result.importedLatest -> {
                onToast(toastImported)
                onNotesImported()
            }
            else -> onToast(toastAdded)
        }
        onFollowed()
    }

    fun submitUrl() {
        val trimmed = channelUrl.trim()
        if (trimmed.isEmpty() || submittingKey != null) return
        submittingKey = "url"
        localError = null
        searchFollowError = null
        scope.launch {
            val result = controller.followUrl(trimmed, false)
            submittingKey = null
            if (result != null) {
                handleSuccess(result)
            } else if (controller.state.value.shouldPromptUpgrade) {
                onDismiss()
            } else {
                val err = controller.state.value.error
                controller.clearError()
                val resolved = resolveFollowError(err, invalidLinkText)
                localError = resolved
                alertErrorMessage = resolved
            }
        }
    }

    alertErrorMessage?.let { message ->
        AlertDialog(
            onDismissRequest = { alertErrorMessage = null },
            title = { Text(stringResource(R.string.following_error_title)) },
            text = { Text(message) },
            confirmButton = {
                TextButton(onClick = { alertErrorMessage = null }) {
                    Text(stringResource(R.string.common_ok))
                }
            },
        )
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = ChillColors.BackgroundPrimary,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .imePadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = stringResource(R.string.following_add_title),
                    color = ChillColors.TextMain,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f),
                )
                TextButton(onClick = onDismiss) {
                    Text(stringResource(R.string.common_close), color = ChillColors.TextSub)
                }
            }

            if (state.limit > 0 && state.activeCount >= state.limit) {
                FollowingBannerCard(
                    icon = Icons.Outlined.Info,
                    tint = Color(0xFFD97706),
                    text = stringResource(R.string.following_add_limit_reached_banner, state.activeCount, state.limit),
                )
            }

            // Option 1: Search any public podcast by name
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = stringResource(R.string.following_add_search_title),
                    color = ChillColors.TextMain,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = stringResource(R.string.following_add_search_hint),
                    color = ChillColors.TextSub,
                    fontSize = 12.sp,
                )
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = {
                        searchQuery = it
                        searchTrigger = 0
                    },
                    placeholder = {
                        Text(
                            stringResource(R.string.following_add_search_placeholder),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    },
                    singleLine = true,
                    leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
                    trailingIcon = {
                        if (searchQuery.isNotEmpty()) {
                            IconButton(onClick = {
                                searchQuery = ""
                                searchResults = emptyList()
                                searchError = null
                                searchFollowError = null
                                hasSearched = false
                            }) {
                                Icon(Icons.Outlined.Close, contentDescription = stringResource(R.string.common_close))
                            }
                        }
                    },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { searchTrigger += 1 }),
                    shape = RoundedCornerShape(14.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = Color.White,
                        unfocusedContainerColor = Color.White,
                        focusedBorderColor = ChillColors.BrandBlue,
                        unfocusedBorderColor = ChillColors.BorderSubtle,
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .focusRequester(searchFocusRequester),
                )

                searchFollowError?.let { errText ->
                    FollowingBannerCard(
                        icon = Icons.Outlined.WarningAmber,
                        tint = Color(0xFFD14343),
                        text = errText,
                        onDismiss = { searchFollowError = null },
                        modifier = Modifier.padding(top = 2.dp),
                    )
                }

                if (isSearching) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier.padding(top = 4.dp),
                    ) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            strokeWidth = 2.dp,
                            color = ChillColors.BrandBlue,
                        )
                        Text(
                            text = stringResource(R.string.following_add_searching),
                            color = ChillColors.TextSub,
                            fontSize = 12.5.sp,
                        )
                    }
                } else if (searchError != null) {
                    FollowingBannerCard(
                        icon = Icons.Outlined.WarningAmber,
                        tint = Color(0xFFD14343),
                        text = searchError!!,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                } else if (searchResults.isNotEmpty()) {
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = Color.White,
                        border = androidx.compose.foundation.BorderStroke(1.dp, ChillColors.BorderSubtle),
                    ) {
                        Column(Modifier.fillMaxWidth()) {
                            searchResults.forEachIndexed { index, candidate ->
                                key(candidate.channelKey) {
                                    if (index > 0) {
                                        HorizontalDivider(color = ChillColors.BorderSubtle)
                                    }
                                    val alreadyFollowed = state.isFollowing(candidate.channelKey)
                                    val isSubmitting = submittingKey == candidate.channelKey
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(horizontal = 14.dp, vertical = 10.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                                    ) {
                                        ChannelArtwork(
                                            artworkUrl = candidate.artworkUrl,
                                            platform = candidate.platform,
                                            size = 40.dp,
                                        )
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = candidate.title,
                                                color = ChillColors.TextMain,
                                                fontSize = 14.sp,
                                                fontWeight = FontWeight.SemiBold,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                            )
                                            if (!candidate.authorName.isNullOrBlank()) {
                                                Text(
                                                    text = candidate.authorName,
                                                    color = ChillColors.TextSub,
                                                    fontSize = 12.sp,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis,
                                                )
                                            }
                                        }
                                        if (isSubmitting) {
                                            CircularProgressIndicator(
                                                modifier = Modifier.size(20.dp),
                                                strokeWidth = 2.dp,
                                                color = ChillColors.BrandBlue,
                                            )
                                        } else {
                                            Surface(
                                                onClick = {
                                                    if (alreadyFollowed || submittingKey != null) return@Surface
                                                    submittingKey = candidate.channelKey
                                                    searchFollowError = null
                                                    localError = null
                                                    scope.launch {
                                                        val res = controller.followCandidate(candidate, false)
                                                        submittingKey = null
                                                        if (res != null) {
                                                            handleSuccess(res)
                                                        } else if (controller.state.value.shouldPromptUpgrade) {
                                                            onDismiss()
                                                        } else {
                                                            val err = controller.state.value.error
                                                            controller.clearError()
                                                            val resolved = resolveFollowError(err, genericErrorText)
                                                            searchFollowError = resolved
                                                            alertErrorMessage = resolved
                                                        }
                                                    }
                                                },
                                                enabled = !alreadyFollowed && submittingKey == null,
                                                shape = CircleShape,
                                                color = if (alreadyFollowed) ChillColors.BackgroundPrimary else ChillColors.BrandBlue,
                                            ) {
                                                Text(
                                                    text = stringResource(
                                                        if (alreadyFollowed) R.string.following_action_following
                                                        else R.string.following_action_follow,
                                                    ),
                                                    color = if (alreadyFollowed) ChillColors.TextSub else Color.White,
                                                    fontSize = 12.sp,
                                                    fontWeight = FontWeight.SemiBold,
                                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                } else if (hasSearched && searchQuery.trim().length >= 2) {
                    Text(
                        text = stringResource(R.string.search_global_no_results_title),
                        color = ChillColors.TextSub,
                        fontSize = 12.5.sp,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                }
            }

            HorizontalDivider(color = ChillColors.BorderSubtle)

            // Option 2: Paste YouTube, Spotify, podcast, or RSS link
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = stringResource(R.string.following_add_paste_title),
                    color = ChillColors.TextMain,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                OutlinedTextField(
                    value = channelUrl,
                    onValueChange = { channelUrl = it },
                    placeholder = {
                        Text(
                            stringResource(R.string.following_add_paste_placeholder),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Uri,
                        imeAction = ImeAction.Done,
                    ),
                    keyboardActions = KeyboardActions(onDone = { submitUrl() }),
                    shape = RoundedCornerShape(14.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = Color.White,
                        unfocusedContainerColor = Color.White,
                        focusedBorderColor = ChillColors.BrandBlue,
                        unfocusedBorderColor = ChillColors.BorderSubtle,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )

                localError?.let { errText ->
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        FollowingBannerCard(
                            icon = Icons.Outlined.WarningAmber,
                            tint = Color(0xFFD14343),
                            text = errText,
                            onDismiss = { localError = null },
                        )
                        Text(
                            text = stringResource(R.string.following_add_search_instead),
                            color = ChillColors.BrandBlue,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.clickable { searchFocusRequester.requestFocus() },
                        )
                    }
                }

                Button(
                    onClick = ::submitUrl,
                    enabled = channelUrl.isNotBlank() && submittingKey == null,
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = ChillColors.BrandBlue),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(48.dp),
                ) {
                    if (submittingKey == "url") {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = Color.White,
                        )
                        Spacer(Modifier.width(8.dp))
                    }
                    Text(
                        text = stringResource(R.string.following_add_follow_link_cta),
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }
}

@Composable
private fun FollowingBannerCard(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    tint: Color,
    text: String,
    onDismiss: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(12.dp),
        color = tint.copy(alpha = 0.1f),
        border = androidx.compose.foundation.BorderStroke(1.dp, tint.copy(alpha = 0.28f)),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = tint,
                modifier = Modifier
                    .padding(top = 1.dp)
                    .size(16.dp),
            )
            Text(
                text = text,
                color = ChillColors.TextMain,
                fontSize = 12.5.sp,
                lineHeight = 18.sp,
                modifier = Modifier.weight(1f),
            )
            if (onDismiss != null) {
                Icon(
                    imageVector = Icons.Outlined.Close,
                    contentDescription = stringResource(R.string.common_close),
                    tint = ChillColors.TextSub,
                    modifier = Modifier
                        .size(16.dp)
                        .clickable(onClick = onDismiss),
                )
            }
        }
    }
}

@Composable
private fun followingErrorText(error: FollowingError): String = when (error) {
    FollowingError.Generic -> stringResource(R.string.following_error_generic)
    FollowingError.Unauthorized -> stringResource(R.string.following_error_sign_in_required)
    is FollowingError.LimitReached -> stringResource(R.string.following_error_limit_reached, error.limit)
    is FollowingError.FeedReason -> when (error.reason) {
        "feed_access_restricted" -> stringResource(R.string.following_error_feed_access_restricted)
        "feed_too_large" -> stringResource(R.string.following_error_feed_too_large)
        "feed_no_audio_episodes" -> stringResource(R.string.following_error_feed_no_audio)
        "feed_unavailable" -> stringResource(R.string.following_error_feed_unavailable)
        "podcast_exclusive_unavailable" -> stringResource(R.string.following_error_platform_exclusive)
        "unsupported_channel_url" -> stringResource(R.string.following_error_invalid_link)
        "monthly_auto_limit_reached" -> stringResource(R.string.following_status_monthly_limit)
        "episode_too_long" -> stringResource(R.string.following_status_too_long)
        "insufficient_credits" -> stringResource(R.string.following_status_insufficient_credits)
        else -> error.fallbackMessage?.takeIf { it.isNotBlank() } ?: stringResource(R.string.following_error_generic)
    }
    is FollowingError.ServerMessage -> error.message
}

@Composable
private fun rememberStatusTextLookup(): (String) -> String {
    val monthly = stringResource(R.string.following_status_monthly_limit)
    val tooLong = stringResource(R.string.following_status_too_long)
    val credits = stringResource(R.string.following_status_insufficient_credits)
    val pro = stringResource(R.string.following_status_pro_required)
    val failed = stringResource(R.string.following_status_check_failed)
    return { code ->
        when (code) {
            "monthly_auto_limit_reached" -> monthly
            "episode_too_long" -> tooLong
            "insufficient_credits" -> credits
            "pro_required" -> pro
            else -> failed
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FollowedChannelEpisodesScreen(
    channel: FollowedChannelItem,
    state: FollowingUiState,
    controller: FollowingController,
    isProMember: Boolean,
    statusLookup: (String) -> String,
    onBack: () -> Unit,
    onOpenUpgrade: () -> Unit,
    onNotesImported: () -> Unit,
    onOpenInbox: () -> Unit,
    bottomBarPadding: Dp,
    modifier: Modifier = Modifier,
) {
    val scope = rememberCoroutineScope()
    val episodes = state.episodesByChannelId[channel.id].orEmpty()
    val isLoading = channel.id in state.loadingEpisodesChannelIds
    val loadError = state.episodesLoadErrorByChannelId[channel.id]
    var expandedEpisodeIds by remember(channel.id) { mutableStateOf(emptySet<String>()) }
    var isRefreshing by remember(channel.id) { mutableStateOf(false) }
    var toastMessage by remember(channel.id) { mutableStateOf<String?>(null) }

    val toastQueued = stringResource(R.string.following_toast_transcribe_queued)
    val toastCheckFailed = stringResource(R.string.following_status_check_failed)

    fun showToast(message: String) {
        toastMessage = message
        scope.launch {
            delay(3_500L)
            if (toastMessage == message) toastMessage = null
        }
    }

    LaunchedEffect(channel.id) {
        controller.loadEpisodes(channel.id, refresh = false)
    }

    Column(
        modifier
            .fillMaxSize()
            .background(ChillColors.BackgroundPrimary)
            .statusBarsPadding(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            IconButton(onClick = onBack) {
                Icon(
                    imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                    contentDescription = stringResource(R.string.note_header_accessibility_back),
                    tint = ChillColors.TextMain,
                )
            }
            Text(
                text = channel.title,
                color = ChillColors.TextMain,
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
        }

        PullToRefreshBox(
            isRefreshing = isRefreshing,
            onRefresh = {
                if (!isRefreshing) scope.launch {
                    isRefreshing = true
                    try {
                        val response = controller.loadEpisodes(channel.id, refresh = true)
                        if (response?.refreshErrorCode != null) {
                            showToast(toastCheckFailed)
                        }
                    } finally {
                        isRefreshing = false
                    }
                }
            },
            modifier = Modifier.weight(1f),
        ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(
                    start = 20.dp,
                    end = 20.dp,
                    top = 4.dp,
                    bottom = bottomBarPadding,
                ),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                toastMessage?.let { msg ->
                    item(key = "episodes-toast") {
                        Surface(
                            onClick = onOpenInbox,
                            shape = RoundedCornerShape(14.dp),
                            color = Color.White,
                            border = androidx.compose.foundation.BorderStroke(0.75.dp, ChillColors.BorderSubtle),
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Icon(
                                    Icons.Outlined.CheckCircle,
                                    contentDescription = null,
                                    tint = ChillColors.BrandBlue,
                                    modifier = Modifier.size(18.dp),
                                )
                                Text(
                                    text = msg,
                                    color = ChillColors.TextMain,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Medium,
                                    modifier = Modifier.weight(1f),
                                )
                                Text(
                                    text = stringResource(R.string.following_episodes_action_in_inbox),
                                    color = ChillColors.BrandBlue,
                                    fontSize = 12.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }
                    }
                }

                item(key = "channel-header") {
                    val platformLabel = if (channel.platform == "youtube") {
                        "YouTube"
                    } else {
                        stringResource(R.string.following_platform_podcast)
                    }
                    val subtitle = channel.authorName
                        ?.trim()
                        ?.takeIf { it.isNotEmpty() && !it.equals(channel.title, ignoreCase = true) }
                        ?.let { "$it · $platformLabel" }
                        ?: platformLabel
                    Surface(
                        shape = RoundedCornerShape(20.dp),
                        color = Color.White,
                        border = androidx.compose.foundation.BorderStroke(0.75.dp, Color.Black.copy(alpha = 0.06f)),
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            ChannelArtwork(
                                artworkUrl = channel.artworkUrl,
                                platform = channel.platform,
                                size = 50.dp,
                            )
                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(3.dp),
                            ) {
                                Text(
                                    text = channel.title,
                                    color = ChillColors.TextMain,
                                    fontSize = 16.sp,
                                    fontWeight = FontWeight.Bold,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = subtitle,
                                    color = ChillColors.TextSub,
                                    fontSize = 12.5.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = stringResource(R.string.following_episodes_subtitle),
                                    color = ChillColors.TextSub.copy(alpha = 0.72f),
                                    fontSize = 12.sp,
                                    lineHeight = 16.sp,
                                )
                            }
                        }
                    }
                }

                when {
                    isLoading && episodes.isEmpty() -> {
                        item(key = "episodes-loading") {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(top = 48.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                CircularProgressIndicator(color = ChillColors.BrandBlue)
                            }
                        }
                    }

                    loadError != null && episodes.isEmpty() -> {
                        item(key = "episodes-error") {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 40.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                Icon(
                                    Icons.Outlined.WifiOff,
                                    contentDescription = null,
                                    tint = ChillColors.TextSub.copy(alpha = 0.7f),
                                    modifier = Modifier.size(30.dp),
                                )
                                Text(
                                    text = followingErrorText(loadError),
                                    color = ChillColors.TextSub,
                                    fontSize = 14.sp,
                                    textAlign = TextAlign.Center,
                                )
                                Button(
                                    onClick = { scope.launch { controller.loadEpisodes(channel.id, refresh = true) } },
                                    shape = CircleShape,
                                    colors = ButtonDefaults.buttonColors(containerColor = ChillColors.BrandBlue),
                                ) {
                                    Text(stringResource(R.string.notifications_retry))
                                }
                            }
                        }
                    }

                    episodes.isEmpty() -> {
                        item(key = "episodes-empty") {
                            Text(
                                text = stringResource(R.string.following_episodes_empty),
                                color = ChillColors.TextSub,
                                fontSize = 14.sp,
                                textAlign = TextAlign.Center,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 44.dp, horizontal = 16.dp),
                            )
                        }
                    }

                    else -> {
                        itemsIndexed(episodes, key = { _, ep -> ep.id }) { _, episode ->
                            val isExpanded = episode.id in expandedEpisodeIds
                            val isSubmitting = episode.id in state.transcribingEpisodeIds
                            FollowedEpisodeCard(
                                platform = channel.platform,
                                episode = episode,
                                isExpanded = isExpanded,
                                isSubmitting = isSubmitting,
                                statusLookup = statusLookup,
                                onToggleExpand = {
                                    expandedEpisodeIds = if (isExpanded) {
                                        expandedEpisodeIds - episode.id
                                    } else {
                                        expandedEpisodeIds + episode.id
                                    }
                                },
                                onTranscribe = {
                                    if (!isProMember) {
                                        onOpenUpgrade()
                                        return@FollowedEpisodeCard
                                    }
                                    scope.launch {
                                        val res = controller.transcribeEpisode(channel.id, episode.id) ?: return@launch
                                        onNotesImported()
                                        if (res.alreadyExists) {
                                            onOpenInbox()
                                        } else {
                                            showToast(toastQueued)
                                        }
                                    }
                                },
                                onOpenInbox = {
                                    onNotesImported()
                                    onOpenInbox()
                                },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FollowedEpisodeCard(
    platform: String,
    episode: FollowedEpisodeItem,
    isExpanded: Boolean,
    isSubmitting: Boolean,
    statusLookup: (String) -> String,
    onToggleExpand: () -> Unit,
    onTranscribe: () -> Unit,
    onOpenInbox: () -> Unit,
) {
    val metaLine = formatEpisodeMetadataLine(episode)
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = Color.White,
        border = androidx.compose.foundation.BorderStroke(0.75.dp, Color.Black.copy(alpha = 0.06f)),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (platform == "youtube" && !episode.thumbnailUrl.isNullOrBlank()) {
                val thumbBitmap = rememberRemoteArtwork(episode.thumbnailUrl)
                if (thumbBitmap != null) {
                    Image(
                        bitmap = thumbBitmap,
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(156.dp)
                            .clip(RoundedCornerShape(12.dp)),
                    )
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (metaLine.isNotEmpty()) {
                    Text(
                        text = metaLine,
                        color = ChillColors.TextSub.copy(alpha = 0.78f),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                if (episode.isNew) {
                    Text(
                        text = stringResource(R.string.following_episodes_new_tag),
                        color = ChillColors.BrandBlue,
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier
                            .background(ChillColors.BrandBlue.copy(alpha = 0.12f), CircleShape)
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    )
                }
                Spacer(Modifier.weight(1f))
                if (episode.hasFreeTranscript && episode.status == "available") {
                    Text(
                        text = stringResource(R.string.following_episodes_free_transcript_tag),
                        color = ChillColors.BrandBlue,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier
                            .background(ChillColors.BrandBlue.copy(alpha = 0.1f), CircleShape)
                            .padding(horizontal = 8.dp, vertical = 3.dp),
                    )
                }
            }

            Text(
                text = episode.title,
                color = ChillColors.TextMain,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
                lineHeight = 20.sp,
            )

            if (!episode.description.isNullOrBlank()) {
                Text(
                    text = episode.description,
                    color = ChillColors.TextSub,
                    fontSize = 13.sp,
                    lineHeight = 18.sp,
                    maxLines = if (isExpanded) Int.MAX_VALUE else 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }

            if (episode.status == "failed" && !episode.errorCode.isNullOrBlank()) {
                Text(
                    text = statusLookup(episode.errorCode),
                    color = Color(0xFFD97706),
                    fontSize = 12.sp,
                    lineHeight = 16.sp,
                )
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (!episode.description.isNullOrBlank()) {
                    Text(
                        text = stringResource(
                            if (isExpanded) R.string.following_episodes_show_less
                            else R.string.following_episodes_show_more,
                        ),
                        color = ChillColors.TextSub,
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier
                            .clickable(onClick = onToggleExpand)
                            .padding(vertical = 4.dp),
                    )
                }
                Spacer(Modifier.weight(1f))
                when (episode.status) {
                    "completed" -> Surface(
                        onClick = onOpenInbox,
                        shape = CircleShape,
                        color = Color(0xFFEAF7EE),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                        ) {
                            Icon(
                                Icons.Outlined.CheckCircle,
                                contentDescription = null,
                                tint = Color(0xFF15803D),
                                modifier = Modifier.size(14.dp),
                            )
                            Text(
                                text = stringResource(R.string.following_episodes_action_in_inbox),
                                color = Color(0xFF15803D),
                                fontSize = 12.5.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }

                    "transcribing" -> Surface(
                        onClick = onOpenInbox,
                        shape = CircleShape,
                        color = ChillColors.BrandBlue.copy(alpha = 0.12f),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(12.dp),
                                strokeWidth = 1.75.dp,
                                color = ChillColors.BrandBlue,
                            )
                            Text(
                                text = stringResource(R.string.following_episodes_action_transcribing),
                                color = ChillColors.BrandBlue,
                                fontSize = 12.5.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }

                    else -> Surface(
                        onClick = onTranscribe,
                        enabled = !isSubmitting,
                        shape = CircleShape,
                        color = if (episode.hasFreeTranscript) ChillColors.BrandBlue else ChillColors.TextMain,
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            if (isSubmitting) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(12.dp),
                                    strokeWidth = 1.75.dp,
                                    color = Color.White,
                                )
                            }
                            Text(
                                text = stringResource(
                                    if (episode.status == "failed") R.string.following_episodes_action_retry
                                    else R.string.following_episodes_action_transcribe,
                                ),
                                color = Color.White,
                                fontSize = 12.5.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun formatEpisodeMetadataLine(episode: FollowedEpisodeItem): String {
    val parts = mutableListOf<String>()
    val locale = LocalConfiguration.current.locales[0]
    episode.publishedAt?.let { raw ->
        runCatching {
            val instant = Instant.parse(raw)
            val pattern = android.text.format.DateFormat.getBestDateTimePattern(locale, "MMMd")
            val formatter = DateTimeFormatter.ofPattern(pattern, locale)
                .withZone(ZoneId.systemDefault())
            formatter.format(instant)
        }.getOrNull()?.let { parts.add(it) }
    }
    val durationSec = episode.durationSec
    if (durationSec != null && durationSec > 0) {
        val totalMinutes = (durationSec / 60.0).roundToInt().coerceAtLeast(1)
        if (totalMinutes >= 60) {
            parts.add(
                stringResource(
                    R.string.following_episodes_duration_hours_minutes,
                    totalMinutes / 60,
                    totalMinutes % 60,
                ),
            )
        } else {
            parts.add(stringResource(R.string.following_episodes_duration_minutes, totalMinutes))
        }
    }
    return parts.joinToString(" · ")
}
