/**
 * Keeps @phlix/ui's spatial-navigation candidate registry populated from the
 * live DOM, so the remote D-pad has somewhere to move.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

import { ref, type Ref } from 'vue';

// @phlix/ui's `useSpatialNav` moves focus between the elements in its exported
// `focusableRegistry` Set. The ONLY producer of entries in the pinned ui tree
// (v0.99.10, dist-only) is the opt-in `v-focusable` directive — which no ui
// template actually uses (grep `data-focusable` across the shipped bundle: zero
// call sites). The registry was therefore provably empty on every surface: the
// engine's key handler found no candidates, never called preventDefault, and
// the D-pad just scrolled the page (C27 / review tizen__gameux, Critical 1).
//
// Rather than fork upstream templates, the TV shell registers candidates at the
// engine boundary: every element matching the SAME interactive shape the ui
// focus trap and the row-snap probe accept (FOCUSABLE_SELECTOR below, formerly
// local to tizenBridge.ts), discovered live under `root` and kept in sync by a
// coalesced MutationObserver. The Tizen focus law: every interactive element
// on screen is reachable via D-pad, including the S520 QuickConnect panel.
//
// Entries the directive itself owns (data-focusable="" — empty string) are
// never touched: shell-owned registrations are marked data-focusable="auto"
// and only THEY are swept. We deliberately do not set tabindex — every node
// the selector admits is already focusable natively; stealing Tab order from
// the desktop/webview build is not this module's prerogative.
//
// C2 (reviews tizen__gameux Critical + tizen__crossfe Minor 2) adds the two
// filter dimensions the raw selector never had:
//  (a) LAYERING — a full-bleed opaque takeover (the QuickConnect pairing
//      panel) does not remove the controls beneath it, so a purely geometric
//      pool kept registering the hidden Connect/Login surface: arrow presses
//      landed invisible focus rings under the panel and ENTER fired unseen
//      actions. Takeovers mark their root with TAKEOVER_ATTRIBUTE; while one
//      is mounted it is the ONLY subtree the pool admits, foreign shell
//      entries are swept, and focus already parked under the new layer is
//      released (blurred — the watcher removes focus, never moves it).
//  (b) VISIBILITY — v-show-hidden (`display:none`), `visibility:hidden` and
//      `hidden` nodes stayed registered until actual removal; spatial nav
//      could focus an off-screen control. A computed-style ancestor walk
//      excludes them at admit AND at every sweep.
//
// S-tizen-04 (finding phlix-tizen-004, High) widens (a) from takeovers alone to
// the three LAYER CLASSES the TV shell recognizes: the full-bleed takeover
// (TAKEOVER_ATTRIBUTE), a @phlix/ui focus-trap modal (FOCUS_TRAP_ATTRIBUTE) and
// the rating-modal overlay (RATING_MODAL_ATTRIBUTE). While the topmost layer of
// ANY class is up, its own subtree is the WHOLE candidate pool — background
// controls under an open modal are unreachable by D-pad, so the ring can never
// land (and ENTER never fire) on a surface the viewer cannot see through the
// scrim. Dismissal restores the full pool. Layer ranking mirrors the tizenBridge
// BACK ladder — takeover (z-12000) > rating modal (z-9999) > generic ui focus
// trap — so the layer BACK closes first is always the layer the pool is scoped
// to. The spatial engine itself stays ENABLED under a layer: navigation must
// keep working INSIDE it, only the background is cut off.
//
// S-tizen-015 (findings phlix-tizen-020 + phlix-tizen-064) restructures the
// burst path and tightens (b):
//  * OBSERVATION SCOPE — churn observation (`disabled`, `hidden`, `style`)
//    and layer-marker registration BOTH ride the `root` binding over the
//    whole subtree. The r2 landing moved churn to a second binding scoped to
//    the routed `<main id="main">` alone — but the shell renders its top bar,
//    actions, skip link, footer and drawer OUTSIDE that container and ui
//    modals Teleport to body (the S520 panel is its own root app on body),
//    so an in-place flip on any of those produced no record from either
//    observer and the pool went stale in both directions. The cadence win
//    came from INCREMENTAL record application, not from the narrower
//    subtree; the route container keeps the role that win never needed: a
//    swap of it re-scopes the pool and earns exactly one full re-scan, and
//    the old registration is never left live on a dead element.
//  * INCREMENTAL SYNC — a coalesced burst no longer re-runs the document-wide
//    FOCUSABLE_SELECTOR scan + per-candidate visibility walk (the old shape
//    fired a near-full rescan on ANY frame that mutated the DOM). Records are
//    applied per node: added subtrees are admitted, removed subtrees release
//    their pool entries, attribute flips re-evaluate only the flipped node
//    and its focusable descendants. A full re-scan survives only where the
//    pool genuinely re-scopes: construction, `setActive` edges, explicit
//    `refresh()`, container swaps and layer transitions — never per frame.
//  * VISIBILITY — (b) gains the two arms the raw walk conceded: computed
//    opacity 0 (on the candidate or any ancestor) and zero geometry (0×0
//    box) now EXCLUDE a candidate. The geometry arm abstains in layout-less
//    engines — probed ONCE per scan/flush on engine CAPABILITY (client-rect
//    existence), never on the root's live box, which a zero-height host
//    during boot would misread as "no layout" and silently switch the arm
//    off for the whole pool; the opacity arm reads computed style, which
//    those engines still answer honestly.

/** The attribute marking a subtree as a SPATIAL TAKEOVER. While any element
 * carrying it is mounted, the candidate pool admits ONLY nodes inside it
 * (C2(a)). Set by the surface itself — the QuickConnect panel is today's
 * single producer; the mechanism is generic for future full-bleed layers.
 * The reactive mirror `spatialTakeover` below lets other host surfaces
 * (e.g. the telemetry consent card, M6) yield while a takeover is up. */
