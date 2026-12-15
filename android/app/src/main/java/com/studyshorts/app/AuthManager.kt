package com.studyshorts.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import com.google.android.gms.auth.GoogleAuthException
import com.google.android.gms.auth.GoogleAuthUtil
import com.google.android.gms.auth.UserRecoverableAuthException
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInClient
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.Scope
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Google sign-in + OAuth token provider.
 *
 * Scopes: spreadsheets (read/write), drive.readonly (image sync + thumbnails).
 * Token acquisition uses GoogleAuthUtil.getToken which caches and refreshes
 * internally; on 401 the JS bridge calls refreshAccessToken() which clears
 * the cached token first.
 */
class AuthManager(private val activity: Activity) {

    companion object {
        const val SCOPE_STRING =
            "oauth2:https://www.googleapis.com/auth/spreadsheets " +
                "https://www.googleapis.com/auth/drive.readonly " +
                "https://www.googleapis.com/auth/drive.file"
        val SCOPES = arrayOf(
            Scope("https://www.googleapis.com/auth/spreadsheets"),
            Scope("https://www.googleapis.com/auth/drive.readonly"),
            Scope("https://www.googleapis.com/auth/drive.file"),
        )
    }

    @Volatile
    private var recoveryLatch: CountDownLatch? = null

    private val signInClient: GoogleSignInClient by lazy {
        val gso = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
            .requestEmail()
            .requestScopes(SCOPES[0], *SCOPES.drop(1).toTypedArray())
            .build()
        GoogleSignIn.getClient(activity, gso)
    }

    fun isSignedIn(): Boolean = GoogleSignIn.getLastSignedInAccount(activity) != null

    fun accountEmail(): String = GoogleSignIn.getLastSignedInAccount(activity)?.email ?: ""

    fun accountName(): String = GoogleSignIn.getLastSignedInAccount(activity)?.displayName ?: ""

    fun signInIntent(): Intent = signInClient.signInIntent

    var lastSignInError: String? = null
        private set

    fun handleSignInResult(data: Intent?): Boolean {
        return try {
            val task = GoogleSignIn.getSignedInAccountFromIntent(data)
            val ok = task.getResult(ApiException::class.java) != null
            lastSignInError = null
            ok
        } catch (e: ApiException) {
            lastSignInError = "code=${e.statusCode} ${e.message ?: ""}".trim()
            android.util.Log.w("AuthManager", "sign-in failed: $lastSignInError", e)
            false
        }
    }

    fun signOut(onDone: () -> Unit) {
        signInClient.signOut().addOnCompleteListener { onDone() }
    }

    /**
     * Blocking call — must NOT run on the main thread.
     * @JavascriptInterface methods run on a private background thread, so this
     * is safe to call from the JS bridge.
     */
    fun getAccessToken(): String {
        val account = GoogleSignIn.getLastSignedInAccount(activity)?.account
            ?: throw GoogleAuthException("not signed in")
        return try {
            GoogleAuthUtil.getToken(activity, account, SCOPE_STRING)
        } catch (e: UserRecoverableAuthException) {
            // First run or revoked access: surface the consent UI on the main
            // thread, wait for it, then retry once.
            requestRecoverableAuth(e)
            GoogleAuthUtil.getToken(activity, account, SCOPE_STRING)
        }
    }

    fun refreshAccessToken(): String {
        val account = GoogleSignIn.getLastSignedInAccount(activity)?.account
            ?: throw GoogleAuthException("not signed in")
        try {
            GoogleAuthUtil.getToken(activity, account, SCOPE_STRING)?.let {
                GoogleAuthUtil.clearToken(activity, it)
            }
        } catch (_: Exception) { /* best effort */ }
        return getAccessToken()
    }

    private fun requestRecoverableAuth(e: UserRecoverableAuthException) {
        val intent = e.intent ?: throw e
        val latch = CountDownLatch(1)
        recoveryLatch = latch
        activity.runOnUiThread {
            @Suppress("DEPRECATION")
            activity.startActivityForResult(intent, MainActivity.RC_RECOVERABLE_AUTH)
        }
        // Wait up to 3 minutes for the consent activity to finish.
        val completed = latch.await(3, TimeUnit.MINUTES)
        if (recoveryLatch === latch) recoveryLatch = null
        if (!completed) throw GoogleAuthException("auth consent timed out")
    }

    fun onRecoverableAuthFinished() {
        recoveryLatch?.countDown()
        recoveryLatch = null
    }
}
