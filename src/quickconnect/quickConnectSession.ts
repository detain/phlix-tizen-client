/**
 * S520 — Quick-Connect pairing session orchestrator (TV / client half).
 *
 * Drives ONE pairing attempt end to end on the TV: initiate → surface the short
 * code → poll status ONLY while the pairing surface is visible → on approval
 * redeem the token pair → hand `{accessToken, refreshToken}` to the app's
 * EXISTING auth/token-store seam. It owns timing + lifecycle + error posture;
 * it owns no HTTP (see {@link ./quickConnectClient}) and no token storage — the
 * `applyTokens` seam is the caller's `useAuthStore().setTokens`, so this module
 * can never spin up a second store.
 *
 * Honest non-fatal posture: `denied`, `expired` and `abandoned` (the surface
 * went away) are terminal-but-calm — `run()` RESOLVES with that phase, it never
 * throws and never nukes the app; a retry is simply a fresh session. Only an
 * unrecoverable network budget (`error`) or a success body we cannot read also
 * resolve — again without throwing. The pairing surface shows a retry affordance
 * off the phase; nothing here blocks the rest of the TV app. RT-050 (review
 * tizen__casualgamer #2) adds a sixth calm terminal: `unsupported` — when the
 * initiate attempt shows the server an ANSWERED 4xx (it declined the
 * quick-connect flow, typically a pre-quick-connect build 404-ing the unknown
 * route), the session says so instead of blaming the network, and the surface
 * routes the viewer to the password pill. S-tizen-037 (finding tizen-057) adds
 * the seventh: `malformed` — a `QuickConnectProtocolError` is the server
 * ANSWERING with a body this client cannot read (no code, no secret, an
 * incomplete token pair). Pre-cure it fell into the no-answer `error` arm and
 * the panel blamed the network ("Could not reach the server") for a reply that
 * arrived and was simply unreadable — and, per RT-050's own logic, burning
 * retry/poll budget cannot make the same server speak a different shape. The
 * class is reported as its own; the surface keeps a retry affordance (an
 * unreadable answer is not a capability refusal — the next one may read).
 *
 * RT-055 (review tizen__exploiter #4) sharpens what `stop()` MEANS: a session
 * stopped while its initiate request is in flight now publishes NOTHING when
 * the answer lands late, and every code publication stamps the owning handle
 * so the surface can prove which session authored what it is being asked to
 * display. A superseded session is silent, not merely exited.
 *
 * Never hammers: the cadence prefers an explicit override, then the
 * server-published `interval`, then a conservative default; transient network
 * faults back off exponentially against a ceiling, and while the surface is
 * HIDDEN the loop sleeps WITHOUT touching the network at all (the pin: an
 * invisible pairing screen issues zero status requests). A server-published
 * absolute expiry additionally arms a client-side deadline, so a server stuck
 * on `pending` cannot keep the loop (or the pairing UI) alive past the code's
 * own validity window (review m17).
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

import {
  DEFAULT_POLL_INTERVAL_SECONDS,
  fetchPairingStatus,
  initiatePairing,
  redeemPairingToken,
  QuickConnectProtocolError,
  type PairingTransport,
  type RedeemedTokens,
} from './quickConnectClient';

/** The lifecycle phases the pairing surface renders off. */
export type PairingPhase =
  | 'initiating'
  | 'pairing'
  | 'approved'
  | 'denied'
  | 'expired'
  | 'abandoned'
  | 'unsupported'
  | 'malformed'
  | 'error';

/** Phases after which `run()` has stopped and will not poll again. */
const TERMINAL_PHASES: ReadonlySet<PairingPhase> = new Set<PairingPhase>([
  'approved',
  'denied',
  'expired',
  'abandoned',
  'unsupported',
  'malformed',
  'error',
]);

/** How often a HIDDEN surface re-checks visibility (never a status request). */
const HIDDEN_RECHECK_MS = 1_000;

/** Ceiling for transient-error backoff, so a long outage stops at a slow trickle. */
const MAX_BACKOFF_MS = 60_000;

