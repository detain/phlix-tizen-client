/**
 * versionStamping — M-TIZEN-05 drift pin (review tizen__devops MAJ-2; r2 adds
 * the telemetry carrier per review MAJOR-1).
 *
 * WHAT IT PINS: the widget version is single-sourced from package.json into
 * EVERY carrier. (1) app/config.xml's <widget version> must equal the SSOT and
 * carry the generated marker proving stamping is automated
 * (scripts/version-sync.mjs). (2) The committed package/config.xml freshness
 * mirror must carry the same stamped bytes. (3) src/telemetry.ts's
 * CLIENT_VERSION — the version every opted-in TV POSTs to the server as
 * `version` — must equal the SSOT and carry its own marker on the stamped
 * line. (4) The package chain must run version-sync FIRST, before
 * `npm run build` (so the Vite bundle carries the stamped constant, not a
 * stale one) and before scripts/package.js assembles the mirror.
 *
 * S-tizen-16 ADDED THE PER-BUILD IDENTITY CHAIN (finding phlix-tizen-019):
 * the release FLOOR (CLIENT_VERSION) and the per-build token are separate
 * axes — scripts/package.js stamps package/build-info.json with `git-<sha>`
 * (from PHLIX_BUILD_SHA in CI, else `git rev-parse HEAD` locally, else
 * omitted outside a git tree), the heartbeat carries it as the server-read
 * `build_token` field (the old `build` key duplicated the version and the
 * server never read it), and build.yml threads the CI SHA plus cuts
 * immutable v<version> tags alongside the rolling `latest` float. The
 * second describe below pins that whole chain end-to-end — including arms
 * that EXECUTE the release-latest facts step against a temp fixture (r1
 * review: the drop is gitignored, so the release job reads the token from
 * the shipped .wgt at zip root; a string pin alone missed both killers of
 * the first form).
 *
 * The CLIENT_VERSION equality reads the literal from the FILE TEXT by regex —
 * it never imports src/telemetry.ts (that would drag @phlix/ui runtime deps
 * into a zero-dep pin) and never takes its expectation from the symbol itself
 * (an expected===actual import is self-reference, not a pin — review r1).
 *
 * Siblings: phlix-roku-client verify-runtime.sh Check 18 (package.json ↔
 * manifest drift) and phlix-windows-client build.yml version-check job
 * (tag == package.json). Both sides read-only cited in the fix report.
 *
 * TEETH (honest disclosure): every carrier was EQUAL at 1.0.0 for the whole
 * repo history — S-tizen-16 shipped the FIRST bump (1.1.0) by rotating the
 * SSOT and re-running version-sync, not by editing around this suite — so it
 * is the FUTURE-drift detector, not a red-on-parent cure. The r1 review
 * sharpened the cure: the release-facts arms EXECUTE the workflow step body
 * against a temp fixture (a token stamped `git-eee…` inside the .wgt must
 * come back verbatim, a missing one must fall back to git-<lower SHA>),
 * because the first facts command was dead twice over (an illegal top-level
 * `return` in `node -p`, plus a gitignored drop the checkout never has) and
 * the string-only arms around it caught neither killer.
 * Mutation-proven at the fix lanes: bumping package.json without running sync
 * reddens the manifest equality, mirror and telemetry arms; stripping a
 * marker reddens its arm; editing the version out of package/ reddens the
 * mirror arm; hand-editing CLIENT_VERSION away from the SSOT reddens the
 * telemetry arm; dropping version-sync from the chain, or re-ordering it
 * after the build, reddens the wiring arm.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GENERATED_MARKER, TELEMETRY_MARKER } from '../../scripts/version-sync.mjs';

const REPO = path.resolve(__dirname, '..', '..');

/** The <widget ...> version attribute of a config.xml source text. */
function widgetVersion(xml: string): string | null {
  const m = xml.match(/<widget\b[^>]*\bversion="([^"]*)"/);
  return m ? m[1] : null;
}

/** The CLIENT_VERSION string literal, read from src/telemetry.ts FILE TEXT. */
function clientVersionLiteral(ts: string): string | null {
  const m = ts.match(/^export const CLIENT_VERSION = '([^']*)';/m);
  return m ? m[1] : null;
}

/** The stamped CLIENT_VERSION line itself (the marker rides on this line). */
function clientVersionLine(ts: string): string | undefined {
  return ts.split('\n').find((l) => l.startsWith("export const CLIENT_VERSION = '"));
}

