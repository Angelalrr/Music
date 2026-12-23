import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, ListMusic, Loader2, Moon, Plus, Sparkles, Upload, X } from 'lucide-react';
import { useMusicStore } from '../store/useMusicStore';
import { api } from '../utils/api';
import { validateLibraryImport } from '../utils/musicHelpers';
import type { SleepTimerMode } from '../types/music';
import { LyricsProvidersPanel } from './LyricsProvidersPanel';
import { LyricsShareModal } from './NowPlaying/LyricsShareModal';
import { GlassCard } from './liquid-glass';
import { Switch } from './liquid-glass/controls/Switch';
import { getDeviceOverride, setDeviceOverride, type DeviceOverride } from '../utils/device';
import { Portal } from './Portal';
import { MotionArtworkSettingsPanel } from './MotionArtworkSettingsPanel';
import { COUNTRY_NAMES, COUNTRY_OPTIONS, useTasteProfile } from '../store/tasteProfile';
import type { CountryCode } from '../types/music';

const SLEEP_OPTIONS: Array<{ id: SleepTimerMode; label: string }> = [
  { id: 'off', label: 'Desactivado' },
  { id: '15', label: '15m' },
  { id: '30', label: '30m' },
  { id: '45', label: '45m' },
  { id: '60', label: '1h' },
  { id: 'end-of-track', label: 'Fin de pista' },
];

