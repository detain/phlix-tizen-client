<script setup lang="ts">
/**
 * PlaybackMenuOverlay — the GREEN-key playback menu (S-tizen-006 / finding
 * tizen-006, owner ruling "wire tizen6" 2026-12-31).
 *
 * THE DEFECT this closes: the chapters / audio-tracks / subtitle-tracks routes
 * were registered and page-tested but unreachable — the TIZ-S19 deferral said
 * the sealed @phlix/ui player chrome owns its pickers INLINE and exposes no
 * seam to navigate out. The owner retired the deferral with a WIRE ruling, and
 * the sealed bundle still has no seam — so the entry point is the tizen idiom
 * for a player menu: the remote's GREEN key raises THIS card on the player
 * route (see `tizenBridge.ts`'s `GREEN` case), and its three rows push the
 * three picker routes for the CURRENT media id.
 *
 * WHY IT IS ITS OWN ROOT APP: the estate's overlay law (see the boot tail of
 * `main.ts`) — every always-live TV chrome surface is a separately mounted
 * root app sharing pinia (+ router here, since its rows navigate) by import
 * identity. Bridge and card speak through `../playbackMenu` (the shared ref),
 * exactly like the exit-confirmation card shares `../exitConfirm`.
 *
 * HOW IT IS OPERABLE ON THE PLAYER ROUTE (the law that killed RT-100/101's
 * overlay twins — "the host twins could never receive the remote"): spatial-
 * nav is deliberately OFF on the player route (`SpatialNavHost.vue`), so this
 * card does NOT ride the spatial engine. It rides the quality-Select idiom
 * instead: the focused control's OWN target-phase keydown runs before
 * RemoteManager's document listener, and `installTizenBridge` extends the
 * quality-mode suppression (`suppressPropagation`) to cover the menu being up,
 * so the player's Arrow seek/volume shortcuts cannot contest the rows. The
 * card moves focus itself (Arrow keys cycle the three buttons) and focuses its
 * first row when it opens — the deliberate, documented exception to the
 * presentational overlays' no-`focus()` doctrine: a card the viewer must
 * answer on a spatial-nav-off route HAS to own its focus, exactly like
 * `createDomQualityMenu().activate()` focuses the Select trigger.
 * BACK dismisses it through the ladder's `modal-close` rung
 * (`createPlaybackMenuLayer` in `tizenBridge.ts`), which retires the card and
 * moves nothing; leaving the player route closes it via the bridge's route-
 * leave guard, so it can never strand open on a route that cannot raise it.
 *
 * The scrim swallows pointer clicks deliberately (TV law: the remote is the
 * interface), and the row labels REUSE the picker pages' own titles —
 * `chapters.title` / `audioTracks.title` / `subtitleTracks.title` — so the
 * menu says exactly what the page it opens says (no near-duplicate strings
 * for the i18n census to carry twice).
 *
 * @category TV-Specific Component
 * @duplicate No phlix-ui equivalent — the sealed player keeps its pickers
 * inline and exposes no menu seam (docs/ui-port-divergence.md row 8, now
 * WIRED); this is the client-side entry point the owner ruling ordered.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { computed, nextTick, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { usePlayerStore } from '@phlix/ui';
import { tTizen } from '../i18n/tizen';
import { closePlaybackMenu, playbackMenuPending } from '../playbackMenu';

/** The three picker routes the menu reaches — the exact names registered by
 *  `buildExtraRoutes` in `main.ts` (route-table-pinned in main.test.ts). */
type MenuRow = 'chapters' | 'audio-tracks' | 'subtitle-tracks';

const router = useRouter();
const player = usePlayerStore();

const rows: Array<{ route: MenuRow; labelKey: 'chapters.title' | 'audioTracks.title' | 'subtitleTracks.title' }> = [
  { route: 'chapters', labelKey: 'chapters.title' },
  { route: 'audio-tracks', labelKey: 'audioTracks.title' },
  { route: 'subtitle-tracks', labelKey: 'subtitleTracks.title' },
];

const itemEls = ref<(HTMLButtonElement | null)[]>([]);

/** The media the rows navigate to. The bridge's GREEN live-gate only opens
 *  the card while an id exists; the guard below is the honest no-op for an id
 *  that vanished between open and answer (STOP on the player, e.g.). */
const mediaId = computed(() => player.current?.id);

function focusRow(index: number): void {
  const count = itemEls.value.filter((el): el is HTMLButtonElement => el !== null).length;
  if (count === 0) return;
  const el = itemEls.value[((index % count) + count) % count];
  el?.focus();
}

