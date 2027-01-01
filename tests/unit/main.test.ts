import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PhlixMessagesConfig } from '@phlix/ui';
import { readRuntimeFailures } from '@/runtimeDiagnostics';

// --- Module mocks -----------------------------------------------------------
// CSS side-effect imports are meaningless under jsdom — stub them out.
vi.mock('@phlix/ui/style.css', () => ({}));
vi.mock('@phlix/ui/fonts.css', () => ({}));
// polyfills runs at import time; harmless under jsdom but stub to keep it inert.
vi.mock('@/polyfills', () => ({}));

const fakePinia = { __pinia: true };
// S515 / S-tizen-49 — the probe steer MOVED from a one-shot pre-mount
// `beforeEach` to a post-verdict `router.replace` at boot's tail (mount is now
// optimistic). The fake exposes both seams: `replace` carries the live steer,
// `beforeEach` stays so the pins can assert the RETIRED mechanism never runs.
const routerUnregister = vi.fn();
const routerBeforeEach = vi.fn((..._args: unknown[]) => routerUnregister);
// S-tizen-022 (finding tizen-030) — boot now registers an OBSERVE-ONLY
// beforeEach/afterEach pair so the deferred steer can see whether a
// navigation is in flight / where boot landed. The fake answers both seams
// and carries the live `currentRoute` the tail compares against.
const routerAfterEach = vi.fn((..._args: unknown[]) => routerUnregister);
const fakeCurrentRoute: { value: { name: string; fullPath: string } } = {
  value: { name: 'browse', fullPath: '/app' }
};
const routerReplace = vi.fn(async (..._args: unknown[]) => {});
const fakeRouter = {
  __router: true,
  beforeEach: routerBeforeEach,
  afterEach: routerAfterEach,
  currentRoute: fakeCurrentRoute,
  replace: routerReplace
};
const mountSpy = vi.fn();
const fakeApp = {
  mount: mountSpy,
  config: { globalProperties: { $pinia: fakePinia, $router: fakeRouter } }
};
const createPhlixApp = vi.fn((..._args: unknown[]) => fakeApp);
// S510 — the hub-relay transient status surface uses the shared @phlix/ui toast
// store; fake it so we can assert the single, non-modal notice lifecycle.
const toastWarning = vi.fn((..._args: unknown[]) => 4242);
const toastDismiss = vi.fn();
const fakeToast = {
  warning: toastWarning,
  dismiss: toastDismiss,
  info: vi.fn(() => 4242),
  error: vi.fn(() => 4242),
  success: vi.fn(() => 4242),
  show: vi.fn(() => 4242),
  clear: vi.fn()
};
// Stub the admin route builder + page main.ts pulls from @phlix/ui to assemble
// its menu + extraRoutes; the builder returns a marker route so tests can assert it.
const ADMIN_ROUTE = { path: '/app/admin/dashboard', name: 'admin-dashboard' };
// S-tizen-22 fix1 (review r1 MAJOR-2, phlix-tizen-025): named so the wiring
// pin below can read what boot CONSTRUCTED THE STORE WITH — the relay token
// store must ride the boot-probed surface, never a second raw localStorage
// read. S500 law holds: a `new`-constructed mock needs a function impl.
const localStorageTokenStoreMock = vi.fn(function () {
  return {};
});
// S515 — src/bootProbe.ts reuses the exported @phlix/ui probeServer; mock it so
// boot() paths (reachable / unreachable / empty-skip) are pinned without network.
const probeServerMock = vi.fn(async (..._args: unknown[]) => true);
// S-tizen-03 — the identity watch reads the sealed bundle's auth store through
// these seams; fakes keep boot light and let tests drive transitions directly.
const fakeAuth: { isLoggedIn: boolean; user: { id: string } | null } = {
  isLoggedIn: false,
  user: null
};
const watchMock = vi.fn((..._args: unknown[]) => () => {});
vi.mock('@phlix/ui', async () => ({
  // Forward the real pure-string exports the i18n accessor imports: the mock
  // replaces the whole module graph, and these two must stay genuine.
  ...(await vi.importActual<Record<string, unknown>>('@phlix/ui')),
  createPhlixApp: (...args: unknown[]) => createPhlixApp(...args),
  buildAdminRoutes: () => [ADMIN_ROUTE],
  probeServer: (...args: unknown[]) => probeServerMock(...args),
  LibraryScanPage: { template: '<div />' },
  usePlayerStore: vi.fn(() => ({})),
  useSpatialNav: vi.fn(),
  usePreferencesStore: vi.fn(() => ({ tv: true })),
  useToastStore: () => fakeToast,
  useAuthStore: () => fakeAuth,
  // S500 vitest 3→5: vi.fn() mock is `new`-constructed by src/main.ts, and v4/v5
  // requires a function/class impl (an arrow impl is not a constructor).
  ApiClient: vi.fn(function () {
    return { get: vi.fn() };
  }),
  LocalStorageTokenStore: localStorageTokenStoreMock
}));

const FAKE_HEADERS = { 'X-Phlix-Device-ID': 'dev', 'X-Phlix-Device-Type': 'samsung-tizen' };
const buildPhlixHeaders = vi.fn((..._args: unknown[]) => FAKE_HEADERS);
vi.mock('@phlix/contracts', () => ({
  buildPhlixHeaders: (...args: unknown[]) => buildPhlixHeaders(...args)
}));

const installTizenBridge = vi.fn((..._args: unknown[]) => () => {});
vi.mock('@/tizenBridge', () => ({
  installTizenBridge: (...args: unknown[]) => installTizenBridge(...args),
  // S-tizen-62 (phlix-tizen-093) — boot now takes pinia/router through the
  // choke, so the mock must answer for it too. It mirrors the real contract
  // exactly: an identity read of the two global properties. The existing
  // `secondUse`-with-fakePinia/fakeRouter pins below therefore double as
  // choke-through identity pins — a choke that copied or wrapped instead of
  // handing back the mounted app's own instances reddens them.
  readPhlixAppContext: (app: unknown) => {
    const gp = (
      app as { config: { globalProperties: Record<string, unknown> } }
    ).config.globalProperties;
    return { pinia: gp.$pinia, router: gp.$router };
  },
  // Review M5 — the real ActionToastOverlay module still loads in this graph
  // and imports the YELLOW echo gate; a plain ref stand-in keeps the mock
  // surface complete (nothing in boot tests toggles it). S-tizen-023 (finding
  // tizen-031) adds the transport siblings: the overlay now also imports the
  // player-route live-gate ref and the gated-action set.
  lastYellowWasLive: { value: false },
  lastTransportWasLive: { value: false },
  PLAYER_ROUTE_ONLY_ACTIONS: new Set([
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
  ])
}));

// S522 AD-20 — boot installs the gamepad→key bridge once; mock it so the boot
// tests assert the call without starting a real rAF loop under jsdom.
const installGamepadBridge = vi.fn((..._args: unknown[]) => () => {});
vi.mock('@/remote/gamepadBridge', () => ({
  installGamepadBridge: (...args: unknown[]) => installGamepadBridge(...args)
}));

// S-tizen-48 (phlix-tizen-059) — boot now LISTENS the media probe's release on
// the teardown list; mock the module so the drain tests can watch that exact
// closure (the real probe swaps the global Audio constructor — pointless and
// fiddly under jsdom), and keep the ScreenSaverOverlay import of
// hasActiveAudioPlayback resolvable inside the mocked graph.
const installMediaActivityProbe = vi.fn((..._args: unknown[]) => () => {});
vi.mock('@/mediaActivity', () => ({
  installMediaActivityProbe: (...args: unknown[]) => installMediaActivityProbe(...args),
  hasActiveAudioPlayback: () => false
}));

// S298 — the hub-relay consumer boot wiring: resolve → open → dispatch.
// S-tizen-03 adds the close leg the rewire/identity paths drive.
const resolveHubRelayConfigMock = vi.fn();
const openHubRelayConnectionMock = vi.fn();
const closeHubRelayConnectionMock = vi.fn();
vi.mock('@/api/hubRelay', () => ({
  resolveHubRelayConfig: (...args: unknown[]) => resolveHubRelayConfigMock(...args),
  openHubRelayConnection: (...args: unknown[]) => openHubRelayConnectionMock(...args),
  closeHubRelayConnection: () => closeHubRelayConnectionMock(),
  // M-TIZEN-12 r2 — main.ts threads the relay's own hatch read through the
  // resolve-boundary gate; the boot tests run it OFF (the shipped posture).
  insecureRelayHatchEnabled: () => false
}));

const wirePendingPlayMediaDispatcherMock = vi.fn((..._args: unknown[]) => () => {});
vi.mock('@/syncplayDispatch', () => ({
  wirePendingPlayMediaDispatcher: (...args: unknown[]) => wirePendingPlayMediaDispatcherMock(...args)
}));

const applyPendingPlayMediaMock = vi.fn();
const fakeSyncPlayStore = {
  applyPendingPlayMedia: applyPendingPlayMediaMock,
  consumePendingPlayMedia: vi.fn(),
  pendingPlayMedia: null
};
vi.mock('@/stores/useSyncPlayStore', () => ({
  useSyncPlayStore: () => fakeSyncPlayStore
}));

// S-tizen-03 — the account-caching stores the identity watch resets; mocking
// them keeps the boot graph light and makes the resets assertable.
const trackPrefReset = vi.fn();
const musicReset = vi.fn();
vi.mock('@/stores/useTrackPreferenceStore', () => ({
  useTrackPreferenceStore: () => ({ resetForIdentityChange: trackPrefReset })
}));
vi.mock('@/stores/useMusicStore', () => ({
  useMusicStore: () => ({ resetForIdentityChange: musicReset })
}));

vi.mock('@/SpatialNavHost.vue', () => ({ default: { name: 'SpatialNavHost' } }));

// S521 — boot starts the heartbeat ONLY when consent was already granted, so the
// telemetry module is faked with controllable consent + spies. buildTelemetryDeps
// echoes its input so the start call is observable without real timers/network.
const getConsentMock = vi.fn(() => false);
const startTelemetryMock = vi.fn();
// S-tizen-10 — the connection watcher now drives the rebind lane too; fake the
// two extra exports so main.ts imports resolve and the calls are observable.
const rebindTelemetryMock = vi.fn();
const stopTelemetryMock = vi.fn();
vi.mock('@/telemetry', () => ({
  getConsent: (...a: unknown[]) => getConsentMock(...(a as [])),
  startTelemetry: (...a: unknown[]) => startTelemetryMock(...(a as [])),
  buildTelemetryDeps: vi.fn((x: unknown) => x),
  rebindTelemetry: (...a: unknown[]) => rebindTelemetryMock(...(a as [])),
  stopTelemetry: (...a: unknown[]) => stopTelemetryMock(...(a as [])),
}));

// Second-app (createApp) mock — chainable use().use().mount().
// S-tizen-032 (finding tizen-044) — the boot tail now also reads `unmount`
// (each root app's release rides the teardown ledger), so the fake carries it.
const secondMount = vi.fn();
const secondUse = vi.fn();
const secondUnmount = vi.fn();
const secondApp = { use: secondUse, mount: secondMount, unmount: secondUnmount };
secondUse.mockReturnValue(secondApp);
vi.mock('vue', () => ({
  createApp: vi.fn(() => secondApp),
  defineComponent: vi.fn((...args: unknown[]) => ({ setup: () => {}, ...(args[0] as object) })),
  computed: vi.fn((fn: unknown) => fn),
  reactive: vi.fn((obj: unknown) => obj),
  ref: vi.fn((val: unknown) => ({ value: val })),
  isRef: vi.fn(() => false),
  nextTick: vi.fn((fn: () => unknown) => Promise.resolve(fn())),
  // S-tizen-03 — the identity watch; tests capture the callback and drive it.
  watch: (...args: unknown[]) => watchMock(...args),
}));

