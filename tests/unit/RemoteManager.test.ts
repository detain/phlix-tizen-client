import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import {
  RemoteManager,
  installRemoteManager,
  type ActionEvent,
  type KeyEvent
} from '@/remote/RemoteManager';

// The keyCode → action mapping is exercised via KeyMapping elsewhere; here we
// drive `onKeyDown` with a minimal fake event (jsdom does not reliably surface
// a synthesized `keyCode`) to assert the generic suppression hook. An absent
// `target` means "no typing target" — the S535 digit branch treats it like
// normal focus (which is exactly what the buffer pins below rely on).
function fakeKeyEvent(keyCode: number, target?: EventTarget, repeat?: boolean): KeyboardEvent {
  return {
    keyCode,
    target,
    ...(repeat === undefined ? {} : { repeat }),
    preventDefault: vi.fn(),
    stopImmediatePropagation: vi.fn()
  } as unknown as KeyboardEvent;
}

describe('RemoteManager.suppressPropagation', () => {
  let rm: RemoteManager;

  beforeEach(() => {
    rm = new RemoteManager();
  });
  afterEach(() => {
    rm.destroy();
  });

  it('stops propagation when the guard returns true for the mapped key', () => {
    rm.suppressPropagation = (key) => key === 'DOWN';
    const e = fakeKeyEvent(40); // 40 → DOWN
    rm.onKeyDown(e);
    expect(e.stopImmediatePropagation).toHaveBeenCalledTimes(1);
  });

  it('does not stop propagation when the guard returns false', () => {
    rm.suppressPropagation = () => false;
    const e = fakeKeyEvent(40);
    rm.onKeyDown(e);
    expect(e.stopImmediatePropagation).not.toHaveBeenCalled();
  });

  it('does not stop propagation when no guard is set (default)', () => {
    const e = fakeKeyEvent(40);
    rm.onKeyDown(e);
    expect(e.stopImmediatePropagation).not.toHaveBeenCalled();
  });

  it('passes the resolved action name to the guard', () => {
    const guard = vi.fn(() => false);
    rm.suppressPropagation = guard;
    rm.onKeyDown(fakeKeyEvent(40));
    expect(guard).toHaveBeenCalledWith('DOWN', expect.anything());
  });

  it('leaves other keys unaffected while suppressing the nav keys', () => {
    rm.suppressPropagation = (key) => key === 'UP' || key === 'DOWN';
    const down = fakeKeyEvent(40); // DOWN → suppressed
    const play = fakeKeyEvent(415); // PLAY → not suppressed
    rm.onKeyDown(down);
    rm.onKeyDown(play);
    expect(down.stopImmediatePropagation).toHaveBeenCalledTimes(1);
    expect(play.stopImmediatePropagation).not.toHaveBeenCalled();
  });
});

