package com.wavechord.shared.providers

import com.wavechord.shared.core.Playlist
import com.wavechord.shared.core.ProviderCapabilities
import com.wavechord.shared.core.ProviderId
import com.wavechord.shared.core.SearchCatalogResult
import com.wavechord.shared.core.Track
import com.wavechord.shared.core.TrackCapabilities
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.parameter
import kotlinx.serialization.Serializable

/**
 * Policy-compliant YouTube Data API v3 integration.
 * - Uses build-time application credential (never entered by listeners).
 * - Optionally accepts an official Google OAuth `youtube.readonly` bearer token to retrieve
 *   the user's own public/authorized YouTube playlists and liked videos via official Data API v3.
 * - Does NOT extract raw audio streams, scrape WebView cookies, inject `ytcfg` InnerTube payloads,
 *   bypass ads, enable unauthorized background audio, or download YouTube media.
 * - Signing into Google (`GOOGLE_PROFILE`) alone does NOT unlock private YouTube Music libraries.
 */
class YouTubeAuthorizedProvider(
    private val httpClient: HttpClient,
    private val apiKey: String,
    private val oauthTokenProvider: suspend () -> String? = { null },
) : MusicProvider {

    override val id: ProviderId = ProviderId.YOUTUBE
    override val displayName: String = "YouTube Official Videos"

    private val isConfigured: Boolean get() = apiKey.isNotBlank()

    override val capabilities: ProviderCapabilities = ProviderCapabilities(
        search = if (isConfigured) supported("Official YouTube Data API v3 video search")
        else requiresAuth("YouTube Data API credential is not configured in this build."),
        homeFeed = unsupported("Personalized YouTube Music InnerTube feed requires official partner API authorization."),
        trending = if (isConfigured) supported("YouTube Music video category charts")
        else requiresAuth("YouTube Data API credential is not configured in this build."),
        artists = unsupported("Channel metadata only via search."),
        albums = unsupported("Official album feeds unavailable via standard Data API v3."),
        playlists = requiresAuth("Retrieves authorized YouTube playlists when Google `youtube.readonly` OAuth scope is granted; private YouTube Music shelf remains unavailable."),
        likedSongs = requiresAuth("Retrieves YouTube liked music videos when Google `youtube.readonly` OAuth scope is granted."),
        playback = restricted("Requires visible official YouTube player; audio extraction and background playback are disabled."),
        accountSync = requiresAuth("Google Sign-In authenticates your WaveChord profile; optional `youtube.readonly` scope syncs YouTube playlists & liked videos."),
        recommendations = unsupported(),
        lyrics = unsupported("Lyrics resolved separately via LRCLIB."),
        offlineDownload = restricted("Downloading YouTube streams is prohibited by YouTube Terms of Service."),
        backgroundAudioAllowed = false,
        requiresVisibleVideoPlayer = true,
    )

    override suspend fun isAuthorized(): Boolean = isConfigured || !oauthTokenProvider().isNullOrBlank()

    override suspend fun search(
        query: String,
        limit: Int,
        explicitFilter: Boolean,
    ): ProviderResult<SearchCatalogResult> {
        if (!isConfigured) {
            return ProviderResult.Unavailable(
                "YouTube search is disabled in this build because no app-level YouTube Data API credential was configured at build time."
            )
        }
        return try {
            val response: YouTubeSearchResponse = httpClient.get("https://www.googleapis.com/youtube/v3/search") {
                parameter("part", "snippet")
                parameter("type", "video")
                parameter("videoCategoryId", "10")
                parameter("maxResults", limit.coerceIn(1, 25))
                parameter("q", query)
                parameter("key", apiKey)
            }.body()

            val videos = response.items.mapNotNull { item ->
                val videoId = item.id?.videoId ?: return@mapNotNull null
                val snippet = item.snippet ?: return@mapNotNull null
                mapVideoToTrack(videoId, snippet)
            }
            ProviderResult.Success(
                SearchCatalogResult(
                    videos = videos,
                    providerNotices = listOf("YouTube items require the visible video player and stay foreground-only."),
                )
            )
        } catch (e: Exception) {
            ProviderResult.Error("YouTube Data API request failed: ${e.message}")
        }
    }

    override suspend fun getPlaylists(): ProviderResult<List<Playlist>> {
        val token = oauthTokenProvider()
        if (token.isNullOrBlank()) {
            return ProviderResult.Unavailable(
                "Connect a Google account with official `youtube.readonly` scope to sync YouTube playlists."
            )
        }
        return try {
            val res: YouTubePlaylistListResponse = httpClient.get("https://www.googleapis.com/youtube/v3/playlists") {
                header("Authorization", "Bearer $token")
                parameter("part", "snippet,contentDetails")
                parameter("mine", "true")
                parameter("maxResults", 20)
            }.body()

            val playlists = res.items.mapNotNull { item ->
                val plId = item.id ?: return@mapNotNull null
                val title = item.snippet?.title ?: return@mapNotNull null
                val itemsRes: YouTubePlaylistItemsResponse = runCatching {
                    httpClient.get("https://www.googleapis.com/youtube/v3/playlistItems") {
                        header("Authorization", "Bearer $token")
                        parameter("part", "snippet,contentDetails")
                        parameter("playlistId", plId)
                        parameter("maxResults", 25)
                    }.body<YouTubePlaylistItemsResponse>()
                }.getOrDefault(YouTubePlaylistItemsResponse())

                val tracks = itemsRes.items.mapNotNull { pi ->
                    val videoId = pi.contentDetails?.videoId
                        ?: pi.snippet?.resourceId?.videoId
                        ?: return@mapNotNull null
                    val sn = pi.snippet ?: return@mapNotNull null
                    mapVideoToTrack(videoId, sn)
                }

                Playlist(
                    id = "youtube_pl:$plId",
                    name = title,
                    description = item.snippet.description.orEmpty(),
                    artworkUrl = item.snippet.thumbnails?.high?.url ?: item.snippet.thumbnails?.medium?.url,
                    provider = ProviderId.YOUTUBE,
                    tracks = tracks,
                    isReadOnlyRemote = true,
                )
            }
            ProviderResult.Success(playlists)
        } catch (e: Exception) {
            ProviderResult.Error("YouTube playlists sync failed: ${e.message}")
        }
    }

    override suspend fun getLikedTracks(): ProviderResult<List<Track>> {
        val token = oauthTokenProvider()
        if (token.isNullOrBlank()) {
            return ProviderResult.Unavailable(
                "Connect a Google account with official `youtube.readonly` scope to sync YouTube liked videos."
            )
        }
        return try {
            val res: YouTubeVideosResponse = httpClient.get("https://www.googleapis.com/youtube/v3/videos") {
                header("Authorization", "Bearer $token")
                parameter("part", "snippet")
                parameter("myRating", "like")
                parameter("maxResults", 30)
            }.body()

            val tracks = res.items.mapNotNull { item ->
                val videoId = item.id ?: return@mapNotNull null
                val snippet = item.snippet ?: return@mapNotNull null
                mapVideoToTrack(videoId, snippet)
            }
            ProviderResult.Success(tracks)
        } catch (e: Exception) {
            ProviderResult.Error("YouTube liked videos sync failed: ${e.message}")
        }
    }

    private fun mapVideoToTrack(videoId: String, snippet: YouTubeSnippet): Track {
        val art = snippet.thumbnails?.high?.url ?: snippet.thumbnails?.medium?.url
        return Track(
            id = "youtube:$videoId",
            provider = ProviderId.YOUTUBE,
            title = snippet.title ?: "Music Video",
            artist = snippet.videoOwnerChannelTitle ?: snippet.channelTitle ?: "YouTube Artist",
            album = "YouTube Video",
            artworkUrl = art,
            durationMs = 0L,
            playbackRef = videoId,
            externalUrl = "https://www.youtube.com/watch?v=$videoId",
            releaseYear = snippet.publishedAt?.take(4),
            capabilities = TrackCapabilities(
                audioOnly = false,
                requiresVisibleVideo = true,
                supportsBackgroundPlayback = false,
                supportsEqualizer = false,
                supportsCrossfade = false,
                supportsOfflineDownload = false,
                isPreviewOnly = false,
                qualityLabel = "Official YouTube Video",
                policyNote = "Plays inside visible official YouTube player; background audio and downloads disabled.",
            ),
        )
    }
}

