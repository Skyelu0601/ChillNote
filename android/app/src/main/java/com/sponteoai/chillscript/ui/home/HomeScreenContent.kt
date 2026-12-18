package com.sponteoai.chillscript.ui.home

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Delete as FilledDelete
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Error
import androidx.compose.material.icons.outlined.GraphicEq
import androidx.compose.material.icons.outlined.Lightbulb
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Menu
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.outlined.RadioButtonUnchecked
import androidx.compose.material.icons.outlined.Restore
import androidx.compose.material.icons.outlined.NotificationsNone
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.Tag
import androidx.compose.material.icons.outlined.DeleteSweep
import androidx.compose.material.icons.outlined.WorkspacePremium
import com.sponteoai.chillscript.following.FollowingController
import com.sponteoai.chillscript.following.FollowingScreen
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarData
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLocale
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sponteoai.chillscript.R
import com.sponteoai.chillscript.data.local.NoteEntity
import com.sponteoai.chillscript.data.local.NoteTagCrossRef
import com.sponteoai.chillscript.data.local.TagEntity
import com.sponteoai.chillscript.domain.TagColors
import com.sponteoai.chillscript.domain.TagHierarchy
import com.sponteoai.chillscript.domain.TrashPolicy
import com.sponteoai.chillscript.domain.MarkdownImages
import com.sponteoai.chillscript.domain.sourceMetadata
import com.sponteoai.chillscript.ui.markdown.MarkdownText
import com.sponteoai.chillscript.ui.source.NoteSourceCard
import com.sponteoai.chillscript.ui.theme.ChillColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale
import kotlin.math.abs

/**
 * The Android rendering of the current iOS HomeView shell.
 *
 * The SwiftUI HomeHeaderView, HomeSectionPicker, HomeNotesListView,
 * HomeTabBarView, and HomeSearchTabView remain the source of truth. This component is
 * intentionally callback driven so Android data and business logic do not
 * leak Material defaults back into the visible product.
 */
