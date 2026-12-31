/**
 * Hub relay pending-command consumer (S298, tizen half).
 *
 * The ONLY Phlix surface that can receive "Alexa, play X" is the hub's SyncPlay
 * relay WebSocket (`wss://<hub>:8804/syncplay/{server_id}` — TLS by law; the
 * plaintext form exists only behind the build-time dev hatch named below).
 * This module is the
 * Tizen TV's consumer. It is a faithful port of the proven `@phlix/ui` v0.99.0+
 * consumer (`src/api/hubRelay.ts` in phlix-ui, S298 ui half) adapted to the
 * Tizen boot glue. Port ledger + mirror-lag duties (M-TIZEN-08):
 * `docs/ui-port-divergence.md`.
 *
 * - **URL** — `wss://<hub-host>:8804/syncplay/<server_id>` (the path the
 *   relay's `onWebSocketConnect()` parses the server id from). M-TIZEN-06:
 *   a bearer-carrying relay dial MUST be TLS — an `https:` hub base is the
 *   default-law requirement, and a plaintext base is refused loudly before
 *   anything (token mint included) rides the wire. The only plaintext path
 *   is the honestly-named build-time dev hatch
 *   {@link HUB_RELAY_INSECURE_DEV_HATCH_ENV}, documented README-insecure-only,
 *   and every dial through it warns on the console.
 * - **Token carrier** — the `Sec-WebSocket-Protocol: bearer, <token>`
 *   subprotocol. The relay accepts `Authorization: Bearer` OR the bearer
 *   subprotocol (S237); a browser/TV WebSocket cannot set request headers, so
 *   the subprotocol is the ONLY carrier a Tizen webview can present.
 *   Query-string tokens are refused by design — this module never puts one
 *   there. The relay echoes the negotiated protocol back (S355), which strict
 *   clients require to complete the handshake.
 * - **Relay token source** — the hub's S2a mint endpoint
 *   (`POST /api/v1/me/servers/{server_id}/relay-token`, hub user JWT in the
 *   `Authorization` header). Tizen has no hub-mode UI yet, so the boot glue
 *   resolves the hub context (hub URL, server id, hub access token) from the
 *   app's persisted/env config — see {@link resolveHubRelayConfig}; without a
 *   hub session nothing opens (the honest "no open app" state, mirroring the
 *   roku client's direct-mode behavior).
 * - **Vocabulary** — the relay's own JSON frames (`group_join`, `playback_*`,
 *   `room_state`, `pending_command`, …). ONLY `pending_command` /
 *   `play_media` is consumed here (S93's frame, dispatched by
 *   `PendingCommandDispatcher`); everything else is ignored. The frame is
 *   parsed at this boundary (parse-don't-validate): a typed command comes out,
 *   garbage yields `null` and is dropped.
 * - **Lifecycle** — the socket opens WHENEVER the app is open, not inside a
 *   room join. The hub's `deliverToUser()` deliberately matches on
 *   (user, server) at connect time and does NOT require room membership — the
 *   primary case is a user with no room. Reconnects re-read the token every
 *   attempt because relay tokens expire (1h default); the ladder is capped and
 *   self-terminating.
 *
 * - **Visible-window retry (S510 / T-14)** — when the capped ladder is spent the
 *   module STOPS background hammering entirely (no timer left armed) and instead
 *   awaits an edge back into activity: on the next `visibilitychange` where the
 *   page becomes `visible` it re-asks once — and since phlix-tizen-008 so does a
 *   network `online` edge while the page already reports `visible` (a TV held
 *   foreground across a router restart never sees a visibility edge) — bounded
 *   again by the same capped ladder (so a wedged mint can never spin an
 *   unbounded loop). During that dormant wait it surfaces the transient
 *   `'waiting-visible'` status for a non-blocking indicator — never a modal. An
 *   explicit `visibilitySource: null` (no DOM, e.g. a headless host) preserves
 *   the old silent-`'closed'` give-up; `onlineSource: null` disables only the
 *   online edge.
 *
 * The module holds its connection in module-level state, mirroring
 * `src/api/syncplay.ts` and the ui's `hubRelay.ts`, so the app boots it once
 * via `openHubRelayConnection()` and the store/player react to delivered
 * commands.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license MIT
 */

/** The hub relay's SyncPlay WebSocket port (SyncPlayRelayWorker::DEFAULT_PORT). */
import { parsePathOverride, parsePortOverride } from '../endpointOverrides';
import { isPlaintextCredentialBase } from '../resolveConfig';
import { probeOnlineWindow, probeVisibilityDocument } from '../envProbes';

export const HUB_SYNC_PLAY_PORT = 8804;

/** Default relay-lane mount path; `phlix.relayPath` replaces it (M-TIZEN-07). */
export const SYNC_PLAY_WS_PATH = '/syncplay';

/**
 * Connection states surfaced via `onStatusChange`.
 *
 * `'waiting-visible'` (S510) is the dormant state reached when the capped
 * reconnect ladder is spent: no background attempt is armed, and the next
 * foreground edge (`visibilitychange` → `visible`) re-asks once under the same
 * bounded ladder. Since phlix-tizen-008 the network-recovery (`online`) edge
 * discharges the wait too — but only while the page reports `'visible'` (a
 * backgrounded panel stays paused; recovery must not wake a socket nobody can
 * see). Treat it as "paused, will resume when you look again".
 */
export type HubRelayStatus = 'connecting' | 'open' | 'reconnecting' | 'closed' | 'waiting-visible';