describe('RemoteManager event system', () => {
  let rm: RemoteManager;

  beforeEach(() => {
    rm = new RemoteManager();
  });
  afterEach(() => {
    rm.destroy();
  });

  it('on() registers a listener and returns an unsubscribe function', () => {
    const handler = vi.fn();
    const unsubscribe = rm.on('action', handler);
    expect(typeof unsubscribe).toBe('function');
  });

  it('off() removes a registered listener', () => {
    const handler = vi.fn();
    rm.on('action', handler);
    rm.off('action', handler);
    rm.emit('action', { key: 'PLAY' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('emits action events to registered handlers', () => {
    const handler = vi.fn();
    rm.on('action', handler);
    rm.emit('action', { key: 'PLAY' });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ key: 'PLAY' });
  });

  it('emits keydown events with keyCode and mappedKey', () => {
    const handler = vi.fn();
    rm.on('keydown', handler);
    rm.emit('keydown', { keyCode: 415, mappedKey: 'PLAY' });
    expect(handler).toHaveBeenCalledWith({ keyCode: 415, mappedKey: 'PLAY' });
  });

  it('emits keyup events with keyCode and mappedKey', () => {
    const handler = vi.fn();
    rm.on('keyup', handler);
    rm.emit('keyup', { keyCode: 415, mappedKey: 'PLAY' });
    expect(handler).toHaveBeenCalledWith({ keyCode: 415, mappedKey: 'PLAY' });
  });

  it('off() is safe when no listeners are registered', () => {
    const handler = vi.fn();
    expect(() => rm.off('action', handler)).not.toThrow();
  });

  it('emit() is safe when no listeners are registered', () => {
    expect(() => rm.emit('action', { key: 'PLAY' })).not.toThrow();
    expect(() => rm.emit('keydown', { keyCode: 415, mappedKey: 'PLAY' })).not.toThrow();
    expect(() => rm.emit('keyup', { keyCode: 415, mappedKey: 'PLAY' })).not.toThrow();
  });

  it('multiple handlers are called in order of registration', () => {
    const callOrder: string[] = [];
    rm.on('action', () => callOrder.push('first'));
    rm.on('action', () => callOrder.push('second'));
    rm.on('action', () => callOrder.push('third'));
    rm.emit('action', { key: 'PLAY' });
    expect(callOrder).toEqual(['first', 'second', 'third']);
  });

  it('unsubscribe removes only the specific handler', () => {
    const handler1 = vi.fn();
    const handler2 = vi.fn();
    const unsubscribe1 = rm.on('action', handler1);
    rm.on('action', handler2);
    unsubscribe1();
    rm.emit('action', { key: 'PLAY' });
    expect(handler1).not.toHaveBeenCalled();
    expect(handler2).toHaveBeenCalledTimes(1);
  });

  it('onAction is a convenience wrapper for on("action", callback)', () => {
    const handler = vi.fn();
    rm.onAction(handler);
    rm.emit('action', { key: 'PLAY' });
    expect(handler).toHaveBeenCalledWith({ key: 'PLAY' });
  });
});

describe('RemoteManager key handling', () => {
  let rm: RemoteManager;

  beforeEach(() => {
    rm = new RemoteManager();
  });
  afterEach(() => {
    rm.destroy();
  });

  it('does not process events when disabled', () => {
    rm.setEnabled(false);
    const handler = vi.fn();
    rm.on('action', handler);
    rm.onKeyDown(fakeKeyEvent(415)); // PLAY
    expect(handler).not.toHaveBeenCalled();
  });

  it('does not emit keydown/keyup when disabled', () => {
    rm.setEnabled(false);
    const keydownHandler = vi.fn();
    const keyupHandler = vi.fn();
    rm.on('keydown', keydownHandler);
    rm.on('keyup', keyupHandler);
    rm.onKeyDown(fakeKeyEvent(40));
    rm.onKeyUp(fakeKeyEvent(40));
    expect(keydownHandler).not.toHaveBeenCalled();
    expect(keyupHandler).not.toHaveBeenCalled();
  });

  it('calls preventDefault for the held-repeat seek keys (FF/REW) - three times (repeatable + immediate + handled)', () => {
    // M-TIZEN-09: FF/REW are immediate AND repeatable now — the branch hits
    // stack up: repeatable arm (timer), immediate arm (tap emit), handled arm.
    const ffEvent = fakeKeyEvent(417); // FAST_FORWARD
    rm.onKeyDown(ffEvent);
    expect(ffEvent.preventDefault).toHaveBeenCalledTimes(3);

    const rewEvent = fakeKeyEvent(412); // REWIND
    rm.onKeyDown(rewEvent);
    expect(rewEvent.preventDefault).toHaveBeenCalledTimes(3);
  });

  it('calls preventDefault for immediate keys (PLAY/PAUSE/STOP/BACK/HOME) - twice (immediate + handled)', () => {
    for (const keyCode of [415, 413, 19, 10009, 36]) {
      const e = fakeKeyEvent(keyCode);
      rm.onKeyDown(e);
      // Called once for immediate (line 93) and once for handled (line 100)
      expect(e.preventDefault).toHaveBeenCalledTimes(2);
    }
  });

  it('calls preventDefault for the M-TIZEN-09 taps (NEXT/VOLUME) - twice (immediate + handled)', () => {
    // Volume/NEXT left the repeatable set (no repeat timer arm) and joined
    // immediate: exactly the two preventDefault hits every discrete tap gets.
    for (const keyCode of [425, 1028, 1029]) {
      const e = fakeKeyEvent(keyCode);
      rm.onKeyDown(e);
      expect(e.preventDefault).toHaveBeenCalledTimes(2);
    }
  });

  it('does not call preventDefault for unhandled keys (arrows/ENTER/retired codes)', () => {
    // M-TIZEN-09: RETIRED codes (403 RED, 10282 MENU, 79 OPTIONS) now resolve
    // to UNKNOWN_* and pass through unhandled — the honest system behavior
    // the review's cure demands (was: swallowed + a caption toast).
    for (const keyCode of [37, 38, 39, 40, 13, 403, 10282, 79]) {
      const e = fakeKeyEvent(keyCode);
      rm.onKeyDown(e);
      expect(e.preventDefault).not.toHaveBeenCalled();
    }
  });

  it('stops key repeat timer when disabled', () => {
    rm.setEnabled(false);
    // Should not throw even if there was an active repeat
    expect(() => rm.setEnabled(false)).not.toThrow();
  });
});

describe('RemoteManager key repeat', () => {
  // Note: These tests use vi.useFakeTimers to control async timer behavior.
  // The timers must be set up BEFORE the RemoteManager instance is created.

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('emits action immediately for immediate keys (PLAY)', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    rm.onKeyDown(fakeKeyEvent(415)); // PLAY (immediate key)
    expect(handler).toHaveBeenCalledWith({ key: 'PLAY' });
    rm.destroy();
  });

  it('FAST_FORWARD/REWIND tap EMITS ONE non-repeat action on keydown (M-TIZEN-09)', () => {
    // Parent law (the bug): repeatable-only ⇒ a single press emitted nothing
    // (the review's "single-tap is dead"). New law: the press itself steps —
    // the bridge's designed ±10 s arm finally has an emitter on the key path.
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    rm.onKeyDown(fakeKeyEvent(417)); // FAST_FORWARD
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ key: 'FAST_FORWARD' }); // no repeat stamp
    handler.mockClear();
    rm.onKeyDown(fakeKeyEvent(412)); // REWIND
    expect(handler).toHaveBeenCalledWith({ key: 'REWIND' });
    rm.destroy();
  });

  it('a tap (keydown + keyup inside the delay) emits EXACTLY ONE step — no hold action', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    rm.onKeyDown(fakeKeyEvent(417));
    vi.advanceTimersByTime(300); // < keyRepeatDelay (500)
    rm.onKeyUp(fakeKeyEvent(417));
    vi.advanceTimersByTime(2000);
    expect(handler.mock.calls.map((c) => c[0])).toEqual([{ key: 'FAST_FORWARD' }]);
    rm.destroy();
  });

  it('NEXT/VOLUME_UP/VOLUME_DOWN/MUTE emit immediately (M-TIZEN-09 taps)', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    for (const keyCode of [425, 1028, 1029, 1025]) {
      rm.onKeyDown(fakeKeyEvent(keyCode));
    }
    vi.advanceTimersByTime(3000); // nothing extra from any repeat machinery
    expect(handler.mock.calls.map((c) => c[0])).toEqual([
      { key: 'NEXT' },
      { key: 'VOLUME_UP' },
      { key: 'VOLUME_DOWN' },
      { key: 'MUTE' }
    ]);
    rm.destroy();
  });

  it('RETIRED vocabulary emits nothing and is not preventDefaulted (dead keys absent)', () => {
    // 424 PREVIOUS / 403 RED / 10282 MENU / 79 OPTIONS were removed from the
    // KEY_MAP (dead mapping = lie in code). The codes resolve to UNKNOWN_*
    // and pass through exactly like the arrows do.
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    for (const keyCode of [424, 403, 10282, 79]) {
      const e = fakeKeyEvent(keyCode);
      rm.onKeyDown(e);
      expect(e.preventDefault).not.toHaveBeenCalled();
    }
    vi.advanceTimersByTime(3000);
    expect(handler).not.toHaveBeenCalled();
    rm.destroy();
  });

  it('schedules key repeat for the held seek keys - first step after delay plus interval', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    rm.onKeyDown(fakeKeyEvent(417)); // FAST_FORWARD — tap step fires immediately…
    expect(handler).toHaveBeenCalledTimes(1);

    // …the HOLD cadence (M-TIZEN-09): keyRepeatDelay 500 + interval 500 ⇒
    // first repeat at 1000 ms. Parent was 500+100: a 30 s step every 100 ms
    // (≈300× timeline) — the review's "hold is a teleport". Throttled to 2
    // steps/s ≈ 60×, still relative seekBy deltas, never a target jump.
    vi.advanceTimersByTime(900);
    expect(handler).toHaveBeenCalledTimes(1); // not yet — pin against the old 600 ms cadence
    vi.advanceTimersByTime(150);
    expect(handler).toHaveBeenLastCalledWith({ key: 'FAST_FORWARD', repeat: true });
    rm.destroy();
  });

  it('stops key repeat on key up', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    rm.onKeyDown(fakeKeyEvent(417)); // FAST_FORWARD
    vi.advanceTimersByTime(1050); // past the first HOLD repeat
    rm.onKeyUp(fakeKeyEvent(417));
    const countBefore = handler.mock.calls.length;
    vi.advanceTimersByTime(1000); // more time
    const countAfter = handler.mock.calls.length;
    // No new calls after key up
    expect(countAfter).toBe(countBefore);
    rm.destroy();
  });

  it('continues repeating at intervals', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    rm.onKeyDown(fakeKeyEvent(417)); // FAST_FORWARD (tap)
    vi.advanceTimersByTime(1050); // first HOLD repeat

    const countAfterFirst = handler.mock.calls.length;
    vi.advanceTimersByTime(500); // past keyRepeatInterval (500 ms)
    const countAfterSecond = handler.mock.calls.length;
    expect(countAfterSecond).toBe(countAfterFirst + 1);
    // …and stays at that cadence — not the parent's 100 ms machine-gun.
    vi.advanceTimersByTime(1500);
    expect(handler.mock.calls.length).toBe(countAfterSecond + 3);
    rm.destroy();
  });
});

