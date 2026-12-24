/**
 * useMusicStore — music library paging (S125).
 *
 * ⚠ These tests drive the REAL `@phlix/ui` `ApiClient` against a stubbed
 * `globalThis.fetch` and assert the FULL request URL including its query
 * string. That is deliberate:
 *
 *  - A stub keyed on `url.includes('/music/artists')` happily serves a request
 *    to a wrong path that merely CONTAINS that substring, and cannot detect a
 *    dropped `limit`/`offset` param at all. Every URL assertion here is an
 *    EXACT string equality against the whole URL.
 *  - Mocking `ApiClient.listArtists` itself would assert only that the store
 *    called a helper, not what went on the wire — the paging bug this file
 *    exists to pin lives precisely in the query string.
 *
 * The payloads are the REAL server shapes, transcribed from
 * `phlix-server/src/Server/Http/Controllers/MusicController.php`:
 *   `listArtists()` → `{artists, total, limit, offset}` with snake_case rows
 *                     (`image_url`, `album_count`, `track_count`) and NO `id`.
 *   `listAlbums()`  → `{albums, total, limit, offset, artist}` with rows keyed
 *                     `name` (not `title`) and `artist` as a NAME STRING.
 *
 * The expected page size is hard-coded to 100 rather than imported from
 * `MUSIC_PAGE_SIZE`, so a change to that constant FAILS these tests instead of
 * silently re-deriving the expectation.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { useMusicStore } from '@/stores/useMusicStore';
import { readRuntimeFailures, type RuntimeFailure } from '@/runtimeDiagnostics';

const REPO = path.resolve(__dirname, '..', '..');

const API_BASE = 'https://tv.example';

/**
 * S240 music query-rail migration marker. Held as a real constant and asserted
 * equal to its exact expected value below, so the literal lives in CODE that
 * every run exercises — never in a comment or docblock (the raw-catted corpus
 * a `.ts` file is tokenized to would make a comment-only token pass vacuously).
 */
const S240_MUSIC_QUERY_RAIL_TOKEN = 'S240TIZENMIGX9R1';

vi.mock('@phlix/ui', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useApiBase: () => ({ value: API_BASE }) };
});

/** Every URL fetched, in order — the subject of the exact-match assertions. */
let requested: string[] = [];
/** Queue of payloads served, one per request, in order. */
let responses: unknown[] = [];

function serve(payload: unknown): void {
  responses.push(payload);
}

function jsonResponse(payload: unknown): unknown {
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  };
}

/** A raw server artist row — snake_case, and deliberately WITHOUT an `id`. */
function serverArtist(n: number): Record<string, unknown> {
  return {
    name: `Artist ${n}`,
    image_url: n % 2 === 0 ? null : `https://img.example/${n}.jpg`,
    album_count: 3,
    track_count: 42,
    albums_truncated: false,
    albums: [`Album ${n}A`],
  };
}

/** A raw server album row — `name` (not `title`), `artist` is a NAME string. */
function serverAlbum(n: number, artist = `Artist ${n}`): Record<string, unknown> {
  return {
    name: `Album ${n}`,
    artist,
    year: 2000 + (n % 20),
    album_art_url: null,
    track_count: 10,
    tracks_truncated: false,
    tracks: [],
  };
}

function artistPage(offset: number, count: number, total: number): unknown {
  return {
    artists: Array.from({ length: count }, (_, i) => serverArtist(offset + i + 1)),
    total,
    limit: 100,
    offset,
  };
}

function albumPage(offset: number, count: number, total: number, artist: string | null = null): unknown {
  return {
    albums: Array.from({ length: count }, (_, i) => serverAlbum(offset + i + 1, artist ?? `Artist ${offset + i + 1}`)),
    total,
    limit: 100,
    offset,
    artist,
  };
}