@Serializable
private data class YouTubeSearchResponse(val items: List<YouTubeSearchItem> = emptyList())

@Serializable
private data class YouTubeSearchItem(val id: YouTubeVideoId? = null, val snippet: YouTubeSnippet? = null)

@Serializable
private data class YouTubeVideoId(val videoId: String? = null)

@Serializable
private data class YouTubePlaylistListResponse(val items: List<YouTubePlaylistItemDto> = emptyList())

@Serializable
private data class YouTubePlaylistItemDto(val id: String? = null, val snippet: YouTubeSnippet? = null)

@Serializable
private data class YouTubePlaylistItemsResponse(val items: List<YouTubePlaylistEntryDto> = emptyList())

@Serializable
private data class YouTubePlaylistEntryDto(
    val snippet: YouTubeSnippet? = null,
    val contentDetails: YouTubeContentDetails? = null,
)

@Serializable
private data class YouTubeVideosResponse(val items: List<YouTubeVideoDto> = emptyList())

@Serializable
private data class YouTubeVideoDto(val id: String? = null, val snippet: YouTubeSnippet? = null)

@Serializable
private data class YouTubeContentDetails(val videoId: String? = null)

@Serializable
private data class YouTubeResourceId(val videoId: String? = null)

@Serializable
private data class YouTubeSnippet(
    val title: String? = null,
    val description: String? = null,
    val channelTitle: String? = null,
    val videoOwnerChannelTitle: String? = null,
    val publishedAt: String? = null,
    val thumbnails: YouTubeThumbnails? = null,
    val resourceId: YouTubeResourceId? = null,
)

@Serializable
private data class YouTubeThumbnails(
    val medium: YouTubeThumb? = null,
    val high: YouTubeThumb? = null,
)

@Serializable
private data class YouTubeThumb(val url: String? = null)
