/**
 * S-tizen-22 (phlix-tizen-072) — direct tests for the guarded-storage module.
 *
 * Before this step `src/guardedStorage.ts` had ZERO direct tests while it was
 * imported by the screensaver overlay and the TV settings page, and a DIVERGENT
 * twin lived in `main.ts` (`probeStorage`: getter probe + write probe, unlike
 * this file's getter-only probe). The step unified them on the stricter probe
 * semantics (phlix-tizen-094) and made the module the single home of the
 * `phlix.serverUrl` key constant (phlix-tizen-052), so these pins are the
 * contract of record: healthy webviews get the REAL localStorage by identity;
 * hostile ones (throwing getter, absent object, unwritable quota, un-cleanable
 * host) get a full-surface in-memory `Storage` that never throws; and the key
 * literal has exactly ONE holder in src/.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createGuardedStorage, inMemoryStorage, SERVER_URL_KEY } from '@/guardedStorage';

/**
 * Strip block (`/` + `*` ... `*` + `/`) and line comments from source text,
 * leaving code only. The `[^:]` guard on the line-comment pass stops it from
 * chopping `://` inside URL string literals.
 */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/gm, '$1');
}

/** Swap `globalThis.localStorage` for a hostile property; returns a restorer. */
function hostileLocalStorage(describe: { throws?: boolean; value?: unknown }): () => void {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    ...(describe.throws
      ? {
          get() {
            throw new Error('SecurityError: storage disabled');
          },
        }
      : { value: describe.value }),
  });
  return () => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
  };
}

beforeEach(() => {
  globalThis.localStorage.clear();
});

describe('createGuardedStorage — healthy webview', () => {
  it('returns the REAL localStorage by identity and leaves no probe residue', () => {
    const storage = createGuardedStorage();
    expect(storage).toBe(globalThis.localStorage);
    // Roundtrip lands on the real object (visible to the global, not a shim).
    storage.setItem('probe-case', 'v1');
    expect(globalThis.localStorage.getItem('probe-case')).toBe('v1');
    storage.removeItem('probe-case');
    expect(globalThis.localStorage.getItem('probe-case')).toBeNull();
    // The write probe ran and cleaned up: the reserved key never survives.
    expect(globalThis.localStorage.getItem('__phlix_storage_probe__')).toBeNull();
  });
});

describe('createGuardedStorage — hostile webviews degrade to the shim', () => {
  it('a THROWING getter degrades to a never-throwing session shim', () => {
    const real = globalThis.localStorage; // capture BEFORE the swap — reading it during the hostile block would throw
    const restore = hostileLocalStorage({ throws: true });
    try {
      const storage = createGuardedStorage();
      expect(storage).not.toBe(real);
      storage.setItem('phlix.serverUrl', 'http://in-mem:8096');
      expect(storage.getItem('phlix.serverUrl')).toBe('http://in-mem:8096');
      storage.removeItem('phlix.serverUrl');
      expect(storage.getItem('phlix.serverUrl')).toBeNull();
    } finally {
      restore();
    }
  });

  it('an ABSENT localStorage (undefined) degrades to the shim', () => {
    const restore = hostileLocalStorage({ value: undefined });
    try {
      const storage = createGuardedStorage();
      storage.setItem('a', '1');
      expect(storage.getItem('a')).toBe('1');
    } finally {
      restore();
    }
  });

  it('a webview whose WRITE PROBE THROWS (quota) degrades to the shim — phlix-tizen-094', () => {
    // THE unification delta: the old guardedStorage twin probed only the
    // getter, so this host (getter fine, setItem explodes) kept the REAL
    // object and every later write threw at the consumer. The unified probe
    // writes (and cleans) a reserved key up front and relocates to RAM.
    const real = globalThis.localStorage;
    // Capture the INSTANCE-own descriptor first: jsdom hangs Storage methods
    // off the instance, so a prototype-only lookup would miss the shadow to
    // undo and leave the host poisoned for the tests after this one.
    const originalSetItem =
      Object.getOwnPropertyDescriptor(real, 'setItem') ??
      Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem');
    Object.defineProperty(real, 'setItem', {
      configurable: true,
      writable: true,
      value: () => {
        throw new Error('QuotaExceededError');
      },
    });
    try {
      const storage = createGuardedStorage();
      // Plain identity capture — handing the hostile object to expect() lets
      // chai eagerly read its members (including the poisoned setItem) and throw.
      expect(storage === real).toBe(false);
      storage.setItem('phlix.serverUrl', 'http://quota:8096');
      expect(storage.getItem('phlix.serverUrl')).toBe('http://quota:8096');
      // The real object never received anything (its own write access is dead).
      expect(real.getItem('phlix.serverUrl')).toBeNull();
    } finally {
      if (originalSetItem) Object.defineProperty(real, 'setItem', originalSetItem);
      else delete (real as unknown as Record<string, unknown>).setItem;
    }
  });

  it('a webview whose REMOVE THROWS ON THE PROBE also degrades (unusable host)', () => {
    // Probe cleanup failing means the host cannot service full CRUD; an
    // honest session shim beats handing out a half-working real object.
    const real = globalThis.localStorage;
    const originalRemoveItem =
      Object.getOwnPropertyDescriptor(real, 'removeItem') ??
      Object.getOwnPropertyDescriptor(Storage.prototype, 'removeItem');
    Object.defineProperty(real, 'removeItem', {
      configurable: true,
      writable: true,
      value: () => {
        throw new Error('SecurityError: remove blocked');
      },
    });
    try {
      const storage = createGuardedStorage();
      expect(storage === real).toBe(false); // identity capture only (chai would read the poisoned member)
      storage.setItem('a', '1');
      storage.removeItem('a');
      expect(storage.getItem('a')).toBeNull();
    } finally {
      if (originalRemoveItem) Object.defineProperty(real, 'removeItem', originalRemoveItem);
      else delete (real as unknown as Record<string, unknown>).removeItem;
    }
    // The probe residue the hostile remove could not clean: never visible
    // to a later healthy call? It IS still there (hostile removal failed on
    // the real object before the degrade). Pin the honest shape: after the
    // host recovers, the NEXT healthy probe cleans its own fresh residue.
    expect(createGuardedStorage()).toBe(globalThis.localStorage);
    expect(globalThis.localStorage.getItem('__phlix_storage_probe__')).toBeNull();
  });
});

