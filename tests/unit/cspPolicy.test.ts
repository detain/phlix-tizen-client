/**
 * cspPolicy.test — M-TIZEN-22 (W-min170) script-execution law + tizen-051
 * img-src alignment (the data: drop onto the safeTvImageSrc house law) +
 * tizen-064 escape-hatch hash law (S-tizen-52) + tizen-061 base-uri law
 * (S-tizen-39).
 *
 * Pins BOTH carriers of the widget CSP (index.html source + the shipped
 * package/index.html mirror — the freshness gate keeps them together) and
 * the four clauses of the law:
 *  1. script-src is STRICT: `'self'` plus EXACTLY ONE hash source — the
 *     base64 SHA-256 of the inline tizen-064 escape hatch — and nothing
 *     else. No 'unsafe-inline', no 'unsafe-eval', no wildcards, no remote
 *     schemes. The M-TIZEN-22 era removed 'unsafe-inline' as dead weight;
 *     S-tizen-52 is the deliberate, reviewed CSP change this file always
 *     demanded as the precondition for any inline arrival ("that change
 *     must come back here as a deliberate, reviewed CSP edit"). It arrived
 *     as a hash: that grants the one byte-fixed script and nothing more.
 *  2. THE HASH IS SELF-DERIVING: the script-src token must equal the
 *     SHA-256 (base64) of the carrier's OWN inline script body. Editing
 *     the hatch without re-pinning the meta reddens this file exactly like
 *     editing the meta without the hatch would; neither side can be
 *     quietly neutered.
 *  3. style-src KEEPS 'unsafe-inline' — the splash <style> block and Vue
 *     SFC inline styles genuinely need it; styles cannot execute script.
 *  4. img-src carries NO data: (tizen-051) — the binding-layer house law
 *     (safeTvImageSrc, M-TIZEN-39) already refuses data: art URLs, so the
 *     CSP grants no door the app's own law does not walk through.
 *  5. base-uri is 'self' (tizen-061) — default-src does NOT govern <base>
 *     elements, so without this directive a planted <base href> rewrites
 *     document.baseURI, and the tizen-064 hatch resolves its dynamic import
 *     through exactly that seam (new URL(src, document.baseURI)). Pinning
 *     base-uri 'self' makes the browser ignore a planted <base>, so no
 *     <base> injection can steer the boot import off-carrier. The hatch
 *     shape pin re-asserts the seam the directive protects.
 * Plus the structural shape: each carrier contains EXACTLY ONE inline
 * <script> element, and it IS the escape hatch (dynamic import() of the
 * bundle URL, .catch painting #phlix-app); every other <script> is an
 * external module. The hatch bytes are pinned byte-identical across the
 * two carriers, so one token honestly covers both.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const REPO = path.resolve(__dirname, '..', '..');

const CARRIERS = ['index.html', path.join('package', 'index.html')] as const;

function cspContent(source: string): string {
  const match = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(source)
    ?? /content="([^"]+)"\s+http-equiv="Content-Security-Policy"/.exec(source);
  expect(match, 'CSP meta tag present').not.toBeNull();
  return match![1];
}

/** The (trimmed) directive line for a directive name, or undefined. */
function directive(content: string, name: string): string | undefined {
  return content
    .split(';')
    .map((d) => d.trim())
    .find((d) => d.startsWith(name));
}

/**
 * Inline (src-less) <script> bodies, HTML comments stripped FIRST — the
 * posture prose names the shapes it bans and must not trip its own grep
 * (repo doctrine: scan the CODE, same as the screensaver focus-safe pin).
 */
function inlineScriptBodies(source: string): string[] {
  const code = source.replace(/<!--[\s\S]*?-->/g, '');
  const bodies: string[] = [];
  const tagRe = /<script\b([^>]*)>/gi;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(code)) !== null) {
    if (/\bsrc\s*=/i.test(m[1])) {
      continue;
    }
    const start = m.index + m[0].length;
    const end = code.indexOf('</script>', start);
    expect(end, 'every inline script block is terminated').toBeGreaterThan(-1);
    bodies.push(code.slice(start, end));
  }
  return bodies;
}

function sha256Base64(body: string): string {
  return createHash('sha256').update(body, 'utf8').digest('base64');
}

