package com.sponteoai.chillscript.ui.home

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ChatBubble
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.EditNote
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.Podcasts
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sponteoai.chillscript.R
import com.sponteoai.chillscript.data.remote.extractCreatorMediaUrl
import com.sponteoai.chillscript.data.remote.extractWebUrl
import com.sponteoai.chillscript.ui.theme.ChillColors

enum class HomePrimaryTab {
    LIBRARY,
    FOLLOWING,
    CHILLO,
}

@Composable
fun HomeBottomTabBar(
    selectedTab: HomePrimaryTab,
    onSelectTab: (HomePrimaryTab) -> Unit,
    onTapQuickCapture: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    Box(
        modifier = modifier
            .fillMaxWidth()
            .background(
                Brush.verticalGradient(
                    colors = listOf(
                        ChillColors.BackgroundPrimary.copy(alpha = 0f),
                        ChillColors.BackgroundPrimary.copy(alpha = 0.85f),
                        ChillColors.BackgroundPrimary,
                    ),
                ),
            )
            .padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = navBottom + 10.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Surface(
                modifier = Modifier
                    .weight(1f)
                    .height(60.dp),
                shape = CircleShape,
                color = Color.White.copy(alpha = 0.96f),
                shadowElevation = 6.dp,
                border = BorderStroke(0.75.dp, Color.Black.copy(alpha = 0.06f)),
            ) {
                Row(
                    modifier = Modifier.padding(6.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    HomePrimaryTab.entries.forEach { tab ->
                        val isSelected = tab == selectedTab
                        val title = when (tab) {
                            HomePrimaryTab.LIBRARY -> stringResource(R.string.home_tab_library)
                            HomePrimaryTab.FOLLOWING -> stringResource(R.string.home_tab_following)
                            HomePrimaryTab.CHILLO -> stringResource(R.string.chillo_title)
                        }
                        val icon: ImageVector = when (tab) {
                            HomePrimaryTab.LIBRARY -> if (isSelected) Icons.Filled.Description else Icons.Outlined.Description
                            HomePrimaryTab.FOLLOWING -> Icons.Outlined.Podcasts
                            HomePrimaryTab.CHILLO -> if (isSelected) Icons.Filled.ChatBubble else Icons.Outlined.ChatBubbleOutline
                        }
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxHeight()
                                .clip(CircleShape)
                                .background(if (isSelected) ChillColors.BrandBlue.copy(alpha = 0.11f) else Color.Transparent)
                                .clickable { onSelectTab(tab) }
                                .semantics {
                                    role = Role.Tab
                                    selected = isSelected
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(2.dp),
                            ) {
                                Icon(
                                    imageVector = icon,
                                    contentDescription = null,
                                    tint = if (isSelected) ChillColors.BrandBlue else ChillColors.TextSub,
                                    modifier = Modifier.size(19.dp),
                                )
                                Text(
                                    text = title,
                                    color = if (isSelected) ChillColors.BrandBlue else ChillColors.TextSub,
                                    fontSize = 11.sp,
                                    fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Medium,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
            }

            val captureLabel = stringResource(R.string.home_tab_quick_capture)
            Surface(
                onClick = onTapQuickCapture,
                shape = CircleShape,
                color = ChillColors.BrandBlue,
                shadowElevation = 6.dp,
                modifier = Modifier
                    .size(58.dp)
                    .semantics { contentDescription = captureLabel },
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.Outlined.Add,
                        contentDescription = captureLabel,
                        tint = Color.White,
                        modifier = Modifier.size(26.dp),
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun QuickCaptureSheet(
    isProMember: Boolean,
    creditBalance: Int?,
    onDismiss: () -> Unit,
    onOpenUpgrade: () -> Unit,
    onReadClipboardText: () -> String,
    onImportLink: (String) -> Unit,
    onStartVoice: () -> Unit,
    onCreateBlankNote: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var showManualLinkField by remember { mutableStateOf(false) }
    var manualLinkText by remember { mutableStateOf("") }
    var linkError by remember { mutableStateOf<String?>(null) }
    val invalidLinkText = stringResource(R.string.quick_capture_sheet_paste_link_invalid)

    val creditColor = when {
        creditBalance == 0 -> Color(0xFFD14343)
        (creditBalance ?: Int.MAX_VALUE) <= 10 -> Color(0xFFD97706)
        else -> ChillColors.TextSub
    }

    fun submitManualLink() {
        val url = extractCreatorMediaUrl(manualLinkText) ?: extractWebUrl(manualLinkText)
        if (url != null) {
            onDismiss()
            onImportLink(url)
        } else {
            linkError = invalidLinkText
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = Color.White,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .imePadding()
                .padding(horizontal = 20.dp)
                .padding(bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    text = stringResource(R.string.quick_capture_sheet_title),
                    color = ChillColors.TextMain,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                )
                if (!isProMember && creditBalance != null) {
                    Row(
                        modifier = Modifier
                            .clip(CircleShape)
                            .clickable {
                                onDismiss()
                                onOpenUpgrade()
                            }
                            .padding(horizontal = 6.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        Icon(
                            imageVector = if (creditBalance == 0) Icons.Outlined.Lock else Icons.Outlined.Bolt,
                            contentDescription = null,
                            tint = creditColor,
                            modifier = Modifier.size(13.dp),
                        )
                        Text(
                            text = if (creditBalance == 0) {
                                stringResource(R.string.sidebar_credits_locked)
                            } else {
                                stringResource(R.string.sidebar_credits_remaining, creditBalance)
                            },
                            color = creditColor,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                }
                Spacer(Modifier.weight(1f))
                TextButton(onClick = onDismiss) {
                    Text(stringResource(R.string.common_close), color = ChillColors.TextSub)
                }
            }

            // 1. Paste Link (Primary Highlight)
            Surface(
                onClick = {
                    val clip = onReadClipboardText()
                    val url = extractCreatorMediaUrl(clip) ?: extractWebUrl(clip)
                    if (url != null) {
                        onDismiss()
                        onImportLink(url)
                    } else {
                        showManualLinkField = true
                        linkError = null
                    }
                },
                shape = RoundedCornerShape(16.dp),
                color = ChillColors.BrandBlue.copy(alpha = 0.08f),
                border = BorderStroke(1.dp, ChillColors.BrandBlue.copy(alpha = 0.18f)),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(42.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(ChillColors.BrandBlue),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Link,
                            contentDescription = null,
                            tint = Color.White,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Text(
                            text = stringResource(R.string.quick_capture_sheet_paste_link_title),
                            color = ChillColors.BrandBlueText,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            text = stringResource(R.string.quick_capture_sheet_paste_link_subtitle),
                            color = ChillColors.TextSub,
                            fontSize = 12.5.sp,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Icon(
                        imageVector = Icons.Outlined.ChevronRight,
                        contentDescription = null,
                        tint = ChillColors.BrandBlue.copy(alpha = 0.7f),
                        modifier = Modifier.size(18.dp),
                    )
                }
            }

            AnimatedVisibility(visible = showManualLinkField) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        OutlinedTextField(
                            value = manualLinkText,
                            onValueChange = {
                                manualLinkText = it
                                linkError = null
                            },
                            placeholder = {
                                Text(
                                    stringResource(R.string.quick_capture_sheet_paste_link_input_placeholder),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(
                                keyboardType = KeyboardType.Uri,
                                imeAction = ImeAction.Go,
                            ),
                            keyboardActions = KeyboardActions(onGo = { submitManualLink() }),
                            shape = RoundedCornerShape(12.dp),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedContainerColor = ChillColors.BackgroundPrimary,
                                unfocusedContainerColor = ChillColors.BackgroundPrimary,
                                focusedBorderColor = ChillColors.BrandBlue,
                                unfocusedBorderColor = ChillColors.BorderSubtle,
                            ),
                            modifier = Modifier.weight(1f),
                        )
                        Button(
                            onClick = ::submitManualLink,
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = ChillColors.BrandBlue),
                            modifier = Modifier.height(52.dp),
                        ) {
                            Text(
                                stringResource(R.string.quick_capture_sheet_paste_link_import_button),
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }
                    linkError?.let { err ->
                        Text(err, color = Color(0xFFD14343), fontSize = 12.sp)
                    }
                }
            }

            // 2. Voice Note
            QuickCaptureOptionRow(
                icon = Icons.Outlined.Mic,
                title = stringResource(R.string.quick_capture_sheet_voice_title),
                subtitle = stringResource(R.string.quick_capture_sheet_voice_subtitle),
                onClick = {
                    onDismiss()
                    onStartVoice()
                },
            )

            // 3. Blank Note
            QuickCaptureOptionRow(
                icon = Icons.Outlined.EditNote,
                title = stringResource(R.string.quick_capture_sheet_blank_title),
                subtitle = stringResource(R.string.quick_capture_sheet_blank_subtitle),
                onClick = {
                    onDismiss()
                    onCreateBlankNote()
                },
            )
        }
    }
}

@Composable
private fun QuickCaptureOptionRow(
    icon: ImageVector,
    title: String,
    subtitle: String,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(16.dp),
        color = ChillColors.BackgroundPrimary,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(42.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color.White)
                    .border(1.dp, ChillColors.BorderSubtle, RoundedCornerShape(12.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = ChillColors.TextMain,
                    modifier = Modifier.size(20.dp),
                )
            }
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = title,
                    color = ChillColors.TextMain,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = subtitle,
                    color = ChillColors.TextSub,
                    fontSize = 12.5.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}
