package com.sponteoai.chillscript.ui.settings

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sponteoai.chillscript.R
import com.sponteoai.chillscript.export.NotesExportProgress
import com.sponteoai.chillscript.export.NotesExportStage
import com.sponteoai.chillscript.preferences.VoiceLanguageSettings
import com.sponteoai.chillscript.ui.theme.ChillColors
import com.sponteoai.chillscript.ui.theme.ChillRadius
import com.sponteoai.chillscript.ui.theme.ChillSizes
import kotlinx.coroutines.delay
import java.util.Locale

/** One-to-one Compose rendering of iOS `ExportAllNotesSheet`. */
@Composable
fun ExportAllNotesSheet(
    noteCount: Int,
    exporting: Boolean,
    progress: NotesExportProgress?,
    statusMessage: String?,
    onStart: () -> Unit,
    onCancel: () -> Unit,
    onClose: () -> Unit,
    applyTopInset: Boolean = true,
    modifier: Modifier = Modifier,
) {
    var elapsedSeconds by remember(exporting) { mutableIntStateOf(0) }
    LaunchedEffect(exporting) {
        while (exporting) {
            delay(1_000)
            elapsedSeconds += 1
        }
    }

    val actionEnabled = noteCount > 0 && !exporting

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(ChillColors.BackgroundPrimary)
            .then(if (applyTopInset) Modifier.statusBarsPadding() else Modifier),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 20.dp, end = 20.dp, top = 14.dp, bottom = 4.dp),
            horizontalArrangement = Arrangement.End,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(36.dp)
                    .alpha(if (exporting) 0.35f else 1f)
                    .shadow(
                        elevation = 4.dp,
                        shape = CircleShape,
                        ambientColor = ChillColors.Shadow,
                        spotColor = ChillColors.Shadow,
                    )
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.88f))
                    .border(1.dp, Color.Black.copy(alpha = 0.06f), CircleShape)
                    .clickable(
                        enabled = !exporting,
                        role = Role.Button,
                        onClick = onClose,
                    ),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.Close,
                    contentDescription = stringResource(R.string.common_close),
                    tint = ChillColors.TextMain,
                    modifier = Modifier.size(16.dp),
                )
            }
        }

        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(24.dp, Alignment.CenterVertically),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            ExportHeroSection()

            ExportSummaryCard(noteCount = noteCount)

            if (exporting) {
                ExportProgressCard(
                    exporting = true,
                    progress = progress,
                    elapsedSeconds = elapsedSeconds,
                    onCancel = onCancel,
                )
            } else if (statusMessage != null) {
                if (progress?.stage == NotesExportStage.FINISHING) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(16.dp))
                            .background(ChillColors.BrandTealSoft)
                            .border(
                                width = 1.dp,
                                color = ChillColors.BrandTeal.copy(alpha = 0.16f),
                                shape = RoundedCornerShape(16.dp),
                            )
                            .padding(horizontal = 16.dp, vertical = 13.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            imageVector = Icons.Filled.CheckCircle,
                            contentDescription = null,
                            tint = ChillColors.BrandTeal,
                            modifier = Modifier.size(18.dp),
                        )
                        Text(
                            text = stringResource(R.string.export_progress_complete),
                            color = ChillColors.BrandTealText,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.weight(1f),
                        )
                        Text(
                            text = statusMessage,
                            color = ChillColors.BrandTealText,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                } else {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(16.dp))
                            .background(Color.White.copy(alpha = 0.94f))
                            .border(1.dp, Color.Black.copy(alpha = 0.055f), RoundedCornerShape(16.dp))
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = statusMessage,
                            color = ChillColors.TextSub,
                            fontSize = 13.5.sp,
                            fontWeight = FontWeight.Medium,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            } else if (noteCount == 0) {
                Text(
                    text = stringResource(R.string.settings_export_no_notes),
                    color = ChillColors.TextTertiary,
                    fontSize = 13.5.sp,
                    lineHeight = 19.sp,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(ChillColors.BackgroundPrimary)
                .navigationBarsPadding(),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 20.dp, end = 20.dp, top = 12.dp, bottom = 20.dp)
                    .height(ChillSizes.PrimaryButtonHeight)
                    .then(
                        if (actionEnabled) {
                            Modifier.shadow(
                                elevation = 8.dp,
                                shape = RoundedCornerShape(ChillRadius.Button),
                                ambientColor = ChillColors.BrandBlue.copy(alpha = 0.25f),
                                spotColor = ChillColors.BrandBlue.copy(alpha = 0.25f),
                            )
                        } else {
                            Modifier
                        },
                    )
                    .clip(RoundedCornerShape(ChillRadius.Button))
                    .background(
                        if (actionEnabled) ChillColors.BrandBlue
                        else ChillColors.TextTertiary.copy(alpha = 0.32f),
                    )
                    .clickable(
                        enabled = actionEnabled,
                        role = Role.Button,
                        onClick = onStart,
                    ),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (exporting) {
                    CircularProgressIndicator(
                        color = Color.White,
                        strokeWidth = 2.dp,
                        modifier = Modifier.size(18.dp),
                    )
                    Spacer(Modifier.width(8.dp))
                }
                Text(
                    text = stringResource(
                        if (exporting) R.string.settings_export_sheet_exporting
                        else R.string.settings_export_cta,
                    ),
                    color = Color.White,
                    fontSize = 17.sp,
                    lineHeight = 22.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
    }
}

