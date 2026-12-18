package com.sponteoai.chillscript

import android.app.Application
import android.net.Uri
import android.util.Log
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.sponteoai.chillscript.auth.AuthRepository
import com.sponteoai.chillscript.auth.AuthSession
import com.sponteoai.chillscript.auth.AuthState
import com.sponteoai.chillscript.auth.AuthFailure
import com.sponteoai.chillscript.auth.AuthOperation
import com.sponteoai.chillscript.auth.classifyAuthFailure
import com.sponteoai.chillscript.data.NotesRepository
import com.sponteoai.chillscript.data.local.ChillScriptDatabase
import com.sponteoai.chillscript.data.local.NoteEntity
import com.sponteoai.chillscript.data.local.TagEntity
import com.sponteoai.chillscript.data.local.NoteTagCrossRef
import com.sponteoai.chillscript.data.remote.SyncApi
import com.sponteoai.chillscript.data.remote.SyncHttpException
import com.sponteoai.chillscript.data.remote.AccountApi
import com.sponteoai.chillscript.data.remote.SubscriptionStatusResponse
import com.sponteoai.chillscript.billing.BillingReminderStore
import com.sponteoai.chillscript.billing.RevenueCatService
import com.sponteoai.chillscript.billing.SubscriptionCheck
import com.sponteoai.chillscript.billing.SubscriptionRefreshCoordinator
import com.sponteoai.chillscript.billing.allowsSubscriptionPurchase
import com.sponteoai.chillscript.ui.subscription.InsufficientCreditsTrigger
import com.sponteoai.chillscript.data.remote.VoiceApi
import com.sponteoai.chillscript.data.remote.extractWebUrl
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.retryWhen
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.File
import java.time.Duration
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong
import java.util.Locale
import java.util.UUID
import com.sponteoai.chillscript.onboarding.OnboardingPreferences
import com.sponteoai.chillscript.ai.AIConsentManager
import com.sponteoai.chillscript.ai.AIConsentPrompt
import com.sponteoai.chillscript.ai.AIConsentTrigger
import com.sponteoai.chillscript.voice.RecordingFileManager
import com.sponteoai.chillscript.voice.PendingRecording
import com.sponteoai.chillscript.voice.PendingRecordingSaveOutcome
import com.sponteoai.chillscript.ai.requestPrompts
import com.sponteoai.chillscript.ai.AgentRecipe
import com.sponteoai.chillscript.ai.RecipeStore
import com.sponteoai.chillscript.data.remote.CreatorSkillsApi
import com.sponteoai.chillscript.preferences.CapturePreferences
import com.sponteoai.chillscript.preferences.VoiceLanguageSettings
import com.sponteoai.chillscript.data.remote.MediaLinkSectionsDto
import com.sponteoai.chillscript.data.remote.LinkSourceDto
import com.sponteoai.chillscript.rating.AppRatingTracker
import com.sponteoai.chillscript.sync.BackgroundSyncScheduler
import com.sponteoai.chillscript.push.PushNotificationManager
import com.sponteoai.chillscript.share.PendingShareImportQueue
import com.sponteoai.chillscript.analytics.ProductAnalytics

data class AISkillPreviewState(
    val recipe: AgentRecipe,
    val result: String,
    val instruction: String? = null,
    val analyticsRunId: String,
)

data class AISkillUiState(
    val processingRecipeId: String? = null,
    val preview: AISkillPreviewState? = null,
    val errorMessage: String? = null,
)


data class PendingShareImportAdoption(
    val userId: String,
    val noteId: String,
)

data class HomeNoteRevealRequest(
    val userId: String,
    val noteId: String,
)

enum class VoiceNoteProcessingStage {
    Transcribing,
    Refining,
}

sealed interface VoiceNoteState {
    data class Processing(val stage: VoiceNoteProcessingStage) : VoiceNoteState
    data class Completed(
        val originalText: String,
        val refinedText: String,
    ) : VoiceNoteState
    data class Failed(val message: String) : VoiceNoteState
}

private enum class VoiceCreditAuthorization {
    Authorized,
    Insufficient,
    Unavailable,
}

data class AppUiState(
    val authState: AuthState = AuthState.Checking,
    val busy: Boolean = false,
    val initialNotesSyncing: Boolean = false,
    val hasLoadedNotesAtLeastOnce: Boolean = false,
    val codeSentTo: String? = null,
    val errorMessage: String? = null,
    val subscriptionTier: String = "free",
    val subscriptionExpiresAt: String? = null,
    val activeSubscriptionProductId: String? = null,
    val billingIssueProductId: String? = null,
    val hasGooglePlayBillingIssue: Boolean = false,
    val subscriptionCheck: SubscriptionCheck = SubscriptionCheck.Checking,
    val voiceProcessing: Boolean = false,
    val introPaywallResolved: Boolean = false,
    val introPaywallRequired: Boolean = false,
    val creditBalance: Int? = null,
    val hasFetchedCreditBalance: Boolean = false,
    val notifications: List<com.sponteoai.chillscript.data.remote.InboxNotification> = emptyList(),
    val notificationsLoading: Boolean = false,
    val notificationsFailed: Boolean = false,
) {
    val subscriptionStatusRefreshing: Boolean get() = subscriptionCheck == SubscriptionCheck.Checking
    val canPurchaseSubscription: Boolean get() = allowsSubscriptionPurchase(subscriptionTier, subscriptionCheck) && !busy
}

