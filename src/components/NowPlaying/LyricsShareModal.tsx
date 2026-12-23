import { useEffect, useRef, useState } from 'react';
import { Download, Share2, X } from 'lucide-react';
import type { Track } from '../../types/music';
import { Switch } from '../liquid-glass/controls/Switch';
import { haptic } from '../../utils/haptics';

type ShareFormat = 'story' | 'square';
type ShareTheme = 'artwork' | 'light' | 'dark' | 'oled';

interface LyricsShareModalProps {
  track: Track;
  lines: string[];
  palette: Array<[number, number, number]>;
  onClose: () => void;
  onSaved: (message: string) => void;
}

function loadProxiedImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 2500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = `/api/img-proxy?url=${encodeURIComponent(url)}`;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const out: string[] = [];
  let line = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const next = `${line} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) {
      line = next;
    } else {
      out.push(line);
      line = words[i];
    }
  }
  out.push(line);
  return out;
}

function rgbStr(rgb: [number, number, number], alpha = 1): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

async function renderShareCardCanvas(opts: {
  track: Track;
  lines: string[];
  palette: Array<[number, number, number]>;
  format: ShareFormat;
  theme: ShareTheme;
  showCover: boolean;
  showBrand: boolean;
  largeText: boolean;
  coverImage?: HTMLImageElement | null;
}): Promise<HTMLCanvasElement> {
  const { track, lines, palette, format, theme, showCover, showBrand, largeText, coverImage } = opts;
  const W = 1080;
  const H = format === 'story' ? 1920 : 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const isLight = theme === 'light';
  const c0 = palette[0] ?? [92, 52, 68];
  const c1 = palette[1] ?? [54, 78, 122];
  const c2 = palette[2] ?? [38, 96, 86];
  const c3 = palette[3] ?? [112, 64, 52];

  // Background fill
  if (theme === 'artwork') {
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, rgbStr(c0));
    bg.addColorStop(0.55, rgbStr(c1));
    bg.addColorStop(1, rgbStr(c2));
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Fluid radial color washes
    const drawOrb = (x: number, y: number, r: number, col: [number, number, number], a: number) => {
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, rgbStr(col, a));
      grad.addColorStop(1, rgbStr(col, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    };
    drawOrb(W * 0.18, H * 0.22, W * 0.85, c3, 0.55);
    drawOrb(W * 0.86, H * 0.72, W * 0.9, c0, 0.5);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, 0, W, H);
  } else if (theme === 'light') {
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(1, '#ececf0');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
  } else if (theme === 'oled') {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);
  } else {
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#232327');
    bg.addColorStop(1, '#121215');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
  }

  // Card inner surface (Apple Music lyrics card style)
  const padX = format === 'story' ? 88 : 72;
  const cardX = padX;
  const cardY = format === 'story' ? 300 : 88;
  const cardW = W - padX * 2;
  const cardH = H - cardY * 2;

  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 52);
  ctx.fillStyle = isLight
    ? 'rgba(255,255,255,0.88)'
    : theme === 'oled'
      ? 'rgba(18,18,20,0.92)'
      : 'rgba(255,255,255,0.10)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.18)';
  ctx.stroke();
  ctx.restore();

  const innerPad = 76;
  const contentX = cardX + innerPad;
  const maxTextW = cardW - innerPad * 2;
  let cursorY = cardY + innerPad;

  // Optional header with mini cover + metadata
  if (showCover) {
    const coverSize = format === 'story' ? 124 : 96;
    const img = coverImage !== undefined ? coverImage : await loadProxiedImage(track.coverHD || track.cover);
    ctx.save();
    drawRoundedRect(ctx, contentX, cursorY, coverSize, coverSize, 22);
    ctx.clip();
    if (img) {
      ctx.drawImage(img, contentX, cursorY, coverSize, coverSize);
    } else {
      ctx.fillStyle = rgbStr(c0);
      ctx.fillRect(contentX, cursorY, coverSize, coverSize);
    }
    ctx.restore();

    const metaX = contentX + coverSize + 30;
    const metaMaxW = maxTextW - coverSize - 30;
    ctx.fillStyle = isLight ? '#1d1d1f' : '#ffffff';
    ctx.font = `700 ${format === 'story' ? 38 : 32}px -apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    let titleText = track.title;
    while (titleText.length > 4 && ctx.measureText(titleText).width > metaMaxW) {
      titleText = `${titleText.slice(0, -2)}…`;
    }
    ctx.fillText(titleText, metaX, cursorY + (format === 'story' ? 18 : 10));

    ctx.fillStyle = isLight ? 'rgba(29,29,31,0.62)' : 'rgba(255,255,255,0.72)';
    ctx.font = `500 ${format === 'story' ? 30 : 26}px -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`;
    let artistText = track.artist;
    while (artistText.length > 4 && ctx.measureText(artistText).width > metaMaxW) {
      artistText = `${artistText.slice(0, -2)}…`;
    }
    ctx.fillText(artistText, metaX, cursorY + (format === 'story' ? 68 : 52));
    cursorY += coverSize + (format === 'story' ? 76 : 52);
  } else {
    ctx.fillStyle = isLight ? '#1d1d1f' : '#ffffff';
    ctx.font = `700 ${format === 'story' ? 34 : 28}px -apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(track.title, contentX, cursorY);
    cursorY += 44;
    ctx.fillStyle = isLight ? 'rgba(29,29,31,0.60)' : 'rgba(255,255,255,0.68)';
    ctx.font = `500 ${format === 'story' ? 28 : 24}px -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`;
    ctx.fillText(track.artist, contentX, cursorY);
    cursorY += format === 'story' ? 80 : 54;
  }

  // Lyric lines centered vertically in remaining card area
  const footerReserve = showBrand ? 96 : 24;
  const availH = cardY + cardH - innerPad - footerReserve - cursorY;
  const baseFontSize = largeText
    ? format === 'story'
      ? 68
      : 54
    : format === 'story'
      ? 54
      : 44;
  const lineHeight = Math.round(baseFontSize * 1.24);
  const paraGap = Math.round(baseFontSize * 0.42);

  let fontSize = baseFontSize;
  let wrappedParagraphs: string[][] = [];
  let totalH = 0;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, sans-serif`;
    wrappedParagraphs = lines.map((l) => wrapTextLines(ctx, l, maxTextW));
    const lh = Math.round(fontSize * 1.24);
    const pg = Math.round(fontSize * 0.42);
    totalH = wrappedParagraphs.reduce((acc, w) => acc + w.length * lh, 0) + Math.max(0, lines.length - 1) * pg;
    if (totalH <= availH || fontSize <= 28) break;
    fontSize -= 5;
  }

  const lh = Math.round(fontSize * 1.24);
  const pg = Math.round(fontSize * 0.42);
  let textY = cursorY + Math.max(0, (availH - totalH) * 0.44);
  ctx.fillStyle = isLight ? '#141417' : '#ffffff';
  ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, sans-serif`;
  ctx.textBaseline = 'top';

  for (const para of wrappedParagraphs) {
    for (const row of para) {
      ctx.fillText(row, contentX, textY);
      textY += lh;
    }
    textY += pg;
  }

  // Optional clean Music watermark
  if (showBrand) {
    const brandY = cardY + cardH - innerPad - 26;
    ctx.fillStyle = isLight ? 'rgba(29,29,31,0.52)' : 'rgba(255,255,255,0.62)';
    ctx.font = `600 30px -apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, sans-serif`;
    ctx.textBaseline = 'bottom';
    ctx.fillText('Music', contentX, brandY);
  }

  // Keep lint happy if unused vars arise
  void lineHeight;
  void paraGap;

  return canvas;
}

export function LyricsShareModal({
  track,
  lines,
  palette,
  onClose,
  onSaved,
}: LyricsShareModalProps) {
  const [format, setFormat] = useState<ShareFormat>('story');
  const [theme, setTheme] = useState<ShareTheme>('artwork');
  const [showCover, setShowCover] = useState(true);
  const [showBrand, setShowBrand] = useState(true);
  const [largeText, setLargeText] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const latestBlobRef = useRef<Blob | null>(null);

  const coverImgRef = useRef<{ url: string; img: HTMLImageElement | null } | null>(null);

  useEffect(() => {
    let cancelled = false;

    const paint = (img: HTMLImageElement | null) => {
      void renderShareCardCanvas({
        track,
        lines,
        palette,
        format,
        theme,
        showCover,
        showBrand,
        largeText,
        coverImage: img,
      }).then((canvas) => {
        if (cancelled) return;
        canvas.toBlob((blob) => {
          if (cancelled || !blob) return;
          latestBlobRef.current = blob;
          const nextUrl = URL.createObjectURL(blob);
          setPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return nextUrl;
          });
        }, 'image/png');
      });
    };

    const targetUrl = track.coverHD || track.cover;
    const cached = coverImgRef.current?.url === targetUrl ? coverImgRef.current.img : undefined;

    if (!showCover || cached !== undefined) {
      paint(cached ?? null);
    } else {
      // Paint immediately with palette fallback, then refresh once cover arrives
      paint(null);
      void loadProxiedImage(targetUrl).then((img) => {
        if (cancelled) return;
        coverImgRef.current = { url: targetUrl, img };
        if (img) paint(img);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [track, lines, palette, format, theme, showCover, showBrand, largeText]);

  useEffect(() => {
    return () => {
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return '';
      });
    };
  }, []);

  const buildBlob = async (): Promise<Blob | null> => {
    if (latestBlobRef.current) return latestBlobRef.current;
    const canvas = await renderShareCardCanvas({
      track,
      lines,
      palette,
      format,
      theme,
      showCover,
      showBrand,
      largeText,
    });
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  };

  const triggerDownload = (blob: Blob) => {
    const safeName = track.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'letra';
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}-${format}.png`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1200);
    onSaved('Tarjeta guardada');
  };

  const handleDownload = async () => {
    if (busy) return;
    setBusy(true);
    haptic(10);
    try {
      const blob = await buildBlob();
      if (blob) triggerDownload(blob);
    } finally {
      setBusy(false);
    }
  };

  const handleShare = async () => {
    if (busy) return;
    setBusy(true);
    haptic(12);
    try {
      const blob = await buildBlob();
      if (!blob) return;
      const safeName = track.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'letra';
      const file = new File([blob], `${safeName}-${format}.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] }) && typeof navigator.share === 'function') {
        try {
          await navigator.share({
            files: [file],
            title: `${track.title} — ${track.artist}`,
          });
          onSaved('Tarjeta compartida');
          return;
        } catch (err: unknown) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
        }
      }
      triggerDownload(blob);
    } finally {
      setBusy(false);
    }
  };

  const themeOptions: Array<{ id: ShareTheme; label: string }> = [
    { id: 'artwork', label: 'Portada' },
    { id: 'light', label: 'Claro' },
    { id: 'dark', label: 'Oscuro' },
    { id: 'oled', label: 'OLED' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-[18px] font-bold tracking-tight">Compartir letra</h2>
          <p className="text-[12.5px] text-[var(--am-text-secondary)]">
            {lines.length} {lines.length === 1 ? 'verso seleccionado' : 'versos seleccionados'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar editor"
          className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--am-text-secondary)] transition-colors hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)]"
        >
          <X className="h-4 w-4" strokeWidth={2} />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-[1fr_240px]">
        {/* Live Preview (inset container inside outer modal GlassCard to avoid nested WebGL) */}
        <div className="flex min-h-[300px] items-center justify-center rounded-[22px] border border-[var(--am-border)] bg-black/25 p-4">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Vista previa de tarjeta de letra"
              className={`rounded-[16px] shadow-[0_18px_48px_rgba(0,0,0,0.45)] ${
                format === 'story' ? 'max-h-[420px] w-auto' : 'max-h-[340px] w-auto'
              }`}
            />
          ) : (
            <div className="am-skeleton h-[320px] w-[200px] rounded-[16px]" />
          )}
        </div>

        {/* Controls */}
        <div className="flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <p className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--am-text-tertiary)]">
                Formato
              </p>
              <div
                role="group"
                aria-label="Formato de tarjeta"
                className="grid grid-cols-2 gap-1 rounded-full border border-white/[0.12] bg-white/[0.06] p-1"
              >
                <button
                  type="button"
                  onClick={() => setFormat('story')}
                  aria-pressed={format === 'story'}
                  className={`rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition-colors ${
                    format === 'story'
                      ? 'bg-[var(--am-accent)] text-white shadow-sm'
                      : 'text-[var(--am-text-secondary)] hover:text-[var(--am-text)]'
                  }`}
                >
                  Story 9:16
                </button>
                <button
                  type="button"
                  onClick={() => setFormat('square')}
                  aria-pressed={format === 'square'}
                  className={`rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition-colors ${
                    format === 'square'
                      ? 'bg-[var(--am-accent)] text-white shadow-sm'
                      : 'text-[var(--am-text-secondary)] hover:text-[var(--am-text)]'
                  }`}
                >
                  Cuadrado 1:1
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--am-text-tertiary)]">
                Estilo de fondo
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {themeOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTheme(opt.id)}
                    className={`rounded-xl px-2.5 py-2 text-[12.5px] font-semibold transition-colors ${
                      theme === opt.id
                        ? 'bg-[var(--am-accent)] text-white'
                        : 'bg-[var(--am-surface)] text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 border-t border-[var(--am-border)] pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium">Mini portada</span>
                <Switch
                  checked={showCover}
                  onChange={setShowCover}
                  label=""
                  size="sm"
                  color="var(--am-accent)"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium">Marca Music</span>
                <Switch
                  checked={showBrand}
                  onChange={setShowBrand}
                  label=""
                  size="sm"
                  color="var(--am-accent)"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium">Texto grande</span>
                <Switch
                  checked={largeText}
                  onChange={setLargeText}
                  label=""
                  size="sm"
                  color="var(--am-accent)"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleDownload}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[var(--am-accent)] px-4 text-[13.5px] font-semibold text-white shadow-[0_6px_18px_rgba(250,36,60,0.3)] transition-[transform,opacity] hover:opacity-95 active:scale-[0.98] disabled:opacity-50"
            >
              <Download className="h-4 w-4" strokeWidth={2} />
              <span>Descargar PNG</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleShare}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[var(--am-border)] bg-[var(--am-surface)] px-4 text-[13.5px] font-semibold text-[var(--am-text)] transition-[background-color,transform] hover:bg-[var(--am-surface-hover)] active:scale-[0.98] disabled:opacity-50"
            >
              <Share2 className="h-4 w-4" strokeWidth={2} />
              <span>Compartir</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
