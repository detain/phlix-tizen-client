/**
 * Tizen TV client entry point and boot glue.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

import './polyfills';
import { createApp, watch } from 'vue';
import type { Pinia } from 'pinia';
import type { MenuItem, MediaItem } from '@phlix/ui';
import type { RouteRecordRaw } from 'vue-router';
// S-tizen-19 (phlix-tizen-022): `buildAdminRoutes` and `LibraryScanPage` are NO
// LONGER statically imported. The runtime flag used to gate only their ROUTE
// registration while the static import kept the admin graph a boot-time module
// dependency; both are now reached behind the gate / as a lazy route component.
import { createPhlixApp, ApiClient, LocalStorageTokenStore, usePlayerStore, useToastStore, useAuthStore } from '@phlix/ui';
import { buildPhlixHeaders } from '@phlix/contracts';
import '@phlix/ui/style.css';
import '@phlix/ui/fonts.css';
// M-TIZEN-11 — host TV typography layer. MUST stay after the vendor
// stylesheets: the floor overrides are also belt-and-braces to their
// `html:root` specificity win (see the file's header for the full story).
import './styles/tv-typography.css';
// M-TIZEN-35 — TV-era GPU posture layer. Same after-vendor order law as the
// typography layer above (the class it keys on is applied in boot()).
import './styles/tv-motion.css';
// RT-102 (w13-L4): the shared loading-skeleton layer (global like the two
// above it; the per-screen loading branches only add the empty structure).
import './styles/tv-loading.css';
import { resolveAppConfig, pushAddressHistory, sanitizeServerAddress, resolveCredentialBase, CredentialTransportInsecureError } from './resolveConfig';
import { createConnectScan } from './discovery/connectScan';
import { resolveLocale, messagesForLocale } from './i18n';
import { setTizenLocale, tTizen, TIZEN_EN } from './i18n/tizen';
import { probeBootBase } from './bootProbe';
import { resolveDeviceId } from './deviceId';
import { installTizenBridge, readPhlixAppContext } from './tizenBridge';
import { installRemoteManager } from './remote/RemoteManager';
import { installGamepadBridge } from './remote/gamepadBridge';
import { resolveHubRelayConfig, openHubRelayConnection, closeHubRelayConnection, insecureRelayHatchEnabled } from './api/hubRelay';
import type { HubRelayVisibilitySource } from './api/hubRelay';
import { createPlatformVisibilitySource } from './appState';
import type { PlatformVisibility } from './appState';
import { useRequestsStore } from './api/useRequestsStore';
import { RELAY_PATH_KEY, RELAY_PORT_KEY } from './endpointOverrides';
import { installRuntimeFailureCapture, recordRuntimeFailure, recordDiagnosticsFailure, readRuntimeFailures, describeThrown, formatRuntimeFailureLine } from './runtimeDiagnostics';
import { createGuardedStorage, inMemoryStorage as inMemoryStorageShared, SERVER_URL_KEY } from './guardedStorage';
import { installMediaActivityProbe } from './mediaActivity';
import { applyTvMotionClass } from './tvMotion';
import { useSyncPlayStore } from './stores/useSyncPlayStore';
import { useTrackPreferenceStore } from './stores/useTrackPreferenceStore';
import { useMusicStore } from './stores/useMusicStore';
import { applySyncPlaySocketHint } from './syncplaySocketHint';
import { wirePendingPlayMediaDispatcher } from './syncplayDispatch';
import { buildTelemetryDeps, getConsent, rebindTelemetry, startTelemetry, stopTelemetry } from './telemetry';
import SpatialNavHost from './SpatialNavHost.vue';
import ActionToastOverlay from './components/ActionToastOverlay.vue';
import QuickConnectPanel from './quickconnect/QuickConnectPanel.vue';
import TelemetryConsent from './components/TelemetryConsent.vue';
import ScreenSaverOverlay from './components/ScreenSaverOverlay.vue';
import ExitConfirmOverlay from './components/ExitConfirmOverlay.vue';
import PlaybackMenuOverlay from './components/PlaybackMenuOverlay.vue';

/**
 * S517 T-10 — the admin console is a DEFAULT-OFF build flag. A TV should not
 * ship (or reach) an admin console: any value other than '1' (including unset)
 * omits BOTH the `buildAdminRoutes()` spread from {@link buildExtraRoutes} AND
 * the `admin` entry from {@link buildMenu}, so the route table has no admin at
 * all — `/app/admin/*` is unreachable on TV.
 * Honest scope (survey-c ruling + measured at this commit, no overclaim): the
 * admin PAGES were always lazy separate chunks (never boot-parsed), and the one
 * always-parsed admin cost — the merged `@phlix/ui` `style.css` design system
 * (~447 KB at the current pin; the widget's single committed entry CSS measures
 * ~482 KB) — is NOT reducible client-side. The flag DOES drop the admin-layout
 * chunk from the .wgt (measured here); it does NOT drop the page chunks,
 * because `@phlix/ui`'s shell statically imports its admin registry for label
 * lookup, keeping those lazy-import closures alive in the graph for Rollup.
 * Full admin-bundle exclusion is therefore an `@phlix/ui` matter, not a claim
 * of this gate — and the CSS-split half is NOT an open cross-repo follow-up:
 * it was tried upstream and REJECTED (ui CHANGELOG UI-3.3 — splitting
 * `admin.css` orphaned ~248 KB into chunks nothing loads and shipped the whole
 * app unstyled; the aggregated single stylesheet is now guarded by ui's
 * `dist-css-bundle` build-output test, and W113 records the admin CSS carve
 * out — ~22.6% of `style.css` — as a known limitation). This client's posture
 * is ACCEPT-TV-COST: the merged design system rides the boot parse and stays;
 * a re-open needs a per-entry CSS opt-in seam upstream first.
 * `routeManifest.gate` is unaffected: admin tuples come from ui. Read INSIDE the builders (not at
 * module scope) so `vi.stubEnv` can re-decide per boot, mirroring how
 * `VITE_PHLIX_SERVER_URL` is read.
 */
function tvAdminEnabled(): boolean {
  return import.meta.env.VITE_PHLIX_TV_ADMIN === '1';
}

/**
 * Top-bar nav, mirroring the server web-ui. Without a supplied `menu` the shell
 * renders NO nav at all — including the admin-gated "Admin" entry — so this is
 * what makes Browse/Settings and the admin section reachable on the TV. "Admin"
 * is `requiresAdmin` — the shell would show it only for an authenticated admin
 * (`useAuthStore().isAdmin`; the admin API is gated server-side regardless) —
 * AND, since S517 T-10, omitted from the table entirely unless the default-off
 * admin build flag is on. Tizen is server-mode only (see resolveConfig), so
 * there is no hub branch.
 */
export function buildMenu(): MenuItem[] {
  const items: MenuItem[] = [
    // `libraryLinks` expands Browse into one nav link per library (fetched from
    // /api/v1/libraries), matching the per-library Browse sections.
    { id: 'browse', label: tTizen('menu.browse'), to: '/app', libraryLinks: true },
    { id: 'for-you', label: tTizen('menu.forYou'), to: '/app/recommendations' },
    { id: 'settings', label: tTizen('menu.settings'), to: '/app/settings' },
    { id: 'tv-settings', label: tTizen('menu.tvSettings'), to: '/app/tv-settings' },
    { id: 'parental-controls', label: tTizen('menu.parentalControls'), to: '/app/parental-controls' }
  ];
  if (tvAdminEnabled()) {
    items.push({ id: 'admin', label: tTizen('menu.admin'), to: '/app/admin/dashboard', requiresAdmin: true });
  }
  return items;
}

/**
 * Routes: the shared Vue admin section (`/app/admin/*`, reachable via the gated
 * "Admin" nav entry) plus the library-scan page, mirroring the server web-ui.
 * Routes carry the full `/app` prefix (the router's history base is '/').
 * S517 T-10: the admin spread is omitted entirely unless the flag is on —
 * with it off, `/app/admin/*` has NO matching route on the TV.
 * S-tizen-19 (phlix-tizen-022): the gate now governs LOADING, not just
 * registration — `buildAdminRoutes` is pulled through a dynamic
 * `import('@phlix/ui')` that only runs when the flag is on, and the
 * library-scan page is a lazy route component. Honest disclosure: the pinned
 * `@phlix/ui` barrel statically imports its admin-graph bindings itself (the
 * shell's label lookup — see the S517 note above and ACCEPT-TV-COST below), so
 * a client-side edit cannot evict every admin-adjacent chunk from the boot
 * modulepreload set; full exclusion is the upstream `/admin` subpath-export
 * matter routed separately. What this step removes is the tizen-side static
 * request for the admin route factory + scan page (dead edge when the flag is
 * off, which is the shipping default).
 */
