package com.sponteoai.chillscript.ui.settings

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.outlined.OpenInNew
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.Videocam
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.sponteoai.chillscript.R
import com.sponteoai.chillscript.ai.AIConsentDialog
import com.sponteoai.chillscript.ai.AIConsentPrompt
import com.sponteoai.chillscript.ai.AIConsentTrigger
import com.sponteoai.chillscript.ui.theme.ChillColors

private data class AndroidDevicePermissionSnapshot(
    val microphoneAllowed: Boolean,
    val cameraAllowed: Boolean,
    val notificationsAllowed: Boolean,
)

private fun readDevicePermissions(context: Context): AndroidDevicePermissionSnapshot {
    val mic = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
        PackageManager.PERMISSION_GRANTED
    val cam = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
        PackageManager.PERMISSION_GRANTED
    val notif = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED &&
            NotificationManagerCompat.from(context).areNotificationsEnabled()
    } else {
        NotificationManagerCompat.from(context).areNotificationsEnabled()
    }
    return AndroidDevicePermissionSnapshot(
        microphoneAllowed = mic,
        cameraAllowed = cam,
        notificationsAllowed = notif,
    )
}

@Composable
fun PermissionsSettingsScreen(
    hasAcceptedAIConsent: Boolean,
    onAcceptAIConsent: () -> Unit,
    onRevokeAIConsent: () -> Unit,
    onOpenPrivacyPolicy: () -> Unit,
    onOpenSystemSettings: () -> Unit,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
) {
    BackHandler(onBack = onBack)

    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var snapshot by remember { mutableStateOf(readDevicePermissions(context)) }
    var showAIConsentDialog by remember { mutableStateOf(false) }

    var pendingRequestedPermission by remember { mutableStateOf<String?>(null) }
    val permissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
    ) { granted ->
        snapshot = readDevicePermissions(context)
        val requested = pendingRequestedPermission
        pendingRequestedPermission = null
        if (!granted && requested != null) {
            onOpenSystemSettings()
        }
    }

    DisposableEffect(lifecycleOwner, context) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                snapshot = readDevicePermissions(context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(ChillColors.BackgroundPrimary)
            .statusBarsPadding(),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(58.dp)
                .padding(horizontal = 24.dp, vertical = 7.dp),
            contentAlignment = Alignment.Center,
        ) {
            IconButton(
                onClick = onBack,
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .size(44.dp),
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                    contentDescription = stringResource(R.string.common_back),
                    tint = ChillColors.TextMain,
                    modifier = Modifier.size(25.dp),
                )
            }
            Text(
                text = stringResource(R.string.settings_permissions_title),
                color = ChillColors.TextMain,
                fontSize = 17.sp,
                fontWeight = FontWeight.Bold,
            )
        }

        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 40.dp),
            verticalArrangement = Arrangement.spacedBy(22.dp),
        ) {
            // Section 1: Data & AI
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        text = stringResource(R.string.settings_permissions_section_data_ai),
                        color = ChillColors.TextSub,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 6.dp),
                    )

                    PermissionsCard {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(36.dp)
                                    .clip(RoundedCornerShape(11.dp))
                                    .background(ChillColors.BrandBlueSoft),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.AutoAwesome,
                                    contentDescription = null,
                                    tint = ChillColors.BrandBlueText,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(2.dp),
                            ) {
                                Text(
                                    text = stringResource(R.string.settings_permissions_ai_data_title),
                                    color = ChillColors.TextMain,
                                    fontSize = 15.sp,
                                    lineHeight = 20.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                Text(
                                    text = stringResource(R.string.settings_permissions_ai_data_subtitle),
                                    color = ChillColors.TextSub,
                                    fontSize = 12.5.sp,
                                    lineHeight = 17.sp,
                                )
                            }
                            Switch(
                                checked = hasAcceptedAIConsent,
                                onCheckedChange = { enabled ->
                                    if (enabled) {
                                        showAIConsentDialog = true
                                    } else {
                                        onRevokeAIConsent()
                                    }
                                },
                                colors = SwitchDefaults.colors(
                                    checkedThumbColor = Color.White,
                                    checkedTrackColor = ChillColors.BrandBlue,
                                ),
                            )
                        }
                    }

                    Text(
                        text = stringResource(R.string.settings_permissions_ai_data_footer),
                        color = ChillColors.TextSub,
                        fontSize = 12.sp,
                        lineHeight = 17.sp,
                        modifier = Modifier.padding(horizontal = 6.dp),
                    )
                }
            }

            // Section 2: Device Permissions
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        text = stringResource(R.string.settings_permissions_section_device),
                        color = ChillColors.TextSub,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 6.dp),
                    )

                    PermissionsCard {
                        DevicePermissionRow(
                            icon = Icons.Rounded.Mic,
                            iconBackground = ChillColors.BrandBlueSoft,
                            iconTint = ChillColors.BrandBlueText,
                            title = stringResource(R.string.settings_permissions_microphone_title),
                            subtitle = stringResource(R.string.settings_permissions_microphone_subtitle),
                            allowed = snapshot.microphoneAllowed,
                            onClick = {
                                if (snapshot.microphoneAllowed) {
                                    onOpenSystemSettings()
                                } else {
                                    pendingRequestedPermission = Manifest.permission.RECORD_AUDIO
                                    permissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                                }
                            },
                        )
                        PermissionsDivider()
                        DevicePermissionRow(
                            icon = Icons.Rounded.Videocam,
                            iconBackground = ChillColors.BrandTealSoft,
                            iconTint = ChillColors.BrandTealText,
                            title = stringResource(R.string.settings_permissions_camera_title),
                            subtitle = stringResource(R.string.settings_permissions_camera_subtitle),
                            allowed = snapshot.cameraAllowed,
                            onClick = {
                                if (snapshot.cameraAllowed) {
                                    onOpenSystemSettings()
                                } else {
                                    pendingRequestedPermission = Manifest.permission.CAMERA
                                    permissionLauncher.launch(Manifest.permission.CAMERA)
                                }
                            },
                        )
                        PermissionsDivider()
                        DevicePermissionRow(
                            icon = Icons.Rounded.Notifications,
                            iconBackground = ChillColors.BrandHoneySoft,
                            iconTint = ChillColors.BrandHoneyText,
                            title = stringResource(R.string.settings_permissions_notifications_title),
                            subtitle = stringResource(R.string.settings_permissions_notifications_subtitle),
                            allowed = snapshot.notificationsAllowed,
                            onClick = {
                                if (!snapshot.notificationsAllowed && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                    pendingRequestedPermission = Manifest.permission.POST_NOTIFICATIONS
                                    permissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                                } else {
                                    onOpenSystemSettings()
                                }
                            },
                        )
                    }

                    Text(
                        text = stringResource(R.string.settings_permissions_device_footer),
                        color = ChillColors.TextSub,
                        fontSize = 12.sp,
                        lineHeight = 17.sp,
                        modifier = Modifier.padding(horizontal = 6.dp),
                    )
                }
            }

            // System Settings shortcut
            item {
                PermissionsCard {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(role = Role.Button, onClick = onOpenSystemSettings)
                            .padding(horizontal = 18.dp, vertical = 15.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.Settings,
                            contentDescription = null,
                            tint = ChillColors.BrandBlueText,
                            modifier = Modifier.size(18.dp),
                        )
                        Text(
                            text = stringResource(R.string.settings_permissions_open_system_settings),
                            color = ChillColors.BrandBlueText,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.weight(1f),
                        )
                        Icon(
                            imageVector = Icons.Outlined.OpenInNew,
                            contentDescription = null,
                            tint = ChillColors.BrandBlueText.copy(alpha = 0.75f),
                            modifier = Modifier.size(16.dp),
                        )
                    }
                }
            }
        }
    }

    if (showAIConsentDialog) {
        AIConsentDialog(
            prompt = remember { AIConsentPrompt(AIConsentTrigger.Settings) },
            onAccept = {
                onAcceptAIConsent()
                showAIConsentDialog = false
            },
            onDecline = { showAIConsentDialog = false },
            onOpenPrivacyPolicy = onOpenPrivacyPolicy,
        )
    }
}