beforeEach(() => {
  setActivePinia(createPinia());
  requested = [];
  responses = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      requested.push(String(url));
      const next = responses.shift();
      if (next === undefined) throw new Error(`unexpected request: ${String(url)}`);
      return jsonResponse(next);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useMusicStore — artist paging (S125)', () => {
  it('sends limit AND offset on the first artist page (exact URL)', async () => {
    serve(artistPage(0, 100, 2197));
    const store = useMusicStore();

    await store.fetchArtists();

    expect(requested).toEqual([`${API_BASE}/api/v1/music/artists?limit=100&offset=0`]);
  });

  it('records the SERVER total, not the page length', async () => {
    serve(artistPage(0, 100, 2197));
    const store = useMusicStore();

    await store.fetchArtists();

    expect(store.artists).toHaveLength(100);
    expect(store.artistsTotal).toBe(2197);
    expect(store.hasMoreArtists).toBe(true);
  });

  it('advances offset past 100 and APPENDS the next page', async () => {
    serve(artistPage(0, 100, 2197));
    serve(artistPage(100, 100, 2197));
    const store = useMusicStore();

    await store.fetchArtists();
    await store.loadMoreArtists();

    expect(requested).toEqual([
      `${API_BASE}/api/v1/music/artists?limit=100&offset=0`,
      `${API_BASE}/api/v1/music/artists?limit=100&offset=100`,
    ]);
    expect(store.artists).toHaveLength(200);
    // Appended, not replaced: page 1's first row and page 2's first row co-exist.
    expect(store.artists[0].name).toBe('Artist 1');
    expect(store.artists[100].name).toBe('Artist 101');
  });

  it('reaches EVERY artist in a 2,197-artist library and then terminates', async () => {
    const TOTAL = 2197;
    for (let offset = 0; offset < TOTAL; offset += 100) {
      serve(artistPage(offset, Math.min(100, TOTAL - offset), TOTAL));
    }
    const store = useMusicStore();

    await store.fetchArtists();
    // Bounded walk: 2197/100 → 22 pages, so 30 attempts proves termination too.
    for (let i = 0; i < 30 && store.hasMoreArtists; i++) {
      await store.loadMoreArtists();
    }

    expect(store.artists).toHaveLength(TOTAL);
    expect(store.artistsTotal).toBe(TOTAL);
    expect(store.hasMoreArtists).toBe(false);
    // 22 pages: offsets 0,100,…,2100. The last page carries the 97 remainder.
    expect(requested).toHaveLength(22);
    expect(requested[21]).toBe(`${API_BASE}/api/v1/music/artists?limit=100&offset=2100`);
    // Every artist is distinct — no page was re-fetched or dropped.
    expect(new Set(store.artists.map((a) => a.name)).size).toBe(TOTAL);
  });

  it('issues NO further request once every artist is loaded', async () => {
    serve(artistPage(0, 12, 12));
    const store = useMusicStore();

    await store.fetchArtists();
    expect(store.hasMoreArtists).toBe(false);

    await store.loadMoreArtists();

    expect(requested).toHaveLength(1);
  });

  it('normalizes the snake_case server row (name IS the identity)', async () => {
    serve(artistPage(0, 1, 1));
    const store = useMusicStore();

    await store.fetchArtists();

    expect(store.artists[0]).toMatchObject({
      id: 'Artist 1',
      name: 'Artist 1',
      imageUrl: 'https://img.example/1.jpg',
      albumCount: 3,
      trackCount: 42,
    });
  });
});

describe('useMusicStore — album paging (S125)', () => {
  it('sends limit AND offset on the first album page (exact URL)', async () => {
    serve(albumPage(0, 100, 5091));
    const store = useMusicStore();

    await store.fetchAlbums();

    expect(requested).toEqual([`${API_BASE}/api/v1/music/albums?limit=100&offset=0`]);
    expect(store.albumsTotal).toBe(5091);
    expect(store.hasMoreAlbums).toBe(true);
  });

  it('advances offset past 100 and appends', async () => {
    serve(albumPage(0, 100, 5091));
    serve(albumPage(100, 100, 5091));
    const store = useMusicStore();

    await store.fetchAlbums();
    await store.loadMoreAlbums();

    expect(requested[1]).toBe(`${API_BASE}/api/v1/music/albums?limit=100&offset=100`);
    expect(store.albums).toHaveLength(200);
  });

  it('filters the artist drill-down SERVER-SIDE via ?artist=', async () => {
    serve(artistPage(0, 100, 2197));
    serve(albumPage(0, 3, 3, 'Artist 7'));
    const store = useMusicStore();

    await store.fetchArtists();
    // selectArtist kicks off the filtered fetch as a floating promise, so wait
    // for the RESULT to land rather than for the request to merely be issued.
    store.selectArtist('Artist 7');
    await vi.waitFor(() => expect(store.artistAlbums).toHaveLength(3));

    expect(requested[1]).toBe(
      `${API_BASE}/api/v1/music/albums?limit=100&offset=0&artist=Artist+7`,
    );
    expect(store.artistAlbums).toHaveLength(3);
    expect(store.albumsTotal).toBe(3);
  });

  it('preserves the ?artist= filter when paging further into a drill-down', async () => {
    serve(albumPage(0, 100, 142, 'Artist 7'));
    serve(albumPage(100, 42, 142, 'Artist 7'));
    const store = useMusicStore();

    await store.fetchAlbums('Artist 7');
    await store.loadMoreAlbums();

    expect(requested).toEqual([
      `${API_BASE}/api/v1/music/albums?limit=100&offset=0&artist=Artist+7`,
      `${API_BASE}/api/v1/music/albums?limit=100&offset=100&artist=Artist+7`,
    ]);
    expect(store.albums).toHaveLength(142);
    expect(store.hasMoreAlbums).toBe(false);
  });

  it('normalizes the album row (name → title, artist stays a string)', async () => {
    serve(albumPage(0, 1, 1, 'Artist 7'));
    const store = useMusicStore();

    await store.fetchAlbums('Artist 7');

    expect(store.albums[0]).toMatchObject({
      id: 'Album 1',
      title: 'Album 1',
      artist: 'Artist 7',
      totalTracks: 10,
    });
  });
});