describe('inMemoryStorage — full DOM Storage surface', () => {
  it('implements length / key() / clear() beside the trio (the token-store backing contract, phlix-tizen-025)', () => {
    const storage = inMemoryStorage();
    expect(storage.length).toBe(0);
    storage.setItem('one', '1');
    storage.setItem('two', '2');
    expect(storage.length).toBe(2);
    expect(storage.key(0)).toBe('one');
    expect(storage.key(1)).toBe('two');
    expect(storage.key(9)).toBeNull();
    expect(storage.getItem('missing')).toBeNull();
    storage.clear();
    expect(storage.length).toBe(0);
    expect(storage.getItem('one')).toBeNull();
  });

  it('two shims are independent instances (per-probe isolation)', () => {
    const a = inMemoryStorage();
    const b = inMemoryStorage();
    a.setItem('x', '1');
    expect(b.getItem('x')).toBeNull();
  });
});

describe('single key home (phlix-tizen-052)', () => {
  it('SERVER_URL_KEY carries the one true literal', () => {
    expect(SERVER_URL_KEY).toBe('phlix.serverUrl');
  });

  it('no src consumer re-spells the key literal — guardedStorage.ts is its ONLY home', () => {
    // Source scan (house idiom, cf. QuickConnectPanel.test.ts's bridge pin):
    // the quoted literal in main.ts / QuickConnectPanel.vue would be a key
    // fork; both must import SERVER_URL_KEY instead. Comments/docblocks are
    // stripped first — prose may NAME the key (several law docblocks cite
    // `phlix.serverUrl` in backticks); only CODE re-spelling it is the fork.
    const quotedKey = /['"`]phlix\.serverUrl['"`]/;
    const main = stripComments(readFileSync(join(__dirname, '../../src/main.ts'), 'utf8'));
    const panel = stripComments(readFileSync(join(__dirname, '../../src/quickconnect/QuickConnectPanel.vue'), 'utf8'));
    expect(quotedKey.test(main)).toBe(false);
    expect(quotedKey.test(panel)).toBe(false);
    expect(main).toContain('SERVER_URL_KEY');
    expect(panel).toContain('SERVER_URL_KEY');
  });

  it('the pairing mirror no longer touches raw globalThis.localStorage', () => {
    // phlix-tizen-094/052: the panel writes through createGuardedStorage().
    const panel = stripComments(readFileSync(join(__dirname, '../../src/quickconnect/QuickConnectPanel.vue'), 'utf8'));
    expect(panel).not.toContain('globalThis.localStorage');
    expect(panel).toContain('createGuardedStorage');
  });
});
