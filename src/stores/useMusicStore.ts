/**
 * Music library store — artist, album, and track data with navigation state.
 *
 * Fetches from `GET /api/v1/music/artists`, `GET /api/v1/music/albums`,
 * `GET /api/v1/music/album?name=…&artist=…`, and `GET /api/v1/music/tracks/{id}`.
 *
 * ## Paging (S125)
 *
 * Every `/api/v1/music/*` LIST endpoint is paged and hard-capped server-side at
 * `PageLimit::MAX = 100` (`phlix-server/src/Common/Http/PageLimit.php:51`); an
 * over-large `?limit=` is silently CLAMPED, never rejected. The list responses
 * are flat (NOT a `{success, data}` envelope) and carry the paging metadata:
 *
 *   `GET /api/v1/music/artists` → `{ artists, total, limit, offset }`
 *   `GET /api/v1/music/albums`  → `{ albums,  total, limit, offset, artist }`
 *
 * This store previously called `client.get('/api/v1/music/artists')` with no
 * `limit`/`offset` and typed the reply as `{ artists: MusicArtist[] }` — an
 * annotation that dropped `total` on the floor. On the production library that
 * showed 100 of 2,197 artists with no way to reach the rest, and no hint the
 * rest existed. We now page through the whole library incrementally and keep
 * `artistsTotal`/`albumsTotal` so the UI can display the TRUE library size
 * rather than the size of page 1.
 *
 * ## Failure headlines are translated; the raw cause goes to the ring (S-tizen-51)
 *
 * Every caught fetch failure shows the user a TRANSLATED headline — one of
 * the six `music.failedToLoad*` keys via `tTizen` — on every path. A raw wire
 * `Error.message` is never an on-screen headline (pre-fix this inverted the
 * preference and rendered engine/server English — or garbage — inside a
 * `role=alert`). The raw thrown value is not lost: it is recorded into the
 * on-device diagnostics ring (`src/runtimeDiagnostics.ts`) with its lane
 * context, where the boot-failure screen and post-relaunch inspection can
 * still read it. Superseded requests (generation guards below) stay silent
 * entirely — their failure is real but invisible-by-design, and recording
 * happens only on the surviving arms, after the guard.
 *
 * ## Request dedup (S530 / AD-15)
 *
 * `fetchAlbum` and `fetchTrack` are keyed reads (album by `title`+`artist`,
 * track by media-item id) that previously had NO in-flight guard: a double ENTER
 * fired two parallel identical GETs and every re-drill refetched. They now ride
 * the shared ref-counted `src/api/useRequestsStore.ts` store, which coalesces
 * concurrent identical keys onto one call (reusing the T-07 `++gen` idiom, per
 * TN-8) and re-fetches cleanly once a key has no live subscriber. List paging
 * stays on the plain client — it is offset-driven, not a keyed identity.
 *
 * ## Why the `@phlix/ui` `ApiClient` helpers rather than raw `client.get`
 *
 * `listArtists()` / `listAlbums()` / `getAlbum()` / `getTrack()` send the
 * `?limit=`/`?offset=`/`?artist=` params, read `total`, and — critically —
 * NORMALIZE the server's snake_case rows (`image_url`, `album_count`,
 * `track_count`, `album_art_url`, `name`) into the camelCase shapes the TV
 * components already render. The raw `client.get` path skipped that
 * normalization entirely, so it also returned objects that did not match the
 * `@phlix/contracts` types it claimed to return.
 *
 * ⚠ Artists and albums have NO client-visible numeric primary key. The server
 * keys both by DISPLAY NAME, so `MusicArtist.id`/`MusicAlbum.id` are the
 * name/title STRING and selection state is keyed by string. Since `@phlix/ui`
 * v0.99.2 the `getAlbum()` helper reaches that name over the query-param rail
 * (`GET /api/v1/music/album?name=…&artist=…`) rather than the legacy
 * `/music/albums/{mbid}` path — the name is still the key, only its transport
 * changed (S240 keeps serving the legacy path server-side; this client no
 * longer emits it).
 *
 * ⚠ Album drill-down filters SERVER-SIDE via `?artist=`. `/albums` is ordered
 * globally by artist then title, so page 1's 100 rows span only ~23 of the
 * library's 2,197 artists — filtering a client-side page made most artists
 * drill down to an empty list.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { ApiClient, MUSIC_PAGE_SIZE } from '@phlix/ui';
import { useApiBase } from '@phlix/ui';
import type { MusicArtistsResult, MusicAlbumsResult } from '@phlix/ui';
import { useRequestsStore } from '../api/useRequestsStore';
import { tTizen } from '../i18n/tizen';
import { describeThrown, recordDiagnosticsFailure } from '../runtimeDiagnostics';

/**
 * The normalized music row shapes, derived from `@phlix/ui`'s PUBLIC result
 * types.
 *
 * `@phlix/ui` re-exports `MusicArtistsResult`/`MusicAlbumsResult` from its
 * package index but NOT the row interfaces themselves, so these are projected
 * out of the results rather than deep-imported from `@phlix/ui/dist/...`. They
 * therefore track the package's own contract automatically.
 *
 * ⚠ These are NOT the same shapes as `@phlix/contracts`' identically-named
 * `MusicArtist`/`MusicAlbum`/`MusicTrack`. The contracts versions declare a
 * numeric `id`/`artistId` and a `title`, none of which this server sends on the
 * music routes — which is exactly why the raw `client.get` path in this store
 * silently produced objects that did not match its own type annotation.
 */
