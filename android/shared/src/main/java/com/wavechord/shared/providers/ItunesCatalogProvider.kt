package com.wavechord.shared.providers

import com.wavechord.shared.core.Album
import com.wavechord.shared.core.Artist
import com.wavechord.shared.core.HomeFeedSection
import com.wavechord.shared.core.ProviderCapabilities
import com.wavechord.shared.core.ProviderId
import com.wavechord.shared.core.SearchCatalogResult
import com.wavechord.shared.core.Track
import com.wavechord.shared.core.TrackCapabilities
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.parameter
import io.ktor.client.statement.bodyAsText
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

class ItunesCatalogProvider(
    private val httpClient: HttpClient,
    private val json: Json,
) : MusicProvider {

    override val id: ProviderId = ProviderId.ITUNES
    override val displayName: String = "iTunes Regional Catalog"

    override val capabilities: ProviderCapabilities = ProviderCapabilities(
        search = supported("Returns catalog metadata and 30-second AAC previews"),
        homeFeed = supported("Language-specific charts across Telugu, Hindi, Tamil, Malayalam, Kannada, English, Punjabi, Korean"),
        trending = supported("Regional catalog highlights"),
        artists = supported(),
        albums = supported(),
        playlists = unsupported("iTunes Search API does not expose user playlists."),
        likedSongs = unsupported("iTunes Search API does not expose personal liked tracks."),
        playback = supported("Authorized 30-second AAC preview stream"),
        accountSync = unsupported("No account authorization required."),
        recommendations = supported(),
        lyrics = unsupported("Lyrics resolved via LRCLIB."),
        offlineDownload = restricted("30-second previews cannot be archived for offline playback."),
        backgroundAudioAllowed = true,
        requiresVisibleVideoPlayer = false,
    )

    private val languageQueries = mapOf(
        "Telugu" to ("IN" to "telugu hits"),
        "Hindi" to ("IN" to "bollywood hits"),
        "Tamil" to ("IN" to "tamil hits"),
        "Malayalam" to ("IN" to "malayalam songs"),
        "Kannada" to ("IN" to "kannada hits"),
        "Punjabi" to ("IN" to "punjabi hits"),
        "Korean" to ("KR" to "kpop hits"),
        "English" to ("US" to "top pop hits"),
    )

    override suspend fun getHomeSections(
        languages: List<String>,
        explicitFilter: Boolean,
    ): ProviderResult<List<HomeFeedSection>> {
        return try {
            val activeLangs = if (languages.isEmpty()) listOf("English", "Telugu", "Hindi") else languages.take(5)
            val sections = activeLangs.mapNotNull { lang ->
                val (country, term) = languageQueries[lang] ?: ("US" to "$lang music")
                val tracks = queryItunes(term = term, country = country, limit = 12, languageLabel = lang)
                    .filterNot { explicitFilter && it.isExplicit }
                if (tracks.isEmpty()) null else HomeFeedSection(
                    id = "itunes_$lang",
                    title = "$lang Hits",
                    subtitle = "Authorized 30s catalog previews",
                    tracks = tracks,
                    albums = tracks.distinctBy { it.album }.take(6).map {
                        Album(
                            id = "itunes:album:${it.album.hashCode()}",
                            provider = ProviderId.ITUNES,
                            title = it.album,
                            artist = it.artist,
                            artworkUrl = it.artworkUrl,
                            releaseYear = it.releaseYear,
                            language = lang,
                        )
                    },
                )
            }
            ProviderResult.Success(sections)
        } catch (e: Exception) {
            ProviderResult.Error("Regional catalog unavailable: ${e.message}")
        }
    }

    override suspend fun search(
        query: String,
        limit: Int,
        explicitFilter: Boolean,
    ): ProviderResult<SearchCatalogResult> {
        return try {
            val tracks = queryItunes(term = query, country = "IN", limit = limit, languageLabel = null)
                .ifEmpty { queryItunes(term = query, country = "US", limit = limit, languageLabel = null) }
                .filterNot { explicitFilter && it.isExplicit }

            val artists = tracks.distinctBy { it.artist }.take(8).map {
                Artist(
                    id = "itunes:artist:${it.artist.hashCode()}",
                    provider = ProviderId.ITUNES,
                    name = it.artist,
                    artworkUrl = it.artworkUrl,
                    genre = it.genre,
                )
            }
            val albums = tracks.distinctBy { it.album }.take(8).map {
                Album(
                    id = "itunes:album:${it.album.hashCode()}",
                    provider = ProviderId.ITUNES,
                    title = it.album,
                    artist = it.artist,
                    artworkUrl = it.artworkUrl,
                    releaseYear = it.releaseYear,
                )
            }
            ProviderResult.Success(SearchCatalogResult(tracks = tracks, artists = artists, albums = albums))
        } catch (e: Exception) {
            ProviderResult.Error("iTunes catalog search failed: ${e.message}")
        }
    }

    private suspend fun queryItunes(
        term: String,
        country: String,
        limit: Int,
        languageLabel: String?,
    ): List<Track> {
        val rawBody = httpClient.get("https://itunes.apple.com/search") {
            parameter("term", term)
            parameter("media", "music")
            parameter("entity", "song")
            parameter("country", country)
            parameter("limit", limit)
        }.bodyAsText()

        val parsed = json.decodeFromString<ItunesResponse>(rawBody)
        return parsed.results.mapNotNull { item ->
            val preview = item.previewUrl ?: return@mapNotNull null
            val title = item.trackName ?: return@mapNotNull null
            val hiResArt = item.artworkUrl100?.replace("100x100bb", "600x600bb")
            Track(
                id = "itunes:${item.trackId}",
                provider = ProviderId.ITUNES,
                title = title,
                artist = item.artistName ?: "Unknown Artist",
                album = item.collectionName ?: title,
                artworkUrl = hiResArt,
                durationMs = item.trackTimeMillis ?: 30_000L,
                playbackRef = preview,
                externalUrl = item.trackViewUrl,
                genre = item.primaryGenreName,
                language = languageLabel,
                releaseYear = item.releaseDate?.take(4),
                isExplicit = item.trackExplicitness == "explicit",
                codec = "AAC-LC",
                bitrateKbps = 256,
                sampleRateHz = 44_100,
                channelCount = 2,
                capabilities = TrackCapabilities(
                    audioOnly = true,
                    requiresVisibleVideo = false,
                    supportsBackgroundPlayback = true,
                    supportsEqualizer = true,
                    supportsCrossfade = true,
                    supportsOfflineDownload = false,
                    isPreviewOnly = true,
                    qualityLabel = "30s Preview (AAC)",
                    policyNote = "Authorized 30-second catalog preview",
                ),
            )
        }
    }
}

@Serializable
private data class ItunesResponse(val results: List<ItunesItemDto> = emptyList())

@Serializable
private data class ItunesItemDto(
    val trackId: Long = 0L,
    val trackName: String? = null,
    val artistName: String? = null,
    val collectionName: String? = null,
    val artworkUrl100: String? = null,
    val previewUrl: String? = null,
    val trackViewUrl: String? = null,
    val primaryGenreName: String? = null,
    val releaseDate: String? = null,
    val trackTimeMillis: Long? = null,
    val trackExplicitness: String? = null,
)
