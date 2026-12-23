import type { PlaybackOrigin, Track } from '../types/music';

let uidSeq = 0;

export function makeQueueUid(track: Track): string {
  uidSeq += 1;
  const base = (track.videoId || track.title || 't').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12);
  return `q-${base}-${uidSeq}-${Math.random().toString(36).slice(2, 6)}`;
}

export function attachQueueUid(track: Track, forceNew = false): Track {
  if (!forceNew && track.queueUid) return track;
  return { ...track, queueUid: makeQueueUid(track) };
}

export function ensureQueueUids(tracks: Track[]): Track[] {
  const seen = new Set<string>();
  return tracks.map((t) => {
    const uid = t.queueUid && !seen.has(t.queueUid) ? t.queueUid : makeQueueUid(t);
    seen.add(uid);
    return t.queueUid === uid ? t : { ...t, queueUid: uid };
  });
}

export function findIndexByQueueUid(queue: Track[], current: Track | null, fallbackIndex: number): number {
  if (!current) return -1;
  if (current.queueUid) {
    const byUid = queue.findIndex((t) => t.queueUid === current.queueUid);
    if (byUid >= 0) return byUid;
  }
  const id = current.videoId || `${current.artist}|${current.title}`;
  const byId = queue.findIndex((t) => (t.videoId || `${t.artist}|${t.title}`) === id);
  if (byId >= 0) return byId;
  return fallbackIndex >= 0 && fallbackIndex < queue.length ? fallbackIndex : 0;
}

export function reorderQueueState(
  newQueue: Track[],
  currentTrack: Track | null,
  currentIndex: number
): { queue: Track[]; currentIndex: number } {
  const normalized = ensureQueueUids(newQueue);
  const nextIndex = findIndexByQueueUid(normalized, currentTrack, currentIndex);
  return { queue: normalized, currentIndex: nextIndex };
}

/**
 * Contextual Radio Rule:
 * Auto-expanding the queue with /api/watch (getUpNext) is enabled for ALL origins
 * EXCEPT albums ('album'), which strictly preserve their exact tracklist.
 */
export function isRadioExpansionAllowed(origin: PlaybackOrigin): boolean {
  return origin !== 'album';
}

export function resolvePlaybackOrigin(
  originOrLegacyBool?: PlaybackOrigin | boolean
): PlaybackOrigin {
  if (typeof originOrLegacyBool === 'string') return originOrLegacyBool;
  if (originOrLegacyBool === true) return 'search';
  return 'playlist';
}
