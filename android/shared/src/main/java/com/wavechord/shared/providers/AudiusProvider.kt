package com.wavechord.shared.providers

import com.wavechord.shared.core.Album
import com.wavechord.shared.core.Artist
import com.wavechord.shared.core.HomeFeedSection
import com.wavechord.shared.core.Playlist
import com.wavechord.shared.core.ProviderCapabilities
import com.wavechord.shared.core.ProviderId
import com.wavechord.shared.core.SearchCatalogResult
import com.wavechord.shared.core.Track
import com.wavechord.shared.core.TrackCapabilities
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.parameter
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

class AudiusProvider(
    private val httpClient: HttpClient,
) : MusicProvider {

    override val id: ProviderId = ProviderId.AUDIUS
    override val displayName: String = "Audius Open Audio"

    override val capabilities: ProviderCapabilities = ProviderCapabilities(
        search = supported(),
        homeFeed = supported(),
        trending = supported(),
        artists = supported(),
        albums = unsupported("Audius exposes playlists and single tracks."),
        playlists = supported(),
        likedSongs = unsupported("Audius public API is read-only without OAuth."),
        playback = supported("Full-length public audio stream"),
        accountSync = unsupported("Audius discovery does not require an account."),
        recommendations = supported(),
        lyrics = unsupported("Lyrics are resolved via LRCLIB."),
        offlineDownload = supported("Permitted only on creator-marked downloadable tracks"),
        backgroundAudioAllowed = true,
        requiresVisibleVideoPlayer = false,
    )

    private var cachedHost: String? = null

    private suspend fun resolveHost(): String {
        cachedHost?.let { return it }
        val res: AudiusDiscoveryResponse = httpClient.get("https://api.audius.co").body()
        val chosen = res.data.firstOrNull { it.startsWith("https://") }
            ?: "https://discoveryprovider.audius.co"
        cachedHost = chosen
        return chosen
    }

    override suspend fun getTrending(limit: Int, explicitFilter: Boolean): ProviderResult<List<Track>> {
        return try {
            val host = resolveHost()
            val response: AudiusTracksResponse = httpClient.get("$host/v1/tracks/trending") {
                parameter("app_name", APP_NAME)
                parameter("limit", limit)
            }.body()
            val mapped = response.data.mapNotNull { it.toTrack(host) }
                .filterNot { explicitFilter && it.isExplicit }
            ProviderResult.Success(mapped)
        } catch (e: Exception) {
            cachedHost = null
            ProviderResult.Error("Unable to load Audius trending tracks: ${e.message}")
        }
    }

    override suspend fun getHomeSections(
        languages: List<String>,
        explicitFilter: Boolean,
    ): ProviderResult<List<HomeFeedSection>> {
        return try {
            val host = resolveHost()
            val trending = when (val res = getTrending(18, explicitFilter)) {
                is ProviderResult.Success -> res.data
                else -> emptyList()
            }
            val playlistsRes: AudiusPlaylistsResponse = httpClient.get("$host/v1/playlists/trending") {
                parameter("app_name", APP_NAME)
                parameter("limit", 8)
            }.body()
            val mixes = playlistsRes.data.mapNotNull { pl ->
                val plTracks = pl.tracks.orEmpty().mapNotNull { it.toTrack(host) }
                    .filterNot { explicitFilter && it.isExplicit }
                if (plTracks.isEmpty()) null else Playlist(
                    id = "audius:pl:${pl.id}",
                    name = pl.playlistName.orEmpty().ifBlank { "Audius Mix" },
                    description = pl.description.orEmpty(),
                    artworkUrl = pl.artwork?.best(),
                    provider = ProviderId.AUDIUS,
                    tracks = plTracks,
                    isSystemMix = true,
                )
            }
            val sections = buildList {
                if (trending.isNotEmpty()) {
                    add(HomeFeedSection("audius_trending", "Trending Full-Length Streams", "Open creator audio on Audius", tracks = trending))
                }
                if (mixes.isNotEmpty()) {
                    add(HomeFeedSection("audius_mixes", "Curated Playlists", "Real community mixes", playlists = mixes))
                }
            }
            ProviderResult.Success(sections)
        } catch (e: Exception) {
            ProviderResult.Error("Audius home feed unavailable: ${e.message}")
        }
    }

    override suspend fun search(
        query: String,
        limit: Int,
        explicitFilter: Boolean,
    ): ProviderResult<SearchCatalogResult> {
        return try {
            val host = resolveHost()
            val trackRes: AudiusTracksResponse = httpClient.get("$host/v1/tracks/search") {
                parameter("query", query)
                parameter("app_name", APP_NAME)
                parameter("limit", limit)
            }.body()
            val userRes: AudiusUsersResponse = httpClient.get("$host/v1/users/search") {
                parameter("query", query)
                parameter("app_name", APP_NAME)
                parameter("limit", 10)
            }.body()
            val tracks = trackRes.data.mapNotNull { it.toTrack(host) }
                .filterNot { explicitFilter && it.isExplicit }
            val artists = userRes.data.map { user ->
                Artist(
                    id = "audius:artist:${user.id}",
                    provider = ProviderId.AUDIUS,
                    name = user.name.orEmpty().ifBlank { user.handle.orEmpty() },
                    artworkUrl = user.profilePicture?.best(),
                    followerCount = user.followerCount,
                )
            }
            ProviderResult.Success(
                SearchCatalogResult(
                    tracks = tracks,
                    artists = artists,
                    albums = emptyList(),
                    playlists = emptyList(),
                )
            )
        } catch (e: Exception) {
            cachedHost = null
            ProviderResult.Error("Audius search failed: ${e.message}")
        }
    }

    private fun AudiusTrackDto.toTrack(host: String): Track? {
        val safeId = id ?: return null
        val safeTitle = title?.takeIf { it.isNotBlank() } ?: return null
        val streamUrl = "$host/v1/tracks/$safeId/stream?app_name=$APP_NAME"
        val canDownload = isDownloadable == true
        return Track(
            id = "audius:$safeId",
            provider = ProviderId.AUDIUS,
            title = safeTitle,
            artist = user?.name?.takeIf { it.isNotBlank() } ?: user?.handle ?: "Independent Artist",
            album = "Audius Release",
            artworkUrl = artwork?.best(),
            durationMs = (duration ?: 0L) * 1000L,
            playbackRef = streamUrl,
            downloadUrl = if (canDownload) "$host/v1/tracks/$safeId/download?app_name=$APP_NAME" else null,
            externalUrl = permalink?.let { "https://audius.co$it" },
            genre = genre,
            releaseYear = releaseDate?.take(4),
            isExplicit = false,
            codec = "MP3/AAC",
            bitrateKbps = 320,
            capabilities = TrackCapabilities(
                audioOnly = true,
                requiresVisibleVideo = false,
                supportsBackgroundPlayback = true,
                supportsEqualizer = true,
                supportsCrossfade = true,
                supportsOfflineDownload = canDownload,
                isPreviewOnly = false,
                qualityLabel = "Full Stream",
                policyNote = if (canDownload) "Creator permits offline download" else "Stream-only license",
            ),
        )
    }

    companion object {
        private const val APP_NAME = "WaveChord"
    }
}

