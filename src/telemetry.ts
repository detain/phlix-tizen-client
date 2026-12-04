/**
 * AD-27 client telemetry — the OPT-IN consent gate + the single bounded
 * heartbeat sender. Tizen lane S521.
 *
 * Honest posture (survey-c / CONCURRENCY AD-27 "tier 3"): telemetry is OFF by
 * default. Nothing is ever sent until the user explicitly consents, and a
 * withdrawal stops the sender immediately. This module owns the WHOLE privacy
 * surface so the UI can only read/write a boolean and start/stop — the request
 * itself and its (bounded) shape live here and nowhere else.
 *
 * The wire: exactly ONE existing server route —
 *   `POST /api/v1/telemetry/heartbeat`
 * (the S518 consent-first route, live since server era 730e55b7 and present
 * in the vendored 412-tuple manifest @ server `758f9149`). We add no route,
 * so the fixture stays byte-identical and no contracts cascade fires. The
 * server 400s before parsing
 * unless `consent === true`; we never even reach the network when unconsented,
 * and the handler `record()` never throws → the client treats any non-2xx as a
 * swallow-and-retry-later, never an error path.
 *
 * The payload is the server's BOUNDED field set only — a device id (from the
 * EXISTING `deviceId.ts` seam, so there is no second install identity), the
 * client type/platform, and the shipped build version. ZERO PII: no titles, no
 * account, no free text. We deliberately do NOT reuse `@phlix/contracts`'
 * server→hub `HeartbeatDto` (that is a different, richer registry the survey
 * forbids borrowing).
 *
 * Cadence (survey-c): a coarse hourly timer wakes the tick, but a heartbeat is
 * actually SENT at most once per 24 h (a persisted last-sent stamp throttles the
 * rest). Failures are swallowed on the spot and simply leave the stamp
 * untouched, so the next hourly tick retries — the app is never blocked or
 * surfaced-to by telemetry.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

import { ApiClient } from '@phlix/ui';
import { resolveDeviceId } from './deviceId';

/** localStorage slot holding the consent decision. Unset ⇒ OFF (never pre-checked). */
export const CONSENT_KEY = 'phlix.telemetry.consent';
/** localStorage slot holding the UNIX-ms stamp of the last SUCCESSFUL heartbeat. */
export const LAST_SENT_KEY = 'phlix.telemetry.lastSentAt';

/**
 * Shipped client build version — the value every opted-in TV POSTs to the
 * server as `version` AND `build` on the heartbeat. Stamped from package.json
 * (single source) by scripts/version-sync.mjs — which runs FIRST in the
 * package chain so the built bundle carries it too — and drift-pinned by
 * tests/unit/versionStamping.test.ts (equality vs package.json + the trailing
 * generated marker). Do not hand-edit; bump package.json and run the sync.
 */
export const CLIENT_VERSION = '1.0.0'; // generated: stamped from package.json by scripts/version-sync (single source); do not hand-edit

/** Coarse wake cadence for the throttle check (survey-c: "hourly tick"). */
export const HEARTBEAT_TICK_MS = 60 * 60 * 1000;
/** Minimum spacing between two actual sends (survey-c: "24h throttle"). */
export const HEARTBEAT_MIN_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** The device-type the server pattern-checks for a Samsung TV. */
const CLIENT_TYPE = 'samsung-tizen';
const PLATFORM = 'tizen';

/**
 * The minimal transport surface the heartbeat needs. Declaring it structurally
 * (rather than importing ApiClient's class shape) keeps the sender unit-testable
 * with a bare fake, and matches how `quickConnectClient.ts` treats its transport.
 * The literal request site below names its receiver `client` on purpose — the
 * `routeManifest.gate` scanner recognises `client.post('…')` and pins the tuple.
 */
export interface HeartbeatTransport {
  post<T = unknown>(endpoint: string, data?: unknown): Promise<T>;
}

/** The bounded, zero-PII heartbeat body — the server's pattern-checked field set. */
export interface TelemetryHeartbeatPayload {
  instance_id: string;
  version: string;
  client_type: string;
  platform: string;
  build: string;
}

type ConsentStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Read the consent flag. STRICTLY `=== 'true'`: unset, empty, garbage, or a
 * prior "false" all mean OFF. The default is OFF by construction — there is no
 * code path that turns telemetry on without an explicit stored `true`.
 */