// M-TIZEN-26 (review tizen__gameux m2) — the immediate-action floor. The
// webview fires auto-repeat keydowns while a key is held; pre-cure EVERY one
// re-emitted the immediate action (a held key = an event storm) and the
// repeatable branch re-armed the hold delay every 30 ms (hold cadence
// unreachable). Fake timers fake Date.now, so the 250 ms floor is driven
// deterministically by advancing time.
describe('RemoteManager immediate-action floor (M-TIZEN-26)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a held FF burst of unflagged auto-repeats emits ONE tap step AND still reaches the HOLD cadence', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    rm.onKeyDown(fakeKeyEvent(417)); // FAST_FORWARD tap at t=0
    for (let i = 0; i < 7; i++) {
      vi.advanceTimersByTime(30); // t=30..210 — inside the 250 ms floor
      rm.onKeyDown(fakeKeyEvent(417));
    }
    // Mutation tooth: strip the floor and eight ±10 s tap steps fire here.
    expect(handler.mock.calls.map((c) => c[0])).toEqual([{ key: 'FAST_FORWARD' }]);
    // The hold timer armed by the FIRST press survived every suppressed
    // repeat (a re-arming branch would restart it at t=30..210): delay 500 +
    // interval 500 ⇒ the first HOLD step lands at exactly t=1000.
    vi.advanceTimersByTime(790); // t = 1000
    expect(handler).toHaveBeenLastCalledWith({ key: 'FAST_FORWARD', repeat: true });
    rm.destroy();
  });

  it('a NATIVE repeat-flagged keydown never emits even after the floor window passed', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    rm.onKeyDown(fakeKeyEvent(415)); // PLAY at t=0 — one emit
    vi.advanceTimersByTime(300); // past the 250 ms floor: a flag-less press WOULD emit
    const held = fakeKeyEvent(415, undefined, true); // auto-repeat, flag set
    rm.onKeyDown(held);
    expect(handler).toHaveBeenCalledTimes(1); // the flag alone suppresses
    // Handled semantics are UNCHANGED by suppression — still preventDefaulted
    // (immediate + handled branches): the webview must not type/scroll instead.
    expect(held.preventDefault).toHaveBeenCalledTimes(2);
    rm.destroy();
  });

  it('M2: the floor is PER FUNCTIONAL GROUP — play/pause wire aliases share one meter', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    // The physical "play/pause" click on a Samsung host can arrive as ANY of
    // 415/19/66/10252 — sometimes several for one press. Review M2: under the
    // old per-NAME metering all of these emitted (toggle flood). Grouped,
    // only the first press of the window emits, and it emits its TRUE name.
    rm.onKeyDown(fakeKeyEvent(415)); // PLAY at t=0 — emits
    rm.onKeyDown(fakeKeyEvent(19)); // PAUSE at t=0 — same operation, floored
    rm.onKeyDown(fakeKeyEvent(66)); // PLAY_PAUSE at t=0 — floored
    rm.onKeyDown(fakeKeyEvent(10252)); // tvinputdevice PLAY_PAUSE — floored
    expect(handler.mock.calls.map((c) => c[0])).toEqual([{ key: 'PLAY' }]);
    rm.destroy();
  });

  it('a DIFFERENT operation inside 250 ms still emits — groups only collapse aliases', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    rm.onKeyDown(fakeKeyEvent(415)); // PLAY at t=0
    rm.onKeyDown(fakeKeyEvent(413)); // STOP at t=0 — its own meter, not floored
    expect(handler.mock.calls.map((c) => c[0])).toEqual([{ key: 'PLAY' }, { key: 'STOP' }]);
    rm.destroy();
  });

  it('the group meter lapses like a per-key one — a real second press registers across aliases', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    rm.onKeyDown(fakeKeyEvent(415)); // PLAY emits at t=0
    vi.advanceTimersByTime(260); // past the floor
    rm.onKeyDown(fakeKeyEvent(19)); // PAUSE — fresh press of the SAME operation
    expect(handler.mock.calls.map((c) => c[0])).toEqual([{ key: 'PLAY' }, { key: 'PAUSE' }]);
    rm.destroy();
  });

  it('a genuine mash past the floor window registers the next press', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    rm.onKeyDown(fakeKeyEvent(415)); // emit at t=0
    vi.advanceTimersByTime(260); // 260 > 250 floor — a real second press
    rm.onKeyDown(fakeKeyEvent(415));
    expect(handler).toHaveBeenCalledTimes(2);
    rm.destroy();
  });

  it('disabling clears the floor window: re-enabling starts fresh', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    rm.onKeyDown(fakeKeyEvent(415)); // emit at t=0
    rm.setEnabled(false);
    rm.setEnabled(true);
    rm.onKeyDown(fakeKeyEvent(415)); // t=0, but the window was cleared
    expect(handler).toHaveBeenCalledTimes(2);
    rm.destroy();
  });
});

