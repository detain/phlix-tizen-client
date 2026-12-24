/**
 * mediaActivity.test — M-TIZEN-30 (W-min170), the sealed-music playback probe.
 *
 * Pins the three laws of the probe:
 *  1. OBSERVER-ONLY: elements created through the decorated constructor are
 *     genuine native HTMLAudioElements (prototype identity, real behavior
 *     untouched) and un-instrumented consumers cannot notice.
 *  2. THE STATE MACHINE: play/playing set live; pause/ended/emptied
 *     clear it; hasActiveAudioPlayback is the only read side.
 *  3. RETIREMENT WATCH: the vendored bundle still constructs music audio via
 *     global `new Audio(` — if a ui re-pin MOVES that construction (e.g. to
 *     document.createElement('audio'), which is NOT decorated), this pin
 *     reddens and the probe must be re-derived (docs/ui-port-divergence law).
 *  4. RECLAIM-ON-WRITE (tizen-059 / S-tizen-038): stale WeakRefs are swept at
 *     registration, not only on the read path — a cold reader never lets the
 *     registry pile up.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { installMediaActivityProbe, hasActiveAudioPlayback } from '@/mediaActivity';

const REPO = path.resolve(__dirname, '..', '..');

describe('mediaActivity — the boot audio probe (M-TIZEN-30)', () => {
  let teardown: (() => void) | null = null;

  afterEach(() => {
    teardown?.();
    teardown = null;
    expect(hasActiveAudioPlayback()).toBe(false);
  });

  it('idle registry: nothing has ever played', () => {
    teardown = installMediaActivityProbe();
    expect(hasActiveAudioPlayback()).toBe(false);
  });

  it('decorated elements stay genuine native HTMLAudioElements (observer-only)', () => {
    teardown = installMediaActivityProbe();
    const el = new Audio();
    expect(el).toBeInstanceOf(HTMLAudioElement);
    expect(Object.getPrototypeOf(el)).toBe(Audio.prototype);
    // Pre-existing properties untouched — the decoration is construction-only:
    expect(typeof el.addEventListener).toBe('function');
    expect(el.paused).toBe(true);
  });

  it('play sets the live flag; pause, ended and emptied clear it', () => {
    teardown = installMediaActivityProbe();
    const el = new Audio();

    el.dispatchEvent(new Event('play'));
    expect(hasActiveAudioPlayback()).toBe(true);

    el.dispatchEvent(new Event('pause'));
    expect(hasActiveAudioPlayback()).toBe(false);

    el.dispatchEvent(new Event('playing'));
    expect(hasActiveAudioPlayback()).toBe(true);

    el.dispatchEvent(new Event('ended'));
    expect(hasActiveAudioPlayback()).toBe(false);

    el.dispatchEvent(new Event('play'));
    el.dispatchEvent(new Event('emptied'));
    expect(hasActiveAudioPlayback()).toBe(false);
  });

  it('two elements, one playing, is playback; stopping the live one ends it', () => {
    teardown = installMediaActivityProbe();
    const a = new Audio();
    const b = new Audio();
    a.dispatchEvent(new Event('play'));
    expect(hasActiveAudioPlayback()).toBe(true);
    b.dispatchEvent(new Event('play'));
    a.dispatchEvent(new Event('pause'));
    expect(hasActiveAudioPlayback()).toBe(true);
    b.dispatchEvent(new Event('pause'));
    expect(hasActiveAudioPlayback()).toBe(false);
  });

  it('registration reclaims stale entries with no read in between (tizen-059)', () => {
    // Deterministic stand-in for GC: each registration gets a fake ref whose
    // deadness we flip by hand, and which counts its own deref calls so the
    // sweep-on-WRITE is observable without touching the read path.
    const NativeWeakRef = globalThis.WeakRef;
    interface FakeRef {
      derefCount: number;
      dead: boolean;
    }
    const seen: FakeRef[] = [];
    class StubWeakRef {
      private readonly meta: FakeRef;
      private readonly target: object;
      constructor(target: object) {
        this.meta = { derefCount: 0, dead: false };
        seen.push(this.meta);
        this.target = target;
      }
      deref(): object | undefined {
        this.meta.derefCount += 1;
        return this.meta.dead ? undefined : this.target;
      }
    }
    teardown = installMediaActivityProbe();
    try {
      globalThis.WeakRef = StubWeakRef as unknown as WeakRefConstructor;
      new Audio(); // entry 0
      seen[0].dead = true; // pretend the element was collected
      new Audio(); // entry 1: registering it must sweep entry 0
      // The stale ref was deref'd AT REGISTRATION — hasActiveAudioPlayback()
      // has not been called once yet, so only the write path can explain it.
      expect(seen[0].derefCount).toBe(1);
      // And it was REMOVED, not merely noticed: the first read must not
      // deref entry 0 again.
      expect(hasActiveAudioPlayback()).toBe(false);
      expect(seen[0].derefCount).toBe(1);
    } finally {
      globalThis.WeakRef = NativeWeakRef;
    }
  });

  it('teardown restores the native constructor and clears the registry', () => {
    const nativeAudio = globalThis.Audio;
    teardown = installMediaActivityProbe();
    expect(globalThis.Audio).not.toBe(nativeAudio);
    const el = new Audio();
    el.dispatchEvent(new Event('play'));
    expect(hasActiveAudioPlayback()).toBe(true);

    teardown();
    teardown = null;
    expect(globalThis.Audio).toBe(nativeAudio);
    expect(hasActiveAudioPlayback()).toBe(false);

    // Post-teardown construction is invisible (undecorated path):
    const late = new Audio();
    late.dispatchEvent(new Event('play'));
    expect(hasActiveAudioPlayback()).toBe(false);
  });

  it('install is idempotent; the second teardown is a no-op (boot never double-mounts)', () => {
    const first = installMediaActivityProbe();
    const decorated = globalThis.Audio;
    const second = installMediaActivityProbe();
    expect(globalThis.Audio).toBe(decorated);
    second(); // documented no-op
    expect(globalThis.Audio).toBe(decorated);
    first();
  });

  it('RETIREMENT WATCH: the vendored music chunk still constructs global `new Audio(`', () => {
    // If a ui re-pin changes the construction site, the probe is blind and
    // must be re-derived — this pin turns that from a silent regression into
    // a red test with a pointer (mediaActivity.ts header + the divergence
    // ledger row).
    const assets = readdirSync(path.join(REPO, 'package', 'assets'));
    const musicChunks = assets.filter((f) => /^Music.*\.js$/.test(f));
    expect(musicChunks.length, 'expected a vendored Music* page chunk in package/assets').toBeGreaterThan(0);
    // 2026-11-11 vite 8 wave: rolldown's chunking moved the vendored audio
    // factory OUT of the Music* page chunk into the entry chunk. The probe
    // law is the CONSTRUCTION (global `new Audio`), not its chunk address —
    // summed across all assets; the Music* presence assert above still
    // catches the page itself disappearing.
    const total = assets
      .filter((f) => f.endsWith('.js'))
      .reduce((acc, f) => {
        const source = readFileSync(path.join(REPO, 'package', 'assets', f), 'utf8');
        // `new Audio` — the minifier may drop the parens (verified: the vendored
        // factory reads `let a=new Audio;return …`). Match the construction, not
        // one spelling of it.
        return acc + (source.match(/\bnew\s+Audio\b/g) ?? []).length;
      }, 0);
    expect(total, 'probe premise: ui music builds audio via global new Audio(').toBeGreaterThan(0);
  });
});
