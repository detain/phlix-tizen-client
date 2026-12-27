/**
 * lockwalkHoistEquality — S-tizen-20 guard for phlix-tizen-069
 * (review tizen__webbuild, Low): ui's declared `@phlix/syncplay#v0.1.7`
 * dependency never materializes; `vue-tsc` typechecks ui's syncplay type
 * imports against the MISMATCHED root copy (v0.1.8). npm satisfies ui's edge
 * to the hoisted root install — the lock carries no nested
 * `node_modules/@phlix/ui/node_modules/@phlix/syncplay` key — so the widget
 * type-checks against a .d.ts from a version its dependency graph never
 * declared and ships the runtime of another. Today the type union is
 * compatible (this file's header is the record of THAT judgment); the first
 * 0.1.x type divergence would silently compile-check tizen against types it
 * never ships. The windows client's ratified-hoists idiom is the pattern: the
 * divergence is not fixed by re-pinning here — it is LEDGERED, and every
 * movement of either side reddens a pin until a human re-ratifies or retires.
 *
 * THE LAWS (lock-derived: package-lock.json IS the resolution record, so the
 * pins read only committed files — hermetic with or without node_modules):
 *  1. ROOT PIN TRUTH: the root package.json and the root lock `packages[""]`
 *     entry agree byte-for-byte on all three git-pinned phlix deps
 *     (`@phlix/contracts#v0.5.9`, `@phlix/syncplay#v0.1.11`, `@phlix/ui#v1.1.2`),
 *     and the root materialization nodes carry the matching versions with the
 *     pinned `git+ssh` resolved SHAs.
 *  2. UI EDGE CENSUS: ui's lock node declares EXACTLY the five runtime deps
 *     whose edges the tree must explain (contracts, syncplay, apexcharts,
 *     hls.js, vue3-apexcharts). A ui re-vendor that changes the set reddens
 *     here and forces re-derivation of this file.
 *  3. RESOLUTION TOTALITY: every ui edge resolves to a keyed lock node —
 *     nested under `node_modules/@phlix/ui/node_modules/` when one exists,
 *     otherwise the hoisted root node. Nothing may point at a node the lock
 *     does not carry.
 *  4. RATIFIED-HOISTS LEDGER (the core law): for a `github:detain/...`-pinned
 *     ui edge, the resolved node's version MUST equal the declared tag
 *     (stripped of its `v`) — or the edge MUST appear in RATIFIED_HOISTS
 *     below keyed by `ui-node-path>@dep@declared-tag` with exactly the
 *     materialized version it ratifies. The ledger is EMPTY at the current
 *     settle — the windows `RATIFIED_HOISTS is empty` law restored: the
 *     2026-12-27 phlix-ui v1.1.2 cut (phlix-syncplay::S-sp-020, owner ruling
 *     39-A) publishes ui's `@phlix/syncplay` edge at #v0.1.11, EQUAL to this
 *     repo's root pin, so the divergence the 2026-12-16 tidizen rider had
 *     ledgered retired with the re-vendor. Its history: the owner directive
 *     2026-12-16 dependency wave had re-pinned root to #v0.1.10 — EQUAL to
 *     ui's declared edge — collapsing the sole ratified divergence (the same
 *     retirement ritual), and the rider outran the published ui edge again
 *     until v1.1.2. Every direction of change
 *     reddens: a root syncplay move away from ui's tag → a new divergence
 *     appears unratified; ui re-pin to a different tag than the root → same
 *     conviction from the other side; a nested copy materializing → the edge
 *     resolves nested and the equality claim rotates into a census red here.
 *  5. UI SUBTREE FLATNESS: the lock carries NO nested `@phlix/*` nodes under
 *     ui at all — the shared copies ride the hoisted root materialization,
 *     pinned as such.
 *
 * Intersects phlix-tizen-023 (the runtime story of the same skew: both copies
 * of the transport embedded in the bundle) — that half is guarded in
 * syncplayTransportDuplication.test.ts; this file guards the lock/typecheck
 * half. The runtime + typecheck skew together are ONE fact told twice.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..');

type LockNode = {
  version?: string;
  resolved?: string;
  dependencies?: Record<string, string>;
};

type LockFile = {
  lockfileVersion: number;
  packages: Record<string, LockNode>;
};

type PkgJson = {
  dependencies?: Record<string, string>;
};

const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8')) as LockFile;
const rootPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as PkgJson;

/** The root package.json git pins (law 1 first half). */
const ROOT_GIT_PINS: Record<string, string> = {
  '@phlix/contracts': 'github:detain/phlix-contracts#v0.5.9',
  '@phlix/syncplay': 'github:detain/phlix-syncplay#v0.1.11',
  '@phlix/ui': 'github:detain/phlix-ui#v1.1.2',
};

