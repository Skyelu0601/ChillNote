package com.sponteoai.chillscript.analytics

import java.security.MessageDigest

/** Local deduplication only; purchase tokens and their hashes never leave the device here. */
internal class TrialStartTracker(
    private val alreadyRecorded: (String) -> Boolean,
    private val markRecorded: (String) -> Unit,
    private val emit: (String) -> Unit,
) {
    @Synchronized
    fun recordCheckout(
        productId: String,
        purchaseToken: String,
        active: Boolean,
        trial: Boolean,
        matchingProduct: Boolean,
        playStore: Boolean,
        sandbox: Boolean,
    ) {
        if (!active || !trial || !matchingProduct || !playStore || sandbox || purchaseToken.isBlank()) return
        val key = MessageDigest.getInstance("SHA-256").digest(purchaseToken.toByteArray())
            .joinToString("") { "%02x".format(it) }
        if (alreadyRecorded(key)) return
        emit(productId)
        markRecorded(key)
    }
}
