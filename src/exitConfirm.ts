/**
 * exitConfirm — the ONE shared state of the focus-safe exit-confirmation card
 * (S-tizen-003 / finding tizen-003).
 *
 * THE DEFECT: the BACK ladder's root rung called `tizen.application
 * .getCurrentApplication().exit()` on the FIRST press that landed on the
 * browse shelf. On a phone BACK is recoverable; on a TV a remote press has no
 * undo and no pointer to dismiss anything with, so one slip on the couch
 * ended the session — mid-list, mid-trailer, mid-everything. Finding tizen-003
 * graded it High for exactly that reason: the destructive act was the
 * DEFAULT answer to a key that has no confirm step anywhere else in the UI.
 *
 * THE CURE, and why it lives in this file: the ladder in
 * `remote/backPolicy.ts` is pure data in / data out and `tizenBridge.ts` is
 * the only place that touches the platform, but the CARD is a separately
 * mounted root app (the estate's overlay law — see the boot tail of
 * `main.ts`). Bridge and card therefore need one shared vocabulary that is
 * neither of them, exactly like `qualityMenuActive` (tizenBridge ↔
 * SpatialNavHost) and `spatialLayer`/`spatialTakeover`
 * (focusCandidates ↔ TelemetryConsent): a module-level ref read across root
 * apps by import identity. This module owns that ref, the accept/cancel
 * effects, and the single-writer registration the bridge pairs on teardown.
 *
 * THE LAWS THIS FILE HOLDS:
 *  - SINGLE WRITER: only `wireTizenBridge` ever calls `requestExitConfirm`,
 *    and it re-registers its own accept effect on every request, so a bridge
 *    that unwires cannot leave a stale exit closure behind (T-05 pairing —
 *    the returned `cancelExitConfirm()` is what the teardown runs).
 *  - ACCEPT IS NOT A SECOND EXIT PATH: the accept voice clears the card and
 *    runs the ONE exit seam the bridge handed it when the card was requested
 *    — the same `back.exit` the ladder's `exit-app` arm calls. No second
 *    `tizen.*` route to the platform exists (acceptance bullet: "platform
 *    exit fires only after confirm").
 *  - CANCEL CHANGES NOTHING: `cancelExitConfirm()` retires the surface and
 *    runs no effect at all — no exit, no navigation, no route touched. A
 *    BACK press while the card is up arrives as the ladder's `modal-close`
 *    rung (the card registers as the TOPMOST closable layer) and lands here,
 *    which is why the card can never be the wall that traps a viewer.
 *  - ZERO PLATFORM, ZERO REQUEST: nothing here reads `tizen.*`, `fetch` or
 *    `window` — the module is state plus two callbacks, so it is unit-testable
 *    with no DOM and mints no request site for `routeManifest.gate`.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { ref, type Ref } from 'vue';

/**
 * True WHILE the exit-confirmation card is on screen. A `Ref` rather than a
 * plain boolean because the card is its own root app: the reactive import
 * identity is what lets the bridge (writer) and the overlay (renderer) share
 * one truth without a store, a bus or an event listener.
 */
export const exitConfirmPending: Ref<boolean> = ref(false);

/** The bridge-registered effect of an ACCEPT — cleared with the card. */
let acceptEffect: (() => void) | null = null;

/**
 * The injectable shape `wireTizenBridge` consumes for the root arm. Every
 * member is a method so a test can hand a `{ isOpen, request, cancel }` fake
 * and read exactly which rung the ladder took; the production value is
 * {@link defaultExitConfirmGate}.
 */
export interface ExitConfirmGate {
  /** True while the card is up (the ladder reads this through its layer). */
  isOpen(): boolean;
  /** Raise the card, remembering what an acceptance must run. */
  request(onAccept: () => void): void;
  /** Retire the card WITHOUT exiting (cancel path + bridge teardown). */
  cancel(): void;
}

/** Raise the card. A repeated request re-arms the accept effect (the press
 *  that is currently wired owns the answer). */
export function requestExitConfirm(onAccept: () => void): void {
  acceptEffect = onAccept;
  exitConfirmPending.value = true;
}

/** Retire the card, dropping any armed accept effect. Idempotent. */
export function cancelExitConfirm(): void {
  acceptEffect = null;
  exitConfirmPending.value = false;
}

/**
 * Retire the card and run the accept effect. Returns whether an acceptance
 * actually had something to run — `false` means the card was answered after
 * its wiring was gone (a cancelled or never-requested card), which is the
 * honest no-op, never a half-fired exit.
 */
export function acceptExitConfirm(): boolean {
  const effect = acceptEffect;
  cancelExitConfirm();
  if (effect === null) return false;
  effect();
  return true;
}

/** Is the card on screen right now? (The single-reader form of the ref.) */
export function exitConfirmIsOpen(): boolean {
  return exitConfirmPending.value;
}

/** The production gate: the module state above, behind the seam shape. */
export const defaultExitConfirmGate: ExitConfirmGate = {
  isOpen: exitConfirmIsOpen,
  request: requestExitConfirm,
  cancel: cancelExitConfirm
};
