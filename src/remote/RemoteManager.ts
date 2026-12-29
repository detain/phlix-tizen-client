/**
 * Remote Manager
 * Handles Samsung Tizen remote control input.
 *
 * Ported to TypeScript for the @phlix/ui thin-consumer migration. It remains
 * the SINGLE source of TV-remote events (the analogue of Electron's media
 * events). Arrow keys are intentionally not handled here — @phlix/ui's
 * useSpatialNav owns D-pad navigation directly on `document`.
 *
 * S535 (AD-22): the digit channel stops being a dead passthrough. Routed
 * DIGIT_* keydowns feed the ONE shared digit-commit buffer (below), which
 * drains as a single DIGIT_COMMIT action on the existing `action` channel.
 * While a typing target holds focus, digits stay byte-identical to the old
 * passthrough — no buffer, no preventDefault. Recognized numeric voice
 * phrases (S531) enter through the SAME `pressDigit` seam — never a forked
 * digit path. The commit law: `action` carries exactly ONE silent
 * DIGIT_COMMIT per burst; a refused or flood-abandoned digit emits nothing.
 *
 * M-TIZEN-09 (review tizen__gameux M1): transport taps go LIVE and the hold
 * cadence is throttled. FAST_FORWARD/REWIND are now immediate AND repeatable
 * (tap = one ±10 s step on keydown via the existing emit branch; hold adds
 * ±30 s steps after the delay), NEXT/VOLUME_UP/VOLUME_DOWN moved from the
 * repeatable-only set to immediate (each press is one discrete step — a
 * 10 Hz track-skip storm was the parent's only emission path), and the
 * repeatable set is FF/REW alone. `keyRepeatInterval` 100 → 500 ms.
 *
 * M-TIZEN-26 (review tizen__gameux m2): held-key auto-repeat no longer storms
 * the action channel. A keydown the host flags `repeat` never emits an
 * immediate action, and unflagged same-key presses are floored to one emit
 * per 250 ms. Suppressed keydowns also skip the hold-timer re-arm, so a held
 * seek accelerator REACHES its 500 ms hold cadence instead of restarting
 * under every repeat — a tap is ONE step, a hold is the designed ±30 s
 * cadence, and a held PLAY/STOP/BACK/VOLUME key is one press, not an event
 * per repeat.
 *
 * S-tizen-32 (finding phlix-tizen-041): the keyup repeat gate. The parent's
 * `onKeyUp` stopped key repeat UNCONDITIONALLY — an unrelated release (a
 * volume tap, partner-remote noise, an on-screen-keyboard dismissal) landing
 * while the viewer holds REWIND/FAST_FORWARD killed the hold-accelerator
 * mid-sweep. A release now tears the cadence down only when it belongs to the
 * repeating key's own floor group; every other keyup still emits the `keyup`
 * observation for subscribers but leaves the accelerator running.
 *
 * S-tizen-31 (finding phlix-tizen-040): the digit channel's END STATE is now a
 * recorded decision. DIGIT_COMMIT has no production consumer — typing "1425"
 * commits a burst the app drops in silence — and that dead affordance is an
 * ADJUDICATED PARK, not an oversight: the blocker that originally parked
 * go-to-time is RETIRED (the pinned @phlix/ui player store ships `seekTo` and
 * ChaptersPage already calls it), while the enablement seam here — the shared
 * buffer, its drain, and the voice digit phrases feeding the same seam — stays
 * LIVE untouched. The remaining half of the feature is a bridge-side consumer
 * outside this file; nothing here must change to enable it. Until it lands,
 * the silent-action law in remote/KeyMapping.ts governs: no per-press echo,
 * no toast, a committed burst is observed only as the single silent drain.
 *
 * S-tizen-018 (findings tizen-023 / tizen-050 / tizen-054) — typing soundness
 * + explicit singleton install. (1) The listener store is a per-event handler
 * map keyed by the channel name with one payload type per channel, so the
 * `callback as Handler` union cast is gone and a handler declared for the
 * wrong event shape FAILS typecheck (the pin lives in
 * tests/unit/RemoteManager.test.ts as a `@ts-expect-error`). (2) The hold
 * timer field is discriminated (`flavour: 'delay' | 'interval'`) — each clear
 * names the flavour it arms, no blind cast-pair. (3) The module no longer
 * constructs the singleton at eval time: `installRemoteManager()` is the
 * explicit, idempotent install, and boot calls it before the main app mounts.
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

import KeyMapping, { type ActionName } from './KeyMapping';
import { createDigitBuffer, isTypingTarget, type DigitBuffer } from './DigitBuffer';

/**
 * M-TIZEN-26 (review tizen__gameux m2): floor between EMITTED immediate
 * actions for the same key. The Tizen webview fires auto-repeat keydowns
 * while a key is held (see the repeat branch in `onKeyDown`); without a
 * floor every repeat re-emitted the immediate action — a held PLAY/STOP/
 * BACK/VOLUME key became a storm instead of one press. `event.repeat` is
 * honored first (the webview sets it on its own auto-repeats); this floor is
 * the defense for hosts that deliver unflagged repeats. The window is
 * measured against the last EMIT, so a genuine mash faster than the floor
 * still registers one step per window (bounded 4 per second per key).
 */
