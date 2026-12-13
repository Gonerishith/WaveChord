# WaveChord Android (Native Kotlin + Jetpack Compose)

WaveChord is a native Android music listening application inspired by [BitChord](https://github.com/kushagrasinghx/BitChord) and Apple Music aesthetics. It is structured as a multi-module Gradle Kotlin DSL project under `/android/`.

## 1. Architecture & Modules

- **`:shared`** (`com.wavechord.shared`)
  - `core/Models.kt`: Domain models (`Track`, `Artist`, `Album`, `Playlist`, `PlaybackQueue`, `PlaybackHistory`, `UserAccount`, `ProviderCapabilities`, `Lyrics`, `OfflineTrack`, `AudioSettings`, `UserPreferences`, `ListeningStatistics`).
  - `network/HttpClientFactory.kt`: Ktor OkHttp client with timeouts, exponential retries, and HTTP 429 rate-limit handling.
  - `providers/`: Capability-gated `MusicProvider` contract + `AudiusProvider`, `ItunesCatalogProvider`, `YouTubeAuthorizedProvider`, and `SpotifyAuthorizedProvider`.
  - `lyrics/`: `LrclibProvider` + `LrcParser` (standard & enhanced word-level timestamps).
- **`:app`** (`com.wavechord.app`)
  - `authentication/`: `KeystoreCredentialStore` (Android Keystore AES-256 GCM), `GoogleAccountAuthManager` (Credential Manager), `SpotifyOAuthPkceManager` (Chrome Custom Tabs PKCE), and `AuthRepository` (clear separation between WaveChord profile login and music service authorization).
  - `database/`: `WaveChordDatabase` (Room) + `Daos.kt` + `PreferencesStore` (Jetpack DataStore).
  - `audio/`: `WaveChordDspAudioProcessor` (real-time PCM16/Float32 7-band RBJ EQ, Dynamic 2D Tone, Bass boost, L/R Balance, Mid/Side Spatial widening, BS.1770 Loudness gain & soft-limiter), `AudioEffectsController` (`AudioDeviceInfo` USB DAC / Bluetooth / encodings & `Spatializer` inspection, Android 14+ bit-perfect mixer attributes), + `AutomixAnalyzer` (configurable thread pool).
  - `playback/`: `WaveChordMediaService` (Media3 `MediaSessionService` + `ExoPlayer` + live 16-bit PCM / 32-bit float sink rebuild + dual-deck equal-power crossfade + audio focus + `setHandleAudioBecomingNoisy(true)` + skip silence) & `PlaybackController`.
  - `providers/LocalMediaProvider.kt`: `MediaStore` + Storage Access Framework (`OpenDocumentTree`) + `MediaMetadataRetriever`.
  - `downloads/OfflineDownloadWorker.kt`: WorkManager offline downloads restricted strictly to explicitly downloadable tracks (never YouTube or preview-only streams).
  - `synchronization/AccountSyncManager.kt`: Syncs authorized Spotify playlists & liked songs.
  - `presentation/`: Material 3 Compose UI (`WaveChordTheme` with AMOLED/Dark/Light/System + Coil/Palette dynamic accents, `OnboardingScreen`, `HomeScreen`, `SearchScreen`, `LibraryScreen`, `NowPlayingScreen`, `LyricsScreen`, `SettingsScreen`, `ListeningStatsScreen`).

## 2. Build & APK Generation

Open `/android` in **Android Studio Ladybug+** (or run Gradle with **JDK 17+** and **Android SDK 35**):

```bash
cd android
./gradlew :app:assembleDebug
# Release APK (with keystore configured):
./gradlew :app:assembleRelease
# Unit tests:
./gradlew :app:testDebugUnitTest
```

### Optional Build-Time Provider Configuration (`android/local.properties`)
Ordinary listeners **never** enter developer API keys. App distributors may optionally inject build-time credentials in `android/local.properties` or CI environment variables:

```properties
WAVECHORD_GOOGLE_WEB_CLIENT_ID=your_oauth_web_client_id
WAVECHORD_SPOTIFY_CLIENT_ID=your_spotify_pkce_client_id
WAVECHORD_YOUTUBE_API_KEY=your_youtube_data_api_v3_key
WAVECHORD_JAMENDO_CLIENT_ID=your_jamendo_client_id
```

Without those optional keys, WaveChord launches immediately in **Guest Mode** with full-length Audius streams, multilingual iTunes previews, LRCLIB synced lyrics, and local device audio playback.

## 3. Feature Parity & Policy Limitations

- **Implemented in Source**: Guest mode, Google Credential Manager sign-in, multi-account switching, Spotify OAuth PKCE playlist/likes sync, Audius full-length streaming + creator-permitted offline downloads, iTunes regional charts (Telugu, Hindi, Tamil, Malayalam, Kannada, English, Punjabi, Korean), local MediaStore + SAF audio playback, Media3 foreground/background service & notifications, Room persistence, DataStore preferences, 7-band RBJ EQ + Dynamic 2D Tone + L/R Balance + Mid/Side Spatial DSP + Loudness normalization + dual-deck crossfade + live 16-bit PCM / 32-bit float sink switching + skip silence + sleep timer, synced/word-synced LRCLIB & local `.lrc` lyrics, and real listening statistics.
- **Policy Boundaries vs. BitChord**: Unlike BitChord's `NewPipeExtractor` / `InnerTubeX` / WebView cookie extraction, WaveChord deliberately **does not** extract YouTube audio streams, bypass ads, download YouTube streams, or scrape Google cookies. Google Sign-In identifies the WaveChord profile only and does not unlock private YouTube Music libraries.
- **Verification Limitation in This Workspace**: This cloud preview container runs Node.js without JDK, Android SDK, or Gradle installed, so `:app:assembleDebug` and Android device/emulator execution could not be run here. Open `/android/` in Android Studio to compile and install the APK.

## 4. Licensing & Attribution

Inspired by [BitChord](https://github.com/kushagrasinghx/BitChord) (GPL-3.0). All WaveChord source files use original WaveChord branding and packages (`com.wavechord.*`).