describe('version stamping — single source is package.json (M-TIZEN-05)', () => {
  const pkg = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  const appConfig = readFileSync(path.join(REPO, 'app', 'config.xml'), 'utf8');
  const mirrorConfig = readFileSync(path.join(REPO, 'package', 'config.xml'), 'utf8');
  const telemetrySrc = readFileSync(path.join(REPO, 'src', 'telemetry.ts'), 'utf8');

  it('package.json version is a plain semver string (the SSOT must be sane)', () => {
    expect(typeof pkg.version).toBe('string');
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/);
  });

  it('app/config.xml widget version equals the package.json SSOT', () => {
    expect(widgetVersion(appConfig)).toBe(pkg.version);
  });

  it('app/config.xml carries the generated marker (stamping is automated)', () => {
    expect(appConfig).toContain(GENERATED_MARKER);
  });

  it('package/config.xml mirror carries the SSOT version + marker (shipped bytes agree)', () => {
    expect(widgetVersion(mirrorConfig)).toBe(pkg.version);
    expect(mirrorConfig).toContain(GENERATED_MARKER);
  });

  it('src/telemetry.ts CLIENT_VERSION equals the package.json SSOT (server heartbeat version)', () => {
    expect(clientVersionLiteral(telemetrySrc)).toBe(pkg.version);
  });

  it('src/telemetry.ts CLIENT_VERSION line carries the generated marker (stamping is automated)', () => {
    expect(clientVersionLine(telemetrySrc)).toContain(TELEMETRY_MARKER);
  });

  it('npm package chain runs version-sync BEFORE build AND before scripts/package.js', () => {
    const chain: string = pkg.scripts.package;
    const syncAt = chain.indexOf('scripts/version-sync.mjs');
    const buildAt = chain.indexOf('npm run build');
    const assembleAt = chain.indexOf('scripts/package.js');
    expect(syncAt).toBeGreaterThan(-1);
    expect(buildAt).toBeGreaterThan(-1);
    expect(assembleAt).toBeGreaterThan(-1);
    // Before scripts/package.js (mirror stamped) AND before `npm run build`
    // (so the bundle compiled from src carries the stamped CLIENT_VERSION).
    expect(syncAt).toBeLessThan(assembleAt);
    expect(syncAt).toBeLessThan(buildAt);
  });
});

