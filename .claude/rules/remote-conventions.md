---
paths:
  - src/remote/**
  - src/tizenBridge.ts
  - src/SpatialNavHost.vue
  - src/spatial/**
  - src/voiceControl.ts
---

# Remote Control Conventions

- ALL TV-remote input flows through the `RemoteManager` singleton (`src/remote/RemoteManager.ts`): it captures `keydown`/`keyup` on `document` and emits `'keydown'` / `'keyup'` / `'action'`; `on()` returns an unsubscribe. No module attaches its own raw `keydown` listener. Sole producer exception: `src/remote/gamepadBridge.ts` (dev/QA only) which FEEDS the same pipeline via synthetic document key events — it never listens, and with no Gamepad API present it installs nothing (browser/TV boot byte-identical).
- Key codes live in `src/remote/KeyMapping.ts` as numeric Tizen `event.keyCode` keys — Samsung codes are non-standard (BACK `10009`, PLAY `415`, STOP `413`, PAUSE `19`, FF/REW `417`/`412`, colors `403`–`406`, PLAY_PAUSE alias `10252`, CHANNEL_UP/DOWN `427`/`428`). Never guess: consult the Samsung keycode table and grep `KEY_MAP` for the integer first (duplicates silently overwrite).
- A new action is one coordinated change: `KEY_MAP` entry + classification + a `getDisplayName` label in `KeyMapping.ts` (the voice-command law pins every default command to an EXISTING ActionName via `getDisplayName` — no forked label table), then the consumer branch in `wireTizenBridge`'s action map (`src/tizenBridge.ts`) or a long-lived `remoteManager.on('action', …)` subscriber that unsubscribes on teardown.
- Classification truth (as pinned by `tests/unit/KeyMapping.test.ts`): arrows/ENTER stay in `KEY_MAP` for logging but are NOT repeatable/immediate/handled — spatial nav + native focus own them. Digits `48`–`57` are never immediate/handled — typing targets pass through byte-identical ("1984" law, `isTypingTarget`), everything else feeds the ONE shared `src/remote/DigitBuffer.ts` which drains as a single `DIGIT_COMMIT` action; `RemoteManager` is the buffer's only importer (ONE buffer law).
- 2020+ physical keys (media transport, channel, color, Info) are NOT delivered to the webview until registered: extend `REMOTE_KEYS` in `src/remote/registerKeys.ts`; `installTizenBridge` registers at app-ready and releases the paired teardown. `tv.inputdevice` is already in `app/config.xml` — key registration is a zero-manifest-delta change; new privileges fold in only with their feature (TN-2), never pre-added.
- BACK is never a bare `history.back()` — it walks the four-rung ladder in `src/remote/backPolicy.ts` (`row-snap → modal-close → history-back → exit-app`, strict order) through `wireTizenBridge`'s injectable `back` seams. Closable surfaces register as topmost-first `BackLayer`s; YELLOW pushes the pre-open `activeElement` onto the LIFO `createLayerFocusStack` so BACK restores it. On the `player` route, `history-back` still means `closePlayer()` + back.
- D-pad browsing is `useSpatialNav` (from `@phlix/ui`) gated in `src/SpatialNavHost.vue`: enabled for `tv` prefs, off on the `player` route and while the quality flyout owns the arrows. The candidate pool is kept by `src/spatial/focusCandidates.ts` (the ui `focusableRegistry` has no upstream producer at the pinned bundle — registration happens at the engine boundary, entries stamped `data-focusable="auto"`, `tabindex` never written, focus never moved). Interactive rows must be real `<button>`/`<a>`/focus-trap-selector elements to be remote-reachable.
- Held keys: the `repeat` boolean rides the action payload — accelerate transport (FF/REW) on repeat, exactly like the existing bridge handlers.
- Tests are vitest, flat under `tests/unit/`: `tests/unit/KeyMapping.test.ts`, `tests/unit/RemoteManager.test.ts`, `tests/unit/registerKeys.test.ts`, `tests/unit/backPolicy.test.ts`, `tests/unit/DigitBuffer.test.ts`, `tests/unit/tizenBridge.test.ts`, `tests/unit/gamepadBridge.test.ts`, `tests/unit/voiceControl.test.ts`. Single file: `npx vitest run --no-file-parallelism tests/unit/KeyMapping.test.ts`.
