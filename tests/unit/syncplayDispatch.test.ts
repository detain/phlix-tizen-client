/**
 * S298 — the Tizen load-a-new-title dispatch point (`src/syncplayDispatch.ts`).
 *
 * A delivered `pending_command` / `play_media` frame carries ONLY a media id +
 * title; this module is what turns it into playback: resolve the id through
 * the app's ApiClient, `setCurrent` on the shared @phlix/ui player, `play`,
 * and consume the store slot. Mirrors the ui's Player.vue load path,
 * including the stale-resolution guard (a newer command wins over a slow
 * resolution) and the unresolved fallback (command NOT consumed, host
 * notified).
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license MIT
 */

import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { reactive, nextTick } from 'vue';
import {
  wirePendingPlayMediaDispatcher,
  isPendingCommandStale,
  classifyMediaResolveError,
  PENDING_COMMAND_MAX_SKEW_S,
  PENDING_PLAY_SLOT_TTL_MS,
  type PendingPlayMediaStore,
  type PendingPlayMediaPlayer,
} from '@/syncplayDispatch';
import { parsePendingCommandFrame, type PendingPlayMediaCommand } from '@/api/hubRelay';
import type { MediaItem } from '@phlix/ui';

function command(over: Partial<PendingPlayMediaCommand> = {}): PendingPlayMediaCommand {
  return {
    type: 'pending_command',
    command: 'play_media',
    serverId: 'srv-abc123',
    mediaId: 'media-9',
    title: 'Inception',
    issuedAt: 1_700_000_000,
    source: 'alexa',
    ...over,
  };
}

/**
 * A pinia-shaped store fake: `pendingPlayMedia` is a REACTIVE property on the
 * store object (pinia unwraps state refs onto the store instance exactly this
 * way), so the dispatcher's `watch` getter reacts to assignments the same way
 * it does against the real store.
 */
function fakeStore(): PendingPlayMediaStore {
  const state = reactive<{ pendingPlayMedia: PendingPlayMediaCommand | null }>({
    pendingPlayMedia: null,
  });
  return {
    get pendingPlayMedia() {
      return state.pendingPlayMedia;
    },
    set pendingPlayMedia(command: PendingPlayMediaCommand | null) {
      state.pendingPlayMedia = command;
    },
    consumePendingPlayMedia: vi.fn(() => {
      state.pendingPlayMedia = null;
    }),
  };
}

function fakePlayer(): PendingPlayMediaPlayer & {
  setCurrent: Mock<(media: MediaItem, opts?: { resetPosition?: boolean; streamUrl?: string }) => void>;
  play: Mock<() => void>;
} {
  return {
    setCurrent: vi.fn<(media: MediaItem, opts?: { resetPosition?: boolean; streamUrl?: string }) => void>(),
    play: vi.fn<() => void>(),
  };
}

/** The fixture's `issuedAt` (Unix s) — the pinned "now" of every test below,
 *  so the TIZ-17 staleness guard sees a fresh command unless a test moves it. */
const ISSUED_AT_S = 1_700_000_000;