/**
 * The minimal `document` surface the S510 visible-window retry listens on.
 *
 * Structural (not `Document`) so a unit test can hand in a fake emitter with a
 * settable `visibilityState` and a `dispatch()` — the same fake-injection
 * doctrine as {@link installRemoteKeyRegistration}'s `tizenLike`.
 */
export interface HubRelayVisibilitySource {
  readonly visibilityState: string;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

/**
 * phlix-tizen-008 — the minimal `window` surface the S510 spent-ladder wait and
 * the phlix-tizen-012 liveness watch listen on for network recovery. A TV that
 * never sleeps still loses its route when a router restarts, and that edge is
 * `online`, not `visibilitychange`. Structural (not `Window`) for the same
 * fake-injection doctrine as {@link HubRelayVisibilitySource}.
 */
export interface HubRelayOnlineSource {
  addEventListener(type: 'online', listener: () => void): void;
  removeEventListener(type: 'online', listener: () => void): void;
}

/**
 * One delivered `pending_command` / `play_media` frame (S93's shape, emitted by
 * the hub's `PendingCommandDispatcher`). All fields are already coerced and
 * validated at the parse boundary; `issuedAt` is Unix seconds.
 */
export interface PendingPlayMediaCommand {
  type: 'pending_command';
  command: 'play_media';
  /** Hub server id the media id belongs to (the socket is bound to it). */
  serverId: string;
  /** Media item id to start playing. */
  mediaId: string;
  /** Human-readable title ("Alexa, play X" → X). */
  title: string;
  /** Unix seconds — when the hub dispatched the frame. phlix-tizen-046: the
   *  parser REJECTS a frame whose `issued_at` is absent or non-finite, so a
   *  command reaching any consumer always carries a real stamp for the TIZ-17
   *  staleness gate to judge. */
  issuedAt: number;
  /** Frame origin, e.g. `alexa`. */
  source: string;
}

export interface HubRelayConfig {
  /** M-TIZEN-07: validated `phlix.relayPort` replacement for the :8804 listen
   *  port, or null (default). Parsed once at the config boundary. */
  relayPortOverride?: number | null;
  /** M-TIZEN-07: validated `phlix.relayPath` replacement for `/syncplay`,
   *  or null (default). */
  relayPathOverride?: string | null;
  /** Server the hub relay socket is bound to (the `/syncplay/{server_id}` path
   *  AND the token's server scope). The media ids in delivered commands belong
   *  to this server. */
  serverId: string;
  /**
   * Returns the hub relay token to present on this (re)connect attempt.
   *
   * Re-read on EVERY attempt because relay tokens are short-lived (1h default);
   * a stale module-level token would fail validation the moment it expires.
   * Returning `null` keeps the socket closed.
   *
   * Tizen extension (`canRetry`): the tizen token provider MINTS asynchronously
   * (S2a HTTP round trip), so its first call after a mint starts returns
   * `null` while the mint is in flight. `canRetry()` distinguishes "nothing to
   * present, but a later attempt may succeed" (mint pending / re-mintable)
   * from "no hub session at all" (no access token — stay closed, no ladder).
   */
  tokenProvider: () => string | null;
  /** Tizen extension — see {@link HubRelayConfig.tokenProvider}. */
  canRetryToken?: () => boolean;
  /**
   * S510 — the visibility source for the visible-window retry, defaulted to the
   * global `document`. Pass a fake in tests; pass `null` to opt out entirely
   * (a headless host with no page-visibility signal) and get the classic
   * silent-`'closed'` give-up when the ladder is spent.
   */
  visibilitySource?: HubRelayVisibilitySource | null;
  /**
   * phlix-tizen-008 — the network-recovery source listened on alongside the
   * S510 foreground wait and the phlix-tizen-012 liveness watch, defaulted to
   * the global `window`. Pass a fake in tests; pass `null` to disable the
   * `online` edge only. Note the precedence: an explicit `visibilitySource:
   * null` still opts the WHOLE wait out (classic silent-`'closed'` give-up —
   * no online arm on a host that has opted out of page-visibility entirely);
   * this field only supplements a wait that is live.
   */
  onlineSource?: HubRelayOnlineSource | null;
  /**
   * Hub base origin — MUST be `https:` for a live relay dial (M-TIZEN-06: the
   * bearer subprotocol must not ride plaintext; a plaintext base is refused
   * at connect with a named, actionable error, and only the build-time dev
   * hatch {@link HUB_RELAY_INSECURE_DEV_HATCH_ENV} permits the `ws:` shape).
   * The relay listens on port 8804 regardless of this origin's own port.
   * Tizen has no same-origin layout (the app runs from `file://`), so the
   * boot glue ALWAYS supplies this — see {@link resolveHubRelayConfig}.
   */
  hubBaseUrl: string;
  /** Called once per delivered `pending_command` / `play_media` frame. */
  onPendingCommand: (command: PendingPlayMediaCommand) => void;
  /** Optional lifecycle visibility (e.g. a "connected to hub" indicator). */
  onStatusChange?: (status: HubRelayStatus) => void;
}

/** Maximum reconnect attempts before giving up (mirrors the SyncPlay socket). */
const MAX_RECONNECT_ATTEMPTS = 5;

/** Base delay in ms for the exponential backoff ladder. */
const RECONNECT_BASE_DELAY_MS = 1000;

/**
 * phlix-tizen-012 — the standby-liveness threshold for the relay socket, tied to
 * the hub's OWN reap window: `SyncPlayRelayWorker` sets
 * `LIVENESS_REAP_AFTER_SILENCE_SECONDS = 90` (any inbound frame refreshes the
 * budget; beyond it the hub closes 1013). The hub's keepalives are RFC 6455
 * ping frames (M-HUB-18, every 30s) whose pongs the webview answers INSIDE the
 * socket layer — JavaScript never sees them, so an open-yet-dead-after-
 * power-cycle socket is indistinguishable from a healthy idle one from frame
 * traffic alone. Consequence, framed honestly: silence is treated as
 * PROOF-OF-LIFE only (bytes stamp the clock; nothing else does), and the
 * staleness check runs exclusively on a resume edge (hidden→visible, or
 * `online`). A socket idle past this window on such an edge is force-closed so
 * the normal capped ladder re-dials — for a healthy-but-idle no-room consumer
 * that is a BOUNDED RE-DIAL (cost: one fresh dial ± one mint POST), not death
 * detection. What it caps is the dead-open exposure: a relay killed by the hub
 * reboot is never noticed later than the next resume edge after the window.
 */
const HUB_RELAY_LIVENESS_SILENCE_MS = 90_000;

/**
 * m11 (review) — one bounded rung of a reconnect ladder, de-synchronised.
 *
 * A pure power-of-two ladder makes every disconnected client on the same
 * firmware wake on identical tick boundaries — a deterministic micro-herd on
 * the first retry after any hub blip. Spreading each rung over
 * `[0.85 × ceiling, ceiling]` keeps the documented ceiling law intact (a rung
 * is NEVER later than `base × 2^attempts`, which is what the law tests
 * advance-by) while decorrelating clients. The injection seam defaults to
 * `Math.random` so tests can pin the extremes deterministically.
 */
export function jitteredReconnectDelayMs(
  baseMs: number,
  attempts: number,
  random: () => number = Math.random,
): number {
  const ceiling = baseMs * 2 ** attempts;
  return ceiling * (0.85 + random() * 0.15);
}

/**
 * Coerce one raw relay frame into a typed play-media command.
 *
 * The parse boundary: the hub's `PendingCommandDispatcher` emits
 * `{type:'pending_command', command:'play_media', server_id, media_id, title,
 * issued_at, source}` — this validates that shape and coerces numbers at the
 * edge; anything else (unknown frame types, malformed bodies) returns `null`
 * and is dropped. phlix-tizen-046: `issued_at` is REQUIRED finite — a frame
 * omitting the stamp (or carrying a non-number / non-finite one) is refused
 * here like any other malformed body. The old default stamped an absent
 * `issued_at` with "now", which handed any relay that stripped the field
 * permanent freshness and silently disarmed the TIZ-17 staleness gate that
 * reads the stamp downstream (`syncplayDispatch.isPendingCommandStale`);
 * fail-closed on the omission is the gate's whole point. Exported for tests
 * and for consumers that want to parse a frame without opening a socket.
 */
export function parsePendingCommandFrame(raw: unknown): PendingPlayMediaCommand | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const frame = raw as Record<string, unknown>;
  if (frame.type !== 'pending_command' || frame.command !== 'play_media') return null;
  if (typeof frame.server_id !== 'string' || frame.server_id === '') return null;
  if (typeof frame.media_id !== 'string' || frame.media_id === '') return null;
  if (typeof frame.title !== 'string' || frame.title === '') return null;
  // phlix-tizen-046 — fail CLOSED: an un-stamped frame proves nothing about
  // its own freshness, exactly like an old one. Absent / non-number /
  // non-finite `issued_at` is refused at this boundary instead of being
  // defaulted to "now" (which walked it straight past the TIZ-17 gate).
  const issuedAt = frame.issued_at;
  if (typeof issuedAt !== 'number' || !Number.isFinite(issuedAt)) return null;
  return {
    type: 'pending_command',
    command: 'play_media',
    serverId: frame.server_id,
    mediaId: frame.media_id,
    title: frame.title,
    issuedAt,
    source: typeof frame.source === 'string' ? frame.source : 'unknown',
  };
}

