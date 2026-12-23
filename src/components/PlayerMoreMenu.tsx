import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Airplay,
  Check,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Heart,
  ListPlus,
  MessageSquareQuote,
  Moon,
  MoreHorizontal,
  PictureInPicture2,
  Settings,
  Shuffle,
  UserRound,
  Video,
} from 'lucide-react';
import type { SleepTimerMode, Track } from '../types/music';
import { useNavigateToArtistCredit } from './ArtistLinks';
import { LiquidPopover, getAnchorFromEvent, POP_ITEM, POP_SEP, type PopoverAnchor } from './ui/LiquidPopover';

const SLEEP_OPTIONS: Array<{ id: SleepTimerMode; label: string }> = [
  { id: 'off', label: 'Desactivado' },
  { id: '15', label: '15 minutos' },
  { id: '30', label: '30 minutos' },
  { id: '45', label: '45 minutos' },
  { id: '60', label: '1 hora' },
  { id: 'end-of-track', label: 'Al terminar esta canción' },
];

interface PlayerMoreMenuProps {
  track: Track;
  isFav: boolean;
  videoMode: boolean;
  buttonRef: React.RefObject<HTMLButtonElement | null>;
  sleepTimerMode: SleepTimerMode;
  onSetSleepTimer: (mode: SleepTimerMode) => void;
  shuffleMode?: 'off' | 'shuffle' | 'smart';
  onCycleShuffle?: () => void;
  onOpenSettings?: () => void;
  pipSupported: boolean;
  pipOpen: boolean;
  onTogglePip: () => void;
  onOpenLyrics: () => void;
  onOpenAudioOutput: (anchor?: PopoverAnchor) => void;
  onToggleFavorite: () => void;
  onAddToPlaylist: () => void;
  onToggleVideoMode: () => void;
  onGoToAlbum: () => void;
}

