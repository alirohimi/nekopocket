export type NekoPresence = 'live' | 'ready' | 'offline' | 'limited';

export function resolveNekoPresence(
  online: boolean,
  available: boolean,
  last: { state: 'verified' | 'failed'; at: number } | null,
  now: number,
): NekoPresence {
  if (!online) return 'offline';
  if (last?.state === 'failed') return 'limited';
  if (!available) return 'limited';
  if (last?.state === 'verified' && now >= last.at && now - last.at < 60_000) return 'live';
  return 'ready';
}
