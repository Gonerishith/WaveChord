import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Video } from 'lucide-react';
import { youtubeResultsUrl, youtubeVideoIdFromUrl, youtubeWatchUrl } from '../lib/youtubeVideoLinks';

type VideoResult = { videoId: string; title: string; channel: string; thumbnail: string };

export function YouTubeVideoSearch({ query, explicitFilter }: { query: string; explicitFilter: boolean }) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [videos, setVideos] = useState<VideoResult[]>([]);
  const [message, setMessage] = useState('');
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => () => activeRequest.current?.abort(), []);

  async function loadVideos() {
    if (activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setStatus('loading');
    setMessage('');
    try {
      const params = new URLSearchParams({ q: query, explicitFilter: String(explicitFilter) });
      const response = await fetch(`/api/search/youtube-videos?${params}`, { signal: controller.signal });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setMessage(data.error === 'not-configured'
          ? 'In-app video search isn’t configured. You can search on YouTube instead.'
          : data.error === 'quota'
            ? 'The video search limit was reached. You can search on YouTube instead.'
            : 'In-app video search is unavailable. You can search on YouTube instead.');
        setStatus('error');
        return;
      }
      if (!Array.isArray(data.videos)) throw new Error('Invalid video search response');
      setVideos(data.videos);
      setStatus('done');
    } catch {
      if (!controller.signal.aborted) {
        setMessage('In-app video search is unavailable. You can search on YouTube instead.');
        setStatus('error');
      }
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null;
    }
  }

  const exactId = youtubeVideoIdFromUrl(query);
  return (
    <section aria-label="YouTube videos" className="space-y-3 rounded-2xl border border-black/10 dark:border-white/10 p-3">
      <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-950 dark:text-white">
        <Video className="h-4 w-4 text-red-500" aria-hidden="true" />
        YouTube videos
      </h2>
      {exactId ? (
        <a className="inline-flex items-center gap-2 text-sm underline" href={youtubeWatchUrl(exactId)}
          target="_blank" rel="noopener noreferrer">
          Watch this exact upload on YouTube <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </a>
      ) : (
        <>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Search for dubs, remixes and other uploads outside the music catalog.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {status !== 'done' && (
              <button type="button" onClick={() => void loadVideos()} disabled={status === 'loading'}
                className="rounded-full bg-black/5 dark:bg-white/10 px-3 py-2 text-sm font-semibold disabled:opacity-50">
                {status === 'loading' ? 'Searching YouTube…' : 'Find YouTube videos'}
              </button>
            )}
            <a className="inline-flex items-center gap-1 text-sm underline" href={youtubeResultsUrl(query)}
              target="_blank" rel="noopener noreferrer">
              Search on YouTube <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
          <div role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
            {message || (status === 'done' && !videos.length ? 'No YouTube videos found for this search.' : '')}
          </div>
          {videos.length > 0 && (
            <ul className="grid gap-2 sm:grid-cols-2">
              {videos.map((video) => (
                <li key={video.videoId}>
                  <a href={youtubeWatchUrl(video.videoId)} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-3 rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/10">
                    {video.thumbnail && <img src={video.thumbnail} alt="" loading="lazy" className="aspect-video w-24 shrink-0 rounded object-contain" />}
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-zinc-950 dark:text-white">{video.title}</span>
                      <span className="block text-xs text-zinc-600 dark:text-zinc-400">{video.channel}</span>
                    </span>
                    <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
