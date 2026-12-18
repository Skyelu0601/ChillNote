package com.sponteoai.chillscript.billing

import org.junit.Assert.assertEquals
import org.junit.Test

class AnnualPriceExperimentTest {
    @Test
    fun assignmentIsStableAndCaseInsensitive() {
        val userId = "A3B9CB58-0B4C-43DA-9BE2-2F18AA6743EA"

        assertEquals(
            AnnualPriceExperiment.variantFor(userId),
            AnnualPriceExperiment.variantFor(userId.lowercase()),
        )
    }

    @Test
    fun knownAssignmentsMatchIos() {
        assertEquals(AnnualPriceExperiment.ANNUAL_49_99, AnnualPriceExperiment.variantFor("user-0"))
        assertEquals(AnnualPriceExperiment.ANNUAL_59_99, AnnualPriceExperiment.variantFor("user-2"))
    }

    @Test
    fun newPurchasesUse5999EvenForTheFormer4999Group() {
        assertEquals(AnnualPriceExperiment.ANNUAL_49_99, AnnualPriceExperiment.variantFor("user-0"))
        assertEquals("annual_59_99", AnnualPriceExperiment.NEW_PURCHASE_VARIANT)
        assertEquals("post_login_two_page_trial_5999", AnnualPriceExperiment.NEW_PURCHASE_OFFERING_ID)
        assertEquals("yearly", AnnualPriceExperiment.NEW_PURCHASE_BASE_PLAN_ID)
    }
}
