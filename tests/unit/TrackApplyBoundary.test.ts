/**
 * TrackApplyBoundary — S407 premise pins against the REAL vendored store.
 *
 * S407 split the tizen track pickers into two arms, each justified by a claim
 * about `@phlix/ui#v0.99.0`'s player store (dist/stores/usePlayerStore.d.ts,
 * consumed by the ui Player at dist/player.js):
 *
 *   - AUDIO = NAMED REFUSAL, because the store exposes NO audio-track surface:
 *     no audio state, no switching action, and no `hls` instance — only
 *     `hlsMasterUrl`. The pre-S407 page duck-probed exactly those absent names
 *     and silently no-op'd (S406's phantom-rail class).
 *   - SUBTITLE = OBSERVABLE EFFECT, because `setSubtitle(lang)` + `subtitleLang`
 *     genuinely exist and the ui Player matches textTracks on the language.
 *
 * This file mounts NO mocks of `@phlix/ui` in its premise sections — it
 * instantiates the REAL store so both premises are pinned against the shipped
 * dependency. If ui ever grows a real audio-track action (or drops
 * setSubtitle), the matching assertion goes RED here, and the
 * refusal/observable arms must be re-decided — exactly the mobile
 * NativeAudioSelectionBoundary.test.ts tripwire pattern.
 *
 * The phlix-tizen-055 section at the bottom MOUNTS the pages, so it mocks
 * only the TRANSPORT seam (`ApiClient` + `useApiBase`) via the house
 * importActual spread — `usePlayerStore` stays the REAL store there too, so
 * the subtitle-ownership assertion below (a stale reply must not dispatch
 * `setSubtitle` under the viewer's nose) keeps its teeth against the shipped
 * dependency.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license MIT
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import { usePlayerStore } from '@phlix/ui';
import { AUDIO_TRACK_APPLY_UNSUPPORTED_UI_STORE } from '@/pages/AudioTracksPage.vue';
import AudioTracksPage from '@/pages/AudioTracksPage.vue';
import SubtitleTracksPage from '@/pages/SubtitleTracksPage.vue';
import ChaptersPage from '@/pages/ChaptersPage.vue';
import AudioTrackList from '@/components/AudioTrackList.vue';
import SubtitleTrackList from '@/components/SubtitleTrackList.vue';
import ChapterList from '@/components/ChapterList.vue';
import { useTrackPreferenceStore } from '@/stores/useTrackPreferenceStore';

/**
 * Shared registry for the phlix-tizen-055 mounts (vi.hoisted so the module
 * mock factories below can reach it): in-flight fetches the test resolves
 * BY HAND (the race is in the resolve ORDER), the URL call log, and the
 * REACTIVE route params the pages' mediaId computed reads — mutating
 * `h.route.params.id` is how these tests move the route mid-load, exactly
 * the transition finding 055 says was unguarded.
 */
const h = vi.hoisted(() => ({
  route: { params: { id: '' } },
  pending: [] as Array<{ url: string; resolve: (v: unknown) => void; reject: (e: unknown) => void }>,
  calls: [] as string[],
  // S-tizen-006: STABLE router fns (one per file, not per useRouter() call)
  // so the push-then-seek pin can hand ChaptersPage a navigation promise it
  // resolves BY HAND — proving the seek waits for the navigation to settle.
  push: vi.fn<(to: unknown) => Promise<unknown>>(() => Promise.resolve()),
  back: vi.fn<() => void>(),
}));

vi.mock('vue-router', async () => {
  const { reactive } = await vi.importActual<typeof import('vue')>('vue');
  h.route = reactive(h.route);
  return {
    useRoute: () => h.route,
    useRouter: () => ({ back: h.back, push: h.push }),
  };
});