/**
 * M-TIZEN-25 (review tizen__exploiter): the poll cadence is SERVER-CONTROLLED
 * (`offer.intervalSeconds`), and the pre-cure code multiplied it into
 * `sleep()` unclamped — a malicious or merely misconfigured server answering
 * `0` (or negative) turned the pairing loop into a tight fetch storm
 * (`backoffMs` on a zero base is still zero). The allow-list: floor 1000 ms
 * (no server needs a sub-second status ping; excess polling is the attack),
 * ceiling 60 000 ms (the same slow-trickle contract the error backoff honors
 * — a server asking for minutes-long polls waits AT MOST a minute here, which
 * only ever delays pairing completion, never harms). Out-of-range values are
 * clamped, not rejected: the server stays authoritative inside its sandbox.
 */
const MIN_POLL_MS = 1_000;
const MAX_POLL_MS = 60_000;

function clampPollMs(rawSeconds: number): number {
  if (!Number.isFinite(rawSeconds)) return DEFAULT_POLL_INTERVAL_SECONDS * 1_000;
  const ms = rawSeconds * 1_000;
  return Math.min(Math.max(ms, MIN_POLL_MS), MAX_POLL_MS);
}

/** Consecutive network faults tolerated before the attempt is called dead. */
const MAX_CONSECUTIVE_NETWORK_ERRORS = 6;

/** Total redeem attempts on no-answer failures (TIZ-37). */
const MAX_REDEEM_ATTEMPTS = 3;

export interface PairingSessionDeps {
  /** HTTP transport (the real `@phlix/ui` ApiClient in prod; a fake in tests). */
  client: PairingTransport;
  /** Advisory device identity sent on initiate. */
  identity: { deviceName: string; deviceType: string };
  /** Gate: only when true may a status request be issued. */
  isVisible: () => boolean;
  /** The EXISTING token-store seam — the caller wires `useAuthStore().setTokens`. */
  applyTokens: (tokens: RedeemedTokens) => void;
  /**
   * Surface the short code (+ optional absolute expiry, unix seconds).
   * RT-055 (review tizen__exploiter #4): the third argument identifies the
   * session that produced the offer, so a surface holding a SUPERSEDED
   * session can be refused — the panel compares it against its current
   * handle before writing. Without it, a late response from a dead session
   * stamped its code onto the live pairing screen (and the viewer could
   * approve a code whose poller had already exited).
   */
  onCode: (code: string, expiresAtSeconds: number | null, session: PairingSession) => void;
  /** Observe every phase transition (for the on-screen caption). */
  onStatusChange?: (phase: PairingPhase) => void;
  /** Injectable sleeper so tests drive time without fake timers. */
  sleep?: (ms: number) => Promise<void>;
  /** Force a cadence, ignoring any server-published interval (tests / tuning). */
  intervalSeconds?: number;
  /** Injectable clock (unix-ms) for the client-side expiry belt — tests only;
   *  production reads `Date.now()`. */
  now?: () => number;
}

export interface PairingSession {
  /** Run the pairing flow to a terminal phase. Resolves with that phase. */
  run: () => Promise<PairingPhase>;
  /** Abandon (surface navigated away / unmounted). Idempotent. */
  stop: () => void;
  /** True once a terminal phase has been reached or `stop()` was called. */
  isFinished: () => boolean;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Exponential backoff against a ceiling, keyed by the 1-based error count. */
function backoffMs(baseMs: number, consecutiveErrors: number): number {
  const grown = baseMs * 2 ** (consecutiveErrors - 1);
  return Math.min(grown, MAX_BACKOFF_MS);
}

/**
 * Structural read of an HTTP status off a thrown value (Law 2: parse at the
 * boundary). The `@phlix/ui` ApiClient rejects with its `ApiError` (which
 * carries `status`) when the server ANSWERED with a non-2xx, and with
 * `NetworkError`/`TimeoutError` — no `status` at all — when no answer arrived.
 * Reading the property rather than `instanceof`-ing the bundle's classes keeps
 * this module free of upstream class identity and testable with plain fakes.
 */
function httpStatusOf(error: unknown): number | null {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const raw = (error as { status: unknown }).status;
    if (typeof raw === 'number' && Number.isInteger(raw)) return raw;
  }
  return null;
}