/** Root materialization identities at the 2026-12-27 S-sp-020 v1.1.2 re-vendor
 *  settle (law 1 second half; rotate WITH the re-pin that moves the SHA, never
 *  silently). */
const ROOT_NODE_VERSIONS: Record<string, string> = {
  '@phlix/contracts': '0.5.9',
  '@phlix/syncplay': '0.1.11',
  '@phlix/ui': '1.1.2',
};
const ROOT_NODE_RESOLVED: Record<string, string> = {
  '@phlix/contracts':
    'git+ssh://git@github.com/detain/phlix-contracts.git#a7ec45cc0f1db6f72b39eb8480d3f8051cd8c27a',
  '@phlix/syncplay':
    'git+ssh://git@github.com/detain/phlix-syncplay.git#8a091322f02ca7bb0232156645bdff4b66b34f05',
  '@phlix/ui': 'git+ssh://git@github.com/detain/phlix-ui.git#ad7e7fbfefddf68c4909b7ecc811b2304ea872cd',
};

/** ui's lock node path — every edge below is read off this node. */
const UI_NODE = 'node_modules/@phlix/ui';

/** The five runtime deps ui's lock node must declare, exactly (law 2). */
const UI_EDGE_NAMES = [
  '@phlix/contracts',
  '@phlix/syncplay',
  'apexcharts',
  'hls.js',
  'vue3-apexcharts',
];

/**
 * The ratified-hoists ledger (law 4). Key format mirrors the windows client:
 * `<parent-node>@<dep>@<declared-tag-or-range>`. Value: the version the
 * divergent hoist is ratifying. Retire an entry the commit that makes it
 * unnecessary (ui re-pin or materialization change); rotate it the commit
 * that moves the root version (bump), each carrying attribution — the ledger
 * is a disclosure record, never a silence machine.
 */
const RATIFIED_HOISTS: Record<string, string> = {
  // EMPTY at the 2026-12-27 settle (windows law). The sole entry this ledger
  // carried since the 2026-12-16 tidizen rider — root @phlix/syncplay
  // #v0.1.11 vs the published ui tag's #v0.1.10 edge — retired in the commit
  // that made it unnecessary: the phlix-ui v1.1.2 cut (peel ad7e7fbf,
  // phlix-syncplay::S-sp-020, owner ruling 39-A) publishes ui's syncplay edge
  // at #v0.1.11, so ui's declared tag and the hoisted root materialization are
  // EQUAL again and law 4 needs no ratification. Materialization stayed honest
  // throughout (single hoisted root node, law 5) — the divergence was
  // declaration-level only. Attribution law: a key appearing here without a
  // human re-ratification is exactly the drift this guard exists to catch.
};
// S-sp-020 r3 (2026-12-27, owner ruling 39-A) RETIRED the syncplay row again:
// the phlix-ui v1.1.2 cut publishes ui's declared @phlix/syncplay edge at
// #v0.1.11 — EQUAL to this repo's root pin — and the re-vendor moved the lock
// ui node to peel ad7e7fbf, so the divergence collapsed to honest equality
// (no nested copy; both consumers resolve the root node). The MessageType
// stamp in syncplayTransportDuplication.test.ts (19 tokens, v0.1.11) is
// untouched — no wire vocabulary moved between the two sides of the collapse.
//
// DEP-WAVE-1216 (2026-12-16, owner directive) RETIRED the syncplay row here:
// the root pin moved #v0.1.8 → #v0.1.10, EQUAL to ui's declared edge, and the
// hoist collapsed to honest equality (lock proves the dedupe: no nested copy,
// both consumers resolve the root node). The MessageType enum is byte-identical
// across the whole 0.1.8↔0.1.10 span (dist literal-set diff measured empty at
// this bump), so no wire-vocabulary movement rode the retirement. The
// contracts row had already retired at PLATE2-TIZEN. The empty ledger was the
// pin at that settle (windows law); the 2026-12-16 tidizen rider root re-pin
// to #v0.1.11 re-appeared the syncplay divergence keyed and attributed above —
// any divergence must be re-ratified here, by a human, before it may ship.

/** Declared `github:...#tag` → tag without the leading v, else null. */
function declaredTag(spec: string): string | null {
  const m = /#v?([0-9][0-9.]*)$/.exec(spec);
  return m ? m[1] : null;
}

/** Resolve a ui edge exactly as npm's lock does: nested key first, root next. */
function resolveEdge(dep: string): { nodePath: string; node: LockNode } | null {
  const nestedKey = `${UI_NODE}/node_modules/${dep}`;
  if (lock.packages[nestedKey] !== undefined) {
    return { nodePath: nestedKey, node: lock.packages[nestedKey] };
  }
  const rootKey = `node_modules/${dep}`;
  if (lock.packages[rootKey] !== undefined) {
    return { nodePath: rootKey, node: lock.packages[rootKey] };
  }
  return null;
}

