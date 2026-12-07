package com.wavechord.shared.core

import kotlinx.serialization.Serializable

@Serializable
enum class ProviderId {
    AUDIUS,
    ITUNES,
    JAMENDO,
    YOUTUBE,
    SPOTIFY,
    LOCAL,
}

@Serializable
enum class CapabilityState {
    SUPPORTED,
    REQUIRES_AUTHORIZATION,
    RESTRICTED_BY_POLICY,
    UNSUPPORTED,
}

@Serializable
data class CapabilityStatus(
    val state: CapabilityState,
    val reason: String? = null,
)

@Serializable
data class ProviderCapabilities(
    val search: CapabilityStatus,
    val homeFeed: CapabilityStatus,
    val trending: CapabilityStatus,
    val artists: CapabilityStatus,
    val albums: CapabilityStatus,
    val playlists: CapabilityStatus,
    val likedSongs: CapabilityStatus,
    val playback: CapabilityStatus,
    val accountSync: CapabilityStatus,
    val recommendations: CapabilityStatus,
    val lyrics: CapabilityStatus,
    val offlineDownload: CapabilityStatus,
    val backgroundAudioAllowed: Boolean,
    val requiresVisibleVideoPlayer: Boolean,
)

@Serializable
data class TrackCapabilities(
    val audioOnly: Boolean,
    val requiresVisibleVideo: Boolean,
    val supportsBackgroundPlayback: Boolean,
    val supportsEqualizer: Boolean,
    val supportsCrossfade: Boolean,
    val supportsOfflineDownload: Boolean,
    val isPreviewOnly: Boolean,
    val qualityLabel: String,
    val policyNote: String? = null,
)

@Serializable
data class Track(
    val id: String,
    val provider: ProviderId,
    val title: String,
    val artist: String,
    val album: String,
    val artworkUrl: String?,
    val durationMs: Long,
    val playbackRef: String,
    val downloadUrl: String? = null,
    val externalUrl: String? = null,
    val genre: String? = null,
    val language: String? = null,
    val releaseYear: String? = null,
    val isExplicit: Boolean = false,
    val isOfflineCached: Boolean = false,
    val codec: String? = null,
    val bitrateKbps: Int? = null,
    val sampleRateHz: Int? = null,
    val bitDepth: Int? = null,
    val channelCount: Int? = null,
    val capabilities: TrackCapabilities,
)

@Serializable
data class Artist(
    val id: String,
    val provider: ProviderId,
    val name: String,
    val artworkUrl: String?,
    val genre: String? = null,
    val followerCount: Long? = null,
)

@Serializable
data class Album(
    val id: String,
    val provider: ProviderId,
    val title: String,
    val artist: String,
    val artworkUrl: String?,
    val releaseYear: String? = null,
    val trackCount: Int? = null,
    val language: String? = null,
)

@Serializable
data class Playlist(
    val id: String,
    val name: String,
    val description: String = "",
    val artworkUrl: String? = null,
    val provider: ProviderId = ProviderId.LOCAL,
    val tracks: List<Track> = emptyList(),
    val createdAtEpochMs: Long = 0L,
    val updatedAtEpochMs: Long = 0L,
    val isSystemMix: Boolean = false,
    val isReadOnlyRemote: Boolean = false,
)

@Serializable
data class PlaybackQueue(
    val tracks: List<Track> = emptyList(),
    val currentIndex: Int = -1,
    val shuffleEnabled: Boolean = false,
    val repeatMode: RepeatMode = RepeatMode.OFF,
    val positionMs: Long = 0L,
)

@Serializable
data class PlaybackHistory(
    val track: Track,
    val playedAtEpochMs: Long,
    val listenedDurationMs: Long,
)

@Serializable
enum class AccountType {
    GUEST,
    GOOGLE_PROFILE,
    SPOTIFY,
}

@Serializable
data class UserAccount(
    val id: String,
    val type: AccountType,
    val displayName: String,
    val email: String? = null,
    val photoUrl: String? = null,
    val isSessionExpired: Boolean = false,
    val connectedAtEpochMs: Long = 0L,
    val capabilitiesSummary: String = "",
)

@Serializable
data class LyricWord(
    val startTimeMs: Long,
    val text: String,
)

@Serializable
data class LyricLine(
    val timeMs: Long,
    val text: String,
    val words: List<LyricWord> = emptyList(),
)