export async function buildExtraRoutes(): Promise<RouteRecordRaw[]> {
  return [
    ...(tvAdminEnabled() ? (await import('@phlix/ui')).buildAdminRoutes() : []),
    {
      // ADMIN-ONLY (estate L-4 follow-up, mirrors server web-ui 114c9aaf).
      // /api/v1/libraries strips absolute-fs `paths` for non-admins, and the
      // scan surface is operator-facing — the vendored @phlix/ui authGuard
      // (wa() in createPhlixApp.ts) checks `to.meta?.requiresAdmin === true`:
      // a logged-in non-admin bounces to browse pre-render, an anonymous
      // visitor gets login. The marker must equal the admin section routes'
      // own meta — pinned in tests/unit/library-scan-route.test.ts.
      // S-tizen-19: component is lazy through the same barrel (flag-off TV
      // boots never fetch the scan page payload as a boot dependency).
      path: '/app/library/scan',
      name: 'library-scan',
      meta: { requiresAdmin: true },
      component: () => import('@phlix/ui').then((m) => m.LibraryScanPage)
    },
    // TIZ-S19 ruling KEPT these registered; S-tizen-006 (owner ruling "wire
    // tizen6", 2026-12-31) RETIRED the deferral: the three picker routes below
    // now HAVE an in-app entry point — the GREEN color key raises
    // PlaybackMenuOverlay on the player route (see `GREEN` in
    // src/tizenBridge.ts), and its rows push these routes with the current
    // media id. The sealed @phlix/ui panels still expose no seam (that
    // upstream ask stands, docs/ui-port-divergence.md row 8); the entry is the
    // tizen-side menu instead. They remain deep-link/consumer-ready pages
    // (pinned by RouteWireShape + main.test.ts route-table test). MusicPage is
    // an unrouted orphan.
    // TIZ-S21: picker/settings route components are lazy (dynamic import) so
    // the boot chunk no longer carries pages the first paint never renders.
    { path: '/app/chapters/:id', name: 'chapters', component: () => import('./pages/ChaptersPage.vue') },
    { path: '/app/audio-tracks/:id', name: 'audio-tracks', component: () => import('./pages/AudioTracksPage.vue') },
    // S407: the subtitle picker's consumer page (mirror of audio-tracks).
    { path: '/app/subtitle-tracks/:id', name: 'subtitle-tracks', component: () => import('./pages/SubtitleTracksPage.vue') },
    { path: '/app/recommendations', name: 'recommendations', component: () => import('./screens/RecommendationsScreen.vue') },
    // TIZ-S16: TV-own settings surface (the shared /app/settings page is ui-owned).
    { path: '/app/tv-settings', name: 'tv-settings', component: () => import('./pages/TvSettingsPage.vue') },
    { path: '/app/parental-controls', name: 'parental-controls', component: () => import('./pages/ParentalControlsPage.vue') },
  ];
}

// RAM-conscious HLS tuning for Samsung TV webviews. Each knob is stated
// against the hls.js 1.6.x DefaultConfig it overrides (measured against the
// resolved 1.6.16 dist, not the review note's premise, which mis-stated two
// of them): DRIFT NOTE (finding tizen-026, S-tizen-009) — the lock now
// resolves hls.js 1.7.5 (range ^1.7.4); the six DefaultConfig figures cited
// below were re-derived against the 1.7.5 dist (maxBufferLength 30,
// maxMaxBufferLength 600, maxBufferSize 6e7, backBufferLength Infinity,
// capLevelToPlayerSize false, enableSoftwareAES true) and NONE moved, so the
// tuning stands re-attested at 1.7.5 — re-derive at every hls.js major/minor
// bump, do not assume:
//   maxBufferLength   30  — back to the hls.js default (was 60, double it);
//                           time-forward buffer per level.
//   maxMaxBufferLength 180 — BELOW the 600 default: the hard ceiling when the
//                           player stutters and hls.js tries to grow buffers.
//   maxBufferSize     60MB — back to the default (was 100MB); the byte-side
//                           twin of maxBufferLength.
//   backBufferLength  90  — bounded, vs the Infinity default: played seconds
//                           kept resident (seek-back room) instead of all.
//   capLevelToPlayerSize true — never fetch ladders wider than the TV box.
//   enableSoftwareAES true — DRM-free AES HLS plays on weaker TV decoders.
// Net shape: nothing above default remains; the two RAM legs (180s forward
// ceiling, 90s back window) are deliberate down-default choices. Passed
// through to @phlix/ui's player via the `playerHlsConfig` field of
// `PhlixAppConfig`; the vendored player merges this object AFTER its own
// defaults, so these values win (era-cite re-stamped from the 2026-12-12
// #v1.1.0 leg with the 2026-12-16 #v1.1.1 and 2026-12-27 #v1.1.2 re-vendor legs, re-verified not copied: the built
// `dist/player.js` still threads the injected object into the Hls config
// flow at the new pin — the literal `hlsConfig: e.hlsConfig` consumer and
// the `playerHlsConfig` fallback read both survive in the built chunk, and the ui-side
// merge order (spread after defaults) is unchanged code from the #v1.0.3
// verification; original #v0.99.22→#v1.0.3 stamp 2026-11-20).
const TIZEN_HLS_CONFIG = {
  maxBufferLength: 30,
  maxMaxBufferLength: 180,
  maxBufferSize: 60 * 1000 * 1000,
  backBufferLength: 90,
  capLevelToPlayerSize: true,
  enableSoftwareAES: true
};

// SERVER_URL_KEY is imported from './guardedStorage' (phlix-tizen-052): one home
// for the key literal, shared with the quick-connect pairing mirror writer.
const HUB_URL_KEY = 'phlix.hubUrl';
const HUB_SERVER_ID_KEY = 'phlix.hubServerId';
const HUB_ACCESS_TOKEN_KEY = 'phlix.hubAccessToken';

/**
 * The minimal storage surface boot()'s row helpers depend on. The guarded
 * module returns a full DOM `Storage` (a superset of this contract), so every
 * consumer sees a trusted, always-present object instead of a nullable one it
 * must re-guard at each call (Law 2: parse at the boundary, trust internally).
 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * S-tizen-22 (phlix-tizen-094): storage guarding lives in ONE module —
 * './guardedStorage'. These two names remain exported here as thin delegates
 * so boot's callers and the established pins keep resolving through the same
 * single implementation.
 *
 * T-09: resolve the boot storage exactly once, never throwing. A `SecurityError`
 * from the `localStorage` getter or a quota failure on the write probe degrades
 * to the in-memory fallback instead of rejecting `boot()` into a blank screen.
 */
export function inMemoryStorage(): Storage {
  return inMemoryStorageShared();
}

export function probeStorage(): Storage {
  return createGuardedStorage();
}

/**
 * M-TIZEN-37 (review tizen__secnet MINOR-3): logout reconciliation at boot.
 *
 * The sealed ui auth store clears EXACTLY its own three rows on logout
 * (`access_token`, `refresh_token`, `user` — LocalStorageTokenStore.clear(),
 * key constants not exported at this pin, so the literals are pinned here by
 * the boot test). Host-owned phlix.* rows therefore OUTLIVE the session — the
 * one that matters is the CREDENTIAL row `phlix.hubAccessToken` (a hub bearer
 * JWT the hub-relay dials send): a TV left signed out must not keep holding a
 * live hub credential. Connection PREFERENCES (`phlix.serverUrl`,
 * `phlix.hubUrl`, `phlix.hubServerId`, history, idle/motion overrides) are
 * deliberately KEPT — re-pairing convenience is their purpose and none is a
 * secret. Written as a boot-time reconciliation (not a logout hook) because
 * logout happens inside the sealed bundle: no seam to intercept, but every
 * post-logout launch passes HERE. S-tizen-03 (phlix-tizen-009) added the
 * IN-SESSION leg: the boot() identity watch calls this the moment the sealed
 * bundle's auth state flips to signed-out, so an orphaned hub credential no
 * longer survives until the next launch either — the boot-time pass stays as
 * the first line of defense (it covers clears this watch cannot see: external
 * storage edits, crash-then-relaunch). At this commit the hub-mode writer of the
 * row is future work (hubRelay's provider reads it; nothing writes it yet) —
 * the reconciliation stands so that when it lands, an orphaned JWT can never
 * outlive the ui session it was minted beside. RE-KEE NOTE for that future
 * lane: if a hub-mode session ever stores its OWN session token in this slot
 * WITHOUT a ui `access_token` row, the liveness anchor here is wrong for that
 * mode and must key on that session's real signal — do not let a companion-
 * credential wipe orphan the session itself.
 *
 * M-TIZEN-24 (tizen__exploiter m3) is the SAME law seen by a second persona —
 * the two reviews independently reported these three orphaned rows. The
 * exploit scenario it named ("the next person on a shared TV keeps a
 * relay-capable JWT") is exactly what this reconciliation removes; its two
 * preference rows (`phlix.hubUrl`, `phlix.hubServerId`) stay KEPT by the
 * documented decision above, not by oversight.
 */
