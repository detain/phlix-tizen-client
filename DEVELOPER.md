# Phlix Tizen — Developer Guide

This document is the developer reference for the Phlix Tizen TV application.

The Tizen client is a **thin Vue 3 consumer of `@phlix/ui`**. It does not contain any media/library/auth/player UI of its own — `@phlix/ui`'s `createPhlixApp()` renders the entire application. This repo provides only:

1. The boot glue (`src/main.ts` + `resolveConfig` / `deviceId` / `polyfills`).
2. The Tizen remote → player/router bridge (`src/tizenBridge.ts` + `src/remote/*`).
3. Spatial-navigation gating for the TV (`src/SpatialNavHost.vue`).
4. The Tizen `.wgt` manifest + packaging (`app/config.xml`, `scripts/package.js`).

It mirrors the Windows/Electron client's thin-consumer shape (`electronBridge` ↔ `tizenBridge`, `resolveConfig` ↔ `resolveConfig` — the latter pair genuinely shares one name across both clients, not a paste artifact). To change a screen, a feature, theming, or the player, edit **`phlix-ui`** — not this repo.

Pinned dependencies (source of truth: `package.json`; drift-gated by `tests/unit/docsPinConsistency.test.ts`): `@phlix/ui` `github:detain/phlix-ui#v1.1.2`, `@phlix/contracts` `github:detain/phlix-contracts#v0.5.9`, `@phlix/syncplay` `github:detain/phlix-syncplay#v0.1.11`. Peer runtime deps: Vue 3, Pinia, vue-router. Toolchain: Vite + `@vitejs/plugin-vue`, Vitest + jsdom + `@vue/test-utils`, flat ESLint, `vue-tsc`.

Historical record: [`VERIFICATION.md`](VERIFICATION.md) is the **archived** implementation
ledger from the gap-category passes — dated, kept verbatim, and not maintained against the
current tree. Treat its line-cites and counts as history; this guide, `README.md` and
`CHANGELOG.md` are the live references.

## Architecture Overview

```text
                            index.html  (repo root = Vite root)
                                  │  loads /src/main.ts
                                  ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                         src/main.ts  boot()                             │
│  1. import './polyfills'  (structuredClone first)                       │
│  2. resolveAppConfig({serverUrl, envUrl})  → { app:'server', apiBase }  │
│  3. resolveDeviceId(localStorage)          → 'tizen-…'                  │
│  4. buildPhlixHeaders({deviceType:'samsung-tizen'})  (@phlix/contracts) │
│  5. createPhlixApp({ … playerHlsConfig:TIZEN_HLS_CONFIG }) (@phlix/ui)  │
│         .mount('#phlix-app')                                            │
│  6. installTizenBridge(app)                                             │
│  7. createApp(SpatialNavHost).use(pinia).use(router)                    │
│         .mount('#phlix-spatial-host')   (2nd app, shared pinia+router)  │
└───────────────┬─────────────────────────────────────────┬───────────────┘
                │                                         │
                ▼                                         ▼
   ┌───────────────────────┐                 ┌─────────────────────────────┐
   │   @phlix/ui app       │                 │  SpatialNavHost.vue         │
   │   (#phlix-app)        │                 │  (#phlix-spatial-host)      │
   │  all browse/detail/   │                 │  useSpatialNav({ enabled }) │
   │  player/settings/auth │                 │  D-pad nav, off on player   │
   └──────────┬────────────┘                 └─────────────────────────────┘
              │ usePlayerStore / vue-router
              ▼
   ┌──────────────────────────┐   'action' events   ┌───────────────────────┐
   │   tizenBridge.ts         │ ◄────────────────── │  remote/RemoteManager │
   │  wireTizenBridge(...)    │ ◄────────────────── │  (singleton)          │
   │  PLAY/PAUSE/STOP/FF/REW/ │ ◄────────────────── │  remote/KeyMapping    │
   │  BACK/HOME/YEL           │ ◄────────────────── │  (Samsung key codes)  │
   └──────────────────────────┘                     └───────────────────────┘
```

### Why eight Vue apps?

`createPhlixApp()` installs and owns Pinia + vue-router and exposes them on
`application.config.globalProperties.$pinia` / `$router`. `main.ts` reads those
two instances and mounts SEVEN more tiny `createApp(...)` apps using the SAME
pinia (+ router where it routes), so EIGHT root apps share one state tree: the
main app on `#phlix-app`, `SpatialNavHost` (2nd) on `#phlix-spatial-host`, then
the six overlay apps — `ActionToastOverlay` (3rd), `QuickConnectPanel` (4th),
`TelemetryConsent` (5th), `ScreenSaverOverlay` (6th), `ExitConfirmOverlay`
(7th, S-tizen-003) and `PlaybackMenuOverlay` (8th, S-tizen-006 — the GREEN-key
playback menu; like the spatial host it rides `.use(router)` too, since its
rows navigate). The spatial host is
renderless (`<div style="display:none">`); its only job is to call
`useSpatialNav` with an `enabled` predicate so D-pad navigation can be turned
off on the player route. Each overlay needs its host `<div>` in `index.html`
(see `docsTestListings` arm (d) — the mount list and the div list are
machine-pinned to each other).

## Component Structure

### Entry point (`src/main.ts`)

`boot()` is an `async` function (exported for tests; invoked via `void boot()`):