describe('boot (Tizen renderer entry)', () => {
  beforeEach(() => {
    vi.resetModules();
    createPhlixApp.mockClear().mockReturnValue(fakeApp);
    mountSpy.mockClear();
    buildPhlixHeaders.mockClear().mockReturnValue(FAKE_HEADERS);
    installTizenBridge.mockClear().mockReturnValue(() => {});
    secondMount.mockClear();
    secondUse.mockClear().mockReturnValue(secondApp);
    secondUnmount.mockClear();
    resolveHubRelayConfigMock.mockClear().mockReturnValue(null);
    openHubRelayConnectionMock.mockClear();
    localStorageTokenStoreMock.mockClear();
    closeHubRelayConnectionMock.mockClear();
    trackPrefReset.mockClear();
    musicReset.mockClear();
    watchMock.mockClear().mockReturnValue(() => {});
    fakeAuth.isLoggedIn = false;
    fakeAuth.user = null;
    toastWarning.mockClear().mockReturnValue(4242);
    toastDismiss.mockClear();
    wirePendingPlayMediaDispatcherMock.mockClear().mockReturnValue(() => {});
    applyPendingPlayMediaMock.mockClear();
    probeServerMock.mockReset().mockImplementation(async () => true);
    routerBeforeEach.mockClear().mockReturnValue(routerUnregister);
    routerAfterEach.mockClear().mockReturnValue(routerUnregister);
    fakeCurrentRoute.value = { name: 'browse', fullPath: '/app' };
    routerUnregister.mockClear();
    routerReplace.mockReset();
    vi.unstubAllEnvs();
    globalThis.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('M2 cure: the wired config.connectScan surfaces LAN-known servers as pick-from-list rows', async () => {
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://192.168.1.40:8097');
    globalThis.localStorage.setItem('phlix.deviceId', 'tizen-fixed');
    globalThis.localStorage.setItem(
      'phlix.serverHistory',
      JSON.stringify(['http://192.168.1.40:8097', 'http://192.168.1.9:8097'])
    );
    // .40 answers phlix /health; .9 (CORS-shy) is network-opaque; the swept
    // gateway .1 answers {status:'ok'} without a version.
    const healthSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === 'http://192.168.1.40:8097/health') {
        return { ok: true, status: 200, json: async () => ({ status: 'ok', version: '1.2.3' }) } as Response;
      }
      if (url === 'http://192.168.1.1:8097/health') {
        return { ok: true, status: 200, json: async () => ({ status: 'ok' }) } as Response;
      }
      throw new TypeError('opaque network failure');
    });
    vi.stubGlobal('fetch', healthSpy);

    const mod = await import('@/main');
    await mod.boot();
    const cfg = createPhlixApp.mock.calls.at(-1)?.[0] as {
      connectScan?: () => Promise<Array<{ url: string; label?: string }>>;
    };
    expect(typeof cfg.connectScan).toBe('function');

    const rows = await cfg.connectScan!();
    // Confirmed rows lead (the known .40 with its version, then the swept
    // gateway .1); the unconfirmed-but-known .9 is still offered last; the
    // other silent sweep guesses never appear. Typing stays the fallback.
    expect(rows).toEqual([
      { url: 'http://192.168.1.40:8097', label: 'v1.2.3' },
      { url: 'http://192.168.1.1:8097' },
      { url: 'http://192.168.1.9:8097' },
    ]);
    // Privilege-honest transport: every probe is a plain root /health GET.
    for (const call of healthSpy.mock.calls) {
      expect(String(call[0])).toMatch(/\/health$/);
    }
  });

  it('builds samsung-tizen headers, creates a TV app with HLS config, mounts + bridges', async () => {
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://my-tv-server:8096');
    globalThis.localStorage.setItem('phlix.deviceId', 'tizen-fixed');

    const mod = await import('@/main');
    await mod.boot();

    expect(buildPhlixHeaders).toHaveBeenCalledWith({
      deviceId: 'tizen-fixed',
      deviceName: 'Phlix for Samsung TV',
      deviceType: 'samsung-tizen'
    });

    expect(createPhlixApp).toHaveBeenCalledWith(
      expect.objectContaining({
        app: 'server',
        apiBase: 'http://my-tv-server:8096',
        deviceHeaders: FAKE_HEADERS,
        defaultTv: true,
        defaultTheme: 'nocturne',
        branding: { wordmark: 'Phlix' },
        requireConnection: true,
        onConnectionChange: expect.any(Function),
        // Review tizen__casualgamer M2 — the connect-scan seam MUST be present:
        // omitting it silently hides the ui Scan affordance (the whole cure).
        connectScan: expect.any(Function)
      })
    );

    const cfg = createPhlixApp.mock.calls[0][0] as { playerHlsConfig?: Record<string, unknown> };
    expect(cfg.playerHlsConfig).toBeDefined();
    // Full six-key pin (w12: RT-083 cure). Each value is the deliberate choice
    // against the hls.js 1.6.16 default it overrides — see the docblock on
    // TIZEN_HLS_CONFIG in src/main.ts; 30/60MB sit AT default, 180/90 sit
    // BELOW it, nothing above. A silent drift up reddens here.
    expect(cfg.playerHlsConfig).toEqual({
      maxBufferLength: 30,
      maxMaxBufferLength: 180,
      maxBufferSize: 60 * 1000 * 1000,
      backBufferLength: 90,
      capLevelToPlayerSize: true,
      enableSoftwareAES: true
    });

    expect(mountSpy).toHaveBeenCalledWith('#phlix-app');
    expect(installTizenBridge).toHaveBeenCalledWith(fakeApp);
  });

  it('passes the i18n messages + error-catalog seams into createPhlixApp (en = empty override, behavior-preserving)', async () => {
    const mod = await import('@/main');
    createPhlixApp.mockClear();
    await mod.boot();

    const cfg = createPhlixApp.mock.calls[0][0] as { messages?: PhlixMessagesConfig; locale?: string };
    // The FIELD MUST be present — that is the wiring. The 'en' override is
    // EMPTY because English IS ui's default language, so ui's mergeMessages
    // reproduces the defaults exactly (proven deep in i18n.test.ts against the
    // real bundle). A missing key here would mean the seam silently un-wired
    // itself.
    expect(cfg).toHaveProperty('messages');
    expect(cfg.messages).toEqual({});
    // S-tizen-17 (phlix-tizen-020): the error-catalog seam rides the SAME
    // resolved locale — under jsdom navigator.language 'en-US' resolves to 'en'.
    expect(cfg.locale).toBe('en');
  });

  it('S-tizen-17: config.locale tracks the resolved locale, not just messages (VITE_PHLIX_LOCALE=de-DE)', async () => {
    // One locale truth per boot (phlix-tizen-020): before the cure, ui received
    // the German MESSAGES override but never the error-catalog choice, so
    // wire-errors rendered from the English catalog on a German build. Both
    // seams must move together.
    vi.stubEnv('VITE_PHLIX_LOCALE', 'de-DE');
    const mod = await import('@/main'); // module already cached: no extra boot
    createPhlixApp.mockClear();
    await mod.boot();

    const cfg = createPhlixApp.mock.calls[0][0] as { messages?: PhlixMessagesConfig; locale?: string };
    expect(cfg.locale).toBe('de');
    // The DE override is non-empty (real translations), unlike the en floor.
    expect(Object.keys(cfg.messages ?? {}).length).toBeGreaterThan(0);
  });

  it('S522 AD-20: boot installs the gamepad→key bridge exactly once', async () => {
    const mod = await import('@/main');
    // The import above fired the module-scope `void boot()` once; wipe that so
    // the count below reflects ONLY the explicit boot() under test.
    installGamepadBridge.mockClear();
    await mod.boot();
    expect(installGamepadBridge).toHaveBeenCalledTimes(1);
  });

  it('mounts the spatial-nav host as a second app sharing pinia + router', async () => {
    const { createApp } = await import('vue');
    const mod = await import('@/main');
    await mod.boot();

    expect(createApp).toHaveBeenCalled();
    // shares the SAME pinia + router instances from the main app — and since
    // S-tizen-62 (phlix-tizen-093) they arrive through readPhlixAppContext, so
    // these are identity pins on the ONE typed boundary too: the boot-side
    // consumers (overlay .use(), relay wiring, tail steer) must all observe
    // the mounted app's own instances, never a copy or re-wrapped stand-in.
    expect(secondUse).toHaveBeenCalledWith(fakePinia);
    expect(secondUse).toHaveBeenCalledWith(fakeRouter);
    expect(secondMount).toHaveBeenCalledWith('#phlix-spatial-host');
  });

  it('uses an EMPTY base (→ Connect screen) when no server URL and no env URL', async () => {
    vi.stubEnv('VITE_PHLIX_SERVER_URL', '');
    const mod = await import('@/main');
    await mod.boot();
    expect(createPhlixApp).toHaveBeenLastCalledWith(
      expect.objectContaining({ app: 'server', apiBase: '', requireConnection: true })
    );
  });

  it('uses the build-time env URL when no persisted server URL', async () => {
    vi.stubEnv('VITE_PHLIX_SERVER_URL', 'http://env-tv:8096');
    const mod = await import('@/main');
    await mod.boot();
    expect(createPhlixApp).toHaveBeenLastCalledWith(
      expect.objectContaining({ apiBase: 'http://env-tv:8096' })
    );
  });

  it('mirrors a Connect-screen choice back into localStorage (and clears it on null)', async () => {
    vi.stubEnv('VITE_PHLIX_SERVER_URL', '');
    const mod = await import('@/main');
    await mod.boot();
    const cfg = createPhlixApp.mock.calls.at(-1)?.[0] as {
      onConnectionChange: (url: string | null) => void;
    };
    cfg.onConnectionChange('http://chosen-tv:8096');
    expect(globalThis.localStorage.getItem('phlix.serverUrl')).toBe('http://chosen-tv:8096');
    // S529 / AD-24 — a Connect choice is also recorded into the bounded
    // address-history that seeds the first-run connect suggestions (privilege-
    // honest: this data source replaces a blind subnet sweep under `internet`).
    expect(JSON.parse(globalThis.localStorage.getItem('phlix.serverHistory') ?? '[]')).toEqual([
      'http://chosen-tv:8096',
    ]);
    cfg.onConnectionChange(null);
    expect(globalThis.localStorage.getItem('phlix.serverUrl')).toBeNull();
    // A null (disconnect) clears the active URL but keeps history for re-onboarding.
    expect(JSON.parse(globalThis.localStorage.getItem('phlix.serverHistory') ?? '[]')).toEqual([
      'http://chosen-tv:8096',
    ]);
  });

  it('M-TIZEN-07: onConnectionChange REFUSES a poisoned scheme at the storage boundary (clean value intact, history untouched, loud warn)', async () => {
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://tv:8096');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const mod = await import('@/main');
    await mod.boot();
    const cfg = createPhlixApp.mock.calls.at(-1)?.[0] as {
      onConnectionChange: (url: string | null) => void;
    };
    cfg.onConnectionChange('javascript:alert(document.cookie)');
    cfg.onConnectionChange(' JAVASCRIPT\t:alert(1)');
    cfg.onConnectionChange('data:text/html,<script>steal()</script>');
    // Refusing a bad write never destroys the good state, and the poison is
    // NEVER recorded into the suggestion history either.
    expect(globalThis.localStorage.getItem('phlix.serverUrl')).toBe('http://tv:8096');
    expect(globalThis.localStorage.getItem('phlix.serverHistory') ?? '[]').toBe('[]');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('non-http(s) scheme'));
    warnSpy.mockRestore();
  });

  it('M-TIZEN-07: a legacy-poisoned persisted base boots to the EMPTY base (→ Connect screen), never to the poison', async () => {
    vi.stubEnv('VITE_PHLIX_SERVER_URL', '');
    globalThis.localStorage.setItem('phlix.serverUrl', 'javascript:alert(1)');
    const mod = await import('@/main');
    await mod.boot();
    expect(createPhlixApp).toHaveBeenLastCalledWith(
      expect.objectContaining({ app: 'server', apiBase: '', requireConnection: true })
    );
  });

  it('M-TIZEN-07 + r2: a poisoned persisted hubUrl resolves as UNSET; the http server-origin fallback is refused at the boundary (dial law unchanged)', async () => {
    // r2 law flip (disclosed): at r1 boot fed `serverUrl: 'http://tv:8096'`
    // VERBATIM to the credential-transport resolver — the permissive feed
    // M-TIZEN-12r2 closes. The poison slot still sanitizes to null exactly as
    // M-TIZEN-07 pinned; the plaintext fallback now arrives as '' with a loud
    // one-time boot disclosure instead of a doomed dial-side config.
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://tv:8096');
    globalThis.localStorage.setItem('phlix.hubUrl', 'data:text/html,evil');
    globalThis.localStorage.setItem('phlix.hubServerId', 'srv-abc123');
    globalThis.localStorage.setItem('phlix.hubAccessToken', 'hub-jwt');
    // M-TIZEN-37 liveness anchor — the companion hub JWT survives boot only
    // beside a ui session row (orphan reconciliation, see reconcileHostCredentialRows).
    globalThis.localStorage.setItem('access_token', 'ui-session-jwt');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mod = await import('@/main');
    await mod.boot();
    expect(resolveHubRelayConfigMock).toHaveBeenCalledWith(
      expect.objectContaining({ serverUrl: '', hubUrl: null, serverId: 'srv-abc123' })
    );
    expect(errorSpy.mock.calls.map((c) => String(c[0])).join('\n')).toContain(
      'Credential transport base http://tv:8096 refused at the resolve boundary'
    );
    errorSpy.mockRestore();
  });

  it('M-TIZEN-07: a poisoned persisted base is never a scan candidate, never the sweep anchor, never probed', async () => {
    globalThis.localStorage.setItem('phlix.serverUrl', 'javascript:alert(1)');
    globalThis.localStorage.setItem('phlix.deviceId', 'tizen-fixed');
    globalThis.localStorage.setItem(
      'phlix.serverHistory',
      JSON.stringify(['http://192.168.1.9:8097'])
    );
    const healthSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === 'http://192.168.1.1:8097/health') {
        return { ok: true, status: 200, json: async () => ({ status: 'ok', version: '9' }) } as Response;
      }
      throw new TypeError('opaque network failure');
    });
    vi.stubGlobal('fetch', healthSpy);

    const mod = await import('@/main');
    await mod.boot();
    const cfg = createPhlixApp.mock.calls.at(-1)?.[0] as {
      connectScan?: () => Promise<Array<{ url: string; label?: string }>>;
    };
    const rows = await cfg.connectScan!();
    // The persisted poison never reaches the rows…
    for (const row of rows) expect(row.url).not.toMatch(/javascript/i);
    // …and the sweep anchored on the most-recent CLEAN history address (the
    // gateway .1 confirmed it), so every probe URL is a plain http /health GET.
    for (const call of healthSpy.mock.calls) {
      expect(String(call[0])).toMatch(/^https?:\/\/[^/]+\/health$/);
    }
    expect(rows.map((row) => row.url)).toContain('http://192.168.1.1:8097');
  });

  it('S298: resolves the hub context from the persisted slots at boot', async () => {
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://tv:8096');
    globalThis.localStorage.setItem('phlix.hubUrl', 'http://hub-tv:8800');
    globalThis.localStorage.setItem('phlix.hubServerId', 'srv-abc123');
    globalThis.localStorage.setItem('phlix.hubAccessToken', 'hub-jwt');
    // M-TIZEN-37 liveness anchor — the companion hub JWT survives boot only
    // beside a ui session row (orphan reconciliation, see reconcileHostCredentialRows).
    globalThis.localStorage.setItem('access_token', 'ui-session-jwt');

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mod = await import('@/main');
    await mod.boot();

    expect(resolveHubRelayConfigMock).toHaveBeenCalledWith(
      expect.objectContaining({
        // M-TIZEN-12 r2: the plaintext server-origin fallback is refused at
        // the boundary (''), while the EXPLICIT hubUrl slot keeps the M06
        // precedence (demoting a configured origin would repoint the relay at
        // another host — its TLS refusal stays at the dial, untouched).
        serverUrl: '',
        hubUrl: 'http://hub-tv:8800',
        serverId: 'srv-abc123',
        envHubUrl: null,
        envHubServerId: null,
        accessTokenProvider: expect.any(Function)
      })
    );
    expect(resolveHubRelayConfigMock.mock.calls[0][0].accessTokenProvider()).toBe('hub-jwt');
    // The fallback refusal is still disclosed (honest posture: the persisted
    // server URL IS plaintext), but it changes nothing here — the EXPLICIT
    // hubUrl slot above keeps its M06 precedence and its dial-side law.
    expect(errorSpy.mock.calls.map((c) => String(c[0])).join('\n')).toContain(
      'Credential transport base http://tv:8096 refused at the resolve boundary'
    );
    errorSpy.mockRestore();
  });

  it('M-TIZEN-12 r2: an https server-origin fallback survives the boundary verbatim (legit config, zero disclosure noise)', async () => {
    globalThis.localStorage.setItem('phlix.serverUrl', 'https://tv.example:8096');
    globalThis.localStorage.setItem('phlix.hubServerId', 'srv-abc123');
    globalThis.localStorage.setItem('phlix.hubAccessToken', 'hub-jwt');
    // M-TIZEN-37 liveness anchor — the companion hub JWT survives boot only
    // beside a ui session row (orphan reconciliation, see reconcileHostCredentialRows).
    globalThis.localStorage.setItem('access_token', 'ui-session-jwt');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mod = await import('@/main');
    await mod.boot();
    expect(resolveHubRelayConfigMock).toHaveBeenCalledWith(
      expect.objectContaining({ serverUrl: 'https://tv.example:8096', hubUrl: null })
    );
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('S298: opens the hub-relay consumer + wires the dispatch point when a hub context resolves', async () => {
    const resolved = {
      serverId: 'srv-abc123',
      hubBaseUrl: 'http://hub-tv:8800',
      tokenProvider: () => 'relay-tok'
    };
    resolveHubRelayConfigMock.mockReturnValue(resolved);

    const mod = await import('@/main');
    await mod.boot();

    expect(openHubRelayConnectionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        serverId: 'srv-abc123',
        hubBaseUrl: 'http://hub-tv:8800',
        tokenProvider: expect.any(Function)
      })
    );
    const openCfg = openHubRelayConnectionMock.mock.calls[0][0] as {
      onPendingCommand: (command: unknown) => void;
    };
    // A delivered frame is adopted into the SyncPlay store (the consumer pair).
    openCfg.onPendingCommand({ mediaId: 'media-9' });
    expect(applyPendingPlayMediaMock).toHaveBeenCalledWith({ mediaId: 'media-9' });

    expect(wirePendingPlayMediaDispatcherMock).toHaveBeenCalledWith(
      fakeSyncPlayStore,
      expect.objectContaining({
        player: expect.anything(),
        resolveMedia: expect.any(Function)
      })
    );
  });

  it('S-tizen-029 (tizen-039): off-platform boot feeds the relay the plain document BY IDENTITY — byte-identical pre-cure shape', async () => {
    const resolved = {
      serverId: 'srv-abc123',
      hubBaseUrl: 'http://hub-tv:8800',
      tokenProvider: () => 'relay-tok'
    };
    resolveHubRelayConfigMock.mockReturnValue(resolved);

    const mod = await import('@/main');
    await mod.boot();

    // at(-1): the module-load implicit boot (when this file's first import)
    // and the explicit boot both dial; the LAST config is this test's boot.
    const openCfg = openHubRelayConnectionMock.mock.calls.at(-1)![0] as {
      visibilitySource: unknown;
    };
    // No `tizen` global in jsdom: the composite is never built; the relay's
    // S510 wait + phlix-tizen-012 watch keep listening on the very `document`
    // they resolved by default before this row landed.
    expect(openCfg.visibilitySource).toBe(document);
  });

  it('S-tizen-029 (tizen-039): a platform AppStateListener edge feeds the SAME re-sync wait the relay armed', async () => {
    const registered: Array<(state: string) => void> = [];
    const addAppStateListener = vi.fn((l: (state: string) => void) => registered.push(l));
    const removeAppStateListener = vi.fn();
    (globalThis as { tizen?: unknown }).tizen = {
      application: { getCurrentApplication: () => ({ addAppStateListener, removeAppStateListener }) },
    };
    try {
      const resolved = {
        serverId: 'srv-abc123',
        hubBaseUrl: 'http://hub-tv:8800',
        tokenProvider: () => 'relay-tok'
      };
      resolveHubRelayConfigMock.mockReturnValue(resolved);

      const mod = await import('@/main');
      await mod.boot();

      // Registered once per boot (this file re-imports under resetModules, so
      // the module-load implicit boot + the explicit boot = two), and the
      // relay config carries the composite — the platform lifecycle event,
      // not a second dispatcher.
      expect(addAppStateListener).toHaveBeenCalledTimes(2);
      const platformEdge = registered.at(-1)!;
      const openCfg = openHubRelayConnectionMock.mock.calls.at(-1)![0] as {
        visibilitySource: {
          visibilityState: string;
          addEventListener: (t: string, l: () => void) => void;
        };
      };
      const source = openCfg.visibilitySource;
      expect(source).not.toBe(document);

      const wakes: string[] = [];
      source.addEventListener('visibilitychange', () => wakes.push(source.visibilityState));
      platformEdge('pause'); // HOME parks the app — the DOM may never say hidden
      expect(wakes).toEqual(['hidden']);
      platformEdge('resume'); // the foreground edge the duties were waiting for
      expect(wakes).toEqual(['hidden', 'visible']);
      platformEdge('terminate'); // dying app: no edge, nothing left to re-sync
      expect(wakes).toEqual(['hidden', 'visible']);
    } finally {
      delete (globalThis as { tizen?: unknown }).tizen;
    }
  });

  it('S-tizen-22 fix1 (phlix-tizen-025): the relay token store is CONSTRUCTED WITH the boot-probed storage surface — one guarded identity, no second raw read', async () => {
    // Review r1 MAJOR-2: pre-fix the ApiClient's LocalStorageTokenStore was
    // built with NO backing argument — a sealed-store default that re-reads
    // raw localStorage behind boot's back, bypassing the probe belt the rest
    // of boot rides. The pin below is the only place the injected surface is
    // observable; it is RED on the stripped constructor (red-first proof in
    // the register), GREEN on the threaded one.
    const resolved = {
      serverId: 'srv-abc123',
      hubBaseUrl: 'http://hub-tv:8800',
      tokenProvider: () => 'relay-tok'
    };
    resolveHubRelayConfigMock.mockReturnValue(resolved);

    const mod = await import('@/main');
    await mod.boot();

    // Healthy jsdom webview: the guarded probe returns the REAL surface BY
    // IDENTITY (createGuardedStorage main.ts:203-219 belt), so boot's single
    // probed surface is exactly the jsdom localStorage the rest of this file
    // already drives its slots through.
    expect(localStorageTokenStoreMock).toHaveBeenCalledWith(globalThis.localStorage);
  });

  it('S510: surfaces ONE transient, non-modal notice on waiting-visible and clears it on recovery', async () => {
    const resolved = {
      serverId: 'srv-abc123',
      hubBaseUrl: 'http://hub-tv:8800',
      tokenProvider: () => 'relay-tok'
    };
    resolveHubRelayConfigMock.mockReturnValue(resolved);

    const mod = await import('@/main');
    await mod.boot();

    const openCfg = openHubRelayConnectionMock.mock.calls[0][0] as {
      onStatusChange: (status: string) => void;
    };
    // Ladder exhausted → waiting-visible: exactly one auto-dismissing warning.
    openCfg.onStatusChange('waiting-visible');
    expect(toastWarning).toHaveBeenCalledTimes(1);
    expect(toastWarning.mock.calls[0][1]).toEqual(expect.objectContaining({ duration: 6000 }));
    // A repeat waiting-visible must NOT stack a second notice (single surface).
    openCfg.onStatusChange('waiting-visible');
    expect(toastWarning).toHaveBeenCalledTimes(1);
    // Any live status clears the transient notice (it never persists as a modal).
    openCfg.onStatusChange('open');
    expect(toastDismiss).toHaveBeenCalledWith(4242);
    // A fresh exhaustion starts one new notice.
    openCfg.onStatusChange('waiting-visible');
    expect(toastWarning).toHaveBeenCalledTimes(2);
  });

  it('phlix-tizen-058: wires onUnresolved to the S510 notice lane — one auto-dismissing warning naming the title', async () => {
    const resolved = {
      serverId: 'srv-abc123',
      hubBaseUrl: 'http://hub-tv:8800',
      tokenProvider: () => 'relay-tok'
    };
    resolveHubRelayConfigMock.mockReturnValue(resolved);

    const mod = await import('@/main');
    await mod.boot();

    // The refusal lane is no longer unwired: the dispatcher receives an
    // onUnresolved callback (finding phlix-tizen-058: the slot pin without a
    // user surface was the defect).
    expect(wirePendingPlayMediaDispatcherMock).toHaveBeenCalledWith(
      fakeSyncPlayStore,
      expect.objectContaining({ onUnresolved: expect.any(Function) })
    );
    const dispatchDeps = wirePendingPlayMediaDispatcherMock.mock.calls.at(-1)![1] as {
      onUnresolved: (command: { title: string }, failure: { verdict: string; cause: string | null }) => void;
    };

    // S-tizen-037 (tizen-056): the seam now carries the refusal's CLASS beside
    // the command — the USER copy stays the one calm 058 notice, while the
    // on-device diagnostics ring records the verdict + raw cause, so a gone
    // title, a lost session and a dead network stop being one story.
    globalThis.localStorage.clear();
    dispatchDeps.onUnresolved({ title: 'Inception' }, { verdict: 'missing', cause: 'Error: not found' });
    expect(toastWarning).toHaveBeenCalledTimes(1);
    expect(toastWarning.mock.calls[0][0]).toBe(
      'Couldn\u2019t start Inception \u2014 it isn\u2019t available right now.'
    );
    expect(toastWarning.mock.calls[0][1]).toEqual(expect.objectContaining({ duration: 6000 }));
    // Never a modal, never the D-pad echo lane: dismiss/WARN carry the toast
    // store's own lifecycle only (the dispatcher drains the slot on TTL).
    expect(toastWarning.mock.calls.length).toBe(1);
    // The distinct-telemetry half: the ring entry names the verdict class and
    // the title, with the raw cause in front.
    const ring = readRuntimeFailures(globalThis.localStorage);
    expect(ring).toHaveLength(1);
    expect(ring[0].message).toBe('Error: not found (hub.resolve.missing: Inception)');
  });

  it('tizen-038: wires onStale to the S510 notice lane — one auto-dismissing warning naming the title', async () => {
    const resolved = {
      serverId: 'srv-abc123',
      hubBaseUrl: 'http://hub-tv:8800',
      tokenProvider: () => 'relay-tok'
    };
    resolveHubRelayConfigMock.mockReturnValue(resolved);

    const mod = await import('@/main');
    await mod.boot();

    // The staleness seam is no longer unwired: the dispatcher receives an
    // onStale callback (finding tizen-038: the TIZ-17 guard consumed a too-old
    // "play X" in silence — the remote user's dead keypress produced zero
    // feedback).
    expect(wirePendingPlayMediaDispatcherMock).toHaveBeenCalledWith(
      fakeSyncPlayStore,
      expect.objectContaining({ onStale: expect.any(Function) })
    );
    const dispatchDeps = wirePendingPlayMediaDispatcherMock.mock.calls.at(-1)![1] as {
      onStale: (command: { title: string }) => void;
    };

    // Driving the real callback: the same S510 lane as the refusal notice —
    // the UI toast store, one non-modal auto-dismissing warning, the
    // tizen-catalog EN bytes rendered with the stale command's title
    // interpolated. Unlike the phlix-tizen-058 TTL drain (silent by design —
    // its notice already fired at refusal time), this IS the stale command's
    // only disclosure: it never reaches onUnresolved.
    dispatchDeps.onStale({ title: 'Inception' });
    expect(toastWarning).toHaveBeenCalledTimes(1);
    expect(toastWarning.mock.calls[0][0]).toBe(
      'That request to play Inception was too old to start \u2014 ask again.'
    );
    expect(toastWarning.mock.calls[0][1]).toEqual(expect.objectContaining({ duration: 6000 }));
    // Never a modal, never the D-pad echo lane, and never a stacked second
    // notice for the same command.
    expect(toastWarning.mock.calls.length).toBe(1);
  });

  it('S298: opens NOTHING when no hub context resolves (honest no-app-open state)', async () => {
    resolveHubRelayConfigMock.mockReturnValue(null);

    const mod = await import('@/main');
    await mod.boot();

    expect(openHubRelayConnectionMock).not.toHaveBeenCalled();
    expect(wirePendingPlayMediaDispatcherMock).not.toHaveBeenCalled();
  });

  // S-tizen-03 (phlix-tizen-003): the boot wiring froze the boot-resolved
  // apiBase into the relay resolver and the pending-media client; a Connect
  // re-point only mirrored storage + socket hint, so the relay kept serving
  // the abandoned base until reboot. boot() now owns the teardown handle and
  // re-wires on any base change (and never flaps on a repeated same choice).
  it('S-tizen-03: a Connect re-point tears down and rewires the hub-relay consumer; clearing tears down without rewire', async () => {
    const resolved = {
      serverId: 'srv-abc123',
      hubBaseUrl: 'http://hub-tv:8800',
      tokenProvider: () => 'relay-tok',
    };
    resolveHubRelayConfigMock.mockReturnValue(resolved);
    // The re-point base below is plaintext http; the credential-relay fallback
    // refuses it (M-TIZEN-12 posture) and logs the honest disclosure.
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const mod = await import('@/main');
    await mod.boot();
    errorSpy.mockClear();

    // Identity watch (phlix-tizen-009): installed at boot. QuickConnectPanel
    // registers its OWN watch during the later overlay mount, so the count is
    // >=1 — boot() runs the identity watch BEFORE any overlay mounts, making
    // calls[0] the one under test.
    expect(watchMock.mock.calls.length).toBeGreaterThanOrEqual(1);

    const cfg = createPhlixApp.mock.calls.at(-1)?.[0] as {
      onConnectionChange: (url: string | null) => void;
    };

    // main.ts carries `void boot()` at module scope, so importing '@/main'
    // auto-boots once and the explicit mod.boot() is a SECOND boot — every
    // boot-test assertion therefore measures the DELTA from the post-boot
    // baseline, never an absolute call count.
    const base = {
      close: closeHubRelayConnectionMock.mock.calls.length,
      resolve: resolveHubRelayConfigMock.mock.calls.length,
      open: openHubRelayConnectionMock.mock.calls.length,
      dispatch: wirePendingPlayMediaDispatcherMock.mock.calls.length
    };

    cfg.onConnectionChange('http://chosen-tv:8096');
    expect(closeHubRelayConnectionMock.mock.calls.length).toBe(base.close + 1);
    expect(resolveHubRelayConfigMock.mock.calls.length).toBe(base.resolve + 1);
    expect(openHubRelayConnectionMock.mock.calls.length).toBe(base.open + 1);
    expect(wirePendingPlayMediaDispatcherMock.mock.calls.length).toBe(base.dispatch + 1);
    // The rewire reads the NEW base through the credential gate.
    expect(resolveHubRelayConfigMock.mock.calls.at(-1)?.[0]).toMatchObject({
      serverUrl: '' // plaintext refused → the relay's own fallback stands off
    });

    // The same choice again: no flap, no second rewire.
    cfg.onConnectionChange('http://chosen-tv:8096');
    expect(resolveHubRelayConfigMock.mock.calls.length).toBe(base.resolve + 1);

    // Clearing the server tears the consumer down and rewires NOTHING.
    cfg.onConnectionChange(null);
    expect(closeHubRelayConnectionMock.mock.calls.length).toBe(base.close + 2);
    expect(resolveHubRelayConfigMock.mock.calls.length).toBe(base.resolve + 1);

    errorSpy.mockRestore();
  });

  // S-tizen-002 (tizen-002 High) — the requests-store server-base generation
  // (S-tizen-45 / phlix-tizen-056) shipped a MECHANISM with no HOST: `main.ts`
  // never called `setServerBaseGeneration`, so on the live path a join after a
  // Connect re-point still coalesced onto the pre-switch server's in-flight
  // fetch. boot() now seeds the persisted base and every onConnectionChange
  // re-points the key space with a `<base>#<epoch>` stamp (epoch bumped only on
  // an actual base change). These are REAL-store assertions — the singleton
  // main.ts talks to is spied on, and the coalescing hole is driven end-to-end.
  it('S-tizen-002: boot seeds + Connect rebinds announce the requests-store server-base generation, and a stale-base in-flight fetch cannot fulfill the post-rebind join', async () => {
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://tv-a:8096');
    globalThis.localStorage.setItem('phlix.deviceId', 'tizen-fixed');

    const mod = await import('@/main');
    const { useRequestsStore } = await import('@/api/useRequestsStore');
    const store = useRequestsStore();
    const announce = vi.spyOn(store, 'setServerBaseGeneration');
    await mod.boot();

    // Boot seeds the persisted base under this boot's first epoch.
    expect(announce).toHaveBeenCalledWith('http://tv-a:8096#1');
    announce.mockClear();

    const cfg = createPhlixApp.mock.calls.at(-1)?.[0] as {
      onConnectionChange: (url: string | null) => void;
    };

    // A re-point announces the NEW base with a bumped epoch.
    cfg.onConnectionChange('http://tv-b:8096');
    expect(announce).toHaveBeenCalledWith('http://tv-b:8096#2');
    announce.mockClear();

    // The SAME base again is identity — no re-announce, so the current key
    // space stays joinable (a repeated callback must never partition).
    cfg.onConnectionChange('http://tv-b:8096');
    expect(announce).not.toHaveBeenCalled();

    // END-TO-END hole pin: a fetch started under tv-b is still in flight when
    // the base moves to tv-c. A join after the switch opens its OWN entry and
    // is never served tv-b's (stale-origin) reply.
    let releaseB: (value: string) => void = () => {};
    const fetchB = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          releaseB = resolve;
        }),
    );
    const inflightB = store.request({ id: 'album-1' }, fetchB);

    cfg.onConnectionChange('http://tv-c:8096');
    expect(announce).toHaveBeenLastCalledWith('http://tv-c:8096#3');

    const fetchC = vi.fn(async () => 'SERVER-C');
    const joined = store.request({ id: 'album-1' }, fetchC);
    expect(fetchC).toHaveBeenCalledTimes(1); // did NOT coalesce onto tv-b's call

    releaseB('SERVER-B');
    const [first, second] = await Promise.all([inflightB, joined]);
    expect(first).toBe('SERVER-B'); // the pre-switch caller keeps its own reply
    expect(second).toBe('SERVER-C'); // the post-switch joiner is served by the new server

    // An A→B→A return RE-partitions (a retired epoch's in-flight fetch must not
    // be resumable just because the address string matches).
    announce.mockClear();
    cfg.onConnectionChange('http://tv-c:8096');
    expect(announce).not.toHaveBeenCalled();
    cfg.onConnectionChange('http://tv-b:8096');
    expect(announce).toHaveBeenCalledWith('http://tv-b:8096#4');

    // Clearing the connection returns the key space to the unbound default.
    announce.mockClear();
    cfg.onConnectionChange(null);
    expect(announce).toHaveBeenCalledWith(null);

    announce.mockRestore();
  });

  // S-tizen-03 (phlix-tizen-009): logout happens inside the sealed bundle, but
  // its RESULT is observable through the auth store. Leaving an identity must
  // retire the relay wiring (its provider caches a minted relay bearer for the
  // person who left), reconcile the orphaned hub credential row IN-SESSION, and
  // reset the account-caching stores; arriving re-wires for the fresh person.
  it('S-tizen-03: identity transitions reset the account stores, tear the relay down on logout, and reconcile the hub credential row', async () => {
    globalThis.localStorage.setItem('phlix.hubAccessToken', 'stale-hub-jwt');
    globalThis.localStorage.setItem('access_token', 'ui-session-jwt');
    const resolved = {
      serverId: 'srv-abc123',
      hubBaseUrl: 'http://hub-tv:8800',
      tokenProvider: () => 'relay-tok',
    };
    resolveHubRelayConfigMock.mockReturnValue(resolved);

    const mod = await import('@/main');
    await mod.boot();

    expect(watchMock.mock.calls.length).toBeGreaterThanOrEqual(1);
    const identityCb = watchMock.mock.calls[0]?.[1] as (
      next: string | null,
      prev: string | null,
    ) => void;
    // Baseline over BOTH boots (auto `void boot()` + explicit — see sibling
    // test). The boot wirings themselves never reset the stores.
    expect(trackPrefReset).not.toHaveBeenCalled();
    expect(musicReset).not.toHaveBeenCalled();
    const base = {
      close: closeHubRelayConnectionMock.mock.calls.length,
      resolve: resolveHubRelayConfigMock.mock.calls.length,
      open: openHubRelayConnectionMock.mock.calls.length
    };

    // A pairing lands mid-session: the account stores are zeroed for the fresh
    // person and the consumer is rewired (close of the boot wiring + fresh
    // resolve — future-correct for the hub-mode bearer writer).
    fakeAuth.isLoggedIn = true;
    fakeAuth.user = { id: 'usr-1' };
    identityCb('usr-1', null);
    expect(trackPrefReset).toHaveBeenCalledTimes(1);
    expect(musicReset).toHaveBeenCalledTimes(1);
    expect(closeHubRelayConnectionMock.mock.calls.length).toBe(base.close + 1);
    expect(resolveHubRelayConfigMock.mock.calls.length).toBe(base.resolve + 1);
    expect(openHubRelayConnectionMock.mock.calls.length).toBe(base.open + 1);

    // The sealed bundle logs out (its store clears its own access_token row).
    globalThis.localStorage.removeItem('access_token');
    fakeAuth.isLoggedIn = false;
    fakeAuth.user = null;
    identityCb(null, 'usr-1');
    expect(trackPrefReset).toHaveBeenCalledTimes(2);
    expect(musicReset).toHaveBeenCalledTimes(2);
    expect(closeHubRelayConnectionMock.mock.calls.length).toBe(base.close + 2);
    expect(resolveHubRelayConfigMock.mock.calls.length).toBe(base.resolve + 1); // no rewire on departure
    // M-TIZEN-37's row no longer outlives the session it was minted beside —
    // WITHOUT a reboot, which used to be the only reconciliation leg.
    expect(globalThis.localStorage.getItem('phlix.hubAccessToken')).toBeNull();
  });
});

