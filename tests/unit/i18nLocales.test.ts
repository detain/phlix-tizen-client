/**
 * Six-locale integrity suite — the law-gate for BOTH catalogs shipped by the
 * feat/i18n-locales lane (es, fr, de, it, pt_BR, ja):
 *
 *  A. UI SEAM (vendored from phlix-ui, SSOT): key-set identity across the six
 *     bundles, EXACT key-set equality with the INSTALLED DEFAULT_MESSAGES
 *     (both directions — the v0.99.4-era 7-key ahead-pin skew was closed by
 *     the v0.99.5 re-pin), strict-typing source greps (satisfies
 *     PhlixMessages survives vendoring), placeholder parity, CLDR segment law
 *     (incl. the documented additive exception), diacritics/CJK sanity, and
 *     PIN/hash drift guards against the vendored files (CI-skipped source
 *     leg, see below).
 *  B. TIZEN-OWN: 206-key identity per locale, placeholder parity, the
 *     additive-pipe plural doctrine (latin 2-seg on exactly 12 keys), JA zero
 *     pipes + counter phrases, per-locale English-LEAK allow-lists verified
 *     BOTH directions, diacritics aggregates.
 *  C. RESOLUTION MATRIX + REAL-BUNDLE E2E: device tag → chosen bundle for
 *     both catalogs; Spanish actually renders through mergeMessages() and
 *     tTizen(); untouched hypothetical keys stay English.
 *
 * CI NOTE (anti-phantom, verified against .github/workflows/test.yml): CI
 * clones NOTHING outside this repo — the former floating ../phlix-contracts
 * checkout was dead weight (zero readers) and is gone. The vendored SOURCE
 * leg therefore skips
 * (loudly, by name) when ../phlix-ui is absent and hard-fails on dev machines
 * — drift protection there rides the local gate plus the re-pin cascade
 * (docs/i18n.md). The PIN↔disk leg needs no sibling and runs everywhere.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MESSAGES, mergeMessages } from '@phlix/ui';
import {
  FALLBACK_LOCALE,
  SUPPORTED_LOCALES,
  messagesForLocale,
  normalizeLocaleTag,
  resolveLocale,
  type SupportedLocale,
} from '../../src/i18n';
// v1.1.0 loader-seam era: the vendored barrel exports LOCALE_LOADERS (a
// dynamic-import registry, phlix-ui-shell-009 / S-ui-shell-25) and NO LONGER
// a static LOCALE_MESSAGES map, so the suite deep-imports the six bundle
// files directly — the same access path src/i18n/index.ts's MESSAGE_CATALOGS
// uses (TIZ-S21 precedent). The barrel is still used for LOCALE_CODES.
import { LOCALE_CODES } from '../../src/i18n/ui-locale-bundles';
import { ES_MESSAGES } from '../../src/i18n/ui-locale-bundles/es';
import { FR_MESSAGES } from '../../src/i18n/ui-locale-bundles/fr';
import { DE_MESSAGES } from '../../src/i18n/ui-locale-bundles/de';
import { IT_MESSAGES } from '../../src/i18n/ui-locale-bundles/it';
import { PT_BR_MESSAGES } from '../../src/i18n/ui-locale-bundles/pt_BR';
import { JA_MESSAGES } from '../../src/i18n/ui-locale-bundles/ja';
import { TIZEN_EN, type TizenMessageKey } from '../../src/i18n/tizen/locales/en';
import { ES_TIZEN_MESSAGES } from '../../src/i18n/tizen/locales/es';
import { FR_TIZEN_MESSAGES } from '../../src/i18n/tizen/locales/fr';
import { DE_TIZEN_MESSAGES } from '../../src/i18n/tizen/locales/de';
import { IT_TIZEN_MESSAGES } from '../../src/i18n/tizen/locales/it';
import { PT_BR_TIZEN_MESSAGES } from '../../src/i18n/tizen/locales/pt_BR';
import { JA_TIZEN_MESSAGES } from '../../src/i18n/tizen/locales/ja';
import { setTizenLocale, tTizen, tizenLocale } from '../../src/i18n/tizen';

type Table = Record<string, Record<string, string>>;
const LOCALES = ['es', 'fr', 'de', 'it', 'pt_BR', 'ja'] as const;
type Locale = (typeof LOCALES)[number];
const LATIN: readonly Locale[] = ['es', 'fr', 'de', 'it', 'pt_BR'];

const TIZEN_TABLES: Record<Locale, Table> = {
  es: ES_TIZEN_MESSAGES,
  fr: FR_TIZEN_MESSAGES,
  de: DE_TIZEN_MESSAGES,
  it: IT_TIZEN_MESSAGES,
  pt_BR: PT_BR_TIZEN_MESSAGES,
  ja: JA_TIZEN_MESSAGES,
};
const UI_TABLES: Record<Locale, Table> = {
  es: ES_MESSAGES as unknown as Table,
  fr: FR_MESSAGES as unknown as Table,
  de: DE_MESSAGES as unknown as Table,
  it: IT_MESSAGES as unknown as Table,
  pt_BR: PT_BR_MESSAGES as unknown as Table,
  ja: JA_MESSAGES as unknown as Table,
};

/** Flatten a nested catalog to `group.key` → value. */
function flat(table: Table): Map<string, string> {
  const out = new Map<string, string>();
  for (const [group, entries] of Object.entries(table)) {
    for (const [key, value] of Object.entries(entries)) out.set(`${group}.${key}`, value);
  }
  return out;
}
const EN_TIZEN = flat(TIZEN_EN as unknown as Table);
const EN_UI = flat(DEFAULT_MESSAGES as unknown as Table);