vi.mock('@phlix/ui', async () => ({
  // Forward the real module (string helpers the i18n accessor needs, the
  // REAL usePlayerStore, ...) and override ONLY the transport seam.
  ...(await vi.importActual<Record<string, unknown>>('@phlix/ui')),
  useApiBase: () => ({ value: 'http://server.test' }),
  ApiClient: class {
    constructor(_opts: unknown) {}
    get<T = unknown>(url: string): Promise<T> {
      h.calls.push(url);
      // The S511 account-settings read resolves immediately — this suite
      // races ONLY the rails the finding names (playback-info, chapters).
      if (url.endsWith('/users/me/settings')) {
        return Promise.resolve({ settings: null } as unknown as T);
      }
      let resolve!: (value: unknown) => void;
      let reject!: (error: unknown) => void;
      const promise = new Promise<unknown>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      h.pending.push({ url, resolve, reject });
      return promise as unknown as Promise<T>;
    }
    put<T = unknown>(_url: string, _body?: unknown): Promise<T> {
      return Promise.resolve({} as unknown as T);
    }
  },
}));

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('S407 audio-refusal premise — the real store has NO audio surface', () => {
  it('none of the pre-S407 duck-probe names exist on the store', () => {
    const store = usePlayerStore() as unknown as Record<string, unknown>;
    // Every name the deleted onSelectTrack probe reached for:
    for (const absent of [
      'setAudioTrack',
      'switchAudioTrack',
      'setAudioTrackId',
      'audioTracks',
      'audioTrackId',
      'activeAudioTrack',
      'currentAudioTrackId',
      'hls',
    ]) {
      expect(store[absent], `store.${absent} must stay absent while the refusal ships`).toBeUndefined();
    }
  });

  it('only the HLS MASTER URL exists — no instance to poke `.audioTrack` on', () => {
    const store = usePlayerStore() as unknown as Record<string, unknown>;
    // hlsMasterUrl is a plain string slot — the probe `hls.audioTrack = i`
    // needed an INSTANCE. Pin that what exists is not an object.
    const master = store.hlsMasterUrl;
    expect(master === null || master === undefined || typeof master === 'string').toBe(true);
  });

  it('the refusal reason is exported and non-empty (no silent no-op path exists)', () => {
    expect(typeof AUDIO_TRACK_APPLY_UNSUPPORTED_UI_STORE).toBe('string');
    expect(AUDIO_TRACK_APPLY_UNSUPPORTED_UI_STORE.length).toBeGreaterThan(0);
  });
});

describe('S407 subtitle-observable premise — the real store applies subtitles by language', () => {
  it('setSubtitle(lang) writes subtitleLang — the exact state the ui Player consumes', () => {
    const store = usePlayerStore();
    store.setSubtitle('spa');
    expect(store.subtitleLang).toBe('spa');
    store.setSubtitle(null);
    expect(store.subtitleLang).toBeNull();
  });
});

/* ========================================================================
 * phlix-tizen-055 — loader generation guards (mediaId re-check post-await)
 *
 * The three track pages capture `mediaId.value` BEFORE awaiting the rail,
 * then wrote the reply (audio/subtitle rows, chapters) and — on the
 * subtitle page — even dispatched `setSubtitle` on the SHARED player store,
 * without re-checking that the reply still belongs to the item on screen.
 * A route change mid-fetch therefore stranded the new item on the old
 * item's state (and, worse, hijacked the live player's subtitle language).
 *
 * The cure is the house T-07 `++gen`/`gen !== cur` idiom (useRequestsStore;
 * TN-8: NO second race-defense mechanism). These mounts move the route
 * WHILE a reply is in flight and resolve the pair in both orders; the
 * transport is the vi.hoisted seam above, the player store stays REAL so
 * the subtitle-ownership arm is asserted against the shipped dependency.
 * ====================================================================== */

function takePending(urlPart: string) {
  const i = h.pending.findIndex((e) => e.url.includes(urlPart));
  if (i < 0) {
    throw new Error(
      'phlix-tizen-055: no in-flight fetch matching ' + urlPart + ' — live: ' + JSON.stringify(h.pending.map((e) => e.url)),
    );
  }
  return h.pending.splice(i, 1)[0];
}

const audioRow = (id: string, language: string) => ({
  id,
  index: 0,
  stream_index: 0,
  codec: 'aac',
  language,
  channels: 2,
  bitrate: null,
  title: null,
  default: false,
});

const subtitleRow = (id: string, language: string) => ({
  id,
  index: 0,
  stream_index: 0,
  language,
  label: null,
  codec: 'subrip',
  source: 'embedded',
  hearing_impaired: false,
  url: null,
});

