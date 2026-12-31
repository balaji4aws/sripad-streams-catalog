/**
 * Static checks for the PWA assets (manifest, service worker, icons).
 *
 * Run with:  node --test tests/*.test.mjs
 *
 * These guard the shape of the files, not runtime behaviour (the service
 * worker caching + offline load is exercised live in a browser). They catch a
 * broken manifest, a missing icon, or a service worker that stopped precaching
 * the shell, without needing a browser.
 */
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(repoRoot, rel), 'utf8');

test('the web manifest is valid and complete', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.match(manifest.name, /Sripad K/);
  assert.ok(manifest.short_name);
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, 'search.html');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  const sizes = manifest.icons.map((i) => i.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'), 'has 192 and 512 icons');
  assert.ok(manifest.icons.some((i) => (i.purpose || '').includes('maskable')), 'has a maskable icon');
  // Every icon the manifest names actually exists and is non-empty.
  manifest.icons.forEach((icon) => {
    const path = join(repoRoot, icon.src);
    assert.ok(existsSync(path), 'missing icon ' + icon.src);
    assert.ok(statSync(path).size > 0, 'empty icon ' + icon.src);
  });
});

test('search.html links the manifest and sets a theme colour', () => {
  const html = read('search.html');
  assert.match(html, /<link rel="manifest" href="manifest\.webmanifest"/);
  assert.match(html, /<meta name="theme-color"/);
  assert.match(html, /serviceWorker\.register\('sw\.js'\)/, 'registers the service worker');
});

test('the service worker precaches the shell and is network-first', () => {
  const sw = read('sw.js');
  // Precaches the core assets so the first offline visit works.
  ['search.html', 'search.js', 'm16-settings.js', 'output/sequences.json', 'manifest.webmanifest'].forEach((asset) => {
    assert.ok(sw.includes(asset), 'service worker should precache ' + asset);
  });
  // Network-first: it tries fetch() before falling back to caches.match.
  assert.match(sw, /fetch\(request\)/);
  assert.match(sw, /caches\.match/);
  // Leaves cross-origin (YouTube) requests alone.
  assert.match(sw, /url\.origin !== self\.location\.origin/);
});