1. `import './polyfills'` is the very first line so `structuredClone` exists before any `@phlix/ui` module loads.
2. Reads the persisted server URL from `localStorage['phlix.serverUrl']`, the build-time `import.meta.env.VITE_PHLIX_SERVER_URL`, and the device id.
3. `resolveAppConfig({ serverUrl, envUrl })` decides `{ app, apiBase }`.
3b. (S515 AD-3, deferred by S-tizen-49 / phlix-tizen-060) `probeBootBase(apiBase, fetchImpl?)` from `src/bootProbe.ts` — empty base skips the probe; a set base is probed via `@phlix/ui`'s `probeServer` (GET `{base}/health`, 6s abort). The verdict is KICKED, not awaited before mounting: the shell paints optimistically and `bootInto` collects it at its tail. On `'unreachable'` boot keeps the real apiBase + persisted URL and issues a single ADVISORY `router.replace({ name: 'connect' })` to the Connect screen (non-fatal by design; a connection the user settled during the probe window cancels the steer, and a failing navigation is swallowed). This replaced the original one-shot PRE-mount `beforeEach` intercept — with an optimistic mount no verdict exists to gate on (retirement recorded in `src/main.ts`).
4. `buildPhlixHeaders({ deviceId, deviceName: 'Phlix for Samsung TV', deviceType: 'samsung-tizen' })`.
5. `createPhlixApp({ app, apiBase, deviceHeaders, defaultTv: true, defaultTheme: 'nocturne', branding: { wordmark: 'Phlix' }, requireConnection: true, onConnectionChange, playerHlsConfig: TIZEN_HLS_CONFIG, menu: buildMenu(), extraRoutes: await buildExtraRoutes(), connectScan: createConnectScan({ storage, currentBase, fetchImpl }), messages: await localeMessages, locale })`. `locale` rides alongside `messages` as @phlix/ui's SECOND, independent locale choice — `config.locale?: PhlixErrorLocale` selects one of seven wire-ERROR catalogs so server/hub errors render localized on localized builds (S-tizen-17 / phlix-tizen-020; see `docs/i18n.md` "One locale truth").
   - S517 T-10: `menu: buildMenu()` / `extraRoutes: buildExtraRoutes()` carry the admin section only when `VITE_PHLIX_TV_ADMIN === '1'` (default-off; omitting it drops the admin nav entry and every `/app/admin/*` route — admin is unreachable on TV; tizen-036 correction, machine-pinned by the distApiFloor ui-dist census: the flag gates registration only — the admin-layout chunk still ships in the default build, lazy-linked and never fetched when the flag is off; admin page chunks stay linked via @phlix/ui's static registry import, a ui-side follow-up).
6. `.mount('#phlix-app')`, then `installTizenBridge(application)`.
7. Mount `SpatialNavHost` as the second app, then the 3rd–8th overlay apps in boot order: `ActionToastOverlay` → `#phlix-action-toast-overlay` (3rd; S516 AD-13's transient focus/action caption, focus-safe by construction), `QuickConnectPanel` → `#phlix-quick-connect` (4th, S520), `TelemetryConsent` → `#phlix-telemetry-consent` (5th, S521), `ScreenSaverOverlay` → `#phlix-screensaver` (6th, S523), `ExitConfirmOverlay` → `#phlix-exit-confirm` (7th, S-tizen-003: the exit-confirmation card the BACK ladder's root arm raises; it renders only while `exitConfirmPending` is set), `PlaybackMenuOverlay` → `#phlix-playback-menu` (8th, S-tizen-006: the GREEN-key playback menu that makes the picker routes reachable; renders only while `playbackMenuPending` is set, and mounts `.use(router)` because its rows navigate). (RT-100 / RT-101, w13-L4: the former 3rd–5th apps — `ChapterOverlay`, `SkipIntroOverlay`, `PiPController` — are DELETED; the vendored Player ships its own operable chapters panel, skip controls, marker timeline and PiP button, and the host twins could never receive the remote — the exact ruling S501 T-04/T-06 made for UpNext + sleep-timer. S-tizen-006's card is NOT a twin of any of those: the sealed panels still expose no seam, and this is the entry point the owner ruling "wire tizen6" ordered, operable on the player route by owning its own focus — see the component header law.)

`TIZEN_HLS_CONFIG` lives at the top of `main.ts`:

```ts
const TIZEN_HLS_CONFIG = {
  maxBufferLength: 30,
  maxMaxBufferLength: 180,
  maxBufferSize: 60 * 1000 * 1000,
  backBufferLength: 90,
  capLevelToPlayerSize: true,
  enableSoftwareAES: true
};
```

This is forwarded to `@phlix/ui`'s player via `playerHlsConfig` to keep HLS
buffers bounded on RAM-constrained Samsung webviews — every value sits at or
below the hls.js default it overrides (the docblock in `main.ts` states each one
against the default; measured against the resolved 1.6.16 dist, and the six
DefaultConfig figures were re-checked against the 1.7.5 the lock now resolves —
none of them moved, so the tuning stands; see the drift note at `main.ts:169`).
**Tune HLS here, not in
`phlix-ui`.**

### Config resolution (`src/resolveConfig.ts`)

Pure, unit-testable:

```ts
resolveAppConfig({ serverUrl, envUrl }): { app: 'server' | 'hub'; apiBase: string }
```

Server mode only — Tizen has no hub-config IPC like the Electron client. The
precedence is persisted `serverUrl` → build-time `envUrl` → an **empty base**. An
empty base is intentional: combined with `requireConnection: true` in `main.ts`,
`@phlix/ui` shows its first-run Connect screen (enter your server address) rather
than guessing `localhost:8096`; the chosen URL is persisted by the connection
store and mirrored back to `localStorage['phlix.serverUrl']` via
`onConnectionChange` so it re-seeds here next launch. The `app: 'hub'` member
exists in the shape for forward-compatibility but is never returned today; the
function shape deliberately mirrors the Windows `resolveConfig` so a hub branch
can be added later without churn.

### Device id (`src/deviceId.ts`)

Pure `resolveDeviceId(storage)` returns the persisted `phlix.deviceId`, or
generates one on a three-tier availability ladder, strongest first: `crypto.randomUUID()`
→ `tizen-<uuid>`; rejection-sampled `crypto.getRandomValues` → `tizen-<24 base36
digits>` (uniform — bytes ≥ 252 are re-drawn, no modulo bias; S-tizen-43 /
phlix-tizen-054); and only as an OUT-OF-CONTRACT last resort a timestamp +
monotonic-counter → `tizen-<ts>-<n>` for engines with no crypto entropy source at
all (no `Math.random`, so tests stay deterministic). Every in-contract engine
(≥ 85) answers at the first tier — `randomUUID` is shimmed below Chrome 92 at
the sanctioned polyfill point — and the second tier keeps the id unpredictable
even if boot order ever drifts. And persists it. A stable device id lets the
server track sessions/devices via the `X-Phlix-Device-ID` header.

### Polyfills (`src/polyfills.ts`)

Installs the runtime-API shims that keep the supported field population running
identical code. The repo's declared engine contract is **Chromium ≥ 85** (canonical:
[`docs/runtime-floor.md`](docs/runtime-floor.md); tripwire:
`tests/unit/distApiFloor.test.ts` scans the committed bundle — L3 law pins this
very boundary). The boundary law in two rows:

- API native **at or below the floor** (every supported engine ships it): use it
  bare in `src/` — no shim, no guard.
- API native **above the floor** (some supported engine lacks it): it may reach
  this client ONLY installed by `src/polyfills.ts` first (or pinned inert with
  rationale in the floor doc). The 85-and-up population is then covered even
  where the call sites are vendored or dep-minified JS that cannot be guarded
  client-side.

Current installs: `structuredClone` (Chrome 98 — a `JSON.parse(JSON.stringify(...))`
deep-clone fallback; `@phlix/ui`'s SettingsForm relies on it), `Array.prototype.at`
(Chrome 92), `crypto.randomUUID` (Chrome 92) and `Object.hasOwn` (Chrome 93) — the
last three each because a vendored/dependency-minified call site hits them
unguarded. This module MUST be the first import in `main.ts`. Engines below 85
cannot parse the shipped entry chunk (ES2021 logical assignment, by design) and
are NOT a supported population — on one of them the widget never boots past the
CSS splash; no client-side polyfill can cure a parse failure.

### Spatial navigation (`src/SpatialNavHost.vue`)

A renderless component (its template is `<div style="display:none" />`). In
`setup()`:

```ts
const route = useRoute();
const prefs = usePreferencesStore();
useSpatialNav({
  enabled: () => Boolean(prefs.tv) && route.name !== 'player' && !qualityMenuActive.value
});
```

`useSpatialNav` re-reads `enabled` on every keydown. Spatial nav is on for D-pad
browsing when the TV layout is active, and DISABLED on the `player` route so
`@phlix/ui`'s own Arrow seek/volume shortcuts win. The `!qualityMenuActive.value`
conjunct (the shared flag from `tizenBridge.ts`) is an explicit invariant rather
than a load-bearing gate today — quality mode can currently only be entered on
the `player` route, where spatial-nav is already off — but it keeps the
component correct even if that assumption ever changes, without depending on
route-name comparisons to stay in sync across two files.

> If `@phlix/ui` ever renames `usePreferencesStore().tv` or its player route name,
> update both the getter here and the `getRoute()` comparison in `tizenBridge.ts`.

### Tizen remote bridge (`src/tizenBridge.ts`)

The two entry points are the load-bearing API, but the module's public surface
is wider — `readPhlixAppContext`, `createDomQualityMenu`, `defaultExitApplication`,
the layer factories (`createFocusTrapLayer` / `createQuickConnectLayer` /
`createRatingModalLayer`), the shared flags (`qualityMenuActive`,
`lastYellowWasLive`), the key vocabulary (`QUALITY_NAV_KEYS`,
`BRIDGED_ACTION_NAMES`, `NON_BRIDGED_ACTION_NAMES`, `QUICK_CONNECT_SELECTOR`)
and the re-exported selector pair (`FOCUS_TRAP_SELECTOR`,
`RATING_MODAL_SELECTOR`) are all exported for tests and bridge consumers:

- **`wireTizenBridge(remote, player, router, getRoute, quality = createDomQualityMenu(), back = {})`**
  — pure wiring helper. Subscribes to the remote's `'action'` events and maps
  them onto a player store, a router, and (for `YELLOW`/`BACK`) the on-screen
  quality picker. Dependencies are structurally typed (`BridgeRemote` /
  `BridgePlayer` / `BridgeRouter` / `BridgeRoute` / `BridgeQualityMenu` /
  `BridgeBack`) so it can be exercised with fakes and no real Vue app or DOM.
  The `quality` param defaults to the real DOM-backed controller but tests
  inject a fake. The `back` seams (`layers` / `exit` / `findRow` / `snapRow` /
  `focusMemory` / `confirm`) feed the S526 BACK ladder (S-tizen-003: the
  root/inert arm is `confirm-exit` — the injected `ExitConfirmGate` raises the
  card and its accept voice is the only pass that reaches `exit-app`);
  `wireTizenBridge` itself
  registers the quality route-leave `router.afterEach` guard (S-tizen-46 — it
  lives beside the `qualityLayer` choke and the focus memory it drains).
  Returns a cleanup function that unsubscribes (it prefers the unsubscribe
  returned by `on()`, and falls back to `off()`) and removes that guard. No-op
  safe when `remote` is null/undefined.
- **`installTizenBridge(app, tizenLike?, options = {})`** — reads
  `{ pinia, router }` through `readPhlixAppContext(app)` (the `$pinia` /
  `$router` on `app.config.globalProperties`), resolves
  `usePlayerStore(pinia)`, sets `getRoute = () => router.currentRoute.value`,
  wires `remoteManager.suppressPropagation` for the quality-mode D-pad
  passthrough (see below), registers the 2020+ `tvinputdevice`
  media/channel/color keys (S509 — see `remote/registerKeys.ts` below),
  installs the guarded `tizen.voicecontrol` seam (S531 — registers on the
  player route, releases on unmount, digits ride the shared digit buffer), and
  delegates to `wireTizenBridge` with the `RemoteManager` singleton (an
  injected `options.exit` overrides the default `tizen.application` exit rung).
  Its returned cleanup unwires the action handler (and with it the route
  guard), **releases the registered keys**, releases the voice registration,
  forces quality mode off, and nulls `suppressPropagation` — so nothing from
  this bridge (or its key/voice registrations) can outlive it.
- **`remote/registerKeys.ts`** (S509) — the 2020+ key-registration doctrine. A
  Samsung webview will not deliver media-transport / channel / color / Info
  `keydown`s unless the app first declares them via `tizen.tvinputdevice.registerKey`.
  `installRemoteKeyRegistration(tizenLike?)` registers `REMOTE_KEYS` once,
  fail-soft per key (some profiles reject a name — it is skipped, the rest still
  land), and returns a teardown that unregisters exactly what was acquired. It is
  a pure, `deviceId.ts`-style seam: pass a fake `tizenLike` in tests, and on a
  non-Tizen webview the ambient global is absent so it is a silent no-op. It opens
  NO parallel pipeline — the keys still arrive as ordinary DOM `keydown`s that
  `RemoteManager` + `KeyMapping` dispatch. (`KeyMapping` gained `10252`→`PLAY_PAUSE`
  and `427`/`428`→`CHANNEL_UP`/`CHANNEL_DOWN` for them; claiming the channel keys
  as immediate also stops a registered channel press from zapping the app to
  live TV.)

Action map:

> **S-tizen-023 (finding tizen-031) — the player-route live-gate.** Every
> player-state key below (`PLAY`, `PLAY_PAUSE`, `PAUSE`, `STOP`, `FAST_FORWARD`,
> `REWIND`, `NEXT`, `VOLUME_UP`, `VOLUME_DOWN`, `MUTE` — the exported
> `PLAYER_ROUTE_ONLY_ACTIONS` set) is answered ONLY on `route.name === 'player'`:
> off that route the bridge drops the press before the switch and publishes
> `lastTransportWasLive=false`, so the key neither mutates a store the viewer
> cannot see (the old invisible off-route MUTE) nor echoes a toast for a surface
> that is not on screen (`ActionToastOverlay` reads the verdict on the same
> emit). YELLOW already gated itself this way; this is the same law extended.
> `BACK` and `HOME` navigate and therefore answer everywhere.

| Remote action     | Effect                                                              |
|-------------------|---------------------------------------------------------------------|
| `PLAY` / `PLAY_PAUSE` | on the player route (see the gate above): toggle `player.playing ? pause() : play()` |
| `PAUSE`           | `player.pause()`                                                    |
| `STOP`            | on the player route only: `player.closePlayer()` then `router.back()` — the law, below |
| `FAST_FORWARD`    | `player.seekBy(repeat ? 30 : 10)`                                   |
| `REWIND`          | `player.seekBy(repeat ? -30 : -10)`                                 |
| `BACK`            | ladder via `remote/backPolicy.decideBackRung` — the four rungs and the dead-end escalation, below |
| `HOME`            | staged close FIRST (S-tizen-041 — every open `BackLayer` closed topmost-first), then `router.push('/app')` |
| `YELLOW`          | on the player route only, and only when the picker actually has a menu to show: toggle quality-selection mode — the law, below |
| `GREEN`           | on the player route only, and only while a media item is current: toggle the `PlaybackMenuOverlay` (S-tizen-006) — the law, below |
| arrows / ENTER / other color keys / etc. | **not bridged directly** — spatial-nav + native focus own them, EXCEPT while quality mode is active or the playback menu is up (see below) |

**`STOP` — the law.** M-TIZEN-02/33: STOP leaves the player, it does not park
the viewer on a blanked player route; since S-tizen-023 the old off-route
"pure teardown" arm is gone — tearing down an invisible store IS the invisible
state change. The gate above makes the player route the sole reachable case.

**`BACK` — the ladder, rung by rung.** Via
`remote/backPolicy.decideBackRung`:

1. **Row-snap** — a panned shelf returns to its start.
2. **Modal-close** — close the TOPMOST open `BackLayer` (exit-confirm card,
   playback menu (S-tizen-006), quick-connect, rating modal, generic ui
   focus-trap, quality picker —
   quality close restores the pre-open focus).
3. **History-back** — on `route.name === 'player'` this means
   `closePlayer()` + `router.back()`.
4. **Confirm-exit** — at the app root, the ladder raises the exit-confirmation
   card (S-tizen-003) and `tizen.application.getCurrentApplication().exit()`
   runs ONLY on the card's accept (never a blind `history.back()` on an empty
   stack, never an unconfirmed exit).

A history-back is observed by route key (`name` + `fullPath ?? path`): if the
immediately following BACK press still sees the SAME key, the walk was inert
and the ladder escalates to `confirm-exit` — a dead-end button is answered
through the card, not repeated. Any route movement, or any press that took a
different rung, disarms the escalation (the observation is consumed once, and
only pairs adjacent presses).

**`HOME` — the staged close, then the push.** S-tizen-041 (finding tizen-063):
HOME is a destination, not a step, so it never navigates over an open dialog.
Before `router.push('/app')` it runs `closeStagedBackLayers(backLayers)` — the
SAME pure primitive the `modal-close` rung runs, with no depth limit: every
open `BackLayer` is closed topmost-first (the open set snapshotted once, so a
layer still reporting open after its own close is rung exactly once and a
layer that rises mid-pass belongs to the next press). BACK passes `depth: 1`
and consumes one rung per press (the no-cascade law); HOME unwinds the whole
stack in one press, because a dialog left open across that navigation is a
teardown that never fired — stale surface state riding on top of a route its
owner has already left, and (for the quality flyout) a stranded focus-memory
entry. A HOME with nothing open closes nothing.

**`YELLOW` — the law.** Only when the picker actually has a menu to show
(`quality.isAvailable()`): toggle quality-selection mode
(`quality.activate()` / `deactivate()`).

**`GREEN` — the law (S-tizen-006, owner ruling "wire tizen6").** Only on the
player route AND only while a media item is current (`player.current?.id`):
toggle the `PlaybackMenuOverlay` (`openPlaybackMenu()` / `closePlaybackMenu()`
in `src/playbackMenu.ts`, the shared ref the 8th root app renders from). The
card's three rows push the `chapters` / `audio-tracks` / `subtitle-tracks`
routes with that id — the entry point that retired the TIZ-S19 "no in-app
entry point" deferral on the picker pages. The id is the second live-gate leg
because a row without one could resolve no target, and opening a menu that
could do nothing is the dead affordance the silent-action law names. Whether
the press acted is published to the caption layer as `lastGreenWasLive`,
YELLOW's M5 model exactly: an off-route or no-id press neither acts nor echoes.
The card owns its own focus (arrows cycle the three rows) because spatial-nav
is OFF on the player route — the documented exception to the presentational
no-`focus()` overlay doctrine, and the reason `installTizenBridge` extends the
quality-mode `suppressPropagation` to cover the menu being up, so the player's
Arrow seek/volume shortcuts cannot contest the rows. BACK dismisses it through
the ladder's `modal-close` rung and leaving the player route closes it via the
bridge's route-leave guard, so the card can never strand open.

#### Quality-selection mode (`YELLOW`, the on-screen `QualityMenu`)

`@phlix/ui`'s `Player.vue` renders a `QualityMenu` — a `Select` combobox
(`.quality-menu .phlix-select__trigger`) — in the control bar whenever the
active stream has ≥2 switchable hls.js ABR rungs. It is fully keyboard-operable
once its trigger is focused (its own `keydown` handler owns Arrow-to-navigate /
Enter-to-select / Escape-to-close), but on a TV two things stand in the way:
`SpatialNavHost.vue` disables spatial-nav on the player route (so the D-pad
can't focus the trigger), and even once focused, the player's own document-level
Arrow seek/volume shortcuts fire in parallel with the Select's Arrow handling.
This repo bridges the gap entirely on the client side (no `@phlix/ui` change):

1. **`YELLOW` opens/toggles it.** `wireTizenBridge`'s `YELLOW` case, only on the
   player route and only when `quality.isAvailable()` (the trigger exists —
   i.e. a real multi-variant transcode), focuses and clicks open the trigger
   via `createDomQualityMenu()`'s DOM-backed `activate()`. This drives the
   sealed `@phlix/ui` Select purely through `focus()`/`click()`/`aria-expanded`
   — no `@phlix/ui` source change needed.
2. **`RemoteManager.suppressPropagation` stops the player's Arrow shortcuts
   from double-firing.** While `qualityMenuActive` is true,
   `installTizenBridge` wires `remoteManager.suppressPropagation` to return
   `true` for `LEFT`/`RIGHT`/`UP`/`DOWN` (`QUALITY_NAV_KEYS`), which calls
   `event.stopImmediatePropagation()` in the keydown BUBBLE phase on
   `document`. This is needed because `@phlix/ui`'s player registers its own
   Arrow seek/volume `document` keydown listener, and without suppression it
   would fire on every Arrow press alongside the focused Select's own
   TARGET-phase handling — a single D-pad press would both move the picker's
   highlight AND seek/change volume underneath it. The ordering is
   load-bearing: `RemoteManager`'s `document` listener is registered by
   `installRemoteManager()` at the head of boot (S-tizen-018; before
   `@phlix/ui` mounts the player), so in the bubble
   phase it always runs — and can suppress — before the player's later
   listener; the Select's own target-phase handler has already done its job by
   then. ENTER is deliberately excluded from `QUALITY_NAV_KEYS` — the player
   has no ENTER shortcut to fight, and the Select needs ENTER to confirm a
   rung.
3. **`BACK` dismisses the picker first** without tearing down the player
   underneath (see the action map above).

**Teardown — one choke point, two independent triggers.** All of the above
hinges on `qualityMenuActive` never getting stuck `true` (a stuck flag would
permanently suppress the player's Arrow shortcuts, and — via
`SpatialNavHost.vue`'s gate — spatial-nav app-wide too). Rather than patching
every individual way the on-screen menu can disappear, `tizenBridge.ts` routes
every path through a single private `close()` inside `createDomQualityMenu()`,
and only two independent mechanisms ever call it — because there are exactly
two *orthogonal* classes of exit:

- **Menu-level self-close** — the Select closes itself while the player and
  its route are untouched (ENTER selects a rung, Escape, or an outside
  click/blur). `activate()` attaches a `MutationObserver` on the trigger's
  `aria-expanded` attribute (started AFTER the open-click, so the open
  transition itself isn't misread as a close); whenever the Select flips it
  back off `'true'`, the observer calls `close()`. This is the only reliable
  way to notice a self-close because the sealed Select emits no event for it —
  the bridge has to watch the DOM.
- **Player/route-level teardown** — the player (and its `QualityMenu` trigger)
  is torn out from under an *open* menu, e.g. `HOME`/`router.push('/app')` or
  any other programmatic navigation away from `'player'`. There is no
  `aria-expanded` mutation to observe here — the trigger element is simply
  gone — so `installTizenBridge` registers a `router.afterEach` guard that
  calls `quality.deactivate()` whenever navigation leaves the player route.

Both mechanisms funnel into the same `close()` (idempotent — safe to call twice,
and safe when the trigger no longer exists), so `qualityMenuActive` is always
derived from reality rather than tracked as a separately-mutated boolean that
can drift. **Do not "simplify" this to a single mechanism** — the two exit
classes are genuinely independent (one is a DOM mutation with the route
unchanged, the other is a route change with no DOM mutation to observe), and a
version of this code that only handled one of them shipped a real bug: a
normal ENTER-selected quality change (self-close, no route change) left
`suppressPropagation` armed and the player's seek/volume arrows dead until a
stray `BACK`/`YELLOW` press.

### Remote input (`src/remote/`)

- **`RemoteManager.ts`** — the single source of TV-remote events (the analogue
  of Electron media events). A class with an explicit idempotent
  `installRemoteManager()` singleton (S-tizen-018 — module eval no longer wires
  globals). Listens to
  `keydown` / `keyup` on `document` (guarded for jsdom), maps the key code via
  `KeyMapping`, and emits `'keydown'` / `'keyup'` / `'action'`. Held keys repeat
  (`keyRepeatDelay` / `keyRepeatInterval`, currently 500 / 500 ms — the class
  fields in `RemoteManager.ts` own the cadence; it was deliberately retuned from
  100 ms per the class header) for seek-accel. `on()`
  returns an unsubscribe function; `destroy()` removes the DOM listeners and
  clears subscribers.
- **`KeyMapping.ts`** — maps Samsung Tizen key codes to action names
  (`10009` `BACK`, `415` `PLAY`, `413` `STOP`, `19` `PAUSE`, `417`
  `FAST_FORWARD`, `412` `REWIND`, `403`–`406` color keys, etc.). **Retargeted
  for the Vue migration:** the arrow keys (`LEFT`/`UP`/`RIGHT`/`DOWN`) and
  `ENTER` remain in `KEY_MAP` (for logging) but were removed from
  `isRepeatable`, `isImmediate`, AND `isHandled`. So `RemoteManager` neither
  `preventDefault`s nor emits actions for them — `@phlix/ui`'s `useSpatialNav`
  owns D-pad navigation directly on `document`, and ENTER is native focus
  activation. If RemoteManager also handled arrows, its key-repeat would fire
  phantom navigation on top of spatial-nav. **S509 (AD-1)** added the media /
  channel codes reachable only after `tvinputdevice` registration — `10252`
  `PLAY_PAUSE` and `427`/`428` `CHANNEL_UP`/`CHANNEL_DOWN` (immediate + displayed)
  — and named the digit codes `48`–`57` `DIGIT_0`–`DIGIT_9` (+ `isDigit()`) as
  routing groundwork; digits stay OUT of immediate/handled so text inputs keep
  receiving them. **S535 (AD-22) made that groundwork live:** outside typing
  targets, digits feed the ONE shared `src/remote/DigitBuffer.ts` queue and drain
  after 2 s as a single `{key:'DIGIT_COMMIT', value}` action (voice numerics join
  the same buffer through the same entry point); typing-target digits remain the
  byte-identical passthrough.
- **`registerKeys.ts`** (S509) — pure seam over `tizen.tvinputdevice.registerKey`
  /`unregisterKey`. `installRemoteKeyRegistration(tizenLike?)` declares `REMOTE_KEYS`
  at app-ready and returns a paired teardown releasing exactly what it acquired;
  absent `tizen` (browser dev) = silent no-op. Called from `installTizenBridge`, so
  key registration follows the same install/teardown lifecycle — no second pipeline.

### Track language preference memory (`src/tracks/`, `src/stores/useTrackPreferenceStore.ts`)

S511 (AD-18) gives the two track pages a memory of the viewer's audio/subtitle
language, resolved by a strict ladder and stored on the existing account settings
endpoint — **no new route** (era law):

- **`src/tracks/languageLadder.ts`** — pure `resolvePreferredLanguage({ perItem,
  server, availableLanguages })`. Order: per-item `localStorage` → account
  `preferred_{audio,subtitle}_language` → none. Values are matched against the
  title's own wire languages by exact (case/whitespace-normalized) code, so an
  absent or unmatched preference leaves today's behavior byte-identical.
- **`src/stores/useTrackPreferenceStore.ts`** — Pinia store bridging the ladder to
  the network. `load(baseUrl)` GETs `…/users/me/settings` (fail-soft),
  `getPerItem`/`setPerItem` use `phlix.trackPref.<kind>.<itemId>`, and
  `persist(...)` writes per-item locally then best-effort PUTs the single language
  field. Methods take an explicit `baseUrl` (mirrors `fetchPlaybackInfoTracks`) so
  the two request sites stay `client.get`/`client.put` literals the route gate counts.
- **Pages**: subtitles adopt the ladder default once when the user has no current
  choice, then persist each pick; audio cannot be live-applied by the vendored store,
  so it marks the remembered row while keeping its
  `AUDIO_TRACK_APPLY_UNSUPPORTED_UI_STORE` refusal — memory of a preference is kept
  distinct from an impossible live switch.

## Streaming and device profile

The Tizen client no longer posts a JSON device profile to choose direct-play vs
transcode. Instead it sends the device type header (via `buildPhlixHeaders`):

```text
X-Phlix-Device-Type: samsung-tizen
X-Phlix-Device-ID:   tizen-<uuid>
```

**phlix-server** maps `X-Phlix-Device-Type: samsung-tizen` to the appropriate
streaming/transcode quality profile server-side. Do not reintroduce a
client-posted device profile. HLS playback behavior on the client is tuned only
through `TIZEN_HLS_CONFIG` → `playerHlsConfig` (buffer sizes, level cap, software
AES).

## Building, Testing, Packaging

### Prerequisites

- Node.js: **24.x** is the CI-tested line; `engines.node` `>=22.12.0` is the declared floor (22.x is best-effort — no workflow leg runs it)
- npm (CI installs with `npm ci --allow-git=all` from the TRACKED `package-lock.json` — audit W105 T-01; on a `package.json` pin change, regenerate with `npm install` and commit the lock)
- Lock-regeneration toolchain: regenerate the lock with the toolchain that authored it — npm 11.x on Node 24 (this lock: npm 11.19.0 / node 24.20.0, `npm_config_userconfig=/dev/null`, `--allow-git=all`). The estate's npm 12 rewrites every `devOptional` entry to `dev` and gates `github:` deps behind EALLOWGIT/EALLOWREMOTE, so a 12-made diff is churn, not resolution. A legitimate pin bump moves only that pin's `version`/`resolved`/`integrity` lines (3+/3− shape); if a regeneration produces broader churn, re-cut it minimally with npm 11 before committing
- Tizen Studio (for `.wgt` signing + TV deployment)

### Setup

```bash
git clone https://github.com/detain/phlix-tizen-client.git
cd phlix-tizen-client
npm ci --allow-git=all
```

### Development workflow

```bash
npm run dev          # vite dev server at :8080
npm run test:watch   # vitest in watch mode
npm run typecheck    # vue-tsc --noEmit
npm run typecheck:tests  # vue-tsc -p tsconfig.tests.json (src/ + tests/ + scripts/)
npm run lint         # eslint .
npm run lint:fix     # eslint . --fix
```

Set `VITE_PHLIX_SERVER_URL` (e.g. in a `.env` / shell env) to point the dev
server at a real Phlix server, or set `localStorage['phlix.serverUrl']` in the
running app.

### Developing without a TV

`npm run dev` in a desktop browser is the normal loop; the platform seams are
built to vanish off-device:

- Every `tizen.*` touchpoint feature-detects and installs as a silent no-op
  when the API is absent: `remote/registerKeys.ts` (no `tvinputdevice` —
  registration is skipped and keys only arrive as ordinary DOM events),
  `voiceControl.ts` (no `voicecontrol`), the screensaver's idle-control half
  (privilege/API verdict in `src/screensaver.ts`; the overlay still mounts),
  and the app-exit rung of BACK — the platform exit resolves through a full
  optional chain (`tizenGlobal?.application?.getCurrentApplication?.()?.exit?.()`),
  so a root BACK press in a browser simply does nothing beyond the ladder's
  earlier rungs. `main.ts` calls these unconditionally; the guards live inside.
- The remote does not exist in a browser — and there is deliberately NO
  browser-keyboard equivalent of Samsung's `BACK`: `KeyMapping` maps the
  platform code `10009` alone, never plain `Backspace` (code 8), so editing a
  search field can never pop your route. Two honest substitutes:
  - **Gamepad** — `remote/gamepadBridge.ts` (S522, dev/manual-QA posture)
    translates a standard W3C gamepad: D-pad/left-stick → arrows, A → Enter,
    B → synthetic `10009` BACK. It installs as a silent no-op where
    `navigator.getGamepads` is absent, and is the closest thing to a remote a
    desk setup gets.
  - **DevTools dispatch** — from the browser console (Chromium-only: passing
    `keyCode` through the `KeyboardEvent` init dictionary is a non-standard
    extension — other engines construct the event and dispatch `keyCode: 0`,
    so the one-liner silently does nothing):
    `document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 10009 }))`
    reaches `RemoteManager` exactly like the TV's event would. The same seam
    drives any other transport key using the codes in `KeyMapping`. The
    portable form is the one `remote/gamepadBridge.ts` (:210) uses — build a
    standard event, then `Object.defineProperty(event, 'keyCode', { get: () =>
    code })` before dispatching.
- The Tizen Studio **TV Simulator** ships for Windows and macOS only (it is a
  VirtualBox VM) — there is no Linux host build. On a Linux workstation the
  browser loop above plus the fake-driven test suite is the development
  surface; the sign/install/on-device walks then need real hardware — see
  `docs/signing.md` for the TV-as-device walk, including the `sdb` DevTools
  debug port (26101) for inspecting the app ON the TV.

None of the CI gates (`npm run test` / `typecheck` / `typecheck:tests` / `lint` / `build`) ever
require a device: the whole suite drives these seams with fakes.

### Production build + packaging

```bash
npm run build        # vue-tsc --noEmit && vite build → dist/
npm run package      # version-sync, then build, then scripts/package.js → package/
```

`scripts/package.js` (ESM) copies the Vite `dist/` (index.html + assets) and
`app/config.xml` into a fresh `package/` directory at the widget root, and
sanity-checks that both `index.html` and `config.xml` land there. Tizen Studio
(or the `tizen` CLI) then signs the `package/` contents into a signed `.wgt`.
See `docs/signing.md` for the full certificate + signing flow.

**Release gate (TIZ-S9):** `scripts/package.js` refuses (exit 1) to package a
build that carries an insecure-dial dev hatch (`VITE_PHLIX_DEV_ALLOW_INSECURE_*`,
any value). It checks twice through `scripts/insecure-hatch-gate.mjs`: before
`package/` is touched, the production build env (process env + `.env` files,
via Vite's `loadEnv`) and the compiled `dist/` bundle; after assembly, the
`package/` widget itself. The bundle leg looks for the hatch name as a key in
the env object Vite inlines for `import.meta.env[CONST]`. Hatched builds remain
possible with `npm run build` for local dev; they just cannot be packaged.
Pinned by `tests/unit/insecureHatchGate.test.ts`.

### Reproducible asset + header scripts

Two maintenance scripts were long unreferenced from any npm/doc surface even
though one of them is the sole provenance record for a shipped binary:

```bash
npm run icon:gen            # node scripts/make-icon.js
npm run copyright:headers   # node scripts/add-copyright.mjs
```

- **`scripts/make-icon.js`** (`npm run icon:gen`) regenerates the tracked
  `app/icon.png` — the tile `config.xml` declares and the icon-copy step of
  `scripts/package.js` (the `cp app/icon.png` beside the manifest, line numbers
  drift) copies into every widget. It is a hand-built, deterministic PNG (no image
  library, no timestamp), so the shipped binary's provenance is fully auditable
  and re-derivable from source.
- **`scripts/add-copyright.mjs`** (`npm run copyright:headers`) is an idempotent
  header injector for `src/`: re-running it on a compliant tree writes nothing.
  It is never part of `npm run package` or any CI gate — a local maintenance
  tool, now discoverable.


> `base: './'` in `vite.config.ts` is MANDATORY — a `.wgt` runs from a `file://`
> origin on the TV, so absolute `/assets` paths would 404.

### Versioning (single source: package.json)

The version lives in **one** hand-written place — `package.json` `"version"` —
and `scripts/version-sync.mjs` stamps it into every generated carrier:
`app/config.xml`'s `<widget version="...">` attribute (the version the TV and
the Samsung store read, plus the `generated: run scripts/version-sync` marker
comment) and the `CLIENT_VERSION` literal in `src/telemetry.ts` (the version
every opted-in TV POSTs to the server as `version` and `build` on the
heartbeat, plus a trailing `generated:` marker on the stamped line).
`npm run package` runs the sync FIRST — before `npm run build` — so the Vite
bundle too carries the stamped constant, then `scripts/package.js` copies the
stamped manifest into the committed `package/` mirror. The sync is idempotent
— running it on an in-sync tree writes nothing — and `npm run version:sync` is
available standalone.

**To bump a release:** edit `package.json` `"version"` (one line), run
`npm install --package-lock-only` (refreshes the root `version` fields in the
TRACKED `package-lock.json`; a stale lock makes CI's `npm ci` fail loudly, so
this step is required, not optional), then `npm run package`, and commit
`package.json`, `package-lock.json`, `app/config.xml`, `src/telemetry.ts` and
the regenerated `package/` tree together.
`tests/unit/versionStamping.test.ts` fails the build if any carrier ever
disagrees with the SSOT, if a marker is stripped, or if the package chain
drops the sync step or re-orders it after the build. (Estate siblings do the
same thing differently because they can: the Roku client stamps its manifest
at build time via `scripts/derive-version.sh` + the Makefile and gates with
`verify-runtime.sh` Check 18; the Windows client asserts tag == package.json
in its build workflow.)

**Library pins ride the same law on the other axis.** The `@phlix/*` dependency
versions live ONLY in `package.json` `dependencies` — exact GitHub tag references
(`github:detain/phlix-ui#v...`-style; no branches, no loose ranges) — and the
TRACKED `package-lock.json` freezes every tag to its exact commit SHA, so all
three CI workflows install reproducible bytes with `npm ci --allow-git=all`.
Neither the `tizen` CLI nor Tizen Studio participates in versioning — CI never
invokes them; it builds `package/` and zips an UNSIGNED `.wgt` (signing and TV
deployment are local duties, see `docs/signing.md`). Docs that quote pin numbers
(README, DEVELOPER, docs/i18n.md, AGENTS.md, CLAUDE.md) are copies kept honest
by `tests/unit/docsPinConsistency.test.ts`; **a re-pin must update all five doc
surfaces in the same commit.**

> Current truth as of the `v1.1.2` ui pin (rotate this stamp with the step-6
> era-cite sweep): the widget SSOT version is `1.1.0` — S-tizen-16 executed the
> first bump exactly as this pipeline promised (one `package.json` line plus the
> stamped carriers). Release tags: origin still carries only the CI-rolling
> `latest` prerelease pointer; the immutable `v<version>` cuts build.yml mints on
> release runs have not yet fired at this tip.

### Re-pinning `@phlix/ui` (the wave ritual)

A `@phlix/ui` bump is not one line: it is a fixed loop whose gates each redden
on exactly one forgotten surface. Run it in this order. The enum-pin eras
(0.99.x through the current `v1.1.2` as of this writing — this sentence's
stamp is itself a rotate-site, see step 6) showed lanes forgetting surfaces
that no typecheck can see; the checklist below is what each of those burns
taught.

1. **The tag exists upstream first.** The reference is the exact-tag form
   `github:detain/phlix-ui#vX.Y.Z` — never a branch, never a loose range, never
   a sha. Confirm it resolves, then read what moved between the old and new
   tag: exports this client consumes, i18n source changes, route-manifest
   additions.
2. **`package.json` + lock peel.** Edit the dep pin, then regenerate the lock
   with the authoring toolchain (Prerequisites: npm 11.x on Node 24,
   `npm_config_userconfig=/dev/null`, `--allow-git=all`). A legitimate pin bump
   moves only that pin's `version`/`resolved`/`integrity` — the 3+/3− shape; an
   `devOptional`→`dev` rewrite anywhere is npm 12 churn, not resolution, so
   re-cut the regeneration minimally instead of committing it. Then
   `npm ci --allow-git=all`. `tests/unit/lockwalkHoistEquality.test.ts` pins
   the lock's hoist shape to the package.json pins and reddens on a drifted
   lock.
3. **Rebuild and re-vendor the widget.** `npm run package` (version-sync →
   Vite build → `scripts/package.js`), serialized per repo behind a
   `flock`-style build lock (e.g.
   `flock <locks-dir>/build-phlix-tizen-client.lock npm run package`) —
   `package/` is committed output and two concurrent Vite builds in one tree
   corrupt it — and commit the regenerated `package/` tree in the SAME commit
   as the pin change. The CI freshness leg
   ("Assert committed package/ and version carriers are fresh") reddens on
   any drift between the committed bundle and `src/`, and on stale version
   carriers (phlix-tizen-065).
   `scripts/package.js` still refuses insecure-hatch builds — pinned by
   `tests/unit/insecureHatchGate.test.ts`.
4. **Rotate the five doc surfaces in the same commit** — README.md (badge +
   Tech-Stack list), this file's `Pinned dependencies` header line,
   `docs/i18n.md`'s Installed-pin line, and the pin lines in AGENTS.md and
   CLAUDE.md. `tests/unit/docsPinConsistency.test.ts` compares every copy
   against `package.json` and reddens per-arm, so the forgotten surface names
   itself.
5. **Re-vendor locale bundles when the ui i18n SOURCE moved.** Run
   `node scripts/sync-ui-locale-bundles.mjs`: it refreshes
   `src/i18n/ui-locale-bundles/` and rotates the `PIN` manifest (the per-file
   double-sha256 record of the vendored seven). Then perform the `docs/i18n.md`
   wave ritual — advance the "What is pinned right now" ref anchor, add the new
   top per-wave bullet, re-check the key/group census. `tests/unit/i18nLocales.test.ts`
   (PIN ↔ disk hashes, locale matrix) and the lineage arms of
   `tests/unit/docsPinConsistency.test.ts` redden on drift here.
6. **Era-cite sweep.** Grep for version literals that narrate CURRENT behavior
   against an older pin — `grep -rn 'v0\.99\.\|v1\.0\.' src/ DEVELOPER.md`
   covers the fossil-prone sites (`src/main.ts`, `src/pages/*.vue`,
   `src/stores/useSyncPlayStore.ts`) plus this ritual's own "as of this
   writing" stamp. Re-stamp current claims to the new pin; dated history (e.g.
   "the 2026-11-09 #v0.99.25 re-vendor leg") stays verbatim — history is never
   re-spelled.
7. **Targeted battery, serially, then the build-side gates.**

```bash
npx vitest run tests/unit/docsPinConsistency.test.ts tests/unit/docsTestListings.test.ts tests/unit/versionStamping.test.ts tests/unit/i18nLocales.test.ts tests/unit/tizenI18n.test.ts tests/unit/main.test.ts tests/unit/routeManifest.gate.test.ts tests/unit/RouteWireShape.test.ts tests/unit/distApiFloor.test.ts --no-file-parallelism
npm run typecheck && npm run build
```

   Never file-parallel (vitest races on shared jsdom state in this repo).
   `routeManifest.gate.test.ts` checks every URL this client's request-issuing
   sites can put on the wire against the vendored `server-route-manifest.json`
   — a byte-copy of `@phlix/contracts` — so manifest currency rotates on a
   CONTRACTS re-pin, not on a ui tag; the ui-relevant leg is the scanner side
   (a new `src/` request site introduced with local-route work must be
   tuple-exact in the manifest — URLs literalled inside the `@phlix/ui`
   package are out of scan scope here). `main.test.ts` pins the boot wiring
   and the extra-route table. `distApiFloor.test.ts` floors the committed
   `package/` bundle against the runtime engine contract — Chromium ≥ 85,
   canonical in `docs/runtime-floor.md` — so any new above-floor live call
   site arriving with an `@phlix/ui` re-vendor reddens its count/shape pins.

### Writing tests

Vitest + jsdom + `@vue/test-utils`. Tests live in `tests/unit/*.test.ts`,
co-located by module name (the `src/` tree is flat). `tests/test-setup.ts`
installs an in-memory localStorage mock. Pure helpers (`resolveConfig`,
`deviceId`, `wireTizenBridge`) are tested directly with fakes; `main.test.ts`
mocks `@phlix/ui`, `@phlix/contracts`, `tizenBridge`, `SpatialNavHost`, and
`vue`'s `createApp` to assert the boot wiring (`defaultTv: true`,
`deviceType: 'samsung-tizen'`, `playerHlsConfig` present, mounts, bridge install,
2nd-app `use(pinia).use(router).mount('#phlix-spatial-host')`).

```ts
// tests/unit/resolveConfig.test.ts
import { describe, it, expect } from 'vitest';
import { resolveAppConfig } from '@/resolveConfig';

describe('resolveAppConfig', () => {
  it('prefers the persisted server URL', () => {
    expect(resolveAppConfig({ serverUrl: 'http://tv:8096', envUrl: null }))
      .toEqual({ app: 'server', apiBase: 'http://tv:8096' });
  });
});
```

Run a single file: `npx vitest run tests/unit/tizenBridge.test.ts`; a single
test: `npx vitest run -t "BACK"`.

### Docs spelling

House spelling for this repo's prose — README, DEVELOPER, `docs/*`, code comments,
and the tizen-own catalog's English base (`src/i18n/tizen/locales/en.ts`) — is
**US English** (`color`, `normalize`, `behavior`). Merged `CHANGELOG.md`
entries stay verbatim — history is never re-spelled.

## Common Tasks

### Add a new screen / route

Default law: screens live in `@phlix/ui` — add the route + view there and the
thin consumer picks it up on the next pin. But this repo DOES have a local
router lane for TV-only surfaces: `buildExtraRoutes()` in `src/main.ts`, whose
result is passed into `createPhlixApp` as `extraRoutes` at boot. It is the
sanctioned place for Tizen-only pages — not an "if the ui exposes one" maybe.

What the table ships today (rotate this list when routes move):

- `/app/admin/*` — the vendored admin graph, mounted only when
  `tvAdminEnabled()` (the default-off `VITE_PHLIX_TV_ADMIN` flag; off also
  drops the nav entry — tizen-036 correction, machine-pinned by the
  distApiFloor ui-dist census: the admin-layout chunk still ships in the
  default build, lazy-linked and never fetched while the flag is off).
- `/app/library/scan` (`library-scan`) — ui `LibraryScanPage`, lazy,
  `meta.requiresAdmin` (S-tizen-19); pinned by
  `tests/unit/library-scan-route.test.ts`.
- `/app/tv-settings` (`tv-settings`) — `src/pages/TvSettingsPage.vue`, the
  TV-own settings surface (TIZ-S16; the shared `/app/settings` stays
  ui-owned).
- `/app/parental-controls` — `src/pages/ParentalControlsPage.vue`.
- `/app/recommendations` — `src/screens/RecommendationsScreen.vue`.
- `/app/chapters/:id`, `/app/audio-tracks/:id`, `/app/subtitle-tracks/:id` —
  TV picker pages, WIRED at S-tizen-006 (owner ruling "wire tizen6",
  2026-12-31): the GREEN color key raises `PlaybackMenuOverlay` on the player
  route and its three rows push these routes with the current media id. The
  sealed ui player panels still expose no seam to one (that upstream ask
  stands, `docs/ui-port-divergence.md` rows 6/8), so the entry is the
  tizen-side card; the pages stay deep-link/consumer-ready too, pinned by
  `tests/unit/RouteWireShape.test.ts` and the `main.test.ts` route table, and
  the menu itself by `tests/unit/PlaybackMenuOverlay.test.ts`.
  (`MusicPage` is an orphan in `src/main.ts`: it is listed there but
  registered on no route.)

To add a local route: register it in `buildExtraRoutes()`; lazy-import the
component (`() => import('./pages/…')` — the TIZ-S21 boot-chunk slimming law);
decide menu visibility explicitly (`buildMenu()` carries the top-bar nav —
anything admin-gated follows the flag pattern); and pin the new table shape in
`tests/unit/main.test.ts`. If the route is reachable beyond deep-links, check
the `SpatialNavHost` D-pad predicate — it keys off the route. Screens that
belong to every platform still go to `@phlix/ui`, not here.

### Map a new remote key to an action

0. **2020+ only:** if the key is a media-transport / channel / color / Info key,
   the TV will not deliver it as a DOM `keydown` until it is declared through the
   platform. Add its `tvinputdevice` name to `REMOTE_KEYS` in
   `src/remote/registerKeys.ts` (registration + teardown are already wired through
   `installTizenBridge`, so no new lifecycle code is needed). Classic codes (415/413/…)
   already arrive without this step.
1. Add or confirm the Samsung key code → action name in `src/remote/KeyMapping.ts`'s
   `KEY_MAP`.
2. Add the action to `IMMEDIATE_ACTIONS` (fires on keydown) or `REPEATABLE_ACTIONS`
   (fires repeatedly while held) — both feed `HANDLED_ACTIONS`, which controls
   `preventDefault`. Do NOT add arrows/ENTER here (spatial-nav + native focus
   own them). (Digits are named `DIGIT_0`–`DIGIT_9` but intentionally left out of
   these sets so text fields still receive them — see S509; since S535 their LIVE
   routing is the separate digit-buffer branch in `RemoteManager`, which drains
   to ONE `DIGIT_COMMIT` action outside typing targets.)
3. Handle the new action in `wireTizenBridge`'s `switch` in `src/tizenBridge.ts`,
   acting on the `BridgePlayer` / `BridgeRouter` deps. Extend the `BridgePlayer` /
   `BridgeRouter` interfaces if you need a new player/router method. (Digit
   numerics arrive as the buffer's `DIGIT_COMMIT` action carrying `value` — the
   per-key `switch` never sees `DIGIT_*`; consuming `DIGIT_COMMIT` — go-to-time,
   search — is a deliberate follow-on, not part of this flow.)
4. Add a case to `tests/unit/tizenBridge.test.ts` (and, for a newly registered key,
   extend `tests/unit/registerKeys.test.ts` / `KeyMapping.test.ts`).

### Tune HLS for the TV

Edit `TIZEN_HLS_CONFIG` in `src/main.ts`. It is passed verbatim as
`playerHlsConfig` to `@phlix/ui`'s player. Keep buffers bounded for Samsung RAM.

### Change a Tizen privilege or app metadata

Edit `app/config.xml` (the `.wgt` manifest). `scripts/package.js` copies it to
the `package/` root. New TV capabilities usually mean a new `<tizen:privilege>`.

### Point the client at a server

Set `localStorage['phlix.serverUrl']` (runtime) or `VITE_PHLIX_SERVER_URL`
(build/dev). Resolution lives in `src/resolveConfig.ts`.

## Tizen-Specific Notes

1. **No pointer/mouse** — keyboard/D-pad only. Browse navigation is
   `useSpatialNav` (gated by `SpatialNavHost.vue`); transport keys flow through
   `RemoteManager` → `tizenBridge`. No manual focus code lives in this repo.
2. **Fixed `1920x1080`** viewport (`index.html` meta).
3. **`structuredClone` polyfill** loads first (`src/polyfills.ts`).
4. **RAM-bounded HLS** via `playerHlsConfig` (`TIZEN_HLS_CONFIG`).
5. **`base: './'`** in Vite is required for the `file://` `.wgt` origin.

## Troubleshooting

### Build / typecheck failures referencing `@phlix/ui`

The pinned `@phlix/ui` tag must export `createPhlixApp`, `useSpatialNav`,
`usePreferencesStore`, `usePlayerStore`, and `QualityMenu`'s trigger markup
(`.quality-menu .phlix-select__trigger` with `aria-expanded`), and accept
`playerHlsConfig` + `defaultTv` in its app config. If the pinned tag lacks one,
`vue-tsc` / `vite build` will flag it — bump the pin or adjust the consumer.

### D-pad navigation does nothing / double-navigates

Check `SpatialNavHost.vue`'s `enabled` predicate and that arrows are NOT in
`KeyMapping`'s `isHandled` set (they must pass through to spatial-nav). If
navigation is frozen **everywhere** (not just on the player route), check
whether `qualityMenuActive` (`tizenBridge.ts`) is stuck `true` — it should
always clear itself via `close()` when the on-screen quality picker closes
(self-close via the `aria-expanded` `MutationObserver`, or route-away via the
`router.afterEach` guard); if you've changed either of those teardown paths,
this is the most likely regression.

### Playback transport keys do nothing

Verify `installTizenBridge` ran (after `mount`) and that the action is handled in
`wireTizenBridge`'s `switch`. Confirm the route name comparison (`'player'`)
matches the `@phlix/ui` player route.

### Yellow (quality picker) does nothing / D-pad fights the player while it's open

`YELLOW` only does anything on the player route AND when `quality.isAvailable()`
is true (the `QualityMenu` trigger exists in the DOM — i.e. the active stream
has ≥2 ABR rungs; direct-play and single-quality transcodes never render it).
If the picker opens but Arrow presses also seek/change volume, check that
`remoteManager.suppressPropagation` is actually wired (set in
`installTizenBridge`) and that `RemoteManager`'s `document` listener is still
registered before `@phlix/ui` mounts the player (`installRemoteManager()` runs
at the head of boot, S-tizen-018) — the
bubble-phase ordering is what lets it suppress the player's later listener.

### Network / CORS issues

The Phlix server must allow the TV origin. The CSP in `index.html` permits
`http`/`https`/`ws`/`wss` connect-src for LAN servers.
