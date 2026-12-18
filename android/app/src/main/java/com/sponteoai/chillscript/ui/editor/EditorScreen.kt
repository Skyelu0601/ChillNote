package com.sponteoai.chillscript.ui.editor

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.ArrowForwardIos
import androidx.compose.material.icons.automirrored.outlined.Redo
import androidx.compose.material.icons.automirrored.outlined.Undo
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.AddLink
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.CheckBox
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.GraphicEq
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material.icons.outlined.KeyboardHide
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Restore
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.Tag
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarData
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sponteoai.chillscript.R
import com.sponteoai.chillscript.VoiceNoteProcessingStage
import com.sponteoai.chillscript.VoiceNoteState
import com.sponteoai.chillscript.ai.AgentRecipe
import com.sponteoai.chillscript.ai.BuiltInRecipes
import com.sponteoai.chillscript.data.local.NoteEntity
import com.sponteoai.chillscript.data.local.TagEntity
import com.sponteoai.chillscript.domain.TagColors
import com.sponteoai.chillscript.domain.TrashPolicy
import com.sponteoai.chillscript.following.FollowingController
import kotlinx.coroutines.launch
import com.sponteoai.chillscript.domain.sourceMetadata
import com.sponteoai.chillscript.teleprompter.teleprompterScriptFromNote
import com.sponteoai.chillscript.ui.skills.recipeName
import com.sponteoai.chillscript.ui.skills.CreatorSkillIcon
import com.sponteoai.chillscript.ui.markdown.EditableRichMarkdown
import com.sponteoai.chillscript.ui.markdown.markdownAnnotatedString
import com.sponteoai.chillscript.ui.source.NoteSourceCard
import com.sponteoai.chillscript.ui.theme.ChillColors
import com.sponteoai.chillscript.ui.home.HomeFirstActionGuideState
import com.sponteoai.chillscript.ui.home.HomeFirstActionStage

enum class IOSNoteWorkspace { NOTE, CREATE, RECORD }

