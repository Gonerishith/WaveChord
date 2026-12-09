# WaveChord

WaveChord is a modern, modular, progressive web music listening application inspired by BitChord, Apple Music, and Spotify. It combines multi-provider real music discovery, an HTML5 + Web Audio API dual-deck playback engine, synchronized lyrics, IndexedDB offline & local audio storage, optional Firebase cloud synchronization, and server-side Gemini AI discovery.

## Features

- **Multi-Provider Streaming Architecture**:
  - **Audius Open Streaming** (active out-of-the-box): Full-length independent music streams and explicitly licensed offline downloads.
  - **iTunes Global Catalog** (active out-of-the-box): Multi-language catalog spanning Telugu, Hindi, Tamil, Malayalam, Kannada, English, Punjabi, and Korean with 30-second AAC previews and explicit-content metadata.
  - **Jamendo API v3** (optional): Creative Commons full-length streams and licensed downloads when `JAMENDO_CLIENT_ID` is configured.
  - **YouTube Data API v3 + Official IFrame Player API** (optional): Music video discovery played inside a policy-compliant, always-visible official YouTube video player when `YOUTUBE_API_KEY` is configured.
  - **Local Device Library (IndexedDB)**: Import local MP3, FLAC, WAV, OGG, M4A, and AAC files plus custom `.lrc` lyrics files for 100% offline listening.
- **Advanced Audio Engine**:
  - Dual-deck crossfade (0–12s), 5-band parametric Web Audio Equalizer + presets, 95 Hz Bass Boost, real-time FFT spectrum visualizer, playback speed (`0.75x–2.0x`), sleep timer, Media Session lock-screen controls, and keyboard shortcuts.
- **Immersive Now Playing & Synced Lyrics**:
  - Dynamic album-artwork color extraction, full-screen listening mode, mobile swipe gestures, and genuine synchronized lyrics via LRCLIB + local `.lrc` import (including word-level highlighting when enhanced timestamps exist).
- **WaveChord AI (Gemini)**:
  - Natural-language curation translated on the server via `@google/genai` (`gemini-4-hydrogen`) into catalog search intents and resolved strictly against real playable tracks.
- **Library, Auth & PWA**:
  - Guest Mode works immediately with IndexedDB persistence. Optional Google & Email sign-in syncs playlists, liked songs, albums, artists, history, and preferences privately to Cloud Firestore. Installable PWA with Workbox runtime caching.

## Quick Start

```bash
npm install
cp .env.example .env
npm run dev
```

The Express + Vite server launches on `http://localhost:3000`.

## Find a specific YouTube upload

Submit a song and version (for example an artist name plus “Telugu dub”), then select **Find YouTube videos**. This searches public video uploads separately from the audio catalog; selecting an upload opens it on YouTube rather than adding it to the audio queue. You can also paste an exact YouTube watch or Shorts link into Search.

In-app video results use the existing server-side `YOUTUBE_API_KEY` with YouTube Data API v3 enabled. No Google user sign-in is required. If there is no key or the service is unavailable, **Search on YouTube** and exact-link opening still work. Never put this key in a `VITE_` variable or commit it. Run the fallback tests with `node --test server/youtubeVideoSearch.test.ts` (Node 22.18+).

## Environment Configuration

Basic guest-mode playback (Audius, iTunes Catalog, Local Audio Files, LRCLIB synced lyrics, and IndexedDB storage) requires **zero** API keys.

| Variable | Required? | Scope | Purpose |
| :--- | :--- | :--- | :--- |
| `GEMINI_API_KEY` | Optional (required for WaveChord AI) | Server-side | Powers natural-language curation in `/api/ai/discover`. |
| `YOUTUBE_API_KEY` | Optional | Server-side | Enables YouTube Data API v3 music video search. |
| `JAMENDO_CLIENT_ID` | Optional | Server-side | Enables Jamendo CC-licensed full-length audio & offline downloads. |
| `APP_URL` | Optional | Server-side | Deployment origin URL. |
| `VITE_FIREBASE_*` | Optional | Client-side | Public Firebase web config (auto-provisioned via `firebase-applet-config.json` in AI Studio). |

> **Enabling Email/Password Sign-In**: Google Sign-In is enabled automatically via Firebase provisioning. To also allow Email/Password accounts, enable **Email/Password** under **Firebase Console > Authentication > Sign-in method**.

## Architecture

- `server.ts` & `server/`: Express server with `express-rate-limit`, TTL response caching, SSRF-protected offline download allowlist, multi-provider catalog adapters (`providers.ts`), LRCLIB lyrics parser (`lyrics.ts`), and server-side Gemini discovery (`ai.ts`).
- `src/lib/`: Modular client engines (`audioEngine.ts`, `db.ts`, `firebase.ts`, `colorExtract.ts`, `lrcParser.ts`) designed cleanly for future mobile/Android parity.
- `src/context/WaveChordContext.tsx`: Global persistent playback, queue, lyrics, library, offline storage, and auth state.
- `src/views/` & `src/components/`: Responsive OLED dark & crisp daylight UI with Tailwind CSS v4 and Framer Motion (`motion/react`).
- `firestore.rules` & `firebase-blueprint.json`: Hardened owner-isolated Firestore security rules validated with `@firebase/eslint-plugin-security-rules`.

## Production Build & Deployment

```bash
npm run build
NODE_ENV=production npm start
```
