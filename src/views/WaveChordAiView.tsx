import React, { useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { AppIcon } from '../components/AppIcon';
import { useWaveChord } from '../context/WaveChordContext';
import type { AiDiscoveryResponse } from '../types/music';
import { TrackRow } from '../components/TrackRow';

const EXAMPLE_PROMPTS = [
  'Play Telugu songs for a long drive',
  'Create a gym workout playlist',
  'Find relaxing music for studying',
  'Recommend songs similar to my favorites',
  'Create a romantic Hindi & Tamil playlist',
  'Find energetic English indie & synthwave music',
];

export const WaveChordAiView: React.FC = () => {
  const {
    preferences,
    history,
    likedTracks,
    playTrack,
    createPlaylist,
    setActiveSection,
    setSelectedPlaylistId,
  } = useWaveChord();

  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiDiscoveryResponse | null>(null);

  const runDiscovery = async (inputPrompt: string) => {
    const clean = inputPrompt.trim();
    if (!clean) return;
    setPrompt(clean);
    setLoading(true);
    setError(null);

    try {
      const recentArtists = Array.from(new Set(history.map((h) => h.track.artist))).slice(0, 8);
      const likedTitles = likedTracks.map((t) => `${t.title} by ${t.artist}`).slice(0, 8);

      const res = await fetch('/api/ai/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: clean,
          preferredLanguages: preferences.preferredLanguages,
          recentArtists,
          likedTitles,
          explicitFilter: preferences.explicitFilter,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'WaveChord AI request failed.');
      }
      setResult(data as AiDiscoveryResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach WaveChord AI.');
    } finally {
      setLoading(false);
    }
  };

  const handleSavePlaylist = async () => {
    if (!result || result.tracks.length === 0) return;
    const pl = await createPlaylist(result.playlistTitle, result.summary, result.tracks);
    setSelectedPlaylistId(pl.id);
    setActiveSection('playlists');
  };

  return (
    <div className="space-y-8 pb-12 max-w-4xl pt-[calc(env(safe-area-inset-top,0px)+16px)] sm:pt-0">
      <div className="pr-12 sm:pr-0">
        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
          Natural-Language Music Curation
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100 mt-1">
          WaveChord AI
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-2 max-w-2xl leading-relaxed">
          Describe a mood, language, workout, or listening vibe. Gemini translates your request into targeted search intents and resolves every track live against active streaming catalogs.
        </p>
      </div>

      {/* Prompt Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runDiscovery(prompt);
        }}
        className="flex flex-col sm:flex-row gap-3"
      >
        <div className="relative flex-1">
          <Sparkles className="w-4 h-4 text-amber-500 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            maxLength={400}
            placeholder="Ask for a mood, language, or playlist..."
            className="w-full rounded-2xl wc-card-surface backdrop-blur-xl pl-11 pr-4 py-3.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
          />
        </div>
        <button
          type="submit"
          disabled={loading || !prompt.trim()}
          style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
          className="inline-flex items-center justify-center gap-2 rounded-2xl px-6 py-3.5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Curating...
            </>
          ) : (
            <>
              Discover
              <AppIcon name="forward" className="w-4 h-4" />
            </>
          )}
        </button>
      </form>

      {/* Curated Starters */}
      <div className="space-y-2.5">
        <p className="text-xs font-medium text-zinc-500">Try a request</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {EXAMPLE_PROMPTS.map((example) => (
            <button
              key={example}
              type="button"
              disabled={loading}
              onClick={() => runDiscovery(example)}
              className="rounded-xl wc-card-surface px-4 py-3 text-left text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:border-amber-500/50 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
            >
              {example}
            </button>
          ))}
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-700 dark:text-rose-200">
          <AppIcon name="unavailable" className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-medium">WaveChord AI unavailable</p>
            <p className="text-xs opacity-90">{error}</p>
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="rounded-2xl wc-card-surface p-6 space-y-4">
          <div className="h-5 w-48 rounded bg-zinc-200 dark:bg-zinc-900 animate-pulse" />
          <div className="h-4 w-3/4 rounded bg-zinc-200 dark:bg-zinc-900 animate-pulse" />
          <div className="space-y-2.5 pt-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-14 rounded-xl bg-zinc-100 dark:bg-zinc-900/70 animate-pulse" />
            ))}
          </div>
        </div>
      )}

      {/* Resolved Live Results */}
      {result && !loading && (
        <div className="space-y-5">
          <div className="rounded-2xl wc-card-surface p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
                  {result.mood} · {result.tracks.length} playable tracks resolved
                </p>
                <h2 className="font-display text-2xl font-bold text-zinc-900 dark:text-zinc-100">
                  {result.playlistTitle}
                </h2>
                <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  {result.summary}
                </p>
              </div>

              {result.tracks.length > 0 && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => playTrack(result.tracks[0], result.tracks)}
                    style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
                    className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    <AppIcon name="play" className="w-3.5 h-3.5" />
                    Play Session
                  </button>
                  <button
                    type="button"
                    onClick={handleSavePlaylist}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-900/12 dark:border-white/12 px-3.5 py-2.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-900/[0.05] dark:hover:bg-white/[0.08] whitespace-nowrap shrink-0"
                  >
                    <AppIcon name="playlist" className="w-3.5 h-3.5" />
                    Save Playlist
                  </button>
                </div>
              )}
            </div>

            <div className="text-xs text-zinc-500 pt-2 border-t border-zinc-900/[0.06] dark:border-white/[0.07]">
              Resolved search queries: {result.intents.join(' · ')}
            </div>
          </div>

          {result.tracks.length === 0 ? (
            <p className="rounded-2xl wc-card-surface p-8 text-center text-sm text-zinc-500">
              No matching tracks were returned by the active catalogs for this request. Try broadening the prompt.
            </p>
          ) : (
            <div className="rounded-2xl wc-card-surface p-2 divide-y divide-zinc-900/[0.06] dark:divide-white/[0.06]">
              {result.tracks.map((track, idx) => (
                <TrackRow key={track.id} track={track} index={idx} contextQueue={result.tracks} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
