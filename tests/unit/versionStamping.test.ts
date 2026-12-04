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
 * second describe below pins that whole chain end-to-end.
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
 * TEETH (honest disclosure): every carrier is EQUAL at 1.0.0 today — the repo
 * has never shipped a version bump (only the rolling `latest` tag exists) —
 * so this suite is the FUTURE-drift detector, not a red-on-parent cure.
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
import { readFileSync } from 'node:fs';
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
});