const IMMEDIATE_ACTION_FLOOR_MS = 250;

export interface ActionEvent {
  key: ActionName;
  repeat?: boolean;
  /**
   * Joined digit string: carried by the S535 DIGIT_COMMIT drain on the
   * `action` channel. S-tizen-31 (finding phlix-tizen-040): the go-to-time
   * consumer that reads this value is ADJUDICATED PARKED — the field stays as
   * the live enablement seam, dropped in silence until a bridge-side case
   * turns a committed string into a seek (ui-side `seekTo` already available).
   */
  value?: string;
}

export interface KeyEvent {
  keyCode: number;
  mappedKey: ActionName;
}

/**
 * S-tizen-018 (finding tizen-023): THE per-event handler map. One payload type
 * per channel. The parent stored every subscriber under one union-typed
 * `Handler = (data: ActionEvent | KeyEvent) => void`, which forced `onAction`
 * to erase callback contravariance with `callback as Handler` — a handler
 * declared for the wrong event shape typechecked and misread its argument at
 * runtime. Under this map `on()`/`off()`/`emit()` are generic in the channel
 * and `strictFunctionTypes` compares the callback parameter against THAT
 * channel's payload: a wrong-event handler fails typecheck, which is the proof
 * the typing is sound (pinned by a `@ts-expect-error` in
 * tests/unit/RemoteManager.test.ts — if a union cast ever returns, the
 * directive goes unused and `npm run typecheck:tests` reds).
 */
export interface RemoteEventPayloads {
  action: ActionEvent;
  keydown: KeyEvent;
  keyup: KeyEvent;
}

/** The channel vocabulary — exactly the keys of the payload map. */
export type RemoteEventName = keyof RemoteEventPayloads;

/** The handler shape one channel accepts: its own payload, never the union. */
type RemoteHandler<E extends RemoteEventName> = (data: RemoteEventPayloads[E]) => void;

/**
 * Internal storage. The per-channel pairing is ERASED here and RE-ESTABLISHED
 * at the public generic surface: `on`/`off`/`emit` are the only doors, and each
 * takes `(event: E, callback/handler for channel E)` — so the compiler admits
 * only a channel-correct handler into a channel's list. A mapped-type store
 * (`{ [E in RemoteEventName]: RemoteHandler<E>[] }`) cannot work: indexing it
 * by the generic `E` defers to a UNION of the three list types, and pushing a
 * `RemoteHandler<E>` into that union fails on the contravariant intersection
 * (TS reports 'never'). This is the shape every typed emitter uses; the
 * parent's cast sat on the PUBLIC surface (`callback as Handler` behind a
 * union-typed `Handler`) and let a wrong-event handler compile — these casts
 * sit inside the store, where the public signatures already refused it.
 */
type ErasedHandler = (data: never) => void;