export type MusicArtist = MusicArtistsResult['artists'][number];
export type MusicAlbum = MusicAlbumsResult['albums'][number];
export type MusicTrack = NonNullable<MusicAlbum['tracks']>[number];

export type MusicView = 'artists' | 'albums' | 'tracks';

export const useMusicStore = defineStore('phlix-music', () => {
  // ── API client ────────────────────────────────────────────────────────────
  const apiBase = useApiBase();
  const getClient = () => new ApiClient({ baseUrl: apiBase.value });
  // S530 (AD-15): keyed album/track reads ride the shared ref-counted dedup store
  // so a double ENTER (or a re-drill while a fetch is still in flight) collapses
  // to ONE GET. List paging stays on the plain client — it is offset-driven, not
  // a keyed identity, so there is nothing to coalesce.
  const requests = useRequestsStore();

  /**
   * S-tizen-03 (phlix-tizen-009) — data generation counter. Every fetch
   * captures it at start and refuses to write state once it has moved: a page
   * that resolves AFTER an identity reset belongs to the previous person and
   * must not repopulate the emptied browse state.
   */
  let dataGen = 0;

  /**
   * S-tizen-09 (phlix-tizen-010) — per-lane supersede counters. `dataGen`
   * alone only bounds the IDENTITY edge: two rapid selections on the same
   * lane (artist A→B) share one `dataGen`, so the older request still passes
   * that check and a slow A reply can overwrite B's landed page (or a failed
   * A reply can clear it). Each write-lane therefore mints its own generation
   * at request start — the TN-8 `++gen` / `gen !== cur` law this repo
   * already codifies in `src/api/useRequestsStore.ts` — and drops every
   * settle-time write once a newer request on the same lane has started.
   * The counters are bumped by the lane's writers only (fetch + loadMore
   * share the lane they write), and a surviving reply needs no offset or
   * filter recompute: holding the lane's current generation means no other
   * writer landed since it started, so what it appends onto is exactly the
   * list it computed before the await.
   *
   * S-tizen-008 (phlix-tizen-008): the album-DETAIL lane was the one writer
   * left reading `dataGen` alone. S530's dedup coalesces only IDENTICAL keys,
   * so two different albums are two independent entries and both replies pass
   * the identity check — a slow drill-down on album A could land after album
   * B's and overwrite `currentAlbum` (or, on failure, headline an error and
   * null it out) while the UI sits on B. The lane now mints `albumGen` like
   * every sibling lane does.
   */
  let artistsListGen = 0;
  let albumsListGen = 0;
  let albumGen = 0;
  let trackGen = 0;

  // ── Data state ────────────────────────────────────────────────────────────
  const artists = ref<MusicArtist[]>([]);
  const albums = ref<MusicAlbum[]>([]);
  const currentAlbum = ref<MusicAlbum | null>(null);
  const currentTrack = ref<MusicTrack | null>(null);

  // ── Paging state ──────────────────────────────────────────────────────────
  /** TRUE library artist count from the server's `total` (NOT `artists.length`). */
  const artistsTotal = ref(0);
  /** TRUE album count for the current listing, honouring any `?artist=` filter. */
  const albumsTotal = ref(0);
  /** Artist name the loaded `albums` are filtered to server-side, or null. */
  const albumsArtistFilter = ref<string | null>(null);

  // ── UI state ──────────────────────────────────────────────────────────────
  const loading = ref(false);
  /** True only while APPENDING a further page, so the grid is not torn down. */
  const loadingMore = ref(false);
  const error = ref<string | null>(null);
  const currentView = ref<MusicView>('artists');
  const selectedArtistId = ref<string | null>(null);
  const selectedAlbumId = ref<string | null>(null);

  // ── Computed ───────────────────────────────────────────────────────────────
  /** More artists exist on the server than are currently loaded. */
  const hasMoreArtists = computed(() => artists.value.length < artistsTotal.value);
  /** More albums exist for the current listing than are currently loaded. */
  const hasMoreAlbums = computed(() => albums.value.length < albumsTotal.value);

  /**
   * The selected artist's albums.
   *
   * Filtering is SERVER-SIDE (`?artist=`), so this is just the loaded page-set
   * once it belongs to the selected artist. Returning `[]` while the filter has
   * not caught up prevents a previous artist's albums flashing under a new one.
   */
  const artistAlbums = computed(() => {
    if (selectedArtistId.value === null) return [];
    if (albumsArtistFilter.value !== selectedArtistId.value) return [];
    return albums.value;
  });

  const albumTracks = computed(() => currentAlbum.value?.tracks ?? []);

  // ── Actions ───────────────────────────────────────────────────────────────

  /** Loads the FIRST page of artists, replacing anything already loaded. */
  async function fetchArtists(): Promise<void> {
    const gen = ++artistsListGen;
    const dataAt = dataGen;
    loading.value = true;
    error.value = null;
    try {
      const page = await getClient().listArtists({ limit: MUSIC_PAGE_SIZE, offset: 0 });
      if (gen !== artistsListGen || dataAt !== dataGen) return;
      artists.value = page.artists;
      artistsTotal.value = page.total;
    } catch (e) {
      if (gen !== artistsListGen || dataAt !== dataGen) return;
      error.value = tTizen('music.failedToLoadArtists');
      recordDiagnosticsFailure({ kind: 'error', message: `${describeThrown(e)} (music.fetchArtists)` });
      artists.value = [];
      artistsTotal.value = 0;
    } finally {
      if (dataAt === dataGen) loading.value = false;
    }
  }

  /**
   * Appends the NEXT page of artists.
   *
   * `offset` is the number already loaded, so paging terminates naturally when
   * `artists.length` reaches the server's `total`. A no-op when nothing more
   * exists or a load is already in flight (a held D-pad key can re-enter this).
   */
  async function loadMoreArtists(): Promise<void> {
    if (!hasMoreArtists.value || loading.value || loadingMore.value) return;
    const gen = ++artistsListGen;
    const dataAt = dataGen;
    loadingMore.value = true;
    error.value = null;
    try {
      const page = await getClient().listArtists({
        limit: MUSIC_PAGE_SIZE,
        offset: artists.value.length,
      });
      if (gen !== artistsListGen || dataAt !== dataGen) return;
      artists.value = [...artists.value, ...page.artists];
      artistsTotal.value = page.total;
    } catch (e) {
      if (gen !== artistsListGen || dataAt !== dataGen) return;
      error.value = tTizen('music.failedToLoadMoreArtists');
      recordDiagnosticsFailure({ kind: 'error', message: `${describeThrown(e)} (music.loadMoreArtists)` });
    } finally {
      if (dataAt === dataGen) loadingMore.value = false;
    }
  }

  /**
   * Loads the FIRST page of albums, optionally filtered to one artist
   * server-side. Passing `artist` is what makes the drill-down correct.
   */
  async function fetchAlbums(artist?: string | null): Promise<void> {
    const gen = ++albumsListGen;
    const dataAt = dataGen;
    loading.value = true;
    error.value = null;
    try {
      const page = await getClient().listAlbums({
        limit: MUSIC_PAGE_SIZE,
        offset: 0,
        ...(artist ? { artist } : {}),
      });
      if (gen !== albumsListGen || dataAt !== dataGen) return;
      albums.value = page.albums;
      albumsTotal.value = page.total;
      albumsArtistFilter.value = artist ?? null;
    } catch (e) {
      if (gen !== albumsListGen || dataAt !== dataGen) return;
      error.value = tTizen('music.failedToLoadAlbums');
      recordDiagnosticsFailure({ kind: 'error', message: `${describeThrown(e)} (music.fetchAlbums)` });
      albums.value = [];
      albumsTotal.value = 0;
      albumsArtistFilter.value = artist ?? null;
    } finally {
      if (dataAt === dataGen) loading.value = false;
    }
  }

  /** Appends the NEXT page of albums, preserving the active `?artist=` filter. */
  async function loadMoreAlbums(): Promise<void> {
    if (!hasMoreAlbums.value || loading.value || loadingMore.value) return;
    const gen = ++albumsListGen;
    const dataAt = dataGen;
    loadingMore.value = true;
    error.value = null;
    try {
      const filter = albumsArtistFilter.value;
      const page = await getClient().listAlbums({
        limit: MUSIC_PAGE_SIZE,
        offset: albums.value.length,
        ...(filter ? { artist: filter } : {}),
      });
      if (gen !== albumsListGen || dataAt !== dataGen) return;
      albums.value = [...albums.value, ...page.albums];
      albumsTotal.value = page.total;
    } catch (e) {
      if (gen !== albumsListGen || dataAt !== dataGen) return;
      error.value = tTizen('music.failedToLoadMoreAlbums');
      recordDiagnosticsFailure({ kind: 'error', message: `${describeThrown(e)} (music.loadMoreAlbums)` });
    } finally {
      if (dataAt === dataGen) loadingMore.value = false;
    }
  }

  /**
   * Loads one album's detail (with its FULL track list — the detail route is
   * exempt from the list route's per-album track cap).
   *
   * @param title  The album title; albums have no client-visible PK.
   * @param artist Disambiguates a shared title. 2,622 of production's 5,091
   *   album titles are shared by more than one artist, while zero titles repeat
   *   WITHIN an artist — so passing this makes the lookup exact.
   */
  async function fetchAlbum(title: string, artist?: string | null): Promise<void> {
    const gen = ++albumGen;
    const dataAt = dataGen;
    loading.value = true;
    error.value = null;
    currentAlbum.value = null;
    try {
      // Keyed by (title, artist) — the album's server-side identity. Concurrent
      // identical lookups coalesce to one GET (S530); a later, non-overlapping one
      // re-fetches, because the store evicts the entry at zero subscribers.
      const album = await requests.request(
        { kind: 'music.album', title, artist: artist ?? null },
        () => getClient().getAlbum(title, artist ?? undefined),
      );
      if (gen !== albumGen || dataAt !== dataGen) return;
      currentAlbum.value = album;
    } catch (e) {
      if (gen !== albumGen || dataAt !== dataGen) return;
      error.value = tTizen('music.failedToLoadAlbum');
      recordDiagnosticsFailure({ kind: 'error', message: `${describeThrown(e)} (music.fetchAlbum)` });
      currentAlbum.value = null;
    } finally {
      if (dataAt === dataGen) loading.value = false;
    }
  }

  /**
   * Loads one track by its media-item UUID. Unlike the raw items embedded in an
   * album, this carries a server-minted signed `streamUrl`.
   */
  async function fetchTrack(id: string): Promise<void> {
    const gen = ++trackGen;
    const dataAt = dataGen;
    loading.value = true;
    error.value = null;
    currentTrack.value = null;
    try {
      // Keyed by the track's media-item id — a double press on a track coalesces
      // to one GET (S530).
      const track = await requests.request({ kind: 'music.track', id }, () =>
        getClient().getTrack(id),
      );
      if (gen !== trackGen || dataAt !== dataGen) return;
      currentTrack.value = track;
    } catch (e) {
      if (gen !== trackGen || dataAt !== dataGen) return;
      error.value = tTizen('music.failedToLoadTrack');
      recordDiagnosticsFailure({ kind: 'error', message: `${describeThrown(e)} (music.fetchTrack)` });
      currentTrack.value = null;
    } finally {
      if (dataAt === dataGen) loading.value = false;
    }
  }

  function setView(view: MusicView): void {
    currentView.value = view;
  }

  /**
   * Drills into one artist. `id` is the artist NAME (its server-side identity).
   * Re-fetches the album list filtered to that artist SERVER-SIDE.
   */
  function selectArtist(id: string): void {
    selectedArtistId.value = id;
    selectedAlbumId.value = null;
    currentAlbum.value = null;
    currentView.value = 'albums';
    void fetchAlbums(id);
  }

  /** Drills into one album. `id` is the album TITLE (its server-side identity). */
  function selectAlbum(id: string): void {
    selectedAlbumId.value = id;
    currentView.value = 'tracks';
    void fetchAlbum(id, selectedArtistId.value);
  }

  function goBack(): void {
    if (currentView.value === 'tracks' && selectedArtistId.value !== null) {
      currentView.value = 'albums';
      currentAlbum.value = null;
      selectedAlbumId.value = null;
    } else if (currentView.value === 'albums') {
      currentView.value = 'artists';
      selectedArtistId.value = null;
      // artistAlbums is computed — will auto-return [] when selectedArtistId is null
    }
  }

  function clearError(): void {
    error.value = null;
  }

  /**
   * Forget the whole browse session because the signed-in person changed
   * (S-tizen-03, phlix-tizen-009): data, totals, filters, navigation — back to
   * the initial artists view — and bump the generation so any fetch still in
   * flight (the old person's page) discards itself on arrival instead of
   * repopulating what this reset just emptied.
   */
  function resetForIdentityChange(): void {
    dataGen += 1;
    artists.value = [];
    albums.value = [];
    currentAlbum.value = null;
    currentTrack.value = null;
    artistsTotal.value = 0;
    albumsTotal.value = 0;
    albumsArtistFilter.value = null;
    selectedArtistId.value = null;
    selectedAlbumId.value = null;
    currentView.value = 'artists';
    error.value = null;
    // The reset owns the busy flags: a stale fetch's guarded `finally` must
    // not (and cannot) fight this.
    loading.value = false;
    loadingMore.value = false;
  }

  return {
    // Data
    artists,
    albums,
    currentAlbum,
    currentTrack,
    // Paging
    artistsTotal,
    albumsTotal,
    albumsArtistFilter,
    hasMoreArtists,
    hasMoreAlbums,
    // UI state
    loading,
    loadingMore,
    error,
    currentView,
    selectedArtistId,
    selectedAlbumId,
    // Computed
    artistAlbums,
    albumTracks,
    // Actions
    fetchArtists,
    loadMoreArtists,
    fetchAlbums,
    loadMoreAlbums,
    fetchAlbum,
    fetchTrack,
    setView,
    selectArtist,
    selectAlbum,
    goBack,
    clearError,
    resetForIdentityChange,
  };
});
