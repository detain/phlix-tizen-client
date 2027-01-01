/**
 * Samsung Tizen Remote Key Mapping
 * Maps Tizen key codes to unified action names.
 *
 * RETARGETED for the Vue 3 / @phlix/ui thin-consumer migration:
 * the arrow keys (LEFT/UP/RIGHT/DOWN) and ENTER are deliberately NOT
 * repeatable / immediate / handled here — @phlix/ui's `useSpatialNav`
 * owns D-pad navigation via its own `document` listener, and ENTER/click
 * is native focus activation. If RemoteManager also emitted/handled arrows
 * its key-repeat would fire phantom navigation actions on top of spatial-nav.
 *
 * S509 (AD-1) adds the 2020+ media-key codes the `tvinputdevice` registration
 * now makes reachable (10252 → PLAY_PAUSE) and names the digit keys DIGIT_0..9
 * as routing groundwork for a later commit buffer.
 *
 * M-TIZEN-09 (review tizen__gameux M1) retires the DEAD half of the vocabulary
 * and makes the transport taps live. Rule applied: a mapped key with no
 * consumer on EITHER side of the bridge is a lie in code — remove the mapping
 * (the key then reaches the webview/TV unhandled, which is the honest
 * behavior); a single press with a sensible action must emit it. Removed:
 * PREVIOUS + OPTIONS (no `usePlayerStore` seam anywhere in the pinned
 * @phlix/ui) and RED/GREEN/BLUE + MENU/INFO/TOOLS (swallowed, caption
 * a toast, accomplish nothing — MENU/INFO actively DENY the TV's own system
 * surfaces). CHANNEL_UP/DOWN KEPT: their immediate classification carries a
 * documented platform effect (stopping the live-TV zap — see the KEY_MAP note;
 * the review's M1 did not enumerate them). FAST_FORWARD/REWIND join IMMEDIATE
 * so the bridge's already-designed ±10 s single-tap seek (`tizenBridge.ts`
 * SEEK_STEP_SECONDS) fires; NEXT/VOLUME_UP/VOLUME_DOWN become immediate
 * single-step actions with real store seams (`next()`, `setVolume()`).
 * Held-FF cadence is throttled in `RemoteManager` (repeat interval 100 →
 * 500 ms), never a per-tick teleport.
 *
 * S535 (AD-22) makes that groundwork live: digits route through the shared
 * digit-commit buffer (`remote/DigitBuffer.ts`) and drain as the new
 * DIGIT_COMMIT action on the existing action channel. Digits stay OUT of
 * IMMEDIATE/HANDLED — while a typing target holds focus they must remain the
 * byte-identical passthrough (search inputs keep typing "1984").
 *
 * S-tizen-31 (finding phlix-tizen-040) — ADJUDICATED PARK on the go-to-time
 * consumer, recorded so the dead affordance is a decision, not an oversight.
 * DIGIT_COMMIT still has NO production consumer: typing "1425" commits a burst
 * the app drops in silence. The routing is KEPT LIVE as the enablement seam
 * (one press-channel, one vocabulary — deleting it would re-litigate the
 * S509/S535 groundwork), and the blocker that originally parked the feature
 * is RETIRED: the pinned @phlix/ui exposes `seekTo` (seconds) on its player
 * store — ChaptersPage already calls it — so absolute seek is available. The
 * remaining half of go-to-time (turning a committed digit string into a
 * seekTo) is a bridge-side consumer OUTSIDE this file and RemoteManager;
 * NOTHING here must change to enable it. Until that consumer lands, the
 * silent-action law below stands as written: a committed burst echoes nothing
 * the app does not do.
 *
 * S-tizen-006 (finding tizen-006, owner ruling "wire tizen6" 2026-12-31)
 * RE-ADDS GREEN (404): M-TIZEN-09 retired it because a mapped key with no
 * consumer is a lie in code — and that verdict still stands for RED (403) and
 * BLUE (406), which remain out. GREEN now has a real consumer: on the player
 * route it opens the PlaybackMenuOverlay, the entry point that finally reaches
 * the orphaned chapters/audio-tracks/subtitle-tracker routes. The retirement
 * rule is honored in both directions: the name is back ONLY because the action
 * exists, and pressing it anywhere else stays honestly swallowed by the
 * bridge's live-gate (no act, no echo — `lastGreenWasLive`).
 *
 * S-tizen-004 (finding tizen-004 [High]) closes the type hole the whole trail
 * above kept working AROUND. `ActionName` used to be `export type ActionName =
 * string`, so every set, list, KEY_MAP value and display row below admitted ANY
 * string: a typo ('PALY') compiled silently and became a runtime no-op, and the
 * bridge's action switch could only be policed by a hand-maintained census test.
 * It is now the closed literal union `KNOWN_ACTION_NAMES` plus the
 * `UNKNOWN_<code>` escape, so the compiler — not a reviewer — refuses an
 * undeclared name, and `tizenBridge.ts` can narrow its switch with a type guard
 * instead of an assertion.
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

/**
 * THE closed remote-action vocabulary (S-tizen-004 / finding tizen-004).
 *
 * One entry per name the app can actually dispatch, in KEY_MAP order. This
 * tuple is the SINGLE source of the union below: `ActionName` is its element
 * type plus the `UNKNOWN_<code>` escape, so a name that exists nowhere here
 * cannot be written into KEY_MAP, into a classification set, into a display
 * row, into the bridge's BRIDGED/NON_BRIDGED lists, or into an `ActionEvent`
 * — the compiler refuses it (that is the whole cure: the old `= string` alias
 * let every one of those sites accept a typo and turn it into a silent
 * runtime no-op). Exported so `KeyMapping.test.ts` can census it against
 * `KEY_MAP` at runtime (the union itself is invisible to a running test).
 */
