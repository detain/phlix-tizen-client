/**
 * Release gate: the insecure-dial dev hatches must be compiled OFF in every
 * packaged widget (TIZ-S9 / review TIZ-20).
 *
 * `VITE_PHLIX_DEV_ALLOW_INSECURE_RELAY` (src/api/hubRelay.ts, M-TIZEN-06) and
 * `VITE_PHLIX_DEV_ALLOW_INSECURE_SYNCPLAY` (src/syncplayTransport.ts,
 * M-TIZEN-12) let a bearer-carrying socket dial plaintext `ws://`. They exist
 * for LOCAL TESTING against a plain-http dev server only; README says never to
 * build a `.wgt` with one set. Until now that was documentation only. This
 * module makes it a fail-loud check that `scripts/package.js` runs.
 *
 * The packaging gate runs two independent legs, both keyed on the shared
 * hatch PREFIX so a future third hatch is covered without editing this file:
 *
 *  1. ENV leg: no `VITE_PHLIX_DEV_ALLOW_INSECURE_*` variable may be set in the
 *     environment Vite resolves for the production build (process env + `.env`
 *     files, via Vite's own `loadEnv`). This catches a hatch even if a future
 *     refactor reads it with dot access, which Vite folds to a bare literal.
 *  2. BUNDLE leg: no compiled JS/HTML file may carry a hatch name as an object
 *     KEY. Both readers do `import.meta.env[CONST]`, which Vite compiles to an
 *     inlined env object literal (`{BASE_URL:…,MODE:…,PROD:!0,…}`). A hatch
 *     that was set at build time appears there as `VITE_PHLIX_DEV_ALLOW_INSECURE_X:`.
 *     The hatch-name CONSTANT (`var x=\`VITE_…_RELAY\`;`) and the resolveConfig
 *     message (`VITE_…_INSECURE_* hatch`) are not keys, so they never match.
 *
 *  3. RELEASE-ENV ADMIN-VARIANT LEG (phlix-tizen-049): run as
 *     `node scripts/insecure-hatch-gate.mjs release-env`, this module also
 *     resolves the production env Vite would see (`loadEnv('production',
 *     ROOT, 'VITE_')`) and refuses a build-variant flag
 *     `VITE_PHLIX_TV_ADMIN`: it compiles the whole admin route surface into
 *     the widget (src/main.ts), and because that reader uses DOT access,
 *     Vite folds it to a bare literal — leg 2 structurally CANNOT see it, so
 *     the env leg is its only hook. The flag is not a hatch (it stays out of
 *     the hatch prefix on purpose) and gets a narrow dev carve-out: only a
 *     workflow_dispatch build may opt in with `PHLIX_ALLOW_TV_ADMIN=1`, and
 *     a dispatch run never publishes (`release-latest` is push-gated).
 *     build.yml wires this leg before every package run.
 *
 * "Compiled OFF" means ABSENT: any value counts, not just '1', because the
 * readers enable on exactly '1' and a set-but-other value has no legitimate
 * release purpose. Unset the variable to package. The admin-variant leg
 * follows the same law: present with ANY value is a release violation.
 *
 * Pure core (`findCompiledHatches`, `findEnvHatches`, `findEnvAdminVariants`,
 * `scanBuildDir`) is exercised by tests/unit/insecureHatchGate.test.ts;
 * package.js wires legs 1-2, build.yml wires leg 3 via the CLI.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';

/** Shared prefix of every insecure-dial dev hatch (one flag per transport). */
export const INSECURE_HATCH_PREFIX = 'VITE_PHLIX_DEV_ALLOW_INSECURE_';

/**
 * Build-variant flag compiling the admin route surface into the widget
 * (src/main.ts, dot-access reader). Not a hatch — a release posture flag
 * with a workflow_dispatch-only dev carve-out (phlix-tizen-049).
 */
export const TV_ADMIN_ENV_FLAG = 'VITE_PHLIX_TV_ADMIN';

/**
 * Process-env opt-in admitting the admin build variant to a DEV build. Only
 * ever set by a workflow_dispatch run, which never publishes.
 */
export const DEV_TV_ADMIN_OPT_IN = 'PHLIX_ALLOW_TV_ADMIN';

/** Compiled-output extensions the bundle leg scans. */
const SCANNED_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.html']);

/**
 * A hatch name used as an object-literal key (optionally quoted with ', " or `),
 * not preceded by an identifier character. Matches `VITE_…_RELAY:` and
 * `"VITE_…_RELAY":`; never the constant `\`VITE_…_RELAY\`;`.
 */
const COMPILED_KEY_RE = new RegExp(
  `(?<![A-Za-z0-9_$])(["'\`]?)(${INSECURE_HATCH_PREFIX}[A-Z0-9_]+)\\1\\s*:`,
  'g'
);