describe('lockwalk hoist equality — ui’s git-pinned edges ride honest equality (S-tizen-20 / phlix-tizen-069)', () => {
  it('law 1: root package.json git pins equal the lock root deps entry byte-for-byte', () => {
    const lockRootDeps = lock.packages[''].dependencies ?? {};
    for (const [name, spec] of Object.entries(ROOT_GIT_PINS)) {
      expect(rootPkg.dependencies?.[name], `package.json pin for ${name}`).toBe(spec);
      expect(lockRootDeps[name], `lock root deps pin for ${name}`).toBe(spec);
    }
  });

  it('law 1a: root materialization nodes carry the pinned versions and git SHAs', () => {
    for (const [name, version] of Object.entries(ROOT_NODE_VERSIONS)) {
      const node = lock.packages[`node_modules/${name}`];
      expect(node, `root node ${name} present`).toBeDefined();
      expect(node.version, `root ${name} version`).toBe(version);
      expect(node.resolved, `root ${name} resolved`).toBe(ROOT_NODE_RESOLVED[name]);
    }
  });

  it('law 2: the ui lock node declares exactly the five expected runtime deps', () => {
    const ui = lock.packages[UI_NODE];
    expect(ui, 'ui lock node present').toBeDefined();
    expect(Object.keys(ui.dependencies ?? {}).sort(), 'ui declared deps census').toEqual(
      [...UI_EDGE_NAMES].sort()
    );
    expect(ui.version, 'ui materialized version').toBe('1.1.2');
  });

  it('law 3: every ui edge resolves to a keyed lock node (nested-first, then root)', () => {
    for (const dep of UI_EDGE_NAMES) {
      const r = resolveEdge(dep);
      expect(r, `edge ${dep} has no lock node (nested or root)`).not.toBeNull();
    }
    // The named edges of the finding, resolved as measured at 0df0c68c:
    expect(resolveEdge('@phlix/syncplay')?.nodePath).toBe('node_modules/@phlix/syncplay');
    expect(resolveEdge('@phlix/contracts')?.nodePath).toBe('node_modules/@phlix/contracts');
  });

  it('law 4: every divergent git-pinned ui hoist is EXACTLY the ratified ledger (both directions)', () => {
    const liveRatifications: string[] = [];
    for (const dep of UI_EDGE_NAMES) {
      const spec = (lock.packages[UI_NODE].dependencies ?? {})[dep];
      expect(spec, `ui edge ${dep}`).toBeDefined();
      const tag = declaredTag(spec!);
      if (tag === null) continue; // registry range — structure-only law (3) covers it
      const r = resolveEdge(dep)!;
      if (r.node.version === tag) continue; // honest equality, no ratification needed
      const key = `${UI_NODE}>${dep}@v${tag}`;
      liveRatifications.push(key);
      expect(RATIFIED_HOISTS[key], `divergent hoist ${key} is unratified`).toBeDefined();
      expect(RATIFIED_HOISTS[key], `ratification of ${key} no longer matches root version`).toBe(
        r.node.version
      );
    }
    for (const key of Object.keys(RATIFIED_HOISTS)) {
      expect(
        liveRatifications.includes(key),
        `stale ratification ${key} — the divergence it ledgered is gone; RETIRE the entry (windows ritual)`
      ).toBe(true);
    }
    // The finding's own fact restated as a pin (not prose): the ledger is
    // EMPTY at the current settle — the 2026-12-16 dep wave emptied it (root
    // == ui's tag), the 2026-12-16 tidizen rider re-ratified precisely one
    // entry when root outran ui's published #v0.1.10 edge (re-attested at the
    // uitiz #v1.1.1 stamp-only re-pin: the release kept the edge), and the
    // 2026-12-27 phlix-ui v1.1.2 cut (S-sp-020, owner ruling 39-A) collapsed
    // the divergence for good by publishing the #v0.1.11 edge. A key appearing
    // here without a human re-ratification, or the set drifting either way, is
    // the drift this guard exists to catch (windows ritual).
    expect(RATIFIED_HOISTS).toEqual({});
    expect(lock.packages[UI_NODE].dependencies?.['@phlix/syncplay']).toBe(
      'github:detain/phlix-syncplay#v0.1.11'
    );
  });

  it('law 5: no nested @phlix node exists under ui — the skew is pure hoisting', () => {
    const nested = Object.keys(lock.packages).filter(
      (k) => k.startsWith(`${UI_NODE}/node_modules/@phlix/`)
    );
    expect(nested, `unexpected nested @phlix copies: ${nested.join(', ')}`).toEqual([]);
  });
});
