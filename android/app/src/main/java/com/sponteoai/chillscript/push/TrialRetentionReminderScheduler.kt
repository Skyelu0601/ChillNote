package com.sponteoai.chillscript.push

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.sponteoai.chillscript.MainActivity
import com.sponteoai.chillscript.R
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.TimeUnit

enum class TrialRetentionReminderStep(
    val id: String,
    val daysBeforeExpiration: Long,
    val notificationId: Int,
) {
    Day2("day2", daysBeforeExpiration = 5L, notificationId = 7102),
    Day5("day5", daysBeforeExpiration = 2L, notificationId = 7105);

    val workName: String get() = "trial_retention_reminder_$id"
}

data class PlannedTrialRetentionReminder(
    val step: TrialRetentionReminderStep,
    val fireAtMillis: Long,
    val localDayKey: String,
)

object TrialRetentionReminderPlanner {
    private const val MinimumLeadTimeMillis = 5 * 60 * 1_000L
    private const val EarliestHour = 10
    private const val LatestHour = 20
    private val DayFormatter: DateTimeFormatter = DateTimeFormatter.ISO_LOCAL_DATE

    fun localDayKey(epochMillis: Long, zoneId: ZoneId = ZoneId.systemDefault()): String =
        Instant.ofEpochMilli(epochMillis).atZone(zoneId).toLocalDate().format(DayFormatter)

    fun plan(
        isActiveTrial: Boolean,
        expiresAtMillis: Long?,
        nowMillis: Long = System.currentTimeMillis(),
        lastCreationDayKey: String? = null,
        zoneId: ZoneId = ZoneId.systemDefault(),
    ): List<PlannedTrialRetentionReminder> {
        if (!isActiveTrial || expiresAtMillis == null || expiresAtMillis <= nowMillis) return emptyList()
        val expiresZoned = Instant.ofEpochMilli(expiresAtMillis).atZone(zoneId)

        return TrialRetentionReminderStep.entries.mapNotNull { step ->
            val rawTarget = expiresZoned.minusDays(step.daysBeforeExpiration)
            val clamped = clampToPoliteDaytime(rawTarget)
            val fireMillis = clamped.toInstant().toEpochMilli()
            if (fireMillis - nowMillis < MinimumLeadTimeMillis || fireMillis >= expiresAtMillis) {
                return@mapNotNull null
            }
            val dayKey = clamped.toLocalDate().format(DayFormatter)
            if (lastCreationDayKey != null && lastCreationDayKey == dayKey) {
                return@mapNotNull null
            }
            PlannedTrialRetentionReminder(
                step = step,
                fireAtMillis = fireMillis,
                localDayKey = dayKey,
            )
        }
    }

    private fun clampToPoliteDaytime(zoned: java.time.ZonedDateTime): java.time.ZonedDateTime {
        val hour = zoned.hour
        return when {
            hour < EarliestHour -> zoned.withHour(EarliestHour).withMinute(0).withSecond(0).withNano(0)
            hour >= LatestHour -> zoned.plusDays(1).withHour(EarliestHour).withMinute(0).withSecond(0).withNano(0)
            else -> zoned
        }
    }
}

object TrialRetentionReminderScheduler {
    private const val PrefsName = "trial_retention_reminders"
    private const val KeyLastCreationDay = "last_creation_day"
    private const val KeyScheduledFingerprint = "scheduled_fingerprint"
    private const val KeyScheduledDayPrefix = "scheduled_day_"

    internal const val InputStep = "step"
    internal const val InputExpiresAtMillis = "expires_at_millis"
    internal const val InputLocalDayKey = "local_day_key"

