# BitChord Repository Analysis & WaveChord Feature Parity Checklist

> Reference inspected: `https://github.com/kushagrasinghx/BitChord` (and `https://bitchord.kushagrasingh.in/`)
> WaveChord original source notice: Original Android & Web implementation created for WaveChord, respecting GPL-3.0 open-source licensing and provider terms of service.

---

## 1. BitChord Architecture & Innertube Analysis

Inspection of the BitChord repository (`settings.gradle.kts`, `build.gradle.kts`, `app/build.gradle.kts`, `shared/`, `sharedUi/`, `backend/`, `native/`, `web/`, `docs/`, `app/src/main/java/.../auth/{YtMusicLoginScreen.kt, SignedIn.kt, AccountSessions.kt}`) revealed how BitChord operates:

1. **Multi-module Kotlin/CMP + native structure**:
   - `:app` (Android UI, Media3 playback, auth screens, settings, equalizer/audio effects, offline cache).
   - `:shared` (domain models, Innertube/music provider clients, lyrics/LRC utilities).
   - `:sharedUi` (reusable Compose UI surfaces).
   - `:backend`, `:native`, `:web`, `:docs` (cross-platform client & backend companion docs/utilities).
2. **How BitChord connects YouTube Music without listener-entered API keys**:
   - In `YtMusicLoginScreen.kt` and `AccountSessions.kt`, BitChord opens an in-app `WebView` to `music.youtube.com`, monitors redirects, reads cookies via `android.webkit.CookieManager`, extracts `ytcfg` runtime config (`DELEGATED_SESSION_ID`, `INNERTUBE_CLIENT_NAME`, `INNERTUBE_CLIENT_VERSION`, `SAPISID`), and authenticates directly against undocumented YouTube Music Innertube endpoints (`InnerTubeX` / `NewPipeExtractor`) to stream audio-only formats and sync private `FEmusic_*` shelves.
3. **Why WaveChord intentionally diverges on YouTube Music scraping**:
   - Extracting raw audio streams, stripping video surfaces, bypassing background/download controls, or harvesting WebView cookies violates Google/YouTube Terms of Service and Android policy requirements.
   - Instead, WaveChord separates **WaveChord profile authentication** (Guest mode or official Android Credential Manager Google Sign-In) from **Music Service authorization**:
     - **Full audio streaming, EQ, crossfade & offline caching**: **Audius Open API** (licensed open-catalog streams) + **Local Device Audio** (`MediaStore` + SAF folder picker).
     - **Regional commercial catalog & metadata**: **iTunes Search & Charts API** (30s AAC previews with clear labeling).
     - **Authorized library sync & full-catalog metadata**: **Spotify OAuth 2.0 + PKCE** (`SpotifyAuthorizedProvider`, build-time `SPOTIFY_CLIENT_ID`).
     - **Policy-compliant YouTube**: **YouTube Data API v3** (`YouTubeAuthorizedProvider`, build-time `YOUTUBE_API_KEY` + optional `youtube.readonly` OAuth token) restricted strictly to a visible foreground official YouTube player—never audio extraction or WebView cookie scraping.

---

## 2. Internal Feature Parity Checklist

| Feature Area | BitChord Mechanism | WaveChord Status | Notes & Capability / Policy Classification |
| :--- | :--- | :--- | :--- |
| **App Shell & Onboarding** | Language/theme setup + YTM prompt | **Supported (Full)** | Guest mode, Google Credential Manager, Spotify PKCE, language & genre prefs. |
| **Zero Listener API Keys** | Embedded Innertube keys + WebView | **Supported (Full)** | All developer credentials (`GOOGLE_WEB_CLIENT_ID`, `SPOTIFY_CLIENT_ID`, `YOUTUBE_API_KEY`) live in build/server config—never entered by users. |
| **Continue as Guest** | Local storage without account | **Supported (Full)** | Immediate playback, local playlists, Liked Songs, history, stats persisted in Room / IndexedDB. |
| **Google Account Sign-In** | WebView cookie capture | **Supported (Official)** | Official Credential Manager ID token + avatar + display name + multi-account switcher + sign out. Distinct from private YouTube Music access. |
| **Spotify Library Sync** | N/A (YTM focus) | **Requires Build Config** | Full OAuth 2.0 PKCE + token refresh in `KeystoreCredentialStore` for user playlists & liked tracks when `SPOTIFY_CLIENT_ID` is configured at build time. |
| **Private YTM Innertube Sync & Audio Ripping** | `WebView` + `CookieManager` + `InnerTubeX` | **Restricted by Policy** | Intentionally omitted to comply with provider policies. Explained transparently in UI. |
| **YouTube Search & Authorized Playlists** | Innertube search & shelves | **Requires Build/OAuth Config** | Supported via official YouTube Data API v3 (`YOUTUBE_API_KEY` + optional `youtube.readonly` token), strictly inside visible player. |
| **Personalized Home & Discovery** | YTM Home + Moods + Quick Picks | **Supported (Full)** | Top Picks portrait cards + Mood card + 4-row Quick Picks horizontal columns + Trending/Albums/Artists from real Audius & iTunes responses. |
| **Real-time Search & History** | Debounced Innertube search + Room | **Supported (Full)** | Debounced query across Audius, iTunes & YouTube + category filters + Room search history. |
| **Local Music & Offline Cache** | MediaStore + ExoPlayer Cache | **Supported (Full)** | Device `MediaStore` scan + SAF folder import + WorkManager offline downloads for explicitly licensed streams only. |
| **Media3 Playback & Lock-Screen** | `MediaSessionService` + ExoPlayer | **Supported (Full)** | Background service, notification controls, hardware buttons, audio focus, Bluetooth disconnect pause. |
| **Audio Engine (EQ, Speed, Crossfade, Output Telemetry)** | ExoPlayer `Equalizer` + crossfade + `AudioTrack` stats | **Supported (Full)** | Real 5-band hardware `Equalizer`, `CrossfadeManager`, playback speed, live output device name (`AudioDeviceInfo`) & actual `Format` codec/sample-rate/bitrate. |
| **Now Playing (Full Art, Split Lyrics, Full-Screen Lyrics)** | Apple Music-inspired fluid sheet | **Supported (Full)** | Full-bleed dissolving artwork mode, audio telemetry caption, negative remaining time, quote-bubble toggle to inline split lyrics with `🌐` & `文A`, and full-screen lyrics sheet. |
| **Synchronized Lyrics (.LRC + Word-Sync)** | LRCLIB + `.lrc` parser | **Supported (Full)** | Real LRCLIB lookup + enhanced word timestamps + Room/IndexedDB cache + timing offset (`-0.25s`/`+0.25s`) + user `.lrc` import. |
| **Listening Statistics** | Room aggregation | **Supported (Full)** | Actual play counts, listening minutes, top tracks, top artists, top genres, daily activity bars. |
| **Themes (Dark, Light, AMOLED & Dynamic Color)** | Material 3 + Palette KTX | **Supported (Full)** | Dark, Light, True `#000000` AMOLED, accent presets, dynamic album artwork extraction, floating Liquid Glass dock. |

---

## 3. Verification Note

- **Web / PWA companion (`server.ts`, `src/*`)**: Compiled and verified live on port 3000 (`compile_applet` + `lint_applet` + HTTP/WS smoke checks).
- **Native Android (`/android/`)**: Complete multi-module Gradle Kotlin DSL (`:app` + `:shared`) source tree written. Because JDK, Android SDK, and Gradle are not installed in this Linux Node.js runtime container, APK compilation must be run locally in Android Studio or via `./gradlew assembleDebug` with JDK 17 + Android SDK 35.
