/**
 * Tizen-OWN English message catalog — every user-facing string the Tizen client
 * renders outside the `@phlix/ui` seam (boot chrome, TV overlays, D-pad lists,
 * the Quick-Connect panel, parental controls pages, track pages, screens).
 *
 * ## Shape mirrors the ui catalog on purpose
 *
 * Two levels (`group.key`), values typed as plain `string` (no `as const` —
 * same widening `@phlix/ui`'s `DEFAULT_MESSAGES` relies on so override tables
 * stay assignable; each group carries only `satisfies Record<string, string>`
 * as a non-string guard), `{name}` interpolation placeholders (mirroring ui's
 * `createTranslator`), and the same dotted-key union (`TizenMessageKey`).
 *
 * ## The byte-identity contract
 *
 * Every value here is the EXACT literal that previously sat inline at its call
 * site (review-pinned inventory, branch `feat/i18n-messages-wiring` @ 22a6955).
 * Interpolated originals became `{param}` templates; the surrounding call sites
 * pass the same runtime values. `tests/unit/tizenI18n.test.ts` pins every
 * value verbatim — changing a string here without changing the pin there is a
 * loud test failure, and the reverse drift is caught by the same file's
 * "catalog covers every key" integrity suite.
 *
 * ## Adding a locale
 *
 * See `src/i18n/tizen/index.ts` — one new override file + one registry line.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

/**
 * Cross-page primitives the Tizen client repeats verbatim (retry buttons,
 * back-affordance aria labels, generic form verbs). Grouped `common` exactly
 * like ui's `common` group so the two catalogs read alike.
 */
const common = {
  retry: 'Retry',
  goBack: 'Go back',
  loading: 'Loading…',
  loadMore: 'Load more',
  noMediaId: 'Nothing to show — open this from a video.',
  unknown: 'Unknown',
  edit: 'Edit',
  delete: 'Delete',
  cancel: 'Cancel',
  save: 'Save',
  saving: 'Saving…',
  add: 'Add',
  adding: 'Adding…',
  active: 'Active',
  inactive: 'Inactive',
  unlimited: 'Unlimited',
  name: 'Name',
} satisfies Record<string, string>;

const menu = {
  browse: 'Browse',
  forYou: 'For You',
  settings: 'Settings',
  tvSettings: 'TV Settings',
  parentalControls: 'Parental Controls',
  admin: 'Admin',
  // S-tizen-006: the GREEN-key playback menu's title (its three rows reuse
  // the picker pages' own titles — the menu says what the page it opens says).
  playback: 'Playback menu',
} satisfies Record<string, string>;

const boot = {
  failedStart: 'Phlix failed to start: {message}',
  // The stated next step for a first-day user (casualgamer ledger): always
  // shown under the headline, above the raw diagnostic ring.
  retryHint: 'Try closing Phlix and opening it again.',
  // Label for the raw on-device failure ring quoted under the boot-failure
  // screen (error-visibility brief). The entries themselves stay untranslated
  // engine text (ja.ts precedent: translate the prose, quote the diagnostic).
  recentFailures: 'Recent failures:',
  // Static S515 AD-3 CSS-only splash (index.html): rendered with ZERO JS, so it
  // cannot call tTizen without violating the splash design. Cataloged anyway —
  // byte-pinned against index.html by tests/unit/tizenI18n.test.ts — so a future
  // locale wave has the string and its drift guard. The 'Phlix' wordmark beside
  // it is brand identity and stays excluded.
  splashHint: 'Booting',
} satisfies Record<string, string>;

const hub = {
  pausedNotice: 'Hub connection paused — it resumes when you open the app again.',
  // phlix-tizen-058: a hub/voice “play X” the resolver could not load. One
  // auto-dismissing notice (S510 lane), naming the title that was asked for.
  unresolvedNotice: 'Couldn’t start {title} — it isn’t available right now.',
  // tizen-038: a hub/voice “play X” the TIZ-17 skew guard consumed unplayed
  // because the frame sat too far from the TV clock. Same notice lane, same
  // single disclosure — before this the dead request produced zero feedback.
  staleNotice: 'That request to play {title} was too old to start — ask again.',
} satisfies Record<string, string>;

