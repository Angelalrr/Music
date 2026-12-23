import { useEffect, useRef } from 'react';
import {
  Disc3,
  Heart,
  ListEnd,
  ListPlus,
  Play,
  PlusCircle,
  Radio,
  Trash2,
  User,
} from 'lucide-react';
import { useMusicStore } from '../store/useMusicStore';
import { resolveCollectionRoute } from '../utils/musicHelpers';
import { GlassCard } from './liquid-glass';
import { Portal } from './Portal';

export function ContextMenu() {
  const menu = useMusicStore((s) => s.contextMenu);
  const close = useMusicStore((s) => s.closeContextMenu);
  const playTrack = useMusicStore((s) => s.playTrack);
  const playNextInQueue = useMusicStore((s) => s.playNextInQueue);
  const navigate = useMusicStore((s) => s.navigate);
  const toggleFavorite = useMusicStore((s) => s.toggleFavorite);
  const favorites = useMusicStore((s) => s.favorites);
  const toggleLibrarySong = useMusicStore((s) => s.toggleLibrarySong);
  const librarySongs = useMusicStore((s) => s.librarySongs);
  const openModal = useMusicStore((s) => s.openModal);
  const createStation = useMusicStore((s) => s.createStation);
  const removeTrackFromPlaylist = useMusicStore((s) => s.removeTrackFromPlaylist);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onScroll = () => close();
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [menu, close]);

  if (!menu) return null;

  const { track, playlistId } = menu;
  const isFav = favorites.some((t) => t.videoId === track.videoId);
  const inLib = librarySongs.some((t) => t.videoId === track.videoId);

  const menuWidth = 236;
  const menuHeight = 336;
  const left = Math.min(Math.max(12, menu.x), window.innerWidth - menuWidth - 12);
  const top = Math.min(Math.max(12, menu.y), window.innerHeight - menuHeight - 12);

  const itemClass =
    'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-[var(--am-text)] transition-colors hover:bg-[var(--am-surface-hover)]';

  return (
    <Portal>
      <div
        ref={ref}
        style={{ left, top, width: menuWidth, zIndex: 'var(--z-popovers)' }}
        className="fixed"
      >
      <GlassCard
        role="menu"
        blur={12}
        tint={0.78}
        optics={{ borderAlpha: 0.14, dark: { borderAlpha: 0.16, tint: 0.76 } }}
        className="w-full rounded-2xl border border-black/10 p-1.5 text-[var(--am-text)] dark:border-white/[0.14]"
      >
      <div className="mb-1 flex items-center gap-2 border-b border-[var(--am-border)] px-2 pb-2 pt-1">
        <div className="min-w-0">
          <p className="truncate text-[12.5px] font-semibold text-[var(--am-text)]">{track.title}</p>
          <p className="truncate text-[11px] text-[var(--am-text-secondary)]">{track.artist}</p>
        </div>
      </div>

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          playTrack(track, [track], 'home');
          close();
        }}
      >
        <Play className="h-4 w-4 shrink-0 text-[var(--am-accent)]" strokeWidth={2} />
        <span>Reproducir ahora</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          playNextInQueue(track);
          close();
        }}
      >
        <ListEnd className="h-4 w-4 shrink-0" strokeWidth={1.85} />
        <span>Reproducir siguiente</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          void createStation({ track });
          close();
        }}
      >
        <Radio className="h-4 w-4 shrink-0 text-[var(--am-accent)]" strokeWidth={1.85} />
        <span>Crear estación</span>
      </button>

      <div className="my-1 border-t border-[var(--am-border)]" />

      {track.albumId && (
        <button
          type="button"
          role="menuitem"
          className={itemClass}
          onClick={() => {
            navigate(
              resolveCollectionRoute(track.albumId!, 'album', {
                title: track.album,
                artist: track.artist,
              })
            );
            close();
          }}
        >
          <Disc3 className="h-4 w-4 shrink-0" strokeWidth={1.85} />
          <span>Ir al álbum</span>
        </button>
      )}

      {track.artistId && (
        <button
          type="button"
          role="menuitem"
          className={itemClass}
          onClick={() => {
            navigate({ name: 'artist', id: track.artistId! });
            close();
          }}
        >
          <User className="h-4 w-4 shrink-0" strokeWidth={1.85} />
          <span>Ir al artista</span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          toggleFavorite(track);
          close();
        }}
      >
        <Heart
          className={`h-4 w-4 shrink-0 ${isFav ? 'fill-[var(--am-accent)] text-[var(--am-accent)]' : ''}`}
          strokeWidth={1.85}
        />
        <span>{isFav ? 'Quitar de Favoritos' : 'Agregar a Favoritos'}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          toggleLibrarySong(track);
          close();
        }}
      >
        <PlusCircle className="h-4 w-4 shrink-0" strokeWidth={1.85} />
        <span>{inLib ? 'Quitar de biblioteca' : 'Guardar en biblioteca'}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={itemClass}
        onClick={() => {
          openModal({ type: 'add-to-playlist', track });
        }}
      >
        <ListPlus className="h-4 w-4 shrink-0" strokeWidth={1.85} />
        <span>Agregar a playlist</span>
      </button>

      {playlistId && (
        <>
          <div className="my-1 border-t border-[var(--am-border)]" />
          <button
            type="button"
            role="menuitem"
            className={`${itemClass} text-[var(--am-accent)]`}
            onClick={() => {
              removeTrackFromPlaylist(playlistId, track.videoId);
              close();
            }}
          >
            <Trash2 className="h-4 w-4 shrink-0" strokeWidth={1.85} />
            <span>Quitar de esta playlist</span>
          </button>
        </>
      )}
      </GlassCard>
      </div>
    </Portal>
  );
}
