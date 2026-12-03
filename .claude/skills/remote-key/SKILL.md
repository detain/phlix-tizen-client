---
name: remote-key
description: Wires a new Samsung Tizen remote action in the Vue 3 client — KEY_MAP entry + classification + getDisplayName in src/remote/KeyMapping.ts, the consumer branch in wireTizenBridge (src/tizenBridge.ts) or a remoteManager.on('action') subscriber, 2020+ key registration in src/remote/registerKeys.ts when the physical button is not DOM-delivered, and the vitest pins updated in the same commit. Use when user says 'add remote key', 'handle MediaPlayPause', 'map color button', 'wire a new remote action', or modifies src/remote/** or src/tizenBridge.ts. Do NOT use for spatial-nav candidate visibility (that is src/spatial/focusCandidates.ts), gamepad mapping (src/remote/gamepadBridge.ts), or digit-buffer/typing-target semantics changes (src/remote/DigitBuffer.ts — ONE buffer law).
paths:
  - src/remote/**
  - src/tizenBridge.ts
---
# Remote Key Wiring (Vue 3 / TypeScript)

## Critical

- **All key input flows through the `RemoteManager` singleton** (`src/remote/RemoteManager.ts`), which captures `keydown`/`keyup` on `document` and emits `'keydown'`/`'keyup'`/`'action'`; `on()` returns an unsubscribe. Never add a raw `keydown` listener anywhere else — rogue listeners keep firing while the surface logic expects the single action channel.
- **Codes are numeric Tizen `event.keyCode` values**, not `event.key` strings; Samsung codes are non-standard (BACK `10009`, YELLOW `405` — the only live color code, RED/GREEN/BLUE `403`/`404`/`406` deliberately unmapped by M-TIZEN-09, PLAY_PAUSE alias `10252`, CHANNEL_UP/DOWN `427`/`428`). Look up the official Samsung Tizen TV keycode table — never guess — and grep `KEY_MAP` for the integer to confirm uniqueness (a duplicate silently overwrites).
- **Classification truth is pinned by `tests/unit/KeyMapping.test.ts`.** Arrows/ENTER are deliberately NOT repeatable/immediate/handled (spatial nav + native focus own them); digits are handled by the shared buffer path (`isDigit`), never immediate/handled; an action in neither repeatable nor immediate dispatches nothing unless `isSilentAction` swallows it on purpose. Read the current predicates before classifying — do not copy stale folklore.
- **2020+ physical keys need registration**: media-transport / channel / color / Info keys never reach the webview until `tizen.tvinputdevice.registerKey` names them — the single place is `REMOTE_KEYS` in `src/remote/registerKeys.ts` (paired release on teardown, invoked from `installTizenBridge`). `app/config.xml` already grants `tv.inputdevice`; a key addition must be a ZERO-manifest-delta change (TN-2: privileges fold with their feature, never pre-added).
- **BACK changes go through the ladder**, never a direct handler: `src/remote/backPolicy.ts` (`decideBackRung`: `row-snap → modal-close → history-back → exit-app`). A new closable surface registers as a topmost-first `BackLayer` behind `wireTizenBridge`'s injectable `back` seams.

## Instructions

1. **`src/remote/KeyMapping.ts`** — add `code: 'ACTION_NAME'` (SCREAMING_SNAKE, matches the switch vocabulary — case-sensitive) in the fitting comment group; classify it per the Critical above; add the `getDisplayName` label (the voice default-command law pins entries to actions having display names — a voice-reachable action needs one).
2. **Consumer** — for transport/player/router semantics, branch inside the pure `wireTizenBridge` mapping in `src/tizenBridge.ts` (it is fakeable; effects stay behind its injected seams); for a surface-specific action, subscribe via `remoteManager.on('action', …)` in the owning component/store and UNSUBSCRIBE on teardown. Handlers check state first (route/playing) exactly like the existing arms, and honour the `repeat` flag for held keys.
3. **Registration** — if the physical button is 2020+ only, add its `tvinputdevice` name to `REMOTE_KEYS` (`src/remote/registerKeys.ts`).
4. **Tests in the SAME commit** — extend `tests/unit/KeyMapping.test.ts` (mapping + classification + display name), `tests/unit/tizenBridge.test.ts` if bridge semantics moved, `tests/unit/registerKeys.test.ts` if the registration list changed. Request-site law still applies: key wiring mints ZERO request sites, so the route-manifest scan count must stay untouched (`tests/unit/routeManifest.gate.test.ts` stays green).

## Verify

```bash
npm run typecheck && npm run lint
npx vitest run --no-file-parallelism tests/unit/KeyMapping.test.ts
npx vitest run --no-file-parallelism tests/unit/tizenBridge.test.ts
npx vitest run   # full suite, serial per repo law
```

## Common Issues

- **Key logs but nothing fires**: mapped in `KEY_MAP` but absent from every dispatch predicate — see the classification Critical; add to the correct one deliberately.
- **Action repeats 10×/s**: classified repeatable when it should fire once (transport/color). Classification is observable behavior on a TV — choose on purpose.
- **Works in the browser, dead on a 2020+ TV**: the physical key was never registered — step 3.
- **`mapKeyCode` returns `UNKNOWN_<code>`**: the integer is missing or typo'd; grep for it.
- **Voice stopped matching**: the command list binds to `getDisplayName`/existing ActionNames — a rename must rotate both sides in the same commit (`tests/unit/voiceControl.test.ts` pins it).