const chapters = {
  loadFailed: 'Failed to load chapters',
  fallbackTitle: 'Chapter {index}',
  listAria: 'Chapter list',
  countAria: '{count} chapters',
  itemAria: '{title}, {time}',
  // ChaptersPage chrome (heading tri-state + load affordances). The count
  // heading keeps ui's singular/plural shape as two pinned keys
  // ('{n} Chapter' / '{n} Chapters') so the English render is byte-identical to the ternary it
  // replaces; locales with different plural rules override per CLDR later.
  title: 'Chapters',
  loadingTitle: 'Chapters…',
  loadingAria: 'Loading chapters',
  loading: 'Loading chapters…',
  empty: 'No chapters available for this media.',
  countHeadingOne: '{count} Chapter',
  countHeadingOther: '{count} Chapters',
} satisfies Record<string, string>;

const screensaver = {
  wakeHint: 'Press any key to wake.',
} satisfies Record<string, string>;

/**
 * S-tizen-003 (finding tizen-003): the exit-confirmation card the BACK ladder
 * raises at the app root. The destructive arm (EXIT) wears the amber primary;
 * the safe arm (STAY) is the ghost — the copy never nags the viewer out.
 */
const exitConfirm = {
  title: 'Leave Phlix?',
  body: 'This closes the app on this TV. Choose Stay to keep watching.',
  stay: 'Stay',
  exit: 'Exit',
} satisfies Record<string, string>;

const tvSettings = {
  title: 'TV Settings',
  idleLabel: 'Screensaver',
  idleHint: 'Idle time before the screensaver starts. Press left or right to change.',
  minutes: '{minutes} min',
  telemetryLabel: 'Anonymous usage stats',
  telemetryOn: 'On',
  telemetryOff: 'Off',
  telemetryHint: 'Press OK to turn anonymous usage stats on or off. A single periodic signal (device id, app version) — no titles, no account.',
} satisfies Record<string, string>;

const telemetry = {
  aria: 'Help improve Phlix',
  title: 'Share anonymous usage stats?',
  body: 'A single periodic signal (device id, app version) — no titles, no account. Nothing is sent until you choose; you can change this later in TV Settings.',
  enable: 'Enable',
  notNow: 'Not now',
} satisfies Record<string, string>;

const audioTracks = {
  listAria: 'Audio track list',
  countAria: '{count} audio tracks',
  mono: 'Mono',
  stereo: 'Stereo',
  title: 'Audio Tracks',
  loadingAria: 'Loading audio tracks',
  loading: 'Loading audio tracks…',
  loadFailed: 'Failed to load audio tracks',
  empty: 'No alternative audio tracks available for this media.',
  // Row-meta bitrate. Deferred review m21 (2026-11-03): the space-less glue
  // (`320kbps`) contradicted parentalControls.bandwidthKbps's `3000 kbps` on a
  // sibling surface; the catalog now owns ONE unit-space law — value + space +
  // unit. This format string is byte-identical in all seven locale tables
  // (EN_LEAK_OK allow-listed), so all seven moved together in this commit.
  bitrateKbps: '{value} kbps',
  // Page heading chrome (same tri-state shape the chapters/recommendations
  // pages use; One/Other pair keeps the English ternary render byte-identical).
  loadingTitle: 'Audio Tracks…',
  headingOne: '{count} Audio Track',
  headingOther: '{count} Audio Tracks',
  preferredNote: 'Preferred for this title: {language}',
  rememberedNote:
    'Remembered {language} as your preferred audio language for this title.',
  // w13 RT-085: the confirmation now rides the settled account write — this is
  // the honest counterpart shown when that write failed (local memory holds).
  saveFailedNote:
    'Could not save {language} to your account — this device still remembers your choice.',
  applyRefusal:
    'This player can’t switch audio tracks yet — your choice is remembered for next time.',
} satisfies Record<string, string>;

