export function normalizePairCodeClient(input: string): string {
  return String(input ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

export function formatPairCodeClient(input: string): string {
  const clean = normalizePairCodeClient(input);
  if (clean.length <= 4) return clean;
  return `${clean.slice(0, 4)}-${clean.slice(4, 8)}`;
}

export function extractPairTokenFromQrText(raw: string): string | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  try {
    const parsed = new URL(text);
    const pair = parsed.searchParams.get('pair');
    if (pair && pair.length >= 16) return pair;
  } catch {
    // Allow raw token fallback if it matches base64url token length
    if (/^[A-Za-z0-9_-]{20,64}$/.test(text)) return text;
  }
  return null;
}

export function formatTvCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
