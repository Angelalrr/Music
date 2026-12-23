import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  DEFAULT_ASPECT_ORDER,
  type AspectFormat,
  type AspectMode,
  type MotionProviderId,
} from '../utils/motionArtworkHelpers';

export type ActiveVisualSlot = 'none' | 'yt-video' | 'motion-np' | 'motion-album';
export type TvVideoAspect = '1:1' | '16:9';

export const DEFAULT_MOTION_ORDER: MotionProviderId[] = ['boidu', 'm8tec', 'spotify', 'apple'];

export const MOTION_PROVIDER_LABELS: Record<MotionProviderId, { name: string; note: string }> = {
  boidu: { name: 'artwork.boidu.dev', note: '~430 ms · 1:1 y 3:4' },
  m8tec: { name: 'artwork.m8tec.top', note: '~1.1 s · HLS 1:1 y 3:4' },
  spotify: { name: 'Spotify Canvas', note: '~800 ms · Loop 9:16' },
  apple: { name: 'Apple Music Directo', note: 'JWT oficial · 1:1 y 3:4' },
};

export const ASPECT_FORMAT_LABELS: Record<AspectFormat, { name: string; note: string }> = {
  '3:4': { name: '3:4 Vertical', note: 'Portada animada Apple Music' },
  '9:16': { name: '9:16 Canvas', note: 'Loop vertical pantalla completa' },
  '1:1': { name: '1:1 Cuadrada', note: 'Portada clásica cuadrada' },
};

function defaultQualityMode(): 'saver' | 'max' {
  if (typeof window === 'undefined') return 'saver';
  return window.innerWidth < 768 ? 'saver' : 'max';
}

interface MotionArtworkState {
  enabled: boolean;
  tvEnabled: boolean;
  providerOrder: MotionProviderId[];
  enabledProviders: Record<MotionProviderId, boolean>;
  aspectMode: AspectMode;
  aspectOrder: AspectFormat[];
  allowVerticalInSquare: boolean;
  qualityMode: 'saver' | 'max';
  activeVisualSlot: ActiveVisualSlot;
  tvVideoAspect: TvVideoAspect;
  cacheVersion: number;

  setEnabled: (v: boolean) => void;
  toggleEnabled: () => void;
  setTvEnabled: (v: boolean) => void;
  moveProvider: (id: MotionProviderId, dir: -1 | 1) => void;
  reorderProviders: (order: MotionProviderId[]) => void;
  toggleProvider: (id: MotionProviderId) => void;
  setAspectMode: (mode: AspectMode) => void;
  moveAspect: (fmt: AspectFormat, dir: -1 | 1) => void;
  reorderAspect: (order: AspectFormat[]) => void;
  setAllowVerticalInSquare: (v: boolean) => void;
  setQualityMode: (q: 'saver' | 'max') => void;
  resetOrder: () => void;
  setActiveVisualSlot: (slot: ActiveVisualSlot) => void;
  setTvVideoAspect: (aspect: TvVideoAspect) => void;
  bumpCacheVersion: () => void;
  getEffectiveOrder: () => MotionProviderId[];
}

export const useMotionArtworkStore = create<MotionArtworkState>()(
  persist(
    (set, get) => ({
      enabled: true,
      tvEnabled: false, // OFF by default to protect 1 GB RAM Xiaomi TV Stick HD
      providerOrder: [...DEFAULT_MOTION_ORDER],
      enabledProviders: {
        boidu: true,
        m8tec: true,
        spotify: true,
        apple: true,
      },
      aspectMode: 'auto',
      aspectOrder: [...DEFAULT_ASPECT_ORDER],
      allowVerticalInSquare: false,
      qualityMode: defaultQualityMode(),
      activeVisualSlot: 'none',
      tvVideoAspect: '1:1',
      cacheVersion: 1,

      setEnabled: (v) =>
        set((s) => ({
          enabled: v,
          activeVisualSlot: !v && s.activeVisualSlot !== 'yt-video' ? 'none' : s.activeVisualSlot,
        })),
      toggleEnabled: () => {
        const next = !get().enabled;
        get().setEnabled(next);
      },
      setTvEnabled: (v) => set({ tvEnabled: v }),
      moveProvider: (id, dir) =>
        set((s) => {
          const idx = s.providerOrder.indexOf(id);
          if (idx < 0) return s;
          const target = idx + dir;
          if (target < 0 || target >= s.providerOrder.length) return s;
          const next = [...s.providerOrder];
          [next[idx], next[target]] = [next[target], next[idx]];
          return { providerOrder: next };
        }),
      reorderProviders: (order) => {
        const valid = order.filter((id) => DEFAULT_MOTION_ORDER.includes(id));
        if (valid.length === DEFAULT_MOTION_ORDER.length) {
          set({ providerOrder: valid });
        }
      },
      toggleProvider: (id) =>
        set((s) => ({
          enabledProviders: {
            ...s.enabledProviders,
            [id]: !s.enabledProviders[id],
          },
        })),
      setAspectMode: (aspectMode) => set({ aspectMode }),
      moveAspect: (fmt, dir) =>
        set((s) => {
          const idx = s.aspectOrder.indexOf(fmt);
          if (idx < 0) return s;
          const target = idx + dir;
          if (target < 0 || target >= s.aspectOrder.length) return s;
          const next = [...s.aspectOrder];
          [next[idx], next[target]] = [next[target], next[idx]];
          return { aspectOrder: next };
        }),
      reorderAspect: (order) => {
        const valid = order.filter((f) => DEFAULT_ASPECT_ORDER.includes(f));
        if (valid.length === DEFAULT_ASPECT_ORDER.length) {
          set({ aspectOrder: valid });
        }
      },
      setAllowVerticalInSquare: (allowVerticalInSquare) => set({ allowVerticalInSquare }),
      setQualityMode: (qualityMode) => set({ qualityMode }),
      resetOrder: () =>
        set({
          providerOrder: [...DEFAULT_MOTION_ORDER],
          enabledProviders: { boidu: true, m8tec: true, spotify: true, apple: true },
          aspectMode: 'auto',
          aspectOrder: [...DEFAULT_ASPECT_ORDER],
        }),
      setActiveVisualSlot: (slot) => set({ activeVisualSlot: slot }),
      setTvVideoAspect: (tvVideoAspect) => set({ tvVideoAspect }),
      bumpCacheVersion: () => set((s) => ({ cacheVersion: s.cacheVersion + 1 })),
      getEffectiveOrder: () => {
        const { providerOrder, enabledProviders } = get();
        return providerOrder.filter((id) => enabledProviders[id]);
      },
    }),
    {
      name: 'music-motion-artwork-v1',
      partialize: (s) => ({
        enabled: s.enabled,
        tvEnabled: s.tvEnabled,
        providerOrder: s.providerOrder,
        enabledProviders: s.enabledProviders,
        aspectMode: s.aspectMode,
        aspectOrder: s.aspectOrder,
        allowVerticalInSquare: s.allowVerticalInSquare,
        qualityMode: s.qualityMode,
        tvVideoAspect: s.tvVideoAspect,
      }),
    }
  )
);
