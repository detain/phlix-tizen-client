/**
 * Tizen TV client platform bridge: remote, voice and BACK-ladder wiring.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

import { usePlayerStore } from '@phlix/ui';
import { ref, type App as VueApp, type Ref } from 'vue';
import type { Pinia } from 'pinia';
import type { Router } from 'vue-router';
// S-tizen-018 (finding tizen-054): the singleton is installed EXPLICITLY —
// importing this module no longer wires globals as a side effect. Boot calls
// `installRemoteManager()` at the head of `bootInto` (the ordering law: the
// document listener must exist before @phlix/ui mounts the player); the
// install here is the same idempotent call for a bridge installed standalone.
import { installRemoteManager, type ActionEvent, type RemoteManager } from './remote/RemoteManager';
import KeyMapping, { type ActionName } from './remote/KeyMapping';
import { installRemoteKeyRegistration, type TvInputDeviceLike } from './remote/registerKeys';
import { installVoiceControlRegistration, type VoiceControlLike } from './voiceControl';
import {
  closeStagedBackLayers,
  createLayerFocusStack,
  decideBackRung,
  findScrolledRow,
  isAppRootRoute,
  openBackLayers,
  type BackLayer,
  type LayerFocusStack,
  type RowNode
} from './remote/backPolicy';
import {
  defaultExitConfirmGate,
  type ExitConfirmGate
} from './exitConfirm';
// S-tizen-006 (finding tizen-006, owner ruling "wire tizen6"): the GREEN-key
// playback menu's shared state — the bridge is its ONLY opener, the root-
// mounted overlay is its renderer, and the BACK ladder dismisses it. Same
// cross-root-app ref-import mechanism as `./exitConfirm`.
import {
  closePlaybackMenu,
  openPlaybackMenu,
  playbackMenuIsOpen
} from './playbackMenu';
import { FOCUSABLE_SELECTOR, FOCUS_TRAP_SELECTOR, RATING_MODAL_SELECTOR } from './spatial/focusCandidates';

/**
 * The BACK ladder's layer probes and the spatial candidate pool's confinement
 * selectors are ONE vocabulary (S-tizen-04 / finding phlix-tizen-004): both
 * attributes live as single-source constants in `spatial/focusCandidates.ts`
 * — `data-focus-trap`, which @phlix/ui's `useFocusTrap` stamps on every modal
 * surface it guards, and `data-rating-modal`, the M-TIZEN-18 overlay root.
 * A mounted layer therefore both closes under BACK (the rungs below) and
 * owns the D-pad pool (the watcher scopes candidates to its subtree), so a
 * press can never navigate what the ladder can dismiss.
 * W-min173 truth-note (M-TIZEN-04): the client-owned `RatingModal.vue` that
 * produced `[data-rating-modal]` was deleted as an orphan — no code path ever
 * mounted it, and the live rating surface ships inside the sealed ui
 * MediaDetailPage chunk. The probe is therefore INERT today and kept
 * deliberately: if a rating modal ever renders again (client-side or from a
 * future ui bundle carrying the attribute), the closable-layer semantics must
 * already be in the ladder AND in the pool confinement, not re-derived.
 * Re-exported here so bridge consumers keep importing the layer vocabulary
 * from the bridge entry point (the S-46/S-62 chain builds on these names).
 */
export { FOCUS_TRAP_SELECTOR, RATING_MODAL_SELECTOR };

// S-tizen-017 (findings phlix-tizen-022/051/052): the remote + player seams are
// now `Pick<>` slices of the REAL types (the landed `RemoteManager` class and
// the @phlix/ui player store declaration), not hand-written wish-shapes. A
// `Pick<>` is checked against its source at every typecheck, so a rename or
// signature drift upstream reddens `npm run typecheck` — the old standalone
// interfaces plus their double-hop hand-off casts let exactly that drift
// compile green and fail at runtime. The remaining local structural types
// (BridgeRouter / BridgeRoute / BridgeQualityMenu) keep their shape because
// their sources are vue-router/ui surfaces the fake seam deliberately narrows;
// the point here is that the two SINGLETON hand-offs no longer launder through
// a double-hop cast.

/** The player store instance @phlix/ui's `usePlayerStore` definition yields. */
type PhlixPlayerStore = ReturnType<typeof usePlayerStore>;

export interface BridgeRemote extends Pick<RemoteManager, 'on'> {
  /**
   * The unsubscribe fallback the bridge feature-detects (`typeof remote.off
   * === 'function'`). `RemoteManager.on` always returns an unsubscribe fn
   * today, but the seam stays optional-by-declaration so a remote without it
   * (the `remoteNoUnsub` fake path) remains expressible — typed off the real
   * method, never a hand-rolled union.
   */
  off?: RemoteManager['off'];
}

/**
 * The store seams the bridge actually touches, picked from the REAL
 * ui player store: `playing`/`volume` are the Pinia-UNWRAPPED members at store
 * level (boolean/number, not refs); `setVolume` CLAMPS to 0..1 and auto-unmutes
 * above 0 (the store's own law); `next` needs the resolver because calling it
 * with none would write an EMPTY streamUrl — the resolver reads `stream_url`
 * off the queue item already in the store (no new request site). `current`
 * joined at S-tizen-006 (finding tizen-006): the GREEN playback-menu live-gate
 * reads the playing item's id — without one, no picker route could resolve its
 * target, so the menu must not open (nor echo).
 */
export type BridgePlayer = Pick<
  PhlixPlayerStore,
  | 'playing'
  | 'play'
  | 'pause'
  | 'closePlayer'
  | 'seekBy'
  | 'volume'
  | 'setVolume'
  | 'toggleMute'
  | 'next'
  | 'current'
>;

export interface BridgeRouter {
  push: (_to: string) => unknown;
  back: () => void;
  /**
   * vue-router's navigation hook (present on every real router, absent from
   * the bridge's minimal fakes). S-tizen-46: the quality route-leave guard
   * registers itself through this seam inside `wireTizenBridge`, beside the
   * `qualityLayer` choke it must run — feature-detected, never assumed.
   */
  afterEach?: (_guard: (_to: BridgeRoute) => void) => () => void;
}

export interface BridgeRoute {
  name?: string | symbol | null;
  /** vue-router's route path (the fakes carry it; the root rung reads it). */
  path?: string;
  /** vue-router's path+query+hash — the inert-walk key prefers it so a genuine
   *  query-step back is observed as movement (w12: RT-098). */
  fullPath?: string;
}

