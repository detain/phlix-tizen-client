/**
 * Locale bundles for the i18n build-out (Phlix web client).
 *
 * Each file exports a `satisfies PhlixMessages` object literal — the
 * compiler is the drift detector: a missing or misspelled key in any
 * locale is a build error, not a runtime surprise. Keys mirror
 * `DEFAULT_MESSAGES` (the English baseline in `../messages.ts`) group
 * for group, and every pluralised string MUST carry the `_one` /
 * `_other` suffix pair (`plural.ts` selects by English-style ICU plural
 * category).
 *
 * Loading law (phlix-ui-shell-009, S-ui-shell-25): the six catalogs are
 * NOT part of this barrel's static graph. Each registry entry is a
 * loader — a dynamic `import()` that Vite cuts into its own chunk
 * beneath the already code-split dist — so hosting the app never
 * drags six translations into the entry graph. A host that needs a
 * locale asks for it: `const messages = await loadLocaleMessages('ja')`
 * and passes the bundle to `createPhlixApp` (`PhlixAppConfig.messages`).
 * The promise is memoised, so repeated loads of one tag ship one
 * bundle — the same "no copies of a bundle" law the old static
 * registry enforced by holding the same objects. Consumers inside the
 * package (tests, single-locale builds, the player subtree) keep
 * deep-importing individual bundle files directly; they are static
 * modules, and this barrel exports no catalog data for anyone to
 * re-enter.
 *
 * Adding a 7th locale is deliberately boring:
 *   1. create `xx.ts` with the full key tree (`satisfies PhlixMessages`);
 *   2. add its tag to the `PhlixLocaleCode` union below and a
 *      `LOCALE_LOADERS` entry (the loader seam takes care of the rest);
 *   3. add a row to `locales.test.ts` — parity, determinism and the
 *      singular-plural law are enforced per bundle there;
 *   4. ship `locales/xx.ts` into hosted web-ui copies at package sync.
 */

import type { PhlixMessages } from '@phlix/ui';

/**
 * Loaders for every shipped catalog, keyed by locale tag. Each entry
 * resolves with the bundle's named export; Vite emits one dynamic
 * chunk per target, so selecting a locale costs exactly that chunk.
 */
export type LocaleLoader = () => Promise<PhlixMessages>;

/** Locale tags shipped alongside the English baseline. */
export type PhlixLocaleCode = 'es' | 'fr' | 'de' | 'it' | 'pt_BR' | 'ja';

export const LOCALE_LOADERS: Record<PhlixLocaleCode, LocaleLoader> = {
  es: () => import('./es').then((m) => m.ES_MESSAGES),
  fr: () => import('./fr').then((m) => m.FR_MESSAGES),
  de: () => import('./de').then((m) => m.DE_MESSAGES),
  it: () => import('./it').then((m) => m.IT_MESSAGES),
  pt_BR: () => import('./pt_BR').then((m) => m.PT_BR_MESSAGES),
  ja: () => import('./ja').then((m) => m.JA_MESSAGES),
};

/** The locale tags the package currently ships, in registry order. */
export const LOCALE_CODES: readonly PhlixLocaleCode[] = Object.keys(
  LOCALE_LOADERS,
) as PhlixLocaleCode[];

/** Runtime membership check for a locale tag (BCP-47 subtag style). */
export function isPhlixLocaleCode(tag: string): tag is PhlixLocaleCode {
  return Object.prototype.hasOwnProperty.call(LOCALE_LOADERS, tag);
}

/**
 * Memoised in-flight/settled loads. `loadLocaleMessages` is called
 * lazily; a locale that fails to load (offline chunk) must be
 * retryable, so failures evict their entry (see below).
 */
const bundleLoads = new Map<PhlixLocaleCode, Promise<PhlixMessages>>();

/**
 * Load the message bundle for `code` (e.g. `'ja'`, or a `'pt_BR'`
 * region tag). Same contract as a bare dynamic import: callers get the
 * fully typed `PhlixMessages` shape — the parity law in `locales.test`
 * guarantees every shipped bundle satisfies it.
 *
 * Unknown tags throw synchronously (fail fast, no silent English
 * fallback hidden inside a promise); a registered tag resolves with
 * the identical object on every call — repeated loads never ship two
 * copies of one bundle, matching the law the static registry used to
 * enforce by holding the same objects.
 */
export function loadLocaleMessages(code: string): Promise<PhlixMessages> {
  if (!isPhlixLocaleCode(code)) {
    throw new RangeError(
      'phlix-ui: no locale bundle registered for tag ' + JSON.stringify(code),
    );
  }
  const started = bundleLoads.get(code);
  if (started) {
    return started;
  }
  const pending = LOCALE_LOADERS[code]().catch((error: unknown) => {
    // A failed chunk load must not poison the tag forever: evict the
    // rejected promise so the next call retries the import.
    bundleLoads.delete(code);
    throw error;
  });
  bundleLoads.set(code, pending);
  return pending;
}
