package com.sponteoai.chillscript.ai

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.*
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AIConsentManagerTest {
    private class Store(var version: String? = null) : AIConsentStore {
        val proactivelyPromptedUsers = mutableSetOf<String>()
        override fun acceptedVersion() = version
        override fun accept(version: String) { this.version = version }
        override fun clearAcceptance() { version = null }
        override fun hasPromptedProactively(userId: String) = userId in proactivelyPromptedUsers
        override fun markPromptedProactively(userId: String) { proactivelyPromptedUsers += userId }
        override fun reset() {
            version = null
            proactivelyPromptedUsers.clear()
        }
    }

    @Test fun proactivePromptRunsOncePerUserAndLinkImportStillRequiresConsent() = runTest {
        val store = Store()
        val triggers = mutableListOf<String>()
        val manager = AIConsentManager(store) { event, props ->
            if (event == "ai_consent_prompted") {
                triggers += props["trigger"].toString()
            }
        }

        val first = async { manager.promptProactivelyIfNeeded("user-1") }
        runCurrent()
        assertEquals(AIConsentTrigger.Onboarding, manager.prompt.value?.trigger)
        manager.decline()
        first.await()
        assertFalse(manager.hasAcceptedCurrentVersion())

        // Second proactive call for same user does not nag again.
        manager.promptProactivelyIfNeeded("user-1")
        assertNull(manager.prompt.value)
        assertEquals(listOf("onboarding"), triggers)

        // Explicit link import trigger still prompts and accepts cleanly.
        val linkImport = async { manager.ensureConsent(AIConsentTrigger.LinkImport) }
        runCurrent()
        assertEquals(AIConsentTrigger.LinkImport, manager.prompt.value?.trigger)
        manager.accept()
        assertTrue(linkImport.await())
        assertEquals(listOf("onboarding", "link_import"), triggers)

        manager.resetConsent()
        assertFalse(manager.hasAcceptedCurrentVersion())
    }

    @Test fun declineThenRetryPromptsAndAcceptanceSurvivesNewManager() = runTest {
        val store = Store()
        val events = mutableListOf<String>()
        val manager = AIConsentManager(store) { event, _ -> events += event }
        val first = async { manager.ensureConsent(AIConsentTrigger.Text) }
        runCurrent()
        val firstId = manager.prompt.value!!.id
        manager.decline(firstId)
        assertFalse(first.await())
        val second = async { manager.ensureConsent(AIConsentTrigger.Text) }
        runCurrent()
        val secondId = manager.prompt.value!!.id
        assertNotEquals(firstId, secondId)
        manager.decline(firstId)
        assertEquals(secondId, manager.prompt.value!!.id)
        manager.accept(secondId)
        assertTrue(second.await())
        assertTrue(AIConsentManager(store) { _, _ -> }.ensureConsent(AIConsentTrigger.Audio))
        assertEquals(listOf("ai_consent_prompted", "ai_consent_declined", "ai_consent_prompted", "ai_consent_accepted"), events)
    }

    @Test fun concurrentRequestsSharePromptAndCancellationDoesNotAccept() = runTest {
        val store = Store()
        val manager = AIConsentManager(store) { _, _ -> }
        val first = async { manager.ensureConsent(AIConsentTrigger.Text) }
        runCurrent()
        val id = manager.prompt.value!!.id
        val second = async { manager.ensureConsent(AIConsentTrigger.Audio) }
        runCurrent()
        assertEquals(id, manager.prompt.value!!.id)
        first.cancel()
        runCurrent()
        assertEquals(id, manager.prompt.value!!.id)
        manager.accept(id)
        assertTrue(second.await())
        assertTrue(first.isCancelled)
    }

    @Test fun cancellingLastRequestDismissesWithoutSavingConsent() = runTest {
        val store = Store("old-version")
        val manager = AIConsentManager(store) { _, _ -> }
        val request = async { manager.ensureConsent(AIConsentTrigger.Text) }
        runCurrent()
        assertNotNull(manager.prompt.value)
        request.cancel()
        runCurrent()
        assertNull(manager.prompt.value)
        manager.accept()
        assertFalse(manager.hasAcceptedCurrentVersion())
    }

    @Test fun acceptDirectlyAndRevokeConsentPreservesProactivePromptState() = runTest {
        val store = Store()
        val events = mutableListOf<String>()
        val manager = AIConsentManager(store) { event, _ -> events += event }

        // User already saw the proactive prompt once and declined.
        val proactive = async { manager.promptProactivelyIfNeeded("user-settings") }
        runCurrent()
        manager.decline()
        proactive.await()
        assertFalse(manager.hasAccepted.value)

        // Turning toggle ON in Settings accepts directly and updates StateFlow.
        manager.acceptDirectly(AIConsentTrigger.Settings)
        assertTrue(manager.hasAccepted.value)
        assertTrue(manager.hasAcceptedCurrentVersion())

        // Turning toggle OFF in Settings revokes consent without resetting proactive flag.
        manager.revokeConsent()
        assertFalse(manager.hasAccepted.value)
        assertFalse(manager.hasAcceptedCurrentVersion())

        // Returning to Home must NOT re-nag proactively.
        manager.promptProactivelyIfNeeded("user-settings")
        assertNull(manager.prompt.value)

        // Triggering an explicit AI feature after revocation DOES prompt again.
        val explicit = async { manager.ensureConsent(AIConsentTrigger.Text) }
        runCurrent()
        assertEquals(AIConsentTrigger.Text, manager.prompt.value?.trigger)
        manager.decline()
        assertFalse(explicit.await())

        assertTrue("ai_consent_accepted" in events)
        assertTrue("ai_consent_revoked" in events)
    }
}
