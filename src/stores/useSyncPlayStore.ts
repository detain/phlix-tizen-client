/**
 * SyncPlay collaborative playback state management with WebSocket support.
 *
 * Manages the current SyncPlay group session, member list, playback
 * synchronization state, and real-time WebSocket communication for the local user.
 *
 * ── DORMANT EXCEPT ITS LIVE SUBSET ──────────────────────────────────────────
 * Adjudication phlix-tizen-016, 2026-12-03 (S-tizen-12). Production consumes
 * exactly TWO seams of this store:
 *
 *   1. applyPendingPlayMedia() — src/main.ts `wireHubRelayConsumer` (the
 *      hub-relay `pending_command` consumer, S298 era);
 *   2. pendingPlayMedia / consumePendingPlayMedia — src/syncplayDispatch.ts
 *      (the structural `PendingPlayMediaStore` seam the dispatcher polls).
 *
 * Everything else — the five REST room routes (createAndJoinRoom/joinRoom/
 * leaveRoom/refreshState/refreshMembers/fetchPublicRooms), the DIRECT
 * room-socket lane (connectWs/disconnectWs/sendCommand/onRemoteCommand) and
 * the room/member listing state — has ZERO callers anywhere in src/. The
 * grep census is pinned by tests/unit/useSyncPlayStore.test.ts (describe
 * 'dormant-store adjudication (phlix-tizen-016)'). The SHIPPED watch-party
 * surface is the vendored @phlix/ui SyncPlayModal; this store's own
 * wsError/wsReconnecting state never reaches the user.
 *
 * The dormant half is KEPT IN REPO by the adjudication: it is the tested,
 * contract-shaped reference for the direct :8097 lane (the S293 unit law,
 * the bearer-carrier flip, the M-TIZEN-06/07/12 transport and visibility
 * hardening all live here). But it is NOT a live code path. REACTIVATING
 * any dormant seam requires re-adjudication plus the
 * docs/ui-port-divergence.md re-pin duty — do not read "the store has it"
 * as "the widget does it".
 * ────────────────────────────────────────────────────────────────────────────
 *
 * This store re-implements the @phlix/ui #v1.1.0 SyncPlay surface locally:
 * `@phlix/ui` does not export its player-side SyncPlay API (`getSyncPlayApi`,
 * `openSyncPlayConnection`, `sendSyncPlayCommand` are internal to the package),
 * so the REST client and the WebSocket layer live here, typed against
 * `@phlix/contracts` v0.5.7 (S415 type truth: `SyncPlayGroup` IS the
 * `GroupState::getState()` emission with a DICT `members`, the list-row
 * vocabulary lives on `SyncPlayGroupListItem`, and the five REST envelopes
 * are declared) and framed by `@phlix/syncplay` v0.1.11 (wire-token set measured identical across v0.1.10 to v0.1.11; rider re-pin 2026-12-16).
 *
 * Pin-cite currency (review tizen Minor-1, 2026-11-04): both cites above
 * advanced from the #v0.5.4/#v0.1.6 stamps of the prior leg with the
 * 2026-11-03 phase-3 cascade — comment-only, no behavior. The facts were
 * re-verified at the new pins, not copied: #v0.5.5 is additive over #v0.5.4
 * (a registry-only `common.not_found` mint — zero movement in the SyncPlay
 * vocabulary this store consumes, and no registry fixture in this tree),
 * and #v0.1.7 changes nothing on the wire over #v0.1.6 (`messages.ts`
 * byte-unchanged, `serializeMessage` zero-diff upstream; the leg's delta is
 * decode-side `UnknownFrame` honesty plus send-return observability, none of
 * it read through the rails below), and the #v0.5.6 cite is the 2026-11-04
 * wave-5 re-pin leg: #v0.5.6 carries the registry bytes UNCHANGED over
 * #v0.5.5 (`dist/error-codes.json` md5 `5d1783a7…`, 205 codes, cmp-proven equal
 * to the installed #v0.5.5 copy) — the tag delta is errors.ts doc-cite
 * re-anchors plus server route-manifest regen #36 (three new server-side
 * routes, zero removals), none of it inside the five REST envelopes or the
 * group/member vocabulary this store consumes (re-verified at the new pin,
 * not copied). The DEP-WAVE-1216 leg (2026-12-16) advanced the syncplay cite once more,
 * #v0.1.8 → #v0.1.10 — the ratified hoist divergence retired, ui's edge deduping to the
 * single root copy; the MessageType vocabulary re-verified byte-identical across that
 * span, not copied. Historically-scoped cites in this file
 * and its test (the S415 `retired in contracts v0.4.6` note, the
 * v0.1.2/v0.1.4 fold history) stay verbatim per the changelog law.
 * The 2026-11-09 #v0.99.25 re-vendor leg advanced this store to #v0.5.7 —
 * NOT a registry-only move: the LW-065/LW-069 type-truth pass changed two
 * surfaces this file's neighborhood touches (`ProfileStreamLimit` snake_case
 * + `{ stream_limits }` envelope — cured in ParentalControlsPage.vue the same
 * wave; `SubtitleTrack.delivery` — golden vectors rotated in
 * tests/unit/TrackWireShape.test.ts). That wave's ground also shifted under
 * the M8 ladder seam via the ui CU-078 token-store contract — see the dated
 * note on liveAccessTokenForReconnect.
 *
 * The 2026-11-11 dependency wave advanced #v0.1.7 to #v0.1.8 — again NOT a
 * wire move: the `messages.ts` delta across that leg is comment-only and the
 * `syncplay_*` literals plus the `PlaybackCommand` shape were re-verified
 * identical at the new pin, not copied. The leg's delta is client-side
 * discipline inside the vendored library — the LW-044 grouped-delivery law
 * refuses seek/playback commands before a `syncplay_group_state` was folded
 * (LW-042 clamps the folded position to the duration ceiling, LW-041 refuses
 * non-string ids) — none of it moves the five REST envelopes or the rails
 * below, but it did force the socket-boundary fixtures to arm through the
 * protocol seam (see M-TIZEN-27 in tests/unit/useSyncPlayStore.test.ts).
 *
 * The 2026-11-20 #v1.0.3 and 2026-12-12 #v1.1.0 vendored-ui re-vendor legs re-stamped this file's
 * ui-era cites from v0.99.0 (review phlix-tizen-044) — re-verified at the
 * new pin, not copied: `getSyncPlayApi` / `openSyncPlayConnection` /
 * `sendSyncPlayCommand` remain internal at #v1.1.0 — absent from the export
 * lists of both public entries (`dist/phlix-ui.js`, `dist/player.js`), named
 * only by the submodule declaration `dist/api/syncplay.d.ts`, which has no
 * runtime module behind it — so this local REST + WebSocket re-implementation
 * stays the only client-reachable surface. The historically-scoped
 * "v0.99.0 removed `sendCommand`" notes stay verbatim: a dated removal is
 * history, not a current-pin claim.
 *
 * Port ledger (M-TIZEN-08): this file is one of the sealed-ui local ports —
 * mirror-lag duties and the re-pin law live in `docs/ui-port-divergence.md`.
 *
 * Wire contract (authority: phlix-syncplay/SPEC.md):
 *   - HTTP surface is exactly five routes under `/api/v1/syncplay/groups`
 *     (list / create / get / join / leave). There is no `/rooms`, no
 *     `/sessions/{id}/command` and no `/members` route (S276) — the group IS
 *     the session, and members ride inside the group state.
 *   - Playback transport is the WebSocket on `:8097` (`syncplay_*` frames).
 *     The handshake JWT rides the bearer subprotocol carrier
 *     (`new WebSocket(url, ['bearer', token])`), never a URL query param
 *     (estate policy WEBSOCKET_URL_QUERY_REFUSED; server phlix-server
 *     424c14d0 — see `buildWsUrl` for the full law). That carrier makes the
 *     dial a credential-bearing transport, so it is also TLS-mandatory
 *     (`wss://`, review tizen__secnet M-TIZEN-12, the `src/api/hubRelay.ts`
 *     M-TIZEN-06 law transposed — see `buildWsUrl` below).
 *   - All field names are snake_case; positions/durations are MILLISECONDS
 *     (SPEC.md:91). The store applies wire positions verbatim as NUMBERS on
 *     receive and on state adoption (S293: no unit rescaling on the receive
 *     side); only the `sendCommand` position input is SECONDS, converted to ms
 *     at the send boundary. M-TIZEN-27 added the COMMAND-rail finite/non-
 *     negative guard on top (poisoned positions are DROPPED, never coerced to
 *     a seek) — that is input validation, not rescaling: S293 still holds.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

import { defineStore } from 'pinia';
import { ref, computed, toRaw } from 'vue';
import { LocalStorageTokenStore } from '@phlix/ui';
import type {
  SyncPlayGroup,
  SyncPlayGroupListItem,
  SyncPlayMembersDict,
  SyncPlayQueueItem,
  SyncPlayRole,
  SyncPlayPermission,
} from '@phlix/contracts';
import { SyncPlayClient, serializeMessage, startPinger, PING_INTERVAL_MS } from '@phlix/syncplay';
import type { PingerHandle } from '@phlix/syncplay';
import { jitteredReconnectDelayMs } from '../api/hubRelay';
import type { PendingPlayMediaCommand, HubRelayVisibilitySource, HubRelayOnlineSource } from '../api/hubRelay';
import { syncPlayPortOverride } from '../endpointOverrides';
import { probeOnlineWindow, probeVisibilityDocument } from '../envProbes';
import { tTizen } from '../i18n/tizen';

// ---- Types -----------------------------------------------------------------

/**
 * One member as the STORE views them: a local (camelCase) presentation of a
 * contracts {@link SyncPlayMember} — the server wire carries only
 * `{id, name, is_host, joined_at}` inside the group-state `members` dict;
 * `profileId` has no server field (0), membership IS presence so `isOnline`
 * is always `true` for a returned member, `role` is derived from `is_host`,
 * and `lastSeen` is derived from `joined_at`.
 *
 * S415 note: this shape used to be typed by the contracts `SyncPlayUser`,
 * which the server never emitted and which has been retired from
 * `@phlix/contracts` — the view is now declared here, honestly, as the
 * local derivation it always was.
 */
export interface LocalSyncPlayMember {
  id: string;
  name: string;
  profileId: number;
  role: SyncPlayRole;
  isOnline: boolean;
  lastSeen: string; // ISO 8601
}

