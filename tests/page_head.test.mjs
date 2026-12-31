/**
 * Static checks for the page <head> and appearance: social-link previews
 * (Open Graph + Twitter Card), the favicon, dark-mode support, and the
 * theme colour. These were previously only verified live in a browser; this
 * guards them in the no-browser suite so a future edit can't quietly drop a
 * share tag or the dark palette.
 *
 * Run with:  node --test tests/*.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(repoRoot, 'search.html'), 'utf8');
const head = html.slice(0, html.indexOf('</head>'));

test('Open Graph tags are present and complete', () => {
  for (const prop of ['og:type', 'og:site_name', 'og:title', 'og:description', 'og:url', 'og:image', 'og:image:width', 'og:image:height']) {
    assert.ok(new RegExp(`property="${prop}"`).test(head), 'missing ' + prop);
  }
  // og:image is an absolute https URL ending in the share image.
  assert.match(head, /property="og:image"\s+content="https:\/\/[^"]+\/og-image\.png"/);
});

test('Twitter Card tags are present', () => {
  assert.match(head, /name="twitter:card"\s+content="summary_large_image"/);
  for (const name of ['twitter:title', 'twitter:description', 'twitter:image']) {
    assert.ok(new RegExp(`name="${name}"`).test(head), 'missing ' + name);
  }
});

test('the share image exists and is non-empty', () => {
  const p = join(repoRoot, 'og-image.png');
  assert.ok(existsSync(p), 'og-image.png missing');
  assert.ok(statSync(p).size > 10000, 'og-image.png looks too small');
});

test('a real PNG favicon replaces the empty placeholder', () => {
  // Favicon matches the madhwa16.com icon (self-hosted PNG, not hot-linked),
  // and shares the single canonical icon file with apple-touch + PWA.
  assert.match(head, /rel="icon"\s+type="image\/png"\s+href="icons\/icon-192\.png"/);
  assert.doesNotMatch(head, /rel="icon"\s+href="data:,"/);
});

test('dark mode is declared, defined, and user-toggleable', () => {
  assert.match(head, /name="color-scheme"\s+content="light dark"/);
  // theme-color matches the Daasoham catalogue (one family under madhwa16.com):
  // brick accent in light, warm-dark surface in dark.
  assert.match(head, /name="theme-color"[^>]*content="#b8541f"[^>]*media="\(prefers-color-scheme: light\)"/);
  assert.match(head, /name="theme-color"[^>]*content="#17130f"[^>]*media="\(prefers-color-scheme: dark\)"/);
  // Dark mode is a data-theme attribute (toggleable), not an OS-only media query.
  assert.match(html, /\[data-theme="dark"\]\s*body\s*\{\s*background:/);
  assert.match(html, /:root\[data-theme="dark"\]\s*\{/);
  // A head script sets the theme before first paint (reads the saved choice,
  // falls back to the OS) so there is no flash.
  // 'm16_theme' (the shared gear) first, then the older 'sripad-theme'.
  assert.match(head, /localStorage\.getItem\('m16_theme'\) \|\| localStorage\.getItem\('sripad-theme'\)/);
  // Text size is applied before paint too, so there is no size jump.
  assert.match(head, /parseFloat\(localStorage\.getItem\('m16_text'\)\)/);
  assert.match(head, /documentElement\.style\.zoom = z/);
  assert.match(head, /setAttribute\('data-theme'/);
  // The shared settings gear replaces the old toggle: it mounts in the banner
  // and its script loads before the page's own script.
  assert.match(html, /id="m16-mount"/);
  assert.doesNotMatch(html, /id="theme-toggle"/);
  assert.ok(html.indexOf('<script src="m16-settings.js"></script>') > html.indexOf('<script src="search.js"></script>'));
});

test('a plain-text description is set for search engines and shares', () => {
  assert.match(head, /name="description"\s+content="[^"]{40,}"/);
});