@Composable
private fun PermissionsCard(content: @Composable () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .shadow(
                8.dp,
                RoundedCornerShape(18.dp),
                ambientColor = Color.Black.copy(alpha = 0.04f),
                spotColor = Color.Black.copy(alpha = 0.04f),
            )
            .clip(RoundedCornerShape(18.dp))
            .background(Color.White),
    ) {
        content()
    }
}

@Composable
private fun PermissionsDivider() {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 64.dp)
            .height(1.dp)
            .background(ChillColors.BorderSubtle),
    )
}

@Composable
private fun DevicePermissionRow(
    icon: ImageVector,
    iconBackground: Color,
    iconTint: Color,
    title: String,
    subtitle: String,
    allowed: Boolean,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            modifier = Modifier
                .size(36.dp)
                .clip(RoundedCornerShape(11.dp))
                .background(iconBackground),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = iconTint,
                modifier = Modifier.size(18.dp),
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
                lineHeight = 20.sp,
                fontWeight = FontWeight.SemiBold,
            )
            Text(
                text = subtitle,
                color = ChillColors.TextSub,
                fontSize = 12.5.sp,
                lineHeight = 17.sp,
            )
        }
        Text(
            text = stringResource(
                if (allowed) R.string.settings_permissions_status_allowed
                else R.string.settings_permissions_status_not_allowed,
            ),
            color = if (allowed) ChillColors.BrandTealText else ChillColors.TextSub,
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier
                .clip(CircleShape)
                .background(if (allowed) ChillColors.BrandTealSoft else ChillColors.BackgroundPrimary)
                .padding(horizontal = 9.dp, vertical = 4.dp),
        )
        Icon(
            imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowRight,
            contentDescription = null,
            tint = ChillColors.TextTertiary,
            modifier = Modifier.size(18.dp),
        )
    }
}
