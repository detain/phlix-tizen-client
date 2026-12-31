/**
 * S-tizen-001 (finding phlix-tizen-001 [Critical]) — SyncPlay store-id
 * collision tripwire.
 *
 * THE DEFECT CLASS: pinia keys its store registry (`pinia._s`) by the id
 * passed to `defineStore`. This client keeps its OWN SyncPlay store
 * (`src/stores/useSyncPlayStore.ts`, the local REST + :8097 socket port) while
 * the sealed `@phlix/ui` bundle keeps ITS SyncPlay store, and both are
 * compiled into the same widget and share ONE pinia at boot (main.ts hands
 * `.use(pinia)` to every root app). While both were declared
 * `defineStore('phlix-syncplay', …)`, the two stores fought over ONE slot:
 * whichever side instantiated first owned the key, and every later
 * `useSyncPlayStore(pinia)` call answered with THAT store. So the hub-relay
 * consumer (`wireHubRelayConsumer` → `syncPlay.applyPendingPlayMedia`) and the
 * dispatcher (`src/syncplayDispatch.ts`, which watches `pendingPlayMedia`)
 * could be reading a different store object than the one carrying the live
 * tizen socket — the pending command lands in a slot nobody watches, and the
 * Player transport paths run against the other store's shape. Nothing in
 * tests/ referenced either id, so the collision could never be reported.
 *
 * WHAT IT PINS:
 *  1. the MECHANISM, with two throwaway stores: over one pinia, two
 *     `defineStore` calls sharing an id return the SAME instance, and two
 *     distinct ids return distinct instances — the law the rest of the suite
 *     relies on is demonstrated, not asserted;
 *  2. the wrapper's runtime `$id` is exactly `phlix-syncplay-tizen` (the
 *     rename), read off a real store instance;
 *  3. the collision tripwire: the id extracted from the INSTALLED `@phlix/ui`
 *     package (its shipped store declaration) differs from the wrapper's, and
 *     over one shared pinia BOTH slots exist side by side — the exact boot
 *     shape, with the ui store standing in for what `createPhlixApp()`
 *     instantiates;
 *  4. the source shape: `src/stores/useSyncPlayStore.ts` declares exactly ONE
 *     store and its id is the wrapper's (mutation teeth — a rename back to
 *     `phlix-syncplay`, or a second `defineStore`, reddens here);
 *  5. the call-site law the seat names for `src/main.ts`: the boot glue
 *     imports the wrapper by path and never imports a `useSyncPlayStore`
 *     symbol out of `@phlix/ui`, so there is exactly one writable seam;
 *  6. the SEALED BUNDLE: `package/assets/index-*.js` (the shipped widget
 *     entry, tracked and freshness-gated by build.yml) carries BOTH ids as
 *     two distinct store-definition sites — grepping the bundle for its own
 *     id is what would have caught the pre-cure single-slot shape.
 *
 * Zero network, zero platform API: reads installed-package and bundle bytes
 * as TEXT (the routeManifest.gate / docsPinConsistency idiom) and instantiates
 * stores over an in-memory pinia.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createPinia, defineStore, setActivePinia } from 'pinia';
import { useSyncPlayStore } from '@/stores/useSyncPlayStore';

const REPO = path.resolve(__dirname, '..', '..');
const read = (rel: string) => readFileSync(path.join(REPO, rel), 'utf8');

/** The wrapper's declared id — the cure. */
const TIZEN_STORE_ID = 'phlix-syncplay-tizen';

/** The vendored `@phlix/ui` SyncPlay store id, read from the installed pin. */
function vendoredStoreId(): string {
  const decl = read(
    path.join('node_modules', '@phlix', 'ui', 'dist', 'stores', 'useSyncPlayStore.d.ts'),
  );
  const m = /SetupStoreDefinition<["']([^"']+)["']/.exec(decl);
  expect(m, '@phlix/ui ships a typed SyncPlay store declaration').not.toBeNull();
  return m![1];
}

/**
 * Store ids defined in a JS text as setup stores: a quoted id immediately
 * followed by the `() =>` setup-function argument. The minifier renames
 * `defineStore` itself (`ce(`phlix-syncplay`,()=>{`), so the shape is matched
 * by its argument list rather than by the callee name.
 */
