/**
 * envProbes — the ONE typed seam for reading the ambient `document` / `window`
 * globals (S-tizen-017 / findings phlix-tizen-051 + phlix-tizen-052).
 *
 * THE PROBLEM the review caught: four call sites each probed a global with a
 * double-hop (`unknown`) cast onto a locally-declared wish-shape — the hop
 * erases every check the compiler could run, so a rename or signature drift
 * in the structural interface compiled green and failed at arm-time. Worse,
 * the four probes re-derived the same decision independently, so they could
 * (and did) drift in shape.
 *
 * THE SHAPE: one module, two probes, ZERO casts. Each probe returns the REAL
 * DOM global (`Document` / `Window`) or `null`, and the declared return types
 * are the structural interfaces the consumers already accept — the assignment
 * is checked structurally by the compiler (a `Document` genuinely satisfies
 * `HubRelayVisibilitySource`; a `Window` genuinely satisfies
 * `HubRelayOnlineSource`), so drift now reddens `npm run typecheck` instead
 * of surfacing at runtime. The `typeof` guards stay: they answer the RUNTIME
 * question of whether a DOM global exists at all (SSR-style / headless
 * hosts), which no static type can decide.
 *
 * The interfaces are imported TYPE-only: this module keeps a zero runtime
 * dependency on `api/hubRelay`, it mints zero request sites, and it never
 * touches `tizen.*`.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license MIT
 */

import type { HubRelayOnlineSource, HubRelayVisibilitySource } from './api/hubRelay';

/**
 * The ambient `document` as the page-visibility source the S510 visible-window
 * retry and the phlix-tizen-012 liveness watch listen on, or `null` on a host
 * with no DOM (the callers' documented opt-out arm).
 */
export function probeVisibilityDocument(): HubRelayVisibilitySource | null {
  return typeof document !== 'undefined' ? document : null;
}

/**
 * The ambient `window` as the network-recovery source (phlix-tizen-008), or
 * `null` on a host with no window global.
 */
export function probeOnlineWindow(): HubRelayOnlineSource | null {
  return typeof window !== 'undefined' ? window : null;
}