/**
 * S-tizen-62 (finding phlix-tizen-093) — THE typed one-boundary choke for the
 * pinia/router hand-off @phlix/ui exposes as untyped global properties.
 *
 * The root cause is upstream and stays there: `createPhlixApp` returns a plain
 * Vue app whose `config.globalProperties` is vue's untyped record — ui offers
 * no typed accessor for the active pinia/router (finding's Upstream note:
 * Outside TS#2). Every consumer that reached through that escape hatch was a
 * silent `any`: renames or signature drift compiled green and failed at
 * runtime, and each site hand-rolled its own double-hop (`unknown`) cast
 * wish-shape.
 * While ui carries no seam, the ONLY sanctioned reads of the two properties
 * are here — one boundary, two single-hop asserted conversions (`as Pinia`,
 * `as Router`), and every downstream site types against the real classes.
 * When ui eventually exports typed accessors, this function's body is the
 * single point of change (pin test in tests/unit/tizenBridge.test.ts enforces
 * the choke stays the only read site in src).
 */
export interface PhlixAppContext {
  /** The app's active pinia, installed by createPhlixApp. */
  pinia: Pinia;
  /** The app's active vue-router instance, installed alongside it. */
  router: Router;
}

export function readPhlixAppContext(app: VueApp): PhlixAppContext {
  return {
    pinia: app.config.globalProperties.$pinia as Pinia,
    router: app.config.globalProperties.$router as Router,
  };
}

/**
 * The on-screen stream-quality picker (@phlix/ui's `QualityMenu`, rendered as a
 * `Select` combobox inside the player chrome). It only appears when there are
 * ≥2 switchable hls.js rungs, so `isAvailable()` is the guard the bridge checks
 * before entering quality-selection mode. Structurally typed (like the other
 * bridge deps) so `wireTizenBridge` can be exercised with a fake.
 */
export interface BridgeQualityMenu {
  /** True when the QualityMenu is actually on screen (a real quality choice). */
  isAvailable(): boolean;
  /** True while quality-selection mode is active (menu focused/open). */
  isActive(): boolean;
  /** Enter quality mode: focus + open the QualityMenu so the D-pad drives it. */
  activate(): void;
  /** Leave quality mode: close the menu + hand the D-pad back to the player. */
  deactivate(): void;
}

/**
 * Shared, framework-global reactive flag: true while the TV remote has the
 * on-screen QualityMenu focused for D-pad selection. `SpatialNavHost.vue` reads
 * it (to keep spatial-nav out of the way) and the RemoteManager suppression
 * guard reads it (to stop the player's own Arrow shortcuts) — a single source
 * of truth both the bridge and the (separately-mounted) spatial-nav host share.
 */
export const qualityMenuActive: Ref<boolean> = ref(false);

/**
 * Review M5 — the toast-echo gate for YELLOW. `true` iff the LAST YELLOW
 * keydown performed its quality-menu function (player route + menu active or
 * available). `ActionToastOverlay` captions YELLOW only when this says so:
 * the color button exists on every remote, and pressing it on the home
 * screen used to echo a "Yellow" toast for an action that did nothing — the
 * silent-action law's context-dependent sibling (the static set can only
 * carry always-dead actions; this one lives or dies by route + menu state).
 * Written only by the bridge's YELLOW case, read only by the caption layer.
 */
export const lastYellowWasLive: Ref<boolean> = ref(false);

/**
 * S-tizen-006 (finding tizen-006, owner ruling "wire tizen6") — the
 * toast-echo gate for GREEN, YELLOW's model for the playback menu: `true` iff
 * the LAST GREEN keydown performed its function (player route AND a current
 * media id, without which no picker row could resolve its target). Written
 * only by the bridge's GREEN case, read only by the caption layer.
 */
export const lastGreenWasLive: Ref<boolean> = ref(false);

/**
 * S-tizen-023 (finding tizen-031) — the toast-echo gate for the transport /
 * volume / mute keys, YELLOW's live-gate model extended to the rest of the
 * player-state vocabulary: `true` iff the LAST press of a
 * `PLAYER_ROUTE_ONLY_ACTIONS` member actually reached the player (the route
 * was `player`). Off that route the player store is not on screen, so a press
 * neither acts (the bridge drops it before the switch) nor may echo — before
 * this gate, pressing MUTE on the home screen flipped a mute the viewer could
 * neither see nor undo, and every such press captioned a surface that was not
 * there. Written only by the bridge's gate, read only by the caption layer —
 * the same boot-order law as `lastYellowWasLive` holds: the bridge listener
 * is registered before the overlay mounts (main.ts), so on the same emit the
 * overlay always reads THIS press's verdict, never a stale one.
 */
export const lastTransportWasLive: Ref<boolean> = ref(false);

/** CSS selector for the QualityMenu's Select trigger inside the player chrome. */
const QUALITY_TRIGGER_SELECTOR = '.quality-menu .phlix-select__trigger';

/**
 * Remote keys whose default player action (seek / volume) must be suppressed
 * while quality mode is active, so the focused QualityMenu Select owns the
 * D-pad. ENTER is omitted — the player has no ENTER shortcut, and the Select
 * needs it to confirm a rung.
 */
export const QUALITY_NAV_KEYS: ReadonlySet<ActionName> = new Set<ActionName>([
  'LEFT',
  'RIGHT',
  'UP',
  'DOWN'
]);

/**
 * The bridge's OWN declared action vocabulary (phlix-tizen-095).
 *
 * `KeyMapping.ActionName` used to be a bare `string` alias, so the old
 * switch's `default: break` could never be proven exhaustive — a new action
 * added to the KEY_MAP would reach here and SILENTLY no-op forever. The two
 * lists below + the typed classifier in `wireTizenBridge` turn that into a
 * COMPILE-TIME tripwire: growing `BRIDGED_ACTION_NAMES` without adding the
 * matching case fails vue-tsc on the `never` assignment, and growing the
 * KEY_MAP with a name in neither list is caught by the census pin in
 * `tizenBridge.test.ts` (bridged ∪ non-bridged == every immediate/repeatable
 * name the KEY_MAP can dispatch, plus the parked DIGIT_COMMIT drain).
 * Since S-tizen-004 (finding tizen-004) the alias is the CLOSED literal union,
 * so the `satisfies readonly ActionName[]` clauses below are now a real check,
 * not a formality: a misspelled name in either list fails vue-tsc.
 *
 * Kept deliberately in sync with the switch's handled cases: PLAY,
 * PLAY_PAUSE, PAUSE, STOP, FAST_FORWARD, REWIND, NEXT, VOLUME_UP,
 * VOLUME_DOWN, MUTE, BACK, HOME, YELLOW, GREEN.
 */
export const BRIDGED_ACTION_NAMES = [
  'PLAY',
  'PLAY_PAUSE',
  'PAUSE',
  'STOP',
  'FAST_FORWARD',
  'REWIND',
  'NEXT',
  'VOLUME_UP',
  'VOLUME_DOWN',
  'MUTE',
  'BACK',
  'HOME',
  'YELLOW',
  'GREEN'
] as const satisfies readonly ActionName[];
export type BridgedActionName = (typeof BRIDGED_ACTION_NAMES)[number];

