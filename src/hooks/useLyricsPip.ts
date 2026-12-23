import { useCallback, useEffect, useRef, useState } from 'react';
import { useMusicStore } from '../store/useMusicStore';
import { findActiveLyricIndexMs, getWordVisualState } from '../utils/musicHelpers';
import { getInterpolatedPlaybackTimeMs } from '../utils/playbackClock';

export function isDocumentPipSupported(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.innerWidth < 768) return false;
  return 'documentPictureInPicture' in window && typeof window.documentPictureInPicture?.requestWindow === 'function';
}

export function useLyricsPip() {
  const [pipOpen, setPipOpen] = useState(false);
  const pipWinRef = useRef<Window | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastLineIdxRef = useRef<number>(-99);
  const lastTrackIdRef = useRef<string>('');
  const lastPlayingRef = useRef<boolean | null>(null);

  const closePip = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const win = pipWinRef.current;
    pipWinRef.current = null;
    setPipOpen(false);
    if (win && !win.closed) {
      try {
        win.close();
      } catch {
        // Ignore close error
      }
    }
  }, []);

  const openPip = useCallback(async () => {
    if (!isDocumentPipSupported()) return;
    if (pipWinRef.current && !pipWinRef.current.closed) {
      pipWinRef.current.focus();
      return;
    }

    try {
      const pipWin = await window.documentPictureInPicture!.requestWindow({
        width: 340,
        height: 184,
      });
      pipWinRef.current = pipWin;
      lastLineIdxRef.current = -99;
      lastTrackIdRef.current = '';
      lastPlayingRef.current = null;
      setPipOpen(true);

      const doc = pipWin.document;
      doc.title = 'Music · Letras';
      doc.body.style.cssText = [
        'margin:0',
        'padding:14px 16px',
        'box-sizing:border-box',
        'height:100vh',
        'width:100vw',
        'overflow:hidden',
        'display:flex',
        'flex-direction:column',
        'justify-content:space-between',
        'font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display",system-ui,sans-serif',
        'color:#fff',
        'background:radial-gradient(circle at 18% 15%, rgba(118,62,88,0.88), rgba(24,24,30,0.96) 65%)',
        'user-select:none',
      ].join(';');

      const styleEl = doc.createElement('style');
      styleEl.textContent = `
        * { box-sizing: border-box; }
        button {
          appearance: none; border: 0; background: rgba(255,255,255,0.14); color: #fff;
          width: 28px; height: 28px; border-radius: 999px; cursor: pointer;
          display: inline-flex; align-items: center; justify-content: center;
          transition: background 140ms ease, transform 120ms ease;
        }
        button:hover { background: rgba(255,255,255,0.26); }
        button:active { transform: scale(0.92); }
        .pip-word { display: inline-block; white-space: pre; color: rgba(255,255,255,0.36); }
      `;
      doc.head.appendChild(styleEl);

      // Top metadata + controls row
      const topRow = doc.createElement('div');
      topRow.style.cssText = 'display:flex;align-items:center;gap:10px;min-width:0;';

      const coverEl = doc.createElement('img');
      coverEl.referrerPolicy = 'no-referrer';
      coverEl.style.cssText = 'width:40px;height:40px;border-radius:8px;object-fit:cover;flex-shrink:0;background:rgba(255,255,255,0.08);';

      const metaBox = doc.createElement('div');
      metaBox.style.cssText = 'min-width:0;flex:1;';
      const titleEl = doc.createElement('div');
      titleEl.style.cssText = 'font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
      const artistEl = doc.createElement('div');
      artistEl.style.cssText = 'font-size:11.5px;color:rgba(255,255,255,0.68);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px;';
      metaBox.appendChild(titleEl);
      metaBox.appendChild(artistEl);

      const controls = doc.createElement('div');
      controls.style.cssText = 'display:flex;align-items:center;gap:5px;flex-shrink:0;';

      const mkBtn = (label: string, text: string, onClick: () => void) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.setAttribute('aria-label', label);
        b.textContent = text;
        b.style.fontSize = '11px';
        b.style.fontWeight = '700';
        b.addEventListener('click', onClick);
        return b;
      };

      const prevBtn = mkBtn('Anterior', '‹', () => useMusicStore.getState().skipPrev());
      const playBtn = mkBtn('Reproducir o pausar', '❚❚', () => useMusicStore.getState().togglePlayPause());
      const nextBtn = mkBtn('Siguiente', '›', () => useMusicStore.getState().skipNext());
      prevBtn.style.fontSize = '18px';
      nextBtn.style.fontSize = '18px';
      controls.appendChild(prevBtn);
      controls.appendChild(playBtn);
      controls.appendChild(nextBtn);

      topRow.appendChild(coverEl);
      topRow.appendChild(metaBox);
      topRow.appendChild(controls);

      // Live lyric line box
      const lyricBox = doc.createElement('div');
      lyricBox.style.cssText = 'flex:1;display:flex;align-items:center;padding-top:10px;min-height:0;';
      const lyricEl = doc.createElement('div');
      lyricEl.style.cssText = 'font-size:20px;font-weight:800;line-height:1.2;letter-spacing:-0.025em;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;';
      lyricBox.appendChild(lyricEl);

      doc.body.appendChild(topRow);
      doc.body.appendChild(lyricBox);

      const wordSpans: Array<{ el: HTMLSpanElement; startMs: number; endMs: number }> = [];

      const onPageHide = () => {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        pipWinRef.current = null;
        setPipOpen(false);
      };
      pipWin.addEventListener('pagehide', onPageHide, { once: true });

      const loop = () => {
        const win = pipWinRef.current;
        if (!win || win.closed) {
          onPageHide();
          return;
        }

        const st = useMusicStore.getState();
        const track = st.currentTrack;

        if (track && track.videoId !== lastTrackIdRef.current) {
          lastTrackIdRef.current = track.videoId;
          lastLineIdxRef.current = -99;
          titleEl.textContent = track.title;
          artistEl.textContent = track.artist;
          if (track.cover) coverEl.src = track.cover;
        }

        if (st.isPlaying !== lastPlayingRef.current) {
          lastPlayingRef.current = st.isPlaying;
          playBtn.textContent = st.isPlaying ? '❚❚' : '▶';
        }

        const lyrics = st.lyrics;
        if (lyrics.mode === 'word' || lyrics.mode === 'line') {
          const nowMs = getInterpolatedPlaybackTimeMs() + st.lyricsOffsetSec * 1000;
          const idx = findActiveLyricIndexMs(lyrics.lines, nowMs, 80);
          if (idx !== lastLineIdxRef.current) {
            lastLineIdxRef.current = idx;
            wordSpans.length = 0;
            lyricEl.innerHTML = '';

            if (idx < 0) {
              lyricEl.style.color = 'rgba(255,255,255,0.56)';
              lyricEl.textContent = lyrics.lines[0]?.text || '• • •';
            } else {
              const line = lyrics.lines[idx];
              if (lyrics.mode === 'word' && line.lineMode !== 'line' && line.words?.length) {
                lyricEl.style.color = 'rgba(255,255,255,0.36)';
                for (let i = 0; i < line.words.length; i += 1) {
                  const w = line.words[i];
                  const span = doc.createElement('span');
                  span.className = 'pip-word';
                  span.textContent = `${w.text}${w.endsWithSpace && i < line.words.length - 1 ? ' ' : ''}`;
                  lyricEl.appendChild(span);
                  wordSpans.push({ el: span, startMs: w.startMs, endMs: w.endMs });
                }
              } else {
                lyricEl.style.color = '#ffffff';
                lyricEl.textContent = line.text || line.bgVocals?.text || '• • •';
              }
            }
          }

          // Strict 0%-bleed word sweep inside PiP window
          for (const ws of wordSpans) {
            const res = getWordVisualState(nowMs, ws.startMs, ws.endMs);
            if (res.state === 0) {
              ws.el.style.backgroundImage = 'none';
              ws.el.style.color = 'rgba(255,255,255,0.36)';
            } else if (res.state === 2) {
              ws.el.style.backgroundImage = 'none';
              ws.el.style.color = '#ffffff';
            } else {
              ws.el.style.color = 'transparent';
              ws.el.style.webkitBackgroundClip = 'text';
              ws.el.style.backgroundClip = 'text';
              ws.el.style.backgroundImage = `linear-gradient(90deg, rgba(255,255,255,1) ${res.solidEnd.toFixed(1)}%, rgba(255,255,255,0.36) ${res.fadeEnd.toFixed(1)}%)`;
            }
          }
        } else {
          if (lastLineIdxRef.current !== -2) {
            lastLineIdxRef.current = -2;
            wordSpans.length = 0;
            lyricEl.style.color = 'rgba(255,255,255,0.62)';
            lyricEl.textContent = track ? `${track.title}` : 'Sin letra sincronizada';
          }
        }

        rafRef.current = requestAnimationFrame(loop);
      };

      rafRef.current = requestAnimationFrame(loop);
    } catch {
      setPipOpen(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      closePip();
    };
  }, [closePip]);

  return {
    supported: isDocumentPipSupported(),
    pipOpen,
    openPip,
    closePip,
    togglePip: () => (pipOpen ? closePip() : void openPip()),
  };
}