describe('buildMenu', () => {
  it('supplies Browse (libraryLinks) + For You + Settings + admin-gated Admin', async () => {
    // S517 T-10: the admin ENTRY is flag-gated — this pin runs it ON so the
    // admin-present coverage stands EXACTLY as before (strengthened, never
    // weakened); a separate case below pins the default-off table.
    vi.stubEnv('VITE_PHLIX_TV_ADMIN', '1');
    const { buildMenu } = await import('@/main');
    const menu = buildMenu();
    expect(menu.map((m) => m.id)).toEqual(['browse', 'for-you', 'settings', 'tv-settings', 'parental-controls', 'admin']);
    expect(menu.find((m) => m.id === 'browse')?.libraryLinks).toBe(true);
    expect(menu.find((m) => m.id === 'for-you')).toMatchObject({
      to: '/app/recommendations',
      label: 'For You'
    });
    expect(menu.find((m) => m.id === 'admin')).toMatchObject({
      to: '/app/admin/dashboard',
      requiresAdmin: true
    });
    vi.unstubAllEnvs();
  });

  it('S517 T-10 default (flag OFF): the admin ENTRY is omitted entirely', async () => {
    vi.stubEnv('VITE_PHLIX_TV_ADMIN', '');
    const { buildMenu } = await import('@/main');
    const menu = buildMenu();
    expect(menu.map((m) => m.id)).toEqual(['browse', 'for-you', 'settings', 'tv-settings', 'parental-controls']);
    expect(menu.some((m) => m.requiresAdmin)).toBe(false);
    // Non-destructive: everything else is byte-identical.
    expect(menu.find((m) => m.id === 'browse')?.libraryLinks).toBe(true);
    vi.unstubAllEnvs();
  });
});