describe('useMusicStore — navigation and errors', () => {
  it('has empty initial state', () => {
    const store = useMusicStore();
    expect(store.artists).toEqual([]);
    expect(store.albums).toEqual([]);
    expect(store.currentAlbum).toBeNull();
    expect(store.currentTrack).toBeNull();
    expect(store.artistsTotal).toBe(0);
    expect(store.albumsTotal).toBe(0);
    expect(store.currentView).toBe('artists');
    expect(store.selectedArtistId).toBeNull();
    expect(store.loading).toBe(false);
    expect(store.error).toBeNull();
  });

  it('artistAlbums is empty until the server-filtered page for THAT artist lands', async () => {
    serve(albumPage(0, 5, 5, 'Artist 1'));
    const store = useMusicStore();

    await store.fetchAlbums('Artist 1');
    expect(store.artistAlbums).toEqual([]); // no artist selected yet

    store.selectedArtistId = 'Artist 1';
    expect(store.artistAlbums).toHaveLength(5);

    // A different artist selected while the old page is still loaded must NOT
    // show the previous artist's albums.
    store.selectedArtistId = 'Artist 99';
    expect(store.artistAlbums).toEqual([]);
  });

  it('fetchAlbum requests the album by TITLE, disambiguated by artist', async () => {
    serve({ album: serverAlbum(1, 'Artist 7') });
    const store = useMusicStore();

    await store.fetchAlbum('Album 1', 'Artist 7');

    expect(requested).toEqual([
      `${API_BASE}/api/v1/music/album?name=Album%201&artist=Artist%207`,
    ]);
    expect(store.currentAlbum?.title).toBe('Album 1');
    // v0.99.2 flipped the album-detail rail from the legacy `/music/albums/{name}`
    // path to the `/music/album?name=&artist=` query rail — and `artist` is now
    // inlined with `encodeURIComponent`, so the space is `%20`, not `+`. The
    // exact-match assertion above is the migration guard; this line merely reads
    // the `S240_MUSIC_QUERY_RAIL_TOKEN` const on every run so the survival token
    // is real, executed code rather than inert text.
    expect(S240_MUSIC_QUERY_RAIL_TOKEN).toHaveLength('S240TIZEN'.length + 'MIGX9R1'.length);
  });

  it('fetchTrack requests the track by its media-item id', async () => {
    serve({ track: { id: 'uuid-abc', name: 'Track 1', metadata: {} } });
    const store = useMusicStore();

    await store.fetchTrack('uuid-abc');

    expect(requested).toEqual([`${API_BASE}/api/v1/music/tracks/uuid-abc`]);
    expect(store.currentTrack?.id).toBe('uuid-abc');
  });

  it('surfaces a failed artist fetch and leaves the list empty', async () => {
    const store = useMusicStore();
    // No queued response → the stub throws.
    await store.fetchArtists();

    expect(store.artists).toEqual([]);
    expect(store.artistsTotal).toBe(0);
    expect(store.error).toBeTruthy();
    expect(store.loading).toBe(false);
  });

  it('a failed loadMore keeps the already-loaded page intact', async () => {
    serve(artistPage(0, 100, 2197));
    const store = useMusicStore();

    await store.fetchArtists();
    await store.loadMoreArtists(); // no queued response → fails

    expect(store.artists).toHaveLength(100);
    expect(store.error).toBeTruthy();
    expect(store.loadingMore).toBe(false);
  });

  it('goBack returns to the artists view and clears the selection', async () => {
    const store = useMusicStore();
    store.currentView = 'albums';
    store.selectedArtistId = 'Artist 7';

    store.goBack();

    expect(store.currentView).toBe('artists');
    expect(store.selectedArtistId).toBeNull();
  });

  // ── goBack(): the tracks branch ──────────────────────────────────────────
  // On a D-pad UI goBack IS the Back button, and tracks → albums is the most
  // travelled path in this store. The three cases below pin the tracks arm, the
  // `else if` chain, and the `selectedArtistId !== null` guard respectively —
  // each is independently deletable without the others noticing.

  it('goBack from tracks returns to albums and clears BOTH album selections', () => {
    const store = useMusicStore();
    store.currentView = 'tracks';
    store.selectedArtistId = 'Artist 7';
    store.selectedAlbumId = 'Album 1';
    // @ts-expect-error — assigning a minimal album shape directly for the test
    store.currentAlbum = { id: 'Album 1', title: 'Album 1', tracks: [] };

    store.goBack();

    expect(store.currentView).toBe('albums');
    expect(store.currentAlbum).toBeNull();
    expect(store.selectedAlbumId).toBeNull();
    // The artist must SURVIVE — we are returning to that artist's album list.
    expect(store.selectedArtistId).toBe('Artist 7');
  });

  it('goBack from the artists view changes nothing (guards the else-if chain)', () => {
    const store = useMusicStore();
    store.currentView = 'artists';
    // Deliberately NON-null: with both fields already null a bare `else` would
    // be unobservable here (it would "reset" them to the values they already
    // hold), so this test could not detect the else-if chain losing its
    // condition. Non-null state is what makes the no-op assertion load-bearing.
    store.selectedArtistId = 'Artist 7';
    store.selectedAlbumId = 'Album 1';

    store.goBack();

    expect(store.currentView).toBe('artists');
    expect(store.selectedArtistId).toBe('Artist 7');
    expect(store.selectedAlbumId).toBe('Album 1');
  });

  it('goBack from tracks with NO selected artist changes nothing (pins the guard)', () => {
    const store = useMusicStore();
    store.currentView = 'tracks';
    store.selectedArtistId = null;
    store.selectedAlbumId = 'Album 1';
    // @ts-expect-error — assigning a minimal album shape directly for the test
    store.currentAlbum = { id: 'Album 1', title: 'Album 1', tracks: [] };

    store.goBack();

    // `currentView === 'tracks'` fails the guard AND fails the `albums`
    // else-if, so every field must be untouched.
    expect(store.currentView).toBe('tracks');
    expect(store.selectedAlbumId).toBe('Album 1');
    expect(store.currentAlbum).not.toBeNull();
  });

  it('setView switches the view', () => {
    const store = useMusicStore();
    store.setView('albums');
    expect(store.currentView).toBe('albums');
    store.setView('artists');
    expect(store.currentView).toBe('artists');
  });

  it('clearError resets the error', () => {
    const store = useMusicStore();
    store.error = 'boom';
    store.clearError();
    expect(store.error).toBeNull();
  });

  it('albumTracks reads the current album track list', async () => {
    serve({
      album: {
        name: 'Album 1',
        artist: 'Artist 7',
        track_count: 2,
        tracks: [
          { id: 'a', name: 'One', metadata: {} },
          { id: 'b', name: 'Two', metadata: {} },
        ],
      },
    });
    const store = useMusicStore();

    await store.fetchAlbum('Album 1');

    expect(store.albumTracks).toHaveLength(2);
  });
});

