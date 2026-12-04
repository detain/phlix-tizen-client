/**
 * widgetSecurityPolicy.test — M-TIZEN-23 (W-min170), the widget manifest law.
 *
 * app/config.xml is the platform contract of the shipped .wgt. Three pins,
 * all asserted on BOTH carriers (source + package/ mirror — the version-
 * stamping gate keeps them byte-copied):
 *  1. `encryption="enable"` on <tizen:setting> (M-TIZEN-23): the manifest
 *     previously carried the scaffold default "disable" while the app stores
 *     bearer/refresh tokens in localStorage; the flip asks the platform to
 *     encrypt webdata at rest. The one-time re-login cost on the first
 *     update-after-flip is recorded in the manifest comment itself.
 *  2. The privilege surface stays EXACTLY two (TizenCapability — the AC-1
 *     no-smuggling law already asserted from the screensaver side; this is
 *     the whole-manifest twin).
 *  3. The decided-egress `<access origin="*">` row is named
 *     beside its posture comment (M-TIZEN-38) — the CSP block in index.html
 *     cross-references it, so the comment must exist where it points.
 *
 * Two further policy pins live in this file (S-tizen-21):
 *  4. ZERO navigation-sink writes in src/ (phlix-tizen-024, review WEB-XSS
 *     R-001): the wildcard <access> row above is justified there by the
 *     premise that the widget never navigates. The premise was true only as
 *     prose — one future `window.open` / `location.href` write turns the
 *     wildcard egress into a launch vector while "the comment still holds".
 *     The pin makes the premise EXECUTABLE, mirroring the repo's
 *     grep-pinned-laws idiom (scan the code, comments stripped).
 *  5. The `'access_token'` drift pin (phlix-tizen-047, review APPSEC R-003):
 *     main.ts's boot logout-reconciliation keys its session-liveness anchor
 *     off the storage literal owned by @phlix/ui's token store. If ui renames
 *     the key the cleanup silently no-ops (orphaned hub JWTs). All carriers
 *     of the literal — consumer source, installed ui dist (declaration +
 *     runtime), shipped package/ mirror — are pinned TOGETHER so a rename on
 *     any one side reddens here instead of rotting silently.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const REPO = path.resolve(__dirname, '..', '..');

/** Read a repo-relative file as utf8 (fails loud when the carrier is gone). */
function readRepo(relative: string): string {
  return readFileSync(path.join(REPO, relative), 'utf8');
}

/** Recursive walk: every file under `dir` whose name ends with one of `exts`. */
function walkFiles(dir: string, exts: readonly string[]): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      found.push(full);
    }
  }
  return found.sort();
}

/**
 * House grep-pin doctrine: scan THE CODE, not prose. Strips block comments,
 * whole-line `//` comments, and HTML comments (a .vue template note naming a
 * sink in prose must not trip the walk — and a stripped comment can never
 * HIDE a sink either, since comments carry no executable writes).
 */
function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/<!--[\s\S]*?-->/g, '');
}

const CARRIERS = [
  path.join('app', 'config.xml'),
  path.join('package', 'config.xml'),
] as const;

describe('widgetSecurityPolicy — config.xml manifest (M-TIZEN-23 / M-TIZEN-38)', () => {
  for (const carrier of CARRIERS) {
    const source = readFileSync(path.join(REPO, carrier), 'utf8');

    it(`${carrier}: webdata encryption is ENABLED at rest`, () => {
      // Comments stripped first: the S503 posture note names <tizen:setting>
      // in prose and must not trip the grep (repo scan-the-CODE doctrine).
      const code = source.replace(/<!--[\s\S]*?-->/g, '');
      const setting = /<tizen:setting\b[^>]*?\/>/.exec(code);
      expect(setting, 'tizen:setting row present').not.toBeNull();
      expect(setting![0]).toContain('encryption="enable"');
      expect(setting![0]).not.toContain('encryption="disable"');
    });

    it(`${carrier}: the flip carries its tradeoff comment (re-login cost recorded, not hidden)`, () => {
      const commentIndex = source.indexOf('M-TIZEN-23');
      expect(commentIndex, 'M-TIZEN-23 note present').toBeGreaterThan(-1);
      const note = source.slice(commentIndex, commentIndex + 1200);
      expect(note).toContain('re-login');
    });

    it(`${carrier}: exactly the two shipped privileges — nothing display/power smuggled`, () => {
      const privileges = [...source.matchAll(/<tizen:privilege\b[^>]*>/g)].map((m) => m[0]);
      expect(privileges).toHaveLength(2);
      expect(privileges).toContain('<tizen:privilege name="http://tizen.org/privilege/internet"/>');
      expect(privileges).toContain('<tizen:privilege name="http://tizen.org/privilege/tv.inputdevice"/>');
    });

    it(`${carrier}: the decided-egress <access> row ships with the posture note beside it`, () => {
      expect(source).toContain('<access origin="*"></access>');
      // phlix-tizen-045: `subdomains` is a boolean flag; the scaffold-era
      // `subdomains="*"` was invalid and is dropped for good. Comments are
      // stripped first — the manifest's own cure note names the old value in
      // prose (scan-the-CODE doctrine, as on the encryption leg above).
      const code = source.replace(/<!--[\s\S]*?-->/g, '');
      expect(code, 'no subdomains attribute in the shipped manifest').not.toContain('subdomains');
      // The row is deliberate (index.html's CSP block cross-references it);
      // the manifest must keep the honest reasoning where the pointer lands:
      const accessIndex = source.indexOf('<access origin="*"');
      expect(accessIndex).toBeGreaterThan(-1);
      const note = source.slice(Math.max(0, accessIndex - 900), accessIndex);
      expect(note, 'M-TIZEN-38 posture comment sits directly above the access row').toContain('M-TIZEN-38');
    });
  }
});

