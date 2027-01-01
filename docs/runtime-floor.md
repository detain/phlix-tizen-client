# Runtime engine floor — the canonical contract

**The repo's supported runtime contract is Chromium ≥ 85.**

This document is the single canonical statement of the Tizen widget's engine
floor (M-TIZEN-03 / review `tizen__crossfe.md` M1). Every figure below was
**measured from the committed bundle** (`package/assets/` + `index.html`), not
from marketing tables or remembered spec history. The enforceable version of
the contract is the tripwire test
[`tests/unit/distApiFloor.test.ts`](../tests/unit/distApiFloor.test.ts), which
re-asserts these figures on every CI run.

**Current anchor.** The API and CSS censuses are re-stamped at the current pin
era — `@phlix/ui` `github:detain/phlix-ui#v1.1.2` (with `@phlix/contracts`
`#v0.5.9` and `@phlix/syncplay` `#v0.1.11`). The chunk census has been
re-grepped at every settle since (count method: `git ls-files package/assets |
grep '\.js$' | wc -l`; zero `.js.map` are committed); the chain, one bullet
per wave, every figure verbatim from where it stood:

- `dc6f401` era: **161 JS chunks and 7 CSS files** in `package/assets/`.
- Re-grepped 2026-12-08 at master 996bda03: **160 JS chunks and 7 CSS files**
  (the 2026-12-08 advisory-set package/ regeneration settled one chunk lower;
  the CI-sweep-1208 contracts #v0.5.9 re-pin rotates 7 entry/page chunk hashes
  with the count unchanged).
- Re-grepped 2026-12-12 at the `#v1.1.0` re-vendor (PLATE2-TIZEN): **198 JS
  chunks and 7 CSS files** (ui 1.1.x's session/library/wave module growth
  widens the lazy-route surface by 38 chunks; entry chunk now
  `index-DRlXxMwR.js` — the entry re-hashed a final time when the #v1.1.0
  era-cite docblock rebuild cascaded 9 JS chunk names + the SubtitleTracksPage
  css, content-token census unchanged).
- Re-grepped 2026-12-16 at the DEP-WAVE-1216 settle: **144 JS chunks and 7 CSS
  files** (the owner's 2026-12-16 "updated libs" lock churn c8aa1a51 re-shaped
  rolldown chunking — ui's lazy-page surface merged into shared carriers,
  naming the ui dist files no longer emits as separate chunks — and the
  ratified `#v0.1.8` syncplay hoist retired to root `#v0.1.10`; the committed
  `package/` was stale against its own lock at the base (origin Build
  freshness gate red at c8aa1a51) and is re-vendored from a clean `npm ci`
  build at this leg; entry chunk now `index-DhK7Nk9n.js`; entry css
  `index-CrDjfip5.css` UNMOVED at 480,091 bytes; the transport-duplication
  guard re-derived from measured red — BOTH enum mints now ride the single
  `index-*` carrier, laws in `syncplayTransportDuplication.test.ts`).
- Re-grepped 2026-12-16 at the tidizen rider `#v0.1.11` re-pin: **144 JS
  chunks and 7 CSS files** held (17 chunk names rotate as the root syncplay
  material re-mints from `#v0.1.11`; the wire-token set diff
  `#v0.1.10`↔`#v0.1.11` measured empty — MessageType included; entry chunk
  now `index-DZLI4NKI.js`; entry css `index-CrDjfip5.css` UNMOVED at 480,091
  bytes; the lockwalk ledger re-ratifies the single published-ui@1.1.0-edge
  `#v0.1.10`-vs-root `#v0.1.11` declaration divergence while materialization
  stays flat).
- Re-grepped 2026-12-16 at the uitiz `#v1.1.1` stamp-only re-pin: **144 JS
  chunks and 7 CSS files** held (137 asset names rotate as the ui payload
  re-materializes at the v1.1.1 peel; entry chunk now `index-BjNtBnUa.js`;
  entry css `index-CrDjfip5.css` UNMOVED at 480,091 bytes; distApiFloor /
  syncplayTransportDuplication / i18n-locale censuses GREEN on the new bytes
  with ZERO measured red — the px-grammar + dist-only release leaves every
  content-token census unchanged).
- Re-grepped 2026-12-27 at the S-sp-020 `#v1.1.2` re-vendor: **144 JS chunks
  and 7 CSS files** held (76 asset names rotate as the ui payload
  re-materializes at the v1.1.2 peel; entry chunk now `index-DDwBnBRd.js`;
  entry css renames `index-CrDjfip5.css`→`index-5-MOLMw3.css` at 481,803
  bytes (+1,712 — the vendored `.similar-modal__retry` trio from phlix-ui
  `23ed7fdec`, the music-bar first/last pair and the RTL `:lang` usermenu trio
  from `71b884698`); `:focus-visible` 172→**173** — the one retry ring arm;
  `crypto.randomUUID` 9→**10** tokens / call census 2→3 — the `LiveTvPage-`
  chunk's S-admin-017 series-rule mint (phlix-ui `2d3f80ac6`), shim-safe by
  bootstrap order + user-action leg + the default-off `VITE_PHLIX_TV_ADMIN`
  gate; every other machine-pinned figure HELD from measured green; the
  lockwalk `RATIFIED_HOISTS` ledger RETIRES EMPTY at this settle — the v1.1.2
  cut publishes ui's `@phlix/syncplay` edge at #v0.1.11, equal to the root
  pin).
