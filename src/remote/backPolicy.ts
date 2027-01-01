/**
 * backPolicy — the BACK-key ladder for the TV (S526 / AD-10).
 *
 * On a phone BACK is one thing: "go where you came from". On a TV it is FOUR,
 * in a strict order, because a viewer pressing BACK usually means the NEAREST
 * thing on screen that can absorb the press:
 *
 *   1. `row-snap`    — focus sits inside a horizontally-scrolled shelf. The
 *      FIRST BACK snaps that row back to its start (and item 0) instead of
 *      leaving the page the viewer was still reading.
 *   2. `modal-close` — a closable layer is up (the quality flyout today; any
 *      registered `BackLayer` tomorrow). The TOPMOST layer closes; nothing
 *      underneath it moves.
 *   3. `history-back`— neither of the above: walk the router history toward
 *      home ("back-walks-home").
 *   4. `confirm-exit` — already at the app root with nothing above it: BACK
 *      raises the exit-confirmation CARD instead of leaving. An accidental
 *      BACK at the floor used to kill the app outright (finding tizen-003),
 *      and a TV remote has no undo and no pointer to click a window close
 *      button with — the destructive act needs an explicit acceptance first.
 *   5. `exit-app`    — the app exits, EXPLICITLY and only once the card has
 *      been accepted: never a poke at `history.back()` against an empty stack
 *      (the zombie-webview class: the webview sits there having done nothing,
 *      panel awake, app unaddressable). The same exit answers a SECOND
 *      consecutive history-back press that left the route unmoved — an inert
 *      back-walk is a dead-end rung, not a permanent button (w12: RT-098, see
 *      `BackSnapshot.priorBackInert`) — but since S-tizen-003 that escalation
 *      passes through the card too: inertness says the walk is over, it never
 *      says the viewer meant to quit.
 *
 * The whole module is PURE — the rung decision is data in / data out, the row
 * probe walks a structural node shape, and the focus memory is a plain LIFO
 * factory. Every DOM/platform touch lives in the caller (`tizenBridge.ts`),
 * behind injectable seams, so a jsdom unit test drives real element shapes
 * without any `tizen.*` object existing. This is deliberate: AD-9 (the
 * @phlix/ui `PhlixApp.vue`/`useSpatialNav.ts` focus-memory leg) will adopt
 * this same ladder + `createLayerFocusStack` — AD-10 BEFORE AD-9 means the
 * policy is written so the ui seam can import the shape, not re-derive it.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

/** The rungs of the ladder, in decision order. */
export type BackRung =
  | 'row-snap'
  | 'modal-close'
  | 'history-back'
  | 'confirm-exit'
  | 'exit-app';

/**
 * A closable on-screen layer the ladder may consume a BACK for. `id` is for
 * diagnostics/pins; `isOpen` reads current state at press time; `close()`
 * closes EXACTLY this layer (never cascades). Hosts keep the list ordered
 * TOPMOST FIRST — the ladder closes the first open entry and stops.
 */
export interface BackLayer {
  id: string;
  isOpen(): boolean;
  close(): void;
}

/** The minimal route shape the ladder reads (vue-router's route structurally). */
export interface BackRoute {
  name?: string | symbol | null;
  path?: string;
}

/** The app root as this client defines it: the browse shelf at the router base. */
export const APP_ROOT_ROUTE_NAME = 'browse';
export const APP_ROOT_PATH = '/app';

/** True only at the app root — name AND path must agree, or BACK keeps walking. */
export function isAppRootRoute(route: BackRoute): boolean {
  return route.name === APP_ROOT_ROUTE_NAME && route.path === APP_ROOT_PATH;
}

/** Which layers are currently open, in the host's topmost-first order. */
export function openBackLayers(layers: readonly BackLayer[]): BackLayer[] {
  return layers.filter((layer) => layer.isOpen());
}

/**
 * The STAGED CLOSE the ladder runs when a press is answered by a layer: close
 * the currently-open layers in the host's TOPMOST-FIRST order and return the
 * ones that were closed. The module stays pure over its own surface — it reads
 * `isOpen()` and calls the host's `close()`, and every DOM/platform touch lives
 * inside that injected layer, exactly as it does for the rung executors.
 *
 * `depth` is how far one press reaches. BACK consumes ONE rung
 * (`depth: 1`): the no-cascade law — one press, one layer moves, the rest are
 * the next press's business. HOME passes NO depth and unwinds every layer it
 * is about to navigate away from: HOME is a destination, not a step, so a
 * dialog left open across that navigation is a teardown that never fired —
 * stale surface state riding on top of a route its owner has already left
 * (finding tizen-063). One primitive for both, so the two close paths can
 * never drift apart in ordering or filtering law.
 *
 * The open list is snapshotted ONCE and closed from that snapshot — never
 * re-probed mid-pass. A layer whose host unmounts asynchronously is still
 * `isOpen()` the instant after its own `close()` runs, so a re-probing loop
 * would close it twice; and a layer that rises during the pass belongs to the
 * NEXT press, not to this one.
 */
