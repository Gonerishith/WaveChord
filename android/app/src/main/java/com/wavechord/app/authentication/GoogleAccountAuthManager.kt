package com.wavechord.app.authentication

import android.app.Activity
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.wavechord.app.BuildConfig
import com.wavechord.shared.core.AccountType
import com.wavechord.shared.core.UserAccount
import javax.inject.Inject
import javax.inject.Singleton

sealed interface GoogleAuthResult {
    data class Success(val account: UserAccount) : GoogleAuthResult
    data object Cancelled : GoogleAuthResult
    data class Unavailable(val reason: String) : GoogleAuthResult
}

/**
 * Official Google Credential Manager sign-in flow.
 * Distinguishes WaveChord profile identification from YouTube Music private data access.
 * Never collects Google passwords or extracts WebView cookies.
 */
@Singleton
class GoogleAccountAuthManager @Inject constructor() {

    val isConfigured: Boolean
        get() = BuildConfig.GOOGLE_WEB_CLIENT_ID.isNotBlank()

    suspend fun signIn(activity: Activity): GoogleAuthResult {
        val clientId = BuildConfig.GOOGLE_WEB_CLIENT_ID
        if (clientId.isBlank()) {
            return GoogleAuthResult.Unavailable(
                "Google Sign-In is not configured in this build (missing build-time GOOGLE_WEB_CLIENT_ID). " +
                    "You can continue as a guest with full local & Audius/iTunes streaming."
            )
        }

        return try {
            val credentialManager = CredentialManager.create(activity)
            val googleIdOption = GetGoogleIdOption.Builder()
                .setFilterByAuthorizedAccounts(false)
                .setServerClientId(clientId)
                .setAutoSelectEnabled(false)
                .build()

            val request = GetCredentialRequest.Builder()
                .addCredentialOption(googleIdOption)
                .build()

            val response = credentialManager.getCredential(activity, request)
            val credential = response.credential
            if (credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                val googleCred = GoogleIdTokenCredential.createFrom(credential.data)
                GoogleAuthResult.Success(
                    UserAccount(
                        id = "google:${googleCred.id}",
                        type = AccountType.GOOGLE_PROFILE,
                        displayName = googleCred.displayName ?: googleCred.id,
                        email = googleCred.id,
                        photoUrl = googleCred.profilePictureUri?.toString(),
                        connectedAtEpochMs = System.currentTimeMillis(),
                        capabilitiesSummary = "WaveChord profile signed in. Note: Google Sign-In alone does not unlock private YouTube Music libraries.",
                    )
                )
            } else {
                GoogleAuthResult.Unavailable("Unsupported credential type returned.")
            }
        } catch (_: GetCredentialCancellationException) {
            GoogleAuthResult.Cancelled
        } catch (e: Exception) {
            GoogleAuthResult.Unavailable("Google sign-in failed: ${e.localizedMessage ?: "Unknown error"}")
        }
    }

    suspend fun signOut(activity: Activity) {
        runCatching {
            CredentialManager.create(activity).clearCredentialState(ClearCredentialStateRequest())
        }
    }
}