/**
 * RT-050 — the statuses that mean "this server DECLINED the quick-connect
 * flow" rather than "the network failed": any answered 4xx the server chose to
 * send (404 unknown route on a pre-quick-connect build, 405, a 400-style
 * refusal). 429 is deliberately EXCLUDED — it is a rate limit, not a
 * capability refusal, and the retry-bearing `error` posture is the honest arm
 * for it. 5xx stays `error` too: the endpoint exists and broke, which a
 * capability message would misrepresent.
 */
function isUnsupportedRefusal(status: number): boolean {
  return status >= 400 && status < 500 && status !== 429;
}

/**
 * Build a single pairing session. The returned `run()` is cancelable via
 * `stop()` at the next await boundary; a second `run()` on the same handle is a
 * programming error, so a fresh session is created per attempt (retry = rebuild).
 */
export function createPairingSession(deps: PairingSessionDeps): PairingSession {
  const sleep = deps.sleep ?? defaultSleep;
  const emit = (phase: PairingPhase): void => deps.onStatusChange?.(phase);

  let stopped = false;
  let finished = false;

  const finish = (phase: PairingPhase): PairingPhase => {
    finished = true;
    emit(phase);
    return phase;
  };

  const handle: PairingSession = {
    isFinished: () => finished,

    stop(): void {
      // Idempotent: a stop after a terminal phase changes nothing.
      stopped = true;
    },

    async run(): Promise<PairingPhase> {
      if (finished || stopped) return finish('abandoned');

      emit('initiating');
      let offer;
      try {
        offer = await initiatePairing(deps.client, deps.identity);
      } catch (error) {
        // RT-050 (review tizen__casualgamer #2): pre-cure, EVERY initiate throw
        // surfaced as "Could not reach the server." — an old server that 404s
        // the unknown quick-connect route blamed a network it never touched.
        // An answered 4xx refusal is now its own calm terminal `unsupported`;
        // no-answer throws (offline/DNS/timeout), 429 and 5xx keep `error`.
        // Either way: no code exists to poll; a calm dead-end, retryable.
        // S-tizen-037 (finding tizen-057): the third arm the comment used to
        // ADMIT as unfixed — a `QuickConnectProtocolError` is the server
        // ANSWERING with a body we cannot read (no code / no secret). That is
        // neither a refusal of the capability nor a failed network, so it ends
        // as its own calm terminal `malformed`. Same-repo class, so
        // `instanceof` is the class identity here, not an upstream pin.
        if (error instanceof QuickConnectProtocolError) {
          return finish('malformed');
        }
        const status = httpStatusOf(error);
        if (status !== null && isUnsupportedRefusal(status)) {
          return finish('unsupported');
        }
        return finish('error');
      }
      // RT-055 (review tizen__exploiter #4): the initiate await opened a
      // window in which the surface could move on (dismiss, re-base,
      // unmount — all call stop() endSession-style). Pre-cure the late offer
      // was published UNCONDITIONALLY after the await: the dead session
      // stamped its code on the live panel and entered `pairing` even though
      // its poll loop exited on the very next check. The stopped re-read
      // closes the publish race at the await boundary; the handle stamp lets
      // the surface reject anything that still arrives out of order.
      if (stopped) return finish('abandoned');
      // The surface is shown the CODE only (RT-058): the pairing secret is the
      // redeem credential and never display text, so the pairing screen — a
      // shoulder, a screenshot, a screen-share — carries no credential at all.
      deps.onCode(offer.code, offer.expiresAtSeconds, handle);
      emit('pairing');

      // Review m17 — CLIENT-SIDE EXPIRY BELT. `expiresAtSeconds` used to be
      // display-only: a server that kept answering `pending` past its own
      // expiry window kept the TV polling (and holding a live pairing UI)
      // indefinitely. Belt rule: derive a wall-clock deadline from the
      // server-issued ABSOLUTE expiry, but only trust it when the locally
      // derived window is POSITIVE — an unpaired TV's clock can be skewed,
      // and a skewed-FAST clock would otherwise expire a genuinely live code
      // client-side. Skewed-SLOW just means the belt never fires and the
      // server's own honest `expired` status stays authoritative (it also
      // bounds a long deadline: no client timer outruns a truthful server).
      const nowMs = () => deps.now?.() ?? Date.now();
      let deadlineAtMs: number | null = null;
      if (typeof offer.expiresAtSeconds === 'number' && Number.isFinite(offer.expiresAtSeconds)) {
        const derivedWindowMs = offer.expiresAtSeconds * 1000 - nowMs();
        if (derivedWindowMs > 0) deadlineAtMs = nowMs() + derivedWindowMs;
      }

      const baseMs = clampPollMs(
        deps.intervalSeconds ?? offer.intervalSeconds ?? DEFAULT_POLL_INTERVAL_SECONDS,
      );

      let consecutiveErrors = 0;
      while (!stopped) {
        if (!deps.isVisible()) {
          // Invisible: re-check later WITHOUT issuing any status request.
          await sleep(HIDDEN_RECHECK_MS);
          continue;
        }

        let status;
        try {
          status = await fetchPairingStatus(deps.client, offer.code);
          consecutiveErrors = 0;
        } catch {
          consecutiveErrors += 1;
          if (consecutiveErrors >= MAX_CONSECUTIVE_NETWORK_ERRORS) {
            return finish('error');
          }
          await sleep(backoffMs(baseMs, consecutiveErrors));
          continue;
        }

        if (status === 'approved') {
          let tokens;
          // TIZ-37: a no-answer throw (offline/DNS/timeout — no HTTP status)
          // on the redeem is retried with the same exponential backoff the
          // status poll uses; an ANSWERED refusal (any status) is final since
          // the pairing is one-shot server-side. Bounded by the same cap.
          let redeemFailures = 0;
          for (;;) {
            try {
              // RT-058: the OFFER is the handle — the secret the initiate answer
              // carried goes straight into the body the server's token() demands,
              // with no re-derivation and no second source for it.
              tokens = await redeemPairingToken(deps.client, offer);
              break;
            } catch (error) {
              // S-tizen-037 (tizen-057): an incomplete token PAIR is a shape
              // error on an ANSWERED success — deterministic, so it must not
              // burn the redeem retry budget and land in the network-blaming
              // `error` arm. Its own class, its own calm terminal.
              if (error instanceof QuickConnectProtocolError) {
                return finish('malformed');
              }
              redeemFailures += 1;
              if (httpStatusOf(error) !== null || redeemFailures >= MAX_REDEEM_ATTEMPTS) {
                return finish('error');
              }
              await sleep(backoffMs(baseMs, redeemFailures));
              if (stopped) return finish('abandoned');
            }
          }
          // TIZ-36: the redeem await opened a window in which the surface could
          // dismiss / re-base / unmount (all call stop()). A stopped session
          // must never land tokens — the viewer chose to stay logged out.
          if (stopped) return finish('abandoned');
          deps.applyTokens(tokens);
          return finish('approved');
        }
        if (status === 'denied') return finish('denied');
        if (status === 'expired') return finish('expired');

        // pending / unknown → hold the cadence and poll again — UNLESS the
        // client-side expiry belt has lapsed (m17): a server past its own
        // window stops being believed from the client side too. Checked AFTER
        // status handling so a live-but-late `approved` still redeems.
        if (deadlineAtMs !== null && nowMs() >= deadlineAtMs) {
          return finish('expired');
        }
        await sleep(baseMs);
      }

      return finish('abandoned');
    },
  };

  // RT-055: a NAMED handle — `run()` can stamp its own identity into the
  // onCode publication (the closure over an anonymous object literal could
  // not reference itself), which is what lets the surface refuse stale
  // writes from superseded sessions.
  return handle;
}

export { TERMINAL_PHASES };