function keySet(table: Table): string {
  return [...flat(table).keys()].sort().join('\n');
}
function placeholders(value: string): string {
  return [...new Set(value.match(/\{\w+\}/g) ?? [])].sort().join(',');
}
function segments(value: string): number {
  return value.split('|').length;
}

// The 12 tizen-own keys where the call site passes `count` over a plural:
// latin locales carry the honest 2-segment pipe, ja one segment.
// S-tizen-027 (phlix-tizen-037): `recommendations.headingCount` left the
// English-hardcoded premise — its en baseline now carries the same 2-segment
// pipe (the zero-pipe law below names it as the single exception), so that
// key's latin entry is parity, not addition. The list stays the pin either
// way: it is the EXACT set latin locales must pipe.
const TIZEN_ADDITIVE_PIPES: readonly string[] = [
  'chapters.countAria',
  'audioTracks.countAria',
  'subtitleTracks.countAria',
  'recommendations.gridAria',
  'recommendations.headingCount',
  'music.artistsAria',
  'music.albumsAria',
  'music.tracksAria',
  'music.albumCardAria',
  'music.albumCardAriaNoYear',
  'music.albumMeta',
  'music.artistCardAria',
];
// ui-side exception list (SSOT doctrine). v1.0.3-era carried
// player.subtitleDownloads (English hardcoded the plural, latin bundles
// added the pipe). RETIRED at the v1.1.0 re-vendor (ad76a8b5, 2026-12-12):
// measured — English player.subtitleDownloads itself now carries the 2-segment
// CLDR pipe ('{count} download | {count} downloads'), so the latin bundles are
// no longer ADDITIVE over English and the exception premise is dead. The list
// stays as the machinery: if a future ui bundle adds a pipe English lacks,
// the arm re-convicts and the key lands here FROM MEASURED RED.
const UI_ADDITIVE_PIPES: readonly string[] = [];

// Keys whose value legitimately EQUALS English (brand tokens, unit formats,
// {placeholder}-only templates). Verified BOTH directions per locale.
const EN_LEAK_OK: Record<Locale, readonly string[]> = {
  es: ['tracks.durationAria', 'chapters.itemAria', 'audioTracks.bitrateKbps', 'audioTracks.mono', 'parentalControls.bandwidthKbps', 'parentalControls.timeAm', 'parentalControls.timePm', 'subtitleTracks.sdhBadge', 'parentalControls.stepMinusHour', 'parentalControls.stepMinusQuarter', 'parentalControls.stepPlusQuarter', 'parentalControls.stepPlusHour'],
  fr: ['tracks.durationAria', 'chapters.itemAria', 'audioTracks.bitrateKbps', 'audioTracks.mono', 'music.albumsTitle', 'music.albumCountOne', 'music.albumCountOther', 'parentalControls.bandwidthKbps', 'parentalControls.timeAm', 'parentalControls.timePm', 'subtitleTracks.sdhBadge', 'parentalControls.stepMinusHour', 'parentalControls.stepMinusQuarter', 'parentalControls.stepPlusQuarter', 'parentalControls.stepPlusHour'],
  de: ['common.name', 'tracks.durationAria', 'chapters.itemAria', 'audioTracks.bitrateKbps', 'audioTracks.mono', 'audioTracks.stereo', 'parentalControls.bandwidthKbps', 'parentalControls.timeAm', 'parentalControls.timePm', 'subtitleTracks.sdhBadge', 'parentalControls.stepMinusHour', 'parentalControls.stepMinusQuarter', 'parentalControls.stepPlusQuarter', 'parentalControls.stepPlusHour'],
  it: ['tracks.durationAria', 'chapters.itemAria', 'audioTracks.bitrateKbps', 'audioTracks.mono', 'audioTracks.stereo', 'music.albumCountOne', 'parentalControls.bandwidthKbps', 'parentalControls.timeAm', 'parentalControls.timePm', 'subtitleTracks.sdhBadge', 'parentalControls.stepMinusHour', 'parentalControls.stepMinusQuarter', 'parentalControls.stepPlusQuarter', 'parentalControls.stepPlusHour'],
  pt_BR: ['tracks.durationAria', 'chapters.itemAria', 'audioTracks.bitrateKbps', 'audioTracks.mono', 'parentalControls.bandwidthKbps', 'parentalControls.timeAm', 'parentalControls.timePm', 'subtitleTracks.sdhBadge', 'parentalControls.stepMinusHour', 'parentalControls.stepMinusQuarter', 'parentalControls.stepPlusQuarter', 'parentalControls.stepPlusHour'],
  ja: ['tracks.durationAria', 'chapters.itemAria', 'audioTracks.bitrateKbps', 'parentalControls.bandwidthKbps', 'subtitleTracks.sdhBadge', 'parentalControls.stepMinusHour', 'parentalControls.stepMinusQuarter', 'parentalControls.stepPlusQuarter', 'parentalControls.stepPlusHour'],
};

