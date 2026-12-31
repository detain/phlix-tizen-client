/**
 * S298 — the hub-relay pending-command consumer (tizen half,
 * `src/api/hubRelay.ts`).
 *
 * Proves the consumer against the REAL hub protocol shapes (re-derived from the
 * hub's `SyncPlayRelayWorker` + `PendingCommandDispatcher`):
 *
 * - URL `wss://<host>:8804/syncplay/{server_id}` — the path the relay's
 *   `onWebSocketConnect()` parses the server id from. M-TIZEN-06: the scheme
 *   is the bearer-transport TLS LAW — an https base dials `wss:`, a plaintext
 *   base is REFUSED at connect (named, actionable, before the mint), and
 *   `ws:` ships only through the honestly-named dev hatch, warned per dial.
 * - Token on the `Sec-WebSocket-Protocol: bearer, <token>` SUBPROTOCOL — the
 *   only carrier a Tizen webview WebSocket can present (S237 removed the query
 *   string; the relay accepts Authorization OR the bearer subprotocol, and
 *   S355 echoes the negotiated protocol back for strict clients).
 * - Only `pending_command` / `play_media` frames are consumed; every other
 *   frame the relay may send (`group_join`, `playback_play`, `room_state`, …)
 *   is ignored, and garbage yields nothing.
 * - The Tizen additions: the S2a relay-token mint (`mintHubRelayToken`), the
 *   cached minting `tokenProvider` (`createRelayTokenProvider`), and the
 *   boot-time config resolution (`resolveHubRelayConfig`).
 *
 * Only the socket itself is faked (jsdom would otherwise dial `:8804` for
 * real); the frame parsing runs the REAL `parsePendingCommandFrame` and the
 * mint/resolution run the REAL functions with a stubbed fetch.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license MIT
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  openHubRelayConnection,
  closeHubRelayConnection,
  getHubRelaySocket,
  parsePendingCommandFrame,
  buildHubRelayUrl,
  HUB_SYNC_PLAY_PORT,
  SYNC_PLAY_WS_PATH,
  mintHubRelayToken,
  createRelayTokenProvider,
  resolveHubRelayConfig,
  HubRelayInsecureTransportError,
  HUB_RELAY_INSECURE_DEV_HATCH_ENV,
  insecureRelayHatchEnabled,
  jitteredReconnectDelayMs,
  type PendingPlayMediaCommand,
} from '@/api/hubRelay';

const SERVER_ID = 'srv-abc123';

// ── the fake socket ───────────────────────────────────────────────────────────

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 3;

  static instances: FakeWebSocket[] = [];

  readyState: number = FakeWebSocket.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  closeCalls = 0;

  constructor(
    readonly url: string,
    readonly protocols?: string | string[],
  ) {
    FakeWebSocket.instances.push(this);
  }

  send(): void {}

  close(): void {
    this.closeCalls++;
    this.readyState = FakeWebSocket.CLOSED;
  }

  /** Deliver one server frame as the module's `onmessage` would see it. */
  deliver(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent);
  }

  /** Deliver a raw (possibly malformed) body. */
  deliverRaw(data: string): void {
    this.onmessage?.({ data } as MessageEvent);
  }

  connect(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }
}

function socket(): FakeWebSocket {
  const s = FakeWebSocket.instances.at(-1);
  if (!s) throw new Error('no socket was constructed');
  return s;
}

// ── the fake visibility source (S510) ─────────────────────────────────────────

/**
 * Fake `document` page-visibility emitter for the S510 visible-window retry —
 * settable `visibilityState`, a `dispatch()` that fires the registered
 * `visibilitychange` listeners, and an `addCount`/`removeCount` to prove the
 * listener is paired (armed once, released on every reset point).
 */
class FakeVisibilitySource {
  visibilityState = 'hidden';
  listeners: Array<() => void> = [];
  addCount = 0;
  removeCount = 0;

  addEventListener(_type: 'visibilitychange', listener: () => void): void {
    this.listeners.push(listener);
    this.addCount++;
  }

  removeEventListener(_type: 'visibilitychange', listener: () => void): void {
    this.listeners = this.listeners.filter((l) => l !== listener);
    this.removeCount++;
  }

  /** Simulate a hidden→visible foreground edge. */
  becomeVisible(): void {
    this.visibilityState = 'visible';
    for (const l of [...this.listeners]) l();
  }
}

function visSource(over: Partial<FakeVisibilitySource> = {}): FakeVisibilitySource {
  const s = new FakeVisibilitySource();
  Object.assign(s, over);
  return s;
}

/**
 * phlix-tizen-008 — fake `window` network-state emitter for the online edge of
 * the dormant wait / liveness watch. Same pairing census as the visibility
 * fake: `addCount`/`removeCount` prove one listener armed and released, and
 * `goOnline()` fires the edge.
 */
class FakeOnlineSource {
  listeners: Array<() => void> = [];
  addCount = 0;
  removeCount = 0;

  addEventListener(_type: 'online', listener: () => void): void {
    this.listeners.push(listener);
    this.addCount++;
  }

  removeEventListener(_type: 'online', listener: () => void): void {
    this.listeners = this.listeners.filter((l) => l !== listener);
    this.removeCount++;
  }

  /** Simulate the network-recovery ('online') edge. */
  goOnline(): void {
    for (const l of [...this.listeners]) l();
  }
}

function onlineSource(over: Partial<FakeOnlineSource> = {}): FakeOnlineSource {
  const s = new FakeOnlineSource();
  Object.assign(s, over);
  return s;
}

function pendingCommand(over: Partial<PendingPlayMediaCommand> = {}): PendingPlayMediaCommand {
  return {
    type: 'pending_command',
    command: 'play_media',
    serverId: SERVER_ID,
    mediaId: 'media-9',
    title: 'Inception',
    issuedAt: 1_700_000_000,
    source: 'alexa',
    ...over,
  };
}

function config(over: Partial<Parameters<typeof openHubRelayConnection>[0]> = {}) {
  return {
    serverId: SERVER_ID,
    // M-TIZEN-06: the TLS law makes an https base the only dial-able default.
    hubBaseUrl: 'https://hub.example.test',
    tokenProvider: () => 'tok-123',
    onPendingCommand: vi.fn(),
    ...over,
  };
}

beforeEach(() => {
  FakeWebSocket.instances = [];
  globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;
});

afterEach(() => {
  // Reset the module-level singleton so the next test starts disconnected.
  closeHubRelayConnection();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs(); // M-TIZEN-06 hatch legs must not leak into later files
});

// ── M-TIZEN-07 (W-min171) — the resolver parses raw override rows at the ────
// ── trust boundary (Law 2: strings come in from storage, typed decide) ───────
describe('resolveHubRelayConfig — relay endpoint override parsing', () => {
  const baseInput = {
    serverUrl: 'https://api.example.test',
    hubUrl: 'https://hub.example.test',
    serverId: SERVER_ID,
    accessTokenProvider: () => 'jwt',
  };

  it('honours validated port and path rows', () => {
    const resolved = resolveHubRelayConfig({
      ...baseInput,
      relayPort: '9443',
      relayPath: '/relay/ws',
    });
    expect(resolved!.relayPortOverride).toBe(9443);
    expect(resolved!.relayPathOverride).toBe('/relay/ws');
  });

  it('poison rows resolve to null — the dial keeps the constants', () => {
    const resolved = resolveHubRelayConfig({
      ...baseInput,
      relayPort: 'not-a-port',
      relayPath: '//evil.example/x',
    });
    expect(resolved!.relayPortOverride).toBeNull();
    expect(resolved!.relayPathOverride).toBeNull();
  });

  it('absent rows are plain nulls (no override in play)', () => {
    const resolved = resolveHubRelayConfig(baseInput);
    expect(resolved!.relayPortOverride).toBeNull();
    expect(resolved!.relayPathOverride).toBeNull();
  });
});

