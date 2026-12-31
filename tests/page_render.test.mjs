/**
 * Tests for the rendering half of search.html.
 *
 * Run with:  node --test tests/*.test.mjs
 *
 * search.js holds the matching logic and is tested directly in
 * search_logic.test.mjs. This file covers the part that was previously not
 * checked by anything: the page's own script, which reads the DOM and writes
 * results into it.
 *
 * Rather than pull in a browser or a DOM library - which would be the project's
 * first heavyweight dependency, for one file - it runs the page's real inline
 * script against a small stub implementing only the handful of DOM methods that
 * script actually uses. The stub is deliberately dumb: if the page starts using
 * something it does not implement, the test fails loudly rather than passing on
 * a silent no-op.
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

// --- the stub DOM ----------------------------------------------------------

class StubElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this._text = '';
    this.className = '';
    this.style = {}; // enough for the progress bar's fill.style.width
  }

  set textContent(value) {
    this._text = String(value);
    this.children = [];
  }

  get textContent() {
    return this._text + this.children.map((child) => child.textContent).join('');
  }

  appendChild(child) {
    this.children.push(child);
    return child;
  }

  replaceChildren() {
    this.children = [];
    this._text = '';
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }

  getAttribute(name) {
    return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null;
  }

  removeAttribute(name) {
    delete this.attributes[name];
  }

  // Minimal classList, enough for the autocomplete's highlight toggling.
  get classList() {
    const element = this;
    return {
      toggle(name, force) {
        const classes = element.className.split(/\s+/).filter(Boolean);
        const has = classes.includes(name);
        const add = force === undefined ? !has : force;
        if (add && !has) classes.push(name);
        if (!add && has) classes.splice(classes.indexOf(name), 1);
        element.className = classes.join(' ');
        return add;
      },
      add(name) {
        const classes = element.className.split(/\s+/).filter(Boolean);
        if (!classes.includes(name)) classes.push(name);
        element.className = classes.join(' ');
      },
      remove(name) {
        element.className = element.className.split(/\s+/).filter(Boolean)
          .filter((c) => c !== name).join(' ');
      },
      contains(name) {
        return element.className.split(/\s+/).filter(Boolean).includes(name);
      }
    };
  }

  // The real element scrolls a highlighted option into view; nothing to do in
  // a headless stub, but the method must exist so the call does not throw.
  scrollIntoView() {}

  addEventListener(type, handler) {
    (this.listeners[type] ||= []).push(handler);
  }

  dispatch(type, extra = {}) {
    const event = { type, preventDefault() {}, ...extra };
    (this.listeners[type] || []).forEach((handler) => handler(event));
  }

  focus() {
    this.focused = true;
  }

  /** Every descendant with the given tag name, depth first. */
  findAll(tagName) {
    return this.children.flatMap((child) => [
      ...(child.tagName === tagName ? [child] : []),
      ...child.findAll(tagName)
    ]);
  }
}

class StubTextNode {
  constructor(text) {
    this.tagName = '#text';
    this._text = String(text);
    this.children = [];
  }

  get textContent() {
    return this._text;
  }

  findAll() {
    return [];
  }
}

/**
 * Load the page's inline script against a stub DOM.
 *
 * `fetchResult` is what the script's fetch() should resolve to; pass a
 * rejecting value to simulate a failed load. `locationSearch` stubs the
 * `?q=...` the page reads at load time. `narrow` stubs the
 * `window.matchMedia('(max-width: 480px)').matches` check Feature 4's topic
 * truncation reads.
 */
// A tiny in-memory stand-in for window.localStorage. `seedWatched`, when
// given, pre-stores the watched-ids list under the page's storage key so a
// test can load the page as a returning reader.
function makeStorage(seedWatched) {
  const map = new Map();
  if (seedWatched) map.set('sripad-streams-watched-v1', JSON.stringify(seedWatched));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    _raw: () => map.get('sripad-streams-watched-v1') || null
  };
}

function loadPage({ fetchResult, initialQuery = '', locationSearch = '', narrow = false, seedWatched = null, storage = makeStorage(seedWatched), m16 = null } = {}) {
  const html = readFileSync(join(repoRoot, 'search.html'), 'utf8');
  // The page's own (last) inline <script> is the app code. There is now also a
  // tiny theme-init <script> in the head; take the LAST bare <script> block so
  // the app script is extracted regardless of how many precede it.
  const scripts = html.split('<script>');
  const inline = scripts[scripts.length - 1].split('</script>')[0];

  const elements = {
    results: new StubElement('div'),
    status: new StubElement('div'),
    q: new StubElement('input'),
    topics: new StubElement('div'),
    freshness: new StubElement('p'),
    'copy-link': new StubElement('button'),
    'copy-link-status': new StubElement('div'),
    'q-listbox': new StubElement('ul'),
    continue: new StubElement('section'),
    'm16-mount': new StubElement('div'),
    'filter-slot': new StubElement('div')
  };
  elements.q.value = initialQuery;
  elements['copy-link'].hidden = true;
  elements['q-listbox'].hidden = true;

  const documentElement = new StubElement('html');
  const document = {
    documentElement,
    getElementById: (id) => {
      const element = elements[id];
      if (!element) throw new Error(`stub DOM has no element with id "${id}"`);
      return element;
    },
    createElement: (tagName) => new StubElement(tagName),
    createTextNode: (text) => new StubTextNode(text)
  };

  const settled = fetchResult;
  const fetch = () => Promise.resolve({
    ok: settled.ok !== false,
    status: settled.status ?? 200,
    statusText: settled.statusText ?? 'OK',
    json: () => Promise.resolve(settled.body)
  });

  const window = {
    CatalogSearch: require(join(repoRoot, 'search.js')),
    location: {
      search: locationSearch,
      href: 'http://localhost/search.html' + locationSearch
    },
    matchMedia: () => ({ matches: narrow }),
    localStorage: storage,
    scrollTo: () => {}
  };
  if (m16) window.M16Settings = m16;

  // `navigator` is never passed into the inline script as a parameter (only
  // document/window/fetch are), so the copy-link handler's
  // `navigator.clipboard.writeText(...)` call resolves `navigator` from the
  // real Node global scope, independent of the `window` stub above. Callers
  // that need to exercise that handler stub `globalThis.navigator.clipboard`
  // themselves and restore it afterwards.

  // eslint-disable-next-line no-new-func -- running the shipped script is the point
  new Function('document', 'window', 'fetch', inline)(document, window, fetch);

  return {
    elements,
    storage,
    documentElement,
    /** Let the script's promise chain settle. */
    settle: () => new Promise((resolve) => setImmediate(resolve))
  };
}

