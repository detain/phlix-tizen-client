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
 * deliberately and the pool honours the class the moment a rating modal (here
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
 * TIZ-2: the full scan (querySelectorAll + a computed-style ancestor walk per
 * candidate, re-run on every coalesced mutation burst incl. `style` flips) is
 * gated on `active` — the host feeds it the engine's own enabled predicate
 * (tv mode / non-player route / no quality flyout). Idle, the pool is empty
 * and only the layer markers are observed, so the `spatialLayer` / `spatialTakeover`
 * mirrors the consent card reads app-wide (M6) stay honest without the scan's cost on
 * the player route, where the chrome churns `style` continuously.
 */
export function createFocusCandidateWatcher(options: {
  root: Element;
  registry: Set<HTMLElement>;
  /** Start live (default) or idle; flip later with `setActive`. */
  active?: boolean;
}): FocusCandidateWatcher {
  const { root, registry } = options;
  let active = options.active ?? true;
  let destroyed = false;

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

  /** C2(b): on-screen check for a candidate — walks the ancestor chain to
   * `root` because `display:none` does not compute onto descendants while
   * `visibility:hidden` does (the walk catches both, plus the `hidden`
   * attribute at any level). A detached burst (ownerDocument without a view)
   * reads as visible; `root.contains` gates liveness separately. */
  function isSpatiallyVisible(element: HTMLElement): boolean {
    const view = element.ownerDocument?.defaultView;
    if (!view) return true;
    let node: HTMLElement | null = element;
    while (node && root.contains(node)) {
      if (node.hasAttribute('hidden')) return false;
      const style = view.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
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
  function admit(element: HTMLElement, layer: HTMLElement | null): void {
    if (registry.has(element) || element.hasAttribute(FOCUSABLE_ATTR)) return;
    // C2(a) / S-tizen-04: under an active layer the pool is that layer's
    // subtree ONLY — background candidates cannot hold focus under a modal.
    if (layer && !layer.contains(element)) return;
    if (!isSpatiallyVisible(element)) return;
    registry.add(element);
    element.setAttribute(FOCUSABLE_ATTR, AUTO_FOCUS_MARKER);
  }

  /** Forget shell entries that left the interactive set (detached, disabled,
   * hidden, or simply outside a risen layer…). */
  function sweep(layer: HTMLElement | null): void {
    for (const element of Array.from(registry)) {
      if (!isShellOwnedEntry(element)) continue;
      const onScreen =
        root.contains(element) &&
        element.matches(FOCUSABLE_SELECTOR) &&
        isSpatiallyVisible(element) &&
        (!layer || layer.contains(element));
      if (onScreen) continue;
      releaseShellEntry(element, registry);
    }
  }

  /** Track the topmost confining layer: rise-edge blur + BOTH reactive mirrors
   * (the general `spatialLayer` and the takeover-class-only `spatialTakeover`
   * the consent card gates on). Runs in BOTH modes — the mirrors are read
   * app-wide, not only by the engine. */
  function trackLayer(): HTMLElement | null {
    const layer = activeLayer();
    releaseForeignFocus(layer, lastLayer);
    lastLayer = layer;
    spatialLayer.value = layer;
    spatialTakeover.value = layer && layer.hasAttribute(TAKEOVER_ATTRIBUTE) ? layer : null;
    return layer;
  }

  /** Deregister every shell-owned entry (directive entries are untouched). */
  function releaseAll(): void {
    for (const element of Array.from(registry)) {
      if (!isShellOwnedEntry(element)) continue;
      releaseShellEntry(element, registry);
    }
  }

  function refresh(): void {
    if (destroyed) return;
    const layer = trackLayer();
    if (!active) return;
    for (const element of Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))) {
      admit(element, layer);
    }
    sweep(layer);
  }

  // childList catches router-view swaps and modal mounts; the attribute set
  // catches every in-place flip that changes interactive-ness or on-screen-ness
  // without node movement: `disabled` (Vue assigns the reflected IDL
  // attribute), `hidden` / `style` (v-show flips display in place, C2(b)) and
  // the three LAYER markers — `data-spatial-takeover`, `data-focus-trap`,
  // `data-rating-modal` (a layer appearing by attribute on a live node, not
  // only by mount, C2(a) / S-tizen-04). Attribute churn coalesces with node
  // churn on the same burst. TIZ-2: while idle only layer markers are
  // observed (childList for a mounting surface, the marker attributes for an
  // in-place flip) — `style`/`disabled`/`hidden` churn never wakes it.
  const LIVE_OPTIONS: MutationObserverInit = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      'disabled',
      'hidden',
      'style',
      TAKEOVER_ATTRIBUTE,
      FOCUS_TRAP_ATTRIBUTE,
      RATING_MODAL_ATTRIBUTE
    ],
  };
  const IDLE_OPTIONS: MutationObserverInit = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [TAKEOVER_ATTRIBUTE, FOCUS_TRAP_ATTRIBUTE, RATING_MODAL_ATTRIBUTE],
  };
  let queued = false;
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    void Promise.resolve().then(() => {
      queued = false;
      refresh();
    });
  });
  observer.observe(root, active ? LIVE_OPTIONS : IDLE_OPTIONS);
  refresh();

  return {
    refresh,
    setActive(next: boolean): void {
      if (destroyed || next === active) return;
      active = next;
      // Re-observing replaces the option set on the same target; records
      // pending from the old mode are dropped — the sync refresh covers them.
      observer.disconnect();
      observer.observe(root, active ? LIVE_OPTIONS : IDLE_OPTIONS);
      if (!active) releaseAll();
      refresh();
    },
    destroy(): void {
      destroyed = true;
      observer.disconnect();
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
