package com.sponteoai.chillscript.analytics

import android.content.Context
import android.os.Bundle
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.analytics.FirebaseAnalytics
import com.sponteoai.chillscript.BuildConfig
import com.sponteoai.chillscript.auth.AuthSession

internal class FirebaseSignUpAnalytics(context: Context) {
    private val applicationContext = context.applicationContext

    fun record(session: AuthSession, method: String, flowStartedAt: Long?) {
        if (BuildConfig.DEBUG || listOf(BuildConfig.FIREBASE_API_KEY, BuildConfig.FIREBASE_APP_ID,
                BuildConfig.FIREBASE_PROJECT_ID, BuildConfig.FIREBASE_SENDER_ID).any(String::isBlank)) return
        synchronized(RECORD_LOCK) {
            runCatching {
                if (FirebaseApp.initializeApp(applicationContext) == null) return
                val preferences = applicationContext.getSharedPreferences("firebase_signup_conversions", Context.MODE_PRIVATE)
                val analytics = FirebaseAnalytics.getInstance(applicationContext)
                SignUpTracker(
                    alreadyRecorded = { preferences.getBoolean(it, false) },
                    markRecorded = { preferences.edit().putBoolean(it, true).apply() },
                    emit = { signupMethod ->
                        analytics.logEvent(FirebaseAnalytics.Event.SIGN_UP, Bundle().apply {
                            putString(FirebaseAnalytics.Param.METHOD, signupMethod)
                        })
                    },
                ).record(
                    userId = session.user.id,
                    createdAt = session.user.createdAt,
                    method = method,
                    flowStartedAt = flowStartedAt,
                    completedAt = System.currentTimeMillis(),
                    serverIssuedAt = session.expiresAt?.let { (it - session.expiresIn) * 1_000L },
                )
            }.onFailure {
                // No session, email, token, or server response in analytics diagnostics.
                Log.w("FirebaseSignUpAnalytics", "Sign-up event could not be queued")
            }
        }
    }

    private companion object {
        val RECORD_LOCK = Any()
    }
}
