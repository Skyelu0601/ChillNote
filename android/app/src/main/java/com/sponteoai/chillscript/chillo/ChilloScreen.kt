package com.sponteoai.chillscript.chillo

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sponteoai.chillscript.R
import com.sponteoai.chillscript.ui.markdown.markdownAnnotatedString
import com.sponteoai.chillscript.ui.theme.ChillColors
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChilloScreen(
    controller: ChilloController,
    onBack: () -> Unit,
    onOpenNote: suspend (String) -> Boolean,
    onInsufficientCredits: () -> Unit,
    contextNoteTitle: (String) -> String? = { null },
    showsBackButton: Boolean = true,
    bottomBarPadding: Dp = 0.dp,
    onComposerFocusChange: (Boolean) -> Unit = {},
) {
    val state by controller.state.collectAsState()
    val contextNoteId = state.contextNoteId
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current
    val focus = LocalFocusManager.current
    val inputFocusRequester = remember { FocusRequester() }
    val sendInteraction = remember { MutableInteractionSource() }
    val sendPressed by sendInteraction.collectIsPressedAsState()
    val sendScale by animateFloatAsState(if (sendPressed) 0.9f else 1f, spring(), label = "Chillo send press")
    val list = rememberLazyListState()
    var sheet by remember { mutableStateOf<String?>(null) }
    var sourceTurn by remember { mutableStateOf<ChilloTurn?>(null) }
    var deletion by remember { mutableStateOf<String?>(null) }
    var localError by remember { mutableStateOf<Int?>(null) }
    fun open(id: String) { scope.launch { if (!onOpenNote(id)) localError = R.string.chillo_note_unavailable } }
    BackHandler(enabled = showsBackButton, onBack = onBack)
    DisposableEffect(Unit) {
        onDispose { onComposerFocusChange(false) }
    }
    LaunchedEffect(controller) { controller.load(); controller.reload(); controller.poll() }
    LaunchedEffect(state.turns.lastOrNull()?.id, state.submittingMessage) {
        if (state.turns.isNotEmpty() || state.submittingMessage != null) {
            list.animateScrollToItem(list.layoutInfo.totalItemsCount.coerceAtLeast(1) - 1)
        }
    }
    LaunchedEffect(state.creditPromptEventId) {
        if (state.creditPromptEventId != null) onInsufficientCredits()
    }
    MaterialTheme(colorScheme = lightColorScheme(primary = Color(0xFF3387FF), background = Color.White, surface = Color.White, onSurface = Color.Black)) {
        Column(
            Modifier
                .fillMaxSize()
                .background(Color.White)
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding()
                .padding(bottom = bottomBarPadding),
        ) {
            if (showsBackButton) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, stringResource(R.string.common_back), tint = Color.Black) }
                    Spacer(Modifier.weight(1f))
                    TextButton(onClick = { focus.clearFocus(); sheet = "history" }) {
                        Text(stringResource(R.string.chillo_title), color = Color.Black, fontSize = 19.sp, fontWeight = FontWeight.SemiBold)
                        Icon(Icons.Outlined.ExpandMore, stringResource(R.string.chillo_history), Modifier.size(16.dp), tint = Color.Gray)
                    }
                    Spacer(Modifier.weight(1f))
                    IconButton(onClick = controller::newConversation, enabled = !state.busy) { Icon(Icons.Outlined.Edit, stringResource(R.string.chillo_new), tint = Color.Black) }
                }
            } else {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 20.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        stringResource(R.string.chillo_title),
                        color = Color.Black,
                        fontSize = 26.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = (-0.5).sp,
                    )
                    Spacer(Modifier.weight(1f))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Surface(
                            onClick = { focus.clearFocus(); sheet = "history" },
                            shape = CircleShape,
                            color = Color(0xFFF3F4F6),
                            modifier = Modifier.size(38.dp),
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(Icons.Outlined.History, stringResource(R.string.chillo_history), tint = Color.Black, modifier = Modifier.size(18.dp))
                            }
                        }
                        Surface(
                            onClick = controller::newConversation,
                            enabled = !state.busy,
                            shape = CircleShape,
                            color = Color(0xFFF3F4F6),
                            modifier = Modifier.size(38.dp),
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(Icons.Outlined.Edit, stringResource(R.string.chillo_new), tint = Color.Black, modifier = Modifier.size(18.dp))
                            }
                        }
                    }
                }
            }
            LazyColumn(state = list, modifier = Modifier.weight(1f), contentPadding = PaddingValues(horizontal = 22.dp, vertical = 26.dp), verticalArrangement = Arrangement.spacedBy(26.dp)) {
                if (state.turns.isEmpty() && state.submittingMessage == null) item {
                    Column(Modifier.padding(top = 68.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
                        Text(stringResource(if (contextNoteId != null) R.string.chillo_context_title else R.string.chillo_empty_title),
                            fontSize = 24.sp, fontWeight = FontWeight.SemiBold)
                        if (contextNoteId == null) {
                            Text(stringResource(R.string.chillo_empty_body), color = Color.Gray, fontSize = 15.sp, lineHeight = 22.sp)
                            listOf(R.string.chillo_suggestion_ideas, R.string.chillo_suggestion_connect).forEach { key ->
                                val text = stringResource(key)
                                OutlinedButton(onClick = { controller.input(text); inputFocusRequester.requestFocus() }) { Text(text, color = Color.Black, fontSize = 14.sp) }
                            }
                        }
                    }
                }
                if (state.olderCursor != null) item { TextButton(onClick = { scope.launch { controller.older() } }) { Text(stringResource(R.string.chillo_more)) } }
                items(state.turns, key = { it.id }) { turn ->
                    Column(verticalArrangement = Arrangement.spacedBy(22.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                            SelectionContainer { Text(turn.request, Modifier.widthIn(max = 300.dp).background(Color(0xFFEEF5FF), RoundedCornerShape(21.dp)).padding(horizontal = 17.dp, vertical = 13.dp), fontSize = 16.sp, lineHeight = 23.sp) }
                        }
                        when {
                            turn.active -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                                Text(stringResource(R.string.chillo_working), color = Color.Gray, fontSize = 14.sp)
                            }
                            turn.sourcesChanged -> Text(stringResource(R.string.chillo_sources_changed), color = Color.Gray)
                            turn.answer.isNotEmpty() -> {
                                ChilloAnswer(turn.answer)
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    if (turn.sources.isNotEmpty()) TextButton(onClick = { sourceTurn = turn; sheet = "sources" }, contentPadding = PaddingValues(0.dp)) {
                                        Text(stringResource(R.string.chillo_sources_count, turn.sources.map { it.noteId }.distinct().size), fontSize = 12.sp)
                                    }
                                    Spacer(Modifier.weight(1f))
                                    IconButton(onClick = { clipboard.setText(AnnotatedString(stripChilloCitations(turn.answer))) }) { Icon(Icons.Outlined.ContentCopy, stringResource(R.string.chillo_copy), Modifier.size(18.dp), tint = Color.Gray) }
                                    IconButton(onClick = { scope.launch { controller.action("draft", turn)?.let(::open) } }, enabled = !state.busy) {
                                        Icon(if (turn.draftNoteId == null) Icons.Outlined.SaveAlt else Icons.Outlined.Check, stringResource(if (turn.draftNoteId == null) R.string.chillo_save else R.string.chillo_open_draft), Modifier.size(18.dp), tint = Color.Gray)
                                    }
                                }
                            }
                            else -> {
                                Text(stringResource(if (turn.status == "cancelled") R.string.chillo_stopped else chilloError(turn.errorCode)), color = Color.Gray, fontSize = 14.sp)
                                if (turn.id == state.turns.lastOrNull()?.id) TextButton(onClick = { scope.launch { controller.action("retry", turn) } }, enabled = !state.busy) { Text(stringResource(R.string.chillo_retry)) }
                            }
                        }
                    }
                }
                state.submittingMessage?.let { message ->
                    item(key = "submitting") {
                        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                                Text(message, Modifier.widthIn(max = 300.dp).background(Color(0xFFEEF5FF), RoundedCornerShape(21.dp)).padding(horizontal = 17.dp, vertical = 13.dp), fontSize = 16.sp, lineHeight = 23.sp)
                            }
                            CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                        }
                    }
                }
                if (state.error != null || localError != null) item {
                    val retrySubmission = localError == null && state.submissionFailed
                    Text(stringResource(localError ?: chilloError(state.error)), color = Color.Gray, fontSize = 13.sp)
                    TextButton(onClick = {
                        localError = null
                        scope.launch {
                            if (retrySubmission) controller.send() else { controller.load(); controller.reload() }
                        }
                    }, enabled = !state.busy && (!retrySubmission || state.input.trim().length in 1..16000)) {
                        Text(stringResource(R.string.chillo_retry))
                    }
                }
            }
            if (contextNoteId != null) {
                Row(
                    Modifier.padding(horizontal = 18.dp)
                        .background(ChillColors.BrandBlueSoft, RoundedCornerShape(8.dp))
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Outlined.Description, contentDescription = null, tint = ChillColors.BrandBlueText, modifier = Modifier.size(14.dp))
                    Text(contextNoteTitle(contextNoteId) ?: stringResource(R.string.note_workspace_note),
                        color = ChillColors.BrandBlueText, fontSize = 12.sp, fontWeight = FontWeight.Medium,
                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp).fillMaxWidth().border(1.dp, Color(0xFFE0E0E0), RoundedCornerShape(27.dp)).padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.Bottom) {
                BasicTextField(
                    value = state.input,
                    onValueChange = controller::input,
                    modifier = Modifier
                        .weight(1f)
                        .focusRequester(inputFocusRequester)
                        .onFocusChanged { onComposerFocusChange(it.isFocused) }
                        .padding(start = 14.dp, top = 13.dp, bottom = 13.dp),
                    maxLines = 6,
                    textStyle = TextStyle(color = Color.Black, fontSize = 16.sp),
                    decorationBox = { inner ->
                    if (state.input.isEmpty()) Text(stringResource(R.string.chillo_placeholder), color = Color.Gray, fontSize = 16.sp)
                    inner()
                })
                val sendEnabled = !state.busy && (state.generating || (state.input.isNotBlank() && state.input.length <= 16000))
                IconButton(onClick = {
                    scope.launch {
                        val activeTurn = state.turns.lastOrNull()?.takeIf { it.active }
                        if (activeTurn != null) controller.action("cancel", activeTurn) else controller.send()
                    }
                }, enabled = sendEnabled, interactionSource = sendInteraction, modifier = Modifier.size(48.dp)) {
                    Box(Modifier.size(36.dp).graphicsLayer { scaleX = sendScale; scaleY = sendScale }.background(if (sendEnabled) Color.Black else Color.Black.copy(alpha = 0.3f), CircleShape), contentAlignment = Alignment.Center) {
                        Icon(if (state.generating) Icons.Outlined.Stop else Icons.Outlined.ArrowUpward, stringResource(if (state.generating) R.string.chillo_stop else R.string.chillo_send), tint = Color.White, modifier = Modifier.size(21.dp))
                    }
                }
            }
        }
        if (sheet != null) ModalBottomSheet(onDismissRequest = { sheet = null }, containerColor = Color.White) {
            LazyColumn(Modifier.fillMaxWidth().padding(horizontal = 22.dp), verticalArrangement = Arrangement.spacedBy(18.dp), contentPadding = PaddingValues(bottom = 32.dp)) {
                item { Text(stringResource(when (sheet) { "history" -> R.string.chillo_history; else -> R.string.chillo_sources }), fontSize = 19.sp, fontWeight = FontWeight.SemiBold) }
                when (sheet) {
                    "history" -> {
                        items(state.history, key = { it.id }) { conversation ->
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                TextButton(onClick = { sheet = null; scope.launch { controller.open(conversation.id) } }, modifier = Modifier.weight(1f)) { Text(conversation.title.ifBlank { stringResource(R.string.chillo_new) }, color = Color.Black) }
                                IconButton(onClick = { deletion = conversation.id }) { Icon(Icons.Outlined.DeleteOutline, stringResource(R.string.common_delete)) }
                            }
                        }
                        if (state.historyCursor != null) item { TextButton(onClick = { scope.launch { controller.moreHistory() } }) { Text(stringResource(R.string.chillo_more)) } }
                    }
                    "sources" -> items(uniqueChilloSources(sourceTurn?.sources.orEmpty()), key = { it.noteId }) { source ->
                        TextButton(onClick = { sheet = null; open(source.noteId) }, enabled = source.availability != "unavailable") { Text(source.title, fontWeight = FontWeight.SemiBold) }
                        SelectionContainer { Text(if (source.availability == "active") source.excerpt else stringResource(R.string.chillo_sources_changed), fontSize = 14.sp, color = Color.Gray) }
                        TextButton(onClick = { scope.launch { controller.exclude(source); sheet = null } }, enabled = !state.generating && !state.busy) { Text(stringResource(R.string.chillo_exclude)) }
                    }
                }
            }
        }
        if (deletion != null) AlertDialog(onDismissRequest = { deletion = null }, title = { Text(stringResource(R.string.chillo_delete_title)) }, text = { Text(stringResource(R.string.chillo_delete_body)) }, confirmButton = {
            TextButton(onClick = { val id = deletion; deletion = null; if (id != null) scope.launch { controller.delete(id) } }) { Text(stringResource(R.string.common_delete)) }
        }, dismissButton = { TextButton(onClick = { deletion = null }) { Text(stringResource(R.string.common_cancel)) } })
    }
}