beforeEach(() => {
  vi.clearAllMocks();
  // Only Date is faked: vue's nextTick (promise microtasks) must stay real.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(ISSUED_AT_S * 1000);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('wirePendingPlayMediaDispatcher — the load-a-new-title path', () => {
  it('loads the resolved title: setCurrent + play + consume', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const item = { id: 'media-9', name: 'Inception', type: 'movie' } as MediaItem;
    const resolveMedia = vi.fn(async () => item);
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player });
    try {
      store.pendingPlayMedia = command();
      await nextTick();
      await nextTick();

      expect(resolveMedia).toHaveBeenCalledWith({ mediaId: 'media-9', title: 'Inception' });
      // phlix-tizen-043 law pin: fresh "play X" contract — restart from zero —
      // and the resolved item's OWN signed stream URL travels with the load
      // (the fixture item carries none → the honest empty write, ui's `?? ""`
      // shape, so a previous title's URL can never ride along).
      expect(player.setCurrent).toHaveBeenCalledWith(item, { resetPosition: true, streamUrl: '' });
      expect(player.play).toHaveBeenCalledTimes(1);
      expect(store.pendingPlayMedia).toBeNull(); // consumed
    } finally {
      unwatch();
    }
  });

  it('carries the resolved item’s own stream_url on the load (phlix-tizen-043)', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const item = {
      id: 'media-9',
      name: 'Inception',
      type: 'movie',
      stream_url: 'https://server.example/signed/media-9.mp4?token=abc',
    } as MediaItem;
    const resolveMedia = vi.fn(async () => item);
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player });
    try {
      store.pendingPlayMedia = command();
      await nextTick();
      await nextTick();

      // No second resolution request, no fabricated URL: the load rides the
      // item the resolver already returned.
      expect(player.setCurrent).toHaveBeenCalledWith(item, {
        resetPosition: true,
        streamUrl: 'https://server.example/signed/media-9.mp4?token=abc',
      });
      expect(player.play).toHaveBeenCalledTimes(1);
    } finally {
      unwatch();
    }
  });

  it('restarts a title that is already loaded — explicit play command wins over resume (phlix-tizen-043 law)', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const item = { id: 'media-9', name: 'Inception', type: 'movie', stream_url: 's://a' } as MediaItem;
    // The viewer is mid-Inception (browse path had it loaded and playing).
    player.setCurrent(item, { resetPosition: false, streamUrl: 's://a' });
    const resolveMedia = vi.fn(async () => item);
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player });
    try {
      store.pendingPlayMedia = command();
      await nextTick();
      await nextTick();

      // The recorded law: a hub/voice "play X" is a fresh-playback contract,
      // so the SAME item is re-loaded with resetPosition TRUE — voice/hub play
      // restarts; resume-from-history stays the browse path's job.
      expect(player.setCurrent).toHaveBeenLastCalledWith(item, { resetPosition: true, streamUrl: 's://a' });
      expect(player.play).toHaveBeenCalledTimes(1);
    } finally {
      unwatch();
    }
  });

  it('leaves the command unconsumed and notifies onUnresolved when resolution returns null', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const onUnresolved = vi.fn();
    const resolveMedia = vi.fn(async () => null);
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player, onUnresolved });
    try {
      store.pendingPlayMedia = command();
      await nextTick();
      await nextTick();

      expect(player.setCurrent).not.toHaveBeenCalled();
      expect(player.play).not.toHaveBeenCalled();
      // S-tizen-037 (tizen-056): an answered body with NO item is an honest
      // `missing` with no raw cause — the refusal now carries its class.
      expect(onUnresolved).toHaveBeenCalledWith(command(), { verdict: 'missing', cause: null });
      expect(store.pendingPlayMedia).toEqual(command()); // NOT consumed
    } finally {
      unwatch();
    }
  });

  it('leaves the command unconsumed and notifies onUnresolved when resolution throws', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const onUnresolved = vi.fn();
    const resolveMedia = vi.fn(async () => {
      throw new Error('fetch failed');
    });
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player, onUnresolved });
    try {
      store.pendingPlayMedia = command();
      await nextTick();
      await nextTick();

      // S-tizen-037 (tizen-056): a status-less throw is the true `unreachable`
      // class — and the raw cause rides along, which the pre-cure `catch`
      // erased entirely.
      expect(onUnresolved).toHaveBeenCalledWith(command(), {
        verdict: 'unreachable',
        cause: 'Error: fetch failed',
      });
      expect(store.pendingPlayMedia).toEqual(command());
    } finally {
      unwatch();
    }
  });

  it('drops a STALE resolution when a newer command replaced the one being resolved', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    // One resolver per command so the test can settle the FIRST (stale) one
    // independently of the second (current) one.
    const resolvers = new Map<string, (item: MediaItem) => void>();
    const resolveMedia = vi.fn(
      ({ mediaId }: { mediaId: string }) =>
        new Promise<MediaItem>((r) => {
          resolvers.set(mediaId, r);
        }),
    );
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player });
    try {
      store.pendingPlayMedia = command({ mediaId: 'media-9' });
      await nextTick();
      // A newer command replaces the pending one while resolution is in flight.
      store.pendingPlayMedia = command({ mediaId: 'media-10', title: 'Tenet' });
      await nextTick();
      resolvers.get('media-9')?.({ id: 'media-9', name: 'Inception' } as MediaItem);
      await nextTick();
      await nextTick();

      // The stale media-9 result must NOT load; the newer command stays pending.
      expect(player.setCurrent).not.toHaveBeenCalled();
      expect(player.play).not.toHaveBeenCalled();
      expect(store.pendingPlayMedia).toEqual(command({ mediaId: 'media-10', title: 'Tenet' }));
    } finally {
      unwatch();
    }
  });

  it('does nothing when the slot is cleared', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const resolveMedia = vi.fn(async () => ({ id: 'media-9' }) as MediaItem);
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player });
    try {
      store.pendingPlayMedia = null;
      await nextTick();
      expect(resolveMedia).not.toHaveBeenCalled();
      expect(player.setCurrent).not.toHaveBeenCalled();
    } finally {
      unwatch();
    }
  });
});

