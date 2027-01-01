/**
 * appState — the Tizen platform lifecycle edge folded into the ONE visibility
 * vocabulary (S-tizen-029 / findings phlix-tizen-039 + phlix-tizen-055).
 *
 * Pins, in the registerKeys/voiceControl fake-tizen doctrine:
 *  - resolveTizenApplication: absent global / partial shape / throwing
 *    getCurrentApplication / listener-less app all land on the honest null;
 *  - installAppStateListener: one registration, teardown releases EXACTLY
 *    what was acquired; no platform = silent no-op; a throwing add holds
 *    nothing; a throwing duty never breaks the platform callback chain;
 *  - createPlatformVisibilitySource OFF-platform: the plain `document` BY
 *    IDENTITY + a no-op release (byte-identical boot law — the composite is
 *    never built);
 *  - createPlatformVisibilitySource ON-platform: the composite's
 *    visibilityState maps pause/app-control → 'hidden', resume → 'visible',
 *    terminate is ignored; repeated same-state callbacks dedup (no phantom
 *    edge); BOTH producers (DOM edge and platform edge) wake the ONE listener
 *    set — the duties never see a second dispatcher; release() drops the
 *    platform registration, the DOM bridge and every listener.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  resolveTizenApplication,
  installAppStateListener,
  createPlatformVisibilitySource,
  type TizenAppState,
  type TizenApplicationLike,
  type TizenLike,
} from '@/appState';

/** Fake `tizen.application.getCurrentApplication()` result. */
function fakeApp() {
  const listeners: Array<(state: TizenAppState) => void> = [];
  return {
    listeners,
    addAppStateListener: vi.fn((listener: (state: TizenAppState) => void) => {
      listeners.push(listener);
    }),
    removeAppStateListener: vi.fn((listener: (state: TizenAppState) => void) => {
      const i = listeners.indexOf(listener);
      if (i >= 0) listeners.splice(i, 1);
    }),
    fire(state: TizenAppState) {
      for (const l of [...listeners]) l(state);
    },
  };
}

function fakeTizen(app: unknown): TizenLike {
  return { application: { getCurrentApplication: () => app as TizenApplicationLike | null } };
}

afterEach(() => {
  delete (globalThis as { tizen?: unknown }).tizen;
});

describe('resolveTizenApplication — the guarded platform read', () => {
  it('no tizen global at all (browser dev / jsdom) → null', () => {
    expect(resolveTizenApplication()).toBeNull();
  });

  it('a partially-present shape never deep-accesses blind', () => {
    expect(resolveTizenApplication({})).toBeNull();
    expect(resolveTizenApplication({ application: {} })).toBeNull();
    expect(
      resolveTizenApplication({ application: { getCurrentApplication: () => null } }),
    ).toBeNull();
  });

  it('an app object without addAppStateListener is not a lifecycle source', () => {
    expect(resolveTizenApplication(fakeTizen({} as never))).toBeNull();
  });

  it('a getCurrentApplication that THROWS lands on the honest null (boot never breaks)', () => {
    const hostile: TizenLike = {
      application: {
        getCurrentApplication: () => {
          throw new Error('profile refuses');
        },
      },
    };
    expect(() => resolveTizenApplication(hostile)).not.toThrow();
    expect(resolveTizenApplication(hostile)).toBeNull();
  });

  it('a real-shaped app comes back intact', () => {
    const app = fakeApp();
    expect(resolveTizenApplication(fakeTizen(app))).toBe(app);
  });
});

describe('installAppStateListener — paired registration', () => {
  it('registers once and the teardown releases EXACTLY that listener', () => {
    const app = fakeApp();
    const onState = vi.fn();
    const release = installAppStateListener(onState, fakeTizen(app));
    expect(app.addAppStateListener).toHaveBeenCalledTimes(1);
    expect(app.listeners).toHaveLength(1);

    app.fire('pause');
    expect(onState).toHaveBeenCalledWith('pause');

    release();
    expect(app.removeAppStateListener).toHaveBeenCalledTimes(1);
    expect(app.listeners).toHaveLength(0);
    app.fire('resume'); // released listener is never invoked again
    expect(onState).toHaveBeenCalledTimes(1);
  });

  it('off-platform: silent no-op, nothing held, release safe to call', () => {
    const onState = vi.fn();
    const release = installAppStateListener(onState);
    expect(onState).not.toHaveBeenCalled();
    expect(() => release()).not.toThrow();
  });

  it('a THROWING add holds nothing — the teardown registers no removal', () => {
    const app = fakeApp();
    app.addAppStateListener.mockImplementationOnce(() => {
      throw new Error('feature refused');
    });
    const release = installAppStateListener(vi.fn(), fakeTizen(app));
    expect(app.listeners).toHaveLength(0);
    release();
    expect(app.removeAppStateListener).not.toHaveBeenCalled();
  });

  it('a throwing duty is swallowed INSIDE the callback — the platform chain survives to the next listener', () => {
    const app = fakeApp();
    const boom = installAppStateListener(() => {
      throw new Error('duty exploded');
    }, fakeTizen(app));
    const healthy = vi.fn();
    installAppStateListener(healthy, fakeTizen(app));
    expect(() => app.fire('pause')).not.toThrow();
    expect(healthy).toHaveBeenCalledWith('pause');
    boom();
  });

  it('a throwing remove during teardown never breaks the caller cleanup chain', () => {
    const app = fakeApp();
    const release = installAppStateListener(vi.fn(), fakeTizen(app));
    app.removeAppStateListener.mockImplementationOnce(() => {
      throw new Error('teardown refused');
    });
    expect(() => release()).not.toThrow();
  });
});