export function reconcileHostCredentialRows(storage: StorageLike): boolean {
  const sessionAlive = (storage.getItem('access_token') ?? '') !== '';
  if (sessionAlive) return false;
  if ((storage.getItem(HUB_ACCESS_TOKEN_KEY) ?? '') === '') return false;
  storage.removeItem(HUB_ACCESS_TOKEN_KEY);
  return true;
}

/** Anchor row: epoch-ms of the last boot. Written on EVERY boot, read first. */
export const LAST_ACTIVE_AT_KEY = 'phlix.lastActiveAt';
/** Idle age past which a boot signs the TV out. Blunt belt number: 30 days. */
export const IDLE_REAUTH_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * S-tizen-38 (phlix-tizen-048): the shared-TV belt — an idle-session age cap.
 *
 * THE RISK: token custody in localStorage is an owner-ratified decision (the
 * finding re-acknowledges D6c, it does not re-litigate it), but the bearer has
 * no client-side TTL: a TV that once signed in stays signed in forever, so on
 * the shared devices the finding names (dorm common rooms, family TV, pub or
 * rental sets) the next person's session is the previous person's account. The
 * sealed bundle owns the sign-in UI, so the wrapper cannot PROMPT — but it can
 * refuse to hand the bundle an over-idle session at all: the rows are cleared
 * before createPhlixApp hydrates anything, and the connect/login surface
 * appears as the natural consequence (a forced re-auth with no new UI).
 *
 * THE MECHANISM: every boot re-stamps `phlix.lastActiveAt` — the launch IS the
 * interaction signal the wrapper can observe — and a boot that finds the stamp
 * older than IDLE_REAUTH_MAX_AGE_MS clears the full custody set: the sealed
 * store's own three rows (`access_token`, `refresh_token`, `user`, the literal
 * trio M-TIZEN-37 pins to LocalStorageTokenStore.clear()) PLUS the host
 * credential `phlix.hubAccessToken` (the wrapper-owned relay JWT — leaving it
 * behind would recreate exactly the orphan-credential state S-tizen-03
 * reconciles). Connection PREFERENCES (`phlix.serverUrl`, `phlix.hubUrl`,
 * `phlix.hubServerId`, `phlix.deviceId`) are KEPT under the same documented
 * M-TIZEN-37 law: re-pairing convenience is their purpose; none is a secret.
 *
 * HONEST SCOPE: the cap measures time since the LAST BOOT, not since the last
 * button press — a TV left powered-on keeps its session (the person is
 * present), and the belt targets the powered-off/forgotten install, the case
 * where custody actually rots. The mid-session leg of the same defense is the
 * identity watch shipped with S-tizen-03; stamping on in-bundle activity would
 * need a seam that does not exist. A 30-day cap never touches a weekly user
 * and kills a forgotten TV within a month.
 *
 * ROLLOUT / DAMAGE POSTURE:
 *  - Missing, empty, or non-numeric stamp → NOT expired: keep the session and
 *    re-stamp. Pre-belt installs cannot know their idle age, and the belt must
 *    not sign out live sessions on upgrade day — the cap starts measuring at
 *    the first belt-aware boot. (Clock-skew safe by the same arithmetic: a
 *    future stamp yields now - last <= 0, never over the cap.)
 *  - Boundary: age must EXCEED the cap to clear (strict `>`); exactly-cap keeps.
 *  - Disclosure: one console.warn on the clearing path — a deliberate sign-out
 *    is exactly the event the estate's error-visibility law refuses to leave
 *    silent; support needs the TV to say why it forgot the account.
 *
 * Returns true when this boot cleared an over-idle session.
 */
export function enforceIdleSessionCap(
  storage: StorageLike,
  now: number = Date.now(),
  maxAgeMs: number = IDLE_REAUTH_MAX_AGE_MS,
): boolean {
  const raw = storage.getItem(LAST_ACTIVE_AT_KEY);
  const last = raw ? Number(raw) : NaN;
  const expired = Number.isFinite(last) && now - last > maxAgeMs;
  if (expired) {
    storage.removeItem('access_token');
    storage.removeItem('refresh_token');
    storage.removeItem('user');
    storage.removeItem(HUB_ACCESS_TOKEN_KEY);
    console.warn('[phlix] session idle past the shared-TV cap — signed out; re-authenticate to continue.');
  }
  storage.setItem(LAST_ACTIVE_AT_KEY, String(now));
  return expired;
}

/** How many PRIOR captured failures the boot-failure screen quotes. */
const BOOT_FAILURE_TAIL_COUNT = 3;

/**
 * T-09 white-screen guard: the terminal `.catch` for `boot()`. Any throw past
 * the storage probe (config resolution, app creation, mount) surfaces here as a
 * minimal readable message in the mount point instead of an unhandled rejection
 * behind a blank `#phlix-app`.
 *
 * Error-visibility brief — this screen is ALSO the surfacing point for the
 * on-device failure ring: the fatal is recorded (`boot-fatal`) and the last
 * few failures captured BEFORE it (by `./runtimeDiagnostics`) are quoted
 * underneath, so a support conversation starts from what actually died, not
 * from a blank TV. One translated recovery sentence (`boot.retryHint`) rides
 * directly under the headline — a first-day user always sees a next step — and
 * the raw diagnostic tail stays below it. The entry just written is always
 * last, so the tail drops
 * it and shows only prior context; raw `[kind] HH:MM:SS message` lines stay
 * untranslated data under one translated label (the catalog's own ja.ts
 * precedent: "developer-facing diagnostic quoted from code, translated only
 * in prose").
 */
export function renderBootFailure(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error('[phlix] Fatal boot failure:', error);
  const storage = probeStorage();
  recordRuntimeFailure({ storage, now: () => Date.now() }, { kind: 'boot-fatal', message });
  const prior = readRuntimeFailures(storage).slice(0, -1).slice(-BOOT_FAILURE_TAIL_COUNT);
  const lines = [tTizen('boot.failedStart', { message }), tTizen('boot.retryHint')];
  if (prior.length > 0) {
    lines.push(tTizen('boot.recentFailures'));
    for (const failure of prior) lines.push(formatRuntimeFailureLine(failure));
  }
  const text = lines.join('\n');
  try {
    const host = document.getElementById('phlix-app') ?? document.body;
    // The splash CSS never set white-space; textContent + pre-line keeps the
    // multi-line diagnostic readable instead of collapsed onto one line.
    host.style.whiteSpace = 'pre-line';
    host.textContent = text;
  } catch {
    // The DOM itself is unavailable — there is nothing left to render into.
  }
}


/**
 * S298 — wire the hub-relay `pending_command` consumer at boot.
 *
 * "Alexa, play X" lands on the hub's SyncPlay relay (`wss://<hub>:8804` — the
 * bearer dial is TLS-mandatory since M-TIZEN-06; a plaintext hub base without
 * the dev hatch is refused at connect), which
 * matches an authenticated (hub user, server) socket — NOT a SyncPlay room.
 * The consumer socket therefore opens WHENEVER the app is open with a hub
 * context, independently of any watch-together session (the old store socket
 * only opened inside an explicit room join). The hub context — hub URL, the
 * hub's server UUID, and the hub access JWT — is resolved from the persisted /
 * build-time slots the app already uses for its server URL; without one
 * nothing opens (the honest "no open app" state, mirroring the roku client's
 * direct-mode behavior).
 *
 * The store is the consumer surface: `applyPendingPlayMedia` adopts each
 * delivered frame into `pendingPlayMedia` (+ the `currentMediaId` carry) and
 * `wirePendingPlayMediaDispatcher` is the load-a-new-title path that resolves
 * the bare media id through the app's real ApiClient and drives the shared
 * @phlix/ui player.
 */
/**
 * M-TIZEN-12 r2 — resolve-boundary scheme gate for the relay's server-origin
 * fallback. An `http://`-literal base must never present hub/credential
 * traffic: the boundary REFUSES it (e4d8516 idiom — refusal, never a silent
 * upgrade), the refusal is disclosed loudly once at boot, and the resolver
 * is fed `''` (precedence then treats the fallback as absent — no doomed
 * config, no relay-token mint, no dial attempt). The relay's OWN documented
 * dev hatch (`VITE_PHLIX_DEV_ALLOW_INSECURE_RELAY`, read via
 * `insecureRelayHatchEnabled()`) threads through so the existing
 * hatch-on dev flow (dial over ws:// + per-attempt disclosure) is untouched.
 * An EXPLICIT persisted/env `phlix.hubUrl` slot is deliberately NOT gated
 * here: demoting a configured origin would silently repoint the relay at a
 * DIFFERENT host — the M-TIZEN-06 dial-side refusal at `buildHubRelayUrl`
 * (untouched) stays that slot's honest edge.
 */
