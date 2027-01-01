import { describe, it, expect } from 'vitest';
import KeyMapping, {
  DIGIT_ACTION_NAMES,
  KNOWN_ACTION_NAMES,
  type ActionName,
  type KnownActionName
} from '@/remote/KeyMapping';

/**
 * S-tizen-004 (finding tizen-004) — `ActionName` is now a CLOSED literal union,
 * so a retired or invented name no longer compiles at a call site: that IS the
 * cure. The fall-through pins below deliberately probe the predicates with such
 * names (the runtime defense-in-depth the M-TIZEN-09/M-TIZEN-01 audit keeps),
 * so they cross the boundary through this one cast, which names the intent
 * instead of hiding it in an unexplained `as`.
 */
const outOfVocabulary = (name: string): ActionName => name as ActionName;

describe('KeyMapping', () => {
  describe('mapKeyCode', () => {
    it('maps known Samsung key codes to action names', () => {
      expect(KeyMapping.mapKeyCode(415)).toBe('PLAY');
      expect(KeyMapping.mapKeyCode(413)).toBe('STOP');
      expect(KeyMapping.mapKeyCode(19)).toBe('PAUSE');
      expect(KeyMapping.mapKeyCode(417)).toBe('FAST_FORWARD');
      expect(KeyMapping.mapKeyCode(412)).toBe('REWIND');
      expect(KeyMapping.mapKeyCode(10009)).toBe('BACK');
      expect(KeyMapping.mapKeyCode(36)).toBe('HOME');
      expect(KeyMapping.mapKeyCode(37)).toBe('LEFT');
      expect(KeyMapping.mapKeyCode(38)).toBe('UP');
      expect(KeyMapping.mapKeyCode(39)).toBe('RIGHT');
      expect(KeyMapping.mapKeyCode(40)).toBe('DOWN');
      expect(KeyMapping.mapKeyCode(13)).toBe('ENTER');
      expect(KeyMapping.mapKeyCode(1028)).toBe('VOLUME_UP');
      expect(KeyMapping.mapKeyCode(1029)).toBe('VOLUME_DOWN');
      expect(KeyMapping.mapKeyCode(1025)).toBe('MUTE');
    });

    it('returns UNKNOWN_{keyCode} for unknown key codes', () => {
      expect(KeyMapping.mapKeyCode(999)).toBe('UNKNOWN_999');
      expect(KeyMapping.mapKeyCode(0)).toBe('UNKNOWN_0');
      expect(KeyMapping.mapKeyCode(-1)).toBe('UNKNOWN_-1');
    });
  });

  describe('isRepeatable', () => {
    // M-TIZEN-09 (review tizen__gameux M1): the repeatable set is the SEEK
    // ACCELERATORS ALONE. NEXT/PREVIOUS/VOLUME_* leave it — a held track-skip
    // or volume key repeating at the interval cadence was a 10 Hz action storm
    // into a default arm; one press is one discrete step (immediate, below).
    it('returns true for the seek-accelerator actions', () => {
      expect(KeyMapping.isRepeatable('FAST_FORWARD')).toBe(true);
      expect(KeyMapping.isRepeatable('REWIND')).toBe(true);
    });

    it('returns false for single-step and non-repeat actions', () => {
      expect(KeyMapping.isRepeatable('NEXT')).toBe(false);
      expect(KeyMapping.isRepeatable('VOLUME_UP')).toBe(false);
      expect(KeyMapping.isRepeatable('VOLUME_DOWN')).toBe(false);
      expect(KeyMapping.isRepeatable('PLAY')).toBe(false);
      expect(KeyMapping.isRepeatable('PAUSE')).toBe(false);
      expect(KeyMapping.isRepeatable('STOP')).toBe(false);
      expect(KeyMapping.isRepeatable('BACK')).toBe(false);
      expect(KeyMapping.isRepeatable('HOME')).toBe(false);
      expect(KeyMapping.isRepeatable('LEFT')).toBe(false);
      expect(KeyMapping.isRepeatable('ENTER')).toBe(false);
    });
  });

  describe('isImmediate', () => {
    it('returns true for immediate actions', () => {
      expect(KeyMapping.isImmediate('PLAY')).toBe(true);
      expect(KeyMapping.isImmediate('PAUSE')).toBe(true);
      expect(KeyMapping.isImmediate('STOP')).toBe(true);
      expect(KeyMapping.isImmediate('BACK')).toBe(true);
      expect(KeyMapping.isImmediate('HOME')).toBe(true);
      expect(KeyMapping.isImmediate('PLAY_PAUSE')).toBe(true);
      expect(KeyMapping.isImmediate('YELLOW')).toBe(true);
      // S-tizen-006 (owner ruling "wire tizen6"): GREEN rejoined the
      // vocabulary WITH its consumer — the player-route playback menu.
      expect(KeyMapping.isImmediate('GREEN')).toBe(true);
      expect(KeyMapping.isImmediate('MUTE')).toBe(true);
      // M-TIZEN-09: the transport taps join the immediate vocabulary — a lone
      // FF/REW press emits the bridge's already-designed ±10 s seek step
      // (repeatable AND immediate: hold still adds ±30 s steps).
      expect(KeyMapping.isImmediate('FAST_FORWARD')).toBe(true);
      expect(KeyMapping.isImmediate('REWIND')).toBe(true);
      expect(KeyMapping.isImmediate('NEXT')).toBe(true);
      expect(KeyMapping.isImmediate('VOLUME_UP')).toBe(true);
      expect(KeyMapping.isImmediate('VOLUME_DOWN')).toBe(true);
    });

    it('returns false for unclassified and retired actions', () => {
      // LEFT/ENTER stay spatial-nav/native-owned; RED/BLUE/MENU/INFO/TOOLS
      // were RETIRED with their mappings (M-TIZEN-09) and stay out — GREEN
      // rejoined at S-tizen-006 with a real consumer (the playback menu).
      expect(KeyMapping.isImmediate('LEFT')).toBe(false);
      expect(KeyMapping.isImmediate('ENTER')).toBe(false);
      expect(KeyMapping.isImmediate(outOfVocabulary('RED'))).toBe(false);
      expect(KeyMapping.isImmediate(outOfVocabulary('BLUE'))).toBe(false);
      expect(KeyMapping.isImmediate(outOfVocabulary('MENU'))).toBe(false);
      expect(KeyMapping.isImmediate(outOfVocabulary('INFO'))).toBe(false);
      expect(KeyMapping.isImmediate(outOfVocabulary('TOOLS'))).toBe(false);
    });
  });

  describe('isSilentAction — the M-TIZEN-01/M-TIZEN-32 one-set law', () => {
    it('names exactly the silent trio', () => {
      expect(KeyMapping.isSilentAction('DIGIT_COMMIT')).toBe(true);
      expect(KeyMapping.isSilentAction('CHANNEL_UP')).toBe(true);
      expect(KeyMapping.isSilentAction('CHANNEL_DOWN')).toBe(true);
    });

    it('refuses everything a viewer could believe was echoed', () => {
      // Immediate consumer actions:
      const echoed: ActionName[] = ['PLAY', 'PAUSE', 'STOP', 'BACK', 'HOME', 'NEXT', 'VOLUME_UP', 'MUTE', 'FAST_FORWARD', 'REWIND'];
      for (const key of echoed) {
        expect(KeyMapping.isSilentAction(key), key).toBe(false);
      }
      // Digits themselves are NOT silent (they are plain numeral input echoes
      // while typing is impossible… they never caption because RemoteManager
      // does not emit them as actions — the SILENT set covers the drain only):
      expect(KeyMapping.isSilentAction('DIGIT_5')).toBe(false);
      // Unknown mappings are not silent either (a future mapping must opt in
      // by name — the set is exhaustive-by-review, never by catch-all):
      expect(KeyMapping.isSilentAction('UNKNOWN_99999')).toBe(false);
    });

    it('every silent action still keeps a display row (vocabulary, not echo)', () => {
      expect(KeyMapping.getDisplayName('DIGIT_COMMIT')).toBe('Digits');
      expect(KeyMapping.getDisplayName('CHANNEL_UP')).toBe('Channel Up');
      expect(KeyMapping.getDisplayName('CHANNEL_DOWN')).toBe('Channel Down');
    });

    it('the channel pair stays immediate+handled — silencing the caption did not change the swallow', () => {
      for (const key of ['CHANNEL_UP', 'CHANNEL_DOWN'] as const) {
        expect(KeyMapping.isImmediate(key), key).toBe(true);
        expect(KeyMapping.isHandled(key), key).toBe(true);
      }
    });
  });

  describe('isHandled', () => {    it('returns true for handled actions (union of repeatable and immediate)', () => {
      // From repeatable
      expect(KeyMapping.isHandled('FAST_FORWARD')).toBe(true);
      expect(KeyMapping.isHandled('REWIND')).toBe(true);
      // From immediate (M-TIZEN-09: volume + next are immediate now)
      expect(KeyMapping.isHandled('VOLUME_UP')).toBe(true);
      expect(KeyMapping.isHandled('NEXT')).toBe(true);
      expect(KeyMapping.isHandled('MUTE')).toBe(true);
      expect(KeyMapping.isHandled('PLAY')).toBe(true);
      expect(KeyMapping.isHandled('BACK')).toBe(true);
    });

    it('returns false for unhandled actions (arrows, enter, retired keys)', () => {
      expect(KeyMapping.isHandled('LEFT')).toBe(false);
      expect(KeyMapping.isHandled('UP')).toBe(false);
      expect(KeyMapping.isHandled('RIGHT')).toBe(false);
      expect(KeyMapping.isHandled('DOWN')).toBe(false);
      expect(KeyMapping.isHandled('ENTER')).toBe(false);
      // Retired by M-TIZEN-09: no longer mapped AND no longer swallowed —
      // their codes reach the webview/system unhandled (honest pass-through).
      expect(KeyMapping.isHandled(outOfVocabulary('RED'))).toBe(false);
      expect(KeyMapping.isHandled(outOfVocabulary('MENU'))).toBe(false);
      expect(KeyMapping.isHandled(outOfVocabulary('INFO'))).toBe(false);
    });
  });

  describe('getDisplayName', () => {
    it('returns display name for known actions', () => {
      expect(KeyMapping.getDisplayName('LEFT')).toBe('Left Arrow');
      expect(KeyMapping.getDisplayName('RIGHT')).toBe('Right Arrow');
      expect(KeyMapping.getDisplayName('UP')).toBe('Up Arrow');
      expect(KeyMapping.getDisplayName('DOWN')).toBe('Down Arrow');
      expect(KeyMapping.getDisplayName('ENTER')).toBe('OK');
      expect(KeyMapping.getDisplayName('BACK')).toBe('Back');
      expect(KeyMapping.getDisplayName('HOME')).toBe('Home');
      expect(KeyMapping.getDisplayName('PLAY')).toBe('Play');
      expect(KeyMapping.getDisplayName('STOP')).toBe('Stop');
      expect(KeyMapping.getDisplayName('PAUSE')).toBe('Pause');
      expect(KeyMapping.getDisplayName('FAST_FORWARD')).toBe('Fast Forward');
      expect(KeyMapping.getDisplayName('REWIND')).toBe('Rewind');
      expect(KeyMapping.getDisplayName('NEXT')).toBe('Next');
      expect(KeyMapping.getDisplayName('YELLOW')).toBe('Yellow');
      expect(KeyMapping.getDisplayName('GREEN')).toBe('Green');
      expect(KeyMapping.getDisplayName('VOLUME_UP')).toBe('Volume Up');
      expect(KeyMapping.getDisplayName('VOLUME_DOWN')).toBe('Volume Down');
      expect(KeyMapping.getDisplayName('MUTE')).toBe('Mute');
      expect(KeyMapping.getDisplayName('PLAY_PAUSE')).toBe('Play/Pause');
    });

    // M-TIZEN-09: retired vocabulary has NO display row — the names fall
    // through to the raw-token arm, and the KEY_MAP pins below prove no key
    // can even produce them. A caption for a dead key was part of the lie.
    // (GREEN left this list at S-tizen-006 — re-added WITH its consumer.)
    it('has no display rows for the retired M-TIZEN-09 actions', () => {
      for (const dead of ['PREVIOUS', 'RED', 'BLUE', 'MENU', 'INFO', 'TOOLS']) {
        expect(KeyMapping.getDisplayName(outOfVocabulary(dead))).toBe(dead);
      }
    });

    it('returns the action itself for unknown actions (lines 160-164)', () => {
      expect(KeyMapping.getDisplayName(outOfVocabulary('CUSTOM_ACTION'))).toBe('CUSTOM_ACTION');
      expect(KeyMapping.getDisplayName('UNKNOWN_123')).toBe('UNKNOWN_123');
      expect(KeyMapping.getDisplayName(outOfVocabulary('FOO_BAR'))).toBe('FOO_BAR');
    });
  });

  describe('KEY_MAP', () => {
    it('contains all expected key codes', () => {
      const keys = Object.keys(KeyMapping.KEY_MAP);
      // Navigation
      expect(keys).toContain('37'); // LEFT
      expect(keys).toContain('38'); // UP
      expect(keys).toContain('39'); // RIGHT
      expect(keys).toContain('40'); // DOWN
      expect(keys).toContain('13'); // ENTER
      expect(keys).toContain('10009'); // BACK
      expect(keys).toContain('36'); // HOME
      // Playback
      expect(keys).toContain('415'); // PLAY
      expect(keys).toContain('413'); // STOP
      expect(keys).toContain('19'); // PAUSE
      expect(keys).toContain('417'); // FF
      expect(keys).toContain('412'); // REW
      expect(keys).toContain('425'); // NEXT
      // Color buttons — YELLOW (M-TIZEN-09) + GREEN (S-tizen-006 re-add)
      expect(keys).toContain('405'); // YELLOW
      expect(keys).toContain('404'); // GREEN — playback menu (S-tizen-006)
      // Volume
      expect(keys).toContain('1028'); // VOLUME_UP
      expect(keys).toContain('1029'); // VOLUME_DOWN
      expect(keys).toContain('1025'); // MUTE
      // Digits
      expect(keys).toContain('48'); // 0
      expect(keys).toContain('49'); // 1
      expect(keys).toContain('57'); // 9
      // Tizen specific
      expect(keys).toContain('66'); // PLAY_PAUSE
    });

    // M-TIZEN-09 (review tizen__gameux M1) — the dead half of the vocabulary
    // is ABSENT from the map: a mapping with zero consumers on both sides of
    // the bridge is a lie in code. These codes now resolve to UNKNOWN_* and
    // pass through RemoteManager unhandled (native/system behavior).
    it('drops the dead-key codes from KEY_MAP (dead mapping = lie in code)', () => {
      const keys = Object.keys(KeyMapping.KEY_MAP);
      expect(keys).not.toContain('424'); // PREVIOUS — no store seam both-sides
      expect(keys).not.toContain('403'); // RED
      // 404 GREEN REJOINED the map at S-tizen-006 (owner ruling "wire
      // tizen6") — it has a consumer now, so its absence would be the lie.
      expect(keys).not.toContain('406'); // BLUE
      expect(keys).not.toContain('10282'); // MENU — TV system surface, not ours to swallow
      expect(keys).not.toContain('18'); // INFO (also desktop Alt)
      expect(keys).not.toContain('113'); // TOOLS (also desktop F2)
      expect(keys).not.toContain('79'); // OPTIONS — never emitted, never handled
      expect(KeyMapping.mapKeyCode(424)).toBe('UNKNOWN_424');
      expect(KeyMapping.mapKeyCode(403)).toBe('UNKNOWN_403');
      expect(KeyMapping.mapKeyCode(10282)).toBe('UNKNOWN_10282');
    });
  });

  // S509 (AD-1) — the media-transport codes still reachable via tvinputdevice
  // registration, and the named digit-key routing groundwork. M-TIZEN-09's
  // vocabulary audit KEPT the channel pair as the documented live-TV-zap
  // defensive swallow (re-pinned here as law, with its rationale).
  describe('S509 media + digit seams (M-TIZEN-09 amended)', () => {
    it('maps the 2020+ PLAY_PAUSE media code', () => {
      expect(KeyMapping.mapKeyCode(10252)).toBe('PLAY_PAUSE');
    });

    it('KEEPS the channel keys as the documented defensive swallow (M-TIZEN-09 audit)', () => {
      // Not a functional consumer — an ActionToast caption with no effect —
      // but the immediate+handled preventDefault IS the documented guard that
      // stops a registered channel press zapping the app to live TV
      // (DEVELOPER.md S509 prose). Registration + swallow stay by law; the
      // misleading caption is a reported MINOR residual, not an M1 lie.
      expect(KeyMapping.mapKeyCode(427)).toBe('CHANNEL_UP');
      expect(KeyMapping.mapKeyCode(428)).toBe('CHANNEL_DOWN');
      expect(KeyMapping.isImmediate('CHANNEL_UP')).toBe(true);
      expect(KeyMapping.isImmediate('CHANNEL_DOWN')).toBe(true);
      expect(KeyMapping.isHandled('CHANNEL_UP')).toBe(true);
      expect(KeyMapping.getDisplayName('CHANNEL_UP')).toBe('Channel Up');
      expect(KeyMapping.getDisplayName('CHANNEL_DOWN')).toBe('Channel Down');
    });

    it('names digit codes DIGIT_0..DIGIT_9 (routing groundwork)', () => {
      expect(KeyMapping.mapKeyCode(48)).toBe('DIGIT_0');
      expect(KeyMapping.mapKeyCode(49)).toBe('DIGIT_1');
      expect(KeyMapping.mapKeyCode(57)).toBe('DIGIT_9');
    });

    it('recognises digit actions via isDigit, and NOT digit actions otherwise', () => {
      expect(KeyMapping.isDigit('DIGIT_0')).toBe(true);
      expect(KeyMapping.isDigit('DIGIT_9')).toBe(true);
      for (const other of ['PLAY', 'ENTER', 'BACK', 'UNKNOWN_1', '0']) {
        expect(KeyMapping.isDigit(outOfVocabulary(other))).toBe(false);
      }
    });

    it('keeps digits OUT of immediate/handled so text-input typing is untouched', () => {
      // S535 UPDATE-ASSERTS (never weakens) this pin to the live contract: the
      // commit buffer is a SEPARATE digit branch in RemoteManager, so digits
      // STILL never reach IMMEDIATE/HANDLED — that is precisely why typing-target
      // digits stay the byte-identical passthrough ("1984") and are never
      // preventDefaulted, on any focus.
      expect(KeyMapping.isImmediate('DIGIT_1')).toBe(false);
      expect(KeyMapping.isHandled('DIGIT_1')).toBe(false);
      expect(KeyMapping.isRepeatable('DIGIT_1')).toBe(false);
    });

    it('displays digits as their numeral', () => {
      expect(KeyMapping.getDisplayName('DIGIT_7')).toBe('7');
    });

    it('KEY_MAP contains the S509 codes (channel pair kept as the zap-guard)', () => {
      const keys = Object.keys(KeyMapping.KEY_MAP);
      expect(keys).toContain('10252');
      expect(keys).toContain('427');
      expect(keys).toContain('428');
    });
  });

  // S535 (AD-22) — the drain action joins the ONE vocabulary; digitValue is the
  // digit-char parse the buffer feed uses (keys and voice share it).
  describe('S535 digit-commit vocabulary', () => {
    it('exposes DIGIT_COMMIT as a named action (not a key code)', () => {
      expect(KeyMapping.DIGIT_COMMIT).toBe('DIGIT_COMMIT');
      expect(Object.values(KeyMapping.KEY_MAP)).not.toContain('DIGIT_COMMIT');
      // The drain is still not an immediate/handled key — it is emitted by the
      // buffer, never routed through those sets.
      expect(KeyMapping.isImmediate('DIGIT_COMMIT')).toBe(false);
      expect(KeyMapping.isHandled('DIGIT_COMMIT')).toBe(false);
      expect(KeyMapping.isDigit('DIGIT_COMMIT')).toBe(false);
    });

    it('digitValue parses DIGIT_0..9 to its numeral and refuses everything else', () => {
      for (let n = 0; n <= 9; n++) {
        expect(KeyMapping.digitValue(outOfVocabulary(`DIGIT_${n}`))).toBe(String(n));
      }
      expect(KeyMapping.digitValue('PLAY')).toBeNull();
      expect(KeyMapping.digitValue(outOfVocabulary('DIGIT_10'))).toBeNull();
      expect(KeyMapping.digitValue('DIGIT_COMMIT')).toBeNull();
      expect(KeyMapping.digitValue(outOfVocabulary(''))).toBeNull();
    });

    it('captions the commit action with a real display name (toast surface need)', () => {
      // ActionToastOverlay captions EVERY action via getDisplayName — an unmapped
      // DIGIT_COMMIT would flash the raw token, so the display need is pinned.
      expect(KeyMapping.getDisplayName('DIGIT_COMMIT')).toBe('Digits');
      expect(KeyMapping.getDisplayName('DIGIT_COMMIT')).not.toBe('DIGIT_COMMIT');
    });
  });

  describe('floorGroup — the M-TIZEN-26 ledger key (review M2)', () => {
    it('collapses the play/pause wire aliases onto one representative', () => {
      // 415/19/66/10252 are one physical toggle arriving under several names;
      // the floor MUST meter them together or a single click floods emits.
      for (const alias of ['PLAY', 'PAUSE', 'PLAY_PAUSE'] as const) {
        expect(KeyMapping.floorGroup(alias)).toBe('PLAY_PAUSE');
      }
    });

    it('meters every other action — known or UNKNOWN_n — by its own name', () => {
      for (const name of ['STOP', 'BACK', 'HOME', 'FAST_FORWARD', 'YELLOW', 'UNKNOWN_999'] as const) {
        expect(KeyMapping.floorGroup(name)).toBe(name);
      }
    });

    it('is idempotent: the representative maps to itself', () => {
      expect(KeyMapping.floorGroup(KeyMapping.floorGroup('PLAY'))).toBe('PLAY_PAUSE');
    });
  });

  // S-tizen-11 (finding phlix-tizen-013) — the character-collision vocabulary
  // behind the immediate-lane typing-target gate.
  describe('isCharacterCollisionCode — typing-gate vocabulary (S-tizen-11)', () => {
    it('66 is adjudicated KEEP as PLAY_PAUSE and is a collision code', () => {
      // Real Samsung hosts deliver 66 for the physical transport toggle (the
      // M-TIZEN-26 review-M2 alias burst 415/19/66/10252) — deleting the
      // mapping would SILENCE those devices. The 'B' collision is closed by
      // the lane gate, not by removing the key: mapping stays, gate applies.
      expect(KeyMapping.mapKeyCode(66)).toBe('PLAY_PAUSE');
      expect(KeyMapping.isCharacterCollisionCode(66)).toBe(true);
    });

    it('the set is exhaustive: every OTHER mapped code is NOT a collision code', () => {
      // What this pin actually guarantees: the set is EXACTLY {66}, so any
      // future membership change (a new gated code, e.g. gating the
      // dedicated 10252) reddens here until consciously updated. A new
      // character mapping left ungated passes silently — the opt-in review
      // stays a human responsibility, not a test.
      for (const code of Object.keys(KeyMapping.KEY_MAP).map(Number)) {
        if (code === 66) continue;
        expect(KeyMapping.isCharacterCollisionCode(code), `code ${code}`).toBe(false);
      }
      expect(KeyMapping.isCharacterCollisionCode(999)).toBe(false);
    });

    it('the dedicated tvinputdevice PLAY_PAUSE is NOT a collision code', () => {
      // 10252 is not a character — it must keep firing on any focus. The gate
      // is keyed by CODE, never by action name (see RemoteManager pins).
      expect(KeyMapping.mapKeyCode(10252)).toBe('PLAY_PAUSE');
      expect(KeyMapping.isCharacterCollisionCode(10252)).toBe(false);
    });
  });

  // S-tizen-004 (finding tizen-004) — the closed literal union is now the
  // vocabulary's single source. `ActionName` stopped being `= string`, so a
  // misspelled name fails vue-tsc at every write site; these pins hold the
  // RUNTIME mirror of that guarantee (the type itself is erased at runtime, so
  // the census runs against the exported tuple that declares it).
  describe('S-tizen-004 — the closed ActionName union (literal, not string)', () => {
    it('every KEY_MAP value is a declared union member', () => {
      const declared = new Set<string>(KNOWN_ACTION_NAMES);
      for (const [code, action] of Object.entries(KeyMapping.KEY_MAP)) {
        expect(declared.has(action), `KEY_MAP[${code}] = ${action}`).toBe(true);
      }
    });

    it('the union declares exactly the KEY_MAP values plus the DIGIT_COMMIT drain', () => {
      // DIGIT_COMMIT is the one vocabulary entry that is NOT a key code — the
      // S535 buffer drain is named, never mapped (see the S535 pin above).
      // Everything else in the union must be reachable from a code, and no
      // retired M-TIZEN-09 name may creep back in.
      const mapped = new Set<string>(Object.values(KeyMapping.KEY_MAP));
      const unionOnly = KNOWN_ACTION_NAMES.filter((n) => !mapped.has(n));
      expect(unionOnly).toEqual(['DIGIT_COMMIT']);
      // Non-vacuous: the map really carries names the union declares.
      expect(mapped.size).toBeGreaterThan(0);
    });

    it('the union has no duplicate member (a doubled name would mask drift)', () => {
      expect(new Set(KNOWN_ACTION_NAMES).size).toBe(KNOWN_ACTION_NAMES.length);
    });

    it('the digit tuple is the ten DIGIT_0..9 names, in order, all in the union', () => {
      const expected = Array.from({ length: 10 }, (_, n) => `DIGIT_${n}`) as KnownActionName[];
      expect(DIGIT_ACTION_NAMES).toEqual(expected);
      for (const d of DIGIT_ACTION_NAMES) {
        expect(KNOWN_ACTION_NAMES).toContain(d);
        expect(KeyMapping.isDigit(d)).toBe(true);
      }
    });

    it('an unmapped code still yields the UNKNOWN_<code> escape', () => {
      // The union keeps the honest token for a code nobody mapped; this is the
      // `UNKNOWN_${number}` arm, so it typechecks WITHOUT a cast.
      const unknown: ActionName = KeyMapping.mapKeyCode(999);
      expect(unknown).toBe('UNKNOWN_999');
      expect(KeyMapping.isImmediate(unknown)).toBe(false);
      expect(KeyMapping.isHandled(unknown)).toBe(false);
    });
  });
});
