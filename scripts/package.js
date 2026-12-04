/**
 * Tizen packaging script
 * Creates the `package/` directory (input to Tizen Studio / `tizen` CLI .wgt
 * signing) from the Vite build output.
 *
 * Widget identity posture (review crossfe m5; build identity S-tizen-16):
 * scripts/version-sync.mjs stamps package.json "version" into app/config.xml
 * BEFORE this assembles package/, so the widget version is the single-sourced
 * release floor. PER-BUILD identity is stamped HERE: the git SHA (CI's
 * PHLIX_BUILD_SHA, else `git rev-parse HEAD`) is written as
 * package/build-info.json alongside the assembled widget — the drop the
 * heartbeat publishes as `build_token`, and the artifact build.yml pins its
 * 'latest' rolling prerelease (and, at version rotations, its immutable
 * v<version> tags) against. The drop is deliberately NOT committed (a commit
 * cannot carry its own SHA) and stays out of the package/ freshness gate via
 * .gitignore. A real store/OTA release bumps package.json "version" once and
 * re-runs the chain (DEVELOPER.md "Versioning"); version rotations are the
 * owner's call, never an automatic CI concern.
 *
 * ESM module ("type":"module" in package.json). Run via `npm run package`,
 * which builds first (`npm run build` → dist/) then invokes this.
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import {
  INSECURE_HATCH_PREFIX,
  describeViolations,
  findEnvHatches,
  scanBuildDir
} from './insecure-hatch-gate.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const distDir = path.join(root, 'dist');
const pkgDir = path.join(root, 'package');

// T-02 per-side mirror stamp sentences (S-tizen-60). app/config.xml carries the
// SOURCE arm verbatim inside its comment block; this script rewrites exactly
// that sentence in the shipped copy to the GENERATED arm — the single allowed
// byte delta between the two carriers (tests/unit/ScreenSaverOverlay.test.ts
// mirror law asserts the diff-of-one-line). Static swap: deterministic, no env,
// no clock, so the committed package/config.xml always equals a fresh run
// (build.yml 'package/ is fresh' gate stays green).
const MIRROR_STAMP_SOURCE =
  'T-02 mirror stamp: SOURCE — canonical copy; scripts/package.js generates package/config.xml from this file, byte-equal except this stamp line.';
const MIRROR_STAMP_GENERATED =
  'T-02 mirror stamp: GENERATED — this copy was produced from app/config.xml by scripts/package.js, byte-equal except this stamp line.';

/**
 * TIZ-S9 release gate: the insecure-dial dev hatches
 * (VITE_PHLIX_DEV_ALLOW_INSECURE_RELAY / _SYNCPLAY) must be compiled OFF in
 * every packaged widget. Exits 1 with one line per violation; see
 * scripts/insecure-hatch-gate.mjs for the two legs.
 *
 * @param {string} dir build directory to scan (dist/ or package/)
 * @param {string} label directory label used in the failure lines
 * @param {{ checkEnv?: boolean }} [options] checkEnv also runs the env leg
 */
function assertInsecureHatchesOff(dir, label, { checkEnv = false } = {}) {
  const envHatches = checkEnv
    ? findEnvHatches(loadEnv('production', root, INSECURE_HATCH_PREFIX))
    : [];
  const problems = describeViolations({
    envHatches,
    bundleHits: scanBuildDir(dir),
    label
  });
  if (problems.length > 0) {
    for (const line of problems) {
      console.error(`Release gate: ${line}`);
    }
    console.error(
      'The VITE_PHLIX_DEV_ALLOW_INSECURE_* hatches send bearer credentials over ' +
        'plaintext ws:// and are for local dev builds only; a packaged widget must ' +
        'never carry one (README, Configuration).'
    );
    process.exit(1);
  }
}

