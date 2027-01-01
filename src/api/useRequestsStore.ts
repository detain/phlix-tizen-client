/**
 * Ref-counted request-dedup store (S530 — AD-15).
 *
 * One in-flight call per `JSON.stringify(args)` key. Concurrent identical
 * requests COALESCE onto a single underlying fetch whose result fans out to
 * every subscriber; when the last subscriber leaves the entry auto-evicts (so a
 * later, non-overlapping request re-fetches honestly), unless the key was
 * flagged `persistent`. `refresh()` re-runs the key's fetcher but COALESCES
 * repeated triggers fired inside a `refreshIn(ms)` window into one refetch, and
 * an initialization gate (`isReady`) lets boot code refuse to act on a null that
 * merely means "the first reply has not landed yet" instead of "it resolved
 * empty".
 *
 * ## TN-8 hard law — reuse the T-07 generation idiom, add no second mechanism
 *
 * Superseded replies are dropped with the EXACT `++gen` / `gen !== cur` pattern
 * proven live in the S501-era `ChapterOverlay.vue` / `SkipIntroOverlay.vue` (T-07; those host overlays were since deleted by RT-100 — the idiom outlived them and is the ONLY race defense here): every
 * fetch mints `const gen = ++entry.gen`, and only a reply whose `gen` is still
 * `entry.gen` at settle-time is published. Coalescing SUBSUMES late-arrival
 * dropping (joiners share one promise), so the generation guard is the only place
 * a result can be discarded — there is deliberately NO AbortController race, no
 * second `version`/`epoch` counter, no mutex. `tests/unit/useRequestsStore.test.ts`
 * greps this file to keep that guarantee from silently eroding.
 *
 * ## Server-base generation — the key is (base, args), not `args` alone (056)
 *
 * Review phlix-tizen-056 (S-tizen-45): keying entries on `args` alone left a
 * coalescing hole across a Connect re-point — a `request`/`subscribe` join fired
 * AFTER the base switch silently shared the in-flight promise that was still
 * dialing the PRE-switch server (valid generation, stale origin), and `refresh()`
 * rewrote the old entry's fetcher in place. The cure binds the entry-key space to
 * an opaque SERVER-BASE GENERATION the host announces via
 * `setServerBaseGeneration` (same connection-change family as S-tizen-03's relay
 * rewire / identity reset, phlix-tizen-003/009). S-tizen-45 landed the MECHANISM;
 * S-tizen-002 landed the HOST — `src/main.ts` seeds the persisted base at boot and
 * re-announces from `onConnectionChange` on every re-point and clear, stamping
 * `base#epoch` (epoch bumped only on an actual base change) so a return to a
 * previously-used base opens a fresh partition instead of rejoining the retired
 * epoch's in-flight fetch. The stamp stays opaque here — this module still never
 * parses a URL: every key is parsed with the
 * current generation, so a post-switch call opens its OWN entry and the retired
 * partition's in-flight replies can only reach the subscribers that joined under
 * it. This is deliberately NOT a second race defense and adds no drop site — the
 * per-entry T-07 guard above remains the ONLY place a result is discarded; the
 * generation only decides WHICH entry a call coalesces onto at the key boundary,
 * and the store never inspects the stamp beyond string identity (it stays
 * transport-agnostic: the host passes the sanitized address or counter, this
 * module never parses a URL).
 *
 * This is request DEDUP / COALESCING, not a cache (S519 no-second-cache precedent
 * holds): nothing here keeps a value after its last subscriber departs, and it is
 * the request layer only — `@phlix/ui`'s `useMediaItemCache` SWR single-item cache
 * is deliberately NOT forked here. Era law: no new routes / contracts / server
 * change — the store is transport-agnostic over an injected `fetcher` and never
 * touches the wire or a URL literal itself.
 *
 * ## The account dimension — a caller-side key law, not a store mechanism (007)
 *
 * Review phlix-tizen-007 (S-tizen-007): a per-person endpoint must not coalesce
 * across people. `GET /api/v1/me/recommendations` is served per account, yet its
 * call site keyed on `{kind, limit}` alone, so an A→B identity swap inside the
 * coalesce window let B's join ride A's in-flight fetch and hand A's payload
 * (including signed streamUrls) to B. The cure is deliberately NOT a new store
 * concept: the store still partitions on `JSON.stringify(args)` plus the server
 * base above, and the CALLER puts the account in `args` — see
 * `src/screens/RecommendationsScreen.vue`. `src/main.ts`'s identity watch also
 * calls `clear()` on every identity transition as the hygiene leg, so a key that
 * carries no account dimension cannot outlive the person who created it.
 *
 * DECISION on the id-less session (finding phlix-tizen-060): the account value is
 * `auth.isLoggedIn ? (auth.user?.id ?? 'session') : null` — the SAME expression
 * main.ts's identity watch already computes, kept byte-identical so the two legs
 * can never disagree. The `'session'` sentinel therefore collapses every
 * logged-in session whose `user.id` is absent into ONE partition, which is
 * ACCEPTED, not fixed: the server's `/me` surface resolves the person from the
 * bearer token, never from a client-side id, so a client that cannot name the
 * person cannot tell two such persons apart at any seam — inventing a second
 * discriminator here (a token fingerprint, a profile hash) would be a fabricated
 * identity claim of exactly the class `docs/runtime-floor.md` forbids, and the
 * sealed `@phlix/ui` auth store exposes no richer field to key on. The residual
 * exposure is bounded to the coalesce window of an id-less session, and the
 * identity watch's `clear()` fires on any transition that DOES carry an id, so
 * an id-less→id-ful swap is split by both legs. If `@phlix/ui` ever publishes a
 * stable per-person identifier for id-less sessions, the sentinel is the single
 * line to retire — and this paragraph names it.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

import { describeThrown, recordDiagnosticsFailure } from '../runtimeDiagnostics';

/**
 * S-tizen-037 (finding tizen-058) — the SHARED ERROR SINK for detached lanes.
 *
 * `subscribe()` and `refresh()` start fetches nobody awaits: the rejection had
 * nowhere to surface, and pre-cure the three detached lanes ended in a bare
 * `catch(() => undefined)` — the failure simply vanished. They now log through
 * `recordDiagnosticsFailure`, the same bounded on-device ring the music-store
 * lanes already feed (S-tizen-51 doctrine: a handled failure keeps its raw
 * cause on-device with the failing lane as context; the ring never throws, is
 * burst-suppressed and capped, so a persistently failing fetcher cannot become
 * a write storm). The lane tag names which detached arm failed; a superseded
 * generation's rejection may still land here once — bounded, and honest about
 * a real failed attempt.
 */