export const KNOWN_ACTION_NAMES = [
  'LEFT',
  'UP',
  'RIGHT',
  'DOWN',
  'ENTER',
  'BACK',
  'HOME',
  'PLAY',
  'STOP',
  'PAUSE',
  'FAST_FORWARD',
  'REWIND',
  'NEXT',
  'YELLOW',
  'GREEN',
  'VOLUME_UP',
  'VOLUME_DOWN',
  'MUTE',
  'PLAY_PAUSE',
  'CHANNEL_UP',
  'CHANNEL_DOWN',
  'DIGIT_0',
  'DIGIT_1',
  'DIGIT_2',
  'DIGIT_3',
  'DIGIT_4',
  'DIGIT_5',
  'DIGIT_6',
  'DIGIT_7',
  'DIGIT_8',
  'DIGIT_9',
  'DIGIT_COMMIT'
] as const;

/** Every name the vocabulary declares (no `UNKNOWN_<code>` escape). */
export type KnownActionName = (typeof KNOWN_ACTION_NAMES)[number];

/**
 * The honest token for a key code nobody mapped: `mapKeyCode` names it, and
 * RemoteManager's `keydown`/`keyup` observations and the immediate-floor
 * ledger carry it at runtime. It stays part of `ActionName` — dropping it
 * would force a cast at every unmapped-key site, which is the lie in the
 * other direction.
 */
export type UnknownActionName = `UNKNOWN_${number}`;

/** A remote action name: a declared vocabulary entry, or an unmapped key. */
export type ActionName = KnownActionName | UnknownActionName;