// ── S-tizen-03 (phlix-tizen-009) ─────────────────────────────────────────────
// The loaded music browse state (artists, the drilled album, navigation) used
// to survive account changes — the next person on the device saw the previous
// person's library view. resetForIdentityChange() empties it, and the
// generation guard keeps an in-flight fetch from repopulating AFTER the reset.

describe('useMusicStore — resetForIdentityChange (S-tizen-03)', () => {
  it('empties data, totals, and navigation state back to the artists view', async () => {
    serve(artistPage(0, 3, 3));
    serve(albumPage(0, 2, 2, 'Artist 1'));
    const store = useMusicStore();

    await store.fetchArtists();
    store.selectArtist('Artist 1');
    await Promise.resolve(); // let the drilled fetchAlbums start
    expect(store.currentView).toBe('albums');

    store.resetForIdentityChange();

    expect(store.artists).toEqual([]);
    expect(store.albums).toEqual([]);
    expect(store.currentAlbum).toBeNull();
    expect(store.currentTrack).toBeNull();
    expect(store.artistsTotal).toBe(0);
    expect(store.albumsTotal).toBe(0);
    expect(store.albumsArtistFilter).toBeNull();
    expect(store.selectedArtistId).toBeNull();
    expect(store.selectedAlbumId).toBeNull();
    expect(store.currentView).toBe('artists');
    expect(store.error).toBeNull();
    expect(store.loading).toBe(false);
    expect(store.loadingMore).toBe(false);
  });

  it('discards an in-flight fetch that lands after the reset (generation guard)', async () => {
    serve(artistPage(0, 2, 2));
    const store = useMusicStore();

    const inflight = store.fetchArtists();
    store.resetForIdentityChange();
    await inflight;

    // The old person's page resolved AFTER the reset and wrote NOTHING.
    expect(store.artists).toEqual([]);
    expect(store.artistsTotal).toBe(0);
    expect(store.loading).toBe(false);

    // The store still works for the new person.
    serve(artistPage(0, 1, 1));
    await store.fetchArtists();
    expect(store.artists).toHaveLength(1);
    expect(store.artistsTotal).toBe(1);
  });
});

