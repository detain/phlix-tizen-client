/**
 * routeManifest.gate — S280 client route gate (phlix-tizen-client).
 *
 * WHAT IT PINS: every URL the tizen app's request-issuing code can put on
 * the wire is tuple-exact against the VENDORED phlix-server route manifest.
 * The expected set comes from the SERVER side only — `server-route-manifest.json`
 * is a byte-for-byte copy of `@phlix/contracts` `dist/server-route-manifest.json`
 * (provenance: server sha inside) — never from anything derived off this
 * client. A manifest derived from the client it checks would self-adjust and
 * pass every defect it exists to catch (S276/S279 shipped BECAUSE no such
 * gate existed).
 *
 * Why VENDORING and not the pinned dependency: package.json pins
 * `@phlix/contracts` at #v0.5.9. Vendoring is NOT an access limitation —
 * the package `exports` map ships the JSON subpaths
 * (`./dist/server-route-manifest.json`, `./dist/error-codes.json`,
 * `./dist/mcp-scopes.json`); the earlier claim here that the map "blocks
 * JSON subpath imports" was FALSE (cured by S-contracts-20) — a tagged
 * subpath import has been mechanically possible since the ≥v0.5.4-era map.
 * The real sanctioned reason is the fixture-bytes-vs-tag ladder: the tags
 * this cite historically named shipped STALE embeds for this gate's purpose
 * (#v0.4.7 embedded server `2f1d2ee6…`/md5 `4f03cb2e…` while the
 * estate-wide canonical copy was the untagged master regen at server
 * `730e55b7`), and between tags the vendored copy rides the master regen
 * staircase — AHEAD of the tag when master moves (the 2026-11-11 lag cure
 * below) — which a tagged import could not follow. Vendoring this one
 * artifact is the sanctioned interim pattern —
 * identical to mobile (dc45e5c3) and roku (1da0910e). cs#48 re-pin re-measured
 * the embed: the #v0.5.0 tag (peels to contracts 8ef65d30) carries server
 * `730e55b7…`/md5 `06ce7ec9…` — byte-identical to the vendored copy — so
 * re-adoption of the contracts export is finally unblocked; the switch itself
 * stays the coordinated W19 phlix-ui #349 lane's call (mobile + roku vendor
 * the same bytes), not a dependency re-pin's. This gate keeps reading the
 * vendored fixture. (S412: this cite named the superseded #v0.4.4 pin;
 * comment-only, zero behavior. cs#44: advanced the pin cite to the #v0.4.6
 * tag it now names and that tag's measured embed shas; comment-only, 0 behavior.
 * cs#45: advanced the pin cite to the #v0.4.7 tag it now names and that tag's
 * measured embed shas — tag peels to contracts 625a5625, embed verified
 * server `2f1d2ee6…`/md5 `4f03cb2e…` at this leg; comment-only, 0 behavior.
 * cs#46: re-vendor to the untagged master regen at server `c9c551e0`
 * (contracts 29b8310, regen #33); the #v0.4.7 tag-embed measurement above
 * stands — the tag was never moved, only the untagged canonical advanced.
 * cs#47: re-vendor to the untagged master regen at server `730e55b7`
 * (contracts b34651d, regen #34) — CONTENT regen, 404→410 tuples
 * (quick-connect pairing + consent-gated telemetry). cs#48 (contracts re-pin
 * v0.4.7→v0.5.0): advanced the pin cite to the #v0.5.0 tag the manifest now
 * names and re-measured its embed (head note above); comment-only, 0 behavior.
 * contracts v0.5.0→v0.5.1 re-pin: advanced the pin cite to the #v0.5.1 tag it
 * now names and re-measured its embed — the v0.5.1 diff (peels to contracts
 * e3c14f07) touches ONLY the errors registry + its dist (147→202 additive
 * codes); the embed stands at server `730e55b7…`/md5 `06ce7ec9…` — verified
 * byte-identical to the vendored fixture at this
 * leg; comment-only, 0 behavior. contracts v0.5.1→v0.5.2 re-pin: advanced the
 * pin cite to the #v0.5.2 tag it now names and re-measured its embed — the
 * v0.5.2 diff (peels to contracts 7afb6a91) touches only errors-registry
 * docblocks/types, source maps, and repo plumbing; `dist/phlix-contracts.js`,
 * `dist/error-codes.json` and `dist/server-route-manifest.json` are
 * byte-identical to v0.5.1, so the embed stands at server
 * `730e55b7…`/md5 `06ce7ec9…` — verified byte-identical to the vendored
 * fixture at this leg; comment-only, 0 behavior. contracts v0.5.2→v0.5.3
 * re-pin (2026-10-01): TRUE content re-vendor — the #v0.5.3 tag (peels to
 * contracts 430981e) ships `dist/server-route-manifest.json` @ server
 * `758f9149…`/md5 `91579683…`, 412 tuples (+`GET|POST /api/v1/books/{id}/progress`
 * vs the 410-tuple cs#47 canonical, ZERO removals), re-vendored byte-for-byte —
 * cmp-proven identical to the tag payload and to mobile's v0.5.3 leg. The
 * tag-embed now EQUALS the estate canonical; re-adoption of the contracts
 * export stays unblocked and still out of a dependency re-pin's scope (W19
 * phlix-ui #349 lane's call) — this gate keeps reading the vendored fixture.
 * Provenance/total/length/md5/unique pins rotated to the new bytes; the
 * S279-class dead-rail tripwires and the WS/relay OUT-of-manifest pins
 * re-verified against them (zero removals ⇒ the dead rails stay unserved).
 * Per-file scan coverage UNCHANGED: the two new routes are not called from
 * this tree. contracts v0.5.3→v0.5.4 re-pin (2026-11-02, tag wave C3): the
 * #v0.5.4 tag (peels to contracts c491985317) carries the FROZEN trio
 * byte-identically — the installed `dist/server-route-manifest.json` cmps
 * equal to this vendored fixture at this leg (both md5 `91579683…`),
 * `error-codes.json` stays `40c1da48…` and `mcp-scopes.json` stays
 * `8c92c070…` — no codes moved, so no re-vendor is due and none was taken;
 * pin cite advanced, comment-only, 0 behavior. contracts v0.5.4→v0.5.5
 * re-pin (2026-11-03, phase-3 cascade): the #v0.5.5 tag (peels to contracts
 * e21598166a) breaks the v0.5.4-era trio freeze — that leg's "error-codes
 * stays 40c1da48" claim stands for #v0.5.4 only; at #v0.5.5 the registry
 * moves `40c1da48…`→`5d1783a7…` (204→205 codes, the additive RESERVED
 * `common.not_found` mint), while `server-route-manifest.json` (`91579683…`)
 * and `mcp-scopes.json` (`8c92c070…`) HOLD. The installed
 * `dist/server-route-manifest.json` cmps equal to this vendored fixture at
 * this leg, so no re-vendor is due and none was taken. This tree carries NO
 * registry fixture and NO `Record`-over-union type pin (zero `ErrorCode`
 * surface in src/ + tests/ — grep-proven), so the additive mint breaks no
 * type here. The S279-class dead-rail tripwires and the WS/relay
 * OUT-of-manifest pins re-verified green on the unchanged manifest bytes;
 * per-file scan coverage UNCHANGED. Pin cite advanced; comment-only,
 * 0 behavior. contracts v0.5.5→v0.5.6 re-pin (2026-11-04, wave-5 cascade):
 * the #v0.5.6 tag (peels to contracts c89c8420) moves the EMBED — installed
 * `dist/server-route-manifest.json` advances `91579683…`/412 →
 * `90b79e35…`/415 (regen #36: +`GET /api/v1/me/history`,
 * +`GET /api/v1/servers/{id}`, +`GET /api/v1/users/me/history`, ZERO
 * removals — none of the three issued from this tree, so the scan sites and
 * per-file pins here are UNCHANGED and every tuple-exact assertion still
 * holds against the vendored copy), while `error-codes.json`
 * (`5d1783a7…`, 205 codes) and `mcp-scopes.json` (`8c92c070…`) HOLD — no
 * codes moved, no type hazard (zero `ErrorCode` surface in src/ + tests/,
 * re-grepped). cs#48 LANDING (LW-033, 2026-11-06): the vendored fixture is now
 * re-vendored to those 415 bytes. The earlier hold note — "identical
 * disposition to the console/roku CHECK legs this wave" — was FALSE at
 * drafting: console and roku had already taken the 415 re-vendor on disk, and
 * this fixture was the estate's last 412 hold-out. Additions-only keeps every
 * law green: the three new tuples are never issued from this tree (per-file
 * coverage stays 27 sites), and the S279-class dead rails + WS/relay OUT-of-
 * manifest pins re-verified against the new bytes (zero removals ⇒ still
 * unserved). Provenance/total/length/md5/unique pins rotated from the
 * measured red at this commit; 0 behavior.)
 * 5-client lag cure (2026-11-11, off-kit): the fixture re-vendors byte-for-byte
 * to contracts master `6335d818…` (UNTAGGED regen era — the latest tag #v0.5.7
 * still carries the 415 bytes) — regen @ phlix-server `413765b6…`: 415→416
 * (`+POST /api/v1/auth/logout`, commit 48ddd40) →418 (`+GET/DELETE
 * /api/v1/auth/sessions`, commit 6335d81). Provenance/total/length/md5/unique
 * rotated from the measured red (the two integrity tests named the stale sha
 * and md5; the other 9 stayed green — the added tuples are never issued from
 * this tree). Currency follows master until the next contracts tag; trio
 * (error-codes `5d1783a7…` 205 codes / mcp-scopes `8c92c070…`) untouched.
 * 0 behavior.)
 * #v0.5.8 tag leg (released 2026-11-12; header currency note landed by
 * S-contracts-20): contracts #v0.5.8 (tag obj 9be24a33, peel e5a33809) has
 * since shipped carrying exactly these bytes — its
 * `dist/server-route-manifest.json` is server `413765b6…`/418/md5
 * `c2111cd3…`, identical to this fixture and to the installed
 * node_modules copy at this leg (the 'until the next contracts tag'
 * clause above is discharged; the ladder sits AT PARITY). The lead's pin
 * cite was advanced #v0.5.6→#v0.5.8 and the false exports-map-blocks claim
 * struck; re-adoption of the tagged import stays the W19 phlix-ui #349
 * lane's coordinated call, unchanged. Comment-only, 0 behavior.
 * S-tizen-56 currency (2026-12-04, phlix-tizen-070 [Low]): (1) SCAN-COUNT
 * PROSE — every dated "scan stays 27" claim above rests on a ONE-SITE PROSE
 * MISCOUNT carried from the S520 wave: the per-file map — the machine pin,
 * green at every landing and the only authority — measured 23 (S280) → 22
 * (S501 −1) → 24 (S511 +2) → 27 (S520 +3) → 28 (S521 +1) → 25 (RT-100/RT-101
 * −3). Today's pinned TOTAL_SITES is 25; the dated notes stand as the record
 * of the claims, this paragraph is the erratum (house precedent: the LW-033
 * FALSE-at-drafting note above). (2) TAG CITE — the md5 test's comment
 * claimed "latest tag #v0.5.7 still carries the superseded 415 bytes" as
 * live truth; advanced to #v0.5.8, which ships exactly these 418 bytes (tag
 * leg above). (3) NEW LEG — the installed-copy equality the #v0.5.8 tag leg
 * asserted in prose is machine-enforced below: the vendored fixture must
 * byte-match node_modules/@phlix/contracts/dist/server-route-manifest.json.
 * Comment-only + one additive test; 0 behavior.
 * CI-sweep-1208 re-vendor (2026-12-08): the pin advanced #v0.5.8 -> #v0.5.9
 * (tag obj 89c42b5d, peel a7ec45cc). The registry trio stands BYTE-HELD at
 * .9 (error-codes 5d1783a7.../205 codes MEASURED on the installed copy), but
 * the route manifest re-vendored PROVENANCE-ONLY: .9 ships the manifest
 * regenerated at server 262f01d3 (generatedAt 2026-11-24T20:49:36Z) - the 418
 * tuples are SET-IDENTICAL (sorted method+path diff EMPTY, byte delta confined
 * to the two provenance fields), zero routes added/removed, so every
 * unserved/coverage/O-out law above re-verified against the new bytes with no
 * surface change. Provenance serverSha + both md5 pins (c2111cd3 -> 626e475b)
 * rotated from measured red with the lockwalk pin in the same commit; the
 * dated paragraphs above stand as the record. Fixture re-vendor + literal
 * rotation; 0 behavior.
 * S-ctr-019 vendor rotation (2026-12-28, run d28ctr03): the fixture is
 * re-vendored byte-for-byte to `dist/server-route-manifest.json` AS TAGGED in
 * contracts #v0.5.10 (tag peel 56d3b7fe; regen #43 @ phlix-server `7c78e57a…`,
 * 436 tuples) — +livetv rails ×9, +people ×2, +lyrics, +readiness, +auth
 * password legs ×2, +playlists import/export ×2, +admin plugins jobs,
 * ZERO removals; cmp-proven tag blob → this file (md5 a03f7dfd…). Additions
 * cannot unserve or un-absent anything: the scan sites / per-file coverage,
 * the S279-class dead-rail tripwires and the WS/relay OUT-of-manifest pins all
 * re-verified green against the new bytes. LEDGERED SKEW: package.json still
 * pins #v0.5.9 — this estate-wide row rotates VENDORS, not pins; the re-pin is
 * a separate dep-wave job (v0.5.10 carries typed-breaking union narrowings).
 * The installed-copy arm below pins BOTH sides of the divergence and reddens
 * the commit that moves either. Provenance/total/length/md5/unique pins
 * rotated from the measured red; 0 behavior.
 * S-tizen-036 (tizen-065 [Low], 2026-12-31): the LEAD pin cite named #v0.5.8
 * while package.json has pinned #v0.5.9 since the CI-sweep-1208 leg above —
 * advanced to #v0.5.9, the pin package.json actually holds. The fixture stays
 * the #v0.5.10-era vendor bytes (S-ctr-019 leg above); the installed-copy arm
 * keeps pinning both sides of that skew. The dated #v0.5.8 legs above stand
 * verbatim as the record. Comment-only, 0 behavior.
 *
 * MATCHING IS EXACT, NEVER SUBSTRING: `{param}` segments are compared as
 * whole path segments (both server `{id}` and client `${...}` canonicalise to
 * the same `{P}` token; everything else is literal string equality over the
 * FULL `METHOD /path` key). `/api/v1/media/{id}` therefore cannot absorb
 * `/api/v1/media/{id}/markers` — sibling-wildcard absorption is the failure
 * mode this gate exists to prevent.
 *
 * COVERAGE IS A PIN, NOT A PROMISE: the per-file site counts and the total
 * are asserted. A file adding request sites without the pin changing, or the
 * scanner going blind on an existing site, REDs here — partial coverage can
 * never read as full. A scan yielding zero sites fails outright.
 *
 * SCAN METHODOLOGY + KNOWN LIMITS (honest enumeration):
 * - tizen has NO central api layer; server fetches are issued two ways, and
 *   the scanner pins exactly those two receiver shapes across src/**\/*.ts
 *   and src/**\/*.vue (tests excluded):
 *     (1) `client.<verb>(…<generics>?)( 'lit' | "lit" | \`lit\` )` — the
 *         `@phlix/ui` ApiClient instances created per page/store.
 *     (2) `this.request<…>( 'lit' | \`lit\` [, { … method: 'X' … } ])` — the
 *         local SyncPlayApiClient in useSyncPlayStore (method defaults GET).
 * - LIMIT: URLs minted INSIDE `@phlix/ui` helpers (useMusicStore's
 *   listArtists/listAlbums/getAlbum/getTrack, player-store calls) carry no
 *   literal in this repo and are out of scan scope HERE — the ui package
 *   gates its own literals (S280 ui leg). This file pins that the tizen
 *   tree itself contains no other server-addressed literal: any NEW literal
 *   on a different receiver shape would be invisible to the scanner, so the
 *   raw-literal sweep test below cross-checks the scanner's findings against
 *   every `/api/v1` code occurrence in src/** (comments stripped) — a
 *   mismatch means the scanner went blind and must be extended.
 * - Dynamic segments: `${expr}` interpolations canonicalise to one `{P}`
 *   token; a client `{P}` may only match a server `{param}` segment. The
 *   sweep guards every URL that keeps `/api/v1` CONTIGUOUS inside one string
 *   (in-call concatenation like `'/api'+'/v1/x'` still lands as an unserved
 *   fragment → RED). A URL deliberately SPLIT across separate quoted
 *   fragments before the call (`const P = '/api'`; `client.get(P + '/v1/x')`)
 *   evades both scanner and sweep — out of any regex gate's threat model by
 *   design; none exists in this tree.
 * - WebSocket/relay transports (buildWsUrl port-8097 socket, hub-relay ws)
 *   are a DIFFERENT registry than the HTTP manifest — pinned OUT of scope by
 *   explicit negative assertions below, not silently ignored.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license MIT
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const MANIFEST_PATH = path.join(REPO_ROOT, 'tests', 'fixtures', 'server-route-manifest.json');

/** Gate identity marker — single source of truth for this lane's survival token. */
const GATE_ID = 's280tc-tizen-route-gate-v1';

