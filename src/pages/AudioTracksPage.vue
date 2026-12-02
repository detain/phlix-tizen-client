<script lang="ts">
import { ApiClient } from '@phlix/ui';
import type { AudioTrack, SubtitleTrack } from '@phlix/contracts';

/**
 * S407: the shared playback-info tracks loader. The wire tuple
 * `GET /api/v1/media/{id}/playback-info` keeps EXACTLY ONE client-side URL
 * literal (the route gate's per-file census pins `AudioTracksPage.vue: 1`) —
 * every consumer of the rails imports THIS function instead of minting its
 * own literal (S407's subtitle consumer does; the gate's pins stay untouched).
 * The server always emits both rails (`MediaItemController::getPlaybackInfo`,
 * `StreamTrackShaper`-shaped). The response passes through VERBATIM —
 * consumers type the playback.ts WIRE pair, no hand-map (S404 ruling: the old
 * `Stream*` DB-mirror hand-map silently discarded wire keys).
 */
export interface PlaybackInfoTracksResponse {
  audio_tracks?: AudioTrack[];
  subtitle_tracks?: SubtitleTrack[];
}

export async function fetchPlaybackInfoTracks(
  baseUrl: string,
  itemId: string,
): Promise<PlaybackInfoTracksResponse> {
  const client = new ApiClient({ baseUrl });
  return client.get<PlaybackInfoTracksResponse>(
    `/api/v1/media/${encodeURIComponent(itemId)}/playback-info`,
  );
}

/**
 * S407 NAMED REFUSAL (audio tracks). The vendored `@phlix/ui` player store (dist/stores/usePlayerStore.d.ts) exposes NO audio-track surface: no
 * `audioTracks`/`currentAudioTrackId` state, no `setAudioTrack`/
 * `switchAudioTrack`/`setAudioTrackId` action, and no `hls` instance (only
 * `hlsMasterUrl`). The pre-S407 `onSelectTrack` duck-probed exactly those four
 * names and silently no-op'd on every miss (the S406 phantom-rail class). The
 * probes are replaced by this stated limit — `TrackApplyBoundary.test.ts`
 * asserts the real store surface, so if a genuine audio API lands, the
 * boundary test goes RED and this refusal must be retired with it.
 * (W-min167 copy cure: this API inventory used to sit in the RENDERED string;
 * a TV viewer gets plain language — the store names live in this comment,
 * where developers read them.)
 */
export const AUDIO_TRACK_APPLY_UNSUPPORTED_UI_STORE =
  'This player can’t switch audio tracks yet — your choice is remembered for next time.';
// i18n: this export stays the English ANCHOR the boundary tests import; the
// rendered refusal goes through the own-catalog (audioTracks.applyRefusal),
// whose value is pinned byte-identical to this constant by tizenI18n.test.ts.
</script>