/**
 * The store's session shape — a LOCAL view derived from the group state (the
 * server has no separate session entity: the GROUP is the session). Carries
 * the wire's `current_media_id` as `currentMediaId` (S298).
 *
 * Produced by {@link groupToSession} from the server's `current_media_id`
 * (the group state emits it — the field is NOT pinned null), and written
 * into the live session by {@link applyPendingPlayMedia} (the paired caller —
 * the hub-relay consumer's "Alexa, play X" command carries the media id).
 * The load-a-new-title dispatch point (`src/syncplayDispatch.ts`) consumes
 * the command's own `mediaId` — exactly like the ui's Player.vue — so the
 * session field stays a faithful wire carry + live-session signal for future
 * session UI, never the load path's input.
 *
 * S415 note: this used to extend the contracts `SyncPlaySession`, a ghost
 * type the server never emitted (retired in contracts v0.4.6). The camelCase
 * session vocabulary is the store's own model, and now says so in its types.
 */
export interface LocalSyncPlaySession {
  /** The group id — the group IS the session. */
  id: string;
  roomId: string;
  serverId: string;
  createdBy: string; // host member id
  createdAt: string; // ISO 8601
  state: 'waiting' | 'playing' | 'paused' | 'ended';
  /** Media item id the group is (or last was) playing — `null` when none. */
  currentMediaId: string | null;
  playbackPosition: number; // ms — the wire unit (S293)
  playbackRate: number;
  serverTime: number; // unix seconds
  lastSync: string; // ISO 8601
  activeUsers: LocalSyncPlayMember[];
  roles: Record<string, SyncPlayRole>;
  permissions: Record<string, SyncPlayPermission[]>;
}

/**
 * Input for creating a new SyncPlay group.
 *
 * Forwarded verbatim to POST /api/v1/syncplay/groups; the server reads only
 * `name` (plus `password`/`memberId`/`memberName` when supplied). `description`
 * and `isPublic` have NO server counterpart (S285) — kept because they are part
 * of the form model, but discarded on arrival.
 */
interface CreateRoomInput {
  name: string;
  description?: string;
  isPublic: boolean;
}

/**
 * One group as the server actually puts it on the wire — `GroupState::getState()`
 * verbatim (snake_case, `members` as a DICTIONARY keyed by member id) plus the
 * reduced listing shape (`id`/`name`, no `members`). Every field is optional
 * because the two shapes overlap only partially.
 *
 * There is no `session` envelope and no camelCase anywhere in the SyncPlay REST
 * contract; the raw shape is named honestly here and mapped by
 * {@link groupToSession}. Since S-tizen-019 (finding tizen-024) a value of
 * this view can ONLY come from {@link readRawGroup} — each field is admitted
 * under its declared type at the parse boundary, never asserted by an `as`.
 */
interface RawSyncPlayGroup {
  group_id?: string;
  group_name?: string;
  /** Listing rows use the short spelling. */
  id?: string;
  name?: string;
  member_count?: number;
  /** Dict keyed by member id from `getState()`; `[]` from the raw-snapshot fallback. */
  members?: Record<string, RawSyncPlayMember> | RawSyncPlayMember[];
  host_id?: string | null;
  has_password?: boolean;
  current_media_id?: string | null;
  /** Listing rows spell it `current_media` (contracts `SyncPlayGroupListItem`). */
  current_media?: string | null;
  current_media_duration?: number | null;
  playback_position?: number;
  /** `playing` | `paused` | `buffering` | `stopped` (GroupState::STATE_*). */
  playback_state?: string;
  is_playing?: boolean;
  queue?: unknown[];
  /** Unix seconds. */
  created_at?: number;
  /** Unix seconds. */
  last_activity_at?: number;
}

/** One member inside {@link RawSyncPlayGroup.members}. */
interface RawSyncPlayMember {
  id?: string;
  name?: string;
  is_host?: boolean;
  /** Unix seconds. */
  joined_at?: number;
}

// S-tizen-019 (finding tizen-024): the `{ group }` / `{ groups }` envelope
// interfaces are GONE. They declared an UNVALIDATED `group?` the client then
// `as`-cast out of JSON.parse — the typed lie the boundary now refuses. Every
// answer is admitted through `readGroupEnvelope` / `readRawGroup` below, which
// validate before any typed view exists.

/**
 * Both views of the group a join returned: the room (identity, name, host) and
 * the session (playback state, members). The join response is `{ group }` and
 * that group is the FULL `GroupState::getState()` payload, so it answers both.
 */
interface JoinedGroup {
  room: SyncPlayGroup;
  session: LocalSyncPlaySession;
}

/** Playback command verbs the store sends and receives. */
type PlaybackCommandType = 'play' | 'pause' | 'seek' | 'sync';

/**
 * A remote playback command as carried over the WebSocket. The wire frames
 * carry no `issued_by`/`issued_at` — the server derives the member identity
 * from the authenticated connection (SPEC.md §4).
 *
 * S415 note: this used to be a `Pick` of the contracts
 * `SyncPlayPlaybackCommand`, a ghost type the server never emitted (retired
 * in contracts v0.4.6). The command verbs are the store's own transport
 * vocabulary, and now declare it.
 */
type RemotePlaybackCommand = {
  type: PlaybackCommandType;
  /** Milliseconds — the wire unit; applied verbatim on receive (S293). */
  position?: number;
  rate?: number;
  /**
   * The sync-return leg's server clock observation, EPOCH MILLISECONDS
   * (library-normalized per carrier — syncplay-003 / S-sp-003: the arg the
   * 3-param `onPlaybackSync` bind used to drop). Stamped ONLY by the sync
   * rail; the command arms keep it absent (an observation nobody made must
   * not re-stamp the clock — the ui S-ui-player-15 law). The play/pause
   * arms re-stamp `serverTime`/`lastSync` from it, guarded.
   */
  serverTimeMs?: number;
};

// ---- Normalization (wire group → @phlix/contracts types) -------------------

/** Coerce an unknown to a finite number, else `fallback`. */
function num(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return fallback;
}

/**
 * S-tizen-019 (finding tizen-024) — the ONE honest narrowing from `unknown`
 * to a readable wire record: the runtime typeof gate does the admitting and
 * the inner `as` only names what the gate already proved (the
 * `quickConnectClient.ts` asRecord idiom). Everything the REST boundary and
 * the normalization helpers read off the wire passes through here (or a
 * direct typeof check), so no `JSON.parse(…) as T`-style unguarded claim
 * survives anywhere on this path.
 */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/**
 * M-TIZEN-27 (review tizen__secnet MINOR-6): the command-position guard.
 * Group-state rails already coerce through num(); the COMMAND rail is the
 * last unprotected mile — a hostile group member (or a compromised server
 * rebroadcast) must not be able to drive the TV player to NaN/absurd seeks.
 * A missing position stays missing (undefined — the consumer treats it as
 * "no position in this command"); a NON-FINITE or NEGATIVE one is DROPPED
 * (not zeroed — seeking to 0 would silently restart the movie, a worse lie
 * than ignoring a poisoned field).
 */
