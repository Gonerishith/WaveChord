package com.wavechord.app.authentication

import android.app.Activity
import android.content.Context
import android.net.Uri
import android.util.Base64
import androidx.browser.customtabs.CustomTabsIntent
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.wavechord.app.BuildConfig
import com.wavechord.shared.core.AccountType
import com.wavechord.shared.core.UserAccount
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.forms.submitForm
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.http.parameters
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.security.MessageDigest
import java.security.SecureRandom
import javax.inject.Inject
import javax.inject.Singleton

sealed interface GoogleAuthResult {
    data class Success(val account: UserAccount) : GoogleAuthResult
    data object Cancelled : GoogleAuthResult
    data class Unavailable(val reason: String) : GoogleAuthResult
}

/**
 * Official Google Credential Manager + OAuth 2.0 PKCE flow for Android.
 * Exchanges authorization codes via Custom Tabs (`wavechord://oauth/youtube`)
 * and stores tokens inside Android Keystore.
 */
@Singleton
class GoogleAccountAuthManager @Inject constructor(
    private val httpClient: HttpClient,
    private val credentialStore: KeystoreCredentialStore,
) {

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
                        capabilitiesSummary = "WaveChord profile signed in. Authorize YouTube Music access to sync playlists and likes.",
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

    fun launchYouTubeAuthorization(context: Context): Boolean {
        val clientId = BuildConfig.GOOGLE_WEB_CLIENT_ID
        if (clientId.isBlank()) return false

        val verifier = generateRandomUrlSafe(64)
        val state = generateRandomUrlSafe(24)
        credentialStore.saveYouTubePkceVerifier(verifier, state)

        val challengeBytes = MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray())
        val challenge = Base64.encodeToString(
            challengeBytes,
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )

        val authUri = Uri.parse("https://accounts.google.com/o/oauth2/v2/auth").buildUpon()
            .appendQueryParameter("client_id", clientId)
            .appendQueryParameter("redirect_uri", YOUTUBE_REDIRECT_URI)
            .appendQueryParameter("response_type", "code")
            .appendQueryParameter("scope", YOUTUBE_SCOPES)
            .appendQueryParameter("code_challenge_method", "S256")
            .appendQueryParameter("code_challenge", challenge)
            .appendQueryParameter("state", state)
            .appendQueryParameter("prompt", "select_account")
            .build()

        CustomTabsIntent.Builder().build().launchUrl(context, authUri)
        return true
    }

    suspend fun handleYouTubeRedirect(uri: Uri): Result<UserAccount> {
        val clientId = BuildConfig.GOOGLE_WEB_CLIENT_ID
        if (clientId.isBlank()) {
            return Result.failure(IllegalStateException("Google OAuth is not configured in this build."))
        }
        val error = uri.getQueryParameter("error")
        if (error != null) {
            return Result.failure(IllegalStateException("YouTube Music authorization declined: $error"))
        }
        val code = uri.getQueryParameter("code")
            ?: return Result.failure(IllegalArgumentException("Missing Google authorization code."))
        val returnedState = uri.getQueryParameter("state")
        val expectedState = credentialStore.getYouTubeOAuthState()
        if (expectedState != null && returnedState != expectedState) {
            return Result.failure(SecurityException("OAuth state mismatch."))
        }
        val verifier = credentialStore.getYouTubePkceVerifier()
            ?: return Result.failure(IllegalStateException("Missing PKCE verifier."))

        return runCatching {
            val tokenRes: GoogleTokenResponse = httpClient.submitForm(
                url = "https://oauth2.googleapis.com/token",
                formParameters = parameters {
                    append("client_id", clientId)
                    append("grant_type", "authorization_code")
                    append("code", code)
                    append("redirect_uri", YOUTUBE_REDIRECT_URI)
                    append("code_verifier", verifier)
                }
            ).body()

            credentialStore.saveYouTubeAccessToken(tokenRes.accessToken)

            val profile: GoogleUserInfoResponse = httpClient.get("https://www.googleapis.com/oauth2/v3/userinfo") {
                header("Authorization", "Bearer ${tokenRes.accessToken}")
            }.body()

            UserAccount(
                id = "google:${profile.sub}",
                type = AccountType.GOOGLE_PROFILE,
                displayName = profile.name ?: profile.email ?: "YouTube Music",
                email = profile.email,
                photoUrl = profile.picture,
                connectedAtEpochMs = System.currentTimeMillis(),
                capabilitiesSummary = "YouTube Music authorized · Library sync active",
            )
        }
    }

    suspend fun signOut(activity: Activity) {
        credentialStore.saveYouTubeAccessToken(null)
        runCatching {
            CredentialManager.create(activity).clearCredentialState(ClearCredentialStateRequest())
        }
    }

    private fun generateRandomUrlSafe(length: Int): String {
        val bytes = ByteArray(length)
        SecureRandom().nextBytes(bytes)
        return Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    }

    companion object {
        const val YOUTUBE_REDIRECT_URI = "wavechord://oauth/youtube"
        private const val YOUTUBE_SCOPES =
            "openid email profile https://www.googleapis.com/auth/youtube.readonly"
    }
}

@Serializable
private data class GoogleTokenResponse(
    @SerialName("access_token") val accessToken: String,
    @SerialName("expires_in") val expiresIn: Long = 3600L,
)

@Serializable
private data class GoogleUserInfoResponse(
    val sub: String,
    val name: String? = null,
    val email: String? = null,
    val picture: String? = null,
)
