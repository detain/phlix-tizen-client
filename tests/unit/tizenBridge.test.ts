import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { usePlayerStore } from '@phlix/ui';
import {
  wireTizenBridge,
  createDomQualityMenu,
  installTizenBridge,
  readPhlixAppContext,
  qualityMenuActive,
  lastYellowWasLive,
  lastGreenWasLive,
  lastTransportWasLive,
  PLAYER_ROUTE_ONLY_ACTIONS,
  defaultExitApplication,
  createFocusTrapLayer,
  FOCUS_TRAP_SELECTOR,
  createQuickConnectLayer,
  QUICK_CONNECT_SELECTOR,
  createRatingModalLayer,
  RATING_MODAL_SELECTOR,
  BRIDGED_ACTION_NAMES,
  NON_BRIDGED_ACTION_NAMES,
  createPlaybackMenuLayer,
  type BridgePlayer,
  type BridgeRouter,
  type BridgeRemote,
  type BridgeRoute,
  type BridgeQualityMenu
} from '@/tizenBridge';
// S-tizen-018 (tizen-054): the singleton is installed explicitly — the same
// idempotent install boot runs. One instance for the whole file.
import { installRemoteManager, type ActionEvent } from '@/remote/RemoteManager';
const remoteManager = installRemoteManager();
import KeyMapping from '@/remote/KeyMapping';
import { createLayerFocusStack, type BackLayer, type RowNode } from '@/remote/backPolicy';
import {
  acceptExitConfirm,
  cancelExitConfirm,
  defaultExitConfirmGate,
  exitConfirmIsOpen,
  exitConfirmPending,
  requestExitConfirm,
  type ExitConfirmGate
} from '@/exitConfirm';
// S-tizen-006: the GREEN playback menu's shared state + its layer factory.
import {
  closePlaybackMenu,
  openPlaybackMenu,
  playbackMenuIsOpen,
  playbackMenuPending
} from '@/playbackMenu';
import { REMOTE_KEYS } from '@/remote/registerKeys';
import { createFocusCandidateWatcher, spatialLayer } from '@/spatial/focusCandidates';
import type { App as VueApp } from 'vue';

// usePlayerStore is only touched by installTizenBridge, not the pure helper;
// stub it so importing the module is safe under jsdom. M-TIZEN-09: the stub
// carries the FULL BridgePlayer shape now — wired actions (NEXT/VOLUME/MUTE)
// genuinely reach store seams, so a bare `{}` stand-in would TypeError under
// the very bus tests below. All no-ops: these tests assert the ACTION STREAM,
// never store effects (those are the wireTizenBridge pins above).
vi.mock('@phlix/ui', () => ({
  usePlayerStore: vi.fn(() => ({
    playing: false,
    play: () => { /* bus-only stub */ },
    pause: () => { /* bus-only stub */ },
    closePlayer: () => { /* bus-only stub */ },
    seekBy: () => { /* bus-only stub */ },
    volume: 0.5,
    setVolume: () => { /* bus-only stub */ },
    toggleMute: () => { /* bus-only stub */ },
    // S-tizen-006: the GREEN live-gate reads the current item's id.
    current: { id: 'media-1' },
    next: () => null
  }))
}));

// MutationObserver callbacks fire on a microtask; a macrotask tick reliably
// flushes jsdom's delivery so assertions see the observed teardown.
const flushMutations = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

interface FakeRemote extends BridgeRemote {
  fire: (action: ActionEvent) => void;
  unsubscribe: Mock<() => void>;
  off: Mock<() => void>;
}

// S-tizen-016 (tizen-021): the retired names PREVIOUS/RED/MENU (and any future
// unlisted action) are OUTSIDE the closed ActionName union since S-tizen-018 —
// the compiler is exactly what this pin tests against, so the fake crosses the
// boundary with one justified cast: a future KeyMapping, or a hostile caller
// driving the bus directly, CAN still hand the bridge such a name at runtime,
// and the default arm must swallow it. This is the triaged suppression the
// acceptance names — the ONLY place a non-ActionName key is fired.
const fireUnlisted = (remote: FakeRemote, key: string): void => {
  remote.fire({ key: key as unknown as ActionEvent['key'] });
};

function makeRemote(): FakeRemote {
  let handler: ((data: ActionEvent) => void) | null = null;
  const unsubscribe = vi.fn<() => void>(() => {
    handler = null;
  });
  const off = vi.fn<() => void>();
  return {
    // S-tizen-018's on() is generic in the channel (RemoteEventName); the fake
    // types against the seam itself so a wrong-channel handler still reddens.
    // The generic handler is erased to the action channel at the store site —
    // the ONE channel the bridge subscribes — exactly as RemoteManager's own
    // storage erases and re-establishes the pairing (its `as RemoteHandler<E>`
    // at emit); here the direction is inverted: narrowed store, widened read.
    on: vi.fn<BridgeRemote['on']>((_event, cb) => {
      handler = cb as (data: ActionEvent) => void;
      return unsubscribe;
    }),
    off,
    fire: (action: ActionEvent) => {
      if (handler) handler(action);
    },
    unsubscribe
  };
}

function makePlayer(playing = false): BridgePlayer & {
  play: Mock<() => void>;
  pause: Mock<() => void>;
  closePlayer: Mock<() => void>;
  seekBy: Mock<(delta: number) => void>;
  setVolume: Mock<(v: number) => void>;
  toggleMute: Mock<() => void>;
  next: Mock<BridgePlayer['next']>;
} {
  return {
    playing,
    play: vi.fn<() => void>(),
    pause: vi.fn<() => void>(),
    closePlayer: vi.fn<() => void>(),
    seekBy: vi.fn<(delta: number) => void>(),
    // M-TIZEN-09 seams — the real @phlix/ui store carries all four (volume is
    // the Pinia-UNWRAPPED number at store level). 0.5 is a mid-scale fake so
    // both ±0.05 steps are observable; clamping is the store's own law.
    volume: 0.5,
    setVolume: vi.fn<(v: number) => void>(),
    toggleMute: vi.fn<() => void>(),
    next: vi.fn<BridgePlayer['next']>(),
    // S-tizen-006: the GREEN live-gate seam. A media item is current by
    // default (the player route always has one); the no-id arm overrides it.
    current: { id: 'media-1' } as BridgePlayer['current'],
  };
}

function makeRouter(): BridgeRouter & {
  push: Mock<(_to: string) => unknown>;
  back: Mock<() => void>;
} {
  return { push: vi.fn<(_to: string) => unknown>(), back: vi.fn<() => void>() };
}

function makeQuality(
  opts: { available?: boolean; active?: boolean } = {}
): BridgeQualityMenu & {
  activate: ReturnType<typeof vi.fn>;
  deactivate: ReturnType<typeof vi.fn>;
} {
  let active = opts.active ?? false;
  return {
    isAvailable: vi.fn(() => opts.available ?? true),
    isActive: vi.fn(() => active),
    activate: vi.fn(() => {
      active = true;
    }),
    deactivate: vi.fn(() => {
      active = false;
    })
  };
}

const browseRoute = (): BridgeRoute => ({ name: 'home' });
const playerRoute = (): BridgeRoute => ({ name: 'player' });