const subtitleTracks = {
  listAria: 'Subtitle track list',
  countAria: '{count} subtitle tracks',
  noneAria: 'No subtitles',
  off: 'Off',
  sdhBadge: 'SDH',
  hearingImpaired: 'hearing impaired',
  title: 'Subtitle Tracks',
  loadingAria: 'Loading subtitle tracks',
  loading: 'Loading subtitle tracks…',
  loadFailed: 'Failed to load subtitle tracks',
  empty: 'No subtitle tracks available for this media.',
  loadingTitle: 'Subtitle Tracks…',
  headingOne: '{count} Subtitle Track',
  headingOther: '{count} Subtitle Tracks',
  languageNote:
    'Subtitles are matched by language — rows sharing a language behave identically.',
} satisfies Record<string, string>;

const tracks = {
  durationAria: '{title} — {duration}',
  playAria: 'Play {title}',
} satisfies Record<string, string>;

const recommendations = {
  cardAria: '{title} ({year}) — {percent}% match',
  cardAriaNoYear: '{title} — {percent}% match',
  posterAlt: 'Poster for {title}',
  matchSuffix: '{percent}% match',
  becauseYouWatched: 'Because You Watched',
  failed: 'Failed to load recommendations',
  heading: 'For You',
  headingEllipsis: 'For You…',
  // S-tizen-027 (phlix-tizen-037): the flat template rendered "1
  // Recommendations". The English base now carries the CLDR One|Other pipe the
  // five latin overrides already used — the accessor picks a form by
  // `params.count` through ui's `selectPluralTemplate` (index.ts), so the
  // singular is honest at count=1 and the call site is unchanged. Every OTHER
  // en plural keeps the One/Other key-pair convention; the named exception is
  // pinned in tests/unit/tizenI18n.test.ts + i18nLocales.test.ts.
  headingCount: '{count} Recommendation | {count} Recommendations',
  loadingAria: 'Loading recommendations',
  loading: 'Loading recommendations…',
  empty: 'No recommendations yet. Keep watching to get personalized suggestions.',
  gridAria: '{count} recommendations',
} satisfies Record<string, string>;

const music = {
  artistsTitle: 'Artists',
  albumsTitle: 'Albums',
  tracksTitle: 'Tracks',
  musicTitle: 'Music',
  loadingAria: 'Loading music',
  loading: 'Loading music…',
  noMusicFound: 'No music found.',
  artistsAria: '{count} artists',
  albumsAria: '{count} albums',
  tracksAria: '{count} tracks',
  loadMoreArtistsAria: 'Load more artists — showing {shown} of {total}',
  loadMoreAlbumsAria: 'Load more albums — showing {shown} of {total}',
  albumCardAria: '{title} ({year}) — {count} tracks',
  albumCardAriaNoYear: '{title} — {count} tracks',
  albumArtAria: 'Album art for {title}',
  albumMeta: '{year} · {count} tracks',
  // MusicAlbumCard body count ("1 track" / "5 tracks") — the original hand-rolled
  // `=== 1 ? 'track' : 'tracks'` ternary, cataloged as One/Other pair.
  trackCountOne: '{count} track',
  trackCountOther: '{count} tracks',
  artistCardAria: '{name}, {count} albums',
  artistPhotoAlt: 'Photo of {name}',
  // MusicArtistCard body count ("1 album" / "3 albums") ternary pair.
  albumCountOne: '{count} album',
  albumCountOther: '{count} albums',
  failedToLoadArtists: 'Failed to load artists',
  failedToLoadMoreArtists: 'Failed to load more artists',
  failedToLoadAlbums: 'Failed to load albums',
  failedToLoadMoreAlbums: 'Failed to load more albums',
  failedToLoadAlbum: 'Failed to load album',
  failedToLoadTrack: 'Failed to load track',
} satisfies Record<string, string>;