interface Manifest {
  $comment: string;
  provenance: {
    serverSha: string;
    generatedAt: string;
    generator: string;
    total: number;
  };
  routes: [string, string][];
}

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as Manifest;

function isParamSegment(segment: string): boolean {
  return /^\{[^{}]*\}$/.test(segment);
}

/**
 * Template-vs-template segment match: SAME number of segments, and each
 * segment must be SERVEABLE: a server parameter (`{id}`) covers a client
 * literal (`/media/42`) and a client interpolation (`${x}`) alike; two
 * literals must be equal; a client parameter must NOT match a server literal.
 * Anchored by construction — lengths must agree, so `/media/{id}` can never
 * absorb `/media/{id}/markers`, and no substring/prefix is ever consulted.
 */
function templateMatches(serverTemplate: string, clientTemplate: string): boolean {
  const a = serverTemplate.split('/');
  const b = clientTemplate.split('/');
  if (a.length !== b.length) return false;
  return a.every((seg, i) => isParamSegment(seg) || (!isParamSegment(b[i]) && seg === b[i]));
}

function served(method: string, clientPath: string): boolean {
  return manifest.routes.some(([m, r]) => m === method && templateMatches(r, clientPath));
}

// ── scan the request-issuing sources ────────────────────────────────────────

interface Site {
  method: string;
  /** `/api/v1/...` with `${...}` interpolations canonicalised to `{P}`. */
  path: string;
  file: string;
}