describe('buildExtraRoutes', () => {
  it('registers the admin section + the library-scan route', async () => {
    // S517 T-10: admin routes are flag-gated; run ON to preserve this pin.
    // S-tizen-19: the builder is async (admin graph loads behind the gate).
    vi.stubEnv('VITE_PHLIX_TV_ADMIN', '1');
    const { buildExtraRoutes } = await import('@/main');
    const names = (await buildExtraRoutes()).map((r) => r.name);
    expect(names).toContain('admin-dashboard');
    expect(names).toContain('library-scan');
    // L-4 follow-up: the scan route is admin-gated (see library-scan-route.test.ts).
    expect((await buildExtraRoutes()).find((r) => r.name === 'library-scan')?.meta).toEqual({
      requiresAdmin: true
    });
    vi.unstubAllEnvs();
  });

  it('S517 T-10 default (flag OFF): buildAdminRoutes() is omitted from the table', async () => {
    vi.stubEnv('VITE_PHLIX_TV_ADMIN', '');
    const { buildExtraRoutes } = await import('@/main');
    const routes = await buildExtraRoutes();
    const names = routes.map((r) => r.name);
    expect(names).not.toContain('admin-dashboard');
    expect(routes.some((r) => String(r.path).startsWith('/app/admin'))).toBe(false);
    // Non-destructive: every non-admin route of the table survives.
    expect(names).toEqual(
      expect.arrayContaining([
        'library-scan',
        'chapters',
        'audio-tracks',
        'subtitle-tracks',
        'recommendations',
        'parental-controls'
      ])
    );
    vi.unstubAllEnvs();
  });

  it('S407: registers BOTH track-picker pages — audio AND the new subtitle consumer', async () => {
    const { buildExtraRoutes } = await import('@/main');
    const routes = await buildExtraRoutes();
    const names = routes.map((r) => r.name);
    expect(names).toContain('audio-tracks');
    expect(names).toContain('subtitle-tracks');
    const subtitle = routes.find((r) => r.name === 'subtitle-tracks');
    expect(subtitle?.path).toBe('/app/subtitle-tracks/:id');
  });
});

describe('boot wires the nav menu + admin routes', () => {
  it('passes menu (incl. admin) + extraRoutes to createPhlixApp', async () => {
    // S517 T-10: run with the admin flag ON — the admin-present wiring pin
    // stands exactly as before.
    vi.stubEnv('VITE_PHLIX_TV_ADMIN', '1');
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://tv:8096');
    const mod = await import('@/main');
    await mod.boot();
    const cfg = createPhlixApp.mock.calls.at(-1)?.[0] as {
      menu: Array<{ id: string }>;
      extraRoutes: Array<{ name?: string }>;
    };
    expect(cfg.menu.some((m) => m.id === 'admin')).toBe(true);
    expect(cfg.extraRoutes.some((r) => r.name === 'admin-dashboard')).toBe(true);
    vi.unstubAllEnvs();
  });

  it('S517 T-10 default (flag OFF): boots the FULL app with no admin surface at all', async () => {
    vi.stubEnv('VITE_PHLIX_TV_ADMIN', '');
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://tv:8096');
    const mod = await import('@/main');
    await mod.boot();
    const cfg = createPhlixApp.mock.calls.at(-1)?.[0] as {
      menu: Array<{ id: string }>;
      extraRoutes: Array<{ name?: string }>;
    };
    expect(cfg.menu.some((m) => m.id === 'admin')).toBe(false);
    expect(cfg.extraRoutes.some((r) => String(r.name).startsWith('admin'))).toBe(false);
    // Non-destructive: the rest of the boot is today's boot.
    expect(mountSpy).toHaveBeenCalledWith('#phlix-app');
    expect(secondMount).toHaveBeenCalledWith('#phlix-action-toast-overlay');
    vi.unstubAllEnvs();
  });
});

// S501 T-09 — the boot white-screen guards. On a privacy-mode Tizen webview the
// very first `globalThis.localStorage` read can throw `SecurityError`, and any
// throw past it used to reject the top-level `void boot()` unhandled → a blank
// screen. These pins prove the storage probe degrades gracefully and that boot()
// SURFACES failures so the `.catch(renderBootFailure)` guard can act on them.
describe('boot fallbacks (S501 T-09)', () => {
  it('probeStorage() degrades to an in-memory shim when the localStorage getter throws', async () => {
    const mod = await import('@/main');
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError: storage disabled');
      },
    });
    try {
      const storage = mod.probeStorage();
      // Never throws; behaves like Storage for the lifetime of the session.
      storage.setItem('phlix.serverUrl', 'http://in-mem:8096');
      expect(storage.getItem('phlix.serverUrl')).toBe('http://in-mem:8096');
      storage.removeItem('phlix.serverUrl');
      expect(storage.getItem('phlix.serverUrl')).toBeNull();
    } finally {
      if (original) Object.defineProperty(globalThis, 'localStorage', original);
    }
  });

  it('boot() runs to completion on a throwing localStorage (falls back, mounts the app)', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError: storage disabled');
      },
    });
    try {
      const mod = await import('@/main');
      // No rejection despite storage being unavailable.
      await expect(mod.boot()).resolves.toBeUndefined();
      expect(createPhlixApp).toHaveBeenCalled();
      expect(mountSpy).toHaveBeenCalledWith('#phlix-app');
    } finally {
      if (original) Object.defineProperty(globalThis, 'localStorage', original);
    }
  });

  it('boot() surfaces (rejects) when app creation throws — the guard the .catch needs', async () => {
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://tv:8096');
    const mod = await import('@/main');
    createPhlixApp.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    await expect(mod.boot()).rejects.toThrow('boom');
  });

  it('renderBootFailure() writes a readable message into the mount point (no blank screen)', async () => {
    const mod = await import('@/main');
    document.body.innerHTML = '<div id="phlix-app"></div>';
    mod.renderBootFailure(new Error('kaboom'));
    expect(document.getElementById('phlix-app')?.textContent).toContain('kaboom');
  });
});

