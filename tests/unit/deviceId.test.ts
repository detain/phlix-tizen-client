import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveDeviceId } from '@/deviceId';

function makeStorage(initial: Record<string, string> = {}) {
  const store: Record<string, string> = { ...initial };
  return {
    store,
    getItem: vi.fn((key: string) => store[key] ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value;
    })
  };
}

/**
 * Deterministic crypto.getRandomValues stand-in: call N fills the buffer
 * from fills[N] exactly (24 bytes per call — the module's buffer size), so
 * every digit the implementation accepts is attributable to a scripted byte.
 */
function scriptedRandomValues(fills: number[][]) {
  let call = 0;
  return vi.fn((buffer: Uint8Array) => {
    const fill = fills[call];
    if (!fill) throw new Error(`unexpected getRandomValues call #${call + 1}`);
    call += 1;
    buffer.set(Uint8Array.from(fill));
    return buffer;
  });
}

describe('resolveDeviceId', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('generates a tizen-prefixed id and persists it on first call', () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'uuid-1234' });
    const storage = makeStorage();
    const id = resolveDeviceId(storage);
    expect(id).toBe('tizen-uuid-1234');
    expect(storage.setItem).toHaveBeenCalledWith('phlix.deviceId', 'tizen-uuid-1234');
    expect(storage.store['phlix.deviceId']).toBe('tizen-uuid-1234');
  });

  it('returns the persisted id on subsequent calls without regenerating', () => {
    const randomUUID = vi.fn(() => 'uuid-5678');
    vi.stubGlobal('crypto', { randomUUID });
    const storage = makeStorage({ 'phlix.deviceId': 'tizen-existing' });
    const id = resolveDeviceId(storage);
    expect(id).toBe('tizen-existing');
    expect(randomUUID).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('is stable across two calls against the same storage', () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'uuid-stable' });
    const storage = makeStorage();
    const first = resolveDeviceId(storage);
    const second = resolveDeviceId(storage);
    expect(first).toBe(second);
  });

  it('mints a rejection-sampled base36 id when randomUUID is absent (S-tizen-43)', () => {
    // Call 1: bytes 252..255 must be REJECTED (256 = 7*36 + 4; accepting
    // them via modulo would bias digits 0..3), bytes 0..19 yield '0123...
    // ...ghij'. Call 2: only four slots remain; bytes 20..23 yield 'klmn'
    // and the rest are rejected. A modulo-biased implementation would
    // finish in ONE call with '01230123456789abcdefghij' — the exact string
    // and the call count jointly convict rejection sampling.
    const getRandomValues = scriptedRandomValues([
      [252, 253, 254, 255, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
      [20, 21, 22, 23, 252, 253, 254, 255, 252, 253, 254, 255, 252, 253, 254, 255, 252, 253, 254, 255, 252, 253, 254, 255]
    ]);
    vi.stubGlobal('crypto', { getRandomValues });
    const storage = makeStorage();
    const id = resolveDeviceId(storage);
    expect(id).toBe('tizen-0123456789abcdefghijklmn');
    expect(getRandomValues).toHaveBeenCalledTimes(2);
    expect(storage.store['phlix.deviceId']).toBe(id);
  });

  it('never takes the predictable path on an in-contract engine: two ids differ under a frozen clock', () => {
    // phlix-tizen-054 core conviction: the timestamp fallback must not be
    // reachable by any engine that has a CSPRNG. With Date.now pinned, the
    // old shape emitted identical ids for two fresh installs in the same
    // millisecond (same base36 timestamp; only the counter differed); the
    // crypto path yields 24 distinct base36 digits with NO separator
    // segment, from advancing random bytes.
    let seed = 0;
    vi.stubGlobal('crypto', {
      getRandomValues: (buffer: Uint8Array) => {
        for (let i = 0; i < buffer.length; i++) buffer[i] = (seed += 7) & 0xff;
        return buffer;
      }
    });
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    const first = resolveDeviceId(makeStorage());
    const second = resolveDeviceId(makeStorage());
    expect(first).toMatch(/^tizen-[0-9a-z]{24}$/);
    expect(second).toMatch(/^tizen-[0-9a-z]{24}$/);
    expect(first).not.toBe(second);
    // And NOT the timestamp shape the same frozen clock would produce.
    expect(first).not.toContain(`-${Date.now().toString(36)}-`);
  });

  it('falls back to a timestamp+counter id ONLY when no entropy source exists (out of contract)', () => {
    vi.stubGlobal('crypto', {});
    const storage = makeStorage();
    const id = resolveDeviceId(storage);
    expect(id).toMatch(/^tizen-[a-z0-9]+-[a-z0-9]+$/);
    expect(storage.store['phlix.deviceId']).toBe(id);
    // The counter still separates same-millisecond mints with no crypto at all.
    const other = resolveDeviceId(makeStorage());
    expect(other).not.toBe(id);
  });

  it('survives a missing crypto global entirely via the last-resort tail', () => {
    vi.stubGlobal('crypto', undefined);
    const storage = makeStorage();
    const id = resolveDeviceId(storage);
    expect(id).toMatch(/^tizen-[a-z0-9]+-[a-z0-9]+$/);
    expect(storage.setItem).toHaveBeenCalledWith('phlix.deviceId', id);
  });
});
