package com.sponteoai.chillscript.analytics

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class TrialStartTrackerTest {
    private val recorded = mutableSetOf<String>()
    private val events = mutableListOf<String>()
    private fun tracker(emit: (String) -> Unit = events::add) = TrialStartTracker(
        alreadyRecorded = recorded::contains,
        markRecorded = { recorded.add(it) },
        emit = emit,
    )

    private fun checkout(
        tracker: TrialStartTracker = tracker(),
        token: String = "private-purchase-token",
        active: Boolean = true,
        trial: Boolean = true,
        matchingProduct: Boolean = true,
        playStore: Boolean = true,
        sandbox: Boolean = false,
    ) = tracker.recordCheckout("annual", token, active, trial, matchingProduct, playStore, sandbox)

    @Test fun verifiedTrialIsRecordedOnceAcrossTrackerRecreation() {
        checkout()
        checkout(tracker = tracker())
        assertEquals(listOf("annual"), events)
        assertEquals(1, recorded.size)
        assertFalse(recorded.single().contains("private-purchase-token"))
    }

    @Test fun paidInactiveMismatchedOtherStoreAndSandboxPurchasesAreExcluded() {
        checkout(active = false)
        checkout(trial = false)
        checkout(matchingProduct = false)
        checkout(playStore = false)
        checkout(sandbox = true)
        checkout(token = "")
        assertEquals(emptyList<String>(), events)
        assertEquals(emptySet<String>(), recorded)
    }

    @Test fun distinctPurchasesAreNotDeduplicatedTogether() {
        checkout(token = "first")
        checkout(token = "second")
        assertEquals(listOf("annual", "annual"), events)
    }

    @Test fun failedQueueDoesNotMarkPurchaseAsRecorded() {
        runCatching { checkout(tracker = tracker { throw IllegalStateException("unavailable") }) }
        assertEquals(emptySet<String>(), recorded)
        checkout()
        assertEquals(listOf("annual"), events)
    }
}