describe('RemoteManager lifecycle', () => {
  it('init does not throw when document is undefined', () => {
    const rm = new RemoteManager();
    // Manually call init in an environment without document
    const originalDocument = globalThis.document;
    // @ts-expect-error - testing missing document
    delete globalThis.document;
    expect(() => rm.init()).not.toThrow();
    globalThis.document = originalDocument;
    rm.destroy();
  });

  it('destroy removes event listeners and clears state', () => {
    const rm = new RemoteManager();
    const actionHandler = vi.fn();
    const keydownHandler = vi.fn();
    rm.onAction(actionHandler);
    rm.on('keydown', keydownHandler);
    rm.destroy();
    // After destroy, emitting should not call handlers
    rm.emit('action', { key: 'PLAY' });
    rm.emit('keydown', { keyCode: 415, mappedKey: 'PLAY' });
    expect(actionHandler).not.toHaveBeenCalled();
    expect(keydownHandler).not.toHaveBeenCalled();
  });

  it('destroy is idempotent (safe to call multiple times)', () => {
    const rm = new RemoteManager();
    expect(() => {
      rm.destroy();
      rm.destroy();
      rm.destroy();
    }).not.toThrow();
  });
});

// S535 (AD-22) — the digit channel goes LIVE: the dead DIGIT_* passthrough is
// replaced by the shared digit-commit buffer. AC#2 pins: digits on normal focus
// yield ONE DIGIT_COMMIT action on the existing `action` channel (joined and
// single cases), while typing-target digits behave EXACTLY like the old
// passthrough (nothing but keydown — the "1984" law, zero preventDefault).
describe('RemoteManager digit-commit buffer (S535)', () => {
  let rm: RemoteManager;

  beforeEach(() => {
    vi.useFakeTimers();
    rm = new RemoteManager();
  });
  afterEach(() => {
    rm.destroy();
    vi.useRealTimers();
  });

  function actions(handler: ReturnType<typeof vi.fn>): Array<Record<string, unknown>> {
    return handler.mock.calls.map((call) => call[0] as Record<string, unknown>);
  }

  it('a lone digit on normal focus commits as ONE {key: DIGIT_COMMIT, value} action', () => {
    const handler = vi.fn();
    rm.on('action', handler);

    rm.onKeyDown(fakeKeyEvent(55)); // 55 → DIGIT_7 ('7')
    expect(handler).not.toHaveBeenCalled(); // buffered, not immediate

    vi.advanceTimersByTime(2000); // findings' 2 s window
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ key: 'DIGIT_COMMIT', value: '7' });
  });

  it('"1-2-3 fast" joins into a SINGLE commit — "1 2 3" slow would be three', () => {
    const handler = vi.fn();
    rm.on('action', handler);

    rm.onKeyDown(fakeKeyEvent(49)); // '1'
    rm.onKeyDown(fakeKeyEvent(50)); // '2'
    rm.onKeyDown(fakeKeyEvent(51)); // '3'
    vi.advanceTimersByTime(2000);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ key: 'DIGIT_COMMIT', value: '123' });

    // Slow entry: each digit arrives after the window → three separate commits.
    handler.mockClear();
    for (const keyCode of [49, 50, 51]) {
      rm.onKeyDown(fakeKeyEvent(keyCode));
      vi.advanceTimersByTime(2000);
    }
    expect(actions(handler)).toEqual([
      { key: 'DIGIT_COMMIT', value: '1' },
      { key: 'DIGIT_COMMIT', value: '2' },
      { key: 'DIGIT_COMMIT', value: '3' }
    ]);
  });

  it('keeps emitting keydown for digits and never preventDefaults them (passthrough preserved)', () => {
    const keydown = vi.fn();
    rm.on('keydown', keydown);

    const e = fakeKeyEvent(52); // DIGIT_4
    rm.onKeyDown(e);
    expect(keydown).toHaveBeenCalledWith({ keyCode: 52, mappedKey: 'DIGIT_4' });
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it('HARD LAW — typing-target digits stay byte-identical passthrough ("1984")', () => {
    const input = document.createElement('input');
    input.type = 'search';
    const handler = vi.fn();
    rm.on('action', handler);

    const events = [49, 50, 56, 52].map((keyCode) => {
      const e = fakeKeyEvent(keyCode, input); // 1, 9, 8, 4
      rm.onKeyDown(e);
      return e;
    });
    vi.advanceTimersByTime(10_000);

    expect(handler).not.toHaveBeenCalled(); // no buffer, no commit while typing
    for (const e of events) expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it('leaving the typing target resumes buffering: same instance, one buffer', () => {
    const input = document.createElement('input');
    const handler = vi.fn();
    rm.on('action', handler);

    rm.onKeyDown(fakeKeyEvent(49, input)); // typed — dropped like today
    rm.onKeyDown(fakeKeyEvent(53)); // normal focus — buffered
    vi.advanceTimersByTime(2000);
    expect(actions(handler)).toEqual([{ key: 'DIGIT_COMMIT', value: '5' }]);
  });

  it('refuses AUTO-REPEAT keydowns on the digit lane — a held key queues one press (review m1)', () => {
    const handler = vi.fn();
    rm.on('action', handler);

    rm.onKeyDown(fakeKeyEvent(53)); // DIGIT_5, first press
    for (let i = 0; i < 30; i++) {
      rm.onKeyDown(fakeKeyEvent(53, undefined, true)); // the host's held-key flood
    }
    vi.advanceTimersByTime(2000);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(actions(handler)).toEqual([{ key: 'DIGIT_COMMIT', value: '5' }]);
  });

  it('pressDigit is the shared entry voice numerics use — same buffer, same commit', () => {
    const handler = vi.fn();
    rm.on('action', handler);

    // Voice seam hands over DIGIT_* action names (S531 → S535 same-handler wiring).
    rm.pressDigit('DIGIT_6');
    rm.pressDigit('DIGIT_5');
    // Key-routed digit joins with the voice digits — ONE queue proves it: the
    // very same buffer instance drains '65' plus the key's '4' as ONE commit.
    rm.onKeyDown(fakeKeyEvent(52)); // DIGIT_4
    vi.advanceTimersByTime(2000);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ key: 'DIGIT_COMMIT', value: '654' });
  });

  it('pressDigit refuses non-digit action names without touching the queue', () => {
    const handler = vi.fn();
    rm.on('action', handler);

    rm.pressDigit('PLAY');
    rm.pressDigit('DIGIT_COMMIT');
    rm.pressDigit('UNKNOWN_9');
    vi.advanceTimersByTime(5000);
    expect(handler).not.toHaveBeenCalled();
  });

  it('disabling drops a pending burst WITHOUT emitting (same posture as key repeat)', () => {
    const handler = vi.fn();
    rm.on('action', handler);

    rm.onKeyDown(fakeKeyEvent(49));
    rm.setEnabled(false);
    vi.advanceTimersByTime(5000);
    expect(handler).not.toHaveBeenCalled();

    rm.setEnabled(true);
    rm.onKeyDown(fakeKeyEvent(50));
    vi.advanceTimersByTime(2000);
    expect(actions(handler)).toEqual([{ key: 'DIGIT_COMMIT', value: '2' }]);
  });

  it('destroy drops a pending burst WITHOUT a ghost commit', () => {
    const handler = vi.fn();
    rm.on('action', handler);

    rm.onKeyDown(fakeKeyEvent(57));
    rm.destroy();
    vi.advanceTimersByTime(5000);
    expect(handler).not.toHaveBeenCalled();
  });

  it('keyup of a digit changes nothing — the one-shot still drains the burst', () => {
    const handler = vi.fn();
    rm.on('action', handler);

    rm.onKeyDown(fakeKeyEvent(49));
    rm.onKeyUp(fakeKeyEvent(49));
    rm.onKeyDown(fakeKeyEvent(50));
    rm.onKeyUp(fakeKeyEvent(50));
    vi.advanceTimersByTime(2000);
    expect(actions(handler)).toEqual([{ key: 'DIGIT_COMMIT', value: '12' }]);
  });

  // TIZ-S17: no per-press echo. Digits only ever surface as the single
  // silent DIGIT_COMMIT drain; there is no 'digit' observation channel.
  it('accepted digits emit nothing per press — only the one drain commit', () => {
    const action = vi.fn();
    rm.on('action', action);

    rm.onKeyDown(fakeKeyEvent(49));
    rm.onKeyDown(fakeKeyEvent(50));
    rm.pressDigit('DIGIT_7');
    expect(action).not.toHaveBeenCalled();

    vi.advanceTimersByTime(2000);
    expect(actions(action)).toEqual([{ key: 'DIGIT_COMMIT', value: '127' }]);
  });

  it('refused digits queue nothing (typing target / auto-repeat / non-digit)', () => {
    const input = document.createElement('input');
    input.type = 'search';
    const action = vi.fn();
    rm.on('action', action);

    rm.onKeyDown(fakeKeyEvent(49, input));
    rm.onKeyDown(fakeKeyEvent(50, undefined, true));
    rm.pressDigit('PLAY');
    vi.advanceTimersByTime(2000);

    expect(action).not.toHaveBeenCalled();
  });
});