- Re-grepped 2026-12-31 at S-tizen-014 (finding tizen-019) + the regen it
  forced: **138 JS chunks and 7 CSS files** — the six ui-internal duplicate
  locale MESSAGES twins (the `de-DDcy_Gh0-Dp_blAKF.js` family, 259,777 B
  byte-identical to the vendored copies) left the graph via the
  `phlix-ui-locale-messages-dedup` alias leg in vite.config.ts (ui's loader
  specifiers resolve onto the vendored modules; the error-catalog family
  stays, unique + referenced by ui's error seam). The committed package/ was
  stale vs src (S-tizen-003/019/029/037/041 landed without a re-package), so
  this regen also adopts their shipped bytes: entry chunk
  `index-BhoAS5gM.js`→`index-DHQqyv35.js` (346,300→353,846 B), entry css
  `index-8Pp1h1pj.css`→`index-JQ-9FA_e.css` (481,803→483,253 B). Three
  census figures moved, all from measured red: `:focus-visible` 173→**175**
  and `inset:` 46→**47** (the S-tizen-003 exit-confirm scrim + two button
  ring arms), Error-cause options-bag 3→**4** (the S-tizen-019
  malformed-JSON parse-boundary wrap). aspect-ratio 36, accent-color 6,
  color-mix 75, 100dvh 12, randomUUID 10, hasOwn 6 all HOLD. Net assets
  payload 3,746,155→3,495,374 B (−244.9 KiB; the dedup leg alone reclaims
  253.7 KiB ≈ the finding's ~254, the entry/css growth of the adopted
  stale-src lanes rides the same regen).

The bundle grew from the esbuild-era 35 JS chunks measured at the
syntax baseline `1d37585` (2026-10-29) to 97 at the 2026-11-11 vite 8 wave
(rolldown emits finer-grained chunks — no surface change), to 160/161 through
the lazy-route/locale re-vendor waves, to 198 with the 2026-12-12
`#v1.1.0` re-vendor, down to 144 at the 2026-12-16 DEP-WAVE-1216 settle
(rolldown re-shape collapsed the per-vendor-file chunk naming into shared
carriers — no surface change, graph topology only), and to the current 138 at
the 2026-12-31 S-tizen-014 locale-dedup (the six byte-identical ui-internal
MESSAGES twins stop being emitted — a real payload reclaim, not topology
shuffle).

**Reading this document.** Table cells state the current claim only. Every
per-wave movement — each number change, its date, and its attribution,
including the full RT-107 `color-mix()` adjudication — is recorded in
**Appendix A: Re-measurement log**. No figure in a cell is self-standing
history; history is the appendix's job.

## Why the three old artifacts did not triangulate

| Artifact | It says | What it actually controls |
|---|---|---|
| `vite.config.ts` `build.target: 'chrome100'` | "build target chrome100" (README) | esbuild **syntax ceiling** only: lowers nothing Chrome 100 already has. It never polyfills nor forbids **runtime APIs**, and it passes ≥85 syntax through unlowered. |
| `app/config.xml` `required_version="6.5"` | Tizen platform floor for install | A **Tizen platform version**, not a Chromium version. This repo has never established (and does not fabricate) a Tizen↔Chromium mapping table for 6.5-era webviews. The admission gap that leaves — install floor below engine floor — is adjudicated, not ignored: see the decision record below. |
| `src/polyfills.ts` header | field includes "older Samsung Tizen webviews (pre-Chrome 98)" | Honest field intel — the population the ≥ 85 contract is sized for. |

The enforceable contract is therefore code-level: **what the shipped bundle
actually calls**, pinned by census below. Chromium ≥ 85 sits below every webview
the repo has ever admitted to fielding support for, and above the 2020-era
engines the dist provably does not use.

## Decision record — the install floor vs. the engine floor (TIZEN-017)

The manifest's install gate — `app/config.xml` `required_version="6.5"`,
mirrored into `package/config.xml` byte-equal except the single T-02 mirror stamp line — and this contract's engine
floor (Chromium ≥ 85) are **different axes**. Their relationship was stated
only by refusal to map; it is adjudicated here so the admission is conscious,
not a silent divergence.

1. **What each controls.** `required_version` is a Tizen *platform* version:
   the minimum OS release under which the store/sideload path will install the
   widget. Chromium ≥ 85 is a *runtime engine* contract on the shipped bytes,
   enforced by the censuses below and the tripwire. This repo has never
   measured a Tizen↔Chromium mapping and does not fabricate one, so no
   arithmetic between the two lines exists here to raise or lower anything —
   the manifest stays engine-silent (distApiFloor claim-side L1) and the value
   stays the pinned literal.
2. **The admitted gap is accepted knowingly.** 6.5-era field devices are
   plausibly pre-85 (the finding's 79-era intel is vendor-side and unverified
   here, exactly why the mapping law exists). Such a device installs and does
   not run: the entry chunk hard-stops on its first logical-assignment token —
   a deterministic parse halt showing nothing past the HTML/CSS shell, never
   silent misbehavior or a security-degraded render. The floor law
   (polyfills, guard twins, inert pins, the `[data-tv] :focus` fallback) is
   load-bearing precisely for the *supported* population — engines ≥ 85 that
   the manifest admits with room to spare — and the contract never promised
   the install gate would enforce it.
3. **Why no raise in this step (the decision).** Raising the install floor is
   an owner-visible store-compatibility change: it retroactively strands
   admitted lower-firmware installs. Worse, any raised value would itself be
   an implicit engine claim — "platform N installs" only reads as "≥ 85" if the
   candidate's minimum engine is *known* to clear the floor, and asserting that
   knowledge unpinned is precisely the fabricated mapping L2 exists to redden.
   The shipped alternative is therefore the docs decision record you are
   reading: the pair stays byte-equal at 6.5 except the single T-02 mirror stamp line, the manifest gains a pointer
   comment beside the row, and the gap becomes documented adjudication.
4. **Co-rotation law for any future raise.** A raise is admissible only with
   all of, in one attributed change: (a) measured or vendor-authoritative
   evidence that the candidate platform value's minimum engine clears ≥ 85;
   (b) an owner ruling on the store-compatibility effect; (c) rotation of the
   `tests/unit/distApiFloor.test.ts` L1 literal pin, the README
   `required_version` mentions, the caliber mirrors (AGENTS.md/CLAUDE.md), this
   table's row, and a dated Appendix A entry. A lone edit to either
   `config.xml` is prevented by the claim-side trio that already governs it.

## Measured census

### Parse level (syntax)

These figures are the baseline measurement (master `1d37585`, 2026-10-29). The
tripwire pins the three rows that set the floor as **inequalities** (≥100 / ≥0
/ =0), so bundle growth never silently rotates them; the two below-floor rows
carry no pin by design. Movement is attributed in Appendix A.

| Marker | Engine | Count in dist | Status |
|---|---|---|---|
| `\|\|=` / `&&=` / `??=` (logical assignment) | Chrome **85** | 530 / 37 / 1 (baseline) | **Sets the real parse floor.** Present by design; esbuild's chrome100 ceiling does not lower them. |
| class static blocks `static {}` | Chrome 94 | 0 | Absent — pinned exact. |
| BigInt literals `10n` | Chrome 104-era | 0 | Absent — pinned exact. |
| private brand check `#x in y` | Chrome 84 | 0 | Absent — pinned exact. |
| `?.` / binary `??` | Chrome 80 | 804 / 548 (baseline; own grep `?\.` and `??` not followed by `=`) | Below floor — no pin needed. |

### Runtime APIs above 85

Sites/Treatment cells state the current (#v1.1.0) claim; the waves each figure
crossed are in Appendix A.

| API | Engine | Sites | Treatment |
|---|---|---|---|
| `Array.prototype.at` | Chrome 92 | **3 live calls** — all `.at(-1)` in the vendored ui `PosterPicker` chunk. | **Polyfilled** in `src/polyfills.ts` (guard + `defineProperty`, non-enumerable). The call sites are vendored minified JS; the client-side polyfill point is the only place they can be cured. |
| `crypto.randomUUID` | Chrome 92 | **10 tokens** at the #v1.1.2 pin — per-chunk map below. | **Polyfilled** in `src/polyfills.ts` — RT-106; shim law, tripwire rotation and the `deviceId` ladder below. |
| `structuredClone` | Chrome 98 | 2 tokens — **both are the install guard itself** in the entry chunk; zero raw call sites. | Polyfilled in `src/polyfills.ts`. |
| `toSorted` / `toReversed` / `toSpliced` | Chrome 110 | 2 tokens each, all in ONE shared lazy chunk (the `Icon-*` chunk): one Vue 3.5 reactive-array patcher **def** + its internal native call on the raw-clone receiver. | **Inert** — zero external callers (`\.NAME\(` outside the def body = 0). Pinned def-shape + one-chunk location law by the tripwire (host resolved by content, hash-agnostic); a future live caller reddens the census. |
| `findLast` / `findLastIndex` | Chrome 97 | 4 / 2 tokens — Vue patcher defs (string-delegating, no dotted native call form). | **Inert** — pinned identically. |
| `Error(msg,{cause})` options bag | Chrome 93 | **3 live sites** at the #v1.1.0 pin (was 2 through #v1.0.3): the hls.js chunk (error-formatting helper), tizen's own SyncPlay REST timeout error (`useSyncPlayStore` src, entry-resident), and — new at v1.1.0 — the vendored ui `useSyncPlayStore-` chunk's own REST timeout wrapper carrying the same `{ cause }` shape. | **Graceful-degradation exception**: below 93 the constructor ignores the options argument — the `Error` still constructs; only the cause chain is lost. Non-crashing, non-control-flow. Pinned count=3 with per-chunk legs (hls = 1, entry = 1, vendor store chunk = 1); an increase — or a leg moving — means a new cause site arrived → re-adjudicate. Arrival history: Appendix A. |
| `Object.hasOwn` | Chrome 93 | **6 live calls** at the #v1.1.0 pin — per-chunk legs below. | **Polyfilled** in `src/polyfills.ts` — RT-087; shim shape and pinning below. |

**`crypto.randomUUID` — per-chunk token map.** 10 tokens at the #v1.1.2 pin
(2026-12-27 re-vendor; 9 at #v1.1.0→#v1.1.1, was 8 through #v1.0.3): entry 6
(4 web-/tizen-deviceId guarded ternaries + 2 shim-install tokens) + hls chunk 1
(try/catch-guarded with a Blob-URL fallback) + vendored `usePreferencesStore-`
chunk 2 (a typeof-guarded `randomUUID` call and its guard token, with the same
RFC-4122 `crypto.getRandomValues` fallback posture as the entry shim) +
vendored `LiveTvPage-` chunk 1 (the S-sp-020-era arrival: ui `2d3f80ac6` mints
`series_id:crypto.randomUUID()` in the create-rule submit leg — a USER-ACTION
path behind the title/channel validation, executing long after the bootstrap
shim install, and the whole page rides the default-off `VITE_PHLIX_TV_ADMIN`
flag so a stock widget never loads the chunk; the whole-bundle call census
moved 2→3 with it); the `Menu-` lazy chunk moved 1→0 — upstream retired the
unguarded `const baseId = crypto.randomUUID()` site in Menu's setup at v1.1.0,
so no live unguarded call remains in the bundle. (r1 erratum 2026-12-12: this
row was first stamped at 7 — the per-prefix legs (entry/Menu/hls) were pinned
but no whole-bundle per-file token map was taken, so the guarded
`usePreferencesStore-` pair rode in uncounted; the exact per-chunk map is
machine-pinned in `tests/unit/distApiFloor.test.ts` from this wave and the
dated erratum rides the CHANGELOG.)

**`crypto.randomUUID` — treatment.** On the admitted 85–91 population the
unguarded Menu TypeError unmounts every Menu subtree (player
quality/captions/speed, UserMenu, MediaCard context menus, Libraries), so the
`.at` precedent applies: vendored call sites cannot be edited client-side, the
shim (RFC 4122 v4 over `crypto.getRandomValues`, which Chrome has had since v1)
installs at the sanctioned point. The tripwire pinned the per-chunk census plus
the unguarded-Menu discriminator `/crypto\.randomUUID\(\),/` count=1 until
upstream retired that call: at the #v1.1.0 pin the arm rotated — with
attribution, per the arm's own retirement clause — to a whole-bundle call
census `/crypto\.randomUUID\(\)/` count=2 (the entry's guarded-ternary site +
hls's try/catch site, both shim-safe by shape); 2→3 at the #v1.1.2 re-vendor
(2026-12-27, S-sp-020 wave) with the `LiveTvPage-` arrival above — still zero
unguarded-at-bootstrap calls; the Menu chunk pin moved 1→0 and the install
stays as standing insurance for the next unguarded arrival. Client-owned
`src/deviceId.ts` does not lean on this shim alone: since S-tizen-43
(phlix-tizen-054) it carries its own availability ladder — native `randomUUID`
(Chrome 92) → rejection-sampled `crypto.getRandomValues` base36 id (Chrome
1-era, so the whole ≥ 85 population gets an entropy-backed device id even
without the shim) → timestamp+counter tail that is now strictly
OUT-of-contract (no admitted engine lacks `getRandomValues`). That cure is
src-only; every committed-bundle figure in this row is unchanged by it.

**`Object.hasOwn` — per-chunk legs.** 6 live calls at the #v1.1.0 pin (was 3
through #v1.0.3): 3 inside pinia 4's shipped dist in the `pinia-` lazy chunk
(leg HOLDING — chunk renamed by unrelated content), plus 1 each in three ui
page chunks (`LibrariesPage-`, `TasksPage-`, `TranscodingSettingsPage-`) that
gained `Object.hasOwn` own-key guards in the 1.1.x wave; the entry carries only
the call-free install-guard token. All six ride safely behind the bootstrap
install — lazy chunks cannot evaluate before it.

**`Object.hasOwn` — treatment.** Call sites are dependency-minified JS (same
constraint as `.at`/`randomUUID`), so the shim installs at the sanctioned
point: `Object.defineProperty(Object, 'hasOwn', …)` delegating to
`hasOwnProperty.call` — ES1 building block, spec-equivalent own-property
answer, identical TypeError domain (`null`/`undefined` target). Census (now
with per-arrival legs + zero-elsewhere loop) + install shape pinned by the two
RT-087 tests; how it went live: Appendix A.

The `toSorted`-class Vue defs delegate to the **native** method on a raw clone,
so if any code ever calls them on a reactive array below 110 the call throws
`TypeError`. The tripwire counts and shape-pins them precisely so a re-vendor
that turns one live cannot pass green.

### CSS features above 85 (review M9)

The same floor applies to the shipped stylesheet — an unsupported selector or
property in modern CSS drops **the whole rule**, silently. The census reads the
committed stylesheets hash-agnostically: exactly one `index-*.css` until the
TIZ-S21 lazy-route split, now the entry stylesheet plus per-lazy-page sidecar
`.css` files, summed across all of them. Current figures were re-measured
2026-12-12 at the #v1.1.0 pin (PLATE2-TIZEN re-vendor — the census-era wave
that moved 9 figures at once); every earlier count held through the
v0.99.28 → v1.0.3 waves; the full walk (the 157→153→152→154→155→172→173→175
`:focus-visible` trail, the 41→42→43→46→47 `inset:` trail, the 1→49→51→75
`color-mix()` trail and its RT-107 adjudication with the 2026-12-12
exception roster) is Appendix A, not these cells.

| Feature | Engine | Occurrences | Degradation on a Chrome-85 webview |
|---|---|---|---|
| `:focus-visible` | Chrome **86** | 175 | Its rules drop — focus rings would vanish **except** for the vendored TV fallback below, which uses plain `:focus`. |
| `inset:` | Chrome **87** | 47 | Positioned elements fall back to their `top/left` (or static) geometry — layouts shift, nothing throws. |
| `aspect-ratio` | Chrome **88** | 36 | Boxes size from content/height instead of the ratio — cards may stretch. |
| `accent-color` | Chrome **93** | 6 | Form controls keep UA default colors — cosmetic only. |
| `:has()` | Chrome **105** | 1 | The one rule (`.register-form__segment:has(input:checked)`, a segmented-control highlight) drops — the state stays unstyled. Upstream cosmetic half (ui repo); pinned so its arrival/movement is visible. |
| `100dvh` | Chrome **108** | 12 | Guarded and unguarded halves — detail below. |
| `color-mix()` | Chrome **111** | 75 (20 probes + 55 sites) | Guard-twin law and the two accepted exceptions — detail below. |

**`100dvh` — guarded half.** All vendored `@phlix/ui` (7 at #v1.0.3 → 12 at
#v1.1.0, 2026-12-12). Guarded (ride `@supports not (height:100dvh){…}`
fallbacks; conditions ×3): the theater-mode pair (`height` + `max-height`) and
`.player-page.is-theater .player-page__stage`, plus a NEW
`.shell{min-height:100dvh}` guard — 6 of the 12 tokens are guarded-rule +
condition tokens. Same-rule double-declare:
`.phlix-modal__panel{height:calc(100vh - 2*var(--space-6));max-height:calc(100dvh - 2*var(--space-6))}`
— the dvh clamp drops ≤ 107, the vh twin survives.

**`100dvh` — unguarded half.** Accepted cosmetic drops: ≤ 107 lose the
viewport clamp only. Legacy `.phlix-menu__list` / `.usermenu__panel`
`max-height:calc(100dvh …)` pair, and the two NEW `min(280px,100dvh - 16px)`
clamps on `.phlix-combobox__list` / `.phlix-select__list` — those KEEP their
280px cap without viewport support, so the loss is viewport-relative only.
Upstream double-declare cure owed to `@phlix/ui`, out of this repo's pin
scope. Count=12 + both legacy literals + condition count pinned so any
reshaping shows up here.

**`color-mix()` — guard-twin law.** 53 of 55 declaration sites ride a
plain-color twin of the SAME selector inside an
`@supports not (color:color-mix(in srgb, red, blue))` guard body; zero
same-rule double-declares.

**`color-mix()` — the two accepted exceptions (new at #v1.1.0, 2026-12-12).**
`.syncplay-modal__rooms-error` `background` + `border` ship WITHOUT a guard
twin — upstream restyled the chip past its floor-fallbacks coverage; on ≤ 110
those two declarations drop and the chip renders transparent-tint with its
`color:var(--error)` text intact (cosmetic, no rule loss — `color-mix` is a
VALUE). The former ZERO-unguarded law is now an EXACT-SET law over a
hash-stripped {background, border} roster: a third unguarded site OR either
exception getting guarded upstream both redden the pin. Guard twin owed to
`@phlix/ui`. Pinned by the census + guard-completeness asserts in the
tripwire. Adjudication history: Appendix A.

**The load-bearing cure** is the vendored 10-foot focus fallback carried in the
same stylesheet:

```css
[data-tv] a:focus,[data-tv] button:focus,[data-tv] input:focus,[data-tv] select:focus,[data-tv] textarea:focus,[data-tv] [tabindex]:not([tabindex="-1"]):focus,[data-tv] [data-focusable]:focus,[data-tv] .phlix-menu__item.is-active{box-shadow:…;outline:none}
```

`data-tv` is set by @phlix/ui on `document.documentElement` (the same class of
surface `src/styles/tv-typography.css` documents), so on ≤ 85 engines the D-pad
focus ring still renders — through plain `:focus`, universally supported. The
tripwire test **hard-asserts** that whole rule verbatim (an 8-selector list
since #v1.1.0, widened from the two-selector pair upstream): if a re-vendor
ever drops it, the 175 `:focus-visible` census sites become unsupported-with-no-
fallback and the suite reddens on the same law that admits them today.

### Boot budget — the largest single boot cost (phlix-tizen-062)

Everything above is **feature cost** — what an engine must support to run the
bundle. This section is **byte cost** — what every boot pays before the first
paint, on every engine class, regardless of the feature mix inside.

The bundle emits exactly one render-blocking stylesheet:
`package/assets/index-*.css` — the only `index.html`
`<link rel="stylesheet">`. Measured from the committed bytes at the #v1.1.2
pin (2026-12-27, S-sp-020 re-vendor; the #v1.1.0 stamp was **480,091 bytes**
through `index-CrDjfip5.css`): **481,803 bytes** (`index-5-MOLMw3.css`,
+1,712 riding the vendored `.similar-modal__retry` trio + music-bar
first/last pair + RTL `:lang` usermenu trio from the v1.1.1→v1.1.2 ui span),
~93% of the seven-file committed CSS total (517,749 bytes; the other six files are
per-lazy-page sidecars fetched on demand, and the splash chrome rides
`index.html`'s own inline `<style>` block, deliberately outside the sheet).
The entry sheet is the merged closure of every statically-imported stylesheet:
the vendored `@phlix/ui` `style.css` + `fonts.css` (`src/main.ts:15-16`, the
bulk of the bytes) plus the three host layers (`tv-typography.css`,
`tv-motion.css`, `tv-loading.css`) — and, as a class the file-name list cannot
exhaust, the scoped `<style>` blocks of statically-imported host SFCs
(`ActionToastOverlay.vue` `9221b5e2`, `QuickConnectPanel.vue` `b700c4e8`,
`TelemetryConsent.vue` `209f6710`, `ScreenSaverOverlay.vue` `707dabaf` — the
four imported at `src/main.ts:52-55`: 169 unique `data-v-` scope ids in the
built sheet vs 165 in the vendor `style.css`, the 4 extras tracing to exactly
those SFCs — a few KB of the 481,803; QuickConnectPanel's scope id rotated
`9ae94330`→`b700c4e8` at this re-vendor (scope ids are upstream plugin-vue
derivations — a toolchain move, not a host edit); the `.accept-invite` scope
present in the sheet (`data-v-cb9c844b`, was `8321257e` at #v1.0.3) is one of
the 165 — `@phlix/ui`'s own vendored scoped style, not a host extra).

The no-split posture is documented-correct for this widget (the finding's own
adjudication, kept): the chrome is never route-lazy-loaded, so every one of
these bytes is on the boot path under **any** `cssCodeSplit` setting —
splitting only adds requests to the same total cost. `vite.config.ts`
accordingly carries no override, and `index.html` links the single sheet. The
honest consequence the feature censuses above must not let this document
hide: **the 481 KB entry CSS is the single largest boot cost.** Inside the
.wgt on the `file://` origin there is no network fetch, but the parse and
first style-recalc still gate the first paint, and on TV-class engines that
cost scales with byte count.

The size fix is **upstream and routed**: subsetting/splitting the merged
vendor sheet is a `@phlix/ui` packaging decision (WEB-PERF O-001), not a
client-side flag. The item is tracked here (finding phlix-tizen-062, Low) so
the boot-budget story stays honest about what boot actually pays for, and so
any re-vendor that moves this figure re-states it here, with attribution,
like every other number in this document.

## Governance law (tripwire rotation rules)

1. `tests/unit/distApiFloor.test.ts` scans the **committed** `package/` — the
   same byte-tree the `Assert committed package/ and version carriers are fresh`
   CI gate rebuilds and diffs. API-level enforcement now rides beside byte-level
   enforcement.
2. A red count/shape pin means: the bundle's above-floor surface **changed**.
   A human adjudicates each case — polyfill it in `src/polyfills.ts` (and extend
   this table), keep it inert-pinned (if the def/call-shape analysis holds), or
   raise the ≥ 85 floor **with evidence**. Silent number rotation is forbidden;
   every moved pin carries attribution in the test file, in this table's cell,
   **and as a dated row in Appendix A**.
3. The polyfill module stays the single sanctioned install point and stays
   first in `src/main.ts` (before any `@phlix/ui` evaluation) — both asserted by
   the test.
4. String/TypedArray `.at` are **not** covered by the Array polyfill; the
   `\.at\(` census pin protects against a silent String receiver sneaking in as
   "already covered".
5. The CSS census (above) rotates under the same law: every count pin is an
   exact measured figure, and the `[data-tv] :focus` fallback assertion is the
   load-bearing half — a change to either means the ≥ 85 population's focus
   story or layout changed and a human re-adjudicates, with attribution in
   both this table and the test.
6. Host ring scale (deferred m9, 2026-11-03): every HOST-owned focus ring
   rides TV scale on the 1920 canvas — translucent box-shadow rings are
   `0 0 0 5px var(--accent-ring, …)` (30 sites) and solid outline rings are
   `outline: 4px solid …` (3 sites). Desktop-scale 3px was 0.16% of frame
   width at couch distance. Width only — the COLOR stays the estate token
   `--accent-ring` (ui theme), so this is a tizen-surface scale decision, not
   a palette one. Final weight awaits a real-TV eyeball (device-test-pending);
   5/4px sits inside the 4-6px TV convention band.

## Appendix A — Re-measurement log

Every rotation of every figure in the tables above, in date order, verbatim.
The numbers are cited from the commits/waves that moved them; read this
appendix before touching any pin.

| When | Figure | Movement | Attribution / evidence |
|---|---|---|---|
| 2026-10-29 (`1d37585`) | whole document | First census: 35 JS chunks (esbuild era); parse-level 530/37/1 and `?.`/`??` 804/548; every API row as originally shipped. | The review that minted the ≥ 85 contract (M-TIZEN-03 / `tizen__crossfe.md` M1). The logical-assignment trio and below-floor rows keep their baseline figures deliberately under inequality/exemption — growth cannot fake a cure. |
| 2026-11-03 | CSS census | First measured (batch-3 rebuild, review-lane `e2995a7` successor) over the single committed stylesheet, all figures from disk; `100dvh` row added this wave. | The hash-agnostic read law was born here (one stylesheet until TIZ-S21; sidecars summed after). |
| 2026-11-06 (#v0.99.22 re-vendor) | `inset:` | 41→42. | The ambient canvas cure (`.player__ambient`): the two negative-inset declarations of the new keyframed layers minus one media-query rule hoisted at build time. |
| 2026-11-06 (tip `1c09f99`) | `:focus-visible` | 157→153. | Dropping the two host `:focus-visible:focus-visible` redundant double arms (AudioTrackList / SubtitleTrackList, mirroring the ChapterList m14 cure) removed 4 tokens. The same round's deletion of the dead `@media (max-width:640px)` density fallbacks moved no above-floor token — every other figure held. |
| RT-100/RT-101/RT-103 wave; TIZ-S8 wave; v0.99.28 re-pin; held since | `:focus-visible` | 153→152, then 152→154 (TIZ-S8 stale-package rebuild), then 154→155 at the ui v0.99.28 re-pin (+1 `.device-sessions-page__card-title:focus:not(:focus-visible)`). | 155 held through v1.0.0 → v1.0.3; re-grepped 2026-12-03. |
| 2026-11-09 (#v0.99.25 re-vendor) | `inset:` | 42→43. | The vendored `.album-card__link` overlay (anchor-music-nav cure, ui `c7f96bc7`); attributed by a scoped-hash-stripped selector-set diff; every other pinned figure held. |
| 2026-11-09 (#v0.99.25 re-vendor; RT-107, adjudicated at `cc8a40f8`) | `color-mix()` | 1→49, first pinned. | The jump came with the ui .23-era "color-mix CSS floor fallbacks" cure (ui `c7f96bc7`, riding #v0.99.25). The provisional same-rule scan from the re-vendor wave reported "38 sites without a preceding fallback declaration" and left the census UNPINNED — RT-107 (review `tizen__crossfe.md` M2) convicted exactly that gap: the floor doc claimed completeness while the newest, highest-engine feature carried no pin. Adjudication (measured 2026-11-09, single stylesheet, hash-agnostic): the 49 `color-mix(` tokens split into 14 `@supports` PROBE conditions and 35 declaration sites, and a machine walk of every guard body shows all 35 sites have same-selector plain-color twins — the provisional "38 without a preceding fallback" figure counted only the same-RULE double-declaration form and missed the @supports-block form; it is superseded by the classification above. Census then pinned (counts + guard completeness) in `tests/unit/distApiFloor.test.ts` under the same rotation law as every other figure. |
| 2026-11-10 (RT-087) | `Object.hasOwn` | 0 live → **3 live calls**. | Was **0 — absent by accident** (pinia 3 used `Object.prototype.hasOwnProperty.call`) until the RT-087 manual bump `pinia ^3.0.0 → ^4.1.0` (owner ruling (a), 2026-11-10) turned it live: 2 sites in the reactive-object state merge, 1 in the store-symbol membership check. The rebuild re-hashed the widget entry to `index-DgueOqPh.js` with all 4 tokens entry-resident. |
| 2026-11-11 (vite 8 wave) | JS chunk count | 35→97. | rolldown emits finer-grained chunks than esbuild — no surface change; every pinned per-token census held or moved only in the attributed ways logged in this table. |
| 2026-11-11 (vite 8 wave) | `crypto.randomUUID` | 8 tokens re-split: esbuild era was entry 7 (Menu call entry-resident) + hls 1 → now entry 6 + `Menu-` chunk 1 + hls 1. The unguarded-Menu discriminator held count=1. | Re-measurement at the wave; entry 6 = 4 guarded ternaries + 2 shim-install tokens. |
| 2026-11-11 (vite 8 wave) | `Object.hasOwn`; `toSorted`-class defs | hasOwn: all 3 calls re-attributed to the `pinia-` lazy chunk, entry keeps only the call-free install-guard token. toSorted/toReversed/toSpliced defs: moved from entry-resident (esbuild era) to the one shared `Icon-*` chunk. | Re-measurement at the wave; inert analyses unchanged (zero external callers both eras). |
| v1.0.2 wave (`b1e9d07`) | `color-mix()` | 49→**51** (14→15 probes, 35→36 sites; zero unguarded retained). | Re-measured at the ui v1.0.2 vendored bytes; guard-completeness machine walk still passes — every site keeps its plain-color twin. |
| v1.0.2-era re-adjudication (`c51b20e`) | `Error(msg,{cause})` | Re-adjudicated to **2** live sites as shipped (hls chunk + the SyncPlay REST timeout error, the latter added with ESLint 10 `preserve-caught-error`). | Count pin kept=2 (hls chunk = 1); the second site is the REST timeout — a shape the degradation law covers. |
| 2026-12-03 (S-tizen-06) | whole document re-stamp at #v1.0.3 | 161 JS chunks / 7 CSS files (was 97 at the last stamp). Every pinned figure re-grepped from the committed bytes and HELD: CSS 155 / 43 / 36 / 7 / 1 / 7 / 51 (15+36); JS `.at` 3, randomUUID entry 6 + Menu 1 + hls 1 with discriminator=1 — the Menu call is still unguarded upstream at the #v1.0.3 pin — hasOwn 3 (`pinia-` chunk), structuredClone 2 (guards only), toSorted-class 2+2+2 in the single `Icon-*` host, findLast 4 / findLastIndex 2, Error-cause 2, static 0, BigInt 0, brand-check 0, polyfills-first import, `[data-tv] :focus` hard-assert present. | `git ls-files package/assets` census + targeted `distApiFloor.test.ts` run at master `dc6f401`. |
| 2026-12-04 (S-tizen-14 / TIZEN-017) | no figure moved — section added | "Decision record — the install floor vs. the engine floor": adjudicates the manifest's `required_version="6.5"` admission against the ≥ 85 contract (accepted gap; no raise — owner-visible store-compat and an unmapped value would be a fabricated engine claim; co-rotation law for any future raise). The triangulation table's `config.xml` cell gained its pointer; the manifest pair gained a pointer comment beside the row (engine-silent per L1). | Review finding phlix-tizen-017; step S-tizen-14; claim-side trio `distApiFloor.test.ts` L1/L2/L3 unchanged and re-run green. |
| 2026-12-04 (S-tizen-43 / phlix-tizen-054) | **No number moved in this row** — src-level cure; committed `package/` untouched | The finding's premise — that a ≥ 85 engine without `crypto.randomUUID` (85 ≤ version < 92) fell to the `Date.now()`-counter device id — is retired at the source, without touching the declared floor (a 92 raise would contradict the S-tizen-14 co-rotation record and is an owner decision, not a finding cure). `src/deviceId.ts` now runs an availability ladder: native `randomUUID` → **rejection-sampled `crypto.getRandomValues` base36 id** (256 = 7·36 + 4, so bytes 252..255 are rejected and refilled — unbiased digits; the entropy source itself is Chrome 1-era) → timestamp+counter tail reachable only on an engine with **no** `getRandomValues`, i.e. strictly below the contract where the RT-106 "no entropy source" clause already governs. Every admitted engine therefore mints an entropy-backed device id whether or not the polyfill shim is installed. **Rebuild-wave duty (S440 co-rotation law):** on the next `npm run package`, `tests/unit/distApiFloor.test.ts`'s per-chunk `randomUUID` token census re-greps from the fresh bytes — the entry value was measured over the OLD single-guard tizen-deviceId ternary, and that module's guard shape is now a two-callsite ladder; rotate the pin from the measured rebuild (never pre-edit it), alongside the standing rotation of this row's committed-bundle figures. | Review finding phlix-tizen-054; step S-tizen-43; gates = targeted vitest (`tests/unit/deviceId.test.ts` + `tests/unit/polyfills.test.ts`) with new ladder tests red-first on the old fallback; `distApiFloor.test.ts` untouched (scans committed bytes — unchanged). |
| 2026-12-04 (S-tizen-50 / phlix-tizen-062) | **No feature-table figure moved** — new "Boot budget" subsection; first byte-size record in this document | Boot-budget honesty row for the render-blocking entry CSS: `461,069 bytes` measured from the committed bundle (`wc -c` of the `package/assets/index-*.css` the shipped `index.html` links) at the #v1.0.3 pin / master `dc1f1b31`; committed CSS total 497,015 bytes across 7 files (6 on-demand lazy-page sidecars + this entry sheet); composition = merged static-import closure of `src/main.ts:15-16` vendor sheets + three host `tv-*.css` layers + the statically-imported host SFCs' scoped `<style>` blocks (`ActionToastOverlay.vue`, `QuickConnectPanel.vue`, `TelemetryConsent.vue`, `ScreenSaverOverlay.vue` — the 4 extra `data-v-` scopes counted vs the vendor sheet, a few KB; the `.accept-invite` scope in the sheet is `@phlix/ui`'s own vendored rule, one of the 162). No-split posture recorded as documented-correct; size fix routed upstream (WEB-PERF O-001, `@phlix/ui`). Docs-only: no test pins this byte-count — any re-vendor that moves it re-states the subsection **and** this row. | Review finding phlix-tizen-062; step S-tizen-50; gates = targeted `docsPinConsistency.test.ts` + `distApiFloor.test.ts` (claim-side trio L1/L2/L3 and the color-mix completeness assert read this doc — unchanged and re-run green). |
| 2026-12-12 (PLATE2-TIZEN / #v1.1.0 re-vendor) | **whole-document re-stamp — 9 census figures moved, all from measured red** | Census moves at the `#v1.1.0` re-vendor, each attributed in-doc and in-test: `:focus-visible` 155→**172** (ui focus-ring programme: combobox/themetoggle/pin-prompt/capmenu/transcode-split/sleep-timer/castmenu×3/similar-modal/parental/requests/search-box/library-selects×2/album-card/photo-card arms, −1 tooltip-combined; rule-set diff 142→157); `inset:` 43→**46** (art-tile overlay refactor); `accent-color` 7→**6** (one volume-slider arm collapsed upstream); `100dvh` 7→**12** (guard conditions 2→3 with the new `.shell` min-height guard; `.phlix-modal__panel` double-declares a vh twin; combobox/select `min(280px,100dvh - 16px)` clamps keep their px cap on ≤ 107 — accepted); `color-mix()` 51→**75** (20 probes + 55 sites — TWO new UNGUARDED sites `.syncplay-modal__rooms-error` background+border, exact-set exception roster now pinned, guard-twin cure owed upstream); `crypto.randomUUID` 8→**9** tokens — initially stamped 7 at this row's first writing, corrected at r1 the same day (Menu's unguarded call retired upstream →'1'; a guarded `usePreferencesStore-` pair arrived →+2 that the prefix-armed legs never surveyed; discriminator rotated to whole-bundle `crypto.randomUUID(`=2 per the arm's own retirement clause; shim install kept; the exact per-chunk token map is now machine-pinned — erratum recorded in the CHANGELOG); `Error(msg,{cause})` 2→**3** (vendor `useSyncPlayStore-` chunk gained its own REST-timeout `{ cause }` — same graceful class); `Object.hasOwn` calls 3→**6** (pinia leg holds at 3; +1 each on `LibrariesPage-`/`TasksPage-`/`TranscodingSettingsPage-` — bootstrap install covers them by design). Chunk census 160/161→**198 JS / 7 CSS**; entry css 461,069→**480,091 bytes** (re-measured post-final package build); entry JS chunk renamed `index-Dl7MSBci.js`→`index-8l0LUTIC.js`→`index-DRlXxMwR.js` (final: the era-cite docblock rebuild cascaded 9 JS chunk renames + the SubtitleTracksPage css; the per-prefix census legs re-measured on the final bytes — unchanged; the randomUUID whole-bundle token TOTAL was not re-censused per file at this stamp and read 7 where truth is 9 — r1 correction and machine pin above). `@phlix/contracts` `#v0.5.9` and `@phlix/syncplay` `#v0.1.8` root pins UNMOVED (ui's syncplay `#v0.1.10` edge hoist-divergence recorded in the lockwalk ledger; syncplay MessageType enum byte-identical v0.1.8↔v0.1.10 — measured, transport-duplication law-3 holds). | Step PLATE2-TIZEN; gates = `distApiFloor`/`syncplayTransportDuplication`/`docsPinConsistency`/`i18nLocales` targeted + full suite conservation 71 files/1494 tests base↔head; color-mix completeness assert + claim-side trio read this doc — rotated and re-run green. |
| 2026-12-16 (DEP-WAVE-1216) | chunk topology: 198→**144 JS** / 7 CSS held | The owner's 2026-12-16 "updated libs" lock churn (c8aa1a51) re-shaped rolldown chunking without a `package/` re-vendor — the committed tree went stale against its own lock (origin Build freshness gate red at the base; cured at this leg). `@phlix/syncplay` root pin #v0.1.8→#v0.1.10 retired the ratified hoist divergence (lockwalkHoistEquality ledger emptied; MessageType enum byte-identical across the span). The transport-duplication guard re-derived from measured red: both enum mints now ride the single `index-DhK7Nk9n.js` carrier; per-mint vocabulary equality + frozen 19-token stamp re-anchored from v0.1.8 to v0.1.10 (identical set). Entry css UNMOVED (480,091 B); every machine-pinned CSS figure, the per-chunk randomUUID map, the i18n locale tree and the contracts fixture re-measured GREEN with zero movement. | Clean `npm ci --allow-git=all` tree; `npm run package` determinism x2 (aggregate md5 643be4a11307012961644c49552fc55f); full vitest 71 files/1495 tests with red→green attribution to this wave. |
| 2026-12-16 (TIDIZEN-RIDER / `#v0.1.11` re-pin) | chunk topology: **144 JS / 7 CSS held — 17 names rotated** | Root pin #v0.1.10→#v0.1.11 (syncplay S-syncplay-28 dead-export trim: `TIME_SYNC_PROTOCOL_VERSION` removed — zero tizen consumers, grep census across src/tests/scripts/package assets; MessageType + the full 45-token wire set measured identical v0.1.10↔v0.1.11, diff empty). The published ui@1.1.0 edge still DECLARES `#v0.1.10`, so the lockwalk ledger re-ratifies that one declaration-level divergence (materialization stays flat: nested count zero, ui edge dedupes onto root 0.1.11). Lockwalk 3 laws + docsPin 4 arms convicted from measured red first (7F, rotated in-step); store + transport-duplication era-cites advanced to v0.1.11 provenance. Entry chunk `index-DhK7Nk9n.js`→`index-DZLI4NKI.js`; entry css UNMOVED (480,091 B). | Clean `npm ci` (wave userconfig venue); `npm run package` determinism x2 (aggregate md5 9cebb8341cf496ea3cc996444e19333c); full vitest 71 files/1495 tests conservation; typecheck/lint rc0. |
| 2026-12-27 (S-sp-020 / `#v1.1.2` re-vendor, owner ruling 39-A) | chunk topology: **144 JS / 7 CSS held — 76 names rotated; 3 census figures moved, all from measured red** | `@phlix/ui` #v1.1.1→#v1.1.2: the cut publishes ui's `@phlix/syncplay` edge at #v0.1.11 — EQUAL to this repo's root pin — so the lockwalk `RATIFIED_HOISTS` ledger RETIRED EMPTY (windows ritual; the 2026-12-16 tidizen-rider divergence collapsed). `:focus-visible` 172→**173** (the vendored `.similar-modal__retry:focus-visible` arm, ui `23ed7fdec` S-player-023; scoped-hash-stripped rule diff +9/−1 — the retry trio, music-bar first/last pair, RTL `:lang` usermenu trio, re-hashed shimmer keyframe — exactly one carries an above-floor token); `crypto.randomUUID` 9→**10** tokens / whole-bundle call census 2→3 (the `LiveTvPage-` chunk's ui `2d3f80ac6` S-admin-017 series-rule mint — user-action leg behind the bootstrap shim, page gated by default-off `VITE_PHLIX_TV_ADMIN`; the per-chunk map arm carries the exact attribution). Entry css `index-CrDjfip5.css`→`index-5-MOLMw3.css` (480,091→481,803 B); entry chunk `index-BjNtBnUa.js`→`index-DDwBnBRd.js`; every other machine-pinned figure HELD (inset 46, aspect-ratio 36, accent-color 6, 100dvh 12, color-mix 75, Error-cause 3, hasOwn 6, transport-duplication 2-mint/19-token stamp). Locale vendor re-anchored STAMP-ONLY: `git diff 6f96158c..ad7e7fbf -- src/i18n` EMPTY at the ui peel — all fourteen PIN hashes held, SOURCE_REF/PIN moved together. | Clean `npm ci --allow-git=all` tree (isolated userconfig venue); `npm run package` determinism x2 (aggregate md5 afbf0b9cd4c7c5a8f17ccffebe598196 over the 157 committed package/ files); era suites red→green in-step (distApiFloor 3 arms, docsPinConsistency 6 arms, lockwalkHoistEquality laws 1/1a/2/4, i18nLocales SOURCE_REF); full vitest + typecheck/typecheck:tests/lint after. |
| 2026-12-31 (S-tizen-014 / finding tizen-019 — locale dedup + the stale-package regen it forced) | JS chunk count 144→**138**; `:focus-visible` 173→**175**; `inset:` 46→**47**; Error-cause options-bag 3→**4** — all from measured red | The cure: `phlix-ui-locale-messages-dedup` in `vite.config.ts` re-points @phlix/ui's six internal lazy-locale MESSAGES chunk imports at the client's SHA-pinned vendored copies (`src/i18n/ui-locale-bundles/*`), so the byte-identical twins (`de-DDcy_Gh0-Dp_blAKF.js` family, 259,777 B ≈ 254 KiB of tracked payload) stop being emitted; ui's lazy loader, were it ever to run, resolves from the vendored chunk (one chunk per locale, both seams). The error-catalog family (`<TAG>_ERROR_CATALOG`) is untouched — unique, referenced by ui's own error seam. The family is discovered by export shape over the installed dist, never by hashed name, so the leg survives re-pins; two tripwires now machine-pin the law in `distApiFloor` (exactly one MESSAGES chunk per tag + zero byte-identical JS pairs). The regen also adopted the src that had shipped without a re-package since `33cc58c` (S-tizen-003/019/029/037/041): entry chunk `index-BhoAS5gM.js`→`index-DHQqyv35.js` (346,300→353,846 B), entry css `index-8Pp1h1pj.css`→`index-JQ-9FA_e.css` (481,803→483,253 B). The CSS moves are the S-tizen-003 exit-confirm card (two `:focus-visible` button ring arms + one scrim `inset:0` — the assets-leg fold of the shorthand is established posture, cf. the counted `.screensaver` scrim; the S-tizen-035 floor leg scopes the shell inline style only); the +1 cause site is the S-tizen-019 malformed-JSON parse-boundary wrap in `useSyncPlayStore` (same graceful class — below 93 the bag is ignored, the Error still constructs). aspect-ratio 36, accent-color 6, 100dvh 12, color-mix 75, randomUUID 10, hasOwn 6 all HOLD. Net package/assets payload 3,746,155→3,495,374 B (−244.9 KiB measured; the dedup leg alone reclaims the finding's ~254 KiB, the adopted stale-src lanes add back ~8.8 KiB of entry/css growth). | `npm run package` at `208a7c1`; `distApiFloor` 2 arms red→green in-step (Error-cause pin, CSS census pin) + the new tizen-019 tripwire arm green on the fresh bytes; full vitest 74 files/1657 tests conserved; typecheck/typecheck:tests/lint after. |