describe('phlix-tizen-055 — superseded track-loader replies are dropped (generation guard)', () => {
  let pinia: ReturnType<typeof createPinia>;
  const mounted: Array<{ unmount: () => void }> = [];

  /**
   * Mounts and REMEMBERS the wrapper — an abandoned mounted page keeps its
   * `watch(mediaId, …)` alive, and the shared reactive route would make it
   * fire ghost loads that race (and steal) the entries this section
   * resolves by hand. Unmount is part of the harness's honesty, not
   * housekeeping.
   */
  function mountTracked(component: unknown) {
    const wrapper = mount(component as Parameters<typeof mount>[0], {
      global: { plugins: [pinia] },
    });
    mounted.push(wrapper);
    return wrapper;
  }

  beforeEach(() => {
    // The SAME pinia drives the test-side store readers and the mounted page
    // — with two pinias, the subtitle-ownership assertions could pass
    // vacuously on a store instance the page never touched.
    pinia = createPinia();
    setActivePinia(pinia);
    h.route.params.id = 'item-a';
    h.pending.length = 0;
    h.calls.length = 0;
    globalThis.localStorage.clear();
    usePlayerStore().setSubtitle(null);
  });

  afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    usePlayerStore().setSubtitle(null);
  });

  it('audio: a reply for the superseded item cannot rewrite rows after the current load painted', async () => {
    const wrapper = mountTracked(AudioTracksPage);
    const first = takePending('item-a');
    h.route.params.id = 'item-b';
    await nextTick();
    const second = takePending('item-b');

    second.resolve({ audio_tracks: [audioRow('b-1', 'spa')] });
    await flushPromises();
    first.resolve({ audio_tracks: [audioRow('a-1', 'eng')] }); // the late, stale reply
    await flushPromises();

    const shown = wrapper.findComponent(AudioTrackList).props('tracks').map((t) => t.language);
    expect(shown).toEqual(['spa']);
    expect(wrapper.find('.audio-tracks-page__error').exists()).toBe(false);
    expect(wrapper.find('.audio-tracks-page__refusal').exists()).toBe(false);
  });

  it('audio: a FAILURE of the superseded request does not paint the error arm over the current load', async () => {
    const wrapper = mountTracked(AudioTracksPage);
    const first = takePending('item-a');
    h.route.params.id = 'item-b';
    await nextTick();
    const second = takePending('item-b');

    first.reject(new Error('old item died')); // settles while item-b is in flight
    await flushPromises();
    // The spinner belongs to item-b's load — a stale finally must not drop it
    // (that would flash the error/empty arm), and the stale catch must not
    // paint it either.
    expect(wrapper.find('.audio-tracks-page__loading').exists()).toBe(true);
    expect(wrapper.find('.audio-tracks-page__error').exists()).toBe(false);

    second.resolve({ audio_tracks: [audioRow('b-1', 'spa')] });
    await flushPromises();
    expect(wrapper.findComponent(AudioTrackList).props('tracks').map((t) => t.language)).toEqual(['spa']);
    expect(wrapper.find('.audio-tracks-page__error').exists()).toBe(false);
  });

  it('subtitle: the current load adopts its own language; a stale reply never owns the real player store', async () => {
    // Each item has a remembered language — item-b's load must adopt 'eng'
    // (the guard passes its own generation), and item-a's late reply must
    // NOT switch the SHARED real player store to 'spa' behind the viewer.
    const trackPreference = useTrackPreferenceStore();
    trackPreference.setPerItem('item-a', 'subtitle', 'spa');
    trackPreference.setPerItem('item-b', 'subtitle', 'eng');
    const playerStore = usePlayerStore();

    const wrapper = mountTracked(SubtitleTracksPage);
    const first = takePending('item-a');
    h.route.params.id = 'item-b';
    await nextTick();
    const second = takePending('item-b');

    second.resolve({ subtitle_tracks: [subtitleRow('b-1', 'eng')] });
    await flushPromises();
    expect(playerStore.subtitleLang, 'current load still adopts through the guard').toBe('eng');

    first.resolve({ subtitle_tracks: [subtitleRow('a-1', 'spa')] }); // stale
    await flushPromises();

    expect(playerStore.subtitleLang, 'stale reply must not own the live player').toBe('eng');
    expect(wrapper.findComponent(SubtitleTrackList).props('tracks').map((t) => t.id)).toEqual(['b-1']);
  });

  it('chapters: a reply for the superseded item cannot rewrite the list', async () => {
    const wrapper = mountTracked(ChaptersPage);
    const first = takePending('item-a');
    h.route.params.id = 'item-b';
    await nextTick();
    const second = takePending('item-b');

    second.resolve({ chapters: [{ index: 0, title: 'Chapter B', startSeconds: 60, endSeconds: 120 }] });
    await flushPromises();
    first.resolve({ chapters: [{ index: 0, title: 'Chapter A', startSeconds: 0, endSeconds: 60 }] }); // stale
    await flushPromises();

    expect(wrapper.findComponent(ChapterList).props('chapters').map((c) => c.title)).toEqual(['Chapter B']);
    expect(wrapper.find('.chapters-page__error').exists()).toBe(false);
  });
});

