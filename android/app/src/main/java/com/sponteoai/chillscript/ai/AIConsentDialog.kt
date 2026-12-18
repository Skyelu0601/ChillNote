package com.sponteoai.chillscript.ai

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sponteoai.chillscript.R
import com.sponteoai.chillscript.ui.theme.ChillColors

/** One-to-one presentation of iOS `AIConsentSheet`. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AIConsentDialog(
    prompt: AIConsentPrompt,
    onAccept: () -> Unit,
    onDecline: () -> Unit,
    onOpenPrivacyPolicy: () -> Unit,
) {
    // Kept in signature so caller identity stays aligned with iOS sheet lifecycle.
    @Suppress("UNUSED_EXPRESSION")
    prompt

    ModalBottomSheet(
        onDismissRequest = onDecline,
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
                .clip(RoundedCornerShape(24.dp))
                .background(Color.White.copy(alpha = 0.96f))
                .verticalScroll(rememberScrollState())
                .padding(22.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(ChillColors.BrandBlueSoft)
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.AutoAwesome,
                        contentDescription = null,
                        tint = ChillColors.BrandBlueText,
                        modifier = Modifier.size(13.dp),
                    )
                    Text(
                        text = stringResource(R.string.ai_consent_badge),
                        color = ChillColors.BrandBlueText,
                        fontSize = 12.sp,
                        lineHeight = 16.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }

                Text(
                    text = stringResource(R.string.ai_consent_title),
                    color = ChillColors.TextMain,
                    fontSize = 20.sp,
                    lineHeight = 25.sp,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = stringResource(R.string.ai_consent_subtitle),
                    color = ChillColors.TextSub,
                    fontSize = 14.sp,
                    lineHeight = 20.sp,
                )
            }

            Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                AIConsentPointRow(
                    icon = Icons.Rounded.Mic,
                    iconBackground = ChillColors.BrandBlueSoft,
                    iconTint = ChillColors.BrandBlueText,
                    title = stringResource(R.string.ai_consent_point_on_demand_title),
                    detail = stringResource(R.string.ai_consent_point_on_demand_body),
                )
                AIConsentPointRow(
                    icon = Icons.Rounded.Lock,
                    iconBackground = ChillColors.BrandTealSoft,
                    iconTint = ChillColors.BrandTealText,
                    title = stringResource(R.string.ai_consent_point_processors_title),
                    detail = stringResource(R.string.ai_consent_point_processors_body),
                )
                AIConsentPointRow(
                    icon = Icons.Rounded.VerifiedUser,
                    iconBackground = ChillColors.BrandHoneySoft,
                    iconTint = ChillColors.BrandHoneyText,
                    title = stringResource(R.string.ai_consent_point_no_training_title),
                    detail = stringResource(R.string.ai_consent_point_no_training_body),
                )
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(
                    text = stringResource(R.string.ai_consent_not_now),
                    color = ChillColors.TextMain,
                    fontSize = 15.sp,
                    lineHeight = 20.sp,
                    fontWeight = FontWeight.Medium,
                    textAlign = TextAlign.Center,
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(16.dp))
                        .background(ChillColors.BackgroundPrimary)
                        .border(1.dp, Color.Black.copy(alpha = 0.06f), RoundedCornerShape(16.dp))
                        .clickable(role = Role.Button, onClick = onDecline)
                        .padding(vertical = 13.dp),
                )
                Text(
                    text = stringResource(R.string.ai_consent_agree),
                    color = Color.White,
                    fontSize = 15.sp,
                    lineHeight = 20.sp,
                    fontWeight = FontWeight.SemiBold,
                    textAlign = TextAlign.Center,
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(16.dp))
                        .background(
                            Brush.horizontalGradient(
                                listOf(ChillColors.BrandBlue, ChillColors.BrandBlue.copy(alpha = 0.88f)),
                            ),
                        )
                        .clickable(role = Role.Button, onClick = onAccept)
                        .padding(vertical = 13.dp),
                )
            }

            Text(
                text = stringResource(R.string.ai_consent_privacy_policy),
                color = ChillColors.BrandBlueText,
                fontSize = 12.sp,
                lineHeight = 16.sp,
                fontWeight = FontWeight.Medium,
                textAlign = TextAlign.Center,
                textDecoration = TextDecoration.Underline,
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(role = Role.Button, onClick = onOpenPrivacyPolicy)
                    .padding(vertical = 2.dp),
            )
        }
    }
}

@Composable
private fun AIConsentPointRow(
    icon: ImageVector,
    iconBackground: Color,
    iconTint: Color,
    title: String,
    detail: String,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Box(
            modifier = Modifier
                .padding(top = 2.dp)
                .size(34.dp)
                .clip(RoundedCornerShape(11.dp))
                .background(iconBackground),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = iconTint,
                modifier = Modifier.size(17.dp),
            )
        }
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                text = title,
                color = ChillColors.TextMain,
                fontSize = 14.sp,
                lineHeight = 19.sp,
                fontWeight = FontWeight.SemiBold,
            )
            Text(
                text = detail,
                color = ChillColors.TextSub,
                fontSize = 12.5.sp,
                lineHeight = 18.sp,
            )
        }
    }
}