/**
 * Actions KeyMapping CAN dispatch onto the bus that the bridge intentionally
 * does not handle — listed, not missing:
 *  - CHANNEL_UP / CHANNEL_DOWN: live-TV zap-guard swallow (S509 keeps them
 *    registered at the platform; a stream client has no channel to change).
 *  - DIGIT_COMMIT: the S535 routed-digit drain is parked (S-tizen-31); the
 *    queue is maintained, no consumer acts on the commit yet.
 */
export const NON_BRIDGED_ACTION_NAMES = [
  'CHANNEL_UP',
  'CHANNEL_DOWN',
  'DIGIT_COMMIT'
] as const satisfies readonly ActionName[];
export type NonBridgedActionName = (typeof NON_BRIDGED_ACTION_NAMES)[number];

const BRIDGED_ACTION_SET: ReadonlySet<ActionName> = new Set<ActionName>(BRIDGED_ACTION_NAMES);
const NON_BRIDGED_ACTION_SET: ReadonlySet<ActionName> = new Set<ActionName>(NON_BRIDGED_ACTION_NAMES);

/**
 * S-tizen-023 (finding tizen-031) — the subset of the bridge's vocabulary
 * that acts ONLY on the player route: every bridged name that mutates player
 * state. BACK and HOME navigate and therefore answer everywhere; YELLOW owns
 * its own route+menu live-gate. The rest act on a store the viewer cannot see
 * off the `player` route, so the bridge gate in `wireTizenBridge` drops them
 * there (and publishes the verdict for the caption layer via
 * `lastTransportWasLive`). A pinned subset of BRIDGED_ACTION_NAMES — growing
 * the switch with a new state-mutating case means growing this set, which the
 * census pin in `tizenBridge.test.ts` checks both ways.
 */
export const PLAYER_ROUTE_ONLY_ACTIONS: ReadonlySet<ActionName> = new Set<ActionName>([
  'PLAY',
  'PLAY_PAUSE',
  'PAUSE',
  'STOP',
  'FAST_FORWARD',
  'REWIND',
  'NEXT',
  'VOLUME_UP',
  'VOLUME_DOWN',
  'MUTE'
] satisfies readonly BridgedActionName[]);

/**
 * S-tizen-004 (finding tizen-004): narrow an incoming bus action to the
 * bridge's declared vocabulary. This replaces the blind `as BridgedActionName`
 * cast the classifier used before — with `ActionName` now a real literal
 * union, a guard is what lets the switch's `never`-tripwire carry the full
 * type-level weight (a cast could hide a name the lists drifted out of step
 * with the KEY_MAP; this cannot).
 */
function asBridgedAction(key: ActionName): BridgedActionName | null {
  return BRIDGED_ACTION_SET.has(key) ? (key as BridgedActionName) : null;
}

function findQualityTrigger(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  return document.querySelector<HTMLElement>(QUALITY_TRIGGER_SELECTOR);
}

/**
 * The real, DOM-backed QualityMenu controller used at runtime. It drives
 * @phlix/ui's `Select` purely through the DOM (focus / native click), so no
 * changes to the sealed @phlix/ui player are needed: focusing the trigger and
 * opening the listbox lets the Select's OWN combobox keydown handler own
 * Arrow/Enter/Escape navigation.
 *
 * The shared flag is kept in lock-step with the Select's REAL open/closed state
 * rather than tracked as an independent boolean that can drift: `activate()`
 * observes the trigger's `aria-expanded`, so however the listbox closes — ENTER
 * selecting a rung, Escape, an outside click, or the explicit `deactivate()` —
 * the flag is cleared exactly once, at the single choke point `close()`. That
 * closes the finding where a normal ENTER-select left `suppressPropagation`
 * armed and the player's seek/volume arrows permanently dead.
 *
 * This observer only covers ONE of the two orthogonal ways the menu can go
 * away: the Select closing ITSELF while the trigger element still exists in
 * the DOM. It CANNOT see the other way — the player/route being torn down out
 * from under an open menu (e.g. HOME), which removes the trigger with no
 * `aria-expanded` mutation to observe. That second case is handled entirely
 * separately, by the `router.afterEach` guard `wireTizenBridge` registers
 * beside its `qualityLayer` choke (S-tizen-46: the guard runs the close()
 * choke, not a bare deactivate, so the opener the YELLOW press pushed into
 * focus memory is popped on the way out).
 * Both paths call this same `close()`, so do not "simplify" this into a single
 * mechanism — a version that only handled one of them is exactly how the
 * ENTER-select bug (above) and the stuck-on-HOME bug were introduced.
 */
export function createDomQualityMenu(state: Ref<boolean> = qualityMenuActive): BridgeQualityMenu {
  // Observes the trigger's aria-expanded so a Select that closes ITSELF (rung
  // select / Escape / blur) still tears the flag down. Held per-instance so
  // repeated activate/deactivate cycles never leak an observer.
  let expandedObserver: MutationObserver | null = null;

  const stopObserving = (): void => {
    expandedObserver?.disconnect();
    expandedObserver = null;
  };

  // The SINGLE place the flag is cleared. Idempotent and safe when the trigger
  // has already been removed from the DOM (e.g. the player unmounted on HOME /
  // route change): it just drops the observer and clears the flag.
  const close = (): void => {
    const trigger = findQualityTrigger();
    // Toggle the listbox closed if it is still open, then release focus so the
    // player's Arrow seek/volume shortcuts resume.
    if (trigger && trigger.getAttribute('aria-expanded') === 'true') trigger.click();
    trigger?.blur();
    stopObserving();
    state.value = false;
  };

  return {
    isAvailable: () => findQualityTrigger() != null,
    isActive: () => state.value,
    activate(): void {
      const trigger = findQualityTrigger();
      if (!trigger) return;
      state.value = true;
      trigger.focus();
      // Open the listbox right away so the rungs are visible; from here the
      // Select's combobox keydown handler (target phase) owns navigation.
      if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
      // Sync the flag to the Select's real state: when it flips aria-expanded
      // back off 'true' (the Select closed itself — the ENTER-select case), run
      // the same teardown as an explicit deactivate. Attached AFTER the open
      // click so the open transition itself is not read as a close.
      stopObserving();
      if (typeof MutationObserver !== 'undefined') {
        expandedObserver = new MutationObserver(() => {
          if (findQualityTrigger()?.getAttribute('aria-expanded') !== 'true') close();
        });
        expandedObserver.observe(trigger, {
          attributes: true,
          attributeFilter: ['aria-expanded']
        });
      }
    },
    deactivate(): void {
      close();
    }
  };
}

/** Single-tap seek jump (seconds); held keys jump further. */
const SEEK_STEP_SECONDS = 10;
const SEEK_STEP_REPEAT_SECONDS = 30;