function credentialRelayFallback(apiBase: string): string {
  try {
    return resolveCredentialBase({ serverUrl: apiBase }, insecureRelayHatchEnabled());
  } catch (e) {
    if (e instanceof CredentialTransportInsecureError) {
      console.error(`[phlix] ${e.message}`);
      return '';
    }
    throw e; // no other throw path exists in resolveCredentialBase; fail loud if one appears
  }
}

/**
 * Wire the hub-relay pending_command consumer for ONE server base.
 *
 * S-tizen-03 (phlix-tizen-003): returns a teardown — dispatcher unwire plus
 * relay socket close. The wiring freezes `apiBase` into the resolve inputs and
 * the media-resolution client, so boot keeps this handle and MUST run it before
 * rewiring whenever the base changes (Connect re-point) or the signed-in person
 * leaves; a stale wiring otherwise keeps serving the abandoned base.
 */
function wireHubRelayConsumer(
  pinia: Pinia,
  apiBase: string,
  storage: Storage,
  deviceHeaders: Record<string, string>,
  // S-tizen-029 (finding tizen-039) — the boot-scoped platform lifecycle
  // source (DOM visibility + Tizen AppStateListener folded into the ONE
  // visibility vocabulary). Threaded into the relay config so the S510 wait
  // and the phlix-tizen-012 standby watch wake from the platform edge too;
  // off-platform this is the plain `document` — the pre-cure default, by
  // identity.
  visibilitySource: HubRelayVisibilitySource | null,
): () => void {
  const hubRelay = resolveHubRelayConfig({
    serverUrl: credentialRelayFallback(apiBase),
    // M-TIZEN-07 — the persisted hub slot rides the same storage-boundary
    // gate as the server slot: a non-http(s) absolute scheme resolves to
    // UNSET (the resolver's own precedence then falls to env → server
    // origin, exactly as for an absent slot). Composition, not replacement:
    // the M-TIZEN-06 TLS law in api/hubRelay.ts (bearer dial refuses
    // plaintext) is untouched and still applies to whatever base survives.
    hubUrl: sanitizeServerAddress(storage.getItem(HUB_URL_KEY)),
    serverId: storage.getItem(HUB_SERVER_ID_KEY),
    envHubUrl: import.meta.env.VITE_PHLIX_HUB_URL ?? null,
    envHubServerId: import.meta.env.VITE_PHLIX_HUB_SERVER_ID ?? null,
    // M-TIZEN-07 — raw operator rows; resolveHubRelayConfig validates them at
    // the boundary (invalid → the :8804 / `/syncplay` defaults stand).
    relayPort: storage.getItem(RELAY_PORT_KEY),
    relayPath: storage.getItem(RELAY_PATH_KEY),
    accessTokenProvider: () => storage.getItem(HUB_ACCESS_TOKEN_KEY),
  });
  if (!hubRelay) return () => {};

  const syncPlay = useSyncPlayStore(pinia);
  const toast = useToastStore(pinia);
  // S510 — the hub-relay ladder can exhaust while the TV is backgrounded. The
  // module then sleeps (no hammering) and surfaces the transient 'waiting-visible'
  // status; we reflect that as a SINGLE auto-dismissing, non-modal notice and drop
  // it the moment the socket recovers to any live state. Never a modal.
  let hubPausedNoticeId: number | null = null;
  openHubRelayConnection({
    ...hubRelay,
    // S-tizen-029 (finding tizen-039): the boot-scoped platform lifecycle
    // source replaces the module's document-only default — the S510 wait and
    // the phlix-tizen-012 standby watch now wake off `tizen.application`
    // pause/resume too, not just DOM visibilitychange. Off-platform the value
    // IS the plain document (or null), so the pre-cure shape survives by
    // identity; the relay's own resolve-arms (`visibilitySource !== undefined`
    // wins) treat an explicit null exactly like its documented opt-out.
    visibilitySource,
    onPendingCommand: (command) => syncPlay.applyPendingPlayMedia(command),
    onStatusChange: (status) => {
      if (status === 'waiting-visible') {
        if (hubPausedNoticeId === null) {
          hubPausedNoticeId = toast.warning(tTizen('hub.pausedNotice'), {
            duration: 6000,
          });
        }
        return;
      }
      if (hubPausedNoticeId !== null) {
        toast.dismiss(hubPausedNoticeId);
        hubPausedNoticeId = null;
      }
    },
  });

  /**
   * Device-class custody law (estate cookie-auth design, COOKIE-DESIGN
   * §2.1/§4.6, owner ruling D6c, 2026-11-05): `LocalStorageTokenStore` bearer
   * custody here is BY DESIGN, not a stopgap — a cross-origin TV web app is
   * never a cookie-credentialed party (SameSite=Lax is never sent to it), so
   * the stored bearer plus the `Authorization` header is the permanent carrier
   * for every device-class client, `phlix.hubAccessToken` included. README
   * "Token custody" states the same law for docs readers.
   *
   * S-tizen-22 (phlix-tizen-025): the store is BACKED by the boot-probed
   * storage — the same guarded surface every host row, server-url, and
   * history read/write already uses. A webview that fails the probe (privacy
   * mode, quota) therefore relocates token custody to the session shim too,
   * instead of the store independently touching a hostile `localStorage`.
   * The store's own CU-078 never-throw self-degrade stays as defense-in-depth;
   * the point of threading the probe is ONE storage identity per boot.
   */
  const client = new ApiClient({
    baseUrl: apiBase,
    tokenStore: new LocalStorageTokenStore(storage),
    headers: deviceHeaders,
  });
  const dispatcherUnwire = wirePendingPlayMediaDispatcher(syncPlay, {
    player: usePlayerStore(pinia),
    // S-tizen-037 (finding tizen-056): pre-cure this swallowed EVERY failure
    // into `null`, so a deleted title (404), a lost permission (401/403), a
    // dead network (no answer) and a broken server (5xx) were one
    // indistinguishable "unresolvable" with zero telemetry to separate them.
    // The throw now PROPAGATES — `syncplayDispatch.ts` reads the answered
    // `status` structurally at the boundary and hands the refusal its class
    // below. A 2xx with no item stays an honest `null` (answered, itemless —
    // the dispatcher files it under `missing`).
    resolveMedia: async ({ mediaId }) => {
      const response = await client.get<{ item: MediaItem }>(`/api/v1/media/${encodeURIComponent(mediaId)}`);
      return response.item ?? null;
    },
    // phlix-tizen-058 — the refusal now HAS a user surface: the same S510
    // notice lane one tick below (the UI toast store — app-level messages ride
    // it by documented doctrine; the D-pad `useActionToastStore` echo lane
    // must not). One auto-dismissing, non-modal warning per failed
    // "play X NOW" command, naming the title the voice asked for. The slot
    // itself stays filled for the bounded pick-up window and is drained
    // silently on expiry (`PENDING_PLAY_SLOT_TTL_MS`, syncplayDispatch.ts) —
    // this notice is the single disclosure, never a second one on expiry.
    // S-tizen-037: the USER copy stays the one calm notice (058's law), but
    // the on-device diagnostics ring now records the failure CLASS plus the
    // raw cause, so support can tell "title gone" from "TV offline" from
    // "session lost" without reproducing anything (same S-tizen-51 doctrine
    // as the music-store lanes: translated headline on screen, classified
    // cause on disk).
    onUnresolved: ({ title }, failure) => {
      recordDiagnosticsFailure({
        kind: 'error',
        message: `${failure.cause ?? 'media answer carried no item'} (hub.resolve.${failure.verdict}: ${title})`,
      });
      toast.warning(tTizen('hub.unresolvedNotice', { title }), {
        duration: 6000,
      });
    },
    // tizen-038: the TIZ-17 skew guard consumed a too-old "play X" command in
    // silence — the seam existed, no host passed it, so the remote user's dead
    // keypress produced zero feedback. Same S510 notice lane as the refusal
    // above: one auto-dismissing, non-modal warning naming the title. Unlike
    // the phlix-tizen-058 expiry drain (silent by design — its notice already
    // fired at refusal time), this IS the command's only disclosure: a stale
    // frame is consumed without ever reaching onUnresolved.
    onStale: ({ title }) => {
      toast.warning(tTizen('hub.staleNotice', { title }), {
        duration: 6000,
      });
    },
  });

  let torn = false;
  return () => {
    if (torn) return;
    torn = true;
    dispatcherUnwire();
    // The relay socket is module-level shared state: closing it through the
    // hubRelay API (not just dropping the closures) is what stops the old
    // base's reconnect ladder from re-dialing behind the next wiring's back.
    closeHubRelayConnection();
  };
}

