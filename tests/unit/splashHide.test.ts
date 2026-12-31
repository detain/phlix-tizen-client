/**
 * S-tizen-025 (finding phlix-tizen-034 [Medium]) — splash-hide tripwire for the
 * CSS-only splash retirement in index.html.
 *
 * THE DEFECT CLASS: `#phlix-app:not(:empty) ~ #phlix-splash { display: none }`
 * (the S515 AD-3 <style> block, law commented inside index.html) is the ENTIRE
 * hide-splash mechanism — zero JS touches the splash's lifecycle, so before
 * this suite nothing in tests/ referenced the selector. Deleting the rule,
 * mutating it, or reordering the body so `~` can never match would have shipped
 * silently, pinning the branded splash forever over a live app — or over the
 * boot-failure screen.
 *
 * WHAT IT PINS (jsdom, over the shipped document parsed from the real file):
 *  1. the rule EXISTS in the source carrier with the canonical selector and a
 *     `display: none` declaration — removing it reddens the extraction exactly
 *     like deleting a CSP directive reddens cspPolicy (mutation teeth: the
 *     extraction regex demands `:not(:empty)` and `~`, so a selector edit to
 *     any other shape is a RED, not a silent pass);
 *  2. the splash is VISIBLE at first frame: the shipped `#phlix-app` div is
 *     byte-empty (a stray text node inside it would flip `:empty` at parse
 *     time and retire the splash before boot — pinned directly), the base
 *     `#phlix-splash` rule still displays it, and the retirement selector
 *     matches NOTHING while the host is empty;
 *  3. the MOUNT path: filling `#phlix-app` (what `createPhlixApp().mount()`
 *     does) makes the extracted selector match `#phlix-splash` — hidden;
 *  4. the FAILURE path: `renderBootFailure()` (src/main.ts) and the tizen-064
 *     escape hatch both write `textContent` into the SAME host — the selector
 *     matches (splash retired, never a splash over a corpse) and the
 *     diagnosable error text is what stands on screen;
 *  5. the sibling law `~` depends on: `#phlix-splash` is a LATER sibling of
 *     `#phlix-app` under the same parent, with the six overlay hosts between
 *     them — so an adjacent-sibling (`+`) mutation could never match either;
 *  6. the shipped mirror: package/index.html carries the same rule in its
 *     minified bytes (the both-carriers law cspPolicy and tvTypography apply).
 *
 * Why selector-matching and not getComputedStyle: jsdom does not cascade
 * `<style>` rules into computed styles, so the test feeds the selector
 * EXTRACTED FROM THE FILE through jsdom's real selector engine (matching
 * semantics are evaluated) and pins the hide declaration as text — a
 * `display: none` match is exactly "the splash is gone".
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const REPO = path.resolve(__dirname, '..', '..');
const read = (rel: string) => readFileSync(path.join(REPO, rel), 'utf8');

/** The canonical retirement selector, exactly as the law states it. */
const SPLASH_HIDE_SELECTOR = '#phlix-app:not(:empty) ~ #phlix-splash';

/**
 * The retirement rule inside any CSS text: the selector demands the full
 * `:not(:empty)` + general-sibling shape (whitespace-tolerant, so the minified
 * mirror matches too), and returns its declaration block. Null means the rule
 * is gone or its selector was mutated — both are the tripwire's reds.
 */
function splashHideRule(css: string): string | null {
  const m = /#phlix-app\s*:\s*not\(\s*:empty\s*\)\s*~\s*#phlix-splash\s*\{([^}]*)\}/.exec(css);
  return m ? m[1] : null;
}

/** The base `#phlix-splash` rule (display state while the app host is empty). */
function splashBaseRule(css: string): string | null {
  const m = /(?:^|})\s*#phlix-splash\s*\{([^}]*)\}/.exec(css);
  return m ? m[1] : null;
}