@Serializable
enum class LyricsStatus {
    SYNCED,
    WORD_SYNCED,
    PLAIN,
    UNAVAILABLE,
}

@Serializable
data class Lyrics(
    val status: LyricsStatus,
    val source: String,
    val lines: List<LyricLine> = emptyList(),
    val plainText: String? = null,
    val message: String? = null,
)

@Serializable
data class OfflineTrack(
    val trackId: String,
    val localFileUri: String,
    val fileSizeBytes: Long,
    val downloadedAtEpochMs: Long,
    val provider: ProviderId,
)

@Serializable
enum class ThemeMode {
    SYSTEM,
    LIGHT,
    DARK,
    AMOLED,
}

@Serializable
enum class AccentPreset {
    CRIMSON,
    AMBER,
    COBALT,
    EMERALD,
    VIOLET,
    DYNAMIC_ARTWORK,
}

@Serializable
enum class AudioQuality {
    STANDARD,
    HIGH,
    LOSSLESS,
}

@Serializable
enum class RepeatMode {
    OFF,
    ALL,
    ONE,
}

@Serializable
data class AudioSettings(
    val eqEnabled: Boolean = false,
    val eqPresetName: String = "Flat",
    val eqBandLevelsMb: List<Int> = listOf(0, 0, 0, 0, 0),
    val bassBoostStrength: Int = 0, // 0..1000
    val loudnessGainMb: Int = 0, // volume normalization / gain
    val playbackSpeed: Float = 1.0f, // 0.5f..2.0f
    val crossfadeSeconds: Int = 0, // 0..12
    val gaplessEnabled: Boolean = true,
    val skipSilenceEnabled: Boolean = false,
    val stereoBalance: Float = 0.0f, // -1.0..1.0
    val automixEnabled: Boolean = false,
    val wifiQuality: AudioQuality = AudioQuality.LOSSLESS,
    val mobileQuality: AudioQuality = AudioQuality.HIGH,
)

@Serializable
data class UserPreferences(
    val onboardingCompleted: Boolean = false,
    val preferredLanguages: List<String> = listOf("English", "Telugu", "Hindi"),
    val favoriteGenres: List<String> = listOf("Pop", "Indie", "Soundtrack"),
    val themeMode: ThemeMode = ThemeMode.AMOLED,
    val accentPreset: AccentPreset = AccentPreset.DYNAMIC_ARTWORK,
    val frostedGlassEnabled: Boolean = true,
    val animationsEnabled: Boolean = true,
    val fontScale: Float = 1.0f,
    val wifiOnlyDownloads: Boolean = true,
    val explicitFilterEnabled: Boolean = false,
    val lyricsFontSizeSp: Int = 24,
    val lyricsAnimationsEnabled: Boolean = true,
    val lyricsOffsetMs: Long = 0L,
    val saveListeningHistory: Boolean = true,
    val analyticsEnabled: Boolean = false,
    val audioSettings: AudioSettings = AudioSettings(),
)

@Serializable
data class ListeningStatistics(
    val totalListeningMs: Long = 0L,
    val topTracks: List<TrackStatItem> = emptyList(),
    val topArtists: List<ArtistStatItem> = emptyList(),
    val topGenres: List<GenreStatItem> = emptyList(),
    val dailyMinutes: Map<String, Int> = emptyMap(),
    val weeklyTotalMs: Long = 0L,
    val monthlyTotalMs: Long = 0L,
)

@Serializable
data class TrackStatItem(
    val track: Track,
    val playCount: Int,
    val totalDurationMs: Long,
)

@Serializable
data class ArtistStatItem(
    val artistName: String,
    val playCount: Int,
    val totalDurationMs: Long,
)

@Serializable
data class GenreStatItem(
    val genre: String,
    val playCount: Int,
)

@Serializable
data class HomeFeedSection(
    val id: String,
    val title: String,
    val subtitle: String? = null,
    val tracks: List<Track> = emptyList(),
    val artists: List<Artist> = emptyList(),
    val albums: List<Album> = emptyList(),
    val playlists: List<Playlist> = emptyList(),
)

@Serializable
data class SearchCatalogResult(
    val tracks: List<Track> = emptyList(),
    val artists: List<Artist> = emptyList(),
    val albums: List<Album> = emptyList(),
    val playlists: List<Playlist> = emptyList(),
    val videos: List<Track> = emptyList(),
    val providerNotices: List<String> = emptyList(),
)