function packageApp() {
  console.log('Packaging Tizen app...');

  if (!fs.existsSync(distDir)) {
    console.error('Run build first: npm run build');
    process.exit(1);
  }

  // Release gate, first pass: refuse a hatched build BEFORE the tracked
  // package/ mirror is clobbered, so a failed run leaves package/ untouched.
  assertInsecureHatchesOff(distDir, 'dist', { checkEnv: true });

  // Fresh package directory.
  if (fs.existsSync(pkgDir)) {
    fs.rmSync(pkgDir, { recursive: true });
  }
  fs.mkdirSync(pkgDir);

  // Copy the Vite output (index.html + assets/ at the widget root).
  execSync(`cp -r ${distDir}/* ${pkgDir}/`, { stdio: 'inherit' });

  // Copy the Tizen widget manifest + declared icon to the package root. The
  // manifest references `<icon src="icon.png"/>`, so that resource must ship
  // beside config.xml or Tizen Studio drops a broken-icon tile (audit W105 T-03).
  execSync(`cp ${path.join(root, 'app/config.xml')} ${pkgDir}/`, { stdio: 'inherit' });
  execSync(`cp ${path.join(root, 'app/icon.png')} ${pkgDir}/`, { stdio: 'inherit' });

  // T-02 mirror stamp (S-tizen-60): flip the shipped config.xml from the SOURCE
  // arm to the GENERATED arm. The SOURCE sentence must appear exactly once in
  // the copied manifest — a missing or duplicated arm means the app-side stamp
  // drifted, so fail loud rather than ship an unstamped (or double-stamped) mirror.
  {
    const mirrorPath = path.join(pkgDir, 'config.xml');
    const mirrorBytes = fs.readFileSync(mirrorPath, 'utf8');
    const stampCount = mirrorBytes.split(MIRROR_STAMP_SOURCE).length - 1;
    if (stampCount !== 1) {
      console.error(
        `T-02 mirror stamp: expected exactly 1 SOURCE arm in the copied manifest, found ${stampCount}. ` +
          'Restore the stamp sentence in app/config.xml verbatim; hand-editing package/config.xml is not the fix.'
      );
      process.exit(1);
    }
    fs.writeFileSync(mirrorPath, mirrorBytes.replace(MIRROR_STAMP_SOURCE, MIRROR_STAMP_GENERATED));
  }

  // Sanity-check: the widget entry, manifest and declared icon must exist at the
  // package root. Fail loud rather than emit a .wgt the SDK will reject.
  const required = ['index.html', 'config.xml', 'icon.png'];
  const missing = required.filter((f) => !fs.existsSync(path.join(pkgDir, f)));
  if (missing.length > 0) {
    console.error(
      `Packaging incomplete: missing [${missing.join(', ')}] at ${pkgDir}`
    );
    process.exit(1);
  }

  // Release gate, second pass: the assembled widget itself (what ships) must
  // carry no compiled-in insecure-dial hatch.
  assertInsecureHatchesOff(pkgDir, 'package');

  // Per-build identity stamp (S-tizen-16, phlix-tizen-019): the widget shares
  // its version floor across rolling master builds ON PURPOSE; distinguishing
  // an individual build is this drop's job. CI passes PHLIX_BUILD_SHA (the
  // commit it built); a local tree falls back to HEAD; a non-git tree ships
  // WITHOUT a token — the heartbeat then omits build_token, and the server
  // treats the token as census, not a gate (never fake an identity).
  const shaFromEnv = (process.env.PHLIX_BUILD_SHA ?? '').trim().toLowerCase();
  let buildSha = /^[0-9a-f]{40}$/.test(shaFromEnv) ? shaFromEnv : '';
  if (buildSha === '') {
    try {
      const head = execSync('git rev-parse HEAD', { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().toLowerCase();
      buildSha = /^[0-9a-f]{40}$/.test(head) ? head : '';
    } catch {
      // Not a git checkout (exported archive): ship identity-free, never guess.
    }
  }
  const pkgVersion = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  fs.writeFileSync(
    path.join(pkgDir, 'build-info.json'),
    JSON.stringify({ version: pkgVersion, build: buildSha === '' ? '' : `git-${buildSha}` }, null, 2) + '\n'
  );

  console.log('Package created in:', pkgDir);
  console.log(`Build identity: ${buildSha === '' ? 'none (dev tree outside git)' : `git-${buildSha}`}`);
  console.log('Note: Use Tizen Studio (or the tizen CLI) to sign and deploy the .wgt file');
}

packageApp();