@Composable
private fun ExportHeroSection() {
    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        ExportMarkdownBadge()

        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                text = stringResource(R.string.settings_export_title),
                color = ChillColors.TextMain,
                fontSize = 24.sp,
                lineHeight = 30.sp,
                letterSpacing = (-0.4).sp,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center,
            )
            Text(
                text = stringResource(R.string.settings_export_subtitle),
                color = ChillColors.TextSub,
                fontSize = 14.5.sp,
                lineHeight = 21.sp,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = 272.dp),
            )
        }
    }
}

@Composable
private fun ExportMarkdownBadge() {
    Box(
        modifier = Modifier
            .size(72.dp)
            .clearAndSetSemantics {},
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .offset(x = (-8).dp, y = 2.dp)
                .graphicsLayer { rotationZ = -9f }
                .size(width = 50.dp, height = 62.dp)
                .clip(RoundedCornerShape(13.dp))
                .background(Color(0xFFFAF9F6))
                .border(1.dp, Color.Black.copy(alpha = 0.06f), RoundedCornerShape(13.dp)),
        )

        Column(
            modifier = Modifier
                .offset(x = 4.dp)
                .size(width = 54.dp, height = 66.dp)
                .shadow(
                    elevation = 10.dp,
                    shape = RoundedCornerShape(14.dp),
                    ambientColor = ChillColors.Shadow,
                    spotColor = ChillColors.Shadow,
                )
                .clip(RoundedCornerShape(14.dp))
                .background(Color.White)
                .border(1.dp, Color.Black.copy(alpha = 0.07f), RoundedCornerShape(14.dp))
                .padding(10.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(
                modifier = Modifier.padding(top = 2.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(width = 22.dp, height = 3.5.dp)
                        .clip(CircleShape)
                        .background(ChillColors.BrandBlue),
                )
                Box(
                    modifier = Modifier
                        .size(width = 30.dp, height = 2.5.dp)
                        .clip(CircleShape)
                        .background(ChillColors.TextMain.copy(alpha = 0.14f)),
                )
                Box(
                    modifier = Modifier
                        .size(width = 26.dp, height = 2.5.dp)
                        .clip(CircleShape)
                        .background(ChillColors.TextMain.copy(alpha = 0.10f)),
                )
            }

            Text(
                text = ".md",
                color = ChillColors.BrandBlueText,
                fontSize = 10.5.sp,
                lineHeight = 12.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace,
                modifier = Modifier.align(Alignment.End),
            )
        }
    }
}

@Composable
private fun ExportSummaryCard(noteCount: Int) {
    val shape = RoundedCornerShape(ChillRadius.Card)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .shadow(
                elevation = 2.dp,
                shape = shape,
                ambientColor = ChillColors.Shadow,
                spotColor = ChillColors.Shadow,
            )
            .clip(shape)
            .background(Color.White.copy(alpha = 0.94f))
            .border(1.dp, Color.Black.copy(alpha = 0.055f), shape),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 15.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = stringResource(R.string.settings_export_total_notes),
                color = ChillColors.TextSub,
                fontSize = 14.5.sp,
                lineHeight = 20.sp,
            )
            Text(
                text = noteCount.toString(),
                color = ChillColors.TextMain,
                fontSize = 15.sp,
                lineHeight = 20.sp,
                fontWeight = FontWeight.SemiBold,
            )
        }

        Spacer(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .height(1.dp)
                .background(ChillColors.BorderSubtle),
        )

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 14.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = stringResource(R.string.settings_export_format),
                color = ChillColors.TextSub,
                fontSize = 14.5.sp,
                lineHeight = 20.sp,
            )
            Row(
                modifier = Modifier
                    .clip(CircleShape)
                    .background(ChillColors.BrandBlueSoft)
                    .padding(horizontal = 10.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = stringResource(R.string.settings_export_format_markdown),
                    color = ChillColors.BrandBlueText,
                    fontSize = 13.sp,
                    lineHeight = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = "(.zip)",
                    color = ChillColors.BrandBlueText,
                    fontSize = 13.sp,
                    lineHeight = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
    }
}

