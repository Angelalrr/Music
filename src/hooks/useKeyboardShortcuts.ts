import { useEffect } from 'react';
import { useMusicStore } from '../store/useMusicStore';

export function useKeyboardShortcuts(focusSearch: () => void) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isEditable =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable;

      // Cmd/Ctrl + K always focuses search
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        focusSearch();
        return;
      }

      if (e.key === 'Escape') {
        const st = useMusicStore.getState();
        if (st.contextMenu) {
          st.closeContextMenu();
          return;
        }
        if (st.modal) {
          st.closeModal();
          return;
        }
        if (st.nowPlayingOpen && st.videoMode) {
          st.setVideoMode(false);
          return;
        }
        if (st.nowPlayingOpen) {
          st.setNowPlayingOpen(false);
          return;
        }
        return;
      }

      if (isEditable || e.metaKey || e.ctrlKey || e.altKey) return;

      const st = useMusicStore.getState();

      if (e.key === '/') {
        e.preventDefault();
        focusSearch();
        return;
      }

      switch (e.key) {
        case ' ':
          e.preventDefault();
          st.togglePlayPause();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          st.requestSeek(Math.max(0, st.currentTime - 5));
          break;
        case 'ArrowRight':
          e.preventDefault();
          st.requestSeek(Math.min(st.duration || st.currentTime + 5, st.currentTime + 5));
          break;
        case 'ArrowUp':
          e.preventDefault();
          st.setVolume(st.volume + 5);
          break;
        case 'ArrowDown':
          e.preventDefault();
          st.setVolume(st.volume - 5);
          break;
        case 'm':
        case 'M':
          st.toggleMute();
          break;
        case 's':
        case 'S':
          st.toggleShuffle();
          break;
        case 'r':
        case 'R':
          st.cycleRepeat();
          break;
        case 'l':
        case 'L':
          if (st.currentTrack) {
            if (st.nowPlayingOpen && st.nowPlayingTab === 'lyrics') {
              st.setNowPlayingOpen(false);
            } else {
              st.setNowPlayingTab('lyrics');
              st.setNowPlayingOpen(true);
            }
          }
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [focusSearch]);
}
