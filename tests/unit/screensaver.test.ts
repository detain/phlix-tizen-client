/**
 * screensaver.test — S523 AD-21, the pure idle-policy decision table.
 *
 * AC-3 pins the full matrix (idle × playing × paused × key-reset × boundary)
 * with plain numbers — no DOM, no timers — plus the parse-don't-validate
 * storage override. The overlay half is mounted-tested in
 * ScreenSaverOverlay.test.ts; the privilege verdict (AC-1) is manifest-pinned
 * there too (zero config.xml change is additionally proven by the untouched
 * git diff of app/ + package/config.xml in the PR).
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect } from 'vitest';
import {
  IDLE_BODY_CLASS,
  IDLE_TIMEOUT_KEY,
  IDLE_TIMEOUT_MS,
  resolveIdleTimeoutMs,
  shouldEngageScreenSaver,
} from '@/screensaver';

describe('resolveIdleTimeoutMs — parse, do not validate (Law 2)', () => {
  it('absent key → the 180 s jellyfin-convention default', () => {
    expect(resolveIdleTimeoutMs({ getItem: () => null })).toBe(IDLE_TIMEOUT_MS);
    expect(IDLE_TIMEOUT_MS).toBe(180_000);
  });

  it('positive integer override wins', () => {
    const storage = { getItem: (k: string) => (k === IDLE_TIMEOUT_KEY ? '30000' : null) };
    expect(resolveIdleTimeoutMs(storage)).toBe(30_000);
  });

  it('garbage / empty / fractional / negative all fall back to the default', () => {
    // S-tizen-29 (phlix-tizen-038): the old list also carried '0' as fallback
    // garbage; zero is now the EXPLICIT Never posture — pinned below. Every
    // other non-positive spelling (negatives, fractions, junk) still decays
    // to the default: Never is chosen, never an accident.
    for (const raw of ['', 'abc', '-5', '2.5', 'NaN', 'Infinity', '  ', '12x']) {
      const storage = { getItem: (k: string) => (k === IDLE_TIMEOUT_KEY ? raw : null) };
      expect(resolveIdleTimeoutMs(storage), `raw ${JSON.stringify(raw)}`).toBe(IDLE_TIMEOUT_MS);
    }
  });
});

describe('shouldEngageScreenSaver — the WHOLE policy, pinned (AC-3 decision table)', () => {
  const T0 = 1_000_000;

  it('NOT playing + window NOT elapsed → stays off', () => {
    expect(
      shouldEngageScreenSaver({ now: T0 + 179_999, lastActivityAt: T0, timeoutMs: 180_000, isPlaying: false }),
    ).toBe(false);
  });

  it('NOT playing + window fully elapsed → engages (>= boundary)', () => {
    expect(
      shouldEngageScreenSaver({ now: T0 + 180_000, lastActivityAt: T0, timeoutMs: 180_000, isPlaying: false }),
    ).toBe(true);
  });

  it('PLAYING + window long elapsed → NEVER engages (playback veto)', () => {
    expect(
      shouldEngageScreenSaver({ now: T0 + 10 * 60_000, lastActivityAt: T0, timeoutMs: 180_000, isPlaying: true }),
    ).toBe(false);
  });

  it('PAUSED (isPlaying false) + window elapsed → engages (browse/pause is eligible)', () => {
    expect(
      shouldEngageScreenSaver({ now: T0 + 200_000, lastActivityAt: T0, timeoutMs: 180_000, isPlaying: false }),
    ).toBe(true);
  });

  it('key reset (lastActivityAt = now) → does not engage even past the old window', () => {
    // Idle for an hour, then a routed key stamps now; the next decision at
    // now + 1 s must be false — the window was re-armed by the key.
    expect(
      shouldEngageScreenSaver({ now: T0 + 3_600_001, lastActivityAt: T0 + 3_600_000, timeoutMs: 180_000, isPlaying: false }),
    ).toBe(false);
  });

  it('custom shorter window is honored by the same function', () => {
    expect(
      shouldEngageScreenSaver({ now: T0 + 5_000, lastActivityAt: T0, timeoutMs: 5_000, isPlaying: false }),
    ).toBe(true);
  });
});

describe('policy constants (ritual pins)', () => {
  it('the body class is the jellyfin-convention `screensaver-active`', () => {
    expect(IDLE_BODY_CLASS).toBe('screensaver-active');
  });
});

import {
  IDLE_TIMEOUT_KEY as KEY_S16,
  IDLE_TIMEOUT_PRESETS_MS,
  persistIdleTimeoutMs,
  resolveIdleTimeoutMs as resolveS16,
  stepIdleTimeoutMs,
} from '../../src/screensaver';

describe('TIZ-S16 idle duration settings helpers', () => {
  it('persist round-trips through the parse floor', () => {
    const m = new Map<string, string>();
    const st = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(persistIdleTimeoutMs(st, 300_000)).toBe(true);
    expect(m.get(KEY_S16)).toBe('300000');
    expect(resolveS16(st)).toBe(300_000);
  });
  it('refuses every other non-positive or fractional value and survives throwing storage', () => {
    const st = { setItem: () => { throw new Error('denied'); } };
    // S-tizen-29 reversed the law for EXACTLY 0 (the explicit Never
    // posture — see the S-tizen-29 describes below): a throwing storage
    // still refuses every write, Never included, reporting false instead
    // of crashing the Settings row.
    expect(persistIdleTimeoutMs(st, -5)).toBe(false);
    expect(persistIdleTimeoutMs(st, 1.5)).toBe(false);
    expect(persistIdleTimeoutMs(st, 60_000)).toBe(false);
    expect(persistIdleTimeoutMs(st, 0)).toBe(false);
  });
  it('steps through presets with wrap and snaps off-preset values', () => {
    const first = IDLE_TIMEOUT_PRESETS_MS[0] as number;
    const last = IDLE_TIMEOUT_PRESETS_MS[IDLE_TIMEOUT_PRESETS_MS.length - 1] as number;
    expect(stepIdleTimeoutMs(180_000, 1)).toBe(300_000);
    expect(stepIdleTimeoutMs(180_000, -1)).toBe(120_000);
    expect(stepIdleTimeoutMs(last, 1)).toBe(first);
    expect(stepIdleTimeoutMs(first, -1)).toBe(last);
    expect(stepIdleTimeoutMs(200_000, 1)).toBe(300_000);
    expect(stepIdleTimeoutMs(200_000, -1)).toBe(180_000);
    expect(stepIdleTimeoutMs(5, -1)).toBe(last);
  });
});

import {
  IDLE_TIMEOUT_MS as DEFAULT_S29,
  isScreensaverNever,
  onIdleWindowChange,
  persistIdleTimeoutMs as persistS29,
  resolveIdleTimeoutMs as resolveS29,
  SCREENSAVER_NEVER_MS,
  shouldEngageScreenSaver as shouldEngageS29,
} from '../../src/screensaver';

describe('S-tizen-29 — Never is an explicit posture, never an accident (phlix-tizen-038)', () => {
  it('the exact-zero storage spelling resolves to the Never posture', () => {
    for (const raw of ['0', '0.0', ' 0 ', '-0']) {
      const storage = { getItem: (k: string) => (k === IDLE_TIMEOUT_KEY ? raw : null) };
      expect(resolveS29(storage), `raw ${JSON.stringify(raw)}`).toBe(SCREENSAVER_NEVER_MS);
      expect(isScreensaverNever(resolveS29(storage))).toBe(true);
    }
  });

  it('Never is NEVER a fallback: absent / blank / garbage stay on the default', () => {
    expect(SCREENSAVER_NEVER_MS).not.toBe(DEFAULT_S29);
    expect(isScreensaverNever(DEFAULT_S29)).toBe(false);
    expect(resolveS29({ getItem: () => null })).not.toBe(SCREENSAVER_NEVER_MS);
    for (const raw of ['', '  ', 'abc', '-5', '2.5', 'NaN', 'Infinity', '12x']) {
      const storage = { getItem: (k: string) => (k === IDLE_TIMEOUT_KEY ? raw : null) };
      expect(resolveS29(storage), `raw ${JSON.stringify(raw)}`).toBe(DEFAULT_S29);
    }
  });

  it('the persister round-trips Never through the same slot', () => {
    const m = new Map<string, string>();
    const st = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(persistS29(st, SCREENSAVER_NEVER_MS)).toBe(true);
    expect(m.get(IDLE_TIMEOUT_KEY)).toBe('0');
    expect(resolveS29(st)).toBe(SCREENSAVER_NEVER_MS);
  });

  it('the presets stay strictly positive — Never is not a row ladder rung', () => {
    for (const preset of IDLE_TIMEOUT_PRESETS_MS) {
      expect(preset > 0).toBe(true);
    }
  });

  it('the pure policy vetoes absolutely while Never, however long the idle', () => {
    expect(isScreensaverNever(SCREENSAVER_NEVER_MS)).toBe(true);
    expect(
      shouldEngageS29({ now: 4_000_000, lastActivityAt: 0, timeoutMs: SCREENSAVER_NEVER_MS, isPlaying: false }),
    ).toBe(false);
    // Same numbers with a real window engage — the veto is the posture, not the clock.
    expect(
      shouldEngageS29({ now: 4_000_000, lastActivityAt: 0, timeoutMs: DEFAULT_S29, isPlaying: false }),
    ).toBe(true);
  });
});

describe('S-tizen-29 — window updates are event-driven, not poll-read (phlix-tizen-061)', () => {
  it('a successful persist PUSHES the window; unsubscribe is honored', () => {
    const st = { setItem: () => undefined };
    const got: number[] = [];
    const off = onIdleWindowChange((ms) => got.push(ms));
    expect(persistS29(st, 120_000)).toBe(true);
    expect(got).toEqual([120_000]);
    off();
    expect(persistS29(st, 60_000)).toBe(true);
    expect(got).toEqual([120_000]);
    const off2 = onIdleWindowChange((ms) => got.push(ms));
    expect(persistS29(st, SCREENSAVER_NEVER_MS)).toBe(true);
    expect(got).toEqual([120_000, SCREENSAVER_NEVER_MS]);
    off2();
  });

  it('a throwing subscriber cannot turn a successful write into a reported failure', () => {
    const st = { setItem: () => undefined };
    const got: number[] = [];
    const offBad = onIdleWindowChange(() => {
      throw new Error('subscriber exploded');
    });
    const offGood = onIdleWindowChange((ms) => got.push(ms));
    expect(persistS29(st, 300_000)).toBe(true);
    expect(got).toEqual([300_000]);
    offBad();
    offGood();
  });

  it('a refused write notifies nothing', () => {
    const st = { setItem: () => undefined };
    const got: number[] = [];
    const off = onIdleWindowChange((ms) => got.push(ms));
    expect(persistS29(st, -5)).toBe(false);
    expect(persistS29(st, 2.5)).toBe(false);
    expect(got).toEqual([]);
    off();
  });
});
