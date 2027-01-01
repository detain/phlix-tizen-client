/**
 * ActionToastOverlay.test — S516 AD-13 transient action-caption pins.
 *
 * AC1: self-clears on the ~1 s timer AND on an explicit remote key (dismiss
 *      path pinned); non-blocking while shown.
 * AC2: focus-safe — showing a caption never moves/creates DOM focus, the root
 *      carries no tabindex + is aria-hidden, and dismissal is key-reachable.
 * AC3: the RENDER never stacks — one visible slot at a time. S526/AD-10 keeps
 *      that guarantee while generalising the store behind it into a bounded
 *      FIFO: a burst of DISTINCT actions now queues in order (the single armed
 *      timer drains head→next) instead of clobbering; a held-key repeat of the
 *      SAME caption still just refreshes the one window (S516 pin).
 *
 * The REAL `remoteManager` singleton is used: the component wires to the live
 * event bus, so emits + one legacy-dispatched document keydown pin the actual
 * production seam (the fakeKeyEvent shape follows RemoteManager.test.ts).
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia, type Pinia } from 'pinia';
// S-tizen-018 (tizen-054): explicit idempotent install — the same singleton
// the component wires through.
import { installRemoteManager } from '@/remote/RemoteManager';
const remoteManager = installRemoteManager();
import KeyMapping from '@/remote/KeyMapping';
import { lastGreenWasLive, lastTransportWasLive, lastYellowWasLive } from '@/tizenBridge';
import ActionToastOverlay from '@/components/ActionToastOverlay.vue';
import {
  useActionToastStore,
  ACTION_TOAST_AUTO_CLEAR_MS
} from '@/stores/useActionToastStore';

/** A REAL KeyboardEvent (jsdom refuses plain objects at dispatchEvent) with
 * the legacy `keyCode` the RemoteManager reads overridden onto it — same shape
 * the production webview delivers. */
function legacyKeyDown(keyCode: number): void {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'keyCode', { get: () => keyCode });
  document.dispatchEvent(event);
}

/** A focusable neighbour standing in for "the control the viewer is on". */
function mountOverlay(pinia: Pinia) {
  document.body.innerHTML = '<input id="other-focus" type="text" />' as unknown as string;
  const focusTarget = document.getElementById('other-focus') as HTMLElement;
  focusTarget.setAttribute('tabindex', '0');
  focusTarget.focus();
  expect(document.activeElement).toBe(focusTarget);
  return mount(ActionToastOverlay, { attachTo: document.body, global: { plugins: [pinia] } });
}

let pinia: Pinia;

// Fresh pinia per test (the store is app-scoped through it).
beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
});

afterEach(() => {
  // Drop any caption still showing so its timer can't leak into the next test
  // (unmount's dismiss only covers what THIS test's wrapper rendered).
  useActionToastStore().dismiss();
  // S-tizen-023: these tests drive the bridge's published verdicts directly
  // (the way the bridge would on the same emit) — reset both gates to down.
  lastTransportWasLive.value = false;
  lastYellowWasLive.value = false;
  lastGreenWasLive.value = false; // S-tizen-006: the GREEN gate too
  document.body.innerHTML = '';
});