<script setup lang="ts">
/**
 * AudioTracksPage — displays the available audio tracks for a media item.
 *
 * Fetches from `GET /api/v1/media/{id}/playback-info` (`audio_tracks`, shaped
 * by the server's StreamTrackShaper) via the shared S407 loader. S280 finding:
 * this page previously called `GET /api/v1/media/{id}/audio-tracks`, a route
 * phlix-server never registered — the fallback silently threw on every
 * non-HLS item and the page rendered an empty list. `playback-info` is the
 * registered rail (`MediaItemController::getPlaybackInfo()`), and `@phlix/ui`'s
 * own player already reads its audio tracks from there.
 *
 * S407: selecting a row is a NAMED REFUSAL (`AUDIO_TRACK_APPLY_UNSUPPORTED_UI_STORE`),
 * not a silent no-op — the vendored store has no audio surface. The viewer
 * stays on the page and sees the reason.
 *
 * S511 (AD-18) — LANGUAGE PREFERENCE MEMORY. Live audio switching is still out
 * of reach (the named refusal above stands untouched), but a choice is NOT
 * wasted: this page records it through `useTrackPreferenceStore` — per-item
 * memory now and pushed to the account's `preferred_audio_language` through the
 * existing settings endpoint — so the selection survives and is honoured on any
 * surface that can apply it (and by the server's own defaulting). On load the
 * currently preferred language is resolved from the same ladder and shown as a
 * marker, without pretending a row is actively playing (AC2: with no preference
 * nothing is marked and the refusal is the only message, exactly as before).
 *
 * Route: /app/audio-tracks/:id  (registered via buildExtraRoutes in main.ts)
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useApiBase } from '@phlix/ui';
// NOTE: `AudioTrack` type + `ApiClient` + the shared loader live in the plain
// <script> block above — both blocks compile into ONE module scope, so they
// are deliberately NOT re-imported here.
import AudioTrackList from '../components/AudioTrackList.vue';
import { tTizen } from '../i18n/tizen';
import { useTrackPreferenceStore } from '../stores/useTrackPreferenceStore';

const route = useRoute();
const router = useRouter();
const apiBase = useApiBase();
const trackPreference = useTrackPreferenceStore();

const audioTracks = ref<AudioTrack[]>([]);
const loading = ref(true);
const error = ref<string | null>(null);
const errorDetail = ref<string | null>(null);
/** S407: the visible named refusal, set when the viewer picks a row. */
const refusal = ref<string | null>(null);
/** S511: the remembered audio language for this title (ladder result), if any. */
const preferredLanguage = ref<string | null>(null);
/** S511: transient confirmation that a pick was remembered (shown only once the account write settled — w13: RT-085). */
const savedConfirmation = ref<string | null>(null);
/** w13: RT-085 honest counterpart — the account write failed; local memory still holds. */
const saveFailure = ref<string | null>(null);
/**
 * w13: RT-085 last-choice sequence. Rapid picks collapse to one coalesced
 * write upstream; each in-flight callback carries the seq of the pick that
 * owned the note, and a callback for a superseded pick must not overwrite the
 * newer one's note when it finally settles.
 */
let persistSeq = 0;

/**
 * phlix-tizen-055: loader generation. mediaId changes (the watch below), a
 * cold mount, and a Retry click all (re-)enter `loadAudioTracks`; every
 * entry claims a NEW generation and every post-await write applies only
 * while its own generation is still current. Without it, a slow reply for
 * the PREVIOUS item could land after the next item's load and strand the
 * page on foreign tracks (measured: `const id` pre-await, list write
 * post-await, no re-check). This is the house T-07 `++gen`/`gen !== cur`
 * idiom (useRequestsStore / music store) — deliberately NOT a second
 * race-defense mechanism (TN-8): the counter supersedes a `mediaId` string
 * re-check, and it additionally covers same-item Retry bursts and stale
 * error/`loading` writes a bare id-compare would miss.
 */
let loadGeneration = 0;

const mediaId = computed(() => String(route.params.id ?? ''));

/**
 * S407 honest active-row state: null — the vendored store carries no
 * current-audio-track, so no row may claim to be active (a duck-probe of
 * absent fields pretended otherwise). S511 keeps this null: a STORED
 * preference is shown as `preferredLanguage` text, never faked as "playing".
 */
const activeTrackId = computed<string | null>(() => null);

async function loadAudioTracks(): Promise<void> {
  // phlix-tizen-055: claim the generation FIRST, so even the empty-id arm
  // supersedes whatever load was in flight.
  const gen = ++loadGeneration;
  const id = mediaId.value;
  if (!id) {
    error.value = tTizen('common.noMediaId');
    loading.value = false;
    return;
  }

  loading.value = true;
  error.value = null;
  errorDetail.value = null;
  refusal.value = null;

  try {
    // S407: single honest path. The old `storeAny.audioTracks` probe tested a
    // field the vendored store does not have — it missed on every call and the
    // fetch below was the only live rail, so the fiction is gone and the wire
    // fetch is simply THE source.
    const response = await fetchPlaybackInfoTracks(apiBase.value, id);
    // phlix-tizen-055: a superseded reply writes NOTHING for the old item.
    if (gen !== loadGeneration) return;
    audioTracks.value = response.audio_tracks ?? [];

    // S511: surface the remembered language (per-item memory → account pref).
    if (!trackPreference.loaded) {
      await trackPreference.load(apiBase.value);
      if (gen !== loadGeneration) return; // phlix-tizen-055 (second await)
    }
    const resolved = trackPreference.resolveDefault(
      id,
      'audio',
      audioTracks.value.map((t) => t.language),
    );
    preferredLanguage.value = resolved.language;
  } catch (e) {
    if (gen !== loadGeneration) return; // phlix-tizen-055: the newer load owns the UI
    error.value = tTizen('audioTracks.loadFailed');
    errorDetail.value = e instanceof Error ? e.message : null;
    audioTracks.value = [];
    preferredLanguage.value = null;
  } finally {
    // phlix-tizen-055: only the current generation may clear the busy flag —
    // a stale completion must not end the spinner the newer load raised.
    if (gen === loadGeneration) loading.value = false;
  }
}

