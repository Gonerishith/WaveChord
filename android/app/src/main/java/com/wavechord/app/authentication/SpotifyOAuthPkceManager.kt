package com.wavechord.app.authentication

import android.content.Context
import android.net.Uri
import android.util.Base64
import androidx.browser.customtabs.CustomTabsIntent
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

/**
 * Official Spotify OAuth 2.0 Authorization Code with PKCE flow using Chrome Custom Tabs.
 * Requires only a build-time public client ID (no client secret stored on device).
 */
@Singleton
class SpotifyOAuthPkceManager @Inject constructor(
    private val httpClient: HttpClient,
    private val credentialStore: KeystoreCredentialStore,
) {
    val isConfigured: Boolean
        get() = BuildConfig.SPOTIFY_CLIENT_ID.isNotBlank()

    fun launchAuthorization(context: Context): Boolean {
        val clientId = BuildConfig.SPOTIFY_CLIENT_ID
        if (clientId.isBlank()) return false

        val verifier = generateRandomUrlSafe(64)
        val state = generateRandomUrlSafe(24)
        credentialStore.savePkceVerifier(verifier, state)

        val challengeBytes = MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray())
        val challenge = Base64.encodeToString(
            challengeBytes,
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )

        val authUri = Uri.parse("https://accounts.spotify.com/authorize").buildUpon()
            .appendQueryParameter("client_id", clientId)
            .appendQueryParameter("response_type", "code")
            .appendQueryParameter("redirect_uri", REDIRECT_URI)
            .appendQueryParameter("code_challenge_method", "S256")
            .appendQueryParameter("code_challenge", challenge)
            .appendQueryParameter("state", state)
            .appendQueryParameter("scope", SCOPES)
            .build()

        CustomTabsIntent.Builder().build().launchUrl(context, authUri)
        return true
    }

    suspend fun handleRedirectUri(uri: Uri): Result<UserAccount> {
        val clientId = BuildConfig.SPOTIFY_CLIENT_ID
        if (clientId.isBlank()) {
            return Result.failure(IllegalStateException("Spotify OAuth is not configured in this build."))
        }
        val error = uri.getQueryParameter("error")
        if (error != null) {
            return Result.failure(IllegalStateException("Spotify authorization declined: $error"))
        }
        val code = uri.getQueryParameter("code")
            ?: return Result.failure(IllegalArgumentException("Missing Spotify authorization code."))
        val returnedState = uri.getQueryParameter("state")
        val expectedState = credentialStore.getOAuthState()
        if (expectedState != null && returnedState != expectedState) {
            return Result.failure(SecurityException("OAuth state mismatch."))
        }
        val verifier = credentialStore.getPkceVerifier()
            ?: return Result.failure(IllegalStateException("Missing PKCE verifier."))

        return runCatching {
            val tokenRes: SpotifyTokenResponse = httpClient.submitForm(
                url = "https://accounts.spotify.com/api/token",
                formParameters = parameters {
                    append("client_id", clientId)
                    append("grant_type", "authorization_code")
                    append("code", code)
                    append("redirect_uri", REDIRECT_URI)
                    append("code_verifier", verifier)
                }
            ).body()

            val expiresAt = System.currentTimeMillis() + (tokenRes.expiresIn * 1000L) - 60_000L
            credentialStore.saveSpotifyTokens(
                accessToken = tokenRes.accessToken,
                refreshToken = tokenRes.refreshToken,
                expiresAtEpochMs = expiresAt,
            )

            val profile: SpotifyUserProfile = httpClient.get("https://api.spotify.com/v1/me") {
                header("Authorization", "Bearer ${tokenRes.accessToken}")
            }.body()

            UserAccount(
                id = "spotify:${profile.id}",
                type = AccountType.SPOTIFY,
                displayName = profile.displayName ?: profile.id,
                email = profile.email,
                photoUrl = profile.images.firstOrNull()?.url,
                connectedAtEpochMs = System.currentTimeMillis(),
                capabilitiesSummary = "Spotify playlists & liked songs synced",
            )
        }
    }

    suspend fun getValidAccessToken(): String? {
        val current = credentialStore.getSpotifyAccessToken() ?: return null
        val expiresAt = credentialStore.getSpotifyExpiresAt()
        if (System.currentTimeMillis() < expiresAt) return current

        val refreshToken = credentialStore.getSpotifyRefreshToken() ?: return null
        val clientId = BuildConfig.SPOTIFY_CLIENT_ID.takeIf { it.isNotBlank() } ?: return null

        return runCatching {
            val refreshed: SpotifyTokenResponse = httpClient.submitForm(
                url = "https://accounts.spotify.com/api/token",
                formParameters = parameters {
                    append("client_id", clientId)
                    append("grant_type", "refresh_token")
                    append("refresh_token", refreshToken)
                }
            ).body()
            val nextExpiry = System.currentTimeMillis() + (refreshed.expiresIn * 1000L) - 60_000L
            credentialStore.saveSpotifyTokens(
                accessToken = refreshed.accessToken,
                refreshToken = refreshed.refreshToken ?: refreshToken,
                expiresAtEpochMs = nextExpiry,
            )
            refreshed.accessToken
        }.getOrNull()
    }

    private fun generateRandomUrlSafe(length: Int): String {
        val bytes = ByteArray(length)
        SecureRandom().nextBytes(bytes)
        return Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    }

    companion object {
        const val REDIRECT_URI = "wavechord://oauth/spotify"
        private const val SCOPES = "user-read-email playlist-read-private user-library-read"
    }
}

@Serializable
private data class SpotifyTokenResponse(
    @SerialName("access_token") val accessToken: String,
    @SerialName("refresh_token") val refreshToken: String? = null,
    @SerialName("expires_in") val expiresIn: Long = 3600L,
)

@Serializable
private data class SpotifyUserProfile(
    val id: String,
    @SerialName("display_name") val displayName: String? = null,
    val email: String? = null,
    val images: List<SpotifyProfileImage> = emptyList(),
)

@Serializable
private data class SpotifyProfileImage(val url: String? = null)