// S515 AD-3 + S-tizen-49 (phlix-tizen-060) — the boot probe, MOUNT-WHILE-PROBING.
// A SET-but-UNREACHABLE base must still reach the ui's D-pad-operable Connect
// screen NON-fatally (real apiBase + persisted URL kept for retry; "Connect
// anyway" stays one keystream away) — but now via a POST-VERDICT `replace` at
// boot's tail: the mount never waits for the probe, and the retired pre-mount
// `beforeEach` guard must never install again. The EMPTY base behaves byte-
// identically to before (connect-gate owns it — no probe fires).
describe('S515/S-tizen-49 boot probe — optimistic mount + deferred steer', () => {
  beforeEach(() => {
    // Same isolation the boot suite uses: fresh module graph + empty storage,
    // so probe-steer counts are per-test.
    vi.resetModules();
    createPhlixApp.mockClear().mockReturnValue(fakeApp);
    mountSpy.mockClear();
    secondMount.mockClear();
    secondUse.mockClear().mockReturnValue(secondApp);
    resolveHubRelayConfigMock.mockClear().mockReturnValue(null);
    openHubRelayConnectionMock.mockClear();
    probeServerMock.mockReset().mockImplementation(async () => true);
    routerBeforeEach.mockClear().mockReturnValue(routerUnregister);
    routerAfterEach.mockClear().mockReturnValue(routerUnregister);
    fakeCurrentRoute.value = { name: 'browse', fullPath: '/app' };
    routerUnregister.mockClear();
    routerReplace.mockReset().mockImplementation(async (..._args: unknown[]) => {});
    globalThis.localStorage.clear();
  });

  // A probe gated on a deferred the test controls: while it stays pending, the
  // boot path must already have painted (the whole point of S-tizen-49).
  function gatedProbe(verdict: boolean) {
    let release!: () => void;
    const gate = new Promise<void>((res) => {
      release = res;
    });
    probeServerMock.mockImplementation(async () => {
      await gate;
      return verdict;
    });
    return { release };
  }

  it('probes a set base at boot with the resolved base + a fetch impl', async () => {
    // Import first: main.ts fires an implicit `void boot()` at module load
    // (against the empty storage cleared above → probe-less 'empty' path). The
    // explicit boot() below is the one under test.
    const mod = await import('@/main');
    probeServerMock.mockClear();
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://probe-me:8096');
    await mod.boot();
    expect(probeServerMock).toHaveBeenCalledTimes(1);
    expect(probeServerMock.mock.calls[0][0]).toBe('http://probe-me:8096');
    expect(typeof probeServerMock.mock.calls[0][1]).toBe('function');
  });

  it('mount-while-probing: the shell paints while the probe verdict is still pending', async () => {
    const mod = await import('@/main');
    // Let the import-time implicit boot (empty storage → probe-less) fully
    // settle BEFORE the gate exists, so the assertions below can only be
    // satisfied by the EXPLICIT boot under test.
    await new Promise((res) => setTimeout(res, 0));
    const mountBaseline = mountSpy.mock.calls.length;
    const { release } = gatedProbe(false);
    probeServerMock.mockClear();
    routerReplace.mockClear();
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://dead:8096');
    const bootPromise = mod.boot();

    // No verdict yet — but the mount (and the createPhlixApp config it implies,
    // which AWAITS the parallel locale fetch) has already happened.
    await vi.waitFor(() => {
      expect(mountSpy.mock.calls.length).toBeGreaterThan(mountBaseline);
    });
    expect(routerReplace).not.toHaveBeenCalled();
    expect(createPhlixApp).toHaveBeenCalled();

    release();
    await bootPromise;
    // ...and once the false verdict lands, the deferred steer fires.
    expect(routerReplace).toHaveBeenCalledTimes(1);
    expect(routerReplace).toHaveBeenCalledWith({ name: 'connect' });
  });

  it('reachable base → boots as before, NO steer; the steer observer never intercepts', async () => {
    const mod = await import('@/main');
    routerBeforeEach.mockClear();
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://alive:8096');
    await mod.boot();
    // S-tizen-022: boot now registers an observe-only beforeEach/afterEach
    // PAIR for the deferred steer. The S-tizen-49 law it must not become is
    // an INTERCEPTOR: the retired mechanism blocked the first navigation.
    // The guard is registered, but invoking it returns undefined — never a
    // cancel, never a redirect.
    expect(routerBeforeEach).toHaveBeenCalled();
    const guard = routerBeforeEach.mock.calls.at(-1)?.[0] as () => unknown;
    expect(guard()).toBeUndefined();
    expect(routerReplace).not.toHaveBeenCalled();
    expect(mountSpy).toHaveBeenCalledWith('#phlix-app');
  });

  it('set-but-unreachable → real apiBase kept + deferred router.replace, guard mechanism retired', async () => {
    const mod = await import('@/main');
    await new Promise((res) => setTimeout(res, 0));
    // The import-time implicit boot (empty base) is fully settled; arm the
    // failing verdict for the EXPLICIT boot under test only.
    probeServerMock.mockClear();
    routerBeforeEach.mockClear();
    routerReplace.mockClear();
    probeServerMock.mockImplementationOnce(async () => false);
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://dead:8096');
    await mod.boot();

    // Non-destructive: config keeps the set base, storage keeps it for the retry.
    const cfg = createPhlixApp.mock.calls.at(-1)?.[0] as { apiBase: string };
    expect(cfg.apiBase).toBe('http://dead:8096');
    expect(globalThis.localStorage.getItem('phlix.serverUrl')).toBe('http://dead:8096');

    // S-tizen-49: the ONE-SHOT pre-mount INTERCEPTOR is gone forever — the
    // first navigation is never blocked; the post-verdict replace owns the
    // steer. S-tizen-022's observe-only pair rides the same router and must
    // keep that law: registered, but its guard returns undefined.
    expect(routerBeforeEach).toHaveBeenCalled();
    const guard = routerBeforeEach.mock.calls.at(-1)?.[0] as () => unknown;
    expect(guard()).toBeUndefined();
    expect(routerUnregister).not.toHaveBeenCalled();
    expect(routerReplace).toHaveBeenCalledTimes(1);
    expect(routerReplace).toHaveBeenCalledWith({ name: 'connect' });
    expect(mountSpy).toHaveBeenCalledWith('#phlix-app');
  });

  it('user settles a connection during the probe window → steer is CANCELLED (advisory, never a jail)', async () => {
    const mod = await import('@/main');
    await new Promise((res) => setTimeout(res, 0));
    const mountBaseline = mountSpy.mock.calls.length;
    const { release } = gatedProbe(false);
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://dead:8096');
    const bootPromise = mod.boot();
    await vi.waitFor(() => {
      expect(mountSpy.mock.calls.length).toBeGreaterThan(mountBaseline);
    });

    // The user commits an address on the live screen BEFORE the verdict lands
    // — their choice wins; the steer must not yank it away.
    const cfg = createPhlixApp.mock.calls.at(-1)?.[0] as {
      onConnectionChange: (url: string | null) => void;
    };
    cfg.onConnectionChange('http://user-picked:8096');

    release();
    await bootPromise;
    expect(routerReplace).not.toHaveBeenCalled();
  });

  it('empty base skips the probe entirely (connect-gate path byte-identical)', async () => {
    vi.stubEnv('VITE_PHLIX_SERVER_URL', '');
    const mod = await import('@/main');
    await mod.boot();
    expect(probeServerMock).not.toHaveBeenCalled();
    // S-tizen-022: the observe-only steer pair registers on EVERY boot (it
    // rides the same typed router read); the empty-base law it must not
    // break is that NOTHING moves — the retired interceptor never blocked,
    // and neither does the observer.
    const guard = routerBeforeEach.mock.calls.at(-1)?.[0] as () => unknown;
    expect(guard()).toBeUndefined();
    expect(routerReplace).not.toHaveBeenCalled();
    expect(createPhlixApp).toHaveBeenLastCalledWith(
      expect.objectContaining({ apiBase: '', requireConnection: true })
    );
  });

  it('T-09 NOT regressed: a throwing probe impl degrades to the offline route, boot resolves', async () => {
    const mod = await import('@/main');
    routerBeforeEach.mockClear();
    routerReplace.mockClear();
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://weird:8096');
    probeServerMock.mockImplementationOnce(async () => {
      throw new Error('probe must never sink boot');
    });
    await expect(mod.boot()).resolves.toBeUndefined();
    // The observer registers (S-tizen-022) but the throwing probe still
    // degrades to the steer — boot resolves and the advisory replace fires.
    expect(routerReplace).toHaveBeenCalledTimes(1);
    expect(mountSpy).toHaveBeenCalledWith('#phlix-app');
  });

  it('a failing steer navigation is swallowed — the advisory never sinks a booted app', async () => {
    const mod = await import('@/main');
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://dead:8096');
    probeServerMock.mockImplementationOnce(async () => false);
    routerReplace.mockRejectedValueOnce(new Error('navigation rejected'));
    await expect(mod.boot()).resolves.toBeUndefined();
    expect(routerReplace).toHaveBeenCalledTimes(1);
  });

  // S-tizen-022 (finding tizen-030) — the steer stands down while the viewer
  // is not at rest where boot left them. Both signals are driven through the
  // REAL guards boot registered on the fake router, so these pin the shipped
  // mechanism, not a parallel copy of the decision.
  it('navigation in flight when the verdict lands → steer suppressed (no yank)', async () => {
    const mod = await import('@/main');
    await new Promise((res) => setTimeout(res, 0));
    const beforeBaseline = routerBeforeEach.mock.calls.length;
    const { release } = gatedProbe(false);
    routerReplace.mockClear();
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://dead:8096');
    const bootPromise = mod.boot();
    await vi.waitFor(() => {
      expect(routerBeforeEach.mock.calls.length).toBeGreaterThan(beforeBaseline);
    });

    // A D-pad press started a navigation while the probe was in flight — the
    // beforeEach guard fires, the afterEach has not landed yet.
    const guard = routerBeforeEach.mock.calls.at(-1)?.[0] as () => unknown;
    expect(guard()).toBeUndefined(); // observe-only: the guard never intercepts

    release();
    await bootPromise;
    // The user was mid-move when the verdict landed: the advisory yields.
    expect(routerReplace).not.toHaveBeenCalled();
  });

  it('route settled PAST boot landing when the verdict lands → steer suppressed', async () => {
    const mod = await import('@/main');
    await new Promise((res) => setTimeout(res, 0));
    const afterBaseline = routerAfterEach.mock.calls.length;
    const { release } = gatedProbe(false);
    routerReplace.mockClear();
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://dead:8096');
    const bootPromise = mod.boot();
    await vi.waitFor(() => {
      expect(routerAfterEach.mock.calls.length).toBeGreaterThan(afterBaseline);
    });

    const before = routerBeforeEach.mock.calls.at(-1)?.[0] as () => unknown;
    const after = routerAfterEach.mock.calls.at(-1)?.[0] as (
      to: { fullPath: string },
      from: unknown,
      failure: unknown
    ) => unknown;

    // Boot's own initial navigation settles at /app — that is the landing
    // path the tail compares against…
    before();
    after({ fullPath: '/app' }, undefined, null);
    // …then the user presses into a detail page and it CONFIRMS before the
    // verdict lands (afterEach clears in-flight and currentRoute moved on).
    before();
    after({ fullPath: '/app/detail/5' }, undefined, null);
    fakeCurrentRoute.value = { name: 'detail', fullPath: '/app/detail/5' };

    release();
    await bootPromise;
    // Route already past boot: the steer must not yank them back.
    expect(routerReplace).not.toHaveBeenCalled();
  });

  it('a refused first navigation does not latch the landing baseline', async () => {
    const mod = await import('@/main');
    await new Promise((res) => setTimeout(res, 0));
    const afterBaseline = routerAfterEach.mock.calls.length;
    const { release } = gatedProbe(false);
    routerReplace.mockClear();
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://dead:8096');
    const bootPromise = mod.boot();
    await vi.waitFor(() => {
      expect(routerAfterEach.mock.calls.length).toBeGreaterThan(afterBaseline);
    });

    const before = routerBeforeEach.mock.calls.at(-1)?.[0] as () => unknown;
    const after = routerAfterEach.mock.calls.at(-1)?.[0] as (
      to: { fullPath: string },
      from: unknown,
      failure: unknown
    ) => unknown;

    // A navigation that FAILED (guard-aborted) settles in-flight but must
    // not become the baseline — and the route never moved, so the unattended
    // steer still lands on Connect.
    before();
    after({ fullPath: '/app/never' }, undefined, { type: 'aborted' });

    release();
    await bootPromise;
    expect(routerReplace).toHaveBeenCalledTimes(1);
    expect(routerReplace).toHaveBeenCalledWith({ name: 'connect' });
  });

  it('unattended boot: navigation settles AT the landing path → steer still fires', async () => {
    const mod = await import('@/main');
    await new Promise((res) => setTimeout(res, 0));
    const afterBaseline = routerAfterEach.mock.calls.length;
    const { release } = gatedProbe(false);
    routerReplace.mockClear();
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://dead:8096');
    const bootPromise = mod.boot();
    await vi.waitFor(() => {
      expect(routerAfterEach.mock.calls.length).toBeGreaterThan(afterBaseline);
    });

    const before = routerBeforeEach.mock.calls.at(-1)?.[0] as () => unknown;
    const after = routerAfterEach.mock.calls.at(-1)?.[0] as (
      to: { fullPath: string },
      from: unknown,
      failure: unknown
    ) => unknown;

    // The observer pair is LIVE on every boot: even with the guards driven
    // through a full settle at boot's own landing path (the user is exactly
    // where boot left them), the dead-base steer still lands on Connect.
    before();
    after({ fullPath: '/app' }, undefined, null);

    release();
    await bootPromise;
    expect(routerReplace).toHaveBeenCalledTimes(1);
    expect(routerReplace).toHaveBeenCalledWith({ name: 'connect' });
  });
});

// S516 AD-13 — the transient action-toast mounts as the SIXTH root app, and the
// terminal boot-failure surface (S515/T-09) stays a DIFFERENT single slot:
// renderBootFailure writes only #phlix-app/body and can never stack a toast
// under the error (the overlay only ever exists on a fully-successful boot).
describe('S516 action-toast overlay (AD-13)', () => {
  it('boots the action-toast overlay as a sixth root app', async () => {
    const mod = await import('@/main');
    await mod.boot();
    expect(secondMount).toHaveBeenCalledWith('#phlix-action-toast-overlay');
  });

  it('renderBootFailure never touches the toast host (no double-stacked boot errors)', async () => {
    document.body.innerHTML =
      '<div id="phlix-app"></div><div id="phlix-action-toast-overlay"></div>';
    const mod = await import('@/main');
    mod.renderBootFailure(new Error('dead boot'));
    expect(document.getElementById('phlix-app')?.textContent).toContain('dead boot');
    expect(document.getElementById('phlix-action-toast-overlay')?.textContent).toBe('');
  });
});