export const TAKEOVER_ATTRIBUTE = 'data-spatial-takeover';

/** Attribute @phlix/ui's `useFocusTrap` puts on every modal surface it guards.
 * A trap is a confining LAYER for spatial nav (S-tizen-04): while one is up the
 * pool scopes to its subtree. Single source of the shape — tizenBridge.ts's
 * BACK-ladder probe re-exports this constant, so ladder and pool cannot drift
 * apart on the vocabulary. */
export const FOCUS_TRAP_ATTRIBUTE = 'data-focus-trap';

/** CSS selector form of {@link FOCUS_TRAP_ATTRIBUTE}. */
export const FOCUS_TRAP_SELECTOR = `[${FOCUS_TRAP_ATTRIBUTE}]`;

/** Attribute a rating-modal overlay root carries WHILE visible (M-TIZEN-18).
 * The client `RatingModal.vue` that produced it was deleted as an orphan
 * (W-min173) so no surface emits it today — but the BACK ladder keeps the rung
 * deliberately and the pool honors the class the moment a rating modal (here
 * or from a future ui bundle carrying the attribute) renders. Provenance
 * narrative lives with the tizenBridge re-export. */
export const RATING_MODAL_ATTRIBUTE = 'data-rating-modal';

/** CSS selector form of {@link RATING_MODAL_ATTRIBUTE}. */
export const RATING_MODAL_SELECTOR = `[${RATING_MODAL_ATTRIBUTE}]`;

/** Reactive mirror of the watcher's TOPMOST CONFINING LAYER of any class
 * (takeover / rating modal / focus trap) — the element the candidate pool is
 * currently scoped to, or null when the full pool is live. This is the
 * layer-state source of truth for host surfaces and future bridge work
 * (S-46 / S-62): "is spatial nav under a layer right now, and which one".
 * Maintained SOLELY by createFocusCandidateWatcher (single-writer in
 * production: one watcher per app boot, owned by SpatialNavHost), live AND
 * idle, like `spatialTakeover` below. */