/**
 * M-TIZEN-06 — the ONLY way a relay dial may ever use plaintext `ws://`.
 *
 * A build-time env flag (the repo's default-off flag convention, same shape as
 * `VITE_PHLIX_TV_ADMIN`), honest in its name: it exists for LOCAL TESTING of
 * the hub relay against a plain-http dev hub, and it ships the relay bearer
 * token UNENCRYPTED to anyone on the LAN. Never enable it in a release build.
 * README documents it as insecure-dev-only.
 */
export const HUB_RELAY_INSECURE_DEV_HATCH_ENV = 'VITE_PHLIX_DEV_ALLOW_INSECURE_RELAY';

/** True only when the dev hatch is explicitly set to `'1'` at build time. */
export function insecureRelayHatchEnabled(): boolean {
  return import.meta.env[HUB_RELAY_INSECURE_DEV_HATCH_ENV] === '1';
}

/**
 * Thrown by {@link buildHubRelayUrl} when a bearer relay dial would silently
 * downgrade to plaintext. Named so the connect path can distinguish a POLICY
 * refusal (terminal, actionable) from a transient failure (laddered).
 */
export class HubRelayInsecureTransportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HubRelayInsecureTransportError';
  }
}

/**
 * Build the relay URL: `wss://<host>:8804/syncplay/<server_id>`.
 *
 * The port is the relay's own 8804, never the origin's. The scheme follows
 * `hubBaseUrl` — but ONLY upward: `https:` → `wss:` is the bearer-transport
 * law (M-TIZEN-06: a `['bearer', token]` subprotocol presented over plaintext
 * is a LAN-wide credential broadcast and an open pending_command injection
 * surface, so a non-https base THROWS {@link HubRelayInsecureTransportError}
 * instead of silently dialing `ws://`). Plaintext `ws:` emerges only through
 * the explicitly-built dev hatch {@link HUB_RELAY_INSECURE_DEV_HATCH_ENV}.
 * An unparsable base throws the `URL` constructor's `TypeError` (the connect
 * path ladders that — pre-existing malformed-config behavior).
 *
 * `allowInsecure` defaults to the build-env hatch read and is injectable for
 * tests. Exported for tests.
 */