// S520 AD-25 — the quick-connect pairing surface mounts as the SEVENTH always-on
// root app (shares the main app's pinia → one auth store), so it observes the
// same server/session state and retires itself on landing a pairing. The panel
// self-gates (empty base / already-logged-in render nothing), so boot mounting
// it unconditionally is correct — the mount is the wiring, visibility is its own.
describe('S520 quick-connect overlay (AD-25)', () => {
  beforeEach(() => {
    vi.resetModules();
    createPhlixApp.mockClear().mockReturnValue(fakeApp);
    mountSpy.mockClear();
    secondMount.mockClear();
    secondUse.mockClear().mockReturnValue(secondApp);
    resolveHubRelayConfigMock.mockClear().mockReturnValue(null);
    openHubRelayConnectionMock.mockClear();
    probeServerMock.mockReset().mockImplementation(async () => true);
    globalThis.localStorage.clear();
  });

  it('boots the quick-connect panel as a seventh root app sharing pinia', async () => {
    const mod = await import('@/main');
    await mod.boot();
    expect(secondMount).toHaveBeenCalledWith('#phlix-quick-connect');
    // shares the SAME pinia instance as every other overlay app.
    expect(secondUse).toHaveBeenCalledWith(fakePinia);
  });
});

// S521 AD-27 — consent-gated telemetry. Boot mounts the one-time consent card as
// the EIGHTH root app (shares pinia), and arms the heartbeat sender ONLY when a
// prior launch already granted consent AND a server base exists. Default is OFF:
// unset consent never starts a sender, so "no consent → zero network" holds at
// the boot seam exactly as it does inside ./telemetry.
describe('S521 telemetry consent gate (AD-27)', () => {
  beforeEach(() => {
    vi.resetModules();
    createPhlixApp.mockClear().mockReturnValue(fakeApp);
    mountSpy.mockClear();
    secondMount.mockClear();
    secondUse.mockClear().mockReturnValue(secondApp);
    resolveHubRelayConfigMock.mockClear().mockReturnValue(null);
    openHubRelayConnectionMock.mockClear();
    probeServerMock.mockReset().mockImplementation(async () => true);
    getConsentMock.mockReset().mockReturnValue(false);
    startTelemetryMock.mockClear();
    rebindTelemetryMock.mockClear();
    stopTelemetryMock.mockClear();
    globalThis.localStorage.clear();
  });

  it('mounts the telemetry consent card as an eighth root app sharing pinia', async () => {
    const mod = await import('@/main');
    await mod.boot();
    expect(secondMount).toHaveBeenCalledWith('#phlix-telemetry-consent');
  });

  it('default-OFF: does NOT start the heartbeat when consent is unset', async () => {
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://tv:8096');
    getConsentMock.mockReturnValue(false);
    const mod = await import('@/main');
    await mod.boot();
    expect(startTelemetryMock).not.toHaveBeenCalled();
  });

  it('starts the heartbeat only when already opted-in AND a server base exists', async () => {
    // Import FIRST, against the storage cleared above, so the module-scope
    // `void boot()` runs on an EMPTY base (apiBase '' short-circuits before
    // getConsent) and never arms a sender. THEN set consent + a base and boot
    // once — the single start under test.
    const mod = await import('@/main');
    startTelemetryMock.mockClear();
    getConsentMock.mockReturnValue(true);
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://tv:8096');
    await mod.boot();
    expect(startTelemetryMock).toHaveBeenCalledTimes(1);
    const arg = startTelemetryMock.mock.calls[0][0] as { baseUrl: string };
    expect(arg.baseUrl).toBe('http://tv:8096');
  });

  it('opted-in but no server base → does not start (nothing to report to)', async () => {
    getConsentMock.mockReturnValue(true);
    const mod = await import('@/main');
    await mod.boot();
    expect(startTelemetryMock).not.toHaveBeenCalled();
  });

  it('S-tizen-10: Connect rebinds the heartbeat onto the chosen base; clearing stops it; a refused scheme touches neither lane', async () => {
    vi.stubEnv('VITE_PHLIX_SERVER_URL', '');
    const mod = await import('@/main');
    await mod.boot();
    const cfg = createPhlixApp.mock.calls.at(-1)?.[0] as {
      onConnectionChange: (url: string | null) => void;
    };
    cfg.onConnectionChange('http://chosen-tv:8096');
    expect(rebindTelemetryMock).toHaveBeenCalledTimes(1);
    const bound = rebindTelemetryMock.mock.calls[0][0] as { baseUrl: string };
    expect(bound.baseUrl).toBe('http://chosen-tv:8096');
    expect(stopTelemetryMock).not.toHaveBeenCalled();
    // A disconnect stops the sender (no base, no dialing) without a rebind.
    cfg.onConnectionChange(null);
    expect(stopTelemetryMock).toHaveBeenCalledTimes(1);
    expect(rebindTelemetryMock).toHaveBeenCalledTimes(1);
    // M-TIZEN-07 boundary held for telemetry too: a poisoned scheme returns
    // before persistence, so it must not reach either telemetry lane.
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    cfg.onConnectionChange('javascript:alert(document.cookie)');
    warnSpy.mockRestore();
    expect(rebindTelemetryMock).toHaveBeenCalledTimes(1);
    expect(stopTelemetryMock).toHaveBeenCalledTimes(1);
  });
});

// S523 AD-21 — the idle screensaver overlay mounts as the NINTH root app
// (shares pinia so its tick reads the same usePlayerStore().playing signal as
// the shell). Pin the mount seam only; the policy itself is pure in
// ./screensaver and lives-tested in ScreenSaverOverlay.test.ts.
describe('S523 idle screensaver overlay (AD-21)', () => {
  beforeEach(() => {
    vi.resetModules();
    createPhlixApp.mockClear().mockReturnValue(fakeApp);
    mountSpy.mockClear();
    secondMount.mockClear();
    secondUse.mockClear().mockReturnValue(secondApp);
    resolveHubRelayConfigMock.mockClear().mockReturnValue(null);
    openHubRelayConnectionMock.mockClear();
    probeServerMock.mockReset().mockImplementation(async () => true);
    globalThis.localStorage.clear();
  });

  it('boots the screensaver overlay as a sixth root app sharing pinia', async () => {
    const mod = await import('@/main');
    await mod.boot();
    expect(secondMount).toHaveBeenCalledWith('#phlix-screensaver');
    expect(secondUse).toHaveBeenCalledWith(fakePinia);
  });
});

// Error-visibility brief (truth-pass r1: the original 'review tizen__devops M3'
// tag was fabricated provenance — see src/runtimeDiagnostics.ts header).
// The ring itself is
// unit-proven in tests/unit/runtimeDiagnostics.test.ts; THIS file owns the
// red→green registration chain: boot() wires the capture, an error event
// becomes a persisted buffer entry, the Vue bridge becomes one, and the
// boot-failure screen surfaces the tail. jsdom supplies the real `window`
// and the setup.ts localStorage mock, so the chain runs end-to-end.
describe('runtime failure visibility (error-visibility brief)', () => {
  beforeEach(() => {
    vi.resetModules();
    createPhlixApp.mockClear().mockReturnValue(fakeApp);
    mountSpy.mockClear();
    secondMount.mockClear();
    secondUse.mockClear().mockReturnValue(secondApp);
    resolveHubRelayConfigMock.mockClear().mockReturnValue(null);
    openHubRelayConnectionMock.mockClear();
    probeServerMock.mockReset().mockImplementation(async () => true);
    routerBeforeEach.mockClear().mockReturnValue(routerUnregister);
    routerAfterEach.mockClear().mockReturnValue(routerUnregister);
    fakeCurrentRoute.value = { name: 'browse', fullPath: '/app' };
    routerReplace.mockReset();
    globalThis.localStorage.clear();
  });

  function readRing(): Array<Record<string, unknown>> {
    return JSON.parse(globalThis.localStorage.getItem('phlix.runtimeFailures') ?? '[]') as Array<Record<string, unknown>>;
  }

  it('a healthy boot installs the capture WITHOUT writing the ring', async () => {
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://my-tv:8096');
    globalThis.localStorage.setItem('phlix.deviceId', 'tizen-fixed');
    const mod = await import('@/main');
    await mod.boot();
    // Listeners are inert without failures — no diagnostics write on the happy path.
    expect(globalThis.localStorage.getItem('phlix.runtimeFailures')).toBeNull();
  });

  it('chain: window error event → ring entry → boot-failure screen quotes it', async () => {
    // The house renderBootFailure pattern (see the S515/S516 tests above):
    // REPLACE the body — a leftover #phlix-app from an earlier test would
    // otherwise win getElementById over an appended second element.
    document.body.innerHTML = '<div id="phlix-app"></div>';
    const host = document.getElementById('phlix-app')!;
    try {
      globalThis.localStorage.setItem('phlix.serverUrl', 'http://my-tv:8096');
      globalThis.localStorage.setItem('phlix.deviceId', 'tizen-fixed');
      const mod = await import('@/main');
      await mod.boot();

      const errorEvent = new Event('error');
      Object.defineProperty(errorEvent, 'message', { value: 'TypeError: shelf is undefined' });
      Object.defineProperty(errorEvent, 'filename', { value: 'app://-/assets/index.js' });
      Object.defineProperty(errorEvent, 'lineno', { value: 42 });
      window.dispatchEvent(errorEvent);

      // Every boot() in this file has installed a capture (module-scope boot +
      // the explicit one); they all record the SAME event and the 1 s
      // burst-suppression window collapses that to exactly one entry.
      const ring = readRing();
      expect(ring).toHaveLength(1);
      expect(ring[0]).toMatchObject({ kind: 'error', message: 'TypeError: shelf is undefined @ app://-/assets/index.js:42' });

      // The Vue bridge: production Vue console-errors component failures into
      // the void without app.config.errorHandler — boot must set it (the
      // vendored ui ships none; proven by grep at v0.99.13).
      const appCfg = fakeApp.config as { errorHandler?: (err: unknown, vm: unknown, info: string) => void };
      expect(typeof appCfg.errorHandler).toBe('function');
      appCfg.errorHandler!(new TypeError('watcher boom'), null, 'app watcher');
      const ringWithVue = readRing();
      expect(ringWithVue).toHaveLength(2);
      expect(ringWithVue[1]).toMatchObject({ kind: 'vue', message: 'TypeError: watcher boom (app watcher)' });

      // Surface: the terminal boot failure renders the plain line PLUS the
      // quoted prior failures (its own fatal entry excluded — it is quoted
      // on its own line already).
      mod.renderBootFailure(new Error('mount exploded'));
      expect(host.textContent).toContain('Phlix failed to start: mount exploded');
      expect(host.textContent).toContain('Recent failures:');
      expect(host.textContent).toMatch(/\[error\] \d\d:\d\d:\d\d TypeError: shelf is undefined @ app:\/\/-\/assets\/index\.js:42/);
      expect(host.textContent).toMatch(/\[vue\] \d\d:\d\d:\d\d TypeError: watcher boom \(app watcher\)/);
      expect(host.style.whiteSpace).toBe('pre-line');
      // The ring persists the fatal too — a TV that hard-dies leaves the
      // cause readable after relaunch.
      expect(readRing().at(-1)).toMatchObject({ kind: 'boot-fatal', message: 'mount exploded' });
    } finally {
      document.body.innerHTML = '';
    }
  });

  it('chain: unhandledrejection → ring entry', async () => {
    globalThis.localStorage.setItem('phlix.serverUrl', 'http://my-tv:8096');
    globalThis.localStorage.setItem('phlix.deviceId', 'tizen-fixed');
    const mod = await import('@/main');
    await mod.boot();

    const rejection = new Event('unhandledrejection');
    Object.defineProperty(rejection, 'reason', { value: new Error('pairing poll died') });
    window.dispatchEvent(rejection);

    const ring = readRing();
    expect(ring).toHaveLength(1);
    expect(ring[0]).toMatchObject({ kind: 'rejection', message: 'Error: pairing poll died' });
    expect(mod).toBeDefined();
  });

  it('a fatal with an empty ring renders the plain boot-failure line only (honest quiet)', async () => {
    document.body.innerHTML = '<div id="phlix-app"></div>';
    const host = document.getElementById('phlix-app')!;
    try {
      const mod = await import('@/main');
      await mod.boot(); // healthy → ring untouched
      mod.renderBootFailure(new Error('config exploded'));
      expect(host.textContent).toBe(
        'Phlix failed to start: config exploded\nTry closing Phlix and opening it again.',
      );
    } finally {
      document.body.innerHTML = '';
    }
  });

  it('the boot-failure screen states the recovery step directly under the headline', async () => {
    // A first-day user gets a stated recovery action, not a dead-looking
    // black page (casualgamer ledger: honest diagnostics, no next step).
    document.body.innerHTML = '<div id="phlix-app"></div>';
    const host = document.getElementById('phlix-app')!;
    try {
      const mod = await import('@/main');
      await mod.boot(); // healthy → ring empty
      mod.renderBootFailure(new Error('first-run exploded'));
      const text = host.textContent ?? '';
      expect(text).toContain('Try closing Phlix and opening it again.');
      expect(text).toContain(
        'Phlix failed to start: first-run exploded\nTry closing Phlix and opening it again.',
      );
    } finally {
      document.body.innerHTML = '';
    }
  });

  it('the recovery guidance sits ABOVE the raw failure ring (diagnostics stay the tail)', async () => {
    document.body.innerHTML = '<div id="phlix-app"></div>';
    const host = document.getElementById('phlix-app')!;
    try {
      globalThis.localStorage.setItem('phlix.serverUrl', 'http://my-tv:8096');
      globalThis.localStorage.setItem('phlix.deviceId', 'tizen-fixed');
      const mod = await import('@/main');
      await mod.boot();
      const errorEvent = new Event('error');
      Object.defineProperty(errorEvent, 'message', { value: 'TypeError: shelf is undefined' });
      Object.defineProperty(errorEvent, 'filename', { value: 'app://-/assets/index.js' });
      Object.defineProperty(errorEvent, 'lineno', { value: 42 });
      window.dispatchEvent(errorEvent);
      mod.renderBootFailure(new Error('mount exploded'));
      const text = host.textContent ?? '';
      const guide = text.indexOf('Try closing Phlix and opening it again.');
      const ring = text.indexOf('Recent failures:');
      expect(guide, 'guidance line missing').toBeGreaterThan(-1);
      expect(ring, 'ring tail missing').toBeGreaterThan(-1);
      expect(guide).toBeLessThan(ring);
    } finally {
      document.body.innerHTML = '';
    }
  });
});

  // M-TIZEN-07 (W-min171): boot threads the RAW persisted rows into the
  // resolver — validation belongs at the trust boundary (hubRelay's
  // resolveHubRelayConfig), so boot passes storage values uncooked.
  it('M-TIZEN-07: raw relay override rows ride to the resolver', async () => {
    globalThis.localStorage.setItem('phlix.serverUrl', 'https://tv.example:8096');
    globalThis.localStorage.setItem('phlix.hubUrl', 'https://hub.example.test');
    globalThis.localStorage.setItem('phlix.hubServerId', 'srv-abc123');
    globalThis.localStorage.setItem('access_token', 'ui-session-jwt');
    globalThis.localStorage.setItem('phlix.relayPort', '9443');
    globalThis.localStorage.setItem('phlix.relayPath', '/relay/ws');
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const mod = await import('@/main');
      await mod.boot();
      const input = resolveHubRelayConfigMock.mock.calls.at(-1)?.[0] as Record<string, unknown>;
      expect(input.relayPort).toBe('9443');
      expect(input.relayPath).toBe('/relay/ws');
    } finally {
      errorSpy.mockRestore();
    }
  });