function optFiniteMs(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  const n = num(value, Number.NaN);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** Plausible remote playback-rate envelope (M-TIZEN-40). The server's own
 * vocabulary never needs more: `syncplay_playback_sync` nudges carry
 * `suggested_rate = 1 ± 0.1` (SPEC.md, GroupState::NUDGE_RATE_STEP). The
 * bounds are generous UX (quarter-creep to 4× skip-read) and far from the
 * browser's hard [0.0625, 16] IndexSizeError walls. */
const RATE_ENVELOPE_MIN = 0.25;
const RATE_ENVELOPE_MAX = 4;

/**
 * M-TIZEN-40 (review tizen__secnet MINOR-6, rate arm): the command-rate
 * guard, same drop-not-clamp doctrine as {@link optFiniteMs} — a poisoned
 * rate is IGNORED (the previous rate survives) rather than rescaled, because
 * silently altering a clean value is the worse lie.
 *
 * Wire truth at this pin (@phlix/syncplay v0.1.11 — cites advanced from #v0.1.8 via #v0.1.10
 * with the 2026-12-16 DEP-WAVE-1216 leg (hoist collapse; MessageType enum diff
 * measured empty across the span), itself from #v0.1.7 with the 2026-11-11
 * dependency wave, and that from the #v0.1.6 cite the 2026-11-03 cascade
 * carried; the shape below re-verified identical at this leg): the COMMAND
 * rail is rate-free — `PlaybackCommand` is {type, position, serverTime} and
 * no nudge rides it. The SYNC rail is not: `onPlaybackSync` fires the
 * documented five args (memberId, position, isPlaying, serverTime, nudge) and
 * since S-sp-003 the bind below forwards serverTime plus
 * `nudge.suggested_rate`, so the server's directed correction reaches the
 * application arms here. The old text of this docblock claimed the sync
 * handler "surfaces only (memberId, position, isPlaying)" — that described
 * the collapsing 3-param BIND, not the library, and the no-rate excuse
 * belongs to the hub-relay `:8804` carrier alone (phlix-hub produces zero
 * nudge frames, SPEC §8.4). This store's room socket is the DIRECT `:8097`
 * lane — the one carrier that unicasts nudges (finding syncplay-003). The
 * guard protects the store's PUBLIC seam (`onRemoteCommand` is exported)
 * against callers that pass a rate, and re-validates the forwarded nudge
 * rate at application — the source pin in tests/unit/useSyncPlayStore.test.ts
 * holds the COMMAND rail's rate-free shape and the SYNC rail's forwarding
 * bind, so either moving without a deliberate look turns that pin red.
 */
function optFiniteRate(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  const n = num(value, Number.NaN);
  return Number.isFinite(n) && n >= RATE_ENVELOPE_MIN && n <= RATE_ENVELOPE_MAX ? n : undefined;
}

/** Unix SECONDS (the server's unit) → ISO 8601.
 * m5 (review tizen__exploiter): num() admits ANY finite number, and Date's
 * domain is ±8.64e15 MILLISECONDS — a JSON `1e21` in created_at/last_activity_at/
 * joined_at used to throw RangeError mid-applyGroupState, aborting the whole
 * frame under the file's hostile-producer trust model. An out-of-domain epoch
 * (|s| > 1e11 ≈ year 5138) takes the SAME honest path as an absent one. */
const MAX_PLAUSIBLE_EPOCH_SECONDS = 1e11;
function isoFromUnixSeconds(seconds: unknown): string {
  const s = num(seconds, 0);
  const stamp = s > 0 && s <= MAX_PLAUSIBLE_EPOCH_SECONDS ? s : Date.now() / 1000;
  return new Date(stamp * 1000).toISOString();
}

/**
 * Session-clock re-stamp from the sync-return leg's server observation
 * (syncplay-003 / S-sp-003). The library guarantees a finite ms number here
 * (`serverTimeOrNow` — a stamped frame carries the server's own clock, an
 * unstamped one falls back to the synchronized time), but the public-seam
 * doctrine re-validates: NON-FINITE, NEGATIVE or out-of-Date-domain (the
 * same |s| > 1e11 plausibility window {@link isoFromUnixSeconds} enforces)
 * stamps are DROPPED — the prior clock survives, never a poisoned re-stamp.
 * The session's `serverTime` speaks unix SECONDS (the wire's unit at the
 * group-state rail), so the ms observation is converted once, here.
 */
function serverClockFields(serverTimeMs: number | undefined): Partial<LocalSyncPlaySession> {
  if (serverTimeMs === undefined) return {};
  const ms = num(serverTimeMs, Number.NaN);
  if (!Number.isFinite(ms) || ms < 0 || ms > MAX_PLAUSIBLE_EPOCH_SECONDS * 1000) return {};
  const seconds = ms / 1000;
  return { serverTime: seconds, lastSync: isoFromUnixSeconds(seconds) };
}

/** The group id under either spelling (`group_id` from state, `id` from a listing row). */
function groupId(raw: RawSyncPlayGroup): string {
  return raw.group_id ?? raw.id ?? '';
}

/**
 * Normalize the server's `members` — a dict keyed by member id from
 * `GroupState::getState()`, or `[]` from the raw-snapshot fallback — into the
 * store's `LocalSyncPlayMember[]`. The server carries no per-member online
 * flag (membership IS presence), so `isOnline` is `true` for every returned
 * member.
 */
function normalizeMembers(raw: RawSyncPlayGroup | undefined): LocalSyncPlayMember[] {
  const members = raw?.members;
  if (!members) return [];
  const list: RawSyncPlayMember[] = Array.isArray(members)
    ? members
    : Object.entries(members).map(([key, value]) => ({ id: key, ...value }));
  return list.map((m) => ({
    id: m.id ?? '',
    name: m.name ?? tTizen('common.unknown'),
    profileId: 0,
    role: m.is_host === true ? 'owner' : 'contributor',
    isOnline: true,
    lastSeen: isoFromUnixSeconds(m.joined_at),
  }));
}

/**
 * Same normalization as {@link normalizeMembers}, but to the contracts
 * `SyncPlayMember` shape — kept as the DICTIONARY the server emits, keyed by
 * member id (S415: `members` is a dict on the wire; the array spelling is
 * only the raw-snapshot fallback / pre-S416 lib output, so it folds in).
 */
function normalizeGroupMembers(raw: RawSyncPlayGroup | undefined): SyncPlayMembersDict {
  const members = raw?.members;
  if (!members) return {};
  const list: RawSyncPlayMember[] = Array.isArray(members)
    ? members
    : Object.entries(members).map(([key, value]) => ({ id: key, ...value }));
  const dict: SyncPlayMembersDict = {};
  for (const m of list) {
    const id = m.id ?? '';
    dict[id] = {
      id,
      name: m.name ?? '',
      is_host: m.is_host === true,
      joined_at: num(m.joined_at),
    };
  }
  return dict;
}

/** Map `playback_state` onto the store's session state. */
function sessionState(raw: RawSyncPlayGroup): LocalSyncPlaySession['state'] {
  switch (raw.playback_state) {
    case 'playing':
      return 'playing';
    case 'paused':
      return 'paused';
    // `buffering` and `stopped` are both "not yet in sync" from the store's side.
    default:
      return raw.is_playing === true ? 'playing' : 'waiting';
  }
}

/** One queue entry of the group state, parsed to the contracts `SyncPlayQueueItem`.
 *  S-tizen-019: both inline object narrows here went through `as` on values the
 *  typeof gate had ALREADY proven — they now ride the one shared {@link asRecord}
 *  gate (same admission, honest mechanism; behavior byte-identical). */
function normalizeQueueItem(item: unknown): SyncPlayQueueItem {
  const q = asRecord(item) ?? {};
  return {
    media_id: typeof q.media_id === 'string' ? q.media_id : '',
    media_info: asRecord(q.media_info) ?? {},
    added_at: num(q.added_at),
    added_by: typeof q.added_by === 'string' ? q.added_by : null,
  };
}

/**
 * Map a raw server group state onto the contracts `SyncPlayGroup` — the
 * verbatim `GroupState::getState()` vocabulary (S415 authority ruling):
 * `group_id`/`group_name`, dict-keyed `members`, nullable `host_id`/
 * `current_media_id`, no `has_password`/`current_media`/`is_playing` — those
 * three belong to LIST ROWS ({@link normalizeListRow}), never to the state.
 *
 * The raw view is still read with fallbacks (listing rows reach some call
 * sites on older paths), but the RESULT is honest: a `SyncPlayGroup` only
 * ever carries state keys.
 */
function normalizeGroup(raw: RawSyncPlayGroup | undefined): SyncPlayGroup {
  const g = raw ?? {};
  const members = normalizeGroupMembers(g);
  return {
    group_id: groupId(g),
    group_name: g.group_name ?? g.name ?? '',
    member_count: num(g.member_count, Object.keys(members).length),
    members,
    host_id: typeof g.host_id === 'string' && g.host_id !== '' ? g.host_id : null,
    current_media_id: g.current_media_id ?? g.current_media ?? null,
    current_media_duration: num(g.current_media_duration),
    playback_position: num(g.playback_position),
    playback_state: g.playback_state ?? 'stopped',
    queue: (Array.isArray(g.queue) ? g.queue : []).map(normalizeQueueItem),
    created_at: num(g.created_at),
    last_activity_at: num(g.last_activity_at),
  };
}

/**
 * Map a raw LIST ROW onto the contracts `SyncPlayGroupListItem` — the
 * list-only vocabulary (`id`/`name`/`has_password`/`current_media`/
 * `is_playing`) as `SyncPlaySnapshotService::listGroups()` emits it.
 */
function normalizeListRow(raw: RawSyncPlayGroup): SyncPlayGroupListItem {
  return {
    id: groupId(raw),
    name: raw.group_name ?? raw.name ?? '',
    member_count: num(raw.member_count),
    has_password: raw.has_password === true,
    current_media: raw.current_media ?? raw.current_media_id ?? null,
    is_playing: raw.is_playing === true || raw.playback_state === 'playing',
  };
}

/**
 * Map a raw server group onto the store's local session view.
 *
 * The server has no separate session entity — the GROUP is the session — so
 * the session id IS the group id. `playbackRate` has no server field either; a
 * playing group is 1× and anything else is 0. `currentMediaId` carries the
 * wire's `current_media_id` through (`null` when the group has no media yet —
 * S298: the paired caller is {@link applyPendingPlayMedia}).
 */
function groupToSession(raw: RawSyncPlayGroup | undefined): LocalSyncPlaySession {
  const g = raw ?? {};
  const id = groupId(g);
  const state = sessionState(g);
  return {
    id,
    roomId: id,
    serverId: '',
    createdBy: g.host_id ?? '',
    createdAt: isoFromUnixSeconds(g.created_at),
    state,
    currentMediaId: g.current_media_id ?? g.current_media ?? null,
    playbackPosition: num(g.playback_position),
    playbackRate: state === 'playing' ? 1 : 0,
    serverTime: num(g.last_activity_at, Math.floor(Date.now() / 1000)),
    lastSync: isoFromUnixSeconds(g.last_activity_at),
    activeUsers: normalizeMembers(g),
    roles: Object.fromEntries(normalizeMembers(g).map((m) => [m.id, m.role])),
    permissions: {},
  };
}

// ---- Boundary validation (S-tizen-019 / finding tizen-024) ------------------

/**
 * A 2xx SyncPlay REST answer this client cannot read. Named so the failure
 * lane distinguishes "the server answered and lied" (this) from "the server
 * answered an error status" (the plain Error from the `!response.ok` arm) and
 * from "nothing answered" (the m12 timeout arm) — the third sibling of the
 * `QuickConnectProtocolError` family S-tizen-037 established: an answered
 * body that fails the boundary parse gets its OWN typed verdict, never a
 * silent empty and never a network-blaming generic.
 */
export class SyncPlayProtocolError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'SyncPlayProtocolError';
  }
}

/** Admit a string only as a string; anything else is ABSENT (the same honest
 *  path an absent field takes — the m5 epoch-window doctrine, generalized). */
function readStr(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** Admit a number only as a finite number, or a numeric string coerced through
 *  the store's documented num() admission (M-TIZEN-27: Infinity is not a
 *  number here). Anything else is ABSENT. */
function readNum(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return undefined;
}