const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/;
const LATIN_SPECS: Record<string, { re: RegExp; min: number }> = {
  es: { re: /[áéíóúüñ¿¡]/, min: 50 },
  fr: { re: /[àâäéèêëîïôùûüçœ]/, min: 50 },
  de: { re: /[äöüß]/, min: 39 }, // W-min173: 40→39 measured-at-red — the orphaned rating
  // trio's deletion (M-TIZEN-04) removed one accented ratings value from the
  // de mirror; floors here are measured anti-rot minimums, re-derived at the
  // red they caused (all other locales still clear their pins).
  it: { re: /[àèéìòù]/, min: 4 },
  pt_BR: { re: /[ãõáâàéêíóôúçü]/, min: 30 },
};

// ---------------------------------------------------------------------------
// C. Locale-resolution matrix + real-bundle end-to-end rendering
// ---------------------------------------------------------------------------

describe('locale resolution matrix (device tag → bundle, both catalogs)', () => {
  const MATRIX: [string, SupportedLocale][] = [
    ['es-ES', 'es'], ['es-419', 'es'], ['ES', 'es'],
    ['fr-CA', 'fr'], ['de-DE', 'de'], ['it-IT', 'it'],
    ['pt', 'pt_BR'], ['pt_BR', 'pt_BR'], ['pt-PT', 'pt_BR'],
    ['ja-JP', 'ja'], ['en-GB', 'en'],
    ['zz', 'en'], ['xx_YY', 'en'], ['kl-GL', 'en'],
  ];
  for (const [tag, expected] of MATRIX) {
    it(`'${tag}' selects '${expected}' for BOTH the ui seam and tizen-own`, async () => {
      // The parser returns the PRIMARY SUBTAG; only supported ones (plus the
      // pt→pt_BR region rule) key a catalog. Unsupported parses ('zz') are
      // carried to the registry lookup, where the walk ends at FALLBACK —
      // asserted via resolveLocale, the function that actually picks a bundle.
      const parsed = normalizeLocaleTag(tag);
      if (parsed !== null && (SUPPORTED_LOCALES as readonly string[]).includes(parsed)) {
        expect(parsed).toBe(expected);
      } else {
        expect(expected, `${tag} must only reach the matrix as a fallback row`).toBe(FALLBACK_LOCALE);
      }
      expect(resolveLocale({ explicit: tag })).toBe(expected);
      // ui seam: the override actually handed to createPhlixApp.
      const override = await messagesForLocale(tag);
      if (expected === 'en') {
        expect(Object.keys(override)).toEqual([]); // en passes English defaults through
      } else {
        expect(Object.keys(override).length, `ui override empty for ${tag}`).toBeGreaterThan(0);
        expect((override as Table).common.retry).toBe(flat(UI_TABLES[expected as Locale]).get('common.retry'));
      }
      // tizen-own: the accessor actually renders from.
      setTizenLocale(tag);
      expect(tizenLocale()).toBe(expected);
      const expectedBrowse =
        expected === 'en' ? TIZEN_EN.menu.browse : flat(TIZEN_TABLES[expected]).get('menu.browse');
      expect(tTizen('menu.browse')).toBe(expectedBrowse);
      setTizenLocale('en');
    });
  }

  it('unsupported tags never leak past the registry (FALLBACK is in SUPPORTED_LOCALES)', async () => {
    expect(SUPPORTED_LOCALES).toContain(FALLBACK_LOCALE);
    expect(SUPPORTED_LOCALES).toEqual(['en', 'es', 'fr', 'de', 'it', 'pt_BR', 'ja']);
  });
});

describe('real-bundle E2E — Spanish actually renders (and English survives gaps)', () => {
  it('t() through mergeMessages renders the vendored es bundle, not English', async () => {
    const locale = resolveLocale({ explicit: 'es' });
    const merged = mergeMessages(await messagesForLocale(locale));
    const esUi = flat(UI_TABLES.es);
    expect(merged.common.retry).toBe(esUi.get('common.retry'));
    expect(merged.common.retry).not.toBe('Retry');
  });

  it('a hypothetical PARTIAL override still falls back to English for untouched keys', async () => {
    // Same law, partial slice: the merge — not the bundle — owns fallback.
    const merged = mergeMessages({ common: { retry: 'ZZZ-SOLO-ES' } });
    expect(merged.common.retry).toBe('ZZZ-SOLO-ES');
    expect(merged.common.close).toBe('Close');
  });

  it('tTizen renders Spanish (menu.browse) and Japanese (days.mon) for real keys', async () => {
    setTizenLocale('es');
    expect(tTizen('menu.browse')).toBe('Explorar');
    expect(tTizen('common.loading')).toBe('Cargando…');
    setTizenLocale('ja');
    expect(tTizen('days.mon')).toBe('月');
    setTizenLocale('en');
    expect(tTizen('menu.browse')).toBe(TIZEN_EN.menu.browse);
  });

  it('en path stays byte-identical: full en override renders DEFAULT, tTizen renders TIZEN_EN', async () => {
    const mergedEn = mergeMessages(await messagesForLocale('en'));
    expect(mergedEn.common.retry).toBe(DEFAULT_MESSAGES.common.retry);
    setTizenLocale('en');
    for (const [key, value] of EN_TIZEN) {
      if (value.includes('|')) {
        // S-tizen-027 (phlix-tizen-037): recommendations.headingCount is the
        // en catalog's one pipe template. A pipe key CANNOT round-trip its
        // raw template parameterless — the documented accessor law degrades a
        // missing count to the LAST (other) form. Byte-identity for it rides
        // the integrity pins in tizenI18n.test.ts (value + segment law + the
        // count=1/count>1 render); here the degraded form is the honest pin.
        const parts = value.split('|').map((p) => p.trim());
        expect(tTizen(key as TizenMessageKey), `en drift at ${key}`).toBe(
          parts[parts.length - 1],
        );
        continue;
      }
      expect(tTizen(key as TizenMessageKey), `en drift at ${key}`).toBe(value);
    }
  });
});

