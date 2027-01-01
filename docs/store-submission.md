# Samsung Apps store submission — go/no-go checklist

One place that answers the question the store story used to scatter across
three files: **can this widget go to Samsung Apps today?** Review finding
phlix-tizen-036. Sources consulted, each cited below rather than duplicated
here: `app/config.xml` (the manifest), [`docs/signing.md`](signing.md)
(certificate ceremony, CLI signing walk, CI posture),
[`docs/runtime-floor.md`](runtime-floor.md) (install-floor decision record),
`.github/workflows/build.yml` + `CHANGELOG.md` (release mechanics), `README.md`
("Updating an installed widget" — the self-distribution posture).

## Verdict — NO-GO (as of 2026-12-31)

Not yet, and nothing is broken by that: the project ships as a self-distributed
sideload widget, by owner posture. The gates below are owner decisions,
account-side ceremonies and policy records — but the honest answer sheet also
carries repo-side engineering items, two of which are still open (table below),
so this checklist no longer claims that no blocker is a code defect. The gates
are numbered so a future "are we ready?" question has an addressable answer
sheet.

### Repo-side engineering items (state as shipped, re-verified 2026-12-31)

| Item | Finding | State |
| --- | --- | --- |
| Exit-confirmation gap — a BACK at the app root exited the widget unconfirmed | tizen-003 | SHIPPED — S-tizen-003: the BACK ladder's root arm raises the confirm card (`src/exitConfirm.ts`, `components/ExitConfirmOverlay.vue`); `tizen.application` exit runs only on the card's acceptance. |
| `screen.orientation.landscape` feature row not a documented TV feature ID | tizen-017 | CLOSED — S-tizen-012 owner go ruling (2026-12-28): the unverifiable row is dropped from `app/config.xml` (its comment records the ruling); orientation stays `tizen:setting` scope. |
| Voice control needs the `recorder` privilege, which is undeclared | tizen-015 | OPEN engineering blocker — `app/config.xml:45-46` grants only internet + `tv.inputdevice`; per the TN-2 law the privilege folds in WITH its feature, so it lands in the batched C-seam manifest PR, never ahead of it. |
| `tv.inputdevice` privilege declared without the matching `<feature>` row | tizen-016 | PARTIALLY CURED — usage is guarded: `src/remote/registerKeys.ts` registers per-key fail-soft and is a silent no-op where the routing is unavailable (the finding's "or guard usage" branch). The `feature/tv.inputdevice` row itself rides the batched C-seam manifest PR; `app/config.xml:68` (`screen.size.all`) is the only `<feature>` row today. |

The two OPEN rows are what the G4 permission disclosure will key on when they
fold in: today's honest disclosure is the two privileges as shipped, and a
store build that ships voice control must re-run this table first.

## The gates

### G1 — Real package + application id · STATUS: OWNER DECISION

The manifest pair is scaffold-era placeholder: `package="phlix"` and
`id="phlix.app.phlixtizen"` with `required_version` on the same element
(`app/config.xml:31-33`), plus the W3C widget-level
`id="http://phlix.app/phlixtizen"` (`app/config.xml:5`). The npm package name
(`package.json:2` — `phlix-tizen`) is unrelated to any of the three. The
manifest pair is the identity a store listing keys on; the sideload analogue is
already repo law — an update the device cannot match installs as a *second,
unrelated app* (docs/signing.md "Update law", :94-95). Decide the final
package/application id **before** the first upload: after listing, changing it
is a product-identity event, not a refactor.

### G2 — Distribution-privilege certificate · STATUS: CEREMONY, OWNER-SIDE

Signing today is documented end-to-end but exercised only for sideloading,
which runs on **development** profiles with per-TV DUID registration. A store
submission needs the distributor certificate created at the **distribution**
privilege level — no DUID list (docs/signing.md Certificate Manager walk,
step 5: "distribution — store submission; no DUID list needed", :81-88). The
deferral this checklist replaces reads: "Store submission (Samsung Apps)
additionally needs a **distribution**-privilege certificate and the Seller
Portal flow" (docs/signing.md:254-255). Certificates, keystores and profile XML
stay outside the tree — `.gitignore:12-18` refuses them by extension, and store
submission changes nothing about that.

### G3 — Author-certificate continuity, forever · STATUS: POLICY, DECIDED

Already shipped as law for sideload updates: a new version signed with a
**different author certificate** is treated as a different app
(docs/signing.md:94-95, and README "Updating an installed widget" step 1). The
store inherits the consequence — one author certificate for the listing's whole
lifetime, backed up where loss cannot brick the product's update path.

### G4 — Seller Portal account + listing metadata · STATUS: OPEN, OWNER-SIDE

Account, category, pricing, screenshots, privacy answers and the territorial
rights for whatever content is streamed all live outside this repo. The
repo-side facts that listing metadata must match: widget name `Phlix`
(`app/config.xml:37`); icon `app/icon.png` (`app/config.xml:36`, generated by
`scripts/make-icon.js`; the larger store-listing raster is G9); profile
`tv-samsung` (`app/config.xml:48`); and the full privilege surface — exactly
internet + `tv.inputdevice`
(`app/config.xml:45-46`; S503 pruned the five unused privileges, so the store's
permission disclosure is two items, not seven). Network posture to disclose
honestly: `<access origin="*">` (`app/config.xml:19`) is a decided row, not an
oversight — the user-pairing premise needs arbitrary LAN origins, and its
backstory plus backstop is the CSP block comment in `index.html` that the
config.xml comment (M-TIZEN-38) points to.

### G5 — `required_version` posture · STATUS: DECIDED (S-tizen-14)

`required_version="6.5"` (`app/config.xml:33`) is an install gate, not an
engine claim. The accepted gap against the Chromium ≥ 85 runtime contract, the
reason it stays at 6.5, and the co-rotation law for any future raise are
recorded in docs/runtime-floor.md, "Decision record — the install floor vs. the
engine floor" (:99). Read that record before touching the row: the store's
device-compatibility surface is exactly this number, and a raised value without
measured engine evidence would be a fabricated claim (the same law
`tests/unit/distApiFloor.test.ts` enforces repo-side).

### G6 — A signed `.wgt`, from the documented walk · STATUS: PROCEDURE SHIPPED

The upload artifact is a **signed** `.wgt`, produced by the docs/signing.md
walk: build with `npm run package` (which runs `scripts/version-sync.mjs`
first and assembles `package/` via `scripts/package.js`), then package the
copied tree with the distributor profile selected by **name** (the flag table,
the `--` output-directory semantics and the headless variant all live in
docs/signing.md — deliberately not restated here; argv is single-sourced and
guarded against drift by `tests/unit/docsDeployWalk.test.ts`). CI signs
nothing, by design: the GitHub `latest` release carries the raw unsigned zip as
an inspection snapshot (docs/signing.md "CI Signing (Status: Not Wired — By
Design)"; README "Updating an installed widget" step 4). That artifact is
never a store artifact.

### G7 — Version + release notes · STATUS: OPEN (a release-mechanics flip)

The widget version is single-sourced from `package.json:3` `"version"`
(currently `1.1.0`) and stamped into both `config.xml` files by
`scripts/version-sync.mjs`, byte-equal — the chain pinned by
`tests/unit/versionStamping.test.ts`. Store eras need a real bump per
submission and per-version release notes. This repo's changelog is
deliberately flat today — one rolling `[Unreleased]` section under the
M-TIZEN-42 shape law as amended by the S-tizen-013 truth pass: the widget
ships as a rolling prerelease under TWO tag kinds — the floating `latest`
pointer plus immutable per-release `v<version>` tags (v1.1.0 is the first
such cut) — while nothing has been *released* in the Keep-a-Changelog sense
(`CHANGELOG.md:6-26`). The first store/OTA release (owner-gated) converts
the ledger: entries above it move under a version heading at that moment,
and the verbatim-history law then owns every per-version entry written
after it.

### G8 — Repo hygiene for signing material · STATUS: SHIPPED

`.gitignore:12-18` keeps keystores, profiles and the unsigned dev/CI drop out
of the tree (review m24; no `*.wgt` is ever committed). Store submission adds
nothing new to track — keep it that way.

### G9 — Store artwork roster + `prelaunch.support` metadata · STATUS: ARTWORK SHIPPED, PRELAUNCH FOLDS IN WITH THE LISTING PATH (S-tizen-033)

Two review findings (phlix-tizen-045 artwork absent, phlix-tizen-046
`prelaunch.support` never declared) share one condition: they only bind once a
gate above actually opens. The repo-side half is shipped; the manifest half is
deliberately not pre-added.

**Artwork (tizen-045).** The listing key art is generated, not invented: the
`ROSTER` in `scripts/make-icon.js` renders the same nocturne play-mark design at
every size it declares, so the store tile is the product's actual mark at
512×512 — committed at `app/store/icon-512.png` alongside the 128px widget tile
`app/icon.png` (byte-identical before and after the roster landed; the
generator's 128px output did not move). The widget drop (`package/`) carries no
copy of it: `package/` is exactly what the TV downloads, and a store-only
raster no code path reads would ride inside every install forever — the Seller
Portal consumes it at upload time, outside the widget. The roster sizes are
whole-pixel scales of the 128px design space on purpose (a fractional scale
resamples and ships *different* artwork under the same provenance claim — the
script refuses one). The authoritative Seller Portal roster (banner/thumbnail
sets, screenshots) lives outside this tree and is reconciled at G4; a
designer-supplied drop replaces the generated bytes at the same paths, and the
roster entry then documents an override rather than a generation — say so in
the same change.

**`prelaunch.support` (tizen-046).** `grep prelaunch app/config.xml` still
returns zero hits, and that is the honest state, not a miss: the metadata block
is required *when the listing path is taken*, and the listing path is still
owner-open above (G1 identity, G2 distributor certificate, G4 account). The
exact element shape could not be verified from this tree — the same
mid-migration docs situation S-tizen-012 recorded for the orientation feature
row — and a guessed manifest element is the fabricated-claim class
`docs/runtime-floor.md` forbids, which on this surface means a validator
rejection at upload. Per the estate's TN-2 law (a manifest line folds in WITH
its feature, never ahead of it), the `prelaunch.support` block lands in the
listing-path change itself, where the portal's own form states the shape. When
that change happens, `app/config.xml` and `package/config.xml` move in
lockstep keeping the T-02 mirror byte-equal except the stamp line, and
`scripts/version-sync.mjs`/`npm run package` re-stamps.

## What this doc deliberately does not carry

- **No CLI argv.** The flag-true commands live once, in docs/signing.md, and
  `tests/unit/docsDeployWalk.test.ts` reddens drift. Copying them here would
  mint a second source of truth.
- **No `@phlix/*` pin literals.** `package.json` and the docsPinConsistency /
  runtime-floor surfaces own those; restating them here would drift silently.

## Related

- `tests/unit/distApiFloor.test.ts` — the engine-floor trio behind G5.
- `tests/unit/docsDeployWalk.test.ts` — the signing/deploy walk behind G6.
- `tests/unit/versionStamping.test.ts` — the version chain behind G7.