function logDetachedFailure(lane: string, error: unknown): void {
  recordDiagnosticsFailure({ kind: 'error', message: `${describeThrown(error)} (requests.${lane})` });
}

/** A zero-arg thunk that performs the underlying (async) work for a key. */
export type Fetcher<T> = () => Promise<T>;

export interface RequestOptions {
  /** Keep the entry after its last subscriber leaves (never auto-evict). */
  readonly persistent?: boolean;
  /** Coalescing window in ms for `refresh()`; repeated triggers inside it collapse to one. */
  readonly refreshIn?: number;
}

/** Options with defaults resolved — the shape an entry actually carries. */
interface ResolvedOptions {
  persistent: boolean;
  refreshIn: number;
}

interface Entry {
  readonly key: string;
  readonly subscribers: Set<symbol>;
  options: ResolvedOptions;
  /** Latest fetcher, so `refresh()` can re-run the key without the caller re-supplying it. */
  fetcher: Fetcher<unknown> | null;
  /** T-07 generation counter — bumped on every fetch; stale replies are the ones that miss the current value. */
  gen: number;
  /** The single shared in-flight promise for the current generation, or null when idle. */
  inFlight: Promise<unknown> | null;
  /** True once a current-generation reply has landed (the init gate). */
  ready: boolean;
  /** Pending coalesced-refresh timer, if one is armed. */
  refreshTimer: ReturnType<typeof setTimeout> | null;
}

/** Resolve request options to the entry's internal shape (defaults: transient, immediate). */
function resolveOptions(opts: RequestOptions | undefined): ResolvedOptions {
  return {
    persistent: opts?.persistent === true,
    refreshIn: typeof opts?.refreshIn === 'number' && opts.refreshIn > 0 ? opts.refreshIn : 0,
  };
}

/**
 * Parse the dedup key at the boundary. A non-serialisable `args` (a function, a
 * BigInt, a circular structure) throws HERE, loudly, before any fetch starts —
 * the caller gets a clear error instead of a silently-unshared request (Law 4).
 * The server-base generation (056) is the key's FIRST component: a non-null
 * generation is JSON-stringified and NUL-joined ahead of the args key, so a call
 * can only ever join an entry created under the same generation, and a
 * generation string can never splice into — or collide with — an args key.
 * `null` is the unbound boot default and keeps the legacy bare-`args` key space
 * byte-identical (TN-8: this picks WHICH entry a call joins; it is not a second
 * race defense and adds no drop site).
 */