// ---------------------------------------------------------------------------
// D. Vendoring drift guards — PIN↔disk everywhere; PIN↔source when sibling exists
// ---------------------------------------------------------------------------

const HERE = dirname(fileURLToPath(import.meta.url));
const VENDOR_DIR = join(HERE, '../../src/i18n/ui-locale-bundles');
const SIBLING_UI = join(HERE, '../../../phlix-ui');
const SIBLING_PRESENT = existsSync(join(SIBLING_UI, '.git'));

interface Pin {
  ref: string;
  branch: string;
  directory: string;
  files: Record<string, { source_sha256: string; vendored_sha256: string }>;
}
const pin: Pin = JSON.parse(readFileSync(join(VENDOR_DIR, 'PIN'), 'utf8'));

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

describe('vendored bundles — PIN integrity (runs in CI: needs no sibling)', () => {
  it('PIN covers exactly the seven vendored files', async () => {
    expect(Object.keys(pin.files).sort()).toEqual(
      ['de.ts', 'es.ts', 'fr.ts', 'index.ts', 'it.ts', 'ja.ts', 'pt_BR.ts'],
    );
  });

  it('every vendored file on disk hashes to its PIN entry', async () => {
    for (const [file, entry] of Object.entries(pin.files)) {
      const disk = readFileSync(join(VENDOR_DIR, file), 'utf8');
      expect(sha256(disk), `${file} drifted from PIN without a re-sync`).toBe(entry.vendored_sha256);
    }
  });

  it('the sync script cannot silently roll the vendor back to a stale constant', async () => {
    // The pre-fix hazard: a hardcoded SOURCE_REF constant that drifted from
    // PIN.ref (2f2df8a2 vs dc1df7d5 once shipped) made a BARE script run
    // re-vendor the OLD commit and self-rewrite the PIN — silent rollback,
    // undetectable except against the ui origin. Law now: the bare-run
    // default comes from the PIN on disk, the constants are bootstrap-only,
    // and this suite pins constants == PIN so the bootstrap anchor can never
    // go stale unnoticed. Runs in CI (needs no sibling).
    const script = readFileSync(join(HERE, '../../scripts/sync-ui-locale-bundles.mjs'), 'utf8');
    const constantRef = script.match(/const SOURCE_REF = '([0-9a-f]{40})';/)?.[1];
    const constantBranch = script.match(/const SOURCE_BRANCH = '([^']+)';/)?.[1];
    expect(constantRef, 'SOURCE_REF constant missing from sync script').toBe(pin.ref);
    expect(constantBranch, 'SOURCE_BRANCH constant missing from sync script').toBe(pin.branch);
    // Bare-run default must resolve FROM THE PIN, not the constant.
    expect(script).toContain("arg('--ref', pinned.ref)");
    expect(script).toContain("arg('--branch', pinned.branch)");
    expect(script).not.toMatch(/arg\('--ref', SOURCE_REF\)/);
  });

  it('the registry exposes precisely the six estate locales', async () => {
    // v1.1.0 loader seam: LOCALE_CODES is derived from LOCALE_LOADERS in the
    // vendored barrel (the static LOCALE_MESSAGES map is gone by design).
    expect([...LOCALE_CODES].sort()).toEqual([...LOCALES].sort());
  });

  it('vendored files keep strict typing against the installed package (CI-runnable)', async () => {
    // The v0.99.5 re-pin deleted the v0.99.4-era key-skew relaxation: every
    // file must import PhlixMessages from '@phlix/ui' (a declared barrel
    // export at that tag), the bundles must still `satisfies PhlixMessages`,
    // and the registry must keep its strict `Record<PhlixLocaleCode,
    // LocaleLoader>` annotation (v1.1.0 loader seam, phlix-ui-shell-009 — the
    // data-carrying Record<…, PhlixMessages> map became a dynamic-import
    // loader table; LocaleLoader resolves to PhlixMessages), with no
    // ui-internal '../messages' path surviving. vue-tsc compile-checks the
    // same law; this grep pins the TEXT so a silent revert cannot hide behind
    // an equally-compiling relaxed shape.
    for (const file of ['de.ts', 'es.ts', 'fr.ts', 'index.ts', 'it.ts', 'ja.ts', 'pt_BR.ts']) {
      const text = readFileSync(join(VENDOR_DIR, file), 'utf8');
      expect(text, `${file} missing the '@phlix/ui' PhlixMessages import`).toContain(
        "import type { PhlixMessages } from '@phlix/ui';",
      );
      expect(text, `${file} still references the ui-internal '../messages'`).not.toContain("'../messages'");
      if (file === 'index.ts') {
        expect(text, `${file} registry not strict-typed`).toContain('Record<PhlixLocaleCode, LocaleLoader>');
        expect(text, `${file} carries the dead relaxed shape`).not.toContain('Record<string, Record<string, string>>');
      } else {
        expect(text, `${file} lost its satisfies annotation`).toContain('satisfies PhlixMessages;');
        expect(text, `${file} carries the dead relaxed shape`).not.toContain('satisfies Record<string, Record<string, string>>;');
      }
    }
  });
});

