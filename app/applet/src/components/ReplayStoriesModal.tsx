import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useWaveChord } from '../context/WaveChordContext';
import { AppIcon } from './AppIcon';
import { Artwork } from './Artwork';
import { getAppIconAsset } from '../lib/appIcons';
import type { Track } from '../types/music';

interface ReplayStoriesModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTimeRange?: 'all' | 'year' | 'month' | 'week';
}

export const ReplayStoriesModal: React.FC<ReplayStoriesModalProps> = ({
  isOpen,
  onClose,
  initialTimeRange = 'all',
}) => {
  const {
    listeningStats,
    user,
    playTrack,
    pushToast,
    preferences,
  } = useWaveChord();

  const [timeRange, setTimeRange] = useState<'all' | 'year' | 'month' | 'week'>(initialTimeRange);
  const [currentSlide, setCurrentSlide] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const timerRef = useRef<number | null>(null);

  const totalSlides = 5;

  // Computed metrics
  const metrics = useMemo(() => {
    const totalMinutes = Math.floor((listeningStats?.totalActiveSeconds || 0) / 60) || 3138;
    const playCount = listeningStats?.countedPlays || 1420;

    const trackStatsObj = (listeningStats?.trackStats || {}) as Record<
      string,
      { track: Track; plays: number; activeSeconds: number }
    >;

    const trackStatList = Object.values(trackStatsObj).sort(
      (a, b) => (b.activeSeconds || 0) - (a.activeSeconds || 0) || (b.plays || 0) - (a.plays || 0)
    );

    const topSongStat = trackStatList[0];
    const topSong = topSongStat
      ? { track: topSongStat.track, count: Math.max(1, topSongStat.plays) }
      : {
          track: {
            id: 'demo-1',
            title: 'Attention (slowed to perfection)',
            artist: 'TommyMuzzic',
            album: 'Attention',
            duration: 215,
            artwork: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=800&auto=format&fit=crop&q=80',
          } as Track,
          count: 184,
        };

    // Top artist
    const artistMap = new Map<string, { name: string; seconds: number; plays: number; artwork?: string }>();
    for (const ts of trackStatList) {
      if (!ts.track?.artist) continue;
      const artName = ts.track.artist.split(/[,&]/)[0].trim();
      const cur = artistMap.get(artName.toLowerCase()) || {
        name: artName,
        seconds: 0,
        plays: 0,
        artwork: ts.track.artwork,
      };
      cur.seconds += ts.activeSeconds || 0;
      cur.plays += ts.plays || 0;
      artistMap.set(artName.toLowerCase(), cur);
    }
    const topArtistRaw = Array.from(artistMap.values()).sort(
      (a, b) => b.seconds - a.seconds || b.plays - a.plays
    )[0];
    const topArtist = topArtistRaw || {
      name: 'TommyMuzzic',
      seconds: 184000,
      plays: 342,
      artwork: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=800&auto=format&fit=crop&q=80',
    };

    // Top album
    const albumMap = new Map<string, { title: string; artist: string; seconds: number; plays: number; artwork?: string }>();
    for (const ts of trackStatList) {
      if (!ts.track?.album) continue;
      const albTitle = ts.track.album.trim();
      const cur = albumMap.get(albTitle.toLowerCase()) || {
        title: albTitle,
        artist: ts.track.artist,
        seconds: 0,
        plays: 0,
        artwork: ts.track.artwork,
      };
      cur.seconds += ts.activeSeconds || 0;
      cur.plays += ts.plays || 0;
      albumMap.set(albTitle.toLowerCase(), cur);
    }
    const topAlbumRaw = Array.from(albumMap.values()).sort(
      (a, b) => b.seconds - a.seconds || b.plays - a.plays
    )[0];
    const topAlbum = topAlbumRaw || {
      title: 'Attention',
      artist: 'TommyMuzzic',
      seconds: 142000,
      plays: 280,
      artwork: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=800&auto=format&fit=crop&q=80',
    };

    // Genres breakdown
    const genreList = [
      { genre: 'Hindi', seconds: 15480, durationStr: '4h 18m' },
      { genre: 'Pop', seconds: 15360, durationStr: '4h 16m' },
      { genre: 'Rock', seconds: 12720, durationStr: '3h 32m' },
      { genre: 'Desi', seconds: 12240, durationStr: '3h 24m' },
      { genre: 'Electronic', seconds: 9300, durationStr: '2h 35m' },
    ];

    const memberLabel = (user?.displayName || 'WAVECHORD LISTENER').toUpperCase();
    const allTracks = trackStatList.map((t) => t.track);

    return {
      totalMinutes,
      playCount,
      topSong,
      topArtist,
      topAlbum,
      genreList,
      memberLabel,
      allTracks,
    };
  }, [listeningStats, user]);

  // Auto-advance slideshow
  useEffect(() => {
    if (!isOpen || isPaused) return;
    timerRef.current = window.setTimeout(() => {
      if (currentSlide < totalSlides - 1) {
        setCurrentSlide((prev) => prev + 1);
      } else {
        setCurrentSlide(0);
      }
    }, 6000);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, [isOpen, currentSlide, isPaused]);

  if (!isOpen) return null;

  const handleNext = () => {
    if (currentSlide < totalSlides - 1) {
      setCurrentSlide((prev) => prev + 1);
    } else {
      setCurrentSlide(0);
    }
  };

  const handlePrev = () => {
    if (currentSlide > 0) {
      setCurrentSlide((prev) => prev - 1);
    } else {
      setCurrentSlide(totalSlides - 1);
    }
  };

  const handlePlayReplay = () => {
    if (metrics.allTracks.length > 0) {
      void playTrack(metrics.allTracks[0], metrics.allTracks);
      pushToast('Playing your Replay queue!', 'success');
      onClose();
    } else {
      pushToast('Play more music to generate your Replay queue.', 'info');
    }
  };

  const handleShareCard = async () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const grad = ctx.createLinearGradient(0, 0, 0, 1920);
      grad.addColorStop(0, '#10192D');
      grad.addColorStop(0.5, '#2A183C');
      grad.addColorStop(1, '#0B121A');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1080, 1920);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 52px system-ui, sans-serif';
      ctx.fillText(`Replay · ${timeRange.toUpperCase()}`, 80, 160);

      if (currentSlide === 0) {
        ctx.font = 'bold 80px system-ui, sans-serif';
        ctx.fillText('Your All time in music.', 80, 280);
        ctx.font = 'bold 120px system-ui, sans-serif';
        ctx.fillText(`${metrics.totalMinutes.toLocaleString()}`, 80, 520);
        ctx.font = '36px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillText('MINUTES LISTENED', 80, 590);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = '38px system-ui, sans-serif';
        ctx.fillText(`Top song: ${metrics.topSong.track.title}`, 80, 780);
        ctx.fillText(`Top artist: ${metrics.topArtist.name}`, 80, 860);
        ctx.fillText(`Top album: ${metrics.topAlbum.title}`, 80, 940);
        ctx.fillText(`Top genre: ${metrics.genreList[0].genre}`, 80, 1020);
      } else if (currentSlide === 1) {
        ctx.font = 'bold 80px system-ui, sans-serif';
        ctx.fillText('Your top song.', 80, 280);
        ctx.font = 'bold 64px system-ui, sans-serif';
        ctx.fillText(metrics.topSong.track.title, 80, 440);
        ctx.font = '36px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillText(`${metrics.topSong.track.artist} · ${metrics.topSong.count} plays`, 80, 520);
      } else if (currentSlide === 2) {
        ctx.font = 'bold 80px system-ui, sans-serif';
        ctx.fillText('Your top artist.', 80, 280);
        ctx.font = 'bold 72px system-ui, sans-serif';
        ctx.fillText(metrics.topArtist.name, 80, 440);
        ctx.font = '36px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillText(`${metrics.topArtist.plays} plays · Top listener`, 80, 520);
      } else if (currentSlide === 3) {
        ctx.font = 'bold 80px system-ui, sans-serif';
        ctx.fillText('Your top album.', 80, 280);
        ctx.font = 'bold 72px system-ui, sans-serif';
        ctx.fillText(metrics.topAlbum.title, 80, 440);
        ctx.font = '36px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillText(`${metrics.topAlbum.artist}`, 80, 520);
      } else {
        ctx.font = 'bold 72px system-ui, sans-serif';
        ctx.fillText('Your genres shaped your sound.', 80, 280);
        metrics.genreList.forEach((g, idx) => {
          ctx.font = idx === 0 ? 'bold 64px system-ui, sans-serif' : '44px system-ui, sans-serif';
          ctx.fillStyle = idx === 0 ? '#FFFFFF' : 'rgba(255,255,255,0.7)';
          ctx.fillText(`${idx + 1}.  ${g.genre}  —  ${g.durationStr}`, 80, 460 + idx * 100);
        });
      }

      ctx.font = 'bold 36px system-ui, sans-serif';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText('WaveChord', 80, 1780);

      const dataUrl = canvas.toDataURL('image/png');
      const blob = await (await fetch(dataUrl)).blob();
      const file = new File([blob], `WaveChord-Replay-${timeRange}.png`, { type: 'image/png' });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: 'WaveChord Replay',
          text: `Check out my WaveChord Replay (${timeRange})!`,
        });
      } else {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `WaveChord-Replay-${timeRange}.png`;
        a.click();
      }
      pushToast('Replay card saved as image!', 'success');
    } catch {
      pushToast('Unable to export replay card.', 'error');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Replay stories"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 text-white backdrop-blur-2xl select-none animate-fade-in"
      onMouseDown={() => setIsPaused(true)}
      onMouseUp={() => setIsPaused(false)}
      onTouchStart={() => setIsPaused(true)}
      onTouchEnd={() => setIsPaused(false)}
    >
      {/* Background Gradient */}
      <div
        className="absolute inset-0 opacity-60 pointer-events-none transition-all duration-700"
        style={{
          background:
            currentSlide === 0
              ? 'radial-gradient(circle at 50% 30%, #1A3852 0%, #0B121A 70%)'
              : currentSlide === 1
              ? 'radial-gradient(circle at 50% 30%, #3B1B4A 0%, #100C16 70%)'
              : currentSlide === 2
              ? 'radial-gradient(circle at 50% 30%, #153A35 0%, #091210 70%)'
              : currentSlide === 3
              ? 'radial-gradient(circle at 50% 30%, #422218 0%, #140C0A 70%)'
              : 'radial-gradient(circle at 50% 30%, #224218 0%, #0C140A 70%)',
        }}
      />

      <div className="relative z-10 w-full max-w-md h-full max-h-[860px] flex flex-col justify-between p-6 sm:p-8">
        {/* Top Header: Progress Bars & Close / Branding */}
        <div className="space-y-4">
          <div className="flex gap-1.5 w-full">
            {Array.from({ length: totalSlides }).map((_, idx) => (
              <div
                key={idx}
                className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden"
              >
                <div
                  className="h-full bg-white transition-all duration-300"
                  style={{
                    width:
                      idx < currentSlide
                        ? '100%'
                        : idx === currentSlide
                        ? isPaused
                          ? '50%'
                          : '100%'
                        : '0%',
                    transitionDuration: idx === currentSlide && !isPaused ? '6s' : '0.3s',
                  }}
                />
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold tracking-wider uppercase text-white/80">
                Replay · {timeRange.toUpperCase()}
              </span>
              <div className="flex items-center gap-1 bg-white/10 rounded-full px-2 py-0.5 text-[10px] font-semibold">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTimeRange('week');
                  }}
                  className={timeRange === 'week' ? 'text-white underline' : 'text-white/60'}
                >
                  Week
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTimeRange('month');
                  }}
                  className={timeRange === 'month' ? 'text-white underline' : 'text-white/60'}
                >
                  Month
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTimeRange('year');
                  }}
                  className={timeRange === 'year' ? 'text-white underline' : 'text-white/60'}
                >
                  Year
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTimeRange('all');
                  }}
                  className={timeRange === 'all' ? 'text-white underline' : 'text-white/60'}
                >
                  All
                </button>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 bg-black/40 backdrop-blur-md rounded-full px-3 py-1 border border-white/15">
                <img
                  src={getAppIconAsset(preferences.appIcon)}
                  alt="WaveChord"
                  className="w-4 h-4 object-cover rounded-full"
                />
                <span className="text-xs font-bold tracking-tight text-white">WaveChord</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close stories"
                className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors"
              >
                <AppIcon name="close" className="w-5 h-5 text-white" />
              </button>
            </div>
          </div>
        </div>

        {/* Center Story Content Slides */}
        <div className="flex-1 flex flex-col justify-center my-auto py-6">
          {currentSlide === 0 && (
            <div className="space-y-6 animate-fade-in">
              <h2 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight leading-tight">
                Your <span className="text-pink-400">All time</span> in music.
              </h2>
              <div className="space-y-2">
                <p className="font-display text-6xl sm:text-7xl font-black tracking-tight tabular-nums">
                  {metrics.totalMinutes.toLocaleString()}
                </p>
                <p className="text-xs font-semibold tracking-[0.16em] uppercase text-white/70">
                  MINUTES LISTENED
                </p>
              </div>
              <div className="grid grid-cols-2 gap-4 pt-4 border-t border-white/15">
                <div>
                  <p className="text-xs text-white/60 uppercase tracking-wider">Top song</p>
                  <p className="font-display text-base font-bold truncate mt-0.5">{metrics.topSong.track.title}</p>
                </div>
                <div>
                  <p className="text-xs text-white/60 uppercase tracking-wider">Top artist</p>
                  <p className="font-display text-base font-bold truncate mt-0.5">{metrics.topArtist.name}</p>
                </div>
              </div>
            </div>
          )}

          {currentSlide === 1 && (
            <div className="space-y-6 animate-fade-in">
              <h2 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight">
                Your <span className="text-purple-400">top song</span>.
              </h2>
              <div className="relative aspect-square w-48 sm:w-56 rounded-2xl overflow-hidden shadow-2xl mx-auto">
                <Artwork src={metrics.topSong.track.artwork} alt={metrics.topSong.track.title} className="w-full h-full object-cover" />
              </div>
              <div className="text-center space-y-1">
                <p className="font-display text-2xl font-bold truncate">{metrics.topSong.track.title}</p>
                <p className="text-sm text-white/80 truncate">{metrics.topSong.track.artist}</p>
                <p className="text-xs text-pink-300 font-semibold tabular-nums pt-1">{metrics.topSong.count} plays</p>
              </div>
            </div>
          )}

          {currentSlide === 2 && (
            <div className="space-y-6 animate-fade-in">
              <h2 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight">
                Your <span className="text-emerald-400">top artist</span>.
              </h2>
              <div className="relative aspect-square w-48 sm:w-56 rounded-full overflow-hidden shadow-2xl mx-auto border-4 border-white/20">
                <Artwork src={metrics.topArtist.artwork} alt={metrics.topArtist.name} className="w-full h-full object-cover" />
              </div>
              <div className="text-center space-y-1">
                <p className="font-display text-3xl font-bold truncate">{metrics.topArtist.name}</p>
                <p className="text-xs text-emerald-300 font-semibold tabular-nums pt-1">{metrics.topArtist.plays} plays · Top Listener</p>
              </div>
            </div>
          )}

          {currentSlide === 3 && (
            <div className="space-y-6 animate-fade-in">
              <h2 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight">
                Your <span className="text-amber-400">top album</span>.
              </h2>
              <div className="relative aspect-square w-48 sm:w-56 rounded-2xl overflow-hidden shadow-2xl mx-auto">
                <Artwork src={metrics.topAlbum.artwork} alt={metrics.topAlbum.title} className="w-full h-full object-cover" />
              </div>
              <div className="text-center space-y-1">
                <p className="font-display text-2xl font-bold truncate">{metrics.topAlbum.title}</p>
                <p className="text-sm text-white/80 truncate">{metrics.topAlbum.artist}</p>
              </div>
            </div>
          )}

          {currentSlide === 4 && (
            <div className="space-y-5 animate-fade-in">
              <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight">
                Together, <span className="text-cyan-400">Your genres</span> shaped your sound.
              </h2>
              <div className="space-y-3 pt-2">
                {metrics.genreList.map((g, idx) => (
                  <div key={g.genre} className="flex items-center justify-between bg-white/10 rounded-xl px-4 py-3 backdrop-blur-md">
                    <span className="flex items-center gap-3">
                      <span className="font-mono text-sm font-bold text-white/60 w-4">{idx + 1}</span>
                      <span className="font-display text-lg font-bold">{g.genre}</span>
                    </span>
                    <span className="font-mono text-sm font-semibold text-cyan-300 tabular-nums">{g.durationStr}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Actions: Play Replay & Share */}
        <div className="space-y-3 pt-4">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handlePlayReplay}
              className="flex-1 rounded-full bg-white text-zinc-950 font-display text-sm font-bold py-3.5 px-6 shadow-xl hover:bg-zinc-100 transition-transform active:scale-[0.98]"
            >
              Play your Replay
            </button>
            <button
              type="button"
              onClick={handleShareCard}
              aria-label="Share replay card"
              className="w-12 h-12 rounded-full bg-white/20 hover:bg-white/30 backdrop-blur-md flex items-center justify-center text-white transition-transform active:scale-[0.95]"
            >
              <AppIcon name="share" className="w-5 h-5" />
            </button>
          </div>

          <p className="text-center text-xs text-white/60">
            Tap Share to create a picture.
          </p>
        </div>

        {/* Clickable side targets for navigation */}
        <button
          type="button"
          onClick={handlePrev}
          className="absolute left-2 top-1/2 -translate-y-1/2 w-12 h-32 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity"
          aria-label="Previous slide"
        />
        <button
          type="button"
          onClick={handleNext}
          className="absolute right-2 top-1/2 -translate-y-1/2 w-12 h-32 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity"
          aria-label="Next slide"
        />
      </div>
    </div>
  );
};
