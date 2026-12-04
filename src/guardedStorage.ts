/**
 * The single guarded-storage module (S-tizen-22, phlix-tizen-094).
 *
 * Before this step the estate carried TWO divergent fail-soft implementations:
 * this file's `createGuardedStorage` (getter probe only — a webview that lets
 * the getter through but REJECTS writes, e.g. full quota, kept the real object
 * and every later write threw) and `main.ts probeStorage` (getter probe PLUS a
 * write probe that relocates to RAM). Unification lands on the STRICTER probe
 * semantics: a passing probe yields the REAL surface and nothing is silently
 * swallowed (phlix-tizen-094). `main.ts` now delegates
 * `probeStorage`/`inMemoryStorage` here; the names stay exported there for
 * boot's callers and the existing pins.
 *
 * The honest degrade shape (review r1 MINOR-1): the factory mints a FRESH
 * in-memory shim on every failed call. Boot probes ONCE per cold start and
 * threads that one surface through the token store, host rows, and failure
 * capture, so boot-threaded writes do relocate to RAM and survive the page
 * lifetime. Single-shot callers (the pairing mirror) get a one-call shim that
 * dies with their closure — on hostile webviews their writes persist NOTHING,
 * which is exactly what the pre-fix raw write lost to its `catch`, just never
 * as a throw. Healthy-path unification is the real gain, and it is total.
 *
 * The returned object is a full DOM `Storage` so it can back the sealed ui
 * `LocalStorageTokenStore` directly — on a healthy webview the boot-probed
 * store is then the SAME storage identity the token store uses
 * (phlix-tizen-025: one probed surface for tokens, host rows, and history).
 */

/**
 * Storage key holding the selected server base URL. Single home on purpose
 * (phlix-tizen-052): boot reads it at launch, the Connect form writes it on
 * save, and the quick-connect pairing mirror writes it on apply — one constant
 * so the writers and the reader can never drift apart on a literal fork.
 */
export const SERVER_URL_KEY = 'phlix.serverUrl';

/**
 * A Map-backed, full-surface `Storage` used when the real `localStorage` is
 * unavailable (a privacy-mode Tizen webview throws `SecurityError` on the mere
 * property getter) or unwritable (quota). Scoped to whoever HOLDS it: boot
 * keeps one instance for the whole page lifetime, while a single-shot caller's
 * writes die with its closure — cross-launch persistence is honestly lost
 * either way, which beats the alternative, a white screen. The full surface
 * (`length`, `key`, `clear` beside the trio) is required so the shim is a
 * drop-in `Storage` for the sealed ui token store (phlix-tizen-025).
 */
export function inMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => {
      map.clear();
    },
  };
}

/**
 * Resolve the app storage exactly once per call, never throwing. Probes the
 * real `localStorage` for BOTH read access (the getter itself) and write
 * access (a set/remove roundtrip on a reserved probe key); a throwing getter,
 * an absent object, or a failing probe relocates the CALL to a fresh in-memory
 * `Storage` (which then persists nothing — see the header's honest degrade
 * shape). A healthy webview gets the REAL `localStorage` object back by
 * identity, so normal TVs keep true persistence.
 */
export function createGuardedStorage(): Storage {
  try {
    const real = globalThis.localStorage;
    if (!real) return inMemoryStorage();
    const probeKey = '__phlix_storage_probe__';
    real.setItem(probeKey, '1');
    real.removeItem(probeKey);
    return real;
  } catch {
    // Getter threw / absent / quota exceeded → in-memory fallback keeps the app alive.
    return inMemoryStorage();
  }
}