describe('useActionToastStore (S516 AD-13)', () => {
  it('show() paints the single slot and self-clears on the ~1 s timer', () => {
    vi.useFakeTimers();
    const toast = useActionToastStore();
    toast.show('Play');
    expect(toast.caption).toBe('Play');
    expect(toast.visible).toBe(true);
    vi.advanceTimersByTime(ACTION_TOAST_AUTO_CLEAR_MS - 1);
    expect(toast.caption).toBe('Play');
    vi.advanceTimersByTime(1);
    expect(toast.caption).toBeNull();
    expect(toast.visible).toBe(false);
  });

  it('a burst of distinct actions QUEUES in order yet keeps exactly ONE armed timer (S510 no-stack, S526 FIFO)', () => {
    vi.useFakeTimers();
    const toast = useActionToastStore();
    toast.show('Play');
    toast.show('Pause');
    // The first announcement is on screen; the second waits its turn — the
    // render slot never stacks, but nothing is silently clobbered either.
    expect(toast.caption).toBe('Play');
    expect(toast.pending).toBe(1);
    expect(vi.getTimerCount()).toBe(1);
    // One window elapses: Play clears, the queue drains Pause into the slot
    // (re-arming the SAME single window), still exactly one timer live.
    vi.advanceTimersByTime(ACTION_TOAST_AUTO_CLEAR_MS);
    expect(toast.caption).toBe('Pause');
    expect(toast.pending).toBe(0);
    expect(vi.getTimerCount()).toBe(1);
    // The drained caption then self-clears to an empty feed with no timer left.
    vi.advanceTimersByTime(ACTION_TOAST_AUTO_CLEAR_MS);
    expect(toast.caption).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('dismiss() clears early and disarms the timer', () => {
    vi.useFakeTimers();
    const toast = useActionToastStore();
    toast.show('Rewind');
    toast.dismiss();
    expect(toast.caption).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(ACTION_TOAST_AUTO_CLEAR_MS * 2);
    expect(toast.caption).toBeNull();
  });

  it('empty captions are refused (nothing to echo)', () => {
    const toast = useActionToastStore();
    toast.show('');
    expect(toast.caption).toBeNull();
  });

  it('identical consecutive captions bump the nonce so the render window restarts', () => {
    const toast = useActionToastStore();
    toast.show('Play/Pause');
    const first = toast.nonce;
    toast.show('Play/Pause');
    expect(toast.nonce).toBe(first + 1);
    expect(toast.caption).toBe('Play/Pause');
  });
});

describe('ActionToastOverlay (S516 AD-13)', () => {
  it('a PLAY_PAUSE remote action captions through the live bus + KeyMapping display name', async () => {
    // S-tizen-023: PLAY_PAUSE is a player-state key — the bridge's route gate
    // must have published this press live for it to echo.
    lastTransportWasLive.value = true;
    const wrapper = mountOverlay(pinia);
    remoteManager.emit('action', { key: 'PLAY_PAUSE' });
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('Play/Pause');
    wrapper.unmount();
  });

  it('AC1 — real document keydown through the RemoteManager seam shows the action caption', async () => {
    lastTransportWasLive.value = true; // S-tizen-023 live verdict (see above)
    const wrapper = mountOverlay(pinia);
    // 10252 = the S509 dedicated Play/Pause toggle.
    legacyKeyDown(10252);
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('Play/Pause');
    wrapper.unmount();
  });

  it('AC1 — the NEXT remote key dismisses the current caption (key-activatable, single slot)', async () => {
    lastTransportWasLive.value = true; // S-tizen-023: PAUSE is a gated key
    const wrapper = mountOverlay(pinia);
    remoteManager.emit('action', { key: 'PAUSE' });
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('Pause');
    // 37 = LEFT: mapped (keydown fires) but NOT immediate → pure dismissal.
    legacyKeyDown(37);
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('');
    wrapper.unmount();
  });

  it('AC3 — held-key repeat refreshes the ONE caption, never stacks', async () => {
    lastTransportWasLive.value = true; // S-tizen-023: FAST_FORWARD is a gated key
    const wrapper = mountOverlay(pinia);
    remoteManager.emit('action', { key: 'FAST_FORWARD' });
    remoteManager.emit('action', { key: 'FAST_FORWARD', repeat: true });
    remoteManager.emit('action', { key: 'FAST_FORWARD', repeat: true });
    await wrapper.vm.$nextTick();
    expect(wrapper.findAll('.action-toast')).toHaveLength(1);
    expect(wrapper.text()).toBe('Fast Forward');
    wrapper.unmount();
  });

  it('M-TIZEN-32 — a DIGIT_COMMIT drain captions nothing (no consumer yet), real actions still caption', async () => {
    const wrapper = mountOverlay(pinia);
    // The digit buffer draining is NOT a viewer-facing action: echoing
    // "Digits" would toast nothing. The skip must be silent, not a clobber.
    remoteManager.emit('action', { key: 'DIGIT_COMMIT', value: '7' });
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('');
    expect(useActionToastStore().caption).toBeNull();
    // The caption layer stays alive: the next real action still echoes.
    lastTransportWasLive.value = true; // S-tizen-023 live verdict for PLAY
    remoteManager.emit('action', { key: 'PLAY' });
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('Play');
    wrapper.unmount();
  });

  it('digit presses never caption (TIZ-S17: no consumer, no toast)', async () => {
    const wrapper = mountOverlay(pinia);
    legacyKeyDown(49);
    legacyKeyDown(50);
    await wrapper.vm.$nextTick();
    expect(useActionToastStore().caption).toBeNull();
    vi.advanceTimersByTime(2000);
    await wrapper.vm.$nextTick();
    expect(useActionToastStore().caption).toBeNull();
    wrapper.unmount();
  });

  it('M-TIZEN-01 — the CHANNEL_UP/CHANNEL_DOWN zap-guard swallow captions nothing; the one set drives it', async () => {
    const wrapper = mountOverlay(pinia);
    // The channel pair is a NEGATIVE consumer (M-TIZEN-09): its immediate+
    // handled classification exists to preventDefault a live-TV zap. Captioning
    // "Channel Up"/"Channel Down" would echo a function that did not happen.
    for (const key of ['CHANNEL_UP', 'CHANNEL_DOWN'] as const) {
      remoteManager.emit('action', { key });
      await wrapper.vm.$nextTick();
      expect(useActionToastStore().caption, key).toBeNull();
    }
    expect(wrapper.text()).toBe('');
    // Both keys remain EMITTED (RemoteManager classification untouched — the
    // swallow is the feature); only the caption layer went quiet:
    expect(KeyMapping.isSilentAction('CHANNEL_UP')).toBe(true);
    expect(KeyMapping.isImmediate('CHANNEL_UP')).toBe(true);
    // The display rows survive as vocabulary (not an echo promise):
    expect(KeyMapping.getDisplayName('CHANNEL_UP')).toBe('Channel Up');
    // And real actions still caption through the same set check:
    lastTransportWasLive.value = true; // S-tizen-023 live verdict for STOP
    remoteManager.emit('action', { key: 'STOP' });
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('Stop');
    wrapper.unmount();
  });

  it('AC2 — showing a caption never steals focus and the root is inert chrome', async () => {
    lastTransportWasLive.value = true; // S-tizen-023: STOP is a gated key
    const wrapper = mountOverlay(pinia);
    remoteManager.emit('action', { key: 'STOP' });
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('Stop');
    // Focus still sits on the neighbour control — the toast never focused itself.
    const focusTarget = document.getElementById('other-focus') as HTMLElement;
    expect(focusTarget.isSameNode(document.activeElement)).toBe(true);
    const root = wrapper.get('.action-toast').element;
    expect(root.hasAttribute('tabindex')).toBe(false);
    expect(root.getAttribute('aria-hidden')).toBe('true');
    wrapper.unmount();
  });

  it('focus-landed echo: focusin on a labelled control captions it', async () => {
    const wrapper = mountOverlay(pinia);
    const field = document.getElementById('other-focus') as HTMLElement;
    field.setAttribute('aria-label', 'Server address');
    field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('Server address');
    wrapper.unmount();
  });

  it('focus-landed echo collapses whitespace and truncates long labels honestly', async () => {
    const wrapper = mountOverlay(pinia);
    const span = document.createElement('span');
    span.setAttribute('tabindex', '0');
    span.textContent = '  Continue   watching   '.repeat(5);
    document.body.appendChild(span);
    span.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await wrapper.vm.$nextTick();
    const caption = wrapper.text();
    expect(caption.startsWith('Continue watching')).toBe(true);
    expect(caption.length).toBeLessThanOrEqual(48);
    expect(caption.endsWith('\u2026')).toBe(true);
    wrapper.unmount();
  });

  it('focusin on an unlabelled, empty element shows nothing', async () => {
    const wrapper = mountOverlay(pinia);
    const bare = document.createElement('div');
    document.body.appendChild(bare);
    bare.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('');
    wrapper.unmount();
  });

  it('self-clears after the auto window while mounted', async () => {
    vi.useFakeTimers();
    lastTransportWasLive.value = true; // S-tizen-023: PLAY is a gated key
    const wrapper = mountOverlay(pinia);
    remoteManager.emit('action', { key: 'PLAY' });
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('Play');
    vi.advanceTimersByTime(ACTION_TOAST_AUTO_CLEAR_MS);
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('');
    vi.useRealTimers();
    wrapper.unmount();
  });

  it('unmount detaches every listener — later keys are inert (T-05)', async () => {
    const wrapper = mountOverlay(pinia);
    wrapper.unmount();
    expect(() => legacyKeyDown(415)).not.toThrow();
    expect(document.querySelector('.action-toast')).toBeNull();
  });

  // Review M5 — the context-dependent half of the silent-action law: YELLOW
  // captions ONLY when the bridge marked this very press functional. The
  // bridge's listener registers before this overlay mounts (main.ts boot
  // order), so in production the ref read here is always THIS emit's verdict;
  // these tests drive the seam directly the way the bridge would.
  it('M5: a YELLOW the bridge found non-functional captions NOTHING', async () => {
    lastYellowWasLive.value = false;
    const wrapper = mountOverlay(pinia);
    remoteManager.emit('action', { key: 'YELLOW' });
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('');
    lastYellowWasLive.value = false;
    wrapper.unmount();
  });

  it('M5: a functional YELLOW captions its display name like any real action', async () => {
    lastYellowWasLive.value = true;
    const wrapper = mountOverlay(pinia);
    remoteManager.emit('action', { key: 'YELLOW' });
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe(KeyMapping.getDisplayName('YELLOW'));
    lastYellowWasLive.value = false;
    wrapper.unmount();
  });

  // S-tizen-006 (finding tizen-006) — the GREEN playback menu rides the same
  // context-dependent gate: off the player route (or with no current media
  // id) the bridge swallowed the press, so the caption layer stays silent.
  it('S-tizen-006: a GREEN the bridge found non-functional captions NOTHING', async () => {
    lastGreenWasLive.value = false;
    const wrapper = mountOverlay(pinia);
    remoteManager.emit('action', { key: 'GREEN' });
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('');
    wrapper.unmount();
  });

  it('S-tizen-006: a functional GREEN captions its display name', async () => {
    lastGreenWasLive.value = true;
    const wrapper = mountOverlay(pinia);
    remoteManager.emit('action', { key: 'GREEN' });
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe(KeyMapping.getDisplayName('GREEN'));
    wrapper.unmount();
  });

  it('M5: the YELLOW gate is its own — ungated keys caption regardless of the refs', async () => {
    // S-tizen-023 narrowed this law: PLAY is now a ROUTE-gated key (its own
    // pin below), so the "regardless" arm rides on HOME — a navigator the
    // bridge answers everywhere and never gates.
    lastYellowWasLive.value = false;
    lastTransportWasLive.value = false;
    const wrapper = mountOverlay(pinia);
    remoteManager.emit('action', { key: 'HOME' });
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('Home');
    wrapper.unmount();
  });

  // S-tizen-023 (finding tizen-031) — YELLOW's live-gate model extended to
  // every player-state key: a press the bridge swallowed off the player route
  // publishes lastTransportWasLive=false BEFORE this overlay reads it (the
  // same boot-order law as M5), so the caption layer stays silent for a
  // surface that is not on screen.
  it('S-tizen-023: a swallowed transport press captions NOTHING (route gate, M5 model)', async () => {
    lastTransportWasLive.value = false;
    const wrapper = mountOverlay(pinia);
    for (const key of ['PLAY', 'PAUSE', 'MUTE', 'VOLUME_UP', 'VOLUME_DOWN', 'STOP'] as const) {
      remoteManager.emit('action', { key });
      await wrapper.vm.$nextTick();
      expect(useActionToastStore().caption, key).toBeNull();
    }
    expect(wrapper.text()).toBe('');
    wrapper.unmount();
  });

  it('S-tizen-023: a live transport press captions its display name like any real action', async () => {
    lastTransportWasLive.value = true;
    const wrapper = mountOverlay(pinia);
    remoteManager.emit('action', { key: 'MUTE' });
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe(KeyMapping.getDisplayName('MUTE'));
    wrapper.unmount();
  });

  it('S-tizen-023: the transport gate does not touch the navigator keys', async () => {
    lastTransportWasLive.value = false;
    const wrapper = mountOverlay(pinia);
    remoteManager.emit('action', { key: 'BACK' });
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe('Back');
    wrapper.unmount();
  });
});