const catalog = {
  meta: {
    channel: 'Sripad K',
    scanned_on: '2026-09-07',
    refresh_interval_days: 14,
    next_scan_due: '2026-09-21',
    video_count: 342,
    category_count: 40
  },
  groups: [
    {
      label: 'Satyatma Sandhya (Kannada)', category: 'Satyatma Sandhya', language: 'kannada', count: 2,
      total_views: 12530,
      search_words: ['kannada', 'sandhya', 'satyatma'],
      videos: [
        { seq: 1, total: 2, date: '2023-06-01', title: 'Satyatma Sandhya Kannada Day1',
          video_id: 'a1', url: 'https://www.youtube.com/watch?v=a1', duration_min: 61.5, view_count: 10 },
        { seq: 2, total: 2, date: '2023-06-24', title: 'Satyatma Sandhya Kannada Final Day',
          video_id: 'a2', url: 'https://www.youtube.com/watch?v=a2', duration_min: 45, view_count: 12500,
          is_new: true }
      ]
    },
    {
      label: 'Satyatma Sandhya (English)', category: 'Satyatma Sandhya', language: 'english', count: 1,
      total_views: 5,
      search_words: ['english', 'sandhya', 'satyatma'],
      videos: [
        { seq: 1, total: 1, date: '2023-05-02', title: 'Satyatma Sandhya English Day1',
          video_id: 'b1', url: 'https://www.youtube.com/watch?v=b1', duration_min: 30, view_count: 5 }
      ]
    },
    {
      label: 'Manimanjari (Kannada)', category: 'Manimanjari (Kannada)', language: 'kannada', count: 3,
      total_views: 3,
      search_words: ['kannada', 'manimanjari'],
      videos: [1, 2, 3].map((n) => ({
        seq: n, total: 3, date: `2026-05-0${n}`, title: `Manimanjari Kannada Day${n}`,
        video_id: `c${n}`, url: `https://www.youtube.com/watch?v=c${n}`, duration_min: 50, view_count: 1
      }))
    }
  ]
};

// --- tests -----------------------------------------------------------------

test('a successful load reports the sequence count and builds the topic buttons', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();

  assert.match(page.elements.status.textContent, /Loaded 3 sequences/);

  const buttons = page.elements.topics.children;
  assert.equal(buttons.length, 2, 'two categories, with the Kannada/English tracks summed into one');
  // Largest category first: Manimanjari has 3 videos, Satyatma Sandhya has 3
  // too, so the tie breaks on name.
  assert.deepEqual(buttons.map((b) => b.textContent),
    ['Manimanjari (Kannada) (3)', 'Satyatma Sandhya (3)']);
});

test('topic buttons are real buttons, labelled, and keyboard-operable', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();

  for (const button of page.elements.topics.children) {
    assert.equal(button.tagName, 'button', 'must be a <button>, not a clickable <div>');
    assert.equal(button.type, 'button');
    assert.match(button.getAttribute('aria-label'), /^Search for .+, \d+ videos$/);
    assert.ok(button.listeners.click, 'must respond to activation');
  }
});

test('activating a topic button runs that search', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();

  const manimanjari = page.elements.topics.children[0];
  manimanjari.dispatch('click');

  assert.equal(page.elements.q.value, 'Manimanjari (Kannada)');
  assert.ok(page.elements.q.focused, 'focus should move to the search box for further editing');
  assert.match(page.elements.status.textContent, /1 sequence\(s\) found, 3 video\(s\) total/);
  assert.equal(page.elements.results.children.length, 1);
});

test('typing renders one section per matching sequence, in watch order', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();

  page.elements.q.value = 'satyatma kannada';
  page.elements.q.dispatch('input');

  const sections = page.elements.results.children;
  assert.equal(sections.length, 1);
  assert.match(sections[0].findAll('h2')[0].textContent,
    /Satyatma Sandhya \(Kannada\) \(2 videos, watch in order below\)/);

  // Scope to the table body: a multi-video series also has a "Next up" resume
  // link in its progress block, which is not a title link.
  const links = sections[0].findAll('tbody')[0].findAll('a');
  assert.deepEqual(links.map((a) => a.textContent),
    ['Satyatma Sandhya Kannada Day1', 'Satyatma Sandhya Kannada Final Day']);
  // Oldest first, so the sequence reads as watch order.
  assert.deepEqual(links.map((a) => a.href),
    ['https://www.youtube.com/watch?v=a1', 'https://www.youtube.com/watch?v=a2']);
});

test('result links open safely in a new tab', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  page.elements.q.value = 'manimanjari';
  page.elements.q.dispatch('input');

  for (const link of page.elements.results.children[0].findAll('a')) {
    assert.equal(link.target, '_blank');
    assert.equal(link.rel, 'noopener noreferrer');
  }
});

test('each result table is described and its headers are marked as headers', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  page.elements.q.value = 'manimanjari';
  page.elements.q.dispatch('input');

  const section = page.elements.results.children[0];
  const caption = section.findAll('caption')[0];
  assert.match(caption.textContent, /Manimanjari \(Kannada\), in watch order/);
  assert.equal(caption.className, 'visually-hidden', 'the caption is for screen readers only');

  const headers = section.findAll('th');
  assert.deepEqual(headers.map((th) => th.textContent), ['Seen', '#', 'Title', 'Date', 'Length', 'Views']);
  assert.ok(headers.every((th) => th.scope === 'col'));
});

test('titles are written as text, never as markup', async () => {
  const hostile = structuredClone(catalog);
  hostile.groups[2].videos[0].title = '<img src=x onerror="alert(1)">';
  const page = loadPage({ fetchResult: { body: hostile } });
  await page.settle();
  page.elements.q.value = 'manimanjari';
  page.elements.q.dispatch('input');

  const link = page.elements.results.children[0].findAll('tbody')[0].findAll('a')[0];
  // textContent, not innerHTML: the string is shown, not interpreted.
  assert.equal(link.textContent, '<img src=x onerror="alert(1)">');
});

test('a search with no matches says so and clears the results', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();

  page.elements.q.value = 'manimanjari';
  page.elements.q.dispatch('input');
  assert.equal(page.elements.results.children.length, 1);

  page.elements.q.value = 'zzzqqq';
  page.elements.q.dispatch('input');
  assert.match(page.elements.status.textContent, /No matching sequences found for "zzzqqq"/);
  assert.equal(page.elements.results.children.length, 0);
});

test('clearing the search restores the full topic list', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();

  page.elements.q.value = 'english';
  page.elements.q.dispatch('input');
  assert.equal(page.elements.topics.children.length, 1, 'topics filter down with the results');

  page.elements.q.value = '';
  page.elements.q.dispatch('input');
  assert.equal(page.elements.topics.children.length, 2);
  assert.match(page.elements.status.textContent, /Type a search term above/);
});

