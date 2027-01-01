/**
 * distApiFloor — runtime engine-floor tripwire (M-TIZEN-03 / review tizen__crossfe M1).
 *
 * WHAT IT PINS: the committed widget bundle (`package/` — the byte-tree CI ships
 * and the freshness gate "Assert committed package/ and version carriers are
 * fresh" re-verifies) must
 * stay inside the repo's declared runtime contract: **Chromium ≥ 85**, enforced
 * at API level, not just byte level. The existing gate proves shipped == rebuilt;
 * this proves rebuilt == runnable on the field population the repo admits
 * ("older Samsung Tizen webviews (pre-Chrome 98)" — src/polyfills.ts header).
 *
 * THE CONTRACT (canonical: docs/runtime-floor.md):
 *  1. Syntax: esbuild `target: 'chrome100'` lowers nothing the Chrome-100 era
 *     already has — it is a CEILING, not a floor. The bundle's real parse floor
 *     is logical assignment operators (`||=` / `&&=` / `??=`, Chrome 85). Syntax
 *     markers above 85 (class static blocks, BigInt literals, private-in) must
 *     be ABSENT — today they are by accident of deps; from now on by enforcement.
 *  2. Runtime APIs above 85 may exist in the dist ONLY if (a) polyfilled in
 *     src/polyfills.ts (the sanctioned single point — Array.prototype.at Chrome 92,
 *     structuredClone Chrome 98), or (b) inert defs with zero live callers,
 *     pinned here with their exact call-shape (Vue 3.5's reactive-array patcher).
 *  3. Any new above-floor live call site from a future @phlix/ui re-vendor reddens
 *     a count/shape pin here → a human either polyfills at src/polyfills.ts,
 *     raises the floor WITH evidence, or holds the re-pin. Rotation of a pin must
 *     carry attribution in this file + docs/runtime-floor.md, never a silent
 *     number change (estate tripwire law: moved pins are re-pins, not resets).
 *
 * Census measured 2026-10-29 at master 1d37585 over package/assets/*.js (35 files)
 * + index.html — every figure below re-derived from disk, none from the review prose.
 *
 * M-TIZEN-08 adds the CLAIM side of the same contract: the shipped bundle's
 * ≥ 85 floor and the manifest/docs promises must never diverge (the original
 * defect was "bundle unparseable below 85 while the surface claims pre-85
 * support"). See the claim-side describe below for the three laws and why the
 * platform-version check is a non-claim pin, not a floor computation.
 *
 * RT-106 / RT-107 (lane w24-L3, 2026-11-09, review tizen__crossfe M1+M2 at
 * 91e3848) close the two governance gaps that file named: the crypto.randomUUID
 * (Chrome 92) install + per-chunk census (the vendored Menu call is the third
 * polyfilled live-site class after `.at` and structuredClone), and the
 * color-mix() (Chrome 111) CSS census + guard-completeness classifier, whose
 * row restores the floor doc's "complete measured census" claim.
 *
 * RT-087 (pinia ^3.0.0 -> ^4.1.0 manual bump, 2026-11-10, owner ruling (a))
 * is the first DEP arrival this tripwire was built for: pinia 4 rewrote its
 * own-property checks from `Object.prototype.hasOwnProperty.call` to
 * `Object.hasOwn(...)` — a Chrome 93 API, above the 85 floor — landing THREE
 * live call sites inside pinia's dependency-minified dist (the `pinia-` lazy
 * chunk since the 2026-11-11 vite 8 wave; entry-resident under esbuild). The
 * absent-
 * by-accident pin (`Object.hasOwn` count 0, previously a one-liner inside the
 * Error-cause test) reddened exactly as header item 3 prescribes; the cure is
 * the sanctioned one (polyfill at src/polyfills.ts) and the pin rotates here,
 * now living in its own named test with the install-shape asserts. Measured
 * 2026-11-10 at the rebuilt package/ (entry index-DgueOqPh.js); re-attested
 * 2026-11-11 across both deps waves — vite 7.3.8 / @vitejs/plugin-vue 6.0.10
 * (entry index-CiXKA_h7.js), then vue 3.5.45 / vue-router 5.5.0 (entry
 * index-Dh02D-Ij.js) — zero census movement at each leg, chunk names rotated
 * only; and re-derived the same day at the vite 8.3.8 (rolldown) rebuild
 * closing this wave (entry index-D9xcKabx.js) — the census moved exactly as
 * the rotation comments below attribute.
 *
 * S-tizen-026 (findings tizen-035 / tizen-036, 2026-12-31) adds the
 * UI-DIST CENSUS block: the agent docs state chunk facts about the vendored
 * @phlix/ui graph — the S517 flag's effect on the admin-layout chunk
 * (AGENTS.md/CLAUDE.md/DEVELOPER.md), the shipped Connect-screen "Scan"
 * affordance behind the `connectScan ?? null` gate (AGENTS.md), and the
 * `config.errorHandler` zero-vendor-set proof behind the tizen bridge
 * (AGENTS.md). Each was kept true only by a hand re-grep at every re-pin —
 * and the AdminLayout claim was FALSE at the finding (tizen-036: the chunk
 * ships in the default build; the flag gates route/menu registration only).
 * Every cited fact is now pinned against the committed package/ bytes with
 * the corrected doc wording pinned beside it, so a re-pin that moves the
 * graph reddens the census arm and rotates pin + docs together instead of
 * letting the prose rot silently (tizen-035). Census measured 2026-12-31
 * over package/assets/*.js (138 chunks — the six ui-internal duplicate
 * locale messages chunks are gone since S-tizen-014's build-time dedup) at
 * the #v1.1.2 pin.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const PKG_DIR = join(__dirname, '..', '..', 'package');
const ASSETS_DIR = join(PKG_DIR, 'assets');

/** The repo's declared runtime contract (canonical copy: docs/runtime-floor.md). */
const SUPPORTED_FLOOR_CHROMIUM_MAJOR = 85;

function assetFiles(): string[] {
  expect(existsSync(ASSETS_DIR), `committed bundle missing: ${ASSETS_DIR}`).toBe(true);
  return readdirSync(ASSETS_DIR).filter((f) => f.endsWith('.js'));
}

function readAsset(file: string): string {
  return readFileSync(join(ASSETS_DIR, file), 'utf8');
}

/** The entry chunk is whatever index.html actually loads (hash-agnostic). */
function entryChunkName(): string {
  const html = readFileSync(join(PKG_DIR, 'index.html'), 'utf8');
  const m = html.match(/src="\.\/assets\/(index-[^"]+\.js)"/);
  expect(m, 'index.html does not reference an ./assets/index-*.js entry').not.toBeNull();
  return m![1];
}

function countOccurrences(haystack: string, needle: string): number {
  if (needle === '') return 0;
  let n = 0;
  let i = haystack.indexOf(needle);
  while (i !== -1) {
    n++;
    i = haystack.indexOf(needle, i + needle.length);
  }
  return n;
}

function countMatchesAcrossAssets(pattern: RegExp): number {
  let total = 0;
  for (const f of assetFiles()) {
    const matches = readAsset(f).match(pattern);
    total += matches ? matches.length : 0;
  }
  return total;
}

/** The exact @supports probe esbuild/rollup emit for the ui floor-fallbacks. */
// 2026-11-11 vite 8 wave: the CSS minifier (oxc, replacing esbuild) keeps the
// space after commas inside the probe condition — `in srgb, red, blue`. All 14
// guard blocks carry the single spaced spelling (measured); the classifier's
// `PROBE + '{'` block walk is unchanged.
const COLOR_MIX_PROBE = '@supports not (color:color-mix(in srgb, red, blue))';

interface ColorMixCensus {
  /** innermost rules carrying a color-mix declaration (token = one site). */
  declarationSites: number;
  /** sites whose selector+property twin lives in an @supports-not guard body. */
  blockGuarded: number;
  /** sites preceded by a same-property declaration in the SAME rule. */
  doubleDeclared: number;
  /** sites with NEITHER guard form — accepted-drop candidates. */
  unguarded: string[];
}

/**
 * RT-107 census classifier — pure over the shipped stylesheet text. Walks
 * every innermost rule (recursing through @media/@supports/@keyframes),
 * and for each declaration containing `color-mix(` classifies its guard
 * form. Whole-selector matching (main rule selector vs guard-body selector
 * split on commas): a shape the classifier does not know lands in
 * `unguarded` and reddens the pin — fail-loud by construction.
 */
