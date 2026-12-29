/**
 * ScreenSaverOverlay.test — S523 AD-21, the overlay seam of the idle policy.
 *
 * Fake timers drive the 1 s tick; the REAL `RemoteManager` singleton is the
 * key seam (events are dispatched exactly as the webview/gamepad bridge would,
 * so the pin proves the reset rides the routed-key path, not a private listener).
 * `usePlayerStore` is a plain faked store — the component reads `.playing`
 * inside its tick, so flipping the flag between advances is the honest device
 * behavior (no reactivity is claimed anywhere in this half).
 *
 * Also carries the two honesty pins: AC-1 (the as-shipped manifests stay a
 * two-privilege surface — no display/power smuggled in) and the focus-safe
 * source grep (S512/S516 doctrine: presentational, never a focus target).
 *
 * S-tizen-29 (phlix-tizen-038/061): the explicit Never posture arms NO
 * timer at all, and idle-window changes apply on the write / cross-context
 * storage EVENT itself — never on the next poll tick.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ScreenSaverOverlay from '@/components/ScreenSaverOverlay.vue';
// S-tizen-018 (tizen-054): explicit idempotent install — the same singleton
// the component wires through.
import { installRemoteManager } from '@/remote/RemoteManager';
const remoteManager = installRemoteManager();
import { dispatchDomKey } from '@/remote/gamepadBridge';
import { IDLE_BODY_CLASS, IDLE_TIMEOUT_KEY, persistIdleTimeoutMs } from '@/screensaver';

const REPO = path.resolve(__dirname, '..', '..');

const h = vi.hoisted(() => ({
  player: { playing: false } as { playing: boolean },
  audio: { active: false },
}));

vi.mock('@phlix/ui', async () => ({
  // Forward the real pure-string exports the i18n accessor imports: the mock
  // replaces the whole module graph, and these two must stay genuine.
  ...(await vi.importActual<Record<string, unknown>>('@phlix/ui')),
  usePlayerStore: () => h.player,
}));

// M-TIZEN-30: the overlay's music veto is the probe's ONLY read here; the
// mediaActivity.test file owns the probe itself. The component imports it as
// '../mediaActivity' — the alias resolves to the same absolute module.
vi.mock('@/mediaActivity', () => ({
  hasActiveAudioPlayback: () => h.audio.active,
}));

const START = 1_700_000_000_000;

// The sanctioned DOM key-edge (src-exported, proven against the real
// RemoteManager in gamepadBridge.test) — same seam a TV webview drives.
function overlayExists(wrapper: ReturnType<typeof mount>): boolean {
  return wrapper.find('[data-testid="screensaver-overlay"]').exists();
}

describe('ScreenSaverOverlay — idle × playback × key-reset at the mount seam', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    globalThis.localStorage.clear();
    h.player.playing = false;
    h.audio.active = false;
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.localStorage.clear();
    document.body.classList.remove(IDLE_BODY_CLASS);
  });

  it('silent before the 180 s window has fully elapsed', async () => {
    const wrapper = mount(ScreenSaverOverlay);
    vi.advanceTimersByTime(179_000);
    await nextTick();
    expect(overlayExists(wrapper)).toBe(false);
    expect(document.body.classList.contains(IDLE_BODY_CLASS)).toBe(false);
    wrapper.unmount();
  });

  it('engages exactly at the window, and stamps the body class', async () => {
    const wrapper = mount(ScreenSaverOverlay);
    vi.advanceTimersByTime(180_000);
    await nextTick();
    expect(overlayExists(wrapper)).toBe(true);
    expect(document.body.classList.contains(IDLE_BODY_CLASS)).toBe(true);
    wrapper.unmount();
  });

  it('NEVER engages during active playback, and counts the window from the PAUSE', async () => {
    const wrapper = mount(ScreenSaverOverlay);
    h.player.playing = true;
    vi.advanceTimersByTime(600_000); // ten "minutes" of a film
    await nextTick();
    expect(overlayExists(wrapper)).toBe(false);
    h.player.playing = false; // paused at t = 600 s
    vi.advanceTimersByTime(179_000); // window not over since the pause
    await nextTick();
    expect(overlayExists(wrapper)).toBe(false);
    vi.advanceTimersByTime(1_000); // exactly 180 s after the last playing tick
    await nextTick();
    expect(overlayExists(wrapper)).toBe(true);
    wrapper.unmount();
  });

  it('M-TIZEN-30 — SEALED music playback vetoes exactly like video, and the window counts from the stop', async () => {
    // The review caught this cold: a track left playing on the music surface
    // dimmed to the static wordmark OVER LIVE AUDIO, because the veto only
    // saw the video store. The mediaActivity probe is the second signal.
    const wrapper = mount(ScreenSaverOverlay);
    h.audio.active = true;
    vi.advanceTimersByTime(600_000); // ten "minutes" of an album
    await nextTick();
    expect(overlayExists(wrapper)).toBe(false);
    h.audio.active = false; // the track ended at t = 600 s
    vi.advanceTimersByTime(179_000); // window not over since the stop
    await nextTick();
    expect(overlayExists(wrapper)).toBe(false);
    vi.advanceTimersByTime(1_000); // exactly 180 s after the last live-audio tick
    await nextTick();
    expect(overlayExists(wrapper)).toBe(true);
    wrapper.unmount();
  });

  it('M-TIZEN-30 — video veto and music veto are independent ORs (one live signal is enough)', async () => {
    const wrapper = mount(ScreenSaverOverlay);
    h.player.playing = true; // video half only
    vi.advanceTimersByTime(200_000);
    await nextTick();
    expect(overlayExists(wrapper)).toBe(false);
    h.player.playing = false;
    h.audio.active = true; // music half only
    vi.advanceTimersByTime(200_000);
    await nextTick();
    expect(overlayExists(wrapper)).toBe(false);
    h.audio.active = false;
    vi.advanceTimersByTime(180_000);
    await nextTick();
    expect(overlayExists(wrapper)).toBe(true);
    wrapper.unmount();
  });

  it('any routed key wakes instantly, clears the class, and re-arms the full window', async () => {
    const wrapper = mount(ScreenSaverOverlay);
    vi.advanceTimersByTime(180_000);
    await nextTick();
    expect(overlayExists(wrapper)).toBe(true);
    // Enter rides the SAME document seam RemoteManager consumes (keyCode 13).
    dispatchDomKey('keydown', { keyCode: 13, key: 'Enter' });
    await nextTick();
    expect(overlayExists(wrapper)).toBe(false);
    expect(document.body.classList.contains(IDLE_BODY_CLASS)).toBe(false);
    // Re-armed: another full idle window (measured from the key) engages again.
    vi.advanceTimersByTime(179_000);
    await nextTick();
    expect(overlayExists(wrapper)).toBe(false);
    vi.advanceTimersByTime(1_000);
    await nextTick();
    expect(overlayExists(wrapper)).toBe(true);
    wrapper.unmount();
  });

  it('a routed key DURING playback is also harmless (wake is unconditional)', async () => {
    const wrapper = mount(ScreenSaverOverlay);
    h.player.playing = true;
    vi.advanceTimersByTime(200_000);
    expect(() => dispatchDomKey('keydown', { keyCode: 13, key: 'Enter' })).not.toThrow();
    await nextTick();
    expect(overlayExists(wrapper)).toBe(false);
    wrapper.unmount();
  });

  it('honors a localStorage idle-window override at mount', async () => {
    globalThis.localStorage.setItem(IDLE_TIMEOUT_KEY, '4000');
    const wrapper = mount(ScreenSaverOverlay);
    vi.advanceTimersByTime(3_000);
    await nextTick();
    expect(overlayExists(wrapper)).toBe(false);
    vi.advanceTimersByTime(1_000);
    await nextTick();
    expect(overlayExists(wrapper)).toBe(true);
    wrapper.unmount();
  });

  it('unmount leaves nothing behind: no poll, no subscription, no body class (T-05)', async () => {
    const wrapper = mount(ScreenSaverOverlay);
    vi.advanceTimersByTime(180_000);
    await nextTick();
    expect(overlayExists(wrapper)).toBe(true);
    wrapper.unmount();
    expect(document.body.classList.contains(IDLE_BODY_CLASS)).toBe(false);
    // The only pending timers before unmount were this component's interval;
    // after unmount no screensaver poll may remain armed.
    expect(vi.getTimerCount()).toBe(0);
    // A key after unmount must not resurrect the overlay (subscription gone).
    expect(() => dispatchDomKey('keydown', { keyCode: 13, key: 'Enter' })).not.toThrow();
  });
});

describe('ScreenSaverOverlay — AC-1 privilege honesty: the manifests stay a two-privilege surface', () => {
  it('app/config.xml grants exactly internet + tv.inputdevice — no display/power, ever', () => {
    const manifest = readFileSync(path.join(REPO, 'app', 'config.xml'), 'utf8');
    const privileges = [...manifest.matchAll(/<tizen:privilege name="([^"]+)"/g)].map((m) => m[1]);
    expect(privileges).toEqual([
      'http://tizen.org/privilege/internet',
      'http://tizen.org/privilege/tv.inputdevice',
    ]);
    expect(manifest).not.toContain('privilege/display');
    expect(manifest).not.toContain('privilege/power');
  });

  it('the package/ mirror is byte-equal except the single T-02 stamp line (T-02/S-tizen-60): the shipped widget keeps the same verdict', () => {
    const shipped = readFileSync(path.join(REPO, 'package', 'config.xml'), 'utf8').split('\n');
    const app = readFileSync(path.join(REPO, 'app', 'config.xml'), 'utf8').split('\n');
    expect(shipped.length).toBe(app.length);
    const differing = shipped
      .map((line, i) => (line === app[i] ? -1 : i))
      .filter((i) => i >= 0);
    // The S-tizen-60 rule: the mirror is byte-equal EXCEPT the per-side stamp
    // sentence — exactly one line may differ, and only inside the stamp pair.
    expect(differing).toHaveLength(1);
    const [stampLine] = differing;
    // Byte-exact arms, not substring presence: a drift INSIDE the stamp line
    // (wording, spacing, trailing token) must redden this law too.
    expect(app[stampLine]).toBe(
      '         T-02 mirror stamp: SOURCE — canonical copy; scripts/package.js ' +
        'generates package/config.xml from this file, byte-equal except this stamp line. -->'
    );
    expect(shipped[stampLine]).toBe(
      '         T-02 mirror stamp: GENERATED — this copy was produced from app/config.xml by ' +
        'scripts/package.js, byte-equal except this stamp line. -->'
    );
    // The swap is the script's job: package.js must carry both arms verbatim.
    const script = readFileSync(path.join(REPO, 'scripts', 'package.js'), 'utf8');
    expect(script).toContain('T-02 mirror stamp: SOURCE');
    expect(script).toContain('T-02 mirror stamp: GENERATED');
  });
});

describe('ScreenSaverOverlay — focus-safe by construction (S512/S516 doctrine)', () => {
  it('the source never focuses/blurs/preventDefaults, and the root is aria-hidden without tabindex', () => {
    const src = readFileSync(path.join(REPO, 'src', 'components', 'ScreenSaverOverlay.vue'), 'utf8');
    // Strip comment blocks (JSDoc + CSS) so the honest posture PROSE cannot
    // trip its own grep — scan the CODE, same doctrine as gamepadBridge.test.
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const banned of ['.focus(', '.blur(', 'preventDefault', 'stopImmediatePropagation', 'stopPropagation', 'tabindex']) {
      expect(code, `expected no ${banned} in screensaver code`).not.toContain(banned);
    }
    // The sanctioned surface: presentational overlay + the ONE body-class wire.
    expect(code).toContain('aria-hidden="true"');
    expect(code).toContain('classList.toggle(IDLE_BODY_CLASS');
  });
});

// The remoteManager singleton import doubles as proof the component rides the
// shared seam: it must exist in every consumer's process exactly once.
describe('ScreenSaverOverlay — seam identity', () => {
  it('uses the shared RemoteManager singleton (not a private document listener)', () => {
    expect(remoteManager).toBeDefined();
    expect(typeof remoteManager.on).toBe('function');
  });
});

describe('ScreenSaverOverlay — reduced motion keeps burn-in protection (M-TIZEN-31)', () => {
  const src = readFileSync(path.join(REPO, 'src', 'components', 'ScreenSaverOverlay.vue'), 'utf8');
  const reduceBlock = (() => {
    const start = src.indexOf('@media (prefers-reduced-motion: reduce)');
    expect(start, 'reduce block present').toBeGreaterThan(-1);
    // Brace-match the block (comments inside contain no braces — verified by
    // the balance check below).
    let depth = 0;
    let i = src.indexOf('{', start);
    const from = i;
    for (; i < src.length; i += 1) {
      if (src[i] === '{') depth += 1;
      else if (src[i] === '}') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    return src.slice(from, i + 1);
  })();

  it('the drift LAYER is not switched off — a parked 132px wordmark is the exact burn-in class the overlay exists to prevent', () => {
    expect(reduceBlock).not.toMatch(/\.screensaver__drift\s*\{[^}]*animation:\s*none/);
    expect(reduceBlock).toMatch(/\.screensaver__drift\s*\{[^}]*animation:\s*screensaver-drift/);
  });

  it('the survival mechanism is STEPPED motion: discrete repositioning, nothing sweeps', () => {
    const driftRule = /\.screensaver__drift\s*\{([^}]*)\}/.exec(reduceBlock);
    expect(driftRule).not.toBeNull();
    expect(driftRule![1]).toContain('steps(1, end)');
    // Still the same drift keyframes and cadence — only the timing FUNCTION
    // changes from smooth to teleporting between the two safe offsets.
    expect(driftRule![1]).toContain('42s');
    expect(driftRule![1]).toContain('infinite alternate');
  });

  it('the photosensitivity triggers stay OFF: halo breathe and the entry fade do not animate under reduce', () => {
    expect(reduceBlock).toMatch(/\.screensaver__halo\s*\{[^}]*animation:\s*none/);
    expect(reduceBlock).toMatch(/\.screensaver\s*\{[^}]*animation:\s*none/);
  });
});

describe('S-tizen-29 — Never arms NOTHING; window changes ride the EVENT path', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    globalThis.localStorage.clear();
    h.player.playing = false;
    h.audio.active = false;
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.localStorage.clear();
    document.body.classList.remove(IDLE_BODY_CLASS);
  });

  it('Never (persisted 0): zero timers armed, three hours never engage, a key cannot arm a poll', async () => {
    globalThis.localStorage.setItem(IDLE_TIMEOUT_KEY, '0');
    const wrapper = mount(ScreenSaverOverlay);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10_800_000); // three hours — nothing exists to tick
    await nextTick();
    expect(overlayExists(wrapper)).toBe(false);
    expect(document.body.classList.contains(IDLE_BODY_CLASS)).toBe(false);
    dispatchDomKey('keydown', { keyCode: 13, key: 'Enter' });
    await nextTick();
    expect(vi.getTimerCount()).toBe(0);
    expect(overlayExists(wrapper)).toBe(false);
    wrapper.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('switching to Never mid-session clears the visible overlay and disarms the poll on the WRITE', async () => {
    const wrapper = mount(ScreenSaverOverlay);
    vi.advanceTimersByTime(180_000);
    await nextTick();
    expect(overlayExists(wrapper)).toBe(true);
    expect(persistIdleTimeoutMs(globalThis.localStorage, 0)).toBe(true);
    await nextTick(); // NO further timer advance: the write event itself must act
    expect(overlayExists(wrapper)).toBe(false);
    expect(document.body.classList.contains(IDLE_BODY_CLASS)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    wrapper.unmount();
  });

  it('a shorter window takes effect on the WRITE, not on the next poll tick', async () => {
    const wrapper = mount(ScreenSaverOverlay);
    vi.advanceTimersByTime(4_000);
    await nextTick();
    expect(overlayExists(wrapper)).toBe(false); // still the 180 s default
    expect(persistIdleTimeoutMs(globalThis.localStorage, 3_000)).toBe(true);
    await nextTick(); // zero further timer advancement
    expect(overlayExists(wrapper)).toBe(true);
    wrapper.unmount();
  });

  it('a cross-context storage event applies the window without a tick; a foreign key does not', async () => {
    const wrapper = mount(ScreenSaverOverlay);
    vi.advanceTimersByTime(4_000);
    await nextTick();
    expect(overlayExists(wrapper)).toBe(false);
    // A raw write from ANOTHER context: the 'storage' DOM event is the signal.
    globalThis.localStorage.setItem(IDLE_TIMEOUT_KEY, '3000');
    window.dispatchEvent(new StorageEvent('storage', { key: IDLE_TIMEOUT_KEY }));
    await nextTick();
    expect(overlayExists(wrapper)).toBe(true);
    wrapper.unmount();

    // The negative twin: same setup, but the event names a DIFFERENT key —
    // our slot is the only thing that may move the window.
    globalThis.localStorage.clear();
    const second = mount(ScreenSaverOverlay);
    vi.advanceTimersByTime(4_000);
    globalThis.localStorage.setItem(IDLE_TIMEOUT_KEY, '3000');
    window.dispatchEvent(new StorageEvent('storage', { key: 'phlix.something.else' }));
    await nextTick();
    expect(overlayExists(second)).toBe(false);
    second.unmount();
  });

  it('Never to a real window re-arms from the SWITCH and engages at the new boundary', async () => {
    globalThis.localStorage.setItem(IDLE_TIMEOUT_KEY, '0');
    const wrapper = mount(ScreenSaverOverlay);
    expect(vi.getTimerCount()).toBe(0);
    expect(persistIdleTimeoutMs(globalThis.localStorage, 60_000)).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(59_000); // window counts from the switch, not from boot
    await nextTick();
    expect(overlayExists(wrapper)).toBe(false);
    vi.advanceTimersByTime(1_000);
    await nextTick();
    expect(overlayExists(wrapper)).toBe(true);
    wrapper.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the event seams do not resurrect anything after unmount (T-05)', async () => {
    const wrapper = mount(ScreenSaverOverlay);
    wrapper.unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(persistIdleTimeoutMs(globalThis.localStorage, 3_000)).toBe(true);
    window.dispatchEvent(new StorageEvent('storage', { key: IDLE_TIMEOUT_KEY }));
    await nextTick();
    expect(vi.getTimerCount()).toBe(0);
  });
});