describe('cspPolicy — script-src self+hash, tizen-064 hatch law (M-TIZEN-22, tizen-051, S-tizen-52)', () => {
  for (const carrier of CARRIERS) {
    const source = readFileSync(path.join(REPO, carrier), 'utf8');

    it(`${carrier}: script-src is exactly 'self' + the SHA-256 of this carrier's own hatch bytes`, () => {
      const bodies = inlineScriptBodies(source);
      expect(bodies.length, 'exactly one inline script (the tizen-064 hatch)').toBe(1);
      const content = cspContent(source);
      const scriptSrc = directive(content, 'script-src');
      expect(scriptSrc).toBe(`script-src 'self' 'sha256-${sha256Base64(bodies[0])}'`);
      // Belt: the strict-era bans stay banned — a hash admits bytes, not the
      // primitive that made future XSS executable.
      expect(scriptSrc).not.toContain("'unsafe-inline'");
      expect(scriptSrc).not.toContain("'unsafe-eval'");
      expect(scriptSrc).not.toContain('*');
    });

    it(`${carrier}: the single inline script IS the tizen-064 escape hatch (shape pins)`, () => {
      const bodies = inlineScriptBodies(source);
      expect(bodies.length).toBe(1);
      const hatch = bodies[0];
      // It must (re-)fetch the bundle the external tag already requested and
      // paint the documented host on rejection — nothing sneaks in wearing
      // the hatch's CSP admission.
      expect(hatch).toContain('script[type="module"][src]');
      expect(hatch).toContain('import(');
      expect(hatch).toContain('.catch(');
      expect(hatch).toContain("getElementById('phlix-app')");
      // tizen-061: the hatch resolves the bundle URL against document.baseURI
      // — the very seam base-uri 'self' locks down. If the hatch ever stops
      // using it, the directive pin above must be re-adjudicated, not dropped
      // silently.
      expect(hatch).toContain('document.baseURI');
      // The hatch is textContent-only (the renderBootFailure idiom): no
      // HTML sinks, no document.write, no eval inside the admitted bytes.
      expect(hatch).not.toMatch(/innerHTML|outerHTML|document\.write|\beval\s*\(/);
      // Every OTHER script tag remains an external module.
      const code = source.replace(/<!--[\s\S]*?-->/g, '');
      const external = (code.match(/<script\b[^>]*>/g) ?? []).filter((t) => /\bsrc\s*=/i.test(t));
      expect(external.length).toBeGreaterThan(0);
      for (const tag of external) {
        expect(tag, `external script tag: ${tag}`).toContain('src=');
      }
    });

    it(`${carrier}: style-src keeps 'unsafe-inline' (splash block + SFC styles; styles ≠ script)`, () => {
      const styleSrc = directive(cspContent(source), 'style-src');
      expect(styleSrc).toBeDefined();
      expect(styleSrc).toContain("'unsafe-inline'");
    });

    it(`${carrier}: img-src is data:-free — the tvImageSrc house law, CSP-side (tizen-051)`, () => {
      // safeTvImageSrc refuses data: art URLs at the binding boundary
      // (M-TIZEN-39); the CSP must not keep a door the app's own law never
      // walks through. Art arrives from servers, not inline sources.
      const imgSrc = directive(cspContent(source), 'img-src');
      expect(imgSrc).toBeDefined();
      expect(imgSrc).toBe("img-src 'self' https: http:");
      expect(imgSrc).not.toContain('data:');
    });

    it(`${carrier}: base-uri is 'self' — a planted <base> cannot redirect the boot import (tizen-061)`, () => {
      // default-src does NOT govern <base>: base-uri has no fallback, so an
      // unpinned document lets injected markup rewrite document.baseURI —
      // exactly the seam the tizen-064 hatch resolves its dynamic import
      // through (new URL(src, document.baseURI)). 'self' makes the browser
      // ignore a planted <base>, so the hatch keeps the document's own origin.
      const baseUri = directive(cspContent(source), 'base-uri');
      expect(baseUri, "base-uri 'self' must be declared").toBe("base-uri 'self'");
    });
  }

  it('the hatch bytes are byte-identical across the two carriers (one hash honestly covers both)', () => {
    const [sourceBody] = inlineScriptBodies(readFileSync(path.join(REPO, CARRIERS[0]), 'utf8'));
    const [builtBody] = inlineScriptBodies(readFileSync(path.join(REPO, CARRIERS[1]), 'utf8'));
    expect(builtBody).toBe(sourceBody);
  });

  it('the majors-era connect-src posture stays as assessed (no silent edits to other directives)', () => {
    // The M-TIZEN-07 block (index.html comment) records the wide egress as a
    // decided product posture; this pin keeps future "security" drive-bys from
    // narrowing (or widening) the FETCH directives without re-reading it.
    const content = cspContent(readFileSync(path.join(REPO, 'index.html'), 'utf8'));
    expect(content).toContain("connect-src 'self' https: http: ws: wss:");
    expect(content).toContain("img-src 'self' https: http:");
    expect(content).toContain("media-src 'self' https: http: blob:");
  });
});