// ── S-tizen-037 (tizen-056) — the refusal carries its CLASS, not just "null" ──

describe('classifyMediaResolveError — the four verdicts (S-tizen-037)', () => {
  it('a status-less throw is the true `unreachable`', () => {
    expect(classifyMediaResolveError(new Error('offline'))).toEqual({
      verdict: 'unreachable',
      cause: 'Error: offline',
    });
  });

  it('an answered 404/410 is `missing` (the title is gone)', () => {
    for (const status of [404, 410]) {
      expect(classifyMediaResolveError(Object.assign(new Error('gone'), { status })).verdict).toBe('missing');
    }
  });

  it('an answered 401/403 is `unauthorized` (reachable server, lost permission)', () => {
    for (const status of [401, 403]) {
      expect(classifyMediaResolveError(Object.assign(new Error('denied'), { status })).verdict).toBe('unauthorized');
    }
  });

  it('any other ANSWERED refusal is `server-error` — never the network-blaming arm', () => {
    for (const status of [429, 500, 503, 400]) {
      expect(classifyMediaResolveError(Object.assign(new Error('broken'), { status })).verdict).toBe('server-error');
    }
  });

  it('a non-integer or non-number status field is read as no answer (structural parse, Law 2)', () => {
    expect(classifyMediaResolveError(Object.assign(new Error('weird'), { status: '404' })).verdict).toBe('unreachable');
    expect(classifyMediaResolveError(Object.assign(new Error('weird'), { status: 4.5 })).verdict).toBe('unreachable');
    expect(classifyMediaResolveError('plain string').verdict).toBe('unreachable');
  });
});

describe('wirePendingPlayMediaDispatcher — distinct verdicts reach the host (S-tizen-037)', () => {
  it('a 404 and a no-answer throw produce DIFFERENT verdicts for the same title', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const seen: string[] = [];
    const onUnresolved = vi.fn((_c: unknown, failure: { verdict: string }) => {
      seen.push(failure.verdict);
    });
    let mode: 'gone' | 'offline' = 'gone';
    const resolveMedia = vi.fn(async () => {
      if (mode === 'gone') throw Object.assign(new Error('not found'), { status: 404 });
      throw new Error('network down');
    });
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player, onUnresolved });
    try {
      store.pendingPlayMedia = command();
      await nextTick();
      await nextTick();
      // The TTL drain clears the slot; re-arm the same command for round two.
      mode = 'offline';
      store.pendingPlayMedia = command({ mediaId: 'media-10' });
      await nextTick();
      await nextTick();

      expect(seen).toEqual(['missing', 'unreachable']);
    } finally {
      unwatch();
    }
  });
});

// ── TIZ-17 — issuedAt staleness guard (generous, symmetric: TV clocks drift) ──

describe('isPendingCommandStale — the bounded skew window', () => {
  const nowMs = ISSUED_AT_S * 1000;

  it('is generous: the bound is ten minutes either way', () => {
    expect(PENDING_COMMAND_MAX_SKEW_S).toBe(600);
  });

  it('accepts a command anywhere inside the window, edges included', () => {
    expect(isPendingCommandStale(ISSUED_AT_S, nowMs)).toBe(false);
    expect(isPendingCommandStale(ISSUED_AT_S - 600, nowMs)).toBe(false);
    expect(isPendingCommandStale(ISSUED_AT_S + 600, nowMs)).toBe(false);
  });

  it('rejects a command older than the window', () => {
    expect(isPendingCommandStale(ISSUED_AT_S - 601, nowMs)).toBe(true);
  });

  it('rejects a command dated further in the future than the window (unit error / broken clock)', () => {
    expect(isPendingCommandStale(ISSUED_AT_S + 601, nowMs)).toBe(true);
    // A milliseconds-for-seconds unit slip lands far in the future.
    expect(isPendingCommandStale(ISSUED_AT_S * 1000, nowMs)).toBe(true);
  });

  it('honors an explicit bound', () => {
    expect(isPendingCommandStale(ISSUED_AT_S - 31, nowMs, 30)).toBe(true);
    expect(isPendingCommandStale(ISSUED_AT_S - 30, nowMs, 30)).toBe(false);
  });
});

