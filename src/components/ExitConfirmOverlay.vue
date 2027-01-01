<script setup lang="ts">
/**
 * ExitConfirmOverlay — the focus-safe exit-confirmation card (S-tizen-003 /
 * finding tizen-003, High).
 *
 * THE DEFECT: the BACK ladder's root rung called the platform exit on the
 * FIRST press that landed on the browse shelf. A TV remote has no undo and no
 * pointer to dismiss anything with, so one slip on the couch ended the
 * session outright. The cure is this card: the root arm of the ladder now
 * RAISES it (see `remote/backPolicy.ts`'s `confirm-exit` rung and the root
 * arm of `tizenBridge.ts`), and the platform exit runs only when the viewer
 * presses EXIT here — the single accept voice of the whole feature.
 *
 * WHY IT IS ITS OWN ROOT APP: the estate's overlay law (see the boot tail of
 * `main.ts`) — every always-live TV chrome surface is a separately mounted
 * root app sharing pinia by import identity. Bridge and card therefore speak
 * through `../exitConfirm` (the shared ref), exactly like the QuickConnect
 * panel and the telemetry card share their module state with their writers.
 *
 * FOCUS-SAFE, in the S512/S516 sense the whole shell obeys:
 *  - it calls NO `focus()` / `blur()` and never `preventDefault()`s a key —
 *    its two buttons are ordinary D-pad-reachable controls that cannot steal
 *    focus on mount;
 *  - it carries `data-spatial-takeover`, so while it is up the candidate
 *    pool that @phlix/ui's spatial engine walks is EXACTLY this subtree
 *    (`spatial/focusCandidates.ts`, C2(a) / S-tizen-04): the ring can never
 *    land on the shelf behind the card, and dismissal restores the full pool;
 *  - the BACK key while it is up is NOT handled here — the ladder sees the
 *    card as the topmost closable layer and its `modal-close` rung runs
 *    `cancelExitConfirm()`, which retires the card and moves NOTHING. Cancel
 *    keeping the current route is the ladder's law, not this file's, so the
 *    card cannot become the wall that traps a viewer.
 *
 * The scrim swallows pointer clicks deliberately: a stray click answering a
 * question the viewer has not read is exactly the accident the card exists to
 * prevent, and this is a pointerless surface anyway — the two buttons are the
 * whole vocabulary.
 *
 * @category TV-Specific Component
 * @duplicate No phlix-ui equivalent — this is the Tizen client's own
 * destructive-action gate, mounted as its own root app like the other TV
 * chrome.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { tTizen } from '../i18n/tizen';
import {
  acceptExitConfirm,
  cancelExitConfirm,
  exitConfirmPending
} from '../exitConfirm';

/** Stay: retire the card, run nothing. The route is untouched by
 *  construction — the cancel voice has no navigation in it at all. */
function stay(): void {
  cancelExitConfirm();
}

/** Exit: the ONE accept voice. Clears the card and runs the accept effect
 *  the bridge armed when the card was requested — the same `back.exit` seam
 *  the ladder's `exit-app` rung calls, so no second path to the platform
 *  exists anywhere in this feature. */
function exitApp(): void {
  acceptExitConfirm();
}
</script>

<template>
  <div
    v-if="exitConfirmPending"
    class="exit-confirm"
    role="dialog"
    aria-modal="true"
    data-exit-confirm-panel
    data-spatial-takeover
    :aria-label="tTizen('exitConfirm.title')"
  >
    <div class="exit-confirm__card">
      <h1 class="exit-confirm__title">
        {{ tTizen('exitConfirm.title') }}
      </h1>
      <p class="exit-confirm__body">
        {{ tTizen('exitConfirm.body') }}
      </p>
      <div class="exit-confirm__actions">
        <button
          type="button"
          class="exit-confirm__btn exit-confirm__btn--stay"
          data-testid="exit-confirm-stay"
          @click="stay"
        >
          {{ tTizen('exitConfirm.stay') }}
        </button>
        <button
          type="button"
          class="exit-confirm__btn exit-confirm__btn--exit"
          data-testid="exit-confirm-exit"
          @click="exitApp"
        >
          {{ tTizen('exitConfirm.exit') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/*
 * Full-bleed scrim + centered card: this surface asks a question the viewer
 * must answer, so it dims everything else — but it is NOT a focus trap (no
 * focus() anywhere, the spatial pool scopes via data-spatial-takeover).
 * z 12500 sits above the z-12000 quick-connect takeover (the card ranks
 * FIRST in the BACK ladder's layer list for the same visible-surface reason)
 * and below the z-13000 toast, which must stay readable over any decision.
 * The Chromium-85 floor law (C3, review tizen__crossfe): the `inset`
 * shorthand is paired with its four longhands.
 */
.exit-confirm {
  position: fixed;
  inset: 0;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(7, 7, 13, 0.82);
  z-index: 12500;
}
.exit-confirm__card {
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: 980px;
  max-width: 92vw;
  padding: 44px 52px;
  border-radius: 22px;
  background: rgba(10, 11, 20, 0.97);
  border: 1px solid rgba(245, 165, 36, 0.32);
  box-shadow: 0 24px 70px -16px rgba(0, 0, 0, 0.85);
  color: #efece4;
}
.exit-confirm__title {
  margin: 0;
  /* M-TIZEN-11: longhands only, token rungs — no `font:` shorthand, no
     literal px sizes (the src-wide sweep law, tests/unit/tvTypography.test.ts). */
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-weight: 700;
  font-size: var(--text-xl);
  line-height: 1.2;
  letter-spacing: 0.01em;
}
.exit-confirm__body {
  margin: 0;
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-weight: 400;
  font-size: var(--text-base);
  line-height: 1.5;
  color: #b9bdd0;
}
.exit-confirm__actions {
  display: flex;
  gap: 18px;
  margin-top: 8px;
}
.exit-confirm__btn {
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-weight: 600;
  font-size: var(--text-sm);
  line-height: 1;
  padding: 18px 38px;
  border-radius: 12px;
  border: 1px solid transparent;
  cursor: pointer;
}
/* EXIT is the destructive arm and wears the amber primary fill (the shipped
   QuickConnect/telemetry vocabulary); STAY is the ghost — the SAFE answer is
   the one that does not shout. */
.exit-confirm__btn--stay {
  background: transparent;
  color: #efece4;
  border-color: rgba(239, 236, 228, 0.35);
}
.exit-confirm__btn--exit {
  background: #f5a524;
  color: #07070d;
}
/*
 * The M3 focus-ring law (review tizen__gameux): every host control defines
 * its OWN ring — the UA default is invisible at couch distance. The plain
 * `:focus` arm is the Chromium-85 runtime-floor fallback (docs/runtime-floor.md).
 */
.exit-confirm__btn:focus,
.exit-confirm__btn:focus-visible {
  outline: 4px solid #f5a524;
  outline-offset: 3px;
}
.exit-confirm__btn--exit:focus,
.exit-confirm__btn--exit:focus-visible {
  outline-color: #efece4;
}
</style>
