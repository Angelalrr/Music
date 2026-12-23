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
import { LiquidPopover, POP_ITEM, POP_SEP } from './ui/LiquidPopover';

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

  if (!menu) return null;

  const { track, playlistId } = menu;
  const isFav = favorites.some((t) => t.videoId === track.videoId);
  const inLib = librarySongs.some((t) => t.videoId === track.videoId);

  return (
    <LiquidPopover
      open={Boolean(menu)}
      onClose={close}
      anchor={{ x: menu.x, y: menu.y }}
      placement="cursor"
      width={236}
      estHeight={336}
      mobileSheet
      role="menu"
      testId="context-menu"
    >
      <div className="am-pop-header">
        <div className="min-w-0">
          <p className="truncate text-[12.5px] font-semibold text-[var(--am-text)]">{track.title}</p>
          <p className="truncate text-[11px] text-[var(--am-text-secondary)]">{track.artist}</p>
        </div>
      </div>

      <button
        type="button"
        role="menuitem"
        className={POP_ITEM}
        onClick={() => {
          playTrack(track, [track], 'home');
          close();
        }}
      >
        <Play className="text-[var(--am-accent)]" strokeWidth={2} />
        <span>Reproducir ahora</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={POP_ITEM}
        onClick={() => {
          playNextInQueue(track);
          close();
        }}
      >
        <ListEnd strokeWidth={1.85} />
        <span>Reproducir siguiente</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={POP_ITEM}
        onClick={() => {
          void createStation({ track });
          close();
        }}
      >
        <Radio className="text-[var(--am-accent)]" strokeWidth={1.85} />
        <span>Crear estación</span>
      </button>

      <div className={POP_SEP} />

      {track.albumId && (
        <button
          type="button"
          role="menuitem"
          className={POP_ITEM}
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
          <Disc3 strokeWidth={1.85} />
          <span>Ir al álbum</span>
        </button>
      )}

      {track.artistId && (
        <button
          type="button"
          role="menuitem"
          className={POP_ITEM}
          onClick={() => {
            navigate({ name: 'artist', id: track.artistId! });
            close();
          }}
        >
          <User strokeWidth={1.85} />
          <span>Ir al artista</span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        className={POP_ITEM}
        onClick={() => {
          toggleFavorite(track);
          close();
        }}
      >
        <Heart
          className={isFav ? 'fill-[var(--am-accent)] text-[var(--am-accent)]' : ''}
          strokeWidth={1.85}
        />
        <span>{isFav ? 'Quitar de Favoritos' : 'Agregar a Favoritos'}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={POP_ITEM}
        onClick={() => {
          toggleLibrarySong(track);
          close();
        }}
      >
        <PlusCircle strokeWidth={1.85} />
        <span>{inLib ? 'Quitar de biblioteca' : 'Guardar en biblioteca'}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        className={POP_ITEM}
        onClick={() => {
          close();
          openModal({ type: 'add-to-playlist', track });
        }}
      >
        <ListPlus strokeWidth={1.85} />
        <span>Agregar a playlist</span>
      </button>

      {playlistId && (
        <>
          <div className={POP_SEP} />
          <button
            type="button"
            role="menuitem"
            data-destructive="true"
            className={POP_ITEM}
            onClick={() => {
              removeTrackFromPlaylist(playlistId, track.videoId);
              close();
            }}
          >
            <Trash2 strokeWidth={1.85} />
            <span>Quitar de esta playlist</span>
          </button>
        </>
      )}
    </LiquidPopover>
  );
}
