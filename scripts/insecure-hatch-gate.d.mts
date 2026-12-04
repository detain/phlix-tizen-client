/**
 * Type declarations for scripts/insecure-hatch-gate.mjs (plain ESM; the sibling
 * audit-gate.d.mts / version-sync.d.mts are the precedent for this seam).
 * Mirrors the module's actual exports.
 */

export declare const INSECURE_HATCH_PREFIX: string;

export declare const TV_ADMIN_ENV_FLAG: string;

export declare const DEV_TV_ADMIN_OPT_IN: string;

export interface HatchBundleHit {
  file: string;
  hatches: string[];
}

export declare function findCompiledHatches(text: string): string[];

export declare function findEnvHatches(env: Record<string, string | undefined>): string[];

export declare function findEnvAdminVariants(env: Record<string, string | undefined>): string[];

export declare function scanBuildDir(dir: string): HatchBundleHit[];

export declare function describeViolations(facts: {
  envHatches?: string[];
  bundleHits?: HatchBundleHit[];
  label?: string;
}): string[];

export declare function describeAdminVariantViolations(facts: {
  adminVariants?: string[];
  allowed?: boolean;
}): string[];