internal fun chilloError(code: String?): Int = when (code) {
    "CONSENT_REQUIRED" -> R.string.chillo_consent_body
    "INSUFFICIENT_CREDITS" -> R.string.chillo_error_credits
    "BUSY" -> R.string.chillo_working
    "SOURCES_CHANGED" -> R.string.chillo_sources_changed
    "CONTEXT_UNAVAILABLE" -> R.string.chillo_context_unavailable
    "DRAFT_DELETED" -> R.string.chillo_draft_deleted
    else -> R.string.chillo_error_connection
}

@Composable
private fun ChilloAnswer(answer: String) {
    val text = remember(answer) {
        markdownAnnotatedString(stripChilloCitations(answer), Color(0xFF3387FF), Color.Gray)
    }
    SelectionContainer { Text(text, style = TextStyle(fontSize = 16.sp, lineHeight = 24.sp, color = Color.Black)) }
}

/** Converts legacy/internal citation links to the platform-neutral visible form. */
internal fun normalizeChilloCitations(answer: String): String = answer.replace(
    Regex("\\[(\\d+)]\\(\\s*chillo-source://\\d+\\s*\\)", RegexOption.IGNORE_CASE),
    "[$1]",
)

private val citationGroupRegex = Regex("\\[\\s*(\\d+(?:\\s*,\\s*\\d+)*)\\s*]")

internal fun stripChilloCitations(answer: String): String = citationGroupRegex
    .replace(normalizeChilloCitations(answer), "")
    .replace(Regex("[ \\t]+([,.;:!?])"), "$1")
    .replace(Regex("[ \\t]{2,}"), " ")
    .trim()

internal fun uniqueChilloSources(sources: List<ChilloSource>): List<ChilloSource> =
    sources.distinctBy(ChilloSource::noteId)