// S-tizen-11 (finding phlix-tizen-013) — the typing-target gate on the
// immediate-action lane. The digit branch has carried this law since S535
// ("1984"); the immediate lane did not, so keyCode 66 ('B' → PLAY_PAUSE)
// arriving while a search/server-URL/PIN field held focus TOGGLED PLAYBACK and
// swallowed the keystroke. The gate is keyed by character-collision CODE
// (KeyMapping.isCharacterCollisionCode), never by action name: every other
// immediate key must keep firing while typing — a remote PLAY or VOLUME press
// during a search is valid TV UX.
describe('RemoteManager immediate-lane typing-target gate (S-tizen-11)', () => {
  let rm: RemoteManager;

  beforeEach(() => {
    vi.useFakeTimers();
    rm = new RemoteManager();
  });
  afterEach(() => {
    rm.destroy();
    vi.useRealTimers();
  });

  function typingInput(): HTMLInputElement {
    const input = document.createElement('input');
    input.type = 'search';
    return input;
  }

  it('HARD LAW — typing-target 66 is byte-identical passthrough: no action, no preventDefault', () => {
    const handler = vi.fn();
    rm.on('action', handler);
    const e = fakeKeyEvent(66, typingInput());
    rm.onKeyDown(e);
    expect(handler).not.toHaveBeenCalled();
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it('the raw keydown observation still fires for a gated press (screensaver wake intact)', () => {
    const keydown = vi.fn();
    rm.on('keydown', keydown);
    rm.onKeyDown(fakeKeyEvent(66, typingInput()));
    expect(keydown).toHaveBeenCalledWith({ keyCode: 66, mappedKey: 'PLAY_PAUSE' });
  });

  it('66 with NO typing target still emits PLAY_PAUSE twice-preventDefaulted (adjudicated keep)', () => {
    const handler = vi.fn();
    rm.on('action', handler);
    const e = fakeKeyEvent(66);
    rm.onKeyDown(e);
    expect(handler).toHaveBeenCalledWith({ key: 'PLAY_PAUSE' });
    expect(e.preventDefault).toHaveBeenCalledTimes(2); // immediate + handled
  });

  it('a non-editable target does NOT trip the gate', () => {
    const handler = vi.fn();
    rm.on('action', handler);
    rm.onKeyDown(fakeKeyEvent(66, document.createElement('div')));
    expect(handler).toHaveBeenCalledWith({ key: 'PLAY_PAUSE' });
  });

  it('READONLY / DISABLED inputs are not typing targets — 66 fires there too', () => {
    const handler = vi.fn();
    rm.on('action', handler);
    for (const attr of ['readonly', 'disabled'] as const) {
      const input = typingInput();
      input.setAttribute(attr, '');
      rm.onKeyDown(fakeKeyEvent(66, input));
      vi.advanceTimersByTime(300); // clear the M-TIZEN-26 floor for the next press
    }
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('the gate is keyed by CODE not NAME: 10252 PLAY_PAUSE fires while typing', () => {
    const handler = vi.fn();
    rm.on('action', handler);
    rm.onKeyDown(fakeKeyEvent(10252, typingInput()));
    expect(handler).toHaveBeenCalledWith({ key: 'PLAY_PAUSE' });
  });

  it('non-collision immediate keys keep firing while typing (surgical guard)', () => {
    const handler = vi.fn();
    rm.on('action', handler);
    const input = typingInput();
    for (const [keyCode, key] of [
      [415, 'PLAY'],
      [10009, 'BACK'],
      [1028, 'VOLUME_UP']
    ] as const) {
      const e = fakeKeyEvent(keyCode, input);
      rm.onKeyDown(e);
      expect(handler).toHaveBeenLastCalledWith({ key });
      expect(e.preventDefault).toHaveBeenCalledTimes(2);
    }
  });

  it('a gated press never opens a floor window: the first ungated press after it emits', () => {
    // If the skipped 66 stamped lastImmediateAt, the real press 50 ms later
    // would be floored inside 250 ms — the ledger must only see EMITS.
    const handler = vi.fn();
    rm.on('action', handler);
    rm.onKeyDown(fakeKeyEvent(66, typingInput())); // gated at t=0
    vi.advanceTimersByTime(50);
    rm.onKeyDown(fakeKeyEvent(66)); // normal focus — must emit
    expect(handler.mock.calls.map((c) => c[0])).toEqual([{ key: 'PLAY_PAUSE' }]);
  });

  it('the host suppressPropagation guard is not consulted for a gated press', () => {
    const guard = vi.fn(() => true);
    rm.suppressPropagation = guard;
    const e = fakeKeyEvent(66, typingInput());
    rm.onKeyDown(e);
    expect(guard).not.toHaveBeenCalled();
    expect(e.stopImmediatePropagation).not.toHaveBeenCalled();
  });

  it('leaving the typing target resumes toggling on the SAME instance', () => {
    const handler = vi.fn();
    rm.on('action', handler);
    rm.onKeyDown(fakeKeyEvent(66, typingInput())); // typed 'b' — the field's
    const e = fakeKeyEvent(66); // focus back on the app surface
    rm.onKeyDown(e);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(e.preventDefault).toHaveBeenCalled();
  });
});

// S-tizen-32 (finding phlix-tizen-041) — the keyup repeat gate. Parent law:
// ANY keyup called stopKeyRepeat(), so a volume tap / partner-remote noise /
// OSK dismissal landing while the viewer holds an accelerator killed the
// hold-seek mid-sweep. New law: only a release of the repeating key's own
// floor group tears the cadence down; every unrelated keyup still emits the
// `keyup` observation and leaves the accelerator running.
describe('RemoteManager keyup repeat gate (S-tizen-32)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Press-hold FF past the tap and the 500 ms delay INTO the HOLD cadence. */
  function holdFastForward(rm: RemoteManager, handler: Mock): void {
    rm.onAction(handler);
    rm.onKeyDown(fakeKeyEvent(417)); // FAST_FORWARD tap at t=0
    vi.advanceTimersByTime(1000); // delay 500 + interval 500 => first HOLD step
    expect(handler).toHaveBeenLastCalledWith({ key: 'FAST_FORWARD', repeat: true });
  }

  it('a hold-seek KEEPS its cadence through an unrelated keyup (volume tap)', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    holdFastForward(rm, handler);
    const before = handler.mock.calls.length;
    rm.onKeyUp(fakeKeyEvent(1028)); // VOLUME_UP release — not the held key
    vi.advanceTimersByTime(1500); // three more HOLD steps must still land
    expect(handler.mock.calls.length).toBe(before + 3);
    rm.destroy();
  });

  it('a hold-seek KEEPS its cadence through an unmapped keyup (partner-remote noise)', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    holdFastForward(rm, handler);
    const before = handler.mock.calls.length;
    rm.onKeyUp(fakeKeyEvent(403)); // retired RED → UNKNOWN_403, matches nothing
    vi.advanceTimersByTime(500);
    expect(handler.mock.calls.length).toBe(before + 1); // cadence still ticking
    expect(handler).toHaveBeenLastCalledWith({ key: 'FAST_FORWARD', repeat: true });
    rm.destroy();
  });

  it('the OTHER accelerator does not tear down a held FF (per-key ownership)', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    holdFastForward(rm, handler);
    const before = handler.mock.calls.length;
    rm.onKeyUp(fakeKeyEvent(412)); // REWIND release while FAST_FORWARD is held
    vi.advanceTimersByTime(1000);
    expect(handler.mock.calls.length).toBe(before + 2); // FF sweep uninterrupted
    rm.destroy();
  });

  it('keyup of the repeating key itself STILL stops the cadence (gate kept honest)', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    holdFastForward(rm, handler);
    const before = handler.mock.calls.length;
    rm.onKeyUp(fakeKeyEvent(417));
    vi.advanceTimersByTime(2000);
    expect(handler.mock.calls.length).toBe(before);
    rm.destroy();
  });

  it('a release of the held key inside the hold DELAY window cancels the pending cadence', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    rm.onKeyDown(fakeKeyEvent(412)); // REWIND tap at t=0
    vi.advanceTimersByTime(300); // inside keyRepeatDelay (500)
    rm.onKeyUp(fakeKeyEvent(412));
    vi.advanceTimersByTime(2000);
    expect(handler.mock.calls.map((c) => c[0])).toEqual([{ key: 'REWIND' }]);
    rm.destroy();
  });

  it('an UNRELATED release inside the hold DELAY window still lets the cadence start', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    rm.onKeyDown(fakeKeyEvent(417)); // FAST_FORWARD tap at t=0
    vi.advanceTimersByTime(300);
    rm.onKeyUp(fakeKeyEvent(415)); // PLAY release — under the old law the hold DIED here
    vi.advanceTimersByTime(700); // t=1000 — the first HOLD step must land
    expect(handler).toHaveBeenLastCalledWith({ key: 'FAST_FORWARD', repeat: true });
    rm.destroy();
  });

  it('unrelated keyups still emit the keyup observation (event surface intact)', () => {
    const rm = new RemoteManager();
    const keyup = vi.fn();
    rm.on('keyup', keyup);
    rm.onKeyUp(fakeKeyEvent(1028));
    expect(keyup).toHaveBeenCalledWith({ keyCode: 1028, mappedKey: 'VOLUME_UP' });
    rm.destroy();
  });

  it('the public startKeyRepeat seam is owner-stamped too — direct arms honor the gate', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    rm.onAction(handler);
    rm.startKeyRepeat('FAST_FORWARD'); // direct arm (voice/test seam), no keydown
    vi.advanceTimersByTime(500);
    expect(handler).toHaveBeenLastCalledWith({ key: 'FAST_FORWARD', repeat: true });
    const before = handler.mock.calls.length;
    rm.onKeyUp(fakeKeyEvent(1028)); // unrelated release — cadence lives
    vi.advanceTimersByTime(500);
    expect(handler.mock.calls.length).toBe(before + 1);
    rm.onKeyUp(fakeKeyEvent(417)); // the owner's release — and only this — stops it
    vi.advanceTimersByTime(2000);
    expect(handler.mock.calls.length).toBe(before + 1);
    rm.destroy();
  });

  it('disable/destroy still tear the cadence down (teardown lives outside the gate)', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    holdFastForward(rm, handler);
    rm.setEnabled(false);
    const afterDisable = handler.mock.calls.length;
    vi.advanceTimersByTime(2000);
    expect(handler.mock.calls.length).toBe(afterDisable);
    rm.destroy();

    const rm2 = new RemoteManager();
    const handler2 = vi.fn();
    holdFastForward(rm2, handler2);
    rm2.destroy();
    const afterDestroy = handler2.mock.calls.length;
    vi.advanceTimersByTime(2000);
    expect(handler2.mock.calls.length).toBe(afterDestroy);
    rm2.destroy();
  });

  it('a FRESH press of the same accelerator re-arms cleanly after the real release', () => {
    const rm = new RemoteManager();
    const handler = vi.fn();
    holdFastForward(rm, handler);
    const sweep = handler.mock.calls.length;
    rm.onKeyUp(fakeKeyEvent(1028)); // noise during the sweep — cadence must LIVE
    vi.advanceTimersByTime(500); // t=1500 — one more HOLD step lands
    expect(handler.mock.calls.length).toBe(sweep + 1);
    rm.onKeyUp(fakeKeyEvent(417)); // the real release ends it
    vi.advanceTimersByTime(300); // t=1800 — past the 250 ms immediate floor
    handler.mockClear();
    rm.onKeyDown(fakeKeyEvent(417)); // a new hold: tap step + cadence again
    vi.advanceTimersByTime(1000); // t=2800; tap at 1800, first HOLD at 1800+1000=2800
    expect(handler.mock.calls.map((c) => c[0])).toEqual([
      { key: 'FAST_FORWARD' },
      { key: 'FAST_FORWARD', repeat: true }
    ]);
    rm.destroy();
  });
});