/**
 * Hatch names compiled into `text` as env-object keys, sorted and de-duplicated.
 * @param {string} text compiled JS/HTML
 * @returns {string[]}
 */
export function findCompiledHatches(text) {
  const found = new Set();
  for (const m of text.matchAll(COMPILED_KEY_RE)) {
    found.add(m[2]);
  }
  return [...found].sort();
}

/**
 * Hatch variables present (any value) in a resolved env record, sorted.
 * @param {Record<string, string | undefined>} env
 * @returns {string[]}
 */
export function findEnvHatches(env) {
  return Object.keys(env)
    .filter((k) => k.startsWith(INSECURE_HATCH_PREFIX) && env[k] !== undefined)
    .sort();
}

/**
 * Admin build-variant flags present (any value) in a resolved env record.
 * Same "OFF means ABSENT" law as the hatches: the reader enables on '1' and
 * a set-but-other value has no legitimate release purpose.
 * @param {Record<string, string | undefined>} env
 * @returns {string[]}
 */
export function findEnvAdminVariants(env) {
  return env[TV_ADMIN_ENV_FLAG] !== undefined ? [TV_ADMIN_ENV_FLAG] : [];
}

/**
 * Recursively scan a build directory for compiled-in hatches.
 * @param {string} dir
 * @returns {{ file: string, hatches: string[] }[]} one entry per offending file,
 *   `file` relative to `dir`
 */
export function scanBuildDir(dir) {
  const hits = [];
  const walk = (abs) => {
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const full = path.join(abs, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && SCANNED_EXTENSIONS.has(path.extname(entry.name))) {
        const hatches = findCompiledHatches(fs.readFileSync(full, 'utf8'));
        if (hatches.length > 0) {
          hits.push({ file: path.relative(dir, full), hatches });
        }
      }
    }
  };
  walk(dir);
  return hits.sort((a, b) => a.file.localeCompare(b.file));
}

/**
 * Human-readable failure lines for the two legs; empty array means green.
 * @param {{ envHatches?: string[], bundleHits?: { file: string, hatches: string[] }[], label?: string }} facts
 * @returns {string[]}
 */
export function describeViolations({ envHatches = [], bundleHits = [], label = 'build' }) {
  const lines = [];
  if (envHatches.length > 0) {
    lines.push(
      `insecure dev hatch set in the build environment: ${envHatches.join(', ')} ` +
        '(process env or a .env file). Unset it to package a release widget.'
    );
  }
  for (const hit of bundleHits) {
    lines.push(
      `insecure dev hatch compiled into ${label}/${hit.file}: ${hit.hatches.join(', ')}. ` +
        'Rebuild with the variable unset.'
    );
  }
  return lines;
}

/**
 * Human-readable failure lines for the admin build-variant env leg; empty
 * array means green — no flag present, or the narrow dev opt-in admitted it.
 * @param {{ adminVariants?: string[], allowed?: boolean }} facts
 * @returns {string[]}
 */
export function describeAdminVariantViolations({ adminVariants = [], allowed = false }) {
  if (adminVariants.length === 0 || allowed) {
    return [];
  }
  return [
    `admin build-variant flag set in the release environment: ${adminVariants.join(', ')} ` +
      '(process env or a .env file). It compiles the whole admin route surface into the ' +
      'shipped widget; unset it to package a release widget. A dev workflow_dispatch build ' +
      `may opt in with ${DEV_TV_ADMIN_OPT_IN}=1.`
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const script = path.relative(process.cwd(), fileURLToPath(import.meta.url));
  if (process.argv[2] !== 'release-env') {
    console.error(`usage: node ${script || 'scripts/insecure-hatch-gate.mjs'} release-env`);
    process.exit(2);
  }
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  // Broad 'VITE_' capture (not the hatch prefix): dot-access flags like
  // TV_ADMIN never appear as object keys in compiled output, so this env leg
  // is their only hook and loadEnv must actually surface them.
  const env = loadEnv('production', ROOT, 'VITE_');
  const problems = [
    ...describeViolations({ envHatches: findEnvHatches(env) }),
    ...describeAdminVariantViolations({
      adminVariants: findEnvAdminVariants(env),
      allowed: process.env[DEV_TV_ADMIN_OPT_IN] === '1',
    }),
  ];
  if (problems.length > 0) {
    for (const line of problems) {
      console.error(`Release gate: ${line}`);
    }
    console.error(
      'Release gate: every release path (push, PR, published release) must ship default-off — ' +
        `no ${INSECURE_HATCH_PREFIX}* hatch and no ${TV_ADMIN_ENV_FLAG} build variant ` +
        `(a dev workflow_dispatch run may opt in with ${DEV_TV_ADMIN_OPT_IN}=1).`
    );
    process.exit(1);
  }
  console.log(
    'Release-env gate: green — no insecure hatch and no admin build variant in the resolved production env.'
  );
  process.exit(0);
}