describe('createPlatformVisibilitySource — OFF-platform: byte-identical boot', () => {
  it('no tizen global → the plain document BY IDENTITY and a no-op release', () => {
    const { source, release } = createPlatformVisibilitySource();
    expect(source).toBe(document); // identity, not a wrapper — the pre-cure shape
    expect(() => release()).not.toThrow();
  });

  it('a present-but-listenerless tizen still falls back to the plain document', () => {
    const { source } = createPlatformVisibilitySource({ application: {} });
    expect(source).toBe(document);
  });
});

describe('createPlatformVisibilitySource — ON-platform: the ONE composite vocabulary', () => {
  function onPlatform() {
    const app = fakeApp();
    const made = createPlatformVisibilitySource(fakeTizen(app));
    return { app, ...made };
  }

  it('registers the AppStateListener exactly once at creation', () => {
    const { app, release } = onPlatform();
    expect(app.listeners).toHaveLength(1);
    release();
    expect(app.listeners).toHaveLength(0);
  });

  it('pause/app-control report hidden; resume reports visible; terminate is ignored', () => {
    const { app, source, release } = onPlatform();
    const seen: string[] = [];
    source!.addEventListener('visibilitychange', () => seen.push(source!.visibilityState));

    app.fire('pause');
    expect(seen).toEqual(['hidden']);
    app.fire('resume');
    expect(seen).toEqual(['hidden', 'visible']);
    app.fire('app-control');
    expect(seen).toEqual(['hidden', 'visible', 'hidden']);
    app.fire('terminate'); // the app is dying — no edge, no wake
    expect(seen).toEqual(['hidden', 'visible', 'hidden']);
    release();
  });

  it('repeated same-state callbacks dedup — no phantom edge', () => {
    const { app, source, release } = onPlatform();
    const wake = vi.fn();
    source!.addEventListener('visibilitychange', wake);
    app.fire('pause');
    app.fire('pause');
    expect(wake).toHaveBeenCalledTimes(1);
    app.fire('resume');
    app.fire('resume');
    expect(wake).toHaveBeenCalledTimes(2);
    release();
  });

  it('the DOM edge wakes the same listeners — one vocabulary, no second dispatcher', () => {
    const { source, release } = onPlatform();
    const wake = vi.fn();
    source!.addEventListener('visibilitychange', wake);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(wake).toHaveBeenCalledTimes(1);
    release();
    // After release the DOM bridge is gone: the same event wakes nothing.
    document.dispatchEvent(new Event('visibilitychange'));
    expect(wake).toHaveBeenCalledTimes(1);
  });

  it('visibilityState follows the DOM while the platform says foreground', () => {
    const { app, source, release } = onPlatform();
    const original = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState');
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    try {
      app.fire('resume'); // foreground: the composite defers to the DOM
      expect(source!.visibilityState).toBe('hidden');
      app.fire('pause'); // platform away: hidden either way
      expect(source!.visibilityState).toBe('hidden');
    } finally {
      delete (document as { visibilityState?: unknown }).visibilityState;
      if (original) {
        Object.defineProperty(Document.prototype, 'visibilityState', original);
      }
      release();
    }
  });

  it('release() clears the listener set and dedups double-drain safely', () => {
    const { app, source, release } = onPlatform();
    const wake = vi.fn();
    source!.addEventListener('visibilitychange', wake);
    release();
    release(); // idempotent — the ledger may drain it twice by construction
    app.fire('pause');
    expect(wake).not.toHaveBeenCalled();
  });
});