export const spatialLayer: Ref<HTMLElement | null> = ref(null);

/** Reactive mirror of the watcher's active TAKEOVER-CLASS layer ONLY — the
 * consent card's yield-gate (M6) reads this and deliberately does NOT yield to
 * ordinary modals. Derived from the same scan as `spatialLayer`: it is the
 * active layer when, and only when, that layer carries TAKEOVER_ATTRIBUTE.
 * Mirrors the established cross-app `qualityMenuActive` pattern from
 * tizenBridge.ts: a module-level ref shared by the sibling root apps through
 * import identity. */
export const spatialTakeover: Ref<HTMLElement | null> = ref(null);

/** The focusable shape @phlix/ui's focus trap itself accepts (useFocusTrap.ts) —
 * row-snap "item 0" focuses the first node a spatial stop could ever land on,
 * and the spatial engine's candidate pool is exactly this set. Single source:
 * tizenBridge.ts imports it from here. */
export const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The data-focusable value marking a registry entry as shell-owned. The ui
 * directive writes data-focusable="" — the two producers never collide. */
export const AUTO_FOCUS_MARKER = 'auto';

/** The attribute both producers stamp; value distinguishes ownership. */
const FOCUSABLE_ATTR = 'data-focusable';

export interface FocusCandidateWatcher {
  /** Synchronous re-sync of `root`: the full candidate re-scan while live,
   * the layer mirrors only while idle. */
  refresh(): void;
  /** TIZ-2: follow the spatial engine's enabled predicate. Idle releases every
   * shell-owned entry and narrows observation to layer-marker tracking (no
   * `style` churn, no computed-style walks); live re-scans synchronously and
   * resumes full observation. No-op for an unchanged state or after destroy. */
  setActive(active: boolean): void;
  /** Disconnect the observer and deregister every shell-owned entry. */
  destroy(): void;
  /** S-tizen-015 (tizen-020) probe seam: how many FULL candidate re-scans
   * have executed since creation. Stays FLAT across ordinary mutation
   * bursts (the incremental add/remove path handles them); climbs only on
   * the re-scope edges: construction, `setActive` going live, a
   * route-container swap, a layer transition, explicit `refresh()`. */
  fullScanCount(): number;
}

/** True only for entries THIS module added (directive/unmarked entries are not). */
function isShellOwnedEntry(element: HTMLElement): boolean {
  return element.getAttribute(FOCUSABLE_ATTR) === AUTO_FOCUS_MARKER;
}

/** Drop one shell-owned entry from the registry and un-stamp its element. */
function releaseShellEntry(element: HTMLElement, registry: Set<HTMLElement>): void {
  registry.delete(element);
  element.removeAttribute(FOCUSABLE_ATTR);
}

/**
 * Watch `root` and keep `registry` holding exactly the currently-interactive
 * elements beneath it. Pure over injected seams: the production host injects
 * `document.body` + ui's `focusableRegistry`; tests inject a scratch subtree
 * and a fresh Set. No focus is ever moved, no request is ever made — the
 * registry is passive data the engine reads on keypress.
 *
 * TIZ-2: candidate work is gated on `active` — the host feeds it the
 * engine's own enabled predicate (tv mode / non-player route / no quality
 * flyout). Idle, the pool is empty and only the layer markers are observed,
 * so the `spatialLayer` / `spatialTakeover` mirrors the consent card reads
 * app-wide (M6) stay honest without any scan cost on the player route, where
 * the chrome churns `style` continuously.
 *
 * S-tizen-015 (tizen-020): a coalesced burst no longer re-runs the full scan
 * (querySelectorAll + a computed-style ancestor walk per candidate). Records
 * are applied incrementally — added subtrees admit, removed subtrees release,
 * attribute flips re-evaluate only the flipped node and its focusable
 * descendants — over the WHOLE `root` subtree, so shell chrome and teleported
 * surfaces stay as honest as routed content. The route container (`main`
 * default, `routeContainer` seam) governs where a re-scan is TRIGGERED: a
 * swap of it re-scopes the pool. The full scan survives only on the re-scope
 * edges: construction, `setActive` going live, a container swap, a layer
 * transition, explicit `refresh()`. `fullScanCount()` exposes the tally.
 */
