package com.sponteoai.chillscript.analytics

/** Called on the main thread by the Firebase task and the bounded timeout. */
internal class RevenueAttributionLink(
    private val expectedUserId: String,
    private val currentUserId: () -> String,
    private val setInstanceId: (String) -> Unit,
    private val onReady: () -> Unit,
) {
    private var ready = false
    private var linked = false

    fun finish(instanceId: String?) {
        // A late response may still link the same customer, but must never restart checkout
        // or attach the identifier to a customer who signed in while the request was running.
        runCatching {
            if (!linked && !instanceId.isNullOrBlank() && currentUserId() == expectedUserId) {
                setInstanceId(instanceId)
                linked = true
            }
        }
        if (!ready) {
            ready = true
            onReady()
        }
    }
}
