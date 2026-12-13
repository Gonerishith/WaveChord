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
enum class OutputPrecision {
    PCM_16,
    FLOAT_32,
}

@Serializable
enum class BitPerfectMode {
    OFF,
    USB_DIRECT,
    AAUDIO_EXCLUSIVE,
    ANDROID14_USB,
}

@Serializable
enum class AutomixPerformanceMode(val threadCount: Int) {
    EFFICIENT(1),
    BALANCED(2),
    PERFORMANCE(4),
}

@Serializable
enum class EqMode {
    DYNAMIC,
    MANUAL,
}

@Serializable
enum class DynamicToneSpread {
    BROAD,
    FOCUSED,
}

@Serializable
data class AudioHardwareCapabilities(
    val platform: String = "android",
    val engineName: String = "AudioTrack",
    val deviceName: String = "Device Speaker",
    val routeType: String = "phone-speaker",
    val sampleRateHz: Int = 48000,
    val activePrecision: String = "float32",
    val supportsPcm16: Boolean = true,
    val supportsFloat32: Boolean = true,
    val hasUsbDac: Boolean = false,
    val usbDacName: String? = null,
    val usbDacPermissionGranted: Boolean = false,
    val androidSdkInt: Int = 0,
    val supportsUsbDirectDriver: Boolean = false,
    val usbDirectDriverReason: String? = null,
    val supportsAaudioExclusive: Boolean = false,
    val aaudioExclusiveReason: String? = null,
    val supportsAndroid14UsbBitPerfect: Boolean = false,
    val android14UsbReason: String? = null,
    val systemEqualizerAvailable: Boolean = false,
    val systemEqualizerReason: String? = null,
    val audioSessionId: Int = 0,
    val dspPrecision: String = "float32",
    val hardwarePrecisionLabel: String? = null,
    val nativeSpatialAudioAvailable: Boolean = false,
    val nativeSpatialAudioEnabled: Boolean = false,
    val spatialAudioEngineLabel: String = "Mid/Side stereo widening",
)

@Serializable
data class AudioSettings(
    val eqEnabled: Boolean = false,
    val eqMode: EqMode = EqMode.MANUAL,
    val eqPresetName: String = "Flat",
    val eqBandLevelsMb: List<Int> = listOf(0, 0, 0, 0, 0, 0, 0), // 7 bands: 60, 150, 400, 1k, 2.5k, 6k, 14k Hz
    val dynamicToneWarmth: Float = 0f, // -10 .. +10
    val dynamicToneMidrange: Float = 0f, // -10 .. +10
    val dynamicToneSpread: DynamicToneSpread = DynamicToneSpread.BROAD,
    val bassBoostStrength: Int = 0, // 0..1000
    val loudnessGainMb: Int = 0, // legacy compatibility gain
    val loudnessNormalization: Boolean = true,
    val disableNormalizationOnSpeaker: Boolean = true,
    val trackLoudnessDb: Float = 0f, // -12..+8 dB replay gain offset
    val playbackSpeed: Float = 1.0f, // 0.5f..2.0f
    val crossfadeSeconds: Int = 0, // 0..12
    val gaplessEnabled: Boolean = true,
    val skipSilenceEnabled: Boolean = false,
    val fadeOutBeforePausing: Boolean = true,
    val spatialAudioEnabled: Boolean = false,
    val stereoBalance: Float = 0.0f, // -1.0..1.0
    val outputPrecision: OutputPrecision = OutputPrecision.FLOAT_32,
    val preferUsbDac: Boolean = true,
    val bitPerfectMode: BitPerfectMode = BitPerfectMode.OFF,
    val automixEnabled: Boolean = false,
    val artTransitionEnabled: Boolean = true,
    val miniPlayerArtTransitionEnabled: Boolean = false,
    val automixPerformance: AutomixPerformanceMode = AutomixPerformanceMode.BALANCED,
    val wifiQuality: AudioQuality = AudioQuality.LOSSLESS,
    val mobileQuality: AudioQuality = AudioQuality.HIGH,
) {
    fun normalized7BandLevelsMb(): List<Int> {
        if (eqBandLevelsMb.size >= 7) return eqBandLevelsMb.take(7)
        if (eqBandLevelsMb.size == 5) {
            val (b60, b230, b910, b3600, b14k) = eqBandLevelsMb
            return listOf(
                b60,
                (b60 + b230) / 2,
                (b230 * 0.7f + b910 * 0.3f).toInt(),
                b910,
                (b910 + b3600) / 2,
                (b3600 * 0.75f + b14k * 0.25f).toInt(),
                b14k,
            )
        }
        return (eqBandLevelsMb + List(7 - eqBandLevelsMb.size) { 0 }).take(7)
    }

    fun isSkipSilenceCompatible(): Boolean =
        bitPerfectMode == BitPerfectMode.OFF && outputPrecision == OutputPrecision.PCM_16
}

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
    val showCachedSongsFolder: Boolean = false,
    val songCacheLimitBytes: Long = 1024L * 1024L * 1024L,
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