export function createFocusCandidateWatcher(options: {
  root: Element;
  registry: Set<HTMLElement>;
  /** Start live (default) or idle; flip later with `setActive`. */
  active?: boolean;
  /** S-tizen-015: pin the route container explicitly (tests, non-standard
   * shells). Default resolves `#main` in `root`'s document and falls back to
   * `root` itself while no ui shell is mounted. The container governs where a
   * container-swap re-scan is triggered; churn observation always covers the
   * whole `root` subtree. */
  routeContainer?: Element;
}): FocusCandidateWatcher {
  const { root, registry } = options;
  let active = options.active ?? true;
  let destroyed = false;
  /** S-tizen-015 (tizen-020): full candidate re-scans executed since
   * creation, exposed through `fullScanCount()` for the frame-cadence
   * probe. Ordinary mutation bursts never move it. */
  let fullScans = 0;

  /** C2(a) / S-tizen-04: the topmost CONFINING LAYER, or null when the whole
   * surface is navigable. Ranks the layer CLASSES by stacking reality —
   * full-bleed takeover (z-12000) > rating modal (z-9999) > generic ui focus
   * trap — which mirrors the tizenBridge BACK-ladder order. Within a class the
   * LAST match in document order wins: document order is the stacking order
   * for the fixed overlays here, so the last marked element is the one on top. */
  function activeLayer(): HTMLElement | null {
    for (const selector of [
      `[${TAKEOVER_ATTRIBUTE}]`,
      RATING_MODAL_SELECTOR,
      FOCUS_TRAP_SELECTOR
    ]) {
      const marks = root.querySelectorAll<HTMLElement>(selector);
      if (marks.length > 0) return marks[marks.length - 1];
    }
    return null;
  }

  /** tizen-064: does this engine compute layout at all? The geometry arm must
   * abstain where it does not (jsdom / detached documents measure every node
   * 0×0 — there the signal would convict the whole pool instead of the
   * zero-box candidates it targets). Key on CAPABILITY, not on the root's
   * live box: a connected element in a layout-computing engine has at least
   * one client rect even when its box is 0×0 (a zero-height host during
   * boot), while layout-less engines answer with none. The nonzero-root-rect
   * read stays as the second witness for engines that only materialize
   * client rects after first layout. Determined ONCE per scan/flush and
   * threaded through — both reads force layout, and the old per-candidate
   * call meant up to 2N forced layouts per scan, interleaved with the
   * setAttribute writes in `admit` that dirty layout between the reads. */
  function geometryEngineLive(): boolean {
    if (typeof root.getClientRects === 'function' && root.getClientRects().length > 0) {
      return true;
    }
    const rootRect = root.getBoundingClientRect();
    return rootRect.width > 0 && rootRect.height > 0;
  }

  /** C2(b) + tizen-064: on-screen check for a candidate — walks the ancestor
   * chain to `root` because `display:none` does not compute onto descendants
   * while `visibility:hidden` / `opacity` do (the walk catches both, plus the
   * `hidden` attribute at any level). A detached burst (ownerDocument without
   * a view) reads as visible; `root.contains` gates liveness separately.
   * tizen-064 adds the two arms the old walk conceded: computed opacity 0
   * anywhere on the chain, and a zero-box candidate. The geometry arm runs
   * only when `geometryLive` says the engine computes layout (see
   * {@link geometryEngineLive}); the opacity arm needs only computed style,
   * which those engines still answer honestly. */
  function isSpatiallyVisible(element: HTMLElement, geometryLive: boolean): boolean {
    const view = element.ownerDocument?.defaultView;
    if (!view) return true;
    let node: HTMLElement | null = element;
    while (node && root.contains(node)) {
      if (node.hasAttribute('hidden')) return false;
      const style = view.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      if (parseFloat(style.opacity) === 0) return false;
      if (geometryLive && node === element) {
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return false;
      }
      node = node.parentElement;
    }
    return true;
  }

  /** C2(a) / S-tizen-04: when a NEW layer rises over a live focus, the D-pad's
   * ENTER target must not stay parked on a control the user cannot see. Blur
   * the stale focus (lands on body) — the watcher REMOVES focus and never
   * moves or claims it; taking focus into the layer would violate the S512
   * containment doctrine the surfaces themselves honor. */
  function releaseForeignFocus(layer: HTMLElement | null, previous: HTMLElement | null): void {
    if (!layer || layer === previous) return;
    const doc = root.ownerDocument;
    const active = doc?.activeElement;
    if (active && active !== doc?.body && !layer.contains(active)) {
      (active as HTMLElement).blur();
    }
  }

  /** The layer observed at the last refresh — drives the rise-edge blur and
   * kept in sync with the `spatialLayer` mirror. */
  let lastLayer: HTMLElement | null = null;

  /** Register `element` if the directive has not already claimed it. */
  function admit(
    element: HTMLElement,
    layer: HTMLElement | null,
    geometryLive: boolean
  ): void {
    if (registry.has(element) || element.hasAttribute(FOCUSABLE_ATTR)) return;
    // S-tizen-015: the incremental admit path receives nodes from mutation
    // records, not only from the root-scanned query — hold the same liveness
    // boundary the full scan always had.
    if (!root.contains(element)) return;
    // C2(a) / S-tizen-04: under an active layer the pool is that layer's
    // subtree ONLY — background candidates cannot hold focus under a modal.
    if (layer && !layer.contains(element)) return;
    if (!isSpatiallyVisible(element, geometryLive)) return;
    registry.add(element);
    element.setAttribute(FOCUSABLE_ATTR, AUTO_FOCUS_MARKER);
  }

  /** Forget shell entries that left the interactive set (detached, disabled,
   * hidden, or simply outside a risen layer…). */
  function sweep(layer: HTMLElement | null, geometryLive: boolean): void {
    for (const element of Array.from(registry)) {
      if (!isShellOwnedEntry(element)) continue;
      const onScreen =
        root.contains(element) &&
        element.matches(FOCUSABLE_SELECTOR) &&
        isSpatiallyVisible(element, geometryLive) &&
        (!layer || layer.contains(element));
      if (onScreen) continue;
      releaseShellEntry(element, registry);
    }
  }

  /** Track the topmost confining layer: rise-edge blur + BOTH reactive mirrors
   * (the general `spatialLayer` and the takeover-class-only `spatialTakeover`
   * the consent card gates on). Runs in BOTH modes — the mirrors are read
   * app-wide, not only by the engine. `changed` marks a layer transition,
   * which re-scopes the whole pool (S-tizen-015: a legitimate full re-scan
   * edge, unlike ordinary churn). */
  function trackLayer(): { layer: HTMLElement | null; changed: boolean } {
    const layer = activeLayer();
    const changed = layer !== lastLayer;
    releaseForeignFocus(layer, lastLayer);
    lastLayer = layer;
    spatialLayer.value = layer;
    spatialTakeover.value = layer && layer.hasAttribute(TAKEOVER_ATTRIBUTE) ? layer : null;
    return { layer, changed };
  }

  /** Deregister every shell-owned entry (directive entries are untouched). */
  function releaseAll(): void {
    for (const element of Array.from(registry)) {
      if (!isShellOwnedEntry(element)) continue;
      releaseShellEntry(element, registry);
    }
  }

  /** S-tizen-015 (tizen-020): the full document-wide candidate re-scan
   * (querySelectorAll + per-candidate visibility walk). Counted so the
   * frame-cadence probe can prove it no longer runs per burst. */
  function runFullScan(layer: HTMLElement | null): void {
    fullScans++;
    const geometryLive = geometryEngineLive(); // ONE capability read per scan
    for (const element of Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))) {
      admit(element, layer, geometryLive);
    }
    sweep(layer, geometryLive);
  }

  function refresh(): void {
    if (destroyed) return;
    const { layer } = trackLayer();
    if (!active) return;
    runFullScan(layer);
  }

  // S-tizen-015 (tizen-020) r2 cure: the churn-sensitive attribute set
  // (`disabled`, `hidden`, `style` — v-show flips display in place, C2(b))
  // rides the single ROOT binding over the whole subtree, as the parent shape
  // had it. The r2 landing moved it to a second binding scoped to the routed
  // container only, and that is what went stale: the ui shell renders its top
  // bar, actions, skip link, footer and drawer BEFORE `<main id="main">` and
  // @phlix/ui modals Teleport to body, so an in-place flip on any of those
  // produced no record from either observer and the pool stopped matching the
  // interactive set. The cadence win came from applying records INCREMENTALLY
  // in `flush` (added subtrees admit, removed subtrees release, attribute
  // flips re-evaluate the flipped node and its focusable descendants) — not
  // from narrowing the subtree — and it survives untouched. TIZ-2 still
  // holds: while idle the churn attributes are dropped from the filter (root
  // is re-observed marker-only), so `style`/`disabled`/`hidden` churn on the
  // player route never wakes anything.
  const LAYER_MARKER_FILTER: string[] = [
    TAKEOVER_ATTRIBUTE,
    FOCUS_TRAP_ATTRIBUTE,
    RATING_MODAL_ATTRIBUTE
  ];
  const CHURN_FILTER: string[] = ['disabled', 'hidden', 'style'];

  /** The root binding's option set for the CURRENT mode: movement + layer
   * markers always, churn attributes only while live (TIZ-2). */
  function rootObservation(): MutationObserverInit {
    return {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: active
        ? [...LAYER_MARKER_FILTER, ...CHURN_FILTER]
        : LAYER_MARKER_FILTER
    };
  }

  /** The current active route container (see `routeContainer` above). */
  function currentContainer(): Element {
    if (options.routeContainer) return options.routeContainer;
    const doc = root.ownerDocument;
    const main = doc ? doc.getElementById('main') : null;
    return main ?? root;
  }

  let observedContainer: Element | null = null;

  /** Track the current route container. Returns true when it actually
   * changed — a route/shell swap, which re-scopes the pool and earns the
   * one full re-scan the container still buys (S-tizen-015 r2: churn
   * observation rides the root binding; the container governs re-scan
   * TRIGGERS only). */
  function bindContainer(): boolean {
    const next = currentContainer();
    if (next === observedContainer) return false;
    observedContainer = next;
    return true;
  }

  let pending: MutationRecord[] = [];
  let queued = false;

  function schedule(records: MutationRecord[]): void {
    pending.push(...records);
    if (queued) return;
    queued = true;
    // One microtask per burst — the old coalescing shape, but it now drives
    // the incremental pass instead of a full re-scan (tizen-020).
    void Promise.resolve().then(() => {
      queued = false;
      flush();
    });
  }

  function flush(): void {
    const records = pending;
    pending = [];
    if (destroyed) return;
    const { layer, changed } = trackLayer();
    if (!active) return; // mirrors stay honest; the pool is empty while idle
    const swapped = bindContainer();
    if (changed || swapped) {
      runFullScan(layer); // the pool genuinely re-scopes
      return;
    }
    const geometryLive = geometryEngineLive(); // ONE capability read per burst
    for (const record of records) {
      if (record.type === 'childList') {
        // Removals first: a node moved within the same burst releases at its
        // old position and re-admits at its new one (both idempotent).
        for (const node of Array.from(record.removedNodes)) releaseSubtree(node);
        for (const node of Array.from(record.addedNodes)) admitSubtree(node, layer, geometryLive);
      } else if (record.type === 'attributes' && record.target.nodeType === 1) {
        reEvaluate(record.target as HTMLElement, layer, geometryLive);
      }
    }
  }

  /** Incremental admit: a mounted subtree contributes its focusable set. */
  function admitSubtree(node: Node, layer: HTMLElement | null, geometryLive: boolean): void {
    if (node.nodeType !== 1) return;
    const element = node as HTMLElement;
    if (element.matches(FOCUSABLE_SELECTOR)) admit(element, layer, geometryLive);
    for (const inner of Array.from(element.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))) {
      admit(inner, layer, geometryLive);
    }
  }

  /** Incremental release: a detached subtree takes its shell entries with it
   * (directive-owned entries are never touched, same law as `sweep`). */
  function releaseSubtree(node: Node): void {
    if (node.nodeType !== 1) return;
    const element = node as HTMLElement;
    if (isShellOwnedEntry(element)) releaseShellEntry(element, registry);
    for (const inner of Array.from(
      element.querySelectorAll<HTMLElement>(`[${FOCUSABLE_ATTR}="${AUTO_FOCUS_MARKER}"]`)
    )) {
      if (isShellOwnedEntry(inner)) releaseShellEntry(inner, registry);
    }
  }

  /** Incremental re-check: an attribute flip changes interactive-ness or
   * on-screen-ness IN PLACE — re-evaluate the flipped node (when it is or
   * was a candidate) and its focusable descendants, nothing else. */
  function reEvaluate(
    target: HTMLElement,
    layer: HTMLElement | null,
    geometryLive: boolean
  ): void {
    const candidates: HTMLElement[] = [];
    if (target.matches(FOCUSABLE_SELECTOR) || registry.has(target)) candidates.push(target);
    for (const inner of Array.from(target.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))) {
      candidates.push(inner);
    }
    for (const candidate of candidates) {
      const qualifies =
        root.contains(candidate) &&
        candidate.matches(FOCUSABLE_SELECTOR) &&
        isSpatiallyVisible(candidate, geometryLive) &&
        (!layer || layer.contains(candidate));
      if (qualifies) admit(candidate, layer, geometryLive);
      else if (isShellOwnedEntry(candidate)) releaseShellEntry(candidate, registry);
    }
  }

  const rootObserver = new MutationObserver(schedule);

  /** (Re)bind the single root observation with the current mode's filter.
   * Re-observing replaces the option set on the same target; records pending
   * from the old mode are dropped — the synchronous refresh on every mode
   * edge covers them. */
  function bindRoot(): void {
    rootObserver.disconnect();
    rootObserver.observe(root, rootObservation());
  }

  bindRoot();
  bindContainer();
  refresh();

  return {
    refresh,
    fullScanCount(): number {
      return fullScans;
    },
    setActive(next: boolean): void {
      if (destroyed || next === active) return;
      active = next;
      if (!active) {
        // Idle: the churn attributes leave the filter (TIZ-2 — the player
        // route's per-frame `style` churn must not wake the scan). The
        // marker-only binding keeps running so the layer mirrors stay honest.
        bindRoot();
        releaseAll();
        refresh();
        return;
      }
      // Live: restore the churn filter and (re)track the route container — a
      // swap while idle is honored here — then re-scan synchronously.
      bindRoot();
      bindContainer();
      refresh();
    },
    destroy(): void {
      destroyed = true;
      rootObserver.disconnect();
      observedContainer = null;
      // The production boot has exactly one watcher; releasing the mirrors on
      // its teardown keeps "no confining layer" the honest default for late
      // readers (consent card, future bridge rungs).
      spatialLayer.value = null;
      spatialTakeover.value = null;
      lastLayer = null;
      releaseAll();
    }
  };
}