@Composable
private fun ExportProgressCard(
    exporting: Boolean,
    progress: NotesExportProgress?,
    elapsedSeconds: Int,
    onCancel: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val total = progress?.total ?: 0
    val processed = progress?.processed ?: 0
    val rawFraction = (progress?.fraction ?: 0f).coerceIn(0f, 1f)
    val animatedFraction by animateFloatAsState(targetValue = rawFraction, label = "export_progress")
    val percent = if (total <= 0) 0 else (rawFraction * 100).toInt()
    val stage = when (progress?.stage) {
        NotesExportStage.WRITING -> stringResource(R.string.settings_export_progress_writing)
        NotesExportStage.PACKAGING -> stringResource(R.string.settings_export_progress_packaging)
        NotesExportStage.FINISHING -> stringResource(R.string.export_progress_complete)
        else -> stringResource(R.string.settings_export_progress_preparing)
    }
    val shape = RoundedCornerShape(ChillRadius.Card)

    Column(
        modifier = modifier
            .fillMaxWidth()
            .shadow(
                elevation = 2.dp,
                shape = shape,
                ambientColor = ChillColors.Shadow,
                spotColor = ChillColors.Shadow,
            )
            .clip(shape)
            .background(Color.White.copy(alpha = 0.94f))
            .border(1.dp, Color.Black.copy(alpha = 0.055f), shape)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(
                    text = stage,
                    color = ChillColors.TextMain,
                    fontSize = 14.sp,
                    lineHeight = 19.sp,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = stringResource(
                            R.string.export_progress_summary_format,
                            processed,
                            total,
                            "$percent%",
                        ),
                        color = ChillColors.TextSub,
                        fontSize = 12.5.sp,
                        lineHeight = 17.sp,
                    )
                    Text(
                        text = "·",
                        color = ChillColors.TextTertiary,
                        fontSize = 12.5.sp,
                        lineHeight = 17.sp,
                    )
                    Text(
                        text = "%02d:%02d".format(elapsedSeconds / 60, elapsedSeconds % 60),
                        color = ChillColors.TextSub,
                        fontSize = 12.5.sp,
                        lineHeight = 17.sp,
                        fontFamily = FontFamily.Monospace,
                    )
                }
            }
            if (exporting) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(ChillColors.TextMain.copy(alpha = 0.05f))
                        .clickable(role = Role.Button, onClick = onCancel)
                        .padding(horizontal = 11.dp, vertical = 6.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = stringResource(R.string.common_cancel),
                        color = ChillColors.TextSub,
                        fontSize = 13.sp,
                        lineHeight = 17.sp,
                        fontWeight = FontWeight.Medium,
                    )
                }
            }
        }

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(6.dp)
                .clip(CircleShape)
                .background(ChillColors.TextMain.copy(alpha = 0.07f)),
        ) {
            if (animatedFraction > 0f) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth(animatedFraction.coerceAtLeast(0.03f))
                        .fillMaxHeight()
                        .clip(CircleShape)
                        .background(ChillColors.BrandBlue),
                )
            }
        }
    }
}

