---
paths:
  - src/api/**
  - src/stores/**
  - src/quickconnect/**
  - src/pages/**
---

# API Conventions

- This repo owns NO HTTP client. REST goes through `@phlix/ui`'s exported `ApiClient` — construct it with the base URL from `useApiBase()` (pattern: `src/pages/AudioTracksPage.vue` `new ApiClient({ baseUrl })` + `client.get<PlaybackInfoTracksResponse>(...)`). Any `fetch`/client outside these seams is a bug unless it is one of the two sanctioned exceptions at the bottom.
- Full versioned paths (`/api/v1/...`) are written INLINE, as literals, in the `client.<verb>('…')` call — the scanner pins exactly that receiver shape, and indirection reads as blindness (the raw-literal sweep in the gate cross-checks it). Query values go through `URLSearchParams` / `encodeURIComponent`.
- **Route-manifest gate**: `tests/unit/routeManifest.gate.test.ts` pins every request URL the client can put on the wire tuple-exact against the vendored `tests/fixtures/server-route-manifest.json`, with per-file site counts. Coverage is a PIN, NOT A PROMISE: adding, moving or removing a request site means updating that file's count in the SAME commit.
- Era law: prefer EXISTING served endpoints — the manifest is the record of what the client may call. A genuinely new server route is a multi-repo wave (phlix-server + contracts), never smuggled in through a client commit.
- Wire shapes are snake_case; parse once at the call-site boundary into a trusted camelCase shape (pattern: `src/quickconnect/quickConnectClient.ts`), never scatter ad-hoc field digs downstream.
- There are no manager classes. Orchestration lives in Pinia stores (`src/stores/`) and pure dispatchers (`src/syncplayDispatch.ts`). Shared singletons for production + factory functions for tests (pattern: `useRequestsStore()` / `createRequestsStore()`).
- Dedup is ONCE: ref-counted request coalescing through `src/api/useRequestsStore.ts` with the T-07 `++gen` / `gen !== cur` generation guard. TN-8 hard law — one race-defense mechanism; never introduce a second cache or a second generation idiom (S519 no-second-cache precedent holds).
- Auth/session: tokens belong to `@phlix/ui`'s auth store. New surfaces hand tokens ONLY to the existing `useAuthStore().setTokens` seam (pattern: `QuickConnectPanel`); no second token store, no local 401-retry machinery.
- Device identity is one seam: `buildPhlixHeaders({ deviceType: 'samsung-tizen' })` wired in `src/main.ts`; the SERVER maps device→quality. Do not reintroduce a client-side device profile or bitrate/codec table.
- Sanctioned off-manifest exceptions, closed-set: the hub-relay WebSocket (`src/api/hubRelay.ts` — token rides the `Sec-WebSocket-Protocol: bearer, <token>` subprotocol because a TV webview cannot set headers) and the LAN-discovery plain-`fetch` GET of the unauth root `/health` (`src/discovery/lanDiscovery.ts` / `connectScan.ts`, deliberately invisible to the scanner, keeps the site scan unchanged). Do not "add a request site" by going under the scanner's radar.
