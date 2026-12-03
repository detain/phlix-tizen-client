---
name: tizen-view
description: Adds a client-owned screen to the Vue 3 Tizen client — either a routed page registered through buildExtraRoutes()/buildMenu() in src/main.ts, or a root-mounted overlay app (index.html host div + createApp in boot(), the ActionToast/QuickConnect/TelemetryConsent/ScreenSaver idiom). Covers D-pad operability via the focus-candidate watcher and BACK-layer registration. Use when user says 'add a page', 'add a screen', 'add an overlay', 'new route', or creates files under src/pages/ or src/components/. Do NOT use for media/library/auth UI (that ships in @phlix/ui's bundle), or for player internals (see player-conventions — no host twins).
paths:
  - src/pages/**
  - src/components/**
  - src/screens/**
  - src/main.ts
  - index.html
---
# Tizen Screen Skill (Vue 3)

This repo is a thin Vue 3 consumer of `@phlix/ui` — browse/library/player/auth UI comes from the vendored bundle. Only TV-specific surfaces live here, in one of exactly two shapes. Pick correctly before writing anything, and keep every doc citation true: the README/host-div parity is machine-pinned by `tests/unit/docsTestListings.test.ts`.

## Critical

- **This repo writes no media/library/auth UI.** If `@phlix/ui` already ships the surface, fix it upstream — mounting a local copy here is the deleted-overlay-twins mistake (S501/RT-100/RT-101).
- **D-pad only.** No pointer/mouse affordances: interactive elements must match the focus-trap selector (real `<button>`/`<a>`/`[tabindex]`), which is what `src/spatial/focusCandidates.ts` registers into the spatial pool. Plain `<div @click>` is invisible to the remote (the connectScan rows are plain `<button>`s specifically for this law).
- **All data goes through the API seams** in api-conventions — `@phlix/ui`'s `ApiClient` (via `useApiBase()`), the Pinia stores in `src/stores/`, request sites pinned into the route manifest. Never `fetch` from a page except the two sanctioned exceptions.
- TypeScript + SFCs; `src/` is modular (module directories: `api/`, `components/`, `discovery/`, `i18n/`, `pages/`, `quickconnect/`, `remote/`, `screens/`, `spatial/`, `stores/`, `tracks/`, `utils/`), ESLint flat config CI-enforced — only `tests/unit/` is flat.

## A. Routed page (URL-addressable surface)

1. Create `src/pages/<Name>Page.vue` (PascalCase, `Page` suffix — see `ParentalControlsPage.vue`, `TvSettingsPage.vue`).
2. Register the route in `buildExtraRoutes()` in `src/main.ts` (spread into `createPhlixApp({ extraRoutes })`); add a `buildMenu()` entry only if it belongs in the top bar. Remember admin surfaces sit behind the default-off `VITE_PHLIX_TV_ADMIN` flag.
3. Load data through a store or an `ApiClient` per api-conventions; if the same rail is read from more than one drill path, dedup through `src/api/useRequestsStore.ts`.
4. Test as a wire-shape or mount suite with `@phlix/ui` + `vue-router` stubbed via `vi.hoisted` + `vi.mock` (patterns: `tests/unit/TvSettingsPage.test.ts`, `tests/unit/RouteWireShape.test.ts`; `vi.mock`-only: `tests/unit/ParentalControlsWireShape.test.ts`).

## B. Root-mounted overlay app (ephemeral surface, never a route)

Follow the shipped precedent (`SpatialNavHost` + the overlay apps mounted in `boot()`, each with its own `#phlix-*` host div):

1. Add `<div id="phlix-<name>">` to `index.html`.
2. In `src/main.ts` `boot()`, mount `createApp(<Name>Overlay)` reusing the MAIN app's pinia (and router only when it navigates) — never a fresh store instance.
3. Host-parity law: `tests/unit/docsTestListings.test.ts` checks every `#phlix-*` div ↔ `createApp(...).mount(...)` correspondence AND that the README "N overlay apps/hosts" counts equal the real mounts — update the README counts in the same commit.
4. Register with the BACK ladder when it can open over content: expose it as a `BackLayer` in the bridge seams (`tizenBridge.ts`'s layer registration — the quality-flyout pattern); `decideBackRung` closes only the topmost open layer, so ordering matters.
5. Focus discipline (S512/S516): a decorative or idle surface is `aria-hidden`, has no `tabindex`, and never calls `focus()`/`preventDefault()` — the key that wakes it keeps its action (the ScreenSaverOverlay is the model).
6. Pinia-only overlays that self-gate (QuickConnect/TelemetryConsent shape) mount always and decide inside — no route surgery, no conditional boot.

## Verification (both shapes)

```bash
npm run typecheck && npm run lint
npx vitest run --no-file-parallelism tests/unit/docsTestListings.test.ts
npx vitest run --no-file-parallelism tests/unit/main.test.ts
npx vitest run   # full suite, serial per repo law
```

If the mount set changed, also re-derive the README overlay counts from `grep -c "createApp" src/main.ts` logic baked into the gate — the gate failure message names the exact line to fix.
