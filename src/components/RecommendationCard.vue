<script setup lang="ts">
/**
 * RecommendationCard — displays a single "Because You Watched" recommendation.
 *
 * Shows the poster (or a placeholder), title, year, similarity score as a
 * percentage, and a "Because You Watched" reason badge. Clicking navigates
 * to the player for that media item.
 *
 * TV-SPECIFIC: No phlix-ui equivalent found for this "Because You Watched"
 * recommendation card pattern. This is specific to the TV recommendation UI.
 *
 * @category TV-Specific Component
 * @duplicate No phlix-ui equivalent - TV-specific recommendation card
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

import type { UserRecommendation } from '@phlix/contracts';
import { computed } from 'vue';
import { useMediaApiBase } from '@phlix/ui';
import { tTizen } from '../i18n/tizen';
import { safeTvImageSrc } from '../utils/tvImageSrc';

interface Props {
  /** The recommendation to display. */
  item: UserRecommendation;
}

const props = defineProps<Props>();

// M-TIZEN-39: wire art URL through the scheme allow-list (https everywhere;
// root-relative against the media base; foreign http refused). An empty result
// takes the v-else placeholder, never an unguarded :src.
const mediaBase = useMediaApiBase();
const posterSrc = computed(() => safeTvImageSrc(props.item.posterUrl, mediaBase.value));

const emit = defineEmits<{
  /** Fired when the user selects this recommendation. */
  (e: 'select', id: string): void;
}>();
</script>

<template>
  <article
    class="recommendation-card"
    role="button"
    tabindex="0"
    :aria-label="tTizen(item.year ? 'recommendations.cardAria' : 'recommendations.cardAriaNoYear', { title: item.title, year: item.year, percent: Math.round(item.score * 100) })"
    @click="emit('select', item.id)"
    @keydown.enter="emit('select', item.id)"
    @keydown.space.prevent="emit('select', item.id)"
  >
    <div class="recommendation-card__poster-wrap">
      <img
        v-if="posterSrc"
        :src="posterSrc"
        referrerpolicy="no-referrer"
        :alt="tTizen('recommendations.posterAlt', { title: item.title })"
        class="recommendation-card__poster"
        loading="lazy"
        decoding="async"
      >
      <div
        v-else
        class="recommendation-card__poster recommendation-card__poster--placeholder"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          aria-hidden="true"
        >
          <rect
            x="2"
            y="4"
            width="20"
            height="16"
            rx="2"
          />
          <path d="M2 8h20M7 12l3-2 3 3 3-4 2 2" />
        </svg>
      </div>
    </div>

    <div class="recommendation-card__info">
      <h3 class="recommendation-card__title">
        {{ item.title }}
      </h3>
      <div class="recommendation-card__meta">
        <span
          v-if="item.year"
          class="recommendation-card__year"
        >{{ item.year }}</span>
        <span class="recommendation-card__score">{{ tTizen('recommendations.matchSuffix', { percent: Math.round(item.score * 100) }) }}</span>
      </div>
      <span class="recommendation-card__reason">{{ tTizen('recommendations.becauseYouWatched') }}</span>
    </div>
  </article>
</template>

<style scoped>
.recommendation-card {
  display: flex;
  flex-direction: column;
  background: var(--surface-2);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg, 0.5rem);
  overflow: hidden;
  cursor: pointer;
  transition:
    background var(--dur-fast, 150ms) var(--ease-out, ease-out),
    border-color var(--dur-fast, 150ms) var(--ease-out, ease-out),
    transform var(--dur-fast, 150ms) var(--ease-spring, ease);
  outline: none;
}

.recommendation-card:hover {
  background: var(--surface-3);
  border-color: var(--border-strong);
}

.recommendation-card:focus-visible {
  box-shadow: 0 0 0 5px var(--accent-ring);
  border-color: var(--accent);
}

.recommendation-card:active {
  transform: scale(0.97);
}

/* ── Poster ── */
.recommendation-card__poster-wrap {
  position: relative;
  width: 100%;
  aspect-ratio: 2 / 3;
  background: var(--surface-3);
  overflow: hidden;
}

.recommendation-card__poster {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.recommendation-card__poster--placeholder {
  display: grid;
  place-items: center;
  color: var(--text-muted);
}

.recommendation-card__poster--placeholder svg {
  width: 40%;
  height: 40%;
  opacity: 0.5;
}

/* ── Info ── */
.recommendation-card__info {
  display: flex;
  flex-direction: column;
  gap: var(--space-1, 0.25rem);
  padding: var(--space-3, 0.75rem);
}

.recommendation-card__title {
  font-size: var(--text-base, 1rem);
  font-weight: 600;
  color: var(--text);
  margin: 0;
  /* Truncate long titles gracefully */
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.recommendation-card__meta {
  display: flex;
  align-items: center;
  gap: var(--space-2, 0.5rem);
  flex-wrap: wrap;
}

.recommendation-card__year {
  font-size: var(--text-sm, 0.875rem);
  color: var(--text-muted);
}

.recommendation-card__score {
  font-size: var(--text-sm, 0.875rem);
  font-weight: 600;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}

.recommendation-card__reason {
  display: inline-block;
  margin-top: var(--space-1, 0.25rem);
  padding: var(--space-1, 0.25rem) var(--space-2, 0.5rem);
  border-radius: var(--radius-sm, 0.25rem);
  /* S-tokens-17 (phlix-tokens-016): --accent-dim was never defined estate-wide;
     the fallback was Tailwind amber-500 @ 15% forking off the package's
     canonical translucent accent. --accent-soft is the package value. */
  background: var(--accent-soft);
  color: var(--accent);
  font-size: var(--text-xs, 0.75rem);
  font-weight: 500;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  align-self: flex-start;
}

@media (prefers-reduced-motion: reduce) {
  .recommendation-card {
    transition: none;
  }
  .recommendation-card:active {
    transform: none;
  }
}
</style>