test('a query typed before the catalog arrives is rendered once it does', async () => {
  // The input listener used to be registered inside the fetch callback, so
  // anything typed during loading was silently ignored.
  const page = loadPage({ fetchResult: { body: catalog }, initialQuery: 'manimanjari' });
  await page.settle();

  assert.equal(page.elements.results.children.length, 1);
  assert.match(page.elements.status.textContent, /1 sequence\(s\) found/);
});

test('a failed load explains how to fix it instead of failing silently', async () => {
  const page = loadPage({ fetchResult: { ok: false, status: 404, statusText: 'Not Found' } });
  await page.settle();

  const status = page.elements.status.textContent;
  assert.match(status, /Could not load output\/sequences\.json/);
  assert.match(status, /404/);
  assert.match(status, /http\.server/, 'should tell the reader to serve the folder over HTTP');
});

test('an empty catalog is reported rather than looking like a broken page', async () => {
  const page = loadPage({ fetchResult: { body: { groups: [] } } });
  await page.settle();
  assert.match(page.elements.status.textContent, /contains no sequences/);
});

// --- how current the catalogue is ------------------------------------------

test('the page states when the channel was last scanned', async () => {
  // The dates are derived from today, not pinned. This test names the
  // not-yet-due wording, and the page chooses that wording by comparing the due
  // date against the clock - so a fixed due date quietly moves the test onto the
  // overdue branch the day it passes, and stops checking what it says it checks.
  const dayMs = 24 * 60 * 60 * 1000;
  const todayUtc = Date.parse(new Date().toISOString().slice(0, 10));
  const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
  const spelled = (ms) => new Date(ms).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
  });
  const scanned = todayUtc - dayMs;
  const due = todayUtc + 13 * dayMs;

  const fresh = structuredClone(catalog);
  fresh.meta.scanned_on = isoDay(scanned);
  fresh.meta.next_scan_due = isoDay(due);

  const page = loadPage({ fetchResult: { body: fresh } });
  await page.settle();

  const text = page.elements.freshness.textContent;
  assert.match(text, /342 recordings/);
  assert.match(text, new RegExp(`last scanned ${spelled(scanned)}`));
  assert.match(text, new RegExp(`next scan due ${spelled(due)}`));
  assert.doesNotMatch(text, /was due/, 'a scan due in two weeks is not overdue');
});

test('an overdue refresh says so, and warns what is missing', async () => {
  // A scan far enough in the past that the next one is certainly due.
  const stale = structuredClone(catalog);
  stale.meta.scanned_on = '2020-01-01';
  stale.meta.next_scan_due = '2020-01-15';

  const page = loadPage({ fetchResult: { body: stale } });
  await page.settle();

  const text = page.elements.freshness.textContent;
  assert.match(text, /next scan was due 15 January 2020/);
  assert.match(text, /anything newer than the scan date is missing/);
});

test('a catalogue with no scan date simply omits the line', async () => {
  const bare = structuredClone(catalog);
  delete bare.meta;
  const page = loadPage({ fetchResult: { body: bare } });
  await page.settle();

  assert.equal(page.elements.freshness.textContent, '');
  // and the rest of the page still works
  assert.equal(page.elements.topics.children.length, 2);
});

// --- Feature 1: view counts -------------------------------------------------

test('the views cell shows a comma-grouped view count', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  page.elements.q.value = 'satyatma kannada';
  page.elements.q.dispatch('input');

  const viewsCells = page.elements.results.children[0].findAll('td')
    .filter((td) => td.className === 'views');
  // a1 has view_count 10, a2 has view_count 12500 -> '12,500'.
  assert.deepEqual(viewsCells.map((td) => td.textContent), ['10', '12,500']);
});

test('a multi-sequence search renders sections in total_views order', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  page.elements.q.value = 'sandhya';
  page.elements.q.dispatch('input');

  // Select result sections by class: a multi-match search also prepends a
  // filter bar, so the sections are not necessarily results.children[0..].
  const sections = page.elements.results.findAll('section').filter((s) => s.className === 'group');
  const labels = sections.map((s) => s.findAll('h2')[0].textContent);
  // Satyatma Sandhya (Kannada) has total_views 12530, (English) has 5.
  assert.ok(labels[0].includes('Satyatma Sandhya (Kannada)'));
  assert.ok(labels[1].includes('Satyatma Sandhya (English)'));
});

// --- Feature 2: "New" badge -------------------------------------------------

test('a video marked is_new renders a New badge on its own row only', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  page.elements.q.value = 'satyatma kannada';
  page.elements.q.dispatch('input');

  const rows = page.elements.results.children[0].findAll('tr').slice(1); // skip header-less tbody? rows includes thead's tr too
  const dataRows = rows.filter((tr) => tr.findAll('a').length > 0);
  // a1 (Day1) is not new; a2 (Final Day) is_new: true.
  const badgesPerRow = dataRows.map((tr) => tr.findAll('span').filter((s) => s.className === 'new-badge'));
  assert.equal(badgesPerRow[0].length, 0, 'the non-new video must not carry a badge');
  assert.equal(badgesPerRow[1].length, 1, 'the new video must carry exactly one badge');
  assert.equal(badgesPerRow[1][0].textContent, 'New');
  assert.equal(badgesPerRow[1][0].getAttribute('aria-label'), 'New since the last refresh');
});

test('a video with is_new false, or the field absent, renders no badge', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  page.elements.q.value = 'manimanjari';
  page.elements.q.dispatch('input');

  // None of the Manimanjari fixture videos set is_new, so the field is
  // absent - proving the badge defaults to not rendering, not just that it
  // can be turned off explicitly.
  const badges = page.elements.results.children[0].findAll('span').filter((s) => s.className === 'new-badge');
  assert.equal(badges.length, 0);
});

// --- Feature 3: shareable ?q= deep link -------------------------------------

test('a ?q= parameter pre-fills the search box and runs that search on load', async () => {
  const page = loadPage({ fetchResult: { body: catalog }, locationSearch: '?q=manimanjari' });
  await page.settle();

  assert.equal(page.elements.q.value, 'manimanjari');
  assert.equal(page.elements.results.children.length, 1);
  assert.match(page.elements.status.textContent, /1 sequence\(s\) found/);
});

test('no ?q= parameter leaves the default empty-box behaviour untouched', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();

  assert.equal(page.elements.q.value, '');
  assert.equal(page.elements.results.children.length, 0);
  assert.match(page.elements.status.textContent, /Type a search term above/);
  assert.equal(page.elements.topics.children.length, 2, 'topic buttons still show with no query');
});

test('a ?q= value needing decoding (+ as space) is decoded via URLSearchParams', async () => {
  const page = loadPage({ fetchResult: { body: catalog }, locationSearch: '?q=satyatma+kannada' });
  await page.settle();

  assert.equal(page.elements.q.value, 'satyatma kannada');
  assert.equal(page.elements.results.children.length, 1);
});