function keyOf(args: unknown, serverBaseGeneration: string | null): string {
  const argsKey = JSON.stringify(args);
  return serverBaseGeneration === null
    ? argsKey
    : `${JSON.stringify(serverBaseGeneration)}\u0000${argsKey}`;
}

/**
 * The ref-counted request-dedup store. Returned by both the module singleton
 * (`useRequestsStore`, what production consumers share) and the factory
 * (`createRequestsStore`, what the suite injects for total isolation).
 */
export interface RequestsStore {
  /**
   * Join-or-start the in-flight call for `args`. Concurrent identical calls
   * resolve from ONE underlying `fetcher` invocation; every caller is a transient
   * subscriber for the life of the await.
   */
  request<T>(args: unknown, fetcher: Fetcher<T>, opts?: RequestOptions): Promise<T>;
  /**
   * Register a long-lived subscriber that receives EVERY published result for
   * `args` (initial fetch included). Returns an unsubscribe fn that releases the
   * reference; the entry evicts once the last subscriber leaves (unless persistent).
   */
  subscribe<T>(args: unknown, fetcher: Fetcher<T>, onResult: (value: T) => void, opts?: RequestOptions): () => void;
  /**
   * Re-run `args`' fetcher. Calls inside a `refreshIn(ms)` window COALESCE into a
   * single refetch. A superseded reply is dropped via the T-07 generation guard.
   */
  refresh<T>(args: unknown, fetcher: Fetcher<T>, opts?: RequestOptions): void;
  /** Init gate — TRUE only once a current-generation reply has actually landed. */
  isReady(args: unknown): boolean;
  /** Number of live subscribers for `args` (introspection seam for the suite). */
  subscriberCount(args: unknown): number;
  /**
   * Bind the entry-key space to the current SERVER-BASE generation (056): pass
   * the sanitized address (or any opaque string the host maintains) whenever the
   * connection is (re-)established — at boot with the persisted base and from the
   * `onConnectionChange` callback on every Connect re-point (S-tizen-03 family).
   * Calls after a change never join entries created under a previous generation,
   * so a post-switch joiner cannot be served an in-flight reply from the old
   * server. Passing the SAME value keeps the current key space (announcing an
   * unchanged base is identity, not a reset); `null` returns to the unbound
   * default (boot state / cleared connection) and stops any further joins into
   * entries that were created under the retired generation. In-flight work of
   * retired entries is NOT cancelled (TN-8 forbids an abort mechanism here):
   * their replies fan out only to the subscribers that joined under them, and
   * they evict normally once those depart.
   */
  setServerBaseGeneration(generation: string | null): void;
  /** Drop every entry and cancel every pending refresh timer. */
  clear(): void;
}

/**
 * Build an isolated store. Pure over its own closure — no ambient globals except
 * `setTimeout`/`clearTimeout` (which the suite fakes).
 */