@Composable
fun HomeScreenContent(
    notes: List<NoteEntity>,
    allNotes: List<NoteEntity>,
    searchMatchedNotes: List<NoteEntity> = allNotes,
    tags: List<TagEntity>,
    noteTags: List<NoteTagCrossRef>,
    selectedTab: HomePrimaryTab = HomePrimaryTab.LIBRARY,
    onSelectTab: (HomePrimaryTab) -> Unit = {},
    followingController: FollowingController? = null,
    signedInUserId: String? = null,
    accountInitials: String? = null,
    selectedSection: String,
    selectedTagId: String?,
    headerTitle: String,
    showSectionPicker: Boolean,
    searchVisible: Boolean,
    searchQuery: String,
    isSelectionMode: Boolean,
    selectedNoteIds: Set<String>,
    isRecording: Boolean,
    isVoiceProcessing: Boolean,
    initialNotesSyncing: Boolean,
    hasLoadedNotesAtLeastOnce: Boolean,
    pendingRecordings: List<com.sponteoai.chillscript.voice.PendingRecording> = emptyList(),
    subscriptionTier: String,
    hasBillingIssue: Boolean = false,
    onFixBillingIssue: () -> Unit = {},
    billingReminderUserId: String? = null,
    billingReminderEnabled: Boolean = true,
    creditBalance: Int?,
    snackbarHostState: SnackbarHostState,
    onSelectSection: (String) -> Unit,
    onBackToLibrary: () -> Unit = {},
    onToggleSearch: () -> Unit,
    onSearchQueryChange: (String) -> Unit,
    onOpenNote: (NoteEntity) -> Unit,
    onOpenSearchMatch: (NoteEntity, String) -> Unit = { note, _ -> onOpenNote(note) },
    onToggleNoteSelection: (NoteEntity) -> Unit,
    onEnterSelectionMode: () -> Unit,
    onExitSelectionMode: () -> Unit,
    onSelectAll: () -> Unit,
    onDeleteSelection: () -> Unit,
    onPin: (NoteEntity) -> Unit,
    onManageTags: (NoteEntity) -> Unit,
    onMove: (NoteEntity, String) -> Unit,
    onDelete: (NoteEntity) -> Unit,
    onRestore: (NoteEntity) -> Unit,
    onPermanentDelete: (NoteEntity) -> Unit,
    onOpenSource: (String) -> Unit,
    onEmptyTrash: () -> Unit,
    onCreateBlankNote: () -> Unit,
    onStartVoiceRecording: () -> Unit,
    onCancelVoiceRecording: () -> Unit,
    onConfirmVoiceRecording: () -> Unit,
    onPasteLink: (((Boolean) -> Unit) -> Unit),
    onReadClipboardText: () -> String = { "" },
    onImportLink: (String) -> Unit = {},
    onNotesImportedFromFollowing: () -> Unit = {},
    onOpenSubscription: () -> Unit,
    onResolveImportCredits: (NoteEntity) -> Unit,
    onOpenChillo: () -> Unit,
    chilloTabContent: (@Composable (bottomBarPadding: Dp, onComposerFocusChange: (Boolean) -> Unit) -> Unit)? = null,
    onRetryPendingRecording: (com.sponteoai.chillscript.voice.PendingRecording, (com.sponteoai.chillscript.voice.PendingRecordingSaveOutcome) -> Unit) -> Unit = { _, _ -> },
    onDeletePendingRecording: (com.sponteoai.chillscript.voice.PendingRecording) -> Unit = {},
    onOpenSettings: () -> Unit,
    onSelectTag: (TagEntity) -> Unit,
    onRenameTag: (TagEntity, String, String) -> Unit = { _, _, _ -> },
    onDeleteTag: (TagEntity) -> Unit,
    firstActionGuideState: HomeFirstActionGuideState,
    onDismissFirstActionGuide: () -> Unit,
    onOpenFirstActionTarget: () -> Unit,
    notifications: List<com.sponteoai.chillscript.data.remote.InboxNotification> = emptyList(),
    notificationsLoading: Boolean = false,
    notificationsFailed: Boolean = false,
    onRefreshNotifications: () -> Unit = {},
    onReadNotification: (String) -> Unit = {},
    noteRevealTargetId: String? = null,
    onNoteRevealed: (String) -> Unit = {},
    modifier: Modifier = Modifier,
) {
    val visibleNotifications = notifications.filter { subscriptionTier != "pro" || it.kind != "welcome_credits" }
    LaunchedEffect(subscriptionTier) { onRefreshNotifications() }
    var showQuickCaptureSheet by remember { mutableStateOf(false) }
    var isChilloInputFocused by remember { mutableStateOf(false) }
    var guideTargetBounds by remember(firstActionGuideState.targetNoteId) { mutableStateOf<Rect?>(null) }
    val isTrash = selectedSection == "trash"
    val isProMember = subscriptionTier.equals("pro", ignoreCase = true)
    val showInlinePendingRecordings = !isTrash && !isSelectionMode && selectedTagId == null && selectedSection == "inbox" && searchQuery.isBlank()
    val visiblePendingRecordings = if (showInlinePendingRecordings) pendingRecordings else emptyList()
    val pendingPlayer = com.sponteoai.chillscript.ui.recordings.rememberInlinePendingRecordingPlayer()
    val retryingPendingPaths = remember { mutableStateMapOf<String, Boolean>() }
    val locale = LocalLocale.current.platformLocale
    val notesListState = rememberLazyListState()
    val shouldShowBottomTabBar = !isSelectionMode &&
        !isRecording &&
        !searchVisible &&
        !isTrash &&
        !(selectedTab == HomePrimaryTab.CHILLO && isChilloInputFocused)
    val emptyStateBottomInset = when {
        isSelectionMode -> 0.dp
        shouldShowBottomTabBar -> 104.dp
        else -> WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    }

    LaunchedEffect(noteRevealTargetId, notes.map { it.id }) {
        val noteId = noteRevealTargetId ?: return@LaunchedEffect
        val targetIndex = notes.indexOfFirst { it.id == noteId }
        if (targetIndex >= 0) {
            notesListState.animateScrollToItem(targetIndex)
            onNoteRevealed(noteId)
        }
    }

    BackHandler(enabled = selectedTab != HomePrimaryTab.LIBRARY && !searchVisible) {
        isChilloInputFocused = false
        onSelectTab(HomePrimaryTab.LIBRARY)
    }

    BackHandler(enabled = selectedTab == HomePrimaryTab.LIBRARY && (isTrash || selectedTagId != null) && !searchVisible) {
        onBackToLibrary()
    }

    Box(
        modifier
            .fillMaxSize()
            .background(ChillColors.BackgroundPrimary),
    ) {
        when (selectedTab) {
            HomePrimaryTab.FOLLOWING -> {
                if (followingController != null) {
                    FollowingScreen(
                        controller = followingController,
                        userId = signedInUserId,
                        isProMember = isProMember,
                        onOpenUpgrade = onOpenSubscription,
                        onNotesImported = onNotesImportedFromFollowing,
                        onOpenInbox = { onSelectTab(HomePrimaryTab.LIBRARY) },
                        bottomBarPadding = if (shouldShowBottomTabBar) 106.dp else 28.dp,
                    )
                }
            }

            HomePrimaryTab.CHILLO -> {
                if (chilloTabContent != null) {
                    chilloTabContent(
                        if (shouldShowBottomTabBar) 82.dp else 0.dp,
                    ) { focused ->
                        isChilloInputFocused = focused
                    }
                }
            }

            HomePrimaryTab.LIBRARY -> {
                if (searchVisible) {
                    HomeSearchScreen(
                        query = searchQuery,
                        onQueryChange = onSearchQueryChange,
                        allNotes = allNotes,
                        searchMatchedNotes = searchMatchedNotes,
                        availableTags = tags,
                        noteTags = noteTags,
                        onSelectTag = { tag ->
                            onToggleSearch()
                            onSelectTag(tag)
                        },
                        onRenameTag = onRenameTag,
                        onDeleteTag = onDeleteTag,
                        onOpenNote = { note ->
                            onOpenSearchMatch(note, searchQuery)
                        },
                        onClose = onToggleSearch,
                    )
                } else {
                    Column(Modifier.fillMaxSize()) {
                        IOSHomeHeader(
                            isSelectionMode = isSelectionMode,
                            isTrash = isTrash,
                            isSearchVisible = searchVisible,
                            isRecording = isRecording,
                            headerTitle = headerTitle,
                            selectedCount = selectedNoteIds.size,
                            visibleCount = notes.size,
                            showsBackToLibrary = selectedTagId != null || isTrash,
                            accountInitials = accountInitials,
                            isProMember = isProMember,
                            creditBalance = creditBalance,
                            onBackToLibrary = onBackToLibrary,
                            onOpenSubscription = onOpenSubscription,
                            onOpenAccount = onOpenSettings,
                            onToggleSearch = onToggleSearch,
                            hasUnreadNotifications = visibleNotifications.any { it.readAt == null },
                            onExitSelection = onExitSelectionMode,
                            onSelectAll = onSelectAll,
                            onDeleteSelection = onDeleteSelection,
                            onEmptyTrash = onEmptyTrash,
                        )

                        if (!isTrash && showSectionPicker) {
                            IOSHomeSectionPicker(
                                selectedSection = selectedSection,
                                onSelectSection = onSelectSection,
                                modifier = Modifier.padding(horizontal = 24.dp, vertical = 12.dp),
                            )
                        }

                        Box(Modifier.weight(1f)) {
                            if (notes.isEmpty() && visiblePendingRecordings.isEmpty() && !hasLoadedNotesAtLeastOnce) {
                                IOSHomeNotesLoadingView(Modifier.fillMaxSize())
                            } else if (notes.isEmpty() && visiblePendingRecordings.isEmpty() && initialNotesSyncing) {
                                IOSHomeNotesSyncingView(Modifier.fillMaxSize())
                            } else if (isVoiceProcessing && notes.isEmpty() && visiblePendingRecordings.isEmpty()) {
                                Row(
                                    Modifier.align(Alignment.Center).padding(horizontal = 32.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                                ) {
                                    CircularProgressIndicator(
                                        modifier = Modifier.size(22.dp),
                                        color = ChillColors.BrandBlue,
                                        strokeWidth = 2.5.dp,
                                    )
                                    Text(
                                        stringResource(R.string.voice_processing),
                                        color = ChillColors.TextSub,
                                        style = MaterialTheme.typography.bodyMedium,
                                    )
                                }
                            } else if (notes.isEmpty() && visiblePendingRecordings.isEmpty() && firstActionGuideState.stage != HomeFirstActionStage.SharePrompt) {
                                IOSHomeEmptyState(
                                    section = selectedSection,
                                    hasActiveSearch = searchQuery.isNotBlank(),
                                    modifier = Modifier.fillMaxSize().padding(bottom = emptyStateBottomInset),
                                )
                            } else {
                                LazyColumn(
                                    modifier = Modifier.fillMaxSize(),
                                    state = notesListState,
                                    contentPadding = androidx.compose.foundation.layout.PaddingValues(
                                        start = 24.dp,
                                        top = 4.dp,
                                        end = 24.dp,
                                        bottom = when {
                                            isSelectionMode -> 116.dp
                                            isTrash -> 28.dp
                                            else -> 110.dp
                                        },
                                    ),
                                    verticalArrangement = Arrangement.spacedBy(16.dp),
                                ) {
                                    items(visiblePendingRecordings, key = { "pending:${it.file.absolutePath}" }) { recording ->
                                        val path = recording.file.absolutePath
                                        val isRetrying = retryingPendingPaths[path] == true
                                        com.sponteoai.chillscript.ui.recordings.InlineFailedRecordingCard(
                                            recording = recording,
                                            isPlaying = pendingPlayer.playingPath == path,
                                            isRetrying = isRetrying,
                                            onTogglePlay = { pendingPlayer.toggle(recording) },
                                            onRetry = {
                                                if (!isRetrying) {
                                                    pendingPlayer.stopIfPlaying(path)
                                                    retryingPendingPaths[path] = true
                                                    onRetryPendingRecording(recording) {
                                                        retryingPendingPaths.remove(path)
                                                    }
                                                }
                                            },
                                            onDelete = {
                                                pendingPlayer.stopIfPlaying(path)
                                                retryingPendingPaths.remove(path)
                                                onDeletePendingRecording(recording)
                                            },
                                        )
                                    }
                                    items(notes, key = { it.id }) { note ->
                                        IOSNoteCard(
                                            note = note,
                                            tags = tagsForNote(note.id, tags, noteTags),
                                            searchQuery = searchQuery,
                                            isTrash = isTrash,
                                            isSelectionMode = isSelectionMode,
                                            isSelected = note.id in selectedNoteIds,
                                            locale = locale,
                                            onClick = {
                                                if (isSelectionMode) {
                                                    onToggleNoteSelection(note)
                                                } else {
                                                    if (note.id == firstActionGuideState.targetNoteId) onOpenFirstActionTarget()
                                                    onOpenNote(note)
                                                }
                                            },
                                            onToggleSelection = { onToggleNoteSelection(note) },
                                            onEnterSelectionMode = onEnterSelectionMode,
                                            onPin = { onPin(note) },
                                            onManageTags = { onManageTags(note) },
                                            onMove = { onMove(note, it) },
                                            onDelete = { onDelete(note) },
                                            onRestore = { onRestore(note) },
                                            onPermanentDelete = { onPermanentDelete(note) },
                                            onOpenSource = onOpenSource,
                                            creditActionLabel = if (isProMember) {
                                                stringResource(R.string.common_retry)
                                            } else {
                                                stringResource(R.string.sidebar_membership_upgrade)
                                            },
                                            onResolveImportCredits = { onResolveImportCredits(note) },
                                            modifier = if (note.id == firstActionGuideState.targetNoteId) {
                                                Modifier.onGloballyPositioned { guideTargetBounds = it.boundsInRoot() }
                                            } else Modifier,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        if (isRecording) {
            IOSQuickCaptureDock(
                isRecording = true,
                isVoiceProcessing = isVoiceProcessing,
                isLinkProcessing = false,
                onStartRecording = onStartVoiceRecording,
                onCancelRecording = onCancelVoiceRecording,
                onConfirmRecording = onConfirmVoiceRecording,
                onPasteLink = onPasteLink,
                onCreateText = onCreateBlankNote,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .imePadding()
                    .padding(bottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding() + 4.dp),
            )
        } else if (shouldShowBottomTabBar) {
            HomeBottomTabBar(
                selectedTab = selectedTab,
                onSelectTab = { tab ->
                    isChilloInputFocused = false
                    onSelectTab(tab)
                },
                onTapQuickCapture = { showQuickCaptureSheet = true },
                modifier = Modifier.align(Alignment.BottomCenter),
            )
        }

        if (showQuickCaptureSheet) {
            QuickCaptureSheet(
                isProMember = isProMember,
                creditBalance = creditBalance,
                onDismiss = { showQuickCaptureSheet = false },
                onOpenUpgrade = onOpenSubscription,
                onReadClipboardText = onReadClipboardText,
                onImportLink = { url ->
                    onSelectTab(HomePrimaryTab.LIBRARY)
                    onImportLink(url)
                },
                onStartVoice = {
                    onSelectTab(HomePrimaryTab.LIBRARY)
                    onStartVoiceRecording()
                },
                onCreateBlankNote = {
                    onSelectTab(HomePrimaryTab.LIBRARY)
                    onCreateBlankNote()
                },
            )
        }

        SnackbarHost(
            hostState = snackbarHostState,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(horizontal = 24.dp)
                .padding(
                    bottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding() +
                        if (isSelectionMode || shouldShowBottomTabBar) 96.dp else 12.dp,
                ),
        ) { data -> IOSHomeSnackbar(data) }

        AnimatedVisibility(
            visible = selectedTab == HomePrimaryTab.LIBRARY &&
                !searchVisible &&
                !isTrash &&
                !isSelectionMode &&
                !isRecording &&
                !hasBillingIssue &&
                firstActionGuideState.stage == HomeFirstActionStage.SharePrompt,
            modifier = Modifier.align(Alignment.BottomCenter),
            enter = slideInVertically(
                animationSpec = spring(dampingRatio = 0.86f, stiffness = Spring.StiffnessMediumLow),
                initialOffsetY = { it },
            ) + fadeIn(animationSpec = spring(dampingRatio = 0.86f, stiffness = Spring.StiffnessMediumLow)),
            exit = slideOutVertically(
                animationSpec = spring(dampingRatio = 0.86f, stiffness = Spring.StiffnessMediumLow),
                targetOffsetY = { it },
            ) + fadeOut(animationSpec = spring(dampingRatio = 0.86f, stiffness = Spring.StiffnessMediumLow)),
        ) {
            IOSFirstActionSharePrompt(
                onDismiss = onDismissFirstActionGuide,
                onPasteLink = { showQuickCaptureSheet = true },
                modifier = Modifier.padding(
                    bottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding() + 104.dp,
                ),
            )
        }

        if (selectedTab == HomePrimaryTab.LIBRARY &&
            !searchVisible &&
            !isTrash &&
            !hasBillingIssue &&
            firstActionGuideState.stage == HomeFirstActionStage.OpenImportedNote
        ) {
            guideTargetBounds?.let { bounds ->
                IOSFirstActionImportedNoteSpotlight(
                    targetBounds = bounds,
                    onDismiss = onDismissFirstActionGuide,
                )
            }
        }
        val context = androidx.compose.ui.platform.LocalContext.current
        val billingReminderStore = remember(context) {
            com.sponteoai.chillscript.billing.BillingReminderStore(context)
        }
        BillingIssueReminder(
            userId = billingReminderUserId,
            hasBillingIssue = hasBillingIssue,
            hasProAccess = isProMember,
            enabled = billingReminderEnabled && selectedTab == HomePrimaryTab.LIBRARY && !isTrash &&
                !isSelectionMode && !searchVisible && !isRecording && !isVoiceProcessing &&
                !initialNotesSyncing,
            store = billingReminderStore,
            onFixPayment = onFixBillingIssue,
        )
    }
}

@Composable
private fun IOSHomeNotesLoadingView(modifier: Modifier = Modifier) {
    LazyColumn(
        modifier = modifier,
        contentPadding = androidx.compose.foundation.layout.PaddingValues(
            start = 24.dp,
            end = 24.dp,
            bottom = 100.dp,
        ),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        items(4) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(ChillColors.CardBackground, RoundedCornerShape(16.dp))
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Box(
                    Modifier
                        .width(90.dp)
                        .height(10.dp)
                        .background(ChillColors.TextSub.copy(alpha = 0.25f), RoundedCornerShape(4.dp)),
                )
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height(14.dp)
                        .background(ChillColors.TextSub.copy(alpha = 0.20f), RoundedCornerShape(6.dp)),
                )
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height(14.dp)
                        .background(ChillColors.TextSub.copy(alpha = 0.16f), RoundedCornerShape(6.dp)),
                )
                Box(
                    Modifier
                        .width(140.dp)
                        .height(14.dp)
                        .background(ChillColors.TextSub.copy(alpha = 0.12f), RoundedCornerShape(6.dp)),
                )
            }
        }
    }
}

@Composable
private fun IOSHomeNotesSyncingView(modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.padding(top = 92.dp, bottom = 180.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        CircularProgressIndicator(
            modifier = Modifier.size(24.dp),
            color = ChillColors.BrandBlue,
            strokeWidth = 2.5.dp,
        )
        Text(
            stringResource(R.string.home_notes_syncing),
            color = ChillColors.TextSub,
            fontSize = 14.sp,
            fontWeight = FontWeight.Medium,
        )
    }
}

@Composable
private fun IOSHomeSnackbar(data: SnackbarData) {
    Surface(
        color = ChillColors.TextMain.copy(alpha = 0.94f),
        shape = RoundedCornerShape(14.dp),
        shadowElevation = 8.dp,
    ) {
        Row(
            Modifier.padding(start = 16.dp, end = 8.dp, top = 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                data.visuals.message,
                color = ChillColors.BackgroundPrimary,
                fontSize = 14.sp,
                fontWeight = FontWeight.Medium,
                modifier = Modifier.weight(1f),
            )
            data.visuals.actionLabel?.let { actionLabel ->
                TextButton(onClick = data::performAction) {
                    Text(
                        actionLabel,
                        color = ChillColors.BrandBlue,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
        }
    }
}


@Composable
private fun IOSHomeHeader(
    isSelectionMode: Boolean,
    isTrash: Boolean,
    isSearchVisible: Boolean,
    isRecording: Boolean,
    headerTitle: String,
    selectedCount: Int,
    visibleCount: Int,
    showsBackToLibrary: Boolean,
    accountInitials: String?,
    isProMember: Boolean,
    creditBalance: Int?,
    onBackToLibrary: () -> Unit,
    onOpenSubscription: () -> Unit,
    onOpenAccount: () -> Unit,
    onToggleSearch: () -> Unit,
    hasUnreadNotifications: Boolean,
    onExitSelection: () -> Unit,
    onSelectAll: () -> Unit,
    onDeleteSelection: () -> Unit,
    onEmptyTrash: () -> Unit,
) {
    val searchDescription = stringResource(R.string.home_accessibility_search)
    val emptyTrashDescription = stringResource(R.string.home_accessibility_empty_recycle_bin)
    val accountDescription = stringResource(R.string.home_header_accessibility_account)

    Box(
        Modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(horizontal = 20.dp)
            .padding(top = 14.dp, bottom = 6.dp)
            .height(42.dp),
        contentAlignment = Alignment.Center,
    ) {
        if (isSelectionMode) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    stringResource(R.string.common_cancel),
                    modifier = Modifier.clickable(onClick = onExitSelection).padding(vertical = 10.dp),
                    color = ChillColors.TextSub,
                    style = MaterialTheme.typography.bodyMedium,
                )
                Spacer(Modifier.weight(1f))
                Text(
                    stringResource(
                        if (selectedCount < visibleCount) R.string.home_select_all else R.string.home_deselect_all,
                    ),
                    modifier = Modifier.clickable(onClick = onSelectAll).padding(10.dp),
                    color = ChillColors.BrandBlue,
                    style = MaterialTheme.typography.bodyMedium,
                )
                IconButton(onClick = onDeleteSelection, enabled = selectedCount > 0) {
                    Icon(
                        Icons.Outlined.Delete,
                        contentDescription = stringResource(R.string.home_batch_delete_action),
                        tint = Color(0xFFCC3A3A).copy(alpha = if (selectedCount > 0) 0.8f else 0.3f),
                    )
                }
            }
        } else {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                if (showsBackToLibrary) {
                    Surface(
                        onClick = onBackToLibrary,
                        shape = CircleShape,
                        color = Color.White,
                        shadowElevation = 2.dp,
                        modifier = Modifier.size(38.dp),
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                                contentDescription = stringResource(R.string.common_back),
                                tint = ChillColors.TextMain,
                                modifier = Modifier.size(18.dp),
                            )
                        }
                    }
                }

                if (headerTitle == "ChillScript") {
                    Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(
                            text = "ChillScript",
                            color = ChillColors.TextMain,
                            fontSize = 25.sp,
                            fontWeight = FontWeight.Bold,
                            letterSpacing = (-0.6).sp,
                            maxLines = 1,
                        )
                        Box(
                            Modifier
                                .padding(bottom = 5.dp)
                                .size(6.dp)
                                .clip(CircleShape)
                                .background(ChillColors.BrandBlue),
                        )
                    }
                } else {
                    Text(
                        text = headerTitle,
                        color = ChillColors.TextMain,
                        fontSize = 24.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = (-0.5).sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                }

                Spacer(Modifier.weight(1f))

                if (isTrash) {
                    Surface(
                        onClick = onEmptyTrash,
                        shape = CircleShape,
                        color = Color.White,
                        shadowElevation = 2.dp,
                        modifier = Modifier.size(38.dp),
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = Icons.Outlined.DeleteSweep,
                                contentDescription = emptyTrashDescription,
                                tint = Color(0xFFD14343),
                                modifier = Modifier.size(18.dp),
                            )
                        }
                    }
                } else {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        if (!isProMember && creditBalance != null) {
                            val balance = creditBalance.coerceAtLeast(0)
                            val accent = when {
                                balance == 0 -> Color(0xFFD14343)
                                balance <= 10 -> Color(0xFFD97706)
                                else -> ChillColors.TextSub
                            }
                            Row(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .clickable(enabled = !isRecording, onClick = onOpenSubscription)
                                    .padding(horizontal = 6.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(3.dp),
                            ) {
                                Icon(
                                    imageVector = if (balance == 0) Icons.Outlined.Lock else Icons.Outlined.Bolt,
                                    contentDescription = null,
                                    tint = accent,
                                    modifier = Modifier.size(13.dp),
                                )
                                Text(
                                    text = "$balance",
                                    color = accent,
                                    fontSize = 13.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }

                        Surface(
                            onClick = onToggleSearch,
                            enabled = !isRecording,
                            shape = CircleShape,
                            color = Color.White,
                            shadowElevation = 2.dp,
                            modifier = Modifier.size(38.dp),
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    imageVector = Icons.Outlined.Search,
                                    contentDescription = searchDescription,
                                    tint = if (isSearchVisible) ChillColors.BrandBlue else ChillColors.TextMain,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                        }

                        Box {
                            Surface(
                                onClick = onOpenAccount,
                                enabled = !isRecording,
                                shape = CircleShape,
                                color = ChillColors.TextMain,
                                shadowElevation = 2.dp,
                                modifier = Modifier.size(38.dp),
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    if (!accountInitials.isNullOrBlank()) {
                                        Text(
                                            text = accountInitials,
                                            color = Color.White,
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            maxLines = 1,
                                        )
                                    } else {
                                        Icon(
                                            imageVector = Icons.Outlined.Person,
                                            contentDescription = accountDescription,
                                            tint = Color.White,
                                            modifier = Modifier.size(18.dp),
                                        )
                                    }
                                }
                            }
                            if (hasUnreadNotifications) {
                                Box(
                                    Modifier
                                        .align(Alignment.TopEnd)
                                        .size(10.dp)
                                        .clip(CircleShape)
                                        .background(ChillColors.BrandBlue)
                                        .border(1.5.dp, ChillColors.BackgroundPrimary, CircleShape),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun IOSRoundHeaderButton(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    tint: Color = ChillColors.TextMain,
    badge: Boolean = false,
    bordered: Boolean = false,
    enabled: Boolean = true,
) {
    Box(modifier.size(44.dp), contentAlignment = Alignment.Center) {
        IconButton(onClick = onClick, enabled = enabled, modifier = Modifier.fillMaxSize()) {
            Icon(
                icon,
                contentDescription,
                tint = tint.copy(alpha = if (enabled) 1f else 0.3f),
                modifier = Modifier.size(if (bordered) 18.dp else 22.dp),
            )
        }
        if (bordered) {
            Box(
                Modifier
                    .matchParentSize()
                    .padding(4.dp)
                    .border(1.dp, ChillColors.BorderSubtle, CircleShape),
            )
        }
        if (badge) {
            Box(
                Modifier
                    .align(Alignment.TopEnd)
                    .padding(top = 9.dp, end = 9.dp)
                    .size(7.dp)
                    .background(Color.Red, CircleShape),
            )
        }
    }
}

@Composable
private fun IOSHomeWordmark(title: String, modifier: Modifier = Modifier) {
    val label = if (title == "ChillScript") buildAnnotatedString {
        pushStyle(SpanStyle(color = Color.Black))
        append("Chill")
        pop()
        pushStyle(SpanStyle(color = ChillColors.BrandBlue))
        append("Script")
        pop()
    } else AnnotatedString(title)
    Text(
        text = label,
        modifier = modifier,
        textAlign = TextAlign.Center,
        color = ChillColors.TextMain,
        fontFamily = FontFamily.Serif,
        fontSize = 22.sp,
        fontWeight = FontWeight.SemiBold,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
    )
}

@Composable
private fun IOSHomeSearchBar(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val focusRequester = remember { FocusRequester() }
    val keyboardController = LocalSoftwareKeyboardController.current
    LaunchedEffect(focusRequester) {
        focusRequester.requestFocus()
        keyboardController?.show()
    }
    Row(
        modifier
            .fillMaxWidth()
            .height(48.dp)
            .background(ChillColors.TextSub.copy(alpha = 0.08f), RoundedCornerShape(16.dp))
            .border(1.dp, Color.Black.copy(alpha = 0.03f), RoundedCornerShape(16.dp))
            .padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(Icons.Outlined.Search, contentDescription = null, tint = ChillColors.TextSub, modifier = Modifier.size(18.dp))
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            modifier = Modifier.weight(1f).focusRequester(focusRequester),
            textStyle = TextStyle(
                color = ChillColors.TextMain,
                fontSize = 15.sp,
                lineHeight = 20.sp,
                fontWeight = FontWeight.Medium,
            ),
            singleLine = true,
            cursorBrush = SolidColor(ChillColors.BrandBlue),
            decorationBox = { inner ->
                if (value.isEmpty()) {
                    Text(
                        stringResource(R.string.home_search_placeholder),
                        color = ChillColors.TextSub,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Medium,
                    )
                }
                inner()
            },
        )
        if (value.isNotEmpty()) {
            IconButton(onClick = { onValueChange("") }, modifier = Modifier.size(32.dp)) {
                Icon(
                    Icons.Outlined.Close,
                    contentDescription = stringResource(R.string.home_search_clear_accessibility),
                    tint = ChillColors.TextSub,
                    modifier = Modifier.size(16.dp),
                )
            }
        }
    }
}

@Composable
private fun IOSHomeSectionPicker(
    selectedSection: String,
    onSelectSection: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val sections = listOf(
        "inbox" to R.string.home_section_inbox,
        "drafts" to R.string.home_section_drafts,
        "published" to R.string.home_section_published,
    )
    Row(
        modifier.fillMaxWidth().height(52.dp).border(
            width = 0.dp,
            color = Color.Transparent,
            shape = RoundedCornerShape(0.dp),
        ),
    ) {
        sections.forEach { (section, title) ->
            val selected = selectedSection == section
            Column(
                Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .clickable(role = Role.Tab) {
                        if (!selected) onSelectSection(section)
                    },
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Bottom,
            ) {
                Spacer(Modifier.weight(1f))
                Text(
                    stringResource(title),
                    color = ChillColors.TextMain.copy(alpha = if (selected) 1f else 0.62f),
                    fontSize = 16.sp,
                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(10.dp))
                Box(
                    Modifier
                        .width(when (section) { "inbox" -> 64.dp; "drafts" -> 68.dp; else -> 96.dp })
                        .height(3.dp)
                        .background(if (selected) ChillColors.BrandBlue else Color.Transparent, CircleShape),
                )
            }
        }
    }
    Box(Modifier.fillMaxWidth().padding(horizontal = 24.dp).height(1.dp).background(ChillColors.Separator.copy(alpha = 0.72f)))
}

@Composable
private fun IOSNoteCard(
    note: NoteEntity,
    tags: List<TagEntity>,
    searchQuery: String,
    isTrash: Boolean,
    isSelectionMode: Boolean,
    isSelected: Boolean,
    locale: Locale,
    onClick: () -> Unit,
    onToggleSelection: () -> Unit,
    onEnterSelectionMode: () -> Unit,
    onPin: () -> Unit,
    onManageTags: () -> Unit,
    onMove: (String) -> Unit,
    onDelete: () -> Unit,
    onRestore: () -> Unit,
    onPermanentDelete: () -> Unit,
    onOpenSource: (String) -> Unit,
    creditActionLabel: String,
    onResolveImportCredits: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var menuOpen by remember { mutableStateOf(false) }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Box {
            Row(
                Modifier
                    .fillMaxWidth()
                    .shadow(8.dp, RoundedCornerShape(16.dp), ambientColor = ChillColors.Shadow, spotColor = ChillColors.Shadow)
                    .background(ChillColors.CardBackground, RoundedCornerShape(16.dp))
                    .clickable(onClick = onClick)
                    .padding(16.dp),
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (isSelectionMode) {
                    Icon(
                        if (isSelected) Icons.Filled.CheckCircle else Icons.Outlined.RadioButtonUnchecked,
                        contentDescription = null,
                        tint = if (isSelected) ChillColors.BrandBlue else ChillColors.TextSub,
                        modifier = Modifier
                            .size(22.dp)
                            .semantics { role = Role.Checkbox }
                            .clickable(onClick = onToggleSelection),
                    )
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            relativeDate(note.createdAt, locale),
                            color = ChillColors.TextSub,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                        )
                        if (note.pinnedAt != null) {
                            Icon(
                                Icons.Outlined.PushPin,
                                contentDescription = stringResource(R.string.note_pinned_accessibility),
                                tint = ChillColors.BrandBlue,
                                modifier = Modifier.padding(start = 4.dp).size(13.dp),
                            )
                        }
                        Spacer(Modifier.weight(1f))
                        if (!isSelectionMode) Spacer(Modifier.width(28.dp))
                    }

                    val needsUpgrade = note.importStatus == "failed" &&
                        note.importErrorCode == "insufficient_credits"
                    when {
                        note.importStatus == "queued" || note.importStatus == "processing" -> IOSLinkImportPreparingView()
                        needsUpgrade -> {
                            note.sourceMetadata()?.let { source ->
                                NoteSourceCard(
                                    source = source,
                                    compact = true,
                                    compactTitle = stringResource(
                                        R.string.link_import_saved_source_title,
                                        source.platformName,
                                    ),
                                    compactSubtitle = stringResource(R.string.link_import_saved_in_inbox),
                                    onOpen = { onOpenSource(source.url) },
                                )
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                Text(
                                    stringResource(R.string.link_import_upgrade_message),
                                    modifier = Modifier.weight(1f),
                                    color = ChillColors.TextMain,
                                    fontSize = 13.sp,
                                    lineHeight = 18.sp,
                                )
                                Button(
                                    onClick = onResolveImportCredits,
                                    modifier = Modifier.height(44.dp).widthIn(min = 104.dp),
                                    shape = RoundedCornerShape(14.dp),
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = ChillColors.BrandBlue,
                                        contentColor = Color.White,
                                    ),
                                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 20.dp),
                                ) {
                                    Text(
                                        creditActionLabel,
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                }
                            }
                        }
                        note.content.isNotBlank() -> {
                            if (searchQuery.isBlank()) {
                                MarkdownText(
                                    markdown = note.content,
                                    maxLines = 5,
                                    modifier = Modifier.fillMaxWidth(),
                                )
                            } else {
                                Text(
                                    text = highlightedSearchPreview(note.content, searchQuery),
                                    color = ChillColors.TextMain,
                                    style = MaterialTheme.typography.bodyMedium,
                                    maxLines = 5,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.fillMaxWidth(),
                                )
                            }
                        }
                    }

                    if (!needsUpgrade && tags.isNotEmpty()) {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            tags.take(3).forEach { tag -> IOSTagPill(tag, searchQuery) }
                            if (tags.size > 3) {
                                Text(
                                    "+${tags.size - 3}",
                                    color = ChillColors.TextSub,
                                    fontSize = 13.sp,
                                    modifier = Modifier.align(Alignment.CenterVertically),
                                )
                            }
                        }
                    }

                    if (!needsUpgrade) {
                        note.sourceMetadata()?.let { source ->
                            NoteSourceCard(source = source, compact = true, onOpen = { onOpenSource(source.url) })
                        }
                    }

                    if (note.importStatus == "failed" && note.importErrorCode != "insufficient_credits") {
                        Text(
                            stringResource(R.string.link_import_failed),
                            color = MaterialTheme.colorScheme.error,
                            fontSize = 13.sp,
                        )
                    }
                }
            }

            if (!isSelectionMode) {
                IconButton(
                    onClick = { menuOpen = true },
                    modifier = Modifier.align(Alignment.TopEnd).padding(top = 6.dp, end = 6.dp),
                ) {
                    Icon(
                        Icons.Outlined.MoreVert,
                        contentDescription = stringResource(R.string.note_actions),
                        tint = ChillColors.TextSub,
                    )
                }
                DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                    if (isTrash) {
                        IOSMenuItem(R.string.note_restore, Icons.AutoMirrored.Outlined.ArrowBack) {
                            menuOpen = false
                            onRestore()
                        }
                        IOSMenuItem(R.string.trash_delete_permanently, Icons.Outlined.DeleteSweep, destructive = true) {
                            menuOpen = false
                            onPermanentDelete()
                        }
                    } else {
                        IOSMenuItem(R.string.home_select_notes, Icons.Outlined.CheckCircle) {
                            menuOpen = false
                            onEnterSelectionMode()
                        }
                        IOSMenuItem(R.string.home_batch_tag_title, Icons.Outlined.Tag) {
                            menuOpen = false
                            onManageTags()
                        }
                        IOSMenuItem(
                            if (note.pinnedAt == null) R.string.note_pin_action else R.string.note_unpin_action,
                            Icons.Outlined.PushPin,
                        ) {
                            menuOpen = false
                            onPin()
                        }
                        listOf("inbox", "drafts", "published").filter { it != note.section }.forEach { section ->
                            IOSMenuItem(section.moveResource(), Icons.Outlined.Description) {
                                menuOpen = false
                                onMove(section)
                            }
                        }
                        IOSMenuItem(R.string.common_delete, Icons.Outlined.Delete, destructive = true) {
                            menuOpen = false
                            onDelete()
                        }
                    }
                }
            }
        }
        if (isTrash) {
            val days = note.deletedAt?.let(TrashPolicy::daysRemaining) ?: 0
            Text(
                if (days == 0L) stringResource(R.string.trash_expires_today)
                else androidx.compose.ui.res.pluralStringResource(
                    R.plurals.trash_days_left,
                    days.coerceAtMost(Int.MAX_VALUE.toLong()).toInt(),
                    days,
                ),
                color = ChillColors.TextSub,
                fontSize = 13.sp,
                modifier = Modifier.padding(horizontal = 8.dp),
            )
        }
    }
}

@Composable
private fun IOSLinkImportPreparingView() {
    var dotCount by remember { mutableStateOf(1) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(420)
            dotCount = dotCount % 3 + 1
        }
    }
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        CircularProgressIndicator(
            modifier = Modifier.size(20.dp),
            color = ChillColors.BrandBlue,
            strokeWidth = 2.5.dp,
        )
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
                stringResource(R.string.quick_capture_link_import_card_title),
                color = ChillColors.TextMain,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
            )
            Text(
                stringResource(R.string.quick_capture_link_import_card_body),
                color = ChillColors.TextSub,
                fontSize = 13.sp,
                lineHeight = 18.sp,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                repeat(3) { index ->
                    Box(
                        Modifier.size(5.dp).background(
                            ChillColors.BrandBlue.copy(alpha = if (index < dotCount) 0.9f else 0.25f),
                            CircleShape,
                        ),
                    )
                }
            }
        }
    }
}