test('the copy-link button is hidden with no query, and shown once there are results', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  assert.equal(page.elements['copy-link'].hidden, true);

  page.elements.q.value = 'manimanjari';
  page.elements.q.dispatch('input');
  assert.equal(page.elements['copy-link'].hidden, false);

  page.elements.q.value = 'zzzqqq';
  page.elements.q.dispatch('input');
  assert.equal(page.elements['copy-link'].hidden, true, 'no matches means nothing to link to');
});

test('clicking copy-link copies a shareable URL and announces success', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  page.elements.q.value = 'manimanjari';
  page.elements.q.dispatch('input');

  const previousClipboard = globalThis.navigator.clipboard;
  let written = null;
  globalThis.navigator.clipboard = { writeText: (text) => { written = text; return Promise.resolve(); } };
  try {
    page.elements['copy-link'].dispatch('click');
    await page.settle();
    assert.match(written, /\?q=manimanjari/);
    assert.match(page.elements['copy-link-status'].textContent, /Link copied:/);
  } finally {
    globalThis.navigator.clipboard = previousClipboard;
  }
});

test('a clipboard failure falls back to showing the plain-text link', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  page.elements.q.value = 'manimanjari';
  page.elements.q.dispatch('input');

  const previousClipboard = globalThis.navigator.clipboard;
  globalThis.navigator.clipboard = { writeText: () => Promise.reject(new Error('denied')) };
  try {
    page.elements['copy-link'].dispatch('click');
    await page.settle();
    assert.match(page.elements['copy-link-status'].textContent, /Could not copy automatically/);
    assert.match(page.elements['copy-link-status'].textContent, /\?q=manimanjari/);
  } finally {
    globalThis.navigator.clipboard = previousClipboard;
  }
});

// --- Feature 4: narrow-viewport topic truncation ----------------------------

test('on a narrow screen, only the top N topics show plus a "show all" toggle', async () => {
  // A fixture with more categories than TOPIC_PREVIEW_COUNT (8), built with
  // distinct counts so the expected top-8 order is unambiguous.
  const manyTopics = structuredClone(catalog);
  manyTopics.groups = Array.from({ length: 10 }, (_, i) => ({
    label: `Topic ${i}`, category: `Topic ${i}`, language: 'kannada', count: 10 - i,
    total_views: 0, search_words: ['x'],
    videos: [{ seq: 1, total: 1, date: '2024-01-01', title: `Topic ${i} Day1`,
      video_id: `t${i}`, url: `https://www.youtube.com/watch?v=t${i}`, duration_min: 10, view_count: 0 }]
  }));

  const page = loadPage({ fetchResult: { body: manyTopics }, narrow: true });
  await page.settle();

  const buttons = page.elements.topics.children;
  assert.equal(buttons.length, 9, '8 topic buttons plus one toggle');
  assert.equal(buttons[8].textContent, 'Show all 10 topics');
});

test('clicking "show all" reveals every topic and removes the toggle', async () => {
  const manyTopics = structuredClone(catalog);
  manyTopics.groups = Array.from({ length: 10 }, (_, i) => ({
    label: `Topic ${i}`, category: `Topic ${i}`, language: 'kannada', count: 10 - i,
    total_views: 0, search_words: ['x'],
    videos: [{ seq: 1, total: 1, date: '2024-01-01', title: `Topic ${i} Day1`,
      video_id: `t${i}`, url: `https://www.youtube.com/watch?v=t${i}`, duration_min: 10, view_count: 0 }]
  }));

  const page = loadPage({ fetchResult: { body: manyTopics }, narrow: true });
  await page.settle();

  const toggle = page.elements.topics.children[page.elements.topics.children.length - 1];
  toggle.dispatch('click');

  assert.equal(page.elements.topics.children.length, 10, 'every topic now renders, no toggle left');
});

test('on a wide (non-narrow) screen, every topic renders directly with no toggle', async () => {
  const manyTopics = structuredClone(catalog);
  manyTopics.groups = Array.from({ length: 10 }, (_, i) => ({
    label: `Topic ${i}`, category: `Topic ${i}`, language: 'kannada', count: 10 - i,
    total_views: 0, search_words: ['x'],
    videos: [{ seq: 1, total: 1, date: '2024-01-01', title: `Topic ${i} Day1`,
      video_id: `t${i}`, url: `https://www.youtube.com/watch?v=t${i}`, duration_min: 10, view_count: 0 }]
  }));

  // narrow defaults to false: this is the regression guard that matters
  // most, since desktop-width behaviour must stay exactly as it was.
  const page = loadPage({ fetchResult: { body: manyTopics } });
  await page.settle();

  assert.equal(page.elements.topics.children.length, 10);
});

test('a topic count at or below the preview count renders no toggle even when narrow', async () => {
  const page = loadPage({ fetchResult: { body: catalog }, narrow: true });
  await page.settle();

  // The fixture catalog has only 2 categories, well under TOPIC_PREVIEW_COUNT.
  assert.equal(page.elements.topics.children.length, 2);
});

test('date and duration cells carry a data-label for the narrow stacked-table CSS', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  page.elements.q.value = 'manimanjari';
  page.elements.q.dispatch('input');

  const section = page.elements.results.children[0];
  const dateCell = section.findAll('td').find((td) => td.className === 'date');
  const durCell = section.findAll('td').find((td) => td.className === 'dur');
  const viewsCell = section.findAll('td').find((td) => td.className === 'views');
  assert.equal(dateCell.getAttribute('data-label'), 'Date');
  assert.equal(durCell.getAttribute('data-label'), 'Length');
  assert.equal(viewsCell.getAttribute('data-label'), 'Views');
});

test('duration cells show rounded, human lengths, not raw decimal minutes', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  page.elements.q.value = 'satyatma';
  page.elements.q.dispatch('input');

  const durations = [];
  for (const section of page.elements.results.children) {
    if (typeof section.findAll !== 'function') continue;
    for (const td of section.findAll('td')) {
      if (td.className === 'dur') durations.push(td.textContent);
    }
  }
  // a1 = 61.5 min -> "1h 2m" (rounds to 62); a2 = 45 min -> "45 min". The raw
  // "61.5" must never reach the page.
  assert.ok(durations.includes('1h 2m'), `expected "1h 2m" in ${JSON.stringify(durations)}`);
  assert.ok(durations.includes('45 min'), `expected "45 min" in ${JSON.stringify(durations)}`);
  assert.ok(durations.every((d) => !/\d\.\d/.test(d)), `no decimal minutes shown: ${JSON.stringify(durations)}`);
});

// --- watch-progress tracking ------------------------------------------------

const progressText = (section) =>
  section.findAll('span').find((s) => s.className === 'watch-progress-text');