describe('wirePendingPlayMediaDispatcher — stale-frame rejection (TIZ-17)', () => {
  it('drops a stale command: no resolve, no playback, slot consumed, onStale notified', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const onStale = vi.fn();
    const onUnresolved = vi.fn();
    const resolveMedia = vi.fn(async () => ({ id: 'media-9' }) as MediaItem);
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player, onStale, onUnresolved });
    try {
      const stale = command({ issuedAt: ISSUED_AT_S - PENDING_COMMAND_MAX_SKEW_S - 1 });
      store.pendingPlayMedia = stale;
      await nextTick();
      await nextTick();

      expect(resolveMedia).not.toHaveBeenCalled();
      expect(player.setCurrent).not.toHaveBeenCalled();
      expect(player.play).not.toHaveBeenCalled();
      expect(store.consumePendingPlayMedia).toHaveBeenCalledTimes(1);
      expect(store.pendingPlayMedia).toBeNull(); // can never start later
      expect(onStale).toHaveBeenCalledWith(stale);
      expect(onUnresolved).not.toHaveBeenCalled();
    } finally {
      unwatch();
    }
  });

  it('drops a command dated beyond the window in the future', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const resolveMedia = vi.fn(async () => ({ id: 'media-9' }) as MediaItem);
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player });
    try {
      store.pendingPlayMedia = command({ issuedAt: ISSUED_AT_S + PENDING_COMMAND_MAX_SKEW_S + 1 });
      await nextTick();
      await nextTick();

      expect(resolveMedia).not.toHaveBeenCalled();
      expect(player.play).not.toHaveBeenCalled();
      expect(store.pendingPlayMedia).toBeNull();
    } finally {
      unwatch();
    }
  });

  it('still plays a command from a drifted-but-sane clock (inside the window)', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const item = { id: 'media-9', name: 'Inception', type: 'movie' } as MediaItem;
    const resolveMedia = vi.fn(async () => item);
    const onStale = vi.fn();
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player, onStale });
    try {
      store.pendingPlayMedia = command({ issuedAt: ISSUED_AT_S - 9 * 60 }); // 9 min behind
      await nextTick();
      await nextTick();

      expect(onStale).not.toHaveBeenCalled();
      // Same fresh-play load as the primary path (phlix-tizen-043 shape):
      // restart from zero + the item's own (here absent → empty) stream URL.
      expect(player.setCurrent).toHaveBeenCalledWith(item, { resetPosition: true, streamUrl: '' });
      expect(player.play).toHaveBeenCalledTimes(1);
    } finally {
      unwatch();
    }
  });

  it('reads the injected clock seam instead of Date.now', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const resolveMedia = vi.fn(async () => ({ id: 'media-9' }) as MediaItem);
    const onStale = vi.fn();
    // System time says fresh; the seam says an hour later — the seam wins.
    const now = vi.fn(() => (ISSUED_AT_S + 3600) * 1000);
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player, onStale, now });
    try {
      store.pendingPlayMedia = command();
      await nextTick();
      await nextTick();

      expect(now).toHaveBeenCalled();
      expect(onStale).toHaveBeenCalledWith(command());
      expect(resolveMedia).not.toHaveBeenCalled();
    } finally {
      unwatch();
    }
  });
});

// ── phlix-tizen-046 consumer gate — every dispatched command carries a REAL stamp ──

/** The hub's SNAKE_CASE wire frame (PendingCommandDispatcher shape) without
 *  `issued_at` — the exact omission the parse boundary used to default to "now". */
const WIRE_FRAME = {
  type: 'pending_command',
  command: 'play_media',
  server_id: 'srv-abc123',
  media_id: 'media-9',
  title: 'Inception',
  source: 'alexa',
};