// ── url construction ──────────────────────────────────────────────────────────

describe('buildHubRelayUrl — the relay URL shape + M-TIZEN-06 TLS law', () => {
  it('dials :8804 with the /syncplay/{server_id} path the relay parses', () => {
    const url = new URL(buildHubRelayUrl('https://hub.example.test', SERVER_ID));
    expect(url.port).toBe(String(HUB_SYNC_PLAY_PORT));
    expect(url.pathname).toBe(`/syncplay/${SERVER_ID}`);
    expect(url.protocol).toBe('wss:');
  });

  it('keeps the RELAY port (8804), never the origin port', () => {
    const url = new URL(buildHubRelayUrl('https://hub.example.test:8443', SERVER_ID));
    expect(url.port).toBe(String(HUB_SYNC_PLAY_PORT));
    expect(url.protocol).toBe('wss:');
  });

  it('encodes the server id in the path', () => {
    const url = new URL(buildHubRelayUrl('https://hub.example.test', 'srv with spaces'));
    expect(url.pathname).toBe('/syncplay/srv%20with%20spaces');
  });

  // M-TIZEN-07 (W-min171): operator endpoint escape hatches. The defaults stay
  // the constants (no override → byte-ident URL); a validated override moves
  // the PORT and/or the MOUNT PATH — never the host (hubUrl carries that).
  it('M-TIZEN-07: honours a validated port+path override', () => {
    const url = new URL(buildHubRelayUrl('https://hub.example.test', SERVER_ID, false, 9443, '/relay/ws'));
    expect(url.port).toBe('9443');
    expect(url.pathname).toBe(`/relay/ws/${SERVER_ID}`);
    expect(url.protocol).toBe('wss:'); // the TLS law is override-proof
  });

  it('M-TIZEN-07: nulls keep the constants verbatim (the default shape is untouched)', () => {
    const url = new URL(buildHubRelayUrl('https://hub.example.test', SERVER_ID, false, null, null));
    expect(url.port).toBe(String(HUB_SYNC_PLAY_PORT));
    expect(url.pathname).toBe(`${SYNC_PLAY_WS_PATH}/${SERVER_ID}`);
  });

  it('M-TIZEN-07: path-only override leaves the port at 8804', () => {
    const url = new URL(buildHubRelayUrl('https://hub.example.test', SERVER_ID, false, null, '/mount'));
    expect(url.port).toBe(String(HUB_SYNC_PLAY_PORT));
    expect(url.pathname).toBe(`/mount/${SERVER_ID}`);
  });

  it('REFUSES a plaintext hub base with the named, actionable error', () => {
    let caught: unknown;
    try {
      buildHubRelayUrl('http://hub.example.test', SERVER_ID, false);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(HubRelayInsecureTransportError);
    const message = (caught as Error).message;
    expect((caught as Error).name).toBe('HubRelayInsecureTransportError');
    expect(message).toContain('wss:// is mandatory');
    expect(message).toContain(HUB_RELAY_INSECURE_DEV_HATCH_ENV); // the escape hatch is NAMED
    expect(message).toContain('http://hub.example.test'); // actionable: which origin was refused
    // The former silent-downgrade shape must be UNREACHABLE without the hatch.
  });

  it('refuses a bare ws:// base too — only an https origin is secure', () => {
    expect(() => buildHubRelayUrl('ws://hub.example.test', SERVER_ID, false)).toThrow(
      HubRelayInsecureTransportError,
    );
  });

  it('an unparsable base still throws the URL TypeError (the laddered path), not the TLS error', () => {
    expect(() => buildHubRelayUrl('not a url', SERVER_ID, false)).toThrow(TypeError);
  });

  it('ships ws:// ONLY through the explicit insecure allowance', () => {
    const url = new URL(buildHubRelayUrl('http://hub.example.test', SERVER_ID, true));
    expect(url.protocol).toBe('ws:');
    expect(url.port).toBe(String(HUB_SYNC_PLAY_PORT));
  });

  it('the allowInsecure default IS the build-env hatch read (unlock → ws:, re-lock → refuse)', () => {
    expect(insecureRelayHatchEnabled()).toBe(false); // hatch unset in the test env
    expect(() => buildHubRelayUrl('http://hub.example.test', SERVER_ID)).toThrow(
      HubRelayInsecureTransportError,
    );
    vi.stubEnv(HUB_RELAY_INSECURE_DEV_HATCH_ENV, '1');
    expect(insecureRelayHatchEnabled()).toBe(true);
    expect(new URL(buildHubRelayUrl('http://hub.example.test', SERVER_ID)).protocol).toBe('ws:');
    vi.unstubAllEnvs();
    expect(insecureRelayHatchEnabled()).toBe(false);
    expect(() => buildHubRelayUrl('http://hub.example.test', SERVER_ID)).toThrow(
      HubRelayInsecureTransportError,
    );
  });

  it('any hatch value other than exactly "1" keeps the gate shut (TV_ADMIN convention)', () => {
    vi.stubEnv(HUB_RELAY_INSECURE_DEV_HATCH_ENV, 'true');
    expect(insecureRelayHatchEnabled()).toBe(false);
    expect(() => buildHubRelayUrl('http://hub.example.test', SERVER_ID)).toThrow(
      HubRelayInsecureTransportError,
    );
    vi.unstubAllEnvs();
  });
});

// ── frame parsing (the parse boundary) ───────────────────────────────────────

describe('parsePendingCommandFrame — the parse boundary', () => {
  it('parses the hub PendingCommandDispatcher shape', () => {
    const command = parsePendingCommandFrame({
      type: 'pending_command',
      command: 'play_media',
      server_id: SERVER_ID,
      media_id: 'media-9',
      title: 'Inception',
      issued_at: 1_700_000_000,
      source: 'alexa',
    });
    expect(command).toEqual(pendingCommand());
  });

  it('rejects unknown frame types (group_join, playback_*, room_state)', () => {
    expect(parsePendingCommandFrame({ type: 'group_join', group_id: 'g' })).toBeNull();
    expect(parsePendingCommandFrame({ type: 'playback_play' })).toBeNull();
    expect(parsePendingCommandFrame({ type: 'room_state' })).toBeNull();
  });

  it('rejects a pending_command that is not play_media', () => {
    expect(
      parsePendingCommandFrame({ type: 'pending_command', command: 'queue_next' }),
    ).toBeNull();
  });

  it('rejects missing/empty required fields', () => {
    expect(parsePendingCommandFrame(null)).toBeNull();
    expect(parsePendingCommandFrame('garbage')).toBeNull();
    expect(parsePendingCommandFrame({ type: 'pending_command', command: 'play_media' })).toBeNull();
    expect(
      parsePendingCommandFrame({
        type: 'pending_command',
        command: 'play_media',
        server_id: '',
        media_id: 'm',
        title: 'T',
      }),
    ).toBeNull();
    expect(
      parsePendingCommandFrame({
        type: 'pending_command',
        command: 'play_media',
        server_id: SERVER_ID,
        media_id: '',
        title: 'T',
      }),
    ).toBeNull();
    expect(
      parsePendingCommandFrame({
        type: 'pending_command',
        command: 'play_media',
        server_id: SERVER_ID,
        media_id: 'm',
        title: '',
      }),
    ).toBeNull();
  });

  it('REJECTS a frame whose issued_at is absent — phlix-tizen-046, fail CLOSED', () => {
    // The old boundary defaulted an absent stamp to "now", handing any relay
    // that stripped the field permanent freshness past the TIZ-17 gate. An
    // un-stamped frame now proves nothing and is refused like malformed ink.
    expect(
      parsePendingCommandFrame({
        type: 'pending_command',
        command: 'play_media',
        server_id: SERVER_ID,
        media_id: 'm',
        title: 'T',
      }),
    ).toBeNull();
  });

  it('REJECTS a non-number / non-finite issued_at — the same fail-CLOSED door', () => {
    // Strings were the other silent hole of the old default (typeof check
    // failed → stamped "now" → passed). NaN/±Infinity are non-finite numbers.
    for (const issued_at of ['1700000000', NaN, Infinity, -Infinity, null, undefined, {}]) {
      expect(
        parsePendingCommandFrame({
          type: 'pending_command',
          command: 'play_media',
          server_id: SERVER_ID,
          media_id: 'm',
          title: 'T',
          issued_at,
        }),
      ).toBeNull();
    }
  });

  it('still accepts a finite stamped frame and falls back source to unknown', () => {
    const command = parsePendingCommandFrame({
      type: 'pending_command',
      command: 'play_media',
      server_id: SERVER_ID,
      media_id: 'm',
      title: 'T',
      issued_at: 1_700_000_000,
    });
    expect(command).not.toBeNull();
    expect(command!.issuedAt).toBe(1_700_000_000);
    expect(command!.source).toBe('unknown');
  });
});

// ── relay-token minting (hub S2a endpoint) ───────────────────────────────────

describe('mintHubRelayToken — the hub S2a mint endpoint', () => {
  it('POSTs the hub access JWT and returns the token + expiry', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ token: 'relay-tok', expires_at: 1_700_003_600 }),
    })) as unknown as typeof fetch;
    const minted = await mintHubRelayToken('https://hub.example.test', SERVER_ID, 'hub-jwt', fetchImpl);
    expect(minted).toEqual({ token: 'relay-tok', expiresAt: 1_700_003_600 });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://hub.example.test/api/v1/me/servers/srv-abc123/relay-token',
      expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Bearer hub-jwt' },
      }),
    );
  });

  it('returns null on a non-2xx response', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) })) as unknown as typeof fetch;
    expect(await mintHubRelayToken('https://hub.example.test', SERVER_ID, 'hub-jwt', fetchImpl)).toBeNull();
  });

  it('returns null on a network error', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    expect(await mintHubRelayToken('https://hub.example.test', SERVER_ID, 'hub-jwt', fetchImpl)).toBeNull();
  });

  it('returns null on a malformed body', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ token: 42 }),
    })) as unknown as typeof fetch;
    expect(await mintHubRelayToken('https://hub.example.test', SERVER_ID, 'hub-jwt', fetchImpl)).toBeNull();
  });

  // ── RT-057 (review tizen__secnet #3) — the mint sends a bearer credential ──
  it('RT-057: REFUSES a plaintext hub base before the hub JWT leaves the device', async () => {
    // The dial law (buildHubRelayUrl) already refuses plaintext, but it runs
    // AFTER the provider may have minted; an https-only relay base reached
    // over an http hub origin would still POST `Authorization: Bearer <jwt>`
    // in the clear. The mint now guards its OWN edge, same error, same hatch.
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ token: 'x', expires_at: 1 }) })) as unknown as typeof fetch;
    await expect(
      mintHubRelayToken('http://hub.example.test', SERVER_ID, 'hub-jwt', fetchImpl),
    ).rejects.toBeInstanceOf(HubRelayInsecureTransportError);
    expect(fetchImpl).not.toHaveBeenCalled(); // refusal is PRE-request
  });

  it('RT-057: the refusal names the escape hatch, and the explicit allowance ships http', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ token: 'x', expires_at: 1 }) })) as unknown as typeof fetch;
    await expect(
      mintHubRelayToken('http://hub.example.test', SERVER_ID, 'hub-jwt', fetchImpl),
    ).rejects.toThrow(HUB_RELAY_INSECURE_DEV_HATCH_ENV);
    // Symmetric with the dial law's third arm: the injected allowance mints.
    const hatchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ token: 'relay-tok', expires_at: 1_700_003_600 }) })) as unknown as typeof fetch;
    const minted = await mintHubRelayToken('http://hub.example.test', SERVER_ID, 'hub-jwt', hatchImpl, true);
    expect(minted).toEqual({ token: 'relay-tok', expiresAt: 1_700_003_600 });
    expect(hatchImpl).toHaveBeenCalledTimes(1);
  });
});

