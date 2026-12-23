import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../utils/api';
import { useMotionArtworkStore } from '../store/useMotionArtworkStore';
import {
  isH264Level,
  pickMax720pLevelIndex,
  selectMotionCandidates,
  shouldSkipMotionForNetwork,
  type MotionCandidate,
} from '../utils/motionArtworkHelpers';

type MotionArtworkApiResponse = import('../utils/motionArtworkHelpers').MotionArtworkApiResponse;
const responseCache = new Map<string, MotionArtworkApiResponse>();
const posterCache = new Map<string, string>();

function remember<T>(cache: Map<string, T>, key: string, value: T) {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > 16) cache.delete(cache.keys().next().value!);
}

type HlsInstanceLike = {
  loadSource: (url: string) => void;
  attachMedia: (media: HTMLMediaElement) => void;
  destroy: () => void;
  on: (event: string, cb: (_evt: string, data?: Record<string, unknown>) => void) => void;
  levels: Array<{
    height?: number;
    width?: number;
    videoCodec?: string;
    attrs?: Record<string, string>;
  }>;
  autoLevelCapping: number;
  currentLevel: number;
  removeLevel?: (index: number) => void;
};

export interface MotionArtworkProps {
  slot: 'motion-np' | 'motion-album';
  artist: string;
  title: string;
  album?: string;
  duration?: number;
  albumId?: string;
  fallbackSrc: string;
  alt: string;
  aspect: 'square' | 'vertical';
  isPlaying: boolean;
  isTv?: boolean;
  active?: boolean;
  roundedClass?: string;
  className?: string;
  imgClassName?: string;
}

function teardownVideoEl(video: HTMLVideoElement | null, hlsRef: React.MutableRefObject<HlsInstanceLike | null>) {
  if (hlsRef.current) {
    try {
      hlsRef.current.destroy();
    } catch {
      // Ignore cleanup errors
    }
    hlsRef.current = null;
  }
  if (video) {
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {
      // Ignore cleanup errors
    }
  }
}