export class RemoteManager {
  enabled = true;
  keyRepeatDelay = 500;
  /**
   * M-TIZEN-09 (review tizen__gameux M1): 100 → 500 ms. At 100 ms a held FF
   * fired a 30 s step ten times a second (≈300× timeline — a teleport, not a
   * fast-forward). 500 ms × the designed 30 s repeat step = 2 steps/s ≈ 60×,
   * a mainstream hold-FF rate. The step stays a RELATIVE `seekBy` delta via
   * the bridge — never a per-tick jump to a computed target. Only the seek
   * accelerators repeat anymore (the repeatable set is FF/REW alone).
   */
  keyRepeatInterval = 500;
  /**
   * Optional host predicate. When it returns true for a keydown, RemoteManager
   * calls `event.stopImmediatePropagation()` so LATER `document` keydown
   * listeners (notably @phlix/ui's own player Arrow seek/volume shortcuts and
   * `useSpatialNav`) do NOT also react to that key. RemoteManager stays generic:
   * it knows nothing about WHY a key is being suppressed — the tizenBridge sets
   * this to stop the player hijacking the D-pad while the on-screen QualityMenu
   * is being navigated.
   *
   * This works because RemoteManager's `document` listener is registered by
   * `installRemoteManager()` at the head of boot (S-tizen-018; before
   * @phlix/ui mounts the player), so in the bubble
   * phase it fires BEFORE those later listeners. The focused control's own
   * target-phase keydown handler has already run by then, so navigation inside
   * that control still works — only the redundant global handlers are stopped.
   */
  suppressPropagation: ((mappedKey: ActionName, _event: KeyboardEvent) => boolean) | null = null;
  /**
   * S-tizen-018 (finding tizen-050): the hold timer is DISCRIMINATED. The
   * parent stored both flavours in one union field and cleared it with BOTH
   * clearTimeout and clearInterval through casts that documented nothing of
   * the invariant. `flavour: 'delay'` is the `keyRepeatDelay` setTimeout armed
   * by the first press of a seek accelerator; `flavour: 'interval'` is the
   * `keyRepeatInterval` setInterval cadence the delay's expiry promotes to.
   * `stopKeyRepeat` clears exactly the flavour the tag names — no cast-pair.
   */
  private activeKeyRepeat:
    | { readonly flavour: 'delay'; readonly timer: ReturnType<typeof setTimeout> }
    | { readonly flavour: 'interval'; readonly timer: ReturnType<typeof setInterval> }
    | null = null;
  /**
   * S-tizen-32 (finding phlix-tizen-041): the action the CURRENT key-repeat
   * belongs to — stamped at the hold-delay arm site and by the public
   * `startKeyRepeat` seam, cleared with the timer in `stopKeyRepeat`. The
   * keyup gate compares the released key's floor group against this; null
   * means no accelerator is running and no release has anything to stop.
   */
  private activeRepeatKey: ActionName | null = null;
  /**
   * M-TIZEN-26: per-FLOOR-GROUP timestamp of the last EMITTED immediate
   * action (review M2 — wire-name aliases of one physical action share the
   * meter via `KeyMapping.floorGroup`; emissions keep their true names).
   * Written only on emission (a suppressed press never refreshes it), read by
   * the floor predicate in `onKeyDown`. Cleared with the rest of the runtime
   * state on disable/destroy.
   */
  private readonly lastImmediateAt = new Map<ActionName, number>();
  /**
   * THE single digit-commit buffer (S535 ONE-buffer law). Keydowns routed here
   * by `onKeyDown` and voice digits routed here by `pressDigit` share it; its
   * drain re-enters the ONE existing `action` channel as DIGIT_COMMIT.
   */
  private readonly digitBuffer: DigitBuffer = createDigitBuffer({
    commit: (value: string) => {
      this.emit('action', { key: KeyMapping.DIGIT_COMMIT, value });
    }
  });
  private listeners = new Map<RemoteEventName, ErasedHandler[]>();
  private readonly boundKeyDown: (_event: KeyboardEvent) => void;
  private readonly boundKeyUp: (_event: KeyboardEvent) => void;

  constructor() {
    this.boundKeyDown = (e: KeyboardEvent) => { this.onKeyDown(e); };
    this.boundKeyUp = (e: KeyboardEvent) => { this.onKeyUp(e); };
    this.init();
  }

