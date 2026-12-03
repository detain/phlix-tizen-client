---
paths:
  - src/pages/**
  - src/tracks/**
  - src/stores/**
  - src/syncplayDispatch.ts
---

# Player Conventions

- The player itself lives in `@phlix/ui`'s bundled PlayerPage chunk. This repo is a CONSUMER: talk to it through `usePlayerStore` (`setCurrent()`, `play()`, `closePlayer()`, `seekBy()`, `setSubtitle()`, the `playing` flag). Never import or wrap `hls.js` here, never render a second `<video>`.
- **No player-route host twins.** `UpNextOverlay`, `SleepTimerOverlay`, `ChapterOverlay`, `SkipIntroOverlay` and `PiPController` were all DELETED (S501 T-04/T-06, RT-100/RT-101): the vendored player already bundles its own operable chapters / skip / marker-timeline / PiP / timer surfaces, and a host-side duplicate is unreachable by the remote while still polling player position for the app lifetime. If a player surface seems missing, the fix goes upstream in phlix-ui — not into a new overlay here.
- HLS tuning lives in EXACTLY one place: `TIZEN_HLS_CONFIG` in `src/main.ts`, passed as `createPhlixApp({ playerHlsConfig })` (RAM-bounded for the TV). Do not fork player configs elsewhere; do not tune in the ui package.
- Subtitles dispatch by `track.language` through the player store's `setSubtitle` — NOT by wire id (see `tests/unit/TrackWireShape.test.ts` and `TrackApplyBoundary.test.ts` for the shape + boundary laws).
- Audio-track switching is NOT client-applicable: selecting a row marks the remembered choice under the named refusal `AUDIO_TRACK_APPLY_UNSUPPORTED_UI_STORE` in `src/pages/AudioTracksPage.vue`. Do not fake live audio switching; keep the refusal named and pinned by `tests/unit/TrackApplyBoundary.test.ts`.
- Track preferences persist through `src/stores/useTrackPreferenceStore.ts` — per-item `localStorage` plus a best-effort single-field `PUT /api/v1/users/me/settings`; ladder defaults resolve through the pure `src/tracks/languageLadder.ts`. No new server routes (era law — see api-conventions).
- Hub-relay play: `src/syncplayDispatch.ts` resolves the delivered bare media id (`GET /api/v1/media/{id}`) then `setCurrent()` + `play()`. Unresolved commands are NOT consumed; superseded resolutions drop via the generation guard; a command older than `PENDING_COMMAND_MAX_SKEW_S` is consumed-unplayed (`onStale`). See `tests/unit/syncplayDispatch.test.ts`.
- Remote→player mapping is the bridge's job: `wireTizenBridge` (`src/tizenBridge.ts`) is the only place remote `'action'` events touch the player store (see remote-conventions). Pages never subscribe to raw key events.