// Open → the first row holds the ring, so OK answers immediately and Down
// walks. This is the card's ONE focus-on-mount act (see the header law).
watch(playbackMenuPending, (open) => {
  if (open) void nextTick(() => focusRow(0));
});

function currentIndex(target: EventTarget | null): number {
  return itemEls.value.findIndex((el) => el !== null && el === target);
}

/** D-pad within the card: arrows cycle rows (target-phase, so the handler
 *  runs before RemoteManager's suppression and the player's shortcuts — the
 *  same phase law the quality Select rides). ENTER stays native activation. */
function onKeydown(event: KeyboardEvent): void {
  const from = currentIndex(event.target);
  if (from === -1) return;
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    event.preventDefault();
    focusRow(from + 1);
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    event.preventDefault();
    focusRow(from - 1);
  }
}

/** Answer a row: retire the card FIRST, then navigate. The order is the law —
 *  a menu that outlives the navigation it starts would sit over the page it
 *  just opened, closable by nothing but a route-leave it can no longer see. */
function choose(route: MenuRow): void {
  const id = mediaId.value;
  closePlaybackMenu();
  if (!id) return;
  void router.push({ name: route, params: { id } });
}
</script>

<template>
  <div
    v-if="playbackMenuPending"
    class="playback-menu"
    role="dialog"
    aria-modal="true"
    data-playback-menu-panel
    data-spatial-takeover
    :aria-label="tTizen('menu.playback')"
    @keydown="onKeydown"
  >
    <div class="playback-menu__card">
      <h1 class="playback-menu__title">
        {{ tTizen('menu.playback') }}
      </h1>
      <div class="playback-menu__rows">
        <button
          v-for="(row, index) in rows"
          :key="row.route"
          :ref="(el) => { itemEls[index] = el as HTMLButtonElement | null }"
          type="button"
          class="playback-menu__btn"
          :data-testid="`playback-menu-${row.route}`"
          @click="choose(row.route)"
        >
          {{ tTizen(row.labelKey) }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/*
 * Full-bleed scrim + centered card, the exit-confirm vocabulary (this card
 * asks a question too — "what do you want to change?"). z 12400 sits BELOW
 * the exit-confirm card's 12500 — the BACK ladder ranks the two in that
 * order, and z-space must agree with the ladder's visible-surface law — and
 * below the z-13000 toast, which must stay readable over any decision. The
 * Chromium-85 floor law (C3): the `inset` shorthand is paired with its four
 * longhands.
 */
.playback-menu {
  position: fixed;
  inset: 0;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(7, 7, 13, 0.82);
  z-index: 12400;
}
.playback-menu__card {
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: 980px;
  max-width: 92vw;
  padding: 44px 52px;
  border-radius: 22px;
  background: rgba(10, 11, 20, 0.97);
  border: 1px solid rgba(245, 165, 36, 0.32);
  box-shadow: 0 24px 70px -16px rgba(0, 0, 0, 0.85);
  color: #efece4;
}
.playback-menu__title {
  margin: 0;
  /* M-TIZEN-11: longhands only, token rungs — no `font:` shorthand, no
     literal px sizes (src-wide sweep law, tests/unit/tvTypography.test.ts). */
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-weight: 700;
  font-size: var(--text-xl);
  line-height: 1.2;
  letter-spacing: 0.01em;
}
.playback-menu__rows {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.playback-menu__btn {
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-weight: 600;
  font-size: var(--text-base);
  line-height: 1;
  text-align: left;
  padding: 18px 28px;
  border-radius: 12px;
  border: 1px solid rgba(239, 236, 228, 0.35);
  background: transparent;
  color: #efece4;
  cursor: pointer;
  transition:
    background 150ms ease-out,
    border-color 150ms ease-out;
}
.playback-menu__btn:hover {
  background: rgba(245, 165, 36, 0.12);
  border-color: rgba(245, 165, 36, 0.55);
}
/*
 * The M3 focus-ring law (review tizen__gameux): every host control defines
 * its OWN ring — the UA default is invisible at couch distance. The plain
 * `:focus` arm is the Chromium-85 runtime-floor fallback
 * (docs/runtime-floor.md); this card is D-pad-driven on a spatial-nav-off
 * route, so the ring is the ONLY cursor the viewer has.
 */
.playback-menu__btn:focus,
.playback-menu__btn:focus-visible {
  outline: 4px solid #f5a524;
  outline-offset: 3px;
  background: rgba(245, 165, 36, 0.16);
  border-color: #f5a524;
}
@media (prefers-reduced-motion: reduce) {
  .playback-menu__btn {
    transition: none;
  }
}
</style>