/**
 * Volume step per VOLUME_UP/DOWN press (M-TIZEN-09) — EXACTLY the vendored
 * player's own ArrowUp/Down step (0.05, @phlix/ui v0.99.10 shortcuts module),
 * so remote and keyboard idiom cannot disagree. The store's `setVolume`
 * clamps 0..1 and auto-unmutes when raising above zero; the bridge forwards.
 */
const VOLUME_STEP = 0.05;

/** The focusable shape @phlix/ui's focus trap itself accepts (useFocusTrap.ts) —
 * row-snap "item 0" focuses the first node a spatial stop could ever land on.
 * Single source now lives in `spatial/focusCandidates.ts` (C27), shared with
 * the spatial candidate watcher so both consume the identical interactive set. */

/**
 * Attribute the S520 QuickConnectPanel puts on its full-bleed takeover root
 * WHILE visible (C16 / tizen__casualgamer). The BACK ladder probes it so the
 * pairing card is a closable layer, never the wall that forces `exit-app`.
 */
export const QUICK_CONNECT_SELECTOR = '[data-quick-connect-panel]';

/** The structural slice of the ambient `tizen` object the EXIT rung may need. */
interface TizenApplicationLike {
  application?: {
    getCurrentApplication?: () => { exit?: () => void } | null;
  } | null;
}

/**
 * The ambient `tizen` slice the installer forwards to its two subsystems: the
 * union of their structural reads (S-tizen-017 / finding phlix-tizen-022).
 * Each module consumes ONLY its own member — `remote/registerKeys` reads
 * `tvinputdevice`, `voiceControl` reads `voicecontrol`, and both feature-
 * detect independently — and a value of this width is assignable to BOTH
 * modules' `TizenLike` by plain subtyping (extra optional members are
 * allowed), so the hand-off needs no cast. The old shape declared the
 * parameter as the tvinputdevice `TizenLike` and laundered it into the voice
 * one through a double-hop `unknown` cast — a rename in either subsystem's
 * structural type compiled green and failed at registration.
 */
interface BridgeTizenLike {
  tvinputdevice?: TvInputDeviceLike;
  voicecontrol?: VoiceControlLike;
}

/**
 * Zombie-webview exit (AD-10 / folded AD-28): the platform call is
 * `tizen.application.getCurrentApplication().exit()`, resolved LAZILY through
 * optional chaining so a non-Tizen webview (browser dev, jsdom) is a silent
 * no-op — the module never touches `tizen.*` at import or on any other path.
 */
export function defaultExitApplication(): void {
  const tizenGlobal = (globalThis as { tizen?: TizenApplicationLike }).tizen;
  tizenGlobal?.application?.getCurrentApplication?.()?.exit?.();
}

/** Default row-snap probe: walk up from the focused node to a scrolled shelf. */
function activeScrolledRow(): RowNode | null {
  if (typeof document === 'undefined') return null;
  // S-tizen-017: `instanceof` narrowing replaces the double-hop cast — an
  // `Element` genuinely satisfies the structural `RowNode` (scroll geometry +
  // parentElement), and a null / non-Element focus narrows to "no row".
  const focus = document.activeElement;
  return focus instanceof Element ? findScrolledRow(focus) : null;
}

/** Default row-snap executor: pan the row home and focus its first item. */
function snapRowToStart(row: RowNode): void {
  // S-tizen-017: the pan+focus needs the real `HTMLElement` surface, so the
  // structural node is GATED with instanceof, not cast — a RowNode that is not
  // an HTMLElement stays inert instead of pretending.
  if (!(row instanceof HTMLElement)) return;
  row.scrollLeft = 0;
  row.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus();
}

/**
 * Generic modal-close layer for the `[data-focus-trap]` surfaces @phlix/ui
 * owns: it has no exported close handle, but every trap guards with a keydown
 * handler that runs its component's `onEscape`, so BACK is dispatched as the
 * Escape key the trap already understands. Closing (and its own focus return)
 * stays the modal's business — the bridge only rings the bell.
 */
export function createFocusTrapLayer(): BackLayer {
  return {
    id: 'ui-focus-trap',
    isOpen(): boolean {
      return typeof document !== 'undefined' && document.querySelector(FOCUS_TRAP_SELECTOR) !== null;
    },
    close(): void {
      if (typeof document === 'undefined') return;
      const trap = document.querySelector(FOCUS_TRAP_SELECTOR);
      if (!trap) return;
      const target = trap.contains(document.activeElement) ? document.activeElement ?? trap : trap;
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    }
  };
}

/**
 * The quick-connect takeover card (S520 / C16) as a closable BACK layer. The
 * panel renders full-bleed at `z-index: 12000`, so WHILE it is on screen it is
 * unconditionally the topmost surface — this layer therefore ranks above the
 * generic ui focus-trap probe, whose invisible-under-the-takeover modal must
 * not steal the press. Same ring-the-bell contract as the trap layer: BACK
 * dispatches an Escape keydown ON the panel root and the panel's own
 * `@keydown.escape` handler decides what closing means (stop the ceremony,
 * retire the surface, expose the password form). TV law: BACK always escapes —
 * a pairing card must never leave `exit-app` as the only "dismiss".
 */
export function createQuickConnectLayer(): BackLayer {
  return {
    id: 'quick-connect',
    isOpen(): boolean {
      return typeof document !== 'undefined' && document.querySelector(QUICK_CONNECT_SELECTOR) !== null;
    },
    close(): void {
      if (typeof document === 'undefined') return;
      const panel = document.querySelector(QUICK_CONNECT_SELECTOR);
      if (!panel) return;
      panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    }
  };
}

/**
 * The rating modal (historically the client-owned RatingModal.vue at z-9999;
 * INERT since W-min173 — see the layer-vocabulary block at the top of this
 * module for why the selector is kept) as a closable BACK layer
 * (M-TIZEN-18, tizen__writer MAJOR #6). Same ring-the-bell contract as the
 * quick-connect layer: BACK dispatches an Escape keydown ON the overlay root
 * and the modal's own document-level Escape handler decides what closing
 * means (emit `close`; the host unmounts). Without this layer the ladder
 * fell past modal-close straight into `history-back` — the page underneath
 * navigated while the modal the viewer wanted gone stayed up. Ranking sits
 * between the two neighbors by z-order reality: BELOW the full-bleed
 * z-12000 quick-connect takeover (the visible card answers first) and ABOVE
 * the generic ui focus-trap probe (this overlay covers trap surfaces).
 */
export function createRatingModalLayer(): BackLayer {
  return {
    id: 'rating-modal',
    isOpen(): boolean {
      return typeof document !== 'undefined' && document.querySelector(RATING_MODAL_SELECTOR) !== null;
    },
    close(): void {
      if (typeof document === 'undefined') return;
      const overlay = document.querySelector(RATING_MODAL_SELECTOR);
      if (!overlay) return;
      overlay.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    }
  };
}