const watchedRows = (section) =>
  section.findAll('tr').filter((r) => r.className === 'watched');
const resetButton = (section) =>
  section.findAll('button').find((b) => b.className === 'watch-reset');

function manimanjariSection(page) {
  page.elements.q.value = 'manimanjari';
  page.elements.q.dispatch('input');
  return page.elements.results.children[0];
}

test('each video row carries an unchecked watched checkbox by default', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  const section = manimanjariSection(page);

  const boxes = section.findAll('input');
  assert.equal(boxes.length, 3, 'one checkbox per video');
  assert.ok(boxes.every((b) => b.type === 'checkbox' && b.checked === false));
  assert.ok(boxes.every((b) => /^Mark ".+" watched$/.test(b.getAttribute('aria-label'))));
  // Nothing watched yet: progress reads 0 of 3, next up is Day1.
  assert.match(progressText(section).textContent, /0 of 3 watched · Next up:.*Manimanjari Kannada Day1/);
});

test('checking a box tints the row, updates progress, and persists privately', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  const section = manimanjariSection(page);
  const boxes = section.findAll('input');

  boxes[0].checked = true;
  boxes[0].dispatch('change');

  assert.equal(watchedRows(section).length, 1, 'the watched row is tinted');
  assert.match(progressText(section).textContent, /1 of 3 watched · Next up:.*Manimanjari Kannada Day2/);
  // Next-up is a resume link to the next unwatched video.
  const nextLink = progressText(section).findAll('a')[0];
  assert.equal(nextLink.href, 'https://www.youtube.com/watch?v=c2');
  // Persisted to localStorage, keyed by video_id.
  assert.deepEqual(JSON.parse(page.storage._raw()), ['c1']);
});

const watchTime = (section) =>
  section.findAll('span').find((s) => s.className === 'watch-time');

test('the progress block shows the series total running time, and remaining once watching', async () => {
  // Manimanjari (Kannada): 3 videos x 50 min = 150 min = 2.5 h.
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  let section = manimanjariSection(page);
  // Nothing watched yet: just the total.
  assert.match(watchTime(section).textContent, /^~2\.5 h total$/);

  // Watch one (50 min): 100 min = 1.7 h left of 2.5 h.
  const box = section.findAll('input')[0];
  box.checked = true;
  box.dispatch('change');
  section = page.elements.results.children[0];
  assert.match(watchTime(section).textContent, /~1\.7 h left of ~2\.5 h/);
});

test('watching every video shows the complete message and no next-up link', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  const section = manimanjariSection(page);

  section.findAll('input').forEach((box) => { box.checked = true; box.dispatch('change'); });

  assert.match(progressText(section).textContent, /All 3 watched/);
  assert.equal(progressText(section).findAll('a').length, 0, 'nothing left to resume');
  assert.deepEqual(JSON.parse(page.storage._raw()).sort(), ['c1', 'c2', 'c3']);
});

test('a returning reader loads with their watched boxes checked and progress restored', async () => {
  const page = loadPage({ fetchResult: { body: catalog }, seedWatched: ['c1', 'c2'] });
  await page.settle();
  const section = manimanjariSection(page);

  const boxes = section.findAll('input');
  assert.deepEqual(boxes.map((b) => b.checked), [true, true, false]);
  assert.equal(watchedRows(section).length, 2);
  assert.match(progressText(section).textContent, /2 of 3 watched · Next up:.*Manimanjari Kannada Day3/);
});

test('Reset clears the series progress and the stored state', async () => {
  const page = loadPage({ fetchResult: { body: catalog }, seedWatched: ['c1', 'c2'] });
  await page.settle();
  let section = manimanjariSection(page);

  resetButton(section).dispatch('click');
  section = page.elements.results.children[0]; // render() rebuilt the section

  assert.equal(watchedRows(section).length, 0);
  assert.ok(section.findAll('input').every((b) => b.checked === false));
  assert.match(progressText(section).textContent, /0 of 3 watched/);
  assert.deepEqual(JSON.parse(page.storage._raw() || '[]'), []);
});

test('a single-video series has a checkbox but no progress bar', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  page.elements.q.value = 'english';
  page.elements.q.dispatch('input');
  const section = page.elements.results.children[0];

  assert.equal(section.findAll('input').length, 1, 'still markable');
  assert.equal(section.findAll('div').filter((d) => d.className === 'watch-progress').length, 0);
});

test('with localStorage unavailable the page still renders and toggles in memory', async () => {
  // storage: null (not undefined, so the default stays out of the way) models
  // a browser with no usable localStorage - a private window, storage disabled.
  const page = loadPage({ fetchResult: { body: catalog }, storage: null });
  await page.settle();
  const section = manimanjariSection(page);

  const box = section.findAll('input')[0];
  box.checked = true;
  box.dispatch('change'); // must not throw despite no store
  assert.equal(watchedRows(section).length, 1, 'still works for this session');
  assert.match(progressText(section).textContent, /1 of 3 watched/);
});

test('"mark all up to here" offers a session per video plus a placeholder', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  const section = manimanjariSection(page);

  const picker = section.findAll('select')[0];
  assert.ok(picker, 'a catch-up picker exists for a multi-video series');
  const options = picker.findAll('option');
  assert.equal(options.length, 4, 'a placeholder plus one option per video');
  assert.match(options[0].textContent, /session/); // placeholder
  assert.match(options[1].textContent, /#1 — Manimanjari Kannada Day1/);
  assert.match(options[3].textContent, /#3 — Manimanjari Kannada Day3/);
});

test('choosing a session marks every video up to and including it watched', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  let section = manimanjariSection(page);

  const picker = section.findAll('select')[0];
  picker.value = '1';            // index 1 = through session #2
  picker.dispatch('change');
  section = page.elements.results.children[0]; // render() rebuilt it

  assert.deepEqual(section.findAll('input').map((b) => b.checked), [true, true, false]);
  assert.equal(watchedRows(section).length, 2);
  assert.match(progressText(section).textContent, /2 of 3 watched · Next up:.*Manimanjari Kannada Day3/);
  assert.deepEqual(JSON.parse(page.storage._raw()).sort(), ['c1', 'c2']);
});

test('the catch-up placeholder (no real session) marks nothing', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  const section = manimanjariSection(page);

  const picker = section.findAll('select')[0];
  picker.value = '-1';
  picker.dispatch('change');
  assert.equal(watchedRows(page.elements.results.children[0]).length, 0);
  assert.equal(page.storage._raw(), null, 'nothing was stored');
});

// --- collapse / jump-to-next for a long series ------------------------------

