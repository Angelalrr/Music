/* Player modes ("Reproduciendo ahora") + persisted settings. */

export type NpMode = 'normal' | 'fullbleed' | 'immersive';
export type NpDefaultMode = 'fullbleed' | 'normal';
export type ImmersiveTypeStyle = 'mixed' | 'bold' | 'serif';
export type NpClockFormat = '12' | '24';

export interface NpSettings {
  playerStyle: 'normal' | 'exhale';
  showClock: boolean;
  wavesEnabled: boolean;
  typeStyle: ImmersiveTypeStyle;
  clockFormat: NpClockFormat;
}

export const NP_SETTINGS_EVENT = 'am:np-settings';

export const NP_TYPE_STYLE_LABEL: Record<ImmersiveTypeStyle, string> = {
  mixed: 'Expresivo mixto',
  bold: 'Bold Sans',
  serif: 'Editorial Serif',
};

function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function lsSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

export function readNpSettings(): NpSettings {
  const rawPlayerStyle = lsGet('am-player-style');
  const playerStyle: 'normal' | 'exhale' = rawPlayerStyle === 'normal'
    ? 'normal'
    : rawPlayerStyle === 'exhale'
      ? 'exhale'
      : lsGet('am-np-default-mode') === 'normal' ? 'normal' : 'exhale';
  const showClock = lsGet('am-np-clock') !== '0';
  const wavesEnabled = lsGet('am-np-waves') !== '0';
  const rawStyle = lsGet('am-np-type-style');
  const typeStyle: ImmersiveTypeStyle =
    rawStyle === 'bold' || rawStyle === 'serif' ? rawStyle : 'mixed';
  const clockFormat: NpClockFormat = lsGet('am-np-clock-format') === '24' ? '24' : '12';
  return { playerStyle, showClock, wavesEnabled, typeStyle, clockFormat };
}

export function writeNpSettings(patch: Partial<NpSettings>) {
  if (patch.playerStyle !== undefined) {
    lsSet('am-player-style', patch.playerStyle);
    lsSet('am-np-default-mode', patch.playerStyle === 'normal' ? 'normal' : 'fullbleed');
  }
  if (patch.showClock !== undefined) lsSet('am-np-clock', patch.showClock ? '1' : '0');
  if (patch.wavesEnabled !== undefined) lsSet('am-np-waves', patch.wavesEnabled ? '1' : '0');
  if (patch.typeStyle !== undefined) lsSet('am-np-type-style', patch.typeStyle);
  if (patch.clockFormat !== undefined) lsSet('am-np-clock-format', patch.clockFormat);
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "11:34PM Mon, 21 Dec" (12h) or "23:34 Mon, 21 Dec" (24h). */
export function formatNpClock(date: Date, format: NpClockFormat = '12'): string {
  const h24 = date.getHours();
  const mins = String(date.getMinutes()).padStart(2, '0');
  const time =
    format === '24' ? `${String(h24).padStart(2, '0')}:${mins}` : `${h24 % 12 || 12}:${mins}${h24 >= 12 ? 'PM' : 'AM'}`;
  return `${time} ${WEEKDAYS[date.getDay()]}, ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

export function formatImmersiveDate(date: Date): string {
  return `${WEEKDAYS[date.getDay()]}, ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

export function formatImmersiveTime(date: Date, format: NpClockFormat = '12'): string {
  const h24 = date.getHours();
  const mins = String(date.getMinutes()).padStart(2, '0');
  if (format === '24') return `${String(h24).padStart(2, '0')}:${mins}`;
  return `${h24 % 12 || 12}:${mins}`;
}
