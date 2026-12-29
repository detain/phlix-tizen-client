<script setup lang="ts">
/**
 * ScreenSaverOverlay — the zero-privilege idle screensaver (S523 / AD-21).
 *
 * The always-mounted NINTH root app. The entire WHEN policy is pure and lives
 * in `../screensaver` (`shouldEngageScreenSaver`); this half only moves a
 * 1 s coarse clock, feeds it live signals, and paints:
 *
 *   - `usePlayerStore().playing` — while playback is active every tick counts
 *     as activity, so the overlay NEVER engages during playback and the idle
 *     window after a pause starts from the pause, not from before the movie.
 *   - `hasActiveAudioPlayback()` (M-TIZEN-30) — the same veto for SEALED-bundle
 *     music: the ui music composable's state is page-instance-local with
 *     detached `new Audio()` elements, so the shared store never sees it and
 *     the mediaActivity observer is the only cross-app signal (see that file).
 *   - `RemoteManager 'keydown'` — the SAME global seam every routed remote key
 *     passes through (arrows included: RemoteManager emits keydown for every
 *     key it sees). Any key wakes instantly and re-arms the window.
 *
 * IDLE WINDOW POSTURE (S-tizen-29, phlix-tizen-038/061): "Never" is an
 * explicit, documented choice — while the parsed window is
 * `SCREENSAVER_NEVER_MS` this component arms NOTHING at all: no idle timer,
 * no poll. Otherwise the 1 s tick is a pure clock: the configured window is
 * read ONCE at mount and then kept current event-driven — in-context through
 * the screensaver module's `onIdleWindowChange` seam (every successful
 * persist pushes its value and the window applies on the WRITE, not on the
 * next tick) and cross-context through the webview `storage` event. Every
 * subscription here is torn down on unmount (T-05).
 *
 * PRIVILEGE-HONEST (AC-1): this is the shipped half. The keep-awake half is
 * WITHHELD because `app/config.xml` as-shipped grants only `internet` +
 * `tv.inputdevice` — no `privilege/display` — and TN-2/S503 forbids
 * pre-adding privileges. See the docblock in `../screensaver` for the full
 * live-manifest verdict. The manifest is UNTOUCHED by this step.
 *
 * FOCUS-SAFE (S512/S516 doctrine, honored): the root is `aria-hidden`, has no
 * `tabindex`, is `pointer-events: none`, and this component never calls
 * `focus()`/`blur()` — the screensaver is presentational and can never become
 * a focus target or steal the D-pad. It never preventDefaults either: the
 * waking key still performs its normal action, exactly like every overlay
 * dismissal before it.
 *
 * BURN-IN POSTURE (jellyfin convention, adopted honestly): the idle const is
 * 180 s (set from the TV Settings page, persisted in `phlix.screensaver.idleMs`), the artwork
 * is a slow 42 s drift + 7 s breathing halo — nothing static sits long enough
 * to etch an OSD, and playback itself vetoes the whole surface.
 *
 * @category TV-Specific Component
 * @duplicate No phlix-ui equivalent — @phlix/ui's idle concerns are the
 * sleep-timer (user-timed stop), not a device screen policy surface; like the
 * other TV chrome this mounts as its own always-mounted root app.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { usePlayerStore } from '@phlix/ui';
// S-tizen-018 (finding tizen-054): explicit idempotent install — importing
// this component no longer relies on RemoteManager wiring globals at eval.
import { installRemoteManager } from '../remote/RemoteManager';
import { hasActiveAudioPlayback } from '../mediaActivity';
import { tTizen } from '../i18n/tizen';
import {
  IDLE_BODY_CLASS,
  IDLE_TIMEOUT_KEY,
  IDLE_TICK_MS,
  isScreensaverNever,
  onIdleWindowChange,
  resolveIdleTimeoutMs,
  shouldEngageScreenSaver,
} from '../screensaver';
import { createGuardedStorage } from '../guardedStorage';

const storage = createGuardedStorage();

const player = usePlayerStore();
const engaged = ref(false);

let lastActivityAt = Date.now();
let timeoutMs = resolveIdleTimeoutMs(storage);
let tickTimer: ReturnType<typeof setInterval> | null = null;
let unsubscribeKey: (() => void) | null = null;
let unsubscribeWindow: (() => void) | null = null;
let unsubscribeStorage: (() => void) | null = null;

function setEngaged(next: boolean): void {
  if (engaged.value === next) return;
  engaged.value = next;
  document.body.classList.toggle(IDLE_BODY_CLASS, next);
}

function onRoutedKey(): void {
  // Any key routed through the RemoteManager seam is activity: wake instantly
  // and re-arm the window. The key itself keeps its normal behavior (no
  // preventDefault, no stopPropagation — pure observer).
  lastActivityAt = Date.now();
  setEngaged(false);
}

function evaluate(): void {
  const now = Date.now();
  // Active playback IS continuous activity — refresh the stamp so the idle
  // window after a pause starts from the pause. The pure policy still holds
  // the absolute veto, so a stale/odd `playing` signal cannot mis-dim.
  // M-TIZEN-30: "playing" means VIDEO (the shared ui store) OR SEALED music
  // (mediaActivity's observed audio) — a track left playing on the music
  // surface must not dim to a static wordmark over live audio.
  const playing = Boolean(player.playing) || hasActiveAudioPlayback();
  if (playing) lastActivityAt = now;
  setEngaged(
    shouldEngageScreenSaver({
      now,
      lastActivityAt,
      timeoutMs,
      isPlaying: playing,
    }),
  );
}

function tick(): void {
  // S-tizen-29 (phlix-tizen-061): the tick is a pure clock. The idle WINDOW
  // lives in `timeoutMs` and is kept current by the EVENT arm below — a
  // persisted write or a webview storage event applies it; this path never
  // touches storage anymore, so the window cannot shift under a key-free
  // poll during playback.
  evaluate();
}

/**
 * Apply a freshly resolved/persisted window (S-tizen-29). Never → disarm
 * completely and clear any visible overlay; positive → ensure the clock
 * runs, starting the window from the switch when it was previously off, and
 * re-EVALUATE immediately when it was already running (the config event is
 * the tick this used to wait for).
 */