describe('phlix-tizen-046 — the parse boundary never forwards an un-stamped command', () => {
  // The TIZ-17 staleness gate above only has teeth if every command reaching
  // the dispatcher carries a real stamp. These run the REAL
  // `parsePendingCommandFrame` over the wire shape to pin that premise HERE,
  // at the consumer file: under phlix-tizen-046 the omitted stamp is refused
  // at the parse boundary, so no command object is ever produced for the
  // dispatcher to (falsely) see as fresh.
  it('an issued_at-less wire frame parses to null — nothing reaches the dispatcher', () => {
    expect(parsePendingCommandFrame(WIRE_FRAME)).toBeNull();
  });

  it('the same frame WITH the stamp parses to exactly the command the gate judges fresh', () => {
    const parsed = parsePendingCommandFrame({ ...WIRE_FRAME, issued_at: ISSUED_AT_S });
    expect(parsed).toEqual(command());
    expect(isPendingCommandStale(parsed!.issuedAt, ISSUED_AT_S * 1000)).toBe(false);
  });
});

// ── phlix-tizen-058 — the unresolved-slot TTL: a dead title cannot pin the slot ──

describe('wirePendingPlayMediaDispatcher — unresolved-slot TTL (phlix-tizen-058)', () => {
  // These tests fake the FULL timer set (setTimeout + Date): the file-level
  // hook only fakes Date so vue's real-microtask flush stays honest, but a
  // TTL drain is by definition a timer test. Same in-test override the
  // ActionToastOverlay suite already proves out.
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(ISSUED_AT_S * 1000);
  });

  it('the bound is stated: 30s, an order of magnitude below the staleness window', () => {
    expect(PENDING_PLAY_SLOT_TTL_MS).toBe(30_000);
    expect(PENDING_PLAY_SLOT_TTL_MS).toBeLessThan(PENDING_COMMAND_MAX_SKEW_S * 1000);
  });

  it('drains the slot exactly TTL after an unresolved refusal — silently, once', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const onUnresolved = vi.fn();
    const resolveMedia = vi.fn(async () => null);
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player, onUnresolved });
    try {
      store.pendingPlayMedia = command();
      await nextTick();
      await nextTick();
      expect(onUnresolved).toHaveBeenCalledTimes(1);
      expect(store.pendingPlayMedia).toEqual(command()); // held within the window

      vi.advanceTimersByTime(PENDING_PLAY_SLOT_TTL_MS - 1);
      await nextTick();
      expect(store.consumePendingPlayMedia).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      await nextTick();
      await nextTick();
      expect(store.consumePendingPlayMedia).toHaveBeenCalledTimes(1);
      expect(store.pendingPlayMedia).toBeNull();
      // The expiry is SILENT: the notice lane already fired at refusal time.
      expect(onUnresolved).toHaveBeenCalledTimes(1);
      // Draining is not playing.
      expect(player.setCurrent).not.toHaveBeenCalled();
      expect(player.play).not.toHaveBeenCalled();
    } finally {
      unwatch();
    }
  });

  it('a successful load arms NO drain: consume stays exactly one call across the window', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const onUnresolved = vi.fn();
    const resolveMedia = vi.fn(async () => ({ id: 'media-9', name: 'Inception', type: 'movie' }) as MediaItem);
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player, onUnresolved });
    try {
      store.pendingPlayMedia = command();
      await nextTick();
      await nextTick();
      expect(store.consumePendingPlayMedia).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(PENDING_PLAY_SLOT_TTL_MS * 2);
      await nextTick();
      expect(store.consumePendingPlayMedia).toHaveBeenCalledTimes(1);
      expect(onUnresolved).not.toHaveBeenCalled();
    } finally {
      unwatch();
    }
  });

  it('the stale path arms NO drain: its immediate consume is the only one', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const onStale = vi.fn();
    const onUnresolved = vi.fn();
    const resolveMedia = vi.fn(async () => null);
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player, onStale, onUnresolved });
    try {
      store.pendingPlayMedia = command({ issuedAt: ISSUED_AT_S - PENDING_COMMAND_MAX_SKEW_S - 1 });
      await nextTick();
      await nextTick();
      expect(onStale).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(PENDING_PLAY_SLOT_TTL_MS * 2);
      await nextTick();
      expect(store.consumePendingPlayMedia).toHaveBeenCalledTimes(1);
      expect(onUnresolved).not.toHaveBeenCalled();
    } finally {
      unwatch();
    }
  });

  it('a replacement command un-arms the old drain and owns the slot until its OWN window ends', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const onUnresolved = vi.fn();
    const resolveMedia = vi.fn(async () => null);
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player, onUnresolved });
    try {
      const first = command({ mediaId: 'media-9' });
      store.pendingPlayMedia = first;
      await nextTick();
      await nextTick();
      expect(onUnresolved).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(10_000);
      const second = command({ mediaId: 'media-10', title: 'Tenet' });
      store.pendingPlayMedia = second;
      await nextTick();
      await nextTick();
      expect(onUnresolved).toHaveBeenCalledTimes(2);

      // 21s after the first refusal (= 11s into the second command's own
      // window) the FIRST drain must not fire: it was un-armed on arrival.
      vi.advanceTimersByTime(11_000);
      await nextTick();
      expect(store.consumePendingPlayMedia).not.toHaveBeenCalled();

      // 19s later the SECOND command's own window closes: its drain consumes.
      vi.advanceTimersByTime(19_000);
      await nextTick();
      await nextTick();
      expect(store.consumePendingPlayMedia).toHaveBeenCalledTimes(1);
      expect(store.pendingPlayMedia).toBeNull();
    } finally {
      unwatch();
    }
  });

  it('teardown un-arms a pending drain AND drains the slot itself (S-tizen-005)', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    const onUnresolved = vi.fn();
    const resolveMedia = vi.fn(async () => null);
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player, onUnresolved });
    store.pendingPlayMedia = command();
    await nextTick();
    await nextTick();
    expect(store.pendingPlayMedia).toEqual(command()); // held within the window
    unwatch();
    // S-tizen-005 reverses the old "slot survives the unwire" posture: a
    // command held at teardown is consumed by it, silently and exactly
    // once — the refusal notice already fired, the drain adds no second one.
    expect(store.consumePendingPlayMedia).toHaveBeenCalledTimes(1);
    expect(store.pendingPlayMedia).toBeNull();
    expect(onUnresolved).toHaveBeenCalledTimes(1);
    // The TTL drain is un-armed: surviving the window cannot double-consume.
    vi.advanceTimersByTime(PENDING_PLAY_SLOT_TTL_MS * 2);
    await nextTick();
    expect(store.consumePendingPlayMedia).toHaveBeenCalledTimes(1);
    expect(player.setCurrent).not.toHaveBeenCalled();
    expect(player.play).not.toHaveBeenCalled();
  });
});