const KEY_MAP: Record<number, KnownActionName> = {
  // Navigation (kept in the code map for logging, but NOT classified as
  // repeatable/immediate/handled — spatial-nav owns these).
  37: 'LEFT',
  38: 'UP',
  39: 'RIGHT',
  40: 'DOWN',
  13: 'ENTER',
  10009: 'BACK', // Samsung back button
  36: 'HOME', // Home button

  // Playback control
  415: 'PLAY',
  413: 'STOP',
  19: 'PAUSE',
  417: 'FAST_FORWARD',
  412: 'REWIND',
  425: 'NEXT',
  // PREVIOUS (424) REMOVED (M-TIZEN-09): no `previous` seam exists on the
  // pinned @phlix/ui usePlayerStore surface (grep both-sides: store d.ts/chunk
  // 0 hits; the PlayerPage binds no previoustrack producer). Dead mapping.

  // Color buttons (M-TIZEN-09): RED/BLUE (403/406) stay OUT — still no
  // consumer on either side of the bridge (swallowed + a caption toast = the
  // lie the review names). YELLOW is the live quality-menu key. GREEN (404)
  // REJOINED at S-tizen-006 (owner ruling "wire tizen6"): the playback-menu
  // overlay it drives is the consumer the retirement demanded. The `Colors`
  // platform registration (S509) already covers the whole four-color family,
  // so no registerKeys change rides this.
  405: 'YELLOW',
  404: 'GREEN',

  // Volume
  1028: 'VOLUME_UP',
  1029: 'VOLUME_DOWN',
  1025: 'MUTE',

  // MENU (10282) / INFO (18) / TOOLS (113) REMOVED (M-TIZEN-09): zero
  // consumers both-sides; swallowing MENU/INFO additionally denies Samsung's
  // own system menu, and codes 18/113 collide with the desktop Alt/F2
  // keydowns that dev sessions receive.

  // Digit keys (S509 groundwork, LIVE since S535/AD-22): named DIGIT_0..DIGIT_9,
  // RemoteManager feeds them to the shared digit-commit buffer when the event
  // target is NOT a typing target; the buffer drains as ONE DIGIT_COMMIT action.
  // Still deliberately NOT in IMMEDIATE / HANDLED, so RemoteManager never
  // preventDefaults them — while an INPUT/TEXTAREA/contenteditable holds focus a
  // text input keeps typing "1984" byte-identically (the bypass is hard law).
  // S-tizen-31 (finding phlix-tizen-040): the drain's go-to-time consumer is
  // ADJUDICATED PARKED (see the silent-action law below) — kept as live
  // groundwork awaiting a bridge-side consumer outside these two files.
  48: 'DIGIT_0',
  49: 'DIGIT_1',
  50: 'DIGIT_2',
  51: 'DIGIT_3',
  52: 'DIGIT_4',
  53: 'DIGIT_5',
  54: 'DIGIT_6',
  55: 'DIGIT_7',
  56: 'DIGIT_8',
  57: 'DIGIT_9',

  // Tizen specific
  //
  // S-tizen-11 (finding phlix-tizen-013) — ADJUDICATED KEEP. Code 66 is also the
  // desktop 'B' key, and some Samsung hosts deliver it in the KEY_ENTER class;
  // it was removed-and-reinstated history because real hosts demonstrably deliver
  // 66 for the physical play/pause toggle (it is one of the M-TIZEN-26 review-M2
  // alias codes 415/19/66/10252 — dropping it would SILENCE the transport key on
  // those devices, the opposite of honest). The fixable half of the finding is
  // therefore not the mapping but the LANE: while a typing target (INPUT/
  // TEXTAREA/contenteditable) holds focus, 66 is a character the field must
  // receive, and RemoteManager gates it out of the immediate lane via
  // isCharacterCollisionCode below — byte-identical passthrough, the same posture
  // the digits' "1984" law keeps. The 66-as-ENTER class on non-typing focus stays
  // a documented device-inherent residual (the dedicated tvinputdevice
  // MediaPlayPause 10252 is the registration-backed path).
  66: 'PLAY_PAUSE',
  // OPTIONS (79) REMOVED (M-TIZEN-09): never classified (never emitted an
  // action, never preventDefaulted) — a mapped name with zero consumers. 79 is
  // also the desktop 'O' keyCode that @phlix/ui's skipOutro shortcut rides.

  // Media-transport / channel keys registered via `tvinputdevice` (S509): 10252 is
  // the dedicated MediaPlayPause toggle (aliased onto PLAY_PAUSE); 427/428 are the
  // NextChannel/PreviousChannel codes. PLAY/STOP/PAUSE/FF/REWIND/NEXT already
  // resolve via the classic codes above, so S509 added only these gaps.
  //
  // M-TIZEN-09 KEPT the channel pair (unlike the other dead names): their
  // consumer is NEGATIVE — the documented defensive swallow (DEVELOPER.md
  // "claiming the channel keys as immediate also stops a registered channel
  // press from zapping the app to live TV"). The preventDefault IS the
  // feature; no functional action exists and none was invented here.
  // Toast honesty (M-TIZEN-01, W-min170): the caption no longer lies —
  // CHANNEL_UP/CHANNEL_DOWN join DIGIT_COMMIT in KeyMapping.isSilentAction,
  // so the swallow stays invisible to the viewer, as it should be.
  10252: 'PLAY_PAUSE',
  427: 'CHANNEL_UP',
  428: 'CHANNEL_DOWN'
};

