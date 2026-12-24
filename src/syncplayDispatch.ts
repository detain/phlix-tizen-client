/**
 * Tizen load-a-new-title dispatch point for hub-relay pending commands (S298).
 *
 * A delivered `pending_command` / `play_media` frame carries ONLY a media id +
 * title ("Alexa, play X"). Nothing in the app can play that until the player
 * LOADS it — the Tizen player page lives inside the sealed `@phlix/ui` bundle:
 * the ui's `resolvePendingMedia` player prop exists on the vendored `Player.vue`
 * surface (re-verified at the current pin), but it is a COMPONENT prop with no
 * `createPhlixApp` config seam, so this shell cannot supply it. This module is
 * therefore still the Tizen half of the ui's Player.vue load path: a watcher
 * over the
 * store's `pendingPlayMedia` slot that resolves the id to a `MediaItem` and
 * drives the shared `@phlix/ui` player store. Port ledger + mirror-lag duties
 * (M-TIZEN-08): `docs/ui-port-divergence.md`.
 *
 * - With a working `resolveMedia`, the id resolves to a `MediaItem`,
 *   `player.setCurrent()` loads it, `player.play()` starts it, and the store
 *   slot is consumed (cleared so a later session update cannot re-trigger).
 * - Resolution failure or a `null` item is NOT consumed immediately: the
 *   command stays in the store slot and `onUnresolved` is called so the host
 *   surfaces it (mirrors the ui's `pending-media` event fallback). The hold is
 *   BOUNDED, not permanent (phlix-tizen-058): after
 *   {@link PENDING_PLAY_SLOT_TTL_MS} the wiring drains THAT command from the
 *   slot silently — the notice already fired at refusal time, and a dead title
 *   must never pin the slot forever as a fake "pending play".
 * - A NEWER command may replace the one being resolved (the hub can push
 *   again while a slow resolution is in flight); the stale-resolution guard
 *   drops the result so the wrong title is never loaded (ui review fix).
 * - RESUME-VS-RESTART LAW (phlix-tizen-043): a hub/voice pending command is an
 *   explicit "play X NOW" request — a fresh-playback contract — so the item is
 *   loaded from zero (`resetPosition: true`) even when it is already mid-
 *   viewing; resuming from watch history is the browse path's job (ui's own
 *   PlayerPage). The `streamUrl` the load carries comes from the resolved
 *   item's OWN short-lived signed `stream_url` (no new request site), matching
 *   the ui watcher's shape exactly. See the call-site doc below.
 * - TIZ-17: a command whose `issuedAt` sits more than
 *   {@link PENDING_COMMAND_MAX_SKEW_S} from the TV clock (either way) is
 *   STALE — consumed without resolving, `onStale` notified, never played. The
 *   cross-server half of TIZ-17 lives at the socket (`api/hubRelay.ts`
 *   onmessage drops a frame whose `server_id` is not the bound server).
 *
 * The watcher is wired once at boot (`main.ts`) and lives for the app's
 * lifetime; `wirePendingPlayMediaDispatcher` returns an unwatch for tests and
 * teardown. Teardown is a DRAIN, not just a stop (S-tizen-005): the wiring
 * marks itself dead and consumes the slot, so a command adopted under one
 * identity can never auto-start under the next — including a `resolveMedia`
 * that is still in flight when the unwire lands (sign-out / rewire across a
 * slow resolution used to let the late result load + play anyway: the
 * slot-identity guard passed because the slot still held that very command).
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license MIT
 */

import { watch } from 'vue';
import type { MediaItem } from '@phlix/ui';
import type { PendingPlayMediaCommand } from './api/hubRelay';

/** The store surface this dispatcher touches (structural, for test fakes). */
export interface PendingPlayMediaStore {
  pendingPlayMedia: PendingPlayMediaCommand | null;
  consumePendingPlayMedia: () => void;
}

/** The player surface the dispatcher drives (structural, for test fakes). */
export interface PendingPlayMediaPlayer {
  /**
   * The dispatcher always passes BOTH options (phlix-tizen-043): the item's
   * own signed `stream_url` (empty when the server omitted it — never leave a
   * previous title's URL standing) with `resetPosition: true` (a hub/voice
   * "play X" restarts; see the resume-vs-restart law at the call site).
   */
  setCurrent: (media: MediaItem, opts?: { resetPosition?: boolean; streamUrl?: string }) => void;
  play: () => void;
}

