package com.wavechord.app.database

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import kotlinx.coroutines.flow.Flow

@Dao
interface TrackDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(tracks: List<TrackEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(track: TrackEntity)

    @Query("SELECT * FROM tracks WHERE id = :id")
    suspend fun getById(id: String): TrackEntity?

    @Query("SELECT t.* FROM tracks t INNER JOIN liked_tracks l ON t.id = l.trackId ORDER BY l.likedAtEpochMs DESC")
    fun observeLikedTracks(): Flow<List<TrackEntity>>

    @Query("SELECT EXISTS(SELECT 1 FROM liked_tracks WHERE trackId = :trackId)")
    fun observeIsLiked(trackId: String): Flow<Boolean>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun likeTrack(entry: LikedTrackEntity)

    @Query("DELETE FROM liked_tracks WHERE trackId = :trackId")
    suspend fun unlikeTrack(trackId: String)

    @Query("SELECT * FROM tracks WHERE provider = 'LOCAL' ORDER BY title ASC")
    fun observeLocalTracks(): Flow<List<TrackEntity>>
}

@Dao
interface PlaylistDao {
    @Query("SELECT * FROM playlists ORDER BY updatedAtEpochMs DESC")
    fun observePlaylists(): Flow<List<PlaylistEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertPlaylist(playlist: PlaylistEntity)

    @Query("UPDATE playlists SET name = :name, updatedAtEpochMs = :updatedAt WHERE id = :id")
    suspend fun renamePlaylist(id: String, name: String, updatedAt: Long)

    @Query("DELETE FROM playlists WHERE id = :id")
    suspend fun deletePlaylist(id: String)

    @Query("SELECT t.* FROM tracks t INNER JOIN playlist_items p ON t.id = p.trackId WHERE p.playlistId = :playlistId ORDER BY p.position ASC")
    fun observePlaylistTracks(playlistId: String): Flow<List<TrackEntity>>

    @Query("SELECT COALESCE(MAX(position), -1) + 1 FROM playlist_items WHERE playlistId = :playlistId")
    suspend fun nextPosition(playlistId: String): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertPlaylistItem(item: PlaylistItemEntity)

    @Query("DELETE FROM playlist_items WHERE playlistId = :playlistId")
    suspend fun clearPlaylistItems(playlistId: String)

    @Query("DELETE FROM playlist_items WHERE playlistId = :playlistId AND trackId = :trackId")
    suspend fun removeTrackFromPlaylist(playlistId: String, trackId: String)

    @Transaction
    suspend fun replacePlaylistItems(playlistId: String, items: List<PlaylistItemEntity>) {
        clearPlaylistItems(playlistId)
        items.forEach { insertPlaylistItem(it) }
    }
}

data class HistoryRow(
    val trackId: String,
    val playedAtEpochMs: Long,
    val listenedDurationMs: Long,
)

data class TrackPlayAggregate(
    val trackId: String,
    val playCount: Int,
    val totalDurationMs: Long,
)

@Dao
interface HistoryDao {
    @Insert
    suspend fun insert(entry: PlaybackHistoryEntity)

    @Query("SELECT t.* FROM tracks t INNER JOIN playback_history h ON t.id = h.trackId GROUP BY t.id ORDER BY MAX(h.playedAtEpochMs) DESC LIMIT 100")
    fun observeRecentlyPlayedTracks(): Flow<List<TrackEntity>>

    @Query("SELECT * FROM playback_history ORDER BY playedAtEpochMs DESC LIMIT 500")
    fun observeAllHistory(): Flow<List<PlaybackHistoryEntity>>

    @Query("SELECT trackId, COUNT(*) as playCount, SUM(listenedDurationMs) as totalDurationMs FROM playback_history GROUP BY trackId ORDER BY playCount DESC LIMIT 25")
    fun observeMostPlayedAggregates(): Flow<List<TrackPlayAggregate>>

    @Query("SELECT COALESCE(SUM(listenedDurationMs), 0) FROM playback_history")
    fun observeTotalListeningMs(): Flow<Long>

