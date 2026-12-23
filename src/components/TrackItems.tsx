import { MoreHorizontal, Play } from 'lucide-react';
import type { PlaybackOrigin, Track } from '../types/music';
import { useMusicStore } from '../store/useMusicStore';
import { Artwork } from './Artwork';
import { ExplicitBadge } from './ExplicitBadge';
import { EqualizerBars } from './EqualizerBars';
import { captureTileOrigin } from '../utils/tileTransition';

interface CompactTrackRowProps {
  track: Track;
  contextQueue: Track[];
  playlistId?: string;
  startRadio?: boolean;
  origin?: PlaybackOrigin;
  eagerArtwork?: boolean;
}

export function CompactTrackRow({
  track,
  contextQueue,
  playlistId,
  startRadio = true,
  origin,
  eagerArtwork = false,
}: CompactTrackRowProps) {
  const currentId = useMusicStore((s) => s.currentTrack?.videoId);
  const isPlaying = useMusicStore((s) => s.isPlaying);
  const playTrack = useMusicStore((s) => s.playTrack);
  const togglePlayPause = useMusicStore((s) => s.togglePlayPause);
  const openContextMenu = useMusicStore((s) => s.openContextMenu);
  const navigate = useMusicStore((s) => s.navigate);

  const active = currentId === track.videoId;

  const handlePlay = () => {
    if (active) togglePlayPause();
    else playTrack(track, contextQueue, origin ?? (startRadio ? 'search' : 'playlist'));
  };

  const handleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    openContextMenu({ x: e.clientX, y: e.clientY, track, playlistId });
  };

  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault();
        openContextMenu({ x: e.clientX, y: e.clientY, track, playlistId });
      }}
      className={`group flex min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--am-surface-hover)] ${
        active ? 'bg-[var(--am-surface)]' : ''
      }`}
    >
      <button
        type="button"
        onClick={handlePlay}
        aria-label={active && isPlaying ? `Pausar ${track.title}` : `Reproducir ${track.title}`}
        className="relative shrink-0"
      >
        <Artwork
          src={track.cover}
          alt={track.title}
          artist={track.artist}
          title={track.title}
          rounded="rounded-md"
          loading={eagerArtwork ? 'eager' : 'lazy'}
          className="h-12 w-12"
        >
          <div
            className={`absolute inset-0 flex items-center justify-center bg-black/45 text-white transition-opacity ${
              active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            {active && isPlaying ? (
              <EqualizerBars playing={true} color="white" />
            ) : active && !isPlaying ? (
              <Play className="h-4 w-4 fill-white" strokeWidth={1.8} />
            ) : (
              <Play className="h-4 w-4 fill-white" strokeWidth={1.8} />
            )}
          </div>
        </Artwork>
      </button>

      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={handlePlay}
          className="flex max-w-full items-center gap-1.5 text-left"
        >
          <span
            className={`truncate text-[14px] font-medium leading-tight ${
              active ? 'text-[var(--am-accent)]' : 'text-[var(--am-text)]'
            }`}
          >
            {track.title}
          </span>
          {track.isExplicit && <ExplicitBadge />}
        </button>
        <div className="mt-0.5 truncate text-[12.5px] leading-tight text-[var(--am-text-secondary)]">
          {track.artistId ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                navigate({ name: 'artist', id: track.artistId! });
              }}
              className="hover:underline"
            >
              {track.artist}
            </button>
          ) : (
            track.artist
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <span className="tabular-nums text-[12px] text-[var(--am-text-tertiary)] group-hover:opacity-70">
          {track.durationText}
        </span>
        <button
          type="button"
          onClick={handleMenu}
          aria-label={`Opciones para ${track.title}`}
          className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--am-text-secondary)] opacity-0 transition-opacity hover:bg-[var(--am-surface)] hover:text-[var(--am-text)] group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100"
        >
          <MoreHorizontal className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>
    </div>
  );
}

interface MediaCardProps {
  title: string;
  subtitle: string;
  cover: string;
  isExplicit?: boolean;
  onClick: () => void;
  onPlayClick?: (e: React.MouseEvent) => void;
  onMoreClick?: (e: React.MouseEvent) => void;
  circle?: boolean;
  widthClass?: string;
}

export function MediaCard({
  title,
  subtitle,
  cover,
  isExplicit = false,
  onClick,
  onPlayClick,
  onMoreClick,
  circle = false,
  widthClass = 'w-[176px] sm:w-[186px]',
}: MediaCardProps) {
  return (
    <div className={`group shrink-0 ${widthClass}`}>
      <button
        type="button"
        onClick={(e) => {
          captureTileOrigin(e.currentTarget);
          onClick();
        }}
        className="block w-full text-left focus-visible:outline-[var(--am-accent)]"
      >
        <Artwork
          src={cover}
          alt={title}
          rounded="rounded-[10px]"
          circle={circle}
          className="aspect-square w-full shadow-[0_6px_20px_rgba(0,0,0,0.18)] transition-transform duration-200 group-hover:scale-[1.015]"
        >
          {onMoreClick && (
            <span
              role="button"
              tabIndex={0}
              aria-label={`Más opciones de ${title}`}
              onClick={(e) => {
                e.stopPropagation();
                onMoreClick(e);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  onMoreClick(e as unknown as React.MouseEvent);
                }
              }}
              className="absolute bottom-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white opacity-0 backdrop-blur-md transition-[opacity,transform,background-color] duration-150 hover:scale-105 hover:bg-black/70 group-hover:opacity-100 max-md:opacity-100"
            >
              <MoreHorizontal className="h-4 w-4" strokeWidth={2.2} />
            </span>
          )}

          {onPlayClick && (
            <span
              role="button"
              tabIndex={0}
              aria-label={`Reproducir ${title}`}
              onClick={(e) => {
                e.stopPropagation();
                onPlayClick(e);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  onPlayClick(e as unknown as React.MouseEvent);
                }
              }}
              className={`absolute bottom-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white opacity-0 backdrop-blur-md transition-[opacity,transform,background-color] duration-150 hover:scale-105 hover:bg-[var(--am-accent)] group-hover:opacity-100 ${
                onMoreClick ? 'right-12' : 'right-2.5'
              }`}
            >
              <Play className="ml-0.5 h-4 w-4 fill-white" strokeWidth={1.8} />
            </span>
          )}
        </Artwork>

        <div className={`mt-2 min-w-0 ${circle ? 'text-center' : ''}`}>
          <div className={`flex items-center gap-1 ${circle ? 'justify-center' : ''}`}>
            <p className="truncate text-[13.5px] font-medium leading-snug text-[var(--am-text)] group-hover:underline">
              {title}
            </p>
            {isExplicit && <ExplicitBadge />}
          </div>
          <p className="truncate text-[12.5px] leading-snug text-[var(--am-text-secondary)]">
            {subtitle}
          </p>
        </div>
      </button>
    </div>
  );
}
