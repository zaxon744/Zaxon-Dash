import { Music, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import type { SpotifyNowPlaying, WidgetConfig } from '../../types/dashboard';

interface SpotifyWidgetProps {
  config: WidgetConfig;
  globalFontScale: number;
  connected: boolean;
  nowPlaying: SpotifyNowPlaying | null;
  embedUrl: string;
  onControl: (action: 'play' | 'pause' | 'next' | 'previous') => void;
  onOpenConnections: () => void;
}

export function SpotifyWidget({
  config,
  globalFontScale,
  connected,
  nowPlaying,
  embedUrl,
  onControl,
  onOpenConnections,
}: SpotifyWidgetProps) {
  const scale = config.fontScale * globalFontScale;
  const isVertical = config.orientation === 'vertical';

  // Priority 1: Live Spotify OAuth Now Playing
  if (connected) {
    const track = nowPlaying?.track;
    const progressMs = nowPlaying?.progressMs ?? 0;
    const durationMs = nowPlaying?.durationMs ?? 0;
    const ratio = durationMs > 0 ? Math.max(0, Math.min(1, progressMs / durationMs)) : 0;

    const formatMs = (ms: number) => {
      const totalSec = Math.max(0, Math.floor(ms / 1000));
      const m = Math.floor(totalSec / 60);
      const s = String(totalSec % 60).padStart(2, '0');
      return `${m}:${s}`;
    };

    return (
      <div
        className={`w-full h-full flex flex-col justify-center p-4 overflow-hidden gap-2.5`}
      >
        <div
          className={`flex ${isVertical ? 'flex-col items-center text-center gap-2.5' : 'flex-row items-center gap-4'} min-w-0`}
        >
          {track?.artUrl ? (
            <img
              src={track.artUrl}
              alt={track.album || track.name}
              referrerPolicy="no-referrer"
              className="rounded object-cover shrink-0 bg-white/10"
              style={{
                width: isVertical ? `${Math.round(72 * scale)}px` : `${Math.round(58 * scale)}px`,
                height: isVertical ? `${Math.round(72 * scale)}px` : `${Math.round(58 * scale)}px`,
              }}
            />
          ) : (
            <div
              className="rounded bg-white/10 flex items-center justify-center shrink-0 text-white/50"
              style={{
                width: `${Math.round(54 * scale)}px`,
                height: `${Math.round(54 * scale)}px`,
              }}
            >
              <Music size={22} strokeWidth={1.6} />
            </div>
          )}

          <div className="min-w-0 flex-1 w-full">
            <div
              className="font-display font-medium text-white truncate"
              style={{ fontSize: `${Math.max(13, Math.round(16 * scale))}px` }}
            >
              {track ? track.name : 'Nothing playing'}
            </div>
            <div
              className="text-white/60 truncate mt-0.5"
              style={{ fontSize: `${Math.max(11, Math.round(13 * scale))}px` }}
            >
              {track ? track.artist : 'Start playback on Spotify'}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              aria-label="Previous track"
              onClick={() => onControl('previous')}
              className="p-2 rounded-md text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <SkipBack size={16} />
            </button>
            <button
              type="button"
              aria-label={nowPlaying?.isPlaying ? 'Pause' : 'Play'}
              onClick={() => onControl(nowPlaying?.isPlaying ? 'pause' : 'play')}
              className="p-2 rounded-md text-white bg-white/14 hover:bg-white/24 transition-colors cursor-pointer"
            >
              {nowPlaying?.isPlaying ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <button
              type="button"
              aria-label="Next track"
              onClick={() => onControl('next')}
              className="p-2 rounded-md text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <SkipForward size={16} />
            </button>
          </div>
        </div>

        {track && durationMs > 0 && (
          <div className="flex items-center gap-2.5 w-full">
            <span className="font-mono-tabular text-[11px] text-white/50 whitespace-nowrap">
              {formatMs(progressMs)}
            </span>
            <div className="flex-1 h-1 rounded-full bg-white/14 overflow-hidden">
              <div
                className="h-full w-full bg-[#1db954] origin-left transition-transform duration-300"
                style={{ transform: `scaleX(${ratio.toFixed(4)})` }}
              />
            </div>
            <span className="font-mono-tabular text-[11px] text-white/50 whitespace-nowrap">
              {formatMs(durationMs)}
            </span>
          </div>
        )}
      </div>
    );
  }

  // Priority 2: Official Spotify Embed iframe for any pasted playlist/track URL
  if (embedUrl) {
    return (
      <div className="w-full h-full overflow-hidden rounded-lg">
        <iframe
          title="Spotify Player"
          src={embedUrl}
          width="100%"
          height="100%"
          frameBorder="0"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
          loading="lazy"
          className="w-full h-full rounded-lg bg-[#121212]"
        />
      </div>
    );
  }

  // Clean unconfigured state
  return (
    <div className="w-full h-full flex flex-col items-start justify-center gap-2 p-4 overflow-hidden">
      <div className="flex items-center gap-2 text-white/80">
        <Music size={16} strokeWidth={1.6} className="shrink-0" />
        <span
          className="font-display font-medium"
          style={{ fontSize: `${Math.max(12, Math.round(15 * scale))}px` }}
        >
          Spotify
        </span>
      </div>
      <p
        className="text-white/55 leading-snug"
        style={{ fontSize: `${Math.max(11, Math.round(12 * scale))}px` }}
      >
        Connect Spotify or paste a playlist link in Settings.
      </p>
      <button
        type="button"
        onClick={onOpenConnections}
        className="mt-0.5 px-3 py-1.5 text-xs font-medium text-white bg-white/12 hover:bg-white/20 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        Connect Spotify
      </button>
    </div>
  );
}
