package com.wavechord.app.authentication

import android.app.Activity
import android.content.Context
import android.net.Uri
import com.wavechord.shared.core.AccountType
import com.wavechord.shared.core.UserAccount
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import javax.inject.Inject
import javax.inject.Singleton

data class AuthUiState(
    val activeProfile: UserAccount = GUEST_ACCOUNT,
    val linkedAccounts: List<UserAccount> = emptyList(),
    val spotifyAccount: UserAccount? = null,
    val googleConfigured: Boolean = false,
    val spotifyConfigured: Boolean = false,
    val statusMessage: String? = null,
) {
    val isGuest: Boolean get() = activeProfile.type == AccountType.GUEST
}

private val GUEST_ACCOUNT = UserAccount(
    id = "guest",
    type = AccountType.GUEST,
    displayName = "Guest Listener",
    capabilitiesSummary = "Local library, Audius full streams, iTunes regional previews & LRCLIB lyrics active",
)

@Singleton
class AuthRepository @Inject constructor(
    private val credentialStore: KeystoreCredentialStore,
    private val googleAuthManager: GoogleAccountAuthManager,
    private val spotifyOAuthManager: SpotifyOAuthPkceManager,
) {
    private val _state = MutableStateFlow(loadInitialState())
    val state: StateFlow<AuthUiState> = _state.asStateFlow()

    private fun loadInitialState(): AuthUiState {
        val accounts = credentialStore.getAccounts()
        val activeId = credentialStore.getActiveAccountId()
        val profileAccounts = accounts.filter { it.type != AccountType.SPOTIFY }
        val active = profileAccounts.firstOrNull { it.id == activeId }
            ?: profileAccounts.firstOrNull()
            ?: GUEST_ACCOUNT
        val spotify = accounts.firstOrNull { it.type == AccountType.SPOTIFY }?.let { acc ->
            val hasToken = credentialStore.getSpotifyRefreshToken() != null ||
                credentialStore.getSpotifyAccessToken() != null
            acc.copy(isSessionExpired = !hasToken)
        }
        return AuthUiState(
            activeProfile = active,
            linkedAccounts = accounts,
            spotifyAccount = spotify,
            googleConfigured = googleAuthManager.isConfigured,
            spotifyConfigured = spotifyOAuthManager.isConfigured,
        )
    }

    fun continueAsGuest() {
        val all = credentialStore.getAccounts()
        credentialStore.saveAccounts(all, GUEST_ACCOUNT.id)
        _state.value = _state.value.copy(
            activeProfile = GUEST_ACCOUNT,
            statusMessage = "Listening as Guest. Local playlists and discovery remain persisted on device.",
        )
    }

    suspend fun connectGoogleAccount(activity: Activity): GoogleAuthResult {
        val result = googleAuthManager.signIn(activity)
        when (result) {
            is GoogleAuthResult.Success -> {
                val updated = (credentialStore.getAccounts().filterNot { it.id == result.account.id } + result.account)
                credentialStore.saveAccounts(updated, result.account.id)
                _state.value = _state.value.copy(
                    activeProfile = result.account,
                    linkedAccounts = updated,
                    statusMessage = "Signed into WaveChord as ${result.account.displayName}.",
                )
            }
            is GoogleAuthResult.Unavailable -> {
                _state.value = _state.value.copy(statusMessage = result.reason)
            }
            GoogleAuthResult.Cancelled -> Unit
        }
        return result
    }

    fun switchAccount(accountId: String) {
        val accounts = credentialStore.getAccounts()
        val target = accounts.firstOrNull { it.id == accountId && it.type != AccountType.SPOTIFY }
            ?: GUEST_ACCOUNT
        credentialStore.saveAccounts(accounts, target.id)
        _state.value = _state.value.copy(
            activeProfile = target,
            statusMessage = "Switched WaveChord profile to ${target.displayName}.",
        )
    }

    fun startSpotifyAuth(context: Context): Boolean {
        val launched = spotifyOAuthManager.launchAuthorization(context)
        if (!launched) {
            _state.value = _state.value.copy(
                statusMessage = "Spotify OAuth is not configured in this build (missing build-time SPOTIFY_CLIENT_ID)."
            )
        }
        return launched
    }

    suspend fun completeSpotifyRedirect(uri: Uri): Result<UserAccount> {
        val res = spotifyOAuthManager.handleRedirectUri(uri)
        res.onSuccess { spotifyAcc ->
            val updated = credentialStore.getAccounts().filterNot { it.type == AccountType.SPOTIFY } + spotifyAcc
            credentialStore.saveAccounts(updated, _state.value.activeProfile.id)
            _state.value = _state.value.copy(
                linkedAccounts = updated,
                spotifyAccount = spotifyAcc,
                statusMessage = "Spotify connected: ${spotifyAcc.displayName}",
            )
        }.onFailure { err ->
            _state.value = _state.value.copy(statusMessage = err.message ?: "Spotify connection failed.")
        }
        return res
    }

    fun startYouTubeAuth(context: Context): Boolean {
        val launched = googleAuthManager.launchYouTubeAuthorization(context)
        if (!launched) {
            _state.value = _state.value.copy(
                statusMessage = "Google OAuth is not configured in this build (missing build-time GOOGLE_WEB_CLIENT_ID)."
            )
        }
        return launched
    }

    suspend fun completeYouTubeRedirect(uri: Uri): Result<UserAccount> {
        val res = googleAuthManager.handleYouTubeRedirect(uri)
        res.onSuccess { ytAcc ->
            val updated = credentialStore.getAccounts().filterNot { it.id == ytAcc.id } + ytAcc
            credentialStore.saveAccounts(updated, ytAcc.id)
            _state.value = _state.value.copy(
                activeProfile = ytAcc,
                linkedAccounts = updated,
                statusMessage = "YouTube Music connected: ${ytAcc.displayName}",
            )
        }.onFailure { err ->
            _state.value = _state.value.copy(statusMessage = err.message ?: "YouTube Music sign-in failed.")
        }
        return res
    }

    fun disconnectSpotify() {
        credentialStore.clearSpotifyTokens()
        val updated = credentialStore.getAccounts().filterNot { it.type == AccountType.SPOTIFY }
        credentialStore.saveAccounts(updated, _state.value.activeProfile.id)
        _state.value = _state.value.copy(
            linkedAccounts = updated,
            spotifyAccount = null,
            statusMessage = "Spotify disconnected and tokens erased from Keystore.",
        )
    }

    suspend fun signOutProfile(activity: Activity, accountId: String) {
        googleAuthManager.signOut(activity)
        val remaining = credentialStore.getAccounts().filterNot { it.id == accountId }
        val nextProfile = remaining.firstOrNull { it.type != AccountType.SPOTIFY } ?: GUEST_ACCOUNT
        credentialStore.saveAccounts(remaining, nextProfile.id)
        _state.value = _state.value.copy(
            activeProfile = nextProfile,
            linkedAccounts = remaining,
            statusMessage = "Signed out securely.",
        )
    }

    fun clearStatusMessage() {
        _state.value = _state.value.copy(statusMessage = null)
    }
}
