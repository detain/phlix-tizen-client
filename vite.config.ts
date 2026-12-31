import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { transform as minifyCssWithLightning, type Targets } from 'lightningcss';

/**
 * S-tizen-035 (finding phlix-tizen-049 [Low]) — keep the Chrome-87 inset
 * longhands through shell minification.
 *
 * The repo's runtime floor is Chromium 85 (canonical: docs/runtime-floor.md)
 * and the source shell pairs `inset: 0` with the four top/right/bottom/left
 * longhands (review tizen__crossfe C3) so the splash still covers the
 * viewport on 85/86 engines, where the shorthand is silently dropped. But
 * vite's html-proxy CSS leg minifies that inline <style> with lightningcss
 * targets taken from `build.cssTarget` — unset here, so the minifier treats
 * `inset` as baseline-supported and FOLDS the pair into `inset:0` alone: the
 * shipped shell carried only the above-floor form, the exact defect the
 * source comment swears against. `build.cssTarget: 'chrome85'` would fix the
 * leg but re-scopes the assets/ minification too (measured: 2 of the 7
 * shipped stylesheets change bytes, rotating the distApiFloor CSS census),
 * so the floor is applied to the shell ONLY, in this post-transform leg:
 *
 *  - the built inline <style> is replaced by the floor-target minification
 *    of the SOURCE block (the longhands survive; the redundant shorthand may
 *    be dropped — the four sides carry the same geometry), but ONLY when the
 *    leg's output is byte-equal to its plain no-target minify of the same
 *    source bytes — i.e. the leg did pure minification and nothing else
 *    (no url() rewriting; the shell block has none today). Anything else is
 *    left untouched, and tests/unit/distApiFloor.test.ts reddens a fold that
 *    ever returns, so a human re-scopes this leg rather than guessing.
 *
 * lightningcss is vite's own default CSS minifier (a non-optional vite
 * dependency, pinned by the tracked package-lock.json) — the same engine,
 * just scoped to the declared floor.
 */

// Canonical floor: docs/runtime-floor.md (distApiFloor enforces it on the
// bundle; this leg enforces it on the shell minification).
const RUNTIME_FLOOR_CHROMIUM_MAJOR = 85;
// lightningcss encodes a browser target as major << 16 | minor << 8 — the
// same arithmetic vite's convertTargets applies for build.cssTarget.
const SHELL_FLOOR_TARGETS: Targets = { chrome: RUNTIME_FLOOR_CHROMIUM_MAJOR << 16 };

/**
 * Walk the inline <style> bodies of an HTML string in document order,
 * replacing each with map(body, index). HTML comments are skipped verbatim:
 * the head CSP comment MENTIONS `<style>` as prose, and a naive scan would
 * start a match inside it.
 */
function mapInlineStyleBodies(html: string, map: (body: string, index: number) => string): string {
  let out = '';
  let cursor = 0;
  let index = 0;
  for (;;) {
    const comment = html.indexOf('<!--', cursor);
    const segmentEnd = comment === -1 ? html.length : comment;
    out += html
      .slice(cursor, segmentEnd)
      .replace(
        /(<style(?:\s[^>]*)?>)([\s\S]*?)(<\/style>)/gi,
        (_match, open: string, body: string, close: string) => open + map(body, index++) + close
      );
    if (comment === -1) return out;
    const commentEnd = html.indexOf('-->', comment + 4);
    if (commentEnd === -1) return out + html.slice(comment);
    out += html.slice(comment, commentEnd + 3);
    cursor = commentEnd + 3;
  }
}

/** The inline <style> bodies of an HTML string, in document order. */
function inlineStyleBodies(html: string): string[] {
  const bodies: string[] = [];
  mapInlineStyleBodies(html, (body) => {
    bodies.push(body);
    return body;
  });
  return bodies;
}

/** lightningcss minification, floor targets optional (omit = vite's leg default). */
function minifyShellCss(css: string, targets?: Targets): string {
  return minifyCssWithLightning({
    filename: 'index.html',
    code: Buffer.from(css, 'utf8'),
    minify: true,
    targets
  }).code.toString();
}

function shellStyleFloorMinify(): Plugin {
  let cssMinify = true;
  return {
    name: 'phlix-shell-style-floor-minify',
    apply: 'build',
    configResolved(config) {
      cssMinify = Boolean(config.build.cssMinify);
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        // Respect the knob: with CSS minification off there is no fold to undo.
        if (!cssMinify) return html;
        const sourceFile = ctx?.filename;
        if (!sourceFile) return html;
        let sourceHtml: string;
        try {
          sourceHtml = readFileSync(sourceFile, 'utf8');
        } catch {
          return html;
        }
        const sourceBodies = inlineStyleBodies(sourceHtml);
        let builtIndex = 0;
        return mapInlineStyleBodies(html, (builtBody) => {
          const sourceBody = sourceBodies[builtIndex++];
          if (sourceBody === undefined) return builtBody;
          // Undo the leg's `</style` escape, then test the purity law: the
          // built bytes must equal the leg's no-target minify of the source.
          const unescaped = builtBody.replace(/<\\\/style/g, '</style');
          if (unescaped !== minifyShellCss(sourceBody)) return builtBody;
          return minifyShellCss(sourceBody, SHELL_FLOOR_TARGETS).replace(
            /<\/style(?=[\t\n\f\r />])/gi,
            '<\\/style'
          );
        });
      }
    }
  };
}

export default defineConfig({
  plugins: [vue(), shellStyleFloorMinify()],
  root: '.',
  // .wgt loads from a file:// origin on the TV — absolute /assets paths 404.
  // Relative base keeps every asset URL relative to index.html. MANDATORY.
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // NOTE: `target` is esbuild's SYNTAX CEILING, not the engine floor. It never
    // polyfills nor forbids runtime APIs. The enforced runtime contract is
    // Chromium >= 85 — canonical: docs/runtime-floor.md, tripwire:
    // tests/unit/distApiFloor.test.ts (scans the committed package/ bundle).
    target: 'chrome100',
    sourcemap: false,
    rollupOptions: {
      input: fileURLToPath(new URL('./index.html', import.meta.url))
    }
  },
  server: {
    port: 8080
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  }
});
