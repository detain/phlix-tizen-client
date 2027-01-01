/**
 * playbackMenu — the ONE shared state of the GREEN-key playback menu
 * (S-tizen-006 / finding tizen-006, owner ruling "wire tizen6" 2026-12-31).
 *
 * THE DEFECT this closes: the three picker routes (`chapters`,
 * `audio-tracks`, `subtitle-tracks`) were registered and page-tested but
 * unreachable by any viewer interaction — the TIZ-S19 deferral ("no in-app
 * entry point; the sealed @phlix/ui panels expose no seam"). The owner ruling
 * retired the deferral: the routes gain entry points from the player, and the
 * sealed bundle still has no menu seam to attach them to — so the entry is
 * the tizen idiom for a player menu, a remote color key. GREEN (404) opens
 * this menu on the player route; the menu's rows push the picker routes.
 *
 * WHY IT LIVES IN THIS FILE: the estate's overlay law (see the boot tail of
 * `main.ts`) — the menu is a separately mounted root app, the bridge that
 * raises it is a different root app, and the two speak through a module-level
 * ref read across roots by import identity. This is the `exitConfirm.ts`
 * pattern with the accept-effect half dropped: the menu raises nothing
 * destructive, so there is no one-shot accept voice — a row's answer IS a
 * navigation, which the overlay performs through the real router.
 *
 * THE LAWS THIS FILE HOLDS:
 *  - SINGLE WRITER FOR OPENING: only the bridge's GREEN case ever calls
 *    `openPlaybackMenu()` — and only after its live-gate (player route + a
 *    current media id) says the menu can actually do something. A menu that
 *    opens with nothing to reach is the dead affordance the silent-action
 *    law forbids.
 *  - THREE HONEST CLOSE VOICES, ONE EFFECT: `closePlaybackMenu()` retires the
 *    surface and touches no route. The voices are the overlay's own row
 *    (close-then-push, in that order — the menu must not outlive the
 *    navigation it starts), the BACK ladder's `modal-close` rung through
 *    `createPlaybackMenuLayer()` in `tizenBridge.ts`, and the route-leave
 *    guard (leaving the player closes what only the player can raise).
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { ref, type Ref } from 'vue';

/**
 * True WHILE the playback menu is on screen. A `Ref` rather than a plain
 * boolean because the menu is its own root app: the reactive import identity
 * is what lets the bridge (the only opener) and the overlay (the renderer)
 * share one truth without a store, a bus or an event listener — the exact
 * `exitConfirmPending` mechanism.
 */
export const playbackMenuPending: Ref<boolean> = ref(false);

/** Raise the menu. Idempotent: a second open is just the menu staying up. */
export function openPlaybackMenu(): void {
  playbackMenuPending.value = true;
}

/** Retire the menu. Idempotent, runs no navigation — BACK-cancel and the
 *  route-leave guard both land here, and neither may move the route. */
export function closePlaybackMenu(): void {
  playbackMenuPending.value = false;
}

/** Is the menu on screen right now? (The single-reader form of the ref.) */
export function playbackMenuIsOpen(): boolean {
  return playbackMenuPending.value;
}