/** One-to-one Compose rendering of iOS `VoiceLanguagePreferenceSheet`. */
@Composable
fun VoiceLanguageSheet(
    settings: VoiceLanguageSettings,
    onUpdate: (mode: String, languageHint: String) -> Unit,
    onClose: () -> Unit,
    applyTopInset: Boolean = true,
    modifier: Modifier = Modifier,
) {
    var mode by remember(settings.mode) { mutableStateOf(settings.mode) }
    var hint by remember(settings.languageHint) { mutableStateOf(settings.languageHint) }
    var search by remember { mutableStateOf("") }
    val locale = LocalConfiguration.current.locales[0]
    val languageCodes = remember {
        listOf(
            "en", "zh-Hans", "zh-Hant", "ja", "ko", "fr", "de", "es",
            "ar", "bn", "bg", "hr", "cs", "da", "nl", "et", "fi", "el", "he", "hi", "hu", "id",
            "it", "lv", "lt", "no", "pl", "pt", "ro", "ru", "sr", "sk", "sl", "sw", "sv", "th", "tr",
            "uk", "vi",
        )
    }
    val filtered = remember(languageCodes, locale, search) {
        val query = search.trim()
        languageCodes.filter { code ->
            val name = Locale.forLanguageTag(code).getDisplayName(locale)
            query.isBlank() || code.contains(query, ignoreCase = true) || name.contains(query, ignoreCase = true)
        }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(ChillColors.BackgroundPrimary)
            .then(if (applyTopInset) Modifier.statusBarsPadding() else Modifier)
            .navigationBarsPadding(),
    ) {
        SettingsSheetHeader(
            title = stringResource(R.string.settings_voice_title),
            leadingAction = stringResource(R.string.common_close),
            onLeadingAction = onClose,
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(top = 16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp)
                    .height(36.dp)
                    .clip(RoundedCornerShape(9.dp))
                    .background(ChillColors.BorderSubtle)
                    .padding(2.dp),
            ) {
                VoiceModeSegment(
                    text = stringResource(R.string.settings_voice_auto),
                    selected = mode == "auto",
                    modifier = Modifier.weight(1f),
                    onClick = {
                        mode = "auto"
                        onUpdate(mode, hint)
                    },
                )
                VoiceModeSegment(
                    text = stringResource(R.string.settings_voice_prefer),
                    selected = mode == "prefer",
                    modifier = Modifier.weight(1f),
                    onClick = {
                        mode = "prefer"
                        onUpdate(mode, hint)
                    },
                )
            }

            Text(
                text = stringResource(
                    if (mode == "auto") R.string.settings_voice_auto_help
                    else R.string.settings_voice_preferred_help,
                ),
                color = ChillColors.TextSub,
                fontSize = 13.sp,
                lineHeight = 18.sp,
                modifier = Modifier.padding(horizontal = 20.dp),
            )

            if (mode == "prefer") {
                BasicTextField(
                    value = search,
                    onValueChange = { search = it },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 20.dp)
                        .height(44.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(Color.White)
                        .padding(horizontal = 12.dp),
                    textStyle = TextStyle(color = ChillColors.TextMain, fontSize = 15.sp, lineHeight = 20.sp),
                    cursorBrush = SolidColor(ChillColors.BrandBlue),
                    keyboardOptions = KeyboardOptions(
                        capitalization = KeyboardCapitalization.None,
                        imeAction = ImeAction.Search,
                    ),
                    decorationBox = { innerField ->
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.CenterStart) {
                            if (search.isBlank()) {
                                Text(
                                    stringResource(R.string.settings_voice_search),
                                    color = ChillColors.TextSub.copy(alpha = 0.65f),
                                    fontSize = 15.sp,
                                )
                            }
                            innerField()
                        }
                    },
                )

                LazyColumn(Modifier.fillMaxSize()) {
                    items(filtered, key = { it }) { code ->
                        val name = Locale.forLanguageTag(code).getDisplayName(locale).ifBlank { code }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable(role = Role.Button) {
                                    hint = code
                                    onUpdate("prefer", code)
                                }
                                .padding(horizontal = 20.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(name, color = ChillColors.TextMain, fontSize = 15.sp, lineHeight = 20.sp)
                                Text(code, color = ChillColors.TextSub, fontSize = 12.sp, lineHeight = 16.sp)
                            }
                            if (hint.equals(code, ignoreCase = true)) {
                                Icon(
                                    Icons.Outlined.Check,
                                    contentDescription = null,
                                    tint = ChillColors.BrandBlue,
                                    modifier = Modifier.size(20.dp),
                                )
                            }
                        }
                        Spacer(
                            Modifier
                                .fillMaxWidth()
                                .padding(start = 20.dp)
                                .height(1.dp)
                                .background(ChillColors.BorderSubtle),
                        )
                    }
                }
            } else {
                Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun VoiceModeSegment(
    text: String,
    selected: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Box(
        modifier = modifier
            .fillMaxSize()
            .clip(RoundedCornerShape(7.dp))
            .background(if (selected) Color.White else Color.Transparent)
            .clickable(role = Role.Tab, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = text,
            color = ChillColors.TextMain,
            fontSize = 13.sp,
            lineHeight = 18.sp,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun SettingsSheetHeader(
    title: String,
    action: String? = null,
    actionEnabled: Boolean = true,
    onAction: () -> Unit = {},
    leadingAction: String? = null,
    onLeadingAction: () -> Unit = {},
) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(52.dp)
            .padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) {
        leadingAction?.let {
            Text(
                text = it,
                color = ChillColors.BrandBlue,
                fontSize = 15.sp,
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .clickable(role = Role.Button, onClick = onLeadingAction)
                    .padding(8.dp),
            )
        }
        Text(
            text = title,
            color = ChillColors.TextMain,
            fontSize = 17.sp,
            fontWeight = FontWeight.SemiBold,
        )
        action?.let {
            Text(
                text = it,
                color = ChillColors.BrandBlue.copy(alpha = if (actionEnabled) 1f else 0.35f),
                fontSize = 15.sp,
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .clickable(enabled = actionEnabled, role = Role.Button, onClick = onAction)
                    .padding(8.dp),
            )
        }
    }
}