// S-tizen-006 (finding tizen-040, owner ruling "wire tizen6") — the
// push-then-seek ORDER law. The store's seekTo publishes a `lastCommand`
// that only the MOUNTED player's watcher consumes; the old seek-before-push
// dispatched the command into a player that was about to be (re)entered and
// the seek rode past unobserved. The page's vue-router seam is this file's
// shared h.push (stable fn, hoisted above), so the navigation promise can be
// resolved BY HAND and the order is observable against the REAL store.
describe('S-tizen-006 — ChaptersPage pushes FIRST, then seeks (tizen-040)', () => {
  let pinia: ReturnType<typeof createPinia>;
  const mounted: Array<{ unmount: () => void }> = [];

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    h.route.params.id = 'item-a';
    h.pending.length = 0;
    h.calls.length = 0;
    globalThis.localStorage.clear();
    usePlayerStore().setSubtitle(null);
  });

  afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    // Restore the default resolved-push fn so a later file/test never rides
    // this section's hand-deferred promise.
    h.push = vi.fn<(to: unknown) => Promise<unknown>>(() => Promise.resolve());
  });

  it('the seek command lands ONLY after the player navigation settles', async () => {
    const store = usePlayerStore();
    let resolvePush!: () => void;
    h.push = vi.fn<(to: unknown) => Promise<unknown>>(
      () => new Promise<void>((res) => { resolvePush = () => res(); }),
    );

    const wrapper = mount(ChaptersPage as Parameters<typeof mount>[0], {
      global: { plugins: [pinia] },
    });
    mounted.push(wrapper);
    const load = takePending('item-a');
    load.resolve({ chapters: [{ index: 0, title: 'Chapter A', startSeconds: 90, endSeconds: 120 }] });
    await flushPromises();

    await wrapper.findComponent(ChapterList).findAll('.chapter-list__item')[0].trigger('click');
    await flushPromises();

    // Pushed with the right shape…
    expect(h.push).toHaveBeenCalledTimes(1);
    expect(h.push).toHaveBeenCalledWith({ name: 'player', params: { id: 'item-a' } });
    // …and the command is NOT YET published: the seek waits for the route.
    // The real store's untouched state is NULL (the ref's initial value) —
    // the command object only appears once a seek is published.
    expect(store.lastCommand, 'seek must not fire before the navigation settles').toBeNull();

    resolvePush();
    await flushPromises();

    // Settled → the seek lands as the store's own command vocabulary.
    expect(store.lastCommand).toMatchObject({ type: 'seekTo', value: 90 });
  });

  it('a REJECTED navigation still seeks nothing (no phantom command on a dead route)', async () => {
    const store = usePlayerStore();
    h.push = vi.fn<(to: unknown) => Promise<unknown>>(() => Promise.reject(new Error('nav blocked')));

    const wrapper = mount(ChaptersPage as Parameters<typeof mount>[0], {
      global: { plugins: [pinia] },
    });
    mounted.push(wrapper);
    const load = takePending('item-a');
    load.resolve({ chapters: [{ index: 0, title: 'Chapter A', startSeconds: 90, endSeconds: 120 }] });
    await flushPromises();

    await wrapper.findComponent(ChapterList).findAll('.chapter-list__item')[0].trigger('click');
    await flushPromises();

    // The rejection is swallowed (void) — the viewer stays on the list and NO
    // seek command is published for a player the route never entered.
    expect(store.lastCommand).toBeNull();
  });
});