/**
 * S-tizen-003 (finding tizen-003) — the exit-confirmation card as a closable
 * BACK layer. The card is the surface the ladder itself raises at the app
 * root, so it must answer a BACK like every other layer: while it is up, the
 * next press takes the `modal-close` rung and CANCELS the exit (the route
 * stays exactly where it was — no exit, no navigation). Ranking: FIRST among
 * the bridge-owned layers, above the z-12000 quick-connect takeover, because
 * the card only exists while it is the thing the viewer must answer to.
 * `close()` here is the cancel voice of `./exitConfirm`, not a second path to
 * the platform — the only accept voice is the card's own button, which runs
 * the exit seam this wiring handed the gate.
 */
export function createExitConfirmLayer(
  gate: ExitConfirmGate = defaultExitConfirmGate
): BackLayer {
  return {
    id: 'exit-confirm',
    isOpen: () => gate.isOpen(),
    close: () => {
      gate.cancel();
    }
  };
}

/**
 * S-tizen-006 (finding tizen-006) — the GREEN-key playback menu as a closable
 * BACK layer. Same ring-the-bell contract as the exit-confirm card: the ladder
 * dismisses it through `closePlaybackMenu()`, which retires the surface and
 * navigates NOTHING (cancel-keeps-the-route law). Ranking: directly BELOW the
 * exit-confirm card and above the quick-connect takeover — in practice the two
 * cards are disjoint (the menu only exists on the player route, the exit card
 * only at the app root), and the menu outranks every surface beneath it
 * because a viewer on the player with the menu up must answer THAT first.
 */
export function createPlaybackMenuLayer(): BackLayer {
  return {
    id: 'playback-menu',
    isOpen: playbackMenuIsOpen,
    close: () => {
      closePlaybackMenu();
    }
  };
}

/**
 * The injectable BACK seams of `wireTizenBridge` — every DOM/platform touch the
 * ladder performs lives behind one of these so unit tests (and the AD-9 ui
 * adopt-leg) can drive each rung with fakes. All optional; the defaults are the
 * production behaviors described above.
 */
export interface BridgeBack {
  /** Extra closable layers, TOPMOST FIRST; exit-confirm, playback-menu, quick-connect, rating, trap + quality follow. */
  layers?: BackLayer[];
  /** Explicit app exit at the root rung (default: guarded `tizen` exit). */
  exit?: () => void;
  /** Row probe for the row-snap rung (default: `document.activeElement` walk). */
  findRow?: () => RowNode | null;
  /** Row executor for the row-snap rung (default: pan to 0 + focus item 0). */
  snapRow?: (row: RowNode) => void;
  /** Focus memory riding the layer stack (default: fresh LIFO per wiring). */
  focusMemory?: LayerFocusStack<Element>;
  /**
   * S-tizen-003 (finding tizen-003): the exit-confirmation card's gate. The
   * root arm of the ladder RAISES the card instead of exiting, and the card's
   * accept voice is the only thing that can carry a press through to
   * `exit-app`. Injected so a unit test drives the whole gating with a fake
   * and never touches the shared module state the production gate wraps.
   */
  confirm?: ExitConfirmGate;
}

/**
 * Pure wiring helper: subscribes to RemoteManager 'action' events and maps
 * remote transport/navigation keys onto a player store + router. Returns a
 * single cleanup function that unsubscribes. Accepts dependencies as params
 * so it can be exercised with fakes and no real Vue app / DOM.
 *
 * Arrow keys and ENTER are intentionally NOT handled here — @phlix/ui's
 * useSpatialNav owns D-pad navigation and ENTER is native focus activation.
 * S-tizen-04 (finding phlix-tizen-004): while a takeover / focus-trap /
 * rating-modal layer is up, the candidate pool that engine walks is narrowed
 * to the layer's own subtree by `spatial/focusCandidates` — the SAME attribute
 * vocabulary this module re-exports above — so the D-pad can never reach the
 * background a modal layer covers, and dismissal restores the full pool.
 * The exception is quality-selection mode (see `quality`): the YELLOW color
 * button opens the on-screen QualityMenu on the player route, and while it is
 * active BACK dismisses it instead of leaving the player.
 *
 * S526 (AD-10): BACK is no longer a one-liner — it walks the pure ladder from
 * `remote/backPolicy.ts` (row-snap → topmost modal-close → history-back → the
 * exit-confirmation card at the root → explicit app exit on its acceptance,
 * S-tizen-003). Every effect the ladder runs is injectable
 * through `back` (layers / exit / row probe+executor / focus memory), so the
 * rung decisions are unit-pinned against fakes and the zombie-webview exit is
 * a real `exitApplication()` behind that seam — never a blind `history.back()`
 * poke at an empty stack.
 *
 * S-tizen-041 (finding tizen-063): HOME is no longer a one-liner either. It
 * runs the ladder's own staged close — `closeStagedBackLayers` with no depth
 * limit — BEFORE `router.push('/app')`, so a press over an open dialog
 * unwinds every closable layer topmost-first instead of navigating on top of
 * one whose teardown never fired. BACK runs the same primitive at `depth: 1`
 * (one layer per press, the no-cascade law); one primitive, two depths, so
 * the two close paths cannot drift apart.
 */