describe.skipIf(!SIBLING_PRESENT)(
  'vendored bundles — SOURCE parity vs pinned phlix-ui commit [HARD-FAILS locally; SKIPS in CI: no phlix-ui sibling checked out — drift protection rides the local gate + re-pin cascade, see docs/i18n.md]',
  () => {
    it('disk equals script-transformed pristine source AND PIN source hashes match', async () => {
      // Re-derive the vendored bytes from `git show <ref>:<file>` with the ONE
      // documented transform (import-path rewrite); any mismatch means someone
      // hand-edited the vendor or the SSOT moved without a re-pin.
      const applyTransforms = (source: string): string =>
        source
          .split("import type { PhlixMessages } from '../messages';\n")
          .join("import type { PhlixMessages } from '@phlix/ui';\n");
      for (const [file, entry] of Object.entries(pin.files)) {
        const source = execFileSync('git', ['-C', SIBLING_UI, 'show', `${pin.ref}:${pin.directory}/${file}`], {
          encoding: 'utf8',
          maxBuffer: 8 * 1024 * 1024,
        });
        expect(sha256(source), `PIN source hash for ${file}`).toBe(entry.source_sha256);
        const disk = readFileSync(join(VENDOR_DIR, file), 'utf8');
        expect(disk, `${file} ≠ transform(${pin.ref.slice(0, 8)}:${file}) — re-run scripts/sync-ui-locale-bundles.mjs (bare run re-vendors this PIN'd ref)`).toBe(
          applyTransforms(source),
        );
      }
    });
  },
);

// ---------------------------------------------------------------------------
// A. Vendored UI bundles (SSOT = phlix-ui; we only re-prove invariants here)
// ---------------------------------------------------------------------------

