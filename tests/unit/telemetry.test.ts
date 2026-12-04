/**
 * S521 AD-27 — client telemetry consent gate + heartbeat. This is the ALGORITHM
 * test (the seam test is TelemetryConsent.test.ts): it pins that nothing POSTs
 * before an explicit opt-in, the bounded zero-PII payload shape, the stable
 * install identity, the hourly-tick / 24h-throttle cadence, and that EVERY
 * failure is swallowed without a throw or an app-facing effect. S-tizen-10
 * (phlix-tizen-011) adds the rebind lane: a connection change re-points the
 * transport (or starts a late base) instead of dialing the boot server forever.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  buildHeartbeatPayload,
  buildTelemetryDeps,
  CLIENT_VERSION,
  CONSENT_KEY,
  createHeartbeat,
  ensureBuildIdentity,
  getBuildToken,
  getConsent,
  HEARTBEAT_MIN_INTERVAL_MS,
  HEARTBEAT_TICK_MS,
  LAST_SENT_KEY,
  rebindTelemetry,
  setBuildToken,
  setConsent,
  startTelemetry,
  stopTelemetry,
  __resetTelemetryForTests,
  type HeartbeatTransport,
  type TelemetryDeps,
} from '@/telemetry';

// The ApiClient the transport builder constructs — a fake that RECORDS every
// construction (base + post spy) so the rebind lane is observable: rebind
// correctness is exactly "which transport was built, onto what base". Algorithm
// tests keep using an injected FakeTransport and never read this registry.
const uiMocks = vi.hoisted(() => ({
  clients: [] as { baseUrl: string; post: ReturnType<typeof vi.fn> }[],
}));
vi.mock('@phlix/ui', () => ({
  ApiClient: vi.fn(function (options: { baseUrl: string }) {
    const post = vi.fn();
    uiMocks.clients.push({ baseUrl: options.baseUrl, post });
    return { post };
  }),
}));

class FakeStorage implements Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

class FakeTransport implements HeartbeatTransport {
  posts: { endpoint: string; data: unknown }[] = [];
  behavior: () => Promise<void> = async () => {};
  async post<T>(endpoint: string, data?: unknown): Promise<T> {
    this.posts.push({ endpoint, data });
    await this.behavior();
    return {} as T;
  }
  get count(): number {
    return this.posts.length;
  }
}

function makeDeps(
  // The transport slot takes FakeTransport (not the wider HeartbeatTransport)
  // so tests can read the recording fields; TelemetryDeps.transport accepts it.
  over: Partial<Omit<TelemetryDeps, 'transport'>> & { transport?: FakeTransport } = {},
) {
  const storage = over.storage ?? new FakeStorage();
  const transport = over.transport ?? new FakeTransport();
  const armed: { fn?: () => void; ms?: number; cancel: number } = { cancel: 0 };
  const deps: TelemetryDeps = {
    transport,
    storage,
    now: over.now ?? (() => 1_700_000_000_000),
    schedule:
      over.schedule ??
      ((fn, ms) => {
        armed.fn = fn;
        armed.ms = ms;
        return () => {
          armed.cancel += 1;
        };
      }),
    instanceId: over.instanceId ?? 'tizen-inst-1',
  };
  return { deps, storage, transport, armed };
}

describe('telemetry — consent gate is default-OFF and hard-gates the network', () => {
  it('getConsent is strictly === "true": unset / empty / garbage / false are all OFF', () => {
    const s = new FakeStorage();
    expect(getConsent(s)).toBe(false); // never written
    s.setItem(CONSENT_KEY, '');
    expect(getConsent(s)).toBe(false);
    s.setItem(CONSENT_KEY, 'yes');
    expect(getConsent(s)).toBe(false);
    s.setItem(CONSENT_KEY, 'false');
    expect(getConsent(s)).toBe(false);
    s.setItem(CONSENT_KEY, 'true');
    expect(getConsent(s)).toBe(true);
  });

  it('NOT consented → tick POSTS NOTHING (zero network before opt-in)', async () => {
    const { deps, transport } = makeDeps();
    const h = createHeartbeat(deps);
    await h.tick();
    expect(transport.count).toBe(0);
  });

  it('consent persists locally and gates the sender once granted', async () => {
    const { deps, storage, transport } = makeDeps();
    setConsent(storage, true);
    expect(storage.getItem(CONSENT_KEY)).toBe('true');
    const h = createHeartbeat(deps);
    await h.tick();
    expect(transport.count).toBe(1);
  });

  it('withdrawal stops the tick: after stop() a still-consented handle sends nothing', async () => {
    const { deps, storage, transport } = makeDeps();
    setConsent(storage, true);
    const h = createHeartbeat(deps);
    h.start();
    await h.tick();
    expect(transport.count).toBe(1);
    h.stop();
    // Clear the throttle stamp so a would-be send is not merely throttled.
    storage.removeItem(LAST_SENT_KEY);
    await h.tick();
    expect(transport.count).toBe(1); // stop() latched — no further traffic.
  });
});

describe('telemetry — bounded, zero-PII payload on the existing route', () => {
  it('posts the snake_case bounded set to the live telemetry route', async () => {
    const { deps, storage, transport } = makeDeps();
    setConsent(storage, true);
    const h = createHeartbeat(deps);
    await h.tick();
    expect(transport.posts[0].endpoint).toBe('/api/v1/telemetry/heartbeat');
    // S-tizen-16 wire mirror: the server 400s every heartbeat that does not
    // carry consent === true (QuickConnectController), so the tick — which
    // only POSTs once consent is granted locally — now says so on the wire.
    // build_token is ABSENT here: no packaging drop in the test environment,
    // and the field is omitted (never empty-stamped) when unknown.
    expect(transport.posts[0].data).toEqual({
      consent: true,
      instance_id: 'tizen-inst-1',
      version: CLIENT_VERSION,
      client_type: 'samsung-tizen',
      platform: 'tizen',
    });
  });

  it('buildHeartbeatPayload carries ONLY the bounded fields — zero PII, no server→hub HeartbeatDto keys', () => {
    const p = buildHeartbeatPayload('inst-x');
    expect(Object.keys(p).sort()).toEqual(['client_type', 'consent', 'instance_id', 'platform', 'version']);
    // The forbidden server→hub DTO surface must be entirely absent.
    for (const hubKey of ['libraries', 'hostnames', 'uptime', 'server_id', 'timestamp', 'version_major']) {
      expect(p).not.toHaveProperty(hubKey);
    }
  });

  it('instance_id is stable per install via the deviceId seam (no second identity)', () => {
    const s = new FakeStorage();
    const a = buildTelemetryDeps({ storage: s, baseUrl: 'http://tv:8096' });
    const b = buildTelemetryDeps({ storage: s, baseUrl: 'http://tv:8096' });
    expect(a.instanceId).toBe(b.instanceId);
    expect(a.instanceId).toMatch(/^tizen-/); // the deviceId.ts shape
  });
});

// S-tizen-16 (phlix-tizen-019) — the per-build identity channel. The packaging
// step writes an ephemeral build-info drop and the module publishes its value
// on the heartbeat as `build_token`; absent stamp → field omitted (the server
// treats the token as census, never a gate). These cases drive the seam that
// makes two builds of the SAME version distinguishable server-side.
describe('telemetry — per-build identity channel (S-tizen-16)', () => {
  it('a stamped token rides the payload as build_token', () => {
    setBuildToken('git-0123456789abcdef0123456789abcdef01234567');
    const p = buildHeartbeatPayload('inst-x');
    expect(Object.keys(p).sort()).toEqual([
      'build_token',
      'client_type',
      'consent',
      'instance_id',
      'platform',
      'version',
    ]);
    expect(p.build_token).toBe('git-0123456789abcdef0123456789abcdef01234567');
    __resetTelemetryForTests();
  });

  it('unknown identity stays OFF the payload — never an empty stamp', () => {
    const p = buildHeartbeatPayload('inst-x');
    expect(p).not.toHaveProperty('build_token');
    __resetTelemetryForTests();
  });

  it('ensureBuildIdentity resolves the drop once and never rejects without one', async () => {
    // jsdom venue: no dev server serves build-info.json — the fetch rejects
    // and the token stays unknown. An empty drop must NEVER gate a heartbeat.
    await expect(ensureBuildIdentity()).resolves.toBeUndefined();
    expect(getBuildToken()).toBe('');
    __resetTelemetryForTests();
  });
});

describe('telemetry — hourly tick + 24h throttle + swallowed failures', () => {
  it('start() arms an hourly timer', () => {
    const { deps, armed } = makeDeps();
    const h = createHeartbeat(deps);
    h.start();
    expect(armed.ms).toBe(HEARTBEAT_TICK_MS);
    expect(HEARTBEAT_TICK_MS).toBe(3_600_000);
  });

  it('throttles: two ticks inside 24h POST once; a tick past the window POSTs again', async () => {
    let now = 1_700_000_000_000;
    const { deps, transport } = makeDeps({ now: () => now });
    (deps.storage as FakeStorage).setItem(CONSENT_KEY, 'true');
    const h = createHeartbeat(deps);
    await h.tick();
    expect(transport.count).toBe(1);
    await h.tick(); // same instant → throttled
    expect(transport.count).toBe(1);
    now += HEARTBEAT_MIN_INTERVAL_MS - 1000; // just inside the window
    await h.tick();
    expect(transport.count).toBe(1);
    now += 2000; // now past 24h
    await h.tick();
    expect(transport.count).toBe(2);
    expect(HEARTBEAT_MIN_INTERVAL_MS).toBe(86_400_000);
  });

  it('swallows a rejecting transport — no throw, throttle stamp NOT advanced (retry next tick)', async () => {
    const { deps, storage, transport } = makeDeps();
    (storage as FakeStorage).setItem(CONSENT_KEY, 'true');
    transport.behavior = async () => {
      throw new Error('network down');
    };
    const h = createHeartbeat(deps);
    await expect(h.tick()).resolves.toBeUndefined();
    expect(storage.getItem(LAST_SENT_KEY)).toBeNull(); // stamp not advanced
    // next tick retries (still un-throttled because no success was recorded)
    await h.tick();
    expect(transport.count).toBe(2);
  });

  it('swallows a timeout and a 500 identically — the app is never touched', async () => {
    const { deps, storage, transport } = makeDeps();
    (storage as FakeStorage).setItem(CONSENT_KEY, 'true');
    const timeout = Object.assign(new Error('aborted'), { name: 'TimeoutError' });
    transport.behavior = () => Promise.reject(timeout);
    const h = createHeartbeat(deps);
    await expect(h.tick()).resolves.toBeUndefined();
    transport.behavior = () => Promise.reject(new Error('HTTP 500'));
    await expect(h.tick()).resolves.toBeUndefined();
    expect(storage.getItem(LAST_SENT_KEY)).toBeNull();
  });

  it('a successful send advances ONLY the throttle stamp (never a consent flip)', async () => {
    const { deps, storage } = makeDeps();
    (storage as FakeStorage).setItem(CONSENT_KEY, 'true');
    const h = createHeartbeat(deps);
    await h.tick();
    expect(storage.getItem(LAST_SENT_KEY)).toBe('1700000000000');
    expect(getConsent(storage)).toBe(true); // consent untouched by a send
  });
});

describe('telemetry — module singleton is idempotent and withdrawal-honest', () => {
  beforeEach(() => __resetTelemetryForTests());

  it('setConsent(false) clears the last-sent stamp (no inherited throttle, no local history)', () => {
    const s = new FakeStorage();
    s.setItem(CONSENT_KEY, 'true');
    s.setItem(LAST_SENT_KEY, '123');
    setConsent(s, false);
    expect(s.getItem(CONSENT_KEY)).toBe('false');
    expect(s.getItem(LAST_SENT_KEY)).toBeNull();
  });

  it('startTelemetry is idempotent — a second call reuses the one sender', async () => {
    const first = makeDeps();
    (first.storage as FakeStorage).setItem(CONSENT_KEY, 'true');
    const h1 = startTelemetry(first.deps);
    const second = makeDeps();
    const h2 = startTelemetry(second.deps);
    expect(h2).toBe(h1); // same handle, no second timer armed
    // The first deps' transport is the live one; the second never POSTs.
    await h1.tick();
    expect((first.transport as FakeTransport).count).toBe(1);
    expect((second.transport as FakeTransport).count).toBe(0);
    stopTelemetry();
    __resetTelemetryForTests();
  });
});

// S-tizen-10 (phlix-tizen-011) — the rebind lane. The heartbeat transport is
// built FROM a base, so a connection change must re-point (or late-start, or
// stop) the sender instead of letting it dial the boot server forever. These
// cases drive rebindTelemetry with the recording ApiClient fake: the law under
// test is exactly WHICH transport gets constructed and who is allowed to POST.
describe('telemetry — base rebind + late-base start (phlix-tizen-011)', () => {
  beforeEach(() => {
    __resetTelemetryForTests();
    uiMocks.clients.length = 0;
  });
  afterEach(() => {
    stopTelemetry(); // tears the real hourly timer down — never leak it
    __resetTelemetryForTests();
    uiMocks.clients.length = 0;
  });

  it('guard order: consent-off rebind tears down and constructs NOTHING; an empty base likewise', async () => {
    const s = new FakeStorage();
    // Consent ON + a base first, so a running sender exists to be torn down.
    s.setItem(CONSENT_KEY, 'true');
    const live = rebindTelemetry({ storage: s, baseUrl: 'http://server-a:8096' });
    expect(live).not.toBeNull();
    // Withdraw consent mid-session: the rebind lane must stop, not keep dialing.
    s.setItem(CONSENT_KEY, 'false');
    expect(rebindTelemetry({ storage: s, baseUrl: 'http://server-a:8096' })).toBeNull();
    expect(uiMocks.clients).toHaveLength(1); // no NEW transport was built
    await live?.tick(); // the torn-down handle latches dead
    expect(uiMocks.clients[0].post).not.toHaveBeenCalled();
    // Consent ON but no base: still nothing to start, nothing to stop.
    expect(rebindTelemetry({ storage: s, baseUrl: '' })).toBeNull();
    expect(uiMocks.clients).toHaveLength(1);
  });

  it('late-base start: boot-empty + prior consent arms the sender when Connect lands', async () => {
    const s = new FakeStorage();
    s.setItem(CONSENT_KEY, 'true');
    // Boot scenario: empty base → the single start lane used to be dead forever.
    expect(rebindTelemetry({ storage: s, baseUrl: '' })).toBeNull();
    expect(uiMocks.clients).toHaveLength(0); // guard precedes construction
    const handle = rebindTelemetry({ storage: s, baseUrl: 'http://server-a:8096' });
    expect(handle).not.toBeNull();
    await handle?.tick();
    expect(uiMocks.clients).toHaveLength(1);
    expect(uiMocks.clients[0].baseUrl).toBe('http://server-a:8096');
    expect(uiMocks.clients[0].post).toHaveBeenCalledTimes(1);
    expect(uiMocks.clients[0].post.mock.calls[0][0]).toBe('/api/v1/telemetry/heartbeat');
  });

  it('switch rebinds: the abandoned base sees ZERO posts, the new base sees the send', async () => {
    const s = new FakeStorage();
    s.setItem(CONSENT_KEY, 'true');
    const hA = rebindTelemetry({ storage: s, baseUrl: 'http://server-a:8096' });
    const hB = rebindTelemetry({ storage: s, baseUrl: 'http://server-b:8096' });
    expect(hB).not.toBe(hA); // a fresh handle, the old one stopped for good
    await hA?.tick(); // phantom tick on the retired handle
    expect(uiMocks.clients[0].post).not.toHaveBeenCalled();
    await hB?.tick();
    expect(uiMocks.clients).toHaveLength(2);
    expect(uiMocks.clients[1].baseUrl).toBe('http://server-b:8096');
    expect(uiMocks.clients[1].post).toHaveBeenCalledTimes(1);
    expect(uiMocks.clients[0].post).not.toHaveBeenCalled();
  });

  it('same-base connect is a no-op — one handle, one transport, no timer churn', async () => {
    const s = new FakeStorage();
    s.setItem(CONSENT_KEY, 'true');
    const h1 = rebindTelemetry({ storage: s, baseUrl: 'http://server-a:8096' });
    const h2 = rebindTelemetry({ storage: s, baseUrl: 'http://server-a:8096' });
    expect(h2).toBe(h1);
    expect(uiMocks.clients).toHaveLength(1);
  });

  it('a boot-annotated startTelemetry is recognized by the rebind lane (no rebuild)', async () => {
    const s = new FakeStorage();
    s.setItem(CONSENT_KEY, 'true');
    // Boot path: startTelemetry annotated with the boot base.
    const booted = startTelemetry(buildTelemetryDeps({ storage: s, baseUrl: 'http://server-a:8096' }), 'http://server-a:8096');
    expect(uiMocks.clients).toHaveLength(1);
    // Connect to the SAME base: recognized, not rebuilt (the no-op contract).
    expect(rebindTelemetry({ storage: s, baseUrl: 'http://server-a:8096' })).toBe(booted);
    expect(uiMocks.clients).toHaveLength(1);
    // Connect elsewhere: exactly one rebuild onto the new base.
    const moved = rebindTelemetry({ storage: s, baseUrl: 'http://server-b:8096' });
    expect(moved).not.toBe(booted);
    expect(uiMocks.clients).toHaveLength(2);
    expect(uiMocks.clients[1].baseUrl).toBe('http://server-b:8096');
  });

  it('base cleared stops the sender — the retired transport never POSTs again', async () => {
    const s = new FakeStorage();
    s.setItem(CONSENT_KEY, 'true');
    const live = rebindTelemetry({ storage: s, baseUrl: 'http://server-a:8096' });
    expect(rebindTelemetry({ storage: s, baseUrl: '' })).toBeNull();
    await live?.tick();
    expect(uiMocks.clients[0].post).not.toHaveBeenCalled();
    expect(uiMocks.clients).toHaveLength(1); // clearing never constructs
  });

  it('the 24h throttle is BASE-AGNOSTIC — a mid-window rebind cannot mint a second send', async () => {
    const s = new FakeStorage();
    s.setItem(CONSENT_KEY, 'true');
    const hA = rebindTelemetry({ storage: s, baseUrl: 'http://server-a:8096' });
    await hA?.tick(); // real-clock send advances the stamp to ~now
    expect(uiMocks.clients[0].post).toHaveBeenCalledTimes(1);
    const hB = rebindTelemetry({ storage: s, baseUrl: 'http://server-b:8096' });
    await hB?.tick();
    expect(uiMocks.clients).toHaveLength(2); // transport built for the new base…
    expect(uiMocks.clients[1].post).not.toHaveBeenCalled(); // …but the spent window holds
  });
});
