/**
 * PlaybackMenuOverlay.test — S-tizen-006 (finding tizen-006, owner ruling
 * "wire tizen6"): the GREEN-key playback menu, the entry point that makes the
 * orphaned chapters / audio-tracks / subtitle-tracks routes reachable.
 *
 * What this suite owns (the bridge half of the feature is pinned in
 * tizenBridge.test.ts — the GREEN live-gate, the ladder layer, the route-leave
 * close; the caption half in ActionToastOverlay.test.ts):
 *  - render-gate: the card paints ONLY while `playbackMenuPending` is set —
 *    an ordinary session renders nothing (the overlay law of every card app);
 *  - the three rows push the three picker route NAMES with the CURRENT media
 *    id as `params.id` — the exact registration names pinned in main.test.ts;
 *  - the close-before-push ORDER law: a row retires the card first, so the
 *    menu can never sit over the page it opened;
 *  - the honest no-op: a current id that vanished between open and answer
 *    closes the card and navigates NOTHING;
 *  - D-pad within the card: arrows cycle the three rows (the card owns focus
 *    on a spatial-nav-off route — the documented exception to the
 *    presentational no-focus doctrine, and this suite is where that exception
 *    is allowed to exist);
 *  - open → the first row holds the ring;
 *  - the shared-ref close voices (BACK ladder / route-leave / row) all land
 *    on the same `closePlaybackMenu`.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import PlaybackMenuOverlay from '@/components/PlaybackMenuOverlay.vue';
import {
  closePlaybackMenu,
  openPlaybackMenu,
  playbackMenuIsOpen,
  playbackMenuPending
} from '@/playbackMenu';

// The route hand-off the rows navigate through + the player store the id
// reads from — both via the house vi.hoisted seam.
const h = vi.hoisted(() => ({
  push: vi.fn<(to: unknown) => Promise<unknown>>(),
  current: { id: 'media-1' } as { id: string } | null,
}));

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: h.push }),
}));

vi.mock('@phlix/ui', async () => ({
  // Forward the real pure-string exports the i18n accessor imports; override
  // only the player store the card reads its media id from.
  ...(await vi.importActual<Record<string, unknown>>('@phlix/ui')),
  usePlayerStore: () => ({ get current() { return h.current; } }),
}));

function mountCard() {
  // ATTACHED mount: the card owns its focus (the documented player-route
  // exception), and jsdom only moves `document.activeElement` for nodes in
  // the live document — a detached VTU target would make the focus pins vacuous.
  return mount(PlaybackMenuOverlay, { attachTo: document.body });
}

function rowButton(wrapper: ReturnType<typeof mountCard>, route: string) {
  return wrapper.get(`[data-testid="playback-menu-${route}"]`);
}

beforeEach(() => {
  playbackMenuPending.value = false;
  h.push = vi.fn<(to: unknown) => Promise<unknown>>(() => Promise.resolve());
  h.current = { id: 'media-1' };
});

afterEach(() => {
  playbackMenuPending.value = false;
  vi.restoreAllMocks();
});

describe('PlaybackMenuOverlay — the render gate', () => {
  it('renders NOTHING while the bridge has not raised the card', () => {
    const wrapper = mountCard();
    expect(wrapper.find('[data-playback-menu-panel]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('paints the dialog with exactly the three picker rows when raised', async () => {
    const wrapper = mountCard();
    openPlaybackMenu();
    await nextTick();
    const panel = wrapper.find('[data-playback-menu-panel]');
    expect(panel.exists()).toBe(true);
    expect(panel.attributes('role')).toBe('dialog');
    expect(panel.attributes('aria-modal')).toBe('true');
    // The spatial-pool confinement attribute (S-tizen-04 vocabulary).
    expect(panel.attributes('data-spatial-takeover')).toBeDefined();
    expect(wrapper.findAll('.playback-menu__btn')).toHaveLength(3);
    // Row labels REUSE the picker pages' own titles (no near-duplicate
    // strings): Chapters / Audio Tracks / Subtitle Tracks.
    expect(rowButton(wrapper, 'chapters').text()).toBe('Chapters');
    expect(rowButton(wrapper, 'audio-tracks').text()).toBe('Audio Tracks');
    expect(rowButton(wrapper, 'subtitle-tracks').text()).toBe('Subtitle Tracks');
    wrapper.unmount();
  });

  it('the card retires the moment the shared ref drops (BACK rung / route-leave)', async () => {
    const wrapper = mountCard();
    openPlaybackMenu();
    await nextTick();
    closePlaybackMenu();
    await nextTick();
    expect(wrapper.find('[data-playback-menu-panel]').exists()).toBe(false);
    wrapper.unmount();
  });
});

describe('PlaybackMenuOverlay — rows navigate the picker routes', () => {
  it('each row pushes its route name with the current media id', async () => {
    const wrapper = mountCard();

    for (const [route, expected] of [
      ['chapters', { name: 'chapters', params: { id: 'media-1' } }],
      ['audio-tracks', { name: 'audio-tracks', params: { id: 'media-1' } }],
      ['subtitle-tracks', { name: 'subtitle-tracks', params: { id: 'media-1' } }],
    ] as const) {
      // The card is RAISED PER ROW: answering a row closes it (the order law
      // pinned below), so one open could only ever drive one navigation.
      openPlaybackMenu();
      await nextTick();
      h.push.mockClear();
      await rowButton(wrapper, route).trigger('click');
      expect(h.push).toHaveBeenCalledTimes(1);
      expect(h.push).toHaveBeenCalledWith(expected);
      expect(playbackMenuIsOpen()).toBe(false);
    }
    wrapper.unmount();
  });

  it('a row closes the card BEFORE it navigates (the order law)', async () => {
    const order: string[] = [];
    h.push = vi.fn(() => {
      order.push(`push:open=${playbackMenuIsOpen()}`);
      return Promise.resolve();
    });
    const wrapper = mountCard();
    openPlaybackMenu();
    await nextTick();
    await rowButton(wrapper, 'chapters').trigger('click');
    // The menu must not outlive the navigation it starts: by the time push
    // runs, the card is already down.
    expect(order).toEqual(['push:open=false']);
    expect(playbackMenuIsOpen()).toBe(false);
    wrapper.unmount();
  });

  it('a vanished media id closes the card and navigates NOTHING (honest no-op)', async () => {
    const wrapper = mountCard();
    openPlaybackMenu();
    await nextTick();
    h.current = null; // STOP on the player between open and answer
    h.push.mockClear();
    await rowButton(wrapper, 'audio-tracks').trigger('click');
    expect(h.push).not.toHaveBeenCalled();
    expect(playbackMenuIsOpen()).toBe(false);
    wrapper.unmount();
  });
});

describe('PlaybackMenuOverlay — D-pad within the card (spatial-nav is OFF on the player route)', () => {
  it('opening focuses the first row so OK answers immediately', async () => {
    const wrapper = mountCard();
    openPlaybackMenu();
    await nextTick();
    await nextTick(); // the focus hop rides nextTick inside the watcher
    expect(document.activeElement).toBe(rowButton(wrapper, 'chapters').element);
    wrapper.unmount();
  });

  it('Down/Right walk forward, Up/Left walk back, and the ring wraps', async () => {
    const wrapper = mountCard();
    openPlaybackMenu();
    await nextTick();
    await nextTick();

    const chapters = rowButton(wrapper, 'chapters').element;
    const audio = rowButton(wrapper, 'audio-tracks').element;
    const subs = rowButton(wrapper, 'subtitle-tracks').element;

    await rowButton(wrapper, 'chapters').trigger('keydown', { key: 'ArrowDown' });
    expect(document.activeElement).toBe(audio);
    await rowButton(wrapper, 'audio-tracks').trigger('keydown', { key: 'ArrowRight' });
    expect(document.activeElement).toBe(subs);
    await rowButton(wrapper, 'subtitle-tracks').trigger('keydown', { key: 'ArrowDown' });
    expect(document.activeElement, 'wraps past the last row').toBe(chapters);
    await rowButton(wrapper, 'chapters').trigger('keydown', { key: 'ArrowUp' });
    expect(document.activeElement, 'wraps before the first row').toBe(subs);
    wrapper.unmount();
  });

  it('an arrow from OUTSIDE the row set moves nothing', async () => {
    const wrapper = mountCard();
    openPlaybackMenu();
    await nextTick();
    await nextTick();
    const before = document.activeElement;
    await wrapper.get('[data-playback-menu-panel]').trigger('keydown', { key: 'ArrowDown' });
    expect(document.activeElement).toBe(before);
    wrapper.unmount();
  });
});

describe('PlaybackMenuOverlay — the shared ref module (playbackMenu.ts)', () => {
  it('open/close/isOpen are the three voices of ONE ref, both idempotent', () => {
    expect(playbackMenuIsOpen()).toBe(false);
    openPlaybackMenu();
    openPlaybackMenu(); // idempotent — a second open is the card staying up
    expect(playbackMenuIsOpen()).toBe(true);
    closePlaybackMenu();
    closePlaybackMenu(); // idempotent — closing what is not open changes nothing
    expect(playbackMenuIsOpen()).toBe(false);
    expect(playbackMenuPending.value).toBe(false);
  });
});