/** Admit a boolean only as a boolean; anything else is ABSENT. */
function readBool(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

/** Admit a `string | null` wire slot: a real string, or an explicit JSON
 *  null; a wrong-typed value is dropped to absent (downstream `?? null`). */
function readStrOrNull(value: unknown): string | null | undefined {
  if (value === null) return null;
  return readStr(value);
}

/** Validate one wire member object into the declared {@link RawSyncPlayMember}
 *  view: only fields passing their declared type are copied. */
function readRawMember(rec: Record<string, unknown> | null): RawSyncPlayMember {
  const out: RawSyncPlayMember = {};
  if (!rec) return out;
  const id = readStr(rec.id);
  if (id !== undefined) out.id = id;
  const name = readStr(rec.name);
  if (name !== undefined) out.name = name;
  const isHost = readBool(rec.is_host);
  if (isHost !== undefined) out.is_host = isHost;
  const joinedAt = readNum(rec.joined_at);
  if (joinedAt !== undefined) out.joined_at = joinedAt;
  return out;
}

/**
 * Validate one wire group into the declared {@link RawSyncPlayGroup} view —
 * the boundary that replaces the retired `JSON.parse(text) as T`. Every field
 * is admitted only under its declared type; a wrong-shaped value is DROPPED,
 * which is the same honest path as an absent one (the normalize* helpers
 * below keep their typeof guards — they now guard a validated view, never an
 * unchecked claim). `members` admits BOTH spellings the wire carries: the
 * `getState()` dict (validated per entry, keyed as declared) and the
 * raw-snapshot array fallback.
 */
function readRawGroup(rec: Record<string, unknown>): RawSyncPlayGroup {
  const out: RawSyncPlayGroup = {};
  const groupId = readStr(rec.group_id);
  if (groupId !== undefined) out.group_id = groupId;
  const groupName = readStr(rec.group_name);
  if (groupName !== undefined) out.group_name = groupName;
  const id = readStr(rec.id);
  if (id !== undefined) out.id = id;
  const name = readStr(rec.name);
  if (name !== undefined) out.name = name;
  const memberCount = readNum(rec.member_count);
  if (memberCount !== undefined) out.member_count = memberCount;
  const members = rec.members;
  if (Array.isArray(members)) {
    out.members = members.map((m) => readRawMember(asRecord(m)));
  } else {
    const dict = asRecord(members);
    if (dict) {
      const view: Record<string, RawSyncPlayMember> = {};
      for (const [key, value] of Object.entries(dict)) view[key] = readRawMember(asRecord(value));
      out.members = view;
    }
  }
  const hostId = readStrOrNull(rec.host_id);
  if (hostId !== undefined) out.host_id = hostId;
  const hasPassword = readBool(rec.has_password);
  if (hasPassword !== undefined) out.has_password = hasPassword;
  const currentMediaId = readStrOrNull(rec.current_media_id);
  if (currentMediaId !== undefined) out.current_media_id = currentMediaId;
  const currentMedia = readStrOrNull(rec.current_media);
  if (currentMedia !== undefined) out.current_media = currentMedia;
  const currentMediaDuration = readNum(rec.current_media_duration);
  if (currentMediaDuration !== undefined) out.current_media_duration = currentMediaDuration;
  const playbackPosition = readNum(rec.playback_position);
  if (playbackPosition !== undefined) out.playback_position = playbackPosition;
  const playbackState = readStr(rec.playback_state);
  if (playbackState !== undefined) out.playback_state = playbackState;
  const isPlaying = readBool(rec.is_playing);
  if (isPlaying !== undefined) out.is_playing = isPlaying;
  if (Array.isArray(rec.queue)) out.queue = rec.queue;
  const createdAt = readNum(rec.created_at);
  if (createdAt !== undefined) out.created_at = createdAt;
  const lastActivityAt = readNum(rec.last_activity_at);
  if (lastActivityAt !== undefined) out.last_activity_at = lastActivityAt;
  return out;
}

/**
 * Read + validate the `{ group }` envelope create / get / join / members
 * answer with. A 2xx without a group OBJECT is a protocol error, NOT an
 * empty room: the retired path answered an empty envelope and normalized it
 * into a zero-filled `SyncPlayGroup` whose `group_id` was `''` — a phantom
 * room the caller then dialed and joined. Fail fast, fail loud (the
 * quickConnect initiate-without-secret doctrine).
 */
function readGroupEnvelope(body: Record<string, unknown> | null): RawSyncPlayGroup {
  const group = body === null ? null : asRecord(body.group);
  if (!group) {
    throw new SyncPlayProtocolError('SyncPlay API answered without a group envelope');
  }
  return readRawGroup(group);
}

// ---- API Client (local implementation, the #v1.1.0 surface) -----------------

/**
 * m12 (review) — hard deadline for every SyncPlay REST call. Generous enough
 * for a cold group-state read on a loaded server, short enough that a dead
 * Wi-Fi path surfaces as a toast instead of a frozen await.
 */
export const SYNC_PLAY_REST_TIMEOUT_MS = 10_000;

/**
 * Local SyncPlay API client implementation — the five `SyncPlayController`
 * routes registered in phlix-server `src/Server/Core/Application.php`:
 *   - GET  /api/v1/syncplay/groups — list all groups
 *   - POST /api/v1/syncplay/groups — create a group
 *   - GET  /api/v1/syncplay/groups/{id} — get group state (INCLUDING members)
 *   - POST /api/v1/syncplay/groups/{id}/join — join a group
 *   - POST /api/v1/syncplay/groups/{id}/leave — leave a group
 *
 * ⚠ There is no `/groups/{id}/members` endpoint (S276) — the member list
 * comes from the group state — and no playback-command route at all: playback
 * transport is the WebSocket's job (v0.99.0 removed `sendCommand`, which had
 * no route to wire to).
 *
 * S-tizen-019 (finding tizen-024): every answer now crosses a parse+validate
 * boundary. `request` hands back a validated `Record<string, unknown>` (or an
 * honest `null` for an empty 2xx body), the envelope readers refuse a missing
 * group, and {@link readRawGroup} admits each field only under its declared
 * type. The retired shape answered `Promise<T>` through three typed lies —
 * an empty-body `{} as T`, an unchecked `JSON.parse(text) as T`, and an
 * `options.headers` downcast false for every other HeadersInit form — and the
 * five store call sites "survived" only because normalize* re-checked with
 * typeof downstream. A 2xx this client cannot read now fails as a named
 * {@link SyncPlayProtocolError}. The six request sites keep their exact
 * `this.request('literal', { method })` shape, so the route-manifest scanner
 * pin (6 sites, per-verb) is unchanged.
 */
class SyncPlayApiClient {
  constructor(
    private readonly apiBase: string,
    private readonly _token: string,
  ) {}

  /**
   * One REST round trip, honest about what it returns: the parsed, validated
   * wire body as a `Record<string, unknown>`, or `null` for an empty 2xx.
   * Options is the store's OWN narrow shape (method + body) — the old
   * `RequestInit` pretense existed only to justify the header downcast no
   * call site ever used. The route literal stays INLINE at every call site
   * (the closed-set scanner law, .claude/rules/api-conventions.md).
   */
  private async request(
    path: string,
    options: { method?: 'GET' | 'POST'; body?: string } = {},
  ): Promise<Record<string, unknown> | null> {
    const url = `${this.apiBase}${path}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this._token}`,
    };

    // m12 (review) — every SyncPlay REST call gets a hard deadline. On TV
    // Wi-Fi a half-dead server can leave fetch pending indefinitely; the
    // awaiting UI then never settles and no error ever reaches the toast lane.
    // AbortController + setTimeout is the Chrome-85-safe idiom —
    // AbortSignal.timeout() is Chrome 103 and would blow the runtime floor
    // (docs/runtime-floor.md).
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), SYNC_PLAY_REST_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        ...options,
        headers,
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorBody = await response.text().catch(() => 'Unknown error');
        // m18 (review) — the error body is server-pushed arbitrary text;
        // collapse whitespace and clip so a chatty (or hostile) upstream
        // cannot flood the rendered error channel of a 10-foot UI.
        const clipped = errorBody.replace(/\s+/g, ' ').trim().slice(0, 200);
        throw new Error(`SyncPlay API error ${response.status}: ${clipped}`);
      }

      // S-tizen-019: the empty-body path returns an honest null (callers that
      // consume an envelope refuse it at the boundary; leaveRoom, which
      // consumes nothing, accepts it). A body that is present must PARSE and
      // must be an object — either refusal is the typed protocol error, never
      // a fabricated envelope and never a raw SyntaxError surfacing beside the
      // transport failures.
      const text = await response.text();
      if (!text) return null;
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch (e) {
        throw new SyncPlayProtocolError(
          `SyncPlay API answered ${path} with a malformed JSON body`,
          { cause: e },
        );
      }
      const record = asRecord(parsed);
      if (!record) {
        throw new SyncPlayProtocolError(
          `SyncPlay API answered ${path} with a non-object body`,
        );
      }
      return record;
    } catch (error) {
      if (controller.signal.aborted) {
        // Our deadline tripped (fetch abort, or a body read cut short by it).
        // No caller-owned signal exists any more — the narrow options shape
        // retired the one case the old `options.signal !== controller.signal`
        // comparison guarded.
        throw new Error(
          `SyncPlay API request timed out after ${SYNC_PLAY_REST_TIMEOUT_MS} ms: ${path}`,
          { cause: error },
        );
      }
      throw error;
    } finally {
      clearTimeout(deadline);
    }
  }

  async createRoom(input: CreateRoomInput): Promise<SyncPlayGroup> {
    const group = readGroupEnvelope(
      await this.request('/api/v1/syncplay/groups', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    );
    return normalizeGroup(group);
  }

  async joinRoom(groupId: string): Promise<JoinedGroup> {
    const group = readGroupEnvelope(
      await this.request(`/api/v1/syncplay/groups/${encodeURIComponent(groupId)}/join`, {
        method: 'POST',
      }),
    );
    return { room: normalizeGroup(group), session: groupToSession(group) };
  }

  async leaveRoom(groupId: string): Promise<void> {
    // The leave answer carries nothing this client consumes — an empty body
    // is honest nothing. A PRESENT body still crosses the parse gate: silence
    // may be silence, but a 2xx that claims to answer with garbage is a
    // protocol error even on the route that reads nothing.
    await this.request(`/api/v1/syncplay/groups/${encodeURIComponent(groupId)}/leave`, {
      method: 'POST',
    });
  }

  async getState(groupId: string): Promise<LocalSyncPlaySession> {
    const group = readGroupEnvelope(
      await this.request(`/api/v1/syncplay/groups/${encodeURIComponent(groupId)}`),
    );
    return groupToSession(group);
  }

  async getMembers(groupId: string): Promise<LocalSyncPlayMember[]> {
    const group = readGroupEnvelope(
      await this.request(`/api/v1/syncplay/groups/${encodeURIComponent(groupId)}`),
    );
    return normalizeMembers(group);
  }

  async listGroups(): Promise<SyncPlayGroupListItem[]> {
    const body = await this.request('/api/v1/syncplay/groups');
    // A listing with no `groups` array is a legitimately empty list (the
    // server's own answer when no group exists); rows that are not objects
    // normalize to the honest empty row instead of crashing the map — the
    // readRawGroup gate admits both.
    const rows = body !== null && Array.isArray(body.groups) ? body.groups : [];
    return rows.map((row) => normalizeListRow(readRawGroup(asRecord(row) ?? {})));
  }
}

// ---- WebSocket URL (law relocated — review M11 structure) ---------------

// The direct-lane URL law lives in the `src/syncplayTransport.ts` LEAF: the
// store (its dials) and `src/syncplaySocketHint.ts` (the sealed-bundle seam)
// must share ONE implementation, and a pure-URL consumer must never drag the
// pinia module graph. Names are re-exported verbatim for every existing
// consumer and test pin; the doc-law text moved unchanged.
import {
  SYNCPLAY_INSECURE_DEV_HATCH_ENV,
  SyncPlayInsecureTransportError,
  buildWsUrl,
} from '../syncplayTransport';