export function getConsent(storage: ConsentStorage): boolean {
  return storage.getItem(CONSENT_KEY) === 'true';
}

/**
 * Persist a consent decision. `true` stores the opt-in flag; `false` stores an
 * explicit decline (so the one-time prompt never re-appears), and the last-sent
 * stamp is CLEARED on decline — a re-consent later must not inherit an old
 * throttle window, and a declining device retains no send history locally.
 */
export function setConsent(storage: ConsentStorage, granted: boolean): void {
  storage.setItem(CONSENT_KEY, granted ? 'true' : 'false');
  if (!granted) storage.removeItem(LAST_SENT_KEY);
}

/** Build the bounded payload from the install-stable device id. No PII added. */
export function buildHeartbeatPayload(instanceId: string): TelemetryHeartbeatPayload {
  return {
    instance_id: instanceId,
    version: CLIENT_VERSION,
    client_type: CLIENT_TYPE,
    platform: PLATFORM,
    build: CLIENT_VERSION,
  };
}

/**
 * The single request site. Kept isolated so the cadence/throttle/consent logic
 * above stays pure and the one HTTP literal stays tuple-exact under the gate.
 */
async function postHeartbeat(
  client: HeartbeatTransport,
  payload: TelemetryHeartbeatPayload,
): Promise<void> {
  await client.post('/api/v1/telemetry/heartbeat', payload);
}

export interface TelemetryDeps {
  transport: HeartbeatTransport;
  storage: ConsentStorage;
  /** Inject for determinism (tests pass a fake clock). */
  now: () => number;
  /** Inject for determinism (tests pass a fake scheduler returning a clear fn). */
  schedule: (fn: () => void, ms: number) => () => void;
  /** Inject for determinism (the stable install device id). */
  instanceId: string;
}

export interface TelemetryHandle {
  /** One throttled attempt: no-ops unless consented AND the 24h window elapsed. */
  tick: () => Promise<void>;
  /** Arm the coarse hourly timer (idempotent). */
  start: () => void;
  /** Tear the timer down (idempotent). */
  stop: () => void;
}

/**
 * Create a guarded heartbeat sender. Nothing runs until `start()`; `tick` is the
 * single decision point and is fully guarded — consent false ⇒ zero transport
 * calls, within the 24h throttle ⇒ zero calls, and any transport failure is
 * swallowed (the last-sent stamp stays put so the next tick retries). `start()`
 * arms the hourly timer only; the first send therefore happens on the first tick
 * AFTER a boot/enable, never synchronously at start-up.
 */
export function createHeartbeat(deps: TelemetryDeps): TelemetryHandle {
  let cancel: (() => void) | null = null;
  let stopped = false;

  const tick = async (): Promise<void> => {
    if (stopped) return;
    if (!getConsent(deps.storage)) return; // consent is the outermost gate.

    const rawLast = deps.storage.getItem(LAST_SENT_KEY);
    const last = rawLast === null ? 0 : Number(rawLast);
    if (Number.isFinite(last) && deps.now() - last < HEARTBEAT_MIN_INTERVAL_MS) {
      return; // throttled — nothing this tick.
    }

    try {
      await postHeartbeat(deps.transport, buildHeartbeatPayload(deps.instanceId));
      // Only a SUCCESS advances the throttle window; a failure leaves it alone so
      // the next hourly tick retries. Swallowed by design.
      deps.storage.setItem(LAST_SENT_KEY, String(deps.now()));
    } catch {
      // Every failure swallowed: telemetry must never surface in the app.
    }
  };

  return {
    tick,
    start() {
      if (cancel || stopped) return; // already armed, or stopped for good.
      cancel = deps.schedule(() => {
        void tick();
      }, HEARTBEAT_TICK_MS);
    },
    stop() {
      stopped = true;
      cancel?.();
      cancel = null;
    },
  };
}

let controller: TelemetryHandle | null = null;

/**
 * The server base the LIVE controller's transport was built against, or null
 * when the starter could not annotate it (the consent card builds its own deps
 * and starts without a base claim). phlix-tizen-011: the heartbeat transport is
 * constructed from a base, so the module must remember WHICH base is live or a
 * Connect re-point could not tell "already bound here" from "bound elsewhere".
 */
let controllerBase: string | null = null;

