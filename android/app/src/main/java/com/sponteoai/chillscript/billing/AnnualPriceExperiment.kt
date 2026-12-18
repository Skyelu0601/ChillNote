package com.sponteoai.chillscript.billing

import java.util.Locale

object AnnualPriceExperiment {
    const val ANNUAL_49_99 = "annual_49_99"
    const val ANNUAL_59_99 = "annual_59_99"
    const val OFFERING_49_99 = "post_login_two_page_trial_4999"
    const val OFFERING_59_99 = "post_login_two_page_trial_5999"
    const val BASE_PLAN_49_99 = "yearly49"
    const val BASE_PLAN_59_99 = "yearly"

    // New checkouts use $59.99. Keep existing subscriptions/trials on their
    // store-managed base plans so their agreed renewal prices are preserved.
    const val NEW_PURCHASE_VARIANT = ANNUAL_59_99
    const val NEW_PURCHASE_OFFERING_ID = OFFERING_59_99
    const val NEW_PURCHASE_BASE_PLAN_ID = BASE_PLAN_59_99

    fun variantFor(userId: String): String {
        // Retain the original assignment for historical analytics only.
        var hash = 0x811C9DC5L
        userId.lowercase(Locale.ROOT).toByteArray(Charsets.UTF_8).forEach { byte ->
            hash = hash xor (byte.toInt() and 0xFF).toLong()
            hash = (hash * 0x01000193L) and 0xFFFF_FFFFL
        }
        return if (hash % 100 < 50) ANNUAL_49_99 else ANNUAL_59_99
    }
}