private fun normalizedSearchTokens(query: String): List<String> = query
    .replace(Regex("[\"'`]+"), " ")
    .trim()
    .split(Regex("\\s+"))
    .filter(String::isNotBlank)
    .sortedByDescending(String::length)

private fun noteSearchPlainText(markdown: String): String = MarkdownImages.removingImages(markdown)
    .replace(Regex("(?m)^#{1,6}\\s+"), "")
    .replace("**", "")
    .replace("*", "")
    .replace("`", "")
    .replace(Regex("(?m)^- \\[ \\]\\s*"), "☐ ")
    .replace(Regex("(?m)^- \\[[xX]\\]\\s*"), "☑ ")
    .replace(Regex("\\[([^]]+)]\\([^)]+\\)")) { match -> match.groupValues[1] }
    .replace(Regex("(?m)^[\\-•]\\s+"), "")
    .trim()

private fun highlightedSearchPreview(markdown: String, query: String, radius: Int = 48): AnnotatedString {
    val plain = noteSearchPlainText(markdown)
    val tokens = normalizedSearchTokens(query)
    if (plain.isBlank() || tokens.isEmpty()) return AnnotatedString(plain)

    val folded = plain.lowercase(Locale.ROOT)
    val firstMatch = tokens.firstNotNullOfOrNull { token ->
        folded.indexOf(token.lowercase(Locale.ROOT)).takeIf { it >= 0 }?.let { it to token.length }
    }
    val excerpt = if (firstMatch == null) {
        plain
    } else {
        val start = (firstMatch.first - radius).coerceAtLeast(0)
        val end = (firstMatch.first + firstMatch.second + radius).coerceAtMost(plain.length)
        buildString {
            if (start > 0) append('…')
            append(plain.substring(start, end).trim())
            if (end < plain.length) append('…')
        }
    }
    return highlightedMatches(
        text = excerpt,
        query = query,
        baseColor = ChillColors.TextMain,
        highlightBackground = ChillColors.BrandBlue.copy(alpha = 0.18f),
        highlightWeight = FontWeight.SemiBold,
    )
}