    fun syncTrialState(
        context: Context,
        userId: String?,
        isActiveTrial: Boolean,
        expiresAtMillis: Long?,
        nowMillis: Long = System.currentTimeMillis(),
    ) {
        val appContext = context.applicationContext
        if (!isActiveTrial || userId.isNullOrBlank() || expiresAtMillis == null || expiresAtMillis <= nowMillis) {
            cancelAll(appContext)
            return
        }

        val prefs = appContext.getSharedPreferences(PrefsName, Context.MODE_PRIVATE)
        val lastCreationDay = prefs.getString(KeyLastCreationDay, null)
        val planned = TrialRetentionReminderPlanner.plan(
            isActiveTrial = true,
            expiresAtMillis = expiresAtMillis,
            nowMillis = nowMillis,
            lastCreationDayKey = lastCreationDay,
        )
        val fingerprint = "${userId.lowercase(Locale.ROOT)}|$expiresAtMillis|" +
            planned.joinToString(",") { "${it.step.id}:${it.localDayKey}" }
        if (prefs.getString(KeyScheduledFingerprint, null) == fingerprint) return

        val workManager = WorkManager.getInstance(appContext)
        val plannedSteps = planned.associateBy { it.step }
        val editor = prefs.edit()

        TrialRetentionReminderStep.entries.forEach { step ->
            val item = plannedSteps[step]
            if (item == null) {
                workManager.cancelUniqueWork(step.workName)
                editor.remove(KeyScheduledDayPrefix + step.id)
            } else {
                val delayMillis = (item.fireAtMillis - nowMillis).coerceAtLeast(0L)
                val request = OneTimeWorkRequestBuilder<TrialRetentionReminderWorker>()
                    .setInitialDelay(delayMillis, TimeUnit.MILLISECONDS)
                    .setInputData(
                        Data.Builder()
                            .putString(InputStep, step.id)
                            .putLong(InputExpiresAtMillis, expiresAtMillis)
                            .putString(InputLocalDayKey, item.localDayKey)
                            .build(),
                    )
                    .build()
                workManager.enqueueUniqueWork(step.workName, ExistingWorkPolicy.REPLACE, request)
                editor.putString(KeyScheduledDayPrefix + step.id, item.localDayKey)
            }
        }
        editor.putString(KeyScheduledFingerprint, fingerprint).apply()
    }

    fun recordCreationActivity(context: Context, nowMillis: Long = System.currentTimeMillis()) {
        val appContext = context.applicationContext
        val prefs = appContext.getSharedPreferences(PrefsName, Context.MODE_PRIVATE)
        val todayKey = TrialRetentionReminderPlanner.localDayKey(nowMillis)
        val editor = prefs.edit().putString(KeyLastCreationDay, todayKey)
        val workManager = WorkManager.getInstance(appContext)

        TrialRetentionReminderStep.entries.forEach { step ->
            if (prefs.getString(KeyScheduledDayPrefix + step.id, null) == todayKey) {
                workManager.cancelUniqueWork(step.workName)
                editor.remove(KeyScheduledDayPrefix + step.id)
            }
        }
        editor.apply()
    }

    fun cancelAll(context: Context) {
        val appContext = context.applicationContext
        val workManager = WorkManager.getInstance(appContext)
        val editor = appContext.getSharedPreferences(PrefsName, Context.MODE_PRIVATE).edit()
        TrialRetentionReminderStep.entries.forEach { step ->
            workManager.cancelUniqueWork(step.workName)
            editor.remove(KeyScheduledDayPrefix + step.id)
        }
        editor.remove(KeyScheduledFingerprint).apply()
    }

    internal fun hasCreatedOnDay(context: Context, dayKey: String): Boolean {
        val prefs = context.applicationContext.getSharedPreferences(PrefsName, Context.MODE_PRIVATE)
        return prefs.getString(KeyLastCreationDay, null) == dayKey
    }
}

class TrialRetentionReminderWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        val stepId = inputData.getString(TrialRetentionReminderScheduler.InputStep) ?: return Result.success()
        val step = TrialRetentionReminderStep.entries.firstOrNull { it.id == stepId } ?: return Result.success()
        val expiresAtMillis = inputData.getLong(TrialRetentionReminderScheduler.InputExpiresAtMillis, 0L)
        val nowMillis = System.currentTimeMillis()
        if (expiresAtMillis <= nowMillis) return Result.success()

        val todayKey = TrialRetentionReminderPlanner.localDayKey(nowMillis)
        if (TrialRetentionReminderScheduler.hasCreatedOnDay(applicationContext, todayKey)) {
            return Result.success()
        }
        if (!PushNotificationManager.hasNotificationPermission(applicationContext)) {
            return Result.success()
        }

        PushNotificationManager.createNotificationChannel(applicationContext)
        val titleRes = when (step) {
            TrialRetentionReminderStep.Day2 -> R.string.trial_retention_day2_title
            TrialRetentionReminderStep.Day5 -> R.string.trial_retention_day5_title
        }
        val bodyRes = when (step) {
            TrialRetentionReminderStep.Day2 -> R.string.trial_retention_day2_body
            TrialRetentionReminderStep.Day5 -> R.string.trial_retention_day5_body
        }
        val title = applicationContext.getString(titleRes)
        val body = applicationContext.getString(bodyRes)

        val launchIntent = Intent(applicationContext, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(PushContract.DATA_KIND, "trial_retention")
        }
        val pendingIntent = PendingIntent.getActivity(
            applicationContext,
            step.notificationId,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(applicationContext, PushContract.CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher_monochrome)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .build()
        NotificationManagerCompat.from(applicationContext).notify(step.notificationId, notification)
        return Result.success()
    }
}