describe('ui bundles — key-set identity and installed coverage', () => {
  it('all six vendored bundles carry an identical key set', async () => {
    const reference = keySet(UI_TABLES.es);
    for (const locale of LOCALES) {
      expect(keySet(UI_TABLES[locale]), `${locale} key set differs from es`).toBe(reference);
    }
  });

  it('installed DEFAULT_MESSAGES keys are all present in every bundle (installed ⊆ bundle)', async () => {
    for (const locale of LOCALES) {
      const bundleKeys = new Set(flat(UI_TABLES[locale]).keys());
      const missing = [...EN_UI.keys()].filter((key) => !bundleKeys.has(key));
      expect(missing, `${locale} missing installed keys`).toEqual([]);
    }
  });

  it('bundles carry ZERO keys ahead of the installed pin (exact equality both ways)', async () => {
    // Vendored @ ad76a8b5 == @phlix/ui v1.1.0 (re-anchored at the v1.1.0 adoption) — RE-SYNCED at this pin: the v1.0.3→v1.1.0 payload moved ui locale SOURCE — `git diff 1381cab3..ad76a8b5 -- src/i18n` NON-empty (24 files, messages.ts +536): the six bundle files + the messages.ts catalog each gained the sessions/admin wave — 650→989 leaves, 28→43 groups (+339 leaves/+15 groups per side). BOTH equality legs measured RED on the v1.0.3 vendor BEFORE the sync — `es missing installed keys: …(338)` + `expected 989 to be 650`. ALL FOURTEEN PIN hashes rotated — the twelve bundle-file pair AND the index.ts pair FINALLY MOVED after its long HELD streak, because at v1.1.0 ui's locales/index.ts is the data-free loader seam (phlix-ui-shell-009 / S-ui-shell-25: the static LOCALE_MESSAGES map became the LOCALE_LOADERS dynamic-import registry + LOCALE_CODES view) — there is no byte-stable payload left to hold; SOURCE_REF and PIN re-anchored together, and the suite deep-imports the six bundle files (the barrel exports no catalog data). Bundles and the installed copy re-synced TOGETHER here, so both equality directions hold by construction again. Prior era: vendored @ 1381cab3 == @phlix/ui v1.0.3 (re-anchored at the v1.0.3 adoption; locale SOURCE unchanged vs ef4d07af == v1.0.2; locale SOURCE unchanged vs 5901e055 == v1.0.0; locale SOURCE unchanged vs dfe8fc65 == v0.99.28; prior: 1f906979 == v0.99.27) — RE-SYNCED at that pin (the
    // .25→.26 held run ended here): the device-sessions payload moved ui
    // locale SOURCE — `git diff dc2e70fe..1f906979 -- src/i18n` NON-empty:
    // the six bundle files + the messages.ts catalog each gained the sessions
    // block (`settings.tabSessions` plus the new 23-leaf `sessions` group —
    // 24 flat leaves, 542→566; +26 lines per bundle, +29 on the catalog incl.
    // two comment lines; the errors.ts/errors.test.ts deltas in that range
    // are ui-internal prose and test growth — never vendored). Both equality
    // legs measured RED on the v0.99.27 install BEFORE the sync — `es missing
    // installed keys: [ 'settings.tabSessions', …(23) ]` + `expected 566 to be
    // 542`; ref re-anchored 6e1ce2d8→1f906979 and 12 of the fourteen PIN
    // hashes rotated with it, the index.ts pair HOLDING for the sixth
    // consecutive real re-vendor wave because ui's locales/index.ts is
    // byte-stable across those pins (re-verified at the tag payload); bundles
    // and the installed copy re-synced TOGETHER here, so both equality
    // directions hold by construction again. Prior era: vendored @ 6e1ce2d8 ==
    // @phlix/ui v0.99.25 — RE-SYNCED at that pin (the 01acaa12-era held run
    // ended there): the .23→.25 review-cure payload
    // moved ui locale SOURCE — `git diff 01acaa12..6e1ce2d8 -- src/i18n`
    // NON-empty: the six bundle files + the messages.ts catalog each gained
    // sixteen leaves (526→542 keys: a new `browse` group — continueWatching,
    // nextUp, recommended, mostWatched plus the noLibraries pair — the
    // auth-recovery trio passwordRecoveryHint/confirmPasswordRequired/
    // sessionExpired, the library noMedia pair, the playlist/season
    // loadErrorTitle pair and the parental loadErrorSchedules/Tags/
    // StreamLimits trio). The errors.ts / locales.test.ts / handCodedRails
    // deltas in that range are ui-internal prose and test growth — never
    // vendored; the installed↔bundle key-set equality demanded the
    // conscious re-sync this leg took (both equality legs measured RED on
    // the v0.99.25 install BEFORE the sync — `es missing installed keys:
    // [ 'auth.passwordRecoveryHint', …(15) ]` + `expected 542 to be 526`):
    // ref re-anchored 01acaa12→6e1ce2d8 and 12 of the fourteen PIN hashes
    // rotated with it, the index.ts pair HOLDING for the fifth consecutive
    // real re-vendor wave because ui's locales/index.ts is byte-stable
    // across those pins (re-verified at the tag payload); bundles and the
    // installed copy re-synced TOGETHER here, so both equality directions
    // hold by construction again; then HELD at the v0.99.26 re-pin
    // (`git diff 6e1ce2d8..dc2e70fe -- src/i18n` EMPTY — the cookie-custody /
    // 401-single-flight release moved only ui auth code + the stamp-bearing
    // dist entries; all seven v0.99.26 tag-payload locale files re-hashed
    // byte-identical to their PIN source hashes — ref, all fourteen hashes
    // and SOURCE_REF untouched, era comment advanced stamp-only). Prior eras for the record: 01acaa12 ==
    // v0.99.21 (re-synced at its pin — the theme-persistence wave moved ui
    // locale SOURCE, `git diff a6c9d466..01acaa12 -- src/i18n` NON-empty:
    // the same six-file + messages.ts move, the two
    // `settings.themeCatalogueUnavailable` / `settings.themeSavedLocally`
    // leaves (524→526; the Appearance-picker disclosures ui ships when the
    // theme catalogue fails or a theme PUT stays on-device-only; the
    // errors.ts + errors.test.ts deltas in that range were 524→526-key
    // prose and ui-internal test growth — never vendored); both equality
    // legs measured RED on the v0.99.21 install BEFORE the sync —
    // `es missing installed keys: ['settings.themeCatalogueUnavailable',
    // 'settings.themeSavedLocally']` + `526 ≠ 524`; 12 of fourteen hashes
    // rotated, index pair holding), then HELD at the v0.99.22 re-pin
    // (`git diff 01acaa12..a4ede939 -- src/i18n` EMPTY — the
    // ambient-canvas fps cure moved only ui player code + the stamp-bearing
    // dist entries; all seven tag-payload locale files re-hashed
    // byte-identical to their PIN source hashes — ref, all fourteen hashes
    // and SOURCE_REF untouched, era comment advanced stamp-only); then
    // a6c9d466 == v0.99.19 (re-synced at its pin —
    // `git diff 2158564a..a6c9d466 -- src/i18n` NON-empty: the same six-file
    // SOURCE move, each bundle + messages.ts gaining the one
    // `player.audioOriginal` leaf (523→524; the copy behind ui's synthesized
    // "Original" audio entry) while v0.99.18 itself HELD src/i18n (`git diff
    // b958fb574..2158564a -- src/i18n` EMPTY — the RUNGMASTER wave); 12 of
    // fourteen rotating, index pair holding), then HELD at the v0.99.20
    // re-pin (`git diff a6c9d466..e48d8d02 -- src/i18n` EMPTY — the signed-URL
    // `playlist_url` cure moved only ui player code + the stamp-bearing dist
    // entries; all seven tag-payload locale files re-hashed byte-identical to
    // their PIN source hashes — ref, all fourteen hashes and SOURCE_REF
    // untouched, era comment advanced stamp-only); 36c04fbe == v0.99.15
    // (re-synced at its pin — the identical six-file SOURCE move, 12 of
    // fourteen rotating, index pair holding), then HELD at the v0.99.16 +
    // v0.99.17 re-pins (`git diff 36c04fbe..4d89b3a7 -- src/i18n` and
    // `git diff 4d89b3a7..b958fb574 -- src/i18n` both EMPTY — two
    // consecutive held waves, the first such run since v0.99.13);
    // a437b995 == v0.99.14 (the identical six-file SOURCE move — 12 of
    // fourteen rotating, index pair holding); 1f0046c5 ==
    // v0.99.12 (catalog wave — My-List additions, the orphaned
    // syncplay.publicRooms sweep, auth-lockout copy — reddened BOTH equality
    // directions plus the strict-typing compile on the v0.99.8-era vendor
    // exactly as this law intends, forcing that re-sync); the v0.99.13 re-pin
    // moved NO ui locale source (`git diff 1f0046c5..e30bae9f -- src/i18n`
    // empty), so ref and all fourteen PIN hashes HELD there — the design's
    // silent-zero-churn branch. With the installed ⊆ bundle law
    // above, this pins EXACT key-set equality in both directions — and the
    // restored `satisfies`... see strict-typing greps — compile-proves it too.
    // Future ui-catalog growth without a client re-pin flips one direction and
    // forces a conscious re-sync instead of silent drift.
    const bundleKeys = [...flat(UI_TABLES.es).keys()];
    expect(bundleKeys.filter((key) => !EN_UI.has(key))).toEqual([]);
    expect(EN_UI.size).toBe(bundleKeys.length);
  });

  it('every bundle value keeps its key\'s {placeholder} set (vs English)', async () => {
    for (const locale of LOCALES) {
      const table = flat(UI_TABLES[locale]);
      for (const [key, value] of table) {
        const en = EN_UI.get(key);
        // Exact-equality pin above guarantees a baseline for EVERY bundle key;
        // a missing one means the vendor ran ahead of the install again —
        // fail loud rather than silently skip the law.
        if (en === undefined) {
          throw new Error(`${locale} ${key} has no installed English baseline — re-vendor against the current pin`);
        }
        expect(placeholders(value), `${locale} ${key} placeholders`).toBe(placeholders(en));
      }
    }
  });

  it('CLDR segment law: latin mirrors English (additive exception 2), ja collapses to 1 everywhere', async () => {
    for (const locale of LOCALES) {
      const table = flat(UI_TABLES[locale]);
      for (const [key, value] of table) {
        const en = EN_UI.get(key);
        // Same fail-loud law as the placeholder suite: exact-equality pinning
        // means every key has an installed baseline now.
        if (en === undefined) {
          throw new Error(`${locale} ${key} has no installed English baseline — re-vendor against the current pin`);
        }
        if (locale === 'ja') {
          // SSOT ja doctrine: Japanese has one plural category — every English
          // pipe template collapses to a single counter-equipped segment.
          expect(segments(value), `ja ${key} must be pipe-free`).toBe(1);
          continue;
        }
        if (UI_ADDITIVE_PIPES.includes(key)) {
          expect(segments(value), `${locale} ${key}`).toBe(2);
          continue;
        }
        expect(segments(value), `${locale} ${key} segment drift vs en`).toBe(segments(en));
      }
    }
  });

  it('no bundle is a copy-paste of English (each differs from the default on ≥90% of shared keys)', async () => {
    for (const locale of LOCALES) {
      const table = flat(UI_TABLES[locale]);
      const shared = [...EN_UI.entries()];
      const differs = shared.filter(([key, value]) => table.get(key) !== value).length;
      expect(differs / shared.length, `${locale} looks untranslated`).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('ja ui bundle is overwhelmingly CJK (≥90% of values; formats/loanwords may stay Latin)', async () => {
    // The exhaustive non-CJK allow-list lives in the ui SSOT suite; here we
    // only cap bulk-English regressions (an email placeholder or a 'PiP'
    // badge staying ASCII is legitimate — 10% budget absorbs them all).
    const values = [...flat(UI_TABLES.ja).values()];
    const cjkCount = values.filter((value) => CJK.test(value)).length;
    expect(cjkCount / values.length).toBeGreaterThanOrEqual(0.9);
  });
});

// ---------------------------------------------------------------------------
// B. Tizen-OWN catalogs (authored in this repo — every law fully pinned)
// ---------------------------------------------------------------------------

describe('tizen-own catalogs — key-set, placeholders, plurals', () => {
  it('every locale table has EXACTLY the 206 English keys (both directions)', async () => {
    const reference = keySet(TIZEN_EN as unknown as Table);
    for (const locale of LOCALES) {
      expect(keySet(TIZEN_TABLES[locale]), `${locale} key set differs from en`).toBe(reference);
    }
    expect(EN_TIZEN.size).toBe(206);
  });

  it('every value keeps its key\'s {placeholder} set verbatim', async () => {
    for (const locale of LOCALES) {
      const table = flat(TIZEN_TABLES[locale]);
      for (const [key, value] of table) {
        expect(placeholders(value), `${locale} ${key} placeholders`).toBe(placeholders(EN_TIZEN.get(key) ?? ''));
      }
    }
  });

  it('English own-catalog baseline keeps ZERO pipes except the named headingCount pipe', async () => {
    // The en table renders plurals via One/Other KEY pairs with caller-side
    // count selection; pipe templates are a locale-override mechanism — with
    // ONE measured exception, rotated in by S-tizen-027 (phlix-tizen-037):
    // `recommendations.headingCount` shipped as the flat '{count}
    // Recommendations', so count=1 rendered "1 Recommendations" in the default
    // locale while all five latin overrides already carried the honest pipe.
    // The en baseline now carries the 2-segment CLDR pipe the overrides mirror
    // (the accessor selects by `params.count` through ui's
    // selectPluralTemplate). Rotate this exception only from a measured red,
    // per the additive-pipe doctrine above.
    const EN_PIPE_EXCEPTIONS: readonly string[] = ['recommendations.headingCount'];
    for (const [key, value] of EN_TIZEN) {
      if (EN_PIPE_EXCEPTIONS.includes(key)) {
        expect(segments(value), `en ${key} must carry the 2-segment pipe`).toBe(2);
        for (const part of value.split('|')) {
          expect(part, `en ${key} pipe part missing {count}`).toContain('{count}');
        }
        continue;
      }
      expect(value.includes('|'), `en ${key} unexpectedly pipes`).toBe(false);
    }
  });

  it('latin locales: 2-segment pipes on EXACTLY the 12 additive keys, 1 segment elsewhere', async () => {
    for (const locale of LATIN) {
      const table = flat(TIZEN_TABLES[locale]);
      for (const [key, value] of table) {
        const expected = TIZEN_ADDITIVE_PIPES.includes(key) ? 2 : 1;
        expect(segments(value), `${locale} ${key} segments`).toBe(expected);
        if (expected === 2) {
          for (const part of value.split('|')) {
            expect(part).toContain('{count}');
          }
        }
      }
    }
  });

  it('ja carries ZERO pipe templates anywhere (CLDR "other" only)', async () => {
    const table = flat(TIZEN_TABLES.ja);
    for (const [key, value] of table) {
      expect(value.includes('|'), `ja ${key} must not pipe`).toBe(false);
    }
  });

  it('ja count strings use native counters (章/曲/枚/人/本/件), never a bare number', async () => {
    const table = flat(TIZEN_TABLES.ja);
    const counters: Record<string, string> = {
      'chapters.countAria': '章',
      'chapters.countHeadingOther': '章',
      'music.tracksAria': '曲',
      'music.trackCountOther': '曲',
      'music.albumsAria': '枚',
      'music.albumCountOther': '枚',
      'music.artistsAria': '人',
      'audioTracks.countAria': '本',
      'subtitleTracks.countAria': '本',
      'recommendations.gridAria': '件',
      'recommendations.headingCount': '件',
    };
    for (const [key, counter] of Object.entries(counters)) {
      expect(table.get(key), `ja ${key} counter`).toContain(counter);
    }
  });

  it('ja One/Other PAIRS carry identical values (no singular form exists)', async () => {
    const table = flat(TIZEN_TABLES.ja);
    const pairs: [string, string][] = [
      ['music.trackCountOne', 'music.trackCountOther'],
      ['music.albumCountOne', 'music.albumCountOther'],
      ['chapters.countHeadingOne', 'chapters.countHeadingOther'],
      ['audioTracks.headingOne', 'audioTracks.headingOther'],
      ['subtitleTracks.headingOne', 'subtitleTracks.headingOther'],
    ];
    for (const [one, other] of pairs) {
      expect(table.get(other), `${other} vs ${one}`).toBe(table.get(one));
    }
  });

  it('English-LEAK allow-list is exact in BOTH directions, per locale', async () => {
    for (const locale of LOCALES) {
      const table = flat(TIZEN_TABLES[locale]);
      const actualLeaks = [...table.entries()]
        .filter(([key, value]) => EN_TIZEN.get(key) === value)
        .map(([key]) => key)
        .sort();
      expect(actualLeaks, `${locale} leak set drifted from allow-list`).toEqual(
        [...EN_LEAK_OK[locale]].sort(),
      );
    }
  });

  it('values are trimmed (W-min173: the former pressBack edge-space pair left with the rating trio)', async () => {
    for (const locale of LOCALES) {
      for (const [key, value] of flat(TIZEN_TABLES[locale])) {
        expect(value, `${locale} ${key} edge whitespace`).toBe(value.trim());
      }
    }
  });

  it('no value carries double-spaces or tabs (mirrors the en integrity law)', async () => {
    for (const locale of LOCALES) {
      for (const [key, value] of flat(TIZEN_TABLES[locale])) {
        expect(value.includes('  '), `${locale} ${key} double space`).toBe(false);
        expect(value.includes('\t'), `${locale} ${key} tab`).toBe(false);
      }
    }
  });

  it('latin diacriticals aggregate above floor per language', async () => {
    for (const [locale, spec] of Object.entries(LATIN_SPECS)) {
      let hits = 0;
      for (const value of flat(TIZEN_TABLES[locale as Locale]).values()) {
        if (spec.re.test(value)) hits += 1;
      }
      expect(hits, `${locale} diacritical coverage (${hits})`).toBeGreaterThanOrEqual(spec.min);
    }
  });

  it('ja is overwhelmingly CJK; non-CJK values are exactly the allow-listed formats', async () => {
    const nonCjk = [...flat(TIZEN_TABLES.ja).entries()]
      .filter(([, value]) => !CJK.test(value))
      .map(([key]) => key)
      .sort();
    expect(nonCjk).toEqual([...EN_LEAK_OK.ja].sort());
  });

  it('the 206-key type law: every locale compiles against TizenCatalog (satisfies)', async () => {
    // Compile-time guarantee, re-asserted at runtime via key-set identity;
    // this it() documents that the `satisfies TizenCatalog` annotations in
    // src/i18n/tizen/locales/*.ts are the FIRST line of that defense.
    const k: TizenMessageKey = 'menu.browse';
    expect(tTizen(k)).toBeTruthy();
  });
});
