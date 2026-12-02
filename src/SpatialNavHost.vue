<script setup lang="ts">
/**
 * Renderless host for spatial navigation.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// Renderless host that opts @phlix/ui's spatial navigation in/out per route.
// It is mounted as a SECOND tiny Vue app sharing the SAME pinia + router as
// the main phlix-ui app (see main.ts), so `route` and `prefs` observe the
// real shared state. useSpatialNav re-reads `enabled` on every keydown.
//
// Spatial-nav is enabled for D-pad browsing when the TV layout is active, but
// DISABLED on the player route so phlix-ui's own Arrow seek/volume shortcuts win.
// It is ALSO disabled whenever quality-selection mode is active (the YELLOW
// button opened the on-screen QualityMenu): the focused Select owns the D-pad
// then, so spatial-nav must not contest it. On the player route it is already
// off, but gating on the shared flag keeps the invariant explicit. The flag is
// torn down on EVERY exit — the Select closing itself (rung select / Escape),
// explicit BACK/YELLOW deactivate, leaving the player route (a router.afterEach
// guard in tizenBridge), and bridge cleanup — so it can never get stuck `true`
// and freeze D-pad navigation app-wide.
//
// S526 / AD-10: the BACK key now walks a pure layer-stack ladder in
// `remote/backPolicy.ts` (row-snap → topmost-modal-close → history-back →
// explicit app exit at root). The modal-close rung dismisses the quality
// flyout FIRST, so `qualityMenuActive` still tears down on BACK exactly as
// before — the shared flag keeps gating spatial-nav out while the flyout is up.
//
// C27 / review tizen__gameux: an enabled engine with an EMPTY candidate pool is
// what made the D-pad inert — the ui bundle never invokes `v-focusable`, so
// nothing ever entered `focusableRegistry`. This host now owns populating it:
// `spatial/focusCandidates.ts` keeps every currently-interactive element under
// document.body registered while spatial-nav is enabled.
//
// TIZ-2: the watcher follows the SAME `enabled` predicate the engine reads, so
// surface-off really is pool-idle — on the player route (style churn every
// progress tick), under the quality flyout and with tv mode off the full
// candidate scan is not observing at all; only the layer mirrors stay
// tracked. The resume edge re-scans synchronously.
//
// S-tizen-04 (finding phlix-tizen-004): the watcher also SCOPES the pool to
// the topmost confining LAYER — a @phlix/ui focus trap ([data-focus-trap]),
// the rating-modal overlay ([data-rating-modal]) or a full-bleed takeover
// ([data-spatial-takeover]). The engine deliberately stays ENABLED under a
// layer so the D-pad can navigate the modal's own controls, while everything
// outside the layer's subtree drops out of the candidate pool; dismissing the
// layer restores the full pool. `spatialLayer` is the reactive source of
// truth for which layer (if any) owns navigation right now.
import { onBeforeUnmount, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useSpatialNav, usePreferencesStore, focusableRegistry } from '@phlix/ui';
import { qualityMenuActive } from './tizenBridge';
import { createFocusCandidateWatcher } from './spatial/focusCandidates';

const route = useRoute();
const prefs = usePreferencesStore();

/** Single predicate shared by the engine and the candidate watcher (TIZ-2). */
const spatialEnabled = (): boolean =>
  Boolean(prefs.tv) && route.name !== 'player' && !qualityMenuActive.value;

useSpatialNav({ enabled: spatialEnabled });

let candidateWatcher: ReturnType<typeof createFocusCandidateWatcher> | null = null;

onMounted(() => {
  candidateWatcher = createFocusCandidateWatcher({
    root: document.body,
    registry: focusableRegistry,
    active: spatialEnabled()
  });
});

// Setup-scope watch: stopped automatically with the host's effect scope.
watch(spatialEnabled, (enabled) => {
  candidateWatcher?.setActive(enabled);
});

onBeforeUnmount(() => {
  candidateWatcher?.destroy();
  candidateWatcher = null;
});
</script>

<template>
  <div style="display: none" />
</template>