function armIdleWindow(next: number): void {
  timeoutMs = next;
  if (isScreensaverNever(next)) {
    if (tickTimer !== null) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    setEngaged(false);
    return;
  }
  if (tickTimer === null) {
    lastActivityAt = Date.now();
    tickTimer = setInterval(tick, IDLE_TICK_MS);
    return;
  }
  evaluate();
}

/**
 * A write from ANOTHER webview context never reaches the in-process seam;
 * the `storage` DOM event is that signal — re-parse at the boundary and arm.
 * Foreign keys are ignored: only our slot moves the window.
 */
function onExternalWindowWrite(event: StorageEvent): void {
  if (event.key !== IDLE_TIMEOUT_KEY) return;
  armIdleWindow(resolveIdleTimeoutMs(storage));
}

onMounted(() => {
  timeoutMs = resolveIdleTimeoutMs(storage);
  lastActivityAt = Date.now();
  unsubscribeKey = installRemoteManager().on('keydown', onRoutedKey);
  unsubscribeWindow = onIdleWindowChange(armIdleWindow);
  window.addEventListener('storage', onExternalWindowWrite);
  unsubscribeStorage = () => window.removeEventListener('storage', onExternalWindowWrite);
  // Never arms NOTHING — no idle timer, no poll (phlix-tizen-038).
  if (!isScreensaverNever(timeoutMs)) {
    tickTimer = setInterval(tick, IDLE_TICK_MS);
  }
});

onBeforeUnmount(() => {
  // T-05 doctrine for long-lived root apps: leave no poll, no subscription,
  // and no body class behind.
  if (tickTimer !== null) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
  if (unsubscribeKey !== null) {
    unsubscribeKey();
    unsubscribeKey = null;
  }
  if (unsubscribeWindow !== null) {
    unsubscribeWindow();
    unsubscribeWindow = null;
  }
  if (unsubscribeStorage !== null) {
    unsubscribeStorage();
    unsubscribeStorage = null;
  }
  document.body.classList.remove(IDLE_BODY_CLASS);
  engaged.value = false;
});
</script>

<template>
  <div
    v-if="engaged"
    class="screensaver"
    aria-hidden="true"
    data-testid="screensaver-overlay"
  >
    <div class="screensaver__halo" />
    <div class="screensaver__drift">
      <p class="screensaver__wordmark">
        Phlix
      </p>
      <span class="screensaver__rule" />
      <p class="screensaver__hint">
        {{ tTizen('screensaver.wakeHint') }}
      </p>
    </div>
  </div>
</template>