/** Mirrors the current iOS NoteDetailView rather than embedding an editor in Home. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun EditorScreen(
    note: NoteEntity?,
    text: TextFieldValue,
    selectedTags: List<TagEntity>,
    recipes: List<AgentRecipe>,
    canUseAISkills: Boolean,
    canAttachNoteToChillo: Boolean,
    canEdit: Boolean,
    canUndo: Boolean,
    canRedo: Boolean,
    onTextChange: (TextFieldValue) -> Unit,
    onBack: () -> Unit,
    onRestore: () -> Unit,
    onAddTopic: () -> Unit,
    onExport: () -> Unit,
    onDelete: () -> Unit,
    onOpenSource: (String) -> Unit,
    isProMember: Boolean,
    onResolveImportCredits: () -> Unit,
    onRemoveTag: (TagEntity) -> Unit,
    onSelectRecipe: (AgentRecipe) -> Unit,
    onManageSkills: () -> Unit,
    workspace: IOSNoteWorkspace,
    onWorkspaceChange: (IOSNoteWorkspace) -> Unit,
    onTalkToChillo: () -> Unit,
    onStartRecording: () -> Unit,
    onBold: () -> Unit,
    onChecklist: () -> Unit,
    onUndo: () -> Unit,
    onRedo: () -> Unit,
    voiceNoteState: VoiceNoteState? = null,
    onShowOriginalVoiceResult: () -> Unit = {},
    onDismissVoiceFailure: () -> Unit = {},
    snackbarHostState: SnackbarHostState? = null,
    showAIActions: Boolean = false,
    isAIRetrying: Boolean = false,
    onAIRetry: () -> Unit = {},
    onAIUndo: () -> Unit = {},
    onAIDismiss: () -> Unit = {},
    firstActionGuideState: HomeFirstActionGuideState = HomeFirstActionGuideState(),
    onReviewTranscript: () -> Unit = {},
    onOpenCreateTab: () -> Unit = {},
    onOpenAISkill: () -> Unit = {},
    onOpenRecordTab: () -> Unit = {},
    onOpenTeleprompter: () -> Unit = {},
    onDismissFirstActionGuide: () -> Unit = {},
    followingController: FollowingController? = null,
    signedInUserId: String? = null,
    onOpenUpgradeForFollow: () -> Unit = {},
    initialSearchQuery: String = "",
    modifier: Modifier = Modifier,
) {
    var menuOpen by remember { mutableStateOf(false) }
    var showDeleteConfirmation by remember { mutableStateOf(false) }
    var activeSearchQuery by remember(note?.id, initialSearchQuery) { mutableStateOf(initialSearchQuery.trim()) }
    var activeSearchMatchIndex by remember(note?.id, initialSearchQuery) { mutableIntStateOf(0) }
    val searchMatchOffsets = remember(text.text, activeSearchQuery) {
        if (activeSearchQuery.isBlank()) {
            emptyList()
        } else {
            val haystack = text.text.lowercase()
            val needle = activeSearchQuery.lowercase()
            buildList {
                var idx = haystack.indexOf(needle)
                while (idx >= 0) {
                    add(idx)
                    idx = haystack.indexOf(needle, idx + needle.length.coerceAtLeast(1))
                }
            }
        }
    }
    LaunchedEffect(note?.id, activeSearchQuery, searchMatchOffsets.size) {
        if (activeSearchQuery.isNotBlank() && searchMatchOffsets.isNotEmpty()) {
            val safeIndex = activeSearchMatchIndex.coerceIn(0, searchMatchOffsets.lastIndex)
            activeSearchMatchIndex = safeIndex
            val start = searchMatchOffsets[safeIndex]
            val end = (start + activeSearchQuery.length).coerceAtMost(text.text.length)
            onTextChange(text.copy(selection = TextRange(start, end)))
        }
    }
    val focusRequester = remember { FocusRequester() }
    val focusManager = LocalFocusManager.current
    val density = LocalDensity.current
    val imeVisible = WindowInsets.ime.getBottom(density) > 0
    val isDeleted = note?.deletedAt != null
    val guideApplies = note != null && note.id == firstActionGuideState.targetNoteId
    val guideStage = if (guideApplies) firstActionGuideState.stage else HomeFirstActionStage.Inactive
    var createTabBounds by remember { mutableStateOf<Rect?>(null) }
    var firstSkillBounds by remember { mutableStateOf<Rect?>(null) }
    var recordTabBounds by remember { mutableStateOf<Rect?>(null) }
    var teleprompterBounds by remember { mutableStateOf<Rect?>(null) }
    val workspaceRecipes = if (
        guideStage == HomeFirstActionStage.TapAISkills && recipes.isEmpty()
    ) {
        BuiltInRecipes.all.filter { it.id == "hook_generator" }
    } else {
        recipes
    }

    LaunchedEffect(guideStage) {
        // Keep the conversation visible after applying; let the user choose Record.
        if (guideStage == HomeFirstActionStage.TapRecordTab) return@LaunchedEffect
        val guidedWorkspace = when (guideStage) {
            HomeFirstActionStage.ReviewTranscript,
            HomeFirstActionStage.TapCreateTab -> IOSNoteWorkspace.NOTE
            HomeFirstActionStage.TapAISkills,
            HomeFirstActionStage.WaitingForAISkillsDismissal,
            HomeFirstActionStage.ReviewAIReply -> IOSNoteWorkspace.CREATE
            HomeFirstActionStage.TapTeleprompter -> IOSNoteWorkspace.RECORD
            else -> workspace
        }
        if (guidedWorkspace != IOSNoteWorkspace.NOTE) focusManager.clearFocus()
        onWorkspaceChange(guidedWorkspace)
    }

    Box(modifier.fillMaxSize().background(ChillColors.BackgroundSecondary)) {
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            Row(
                Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 20.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                IconButton(onClick = onBack, modifier = Modifier.size(44.dp)) {
                    Icon(
                        Icons.AutoMirrored.Outlined.ArrowBack,
                        contentDescription = stringResource(R.string.note_header_accessibility_back),
                        tint = ChillColors.TextMain,
                        modifier = Modifier.size(20.dp),
                    )
                }
                Spacer(Modifier.weight(1f))
                if (isDeleted) {
                    Surface(
                        onClick = onRestore,
                        shape = CircleShape,
                        color = ChillColors.BrandBlue.copy(alpha = 0.10f),
                        modifier = Modifier.height(44.dp),
                    ) {
                        Row(
                            Modifier.padding(horizontal = 12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(7.dp),
                        ) {
                            Icon(Icons.Outlined.Restore, contentDescription = null, tint = ChillColors.BrandBlue, modifier = Modifier.size(18.dp))
                            Text(stringResource(R.string.note_header_restore_action), color = ChillColors.BrandBlue, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                } else {
                    Box {
                        IconButton(onClick = { menuOpen = true }, modifier = Modifier.size(44.dp)) {
                            Icon(
                                Icons.Outlined.MoreHoriz,
                                contentDescription = stringResource(R.string.note_header_accessibility_more_actions),
                                tint = ChillColors.TextMain,
                            )
                        }
                        DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                            IOSNoteMenuItem(R.string.note_header_add_topic, Icons.Outlined.Tag) {
                                menuOpen = false
                                onAddTopic()
                            }
                            if (note != null) {
                                IOSNoteMenuItem(R.string.note_header_export_markdown, Icons.Outlined.Share) {
                                    menuOpen = false
                                    onExport()
                                }
                            }
                            IOSNoteMenuItem(R.string.note_header_delete_note, Icons.Outlined.Delete, destructive = true) {
                                menuOpen = false
                                showDeleteConfirmation = true
                            }
                        }
                    }
                }
            }

            if (isDeleted) { IOSTrashCountdown(note?.deletedAt) }
            IOSWorkspacePicker(
                selected = workspace,
                createEnabled = canUseAISkills && !isDeleted,
                guideStage = guideStage,
                onCreateBounds = { createTabBounds = it },
                onRecordBounds = { recordTabBounds = it },
                onSelect = { page ->
                    if (page != IOSNoteWorkspace.NOTE) focusManager.clearFocus()
                    onWorkspaceChange(page)
                    when {
                        (guideStage == HomeFirstActionStage.TapCreateTab || guideStage == HomeFirstActionStage.ReviewTranscript) &&
                            page == IOSNoteWorkspace.CREATE -> onOpenCreateTab()
                        guideStage == HomeFirstActionStage.TapRecordTab && page == IOSNoteWorkspace.RECORD -> onOpenRecordTab()
                    }
                },
            )
            if (workspace == IOSNoteWorkspace.NOTE && activeSearchQuery.isNotBlank()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(ChillColors.BrandBlue.copy(alpha = 0.08f))
                        .padding(horizontal = 16.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(Icons.Outlined.Search, contentDescription = null, tint = ChillColors.BrandBlueText, modifier = Modifier.size(16.dp))
                    Text(
                        text = if (searchMatchOffsets.isEmpty()) {
                            "\"$activeSearchQuery\" (0)"
                        } else {
                            "\"$activeSearchQuery\" (${activeSearchMatchIndex + 1}/${searchMatchOffsets.size})"
                        },
                        color = ChillColors.TextMain,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    if (searchMatchOffsets.size > 1) {
                        IconButton(
                            onClick = {
                                val next = if (activeSearchMatchIndex <= 0) searchMatchOffsets.lastIndex else activeSearchMatchIndex - 1
                                activeSearchMatchIndex = next
                                val start = searchMatchOffsets[next]
                                val end = (start + activeSearchQuery.length).coerceAtMost(text.text.length)
                                onTextChange(text.copy(selection = TextRange(start, end)))
                            },
                            modifier = Modifier.size(32.dp),
                        ) {
                            Icon(Icons.Outlined.KeyboardArrowUp, contentDescription = null, tint = ChillColors.TextMain, modifier = Modifier.size(18.dp))
                        }
                        IconButton(
                            onClick = {
                                val next = (activeSearchMatchIndex + 1) % searchMatchOffsets.size
                                activeSearchMatchIndex = next
                                val start = searchMatchOffsets[next]
                                val end = (start + activeSearchQuery.length).coerceAtMost(text.text.length)
                                onTextChange(text.copy(selection = TextRange(start, end)))
                            },
                            modifier = Modifier.size(32.dp),
                        ) {
                            Icon(Icons.Outlined.KeyboardArrowDown, contentDescription = null, tint = ChillColors.TextMain, modifier = Modifier.size(18.dp))
                        }
                    }
                    IconButton(
                        onClick = { activeSearchQuery = "" },
                        modifier = Modifier.size(32.dp),
                    ) {
                        Icon(Icons.Outlined.Close, contentDescription = stringResource(R.string.common_close), tint = ChillColors.TextSub, modifier = Modifier.size(16.dp))
                    }
                }
            }
            BoxWithConstraints(Modifier.fillMaxWidth().weight(1f)) {
                val minimumContentHeight = maxHeight.coerceAtLeast(120.dp)
                LazyColumn(
                    Modifier.fillMaxSize().navigationBarsPadding().imePadding(),
                ) {
                    if (workspace == IOSNoteWorkspace.NOTE) {
                        item(key = "note-context") {
                            IOSNoteContext(
                                note = note,
                                tags = selectedTags,
                                isDeleted = isDeleted,
                                onOpenSource = onOpenSource,
                                isProMember = isProMember,
                                onResolveImportCredits = onResolveImportCredits,
                                onRemoveTag = onRemoveTag,
                                followingController = followingController,
                                signedInUserId = signedInUserId,
                                onOpenUpgradeForFollow = onOpenUpgradeForFollow,
                            )
                        }
                    }
                    item(key = workspace.name) {
                        when (workspace) {
                            IOSNoteWorkspace.NOTE -> IOSNoteEditor(
                                value = text,
                                enabled = canEdit && !isDeleted,
                                onValueChange = onTextChange,
                                onOpenLink = onOpenSource,
                                focusRequester = focusRequester,
                                cursorBottomPadding = if (imeVisible) 48.dp else 0.dp,
                                modifier = Modifier.heightIn(min = minimumContentHeight),
                            )
                            IOSNoteWorkspace.CREATE -> IOSCreateWorkspace(
                                recipes = workspaceRecipes,
                                enabled = canUseAISkills && !isDeleted,
                                canTalkToChillo = canUseAISkills && !isDeleted && canAttachNoteToChillo,
                                onTalkToChillo = onTalkToChillo,
                                onSelect = { recipe ->
                                    if (guideStage == HomeFirstActionStage.TapAISkills) onOpenAISkill()
                                    onSelectRecipe(recipe)
                                },
                                onManageSkills = onManageSkills,
                                minimumHeight = minimumContentHeight,
                                onFirstSkillBounds = { firstSkillBounds = it },
                            )
                            IOSNoteWorkspace.RECORD -> IOSRecordWorkspace(
                                script = text.text,
                                enabled = canEdit && !isDeleted,
                                onStartRecording = onStartRecording,
                                minimumHeight = minimumContentHeight,
                                onStartBounds = { teleprompterBounds = it },
                                onFirstActionStart = onOpenTeleprompter,
                                guideStage = guideStage,
                            )
                        }
                    }
                    if (workspace == IOSNoteWorkspace.NOTE && imeVisible) {
                        item(key = "keyboard-toolbar-spacer") {
                            Spacer(Modifier.height(48.dp))
                        }
                    }
                }
            }

        }

        if (workspace == IOSNoteWorkspace.NOTE && imeVisible) {
            IOSKeyboardToolbar(
                canUndo = canUndo,
                canRedo = canRedo,
                onBold = onBold,
                onChecklist = onChecklist,
                onUndo = onUndo,
                onRedo = onRedo,
                onHideKeyboard = { focusManager.clearFocus() },
                modifier = Modifier.align(Alignment.BottomCenter).imePadding(),
            )
        }

        when (val state = voiceNoteState) {
            is VoiceNoteState.Processing -> IOSVoiceProcessingWorkflow(
                stage = state.stage,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(horizontal = 20.dp, vertical = 20.dp)
                    .imePadding(),
            )
            is VoiceNoteState.Completed -> IOSVoiceRefinedOverlay(
                onShowOriginal = onShowOriginalVoiceResult,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 40.dp)
                    .imePadding(),
            )
            else -> Unit
        }

        val spotlight = when (guideStage) {
            HomeFirstActionStage.ReviewTranscript,
            HomeFirstActionStage.TapCreateTab -> Triple(createTabBounds, R.string.onboarding_first_action_create_tab, 3)
            HomeFirstActionStage.TapAISkills -> Triple(firstSkillBounds, R.string.onboarding_first_action_ai_skills, 3)
            HomeFirstActionStage.TapRecordTab -> Triple(recordTabBounds, R.string.onboarding_first_action_record_tab, 4)
            HomeFirstActionStage.TapTeleprompter -> Triple(teleprompterBounds, R.string.onboarding_first_action_teleprompter, 4)
            else -> null
        }
        spotlight?.let { (bounds, messageResource, step) ->
            bounds?.let {
                IOSFirstActionEditorSpotlight(
                    targetBounds = it,
                    message = stringResource(messageResource),
                    step = step,
                    onDismiss = onDismissFirstActionGuide,
                )
            }
        }

        snackbarHostState?.let { hostState ->
            EditorSnackbarHost(
                hostState = hostState,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 40.dp)
                    .imePadding(),
            )
        }

        if (showAIActions) {
            IOSAIAppliedActionBar(
                retrying = isAIRetrying,
                onRetry = onAIRetry,
                onUndo = onAIUndo,
                onDismiss = onAIDismiss,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 20.dp)
                    .imePadding(),
            )
        }
    }

    if (showDeleteConfirmation) {
        AlertDialog(
            onDismissRequest = { showDeleteConfirmation = false },
            title = { Text(stringResource(R.string.note_detail_delete_confirmation_title)) },
            text = { Text(stringResource(R.string.note_detail_delete_confirmation_message)) },
            confirmButton = {
                TextButton(onClick = {
                    showDeleteConfirmation = false
                    onDelete()
                }) {
                    Text(
                        stringResource(R.string.common_delete),
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            },
            dismissButton = {
                TextButton(onClick = { showDeleteConfirmation = false }) {
                    Text(stringResource(R.string.common_cancel))
                }
            },
        )
    }

    val voiceFailure = voiceNoteState as? VoiceNoteState.Failed
    if (voiceFailure != null) {
        AlertDialog(
            onDismissRequest = onDismissVoiceFailure,
            title = { Text(stringResource(R.string.transcription_failure_title)) },
            text = { Text(voiceFailure.message) },
            confirmButton = {
                TextButton(onClick = onDismissVoiceFailure) {
                    Text(stringResource(R.string.common_ok))
                }
            },
        )
    }
}

@Composable
private fun IOSVoiceProcessingWorkflow(
    stage: VoiceNoteProcessingStage,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier
            .fillMaxWidth()
            .shadow(
                20.dp,
                RoundedCornerShape(24.dp),
                ambientColor = Color.Black.copy(alpha = 0.10f),
                spotColor = Color.Black.copy(alpha = 0.10f),
            )
            .background(ChillColors.BackgroundSecondary, RoundedCornerShape(24.dp))
            .border(1.dp, Color.White.copy(alpha = 0.20f), RoundedCornerShape(24.dp)),
    ) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            IOSVoiceProcessingRow(
                title = stringResource(R.string.voice_processing_stage_transcribing_title),
                subtitle = stringResource(R.string.voice_processing_stage_transcribing_subtitle),
                icon = Icons.Outlined.GraphicEq,
                active = stage == VoiceNoteProcessingStage.Transcribing,
                completed = stage == VoiceNoteProcessingStage.Refining,
            )
            IOSVoiceProcessingRow(
                title = stringResource(R.string.voice_processing_stage_refining_title),
                subtitle = stringResource(R.string.voice_processing_stage_refining_subtitle),
                icon = Icons.Outlined.AutoAwesome,
                active = stage == VoiceNoteProcessingStage.Refining,
                completed = false,
            )
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(ChillColors.BorderSubtle))
        Row(
            Modifier.fillMaxWidth().background(ChillColors.TextMain.copy(alpha = 0.02f)).padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(
                Icons.Outlined.AutoAwesome,
                contentDescription = null,
                tint = ChillColors.TextSub,
                modifier = Modifier.size(14.dp),
            )
            Text(
                stringResource(R.string.voice_processing_persistent_hint),
                color = ChillColors.TextSub,
                fontSize = 12.sp,
                lineHeight = 16.sp,
            )
        }
    }
}

@Composable
private fun IOSVoiceProcessingRow(
    title: String,
    subtitle: String,
    icon: ImageVector,
    active: Boolean,
    completed: Boolean,
) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 58.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            Modifier.size(24.dp).background(
                when {
                    completed -> Color(0xFF2E9B59)
                    active -> ChillColors.BrandBlue
                    else -> ChillColors.TextSub.copy(alpha = 0.10f)
                },
                CircleShape,
            ),
            contentAlignment = Alignment.Center,
        ) {
            if (active) {
                CircularProgressIndicator(
                    modifier = Modifier.size(24.dp),
                    color = Color.White,
                    strokeWidth = 2.dp,
                )
            } else {
                Icon(
                    if (completed) Icons.Outlined.Check else icon,
                    contentDescription = null,
                    tint = if (completed) Color.White else ChillColors.TextSub.copy(alpha = 0.45f),
                    modifier = Modifier.size(12.dp),
                )
            }
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(
                title,
                color = if (active || completed) ChillColors.TextMain else ChillColors.TextSub.copy(alpha = 0.65f),
                fontSize = 15.sp,
                fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium,
            )
            Text(
                subtitle,
                color = ChillColors.TextSub,
                fontSize = 12.sp,
                lineHeight = 16.sp,
            )
        }
    }
}

@Composable
private fun IOSVoiceRefinedOverlay(
    onShowOriginal: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier
            .shadow(
                10.dp,
                CircleShape,
                ambientColor = Color.Black.copy(alpha = 0.10f),
                spotColor = Color.Black.copy(alpha = 0.10f),
            )
            .background(Color.White.copy(alpha = 0.96f), CircleShape)
            .border(1.5.dp, ChillColors.BrandBlue.copy(alpha = 0.34f), CircleShape)
            .padding(horizontal = 20.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(
            Icons.Outlined.AutoAwesome,
            contentDescription = null,
            tint = ChillColors.BrandBlue,
            modifier = Modifier.size(14.dp),
        )
        Text(
            stringResource(R.string.voice_refined),
            color = ChillColors.TextMain,
            fontSize = 14.sp,
            fontWeight = FontWeight.SemiBold,
        )
        Box(Modifier.width(1.dp).height(16.dp).background(ChillColors.TextMain.copy(alpha = 0.10f)))
        Text(
            stringResource(R.string.voice_show_original),
            color = ChillColors.BrandBlueText,
            fontSize = 14.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.clickable(onClick = onShowOriginal),
        )
    }
}

@Composable
private fun EditorSnackbarHost(
    hostState: SnackbarHostState,
    modifier: Modifier = Modifier,
) {
    SnackbarHost(
        hostState = hostState,
        modifier = modifier,
    ) { data ->
        if (data.visuals.actionLabel != null) {
            IOSRefinedSnackbar(data)
        } else {
            Snackbar(
                snackbarData = data,
                shape = RoundedCornerShape(14.dp),
                containerColor = ChillColors.TextMain,
                contentColor = Color.White,
            )
        }
    }
}

@Composable
private fun IOSRefinedSnackbar(data: SnackbarData) {
    val shape = CircleShape
    Row(
        Modifier
            .shadow(
                elevation = 10.dp,
                shape = shape,
                ambientColor = Color.Black.copy(alpha = 0.10f),
                spotColor = Color.Black.copy(alpha = 0.10f),
            )
            .background(Color.White.copy(alpha = 0.97f), shape)
            .border(
                width = 1.5.dp,
                brush = Brush.horizontalGradient(
                    listOf(
                        ChillColors.BrandBlue.copy(alpha = 0.40f),
                        Color(0xFFAF52DE).copy(alpha = 0.40f),
                    ),
                ),
                shape = shape,
            )
            .padding(horizontal = 20.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(
            Icons.Outlined.AutoAwesome,
            contentDescription = null,
            tint = ChillColors.BrandBlue,
            modifier = Modifier.size(15.dp),
        )
        Text(
            data.visuals.message,
            color = ChillColors.TextMain,
            fontSize = 15.sp,
            fontWeight = FontWeight.SemiBold,
        )
        Box(
            Modifier
                .padding(horizontal = 4.dp)
                .width(1.dp)
                .height(16.dp)
                .background(ChillColors.TextMain.copy(alpha = 0.10f)),
        )
        Text(
            data.visuals.actionLabel.orEmpty(),
            color = ChillColors.BrandBlueText,
            fontSize = 15.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.clickable { data.performAction() },
        )
    }
}

@Composable
private fun IOSAIAppliedActionBar(
    retrying: Boolean,
    onRetry: () -> Unit,
    onUndo: () -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val shape = RoundedCornerShape(16.dp)
    Row(
        modifier
            .height(60.dp)
            .widthIn(max = 360.dp)
            .shadow(
                elevation = 12.dp,
                shape = shape,
                ambientColor = Color.Black.copy(alpha = 0.10f),
                spotColor = Color.Black.copy(alpha = 0.10f),
            )
            .clip(shape)
            .background(
                Brush.horizontalGradient(
                    listOf(
                        ChillColors.BrandTealSoft.copy(alpha = 0.45f),
                        ChillColors.BrandTeal.copy(alpha = 0.08f),
                        Color.White,
                    ),
                ),
            )
            .padding(horizontal = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        IOSAIAction(
            icon = Icons.Outlined.Refresh,
            label = stringResource(R.string.common_retry),
            enabled = !retrying,
            showProgress = retrying,
            onClick = onRetry,
        )
        IOSAIActionDivider()
        IOSAIAction(
            icon = Icons.AutoMirrored.Outlined.Undo,
            label = stringResource(R.string.common_undo),
            enabled = !retrying,
            onClick = onUndo,
        )
        IOSAIActionDivider()
        IconButton(
            onClick = onDismiss,
            enabled = !retrying,
            modifier = Modifier.size(width = 44.dp, height = 50.dp),
        ) {
            Icon(
                imageVector = Icons.Outlined.Close,
                contentDescription = stringResource(R.string.common_close),
                tint = ChillColors.TextSub,
                modifier = Modifier.size(18.dp),
            )
        }
    }
}

@Composable
private fun IOSAIAction(
    icon: ImageVector,
    label: String,
    enabled: Boolean,
    showProgress: Boolean = false,
    onClick: () -> Unit,
) {
    Column(
        Modifier
            .width(60.dp)
            .height(50.dp)
            .clickable(enabled = enabled, onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        if (showProgress) {
            CircularProgressIndicator(
                modifier = Modifier.size(18.dp),
                color = ChillColors.BrandTealText,
                strokeWidth = 2.dp,
            )
        } else {
            Icon(
                icon,
                contentDescription = null,
                tint = ChillColors.BrandTealText.copy(alpha = if (enabled) 1f else 0.35f),
                modifier = Modifier.size(18.dp),
            )
        }
        Text(
            label,
            color = ChillColors.BrandTealText.copy(alpha = if (enabled) 1f else 0.35f),
            fontSize = 10.sp,
            lineHeight = 12.sp,
        )
    }
}

@Composable
private fun IOSAIActionDivider() {
    Box(
        Modifier
            .width(1.dp)
            .height(30.dp)
            .background(ChillColors.TextSub.copy(alpha = 0.20f)),
    )
}

@Composable
private fun IOSTrashCountdown(deletedAt: String?) {
    val days = deletedAt?.let(TrashPolicy::daysRemaining) ?: return
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 8.dp)
            .background(Color.Red.copy(alpha = 0.08f), RoundedCornerShape(12.dp))
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(Icons.Outlined.Delete, contentDescription = null, tint = Color.Red.copy(alpha = 0.8f), modifier = Modifier.size(16.dp))
        Text(
            if (days == 0L) stringResource(R.string.note_detail_trash_deleted_today)
            else pluralStringResource(
                R.plurals.note_detail_trash_deleted_in_days,
                days.coerceIn(Int.MIN_VALUE.toLong(), Int.MAX_VALUE.toLong()).toInt(),
                days,
            ),
            color = ChillColors.TextSub,
            fontSize = 13.sp,
            fontWeight = FontWeight.Medium,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun IOSNoteContext(
    note: NoteEntity?,
    tags: List<TagEntity>,
    isDeleted: Boolean,
    onOpenSource: (String) -> Unit,
    isProMember: Boolean,
    onResolveImportCredits: () -> Unit,
    onRemoveTag: (TagEntity) -> Unit,
    followingController: FollowingController? = null,
    signedInUserId: String? = null,
    onOpenUpgradeForFollow: () -> Unit = {},
) {
    if (note == null || (note.sourceUrl == null && tags.isEmpty() && note.importStatus == null)) return
    val scope = rememberCoroutineScope()
    val followState = followingController?.state?.collectAsState()?.value
    var isFollowBusy by remember(note.id) { mutableStateOf(false) }
    var resolvedChannelId by remember(note.id, note.sourceUrl) { mutableStateOf<String?>(null) }

    Column(
        Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        note.sourceMetadata()?.let { source ->
            val supportsChannelFollow = !isDeleted && followingController != null &&
                source.platformId.lowercase() in setOf("podcast", "apple_podcasts", "youtube")
            LaunchedEffect(source.url, signedInUserId, isProMember, supportsChannelFollow) {
                resolvedChannelId = null
                if (!supportsChannelFollow || signedInUserId.isNullOrBlank() || !isProMember || followingController == null) {
                    return@LaunchedEffect
                }
                followingController.load(signedInUserId)
                val existingId = followingController.resolveExistingChannelId(source.url)
                if (resolvedChannelId == null) {
                    resolvedChannelId = existingId
                }
            }
            val isCurrentlyFollowing = remember(resolvedChannelId, followState, source.url) {
                if (resolvedChannelId != null) {
                    followState?.channels?.firstOrNull { it.id == resolvedChannelId }?.enabled == true
                } else {
                    followState?.isFollowingSourceUrl(source.url) == true
                }
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .alpha(if (isDeleted) 0.5f else 1f),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Box(Modifier.weight(1f)) {
                    NoteSourceCard(source = source, onOpen = { if (!isDeleted) onOpenSource(source.url) })
                }
                if (supportsChannelFollow && followingController != null) {
                    Surface(
                        onClick = {
                            if (!isProMember) {
                                onOpenUpgradeForFollow()
                                return@Surface
                            }
                            if (isFollowBusy) return@Surface
                            isFollowBusy = true
                            scope.launch {
                                try {
                                    if (isCurrentlyFollowing) {
                                        val existing = resolvedChannelId?.let { id ->
                                            followingController.state.value.channels.firstOrNull { it.id == id }
                                        } ?: followingController.state.value.channelMatchingSourceUrl(source.url)
                                        if (existing != null && existing.enabled) {
                                            followingController.toggleEnabled(existing)
                                        }
                                    } else {
                                        val created = followingController.followUrl(source.url, importLatest = false)
                                        if (created != null) {
                                            resolvedChannelId = created.channel.id
                                            followingController.cacheResolvedChannelId(source.url, created.channel.id)
                                        } else if (followingController.state.value.shouldPromptUpgrade) {
                                            followingController.consumeUpgradePrompt()
                                            onOpenUpgradeForFollow()
                                        }
                                    }
                                } finally {
                                    isFollowBusy = false
                                }
                            }
                        },
                        enabled = !isFollowBusy,
                        shape = CircleShape,
                        color = if (isCurrentlyFollowing) ChillColors.BackgroundPrimary else ChillColors.BrandBlue.copy(alpha = 0.10f),
                        border = androidx.compose.foundation.BorderStroke(
                            1.dp,
                            if (isCurrentlyFollowing) ChillColors.BorderSubtle else ChillColors.BrandBlue.copy(alpha = 0.24f),
                        ),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            if (isFollowBusy) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(12.dp),
                                    strokeWidth = 1.5.dp,
                                    color = ChillColors.BrandBlue,
                                )
                            } else {
                                Icon(
                                    imageVector = if (isCurrentlyFollowing) Icons.Outlined.Check else Icons.Outlined.Add,
                                    contentDescription = null,
                                    tint = if (isCurrentlyFollowing) ChillColors.TextSub else ChillColors.BrandBlueText,
                                    modifier = Modifier.size(13.dp),
                                )
                            }
                            Text(
                                text = stringResource(
                                    if (isCurrentlyFollowing) R.string.following_action_following
                                    else R.string.following_action_follow,
                                ),
                                color = if (isCurrentlyFollowing) ChillColors.TextSub else ChillColors.BrandBlueText,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                            )
                        }
                    }
                }
            }
        }
        when (note.importStatus) {
            "queued", "processing" -> IOSImportBanner(R.string.link_import_processing, Icons.Outlined.AddLink)
            "failed" -> {
                val insufficientCredits = note.importErrorCode == "insufficient_credits"
                IOSImportBanner(
                    if (insufficientCredits) R.string.link_import_insufficient_credits
                    else R.string.link_import_failed,
                    Icons.Outlined.Warning,
                    actionLabel = if (insufficientCredits) {
                        stringResource(
                            if (isProMember) R.string.common_retry
                            else R.string.sidebar_membership_upgrade,
                        )
                    } else null,
                    onAction = onResolveImportCredits,
                )
            }
        }
        if (tags.isNotEmpty()) {
            FlowRow(
                modifier = Modifier.alpha(if (isDeleted) 0.5f else 1f),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                tags.forEach { tag ->
                    val normalized = remember(tag.colorHex) { TagColors.normalize(tag.colorHex) }
                    val color = remember(normalized) { runCatching { Color(android.graphics.Color.parseColor(normalized)) }.getOrDefault(ChillColors.BrandBlue) }
                    Text(
                        tag.name,
                        color = color,
                        fontSize = 13.sp,
                        modifier = Modifier
                            .background(color.copy(alpha = 0.12f), CircleShape)
                            .clickable(enabled = !isDeleted) { onRemoveTag(tag) }
                            .padding(horizontal = 9.dp, vertical = 5.dp),
                    )
                }
            }
        }
    }
    Box(Modifier.fillMaxWidth().height(1.dp).background(ChillColors.BorderSubtle))
}

@Composable
private fun IOSImportBanner(
    textResource: Int,
    icon: ImageVector,
    actionLabel: String? = null,
    onAction: () -> Unit = {},
) {
    Row(
        Modifier.fillMaxWidth().background(ChillColors.BrandBlue.copy(alpha = 0.08f), RoundedCornerShape(8.dp)).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(icon, contentDescription = null, tint = ChillColors.BrandBlue, modifier = Modifier.size(15.dp))
        Text(
            stringResource(textResource),
            modifier = Modifier.weight(1f),
            color = ChillColors.TextSub,
            fontSize = 13.sp,
        )
        actionLabel?.let {
            Button(onClick = onAction, shape = RoundedCornerShape(12.dp)) {
                Text(it, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun IOSWorkspacePicker(
    selected: IOSNoteWorkspace,
    createEnabled: Boolean,
    guideStage: HomeFirstActionStage,
    onCreateBounds: (Rect) -> Unit,
    onRecordBounds: (Rect) -> Unit,
    onSelect: (IOSNoteWorkspace) -> Unit,
) {
    val pages = listOf(
        IOSNoteWorkspace.NOTE to R.string.note_workspace_note,
        IOSNoteWorkspace.CREATE to R.string.note_workspace_create,
        IOSNoteWorkspace.RECORD to R.string.note_workspace_record,
    )
    Row(
        Modifier.fillMaxWidth().height(56.dp).background(ChillColors.BackgroundSecondary),
        verticalAlignment = Alignment.Bottom,
    ) {
        pages.forEach { (page, title) ->
            val requiredPage = when (guideStage) {
                HomeFirstActionStage.ReviewTranscript -> IOSNoteWorkspace.NOTE
                HomeFirstActionStage.TapCreateTab,
                HomeFirstActionStage.TapAISkills,
                HomeFirstActionStage.WaitingForAISkillsDismissal,
                HomeFirstActionStage.ReviewAIReply -> IOSNoteWorkspace.CREATE
                HomeFirstActionStage.TapRecordTab,
                HomeFirstActionStage.TapTeleprompter -> IOSNoteWorkspace.RECORD
                else -> null
            }
            val enabled = (page != IOSNoteWorkspace.CREATE || createEnabled) && (requiredPage == null || page == requiredPage)
            Column(
                Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .onGloballyPositioned { coordinates ->
                        when (page) {
                            IOSNoteWorkspace.CREATE -> onCreateBounds(coordinates.boundsInRoot())
                            IOSNoteWorkspace.RECORD -> onRecordBounds(coordinates.boundsInRoot())
                            else -> Unit
                        }
                    }
                    .clickable(enabled = enabled, role = Role.Tab) { onSelect(page) },
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Bottom,
            ) {
                Spacer(Modifier.weight(1f))
                Text(
                    stringResource(title),
                    color = if (!enabled) ChillColors.TextSub.copy(alpha = 0.45f)
                    else if (selected == page) ChillColors.BrandBlueText else ChillColors.TextMain,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Spacer(Modifier.height(14.dp))
                Box(
                    Modifier.width(96.dp).height(3.dp).background(
                        if (selected == page) ChillColors.BrandBlue else Color.Transparent,
                        CircleShape,
                    ),
                )
            }
        }
    }
    Box(Modifier.fillMaxWidth().height(1.dp).background(ChillColors.BorderSubtle))
}

@Composable
private fun IOSNoteEditor(
    value: TextFieldValue,
    enabled: Boolean,
    onValueChange: (TextFieldValue) -> Unit,
    onOpenLink: (String) -> Unit,
    focusRequester: FocusRequester,
    cursorBottomPadding: androidx.compose.ui.unit.Dp,
    modifier: Modifier = Modifier,
) {
    EditableRichMarkdown(
        value = value,
        enabled = enabled,
        placeholder = stringResource(R.string.note_editor_placeholder),
        onValueChange = onValueChange,
        onOpenLink = onOpenLink,
        cursorBottomPadding = cursorBottomPadding,
        modifier = modifier
            .fillMaxWidth()
            .padding(start = 20.dp, top = 16.dp, end = 20.dp, bottom = 40.dp)
            .focusRequester(focusRequester),
    )
}

@Composable
internal fun IOSCreateWorkspace(
    recipes: List<AgentRecipe>,
    enabled: Boolean,
    canTalkToChillo: Boolean,
    onTalkToChillo: () -> Unit,
    onSelect: (AgentRecipe) -> Unit,
    onManageSkills: () -> Unit,
    minimumHeight: androidx.compose.ui.unit.Dp,
    onFirstSkillBounds: (Rect) -> Unit,
) {
    Column(
        Modifier.fillMaxWidth().heightIn(min = minimumHeight).padding(start = 20.dp, top = 14.dp, end = 20.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Button(
            onClick = onTalkToChillo,
            enabled = canTalkToChillo,
            modifier = Modifier.fillMaxWidth().heightIn(min = 50.dp),
            shape = RoundedCornerShape(14.dp),
            colors = ButtonDefaults.buttonColors(
                containerColor = ChillColors.BrandBlueText,
                contentColor = Color.White,
            ),
        ) {
            Icon(Icons.Outlined.ChatBubbleOutline, contentDescription = null, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(8.dp))
            Text(
                stringResource(R.string.note_workspace_talk_to_chillo),
                fontSize = 17.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center,
            )
        }
        if (recipes.isEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Icon(Icons.Outlined.AutoAwesome, contentDescription = null, tint = ChillColors.BrandTeal, modifier = Modifier.size(28.dp))
                Text(stringResource(R.string.note_detail_ai_skills_empty_title), color = ChillColors.TextMain, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                Text(stringResource(R.string.note_detail_ai_skills_empty_message), color = ChillColors.TextSub, fontSize = 17.sp, lineHeight = 24.sp)
            }
        } else {
            val shape = RoundedCornerShape(14.dp)
            Column(Modifier.fillMaxWidth().clip(shape).background(ChillColors.BackgroundSecondary).border(1.dp, ChillColors.BorderSubtle, shape)) {
                recipes.forEachIndexed { index, recipe ->
                    if (index > 0) HorizontalDivider(color = ChillColors.BorderSubtle)
                    Row(
                        Modifier.fillMaxWidth()
                            .onGloballyPositioned { coordinates -> if (index == 0) onFirstSkillBounds(coordinates.boundsInRoot()) }
                            .clickable(enabled = enabled, role = Role.Button) { onSelect(recipe) }
                            .alpha(if (enabled) 1f else 0.5f)
                            .heightIn(min = 58.dp)
                            .padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        CreatorSkillIcon(recipe = recipe, container = 36.dp, iconSize = 17.dp)
                        Text(
                            recipeName(recipe), color = ChillColors.TextMain, fontSize = 16.sp, fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.weight(1f),
                        )
                        Icon(Icons.AutoMirrored.Outlined.ArrowForwardIos, contentDescription = null,
                            tint = ChillColors.TextSub, modifier = Modifier.size(13.dp))
                    }
                }
            }
        }
        TextButton(onClick = onManageSkills, contentPadding = PaddingValues(horizontal = 12.dp)) {
            Icon(Icons.Outlined.Tune, contentDescription = null, tint = ChillColors.BrandBlueText, modifier = Modifier.size(19.dp))
            Spacer(Modifier.width(8.dp))
            Text(stringResource(R.string.note_workspace_manage_skills),
                color = ChillColors.BrandBlueText, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
private fun IOSRecordWorkspace(
    script: String,
    enabled: Boolean,
    onStartRecording: () -> Unit,
    minimumHeight: androidx.compose.ui.unit.Dp,
    onStartBounds: (Rect) -> Unit,
    onFirstActionStart: () -> Unit,
    guideStage: HomeFirstActionStage,
) {
    val emptyScript = stringResource(R.string.teleprompter_script_empty_placeholder)
    val pages = remember(script, emptyScript) { teleprompterPages(script, emptyScript) }
    val pagerState = rememberPagerState(pageCount = { pages.size })
    Column(
        Modifier.fillMaxWidth().heightIn(min = minimumHeight).padding(horizontal = 28.dp).padding(top = 22.dp, bottom = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            Modifier
                .width(220.dp)
                .height(318.dp)
                .shadow(10.dp, RoundedCornerShape(20.dp), ambientColor = Color.Black.copy(alpha = 0.14f), spotColor = Color.Black.copy(alpha = 0.14f))
                .background(Color(0xFF111418), RoundedCornerShape(20.dp))
                .border(1.dp, Color.White.copy(alpha = 0.14f), RoundedCornerShape(20.dp))
                .clip(RoundedCornerShape(20.dp)),
        ) {
            Box(Modifier.weight(1f).fillMaxWidth()) {
                HorizontalPager(state = pagerState, modifier = Modifier.fillMaxSize()) { index ->
                    Text(
                        pages[index],
                        color = Color.White,
                        fontSize = 18.sp,
                        lineHeight = 30.sp,
                        fontWeight = FontWeight.Medium,
                        maxLines = 9,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.fillMaxSize().padding(horizontal = 22.dp).padding(top = 34.dp, bottom = 18.dp),
                    )
                }
                Box(
                    Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(118.dp).background(
                        Brush.verticalGradient(listOf(Color.Transparent, Color(0xFF111418).copy(alpha = 0.66f), Color(0xFF111418))),
                    ),
                )
            }
            Row(
                Modifier.fillMaxWidth().height(28.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                pages.indices.forEach { index ->
                    Box(
                        Modifier.size(6.dp).background(
                            if (index == pagerState.currentPage) Color.White else Color.White.copy(alpha = 0.28f),
                            CircleShape,
                        ),
                    )
                }
            }
        }
        Row(
            Modifier.padding(top = 18.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(Icons.Outlined.Check, contentDescription = null, tint = Color(0xFF2E9B59), modifier = Modifier.size(21.dp))
            Text(stringResource(R.string.note_workspace_script_ready), color = ChillColors.TextMain, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        }
        Surface(
            onClick = {
                if (guideStage == HomeFirstActionStage.TapTeleprompter) onFirstActionStart()
                onStartRecording()
            },
            enabled = enabled,
            color = ChillColors.BrandBlue.copy(alpha = if (enabled) 1f else 0.5f),
            shape = CircleShape,
            modifier = Modifier
                .padding(top = 18.dp)
                .fillMaxWidth()
                .height(56.dp)
                .onGloballyPositioned { onStartBounds(it.boundsInRoot()) },
        ) {
            Box(contentAlignment = Alignment.Center) {
                Text(stringResource(R.string.note_workspace_start_recording), color = Color.White, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
            }
        }
        Text(
            stringResource(R.string.note_workspace_record_metadata),
            color = ChillColors.TextSub,
            fontSize = 14.sp,
            fontWeight = FontWeight.Medium,
            modifier = Modifier.padding(top = 12.dp),
        )
    }
}

@Composable
private fun IOSKeyboardToolbar(
    canUndo: Boolean,
    canRedo: Boolean,
    onBold: () -> Unit,
    onChecklist: () -> Unit,
    onUndo: () -> Unit,
    onRedo: () -> Unit,
    onHideKeyboard: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier.fillMaxWidth().height(48.dp).background(Color(0xFFF9F9F7)).border(1.dp, ChillColors.BorderSubtle),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceEvenly,
    ) {
        Text(
            stringResource(R.string.markdown_toolbar_bold),
            color = ChillColors.TextMain,
            fontSize = 16.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.clickable(onClick = onBold).padding(12.dp),
        )
        IOSKeyboardTool(Icons.Outlined.CheckBox, R.string.markdown_toolbar_checklist, true, onChecklist)
        IOSKeyboardTool(Icons.AutoMirrored.Outlined.Undo, R.string.markdown_toolbar_undo, canUndo, onUndo)
        IOSKeyboardTool(Icons.AutoMirrored.Outlined.Redo, R.string.markdown_toolbar_redo, canRedo, onRedo)
        IOSKeyboardTool(Icons.Outlined.KeyboardHide, R.string.note_workspace_hide_keyboard, true, onHideKeyboard)
    }
}

@Composable
private fun IOSKeyboardTool(icon: ImageVector, label: Int, enabled: Boolean, onClick: () -> Unit) {
    IconButton(onClick = onClick, enabled = enabled) {
        Icon(icon, contentDescription = stringResource(label), tint = ChillColors.TextMain.copy(alpha = if (enabled) 1f else 0.3f))
    }
}

@Composable
private fun IOSNoteMenuItem(title: Int, icon: ImageVector, destructive: Boolean = false, onClick: () -> Unit) {
    DropdownMenuItem(
        text = { Text(stringResource(title), color = if (destructive) MaterialTheme.colorScheme.error else ChillColors.TextMain) },
        leadingIcon = { Icon(icon, contentDescription = null, tint = if (destructive) MaterialTheme.colorScheme.error else ChillColors.TextSub) },
        onClick = onClick,
    )
}

internal fun teleprompterPages(script: String, emptyScript: String): List<String> {
    val plainScript = markdownAnnotatedString(teleprompterScriptFromNote(script), Color.White, Color.White).text.trim()
    if (plainScript.isEmpty()) return listOf(emptyScript)
    val words = plainScript.split(Regex("\\s+")).filter(String::isNotBlank)
    if (words.size <= 12 && plainScript.length > 160) {
        val compact = plainScript.replace(Regex("\\s+"), " ")
        val pageCount = ((compact.length + 139) / 140).coerceIn(1, 3)
        val pageSize = (compact.length + pageCount - 1) / pageCount
        return compact.chunked(pageSize).map(String::trim).filter(String::isNotEmpty)
    }
    val pageCount = ((words.size + 69) / 70).coerceIn(1, 3)
    val pageSize = (words.size + pageCount - 1) / pageCount
    return words.chunked(pageSize).map { it.joinToString(" ") }
}