function classifyColorMixSites(css: string): ColorMixCensus {
  const openBrace = COLOR_MIX_PROBE.length + 1; // index offset of the block '{'
  const guardSelectors = new Set<string>();
  let idx = css.indexOf(COLOR_MIX_PROBE + '{');
  while (idx !== -1) {
    let depth = 0;
    let j = idx + openBrace - 1;
    const bodyStart = j + 1;
    for (; j < css.length; j++) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}') {
        depth--;
        if (depth === 0) break;
      }
    }
    const body = css.slice(bodyStart, j);
    const ruleRe = /([^{}]+)\{[^{}]*\}/g;
    let r: RegExpExecArray | null;
    while ((r = ruleRe.exec(body))) {
      for (const sel of r[1].split(',')) guardSelectors.add(sel.trim());
    }
    idx = css.indexOf(COLOR_MIX_PROBE + '{', j);
  }

  const out: ColorMixCensus = { declarationSites: 0, blockGuarded: 0, doubleDeclared: 0, unguarded: [] };
  function* rulesDeep(text: string): Generator<{ selector: string; body: string }> {
    let i = 0;
    while (i < text.length) {
      const brace = text.indexOf('{', i);
      if (brace === -1) return;
      const prelude = text.slice(i, brace).trim();
      let depth = 1;
      let j = brace + 1;
      while (j < text.length && depth > 0) {
        if (text[j] === '{') depth++;
        else if (text[j] === '}') depth--;
        j++;
      }
      const body = text.slice(brace + 1, j - 1);
      if (prelude.startsWith('@')) yield* rulesDeep(body);
      else yield { selector: prelude, body };
      i = j;
    }
  }
  for (const { selector, body } of rulesDeep(css)) {
    const seenProps = new Set<string>();
    for (const decl of body.split(';')) {
      if (!decl.includes('color-mix(')) {
        const p = decl.split(':')[0]?.trim();
        if (p) seenProps.add(p);
        continue;
      }
      const prop = decl.split(':')[0].trim();
      // Token math, not statement math: 35 tokens ride 31 declarations —
      // the two ambient/backdrop scrim gradients each mix two colors in one
      // `background:` value. Every bucket counts tokens so the three
      // sub-counts partition declarationSites exactly.
      const tokens = (decl.match(/color-mix\(/g) ?? []).length;
      out.declarationSites += tokens;
      if (seenProps.has(prop)) out.doubleDeclared += tokens;
      else if (guardSelectors.has(selector)) out.blockGuarded += tokens;
      else for (let t = 0; t < tokens; t++) out.unguarded.push(`${selector} {${prop}}`);
    }
  }
  return out;
}