/**
 * S-tizen-48 (phlix-tizen-059) — boot-failure teardown list.
 *
 * Before this, every hook boot installed (media observer, Tizen bridge,
 * gamepad rAF poll, hub-relay consumer, identity watch) had its returned
 * teardown discarded at the call site. A HEALTHY boot is fine — the app
 * lives for the widget session and the hooks are the app's. But an ABORTED
 * boot (any throw landing on `void boot().catch(renderBootFailure)`) left
 * them armed behind the failure screen: the gamepad bridge keeps polling
 * `navigator.getGamepads()` on requestAnimationFrame forever, the relay
 * socket keeps its reconnect ladder, the watcher keeps firing — a pure
 * battery/thermal tax on a dead renderer with no surface to stop it from.
 *
 * Shape: the single-aggregate-release idiom the tizenBridge voice bridge
 * already demonstrates (one closure fanning out to every installed release),
 * generalized to the whole boot list:
 * `bootInto` installs everything through a LIST it is handed; this wrapper
 * owns the list's life. Success retires it unconsumed (the hooks stay
 * live — no healthy boot tears anything down); failure drains it LIFO
 * (last installed, first released) before rethrowing the ORIGINAL fatal,
 * swallowing per-teardown errors so a broken release can never mask the
 * boot failure it is cleaning up after. Every entry is idempotent by
 * construction: the installers return single-shot closures (gamepad
 * release self-deregisters, media restores its global once, the relay
 * teardown carries its `torn` flag, Vue watch stops are no-ops on the
 * second call), so draining a wiring that the identity watch already
 * rewired or re-installs that returned the shared release stay safe.
 *
 * The diagnostics capture surface (installRuntimeFailureCapture) is
 * deliberately NOT on the list: it opens no polling loop — two window
 * listeners — and an aborted boot's ring is the evidence trail; it must
 * stay armed to record the failures that follow the abort (support export
 * + next-launch quote at renderBootFailure). Disposing it on abort would
 * delete the very telemetry this finding's fix is about.
 */
export async function boot(fetchImpl?: typeof fetch): Promise<void> {
  const bootTeardowns: Array<() => void> = [];
  try {
    // Called without await-in-between so the synchronous boot prefix (probe,
    // reconcile, media install) still runs synchronously through this export,
    // exactly as the pre-S-tizen-48 body did.
    await bootInto(bootTeardowns, fetchImpl);
    // Healthy exit: retire the RECORD, not the hooks — the live app owns
    // them now (dropping the closures lets nothing else release them either).
    bootTeardowns.length = 0;
  } catch (fatal) {
    // Aborted exit: release in reverse install order so dependers go before
    // their dependencies (identity watch before the relay wiring it rewires).
    for (let i = bootTeardowns.length - 1; i >= 0; i--) {
      try {
        bootTeardowns[i]?.();
      } catch {
        // A release that throws is collateral noise, never the cause: the
        // rethrown `fatal` below stays the surfaced boot failure.
      }
    }
    bootTeardowns.length = 0;
    throw fatal;
  }
}