// ── cached minting token provider ────────────────────────────────────────────

describe('createRelayTokenProvider — the cached minting provider', () => {
  it('mints on the first call and returns the cached token while unexpired', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ token: 'relay-tok', expires_at: Math.floor(Date.now() / 1000) + 3600 }),
    })) as unknown as typeof fetch;
    const provider = createRelayTokenProvider({
      hubBaseUrl: 'https://hub.example.test',
      serverId: SERVER_ID,
      accessTokenProvider: () => 'hub-jwt',
      fetchImpl,
    });
    // First call kicks off the async mint; the socket layer treats null as
    // "stay closed" and the reconnect ladder re-asks on the next attempt.
    expect(provider()).toBeNull();
    // Once the mint lands, the cached plaintext is returned synchronously.
    await vi.waitFor(() => expect(provider()).toBe('relay-tok'));
    expect(provider()).toBe('relay-tok');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('re-mints once the cached token expires', async () => {
    const now = Math.floor(Date.now() / 1000);
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ token: 'relay-tok', expires_at: now + 5 }),
    })) as unknown as typeof fetch;
    const provider = createRelayTokenProvider({
      hubBaseUrl: 'https://hub.example.test',
      serverId: SERVER_ID,
      accessTokenProvider: () => 'hub-jwt',
      fetchImpl,
    });
    expect(provider()).toBeNull();
    await vi.waitFor(() => expect(provider()).toBe('relay-tok'));
    // Age the cache past expiry by faking the clock; the next call re-mints.
    vi.spyOn(Date, 'now').mockReturnValue((now + 3600) * 1000);
    expect(provider()).toBeNull();
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
  });

  it('returns null when no hub access token is available (no mint attempt)', () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const provider = createRelayTokenProvider({
      hubBaseUrl: 'http://hub.example.test',
      serverId: SERVER_ID,
      accessTokenProvider: () => null,
      fetchImpl,
    });
    expect(provider()).toBeNull();
    expect(provider.canRetry()).toBe(false); // no hub session — stay closed
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('canRetry is true while a hub access token exists (a later attempt can succeed)', () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const provider = createRelayTokenProvider({
      hubBaseUrl: 'http://hub.example.test',
      serverId: SERVER_ID,
      accessTokenProvider: () => 'hub-jwt',
      fetchImpl,
    });
    expect(provider.canRetry()).toBe(true);
  });

  it('returns null when the mint fails, and re-tries on the next call', async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls++;
      return { ok: false, status: 401, json: async () => ({}) };
    }) as unknown as typeof fetch;
    const provider = createRelayTokenProvider({
      hubBaseUrl: 'https://hub.example.test',
      serverId: SERVER_ID,
      accessTokenProvider: () => 'hub-jwt',
      fetchImpl,
    });
    expect(provider()).toBeNull();
    // Once the failed mint releases its flight, a re-ask starts a NEW mint
    // (the provider re-reads the access token and re-attempts the endpoint).
    await vi.waitFor(() => {
      provider();
      expect(calls).toBe(2);
    });
  });
});