// A catalogue whose one series is long enough (>= 10 videos) to get the
// collapse/jump controls.
const longCatalog = {
  meta: { channel: 'Sripad K', scanned_on: '2026-09-07', refresh_interval_days: 14, next_scan_due: '2026-09-21', video_count: 12, category_count: 1 },
  groups: [{
    label: 'Longseries (Kannada)', category: 'Longseries', language: 'kannada', count: 12, total_views: 12,
    search_words: ['longseries', 'kannada'],
    videos: Array.from({ length: 12 }, (_, i) => ({
      seq: i + 1, total: 12, date: '2026-01-' + String(i + 1).padStart(2, '0'),
      title: 'Longseries Day' + (i + 1), video_id: 'L' + (i + 1),
      url: 'https://www.youtube.com/watch?v=L' + (i + 1), duration_min: 30, view_count: 1
    }))
  }]
};
function longSection(page) {
  page.elements.q.value = 'longseries';
  page.elements.q.dispatch('input');
  return page.elements.results.children[0];
}
const seriesControls = (section) =>
  section.findAll('div').find((d) => d.className === 'series-controls');
const jumpBtn = (section) => section.findAll('button').find((b) => b.className === 'series-jump');
const hideBtn = (section) => section.findAll('button').find((b) => b.className === 'series-hide');

test('a short series has no collapse/jump controls', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  const section = manimanjariSection(page); // 3 videos
  assert.equal(seriesControls(section), undefined);
});

test('a long series exposes jump + hide controls once some videos are watched', async () => {
  const page = loadPage({ fetchResult: { body: longCatalog }, seedWatched: ['L1', 'L2', 'L3'] });
  await page.settle();
  const section = longSection(page);

  const jump = jumpBtn(section);
  const hide = hideBtn(section);
  assert.ok(jump && hide, 'both controls exist for a long series');
  assert.equal(jump.hidden, false, 'jump shows while some remain');
  assert.equal(hide.hidden, false, 'hide shows while some are watched');
  assert.match(hide.textContent, /Hide 3 watched/);
});

test('a long series with nothing watched hides the controls (nothing to do yet)', async () => {
  const page = loadPage({ fetchResult: { body: longCatalog } });
  await page.settle();
  const section = longSection(page);
  assert.equal(jumpBtn(section).hidden, true);
  assert.equal(hideBtn(section).hidden, true);
  assert.equal(seriesControls(section).hidden, true, 'the whole control row is hidden');
});

test('"Hide watched" folds the done rows and flips its label', async () => {
  const page = loadPage({ fetchResult: { body: longCatalog }, seedWatched: ['L1', 'L2'] });
  await page.settle();
  const section = longSection(page);

  hideBtn(section).dispatch('click');
  assert.ok(section.classList.contains('hide-watched'), 'section gains the hide-watched class');
  assert.equal(hideBtn(section).getAttribute('aria-pressed'), 'true');
  assert.match(hideBtn(section).textContent, /Show 2 watched/);

  hideBtn(section).dispatch('click');
  assert.equal(section.classList.contains('hide-watched'), false);
  assert.match(hideBtn(section).textContent, /Hide 2 watched/);
});

test('"Jump to next unwatched" flashes the first unwatched row', async () => {
  const page = loadPage({ fetchResult: { body: longCatalog }, seedWatched: ['L1', 'L2', 'L3'] });
  await page.settle();
  const section = longSection(page);

  jumpBtn(section).dispatch('click');
  // L4 is the first unwatched; its row should be flashed (before the timeout).
  const flashed = section.findAll('tr').filter((r) => /\bflash\b/.test(r.className));
  assert.equal(flashed.length, 1, 'exactly one row is flashed');
  // It is the 4th body row (#4).
  const seqCell = flashed[0].findAll('td').find((td) => td.className === 'seq');
  assert.equal(seqCell.textContent, '4/12');
});

test('once every video is watched, jump disappears but Show-watched remains', async () => {
  const page = loadPage({ fetchResult: { body: longCatalog }, seedWatched: longCatalog.groups[0].videos.map((v) => v.video_id) });
  await page.settle();
  const section = longSection(page);
  assert.equal(jumpBtn(section).hidden, true, 'nothing left to jump to');
  assert.equal(hideBtn(section).hidden, false, 'can still fold the watched rows');
  assert.match(hideBtn(section).textContent, /Hide 12 watched/);
});

// --- settings gear and interface language -----------------------------------

/** A stand-in for m16-settings.js: remembers init() options, holds the language. */
function fakeGear(lang = 'en') {
  const gear = {
    code: lang,
    opts: null,
    init(opts) { gear.opts = opts; },
    lang() { return gear.code; },
    choose(code) { gear.code = code; gear.opts.onLang(code); }
  };
  return gear;
}

function loadStrings() {
  const html = readFileSync(join(repoRoot, 'search.html'), 'utf8');
  const block = html.split('/* STR-BEGIN */')[1].split('/* STR-END */')[0];
  return new Function(block + '; return STR;')();
}

test('without the settings script the page works in English and mounts nothing', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  assert.match(page.elements.status.textContent, /Loaded 3 sequences/);
  assert.equal(page.documentElement.getAttribute('lang'), 'en');
});

test('the gear is mounted in the banner and keeps the old theme choice as legacy', async () => {
  const gear = fakeGear();
  const page = loadPage({ fetchResult: { body: catalog }, m16: gear });
  await page.settle();
  assert.equal(gear.opts.mount, page.elements['m16-mount']);
  assert.equal(gear.opts.legacy.theme, 'sripad-theme');
  assert.equal(gear.opts.note.en, 'Video titles stay as they appear on YouTube.');
  for (const code of ['kn', 'te', 'ta', 'hi']) assert.ok(gear.opts.note[code], 'note in ' + code);
});

test('a saved Kannada language shows the status and results chrome in Kannada', async () => {
  const STR = loadStrings();
  const gear = fakeGear('kn');
  const page = loadPage({ fetchResult: { body: catalog }, m16: gear, initialQuery: 'manimanjari' });
  await page.settle();
  assert.equal(page.elements.status.textContent, STR.kn.st_found.replace('{n}', '1').replace('{m}', '3'));
  const section = page.elements.results.children[0];
  assert.ok(section.findAll('th').some((th) => th.textContent === STR.kn.th_title));
  assert.equal(page.documentElement.getAttribute('lang'), 'kn');
});

test('changing language redraws the strings and keeps the query and results', async () => {
  const STR = loadStrings();
  const gear = fakeGear('en');
  const page = loadPage({ fetchResult: { body: catalog }, m16: gear });
  await page.settle();
  page.elements.q.value = 'manimanjari';
  page.elements.q.dispatch('input');
  assert.match(page.elements.status.textContent, /1 sequence\(s\) found, 3 video\(s\) total/);
  for (const code of ['hi', 'ta', 'te', 'kn', 'en']) {
    gear.choose(code);
    assert.equal(page.elements.q.value, 'manimanjari', 'query kept in ' + code);
    assert.equal(page.elements.results.children.length, 1, 'results kept in ' + code);
    assert.equal(page.elements.status.textContent, STR[code].st_found.replace('{n}', '1').replace('{m}', '3'));
  }
  // Back on an empty query the home message follows the language too.
  page.elements.q.value = '';
  gear.choose('hi');
  assert.equal(page.elements.status.textContent, STR.hi.st_home);
});