// Held-key repeat: ONLY the seek accelerators. M-TIZEN-09 removed NEXT/
// PREVIOUS/VOLUME_* from this set — "hold to repeat a track skip / volume step"
// has no ui idiom and only produced 10 Hz actions into a default arm. FF/REW
// stay repeatable AND join IMMEDIATE below: the press taps one ±10 s step,
// holding past the delay adds 30 s steps at the throttled cadence. Arrows are
// intentionally out — spatial-nav handles repeat navigation itself.
const REPEATABLE_ACTIONS: ReadonlySet<ActionName> = new Set<ActionName>([
  'FAST_FORWARD',
  'REWIND'
]);

// Immediate (fire on keydown). BACK/HOME/PLAY/STOP/PAUSE are bridged to the
// player/router. ENTER intentionally removed — native focus activation.
// M-TIZEN-09 (review tizen__gameux M1): the transport taps land HERE. A lone
// FF/REW press has a sensible action (the ±10 s seek jump the bridge was
// already designed for), so keeping it repeatable-only made the single press
// a silent no-op; NEXT/VOLUME_UP/VOLUME_DOWN join with real store seams. The
// choice is set membership on the existing emit-on-keydown branch
// (RemoteManager.ts isImmediate), NOT a new keyup-repeat-detector state
// machine — zero invention beyond classification.
const IMMEDIATE_ACTIONS: ReadonlySet<ActionName> = new Set<ActionName>([
  'BACK',
  'HOME',
  'PLAY',
  'STOP',
  'PAUSE',
  'PLAY_PAUSE',
  'FAST_FORWARD',
  'REWIND',
  'NEXT',
  'VOLUME_UP',
  'VOLUME_DOWN',
  'MUTE',
  // Defensive swallow (see the 427/428 KEY_MAP note): immediate+handled means
  // RemoteManager preventDefaults them, which is the documented live-TV-zap
  // guard. No bridge case exists — the ACTION is not the point, the SWALLOW is.
  'CHANNEL_UP',
  'CHANNEL_DOWN',
  'YELLOW',
  // S-tizen-006: a single press opens (or closes) the playback menu — the
  // same immediate single-tap idiom YELLOW uses for the quality flyout.
  'GREEN'
]);

/**
 * Review M2 — FUNCTIONAL FLOOR GROUPS for the immediate-action floor.
 * PLAY (keyCode 415), PAUSE (19) and PLAY_PAUSE (66 + tvinputdevice 10252)
 * are three WIRE NAMES for ONE physical operation: every consumer maps them
 * to the same player toggle. Samsung remotes and the `tvinputdevice` lane
 * demonstrably deliver several of these codes for a single press, and a
 * floor keyed by wire name suppressed none of that — one click could emit
 * up to three toggling actions (net-zero or state thrash, the review's flood).
 * Metering the floor under ONE group representative makes the alias burst a
 * single press exactly once per window, per what the user actually did.
 * Only semantically identical names share a group; STOP keeps its own meter.
 */
const IMMEDIATE_FLOOR_GROUP: Partial<Record<ActionName, ActionName>> = {
  PLAY: 'PLAY_PAUSE',
  PAUSE: 'PLAY_PAUSE',
  PLAY_PAUSE: 'PLAY_PAUSE',
};

// Digit actions (S509 naming; since S535 routed into the shared digit-commit
// buffer). Predicate-exposed; kept OUT of IMMEDIATE/HANDLED on purpose — they
// must not be preventDefaulted while a text field has focus (see KEY_MAP digits
// note). The digit names are the ONE vocabulary: key codes 48–57 map to these,
// voice digit phrases resolve to these, and RemoteManager.pressDigit accepts
// these; the joined burst commits as the DIGIT_COMMIT action below.
export const DIGIT_ACTION_NAMES = [
  'DIGIT_0',
  'DIGIT_1',
  'DIGIT_2',
  'DIGIT_3',
  'DIGIT_4',
  'DIGIT_5',
  'DIGIT_6',
  'DIGIT_7',
  'DIGIT_8',
  'DIGIT_9'
] as const satisfies readonly ActionName[];

/** One named digit key (S509 vocabulary; the voice phrase list reuses this). */
export type DigitActionName = (typeof DIGIT_ACTION_NAMES)[number];

const DIGIT_ACTIONS: ReadonlySet<ActionName> = new Set<ActionName>(DIGIT_ACTION_NAMES);

