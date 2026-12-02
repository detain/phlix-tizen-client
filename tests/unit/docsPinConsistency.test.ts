/**
 * docsPinConsistency — M-TIZEN-14 five-docs pin law (review tizen__writer MAJOR-2:
 * "Version-pinning claims: five documents, four answers, none current").
 *
 * WHAT IT PINS: every CURRENT `@phlix/*` pin claim carried in the five documents
 * (README.md, DEVELOPER.md, docs/i18n.md, AGENTS.md, CLAUDE.md) must equal the
 * tag pin in package.json — the single source of truth for library pins.
 * Sibling of tests/unit/versionStamping.test.ts (which single-sources the WIDGET
 * version from package.json into config.xml + telemetry); this suite single-
 * sources the DEPENDENCY story from package.json into the prose. Together they
 * close the two axes the writer review found drifting.
 *
 * Why equality-on-claim-surfaces and not a blanket version sweep: docs/i18n.md
 * (and any doc, tomorrow) may legitimately NARRATE version history ("until the
 * v0.99.5 re-pin…") — history is verbatim and out of scope. Each CURRENT claim
 * therefore has a structured anchor this suite extracts; a re-pin lane that
 * forgets a doc reddens exactly the missed arm.
 *
 * Zero runtime imports (versionStamping idiom): reads FILE TEXT only, never
 * imports src/ or node_modules, so the pin cannot self-reference what it checks.
 *
 * RED-ON-PARENT: at 39f4c7a every arm except the contracts/syncplay halves of
 * AGENTS.md/CLAUDE.md fails — README badge+list carry v0.99.1/v0.4.6/v0.1.4,
 * DEVELOPER.md:14 carries v0.99.0/v0.4.3 and omits syncplay, docs/i18n.md:25
 * claims resolved pin v0.99.8, AGENTS.md/CLAUDE.md pin lines claim v0.99.8,
 * and DEVELOPER.md's troubleshooting hardcodes a fossil "v0.74.0" export
 * contract. Measured reds are recorded in the fix report.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const REPO = path.resolve(__dirname, '..', '..');
const read = (rel: string) => readFileSync(path.join(REPO, rel), 'utf8');

const SEMVER = String.raw`\d+\.\d+\.\d+`;

/** First capture group of `re` in `text`, or null. */
function grab(text: string, re: RegExp): string | null {
  const m = text.match(re);
  return m ? m[1] : null;
}