async function bootInto(
  bootTeardowns: Array<() => void>,
  fetchImpl?: typeof fetch,
): Promise<void> {
  const storage = probeStorage();

  // M-TIZEN-37: drop a host-owned hub credential that outlived its ui session
  // (the sealed logout clears only its own three rows). Runs BEFORE the
  // hub-relay wiring reads the slot, so a signed-out boot never dials with a
  // stale hub JWT. Reconcile, not clear-everything: prefs are user state.
  reconcileHostCredentialRows(storage);

  // S-tizen-38 (phlix-tizen-048): the shared-TV belt — an over-idle session
  // (last boot older than IDLE_REAUTH_MAX_AGE_MS) is cleared HERE, before the
  // sealed bundle can hydrate it, and the age anchor re-stamps every launch.
  // Order vs reconcile above is immaterial: the cap clears `phlix.hubAccessToken`
  // itself, so a cap-cleared session leaves no orphan for the next boot.
  enforceIdleSessionCap(storage);

  // Error-visibility brief — window-level uncaught-error + unhandled-rejection
  // capture is installed FIRST, before anything else can throw, and persists to
  // the same bounded-localStorage idiom as the S529 address history. Zero
  // network, zero request sites (routeManifest scan unchanged); a healthy boot
  // writes NOTHING (pin-tested). renderBootFailure is the surfacing leg.
  // S-tizen-48 keeps this OUT of the boot teardown list on purpose: it is
  // listeners, not a loop, and the aborted boot's ring is the evidence trail —
  // the capture must stay armed to record what fails AFTER the abort. See the
  // boot() wrapper docblock.
  const diagnostics = installRuntimeFailureCapture({ storage });

  // S-tizen-018 (finding tizen-054): the RemoteManager singleton is installed
  // HERE, explicitly, not at module-eval of remote/RemoteManager.ts. This is
  // the ordering law the field docblock in that file states: the `document`
  // keydown listener must exist BEFORE @phlix/ui mounts the player (which
  // happens far below), so the bubble-phase suppressPropagation hook can stop
  // the player's later listener. Idempotent — the bridge and the overlay apps
  // call the same install.
  installRemoteManager();

  // M-TIZEN-30: observe sealed-bundle MUSIC playback before any ui chunk can
  // create an Audio element (lazy route chunks load long after boot — this is
  // still strictly first). Observer-only; see src/mediaActivity.ts.
  // S-tizen-48: the returned release is LISTED, not dropped — an aborted boot
  // restores the pre-boot Audio constructor through it.
  bootTeardowns.push(installMediaActivityProbe());

  // M-TIZEN-35: TV-era motion posture (default lite — backdrop blur off;
  // localStorage phlix.tvMotion='full' opts back in). Class-only, zero
  // network, zero request sites; see src/tvMotion.ts for the why.
  applyTvMotionClass(storage, document.body);

  const serverUrl = storage.getItem(SERVER_URL_KEY);
  const envUrl = import.meta.env.VITE_PHLIX_SERVER_URL ?? null;
  const deviceId = resolveDeviceId(storage);

  const { app, apiBase } = resolveAppConfig({ serverUrl, envUrl });

  // Review M11 — point the sealed @phlix/ui bundle's room socket at THIS
  // server (its legacy fallback derives from `window.location`, which on a
  // widget is the package root, never the LAN base). Seed at boot; a first-
  // run empty base clears the hint (legacy stands until a server exists).
  applySyncPlaySocketHint(apiBase || null);

  // ONE locale truth for the whole client (explicit → VITE_PHLIX_LOCALE →
  // navigator.language → 'en'): pinned for the own-strings catalog AND passed
  // as the ui-seam override map below, so the two catalogs can never disagree.
  const locale = resolveLocale();
  setTizenLocale(locale);

  // S-tizen-49 (phlix-tizen-060) — the catalog fetch is STARTED here, not at
  // the seam below: the dynamic-chunk load for a non-English locale now runs
  // CONCURRENT with the boot probe and the rest of the boot path, so its cost
  // overlaps the critical path instead of serializing behind it. It is still
  // awaited where consumed (the `messages` seam), and messagesForLocale falls
  // back to the English floor on any chunk failure, so this never rejects.
  const localeMessages = messagesForLocale(locale);

  // S515 AD-3 — classify a SET-but-UNREACHABLE base (the connect-gate alone
  // only catches the EMPTY one). Skipped for an empty base, so first-run
  // behavior is byte-identical; probeBootBase never rejects.
  // S-tizen-49 (phlix-tizen-060) — the verdict is KICKED, not awaited: a cold
  // start no longer queues a ≤6 s health probe ahead of the mount. The shell
  // paints optimistically while the probe runs; the verdict is collected at
  // the tail of bootInto, where it may still steer the route (deferred steer).
  const probePromise = probeBootBase(apiBase, fetchImpl);

  const deviceHeaders = buildPhlixHeaders({
    deviceId,
    // S-tizen-027 (phlix-tizen-068): the brand string flows from the tizen
    // catalog — the same key quickConnect.eyebrow DISPLAYS — so a dev chrome
    // reword is a one-line edit in src/i18n/tizen/locales/en.ts (whose
    // byte-identity pin in tizenI18n.test.ts rotates with it), not a hunt
    // through code. The EN key specifically: docs/i18n.md "What is
    // deliberately NOT in the catalog → Wire identity" keeps the server-facing
    // deviceName byte-identical English on every locale (main.test.ts pins it).
    deviceName: TIZEN_EN.quickConnect.eyebrow,
    deviceType: 'samsung-tizen'
  });

  // S-tizen-03 (phlix-tizen-003) — the hub-relay wiring is BASE-FROZEN: the
  // resolve inputs and the media-resolution client capture one apiBase. These
  // hold the live wiring so a base change (Connect re-point) or an identity
  // change can retire it and re-wire; relayPinia stays null until the mounted
  // app exposes its store root, and until then rewire is a no-op (an early
  // callback has no wiring to tear down and the boot wiring below still lands).
  let relayBase = apiBase;
  let relayTeardown: (() => void) | null = null;
  let relayPinia: Pinia | null = null;
  // S-tizen-029 (finding tizen-039) — the boot-scoped platform visibility
  // source, created ONCE at the boot tail beside the wiring that consumes it;
  // the rewire lane re-uses the SAME source, so one AppStateListener
  // registration lives for the whole boot (the release rides bootTeardowns,
  // never the per-wiring teardown).
  let platformVisibility: PlatformVisibility | null = null;
  function rewireRelayConsumer(): void {
    relayTeardown?.();
    relayTeardown =
      relayPinia && platformVisibility
        ? wireHubRelayConsumer(relayPinia, relayBase, storage, deviceHeaders, platformVisibility.source)
        : null;
  }

  // S-tizen-002 (tizen-002 High) — the requests-store coalescing key is
  // partitioned by the SERVER-BASE GENERATION the host announces (review
  // phlix-tizen-056 landed the mechanism in S-tizen-45, but main.ts never
  // announced one, so on the live path a join after a Connect re-point kept
  // sharing the pre-switch server's in-flight fetch — the hole the store
  // docblock promises closed). Announce an opaque `base#epoch` stamp: the
  // epoch bumps ONLY on an actual base change, so a repeated same-base
  // callback stays identity (the store's documented law — announcing an
  // unchanged base is not a reset), while an A→B→A return re-partitions
  // instead of rejoining the retired A epoch's in-flight fetch. Boot seeds
  // the persisted base; an empty base leaves the unbound null default
  // untouched. Same connection-change family as the S-tizen-03 relay
  // rewire above.
  let requestsBase: string | null = null;
  let requestsEpoch = 0;
  function announceRequestsBase(address: string | null): void {
    if (address === requestsBase) return; // identity — not a reset
    requestsBase = address;
    useRequestsStore().setServerBaseGeneration(
      address === null ? null : `${address}#${++requestsEpoch}`,
    );
  }
  announceRequestsBase(apiBase || null);

  // S-tizen-49 — a connection settled by the user (or @phlix/ui) during the
  // probe window is a decision made WITH the screen in front of them; the
  // deferred advisory steer below is cancelled by it. Stays advisory-to-
  // nothing (the law the pre-mount guard always honored): never a jail.
  let userSettledConnection = false;

  const application = createPhlixApp({
    app,
    apiBase,
    deviceHeaders,
    defaultTv: true,
    defaultTheme: 'nocturne',
    branding: { wordmark: 'Phlix' },
    // The TV ships with no server baked in. When `apiBase` is empty (nothing
    // persisted/seeded yet) @phlix/ui routes to its first-run Connect screen
    // instead of showing a login form aimed at nothing. Mirror the chosen URL
    // back into storage so resolveAppConfig re-seeds it on the next launch —
    // guarded because a quota/SecurityError here must not reject out of a
    // callback @phlix/ui invokes mid-interaction (T-09).
    requireConnection: true,
    onConnectionChange: (url) => {
      // S-tizen-49 — any commit/clear landing here settles the connection:
      // it supersedes the deferred probe steer (see userSettledConnection).
      userSettledConnection = true;
      try {
        if (url) {
          // M-TIZEN-07 — storage-boundary scheme allow-list: an absolute
          // non-http(s) address (javascript:, data:, file:, raw ws:…) is
          // REFUSED here, so it can never be persisted and trusted by the next
          // boot. The honest outcome for the user: this run stays as @phlix/ui
          // made it, but the poison is not remembered — the next launch
          // re-seeds the Connect screen. Blanks clear the slot (as before); a
          // refused scheme leaves the PREVIOUS (clean) value intact — refusing
          // a bad write is never a reason to destroy good state.
          const address = sanitizeServerAddress(url);
          if (address === null) {
            console.warn(
              `[phlix] Refused to persist server address with a non-http(s) scheme: ${url}`,
            );
            return;
          }
          // Review M11 — a server switch MUST move the bundle's socket with
          // it; the hint re-derives from the newly chosen (sanitized) base,
          // never from the raw callback string. BEFORE the persist: @phlix/ui
          // drives the session from the in-memory value, so the hint must
          // match it even when storage writes throw (the next boot re-seeds
          // from durable storage anyway).
          applySyncPlaySocketHint(address);
          // S-tizen-002 — the requests-store partition moves with the
          // session: announced BEFORE the persist, on the same in-memory-
          // first law as the socket hint above — a storage failure must not
          // leave a post-switch join sharing the pre-switch server's
          // in-flight fetch for the rest of the run.
          announceRequestsBase(address);
          storage.setItem(SERVER_URL_KEY, address);
          // S529 / AD-24 — record the address in the bounded history that seeds
          // the first-run connect suggestions (privilege-honest: this is the
          // data source that replaces a blind subnet sweep — see resolveConfig).
          // Its own gate (M-TIZEN-07) re-checks — one edge, single-source law.
          pushAddressHistory(storage, address);
          // S-tizen-03: a different base MUST retire the boot-frozen relay
          // wiring — socket, bearer provider and pending-media resolver would
          // otherwise keep serving the abandoned server for the whole session.
          if (address !== relayBase) {
            relayBase = address;
            rewireRelayConsumer();
          }
          // S-tizen-10 (phlix-tizen-011) — the heartbeat transport is frozen to
          // whatever base it was built for, so it follows the SAME connection
          // law: a switch (or a first Connect after a boot-empty opt-in) rebinds
          // the sender onto the live base; an already-correct binding is a no-op.
          // Outside the relayBase guard on purpose — the boot-started sender is
          // annotated and self-dedupes, and a card-started sender (no base
          // claim) MUST be rebuilt here or its ticks keep hitting the old base.
          rebindTelemetry({ storage, baseUrl: address });
        } else {
        // Clearing the slot must clear the hint too — a stale wsUrl would
        // keep the bundle dialing the abandoned server.
        applySyncPlaySocketHint(null);
        // S-tizen-002 — same law for the dedup key space: with no server,
        // calls return to the unbound default partition and the retired
        // generation's entries stop accepting joins.
        announceRequestsBase(null);
        storage.removeItem(SERVER_URL_KEY);
        // S-tizen-03: with no server, nothing may keep the relay consumer alive.
        relayBase = '';
        relayTeardown?.();
        relayTeardown = null;
        // S-tizen-10 — same law for the heartbeat: with no base, no transport
        // may keep dialing the abandoned server. stopTelemetry tears the sender
        // down regardless of consent (the card re-arms a fresh opt-in itself);
        // a later Connect rebinds from the live base.
        stopTelemetry();
      }
      } catch {
        // Persistence failed; the in-memory session value still drives this run.
      }
    },
    // Review tizen__casualgamer M2 (S529/AD-24 surfacing leg) — inject the
    // scanner + address-history suggester into @phlix/ui's Connect screen:
    // the page renders a D-pad-operable "Scan" button whose rows pick a server
    // (confirmed first, known addresses always offered, guesses only when
    // probed), collapsing typed-URL entry to the fallback it should be. The
    // scan runs ONLY on the user's Scan press over bounded candidates — the
    // privilege-honest close from discovery/connectScan.ts (plain root
    // `/health` fetches inside the granted `internet` mask; zero manifest
    // sites, config.xml byte-identical).
    connectScan: createConnectScan({
      storage,
      // M-TIZEN-07 — same gate as every other persisted-address read: a
      // legacy-poisoned base is UNSET for the scan (never a candidate row,
      // never a sweep anchor), the clean one passes through trimmed.
      currentBase: () => sanitizeServerAddress(storage.getItem(SERVER_URL_KEY)),
      fetchImpl
    }),
    // Top-bar nav (incl. the admin-gated "Admin" entry) + the admin section,
    // mirroring the server web-ui. Without these the shell shows no nav at all.
    menu: buildMenu(),
    extraRoutes: await buildExtraRoutes(),
    playerHlsConfig: TIZEN_HLS_CONFIG,
    // i18n seam (config-time, @phlix/ui R6.5c): the client-resolved locale's
    // override map flows into ui's mergeMessages OVER its English defaults.
    // Seven catalogs are registered (EN static floor + ES/FR/DE/IT/PT-BR/JA
    // lazy chunks, TIZ-S21); 'en' is the EMPTY override because English IS ui's
    // default. Locale priority: explicit → VITE_PHLIX_LOCALE → navigator.language
    // → 'en' (no privileged tizen.systeminfo call — see src/i18n/index.ts).
    // S-tizen-49: awaited here, but STARTED before the probe kick above.
    messages: await localeMessages,
    // S-tizen-17 (phlix-tizen-020) — the ERROR-catalog seam. @phlix/ui keeps a
    // SECOND, independent locale choice: config.locale (types.d.ts
    // `locale?: PhlixErrorLocale`) selects one of seven complete wire-error
    // catalogs; omit/unknown ⇒ English. Until now the widget loaded its UI
    // strings for `locale` but never told ui which error catalog to render, so
    // server/hub error messages stayed English on localized builds. Rides the
    // SAME resolved locale as messages — one locale truth per boot. The unions
    // are structurally identical (SupportedLocale === PhlixErrorLocale), so the
    // value passes through with no coercion.
    locale
  });

  // Error-visibility brief — the Vue bridge. Production Vue routes component
  // render/watcher/lifecycle errors to `app.config.errorHandler`, and WITHOUT
  // one it ends in a bare invisible `console.error` — the estate's largest
  // silent-death channel, and window.onerror never sees it. The vendored
  // `@phlix/ui` sets NO handler (grep-proven against the pinned copy: zero
  // "config.errorHandler" in the bundle), so this overrides nothing; it feeds
  // the SAME ring as the window listeners. Never rethrows, never surfaces a
  // UI itself — the boot-failure screen is the surfacing point.
  application.config.errorHandler = (error: unknown, _instance: unknown, info: string) => {
    diagnostics.record({ kind: 'vue', message: `${describeThrown(error)} (${String(info)})` });
  };

  // S515 AD-3 — a SET-but-UNREACHABLE base lands the user on @phlix/ui's
  // existing D-pad-operable Connect screen instead of a live but silently-
  // failing app. S-tizen-49 (phlix-tizen-060) RETIRES the pre-mount one-shot
  // `beforeEach` intercept: with mount now optimistic, no verdict exists at
  // this point — the equivalent steer happens post-verdict at the tail of
  // bootInto, and it stays ADVISORY, never a permanent jail. The persisted
  // `phlix.serverUrl` is still LEFT INTACT for the retry. Why not pass
  // `apiBase: ''` instead: `@phlix/ui` persists its own chosen base
  // (`phlix.connection.apiBase`) and `effectiveBase()` prefers it, so an
  // empty config base would NOT fire the gate after any past Connect commit.
  application.mount('#phlix-app');

  // S-tizen-48: the bridge's aggregate release joins the list — on an aborted
  // boot the installed webapis/tizen handlers must not outlive the failure
  // screen they were registered for.
  bootTeardowns.push(installTizenBridge(application));

  // S522 AD-20 — the gamepad→synthetic-keyboard bridge (dev / manual-QA input).
  // It feeds the SAME `document` key seam RemoteManager + @phlix/ui's spatial-nav
  // already read, so it needs no other wiring and touches no key table. It
  // installs idempotently and is a silent no-op where there is no Gamepad API
  // (a real TV, and every existing test) — so boot stays byte-identical there.
  // S-tizen-48: THIS is the finding's namesake loop — the rAF poll keeps
  // burning frames forever if an abort strands the bridge un-released.
  bootTeardowns.push(installGamepadBridge());

  // The main app's pinia/router, shared with the overlay apps below and the
  // bridge. Read through the S-tizen-62 typed choke (phlix-tizen-093): the one
  // sanctioned boundary for ui's untyped globalProperties hand-off — boot's
  // steer at the tail reuses this single typed read, never a fresh raw one.
  const { pinia, router } = readPhlixAppContext(application);

  // S-tizen-022 (finding tizen-030) — navigation observer for the deferred
  // steer at the tail of this function. That steer was gated ONLY on
  // userSettledConnection, so a viewer who began navigating while the probe
  // was in flight got their route pulled out from under them when the
  // verdict landed. This pair OBSERVES and never intercepts — the S-tizen-49
  // law that the first navigation is never blocked stands: the guard returns
  // undefined and the steer stays post-verdict, owned by the replace below.
  // It records whether a navigation is in flight and the path boot LANDED
  // on, so the tail can stand down while the user is moving or has settled
  // past that landing. Both releases ride bootTeardowns (S-tizen-48): an
  // aborted boot must not leave guards registered against a dead router.
  let navigationInFlight = false;
  let bootLandedPath: string | null = null;
  bootTeardowns.push(
    router.beforeEach(() => {
      navigationInFlight = true;
    }),
    router.afterEach((to, _from, failure) => {
      // Settled means settled — confirmed OR failed: nothing is in flight
      // anymore. The landing path latches only on a CONFIRMED navigation,
      // so a refused/aborted first attempt never becomes the baseline the
      // tail compares against.
      navigationInFlight = false;
      if (!failure && bootLandedPath === null) bootLandedPath = to.fullPath;
    }),
  );

  // S298 — the hub-relay pending_command consumer, open whenever the app is
  // open (never room-join-only). No-op when no hub context is configured.
  // S-tizen-03: boot keeps the teardown handle (and the live base) so the
  // Connect re-point path and the identity watch below can retire this
  // wiring instead of leaving it frozen at the boot-time base.
  // S-tizen-029 (finding tizen-039) — the platform-native lifecycle edge is
  // registered HERE, alongside the visibility handlers it joins: boot folds
  // `tizen.application.addAppStateListener` into the ONE
  // HubRelayVisibilitySource vocabulary and feeds it to the re-sync duties
  // (the relay's S510 wait + phlix-tizen-012 standby watch through the wiring
  // below). The wrapper store's dormant twin is deliberately NOT injected —
  // the phlix-tizen-016 adjudication keeps production on the pending-media
  // seams only (see its census in tests/unit/useSyncPlayStore.test.ts).
  // Off-platform (browser dev / jsdom) the factory hands back the plain
  // document BY IDENTITY and a no-op release, so boot stays byte-identical
  // there (the registerKeys silent-no-op law). The release rides
  // bootTeardowns the moment it exists (S-tizen-48 ledger law).
  platformVisibility = createPlatformVisibilitySource();
  bootTeardowns.push(platformVisibility.release);
  relayPinia = pinia;
  relayTeardown = wireHubRelayConsumer(pinia, relayBase, storage, deviceHeaders, platformVisibility.source);
  // S-tizen-48: a LIVE-REFERENCE shim, not the raw handle — if the identity
  // watch rewires before an abort, relayTeardown points at the CURRENT
  // wiring and that is the one the drain must retire (the shim fires for a
  // later rewire too; the consumer's `torn` flag makes the replay a no-op).
  bootTeardowns.push(() => {
    relayTeardown?.();
  });

  // S-tizen-03 (phlix-tizen-009) — identity reconciliation. The sealed ui
  // bundle still owns the logout ACTION (no hook seam), but its RESULT is
  // observable: `isLoggedIn`/`user` are reactive store state, so watching the
  // identity key gives what the boot-only reconciliation could not — an
  // in-session leg. Leaving (or swapping) a person: tear the relay consumer
  // down (its token-provider closure caches a minted relay bearer for the
  // person who just left) and run M-TIZEN-37's row reconciliation NOW rather
  // than at the next launch. Any transition resets the account-caching
  // stores — track preferences (the one-shot `loaded` latch + per-title
  // slots) and the music browse state — because those rows belong to the
  // person who wrote them. Arriving: rewire, so a server paired mid-session
  // dials without a reboot (future-correct while the hub-mode writer of
  // phlix.hubAccessToken is still owed per M-TIZEN-37 — with no token row the
  // resolve returns null and this is a no-op).
  const auth = useAuthStore(pinia);
  // S-tizen-48: the watcher stop is captured and listed (it was discarded);
  // an aborted boot must not leave it replaying resets against dead state.
  const stopIdentityWatch = watch(
    () => (auth.isLoggedIn ? (auth.user?.id ?? 'session') : null),
    (next: string | null, prev: string | null) => {
      if (next === prev) return;
      const trackPreference = useTrackPreferenceStore(pinia);
      const music = useMusicStore(pinia);
      if (prev !== null) {
        relayTeardown?.();
        relayTeardown = null;
        reconcileHostCredentialRows(storage);
      }
      trackPreference.resetForIdentityChange();
      music.resetForIdentityChange();
      // S-tizen-007 (tizen-007): the dedup store is account-cached state too —
      // an in-flight coalesce started by the person who just left must not
      // still be joinable by the person who arrives. `clear()` drops every
      // entry and cancels every pending refresh timer; awaiting callers are
      // unaffected (their promises belong to the retired entry object and
      // still settle), but a NEW join can no longer land on the previous
      // person's in-flight fetch. This is the hygiene leg; the recommendations
      // key ALSO carries the account dimension at its own call site
      // (src/screens/RecommendationsScreen.vue), so the split holds even if a
      // watcher flush is deferred.
      useRequestsStore().clear();
      if (next !== null) {
        rewireRelayConsumer();
      }
    },
  );
  bootTeardowns.push(stopIdentityWatch);

  // S-tizen-032 (finding tizen-044) — LEDGER LAW for the boot tail: every
  // root app mounted below attaches live listeners (spatial engine, keypress
  // toast dismiss, self-gating polls, the screensaver tick + keydown wake),
  // so each mount's `unmount()` is pushed onto bootTeardowns the moment it
  // succeeds. A healthy boot retires the record UNCONSUMED (S-tizen-48
  // wrapper law — the live app owns the hooks); an aborted boot drains them
  // LIFO, so no overlay can outlive the failure screen it was mounted for.
  // A NEW boot mount that skips its ledger push trips the bootTeardowns
  // audit in tests/unit/main.test.ts (createApp-site count vs unmount count).
  //
  // Mount the spatial-nav host as a SECOND app sharing the main app's pinia +
  // router, so it observes the same preferences + route state. createPhlixApp
  // publishes them as untyped global properties; the S-tizen-62 choke typed
  // them ONCE above — both apps ride that single boundary.
  const spatialNavApp = createApp(SpatialNavHost).use(pinia).use(router);
  spatialNavApp.mount('#phlix-spatial-host');
  bootTeardowns.push(() => spatialNavApp.unmount());

  // RT-100 + RT-101 (w13-L4): a chapter rail, a skip-intro control and a PiP
  // surface originally shipped as root-mounted apps here (AD-16/AD-15 era).
  // All three are DELETED: the vendored Player — already the sole owner of
  // playback on this route — ships its own operable chapters panel, skip
  // controls, marker timeline (showMarkerTimeline is on by default) and PiP
  // button at the same screen regions, so the host twins could never reach
  // the remote while still polling player position through the shared ticker.
  // S501 T-04/T-06 ruled this exact shape once already (UpNext + sleep-timer).
  // The routeManifest scan now covers ZERO overlay request sites: chapters +
  // markers GETs live in the vendored bundle.

  // S516 AD-13 — mount the transient action-toast overlay as the THIRD root app sharing
  // the main app's pinia (one caption store, one slot), so every remote key and
  // D-pad landing gets its ~1 s glanceable echo. Presentational only: it never
  // takes focus (no tabindex, aria-hidden) and dismisses on the next key press.
  const actionToastApp = createApp(ActionToastOverlay).use(pinia);
  actionToastApp.mount('#phlix-action-toast-overlay');
  bootTeardowns.push(() => actionToastApp.unmount());

  // S520 AD-25 — mount the quick-connect pairing surface as a FOURTH root app
  // sharing the main app's pinia (one auth store), so it observes the SAME
  // logged-in/server state the shell does. It self-gates: it renders and polls
  // ONLY when a server base exists but no session does, retires itself the
  // instant `useAuthStore().setTokens` lands a pairing, and issues zero requests
  // while hidden. The redeemed tokens hand back through that EXISTING seam — no
  // second token store is introduced anywhere in the flow.
  const quickConnectApp = createApp(QuickConnectPanel).use(pinia);
  quickConnectApp.mount('#phlix-quick-connect');
  bootTeardowns.push(() => quickConnectApp.unmount());

  // S521 AD-27 — mount the one-time telemetry consent card as a FIFTH root app
  // sharing the main app's pinia. It self-gates on "never decided && a server is
  // set", so a decided install renders nothing. Telemetry is OFF by default: the
  // heartbeat sender is only armed here when consent was ALREADY granted on a
  // prior launch (start-when-opted-in); a fresh opt-in is armed by the card
  // itself. The bounded payload + swallow-all live entirely in ./telemetry.
  const telemetryConsentApp = createApp(TelemetryConsent).use(pinia);
  telemetryConsentApp.mount('#phlix-telemetry-consent');
  bootTeardowns.push(() => telemetryConsentApp.unmount());
  if (apiBase && getConsent(storage)) {
    // S-tizen-10: the boot base is passed as a binding ANNOTATION (the deps
    // already carry it) so rebindTelemetry recognizes this sender as live-on-
    // that-base and a Connect to the same address is a no-op.
    startTelemetry(buildTelemetryDeps({ storage, baseUrl: apiBase }), apiBase);
  }

  // S523 AD-21 — mount the idle screensaver overlay as a SIXTH root app sharing
  // the main app's pinia, so its 1 s tick reads the SAME usePlayerStore().playing
  // signal the shell does and the overlay can never engage during active
  // playback. Any key routed through the RemoteManager seam wakes it. Zero
  // privilege change: the keep-awake leg is WITHHELD (the as-shipped manifest
  // grants no privilege/display — TN-2/S503 forbids pre-adding; see
  // ./screensaver's privilege verdict), and the overlay half needs no grant.
  const screenSaverApp = createApp(ScreenSaverOverlay).use(pinia);
  screenSaverApp.mount('#phlix-screensaver');
  bootTeardowns.push(() => screenSaverApp.unmount());

  // S-tizen-003 (finding tizen-003) — mount the exit-confirmation card as a
  // SEVENTH root app sharing the main app's pinia. It renders ONLY while the
  // BACK ladder's root arm has raised it (the shared `exitConfirmPending` ref
  // in ./exitConfirm — the bridge is its single writer), so an ordinary
  // session renders nothing here. The card is the destructive-action gate:
  // the platform exit runs only on its accept voice, and a BACK while it is
  // up dismisses it through the ladder's modal-close rung. Ledger law above
  // applies: the unmount rides bootTeardowns.
  const exitConfirmApp = createApp(ExitConfirmOverlay).use(pinia);
  exitConfirmApp.mount('#phlix-exit-confirm');
  bootTeardowns.push(() => exitConfirmApp.unmount());

  // S-tizen-006 (finding tizen-006, owner ruling "wire tizen6") — mount the
  // GREEN-key playback menu as an EIGHTH root app sharing the main app's pinia
  // AND router: its three rows navigate to the picker routes the card exists
  // to make reachable, so it rides the same `.use(router)` hand-off the
  // spatial host does. It renders ONLY while the bridge's GREEN case has
  // raised it (the shared `playbackMenuPending` ref in ./playbackMenu — the
  // bridge is its single writer, live-gated on the player route + a current
  // media id), so an ordinary session renders nothing here. BACK dismisses it
  // through the ladder's modal-close rung. Ledger law above applies: the
  // unmount rides bootTeardowns.
  const playbackMenuApp = createApp(PlaybackMenuOverlay).use(pinia).use(router);
  playbackMenuApp.mount('#phlix-playback-menu');
  bootTeardowns.push(() => playbackMenuApp.unmount());

  // S-tizen-49 (phlix-tizen-060) — DEFERRED ADVISORY STEER: the boot-probe
  // verdict is collected only now, after the optimistic mount, so the ≤6 s
  // probe never delays first paint. A SET-but-UNREACHABLE base steers to
  // @phlix/ui's Connect screen with a single router.replace — the post-verdict
  // equivalent of the retired pre-mount one-shot guard. The law is unchanged:
  // an empty/reachable verdict moves nothing; a connection the user settled
  // during the probe window CANCELS the steer (they chose with the screen in
  // front of them); a failing navigation is swallowed because an advisory
  // must never sink a boot that already succeeded. The await is here (not
  // detached) so `await boot()` still means "fully settled" — probeBootBase
  // never rejects, and a boot aborted earlier never reaches this line:
  // renderBootFailure owns the screen then, and the S-tizen-48 teardown
  // drain runs untouched around it.
  //
  // S-tizen-022 (finding tizen-030) — the steer now ALSO stands down when the
  // viewer is not at rest where boot left them: a navigation still in flight
  // when the verdict lands, or a route that has already moved past boot's
  // landing path. Without this, the advisory yanked a user mid-navigation —
  // their D-pad press owned the screen, and the replace pulled the route out
  // from under them. Both signals come from the observe-only guards above;
  // an unattended boot never navigates before the verdict, so the classic
  // dead-base path still lands on Connect exactly as S-tizen-49 shipped it.
  const bootProbeVerdict = await probePromise;
  const userHasMoved =
    navigationInFlight || (bootLandedPath !== null && router.currentRoute.value.fullPath !== bootLandedPath);
  if (bootProbeVerdict === 'unreachable' && !userSettledConnection && !userHasMoved) {
    // S-tizen-62: reuses the ONE typed boundary read above (same object the
    // raw re-read returned — globalProperties are installed once per app).
    void router.replace({ name: 'connect' }).catch(() => {
      // advisory only — Connect stays one D-pad press away either way
    });
  }
}

void boot().catch(renderBootFailure);