// ── M-TIZEN-37 — boot reconciliation of host-owned credential rows ──────────
describe('reconcileHostCredentialRows (logout orphan JWT)', () => {
  function fakeStorage(initial: Record<string, string> = {}) {
    const map = new Map<string, string>(Object.entries(initial));
    const removed: string[] = [];
    return {
      removed,
      storage: {
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => {
          map.set(key, value);
        },
        removeItem: (key: string) => {
          map.delete(key);
          removed.push(key);
        },
      },
    };
  }

  it('drops phlix.hubAccessToken when the ui session row is gone', async () => {
    const { reconcileHostCredentialRows } = await import('@/main');
    const h = fakeStorage({ 'phlix.hubAccessToken': 'stale-hub-jwt', 'phlix.serverUrl': 'http://s:8096' });
    expect(reconcileHostCredentialRows(h.storage)).toBe(true);
    expect(h.removed).toEqual(['phlix.hubAccessToken']);
  });

  it('keeps it while the ui session lives (reconcile is not a clear-out)', async () => {
    const { reconcileHostCredentialRows } = await import('@/main');
    const h = fakeStorage({ 'phlix.hubAccessToken': 'live-hub-jwt', access_token: 'ui-jwt' });
    expect(reconcileHostCredentialRows(h.storage)).toBe(false);
    expect(h.removed).toEqual([]);
  });

  it('an empty-string session row is GONE, not alive (ui clear() semantics)', async () => {
    const { reconcileHostCredentialRows } = await import('@/main');
    const h = fakeStorage({ 'phlix.hubAccessToken': 'jwt', access_token: '' });
    expect(reconcileHostCredentialRows(h.storage)).toBe(true);
  });

  it('no-op without the credential row; connection preferences are never touched', async () => {
    const { reconcileHostCredentialRows } = await import('@/main');
    const prefs = {
      'phlix.serverUrl': 'http://s:8096',
      'phlix.hubUrl': 'https://hub.example',
      'phlix.hubServerId': 'uuid-1',
    };
    const h = fakeStorage(prefs);
    expect(reconcileHostCredentialRows(h.storage)).toBe(false);
    const h2 = fakeStorage({ ...prefs, 'phlix.hubAccessToken': 'jwt' });
    expect(reconcileHostCredentialRows(h2.storage)).toBe(true);
    expect(h2.removed).toEqual(['phlix.hubAccessToken']); // ONLY the credential
    for (const key of Object.keys(prefs)) {
      expect(h2.storage.getItem(key), key).toBe(prefs[key as keyof typeof prefs]);
    }
  });
});