/** The single ••• button of the floating player capsule; opens a Liquid Popover. */
export function PlayerMoreMenu({
  track,
  isFav,
  videoMode,
  buttonRef,
  sleepTimerMode,
  onSetSleepTimer,
  shuffleMode,
  onCycleShuffle,
  onOpenSettings,
  pipSupported,
  pipOpen,
  onTogglePip,
  onOpenLyrics,
  onOpenAudioOutput,
  onToggleFavorite,
  onAddToPlaylist,
  onToggleVideoMode,
  onGoToAlbum,
}: PlayerMoreMenuProps) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<PopoverAnchor | null>(null);
  const [view, setView] = useState<'main' | 'timer'>('main');
  const goToArtistCredit = useNavigateToArtistCredit();

  const close = () => {
    setOpen(false);
    setView('main');
  };

  const run = (fn: () => void) => {
    close();
    fn();
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        data-liquid-popover-trigger
        onClick={(e) => {
          e.stopPropagation();
          if (open) {
            close();
            return;
          }
          setAnchor(getAnchorFromEvent(e.nativeEvent, buttonRef.current));
          setView('main');
          setOpen(true);
        }}
        aria-label="Más opciones"
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--pl-icon)] transition-colors hover:bg-[var(--pl-hover)] hover:text-[var(--pl-icon-hover)]"
      >
        <MoreHorizontal className="h-[17px] w-[17px]" strokeWidth={2.1} />
      </button>

      <LiquidPopover
        open={open}
        onClose={close}
        anchor={anchor}
        triggerRef={buttonRef}
        placement="cursor"
        width={248}
        estHeight={420}
        mobileSheet
        role="menu"
      >
        <AnimatePresence mode="wait" initial={false}>
        {view === 'timer' ? (
          <motion.div
            key="timer"
            initial={{ opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.16, ease: [0.32, 0.72, 0, 1] }}
          >
            <button type="button" className="am-pop-back" onClick={() => setView('main')}>
              <ChevronLeft className="h-4 w-4" strokeWidth={2} />
              <span>Volver</span>
            </button>
            <div className="am-pop-sep" />
            {SLEEP_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="menuitemradio"
                aria-checked={sleepTimerMode === opt.id}
                className={POP_ITEM}
                onClick={() => {
                  onSetSleepTimer(opt.id);
                  close();
                }}
              >
                <span>{opt.label}</span>
                {sleepTimerMode === opt.id && (
                  <Check className="am-pop-item-trailing h-4 w-4" strokeWidth={2.5} />
                )}
              </button>
            ))}
          </motion.div>
        ) : (
          <motion.div
            key="main"
            initial={{ opacity: 0, x: -18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 12 }}
            transition={{ duration: 0.16, ease: [0.32, 0.72, 0, 1] }}
          >
            <button type="button" role="menuitem" className={POP_ITEM} onClick={() => run(onOpenLyrics)}>
              <MessageSquareQuote strokeWidth={1.85} />
              <span>Abrir letras</span>
            </button>

            <button
              type="button"
              role="menuitem"
              className={POP_ITEM}
              onClick={(e) =>
                run(() => onOpenAudioOutput(getAnchorFromEvent(e.nativeEvent, e.currentTarget)))
              }
            >
              <Airplay strokeWidth={1.85} />
              <span>Salida de audio / Transmitir a TV</span>
            </button>

            <button type="button" role="menuitem" className={POP_ITEM} onClick={() => run(onToggleFavorite)}>
              <Heart
                className={isFav ? 'fill-[var(--am-accent)] text-[var(--am-accent)]' : ''}
                strokeWidth={1.85}
              />
              <span>{isFav ? 'Quitar de Favoritos' : 'Agregar a Favoritos'}</span>
            </button>

            <button type="button" role="menuitem" className={POP_ITEM} onClick={() => run(onAddToPlaylist)}>
              <ListPlus strokeWidth={1.85} />
              <span>Agregar a playlist</span>
            </button>

            <div className={POP_SEP} />

            <button
              type="button"
              role="menuitem"
              className={POP_ITEM}
              onClick={() => setView('timer')}
            >
              <Moon
                className={sleepTimerMode !== 'off' ? 'text-[var(--am-accent)]' : ''}
                strokeWidth={1.85}
              />
              <span>Temporizador de apagado</span>
              <ChevronRight className="am-pop-item-trailing h-4 w-4" strokeWidth={2} />
            </button>

            {pipSupported && (
              <button type="button" role="menuitem" className={POP_ITEM} onClick={() => run(onTogglePip)}>
                <PictureInPicture2 strokeWidth={1.85} />
                <span>{pipOpen ? 'Cerrar mini-ventana flotante' : 'Mini-ventana flotante (PiP)'}</span>
              </button>
            )}

            <button type="button" role="menuitem" className={POP_ITEM} onClick={() => run(onToggleVideoMode)}>
              <Video strokeWidth={1.85} />
              <span>{videoMode ? 'Volver a portada' : 'Modo Video 1:1'}</span>
            </button>

            {onCycleShuffle && (
              <button type="button" role="menuitem" className={POP_ITEM} onClick={() => run(onCycleShuffle)}>
                <Shuffle strokeWidth={1.85} />
                <span>
                  Smart Shuffle:{' '}
                  {shuffleMode === 'smart' ? 'Activado' : shuffleMode === 'shuffle' ? 'Aleatorio' : 'Desactivado'}
                </span>
              </button>
            )}

            {onOpenSettings && (
              <button type="button" role="menuitem" className={POP_ITEM} onClick={() => run(onOpenSettings)}>
                <Settings strokeWidth={1.85} />
                <span>Abrir Ajustes</span>
              </button>
            )}

            <div className={POP_SEP} />

            {track.albumId && (
              <button type="button" role="menuitem" className={POP_ITEM} onClick={() => run(onGoToAlbum)}>
                <Disc3 strokeWidth={1.85} />
                <span>Ir al álbum</span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              className={POP_ITEM}
              onClick={() =>
                run(() => {
                  if (track.artistId) {
                    void goToArtistCredit({ name: track.artist, browseId: track.artistId }, true);
                  } else {
                    void goToArtistCredit(track.artists?.[0] ?? { name: track.artist }, true);
                  }
                })
              }
            >
              <UserRound strokeWidth={1.85} />
              <span>Ir al artista</span>
            </button>
          </motion.div>
        )}
        </AnimatePresence>
      </LiquidPopover>
    </>
  );
}