test('every language has every key, with the same {placeholders} as English', () => {
  const STR = loadStrings();
  const holders = (text) => (text.match(/\{\w+\}/g) || []).sort().join(',');
  assert.deepEqual(Object.keys(STR), ['en', 'kn', 'te', 'ta', 'hi']);
  for (const code of ['kn', 'te', 'ta', 'hi']) {
    assert.deepEqual(Object.keys(STR[code]), Object.keys(STR.en), code + ' keys');
    for (const key of Object.keys(STR.en)) {
      assert.ok(STR[code][key].trim().length > 0, `${code}.${key} is empty`);
      assert.equal(holders(STR[code][key]), holders(STR.en[key]), `${code}.${key} placeholders`);
    }
  }
});

test('every data-i18n attribute in the page names a real key', () => {
  const STR = loadStrings();
  const html = readFileSync(join(repoRoot, 'search.html'), 'utf8');
  const keys = [...html.matchAll(/data-i18n(?:-ph|-aria)?="(\w+)"/g)].map((m) => m[1]);
  assert.ok(keys.length >= 15);
  for (const key of keys) assert.ok(key in STR.en, 'unknown key ' + key);
});

// --- session deep link ------------------------------------------------------

test('a ?series=&session= deep link opens that series and flashes the session', async () => {
  const page = loadPage({
    fetchResult: { body: catalog },
    locationSearch: '?series=Manimanjari%20(Kannada)&session=2'
  });
  await page.settle();

  assert.equal(page.elements.q.value, 'Manimanjari (Kannada)', 'box pre-filled with the series');
  const section = page.elements.results.findAll('section').find((s) => s.className === 'group');
  const flashed = section.findAll('tr').filter((r) => /\bflash\b/.test(r.className));
  assert.equal(flashed.length, 1, 'exactly the targeted session row is flashed');
  const seq = flashed[0].findAll('td').find((td) => td.className === 'seq');
  assert.equal(seq.textContent, '2/3', 'session #2 is the flashed row');
});

test('a plain ?series= deep link (no session) just opens the series, nothing flashed', async () => {
  const page = loadPage({
    fetchResult: { body: catalog },
    locationSearch: '?series=Manimanjari%20(Kannada)'
  });
  await page.settle();
  assert.equal(page.elements.q.value, 'Manimanjari (Kannada)');
  const section = page.elements.results.findAll('section').find((s) => s.className === 'group');
  assert.equal(section.findAll('tr').filter((r) => /\bflash\b/.test(r.className)).length, 0);
});

test('the session number copies a deep link back to that session', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  const section = manimanjariSection(page);

  const seqButton = section.findAll('button').find((b) => b.className === 'seq-link');
  assert.ok(seqButton, 'the session number is a copy-link button');
  assert.equal(seqButton.textContent, '1/3');
  seqButton.dispatch('click');

  // No clipboard in the stub, so the status region carries the link (the
  // builder runs on both the success and fallback paths).
  const status = page.elements['copy-link-status'].textContent;
  assert.match(status, /series=Manimanjari/);
  assert.match(status, /session=1/);
});

const filterBar = (page) =>
  // The bar lives in the pinned search area (#filter-slot), not in #results.
  page.elements['filter-slot'].findAll('div').find((d) => d.className === 'filter-bar');
const headings = (page) =>
  page.elements.results.findAll('h2').map((h) => h.textContent);

test('a multi-language, multi-match search shows the filter bar', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  page.elements.q.value = 'satyatma'; // Kannada + English tracks
  page.elements.q.dispatch('input');

  const bar = filterBar(page);
  assert.ok(bar, 'filter bar present');
  const selects = bar.findAll('select');
  assert.deepEqual(selects.map((s) => s.id).sort(), ['filter-language', 'filter-sort']);
});

test('a single-match, single-language search shows no filter bar', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  page.elements.q.value = 'manimanjari';
  page.elements.q.dispatch('input');
  assert.equal(filterBar(page), undefined);
});

test('the language filter narrows the results to one language', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  page.elements.q.value = 'satyatma';
  page.elements.q.dispatch('input');
  assert.equal(headings(page).length, 2);

  const lang = filterBar(page).findAll('select').find((s) => s.id === 'filter-language');
  lang.value = 'english';
  lang.dispatch('change');

  const after = headings(page);
  assert.equal(after.length, 1);
  assert.match(after[0], /English/);
  assert.match(page.elements.status.textContent, /1 sequence\(s\) found/);
});

test('the sort control reorders the results (A–Z) without changing the match', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  page.elements.q.value = 'satyatma';
  page.elements.q.dispatch('input');
  // Default (relevance / views) puts the more-watched Kannada track first.
  assert.match(headings(page)[0], /Kannada/);

  const sort = filterBar(page).findAll('select').find((s) => s.id === 'filter-sort');
  sort.value = 'az';
  sort.dispatch('change');

  // A–Z puts "(English)" before "(Kannada)"; both tracks are still present.
  assert.deepEqual(headings(page).map((h) => /English/.test(h) ? 'E' : 'K'), ['E', 'K']);
});

// --- "play all in order" link -----------------------------------------------

test('a multi-video series offers a "Play all in order" YouTube link', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  const section = manimanjariSection(page); // 3 videos c1,c2,c3

  const play = section.findAll('a').find((a) => /play-all-btn/.test(a.className));
  assert.ok(play, 'play-all link present');
  assert.equal(play.textContent, '▶ Play all 3 in order');
  assert.equal(play.href, 'https://www.youtube.com/watch_videos?video_ids=c1,c2,c3');
  assert.equal(play.target, '_blank');
  assert.match(play.rel, /noopener/);
});

// --- match highlighting ----------------------------------------------------

test('a matching search bolds the matched word in the title and the heading', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();

  page.elements.q.value = 'satyatma';
  page.elements.q.dispatch('input');

  // First result section (a multi-match search prepends a filter bar).
  const section = page.elements.results.findAll('section').find((s) => s.className === 'group');
  const headingMarks = section.findAll('h2')[0].findAll('mark');
  assert.ok(headingMarks.some((m) => /Satyatma/i.test(m.textContent)),
    'the series heading bolds the matched word');
  assert.ok(headingMarks.every((m) => m.className === 'match'));

  const link = section.findAll('tbody')[0].findAll('a')[0];
  const linkMarks = link.findAll('mark');
  assert.ok(linkMarks.some((m) => /Satyatma/i.test(m.textContent)),
    'the video title bolds the matched word');
  // The full title text is preserved - highlighting only wraps, never drops.
  assert.match(link.textContent, /Satyatma Sandhya Kannada Day1/);
});

