/**
 * syncplayTransportDuplication — S-tizen-20 guard for phlix-tizen-023
 * (review tizen__webbuild R-001, Medium): the widget ships TWO copies of the
 * `@phlix/syncplay` transport inside the committed bundle, advanced on
 * INDEPENDENT re-pin schedules — one copy is baked into `@phlix/ui`'s prebuilt
 * dist (frozen at whatever syncplay pin ui vendored when its bundle was built)
 * and the other rides this repo's direct dependency. One socket contract, two
 * embedded state machines: when their frame vocabulary or port law diverges,
 * the two consumers silently disagree on the same wire.
 *
 * HOIST-COLLAPSE RE-ANCHOR (2026-12-16, DEP-WAVE-1216, from measured red): the
 * ratified `#v0.1.8` divergence retired (owner directive 2026-12-16 — see
 * lockwalkHoistEquality.test.ts) AND the owner's 2026-12-16 "updated libs"
 * lock rolldown change collapsed the chunk topology: at the re-vendored
 * package/ tree BOTH embedded copies now mint inside the single `index-*`
 * entry chunk (marker offsets measured 16108 / 269267 at index-DhK7Nk9n.js),
 * and the old `useSyncPlayStore-<vendor>-<build>.js` double-hash modal carrier
 * is GONE. Two mints in one chunk is the SAME 023 hazard (the copies stay
 * independently-versioned sources — only the file changed), so the drift laws
 * are preserved at STRONGER granularity: each mint's own ±2600-char window must
 * speak a vocabulary equal to the other's AND equal to the frozen 19-token
 * stamp below — a one-sided enum drift now reddens even inside one shared
 * chunk, where the old union scan would have smoothed it over.
 *
 * THE LAWS (re-derived 2026-12-16 from the committed package/ bytes):
 *  1. CARRIER CENSUS: exactly ONE `package/assets/*.js` chunk embeds the
 *     transport and it is the `index-*` boot-entry chunk. A second carrier
 *     chunk, a zero-carrier bundle, or a `useSyncPlayStore-*` chunk (the old
 *     era's modal carrier naming) each reddens on purpose — a human re-derives
 *     the guard when the topology moves, exactly as every other count pin here
 *     works (estate tripwire law: moved pins are re-pins, not resets).
 *  2. MINT CENSUS: exactly TWO `syncplay_host_elect` mints ride that chunk —
 *     the ui-baked copy and the root-dependency copy. A future ui release that
 *     externalizes the git-pinned phlix libs (the routed root cure) would drop
 *     this to ONE mint and redden here — by design.
 *  3. PER-MINT VOCABULARY EQUALITY: the `syncplay_*` literal set inside each
 *     mint's ±2600-char window must be identical between the two mints — the
 *     drift axis named by 023.
 *  4. FROZEN STAMP: each mint's window set equals the 19-token MessageType
 *     literal set below — verbatim from phlix-syncplay `v0.1.11:src/messages.ts`
 *     (measured byte-identical to the v0.1.8 set across the bump; the v0.1.7
 *     enum was identical too, which is why the old skewed pins agreed).
 *     `syncplay_member_joined` is NOT part of the set: the contract never
 *     minted it ("that is a Tizen invention" — syncplay messages.ts @645), and
 *     neither embedded copy carries it.
 *  5. PORT-LAW PRESENCE: the carrier chunk embeds the direct-lane `8097`
 *     literal (tizen's `src/syncplayTransport.ts` default port and ui's direct
 *     lane; the transport source itself carries `:8097` only in doccomments,
 *     which do not survive the bundle — presence is asserted at chunk level,
 *     counts are NOT pinned because the graphs mint the literal from different
 *     producers).
 *
 * NAME ROTATION: chunk hashes rotate on every `package/` rebuild — the prefix
 * law (index-) is what this guard pins. Measured carrier at the 2026-12-16
 * settle: `index-DhK7Nk9n.js`.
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

/** Window half-width around a marker mint; measured gap 2026-12-16 is 253159. */
const MINT_WINDOW = 2600;

