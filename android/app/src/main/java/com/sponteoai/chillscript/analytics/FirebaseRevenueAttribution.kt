package com.sponteoai.chillscript.analytics

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.google.firebase.analytics.FirebaseAnalytics
import com.revenuecat.purchases.Purchases
import com.sponteoai.chillscript.BuildConfig

/** Links server-side subscription events to the installation measured by Firebase Analytics. */
internal object FirebaseRevenueAttribution {
    private val mainHandler = Handler(Looper.getMainLooper())

    fun sync(context: Context, onReady: () -> Unit = {}) {
        if (BuildConfig.DEBUG || !Purchases.isConfigured ||
            listOf(BuildConfig.FIREBASE_API_KEY, BuildConfig.FIREBASE_APP_ID,
                BuildConfig.FIREBASE_PROJECT_ID, BuildConfig.FIREBASE_SENDER_ID).any(String::isBlank)
        ) {
            onReady()
            return
        }
        val purchases = Purchases.sharedInstance
        val link = RevenueAttributionLink(
            expectedUserId = purchases.appUserID,
            currentUserId = { purchases.appUserID },
            setInstanceId = { purchases.setFirebaseAppInstanceID(it) },
            onReady = onReady,
        )
        // Analytics must not indefinitely delay login, restore, or checkout, even when offline.
        val timeout = Runnable { link.finish(null) }
        mainHandler.postDelayed(timeout, 1_500)
        runCatching {
            FirebaseAnalytics.getInstance(context.applicationContext).appInstanceId
                .addOnCompleteListener { task ->
                    mainHandler.removeCallbacks(timeout)
                    link.finish(if (task.isSuccessful) task.result else null)
                }
        }.onFailure {
            mainHandler.removeCallbacks(timeout)
            Log.w("FirebaseRevenue", "Analytics identity unavailable")
            link.finish(null)
        }
    }
}