@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class AppViewModel(application: Application) : AndroidViewModel(application) {
    private val authRepository = AuthRepository(application)
    private val notesRepository = NotesRepository(ChillScriptDatabase.get(application).dao(), SyncApi())
    private val accountApi = AccountApi()
    private val billingReminderStore = BillingReminderStore(application)
    private val subscriptionRefresh by lazy {
        SubscriptionRefreshCoordinator(
            scope = viewModelScope,
            fetch = ::fetchSubscriptionStatus,
            onChecking = {
                mutableUiState.value = mutableUiState.value.copy(subscriptionCheck = SubscriptionCheck.Checking)
            },
            onConfirmed = { userId, status ->
                val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session
                if (session?.user?.id == userId) {
                    applySubscriptionStatus(session, status)
                    refreshNotifications()
                    refreshCredits()
                }
            },
            onFailed = { userId, error ->
                if (currentUserId == userId) {
                    Log.w(TAG, "Subscription verification failed", error)
                    // Unknown is not free. Keep any verified Pro state; offer a retry at the paywall.
                    mutableUiState.value = mutableUiState.value.copy(
                        subscriptionCheck = SubscriptionCheck.Failed,
                        introPaywallResolved = true,
                        introPaywallRequired = false,
                    )
                }
            },
        )
    }
    private val voiceApi = VoiceApi()
    private val onboardingPreferences = OnboardingPreferences(application)
    private val aiConsentManager = AIConsentManager(application)
    private val recordingFileManager = RecordingFileManager(application)
    private val recipeStore = RecipeStore(application)
    private val creatorSkillsApi = CreatorSkillsApi()
    private val capturePreferences = CapturePreferences(application)
    private val appRatingTracker = AppRatingTracker(application)
    private val pushNotifications = PushNotificationManager.get(application)
    private val pendingShareImportQueue = PendingShareImportQueue.get(application)
    private var pendingImportMonitor: Job? = null
    private var sessionRefreshJob: Job? = null
    private var pushRegistrationJob: Job? = null
    private var signOutJob: Job? = null
    private var voiceStartAuthorizationJob: Job? = null
    private var foregroundPollSyncJob: Job? = null
    private var pendingRecordingsRefreshJob: Job? = null
    private val pendingRecordingsRefreshMutex = Mutex()
    private var pendingLinkImportCreditNoteId: String? = null
    @Volatile private var editorActive: Boolean = false
    private val voiceProcessingJobs = ConcurrentHashMap<String, Job>()
    private val sessionRefreshMutex = Mutex()
    /** Serializes every editor-originated mutation for a note. */
    private val noteMutationMutex = Mutex()
    private val linkImportStartMutex = Mutex()
    private val pendingShareImportMutex = Mutex()
    private val recentLinkImportUrls = ConcurrentHashMap<String, Long>()
    private val noteMutationRequestCounter = AtomicLong()
    private val latestEditorSaveRequest = ConcurrentHashMap<String, Long>()
    private val mutableUiState = MutableStateFlow(AppUiState())
    val uiState: StateFlow<AppUiState> = mutableUiState
    private val mutablePaywallRequests = MutableSharedFlow<InsufficientCreditsTrigger>(extraBufferCapacity = 1)
    val paywallRequests = mutablePaywallRequests.asSharedFlow()
    private val pendingShareImportAdoptions = Channel<PendingShareImportAdoption>(Channel.BUFFERED)
    val pendingShareImportAdoptionEvents = pendingShareImportAdoptions.receiveAsFlow()
    private val homeNoteRevealRequests = Channel<HomeNoteRevealRequest>(Channel.BUFFERED)
    val homeNoteRevealEvents = homeNoteRevealRequests.receiveAsFlow()
    val aiConsentPrompt: StateFlow<AIConsentPrompt?> = aiConsentManager.prompt
    val hasAcceptedAIConsentState: StateFlow<Boolean> = aiConsentManager.hasAccepted
    private val mutablePendingRecordings = MutableStateFlow<List<PendingRecording>>(emptyList())
    val pendingRecordings: StateFlow<List<PendingRecording>> = mutablePendingRecordings
    private val mutableVoiceNoteStates = MutableStateFlow<Map<String, VoiceNoteState>>(emptyMap())
    val voiceNoteStates: StateFlow<Map<String, VoiceNoteState>> = mutableVoiceNoteStates.asStateFlow()
    val installedRecipes: StateFlow<List<AgentRecipe>> = recipeStore.installed
    private var aiSkillJob: Job? = null
    private val mutableAISkillState = MutableStateFlow(AISkillUiState())
    val aiSkillState: StateFlow<AISkillUiState> = mutableAISkillState.asStateFlow()
    val availableRecipes: List<AgentRecipe> get() = recipeStore.available
    val voiceLanguageSettings: StateFlow<VoiceLanguageSettings> = capturePreferences.voice
    val mediaLinkSections: StateFlow<MediaLinkSectionsDto> = capturePreferences.mediaSections
    val reviewRequests = appRatingTracker.requests
    val currentUserId: String?
        get() = (mutableUiState.value.authState as? AuthState.SignedIn)?.session?.user?.id

    suspend fun chilloAccessToken(): String? {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return null
        return refreshSessionIfNeeded(session)?.accessToken
    }

    suspend fun syncNoteForChillo(noteId: String): Boolean {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return false
        val activeSession = refreshSessionIfNeeded(session) ?: return false
        val userId = activeSession.user.id
        if (currentUserId != userId) return false
        return runCatchingPreservingCancellation {
            // Wait for the editor's local writes before taking the sync snapshot.
            val latest = noteMutationMutex.withLock { notesRepository.note(userId, noteId) }
            if (latest == null || latest.deletedAt != null || latest.content.isBlank()) return false
            notesRepository.sync(userId, activeSession.accessToken)
            val synced = notesRepository.note(userId, noteId) ?: notesRepository.note(userId, noteId.lowercase())
            currentUserId == userId && synced != null && synced.deletedAt == null && synced.content.isNotBlank() &&
                (synced.importStatus == null || synced.importStatus == "completed") && !synced.needsSync
        }.getOrElse {
            Log.w(TAG, "Chillo context sync failed", it)
            false
        }
    }


    private val signedInUserId = mutableUiState
        .map { (it.authState as? AuthState.SignedIn)?.session?.user?.id }
        .distinctUntilChanged()

    val notes: StateFlow<List<NoteEntity>> = signedInUserId.flatMapLatest { userId ->
        if (userId == null) {
            flowOf(emptyList())
        } else {
            notesRepository.observeNotes(userId)
                .onEach {
                    // `stateIn` starts with an empty list, so the list value alone cannot tell
                    // whether Room has returned its first real snapshot. Mark loading complete
                    // here, before StateFlow can conflate an actual empty snapshot with its
                    // initial empty value.
                    if (currentUserId == userId && !mutableUiState.value.hasLoadedNotesAtLeastOnce) {
                        mutableUiState.value = mutableUiState.value.copy(hasLoadedNotesAtLeastOnce = true)
                    }
                }
                .retryWhen { error, attempt ->
                    retryLocalRead("notes", userId, error, attempt, markNotesLoaded = true)
                }
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val tags: StateFlow<List<TagEntity>> = signedInUserId.flatMapLatest { userId ->
        if (userId == null) {
            flowOf(emptyList())
        } else {
            notesRepository.observeTags(userId)
                .retryWhen { error, attempt -> retryLocalRead("tags", userId, error, attempt) }
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())
    val noteTags: StateFlow<List<NoteTagCrossRef>> = signedInUserId.flatMapLatest { userId ->
        if (userId == null) {
            flowOf(emptyList())
        } else {
            notesRepository.observeNoteTags(userId)
                .retryWhen { error, attempt -> retryLocalRead("note tags", userId, error, attempt) }
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())
    private val searchQuery = MutableStateFlow("")
    val searchResults: StateFlow<List<NoteEntity>> = combine(signedInUserId, searchQuery) { userId, query -> userId to query }
        .distinctUntilChanged()
        .flatMapLatest { (userId, query) ->
            if (userId == null || query.isBlank()) {
                flowOf(emptyList())
            } else {
                notesRepository.searchNotes(userId, query)
                    .retryWhen { error, attempt -> retryLocalRead("search", userId, error, attempt) }
            }
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    init {
        recipeStore.customRecipesLoadFailure?.let(::reportRecipeStoreFailure)
        viewModelScope.launch {
            val session = authRepository.restoreSession()
            // An OAuth callback may finish while storage is being read. Never replace
            // that newer login (or a sign-out) with an older restored session.
            if (mutableUiState.value.authState != AuthState.Checking) return@launch
            ProductAnalytics.synchronizeUser(session?.user?.id)
            mutableUiState.value = mutableUiState.value.copy(
                authState = session?.let { AuthState.SignedIn(it) } ?: AuthState.SignedOut,
                introPaywallResolved = session?.let {
                    onboardingPreferences.hasShownIntroPaywall(it.user.id)
                } ?: false,
            )
            if (session != null) {
                runCatchingPreservingCancellation {
                    recordingFileManager.claimLegacyUnownedRecordingsOnce(session.user.id)
                }.onFailure { Log.w(TAG, "Could not migrate legacy pending recordings", it) }
                refreshPendingRecordings(session.user.id)
                val activeSession = refreshSessionIfNeeded(session) ?: return@launch
                consumePendingShareImports(activeSession)
                syncInitialNotes(activeSession)
                refreshSubscription()
                refreshCredits()
                startSessionRefreshLoop(activeSession)
            } else {
                mutablePendingRecordings.value = emptyList()
            }
        }
        viewModelScope.launch {
            notes.collect { currentNotes ->
                if (currentNotes.any { it.importStatus == "queued" || it.importStatus == "processing" }) {
                    startPendingImportMonitorIfNeeded()
                }
                currentNotes.forEach { note ->
                    ProductAnalytics.captureLinkImportResult(note)
                    if (note.deletedAt == null && note.sourceUrl != null && note.importJobId != null &&
                        note.importStatus == "completed" && note.content.isNotBlank()
                    ) {
                        appRatingTracker.registerCompletedLinkImport(note.id)
                    }
                }
            }
        }
    }

    fun sendCode(email: String) = launchAuthBusy(AuthOperation.SendEmailCode) {
        authRepository.sendEmailCode(email)
        mutableUiState.value = mutableUiState.value.copy(codeSentTo = email.trim().lowercase())
    }

    fun verifyCode(code: String) = launchAuthBusy(AuthOperation.VerifyEmailCode) {
        val email = requireNotNull(mutableUiState.value.codeSentTo)
        val session = authRepository.verifyEmailCode(email, code)
        activateSession(session)
    }

    fun signInWithGoogleIdToken(idToken: String) = launchAuthBusy(AuthOperation.GoogleSignIn) {
        val session = authRepository.signInWithGoogleIdToken(idToken)
        activateSession(session)
    }

    fun beginAppleOAuth(): Uri = authRepository.beginAppleOAuth()

    fun reportAuthError(message: String) {
        mutableUiState.value = mutableUiState.value.copy(errorMessage = message)
    }

    fun handleOAuthCallback(uri: Uri) = launchAuthBusy(AuthOperation.AppleSignIn) {
        val session = authRepository.importOAuthCallback(uri)
        activateSession(session)
    }

    fun backToEmail() {
        mutableUiState.value = mutableUiState.value.copy(codeSentTo = null, errorMessage = null)
    }

    fun signOut() {
        if (signOutJob?.isActive == true) return
        subscriptionRefresh.reset()
        dismissCreatorSkillResult()
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session
        cancelVoiceWork()
        pendingImportMonitor?.cancel()
        pendingImportMonitor = null
        pendingRecordingsRefreshJob?.cancel()
        pendingRecordingsRefreshJob = null
        pendingLinkImportCreditNoteId = null
        recentLinkImportUrls.clear()
        sessionRefreshJob?.cancel()
        sessionRefreshJob = null
        pushRegistrationJob?.cancel()
        pushRegistrationJob = null
        mutableUiState.value = mutableUiState.value.copy(busy = true, errorMessage = null)
        signOutJob = viewModelScope.launch {
            if (session != null) {
                runCatchingPreservingCancellation { pushNotifications.deactivate(session.accessToken) }
                    .onFailure {
                        Log.w(TAG, "Push device deactivation failed during sign out", it)
                        runCatchingPreservingCancellation { pushNotifications.clearLocalRegistration() }
                    }
            } else {
                runCatchingPreservingCancellation { pushNotifications.clearLocalRegistration() }
            }
            runCatchingPreservingCancellation { recordingFileManager.clearUnownedRecordings() }
                .onFailure { Log.w(TAG, "Could not clean unowned pending recordings during sign out", it) }
            authRepository.signOut()
            mutablePendingRecordings.value = emptyList()
            mutableVoiceNoteStates.value = emptyMap()
            mutableUiState.value = AppUiState(authState = AuthState.SignedOut)
        }
    }

    fun refreshPushRegistration() {
        if (pushRegistrationJob?.isActive == true) return
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return
        pushRegistrationJob = viewModelScope.launch {
            val activeSession = refreshSessionIfNeeded(session) ?: return@launch
            registerPushForSession(activeSession)
        }
    }

    fun refreshSubscription() {
        currentUserId?.let { subscriptionRefresh.request(it) }
    }

    fun syncRevenueCatSubscription() = refreshSubscription()

    fun confirmRevenueCatPurchase() {
        currentUserId?.let { subscriptionRefresh.request(it, purchaseCompleted = true) }
    }

    private suspend fun fetchSubscriptionStatus(userId: String): SubscriptionStatusResponse {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session
            ?.takeIf { it.user.id == userId } ?: throw CancellationException("Account changed")
        val active = refreshSessionIfNeeded(session) ?: throw CancellationException("Signed out")
        suspend fun request(token: String): SubscriptionStatusResponse =
            if (RevenueCatService.isConfigured) accountApi.syncRevenueCatSubscription(token)
            else accountApi.subscriptionStatus(token)
        return try {
            request(active.accessToken)
        } catch (error: SyncHttpException) {
            if (error.statusCode != 401) throw error
            val refreshed = refreshSessionIfNeeded(active, force = true)
                ?: throw CancellationException("Signed out")
            request(refreshed.accessToken)
        }
    }

    private fun applySubscriptionStatus(session: AuthSession, status: SubscriptionStatusResponse) {
        val issue = status.billingIssue?.takeIf { it.store in setOf("play_store", "google_play") }
        billingReminderStore.subscriptionStatusConfirmed(session.user.id, issue != null)
        mutableUiState.value = mutableUiState.value.copy(
            subscriptionTier = status.tier,
            subscriptionExpiresAt = status.expiresAt,
            activeSubscriptionProductId = status.activeProductId,
            billingIssueProductId = issue?.productId,
            hasGooglePlayBillingIssue = issue != null,
            subscriptionCheck = SubscriptionCheck.Confirmed,
            introPaywallResolved = true,
            introPaywallRequired = status.tier != "pro" && !onboardingPreferences.hasShownIntroPaywall(session.user.id),
        )
        if (status.tier == "pro") {
            onboardingPreferences.setIntroPaywallShown(session.user.id)
        }
        resumePendingLinkImportAfterUpgrade(status.tier)
    }

    private var inboxRevision = 0
    private val readingNotifications = mutableSetOf<String>()

    fun refreshNotifications() {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return
        val revision = ++inboxRevision
        mutableUiState.value = mutableUiState.value.copy(notificationsLoading = true, notificationsFailed = false)
        viewModelScope.launch {
            runCatchingPreservingCancellation { accountApi.notifications(session.accessToken) }
                .onSuccess { response ->
                    if (revision == inboxRevision && currentUserId == session.user.id) {
                        val readIds = mutableUiState.value.notifications.filter { it.readAt != null }.map { it.id }.toSet()
                        mutableUiState.value = mutableUiState.value.copy(
                            notifications = response.notifications.filter {
                                it.supported && !(mutableUiState.value.subscriptionTier == "pro" && it.kind == "welcome_credits")
                            }.map { if (it.id in readIds) it.copy(readAt = it.readAt ?: "read") else it },
                            notificationsLoading = false,
                        )
                    }
                }
                .onFailure {
                    if (revision == inboxRevision && currentUserId == session.user.id) {
                        mutableUiState.value = mutableUiState.value.copy(notificationsLoading = false, notificationsFailed = true)
                    }
                }
        }
    }

    fun markNotificationRead(id: String) {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return
        if (mutableUiState.value.notifications.none { it.id == id && it.readAt == null }) return
        if (!readingNotifications.add(id)) return
        viewModelScope.launch {
            try {
                runCatchingPreservingCancellation { accountApi.markNotificationsRead(session.accessToken, listOf(id)) }
                    .onSuccess {
                        if (currentUserId == session.user.id) mutableUiState.value = mutableUiState.value.copy(
                            notifications = mutableUiState.value.notifications.map { if (it.id == id) it.copy(readAt = "read") else it },
                        )
                    }
                    .onFailure {
                        if (currentUserId == session.user.id) mutableUiState.value = mutableUiState.value.copy(notificationsFailed = true)
                    }
            } finally { readingNotifications.remove(id) }
        }
    }

    fun refreshCredits() {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return
        viewModelScope.launch {
            runCatchingPreservingCancellation { accountApi.creditBalance(session.accessToken) }
                .onSuccess { response ->
                    if (currentUserId == session.user.id) {
                        mutableUiState.value = mutableUiState.value.copy(
                            creditBalance = response.balance,
                            hasFetchedCreditBalance = true,
                        )
                    }
                }
        }
    }

    fun deleteAccount() {
        dismissCreatorSkillResult()
        cancelVoiceWork()
        launchBusy {
            val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return@launchBusy
            // Invalidate responses from sync requests that were already in flight
            // before the destructive server operation began.
            notesRepository.invalidateInFlightSync(session.user.id)
            accountApi.deleteAccount(session.accessToken)
            try {
                sessionRefreshJob?.cancel()
                sessionRefreshJob = null
                pendingImportMonitor?.cancel()
                pendingRecordingsRefreshJob?.cancel()
                notesRepository.clearLocalUserData(session.user.id)
                recordingFileManager.clearForUser(session.user.id)
                mutableAISkillState.value = AISkillUiState()
                recipeStore.clearUserData()
                aiConsentManager.resetConsent()
                removeLegacyNoteConversationAccount(session.user.id)
                onboardingPreferences.clearUserData(session.user.id)
                billingReminderStore.subscriptionStatusConfirmed(session.user.id, hasBillingIssue = false)
                mutablePendingRecordings.value = emptyList()
                mutableVoiceNoteStates.value = emptyMap()
                runCatchingPreservingCancellation { pushNotifications.clearLocalRegistration() }
            } finally {
                // The remote account is already deleted, so never retain its session locally.
                subscriptionRefresh.reset()
                authRepository.signOut()
                mutableUiState.value = AppUiState(authState = AuthState.SignedOut)
            }
        }
    }

    fun verifyGooglePlayPurchase(productId: String, purchaseToken: String) = launchBusy {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return@launchBusy
        val status = accountApi.verifyGooglePlayPurchase(session.accessToken, productId, purchaseToken)
        if (currentUserId != session.user.id) return@launchBusy
        mutableUiState.value = mutableUiState.value.copy(
            subscriptionTier = status.tier,
            subscriptionExpiresAt = status.expiresAt,
            activeSubscriptionProductId = status.activeProductId ?: productId,
            introPaywallResolved = true,
            introPaywallRequired = false,
        )
        onboardingPreferences.setIntroPaywallShown(session.user.id)
        resumePendingLinkImportAfterUpgrade(status.tier)
        // Legacy verification does not include billingIssue; query the authoritative status.
        refreshSubscription()
        refreshCredits()
    }

    fun processVoiceRecording(
        file: File,
        tagIds: List<String> = emptyList(),
        onNoteReady: (NoteEntity) -> Unit = {},
        onOutcome: (PendingRecordingSaveOutcome) -> Unit = {},
        analyticsOperationId: String? = null,
    ) {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: run {
            onOutcome(PendingRecordingSaveOutcome.Error)
            return
        }
        val recordedOwner = recordingFileManager.ownerUserId(file)
        if (recordedOwner != null && recordedOwner != session.user.id) {
            onOutcome(PendingRecordingSaveOutcome.Error)
            return
        }
        if (recordedOwner == null) {
            runCatching { recordingFileManager.setOwnerUserId(file, session.user.id) }
        }
        val recordingKey = file.absolutePath
        val job = viewModelScope.launch(start = CoroutineStart.LAZY) {
            if (!aiConsentManager.ensureConsent(AIConsentTrigger.Audio)) {
                ensureVoiceSessionActive(session.user.id)
                refreshPendingRecordings()
                onOutcome(PendingRecordingSaveOutcome.ConsentDeclined)
                return@launch
            }
            ensureVoiceSessionActive(session.user.id)
            var outcome = PendingRecordingSaveOutcome.Error
            var voiceNote: NoteEntity? = null
            try {
                voiceNote = noteMutationMutex.withLock {
                    val linkedNote = recordingFileManager.noteId(file)?.let { linkedId ->
                        notesRepository.note(session.user.id, linkedId)?.let { existing ->
                            if (existing.deletedAt != null) {
                                notesRepository.restore(existing)
                                notesRepository.note(session.user.id, existing.id)
                            } else {
                                existing
                            }
                        }
                    }
                    linkedNote ?: notesRepository.createNote(session.user.id, "").let { created ->
                        if (tagIds.isEmpty()) created else notesRepository.setNoteTags(created, tagIds)
                    }
                }
                ensureVoiceSessionActive(session.user.id)
                val note = requireNotNull(voiceNote)
                val operationId = analyticsOperationId ?: note.id
                val attemptId = UUID.randomUUID().toString()
                val transcriptionStartedAt = android.os.SystemClock.elapsedRealtime()
                ProductAnalytics.capture(
                    "audio_transcription_started",
                    mapOf("operation_id" to operationId, "attempt_id" to attemptId),
                )
                recordingFileManager.setNoteId(file, note.id)
                setVoiceNoteState(
                    note.id,
                    VoiceNoteState.Processing(VoiceNoteProcessingStage.Transcribing),
                )
                onNoteReady(note)

                ensureVoiceSessionActive(session.user.id)
                val voiceSettings = voiceLanguageSettings.value
                val raw = voiceApi.transcribe(
                    session.accessToken, file, recordingFileManager.mimeType(file), Locale.getDefault().toLanguageTag(),
                    voiceSettings.mode, voiceSettings.languageHint, countUsage = false,
                )
                ensureVoiceSessionActive(session.user.id)
                require(raw.isNotBlank()) { "Voice transcription was empty" }
                ProductAnalytics.capture(
                    "audio_transcription_completed",
                    mapOf(
                        "operation_id" to operationId,
                        "attempt_id" to attemptId,
                        "latency_ms" to (android.os.SystemClock.elapsedRealtime() - transcriptionStartedAt),
                    ),
                )
                setVoiceNoteState(
                    note.id,
                    VoiceNoteState.Processing(VoiceNoteProcessingStage.Refining),
                )
                val refined = try {
                    voiceApi.refine(session.accessToken, raw)
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (error: Throwable) {
                    Log.w(TAG, "Voice refinement failed; preserving transcription", error)
                    raw
                }
                ensureVoiceSessionActive(session.user.id)
                val finalText = refined.ifBlank { raw }
                val updatedNote = noteMutationMutex.withLock {
                    notesRepository.updateNoteContent(session.user.id, note.id, finalText)
                }
                ensureVoiceSessionActive(session.user.id)
                checkNotNull(updatedNote) { "Voice note disappeared while processing" }
                recordingFileManager.complete(file)
                val completedState = VoiceNoteState.Completed(
                    originalText = raw,
                    refinedText = finalText,
                )
                setVoiceNoteState(note.id, completedState)
                appRatingTracker.registerVoiceNote()
                ProductAnalytics.captureCreationCompleted(
                    operationId = operationId,
                    type = "audio_transcript",
                    entryPoint = "home_voice",
                )
                refreshCredits()
                sync()
                outcome = PendingRecordingSaveOutcome.Saved
                viewModelScope.launch {
                    delay(10_000)
                    if (
                        currentUserId == session.user.id &&
                        mutableVoiceNoteStates.value[note.id] == completedState
                    ) {
                        setVoiceNoteState(note.id, null)
                    }
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Throwable) {
                Log.w(TAG, "Voice transcription failed", error)
                ProductAnalytics.capture(
                    "audio_transcription_failed",
                    mapOf(
                        "operation_id" to (voiceNote?.id ?: "unknown"),
                        "error_code" to if (error is SyncHttpException && error.statusCode == 402) {
                            "insufficient_credits"
                        } else {
                            "transcription_failed"
                        },
                    ),
                )
                if (currentUserId == session.user.id) {
                    val message = getApplication<Application>().getString(R.string.voice_processing_error)
                    val noteId = voiceNote?.id
                    if (noteId == null) {
                        mutableUiState.value = mutableUiState.value.copy(errorMessage = message)
                    } else {
                        setVoiceNoteState(noteId, VoiceNoteState.Failed(message))
                    }
                }
            } finally {
                if (currentCoroutineContext().isActive && currentUserId == session.user.id) {
                    refreshPendingRecordings()
                    onOutcome(outcome)
                }
            }
        }
        voiceProcessingJobs.put(recordingKey, job)?.cancel()
        job.invokeOnCompletion { voiceProcessingJobs.remove(recordingKey, job) }
        job.start()
    }

    /**
     * Mirrors iOS recording preflight: consent and the voice credit are resolved before
     * the microphone starts. The transcription request must therefore use countUsage=false.
     */
    fun authorizeVoiceRecordingStart(
        onAuthorized: () -> Unit,
        onInsufficientCredits: () -> Unit,
        onBlocked: (String) -> Unit = {},
    ) {
        if (voiceStartAuthorizationJob?.isActive == true) return
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return
        voiceStartAuthorizationJob = viewModelScope.launch {
            if (!aiConsentManager.ensureConsent(AIConsentTrigger.Audio)) {
                onBlocked("ai_consent_declined")
                return@launch
            }
            ensureVoiceSessionActive(session.user.id)
            val authorization = authorizeVoiceCredit(session, "Voice recording")
            ensureVoiceSessionActive(session.user.id)
            when (authorization) {
                VoiceCreditAuthorization.Authorized -> onAuthorized()
                VoiceCreditAuthorization.Insufficient -> {
                    onBlocked("insufficient_credits")
                    onInsufficientCredits()
                }
                VoiceCreditAuthorization.Unavailable -> onBlocked("credit_check_unavailable")
            }
        }
    }

    private suspend fun authorizeVoiceCredit(
        session: AuthSession,
        operation: String,
    ): VoiceCreditAuthorization = try {
        val creditState = accountApi.consumeVoiceCredits(session.accessToken)
        ensureVoiceSessionActive(session.user.id)
        mutableUiState.value = mutableUiState.value.copy(
            creditBalance = creditState.balance,
            hasFetchedCreditBalance = true,
            subscriptionTier = creditState.tier ?: mutableUiState.value.subscriptionTier,
        )
        VoiceCreditAuthorization.Authorized
    } catch (error: SyncHttpException) {
        ensureVoiceSessionActive(session.user.id)
        if (error.statusCode == 402) {
            mutableUiState.value = mutableUiState.value.copy(
                creditBalance = 0,
                hasFetchedCreditBalance = true,
            )
            VoiceCreditAuthorization.Insufficient
        } else {
            reportVoiceCreditUnavailable(operation, error)
            VoiceCreditAuthorization.Unavailable
        }
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (error: Throwable) {
        reportVoiceCreditUnavailable(operation, error)
        VoiceCreditAuthorization.Unavailable
    }

    private fun reportVoiceCreditUnavailable(operation: String, error: Throwable) {
        Log.w(TAG, "$operation credit preflight unavailable; request can be retried", error)
        mutableUiState.value = mutableUiState.value.copy(
            errorMessage = getApplication<Application>().getString(R.string.common_request_failed),
        )
    }

    fun retryPendingRecording(
        recording: PendingRecording,
        onOutcome: (PendingRecordingSaveOutcome) -> Unit = {},
    ) {
        if (recording.ownerUserId == null || recording.ownerUserId != currentUserId) {
            onOutcome(PendingRecordingSaveOutcome.Error)
            return
        }
        processVoiceRecording(recording.file, onOutcome = onOutcome)
    }

    fun deletePendingRecording(recording: PendingRecording) {
        val userId = currentUserId
        if (userId == null || recording.ownerUserId == null || recording.ownerUserId != userId) {
            return
        }
        voiceProcessingJobs.remove(recording.file.absolutePath)?.cancel()
        val linkedNoteId = recordingFileManager.noteId(recording.file)
        try {
            recordingFileManager.cancel(recording.file)
        } catch (error: Throwable) {
            Log.w(TAG, "Could not delete pending recording", error)
            mutableUiState.value = mutableUiState.value.copy(
                errorMessage = getApplication<Application>().getString(R.string.common_request_failed),
            )
        }
        if (linkedNoteId != null) {
            viewModelScope.launch {
                val note = notesRepository.note(userId, linkedNoteId)
                if (note != null && note.deletedAt == null && note.content.isBlank()) {
                    noteMutationMutex.withLock { notesRepository.permanentlyDelete(userId, note) }
                }
            }
        }
        refreshPendingRecordings(userId)
    }

    fun restoreOriginalVoiceResult(noteId: String) {
        val state = mutableVoiceNoteStates.value[noteId] as? VoiceNoteState.Completed ?: return
        setVoiceNoteState(noteId, null)
        val userId = currentUserId ?: return
        viewModelScope.launch {
            noteMutationMutex.withLock {
                notesRepository.updateNoteContent(userId, noteId, state.originalText)
            }
            sync()
        }
    }

    fun dismissVoiceNoteState(noteId: String) {
        setVoiceNoteState(noteId, null)
    }

    private fun setVoiceNoteState(noteId: String, state: VoiceNoteState?) {
        mutableVoiceNoteStates.value = mutableVoiceNoteStates.value.toMutableMap().apply {
            if (state == null) remove(noteId) else put(noteId, state)
        }
        mutableUiState.value = mutableUiState.value.copy(
            voiceProcessing = mutableVoiceNoteStates.value.values.any { it is VoiceNoteState.Processing },
            errorMessage = null,
        )
    }

    private fun refreshPendingRecordings(expectedUserId: String? = currentUserId) {
        pendingRecordingsRefreshJob?.cancel()
        if (expectedUserId == null) {
            mutablePendingRecordings.value = emptyList()
            return
        }
        pendingRecordingsRefreshJob = viewModelScope.launch {
            try {
                // Serialize scans because they also remove expired files. Cancellation
                // prevents an older scan from publishing stale rows after a newer request.
                val recordings = pendingRecordingsRefreshMutex.withLock {
                    recordingFileManager.pendingRecordingsForUser(expectedUserId)
                }.filterNot { voiceProcessingJobs.containsKey(it.file.absolutePath) }
                if (currentUserId == expectedUserId) {
                    mutablePendingRecordings.value = recordings
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                Log.w(TAG, "Could not read pending recordings", error)
                if (currentUserId == expectedUserId) {
                    mutableUiState.value = mutableUiState.value.copy(
                        errorMessage = getApplication<Application>().getString(R.string.common_request_failed),
                    )
                }
            }
        }
    }

    private suspend fun retryLocalRead(
        source: String,
        expectedUserId: String?,
        error: Throwable,
        attempt: Long,
        markNotesLoaded: Boolean = false,
    ): Boolean {
        if (error is CancellationException) throw error
        Log.e(TAG, "Local $source observation failed", error)
        if (expectedUserId != null && currentUserId == expectedUserId) {
            mutableUiState.value = mutableUiState.value.copy(
                hasLoadedNotesAtLeastOnce = mutableUiState.value.hasLoadedNotesAtLeastOnce || markNotesLoaded,
                errorMessage = getApplication<Application>().getString(R.string.common_request_failed),
            )
        }
        delay(((attempt + 1L).coerceAtMost(5L)) * 1_000L)
        return true
    }

    private suspend fun ensureVoiceSessionActive(expectedUserId: String) {
        currentCoroutineContext().ensureActive()
        if (currentUserId != expectedUserId) {
            throw CancellationException("Voice processing session changed")
        }
    }

    private fun cancelVoiceWork() {
        voiceStartAuthorizationJob?.cancel()
        voiceStartAuthorizationJob = null
        voiceProcessingJobs.values.toList().forEach { it.cancel() }
        voiceProcessingJobs.clear()
        mutableVoiceNoteStates.value = emptyMap()
        mutableUiState.value = mutableUiState.value.copy(voiceProcessing = false)
    }

    fun acceptAIDataConsent(promptId: UUID) = aiConsentManager.accept(promptId)

    fun acceptAIDataConsentFromSettings() = aiConsentManager.acceptDirectly(AIConsentTrigger.Settings)

    fun revokeAIDataConsent() = aiConsentManager.revokeConsent()

    fun declineAIDataConsent(promptId: UUID) = aiConsentManager.decline(promptId)

    fun hasAcceptedAIConsent(): Boolean = aiConsentManager.hasAcceptedCurrentVersion()

    suspend fun ensureAIConsent(trigger: AIConsentTrigger = AIConsentTrigger.Text): Boolean =
        aiConsentManager.ensureConsent(trigger)

    fun markAIConsentAcceptedFromServer() = aiConsentManager.markAcceptedFromServerIfNeeded()

    fun promptAIConsentProactivelyIfNeeded(userId: String) {
        viewModelScope.launch {
            aiConsentManager.promptProactivelyIfNeeded(userId)
        }
    }

    suspend fun replaceConversationNote(note: NoteEntity, content: String): Boolean {
        if (currentUserId != note.userId) return false
        val requestId = markLatestEditorMutation(note.id)
        val saved = noteMutationMutex.withLock {
            if (currentUserId != note.userId || latestEditorSaveRequest[note.id] != requestId) return@withLock null
            val latest = notesRepository.note(note.userId, note.id)
            if (latest == null || latest.deletedAt != null) return@withLock null
            notesRepository.updateNoteContent(note.userId, note.id, content)
        }
        latestEditorSaveRequest.remove(note.id, requestId)
        if (saved != null) sync()
        return saved != null
    }

    fun runCreatorSkill(
        recipe: AgentRecipe,
        content: String,
        instruction: String? = null,
        onFlowEndedWithoutResult: () -> Unit = {},
    ) {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: run {
            onFlowEndedWithoutResult()
            return
        }
        if (content.isBlank() || aiSkillJob?.isActive == true) {
            onFlowEndedWithoutResult()
            return
        }
        aiSkillJob = viewModelScope.launch {
            if (!aiConsentManager.ensureConsent(AIConsentTrigger.Text)) {
                onFlowEndedWithoutResult()
                return@launch
            }
            // Several taps can wait on the same consent prompt. Only the first
            // resumed action may start a generation.
            if (mutableAISkillState.value.processingRecipeId != null) {
                onFlowEndedWithoutResult()
                return@launch
            }
            val runId = UUID.randomUUID().toString()
            val startedAt = android.os.SystemClock.elapsedRealtime()
            val analyticsProperties = mapOf(
                "skill_key" to if (recipe.isCustom) "custom" else recipe.id,
                "skill_origin" to if (recipe.isCustom) "custom" else "built_in",
                "run_id" to runId,
                "diagnostic_schema" to 2,
            )
            ProductAnalytics.capture("skill_selected", analyticsProperties)
            ProductAnalytics.capture("skill_run_started", analyticsProperties)
            mutableAISkillState.value = AISkillUiState(processingRecipeId = recipe.id)
            runCatchingPreservingCancellation {
                val (prompt, systemPrompt) = recipe.requestPrompts(content, instruction)
                try {
                    creatorSkillsApi.generate(session.accessToken, prompt, systemPrompt)
                } catch (cancelled: CancellationException) {
                    val failure = com.sponteoai.chillscript.analytics.AIFailureAnalytics.classify(cancelled)
                    ProductAnalytics.capture("skill_run_cancelled", analyticsProperties + failure.properties)
                    throw cancelled
                }
            }.onSuccess { result ->
                if (currentUserId != session.user.id) return@onSuccess
                ProductAnalytics.capture(
                    "skill_run_completed",
                    analyticsProperties + ("latency_ms" to (android.os.SystemClock.elapsedRealtime() - startedAt)),
                )
                mutableAISkillState.value = AISkillUiState(
                    preview = AISkillPreviewState(recipe, result, instruction, runId),
                )
                refreshCredits()
            }.onFailure { error ->
                Log.w(TAG, "AI skill request failed", error)
                val failure = com.sponteoai.chillscript.analytics.AIFailureAnalytics.classify(error)
                ProductAnalytics.capture(
                    "skill_run_${failure.outcome}",
                    analyticsProperties + failure.properties +
                        ("latency_ms" to (android.os.SystemClock.elapsedRealtime() - startedAt)),
                )
                if (error is SyncHttpException && error.statusCode == 402) {
                    mutableAISkillState.value = AISkillUiState()
                    mutablePaywallRequests.tryEmit(InsufficientCreditsTrigger.AISkill)
                    refreshCredits()
                    onFlowEndedWithoutResult()
                } else {
                    mutableAISkillState.value = AISkillUiState(
                        errorMessage = getApplication<Application>().getString(R.string.ai_request_error),
                    )
                }
            }
        }
    }

    fun dismissCreatorSkillResult() {
        aiSkillJob?.cancel()
        aiSkillJob = null
        mutableAISkillState.value = AISkillUiState()
    }

    fun toggleRecipe(recipe: AgentRecipe) {
        runCatching { recipeStore.toggle(recipe) }
            .onFailure { reportRecipeStoreFailure(it) }
    }

    fun createCustomRecipe(name: String, prompt: String, systemIcon: String = "sparkles") {
        if (name.isBlank() || prompt.isBlank()) return
        runCatching { recipeStore.addCustom(name, prompt, systemIcon) }
            .onFailure { reportRecipeStoreFailure(it) }
    }

    fun deleteCustomRecipe(recipe: AgentRecipe) {
        runCatching { recipeStore.deleteCustom(recipe) }
            .onFailure { reportRecipeStoreFailure(it) }
    }

    private fun reportRecipeStoreFailure(error: Throwable) {
        Log.w(TAG, "Creator skill storage failed", error)
        val message = getApplication<Application>().getString(R.string.common_request_failed)
        mutableUiState.value = mutableUiState.value.copy(errorMessage = message)
    }


    fun updateVoiceLanguage(mode: String, languageHint: String) = capturePreferences.updateVoice(mode, languageHint)

    fun dismissIntroPaywall() {
        val userId = currentUserId ?: return
        onboardingPreferences.setIntroPaywallShown(userId)
        mutableUiState.value = mutableUiState.value.copy(introPaywallResolved = true, introPaywallRequired = false)
    }

    fun createNote(content: String) {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return
        viewModelScope.launch {
            notesRepository.createNote(session.user.id, content)
            sync()
        }
    }

    fun createNoteForEditing(
        content: String,
        tagIds: List<String> = emptyList(),
        onComplete: (NoteEntity?) -> Unit,
    ) {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session
        if (session == null) {
            onComplete(null)
            return
        }
        viewModelScope.launch {
            runCatchingPreservingCancellation {
                noteMutationMutex.withLock {
                    val created = notesRepository.createNote(session.user.id, content)
                    if (tagIds.isEmpty()) created else notesRepository.setNoteTags(created, tagIds)
                }
            }.onSuccess { note ->
                onComplete(note)
                sync()
            }.onFailure { error ->
                Log.w(TAG, "Creating editor note failed", error)
                mutableUiState.value = mutableUiState.value.copy(
                    errorMessage = getApplication<Application>().getString(R.string.common_request_failed),
                )
                onComplete(null)
            }
        }
    }

    fun saveNote(existing: NoteEntity?, content: String, tagIds: List<String>? = null) {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return
        val requestId = existing?.id?.let(::markLatestEditorMutation)
        viewModelScope.launch {
            val saved = noteMutationMutex.withLock {
                if (existing != null && latestEditorSaveRequest[existing.id] != requestId) {
                    return@withLock null
                }
                val latest = (if (existing == null) {
                    notesRepository.createNote(session.user.id, content)
                } else {
                    notesRepository.updateNoteContent(session.user.id, existing.id, content)
                }) ?: return@withLock null
                if (tagIds == null) latest else notesRepository.setNoteTags(latest, tagIds)
            }
            if (existing != null && requestId != null) {
                latestEditorSaveRequest.remove(existing.id, requestId)
            }
            if (saved != null) sync()
        }
    }

    fun replaceNoteContent(noteId: String, content: String) {
        val userId = currentUserId ?: return
        viewModelScope.launch {
            noteMutationMutex.withLock {
                notesRepository.updateNoteContent(userId, noteId, content)
            }
            sync()
        }
    }

    fun deleteNote(note: NoteEntity) {
        markLatestEditorMutation(note.id)
        viewModelScope.launch {
            noteMutationMutex.withLock { notesRepository.moveToTrash(note) }
            sync()
        }
    }

    fun restoreNote(note: NoteEntity) {
        markLatestEditorMutation(note.id)
        viewModelScope.launch {
            noteMutationMutex.withLock { notesRepository.restore(note) }
            sync()
        }
    }

    fun togglePin(note: NoteEntity) {
        viewModelScope.launch { notesRepository.togglePin(note); sync() }
    }

    fun moveNote(note: NoteEntity, section: String) {
        if (note.deletedAt != null || note.section == section) return
        viewModelScope.launch { notesRepository.moveNote(note.userId, note.id, section); sync() }
    }

    fun permanentlyDelete(note: NoteEntity) {
        val userId = (mutableUiState.value.authState as? AuthState.SignedIn)?.session?.user?.id ?: return
        markLatestEditorMutation(note.id)
        viewModelScope.launch {
            noteMutationMutex.withLock { notesRepository.permanentlyDelete(userId, note) }
            removeLegacyNoteConversationNote(userId, note.id)
            sync()
        }
    }

    fun emptyTrash() {
        val userId = (mutableUiState.value.authState as? AuthState.SignedIn)?.session?.user?.id ?: return
        viewModelScope.launch { notesRepository.emptyTrash(userId); sync() }
    }

    fun createTag(name: String, colorHex: String, parentId: String? = null) {
        val userId = (mutableUiState.value.authState as? AuthState.SignedIn)?.session?.user?.id ?: return
        if (name.isBlank()) return
        viewModelScope.launch { notesRepository.createTag(userId, name, colorHex, parentId); sync() }
    }

    fun updateTag(tag: TagEntity, name: String, colorHex: String, parentId: String?) {
        if (name.isBlank()) return
        viewModelScope.launch { notesRepository.updateTag(tag, name, colorHex, parentId); sync() }
    }

    fun deleteTag(tag: TagEntity) {
        viewModelScope.launch { notesRepository.deleteTag(tag); sync() }
    }

    fun addTagToNotes(noteIds: Set<String>, tag: TagEntity) {
        val selected = notes.value.filter { it.id in noteIds && it.deletedAt == null }
        if (selected.isEmpty()) return
        viewModelScope.launch { notesRepository.addTagToNotes(selected, tag); sync() }
    }

    fun addTagToNote(
        noteId: String,
        name: String,
        colorHex: String,
        parentId: String?,
        onAttached: (TagEntity) -> Unit = {},
    ) {
        val userId = currentUserId ?: return
        if (name.isBlank()) return
        viewModelScope.launch {
            runCatchingPreservingCancellation {
                noteMutationMutex.withLock {
                    val tag = notesRepository.findOrCreateTag(userId, name, colorHex, parentId)
                    check(notesRepository.addTagToNote(userId, noteId, tag))
                    tag
                }
            }.onSuccess { tag ->
                onAttached(tag)
                sync()
            }.onFailure { error ->
                Log.w(TAG, "Adding note tag failed", error)
                mutableUiState.value = mutableUiState.value.copy(
                    errorMessage = getApplication<Application>().getString(R.string.common_request_failed),
                )
            }
        }
    }

    fun removeTagFromNote(noteId: String, tagId: String) {
        val userId = currentUserId ?: return
        viewModelScope.launch {
            runCatchingPreservingCancellation {
                noteMutationMutex.withLock {
                    check(notesRepository.removeTagFromNote(userId, noteId, tagId))
                }
            }.onSuccess {
                sync()
            }.onFailure { error ->
                Log.w(TAG, "Removing note tag failed", error)
                mutableUiState.value = mutableUiState.value.copy(
                    errorMessage = getApplication<Application>().getString(R.string.common_request_failed),
                )
            }
        }
    }

    fun deleteNotes(noteIds: Set<String>) {
        val userId = currentUserId ?: return
        val selected = notes.value.filter { it.id in noteIds && it.deletedAt == null }
        if (selected.isEmpty()) return
        viewModelScope.launch { notesRepository.deleteNotes(userId, selected); sync() }
    }


    fun importSharedText(
        text: String,
        tagIds: List<String> = emptyList(),
        onPlainText: (String) -> Unit,
        onInsufficientCredits: () -> Unit,
    ) {
        val url = extractWebUrl(text)
        if (url == null) { onPlainText(text); return }
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return
        viewModelScope.launch {
            if (!aiConsentManager.ensureConsent(AIConsentTrigger.LinkImport)) return@launch
            linkImportStartMutex.withLock {
                val now = System.currentTimeMillis()
                val recentKey = "${session.user.id}|$url"
                recentLinkImportUrls.entries.removeIf { now - it.value >= 60_000L }
                val recentlyStarted = recentLinkImportUrls[recentKey]?.let { now - it < 20_000L } == true
                if (recentlyStarted || notesRepository.hasPendingLinkImport(session.user.id, url)) {
                    return@withLock
                }
                recentLinkImportUrls[recentKey] = now

                val sourceHost = runCatching { java.net.URI(url).host.orEmpty() }.getOrDefault(url)
                val placeholder = getApplication<Application>().getString(
                    R.string.quick_capture_link_import_placeholder_format,
                    sourceHost,
                )
                val noteId = UUID.randomUUID().toString()
                runCatchingPreservingCancellation {
                    homeNoteRevealRequests.trySend(HomeNoteRevealRequest(session.user.id, noteId))
                    notesRepository.importLink(
                        session.user.id,
                        session.accessToken,
                        url,
                        placeholder,
                        mediaLinkSections.value,
                        tagIds,
                        noteId,
                        contentLocale = configuredAppLanguageTag(),
                    )
                }
                    .onSuccess {
                        BackgroundSyncScheduler.enqueueLinkImportRecovery(getApplication())
                        refreshCredits()
                        sync()
                    }
                    .onFailure { error ->
                        if (error is SyncHttpException && error.statusCode == 402) {
                            pendingLinkImportCreditNoteId = noteId
                            onInsufficientCredits()
                            refreshCredits()
                        } else {
                            Log.w(TAG, "Shared link import failed", error)
                            mutableUiState.value = mutableUiState.value.copy(
                                errorMessage = getApplication<Application>().getString(R.string.link_import_failed),
                            )
                        }
                    }
            }
        }
    }

    fun requestLinkImportCreditAction(noteId: String) {
        if (mutableUiState.value.subscriptionTier.equals("pro", ignoreCase = true)) {
            retryInsufficientCreditsLinkImport(noteId)
        } else {
            pendingLinkImportCreditNoteId = noteId
            mutablePaywallRequests.tryEmit(InsufficientCreditsTrigger.LinkImport)
        }
    }

    private fun resumePendingLinkImportAfterUpgrade(tier: String) {
        if (!tier.equals("pro", ignoreCase = true)) return
        val noteId = pendingLinkImportCreditNoteId ?: return
        pendingLinkImportCreditNoteId = null
        retryInsufficientCreditsLinkImport(noteId)
    }

    private fun retryInsufficientCreditsLinkImport(noteId: String) {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return
        viewModelScope.launch {
            if (!aiConsentManager.ensureConsent(AIConsentTrigger.LinkImport)) return@launch
            val note = notes.value.firstOrNull { it.id == noteId } ?: return@launch
            if (note.importStatus != "failed" || note.importErrorCode != "insufficient_credits") return@launch
            val url = note.sourceUrl ?: return@launch
            val host = note.sourceHost
                ?: runCatching { java.net.URI(url).host.orEmpty() }.getOrDefault(url)
            val source = LinkSourceDto(
                url = url,
                title = note.sourceTitle ?: host,
                platformID = note.sourcePlatformId ?: "web",
                platformName = note.sourcePlatformName ?: host,
                host = host,
                authorName = note.sourceAuthorName,
                authorHandle = note.sourceAuthorHandle,
            )
            runCatchingPreservingCancellation {
                notesRepository.importLink(
                    userId = session.user.id,
                    accessToken = session.accessToken,
                    url = url,
                    placeholder = note.content,
                    mediaLinkSections = mediaLinkSections.value,
                    noteId = note.id,
                    source = source,
                    contentLocale = configuredAppLanguageTag(),
                )
            }.onSuccess {
                BackgroundSyncScheduler.enqueueLinkImportRecovery(getApplication())
                refreshCredits()
                sync()
            }.onFailure { error ->
                if (error is SyncHttpException && error.statusCode == 402) {
                    refreshCredits()
                } else {
                    Log.w(TAG, "Retrying saved link import failed", error)
                    mutableUiState.value = mutableUiState.value.copy(
                        errorMessage = getApplication<Application>().getString(R.string.link_import_failed),
                    )
                }
            }
        }
    }

    fun sync() {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return
        viewModelScope.launch { syncSession(session) }
    }

    fun setEditorActive(active: Boolean) {
        editorActive = active
        if (active) {
            // Cancelling a poll after its HTTP commit is safe because protocol v4
            // retries the persisted mutation ID instead of guessing from timestamps.
            foregroundPollSyncJob?.cancel()
            foregroundPollSyncJob = null
        }
    }

    fun syncFromForegroundPoll() {
        if (editorActive || foregroundPollSyncJob?.isActive == true) return
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return
        foregroundPollSyncJob = viewModelScope.launch {
            if (!editorActive) syncSession(session)
        }
    }

    private suspend fun syncSession(session: AuthSession) {
        try {
            notesRepository.purgeExpiredTrash(session.user.id)
            notesRepository.sync(session.user.id, session.accessToken)
        } catch (cancellation: CancellationException) {
            throw cancellation
        } catch (error: Throwable) {
            Log.w(TAG, "Note sync failed", error)
            // Keep a network-constrained retry durable across process death.
            // If a foreground worker is already pending/running, unique KEEP
            // semantics avoid creating duplicate work.
            BackgroundSyncScheduler.enqueueForegroundSync(getApplication())
            if (currentUserId == session.user.id) {
                mutableUiState.value = mutableUiState.value.copy(
                    errorMessage = getApplication<Application>().getString(R.string.sync_error),
                )
            }
        }
    }

    /**
     * Hands durable share-extension work to Room. This mirrors iOS
     * `consumePendingShareImports`: a server job is adopted when available;
     * otherwise the exact same UUID is enqueued after sign-in/foregrounding.
     */
    fun consumePendingShareImports() {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return
        viewModelScope.launch { consumePendingShareImports(session) }
    }

    private suspend fun consumePendingShareImports(session: AuthSession) = pendingShareImportMutex.withLock {
        val pendingItems = try {
            pendingShareImportQueue.pending()
        } catch (error: Throwable) {
            Log.w(TAG, "Could not read pending shared links", error)
            mutableUiState.value = mutableUiState.value.copy(
                errorMessage = getApplication<Application>().getString(R.string.link_import_failed),
            )
            return@withLock
        }
        pendingItems.forEach { pending ->
            if (pending.ownerUserId != null && pending.ownerUserId != session.user.id) return@forEach
            if (notesRepository.note(session.user.id, pending.id) != null) {
                // A background sync can download the server-created note before
                // MainActivity resumes. It is still the newly shared note and must
                // trigger the same one-shot reveal as a foreground adoption.
                homeNoteRevealRequests.trySend(HomeNoteRevealRequest(session.user.id, pending.id))
                pendingShareImportAdoptions.trySend(
                    PendingShareImportAdoption(
                        userId = session.user.id,
                        noteId = pending.id,
                    ),
                )
                removePendingShareImport(pending.id)
                return@forEach
            }

            val placeholder = buildString {
                append("# ")
                append(getApplication<Application>().getString(R.string.quick_capture_link_import_placeholder_title))
                append("\n\n")
                append(
                    getApplication<Application>().getString(
                        R.string.quick_capture_link_import_placeholder_format,
                        pending.source.host.ifBlank { pending.url },
                    ),
                )
            }
            runCatchingPreservingCancellation {
                val jobId = pending.importJobId
                if (jobId != null) {
                    notesRepository.adoptPendingLinkImport(
                        userId = session.user.id,
                        noteId = pending.id,
                        placeholder = placeholder,
                        source = pending.source,
                        importJobId = jobId,
                        importStatus = pending.importStatus ?: "queued",
                        createdAt = pending.createdAt,
                    )
                } else {
                    if (!aiConsentManager.ensureConsent(AIConsentTrigger.LinkImport)) {
                        return@forEach
                    }
                    notesRepository.importLink(
                        userId = session.user.id,
                        accessToken = session.accessToken,
                        url = pending.url,
                        placeholder = placeholder,
                        mediaLinkSections = MediaLinkSectionsDto.TranscriptOnly,
                        noteId = pending.id,
                        source = pending.source,
                        contentLocale = configuredAppLanguageTag(),
                    )
                }
            }.onSuccess {
                homeNoteRevealRequests.trySend(HomeNoteRevealRequest(session.user.id, pending.id))
                pendingShareImportAdoptions.trySend(
                    PendingShareImportAdoption(
                        userId = session.user.id,
                        noteId = pending.id,
                    ),
                )
                removePendingShareImport(pending.id)
                BackgroundSyncScheduler.enqueueLinkImportRecovery(getApplication())
            }.onFailure { error ->
                Log.w(TAG, "Pending shared link hand-off failed", error)
                if (error is SyncHttpException && error.statusCode == 402) {
                    mutablePaywallRequests.tryEmit(InsufficientCreditsTrigger.LinkImport)
                    refreshCredits()
                }
                // `importLink` writes a visible failed placeholder before throwing.
                // Once that row exists, the durable hand-off has completed and must
                // not enqueue the same paid import again on every foreground event.
                if (notesRepository.note(session.user.id, pending.id) != null) {
                    homeNoteRevealRequests.trySend(HomeNoteRevealRequest(session.user.id, pending.id))
                    removePendingShareImport(pending.id)
                }
            }
        }
    }

    private fun removePendingShareImport(id: String) {
        try {
            pendingShareImportQueue.remove(id)
        } catch (error: Throwable) {
            Log.w(TAG, "Could not remove completed pending share $id", error)
            mutableUiState.value = mutableUiState.value.copy(
                errorMessage = getApplication<Application>().getString(R.string.link_import_failed),
            )
        }
    }

    suspend fun syncForPushDestination() {
        val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return
        val activeSession = refreshSessionIfNeeded(session) ?: return
        runCatchingPreservingCancellation {
            notesRepository.purgeExpiredTrash(activeSession.user.id)
            notesRepository.sync(activeSession.user.id, activeSession.accessToken)
        }.onFailure {
            Log.w(TAG, "Push destination sync failed", it)
            mutableUiState.value = mutableUiState.value.copy(
                errorMessage = getApplication<Application>().getString(R.string.sync_error),
            )
        }
    }

    private fun syncInitialNotes(session: com.sponteoai.chillscript.auth.AuthSession) {
        if (currentUserId == session.user.id) {
            mutableUiState.value = mutableUiState.value.copy(initialNotesSyncing = true)
        }
        viewModelScope.launch {
            try {
                runCatchingPreservingCancellation {
                    notesRepository.sync(session.user.id, session.accessToken)
                    notesRepository.purgeExpiredTrash(session.user.id)
                }.onFailure {
                    Log.w(TAG, "Initial note sync failed", it)
                    if (currentUserId == session.user.id) {
                        mutableUiState.value = mutableUiState.value.copy(
                            errorMessage = getApplication<Application>().getString(R.string.sync_error),
                        )
                    }
                }
            } finally {
                if (currentUserId == session.user.id) {
                    mutableUiState.value = mutableUiState.value.copy(initialNotesSyncing = false)
                }
            }
        }
    }

    private fun activateSession(session: AuthSession) {
        subscriptionRefresh.reset()
        if (currentUserId != session.user.id) cancelVoiceWork()
        mutablePendingRecordings.value = emptyList()
        mutableUiState.value = AppUiState(authState = AuthState.SignedIn(session))
        refreshPendingRecordings(session.user.id)
        startSessionRefreshLoop(session)
        consumePendingShareImports()
        syncInitialNotes(session)
        refreshSubscription()
        refreshCredits()
        refreshPushRegistration()
    }

    private suspend fun registerPushForSession(session: AuthSession) {
        runCatchingPreservingCancellation {
            pushNotifications.refreshRegistration(
                userId = session.user.id,
                accessToken = session.accessToken,
            )
        }.onFailure { Log.w(TAG, "Push device registration failed", it) }
    }

    private fun startSessionRefreshLoop(initialSession: AuthSession) {
        sessionRefreshJob?.cancel()
        sessionRefreshJob = viewModelScope.launch {
            var session = initialSession
            while (isActive && currentUserId == session.user.id) {
                val nowSeconds = System.currentTimeMillis() / 1_000L
                val expiresAt = session.expiresAt ?: (nowSeconds + session.expiresIn)
                val refreshAt = expiresAt - SESSION_REFRESH_LEEWAY_SECONDS
                delay(((refreshAt - nowSeconds).coerceAtLeast(1L)) * 1_000L)

                val current = (mutableUiState.value.authState as? AuthState.SignedIn)?.session
                    ?: return@launch
                val refreshed = refreshSessionIfNeeded(current, force = true) ?: return@launch
                if (refreshed.accessToken == current.accessToken) {
                    // A temporary network failure should not destroy a valid refresh token.
                    delay(SESSION_REFRESH_RETRY_MILLIS)
                }
                session = refreshed
            }
        }
    }

    private suspend fun refreshSessionIfNeeded(session: AuthSession, force: Boolean = false): AuthSession? =
        sessionRefreshMutex.withLock {
            val current = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: session
            val nowSeconds = System.currentTimeMillis() / 1_000L
            val expiresAt = current.expiresAt ?: (nowSeconds + current.expiresIn)
            if (!force && expiresAt - nowSeconds > SESSION_REFRESH_LEEWAY_SECONDS) return@withLock current

            runCatchingPreservingCancellation { authRepository.refresh(current) }
                .onSuccess { refreshed ->
                    mutableUiState.value = mutableUiState.value.copy(authState = AuthState.SignedIn(refreshed))
                }
                .fold(
                    onSuccess = { it },
                    onFailure = { error ->
                        val isRejectedRefresh = error is com.sponteoai.chillscript.auth.AuthException &&
                            error.statusCode in setOf(400, 401, 403)
                        if (isRejectedRefresh) {
                            cancelVoiceWork()
                            subscriptionRefresh.reset()
                            authRepository.signOut()
                            mutableUiState.value = AppUiState(authState = AuthState.SignedOut)
                            null
                        } else {
                            current
                        }
                    },
                )
        }

    fun clearError() { mutableUiState.value = mutableUiState.value.copy(errorMessage = null) }

    fun updateSearchQuery(query: String) {
        searchQuery.value = query.trim()
    }

    private fun startPendingImportMonitorIfNeeded() {
        if (pendingImportMonitor?.isActive == true) return
        pendingImportMonitor = viewModelScope.launch {
            try {
                repeat(40) {
                    if (notes.value.none { it.importStatus == "queued" || it.importStatus == "processing" }) return@launch
                    delay(3_000)
                    val session = (mutableUiState.value.authState as? AuthState.SignedIn)?.session ?: return@launch
                    notes.value
                        .filter { note -> note.isRecoverableOrphanedLinkImport() }
                        .forEach { note ->
                            val url = note.sourceUrl ?: return@forEach
                            runCatchingPreservingCancellation {
                                notesRepository.importLink(
                                    userId = session.user.id,
                                    accessToken = session.accessToken,
                                    url = url,
                                    placeholder = note.content,
                                    noteId = note.id,
                                    contentLocale = configuredAppLanguageTag(),
                                )
                            }.onFailure { error ->
                                Log.w(TAG, "Orphaned link import recovery failed", error)
                                if (error is SyncHttpException && error.statusCode == 402) refreshCredits()
                            }
                        }
                    runCatchingPreservingCancellation { notesRepository.sync(session.user.id, session.accessToken) }
                        .onFailure { Log.w(TAG, "Pending import poll failed", it) }
                }
                if (notes.value.any { it.importStatus == "queued" || it.importStatus == "processing" }) {
                    BackgroundSyncScheduler.enqueueLinkImportRecovery(getApplication())
                    mutableUiState.value = mutableUiState.value.copy(
                        errorMessage = getApplication<Application>().getString(R.string.sync_error),
                    )
                }
            } finally {
                pendingImportMonitor = null
            }
        }
    }

    private fun NoteEntity.isRecoverableOrphanedLinkImport(): Boolean {
        if (importStatus !in setOf("queued", "processing") || !importJobId.isNullOrBlank() || sourceUrl == null) {
            return false
        }
        val lastUpdated = runCatching { Instant.parse(updatedAt) }.getOrNull() ?: return true
        return Duration.between(lastUpdated, Instant.now()).seconds >= 30
    }

    private fun launchBusy(block: suspend () -> Unit) {
        viewModelScope.launch {
            mutableUiState.value = mutableUiState.value.copy(busy = true, errorMessage = null)
            runCatchingPreservingCancellation { block() }
                .onFailure {
                    Log.w(TAG, "App request failed", it)
                    mutableUiState.value = mutableUiState.value.copy(
                        errorMessage = getApplication<Application>().getString(R.string.common_request_failed),
                    )
                }
            mutableUiState.value = mutableUiState.value.copy(busy = false)
        }
    }

    private fun launchAuthBusy(operation: AuthOperation, block: suspend () -> Unit) {
        viewModelScope.launch {
            val tracksLogin = operation != AuthOperation.SendEmailCode
            val provider = when (operation) {
                AuthOperation.VerifyEmailCode -> "email_otp"
                AuthOperation.GoogleSignIn -> "google"
                AuthOperation.AppleSignIn -> "apple"
                AuthOperation.SendEmailCode -> "email_otp"
            }
            if (tracksLogin) ProductAnalytics.capture("login_started", mapOf("provider" to provider))
            mutableUiState.value = mutableUiState.value.copy(busy = true, errorMessage = null)
            runCatchingPreservingCancellation { block() }
                .onSuccess {
                    if (tracksLogin) ProductAnalytics.capture("login_completed", mapOf("provider" to provider))
                }
                .onFailure { error ->
                    Log.w(TAG, "Authentication request failed", error)
                    val failure = classifyAuthFailure(operation, error)
                    if (tracksLogin && failure != AuthFailure.Cancelled) {
                        ProductAnalytics.capture(
                            "login_failed",
                            mapOf("provider" to provider, "error_code" to failure.name.lowercase(Locale.ROOT)),
                        )
                    }
                    val messageResource = when (failure) {
                        AuthFailure.Cancelled -> null
                        AuthFailure.Network -> R.string.auth_login_error_network
                        AuthFailure.TooManyRequests -> R.string.auth_login_error_too_many_requests
                        AuthFailure.InvalidVerificationCode -> R.string.auth_login_error_invalid_verification_code
                        AuthFailure.SendCodeFailed -> R.string.auth_login_error_send_failed
                        AuthFailure.VerificationFailed -> R.string.auth_login_error_verification_failed
                        AuthFailure.GoogleSignInFailed -> R.string.auth_google_failed
                        AuthFailure.AppleSignInFailed -> R.string.auth_apple_failed
                    }
                    mutableUiState.value = mutableUiState.value.copy(
                        errorMessage = messageResource?.let {
                            getApplication<Application>().getString(it)
                        },
                    )
                }
            mutableUiState.value = mutableUiState.value.copy(busy = false)
        }
    }

    fun currentContentLocaleTag(): String = configuredAppLanguageTag()

    private fun configuredAppLanguageTag(): String {
        val configuredLocales = getApplication<Application>().resources.configuration.locales
        return configuredLocales.get(0)?.toLanguageTag()?.takeIf { it.isNotBlank() }
            ?: Locale.getDefault().toLanguageTag().ifBlank { "en" }
    }

    private companion object {
        const val TAG = "AppViewModel"
        const val SESSION_REFRESH_LEEWAY_SECONDS = 5 * 60L
        const val SESSION_REFRESH_RETRY_MILLIS = 30_000L
    }

    private fun markLatestEditorMutation(noteId: String): Long =
        noteMutationRequestCounter.incrementAndGet().also { requestId ->
            latestEditorSaveRequest[noteId] = requestId
        }

    private fun removeLegacyNoteConversationAccount(userId: String) {
        val root = java.io.File(getApplication<Application>().filesDir, "note_conversations")
        java.io.File(root, legacySha256Hex(userId.lowercase())).deleteRecursively()
    }

    private fun removeLegacyNoteConversationNote(userId: String, noteId: String) {
        val root = java.io.File(getApplication<Application>().filesDir, "note_conversations")
        java.io.File(java.io.File(root, legacySha256Hex(userId.lowercase())), "${legacySha256Hex(noteId)}.json").delete()
    }

    private fun legacySha256Hex(value: String): String =
        java.security.MessageDigest.getInstance("SHA-256")
            .digest(value.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
}
