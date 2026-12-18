package com.sponteoai.chillscript

import android.content.Intent
import android.content.ClipboardManager
import android.content.ClipDescription
import android.os.Bundle
import android.os.Build
import android.net.Uri
import android.provider.Settings
import android.Manifest
import android.content.pm.PackageManager
import android.text.format.DateUtils
import android.text.format.Formatter
import android.util.Log
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.BackHandler
import androidx.activity.viewModels
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.NoCredentialException
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.Label
import androidx.compose.material.icons.automirrored.outlined.Undo
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Logout
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.outlined.Restore
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.Stop
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.GraphicEq
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Tab
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalResources
import com.sponteoai.chillscript.auth.AuthState
import com.sponteoai.chillscript.analytics.ProductAnalytics
import com.sponteoai.chillscript.data.local.NoteEntity
import com.sponteoai.chillscript.data.local.NoteTagCrossRef
import com.sponteoai.chillscript.data.local.TagEntity
import com.sponteoai.chillscript.ui.theme.ChillScriptTheme
import com.sponteoai.chillscript.ui.theme.BrandBackground
import com.sponteoai.chillscript.ui.theme.ChillColors
import com.sponteoai.chillscript.billing.BillingProduct
import com.sponteoai.chillscript.billing.BillingUiState
import com.sponteoai.chillscript.billing.PlayBillingManager
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import com.sponteoai.chillscript.voice.VoiceRecorder
import com.sponteoai.chillscript.voice.PendingRecording
import com.sponteoai.chillscript.domain.ChecklistDraft
import com.sponteoai.chillscript.domain.ChecklistDraftItem
import com.sponteoai.chillscript.domain.ChecklistMarkdown
import com.sponteoai.chillscript.domain.MarkdownEditing
import com.sponteoai.chillscript.domain.TagColors
import com.sponteoai.chillscript.domain.TagHierarchy
import com.sponteoai.chillscript.domain.TrashPolicy
import com.sponteoai.chillscript.domain.NoteEditorCloseAction
import com.sponteoai.chillscript.domain.NoteEditorDraftSession
import com.sponteoai.chillscript.domain.sourceMetadata
import com.sponteoai.chillscript.ui.markdown.MarkdownText
import com.sponteoai.chillscript.ui.source.NoteSourceCard
import com.sponteoai.chillscript.ui.home.HomeScreenContent
import com.sponteoai.chillscript.ui.home.HomePrimaryTab
import com.sponteoai.chillscript.ui.home.HomeFirstActionGuideStore
import com.sponteoai.chillscript.ui.home.HomeFirstActionStage
import com.sponteoai.chillscript.ui.home.NotificationInboxScreen
import com.sponteoai.chillscript.following.FollowingApi
import com.sponteoai.chillscript.following.FollowingController
import com.sponteoai.chillscript.ui.editor.EditorScreen
import com.sponteoai.chillscript.ui.editor.IOSNoteWorkspace
import com.sponteoai.chillscript.chillo.ChilloApi
import com.sponteoai.chillscript.chillo.ChilloController
import com.sponteoai.chillscript.chillo.ChilloScreen
import com.sponteoai.chillscript.ui.settings.SettingsContent
import com.sponteoai.chillscript.ui.settings.AboutScreen
import com.sponteoai.chillscript.ui.settings.ExportAllNotesSheet
import com.sponteoai.chillscript.ui.settings.PermissionsSettingsScreen
import com.sponteoai.chillscript.ui.settings.VoiceLanguageSheet
import com.sponteoai.chillscript.onboarding.OnboardingPreferences
import com.sponteoai.chillscript.onboarding.OnboardingScreen
import com.sponteoai.chillscript.ui.auth.LoginScreen
import com.sponteoai.chillscript.ui.subscription.InsufficientCreditsDialog
import com.sponteoai.chillscript.ui.subscription.InsufficientCreditsTrigger
import com.sponteoai.chillscript.ui.subscription.SubscriptionScreen
import com.sponteoai.chillscript.ui.subscription.SubscriptionDebugPreviewPricing
import com.sponteoai.chillscript.ui.subscription.SubscriptionScreenContext
import com.sponteoai.chillscript.ai.AIConsentDialog
import com.sponteoai.chillscript.ai.AISkillApplyMode
import com.sponteoai.chillscript.ai.AISkillTextApplication
import com.sponteoai.chillscript.ai.TextSelection
import com.sponteoai.chillscript.ui.skills.AISkillPreviewDialog
import com.sponteoai.chillscript.ui.skills.AISkillProcessingDialog
import com.sponteoai.chillscript.ui.skills.TranslateTargetDialog
import com.sponteoai.chillscript.ai.AgentRecipe
import com.sponteoai.chillscript.ui.skills.CreatorSkillsLibrary
import com.sponteoai.chillscript.teleprompter.TeleprompterCameraScreen
import com.sponteoai.chillscript.export.NoteExportFormat
import com.sponteoai.chillscript.export.NotesExporter
import com.sponteoai.chillscript.export.NotesExportProgress
import com.sponteoai.chillscript.export.NotesExportStage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.util.Locale
import java.util.UUID
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import com.sponteoai.chillscript.preferences.VoiceLanguageSettings
import com.sponteoai.chillscript.data.remote.extractWebUrl
import com.sponteoai.chillscript.data.remote.extractCreatorMediaUrl
import com.sponteoai.chillscript.data.remote.sourceForUrl
import com.google.android.play.core.review.ReviewManager
import com.google.android.play.core.review.ReviewManagerFactory
import com.sponteoai.chillscript.sync.BackgroundSyncScheduler
import com.sponteoai.chillscript.push.PushContract
import com.sponteoai.chillscript.push.PushDestination
import com.sponteoai.chillscript.push.PushNotificationManager
import com.sponteoai.chillscript.push.ImportNotificationPromptPreferences
import com.sponteoai.chillscript.push.ImportedContentCandidate
import com.sponteoai.chillscript.push.parsePushDestination
import com.sponteoai.chillscript.push.shouldOfferImportNotificationPrompt

