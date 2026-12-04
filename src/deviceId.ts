/**
 * Tizen TV client entry point and boot glue.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// Pure, unit-testable stable device-id resolution for the Tizen client.
// Persists a generated id in localStorage so the server sees a stable device
// across app launches (drives session/device tracking via X-Phlix-Device-ID).

const DEVICE_ID_KEY = 'phlix.deviceId';

type DeviceStorage = Pick<Storage, 'getItem' | 'setItem'>;

interface DeviceCrypto {
  randomUUID?: () => string;
  getRandomValues?: (buffer: Uint8Array) => unknown;
}

/** Base36 alphabet: the id charset the persisted-key consumers already accept. */
const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** 24 base36 digits ≈ 124 bits of entropy — far beyond collision worry. */
const RANDOM_ID_LENGTH = 24;

/**
 * Type guard for the entropy branch: a type predicate narrows the object
 * reference itself (property-access narrowing does not flow into an
 * argument position), so `rejectionSampledId` can require its method.
 */
function hasRandomValues(
  crypto: DeviceCrypto | undefined,
): crypto is DeviceCrypto & { getRandomValues(buffer: Uint8Array): unknown } {
  return !!crypto && typeof crypto.getRandomValues === 'function';
}

/**
 * Rejection-sampled base36 id over crypto.getRandomValues — the S-tizen-43
 * cure for phlix-tizen-054. 256 = 7 * 36 + 4, so accepting only bytes 0..251
 * gives every digit exactly seven preimages per draw (uniform, no modulo
 * bias); bytes 252..255 are rejected and their slots refilled on the next
 * pass (expected accept rate 252/256). crypto.getRandomValues is a Chrome
 * 1-era API (see docs/runtime-floor.md), so this branch makes the id
 * unpredictable for the ENTIRE declared Chromium >= 85 contract, not only
 * for engines that have randomUUID.
 */
function rejectionSampledId(crypto: { getRandomValues(buffer: Uint8Array): unknown }): string {
  const buffer = new Uint8Array(RANDOM_ID_LENGTH);
  let id = '';
  while (id.length < RANDOM_ID_LENGTH) {
    crypto.getRandomValues(buffer);
    for (let i = 0; i < buffer.length && id.length < RANDOM_ID_LENGTH; i++) {
      const byte = buffer[i];
      if (byte < 252) {
        id += ID_ALPHABET[byte % 36];
      }
    }
  }
  return id;
}

let fallbackCounter = 0;

/**
 * Generate a fresh device id — availability ladder, strongest first
 * (S-tizen-43 / phlix-tizen-054: on the declared >= 85 floor the predictable
 * branch must never be the normal path):
 *
 * 1. crypto.randomUUID — native from Chrome 92, and shimmed below that at
 *    the sanctioned polyfill point (src/polyfills.ts, RT-106), which
 *    main.ts imports first; in the shipped boot order this branch answers
 *    for every in-contract engine.
 * 2. rejectionSampledId over crypto.getRandomValues — this module's own
 *    entropy path: if control ever reaches here the shim was not in place
 *    at call time (direct import, boot-order drift), and the id stays
 *    unpredictable rather than degrading to a clock.
 * 3. timestamp + monotonic counter — OUT-OF-CONTRACT last resort for
 *    engines with no crypto entropy source at all; no engine inside the
 *    >= 85 population lacks getRandomValues. The old "ancient webviews"
 *    comment claimed this branch was the 85-91 normal path; that is the
 *    falsification phlix-tizen-054 convicted. With no entropy source the
 *    honest ceiling is per-session uniqueness (still avoids Math.random,
 *    keeping tests stable).
 */
function generateDeviceId(): string {
  const crypto = (globalThis as { crypto?: DeviceCrypto }).crypto;
  if (crypto && typeof crypto.randomUUID === 'function') {
    return `tizen-${crypto.randomUUID()}`;
  }
  if (hasRandomValues(crypto)) {
    return `tizen-${rejectionSampledId(crypto)}`;
  }
  fallbackCounter += 1;
  return `tizen-${Date.now().toString(36)}-${fallbackCounter.toString(36)}`;
}

/**
 * Return the persisted device id, generating + persisting one on first call.
 * Subsequent calls return the same id from storage.
 */
export function resolveDeviceId(storage: DeviceStorage): string {
  const existing = storage.getItem(DEVICE_ID_KEY);
  if (existing) {
    return existing;
  }
  const id = generateDeviceId();
  storage.setItem(DEVICE_ID_KEY, id);
  return id;
}
