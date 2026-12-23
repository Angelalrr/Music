import type { Track } from '../types/music';

const STORAGE_PREFIX = 'am-shuffle-deck-v1:';

interface DeckState {
  contextId: string;
  playedIds: string[];
  lastPlayed: string[]; // last 10 played ids carried over to next cycle
}

function trackId(t: Track): string {
  return t.videoId || `${t.artist}|${t.title}`;
}

function loadState(contextId: string): DeckState {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + contextId);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.contextId === contextId) return parsed as DeckState;
    }
  } catch {
    /* ignore */
  }
  return { contextId, playedIds: [], lastPlayed: [] };
}

function saveState(state: DeckState): void {
  try {
    localStorage.setItem(STORAGE_PREFIX + state.contextId, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

function primaryArtist(t: Track): string {
  const a = (t.artists && t.artists.length ? t.artists[0].name : t.artist) || '';
  return a.trim().toLowerCase();
}

function scoreCandidate(order: Track[], recentlyPlayedSet: Set<string>): number {
  // Higher is better. Penalize recently played in first 10 and adjacent same artist.
  let score = 0;
  const first10 = order.slice(0, 10);
  for (let i = 0; i < first10.length; i++) {
    const id = trackId(first10[i]);
    if (recentlyPlayedSet.has(id)) {
      // more recent (we don't have exact recency here) -> stronger penalty earlier
      score -= (10 - i) * 3;
    }
  }
  // artist dispersion: penalize adjacent same artist
  for (let i = 1; i < order.length; i++) {
    if (primaryArtist(order[i]) === primaryArtist(order[i - 1]) && primaryArtist(order[i]) !== '') {
      score -= 8;
    }
  }
  // bonus for variety: reward distinct artists in first 10
  const distinct = new Set(first10.map(primaryArtist));
  score += distinct.size * 2;
  return score;
}

function fisherYates(arr: Track[], rng: () => number): Track[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Build a shuffled queue preserving the current track at index 0 when requested.
 * Uses a no-repeat deck: plays all unplayed tracks before repeating; carries last 10
 * to the end of the next cycle. Generates 10 candidate permutations and picks best.
 */
export function shuffleNoRepeat(
  items: Track[],
  contextId: string,
  options: { preserveCurrentIndex?: number; recentlyPlayedIds?: string[]; rng?: () => number } = {}
): Track[] {
  const rng = options.rng ?? Math.random;
  if (items.length <= 1) return [...items];

  const state = loadState(contextId);
  const playedSet = new Set(state.playedIds);
  const recentlyPlayed = new Set(options.recentlyPlayedIds ?? []);

  let current: Track | null = null;
  let rest: Track[] = [...items];
  if (typeof options.preserveCurrentIndex === 'number' && options.preserveCurrentIndex >= 0 && options.preserveCurrentIndex < items.length) {
    current = items[options.preserveCurrentIndex];
    rest = items.filter((_, idx) => idx !== options.preserveCurrentIndex);
  }

  // Split into unplayed vs played
  const unplayed = rest.filter((t) => !playedSet.has(trackId(t)));
  const played = rest.filter((t) => playedSet.has(trackId(t)));

  // If all played, reset cycle: move last 10 to end
  let pool: Track[];
  if (unplayed.length === 0) {
    const carryIds = new Set(state.lastPlayed.slice(-10));
    const carried = rest.filter((t) => carryIds.has(trackId(t)));
    const others = rest.filter((t) => !carryIds.has(trackId(t)));
    pool = [...others, ...carried];
    // reset played for new cycle except carried? We'll mark none played; but keep carry at end.
  } else {
    pool = [...unplayed, ...played];
  }

  // Generate 10 candidate permutations of the pool (or unplayed-first ordering)
  // We only permute the "fresh" unplayed block primarily; keep played after.
  const freshBlock = unplayed.length > 0 ? unplayed : pool;
  const tailBlock = unplayed.length > 0 ? played : [];

  let bestOrder: Track[] = freshBlock;
  let bestScore = -Infinity;
  const candidatesCount = 10;
  for (let c = 0; c < candidatesCount; c++) {
    const perm = fisherYates(freshBlock, rng);
    // score on full order including tail
    const full = [...perm, ...tailBlock];
    const sc = scoreCandidate(full, recentlyPlayed);
    if (sc > bestScore) {
      bestScore = sc;
      bestOrder = full;
    }
  }

  const final = current ? [current, ...bestOrder] : bestOrder;

  // Update state: mark current as played
  const newPlayed = [...state.playedIds];
  if (current) {
    const cid = trackId(current);
    if (!newPlayed.includes(cid)) newPlayed.push(cid);
  }
  // keep last 10
  const lastPlayed = [...newPlayed].slice(-10);
  saveState({ contextId, playedIds: newPlayed, lastPlayed });

  return final;
}

export function markTrackPlayed(contextId: string, track: Track): void {
  const state = loadState(contextId);
  const id = trackId(track);
  if (!state.playedIds.includes(id)) state.playedIds.push(id);
  state.lastPlayed = state.playedIds.slice(-10);
  saveState(state);
}

export function resetDeck(contextId: string): void {
  try {
    localStorage.removeItem(STORAGE_PREFIX + contextId);
  } catch {
    /* ignore */
  }
}

export function addTrackToDeck(contextId: string, track: Track): void {
  // New track enters unplayed pool automatically (not in playedIds). Ensure not marked played.
  const state = loadState(contextId);
  const id = trackId(track);
  state.playedIds = state.playedIds.filter((x) => x !== id);
  saveState(state);
}