    @Query("DELETE FROM playback_history")
    suspend fun clearHistory()
}

@Dao
interface QueueDao {
    @Query("SELECT q.*, t.* FROM queue_items q INNER JOIN tracks t ON q.trackId = t.id ORDER BY q.position ASC")
    suspend fun loadPersistedQueue(): List<QueueWithTrack>

    @Query("DELETE FROM queue_items")
    suspend fun clearQueue()

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(items: List<QueueItemEntity>)

    @Transaction
    suspend fun replaceQueue(items: List<QueueItemEntity>) {
        clearQueue()
        if (items.isNotEmpty()) insertAll(items)
    }
}

data class QueueWithTrack(
    val position: Int,
    val trackId: String,
    val isCurrent: Boolean,
    val resumePositionMs: Long,
    val id: String,
    val provider: String,
    val title: String,
    val artist: String,
    val album: String,
    val artworkUrl: String?,
    val durationMs: Long,
    val playbackRef: String,
    val downloadUrl: String?,
    val externalUrl: String?,
    val genre: String?,
    val language: String?,
    val releaseYear: String?,
    val isExplicit: Boolean,
    val isOfflineCached: Boolean,
    val codec: String?,
    val bitrateKbps: Int?,
    val sampleRateHz: Int?,
    val bitDepth: Int?,
    val channelCount: Int?,
    val audioOnly: Boolean,
    val requiresVisibleVideo: Boolean,
    val supportsBackgroundPlayback: Boolean,
    val supportsEqualizer: Boolean,
    val supportsCrossfade: Boolean,
    val supportsOfflineDownload: Boolean,
    val isPreviewOnly: Boolean,
    val qualityLabel: String,
    val policyNote: String?,
) {
    fun toTrackEntity(): TrackEntity = TrackEntity(
        id, provider, title, artist, album, artworkUrl, durationMs, playbackRef, downloadUrl,
        externalUrl, genre, language, releaseYear, isExplicit, isOfflineCached, codec, bitrateKbps,
        sampleRateHz, bitDepth, channelCount, audioOnly, requiresVisibleVideo,
        supportsBackgroundPlayback, supportsEqualizer, supportsCrossfade, supportsOfflineDownload,
        isPreviewOnly, qualityLabel, policyNote
    )
}

@Dao
interface OfflineDao {
    @Query("SELECT * FROM offline_tracks ORDER BY downloadedAtEpochMs DESC")
    fun observeAll(): Flow<List<OfflineTrackEntity>>

    @Query("SELECT t.* FROM tracks t INNER JOIN offline_tracks o ON t.id = o.trackId WHERE o.status = 'COMPLETED' ORDER BY o.downloadedAtEpochMs DESC")
    fun observeCompletedTracks(): Flow<List<TrackEntity>>

    @Query("SELECT * FROM offline_tracks WHERE trackId = :trackId")
    suspend fun getByTrackId(trackId: String): OfflineTrackEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(item: OfflineTrackEntity)

    @Query("DELETE FROM offline_tracks WHERE trackId = :trackId")
    suspend fun deleteByTrackId(trackId: String)

    @Query("SELECT COALESCE(SUM(fileSizeBytes), 0) FROM offline_tracks WHERE status = 'COMPLETED'")
    fun observeTotalOfflineBytes(): Flow<Long>
}

@Dao
interface LyricsDao {
    @Query("SELECT * FROM cached_lyrics WHERE trackId = :trackId")
    suspend fun getByTrackId(trackId: String): CachedLyricsEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: CachedLyricsEntity)

    @Query("DELETE FROM cached_lyrics")
    suspend fun clearAll()
}

@Dao
interface SearchHistoryDao {
    @Query("SELECT * FROM search_history ORDER BY searchedAtEpochMs DESC LIMIT 15")
    fun observeRecent(): Flow<List<SearchHistoryEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entry: SearchHistoryEntity)

    @Query("DELETE FROM search_history WHERE query = :query")
    suspend fun delete(query: String)

    @Query("DELETE FROM search_history")
    suspend fun clear()
}