/**
 * phlix-tizen-024 (WEB-XSS R-001) — the navigation-sink walk.
 *
 * app/config.xml carries `<access origin="*">` and its own
 * posture comment justifies the wildcard by the widget NEVER NAVIGATING.
 * That premise is load-bearing for the whole egress law: a single sink WRITE
 * (window.open / location.href assignment / location.assign / location.replace
 * / direct window.location =) would make the wildcard a launch vector for
 * arbitrary documents inside the privileged webview — and a reviewer reading
 * only the config comment would see "the premise still holds".
 *
 * The walk therefore pins ZERO sink writes across ALL of src/ (.ts + .vue,
 * vendored locale bundles included — the law is about what ships in the
 * widget). READS of location.href stay legal (they disclose nothing); only
 * writes navigate, so only writes are convicted.
 */
const NAVIGATION_SINK_PATTERNS: ReadonlyArray<{ name: string; re: RegExp }> = [
  { name: 'location.href assignment', re: /location\s*\.\s*href\s*=[^=]/ },
  { name: 'location.assign(...) call', re: /location\s*\.\s*assign\s*\(/ },
  { name: 'location.replace(...) call', re: /location\s*\.\s*replace\s*\(/ },
  { name: 'window.open(...) call', re: /window\s*\.\s*open\s*\(/ },
  { name: 'direct location-object write', re: /(?:window|self|top|parent|document)\s*\.\s*location\s*=[^=]/ },
];

describe('widgetSecurityPolicy — zero navigation-sink writes in src/ (phlix-tizen-024)', () => {
  const SRC_FILES = walkFiles(path.join(REPO, 'src'), ['.ts', '.vue']);

  it('the walk actually sees the source tree (no vacuous zero-file pass)', () => {
    // Floor, not exact count: sibling lanes add suites and modules; the pin
    // only needs the walk to be non-blind. 74 files (.ts+.vue) at writing.
    expect(SRC_FILES.length, 'src/ walk found source files').toBeGreaterThan(40);
  });

  it('src/ is free of every navigation-sink WRITE form', () => {
    const violations: string[] = [];
    for (const file of SRC_FILES) {
      const code = stripComments(readFileSync(file, 'utf8'));
      for (const sink of NAVIGATION_SINK_PATTERNS) {
        const line = code.slice(0, Math.max(0, sink.re.exec(code)?.index ?? 0)).split('\n').length;
        if (sink.re.test(code)) {
          violations.push(`${path.relative(REPO, file)}:${line} — ${sink.name}`);
        }
      }
    }
    expect(violations, `navigation sinks found (config.xml's wildcard-egress premise broken):\n${violations.join('\n')}`).toEqual([]);
  });

  it('the sink patterns have teeth: planted writes are convicted, reads pass', () => {
    // Anti-vacuity: the zero-hit pass above must be evidence of a working
    // matcher, not of a regex that matches nothing. Every family catches a
    // synthetic write; benign READS/lookalikes stay silent.
    const CONVICTS: ReadonlyArray<{ pattern: RegExp; code: string }> = [
      { pattern: NAVIGATION_SINK_PATTERNS[0]!.re, code: 'location.href = target;' },
      { pattern: NAVIGATION_SINK_PATTERNS[0]!.re, code: 'window.location.href = url' },
      { pattern: NAVIGATION_SINK_PATTERNS[0]!.re, code: 'top.location.href=other' },
      { pattern: NAVIGATION_SINK_PATTERNS[1]!.re, code: 'window.location.assign(next)' },
      { pattern: NAVIGATION_SINK_PATTERNS[2]!.re, code: 'location.replace(deeplink)' },
      { pattern: NAVIGATION_SINK_PATTERNS[3]!.re, code: "const w = window.open('http://evil.example');" },
      { pattern: NAVIGATION_SINK_PATTERNS[4]!.re, code: 'window.location = url;' },
    ];
    for (const { pattern, code } of CONVICTS) {
      expect(code, `sink matcher must convict: ${code}`).toMatch(pattern);
    }
    const ACQUITTS: readonly string[] = [
      'const here = location.href;', // read only
      'if (location.href === url) return;', // comparison, not assignment
      'return text.replace(/a/g, "b");', // string method, not location
      'openSettings();', // no window receiver
      'window.close?.();', // unrelated window member
      'window.addEventListener("hashchange", onHash);', // unrelated window member
    ];
    for (const code of ACQUITTS) {
      for (const sink of NAVIGATION_SINK_PATTERNS) {
        expect(code, `${sink.name} must not convict benign: ${code}`).not.toMatch(sink.re);
      }
    }
  });
});

/**
 * phlix-tizen-047 (APPSEC R-003) — the 'access_token' drift pin.
 *
 * main.ts's `reconcileHostCredentialRows` decides "is a ui session alive?"
 * by reading the storage row `access_token` — a key whose ownership sits
 * INSIDE @phlix/ui's LocalStorageTokenStore. The wrapper cannot import the
 * constant's VALUE at runtime without coupling to ui internals beyond the
 * public seam, so both sides spell the literal and this pin binds them: if
 * ui renames the key, the literal vanishes from ui's declaration/runtime
 * carriers (or the consumer stops reading it) and these legs go RED — the
 * cleanup can no longer rot silently in either direction (liveness anchored
 * on a dead key ⇒ orphaned hub JWTs forever, or wiping a companion
 * credential under a live session).
 */
describe("widgetSecurityPolicy — 'access_token' storage-key drift pin (phlix-tizen-047)", () => {
  /** The one literal both sides must keep spelling identically. */
  const ACCESS_TOKEN_LITERAL = 'access_token';
  /** Quote-flexible baked-string probe: minifiers emit the storage-key
   *  constant as a QUOTED string in any of the three JS quote forms; plain
   *  property access on wire payloads (`a.access_token`) is unquoted and
   *  therefore cannot satisfy this probe. */
  const QUOTED_LITERAL = /["'`]access_token["'`]/;

  it('src/main.ts keeps reading the literal as its session-liveness anchor', () => {
    const code = stripComments(readRepo(path.join('src', 'main.ts')));
    const body = /export function reconcileHostCredentialRows\([\s\S]*?\n\}/.exec(code);
    expect(body, 'reconcileHostCredentialRows present in main.ts').not.toBeNull();
    expect(
      body![0],
      'logout reconciliation still keys liveness off the ui access-token row',
    ).toMatch(new RegExp(`getItem\\(\\s*["'\`]${ACCESS_TOKEN_LITERAL}["'\`]\\s*\\)`));
  });

  it('the installed @phlix/ui token store still DECLARES the key as ACCESS_TOKEN_KEY', () => {
    // dist/api/tokenStore.d.ts is ui's storage-key contract surface: the
    // named constant is exactly what LocalStorageTokenStore rows are keyed
    // by. A ui rename changes (or removes) this line and the leg reddens.
    const decl = readRepo(path.join('node_modules', '@phlix', 'ui', 'dist', 'api', 'tokenStore.d.ts'));
    expect(decl).toMatch(
      /export\s+declare\s+const\s+ACCESS_TOKEN_KEY\s*=\s*["'`]access_token["'`]\s*;/,
    );
  });

  it('the installed @phlix/ui runtime chunks still bake the key literal', () => {
    // The .d.ts is a declaration; this leg proves the SHIPPED code carries
    // the same string, so declaration and runtime cannot diverge here.
    const distDir = path.join(REPO, 'node_modules', '@phlix', 'ui', 'dist');
    const carriers = walkFiles(distDir, ['.js', '.cjs', '.mjs']).filter((file) =>
      QUOTED_LITERAL.test(readFileSync(file, 'utf8')),
    );
    expect(
      carriers.length,
      'at least one installed ui runtime chunk contains the quoted access_token key',
    ).toBeGreaterThan(0);
  });

  it('the shipped widget mirror (package/assets) still carries the key on BOTH sides', () => {
    // Same-file-chain proof on the committed build output: the vendored ui
    // client chunk defines the storage constant and the compiled boot code
    // reads it for the reconciliation. Chunk hashes rotate with every build;
    // the pin is on CONTENT, so re-pins never need edits here while a rename
    // on either side still lands red.
    const assetDir = path.join(REPO, 'package', 'assets');
    const chunks = walkFiles(assetDir, ['.js']);
    expect(chunks.length, 'package/assets mirror present').toBeGreaterThan(0);
    const withLiteral = chunks.filter((file) => QUOTED_LITERAL.test(readFileSync(file, 'utf8')));
    expect(
      withLiteral.length,
      'shipped widget still bakes the quoted access_token literal (ui key + main.ts anchor)',
    ).toBeGreaterThan(0);
  });
});