/**
 * TIZ-17 — how far `issuedAt` may sit from the TV's clock, in seconds, before
 * a command is treated as stale. Deliberately generous: TV clocks drift (no
 * guaranteed NTP on a set that has been off the network), so the bound only
 * catches a genuinely old frame — a slot that sat unhandled, a replay — not a
 * clock a minute or two off. Symmetric: an `issuedAt` this far in the FUTURE
 * is equally implausible (a unit error, e.g. milliseconds, or a broken clock).
 * A frame without `issued_at` was already stamped "now" at the parse boundary,
 * so it is never stale here.
 */
export const PENDING_COMMAND_MAX_SKEW_S = 10 * 60;

/**
 * phlix-tizen-058 — how long an UNRESOLVED command may keep occupying the
 * `pendingPlayMedia` slot after `onUnresolved` fired, in ms.
 *
 * The slot stays filled on refusal deliberately (honest fallback: a host that
 * learns to play later within the window can still pick the command up), but
 * not forever — an unavailable title would otherwise pin the slot with the
 * command readable as a pending play until reboot. On expiry the wiring
 * consumes exactly the command it armed the timer for (identity-guarded: a
 * replacement command owns the slot by then and re-arms its own window). The
 * expiry is SILENT — the user surface already fired through `onUnresolved`.
 *
 * Deliberately one order of magnitude below the TIZ-17 skew window
 * ({@link PENDING_COMMAND_MAX_SKEW_S} in ms), so an expiring command can never
 * race the staleness law: the drain happens long before anything that command
 * could have become stale would be re-considered anyway.
 */
export const PENDING_PLAY_SLOT_TTL_MS = 30_000;

/** True when `issuedAt` (Unix s) is outside the {@link PENDING_COMMAND_MAX_SKEW_S}
 *  window around `nowMs`. Pure; exported for tests. */
export function isPendingCommandStale(
  issuedAt: number,
  nowMs: number,
  maxSkewS: number = PENDING_COMMAND_MAX_SKEW_S,
): boolean {
  return Math.abs(nowMs / 1000 - issuedAt) > maxSkewS;
}

export interface PendingPlayMediaDeps {
  /** Resolve a bare media id to a playable item; `null`/throw = unresolved. */
  resolveMedia: (
    command: { mediaId: string; title: string },
  ) => Promise<MediaItem | null> | MediaItem | null;
  /** The shared @phlix/ui player store (or a structural fake). */
  player: PendingPlayMediaPlayer;
  /** Called when a command could NOT be loaded (resolver failed / no item).
   *  The store slot is deliberately NOT consumed in that case, so the host
   *  can pick the command up later — the hold is bounded by
   *  {@link PENDING_PLAY_SLOT_TTL_MS} (phlix-tizen-058), after which the slot
   *  is drained silently. Hosts surface the refusal here; production wires
   *  this to the S510 notice lane (`main.ts`). */
  onUnresolved?: (command: PendingPlayMediaCommand) => void;
  /** Called when a command arrived too far from the TV's clock (see
   *  {@link PENDING_COMMAND_MAX_SKEW_S}). The slot IS consumed in that case —
   *  a stale command must never start playback later. */
  onStale?: (command: PendingPlayMediaCommand) => void;
  /** Clock seam (ms since epoch); defaults to `Date.now`. */
  now?: () => number;
}

/**
 * Watch the store's `pendingPlayMedia` slot and load the title on arrival.
 *
 * Returns an unwatch function. The watcher mirrors the ui's Player.vue load
 * path exactly: resolve → setCurrent (restart from zero + the item's own
 * signed stream URL, per the resume-vs-restart law) → play → consume, with
 * the stale-resolution guard (a newer command wins over a slow resolution).
 */