test('highlighting marks only matched words, leaving the rest of the title plain', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();

  page.elements.q.value = 'kannada';
  page.elements.q.dispatch('input');

  const section = page.elements.results.findAll('section').find((s) => s.className === 'group');
  const link = section.findAll('tbody')[0].findAll('a')[0];
  const marks = link.findAll('mark');
  assert.ok(marks.length >= 1);
  assert.ok(marks.every((m) => /kannada/i.test(m.textContent)),
    'only the Kannada word is marked, not the whole title');
});

// --- "continue watching" home section --------------------------------------

test('the home view shows a "Continue watching" section for part-way series', async () => {
  // Returning reader: 1 of Manimanjari's 3 watched -> in progress.
  const page = loadPage({ fetchResult: { body: catalog }, seedWatched: ['c1'] });
  await page.settle();

  const cont = page.elements.continue;
  assert.match(cont.findAll('h2')[0].textContent, /Continue watching/);
  const items = cont.findAll('div').filter((d) => d.className === 'cw-item');
  assert.equal(items.length, 1);
  const title = items[0].findAll('button')[0];
  assert.equal(title.textContent, 'Manimanjari (Kannada)');
  const meta = items[0].findAll('span').find((s) => s.className === 'cw-meta');
  assert.match(meta.textContent, /1 of 3 watched · Next up:.*Manimanjari Kannada Day2/);
  // The resume link points at the next unwatched video.
  assert.equal(meta.findAll('a')[0].href, 'https://www.youtube.com/watch?v=c2');
});

test('a fully-watched or untouched series does not appear in Continue watching', async () => {
  // Manimanjari fully watched; nothing else touched.
  const page = loadPage({ fetchResult: { body: catalog }, seedWatched: ['c1', 'c2', 'c3'] });
  await page.settle();
  const items = page.elements.continue.findAll('div').filter((d) => d.className === 'cw-item');
  assert.equal(items.length, 0, 'completed series is not something to continue');
  assert.equal(page.elements.continue.findAll('h2').length, 0, 'no heading when the list is empty');
});

test('Continue watching is absent for a reader with no progress', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();
  assert.equal(page.elements.continue.children.length, 0);
});

test('clicking a Continue-watching series opens it in the results', async () => {
  const page = loadPage({ fetchResult: { body: catalog }, seedWatched: ['c1'] });
  await page.settle();

  const title = page.elements.continue.findAll('button').find((b) => b.className === 'cw-title');
  title.dispatch('click');

  assert.equal(page.elements.q.value, 'Manimanjari (Kannada)');
  assert.equal(page.elements.results.children.length, 1, 'the series is now shown in results');
  assert.equal(page.elements.continue.children.length, 0, 'the home section clears once searching');
});

test('Continue watching clears when a search is run', async () => {
  const page = loadPage({ fetchResult: { body: catalog }, seedWatched: ['c1'] });
  await page.settle();
  assert.ok(page.elements.continue.children.length > 0);

  page.elements.q.value = 'satyatma';
  page.elements.q.dispatch('input');
  assert.equal(page.elements.continue.children.length, 0);
});

// --- type-ahead autocomplete -----------------------------------------------

test('typing opens the autocomplete listbox with matching series', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();

  page.elements.q.value = 'satya';
  page.elements.q.dispatch('input');

  const listbox = page.elements['q-listbox'];
  assert.equal(listbox.hidden, false, 'listbox opens while typing');
  assert.equal(page.elements.q.getAttribute('aria-expanded'), 'true');
  const options = listbox.children;
  assert.equal(options.length, 1);
  assert.equal(options[0].getAttribute('role'), 'option');
  assert.match(options[0].textContent, /Satyatma Sandhya/);
  // Count sums the Kannada (2) + English (1) tracks.
  assert.match(options[0].textContent, /3 videos/);
});

test('autocomplete stays closed for a query that matches no series name', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();

  page.elements.q.value = 'zzzzz';
  page.elements.q.dispatch('input');

  assert.equal(page.elements['q-listbox'].hidden, true);
  assert.equal(page.elements.q.getAttribute('aria-expanded'), 'false');
});

test('choosing an autocomplete option fills the box, searches, and closes the list', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();

  page.elements.q.value = 'mani';
  page.elements.q.dispatch('input');
  const option = page.elements['q-listbox'].children[0];
  assert.match(option.textContent, /Manimanjari/);

  // mousedown is what selects (it fires before the input would blur).
  option.dispatch('mousedown');

  assert.equal(page.elements.q.value, 'Manimanjari (Kannada)');
  assert.ok(page.elements.q.focused);
  assert.equal(page.elements['q-listbox'].hidden, true, 'list closes after a choice');
  assert.match(page.elements.status.textContent, /1 sequence\(s\) found, 3 video\(s\) total/);
  assert.equal(page.elements.results.children.length, 1);
});

test('ArrowDown highlights an option and sets aria-activedescendant', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();

  page.elements.q.value = 's'; // matches both Satyatma Sandhya and Manimanjari? only names with "s"
  page.elements.q.dispatch('input');
  const listbox = page.elements['q-listbox'];
  assert.ok(listbox.children.length >= 1);

  page.elements.q.dispatch('keydown', { key: 'ArrowDown' });
  assert.ok(listbox.children[0].classList.contains('active'), 'first option is highlighted');
  assert.equal(listbox.children[0].getAttribute('aria-selected'), 'true');
  assert.equal(page.elements.q.getAttribute('aria-activedescendant'), listbox.children[0].id);
});

test('Enter on a highlighted option selects it', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();

  page.elements.q.value = 'mani';
  page.elements.q.dispatch('input');
  page.elements.q.dispatch('keydown', { key: 'ArrowDown' });
  page.elements.q.dispatch('keydown', { key: 'Enter' });

  assert.equal(page.elements.q.value, 'Manimanjari (Kannada)');
  assert.equal(page.elements['q-listbox'].hidden, true);
});

test('Escape closes the listbox without changing the query', async () => {
  const page = loadPage({ fetchResult: { body: catalog } });
  await page.settle();

  page.elements.q.value = 'satya';
  page.elements.q.dispatch('input');
  assert.equal(page.elements['q-listbox'].hidden, false);

  page.elements.q.dispatch('keydown', { key: 'Escape' });
  assert.equal(page.elements['q-listbox'].hidden, true);
  assert.equal(page.elements.q.value, 'satya', 'Escape leaves what was typed');
  assert.equal(page.elements.q.getAttribute('aria-expanded'), 'false');
});