/** The <style> blocks of a carrier, concatenated. */
function styleText(html: string): string {
  return [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
}

/** The <body> inner bytes of the source carrier (scripts stay inert in innerHTML). */
function bodyInner(html: string): string {
  const m = /<body[^>]*>([\s\S]*)<\/body>/.exec(html);
  expect(m, 'index.html carries a <body>').not.toBeNull();
  return m![1];
}

/** Load the shipped document body into the jsdom globals. */
function loadShippedBody(): { app: HTMLElement; splash: HTMLElement } {
  document.body.innerHTML = bodyInner(read('index.html'));
  const app = document.getElementById('phlix-app');
  const splash = document.getElementById('phlix-splash');
  expect(app, 'shipped body declares #phlix-app').not.toBeNull();
  expect(splash, 'shipped body declares #phlix-splash').not.toBeNull();
  return { app: app as HTMLElement, splash: splash as HTMLElement };
}

describe('splashHide — the CSS-only splash retirement tripwire (phlix-tizen-034)', () => {
  const sourceCss = styleText(read('index.html'));

  it('the source carrier declares the retirement rule with the canonical selector', () => {
    // Removal or selector mutation makes this null → RED (the finding's named
    // gap: the whole hide mechanism rode zero pins).
    expect(splashHideRule(sourceCss), 'index.html <style> must carry the retirement rule').not.toBeNull();
  });

  it('the retirement rule hides the splash (display: none)', () => {
    const decl = splashHideRule(sourceCss) ?? '';
    expect(decl, 'the retirement rule must HIDE the splash, not merely match it').toMatch(
      /display:\s*none/
    );
  });

  it('the base splash rule displays the splash while the app host is empty', () => {
    const base = splashBaseRule(sourceCss);
    expect(base, 'index.html declares a base #phlix-splash rule').not.toBeNull();
    expect(base as string, 'the splash is painted by default (display: flex)').toMatch(
      /display:\s*flex/
    );
  });

  describe('the shipped document, matched by jsdom', () => {
    let app: HTMLElement;
    let splash: HTMLElement;

    beforeEach(() => {
      ({ app, splash } = loadShippedBody());
    });

    it('first frame: #phlix-app is byte-empty, so the splash stays visible', () => {
      // A stray text node (even whitespace) inside the host div would make
      // :empty FALSE at parse time and retire the splash before boot — the
      // byte-empty law is pinned directly, not inferred.
      expect(app.childNodes.length, '#phlix-app ships with ZERO child nodes').toBe(0);
      expect(app.matches(':empty'), 'the empty host matches :empty').toBe(true);
      expect(
        document.querySelector(SPLASH_HIDE_SELECTOR),
        'nothing retires the splash while the app host is empty'
      ).toBeNull();
    });

    it('mount path: filling #phlix-app retires the splash', () => {
      // What Vue's mount does: the host gains an element child.
      app.appendChild(document.createElement('div'));
      expect(app.matches(':empty'), 'a mounted host is no longer :empty').toBe(false);
      expect(
        document.querySelector(SPLASH_HIDE_SELECTOR),
        'the retirement selector matches #phlix-splash once the app mounts'
      ).toBe(splash);
    });

    it('failure path: renderBootFailure text retires the splash and stands on screen', () => {
      // The exact write shape of src/main.ts renderBootFailure and the
      // tizen-064 hatch: textContent into the SAME host.
      app.style.whiteSpace = 'pre-line';
      app.textContent = 'Phlix failed to start: kaboom';
      expect(
        document.querySelector(SPLASH_HIDE_SELECTOR),
        'never a splash over a corpse — the failure write retires it'
      ).toBe(splash);
      expect(app.textContent, 'the diagnosable error is what the viewer sees').toContain('kaboom');
      expect(splash.matches(SPLASH_HIDE_SELECTOR), 'the hidden element is the splash itself').toBe(
        true
      );
    });

    it('sibling law: #phlix-splash is a LATER sibling with the overlay hosts between', () => {
      expect(splash.parentNode, 'app and splash share a parent').toBe(app.parentNode);
      expect(app.compareDocumentPosition(splash) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // The six overlay hosts sit BETWEEN the two, so `~` is load-bearing: an
      // adjacent-sibling (`+`) mutation could never match this structure.
      expect(app.nextElementSibling, '#phlix-app is not adjacent to the splash').not.toBe(splash);
      // (mutation guard: the `+` shape can never match the shipped order)
      expect(
        document.querySelector('#phlix-app:not(:empty) + #phlix-splash')
      ).toBeNull();
    });
  });

  it('the shipped mirror (package/index.html) carries the same retirement rule', () => {
    const builtCss = styleText(read(path.join('package', 'index.html')));
    const decl = splashHideRule(builtCss);
    expect(
      decl,
      'the SHIPPED widget must carry the splash retirement — rebuild package/ (npm run package) after editing index.html'
    ).not.toBeNull();
    expect(decl as string, 'and hide the splash').toMatch(/display:\s*none/);
  });
});