/**
 * Files that legitimately carry NO server-manifest-addressed literal URLs and
 * are excluded from the server compare, with an enumerated reason:
 * - `src/api/hubRelay.ts` is HUB-addressed (base URL = hub, not the server):
 *   `POST /api/v1/me/servers/{id}/relay-token` is minted by the HUB
 *   (S298/S2a) and lives in the hub's registry, NOT the server manifest.
 *   Its literals are triple-checked below to stay ABSENT from the server
 *   manifest — if it ever points at a server route it must move into the gate.
 * New request-issuing file appears → this list or the pin must change → RED.
 */
const EXCLUDED_FILES: Record<string, string> = {
  'src/api/hubRelay.ts':
    'hub-addressed: POST /api/v1/me/servers/{id}/relay-token is minted by the HUB (S298/S2a), ws relay URL is a socket registry',
};

/** `client.<verb>` on the @phlix/ui ApiClient; generic + multi-line aware. */
const WRAPPER_RE =
  /(?<![\w$.'"])client\.(get|post|put|patch|delete)\b(?:<[\s\S]{0,200}?>)?\s*\(\s*([`'"])([^`'"]+)\2/g;

/**
 * `this.request(...)` on the local SyncPlayApiClient: path literal first,
 * optional options object whose `method:` (if present) is the verb; absent →
 * GET (fetch default). The options body is brace-AWARE one level deep
 * (`(?:[^{}]|\{[^{}]*\})*?`): a non-greedy `[\s\S]*?}` would truncate at the
 * first `}` and could lose a `method:` that follows a nested body object —
 * silently defaulting a POST site to GET (wrong-method false-green).
 */
