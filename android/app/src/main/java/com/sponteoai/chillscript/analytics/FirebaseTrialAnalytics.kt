package com.sponteoai.chillscript.analytics

import android.content.Context
import android.os.Bundle
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.analytics.FirebaseAnalytics
import com.sponteoai.chillscript.BuildConfig

/** Google Ads acquisition signal. No account IDs, purchase tokens, or user content are sent. */
internal object FirebaseTrialAnalytics {
    private var tracker: TrialStartTracker? = null

    fun configure(context: Context) {
        if (tracker != null) return
        if (listOf(BuildConfig.FIREBASE_API_KEY, BuildConfig.FIREBASE_APP_ID,
                BuildConfig.FIREBASE_PROJECT_ID, BuildConfig.FIREBASE_SENDER_ID).any(String::isBlank)) return
        runCatching {
            if (FirebaseApp.initializeApp(context.applicationContext) == null) return
            val analytics = FirebaseAnalytics.getInstance(context.applicationContext)
            // Manifest defaults to disabled; development installs must not train production ads.
            analytics.setAnalyticsCollectionEnabled(!BuildConfig.DEBUG)
            if (BuildConfig.DEBUG) return
            val preferences = context.getSharedPreferences("firebase_trial_conversions", Context.MODE_PRIVATE)
            tracker = TrialStartTracker(
                alreadyRecorded = { preferences.getBoolean(it, false) },
                markRecorded = { preferences.edit().putBoolean(it, true).apply() },
                emit = { productId ->
                    analytics.logEvent("start_trial", Bundle().apply {
                        putString(FirebaseAnalytics.Param.ITEM_ID, productId)
                    })
                },
            )
        }.onFailure { Log.w("FirebaseTrialAnalytics", "Trial analytics initialization failed", it) }
    }

    fun recordCheckout(
        productId: String,
        purchaseToken: String,
        active: Boolean,
        trial: Boolean,
        matchingProduct: Boolean,
        playStore: Boolean,
        sandbox: Boolean,
    ) {
        // Analytics failures must never interrupt a successful purchase or backend refresh.
        runCatching {
            tracker?.recordCheckout(productId, purchaseToken, active, trial, matchingProduct, playStore, sandbox)
        }.onFailure { Log.w("FirebaseTrialAnalytics", "Trial event could not be queued", it) }
    }
}
