package com.wavechord.app.authentication

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.wavechord.shared.core.UserAccount
import com.wavechord.shared.network.HttpClientFactory
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.serialization.encodeToString
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Hardware-backed encrypted store using Android Keystore & EncryptedSharedPreferences.
 * Never logs raw tokens, secrets, or session payloads.
 */
@Singleton
class KeystoreCredentialStore @Inject constructor(
    @ApplicationContext context: Context,
) {
    private val json = HttpClientFactory.sharedJson

    private val prefs: SharedPreferences by lazy {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()

        EncryptedSharedPreferences.create(
            context,
            "wavechord_secure_credentials",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    fun saveAccounts(accounts: List<UserAccount>, activeAccountId: String?) {
        prefs.edit()
            .putString(KEY_ACCOUNTS, json.encodeToString(accounts))
            .putString(KEY_ACTIVE_ACCOUNT_ID, activeAccountId)
            .apply()
    }

    fun getAccounts(): List<UserAccount> {
        val raw = prefs.getString(KEY_ACCOUNTS, null) ?: return emptyList()
        return runCatching { json.decodeFromString<List<UserAccount>>(raw) }.getOrDefault(emptyList())
    }

    fun getActiveAccountId(): String? = prefs.getString(KEY_ACTIVE_ACCOUNT_ID, null)

    fun saveSpotifyTokens(
        accessToken: String,
        refreshToken: String?,
        expiresAtEpochMs: Long,
        codeVerifier: String? = null,
    ) {
        prefs.edit()
            .putString(KEY_SPOTIFY_ACCESS_TOKEN, accessToken)
            .apply {
                if (refreshToken != null) putString(KEY_SPOTIFY_REFRESH_TOKEN, refreshToken)
                putLong(KEY_SPOTIFY_EXPIRES_AT, expiresAtEpochMs)
                if (codeVerifier != null) putString(KEY_SPOTIFY_PKCE_VERIFIER, codeVerifier)
            }
            .apply()
    }

    fun savePkceVerifier(verifier: String, state: String) {
        prefs.edit()
            .putString(KEY_SPOTIFY_PKCE_VERIFIER, verifier)
            .putString(KEY_SPOTIFY_OAUTH_STATE, state)
            .apply()
    }

    fun getPkceVerifier(): String? = prefs.getString(KEY_SPOTIFY_PKCE_VERIFIER, null)
    fun getOAuthState(): String? = prefs.getString(KEY_SPOTIFY_OAUTH_STATE, null)

    fun getSpotifyAccessToken(): String? = prefs.getString(KEY_SPOTIFY_ACCESS_TOKEN, null)
    fun getSpotifyRefreshToken(): String? = prefs.getString(KEY_SPOTIFY_REFRESH_TOKEN, null)
    fun getSpotifyExpiresAt(): Long = prefs.getLong(KEY_SPOTIFY_EXPIRES_AT, 0L)

    fun clearSpotifyTokens() {
        prefs.edit()
            .remove(KEY_SPOTIFY_ACCESS_TOKEN)
            .remove(KEY_SPOTIFY_REFRESH_TOKEN)
            .remove(KEY_SPOTIFY_EXPIRES_AT)
            .remove(KEY_SPOTIFY_PKCE_VERIFIER)
            .remove(KEY_SPOTIFY_OAUTH_STATE)
            .apply()
    }

    fun saveYouTubeAccessToken(accessToken: String?) {
        prefs.edit().apply {
            if (accessToken.isNullOrBlank()) remove(KEY_YOUTUBE_OAUTH_TOKEN)
            else putString(KEY_YOUTUBE_OAUTH_TOKEN, accessToken)
        }.apply()
    }

    fun getYouTubeAccessToken(): String? = prefs.getString(KEY_YOUTUBE_OAUTH_TOKEN, null)

    fun saveYouTubePkceVerifier(verifier: String, state: String) {
        prefs.edit()
            .putString(KEY_YOUTUBE_PKCE_VERIFIER, verifier)
            .putString(KEY_YOUTUBE_OAUTH_STATE, state)
            .apply()
    }

    fun getYouTubePkceVerifier(): String? = prefs.getString(KEY_YOUTUBE_PKCE_VERIFIER, null)
    fun getYouTubeOAuthState(): String? = prefs.getString(KEY_YOUTUBE_OAUTH_STATE, null)

    fun clearAll() {
        prefs.edit().clear().apply()
    }

    companion object {
        private const val KEY_ACCOUNTS = "accounts_json"
        private const val KEY_ACTIVE_ACCOUNT_ID = "active_account_id"
        private const val KEY_SPOTIFY_ACCESS_TOKEN = "spotify_access_token"
        private const val KEY_SPOTIFY_REFRESH_TOKEN = "spotify_refresh_token"
        private const val KEY_SPOTIFY_EXPIRES_AT = "spotify_expires_at"
        private const val KEY_SPOTIFY_PKCE_VERIFIER = "spotify_pkce_verifier"
        private const val KEY_SPOTIFY_OAUTH_STATE = "spotify_oauth_state"
        private const val KEY_YOUTUBE_OAUTH_TOKEN = "youtube_oauth_token"
        private const val KEY_YOUTUBE_PKCE_VERIFIER = "youtube_pkce_verifier"
        private const val KEY_YOUTUBE_OAUTH_STATE = "youtube_oauth_state"
    }
}
