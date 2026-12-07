package com.wavechord.app.synchronization

import com.wavechord.app.database.LikedTrackEntity
import com.wavechord.app.database.PlaylistDao
import com.wavechord.app.database.PlaylistEntity
import com.wavechord.app.database.PlaylistItemEntity
import com.wavechord.app.database.TrackDao
import com.wavechord.app.database.TrackEntity
import com.wavechord.shared.providers.ProviderResult
import com.wavechord.shared.providers.SpotifyAuthorizedProvider
import com.wavechord.shared.providers.YouTubeAuthorizedProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import javax.inject.Inject
import javax.inject.Singleton

data class SyncState(
    val isSyncing: Boolean = false,
    val lastSyncedAtEpochMs: Long? = null,
    val message: String? = null,
)

@Singleton
class AccountSyncManager @Inject constructor(
    private val spotifyProvider: SpotifyAuthorizedProvider,
    private val youTubeProvider: YouTubeAuthorizedProvider,
    private val trackDao: TrackDao,
    private val playlistDao: PlaylistDao,
) {
    private val _state = MutableStateFlow(SyncState())
    val state: StateFlow<SyncState> = _state.asStateFlow()

    suspend fun syncAuthorizedServices() = withContext(Dispatchers.IO) {
        val hasSpotify = spotifyProvider.isAuthorized()
        val hasYouTubeOAuth = youTubeProvider.getPlaylists() !is ProviderResult.Unavailable

        if (!hasSpotify && !hasYouTubeOAuth) {
            _state.value = SyncState(
                isSyncing = false,
                message = "No authorized music service connected for library sync. Sign in to Spotify or authorize YouTube read-only access.",
            )
            return@withContext
        }

        _state.value = _state.value.copy(isSyncing = true, message = "Syncing authorized playlists & saved tracks...")
        var syncedCount = 0

        if (hasSpotify) {
            when (val plRes = spotifyProvider.getPlaylists()) {
                is ProviderResult.Success -> {
                    syncedCount += persistRemotePlaylists(plRes.data)
                }
                is ProviderResult.Error -> {
                    _state.value = SyncState(isSyncing = false, message = plRes.message)
                    return@withContext
                }
                is ProviderResult.Unavailable -> Unit
            }

            when (val likedRes = spotifyProvider.getLikedTracks()) {
                is ProviderResult.Success -> persistLikedTracks(likedRes.data)
                else -> Unit
            }
        }

        when (val ytPlRes = youTubeProvider.getPlaylists()) {
            is ProviderResult.Success -> syncedCount += persistRemotePlaylists(ytPlRes.data)
            else -> Unit
        }

        when (val ytLikedRes = youTubeProvider.getLikedTracks()) {
            is ProviderResult.Success -> persistLikedTracks(ytLikedRes.data)
            else -> Unit
        }

        _state.value = SyncState(
            isSyncing = false,
            lastSyncedAtEpochMs = System.currentTimeMillis(),
            message = "Synced $syncedCount playlists from authorized music accounts.",
        )
    }

    private suspend fun persistRemotePlaylists(playlists: List<com.wavechord.shared.core.Playlist>): Int {
        var count = 0
        playlists.forEach { pl ->
            trackDao.upsertAll(pl.tracks.map { TrackEntity.fromDomain(it) })
            playlistDao.upsertPlaylist(
                PlaylistEntity(
                    id = pl.id,
                    name = pl.name,
                    description = pl.description,
                    artworkUrl = pl.artworkUrl,
                    provider = pl.provider.name,
                    createdAtEpochMs = System.currentTimeMillis(),
                    updatedAtEpochMs = System.currentTimeMillis(),
                    isReadOnlyRemote = true,
                )
            )
            playlistDao.replacePlaylistItems(
                pl.id,
                pl.tracks.mapIndexed { idx, track ->
                    PlaylistItemEntity(pl.id, track.id, idx, System.currentTimeMillis())
                }
            )
            count++
        }
        return count
    }

    private suspend fun persistLikedTracks(tracks: List<com.wavechord.shared.core.Track>) {
        trackDao.upsertAll(tracks.map { TrackEntity.fromDomain(it) })
        tracks.forEach { track ->
            trackDao.likeTrack(LikedTrackEntity(track.id, System.currentTimeMillis()))
        }
    }
}