const quickConnect = {
  aria: 'Pair with your phone',
  eyebrow: 'Phlix for Samsung TV',
  title: 'Sign in without a keyboard',
  // RT-097 chooser (the takeover opens on this decision, not on a ceremony).
  chooseTitle: 'Sign in on this TV',
  chooseLead: 'How do you want to sign in?',
  choosePassword: 'Sign in with password',
  chooseCode: 'Sign in with a pairing code',
  preparing: 'Preparing your code…',
  instruction: 'Enter this code on another signed-in Phlix device to pair the TV.',
  declined: 'Pairing was declined.',
  expired: 'That code expired.',
  unreachable: 'Could not reach the server.',
  // S-tizen-037 (tizen-057): the answer arrived, its SHAPE did not parse —
  // never blame the network for a reply that came through.
  malformed: 'The server answered, but not in a form this TV could read. Try again, or use your password.',
  unsupported: 'This server can’t do code sign-in yet — it needs updating. Use your password instead.',
  expiryNote: 'Expires in a few minutes — no need to hurry.',
  tryAgain: 'Try again',
  usePassword: 'Enter password instead',
  hint: 'No companion app can approve a code yet — if the code expires, use your password.',
} satisfies Record<string, string>;

const days = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
} satisfies Record<string, string>;

const parentalControls = {
  noProfileSelected: 'No profile selected',
  failedSchedules: 'Failed to load schedules',
  failedTags: 'Failed to load tags',
  failedStreamLimits: 'Failed to load stream limit',
  // w13 RT-099: mutation-failure copy — the buttons no longer pretend a
  // rejected add/remove/delete silently succeeded.
  tagMutationFailed: 'The blocked-tag change could not be saved — try again.',
  scheduleDeleteFailed: 'That schedule could not be deleted — try again.',
  // S-tizen-05 (phlix-tizen-005): the two SAVE arms joined the disclosure
  // family — a rejected schedule POST/PUT or stream-limit PUT now says so.
  scheduleSaveFailed: 'That schedule could not be saved — try again.',
  limitSaveFailed: 'The stream limit could not be saved — try again.',
  timeAm: 'AM',
  timePm: 'PM',
  noDaysSet: 'No days set',
  everyDay: 'Every day',
  title: 'Parental Controls',
  sectionsAria: 'Settings sections',
  tabSchedules: 'Schedules',
  tabBlockedTags: 'Blocked Tags',
  tabStreamLimits: 'Stream Limits',
  accessSchedules: 'Access Schedules',
  addSchedule: '+ Add Schedule',
  loadingSchedules: 'Loading schedules…',
  noSchedules: 'No access schedules configured.',
  editScheduleTitle: 'Edit Schedule',
  newScheduleTitle: 'New Schedule',
  namePlaceholder: 'e.g., Homework Time',
  startTime: 'Start Time',
  endTime: 'End Time',
  daysOfWeek: 'Days of Week',
  blockedTagsHint: 'Tags block content from appearing in search or recommendations.',
  loadingTags: 'Loading tags…',
  tagPlaceholder: 'Enter tag to block…',
  removeTagAria: 'Remove tag',
  noBlockedTags: 'No blocked tags configured.',
  loadingLimits: 'Loading limits…',
  maxConcurrentStreams: 'Max Concurrent Streams',
  // Deferred review m23 (2026-11-03): the '0 = unlimited' glue was developer
  // shorthand; the hint now speaks the plain word the display branch already
  // renders right beside this input (common.unlimited → 'Unlimited').
  // Translated mirrors keep their reviewed wording.
  maxBandwidthLabel: 'Max Bandwidth (kbps, 0 means Unlimited)',
  maxTotalBandwidth: 'Max Total Bandwidth',
  // Display value for a SET limit: the original glued value + ' kbps' in a
  // template (`3000 kbps`, WITH space) — byte-pinned; the 'Unlimited' branch of
  // that ternary reuses common.unlimited.
  bandwidthKbps: '{kbps} kbps',
  editLimits: 'Edit Limits',
  // m3 schedule-window stepper (deferred review, 2026-11-03): the buttons are
  // pure minute-offset symbols — byte-identical in every locale table and
  // therefore EN_LEAK_OK allow-listed in tests/unit/i18nLocales.test.ts.
  stepMinusHour: '-60',
  stepMinusQuarter: '-15',
  stepPlusQuarter: '+15',
  stepPlusHour: '+60',
  // w13 RT-103: accessible names for the stream-limit symbol steppers.
  stepDownAria: 'Decrease',
  stepUpAria: 'Increase',
} satisfies Record<string, string>;