export {
  SYNCPLAY_INSECURE_DEV_HATCH_ENV,
  insecureSyncPlayHatchEnabled,
  SyncPlayInsecureTransportError,
  buildWsUrl,
  syncplaySocketOrigin,
} from '../syncplayTransport';

// ---- Store Definition -----------------------------------------------------

/** The room socket reuses the relay's visibility-source contract verbatim. */
type SyncPlayVisibilitySource = HubRelayVisibilitySource;
/** phlix-tizen-008 — and likewise the network-recovery source contract. */
type SyncPlayOnlineSource = HubRelayOnlineSource;

/**
 * S-tizen-001 (finding tizen-001 Critical) — the store id is
 * `phlix-syncplay-tizen`, NOT the vendored `@phlix/ui` store's
 * `phlix-syncplay`. Both stores ship in the SAME sealed bundle and share ONE
 * pinia at boot, and pinia keys its `_s` registry by id: while the ids
 * matched, the second `useSyncPlayStore(pinia)` call handed back the
 * FIRST-registered store, so the ui store and this wrapper were
 * interchangeably reachable under the same key. Whichever one lost the slot
 * kept its own module-level socket/REST machinery with no live reader — the
 * `pendingPlayMedia` slot the hub-relay consumer writes is not the slot
 * `syncplayDispatch.ts` watches, and the Player transport paths drive the
 * wrong store (a TypeError where the two shapes differ). The `-tizen` suffix
 * takes this store out of the ui `phlix-*` namespace entirely. Tripwire:
 * tests/unit/syncplayStoreIdCollision.test.ts.
 */