export function MotionArtwork({
  slot,
  artist,
  title,
  album,
  duration,
  albumId,
  fallbackSrc,
  alt,
  aspect,
  isPlaying,
  isTv = false,
  active = true,
  roundedClass = 'rounded-[12px]',
  className = '',
  imgClassName = '',
}: MotionArtworkProps) {
  const enabled = useMotionArtworkStore((s) => s.enabled);
  const tvEnabled = useMotionArtworkStore((s) => s.tvEnabled);
  const providerOrder = useMotionArtworkStore((s) => s.providerOrder);
  const enabledProviders = useMotionArtworkStore((s) => s.enabledProviders);
  const aspectMode = useMotionArtworkStore((s) => s.aspectMode);
  const aspectOrder = useMotionArtworkStore((s) => s.aspectOrder);
  const allowVerticalInSquare = useMotionArtworkStore((s) => s.allowVerticalInSquare);
  const qualityMode = useMotionArtworkStore((s) => s.qualityMode);
  const activeVisualSlot = useMotionArtworkStore((s) => s.activeVisualSlot);
  const cacheVersion = useMotionArtworkStore((s) => s.cacheVersion);
  const setActiveVisualSlot = useMotionArtworkStore((s) => s.setActiveVisualSlot);

  const trackKey = [artist, title, albumId ?? album ?? '', duration ?? 0].join('|').toLowerCase();
  const responseKey = `${trackKey}|${aspect}|${cacheVersion}`;

  const [rawResponse, setRawResponse] = useState<MotionArtworkApiResponse | null>(() => responseCache.get(responseKey) ?? null);
  const [candidates, setCandidates] = useState<MotionCandidate[]>([]);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [videoReady, setVideoReady] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [docHidden, setDocHidden] = useState(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<HlsInstanceLike | null>(null);
  const reqIdRef = useRef(0);
  const isPlayingRef = useRef(isPlaying);
  const docHiddenRef = useRef(docHidden);

  isPlayingRef.current = isPlaying;
  docHiddenRef.current = docHidden;

  const effectiveOrder = useMemo(
    () => providerOrder.filter((id) => enabledProviders[id]),
    [providerOrder, enabledProviders]
  );
  const orderKey = effectiveOrder.join(',');
  const aspectOrderKey = aspectOrder.join(',');

  const slotBlockedByOther =
    activeVisualSlot === 'yt-video' ||
    (slot === 'motion-album' && activeVisualSlot === 'motion-np');

  const featureEnabled = isTv ? tvEnabled : enabled;
  const networkSkip = useMemo(() => shouldSkipMotionForNetwork(), [cacheVersion, artist, albumId]);
  const shouldFetch =
    active &&
    featureEnabled &&
    !slotBlockedByOther &&
    !networkSkip &&
    effectiveOrder.length > 0 &&
    Boolean(artist || title || album || albumId);

  const activeCandidate = shouldFetch && candidateIdx < candidates.length ? candidates[candidateIdx] : null;

  useEffect(() => {
    setImgFailed(false);
  }, [fallbackSrc]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => setDocHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Fetch all available motion formats once per track/provider-order with anti-race AbortController
  useEffect(() => {
    const reqId = reqIdRef.current + 1;
    reqIdRef.current = reqId;
    const cached = responseCache.get(responseKey) ?? null;
    setRawResponse(cached);
    setCandidates([]);
    setCandidateIdx(0);
    setVideoReady(false);

    if (!shouldFetch) {
      teardownVideoEl(videoRef.current, hlsRef);
      if (useMotionArtworkStore.getState().activeVisualSlot === slot) {
        setActiveVisualSlot('none');
      }
      return;
    }

    if (cached) return;

    const controller = new AbortController();
    void api
      .motionArtwork(
        {
          artist,
          title,
          album,
          duration,
          albumId,
          order: effectiveOrder,
          aspect,
          allowVerticalInSquare,
        },
        controller.signal
      )
      .then((res) => {
        if (controller.signal.aborted || reqIdRef.current !== reqId) return;
        remember(responseCache, responseKey, res);
        setRawResponse(res);
      })
      .catch(() => {
        if (controller.signal.aborted || reqIdRef.current !== reqId) return;
        setRawResponse(null);
        setCandidates([]);
      });

    return () => {
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    shouldFetch,
    slot,
    artist,
    title,
    album,
    duration,
    albumId,
    orderKey,
    aspect,
    cacheVersion,
    responseKey,
  ]);

  // Re-select candidates instantaneously from cached rawResponse when aspectMode/aspectOrder/quality changes
  useEffect(() => {
    if (!shouldFetch || !rawResponse) {
      setCandidates([]);
      setCandidateIdx(0);
      setVideoReady(false);
      return;
    }
    const selected = selectMotionCandidates(rawResponse, {
      aspect,
      aspectMode,
      aspectOrder,
      allowVerticalInSquare,
      qualityMode,
    });
    setCandidates(selected);
    setCandidateIdx(0);
    setVideoReady(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldFetch, rawResponse, aspect, aspectMode, aspectOrderKey, allowVerticalInSquare, qualityMode]);

  // Claim / release central activeVisualSlot so ONLY 1 video decoder ever exists
  useEffect(() => {
    if (!activeCandidate || !shouldFetch) {
      if (useMotionArtworkStore.getState().activeVisualSlot === slot) {
        setActiveVisualSlot('none');
      }
      return;
    }

    const cur = useMotionArtworkStore.getState().activeVisualSlot;
    if (cur === 'yt-video') return;
    if (slot === 'motion-album' && cur === 'motion-np') return;
    setActiveVisualSlot(slot);

    return () => {
      if (useMotionArtworkStore.getState().activeVisualSlot === slot) {
        setActiveVisualSlot('none');
      }
    };
  }, [activeCandidate, shouldFetch, slot, setActiveVisualSlot]);

  // Attach MP4 or lazy HLS.js stream with strict watchdog & automatic candidate failover
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeCandidate || !shouldFetch) {
      teardownVideoEl(video, hlsRef);
      setVideoReady(false);
      return;
    }

    let disposed = false;
    let advanced = false;
    let watchdogTimer: number | null = null;

    const advanceToNext = () => {
      if (disposed || advanced) return;
      advanced = true;
      if (watchdogTimer) {
        window.clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
      teardownVideoEl(video, hlsRef);
      setVideoReady(false);
      setCandidateIdx((prev) => prev + 1);
    };

    const markReadyIfDecoded = () => {
      if (disposed || advanced) return;
      if (video.videoWidth > 0 && video.readyState >= 2) {
        if (watchdogTimer) {
          window.clearTimeout(watchdogTimer);
          watchdogTimer = null;
        }
        setVideoReady(true);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = Math.min(480, video.videoWidth);
          canvas.height = Math.max(1, Math.round(canvas.width * video.videoHeight / video.videoWidth));
          const context = canvas.getContext('2d');
          if (context) {
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
            remember(posterCache, trackKey, canvas.toDataURL('image/jpeg', 0.78));
          }
        } catch {
          // Some motion providers disallow canvas reads; keep the regular cover fallback.
        }
      }
    };

    const syncPlayState = () => {
      if (disposed) return;
      if (isPlayingRef.current && !docHiddenRef.current) {
        const p = video.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } else {
        video.pause();
      }
    };

    const onLoadedData = () => {
      markReadyIfDecoded();
      syncPlayState();
    };
    const onPlaying = () => {
      if (video.videoWidth === 0) {
        advanceToNext();
        return;
      }
      markReadyIfDecoded();
    };
    const onError = () => {
      if (disposed || advanced) return;
      if (!video.getAttribute('src') && !hlsRef.current) return;
      advanceToNext();
    };
    const onAbort = () => {
      if (disposed || advanced) return;
      if (!video.getAttribute('src') && !hlsRef.current) return;
      advanceToNext();
    };
    const onStalled = () => {
      if (video.readyState < 2 || video.videoWidth === 0) setVideoReady(false);
    };

    // Reset previous stream BEFORE attaching listeners so removeAttribute('src') + load()
    // cannot trigger a false-positive MEDIA_ERR_SRC_NOT_SUPPORTED (err: 4) cascade.
    teardownVideoEl(video, hlsRef);
    setVideoReady(false);

    video.addEventListener('loadeddata', onLoadedData);
    video.addEventListener('canplay', onLoadedData);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('error', onError);
    video.addEventListener('abort', onAbort);
    video.addEventListener('stalled', onStalled);

    // 4.5s hard watchdog: if no decoded frame arrives, fail over to next candidate or static img
    watchdogTimer = window.setTimeout(() => {
      if (!disposed && video.videoWidth === 0) {
        advanceToNext();
      }
    }, 4500);

    const url = activeCandidate.url;
    const isHlsStream = activeCandidate.isHls || /\.m3u8(\?|$)/i.test(url);
    const nativeHls =
      video.canPlayType('application/vnd.apple.mpegurl') !== '' ||
      video.canPlayType('application/x-mpegURL') !== '';
    const canUseMse =
      typeof window !== 'undefined' &&
      (typeof window.MediaSource !== 'undefined' ||
        typeof (window as unknown as { ManagedMediaSource?: unknown }).ManagedMediaSource !==
          'undefined');

    const attachNative = () => {
      if (disposed || advanced) return;
      video.src = url;
      video.load();
      syncPlayState();
    };

    if (isHlsStream && canUseMse) {
      void import('hls.js')
        .then((mod) => {
          if (disposed || advanced) return;
          const Hls = mod.default;
          if (!Hls || !Hls.isSupported()) {
            if (nativeHls) {
              attachNative();
            } else {
              advanceToNext();
            }
            return;
          }
          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            capLevelToPlayerSize: qualityMode === 'saver',
            maxBufferLength: 10,
            maxMaxBufferLength: 16,
            startLevel: qualityMode === 'saver' ? 0 : -1,
          }) as unknown as HlsInstanceLike;
          hlsRef.current = hls;

          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            if (disposed || advanced) return;
            if (qualityMode === 'saver' && Array.isArray(hls.levels) && hls.levels.length > 0) {
              const bestCap = pickMax720pLevelIndex(hls.levels);
              if (bestCap >= 0) {
                hls.autoLevelCapping = bestCap;
              } else {
                const anyH264 = hls.levels.findIndex((lv) => isH264Level(lv));
                if (anyH264 === -1) {
                  advanceToNext();
                  return;
                }
                hls.autoLevelCapping = anyH264;
              }
            }
            syncPlayState();
          });

          hls.on(Hls.Events.ERROR, (_evt, data) => {
            if (data?.fatal) advanceToNext();
          });

          hls.loadSource(url);
          hls.attachMedia(video);
        })
        .catch(() => {
          if (nativeHls) {
            attachNative();
          } else {
            advanceToNext();
          }
        });
    } else if (isHlsStream && !nativeHls) {
      advanceToNext();
    } else {
      attachNative();
    }

    return () => {
      disposed = true;
      if (watchdogTimer) window.clearTimeout(watchdogTimer);
      video.removeEventListener('loadeddata', onLoadedData);
      video.removeEventListener('canplay', onLoadedData);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('error', onError);
      video.removeEventListener('abort', onAbort);
      video.removeEventListener('stalled', onStalled);
      teardownVideoEl(video, hlsRef);
    };
  }, [activeCandidate, shouldFetch, qualityMode, trackKey]);

  // Pause/resume motion <video> immediately on playback pause or tab hide (never touches YT audio)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeCandidate) return;
    if (isPlaying && !docHidden) {
      const p = video.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } else {
      video.pause();
    }
  }, [isPlaying, docHidden, activeCandidate]);

  // Full cleanup on unmount
  useEffect(() => {
    const video = videoRef.current;
    return () => {
      teardownVideoEl(video, hlsRef);
      if (useMotionArtworkStore.getState().activeVisualSlot === slot) {
        useMotionArtworkStore.getState().setActiveVisualSlot('none');
      }
    };
  }, [slot]);

  return (
    <div className={`relative overflow-hidden bg-[#1e1e22] ${roundedClass} ${className}`}>
      {!imgFailed && fallbackSrc ? (
        <img
          src={posterCache.get(trackKey) || fallbackSrc}
          alt={alt}
          draggable={false}
          loading="eager"
          decoding="async"
          onError={() => setImgFailed(true)}
          className={`h-full w-full object-cover opacity-100 select-none ${imgClassName}`}
        />
      ) : (
        <div
          aria-label={alt}
          className="h-full w-full bg-gradient-to-br from-[#2a2a30] via-[#1c1c20] to-[#121216]"
        />
      )}

      {activeCandidate && shouldFetch && (
        <video
          ref={videoRef}
          autoPlay
          muted
          loop
          playsInline
          controls={false}
          disablePictureInPicture
          disableRemotePlayback
          controlsList="nodownload nofullscreen noremoteplayback"
          draggable={false}
          tabIndex={-1}
          aria-hidden="true"
          data-testid={`motion-video-${slot}`}
          data-provider={activeCandidate.provider}
          style={{ transform: 'translateZ(0)', backfaceVisibility: 'hidden' }}
          className={`motion-artwork-video absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-[550ms] ease-out ${
            videoReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
}
