package com.sponteoai.chillscript.ai

import android.content.Context
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import com.sponteoai.chillscript.analytics.ProductAnalytics
import java.util.UUID

enum class AIConsentTrigger(val analyticsName: String) {
    Audio("audio"),
    Text("text"),
    LinkImport("link_import"),
    Onboarding("onboarding"),
    Settings("settings"),
}

data class AIConsentPrompt(val trigger: AIConsentTrigger, val id: UUID = UUID.randomUUID())

internal interface AIConsentStore {
    fun acceptedVersion(): String?
    fun accept(version: String)
    fun clearAcceptance() {}
    fun hasPromptedProactively(userId: String): Boolean = false
    fun markPromptedProactively(userId: String) {}
    fun reset() {}
}

class AIConsentManager internal constructor(
    private val store: AIConsentStore,
    private val capture: (String, Map<String, Any>) -> Unit = ProductAnalytics::capture,
) {
    constructor(context: Context) : this(object : AIConsentStore {
        private val preferences = context.getSharedPreferences("ai_data_consent", Context.MODE_PRIVATE)
        override fun acceptedVersion(): String? = preferences.getString(KEY_ACCEPTED_VERSION, null)
        override fun accept(version: String) {
            preferences.edit().putString(KEY_ACCEPTED_VERSION, version)
                .putLong(KEY_ACCEPTED_AT, System.currentTimeMillis()).apply()
        }
        override fun clearAcceptance() {
            preferences.edit()
                .remove(KEY_ACCEPTED_VERSION)
                .remove(KEY_ACCEPTED_AT)
                .apply()
        }
        override fun hasPromptedProactively(userId: String): Boolean =
            preferences.getBoolean(proactiveKey(userId), false)
        override fun markPromptedProactively(userId: String) {
            preferences.edit().putBoolean(proactiveKey(userId), true).apply()
        }
        override fun reset() {
            preferences.edit().clear().apply()
        }
        private fun proactiveKey(userId: String) =
            KEY_PROACTIVELY_PROMPTED_PREFIX + userId.trim().lowercase()
    })
    private val mutablePrompt = MutableStateFlow<AIConsentPrompt?>(null)
    val prompt: StateFlow<AIConsentPrompt?> = mutablePrompt.asStateFlow()
    private val mutableHasAccepted = MutableStateFlow(store.acceptedVersion() == CURRENT_VERSION)
    val hasAccepted: StateFlow<Boolean> = mutableHasAccepted.asStateFlow()
    private val pendingRequests = mutableListOf<CompletableDeferred<Boolean>>()

    fun hasAcceptedCurrentVersion(): Boolean =
        store.acceptedVersion() == CURRENT_VERSION

    fun markAcceptedFromServerIfNeeded() {
        synchronized(pendingRequests) {
            if (!hasAcceptedCurrentVersion()) {
                store.accept(CURRENT_VERSION)
                mutableHasAccepted.value = true
            }
        }
    }

    fun acceptDirectly(trigger: AIConsentTrigger = AIConsentTrigger.Settings) {
        val requests = synchronized(pendingRequests) {
            store.accept(CURRENT_VERSION)
            mutableHasAccepted.value = true
            capture("ai_consent_accepted", mapOf(
                "trigger" to trigger.analyticsName,
                "consent_version" to CURRENT_VERSION,
                "diagnostic_schema" to 2,
            ))
            mutablePrompt.value = null
            pendingRequests.toList().also { pendingRequests.clear() }
        }
        requests.forEach { it.complete(true) }
    }

    fun revokeConsent() {
        val requests = synchronized(pendingRequests) {
            store.clearAcceptance()
            mutableHasAccepted.value = false
            capture("ai_consent_revoked", mapOf(
                "trigger" to AIConsentTrigger.Settings.analyticsName,
                "consent_version" to CURRENT_VERSION,
                "diagnostic_schema" to 2,
            ))
            mutablePrompt.value = null
            pendingRequests.toList().also { pendingRequests.clear() }
        }
        requests.forEach { it.complete(false) }
    }

    suspend fun promptProactivelyIfNeeded(userId: String) {
        val normalized = userId.trim().lowercase()
        if (normalized.isEmpty()) return
        val shouldPrompt = synchronized(pendingRequests) {
            if (hasAcceptedCurrentVersion() || store.hasPromptedProactively(normalized)) {
                false
            } else {
                store.markPromptedProactively(normalized)
                true
            }
        }
        if (shouldPrompt) {
            ensureConsent(AIConsentTrigger.Onboarding)
        }
    }

    suspend fun ensureConsent(trigger: AIConsentTrigger): Boolean {
        currentCoroutineContext().ensureActive()
        val request = CompletableDeferred<Boolean>()
        synchronized(pendingRequests) {
            if (hasAcceptedCurrentVersion()) {
                mutableHasAccepted.value = true
                return true
            }
            pendingRequests += request
            if (mutablePrompt.value == null) {
                val prompt = AIConsentPrompt(trigger)
                mutablePrompt.value = prompt
                capture("ai_consent_prompted", properties(prompt))
            }
        }
        return try {
            request.await().also { currentCoroutineContext().ensureActive() }
        } finally {
            synchronized(pendingRequests) {
                pendingRequests.remove(request)
                if (pendingRequests.isEmpty()) mutablePrompt.value = null
            }
            request.cancel()
        }
    }

    fun accept(promptId: UUID? = null) = completePendingRequests(true, promptId)

    fun decline(promptId: UUID? = null) = completePendingRequests(false, promptId)

    fun resetConsent() {
        val requests = synchronized(pendingRequests) {
            store.reset()
            mutableHasAccepted.value = false
            mutablePrompt.value = null
            pendingRequests.toList().also { pendingRequests.clear() }
        }
        requests.forEach { it.complete(false) }
    }

    private fun completePendingRequests(accepted: Boolean, promptId: UUID?) {
        val requests = synchronized(pendingRequests) {
            val prompt = mutablePrompt.value ?: return
            if (promptId != null && prompt.id != promptId) return
            if (accepted) {
                store.accept(CURRENT_VERSION)
                mutableHasAccepted.value = true
            }
            capture(if (accepted) "ai_consent_accepted" else "ai_consent_declined", properties(prompt))
            mutablePrompt.value = null
            pendingRequests.toList().also { pendingRequests.clear() }
        }
        requests.forEach { it.complete(accepted) }
    }

    private fun properties(prompt: AIConsentPrompt): Map<String, Any> = mapOf(
        "trigger" to prompt.trigger.analyticsName,
        "consent_version" to CURRENT_VERSION,
        "diagnostic_schema" to 2,
    )

    companion object {
        const val CURRENT_VERSION = "v1"
        private const val KEY_ACCEPTED_VERSION = "ai_data_consent_version_accepted"
        private const val KEY_ACCEPTED_AT = "ai_data_consent_accepted_at"
        private const val KEY_PROACTIVELY_PROMPTED_PREFIX = "ai_data_consent_proactively_prompted."
    }
}