// ── S-tizen-38 (phlix-tizen-048) — shared-TV belt: idle session age cap ─────
// The wrapper-side defense against an abandoned install keeping its bearer
// forever: a boot that finds `phlix.lastActiveAt` older than the cap clears
// the custody set BEFORE the sealed bundle can hydrate it. Law + honest scope
// (boot-anchored, fail-open rollout) are documented on enforceIdleSessionCap
// in src/main.ts; these tests pin each arm.
describe('enforceIdleSessionCap (shared-TV idle re-auth belt, phlix-tizen-048)', () => {
  function fakeStorage(initial: Record<string, string> = {}) {
    const map = new Map<string, string>(Object.entries(initial));
    const removed: string[] = [];
    return {
      removed,
      storage: {
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => {
          map.set(key, value);
        },
        removeItem: (key: string) => {
          map.delete(key);
          removed.push(key);
        },
      },
    };
  }

  // Seed shape for every expired case: a full signed-in TV, last seen past the cap.
  const LIVE = {
    access_token: 'old-bearer',
    refresh_token: 'old-refresh',
    user: '{"id":"u-1"}',
    'phlix.hubAccessToken': 'old-hub-jwt',
  };

  beforeEach(() => {
    // Same harness the boot describe uses (:176) — the two boot-integration
    // tests below rely on every sealed-app seam being mocked; the unit tests
    // merely tolerate it (cached-module imports fire no implicit boot).
    vi.resetModules();
    createPhlixApp.mockClear().mockReturnValue(fakeApp);
    mountSpy.mockClear();
    secondMount.mockClear();
    secondUse.mockClear().mockReturnValue(secondApp);
    resolveHubRelayConfigMock.mockClear().mockReturnValue(null);
    openHubRelayConnectionMock.mockClear();
    localStorageTokenStoreMock.mockClear();
    closeHubRelayConnectionMock.mockClear();
    watchMock.mockClear().mockReturnValue(() => {});
    fakeAuth.isLoggedIn = false;
    fakeAuth.user = null;
    probeServerMock.mockReset().mockImplementation(async () => true);
    routerBeforeEach.mockClear().mockReturnValue(routerUnregister);
    routerAfterEach.mockClear().mockReturnValue(routerUnregister);
    fakeCurrentRoute.value = { name: 'browse', fullPath: '/app' };
    routerReplace.mockReset();
    vi.unstubAllEnvs();
    globalThis.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('expired stamp clears the FULL custody set — ui trio + host hub JWT — and re-stamps the anchor', async () => {
    const { enforceIdleSessionCap, LAST_ACTIVE_AT_KEY, IDLE_REAUTH_MAX_AGE_MS } = await import('@/main');
    const now = 1_800_000_000_000;
    const h = fakeStorage({
      [LAST_ACTIVE_AT_KEY]: String(now - IDLE_REAUTH_MAX_AGE_MS - 1),
      ...LIVE,
      'phlix.serverUrl': 'http://s:8096',
      'phlix.deviceId': 'tv-1',
    });
    expect(enforceIdleSessionCap(h.storage, now)).toBe(true);
    expect(h.removed).toEqual(['access_token', 'refresh_token', 'user', 'phlix.hubAccessToken']);
    expect(h.storage.getItem(LAST_ACTIVE_AT_KEY)).toBe(String(now));
    // M-TIZEN-37 preference law: connection prefs SURVIVE the belt.
    expect(h.storage.getItem('phlix.serverUrl')).toBe('http://s:8096');
    expect(h.storage.getItem('phlix.deviceId')).toBe('tv-1');
  });

  it('within-cap boot keeps the session and just advances the anchor', async () => {
    const { enforceIdleSessionCap, LAST_ACTIVE_AT_KEY, IDLE_REAUTH_MAX_AGE_MS } = await import('@/main');
    const now = 1_800_000_000_000;
    const h = fakeStorage({ [LAST_ACTIVE_AT_KEY]: String(now - IDLE_REAUTH_MAX_AGE_MS + 1), ...LIVE });
    expect(enforceIdleSessionCap(h.storage, now)).toBe(false);
    expect(h.removed).toEqual([]);
    expect(h.storage.getItem('access_token')).toBe('old-bearer');
    expect(h.storage.getItem(LAST_ACTIVE_AT_KEY)).toBe(String(now));
  });

  it('boundary: age EXACTLY the cap keeps — strict `>` semantics, pinned', async () => {
    const { enforceIdleSessionCap, LAST_ACTIVE_AT_KEY, IDLE_REAUTH_MAX_AGE_MS } = await import('@/main');
    const now = 1_800_000_000_000;
    const h = fakeStorage({ [LAST_ACTIVE_AT_KEY]: String(now - IDLE_REAUTH_MAX_AGE_MS), ...LIVE });
    expect(enforceIdleSessionCap(h.storage, now)).toBe(false);
    expect(h.removed).toEqual([]);
    expect(h.storage.getItem('access_token')).toBe('old-bearer');
  });

  it('no stamp / empty / malformed stamps FAIL OPEN: keep the session, initialize the anchor (rollout law)', async () => {
    const { enforceIdleSessionCap, LAST_ACTIVE_AT_KEY, IDLE_REAUTH_MAX_AGE_MS } = await import('@/main');
    const now = 1_800_000_000_000;
    // Pre-belt install on upgrade day: custody must NOT be revoked blind.
    for (const seed of [{ ...LIVE }, { ...LIVE, [LAST_ACTIVE_AT_KEY]: '' }, { ...LIVE, [LAST_ACTIVE_AT_KEY]: 'garbage' }]) {
      const h = fakeStorage(seed);
      expect(enforceIdleSessionCap(h.storage, now), JSON.stringify(seed)).toBe(false);
      expect(h.removed, JSON.stringify(seed)).toEqual([]);
      expect(h.storage.getItem(LAST_ACTIVE_AT_KEY)).toBe(String(now));
    }
    // Clock skew: a FUTURE stamp is young (now - last <= 0), never expired.
    const h = fakeStorage({ [LAST_ACTIVE_AT_KEY]: String(now + IDLE_REAUTH_MAX_AGE_MS), ...LIVE });
    expect(enforceIdleSessionCap(h.storage, now)).toBe(false);
    expect(h.removed).toEqual([]);
    expect(h.storage.getItem('access_token')).toBe('old-bearer');
  });

  it('the clearing path discloses with a console.warn; keeping paths are silent', async () => {
    const { enforceIdleSessionCap, LAST_ACTIVE_AT_KEY, IDLE_REAUTH_MAX_AGE_MS } = await import('@/main');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const now = 1_800_000_000_000;
    enforceIdleSessionCap(fakeStorage({ [LAST_ACTIVE_AT_KEY]: String(now - IDLE_REAUTH_MAX_AGE_MS - 1), ...LIVE }).storage, now);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    warnSpy.mockClear();
    enforceIdleSessionCap(fakeStorage({ [LAST_ACTIVE_AT_KEY]: String(now - 1000), ...LIVE }).storage, now);
    enforceIdleSessionCap(fakeStorage({ ...LIVE }).storage, now);
    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('boot() integration: an over-idle install is signed out before the sealed bundle hydrates — and still mounts the connect surface', async () => {
    vi.resetModules();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      globalThis.localStorage.setItem('phlix.serverUrl', 'http://my-tv:8096');
      globalThis.localStorage.setItem('phlix.deviceId', 'tizen-fixed');
      const { LAST_ACTIVE_AT_KEY, IDLE_REAUTH_MAX_AGE_MS } = await import('@/main');
      // Re-read constants before seeding (module just evaluated; boot already
      // ran once WITHOUT a stamp → fail-open stamped; now age the anchor past
      // the cap synthetically and boot again for the clearing leg).
      globalThis.localStorage.setItem(LAST_ACTIVE_AT_KEY, String(Date.now() - IDLE_REAUTH_MAX_AGE_MS - 5_000));
      globalThis.localStorage.setItem('access_token', 'idle-bearer');
      globalThis.localStorage.setItem('refresh_token', 'idle-refresh');
      globalThis.localStorage.setItem('user', '{"id":"u-1"}');
      globalThis.localStorage.setItem('phlix.hubAccessToken', 'idle-hub-jwt');
      warnSpy.mockClear(); // only the explicit boot below must disclose
      const mod = await import('@/main');
      await mod.boot();
      expect(globalThis.localStorage.getItem('access_token')).toBeNull();
      expect(globalThis.localStorage.getItem('refresh_token')).toBeNull();
      expect(globalThis.localStorage.getItem('user')).toBeNull();
      expect(globalThis.localStorage.getItem('phlix.hubAccessToken')).toBeNull();
      // Preferences are kept — the belt re-auths, it does not unpair.
      expect(globalThis.localStorage.getItem('phlix.serverUrl')).toBe('http://my-tv:8096');
      const anchor = Number(globalThis.localStorage.getItem(LAST_ACTIVE_AT_KEY));
      expect(Number.isFinite(anchor)).toBe(true);
      expect(Math.abs(anchor - Date.now())).toBeLessThan(60_000);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      // The bundle still boots — the sealed store simply finds no rows.
      expect(createPhlixApp).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('boot() integration: the daily driver keeps its session — rows survive boot, anchor advances, zero disclosure', async () => {
    vi.resetModules();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      globalThis.localStorage.setItem('phlix.serverUrl', 'http://my-tv:8096');
      globalThis.localStorage.setItem('phlix.deviceId', 'tizen-fixed');
      const { LAST_ACTIVE_AT_KEY } = await import('@/main');
      // Implicit module boot stamped the anchor fresh; simulate yesterday's launch
      // INSIDE the cap, then boot again.
      globalThis.localStorage.setItem(LAST_ACTIVE_AT_KEY, String(Date.now() - 24 * 60 * 60 * 1000));
      globalThis.localStorage.setItem('access_token', 'live-bearer');
      globalThis.localStorage.setItem('refresh_token', 'live-refresh');
      globalThis.localStorage.setItem('user', '{"id":"u-1"}');
      globalThis.localStorage.setItem('phlix.hubAccessToken', 'live-hub-jwt');
      warnSpy.mockClear();
      const mod = await import('@/main');
      await mod.boot();
      expect(globalThis.localStorage.getItem('access_token')).toBe('live-bearer');
      expect(globalThis.localStorage.getItem('refresh_token')).toBe('live-refresh');
      expect(globalThis.localStorage.getItem('user')).toBe('{"id":"u-1"}');
      expect(globalThis.localStorage.getItem('phlix.hubAccessToken')).toBe('live-hub-jwt');
      expect(Number(globalThis.localStorage.getItem(LAST_ACTIVE_AT_KEY))).toBeGreaterThan(Date.now() - 60_000);
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});

// S-tizen-48 (phlix-tizen-059) — the boot-failure teardown list. Boot installs
// a gamepad rAF poll, the media-activity probe, the Tizen bridge, the hub-relay
// consumer and an identity watcher; their releases now ride a list the boot()
// wrapper owns: a HEALTHY boot retires the record unconsumed (hooks stay live),
// an ABORTED boot drains it LIFO and rethrows the ORIGINAL fatal. These tests
// bind fresh release spies BEFORE the import, so the implicit module-load boot
// and the explicit boot under test share them — and only the explicit one is
// ever made to fail, so any release call observed below can only be a drain.
describe('S-tizen-48 — boot-failure teardown list (phlix-tizen-059)', () => {
  // A truthy relay config makes the consumer wiring REAL (a null resolve would
  // return the no-op teardown and the relay leg could never be observed).
  const relayConfig = { hubUrl: 'http://hub.test:8803', serverId: 'hub-1' };
  beforeEach(() => {
    vi.resetModules();
    createPhlixApp.mockClear().mockReturnValue(fakeApp);
    mountSpy.mockClear();
    buildPhlixHeaders.mockClear().mockReturnValue(FAKE_HEADERS);
    installTizenBridge.mockClear().mockReturnValue(() => {});
    installGamepadBridge.mockClear().mockReturnValue(() => {});
    installMediaActivityProbe.mockClear().mockReturnValue(() => {});
    secondMount.mockClear();
    secondUse.mockClear().mockReturnValue(secondApp);
    secondUnmount.mockClear();
    resolveHubRelayConfigMock.mockClear().mockReturnValue(relayConfig);
    openHubRelayConnectionMock.mockClear();
    localStorageTokenStoreMock.mockClear();
    closeHubRelayConnectionMock.mockClear();
    trackPrefReset.mockClear();
    musicReset.mockClear();
    watchMock.mockClear().mockReturnValue(() => {});
    fakeAuth.isLoggedIn = false;
    fakeAuth.user = null;
    toastWarning.mockClear().mockReturnValue(4242);
    toastDismiss.mockClear();
    wirePendingPlayMediaDispatcherMock.mockClear().mockReturnValue(() => {});
    applyPendingPlayMediaMock.mockClear();
    probeServerMock.mockReset().mockImplementation(async () => true);
    routerBeforeEach.mockClear().mockReturnValue(routerUnregister);
    routerUnregister.mockClear();
    routerReplace.mockReset();
    vi.unstubAllEnvs();
    globalThis.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('healthy boot: the list retires UNCONSUMED — every installed hook stays live', async () => {
    const tizenRelease = vi.fn();
    const gamepadRelease = vi.fn();
    const mediaRelease = vi.fn();
    const stopWatch = vi.fn();
    const dispatcherRelease = vi.fn();
    installTizenBridge.mockReturnValue(tizenRelease);
    installGamepadBridge.mockReturnValue(gamepadRelease);
    installMediaActivityProbe.mockReturnValue(mediaRelease);
    watchMock.mockReturnValue(stopWatch);
    wirePendingPlayMediaDispatcherMock.mockReturnValue(dispatcherRelease);
    const mod = await import('@/main');
    await mod.boot();
    // Implicit (module-load) + explicit boot: both installers ran, both were
    // healthy — the wrapper must NOT have touched a single release. The live
    // app owns these hooks; tearing anything down here would BE the bug.
    expect(installTizenBridge).toHaveBeenCalledTimes(2);
    expect(installGamepadBridge).toHaveBeenCalledTimes(2);
    expect(installMediaActivityProbe).toHaveBeenCalledTimes(2);
    expect(tizenRelease).not.toHaveBeenCalled();
    expect(gamepadRelease).not.toHaveBeenCalled();
    expect(mediaRelease).not.toHaveBeenCalled();
    expect(stopWatch).not.toHaveBeenCalled();
    expect(dispatcherRelease).not.toHaveBeenCalled();
    expect(closeHubRelayConnectionMock).not.toHaveBeenCalled();
  });

  it('aborted boot: every installed release drains in LIFO install order and the ORIGINAL fatal rethrows', async () => {
    const order: string[] = [];
    const tizenRelease = vi.fn(() => order.push('tizen'));
    const gamepadRelease = vi.fn(() => order.push('gamepad'));
    const mediaRelease = vi.fn(() => order.push('media'));
    const stopWatch = vi.fn(() => order.push('watch'));
    const dispatcherRelease = vi.fn(() => order.push('relay'));
    installTizenBridge.mockReturnValue(tizenRelease);
    installGamepadBridge.mockReturnValue(gamepadRelease);
    installMediaActivityProbe.mockReturnValue(mediaRelease);
    watchMock.mockReturnValue(stopWatch);
    wirePendingPlayMediaDispatcherMock.mockReturnValue(dispatcherRelease);
    const mod = await import('@/main');
    // The explicit boot's FIRST secondMount is the spatial-nav host — every
    // installer has pushed its release by then, so this throw lands on the
    // wrapper's catch with the full list loaded.
    secondMount.mockImplementationOnce(() => {
      throw new Error('s-tizen-48-abort-marker');
    });
    const closesBefore = closeHubRelayConnectionMock.mock.calls.length;
    await expect(mod.boot()).rejects.toThrow('s-tizen-48-abort-marker');
    // Install order is media→tizen→gamepad→relay→watch; LIFO drain is its
    // exact mirror — dependers first (the identity watch goes before the
    // relay wiring it rewires).
    expect(order).toEqual(['watch', 'relay', 'gamepad', 'tizen', 'media']);
    // The relay leg's socket-close half rode the same teardown.
    expect(closeHubRelayConnectionMock).toHaveBeenCalledTimes(closesBefore + 1);
  });

  it('a release that THROWS cannot mask the fatal: the drain continues and the original still reaches renderBootFailure', async () => {
    document.body.innerHTML = '<div id="phlix-app"></div>';
    const order: string[] = [];
    const tizenRelease = vi.fn(() => order.push('tizen'));
    const gamepadRelease = vi.fn(() => {
      order.push('gamepad-throws');
      throw new Error('gamepad-release-broke');
    });
    const mediaRelease = vi.fn(() => order.push('media'));
    const stopWatch = vi.fn(() => order.push('watch'));
    const dispatcherRelease = vi.fn(() => order.push('relay'));
    installTizenBridge.mockReturnValue(tizenRelease);
    installGamepadBridge.mockReturnValue(gamepadRelease);
    installMediaActivityProbe.mockReturnValue(mediaRelease);
    watchMock.mockReturnValue(stopWatch);
    wirePendingPlayMediaDispatcherMock.mockReturnValue(dispatcherRelease);
    const mod = await import('@/main');
    secondMount.mockImplementationOnce(() => {
      throw new Error('s-tizen-48-mask-check');
    });
    let surfaced: Error | null = null;
    try {
      await mod.boot();
    } catch (e) {
      surfaced = e as Error;
    }
    // The wrapper rethrew the ORIGINAL fatal — the broken release never
    // escaped. (Production surfaces exactly this object through the
    // `void boot().catch(renderBootFailure)` caller leg, mirrored below.)
    expect(surfaced?.message).toBe('s-tizen-48-mask-check');
    // The broken gamepad release sits mid-drain — the watch/relay legs went
    // first, and tizen + media STILL released after it: one bad teardown can
    // never strand the rest of the list (or the finding recurs).
    expect(order).toEqual(['watch', 'relay', 'gamepad-throws', 'tizen', 'media']);
    // The failure screen shows the boot fatal, not the swallowed release error.
    mod.renderBootFailure(surfaced as Error);
    const screen = document.getElementById('phlix-app')?.textContent ?? '';
    expect(screen).toContain('s-tizen-48-mask-check');
    expect(screen).not.toContain('gamepad-release-broke');
  });
});

// S-tizen-032 (finding tizen-044) — the boot TAIL ledger. The six root apps
// mounted after `stopIdentityWatch` (spatial host + the five overlays) attach
// live listeners the original S-tizen-48 list never released. Their
// `unmount()` disposers now ride the same ledger: a healthy boot retires them
// UNCONSUMED (the live app owns the mounts), an aborted boot drains them LIFO
// — mounts go first, then the bridge/watch/relay legs they were layered on.
// The third pin is the AUDIT: a new boot mount without its ledger push
// reddens it, which is the review tripwire the finding asked to be pinned.
describe('S-tizen-032 — boot-tail mount disposers in the teardown ledger (tizen-044)', () => {
  const relayConfig = { hubUrl: 'http://hub.test:8803', serverId: 'hub-1' };
  beforeEach(() => {
    vi.resetModules();
    createPhlixApp.mockClear().mockReturnValue(fakeApp);
    mountSpy.mockClear();
    buildPhlixHeaders.mockClear().mockReturnValue(FAKE_HEADERS);
    installTizenBridge.mockClear().mockReturnValue(() => {});
    installGamepadBridge.mockClear().mockReturnValue(() => {});
    installMediaActivityProbe.mockClear().mockReturnValue(() => {});
    secondMount.mockClear();
    secondUse.mockClear().mockReturnValue(secondApp);
    secondUnmount.mockClear();
    resolveHubRelayConfigMock.mockClear().mockReturnValue(relayConfig);
    openHubRelayConnectionMock.mockClear();
    localStorageTokenStoreMock.mockClear();
    closeHubRelayConnectionMock.mockClear();
    trackPrefReset.mockClear();
    musicReset.mockClear();
    watchMock.mockClear().mockReturnValue(() => {});
    fakeAuth.isLoggedIn = false;
    fakeAuth.user = null;
    toastWarning.mockClear().mockReturnValue(4242);
    toastDismiss.mockClear();
    wirePendingPlayMediaDispatcherMock.mockClear().mockReturnValue(() => {});
    applyPendingPlayMediaMock.mockClear();
    probeServerMock.mockReset().mockImplementation(async () => true);
    routerBeforeEach.mockClear().mockReturnValue(routerUnregister);
    routerAfterEach.mockClear().mockReturnValue(routerUnregister);
    routerUnregister.mockClear();
    routerReplace.mockReset();
    vi.unstubAllEnvs();
    globalThis.localStorage.clear();
  });

  afterEach(() => {
    // The abort test installs PERSISTENT secondMount/secondUnmount
    // implementations (the throw must survive five mount calls of one boot);
    // mockClear in the beforeEaches does not drop an implementation, so this
    // is where they go back to inert or they would sink every later boot test.
    secondMount.mockReset();
    secondUnmount.mockReset();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('healthy boot: the six root apps stay mounted — no unmount runs on the success path', async () => {
    const mod = await import('@/main');
    await mod.boot();
    // Implicit (module-load) + explicit boot: fourteen root-app mounts, zero
    // unmounts. Draining a healthy boot's mounts WOULD be the bug (the S-
    // tizen-48 wrapper law: success retires the RECORD, not the hooks).
    expect(secondMount).toHaveBeenCalledWith('#phlix-spatial-host');
    expect(secondMount).toHaveBeenCalledWith('#phlix-action-toast-overlay');
    expect(secondMount).toHaveBeenCalledWith('#phlix-quick-connect');
    expect(secondMount).toHaveBeenCalledWith('#phlix-telemetry-consent');
    expect(secondMount).toHaveBeenCalledWith('#phlix-screensaver');
    // S-tizen-003 (finding tizen-003): the exit-confirmation card rides the
    // same tail + the same ledger law as every other overlay.
    expect(secondMount).toHaveBeenCalledWith('#phlix-exit-confirm');
    // S-tizen-006 (finding tizen-006): the GREEN playback menu rides the same
    // tail, and its rows NAVIGATE — so it mounts `.use(router)` like the
    // spatial host, not pinia alone like the presentational overlays.
    expect(secondMount).toHaveBeenCalledWith('#phlix-playback-menu');
    expect(secondUnmount).not.toHaveBeenCalled();
  });

  it('aborted boot: an overlay mount failing mid-tail drains every mounted app unmount LIFO before the older legs', async () => {
    const order: string[] = [];
    const tizenRelease = vi.fn(() => order.push('tizen'));
    const gamepadRelease = vi.fn(() => order.push('gamepad'));
    const mediaRelease = vi.fn(() => order.push('media'));
    const stopWatch = vi.fn(() => order.push('watch'));
    const dispatcherRelease = vi.fn(() => order.push('relay'));
    installTizenBridge.mockReturnValue(tizenRelease);
    installGamepadBridge.mockReturnValue(gamepadRelease);
    installMediaActivityProbe.mockReturnValue(mediaRelease);
    watchMock.mockReturnValue(stopWatch);
    wirePendingPlayMediaDispatcherMock.mockReturnValue(dispatcherRelease);
    const mod = await import('@/main');
    // Fail the SIXTH root-app mount (screensaver) of the explicit boot: the
    // five disposers pushed before it (spatial, toast, quick-connect,
    // telemetry) must all drain, in reverse install order, ahead of the
    // watch/relay/gamepad/tizen/media legs installed earlier in boot.
    secondMount.mockImplementation((selector: string) => {
      if (selector === '#phlix-screensaver') {
        throw new Error('s-tizen-032-abort-marker');
      }
    });
    secondUnmount.mockImplementation(() => {
      order.push('unmount');
    });
    const closesBefore = closeHubRelayConnectionMock.mock.calls.length;
    await expect(mod.boot()).rejects.toThrow('s-tizen-032-abort-marker');
    // Four mount disposers (the fifth never pushed — its mount threw) went
    // first, then the pre-mount legs in their proven S-tizen-48 order.
    expect(order).toEqual([
      'unmount',
      'unmount',
      'unmount',
      'unmount',
      'watch',
      'relay',
      'gamepad',
      'tizen',
      'media',
    ]);
    // The relay leg's socket-close half rode the same teardown (unchanged law).
    expect(closeHubRelayConnectionMock).toHaveBeenCalledTimes(closesBefore + 1);
  });

  it('LEDGER AUDIT: every boot-tail createApp mount carries a matching unmount disposer push', () => {
    // The review tripwire: a new root app mounted at the tail WITHOUT its
    // `bootTeardowns.push(() => app.unmount())` makes these counts diverge.
    const source = readFileSync(resolve(__dirname, '../../src/main.ts'), 'utf8');
    const mounts = source.match(/createApp\(/g) ?? [];
    const disposers = source.match(/bootTeardowns\.push\(\(\) => \w+\.unmount\(\)\);/g) ?? [];
    // Six root apps mount at the tail (spatial + the five overlays) — the
    // main app itself goes through createPhlixApp, which never matches.
    expect(mounts.length).toBeGreaterThanOrEqual(6);
    expect(disposers.length).toBe(mounts.length);
  });
});
