import { describe, expect, it } from 'vitest';
import { resolveNekoPresence } from '../src/components/nekoPresence';

describe('Neko presence', () => {
  it('does not claim live based on configuration only', () => {
    expect(resolveNekoPresence(true, true, null, 100)).toBe('ready');
    expect(resolveNekoPresence(true, false, null, 100)).toBe('limited');
  });
  it('marks a recent verified reply live and expires it', () => {
    const proof = { state: 'verified' as const, at: 100 };
    expect(resolveNekoPresence(true, true, proof, 60_099)).toBe('live');
    expect(resolveNekoPresence(true, true, proof, 60_100)).toBe('ready');
    expect(resolveNekoPresence(true, true, proof, 99)).toBe('ready');
    expect(resolveNekoPresence(false, true, proof, 110)).toBe('offline');
    expect(resolveNekoPresence(true, false, proof, 110)).toBe('limited');
  });
  it('marks an unsuccessful request limited', () => {
    expect(resolveNekoPresence(true, true, { state: 'failed', at: 100 }, 101)).toBe('limited');
  });
});