  /** Initialize remote control handling. */
  init(): void {
    if (typeof document === 'undefined') {
      return;
    }
    document.addEventListener('keydown', this.boundKeyDown);
    document.addEventListener('keyup', this.boundKeyUp);
  }

  /** Handle key down event. */
  onKeyDown(event: KeyboardEvent): void {
    if (!this.enabled) {
      return;
    }

    const keyCode = event.keyCode;
    const mappedKey = KeyMapping.mapKeyCode(keyCode);

    this.emit('keydown', { keyCode, mappedKey });

    // S535 (AD-22): digits on NORMAL focus feed the one shared commit buffer —
    // the drain later emits a single DIGIT_COMMIT action. While a typing target
    // holds focus this is skipped entirely: no buffer, no preventDefault, the
    // event keeps its byte-identical passthrough so a search input types "1984".
    // Review m1: auto-repeat keydowns (a held number key) never feed the
    // buffer either — `press` semantics like the immediate lane, and the
    // DigitBuffer's own cap is the belt behind it.
    if (KeyMapping.isDigit(mappedKey) && event.repeat !== true && !isTypingTarget(event.target)) {
      this.pressDigit(mappedKey);
    }

    // M-TIZEN-26: suppression law for the immediate-action branches below —
    // a keydown the host flags `repeat` never re-emits, and an unflagged
    // same-key press inside IMMEDIATE_ACTION_FLOOR_MS of the last EMIT
    // doesn't either. Raw `keydown` subscribers (above) and digits (the S535
    // buffer has its own window) are untouched; the event is still
    // preventDefaulted — only the action emission and the hold-timer re-arm
    // are gated, so the FIRST press arms the hold timer and repeats leave it
    // alone: a held seek accelerator finally reaches its 500 ms hold cadence
    // instead of restarting under every auto-repeat keydown.
    // Review M2: the ledger is keyed by FUNCTIONAL GROUP, not wire name —
    // PLAY/PAUSE/PLAY_PAUSE are aliases of one physical toggle and Samsung
    // hosts deliver several codes per press, so per-name metering let a
    // single click emit up to three (net-zero / thrashing) actions.
    // S-tizen-11 (finding phlix-tizen-013): the immediate-lane TYPING-TARGET
    // GATE. A character-collision code (KeyMapping.isCharacterCollisionCode —
    // today: 66 'B' → PLAY_PAUSE) arriving while an INPUT/TEXTAREA/
    // contenteditable holds focus belongs to the field, not to the action
    // vocabulary: no emit, no preventDefault, no hold arm — the byte-identical
    // passthrough the digits' "1984" law already guarantees on its own branch.
    // Non-collision codes (transport/volume/back, incl. the dedicated
    // tvinputdevice PLAY_PAUSE 10252) are NOT characters and keep firing on any
    // focus. Gating stays OUT of the M-TIZEN-26 floor ledger: a gated press
    // never emits, so it must never start a floor window either.
    const typingGateActive =
      isTypingTarget(event.target) && KeyMapping.isCharacterCollisionCode(keyCode);

    const floorKey = KeyMapping.floorGroup(mappedKey);
    const suppressedImmediate =
      KeyMapping.isImmediate(mappedKey) &&
      (event.repeat === true ||
        Date.now() - (this.lastImmediateAt.get(floorKey) ?? Number.NEGATIVE_INFINITY) <
          IMMEDIATE_ACTION_FLOOR_MS);

    // Held-key repeat (seek-accelerator hold: FAST_FORWARD/REWIND). Clear any
    // prior repeat timer first — a genuine new press re-arms cleanly. A
    // SUPPRESSED keydown (M-TIZEN-26) must NOT re-arm: re-arming on every
    // auto-repeat is how a held key restarted its 500 ms delay forever and
    // never reached the hold cadence. (M-TIZEN-09: FF/REW are ALSO immediate
    // now — under such a host they tap-step ±10 per keydown exactly like
    // every other immediate key already does; on the tvinputdevice path one
    // press is one keydown, which is the shipped doctrine — see
    // remote/registerKeys.ts.)
    if (KeyMapping.isRepeatable(mappedKey) && !typingGateActive) {
      event.preventDefault();
      if (!suppressedImmediate) {
        this.stopKeyRepeat();
        // S-tizen-32: stamp the pending hold's owner BEFORE the delay so the
        // gate can answer an unrelated keyup arriving mid-delay.
        this.activeRepeatKey = mappedKey;
        // S-tizen-018 (tizen-050): the delay leg carries its flavour tag.
        this.activeKeyRepeat = {
          flavour: 'delay',
          timer: setTimeout(() => {
            this.startKeyRepeat(mappedKey);
          }, this.keyRepeatDelay)
        };
      }
    }

    // Immediate action keys (PLAY/STOP/PAUSE/BACK/HOME/etc.).
    if (KeyMapping.isImmediate(mappedKey) && !typingGateActive) {
      event.preventDefault();
      if (!suppressedImmediate) {
        // Group representative (M2) — the emit still carries the TRUE name.
        this.lastImmediateAt.set(floorKey, Date.now());
        this.emit('action', { key: mappedKey });
      }
    }

    // preventDefault for handled keys (arrows + ENTER are NOT handled → pass
    // through to spatial-nav / native focus).
    if (KeyMapping.isHandled(mappedKey) && !typingGateActive) {
      event.preventDefault();
    }

    // Host-driven suppression: stop later document/window keydown listeners
    // (the player's own Arrow shortcuts / spatial-nav) from also firing. Runs
    // last so our own subscribers + the focused control's target-phase handler
    // are unaffected. Only stops the onward bubble; never preventDefaults here.
    // S-tizen-11: a typing-gated press passes through ENTIRELY — propagation
    // suppression is a side effect too, so the host guard is not consulted.
    if (!typingGateActive && this.suppressPropagation?.(mappedKey, event)) {
      event.stopImmediatePropagation();
    }
  }