class MainActivity : ComponentActivity() {
    private val viewModel: AppViewModel by viewModels()
    private val sharedText = mutableStateOf<String?>(null)
    private val recordRequest = mutableLongStateOf(0L)
    private val weeklyTopicsRequest = mutableLongStateOf(0L)
    private val notificationNoteRequest = mutableStateOf<String?>(null)
    private lateinit var credentialManager: CredentialManager
    private lateinit var billingManager: PlayBillingManager
    private lateinit var onboardingPreferences: OnboardingPreferences
    private lateinit var reviewManager: ReviewManager
    private var foregroundSyncJob: Job? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        // The system starting window already captured the launch theme.
        setTheme(R.style.Theme_ChillScript)
        super.onCreate(savedInstanceState)
        BackgroundSyncScheduler.ensurePeriodic(this)
        credentialManager = CredentialManager.create(this)
        billingManager = PlayBillingManager(
            this,
            viewModel::verifyGooglePlayPurchase,
            viewModel::syncRevenueCatSubscription,
            viewModel::confirmRevenueCatPurchase,
        )
        onboardingPreferences = OnboardingPreferences(this)
        reviewManager = ReviewManagerFactory.create(this)
        billingManager.connect()
        sharedText.value = intent.sharedPlainText()
        if (intent.isRecordRequest()) recordRequest.longValue = System.nanoTime()
        intent.oauthCallback()?.let { callback ->
            intent.data = null
            viewModel.handleOAuthCallback(callback)
        }
        handlePushIntent(intent)
        val showSubscriptionPreview = BuildConfig.DEBUG &&
            intent.getBooleanExtra("chillscript.debug.subscription_preview", false)
        setContent {
            val uiState by viewModel.uiState.collectAsState()
            val notes by viewModel.notes.collectAsState()
            val tags by viewModel.tags.collectAsState()
            val noteTags by viewModel.noteTags.collectAsState()
            val searchResults by viewModel.searchResults.collectAsState()
            val pendingRecordings by viewModel.pendingRecordings.collectAsState()
            val billingState by billingManager.state.collectAsState()
            val aiConsentPrompt by viewModel.aiConsentPrompt.collectAsState()
            val revenueCatUserId = (uiState.authState as? AuthState.SignedIn)?.session?.user?.id
            val migrateLegacyRevenueCatPurchase = uiState.subscriptionTier == "pro"
            LaunchedEffect(revenueCatUserId, migrateLegacyRevenueCatPurchase) {
                billingManager.identify(revenueCatUserId, migrateLegacyRevenueCatPurchase)
            }
            LaunchedEffect(revenueCatUserId) {
                // Cold-start session restoration can finish after onResume.
                if (revenueCatUserId != null &&
                    lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED)
                ) {
                    viewModel.refreshPushRegistration()
                    if (intent.action != Intent.ACTION_SEND) importNewClipboardCreatorLink()
                }
            }
            var pendingReviewRequest by remember { mutableStateOf(false) }
            var subscriptionUiVisible by remember { mutableStateOf(false) }
            LaunchedEffect(Unit) {
                viewModel.reviewRequests.collect { pendingReviewRequest = true }
            }
            val signedInSession = (uiState.authState as? AuthState.SignedIn)?.session
            val canPromptProactiveAIConsent = signedInSession != null &&
                uiState.introPaywallResolved &&
                !uiState.introPaywallRequired &&
                !showSubscriptionPreview &&
                !subscriptionUiVisible
            LaunchedEffect(signedInSession?.user?.id, canPromptProactiveAIConsent) {
                val userId = signedInSession?.user?.id ?: return@LaunchedEffect
                if (canPromptProactiveAIConsent) {
                    viewModel.promptAIConsentProactivelyIfNeeded(userId)
                }
            }
            val canPresentInAppReview = uiState.authState is AuthState.SignedIn &&
                uiState.introPaywallResolved &&
                !uiState.introPaywallRequired &&
                !showSubscriptionPreview &&
                !billingState.purchasing &&
                !billingState.restoring &&
                !subscriptionUiVisible &&
                aiConsentPrompt == null
            LaunchedEffect(pendingReviewRequest, canPresentInAppReview) {
                if (pendingReviewRequest && canPresentInAppReview) {
                    pendingReviewRequest = false
                    launchInAppReview()
                }
            }
            var hasViewedIntro by remember { mutableStateOf(onboardingPreferences.hasViewedIntroOnDevice()) }
            LaunchedEffect(uiState.authState) {
                if (uiState.authState is AuthState.SignedIn && !hasViewedIntro) {
                    onboardingPreferences.setIntroViewedOnDevice()
                    hasViewedIntro = true
                }
            }
            ChillScriptTheme {
                if (showSubscriptionPreview) {
                    SubscriptionScreen(
                        context = SubscriptionScreenContext.OnboardingTrial,
                        isPro = false,
                        subscriptionExpiresAt = null,
                        billingState = billingState,
                        onPurchase = {},
                        onRestore = billingManager::restorePurchases,
                        onRetryProducts = billingManager::connect,
                        onDismiss = ::finish,
                        onOpenUrl = ::openExternalTarget,
                        subscriptionCheck = com.sponteoai.chillscript.billing.SubscriptionCheck.Confirmed,
                        debugPreviewPricing = SubscriptionDebugPreviewPricing(
                            annualPrice = "¥398",
                            annualWeeklyPrice = "¥7.65",
                            weeklyPrice = "¥48",
                            annualTrialDayCount = 7,
                        ),
                    )
                } else when (uiState.authState) {
                    AuthState.Checking -> LoadingScreen()
                    AuthState.SignedOut -> if (hasViewedIntro) {
                        LoginScreen(
                            state = uiState,
                            onGoogleSignIn = ::startGoogleSignIn,
                            onAppleSignIn = ::startAppleSignIn,
                            onSendCode = viewModel::sendCode,
                            onVerifyCode = viewModel::verifyCode,
                            onBackToEmail = viewModel::backToEmail,
                            onClearError = viewModel::clearError,
                            onOpenUrl = ::openExternalTarget,
                        )
                    } else {
                        OnboardingScreen(
                            onFinish = {
                                onboardingPreferences.setIntroViewedOnDevice()
                                hasViewedIntro = true
                            },
                            onLogIn = {
                                onboardingPreferences.setIntroViewedOnDevice()
                                hasViewedIntro = true
                            },
                            loginContent = { onBack, onEmailModeChanged ->
                                LoginScreen(
                                    state = uiState,
                                    onGoogleSignIn = ::startGoogleSignIn,
                                    onAppleSignIn = ::startAppleSignIn,
                                    onSendCode = viewModel::sendCode,
                                    onVerifyCode = viewModel::verifyCode,
                                    onBackToEmail = viewModel::backToEmail,
                                    onClearError = viewModel::clearError,
                                    onOpenUrl = ::openExternalTarget,
                                    onBack = onBack,
                                    isEmbeddedInOnboarding = true,
                                    onEmailModeChanged = onEmailModeChanged,
                                )
                            },
                        )
                    }
                    is AuthState.SignedIn -> if (!uiState.introPaywallResolved) LoadingScreen() else if (uiState.introPaywallRequired) {
                        SubscriptionScreen(
                            context = SubscriptionScreenContext.OnboardingTrial,
                            isPro = false,
                            subscriptionExpiresAt = null,
                            billingState = billingState,
                            isPurchasing = uiState.busy,
                            subscriptionCheck = uiState.subscriptionCheck,
                            onPurchase = { product ->
                                if (viewModel.uiState.value.canPurchaseSubscription) {
                                    viewModel.currentUserId?.let { billingManager.launchPurchase(this, product, it) }
                                } else viewModel.refreshSubscription()
                            },
                            onRestore = billingManager::restorePurchases,
                            onRetryProducts = { billingManager.connect(); viewModel.refreshSubscription() },
                            onDismiss = viewModel::dismissIntroPaywall,
                            onOpenUrl = ::openExternalTarget,
                            onNotificationPermissionGranted = viewModel::refreshPushRegistration,
                        )
                    } else HomeScreen(
                        notes, searchResults, tags, noteTags, pendingRecordings, sharedText.value, uiState, viewModel,
                        onSharedTextConsumed = { sharedText.value = null },
                        recordRequest = recordRequest.longValue,
                        onRecordRequestConsumed = { recordRequest.longValue = 0L },
                        weeklyTopicsRequest = weeklyTopicsRequest.longValue,
                        onWeeklyTopicsRequestConsumed = { weeklyTopicsRequest.longValue = 0L },
                        notificationNoteId = notificationNoteRequest.value,
                        onNotificationNoteConsumed = { notificationNoteRequest.value = null },
                        billingState = billingState,
                        onPurchase = { product ->
                            if (viewModel.uiState.value.canPurchaseSubscription) {
                                viewModel.currentUserId?.let { billingManager.launchPurchase(this, product, it) }
                            } else viewModel.refreshSubscription()
                        },
                        onRestorePurchases = billingManager::restorePurchases,
                        onRetryBilling = { billingManager.connect(); viewModel.refreshSubscription() },
                        onOpenUrl = ::openExternalTarget,
                        onOpenStoreReview = {
                            openExternalTarget("https://play.google.com/store/apps/details?id=com.sponteoai.chillscript")
                        },
                        onSubscriptionUiVisibilityChanged = { subscriptionUiVisible = it },
                    )
                }
                aiConsentPrompt?.let { prompt ->
                    AIConsentDialog(
                        prompt = prompt,
                        onAccept = { viewModel.acceptAIDataConsent(prompt.id) },
                        onDecline = { viewModel.declineAIDataConsent(prompt.id) },
                        onOpenPrivacyPolicy = { openExternalTarget("https://www.chillnoteai.com/privacy") },
                    )
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        sharedText.value = intent.sharedPlainText()
        if (intent.isRecordRequest()) recordRequest.longValue = System.nanoTime()
        intent.oauthCallback()?.let { callback ->
            intent.data = null
            viewModel.handleOAuthCallback(callback)
        }
        handlePushIntent(intent)
    }

    override fun onStart() {
        super.onStart()
        foregroundSyncJob?.cancel()
        foregroundSyncJob = lifecycleScope.launch {
            while (true) {
                // onResume already schedules an immediate network-constrained sync.
                // Poll only while this Activity remains visible so iOS edits arrive
                // promptly without keeping a foreground timer alive in background.
                delay(FOREGROUND_SYNC_INTERVAL_MS)
                viewModel.syncFromForegroundPoll()
            }
        }
    }

    override fun onStop() {
        foregroundSyncJob?.cancel()
        foregroundSyncJob = null
        super.onStop()
    }

    override fun onResume() {
        super.onResume()
        billingManager.showInAppMessages(this)
        viewModel.refreshSubscription()
        BackgroundSyncScheduler.enqueueForegroundSync(this)
        viewModel.consumePendingShareImports()
        viewModel.refreshPushRegistration()
        if (intent.action != Intent.ACTION_SEND) importNewClipboardCreatorLink()
    }

    override fun onDestroy() {
        billingManager.close()
        super.onDestroy()
    }

    private fun handlePushIntent(intent: Intent) {
        val destination = parsePushDestination(
            route = intent.getStringExtra(PushContract.DATA_ROUTE),
            noteId = intent.getStringExtra(PushContract.DATA_NOTE_ID),
        )
        when (destination) {
            PushDestination.WeeklyTopics -> {
                notificationNoteRequest.value = null
                weeklyTopicsRequest.longValue = System.nanoTime()
            }
            is PushDestination.Note -> {
                weeklyTopicsRequest.longValue = 0L
                notificationNoteRequest.value = destination.noteId
            }
            PushDestination.Home -> return
        }
        intent.removeExtra(PushContract.DATA_ROUTE)
        intent.removeExtra(PushContract.DATA_NOTE_ID)
        intent.removeExtra(PushContract.DATA_KIND)
    }

    private fun startGoogleSignIn() {
        lifecycleScope.launch {
            try {
                val option = GetGoogleIdOption.Builder()
                    .setFilterByAuthorizedAccounts(false)
                    .setServerClientId(BuildConfig.GOOGLE_WEB_CLIENT_ID)
                    .build()
                val result = credentialManager.getCredential(
                    context = this@MainActivity,
                    request = GetCredentialRequest.Builder().addCredentialOption(option).build(),
                )
                val credential = result.credential
                if (credential is CustomCredential && credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                    val googleCredential = GoogleIdTokenCredential.createFrom(credential.data)
                    viewModel.signInWithGoogleIdToken(googleCredential.idToken)
                } else {
                    viewModel.reportAuthError(getString(R.string.auth_google_invalid_credential))
                }
            } catch (_: GetCredentialCancellationException) {
                // Closing the Google account chooser is a normal user action, not a login error.
            } catch (_: NoCredentialException) {
                viewModel.reportAuthError(getString(R.string.auth_google_no_account))
            } catch (error: GetCredentialException) {
                Log.w(TAG, "Google credential request failed", error)
                viewModel.reportAuthError(getString(R.string.auth_google_failed))
            } catch (error: Throwable) {
                Log.w(TAG, "Google sign-in failed", error)
                viewModel.reportAuthError(getString(R.string.auth_google_failed))
            }
        }
    }

    private fun startAppleSignIn() {
        val url = runCatching(viewModel::beginAppleOAuth).getOrElse {
            Log.w(TAG, "Could not prepare Apple sign-in", it)
            viewModel.reportAuthError(getString(R.string.auth_apple_failed))
            return
        }
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, url)) }
            .onFailure { viewModel.reportAuthError(getString(R.string.auth_apple_failed)) }
    }

    private fun launchInAppReview() {
        ProductAnalytics.capture("rating_prompt_requested")
        reviewManager.requestReviewFlow().addOnCompleteListener { request ->
            if (request.isSuccessful) {
                reviewManager.launchReviewFlow(this, request.result).addOnCompleteListener {
                    ProductAnalytics.capture("rating_prompt_flow_completed")
                }
            } else {
                Log.w(TAG, "Could not request the in-app review flow", request.exception)
                ProductAnalytics.capture("rating_prompt_request_failed")
            }
        }
    }

    private fun openExternalTarget(target: String) {
        val action = if (target.startsWith("package:")) {
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS
        } else {
            Intent.ACTION_VIEW
        }
        runCatching { startActivity(Intent(action, Uri.parse(target))) }
            .onFailure {
                Log.w(TAG, "No activity can open external target", it)
                Toast.makeText(this, R.string.android_external_link_error, Toast.LENGTH_LONG).show()
            }
    }

    private fun importNewClipboardCreatorLink() {
        if (viewModel.currentUserId == null) return
        val clipboard = getSystemService(ClipboardManager::class.java)
        val description = clipboard.primaryClipDescription ?: return
        if (!description.hasMimeType(ClipDescription.MIMETYPE_TEXT_PLAIN) &&
            !description.hasMimeType(ClipDescription.MIMETYPE_TEXT_HTML)
        ) return
        val text = clipboard.primaryClip?.getItemAt(0)?.coerceToText(this)?.toString()?.trim().orEmpty()
        val url = extractCreatorMediaUrl(text) ?: return
        val fingerprint = "${description.timestamp}:${text.hashCode()}"
        val preferences = getSharedPreferences("clipboard_import", MODE_PRIVATE)
        if (preferences.getString("last_clip", null) == fingerprint) return
        preferences.edit().putString("last_clip", fingerprint).apply()
        sharedText.value = url
    }

    private companion object {
        const val TAG = "MainActivity"
        const val FOREGROUND_SYNC_INTERVAL_MS = 60_000L
    }
}

private fun Intent.sharedPlainText(): String? =
    takeIf { action == Intent.ACTION_SEND && type?.startsWith("text/") == true }
        ?.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()

private fun Intent.oauthCallback(): Uri? = data?.takeIf { uri ->
    (uri.scheme.equals("chillscript", ignoreCase = true) &&
        uri.host.equals("auth-callback", ignoreCase = true)) ||
        (uri.scheme.equals("https", ignoreCase = true) &&
            uri.host.equals("www.chillnoteai.com", ignoreCase = true) &&
            uri.path == "/auth/android/callback")
}

private fun Intent.isRecordRequest(): Boolean =
    action == Intent.ACTION_VIEW && data?.host == "record" && data?.scheme in setOf("chillscript", "chillnote")


private data class AppliedAISkillTransformation(
    val recipe: AgentRecipe,
    val instruction: String?,
    val inputContent: String,
    val sourceContent: String,
    val sourceSelection: TextSelection,
    val mode: AISkillApplyMode,
    val targetNoteId: String?,
)

@Composable
private fun LoadingScreen() = BrandBackground {
    CircularProgressIndicator(
        color = ChillColors.BrandBlue,
        strokeWidth = 4.dp,
        modifier = Modifier.align(Alignment.Center).size(48.dp),
    )
}

private data class NoteChilloDestination(val noteId: String, val title: String?, val controller: ChilloController)

