/**
 * backPolicy.test — S526 AD-10 BACK-ladder pins (pure module, zero DOM).
 *
 * AC-2 "unit-pinned per rung": the decision table is exhaustively pinned —
 * row-snap beats modal-close beats history-back, and the root/inert arm
 * splits in TWO: unconfirmed it raises the exit-confirmation card
 * (`confirm-exit`, S-tizen-003), confirmed it exits (`exit-app`) — so a
 * reorder cannot silently ship. Plus the shelf ancestor walk over fake node
 * chains (jsdom never sees a `tizen.*` call: the whole module is data in /
 * data out).
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect, vi } from 'vitest';
import {
  APP_ROOT_PATH,
  APP_ROOT_ROUTE_NAME,
  closeStagedBackLayers,
  createLayerFocusStack,
  decideBackRung,
  findScrolledRow,
  isAppRootRoute,
  isRowScrolled,
  openBackLayers,
  type BackLayer,
  type RowNode
} from '@/remote/backPolicy';

function layer(id: string, open: boolean): BackLayer {
  return { id, isOpen: () => open, close: vi.fn() };
}

function row(partial: Partial<RowNode> & { parentElement?: RowNode | null } = {}): RowNode {
  return {
    scrollLeft: 0,
    scrollWidth: 0,
    clientWidth: 0,
    parentElement: null,
    ...partial
  };
}

describe('decideBackRung — the ladder order is the law', () => {
  const closed: readonly BackLayer[] = [];

  it('row-snap outranks everything: a panned shelf absorbs the press', () => {
    expect(
      decideBackRung({ rowScrolled: true, openLayers: [layer('modal', true)], atAppRoot: true })
    ).toBe('row-snap');
  });

  it('modal-close outranks history and exit', () => {
    expect(
      decideBackRung({ rowScrolled: false, openLayers: [layer('quality-menu', true)], atAppRoot: true })
    ).toBe('modal-close');
  });

  // S-tizen-003 (finding tizen-003): the root arm is a GATE, not a trigger —
  // unconfirmed it raises the card, and `exit-app` is reachable ONLY through
  // an explicit acceptance. These three legs pin the seat's "test pins the
  // rung gating" acceptance bullet at the pure table.
  it('at the app root with nothing above it, BACK raises the CONFIRM card (never exits unasked)', () => {
    expect(decideBackRung({ rowScrolled: false, openLayers: closed, atAppRoot: true })).toBe('confirm-exit');
  });

  it('an ACCEPTED card at the app root is what reaches exit-app', () => {
    expect(
      decideBackRung({ rowScrolled: false, openLayers: closed, atAppRoot: true, exitConfirmed: true })
    ).toBe('exit-app');
  });

  it('row-snap outranks the confirm card too (nearest absorbable first)', () => {
    expect(
      decideBackRung({ rowScrolled: true, openLayers: closed, atAppRoot: true })
    ).toBe('row-snap');
  });

  it('otherwise BACK walks history toward home', () => {
    expect(decideBackRung({ rowScrolled: false, openLayers: closed, atAppRoot: false })).toBe(
      'history-back'
    );
  });

  // w12: RT-098 — the inert-walk escalation legs of the ladder.
  // S-tizen-003: the escalation now passes THROUGH the card — inertness says
  // the walk is over, it never says the viewer meant to quit.
  it('a prior history-back that left the route unmoved ESCALATES to the confirm card (dead-end cure, gated)', () => {
    expect(
      decideBackRung({ rowScrolled: false, openLayers: closed, atAppRoot: false, priorBackInert: true })
    ).toBe('confirm-exit');
  });

  it('the inert escalation reaches exit-app only once the card is accepted', () => {
    expect(
      decideBackRung({
        rowScrolled: false,
        openLayers: closed,
        atAppRoot: false,
        priorBackInert: true,
        exitConfirmed: true
      })
    ).toBe('exit-app');
  });

  it('row-snap still outranks the inert escalation (nearest absorbable first)', () => {
    expect(
      decideBackRung({ rowScrolled: true, openLayers: closed, atAppRoot: false, priorBackInert: true })
    ).toBe('row-snap');
  });

  it('modal-close still outranks the inert escalation', () => {
    expect(
      decideBackRung({
        rowScrolled: false,
        openLayers: [layer('rating-modal', true)],
        atAppRoot: false,
        priorBackInert: true
      })
    ).toBe('modal-close');
  });

  it('escalation is pure data too: the same inert snapshot re-decides identically', () => {
    const snapshot = { rowScrolled: false, openLayers: closed, atAppRoot: false, priorBackInert: true };
    expect(decideBackRung(snapshot)).toBe(decideBackRung(snapshot));
  });

  it('an OPEN-LAYERS LIST of closed layers is not a layer: decision falls through', () => {
    // decideBackRung reads the ALREADY-FILTERED list; openBackLayers is the
    // filter — this pins the pair composes honestly.
    const all = [layer('a', false), layer('b', false)];
    expect(openBackLayers(all)).toEqual([]);
    expect(decideBackRung({ rowScrolled: false, openLayers: openBackLayers(all), atAppRoot: false })).toBe(
      'history-back'
    );
  });

  it('is PURE: the same snapshot gives the same rung every time', () => {
    const snapshot = { rowScrolled: false, openLayers: [layer('m', true)], atAppRoot: false };
    expect(decideBackRung(snapshot)).toBe(decideBackRung(snapshot));
  });
});

describe('openBackLayers — topmost-first order is preserved', () => {
  it('keeps only open layers, in the host order', () => {
    const layers = [layer('host-modal', false), layer('ui-focus-trap', true), layer('quality-menu', true)];
    expect(openBackLayers(layers).map((l) => l.id)).toEqual(['ui-focus-trap', 'quality-menu']);
  });

  it('the ladder closes the FIRST open entry — never a cascade', () => {
    const top = layer('top', true);
    const bottom = layer('bottom', true);
    const open = openBackLayers([top, bottom]);
    open[0]?.close();
    expect(top.close).toHaveBeenCalledTimes(1);
    expect(bottom.close).not.toHaveBeenCalled();
  });
});

// S-tizen-041 (finding tizen-063) — the ONE staged-close primitive both
// close paths run: BACK's `modal-close` rung (depth 1) and HOME's unwind
// (no depth). These legs pin the depth law so the two can never drift.
describe('closeStagedBackLayers — the staged close BACK and HOME share', () => {
  it('depth 1 closes ONLY the topmost open layer — the no-cascade law', () => {
    const top = layer('top', true);
    const bottom = layer('bottom', true);
    const closed = closeStagedBackLayers([top, bottom], 1);
    expect(top.close).toHaveBeenCalledTimes(1);
    expect(bottom.close).not.toHaveBeenCalled();
    expect(closed.map((l) => l.id)).toEqual(['top']);
  });

  it('no depth closes EVERY open layer, topmost first — HOME unwinds the stack', () => {
    const order: string[] = [];
    const mk = (id: string, open: boolean): BackLayer => ({
      id,
      isOpen: () => open,
      close: () => {
        order.push(id);
      }
    });
    const closed = closeStagedBackLayers([
      mk('exit-confirm', true),
      mk('closed-host', false),
      mk('quick-connect', true),
      mk('quality-menu', true)
    ]);
    expect(order).toEqual(['exit-confirm', 'quick-connect', 'quality-menu']);
    expect(closed.map((l) => l.id)).toEqual(['exit-confirm', 'quick-connect', 'quality-menu']);
  });

  it('a CLOSED layer is never rung: nothing open, nothing closed, nothing returned', () => {
    const a = layer('a', false);
    const b = layer('b', false);
    expect(closeStagedBackLayers([a, b])).toEqual([]);
    expect(a.close).not.toHaveBeenCalled();
    expect(b.close).not.toHaveBeenCalled();
    expect(closeStagedBackLayers([], 1)).toEqual([]);
  });

  it('the open set is snapshotted ONCE: a layer still reporting open after its own close is rung exactly once', () => {
    // The double-close tooth: a host whose surface unmounts asynchronously keeps
    // `isOpen()` true the instant after `close()`, so a re-probing loop would
    // ring it again. The pass runs from the snapshot, not from live state.
    const stubborn = layer('stubborn', true);
    const closed = closeStagedBackLayers([stubborn]);
    expect(stubborn.close).toHaveBeenCalledTimes(1);
    expect(closed).toEqual([stubborn]);
  });

  it('a layer that RISES during the pass belongs to the next press, not this one', () => {
    const rises: BackLayer = {
      id: 'rises',
      isOpen: () => false,
      close: vi.fn()
    };
    const first: BackLayer = {
      id: 'first',
      isOpen: () => true,
      // vi.fn with an implementation: the rise must be observable AND spyable.
      close: vi.fn(() => {
        // its own close makes another surface appear
        rises.isOpen = () => true;
      })
    };
    const closed = closeStagedBackLayers([first, rises]);
    expect(first.close).toHaveBeenCalledTimes(1);
    expect(rises.close).not.toHaveBeenCalled();
    expect(closed.map((l) => l.id)).toEqual(['first']);
  });

  it('depth 0 closes nothing (a press that answers no layer leaves every layer up)', () => {
    const top = layer('top', true);
    expect(closeStagedBackLayers([top], 0)).toEqual([]);
    expect(top.close).not.toHaveBeenCalled();
  });
});

describe('isAppRootRoute — name AND path must agree', () => {
  it('the browse shelf at the router base is the root', () => {
    expect(isAppRootRoute({ name: APP_ROOT_ROUTE_NAME, path: APP_ROOT_PATH })).toBe(true);
  });

  it('a browse route at a deeper path is NOT the floor', () => {
    expect(isAppRootRoute({ name: 'browse', path: '/app/library/1' })).toBe(false);
  });

  it('the player, login, or a route-less fake never reads as root', () => {
    expect(isAppRootRoute({ name: 'player', path: '/app/media/9' })).toBe(false);
    expect(isAppRootRoute({ name: 'login', path: '/app/login' })).toBe(false);
    expect(isAppRootRoute({})).toBe(false);
    expect(isAppRootRoute({ name: 'home' })).toBe(false);
  });
});

describe('isRowScrolled / findScrolledRow — the shelf probe', () => {
  it('a row is scrolled only when it overflows AND is panned off zero', () => {
    expect(isRowScrolled(row({ scrollWidth: 2000, clientWidth: 800, scrollLeft: 10 }))).toBe(true);
    expect(isRowScrolled(row({ scrollWidth: 2000, clientWidth: 800, scrollLeft: 0 }))).toBe(false);
    expect(isRowScrolled(row({ scrollWidth: 800, clientWidth: 800, scrollLeft: 40 }))).toBe(false);
  });

  it('jsdom-default zero geometry is NEVER "scrolled" (no mis-fire on a test DOM)', () => {
    expect(isRowScrolled(row())).toBe(false);
  });

  it('walks up from the focused node (inclusive) to the first scrolled ancestor', () => {
    const shelf = row({ scrollWidth: 3000, clientWidth: 1000, scrollLeft: 250 });
    const poster = row({ parentElement: shelf });
    const page = row({ parentElement: poster });
    // focus is ON the poster; the scroll lives on its ancestor shelf.
    expect(findScrolledRow(poster)).toBe(shelf);
    // focus on the shelf itself still counts.
    expect(findScrolledRow(shelf)).toBe(shelf);
    // focus a level higher keeps walking the same chain to the scrolled shelf.
    expect(findScrolledRow(page)).toBe(shelf);
  });

  it('returns null at the top of an unscrolled chain, and for a null start', () => {
    const plain = row();
    expect(findScrolledRow(plain)).toBeNull();
    expect(findScrolledRow(null)).toBeNull();
  });
});

describe('createLayerFocusStack — the LIFO focus memory AD-9 adopts', () => {
  it('pushes on layer-open and pops topmost-first on layer-close', () => {
    const stack = createLayerFocusStack<string>();
    stack.push('poster-row-2');
    stack.push('quality-flyout');
    expect(stack.depth()).toBe(2);
    expect(stack.pop()).toBe('quality-flyout');
    expect(stack.pop()).toBe('poster-row-2');
  });

  it('popping an empty stack is null, not a throw (fail-soft by shape)', () => {
    const stack = createLayerFocusStack<string>();
    expect(stack.pop()).toBeNull();
    expect(stack.depth()).toBe(0);
  });

  it('clear() wipes the memory (teardown never strands a stale node)', () => {
    const stack = createLayerFocusStack<string>();
    stack.push('a');
    stack.push('b');
    stack.clear();
    expect(stack.depth()).toBe(0);
    expect(stack.pop()).toBeNull();
  });
});