/** Law 4 — the frozen v0.1.11 MessageType stamp (19 tokens, sorted; v0.1.8↔v0.1.10↔v0.1.11-identical). */
const FROZEN_MESSAGE_TYPES = [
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

/** Every syncplay_* message-type literal embedded in a source slice, deduped, sorted. */
function embeddedStamp(source: string): string[] {
  return [...new Set(source.match(/syncplay_[a-z]+(?:_[a-z]+)*/g) ?? [])].sort();
}

function countOf(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

/** Offsets of every MARKER occurrence, ascending. */
function markerPositions(source: string): number[] {
  return [...source.matchAll(/syncplay_host_elect/g)].map((m) => m.index);
}

describe('syncplay transport duplication — two mints, one entry carrier (S-tizen-20 / phlix-tizen-023 / DEP-WAVE-1216)', () => {
  const files = assetFiles();
  const carriers = files.filter((f) => readFileSync(join(ASSETS_DIR, f), 'utf8').includes(MARKER));

  it('law 1: exactly ONE chunk embeds the transport and it is the index-* entry carrier', () => {
    expect(carriers.length, `syncplay carriers: ${carriers.join(', ')}`).toBe(1);
    expect(carriers[0].startsWith('index-'), `carrier naming: ${carriers[0]}`).toBe(true);
    // The old era's modal/store carrier naming is extinct in this graph.
    expect(
      files.filter((f) => /^useSyncPlayStore-/.test(f)),
      `useSyncPlayStore-* chunks: ${files.filter((f) => /^useSyncPlayStore-/.test(f)).join(', ')}`
    ).toEqual([]);
  });

  it('law 2: the carrier holds EXACTLY TWO enum mints (ui-baked copy + root copy)', () => {
    const source = readFileSync(join(ASSETS_DIR, carriers[0]), 'utf8');
    expect(countOf(source, MARKER), `marker count in ${carriers[0]}`).toBe(2);
  });

  it('law 3: the two mints speak ONE frame vocabulary (per-mint stamp equality)', () => {
    const source = readFileSync(join(ASSETS_DIR, carriers[0]), 'utf8');
    const positions = markerPositions(source);
    expect(positions.length, 'mint count before stamp comparison').toBe(2);
    const [first, second] = positions;
    expect(first, 'first mint named by law 2').toBeDefined();
    expect(second, 'second mint named by law 2').toBeDefined();
    const windowOf = (at: number) => source.slice(Math.max(0, at - MINT_WINDOW), at + MINT_WINDOW);
    const stampA = embeddedStamp(windowOf(first));
    const stampB = embeddedStamp(windowOf(second));
    expect(
      { missingFromB: stampA.filter((t) => !stampB.includes(t)), missingFromA: stampB.filter((t) => !stampA.includes(t)) },
      'the two @phlix/syncplay copies diverged — re-pin schedule skew (phlix-tizen-023)'
    ).toEqual({ missingFromB: [], missingFromA: [] });
  });

  it('law 4: each mint window is the frozen MessageType set (19 tokens, v0.1.11 == v0.1.8)', () => {
    const source = readFileSync(join(ASSETS_DIR, carriers[0]), 'utf8');
    for (const at of markerPositions(source)) {
      const stamp = embeddedStamp(source.slice(Math.max(0, at - MINT_WINDOW), at + MINT_WINDOW));
      expect(stamp, `mint window at ${at}`).toEqual(FROZEN_MESSAGE_TYPES);
    }
    // The never-minted wire type stays absent from both copies.
    expect(FROZEN_MESSAGE_TYPES).not.toContain('syncplay_member_joined');
  });

  it('law 5: the carrier chunk embeds the direct-lane port law literal 8097', () => {
    const source = readFileSync(join(ASSETS_DIR, carriers[0]), 'utf8');
    expect(/8097/.test(source), `8097 port law absent from ${carriers[0]}`).toBe(true);
  });
});