describe('dependency-pin doc law — single source is package.json (M-TIZEN-14)', () => {
  const pkg = JSON.parse(read('package.json'));
  const readme = read('README.md');
  const developer = read('DEVELOPER.md');
  const i18nDoc = read(path.join('docs', 'i18n.md'));
  const agents = read('AGENTS.md');
  const claude = read('CLAUDE.md');

  // The SSOT itself must speak in exact tags — a branch/SHA/loose pin here would
  // silently invalidate every doc arm below (the docs copy the TAG).
  const tagPins: Record<string, string | null> = {
    ui: grab(pkg.dependencies['@phlix/ui'] ?? '', new RegExp(`^github:detain/phlix-ui#v(${SEMVER})$`)),
    contracts: grab(pkg.dependencies['@phlix/contracts'] ?? '', new RegExp(`^github:detain/phlix-contracts#v(${SEMVER})$`)),
    syncplay: grab(pkg.dependencies['@phlix/syncplay'] ?? '', new RegExp(`^github:detain/phlix-syncplay#v(${SEMVER})$`)),
  };

  it('package.json pins all three @phlix libraries to exact version tags (the doc arms read from here)', () => {
    expect(tagPins.ui).not.toBeNull();
    expect(tagPins.contracts).not.toBeNull();
    expect(tagPins.syncplay).not.toBeNull();
  });

  it('README badge carries the @phlix/ui tag', () => {
    expect(grab(readme, new RegExp(`%40phlix%2Fui-v(${SEMVER})-f5a524`))).toBe(tagPins.ui);
  });

  it('README Tech Stack list carries all three current tags', () => {
    for (const lib of ['ui', 'contracts', 'syncplay'] as const) {
      const expectRe = new RegExp(
        String.raw`^- \*\*\[\`@phlix/${lib}\`\]\(https://github\.com/detain/phlix-${lib}\)\*\* \`v(${SEMVER})\``,
        'm',
      );
      expect(grab(readme, expectRe), `README Tech Stack @phlix/${lib} line`).toBe(tagPins[lib]);
    }
  });

  it('README Tech Stack names package.json as the pin source + this gate by name', () => {
    expect(readme).toMatch(/source of truth: `package\.json`/);
    expect(readme).toMatch(/docsPinConsistency\.test\.ts/);
  });

  it('DEVELOPER.md header states all three github tag pins', () => {
    const header = grab(developer, new RegExp(String.raw`^(Pinned dependencies[^\n]*)`, 'm'));
    expect(header, 'DEVELOPER.md "Pinned dependencies:" line exists').not.toBeNull();
    expect(header ?? '').toContain(`phlix-ui#v${tagPins.ui}`);
    expect(header ?? '').toContain(`phlix-contracts#v${tagPins.contracts}`);
    expect(header ?? '', 'syncplay was omitted entirely by the review').toContain(`phlix-syncplay#v${tagPins.syncplay}`);
  });

  it('DEVELOPER.md export-contract prose speaks of THE PINNED TAG, never a fossil version', () => {
    // v0.74.0-era hardcoded "must export" line — the review's fifth answer, a pin
    // string so old it predates the 0.99 lineage entirely. The law is about the
    // pinned tag, so the sentence must not carry a number at all.
    expect(developer).not.toMatch(/@phlix\/ui`? v0\.\d+\.\d+`? must export/);
    expect(developer).toMatch(/The pinned `@phlix\/ui` tag must export/);
  });

  it('docs/i18n.md seam section carries the installed ui tag + distinguishes the locale-bundle PIN ref', () => {
    expect(grab(i18nDoc, new RegExp(`Installed pin: \`@phlix/ui\` \`github:detain/phlix-ui#v(${SEMVER})\``)))
      .toBe(tagPins.ui);
    // The conflation the review caught: the heading stated the VENDORED locale ref
    // (a580410f, v0.99.8-era) as the "resolved pin". That phrasing is dead law.
    expect(i18nDoc).not.toMatch(/resolved pin `v/);
    expect(i18nDoc).toMatch(/ui-locale-bundles\/PIN/);
  });

  it('AGENTS.md pin line carries all three current tags', () => {
    expect(grab(agents, new RegExp(String.raw`@phlix/ui#v(${SEMVER})`)), 'AGENTS.md @phlix/ui').toBe(tagPins.ui);
    expect(grab(agents, new RegExp(`@phlix/contracts#v(${SEMVER})`)), 'AGENTS.md @phlix/contracts').toBe(tagPins.contracts);
    expect(grab(agents, new RegExp(`@phlix/syncplay#v(${SEMVER})`)), 'AGENTS.md @phlix/syncplay').toBe(tagPins.syncplay);
  });

  it('CLAUDE.md pin line carries all three current tags', () => {
    for (const lib of ['ui', 'contracts', 'syncplay'] as const) {
      const anchor = lib === 'ui'
        ? new RegExp(`Pinned: \`@phlix/ui\` \`github:detain/phlix-ui#v(${SEMVER})\``)
        : new RegExp(`\`@phlix/${lib}\` \`#v(${SEMVER})\``);
      expect(grab(claude, anchor), `CLAUDE.md @phlix/${lib}`).toBe(tagPins[lib]);
    }
  });
});

/**
 * docs/i18n.md locale-lineage currency — S-tizen-02 (findings phlix-tizen-002
 * + phlix-tizen-029): the M-TIZEN-14 law above stops at the INSTALLED ui tag;
 * it never gated the locale-bundle PROSE, so the "what is pinned right now"
 * paragraph recited the v0.99.27-era ref/counts through five later waves
 * (the v0.99.28 rotation and the v1.0.0/v1.0.2/v1.0.3 stamp-only re-anchors)
 * without a single red. This block extends the law to the vendor story: the
 * PIN manifest is the single lineage authority, the doc states only what the
 * PIN implies, and every CURRENT claim the doc makes about the vendor — the
 * pinned short-ref, the key/group counts, the top per-wave bullet's ref and
 * the single-authority designation — is compared here against the PIN and
 * the measured bundle catalogs. History bullets stay verbatim and out of
 * scope (same law as above); only the structured current-claim anchors
 * redden.
 *
 * Still zero runtime imports: the bundle catalogs are evaluated from their
 * FILE TEXT with the type-only import and the `satisfies` clause stripped, so
 * the gate cannot self-reference the build it checks. `PIN` and
 * `src/i18n/ui-locale-bundles/*` are strictly READ inputs. All six translated
 * bundles are measured (they are key-set-identical — gated by
 * i18nLocales.test.ts — so drift in any one is drift in the vendor).
 */
describe('docs/i18n.md locale-lineage currency — single authority is the bundle PIN (S-tizen-02)', () => {
  const i18n = read('docs/i18n.md');

  type PinManifest = {
    source: string;
    branch: string;
    ref: string;
    directory: string;
    files: Record<string, { source_sha256: string; vendored_sha256: string }>;
  };
  const pin = JSON.parse(read('src/i18n/ui-locale-bundles/PIN')) as PinManifest;

  /** Two-level key counts (groups / flat leaves) measured from bundle TEXT. */
  function bundleCounts(file: string): { groups: number; keys: number } {
    const src = read(`src/i18n/ui-locale-bundles/${file}`);
    const exportName = grab(src, /export const (\w+)_MESSAGES = \{/);
    expect(exportName, `${file} lost its export shape`).not.toBeNull();
    const body = src
      .replace(/import type[^\n]*\n/g, '')
      .replace(`export const ${exportName}_MESSAGES = {`, `const ${exportName}_MESSAGES = {`)
      .replace(/\}\s*satisfies\s*PhlixMessages\s*;/, '}\n');
    const catalog: Record<string, Record<string, string>> = new Function(`${body}; return ${exportName}_MESSAGES;`)();
    const groups = Object.keys(catalog);
    return {
      groups: groups.length,
      keys: groups.reduce((n, g) => n + Object.keys(catalog[g]).length, 0),
    };
  }

  const TRANSLATED_BUNDLES = ['es.ts', 'fr.ts', 'de.ts', 'it.ts', 'pt_BR.ts', 'ja.ts'];

  it('the current-claim paragraph recites THE PIN ref — every occurrence, exactly once', () => {
    const claims = Array.from(i18n.matchAll(/What is pinned right now: ref `([0-9a-f]{8})`/g));
    expect(claims.length, 'docs/i18n.md lost its "What is pinned right now" anchor').toBeGreaterThanOrEqual(1);
    for (const [claim, docRef] of claims) {
      expect(docRef, `docs/i18n.md current claim "${claim.trim()}" disagrees with the PIN ref`).toBe(pin.ref.slice(0, 8));
    }
    // phlix-tizen-029's fear in its exact shape: a SECOND live "current claim"
    // line — even one that happens to agree with the PIN — is a competing
    // authority. There is ONE current-claim anchor, in one paragraph.
    expect(claims.length, 'docs/i18n.md carries more than one current-claim anchor').toBe(1);
  });

  it('every "carries N keys (M groups)" claim matches every measured bundle', () => {
    const claims = Array.from(i18n.matchAll(/carries\s+(\d+) keys \((\d+) groups\)/g));
    expect(claims.length, 'docs/i18n.md lost its count-claim anchor').toBeGreaterThanOrEqual(1);
    for (const file of TRANSLATED_BUNDLES) {
      const { groups, keys } = bundleCounts(file);
      for (const [claim, k, g] of claims) {
        expect(Number(k), `docs/i18n.md claim "${claim.trim()}" vs ${file} keys`).toBe(keys);
        expect(Number(g), `docs/i18n.md claim "${claim.trim()}" vs ${file} groups`).toBe(groups);
      }
    }
  });

  it('the top per-wave lineage bullet carries the current PIN ref', () => {
    const intro = i18n.indexOf('The authoritative per-wave lineage');
    expect(intro, 'docs/i18n.md lost its authoritative-lineage intro').toBeGreaterThan(-1);
    const topLine = i18n.slice(intro).match(/^- \*\*[^\n]+$/m)?.[0];
    expect(topLine, 'no per-wave bullet follows the lineage intro').toBeDefined();
    expect(topLine).toContain(pin.ref.slice(0, 8));
  });

  it('the doc names the PIN as the single lineage authority', () => {
    expect(/Single lineage authority/i.test(i18n), 'the single-authority declaration vanished').toBe(true);
    // The two diverging narratives this finding split must not silently
    // re-merge: the current-claim paragraph defers to the bullet list, and
    // the bullets defer to the PIN file.
    expect(i18n).toMatch(/is this document's ONLY lineage narrative/);
  });

  it('the PIN manifest is still a complete seven-file double-hash record', () => {
    // The arms above trust the PIN; this one guards the trust. Four
    // stamp-only re-anchors in a row made a "ref moved, hashes held" file
    // shape normal — if a re-vendor lane ever forgets a file entry, the
    // doc's fourteen-hash arithmetic and the lineage story rot silently.
    expect(pin.source).toBe('phlix-ui');
    expect(pin.branch).toBe('master');
    expect(pin.ref).toMatch(/^[0-9a-f]{40}$/);
    const entries = Object.entries(pin.files);
    expect(entries.length).toBe(7);
    for (const [file, hashes] of entries) {
      expect(hashes.source_sha256, file).toMatch(/^[0-9a-f]{64}$/);
      expect(hashes.vendored_sha256, file).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