/**
 * Boot/UI entry point: start the hourly heartbeat timer IF consent is on.
 * Idempotent — a second call while running is a no-op, so there is exactly one
 * sender across the app. It is always safe to call: a stopped handle whose tick
 * re-checks consent means a not-yet-consented boot simply never sends.
 *
 * `baseUrl` is the OPTIONAL binding annotation (S-tizen-10): boot passes the
 * base its deps were built for so {@link rebindTelemetry} recognizes it; the
 * consent card omits it, and the next connection change rebuilds that sender
 * onto the live base — the safe direction for a base the module cannot name.
 */
export function startTelemetry(deps: TelemetryDeps, baseUrl: string | null = null): TelemetryHandle {
  if (controller) return controller;
  controller = createHeartbeat(deps);
  controllerBase = baseUrl;
  controller.start();
  return controller;
}

/** Withdraw: stop the running sender (if any) and clear the module singleton. */
export function stopTelemetry(): void {
  controller?.stop();
  controller = null;
  controllerBase = null;
}

/**
 * The production deps shape WITHOUT a pre-built transport — the same input
 * {@link buildTelemetryDeps} takes, re-used by the boot glue and the connection
 * watcher so neither ever hand-assembles `TelemetryDeps`.
 */
export interface TelemetryBaseInput {
  storage: ConsentStorage;
  baseUrl: string;
  fetchImpl?: typeof fetch;
}

/**
 * Bring the heartbeat sender in line with the app's CURRENT server base — the
 * single rebind lane every connection change runs through (phlix-tizen-011).
 *
 * Before this seam, the transport was frozen at the boot base: a Connect
 * re-point kept POSTing `instance_id` to the abandoned server for the whole
 * session, and a boot with an EMPTY base plus consent granted on a prior launch
 * never started at all once Connect landed (single start lane). The rules, in
 * the privacy-first order the module already keeps:
 *
 *   - no base OR consent off  ⇒ any running sender is torn down and NOTHING is
 *     constructed (default-OFF stands; an unhosted install never dials);
 *   - same base already live  ⇒ no-op — one sender, no timer churn;
 *   - a different base        ⇒ the old handle is stopped (its tick latches
 *     dead) and a fresh sender is armed against the new base.
 *
 * The 24h throttle stamp is base-AGNOSTIC storage on purpose: a rebind must not
 * manufacture a second send inside the window it already spent — the cadence is
 * per device, not per server.
 *
 * Returns the live handle, or null when nothing is (or may be) running.
 */
export function rebindTelemetry(input: TelemetryBaseInput): TelemetryHandle | null {
  if (!input.baseUrl || !getConsent(input.storage)) {
    stopTelemetry();
    return null;
  }
  if (controller && controllerBase === input.baseUrl) return controller;
  stopTelemetry();
  return startTelemetry(buildTelemetryDeps(input), input.baseUrl);
}

/** Test seam: drop the singleton between cases. Not used by the app. */
export function __resetTelemetryForTests(): void {
  controller = null;
  controllerBase = null;
}

/**
 * Resolve a transport for the app's current server base. Public endpoints (the
 * heartbeat is keyed by `instance_id`, not a session) — so no token store is
 * attached, and this introduces no new trust boundary.
 */
export function createHeartbeatTransport(baseUrl: string, fetchImpl?: typeof fetch): HeartbeatTransport {
  return new ApiClient({ baseUrl, fetchImpl }) as unknown as HeartbeatTransport;
}

/** Re-export the device-id seam so callers get a stable install identity with no second store. */
export { resolveDeviceId };

/**
 * Assemble production deps (real clock, `setInterval` scheduler, the install-stable
 * device id, a public transport for the current base) so boot and the consent card
 * start the sender identically. The scheduler returns a `clearInterval` teardown.
 */
export function buildTelemetryDeps(input: {
  storage: ConsentStorage;
  baseUrl: string;
  fetchImpl?: typeof fetch;
}): TelemetryDeps {
  return {
    transport: createHeartbeatTransport(input.baseUrl, input.fetchImpl),
    storage: input.storage,
    now: () => Date.now(),
    schedule: (fn, ms) => {
      const id = setInterval(fn, ms);
      return () => clearInterval(id);
    },
    instanceId: resolveDeviceId(input.storage),
  };
}