describe('wireTizenBridge', () => {
  let remote: FakeRemote;

  beforeEach(() => {
    remote = makeRemote();
    qualityMenuActive.value = false;
    lastTransportWasLive.value = false;
    // S-tizen-006: the GREEN gate + the menu ref are module state like the
    // others — every test starts with the card down and no verdict published.
    playbackMenuPending.value = false;
    lastGreenWasLive.value = false;
  });

  it('returns a no-op when the remote is missing', () => {
    const player = makePlayer();
    const router = makeRouter();
    const cleanup = wireTizenBridge(null, player, router, browseRoute);
    expect(typeof cleanup).toBe('function');
    cleanup();
  });

  it('PLAY toggles play when paused', () => {
    const player = makePlayer(false);
    wireTizenBridge(remote, player, makeRouter(), playerRoute);
    remote.fire({ key: 'PLAY' });
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(player.pause).not.toHaveBeenCalled();
  });

  it('PLAY toggles pause when playing', () => {
    const player = makePlayer(true);
    wireTizenBridge(remote, player, makeRouter(), playerRoute);
    remote.fire({ key: 'PLAY' });
    expect(player.pause).toHaveBeenCalledTimes(1);
    expect(player.play).not.toHaveBeenCalled();
  });

  it('PLAY_PAUSE toggles like PLAY', () => {
    const player = makePlayer(false);
    wireTizenBridge(remote, player, makeRouter(), playerRoute);
    remote.fire({ key: 'PLAY_PAUSE' });
    expect(player.play).toHaveBeenCalledTimes(1);
  });

  it('PAUSE pauses the player', () => {
    const player = makePlayer(true);
    wireTizenBridge(remote, player, makeRouter(), playerRoute);
    remote.fire({ key: 'PAUSE' });
    expect(player.pause).toHaveBeenCalledTimes(1);
  });

  it('STOP off the player route is inert — no invisible teardown, no navigation (S-tizen-023)', () => {
    const player = makePlayer(true);
    const router = makeRouter();
    wireTizenBridge(remote, player, router, browseRoute);
    remote.fire({ key: 'STOP' });
    // S-tizen-023 (finding tizen-031): the old off-route arm stayed a "pure
    // player teardown" — but tearing down a store the viewer cannot see IS the
    // invisible state mutation the finding named. The gate drops the whole
    // press, so neither closePlayer nor back fires.
    expect(player.closePlayer).not.toHaveBeenCalled();
    expect(router.back).not.toHaveBeenCalled();
    expect(lastTransportWasLive.value).toBe(false);
  });

  it('STOP on the player route closes the player AND backs out of it (M-TIZEN-02/33)', () => {
    // Mutation tooth: reverting to the bare `player.closePlayer()` leaves the
    // viewer parked on the blanked player route — this pin goes red exactly
    // when the navigation half disappears. Since S-tizen-023 the sibling above
    // is the route-gate pin: the unconditional back is lawful only because the
    // gate makes this case reachable from the player route alone.
    const player = makePlayer(true);
    const router = makeRouter();
    wireTizenBridge(remote, player, router, playerRoute);
    remote.fire({ key: 'STOP' });
    expect(player.closePlayer).toHaveBeenCalledTimes(1);
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('FAST_FORWARD seeks +10 on tap and +30 when held', () => {
    const player = makePlayer(true);
    wireTizenBridge(remote, player, makeRouter(), playerRoute);
    remote.fire({ key: 'FAST_FORWARD' });
    expect(player.seekBy).toHaveBeenNthCalledWith(1, 10);
    remote.fire({ key: 'FAST_FORWARD', repeat: true });
    expect(player.seekBy).toHaveBeenNthCalledWith(2, 30);
  });

  it('REWIND seeks -10 on tap and -30 when held', () => {
    const player = makePlayer(true);
    wireTizenBridge(remote, player, makeRouter(), playerRoute);
    remote.fire({ key: 'REWIND' });
    expect(player.seekBy).toHaveBeenNthCalledWith(1, -10);
    remote.fire({ key: 'REWIND', repeat: true });
    expect(player.seekBy).toHaveBeenNthCalledWith(2, -30);
  });

  // M-TIZEN-09 (review tizen__gameux M1) — the dead half of the transport
  // vocabulary gets live store seams (or honest removal). These arms are
  // pure-bridge pins; the KEY-side reachability is pinned in
  // RemoteManager.test.ts / KeyMapping.test.ts.
  it('NEXT advances the queue through the store seam, resolver reading stream_url', () => {
    const player = makePlayer(true);
    wireTizenBridge(remote, player, makeRouter(), playerRoute);
    remote.fire({ key: 'NEXT' });
    expect(player.next).toHaveBeenCalledTimes(1);
    // BARE next() would write an EMPTY streamUrl (setCurrent assigns whenever
    // the value !== undefined) — the bridge must pass a resolver that reads
    // the queue item's OWN already-resolved field, and fall back safely.
    const resolver = player.next.mock.calls[0][0] as (i: { stream_url?: string }) => string;
    expect(typeof resolver).toBe('function');
    expect(resolver({ stream_url: 'http://h/s.m3u8' })).toBe('http://h/s.m3u8');
    expect(resolver({})).toBe('');
  });

  it('VOLUME_UP/VOLUME_DOWN step ±0.05 (the vendored ArrowUp/Down idiom) via setVolume', () => {
    const player = makePlayer(true);
    wireTizenBridge(remote, player, makeRouter(), playerRoute);
    remote.fire({ key: 'VOLUME_UP' });
    expect(player.setVolume).toHaveBeenNthCalledWith(1, 0.55);
    remote.fire({ key: 'VOLUME_DOWN' });
    expect(player.setVolume).toHaveBeenNthCalledWith(2, 0.45);
    // Store clamps 0..1 itself; the bridge forwards raw steps, never re-clamps
    // a second way (single source of the bound).
    player.volume = 1;
    remote.fire({ key: 'VOLUME_UP' });
    expect(player.setVolume).toHaveBeenNthCalledWith(3, 1.05);
  });

  it('MUTE toggles through the store seam (parent: swallowed + toast, no effect)', () => {
    const player = makePlayer(true);
    wireTizenBridge(remote, player, makeRouter(), playerRoute);
    remote.fire({ key: 'MUTE' });
    expect(player.toggleMute).toHaveBeenCalledTimes(1);
  });

  // S-tizen-023 (finding tizen-031) — the route gate itself: YELLOW's live-gate
  // model extended to every player-state key. Off the player route a press
  // neither mutates the invisible store nor publishes itself live, so the
  // caption layer stays silent for it.
  it('S-tizen-023: every PLAYER_ROUTE_ONLY action is inert off the player route', () => {
    const player = makePlayer(true);
    const router = makeRouter();
    wireTizenBridge(remote, player, router, browseRoute);
    for (const key of PLAYER_ROUTE_ONLY_ACTIONS) {
      remote.fire({ key });
    }
    expect(player.play).not.toHaveBeenCalled();
    expect(player.pause).not.toHaveBeenCalled();
    expect(player.closePlayer).not.toHaveBeenCalled();
    expect(player.seekBy).not.toHaveBeenCalled();
    expect(player.next).not.toHaveBeenCalled();
    expect(player.setVolume).not.toHaveBeenCalled();
    expect(player.toggleMute).not.toHaveBeenCalled();
    expect(router.back).not.toHaveBeenCalled();
    expect(lastTransportWasLive.value).toBe(false);
  });

  it('S-tizen-023: an on-route press acts AND publishes its verdict live', () => {
    const player = makePlayer(true);
    wireTizenBridge(remote, player, makeRouter(), playerRoute);
    remote.fire({ key: 'MUTE' });
    expect(player.toggleMute).toHaveBeenCalledTimes(1);
    expect(lastTransportWasLive.value).toBe(true);
    remote.fire({ key: 'VOLUME_UP' });
    expect(player.setVolume).toHaveBeenCalledTimes(1);
    expect(lastTransportWasLive.value).toBe(true);
  });

  it('S-tizen-023: MUTE no longer persists invisibly off-route — the stale live verdict is republished down', () => {
    // The persist-invisibly tooth: an on-route MUTE publishes live; the NEXT
    // off-route press must republish false BEFORE the caption layer reads it
    // (boot-order law), or the home screen echoes a mute that never happened.
    let route: BridgeRoute = playerRoute();
    const player = makePlayer(true);
    wireTizenBridge(remote, player, makeRouter(), () => route);
    remote.fire({ key: 'MUTE' });
    expect(lastTransportWasLive.value).toBe(true);
    route = browseRoute();
    remote.fire({ key: 'MUTE' });
    expect(lastTransportWasLive.value).toBe(false);
    // Only the on-route press reached the store seam — the off-route one did
    // not flip a mute the viewer cannot see or undo.
    expect(player.toggleMute).toHaveBeenCalledTimes(1);
  });

  it('S-tizen-023: the navigator keys stay ungated — BACK/HOME answer off-route', () => {
    const player = makePlayer(false);
    const router = makeRouter();
    wireTizenBridge(remote, player, router, browseRoute);
    remote.fire({ key: 'HOME' });
    expect(router.push).toHaveBeenCalledWith('/app');
    remote.fire({ key: 'BACK' });
    expect(router.back).toHaveBeenCalledTimes(1);
    // Navigation is not a player-state act: the transport verdict stays down.
    expect(lastTransportWasLive.value).toBe(false);
  });

  it('S-tizen-023: PLAYER_ROUTE_ONLY_ACTIONS is exactly the state-mutating half of the bridged set', () => {
    // Census the other way: every gated name is a bridged member, and the ONLY
    // bridged names outside the gate are the two navigators plus YELLOW (whose
    // route+menu gate is its own). Grow the switch with a new store-mutating
    // case and forget this set, and the ungated-list pin below goes red.
    expect([...PLAYER_ROUTE_ONLY_ACTIONS].sort()).toEqual(
      [
        'FAST_FORWARD',
        'MUTE',
        'NEXT',
        'PAUSE',
        'PLAY',
        'PLAY_PAUSE',
        'REWIND',
        'STOP',
        'VOLUME_DOWN',
        'VOLUME_UP'
      ].sort()
    );
    for (const name of PLAYER_ROUTE_ONLY_ACTIONS) {
      expect(BRIDGED_ACTION_NAMES as readonly string[]).toContain(name);
    }
    const ungated = BRIDGED_ACTION_NAMES.filter((name) => !PLAYER_ROUTE_ONLY_ACTIONS.has(name));
    // S-tizen-006: GREEN joins the two navigators + YELLOW as a name the
    // transport gate does NOT swallow — it owns its own route+media live-gate
    // (player route AND a current id), exactly YELLOW's per-key model.
    expect([...ungated].sort()).toEqual(['BACK', 'GREEN', 'HOME', 'YELLOW']);
  });

  it('RETIRED actions stay inert on the bridge (no half-wired ghosts)', () => {
    const player = makePlayer(true);
    const router = makeRouter();
    wireTizenBridge(remote, player, router, browseRoute);
    // PREVIOUS has no seam both-sides → the mapping is gone AND the bridge
    // must not grow a half-invented arm: the key path never emits it, and if
    // anything ever did, it lands in the honest default arm.
    fireUnlisted(remote, 'PREVIOUS');
    fireUnlisted(remote, 'RED');
    fireUnlisted(remote, 'MENU');
    expect(player.seekBy).not.toHaveBeenCalled();
    expect(player.setVolume).not.toHaveBeenCalled();
    expect(player.toggleMute).not.toHaveBeenCalled();
    expect(player.next).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    expect(router.back).not.toHaveBeenCalled();
  });

  it('BACK on the player route closes the player and goes back', () => {
    const player = makePlayer(true);
    const router = makeRouter();
    wireTizenBridge(remote, player, router, playerRoute);
    remote.fire({ key: 'BACK' });
    expect(player.closePlayer).toHaveBeenCalledTimes(1);
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('BACK off the player route only goes back', () => {
    const player = makePlayer(false);
    const router = makeRouter();
    wireTizenBridge(remote, player, router, browseRoute);
    remote.fire({ key: 'BACK' });
    expect(player.closePlayer).not.toHaveBeenCalled();
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('HOME pushes the /app route', () => {
    const router = makeRouter();
    wireTizenBridge(remote, makePlayer(), router, browseRoute);
    remote.fire({ key: 'HOME' });
    expect(router.push).toHaveBeenCalledWith('/app');
  });

  it('ignores arrow keys and ENTER (spatial-nav / native focus own them)', () => {
    const player = makePlayer();
    const router = makeRouter();
    wireTizenBridge(remote, player, router, browseRoute);
    for (const key of ['LEFT', 'UP', 'RIGHT', 'DOWN', 'ENTER'] as const) {
      remote.fire({ key });
    }
    expect(player.play).not.toHaveBeenCalled();
    expect(player.pause).not.toHaveBeenCalled();
    expect(player.seekBy).not.toHaveBeenCalled();
    expect(player.closePlayer).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    expect(router.back).not.toHaveBeenCalled();
  });

  it('YELLOW opens the QualityMenu on the player route when available', () => {
    const quality = makeQuality({ available: true });
    wireTizenBridge(remote, makePlayer(), makeRouter(), playerRoute, quality);
    remote.fire({ key: 'YELLOW' });
    expect(quality.activate).toHaveBeenCalledTimes(1);
    // M5: a functional press publishes itself live for the caption layer.
    expect(lastYellowWasLive.value).toBe(true);
    lastYellowWasLive.value = false;
  });

  it('YELLOW is a no-op off the player route', () => {
    const quality = makeQuality({ available: true });
    wireTizenBridge(remote, makePlayer(), makeRouter(), browseRoute, quality);
    remote.fire({ key: 'YELLOW' });
    expect(quality.activate).not.toHaveBeenCalled();
    // M5: dead press → NOT live → the overlay stays silent.
    expect(lastYellowWasLive.value).toBe(false);
  });

  it('YELLOW is a no-op when the QualityMenu is not on screen', () => {
    const quality = makeQuality({ available: false });
    wireTizenBridge(remote, makePlayer(), makeRouter(), playerRoute, quality);
    remote.fire({ key: 'YELLOW' });
    expect(quality.activate).not.toHaveBeenCalled();
    expect(lastYellowWasLive.value).toBe(false); // M5
  });

  it('YELLOW toggles the QualityMenu closed when it is already active', () => {
    const quality = makeQuality({ available: true, active: true });
    wireTizenBridge(remote, makePlayer(), makeRouter(), playerRoute, quality);
    remote.fire({ key: 'YELLOW' });
    expect(quality.deactivate).toHaveBeenCalledTimes(1);
    expect(quality.activate).not.toHaveBeenCalled();
    expect(lastYellowWasLive.value).toBe(true); // M5 — closing IS functional
    lastYellowWasLive.value = false;
  });

  // S-tizen-006 (finding tizen-006, owner ruling "wire tizen6") — the GREEN
  // playback menu, the entry point for the orphaned picker routes. YELLOW's
  // live-gate model, with the menu-open state standing in for menu-available.
  it('GREEN opens the playback menu on the player route with a current item', () => {
    wireTizenBridge(remote, makePlayer(), makeRouter(), playerRoute);
    remote.fire({ key: 'GREEN' });
    expect(playbackMenuIsOpen()).toBe(true);
    expect(lastGreenWasLive.value).toBe(true);
  });

  it('GREEN toggles the menu closed when it is already up (second press)', () => {
    wireTizenBridge(remote, makePlayer(), makeRouter(), playerRoute);
    remote.fire({ key: 'GREEN' });
    remote.fire({ key: 'GREEN' });
    expect(playbackMenuIsOpen()).toBe(false);
    // Closing IS functional — the caption rides the same verdict (M5 law).
    expect(lastGreenWasLive.value).toBe(true);
  });

  it('GREEN is a no-op off the player route — no act, no echo', () => {
    wireTizenBridge(remote, makePlayer(), makeRouter(), browseRoute);
    remote.fire({ key: 'GREEN' });
    expect(playbackMenuIsOpen()).toBe(false);
    expect(lastGreenWasLive.value).toBe(false);
  });

  it('GREEN is a no-op with no current media id — a row could not resolve', () => {
    const player = makePlayer();
    player.current = null as unknown as BridgePlayer['current'];
    wireTizenBridge(remote, player, makeRouter(), playerRoute);
    remote.fire({ key: 'GREEN' });
    expect(playbackMenuIsOpen()).toBe(false);
    expect(lastGreenWasLive.value).toBe(false);
  });

  it('BACK dismisses an open playback menu without leaving the player', () => {
    const router = makeRouter();
    wireTizenBridge(remote, makePlayer(), router, playerRoute);
    remote.fire({ key: 'GREEN' });
    remote.fire({ key: 'BACK' });
    // The ladder's modal-close rung runs the layer's close — the card retires
    // and NOTHING navigates (cancel-keeps-the-route law).
    expect(playbackMenuIsOpen()).toBe(false);
    expect(router.back).not.toHaveBeenCalled();
  });

  it('HOME closes an open playback menu before pushing /app (staged close)', () => {
    const router = makeRouter();
    wireTizenBridge(remote, makePlayer(), router, playerRoute);
    remote.fire({ key: 'GREEN' });
    remote.fire({ key: 'HOME' });
    expect(playbackMenuIsOpen()).toBe(false);
    expect(router.push).toHaveBeenCalledWith('/app');
  });

  it('createPlaybackMenuLayer mirrors the ref both ways (ring-the-bell)', () => {
    const layer = createPlaybackMenuLayer();
    expect(layer.isOpen()).toBe(false);
    openPlaybackMenu();
    expect(layer.isOpen()).toBe(true);
    layer.close();
    expect(playbackMenuPending.value).toBe(false);
  });

  it('BACK dismisses an active QualityMenu without leaving the player', () => {
    const quality = makeQuality({ active: true });
    const player = makePlayer(true);
    const router = makeRouter();
    wireTizenBridge(remote, player, router, playerRoute, quality);
    remote.fire({ key: 'BACK' });
    expect(quality.deactivate).toHaveBeenCalledTimes(1);
    expect(player.closePlayer).not.toHaveBeenCalled();
    expect(router.back).not.toHaveBeenCalled();
  });

  it('BACK still closes the player when the QualityMenu is inactive', () => {
    const quality = makeQuality({ active: false });
    const player = makePlayer(true);
    const router = makeRouter();
    wireTizenBridge(remote, player, router, playerRoute, quality);
    remote.fire({ key: 'BACK' });
    expect(quality.deactivate).not.toHaveBeenCalled();
    expect(player.closePlayer).toHaveBeenCalledTimes(1);
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  // S526 / AD-10 — the five-rung ladder routed through the REAL wireTizenBridge
  // seam. backPolicy.test.ts pins the pure decision table; these prove the
  // bridge WIRES each rung to its effect and honours every injectable seam
  // (layers / exit / findRow / snapRow / focusMemory / confirm), so no rung
  // can ship un-routed and the zombie-webview exit is a real call behind
  // `{ exit }`. S-tizen-003: the root/inert arm routes through the CONFIRM
  // gate first — every leg that reaches it injects the fake below so the
  // shared production ref is never touched and the rung is read out loud.
  describe('S526 BACK ladder — per rung (bridge routing)', () => {
    const rootRoute = (): BridgeRoute => ({ name: 'browse', path: '/app' });
    const deepBrowse = (): BridgeRoute => ({ name: 'browse', path: '/app/library/1' });
    function closable(id: string, open: boolean): BackLayer & { close: Mock<() => void> } {
      return { id, isOpen: () => open, close: vi.fn<() => void>() };
    }
    const unscrolled: RowNode = { scrollLeft: 0, scrollWidth: 0, clientWidth: 0, parentElement: null };

    // S-tizen-003: a fake of the card's gate that mirrors the production
    // module's semantics exactly — `request` arms the accept effect, `cancel`
    // drops it WITHOUT running anything, and `accept` retires the card BEFORE
    // running the effect (that ordering is what lets the re-run ladder see
    // the card gone and honestly reach the exit-app rung).
    interface FakeGate extends ExitConfirmGate {
      requests: number;
      cancels: number;
      isOpen(): boolean;
      /** The card's EXIT button: clear the surface, then run the accept voice. */
      accept(): void;
    }
    function makeConfirmGate(): FakeGate {
      let open = false;
      let effect: (() => void) | null = null;
      const gate: FakeGate = {
        requests: 0,
        cancels: 0,
        isOpen: () => open,
        request: (onAccept: () => void): void => {
          gate.requests += 1;
          effect = onAccept;
          open = true;
        },
        cancel: (): void => {
          gate.cancels += 1;
          effect = null;
          open = false;
        },
        accept: (): void => {
          const run = effect;
          effect = null;
          open = false;
          run?.();
        }
      };
      return gate;
    }

    it('row-snap: a panned shelf absorbs the press even with an open layer + a root route', () => {
      const router = makeRouter();
      const exit = vi.fn();
      const snapRow = vi.fn();
      const shelf: RowNode = { scrollLeft: 480, scrollWidth: 3200, clientWidth: 1000, parentElement: unscrolled };
      const layer = closable('host-layer', true);
      wireTizenBridge(remote, makePlayer(), router, rootRoute, makeQuality({ active: false }), {
        exit,
        snapRow,
        findRow: () => shelf,
        layers: [layer]
      });
      remote.fire({ key: 'BACK' });
      expect(snapRow).toHaveBeenCalledTimes(1);
      expect(snapRow).toHaveBeenCalledWith(shelf);
      expect(layer.close).not.toHaveBeenCalled();
      expect(router.back).not.toHaveBeenCalled();
      expect(exit).not.toHaveBeenCalled();
    });

    it('modal-close: with no panned row the TOPMOST open layer closes — no cascade, history untouched', () => {
      const router = makeRouter();
      const top = closable('top', true);
      const bottom = closable('bottom', true);
      wireTizenBridge(remote, makePlayer(), router, rootRoute, makeQuality({ active: false }), {
        exit: vi.fn(),
        findRow: () => null,
        layers: [top, bottom]
      });
      remote.fire({ key: 'BACK' });
      expect(top.close).toHaveBeenCalledTimes(1);
      expect(bottom.close).not.toHaveBeenCalled();
      expect(router.back).not.toHaveBeenCalled();
    });

    // S-tizen-003 (finding tizen-003): the root arm no longer exits on the
    // press — it RAISES THE CARD, and the injected exit runs only on the
    // card's accept voice. This leg is the seat's first acceptance bullet.
    it('confirm-exit: at the app root with nothing above it, BACK raises the card — the press exits NOTHING', () => {
      const router = makeRouter();
      const exit = vi.fn();
      const gate = makeConfirmGate();
      wireTizenBridge(remote, makePlayer(), router, rootRoute, makeQuality({ active: false }), {
        exit,
        findRow: () => null,
        confirm: gate
      });
      remote.fire({ key: 'BACK' });
      expect(gate.requests).toBe(1);
      expect(gate.isOpen()).toBe(true);
      expect(exit).not.toHaveBeenCalled();
      expect(router.back).not.toHaveBeenCalled();
      // The accept voice — the ONLY thing that reaches the platform now.
      gate.accept();
      expect(exit).toHaveBeenCalledTimes(1);
      expect(gate.isOpen()).toBe(false);
      expect(router.back).not.toHaveBeenCalled();
    });

    it('history-back: a browse route that is NOT the floor keeps walking — exit stays armed only at the root', () => {
      const router = makeRouter();
      const exit = vi.fn();
      wireTizenBridge(remote, makePlayer(), router, deepBrowse, makeQuality({ active: false }), {
        exit,
        findRow: () => null
      });
      remote.fire({ key: 'BACK' });
      expect(router.back).toHaveBeenCalledTimes(1);
      expect(exit).not.toHaveBeenCalled();
    });

    // w12: RT-098 — the bridge-side dead-end legs of the escalation. The pure
    // table (backPolicy.test.ts) says inert→confirm; S-tizen-003 gates the
    // escalation through the card too. These pin that the bridge OBSERVES
    // inertness: a walk is paired only with the immediately next press on the
    // same route key, movement (or any other rung) disarms it.
    it('RT-098: a walk that left the route unchanged escalates the NEXT BACK to the card, and accepting it exits', () => {
      const router = makeRouter();
      const exit = vi.fn();
      const gate = makeConfirmGate();
      wireTizenBridge(remote, makePlayer(), router, deepBrowse, makeQuality({ active: false }), {
        exit,
        findRow: () => null,
        confirm: gate
      });
      remote.fire({ key: 'BACK' }); // press 1: history-back (stub router never moves the route)
      expect(router.back).toHaveBeenCalledTimes(1);
      expect(exit).not.toHaveBeenCalled();
      expect(gate.requests).toBe(0);
      remote.fire({ key: 'BACK' }); // press 2: same route key → inert walk → RAISE THE CARD
      expect(exit).not.toHaveBeenCalled();
      expect(gate.requests).toBe(1);
      expect(router.back).toHaveBeenCalledTimes(1); // no further blind pokes
      gate.accept(); // the card's EXIT: exits once, on the acceptance
      expect(exit).toHaveBeenCalledTimes(1);
      expect(router.back).toHaveBeenCalledTimes(1);
    });

    it('RT-098: observed route movement disarms the escalation (walks keep walking)', () => {
      let route: BridgeRoute = { name: 'browse', path: '/app/library/2' };
      const router = makeRouter();
      router.back.mockImplementation(() => {
        route = { name: 'browse', path: '/app/library/1' };
      });
      const exit = vi.fn();
      const gate = makeConfirmGate();
      wireTizenBridge(
        remote,
        makePlayer(),
        router,
        () => route,
        makeQuality({ active: false }),
        { exit, findRow: () => null, confirm: gate }
      );
      remote.fire({ key: 'BACK' }); // press 1: walks; route MOVES
      remote.fire({ key: 'BACK' }); // press 2: different key → walks again, no escalation
      expect(router.back).toHaveBeenCalledTimes(2);
      expect(exit).not.toHaveBeenCalled();
      expect(gate.requests).toBe(0);
      remote.fire({ key: 'BACK' }); // press 3: route stuck → this walk was inert → raise the card
      expect(gate.requests).toBe(1);
      expect(exit).not.toHaveBeenCalled();
      expect(router.back).toHaveBeenCalledTimes(2);
      gate.accept(); // and only the acceptance exits
      expect(exit).toHaveBeenCalledTimes(1);
    });

    it('RT-098: a non-walk rung (modal close) between presses resets the observation', () => {
      let open = true;
      const layer: BackLayer & { close: ReturnType<typeof vi.fn> } = {
        id: 'probe-layer',
        isOpen: () => open,
        close: vi.fn(() => {
          open = false;
        })
      };
      const router = makeRouter();
      const exit = vi.fn();
      const gate = makeConfirmGate();
      wireTizenBridge(remote, makePlayer(), router, deepBrowse, makeQuality({ active: false }), {
        exit,
        findRow: () => null,
        layers: [layer],
        confirm: gate
      });
      remote.fire({ key: 'BACK' }); // press 1: modal-close — arms nothing (not a walk)
      expect(layer.close).toHaveBeenCalledTimes(1);
      remote.fire({ key: 'BACK' }); // press 2: walk on unchanged route → arms the observation
      expect(router.back).toHaveBeenCalledTimes(1);
      remote.fire({ key: 'BACK' }); // press 3: same key → escalate to the CARD (S-tizen-003)
      expect(gate.requests).toBe(1);
      expect(exit).not.toHaveBeenCalled();
      expect(router.back).toHaveBeenCalledTimes(1);
      gate.accept(); // acceptance is what exits
      expect(exit).toHaveBeenCalledTimes(1);
    });

    it('focus memory: YELLOW remembers the opener; the quality layer’s BACK returns focus to it', () => {
      const opener = document.createElement('button');
      document.body.appendChild(opener);
      opener.focus();
      expect(document.activeElement).toBe(opener);
      const quality = makeQuality({ available: true });
      wireTizenBridge(remote, makePlayer(), makeRouter(), playerRoute, quality);
      remote.fire({ key: 'YELLOW' });
      expect(quality.activate).toHaveBeenCalledTimes(1);
      remote.fire({ key: 'BACK' });
      expect(quality.deactivate).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(opener);
      opener.remove();
    });

    // S-tizen-003 (finding tizen-003) — the remaining acceptance bullets,
    // pinned through the REAL bridge seams: cancel keeps the route, the
    // card outranks every other closable layer, an acceptance is one-shot,
    // and a live card never survives the wiring that raised it.
    it('cancel keeps the current route: a BACK while the card is up takes modal-close — no exit, no navigation', () => {
      const router = makeRouter();
      const exit = vi.fn();
      const gate = makeConfirmGate();
      wireTizenBridge(remote, makePlayer(), router, rootRoute, makeQuality({ active: false }), {
        exit,
        findRow: () => null,
        confirm: gate
      });
      remote.fire({ key: 'BACK' }); // raises the card
      expect(gate.isOpen()).toBe(true);
      remote.fire({ key: 'BACK' }); // the card is the topmost layer → modal-close = cancel
      expect(gate.cancels).toBe(1);
      expect(gate.isOpen()).toBe(false);
      expect(exit).not.toHaveBeenCalled();
      expect(router.back).not.toHaveBeenCalled();
    });

    it('the card outranks the quick-connect takeover: while it is up, BACK cancels the exit, never rings the panel bell', () => {
      // Ranking law: the card is FIRST among the bridge-owned layers — it
      // only exists while it is the thing the viewer must answer to. Raised
      // first, THEN a takeover appears under it: the next press must still
      // answer the card, not the panel.
      const router = makeRouter();
      const gate = makeConfirmGate();
      wireTizenBridge(remote, makePlayer(), router, rootRoute, makeQuality({ active: false }), {
        exit: vi.fn(),
        findRow: () => null,
        confirm: gate
      });
      remote.fire({ key: 'BACK' }); // raises the card
      document.body.innerHTML = '<div data-quick-connect-panel></div>';
      const panelKeys: string[] = [];
      document
        .querySelector(QUICK_CONNECT_SELECTOR)!
        .addEventListener('keydown', (event: Event) => panelKeys.push((event as KeyboardEvent).key));
      remote.fire({ key: 'BACK' }); // answers the card, not the panel
      expect(gate.cancels).toBe(1);
      expect(panelKeys).toEqual([]);
      document.body.innerHTML = '';
    });

    it('an acceptance is one-shot: it exits exactly once, and the NEXT root press raises a fresh card', () => {
      const router = makeRouter();
      const exit = vi.fn();
      const gate = makeConfirmGate();
      wireTizenBridge(remote, makePlayer(), router, rootRoute, makeQuality({ active: false }), {
        exit,
        findRow: () => null,
        confirm: gate
      });
      remote.fire({ key: 'BACK' });
      gate.accept();
      expect(exit).toHaveBeenCalledTimes(1);
      remote.fire({ key: 'BACK' }); // a later press is a NEW question, not a ride
      expect(gate.requests).toBe(2);
      expect(exit).toHaveBeenCalledTimes(1);
    });

    it('a layer that rose under the card re-decides the ladder: acceptance closes the layer, still exits nothing', () => {
      // The accept re-run RE-PROBES live state — if the situation changed
      // (a host layer opened while the card sat there), the nearest
      // absorbable thing answers and the exit stays un-fired.
      const router = makeRouter();
      const exit = vi.fn();
      const gate = makeConfirmGate();
      let hostOpen = false;
      const hostLayer = closable('host-layer', false);
      hostLayer.isOpen = () => hostOpen;
      wireTizenBridge(remote, makePlayer(), router, rootRoute, makeQuality({ active: false }), {
        exit,
        findRow: () => null,
        layers: [hostLayer],
        confirm: gate
      });
      remote.fire({ key: 'BACK' }); // raises the card
      hostOpen = true; // a layer rises UNDER the card
      gate.accept();
      expect(hostLayer.close).toHaveBeenCalledTimes(1);
      expect(exit).not.toHaveBeenCalled();
    });

    it('teardown retires a live card: an unwired bridge cannot leave its exit closure armed', () => {
      const router = makeRouter();
      const gate = makeConfirmGate();
      const unwire = wireTizenBridge(
        remote,
        makePlayer(),
        router,
        rootRoute,
        makeQuality({ active: false }),
        { exit: vi.fn(), findRow: () => null, confirm: gate }
      );
      remote.fire({ key: 'BACK' }); // card up
      expect(gate.isOpen()).toBe(true);
      unwire();
      expect(gate.cancels).toBe(1);
      expect(gate.isOpen()).toBe(false);
    });

    // S-tizen-041 (finding tizen-063) — HOME used to be the one navigation that
    // pushed straight over an open dialog, so that dialog's teardown never
    // fired. It now runs the SAME staged close the `modal-close` rung runs,
    // unwinding the whole stack BEFORE the route changes. These legs pin the
    // ladder invocation through the real bridge seams.
    it('HOME runs the staged close BEFORE navigating: the open layer tears down, then the route moves', () => {
      const order: string[] = [];
      const router = makeRouter();
      router.push.mockImplementation(() => {
        order.push('push');
      });
      const layer: BackLayer & { close: ReturnType<typeof vi.fn> } = {
        id: 'open-dialog',
        isOpen: () => true,
        close: vi.fn(() => {
          order.push('close');
        })
      };
      wireTizenBridge(remote, makePlayer(), router, deepBrowse, makeQuality({ active: false }), {
        exit: vi.fn(),
        findRow: () => null,
        layers: [layer]
      });
      remote.fire({ key: 'HOME' });
      expect(order).toEqual(['close', 'push']);
      expect(layer.close).toHaveBeenCalledTimes(1);
    });

    it('HOME unwinds the WHOLE open stack topmost-first — one press, every dialog gone', () => {
      const order: string[] = [];
      const mk = (id: string): BackLayer => ({
        id,
        isOpen: () => true,
        close: () => {
          order.push(id);
        }
      });
      const router = makeRouter();
      router.push.mockImplementation(() => {
        order.push('push');
      });
      wireTizenBridge(remote, makePlayer(), router, deepBrowse, makeQuality({ active: false }), {
        exit: vi.fn(),
        findRow: () => null,
        layers: [mk('host-top'), mk('host-bottom')]
      });
      remote.fire({ key: 'HOME' });
      // Host layers first (they outrank the bridge-owned probes), then the
      // route change. BACK would have stopped after `host-top`.
      expect(order).toEqual(['host-top', 'host-bottom', 'push']);
    });

    it('BACK still consumes ONE rung while HOME consumes the stack (the depth law, both keys)', () => {
      let aOpen = true;
      let bOpen = true;
      const a: BackLayer = { id: 'a', isOpen: () => aOpen, close: () => { aOpen = false; } };
      const b: BackLayer = { id: 'b', isOpen: () => bOpen, close: () => { bOpen = false; } };
      const router = makeRouter();
      wireTizenBridge(remote, makePlayer(), router, deepBrowse, makeQuality({ active: false }), {
        exit: vi.fn(),
        findRow: () => null,
        layers: [a, b]
      });
      remote.fire({ key: 'BACK' }); // one press, one layer — the no-cascade law
      expect(aOpen).toBe(false);
      expect(bOpen).toBe(true);
      remote.fire({ key: 'HOME' }); // and HOME takes the rest in one go
      expect(bOpen).toBe(false);
      expect(router.push).toHaveBeenCalledWith('/app');
    });

    it('HOME with nothing open closes nothing and still goes home', () => {
      const router = makeRouter();
      const quality = makeQuality({ active: false });
      wireTizenBridge(remote, makePlayer(), router, deepBrowse, quality, {
        exit: vi.fn(),
        findRow: () => null
      });
      remote.fire({ key: 'HOME' });
      expect(router.push).toHaveBeenCalledWith('/app');
      expect(quality.deactivate).not.toHaveBeenCalled();
    });

    it('HOME across an open quality flyout runs its real teardown — the focus memory is popped, not stranded', () => {
      // The stranded-opener tooth: the bare `push('/app')` skipped the layer's
      // close(), so the entry YELLOW pushed stayed on the stack for some later
      // layer to focus long after the viewer had gone home.
      const opener = document.createElement('button');
      document.body.appendChild(opener);
      opener.focus();
      const focusMemory = createLayerFocusStack<Element>();
      const quality = makeQuality({ available: true });
      const router = makeRouter();
      wireTizenBridge(remote, makePlayer(), router, playerRoute, quality, {
        exit: vi.fn(),
        findRow: () => null,
        focusMemory
      });
      remote.fire({ key: 'YELLOW' });
      expect(focusMemory.depth()).toBe(1);
      remote.fire({ key: 'HOME' });
      expect(focusMemory.depth()).toBe(0);
      expect(quality.deactivate).toHaveBeenCalledTimes(1);
      expect(router.push).toHaveBeenCalledWith('/app');
      opener.remove();
    });

    it('HOME runs the shared primitive, not a second close path (source pin)', () => {
      const bridge = readFileSync(resolve(__dirname, '../../src/tizenBridge.ts'), 'utf8');
      // One primitive for both close paths, and HOME's arm reaches it BEFORE
      // the navigation — an inline `open[0]?.close()` twin would defeat it.
      expect(bridge).toMatch(
        /case 'HOME':[\s\S]*?closeStagedBackLayers\(backLayers\);\s*\n\s*router\.push\('\/app'\);/
      );
      expect(bridge).toMatch(/closeStagedBackLayers\(backLayers, 1\);/);
      expect(bridge).not.toMatch(/open\[0\]\?\.close\(\);/);
    });
  });

  it('cleanup unsubscribes from the remote', () => {
    const cleanup = wireTizenBridge(remote, makePlayer(), makeRouter(), browseRoute);
    cleanup();
    expect(remote.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('falls back to remote.off when on() returns no unsubscribe', () => {
    const off = vi.fn();
    let handler: ((data: ActionEvent) => void) | null = null;
    const remoteNoUnsub: BridgeRemote = {
      on: vi.fn<BridgeRemote['on']>((_e, cb) => {
        // Action-channel erase, same doctrine as makeRemote's on() above.
        handler = cb as (data: ActionEvent) => void;
        // Deliberately hands back nothing: this fake exists to pin the
        // bridge's off() fallback when a legacy remote's on() returns no
        // unsubscribe — the declared return is the unsubscribe fn.
        return undefined as unknown as () => void;
      }),
      off
    };
    const cleanup = wireTizenBridge(remoteNoUnsub, makePlayer(), makeRouter(), browseRoute);
    expect(typeof handler).toBe('function');
    cleanup();
    expect(off).toHaveBeenCalledTimes(1);
  });
});

describe('createDomQualityMenu (DOM-backed QualityMenu controller)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    qualityMenuActive.value = false;
  });

  function addTrigger(expanded = false): HTMLButtonElement {
    document.body.innerHTML =
      `<div class="quality-menu phlix-select">` +
      `<button class="phlix-select__trigger" aria-expanded="${expanded}"></button></div>`;
    return document.querySelector<HTMLButtonElement>('.quality-menu .phlix-select__trigger')!;
  }

  it('isAvailable reflects whether the QualityMenu trigger is on screen', () => {
    const q = createDomQualityMenu();
    expect(q.isAvailable()).toBe(false);
    addTrigger();
    expect(q.isAvailable()).toBe(true);
  });

  it('activate focuses + opens a collapsed menu and flips the shared flag', () => {
    const trigger = addTrigger(false);
    const focus = vi.spyOn(trigger, 'focus');
    const click = vi.spyOn(trigger, 'click');
    const q = createDomQualityMenu();
    q.activate();
    expect(focus).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1); // opened (was collapsed)
    expect(q.isActive()).toBe(true);
    expect(qualityMenuActive.value).toBe(true);
  });

  it('activate does not re-open an already-open menu', () => {
    const trigger = addTrigger(true);
    const click = vi.spyOn(trigger, 'click');
    createDomQualityMenu().activate();
    expect(click).not.toHaveBeenCalled();
  });

  it('activate is a no-op (stays inactive) when no menu is present', () => {
    const q = createDomQualityMenu();
    q.activate();
    expect(q.isActive()).toBe(false);
    expect(qualityMenuActive.value).toBe(false);
  });

  it('deactivate closes an open menu, blurs the trigger, and clears the flag', () => {
    const trigger = addTrigger(true);
    const click = vi.spyOn(trigger, 'click');
    const blur = vi.spyOn(trigger, 'blur');
    const q = createDomQualityMenu();
    q.activate(); // menu already open → no click here
    q.deactivate();
    expect(click).toHaveBeenCalledTimes(1); // toggled closed
    expect(blur).toHaveBeenCalledTimes(1);
    expect(q.isActive()).toBe(false);
    expect(qualityMenuActive.value).toBe(false);
  });

  it('uses an injectable state ref so callers can observe activity', () => {
    const trigger = addTrigger(false);
    vi.spyOn(trigger, 'focus');
    vi.spyOn(trigger, 'click');
    const q = createDomQualityMenu(qualityMenuActive);
    q.activate();
    expect(qualityMenuActive.value).toBe(true);
  });

  it('clears the shared flag when the Select closes ITSELF (ENTER selects a rung)', async () => {
    // Open menu (aria-expanded already true → activate attaches the observer
    // without re-clicking). Selecting a rung makes @phlix/ui's Select collapse
    // its own listbox (aria-expanded → false) — no BACK/YELLOW involved.
    const trigger = addTrigger(true);
    const q = createDomQualityMenu();
    q.activate();
    expect(qualityMenuActive.value).toBe(true);

    trigger.setAttribute('aria-expanded', 'false'); // Select closed on rung-select
    await flushMutations();

    expect(qualityMenuActive.value).toBe(false);
    expect(q.isActive()).toBe(false);
  });

  it('also clears the flag when the Select closes via Escape / outside click', async () => {
    const trigger = addTrigger(true);
    const q = createDomQualityMenu();
    q.activate();
    expect(qualityMenuActive.value).toBe(true);

    // Any non-'true' aria-expanded value counts as closed.
    trigger.removeAttribute('aria-expanded');
    await flushMutations();

    expect(qualityMenuActive.value).toBe(false);
  });

  it('a stale observer does not clear a freshly re-activated menu', async () => {
    addTrigger(true);
    const q = createDomQualityMenu();
    q.activate();
    q.deactivate(); // disconnects the observer + clears the flag
    q.activate(); // fresh observer for the new session
    expect(qualityMenuActive.value).toBe(true);
    await flushMutations();
    // The re-activation left the menu open; no spurious teardown fired.
    expect(qualityMenuActive.value).toBe(true);
  });
});

describe('installTizenBridge (composed lifecycle teardown)', () => {
  interface RouteGuardSink {
    guard?: (to: BridgeRoute) => void; // the FIRST (quality) afterEach guard these tests drive
    removes: ReturnType<typeof vi.fn>[]; // one remove fn per afterEach registration (S531 added a 2nd)
    seen: boolean; // internal: first guard captured?
  }

  function makeApp(routeName: string, sink: RouteGuardSink): VueApp {
    return {
      config: {
        globalProperties: {
          $pinia: {},
          $router: {
            push: vi.fn(),
            back: vi.fn(),
            currentRoute: { value: { name: routeName } as BridgeRoute },
            afterEach: (guard: (to: BridgeRoute) => void) => {
              // A real router supports N afterEach guards; the bridge now registers
              // two (S526 quality + S531 voice). Record every remove and keep the
              // FIRST guard in `sink.guard` so the quality-teardown tests drive it.
              const remove = vi.fn();
              sink.removes.push(remove);
              if (!sink.seen) {
                sink.seen = true;
                sink.guard = guard;
              }
              return remove;
            }
          }
        }
      }
    } as unknown as VueApp;
  }

  let cleanup: (() => void) | null = null;

  beforeEach(() => {
    document.body.innerHTML = '';
    qualityMenuActive.value = false;
    // S-tizen-006: the menu ref is module state; every install test starts
    // with it down so the route-leave guard's close is observable per-test.
    playbackMenuPending.value = false;
    lastGreenWasLive.value = false;
  });

  afterEach(() => {
    cleanup?.();
    cleanup = null;
    remoteManager.suppressPropagation = null;
  });

  it('tears down quality mode when navigation LEAVES the player route (HOME/STOP)', () => {
    const sink: RouteGuardSink = { removes: [], seen: false };
    cleanup = installTizenBridge(makeApp('player', sink));
    qualityMenuActive.value = true; // menu open on the player

    expect(sink.guard).toBeTypeOf('function');
    sink.guard!({ name: 'home' }); // e.g. HOME pushed '/app'

    expect(qualityMenuActive.value).toBe(false);
  });

  it('does NOT tear down quality mode on same-route (player→player) navigation', () => {
    const sink: RouteGuardSink = { removes: [], seen: false };
    cleanup = installTizenBridge(makeApp('player', sink));
    qualityMenuActive.value = true;

    sink.guard!({ name: 'player' });

    expect(qualityMenuActive.value).toBe(true);
  });

  // S-tizen-006 — the route-leave guard retires the playback menu too: the
  // card can only be raised on the player route, so leaving the player must
  // never strand it open. Same guard, second close voice (the overlay's row
  // and the ladder's modal-close rung are the other two).
  it('closes an open playback menu when navigation LEAVES the player route', () => {
    const sink: RouteGuardSink = { removes: [], seen: false };
    cleanup = installTizenBridge(makeApp('player', sink));
    openPlaybackMenu();

    sink.guard!({ name: 'home' });

    expect(playbackMenuIsOpen()).toBe(false);
  });

  it('leaves an open playback menu ALONE on same-route (player→player) navigation', () => {
    // ChaptersPage's push-then-seek re-enters the player route with the menu
    // possibly still up mid-toggle — the guard must not act on a stay.
    const sink: RouteGuardSink = { removes: [], seen: false };
    cleanup = installTizenBridge(makeApp('player', sink));
    openPlaybackMenu();

    sink.guard!({ name: 'player' });

    expect(playbackMenuIsOpen()).toBe(true);
    closePlaybackMenu();
  });

  it('bridge teardown retires an open playback menu (no card outlives its wiring)', () => {
    const sink: RouteGuardSink = { removes: [], seen: false };
    const teardown = installTizenBridge(makeApp('player', sink));
    openPlaybackMenu();

    teardown();
    cleanup = null;

    expect(playbackMenuIsOpen()).toBe(false);
  });

  it('cleanup nulls the suppression guard, removes the route guard, and clears the flag', () => {
    const sink: RouteGuardSink = { removes: [], seen: false };
    const teardown = installTizenBridge(makeApp('player', sink));
    expect(remoteManager.suppressPropagation).toBeTypeOf('function');
    qualityMenuActive.value = true; // menu still open when the bridge is torn down

    teardown();
    cleanup = null; // already torn down

    expect(remoteManager.suppressPropagation).toBeNull();
    // Every afterEach guard the bridge registered (S526 quality + S531 voice) is
    // released EXACTLY once on teardown — no leaked route guard, no double-remove.
    expect(sink.removes.length).toBeGreaterThanOrEqual(1);
    for (const remove of sink.removes) expect(remove).toHaveBeenCalledTimes(1);
    expect(qualityMenuActive.value).toBe(false);
  });

  it('the wired suppressPropagation stops ONLY the D-pad nav keys, and only while quality mode is active', () => {
    const sink: RouteGuardSink = { removes: [], seen: false };
    cleanup = installTizenBridge(makeApp('player', sink));
    const guard = remoteManager.suppressPropagation;
    expect(guard).toBeTypeOf('function');
    const ev = {} as KeyboardEvent; // the real predicate ignores the event arg

    // Inactive: nothing is suppressed — the player keeps its Arrow seek/volume.
    qualityMenuActive.value = false;
    for (const key of ['LEFT', 'RIGHT', 'UP', 'DOWN', 'PLAY', 'YELLOW', 'ENTER', 'BACK'] as const) {
      expect(guard!(key, ev)).toBe(false);
    }

    // Active: the four D-pad nav keys are suppressed so the focused Select owns them.
    qualityMenuActive.value = true;
    for (const key of ['LEFT', 'RIGHT', 'UP', 'DOWN'] as const) {
      expect(guard!(key, ev)).toBe(true);
    }
    // ...but transport / ENTER / BACK / color keys still pass through even when active
    // (ENTER must reach the Select to confirm a rung; BACK/YELLOW dismiss the menu).
    for (const key of [
      'PLAY',
      'PLAY_PAUSE',
      'PAUSE',
      'STOP',
      'FAST_FORWARD',
      'REWIND',
      'YELLOW',
      'ENTER',
      'BACK',
      'HOME'
    ] as const) {
      expect(guard!(key, ev)).toBe(false);
    }
  });

  // S-tizen-006: the playback menu rides the SAME suppression law as quality
  // mode — spatial-nav is off on the player route, so while the card is up
  // its own target-phase keydown is the only legitimate Arrow consumer and
  // the player's seek/volume shortcuts must not contest it.
  it('the wired suppressPropagation also covers the playback menu being open', () => {
    const sink: RouteGuardSink = { removes: [], seen: false };
    cleanup = installTizenBridge(makeApp('player', sink));
    const guard = remoteManager.suppressPropagation;
    expect(guard).toBeTypeOf('function');
    const ev = {} as KeyboardEvent;

    // Quality mode OFF, menu UP: the four D-pad keys are suppressed.
    qualityMenuActive.value = false;
    openPlaybackMenu();
    for (const key of ['LEFT', 'RIGHT', 'UP', 'DOWN'] as const) {
      expect(guard!(key, ev)).toBe(true);
    }
    // ENTER (native activation of the focused row) and BACK/YELLOW/GREEN
    // (ladder + toggles) still pass through.
    for (const key of ['ENTER', 'BACK', 'HOME', 'YELLOW', 'GREEN', 'PLAY'] as const) {
      expect(guard!(key, ev)).toBe(false);
    }

    // Menu down again: nothing is suppressed.
    closePlaybackMenu();
    for (const key of ['LEFT', 'RIGHT', 'UP', 'DOWN'] as const) {
      expect(guard!(key, ev)).toBe(false);
    }
  });

  it('degrades gracefully against a router with no afterEach (no throw; cleanup is a no-op guard-wise)', () => {
    // Older / fake routers may not expose afterEach. installTizenBridge must not
    // throw at install OR teardown, and must still wire suppression + the bridge.
    const app = {
      config: {
        globalProperties: {
          $pinia: {},
          $router: {
            push: vi.fn(),
            back: vi.fn(),
            currentRoute: { value: { name: 'player' } as BridgeRoute }
            // no afterEach
          }
        }
      }
    } as unknown as VueApp;

    let teardown: (() => void) | undefined;
    expect(() => {
      teardown = installTizenBridge(app);
    }).not.toThrow();
    expect(remoteManager.suppressPropagation).toBeTypeOf('function');

    qualityMenuActive.value = true;
    expect(() => teardown!()).not.toThrow();
    // Teardown still clears the shared flag + suppression even with no route guard.
    expect(qualityMenuActive.value).toBe(false);
    expect(remoteManager.suppressPropagation).toBeNull();
  });

  it('S509: registers the platform keys at install and releases them on teardown', () => {
    const registerKey = vi.fn(() => true);
    const unregisterKey = vi.fn(() => true);
    const tizenLike = { tvinputdevice: { registerKey, unregisterKey } };

    const sink: RouteGuardSink = { removes: [], seen: false };
    const teardown = installTizenBridge(makeApp('player', sink), tizenLike);

    // Registered once, at app-ready, at install time.
    expect(registerKey).toHaveBeenCalledTimes(REMOTE_KEYS.length);
    expect(registerKey).toHaveBeenCalledWith('MediaPlayPause');
    expect(unregisterKey).not.toHaveBeenCalled();

    teardown();
    cleanup = null; // already torn down

    // Released exactly once each on teardown — the paired, leak-free lifecycle.
    expect(unregisterKey).toHaveBeenCalledTimes(REMOTE_KEYS.length);
    expect(unregisterKey).toHaveBeenCalledWith('MediaPlayPause');
  });

  it('S509: is inert (no throw) when no `tizen` global is present', () => {
    // jsdom has no ambient tizen → registration is a silent no-op; teardown safe.
    const sink: RouteGuardSink = { removes: [], seen: false };
    let teardown: (() => void) | undefined;
    expect(() => {
      teardown = installTizenBridge(makeApp('player', sink));
    }).not.toThrow();
    expect(() => teardown!()).not.toThrow();
  });
});

// S535 (AD-22 + S531's coordinate-on-arrival discharge) — voice numerics land
// on the SAME digit-commit buffer the physical keys feed. The bridge's voice
// seam branches: DIGIT_* → remoteManager.pressDigit (the one queue), everything
// else keeps the pre-S535 direct emit. Pinned end-to-end on the REAL singleton.
describe('S535 voice digits share the ONE digit buffer (same handler)', () => {
  function fakeVoice() {
    let id = 10;
    let listener: ((command: string) => void) | undefined;
    const svc = {
      setCommandList: vi.fn(() => ++id),
      removeCommandList: vi.fn(),
      addResultListener: vi.fn((l: (command: string) => void) => {
        listener = l;
        return ++id;
      }),
      removeResultListener: vi.fn()
    };
    return { svc, speak: (phrase: string) => listener?.(phrase) };
  }

  function makePlayerApp(): VueApp {
    return {
      config: {
        globalProperties: {
          $pinia: {},
          $router: {
            push: vi.fn(),
            back: vi.fn(),
            currentRoute: { value: { name: 'player' } as BridgeRoute },
            afterEach: (_guard: (to: BridgeRoute) => void) => () => { /* removed below */ }
          }
        }
      }
    } as unknown as VueApp;
  }

  const fakeKeydown = (keyCode: number): KeyboardEvent =>
    ({ keyCode, preventDefault: () => { /* noop */ }, stopImmediatePropagation: () => { /* noop */ } }) as unknown as KeyboardEvent;

  let teardown: (() => void) | null = null;
  let unsubscribe: (() => void) | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
    qualityMenuActive.value = false;
  });

  afterEach(() => {
    teardown?.();
    teardown = null;
    unsubscribe?.();
    unsubscribe = null;
    remoteManager.suppressPropagation = null;
    vi.useRealTimers();
  });

  it('a spoken digit burst drains as ONE DIGIT_COMMIT on the existing action channel', () => {
    const voice = fakeVoice();
    const actions: ActionEvent[] = [];
    unsubscribe = remoteManager.on('action', (data) => actions.push(data as ActionEvent));

    teardown = installTizenBridge(makePlayerApp(), { voicecontrol: voice.svc } as never);
    expect(voice.svc.setCommandList).toHaveBeenCalledTimes(1); // player route → voice mounted

    voice.speak('7');
    voice.speak('2');
    expect(actions).toEqual([]); // buffered exactly like key digits — no early action
    vi.advanceTimersByTime(2000);
    expect(actions).toEqual([{ key: 'DIGIT_COMMIT', value: '72' }]);
  });

  it('voice digits join KEY digits in the same queue — never a forked path', () => {
    const voice = fakeVoice();
    const actions: ActionEvent[] = [];
    unsubscribe = remoteManager.on('action', (data) => actions.push(data as ActionEvent));

    teardown = installTizenBridge(makePlayerApp(), { voicecontrol: voice.svc } as never);

    voice.speak('1'); // spoken '1'
    remoteManager.onKeyDown(fakeKeydown(50)); // pressed '2' — same singleton, same buffer
    vi.advanceTimersByTime(2000);

    expect(actions).toEqual([{ key: 'DIGIT_COMMIT', value: '12' }]); // ONE joined commit
  });

  it('non-digit voice actions keep the pre-S535 immediate emit (one dispatcher)', () => {
    const voice = fakeVoice();
    const actions: ActionEvent[] = [];
    unsubscribe = remoteManager.on('action', (data) => actions.push(data as ActionEvent));

    teardown = installTizenBridge(makePlayerApp(), { voicecontrol: voice.svc } as never);

    voice.speak('Next'); // a DEFAULT transport phrase → immediate action event
    expect(actions).toEqual([{ key: 'NEXT' }]);
  });
});

describe('S526 defaultExitApplication — the zombie-webview exit behind a lazy seam', () => {
  afterEach(() => {
    delete (globalThis as { tizen?: unknown }).tizen;
  });

  it('is a silent no-op when there is no `tizen` global (browser dev / jsdom)', () => {
    expect(() => defaultExitApplication()).not.toThrow();
  });

  it('calls tizen.application.getCurrentApplication().exit() when the platform is present', () => {
    const exit = vi.fn();
    (globalThis as { tizen?: unknown }).tizen = { application: { getCurrentApplication: () => ({ exit }) } };
    defaultExitApplication();
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('tolerates a partially-present tizen shape without throwing (no blind deep access)', () => {
    (globalThis as { tizen?: unknown }).tizen = { application: {} };
    expect(() => defaultExitApplication()).not.toThrow();
  });
});

// S-tizen-003 (finding tizen-003) — the shared card module's own laws, on the
// REAL production state (the bridge legs above use a fake gate; these pin the
// ref/effects the root-mounted overlay and the bridge actually pair on).
describe('exitConfirm — the shared card state: single writer, honest accept, inert cancel', () => {
  afterEach(() => {
    // Never leave the production ref armed between legs.
    cancelExitConfirm();
  });

  it('request arms the card; the gate seam reads the same truth as the ref', () => {
    expect(exitConfirmIsOpen()).toBe(false);
    requestExitConfirm(() => { /* accept voice */ });
    expect(exitConfirmPending.value).toBe(true);
    expect(defaultExitConfirmGate.isOpen()).toBe(true);
  });

  it('accept retires the card and runs the armed effect exactly once', () => {
    const effect = vi.fn();
    requestExitConfirm(effect);
    expect(acceptExitConfirm()).toBe(true);
    expect(effect).toHaveBeenCalledTimes(1);
    expect(exitConfirmPending.value).toBe(false);
  });

  it('cancel drops the armed effect: an answered-after-cancel card is a no-op, never a half-fired exit', () => {
    const effect = vi.fn();
    requestExitConfirm(effect);
    cancelExitConfirm();
    expect(acceptExitConfirm()).toBe(false);
    expect(effect).not.toHaveBeenCalled();
    expect(exitConfirmPending.value).toBe(false);
  });

  it('accept on a never-requested card is the honest no-op', () => {
    expect(acceptExitConfirm()).toBe(false);
  });

  it('a repeated request re-arms: the LAST writer owns the answer (single-writer law)', () => {
    const first = vi.fn();
    const second = vi.fn();
    requestExitConfirm(first);
    requestExitConfirm(second);
    acceptExitConfirm();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('S526 createFocusTrapLayer — the generic [data-focus-trap] modal-close layer', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('isOpen only when a focus-trap surface is actually on screen', () => {
    const layer = createFocusTrapLayer();
    expect(layer.isOpen()).toBe(false);
    document.body.innerHTML = '<div data-focus-trap></div>';
    expect(layer.isOpen()).toBe(true);
  });

  it('close dispatches an Escape keydown ON the trap so its own onEscape runs (bridge only rings the bell)', () => {
    document.body.innerHTML = '<div data-focus-trap></div>';
    const trap = document.querySelector(FOCUS_TRAP_SELECTOR) as HTMLElement;
    const keys: string[] = [];
    trap.addEventListener('keydown', (event: KeyboardEvent) => keys.push(event.key));
    createFocusTrapLayer().close();
    expect(keys).toEqual(['Escape']);
  });
});

// C16 (tizen__casualgamer CRITICAL row 17): the first-run QuickConnect takeover
// must be a closable BACK layer, not the wall whose only "dismiss" is quitting
// the app. These pin the bridge side of the contract: the probe, the bell, the
// rung priority, and the root-BACK behavior change (closes the card — no exit).
describe('C16 createQuickConnectLayer — the pairing takeover as a closable BACK layer', () => {
  let remote: FakeRemote;

  beforeEach(() => {
    remote = makeRemote();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  const rootRoute = (): BridgeRoute => ({ name: 'browse', path: '/app' });

  it('id is quick-connect (diagnostic pin for the ladder)', () => {
    expect(createQuickConnectLayer().id).toBe('quick-connect');
  });

  it('isOpen only while the takeover root is on screen', () => {
    const layer = createQuickConnectLayer();
    expect(layer.isOpen()).toBe(false);
    document.body.innerHTML = '<div data-quick-connect-panel></div>';
    expect(layer.isOpen()).toBe(true);
  });

  it('close dispatches an Escape keydown ON the panel root (bridge only rings the bell)', () => {
    document.body.innerHTML = '<div data-quick-connect-panel></div>';
    const panel = document.querySelector(QUICK_CONNECT_SELECTOR) as HTMLElement;
    const keys: string[] = [];
    panel.addEventListener('keydown', (event: KeyboardEvent) => keys.push(event.key));
    createQuickConnectLayer().close();
    expect(keys).toEqual(['Escape']);
  });

  it('BACK at the app root retires the takeover INSTEAD of quitting the app (TV law: BACK always escapes)', () => {
    document.body.innerHTML = '<div data-quick-connect-panel></div>';
    const panel = document.querySelector(QUICK_CONNECT_SELECTOR) as HTMLElement;
    const keys: string[] = [];
    panel.addEventListener('keydown', (event: KeyboardEvent) => keys.push(event.key));
    const router = makeRouter();
    const exit = vi.fn();
    wireTizenBridge(remote, makePlayer(), router, rootRoute, makeQuality({ active: false }), {
      exit,
      findRow: () => null
    });
    remote.fire({ key: 'BACK' });
    expect(keys).toEqual(['Escape']);
    expect(exit).not.toHaveBeenCalled();
    expect(router.back).not.toHaveBeenCalled();
  });

  it('the takeover outranks a ui focus-trap modal for the press (full-bleed card is topmost)', () => {
    document.body.innerHTML = '<div data-focus-trap></div><div data-quick-connect-panel></div>';
    const trapKeys: string[] = [];
    const panelKeys: string[] = [];
    document
      .querySelector(FOCUS_TRAP_SELECTOR)!
      .addEventListener('keydown', (event: Event) => trapKeys.push((event as KeyboardEvent).key));
    document
      .querySelector(QUICK_CONNECT_SELECTOR)!
      .addEventListener('keydown', (event: Event) => panelKeys.push((event as KeyboardEvent).key));
    const router = makeRouter();
    wireTizenBridge(remote, makePlayer(), router, rootRoute, makeQuality({ active: false }), {
      exit: vi.fn(),
      findRow: () => null
    });
    remote.fire({ key: 'BACK' });
    expect(panelKeys).toEqual(['Escape']);
    expect(trapKeys).toEqual([]);
  });

  it('with NO takeover on screen, a root BACK raises the confirm card — the layer never fabricates itself', () => {
    // S-tizen-003: this leg used to pin "root BACK still EXITS". Exit is no
    // longer a press answer — the honest verdict now is that the takeover
    // layer fabricated nothing and the ladder fell to the CONFIRM arm.
    const router = makeRouter();
    const exit = vi.fn();
    const gate: ExitConfirmGate = {
      isOpen: () => false,
      request: vi.fn(),
      cancel: vi.fn()
    };
    wireTizenBridge(remote, makePlayer(), router, rootRoute, makeQuality({ active: false }), {
      exit,
      findRow: () => null,
      confirm: gate
    });
    remote.fire({ key: 'BACK' });
    expect(exit).not.toHaveBeenCalled();
    expect(gate.request).toHaveBeenCalledTimes(1);
  });
});

// M-TIZEN-18 (tizen__writer MAJOR #6): the rating modal told TV users to
// "Press Esc" (no such key on a Samsung remote) while the BACK ladder never
// offered it a rung — the press fell to history-back and navigated the page
// underneath an open dialog. These pin the bridge side of the cure: the probe,
// the bell, the ladder priority, and the root-BACK behavior (closes the modal
// — no exit, no navigate) that makes the copy's promise true on device.
describe('M-TIZEN-18 createRatingModalLayer — the rating modal as a closable BACK layer', () => {
  let remote: FakeRemote;

  beforeEach(() => {
    remote = makeRemote();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  const rootRoute = (): BridgeRoute => ({ name: 'browse', path: '/app' });

  it('id is rating-modal (diagnostic pin for the ladder)', () => {
    expect(createRatingModalLayer().id).toBe('rating-modal');
  });

  it('isOpen only while the overlay root is on screen', () => {
    const layer = createRatingModalLayer();
    expect(layer.isOpen()).toBe(false);
    document.body.innerHTML = '<div data-rating-modal></div>';
    expect(layer.isOpen()).toBe(true);
  });

  it('close dispatches an Escape keydown ON the overlay (bridge only rings the bell)', () => {
    document.body.innerHTML = '<div data-rating-modal></div>';
    const overlay = document.querySelector(RATING_MODAL_SELECTOR) as HTMLElement;
    const keys: string[] = [];
    overlay.addEventListener('keydown', (event: KeyboardEvent) => keys.push(event.key));
    createRatingModalLayer().close();
    expect(keys).toEqual(['Escape']);
  });

  it('BACK at the app root closes the rating modal INSTEAD of quitting or navigating', () => {
    document.body.innerHTML = '<div data-rating-modal></div>';
    const overlay = document.querySelector(RATING_MODAL_SELECTOR) as HTMLElement;
    const keys: string[] = [];
    overlay.addEventListener('keydown', (event: KeyboardEvent) => keys.push(event.key));
    const router = makeRouter();
    const exit = vi.fn();
    wireTizenBridge(remote, makePlayer(), router, rootRoute, makeQuality({ active: false }), {
      exit,
      findRow: () => null
    });
    remote.fire({ key: 'BACK' });
    expect(keys).toEqual(['Escape']);
    expect(exit).not.toHaveBeenCalled();
    expect(router.back).not.toHaveBeenCalled();
  });

  it('the full-bleed quick-connect takeover outranks the rating modal (z-12000 > z-9999)', () => {
    document.body.innerHTML = '<div data-rating-modal></div><div data-quick-connect-panel></div>';
    const ratingKeys: string[] = [];
    const panelKeys: string[] = [];
    document
      .querySelector(RATING_MODAL_SELECTOR)!
      .addEventListener('keydown', (event: Event) => ratingKeys.push((event as KeyboardEvent).key));
    document
      .querySelector(QUICK_CONNECT_SELECTOR)!
      .addEventListener('keydown', (event: Event) => panelKeys.push((event as KeyboardEvent).key));
    const router = makeRouter();
    wireTizenBridge(remote, makePlayer(), router, rootRoute, makeQuality({ active: false }), {
      exit: vi.fn(),
      findRow: () => null
    });
    remote.fire({ key: 'BACK' });
    expect(panelKeys).toEqual(['Escape']);
    expect(ratingKeys).toEqual([]);
  });

  it('the rating modal outranks a ui focus-trap surface (z-9999 covers trap modals)', () => {
    document.body.innerHTML = '<div data-focus-trap></div><div data-rating-modal></div>';
    const trapKeys: string[] = [];
    const ratingKeys: string[] = [];
    document
      .querySelector(FOCUS_TRAP_SELECTOR)!
      .addEventListener('keydown', (event: Event) => trapKeys.push((event as KeyboardEvent).key));
    document
      .querySelector(RATING_MODAL_SELECTOR)!
      .addEventListener('keydown', (event: Event) => ratingKeys.push((event as KeyboardEvent).key));
    const router = makeRouter();
    wireTizenBridge(remote, makePlayer(), router, rootRoute, makeQuality({ active: false }), {
      exit: vi.fn(),
      findRow: () => null
    });
    remote.fire({ key: 'BACK' });
    expect(ratingKeys).toEqual(['Escape']);
    expect(trapKeys).toEqual([]);
  });

  it('with NO rating modal on screen, a root BACK raises the confirm card — the layer never fabricates itself', () => {
    // S-tizen-003: same rewrite as the C16 twin — no modal means no
    // modal-close, and the root answer is now the card, not the platform.
    const router = makeRouter();
    const exit = vi.fn();
    const gate: ExitConfirmGate = {
      isOpen: () => false,
      request: vi.fn(),
      cancel: vi.fn()
    };
    wireTizenBridge(remote, makePlayer(), router, rootRoute, makeQuality({ active: false }), {
      exit,
      findRow: () => null,
      confirm: gate
    });
    remote.fire({ key: 'BACK' });
    expect(exit).not.toHaveBeenCalled();
    expect(gate.request).toHaveBeenCalledTimes(1);
  });
});

// S-tizen-04 (finding phlix-tizen-004, High) — the head-of-chain pin for the
// tizenBridge lanes that follow (S-46 / S-62): the BACK ladder's closable-layer
// selectors and the spatial candidate pool's confinement selectors are ONE
// vocabulary (single source: spatial/focusCandidates.ts, re-exported through
// tizenBridge). Whichever layer a BACK press is allowed to close is exactly the
// layer the D-pad pool is scoped to while it is up — no second source of truth
// may be derived for the pool side of the same surface.
describe('S-tizen-04 — ladder and pool confine on the same layer vocabulary', () => {
  const attributeOf = (selector: string): string => selector.replace(/^\[|\]$/g, '');

  it('the BACK-ladder selectors carry the documented attribute shape', () => {
    expect(FOCUS_TRAP_SELECTOR).toBe('[data-focus-trap]');
    expect(RATING_MODAL_SELECTOR).toBe('[data-rating-modal]');
  });

  it('a focus-trap layer opens the ladder rung AND narrows the candidate pool', async () => {
    document.body.innerHTML =
      '<button id="out">Background</button>' +
      `<div ${attributeOf(FOCUS_TRAP_SELECTOR)}><button id="in">In-modal</button></div>`;
    const registry = new Set<HTMLElement>();
    const watcher = createFocusCandidateWatcher({ root: document.body, registry, active: true });

    // The ladder sees it as a closable layer…
    expect(createFocusTrapLayer().isOpen()).toBe(true);
    // …and the pool the D-pad walks is scoped to exactly that same subtree.
    expect(registry.has(document.querySelector<HTMLElement>('#in')!)).toBe(true);
    expect(registry.has(document.querySelector<HTMLElement>('#out')!)).toBe(false);
    expect(spatialLayer.value).toBe(document.querySelector(FOCUS_TRAP_SELECTOR));

    watcher.destroy();
    document.body.innerHTML = '';
    expect(spatialLayer.value).toBeNull();
  });
});

describe('S-tizen-46 — quality route guard rides the close() choke; declared action vocabulary', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    qualityMenuActive.value = false;
    lastYellowWasLive.value = false;
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  // Same DOM the createDomQualityMenu describe builds: the trigger is the
  // only node the real menu needs; the bare button's click is inert, and the
  // shared flag stays the single source of truth (see the activate() body —
  // `state.value` is what isActive/close read/write).
  function addQualityTrigger(expanded = false): HTMLButtonElement {
    document.body.innerHTML =
      `<div class="quality-menu phlix-select">` +
      `<button class="phlix-select__trigger" aria-expanded="${expanded}"></button></div>`;
    return document.querySelector<HTMLButtonElement>('.quality-menu .phlix-select__trigger')!;
  }

  // A router carrying the vue-router afterEach seam: captures every guard in
  // REGISTRATION ORDER and hands back one remove fn per registration.
  function makeGuardRouter() {
    const guards: Array<(to: BridgeRoute) => void> = [];
    const removes: Array<ReturnType<typeof vi.fn>> = [];
    const router = {
      push: vi.fn(),
      back: vi.fn(),
      afterEach: vi.fn((guard: (to: BridgeRoute) => void) => {
        guards.push(guard);
        const remove = vi.fn();
        removes.push(remove);
        return remove;
      })
    };
    return { router: router as unknown as BridgeRouter, guards, removes };
  }

  it('phlix-tizen-057: route-leave with the flyout OPEN runs qualityLayer.close() — the flag clears AND focus memory drains', () => {
    const focusMemory = createLayerFocusStack<Element>();
    const trigger = addQualityTrigger(false);
    const remote = makeRemote();
    const { router, guards, removes } = makeGuardRouter();
    const quality = createDomQualityMenu();
    const unwire = wireTizenBridge(remote, makePlayer(), router, playerRoute, quality, { focusMemory });

    // The guard is registered BY THE WIRING (moved out of installTizenBridge):
    // exactly one afterEach here — voice is the install layer's business.
    expect(guards).toHaveLength(1);

    // YELLOW on the player route: opener pushed, menu opened.
    trigger.focus();
    remote.fire({ key: 'YELLOW' });
    expect(lastYellowWasLive.value).toBe(true);
    expect(qualityMenuActive.value).toBe(true);

    // Navigation leaves the player route. The OLD install guard bare-
    // deactivated — the opener stayed orphaned in focus memory (the phantom
    // LIFO entry). The guard now runs the close() choke: flag down AND the
    // stack drained.
    guards[0]({ name: 'home' });
    expect(qualityMenuActive.value).toBe(false);
    expect(focusMemory.pop()).toBeNull();

    // Staying ON the player route answers nothing.
    remote.fire({ key: 'YELLOW' });
    expect(qualityMenuActive.value).toBe(true);
    guards[0]({ name: 'player' });
    expect(qualityMenuActive.value).toBe(true);

    // Teardown removes the guard with the rest of the subscriptions.
    unwire();
    expect(removes[0]).toHaveBeenCalledTimes(1);
    expect(remote.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('phlix-tizen-057: closed-flyout route-leave keeps the bare deactivate (no foreign pop), and an already-closed stack pops null', () => {
    const focusMemory = createLayerFocusStack<Element>();
    // Push an opener that belongs to ANOTHER layer — the guard's inactive arm
    // must not steal it.
    const foreign = document.createElement('button');
    focusMemory.push(foreign);
    const remote = makeRemote();
    const { router, guards } = makeGuardRouter();
    const quality = makeQuality({ available: true, active: false });
    wireTizenBridge(remote, makePlayer(), router, playerRoute, quality, { focusMemory });

    guards[0]({ name: 'home' });
    expect(quality.deactivate).toHaveBeenCalledTimes(1);
    expect(quality.activate).not.toHaveBeenCalled();
    expect(focusMemory.pop()).toBe(foreign);
  });

  it('phlix-tizen-057: a fake router without afterEach still wires (feature-detect)', () => {
    const remote = makeRemote();
    const unwire = wireTizenBridge(remote, makePlayer(), makeRouter(), browseRoute, createDomQualityMenu());
    expect(() => unwire()).not.toThrow();
  });

  it('phlix-tizen-095: BRIDGED ∪ NON_BRIDGED is the exact census of dispatchable KeyMapping actions', () => {
    const reachable = new Set<string>();
    for (const name of Object.values(KeyMapping.KEY_MAP)) {
      if (KeyMapping.isImmediate(name) || KeyMapping.isRepeatable(name)) reachable.add(name);
    }
    // DIGIT_COMMIT is synthesized by the routed-digit drain, never mapped.
    reachable.add(KeyMapping.DIGIT_COMMIT);
    expect([...reachable].sort()).toEqual(
      [...BRIDGED_ACTION_NAMES, ...NON_BRIDGED_ACTION_NAMES].sort()
    );
    // The handled set stays EXACTLY the switch's fourteen cases, no dupes
    // (S-tizen-006 added the GREEN case to the original thirteen).
    expect(BRIDGED_ACTION_NAMES).toHaveLength(14);
    expect(new Set<string>(BRIDGED_ACTION_NAMES).size).toBe(14);
    expect(new Set<string>(NON_BRIDGED_ACTION_NAMES).size).toBe(NON_BRIDGED_ACTION_NAMES.length);
    // Disjoint: no name is both bridged and declared non-bridged.
    const overlap = BRIDGED_ACTION_NAMES.filter((name) =>
      (NON_BRIDGED_ACTION_NAMES as readonly string[]).includes(name)
    );
    expect(overlap).toEqual([]);
  });

  it('phlix-tizen-095: the declared non-bridged actions are observed no-ops at the bridge', () => {
    const remote = makeRemote();
    const player = makePlayer();
    const quality = makeQuality({ available: true });
    const { router } = makeGuardRouter();
    wireTizenBridge(remote, player, router, playerRoute, quality);

    remote.fire({ key: 'CHANNEL_UP' });
    remote.fire({ key: 'CHANNEL_DOWN' });
    remote.fire({ key: 'DIGIT_COMMIT' });

    expect(player.play).not.toHaveBeenCalled();
    expect(player.pause).not.toHaveBeenCalled();
    expect(player.closePlayer).not.toHaveBeenCalled();
    expect(player.seekBy).not.toHaveBeenCalled();
    expect(player.setVolume).not.toHaveBeenCalled();
    expect(player.toggleMute).not.toHaveBeenCalled();
    expect(player.next).not.toHaveBeenCalled();
    expect(quality.activate).not.toHaveBeenCalled();
    expect(quality.deactivate).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    expect(router.back).not.toHaveBeenCalled();
    expect(qualityMenuActive.value).toBe(false);
  });

  it('phlix-tizen-095: a name outside BOTH declared lists drops like the old default:break (runtime behavior unchanged)', () => {
    const remote = makeRemote();
    const player = makePlayer();
    wireTizenBridge(remote, player, makeRouter(), playerRoute, makeQuality());
    fireUnlisted(remote, 'SOME_FUTURE_ACTION');
    expect(player.play).not.toHaveBeenCalled();
    expect(player.pause).not.toHaveBeenCalled();
    // The bridge still answers its declared vocabulary after the drop.
    remote.fire({ key: 'MUTE' });
    expect(player.toggleMute).toHaveBeenCalledTimes(1);
  });
});

describe('readPhlixAppContext (S-tizen-62 / phlix-tizen-093 — the ONE typed choke)', () => {
  // The mounted-app stand-in the four old sites used to reach into with bare
  // `any` reads (main.ts x3 + the inline wish-shape cast here). The choke's
  // whole contract is: hand those two instances back, TYPED, unchanged.
  function makeFakeApp() {
    const pinia = { __pinia: 'choke-identity' };
    const router = {
      push: vi.fn(),
      back: vi.fn(),
      currentRoute: { value: { name: 'home' } },
      afterEach: vi.fn(() => vi.fn())
    };
    const app = {
      config: { globalProperties: { $pinia: pinia, $router: router } }
    } as unknown as VueApp;
    return { app, pinia, router };
  }

  it('hands back the mounted app’s own pinia + router instances — identity, not copies', () => {
    const { app, pinia, router } = makeFakeApp();

    const context = readPhlixAppContext(app);

    expect(context.pinia).toBe(pinia);
    expect(context.router).toBe(router);
  });

  it('installTizenBridge consumes the boundary: the player store resolves against the SAME pinia the app published', () => {
    const { app, pinia } = makeFakeApp();

    const teardown = installTizenBridge(app);
    try {
      expect(vi.mocked(usePlayerStore)).toHaveBeenLastCalledWith(pinia);
    } finally {
      teardown();
    }
  });

  it('the choke stays the ONLY read site of the two global properties in src (census)', () => {
    const readSite = /config\.globalProperties\.\$pinia|config\.globalProperties\.\$router/g;
    const main = readFileSync(resolve(__dirname, '../../src/main.ts'), 'utf8');
    const bridge = readFileSync(resolve(__dirname, '../../src/tizenBridge.ts'), 'utf8');

    // main.ts consumes exclusively through the boundary: zero raw reads.
    expect(main.match(readSite) ?? []).toEqual([]);

    // tizenBridge.ts carries exactly the two sanctioned chains, both inside
    // the choke's body — a re-addition anywhere else reddens here first.
    const bridgeReads = bridge.match(readSite) ?? [];
    expect(bridgeReads).toHaveLength(2);
    const start = bridge.indexOf('export function readPhlixAppContext');
    expect(start).toBeGreaterThan(-1);
    const end = bridge.indexOf('\n}', start);
    expect(end).toBeGreaterThan(start);
    const body = bridge.slice(start, end + 2);
    expect(body.match(readSite) ?? []).toHaveLength(2);
  });
});

// ── S-tizen-017 (findings phlix-tizen-022/051/052) — cast-free bridge seams ──

describe('S-tizen-017 — structural casts removed from the bridge', () => {
  const bridge = readFileSync(resolve(__dirname, '../../src/tizenBridge.ts'), 'utf8');

  it('tizenBridge.ts carries ZERO double-hop casts', () => {
    expect(bridge.match(/ as unknown as /g) ?? []).toEqual([]);
  });

  it('the remote + player seams are Pick<> slices of the REAL types', () => {
    // A Pick<> is re-checked against its source at every `npm run typecheck`,
    // so upstream rename/signature drift reddens the gate instead of failing
    // at runtime — the defect the standalone wish-shapes carried.
    expect(bridge).toMatch(/BridgeRemote extends Pick<RemoteManager, 'on'>/);
    expect(bridge).toMatch(/export type BridgePlayer = Pick<\s*PhlixPlayerStore,/);
    // And the installTizenBridge hand-offs are plain assignments now.
    expect(bridge).toContain('const player = usePlayerStore(pinia);');
    expect(bridge).toMatch(/\n\s*remoteManager,\n/);
  });

  it('the activeElement reads narrow via instanceof, never via a cast', () => {
    expect(bridge).toMatch(/focus instanceof Element \? findScrolledRow\(focus\)/);
    expect(bridge).toMatch(/if \(!\(row instanceof HTMLElement\)\) return;/);
    expect(bridge).toMatch(/opener instanceof HTMLElement && opener\.isConnected/);
  });

  it('the DEFAULT row-snap probe + executor run end-to-end on a real panned shelf', () => {
    // The greps above prove the shape; this proves the BEHAVIOR survived the
    // surgery: with no injected findRow/snapRow, a BACK press on a focused
    // node inside a horizontally-panned shelf still snaps it home and focuses
    // its first item (jsdom never scrolls for real — the geometry is defined).
    const shelf = document.createElement('div');
    Object.defineProperty(shelf, 'scrollWidth', { value: 3200, configurable: true });
    Object.defineProperty(shelf, 'clientWidth', { value: 1000, configurable: true });
    let panned = 480;
    Object.defineProperty(shelf, 'scrollLeft', {
      get: () => panned,
      set: (v: number) => { panned = v; },
      configurable: true,
    });
    const first = document.createElement('button');
    const current = document.createElement('button');
    shelf.append(first, current);
    document.body.append(shelf);
    current.focus();
    expect(document.activeElement).toBe(current);

    const remote = makeRemote();
    const unwire = wireTizenBridge(
      remote,
      makePlayer(),
      makeRouter(),
      () => ({ name: 'browse', path: '/app' }),
      makeQuality({ active: false }),
      {} // NO findRow/snapRow seams — the production defaults must fire.
    );
    try {
      remote.fire({ key: 'BACK' });
      expect(panned).toBe(0);
      expect(document.activeElement).toBe(first);
    } finally {
      unwire();
      shelf.remove();
    }
  });
});