@Serializable
private data class AudiusDiscoveryResponse(val data: List<String> = emptyList())

@Serializable
private data class AudiusTracksResponse(val data: List<AudiusTrackDto> = emptyList())

@Serializable
private data class AudiusUsersResponse(val data: List<AudiusUserDto> = emptyList())

@Serializable
private data class AudiusPlaylistsResponse(val data: List<AudiusPlaylistDto> = emptyList())

@Serializable
private data class AudiusArtworkDto(
    @SerialName("150x150") val small: String? = null,
    @SerialName("480x480") val medium: String? = null,
    @SerialName("1000x1000") val large: String? = null,
) {
    fun best(): String? = large ?: medium ?: small
}

@Serializable
private data class AudiusUserDto(
    val id: String? = null,
    val name: String? = null,
    val handle: String? = null,
    @SerialName("follower_count") val followerCount: Long? = null,
    @SerialName("profile_picture") val profilePicture: AudiusArtworkDto? = null,
)

@Serializable
private data class AudiusTrackDto(
    val id: String? = null,
    val title: String? = null,
    val duration: Long? = null,
    val genre: String? = null,
    @SerialName("release_date") val releaseDate: String? = null,
    val permalink: String? = null,
    @SerialName("is_downloadable") val isDownloadable: Boolean? = null,
    val user: AudiusUserDto? = null,
    val artwork: AudiusArtworkDto? = null,
)

@Serializable
private data class AudiusPlaylistDto(
    val id: String? = null,
    @SerialName("playlist_name") val playlistName: String? = null,
    val description: String? = null,
    val artwork: AudiusArtworkDto? = null,
    val tracks: List<AudiusTrackDto>? = null,
)