/**
 * S407 named refusal replaces the 4-way duck-probe (setAudioTrack /
 * switchAudioTrack / setAudioTrackId / hls.audioTrack — none exist on the
 * vendored store; every branch silently missed and the page `router.back()`d
 * as if something applied). The viewer sees the exact boundary instead and
 * keeps the list open.
 *
 * S511: alongside the honest refusal, the choice is RECALLED to memory (per-item
 * + account) and a saved-confirmation shown — the pick is not lost even though it
 * cannot be applied live on this store today.
 *
 * w13: RT-085 — the confirmation is no longer printed BEFORE the write. The
 * store coalesces rapid picks (latest-wins) and resolves whether the account
 * PUT actually settled; only then does this page claim the choice is
 * "Remembered", or honestly say it is kept on the device alone.
 */
function onSelectTrack(track: AudioTrack): void {
  refusal.value = tTizen('audioTracks.applyRefusal');
  const language = track.language;
  if (!language) return;
  preferredLanguage.value = language;
  const seq = ++persistSeq;
  savedConfirmation.value = null;
  saveFailure.value = null;
  void trackPreference.persist(apiBase.value, mediaId.value, 'audio', language).then(
    (settled) => {
      if (seq !== persistSeq) return; // a newer pick owns the note now
      if (settled) {
        savedConfirmation.value = tTizen('audioTracks.rememberedNote', { language });
      } else {
        saveFailure.value = tTizen('audioTracks.saveFailedNote', { language });
      }
    },
  );
}

function goBack(): void {
  void router.back();
}

onMounted(loadAudioTracks);
watch(mediaId, loadAudioTracks);
</script>

<template>
  <div class="audio-tracks-page">
    <header class="audio-tracks-page__header">
      <button
        class="audio-tracks-page__back"
        type="button"
        :aria-label="tTizen('common.goBack')"
        @click="goBack"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M19 12H5M12 19l-7-7 7-7" />
        </svg>
      </button>
      <h1 class="audio-tracks-page__title">
        <template v-if="loading">
          {{ tTizen('audioTracks.loadingTitle') }}
        </template>
        <template v-else-if="audioTracks.length">
          {{ tTizen(audioTracks.length === 1 ? 'audioTracks.headingOne' : 'audioTracks.headingOther', { count: audioTracks.length }) }}
        </template>
        <template v-else>
          {{ tTizen('audioTracks.title') }}
        </template>
      </h1>
    </header>

    <div
      v-if="loading"
      class="audio-tracks-page__loading"
      role="status"
      aria-busy="true"
      :aria-label="tTizen('audioTracks.loadingAria')"
    >
      <div class="tv-loading-skeleton" aria-hidden="true"><span /><span /><span /></div>
      <p>{{ tTizen('audioTracks.loading') }}</p>
    </div>

    <div
      v-else-if="error"
      class="audio-tracks-page__error"
      role="alert"
    >
      <p>{{ error }}</p>
      <p v-if="errorDetail">{{ errorDetail }}</p>
      <button
        type="button"
        class="audio-tracks-page__retry"
        @click="loadAudioTracks"
      >
        {{ tTizen('common.retry') }}
      </button>
    </div>

    <div
      v-else-if="audioTracks.length === 0"
      class="audio-tracks-page__empty"
    >
      <p>{{ tTizen('audioTracks.empty') }}</p>
    </div>

    <template v-else>
      <p
        v-if="preferredLanguage && !savedConfirmation && !saveFailure"
        class="audio-tracks-page__preferred"
        role="status"
      >
        {{ tTizen('audioTracks.preferredNote', { language: preferredLanguage }) }}
      </p>
      <p
        v-if="savedConfirmation"
        class="audio-tracks-page__saved"
        role="status"
      >
        {{ savedConfirmation }}
      </p>
      <p
        v-if="saveFailure"
        class="audio-tracks-page__save-failed"
        role="status"
      >
        {{ saveFailure }}
      </p>
      <p
        v-if="refusal"
        class="audio-tracks-page__refusal"
        role="alert"
      >
        {{ refusal }}
      </p>
      <AudioTrackList
        :tracks="audioTracks"
        :active-track-id="activeTrackId"
        :on-select="onSelectTrack"
      />
    </template>
  </div>