// ── boot-time config resolution ──────────────────────────────────────────────

describe('resolveHubRelayConfig — the Tizen boot resolution', () => {
  it('resolves from persisted slots with the server URL as hub-base fallback', () => {
    const resolved = resolveHubRelayConfig({
      serverUrl: 'http://192.168.1.50:8096',
      serverId: SERVER_ID,
      accessTokenProvider: () => 'hub-jwt',
    });
    expect(resolved).not.toBeNull();
    expect(resolved!.serverId).toBe(SERVER_ID);
    expect(resolved!.hubBaseUrl).toBe('http://192.168.1.50:8096');
    expect(typeof resolved!.tokenProvider).toBe('function');
    // The tizen canRetry extension rides along so the connect path can re-ask
    // while a mint is in flight.
    expect(resolved!.canRetryToken?.()).toBe(true);
  });

  it('prefers an explicit hub URL over the server-url fallback', () => {
    const resolved = resolveHubRelayConfig({
      serverUrl: 'http://192.168.1.50:8096',
      hubUrl: 'http://hub.example.test:8800',
      serverId: SERVER_ID,
      accessTokenProvider: () => 'hub-jwt',
    });
    expect(resolved!.hubBaseUrl).toBe('http://hub.example.test:8800');
  });

  it('falls back to build-time env values', () => {
    const resolved = resolveHubRelayConfig({
      serverUrl: 'http://192.168.1.50:8096',
      envHubUrl: 'http://hub-env.test',
      envHubServerId: 'srv-env',
      accessTokenProvider: () => 'hub-jwt',
    });
    expect(resolved!.hubBaseUrl).toBe('http://hub-env.test');
    expect(resolved!.serverId).toBe('srv-env');
  });

  it('returns null with a malformed hub URL — parsed at the config boundary', () => {
    expect(
      resolveHubRelayConfig({
        serverUrl: 'http://192.168.1.50:8096',
        hubUrl: 'not a url',
        serverId: SERVER_ID,
        accessTokenProvider: () => 'hub-jwt',
      }),
    ).toBeNull();
  });

  it('returns null with no hub session (no server id) — nothing opens', () => {
    expect(
      resolveHubRelayConfig({
        serverUrl: 'http://192.168.1.50:8096',
        accessTokenProvider: () => 'hub-jwt',
      }),
    ).toBeNull();
  });

  it('returns null with no hub access token — nothing opens', () => {
    expect(
      resolveHubRelayConfig({
        serverUrl: 'http://192.168.1.50:8096',
        serverId: SERVER_ID,
        accessTokenProvider: () => null,
      }),
    ).toBeNull();
  });
});

// ── lifecycle: open-whenever, rebind, backoff, close ─────────────────────────

