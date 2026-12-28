/**
 * RT-052 (review tizen__casualgamer #4) — the recommendations error state
 * must lead with the catalog copy, never with a raw exception message.
 *
 * Pre-cure the catch arm did `e instanceof Error ? e.message : tTizen(...)`,
 * i.e. the TRANSPORT name (axios-style "Network Error", stack-flavored text)
 * replaced the localized headline whenever the throw carried one — the exact
 * inverted priority that made a TV show English wire-speak where the catalog
 * promised localized copy (and where the vendored 7-locale table already
 * ships the right sentence). The cure keeps the headline pinned to
 * `recommendations.failed` across all locales and moves the raw message to a
 * subordinate detail line, so the diagnostic survives for support without
 * evicting the translated copy.
 *
 * The screen has no @phlix/ui or router seam that can mount without fakes, so
 * the module graph is mocked exactly like ParentalControlsWireShape.test.ts
 * (forward-importActual keeps the real i18n string exports genuine); the
 * fetcher is driven to fail two ways — an Error-carrying throw and a bare
 * string throw — which is the whole behavioral contract of the catch arm.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import type { UserRecommendation } from '@phlix/contracts';
import RecommendationsScreen from '@/screens/RecommendationsScreen.vue';
import { TIZEN_EN } from '@/i18n/tizen/locales/en';

/**
 * What the NEXT constructed ApiClient's get() will do (set per case). The
 * default is the RT-052 rejection; `getImpl` is the S-tizen-007 leg, which
 * needs a DEFERRED reply so the test controls which person's payload lands in
 * which dedup entry.
 */
const behavior: {
  rejectWith: unknown;
  getImpl: (() => Promise<unknown>) | null;
} = { rejectWith: new Error('Network Error'), getImpl: null };

// S-tizen-007 — the screen reads the sealed bundle's auth store in-component
// (the same seam QuickConnectPanel uses), so the fake is mutable and the test
// drives the identity swap directly.
const fakeAuth: { isLoggedIn: boolean; user: { id: string } | null } = {
  isLoggedIn: false,
  user: null,
};

vi.mock('vue-router', () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
}));

vi.mock('@phlix/ui', async () => ({
  // Forward the real pure-string exports the i18n accessor imports: the mock
  // replaces the whole module graph, and these must stay genuine.
  ...(await vi.importActual<Record<string, unknown>>('@phlix/ui')),
  useApiBase: () => ({ value: 'http://server.test' }),
  useMediaApiBase: () => ({ value: 'http://server.test' }),
  useAuthStore: () => fakeAuth,
  ApiClient: class {
    async get<T = unknown>(): Promise<T> {
      if (behavior.getImpl) return (await behavior.getImpl()) as T;
      throw behavior.rejectWith;
    }
  },
}));

describe('RecommendationsScreen — RT-052 error-copy priority', () => {
  it('an Error-carrying failure shows the catalog headline, not the raw message', async () => {
    behavior.rejectWith = new Error('Network Error');
    const wrapper = mount(RecommendationsScreen, { global: { plugins: [createPinia()] } });
    await flushPromises();

    const headline = wrapper.find('.recommendations-screen__error p');
    expect(headline.exists()).toBe(true);
    // Pre-cure this node carried the transport's 'Network Error' verbatim.
    expect(headline.text()).toBe(TIZEN_EN.recommendations.failed);

    // The raw message survives as a subordinate diagnostic line — useful to
    // support, never as the localized surface copy.
    const detail = wrapper.find('.recommendations-screen__error-detail');
    expect(detail.exists()).toBe(true);
    expect(detail.text()).toBe('Network Error');
  });

  it('a non-Error throw keeps the catalog headline and shows NO detail line', async () => {
    behavior.rejectWith = 'bare string refusal';
    const wrapper = mount(RecommendationsScreen, { global: { plugins: [createPinia()] } });
    await flushPromises();

    expect(wrapper.find('.recommendations-screen__error p').text()).toBe(
      TIZEN_EN.recommendations.failed,
    );
    // Nothing Error-shaped was thrown — inventing a detail line would print
    // 'null'; the headline is the whole story for this arm.
    expect(wrapper.find('.recommendations-screen__error-detail').exists()).toBe(false);
  });
});

/**
 * S-tizen-007 (finding tizen-007 Medium) — identity-scoped coalescing.
 *
 * `GET /api/v1/me/recommendations` is served per person, but the dedup key was
 * `{kind, limit}` alone, so a B who arrived inside A's coalesce window joined
 * A's in-flight promise and rendered A's list — A's payload, including signed
 * streamUrls, on B's screen. The cure puts the account in the key; this is the
 * end-to-end pin that the split actually holds, driven through TWO mounted
 * screens over the real shared singleton store.
 */
describe('RecommendationsScreen — S-tizen-007 account-scoped coalescing', () => {
  const rec = (id: string, title: string): UserRecommendation => ({
    id,
    title,
    posterUrl: null,
    year: 2026,
    score: 0.9,
    reason: 'because_you_watched',
    computedAt: '2026-12-28T00:00:00.000Z',
  });

  it("an A→B swap inside the coalesce window cannot deliver A's payload to B", async () => {
    // One deferred GET per UNDERLYING fetch: pending.length is therefore a
    // direct read of how many entries the store actually opened.
    const pending: { resolve: (v: unknown) => void }[] = [];
    behavior.getImpl = () => {
      let settle: (v: unknown) => void = () => {};
      const promise = new Promise<unknown>((resolve) => {
        settle = resolve;
      });
      pending.push({ resolve: settle });
      return promise;
    };

    // Person A opens the screen; their GET is still in flight.
    fakeAuth.isLoggedIn = true;
    fakeAuth.user = { id: 'usr-a' };
    const screenA = mount(RecommendationsScreen, { global: { plugins: [createPinia()] } });
    await flushPromises();
    expect(pending.length).toBe(1);

    // The account swaps mid-window and B opens the same screen.
    fakeAuth.user = { id: 'usr-b' };
    const screenB = mount(RecommendationsScreen, { global: { plugins: [createPinia()] } });
    await flushPromises();

    // PRE-CURE this stayed 1: B coalesced onto A's fetch and was served A's
    // reply. Carrying the account makes B open its OWN entry.
    expect(pending.length).toBe(2);

    // Resolve in the hostile order — B's reply first, A's late.
    pending[1].resolve({ recommendations: [rec('b-1', 'B ONLY')] });
    await flushPromises();
    pending[0].resolve({ recommendations: [rec('a-1', 'A ONLY')] });
    await flushPromises();

    expect(screenB.findAll('.recommendation-card__title').map((n) => n.text())).toEqual(['B ONLY']);
    expect(screenA.findAll('.recommendation-card__title').map((n) => n.text())).toEqual(['A ONLY']);
    // The leak the finding names, pinned by absence in both directions.
    expect(screenB.html()).not.toContain('A ONLY');
    expect(screenA.html()).not.toContain('B ONLY');

    behavior.getImpl = null;
    fakeAuth.isLoggedIn = false;
    fakeAuth.user = null;
  });

  it('the coalesce key carries the account dimension (source pin)', () => {
    // The behavioral test above proves the split; this keeps a future edit from
    // quietly dropping the dimension again while the behavior still looks
    // green under a single-identity test.
    const code = readFileSync(
      path.resolve(__dirname, '..', '..', 'src', 'screens', 'RecommendationsScreen.vue'),
      'utf8',
    );
    expect(code).toMatch(/kind:\s*'recommendations',\s*limit:\s*20,\s*account/);
  });
});