// ── S-tizen-005 — a resolveMedia in flight across unwire never plays ──

describe('wirePendingPlayMediaDispatcher — teardown drains in-flight dispatch (S-tizen-005)', () => {
  it('resolveMedia in flight across unwire: slot cleared, no auto-start under the next identity', async () => {
    const store = fakeStore();
    const player = fakePlayer();
    // One manual resolver: the test unwires while the promise is still in
    // flight — the exact sign-out/rebind race the finding names.
    const resolvers = new Map<string, (item: MediaItem) => void>();
    const resolveMedia = vi.fn(
      ({ mediaId }: { mediaId: string }) =>
        new Promise<MediaItem>((r) => {
          resolvers.set(mediaId, r);
        }),
    );
    const unwatch = wirePendingPlayMediaDispatcher(store, { resolveMedia, player });
    store.pendingPlayMedia = command();
    await nextTick();
    expect(resolveMedia).toHaveBeenCalledTimes(1);

    // Unwire mid-flight: the drain consumes the slot at teardown.
    unwatch();
    expect(store.pendingPlayMedia).toBeNull();
    expect(store.consumePendingPlayMedia).toHaveBeenCalledTimes(1);

    // The late resolution settles against the dead wiring — dropped.
    resolvers.get('media-9')?.({ id: 'media-9', name: 'Inception', type: 'movie' } as MediaItem);
    await nextTick();
    await nextTick();
    expect(player.setCurrent).not.toHaveBeenCalled();
    expect(player.play).not.toHaveBeenCalled();
    expect(store.consumePendingPlayMedia).toHaveBeenCalledTimes(1); // no second consume

    // The NEXT identity's wiring sees the cleared slot and starts nothing:
    // a command adopted under the old identity cannot ride into the new one.
    const nextPlayer = fakePlayer();
    const nextResolve = vi.fn(async () => ({ id: 'media-9' }) as MediaItem);
    const unwireNext = wirePendingPlayMediaDispatcher(store, { resolveMedia: nextResolve, player: nextPlayer });
    await nextTick();
    await nextTick();
    expect(nextResolve).not.toHaveBeenCalled();
    expect(nextPlayer.setCurrent).not.toHaveBeenCalled();
    expect(nextPlayer.play).not.toHaveBeenCalled();
    unwireNext();
  });
});
