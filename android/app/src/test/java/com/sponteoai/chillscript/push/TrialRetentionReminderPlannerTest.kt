package com.sponteoai.chillscript.push

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneOffset

class TrialRetentionReminderPlannerTest {
    private val utc = ZoneOffset.UTC

    @Test
    fun activeSevenDayTrialPlansDay2AndDay5Reminders() {
        val now = Instant.parse("2026-12-16T14:00:00Z").toEpochMilli()
        val expiresAt = Instant.parse("2026-12-23T14:00:00Z").toEpochMilli()

        val planned = TrialRetentionReminderPlanner.plan(
            isActiveTrial = true,
            expiresAtMillis = expiresAt,
            nowMillis = now,
            zoneId = utc,
        )

        assertEquals(listOf(TrialRetentionReminderStep.Day2, TrialRetentionReminderStep.Day5), planned.map { it.step })
        assertEquals(Instant.parse("2026-12-18T14:00:00Z").toEpochMilli(), planned[0].fireAtMillis)
        assertEquals(Instant.parse("2026-12-21T14:00:00Z").toEpochMilli(), planned[1].fireAtMillis)
    }

    @Test
    fun lateNightTrialClampsRemindersToPoliteMorningHour() {
        val now = Instant.parse("2026-12-16T23:30:00Z").toEpochMilli()
        val expiresAt = Instant.parse("2026-12-23T23:30:00Z").toEpochMilli()

        val planned = TrialRetentionReminderPlanner.plan(
            isActiveTrial = true,
            expiresAtMillis = expiresAt,
            nowMillis = now,
            zoneId = utc,
        )

        assertEquals(listOf(TrialRetentionReminderStep.Day2, TrialRetentionReminderStep.Day5), planned.map { it.step })
        assertEquals(Instant.parse("2026-12-19T10:00:00Z").toEpochMilli(), planned[0].fireAtMillis)
        assertEquals(Instant.parse("2026-12-22T10:00:00Z").toEpochMilli(), planned[1].fireAtMillis)
    }

    @Test
    fun skipsReminderDayWhenUserAlreadyCreatedThatDay() {
        val now = Instant.parse("2026-12-18T09:00:00Z").toEpochMilli()
        val expiresAt = Instant.parse("2026-12-23T14:00:00Z").toEpochMilli()

        val planned = TrialRetentionReminderPlanner.plan(
            isActiveTrial = true,
            expiresAtMillis = expiresAt,
            nowMillis = now,
            lastCreationDayKey = "2026-12-18",
            zoneId = utc,
        )

        assertEquals(listOf(TrialRetentionReminderStep.Day5), planned.map { it.step })
    }

    @Test
    fun inactiveOrExpiredTrialPlansNothing() {
        val now = Instant.parse("2026-12-16T14:00:00Z").toEpochMilli()
        assertTrue(
            TrialRetentionReminderPlanner.plan(
                isActiveTrial = false,
                expiresAtMillis = Instant.parse("2026-12-23T14:00:00Z").toEpochMilli(),
                nowMillis = now,
                zoneId = utc,
            ).isEmpty(),
        )
        assertTrue(
            TrialRetentionReminderPlanner.plan(
                isActiveTrial = true,
                expiresAtMillis = Instant.parse("2026-12-15T14:00:00Z").toEpochMilli(),
                nowMillis = now,
                zoneId = utc,
            ).isEmpty(),
        )
    }
}
