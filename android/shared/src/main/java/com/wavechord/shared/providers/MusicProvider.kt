package com.wavechord.shared.providers

import com.wavechord.shared.core.Album
import com.wavechord.shared.core.Artist
import com.wavechord.shared.core.CapabilityState
import com.wavechord.shared.core.CapabilityStatus
import com.wavechord.shared.core.HomeFeedSection
import com.wavechord.shared.core.Playlist
import com.wavechord.shared.core.ProviderCapabilities
import com.wavechord.shared.core.ProviderId
import com.wavechord.shared.core.SearchCatalogResult
import com.wavechord.shared.core.Track

sealed interface ProviderResult<out T> {
    data class Success<T>(val data: T) : ProviderResult<T>
    data class Unavailable(val reason: String, val requiresAuth: Boolean = false) : ProviderResult<Nothing>
    data class Error(val message: String, val retryable: Boolean = true) : ProviderResult<Nothing>
}

interface MusicProvider {
    val id: ProviderId
    val displayName: String
    val capabilities: ProviderCapabilities

    suspend fun isAuthorized(): Boolean = true

    suspend fun getHomeSections(languages: List<String>, explicitFilter: Boolean): ProviderResult<List<HomeFeedSection>> =
        ProviderResult.Unavailable(
            capabilities.homeFeed.reason ?: "$displayName does not provide a home feed."
        )

    suspend fun getTrending(limit: Int = 20, explicitFilter: Boolean = false): ProviderResult<List<Track>> =
        ProviderResult.Unavailable(
            capabilities.trending.reason ?: "$displayName does not provide trending tracks."
        )

    suspend fun search(
        query: String,
        limit: Int = 20,
        explicitFilter: Boolean = false,
    ): ProviderResult<SearchCatalogResult> =
        ProviderResult.Unavailable(
            capabilities.search.reason ?: "$displayName does not support search."
        )

    suspend fun getPlaylists(): ProviderResult<List<Playlist>> =
        ProviderResult.Unavailable(
            capabilities.playlists.reason ?: "$displayName does not expose account playlists."
        )

    suspend fun getLikedTracks(): ProviderResult<List<Track>> =
        ProviderResult.Unavailable(
            capabilities.likedSongs.reason ?: "$displayName does not expose liked songs."
        )

    suspend fun getArtists(): ProviderResult<List<Artist>> =
        ProviderResult.Unavailable(
            capabilities.artists.reason ?: "$displayName does not expose saved artists."
        )

    suspend fun getAlbums(): ProviderResult<List<Album>> =
        ProviderResult.Unavailable(
            capabilities.albums.reason ?: "$displayName does not expose saved albums."
        )
}

fun supported(note: String? = null) = CapabilityStatus(CapabilityState.SUPPORTED, note)
fun requiresAuth(note: String) = CapabilityStatus(CapabilityState.REQUIRES_AUTHORIZATION, note)
fun restricted(note: String) = CapabilityStatus(CapabilityState.RESTRICTED_BY_POLICY, note)
fun unsupported(note: String) = CapabilityStatus(CapabilityState.UNSUPPORTED, note)
