package com.wavechord.shared.providers

import com.wavechord.shared.core.Playlist
import com.wavechord.shared.core.ProviderCapabilities
import com.wavechord.shared.core.ProviderId
import com.wavechord.shared.core.Track
import com.wavechord.shared.core.TrackCapabilities
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.parameter
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Authorized Spotify Web API adapter backed by OAuth PKCE user access tokens.
 * Syncs the listener's real playlists and saved tracks when authorized.
 * Full-track streaming requires Spotify's native App Remote SDK / Spotify app;
 * preview URLs (when returned by Spotify) play natively via Media3.
 */
class SpotifyAuthorizedProvider(
    private val httpClient: HttpClient,
    private val tokenProvider: suspend () -> String?,
    private val clientConfigured: Boolean,
) : MusicProvider {

    override val id: ProviderId = ProviderId.SPOTIFY
    override val displayName: String = "Spotify"

    override val capabilities: ProviderCapabilities = ProviderCapabilities(
        search = unsupported("Catalog discovery defaults to Audius & iTunes unless Spotify session is connected."),
        homeFeed = unsupported("Use Spotify library sync for your personal playlists and saved songs."),
        trending = unsupported(),
        artists = unsupported(),
        albums = unsupported(),
        playlists = if (clientConfigured) requiresAuth("Connect your Spotify account to sync playlists.")
        else unsupported("Spotify OAuth client ID is not configured in this build."),
        likedSongs = if (clientConfigured) requiresAuth("Connect your Spotify account to view Saved Tracks.")
        else unsupported("Spotify OAuth client ID is not configured in this build."),
        playback = restricted("Plays authorized preview clips when available; full Spotify streams require the Spotify app."),
        accountSync = if (clientConfigured) supported("Official Spotify OAuth PKCE library sync")
        else unsupported("Spotify OAuth client ID not configured in this build."),
        recommendations = unsupported(),
        lyrics = unsupported(),
        offlineDownload = restricted("Offline archiving of Spotify audio is not permitted."),
        backgroundAudioAllowed = true,
        requiresVisibleVideoPlayer = false,
    )

    override suspend fun isAuthorized(): Boolean = !tokenProvider().isNullOrBlank()

    override suspend fun getPlaylists(): ProviderResult<List<Playlist>> {
        val token = tokenProvider()
            ?: return ProviderResult.Unavailable("Connect your Spotify account in Settings > Accounts to sync playlists.", requiresAuth = true)

        return try {
            val response: SpotifyPlaylistsResponse = httpClient.get("https://api.spotify.com/v1/me/playlists") {
                header("Authorization", "Bearer $token")
                parameter("limit", 25)
            }.body()

            val mapped = response.items.map { pl ->
                val tracks = fetchPlaylistTracks(pl.id, token)
                Playlist(
                    id = "spotify:pl:${pl.id}",
                    name = pl.name,
                    description = pl.description.orEmpty(),
                    artworkUrl = pl.images.firstOrNull()?.url,
                    provider = ProviderId.SPOTIFY,
                    tracks = tracks,
                    isReadOnlyRemote = true,
                )
            }
            ProviderResult.Success(mapped)
        } catch (e: Exception) {
            ProviderResult.Error("Spotify playlist sync failed: ${e.message}")
        }
    }

    override suspend fun getLikedTracks(): ProviderResult<List<Track>> {
        val token = tokenProvider()
            ?: return ProviderResult.Unavailable("Connect your Spotify account to access Liked Songs.", requiresAuth = true)

        return try {
            val response: SpotifySavedTracksResponse = httpClient.get("https://api.spotify.com/v1/me/tracks") {
                header("Authorization", "Bearer $token")
                parameter("limit", 50)
            }.body()
            ProviderResult.Success(response.items.mapNotNull { it.track?.toTrack() })
        } catch (e: Exception) {
            ProviderResult.Error("Spotify saved tracks sync failed: ${e.message}")
        }
    }

    private suspend fun fetchPlaylistTracks(playlistId: String, token: String): List<Track> {
        return try {
            val response: SpotifyPlaylistItemsResponse =
                httpClient.get("https://api.spotify.com/v1/playlists/$playlistId/tracks") {
                    header("Authorization", "Bearer $token")
                    parameter("limit", 50)
                }.body()
            response.items.mapNotNull { it.track?.toTrack() }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun SpotifyTrackDto.toTrack(): Track? {
        val safeId = id ?: return null
        val safeName = name ?: return null
        val playablePreview = previewUrl
        return Track(
            id = "spotify:$safeId",
            provider = ProviderId.SPOTIFY,
            title = safeName,
            artist = artists.joinToString(", ") { it.name }.ifBlank { "Spotify Artist" },
            album = album?.name ?: safeName,
            artworkUrl = album?.images?.firstOrNull()?.url,
            durationMs = durationMs ?: 0L,
            playbackRef = playablePreview.orEmpty(),
            externalUrl = externalUrls?.spotify,
            isExplicit = explicit == true,
            capabilities = TrackCapabilities(
                audioOnly = true,
                requiresVisibleVideo = false,
                supportsBackgroundPlayback = playablePreview != null,
                supportsEqualizer = playablePreview != null,
                supportsCrossfade = false,
                supportsOfflineDownload = false,
                isPreviewOnly = playablePreview != null,
                qualityLabel = if (playablePreview != null) "30s Preview" else "Open in Spotify",
                policyNote = if (playablePreview != null) {
                    "Spotify Web API 30-second preview clip"
                } else {
                    "Full playback unavailable directly; open track externally in Spotify"
                },
            ),
        )
    }
}

@Serializable
private data class SpotifyPlaylistsResponse(val items: List<SpotifyPlaylistDto> = emptyList())

@Serializable
private data class SpotifyPlaylistDto(
    val id: String,
    val name: String,
    val description: String? = null,
    val images: List<SpotifyImageDto> = emptyList(),
)

@Serializable
private data class SpotifySavedTracksResponse(val items: List<SpotifyTrackWrapper> = emptyList())

@Serializable
private data class SpotifyPlaylistItemsResponse(val items: List<SpotifyTrackWrapper> = emptyList())

@Serializable
private data class SpotifyTrackWrapper(val track: SpotifyTrackDto? = null)

@Serializable
private data class SpotifyTrackDto(
    val id: String? = null,
    val name: String? = null,
    @SerialName("duration_ms") val durationMs: Long? = null,
    @SerialName("preview_url") val previewUrl: String? = null,
    val explicit: Boolean? = null,
    val artists: List<SpotifyArtistDto> = emptyList(),
    val album: SpotifyAlbumDto? = null,
    @SerialName("external_urls") val externalUrls: SpotifyExternalUrls? = null,
)

@Serializable
private data class SpotifyArtistDto(val name: String = "")

@Serializable
private data class SpotifyAlbumDto(
    val name: String? = null,
    val images: List<SpotifyImageDto> = emptyList(),
)

@Serializable
private data class SpotifyImageDto(val url: String? = null)

@Serializable
private data class SpotifyExternalUrls(val spotify: String? = null)
