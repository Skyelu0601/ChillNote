package com.sponteoai.chillscript.auth

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ReviewLoginTest {
    @Test
    fun onlyPlayReviewUsesPassword() {
        assertTrue(usesReviewPassword(" AndroidReview@chillnoteai.com "))
        listOf("", "user@example.org", "androidreview+tag@chillnoteai.com",
            "androidreview@chillnoteai.com.example.org", "appreview@chillnoteai.com"
        ).forEach { assertFalse(usesReviewPassword(it)) }
    }
}