export const useSyncPlayStore = defineStore('phlix-syncplay-tizen', () => {
  // ---- State ---------------------------------------------------------------

  const currentRoom = ref<SyncPlayGroup | null>(null);
  const currentSession = ref<LocalSyncPlaySession | null>(null);
  const members = ref<LocalSyncPlayMember[]>([]);
  const error = ref<string | null>(null);
  const isLoading = ref(false);
  /** A hub-relay `pending_command` / `play_media` frame awaiting the
   *  load-a-new-title dispatch point (S298). Cleared by
   *  {@link consumePendingPlayMedia}. */
  const pendingPlayMedia = ref<PendingPlayMediaCommand | null>(null);

  // WebSocket state
  const wsConnection = ref<WebSocket | null>(null);
  const wsConnected = ref(false);
  const wsReconnecting = ref(false);
  const wsError = ref<string | null>(null);

  // Active @phlix/syncplay client for the current socket.
  let syncPlayClient: SyncPlayClient | null = null;

  /**
   * phlix-syncplay-014 (S-sp-014) — the §5 ping loop, driven by the library's
   * own `startPinger` seam (finding phlix-syncplay-004's consumer half).
   *
   * Before this the store never paced a `time_ping`: `pingTime()` exists on
   * the client and is documented "call periodically", but no call site did,
   * so the drift estimator starved and the server's degraded-cadence signal
   * (S-sp-013) could never fire for a TV member. The loop is NOT hand-rolled:
   * `startPinger` ships the §10.1 single-flight law and runs its FIRST round
   * synchronously (a connect/reconnect rebuilds the sync window at once,
   * §10.2), and the library owns no timers — this store injects the platform
   * `setTimeout`/`clearTimeout` pair.
   *
   * Lifetime: armed at `ws.onopen` — the SAME event that re-joins, so the
   * first dial and every reconnect rung are one recipe — and stopped where
   * the live client dies: the identity-guarded `onclose` and
   * `disconnectWs()`. A pinger must never outlive the client whose
   * `pingTime()` it calls.
   */
  let syncPlayPinger: PingerHandle | null = null;

  /** Arm the ping loop for `client`, replacing any loop still held. Idempotent. */
  function startSyncPlayPinger(client: SyncPlayClient): void {
    stopSyncPlayPinger();
    syncPlayPinger = startPinger({
      ping: () => client.pingTime(),
      now: () => Date.now(),
      schedule: (callback, delayMs) => setTimeout(callback, delayMs),
      cancel: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      intervalMs: PING_INTERVAL_MS,
    });
  }

  /** Stop the armed loop, if any. Repeat calls are inert. */
  function stopSyncPlayPinger(): void {
    syncPlayPinger?.stop();
    syncPlayPinger = null;
  }

  // This store instance's member id — minted once and reused across reconnects
  // so the server sees the same member come back (mirrors @phlix/ui).
  let memberId: string | null = null;

  // T-15: forward-compat observability. `@phlix/syncplay` v0.1.11 surfaces frames
  // outside its 19 canonical `syncplay_*` types via `onUnknownFrame` (channel and
  // type set re-verified identical at this pin — the cite advanced from #v0.1.8
  // with the 2026-12-16 DEP-WAVE-1216 leg, that from #v0.1.7 with the 2026-11-11
  // dependency wave; before that leg's pin the set was last
  // re-verified at #v0.1.6 with the 2026-11-03 cascade; the legs' new
  // send-return/UnknownFrame typing and LW-041/042/044 client-side discipline is
  // not read here); before this wiring they were dropped silently. Count every
  // one (a cumulative "has the protocol outgrown us" signal, exposed for a
  // metrics sink) and warn on the FIRST so a hub shipping a new frame type is
  // debuggable instead of a no-op.
  const unknownFrameCount = ref(0);
  let unknownFrameWarned = false;

  // ---- Computed ------------------------------------------------------------

  const isInRoom = computed(() => currentSession.value !== null);

  const isSynced = computed(() => {
    if (!currentSession.value) return false;
    return currentSession.value.state === 'playing' || currentSession.value.state === 'paused';
  });

  const onlineMembers = computed(() => members.value.filter((m) => m.isOnline));

  const syncStatus = computed<'synced' | 'outOfSync' | 're-syncing'>(() => {
    if (!currentSession.value) return 'outOfSync';
    return isSynced.value ? 'synced' : 're-syncing';
  });

  // ---- WebSocket Helpers ----------------------------------------------------

  /**
   * Adopt a raw server group into the store state: room, session and members.
   * Used by the REST create/join paths and by every `syncplay_group_state`
   * frame that arrives over the WebSocket.
   */
  function applyGroupState(raw: RawSyncPlayGroup): void {
    currentRoom.value = normalizeGroup(raw);
    currentSession.value = groupToSession(raw);
    members.value = normalizeMembers(raw);
  }

  /**
   * Connect to the SyncPlay WebSocket for a group.
   * Returns early only when an OPEN socket already serves this exact group.
   */
  function connectWs(apiBase: string, roomId: string, token: string): void {
    if (wsConnection.value) {
      // Early exit ONLY for an OPEN socket already on this very group.
      if (
        wsConnection.value.readyState === WebSocket.OPEN &&
        currentRoom.value?.group_id === roomId
      ) {
        return;
      }
      // phlix-tizen-014 (S-tizen-12): retire ANY pre-existing handle before
      // dialing — CONNECTING, CLOSING, or a different group's OPEN socket.
      // The old guard matched only OPEN, so a join() racing a still-
      // CONNECTING socket overwrote wsConnection and ORPHANED the first
      // handle: its late `joined` then fired against the retired member
      // slot. Retired handles also stay identity-guarded in onclose (the
      // toRaw check below), so they can never arm the reconnect ladder.
      disconnectWs();
    }

    // M-TIZEN-12 — bearer transport TLS law at the dial boundary, the
    // connectHubRelaySocket idiom (src/api/hubRelay.ts, M-TIZEN-06): the
    // refusal fires BEFORE any socket is constructed, and a POLICY refusal is
    // terminal — no reconnect ladder is armed (the base itself must change to
    // https, and re-dialing the same plaintext base can only re-refuse). The
    // full actionable reason goes to the console; the short one to the store's
    // error channel, which the room UI already renders escaped.
    let url: string;
    try {
      // M-TIZEN-07 liveness: the override is re-read at EVERY dial attempt
      // (shared reader — the socketHint seeder uses the same law).
      url = buildWsUrl(apiBase, roomId, undefined, syncPlayPortOverride());
    } catch (e) {
      if (e instanceof SyncPlayInsecureTransportError) {
        console.error(`[phlix-syncplay] ${e.message}`);
        wsError.value = tTizen('syncplay.secureConnectionRequired');
        return;
      }
      throw e; // no other throw path exists in buildWsUrl; fail loud if one appears
    }
    if (!url) {
      wsError.value = tTizen('syncplay.invalidServerUrl');
      return;
    }
    if (!url.startsWith('wss:')) {
      // Reachable only via the dev hatch (the builder refuses plaintext otherwise).
      // Disclose on EVERY dial — this credential is readable on the local network.
      console.warn(
        `[phlix-syncplay] INSECURE DEV HATCH (${SYNCPLAY_INSECURE_DEV_HATCH_ENV}=1): ` +
          `dialing ${url} over plaintext ws:// — the bearer JWT and every group/playback ` +
          `frame are exposed to the local network. Never ship a build with this enabled.`,
      );
    }

    try {
      const client = new SyncPlayClient({
        send: (message) => {
          if (!wsConnection.value || wsConnection.value.readyState !== WebSocket.OPEN) return;
          try {
            wsConnection.value.send(serializeMessage(message));
          } catch (e) {
            // Fail loud: a dying socket must not throw into SyncPlayClient
            // callers (joinGroup during onopen, sendCommand dispatch).
            wsError.value = tTizen('syncplay.sendFailed');
            console.error('[SyncPlay] Failed to send WebSocket message:', e);
          }
        },
        now: () => Date.now(),
        memberId: memberId ?? (memberId = `member_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`),
        onState: (group) => applyGroupState(group),
        onPlaybackCommand: (command) =>
          onRemoteCommand({ type: command.type, position: optFiniteMs(command.position) }),
        // syncplay-003 (S-sp-003): the five documented args, not three. The
        // 4th (serverTime, ms, library-normalized) feeds the session clock
        // re-stamp and the 5th (nudge) carries the server's directed
        // `suggested_rate` into the application arms — the store's rate
        // consumer. An ordinary group echo has no nudge, so `rate` arrives
        // undefined and the arms change nothing (absent ≠ zeroed).
        onPlaybackSync: (_memberId, position, isPlaying, serverTime, nudge) =>
          onRemoteCommand({
            type: isPlaying ? 'play' : 'pause',
            position: optFiniteMs(position),
            serverTimeMs: serverTime,
            rate: nudge?.suggested_rate,
          }),
        onError: (code, message) => {
          wsError.value = `${code}: ${message}`;
        },
        // T-15: a frame the library does not recognize is counted (never silently
        // dropped) and warned once. Non-canonical vocabulary — the hub relay's
        // `pending_command` — is consumed on a SEPARATE socket (src/api/hubRelay),
        // so anything reaching here is genuinely an unknown/future frame type.
        onUnknownFrame: (frame) => {
          unknownFrameCount.value += 1;
          if (!unknownFrameWarned) {
            unknownFrameWarned = true;
            console.warn(
              `[SyncPlay] Unrecognized frame type '${frame.type}' — ignoring ` +
                `it (further unknown frames are counted, not re-logged).`,
            );
          }
        },
      });
      syncPlayClient = client;

      // Bearer subprotocol carrier — estate two-entry law (see buildWsUrl
      // docblock; server phlix-server 424c14d0, docs/dev/WEBSOCKET_AUTH_CARRIERS.md).
      // The token never enters the URL. Empty-token bail: the WHATWG constructor
      // throws on an empty protocol entry (HTML spec §3.1 step 9; measured
      // SyntaxError in Chrome 153), so '' must never reach `protocols` — a
      // missing token dials anonymously (no offer header) instead of dying
      // inside the try/catch below. Mirrors the @phlix/ui syncplay.ts shape.
      const ws = new WebSocket(url, token ? ['bearer', token] : undefined);

      ws.onopen = () => {
        wsConnected.value = true;
        wsReconnecting.value = false;
        wsError.value = null;
        // A successful (re)connect clears the backoff budget (S283 lesson from
        // @phlix/ui) — a server that recovered on rung three must not carry its
        // used rungs into the next outage.
        reconnectAttempts = 0;
        // M-TIZEN-06: recovered — drop any dormant visible-window wait so a
        // stale listener can never fire a second live dial (listener-paired).
        disarmVisibleWindowRetry();
        // RT-104: a fresh open is (re)started silence-wise from NOW, and the
        // standby black-hole watch rides this socket's whole life.
        stampServerFrame();
        armLivenessWatch();
        // (Re)join the group over the socket once connected.
        client.joinGroup(roomId);
        // S-sp-014 (phlix-syncplay-014): the join and the ping loop arm on the
        // SAME event — `onopen` fires for the first dial AND for every
        // reconnect rung (and for the visible-window re-ask), so "post-open
        // and post-reconnect" is one recipe, never two that can drift.
        // `startPinger` runs its first round synchronously, so the
        // estimator's window starts filling now, not one interval from now.
        startSyncPlayPinger(client);
      };

      ws.onmessage = (event) => {
        stampServerFrame(); // RT-104: bytes first, semantics later
        // m5 (review tizen__exploiter): parse and handling are DISTINCT
        // failures — the old single try mislabeled a handler throw (e.g. an
        // out-of-domain epoch inside applyGroupState) as a parse error.
        // JSON.parse guards the wire; the handler gets its own honest label
        // so a poisoned frame aborts ONE application, loudly typed.
        let frame: unknown;
        try {
          frame = JSON.parse(event.data as string);
        } catch {
          // Fail fast on parse errors - don't silently ignore malformed data
          wsError.value = tTizen('syncplay.parseFailed');
          return;
        }
        try {
          client.handleIncoming(frame);
        } catch (e) {
          wsError.value = tTizen('syncplay.frameAborted');
          console.error('[SyncPlay] Frame handler aborted:', e);
        }
      };

      ws.onerror = () => {
        wsError.value = tTizen('syncplay.connectionError');
        wsConnected.value = false;
      };

      ws.onclose = (event) => {
        // Identity compare against the RAW handle. Honest scope (reviewer-
        // measured on vue 3.5.39): `reactive()` only proxies objects whose
        // toStringTag is 'Object' — a REAL browser WebSocket is platform-tagged
        // ('[object WebSocket]') and is stored raw, so production identity never
        // mismatched; the proxy-induced dead-reconnect path this guard fixes was
        // observable only in the harness, where the plain-class MockWebSocket
        // (toStringTag '[object Object]') IS proxied. `toRaw` stays as defense-
        // in-depth: it unwraps any future proxy-shaped substitute while a plain
        // (never-wrapped) handle is its own `toRaw`, so real sockets compare
        // identically either way.
        if (toRaw(wsConnection.value) !== ws) return;
        wsConnection.value = null;
        wsConnected.value = false;
        // S-sp-014: the loop dies with the socket — a ping paced against a
        // dead transport is at best a no-op and at worst re-arms forever.
        // The next dial's `onopen` re-arms it (post-reconnect is covered by
        // the same arm site as the first open).
        stopSyncPlayPinger();
        client.onDisconnect();

        // Auto-reconnect on unexpected close (not manual disconnect).
        // m13 (review tizen__asphp) — honest scope of the 1000/1001 filter:
        // LOCAL closes never reach this branch as anything to suppress; the
        // disconnect path detaches through the toRaw identity guard above and
        // zeroes the budget in disconnectWs(), so the standby/abnormal close
        // that DOES reach here arrives as 1006. The filter's real job is the
        // SERVER-side clean close: 1000/1001 mean the group was closed or is
        // deliberately going away, and re-dialing would re-JOIN a dissolved
        // group on every graceful shutdown. The acknowledged trade: a server
        // that uses 1001 for a TRANSIENT drain (worker recycle) also suppresses
        // our reconnect — the visible-window re-ask (S510) and the sealed-bundle
        // rail are the recovery paths there; `disconnectWs` remains the only
        // client-side "don't" (documented, pinned by the ladder tests).
        // M-TIZEN-06: the old `!wsReconnecting.value` term here froze the walk
        // after ONE rung — a re-dial's socket closing while the retry flag
        // still stood scheduled NOTHING, so the budget never even reached the
        // give-up branch (the stall the review described as a "dead socket"
        // symptom — measured worse in code than in its prose). The walk now
        // advances rung by rung; double-scheduling is closed by the toRaw
        // identity guard above plus the in-flight timer guard in
        // scheduleReconnect.
        if (event.code !== 1000 && event.code !== 1001 && isInRoom.value) {
          scheduleReconnect(apiBase, roomId, token);
        }
      };

      wsConnection.value = ws;
    } catch (e) {
      wsError.value = e instanceof Error ? e.message : tTizen('syncplay.connectFailed');
      wsConnected.value = false;
    }
  }

  /**
   * Schedule a reconnection attempt with exponential backoff.
   */
  let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  let reconnectAttempts = 0;
  const MAX_RECONNECT_ATTEMPTS = 5;
  const BASE_RECONNECT_DELAY = 1000;

  /**
   * M-TIZEN-36 (review tizen__secnet) + M8 (review tizen__asphp): the relay
   * ladder's own in-repo law — `src/api/hubRelay.ts` re-reads its token on
   * EVERY attempt precisely because tokens are short-lived and a captured one
   * goes stale mid-session (ui auth-refresh rotates `access_token` while the
   * SyncPlay socket lives). The reconnect lane must not be the one dial site
   * left behind that law: at re-dial time the ui token store is the live
   * source.
   *
   * M8 TRUTH TABLE — the old `string | null` conflated two different "no
   * token" states, so a CLEARED credential (logout / expired-session cleanup
   * mid-outage) silently re-presented the captured bearer for every rung.
   * Tri-state now:
   *   - string    → the live token rides the next dial (rotation cure, kept);
   *   - null      → the store is READABLE and holds nothing: the credential
   *                 was cleared — dial ANONYMOUSLY (present nothing; the
   *                 `token ? ['bearer', token] : undefined` carrier law at
   *                 the dial site offers no subprotocol for '');
   *   - undefined → the store itself is UNREADABLE (no localStorage in this
   *                 context) — the captured-token fallback stays honest only
   *                 for the anonymous-dial / storage-less cases M-TIZEN-36
   *                 named.
   * A slot that dialed anonymously and has since logged in still re-dials
   * authenticated: the same credential the next manual dial would present.
   *
   * .25 ground-move (this wave, discovered red-first): the ui CU-078 storage-
   * failure contract (ui `db768b84`, .23-era payload, live in #v0.99.24 and
   * #v0.99.25) made `LocalStorageTokenStore` NEVER throw — an unreachable
   * seam degrades the instance to an in-memory mirror that answers `null`,
   * indistinguishable from the READABLE-AND-EMPTY case. The undefined branch
   * therefore can no longer be driven through the store's return value, so
   * the reachability test moves to the host side, where it was always
   * tizen's own to own: touching the platform seam HERE separates kiosk-
   * lockdown UNREADABLE (throwing getter → undefined → captured token rides,
   * M8 law preserved) from a reachable seam, which delegates to the store
   * exactly as before. The belt catch stays: a future host-custody TokenStore
   * may still raise.
   */
  function liveAccessTokenForReconnect(): string | null | undefined {
    try {
      void window.localStorage; // probe the platform seam itself (.25 CU-078)
    } catch {
      return undefined; // store unreadable — the captured token decides (M8)
    }
    try {
      const live = new LocalStorageTokenStore().getAccessToken();
      return live ? live : null;
    } catch {
      return undefined; // belt: a throwing custom-custody seam is unreadable too
    }
  }

  /**
   * M8: the single resolver both dial sites (ladder rung + S510 visible-window
   * re-ask) share. Readable-and-empty yields `''` — the anonymous dial — so a
   * cleared credential is never re-presented; unreadable yields the captured
   * closure token; a live string wins.
   */
  function reconnectTokenForAttempt(captured: string): string {
    const live = liveAccessTokenForReconnect();
    if (live === undefined) return captured; // storage absent — pre-cure shape
    return live ?? ''; // store says no token — dial anonymous, present nothing
  }

  // ── M-TIZEN-06 (W-min171) — the spent ladder waits for a visible window ───
  // Port of the hub-relay S510 law (src/api/hubRelay.ts armVisibleWindowRetry,
  // whose exported visibility-source contract type is reused — one vocabulary,
  // same platform signal) to the room socket: exhausting the 5-rung budget
  // used to be TERMINAL —
  // "Failed to reconnect after multiple attempts" stayed set forever, even
  // when the TV woke back into the foreground (the reviewer's dead-socket
  // scenario: router reboot past the ladder while the panel was off). Now the
  // budget resets and the store waits for ONE hidden→visible edge to re-ask
  // under a fresh capped ladder (S-tizen-08 / phlix-tizen-008 added the network
  // `online` edge alongside it: a TV that never sleeps gets a spent ladder
  // re-asked when the route returns while the panel stays foreground — gated
  // on the page still reporting 'visible', so recovery never hammers behind the
  // scene). Same shapes as the relay half: injectable
  // source (null = opted out → the classic terminal message, rendered since
  // S-tizen-13 through `syncplay.reconnectFailed` and byte-identical in the en
  // catalog), never double-listens, and every reset point disarms
  // (listener-paired law).
  const reconnectVisibilityReset = ref(false);

  let reconnectVisibilityCleanup: (() => void) | null = null;
  let syncPlayVisibilitySource: SyncPlayVisibilitySource | null | undefined;
  let syncPlayOnlineSource: SyncPlayOnlineSource | null | undefined;

  // ---- RT-104 (w13-L4, crossfe#3): standby black-hole liveness ----------------
  //
  // The reconnect ladder arms ONLY from socket close/error. After a TV standby
  // the panel can hold a nominally-OPEN WebSocket whose remote end is gone —
  // no close event ever arrives, the room looks connected, and group state
  // freezes forever. The @phlix/syncplay client ships no client-side heartbeat
  // of its own, so the observable signal is INBOUND SILENCE: while a group
  // plays, the server echoes canonical state every few seconds, so a healthy
  // link is never quiet for long.
  const SYNCPLAY_LIVENESS_SILENCE_MS = 30_000;
  /** Timestamp of the last byte the server actually sent (0 = nothing yet). */
  const lastServerFrameAt = ref(0);
  let livenessCleanup: (() => void) | null = null;
  let livenessWasHidden = false;

  /** Mark "the server just spoke" — every inbound frame counts, even a
   *  malformed one: bytes on the wire prove the link, parsing proves the peer. */
  function stampServerFrame(): void {
    lastServerFrameAt.value = Date.now();
  }

  /**
   * Watch the resume edges on the SAME seams armVisibleWindowRetry uses
   * (setSyncPlayVisibilitySource / document fallback + the phlix-tizen-008
   * online source / window fallback). On a hidden→visible transition with a
   * socket that is open but silent past the threshold, force-close it: the
   * existing onclose identity-guarded ladder takes the reconnect exactly as
   * if the standby had been honest enough to fire an event. Fresh sockets and
   * absent connections are no-ops.
   *
   * S-tizen-029 (finding tizen-055): the watch now pairs `online` with
   * `visibilitychange` exactly like its hub-relay twin
   * (api/hubRelay.ts armHubLivenessWatch, which has carried both edges since
   * phlix-tizen-012). The twin's law holds verbatim here: the network edge IS
   * the event (a route restored under a panel that never slept is the
   * standby hole without any visibility transition), so it runs the same
   * silence check with no hidden→visible bookkeeping. Needs at least one
   * source — a headless host with neither simply never arms.
   */
  function armLivenessWatch(): void {
    if (livenessCleanup !== null) return; // already watching — never double-listen
    const source = resolveSyncPlayVisibilitySource();
    const online = resolveSyncPlayOnlineSource();
    if (!source && !online) return; // no signal here (opt-out / non-DOM): nothing to watch
    /** The shared force-close: an open-but-silent zombie dies into the ladder. */
    const check = (): void => {
      const conn = wsConnection.value;
      if (conn === null) return; // not our problem: the ladder/rejoin lanes own this state
      if (Date.now() - lastServerFrameAt.value <= SYNCPLAY_LIVENESS_SILENCE_MS) return; // link is talking
      conn.close(4000, 'liveness-silence');
    };
    const cleanups: Array<() => void> = [];
    if (source) {
      const onVisibilityChange = () => {
        if (source.visibilityState !== 'visible') {
          livenessWasHidden = true;
          return;
        }
        if (!livenessWasHidden) return; // only a REAL hidden→visible edge
        livenessWasHidden = false;
        check();
      };
      source.addEventListener('visibilitychange', onVisibilityChange);
      cleanups.push(() => source.removeEventListener('visibilitychange', onVisibilityChange));
    }
    if (online) {
      const onOnline = () => check(); // the online event itself is the edge (route restored)
      online.addEventListener('online', onOnline);
      cleanups.push(() => online.removeEventListener('online', onOnline));
    }
    livenessCleanup = () => {
      for (const fn of cleanups) fn();
    };
  }

  function disarmLivenessWatch(): void {
    livenessCleanup?.();
    livenessCleanup = null;
    livenessWasHidden = false;
  }

  function resolveSyncPlayVisibilitySource(): SyncPlayVisibilitySource | null {
    if (syncPlayVisibilitySource !== undefined) return syncPlayVisibilitySource;
    // S-tizen-017: the ONE shared typed-env probe (src/envProbes.ts) —
    // structural conformance is compiler-checked, not cast away.
    return probeVisibilityDocument();
  }

  function resolveSyncPlayOnlineSource(): SyncPlayOnlineSource | null {
    if (syncPlayOnlineSource !== undefined) return syncPlayOnlineSource;
    return probeOnlineWindow();
  }

  function disarmVisibleWindowRetry(): void {
    reconnectVisibilityCleanup?.();
    reconnectVisibilityCleanup = null;
    reconnectVisibilityReset.value = false;
  }

  function armVisibleWindowRetry(apiBase: string, roomId: string, token: string): void {
    if (reconnectVisibilityCleanup !== null) return; // already waiting — never double-listen
    const source = resolveSyncPlayVisibilitySource();
    if (!source) {
      // No visibility signal in this context: the pre-cure terminal give-up
      // (pinned by the fallback test). S-tizen-13 localized the message; the
      // en catalog keeps the original bytes so the pin still renders identical.
      // phlix-tizen-008 precedence KEPT: an explicit visibility opt-out stays
      // the classic terminal path — the online edge only supplements a live wait.
      wsError.value = tTizen('syncplay.reconnectFailed');
      wsReconnecting.value = false;
      return;
    }
    const online = resolveSyncPlayOnlineSource();
    reconnectVisibilityReset.value = true;
    const discharge = () => {
      disarmVisibleWindowRetry();
      if (!isInRoom.value || wsConnection.value !== null) return; // superseded or left
      // Fresh capped ladder, live credential — the same dial shape the timer
      // rung would have taken one step later.
      connectWs(apiBase, roomId, reconnectTokenForAttempt(token));
    };
    const onVisibilityChange = () => {
      if (source.visibilityState !== 'visible') return; // only a hidden→visible edge re-asks
      discharge();
    };
    const onOnline = () => {
      if (source.visibilityState !== 'visible') return; // panel still away — the visible edge stays the gate
      discharge();
    };
    source.addEventListener('visibilitychange', onVisibilityChange);
    online?.addEventListener('online', onOnline);
    reconnectVisibilityCleanup = () => {
      source.removeEventListener('visibilitychange', onVisibilityChange);
      online?.removeEventListener('online', onOnline);
    };
  }

  /**
   * Test/operator seam mirroring the relay's `visibilitySource` option:
   * a source object to observe, `null` to opt out (classic terminal give-up),
   * `undefined` for the default (`document` when one exists).
   */
  function setSyncPlayVisibilitySource(source: SyncPlayVisibilitySource | null | undefined): void {
    syncPlayVisibilitySource = source;
  }

  /**
   * phlix-tizen-008 — the network-recovery seam mirroring the relay's
   * `onlineSource` option: a source object to observe, `null` to disable the
   * `online` edge only (an explicit visibility opt-out still keeps priority as
   * the classic terminal give-up), `undefined` for the default (`window` when
   * one exists).
   */
  function setSyncPlayOnlineSource(source: SyncPlayOnlineSource | null | undefined): void {
    syncPlayOnlineSource = source;
  }

  function scheduleReconnect(apiBase: string, roomId: string, token: string): void {
    // One rung in flight at a time (a stale-rung close could otherwise stack a
    // second timer against the first; the toRaw identity guard upstream stops
    // cross-handle scheduling, this guard serializes same-handle re-entry).
    if (reconnectTimeout !== null) return;
    // M-TIZEN-06: budget spent is no longer terminal — replenish the ladder
    // and wait for ONE hidden→visible edge to re-ask (S510 port; with no
    // visibility source in reach, armVisibleWindowRetry falls back to the
    // pre-cure give-up message — localized since S-tizen-13 via
    // `syncplay.reconnectFailed`, en catalog keeping the original bytes —
    // pin-tested both ways).
    if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      reconnectAttempts = 0;
      wsReconnecting.value = false;
      armVisibleWindowRetry(apiBase, roomId, token);
      return;
    }

    wsReconnecting.value = true;
    // m11 — one-sided jitter under the documented ceiling (never later than
    // BASE_RECONNECT_DELAY × 2^attempts); decorrelates the post-blip herd.
    const delay = jitteredReconnectDelayMs(BASE_RECONNECT_DELAY, reconnectAttempts);
    reconnectAttempts++;

    reconnectTimeout = setTimeout(() => {
      reconnectTimeout = null;
      if (isInRoom.value) {
        // M-TIZEN-36: re-read the live token at DIAL TIME — the closure token
        // is only the storage-absent fallback (see liveAccessTokenForReconnect;
        // M8: a readable-but-empty store means CLEARED credential → dial
        // anonymous, never re-present the stale capture). The ladder itself is
        // untouched: URL, carrier, and bail shapes all live inside connectWs.
        connectWs(apiBase, roomId, reconnectTokenForAttempt(token));
      }
    }, delay);
  }

  /**
   * Disconnect from the WebSocket and clear reconnect state.
   */
  function disconnectWs(): void {
    if (reconnectTimeout) {
      clearTimeout(reconnectTimeout);
      reconnectTimeout = null;
    }
    reconnectAttempts = 0;
    wsReconnecting.value = false;
    // M-TIZEN-06: an explicit disconnect cancels the dormant visible-window
    // wait too — the user left; nothing may re-dial behind their back.
    disarmVisibleWindowRetry();
    disarmLivenessWatch(); // RT-104: same listener-pairing law for the liveness watch

    // S-sp-014: an explicit leave ends the loop too — the handle must be
    // cancelled, not left inert, the same listener-pairing law
    // disarmLivenessWatch follows two lines above.
    stopSyncPlayPinger();
    if (syncPlayClient) {
      syncPlayClient.leaveGroup();
      syncPlayClient.onDisconnect();
      syncPlayClient = null;
    }

    if (wsConnection.value) {
      wsConnection.value.close(1000, 'User left room');
      wsConnection.value = null;
    }
    wsConnected.value = false;
  }

  // ---- Actions -------------------------------------------------------------

  /**
   * Adopt a hub-relay `pending_command` / `play_media` frame (S298).
   *
   * The hub's SyncPlay relay delivers "Alexa, play X" to the app's open
   * `:8804` socket (see `src/api/hubRelay.ts`) REGARDLESS of SyncPlay room
   * membership — the primary case has no room at all. This action is the
   * store-side consumer:
   *
   * - `pendingPlayMedia` holds the command for the load-a-new-title dispatch
   *   point (`src/syncplayDispatch.ts` — the ONLY place that can start
   *   playback from a bare media id).
   * - When a session exists, `currentMediaId` is written into it — the paired
   *   caller for the `groupToSession()` carry-through: the field is produced
   *   here (hub consumer) and consumed by the dispatch point, so it is not
   *   dead wiring.
   */
  function applyPendingPlayMedia(command: PendingPlayMediaCommand): void {
    pendingPlayMedia.value = command;
    if (currentSession.value) {
      currentSession.value = { ...currentSession.value, currentMediaId: command.mediaId };
    }
  }

  /**
   * Mark the pending play-media command as handled (the dispatch point loaded
   * the title). Clears the store slot so a later session update cannot
   * re-trigger the load path.
   */
  function consumePendingPlayMedia(): void {
    pendingPlayMedia.value = null;
  }

  /**
   * Handle a remote playback command from another member of the group.
   * Updates local session state based on the command type. Receive-side
   * application is intentionally untouched by the seconds→ms boundary work
   * (S293 scope); finite positions are applied verbatim — the command rail's
   * optFiniteMs guard (M-TIZEN-27) runs at the socket boundary above. This
   * function is ALSO a public store seam: callers here bypass the socket
   * guard, so the rate arm re-validates at application (optFiniteRate,
   * M-TIZEN-40) and the sync-return clock stamp through the same domain
   * discipline (serverClockFields). Since S-sp-003 the socket's sync rail
   * forwards BOTH extras on its play/pause commands; commands without them
   * (every command-rail frame, every caller of the old shape) apply exactly
   * what they applied before.
   */
  function onRemoteCommand(command: RemotePlaybackCommand): void {
    if (!currentSession.value) return;

    switch (command.type) {
      case 'play': {
        const rate = optFiniteRate(command.rate);
        currentSession.value = {
          ...currentSession.value,
          ...serverClockFields(command.serverTimeMs),
          ...(rate !== undefined ? { playbackRate: rate } : {}),
          state: 'playing',
        };
        break;
      }

      case 'pause': {
        const rate = optFiniteRate(command.rate);
        currentSession.value = {
          ...currentSession.value,
          ...serverClockFields(command.serverTimeMs),
          ...(rate !== undefined ? { playbackRate: rate } : {}),
          state: 'paused',
        };
        break;
      }

      case 'seek':
        if (command.position !== undefined) {
          currentSession.value = { ...currentSession.value, playbackPosition: command.position };
        }
        break;

      case 'sync':
        if (command.position !== undefined) {
          currentSession.value = { ...currentSession.value, playbackPosition: command.position };
        }
        {
          const rate = optFiniteRate(command.rate);
          if (rate !== undefined) {
            currentSession.value = { ...currentSession.value, playbackRate: rate };
          }
        }
        break;
    }
  }

  /**
   * Create a new SyncPlay group and join it.
   * Establishes WebSocket connection on successful join.
   */
  async function createAndJoinRoom(
    apiBase: string,
    token: string,
    input: CreateRoomInput,
  ): Promise<void> {
    // Fail fast if already in a room
    if (isInRoom.value) {
      error.value = 'Already in a room. Leave current room first.';
      return;
    }

    isLoading.value = true;
    error.value = null;

    try {
      const api = new SyncPlayApiClient(apiBase, token);
      const room = await api.createRoom(input);

      // The join response is the full group state — the room AND the session.
      const joined = await api.joinRoom(room.group_id);
      currentRoom.value = joined.room;
      currentSession.value = joined.session;
      members.value = joined.session.activeUsers;

      // Establish WebSocket connection after successful join
      connectWs(apiBase, joined.room.group_id, token);
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to create room';
      throw e;
    } finally {
      isLoading.value = false;
    }
  }

  /**
   * Join an existing SyncPlay group by ID.
   * Establishes WebSocket connection on successful join.
   */
  async function joinRoom(apiBase: string, token: string, roomId: string): Promise<void> {
    // Fail fast if already in a room
    if (isInRoom.value) {
      error.value = 'Already in a room. Leave current room first.';
      return;
    }

    isLoading.value = true;
    error.value = null;

    try {
      const api = new SyncPlayApiClient(apiBase, token);

      // Join the room — the response carries the full group state (members
      // included), so no separate member fetch is needed or possible (S276).
      const joined = await api.joinRoom(roomId);
      currentRoom.value = joined.room;
      currentSession.value = joined.session;
      members.value = joined.session.activeUsers;

      // Establish WebSocket connection after successful join
      connectWs(apiBase, roomId, token);
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to join room';
      throw e;
    } finally {
      isLoading.value = false;
    }
  }

  /**
   * Leave the current SyncPlay group.
   * Closes WebSocket connection and clears state.
   */
  async function leaveRoom(apiBase: string, token: string): Promise<void> {
    if (!currentRoom.value) return;

    isLoading.value = true;
    error.value = null;

    try {
      const api = new SyncPlayApiClient(apiBase, token);
      await api.leaveRoom(currentRoom.value.group_id);

      // Disconnect WebSocket before clearing state
      disconnectWs();

      currentRoom.value = null;
      currentSession.value = null;
      members.value = [];
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to leave room';
      throw e;
    } finally {
      isLoading.value = false;
    }
  }

  /**
   * Send a local playback command to the group.
   * Playback transport is the WebSocket (`@phlix/syncplay` frames) — the REST
   * command route does not exist (v0.99.0 removed `sendCommand` from the API
   * client). No-op when the socket is not connected.
   */
   async function sendCommand(
     _apiBase: string,
     _token: string,
     type: PlaybackCommandType,
     options?: { position?: number; rate?: number },
   ): Promise<void> {
     if (!currentSession.value) return;

    // `issued_by`/`issued_at` were never read past here (the server derives the
    // member identity from the authenticated connection — SPEC.md §4), so the
    // local command carries exactly what dispatch consumes.
    const command: RemotePlaybackCommand = {
      type,
      // S293: `options.position` is SECONDS (the store-internal unit); the
      // wire unit is MILLISECONDS (phlix-syncplay SPEC.md:91). Convert at the
      // send boundary. `undefined` stays `undefined` so a play/pause without
      // a position never reaches `undefined * 1000` (NaN).
      position: options?.position !== undefined ? options.position * 1000 : undefined,
      rate: options?.rate,
    };

    if (!syncPlayClient) return;

    switch (command.type) {
      case 'play':
        syncPlayClient.sendPlay(command.position ?? 0);
        break;
      case 'pause':
        syncPlayClient.sendPause(command.position ?? 0);
        break;
      case 'seek':
        if (command.position !== undefined) {
          // phlix-tizen-098 (S-tizen-12): SPEC's from_position tells the
          // server WHERE THE SEEKER WAS; the old literal 0 fabricated a
          // start-of-group origin on every mid-playback seek. The honest
          // source is the store's group position view — ms wire unit, fed
          // verbatim (S293) by applyGroupState()/onRemoteCommand(). A
          // session without a usable view (absent/non-finite/negative)
          // degrades to 0 honestly: unknown origin, not a fake claim.
          const from = currentSession.value?.playbackPosition;
          const origin = from !== undefined && Number.isFinite(from) && from >= 0 ? from : 0;
          syncPlayClient.sendSeek(origin, command.position);
        }
        break;
      case 'sync':
        if (command.position !== undefined) {
          syncPlayClient.reportPosition(command.position, true);
        }
        break;
    }
  }

  /**
   * Refresh the current session state from the server.
   */
  async function refreshState(apiBase: string, token: string): Promise<void> {
    if (!currentSession.value) return;

    try {
      const api = new SyncPlayApiClient(apiBase, token);
      const session = await api.getState(currentSession.value.id);
      currentSession.value = session;
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to refresh state';
      throw e;
    }
  }

  /**
   * Refresh the members list from the server.
   */
  async function refreshMembers(apiBase: string, token: string): Promise<void> {
    if (!currentRoom.value) return;

    try {
      const api = new SyncPlayApiClient(apiBase, token);
      const membersList = await api.getMembers(currentRoom.value.group_id);
      members.value = membersList;
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to refresh members';
      throw e;
    }
  }

  /**
   * Fetch the list of public groups available to join.
   */
  async function fetchPublicRooms(apiBase: string, token: string): Promise<SyncPlayGroupListItem[]> {
    try {
      const api = new SyncPlayApiClient(apiBase, token);
      return await api.listGroups();
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to fetch public rooms';
      throw e;
    }
  }

  /**
   * Clear any error state.
   */
  function clearError(): void {
    error.value = null;
    wsError.value = null;
  }

  // ---- Return ---------------------------------------------------------------

  return {
    // State
    currentRoom,
    currentSession,
    members,
    error,
    isLoading,
    // S298: the hub-relay pending_command awaiting the load path.
    pendingPlayMedia,
    // WebSocket state
    wsConnected,
    wsReconnecting,
    // M-TIZEN-06 (W-min171): the visible-window retry seam + its observable
    // wait flag (tests drive a fake source; UI may show 'waiting' semantics).
    reconnectVisibilityReset,
    setSyncPlayVisibilitySource,
    // phlix-tizen-008 — online-edge seam; tests drive it beside the
    // visibility seam; nothing else reads it.
    setSyncPlayOnlineSource,
    // RT-104 (w13-L4): the liveness stamp is exported as the test/ops seam —
    // tests drive it beside setSyncPlayVisibilitySource; nothing else reads it.
    lastServerFrameAt,
    wsError,
    // T-15: cumulative count of frames outside the canonical syncplay_* set
    // (forward-compat signal; 0 means the hub only speaks known vocabulary).
    unknownFrameCount,
    // Computed
    isInRoom,
    isSynced,
    onlineMembers,
    syncStatus,
    // Actions
    createAndJoinRoom,
    joinRoom,
    leaveRoom,
    sendCommand,
    refreshState,
    refreshMembers,
    fetchPublicRooms,
    onRemoteCommand,
    clearError,
    // S298: hub-relay pending_command consumer pair.
    applyPendingPlayMedia,
    consumePendingPlayMedia,
    // WebSocket (internal but exposed for debugging)
    connectWs,
    disconnectWs,
  };
});