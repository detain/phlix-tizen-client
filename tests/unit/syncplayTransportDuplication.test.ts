/**
 * syncplayTransportDuplication — S-tizen-20 guard for phlix-tizen-023
 * (review tizen__webbuild R-001, Medium): the widget ships TWO copies of the
 * `@phlix/syncplay` transport inside the committed bundle, advanced on
 * INDEPENDENT re-pin schedules — the tizen-linked copy rides this repo's
 * `#v0.1.8` dep and the entry chunk; the ui-inlined copy rides whatever
 * syncplay pin @phlix/ui vendored when its bundle was built (the v0.1.7 era
 * at the measurement that raised this finding). One socket contract, two
 * embedded state machines: when their frame vocabulary or port law diverges,
 * the two consumers silently disagree on the same wire.
 *
 * THE LAWS (all measured 2026-12-04 at S-tizen-19 chain-head 0df0c68c,
 * re-derived from the committed package/ bytes, none from the review prose):
 *  1. DUPLICATION CENSUS: exactly TWO `package/assets/*.js` chunks embed the
 *     transport, each identified by the `syncplay_host_elect` MessageType
 *     literal (023's own discriminator — at the v0.1.7/v0.1.8 era it appears
 *     nowhere else in the estate vocabulary): one boot-entry chunk
 *     (`index-<hash>.js` — the tizen-linked copy) and one ui-inlined modal
 *     chunk (`SyncPlayModal-<hash>.js`). A third carrier, or the story
 *     collapsing to ONE copy (the routed root cure: ui externalizing the
 *     git-pinned phlix libs), reddens this pin on purpose — a human re-derives
 *     the guard when the duplication ends, exactly as every other count pin
 *     here works (estate tripwire law: moved pins are re-pins, not resets).
 *  2. PROTOCOL-STAMP EQUALITY: the full set of `syncplay_*` message-type
 *     literals embedded in the two copies is EQUAL. This is the drift axis
 *     named by 023 — the first frame-vocabulary divergence between the two
 *     pins (an enum member arriving on one side's re-pin before the other's)
 *     reddens here instead of shipping two disagreeing socket consumers.
 *  3. FROZEN STAMP: the shared set equals the v0.1.8 `MessageType` literal set
 *     below — 19 tokens, verbatim from phlix-syncplay `v0.1.8:src/messages.ts`
 *     (the v0.1.7 enum is identical, which is why the skewed pins agree
 *     today). `syncplay_member_joined` is NOT part of the set: the contract
 *     never minted it ("that is a Tizen invention" — syncplay messages.ts
 *     @645 at v0.1.8), and neither bundle copy carries it.
 *  4. PORT-LAW PRESENCE: each carrier chunk embeds the direct-lane `8097`
 *     literal (tizen's `src/syncplayTransport.ts` default port and ui's
 *     direct lane; the transport source itself carries `:8097` only in
 *     doccomments, which do not survive the bundle — presence is asserted at
 *     chunk level, counts are NOT pinned equal because the two graphs mint
 *     the literal from different producers: 2 hits in the entry chunk, 1 in
 *     the modal chunk at 0df0c68c).
 *
 * NAME ROTATION: chunk hashes rotate on every `package/` rebuild — the prefix
 * law (index- / useSyncPlayStore-) is what this guard pins. Measured names at
 * 0df0c68c: `index-33KZqu_R.js`, `SyncPlayModal-CTCQA-m5-Tn-uRIDq.js` (the
 * modal chunk keeps the exact hash 023's prose cites; the entry chunk rotated
 * when S-tizen-19's regen chain finalized the graph).
 * CARRIER-NAME RE-ANCHOR (2026-12-12 #v1.1.0 re-vendor, PLATE2-TIZEN, from
 * measured red): at ui v1.1.0 the transport embed MOVED chunk inside the
 * vendor — `git`-provable in `node_modules/@phlix/ui/dist`: the
 * `syncplay_host_elect` marker now rides `useSyncPlayStore-C44pKUP0.js`
 * (the modal imports the store; ui's SyncPlayModal-* chunks no longer carry
 * it). The widget copy is the double-hash chunk `useSyncPlayStore-C44pKUP0-
 * <build>.js` — VENDOR hash C44pKUP0 identical to the ui dist file, proving
 * provenance — and tizen's own store compiles to the SINGLE-hash
 * `useSyncPlayStore-<hash>.js` (grep-verified carrier-free). Laws 1/2
 * therefore anchor on `useSyncPlayStore-` prefixed-by a double hash; the
 * duplication census (TWO copies), one-marker-each, stamp equality and the
 * frozen 19-token set all HOLD unchanged — this is naming, not contract.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ASSETS_DIR = join(__dirname, '..', '..', 'package', 'assets');

/** The MessageType discriminator (023's marker): present once per embedded copy. */
const MARKER = 'syncplay_host_elect';