  /** Handle key up event. */
  onKeyUp(event: KeyboardEvent): void {
    if (!this.enabled) {
      return;
    }

    const keyCode = event.keyCode;
    const mappedKey = KeyMapping.mapKeyCode(keyCode);

    // S-tizen-32 (finding phlix-tizen-041): the parent stopped the hold-
    // accelerator for ANY release — one stray keyup (volume tap, partner
    // remote, OSK) aborted a long seek. The cadence now answers only to its
    // OWN key: compared by floor group so future wire-name aliases of a
    // repeating action release together, exactly like the immediate floor
    // meters them together. An unmapped release (UNKNOWN_*) matches nothing.
    if (
      this.activeRepeatKey !== null &&
      KeyMapping.floorGroup(mappedKey) === KeyMapping.floorGroup(this.activeRepeatKey)
    ) {
      this.stopKeyRepeat();
    }
    this.emit('keyup', { keyCode, mappedKey });
  }

  /** Start key repeat for an action being held. */
  startKeyRepeat(key: ActionName): void {
    this.stopKeyRepeat();
    this.activeRepeatKey = key;
    // S-tizen-018 (tizen-050): the cadence leg carries its flavour tag.
    this.activeKeyRepeat = {
      flavour: 'interval',
      timer: setInterval(() => {
        this.emit('action', { key, repeat: true });
      }, this.keyRepeatInterval)
    };
  }

  /** Stop key repeat. */
  stopKeyRepeat(): void {
    // S-tizen-32: the owner stamp travels with the timer — wherever the
    // cadence dies (matched keyup, disable, destroy, re-arm), so does it.
    this.activeRepeatKey = null;
    const active = this.activeKeyRepeat;
    if (active) {
      // S-tizen-018 (tizen-050): the flavour tag picks the clear — the
      // invariant the cast-pair used to document with its existence.
      if (active.flavour === 'delay') {
        clearTimeout(active.timer);
      } else {
        clearInterval(active.timer);
      }
      this.activeKeyRepeat = null;
    }
  }

