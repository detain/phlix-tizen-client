/**
 * appState — the Tizen platform lifecycle edge folded into the ONE visibility
 * vocabulary the re-sync duties already speak (S-tizen-029 / finding phlix-tizen-039).
 *
 * THE PROBLEM: every recovery duty in this client wakes on a hidden→visible
 * edge of a visibility source — the SyncPlay store's RT-104 standby liveness
 * watch and spent-ladder wait (`src/stores/useSyncPlayStore.ts`), the hub
 * relay's S510 visible-window retry and phlix-tizen-012 standby watch
 * (`src/api/hubRelay.ts`). On a real Samsung panel that edge was DOM
 * `visibilitychange` ONLY: `tizen.application.getCurrentApplication().
 * addAppStateListener` — the platform's documented pause/resume/app-control
 * lifecycle signal — was never registered (grep at finding time: zero hits in
 * `src/`), so on the paths where the webview lifecycle moves WITHOUT an
 * accompanying visibilitychange, the re-sync duties simply never wake.
 *
 * THE SHAPE: NOT a second dispatcher (the S535/DigitBuffer law). The platform
 * edge is folded INTO the existing `HubRelayVisibilitySource` contract by
 * {@link createPlatformVisibilitySource}, so every duty wakes from either
 * producer through the seam it already listens on. Off-platform (browser dev /
 * jsdom) the composite is never built: the factory hands back the plain
 * `document` BY IDENTITY and a no-op release, so a non-Tizen boot stays
 * byte-identical (the registerKeys silent-no-op law). Like every
 * other platform seam here there is NO `tizen.*` at import — the global is
 * resolved lazily through the same guarded `globalThis` idiom, and every
 * platform call is try/caught so a hostile profile can never break boot.
 *
 * AppState mapping (`tizen.application.AppState`):
 *  - 'pause' / 'app-control' → away: the composite reports 'hidden'. The HOME
 *    button parks the app in 'pause'; external control ('app-control') takes
 *    the panel away the same way — neither is a surface the user is watching.
 *  - 'resume' → foreground: the composite reports 'visible' — this is the edge
 *    the re-sync duties have been waiting for.
 *  - 'terminate' → IGNORED: the app is dying; there is nothing left to re-sync.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

import type { HubRelayVisibilitySource } from './api/hubRelay';
import { probeVisibilityDocument } from './envProbes';

/** The `tizen.application.AppState` values this client maps. */
export type TizenAppState = 'pause' | 'resume' | 'app-control' | 'terminate';

/** The subset of `tizen.application.getCurrentApplication()` this module touches. */
export interface TizenApplicationLike {
  addAppStateListener?(listener: (state: TizenAppState) => void): void;
  removeAppStateListener?(listener: (state: TizenAppState) => void): void;
}

/**
 * The minimal structural shape of the ambient `tizen` object we read from.
 * Declared per module (the registerKeys precedent): each platform
 * seam names ONLY the members it touches, so a drift in one API cannot be
 * masked by another seam's broader shape.
 */
export interface TizenLike {
  application?: {
    getCurrentApplication?(): TizenApplicationLike | null;
  };
}

/**
 * Resolve the current application object, or `null` when there is no platform
 * lifecycle edge in reach. A non-Tizen webview (browser dev, jsdom), a profile
 * without the Application API, and a `getCurrentApplication` that THROWS all
 * land on the same honest `null` (Law 1: guard the absent case first and
 * return — the `remote/registerKeys` precedent).
 */
export function resolveTizenApplication(tizenLike?: TizenLike | null): TizenApplicationLike | null {
  let tizen: TizenLike | undefined;
  try {
    tizen = tizenLike ?? (globalThis as { tizen?: TizenLike }).tizen;
    const app = tizen?.application?.getCurrentApplication?.();
    if (!app || typeof app.addAppStateListener !== 'function') return null;
    return app;
  } catch {
    return null;
  }
}

/**
 * Register `onState` with the platform and return a teardown releasing EXACTLY
 * that registration — the app-ready/teardown pairing AC#1 doctrine of
 * {@link installRemoteKeyRegistration}. On a non-Tizen webview (or a profile
 * whose registration throws) nothing is held: the teardown is a no-op and the
 * install never throws. `onState` itself is wrapped too — a duty that throws
 * must not break the platform's callback chain.
 */
export function installAppStateListener(
  onState: (state: TizenAppState) => void,
  tizenLike?: TizenLike | null
): () => void {
  const app = resolveTizenApplication(tizenLike);
  if (!app) return () => {};
  const listener = (state: TizenAppState): void => {
    try {
      onState(state);
    } catch {
      // Fail-soft: the platform delivered an edge; the duty's own recovery is
      // best-effort, never a reason to poison the callback chain.
    }
  };
  try {
    app.addAppStateListener!(listener);
  } catch {
    return () => {};
  }
  return () => {
    try {
      app.removeAppStateListener?.(listener);
    } catch {
      // Nothing actionable during teardown (unregisterRemoteKeys precedent).
    }
  };
}

/** What {@link createPlatformVisibilitySource} hands boot: the source to inject
 *  into every re-sync duty, plus the release for whatever platform
 *  registration the source holds. */
export interface PlatformVisibility {
  source: HubRelayVisibilitySource | null;
  release: () => void;
}

/**
 * The ONE visibility source boot injects into the store seam and the relay
 * config:
 *  - no platform edge in reach → the plain `document` BY IDENTITY (or `null`
 *    on a host with neither) and a no-op release — off-platform boot is
 *    byte-identical, the composite is never built;
 *  - platform edge present → a composite whose `visibilityState` reads
 *    'hidden' when the DOM says hidden OR the app is paused/app-controlled,
 *    and whose `'visibilitychange'` listeners wake from either producer.
 *    Repeated same-state platform callbacks are deduped (no phantom edge).
 *
 * Listeners added here are woken until `release()` runs; boot owns the
 * composite's lifetime through the teardown ledger (S-tizen-48 law), so the
 * platform registration can never outlive the boot that made it.
 */
export function createPlatformVisibilitySource(tizenLike?: TizenLike | null): PlatformVisibility {
  const doc = probeVisibilityDocument();
  const app = resolveTizenApplication(tizenLike);
  if (!app) return { source: doc, release: () => {} };

  let paused = false;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };

  const onDocEdge = () => notify();
  doc?.addEventListener('visibilitychange', onDocEdge);

  const releaseAppState = installAppStateListener((state) => {
    if (state === 'terminate') return; // the app is dying — nothing to re-sync
    const away = state === 'pause' || state === 'app-control';
    if (paused === away) return; // no state change — no edge, no phantom wake
    paused = away;
    notify();
  }, tizenLike ?? { application: { getCurrentApplication: () => app } });

  const source: HubRelayVisibilitySource = {
    get visibilityState() {
      if (paused) return 'hidden';
      return doc ? doc.visibilityState : 'visible';
    },
    addEventListener(_type: 'visibilitychange', listener: () => void) {
      listeners.add(listener);
    },
    removeEventListener(_type: 'visibilitychange', listener: () => void) {
      listeners.delete(listener);
    },
  };

  return {
    source,
    release: () => {
      releaseAppState();
      doc?.removeEventListener('visibilitychange', onDocEdge);
      listeners.clear();
    },
  };
}