describe('per-build identity chain — build-info drop, token, CI tags (S-tizen-16)', () => {
  const packageJs = readFileSync(path.join(REPO, 'scripts', 'package.js'), 'utf8');
  const buildYml = readFileSync(path.join(REPO, '.github', 'workflows', 'build.yml'), 'utf8');
  const gitignore = readFileSync(path.join(REPO, '.gitignore'), 'utf8');
  const telemetrySrc = readFileSync(path.join(REPO, 'src', 'telemetry.ts'), 'utf8');

  it('scripts/package.js stamps the build-identity drop from env or git', () => {
    // The docblock's promise, made real: PHLIX_BUILD_SHA preferred, `git
    // rev-parse HEAD` fallback, written to package/build-info.json.
    expect(packageJs).toContain('PHLIX_BUILD_SHA');
    expect(packageJs).toContain('build-info.json');
    expect(packageJs).toContain('git rev-parse HEAD');
    expect(packageJs).toMatch(/\[0-9a-f\]\{40\}/); // full-SHA shape gate
  });

  it('the drop stays untracked so the package/ freshness gate holds', () => {
    expect(gitignore).toContain('package/build-info.json');
  });

  it('build.yml threads the CI commit SHA into the package step', () => {
    expect(buildYml).toContain('PHLIX_BUILD_SHA: ${{ github.sha }}');
  });

  it('build.yml cuts an immutable v<version> tag via git refs', () => {
    expect(buildYml).toContain('git/refs');
    expect(buildYml).toMatch(/ref="refs\/tags\/v\$\{VERSION\}"/);
    expect(buildYml).toContain('steps.rel.outputs.cut');
  });

  it('v<version> tags are never force-moved (only the latest float is)', () => {
    // The 'Move "latest"' step legitimately uses force=true; the immutable
    // per-release tag must NOT be patched with a force within its own call.
    expect(buildYml).not.toMatch(/refs\/tags\/v\$\{VERSION\}[\s\S]{0,200}force=true/);
  });

  it('the latest pointer moves only after the release assets are attached (S-tizen-034)', () => {
    // tizen-048 ordering law: the Publish step (which uploads the .wgt) runs
    // BEFORE the force-move of `latest`, so a run cancelled mid-release or a
    // failed move leaves `latest` on a COMPLETE release — the ref never sits
    // on a commit whose assets were never uploaded. This order pin is the
    // enforceable form of the acceptance criterion's cancel-mid-run law: no
    // unit test can cancel a live Actions run, but every forbidden shape
    // (move-then-upload) reddens this arm.
    const lines = buildYml.split('\n');
    const publishAt = lines.findIndex((l) => l.includes('- name: Publish "latest" prerelease'));
    const moveAt = lines.findIndex((l) => l.includes('- name: Move "latest" tag'));
    expect(publishAt).toBeGreaterThanOrEqual(0);
    expect(moveAt).toBeGreaterThanOrEqual(0);
    expect(publishAt).toBeLessThan(moveAt);
    // The ordering only means something if the earlier step is the one that
    // ATTACHES the asset — pin that, not just the two step names' order.
    expect(lines.slice(publishAt, moveAt).join('\n')).toContain(
      'files: artifacts/phlix-tizen-unsigned.wgt',
    );
  });

  it('src/telemetry.ts heartbeat carries consent + build_token (server-read keys)', () => {
    // Server SSOT: consent!==true 400s BEFORE parsing; build_token is the
    // optional census field; `platform`/`build` are read by nobody — the old
    // `build: CLIENT_VERSION` duplicate is gone (finding phlix-tizen-019).
    expect(telemetrySrc).toContain('consent: true');
    expect(telemetrySrc).toContain('build_token');
    expect(telemetrySrc).not.toMatch(/^\s+build: CLIENT_VERSION,$/m);
  });

  it('the token channel fits the server 64-char build_token gate', () => {
    expect(telemetrySrc).toContain('{1,64}');
  });

  /**
   * The raw bash body of the release-latest 'Stamp release facts' step,
   * extracted verbatim from build.yml. r1 law: string pins on shell snippets
   * are decorative — the first facts command was dead twice over while every
   * string arm stayed green, so the arms below EXECUTE the real body.
   */
  function factsStepBody(): string {
    const lines = buildYml.split('\n');
    const at = lines.findIndex((l) => l.includes('Stamp release facts'));
    expect(at).toBeGreaterThanOrEqual(0);
    let i = at;
    while (i < lines.length && lines[i].trim() !== 'run: |') i += 1;
    expect(i).toBeLessThan(lines.length);
    i += 1;
    const body: string[] = [];
    while (i < lines.length && (lines[i].startsWith('          ') || lines[i].trim() === '')) {
      body.push(lines[i].slice(10));
      i += 1;
    }
    return body.join('\n');
  }

  /** Run the extracted facts body against a temp widget-artifact fixture. */
  function runFactsStep(opts: { shipDrop: boolean }): Record<string, string> {
    const fixture = mkdtempSync(path.join(tmpdir(), 's-tizen-16-facts-'));
    try {
      writeFileSync(path.join(fixture, 'package.json'), JSON.stringify({ version: '9.9.9' }));
      const staging = path.join(fixture, 'staging');
      const artifacts = path.join(fixture, 'artifacts');
      mkdirSync(staging);
      mkdirSync(artifacts);
      // The packaging step zips from inside package/, so build-info.json sits
      // at the ZIP ROOT; the fixture mirrors that layout exactly.
      writeFileSync(
        path.join(staging, opts.shipDrop ? 'build-info.json' : 'widget.xml'),
        JSON.stringify({ version: '9.9.9', build: `git-${'e'.repeat(40)}` }),
      );
      execFileSync(
        'zip',
        ['-q', '-X', path.join(artifacts, 'phlix-tizen-unsigned.wgt'), opts.shipDrop ? 'build-info.json' : 'widget.xml'],
        { cwd: staging },
      );
      const outFile = path.join(fixture, 'github_output');
      writeFileSync(outFile, '');
      // GITHUB_SHA is uppercase here on purpose: the fallback must lowercase
      // it, exactly like scripts/package.js normalizes PHLIX_BUILD_SHA.
      execFileSync('bash', ['-c', factsStepBody()], {
        cwd: fixture,
        env: { ...process.env, GITHUB_OUTPUT: outFile, GITHUB_SHA: 'A'.repeat(40) },
      });
      const out: Record<string, string> = {};
      for (const line of readFileSync(outFile, 'utf8').split('\n')) {
        const eq = line.indexOf('=');
        if (eq > 0) out[line.slice(0, eq)] = line.slice(eq + 1);
      }
      return out;
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  }

  it('the facts step EXECUTES and reads the token from the shipped .wgt', () => {
    // The artifact carries git-eee…40 while GITHUB_SHA is AAAA…40: an output
    // equal to the ARTIFACT value proves the zip-root read works (killer 2:
    // the drop is untracked, so this fresh checkout has no copy anywhere);
    // any output at all proves the command parses (killer 1: an illegal
    // top-level `return` inside node -p). Both r1 killers redden this arm.
    const out = runFactsStep({ shipDrop: true });
    expect(out.version).toBe('9.9.9');
    expect(out.build_token).toBe(`git-${'e'.repeat(40)}`);
    expect(out.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a missing drop falls back to git-<lowercased GITHUB_SHA>', () => {
    // Same normalization the packaging step stamps from the CI SHA thread,
    // so the release note names the real build even without the artifact copy.
    const out = runFactsStep({ shipDrop: false });
    expect(out.build_token).toBe(`git-${'a'.repeat(40)}`);
  });

  it('the facts body never reintroduces the doubly-dead -p form', () => {
    const body = factsStepBody();
    expect(body).not.toMatch(/catch\s*\{\s*return/); // no top-level return in the eval flag
    expect(body).not.toMatch(/node\s+-p[^\n]*build-info\.json/); // no checkout-time drop read
  });
});
