/**
 * S523 AD-21 — idle screen policy core (PRIVILEGE-HONEST, client-side only).
 *
 * All of the WHEN decision for the TV idle screensaver overlay lives here as
 * pure functions — no DOM, no timers, no network — so the whole decision table
 * (idle × playing × paused × key-reset) is unit-pinnable under fake timers.
 * The presentation + lifecycle half is `./components/ScreenSaverOverlay.vue`
 * (the always-mounted ninth root app).
 *
 * PRIVILEGE VERDICT (AC-1, verified live against `app/config.xml` at this
 * commit, mirrored byte-same by `package/config.xml`): the as-shipped manifest
 * grants EXACTLY two privileges — `http://tizen.org/privilege/internet` and
 * `http://tizen.org/privilege/tv.inputdevice` — and nothing else (S503 pruned
 * the five unused ones). Samsung Tizen keep-awake / screen-state control
 * (`tizen.display.setScreenDisplayState` and the webapis power/display hold
 * surfaces) requires `http://tizen.org/privilege/display`, which the manifest
 * does NOT grant; no other power API seam exists in `src/` (repo-wide grep at
 * execution found only the `tvinputdevice` reference in `remote/registerKeys.ts`).
 * The TN-2 / S503 law is that privileges fold in ONLY with their feature and
 * are never pre-added, so the keep-awake leg is WITHHELD — honestly reported
 * in the PR body instead of smuggled in behind a speculative privilege grant.
 * What ships is therefore the zero-privilege half described by this module.
 *
 * ZEROS this step keeps: zero manifest change, zero new request sites (this
 * module never touches the wire → `routeManifest.gate`'s scan stays 27 and the
 * vendored fixture stayed byte-identical at this step's era (md5 06ce7ec9…;
 * the pin has since advanced to the 412-tuple 91579683… tree), zero focus
 * interaction.
 *
 * S-tizen-29 POSTURE (findings phlix-tizen-038/061, decided 2026-12):
 * (1) "Never" is an EXPLICIT, documented off posture — SCREENSAVER_NEVER_MS
 * is a supported value ONLY through the persist/resolve pair, and an absent
 * key, empty/blank string, or any garbage NEVER mis-resolves to it (they all
 * keep falling back to the 180 s default). While the window resolves to
 * Never, the overlay arms no timer and no poll at all — nothing about the
 * screensaver runs. (2) The idle WINDOW READ IS EVENT-DRIVEN: every
 * successful persist pushes the new value through onIdleWindowChange, and
 * the overlay additionally re-reads on the webview `storage` event for
 * cross-context writes — the 1 s tick is now a pure clock that never touches
 * storage. The keep-awake privilege verdict recorded above stands unchanged;
 * IDLE_TIMEOUT_PRESETS_MS stays strictly positive (Never is not a row-pickable
 * preset — the labeled settings-row join is the TvSettingsPage lane's turn).
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

/** Jellyfin/tac0de idle convention: the overlay fires after 180 s of inactivity. */
export const IDLE_TIMEOUT_MS = 180_000;

/**
 * localStorage override slot for the idle window (dev/QA + photosensitive
 * users): a positive integer number of milliseconds, or the exact zero
 * {@link SCREENSAVER_NEVER_MS} off posture. Anything else — empty, garbage,
 * fractional, negative — falls back to {@link IDLE_TIMEOUT_MS}.
 */
export const IDLE_TIMEOUT_KEY = 'phlix.screensaver.idleMs';

/**
 * The EXPLICIT "Never" (screensaver off) posture — phlix-tizen-038 decided
 * that disabling the screensaver is a supported, documented choice, not an
 * accidental sentinel. The only way to reach it is persisting exactly this
 * value ({@link persistIdleTimeoutMs}); an absent key, an empty/blank
 * string, or any garbage still falls back to {@link IDLE_TIMEOUT_MS}, so
 * "Never" can never be the result of a mis-parse. While the window resolves
 * to it, the overlay arms NOTHING — no idle timer, no poll — and the pure
 * policy vetoes absolutely (belt to that braces).
 */
export const SCREENSAVER_NEVER_MS = 0;

/** True when a parsed idle window is the explicit Never (off) posture. */
export function isScreensaverNever(timeoutMs: number): boolean {
  return timeoutMs === SCREENSAVER_NEVER_MS;
}

/**
 * Remote-pickable idle windows (ms) offered by the Settings row, shortest
 * first. Strictly positive BY DESIGN: Never is not a preset (a row stepping
 * over 0 would render "0 min"), it joins only through the storage slot +
 * {@link persistIdleTimeoutMs}; the labeled settings-row surface is the
 * TvSettingsPage lane's follow-up (report-only from this step).
 */
export const IDLE_TIMEOUT_PRESETS_MS: readonly number[] = [
  60_000,
  120_000,
  180_000,
  300_000,
  600_000,
  1_800_000,
];

/** The minimal write surface {@link persistIdleTimeoutMs} needs from storage. */
export interface IdleStorageWrite {
  setItem(key: string, value: string): void;
}

/**
 * Persist a chosen idle window: the explicit {@link SCREENSAVER_NEVER_MS}
 * off posture, or a positive integer (the same floor
 * {@link resolveIdleTimeoutMs} enforces on read). Every other value —
 * negative, fractional, NaN — is refused. A successful write PUSHES the new
 * window through {@link onIdleWindowChange} so live overlays re-arm on the
 * write event itself, without waiting for a poll tick (phlix-tizen-061).
 * Returns whether the value was stored — a throwing storage (privacy mode)
 * reports false instead of crashing the Settings row.
 */