// S-tizen-018 (findings tizen-023 / tizen-050 / tizen-054) — typing soundness +
// explicit singleton install. The ACCEPTANCE proof is the first pin: the
// per-event handler map replaced the union-typed `Handler` + `callback as
// Handler` cast, so a handler declared for the WRONG event channel must fail
// typecheck. These `@ts-expect-error` directives are compile-time teeth:
// `npm run typecheck:tests` reds if the union cast ever returns (an unused
// directive is an error under strict TS), and they stay honest because the
// handlers carry EXPLICIT parameter annotations — a `vi.fn()` (any-assignable)
// would silently satisfy any signature.
describe('RemoteManager typing soundness (S-tizen-018 / tizen-023)', () => {
  it('a wrong-event handler FAILS typecheck — the soundness proof', () => {
    const rm = new RemoteManager();
    // Positive controls first: the channel's OWN payload compiles.
    rm.on('action', (data: ActionEvent) => void data.key);
    rm.on('keydown', (data: KeyEvent) => void data.keyCode);
    rm.emit('action', { key: 'PLAY' });
    rm.emit('keydown', { keyCode: 415, mappedKey: 'PLAY' });

    // @ts-expect-error — 'action' takes an ActionEvent handler; a
    // KeyEvent-declared handler must NOT compile (under the parent's union
    // `Handler` it did, and misread its argument at runtime).
    rm.on('action', (data: KeyEvent) => void data);
    // @ts-expect-error — the reverse direction: 'keydown' refuses an
    // ActionEvent-declared handler for the same reason.
    rm.on('keydown', (data: ActionEvent) => void data);
    // @ts-expect-error — the payload follows the channel: a KeyEvent shape is
    // not an ActionEvent.
    rm.emit('action', { keyCode: 415, mappedKey: 'PLAY' });
    // @ts-expect-error — and the other way: a bare action shape is not a
    // KeyEvent.
    rm.emit('keydown', { key: 'PLAY' });
    rm.destroy();
  });

  it('onAction takes the narrow ActionEvent callback with no cast', () => {
    const rm = new RemoteManager();
    const seen: string[] = [];
    rm.onAction((data: ActionEvent) => seen.push(data.key));
    rm.emit('action', { key: 'PLAY' });
    expect(seen).toEqual(['PLAY']);
    // @ts-expect-error — onAction is the 'action' channel: a KeyEvent-declared
    // callback is refused there too (the parent smuggled it via `as Handler`).
    rm.onAction((data: KeyEvent) => void data);
    rm.destroy();
  });
});

