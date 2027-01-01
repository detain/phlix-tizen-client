import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { setActivePinia, createPinia } from 'pinia';
import { SyncPlayClient } from '@phlix/syncplay';
import {
  useSyncPlayStore,
  buildWsUrl,
  insecureSyncPlayHatchEnabled,
  SyncPlayInsecureTransportError,
  SyncPlayProtocolError,
  SYNCPLAY_INSECURE_DEV_HATCH_ENV,
  SYNC_PLAY_REST_TIMEOUT_MS,
} from '@/stores/useSyncPlayStore';

// Mock fetch globally
const mockFetch = vi.fn();
globalThis.fetch = mockFetch;

// Mock WebSocket globally
class MockWebSocket {
  onopen: ((event: any) => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: ((event: any) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  readyState = 1; // OPEN
  close = vi.fn();
  send = vi.fn();
  /** S418: every socket built so far in the current test — the seam that lets a test FIRE `onmessage`. */
  static instances: MockWebSocket[] = [];
  constructor(
    /** Carrier-flip pin: the socket URL as constructed (must never carry a token). */
    readonly url: string = '',
    /** Carrier-flip pin: the Sec-WebSocket-Protocol offer as constructed (['bearer', <jwt>]). */
    readonly protocols?: string | string[],
  ) {
    // WHATWG-faithful (HTML spec §3.1 step 9, measured Chrome 153 SyntaxError):
    // an EMPTY protocol entry throws. This mutation-pins the connectWs bail —
    // without `token ? ['bearer', token] : undefined`, dialing with '' throws
    // right here exactly like the real Chromium webview.
    const entries = typeof protocols === 'string' ? [protocols] : protocols ?? [];
    if (entries.some((p) => p === '')) {
      throw new SyntaxError("Failed to construct 'WebSocket': The protocol's value cannot be an empty string");
    }
    MockWebSocket.instances.push(this);
  }
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
}
globalThis.WebSocket = MockWebSocket as any;

/** The most recently constructed mock socket. */
function lastSocket(): MockWebSocket {
  const s = MockWebSocket.instances.at(-1);
  if (!s) throw new Error('no socket was constructed');
  return s;
}

describe('useSyncPlayStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    MockWebSocket.instances = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('initial state', () => {
    it('has null currentRoom', () => {
      const store = useSyncPlayStore();
      expect(store.currentRoom).toBeNull();
    });

    it('has null currentSession', () => {
      const store = useSyncPlayStore();
      expect(store.currentSession).toBeNull();
    });

    it('has empty members array', () => {
      const store = useSyncPlayStore();
      expect(store.members).toEqual([]);
    });

    it('has null error', () => {
      const store = useSyncPlayStore();
      expect(store.error).toBeNull();
    });

    it('has isLoading as false', () => {
      const store = useSyncPlayStore();
      expect(store.isLoading).toBe(false);
    });

    it('has wsConnected as false', () => {
      const store = useSyncPlayStore();
      expect(store.wsConnected).toBe(false);
    });

    it('has wsReconnecting as false', () => {
      const store = useSyncPlayStore();
      expect(store.wsReconnecting).toBe(false);
    });

    it('has wsError as null', () => {
      const store = useSyncPlayStore();
      expect(store.wsError).toBeNull();
    });
  });

  describe('computed properties', () => {
    describe('isInRoom', () => {
      it('returns false when no session', () => {
        const store = useSyncPlayStore();
        expect(store.isInRoom).toBe(false);
      });

      it('returns true when session exists', () => {
        const store = useSyncPlayStore();
        // @ts-expect-error - setting directly for test
        store.currentSession = { id: 'session-1', state: 'playing' };
        expect(store.isInRoom).toBe(true);
      });
    });

    describe('isSynced', () => {
      it('returns false when no session', () => {
        const store = useSyncPlayStore();
        expect(store.isSynced).toBe(false);
      });

      it('returns true when state is playing', () => {
        const store = useSyncPlayStore();
        // @ts-expect-error - setting directly for test
        store.currentSession = { id: 'session-1', state: 'playing' };
        expect(store.isSynced).toBe(true);
      });

      it('returns true when state is paused', () => {
        const store = useSyncPlayStore();
        // @ts-expect-error - setting directly for test
        store.currentSession = { id: 'session-1', state: 'paused' };
        expect(store.isSynced).toBe(true);
      });

      it('returns false when state is not playing or paused', () => {
        const store = useSyncPlayStore();
        // @ts-expect-error - setting directly for test
        store.currentSession = { id: 'session-1', state: 'idle' };
        expect(store.isSynced).toBe(false);
      });
    });

    describe('onlineMembers', () => {
      it('filters members by isOnline', () => {
        const store = useSyncPlayStore();
        store.members = [
          { id: '1', name: 'User 1', profileId: 0, role: 'owner', isOnline: true, lastSeen: '2026-01-01T00:00:00.000Z' },
          { id: '2', name: 'User 2', profileId: 0, role: 'contributor', isOnline: false, lastSeen: '2026-01-01T00:00:00.000Z' },
          { id: '3', name: 'User 3', profileId: 0, role: 'none', isOnline: true, lastSeen: '2026-01-01T00:00:00.000Z' }
        ];
        expect(store.onlineMembers).toHaveLength(2);
      });
    });

    describe('syncStatus', () => {
      it('returns outOfSync when no session', () => {
        const store = useSyncPlayStore();
        expect(store.syncStatus).toBe('outOfSync');
      });

      it('returns synced when playing', () => {
        const store = useSyncPlayStore();
        // @ts-expect-error - setting directly for test
        store.currentSession = { id: 'session-1', state: 'playing' };
        expect(store.syncStatus).toBe('synced');
      });

      it('returns synced when paused', () => {
        const store = useSyncPlayStore();
        // @ts-expect-error - setting directly for test
        store.currentSession = { id: 'session-1', state: 'paused' };
        expect(store.syncStatus).toBe('synced');
      });

      it('returns re-syncing when not synced', () => {
        const store = useSyncPlayStore();
        // @ts-expect-error - setting directly for test
        store.currentSession = { id: 'session-1', state: 'idle' };
        expect(store.syncStatus).toBe('re-syncing');
      });
    });
  });

  describe('clearError', () => {
    it('clears both error and wsError', () => {
      const store = useSyncPlayStore();
      store.error = 'Some error';
      store.wsError = 'WebSocket error';
      store.clearError();
      expect(store.error).toBeNull();
      expect(store.wsError).toBeNull();
    });
  });