/**
 * SyncPlay WebSocket errors (S-tizen-13, phlix-tizen-015): every English
 * literal the dormant direct-socket lane assigned to wsError — connectWs's
 * insecure-transport and invalid-URL refusals, the dial catch's non-Error
 * connect fallback, the client's send failure, the inbound parse failure,
 * the frame-handler abort, the socket onerror notice, and the terminal
 * give-up in armVisibleWindowRetry's no-visibility-source fallback (four in
 * the r0 landing, three in the r1 cure, one in r2) — lifted out of the store
 * verbatim. The en values are byte-identical to the literals they replace
 * (byte-identity contract; the fallback test pins the give-up bytes). The
 * lane's dormancy posture is unchanged: these render through the same
 * translator that already serves `common.unknown` in that store. The only
 * wsError writer left outside this group is the server's `${code}: ${message}`
 * echo, which carries no catalog literal by construction.
 */
const syncplay = {
  secureConnectionRequired: 'Secure connection required — SyncPlay needs an https:// server URL',
  invalidServerUrl: 'Invalid server URL — cannot open SyncPlay WebSocket',
  sendFailed: 'Failed to send WebSocket message',
  reconnectFailed: 'Failed to reconnect after multiple attempts',
  parseFailed: 'Failed to parse WebSocket message',
  frameAborted: 'Failed to apply WebSocket frame',
  connectionError: 'WebSocket connection error',
  connectFailed: 'Failed to connect WebSocket',
} satisfies Record<string, string>;

/**
 * The full Tizen-own English catalog. `TIZEN_EN` is BOTH the shipped `en` table
 * and the fallback default every other locale partially overrides (mirroring how
 * ui treats `DEFAULT_MESSAGES`) — so a locale file may translate one string or
 * all of them and missing keys resolve to this English.
 */
export const TIZEN_EN = {
  common,
  menu,
  boot,
  hub,
  chapters,
  screensaver,
  exitConfirm,
  tvSettings,
  telemetry,
  audioTracks,
  subtitleTracks,
  tracks,
  recommendations,
  music,
  quickConnect,
  days,
  parentalControls,
  syncplay,
};

/** The full catalog type (keys narrowed by inference, values widened to string). */
export type TizenCatalog = typeof TIZEN_EN;

/** A top-level tizen catalog group, e.g. `'menu'`. */
export type TizenMessageGroup = keyof TizenCatalog;

/** A dotted tizen message key, e.g. `'menu.browse'` — the argument to `tTizen()`. */
export type TizenMessageKey = {
  [G in TizenMessageGroup]: `${G & string}.${keyof TizenCatalog[G] & string}`;
}[TizenMessageGroup];

/**
 * A locale override table for the tizen-own catalog: every group and key
 * optional, exactly like ui's `PhlixMessagesConfig`. Future locale files declare
 * `satisfies TizenMessagesConfig` so a typo'd group/key fails typecheck (the
 * same "may only override known pairs" law the ui override table enforces).
 */
export type TizenMessagesConfig = {
  [G in TizenMessageGroup]?: Partial<TizenCatalog[G]>;
};