const SYNCPLAY_RE =
  /this\.request(?:<[\s\S]{0,80}>)?\s*\(\s*([`'"])([^`'"]*)\1\s*,?\s*(?:\{((?:[^{}]|\{[^{}]*\})*?)\}\s*,?)?\s*\)/g;

/**
 * Raw `/api/v1…` fragment inside any string/template — used by the blindness
 * sweep and the hub-exclusion compare. Stops at a quote/backtick/whitespace,
 * so a `${expr}` interpolation survives intact and normalises to `{P}`.
 */
const RAW_API_RE = /\/api\/v1[^`'"\s]*/g;

function commentStripped(src: string): string {
  return src
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

function collectSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      collectSourceFiles(full, out);
      continue;
    }
    if (!/\.(ts|vue)$/.test(entry) || /\.test\.(ts|vue)$/.test(entry)) continue;
    out.push(full);
  }
  return out;
}

function normalizePath(raw: string): string {
  let p = raw.split('?')[0];
  p = p.replace(/\$\{[^}]*\}/g, '{P}');
  if (p.length > 1) p = p.replace(/\/+$/, '');
  if (!p.startsWith('/')) throw new Error(`scanned URL literal does not start with /: ${raw}`);
  return p.startsWith('/api/v1') ? p : `/api/v1${p}`;
}

function scan(): Site[] {
  const sites: Site[] = [];
  for (const file of collectSourceFiles(path.join(REPO_ROOT, 'src'))) {
    const rel = path.relative(REPO_ROOT, file).split(path.sep).join('/');
    if (EXCLUDED_FILES[rel]) continue;
    const code = commentStripped(readFileSync(file, 'utf8'));
    for (const [, verb, , literal] of code.matchAll(WRAPPER_RE)) {
      sites.push({ method: verb.toUpperCase(), path: normalizePath(literal), file: rel });
    }
    for (const [, , literal, options] of code.matchAll(SYNCPLAY_RE)) {
      const declared = options ? /method:\s*['"`]([A-Za-z]+)['"`]/.exec(options) : null;
      sites.push({
        method: (declared ? declared[1] : 'GET').toUpperCase(),
        path: normalizePath(literal),
        file: rel,
      });
    }
  }
  return sites;
}

// ── the pins ────────────────────────────────────────────────────────────────

/**
 * Per-file counts measured on the tree at merge time. If a number moves,
 * either the client started or stopped issuing URLs (good reason: update it
 * WITH the manifest check passing) or the scanner went blind (bad reason:
 * find out which before touching this number).
 *
 * S280 findings fixed en route (the gate's first catches — see PR body):
 * AudioTracksPage moved OFF the never-registered /media/{id}/audio-tracks
 * onto /media/{id}/playback-info. (S501 T-04: UpNextOverlay — which had moved to
 * /users/me/next-up — is deleted as a dead duplicate of @phlix/ui's PlayerPage
 * UpNext, so its single request site no longer belongs in this map.)
 */
const PER_FILE_COVERAGE: Record<string, number> = {
  'src/main.ts': 1,
  'src/pages/AudioTracksPage.vue': 1,
  'src/pages/ChaptersPage.vue': 1,
  'src/pages/ParentalControlsPage.vue': 9,
  'src/quickconnect/quickConnectClient.ts': 3,
  'src/screens/RecommendationsScreen.vue': 1,
  'src/stores/useTrackPreferenceStore.ts': 2,
  'src/stores/useSyncPlayStore.ts': 6,
  'src/telemetry.ts': 1,
};
const TOTAL_SITES = Object.values(PER_FILE_COVERAGE).reduce((a, b) => a + b, 0);

// cs#46 currency re-vendor ritual token (code-resident survival assertion target).
export const CS46_CURRENCY_TOKEN = 'CS46CURRENCYPINX9X1';

// S500 vitest 3→5 migration ritual token (code-resident survival assertion target).
export const S500_VITEST5_TOKEN = 'S500VITEST5X9P6';

// S501 tizen-audit fix-wave ritual token (code-resident survival assertion target).
export const S501_TIZENFIX_TOKEN = 'S501TIZENFIXX9P7';

// S502 parental-schedule edit→PUT ritual token (code-resident survival assertion target).
export const S502_SCHEDULE_PUT_TOKEN = 'S502PARENTPUTX9P1';

// S503 config.xml privilege/feature hygiene ritual token (code-resident survival assertion target).
export const S503_CONFIG_HYGIENE_TOKEN = 'S503CONFMASKX9P2';

// S509 global key-handling (media keys + digit groundwork) ritual token — its ONLY
// code home is this line (1 code home / 0 .md).
export const S509_KEY_SEAM_TOKEN = 'S509KEYSEAMX9P5';

// S510 hubRelay visible-window retry ladder ritual token — its ONLY code home is
// this line (1 code home / 0 .md).
export const S510_HUB_RETRY_TOKEN = 'S510HUBRETRYX9P5';

// S511 per-item audio/subtitle language preference memory ritual token — its ONLY
// code home is this line (1 code home / 0 .md).
export const S511_LANG_MEMORY_TOKEN = 'S511LANGMEMX9P5';

// S515 boot-probe + branded CSS splash ritual token — its ONLY code home is
// this line (1 code home / 0 .md).
export const S515_BOOT_PROBE_TOKEN = 'S515BOOTPROBEX9P7';

// S516 transient action-toast ritual token — its ONLY code home is this line
// (1 code home / 0 .md).
export const S516_ACTION_TOAST_TOKEN = 'S516TOASTX9P7';

// S517 admin-console default-off build flag ritual token — its ONLY code home is
// this line (1 code home / 0 .md).
export const S517_ADMIN_FLAG_TOKEN = 'S517ADMINFLAGX9P7';

// S520 quick-connect pairing CLIENT ritual token (initiate→poll→redeem through
// the existing token-store seam) — its ONLY code home is this line (1 code home /
// 0 .md). The 3 new request sites it introduces all live in
// `src/quickconnect/quickConnectClient.ts` on EXISTING served routes (manifest
// unchanged, md5 06ce7ec9…), which is exactly why the per-file pin above moved.
export const S520_QUICKCONNECT_CLIENT_TOKEN = 'S520QCLIENTX9P8';

// S521 consent-gated telemetry heartbeat CLIENT ritual token (opt-in default-off;
// one bounded POST to the existing telemetry route) — its ONLY code home is this
// line (1 code home / 0 .md). Its single request site lives in `src/telemetry.ts`
// on the EXISTING served `POST /api/v1/telemetry/heartbeat` route (manifest
// unchanged, md5 06ce7ec9…), which is why the per-file pin above moved to 27.
export const S521_TELEMETRY_CONSENT_TOKEN = 'S521TELEMX9P8';

// S522 gamepad→synthetic-keyboard bridge ritual token (AD-20; input-side only) —
// its ONLY code home is this line (1 code home / 0 .md). It introduces ZERO new
// request sites: `src/remote/gamepadBridge.ts` synthesises `document` key events
// through the existing RemoteManager/KeyMapping seam and never touches the wire,
// so the per-file pin above is UNCHANGED and the vendored manifest stays
// byte-identical (md5 06ce7ec9…).
export const S522_GAMEPAD_BRIDGE_TOKEN = 'S522GAMEPADX9P8';

// S523 idle screensaver ritual token (AD-21; PRIVILEGE-HONEST — the keep-awake
// leg is withheld for want of privilege/display, the manifest stays UNTOUCHED) —
// its ONLY code home is this line (1 code home / 0 .md). The shipped half is the
// zero-privilege idle overlay (`src/screensaver.ts` + `ScreenSaverOverlay.vue`):
// pure client-side policy on two in-tree signals, introducing ZERO new request
// sites, so the per-file pin above is UNCHANGED, the scan stays 27, and the
// vendored manifest stays byte-identical (md5 06ce7ec9…).
export const S523_IDLE_SCREENSAVER_TOKEN = 'S523IDLEX9P8';

// S526 transient-action TOAST queue + BACK layer-stack ladder ritual token
// (AD-10; the pure `src/remote/backPolicy.ts` rung decider + the bounded-FIFO
// action-toast queue) — its ONLY code home is this line (1 code home /
// 0 .md). Both halves are client-side only: the queue never touches the wire
// and the BACK ladder routes keys/history/`tizen.application` exits, so it
// introduces ZERO new request sites, the per-file pin above is UNCHANGED, the
// scan stays 27, and the vendored manifest stays byte-identical (md5
// 06ce7ec9…). Era law kept: no new routes, no contracts change.
export const S526_BACK_LAYER_TOAST_QUEUE_TOKEN = 'S526LAYERX9P9';

// S529 mDNS-less LAN discovery ritual token (AD-24; the pure
// `src/discovery/lanDiscovery.ts` /health probe engine + the address-history
// connect suggestions in `resolveConfig.ts`) — its ONLY code home is this line
// (1 code home / 0 .md). The engine reaches servers with a plain `fetch` GET of
// the EXISTING unauth `/health` (already inside the granted `internet`
// privilege) — it is NOT an `ApiClient`/`this.request` site and NEVER emits a
// contiguous `/api/v1` literal, so it is invisible to BOTH the site scanner and
// the blindness sweep. Introduces ZERO new request sites: the per-file pin above
// is UNCHANGED, the scan stays 27, and the vendored manifest stays byte-identical
// (md5 06ce7ec9…). `app/config.xml` is byte-identical (S503 mask honored — no
// `systeminfo` privilege re-added). Era law kept: no new routes, no contracts change.
export const S529_LAN_DISCOVERY_TOKEN = 'S529LANDISCX9P9';

// S530 ref-counted request-dedup store ritual token (AD-15; the shared
// `src/api/useRequestsStore.ts` coalescer reused by `useMusicStore.fetchAlbum/
// fetchTrack` and `RecommendationsScreen.load`) — its ONLY code home is this line
// (1 code home / 0 .md). The store is transport-agnostic over an injected
// `fetcher` thunk and mints ZERO new request sites: the two keyed music reads ride
// `@phlix/ui` helpers (out of scan scope here) and the recommendation GET keeps its
// single existing `client.get('/api/v1/me/recommendations', …)` literal, so the
// per-file pin above is UNCHANGED, the scan stays 27, and the vendored manifest
// stays byte-identical (md5 06ce7ec9…). It reuses the landed T-07 `++gen`/`gen!==cur`
// idiom rather than a second race-defense mechanism (TN-8). Era law kept: no new
// routes, no contracts change, zero `phlix-shared` delta (that lib is PHP).
export const S530_REQUESTS_DEDUP_TOKEN = 'S530REQDEDUPX9P10';

// S531 guarded VoiceControl registration ritual token (AD-23; `src/voiceControl.ts`
// feature-detects `tizen.voicecontrol` + a player-route mount hook riding the
// single-writer B-seam `tizenBridge.ts`) — its ONLY code home is this line (1 code
// home / 0 .md). The module is client-side only and introduces ZERO new request
// sites (it never touches the wire or a `/api/v1` literal), so the per-file pin
// above is UNCHANGED, the scan stays 27, and the vendored manifest stays
// byte-identical (md5 06ce7ec9…). `app/config.xml` is BYTE-IDENTICAL — no `voicecontrol`
// `<feature>` was pre-added (the TN-2 "add only with the named feature" adjudication
// is deferred to the batched C-seam manifest PR; a guarded no-op ship was chosen).
// Era law kept: no new routes, no contracts change, zero server change.
export const S531_VOICE_CONTROL_TOKEN = 'S531VOICECTRLX9P10';

// S535 digit-commit buffer ritual token (AD-22; `src/remote/DigitBuffer.ts` is the
// ONE pure queue — fed by physical-key digits in `RemoteManager.ts` and, per S531's
// coordinate-on-arrival discharge, by voice numerics through the SAME handler at the
// `tizenBridge.ts` onAction seam) — its ONLY code home is this line (1 code home /
// 0 .md). The feature is client-side only and introduces ZERO new request sites (no
// wire, no `/api/v1` literal), so the per-file pin above is UNCHANGED, the scan stays
// 27, and the vendored manifest stays byte-identical (md5 06ce7ec9…). `app/config.xml`
// is BYTE-IDENTICAL — buffered digits need no new `<feature>`, and the TN-2 voicecontrol
// adjudication stays deferred exactly as S531 left it. Era law kept: no new routes, no
// contracts change, zero server change.
// RT-100/RT-101 (w13-L4, 2026-11-09): ChapterOverlay (2 sites) and SkipIntroOverlay
// (1 site) are DELETED — root-mounted host twins of the vendored player's OWN operable
// chapters panel, skip controls and marker timeline (showMarkerTimeline is on by
// default), unreachable by the remote exactly as S501 T-04/T-06 ruled for UpNext +
// sleep-timer. Their GETs now live only in the sealed @phlix/ui bundle (outside this
// scanner's tree), so the client-side per-file map drops them and the scan moves
// 28 -> 25 (S-tizen-56 erratum: this note read "27 -> 24" — the S520-era prose
// miscount, one site low; the measured map total at the parent was 28 and 25 is
// today's pinned TOTAL_SITES); the vendored manifest is byte-identical (server
// routes unchanged), and no other file mints a request site this wave.
export const S535_DIGIT_BUFFER_TOKEN = 'S535DIGITBUFX9P1';

describe(`${GATE_ID} — vendored manifest integrity`, () => {
  it('is the contracts artifact derived from phlix-server @ the pinned sha', () => {
    expect(manifest.provenance.serverSha).toBe('7c78e57a4ffe3ac459ad3568df9fd718a20b2aab');
    expect(manifest.provenance.total).toBe(436);
    expect(manifest.routes).toHaveLength(436);
    expect(manifest.provenance.generator).toBe('scripts/generate-server-route-manifest.mjs');
  });

  it('is byte-identical to the sibling contracts artifact it vendors', () => {
    // md5 of `@phlix/contracts` `dist/server-route-manifest.json` AS TAGGED in
    // #v0.5.10 (tag peel 56d3b7fe, regen #43 @ server `7c78e57a…`, 436 tuples
    // — a03f7dfd…; the superseded eras above stand as the record: this copy
    // rode `c2111cd3…`/418 @ 413765b6 and `626e475b…`/418 @ 262f01d3);
    // the fixture was byte-copied
    // from the canonical payload, and this md5 is that equality's proof — one
    // source across the estate; any drift here means this copy was edited (the
    // artifact says "do not").
    const raw = readFileSync(MANIFEST_PATH);
    const md5 = createHash('md5').update(raw).digest('hex');
    expect(md5).toBe('a03f7dfdf87cfa76df8a147ae8274d07');
    const unique = new Set(manifest.routes.map(([m, r]) => `${m} ${r}`));
    expect(unique.size).toBe(436);
  });

  it('carries the LEDGERED vendor-first skew against the INSTALLED @phlix/contracts copy', () => {
    // S-tizen-56 (phlix-tizen-070): the #v0.5.8 tag leg claimed fixture == the
    // installed node_modules copy in PROSE; machine-enforce it. The vendored
    // fixture must equal the manifest the pinned dependency actually ships,
    // byte-for-byte. A RED here means the pin moved under the fixture (a
    // re-vendor is due) or this copy drifted — never skip silently: npm ci
    // installs the dep, and vitest cannot run without node_modules anyway.
    // S-ctr-019 (2026-12-28) LEDGERS a temporary divergence in this arm's
    // idiom, lockwalk-style (disclosure record, never a silence machine): the
    // estate-wide row rotated VENDORS, not pins, so the vendored fixture is
    // the #v0.5.10 tag bytes (a03f7dfd…) while package.json still pins
    // #v0.5.9 and npm ci installs the 418-era bytes (626e475b…). The pin is
    // deliberately NOT moved here: v0.5.10 carries typed-breaking union
    // narrowings that need a compile against the new d.ts — a dep-wave job,
    // not a manifest rotation's. The dep wave that re-pins #v0.5.9→#v0.5.10
    // rotates installedMd5 below to a03f7dfd… and bytesMatch back to true in
    // the same commit; any movement of either side reddens THIS pin first.
    const installed = readFileSync(
      path.join(REPO_ROOT, 'node_modules', '@phlix/contracts', 'dist', 'server-route-manifest.json'),
    );
    const vendored = readFileSync(MANIFEST_PATH);
    expect({
      installedMd5: createHash('md5').update(installed).digest('hex'),
      vendoredMd5: createHash('md5').update(vendored).digest('hex'),
      bytesMatch: Buffer.compare(installed, vendored) === 0,
    }).toEqual({
      installedMd5: '626e475b3ad74a7b670d0554ae0c027e',
      vendoredMd5: 'a03f7dfdf87cfa76df8a147ae8274d07',
      bytesMatch: false,
    });
  });
});

describe(`${GATE_ID} — every URL tizen issues is tuple-exact served`, () => {
  const sites = scan();

  it('is NON-VACUOUS: the scan sees request sites', () => {
    expect(sites.length).toBeGreaterThan(0);
  });

  it('has NO unserved URL in the request-issuing code', () => {
    const unserved = sites.filter((s) => !served(s.method, s.path));
    expect(unserved.map((u) => `${u.method} ${u.path}  <- ${u.file}`)).toEqual([]);
  });

  it('covers exactly the pinned files with the pinned counts (no silent shrink/grow)', () => {
    const perFile = new Map<string, number>();
    for (const s of sites) perFile.set(s.file, (perFile.get(s.file) ?? 0) + 1);
    const uniqueTuples = new Set(sites.map((s) => `${s.method} ${s.path}`));
    console.log(
      `[${GATE_ID}] tizen: ${sites.length} request sites / ${uniqueTuples.size} distinct ` +
        `[method, pathTemplate] tuples across ${perFile.size} modules — all tuple-exact against ` +
        `the vendored ${manifest.provenance.total}-route manifest @ ${manifest.provenance.serverSha}`,
    );
    for (const [file, count] of [...perFile.entries()].sort()) {
      console.log(`  ${file}: ${count}`);
    }
    expect(Object.fromEntries(perFile)).toEqual(PER_FILE_COVERAGE);
    expect(sites.length).toBe(TOTAL_SITES);
  });

  it('pins the SyncPlay METHOD per site exactly (verb-blindness control)', () => {
    // The syncplay surface is the only one whose verb is extracted from an
    // options object rather than the receiver name — the one place a
    // method-truncating scanner bug could read green under the wrong verb.
    // Pin the full `METHOD path` multiset, not just per-file counts.
    const syncplay = sites
      .filter((s) => s.file === 'src/stores/useSyncPlayStore.ts')
      .map((s) => `${s.method} ${s.path}`)
      .sort();
    expect(syncplay).toEqual([
      'GET /api/v1/syncplay/groups',
      'GET /api/v1/syncplay/groups/{P}',
      'GET /api/v1/syncplay/groups/{P}',
      'POST /api/v1/syncplay/groups',
      'POST /api/v1/syncplay/groups/{P}/join',
      'POST /api/v1/syncplay/groups/{P}/leave',
    ]);
  });

  it('the scanner cannot have gone blind: every /api/v1 code literal is a scanned site', () => {
    // The blindness sweep: comment-stripped src code is swept for EVERY
    // `/api/v1…` fragment (regex-independent of the scanner) and the per-file
    // occurrence count must EQUAL the per-file scanned-site count, 1:1. A new
    // receiver shape minting server URLs (or a concatenated URL that no
    // literal scanner sees) lands here as an unaccounted occurrence → RED,
    // forcing an honest scanner extension, not a silent blind spot (S345).
    const scannedPerFile = new Map<string, number>();
    for (const s of sites) scannedPerFile.set(s.file, (scannedPerFile.get(s.file) ?? 0) + 1);
    const sweptPerFile = new Map<string, number>();
    for (const file of collectSourceFiles(path.join(REPO_ROOT, 'src'))) {
      const rel = path.relative(REPO_ROOT, file).split(path.sep).join('/');
      if (EXCLUDED_FILES[rel]) continue;
      const code = commentStripped(readFileSync(file, 'utf8'));
      let n = 0;
      for (const [literal] of code.matchAll(RAW_API_RE)) {
        // Each occurrence must normalise to the SAME shape a site would take.
        normalizePath(literal);
        n++;
      }
      if (n) sweptPerFile.set(rel, n);
    }
    expect(Object.fromEntries(sweptPerFile)).toEqual(Object.fromEntries(scannedPerFile));
    expect(sites.length).toBe(TOTAL_SITES);
  });

  it('the HUB-addressed exclusion genuinely mints NO server-manifest routes', () => {
    // The exclusion list is only honest while those files point at the HUB.
    // Re-scan each excluded file and require every /api/v1 literal fragment
    // it contains to be ABSENT from the server manifest under every method.
    expect(Object.keys(EXCLUDED_FILES).length).toBeGreaterThan(0);
    for (const rel of Object.keys(EXCLUDED_FILES)) {
      const code = commentStripped(readFileSync(path.join(REPO_ROOT, rel), 'utf8'));
      let minted = 0;
      for (const [literal] of code.matchAll(RAW_API_RE)) {
        minted++;
        const full = normalizePath(literal);
        const hitsOnServer = manifest.routes.filter(([, route]) => templateMatches(route, full));
        expect({ file: rel, path: full, hitsOnServer }).toEqual({
          file: rel,
          path: full,
          hitsOnServer: [],
        });
      }
      // The exclusion is only meaningful while the file really does mint
      // hub-addressed API literals (today: exactly the one relay-token call).
      expect({ file: rel, hubMintedApiLiterals: minted }).toEqual({
        file: rel,
        hubMintedApiLiterals: 1,
      });
    }
  });

  it('S279-class tripwires: never-registered rails stay unserved AND uncalled', () => {
    // Historical tizen syncplay debt (S279) plus this wave's two findings.
    // Both halves must stay red-shaped: the manifest must not start serving
    // them, and the client must not start calling them again.
    for (const dead of [
      ['GET', '/api/v1/syncplay/rooms'],
      ['POST', '/api/v1/syncplay/rooms'],
      ['DELETE', '/api/v1/syncplay/rooms/{P}/leave'],
      ['GET', '/api/v1/syncplay/sessions/{P}'],
      ['GET', '/api/v1/media/{P}/audio-tracks'],
      ['GET', '/api/v1/media/{P}/playlist'],
    ] as [string, string][]) {
      expect(served(dead[0], dead[1])).toBe(false);
    }
    const deadCalls = sites.filter(
      (s) =>
        s.path.includes('/syncplay/rooms') ||
        s.path.includes('/syncplay/sessions') ||
        s.path.includes('/audio-tracks') ||
        s.path.endsWith('/playlist'),
    );
    expect(deadCalls).toEqual([]);
  });

  it('WebSocket / relay transports are pinned OUT of the HTTP manifest (by design)', () => {
    // buildWsUrl (syncplay socket, port 8097) and buildHubRelayUrl (ws relay)
    // mint socket URLs — a different registry than the HTTP route manifest.
    // Pin that they are ALSO outside the manifest so nobody mistakes them
    // for gated HTTP.
    expect(manifest.routes.some(([, r]) => r.includes('syncplay/ws'))).toBe(false);
    expect(manifest.routes.some(([, r]) => r.includes('relay/syncplay'))).toBe(false);
    expect(sites.some((s) => s.path.includes(':8097') || s.path.startsWith('ws'))).toBe(false);
  });

  it('fails RED, demonstrably, on a planted unserved URL (non-vacuity control)', () => {
    // The scanner + membership test, run over a synthetic tree addition, MUST
    // flag an unserved URL. A gate never seen to fail proves nothing (S280 AC).
    const planted: Site[] = [
      { method: 'GET', path: '/api/v1/s280tc-planted-probe/{P}', file: 'src/PLANTED.ts' },
    ];
    const flagged = planted.filter((s) => !served(s.method, s.path));
    expect(flagged).toEqual(planted);
    // Exact-compare discipline at segment level: a registered template must
    // not absorb a DEEPER path (sibling-wildcard absorption).
    expect(served('GET', '/api/v1/media/{P}/not-registered')).toBe(false);
    expect(served('GET', '/api/v1/media/{P}')).toBe(true);
  });
});