private fun highlightedMatches(
    text: String,
    query: String,
    baseColor: Color,
    highlightBackground: Color,
    highlightWeight: FontWeight,
): AnnotatedString = buildAnnotatedString {
    append(text)
    addStyle(SpanStyle(color = baseColor), 0, text.length)
    val folded = text.lowercase(Locale.ROOT)
    normalizedSearchTokens(query).forEach { token ->
        val foldedToken = token.lowercase(Locale.ROOT)
        var searchFrom = 0
        while (searchFrom < folded.length) {
            val matchStart = folded.indexOf(foldedToken, startIndex = searchFrom)
            if (matchStart < 0) break
            val matchEnd = (matchStart + token.length).coerceAtMost(text.length)
            addStyle(
                SpanStyle(
                    color = baseColor,
                    background = highlightBackground,
                    fontWeight = highlightWeight,
                ),
                matchStart,
                matchEnd,
            )
            searchFrom = matchEnd.coerceAtLeast(matchStart + 1)
        }
    }
}

@Composable
private fun IOSTagPill(tag: TagEntity, searchQuery: String) {
    val normalized = remember(tag.colorHex) { TagColors.normalize(tag.colorHex) }
    val color = remember(normalized) { runCatching { Color(android.graphics.Color.parseColor(normalized)) }.getOrDefault(ChillColors.BrandBlue) }
    val label = remember(tag.name, searchQuery, color) {
        highlightedMatches(
            text = tag.name,
            query = searchQuery,
            baseColor = color,
            highlightBackground = Color.White.copy(alpha = 0.45f),
            highlightWeight = FontWeight.SemiBold,
        )
    }
    Text(
        text = label,
        color = color,
        fontSize = 13.sp,
        fontWeight = FontWeight.Medium,
        maxLines = 1,
        modifier = Modifier
            .background(color.copy(alpha = 0.12f), CircleShape)
            .padding(horizontal = 8.dp, vertical = 4.dp),
    )
}