export function Modals() {
  const modal = useMusicStore((s) => s.modal);
  const closeModal = useMusicStore((s) => s.closeModal);
  const userPlaylists = useMusicStore((s) => s.userPlaylists);
  const createPlaylist = useMusicStore((s) => s.createPlaylist);
  const updatePlaylist = useMusicStore((s) => s.updatePlaylist);
  const addTrackToPlaylist = useMusicStore((s) => s.addTrackToPlaylist);
  const navigate = useMusicStore((s) => s.navigate);
  const favorites = useMusicStore((s) => s.favorites);
  const librarySongs = useMusicStore((s) => s.librarySongs);
  const importLibrary = useMusicStore((s) => s.importLibrary);
  const showToast = useMusicStore((s) => s.showToast);
  const fadeEnabled = useMusicStore((s) => s.fadeEnabled);
  const toggleFadeEnabled = useMusicStore((s) => s.toggleFadeEnabled);
  const theme = useMusicStore((s) => s.theme);
  const sleepTimerMode = useMusicStore((s) => s.sleepTimerMode);
  const setSleepTimer = useMusicStore((s) => s.setSleepTimer);
  const countryOverride = useTasteProfile((s) => s.countryOverride);
  const detectedCountry = useTasteProfile((s) => s.detectedCountry);
  const setCountryOverride = useTasteProfile((s) => s.setCountryOverride);
  const isDark = theme === 'dark';

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [deviceMode, setDeviceMode] = useState<DeviceOverride>(() => getDeviceOverride());

  useEffect(() => {
    if (!modal) return;
    setAiError('');
    if (modal.type === 'create-playlist') {
      setName('');
      setDescription('');
    } else if (modal.type === 'edit-playlist') {
      const pl = userPlaylists.find((p) => p.id === modal.playlistId);
      setName(pl?.name ?? '');
      setDescription(pl?.description ?? '');
    } else if (modal.type === 'ai-playlist') {
      setAiPrompt('');
    }
  }, [modal, userPlaylists]);

  const handleExport = () => {
    const data = JSON.stringify(
      { version: 1, exportedAt: new Date().toISOString(), favorites, librarySongs, userPlaylists },
      null,
      2
    );
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'music-library.json';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast({ message: 'Biblioteca exportada' });
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const validated = validateLibraryImport(parsed);
        if (!validated) {
          showToast({ message: 'Archivo JSON inválido.' });
          return;
        }
        importLibrary(validated);
        closeModal();
      } catch {
        showToast({ message: 'No se pudo leer el archivo JSON.' });
      }
    };
    reader.readAsText(file);
  };

  const handleGenerateAI = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = aiPrompt.trim();
    if (prompt.length < 3) {
      setAiError('Escribe al menos una frase describiendo tu playlist.');
      return;
    }
    setAiLoading(true);
    setAiError('');
    try {
      const result = await api.createAiPlaylist(prompt);
      const created = createPlaylist(result.name, result.description, result.tracks);
      closeModal();
      navigate({ name: 'user-playlist', id: created.id });
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'No se pudo generar la playlist.');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <Portal>
      <AnimatePresence>
        {modal && (
          <motion.div
            key="modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeModal}
            style={{ zIndex: 'var(--z-modals)' }}
            className="fixed inset-0 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          >
          <motion.div
            key={modal.type}
            role="dialog"
            aria-modal="true"
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className={`w-full ${
              modal.type === 'share-lyrics'
                ? 'max-w-[740px]'
                : modal.type === 'settings'
                  ? 'max-w-[580px]'
                  : 'max-w-[440px]'
            }`}
          >
            <GlassCard
              blur={14}
              tint={0.94}
              optics={{
                tintColor: isDark ? '#1c1c20' : '#ffffff',
                borderAlpha: isDark ? 0.16 : 0.14,
                dark: { tintColor: isDark ? '#1c1c20' : '#ffffff', borderAlpha: isDark ? 0.16 : 0.14, tint: 0.94 },
              }}
              className="max-h-[88dvh] w-full overflow-y-auto am-scroll rounded-3xl border border-black/10 bg-white/95 p-6 text-[var(--am-text)] shadow-[0_24px_64px_rgba(0,0,0,0.32)] dark:border-white/[0.14] dark:bg-[#1c1c20]/94"
            >
              {/* Share Lyrics Card Editor */}
              {modal.type === 'share-lyrics' && (
                <LyricsShareModal
                  track={modal.track}
                  lines={modal.lines}
                  palette={modal.palette}
                  onClose={closeModal}
                  onSaved={(message) => showToast({ message })}
                />
              )}
            {/* Create / Edit Playlist */}
            {(modal.type === 'create-playlist' || modal.type === 'edit-playlist') && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!name.trim()) return;
                  if (modal.type === 'create-playlist') {
                    const pl = createPlaylist(name, description);
                    closeModal();
                    navigate({ name: 'user-playlist', id: pl.id });
                  } else {
                    updatePlaylist(modal.playlistId, name, description);
                    closeModal();
                  }
                }}
                className="space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-[18px] font-bold tracking-tight">
                    {modal.type === 'create-playlist' ? 'Nueva playlist' : 'Editar playlist'}
                  </h2>
                  <button
                    type="button"
                    onClick={closeModal}
                    aria-label="Cerrar"
                    className="rounded-full p-1 text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)]"
                  >
                    <X className="h-4 w-4" strokeWidth={2} />
                  </button>
                </div>

                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="pl-name"
                      className="mb-1 block text-[12px] font-medium text-[var(--am-text-secondary)]"
                    >
                      Nombre
                    </label>
                    <input
                      id="pl-name"
                      type="text"
                      autoFocus
                      required
                      maxLength={80}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Mis favoritas de noche"
                      className="h-10 w-full rounded-lg border border-[var(--am-border-strong)] bg-[var(--am-surface)] px-3 text-[14px] text-[var(--am-text)] placeholder:text-[var(--am-text-tertiary)] focus:border-[var(--am-accent)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pl-desc"
                      className="mb-1 block text-[12px] font-medium text-[var(--am-text-secondary)]"
                    >
                      Descripción
                    </label>
                    <textarea
                      id="pl-desc"
                      rows={2}
                      maxLength={200}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Agrega una descripción opcional"
                      className="w-full resize-none rounded-lg border border-[var(--am-border-strong)] bg-[var(--am-surface)] px-3 py-2 text-[14px] text-[var(--am-text)] placeholder:text-[var(--am-text-tertiary)] focus:border-[var(--am-accent)] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="rounded-lg px-4 py-2 text-[13.5px] font-medium text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-[var(--am-accent)] px-4 py-2 text-[13.5px] font-semibold text-white transition-colors hover:bg-[var(--am-accent-hover)]"
                  >
                    {modal.type === 'create-playlist' ? 'Crear' : 'Guardar'}
                  </button>
                </div>
              </form>
            )}

            {/* Add to Playlist */}
            {modal.type === 'add-to-playlist' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="min-w-0">
                    <h2 className="text-[18px] font-bold tracking-tight">Agregar a playlist</h2>
                    <p className="truncate text-[12.5px] text-[var(--am-text-secondary)]">
                      {modal.track.title} · {modal.track.artist}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={closeModal}
                    aria-label="Cerrar"
                    className="rounded-full p-1 text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)]"
                  >
                    <X className="h-4 w-4" strokeWidth={2} />
                  </button>
                </div>

                <div className="am-scroll max-h-60 space-y-1 overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => {
                      createPlaylist(modal.track.title.slice(0, 32), '', [modal.track]);
                      closeModal();
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-medium text-[var(--am-accent)] hover:bg-[var(--am-accent-soft)]"
                  >
                    <Plus className="h-4 w-4" strokeWidth={2.2} />
                    <span>Nueva playlist con esta canción</span>
                  </button>
                  {userPlaylists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => {
                        addTrackToPlaylist(pl.id, modal.track);
                        closeModal();
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-[13.5px] font-medium hover:bg-[var(--am-surface-hover)]"
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <ListMusic className="h-4 w-4 shrink-0 text-[var(--am-text-secondary)]" strokeWidth={1.85} />
                        <span className="truncate">{pl.name}</span>
                      </span>
                      <span className="tabular-nums text-[12px] text-[var(--am-text-tertiary)]">
                        {pl.tracks.length}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* AI Playlist */}
            {modal.type === 'ai-playlist' && (
              <form onSubmit={handleGenerateAI} className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-[18px] font-bold tracking-tight">
                    <Sparkles className="h-4 w-4 text-[var(--am-accent)]" strokeWidth={2} />
                    <span>Playlist con IA</span>
                  </h2>
                  <button
                    type="button"
                    onClick={closeModal}
                    aria-label="Cerrar"
                    className="rounded-full p-1 text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)]"
                  >
                    <X className="h-4 w-4" strokeWidth={2} />
                  </button>
                </div>

                <p className="text-[13px] text-[var(--am-text-secondary)]">
                  Describe una escena o estado de ánimo y armaremos una playlist editorial con canciones reales.
                </p>

                <textarea
                  rows={3}
                  autoFocus
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="Ej. Manejar de noche por Lima escuchando synthwave e indie latino"
                  className="w-full resize-none rounded-lg border border-[var(--am-border-strong)] bg-[var(--am-surface)] px-3 py-2.5 text-[14px] text-[var(--am-text)] placeholder:text-[var(--am-text-tertiary)] focus:border-[var(--am-accent)] focus:outline-none"
                />

                {aiError && <p className="text-[12.5px] text-[var(--am-accent)]">{aiError}</p>}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={closeModal}
                    className="rounded-lg px-4 py-2 text-[13.5px] font-medium text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={aiLoading}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--am-accent)] px-4 py-2 text-[13.5px] font-semibold text-white transition-colors hover:bg-[var(--am-accent-hover)] disabled:opacity-60"
                  >
                    {aiLoading && <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} />}
                    <span>{aiLoading ? 'Creando...' : 'Generar playlist'}</span>
                  </button>
                </div>
              </form>
            )}

            {/* Settings (Export/Import JSON) */}
            {modal.type === 'settings' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-[18px] font-bold tracking-tight">Ajustes de biblioteca</h2>
                  <button
                    type="button"
                    onClick={closeModal}
                    aria-label="Cerrar"
                    className="rounded-full p-1 text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)]"
                  >
                    <X className="h-4 w-4" strokeWidth={2} />
                  </button>
                </div>

                <p className="text-[13px] text-[var(--am-text-secondary)]">
                  Tu biblioteca, favoritos y playlists se guardan en este navegador. Puedes exportarlos o restaurarlos en formato JSON.
                </p>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={handleExport}
                    className="flex items-center justify-center gap-2 rounded-xl border border-[var(--am-border-strong)] bg-[var(--am-surface)] px-4 py-3 text-[13.5px] font-medium transition-colors hover:bg-[var(--am-surface-hover)]"
                  >
                    <Download className="h-4 w-4 text-[var(--am-accent)]" strokeWidth={2} />
                    <span>Exportar JSON</span>
                  </button>
                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-[var(--am-border-strong)] bg-[var(--am-surface)] px-4 py-3 text-[13.5px] font-medium transition-colors hover:bg-[var(--am-surface-hover)]">
                    <Upload className="h-4 w-4 text-[var(--am-accent)]" strokeWidth={2} />
                    <span>Importar JSON</span>
                    <input type="file" accept="application/json" onChange={handleImport} className="hidden" />
                  </label>
                </div>

                {/* Playback preferences: Fade & Sleep Timer */}
                <div className="space-y-3 border-t border-[var(--am-border)] pt-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-[var(--am-text)]">
                        Transición suave (Fade)
                      </p>
                      <p className="text-[12px] text-[var(--am-text-secondary)]">
                        Aplica un fundido suave al iniciar y terminar cada canción.
                      </p>
                    </div>
                    <Switch
                      checked={fadeEnabled}
                      onChange={() => toggleFadeEnabled()}
                      label=""
                      size="sm"
                      color="#fa243c"
                    />
                  </div>

                  <div className="space-y-2 pt-1">
                    <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--am-text)]">
                      <Moon className="h-3.5 w-3.5 text-[var(--am-accent)]" strokeWidth={2} />
                      <span>Temporizador</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {SLEEP_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSleepTimer(opt.id)}
                          className={`rounded-full px-3 py-1 text-[12px] font-semibold transition-colors ${
                            sleepTimerMode === opt.id
                              ? 'bg-[var(--am-accent)] text-white'
                              : 'bg-[var(--am-surface)] text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <p className="text-[13px] font-semibold text-[var(--am-text)]">
                      País de tendencias
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setCountryOverride(null);
                          showToast({
                            message: `País de tendencias: Según tu ubicación (${COUNTRY_NAMES[detectedCountry]})`,
                          });
                        }}
                        className={`rounded-full px-3 py-1 text-[12px] font-semibold transition-colors ${
                          countryOverride === null
                            ? 'bg-[var(--am-accent)] text-white'
                            : 'bg-[var(--am-surface)] text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)]'
                        }`}
                      >
                        Según tu ubicación ({COUNTRY_NAMES[detectedCountry]})
                      </button>
                      {COUNTRY_OPTIONS.map((c) => (
                        <button
                          key={c.code}
                          type="button"
                          onClick={() => {
                            setCountryOverride(c.code as CountryCode);
                            showToast({ message: `País de tendencias: ${c.name}` });
                          }}
                          className={`rounded-full px-2.5 py-1 text-[12px] font-semibold transition-colors ${
                            countryOverride === c.code
                              ? 'bg-[var(--am-accent)] text-white'
                              : 'bg-[var(--am-surface)] text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)]'
                          }`}
                        >
                          {c.code}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <p className="text-[13px] font-semibold text-[var(--am-text)]">
                      Modo de dispositivo
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'auto', label: 'Detectar dispositivo' },
                          { id: 'tv', label: 'TV' },
                          { id: 'mobile', label: 'Celular' },
                          { id: 'desktop', label: 'PC' },
                        ] as Array<{ id: DeviceOverride; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setDeviceOverride(opt.id);
                            setDeviceMode(opt.id);
                            if (opt.id === 'tv') {
                              closeModal();
                              window.history.pushState({}, '', '/tv');
                              window.dispatchEvent(new PopStateEvent('popstate'));
                            } else {
                              showToast({ message: `Modo de dispositivo: ${opt.label}` });
                            }
                          }}
                          className={`rounded-full px-3 py-1 text-[12px] font-semibold transition-colors ${
                            deviceMode === opt.id
                              ? 'bg-[var(--am-accent)] text-white'
                              : 'bg-[var(--am-surface)] text-[var(--am-text-secondary)] hover:bg-[var(--am-surface-hover)] hover:text-[var(--am-text)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <MotionArtworkSettingsPanel onNotify={(message) => showToast({ message })} />

                <LyricsProvidersPanel />

                <div className="border-t border-[var(--am-border)] pt-3 text-[12px] text-[var(--am-text-tertiary)]">
                  Atajos: Espacio (Reproducir/Pausa) · Cmd/Ctrl+K (Buscar) · L (Letras) · S (Aleatoria) · R (Repetir) · M (Silenciar)
                </div>
              </div>
            )}
            </GlassCard>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
    </Portal>
  );
}