export function createRequestsStore(): RequestsStore {
  const entries = new Map<string, Entry>();
  // Per-symbol fan-out sink, kept beside (not inside) the subscriber SET so the set
  // stays a plain ref-count and a one-shot `request` needs no listener of its own.
  const listeners = new Map<symbol, (value: unknown) => void>();
  // Current server-base generation (056): the first component of every entry key
  // parsed here. `null` is the unbound boot default — with it the key space is
  // byte-identical to the legacy args-only behavior (TN-8: this only picks
  // WHICH entry a call joins; it is not a second race defense and adds no drop
  // site). The host announces a new value on every Connect re-point.
  let serverBaseGeneration: string | null = null;

  function getOrCreate(args: unknown, opts: RequestOptions | undefined): Entry {
    const key = keyOf(args, serverBaseGeneration);
    const existing = entries.get(key);
    if (existing) {
      existing.options = resolveOptions(opts);
      return existing;
    }
    const entry: Entry = {
      key,
      subscribers: new Set(),
      options: resolveOptions(opts),
      fetcher: null,
      gen: 0,
      inFlight: null,
      ready: false,
      refreshTimer: null,
    };
    entries.set(key, entry);
    return entry;
  }

  /** Fan a settled current-generation value out to every live `subscribe` sink. */
  function fanOut(entry: Entry, value: unknown): void {
    for (const sub of entry.subscribers) {
      const listener = listeners.get(sub);
      if (listener) listener(value);
    }
  }

  /** Release one reference; evict the entry once nothing holds it and none is pending. */
  function release(entry: Entry, sub: symbol): void {
    entry.subscribers.delete(sub);
    listeners.delete(sub);
    if (entry.subscribers.size > 0) return;
    if (entry.options.persistent) return;
    if (entry.inFlight) return;
    if (entry.refreshTimer) return;
    if (entries.get(entry.key) === entry) entries.delete(entry.key);
  }

  /** Start a new generation for `entry` and run its fetcher. */
  function run(entry: Entry): Promise<unknown> {
    const fetcher = entry.fetcher;
    if (!fetcher) return Promise.reject(new Error('requests store: run() called with no fetcher'));
    const gen = ++entry.gen; // T-07: mint a new generation for this attempt.
    const promise = fetcher().then(
      (value) => {
        if (gen !== entry.gen) return value; // superseded by a newer generation — do not publish
        entry.ready = true;
        entry.inFlight = null;
        fanOut(entry, value);
        return value;
      },
      (error: unknown) => {
        if (gen !== entry.gen) throw error; // superseded — swallow into the newer attempt
        entry.inFlight = null;
        throw error;
      },
    );
    entry.inFlight = promise;
    return promise;
  }

  function request<T>(args: unknown, fetcher: Fetcher<T>, opts?: RequestOptions): Promise<T> {
    const entry = getOrCreate(args, opts);
    entry.fetcher = fetcher as Fetcher<unknown>;
    const sub = Symbol(entry.key);
    entry.subscribers.add(sub);

    const shared = entry.inFlight ?? run(entry);
    return shared.then(
      (value) => {
        release(entry, sub);
        return value as T;
      },
      (error: unknown) => {
        release(entry, sub);
        throw error;
      },
    );
  }

  function subscribe<T>(
    args: unknown,
    fetcher: Fetcher<T>,
    onResult: (value: T) => void,
    opts?: RequestOptions,
  ): () => void {
    const entry = getOrCreate(args, opts);
    entry.fetcher = fetcher as Fetcher<unknown>;
    const sub = Symbol(entry.key);
    listeners.set(sub, onResult as (value: unknown) => void);
    entry.subscribers.add(sub);

    if (!entry.inFlight) void run(entry).catch((error: unknown) => logDetachedFailure('subscribe', error));

    let active = true;
    return () => {
      if (!active) return;
      active = false;
      release(entry, sub);
    };
  }

  function refresh<T>(args: unknown, fetcher: Fetcher<T>, opts?: RequestOptions): void {
    const entry = getOrCreate(args, opts);
    entry.fetcher = fetcher as Fetcher<unknown>;

    const window = entry.options.refreshIn;
    if (window <= 0) {
      void run(entry).catch((error: unknown) => logDetachedFailure('refresh', error));
      return;
    }
    // Coalesce: a refresh already scheduled inside the window wins — do not arm a second.
    if (entry.refreshTimer) return;
    entry.refreshTimer = setTimeout(() => {
      entry.refreshTimer = null;
      void run(entry).catch((error: unknown) => logDetachedFailure('refresh.scheduled', error));
    }, window);
  }

  function isReady(args: unknown): boolean {
    return entries.get(keyOf(args, serverBaseGeneration))?.ready === true;
  }

  function subscriberCount(args: unknown): number {
    return entries.get(keyOf(args, serverBaseGeneration))?.subscribers.size ?? 0;
  }

  /**
   * Announce the current server-base generation (056) — see the RequestsStore
   * docblock. Fail loud at the boundary: a non-string, non-null value is a
   * programming error (Law 4). Re-announcing the SAME value is identity — the
   * current key space stays joinable, so a host whose connection callback fires
   * repeatedly with an unchanged base is harmless.
   */
  function setServerBaseGeneration(generation: string | null): void {
    if (generation !== null && typeof generation !== 'string') {
      throw new TypeError('useRequestsStore: server-base generation must be a string or null');
    }
    serverBaseGeneration = generation;
  }

  function clear(): void {
    for (const entry of entries.values()) {
      if (entry.refreshTimer) clearTimeout(entry.refreshTimer);
    }
    entries.clear();
    listeners.clear();
  }

  return { request, subscribe, refresh, isReady, subscriberCount, setServerBaseGeneration, clear };
}

/**
 * The shared production instance. Every consumer that calls `useRequestsStore()`
 * gets the SAME dedup map, so a double-ENTER from one surface and a re-drill from
 * another coalesce together — which is the point of a request store.
 */
let singleton: RequestsStore | null = null;

export function useRequestsStore(): RequestsStore {
  if (!singleton) singleton = createRequestsStore();
  return singleton;
}