export function closeStagedBackLayers(
  layers: readonly BackLayer[],
  depth?: number
): BackLayer[] {
  const open = openBackLayers(layers);
  const pass = depth === undefined ? open : open.slice(0, Math.max(0, depth));
  for (const layer of pass) layer.close();
  return pass;
}

/** Everything the rung decision reads, as plain data. */
export interface BackSnapshot {
  /** Focus sits inside a horizontally-scrolled row that is NOT at its start. */
  rowScrolled: boolean;
  /** Currently-open closable layers, topmost first. */
  openLayers: readonly BackLayer[];
  /** The route is the app root (see `isAppRootRoute`). */
  atAppRoot: boolean;
  /**
   * The PREVIOUS BACK press took the `history-back` rung on this very route and
   * the route did not move (w12: RT-098 — the dead-end leg: a back-press into
   * an empty history segment is inert, and repeating it left the viewer with a
   * dead button). When set, `history-back` escalates to `exit-app` so the
   * second consecutive no-op press is answered by an explicit exit instead of
   * zombie-webview silence. Row-snap and modal-close still outrank it: nearest
   * absorbable thing first, escalation only reclassifies the walk itself.
   */
  priorBackInert?: boolean;
  /**
   * S-tizen-003 (finding tizen-003): the viewer has EXPLICITLY accepted the
   * exit-confirmation card for this press. While it is unset the root arm of
   * the ladder is `confirm-exit`, never `exit-app` — a BACK that lands on the
   * app floor raises the card instead of killing the app, because a TV remote
   * has no undo and no pointer to dismiss anything with, and an accidental
   * press on the shelf used to be indistinguishable from a deliberate quit.
   * The inert-walk escalation rides the same gate: a dead-end back-walk means
   * the walk is over, it never means the viewer meant to quit. Row-snap and
   * modal-close still outrank both arms (nearest absorbable thing first), and
   * because the card itself registers as the topmost closable layer, the NEXT
   * BACK dismisses it — cancel is a rung the ladder already knows.
   */
  exitConfirmed?: boolean;
}

/**
 * The ladder as a pure function: same snapshot → same rung, every time.
 * Order is the law: row-snap before modal-close before (root OR inert) exit,
 * and since S-tizen-003 that last arm only reaches `exit-app` once the
 * confirmation has been accepted — unaccepted it is `confirm-exit`.
 */
export function decideBackRung(snapshot: BackSnapshot): BackRung {
  if (snapshot.rowScrolled) return 'row-snap';
  if (snapshot.openLayers.length > 0) return 'modal-close';
  if (snapshot.atAppRoot || snapshot.priorBackInert) {
    return snapshot.exitConfirmed ? 'exit-app' : 'confirm-exit';
  }
  return 'history-back';
}

/** The scroll geometry a shelf exposes (satisfied by `HTMLElement`). */
export interface RowGeometry {
  scrollLeft: number;
  scrollWidth: number;
  clientWidth: number;
}

/** The structural node shape the ancestor walk needs (satisfied by `Element`). */
export interface RowNode extends RowGeometry {
  parentElement: RowNode | null;
}

/**
 * A row is "scrolled" when it genuinely overflows horizontally AND has been
 * panned off its start. Zero-geometry hosts (jsdom defaults) are NEVER
 * scrolled — so an un-injected probe on a test DOM cannot mis-fire the rung.
 */
export function isRowScrolled(row: RowGeometry): boolean {
  return row.scrollWidth > row.clientWidth && row.scrollLeft > 0;
}

/**
 * Walk up from the focused node (inclusive) to the first horizontally-scrolled
 * ancestor row — or `null` when focus is not panning one.
 */
export function findScrolledRow(start: RowNode | null): RowNode | null {
  let node = start;
  while (node !== null) {
    if (isRowScrolled(node)) return node;
    node = node.parentElement;
  }
  return null;
}

/**
 * LIFO focus memory that rides the layer stack: `push` what held focus BEFORE
 * a layer opened, `pop` it when that layer closes, `clear` on teardown. Pure
 * over an opaque node type `T`, so both this repo (DOM elements) and the AD-9
 * ui seam (focus keys) can share the shape.
 */
export interface LayerFocusStack<T> {
  push(node: T): void;
  pop(): T | null;
  depth(): number;
  clear(): void;
}

export function createLayerFocusStack<T>(): LayerFocusStack<T> {
  const stack: T[] = [];
  return {
    push: (node: T): void => {
      stack.push(node);
    },
    pop: (): T | null => (stack.length > 0 ? (stack.pop() as T) : null),
    depth: (): number => stack.length,
    clear: (): void => {
      stack.length = 0;
    }
  };
}