<style scoped>
/*
 * Full-viewport idle artwork in the house nocturne/amber language — a committed
 * night sky with one ember, NOT a generic black rectangle. z 9500: above the
 * app content and the player-chrome overlays; the key-echo toast (13000, m7)
 * and the pairing takeover (12000) ride above by design — both only ever exist
 * while a viewer is actively pressing keys, and the same press wakes this
 * overlay — while the boot splash (2147483647) still always wins.
 * pointer-events:none + no tabindex + aria-hidden: strictly un-focusable,
 * the remote keeps driving straight through it.
 * The 42 s drift and 7 s breath are one slow orchestration, not decoration
 * noise: they exist so no pixel of the artwork holds a fixed position while the
 * idle surface is up (burn-in risk class, jellyfin convention adopted).
 */
.screensaver {
  position: fixed;
  /* C3 (review tizen__crossfe): Chrome-87 `inset` shorthand paired with the
   * longhands — pre-87 engines drop the shorthand and the idle artwork would
   * shrink-wrap instead of blank-covering the screen (its whole purpose). */
  inset: 0;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background:
    radial-gradient(140% 100% at 50% 45%, #0e1020 0%, #07070d 58%, #030306 100%),
    #07070d;
  z-index: 9500;
  pointer-events: none;
  animation: screensaver-rise 1400ms ease-out;
}
.screensaver__drift {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 34px;
  animation: screensaver-drift 42s ease-in-out infinite alternate;
}
.screensaver__wordmark {
  /* M-TIZEN-11: was `font: 700 132px/1`. Split to longhands so the size is
   * a plain token reference (one sweep law for every rule, no pending-
   * substitution validation trap in the shorthand). 144px = --text-5xl at
   * root 24 on the fixed 1920 canvas. */
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-weight: 700;
  font-size: var(--text-5xl);
  line-height: 1;
  letter-spacing: 0.14em;
  text-transform: none;
  color: transparent;
  background: linear-gradient(102deg, #efece4 12%, #f5a524 48%, #b97c14 66%, #efece4 92%);
  -webkit-background-clip: text;
  background-clip: text;
  text-shadow: 0 0 68px rgba(245, 165, 36, 0.22);
}
.screensaver__halo {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 64vw;
  height: 64vw;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: radial-gradient(circle, rgba(245, 165, 36, 0.12) 0%, rgba(245, 165, 36, 0.04) 38%, transparent 70%);
  animation: screensaver-breathe 7s ease-in-out infinite;
  z-index: -1;
}
.screensaver__rule {
  width: 260px;
  height: 2px;
  background: linear-gradient(90deg, transparent, rgba(245, 165, 36, 0.85) 22% 78%, transparent);
}
.screensaver__hint {
  /* M-TIZEN-11: was `font: 400 24px/1.5`; 24px = the couch floor rung. */
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-weight: 400;
  font-size: var(--text-2xs);
  line-height: 1.5;
  letter-spacing: 0.4em;
  text-transform: uppercase;
  color: #8f94a8;
}
@keyframes screensaver-rise {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
@keyframes screensaver-drift {
  from {
    transform: translate(-3.5vw, 1.5vh) rotate(-0.6deg);
  }
  to {
    transform: translate(3.5vw, -1.5vh) rotate(0.6deg);
  }
}
@keyframes screensaver-breathe {
  0%,
  100% {
    opacity: 0.45;
    transform: translate(-50%, -50%) scale(0.94);
  }
  50% {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1.06);
  }
}
@media (prefers-reduced-motion: reduce) {
  /*
   * M-TIZEN-31 (review tizen__gameux m2): this block used to read
   * `animation: none` for ALL THREE layers — which parked the 132px wordmark
   * dead-center forever, exactly the static-image burn-in class the whole
   * overlay exists to prevent. Reduced-motion means "no sweeping continuous
   * motion", NOT "no repositioning": the drift survives as a STEPPED
   * animation — the wordmark teleports between two safe offsets at the cycle
   * boundaries (steps(1, end) holds each keyframe value, so nothing ever
   * translates across the screen) — while the opacity PULSE (halo breathe)
   * and the entry fade, the actual photosensitivity triggers, stay off.
   * Discrete position change every 42 s: no pixel of the artwork holds a
   * fixed position on any etching-relevant timescale.
   */
  .screensaver {
    animation: none;
  }
  .screensaver__drift {
    animation: screensaver-drift 42s steps(1, end) infinite alternate;
  }
  .screensaver__halo {
    animation: none;
  }
}
</style>
