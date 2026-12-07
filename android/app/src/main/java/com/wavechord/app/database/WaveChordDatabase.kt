package com.wavechord.app.database

import androidx.room.Database
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.PrimaryKey
import androidx.room.RoomDatabase
import com.wavechord.shared.core.ProviderId
import com.wavechord.shared.core.Track
import com.wavechord.shared.core.TrackCapabilities

@Entity(tableName = "tracks")
data class TrackEntity(
    @PrimaryKey val id: String,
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
    fun toDomain(): Track = Track(
        id = id,
        provider = runCatching { ProviderId.valueOf(provider) }.getOrDefault(ProviderId.LOCAL),
        title = title,
        artist = artist,
        album = album,
        artworkUrl = artworkUrl,
        durationMs = durationMs,
        playbackRef = playbackRef,
        downloadUrl = downloadUrl,
        externalUrl = externalUrl,
        genre = genre,
        language = language,
        releaseYear = releaseYear,
        isExplicit = isExplicit,
        isOfflineCached = isOfflineCached,
        codec = codec,
        bitrateKbps = bitrateKbps,
        sampleRateHz = sampleRateHz,
        bitDepth = bitDepth,
        channelCount = channelCount,
        capabilities = TrackCapabilities(
            audioOnly = audioOnly,
            requiresVisibleVideo = requiresVisibleVideo,
            supportsBackgroundPlayback = supportsBackgroundPlayback,
            supportsEqualizer = supportsEqualizer,
            supportsCrossfade = supportsCrossfade,
            supportsOfflineDownload = supportsOfflineDownload,
            isPreviewOnly = isPreviewOnly,
            qualityLabel = qualityLabel,
            policyNote = policyNote,
        ),
    )

    companion object {
        fun fromDomain(track: Track): TrackEntity = TrackEntity(
            id = track.id,
            provider = track.provider.name,
            title = track.title,
            artist = track.artist,
            album = track.album,
            artworkUrl = track.artworkUrl,
            durationMs = track.durationMs,
            playbackRef = track.playbackRef,
            downloadUrl = track.downloadUrl,
            externalUrl = track.externalUrl,
            genre = track.genre,
            language = track.language,
            releaseYear = track.releaseYear,
            isExplicit = track.isExplicit,
            isOfflineCached = track.isOfflineCached,
            codec = track.codec,
            bitrateKbps = track.bitrateKbps,
            sampleRateHz = track.sampleRateHz,
            bitDepth = track.bitDepth,
            channelCount = track.channelCount,
            audioOnly = track.capabilities.audioOnly,
            requiresVisibleVideo = track.capabilities.requiresVisibleVideo,
            supportsBackgroundPlayback = track.capabilities.supportsBackgroundPlayback,
            supportsEqualizer = track.capabilities.supportsEqualizer,
            supportsCrossfade = track.capabilities.supportsCrossfade,
            supportsOfflineDownload = track.capabilities.supportsOfflineDownload,
            isPreviewOnly = track.capabilities.isPreviewOnly,
            qualityLabel = track.capabilities.qualityLabel,
            policyNote = track.capabilities.policyNote,
        )
    }
}

@Entity(tableName = "liked_tracks")
data class LikedTrackEntity(
    @PrimaryKey val trackId: String,
    val likedAtEpochMs: Long,
)

@Entity(tableName = "playlists")
data class PlaylistEntity(
    @PrimaryKey val id: String,
    val name: String,
    val description: String,
    val artworkUrl: String?,
    val provider: String,
    val createdAtEpochMs: Long,
    val updatedAtEpochMs: Long,
    val isReadOnlyRemote: Boolean,
)

@Entity(
    tableName = "playlist_items",
    primaryKeys = ["playlistId", "position"],
    foreignKeys = [
        ForeignKey(
            entity = PlaylistEntity::class,
            parentColumns = ["id"],
            childColumns = ["playlistId"],
            onDelete = ForeignKey.CASCADE,
        ),
    ],
    indices = [Index("playlistId"), Index("trackId")],
)
data class PlaylistItemEntity(
    val playlistId: String,
    val trackId: String,
    val position: Int,
    val addedAtEpochMs: Long,
)

@Entity(tableName = "playback_history", indices = [Index("playedAtEpochMs"), Index("trackId")])
data class PlaybackHistoryEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val trackId: String,
    val playedAtEpochMs: Long,
    val listenedDurationMs: Long,
)

@Entity(tableName = "queue_items")
data class QueueItemEntity(
    @PrimaryKey val position: Int,
    val trackId: String,
    val isCurrent: Boolean,
    val resumePositionMs: Long,
)

@Entity(tableName = "offline_tracks")
data class OfflineTrackEntity(
    @PrimaryKey val trackId: String,
    val localFileUri: String,
    val fileSizeBytes: Long,
    val downloadedAtEpochMs: Long,
    val status: String, // DOWNLOADING, PAUSED, COMPLETED, FAILED
    val progressPercent: Int,
)

@Entity(tableName = "cached_lyrics")
data class CachedLyricsEntity(
    @PrimaryKey val trackId: String,
    val status: String,
    val source: String,
    val rawContent: String,
    val updatedAtEpochMs: Long,
)

@Entity(tableName = "search_history")
data class SearchHistoryEntity(
    @PrimaryKey val query: String,
    val searchedAtEpochMs: Long,
)

@Database(
    entities = [
        TrackEntity::class,
        LikedTrackEntity::class,
        PlaylistEntity::class,
        PlaylistItemEntity::class,
        PlaybackHistoryEntity::class,
        QueueItemEntity::class,
        OfflineTrackEntity::class,
        CachedLyricsEntity::class,
        SearchHistoryEntity::class,
    ],
    version = 1,
    exportSchema = false,
)
abstract class WaveChordDatabase : RoomDatabase() {
    abstract fun trackDao(): TrackDao
    abstract fun playlistDao(): PlaylistDao
    abstract fun historyDao(): HistoryDao
    abstract fun queueDao(): QueueDao
    abstract fun offlineDao(): OfflineDao
    abstract fun lyricsDao(): LyricsDao
    abstract fun searchHistoryDao(): SearchHistoryDao
}