describe('distApiFloor — runtime engine floor of the committed package/ bundle', () => {
  it('the contract file and this test agree on one canonical floor', () => {
    expect(SUPPORTED_FLOOR_CHROMIUM_MAJOR).toBe(85);
    const doc = readFileSync(join(PKG_DIR, '..', 'docs', 'runtime-floor.md'), 'utf8');
    expect(doc).toContain('Chromium ≥ 85');
    expect(doc).toContain('distApiFloor');
  });

  describe('parse-level markers (syntax above Chrome 85 must be absent)', () => {
    it('keeps the measured Chrome-85 syntax present (the floor is real, not decorative)', () => {
      // ||=/&&=/??= are Chrome 85. Their presence proves esbuild's chrome100
      // ceiling passes ≥85 syntax through UNlowered — so any syntax above the
      // floor below would equally survive. Measured 1d37585: ||= ×530, &&= ×37, ??= ×1.
      expect(countMatchesAcrossAssets(/\|\|=/g)).toBeGreaterThan(100);
      expect(countMatchesAcrossAssets(/&&=/g)).toBeGreaterThan(0);
    });

    it('carries no class static blocks (Chrome 94)', () => {
      expect(countMatchesAcrossAssets(/static \{/g)).toBe(0);
      expect(countMatchesAcrossAssets(/static\{/g)).toBe(0);
    });

    it('carries no BigInt literals (Chrome 104 numeric-separator-era syntax)', () => {
      // \b\d+n\b matches `10n`/`0n` literals, not identifiers like `e1n`
      // (no word boundary inside) and not `a&&n`/`1,n` (non-adjacent).
      expect(countMatchesAcrossAssets(/\b\d+n\b/g)).toBe(0);
    });

    it('carries no private-brand checks `#x in y` (Chrome 84, below floor but pinned)', () => {
      expect(countMatchesAcrossAssets(/#[A-Za-z_$][\w$]*\s+in\s/g)).toBe(0);
    });
  });

  describe('runtime APIs above the floor: only polyfilled or inert-pinned may exist', () => {
    it('pins the three Error-cause options-bag sites (Chrome 93) as a graceful-degradation exception', () => {
      // hls.js formats errors as `Error(msg,{cause:r})` — ONE site, measured
      // 1d37585, inside the hls chunk. The second site (2026-11-13, deps
      // upgrade / ESLint 10 `preserve-caught-error`) is the SyncPlay REST
      // timeout error in useSyncPlayStore, which now carries `{ cause }`. On engines below 93 the Error constructor
      // ignores the options bag: the Error still constructs, only the cause
      // chain is lost (this is error-formatting glue, not control flow). Non-
      // crashing → documented exception (docs/runtime-floor.md). Any INCREASE
      // in the census means another above-floor cause site arrived; re-adjudicate.
      // 2→3 (2026-12-12 #v1.1.0 re-vendor, PLATE2-TIZEN, from measured red): the
      // vendored ui chunk `useSyncPlayStore-<vendor>-<widget>.js` (ui's own syncplay
      // store, inlined by rolldown when ui v1.1.0 regrouped the transport embed out
      // of SyncPlayModal) gained a THIRD options-bag site — its REST timeout error
      // now wraps `{ cause }` exactly like tizen's host-side twin. Same graceful
      // class (below 93 the bag is ignored, the Error still constructs); no new
      // control flow. Entry leg: old `index-Dl7MSBci.js` 1 → `index-8l0LUTIC.js` →
      // committed `index-DRlXxMwR.js` 1 (same tizen site; the entry re-hashed once
      // more when the #v1.1.0 era-cite docblock edits rebuilt src/main.ts — the
      // 9-chunk/1-css rename cascade of that final build is recorded in
      // docs/runtime-floor.md) — HOLDING.
      // 3→4 (2026-12-31 S-tizen-014 regen, FROM MEASURED RED): the fourth
      // options-bag site is the S-tizen-019 parse-boundary cure — the
      // `SyncPlay API answered … with a malformed JSON body` wrap in
      // src/stores/useSyncPlayStore.ts (d85ef01). It landed in src but the
      // committed package/ was stale (S-tizen-003/019/029/037/041 shipped no
      // re-package), so the site only now reaches the shipped bytes. Same
      // graceful class — below 93 the bag is ignored, the Error still
      // constructs, no control flow. Entry leg: `index-BhoAS5gM.js` 2 →
      // `index-DHQqyv35.js` 3; the hls leg HOLDS at 1.
      let total = 0;
      for (const f of assetFiles()) total += countOccurrences(readAsset(f), '{cause:');
      expect(total).toBe(4);
      expect(countOccurrences(readAsset(assetFiles().find((f) => f.startsWith('hls-'))!), '{cause:')).toBe(1);
      // RT-087 (2026-11-10): the `Object.hasOwn` absent-pin that rode in this
      // test (Chrome-93 neighbour, both were "absent by accident") rotated to
      // its own named test below when pinia 4 made it a three-site LIVE class.
    });

    /* ------------------------------------------------------------------
     * RT-087 (owner ruling (a), 2026-11-10, pinia ^4.1.0 manual bump) —
     * `Object.hasOwn` is Chrome 93, above the 85 floor. pinia 4's shipped
     * dist calls it at THREE live sites — two in the reactive-object state
     * merge (`mergeReactiveObjects`: own-key loop + own-key guard on the
     * recursion), one in the store-symbol membership check — all inside the
     * entry chunk, all dependency-minified code the client cannot edit.
     * RED-ON-PARENT for this lane: the pre-bump bundle measured 0 (the old
     * absent pin), post-bump pre-polyfill measured 3 with no install guard,
     * and the entry-shape asserts below are red on any tree that lost the
     * src/polyfills.ts install. Cure = the sanctioned point, third precedent
     * repeated; census law identical to randomUUID's (header item 3): a
     * count move means pinia's dist reshaped → re-adjudicate.
     * ---------------------------------------------------------------- */
    it('polyfills Object.hasOwn (Chrome 93) at the entry chunk (RT-087)', () => {
      const entry = readAsset(entryChunkName());
      // Minified install shape from src/polyfills.ts (same fold class as the
      // `.at`/structuredClone guards: a `!=` string compare survives). The
      // guard must stay CALL-FREE (`typeof Object.hasOwn!=`, not `hasOwn(`)
      // so the dep call-census below stays a pure pinia measure.
      // 2026-11-11 vite 8 (rolldown/oxc) re-pin: the minifier now emits
      // string-comparison operands as template literals — the compare form is
      // `!=` followed by a BACKTICKED "function", not a double-quoted one.
      // Double-quoted property keys (`defineProperty(Object,"hasOwn"`) are
      // unchanged. Measured at the wave rebuild; fold-class law (header item 3).
      expect(entry).toContain('typeof Object.hasOwn!=`function`');
      expect(entry).toContain('Object.defineProperty(Object,"hasOwn"');
      // oxc strips the inner function name too: the shim body reaches for the
      // ES1 hasOwnProperty directly.
      expect(entry).not.toContain('function hasOwn');
      expect(entry).toContain('hasOwnProperty.call');
    });

    it('keeps the Object.hasOwn census pinned: 6 dep call sites (pinia + three ui pages) (RT-087)', () => {
      // Measured 2026-11-10 at the RT-087 rebuild (esbuild era: all 4 entry
      // tokens). ROTATED 2026-11-11 at the vite 8 wave rebuild: rolldown
      // keeps pinia's dist in its own lazy chunk now, so the CALL census is
      // 3 bare `Object.hasOwn` tokens in the `pinia-` chunk and the ENTRY
      // carries only the 1 call-free typeof guard token. Call total across
      // assets unchanged at 3 (the law pinia ships three call sites). A count
      // move = pinia's dist reshaped or a new above-floor arrival → re-
      // adjudicate (header item 3), never silently re-number.
      // 3→6 (2026-12-12 #v1.1.0 re-vendor, PLATE2-TIZEN, from measured red):
      // THREE ui page chunks joined as callers, one site each — ui v1.1.0's
      // own-key guards in `LibrariesPage-`, `TasksPage-` and
      // `TranscodingSettingsPage-` (sessions/library wave codegen). pinia leg
      // HOLDING at 3 (chunk merely renamed BdwKmCeS→CuF-LTkB by unrelated
      // content). All six are safe BY DESIGN: the entry polyfill installs
      // Object.hasOwn at bootstrap, before any lazy page chunk evaluates —
      // the exact RT-087 cure shape, now load-bearing for ui code too. The
      // per-chunk zero-elsewhere loop below enumerates the known arrivals so
      // a SEVENTH site anywhere still reddens.
      expect(countMatchesAcrossAssets(/Object\.hasOwn\(/g)).toBe(6);
      const entry = readAsset(entryChunkName());
      expect(countOccurrences(entry, 'Object.hasOwn')).toBe(1);
      const piniaChunks = assetFiles().filter((f) => f.startsWith('pinia-'));
      expect(piniaChunks.length, 'pinia lazy chunk present').toBe(1);
      expect(countOccurrences(readAsset(piniaChunks[0]), 'Object.hasOwn')).toBe(3);
      // The #v1.1.0 page arrivals: hash-agnostically prefixed, one call each.
      for (const prefix of ['LibrariesPage-', 'TasksPage-', 'TranscodingSettingsPage-']) {
        const host = assetFiles().filter((f) => f.startsWith(prefix));
        expect(host.length, `${prefix} chunk present`).toBe(1);
        expect(countOccurrences(readAsset(host[0]), 'Object.hasOwn'), `${prefix} sites`).toBe(1);
      }
      for (const f of assetFiles()) {
        if (
          f === entryChunkName() ||
          f.startsWith('pinia-') ||
          /^(LibrariesPage-|TasksPage-|TranscodingSettingsPage-)/.test(f)
        )
          continue;
        expect(countOccurrences(readAsset(f), 'Object.hasOwn')).toBe(0);
      }
    });

    it('polyfills Array.prototype.at (Chrome 92) at the entry chunk', () => {
      // Vendored @phlix/ui PosterPicker chunk calls `.at(-1)` — three sites,
      // measured 1d37585. Those live above the 85 floor, so the entry bundle
      // MUST carry the src/polyfills.ts install guard. The minified install
      // shape is `typeof Array.prototype.at!=`function`&&Object.defineProperty(Array.prototype,"at",{...`
      // (backticked compare since the 2026-11-11 vite 8 wave; property key
      // stays double-quoted).
      const entry = readAsset(entryChunkName());
      expect(entry).toContain('typeof Array.prototype.at!=`function`');
      expect(entry).toContain('Object.defineProperty(Array.prototype,"at"');
    });

    it('keeps the Array.prototype.at live call sites count- and receiver-pinned', () => {
      // Pinned census: exactly 3 × `.at(-1)`, all in the PosterPicker chunk
      // (admin-gated, lazy page). Each `.value` receiver is a Vue ref read →
      // a plain Array → covered by the Array polyfill. String.prototype.at and
      // TypedArray.at are NOT polyfilled — a new `.at(` site outside this pin
      // (any count change, any other file, or a different argument shape)
      // must be adjudicated by a human: covered-array? polyfill decision?
      // floor raise with evidence? (tripwire law, header item 3).
      const total = countMatchesAcrossAssets(/\.at\(/g);
      expect(total).toBe(3);
      for (const f of assetFiles()) {
        expect(countOccurrences(readAsset(f), '.at(')).toBe(
          f.startsWith('PosterPicker-') ? 3 : 0
        );
      }
    });

    it('polyfills structuredClone (Chrome 98) at the entry chunk, with zero raw call sites', () => {
      // Measured 1d37585: exactly 2 occurrences of the token, both inside the
      // install guard in the entry chunk — no bare `structuredClone(` call
      // survives in any chunk. The guard exists for the vendored ui's
      // SettingsForm reliance; a re-vendor that inlines a raw call must first
      // pass the typeof guard — rotation law as for `.at(`. (2026-11-11 vite 8
      // wave: comparison operand rotates to the backticked form with oxc.)
      const entry = readAsset(entryChunkName());
      expect(entry).toContain('typeof globalThis.structuredClone!=`function`');
      const total = countMatchesAcrossAssets(/structuredClone/g);
      expect(total).toBe(2);
      expect(countMatchesAcrossAssets(/[^.]structuredClone\(/g)).toBe(0);
    });

    /* ------------------------------------------------------------------
     * RT-106 (review tizen__crossfe M1, lane w24-L3 2026-11-09) —
     * crypto.randomUUID is Chrome 92, i.e. ABOVE the 85 floor, and the
     * vendored @phlix/ui Menu component calls it UNGUARDED inside setup()
     * (ui Menu.vue:62 `const baseId = crypto.randomUUID()`; still unguarded
     * upstream at the #v0.99.25 pin). On the admitted 85–91 population the
     * TypeError unmounts every Menu subtree — Player quality/captions/speed,
     * UserMenu, MediaCard context menus, Libraries menus. The call site is
     * vendored minified JS the client cannot edit, so — exactly the
     * Array.prototype.at precedent — the cure installs at src/polyfills.ts:
     * an RFC 4122 v4 shim over crypto.getRandomValues (ancient support).
     * RED-ON-PARENT at cc8a40f8: both the entry-shape asserts below (no
     * shim installed yet) and the token census (5 ≠ 7 pre-cure).
     * ---------------------------------------------------------------- */
    it('polyfills crypto.randomUUID (Chrome 92) at the entry chunk (RT-106)', () => {
      // Minified install shape from src/polyfills.ts. The esbuild-era folds
      // (measured 2026-11-09 post-cure) ROTATED 2026-11-11 at the vite 8
      // wave: oxc folds `typeof X !== "undefined"` to a `void 0` compare
      // (`globalThis.crypto!==void 0`) instead of the old `<"u"` short-form,
      // and keeps the `!=`/`==` string compares BACKTICKED. The
      // getRandomValues precondition is the shim's honesty clause: it only
      // claims what the floor engine actually provides (Chrome 1-era API).
      const entry = readAsset(entryChunkName());
      expect(entry).toContain('globalThis.crypto!==void 0');
      expect(entry).toContain('typeof globalThis.crypto.randomUUID!=`function`');
      expect(entry).toContain('typeof globalThis.crypto.getRandomValues==`function`');
      expect(entry).toContain('Object.defineProperty(globalThis.crypto,"randomUUID"');
    });

    it('keeps the crypto.randomUUID token census pinned per chunk (RT-106)', () => {
      // Measured 2026-11-09 post-cure (esbuild era), ROTATED 2026-11-11 at
      // the vite 8 wave: the Menu component now codegens into its own lazy
      // `Menu-` chunk, so the ENTRY is 6 tokens = 4 vendored (web-/tizen-
      // deviceId guarded sites) + 2 shim-install (`randomUUID` in the typeof
      // guard + the defineProperty key; the minifier strips the inner
      // function name). MENU chunk 1 token = the UNGUARDED call. HLS 1 token
      // = its own try/catch-guarded site with the Blob-URL fallback (safe
      // pre-shim, unchanged by it). A count move = the vendored surface
      // reshaped or a new above-floor arrival → re-adjudicate (header item 3).
      // 2026-12-12 #v1.1.0 re-vendor (PLATE2-TIZEN, from measured red): the
      // vendored Menu surface DROPPED its unguarded randomUUID call upstream
      // (token 1→0 in the `Menu-` chunk — ui's device-id codegen no longer
      // rides Menu at v1.1.0). ENTRY token census HOLDING at 6 (4 guarded
      // host/vendor deviceId sites + 2 shim-install tokens); HLS HOLDING at 1.
      // The discriminator arm below retires per this arm's own clause ("If
      // upstream ever guards or drops the Menu call, THIS pin reddens — then
      // retire it with attribution and keep the shim for the next arrival"):
      // the shim install stays — it is the standing insurance for any future
      // unguarded arrival, call-free cost at bootstrap.
      const entry = readAsset(entryChunkName());
      expect(countOccurrences(entry, 'randomUUID')).toBe(6);
      const menuChunks = assetFiles().filter((f) => f.startsWith('Menu-'));
      expect(menuChunks.length, 'Menu lazy chunk present').toBe(1);
      expect(countOccurrences(readAsset(menuChunks[0]), 'randomUUID')).toBe(0);
      const hls = assetFiles().find((f) => f.startsWith('hls-'));
      expect(hls, 'hls chunk present').toBeTruthy();
      expect(countOccurrences(readAsset(hls!), 'randomUUID')).toBe(1);
      // RETIRED 2026-12-12 (attribution above): the UNGUARDED comma-form
      // call the v1.0.3-era Menu chunk carried is gone; surviving call census
      // is 2 `crypto.randomUUID(` invocations total (entry's guarded-ternary
      // host site + hls's try/catch site), both shim-safe by shape. Pin the
      // whole-bundle call total so a NEW unguarded arrival still reddens.
      // 2→3 (2026-12-27 #v1.1.2 re-vendor, S-sp-020 wave, FROM MEASURED RED):
      // the third call rides the vendored `LiveTvPage-` chunk — ui's phlix-ui__admin::S-admin-017
      // fix (phlix-ui `23ed7fdec`, inside the v1.1.1..v1.1.2 span) mints the
      // series-rule id as `series_id:crypto.randomUUID()` in the create-rule
      // submit path (phlix-ui/src/pages/admin/LiveTvPage.vue:525). SAFE BY THE
      // STANDING SHIM, not by a local guard: the call is a USER-ACTION leg
      // (behind the title/channel validation, inside the try) so it executes
      // long after `src/polyfills.ts` — imported FIRST in main.ts — has
      // installed `crypto.randomUUID` on a Chrome-85 engine; and the surface
      // itself is behind the default-off `VITE_PHLIX_TV_ADMIN` flag, so a
      // stock widget never loads the chunk. The map arm below carries the
      // exact per-chunk attribution.
      expect(countMatchesAcrossAssets(/crypto\.randomUUID\(/g)).toBe(3);
    });

    it('keeps the randomUUID token census pinned as an EXACT whole-bundle per-chunk map (RT-106; r1)', () => {
      // r1 2026-12-12 (reviewer M1): the #v1.1.0 doc row was stamped at 7
      // tokens because every leg surveyed only the entry/Menu/hls prefixes;
      // the vendored `usePreferencesStore-` chunk had arrived with its own
      // GUARDED pair (typeof-check + getRandomValues fallback posture), and
      // the whole-bundle `crypto.randomUUID(` CALL pin cannot see it (the
      // call rides a local handle). Truth on the committed bytes, under this
      // file's census token 'randomUUID': entry 6 + hls 1 +
      // usePreferencesStore 2 = 9. Pin the EXACT nonzero map so the next
      // off-prefix arrival reddens HERE, naming its chunk, instead of
      // slipping into a false doc total.
      // 9→10 (2026-12-27 #v1.1.2 re-vendor, S-sp-020 wave, FROM MEASURED RED):
      // the `LiveTvPage-` chunk arrived with ONE token — the same
      // phlix-ui__admin::S-admin-017 series-rule mint the call-total arm
      // attributes (phlix-ui `23ed7fdec`; the token IS that one call, so the
      // map and the call total move together). Safe by the standing bootstrap
      // shim + user-action leg + the default-off VITE_PHLIX_TV_ADMIN gate.
      const prefs = assetFiles().filter((f) => f.startsWith('usePreferencesStore-'));
      expect(prefs.length, 'usePreferencesStore chunk present exactly once').toBe(1);
      const liveTv = assetFiles().filter((f) => f.startsWith('LiveTvPage-'));
      expect(liveTv.length, 'LiveTvPage chunk present exactly once').toBe(1);
      const expected = new Map<string, number>([
        [entryChunkName(), 6],
        [assetFiles().find((f) => f.startsWith('hls-'))!, 1],
        [prefs[0], 2],
        [liveTv[0], 1],
      ]);
      const actual = new Map<string, number>();
      for (const f of assetFiles()) {
        const c = countOccurrences(readAsset(f), 'randomUUID');
        if (c > 0) actual.set(f, c);
      }
      expect(
        [...actual.entries()].sort(),
        'randomUUID whole-bundle per-chunk map (offenders name themselves)',
      ).toEqual([...expected.entries()].sort());
      expect([...actual.values()].reduce((a, b) => a + b, 0), 'randomUUID token total').toBe(10);
      // Machine-enforce the adjudication that made this arrival SAFE: the
      // store mints ids behind a typeof check on a local crypto handle with
      // the shim-family getRandomValues fallback present in the chunk. If a
      // future rebuild reshapes the guard, this pin speaks first and the map
      // above is re-adjudicated from truth, never silently re-numbered.
      expect(readAsset(prefs[0])).toMatch(/typeof\s+[A-Za-z_$][\w$]*\??\.randomUUID\s*==\s*`function`/);
      expect(readAsset(prefs[0])).toContain('getRandomValues');
    });

    it('pins Vue 3.5 reactive-array patcher defs as INERT (toSorted/toReversed/toSpliced, Chrome 110)', () => {
      // These defs call the NATIVE method ONLY on `X(this)` — Vue's toRaw-
      // clone receiver. They are reachable only if app code calls the method
      // on a REACTIVE array; the bundle has zero such callers today (dotted
      // occurrence is the def body itself, nothing else).
      // A future ui/vue version that adds a live `.toSorted()` call site adds a
      // dotted occurrence outside the def-body shape → red here → adjudicate.
      // LOCATION 2026-11-11 (vite 8 wave): rolldown moved the Vue runtime
      // patcher block out of the entry into the shared lazy chunk that also
      // carries the Icon component — the defs are still in EXACTLY ONE chunk
      // (token census unchanged: 2/2/2 + findLastIndex 2 + findLast 4). The
      // host is resolved by content, hash-agnostically, and the single-chunk
      // law below keeps any split (two chunks defining these) red.
      const hosts = assetFiles().filter((f) => countOccurrences(readAsset(f), 'toSorted') > 0);
      expect(hosts.length, 'toSorted defs live in exactly one chunk').toBe(1);
      const patchHost = readAsset(hosts[0]);
      for (const name of ['toSorted', 'toReversed', 'toSpliced'] as const) {
        // 2 token occurrences: 1 def key + 1 native call in the def body.
        expect(countOccurrences(patchHost, name), `${name} total`).toBe(2);
        // The only dotted call form must be the def-body clone receiver.
        const dotted = patchHost.match(new RegExp(`\\w*\\(?this\\)?\\.${name}\\(`, 'g')) ?? [];
        expect(dotted.length, `${name} dotted-call census`).toBe(1);
        const foreign =
          countOccurrences(patchHost, `.${name}(`) - countOccurrences(patchHost, `this).${name}(`);
        expect(foreign, `${name} call sites outside the def body`).toBe(0);
      }
      // findLast/findLastIndex (Chrome 97): defs delegate through Vue's Wt
      // helper with a STRING method name — no dotted native call form at all.
      // Occurrences: findLast ×4 = key + "findLast" string + findLastIndex
      // prefix ×2 (key + string).
      expect(countOccurrences(patchHost, 'findLastIndex')).toBe(2);
      expect(countOccurrences(patchHost, 'findLast')).toBe(4);
      expect(countOccurrences(patchHost, '.findLast(')).toBe(0);
      expect(countOccurrences(patchHost, '.findLastIndex(')).toBe(0);
      // These defs must not exist in any OTHER chunk (one-chunk law).
      for (const f of assetFiles()) {
        if (f === hosts[0]) continue;
        for (const name of ['toSorted', 'toReversed', 'toSpliced', 'findLast']) {
          expect(countOccurrences(readAsset(f), name), `${name} in ${f}`).toBe(0);
        }
      }
    });
  });

  describe('the polyfill module is the sanctioned single point (source-level)', () => {
    it('src/polyfills.ts guards ALL THREE above-floor installs and is imported first by main.ts', () => {
      const src = readFileSync(join(__dirname, '..', '..', 'src', 'polyfills.ts'), 'utf8');
      expect(src).toContain("typeof globalThis.structuredClone !== 'function'");
      expect(src).toContain("typeof Array.prototype.at !== 'function'");
      // RT-106 (red-on-parent at cc8a40f8 — the randomUUID guard is the cure):
      expect(src).toContain("typeof globalThis.crypto !== 'undefined'");
      expect(src).toContain("typeof globalThis.crypto.randomUUID !== 'function'");
      expect(src).toContain("typeof globalThis.crypto.getRandomValues === 'function'");
      const main = readFileSync(join(__dirname, '..', '..', 'src', 'main.ts'), 'utf8');
      // './polyfills' must be the first import in the entry (before @phlix/ui).
      const firstImport = main.match(/import '([^']+)'/);
      expect(firstImport?.[1]).toBe('./polyfills');
    });
  });

  /* ------------------------------------------------------------------------
   * CSS SIDE (review M9) — the same ≥ 85 floor governs the shipped stylesheet,
   * where an unsupported selector/property silently DROPS THE WHOLE RULE. The
   * census below is measured 2026-11-03 from the committed single CSS file;
   * every figure is an exact re-pin target (rotation law + docs/runtime-floor.md
   * "CSS features above 85"). The pair law: the `:focus-visible` sites (152 at the 2026-11-06 pin; 155 since the v0.99.28 re-pin; 154 at TIZ-S8) are
   * admitted ONLY because the vendored `[data-tv] :focus` fallback rides in
   * the same file — both halves are asserted together, so a re-vendor that
   * drops the fallback reddens the suite instead of shipping blind D-pad focus.
   * ---------------------------------------------------------------------- */
  describe('CSS features above the floor (review M9)', () => {
    function cssFiles(): string[] {
      expect(existsSync(ASSETS_DIR), `committed bundle missing: ${ASSETS_DIR}`).toBe(true);
      return readdirSync(ASSETS_DIR).filter((f) => f.endsWith('.css'));
    }

    /** The stylesheet index.html actually links (hash-agnostic, entry law). */
    function entryCssName(): string {
      const html = readFileSync(join(PKG_DIR, 'index.html'), 'utf8');
      const m = html.match(/href="\.\/assets\/(index-[^"]+\.css)"/);
      expect(m, 'index.html does not reference an ./assets/index-*.css entry').not.toBeNull();
      return m![1];
    }

    function countAcrossCss(needle: string): number {
      let total = 0;
      for (const f of cssFiles()) total += countOccurrences(readFileSync(join(ASSETS_DIR, f), 'utf8'), needle);
      return total;
    }

    it('the bundle emits exactly one entry stylesheet (index-*.css), and it is the linked one', () => {
      // TIZ-S21 lazy route components: each lazy host page chunk now emits its own
      // sidecar `<Page>-<hash>.css` (loaded on demand by the chunk's preload). The
      // single-ENTRY law is unchanged: exactly one `index-*.css`, the one index.html links.
      const entries = cssFiles().filter((f) => f.startsWith('index-'));
      expect(entries.length, 'entry CSS file count').toBe(1);
      expect(entries[0]).toBe(entryCssName());
    });

    it('pins the above-floor CSS census at measured counts (rotation = adjudication)', () => {
      // :focus-visible Chrome 86 · inset: 87 · aspect-ratio 88 · accent-color 93.
      // Measured 2026-11-03 (batch-3 tree). Movement in ANY of these means the
      // vendored surface changed shape — re-derive the degradation table in
      // docs/runtime-floor.md in the same change, never silently.
      // 155→156: deferred m3 added the host `.stepper-btn:focus-visible` ring
      // (schedule steppers, 2026-11-03) — host surface, attributed.
      // 156→157: ui #v0.99.15 re-vendor added exactly one rule —
      // `.phlix-input.is-invalid .phlix-input__field:focus-visible` (invalid-
      // state input ring; vendored surface, attributed via a scope-hash-
      // stripped selector-set diff of the old vs new committed stylesheet).
      // 41→42: ui #v0.99.22 re-vendor (ambient-canvas fps cure) — the new
      // `.player__ambient` layers carry two negative `inset:` declarations and
      // one media-query rule was hoisted at build time: net +1 site (the
      // pre-existing red at the v0.99.22 re-vendor commit, attributed by a
      // selector-set diff of index-u1vjsYdH.css vs index-DzrZJodb.css and
      // cured here; docs/runtime-floor.md table re-measured in the same change).
      // 157→153: RT-068 (w09-L4) dropped the two host redundant double arms
      // `.audio-track-list__item:focus-visible:focus-visible` and
      // `.subtitle-track-list__item:focus-visible:focus-visible`, mirroring the
      // earlier ChapterList m14 cure. Each doubled selector carried TWO
      // `:focus-visible` tokens; collapsing to one arm removed 2 per file × 2
      // files = −4 (host surface, attributed). Other figures held (RT-069's
      // removal of the dead `@media (max-width:640px)` density fallbacks in
      // RecommendationsScreen/MusicPage deleted no above-floor token).
      // 153→152 (the 152 pin; superseded by 154 at TIZ-S8 below): RT-100/RT-101 (w13-L4) deleted the three overlay components —
      // their compiled focus arms left the bundle — and RT-103 added the
      // toggle-pill ring back: net −2 (two deleted host overlay arms) + 1
      // (`.toggle-pill:focus-visible`) = −1. Attributed by selector-set diff
      // of the old vs new committed host CSS chunk; docs/runtime-floor.md
      // table re-measured in the same change.
      // 42→43: ui #v0.99.25 re-vendor — the vendored `.album-card__link`
      // overlay (anchor-music-nav wave ui `c7f96bc7`, .23-era payload) adds
      // one `position:absolute;inset:0` site; a scoped-hash-stripped
      // selector-set diff of index-B3a2zLUG.css vs index-BVpuTFMB.css shows
      // the other 42 rules as hash twins with this single net addition
      // (measured red at this re-vendor, cured here; docs/runtime-floor.md
      // table re-measured in the same change).
      // 152→154: stale committed package/ rebuilt vs src (TIZ-S8) — host
      // `.tv-settings__back` / `.tv-settings__row` `:focus-visible` ring arms (+2),
      // attributed by scoped-hash-stripped selector-set diff of old vs new chunk;
      // docs/runtime-floor.md table re-measured in the same change.
      // 154→155: @phlix/ui v0.99.27→v0.99.28 re-pin — the ui bundle gains one
      // `.device-sessions-page__card-title:focus:not(:focus-visible)` token (+1),
      // attributed by scoped-hash-stripped selector-set diff of the old vs new
      // committed package/ css; docs/runtime-floor.md re-measured in the same change.
      // 155→172: ui #v1.1.0 re-vendor (PLATE2-TIZEN 2026-12-12) — the ui focus-ring
      // programme widened: scoped-hash-stripped selector-set diff (142→157 rules)
      // shows +17 tokens riding brand-new ring arms (combobox input, theme-toggle
      // link/inert pair, pin-prompt field, capmenu step button, transcode back AND
      // retry split from the old combined arm, sleep-timer option, castmenu
      // btn/panel/action trio, similar-modal result button, parental item select,
      // requests panel, search-box input, books+audiobooks library selects, and
      // the album-card/photo-card art tiles), −1 removed tooltip-combined arm
      // (`.marker-timeline__tick` pair); one old rule re-split. Held-legs by the
      // other css pins: `inset:` 43, `aspect-ratio` 36, `accent-color` 7 — all
      // unchanged, the widening is ring-only. docs/runtime-floor.md re-measured.
      // 172→173 (2026-12-27 #v1.1.2 re-vendor, S-sp-020 wave, FROM MEASURED
      // RED): +1 riding the vendored `.similar-modal__retry` arm group — ui's
      // phlix-ui__player::S-player-023 retry-in-place fix (phlix-ui
      // `23ed7fdec`, in the v1.1.1..v1.1.2 span) added the similar-marker
      // retry button with base/`:focus-visible`/`:hover` rules; the scoped-hash
      // stripped selector-set diff of index-CrDjfip5.css vs index-5-MOLMw3.css
      // (+9 rules / −1 re-hashed shimmer keyframe = net +8) shows the retry
      // trio, the music-bar first/last-child pair (S-player-023) and the RTL
      // :lang usermenu trio (S-shell-049) — of the nine, exactly the ONE
      // `.similar-modal__retry:focus-visible` rule carries an above-floor
      // token. `inset:` 46,
      // `aspect-ratio` 36, `accent-color` 6 all HOLD — the widening is
      // ring-only. docs/runtime-floor.md re-measured in the same change.
      // 173→175 (2026-12-31 S-tizen-014 regen, FROM MEASURED RED): +2 riding
      // the S-tizen-003 exit-confirm card — `.exit-confirm__btn:focus,:focus-
      // visible` and its `--exit` twin (src/components/ExitConfirmOverlay.vue
      // scoped style). The arms were in src since 0fa4f99 but the committed
      // package/ was stale (no lane re-ran `npm run package` after
      // S-tizen-003/019/029/037/041); this regen adopts them. Scoped-hash-
      // stripped selector-set diff of old vs new css: exactly THREE rules
      // carry above-floor tokens — these two ring arms (+2) and the
      // `.exit-confirm` scrim `inset:0` (+1, next leg). The vendored
      // [data-tv] plain-:focus fallback covers the ring class as before.
      expect(countAcrossCss(':focus-visible')).toBe(175);
      // 43→46 (2026-12-12 #v1.1.0, same re-vendor): +3 `inset:` sites riding the
      // ui art-tile overlay refactor (the album-card/photo-card link washes and
      // the media-card__link scrim, the same wave that added their :focus-visible
      // rings above); set-diff attribution, nothing else moved.
      // 46→47 (2026-12-31 S-tizen-014 regen, FROM MEASURED RED): +1 riding
      // the S-tizen-003 `.exit-confirm` scrim (position:fixed;inset:0). The
      // four longhands fold in the assets minifier leg — the S-tizen-035
      // floor leg scopes the SHELL inline style only — the same established
      // posture as the folded `.screensaver` scrim already counted here.
      expect(countAcrossCss('inset:')).toBe(47);
      expect(countAcrossCss('aspect-ratio')).toBe(36);
      // 8→7: RT-103 (w15-L10) replaced the native schedule checkbox (whose
      // 1.25rem `accent-color` arm was the 8th site) with the D-pad-operable
      // toggle pill — border-color driven, no accent-color. Attribution: the
      // removed `.form__checkbox` rule is the only delta in this census.
      // 7→6 (2026-12-12 #v1.1.0): the ui volume-slider family shed one of its
      // two accent-color arms (the muted-thumb variant collapsed into the base
      // `.volume-slider` rule); register segment, music-bar seeks ×2,
      // admin-libraries checkbox and transcoding radio all HOLD (selector-set
      // diff vs the old committed css; only delta in this census).
      expect(countAcrossCss('accent-color')).toBe(6);
    });

    it('carries the vendored [data-tv] plain-:focus fallback the census depends on', () => {
      const css = readFileSync(join(ASSETS_DIR, entryCssName()), 'utf8');
      // Verbatim selector pair (minified form) — the load-bearing cure for
      // :focus-visible on ≤ 85 engines (docs/runtime-floor.md, M9 section).
      // RE-ANCHORED 2026-12-12 at #v1.1.0 (PLATE2-TIZEN, from measured red):
      // upstream widened the rule from the two-selector form
      // `[data-tv] :focus,[data-tv] [data-focusable]:focus{…}` to an explicit
      // element list plus a focusable-ish `[tabindex]` arm and the active-menu
      // selector (selector-set diff vs the old committed css — motivation is
      // ui-side, this leg only records the shape). The CURE semantics are
      // unchanged: the rule still paints the plain-:focus ring on ≤85 engines,
      // same accent ring + black halo declarations as the old rule body. The
      // box-shadow twin below is the anti-hollow-selector law, unchanged.
      expect(css).toContain(
        '[data-tv] a:focus,[data-tv] button:focus,[data-tv] input:focus,[data-tv] select:focus,[data-tv] textarea:focus,[data-tv] [tabindex]:not([tabindex="-1"]):focus,[data-tv] [data-focusable]:focus,[data-tv] .phlix-menu__item.is-active{'
      );
      // And it must be a real ring rule, not a hollow selector:
      expect(css).toContain(
        '[data-tv] a:focus,[data-tv] button:focus,[data-tv] input:focus,[data-tv] select:focus,[data-tv] textarea:focus,[data-tv] [tabindex]:not([tabindex="-1"]):focus,[data-tv] [data-focusable]:focus,[data-tv] .phlix-menu__item.is-active{box-shadow:'
      );
    });

    it('pins the single :has( rule as the known cosmetic dead-rule (upstream half)', () => {
      const css = readFileSync(join(ASSETS_DIR, entryCssName()), 'utf8');
      // Chrome 105 — on the floor engine the ONE segmented-control highlight
      // rule drops, unstyled-state cosmetic only. Pinned count=1: a second
      // `:has(` arrival is a new dependency on ≥ 105 parsing and needs eyes.
      expect(countOccurrences(css, ':has(')).toBe(1);
      expect(css).toContain(':has(input:checked)');
    });

    it('pins the 100dvh (Chrome 108) census with its guarded/unguarded split (RT-067)', () => {
      // docs/runtime-floor.md "CSS features above 85" carries the matching row.
      // Measured 2026-11-06 at tip 1c09f99 — 7 `100dvh` tokens, all in the
      // VENDORED @phlix/ui stylesheet (the tizen host styles use none):
      //   * 5 GUARDED — the two theater-mode heights (`.player.is-theater`
      //     height/max-height + `.player-page.is-theater .player-page__stage`
      //     height) each sit behind a `@supports not (height:100dvh){…100vh}`
      //     fallback; the token appears once in each guarded rule AND once in
      //     each of the two @supports conditions (3 + 2 = 5) → these degrade to
      //     100vh on ≤ 107, no clamp loss.
      //   * 2 UNGUARDED — `.phlix-menu__list{max-height:calc(100dvh - 16px)}`
      //     and `.usermenu__panel{max-height:calc(100dvh - var(--space-4))}`
      //     have no vh fallback: on ≤ 107 the declaration drops and long menus
      //     lose their viewport clamp (cosmetic overflow, no crash — the cure is
      //     an upstream @phlix/ui double-declare, out of this repo's pin scope).
      // A count move here means the vendored menu/theater CSS reshaped →
      // re-derive this split and the floor-doc row together (tripwire law).
      // 7→12 (2026-12-12 #v1.1.0 re-vendor, PLATE2-TIZEN, from measured red):
      // population re-derived on the new entry css — 12 tokens = 3 guard-
      // CONDITION tokens (2→3: the theater/stage pair plus a NEW shell
      // `min-height:100dvh` guard) + 9 rule tokens: theater/stage trio and
      // the new shell min-height ride @supports-protected (degrade to 100vh/
      // auto on ≤107); `.phlix-modal__panel` max-height carries an in-rule
      // `height:calc(100vh - 2*space-6)` twin (declaration drops on ≤108, the
      // vh cap survives — same-declare safety); THREE viewport clamps are
      // unguarded-but-benign drops (`.phlix-combobox__list` +
      // `.phlix-select__list` `max-height:min(280px,100dvh - 16px)` keep the
      // 280px cap without viewport support) plus the two legacy survivors
      // below (menu__list 16px, usermenu__panel space-4). Cosmetic class,
      // unchanged doctrine; docs/runtime-floor.md row re-measured same change.
      const css = readFileSync(join(ASSETS_DIR, entryCssName()), 'utf8');
      expect(countAcrossCss('100dvh')).toBe(12);
      expect(countOccurrences(css, '@supports not (height:100dvh)')).toBe(3);
      // The two unguarded clamps — named so their removal upstream is noticed.
      expect(css).toContain('max-height:calc(100dvh - 16px)');
      expect(css).toContain('max-height:calc(100dvh - var(--space-4))');
    });

    /* ------------------------------------------------------------------
     * RT-107 (review tizen__crossfe M2, lane w24-L3 2026-11-09) — the
     * largest above-floor CSS feature was entirely unpinned, and the floor
     * doc's "complete measured census" claim was falsified by its own file.
     * The #v0.99.25 re-vendor carries the ui c7f96bc7 floor-fallbacks cure;
     * this wave converts the doc's provisional "Info, unpinned" note into a
     * governance PIN: exact token census + machine-checked guard
     * completeness. RED-ON-PARENT at cc8a40f8: the floor-doc row asserts
     * (the CSS bytes themselves were already correct — the gap was purely
     * that nothing checked them).
     * ---------------------------------------------------------------- */
    it('pins the color-mix() (Chrome 111) census with machine-checked guard completeness (RT-107)', () => {
      // Measured 2026-11-09 at cc8a40f8, single stylesheet (hash-agnostic).
      // Re-measured at ui v1.0.2 (was 49 = 14 probes + 35 sites). 51 `color-mix(` tokens = 15 @supports probe CONDITIONS (one per
      // guard block, never declarations) + 36 declaration sites spread
      // across the vendored auth/badge/syncplay/invite/ambient surfaces.
      // 51→75 (2026-12-12 #v1.1.0 re-vendor, PLATE2-TIZEN, from measured red):
      // 75 tokens = 20 probe conditions + 55 declaration sites (all sites ride
      // the entry sheet; probe tokens also appear in two lazy sheets — the
      // cross-asset totals below are the census legs, the classifier runs on
      // the entry sheet as before). Guard completeness stays machine-checked;
      // see the exception roster inside for the ONLY population change that
      // matters: two `.syncplay-modal__rooms-error` declarations arrived
      // WITHOUT a guard twin (ui v1.1.0 restyled the chip past its
      // floor-fallbacks campaign coverage).
      const css = readFileSync(join(ASSETS_DIR, entryCssName()), 'utf8');
      expect(countAcrossCss('color-mix(')).toBe(75);
      expect(countAcrossCss(COLOR_MIX_PROBE)).toBe(20);
      // Guard completeness: every declaration site rides a plain-color twin
      // of the SAME selector inside an @supports-not guard body. Zero same-
      // rule double-declares, ZERO unguarded sites → on ≤ 110 the whole
      // population renders the guard-body fallbacks: tint/gradient loss
      // (cosmetic), no rule loss — color-mix is a VALUE, its drop
      // granularity is the single declaration. An unguarded arrival upstream
      // reddens this pin, it does not silently degrade the field.
      // ADJUDICATED 2026-12-12: it DID redden — the 2-site arrival above.
      // Disposition follows the 100dvh precedent (named, documented, cosmetic
      // accepted-drop: on ≤110 the error chip's tinted background/border drop
      // to transparent, text + `color:var(--error)` survive — no rule loss,
      // no crash). The zero-unguarded law becomes an EXACT-SET law so the
      // tripwire stays armed: any third unguarded site, any change to the
      // guard partition, or the two exceptions quietly getting guarded
      // upstream (which would SHrink this set) all redden here. Upstream cure
      // owed to @phlix/ui (guard twins for rooms-error); this pin flips back
      // to '' when the fix lands — ledger row in docs/runtime-floor.md.
      const census = classifyColorMixSites(css);
      expect(census.declarationSites).toBe(55);
      expect(census.blockGuarded).toBe(53);
      expect(census.doubleDeclared).toBe(0);
      const unguarded = census.unguarded.map((s) => s.replace(/\[data-v-[0-9a-f]+\]/g, ''));
      expect(unguarded.sort().join(' , ')).toBe(
        ['.syncplay-modal__rooms-error {background}', '.syncplay-modal__rooms-error {border}'].sort().join(' , ')
      );
      // Floor-doc completeness (the claim RT-107 exists to restore): the
      // census table must carry the color-mix row matching these numbers.
      const doc = readFileSync(join(PKG_DIR, '..', 'docs', 'runtime-floor.md'), 'utf8');
      expect(doc).toContain('| `color-mix()` | Chrome **111** | 75 (20 probes + 55 sites) |');
    });

    /* ------------------------------------------------------------------
     * S-tizen-035 (finding phlix-tizen-049 [Low]) — the SHELL-CARRIER leg.
     * Every census above scans package/assets/; the splash CSS does not live
     * there — it is the inline <style> of the compiled package/index.html,
     * minified by vite's html-proxy CSS leg. That leg ran lightningcss with
     * UNSCOPED targets, so the minifier folded the C3 floor pairing written
     * in index.html (`inset: 0` + the four top/right/bottom/left longhands —
     * the shorthand is Chrome 87, the repo floor is 85, docs/runtime-floor.md)
     * down to `inset:0` ALONE: the shipped shell carried only the above-floor
     * form, so on 85/86 engines the splash shrink-wraps at its static
     * position instead of covering the viewport — the exact defect the
     * source comment swears against. The cure is build config (vite.config.ts
     * re-minifies the shell <style> with floor targets); THIS is the
     * tripwire, written from a MEASURED RED on the pre-cure committed
     * package/index.html. If a future build leg re-scopes shell
     * minification away from the floor, this reddens first.
     * ---------------------------------------------------------------- */
    it('keeps the Chrome-87 inset longhands in the shipped shell <style> (S-tizen-035)', () => {
      // The REAL <style> element only: the head CSP comment mentions
      // "<style> block" as prose, so HTML comments are stripped before
      // matching — a naive regex would start inside the comment.
      const stripComments = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '');

      // Source carrier: the pairing law itself — shorthand AND all four
      // longhands, value 0 (a source-side removal is a red, not a silent
      // license for the minifier to fold the other half).
      const srcHtml = readFileSync(join(PKG_DIR, '..', 'index.html'), 'utf8');
      const srcStyle = /<style[^>]*>([\s\S]*?)<\/style>/.exec(stripComments(srcHtml));
      expect(srcStyle, 'the source shell carries its inline <style> block').not.toBeNull();
      const srcSplash = /#phlix-splash\s*\{([^}]*)\}/.exec(srcStyle![1]);
      expect(srcSplash, 'the source declares the base splash rule').not.toBeNull();
      expect(srcSplash![1], 'source keeps the `inset` shorthand').toMatch(/inset:\s*0/);
      for (const side of ['top', 'right', 'bottom', 'left']) {
        expect(
          new RegExp(`${side}:\\s*0`).test(srcSplash![1]),
          `source keeps the ${side}: 0 longhand`
        ).toBe(true);
      }

      // Compiled carrier: the longhands must SURVIVE minification — this is
      // the arm that measured red pre-cure (the folded shell kept only
      // `inset:0`). Each side is pinned as a whole declaration in the
      // minified rule body; value equality (0) is what makes the pair
      // cascade-safe, so any other value here is a visual change, not a
      // fold. `inset:0` itself is NOT pinned in the built form: a
      // floor-scoped minifier legitimately drops it as the redundant half.
      const builtHtml = readFileSync(join(PKG_DIR, 'index.html'), 'utf8');
      const builtStyle = /<style>([\s\S]*?)<\/style>/.exec(stripComments(builtHtml));
      expect(builtStyle, 'the compiled shell carries its inline <style> block').not.toBeNull();
      const builtSplash = /(?:^|})#phlix-splash\{([^}]*)\}/.exec(builtStyle![1]);
      expect(
        builtSplash,
        'the base #phlix-splash rule survives into the shipped shell'
      ).not.toBeNull();
      const body = builtSplash![1];
      // The four sides are load-bearing only because the element is fixed —
      // the finding's failure mode is "fixed auto-inset element shrink-wraps".
      expect(body, 'the shipped splash rule stays position:fixed').toContain('position:fixed');
      for (const side of ['top', 'right', 'bottom', 'left']) {
        expect(
          new RegExp(`(?:^|;)${side}:0(?:;|$)`).test(body),
          `${side}:0 longhand present in the shipped shell (inset is Chrome 87, floor is 85)`
        ).toBe(true);
      }
    });
  });

  /* ------------------------------------------------------------------------
   * CLAIM SIDE (M-TIZEN-08 / review tizen__exploiter lineage) — the surface
   * that SAYS what engines are supported must never undercut the ≥ 85 floor
   * this file enforces on the bundle itself.
   *
   * Why these are three non-numeric laws, not a floor computation: the brief
   * asked to "parse config.xml required applications, assert implied floor >=
   * 85". That arithmetic needs a Tizen-platform ↔ Chromium-major mapping, and
   * the canonical contract REFUSES to fabricate one (docs/runtime-floor.md:
   * required_version is "a Tizen platform version, not a Chromium version").
   * Inventing a mapping here would make the test less truthful, not more. So:
   *  L1 — the manifest can never carry an engine claim (zero Chrome/Chromium
   *       tokens; required_version stays the pinned platform literal), so it
   *       can never state a floor below 85 — or above it, either;
   *  L2 — the adjudication that keeps L1 honest stays on the books: if anyone
   *       ever attaches a Chromium implication to 6.5 (in either direction),
   *       the pinned sentence reddens here and the whole trio re-adjudicates;
   *  L3 — every hand-written doc that SPEAKS engine versions must state the
   *       bounded contract in the same breath (floor literal + canonical
   *       pointer), which kills the unbounded "pre-Chrome-98 webviews" reading
   *       — the actual shipped survivor — from ever living in docs again.
   * ---------------------------------------------------------------------- */
  describe('claim side — manifest and docs must never undercut the floor (M-TIZEN-08)', () => {
    const REPO = join(__dirname, '..', '..');

    it('L1: the .wgt manifest carries no engine claim; required_version stays the pinned platform literal', () => {
      // A <chrome|chromium> token in the manifest would be an engine-version
      // promise the repo cannot adjudicate (L2 law) — and a pre-85 one would
      // directly contradict this file's bundle enforcement. Preventative: no
      // such token exists today (disclosed green, not red-on-parent).
      for (const rel of ['app/config.xml', 'package/config.xml']) {
        const xml = readFileSync(join(REPO, rel), 'utf8');
        expect(xml.toLowerCase(), `${rel} must not mention Chrome/Chromium`).not.toMatch(
          /chro?mium|chrome/
        );
        const m = xml.match(/required_version="([^"]+)"/);
        expect(m, `${rel} declares a required_version`).not.toBeNull();
        // Tizen PLATFORM version (never a Chromium major — see L2). If the
        // supported device population changes, this pin, docs/runtime-floor.md
        // and the README rotate together, with attribution (tripwire law).
        expect(m![1], `${rel} required_version`).toBe('6.5');
      }
    });

    it('L2: the floor doc keeps its no-fabricated-mapping adjudication of required_version', () => {
      // The manifest's install gate is honest ONLY while docs/runtime-floor.md
      // still declares 6.5 a platform version, not a Chromium version, and
      // refuses to map it. Reddening this pin forces re-adjudication of L1's
      // literal and every claim-surface doc (L3) in the same change.
      const doc = readFileSync(join(REPO, 'docs', 'runtime-floor.md'), 'utf8');
      expect(doc).toContain('not a Chromium version');
      expect(doc).toContain('does not fabricate');
    });

    it('L3: every claim-surface doc that speaks engine versions states the bounded contract', () => {
      // Corpus: the hand-written user-facing surfaces. Excluded by design:
      // docs/runtime-floor.md (the contract itself), VERIFICATION.md +
      // CHANGELOG.md (dated historical records — estate law keeps them
      // verbatim), AGENTS.md/CLAUDE.md (caliber-managed mirrors), and the
      // manifest (L1 forbids it speaking engine versions at all).
      // Trigger = the file makes a numeric engine/version-shaped statement;
      // obligation = it must simultaneously bound the claim: the ≥ 85 floor
      // literal AND the canonical pointer. Red-on-parent at e4c81bb was
      // DEVELOPER.md ("for pre-Chrome-98 Tizen webviews", unbounded);
      // README.md and src/polyfills.ts were already reconciled (green).
      const ENGINE_CLAIM = /(pre-?chrome|chrome[- ]?\d|chromium\s*[≥><=]?\s*\d|chrome\d{2,})/i;
      for (const rel of ['README.md', 'DEVELOPER.md', 'src/polyfills.ts']) {
        const text = readFileSync(join(REPO, rel), 'utf8');
        if (!ENGINE_CLAIM.test(text)) continue;
        const bounded =
          (text.includes('Chromium ≥ 85') || text.includes('Chromium >= 85')) &&
          text.includes('docs/runtime-floor.md');
        expect(bounded, `${rel} speaks engine versions but does not state the Chromium ≥ 85 contract + canonical pointer`).toBe(true);
      }
    });
  });

  /* ------------------------------------------------------------------------
   * UI-DIST CENSUS (S-tizen-026 / findings tizen-035 + tizen-036) — the agent
   * docs (AGENTS.md, CLAUDE.md, DEVELOPER.md) state FACTS about the vendored
   * @phlix/ui chunk graph: what the default-off VITE_PHLIX_TV_ADMIN flag does
   * and does not drop, that the ui Connect screen ships its Scan affordance
   * behind the `connectScan ?? null` gate, and that the vendored ui sets no
   * `config.errorHandler` (the tizen bridge owns the single assignment).
   * Until now each claim lived on a hand re-grep "at every re-pin" — and the
   * AdminLayout claim was outright FALSE at the finding (tizen-036: the chunk
   * ships in the default build; the flag gates nav-entry + route-spread
   * only). This block mechanizes every cited chunk fact against the
   * committed package/ bytes (plus the installed vendor dist for the
   * vendor-side legs) and pins the corrected doc wording beside it: a re-pin
   * that moves the graph, or a doc edit that drifts from the bytes, reddens
   * here. Rotation law as everywhere in this file — moved pins are re-pins
   * with attribution, never silent resets. Measured 2026-12-31 at the
   * #v1.1.2 pin after S-tizen-014: 138 package/assets chunks (the six
   * ui-internal duplicate locale MESSAGES twins are gone — see the
   * tizen-019 arm below), 202 vendor dist files.
   * ---------------------------------------------------------------------- */
  describe('ui-dist census — doc chunk facts vs the shipped graph (tizen-035 / tizen-036)', () => {
    const REPO = join(__dirname, '..', '..');
    const UI_DIST_DIR = join(REPO, 'node_modules', '@phlix', 'ui', 'dist');

    function uiDistFiles(): string[] {
      expect(existsSync(UI_DIST_DIR), `installed @phlix/ui dist missing: ${UI_DIST_DIR}`).toBe(true);
      return readdirSync(UI_DIST_DIR).filter((f) => f.endsWith('.js'));
    }

    it('AdminLayout: the chunk SHIPS in the default build; the flag gates routes only (tizen-036)', () => {
      // The false claim ("the flag drops the admin-layout chunk") survived
      // because nothing re-grepped the committed bytes. Truth on disk at
      // #v1.1.2: exactly one AdminLayout-*.js in package/assets, referenced
      // twice from the entry chunk (the preload map + the lazy import() at
      // buildAdminRoutes' spread site) — with the flag off no route ever
      // resolves to it, so it is shipped-but-never-fetched, NOT dropped. A
      // re-pin (or ui follow-up) that actually excludes the chunk reddens
      // the length pin HERE: rotate the pin and the three doc bullets
      // together, with attribution.
      const adminChunks = assetFiles().filter((f) => f.startsWith('AdminLayout-'));
      expect(adminChunks.length, 'AdminLayout chunk count in the committed build').toBe(1);
      expect(countOccurrences(readAsset(entryChunkName()), 'AdminLayout-')).toBe(2);
      // The chunk never self-references its own name — both entry hits are
      // host-side linkage.
      expect(countOccurrences(readAsset(adminChunks[0]), 'AdminLayout-')).toBe(0);
    });

    it('the corrected AdminLayout wording is pinned in all three doc surfaces (tizen-036)', () => {
      // The census only stays honest if the prose it pins says the same
      // thing: the shared marker "admin-layout chunk still ships" must
      // appear on every surface that ever carried the claim, and no retired
      // false phrasing may come back. Re-introducing "drops the admin-layout
      // chunk" without moving the graph is a lie about the shipped bytes —
      // red here.
      for (const rel of ['AGENTS.md', 'CLAUDE.md', 'DEVELOPER.md']) {
        const doc = readFileSync(join(REPO, rel), 'utf8');
        expect(doc, `${rel} carries the corrected AdminLayout claim`).toContain(
          'admin-layout chunk still ships'
        );
        expect(
          doc,
          `${rel} revives a false admin-layout exclusion claim`
        ).not.toMatch(
          /drops the admin-layout chunk|plus the admin-layout chunk|keeps the admin-layout chunk out of boot/
        );
      }
    });

    it('ConnectPage: the ui Scan affordance ships behind the connectScan gate at the pin (tizen-035)', () => {
      // AGENTS.md's "re-grepped in dist/ConnectPage-*.js at every re-pin"
      // claim, mechanized on BOTH carriers: the installed vendor chunk (the
      // prose's literal target) and the committed widget chunk (what the TV
      // actually loads). One `connectScan` token each — the
      // `I?.connectScan??null` resolve that decides whether the Scan
      // affordance renders; the widget side additionally carries the
      // `connect__scan` class family. A re-pin that moves the affordance
      // upstream (renamed seam, different codegen, dropped) reddens here
      // before the doc's "still shipped" note can rot.
      const vendorConnect = uiDistFiles().filter((f) => f.startsWith('ConnectPage-'));
      expect(vendorConnect.length, 'vendor ConnectPage chunk count').toBe(1);
      expect(
        countOccurrences(readFileSync(join(UI_DIST_DIR, vendorConnect[0]), 'utf8'), 'connectScan')
      ).toBe(1);
      const widgetConnect = assetFiles().filter((f) => f.startsWith('ConnectPage-'));
      expect(widgetConnect.length, 'widget ConnectPage chunk count').toBe(1);
      const shipped = readAsset(widgetConnect[0]);
      expect(countOccurrences(shipped, 'connectScan')).toBe(1);
      expect(shipped).toContain('connect__scan');
    });

    it('config.errorHandler: zero vendor sets, exactly one host bridge (tizen-035)', () => {
      // AGENTS.md's grep-proof behind the runtime-diagnostics design — "the
      // vendored @phlix/ui sets none (config.errorHandler — zero hits across
      // dist/*.js)" — now machine-held at every CI run instead of by hand
      // every re-pin. Vendor side: 0 occurrences across all dist/*.js at
      // #v1.1.2. Widget side: exactly 1 across all package/assets chunks,
      // and it is the entry's own host assignment (`C.config.errorHandler=`)
      // — not a vendor set surfacing in the bundle. If a future ui release
      // starts setting its own handler, the vendor pin reddens FIRST: that
      // is the fact the doc's "this overrides nothing" rests on.
      let vendorHits = 0;
      for (const f of uiDistFiles()) {
        vendorHits += countOccurrences(readFileSync(join(UI_DIST_DIR, f), 'utf8'), 'config.errorHandler');
      }
      expect(vendorHits, 'config.errorHandler across installed @phlix/ui dist/*.js').toBe(0);
      expect(countMatchesAcrossAssets(/config\.errorHandler/g)).toBe(1);
      expect(countOccurrences(readAsset(entryChunkName()), 'config.errorHandler')).toBe(1);
    });

    it('S-tizen-014 (tizen-019): the ui-internal duplicate locale chunks are gone', () => {
      // The finding: ui's internal lazy-locale MESSAGES chunks re-emitted in
      // package/assets as byte-identical twins of the client's SHA-pinned
      // vendored copies (de/es/fr/it/pt_BR/ja, 259,777 B of dead payload —
      // tizen's messages seam never runs ui's loader, so the twins were not
      // even fetched). The cure is the `phlix-ui-locale-messages-dedup` leg
      // in vite.config.ts: ui's loader specifiers resolve onto the vendored
      // modules, so the family collapses to ONE chunk per locale. Two
      // tripwires, both re-pin safe (no hashed names hard-coded):
      //  1. exactly one JS asset per locale tag exports <TAG>_MESSAGES — a
      //     re-emitted ui-internal twin makes the count 2. The error-catalog
      //     family exports <TAG>_ERROR_CATALOG and is deliberately untouched
      //     (unique, referenced by ui's error seam).
      //  2. no two JS assets share content bytes — the duplicate-pair class
      //     in any shape, not just the locale family.
      const byTag = new Map<string, string[]>([
        ['es', []],
        ['fr', []],
        ['de', []],
        ['it', []],
        ['pt_BR', []],
        ['ja', []],
      ]);
      for (const f of assetFiles()) {
        for (const [tag, hits] of byTag) {
          if (
            f.startsWith(`${tag}-`) &&
            new RegExp(`as ${tag.toUpperCase()}_MESSAGES\\b`).test(readAsset(f))
          ) {
            hits.push(f);
          }
        }
      }
      for (const [tag, hits] of byTag) {
        expect(hits.length, `${tag} MESSAGES chunk count (ui-internal twin re-arrival)`).toBe(1);
      }
      const seen = new Map<string, string>();
      for (const f of assetFiles()) {
        const digest = createHash('sha256').update(readAsset(f)).digest('hex');
        expect(seen.has(digest), `${f} is byte-identical to ${seen.get(digest) ?? ''}`).toBe(false);
        seen.set(digest, f);
      }
    });
  });
});
