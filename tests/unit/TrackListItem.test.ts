/**
 * TrackListItem — the component's first same-name test (phlix-tizen-073).
 *
 * Pre-cure the only gap the finding named was BOTH halves: no suite existed
 * for this mounted component, and `formatDuration` rendered 3600 s as
 * '60:00' — no hour bucket at all. The cure added the h:mm:ss arm; this
 * suite pins the whole duration ladder (including the exact-hour conviction
 * case the old shape failed) plus the row's interaction contract: the
 * catalog-pinned `durationAria` label, play emission from the row (click /
 * Enter / Space) and the stop-propagating play button, and the playing
 * indicator replacing the track number.
 *
 * Real `tTizen()` resolves the English catalog under jsdom (the lazy
 * `resolveLocale()` path — no boot, no override), so the aria strings are
 * asserted against the live `TIZEN_EN` leaves, not hand-copied prose.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import TrackListItem from '@/components/TrackListItem.vue';
import type { MusicTrack } from '@/stores/useMusicStore';
import { TIZEN_EN } from '@/i18n/tizen/locales/en';

const createTrack = (overrides: Partial<MusicTrack> = {}): MusicTrack => ({
  id: 7,
  mediaItemId: 'media-7',
  albumId: 2,
  artistId: 3,
  title: 'Long Way Home',
  trackNumber: 4,
  discNumber: 1,
  durationSecs: 187,
  ...overrides,
});

function mountComponent(track: MusicTrack, isPlaying = false) {
  return mount(TrackListItem, { props: { track, isPlaying } });
}

describe('TrackListItem', () => {
  describe('formatDuration — the m:ss / h:mm:ss ladder', () => {
    const duration = (seconds: number) =>
      mountComponent(createTrack({ durationSecs: seconds })).find(
        '.track-list-item__duration'
      ).text();

    it('renders zero as 0:00', () => {
      expect(duration(0)).toBe('0:00');
    });

    it('pads sub-minute seconds', () => {
      expect(duration(5)).toBe('0:05');
    });

    it('renders minutes with a padded second field', () => {
      expect(duration(187)).toBe('3:07');
    });

    it('keeps the last minute-level value unbucketed at 59:59', () => {
      expect(duration(3599)).toBe('59:59');
    });

    it('cures the hour-exact case: 3600 s is 1:00:00, never 60:00', () => {
      // Pre-cure this rendered '60:00' (the finding's exact repro).
      expect(duration(3600)).toBe('1:00:00');
    });

    it('pads the hour arm minutes and seconds', () => {
      expect(duration(3723)).toBe('1:02:03');
      expect(duration(7325)).toBe('2:02:05');
    });

    it('leaves hours unpadded past ten', () => {
      expect(duration(36000)).toBe('10:00:00');
    });

    it('drops whole hours from the minute field (no 65-minute carry)', () => {
      // 1 h 5 m 0 s — the naive floor(seconds/60) minute carry would print
      // '1:65:00'; the % 3600 split must bound minutes under 60.
      expect(duration(3900)).toBe('1:05:00');
    });
  });

  describe('rendering', () => {
    it('shows title and track number', () => {
      const wrapper = mountComponent(createTrack());
      expect(wrapper.find('.track-list-item__title').text()).toBe('Long Way Home');
      expect(wrapper.find('.track-list-item__number').text()).toBe('4');
    });

    it('shows an em dash when the track number is absent', () => {
      const wrapper = mountComponent(createTrack({ trackNumber: null }));
      expect(wrapper.find('.track-list-item__number').text()).toBe('—');
    });

    it('carries the catalog durationAria template with the rendered duration', () => {
      const wrapper = mountComponent(createTrack({ durationSecs: 3600 }));
      const expected = TIZEN_EN.tracks.durationAria
        .replace('{title}', 'Long Way Home')
        .replace('{duration}', '1:00:00');
      expect(wrapper.find('.track-list-item').attributes('aria-label')).toBe(expected);
    });

    it('marks the playing row and swaps the number for the indicator', () => {
      const wrapper = mountComponent(createTrack(), true);
      expect(wrapper.classes()).toContain('track-list-item--playing');
      expect(wrapper.find('.track-list-item__playing-indicator').exists()).toBe(true);
      expect(wrapper.find('.track-list-item__number').text()).toBe('');
    });
  });

  describe('play emission', () => {
    it('clicking the row emits play with the track id', async () => {
      const wrapper = mountComponent(createTrack({ id: 42 }));
      await wrapper.find('.track-list-item').trigger('click');
      expect(wrapper.emitted('play')).toEqual([[42]]);
    });

    it('Enter and Space on the row emit play', async () => {
      const wrapper = mountComponent(createTrack({ id: 42 }));
      await wrapper.find('.track-list-item').trigger('keydown.enter');
      await wrapper.find('.track-list-item').trigger('keydown.space');
      expect(wrapper.emitted('play')).toEqual([[42], [42]]);
    });

    it('the play button emits exactly once — click.stop keeps the row handler silent', async () => {
      const wrapper = mountComponent(createTrack({ id: 42 }));
      await wrapper.find('.track-list-item__play').trigger('click');
      expect(wrapper.emitted('play')).toEqual([[42]]);
    });

    it('the play button carries the catalog playAria label', () => {
      const wrapper = mountComponent(createTrack());
      expect(wrapper.find('.track-list-item__play').attributes('aria-label')).toBe(
        TIZEN_EN.tracks.playAria.replace('{title}', 'Long Way Home')
      );
    });
  });
});
