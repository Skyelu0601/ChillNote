package com.sponteoai.chillscript.analytics

import org.junit.Assert.assertEquals
import org.junit.Test

class RevenueAttributionLinkTest {
    private var user = "customer-a"
    private var readyCount = 0
    private val identifiers = mutableListOf<String>()
    private fun link(setId: (String) -> Unit = identifiers::add) = RevenueAttributionLink(
        expectedUserId = user,
        currentUserId = { user },
        setInstanceId = setId,
        onReady = { readyCount++ },
    )

    @Test fun identityIsAttachedBeforeCheckoutContinues() {
        val link = RevenueAttributionLink(user, { user }, identifiers::add) {
            assertEquals(listOf("analytics-instance"), identifiers)
            readyCount++
        }
        link.finish("analytics-instance")
        link.finish("analytics-instance")
        assertEquals(1, readyCount)
        assertEquals(1, identifiers.size)
    }

    @Test fun timeoutAllowsCheckoutAndLateIdentityDoesNotRepeatIt() {
        val link = link()
        link.finish(null)
        assertEquals(1, readyCount)
        link.finish("analytics-instance")
        assertEquals(listOf("analytics-instance"), identifiers)
        assertEquals(1, readyCount)
    }

    @Test fun accountSwitchRejectsStaleResponse() {
        val link = link()
        user = "customer-b"
        link.finish("analytics-instance")
        assertEquals(emptyList<String>(), identifiers)
        assertEquals(1, readyCount)
    }

    @Test fun missingIdAndSdkFailureDoNotBlockCheckout() {
        link().finish(" ")
        link { throw IllegalStateException("sdk unavailable") }.finish("analytics-instance")
        assertEquals(emptyList<String>(), identifiers)
        assertEquals(2, readyCount)
    }
}