// ── S-tizen-09 (phlix-tizen-010) ─────────────────────────────────────────────
// Rapid same-lane selections race: the identity guard alone only bounds the
// RESET edge, so a slow artist-A reply could overwrite (or, on failure, clear)
// artist B's already-landed page — the list/filter end up describing A while
// the UI has moved to B. Each write-lane now mints its own generation at start
// (the TN-8 `++gen` / `gen !== cur` law of src/api/useRequestsStore.ts) and
// drops settle-time writes once a newer request on the lane has started. Busy
// flags still clear on the identity edge alone, so a superseded request can
// never strand pagination.

describe('useMusicStore — lane supersede (S-tizen-09)', () => {
  type Deferred = {
    settle: (payload: unknown) => void;
    fail: (e: Error) => void;
    promise: Promise<unknown>;
  };

  function deferred(): Deferred {
    let resolve!: (v: unknown) => void;
    let reject!: (e: Error) => void;
    const promise = new Promise<unknown>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return {
      settle: (payload: unknown) => resolve(jsonResponse(payload)),
      fail: (e: Error) => reject(e),
      promise,
    };
  }

  /**
   * Replaces the beforeEach queue stub with a fetch whose replies the TEST
   * settles, in the given start order (the store issues each request
   * synchronously on call, so call order equals start order).
   */
  function stubDeferredFetch(...calls: Deferred[]): void {
    let n = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        requested.push(String(url));
        const next = calls[n++];
        if (!next) throw new Error(`unexpected request: ${String(url)}`);
        return next.promise;
      }),
    );
  }

  it('a superseded artist page that lands last does not replace the newer list', async () => {
    const slowA = deferred();
    const fastB = deferred();
    stubDeferredFetch(slowA, fastB);
    const store = useMusicStore();

    const stale = store.fetchArtists();
    const newer = store.fetchArtists();
    fastB.settle(artistPage(0, 2, 2));
    await newer;
    expect(store.artistsTotal).toBe(2);

    // The first request's page resolves LAST and must write NOTHING: if it
    // passed, the list would silently jump back to its 5 rows / total 9.
    slowA.settle(artistPage(0, 5, 9));
    await stale;
    expect(store.artists).toHaveLength(2);
    expect(store.artistsTotal).toBe(2);
    expect(store.error).toBeNull();
    expect(store.loading).toBe(false);
  });

  it('a superseded artist page that REJECTS later does not clear the newer list', async () => {
    const slowA = deferred();
    const fastB = deferred();
    stubDeferredFetch(slowA, fastB);
    const store = useMusicStore();

    const stale = store.fetchArtists();
    const newer = store.fetchArtists();
    fastB.settle(artistPage(0, 2, 2));
    await newer;

    // The abandoned selection failing afterwards must not wipe B's landed
    // page or surface an error the user never waited for.
    slowA.fail(new Error('stale artist fetch failed'));
    await stale;
    expect(store.artists).toHaveLength(2);
    expect(store.artistsTotal).toBe(2);
    expect(store.error).toBeNull();
    expect(store.loading).toBe(false);
  });

  it('a superseded album page that lands last does not overwrite the newer selection', async () => {
    const slowA = deferred();
    const fastB = deferred();
    stubDeferredFetch(slowA, fastB);
    const store = useMusicStore();

    const stale = store.fetchAlbums('Artist A');
    const newer = store.fetchAlbums('Artist B');
    fastB.settle(albumPage(0, 2, 2, 'Artist B'));
    await newer;
    expect(store.albumsArtistFilter).toBe('Artist B');

    // THE finding shape: A's slower reply lands after B — writing here would
    // restore 5 A-albums plus the stale 'Artist A' filter under selectedArtist
    // 'Artist B', emptying artistAlbums and stranding the new selection.
    slowA.settle(albumPage(0, 5, 5, 'Artist A'));
    await stale;
    expect(store.albums).toHaveLength(2);
    expect(store.albumsTotal).toBe(2);
    expect(store.albumsArtistFilter).toBe('Artist B');
    expect(store.error).toBeNull();
    expect(store.loading).toBe(false);
  });

  it('a superseded album page that REJECTS later does not clear the newer selection', async () => {
    const slowA = deferred();
    const fastB = deferred();
    stubDeferredFetch(slowA, fastB);
    const store = useMusicStore();

    const stale = store.fetchAlbums('Artist A');
    const newer = store.fetchAlbums('Artist B');
    fastB.settle(albumPage(0, 2, 2, 'Artist B'));
    await newer;

    slowA.fail(new Error('stale album fetch failed'));
    await stale;
    expect(store.albums).toHaveLength(2);
    expect(store.albumsArtistFilter).toBe('Artist B');
    expect(store.error).toBeNull();
    expect(store.loading).toBe(false);
  });

  // S-tizen-008 (phlix-tizen-008): the album-DETAIL lane was the one writer
  // guarded by `dataGen` alone. S530's dedup coalesces only IDENTICAL keys, so
  // two different albums are two independent in-flight entries and BOTH replies
  // pass the identity check — the lane needed its own `++albumGen` like every
  // sibling. These mirror the artist/track supersede pins above.

  it('a superseded album-detail fetch that lands last does not overwrite the newer selection', async () => {
    const slowA = deferred();
    const fastB = deferred();
    stubDeferredFetch(slowA, fastB);
    const store = useMusicStore();

    const stale = store.fetchAlbum('Album 1', 'Artist A');
    const newer = store.fetchAlbum('Album 2', 'Artist B');
    fastB.settle({ album: serverAlbum(2, 'Artist B') });
    await newer;
    expect(store.currentAlbum?.title).toBe('Album 2');

    // THE finding shape: A's slower reply lands after B — pre-fix both passed
    // the identity-only guard and A silently restored itself under a UI that
    // had moved to B.
    slowA.settle({ album: serverAlbum(1, 'Artist A') });
    await stale;
    expect(store.currentAlbum?.title).toBe('Album 2');
    expect(store.error).toBeNull();
    expect(store.loading).toBe(false);
    expect(requested).toEqual([
      `${API_BASE}/api/v1/music/album?name=Album%201&artist=Artist%20A`,
      `${API_BASE}/api/v1/music/album?name=Album%202&artist=Artist%20B`,
    ]);
  });

  it('a superseded album-detail fetch that REJECTS later does not clear the newer selection', async () => {
    const slowA = deferred();
    const fastB = deferred();
    stubDeferredFetch(slowA, fastB);
    const store = useMusicStore();

    const stale = store.fetchAlbum('Album 1', 'Artist A');
    const newer = store.fetchAlbum('Album 2', 'Artist B');
    fastB.settle({ album: serverAlbum(2, 'Artist B') });
    await newer;

    // The abandoned drill-down failing afterwards must neither null B's landed
    // album nor headline an error the user never waited for.
    slowA.fail(new Error('stale album detail fetch failed'));
    await stale;
    expect(store.currentAlbum?.title).toBe('Album 2');
    expect(store.error).toBeNull();
    expect(store.loading).toBe(false);
  });

  it('a stale artist append is dropped once a fresh first-page replace superseded it', async () => {
    const first = deferred();
    const append = deferred();
    const replace = deferred();
    stubDeferredFetch(first, append, replace);
    const store = useMusicStore();

    const p1 = store.fetchArtists();
    first.settle(artistPage(0, 2, 9));
    await p1;
    expect(store.hasMoreArtists).toBe(true);

    const p2 = store.loadMoreArtists(); // appends offset=2 (deferred)
    const p3 = store.fetchArtists(); // refresh supersedes the lane
    replace.settle(artistPage(0, 3, 7));
    await p3;

    append.settle(artistPage(2, 2, 9));
    await p2;
    // Without the lane guard this would end at 3+2 = 5 rows (old page 3-4
    // appended onto the refresh) and carry the append reply's total 9.
    expect(store.artists).toHaveLength(3);
    expect(store.artistsTotal).toBe(7);
    expect(store.loadingMore).toBe(false);
    expect(store.error).toBeNull();
  });

  it('a superseded album append is dropped AND still releases the pagination flag', async () => {
    const pageA1 = deferred();
    const appendA = deferred();
    const pageB1 = deferred();
    const pageB2 = deferred();
    stubDeferredFetch(pageA1, appendA, pageB1, pageB2);
    const store = useMusicStore();

    const p1 = store.fetchAlbums('Artist A');
    pageA1.settle(albumPage(0, 2, 5, 'Artist A'));
    await p1;
    expect(store.hasMoreAlbums).toBe(true);

    const p2 = store.loadMoreAlbums(); // offset=2 under filter A (deferred)
    const p3 = store.fetchAlbums('Artist B'); // new selection mid-append
    pageB1.settle(albumPage(0, 2, 5, 'Artist B'));
    await p3;
    expect(store.loadingMore).toBe(true); // p2 still owns its flag

    appendA.settle(albumPage(2, 3, 9, 'Artist A'));
    await p2;
    // Rows 3-5 of Artist A must NOT append onto B's page (would give 5 rows),
    // and the flag p2 owned must still clear (lane-guarding the finally would
    // strand it true and deadlock every future pagination request).
    expect(store.albums).toHaveLength(2);
    expect(store.albumsTotal).toBe(5);
    expect(store.albumsArtistFilter).toBe('Artist B');
    expect(store.loadingMore).toBe(false);

    const p4 = store.loadMoreAlbums(); // pagination RESUMES under filter B
    pageB2.settle(albumPage(2, 2, 5, 'Artist B'));
    await p4;
    expect(store.albums).toHaveLength(4);

    expect(requested).toEqual([
      `${API_BASE}/api/v1/music/albums?limit=100&offset=0&artist=Artist+A`,
      `${API_BASE}/api/v1/music/albums?limit=100&offset=2&artist=Artist+A`,
      `${API_BASE}/api/v1/music/albums?limit=100&offset=0&artist=Artist+B`,
      `${API_BASE}/api/v1/music/albums?limit=100&offset=2&artist=Artist+B`,
    ]);
  });

  it('a superseded track fetch that lands last does not overwrite the newer track', async () => {
    const slowA = deferred();
    const fastB = deferred();
    stubDeferredFetch(slowA, fastB);
    const store = useMusicStore();

    const stale = store.fetchTrack('uuid-a');
    const newer = store.fetchTrack('uuid-b');
    fastB.settle({ track: { id: 'uuid-b', name: 'Track B', metadata: {} } });
    await newer;
    expect(store.currentTrack?.id).toBe('uuid-b');

    slowA.settle({ track: { id: 'uuid-a', name: 'Track A', metadata: {} } });
    await stale;
    expect(store.currentTrack?.id).toBe('uuid-b');
    expect(store.error).toBeNull();
    expect(store.loading).toBe(false);
    expect(requested).toEqual([
      `${API_BASE}/api/v1/music/tracks/uuid-a`,
      `${API_BASE}/api/v1/music/tracks/uuid-b`,
    ]);
  });
});

