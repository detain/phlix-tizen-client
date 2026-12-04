/**
 * The single guarded-storage module (S-tizen-22, phlix-tizen-094).
 *
 * Before this step the estate carried TWO divergent fail-soft implementations:
 * this file's `createGuardedStorage` (getter probe only — a webview that lets
 * the getter through but REJECTS writes, e.g. full quota, kept the real object
 * and every later write threw) and `main.ts probeStorage` (getter probe PLUS a
 * write probe that relocates to a session shim). Unification lands on the
 * STRICTER probe semantics: every write survives the page lifetime (relocate-
 * to-RAM), nothing is silently swallowed (phlix-tizen-094). `main.ts` now
 * delegates `probeStorage`/`inMemoryStorage` here; the names stay exported
 * there for boot's callers and the existing pins.
 *
 * The returned object is a full DOM `Storage` (not the old narrowed trio) so
 * it can back the sealed ui `LocalStorageTokenStore` directly — the boot-probed
 * store is then the SAME storage identity the token store uses
 * (phlix-tizen-025: one probed surface for tokens, host rows, and history).
 */
export type GuardedStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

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
 * property getter) or unwritable (quota). Session-scoped: reads/writes work
 * for the lifetime of the boot, persistence across launches is honestly lost —
 * which beats the alternative, a white screen. The full surface (`length`,
 * `key`, `clear` beside the trio) is required so the shim is a drop-in `Storage`
 * for the sealed ui token store (phlix-tizen-025).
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
 * an absent object, or a failing probe relocates everything to a fresh
 * in-memory `Storage`. A healthy webview gets the REAL `localStorage` object
 * back by identity, so normal TVs keep true persistence.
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