export function persistIdleTimeoutMs(storage: IdleStorageWrite, ms: number): boolean {
  if (ms !== SCREENSAVER_NEVER_MS && (!Number.isInteger(ms) || ms <= 0)) return false;
  try {
    storage.setItem(IDLE_TIMEOUT_KEY, String(ms));
    notifyIdleWindowChange(ms);
    return true;
  } catch {
    return false;
  }
}

/** Listener for event-driven idle-window updates (phlix-tizen-061). */
export type IdleWindowListener = (timeoutMs: number) => void;

const idleWindowListeners = new Set<IdleWindowListener>();

/**
 * Subscribe to idle-window changes: fires whenever {@link
 * persistIdleTimeoutMs} successfully writes a new window IN THIS CONTEXT,
 * so the overlay re-arms from the write event instead of re-reading storage
 * on its timer. Returns the unsubscribe seam — T-05 doctrine: every
 * subscriber removes itself on teardown.
 */
export function onIdleWindowChange(listener: IdleWindowListener): () => void {
  idleWindowListeners.add(listener);
  return () => {
    idleWindowListeners.delete(listener);
  };
}

/**
 * Deliver a freshly persisted window to every subscriber. Snapshot-iterated
 * (an unsubscribe during delivery cannot skip a peer) and each call is
 * individually wrapped: a broken listener can never turn a SUCCESSFUL write
 * into a reported failure — the storage truth already stands.
 */
function notifyIdleWindowChange(timeoutMs: number): void {
  for (const listener of [...idleWindowListeners]) {
    try {
      listener(timeoutMs);
    } catch {
      // Listener faults are not the writer's failure; see the docblock.
    }
  }
}

/**
 * Step the idle window through {@link IDLE_TIMEOUT_PRESETS_MS} (wrapping). A
 * current value that is not a preset (dev/QA override) snaps to the nearest
 * preset in the step direction. Never (0) is not on the ladder: stepping it
 * either direction escapes back into the presets, so a persisted-0 install
 * can always be re-enabled from the row.
 */
export function stepIdleTimeoutMs(current: number, direction: 1 | -1): number {
  const presets = IDLE_TIMEOUT_PRESETS_MS;
  const exact = presets.indexOf(current);
  if (exact >= 0) {
    return presets[(exact + direction + presets.length) % presets.length] as number;
  }
  if (direction === 1) {
    return presets.find((p) => p > current) ?? (presets[0] as number);
  }
  const lower = presets.filter((p) => p < current);
  return lower.length > 0 ? (lower[lower.length - 1] as number) : (presets[presets.length - 1] as number);
}

/** Body class present ONLY while the overlay is engaged (S523, jellyfin convention). */
export const IDLE_BODY_CLASS = 'screensaver-active';

/** Coarse cadence for the overlay's idle poll — idle windows are minutes, not frames. */
export const IDLE_TICK_MS = 1_000;

/** The minimal read surface {@link resolveIdleTimeoutMs} needs from storage. */
export interface IdleStorageRead {
  getItem(key: string): string | null;
}

/**
 * Parse (don't validate — Law 2) the persisted idle window into a trusted
 * number at the boundary: a positive integer window, or the explicit
 * {@link SCREENSAVER_NEVER_MS} off posture (the only value that may be zero —
 * and only when the stored string is a non-blank exact zero, never by
 * accident). Absent key, empty/blank string, non-numeric, fractional, or
 * negative values all yield the 180 s default; callers may trust the return
 * completely.
 */
export function resolveIdleTimeoutMs(storage: IdleStorageRead): number {
  const raw = storage.getItem(IDLE_TIMEOUT_KEY);
  if (raw === null) return IDLE_TIMEOUT_MS;
  const parsed = Number(raw);
  if (parsed === SCREENSAVER_NEVER_MS && raw.trim() !== '') return SCREENSAVER_NEVER_MS;
  if (!Number.isInteger(parsed) || parsed <= 0) return IDLE_TIMEOUT_MS;
  return parsed;
}

/** Every input the idle decision needs, already trusted (Law 2 applies inside too). */
export interface IdleDecision {
  /** Current epoch ms. */
  now: number;
  /** Epoch ms of the last routed key (or of the last observed playing tick). */
  lastActivityAt: number;
  /**
   * Parsed idle window from {@link resolveIdleTimeoutMs};
   * {@link SCREENSAVER_NEVER_MS} means the explicit off posture.
   */
  timeoutMs: number;
  /** True while the player reports active playback. */
  isPlaying: boolean;
}

/**
 * The WHOLE policy, pure: the screensaver engages iff playback is NOT active
 * and the idle window has fully elapsed. The explicit Never posture vetoes
 * absolutely (phlix-tizen-038): with the window resolved to
 * {@link SCREENSAVER_NEVER_MS} nothing ever engages — this is the belt to the
 * overlay's braces, which arms no timer at all while Never, so even a racy
 * in-flight tick cannot mis-fire after a mid-session switch to the row.
 * Active playback vetoes the overlay absolutely (burn-in risk class is the
 * STATIC surface, and a screensaver over a movie is simply wrong); a
 * paused/browsing install is eligible; any routed key resets `lastActivityAt`,
 * which resets this verdict to false.
 */
export function shouldEngageScreenSaver({
  now,
  lastActivityAt,
  timeoutMs,
  isPlaying,
}: IdleDecision): boolean {
  if (isScreensaverNever(timeoutMs)) return false;
  if (isPlaying) return false;
  return now - lastActivityAt >= timeoutMs;
}