</template>

<style scoped>
.audio-tracks-page {
  width: 100%;
  max-width: 800px;
  margin: 0 auto;
  padding: var(--space-6, 1.5rem);
}

.audio-tracks-page__header {
  display: flex;
  align-items: center;
  gap: var(--space-4, 1rem);
  margin-bottom: var(--space-6, 1.5rem);
  padding-bottom: var(--space-4, 1rem);
  border-bottom: 1px solid var(--border-subtle, #3f3f46);
}

.audio-tracks-page__back {
  display: grid;
  place-items: center;
  width: 2.5rem;
  height: 2.5rem;
  border: none;
  border-radius: var(--radius-full, 9999px);
  background: var(--surface-2, #1f1f23);
  color: var(--text-muted, #a1a1aa);
  cursor: pointer;
  transition:
    background var(--dur-fast, 150ms) var(--ease-out, ease-out),
    color var(--dur-fast, 150ms) var(--ease-out, ease-out);
  flex-shrink: 0;
}

.audio-tracks-page__back svg {
  width: 1.25rem;
  height: 1.25rem;
}

.audio-tracks-page__back:hover {
  background: var(--surface-3, #27272a);
  color: var(--text, #e4e4e7);
}

.audio-tracks-page__back:focus-visible {
  outline: none;
  box-shadow: 0 0 0 5px var(--accent-ring, rgba(245, 158, 11, 0.5));
}

.audio-tracks-page__title {
  font-family: var(--font-display, 'Fraunces', serif);
  font-size: var(--text-2xl, 1.5rem);
  font-weight: 700;
  color: var(--text, #e4e4e7);
  margin: 0;
}

.audio-tracks-page__loading,
.audio-tracks-page__error,
.audio-tracks-page__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-4, 1rem);
  padding: var(--space-10, 2.5rem);
  text-align: center;
  color: var(--text-muted, #a1a1aa);
}

.audio-tracks-page__retry {
  padding: var(--space-2, 0.5rem) var(--space-4, 1rem);
  border: 1px solid var(--border-strong, #52525b);
  border-radius: var(--radius-md, 0.375rem);
  background: var(--surface-2, #1f1f23);
  color: var(--text, #e4e4e7);
  font-size: var(--text-sm, 0.875rem);
  cursor: pointer;
  transition:
    background var(--dur-fast, 150ms) var(--ease-out, ease-out),
    border-color var(--dur-fast, 150ms) var(--ease-out, ease-out);
}

.audio-tracks-page__retry:hover {
  background: var(--surface-3, #27272a);
  border-color: var(--accent-ring, rgba(245, 158, 11, 0.5));
}

.audio-tracks-page__retry:focus-visible {
  outline: none;
  box-shadow: 0 0 0 5px var(--accent-ring, rgba(245, 158, 11, 0.5));
}

.audio-tracks-page__refusal {
  margin: 0 0 var(--space-4, 1rem);
  padding: var(--space-3, 0.75rem) var(--space-4, 1rem);
  border: 1px solid var(--accent, #f59e0b);
  border-radius: var(--radius-md, 0.375rem);
  background: var(--surface-2, #1f1f23);
  color: var(--accent, #f59e0b);
  font-size: var(--text-sm, 0.875rem);
}

.audio-tracks-page__preferred,
.audio-tracks-page__saved,
.audio-tracks-page__save-failed {
  margin: 0 0 var(--space-3, 0.75rem);
  color: var(--text-muted, #a1a1aa);
  font-size: var(--text-sm, 0.875rem);
}

.audio-tracks-page__saved {
  color: var(--accent, #f59e0b);
}

@media (prefers-reduced-motion: reduce) {
  .audio-tracks-page__back,
  .audio-tracks-page__retry {
    transition: none;
  }
}
</style>