@Composable
private fun IOSMenuItem(
    title: Int,
    icon: ImageVector,
    destructive: Boolean = false,
    onClick: () -> Unit,
) {
    DropdownMenuItem(
        text = { Text(stringResource(title), color = if (destructive) MaterialTheme.colorScheme.error else ChillColors.TextMain) },
        leadingIcon = { Icon(icon, contentDescription = null, tint = if (destructive) MaterialTheme.colorScheme.error else ChillColors.TextSub) },
        onClick = onClick,
    )
}

@Composable
private fun IOSQuickCaptureDock(
    isRecording: Boolean,
    isVoiceProcessing: Boolean,
    isLinkProcessing: Boolean,
    onStartRecording: () -> Unit,
    onCancelRecording: () -> Unit,
    onConfirmRecording: () -> Unit,
    onPasteLink: (((Boolean) -> Unit) -> Unit),
    onCreateText: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val dockShape = RoundedCornerShape(999.dp)
    var recordingSeconds by remember(isRecording) { mutableStateOf(0) }
    var waveformPhase by remember(isRecording) { mutableStateOf(0) }
    var missingLinkToken by remember { mutableStateOf(0) }
    var showMissingLink by remember { mutableStateOf(false) }

    LaunchedEffect(isRecording) {
        if (!isRecording) return@LaunchedEffect
        while (recordingSeconds < 600) {
            delay(1_000)
            recordingSeconds += 1
        }
        onConfirmRecording()
    }
    LaunchedEffect(isRecording) {
        if (!isRecording) return@LaunchedEffect
        while (true) {
            delay(1_000)
            waveformPhase = (waveformPhase + 1) % 5
        }
    }
    LaunchedEffect(missingLinkToken) {
        if (missingLinkToken == 0) return@LaunchedEffect
        showMissingLink = true
        delay(3_000)
        showMissingLink = false
    }

    Column(
        modifier.fillMaxWidth().padding(horizontal = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (!isRecording && showMissingLink) IOSMissingClipboardLinkHint()

        when {
            isRecording -> Box(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp)
                    .height(64.dp)
                    .shadow(
                        15.dp,
                        dockShape,
                        ambientColor = ChillColors.BrandBlue.copy(alpha = 0.20f),
                        spotColor = ChillColors.BrandBlue.copy(alpha = 0.28f),
                    ),
                contentAlignment = Alignment.Center,
            ) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .height(56.dp)
                        .background(Color.White.copy(alpha = 0.98f), dockShape)
                        .border(1.dp, ChillColors.BrandBlue.copy(alpha = 0.12f), dockShape)
                        .padding(horizontal = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(
                        onClick = onCancelRecording,
                        modifier = Modifier.size(36.dp).background(ChillColors.TextMain.copy(alpha = 0.07f), CircleShape),
                    ) {
                        Icon(
                            Icons.Outlined.Close,
                            contentDescription = stringResource(R.string.common_cancel),
                            tint = ChillColors.TextSub,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                    Column(
                        Modifier.weight(1f),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        Row(
                            Modifier.height(24.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            repeat(5) { index ->
                                val height by animateDpAsState(
                                    targetValue = (4 + ((index + waveformPhase) % 5) * 4).dp,
                                    animationSpec = spring(stiffness = 420f),
                                    label = "recordingWave$index",
                                )
                                Box(Modifier.width(4.dp).height(height).background(ChillColors.BrandBlue, CircleShape))
                            }
                        }
                        Text(
                            stringResource(
                                R.string.note_detail_recording_duration_progress,
                                formatRecordingDuration(recordingSeconds),
                                formatRecordingDuration(600),
                            ),
                            color = ChillColors.BrandBlue,
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                    IconButton(
                        onClick = onConfirmRecording,
                        modifier = Modifier.size(36.dp).background(ChillColors.BrandBlue, CircleShape),
                    ) {
                        Icon(
                            Icons.Outlined.ArrowUpward,
                            contentDescription = stringResource(R.string.voice_stop),
                            tint = Color.White,
                            modifier = Modifier.size(19.dp),
                        )
                    }
                }
            }

            else -> Box(
                Modifier
                    .shadow(14.dp, dockShape, ambientColor = Color.Black.copy(alpha = 0.08f), spotColor = Color.Black.copy(alpha = 0.08f))
                    .graphicsLayer { alpha = if (isLinkProcessing) 0.55f else 1f }
                    .background(Color.White.copy(alpha = 0.96f), dockShape)
                    .border(1.dp, Color.Black.copy(alpha = 0.04f), dockShape),
            ) {
                Row(
                    Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    IOSQuickCaptureButton(
                        icon = Icons.Outlined.Mic,
                        description = stringResource(R.string.voice_start),
                        onClick = onStartRecording,
                        enabled = !isVoiceProcessing && !isLinkProcessing,
                    )
                    Surface(
                        onClick = {
                            onPasteLink { accepted ->
                                if (!accepted) missingLinkToken += 1
                            }
                        },
                        enabled = !isVoiceProcessing && !isLinkProcessing,
                        shape = RoundedCornerShape(999.dp),
                        color = ChillColors.BorderSubtle,
                        modifier = Modifier.width(74.dp).height(50.dp),
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                Icons.Outlined.Link,
                                contentDescription = stringResource(R.string.quick_capture_paste_link),
                                tint = ChillColors.BrandBlue,
                                modifier = Modifier.size(25.dp),
                            )
                        }
                    }
                    IOSQuickCaptureButton(
                        icon = Icons.Outlined.Edit,
                        description = stringResource(R.string.quick_capture_text),
                        onClick = onCreateText,
                        enabled = !isVoiceProcessing && !isLinkProcessing,
                    )
                }
                if (isLinkProcessing) {
                    Box(
                        Modifier
                            .matchParentSize()
                            .background(Color.White.copy(alpha = 0.82f), dockShape),
                    )
                }
            }
        }
    }
}

@Composable
private fun IOSMissingClipboardLinkHint() {
    Row(
        Modifier
            .widthIn(max = 340.dp)
            .fillMaxWidth()
            .shadow(12.dp, CircleShape, ambientColor = Color.Black.copy(alpha = 0.08f))
            .background(Color.White.copy(alpha = 0.92f), CircleShape)
            .border(1.dp, Color.Black.copy(alpha = 0.04f), CircleShape)
            .padding(horizontal = 14.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(Modifier.size(28.dp).background(ChillColors.BrandBlue.copy(alpha = 0.12f), CircleShape), contentAlignment = Alignment.Center) {
            Icon(Icons.Outlined.Link, contentDescription = null, tint = ChillColors.BrandBlue, modifier = Modifier.size(16.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(
                stringResource(R.string.quick_capture_missing_link_title),
                color = ChillColors.TextMain,
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
            )
            Text(
                stringResource(R.string.quick_capture_missing_link_subtitle),
                color = ChillColors.TextSub,
                fontSize = 12.sp,
                lineHeight = 17.sp,
            )
        }
    }
}

private fun formatRecordingDuration(totalSeconds: Int): String =
    "%02d:%02d".format(Locale.ROOT, totalSeconds / 60, totalSeconds % 60)

@Composable
private fun IOSQuickCaptureButton(
    icon: ImageVector,
    description: String,
    onClick: () -> Unit,
    enabled: Boolean,
) {
    IconButton(onClick = onClick, enabled = enabled, modifier = Modifier.size(50.dp)) {
        Icon(icon, contentDescription = description, tint = ChillColors.TextMain, modifier = Modifier.size(24.dp))
    }
}

@Composable
private fun IOSHomeEmptyState(section: String, hasActiveSearch: Boolean, modifier: Modifier = Modifier) {
    val (title, message) = if (hasActiveSearch) {
        R.string.home_no_results_title to R.string.home_no_results_message
    } else when (section) {
        "drafts" -> R.string.home_empty_drafts_title to R.string.home_empty_drafts_message
        "published" -> R.string.home_empty_published_title to R.string.home_empty_published_message
        "trash" -> R.string.home_empty_trash_title to R.string.home_empty_trash_message
        else -> R.string.home_empty_inbox_title to R.string.home_empty_inbox_message
    }
    Column(
        modifier.padding(horizontal = 36.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        // Leave 40% of spare space above the group for visual balance with the tall header.
        verticalArrangement = Arrangement.spacedBy(0.dp, androidx.compose.ui.BiasAlignment.Vertical(-0.2f)),
    ) {
        Box(
            Modifier
                .size(112.dp)
                .background(ChillColors.BrandBlue.copy(alpha = 0.10f), CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                when (section) {
                    "trash" -> Icons.Outlined.Delete
                    "published" -> Icons.Outlined.CheckCircle
                    "drafts" -> Icons.Outlined.Edit
                    else -> Icons.Outlined.Lightbulb
                },
                contentDescription = null,
                tint = ChillColors.BrandBlue,
                modifier = Modifier.size(44.dp),
            )
        }
        Text(
            stringResource(title),
            color = ChillColors.TextMain,
            fontSize = 22.sp,
            fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(top = 22.dp),
        )
        Text(
            stringResource(message),
            color = ChillColors.TextSub,
            fontSize = 15.sp,
            lineHeight = 21.sp,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(top = 8.dp),
        )
    }
}

private fun tagsForNote(
    noteId: String,
    tags: List<TagEntity>,
    noteTags: List<NoteTagCrossRef>,
): List<TagEntity> {
    val ids = noteTags.asSequence().filter { it.noteId == noteId }.map { it.tagId }.toSet()
    return tags.filter { it.id in ids }
}

private fun relativeDate(rawValue: String, locale: Locale): String {
    val instant = runCatching { Instant.parse(rawValue) }.getOrNull() ?: return rawValue
    val date = instant.atZone(ZoneId.systemDefault()).toLocalDate()
    val today = LocalDate.now()
    val days = java.time.temporal.ChronoUnit.DAYS.between(date, today)
    return when (days) {
        0L -> java.time.format.DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale).format(instant.atZone(ZoneId.systemDefault()))
        1L -> java.text.DateFormatSymbols(locale).shortWeekdays[date.dayOfWeek.value % 7 + 1]
        in 2L..6L -> date.dayOfWeek.getDisplayName(java.time.format.TextStyle.SHORT, locale)
        else -> DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale).format(date)
    }
}

private fun String.moveResource(): Int = when (this) {
    "drafts" -> R.string.note_move_to_drafts
    "published" -> R.string.note_move_to_published
    else -> R.string.note_move_to_inbox
}