export function wirePendingPlayMediaDispatcher(
  store: PendingPlayMediaStore,
  deps: PendingPlayMediaDeps,
): () => void {
  // phlix-tizen-058 — the ONE armed slot-expiry drain for this wiring (at most
  // one command can occupy the slot, so one handle is exact). Re-armed per
  // refused command; cleared whenever the slot changes identity or empties,
  // and on teardown.
  let slotExpiry: ReturnType<typeof setTimeout> | null = null;
  // S-tizen-005 — teardown deadens this wiring: an `resolveMedia` still in
  // flight when the host unwires (sign-out / rewire) must never complete its
  // load afterwards. The slot-identity guard alone would PASS in exactly
  // that case — the slot still holds the very command being resolved — so a
  // late result would setCurrent + play under the next identity. `dead`
  // drops every post-await effect of this wiring.
  let dead = false;
  const clearSlotExpiry = () => {
    if (slotExpiry !== null) {
      clearTimeout(slotExpiry);
      slotExpiry = null;
    }
  };
  const unwatch = watch(
    () => store.pendingPlayMedia,
    async (command) => {
      // Any slot transition — a replacement command or a clear — supersedes the
      // previously armed expiry; a refused command re-arms its own below.
      clearSlotExpiry();
      if (!command) return;
      // TIZ-17 — staleness guard BEFORE any resolution: an old "Alexa, play X"
      // must not suddenly start a title. Consumed (not left in the slot) so
      // nothing can pick it up later; the host is told via onStale.
      if (isPendingCommandStale(command.issuedAt, (deps.now ?? Date.now)())) {
        store.consumePendingPlayMedia();
        deps.onStale?.(command);
        return;
      }
      let item: MediaItem | null;
      try {
        item = await deps.resolveMedia({ mediaId: command.mediaId, title: command.title });
      } catch {
        item = null; // resolution failure falls back to onUnresolved, like null
      }
      // A newer command may have replaced this one while the resolver ran —
      // applying a STALE resolution would load the wrong title. S-tizen-005:
      // teardown mid-flight is the same hazard in the other direction — the
      // wiring is dead, so the result is dropped even though the slot may
      // still hold this very command.
      if (dead || store.pendingPlayMedia !== command) return;
      if (item) {
        // RESUME-VS-RESTART LAW (phlix-tizen-043), recorded here where it binds:
        // a hub/voice pending command is an EXPLICIT "play X NOW" request — a
        // fresh-playback contract — so the title starts from zero
        // (resetPosition: true) even if it is already mid-viewing. Resuming
        // from watch history is the browse path's job: ui's PlayerPage mounts
        // the same store with `resetPosition: false` and hydrates the saved
        // position, while its own pendingPlayMedia watcher resets. This call
        // mirrors that watcher exactly (verified against the vendored bundle
        // at the current pin), streamUrl included.
        // The URL is the resolved item's OWN short-lived signed `stream_url`
        // (no new request site — same data-already-on-the-item law as the
        // NEXT resolver in tizenBridge.ts). An absent URL is passed as ''
        // rather than omitted, like ui's `?? ""`: omitting would leave the
        // PREVIOUS title's stream URL in the store (the player store only
        // writes `streamUrl` when the option `!== undefined`); an empty write
        // is honest — no URL, forced re-resolution — where a stale one plays
        // the wrong stream under the new title's chrome.
        deps.player.setCurrent(item, {
          resetPosition: true,
          streamUrl: item.stream_url ?? '',
        });
        deps.player.play();
        store.consumePendingPlayMedia();
        return;
      }
      deps.onUnresolved?.(command);
      // phlix-tizen-058 — bounded hold. The notice fired above; from here the
      // command may be picked up (a newer frame replaces it, or a host with a
      // later play path reads the slot) only within the TTL window. Identity
      // guard: only THIS command's drain, and the watcher's start-of-callback
      // clear already un-armed it if the slot moved on in the meantime.
      slotExpiry = setTimeout(() => {
        slotExpiry = null;
        if (store.pendingPlayMedia === command) {
          store.consumePendingPlayMedia();
        }
      }, PENDING_PLAY_SLOT_TTL_MS);
    },
  );
  return () => {
    if (dead) return;
    dead = true;
    clearSlotExpiry();
    // S-tizen-005 — drain the pending slot at teardown. A command adopted
    // under this identity (unhandled, or held inside the phlix-tizen-058
    // pick-up window) must not auto-start under the next one: the unwatch
    // alone leaves it sitting in the slot, and a survivor of the rewire is
    // only ever re-considered when some other path reads the slot. The
    // drain is SILENT — this is a lifecycle close, not a refusal; the
    // onUnresolved notice already fired at refusal time if it ever did.
    if (store.pendingPlayMedia) store.consumePendingPlayMedia();
    unwatch();
  };
}
