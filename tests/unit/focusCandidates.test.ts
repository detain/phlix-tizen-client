/**
 * C27 / review tizen__gameux: the spatial engine's candidate pool (`focusableRegistry`
 * from @phlix/ui) had no producer on any real surface — `v-focusable` is never
 * invoked in the pinned ui bundle — so D-pad navigation was inert. These tests
 * pin the shell-side candidate watcher that replaces that missing producer.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  AUTO_FOCUS_MARKER,
  FOCUSABLE_SELECTOR,
  FOCUS_TRAP_ATTRIBUTE,
  TAKEOVER_ATTRIBUTE,
  spatialLayer,
  spatialTakeover,
  createFocusCandidateWatcher,
  type FocusCandidateWatcher
} from '@/spatial/focusCandidates';

/** MutationObserver callbacks arrive as microtasks; a macrotask tick drains them. */
function flushMutations(): Promise<void> {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

function makeElement(tag: string, attributes: Record<string, string> = {}): HTMLElement {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }
  return element;
}

describe('focusCandidates', () => {
  let root: HTMLElement;
  let registry: Set<HTMLElement>;
  let watcher: FocusCandidateWatcher | null;

  function startWatcher(active?: boolean): FocusCandidateWatcher {
    watcher = createFocusCandidateWatcher({ root, registry, active });
    return watcher;
  }

  afterEach(() => {
    vi.restoreAllMocks();
    watcher?.destroy();
    watcher = null;
    root?.remove();
    registry?.clear();
  });

  function scaffold(initialHtml = ''): void {
    root = makeElement('div');
    root.innerHTML = initialHtml;
    document.body.appendChild(root);
    registry = new Set<HTMLElement>();
  }

  it('registers the whole interactive set of a freshly mounted surface', () => {
    scaffold(
      '<a href="#/browse">Browse</a><button>Play</button><input><select></select>' +
        '<textarea></textarea><div tabindex="0">Card</div><div>Plain</div>' +
        '<button disabled>Off</button>'
    );
    startWatcher();

    const [link, button, input, select, textarea, card] = Array.from(
      root.querySelectorAll<HTMLElement>('a, button, input, select, textarea, div')
    );
    for (const element of [link, button, input, select, textarea, card]) {
      expect(registry.has(element)).toBe(true);
      expect(element.getAttribute('data-focusable')).toBe(AUTO_FOCUS_MARKER);
    }
    // Selector is exported and matches the same string the row-snap probe uses.
    expect(FOCUSABLE_SELECTOR).toContain('button:not([disabled])');
  });

  it('never stamps tabindex — native focusability is already guaranteed', () => {
    scaffold('<button id="solo">OK</button>');
    startWatcher();
    const button = root.querySelector<HTMLButtonElement>('#solo')!;
    expect(registry.has(button)).toBe(true);
    expect(button.hasAttribute('tabindex')).toBe(false);
  });

  it('ignores non-interactive nodes and disabled buttons', () => {
    scaffold('<div>Nope</div><button disabled>Off</button><span>x</span>');
    startWatcher();
    expect(registry.size).toBe(0);
  });

  it('picks up nodes added to the surface after registration', async () => {
    scaffold();
    startWatcher();
    expect(registry.size).toBe(0);

    const late = makeElement('button');
    root.appendChild(late);
    await flushMutations();
    expect(registry.has(late)).toBe(true);
  });

  it('drops nodes removed from the surface and un-stamps them', async () => {
    scaffold('<button id="bye">Leave</button>');
    startWatcher();
    const button = root.querySelector<HTMLButtonElement>('#bye')!;
    expect(registry.has(button)).toBe(true);

    button.remove();
    await flushMutations();
    expect(registry.has(button)).toBe(false);
    expect(button.hasAttribute('data-focusable')).toBe(false);
  });

  it('drops an element the moment it turns disabled (in-place flip)', async () => {
    scaffold('<button id="flip">Toggle</button>');
    startWatcher();
    const button = root.querySelector<HTMLButtonElement>('#flip')!;
    expect(registry.has(button)).toBe(true);

    button.disabled = true;
    await flushMutations();
    expect(registry.has(button)).toBe(false);
  });

  it('leaves directive-owned registry entries alone', () => {
    scaffold('<button id="directed">Directive</button>');
    const button = root.querySelector<HTMLButtonElement>('#directed')!;
    // The ui v-focusable directive marks its elements data-focusable="" (empty).
    button.setAttribute('data-focusable', '');
    registry = new Set<HTMLElement>([button]);
    startWatcher();

    expect(registry.has(button)).toBe(true);
    expect(button.getAttribute('data-focusable')).toBe('');

    // Even after detachment the shell must not reclaim directive-owned state.
    button.remove();
    registry.clear();
    registry.add(button);
    watcher?.refresh();
    expect(registry.has(button)).toBe(true);
    expect(button.getAttribute('data-focusable')).toBe('');
  });

  it('destroy releases every shell-owned entry and disconnects the observer', async () => {
    scaffold('<button>A</button><a href="#x">B</a>');
    const active = startWatcher();
    expect(registry.size).toBe(2);

    active.destroy();
    expect(registry.size).toBe(0);
    for (const element of Array.from(root.children)) {
      expect(element.hasAttribute('data-focusable')).toBe(false);
    }

    // Observer is gone: new nodes no longer register.
    const late = makeElement('button');
    root.appendChild(late);
    await flushMutations();
    expect(registry.has(late)).toBe(false);
  });

  it('refresh is idempotent and re-admits nothing twice', () => {
    scaffold('<button>One</button><a href="#two">Two</a>');
    const active = startWatcher();
    const size = registry.size;
    active.refresh();
    active.refresh();
    expect(registry.size).toBe(size);
  });

  // --- C2 (review tizen__gameux Critical + tizen__crossfe Minor 2) ----------

  it('never registers a v-show-hidden (display:none) control, and admits it when shown again', async () => {
    scaffold('<button id="ghost" style="display:none">Hidden</button>');
    startWatcher();
    const ghost = root.querySelector<HTMLButtonElement>('#ghost')!;
    expect(registry.has(ghost)).toBe(false);

    ghost.style.display = '';
    await flushMutations();
    expect(registry.has(ghost)).toBe(true);

    ghost.style.display = 'none';
    await flushMutations();
    expect(registry.has(ghost)).toBe(false);
  });

  it('never registers a node under a hidden or visibility-hidden ancestor', () => {
    scaffold(
      '<div hidden><button id="underHidden">H</button></div>' +
        '<div style="visibility:hidden"><button id="underInvisible">V</button></div>'
    );
    startWatcher();
    expect(registry.has(root.querySelector<HTMLElement>('#underHidden')!)).toBe(false);
    expect(registry.has(root.querySelector<HTMLElement>('#underInvisible')!)).toBe(false);
  });

  it('drops nodes whose subtree is hidden in place (sweep, not just admit)', async () => {
    scaffold('<button id="live">On screen</button>');
    startWatcher();
    const live = root.querySelector<HTMLButtonElement>('#live')!;
    expect(registry.has(live)).toBe(true);

    live.setAttribute('hidden', '');
    await flushMutations();
    expect(registry.has(live)).toBe(false);
    expect(live.hasAttribute('data-focusable')).toBe(false);
  });

  it('a mounted takeover owns the pool: foreign shell entries are swept and re-admitted after it retires', async () => {
    scaffold('<button id="beneath">Under the panel</button>');
    startWatcher();
    const beneath = root.querySelector<HTMLButtonElement>('#beneath')!;
    expect(registry.has(beneath)).toBe(true);

    const takeover = makeElement('div', { [TAKEOVER_ATTRIBUTE]: '' });
    const inside = makeElement('button', { id: 'inside' });
    takeover.append(inside);
    root.appendChild(takeover);
    await flushMutations();

    // Only the takeover subtree is navigable while it is up (C2(a)).
    expect(registry.has(beneath)).toBe(false);
    expect(registry.has(inside)).toBe(true);
    expect(spatialTakeover.value).toBe(takeover);

    takeover.remove();
    await flushMutations();
    expect(registry.has(beneath)).toBe(true);
    expect(registry.has(inside)).toBe(false);
    expect(spatialTakeover.value).toBeNull();
  });

  it('a takeover appearing by attribute flip (no mount) gates the pool too', async () => {
    scaffold('<div id="layer"><button>In</button></div><button id="out">Out</button>');
    startWatcher();
    const layer = root.querySelector('#layer')!;
    const out = root.querySelector<HTMLButtonElement>('#out')!;
    const inBtn = layer.querySelector('button')!;
    expect(registry.has(out)).toBe(true);
    expect(registry.has(inBtn)).toBe(true);

    layer.setAttribute(TAKEOVER_ATTRIBUTE, '');
    await flushMutations();
    expect(registry.has(out)).toBe(false);
    expect(registry.has(inBtn)).toBe(true);
    expect(spatialTakeover.value).toBe(layer);
    layer.removeAttribute(TAKEOVER_ATTRIBUTE);
    await flushMutations();
    expect(spatialTakeover.value).toBeNull();
  });

  it('a focus parked under a rising takeover is released, never re-aimed', async () => {
    scaffold('<button id="parked">Has focus</button>');
    startWatcher();
    const parked = root.querySelector<HTMLButtonElement>('#parked')!;
    parked.focus();
    expect(document.activeElement).toBe(parked);

    const takeover = makeElement('div', { [TAKEOVER_ATTRIBUTE]: '' });
    const inside = makeElement('button');
    takeover.append(inside);
    root.appendChild(takeover);
    await flushMutations();

    // The stale ENTER target is gone (blur → body); nothing stole focus
    // (S512: the watcher REMOVES focus, it never moves or claims it).
    expect(document.activeElement).toBe(document.body);
    expect(takeover.contains(document.activeElement)).toBe(false);
  });

  it('the topmost (last-mounted) takeover wins', async () => {
    scaffold('<button id="deep">B</button>');
    startWatcher();
    const lower = makeElement('div', { [TAKEOVER_ATTRIBUTE]: '' });
    const upper = makeElement('div', { [TAKEOVER_ATTRIBUTE]: '' });
    const inUpper = makeElement('button');
    upper.append(inUpper);
    root.append(lower, upper);
    await flushMutations();
    expect(spatialTakeover.value).toBe(upper);
    expect(registry.has(inUpper)).toBe(true);
    expect(registry.has(root.querySelector<HTMLElement>('#deep')!)).toBe(false);
  });

  it('destroy clears the takeover mirror', async () => {
    scaffold(`<div ${TAKEOVER_ATTRIBUTE}><button>In</button></div>`);
    const active = startWatcher();
    expect(spatialTakeover.value).not.toBeNull();
    active.destroy();
    expect(spatialTakeover.value).toBeNull();
    watcher = null;
  });

  // TIZ-2: the full candidate scan (querySelectorAll + a computed-style
  // ancestor walk per candidate) used to run on EVERY coalesced mutation
  // burst app-wide — including the player route, where the engine is off and
  // the chrome churns `style` continuously. The pool is now gated on the
  // engine's own enabled predicate: idle = no scan, no style observation.
  describe('enabled gate (TIZ-2)', () => {
    it('an idle watcher registers nothing and never walks computed style on style churn', async () => {
      scaffold('<button id="a">A</button><div id="bar" style="width: 0%"></div>');
      const computed = vi.spyOn(window, 'getComputedStyle');
      startWatcher(false);
      expect(registry.size).toBe(0);

      const bar = root.querySelector<HTMLElement>('#bar')!;
      for (let pct = 1; pct <= 5; pct++) {
        bar.style.width = `${pct}%`;
        await flushMutations();
      }
      root.append(makeElement('button'));
      await flushMutations();

      expect(registry.size).toBe(0);
      expect(computed).not.toHaveBeenCalled();
    });

    it('going idle releases every shell-owned entry; going live re-admits the surface', async () => {
      scaffold('<button id="a">A</button>');
      const live = startWatcher();
      const button = root.querySelector<HTMLElement>('#a')!;
      expect(registry.has(button)).toBe(true);

      live.setActive(false);
      expect(registry.has(button)).toBe(false);
      expect(button.hasAttribute('data-focusable')).toBe(false);

      // Churn while idle is not tracked…
      const late = makeElement('button');
      root.append(late);
      await flushMutations();
      expect(registry.has(late)).toBe(false);

      // …and the resume edge re-scans synchronously, then observes again.
      live.setActive(true);
      expect(registry.has(button)).toBe(true);
      expect(registry.has(late)).toBe(true);
      const later = makeElement('button');
      root.append(later);
      await flushMutations();
      expect(registry.has(later)).toBe(true);
    });

    it('idle keeps directive-owned entries untouched', () => {
      scaffold('<button id="d" data-focusable="">D</button>');
      const directive = root.querySelector<HTMLElement>('#d')!;
      registry.add(directive);
      const live = startWatcher();
      live.setActive(false);
      expect(registry.has(directive)).toBe(true);
      expect(directive.getAttribute('data-focusable')).toBe('');
    });

    it('the takeover mirror stays honest while idle (M6 consent card reads it app-wide)', async () => {
      scaffold('<button id="under">U</button>');
      startWatcher(false);
      expect(spatialTakeover.value).toBeNull();

      const panel = makeElement('div', { [TAKEOVER_ATTRIBUTE]: '' });
      panel.append(makeElement('button'));
      root.append(panel);
      await flushMutations();
      expect(spatialTakeover.value).toBe(panel);
      expect(registry.size).toBe(0);

      panel.removeAttribute(TAKEOVER_ATTRIBUTE);
      await flushMutations();
      expect(spatialTakeover.value).toBeNull();
    });

    // S-tizen-04 r2 (review M5 survivor): the takeover idle arm above pins the
    // rise edge via a MOUNT; the trap/rating classes arrive BOTH ways, and the
    // @phlix/ui bundle stamps `data-focus-trap` via setAttribute on a live node
    // (dist: e.value?.setAttribute("data-focus-trap", "")). Stripping those two
    // markers from IDLE_OPTIONS must therefore convict — an in-place flip on an
    // already-mounted node is an attributes-only wake: ONLY the idle attribute
    // filter can see it. Pin both new classes, rise AND fall, plus the
    // takeover-only contract on spatialTakeover.
    it('the trap and rating-modal mirrors stay honest while idle (in-place attribute flip, no mount wake)', async () => {
      scaffold('<div id="trapLayer"><button>In</button></div><div id="ratingLayer"><button>Stars</button></div>');
      startWatcher(false);
      expect(spatialLayer.value).toBeNull();

      const trap = root.querySelector<HTMLElement>('#trapLayer')!;
      trap.setAttribute('data-focus-trap', '');
      await flushMutations();
      expect(spatialLayer.value).toBe(trap);
      // A focus trap is NOT a takeover — the consent-card mirror must stay null.
      expect(spatialTakeover.value).toBeNull();
      // Idle stays idle: the mirror tracks the layer, the pool does not scan.
      expect(registry.size).toBe(0);

      trap.removeAttribute('data-focus-trap');
      await flushMutations();
      expect(spatialLayer.value).toBeNull();

      const rating = root.querySelector<HTMLElement>('#ratingLayer')!;
      rating.setAttribute('data-rating-modal', '');
      await flushMutations();
      expect(spatialLayer.value).toBe(rating);
      expect(spatialTakeover.value).toBeNull();

      rating.removeAttribute('data-rating-modal');
      await flushMutations();
      expect(spatialLayer.value).toBeNull();
    });

    it('setActive after destroy is inert', async () => {
      scaffold('<button id="a">A</button>');
      const live = startWatcher();
      live.destroy();
      watcher = null;
      live.setActive(false); live.setActive(true);
      root.append(makeElement('button'));
      await flushMutations();
      expect(registry.size).toBe(0);
    });
  });

  // S-tizen-04 (finding phlix-tizen-004, High): C2(a) confined the pool only to
  // TAKEOVER roots, so a @phlix/ui focus-trap modal — or the rating-modal layer
  // the BACK ladder already closes — left every background candidate registered:
  // arrow presses landed invisible focus rings UNDERNEATH the modal and ENTER
  // fired unseen actions, the exact defect (a) was written to prevent. The
  // trap/rating classes now gate the pool the same way; `spatialLayer` is the
  // general topmost-confining-layer mirror, while `spatialTakeover` stays
  // takeover-ONLY (the M6 consent card gates on it — a modal surface must not
  // suppress the consent prompt, only a full-bleed takeover may).
  describe('S-tizen-04 — focus-trap / rating-modal layer confinement', () => {
    it('an active focus trap hides background candidates and admits only in-layer focusables', async () => {
      scaffold('<button id="background">B</button>');
      startWatcher();
      const background = root.querySelector<HTMLButtonElement>('#background')!;
      expect(registry.has(background)).toBe(true);

      const trap = makeElement('div', { 'data-focus-trap': '' });
      const inside = makeElement('button', { id: 'in-trap' });
      trap.append(inside);
      root.appendChild(trap);
      await flushMutations();

      expect(registry.has(background)).toBe(false);
      expect(registry.has(inside)).toBe(true);
      expect(spatialLayer.value).toBe(trap);
      expect(spatialTakeover.value).toBeNull();
    });

    it('the rating-modal layer scopes the pool to its own subtree', async () => {
      scaffold('<a id="background" href="#x">B</a>');
      startWatcher();
      const background = root.querySelector<HTMLElement>('#background')!;
      expect(registry.has(background)).toBe(true);

      const overlay = makeElement('div', { 'data-rating-modal': '' });
      const star = makeElement('button', { id: 'star' });
      overlay.append(star);
      root.appendChild(overlay);
      await flushMutations();

      expect(registry.has(background)).toBe(false);
      expect(registry.has(star)).toBe(true);
      expect(spatialLayer.value).toBe(overlay);
    });

    it('a takeover still outranks the modal layers (z-12000 full-bleed card wins)', async () => {
      scaffold('<button id="under-trap">T</button>');
      startWatcher();
      const trap = makeElement('div', { 'data-focus-trap': '' });
      const inTrap = makeElement('button');
      trap.append(inTrap);
      root.append(trap);
      await flushMutations();
      expect(spatialLayer.value).toBe(trap);

      const takeover = makeElement('div', { [TAKEOVER_ATTRIBUTE]: '' });
      const inTakeover = makeElement('button');
      takeover.append(inTakeover);
      root.append(takeover);
      await flushMutations();

      expect(spatialLayer.value).toBe(takeover);
      expect(spatialTakeover.value).toBe(takeover);
      expect(registry.has(inTrap)).toBe(false);
      expect(registry.has(inTakeover)).toBe(true);
    });

    it('dismissing a layer restores the full pool', async () => {
      scaffold('<button id="background">B</button><div data-focus-trap><button id="in">I</button></div>');
      startWatcher();
      const background = root.querySelector<HTMLButtonElement>('#background')!;
      const trap = root.querySelector<HTMLElement>('[data-focus-trap]')!;
      expect(registry.has(background)).toBe(false);
      expect(registry.has(trap.querySelector('button')!)).toBe(true);

      trap.remove();
      await flushMutations();
      expect(registry.has(background)).toBe(true);
      expect(spatialLayer.value).toBeNull();
    });

    it('a trap appearing by attribute flip (no mount) gates the pool, and unsetting restores it', async () => {
      scaffold('<div id="layer"><button>In</button></div><button id="out">Out</button>');
      startWatcher();
      const layer = root.querySelector<HTMLElement>('#layer')!;
      const out = root.querySelector<HTMLButtonElement>('#out')!;
      const inBtn = layer.querySelector('button')!;
      expect(registry.has(out)).toBe(true);
      expect(registry.has(inBtn)).toBe(true);

      layer.setAttribute('data-focus-trap', '');
      await flushMutations();
      expect(registry.has(out)).toBe(false);
      expect(registry.has(inBtn)).toBe(true);
      expect(spatialLayer.value).toBe(layer);

      layer.removeAttribute('data-focus-trap');
      await flushMutations();
      expect(registry.has(out)).toBe(true);
      expect(spatialLayer.value).toBeNull();
    });

    it('focus parked outside a rising trap is released, never re-aimed', async () => {
      scaffold('<button id="parked">Has focus</button>');
      startWatcher();
      const parked = root.querySelector<HTMLButtonElement>('#parked')!;
      parked.focus();
      expect(document.activeElement).toBe(parked);

      const trap = makeElement('div', { 'data-focus-trap': '' });
      trap.append(makeElement('button'));
      root.appendChild(trap);
      await flushMutations();

      // Same S512 law as the takeover rise-edge: blur to body, no claim.
      expect(document.activeElement).toBe(document.body);
      expect(trap.contains(document.activeElement)).toBe(false);
    });
  });

  // S-tizen-015 (findings phlix-tizen-020 + phlix-tizen-064): the coalesced
  // burst used to run a FULL document-wide re-scan (querySelectorAll + a
  // per-candidate computed-style walk) on EVERY frame that mutated the DOM,
  // and the visibility test conceded opacity-0 / zero-box candidates. The
  // pool now syncs INCREMENTALLY — churn observation rides the single ROOT
  // binding over the whole subtree, and the route container governs only
  // where a re-scan is TRIGGERED — and the two visibility arms are real
  // exclusions.
  describe('S-tizen-015 — frame cadence, container scope, visibility arms', () => {
    it('drives 12 frames of mutation activity with zero per-frame full re-scans', async () => {
      scaffold('<button id="anchor">A</button>');
      const active = startWatcher();
      const anchor = root.querySelector<HTMLElement>('#anchor')!;
      // The construction scan is the only one so far.
      expect(active.fullScanCount()).toBe(1);

      for (let frame = 0; frame < 12; frame++) {
        const transient = makeElement('button', { id: `f${frame}` });
        root.appendChild(transient); // mount burst
        await flushMutations();
        transient.style.color = `rgb(${frame}, 0, 0)`; // attribute churn
        anchor.style.width = `${100 + frame}px`;
        await flushMutations();
        transient.remove(); // unmount burst
        await flushMutations();
      }

      // 36 coalesced bursts, ZERO full re-scans: the old shape ran refresh()
      // on every one of them (measured pre-change on a scratch copy of the
      // legacy wiring: 1 + 36 = 37 full scans for this exact cadence).
      expect(active.fullScanCount()).toBe(1);
      // Correctness survives the cadence: the anchor stays registered and
      // every transient that mounted + churned + unmounted released cleanly.
      expect(registry.has(anchor)).toBe(true);
      expect(registry.size).toBe(1);
    });

    it('a layer transition still re-scans exactly once (the bounded full-scan arms)', async () => {
      scaffold('<button id="bg">B</button>');
      const active = startWatcher();
      expect(active.fullScanCount()).toBe(1);

      const takeover = makeElement('div', { [TAKEOVER_ATTRIBUTE]: '' });
      takeover.append(makeElement('button'));
      root.append(takeover);
      await flushMutations();
      expect(active.fullScanCount()).toBe(2); // rise edge re-scopes the pool

      takeover.remove();
      await flushMutations();
      expect(active.fullScanCount()).toBe(3); // fall edge restores it
    });

    it('re-scans exactly once on a route-container swap; churn rides the root binding', async () => {
      scaffold(
        '<main id="main"><button id="in-main">M</button></main><button id="outside">O</button>'
      );
      const active = startWatcher();
      const main = root.querySelector<HTMLElement>('#main')!;
      const inMain = root.querySelector<HTMLButtonElement>('#in-main')!;
      const outside = root.querySelector<HTMLElement>('#outside')!;
      expect(active.fullScanCount()).toBe(1);
      expect(registry.has(inMain)).toBe(true);
      expect(registry.has(outside)).toBe(true);

      // In-place flip INSIDE the container: incremental release, no re-scan.
      inMain.disabled = true;
      await flushMutations();
      expect(registry.has(inMain)).toBe(false);
      expect(active.fullScanCount()).toBe(1);

      // Route/shell swap: the container element is replaced wholesale.
      main.remove();
      const swapped = makeElement('main', { id: 'main' });
      const fresh = makeElement('button', { id: 'fresh' }) as HTMLButtonElement;
      swapped.append(fresh);
      root.append(swapped);
      await flushMutations();

      expect(registry.has(fresh)).toBe(true);
      expect(registry.has(inMain)).toBe(false);
      expect(registry.has(outside)).toBe(true);
      // Exactly ONE swap-triggered re-scope re-scan — not one per record.
      expect(active.fullScanCount()).toBe(2);

      // Churn on the NEW container flows through the single root binding —
      // the swap changed the re-scan TRIGGER, not the observed scope.
      fresh.disabled = true;
      await flushMutations();
      expect(registry.has(fresh)).toBe(false);
      expect(active.fullScanCount()).toBe(2);
    });

    it('excludes an opacity-0 candidate at admit and sweeps it on a flip (tizen-064)', async () => {
      scaffold(
        '<button id="ghost" style="opacity: 0">Ghost</button>' +
          '<div style="opacity: 0"><button id="under-ghost">Under</button></div>' +
          '<button id="solid">Solid</button>'
      );
      startWatcher();
      const ghost = root.querySelector<HTMLElement>('#ghost')!;
      const under = root.querySelector<HTMLElement>('#under-ghost')!;
      const solid = root.querySelector<HTMLElement>('#solid')!;
      // REAL exclusion: absent from the candidate pool, not just a false helper.
      expect(registry.has(ghost)).toBe(false);
      expect(registry.has(under)).toBe(false); // ancestor opacity counts too
      expect(registry.has(solid)).toBe(true);

      ghost.style.opacity = '1';
      await flushMutations();
      expect(registry.has(ghost)).toBe(true);

      ghost.style.opacity = '0';
      await flushMutations();
      expect(registry.has(ghost)).toBe(false);
      expect(ghost.hasAttribute('data-focusable')).toBe(false);
    });

    it('excludes a zero-geometry candidate when the engine computes layout (tizen-064)', () => {
      scaffold('<button id="flat">Flat</button><button id="boxy">Boxy</button>');
      const flat = root.querySelector<HTMLElement>('#flat')!;
      const boxy = root.querySelector<HTMLElement>('#boxy')!;
      const rect = (width: number, height: number): DOMRect =>
        ({
          x: 0,
          y: 0,
          width,
          height,
          top: 0,
          left: 0,
          right: width,
          bottom: height,
          toJSON: () => ({ x: 0, y: 0, width, height, top: 0, left: 0, right: width, bottom: height })
        }) as DOMRect;
      // A layout-computing engine: the container measures real geometry…
      vi.spyOn(root, 'getBoundingClientRect').mockImplementation(() => rect(1920, 1080));
      // …so a 0×0 candidate is honestly excluded and a boxed one is not.
      vi.spyOn(flat, 'getBoundingClientRect').mockImplementation(() => rect(0, 0));
      vi.spyOn(boxy, 'getBoundingClientRect').mockImplementation(() => rect(120, 40));
      startWatcher();
      expect(registry.has(flat)).toBe(false);
      expect(registry.has(boxy)).toBe(true);
    });

    it('the geometry arm abstains in a layout-less engine (jsdom measures every node 0×0)', () => {
      scaffold('<button id="plain">P</button>');
      startWatcher();
      // No rect stubs: the root itself measures 0×0, so the arm cannot convict
      // the whole pool — the candidate still registers despite zero geometry.
      // (The opacity arm above needs no layout and is honest in jsdom.)
      expect(registry.has(root.querySelector<HTMLElement>('#plain')!)).toBe(true);
    });

    // S-tizen-015 r2 (review critical): the r2 landing moved churn observation
    // (`disabled`/`hidden`/`style`) off `root` onto a second binding scoped to
    // the routed `<main id="main">`. That strands every focusable OUTSIDE the
    // container: the ui shell renders its top bar, actions, skip link, footer
    // and drawer BEFORE `<main id="main">` (@phlix/ui dist phlix-ui.js:204-232)
    // and modals Teleport to body — an in-place flip on those produced no
    // record from either observer, so the pool drifted from the interactive
    // set in BOTH directions. These pins use production geometry (root =
    // document.body, the real SpatialNavHost wiring) and assert REAL pool
    // membership; both redden against 2772d4ad and hold on the cure (churn
    // rides the root binding again, incrementality — the source of the 36→1
    // cadence win — is untouched).
    function productionScaffold(html: string): void {
      // SpatialNavHost.vue mounts the watcher with root: document.body.
      document.body.innerHTML = html;
      // Module-scope `root` for afterEach: a detached scratch node, so its
      // remove() never eats the body these pins own.
      root = makeElement('div');
      registry = new Set<HTMLElement>();
    }

    function teardownProductionBody(): void {
      watcher?.destroy();
      watcher = null;
      document.body.innerHTML = '';
    }

    it('r2: releases an out-of-container focusable that flips to disabled (shell bar + teleported modal)', async () => {
      productionScaffold(
        '<div class="shell">' +
          '<header class="shell__bar"><nav><button id="navbtn">Movies</button></nav></header>' +
          '<main id="main"><button id="inmain">Card</button></main>' +
        '</div>' +
        '<div id="teleported"><button id="modalbtn">Confirm</button></div>'
      );
      const active = (watcher = createFocusCandidateWatcher({
        root: document.body,
        registry,
        active: true
      }));
      const nav = document.getElementById('navbtn')!;
      const modal = document.getElementById('modalbtn')!;
      const inMain = document.getElementById('inmain')!;
      expect(registry.has(nav)).toBe(true);
      expect(registry.has(modal)).toBe(true);
      expect(registry.has(inMain)).toBe(true);

      // In-place churn OUTSIDE the routed container: the top-bar entry goes
      // disabled (auth-gated nav), the teleported modal hides.
      nav.setAttribute('disabled', '');
      modal.setAttribute('hidden', '');
      await flushMutations();

      expect(registry.has(nav)).toBe(false);
      expect(nav.hasAttribute('data-focusable')).toBe(false);
      expect(registry.has(modal)).toBe(false);
      // The in-container control is untouched by their churn.
      expect(registry.has(inMain)).toBe(true);
      // …and the cure did not buy correctness with cadence: still ONE scan.
      expect(active.fullScanCount()).toBe(1);

      teardownProductionBody();
    });

    it('r2: admits an out-of-container focusable that becomes operable after the first scan', async () => {
      productionScaffold(
        '<div class="shell">' +
          '<header class="shell__bar"><nav><button id="navbtn" disabled>Movies</button></nav></header>' +
          '<main id="main"><button id="inmain" disabled>Card</button></main>' +
        '</div>' +
        '<div id="teleported"><button id="modalbtn" disabled>Confirm</button></div>'
      );
      const active = (watcher = createFocusCandidateWatcher({
        root: document.body,
        registry,
        active: true
      }));
      const nav = document.getElementById('navbtn')!;
      const modal = document.getElementById('modalbtn')!;
      const inMain = document.getElementById('inmain')!;
      // Construction scan admits none of them — all start disabled.
      expect(registry.has(nav)).toBe(false);
      expect(registry.has(modal)).toBe(false);
      expect(registry.has(inMain)).toBe(false);

      // A sign-in resolves: the shell-bar entry and the teleported modal
      // become operable IN PLACE, outside the routed container.
      nav.removeAttribute('disabled');
      modal.removeAttribute('disabled');
      inMain.removeAttribute('disabled');
      await flushMutations();

      expect(registry.has(nav)).toBe(true);
      expect(registry.has(modal)).toBe(true);
      expect(registry.has(inMain)).toBe(true);
      expect(nav.getAttribute('data-focusable')).toBe(AUTO_FOCUS_MARKER);
      // The admission is incremental, not a re-scope: still ONE scan.
      expect(active.fullScanCount()).toBe(1);

      teardownProductionBody();
    });

    // S-tizen-015 r3 (minor): a class-driven opacity fade must not STRAND a
    // teleported surface's buttons. @phlix/ui's fades are CSS-class rules
    // (`.phlix-modal-enter-from{opacity:0}` plus the DESCENDANT rule
    // `.phlix-modal-enter-from .phlix-modal__panel{opacity:0}` — the zero
    // computed opacity lands on the panel while Vue's <Transition> flips
    // `classList` on the OVERLAY and writes no `style` attribute at all), and
    // the root churn filter deliberately omits `class`: measured over 60
    // frames with a 40-candidate pool, adding it turned ZERO wakeups into 60
    // flushes / 192 records / 193 focusable-subtree queries, and an ancestor
    // class flip multiplied the computed-style walks 32x (454 -> 14866). The
    // cure is the scoped non-subtree fade watch in focusCandidates.ts; these
    // pins reproduce the shipped Modal sequence against the REAL vendored CSS
    // bytes (the reviewer's probe6 shape) and pin the cost boundary.
    /** The shipped modal-fade rules, read from the pinned bundle (never a
     * hand-copied paraphrase) together with their scope attribute. */
    function shippedModalFadeCss(): { css: string; scope: string } {
      const dist = readFileSync(
        path.resolve(__dirname, '..', '..', 'node_modules', '@phlix', 'ui', 'dist', 'style.css'),
        'utf8'
      );
      const rules = dist
        .split('}')
        .filter((block) => /phlix-modal-(enter-from|leave-to)/.test(block) && /opacity:0/.test(block))
        .map((block) => `${block}}`);
      // Non-vacuous: the bundle really ships BOTH the overlay rule and the
      // descendant panel rule (this is what puts the zero opacity on a node
      // other than the one whose class flips).
      expect(rules.length, 'pinned ui must ship the class-driven modal fade').toBeGreaterThanOrEqual(2);
      const scope = /data-v-[0-9a-f]+/.exec(rules[0])?.[0];
      expect(scope, 'modal fade rules are scoped-style attributes').toBeTruthy();
      return { css: `<style>${rules.join('\n')}</style>`, scope: scope! };
    }

    it('r3: a class-driven modal fade re-admits the stranded buttons on settle, with no full re-scan', async () => {
      const { css, scope } = shippedModalFadeCss();
      productionScaffold(
        css +
          '<div class="shell">' +
          '<header class="shell__bar"><nav><button id="navbtn">Movies</button></nav></header>' +
          '<main id="main"><button id="inmain">Card</button></main>' +
          '</div>'
      );
      const active = (watcher = createFocusCandidateWatcher({
        root: document.body,
        registry,
        active: true
      }));
      await flushMutations();
      expect(registry.has(document.getElementById('navbtn')!)).toBe(true);
      expect(active.fullScanCount()).toBe(1);

      // The shipped Modal mounts a body-level Teleport INSIDE a rise: the
      // overlay carries the enter-from class, the panel (descendant rule) is
      // the node that computes opacity 0, and the trap marker rides the same
      // patch — so this is a layer-rise full scan against a mid-fade subtree.
      const overlay = document.createElement('div');
      overlay.className = 'phlix-modal phlix-modal-enter-from';
      overlay.innerHTML =
        `<div id="panel" class="phlix-modal__panel" ${scope}="" ${FOCUS_TRAP_ATTRIBUTE}="" tabindex="-1">` +
        '<button id="close">Close</button><button id="confirm">Confirm</button></div>';
      document.body.append(overlay);
      await flushMutations();
      const panel = document.getElementById('panel')!;
      const close = document.getElementById('close')!;
      const confirm = document.getElementById('confirm')!;
      const nav = document.getElementById('navbtn')!;
      // The r3 finding's premise, asserted rather than assumed: mid-fade the
      // modal buttons are excluded (the panel computes opacity 0 via the real
      // descendant rule) and the layer rise cut the background.
      expect(spatialLayer.value).toBe(panel);
      expect(registry.has(close)).toBe(false);
      expect(registry.has(confirm)).toBe(false);
      expect(registry.has(nav)).toBe(false);
      expect(active.fullScanCount()).toBe(2);

      // The fade settles EXACTLY as Vue does: a classList flip on the overlay,
      // no style/disabled/hidden write anywhere. The fade watch revisits the
      // stranded candidates; the admission is incremental, not a re-scan.
      overlay.classList.remove('phlix-modal-enter-from');
      overlay.classList.add('phlix-modal-enter-to');
      await flushMutations();
      expect(registry.has(close)).toBe(true);
      expect(registry.has(confirm)).toBe(true);
      expect(close.getAttribute('data-focusable')).toBe(AUTO_FOCUS_MARKER);
      expect(active.fullScanCount()).toBe(2); // no full re-scan bought back
      // Layer confinement survives the settle: the background stays cut off.
      expect(registry.has(nav)).toBe(false);

      teardownProductionBody();
    });

    it('r3: `class` stays OUT of the whole-subtree churn filter — the fade watch is the scoped cure', () => {
      // The seat's purpose is per-frame cost; `class` on the whole-subtree
      // binding is the highest-churn attribute in a Vue app (measured above).
      // Pin the SHAPE that keeps the win: churn filter = exactly the three
      // attributes, and the only `class` listener is the fade watch —
      // non-subtree, so it can never grow into a document-wide class churn
      // binding, and it has zero targets whenever nothing is mid-fade.
      const code = readFileSync(
        path.resolve(__dirname, '..', '..', 'src', 'spatial', 'focusCandidates.ts'),
        'utf8'
      )
        .replace(/\/\*[\s\S]*?\*\//g, '') // strip block comments
        .replace(/^\s*\/\/.*$/gm, ''); // strip line comments — scan the CODE
      const churn = /const CHURN_FILTER: string\[\] = \[([^\]]*)\];/.exec(code);
      expect(churn, 'CHURN_FILTER must exist').not.toBeNull();
      const attrs = churn![1]
        .split(',')
        .map((s) => s.trim().replace(/^'|'$/g, ''))
        .filter((s) => s.length > 0);
      expect(attrs).toEqual(['disabled', 'hidden', 'style']);
      expect(code).toMatch(/attributeFilter: \['class'\], subtree: false/);
      // Exactly ONE subtree:true binding (the root one) — the fade watch is
      // non-subtree and no third whole-document listener can sneak in.
      expect(code.match(/subtree: true/g)).toHaveLength(1);
    });

    it('r3: the primary capability witness (client rects) drives the geometry arm both ways', () => {
      // Reviewer r3 info: jsdom answers 0 client rects for EVERY node (probe7),
      // so across the whole battery the primary leg of geometryEngineLive()
      // never returns true — deleting it left all pins green (mutation-tested).
      // Stub getClientRects here to drive that arm directly. Two sides:
      const rect = (width: number, height: number): DOMRect =>
        ({
          x: 0,
          y: 0,
          width,
          height,
          top: 0,
          left: 0,
          right: width,
          bottom: height,
          toJSON: () => ({ x: 0, y: 0, width, height, top: 0, left: 0, right: width, bottom: height })
        }) as DOMRect;
      scaffold('<button id="flat">Flat</button><button id="boxy">Boxy</button>');
      const flat = root.querySelector<HTMLElement>('#flat')!;
      const boxy = root.querySelector<HTMLElement>('#boxy')!;
      // SIDE 1 — primary witness TRUE: a real engine where `root` has client
      // rects, while the root's OWN box measures 0×0 (the boot-time zero-height
      // host). The old root-rect-only guard abstains here and admits the 0×0
      // candidate; the capability-shaped witness instead says "layout exists"
      // and the arm excludes it. This side cannot pass through the second
      // witness — it is false by construction.
      vi.spyOn(root, 'getClientRects').mockImplementation(
        () => ({ length: 1 }) as unknown as DOMRectList
      );
      vi.spyOn(root, 'getBoundingClientRect').mockImplementation(() => rect(0, 0));
      vi.spyOn(flat, 'getBoundingClientRect').mockImplementation(() => rect(0, 0));
      vi.spyOn(boxy, 'getBoundingClientRect').mockImplementation(() => rect(120, 40));
      startWatcher();
      expect(registry.has(flat)).toBe(false); // arm ACTIVE via the primary witness
      expect(registry.has(boxy)).toBe(true);
      watcher?.destroy();
      watcher = null;
      registry.clear();
      // SIDE 2 — primary witness FALSE (0 rects, the jsdom default) AND second
      // witness false (unstubbed root measures 0×0): abstain, the 0×0 candidate
      // survives. Honest disclosure: in jsdom this side is the DEFAULT path and
      // passes even without the primary arm — it exists so the pin pair cannot
      // be satisfied by deleting the arm entirely (side 1 reddens) while the
      // abstention semantics themselves drift (side 2 reddens).
      const fresh = makeElement('div');
      fresh.innerHTML = '<button id="flat2">Flat</button>';
      document.body.appendChild(fresh);
      root = fresh;
      registry = new Set<HTMLElement>();
      startWatcher();
      expect(registry.has(fresh.querySelector<HTMLElement>('#flat2')!)).toBe(true);
    });
  });
});
