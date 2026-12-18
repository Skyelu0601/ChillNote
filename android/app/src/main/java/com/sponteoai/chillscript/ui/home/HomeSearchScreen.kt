package com.sponteoai.chillscript.ui.home

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sponteoai.chillscript.R
import com.sponteoai.chillscript.data.local.NoteEntity
import com.sponteoai.chillscript.data.local.NoteTagCrossRef
import com.sponteoai.chillscript.data.local.TagEntity
import com.sponteoai.chillscript.domain.TagColors
import com.sponteoai.chillscript.domain.authorDisplayName
import com.sponteoai.chillscript.domain.sourceMetadata
import com.sponteoai.chillscript.ui.source.NoteSourceCard
import com.sponteoai.chillscript.ui.theme.ChillColors

enum class GlobalSearchSourceFilter {
    ALL,
    PODCAST,
    TIKTOK,
    YOUTUBE,
    INSTAGRAM,
    NOTES,
}

internal fun NoteEntity.matchesSourceFilter(filter: GlobalSearchSourceFilter): Boolean {
    if (deletedAt != null) return false
    return when (filter) {
        GlobalSearchSourceFilter.ALL -> true
        GlobalSearchSourceFilter.NOTES -> sourceUrl.isNullOrBlank()
        GlobalSearchSourceFilter.PODCAST -> {
            val id = sourcePlatformId?.lowercase().orEmpty()
            id == "podcast" || id == "apple_podcasts" || sourceMetadata()?.platformId == "podcast"
        }
        GlobalSearchSourceFilter.TIKTOK -> {
            val id = sourcePlatformId?.lowercase().orEmpty()
            id == "tiktok" || sourceMetadata()?.platformId == "tiktok"
        }
        GlobalSearchSourceFilter.YOUTUBE -> {
            val id = sourcePlatformId?.lowercase().orEmpty()
            id == "youtube" || sourceMetadata()?.platformId == "youtube"
        }
        GlobalSearchSourceFilter.INSTAGRAM -> {
            val id = sourcePlatformId?.lowercase().orEmpty()
            id == "instagram" || sourceMetadata()?.platformId == "instagram"
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun HomeSearchScreen(
    query: String,
    onQueryChange: (String) -> Unit,
    allNotes: List<NoteEntity>,
    searchMatchedNotes: List<NoteEntity>,
    availableTags: List<TagEntity>,
    noteTags: List<NoteTagCrossRef>,
    onSelectTag: (TagEntity) -> Unit,
    onRenameTag: (TagEntity, String, String) -> Unit,
    onDeleteTag: (TagEntity) -> Unit,
    onOpenNote: (NoteEntity) -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var selectedFilter by remember { mutableStateOf(GlobalSearchSourceFilter.ALL) }
    val focusRequester = remember { FocusRequester() }
    var editingTag by remember { mutableStateOf<TagEntity?>(null) }
    var editingTagName by remember { mutableStateOf("") }
    var deletingTag by remember { mutableStateOf<TagEntity?>(null) }

    BackHandler(onBack = onClose)

    LaunchedEffect(Unit) {
        focusRequester.requestFocus()
    }

    val trimmedQuery = query.trim()
    val recentNotes = remember(allNotes) {
        allNotes
            .asSequence()
            .filter { it.deletedAt == null && (it.previewPlainText.isNotBlank() || it.content.isNotBlank() || !it.sourceUrl.isNullOrBlank()) }
            .sortedByDescending { it.createdAt }
            .take(5)
            .toList()
    }

    val filteredResults = remember(trimmedQuery, selectedFilter, allNotes, searchMatchedNotes, availableTags, noteTags) {
        if (trimmedQuery.isEmpty() && selectedFilter == GlobalSearchSourceFilter.ALL) {
            emptyList()
        } else {
            val base = if (trimmedQuery.isEmpty()) {
                allNotes.filter { it.deletedAt == null }
            } else {
                searchMatchedNotes.filter { it.deletedAt == null }
            }
            base.filter { it.matchesSourceFilter(selectedFilter) }
        }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(ChillColors.BackgroundPrimary)
            .statusBarsPadding()
            .imePadding(),
    ) {
        // Header: search pill + close button
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 12.dp, bottom = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Surface(
                    modifier = Modifier
                        .weight(1f)
                        .height(44.dp),
                    shape = CircleShape,
                    color = Color.White,
                    border = BorderStroke(0.75.dp, Color.Black.copy(alpha = 0.08f)),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Search,
                            contentDescription = null,
                            tint = ChillColors.TextSub,
                            modifier = Modifier.size(18.dp),
                        )
                        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                            if (query.isEmpty()) {
                                Text(
                                    text = stringResource(R.string.search_global_placeholder),
                                    color = ChillColors.TextSub,
                                    fontSize = 15.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            BasicTextField(
                                value = query,
                                onValueChange = onQueryChange,
                                singleLine = true,
                                textStyle = TextStyle(color = ChillColors.TextMain, fontSize = 15.sp),
                                cursorBrush = SolidColor(ChillColors.BrandBlue),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .focusRequester(focusRequester),
                            )
                        }
                        if (query.isNotEmpty()) {
                            IconButton(
                                onClick = { onQueryChange("") },
                                modifier = Modifier.size(28.dp),
                            ) {
                                Icon(
                                    imageVector = Icons.Outlined.Close,
                                    contentDescription = stringResource(R.string.common_close),
                                    tint = ChillColors.TextSub,
                                    modifier = Modifier.size(16.dp),
                                )
                            }
                        }
                    }
                }

                Surface(
                    onClick = onClose,
                    shape = CircleShape,
                    color = Color.White,
                    border = BorderStroke(0.75.dp, Color.Black.copy(alpha = 0.08f)),
                    modifier = Modifier.size(40.dp),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = Icons.Outlined.Close,
                            contentDescription = stringResource(R.string.common_close),
                            tint = ChillColors.TextMain,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                }
            }

            // Source filter chips
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 20.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                GlobalSearchSourceFilter.entries.forEach { filter ->
                    val isSelected = selectedFilter == filter
                    val title = when (filter) {
                        GlobalSearchSourceFilter.ALL -> stringResource(R.string.search_filter_all)
                        GlobalSearchSourceFilter.PODCAST -> stringResource(R.string.search_filter_podcasts)
                        GlobalSearchSourceFilter.TIKTOK -> "TikTok"
                        GlobalSearchSourceFilter.YOUTUBE -> "YouTube"
                        GlobalSearchSourceFilter.INSTAGRAM -> "Instagram"
                        GlobalSearchSourceFilter.NOTES -> stringResource(R.string.search_filter_notes)
                    }
                    Surface(
                        onClick = { selectedFilter = filter },
                        shape = CircleShape,
                        color = if (isSelected) ChillColors.BrandBlue else Color.White,
                        border = if (isSelected) null else BorderStroke(0.75.dp, Color.Black.copy(alpha = 0.08f)),
                    ) {
                        Text(
                            text = title,
                            color = if (isSelected) Color.White else ChillColors.TextSub,
                            fontSize = 13.sp,
                            fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Medium,
                            modifier = Modifier.padding(horizontal = 13.dp, vertical = 7.dp),
                        )
                    }
                }
            }
        }

        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(horizontal = 20.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (trimmedQuery.isEmpty() && selectedFilter == GlobalSearchSourceFilter.ALL) {
                if (availableTags.isNotEmpty()) {
                    item(key = "tag-pills") {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState())
                                .padding(bottom = 4.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            availableTags.take(20).forEach { tag ->
                                var menuOpen by remember(tag.id) { mutableStateOf(false) }
                                val baseColor = runCatching {
                                    Color(android.graphics.Color.parseColor(TagColors.normalize(tag.colorHex)))
                                }.getOrDefault(ChillColors.BrandBlue)
                                val labelColor = baseColor
                                val bgColor = baseColor.copy(alpha = 0.14f)
                                Box {
                                    Box(
                                        modifier = Modifier
                                            .clip(CircleShape)
                                            .background(bgColor)
                                            .combinedClickable(
                                                onClick = { onSelectTag(tag) },
                                                onLongClick = { menuOpen = true },
                                            )
                                            .padding(horizontal = 12.dp, vertical = 7.dp),
                                    ) {
                                        Text(
                                            text = "#${tag.name}",
                                            color = labelColor,
                                            fontSize = 12.5.sp,
                                            fontWeight = FontWeight.SemiBold,
                                        )
                                    }
                                    DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                                        DropdownMenuItem(
                                            text = { Text(stringResource(R.string.tags_edit_title)) },
                                            leadingIcon = { Icon(Icons.Outlined.Edit, null, Modifier.size(18.dp)) },
                                            onClick = {
                                                menuOpen = false
                                                editingTag = tag
                                                editingTagName = tag.name
                                            },
                                        )
                                        DropdownMenuItem(
                                            text = {
                                                Text(
                                                    stringResource(R.string.common_delete),
                                                    color = Color(0xFFD14343),
                                                )
                                            },
                                            leadingIcon = {
                                                Icon(Icons.Outlined.Delete, null, tint = Color(0xFFD14343), modifier = Modifier.size(18.dp))
                                            },
                                            onClick = {
                                                menuOpen = false
                                                deletingTag = tag
                                            },
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                if (recentNotes.isNotEmpty()) {
                    item(key = "recent-header") {
                        Text(
                            text = stringResource(R.string.search_global_recent).uppercase(),
                            color = ChillColors.TextSub.copy(alpha = 0.72f),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            letterSpacing = 0.5.sp,
                            modifier = Modifier.padding(horizontal = 4.dp),
                        )
                    }
                    item(key = "recent-card") {
                        Surface(
                            shape = RoundedCornerShape(20.dp),
                            color = Color.White,
                            border = BorderStroke(0.75.dp, Color.Black.copy(alpha = 0.06f)),
                        ) {
                            Column(Modifier.fillMaxWidth()) {
                                recentNotes.forEachIndexed { index, note ->
                                    if (index > 0) {
                                        HorizontalDivider(
                                            modifier = Modifier.padding(start = 16.dp),
                                            color = ChillColors.BorderSubtle.copy(alpha = 0.75f),
                                        )
                                    }
                                    RecentNoteRow(note = note, onClick = { onOpenNote(note) })
                                }
                            }
                        }
                    }
                }
            } else if (filteredResults.isEmpty()) {
                item(key = "no-results") {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 56.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text(
                            text = stringResource(R.string.search_global_no_results_title),
                            color = ChillColors.TextMain,
                            fontSize = 17.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            text = stringResource(R.string.search_global_no_results_message),
                            color = ChillColors.TextSub,
                            fontSize = 14.sp,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            } else {
                item(key = "result-count") {
                    Text(
                        text = stringResource(R.string.search_global_result_count, filteredResults.size),
                        color = ChillColors.TextSub,
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 4.dp),
                    )
                }
                items(filteredResults, key = { it.id }) { note ->
                    SearchResultCard(
                        note = note,
                        query = trimmedQuery,
                        onClick = { onOpenNote(note) },
                    )
                }
            }
        }
    }

    editingTag?.let { tag ->
        AlertDialog(
            onDismissRequest = { editingTag = null },
            title = { Text(stringResource(R.string.tags_edit_title)) },
            text = {
                OutlinedTextField(
                    value = editingTagName,
                    onValueChange = { editingTagName = it },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            },
            confirmButton = {
                TextButton(
                    enabled = editingTagName.trim().isNotEmpty(),
                    onClick = {
                        onRenameTag(tag, editingTagName.trim(), tag.colorHex)
                        editingTag = null
                    },
                ) {
                    Text(stringResource(R.string.common_save))
                }
            },
            dismissButton = {
                TextButton(onClick = { editingTag = null }) {
                    Text(stringResource(R.string.common_cancel))
                }
            },
        )
    }

    deletingTag?.let { tag ->
        AlertDialog(
            onDismissRequest = { deletingTag = null },
            title = { Text(stringResource(R.string.common_delete)) },
            text = { Text(stringResource(R.string.tags_delete_confirm_message)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        onDeleteTag(tag)
                        deletingTag = null
                    },
                ) {
                    Text(stringResource(R.string.common_delete), color = Color(0xFFD14343))
                }
            },
            dismissButton = {
                TextButton(onClick = { deletingTag = null }) {
                    Text(stringResource(R.string.common_cancel))
                }
            },
        )
    }
}

@Composable
private fun RecentNoteRow(
    note: NoteEntity,
    onClick: () -> Unit,
) {
    val source = remember(note) { note.sourceMetadata() }
    val headline = remember(note, source) {
        val text = note.previewPlainText.ifBlank { note.content }
        text.lineSequence().map { it.trim() }.firstOrNull { it.isNotEmpty() }
            ?: source?.title
            ?: note.createdAt
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 13.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(
            text = headline,
            color = ChillColors.TextMain,
            fontSize = 14.5.sp,
            fontWeight = FontWeight.Medium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = source?.authorDisplayName ?: source?.platformName ?: formatSearchRelativeTime(note.createdAt),
                color = ChillColors.TextSub,
                fontSize = 12.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Text(
                text = sectionDisplayName(note.section),
                color = ChillColors.TextSub.copy(alpha = 0.72f),
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium,
            )
        }
    }
}

@Composable
private fun SearchResultCard(
    note: NoteEntity,
    query: String,
    onClick: () -> Unit,
) {
    val source = remember(note) { note.sourceMetadata() }
    val fullText = remember(note) { note.content.ifBlank { note.previewPlainText } }
    val highlighted = remember(fullText, query) { buildHighlightedPreview(fullText, query) }

    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(18.dp),
        color = Color.White,
        border = BorderStroke(0.75.dp, Color.Black.copy(alpha = 0.06f)),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = source?.authorDisplayName ?: source?.platformName ?: formatSearchRelativeTime(note.createdAt),
                    color = ChillColors.TextSub,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    text = sectionDisplayName(note.section),
                    color = ChillColors.TextSub.copy(alpha = 0.72f),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                )
            }

            if (highlighted.isNotEmpty()) {
                Text(
                    text = highlighted,
                    color = ChillColors.TextMain,
                    fontSize = 14.5.sp,
                    lineHeight = 20.sp,
                    maxLines = 4,
                    overflow = TextOverflow.Ellipsis,
                )
            }

            if (source != null) {
                NoteSourceCard(
                    source = source,
                    compact = true,
                    onOpen = onClick,
                )
            }
        }
    }
}

@Composable
private fun sectionDisplayName(section: String): String = when (section) {
    "drafts" -> stringResource(R.string.home_section_drafts)
    "published" -> stringResource(R.string.home_section_published)
    else -> stringResource(R.string.home_section_inbox)
}

@Composable
private fun formatSearchRelativeTime(isoTimestamp: String): String {
    val instant = remember(isoTimestamp) { runCatching { java.time.Instant.parse(isoTimestamp) }.getOrNull() }
        ?: return ""
    val now = System.currentTimeMillis()
    val millis = instant.toEpochMilli()
    val diffSec = ((now - millis) / 1000L).coerceAtLeast(0L)
    return when {
        diffSec < 60L -> android.text.format.DateUtils.getRelativeTimeSpanString(
            millis,
            now,
            android.text.format.DateUtils.MINUTE_IN_MILLIS,
            android.text.format.DateUtils.FORMAT_ABBREV_RELATIVE,
        ).toString()
        else -> android.text.format.DateUtils.getRelativeTimeSpanString(
            millis,
            now,
            android.text.format.DateUtils.MINUTE_IN_MILLIS,
            android.text.format.DateUtils.FORMAT_ABBREV_RELATIVE,
        ).toString()
    }
}

private fun buildHighlightedPreview(content: String, query: String): AnnotatedString {
    val cleaned = content.replace(Regex("\\s+"), " ").trim()
    if (cleaned.isEmpty()) return AnnotatedString("")
    if (query.isBlank()) return AnnotatedString(cleaned.take(220))

    val lower = cleaned.lowercase()
    val needle = query.trim().lowercase()
    val matchIndex = lower.indexOf(needle)
    val snippet = if (matchIndex >= 0) {
        val start = (matchIndex - 50).coerceAtLeast(0)
        val end = (matchIndex + needle.length + 130).coerceAtMost(cleaned.length)
        buildString {
            if (start > 0) append("…")
            append(cleaned.substring(start, end))
            if (end < cleaned.length) append("…")
        }
    } else {
        cleaned.take(220)
    }

    return buildAnnotatedString {
        append(snippet)
        val lowerSnippet = snippet.lowercase()
        var cursor = 0
        while (cursor < lowerSnippet.length) {
            val found = lowerSnippet.indexOf(needle, cursor)
            if (found < 0) break
            addStyle(
                SpanStyle(
                    color = ChillColors.BrandBlueText,
                    background = ChillColors.BrandBlue.copy(alpha = 0.14f),
                    fontWeight = FontWeight.SemiBold,
                ),
                start = found,
                end = found + needle.length,
            )
            cursor = found + needle.length
        }
    }
}