/** Law 3 — the frozen v0.1.8 MessageType stamp (19 tokens, sorted). */
const V018_MESSAGE_TYPES = [
  'syncplay_chat',
  'syncplay_error',
  'syncplay_group_create',
  'syncplay_group_join',
  'syncplay_group_leave',
  'syncplay_group_list',
  'syncplay_group_state',
  'syncplay_host_elect',
  'syncplay_host_transfer',
  'syncplay_info',
  'syncplay_playback_pause',
  'syncplay_playback_play',
  'syncplay_playback_queue',
  'syncplay_playback_seek',
  'syncplay_playback_sync',
  'syncplay_time_ping',
  'syncplay_time_pong',
  'syncplay_time_sync',
  'syncplay_typing',
];

function assetFiles(): string[] {
  expect(existsSync(ASSETS_DIR), `committed bundle missing: ${ASSETS_DIR}`).toBe(true);
  return readdirSync(ASSETS_DIR).filter((f) => f.endsWith('.js'));
}

/** Every syncplay_* message-type literal embedded in a chunk, deduped, sorted. */
function embeddedStamp(source: string): string[] {
  return [...new Set(source.match(/syncplay_[a-z]+(?:_[a-z]+)*/g) ?? [])].sort();
}

function countOf(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

describe('syncplay transport duplication — the two embedded copies (S-tizen-20 / phlix-tizen-023)', () => {
  const files = assetFiles();
  const carriers = files.filter((f) => readFileSync(join(ASSETS_DIR, f), 'utf8').includes(MARKER));

  it('law 1: EXACTLY TWO chunks embed the transport, one entry + one ui-modal carrier', () => {
    expect(carriers.length, `syncplay carriers: ${carriers.join(', ')}`).toBe(2);
    const sorted = [...carriers].sort();
    expect(sorted.filter((f) => f.startsWith('index-')).length, `entry carriers in ${sorted}`).toBe(
      1
    );
    // v1.1.0 era: the ui-inlined modal copy rides the double-hash
    // useSyncPlayStore vendor chunk (see NAME ROTATION re-anchor note);
    // tizen's own single-hash useSyncPlayStore-*.js chunk carries NO marker.
    expect(
      sorted.filter((f) => /^useSyncPlayStore-[^-]+-[^-]+\.js$/.test(f)).length,
      `modal carriers in ${sorted}`
    ).toBe(1);
  });

  it('law 1a: the marker appears exactly once per carrier (one enum mint each)', () => {
    for (const file of carriers) {
      const source = readFileSync(join(ASSETS_DIR, file), 'utf8');
      expect(countOf(source, MARKER), `marker count in ${file}`).toBe(1);
    }
  });

  it('law 2: the two embedded copies speak ONE frame vocabulary (stamp equality)', () => {
    const [entry] = carriers.filter((f) => f.startsWith('index-'));
    const [modal] = carriers.filter((f) => /^useSyncPlayStore-[^-]+-[^-]+\.js$/.test(f));
    expect(entry, 'entry carrier named by law 1').toBeDefined();
    expect(modal, 'modal carrier named by law 1').toBeDefined();
    const entryStamp = embeddedStamp(readFileSync(join(ASSETS_DIR, entry), 'utf8'));
    const modalStamp = embeddedStamp(readFileSync(join(ASSETS_DIR, modal), 'utf8'));
    const missingFromModal = entryStamp.filter((t) => !modalStamp.includes(t));
    const missingFromEntry = modalStamp.filter((t) => !entryStamp.includes(t));
    expect(
      { missingFromModal, missingFromEntry },
      'the two @phlix/syncplay copies diverged — re-pin schedule skew (phlix-tizen-023)'
    ).toEqual({ missingFromModal: [], missingFromEntry: [] });
  });

  it('law 3: the shared stamp is the frozen v0.1.8 MessageType set (19 tokens)', () => {
    for (const file of carriers) {
      expect(embeddedStamp(readFileSync(join(ASSETS_DIR, file), 'utf8')), file).toEqual(
        V018_MESSAGE_TYPES
      );
    }
    // The never-minted wire type stays absent from both copies.
    expect(V018_MESSAGE_TYPES).not.toContain('syncplay_member_joined');
  });

  it('law 4: each carrier chunk embeds the direct-lane port law literal 8097', () => {
    for (const file of carriers) {
      const source = readFileSync(join(ASSETS_DIR, file), 'utf8');
      expect(/8097/.test(source), `8097 port law absent from ${file}`).toBe(true);
    }
  });
});