  describe('hub-relay pending_command consumer (S298)', () => {
    const pendingFrame = {
      type: 'pending_command' as const,
      command: 'play_media' as const,
      serverId: 'srv-abc123',
      mediaId: 'media-9',
      title: 'Inception',
      issuedAt: 1_700_000_000,
      source: 'alexa',
    };

    it('starts with a null pendingPlayMedia slot', () => {
      const store = useSyncPlayStore();
      expect(store.pendingPlayMedia).toBeNull();
    });

    it('applyPendingPlayMedia adopts the frame into the pending slot', () => {
      const store = useSyncPlayStore();
      store.applyPendingPlayMedia(pendingFrame);
      expect(store.pendingPlayMedia).toEqual(pendingFrame);
    });

    it('applyPendingPlayMedia carries currentMediaId into the live session (the paired caller)', () => {
      const store = useSyncPlayStore();
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', state: 'playing', currentMediaId: 'old-media' };
      store.applyPendingPlayMedia(pendingFrame);
      expect(store.currentSession?.currentMediaId).toBe('media-9');
      // The rest of the session survives the carry.
      expect(store.currentSession?.id).toBe('session-1');
      expect(store.currentSession?.state).toBe('playing');
    });

    it('applyPendingPlayMedia with no session still holds the pending slot', () => {
      const store = useSyncPlayStore();
      store.applyPendingPlayMedia(pendingFrame);
      expect(store.pendingPlayMedia).toEqual(pendingFrame);
      expect(store.currentSession).toBeNull();
    });

    it('consumePendingPlayMedia clears the pending slot', () => {
      const store = useSyncPlayStore();
      store.applyPendingPlayMedia(pendingFrame);
      store.consumePendingPlayMedia();
      expect(store.pendingPlayMedia).toBeNull();
    });

    it('groupToSession maps the wire current_media_id into the session', async () => {
      const store = useSyncPlayStore();
      // refreshState needs a live session to know which group to refresh.
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', state: 'playing', currentMediaId: null };
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            group: {
              group_id: 'session-1',
              group_name: 'Room',
              playback_state: 'playing',
              current_media_id: 'media-7',
              members: {},
            },
          }),
      });
      await store.refreshState('https://api.example.com', 'token');
      expect(store.currentSession?.currentMediaId).toBe('media-7');
    });
  });

  describe('handleWsMessage (internal function via onRemoteCommand)', () => {
    it('onRemoteCommand handles play command', () => {
      const store = useSyncPlayStore();
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', state: 'paused' };
      const command = { type: 'play', position: 100 } as const;
      store.onRemoteCommand(command);
      expect(store.currentSession?.state).toBe('playing');
    });

    it('onRemoteCommand handles pause command', () => {
      const store = useSyncPlayStore();
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', state: 'playing' };
      const command = { type: 'pause' } as const;
      store.onRemoteCommand(command);
      expect(store.currentSession?.state).toBe('paused');
    });

    it('onRemoteCommand handles seek command with position', () => {
      const store = useSyncPlayStore();
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', state: 'playing', playbackPosition: 50 };
      const command = { type: 'seek', position: 200 } as const;
      store.onRemoteCommand(command);
      expect(store.currentSession?.playbackPosition).toBe(200);
    });

    it('onRemoteCommand handles sync command with position and rate', () => {
      const store = useSyncPlayStore();
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', state: 'playing', playbackPosition: 50, playbackRate: 1.0 };
      const command = { type: 'sync', position: 300, rate: 1.5 } as const;
      store.onRemoteCommand(command);
      expect(store.currentSession?.playbackPosition).toBe(300);
      expect(store.currentSession?.playbackRate).toBe(1.5);
    });

    it('onRemoteCommand ignores commands when no session', () => {
      const store = useSyncPlayStore();
      expect(() => store.onRemoteCommand({ type: 'play' })).not.toThrow();
    });

    // M-TIZEN-40 (tizen__secnet MINOR-6, rate arm): optFiniteRate at the
    // application site. Poison drops (previous rate survives), clean values
    // apply VERBATIM, envelope bounds are inclusive.
    it('onRemoteCommand applies sane sync rates verbatim, envelope inclusive', () => {
      for (const rate of [0.25, 1, 1.5, 4]) {
        const store = useSyncPlayStore();
        // @ts-expect-error - setting directly for test
        store.currentSession = { id: 's', state: 'playing', playbackPosition: 0, playbackRate: 1 };
        store.onRemoteCommand({ type: 'sync', rate });
        expect(store.currentSession?.playbackRate).toBe(rate);
      }
    });

    it('onRemoteCommand DROPS non-finite/out-of-envelope sync rates (poison keeps prior rate)', () => {
      const poisons: unknown[] = [NaN, Infinity, -Infinity, 0, -1, 0.1, 4.5, 1000, 'poison', {}, [], null];
      for (const rate of poisons) {
        const store = useSyncPlayStore();
        // @ts-expect-error - setting directly for test
        store.currentSession = { id: 's', state: 'playing', playbackPosition: 7000, playbackRate: 1 };
        store.onRemoteCommand({ type: 'sync', position: 8000, rate: rate as number | undefined });
        // Rate untouched — but the clean position in the SAME command still lands.
        expect(store.currentSession?.playbackRate).toBe(1);
        expect(store.currentSession?.playbackPosition).toBe(8000);
      }
    });

    it('onRemoteCommand applies a numeric STRING rate (same coercion law as the position rail)', () => {
      const store = useSyncPlayStore();
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 's', state: 'playing', playbackRate: 1 };
      store.onRemoteCommand({ type: 'sync', rate: '1.5' as unknown as number });
      expect(store.currentSession?.playbackRate).toBe(1.5);
    });

    it('source pins: the command rail stays rate-free; the sync rail forwards serverTime + nudge (S-sp-003)', () => {
      // @phlix/syncplay PlaybackCommand is {type, position, serverTime} — no
      // rate exists on the COMMAND rail to forward (shape re-verified against
      // the installed types at each dependency-wave leg; the command shape is
      // byte-stable across the whole #v0.1.6 → #v0.1.11 line). S-sp-003
      // (finding syncplay-003) widened the SYNC rail to the documented
      // five-arg onPlaybackSync form: serverTime and nudge.suggested_rate are
      // now forwarded, so the arity-collapse the old 3-param bind committed
      // is structurally impossible again. These pins make BOTH halves
      // load-bearing: a command rail that starts forwarding a rate, or a sync
      // bind that collapses back under five args, reddens this test and
      // forces a deliberate look at the envelope.
      const src = readFileSync(join(process.cwd(), 'src', 'stores', 'useSyncPlayStore.ts'), 'utf8');
      // Command rail: still exactly {type, position} — no serverTime, no rate.
      expect(src).toContain(
        "onRemoteCommand({ type: command.type, position: optFiniteMs(command.position) })",
      );
      // Sync rail: five documented args, both extras forwarded.
      expect(src).toContain(
        'onPlaybackSync: (_memberId, position, isPlaying, serverTime, nudge) =>',
      );
      expect(src).toContain('serverTimeMs: serverTime,');
      expect(src).toContain('rate: nudge?.suggested_rate,');
    });
  });

  describe('createAndJoinRoom', () => {
    it('fails fast if already in a room - sets error and returns', async () => {
      const store = useSyncPlayStore();
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'existing-session' };

      await store.createAndJoinRoom('https://api.example.com', 'token', {
        name: 'Test Room',
        isPublic: true
      });

      expect(store.error).toBe('Already in a room. Leave current room first.');
    });

    it('clears error at start', async () => {
      const store = useSyncPlayStore();
      store.error = 'Previous error';

      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify({ success: true, group: { group_id: 'room-1', group_name: 'Test' } })
      });
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify({ success: true, group: { group_id: 'room-1', group_name: 'Test' } })
      });

      await store.createAndJoinRoom('https://api.example.com', 'token', {
        name: 'Test Room',
        isPublic: true
      });

      expect(store.error).toBeNull();
    });
  });

  describe('REST error channel (review m12/m18)', () => {
    it('m12: a hanging REST call trips the 10 s deadline — honest timeout error', async () => {
      // fetch never settles (the TV Wi-Fi half-death case). The store's own
      // AbortController must end the await with a distinguishable message,
      // not a frozen pending promise. Fake timers drive the deadline; the
      // abort listener rejecting with an AbortError-named error mirrors the
      // real Chromium fetch bail.
      const store = useSyncPlayStore();
      vi.useFakeTimers();
      try {
        mockFetch.mockImplementationOnce((_url: string, options: RequestInit) =>
          new Promise((_resolve, reject) => {
            options.signal?.addEventListener('abort', () => {
              reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }));
            });
          }),
        );
        const pending = store.joinRoom('https://api.example.com', 'token', 'room-1');
        const assertion = expect(pending).rejects.toThrow(
          `SyncPlay API request timed out after ${SYNC_PLAY_REST_TIMEOUT_MS} ms: /api/v1/syncplay/groups/room-1/join`,
        );
        await vi.advanceTimersByTimeAsync(SYNC_PLAY_REST_TIMEOUT_MS);
        await assertion;
        expect(store.error).toContain('timed out');
      } finally {
        vi.useRealTimers();
      }
    });

    it('m18: a server error body is whitespace-collapsed and clipped to 200 chars', async () => {
      // The body is arbitrary server text — a multi-kilobyte dump must not
      // ride verbatim into the rendered error channel of a 10-foot UI.
      const store = useSyncPlayStore();
      const noise = `boom\n${'x'.repeat(400)}\nEND`;
      mockFetch.mockResolvedValueOnce({ ok: false, status: 500, text: async () => noise });
      const expected = `SyncPlay API error 500: boom ${'x'.repeat(195)}`; // 'boom ' + 195x = 200
      await expect(
        store.joinRoom('https://api.example.com', 'token', 'room-1'),
      ).rejects.toThrow(expected);
      expect(store.error).toBe(expected);
      expect((store.error ?? '').length).toBeLessThanOrEqual(24 + 200);
    });
  });

  // ── S-tizen-019 (finding tizen-024) — parse+validate REST boundary ────────
  // The retired shape answered `Promise<T>` through three typed lies: an
  // empty-body `{} as T`, an unchecked `JSON.parse(text) as T`, and an
  // `options.headers` downcast. These legs pin the cure: a 2xx the client
  // cannot read fails as the NAMED SyncPlayProtocolError (the quickConnect
  // malformed-answer family), the phantom zero-filled room is never dialed,
  // and wrong-typed wire values take the same honest path as absent ones.
  describe('S-tizen-019 — the REST boundary parses + validates, failure typed (finding tizen-024)', () => {
    it('a 2xx malformed-JSON answer rejects with the typed protocol error', async () => {
      const store = useSyncPlayStore();
      mockFetch.mockResolvedValueOnce({ ok: true, text: async () => '{not json' });
      await expect(
        store.joinRoom('https://api.example.com', 'token', 'room-1'),
      ).rejects.toThrow(SyncPlayProtocolError);
      expect(store.error).toContain('malformed JSON');
    });

    it('a 2xx non-object answer (bare JSON string) rejects with the typed protocol error', async () => {
      const store = useSyncPlayStore();
      mockFetch.mockResolvedValueOnce({ ok: true, text: async () => '"surprise"' });
      await expect(
        store.joinRoom('https://api.example.com', 'token', 'room-1'),
      ).rejects.toThrow(/non-object body/);
      expect(store.currentRoom).toBeNull();
      expect(MockWebSocket.instances).toHaveLength(0);
    });

    it('an empty 2xx on a group-answer route refuses the phantom room before any join or dial', async () => {
      const store = useSyncPlayStore();
      // The lie this cures: createRoom used to answer `{} as T`, normalize it
      // into a zero-filled group with id '', and the flow JOINED and DIALED
      // that phantom. Now the envelope reader refuses at the boundary.
      mockFetch.mockResolvedValueOnce({ ok: true, text: async () => '' });
      await expect(
        store.createAndJoinRoom('https://api.example.com', 'token', { name: 'R', isPublic: false }),
      ).rejects.toThrow(/without a group envelope/);
      expect(mockFetch).toHaveBeenCalledTimes(1); // no join attempt followed
      expect(MockWebSocket.instances).toHaveLength(0); // no phantom dial
      expect(store.currentRoom).toBeNull();
      expect(store.error).toContain('without a group envelope');
    });

    it('an empty 2xx on leave is honest nothing — the local teardown still runs', async () => {
      const store = useSyncPlayStore();
      // @ts-expect-error - setting directly for test
      store.currentRoom = { group_id: 'room-1' };
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'room-1' };
      mockFetch.mockResolvedValueOnce({ ok: true, text: async () => '' });
      await expect(store.leaveRoom('https://api.example.com', 'token')).resolves.toBeUndefined();
      expect(store.currentRoom).toBeNull();
      expect(store.currentSession).toBeNull();
    });

    it('a present garbage body on leave is still a protocol error — silence may be silence, a lie may not', async () => {
      const store = useSyncPlayStore();
      // @ts-expect-error - setting directly for test
      store.currentRoom = { group_id: 'room-1' };
      mockFetch.mockResolvedValueOnce({ ok: true, text: async () => 'not json at all' });
      await expect(store.leaveRoom('https://api.example.com', 'token')).rejects.toThrow(
        SyncPlayProtocolError,
      );
      // The refusal is honest: the leave was NOT confirmed, so the local
      // room survives the failed call — what changed is the failure's NAME:
      // a typed protocol error replaces the raw SyntaxError the unchecked
      // parse used to throw (the pre-cure empty-body case, by contrast,
      // cleared the room on `{} as T` — that one is the leg above).
      expect(store.currentRoom).not.toBeNull();
    });

    it('a numeric group_id is dropped at the boundary — never ridden into the string-typed session id', async () => {
      const store = useSyncPlayStore();
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', state: 'playing' };
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({ group: { group_id: 999, group_name: 'Ghost', playback_state: 'playing' } }),
      });
      await store.refreshState('https://api.example.com', 'token');
      // The old unchecked parse carried the NUMBER 999 into a string-typed
      // field; the validated view drops it to the same path an absent id
      // takes, while the well-typed siblings still ride.
      expect(store.currentSession?.id).toBe('');
      expect(store.currentSession?.state).toBe('playing');
    });

    it('listGroups survives a non-object row — it normalizes to the honest empty, never a crash', async () => {
      const store = useSyncPlayStore();
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify({ groups: ['oops', { id: 'room-1', name: 'Room 1' }] }),
      });
      const rooms = await store.fetchPublicRooms('https://api.example.com', 'token');
      expect(rooms).toHaveLength(2);
      expect(rooms[0]).toMatchObject({ id: '', name: '', member_count: 0, has_password: false });
      expect(rooms[1]).toMatchObject({ id: 'room-1', name: 'Room 1' });
    });
  });

  describe('leaveRoom', () => {
    it('does nothing if no current room', async () => {
      const store = useSyncPlayStore();
      await expect(store.leaveRoom('https://api.example.com', 'token')).resolves.toBeUndefined();
    });

    it('clears state after leaving', async () => {
      const store = useSyncPlayStore();
      // @ts-expect-error - setting directly for test
      store.currentRoom = { id: 'room-1' };
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1' };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify({ success: true, message: 'Left the group' })
      });

      await store.leaveRoom('https://api.example.com', 'token');

      expect(store.currentRoom).toBeNull();
      expect(store.currentSession).toBeNull();
      expect(store.members).toEqual([]);
    });
  });

  describe('sendCommand', () => {
    it('does nothing if no session', async () => {
      const store = useSyncPlayStore();
      await expect(
        store.sendCommand('https://api.example.com', 'token', 'play')
      ).resolves.toBeUndefined();
    });

    it('does nothing when the WebSocket client is not connected', async () => {
      const store = useSyncPlayStore();
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', createdBy: 'user-123' };
      const sendPlaySpy = vi.spyOn(SyncPlayClient.prototype, 'sendPlay');

      await store.sendCommand('https://api.example.com', 'token', 'play', { position: 100 });

      expect(sendPlaySpy).not.toHaveBeenCalled();
    });

    it('dispatches play through the WebSocket client, converting seconds to ms at the send boundary', async () => {
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token');
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', createdBy: 'user-123' };
      const sendPlaySpy = vi.spyOn(SyncPlayClient.prototype, 'sendPlay');

      await store.sendCommand('https://api.example.com', 'token', 'play', { position: 337 });

      expect(sendPlaySpy).toHaveBeenCalledTimes(1);
      expect(sendPlaySpy).toHaveBeenCalledWith(337_000);
      // The REST command route does not exist in v0.99.0 — playback transport is the WebSocket only.
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('dispatches pause with the position converted to ms', async () => {
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token');
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', createdBy: 'user-123' };
      const sendPauseSpy = vi.spyOn(SyncPlayClient.prototype, 'sendPause');

      await store.sendCommand('https://api.example.com', 'token', 'pause', { position: 337 });

      expect(sendPauseSpy).toHaveBeenCalledWith(337_000);
    });

    it('dispatches seek with the no-view fallback from 0 (phlix-tizen-098)', async () => {
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token');
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', createdBy: 'user-123' };
      const sendSeekSpy = vi.spyOn(SyncPlayClient.prototype, 'sendSeek');

      await store.sendCommand('https://api.example.com', 'token', 'seek', { position: 337 });

      // The bare direct-set session carries NO playbackPosition — this is the
      // honest no-view fallback (S-tizen-12 redefines the 0 as 'origin
      // unknown', never a fabricated start-of-group claim — see the
      // phlix-tizen-098 pair below for the view-present shapes).
      expect(sendSeekSpy).toHaveBeenCalledWith(0, 337_000);
    });

    it('phlix-tizen-098: seek sends the honest from_position from the group view', async () => {
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token');
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', createdBy: 'user-123', playbackPosition: 12_000 };
      const sendSeekSpy = vi.spyOn(SyncPlayClient.prototype, 'sendSeek');

      await store.sendCommand('https://api.example.com', 'token', 'seek', { position: 337 });

      // from = the live 12 s group view (ALREADY ms — wire unit, S293);
      // to = 337 s → 337_000 ms at the send boundary. Not the old literal 0.
      expect(sendSeekSpy).toHaveBeenCalledWith(12_000, 337_000);
    });

    it('phlix-tizen-098 belt: a non-finite position view degrades to an honest 0', async () => {
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token');
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', createdBy: 'user-123', playbackPosition: Number.NaN };
      const sendSeekSpy = vi.spyOn(SyncPlayClient.prototype, 'sendSeek');

      await store.sendCommand('https://api.example.com', 'token', 'seek', { position: 337 });

      expect(sendSeekSpy).toHaveBeenCalledWith(0, 337_000);
    });

    it('dispatches sync through reportPosition with the position in ms', async () => {
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token');
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', createdBy: 'user-123' };
      const reportPositionSpy = vi.spyOn(SyncPlayClient.prototype, 'reportPosition');

      await store.sendCommand('https://api.example.com', 'token', 'sync', { position: 337, rate: 1.5 });

      expect(reportPositionSpy).toHaveBeenCalledWith(337_000, true);
    });
  });

  describe('refreshState', () => {
    it('does nothing if no session', async () => {
      const store = useSyncPlayStore();
      await expect(store.refreshState('https://api.example.com', 'token')).resolves.toBeUndefined();
    });
  });

  describe('refreshMembers', () => {
    it('does nothing if no room', async () => {
      const store = useSyncPlayStore();
      await expect(store.refreshMembers('https://api.example.com', 'token')).resolves.toBeUndefined();
    });
  });

  describe('fetchPublicRooms', () => {
    it('returns rooms from API', async () => {
      const store = useSyncPlayStore();
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify({
          groups: [
            { id: 'room-1', name: 'Room 1', member_count: 2, has_password: false, current_media: 'media-1', is_playing: true },
            { id: 'room-2', name: 'Room 2', member_count: 0, has_password: true, current_media: null, is_playing: false }
          ]
        })
      });

      const rooms = await store.fetchPublicRooms('https://api.example.com', 'token');
      expect(rooms).toHaveLength(2);
      expect(rooms[0]).toMatchObject({
        id: 'room-1',
        name: 'Room 1',
        member_count: 2,
        has_password: false,
        current_media: 'media-1',
        is_playing: true,
      });
    });

    it('handles missing rooms array in response', async () => {
      const store = useSyncPlayStore();
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify({})
      });

      const rooms = await store.fetchPublicRooms('https://api.example.com', 'token');
      expect(rooms).toEqual([]);
    });
  });

  describe('disconnectWs', () => {
    it('closes WebSocket and clears state', () => {
      const store = useSyncPlayStore();
      // @ts-expect-error - setting directly for test
      store.wsConnection = new MockWebSocket() as any;
      store.disconnectWs();
      expect(store.wsConnected).toBe(false);
      expect(store.wsReconnecting).toBe(false);
    });
  });

  describe('connectWs', () => {
    it('does not throw when called with valid parameters', () => {
      const store = useSyncPlayStore();
      expect(() => store.connectWs('https://api.example.com', 'room-123', 'token-abc')).not.toThrow();
    });

    it('returns early if already connected to same room', () => {
      const store = useSyncPlayStore();
      // @ts-expect-error - setting directly for test
      store.currentRoom = { id: 'room-123' };
      // @ts-expect-error - setting directly for test
      store.wsConnection = { readyState: 1 } as any;

      // This should return early without error
      expect(() => store.connectWs('https://api.example.com', 'room-123', 'token-abc')).not.toThrow();
    });

    // phlix-tizen-014 (S-tizen-12): the old guard retired a pre-existing
    // socket ONLY when it was OPEN — a join() racing a still-CONNECTING dial
    // overwrote wsConnection and orphaned the first handle, whose late
    // `joined` fired against the retired member slot. The fix retires ANY
    // pre-existing handle before dialing. wsConnection is closure state
    // (NOT on the store surface), so the race is driven by flipping the
    // readyState of the raw instance the first dial left in
    // MockWebSocket.instances — the store holds vue's proxy of exactly it.
    it('phlix-tizen-014: retires a still-CONNECTING socket instead of orphaning it', () => {
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      const ghost = MockWebSocket.instances[0];
      ghost.readyState = 0; // CONNECTING — the mid-handshake race
      store.connectWs('https://api.example.com', 'room-2', 'token-abc');
      expect(ghost.close).toHaveBeenCalledWith(1000, 'User left room');
      expect(MockWebSocket.instances).toHaveLength(2);
      expect(lastSocket()).not.toBe(ghost);
      expect(lastSocket().url).toBe('wss://api.example.com:8097?room=room-2');
      // The orphan's late death must NOT arm the reconnect ladder — the
      // onclose identity guard (toRaw) discards frames from retired handles.
      ghost.onclose?.({ code: 1006 });
      expect(store.wsReconnecting).toBe(false);
    });

    it('phlix-tizen-014: a CLOSING socket is retired too, never left orphaned', () => {
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      const dying = MockWebSocket.instances[0];
      dying.readyState = 2; // CLOSING
      store.connectWs('https://api.example.com', 'room-2', 'token-abc');
      expect(dying.close).toHaveBeenCalledWith(1000, 'User left room');
      expect(MockWebSocket.instances).toHaveLength(2);
      expect(lastSocket().url).toBe('wss://api.example.com:8097?room=room-2');
    });

    it('phlix-tizen-014: an OPEN socket on the SAME group still early-exits (no redundant retire+dial)', () => {
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      // @ts-expect-error - setting directly for test
      store.currentRoom = { group_id: 'room-1' };
      const first = MockWebSocket.instances[0];
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      expect(MockWebSocket.instances).toHaveLength(1); // no second dial
      expect(first.close).not.toHaveBeenCalled(); // no needless retirement
    });

    it('phlix-tizen-014: an OPEN socket on a DIFFERENT group is retired and re-dialed', () => {
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      // @ts-expect-error - setting directly for test
      store.currentRoom = { group_id: 'room-1' };
      const first = MockWebSocket.instances[0];
      store.connectWs('https://api.example.com', 'room-2', 'token-abc');
      expect(first.close).toHaveBeenCalledWith(1000, 'User left room');
      expect(MockWebSocket.instances).toHaveLength(2);
      expect(lastSocket().url).toBe('wss://api.example.com:8097?room=room-2');
    });

    // Carrier flip (estate policy WEBSOCKET_URL_QUERY_REFUSED): the bearer JWT
    // travels ONLY in the two-entry Sec-WebSocket-Protocol offer; the URL carries
    // no credential. Server law: phlix-server 424c14d0,
    // docs/dev/WEBSOCKET_AUTH_CARRIERS.md. Platform proof: src/api/hubRelay.ts:453
    // has always opened the :8804 relay socket with ['bearer', token] in this webview.
    it('offers the bearer JWT via the two-entry subprotocol form, not a dotted entry', () => {
      const store = useSyncPlayStore();
      // JWT-shaped token (dotted) — a `bearer.<jwt>` single-entry mistake or any
      // URL echo would leak/maim this exact value.
      const jwt = 'eyJhbGci.eyJzdWIi.signature';
      store.connectWs('https://api.example.com', 'room-123', jwt);
      expect(lastSocket().protocols).toEqual(['bearer', jwt]);
    });

    it('builds a credential-free URL — no token= param, no token echo, room kept', () => {
      const store = useSyncPlayStore();
      const jwt = 'eyJhbGci.eyJzdWIi.signature';
      store.connectWs('https://api.example.com', 'room-123', jwt);
      const { url } = lastSocket();
      expect(url).toBe('wss://api.example.com:8097?room=room-123');
      expect(url).not.toContain('token=');
      expect(url).not.toContain(jwt);
    });

    // WHATWG constructor law (HTML spec §3.1 step 9; measured Chrome 153
    // SyntaxError — the Tizen webview is Chromium): an EMPTY protocol entry
    // THROWS. connectWs bails with `token ? ['bearer', token] : undefined` so
    // '' can never reach the ctor — a token-less caller dials anonymously
    // (no subprotocol offer) instead of dying swallowed in the dial try/catch.
    it('empty token offers NO subprotocol — protocols undefined, ctor cannot throw', () => {
      const store = useSyncPlayStore();
      // Mutation pin: MockWebSocket throws on empty entries exactly like
      // Chromium, so reverting to the unguarded ['bearer', token] form makes
      // this red — the ctor throw would surface as wsError, not a clean dial.
      expect(() => store.connectWs('https://api.example.com', 'room-123', '')).not.toThrow();
      const sock = lastSocket();
      expect(sock.protocols).toBeUndefined();
      expect(sock.url).toBe('wss://api.example.com:8097?room=room-123'); // still credential-free
      expect(store.wsError).toBeNull(); // happy anonymous dial, not the error path
    });

    // M-TIZEN-07 (W-min171): the operator port override — read live at EVERY
    // dial; poison can move nothing. jsdom localStorage is per-file here, so
    // the rows are removed in finally (a leaked 18097 would tilt later dials).
    it('M-TIZEN-07: a valid phlix.syncplayPort row re-points every dial', () => {
      globalThis.localStorage.setItem('phlix.syncplayPort', '18097');
      try {
        const store = useSyncPlayStore();
        store.connectWs('https://api.example.com', 'room-123', 'tok');
        expect(lastSocket().url).toBe('wss://api.example.com:18097?room=room-123');
      } finally {
        globalThis.localStorage.removeItem('phlix.syncplayPort');
      }
    });

    it('M-TIZEN-07: a poison port row leaves :8097 standing (validate-or-default)', () => {
      globalThis.localStorage.setItem('phlix.syncplayPort', '8097;rm');
      try {
        const store = useSyncPlayStore();
        store.connectWs('https://api.example.com', 'room-123', 'tok');
        expect(lastSocket().url).toBe('wss://api.example.com:8097?room=room-123');
      } finally {
        globalThis.localStorage.removeItem('phlix.syncplayPort');
      }
    });

    it('M8: a CLEARED credential dials the next rung ANONYMOUSLY — never the stale capture', async () => {
      // Empty-store law (review M8): the readable-and-holds-nothing case must
      // NOT re-present the closure token. The ladder re-enters connectWs with
      // `reconnectTokenForAttempt` → '' → the `token ? [...] : undefined`
      // carrier law offers NO subprotocol — the WHATWG-faithful MockWebSocket
      // would throw on a '' entry, so `protocols === undefined` here is the
      // positive proof of the anonymous dial. URL stays credential-free.
      // This is also the regression pin for the onclose identity guard: the
      // harness's plain-class MockWebSocket IS proxied by vue's reactive()
      // (toStringTag '[object Object]'), so without the `toRaw` unwrap the
      // guard early-returns here and the ladder never arms (measured:
      // wsReconnecting stayed false). Real platform-tagged WebSockets are
      // stored raw (vue 3.5.39 doesn't proxy '[object WebSocket]') — prod
      // identity always worked; the unwrap is defense-in-depth, see the
      // honest docblock at the toRaw site in useSyncPlayStore.ts.
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      // @ts-expect-error - setting directly for test
      store.currentRoom = { group_id: 'room-1' };
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', state: 'playing' };
      // phlix-tizen-071 (S-tizen-57): fake timers drive the first rung — the
      // store's only setTimeout in this window is scheduleReconnect's; 1001 ms
      // clears the whole [0.85×1000, 1000] jitter band deterministically and
      // drops the 1100 ms wall-clock wait (CI-flake surface) from the run.
      vi.useFakeTimers();
      try {
        lastSocket().onclose?.({ code: 1006 }); // unexpected close → ladder arms
        expect(store.wsReconnecting).toBe(true);
        await vi.advanceTimersByTimeAsync(1000 * 2 ** 0 + 1); // fake first rung
        const reconnectSocket = MockWebSocket.instances.at(-1)!;
        expect(reconnectSocket.url).toBe('wss://api.example.com:8097?room=room-1');
        expect(reconnectSocket.protocols).toBeUndefined(); // anonymous — store readable, empty
      } finally {
        store.disconnectWs(); // clear any armed reconnect timer (fake handle)
        vi.useRealTimers();
      }
    });

    it('M8 fallback: an UNREADABLE storage seam keeps the captured-token shape', async () => {
      // Storage-absent (undefined branch of the tri-state): no LocalStorage
      // is reachable, so the closure-captured dial token rides the rung — the
      // pre-cure shape M-TIZEN-36 named as honest for exactly this case.
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      // @ts-expect-error - setting directly for test
      store.currentRoom = { group_id: 'room-1' };
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', state: 'playing' };
      // The token store binds `window.localStorage` per call — shadow it with
      // a thrower for the rung window only, restore in the same finally.
      const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get() {
          throw new Error('SecurityError: localStorage unavailable');
        },
      });
      // phlix-tizen-071 (S-tizen-57): fake timers drive the first rung — the
      // store's only setTimeout in this window is scheduleReconnect's; 1001 ms
      // clears the whole [0.85×1000, 1000] jitter band deterministically and
      // drops the 1100 ms wall-clock wait (CI-flake surface) from the run.
      vi.useFakeTimers();
      try {
        lastSocket().onclose?.({ code: 1006 }); // unexpected close → ladder arms
        expect(store.wsReconnecting).toBe(true);
        await vi.advanceTimersByTimeAsync(1000 * 2 ** 0 + 1); // fake first rung
        const reconnectSocket = MockWebSocket.instances.at(-1)!;
        expect(reconnectSocket.protocols).toEqual(['bearer', 'token-abc']);
      } finally {
        if (original) Object.defineProperty(window, 'localStorage', original);
        else delete (window as unknown as Record<string, unknown>).localStorage;
        store.disconnectWs(); // clear any armed reconnect timer (fake handle)
        vi.useRealTimers();
      }
    });

    it('M-TIZEN-36: the reconnect rung re-reads the LIVE token — a rotated JWT rides the next dial', async () => {
      // Mutation tooth: strip the liveAccessTokenForReconnect() re-read and
      // the ladder dials the closure-captured (now revoked) 'stale-token' —
      // this pin goes red on exactly that protocol mismatch.
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'stale-token');
      // @ts-expect-error - setting directly for test
      store.currentRoom = { group_id: 'room-1' };
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', state: 'playing' };
      // The ui auth-refresh flow rotated the JWT mid-session (same storage
      // seam LocalStorageTokenStore reads — single source, no key literal here).
      localStorage.setItem('access_token', 'rotated-token');
      // phlix-tizen-071 (S-tizen-57): fake timers drive the first rung — the
      // store's only setTimeout in this window is scheduleReconnect's; 1001 ms
      // clears the whole [0.85×1000, 1000] jitter band deterministically and
      // drops the 1100 ms wall-clock wait (CI-flake surface) from the run.
      vi.useFakeTimers();
      try {
        lastSocket().onclose?.({ code: 1006 }); // unexpected close → ladder arms
        expect(store.wsReconnecting).toBe(true);
        await vi.advanceTimersByTimeAsync(1000 * 2 ** 0 + 1); // fake first rung
        const reconnectSocket = MockWebSocket.instances.at(-1)!;
        expect(reconnectSocket.protocols).toEqual(['bearer', 'rotated-token']);
        expect(reconnectSocket.url).toBe('wss://api.example.com:8097?room=room-1'); // credential-free
      } finally {
        localStorage.removeItem('access_token');
        store.disconnectWs(); // clear any armed reconnect timer (fake handle)
        vi.useRealTimers();
      }
    });
  });

  describe('live dict-shaped group_state over the socket (S416/S418)', () => {
    it('s418DictMembersSurviveOnMessage: connectWs → onmessage group_state → store members survive', () => {
      // This is the ONLY seam through which a live WS `syncplay_group_state`
      // frame reaches the store: `connectWs` → real SyncPlayClient.handleIncoming
      // (vendored @phlix/syncplay — NOT mocked) → onState → applyGroupState.
      // The dict spelling is the live wire truth (GroupState::getState() keyed
      // by member id, S416); fixture shape copied from syncPlayWireShape.test.ts.
      //
      // At lib v0.1.2 the dict folded to `[]` before onState fired, so every
      // live group_state frame WIPED store.members — this assertion was the
      // planted red. At v0.1.4 the dict normalizes into the array model and
      // both members survive.
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');

      lastSocket().onmessage?.({
        data: JSON.stringify({
          type: 'syncplay_group_state',
          group: {
            group_id: 'room-1',
            group_name: 'Movie Night',
            member_count: 2,
            members: {
              member_host: { id: 'member_host', name: 'Host One', is_host: true, joined_at: 1788300111 },
              member_guest: { id: 'member_guest', name: 'Guest Two', is_host: false, joined_at: 1788300111 },
            },
            host_id: 'member_host',
            current_media_id: null,
            current_media_duration: 0,
            playback_position: 0,
            playback_state: 'playing',
            queue: [],
            created_at: 1788300111,
            last_activity_at: 1788300111,
          },
        }),
      });

      // Store-level user view: both members present, ids folded from the dict.
      expect(store.members.map((m) => m.id).sort()).toEqual(['member_guest', 'member_host']);
      // Room view keeps the dict the store folds from.
      expect(Object.keys(store.currentRoom?.members ?? {}).sort()).toEqual(['member_guest', 'member_host']);
    });
  });

  // ── M-TIZEN-27 — the wire-position input guard at the socket boundary ──────
  describe('M-TIZEN-27 — JSON numeric poison is dropped, never applied as a position', () => {
    // The frames ride the REAL vendored client (SyncPlayClient is not mocked
    // here): JSON number literals that survive parse as Infinity (1e999) or
    // negatives pass the library's typeof-number check and arrive at the
    // store callback verbatim — the pre-cure seam applied them straight onto
    // playbackPosition. optFiniteMs is the boundary that drops them.
    //
    // At #v0.1.8 the commands must ride a LIVE session: the LW-044 grouped-
    // delivery law (phlix-syncplay 9268b66) makes handleSeek REFUSE a seek
    // frame that arrives before any `syncplay_group_state` was folded, so
    // arming now folds one through the protocol seam — position 50, far below
    // the fold duration ceiling — exactly as the S416/S418 live-wire fixture
    // does, instead of poking the store singleton (the 2026-11-11 dependency
    // wave advanced the pin and re-wrote this helper; the dropped-not-clamped
    // assertions below are unchanged).
    const seekFrame = (position: string) =>
      `{"type":"syncplay_playback_seek","member_id":"member_host","to_position":${position}}`;

    function armedStore() {
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      lastSocket().onmessage?.({
        data: JSON.stringify({
          type: 'syncplay_group_state',
          group: {
            group_id: 'room-1',
            group_name: 'Movie Night',
            member_count: 1,
            members: {
              member_host: { id: 'member_host', name: 'Host One', is_host: true, joined_at: 1788300111 },
            },
            host_id: 'member_host',
            current_media_id: null,
            current_media_duration: 1000,
            playback_position: 50,
            playback_state: 'playing',
            queue: [],
            created_at: 1788300111,
            last_activity_at: 1788300111,
          },
        }),
      });
      expect(store.currentSession?.playbackPosition).toBe(50);
      return store;
    }

    it('a clean numeric seek position still applies verbatim (the guard is not a clamp)', () => {
      const store = armedStore();
      lastSocket().onmessage?.({ data: seekFrame('200') });
      expect(store.currentSession?.playbackPosition).toBe(200);
    });

    it('1e999 (JSON.parse → Infinity) is dropped — the prior position survives', () => {
      const store = armedStore();
      lastSocket().onmessage?.({ data: seekFrame('1e999') });
      // Not Infinity, not 0, not a crash: the stale finite value stands.
      expect(store.currentSession?.playbackPosition).toBe(50);
    });

    it('a negative finite position is dropped (pre-buffer seeks are not a state)', () => {
      const store = armedStore();
      lastSocket().onmessage?.({ data: seekFrame('-50') });
      expect(store.currentSession?.playbackPosition).toBe(50);
    });

    it('position 0 is a legitimate seek-to-start and applies (guard is >=0, not truthiness)', () => {
      const store = armedStore();
      lastSocket().onmessage?.({ data: seekFrame('200') });
      lastSocket().onmessage?.({ data: seekFrame('0') });
      expect(store.currentSession?.playbackPosition).toBe(0);
    });
  });

  // ── S-sp-003 (finding syncplay-003) — the sync rail's serverTime + nudge ──
  describe('sync rail forwards serverTime + nudge to the rate consumer (S-sp-003)', () => {
    // The proof the seat demands: a DELIVERED nudge reaches the
    // rate-correction consumer end-to-end — real vendored SyncPlayClient
    // (not mocked) → widened 5-arg onPlaybackSync bind → onRemoteCommand →
    // session.playbackRate. The frame rides a live group_state fold (LW-044
    // grouped-delivery law, same arming as the M-TIZEN-27 suite above).
    // server_time is UNIX SECONDS — the `:8097` carrier's spelling; the
    // library normalizes to ms at its decode, and the store converts back
    // once for the session's seconds-unit field.
    const SERVER_TIME_S = 1_788_300_111;

    function nudgedStore(nudge: unknown) {
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      lastSocket().onmessage?.({
        data: JSON.stringify({
          type: 'syncplay_group_state',
          group: {
            group_id: 'room-1',
            group_name: 'Movie Night',
            member_count: 1,
            members: {
              member_host: { id: 'member_host', name: 'Host One', is_host: true, joined_at: SERVER_TIME_S },
            },
            host_id: 'member_host',
            current_media_id: null,
            current_media_duration: 1_000_000,
            playback_position: 50,
            playback_state: 'playing',
            queue: [],
            created_at: SERVER_TIME_S,
            last_activity_at: SERVER_TIME_S,
          },
        }),
      });
      lastSocket().onmessage?.({
        data: JSON.stringify({
          type: 'syncplay_playback_sync',
          group_id: 'room-1',
          member_id: 'member_host',
          position: 60_000,
          is_playing: true,
          server_time: SERVER_TIME_S + 30,
          ...(nudge === undefined ? {} : { nudge }),
        }),
      });
      return store;
    }

    it('a directed nudge frame drives the session rate — the correction reaches the consumer', () => {
      const store = nudgedStore({
        drift_ms: -5_000,
        direction: 'behind',
        suggested_rate: 1.1,
        tolerance_ms: 2_000,
        cooldown_ms: 1_000,
      });
      // The rate-correction consumer: the session rate the player rail reads.
      expect(store.currentSession?.playbackRate).toBe(1.1);
      // serverTime (the 4th arg the 3-param bind used to drop) re-stamped the
      // session clock: ms observation → session's unix-seconds field, and
      // lastSync follows the SAME stamp.
      expect(store.currentSession?.serverTime).toBe(SERVER_TIME_S + 30);
      expect(store.currentSession?.lastSync).toBe(new Date((SERVER_TIME_S + 30) * 1000).toISOString());
      // The state arms still apply (the widened bind is additive), and the
      // position stays at the fold's 50: this store's play/pause arms never
      // wrote a position (the ui S290 re-anchor class is NOT this step).
      expect(store.currentSession?.state).toBe('playing');
      expect(store.currentSession?.playbackPosition).toBe(50);
    });

    it('an ordinary group echo carries no nudge — the rate is untouched (absent ≠ zeroed)', () => {
      const store = nudgedStore(undefined);
      // The fold's default rate stands; the clock still re-stamped (the
      // library's serverTimeOrNow guarantees a finite stamp on every sync
      // frame — echo or directed).
      expect(store.currentSession?.playbackRate).toBe(1);
      expect(store.currentSession?.serverTime).toBe(SERVER_TIME_S + 30);
    });

    it('a poisoned nudge rate is dropped at the library decode — the prior rate survives', () => {
      // The library clamps the domain (finite, the server's own 1±0.1 band):
      // 1e9 never materializes as a suggested_rate, so the bind forwards
      // undefined and the envelope's drop-not-clamp law keeps the prior rate.
      const store = nudgedStore({ suggested_rate: 1e9, direction: 'behind' });
      expect(store.currentSession?.playbackRate).toBe(1);
      expect(store.currentSession?.serverTime).toBe(SERVER_TIME_S + 30);
    });

    it('the COMMAND rail does not re-stamp the clock (no observation, no stamp)', () => {
      // Belt for the ui S-ui-player-15 law transposed: play/pause/seek
      // commands carry no serverTimeMs, so the group-fold's clock survives.
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      lastSocket().onmessage?.({
        data: JSON.stringify({
          type: 'syncplay_group_state',
          group: {
            group_id: 'room-1',
            group_name: 'Movie Night',
            member_count: 1,
            members: { member_host: { id: 'member_host', name: 'Host One', is_host: true, joined_at: SERVER_TIME_S } },
            host_id: 'member_host',
            current_media_id: null,
            current_media_duration: 1_000_000,
            playback_position: 50,
            playback_state: 'playing',
            queue: [],
            created_at: SERVER_TIME_S,
            last_activity_at: SERVER_TIME_S,
          },
        }),
      });
      const foldSync = store.currentSession?.lastSync;
      lastSocket().onmessage?.({
        data: JSON.stringify({ type: 'syncplay_playback_pause', member_id: 'member_host', position: 70_000 }),
      });
      expect(store.currentSession?.state).toBe('paused');
      expect(store.currentSession?.serverTime).toBe(SERVER_TIME_S);
      expect(store.currentSession?.lastSync).toBe(foldSync);
    });
  });

  // ── S-tizen-13 (phlix-tizen-015, r2 INFO-3) — the localized wsError arms ──
  describe('localized wsError arms render through the tizen catalog (S-tizen-13)', () => {
    // The en default render stays byte-identical to the retired literals;
    // these belts drive the store arms themselves (the catalog suites pin the
    // table, this pins the behavior reaching the surface).
    function dialedStore() {
      const store = useSyncPlayStore();
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      store.wsError = null; // clean surface, then fire exactly one arm
      return store;
    }

    it('a malformed inbound frame sets the localized parse failure', () => {
      const store = dialedStore();
      lastSocket().onmessage?.({ data: '{not json' });
      expect(store.wsError).toBe('Failed to parse WebSocket message');
      store.disconnectWs();
    });

    it('a frame handler that throws sets the localized frame abort; console stays developer-facing', () => {
      const store = dialedStore();
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const probe = vi.spyOn(SyncPlayClient.prototype, 'handleIncoming').mockImplementation(() => {
        throw new Error('poisoned frame');
      });
      lastSocket().onmessage?.({ data: '{"type":"syncplay_playback_state"}' });
      expect(store.wsError).toBe('Failed to apply WebSocket frame');
      expect(String(errorSpy.mock.calls[0][0])).toContain('Frame handler aborted');
      probe.mockRestore();
      store.disconnectWs();
    });

    it('the socket onerror notice is localized and drops the connected flag', () => {
      const store = dialedStore();
      lastSocket().onerror?.({});
      expect(store.wsError).toBe('WebSocket connection error');
      expect(store.wsConnected).toBe(false);
      store.disconnectWs();
    });

    it('a non-Error dial failure lands the localized connect fallback (Error arm keeps e.message)', () => {
      const store = useSyncPlayStore();
      const original = globalThis.WebSocket;
      class ThrowsNonError extends MockWebSocket {
        constructor() {
          super();
          throw 'plain string dial failure'; // the fallback arm exists for non-Error throws
        }
      }
      globalThis.WebSocket = ThrowsNonError as any;
      try {
        expect(() => store.connectWs('https://api.example.com', 'room-1', 'token-abc')).not.toThrow();
      } finally {
        globalThis.WebSocket = original;
      }
      expect(store.wsError).toBe('Failed to connect WebSocket');
    });
  });

  // ── M-TIZEN-06 (W-min171) — spent ladder waits for the visible window ─────
  describe('M-TIZEN-06 — budget exhaustion re-asks on one hidden→visible edge', () => {
    // The S510 port from src/api/hubRelay.ts: fake timers walk the capped
    // 5-rung ladder at BASE*2^n without burning 31 real seconds; the fake
    // visibility source is the same contract the relay tests drive.
    interface FakeSource {
      visibilityState: string;
      handlers: Array<() => void>;
      addEventListener(type: 'visibilitychange', cb: () => void): void;
      removeEventListener(type: 'visibilitychange', cb: () => void): void;
      fire(state: string): void;
    }
    function fakeVisibility(): FakeSource {
      const src: FakeSource = {
        visibilityState: 'hidden',
        handlers: [],
        addEventListener(_type, cb) {
          src.handlers.push(cb);
        },
        removeEventListener(_type, cb) {
          const i = src.handlers.indexOf(cb);
          if (i >= 0) src.handlers.splice(i, 1);
        },
        fire(state) {
          src.visibilityState = state;
          src.handlers.slice().forEach((h) => h());
        },
      };
      return src;
    }

    function walkToExhaustion(): void {
      // Each close rides one ladder rung; advance exactly that rung's delay.
      for (let rung = 0; rung < 5; rung += 1) {
        lastSocket().onclose?.({ code: 1006 });
        vi.advanceTimersByTime(1000 * 2 ** rung + 1);
      }
      // Rung six: the budget is spent → the wait arms (no socket dialed).
      lastSocket().onclose?.({ code: 1006 });
    }

    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('exhaustion WITHOUT a visibility source keeps the pre-cure terminal give-up byte-identically', () => {
      const store = useSyncPlayStore();
      store.setSyncPlayVisibilitySource(null); // explicit opt-out
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      // @ts-expect-error - setting directly for test
      store.currentRoom = { group_id: 'room-1' };
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', state: 'playing' };
      walkToExhaustion();
      expect(store.wsError).toBe('Failed to reconnect after multiple attempts');
      expect(store.wsReconnecting).toBe(false);
      expect(store.reconnectVisibilityReset).toBe(false);
      store.disconnectWs();
    });

    it('exhaustion WITH a source waits (no dead message, exactly one listener), a visible edge re-dials and disarms', () => {
      const src = fakeVisibility();
      const store = useSyncPlayStore();
      store.setSyncPlayVisibilitySource(src);
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      // @ts-expect-error - setting directly for test
      store.currentRoom = { group_id: 'room-1' };
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', state: 'playing' };
      walkToExhaustion();
      // Five capped rungs were walked; the sixth close ARMS THE WAIT —
      // nothing more may dial while the panel is away.
      const resting = MockWebSocket.instances.length;
      expect(resting).toBe(6); // 1 initial dial + 5 ladder rungs, then stillness

      expect(store.wsError).toBeNull(); // NOT the terminal give-up anymore
      expect(store.wsReconnecting).toBe(false); // the timer walk is over
      expect(store.reconnectVisibilityReset).toBe(true);
      expect(src.handlers).toHaveLength(1); // never double-listens

      // A hidden→hidden (or hidden→prerender) beat must not re-ask:
      src.fire('hidden');
      expect(MockWebSocket.instances.length).toBe(resting);

      // The TV comes back to the foreground: ONE fresh dial, wait released.
      src.fire('visible');
      expect(MockWebSocket.instances.length).toBe(resting + 1);
      expect(MockWebSocket.instances.at(-1)!.url).toBe('wss://api.example.com:8097?room=room-1');
      expect(store.reconnectVisibilityReset).toBe(false);
      expect(src.handlers).toHaveLength(0); // listener paired away
      store.disconnectWs();
    });

    it('a leave or an explicit disconnect releases the armed wait (nothing re-dials behind the user)', () => {
      const src = fakeVisibility();
      const store = useSyncPlayStore();
      store.setSyncPlayVisibilitySource(src);
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      // @ts-expect-error - setting directly for test
      store.currentRoom = { group_id: 'room-1' };
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', state: 'playing' };
      walkToExhaustion();
      expect(src.handlers).toHaveLength(1);
      store.disconnectWs();
      expect(src.handlers).toHaveLength(0);
      const dialed = MockWebSocket.instances.length;
      src.fire('visible');
      expect(MockWebSocket.instances.length).toBe(dialed); // superseded wait is DEAD
    });

    it('a visible edge after the user left the room dials nothing (isInRoom gate)', () => {
      const src = fakeVisibility();
      const store = useSyncPlayStore();
      store.setSyncPlayVisibilitySource(src);
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      // @ts-expect-error - setting directly for test
      store.currentRoom = { group_id: 'room-1' };
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', state: 'playing' };
      walkToExhaustion();
      store.currentSession = null; // left while hidden
      const dialed = MockWebSocket.instances.length;
      src.fire('visible');
      expect(MockWebSocket.instances.length).toBe(dialed);
      store.disconnectWs();
    });
  });

  // ── M-TIZEN-12 — bearer transport TLS gate at the dial boundary ────────────
  // The direct `:8097` lane's sibling of the hub-relay M-TIZEN-06 gate
  // (see this suite's shape in tests/unit/hubRelay.test.ts): same law, same
  // named-error / default-off-hatch / per-attempt-disclosure idiom, deliberately
  // SEPARATE opt-in env so no one unlocks two bearer transports by accident.
  describe('M-TIZEN-12 — the :8097 bearer dial never rides plaintext', () => {
    it('buildWsUrl REFUSES a plaintext base with the named, actionable error', () => {
      // Red-on-parent: the pre-cure builder returned `ws://…` verbatim.
      let caught: unknown;
      try {
        buildWsUrl('http://api.example.test', 'room-1', false);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(SyncPlayInsecureTransportError);
      const message = (caught as Error).message;
      expect((caught as Error).name).toBe('SyncPlayInsecureTransportError');
      expect(message).toContain('wss:// is mandatory');
      expect(message).toContain(SYNCPLAY_INSECURE_DEV_HATCH_ENV); // the escape hatch is NAMED
      expect(message).toContain('http://api.example.test'); // actionable: which origin was refused
      // The former silent-downgrade shape must be UNREACHABLE without the hatch.
    });

    it('refuses a bare ws:// base too — only an https origin is secure', () => {
      expect(() => buildWsUrl('ws://api.example.test', 'room-1', false)).toThrow(
        SyncPlayInsecureTransportError,
      );
    });

    it('an unparsable base still returns the empty bail (the invalid-URL path), not the TLS throw', () => {
      expect(buildWsUrl('not a url', 'room-1', false)).toBe('');
    });

    it('https base → wss:// unchanged (the upward-only law predates the cure and holds)', () => {
      expect(buildWsUrl('https://api.example.test', 'room 1')).toBe(
        'wss://api.example.test:8097?room=room%201',
      );
    });

    it('ships ws:// ONLY through the explicit insecure allowance', () => {
      expect(buildWsUrl('http://api.example.test', 'room-1', true)).toBe(
        'ws://api.example.test:8097?room=room-1',
      );
    });

    it('the allowInsecure default IS the build-env hatch read (unlock → ws:, re-lock → refuse)', () => {
      expect(insecureSyncPlayHatchEnabled()).toBe(false); // hatch unset in the test env
      expect(() => buildWsUrl('http://api.example.test', 'room-1')).toThrow(
        SyncPlayInsecureTransportError,
      );
      vi.stubEnv(SYNCPLAY_INSECURE_DEV_HATCH_ENV, '1');
      expect(insecureSyncPlayHatchEnabled()).toBe(true);
      expect(buildWsUrl('http://api.example.test', 'room-1')).toBe(
        'ws://api.example.test:8097?room=room-1',
      );
      vi.unstubAllEnvs();
      expect(insecureSyncPlayHatchEnabled()).toBe(false);
      expect(() => buildWsUrl('http://api.example.test', 'room-1')).toThrow(
        SyncPlayInsecureTransportError,
      );
    });

    it('any hatch value other than exactly "1" keeps the gate shut (TV_ADMIN convention)', () => {
      vi.stubEnv(SYNCPLAY_INSECURE_DEV_HATCH_ENV, 'true');
      expect(insecureSyncPlayHatchEnabled()).toBe(false);
      expect(() => buildWsUrl('http://api.example.test', 'room-1')).toThrow(
        SyncPlayInsecureTransportError,
      );
      vi.unstubAllEnvs();
    });

    it('connectWs, plaintext base, no hatch: NO socket, loud actionable console, terminal wsError', () => {
      // Red-on-parent: the pre-cure store dialed `ws://` with the bearer JWT.
      const store = useSyncPlayStore();
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      expect(() => store.connectWs('http://api.example.test', 'room-1', 'jwt-token')).not.toThrow();
      // Bearer custody: the refusal precedes the constructor — the JWT never
      // reaches a socket, so nothing is offered, requested, or exposed.
      expect(MockWebSocket.instances).toHaveLength(0);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      const logged = String(errorSpy.mock.calls[0][0]);
      expect(logged).toContain('SyncPlay dial to http://api.example.test refused');
      expect(logged).toContain('wss:// is mandatory');
      expect(logged).toContain(SYNCPLAY_INSECURE_DEV_HATCH_ENV);
      // A POLICY refusal is terminal, not transient: no reconnect state, and
      // the config itself must change (https server URL) before any dial.
      expect(store.wsReconnecting).toBe(false);
      expect(store.wsError).toBe(
        'Secure connection required — SyncPlay needs an https:// server URL',
      );
    });

    it('connectWs through the dev hatch dials ws:// and DISCLOSES on every attempt', () => {
      vi.stubEnv(SYNCPLAY_INSECURE_DEV_HATCH_ENV, '1');
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const errorSpy = vi.spyOn(console, 'error');
      const store = useSyncPlayStore();
      store.connectWs('http://api.example.test', 'room-1', 'jwt-token');
      expect(lastSocket().url).toBe('ws://api.example.test:8097?room=room-1');
      expect(lastSocket().protocols).toEqual(['bearer', 'jwt-token']);
      expect(errorSpy).not.toHaveBeenCalled(); // hatch-on is a disclosure, not a refusal
      store.disconnectWs();
      store.connectWs('http://api.example.test', 'room-1', 'jwt-token'); // re-dial re-discloses
      expect(warnSpy).toHaveBeenCalledTimes(2);
      expect(String(warnSpy.mock.calls[0][0])).toContain('INSECURE DEV HATCH');
      expect(String(warnSpy.mock.calls[0][0])).toContain(SYNCPLAY_INSECURE_DEV_HATCH_ENV);
      store.disconnectWs();
      vi.unstubAllEnvs();
    });

    it('connectWs on an https base stays silent — the default law needs no hatch noise', () => {
      const store = useSyncPlayStore();
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      store.connectWs('https://api.example.test', 'room-1', 'jwt-token');
      expect(lastSocket().url).toBe('wss://api.example.test:8097?room=room-1');
      expect(lastSocket().protocols).toEqual(['bearer', 'jwt-token']);
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
      expect(store.wsError).toBeNull();
      store.disconnectWs();
    });
  });
  // ---- RT-104 (w13-L4, tizen__crossfe#3): the standby black-hole liveness watch ----
  // The ladder arms only from close/error. A TV that sleeps mid-group can hold a
  // nominally-OPEN socket the server stopped talking through: no close event, no
  // frames, frozen room. The cure treats INBOUND SILENCE as the observable: every
  // byte stamps the clock; a hidden→visible edge over a stale stamp force-closes
  // the zombie so the existing, identity-guarded ladder reconnects like normal.
  describe('RT-104 liveness watch', () => {
    function fakeSource() {
      const src = {
        visibilityState: 'hidden' as string,
        handlers: [] as Array<() => void>,
        addEventListener(_t: string, cb: () => void) { src.handlers.push(cb); },
        removeEventListener(_t: string, cb: () => void) {
          const i = src.handlers.indexOf(cb);
          if (i >= 0) src.handlers.splice(i, 1);
        },
        fire(state: string) {
          src.visibilityState = state;
          src.handlers.slice().forEach((h) => h());
        },
      };
      return src;
    }

    function connectAndOpen(store: ReturnType<typeof useSyncPlayStore>) {
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      const socket = lastSocket();
      socket.onopen?.({} as never);
      return socket;
    }

    it('an open stamps the liveness clock', () => {
      const store = useSyncPlayStore();
      store.lastServerFrameAt = 0;
      connectAndOpen(store);
      expect(store.lastServerFrameAt).toBeGreaterThan(0);
      store.disconnectWs();
    });

    it('EVERY inbound frame re-stamps it — malformed bytes included (the link is alive regardless)', () => {
      const store = useSyncPlayStore();
      const socket = connectAndOpen(store);
      store.lastServerFrameAt = 0;
      socket.onmessage?.({ data: '{not json' });
      expect(store.lastServerFrameAt).toBeGreaterThan(0);
      store.disconnectWs();
    });

    it('hidden→visible over an open-but-silent socket force-closes the zombie into the ladder', () => {
      const src = fakeSource();
      const store = useSyncPlayStore();
      store.setSyncPlayVisibilitySource(src);
      const socket = connectAndOpen(store);
      expect(src.handlers.length).toBe(1); // the watch rides this socket from open
      // Backdate: silent far past the threshold, exactly the standby hole.
      store.lastServerFrameAt = Date.now() - 31_000;
      src.fire('hidden');
      expect(socket.close).not.toHaveBeenCalled(); // away is not an edge
      src.fire('visible');
      expect(socket.close).toHaveBeenCalledTimes(1);
      expect((socket.close as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBe(4000);
      store.disconnectWs();
    });

    it('a recently-answered socket survives the return edge untouched', () => {
      const src = fakeSource();
      const store = useSyncPlayStore();
      store.setSyncPlayVisibilitySource(src);
      const socket = connectAndOpen(store);
      store.lastServerFrameAt = Date.now();
      src.fire('hidden');
      src.fire('visible');
      expect(socket.close).not.toHaveBeenCalled();
      store.disconnectWs();
    });

    it('a visible edge with NO live connection closes nothing (the ladder/rejoin lanes own that state)', () => {
      const src = fakeSource();
      const store = useSyncPlayStore();
      store.setSyncPlayVisibilitySource(src);
      connectAndOpen(store);
      store.disconnectWs(); // kills the socket + disarms the watch
      src.fire('hidden');
      src.fire('visible');
      expect(src.handlers).toHaveLength(0); // paired away by disconnect
    });

    it('the watch never double-listens across reconnects and dies with the connection it armed', () => {
      const src = fakeSource();
      const store = useSyncPlayStore();
      store.setSyncPlayVisibilitySource(src);
      const s1 = connectAndOpen(store);
      s1.onclose?.({ code: 1006 }); // honest death: identity guard passes (same raw handle)
      connectAndOpen(store);        // a fresh dial re-arms on the new socket
      expect(src.handlers.length).toBe(1);
      store.disconnectWs();
      expect(src.handlers).toHaveLength(0);
    });

    // ── S-tizen-029 (finding tizen-055): the liveness watch pairs `online`
    // with `visibilitychange` exactly like its hubRelay twin
    // (armHubLivenessWatch, phlix-tizen-012). A TV that never sleeps loses its
    // route to a router reboot with NO visibility transition — the online edge
    // is that hole's only observable. The twin's law holds verbatim: the
    // network event IS the edge, so it runs the same silence check with no
    // hidden→visible bookkeeping.
    it('S-tizen-029 (tizen-055): an online edge under a never-slept panel force-closes the silent zombie; fresh bytes survive it', () => {
      const online = {
        handlers: [] as Array<() => void>,
        addEventListener(_t: string, cb: () => void) { online.handlers.push(cb); },
        removeEventListener(_t: string, cb: () => void) {
          const i = online.handlers.indexOf(cb);
          if (i >= 0) online.handlers.splice(i, 1);
        },
        fire() { online.handlers.slice().forEach((h) => h()); },
      };
      const src = fakeSource();
      src.visibilityState = 'visible'; // the panel never slept — no hidden→visible will come
      const store = useSyncPlayStore();
      store.setSyncPlayVisibilitySource(src);
      store.setSyncPlayOnlineSource(online);
      const socket = connectAndOpen(store);
      expect(online.handlers.length).toBe(1); // the pairing arms at open, like the twin
      online.fire(); // stamp is fresh: a talking link is never killed by an edge
      expect(socket.close).not.toHaveBeenCalled();
      store.lastServerFrameAt = Date.now() - 31_000; // standby black-hole shape
      online.fire();
      expect(socket.close).toHaveBeenCalledTimes(1);
      expect((socket.close as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBe(4000);
      store.disconnectWs();
      expect(src.handlers).toHaveLength(0); // listener-paired law: BOTH edges die with the watch
      expect(online.handlers).toHaveLength(0);
    });

    it('S-tizen-029 (tizen-055): visibility opt-out alone no longer starves the watch — the online edge arms on its own (twin parity)', () => {
      const online = {
        handlers: [] as Array<() => void>,
        addEventListener(_t: string, cb: () => void) { online.handlers.push(cb); },
        removeEventListener(_t: string, cb: () => void) {
          const i = online.handlers.indexOf(cb);
          if (i >= 0) online.handlers.splice(i, 1);
        },
        fire() { online.handlers.slice().forEach((h) => h()); },
      };
      const store = useSyncPlayStore();
      store.setSyncPlayVisibilitySource(null); // explicit opt-out of the visibility half
      store.setSyncPlayOnlineSource(online);   // (the spent-LADDER terminal give-up above is unaffected)
      const socket = connectAndOpen(store);
      expect(online.handlers.length).toBe(1); // at least one source arms the watch — twin law
      store.lastServerFrameAt = Date.now() - 31_000;
      online.fire();
      expect(socket.close).toHaveBeenCalledTimes(1);
      store.disconnectWs();
      expect(online.handlers).toHaveLength(0);
    });
  });

  // ── S-sp-014 (finding phlix-syncplay-014): the §5 ping loop ──────────────────
  //
  // The library ships the pacing law (`startPinger`, SPEC §10.1 single-flight,
  // §10.2 first-round-now); the store's half is to DRIVE it on the right edges:
  // armed at every `ws.onopen` (first dial AND every reconnect rung AND the
  // visible-window re-ask — one arm site, never two that can drift), stopped
  // wherever the live client dies (identity-guarded onclose, disconnectWs).
  // These pins hold the recipe; the cadence law itself is the library's suite
  // to prove. Before this row the TV member never sent a time_ping at all, so
  // the drift estimator starved and S-sp-013's degraded signal could not fire.
  describe('S-sp-014 ping loop', () => {
    /** Dial + fire `onopen` on the newest socket (the RT-104 helper's shape,
     *  re-declared here because that block owns its scope). */
    function connectAndOpen(store: ReturnType<typeof useSyncPlayStore>): MockWebSocket {
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      const socket = lastSocket();
      socket.onopen?.({} as never);
      return socket;
    }

    /** Parsed frame types the socket has carried, in order. */
    function sentTypes(socket: MockWebSocket): string[] {
      return socket.send.mock.calls.map(
        (call) => String((JSON.parse(String(call[0])) as { type: string }).type),
      );
    }

    it('onopen arms the loop: join first, first ping round rides synchronously behind it', () => {
      const store = useSyncPlayStore();
      const socket = connectAndOpen(store);
      // The join must stay the LEADING frame (the arm site follows it — the
      // server has no group to answer a ping about yet), and §10.2 makes the
      // first round immediate: the estimator window starts filling at open.
      expect(sentTypes(socket)).toEqual(['syncplay_group_join', 'syncplay_time_ping']);
      store.disconnectWs();
    });

    it('the loop re-pings on the library cadence while the socket lives', () => {
      vi.useFakeTimers();
      try {
        const store = useSyncPlayStore();
        const socket = connectAndOpen(store);
        socket.send.mockClear();

        vi.advanceTimersByTime(30_000); // PING_INTERVAL_MS
        expect(sentTypes(socket)).toEqual(['syncplay_time_ping']);
        vi.advanceTimersByTime(30_000);
        expect(sentTypes(socket)).toEqual(['syncplay_time_ping', 'syncplay_time_ping']);
        store.disconnectWs();
      } finally {
        vi.useRealTimers();
      }
    });

    it('a reconnect rung re-arms: the dead socket stops pinging, the rung socket pings on its own open', () => {
      vi.useFakeTimers();
      try {
        const store = useSyncPlayStore();
        const first = connectAndOpen(store);
        // isInRoom law (shared with the ladder tests): the rung only arms
        // while the store still holds the room.
        // @ts-expect-error - setting directly for test
        store.currentRoom = { group_id: 'room-1' };
        // @ts-expect-error - setting directly for test
        store.currentSession = { id: 'session-1', state: 'playing' };
        first.onclose?.({ code: 1006 }); // honest death: onclose stops the loop
        first.send.mockClear();

        vi.advanceTimersByTime(2_000); // rung one (≤1000ms with jitter) dials
        const reconnected = lastSocket();
        expect(reconnected).not.toBe(first);
        expect(sentTypes(first)).toEqual([]); // the retired loop never ticks

        reconnected.onopen?.({} as never); // post-reconnect arm, same site
        expect(sentTypes(reconnected)).toEqual(['syncplay_group_join', 'syncplay_time_ping']);
        store.disconnectWs();
      } finally {
        vi.useRealTimers();
      }
    });

    it('disconnectWs CANCELS the loop — no ticks after an explicit leave', () => {
      vi.useFakeTimers();
      try {
        const store = useSyncPlayStore();
        const socket = connectAndOpen(store);
        store.disconnectWs();
        socket.send.mockClear();

        vi.advanceTimersByTime(120_000);
        expect(socket.send).not.toHaveBeenCalled(); // cancelled, not merely inert
      } finally {
        vi.useRealTimers();
      }
    });

    it('a room switch stops the old loop: the retired client socket never pings again', () => {
      vi.useFakeTimers();
      try {
        const store = useSyncPlayStore();
        const old = connectAndOpen(store);
        // Join room-2 while room-1's socket is OPEN: connectWs retires the old
        // handle through disconnectWs — detached handlers mean no close event
        // will ever stop the old loop from here, so the retire path must.
        store.connectWs('https://api.example.com', 'room-2', 'token-abc');
        old.send.mockClear();

        vi.advanceTimersByTime(120_000);
        expect(old.send).not.toHaveBeenCalled();
        store.disconnectWs();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  // ── S-tizen-08 / phlix-tizen-008 — the online edge of the spent-ladder wait ──
  // The store half of the relay-side cure: a router restart that never sleeps
  // the panel loses the socket WITHOUT a visibilitychange. The same single
  // listener wait must also discharge on the network-recovery ('online') edge,
  // gated on the page still reporting 'visible' (the TV being away keeps the
  // old restraint: re-asking for nobody is background hammering).
  describe('phlix-tizen-008 — the spent-ladder wait also discharges on the online edge', () => {
    function fakeVisibility() {
      const src = {
        visibilityState: 'hidden' as string,
        handlers: [] as Array<() => void>,
        addEventListener(_t: 'visibilitychange', cb: () => void) { src.handlers.push(cb); },
        removeEventListener(_t: 'visibilitychange', cb: () => void) {
          const i = src.handlers.indexOf(cb);
          if (i >= 0) src.handlers.splice(i, 1);
        },
        fire(state: string) {
          src.visibilityState = state;
          src.handlers.slice().forEach((h) => h());
        },
      };
      return src;
    }
    function fakeOnline() {
      const src = {
        handlers: [] as Array<() => void>,
        addEventListener(_t: 'online', cb: () => void) { src.handlers.push(cb); },
        removeEventListener(_t: 'online', cb: () => void) {
          const i = src.handlers.indexOf(cb);
          if (i >= 0) src.handlers.splice(i, 1);
        },
        fire() {
          src.handlers.slice().forEach((h) => h());
        },
      };
      return src;
    }
    function walkToExhaustion(): void {
      for (let rung = 0; rung < 5; rung += 1) {
        lastSocket().onclose?.({ code: 1006 });
        vi.advanceTimersByTime(1000 * 2 ** rung + 1);
      }
      lastSocket().onclose?.({ code: 1006 });
    }

    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      const store = useSyncPlayStore();
      store.setSyncPlayVisibilitySource(undefined); // seams are module-level — never leak
      store.setSyncPlayOnlineSource(undefined);
      vi.useRealTimers();
    });

    function enterRoom(store: ReturnType<typeof useSyncPlayStore>): void {
      store.connectWs('https://api.example.com', 'room-1', 'token-abc');
      // @ts-expect-error - setting directly for test
      store.currentRoom = { group_id: 'room-1' };
      // @ts-expect-error - setting directly for test
      store.currentSession = { id: 'session-1', state: 'playing' };
    }

    it('exhaustion arms BOTH edges once; an online event in the foreground re-dials exactly once', () => {
      const src = fakeVisibility();
      src.visibilityState = 'visible'; // the panel never slept — no visibilitychange will fire
      const online = fakeOnline();
      const store = useSyncPlayStore();
      store.setSyncPlayVisibilitySource(src);
      store.setSyncPlayOnlineSource(online);
      enterRoom(store);
      walkToExhaustion();
      const resting = MockWebSocket.instances.length;
      expect(resting).toBe(6);
      expect(store.wsError).toBeNull(); // waiting, not the terminal give-up
      expect(src.handlers).toHaveLength(1);
      expect(online.handlers).toHaveLength(1); // phlix-tizen-008: the network edge rides the same wait
      online.fire();
      expect(MockWebSocket.instances.length).toBe(resting + 1); // ONE fresh dial
      expect(MockWebSocket.instances.at(-1)!.url).toBe('wss://api.example.com:8097?room=room-1');
      expect(store.reconnectVisibilityReset).toBe(false);
      expect(src.handlers).toHaveLength(0); // both edges discharged together
      expect(online.handlers).toHaveLength(0);
      store.disconnectWs();
    });

    it('an online edge while the panel is hidden keeps waiting; the visible edge still re-dials', () => {
      const src = fakeVisibility();
      const online = fakeOnline();
      const store = useSyncPlayStore();
      store.setSyncPlayVisibilitySource(src);
      store.setSyncPlayOnlineSource(online);
      enterRoom(store);
      walkToExhaustion();
      const resting = MockWebSocket.instances.length;
      online.fire(); // network is back but nobody is watching the screen
      expect(MockWebSocket.instances.length).toBe(resting); // the visible-edge gate holds
      expect(src.handlers).toHaveLength(1);
      expect(online.handlers).toHaveLength(1); // still one listener per edge
      src.fire('visible'); // the panel finally wakes
      expect(MockWebSocket.instances.length).toBe(resting + 1);
      expect(src.handlers).toHaveLength(0);
      expect(online.handlers).toHaveLength(0);
      store.disconnectWs();
    });

    it('visibilitySource:null stays the TERMINAL give-up even with an online source present (null keeps priority)', () => {
      const online = fakeOnline();
      const store = useSyncPlayStore();
      store.setSyncPlayVisibilitySource(null); // explicit opt-out
      store.setSyncPlayOnlineSource(online);
      enterRoom(store);
      walkToExhaustion();
      expect(store.wsError).toBe('Failed to reconnect after multiple attempts');
      expect(store.wsReconnecting).toBe(false);
      expect(store.reconnectVisibilityReset).toBe(false);
      expect(online.handlers).toHaveLength(0); // the terminal branch runs before any online arming
      store.disconnectWs();
    });

    it('disconnectWs releases BOTH armed edge listeners', () => {
      const src = fakeVisibility();
      const online = fakeOnline();
      const store = useSyncPlayStore();
      store.setSyncPlayVisibilitySource(src);
      store.setSyncPlayOnlineSource(online);
      enterRoom(store);
      walkToExhaustion();
      expect(src.handlers).toHaveLength(1);
      expect(online.handlers).toHaveLength(1);
      store.disconnectWs();
      expect(src.handlers).toHaveLength(0);
      expect(online.handlers).toHaveLength(0);
    });
  });
});

/**
 * S-tizen-12 / phlix-tizen-016 — the dormant-store census.
 *
 * The store's module header adjudicates that production consumes exactly the
 * pending-play-media seams (applyPendingPlayMedia via src/main.ts; the
 * pendingPlayMedia/consumePendingPlayMedia pair via src/syncplayDispatch.ts)
 * and NOTHING else. These pins hold that claim mechanically: re-activating a
 * dormant seam without re-adjudicating the header (plus the
 * docs/ui-port-divergence.md re-pin duty) reddens the walk here.
 */
describe('dormant-store adjudication (phlix-tizen-016)', () => {
  const SRC = resolve(__dirname, '..', '..', 'src');

  function walk(dir: string): string[] {
    const found: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        found.push(...walk(full));
      } else if (/\.(ts|vue|js)$/.test(entry.name)) {
        found.push(full);
      }
    }
    return found;
  }

  function relPosix(file: string): string {
    return relative(resolve(SRC, '..'), file).split(sep).join('/');
  }

  it('the module header carries the loud dormancy adjudication', () => {
    const source = readFileSync(join(SRC, 'stores', 'useSyncPlayStore.ts'), 'utf8');
    expect(source).toContain('phlix-tizen-016');
    expect(source).toContain('DORMANT EXCEPT ITS LIVE SUBSET');
    // The two live seams are named in the annotation itself — the census
    // below and the prose cannot silently drift apart.
    expect(source).toContain('applyPendingPlayMedia');
    expect(source).toContain('consumePendingPlayMedia');
  });

  it('no src file outside the store itself calls a dormant seam', () => {
    const dormant =
      /\.(connectWs|disconnectWs|sendCommand|joinRoom|createAndJoinRoom|leaveRoom|onRemoteCommand|refreshState|refreshMembers|fetchPublicRooms)\s*\(/;
    const files = walk(SRC).filter((f) => relPosix(f) !== 'src/stores/useSyncPlayStore.ts');
    // Sanity: the walk actually found the production tree (a path blunder
    // would make the census vacuously green).
    expect(files.length).toBeGreaterThan(20);
    for (const file of files) {
      expect(
        dormant.test(readFileSync(file, 'utf8')),
        `${relPosix(file)} calls a dormant store seam without re-adjudicating the header`,
      ).toBe(false);
    }
  });

  it('only src/main.ts imports the store, and the live seams match the annotation', () => {
    const importers = walk(SRC)
      .filter(
        (f) =>
          relPosix(f) !== 'src/stores/useSyncPlayStore.ts' &&
          /from\s+['"][^'"]*stores\/useSyncPlayStore['"]/.test(readFileSync(f, 'utf8')),
      )
      .map(relPosix);
    expect(importers).toEqual(['src/main.ts']);
    const main = readFileSync(join(SRC, 'main.ts'), 'utf8');
    expect(main).toContain('applyPendingPlayMedia(');
    expect(main).toContain('wirePendingPlayMediaDispatcher(');
    const dispatch = readFileSync(join(SRC, 'syncplayDispatch.ts'), 'utf8');
    expect(dispatch).toContain('pendingPlayMedia');
    expect(dispatch).toContain('consumePendingPlayMedia');
  });
});

// ── S-tizen-017 (findings phlix-tizen-051/052) — shared typed-env probes ────

describe('S-tizen-017 — the store reads the ONE shared env helper', () => {
  const source = readFileSync(join(resolve(__dirname, '..', '..', 'src'), 'stores', 'useSyncPlayStore.ts'), 'utf8');

  it('the store carries ZERO double-hop casts', () => {
    expect(source.match(/ as unknown as /g) ?? []).toEqual([]);
  });

  it('both resolvers delegate to the shared probes (no local typeof+cast fork)', () => {
    expect(source).toContain("from '../envProbes'");
    expect(source).toContain('return probeVisibilityDocument();');
    expect(source).toContain('return probeOnlineWindow();');
    expect(source).not.toMatch(/typeof document !== 'undefined'\s*\?\s*\(document/);
    expect(source).not.toMatch(/typeof window !== 'undefined' \? \(window/);
  });
});

// ── S-tizen-019 (finding tizen-024) — the REST boundary keeps its law ───────

describe('S-tizen-019 — the SyncPlay REST boundary stays parse+validated', () => {
  const rawSource = readFileSync(
    join(resolve(__dirname, '..', '..', 'src'), 'stores', 'useSyncPlayStore.ts'),
    'utf8',
  );
  // Code only — the cure's docblocks quote the retired shapes to name them
  // (routeManifest.gate's commentStripped idiom, same reason).
  const source = rawSource
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

  it('the three retired typed lies never come back', () => {
    // Empty-body fabrication, unchecked parse assertion, and the header
    // downcast — each was a `Promise<T>` answer built on an `as` claim.
    expect(source).not.toMatch(/\{\}\s+as\s+T/);
    expect(source).not.toMatch(/JSON\.parse\([^)]*\)\s+as\s+T/);
    expect(source).not.toMatch(/options\.headers\s+as\s+Record/);
  });

  it('request hands back the validated record, not a generic assertion', () => {
    expect(rawSource).toContain('Promise<Record<string, unknown> | null>');
    expect(rawSource).toContain('function readRawGroup(');
    expect(rawSource).toContain('function readGroupEnvelope(');
  });

  it('the protocol failure keeps its own named class (the S-tizen-037 doctrine)', () => {
    expect(rawSource).toContain("this.name = 'SyncPlayProtocolError'");
  });
});