export function buildHubRelayUrl(
  hubBaseUrl: string,
  serverId: string,
  allowInsecure: boolean = insecureRelayHatchEnabled(),
  portOverride: number | null = null,
  pathOverride: string | null = null,
): string {
  const url = new URL(hubBaseUrl);
  const secure = url.protocol === 'https:';
  if (!secure && !allowInsecure) {
    throw new HubRelayInsecureTransportError(
      `relay dial to ${url.origin} refused: the hub relay presents a bearer ` +
        `credential, so wss:// is mandatory and a plaintext base would expose the ` +
        `relay token (and accept forged pending_command frames) on the local network. ` +
        `Configure an https:// hub URL; for LOCAL TESTING ONLY you may build with ` +
        `${HUB_RELAY_INSECURE_DEV_HATCH_ENV}=1, which ships the relay over ` +
        `unencrypted ws:// and is never release-safe.`,
    );
  }
  const scheme = secure ? 'wss:' : 'ws:';
  // M-TIZEN-07: operator overrides (validated at the config boundary —
  // Law 2: numbers/strings in here are already trusted; null = default).
  const port = portOverride ?? HUB_SYNC_PLAY_PORT;
  const path = pathOverride ?? SYNC_PLAY_WS_PATH;
  return `${scheme}//${url.hostname}:${port}${path}/${encodeURIComponent(serverId)}`;
}

// ── relay-token minting (hub S2a endpoint) ───────────────────────────────────

export interface MintedRelayToken {
  /** Plaintext relay token (returned exactly once at mint time). */
  token: string;
  /** Unix seconds when the token expires. */
  expiresAt: number;
}

/**
 * Mint a per-user, server-scoped relay token from the hub (S2a).
 *
 * `POST {hubBaseUrl}/api/v1/me/servers/{serverId}/relay-token` with the hub
 * access JWT in the `Authorization` header. Returns `null` on any failure
 * (non-2xx, network error, malformed body) — the caller degrades to "socket
 * stays closed" rather than presenting a bad credential.
 *
 * RT-057 (review tizen__secnet #3): the mint carries the hub ACCESS JWT — a
 * full account credential — so the M-TIZEN-06 TLS law applies to THIS request
 * too, not just the relay dial it feeds. The dial layer's refusal of a
 * plaintext base runs later than the provider may already have minted, so the
 * mint guards its own edge: a plaintext http: hub base THROWS
 * {@link HubRelayInsecureTransportError} (never `null` — this is a policy
 * refusal, not a transient fault) before one byte leaves the device, unless
 * the same explicitly-injected dev allowance the dial honors is passed.
 * `resolveHubRelayConfig`'s server-origin fallback can hand this function an
 * http: base on a LAN server; the guard makes that combination loud instead
 * of quietly credential-bearing. The provider's rejection arm already
 * degrades a throwing mint to `null` (socket stays closed, ladder re-asks),
 * so production behavior for the poisoned-config case is unchanged apart
 * from the JWT never crossing plaintext.
 */
