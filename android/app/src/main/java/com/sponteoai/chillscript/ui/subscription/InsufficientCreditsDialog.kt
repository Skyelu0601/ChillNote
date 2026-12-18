package com.sponteoai.chillscript.ui.subscription

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.SmartDisplay
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sponteoai.chillscript.R
import com.sponteoai.chillscript.analytics.ProductAnalytics
import com.sponteoai.chillscript.ui.theme.ChillColors

enum class InsufficientCreditsTrigger(val analyticsValue: String) {
    LinkImport("link_import"),
    Voice("voice"),
    AISkill("ai_skill"),
    General("general"),
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun InsufficientCreditsDialog(
    trigger: InsufficientCreditsTrigger,
    onUpgrade: () -> Unit,
    onDismiss: () -> Unit,
) {
    LaunchedEffect(trigger) {
        ProductAnalytics.capture(
            "credits_upgrade_prompt_viewed",
            mapOf("trigger" to trigger.analyticsValue, "surface" to "main_app"),
        )
    }

    val handleDismiss = {
        ProductAnalytics.capture(
            "credits_upgrade_prompt_dismissed",
            mapOf("trigger" to trigger.analyticsValue, "surface" to "main_app"),
        )
        onDismiss()
    }
    val handleUpgrade = {
        ProductAnalytics.capture(
            "credits_upgrade_prompt_cta_tapped",
            mapOf("trigger" to trigger.analyticsValue, "surface" to "main_app"),
        )
        onUpgrade()
    }

    val heroIcon = when (trigger) {
        InsufficientCreditsTrigger.LinkImport -> Icons.Outlined.SmartDisplay
        InsufficientCreditsTrigger.Voice -> Icons.Outlined.Mic
        InsufficientCreditsTrigger.AISkill -> Icons.Outlined.AutoAwesome
        InsufficientCreditsTrigger.General -> Icons.Outlined.AutoAwesome
    }
    val subtitleRes = when (trigger) {
        InsufficientCreditsTrigger.LinkImport -> R.string.credits_upgrade_subtitle_link_import
        InsufficientCreditsTrigger.Voice -> R.string.credits_upgrade_subtitle_voice
        InsufficientCreditsTrigger.AISkill -> R.string.credits_upgrade_subtitle_ai_skill
        InsufficientCreditsTrigger.General -> R.string.credits_upgrade_subtitle_general
    }

    ModalBottomSheet(
        onDismissRequest = handleDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = Color.Transparent,
        contentColor = ChillColors.TextMain,
        dragHandle = { BottomSheetDefaults.DragHandle(color = ChillColors.TextTertiary) },
        tonalElevation = 0.dp,
    ) {
        Column(
            modifier = Modifier
                .padding(horizontal = 16.dp)
                .navigationBarsPadding()
                .clip(RoundedCornerShape(28.dp))
                .background(Color.White.copy(alpha = 0.97f))
                .border(1.dp, Color.Black.copy(alpha = 0.05f), RoundedCornerShape(28.dp))
                .padding(22.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(46.dp)
                        .clip(CircleShape)
                        .background(
                            Brush.linearGradient(
                                listOf(
                                    ChillColors.BrandBlue.copy(alpha = 0.18f),
                                    ChillColors.BrandBlue.copy(alpha = 0.08f),
                                ),
                            ),
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = heroIcon,
                        contentDescription = null,
                        tint = ChillColors.BrandBlue,
                        modifier = Modifier.size(22.dp),
                    )
                }

                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(ChillColors.BrandBlue.copy(alpha = 0.10f))
                        .padding(horizontal = 11.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Icon(
                        imageVector = Icons.Outlined.AutoAwesome,
                        contentDescription = null,
                        tint = ChillColors.BrandBlueText,
                        modifier = Modifier.size(13.dp),
                    )
                    Text(
                        text = stringResource(R.string.credits_upgrade_badge),
                        color = ChillColors.BrandBlueText,
                        fontSize = 12.sp,
                        lineHeight = 16.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }

                Spacer(Modifier.weight(1f))

                Box(
                    modifier = Modifier
                        .size(32.dp)
                        .clip(CircleShape)
                        .background(Color.Black.copy(alpha = 0.05f))
                        .clickable(
                            role = Role.Button,
                            onClickLabel = stringResource(R.string.common_close),
                            onClick = handleDismiss,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Outlined.Close,
                        contentDescription = stringResource(R.string.common_close),
                        tint = ChillColors.TextSub,
                        modifier = Modifier.size(16.dp),
                    )
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = stringResource(R.string.credits_upgrade_title),
                    color = ChillColors.TextMain,
                    fontSize = 20.sp,
                    lineHeight = 26.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = stringResource(subtitleRes),
                    color = ChillColors.TextSub,
                    fontSize = 15.sp,
                    lineHeight = 21.sp,
                )
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(ChillColors.BrandBlue.copy(alpha = 0.06f))
                    .border(1.dp, ChillColors.BrandBlue.copy(alpha = 0.12f), RoundedCornerShape(18.dp))
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                CreditsPerkRow(
                    icon = Icons.Outlined.SmartDisplay,
                    text = stringResource(R.string.credits_upgrade_perk_transcripts),
                )
                CreditsPerkRow(
                    icon = Icons.Outlined.AutoAwesome,
                    text = stringResource(R.string.credits_upgrade_perk_ai_skills),
                )
                CreditsPerkRow(
                    icon = Icons.Outlined.Mic,
                    text = stringResource(R.string.credits_upgrade_perk_voice),
                )
            }

            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(
                            Brush.horizontalGradient(
                                listOf(ChillColors.BrandBlue, ChillColors.BrandBlue.copy(alpha = 0.86f)),
                            ),
                        )
                        .clickable(role = Role.Button, onClick = handleUpgrade)
                        .padding(vertical = 15.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        imageVector = Icons.Outlined.AutoAwesome,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(17.dp),
                    )
                    Text(
                        text = stringResource(R.string.credits_upgrade_cta_upgrade),
                        color = Color.White,
                        fontSize = 15.sp,
                        lineHeight = 20.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }

                Text(
                    text = stringResource(R.string.credits_upgrade_cta_not_now),
                    color = ChillColors.TextSub,
                    fontSize = 14.sp,
                    lineHeight = 19.sp,
                    fontWeight = FontWeight.Medium,
                    textAlign = TextAlign.Center,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .clickable(role = Role.Button, onClick = handleDismiss)
                        .padding(vertical = 8.dp),
                )
            }
        }
    }
}

@Composable
private fun CreditsPerkRow(
    icon: ImageVector,
    text: String,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(11.dp),
    ) {
        Box(
            modifier = Modifier
                .size(26.dp)
                .clip(CircleShape)
                .background(ChillColors.BrandBlue.copy(alpha = 0.14f)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = ChillColors.BrandBlue,
                modifier = Modifier.size(14.dp),
            )
        }
        Text(
            text = text,
            color = ChillColors.TextMain,
            fontSize = 14.sp,
            lineHeight = 19.sp,
            fontWeight = FontWeight.Medium,
        )
    }
}