  /** Enable/disable remote handling. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.stopKeyRepeat();
      // A disabled manager queues nothing and commits nothing (S535): drop the
      // pending burst WITHOUT emitting — same posture as stopping key repeat.
      this.digitBuffer.clear();
      // M-TIZEN-26: re-enabling must not inherit a floor window from before
      // the disable — the next press is a fresh first press.
      this.lastImmediateAt.clear();
    }
  }

  /**
   * Shared entry for ONE digit action name (e.g. 'DIGIT_7') into the single
   * commit buffer (S535). Routed keydowns and recognized numeric voice phrases
   * both arrive here — the ONE-buffer law's choke point. Non-digit names are
   * refused without touching the queue.
   *
   * TIZ-S17: there is NO per-press echo. The go-to-time consumer for the
   * DIGIT_COMMIT drain does not exist — S-tizen-31 (finding phlix-tizen-040)
   * records that absence as an ADJUDICATED PARK, not an oversight (the ui-side
   * absolute-seek blocker is retired; the remaining work is the parked
   * bridge-side consumer) — so toasting each digit captioned input
   * that triggers nothing; the drain stays the single (silent) observable.
   */
  pressDigit(action: ActionName): void {
    const digit = KeyMapping.digitValue(action);
    if (digit === null) return;
    this.digitBuffer.push(digit);
  }

  /** Register an action handler (convenience wrapper). */
  onAction(callback: RemoteHandler<'action'>): void {
    // S-tizen-018 (tizen-023): no cast — the typed map already keys 'action'
    // to ActionEvent, so this is the plain delegate the wrapper always meant
    // to be. (The parent needed `callback as Handler` to smuggle the narrow
    // callback past the union-typed store.)
    this.on('action', callback);
  }

  /** Register an event handler. Returns an unsubscribe function. */
  on<E extends RemoteEventName>(event: E, callback: RemoteHandler<E>): () => void {
    const callbacks = this.listeners.get(event) ?? [];
    callbacks.push(callback);
    this.listeners.set(event, callbacks);
    return () => this.off(event, callback);
  }

  off<E extends RemoteEventName>(event: E, callback: RemoteHandler<E>): void {
    const callbacks = this.listeners.get(event);
    if (!callbacks) {
      return;
    }
    const index = callbacks.indexOf(callback);
    if (index > -1) {
      callbacks.splice(index, 1);
    }
  }

  emit<E extends RemoteEventName>(event: E, data: RemoteEventPayloads[E]): void {
    const callbacks = this.listeners.get(event);
    if (!callbacks) {
      return;
    }
    for (const callback of [...callbacks]) {
      // The re-narrowing is SOUND because the only writer above pairs this
      // list with exactly channel E's handlers (checked at the public door).
      (callback as RemoteHandler<E>)(data);
    }
  }

  /** Cleanup all listeners + DOM handlers. */
  destroy(): void {
    this.stopKeyRepeat();
    this.digitBuffer.clear();
    this.lastImmediateAt.clear();
    if (typeof document !== 'undefined') {
      document.removeEventListener('keydown', this.boundKeyDown);
      document.removeEventListener('keyup', this.boundKeyUp);
    }
    this.listeners.clear();
  }
}

/**
 * S-tizen-018 (finding tizen-054): THE singleton, installed explicitly. The
 * module used to run `new RemoteManager()` at eval time and default-export the
 * result — merely importing the file wired the global `document` key listeners
 * as a side effect, which is hostile to test isolation (every importer paid
 * the wiring, every test file got a live global listener just by reading the
 * types) and left the boot-ordering invariant invisible. Now NOTHING wires
 * until `installRemoteManager()` runs: `main.ts` boot calls it at the head of
 * `bootInto` — strictly before `@phlix/ui` mounts the player, which is what
 * keeps the `suppressPropagation` bubble-phase ordering law (see the field
 * docblock) — and the bridge + overlay apps call the same idempotent install.
 * Re-installing never double-registers: `init()` adds the module's stable
 * bound handlers, and `addEventListener` ignores an identical (type, listener,
 * capture) re-add.
 */
let remoteManagerSingleton: RemoteManager | null = null;

/** Idempotent explicit install of the shared RemoteManager singleton. */
export function installRemoteManager(): RemoteManager {
  if (remoteManagerSingleton === null) {
    remoteManagerSingleton = new RemoteManager();
  }
  return remoteManagerSingleton;
}