// tizen-050: the hold timer is DISCRIMINATED (`flavour: 'delay' |
// 'interval'`), so every clear names the flavour it arms. The parent stored
// one union field and cleared it with BOTH clearTimeout and clearInterval
// through casts. The mutation tooth below is exactly that pair: a blind
// double-clear would bump both spies where the discriminated field moves only
// the one that owns the live timer.
describe('RemoteManager discriminated repeat timer (S-tizen-018 / tizen-050)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('each hold leg clears with its own flavour — never the blind pair', () => {
    const rm = new RemoteManager();
    const clearDelay = vi.spyOn(globalThis, 'clearTimeout');
    const clearCadence = vi.spyOn(globalThis, 'clearInterval');
    try {
      rm.onKeyDown(fakeKeyEvent(417)); // FAST_FORWARD arms the 'delay' leg
      expect(clearDelay).not.toHaveBeenCalled();
      expect(clearCadence).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1000); // delay 500 expires → startKeyRepeat promotes
      // The promotion's stopKeyRepeat clears the DEAD delay leg — and only it.
      expect(clearDelay).toHaveBeenCalledTimes(1);
      expect(clearCadence).not.toHaveBeenCalled(); // the fresh interval survives

      rm.onKeyUp(fakeKeyEvent(417)); // the owner's release clears the INTERVAL leg
      expect(clearCadence).toHaveBeenCalledTimes(1);
      // MUTATION TOOTH: under the parent's pair-clear this would be 2 — the
      // dead delay handle blind-cleared a second time.
      expect(clearDelay).toHaveBeenCalledTimes(1);

      rm.onKeyDown(fakeKeyEvent(412)); // REWIND arms a delay leg…
      rm.stopKeyRepeat(); // …and stopKeyRepeat clears exactly that flavour
      expect(clearDelay).toHaveBeenCalledTimes(2);
      expect(clearCadence).toHaveBeenCalledTimes(1);
      rm.destroy();
    } finally {
      clearDelay.mockRestore();
      clearCadence.mockRestore();
    }
  });
});

// tizen-054: the singleton is an EXPLICIT install() — module eval no longer
// wires globals. The observable law: install is idempotent (one instance, one
// document wiring), and the wiring is real — a dispatched keydown reaches the
// singleton's seam exactly once.
describe('RemoteManager explicit install (S-tizen-018 / tizen-054)', () => {
  it('installRemoteManager returns the ONE instance and wires the document seam once', () => {
    const first = installRemoteManager();
    const second = installRemoteManager();
    expect(second).toBe(first);

    const seen: KeyEvent[] = [];
    const unsubscribe = first.on('keydown', (data) => seen.push(data));
    // jsdom refuses a plain object at dispatchEvent — a REAL event carries the
    // keyCode via defineProperty, exactly like gamepadBridge.dispatchDomKey.
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'keyCode', { get: () => 415 });
    document.dispatchEvent(event);

    // A double-wire (the install being non-idempotent at the DOM level) would
    // observe the single keydown twice.
    expect(seen).toEqual([{ keyCode: 415, mappedKey: 'PLAY' }]);
    unsubscribe();
  });
});