export function wireTizenBridge(
  remote: BridgeRemote | null | undefined,
  player: BridgePlayer,
  router: BridgeRouter,
  getRoute: () => BridgeRoute,
  quality: BridgeQualityMenu = createDomQualityMenu(),
  back: BridgeBack = {}
): () => void {
  if (!remote) {
    return () => { return; };
  }

  // Focus memory riding the layer stack + the ladder's own seams.
  const focusMemory = back.focusMemory ?? createLayerFocusStack<Element>();
  // S-tizen-003 (finding tizen-003): the exit-confirmation card's gate. The
  // default is the shared module state the root-mounted card renders from;
  // a test injects a fake and the production ref is never touched.
  const confirmGate = back.confirm ?? defaultExitConfirmGate;
  // The quality flyout is the ladder's deepest closable layer; host-supplied
  // layers, the S-tizen-003 exit-confirm card, the S-tizen-006 playback menu,
  // the C16 quick-connect takeover, the M-TIZEN-18 rating modal and the
  // generic ui focus-trap probe sit ABOVE
  // it (topmost first). The takeover
  // outranks the trap because the panel is full-bleed z-12000: whatever trap
  // may idle beneath it, the card the viewer can SEE is the one a BACK press
  // must answer to first; the z-9999 rating overlay ranks between the two for
  // the same visible-surface reason.
  const qualityLayer: BackLayer = {
    id: 'quality-menu',
    isOpen: () => quality.isActive(),
    close: () => {
      quality.deactivate();
      // Back across the overlay stack lands where the viewer stood BEFORE the
      // layer opened — but only while that node is still on screen; a layer
      // torn down by navigation keeps its own (ui-side) focus return.
      const opener = focusMemory.pop();
      // S-tizen-017: the remembered activeElement narrows via instanceof —
      // focus() is the HTMLElement surface, and a stored node that is not one
      // (or is gone) simply skips the restore instead of casting into it.
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    }
  };
  // S-tizen-003 (finding tizen-003): the card the root arm raises. It is the
  // TOPMOST closable layer — the card only exists while it is the thing the
  // viewer must answer to, so the next BACK dismisses it (the ladder's
  // `modal-close` rung), and the accept voice is the card's own button, never
  // a second path to the platform. An acceptance rides into `handleBack` as a
  // one-shot ARGUMENT, not module state: the record exists only for the
  // synchronous pass it arms, so a cancelled or ignored card structurally
  // cannot leave anything behind for a later press to ride.
  const backLayers: BackLayer[] = [
    ...(back.layers ?? []),
    createExitConfirmLayer(confirmGate),
    createPlaybackMenuLayer(),
    createQuickConnectLayer(),
    createRatingModalLayer(),
    createFocusTrapLayer(),
    qualityLayer,
  ];

  // phlix-tizen-057 — the quality route-leave guard lives HERE, beside the
  // choke it answers to. Leaving the player route while the flyout is OPEN
  // must run `qualityLayer.close()`, never a bare `quality.deactivate()`:
  // the bare call skipped the focus-memory pop, so every route-leave with the
  // menu open orphaned the opener entry the YELLOW press pushed — a phantom
  // LIFO item a later layer-close would focus long after the viewer moved on.
  // With the flyout already closed there is nothing to pop (popping would
  // steal another layer's opener), so that arm keeps the bare deactivate as
  // the idempotent flag/observer sweep. Feature-detected so the helper still
  // wires against a fake router with no `afterEach`.
  const removeRouteGuard =
    typeof router.afterEach === 'function'
      ? router.afterEach((to) => {
          if (to?.name === 'player') return;
          // S-tizen-006: the playback menu can only be raised on the player
          // route, so leaving the player retires it unconditionally — an
          // idempotent flag flip (closing what is not open changes nothing),
          // never a second close path.
          closePlaybackMenu();
          if (qualityLayer.isOpen()) qualityLayer.close();
          else quality.deactivate();
        })
      : undefined;
  const findRow = back.findRow ?? activeScrolledRow;
  const snapRow = back.snapRow ?? snapRowToStart;

  // RT-098 inert-walk observation (w12): the route key of the most recent press
  // that took the history-back rung. The NEXT consecutive press that sees the
  // SAME key knows the walk did not move the viewer anywhere — that press
  // escalates instead of re-poking an inert history.back(). Cleared
  // by every press (the observation is consumed once) and by every non-walk
  // rung, so escalation can only ever pair two immediately adjacent presses.
  // Since S-tizen-003 the escalation lands on the CONFIRM arm first, exactly
  // like the root arm — inertness says the walk is over, never that the
  // viewer meant to quit.
  let lastBackWalkKey: string | null = null;
  const backRouteKey = (route: BridgeRoute): string =>
    `${String(route.name ?? '')} ${route.fullPath ?? route.path ?? ''}`;

  // S-tizen-003 (finding tizen-003) — the platform exit runs ONLY from the
  // ladder's `exit-app` rung, and since this step the pure table returns that
  // rung only once an acceptance has been recorded: there is no second path to
  // `back.exit`, which is what makes "exit fires only after confirm"
  // structural rather than a promise.
  const runExit = (): void => {
    (back.exit ?? defaultExitApplication)();
  };

  /**
   * One ladder pass. `acceptance` is non-null ONLY on the synchronous re-run
   * the card's accept voice makes — it carries the RT-098 inertness that
   * raised the card (that press already consumed the observation, and the
   * re-run must not mistake the card's answer for a fresh dead-end). A
   * parameter rather than module state BY DESIGN: a cancelled, ignored or
   * spent card structurally cannot leave an acceptance behind to be ridden
   * later, because there is nowhere for one to sit.
   */
  const handleBack = (acceptance?: { priorInert: boolean } | null): void => {
    const route = getRoute();
    const routeKey = backRouteKey(route);
    const accepted = acceptance !== null && acceptance !== undefined;
    const priorBackInert =
      (lastBackWalkKey !== null && lastBackWalkKey === routeKey) ||
      (accepted && acceptance.priorInert);
    lastBackWalkKey = null;

    const row = findRow();
    const open = openBackLayers(backLayers);
    const rung = decideBackRung({
      rowScrolled: row !== null,
      openLayers: open,
      atAppRoot: isAppRootRoute(route),
      priorBackInert,
      exitConfirmed: accepted
    });
    if (rung === 'row-snap' && row) {
      snapRow(row);
      return;
    }
    if (rung === 'modal-close') {
      // S-tizen-041 (finding tizen-063): the rung runs the SAME staged-close
      // primitive HOME uses, pinned to one layer per press — the no-cascade
      // law (one press, one layer moves).
      closeStagedBackLayers(backLayers, 1);
      return;
    }
    if (rung === 'confirm-exit') {
      // The root arm WITHOUT an acceptance: raise the card and wire its accept
      // voice to a second ladder pass that carries the confirmation (and, when
      // the card was raised by the RT-098 dead-end leg, that escalation too).
      // The press itself exits NOTHING, and the re-run re-probes live — if a
      // layer rose, a row got panned or the route moved under the card, the
      // ladder re-decides honestly and still nothing exits.
      confirmGate.request(() => {
        handleBack({ priorInert: priorBackInert });
      });
      return;
    }
    if (rung === 'exit-app') {
      runExit();
      return;
    }
    // history-back — the pre-S526 behavior, armed with the RT-098 observation:
    // if this walk leaves the route key unchanged, the next press escalates
    // through the card.
    lastBackWalkKey = routeKey;
    if (route.name === 'player') {
      player.closePlayer();
    }
    router.back();
  };

  const handler = (action: ActionEvent): void => {
    // phlix-tizen-095 — classify against the bridge's DECLARED vocabulary
    // before the switch. The two lists below are the census-pinned split of
    // everything KeyMapping can dispatch here; an action in neither list
    // (an UNKNOWN_* passthrough, or a future name nobody declared) drops
    // exactly like the old `default: break` did — M-TIZEN-09 retired the dead
    // KEY_MAP names (PREVIOUS, RED/GREEN/BLUE, MENU/INFO/TOOLS, the old
    // channel spellings), so codes outside the surviving set no longer even
    // arrive as actions. The switch then runs on the TYPED union, whose
    // default arm is the compile-time tripwire — see the docblock on
    // BRIDGED_ACTION_NAMES. S-tizen-004: the narrowing is a real type guard
    // (`asBridgedAction`), not an assertion, so the tripwire covers every
    // path into the switch.
    if (NON_BRIDGED_ACTION_SET.has(action.key)) return;
    const bridged = asBridgedAction(action.key);
    if (bridged === null) return;
    // S-tizen-023 (finding tizen-031) — the player-route live-gate, YELLOW's
    // model extended to every state-mutating key: off the player route the
    // transport/volume/mute press neither acts nor echoes. The verdict is
    // published for the caption layer BEFORE the drop, so the overlay (which
    // runs after this listener on the same emit) stays silent for exactly the
    // presses this gate swallowed.
    if (PLAYER_ROUTE_ONLY_ACTIONS.has(bridged)) {
      const live = getRoute().name === 'player';
      lastTransportWasLive.value = live;
      if (!live) return;
    }
    switch (bridged) {
      case 'PLAY':
      case 'PLAY_PAUSE':
        if (player.playing) {
          player.pause();
        } else {
          player.play();
        }
        break;
      case 'PAUSE':
        player.pause();
        break;
      case 'STOP':
        // M-TIZEN-02/M-TIZEN-33 (review tizen__gameux / tizen__crossfe): STOP
        // that only tears the player down leaves the viewer standing on a
        // blanked player route — a dead screen with no visible way onward.
        // TV law: STOP leaves the player, so its close is always followed by
        // the ladder's history-back rung (same `closePlayer(); router.back()`
        // shape BACK uses at `getRoute().name === 'player'`). Since S-tizen-023
        // (finding tizen-031) the player-route gate above is the ONE route
        // arbiter: this case is reachable only from the player route, so the
        // old off-route "pure teardown, no navigation" arm is gone — a store
        // mutation the viewer cannot see is exactly the invisible state change
        // the finding named.
        player.closePlayer();
        router.back();
        break;
      case 'FAST_FORWARD':
        // M-TIZEN-09: the bare (non-repeat) press is now REACHABLE — FF/REW
        // joined IMMEDIATE, so a tap lands here as one ±10 s step and a held
        // key adds ±30 s steps at the throttled 500 ms cadence.
        player.seekBy(action.repeat ? SEEK_STEP_REPEAT_SECONDS : SEEK_STEP_SECONDS);
        break;
      case 'REWIND':
        player.seekBy(action.repeat ? -SEEK_STEP_REPEAT_SECONDS : -SEEK_STEP_SECONDS);
        break;
      case 'NEXT':
        // M-TIZEN-09: the store seam exists; the resolver reads the queue
        // item's OWN already-resolved `stream_url` (no new request site —
        // same shape ui's PlayerPage passes via its streamUrlFor prop).
        player.next((item) => item.stream_url ?? '');
        break;
      case 'VOLUME_UP':
        player.setVolume(player.volume + VOLUME_STEP);
        break;
      case 'VOLUME_DOWN':
        player.setVolume(player.volume - VOLUME_STEP);
        break;
      case 'MUTE':
        player.toggleMute();
        break;
      case 'BACK':
        // S526 / AD-10 — the BACK ladder: row-snap first, then the topmost
        // closable layer (quality flyout included), then history, then the
        // exit-confirmation CARD at the app root (S-tizen-003) — the platform
        // exit runs only on that card's acceptance. Never a blind back() at
        // the floor, and since this step never an unconfirmed exit either.
        handleBack();
        break;
      case 'HOME':
        // S-tizen-041 (finding tizen-063): HOME is a destination, not a step,
        // so it first runs the ladder's staged close with NO depth limit —
        // every closable layer that is up is closed, topmost-first, BEFORE the
        // route changes. The old one-liner pushed '/app' straight over an open
        // dialog, so its teardown never fired: the surface (and, for the
        // quality flyout, its focus-memory entry) was stranded on top of a
        // route its owner had already left. Reusing the `modal-close` rung's
        // primitive keeps the two close paths from drifting apart in ordering
        // or filtering law; a HOME with nothing open closes nothing.
        closeStagedBackLayers(backLayers);
        router.push('/app');
        break;
      case 'YELLOW': {
        // Yellow color button = "Quality". Only on the player route, and only
        // when the QualityMenu is actually on screen (multi-variant transcode);
        // it toggles quality-selection mode so the D-pad drives the picker.
        // Review M5: whether this press did ANYTHING is published to the toast
        // caption layer (`lastYellowWasLive`) — an off-route or no-menu press
        // must stay SILENT, echoing nothing. The bridge listener is registered
        // before the overlay mounts (main.ts boot order), so on the same emit
        // the overlay always reads THIS press's verdict, never a stale one.
        const live =
          getRoute().name === 'player' && (quality.isActive() || quality.isAvailable());
        lastYellowWasLive.value = live;
        if (live) {
          if (quality.isActive()) qualityLayer.close();
          else {
            // Remember where the viewer stood so BACK can return them (AD-10
            // focus memory — the seam AD-9's ui focus-stack adopts).
            if (typeof document !== 'undefined' && document.activeElement) {
              focusMemory.push(document.activeElement);
            }
            quality.activate();
          }
        }
        break;
      }
      case 'GREEN': {
        // S-tizen-006 (finding tizen-006, owner ruling "wire tizen6"): Green
        // color button = "Playback menu" — the entry point that makes the
        // orphaned chapters / audio-tracks / subtitle-tracks routes
        // reachable. Only on the player route AND only while a media item is
        // current (without an id no picker row could resolve its target, so
        // opening the menu would be the dead affordance the silent-action law
        // names). A live press TOGGLES the card; whether it did anything is
        // published to the toast caption layer (`lastGreenWasLive`) exactly
        // like YELLOW's M5 gate.
        const live = getRoute().name === 'player' && Boolean(player.current?.id);
        lastGreenWasLive.value = live;
        if (live) {
          if (playbackMenuIsOpen()) closePlaybackMenu();
          else openPlaybackMenu();
        }
        break;
      }
      default: {
        // COMPILE-TIME tripwire (phlix-tizen-095): the switch above covers
        // every BRIDGED_ACTION_NAMES member, so `bridged` narrows to `never`
        // here. Grow the declared vocabulary without adding its case and the
        // `never` assignment fails vue-tsc — the silent no-op cannot come
        // back. Runtime-unreachable by construction.
        const unhandled: never = bridged;
        void unhandled;
        break;
      }
    }
  };

  const unsubscribe = remote.on('action', handler);

  return () => {
    if (typeof unsubscribe === 'function') {
      unsubscribe();
    } else if (typeof remote.off === 'function') {
      remote.off('action', handler);
    }
    // S-tizen-46: the route guard is part of THIS wiring's subscriptions —
    // tear it down with the action listener, not from the outer installer.
    removeRouteGuard?.();
    // S-tizen-003 (finding tizen-003): an unwired bridge must never leave a
    // live card behind holding an accept closure that points at THIS wiring's
    // exit seam. The teardown retires exactly what the wiring can raise:
    // cancel the card (single-writer law — `cancelExitConfirm` drops the
    // armed accept effect with it). S-tizen-006: same law, same site, for the
    // playback menu this wiring is the only thing that can raise — an
    // unwired bridge must not strand it open on a route nobody can dismiss
    // it from.
    confirmGate.cancel();
    closePlaybackMenu();
  };
}