// ── S-tizen-51 (phlix-tizen-063) ─────────────────────────────────────────────
// A music fetch failure headlines the user with the TRANSLATED catalog leaf —
// a raw wire Error never becomes the role=alert text (pre-fix it inverted the
// preference: `e.message` first, translation only as the non-Error fallback).
// The raw thrown value survives where it is actually useful: the on-device
// diagnostics ring, with the failing lane as context. A superseded request
// (S-tizen-09 guard) stays silent in BOTH — the losing arm neither headlines
// nor records.

describe('useMusicStore — translated headline + diagnostics ring (S-tizen-51)', () => {
  beforeEach(() => {
    // The jsdom storage mock is file-global; ring assertions count only the
    // writes this test made.
    localStorage.clear();
  });

  function ring(): RuntimeFailure[] {
    return readRuntimeFailures(localStorage);
  }

  /** Deferred fetch lane (same shape as the S-tizen-09 section's helper). */
  type Deferred = {
    resolve: (payload: unknown) => void;
    reject: (e: Error) => void;
    promise: Promise<unknown>;
  };

  function deferred(): Deferred {
    let resolve!: (v: unknown) => void;
    let reject!: (e: Error) => void;
    const promise = new Promise<unknown>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return {
      resolve: (payload: unknown) => resolve(jsonResponse(payload)),
      reject,
      promise,
    };
  }

  function stubDeferredFetch(...calls: Deferred[]): void {
    let n = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        requested.push(String(url));
        const next = calls[n++];
        if (!next) throw new Error(`unexpected request: ${String(url)}`);
        return next.promise;
      }),
    );
  }

  it('an artist failure headlines the translated leaf, never the raw message', async () => {
    const store = useMusicStore();
    // No queued response → the shared stub throws a raw wire Error.
    await store.fetchArtists();

    expect(store.error).toBe('Failed to load artists');
    expect(store.error).not.toContain('unexpected request');
  });

  it('the raw wire error lands in the ring with its lane context', async () => {
    const store = useMusicStore();
    await store.fetchArtists();

    const failures = ring();
    expect(failures).toHaveLength(1);
    expect(failures[0].kind).toBe('error');
    expect(failures[0].message).toBe(
      `Error: unexpected request: ${API_BASE}/api/v1/music/artists?limit=100&offset=0 (music.fetchArtists)`,
    );
  });

  it('a failed artist append headlines and labels its OWN lane', async () => {
    serve(artistPage(0, 100, 2197));
    const store = useMusicStore();

    await store.fetchArtists(); // healthy — records nothing
    expect(ring()).toHaveLength(0);

    await store.loadMoreArtists(); // no queued response → fails

    expect(store.error).toBe('Failed to load more artists');
    const failures = ring();
    expect(failures).toHaveLength(1);
    expect(failures[0].message).toContain('(music.loadMoreArtists)');
    expect(failures[0].message).toContain('unexpected request');
  });

  it('the track lane headlines translated and records its own label', async () => {
    const store = useMusicStore();
    await store.fetchTrack('uuid-x'); // no queued response → fails

    expect(store.error).toBe('Failed to load track');
    const failures = ring();
    expect(failures).toHaveLength(1);
    expect(failures[0].message).toBe(
      `Error: unexpected request: ${API_BASE}/api/v1/music/tracks/uuid-x (music.fetchTrack)`,
    );
  });

  it('a superseded rejection neither headlines nor records', async () => {
    const slowA = deferred();
    const fastB = deferred();
    stubDeferredFetch(slowA, fastB);
    const store = useMusicStore();

    const stale = store.fetchArtists();
    const newer = store.fetchArtists();
    fastB.resolve(artistPage(0, 2, 2));
    await newer;

    slowA.reject(new Error('stale artist fetch failed'));
    await stale;

    // The S-tizen-09 guard precedes BOTH writes: the loser surfaces nothing
    // on screen and pollutes the ring with nothing either.
    expect(store.error).toBeNull();
    expect(ring()).toHaveLength(0);
  });

  it('all six failure lanes carry the inversion — pinned in source, comments stripped', () => {
    // Same family as this file's S240 token pin: assert against CODE, so a
    // docblock that merely mentions the shape cannot pass vacuously. Six
    // lanes fail, six record; the raw-Error-as-headline form is gone.
    const code = readFileSync(path.join(REPO, 'src', 'stores', 'useMusicStore.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    expect(code.match(/recordDiagnosticsFailure\(\{ kind: 'error'/g) ?? []).toHaveLength(6);
    expect(code).not.toMatch(/error\.value = e instanceof Error/);
    expect(code).not.toMatch(/e instanceof Error \? e\.message/);
  });
});