private fun NoteEntity.chilloTitle(text: String = previewPlainText.ifBlank { content }): String? =
    sourceTitle?.trim()?.takeIf { it.isNotEmpty() }
        ?: text.lineSequence().map { it.trim().trimStart('#').trim() }
            .firstOrNull { it.isNotEmpty() }?.take(120)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HomeScreen(
    notes: List<NoteEntity>, searchResults: List<NoteEntity>, tags: List<TagEntity>, noteTags: List<NoteTagCrossRef>,
    pendingRecordings: List<PendingRecording>,
    sharedText: String?, uiState: AppUiState, viewModel: AppViewModel, onOpenUrl: (String) -> Unit,
    onSharedTextConsumed: () -> Unit,
    recordRequest: Long, onRecordRequestConsumed: () -> Unit,
    weeklyTopicsRequest: Long, onWeeklyTopicsRequestConsumed: () -> Unit,
    notificationNoteId: String?, onNotificationNoteConsumed: () -> Unit,
    billingState: BillingUiState, onPurchase: (BillingProduct) -> Unit, onRestorePurchases: () -> Unit,
    onRetryBilling: () -> Unit,
    onOpenStoreReview: () -> Unit,
    onSubscriptionUiVisibilityChanged: (Boolean) -> Unit = {},
) {
    var selectedSection by remember { mutableStateOf("inbox") }
    var selectedTab by remember(viewModel.currentUserId) { mutableStateOf(HomePrimaryTab.LIBRARY) }
    var editorText by remember { mutableStateOf(TextFieldValue("")) }
    var checklistDraft by remember { mutableStateOf<ChecklistDraft?>(null) }
    var undoStack by remember { mutableStateOf<List<TextFieldValue>>(emptyList()) }
    var redoStack by remember { mutableStateOf<List<TextFieldValue>>(emptyList()) }
    var editorOpen by remember { mutableStateOf(false) }
    var editingNote by remember { mutableStateOf<NoteEntity?>(null) }
    var editorWorkspace by remember { mutableStateOf(IOSNoteWorkspace.NOTE) }
    LaunchedEffect(editorOpen) {
        viewModel.setEditorActive(editorOpen)
    }
    DisposableEffect(viewModel) {
        onDispose { viewModel.setEditorActive(false) }
    }
    var searchQuery by remember { mutableStateOf("") }
    var searchVisible by remember { mutableStateOf(false) }
    var selectedTagId by remember { mutableStateOf<String?>(null) }
    var showCreateTag by remember { mutableStateOf(false) }
    var taggingNoteId by remember { mutableStateOf<String?>(null) }
    var isSelectionMode by remember { mutableStateOf(false) }
    var selectedNoteIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var showBatchDeleteConfirmation by remember { mutableStateOf(false) }
    var showEmptyTrashConfirmation by remember { mutableStateOf(false) }
    var pendingPermanentDeleteNote by remember { mutableStateOf<NoteEntity?>(null) }
    var selectedEditorTagIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var editorPersistedContent by remember { mutableStateOf("") }
    var editorDraftSession by remember { mutableStateOf(NoteEditorDraftSession()) }
    var editorTagSelectionTouched by remember { mutableStateOf(false) }
    var showSettings by remember { mutableStateOf(false) }
    var showCreatorSkillsLibrary by remember { mutableStateOf(false) }
    var pendingTranslateRecipe by remember { mutableStateOf<AgentRecipe?>(null) }
    var pendingRecipeInput by remember { mutableStateOf("") }
    var aiSourceText by remember { mutableStateOf<TextFieldValue?>(null) }
    var aiHomeNote by remember { mutableStateOf<NoteEntity?>(null) }

    var teleprompterOpen by remember { mutableStateOf(false) }
    var teleprompterScript by remember { mutableStateOf("") }
    var noteExportFailed by remember { mutableStateOf(false) }
    var showSubscription by remember { mutableStateOf(false) }
    var insufficientCreditsTrigger by remember { mutableStateOf<InsufficientCreditsTrigger?>(null) }
    LaunchedEffect(showSubscription, insufficientCreditsTrigger) {
        onSubscriptionUiVisibilityChanged(showSubscription || insufficientCreditsTrigger != null)
    }
    DisposableEffect(Unit) {
        onDispose { onSubscriptionUiVisibilityChanged(false) }
    }
    var showChillo by remember(viewModel.currentUserId) { mutableStateOf(false) }
    var noteChillo by remember(viewModel.currentUserId) { mutableStateOf<NoteChilloDestination?>(null) }
    val chilloApi = remember(viewModel) { ChilloApi(tokenProvider = viewModel::chilloAccessToken) }
    val chilloController = remember(viewModel.currentUserId) {
        ChilloController(
            api = chilloApi,
            hasAcceptedAppAIConsent = viewModel::hasAcceptedAIConsent,
            ensureAppAIConsent = viewModel::ensureAIConsent,
            onServerConsentAccepted = viewModel::markAIConsentAcceptedFromServer,
        )
    }
    val followingApi = remember(viewModel) {
        FollowingApi(
            tokenProvider = viewModel::chilloAccessToken,
            acceptLanguageProvider = viewModel::currentContentLocaleTag,
        )
    }
    val followingController = remember(viewModel.currentUserId) {
        FollowingController(
            api = followingApi,
            contentLocaleProvider = viewModel::currentContentLocaleTag,
            ensureAIConsent = { viewModel.ensureAIConsent(com.sponteoai.chillscript.ai.AIConsentTrigger.LinkImport) },
        )
    }
    var editorSearchQuery by remember { mutableStateOf("") }
    var creatingEditorNote by remember { mutableStateOf(false) }
    val installedRecipes by viewModel.installedRecipes.collectAsState()
    var appliedAITransformation by remember { mutableStateOf<AppliedAISkillTransformation?>(null) }
    var retryingAITransformation by remember { mutableStateOf<AppliedAISkillTransformation?>(null) }
    val aiSkillState by viewModel.aiSkillState.collectAsState()
    val voiceNoteStates by viewModel.voiceNoteStates.collectAsState()
    val activeVoiceNoteState = editingNote?.id?.let(voiceNoteStates::get)
    val voiceLanguageSettings by viewModel.voiceLanguageSettings.collectAsState()
    val coroutineScope = rememberCoroutineScope()
    LaunchedEffect(viewModel) {
        viewModel.paywallRequests.collect { trigger -> insufficientCreditsTrigger = trigger }
    }
    val context = LocalContext.current
    val signedInUser = (uiState.authState as? AuthState.SignedIn)?.session?.user
    var homeNoteRevealTargetId by remember(signedInUser?.id) { mutableStateOf<String?>(null) }
    LaunchedEffect(viewModel, signedInUser?.id) {
        val userId = signedInUser?.id ?: return@LaunchedEffect
        viewModel.homeNoteRevealEvents.collect { request ->
            if (request.userId == userId) homeNoteRevealTargetId = request.noteId
        }
    }
    val firstActionGuideStore = remember(context) { HomeFirstActionGuideStore(context) }
    var firstActionGuideState by remember(signedInUser?.id) {
        mutableStateOf(firstActionGuideStore.configure(signedInUser?.id, signedInUser?.createdAt))
    }
    var captureFirstActionImport by remember(signedInUser?.id) { mutableStateOf(false) }
    var firstActionImportBaseline by remember(signedInUser?.id) { mutableStateOf<Set<String>>(emptySet()) }
    LaunchedEffect(viewModel, signedInUser?.id) {
        val userId = signedInUser?.id ?: return@LaunchedEffect
        viewModel.pendingShareImportAdoptionEvents.collect { adoption ->
            if (adoption.userId == userId &&
                (firstActionGuideState.stage == HomeFirstActionStage.SharePrompt ||
                    firstActionGuideState.stage == HomeFirstActionStage.AwaitingShare)
            ) {
                firstActionGuideState = firstActionGuideStore.registerImport(
                    userId,
                    firstActionGuideState,
                    adoption.noteId,
                )
            }
        }
    }
    val completeFirstActionAISkillFlow: () -> Unit = {
        val userId = signedInUser?.id
        val noteId = editingNote?.id
        if (userId != null && noteId != null) {
            firstActionGuideState = firstActionGuideStore.markAISkillsFlowDismissed(
                userId,
                firstActionGuideState,
                noteId,
            )
        }
    }
    val importNotificationPromptPreferences = remember(context) {
        ImportNotificationPromptPreferences(context)
    }
    var showImportNotificationPermissionPrompt by remember { mutableStateOf(false) }
    val voiceStartError = stringResource(R.string.voice_error_start)
    val voicePermissionError = stringResource(R.string.voice_error_permission)
    val voiceEmptyError = stringResource(R.string.voice_error_empty)
    val voiceRecorder = remember { VoiceRecorder(context) }
    var isRecording by remember { mutableStateOf(false) }
    var recordingAnalyticsOperationId by remember { mutableStateOf<String?>(null) }
    var recordingAnalyticsStartedAt by remember { mutableStateOf<Long?>(null) }
    val microphonePermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) runCatching {
            voiceRecorder.start(ownerUserId = viewModel.currentUserId)
            isRecording = true
            recordingAnalyticsStartedAt = android.os.SystemClock.elapsedRealtime()
            ProductAnalytics.capture(
                "recording_started",
                mapOf("operation_id" to recordingAnalyticsOperationId.orEmpty(), "entry_point" to "home_voice"),
            )
        }.onFailure {
            ProductAnalytics.capture("recording_blocked", mapOf("error_code" to "recorder_start_failed"))
            viewModel.reportAuthError(voiceStartError)
        }
        else {
            ProductAnalytics.capture("recording_blocked", mapOf("error_code" to "microphone_permission"))
            viewModel.reportAuthError(voicePermissionError)
        }
    }
    val notificationPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) viewModel.refreshPushRegistration()
    }
    val requestPushRegistration = {
        viewModel.currentUserId?.let(importNotificationPromptPreferences::markSeen)
        showImportNotificationPermissionPrompt = false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS,
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            viewModel.refreshPushRegistration()
        }
    }
    val beginVoiceCapture: () -> Unit = {
        if (!isRecording && ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            runCatching {
                voiceRecorder.start(ownerUserId = viewModel.currentUserId)
                isRecording = true
                recordingAnalyticsStartedAt = android.os.SystemClock.elapsedRealtime()
                ProductAnalytics.capture(
                    "recording_started",
                    mapOf("operation_id" to recordingAnalyticsOperationId.orEmpty(), "entry_point" to "home_voice"),
                )
            }.onFailure {
                ProductAnalytics.capture("recording_blocked", mapOf("error_code" to "recorder_start_failed"))
                viewModel.reportAuthError(voiceStartError)
            }
        } else if (!isRecording) microphonePermission.launch(Manifest.permission.RECORD_AUDIO)
    }
    val startVoiceRecording = {
        if (!isRecording) {
            recordingAnalyticsOperationId = UUID.randomUUID().toString()
            ProductAnalytics.capture(
                "recording_requested",
                mapOf("operation_id" to recordingAnalyticsOperationId.orEmpty(), "entry_point" to "home_voice"),
            )
            val operationId = recordingAnalyticsOperationId.orEmpty()
            viewModel.authorizeVoiceRecordingStart(
                onAuthorized = beginVoiceCapture,
                onInsufficientCredits = { insufficientCreditsTrigger = InsufficientCreditsTrigger.Voice },
                onBlocked = { reason ->
                    ProductAnalytics.capture(
                        "recording_blocked",
                        mapOf(
                            "operation_id" to operationId,
                            "entry_point" to "home_voice",
                            "error_code" to reason,
                        ),
                    )
                },
            )
        }
    }
    val activeCaptureTagIds = selectedTagId?.let { setOf(it) }.orEmpty()
    val currentEditorContent: () -> String = {
        checklistDraft?.let { ChecklistMarkdown.serialize(it.notes, it.items) } ?: editorText.text
    }
    val clearEditorState: () -> Unit = {
        appliedAITransformation = null
        retryingAITransformation = null
        aiSourceText = null
        pendingTranslateRecipe = null
        viewModel.dismissCreatorSkillResult()
        editorOpen = false
        editingNote = null
        editorSearchQuery = ""
        noteChillo = null
        editorWorkspace = IOSNoteWorkspace.NOTE
        editorText = TextFieldValue("")
        checklistDraft = null
        selectedEditorTagIds = emptySet()
        editorPersistedContent = ""
        editorDraftSession = NoteEditorDraftSession()
        editorTagSelectionTouched = false
        undoStack = emptyList()
        redoStack = emptyList()
    }
    val openNoteInEditorWithSearch: (NoteEntity, String) -> Unit = { note, searchTerm ->
        appliedAITransformation = null
        retryingAITransformation = null
        aiSourceText = null
        pendingTranslateRecipe = null
        viewModel.dismissCreatorSkillResult()
        val loadedTagIds = noteTags.filter { it.noteId == note.id }.mapTo(mutableSetOf()) { it.tagId }
        selectedSection = if (note.deletedAt != null) "trash" else note.section
        editingNote = note
        editorSearchQuery = searchTerm.trim()
        editorWorkspace = IOSNoteWorkspace.NOTE
        editorText = TextFieldValue(note.content)
        checklistDraft = ChecklistMarkdown.parse(note.content)
        selectedEditorTagIds = loadedTagIds
        editorPersistedContent = currentEditorContent()
        editorDraftSession = NoteEditorDraftSession(note)
        editorTagSelectionTouched = false
        undoStack = emptyList()
        redoStack = emptyList()
        editorOpen = true
    }
    val openNoteInEditor: (NoteEntity) -> Unit = { note ->
        openNoteInEditorWithSearch(note, "")
    }
    val saveAndCloseEditor: () -> Unit = {
        // A source/import may arrive while the editor is open; check the latest metadata.
        val note = editingNote?.let { original -> notes.firstOrNull { it.id == original.id } ?: original }
        val content = currentEditorContent()
        val isVoiceProcessing = activeVoiceNoteState is VoiceNoteState.Processing
        when (editorDraftSession.closeAction(
            note = note,
            currentContent = content,
            persistedContent = editorPersistedContent,
            hasVoiceState = activeVoiceNoteState != null,
            isVoiceProcessing = isVoiceProcessing,
        )) {
            NoteEditorCloseAction.None -> Unit
            NoteEditorCloseAction.DiscardEmptyDraft -> note?.let(viewModel::permanentlyDelete)
            NoteEditorCloseAction.Save -> {
                viewModel.saveNote(note, content)
            }
        }
        clearEditorState()
    }
    val createAndOpenEditorNote: (String) -> Unit = { initialContent ->
        if (!creatingEditorNote) {
            val targetTagIds = activeCaptureTagIds
            if (editorOpen) saveAndCloseEditor()
            creatingEditorNote = true
            viewModel.createNoteForEditing(
                content = initialContent,
                tagIds = targetTagIds.toList(),
            ) { created ->
                creatingEditorNote = false
                if (created != null) {
                    openNoteInEditor(created)
                    editorDraftSession = NoteEditorDraftSession(created, isNewBlankDraft = initialContent.isBlank())
                    // noteTags is a database Flow and may publish one frame after
                    // the note callback, so retain the persisted capture context.
                    selectedEditorTagIds = targetTagIds
                    editorTagSelectionTouched = true
                }
            }
        }
    }
    DisposableEffect(voiceRecorder) { onDispose { voiceRecorder.cancel() } }
    val snackbarHost = remember { SnackbarHostState() }
    LaunchedEffect(uiState.errorMessage) { if (!uiState.errorMessage.isNullOrBlank()) snackbarHost.showSnackbar(uiState.errorMessage) }
    LaunchedEffect(editingNote?.id, activeVoiceNoteState) {
        val completed = activeVoiceNoteState as? VoiceNoteState.Completed ?: return@LaunchedEffect
        if (editorOpen && editorText.text != completed.refinedText) {
            editorText = TextFieldValue(
                completed.refinedText,
                TextRange(completed.refinedText.length),
            )
            checklistDraft = ChecklistMarkdown.parse(completed.refinedText)
            editorPersistedContent = completed.refinedText
        }
    }
    LaunchedEffect(aiSkillState.preview, retryingAITransformation) {
        val preview = aiSkillState.preview ?: return@LaunchedEffect
        val transformation = retryingAITransformation ?: return@LaunchedEffect
        val applied = AISkillTextApplication.apply(
            transformation.sourceContent,
            preview.result,
            transformation.sourceSelection,
            transformation.mode,
        )
        if (transformation.targetNoteId == null) {
            editorText = TextFieldValue(applied, TextRange(applied.length))
            checklistDraft = ChecklistMarkdown.parse(applied)
        } else {
            viewModel.replaceNoteContent(transformation.targetNoteId, applied)
        }
        appliedAITransformation = transformation
        retryingAITransformation = null
        viewModel.dismissCreatorSkillResult()
    }
    LaunchedEffect(aiSkillState.errorMessage) {
        if (aiSkillState.errorMessage != null) retryingAITransformation = null
    }
    LaunchedEffect(sharedText) {
        if (!sharedText.isNullOrBlank()) {
            if (extractWebUrl(sharedText) != null &&
                (firstActionGuideState.stage == HomeFirstActionStage.SharePrompt ||
                    firstActionGuideState.stage == HomeFirstActionStage.AwaitingShare)
            ) {
                firstActionImportBaseline = notes.mapTo(mutableSetOf()) { it.id }
                captureFirstActionImport = true
            }
            viewModel.importSharedText(
                text = sharedText,
                tagIds = activeCaptureTagIds.toList(),
                onPlainText = createAndOpenEditorNote,
                onInsufficientCredits = { insufficientCreditsTrigger = InsufficientCreditsTrigger.LinkImport },
            )
            onSharedTextConsumed()
        }
    }
    LaunchedEffect(
        captureFirstActionImport,
        firstActionGuideState,
        notes.map { listOf(it.id, it.importStatus.orEmpty(), it.sourceUrl.orEmpty()) },
    ) {
        val userId = signedInUser?.id ?: return@LaunchedEffect
        if (firstActionGuideState.stage == HomeFirstActionStage.AwaitingShare &&
            firstActionGuideState.targetNoteId == null
        ) {
            // Version 3 adopted Share Extension imports without notifying the guide.
            // Recover that one-time state from the newest link import created after
            // the prompt acknowledgement, or after account creation for v3 state.
            val recoveryStart = sequenceOf(
                firstActionGuideState.shareAcknowledgedAt,
                signedInUser.createdAt,
            ).mapNotNull { raw -> raw?.let { runCatching { Instant.parse(it) }.getOrNull() } }
                .firstOrNull()
            val recoveredImport = notes.asSequence()
                .filter { it.sourceUrl != null }
                .filter { note ->
                    val createdAt = runCatching { Instant.parse(note.createdAt) }.getOrNull()
                    createdAt != null && recoveryStart != null && !createdAt.isBefore(recoveryStart)
                }
                .maxByOrNull { it.createdAt }
            if (recoveredImport != null) {
                firstActionGuideState = firstActionGuideStore.registerImport(
                    userId,
                    firstActionGuideState,
                    recoveredImport.id,
                )
            }
        }
        if (captureFirstActionImport &&
            (firstActionGuideState.stage == HomeFirstActionStage.SharePrompt ||
                firstActionGuideState.stage == HomeFirstActionStage.AwaitingShare)
        ) {
            val importedNote = notes.asSequence()
                .filter { it.id !in firstActionImportBaseline && it.sourceUrl != null }
                .maxByOrNull { it.createdAt }
            if (importedNote != null) {
                firstActionGuideState = firstActionGuideStore.registerImport(
                    userId,
                    firstActionGuideState,
                    importedNote.id,
                )
                captureFirstActionImport = false
            }
        }
        if (firstActionGuideState.stage == HomeFirstActionStage.WaitingForImport) {
            val target = notes.firstOrNull { it.id == firstActionGuideState.targetNoteId }
            if (target != null) {
                val updated = firstActionGuideStore.updateImport(userId, firstActionGuideState, target.importStatus)
                if (updated.stage == HomeFirstActionStage.OpenImportedNote &&
                    firstActionGuideState.stage != HomeFirstActionStage.OpenImportedNote
                ) {
                    selectedTab = HomePrimaryTab.LIBRARY
                    selectedSection = target.section
                    selectedTagId = null
                    searchVisible = false
                    searchQuery = ""
                    viewModel.updateSearchQuery("")
                }
                firstActionGuideState = updated
            }
        }
        if (firstActionGuideState.stage == HomeFirstActionStage.OpenImportedNote) {
            notes.firstOrNull { it.id == firstActionGuideState.targetNoteId }?.let { target ->
                selectedTab = HomePrimaryTab.LIBRARY
                selectedSection = target.section
                selectedTagId = null
                searchVisible = false
                searchQuery = ""
                viewModel.updateSearchQuery("")
            }
        }
    }
    LaunchedEffect(recordRequest) {
        if (recordRequest != 0L) {
            startVoiceRecording()
            onRecordRequestConsumed()
        }
    }
    LaunchedEffect(weeklyTopicsRequest) {
        if (weeklyTopicsRequest != 0L) {
            showSettings = false
            showChillo = false
            noteChillo = null
            if (editorOpen) saveAndCloseEditor()
            selectedTab = HomePrimaryTab.CHILLO
            onWeeklyTopicsRequestConsumed()
        }
    }
    LaunchedEffect(
        viewModel.currentUserId,
        notes.map { listOf(it.id, it.sourceUrl.orEmpty(), it.createdAt) },
    ) {
        val userId = viewModel.currentUserId ?: return@LaunchedEffect
        showImportNotificationPermissionPrompt = shouldOfferImportNotificationPrompt(
            alreadySeen = importNotificationPromptPreferences.hasSeen(userId),
            firebaseConfigured = PushNotificationManager.isFirebaseConfigured(),
            notificationPermissionGranted = PushNotificationManager.hasNotificationPermission(context),
            candidates = notes.map { ImportedContentCandidate(it.sourceUrl, it.createdAt) },
        )
    }
    val visibleNotes = (if (searchQuery.isBlank()) notes else searchResults).filter { note ->
        val matchesLocation = when {
            selectedSection == "trash" -> note.deletedAt != null
            selectedTagId != null -> note.deletedAt == null
            else -> note.section == selectedSection && note.deletedAt == null
        }
        val noteTagIds = noteTags.filter { it.noteId == note.id }.mapTo(mutableSetOf()) { it.tagId }
        val matchesTag = selectedTagId == null || selectedTagId in noteTagIds
        matchesLocation && matchesTag
    }
    LaunchedEffect(selectedSection, selectedTagId, searchQuery, visibleNotes.map { it.id }) {
        if (selectedSection == "trash") isSelectionMode = false
        selectedNoteIds = selectedNoteIds.intersect(visibleNotes.mapTo(mutableSetOf()) { it.id })
    }
    var notePushSyncRequestedFor by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(notificationNoteId, notes.map { it.id }) {
        val noteId = notificationNoteId ?: return@LaunchedEffect
        val note = notes.firstOrNull { it.id == noteId }
        if (note != null) {
            notePushSyncRequestedFor = null
            showSettings = false
            showChillo = false
            noteChillo = null
            openNoteInEditor(note)
            onNotificationNoteConsumed()
        } else if (notePushSyncRequestedFor != noteId) {
            notePushSyncRequestedFor = noteId
            viewModel.syncForPushDestination()
        }
    }
    if (showImportNotificationPermissionPrompt) {
        val markPromptSeen = {
            viewModel.currentUserId?.let(importNotificationPromptPreferences::markSeen)
            showImportNotificationPermissionPrompt = false
        }
        AlertDialog(
            onDismissRequest = markPromptSeen,
            title = { Text(stringResource(R.string.notification_permission_import_title)) },
            text = { Text(stringResource(R.string.notification_permission_import_message)) },
            confirmButton = {
                TextButton(onClick = requestPushRegistration) {
                    Text(stringResource(R.string.notification_permission_import_enable))
                }
            },
            dismissButton = {
                TextButton(onClick = markPromptSeen) {
                    Text(stringResource(R.string.notification_permission_import_not_now))
                }
            },
        )
    }
    if (showSettings) {
        val hasAcceptedAIConsent by viewModel.hasAcceptedAIConsentState.collectAsState()
        BackHandler { showSettings = false }
        SettingsScreen(
            uiState = uiState,
            notes = notes,
            voiceSettings = voiceLanguageSettings,
            hasAcceptedAIConsent = hasAcceptedAIConsent,
            onAcceptAIConsent = viewModel::acceptAIDataConsentFromSettings,
            onRevokeAIConsent = viewModel::revokeAIDataConsent,
            onBack = { showSettings = false },
            onOpenRecycleBin = {
                showSettings = false
                selectedTab = HomePrimaryTab.LIBRARY
                selectedTagId = null
                selectedSection = "trash"
                isSelectionMode = false
                selectedNoteIds = emptySet()
            },
            onRefreshNotifications = viewModel::refreshNotifications,
            onReadNotification = viewModel::markNotificationRead,
            onSignOut = viewModel::signOut,
            onDeleteAccount = viewModel::deleteAccount,
            onOpenUrl = onOpenUrl,
            billingState = billingState,
            onPurchase = onPurchase,
            onRestorePurchases = onRestorePurchases,
            onRetryBilling = onRetryBilling,
            onUpdateVoice = viewModel::updateVoiceLanguage,
            onOpenStoreReview = onOpenStoreReview,
            onSubscriptionUiVisibilityChanged = onSubscriptionUiVisibilityChanged,
        )
        return
    }
    val scopedChillo = noteChillo
    if (showChillo && (editingNote == null || scopedChillo != null)) {
        ChilloScreen(
            controller = scopedChillo?.controller ?: chilloController,
            onBack = { showChillo = false; noteChillo = null },
            onOpenNote = { id ->
                viewModel.syncForPushDestination()
                val source = viewModel.notes.value.firstOrNull { it.id.equals(id, ignoreCase = true) && it.deletedAt == null }
                if (source != null) {
                    if (scopedChillo != null) showChillo = false
                    if (source.id.equals(editingNote?.id, ignoreCase = true)) editorWorkspace = IOSNoteWorkspace.NOTE
                    else openNoteInEditor(source)
                }
                source != null
            },
            onInsufficientCredits = {
                if (scopedChillo == null) showChillo = false
                insufficientCreditsTrigger = InsufficientCreditsTrigger.AISkill
            },
            contextNoteTitle = { id ->
                scopedChillo?.takeIf { it.noteId.equals(id, ignoreCase = true) }?.title
                    ?: notes.firstOrNull { it.id.equals(id, ignoreCase = true) && it.deletedAt == null }?.chilloTitle()
            },
        )
        if (showSubscription) SubscriptionDialog(
            uiState = uiState,
            billingState = billingState,
            onDismiss = { showSubscription = false },
            onPurchase = onPurchase,
            onRestore = onRestorePurchases,
            onRetryProducts = onRetryBilling,
            onManage = { onOpenUrl("https://play.google.com/store/account/subscriptions?package=com.sponteoai.chillscript") },
            onOpenUrl = onOpenUrl,
        )
        insufficientCreditsTrigger?.let { trigger ->
            InsufficientCreditsDialog(
                trigger = trigger,
                onUpgrade = {
                    insufficientCreditsTrigger = null
                    showSubscription = true
                },
                onDismiss = { insufficientCreditsTrigger = null },
            )
        }
        return
    }
    if (teleprompterOpen) {
        BackHandler { teleprompterOpen = false }
        TeleprompterCameraScreen(initialScript = teleprompterScript, onClose = { teleprompterOpen = false })
        return
    }
    if (showCreatorSkillsLibrary) {
        BackHandler { showCreatorSkillsLibrary = false }
        CreatorSkillsLibrary(
            available = viewModel.availableRecipes,
            installed = installedRecipes,
            isPro = uiState.subscriptionTier.equals("pro", ignoreCase = true),
            onBack = { showCreatorSkillsLibrary = false },
            onToggle = viewModel::toggleRecipe,
            onCreateCustom = { name, prompt -> viewModel.createCustomRecipe(name, prompt) },
            onCreateCustomWithIcon = { name, prompt, icon -> viewModel.createCustomRecipe(name, prompt, icon) },
            onDeleteCustom = viewModel::deleteCustomRecipe,
            onRequestCustomUpgrade = { showSubscription = true },
        )
        if (showSubscription) SubscriptionDialog(
            uiState = uiState,
            billingState = billingState,
            onDismiss = { showSubscription = false },
            onPurchase = onPurchase,
            onRestore = onRestorePurchases,
            onRetryProducts = onRetryBilling,
            onManage = { onOpenUrl("https://play.google.com/store/account/subscriptions?package=com.sponteoai.chillscript") },
            onOpenUrl = onOpenUrl,
        )
        insufficientCreditsTrigger?.let { trigger ->
            InsufficientCreditsDialog(
                trigger = trigger,
                onUpgrade = {
                    insufficientCreditsTrigger = null
                    showSubscription = true
                },
                onDismiss = { insufficientCreditsTrigger = null },
            )
        }
        return
    }
    BackHandler(enabled = isSelectionMode && !editorOpen) {
        isSelectionMode = false
        selectedNoteIds = emptySet()
    }
    val databaseEditorTagIds = editingNote?.let { note ->
        noteTags.filter { it.noteId == note.id }.mapTo(mutableSetOf()) { it.tagId }
    }.orEmpty()
    LaunchedEffect(editorOpen, editingNote?.id, databaseEditorTagIds) {
        if (editorOpen && editingNote != null && !editorTagSelectionTouched) {
            selectedEditorTagIds = databaseEditorTagIds
        }
    }
    LaunchedEffect(
        editorOpen,
        editingNote?.id,
        editorText.text,
        checklistDraft,
        selectedEditorTagIds,
        editorTagSelectionTouched,
    ) {
        val note = editingNote ?: return@LaunchedEffect
        if (!editorOpen || note.deletedAt != null) return@LaunchedEffect
        editorDraftSession.recordContent(currentEditorContent())
        val hasContentChange = currentEditorContent() != editorPersistedContent
        if (!hasContentChange) return@LaunchedEffect
        delay(500)
        val content = currentEditorContent()
        editorPersistedContent = content
        viewModel.saveNote(note, content)
    }
    val closeEditor: () -> Unit = {
        if (scopedChillo == null) {
            saveAndCloseEditor()
        } else {
            val original = notes.firstOrNull { it.id.equals(scopedChillo.noteId, ignoreCase = true) && it.deletedAt == null }
            val current = editingNote
            if (current != null && current.id.equals(scopedChillo.noteId, ignoreCase = true) && original != null) {
                val content = currentEditorContent()
                if (content != editorPersistedContent) {
                    editorPersistedContent = content
                    viewModel.saveNote(current, content)
                }
            } else {
                saveAndCloseEditor()
                original?.let(openNoteInEditor)
            }
            editorWorkspace = IOSNoteWorkspace.CREATE
            noteChillo = scopedChillo
            showChillo = true
        }
    }
    BackHandler(enabled = editorOpen, onBack = closeEditor)
    if (editorOpen) {
        val currentNote = editingNote?.let { original -> notes.firstOrNull { it.id == original.id } ?: original }
        EditorScreen(
            note = editingNote,
            text = editorText,
            selectedTags = tags.filter { it.id in selectedEditorTagIds },
            recipes = installedRecipes,
            canUseAISkills = aiSkillState.processingRecipeId == null && !uiState.busy && activeVoiceNoteState !is VoiceNoteState.Processing,
            canAttachNoteToChillo = currentNote != null && currentNote.deletedAt == null && currentEditorContent().isNotBlank() &&
                (currentNote.importStatus == null || currentNote.importStatus == "completed"),
            canEdit = aiSkillState.processingRecipeId == null && activeVoiceNoteState !is VoiceNoteState.Processing,
            canUndo = undoStack.isNotEmpty(),
            canRedo = redoStack.isNotEmpty(),
            onTextChange = { value ->
                editorDraftSession.recordContent(value.text)
                if (value.text != editorText.text) {
                    undoStack = (undoStack + editorText).takeLast(100)
                    redoStack = emptyList()
                }
                checklistDraft = null
                editorText = value
            },
            onBack = closeEditor,
            onRestore = {
                editingNote?.let(viewModel::restoreNote)
                // A deleted-note snapshot must never be passed through saveNote:
                // doing so can reapply deletedAt after the restore coroutine.
                clearEditorState()
            },
            onAddTopic = {
                taggingNoteId = editingNote?.id
                showCreateTag = taggingNoteId != null
            },
            onExport = {
                editingNote?.let { original ->
                    val currentContent = checklistDraft?.let {
                        ChecklistMarkdown.serialize(it.notes, it.items)
                    } ?: editorText.text
                    runCatching {
                        val file = NotesExporter.exportNote(
                            context,
                            original.copy(content = currentContent),
                            NoteExportFormat.MARKDOWN,
                        )
                        NotesExporter.share(context, file, NoteExportFormat.MARKDOWN.mimeType)
                    }.onFailure { noteExportFailed = true }
                }
            },
            onDelete = {
                editingNote?.let { note ->
                    if (currentEditorContent().isBlank()) viewModel.permanentlyDelete(note)
                    else viewModel.deleteNote(note)
                }
                clearEditorState()
            },
            onOpenSource = onOpenUrl,
            isProMember = uiState.subscriptionTier.equals("pro", ignoreCase = true),
            onResolveImportCredits = {
                editingNote?.let { viewModel.requestLinkImportCreditAction(it.id) }
            },
            onRemoveTag = { tag ->
                editorTagSelectionTouched = true
                selectedEditorTagIds = selectedEditorTagIds - tag.id
                editingNote?.let { note -> viewModel.removeTagFromNote(note.id, tag.id) }
            },
            onSelectRecipe = { recipe ->
                val source = editorText
                val selection = TextSelection(source.selection.start, source.selection.end).normalized(source.text)
                aiSourceText = source
                aiHomeNote = null
                pendingRecipeInput = if (selection.isCollapsed) source.text else source.text.substring(selection.start, selection.end)
                if (recipe.id == "translate") pendingTranslateRecipe = recipe
                else viewModel.runCreatorSkill(
                    recipe,
                    pendingRecipeInput,
                    onFlowEndedWithoutResult = completeFirstActionAISkillFlow,
                )
            },
            onManageSkills = { showCreatorSkillsLibrary = true },
            workspace = editorWorkspace,
            onWorkspaceChange = { editorWorkspace = it },
            onTalkToChillo = {
                val note = currentNote ?: return@EditorScreen
                val content = currentEditorContent()
                val pendingSave = if (content != editorPersistedContent) coroutineScope.async {
                    val saved = runCatchingPreservingCancellation {
                        viewModel.replaceConversationNote(note, content)
                    }.getOrDefault(false)
                    if (saved && editingNote?.id == note.id && currentEditorContent() == content) editorPersistedContent = content
                    saved
                } else null
                val controller = ChilloController(
                    api = chilloApi,
                    contextNoteId = note.id,
                    hasAcceptedAppAIConsent = viewModel::hasAcceptedAIConsent,
                    ensureAppAIConsent = viewModel::ensureAIConsent,
                    onServerConsentAccepted = viewModel::markAIConsentAcceptedFromServer,
                ) { id ->
                    val saved = pendingSave?.await() != false || viewModel.replaceConversationNote(note, content)
                    if (saved && editingNote?.id == note.id && currentEditorContent() == content) editorPersistedContent = content
                    saved && viewModel.syncNoteForChillo(id)
                }
                val title = if (pendingSave == null) note.chilloTitle() else note.chilloTitle(content)
                noteChillo = NoteChilloDestination(note.id, title, controller)
                showChillo = true
            },
            onStartRecording = {
                teleprompterScript = editorText.text
                teleprompterOpen = true
            },
            onBold = {
                val result = MarkdownEditing.toggleBold(editorText.text, editorText.selection.start, editorText.selection.end)
                undoStack = (undoStack + editorText).takeLast(100)
                redoStack = emptyList()
                editorText = TextFieldValue(result.text, TextRange(result.selectionStart, result.selectionEnd))
            },
            onChecklist = {
                val result = MarkdownEditing.toggleChecklist(editorText.text, editorText.selection.start, editorText.selection.end)
                undoStack = (undoStack + editorText).takeLast(100)
                redoStack = emptyList()
                editorText = TextFieldValue(result.text, TextRange(result.selectionStart, result.selectionEnd))
            },
            onUndo = {
                undoStack.lastOrNull()?.let { previous ->
                    redoStack = (redoStack + editorText).takeLast(100)
                    editorText = previous
                    undoStack = undoStack.dropLast(1)
                }
            },
            onRedo = {
                redoStack.lastOrNull()?.let { next ->
                    undoStack = (undoStack + editorText).takeLast(100)
                    editorText = next
                    redoStack = redoStack.dropLast(1)
                }
            },
            voiceNoteState = activeVoiceNoteState,
            onShowOriginalVoiceResult = {
                val noteId = editingNote?.id
                val completed = activeVoiceNoteState as? VoiceNoteState.Completed
                if (noteId != null && completed != null) {
                    undoStack = (undoStack + editorText).takeLast(100)
                    redoStack = emptyList()
                    editorText = TextFieldValue(
                        completed.originalText,
                        TextRange(completed.originalText.length),
                    )
                    checklistDraft = ChecklistMarkdown.parse(completed.originalText)
                    editorPersistedContent = completed.originalText
                    viewModel.restoreOriginalVoiceResult(noteId)
                }
            },
            onDismissVoiceFailure = {
                editingNote?.id?.let(viewModel::dismissVoiceNoteState)
            },
            snackbarHostState = snackbarHost,
            showAIActions = appliedAITransformation?.let { it.targetNoteId == null } == true,
            isAIRetrying = retryingAITransformation != null,
            onAIRetry = {
                appliedAITransformation?.let { transformation ->
                    retryingAITransformation = transformation
                    viewModel.runCreatorSkill(
                        transformation.recipe,
                        transformation.inputContent,
                        transformation.instruction,
                        onFlowEndedWithoutResult = { retryingAITransformation = null },
                    )
                }
            },
            onAIUndo = {
                appliedAITransformation?.let { transformation ->
                    if (transformation.targetNoteId == null) {
                        editorText = TextFieldValue(
                            transformation.sourceContent,
                            TextRange(
                                transformation.sourceSelection.start
                                    .coerceAtMost(transformation.sourceContent.length),
                            ),
                        )
                        checklistDraft = ChecklistMarkdown.parse(transformation.sourceContent)
                    } else {
                        viewModel.replaceNoteContent(
                            transformation.targetNoteId,
                            transformation.sourceContent,
                        )
                    }
                    retryingAITransformation = null
                    appliedAITransformation = null
                }
            },
            onAIDismiss = {
                val content = currentEditorContent()
                editorDraftSession.recordContent(content)
                if (content != editorPersistedContent) {
                    editingNote?.takeIf { it.deletedAt == null }?.let { note ->
                        editorPersistedContent = content
                        viewModel.saveNote(note, content)
                    }
                }
                retryingAITransformation = null
                appliedAITransformation = null
            },
            firstActionGuideState = firstActionGuideState,
            onReviewTranscript = {
                val userId = signedInUser?.id
                val noteId = editingNote?.id
                if (userId != null && noteId != null) {
                    firstActionGuideState = firstActionGuideStore.markTranscriptReviewed(
                        userId,
                        firstActionGuideState,
                        noteId,
                    )
                }
            },
            onOpenCreateTab = {
                val userId = signedInUser?.id
                val noteId = editingNote?.id
                if (userId != null && noteId != null) {
                    firstActionGuideState = firstActionGuideStore.markCreateTabTapped(
                        userId,
                        firstActionGuideState,
                        noteId,
                    )
                }
            },
            onOpenAISkill = {
                val userId = signedInUser?.id
                val noteId = editingNote?.id
                if (userId != null && noteId != null) {
                    firstActionGuideState = firstActionGuideStore.markAISkillsTapped(
                        userId,
                        firstActionGuideState,
                        noteId,
                    )
                }
            },
            onOpenRecordTab = {
                val userId = signedInUser?.id
                val noteId = editingNote?.id
                if (userId != null && noteId != null) {
                    firstActionGuideState = firstActionGuideStore.markRecordTabTapped(
                        userId,
                        firstActionGuideState,
                        noteId,
                    )
                }
            },
            onOpenTeleprompter = {
                val userId = signedInUser?.id
                val noteId = editingNote?.id
                if (userId != null && noteId != null) {
                    firstActionGuideState = firstActionGuideStore.markTeleprompterTapped(
                        userId,
                        firstActionGuideState,
                        noteId,
                    )
                }
            },
            onDismissFirstActionGuide = {
                signedInUser?.id?.let { userId ->
                    firstActionGuideState = firstActionGuideStore.dismiss(userId)
                }
            },
            followingController = followingController,
            signedInUserId = signedInUser?.id,
            onOpenUpgradeForFollow = { showSubscription = true },
            initialSearchQuery = editorSearchQuery,
        )
    } else {
        val headerTitle = when {
            selectedSection == "trash" -> stringResource(R.string.home_section_trash)
            selectedTagId != null -> tags.firstOrNull { it.id == selectedTagId }?.name ?: stringResource(R.string.app_name)
            else -> stringResource(R.string.app_name)
        }
        val accountInitials = remember(signedInUser?.email) {
            signedInUser?.email
                ?.substringBefore('@')
                ?.trim()
                ?.takeIf { it.isNotEmpty() }
                ?.split('.', '_', '-', ' ')
                ?.filter { it.isNotBlank() }
                ?.take(2)
                ?.joinToString("") { it.take(1).uppercase() }
                ?.takeIf { it.isNotEmpty() }
        }
        HomeScreenContent(
            notes = visibleNotes,
            allNotes = notes,
            searchMatchedNotes = searchResults,
            tags = tags,
            noteTags = noteTags,
            selectedTab = selectedTab,
            onSelectTab = { tab -> selectedTab = tab },
            followingController = followingController,
            signedInUserId = signedInUser?.id,
            accountInitials = accountInitials,
            selectedSection = selectedSection,
            selectedTagId = selectedTagId,
            headerTitle = headerTitle,
            showSectionPicker = selectedTagId == null,
            searchVisible = searchVisible,
            searchQuery = searchQuery,
            isSelectionMode = isSelectionMode,
            selectedNoteIds = selectedNoteIds,
            isRecording = isRecording,
            isVoiceProcessing = uiState.voiceProcessing,
            initialNotesSyncing = uiState.initialNotesSyncing,
            hasLoadedNotesAtLeastOnce = uiState.hasLoadedNotesAtLeastOnce,
            pendingRecordings = pendingRecordings,
            subscriptionTier = uiState.subscriptionTier,
            hasBillingIssue = uiState.hasGooglePlayBillingIssue,
            billingReminderUserId = signedInUser?.id,
            billingReminderEnabled = !uiState.subscriptionStatusRefreshing && !uiState.busy &&
                !billingState.purchasing && !billingState.restoring && !showSubscription &&
                !showCreateTag &&
                !showBatchDeleteConfirmation && !showEmptyTrashConfirmation &&
                pendingPermanentDeleteNote == null && !noteExportFailed &&
                !showImportNotificationPermissionPrompt,
            onFixBillingIssue = {
                val sku = uiState.billingIssueProductId?.substringBefore(':')
                val page = if (sku.isNullOrBlank()) {
                    "https://play.google.com/store/account/subscriptions"
                } else {
                    "https://play.google.com/store/account/subscriptions?sku=$sku&package=com.sponteoai.chillscript"
                }
                onOpenUrl(page)
            },
            creditBalance = uiState.creditBalance,
            notifications = uiState.notifications,
            notificationsLoading = uiState.notificationsLoading,
            notificationsFailed = uiState.notificationsFailed,
            onRefreshNotifications = viewModel::refreshNotifications,
            onReadNotification = viewModel::markNotificationRead,
            snackbarHostState = snackbarHost,
            onSelectSection = { section ->
                selectedSection = section
                selectedTagId = null
                isSelectionMode = false
                selectedNoteIds = emptySet()
            },
            onBackToLibrary = {
                selectedTagId = null
                selectedSection = "inbox"
                isSelectionMode = false
                selectedNoteIds = emptySet()
            },
            onToggleSearch = {
                searchVisible = !searchVisible
                if (!searchVisible) {
                    searchQuery = ""
                    viewModel.updateSearchQuery("")
                }
            },
            onSearchQueryChange = { query ->
                searchQuery = query
                viewModel.updateSearchQuery(query)
            },
            onOpenNote = openNoteInEditor,
            onOpenSearchMatch = openNoteInEditorWithSearch,
            onToggleNoteSelection = { note ->
                selectedNoteIds = if (note.id in selectedNoteIds) selectedNoteIds - note.id else selectedNoteIds + note.id
            },
            onEnterSelectionMode = {
                isSelectionMode = true
                selectedNoteIds = emptySet()
            },
            onExitSelectionMode = {
                isSelectionMode = false
                selectedNoteIds = emptySet()
            },
            onSelectAll = {
                selectedNoteIds = if (selectedNoteIds.size == visibleNotes.size) emptySet()
                else visibleNotes.mapTo(mutableSetOf()) { it.id }
            },
            onDeleteSelection = { showBatchDeleteConfirmation = true },
            onPin = viewModel::togglePin,
            onManageTags = { note ->
                taggingNoteId = note.id
                showCreateTag = true
            },
            onMove = { note, section -> viewModel.moveNote(note, section) },
            onDelete = viewModel::deleteNote,
            onRestore = viewModel::restoreNote,
            onPermanentDelete = { note -> pendingPermanentDeleteNote = note },
            onOpenSource = onOpenUrl,
            onEmptyTrash = { showEmptyTrashConfirmation = true },
            onCreateBlankNote = { createAndOpenEditorNote("") },
            onStartVoiceRecording = startVoiceRecording,
            onCancelVoiceRecording = {
                voiceRecorder.cancel()
                isRecording = false
                ProductAnalytics.capture(
                    "recording_cancelled",
                    mapOf("operation_id" to recordingAnalyticsOperationId.orEmpty()),
                )
            },
            onConfirmVoiceRecording = {
                val file = voiceRecorder.stop()
                isRecording = false
                ProductAnalytics.capture(
                    "recording_stopped",
                    mapOf(
                        "operation_id" to recordingAnalyticsOperationId.orEmpty(),
                        "duration_seconds" to ((android.os.SystemClock.elapsedRealtime() - (recordingAnalyticsStartedAt ?: android.os.SystemClock.elapsedRealtime())) / 1_000L),
                    ),
                )
                if (file != null) viewModel.processVoiceRecording(
                    file,
                    activeCaptureTagIds.toList(),
                    onNoteReady = { note ->
                        openNoteInEditor(note)
                        selectedEditorTagIds = activeCaptureTagIds
                        editorTagSelectionTouched = true
                    },
                    analyticsOperationId = recordingAnalyticsOperationId,
                )
                else viewModel.reportAuthError(voiceEmptyError)
            },
            onPasteLink = { onResult ->
                val clipboard = context.getSystemService(ClipboardManager::class.java)
                val text = clipboard.primaryClip?.takeIf { it.itemCount > 0 }
                    ?.getItemAt(0)?.coerceToText(context)?.toString()?.trim().orEmpty()
                val link = extractCreatorMediaUrl(text)
                if (link != null) {
                    onResult(true)
                    if (selectedSection != "inbox") {
                        selectedSection = "inbox"
                        selectedTagId = null
                    }
                    if (firstActionGuideState.stage == HomeFirstActionStage.SharePrompt ||
                        firstActionGuideState.stage == HomeFirstActionStage.AwaitingShare
                    ) {
                        firstActionImportBaseline = notes.mapTo(mutableSetOf()) { it.id }
                        captureFirstActionImport = true
                    }
                    viewModel.importSharedText(
                        text = link,
                        tagIds = activeCaptureTagIds.toList(),
                        onPlainText = createAndOpenEditorNote,
                        onInsufficientCredits = { insufficientCreditsTrigger = InsufficientCreditsTrigger.LinkImport },
                    )
                } else onResult(false)
            },
            onReadClipboardText = {
                val clipboard = context.getSystemService(ClipboardManager::class.java)
                clipboard.primaryClip?.takeIf { it.itemCount > 0 }
                    ?.getItemAt(0)?.coerceToText(context)?.toString()?.trim().orEmpty()
            },
            onImportLink = { link ->
                if (selectedSection != "inbox") {
                    selectedSection = "inbox"
                    selectedTagId = null
                }
                if (firstActionGuideState.stage == HomeFirstActionStage.SharePrompt ||
                    firstActionGuideState.stage == HomeFirstActionStage.AwaitingShare
                ) {
                    firstActionImportBaseline = notes.mapTo(mutableSetOf()) { it.id }
                    captureFirstActionImport = true
                }
                viewModel.importSharedText(
                    text = link,
                    tagIds = activeCaptureTagIds.toList(),
                    onPlainText = createAndOpenEditorNote,
                    onInsufficientCredits = { insufficientCreditsTrigger = InsufficientCreditsTrigger.LinkImport },
                )
            },
            onNotesImportedFromFollowing = {
                coroutineScope.launch { viewModel.syncForPushDestination() }
            },
            onOpenSubscription = { showSubscription = true },
            onResolveImportCredits = { viewModel.requestLinkImportCreditAction(it.id) },
            onOpenChillo = { selectedTab = HomePrimaryTab.CHILLO },
            chilloTabContent = { bottomBarPadding, onComposerFocusChange ->
                ChilloScreen(
                    controller = chilloController,
                    onBack = { selectedTab = HomePrimaryTab.LIBRARY },
                    onOpenNote = { id ->
                        viewModel.syncForPushDestination()
                        val source = viewModel.notes.value.firstOrNull { it.id.equals(id, ignoreCase = true) && it.deletedAt == null }
                        if (source != null) {
                            openNoteInEditor(source)
                        }
                        source != null
                    },
                    onInsufficientCredits = {
                        insufficientCreditsTrigger = InsufficientCreditsTrigger.AISkill
                    },
                    contextNoteTitle = { id ->
                        notes.firstOrNull { it.id.equals(id, ignoreCase = true) && it.deletedAt == null }?.chilloTitle()
                    },
                    showsBackButton = false,
                    bottomBarPadding = bottomBarPadding,
                    onComposerFocusChange = onComposerFocusChange,
                )
            },
            onRetryPendingRecording = { recording, onOutcome ->
                viewModel.retryPendingRecording(recording, onOutcome = onOutcome)
            },
            onDeletePendingRecording = viewModel::deletePendingRecording,
            onOpenSettings = { showSettings = true },
            onSelectTag = { tag ->
                selectedTagId = tag.id
                selectedSection = "inbox"
                isSelectionMode = false
                selectedNoteIds = emptySet()
            },
            onRenameTag = { tag, name, colorHex ->
                viewModel.updateTag(tag, name, colorHex, null)
            },
            onDeleteTag = { tag ->
                if (selectedTagId == tag.id) {
                    selectedTagId = null
                    selectedSection = "inbox"
                }
                viewModel.deleteTag(tag)
            },
            firstActionGuideState = firstActionGuideState,
            onDismissFirstActionGuide = {
                signedInUser?.id?.let { userId ->
                    firstActionGuideState = firstActionGuideStore.dismiss(userId)
                }
                captureFirstActionImport = false
            },
            onOpenFirstActionTarget = {
                signedInUser?.id?.let { userId ->
                    firstActionGuideState.targetNoteId?.let { noteId ->
                        firstActionGuideState = firstActionGuideStore.markImportedNoteOpened(
                            userId,
                            firstActionGuideState,
                            noteId,
                        )
                    }
                }
            },
            noteRevealTargetId = homeNoteRevealTargetId,
            onNoteRevealed = { noteId ->
                if (homeNoteRevealTargetId == noteId) homeNoteRevealTargetId = null
            },
        )
    }
    if (showCreateTag) {
        val targetNoteId = taggingNoteId
        val attachedTagIds = remember(targetNoteId, noteTags, editingNote?.id, selectedEditorTagIds) {
            when {
                targetNoteId == null -> emptySet()
                editingNote?.id == targetNoteId -> selectedEditorTagIds
                else -> noteTags.filter { it.noteId == targetNoteId }.mapTo(mutableSetOf()) { it.tagId }
            }
        }
        AddTopicDialog(
            tags = tags,
            selectedTagIds = attachedTagIds,
            onDismiss = {
                showCreateTag = false
                taggingNoteId = null
            },
            onToggleExistingTag = targetNoteId?.let { noteId ->
                { tag, isAttached ->
                    if (isAttached) {
                        viewModel.removeTagFromNote(noteId, tag.id)
                        if (editingNote?.id == noteId) {
                            editorTagSelectionTouched = true
                            selectedEditorTagIds = selectedEditorTagIds - tag.id
                        }
                    } else {
                        viewModel.addTagToNotes(setOf(noteId), tag)
                        if (editingNote?.id == noteId) {
                            editorTagSelectionTouched = true
                            selectedEditorTagIds = selectedEditorTagIds + tag.id
                        }
                    }
                }
            },
            onSave = { name, colorHex ->
                if (targetNoteId == null) {
                    viewModel.createTag(name, colorHex, null)
                } else {
                    viewModel.addTagToNote(targetNoteId, name, colorHex, null) { attachedTag ->
                        if (editingNote?.id == targetNoteId) {
                            editorTagSelectionTouched = true
                            selectedEditorTagIds = selectedEditorTagIds + attachedTag.id
                        }
                    }
                }
                showCreateTag = false
                taggingNoteId = null
            },
        )
    }
    if (showBatchDeleteConfirmation) AlertDialog(
        onDismissRequest = { showBatchDeleteConfirmation = false },
        title = { Text(stringResource(R.string.home_batch_delete_title)) },
        text = { Text(pluralStringResource(R.plurals.home_batch_delete_message, selectedNoteIds.size, selectedNoteIds.size)) },
        confirmButton = { TextButton(onClick = {
            viewModel.deleteNotes(selectedNoteIds)
            showBatchDeleteConfirmation = false
            isSelectionMode = false
            selectedNoteIds = emptySet()
        }) { Text(stringResource(R.string.home_batch_delete_action), color = MaterialTheme.colorScheme.error) } },
        dismissButton = { TextButton(onClick = { showBatchDeleteConfirmation = false }) { Text(stringResource(R.string.common_cancel)) } },
    )
    if (showEmptyTrashConfirmation) AlertDialog(
        onDismissRequest = { showEmptyTrashConfirmation = false },
        title = { Text(stringResource(R.string.trash_empty_confirm_title)) },
        text = { Text(stringResource(R.string.trash_empty_confirm_message)) },
        confirmButton = { TextButton(onClick = {
            showEmptyTrashConfirmation = false
            viewModel.emptyTrash()
        }) { Text(stringResource(R.string.trash_empty_action), color = MaterialTheme.colorScheme.error) } },
        dismissButton = { TextButton(onClick = { showEmptyTrashConfirmation = false }) { Text(stringResource(R.string.common_cancel)) } },
    )
    pendingPermanentDeleteNote?.let { note ->
        AlertDialog(
            onDismissRequest = { pendingPermanentDeleteNote = null },
            title = { Text(stringResource(R.string.trash_delete_permanently_confirm_title)) },
            text = { Text(stringResource(R.string.trash_delete_permanently_confirm_message)) },
            confirmButton = { TextButton(onClick = {
                pendingPermanentDeleteNote = null
                viewModel.permanentlyDelete(note)
            }) { Text(stringResource(R.string.trash_delete_permanently), color = MaterialTheme.colorScheme.error) } },
            dismissButton = { TextButton(onClick = { pendingPermanentDeleteNote = null }) { Text(stringResource(R.string.common_cancel)) } },
        )
    }
    pendingTranslateRecipe?.let { recipe ->
        TranslateTargetDialog(
            onDismiss = {
                pendingTranslateRecipe = null
                completeFirstActionAISkillFlow()
            },
            onRun = { language ->
                pendingTranslateRecipe = null
                viewModel.runCreatorSkill(
                    recipe,
                    pendingRecipeInput,
                    language,
                    onFlowEndedWithoutResult = completeFirstActionAISkillFlow,
                )
            },
        )
    }
    aiSkillState.processingRecipeId?.let { recipeId ->
        viewModel.availableRecipes.firstOrNull { it.id == recipeId }?.let {
            AISkillProcessingDialog(
                recipe = it,
                onCancel = {
                    viewModel.dismissCreatorSkillResult()
                    retryingAITransformation = null
                },
            )
        }
    }
    aiSkillState.preview?.takeIf { retryingAITransformation == null }?.let { preview ->
        val source = aiSourceText
        val homeNote = aiHomeNote
        val sourceContent = source?.text ?: homeNote?.content.orEmpty()
        val sourceSelection = source?.let { TextSelection(it.selection.start, it.selection.end).normalized(it.text) }
            ?: TextSelection(sourceContent.length, sourceContent.length)
        AISkillPreviewDialog(
            recipe = preview.recipe,
            result = preview.result,
            selection = sourceSelection,
            showsFirstActionHint = source != null && editingNote?.id == firstActionGuideState.targetNoteId &&
                firstActionGuideState.stage == HomeFirstActionStage.WaitingForAISkillsDismissal,
            modes = if (homeNote == null) AISkillTextApplication.availableModes(sourceSelection)
                else listOf(AISkillApplyMode.APPEND_TO_END, AISkillApplyMode.REPLACE_ALL),
            onDismiss = {
                viewModel.dismissCreatorSkillResult(); aiSourceText = null; aiHomeNote = null
                completeFirstActionAISkillFlow()
            },
            onApply = { mode ->
                val applied = AISkillTextApplication.apply(sourceContent, preview.result, sourceSelection, mode)
                val inputContent = if (sourceSelection.isCollapsed) sourceContent
                    else sourceContent.substring(sourceSelection.start, sourceSelection.end)
                appliedAITransformation = AppliedAISkillTransformation(
                    recipe = preview.recipe,
                    instruction = preview.instruction,
                    inputContent = inputContent,
                    sourceContent = sourceContent,
                    sourceSelection = sourceSelection,
                    mode = mode,
                    targetNoteId = homeNote?.id,
                )
                if (source != null) {
                    undoStack = (undoStack + editorText).takeLast(100)
                    redoStack = emptyList()
                    editorText = TextFieldValue(applied, TextRange(applied.length))
                    checklistDraft = ChecklistMarkdown.parse(applied)
                    editorWorkspace = IOSNoteWorkspace.NOTE
                } else if (homeNote != null) {
                    viewModel.replaceNoteContent(homeNote.id, applied)
                }
                val skillProperties = mapOf(
                    "run_id" to preview.analyticsRunId,
                    "skill_key" to if (preview.recipe.isCustom) "custom" else preview.recipe.id,
                    "skill_origin" to if (preview.recipe.isCustom) "custom" else "built_in",
                    "action" to mode.name.lowercase(Locale.ROOT),
                )
                ProductAnalytics.capture("skill_result_used", skillProperties)
                ProductAnalytics.captureCreationCompleted(
                    operationId = preview.analyticsRunId,
                    type = "ai_applied",
                    entryPoint = if (homeNote == null) "editor" else "note_picker",
                    properties = skillProperties,
                )
                viewModel.dismissCreatorSkillResult(); aiSourceText = null; aiHomeNote = null
                completeFirstActionAISkillFlow()
            },
        )
    }
    aiSkillState.errorMessage?.let { message ->
        AlertDialog(
            onDismissRequest = {
                viewModel.dismissCreatorSkillResult()
                completeFirstActionAISkillFlow()
            },
            title = { Text(stringResource(R.string.ai_skill_error_title)) },
            text = { Text(message) },
            confirmButton = { TextButton(onClick = {
                viewModel.dismissCreatorSkillResult()
                completeFirstActionAISkillFlow()
            }) { Text(stringResource(R.string.common_close)) } },
        )
    }
    if (noteExportFailed) AlertDialog(
        onDismissRequest = { noteExportFailed = false },
        title = { Text(stringResource(R.string.note_export_failed_title)) },
        text = { Text(stringResource(R.string.note_export_failed_message)) },
        confirmButton = {
            TextButton(onClick = { noteExportFailed = false }) {
                Text(stringResource(R.string.common_ok))
            }
        },
    )
    if (showSubscription) SubscriptionDialog(
        uiState = uiState,
        billingState = billingState,
        onDismiss = { showSubscription = false },
        onPurchase = onPurchase,
        onRestore = onRestorePurchases,
        onRetryProducts = onRetryBilling,
        onManage = { onOpenUrl("https://play.google.com/store/account/subscriptions?package=com.sponteoai.chillscript") },
        onOpenUrl = onOpenUrl,
    )
    insufficientCreditsTrigger?.let { trigger ->
        InsufficientCreditsDialog(
            trigger = trigger,
            onUpgrade = {
                insufficientCreditsTrigger = null
                showSubscription = true
            },
            onDismiss = { insufficientCreditsTrigger = null },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SettingsScreen(
    uiState: AppUiState,
    notes: List<NoteEntity>,
    voiceSettings: VoiceLanguageSettings,
    hasAcceptedAIConsent: Boolean,
    onAcceptAIConsent: () -> Unit,
    onRevokeAIConsent: () -> Unit,
    onBack: () -> Unit,
    onOpenRecycleBin: () -> Unit,
    onRefreshNotifications: () -> Unit,
    onReadNotification: (String) -> Unit,
    onSignOut: () -> Unit,
    onDeleteAccount: () -> Unit,
    onOpenUrl: (String) -> Unit,
    billingState: BillingUiState,
    onPurchase: (BillingProduct) -> Unit,
    onRestorePurchases: () -> Unit,
    onRetryBilling: () -> Unit,
    onUpdateVoice: (String, String) -> Unit,
    onOpenStoreReview: () -> Unit,
    onSubscriptionUiVisibilityChanged: (Boolean) -> Unit = {},
) {
    var confirmDelete by remember { mutableStateOf(false) }
    var deleteInProgress by remember { mutableStateOf(false) }
    var deleteStarted by remember { mutableStateOf(false) }
    var showDeleteError by remember { mutableStateOf(false) }
    var confirmSignOut by remember { mutableStateOf(false) }
    var showSubscription by remember { mutableStateOf(false) }
    var showNotifications by remember { mutableStateOf(false) }
    var showPermissions by remember { mutableStateOf(false) }
    val visibleNotifications = uiState.notifications.filter {
        uiState.subscriptionTier != "pro" || it.kind != "welcome_credits"
    }
    if (showNotifications) {
        NotificationInboxScreen(
            notifications = visibleNotifications,
            loading = uiState.notificationsLoading,
            failed = uiState.notificationsFailed,
            onBack = { showNotifications = false },
            onRefresh = onRefreshNotifications,
            onRead = onReadNotification,
        )
        return
    }
    if (showPermissions) {
        PermissionsSettingsScreen(
            hasAcceptedAIConsent = hasAcceptedAIConsent,
            onAcceptAIConsent = onAcceptAIConsent,
            onRevokeAIConsent = onRevokeAIConsent,
            onOpenPrivacyPolicy = { onOpenUrl("https://www.chillnoteai.com/privacy") },
            onOpenSystemSettings = { onOpenUrl("package:com.sponteoai.chillscript") },
            onBack = { showPermissions = false },
        )
        return
    }
    LaunchedEffect(showSubscription) {
        onSubscriptionUiVisibilityChanged(showSubscription)
    }
    DisposableEffect(Unit) {
        onDispose { onSubscriptionUiVisibilityChanged(false) }
    }
    var exportError by remember { mutableStateOf<String?>(null) }
    var exporting by remember { mutableStateOf(false) }
    var exportProgress by remember { mutableStateOf<NotesExportProgress?>(null) }
    var exportStatusMessage by remember { mutableStateOf<String?>(null) }
    var exportJob by remember { mutableStateOf<Job?>(null) }
    var showExportSheet by remember { mutableStateOf(false) }
    var showVoiceSettings by remember { mutableStateOf(false) }
    var showAbout by remember { mutableStateOf(false) }
    val context = LocalContext.current
    val resources = LocalResources.current
    val scope = rememberCoroutineScope()
    val noNotesMessage = stringResource(R.string.settings_export_no_notes)
    val exportFailedMessage = stringResource(R.string.settings_export_failed)
    val accountEmail = (uiState.authState as? AuthState.SignedIn)?.session?.user?.email
        ?.takeIf { it.isNotBlank() } ?: stringResource(R.string.settings_unknown_email)
    LaunchedEffect(deleteInProgress, uiState.busy, uiState.errorMessage) {
        if (!deleteInProgress) return@LaunchedEffect
        if (uiState.busy) {
            deleteStarted = true
        } else if (deleteStarted && uiState.authState is AuthState.SignedIn) {
            deleteInProgress = false
            deleteStarted = false
            showDeleteError = true
        }
    }
    val displayLocale = LocalConfiguration.current.locales[0]
    val voiceLanguageSummary = if (voiceSettings.mode == "auto") {
        stringResource(R.string.settings_voice_auto)
    } else {
        voiceSettings.languageHint
            .takeIf { it.isNotBlank() }
            ?.let { Locale.forLanguageTag(it).getDisplayName(displayLocale) }
            ?.takeIf { it.isNotBlank() }
            ?: stringResource(R.string.settings_voice_not_set)
    }
    val startExport: () -> Unit = {
        val active = notes.filter { it.deletedAt == null }
        if (active.isEmpty()) {
            exportError = noNotesMessage
        } else {
            scope.launch {
                exportJob?.cancel()
                exporting = true
                exportStatusMessage = null
                exportProgress = NotesExportProgress(NotesExportStage.PREPARING, 0, active.size)
                exportJob = kotlinx.coroutines.currentCoroutineContext()[Job]
                try {
                    val file = withContext(Dispatchers.IO) {
                        NotesExporter.exportAll(context, active) { progress ->
                            withContext(Dispatchers.Main.immediate) { exportProgress = progress }
                        }
                    }
                    exportProgress = NotesExportProgress(NotesExportStage.FINISHING, active.size, active.size)
                    exportStatusMessage = resources.getString(
                        R.string.export_success_summary,
                        active.size,
                        Formatter.formatFileSize(context, file.length()),
                    )
                    NotesExporter.share(context, file, "application/zip")
                } catch (_: CancellationException) {
                    exportStatusMessage = resources.getString(R.string.export_progress_cancelled)
                } catch (_: Throwable) {
                    exportError = exportFailedMessage
                } finally {
                    exporting = false
                    exportJob = null
                }
            }
        }
    }

    SettingsContent(
        accountEmail = accountEmail,
        isPro = uiState.subscriptionTier == "pro",
        creditBalance = uiState.creditBalance,
        hasUnreadNotifications = visibleNotifications.any { it.readAt == null },
        voiceLanguageSummary = voiceLanguageSummary,
        busy = uiState.busy || deleteInProgress,
        exporting = exporting,
        onBack = onBack,
        onSubscription = { showSubscription = true },
        onNotifications = { showNotifications = true },
        onRecycleBin = onOpenRecycleBin,
        onExport = { showExportSheet = true },
        onVoiceLanguage = { showVoiceSettings = true },
        onPermissions = { showPermissions = true },
        onFeedback = { onOpenUrl("mailto:skye@sponteoai.com?subject=ChillScript%20Feedback") },
        onRate = onOpenStoreReview,
        onPrivacy = { onOpenUrl("https://www.chillnoteai.com/privacy") },
        onAgreement = { onOpenUrl("https://www.chillnoteai.com/terms") },
        onAbout = { showAbout = true },
        onDeleteAccount = { confirmDelete = true },
        onSignOut = { confirmSignOut = true },
    )
    if (confirmDelete) AlertDialog(
        onDismissRequest = { confirmDelete = false },
        title = { Text(stringResource(R.string.settings_delete_account_confirm_title)) },
        text = { Text(stringResource(R.string.settings_delete_account_confirm_message)) },
        confirmButton = { TextButton(onClick = {
            confirmDelete = false
            deleteInProgress = true
            deleteStarted = false
            onDeleteAccount()
        }) {
            Text(stringResource(R.string.common_delete), color = MaterialTheme.colorScheme.error)
        } },
        dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text(stringResource(R.string.common_cancel)) } },
    )
    if (confirmSignOut) AlertDialog(
        onDismissRequest = { confirmSignOut = false },
        title = { Text(stringResource(R.string.auth_logout)) },
        text = { Text(stringResource(R.string.settings_sign_out_confirm_message)) },
        confirmButton = { TextButton(onClick = { confirmSignOut = false; onSignOut() }) {
            Text(stringResource(R.string.auth_logout), color = MaterialTheme.colorScheme.error)
        } },
        dismissButton = { TextButton(onClick = { confirmSignOut = false }) { Text(stringResource(R.string.common_cancel)) } },
    )
    if (deleteInProgress) AlertDialog(
        onDismissRequest = {},
        title = { Text(stringResource(R.string.settings_delete_account_deleting_title)) },
        text = {
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                CircularProgressIndicator(Modifier.size(24.dp))
                Text(stringResource(R.string.settings_delete_account_deleting_message))
            }
        },
        confirmButton = {},
    )
    if (showDeleteError) AlertDialog(
        onDismissRequest = { showDeleteError = false },
        title = { Text(stringResource(R.string.settings_delete_account_failed_title)) },
        text = { Text(stringResource(R.string.settings_delete_account_failed_message)) },
        confirmButton = {
            TextButton(onClick = { showDeleteError = false }) { Text(stringResource(R.string.common_close)) }
        },
    )
    if (showExportSheet) IOSLargeModalSheet(
        onDismiss = { if (!exporting) showExportSheet = false },
        dismissEnabled = !exporting,
    ) {
        ExportAllNotesSheet(
            noteCount = notes.count { it.deletedAt == null },
            exporting = exporting,
            progress = exportProgress,
            statusMessage = exportStatusMessage,
            onStart = startExport,
            onCancel = { exportJob?.cancel() },
            onClose = { if (!exporting) showExportSheet = false },
            applyTopInset = false,
        )
    }
    if (showSubscription) SubscriptionDialog(
        uiState = uiState,
        billingState = billingState,
        onDismiss = { showSubscription = false },
        onPurchase = onPurchase,
        onRestore = onRestorePurchases,
        onRetryProducts = onRetryBilling,
        onManage = { onOpenUrl("https://play.google.com/store/account/subscriptions?package=com.sponteoai.chillscript") },
        onOpenUrl = onOpenUrl,
        context = SubscriptionScreenContext.Settings,
    )
    exportError?.let { message ->
        AlertDialog(
            onDismissRequest = { exportError = null },
            title = { Text(stringResource(R.string.settings_export_failed_title)) },
            text = { Text(message) },
            confirmButton = {
                TextButton(onClick = {
                    exportError = null
                    startExport()
                }) { Text(stringResource(R.string.common_retry)) }
            },
            dismissButton = {
                TextButton(onClick = { exportError = null }) {
                    Text(stringResource(R.string.common_cancel))
                }
            },
        )
    }
    if (showVoiceSettings) IOSLargeModalSheet(onDismiss = { showVoiceSettings = false }) {
        VoiceLanguageSheet(
            settings = voiceSettings,
            onUpdate = onUpdateVoice,
            onClose = { showVoiceSettings = false },
            applyTopInset = false,
        )
    }
    if (showAbout) IOSLargeModalSheet(onDismiss = { showAbout = false }) {
        AboutScreen(
            onClose = { showAbout = false },
            applyTopInset = false,
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun IOSLargeModalSheet(
    onDismiss: () -> Unit,
    dismissEnabled: Boolean = true,
    showDragHandle: Boolean = true,
    content: @Composable () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(
        skipPartiallyExpanded = true,
        confirmValueChange = { dismissEnabled },
    )
    val sheetHeight = (LocalConfiguration.current.screenHeightDp - 18).coerceAtLeast(480).dp
    ModalBottomSheet(
        onDismissRequest = { if (dismissEnabled) onDismiss() },
        sheetState = sheetState,
        containerColor = com.sponteoai.chillscript.ui.theme.ChillColors.BackgroundPrimary,
        dragHandle = if (showDragHandle) {
            { BottomSheetDefaults.DragHandle() }
        } else {
            null
        },
    ) {
        Box(Modifier.fillMaxWidth().height(sheetHeight)) { content() }
    }
}

@Composable
private fun SubscriptionDialog(
    uiState: AppUiState,
    billingState: BillingUiState,
    onDismiss: () -> Unit,
    onPurchase: (BillingProduct) -> Unit,
    onRestore: () -> Unit,
    onRetryProducts: () -> Unit,
    onManage: () -> Unit,
    onOpenUrl: (String) -> Unit,
    context: SubscriptionScreenContext = SubscriptionScreenContext.Standard,
) {
    IOSLargeModalSheet(
        onDismiss = onDismiss,
        showDragHandle = false,
    ) {
        SubscriptionScreen(
            context = context,
            isPro = uiState.subscriptionTier == "pro",
            subscriptionExpiresAt = uiState.subscriptionExpiresAt,
            activeProductId = uiState.activeSubscriptionProductId,
            billingState = billingState,
            isPurchasing = uiState.busy,
            subscriptionCheck = uiState.subscriptionCheck,
            onPurchase = onPurchase,
            onRestore = onRestore,
            onRetryProducts = onRetryProducts,
            onDismiss = onDismiss,
            onManage = onManage,
            onOpenUrl = onOpenUrl,
            applyTopInset = false,
        )
    }
}

@Composable
@OptIn(ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
private fun AddTopicDialog(
    tags: List<TagEntity>,
    selectedTagIds: Set<String> = emptySet(),
    onDismiss: () -> Unit,
    onToggleExistingTag: ((TagEntity, Boolean) -> Unit)? = null,
    onSave: (String, String) -> Unit,
) {
    var name by remember { mutableStateOf("") }
    var colorHex by remember { mutableStateOf(TagColors.automatic(tags)) }
    val previewFallbackColor = MaterialTheme.colorScheme.primary
    val previewColor = remember(colorHex, previewFallbackColor) {
        runCatching { Color(android.graphics.Color.parseColor(TagColors.normalize(colorHex))) }
            .getOrDefault(previewFallbackColor)
    }
    val previewName = if (name.trim().isEmpty()) {
        stringResource(R.string.note_detail_add_tag_new_tag_label)
    } else name.trim()
    val locale = LocalConfiguration.current.locales[0]
    val sortedTags = remember(tags, locale) {
        tags.sortedWith(compareBy<TagEntity> { it.sortOrder }.thenBy { it.name.lowercase(locale) })
    }
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surface,
    ) {
        Column(
            Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = onDismiss) { Text(stringResource(R.string.common_cancel)) }
                Text(
                    stringResource(R.string.note_detail_add_tag_title),
                    modifier = Modifier.weight(1f),
                    textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                    fontWeight = FontWeight.SemiBold,
                )
                TextButton(onClick = { onSave(name.trim(), colorHex) }, enabled = name.isNotBlank()) {
                    Text(stringResource(R.string.common_add))
                }
            }
            if (onToggleExistingTag != null && sortedTags.isNotEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        stringResource(R.string.sidebar_tags_title),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                    )
                    androidx.compose.foundation.layout.FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        sortedTags.forEach { tag ->
                            val isSelected = tag.id in selectedTagIds
                            val tagColor = remember(tag.colorHex, previewFallbackColor) {
                                runCatching { Color(android.graphics.Color.parseColor(TagColors.normalize(tag.colorHex))) }
                                    .getOrDefault(previewFallbackColor)
                            }
                            Row(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(
                                        if (isSelected) tagColor.copy(alpha = 0.22f) else tagColor.copy(alpha = 0.10f),
                                    )
                                    .border(
                                        width = if (isSelected) 1.5.dp else 0.dp,
                                        color = if (isSelected) tagColor else Color.Transparent,
                                        shape = CircleShape,
                                    )
                                    .clickable { onToggleExistingTag(tag, isSelected) }
                                    .padding(horizontal = 12.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Box(Modifier.size(7.dp).background(tagColor, CircleShape))
                                Text(
                                    text = tag.name,
                                    color = tagColor,
                                    style = MaterialTheme.typography.bodyMedium,
                                    fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Medium,
                                )
                                if (isSelected) {
                                    Icon(
                                        imageVector = Icons.Outlined.Check,
                                        contentDescription = null,
                                        tint = tagColor,
                                        modifier = Modifier.size(14.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }
            OutlinedTextField(
                value = name,
                onValueChange = { name = it },
                placeholder = { Text(stringResource(R.string.note_detail_add_tag_name_placeholder)) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(10.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.48f),
                    unfocusedContainerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.48f),
                    focusedBorderColor = Color.Transparent,
                    unfocusedBorderColor = Color.Transparent,
                ),
            )
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    stringResource(R.string.note_detail_add_tag_color_label),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                TagColors.Palette.chunked(5).forEach { rowColors ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                        rowColors.forEach { candidate ->
                            val selected = candidate == colorHex
                            val label = stringResource(R.string.tags_color_option_format, candidate)
                            Box(
                                Modifier
                                    .size(44.dp)
                                    .selectable(
                                        selected = selected,
                                        onClick = { colorHex = candidate },
                                        role = Role.RadioButton,
                                    )
                                    .semantics { contentDescription = label },
                                contentAlignment = Alignment.Center,
                            ) {
                                TagColorDot(candidate, selected = selected)
                            }
                        }
                    }
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    stringResource(R.string.note_detail_add_tag_preview_label),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = previewName,
                    color = previewColor,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium,
                    modifier = Modifier
                        .background(previewColor.copy(alpha = 0.12f), CircleShape)
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                )
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun TagColorDot(hex: String, selected: Boolean, modifier: Modifier = Modifier) {
    val color = Color(android.graphics.Color.parseColor(TagColors.normalize(hex)))
    Box(
        modifier
            .size(38.dp)
            .border(2.dp, if (selected) MaterialTheme.colorScheme.onSurface else Color.Transparent, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(30.dp).background(color, CircleShape), contentAlignment = Alignment.Center) {
            Box(Modifier.size(22.dp).border(1.5.dp, Color.White.copy(alpha = 0.9f), CircleShape))
        }
    }
}