/**
 * Installs the Tizen remote bridge against a mounted phlix-ui Vue app. Takes
 * the active pinia + router through the S-tizen-62 typed choke
 * (`readPhlixAppContext` — the one sanctioned boundary for ui's untyped
 * globalProperties hand-off), resolves the player store, and delegates to the
 * pure wiring helper. No-op safe if the RemoteManager singleton is unavailable.
 *
 * S509 (AD-1): registers the 2020+ `tvinputdevice` media / channel / color keys
 * once here — at app-ready, alongside the rest of the bridge — and releases
 * exactly those keys in the returned teardown (the same install/teardown pairing
 * the route guard uses, so there is no listener leak; M-TIZEN-09 pruned the dead
 * names — the channel pair rides on for the documented zap-guard). On a non-Tizen webview the
 * ambient `tizen` global is absent and registration is a silent no-op; a
 * `tizenLike` may be injected for tests. RemoteManager's DOM keydown fallback
 * still handles every code that reaches it.
 *
 * S526 (AD-10): `options.exit` overrides the root rung's app exit — the
 * fake-able seam behind `tizen.application.getCurrentApplication().exit()`, so
 * no test (and no browser dev session) can ever trip a real platform call.
 */
export function installTizenBridge(
  app: VueApp,
  tizenLike?: BridgeTizenLike | null,
  options: { exit?: () => void } = {}
): () => void {
  const { pinia, router } = readPhlixAppContext(app);
  // S-tizen-017: NO cast — the real store instance structurally satisfies the
  // `Pick<>` seam, and the compiler checks every member against @phlix/ui's
  // declaration at each typecheck.
  const player = usePlayerStore(pinia);
  const getRoute = (): BridgeRoute => router.currentRoute.value;
  const quality = createDomQualityMenu();
  // S-tizen-018: explicit (idempotent) singleton access — boot's head-of-
  // bootInto install is what preserves the bubble-phase ordering; this call
  // only guarantees the bridge has a manager to wire even if boot moved.
  const remoteManager = installRemoteManager();

  // While quality-selection mode is active, stop the D-pad Arrow keydowns from
  // ALSO reaching @phlix/ui's own player seek/volume shortcuts. RemoteManager's
  // document listener is registered before the player mounts, so it can suppress
  // the later listener; the focused QualityMenu Select has already handled the
  // key in the target phase (see RemoteManager.suppressPropagation).
  // S-tizen-006: the playback menu rides the SAME suppression for the SAME
  // reason — spatial-nav is off on the player route, so while the menu is up
  // the only D-pad consumer is the menu's own target-phase keydown handler;
  // the player's seek/volume shortcuts must not contest it.
  remoteManager.suppressPropagation = (mappedKey): boolean =>
    (qualityMenuActive.value || playbackMenuIsOpen()) && QUALITY_NAV_KEYS.has(mappedKey);

  const unwire = wireTizenBridge(
    // S-tizen-017: the real singleton structurally satisfies `BridgeRemote`
    // (it IS the type the seam Picks from) — no hand-off cast.
    remoteManager,
    player,
    router,
    getRoute,
    quality,
    { exit: options.exit }
  );

  // S-tizen-46 (phlix-tizen-057) — the quality route-leave guard is registered
  // by `wireTizenBridge` above, beside the `qualityLayer` choke and the focus
  // memory it drains: leaving the player now closes the layer through the
  // single choke instead of bare-deactivating and orphaning the opener entry
  // the YELLOW press pushed. Its removal rides `unwire()` with the rest of the
  // subscriptions. The `router` local — now the real `Router` from the
  // S-tizen-62 choke, structurally covering this `afterEach` seam — stays the
  // registration hook for it (voice below registers a SECOND guard through the
  // same hook — the quality guard must stay the first, see the install tests'
  // guard census).

  // S509 — declare the 2020+ media / channel / color keys to the platform now
  // (app-ready; M-TIZEN-09 pruned MediaPrevious + Info from the set — dead
  // actions — while the channel pair stays as the documented live-TV-zap
  // swallow). Returns a teardown releasing only what it acquired; a no-op when
  // the `tizen` global is absent. Registered keys arrive as DOM keydowns that
  // RemoteManager + KeyMapping already dispatch — no second pipeline.
  const releaseRemoteKeys = installRemoteKeyRegistration(tizenLike);

  // S531 (AD-23) — guarded VoiceControl. Register the transport + digit command
  // list ONLY while the player route is mounted and release on unmount, riding
  // the same route seam the quality guard uses (single-writer B-seam: this is the
  // mount hook, nothing more). A recognized non-digit phrase re-enters the
  // EXISTING action pipeline through `remoteManager.emit('action', …)` so voice
  // is never a second dispatcher; since S535 a recognized DIGIT phrase enters the
  // ONE shared digit-commit buffer through `remoteManager.pressDigit` — the same
  // handler physical digit keys use, so a spoken "1-2-3" drains as the same
  // DIGIT_COMMIT action. A `tizen.voicecontrol` that is absent or throws (the
  // common TV case) makes this a silent no-op — app behavior byte-identical.
  const releaseVoiceControl = installVoiceControlRegistration({
    getRoute,
    router,
    // The ambient `tizen` object is the same for both subsystems; each module
    // reads only its own structural slice (`tvinputdevice` / `voicecontrol`),
    // so the injected fake flows through BOTH call sites by plain subtyping —
    // feature-detected independently, and cast-free since S-tizen-017.
    tizenLike,
    onAction: (action) => {
      // ONE-buffer law (S535): digits join the routed-key queue, everything
      // else keeps the pre-S535 direct emit. No forked digit path.
      if (KeyMapping.isDigit(action)) remoteManager.pressDigit(action);
      else remoteManager.emit('action', { key: action });
    }
  });

  return () => {
    unwire();
    releaseRemoteKeys();
    releaseVoiceControl();
    // Never let the shared flag / suppression outlive the bridge itself.
    // Safety net, not the primary route path (the guard in wireTizenBridge
    // owns that): covers a teardown that happens while the flyout is still
    // open. The focus-memory stack dies with the wiring scope above it.
    quality.deactivate();
    remoteManager.suppressPropagation = null;
  };
}
