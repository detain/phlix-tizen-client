---
name: api-endpoint
description: Adds a new server REST call site in the Vue 3 Tizen client through @phlix/ui's ApiClient — an inline full-versioned '/api/v1/...' literal in a client.<verb>() call, snake_case wire parsed once into a trusted shape, with the route-manifest fixture updated (tuple + per-file site count) in the same commit. Use when user says 'call a new endpoint', 'add an API request', 'fetch new server data', or adds request code under src/api/, src/stores/, src/pages/, src/quickconnect/. Do NOT use for hub-relay WebSocket changes (src/api/hubRelay.ts), LAN-discovery probes (src/discovery/ — plain fetch, deliberately out-of-scan), or server-side endpoint implementation (that is the phlix-server repo).
paths:
  - src/api/**
  - src/stores/**
  - src/pages/**
  - src/quickconnect/**
---
# Phlix Tizen Request Site (Vue 3)

## Critical

- **There is no local ApiClient class.** HTTP runs through `@phlix/ui`'s exported `ApiClient`, built from the base URL at `useApiBase()` — copy the existing shape: `const client = new ApiClient({ baseUrl })` then `client.get<…>('/api/v1/…')` (live models: `src/pages/AudioTracksPage.vue`, `src/telemetry.ts`, `src/quickconnect/quickConnectClient.ts`).
- **Every request literal is inline and fully versioned** (`'/api/v1/...'`) inside the `client.<verb>('…')` call. `tests/unit/routeManifest.gate.test.ts` scans exactly that receiver shape and cross-checks raw-literal blindness — a path assembled through a helper or a dynamic prefix goes RED on the sweep.
- **The manifest is a pin, not a promise**: adding, moving or removing a request site means editing `tests/fixtures/server-route-manifest.json` in the SAME commit — the URL tuple AND that file's per-file site count. The gate asserts totals; partial coverage can never read as full.
- **Era law — no new server routes from this side**: prefer EXISTING served endpoints (grep the manifest fixture first). If the server genuinely lacks the route, that is a phlix-server (+ contracts) multi-repo wave; do not client-cite a route that does not ship.
- **Zero new auth/token plumbing**: bearer/session/header mechanics ride `buildPhlixHeaders` from `src/main.ts` and the ui client; tokens only ever enter via `useAuthStore().setTokens`. 401 handling lives upstream.
- **No second cache, no second race guard**: repeated/overlapping reads coalesce through `src/api/useRequestsStore.ts` (ref-counted, `++gen`/`gen !== cur` generation idiom — TN-8: the ONLY race defense).

## Instructions

1. **Confirm the route ships** — grep the manifest fixture for the exact tuple (`METHOD /api/v1/…`). Absent → stop; that is a server wave, not this skill.
2. **Add the call at the lowest layer that owns the data** — a store action (`src/stores/`) or the page/loader that consumes it. Parse the snake_case wire ONCE at the boundary into a typed camelCase shape (model: `quickConnectClient.ts`'s single trusted parse); downstream code never digs raw fields.
3. **Rotate the pin in the same commit** — add the tuple to `tests/fixtures/server-route-manifest.json` and bump the owning file's per-file site count there; the gate header records the scan total's history, so expect the total to move exactly with your sites.
4. **Test with a fake client** — structurally-typed `fetcher`/client double pinning method, path, and parsed shape (wire-shape suites: `tests/unit/TrackWireShape.test.ts`, `tests/unit/RouteWireShape.test.ts` as models). Never hit a real server from unit tests.

## Verify

```bash
npx vitest run --no-file-parallelism tests/unit/routeManifest.gate.test.ts
npm run typecheck && npm run lint
npx vitest run   # full suite, serial per repo law
```

## Common Issues

- **Gate reds with a blindness/pin-count message**: your literal escaped the scanner shape (built path, wrong receiver) or the fixture count lagged — fix the call shape, don't relax the gate.
- **Double-fetch on re-drill / button mashing**: the reads bypassed `useRequestsStore` — key the coalescing on `JSON.stringify(args)` per the store's contract.
- **"But I tested it against the live server"**: unit suites stay hermetic; live-box verification is a deploy-time step, not a vitest pin.