export async function mintHubRelayToken(
  hubBaseUrl: string,
  serverId: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
  allowInsecure: boolean = insecureRelayHatchEnabled(),
): Promise<MintedRelayToken | null> {
  if (!allowInsecure && isPlaintextCredentialBase(hubBaseUrl)) {
    throw new HubRelayInsecureTransportError(
      `relay-token mint to ${hubBaseUrl} refused: the mint POSTs the hub access ` +
        `JWT in the Authorization header, so a plaintext http: hub base would ` +
        `broadcast the account credential on the local network. Configure an ` +
        `https:// hub URL; for LOCAL TESTING ONLY you may build with ` +
        `${HUB_RELAY_INSECURE_DEV_HATCH_ENV}=1, which mints (and dials) over ` +
        `unencrypted http/ws and is never release-safe.`,
    );
  }
  let response: Response;
  try {
    response = await fetchImpl(`${hubBaseUrl.replace(/\/+$/, '')}/api/v1/me/servers/${encodeURIComponent(serverId)}/relay-token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  try {
    const body = (await response.json()) as { token?: unknown; expires_at?: unknown };
    if (typeof body.token !== 'string' || body.token === '') return null;
    const expiresAt =
      typeof body.expires_at === 'number' && Number.isFinite(body.expires_at)
        ? body.expires_at
        : Math.floor(Date.now() / 1000) + 3600;
    return { token: body.token, expiresAt };
  } catch {
    return null;
  }
}

export interface RelayTokenProviderInput {
  /** Hub base origin the mint endpoint lives on (same as the socket's hub). */
  hubBaseUrl: string;
  /** Hub server id the token is scoped to. */
  serverId: string;
  /** Supplies the hub ACCESS JWT (the hub user's session credential). */
  accessTokenProvider: () => string | null;
  /** Test seam — defaults to the global fetch. */
  fetchImpl?: typeof fetch;
}

/**
 * Build the ui-contract `tokenProvider` for Tizen: a cached minting provider.
 *
 * Reconnects re-read the provider (relay tokens expire hourly). The provider
 * returns the cached plaintext while it is unexpired, re-mints once expired or
 * missing, and returns `null` while a mint is in flight or after a mint
 * failure. `canRetry()` — the tizen extension the connect path consults — is
 * `true` whenever a hub access token exists (a later attempt can succeed:
 * the mint may land, or an expired token may be re-minted) and `false` when
 * there is no hub session at all (the socket stays closed, honest "no open
 * app" state, no ladder). The mint is single-flighted: concurrent reconnect
 * attempts share one mint.
 */
export function createRelayTokenProvider(
  input: RelayTokenProviderInput,
): { (): string | null; canRetry: () => boolean } {
  let cached: MintedRelayToken | null = null;
  let minting: Promise<MintedRelayToken | null> | null = null;

  const provider = (): string | null => {
    const now = Math.floor(Date.now() / 1000);
    if (cached && cached.expiresAt > now) return cached.token;

    const accessToken = input.accessTokenProvider();
    if (!accessToken) return null;

    if (!minting) {
      minting = mintHubRelayToken(input.hubBaseUrl, input.serverId, accessToken, input.fetchImpl).then(
        (minted) => {
          minting = null;
          if (minted) cached = minted;
          return minted;
        },
        () => {
          minting = null;
          return null;
        },
      );
    }
    // The mint is async; the socket layer treats a `null` token as "not yet
    // present" and — via `canRetry` — re-asks on the reconnect ladder.
    return null;
  };
  provider.canRetry = () => input.accessTokenProvider() !== null;

  return provider;
}

// ── boot-time config resolution ──────────────────────────────────────────────

export interface HubRelayConfigInput {
  /** The app's server URL (`phlix.serverUrl` / env seed — the only host the
   *  TV knows). Used as the hub-base fallback in the common self-hosted
   *  layout where the hub shares the server's host. */
  serverUrl: string;
  /** Explicit hub origin (persisted `phlix.hubUrl`), wins over the fallback. */
  hubUrl?: string | null;
  /** Hub server UUID (persisted `phlix.hubServerId` or build env). */
  serverId?: string | null;
  /** Supplies the hub access JWT (persisted `phlix.hubAccessToken` — written
   *  by a future hub-mode session; absent today → nothing opens). */
  accessTokenProvider: () => string | null;
  /** Build-time env values (VITE_PHLIX_HUB_URL / VITE_PHLIX_HUB_SERVER_ID). */
  envHubUrl?: string | null;
  envHubServerId?: string | null;
  /** M-TIZEN-07 — RAW persisted `phlix.relayPort` / `phlix.relayPath` rows;
   *  validated here at the boundary, never downstream. */
  relayPort?: string | null;
  relayPath?: string | null;
  /** Test seam — defaults to the global fetch. */
  fetchImpl?: typeof fetch;
}

/**
 * Resolve the hub-relay consumer config for the Tizen boot, or `null`.
 *
 * Tizen is server-mode only today (no hub-mode UI — S353 resolveConfig), so
 * the hub context is resolved from the same kind of persisted/env slots the
 * app already uses for its server URL. When no hub server id is known — the
 * case today — the consumer stays closed: "Alexa, play X" degrades to the
 * hub's honest "no open app" answer until a hub session exists, exactly like
 * the roku client's direct mode.
 *
 * Hub base precedence: persisted `phlix.hubUrl` → build env
 * `VITE_PHLIX_HUB_URL` → the server URL's origin (the common self-hosted
 * layout where the hub shares the server's host — the web ui's own-origin
 * default, transposed to the only host a TV knows). M-TIZEN-06 note: the
 * fallback origin is typically plain `http://` on a LAN; resolution stays
 * permissive, but the relay DIAL is then refused by the TLS law at
 * {@link buildHubRelayUrl} (loud console error, status `'closed'`, nothing —
 * including the token mint — rides plaintext), so a usable relay needs an
 * `https://` hub base outside the dev hatch.
 */
export function resolveHubRelayConfig(
  input: HubRelayConfigInput,
): Omit<HubRelayConfig, 'onPendingCommand' | 'onStatusChange'> | null {
  const serverId = input.serverId ?? input.envHubServerId ?? null;
  if (!serverId) return null;
  const accessToken = input.accessTokenProvider();
  if (!accessToken) return null;

  const hubUrl = input.hubUrl ?? input.envHubUrl ?? input.serverUrl;
  if (!hubUrl) return null;
  // Parse at the boundary: a malformed hub URL (user-editable localStorage
  // slot) can never produce a relay socket — resolve to nothing instead of
  // letting a later `new URL()` throw during boot.
  try {
    new URL(hubUrl);
  } catch {
    return null;
  }

  const tokenProvider = createRelayTokenProvider({
    hubBaseUrl: hubUrl,
    serverId,
    accessTokenProvider: input.accessTokenProvider,
    fetchImpl: input.fetchImpl,
  });
  return {
    serverId,
    hubBaseUrl: hubUrl,
    // M-TIZEN-07 — parse (and forget) the raw rows right here: everything
    // past this boundary holds validated values or null defaults.
    relayPortOverride: parsePortOverride(input.relayPort),
    relayPathOverride: parsePathOverride(input.relayPath),
    tokenProvider,
    canRetryToken: tokenProvider.canRetry,
  };
}

// ── module-level connection state (mirrors ui hubRelay.ts) ───────────────────

let hubWs: WebSocket | null = null;
let hubConfig: HubRelayConfig | null = null;
let hubReconnectAttempts = 0;
let hubReconnectTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * S510 — the teardown that removes the armed `visibilitychange` listener, or
 * `null` when no visible-window retry is waiting. Its mere presence is the
 * "already armed" latch: {@link armVisibleWindowRetry} never double-listens.
 */
let hubVisibilityCleanup: (() => void) | null = null;
/**
 * phlix-tizen-012 — `Date.now()` of the last byte the relay socket received
 * (0 before the first open; `onopen` stamps too, the handshake completing is
 * itself a beat). Only {@link armHubLivenessWatch}'s resume-edge check reads it.
 */
let hubLastFrameAt = 0;
/** phlix-tizen-012 — teardown of the liveness edge listeners, or null (never double-listens). */
let hubLivenessCleanup: (() => void) | null = null;
/** phlix-tizen-012 — a REAL hidden beat is required before the visible edge counts (mirrors RT-104). */
let hubLivenessWasHidden = false;

function setStatus(status: HubRelayStatus): void {
  hubConfig?.onStatusChange?.(status);
}

/**
 * The DIAL identity of a relay config: exactly the fields that decide WHERE
 * the socket connects and which server's registrations it may serve
 * (`buildHubRelayUrl` consumes base/port/path; the frame gate compares
 * serverId). Callbacks and the token provider are deliberately NOT part of
 * identity — every re-wiring hands over fresh closures by design, and a
 * re-pointed BASE with a reused server id is exactly the stale-socket case
 * S-tizen-03 (phlix-tizen-003) cures: keying the dedup on server id alone
 * kept the live socket dialing the abandoned hub.
 */
function sameHubRelayDial(a: HubRelayConfig, b: HubRelayConfig): boolean {
  return (
    a.serverId === b.serverId &&
    a.hubBaseUrl === b.hubBaseUrl &&
    (a.relayPortOverride ?? null) === (b.relayPortOverride ?? null) &&
    (a.relayPathOverride ?? null) === (b.relayPathOverride ?? null)
  );
}

/**
 * Open the hub relay socket (or return the open one).
 *
 * The "open-whenever" lifecycle: this is NOT gated on a SyncPlay room join —
 * the hub delivers `pending_command` to an authenticated (user, server) socket
 * regardless of room membership, and the primary "Alexa, play X" case has no
 * room at all. Call once at app boot (see `main.ts`); the socket stays open
 * with a capped reconnect ladder until {@link closeHubRelayConnection}.
 *
 * If the token provider yields nothing, the socket stays closed. When a later
 * attempt can succeed (the tizen provider's mint is in flight — see
 * {@link HubRelayConfig.canRetryToken}), a BOUNDED reconnect ladder is armed
 * and re-asks until it is spent; without a hub session at all, no ladder is
 * armed and the caller re-invokes after hub auth is available.
 */
export function openHubRelayConnection(config: HubRelayConfig): void {
  if (hubWs && hubConfig && sameHubRelayDial(hubConfig, config)) return;
  // A DIFFERENT dial identity means the app re-pointed (another server, or the
  // same registration reached through another hub base). The old socket is
  // bound to the old dial and its onmessage closure reads the module-level
  // hubConfig — leaving it open would deliver the new config's frames to the
  // old socket and leak it.
  if (hubWs) {
    disarmHubLivenessWatch(); // phlix-tizen-012 — the old dial's watch ends with it
    hubWs.onclose = null;
    hubWs.close();
    hubWs = null;
  }
  hubConfig = config;
  // A caller-initiated open (boot, or re-pointing at another server) supersedes
  // any dormant S510 wait — release that listener before starting fresh.
  disarmVisibleWindowRetry();
  if (hubReconnectTimer !== null) {
    clearTimeout(hubReconnectTimer);
    hubReconnectTimer = null;
  }
  connectHubRelaySocket();
}

/**
 * Connect (or reconnect) the hub relay socket with the current token.
 *
 * Deliberately NOT the caller-initiated entry point — the reconnect timer must
 * not reset the backoff budget it is computed from (S283 lesson, same module
 * pattern as `connectSyncPlaySocket`).
 */
function connectHubRelaySocket(): void {
  if (!hubConfig) return;

  // M-TIZEN-06 — the bearer-transport TLS law is checked BEFORE the token
  // provider is consulted: the provider's S2a mint rides the same hub origin,
  // so a plaintext-without-hatch base must end this attempt before any
  // credential (hub JWT or relay token) is put on the wire. A policy refusal
  // is terminal, not transient: no ladder, no visible-window re-ask — the
  // config itself must change (https hub URL) and the host re-opens then.
  let relayUrl: string;
  try {
    relayUrl = buildHubRelayUrl(
      hubConfig.hubBaseUrl,
      hubConfig.serverId,
      undefined,
      hubConfig.relayPortOverride ?? null,
      hubConfig.relayPathOverride ?? null,
    );
  } catch (error) {
    if (error instanceof HubRelayInsecureTransportError) {
      console.error(`[phlix-hub-relay] ${error.message}`);
      setStatus('closed');
      return;
    }
    // A malformed persisted hub URL (user-editable localStorage slot) must not
    // crash boot — ladder it (bounded), as before.
    scheduleHubReconnect();
    return;
  }
  if (!relayUrl.startsWith('wss:')) {
    // Reachable only via the dev hatch (the builder refuses plaintext otherwise).
    // Disclose on EVERY dial — this credential is readable on the local network.
    console.warn(
      `[phlix-hub-relay] INSECURE DEV HATCH (${HUB_RELAY_INSECURE_DEV_HATCH_ENV}=1): ` +
        `dialing ${relayUrl} over plaintext ws:// — the relay bearer token is ` +
        `exposed to the local network. Never ship a build with this enabled.`,
    );
  }

  setStatus(hubReconnectAttempts > 0 ? 'reconnecting' : 'connecting');
  const token = hubConfig.tokenProvider();
  if (!token) {
    // No token to present. The tizen token provider MINTS asynchronously
    // (S2a HTTP round trip): its first call after a mint starts returns null
    // while the mint is in flight. When a hub access token exists, a later
    // attempt can succeed — re-ask on the bounded reconnect ladder (the mint
    // usually lands within the first rung). Without a hub session at all,
    // stay closed with no ladder (the honest "no open app" state).
    if (hubConfig.canRetryToken?.() === true) {
      scheduleHubReconnect();
    } else {
      setStatus('closed');
    }
    return;
  }

  let socket: WebSocket;
  try {
    // The token travels in the `bearer, <token>` SUBPROTOCOL — the only carrier
    // a Tizen webview WebSocket can present (S237: query-string refused by
    // design). The relay echoes it back (S355), completing the handshake.
    socket = new WebSocket(relayUrl, ['bearer', token]);
  } catch {
    // A WebSocket constructor failure must not crash boot — ladder it (bounded).
    scheduleHubReconnect();
    return;
  }
  hubWs = socket;

  socket.onopen = () => {
    hubReconnectAttempts = 0;
    disarmVisibleWindowRetry(); // recovered — drop any dormant wait (defensive; S510)
    hubLastFrameAt = Date.now(); // phlix-tizen-012 — the handshake completing is a beat
    armHubLivenessWatch(); // phlix-tizen-012 — watch this socket for standby silence
    setStatus('open');
  };

  socket.onmessage = (event: MessageEvent) => {
    hubLastFrameAt = Date.now(); // phlix-tizen-012 — bytes prove the link; malformed included
    if (!hubConfig) return;
    let raw: unknown;
    try {
      raw = JSON.parse(event.data as string);
    } catch {
      return; // malformed frame — ignore
    }
    const command = parsePendingCommandFrame(raw);
    if (!command) return;
    // TIZ-17 — the media id is only meaningful against the server this socket
    // is bound to. A frame naming a DIFFERENT server (a mis-routed relay frame,
    // or one still in flight across a server re-point) would resolve its id
    // against the wrong library — drop it instead of loading the wrong title.
    if (command.serverId !== hubConfig.serverId) return;
    try {
      hubConfig.onPendingCommand(command);
    } catch {
      // A throwing consumer must not kill the socket's message handler; the
      // hub keeps the connection either way.
    }
  };

  socket.onclose = () => {
    disarmHubLivenessWatch(); // phlix-tizen-012 — the watch dies with its socket
    hubWs = null;
    scheduleHubReconnect();
  };

  socket.onerror = () => {
    // `onclose` follows `onerror` for a failed socket; the ladder lives there.
  };
}

/**
 * Resolve the S510 visibility source: an explicit config value wins (including
 * `null` = opted out); otherwise the global `document` when one exists, else
 * `null`. Read at arm-time so a fake handed to the config is honored per-call.
 */
function resolveVisibilitySource(): HubRelayVisibilitySource | null {
  const configured = hubConfig?.visibilitySource;
  if (configured !== undefined) return configured;
  // S-tizen-017: the ONE shared typed-env probe (src/envProbes.ts) — the
  // structural conformance is checked by the compiler, not asserted away.
  return probeVisibilityDocument();
}

/**
 * Resolve the phlix-tizen-008 network-recovery source: an explicit config value
 * wins (including `null` = online edge disabled); otherwise the global `window`
 * when one exists, else `null`. Read at arm-time like {@link resolveVisibilitySource}.
 */
function resolveOnlineSource(): HubRelayOnlineSource | null {
  const configured = hubConfig?.onlineSource;
  if (configured !== undefined) return configured;
  // S-tizen-017: the ONE shared typed-env probe (src/envProbes.ts).
  return probeOnlineWindow();
}

/**
 * phlix-tizen-012 — arm the standby-liveness watch for the just-opened socket.
 *
 * Listens on the same resume edges as the rest of this module: a REAL
 * hidden→visible transition on the visibility source (mirroring the store's
 * RT-104) and any `online` event on the network source (the network-recovery
 * edge IS the event — no transition to track). On each edge, if the socket has
 * received no bytes for {@link HUB_RELAY_LIVENESS_SILENCE_MS}, it is force-closed
 * so the normal capped ladder re-dials (see that constant's honest framing:
 * a bounded re-dial for an idle link, the fix for a power-cycle-dead-open one).
 *
 * Never double-listens (the presence of `hubLivenessCleanup` is the latch), and
 * needs at least one source — a headless host with neither simply never arms.
 */
function armHubLivenessWatch(): void {
  if (hubLivenessCleanup !== null) return; // already watching — never double-listen
  const visibility = resolveVisibilitySource();
  const online = resolveOnlineSource();
  if (!visibility && !online) return;
  const check = () => {
    if (hubWs === null) return; // no live socket — the wait/ladder lanes own that state
    if (Date.now() - hubLastFrameAt <= HUB_RELAY_LIVENESS_SILENCE_MS) return; // the link is talking
    hubWs.close(4000, 'liveness-silence'); // onclose runs the capped ladder (real stack fires it)
  };
  const cleanups: Array<() => void> = [];
  if (visibility) {
    const onVisibilityChange = () => {
      if (visibility.visibilityState !== 'visible') {
        hubLivenessWasHidden = true;
        return;
      }
      if (!hubLivenessWasHidden) return; // only a REAL hidden→visible edge counts
      hubLivenessWasHidden = false;
      check();
    };
    visibility.addEventListener('visibilitychange', onVisibilityChange);
    cleanups.push(() => visibility.removeEventListener('visibilitychange', onVisibilityChange));
  }
  if (online) {
    const onOnline = () => check(); // the online event itself is the edge (route restored)
    online.addEventListener('online', onOnline);
    cleanups.push(() => online.removeEventListener('online', onOnline));
  }
  hubLivenessCleanup = () => {
    for (const fn of cleanups) fn();
  };
}

/**
 * phlix-tizen-012 — release the standby watch. Idempotent; called from every
 * point the watched socket ceases to be the live one (its onclose, a caller-
 * initiated re-open/close, and the module reset) so a listener can never
 * outlive the socket it watched (house listener-paired law).
 */
function disarmHubLivenessWatch(): void {
  hubLivenessCleanup?.();
  hubLivenessCleanup = null;
  hubLivenessWasHidden = false;
}

/**
 * Release the armed `visibilitychange` listener, if any. Idempotent — safe to
 * call from every reset point (open, open-on-success, close, and the handler
 * itself) so a listener can never outlive the wait it was armed for (house
 * listener-paired law).
 */
function disarmVisibleWindowRetry(): void {
  hubVisibilityCleanup?.();
  hubVisibilityCleanup = null;
}

/**
 * S510 — after the capped ladder is spent, stop background hammering and wait
 * for ONE recovery edge, then re-ask under the same bounded ladder. Surfaces
 * the transient `'waiting-visible'` status; with no visibility source available
 * it falls back to the classic silent `'closed'` give-up.
 *
 * phlix-tizen-008 added the second edge: a TV panel that never sleeps does not
 * produce a hidden→visible transition when the route comes back (a router
 * restart, a hub re-dial after standby — the panel stays foreground the whole
 * time), so the S510 wait could sleep forever. The `online` event discharges
 * the same wait — but only while the page reports `'visible'`: a backgrounded
 * panel keeps waiting for its foreground edge (a recovery hammer behind the
 * scene is exactly what S510 exists to prevent). Precedence kept: an explicit
 * `visibilitySource: null` still means the classic silent close — the online
 * edge only supplements a wait that is live.
 */
function armVisibleWindowRetry(): void {
  if (hubVisibilityCleanup !== null) return; // already waiting — never double-listen
  const source = resolveVisibilitySource();
  if (!source) {
    setStatus('closed'); // classic opt-out — no wait, no edges (see config docs)
    return;
  }
  const online = resolveOnlineSource();
  setStatus('waiting-visible');
  const discharge = () => {
    disarmVisibleWindowRetry();
    if (!hubConfig || hubWs !== null) return; // a newer connection superseded this wait
    connectHubRelaySocket(); // one bounded ladder per recovery window
  };
  const onVisibilityChange = () => {
    if (source.visibilityState !== 'visible') return; // only a hidden→visible edge re-asks
    discharge();
  };
  const onOnline = () => {
    if (source.visibilityState !== 'visible') return; // panel still away — the visible edge stays the gate
    discharge();
  };
  source.addEventListener('visibilitychange', onVisibilityChange);
  online?.addEventListener('online', onOnline);
  hubVisibilityCleanup = () => {
    source.removeEventListener('visibilitychange', onVisibilityChange);
    online?.removeEventListener('online', onOnline);
  };
}

function scheduleHubReconnect(): void {
  if (!hubConfig || hubWs !== null) return;
  if (hubReconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    // S510 — the ladder is spent. Stop hammering in the background entirely and
    // wait for one edge back into the foreground to re-ask (bounded again). The
    // attempt budget is replenished so the next visible window gets a fresh
    // capped ladder; if no visibility source exists this is the old silent close.
    hubReconnectAttempts = 0;
    armVisibleWindowRetry();
    return;
  }
  // m11 — one-sided jitter under the same documented ceiling (never later
  // than base × 2^attempts); decorrelates the post-blip reconnect herd.
  const delay = jitteredReconnectDelayMs(RECONNECT_BASE_DELAY_MS, hubReconnectAttempts);
  hubReconnectAttempts++;
  setStatus('reconnecting');
  hubReconnectTimer = setTimeout(() => {
    hubReconnectTimer = null;
    connectHubRelaySocket();
  }, delay);
}

/**
 * Close the hub relay socket and stop the reconnect ladder.
 */
export function closeHubRelayConnection(): void {
  disarmVisibleWindowRetry(); // S510 — release any dormant foreground wait
  disarmHubLivenessWatch(); // phlix-tizen-012 — release any standby watch
  if (hubReconnectTimer !== null) {
    clearTimeout(hubReconnectTimer);
    hubReconnectTimer = null;
  }
  if (hubWs) {
    hubWs.onclose = null;
    hubWs.close();
    hubWs = null;
  }
  hubReconnectAttempts = 0;
  // M7 (review tizen__asphp): setStatus reads hubConfig?.onStatusChange — the
  // old order nulled the config FIRST, so the contract's terminal 'closed'
  // event was silently dropped on EVERY explicit-close path (main.ts uses it
  // to dismiss the waiting-visible notice). Snapshot the callback, release the
  // config, then deliver the lifecycle's last event. The socket's onclose was
  // detached above, so nothing else can fire statuses against the old config.
  const onStatusChange = hubConfig?.onStatusChange;
  hubConfig = null;
  onStatusChange?.('closed');
}

/** The open socket, or null. Exported for the app's status UI / tests. */
export function getHubRelaySocket(): WebSocket | null {
  return hubWs;
}