describe('openHubRelayConnection — the open-whenever lifecycle', () => {
  it('offers the bearer subprotocol carrier on :8804 over wss (TLS law, M-TIZEN-06)', () => {
    openHubRelayConnection(config());
    const s = socket();
    expect(s.url).toBe(`wss://hub.example.test:${HUB_SYNC_PLAY_PORT}/syncplay/${SERVER_ID}`);
    expect(s.protocols).toEqual(['bearer', 'tok-123']);
  });

  it('reports open on handshake and delivers pending_command frames', () => {
    const onStatusChange = vi.fn();
    const onPendingCommand = vi.fn();
    openHubRelayConnection(config({ onStatusChange, onPendingCommand }));
    socket().connect();
    expect(onStatusChange).toHaveBeenLastCalledWith('open');

    // The hub writes the SNAKE_CASE PendingCommandDispatcher frame on the wire.
    socket().deliver({
      type: 'pending_command',
      command: 'play_media',
      server_id: SERVER_ID,
      media_id: 'media-9',
      title: 'Inception',
      issued_at: 1_700_000_000,
      source: 'alexa',
    });
    expect(onPendingCommand).toHaveBeenCalledWith(pendingCommand());

    // A second frame still delivers (module-level socket stays open).
    socket().deliver({
      type: 'pending_command',
      command: 'play_media',
      server_id: SERVER_ID,
      media_id: 'media-10',
      title: 'Tenet',
      issued_at: 1_700_000_000,
      source: 'alexa',
    });
    expect(onPendingCommand).toHaveBeenLastCalledWith(pendingCommand({ mediaId: 'media-10', title: 'Tenet' }));
  });

  it('ignores non-pending_command relay frames', () => {
    const onPendingCommand = vi.fn();
    openHubRelayConnection(config({ onPendingCommand }));
    socket().connect();
    socket().deliver({ type: 'group_join', group_id: 'g' });
    socket().deliver({ type: 'playback_play', position: 0 });
    socket().deliver({ type: 'room_state' });
    socket().deliverRaw('not json');
    socket().deliverRaw('{"type":"pending_command"}');
    expect(onPendingCommand).not.toHaveBeenCalled();
  });

  it('drops a pending_command naming a DIFFERENT server than the socket is bound to (TIZ-17)', () => {
    const onPendingCommand = vi.fn();
    openHubRelayConnection(config({ onPendingCommand }));
    socket().connect();
    // Cross-server frame: its media id belongs to another library — never deliver.
    socket().deliver({
      type: 'pending_command',
      command: 'play_media',
      server_id: 'srv-other999',
      media_id: 'media-9',
      title: 'Inception',
      issued_at: 1_700_000_000,
      source: 'alexa',
    });
    expect(onPendingCommand).not.toHaveBeenCalled();

    // The handler survives the drop: a matching frame still delivers.
    socket().deliver({
      type: 'pending_command',
      command: 'play_media',
      server_id: SERVER_ID,
      media_id: 'media-9',
      title: 'Inception',
      issued_at: 1_700_000_000,
      source: 'alexa',
    });
    expect(onPendingCommand).toHaveBeenCalledTimes(1);
    expect(onPendingCommand).toHaveBeenCalledWith(pendingCommand());
  });

  it('drops an un-stamped play_media frame at the socket (phlix-tizen-046 gate)', () => {
    const onPendingCommand = vi.fn();
    openHubRelayConnection(config({ onPendingCommand }));
    socket().connect();
    // A relay omitting issued_at entirely must NOT reach the consumer: the
    // parse boundary refuses it, so the TIZ-17 gate can never be skipped by
    // an absent stamp dressed up as "now".
    socket().deliver({
      type: 'pending_command',
      command: 'play_media',
      server_id: SERVER_ID,
      media_id: 'media-9',
      title: 'Inception',
      source: 'alexa',
    });
    expect(onPendingCommand).not.toHaveBeenCalled();

    // The handler survives the drop: a properly stamped frame still delivers.
    socket().deliver({
      type: 'pending_command',
      command: 'play_media',
      server_id: SERVER_ID,
      media_id: 'media-9',
      title: 'Inception',
      issued_at: 1_700_000_000,
      source: 'alexa',
    });
    expect(onPendingCommand).toHaveBeenCalledTimes(1);
    expect(onPendingCommand).toHaveBeenCalledWith(pendingCommand());
  });

  it('after a re-point, frames for the OLD server are dropped (TIZ-17)', () => {
    const onPendingCommand = vi.fn();
    openHubRelayConnection(config({ onPendingCommand }));
    socket().connect();
    openHubRelayConnection(config({ serverId: 'srv-new456', onPendingCommand }));
    socket().connect();
    socket().deliver({
      type: 'pending_command',
      command: 'play_media',
      server_id: SERVER_ID, // the server this app USED to point at
      media_id: 'media-9',
      title: 'Inception',
      issued_at: 1_700_000_000,
      source: 'alexa',
    });
    expect(onPendingCommand).not.toHaveBeenCalled();
    socket().deliver({
      type: 'pending_command',
      command: 'play_media',
      server_id: 'srv-new456',
      media_id: 'media-9',
      title: 'Inception',
      issued_at: 1_700_000_000,
      source: 'alexa',
    });
    expect(onPendingCommand).toHaveBeenCalledWith(pendingCommand({ serverId: 'srv-new456' }));
  });

  it('a throwing consumer does not kill the message handler', () => {
    const onPendingCommand = vi.fn(() => {
      throw new Error('consumer boom');
    });
    openHubRelayConnection(config({ onPendingCommand }));
    socket().connect();
    socket().deliver({
      type: 'pending_command',
      command: 'play_media',
      server_id: SERVER_ID,
      media_id: 'media-9',
      title: 'Inception',
      issued_at: 1_700_000_000,
      source: 'alexa',
    });
    socket().deliver({
      type: 'pending_command',
      command: 'play_media',
      server_id: SERVER_ID,
      media_id: 'media-11',
      title: 'Interstellar',
      issued_at: 1_700_000_000,
      source: 'alexa',
    });
    expect(onPendingCommand).toHaveBeenCalledTimes(2);
  });

  it('stays closed (no socket, no ladder) when the token provider yields nothing', () => {
    const onStatusChange = vi.fn();
    openHubRelayConnection(config({ tokenProvider: () => null, onStatusChange }));
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(onStatusChange).toHaveBeenLastCalledWith('closed');
  });

  it("M7: an explicit close delivers the terminal 'closed' status to the callback", () => {
    // Review tizen__asphp M7: closeHubRelayConnection nulled `hubConfig` BEFORE
    // setStatus('closed'), and setStatus reads hubConfig?.onStatusChange — so
    // EVERY explicit-close path dropped the lifecycle's terminal event (the
    // ladder/refusal branches fired 'closed' while the config was still live,
    // which is exactly what masked it in the pre-existing assertions). main.ts
    // uses this callback to dismiss the waiting-visible notice; a future
    // "connected to hub" indicator depends on reaching a terminal state.
    const onStatusChange = vi.fn();
    openHubRelayConnection(config({ onStatusChange }));
    socket().connect();
    expect(onStatusChange).toHaveBeenLastCalledWith('open');

    closeHubRelayConnection();
    // Full honest sequence: connecting → open → closed (the old order ended at open).
    expect(onStatusChange.mock.calls.map(([s]) => s)).toEqual(['connecting', 'open', 'closed']);

    // Idempotence: a second close has no config left and must NOT re-fire.
    closeHubRelayConnection();
    expect(onStatusChange).toHaveBeenCalledTimes(3);
  });

  it('re-asks on the ladder while a MINT is in flight — the socket opens once the token lands', async () => {
    vi.useFakeTimers();
    // The tizen token provider mints asynchronously: the first call starts the
    // mint and returns null; once the mint lands, the cached token is returned
    // synchronously. The connect path must NOT dead-end on the null.
    let minted: string | null = null;
    let resolveMint: (token: string | null) => void = () => {};
    const tokenProvider = vi.fn(() => {
      if (minted) return minted;
      void new Promise<string | null>((r) => {
        resolveMint = r;
      }).then((t) => {
        minted = t;
      });
      return null;
    });
    const canRetryToken = () => true;

    openHubRelayConnection(config({ tokenProvider, canRetryToken }));
    expect(FakeWebSocket.instances).toHaveLength(0); // null token — no socket yet

    // The mint lands; the next ladder rung presents the token and opens.
    resolveMint('tok-minted');
    await Promise.resolve(); // flush the mint's cache-write microtask
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    const s = socket();
    expect(s.protocols).toEqual(['bearer', 'tok-minted']);
  });

  it('no hub session (canRetry false): null token → closed, NO ladder, no re-asks', () => {
    vi.useFakeTimers();
    const tokenProvider = vi.fn(() => null);
    const canRetryToken = vi.fn(() => false);
    const onStatusChange = vi.fn();
    openHubRelayConnection(config({ tokenProvider, canRetryToken, onStatusChange }));
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(tokenProvider).toHaveBeenCalledTimes(1); // never re-asked
    expect(onStatusChange).toHaveBeenLastCalledWith('closed');
  });

  it('a mint that NEVER lands exhausts the capped ladder, then waits for a visible window (no 6th background attempt)', () => {
    vi.useFakeTimers();
    // Mint in flight forever: every provider call returns null (canRetry true).
    const tokenProvider = vi.fn(() => null);
    const canRetryToken = () => true;
    const onStatusChange = vi.fn();
    const source = visSource();
    openHubRelayConnection(config({ tokenProvider, canRetryToken, onStatusChange, visibilitySource: source }));
    expect(FakeWebSocket.instances).toHaveLength(0);

    // Rungs 1..5 at 1s,2s,4s,8s,16s — exactly 5 re-asks (the initial + 5).
    vi.advanceTimersByTime(1000);
    vi.advanceTimersByTime(2000);
    vi.advanceTimersByTime(4000);
    vi.advanceTimersByTime(8000);
    vi.advanceTimersByTime(16000);
    expect(tokenProvider).toHaveBeenCalledTimes(6); // 1 initial + 5 rungs

    // Ladder spent — S510: no BACKGROUND hammering, transient wait surfaced,
    // exactly one foreground listener armed (re-ask happens only on a visible edge).
    vi.advanceTimersByTime(60_000);
    expect(tokenProvider).toHaveBeenCalledTimes(6);
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(onStatusChange).toHaveBeenLastCalledWith('waiting-visible');
    expect(source.addCount).toBe(1);
  });

  it('a malformed hub URL with a valid token never throws — laddered, bounded, ends in the visible-window wait', () => {
    vi.useFakeTimers();
    // A hand-built config (bypassing resolveHubRelayConfig's boundary parse)
    // with garbage hubBaseUrl: `new URL()` inside connect throws → ladder.
    const onStatusChange = vi.fn();
    const source = visSource();
    openHubRelayConnection(
      config({ hubBaseUrl: 'not a url', tokenProvider: () => 'tok-123', onStatusChange, visibilitySource: source }),
    );
    expect(FakeWebSocket.instances).toHaveLength(0); // constructor never reached

    vi.advanceTimersByTime(1000);
    vi.advanceTimersByTime(2000);
    vi.advanceTimersByTime(4000);
    vi.advanceTimersByTime(8000);
    vi.advanceTimersByTime(16000);
    vi.advanceTimersByTime(60_000);

    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(onStatusChange).toHaveBeenLastCalledWith('waiting-visible');
    expect(getHubRelaySocket()).toBeNull();
  });

  it('does not duplicate a socket for the same server id', () => {
    openHubRelayConnection(config());
    openHubRelayConnection(config());
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('closes the OLD socket and opens a new one when the server id changes', () => {
    openHubRelayConnection(config());
    const first = socket();
    first.connect();
    openHubRelayConnection(config({ serverId: 'srv-other' }));
    expect(first.closeCalls).toBe(1);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(socket().url).toContain('/syncplay/srv-other');
  });

  // S-tizen-03 (phlix-tizen-003): the early-return dedup keyed on server id
  // ALONE, so a re-pointed hub BASE (the media-server origin fallback moves
  // when the app switches servers while the hub registration keeps its id)
  // kept the live socket dialing the ABANDONED base. The dedup now requires
  // the full dial identity: (serverId, hubBaseUrl, port override, path
  // override) — the exact inputs `buildHubRelayUrl` consumes.
  it('S-tizen-03: a re-pointed hub BASE under the same server id re-dials', () => {
    openHubRelayConnection(config());
    const first = socket();
    first.connect();
    openHubRelayConnection(config({ hubBaseUrl: 'https://hub-new.example.test' }));
    expect(first.closeCalls).toBe(1);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(socket().url).toContain('hub-new.example.test');
  });

  it('S-tizen-03: a changed relay port override under the same server id re-dials', () => {
    openHubRelayConnection(config());
    const first = socket();
    openHubRelayConnection(config({ relayPortOverride: 9443 }));
    expect(first.closeCalls).toBe(1);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(socket().url).toContain(':9443');
  });

  it('reconnects with backoff after a drop, capped at 5 attempts', () => {
    vi.useFakeTimers();
    openHubRelayConnection(config());
    const first = socket();
    first.closeCalls = 0;
    first.readyState = FakeWebSocket.CLOSED;
    first.onclose?.();

    // Rung 1 (1s): reconnect attempts 1..5 at 1s,2s,4s,8s,16s.
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    const second = socket();
    second.onclose?.();

    vi.advanceTimersByTime(2000);
    expect(FakeWebSocket.instances).toHaveLength(3);
    socket().onclose?.();

    vi.advanceTimersByTime(4000);
    expect(FakeWebSocket.instances).toHaveLength(4);
    socket().onclose?.();

    vi.advanceTimersByTime(8000);
    expect(FakeWebSocket.instances).toHaveLength(5);
    socket().onclose?.();

    vi.advanceTimersByTime(16000);
    expect(FakeWebSocket.instances).toHaveLength(6);
    socket().onclose?.();

    // Ladder spent — no further sockets, status closed.
    vi.advanceTimersByTime(32000);
    expect(FakeWebSocket.instances).toHaveLength(6);
  });

  it('re-reads the token on every reconnect attempt', () => {
    vi.useFakeTimers();
    const tokenProvider = vi.fn(() => 'tok-1');
    openHubRelayConnection(config({ tokenProvider }));
    expect(tokenProvider).toHaveBeenCalledTimes(1);
    socket().onclose?.();
    vi.advanceTimersByTime(1000);
    expect(tokenProvider).toHaveBeenCalledTimes(2);
  });

  it('closeHubRelayConnection closes the socket, stops the ladder, and clears state', () => {
    vi.useFakeTimers();
    // Open socket: close() is called and the module state is cleared.
    openHubRelayConnection(config());
    const s = socket();
    closeHubRelayConnection();
    expect(s.closeCalls).toBe(1);
    expect(getHubRelaySocket()).toBeNull();

    // Armed ladder after a drop: the timer is cleared, no reconnects happen.
    openHubRelayConnection(config());
    socket().onclose?.();
    closeHubRelayConnection();
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(2); // only the two opens
  });
});

// ── S510 — visible-window retry (T-14) ────────────────────────────────────────

describe('openHubRelayConnection — S510 visible-window retry', () => {
  /** Drive a never-landing mint to ladder exhaustion (initial + 5 rungs). */
  function exhaust(source: FakeVisibilitySource, over: Record<string, unknown> = {}) {
    const tokenProvider = vi.fn(() => null);
    const canRetryToken = () => true;
    const onStatusChange = vi.fn();
    openHubRelayConnection(config({ tokenProvider, canRetryToken, onStatusChange, visibilitySource: source, ...over }));
    for (const ms of [1000, 2000, 4000, 8000, 16000]) vi.advanceTimersByTime(ms);
    return { tokenProvider, canRetryToken, onStatusChange };
  }

  it('exhaustion arms exactly ONE foreground listener and stops background hammering', () => {
    vi.useFakeTimers();
    const source = visSource();
    const { tokenProvider, onStatusChange } = exhaust(source);
    expect(onStatusChange).toHaveBeenLastCalledWith('waiting-visible');
    expect(source.addCount).toBe(1);
    expect(source.listeners).toHaveLength(1);
    // Spending far more background time re-asks nothing — the wait is passive.
    vi.advanceTimersByTime(600_000);
    expect(tokenProvider).toHaveBeenCalledTimes(6); // still 1 initial + 5 rungs
    expect(FakeWebSocket.instances).toHaveLength(0);
  });

  it('a foreground edge re-asks once and opens when the token finally lands', () => {
    vi.useFakeTimers();
    let foreground = false;
    const source = visSource();
    const tokenProvider = vi.fn(() => (foreground ? 'tok-live' : null));
    const onStatusChange = vi.fn();
    openHubRelayConnection(config({ tokenProvider, canRetryToken: () => true, onStatusChange, visibilitySource: source }));
    for (const ms of [1000, 2000, 4000, 8000, 16000]) vi.advanceTimersByTime(ms);
    expect(onStatusChange).toHaveBeenLastCalledWith('waiting-visible');

    foreground = true;
    source.becomeVisible();
    expect(tokenProvider).toHaveBeenCalledTimes(7); // +1 re-ask on the visible edge
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(source.removeCount).toBe(1); // the listener is released as it fires
    socket().connect();
    expect(onStatusChange).toHaveBeenLastCalledWith('open');
  });

  it('a visibilitychange while still hidden does NOT re-ask', () => {
    vi.useFakeTimers();
    const source = visSource();
    const { tokenProvider } = exhaust(source);
    const before = tokenProvider.mock.calls.length;
    source.visibilityState = 'hidden';
    for (const l of [...source.listeners]) l(); // fire the event with state still hidden
    expect(tokenProvider).toHaveBeenCalledTimes(before);
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(source.removeCount).toBe(0); // still waiting
  });

  it('a visible re-ask that still cannot connect re-arms ONE bounded wait (no infinite loop)', () => {
    vi.useFakeTimers();
    const source = visSource();
    exhaust(source); // waiting-visible, addCount 1
    source.becomeVisible(); // re-ask → token still null → schedules a fresh bounded ladder
    for (const ms of [1000, 2000, 4000, 8000, 16000]) vi.advanceTimersByTime(ms);
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(source.addCount).toBe(2); // armed a second single listener
    expect(source.listeners).toHaveLength(1); // the first was removed → never two live
    expect(source.removeCount).toBe(1);
  });

  it('closing during the wait releases the listener; a later foreground never resurrects it', () => {
    vi.useFakeTimers();
    const source = visSource();
    const { tokenProvider } = exhaust(source);
    closeHubRelayConnection();
    expect(source.removeCount).toBe(1);
    const before = tokenProvider.mock.calls.length;
    source.becomeVisible();
    expect(tokenProvider).toHaveBeenCalledTimes(before); // no resurrection after close
  });

  it('a fresh open supersedes a dormant wait (listener released)', () => {
    vi.useFakeTimers();
    const source = visSource();
    exhaust(source);
    openHubRelayConnection(config({ visibilitySource: source })); // hubWs null → proceeds
    expect(source.removeCount).toBe(1);
  });

  it("visibilitySource:null opts out → exhaustion is the classic silent 'closed'", () => {
    vi.useFakeTimers();
    const source = visSource(); // unused — proving null wins over the default
    const { onStatusChange } = exhaust(source, { visibilitySource: null });
    expect(onStatusChange).toHaveBeenLastCalledWith('closed');
    expect(source.addCount).toBe(0);
  });
});

// ── S-tizen-08 / phlix-tizen-008 — the online edge of the dormant wait ────────

describe('openHubRelayConnection — S510 online edge (phlix-tizen-008)', () => {
  /** Exhaust the bounded ladder against faked visibility AND online sources. */
  function exhaustBoth(source: FakeVisibilitySource, online: FakeOnlineSource, over: Record<string, unknown> = {}) {
    const tokenProvider = vi.fn(() => null);
    const canRetryToken = () => true;
    const onStatusChange = vi.fn();
    openHubRelayConnection(config({ tokenProvider, canRetryToken, onStatusChange, visibilitySource: source, onlineSource: online, ...over }));
    for (const ms of [1000, 2000, 4000, 8000, 16000]) vi.advanceTimersByTime(ms);
    return { tokenProvider, canRetryToken, onStatusChange };
  }

  it('exhaustion arms the online edge once alongside the foreground edge', () => {
    vi.useFakeTimers();
    const source = visSource();
    const online = onlineSource();
    const { tokenProvider, onStatusChange } = exhaustBoth(source, online);
    expect(onStatusChange).toHaveBeenLastCalledWith('waiting-visible');
    expect(source.addCount).toBe(1);
    expect(online.addCount).toBe(1); // phlix-tizen-008: the network edge rides the same wait
    expect(source.listeners).toHaveLength(1);
    expect(online.listeners).toHaveLength(1);
    vi.advanceTimersByTime(600_000); // still passive — no edge, no re-ask
    expect(tokenProvider).toHaveBeenCalledTimes(6);
    expect(FakeWebSocket.instances).toHaveLength(0);
  });

  it('an online edge while the panel is foreground re-asks once and releases BOTH listeners', () => {
    vi.useFakeTimers();
    let foreground = false;
    const source = visSource({ visibilityState: 'visible' }); // never dispatches a visibilitychange
    const online = onlineSource();
    const tokenProvider = vi.fn(() => (foreground ? 'tok-live' : null));
    const onStatusChange = vi.fn();
    openHubRelayConnection(config({ tokenProvider, canRetryToken: () => true, onStatusChange, visibilitySource: source, onlineSource: online }));
    for (const ms of [1000, 2000, 4000, 8000, 16000]) vi.advanceTimersByTime(ms);
    expect(onStatusChange).toHaveBeenLastCalledWith('waiting-visible');

    foreground = true;
    online.goOnline(); // the TV stayed awake — only the network edge fires
    expect(tokenProvider).toHaveBeenCalledTimes(7); // +1 re-ask on the online edge
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(online.removeCount).toBe(1);
    expect(source.removeCount).toBe(1); // both edges discharged together
  });

  it('an online edge while the panel is hidden keeps waiting; the visible edge still re-asks', () => {
    vi.useFakeTimers();
    const source = visSource(); // hidden
    const online = onlineSource();
    const { tokenProvider } = exhaustBoth(source, online);
    const before = tokenProvider.mock.calls.length;
    online.goOnline(); // network is back but nobody is watching the screen
    expect(tokenProvider).toHaveBeenCalledTimes(before);
    expect(online.removeCount).toBe(0);
    expect(FakeWebSocket.instances).toHaveLength(0);
    source.becomeVisible(); // the panel finally wakes — re-ask as ever
    expect(tokenProvider).toHaveBeenCalledTimes(before + 1);
  });

  it('onlineSource:null disables only the online edge — the foreground wait still discharges', () => {
    vi.useFakeTimers();
    const source = visSource();
    const { tokenProvider } = exhaustBoth(source, null as unknown as FakeOnlineSource, { onlineSource: null });
    expect(source.addCount).toBe(1); // the visibility edge is armed regardless
    source.becomeVisible();
    expect(tokenProvider).toHaveBeenCalledTimes(7); // +1 re-ask via the classic edge
  });

  it('a spent re-ask re-arms exactly ONE online listener (pairing census)', () => {
    vi.useFakeTimers();
    const source = visSource();
    const online = onlineSource();
    exhaustBoth(source, online); // addCount 1/1
    source.becomeVisible(); // discharge via the visible edge → both released
    expect(online.removeCount).toBe(1);
    for (const ms of [1000, 2000, 4000, 8000, 16000]) vi.advanceTimersByTime(ms); // second ladder spent
    expect(online.addCount).toBe(2); // armed a second single listener
    expect(online.listeners).toHaveLength(1); // never two live
    expect(online.removeCount).toBe(1);
  });

  it('closing during the wait releases BOTH edges; a later online event resurrects nothing', () => {
    vi.useFakeTimers();
    const source = visSource({ visibilityState: 'visible' });
    const online = onlineSource();
    const { tokenProvider } = exhaustBoth(source, online);
    closeHubRelayConnection();
    expect(source.removeCount).toBe(1);
    expect(online.removeCount).toBe(1);
    const before = tokenProvider.mock.calls.length;
    online.goOnline();
    expect(tokenProvider).toHaveBeenCalledTimes(before);
    expect(FakeWebSocket.instances).toHaveLength(0);
  });
});

// ── S-tizen-08 / phlix-tizen-012 — hubRelay standby-liveness revalidation ─────

describe('phlix-tizen-012 — hubRelay standby-liveness revalidation', () => {
  /** Open a real (fake) relay socket with BOTH edge sources faked. */
  function openWatched(over: Record<string, unknown> = {}) {
    const source = visSource();
    const online = onlineSource();
    const onStatusChange = vi.fn();
    const cfg = config({ visibilitySource: source, onlineSource: online, onStatusChange, ...over });
    openHubRelayConnection(cfg);
    return { source, online, onStatusChange, onPendingCommand: cfg.onPendingCommand };
  }

  it('an open socket arms one listener on each edge', () => {
    vi.useFakeTimers();
    const { source, online } = openWatched();
    socket().connect();
    expect(source.listeners).toHaveLength(1); // liveness watch, foreground half
    expect(online.listeners).toHaveLength(1); // liveness watch, online half
  });

  it('a real hidden→visible edge over a 91s silent socket force-closes into the ladder', () => {
    vi.useFakeTimers();
    const { source, onStatusChange } = openWatched();
    socket().connect();
    vi.advanceTimersByTime(91_000); // past the hub reap-window threshold
    source.visibilityState = 'hidden';
    for (const l of [...source.listeners]) l(); // a hidden beat — not an edge yet
    expect(socket().closeCalls).toBe(0);
    source.becomeVisible();
    expect(socket().closeCalls).toBe(1); // the stale-open survivor is forced down
    socket().onclose?.(); // the real stack fires close — the capped ladder takes over
    expect(onStatusChange).toHaveBeenLastCalledWith('reconnecting');
  });

  it('a recently-answered socket survives the return edge', () => {
    vi.useFakeTimers();
    const { source } = openWatched();
    socket().connect();
    vi.advanceTimersByTime(60_000);
    socket().deliverRaw('{not json'); // ANY bytes re-stamp — malformed included
    vi.advanceTimersByTime(30_000); // 30s since the stamp — inside the threshold
    source.visibilityState = 'hidden';
    for (const l of [...source.listeners]) l();
    source.becomeVisible();
    expect(socket().closeCalls).toBe(0); // silence was inconclusive; the link talked
  });

  it('the online edge alone force-closes a stale-open socket (no visibility dance)', () => {
    vi.useFakeTimers();
    const { online } = openWatched();
    socket().connect();
    vi.advanceTimersByTime(91_000);
    online.goOnline();
    expect(socket().closeCalls).toBe(1);
  });

  it('the watch dies with the socket — no listeners outlive onclose', () => {
    vi.useFakeTimers();
    const { source, online } = openWatched();
    socket().connect();
    socket().onclose?.();
    expect(source.listeners).toHaveLength(0);
    expect(online.listeners).toHaveLength(0);
  });

  it('healthy traffic defers the check: a consumed command re-stamps the link', () => {
    vi.useFakeTimers();
    const { source, onPendingCommand } = openWatched();
    socket().connect();
    vi.advanceTimersByTime(61_000);
    // The hub writes the SNAKE_CASE PendingCommandDispatcher frame on the wire.
    socket().deliver({
      type: 'pending_command',
      command: 'play_media',
      server_id: SERVER_ID,
      media_id: 'media-9',
      title: 'Inception',
      issued_at: 1_700_000_000,
      source: 'alexa',
    }); // a live command lands and is consumed
    vi.advanceTimersByTime(30_000); // 91s total but only 30s since the stamp
    source.visibilityState = 'hidden';
    for (const l of [...source.listeners]) l();
    source.becomeVisible();
    expect(onPendingCommand).toHaveBeenCalledTimes(1);
    expect(socket().closeCalls).toBe(0);
  });
});

// ── M-TIZEN-06 — bearer transport TLS gate at the connect boundary ────────────

describe('M-TIZEN-06 — the connect path never rides a bearer plaintext', () => {
  it('plaintext base, no hatch: refuses BEFORE the mint — no socket, no token, no ladder, no wait', () => {
    vi.useFakeTimers();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const tokenProvider = vi.fn(() => 'tok-123');
    const canRetryToken = vi.fn(() => true); // a hub session EXISTS — the gate must still refuse first
    const onStatusChange = vi.fn();
    const source = visSource();
    openHubRelayConnection(
      config({ hubBaseUrl: 'http://hub.example.test', tokenProvider, canRetryToken, onStatusChange, visibilitySource: source }),
    );
    // Fail LOUD with an actionable, non-secret-bearing error naming the fix.
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const logged = String(errorSpy.mock.calls[0][0]);
    expect(logged).toContain('relay dial to http://hub.example.test refused');
    expect(logged).toContain('wss:// is mandatory');
    expect(logged).toContain(HUB_RELAY_INSECURE_DEV_HATCH_ENV);
    // Bearer custody: the refusal precedes every credential touch — the S2a
    // mint (hub JWT in Authorization) and the relay dial are both never started.
    expect(tokenProvider).not.toHaveBeenCalled();
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(onStatusChange).toHaveBeenLastCalledWith('closed');
    // A POLICY refusal is terminal, not transient: spending the whole ladder
    // budget (and the visible-window patience) produces no further attempts.
    vi.advanceTimersByTime(600_000);
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(tokenProvider).not.toHaveBeenCalled();
    expect(source.addCount).toBe(0); // no S510 foreground wait armed either
  });

  it('dev hatch ON (env=1): dials ws:// and DISCLOSES on every attempt — never silently', () => {
    vi.stubEnv(HUB_RELAY_INSECURE_DEV_HATCH_ENV, '1');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error');
    openHubRelayConnection(config({ hubBaseUrl: 'http://hub.example.test' }));
    const s = socket();
    expect(s.url).toBe(`ws://hub.example.test:${HUB_SYNC_PLAY_PORT}/syncplay/${SERVER_ID}`);
    expect(s.protocols).toEqual(['bearer', 'tok-123']);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0][0])).toContain('INSECURE DEV HATCH');
    expect(String(warnSpy.mock.calls[0][0])).toContain(HUB_RELAY_INSECURE_DEV_HATCH_ENV);
    expect(errorSpy).not.toHaveBeenCalled(); // hatch-on is a disclosure, not a refusal
  });

  it('a second dial attempt re-discloses (warning is per-attempt, not one-shot)', () => {
    vi.useFakeTimers();
    vi.stubEnv(HUB_RELAY_INSECURE_DEV_HATCH_ENV, '1');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    openHubRelayConnection(config({ hubBaseUrl: 'http://hub.example.test' }));
    socket().onclose?.(); // drop → the ladder re-dials on rung 1
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  it('https base: dials wss:// quietly — the default law needs no hatch noise', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    openHubRelayConnection(config({ hubBaseUrl: 'https://hub.example.test' }));
    expect(socket().url).toBe(`wss://hub.example.test:${HUB_SYNC_PLAY_PORT}/syncplay/${SERVER_ID}`);
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});

// ── m11 (review) — the shared ladder jitter ──────────────────────────────────

describe('jitteredReconnectDelayMs', () => {
  it('lands exactly on the documented ceiling when random() is maximal', () => {
    // Ceiling law: a rung is NEVER later than base × 2^attempts. The law
    // tests in this file advance by exactly [1000,2000,4000,8000,16000];
    // this pin proves the ceiling side of the spread is attainable, so
    // advancing the ceiling always fires the rung.
    expect(jitteredReconnectDelayMs(1000, 0, () => 1)).toBe(1000);
    expect(jitteredReconnectDelayMs(1000, 3, () => 1)).toBe(8000);
  });

  it('spreads at least 15% below the ceiling when random() is minimal', () => {
    expect(jitteredReconnectDelayMs(1000, 0, () => 0)).toBe(850);
    expect(jitteredReconnectDelayMs(1000, 4, () => 0)).toBe(13600);
  });

  it('stays inside [0.85 × ceiling, ceiling] across the ladder with real Math.random', () => {
    // The herd-decorrelation band — tight enough to keep the documented
    // ceiling, wide enough that 100 TVs post-blip don't share a tick.
    for (let attempts = 0; attempts < 5; attempts += 1) {
      const ceiling = 1000 * 2 ** attempts;
      for (let i = 0; i < 50; i += 1) {
        const delay = jitteredReconnectDelayMs(1000, attempts);
        expect(delay).toBeGreaterThanOrEqual(ceiling * 0.85);
        expect(delay).toBeLessThanOrEqual(ceiling);
      }
    }
  });
});

// ── S-tizen-017 (findings phlix-tizen-051/052) — one shared typed-env helper ─

describe('S-tizen-017 — the ambient-source probes are cast-free and shared', () => {
  const relaySource = readFileSync(resolve(__dirname, '../../src/api/hubRelay.ts'), 'utf8');
  const probeSource = readFileSync(resolve(__dirname, '../../src/envProbes.ts'), 'utf8');

  it('hubRelay.ts carries ZERO double-hop casts', () => {
    expect(relaySource.match(/ as unknown as /g) ?? []).toEqual([]);
  });

  it('both resolvers delegate to the ONE shared helper', () => {
    expect(relaySource).toContain("from '../envProbes'");
    expect(relaySource).toContain('return probeVisibilityDocument();');
    expect(relaySource).toContain('return probeOnlineWindow();');
    // The per-module `typeof` + cast idiom is gone from this file: the four
    // global probes now share one compiler-checked seam.
    expect(relaySource).not.toMatch(/typeof document !== 'undefined' \? \(document/);
    expect(relaySource).not.toMatch(/typeof window !== 'undefined' \? \(window/);
  });

  it('the helper itself is cast-free and returns the real globals', () => {
    expect(probeSource.match(/ as unknown as /g) ?? []).toEqual([]);
    // Each probe is a plain ternary over the typeof guard — the global is
    // RETURNED, never laundered through a cast.
    expect(probeSource).toMatch(/typeof document !== 'undefined' \? document : null/);
    expect(probeSource).toMatch(/typeof window !== 'undefined' \? window : null/);
  });
});