// S535 (AD-22): the single action a digit-burst drain emits on the existing
// action channel. Not a key code — a named vocabulary entry like DIGIT_* was
// (one vocabulary, no forked names).
const DIGIT_COMMIT_ACTION: KnownActionName = 'DIGIT_COMMIT';

/**
 * M-TIZEN-01 (W-min170): the SILENT-action law. These actions have NO positive
 * consumer — their classification exists only to SWALLOW a key (DIGIT_COMMIT is
 * the buffer drain whose go-to-time consumer is ADJUDICATED PARKED by S-tizen-31
 * (finding phlix-tizen-040): the commit is real, the seek is not yet built —
 * captioning it would advertise an action that never happens, and the ui-side
 * absolute-seek blocker is already retired (seekTo ships on the pinned store),
 * so the remaining enablement is purely the parked bridge-side consumer;
 * CHANNEL_UP/CHANNEL_DOWN are the
 * documented defensive zap-guard, M-TIZEN-09: the preventDefault IS the feature).
 * The toast surface must not caption them: echoing "Channel Up" for a press the
 * app deliberately drops tells the viewer something functional happened, and it
 * did not. Display rows stay (vocabulary/registry truth), captions do not.
 * Predicate exposed so the ONE set is the single source (caption layer and any
 * future echo surface consume this, never re-enumerate).
 */
const SILENT_ACTIONS: ReadonlySet<ActionName> = new Set<ActionName>([
  DIGIT_COMMIT_ACTION,
  'CHANNEL_UP',
  'CHANNEL_DOWN'
]);

// Keys for which RemoteManager calls preventDefault. Arrows + ENTER are NOT
// here, so the browser/spatial-nav receive them unimpeded.
const HANDLED_ACTIONS: ReadonlySet<ActionName> = new Set<ActionName>([
  ...REPEATABLE_ACTIONS,
  ...IMMEDIATE_ACTIONS
]);

/**
 * S-tizen-11 (finding phlix-tizen-013) — the CHARACTER-COLLISION set: mapped key
 * CODES that are also character keys a focused text field must receive. This is
 * the ONE vocabulary for the immediate-lane typing-target gate
 * (RemoteManager.isCharacterCollisionCode consumers): a code in this set, on a
 * typing target, is treated exactly like a digit under the "1984" law — no
 * action emit, no preventDefault, no hold arm — while every non-collision
 * transport/volume code keeps firing (a remote PLAY or VOLUME press during a
 * search must still work). 66 ('B' → PLAY_PAUSE) is the only member: the pin
 * in tests/unit/KeyMapping.test.ts holds the set EXACTLY at {66}, so any
 * future membership change (a new gated code, e.g. gating the dedicated
 * 10252) must consciously update that pin. A future character-bearing
 * mapping left UNGATED is not convicted by any test — that opt-in check
 * stays a review responsibility, not a machine guarantee.
 */
const CHARACTER_COLLISION_CODES: ReadonlySet<number> = new Set([66]);

/**
 * One display row per vocabulary name (S-tizen-004): typed
 * `Record<KnownActionName, string>`, so a NEW action name that reaches the
 * union without a row here fails vue-tsc — the caption surface can no longer
 * be quietly half-covered. The retired M-TIZEN-09 names are deliberately NOT
 * in the union, so they correctly have no row.
 */