function setupStoreIds(js: string): string[] {
  return [...js.matchAll(/[`'"]([A-Za-z][A-Za-z0-9._-]*)[`'"]\s*,\s*\(\)\s*=>/g)].map(
    (m) => m[1],
  );
}

/** The shipped widget entry chunk (tracked; build.yml pins it to a fresh build). */
function sealedEntry(): { name: string; text: string } {
  const dir = path.join(REPO, 'package', 'assets');
  const hit = readdirSync(dir)
    .filter((f) => /^index-.*\.js$/.test(f))
    .sort();
  expect(hit.length, 'package/assets carries exactly one index-*.js entry').toBe(1);
  return { name: hit[0], text: readFileSync(path.join(dir, hit[0]), 'utf8') };
}

describe('syncplayStoreIdCollision — one pinia, two SyncPlay stores (phlix-tizen-001)', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  describe('the mechanism: pinia keys by id', () => {
    it('two defineStore calls under ONE id share a single instance', () => {
      // The pre-cure shape, demonstrated rather than asserted: the id is the
      // whole key, so the second definition can never get its own slot.
      const first = defineStore('shared-id-probe', () => ({ who: 'first' }));
      const second = defineStore('shared-id-probe', () => ({ who: 'second' }));
      const a = first();
      const b = second();
      expect(b, 'the later id never receives its own store').toBe(a);
      expect((b as { who: string }).who).toBe('first');
    });

    it('two defineStore calls under distinct ids get distinct instances', () => {
      const left = defineStore('probe-left', () => ({ who: 'left' }));
      const right = defineStore('probe-right', () => ({ who: 'right' }));
      expect(right()).not.toBe(left());
    });
  });

  describe('the cure on disk', () => {
    it('the wrapper store instantiates with the tizen id', () => {
      const store = useSyncPlayStore();
      expect(store.$id).toBe(TIZEN_STORE_ID);
    });

    it('the vendored @phlix/ui id and the wrapper id differ', () => {
      // THE tripwire: equality here is the Critical finding itself.
      const vendored = vendoredStoreId();
      expect(vendored, '@phlix/ui keeps its own SyncPlay store id').toBe('phlix-syncplay');
      expect(useSyncPlayStore().$id).not.toBe(vendored);
    });

    it('one shared pinia holds BOTH slots side by side (the boot shape)', () => {
      // `createPhlixApp()` instantiates the ui store inside the same pinia the
      // boot glue hands to every root app; the tizen store must still resolve
      // to the tizen store, whichever order the two run in. The ui store is
      // stood in for by its extracted id — the pin is the KEY, not the shape.
      const pinia = createPinia();
      setActivePinia(pinia);
      const vendored = vendoredStoreId();
      const uiStore = defineStore(vendored, () => ({ seam: 'vendored' }));
      const ui = uiStore();
      const tizen = useSyncPlayStore();
      expect(ui, 'the vendored id no longer answers with the tizen store').not.toBe(tizen);
      expect(tizen.$id).toBe(TIZEN_STORE_ID);
      expect(ui.$id).toBe(vendored);
      expect(tizen, 'the relay seam lives on the tizen slot').toHaveProperty(
        'applyPendingPlayMedia',
      );
      const slots = [...pinia._s.keys()];
      expect(slots).toContain(TIZEN_STORE_ID);
      expect(slots).toContain(vendored);
    });

    it('the source declares exactly one store, under the tizen id', () => {
      const src = read(path.join('src', 'stores', 'useSyncPlayStore.ts'));
      const ids = [...src.matchAll(/defineStore\(\s*['"`]([^'"`]+)['"`]/g)].map((m) => m[1]);
      expect(ids, 'one defineStore site in the wrapper module').toEqual([TIZEN_STORE_ID]);
    });

    it('the wrapper id is absent from every id the installed @phlix/ui defines', () => {
      // Namespace law, measured against the pin: the wrapper must not squat on
      // ANY ui store key, not merely the syncplay one.
      const distDir = path.join(REPO, 'node_modules', '@phlix', 'ui', 'dist');
      const uiIds = new Set<string>();
      for (const f of readdirSync(distDir).filter((n) => n.endsWith('.js'))) {
        for (const id of setupStoreIds(readFileSync(path.join(distDir, f), 'utf8'))) {
          uiIds.add(id);
        }
      }
      expect(uiIds.size, 'the installed @phlix/ui exposes store ids to scan').toBeGreaterThan(0);
      expect([...uiIds]).toContain('phlix-syncplay');
      expect(uiIds.has(TIZEN_STORE_ID), 'the tizen id collides with a vendored store id').toBe(
        false,
      );
    });
  });

  describe('the call site (src/main.ts)', () => {
    it('boot glue imports the wrapper by path, never a symbol from @phlix/ui', () => {
      const main = read(path.join('src', 'main.ts'));
      expect(
        /import\s*\{\s*useSyncPlayStore\s*\}\s*from\s*'\.\/stores\/useSyncPlayStore'/.test(main),
        'main.ts imports the local wrapper',
      ).toBe(true);
      const uiImports = [...main.matchAll(/import[^;]*from\s*'@phlix\/ui'/g)]
        .map((m) => m[0])
        .filter((stmt) => /\buseSyncPlayStore\b/.test(stmt));
      expect(uiImports, 'no useSyncPlayStore is imported out of the sealed bundle').toEqual([]);
    });
  });

  describe('the sealed bundle (package/assets/index-*.js)', () => {
    it('carries the wrapper id and the vendored id as two distinct sites', () => {
      const { name, text } = sealedEntry();
      const syncplayIds = setupStoreIds(text).filter((id) => id.startsWith('phlix-syncplay'));
      expect(
        syncplayIds.filter((id) => id === TIZEN_STORE_ID).length,
        `${name} must define the tizen SyncPlay store under its own id`,
      ).toBe(1);
      expect(
        syncplayIds.filter((id) => id === 'phlix-syncplay').length,
        `${name} still carries the vendored ui store under its own id`,
      ).toBe(1);
      expect(new Set(syncplayIds).size, 'two ids, not one shared slot').toBe(2);
    });
  });
});