const DISPLAY_NAMES: Record<KnownActionName, string> = {
  LEFT: 'Left Arrow',
  RIGHT: 'Right Arrow',
  UP: 'Up Arrow',
  DOWN: 'Down Arrow',
  ENTER: 'OK',
  BACK: 'Back',
  HOME: 'Home',
  PLAY: 'Play',
  STOP: 'Stop',
  PAUSE: 'Pause',
  FAST_FORWARD: 'Fast Forward',
  REWIND: 'Rewind',
  NEXT: 'Next',
  YELLOW: 'Yellow',
  // S-tizen-006: GREEN rejoined the vocabulary WITH its consumer (see the
  // KEY_MAP note); the row is live, not vocabulary-only.
  GREEN: 'Green',
  // M-TIZEN-09: PREVIOUS/RED/BLUE/MENU/INFO/TOOLS/CHANNEL_UP/
  // CHANNEL_DOWN display rows removed with their mappings — no key produces
  // the action and no voice phrase reads these labels any more. (GREEN was
  // in that retirement batch and came back at S-tizen-006.)
  VOLUME_UP: 'Volume Up',
  VOLUME_DOWN: 'Volume Down',
  MUTE: 'Mute',
  PLAY_PAUSE: 'Play/Pause',
  // KEPT with the defensive channel swallow (M-TIZEN-09) — see KEY_MAP note;
  // captions for these are suppressed by the SILENT_ACTIONS law (M-TIZEN-01),
  // the rows stay as vocabulary truth (display names are not an echo promise).
  CHANNEL_UP: 'Channel Up',
  CHANNEL_DOWN: 'Channel Down',
  DIGIT_0: '0',
  DIGIT_1: '1',
  DIGIT_2: '2',
  DIGIT_3: '3',
  DIGIT_4: '4',
  DIGIT_5: '5',
  DIGIT_6: '6',
  DIGIT_7: '7',
  DIGIT_8: '8',
  DIGIT_9: '9',
  // S535 display need (re-derived: ActionToastOverlay captions the actions it
  // echoes via getDisplayName — with the M-TIZEN-01 exception: SILENT_ACTIONS
  // keep their row as vocabulary but are never echoed), and the buffer's drain
  // is an action): one honest label for the joined-digit commit. The digit rows
  // above double as the voice phrase source, so digits keep their plain numerals
  // here.
  DIGIT_COMMIT: 'Digits'
};

const KeyMapping = {
  KEY_MAP,

  /** The single digit-burst drain action (S535) — part of the ONE vocabulary. */
  DIGIT_COMMIT: DIGIT_COMMIT_ACTION,

  /** Map Tizen key code to action name. */
  mapKeyCode(keyCode: number): ActionName {
    // The interpolation is a `number` (not a literal), so TS widens the template
    // to `string`; the shape is nonetheless exactly `UNKNOWN_${number}`.
    return KEY_MAP[keyCode] || (`UNKNOWN_${keyCode}` as UnknownActionName);
  },

  /** Whether the action repeats while held (seek accel / volume). */
  isRepeatable(action: ActionName): boolean {
    return REPEATABLE_ACTIONS.has(action);
  },

  /** Whether the action fires immediately on keydown. */
  isImmediate(action: ActionName): boolean {
    return IMMEDIATE_ACTIONS.has(action);
  },

  /**
   * The key the M-TIZEN-26 immediate floor is metered under (review M2):
   * wire-name aliases of one physical action collapse to their group
   * representative; every other name meters itself. EMISSION still uses the
   * true action name — only the suppression ledger is grouped.
   */
  floorGroup(action: ActionName): ActionName {
    return IMMEDIATE_FLOOR_GROUP[action] ?? action;
  },

  /** Whether the action is one of the named digit keys (S509 routing groundwork). */
  isDigit(action: ActionName): boolean {
    return DIGIT_ACTIONS.has(action);
  },

  /**
   * Whether a key CODE is a character key a focused text field must receive
   * (S-tizen-11): the immediate lane's typing-target gate consults this — keyed
   * by CODE, never by action name, so the dedicated tvinputdevice PLAY_PAUSE
   * (10252, not a character) still fires while typing. See CHARACTER_COLLISION_CODES.
   */
  isCharacterCollisionCode(keyCode: number): boolean {
    return CHARACTER_COLLISION_CODES.has(keyCode);
  },

  /** The digit char ('0'..'9') a DIGIT_* action carries, or null (S535 buffer feed). */
  digitValue(action: ActionName): string | null {
    if (!DIGIT_ACTIONS.has(action)) return null;
    return action.slice('DIGIT_'.length);
  },

  /** Whether RemoteManager should preventDefault for this action. */
  isHandled(action: ActionName): boolean {
    return HANDLED_ACTIONS.has(action);
  },

  /** Human-readable display name for an action. */
  getDisplayName(action: ActionName): string {
    if (action in DISPLAY_NAMES) {
      // The `in` test above is the proof this token has a row; `UNKNOWN_<code>`
      // never passes it, so the narrowed read below cannot miss.
      return DISPLAY_NAMES[action as KnownActionName];
    }
    return action;
  },

  /**
   * Whether the action must stay uncaptioned by echo surfaces (M-TIZEN-01) —
   * negative consumers only; see the SILENT_ACTIONS note.
   */
  isSilentAction(action: ActionName): boolean {
    return SILENT_ACTIONS.has(action);
  }
};

export default KeyMapping;
