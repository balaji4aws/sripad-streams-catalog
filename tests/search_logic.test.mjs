/**
 * Tests for search.js, the matching logic behind the search page.
 *
 * Run with:  node --test tests/*.test.mjs
 *
 * These use Node's built-in test runner and assert module, so like the Python
 * tests they need nothing installed. They exercise the real search.js the page
 * loads, and the second half runs it against the committed sequences.json so a
 * change to the catalog that breaks a real search is caught here.
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { tokenize, isNumeric, wordHit, wordMatchLevel, SKEL, crossScriptHit, searchGroups, suggestGroups, fuzzySubstringDistance, seriesLinksText, suggestCompletions, highlightSegments, watchProgress, nextTheme, effectiveTheme, sessionQueryString, seriesTime, formatMinutes, continueWatching, availableLanguages, applyFilterSort, playAllUrl, topicTotals, levenshtein, isFuzzyEligible, fuzzyThreshold } =
  require(join(repoRoot, 'search.js'));

/** Collapse highlightSegments output to a readable "[matched] plain" string. */
function marked(text, query) {
  return highlightSegments(text, query)
    .map((s) => (s.matched ? '[' + s.text + ']' : s.text)).join('');
}

/** A minimal sequence, so each test only states what it cares about. */
function sequence(label, category, words, count = 1) {
  return { label, category, count, search_words: words.slice().sort() };
}

test('tokenize splits on punctuation and lowercases', () => {
  // Fold-neutral words here so this stays a pure split/lowercase test.
  assert.deepEqual(tokenize('Manimanjari-ONLINE kannada, Day2!'),
    ['manimanjari', 'online', 'kannada', 'day2']);
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize('   '), []);
});

test('tokenize folds Latin diacritics but leaves Devanagari intact', () => {
  // An academic transliteration reduces to the plain-ASCII key the titles use.
  // Both folds apply: diacritics are stripped AND aspirates lose their h
  // (gh->g, bh->b), so "Rāghavendra" / "bhāgavata" key as "ragavendra" /
  // "bagavata" — the same key those plain-ASCII titles produce.
  assert.deepEqual(tokenize('Rāghavendra Śrīpāda bhāgavata'),
    ['ragavendra', 'sripada', 'bagavata']);
  // Devanagari combining signs are U+0900+, outside the stripped range, so a
  // section name keeps its matras and stays one word.
  assert.deepEqual(tokenize('अध्यात्मप्रकरण'), ['अध्यात्मप्रकरण']);
});

test('tokenize folds Indic romanisation variants (w/v, doubled vowels)', () => {
  // w and v are interchangeable in these transliterations.
  assert.deepEqual(tokenize('Sumadhwavijaya'), tokenize('Sumadhvavijaya'));
  // A doubled vowel marks a length written either way.
  assert.deepEqual(tokenize('raama siita'), ['rama', 'sita']);
  // A doubled CONSONANT is left alone, so "kannada" is not mangled.
  assert.deepEqual(tokenize('kannada'), ['kannada']);
});

test('results rank exact matches above fuzzy matches, regardless of views', () => {
  const groups = [
    { label: 'Popular (fuzzy only)', category: 'a', count: 1, total_views: 100000, search_words: ['pranayama'] },
    { label: 'Small (exact)', category: 'b', count: 1, total_views: 5, search_words: ['parayana'] },
  ];
  assert.deepEqual(searchGroups(groups, 'parayana').map((g) => g.label),
    ['Small (exact)', 'Popular (fuzzy only)']);
});

test('within the same match tier, higher views rank first', () => {
  const groups = [
    { label: 'Low', category: 'a', count: 1, total_views: 10, search_words: ['sandhya'] },
    { label: 'High', category: 'b', count: 1, total_views: 999, search_words: ['sandhya'] },
  ];
  assert.deepEqual(searchGroups(groups, 'sandhya').map((g) => g.label), ['High', 'Low']);
});

test('isNumeric accepts only digits', () => {
  assert.equal(isNumeric('28'), true);
  assert.equal(isNumeric('28a'), false);
  assert.equal(isNumeric(''), false);
});

test('a longer query word matches a shorter word in the sequence', () => {
  // A search for the full "sandhyavandana" must find titles that only say
  // "sandhya".
  assert.equal(wordHit('sandhyavandana', ['sandhya', 'kannada']), true);
});

test('a shorter query word matches a longer word in the sequence', () => {
  // "kannada" must match a title that ran it onto an adjacent word.
  assert.equal(wordHit('kannada', ['sandhyavandanakannada']), true);
});

test('numbers must match exactly, never as part of a longer number', () => {
  assert.equal(wordHit('28', ['28', 'moorthi']), true);
  // The bug this guards: "2026" is a year in nearly every title, so a bare
  // "2" must not match it.
  assert.equal(wordHit('2', ['2026', 'sandhya']), false);
  assert.equal(wordHit('2', ['2', 'sandhya']), true);
});

test('very short words match exactly rather than being dropped', () => {
  // Returning false for every short word made any query containing one return
  // nothing at all, because matching is an AND across words.
  assert.equal(wordHit('om', ['om', 'stotra']), true);
  assert.equal(wordHit('om', ['omkara', 'stotra']), false);
});

test('one and two letter words in the sequence are not used as substrings', () => {
  // A two-letter fragment is inside a huge share of words, so it must not
  // make a whole sequence match.
  assert.equal(wordHit('sandhyavandana', ['sa', 'nd']), false);
  // Three letters and up are used, which is deliberate: matching is loose in
  // both directions so that partial and run-together spellings still work.
  assert.equal(wordHit('sandhyavandana', ['sandhya']), true);
});

test('levenshtein computes standard edit distance', () => {
  assert.equal(levenshtein('kitten', 'sitting'), 3);
  assert.equal(levenshtein('', 'abc'), 3);
  assert.equal(levenshtein('abc', 'abc'), 0);
});

test('isFuzzyEligible accepts only plain a-z words', () => {
  assert.equal(isFuzzyEligible('mangala'), true);
  assert.equal(isFuzzyEligible('2026'), false);
  assert.equal(isFuzzyEligible('day2'), false);
  assert.equal(isFuzzyEligible('\u0938\u0902\u0927\u094d\u092f\u093e'), false); // Devanagari "sandhya"
});

test('fuzzyThreshold is disabled under 5 letters, 1 at 5-6, 2 at 7-8, 3 at 9+', () => {
  assert.equal(fuzzyThreshold(4), -1);
  assert.equal(fuzzyThreshold(5), 1);
  assert.equal(fuzzyThreshold(6), 1);
  assert.equal(fuzzyThreshold(7), 2);
  assert.equal(fuzzyThreshold(8), 2);
  assert.equal(fuzzyThreshold(9), 3);
});

test('wordHit fuzzy fallback catches real misspellings from this catalog', () => {
  // These pairs are pulled from output/sequences.json (see
  // .agents/tasks/fuzzy-search-design.md section 1). None of them are
  // substrings of each other, so before the fuzzy fallback existed wordHit
  // returned false for every one of these - confirmed against the
  // substring-only logic that is still the first branch of wordHit.
  assert.equal(wordHit('managala', ['mangala']), true);
  assert.equal(wordHit('moorthi', ['moorti']), true);
  assert.equal(wordHit('navabrindavana', ['navavrindavana']), true);
  assert.equal(wordHit('sumadhawavijaya', ['sumadhwavijaya']), true);
  assert.equal(wordHit('charitra', ['charitre']), true);
});

test('wordHit fuzzy fallback catches a missing syllable in a long word', () => {
  // "bhagwat" vs "bhagavata" - distance 3, only reachable because the threshold is now
  // read from the longer word's length (9), not the query word's own length (7).
  assert.equal(wordHit('bhagwat', ['bhagavata']), true);
});

test('the new 9+/3-edit band necessarily admits both the wanted and unwanted pairs at this length/distance', () => {
  // bhagwat/bhagavata (the pair this band exists for) and vighnesha/ganesha (an accepted
  // tradeoff - see DESIGN.md section 4.4) are both distance 3 at max length 9: numerically
  // identical inputs to fuzzyThreshold. Any threshold that is purely a function of length
  // necessarily treats them the same way. This test exists so that guarantee stays visible
  // and intentional, not an unreviewed side effect.
  assert.equal(levenshtein('bhagwat', 'bhagavata'), 3);
  assert.equal(levenshtein('vighnesha', 'ganesha'), 3);
  assert.equal(fuzzyThreshold(Math.max('bhagwat'.length, 'bhagavata'.length)), 3);
  assert.equal(fuzzyThreshold(Math.max('vighnesha'.length, 'ganesha'.length)), 3);
  assert.equal(wordHit('bhagwat', ['bhagavata']), true);
  assert.equal(wordHit('vighnesha', ['ganesha']), true); // accepted tradeoff, not a bug
});

test('a long query word does not match on a short common root alone', () => {
  // "sri" is a real 3-letter word in this catalog's own titles, but it must not make
  // "sripadraja" (meant as a misspelling of "sripadaraja") match every sequence that happens
  // to use "sri" anywhere - it covers only 30% of the query word's length.
  assert.equal(wordHit('sripadraja', ['sri']), false);
  // The real match still works, through the fuzzy fallback, not the substring check.
  assert.equal(wordHit('sripadraja', ['sripadaraja']), true);
});

test('the substring coverage floor does not affect a short query matching loosely', () => {
  // These must stay exactly as loose as before: a short, specific query matching inside a
  // longer or run-together title word is unaffected by the new floor, which only applies to
  // the opposite direction (a short sequence word found inside a long query word).
  assert.equal(wordHit('sandhyavandana', ['sandhya', 'kannada']), true);
  assert.equal(wordHit('kannada', ['sandhyavandanakannada']), true);
  assert.equal(wordHit('mangala', ['mangalashtaka']), true);
});

test('wordHit fuzzy fallback never applies to numbers', () => {
  // A pure number must still require an exact match - fuzzy must not let
  // "2" match part of "2026", nor "3" match "2".
  assert.equal(wordHit('2', ['2026', 'sandhya']), false);
  assert.equal(wordHit('3', ['2', 'sandhya']), false);
  assert.equal(wordHit('2', ['2', 'sandhya']), true);
});

test('wordHit fuzzy fallback never applies to one or two letter words', () => {
  assert.equal(wordHit('om', ['am', 'stotra']), false);
  assert.equal(wordHit('sa', ['sa', 'nd']), true);
});

test('wordHit fuzzy fallback does not turn unrelated short words into matches', () => {
  // These pairs sit close in edit distance but are different words, not
  // misspellings of each other. A threshold loose enough to match these
  // would stop search from narrowing anything down - the same failure mode
  // 1-2 letter substrings had before they were excluded.
  assert.equal(wordHit('artha', ['karta']), false);
  assert.equal(wordHit('artha', ['katha']), false);
  assert.equal(wordHit('karta', ['sarga']), false);
  assert.equal(wordHit('sandhi', ['sandya']), false);
  assert.equal(wordHit('naham', ['sayam']), false);
});

test('a word matches the same word written in another script', () => {
  const devanagariSandhya = '\u0938\u0902\u0927\u094d\u092f\u093e';
  // Edit distance stays Latin-only; across scripts the phonetic key decides.
  assert.equal(wordHit(devanagariSandhya, ['sandhya']), true);
  assert.equal(wordMatchLevel(devanagariSandhya, ['sandhya']), 1);  // ranked like a fuzzy hit
  assert.equal(wordHit('sandhyavandana', ['संध्यावंदन']), true);
  // A Latin word needs a 4+ letter key to reach an Indic word ("sandhya" is "sty").
  assert.equal(wordHit('sandhya', [devanagariSandhya]), false);
});

test('Kannada, Telugu, Tamil, Hindi and English spellings of a name share one key', () => {
  const groups = [
    ['sandhyavandane', 'ಸಂಧ್ಯಾವಂದನೆ', 'సంధ్యావందనె', 'சந்தியாவந்தனை', 'संध्यावंदने'],
    ['raghavendra', 'ರಾಘವೇಂದ್ರ', 'రాఘవేంద్ర', 'ராகவேந்திர', 'राघवेंद्र'],
    ['krishna', 'ಕೃಷ್ಣ', 'కృష్ణ', 'கிருஷ்ண', 'कृष्ण'],
    ['madhwa', 'ಮಧ್ವ', 'మధ్వ', 'மத்வ', 'मध्व'],
    ['srinivasa', 'ಶ್ರೀನಿವಾಸ', 'శ్రీనివాస', 'ஸ்ரீநிவாஸ', 'श्रीनिवास'],
  ];
  for (const g of groups) {
    for (const w of g) assert.equal(SKEL(w), SKEL(g[0]), w + ' vs ' + g[0]);
  }
});

test('an Indic query finds an English-titled series, and short keys must start a word', () => {
  const groups = [
    sequence('Sandhyavandana (Kannada)', 'Sandhyavandana', ['sandhyavandana', 'kannada']),
    sequence('Dharma (Kannada)', 'Dharma', ['dharma', 'kannada'])
  ];
  for (const q of ['ಸಂಧ್ಯಾವಂದನ', 'సంధ్యావందన', 'சந்தியாவந்தன', 'संध्यावंदन']) {
    assert.deepEqual(searchGroups(groups, q).map((g) => g.category), ['Sandhyavandana'], q);
  }
  assert.deepEqual(searchGroups(groups, 'ರಾಮ').map((g) => g.category), []);   // "rm" must not hit "dharma"
});

test('English-to-English matching is unchanged by the cross-script key', () => {
  assert.equal(crossScriptHit('panchanga', ['bhagavata', 'saroddhara']), false);
  assert.equal(crossScriptHit('xyzzy', ['kasi']), false);
});

test('wordHit still prefers an exact substring hit over the fuzzy fallback', () => {
  // "mangala" is a verbatim substring of "mangalashtaka", so that must win
  // before fuzzy is ever considered, same as today.
  assert.equal(wordHit('mangala', ['mangalashtaka']), true);
});

test('searchGroups requires every query word to match', () => {
  const groups = [
    sequence('Satyatma Sandhya (Kannada)', 'Satyatma Sandhya', ['satyatma', 'sandhya', 'kannada']),
    sequence('Satyatma Sandhya (English)', 'Satyatma Sandhya', ['satyatma', 'sandhya', 'english']),
    sequence('Manimanjari (Kannada)', 'Manimanjari', ['manimanjari', 'kannada'])
  ];
  assert.deepEqual(searchGroups(groups, 'sandhya kannada').map((g) => g.label),
    ['Satyatma Sandhya (Kannada)']);
  assert.equal(searchGroups(groups, 'kannada').length, 2);
  assert.equal(searchGroups(groups, 'sandhya kannada english').length, 0);
});

test('an empty query matches nothing rather than everything', () => {
  const groups = [sequence('A', 'A', ['alpha'])];
  assert.deepEqual(searchGroups(groups, ''), []);
  assert.deepEqual(searchGroups(groups, '   '), []);
  assert.deepEqual(searchGroups(groups, '!!!'), []);
});

test('topicTotals sums a category across its languages, largest first', () => {
  const groups = [
    sequence('Satyatma Sandhya (Kannada)', 'Satyatma Sandhya', ['a'], 13),
    sequence('Satyatma Sandhya (English)', 'Satyatma Sandhya', ['a'], 11),
    sequence('Manimanjari (Kannada)', 'Manimanjari', ['b'], 38)
  ];
  assert.deepEqual(topicTotals(groups), [
    { category: 'Manimanjari', count: 38 },
    { category: 'Satyatma Sandhya', count: 24 }
  ]);
});

test('topicTotals breaks ties on the category name, so order is stable', () => {
  const groups = [sequence('Z', 'Zebra', ['z'], 2), sequence('A', 'Alpha', ['a'], 2)];
  assert.deepEqual(topicTotals(groups).map((t) => t.category), ['Alpha', 'Zebra']);
});

// --- Feature 1: ranking multi-sequence results by total views --------------

/** A fixture sequence carrying a `total_views` field, so order is easy to control. */
function sequenceWithViews(label, category, words, totalViews) {
  return { label, category, count: 1, total_views: totalViews, search_words: words.slice().sort() };
}

test('matching sequences come back sorted by total_views, descending', () => {
  const groups = [
    sequenceWithViews('Low', 'Sandhya', ['sandhya'], 10),
    sequenceWithViews('High', 'Sandhya', ['sandhya'], 1000),
    sequenceWithViews('Mid', 'Sandhya', ['sandhya'], 100)
  ];
  assert.deepEqual(searchGroups(groups, 'sandhya').map((g) => g.label), ['High', 'Mid', 'Low']);
});

test('a tie in total_views preserves the input (filter) order', () => {
  const groups = [
    sequenceWithViews('First', 'Sandhya', ['sandhya'], 50),
    sequenceWithViews('Second', 'Sandhya', ['sandhya'], 50)
  ];
  assert.deepEqual(searchGroups(groups, 'sandhya').map((g) => g.label), ['First', 'Second']);
});

test('a single-match query is unaffected by the views sort', () => {
  // Sorting a one-element array is a no-op: this is a direct requirement from
  // the maintainer ("must not change single-result search behaviour"), kept
  // here as its own named test rather than only implied by the others.
  // "topic" is a fold-neutral word (no w, aspirate or doubled vowel), so the
  // hand-built index word and the query canonicalise to the same thing.
  const groups = [sequenceWithViews('Only', 'Alpha', ['topic'], 7)];
  assert.deepEqual(searchGroups(groups, 'topic').map((g) => g.label), ['Only']);
});

test('the AND-across-words filter still excludes a non-match regardless of its total_views', () => {
  // Guards against a future refactor letting a high view count leak a
  // non-match through sorting: the filter and the sort are separate steps,
  // and this proves the sort never substitutes for the filter.
  const groups = [
    sequenceWithViews('Huge but unrelated', 'Other', ['other'], 1000000),
    sequenceWithViews('Small but matching', 'Sandhya', ['sandhya', 'kannada'], 1)
  ];
  assert.deepEqual(searchGroups(groups, 'sandhya kannada').map((g) => g.label), ['Small but matching']);
});

test('a missing total_views field is treated as zero, not a crash', () => {
  const groups = [
    { label: 'No field', category: 'A', count: 1, search_words: ['a'] },
    sequenceWithViews('Has views', 'A', ['a'], 5)
  ];
  assert.deepEqual(searchGroups(groups, 'a').map((g) => g.label), ['Has views', 'No field']);
});

// --- "did you mean?" suggestions (suggestGroups) ----------------------------

test('fuzzySubstringDistance finds a short fragment inside a longer word', () => {
  // A correctly spelled fragment sits at distance 0 inside a longer word...
  assert.equal(fuzzySubstringDistance('vendra', 'sriragavendra'), 0);
  // ...and a one-letter typo of it is 1 edit over the query length.
  assert.equal(fuzzySubstringDistance('vendro', 'sriragavendra'), 1 / 6);
  // When the query is the longer side there is no window to slide, so it is a
  // plain whole-word distance (one insertion here).
  assert.equal(fuzzySubstringDistance('vendraa', 'vendra'), 1 / 7);
});

test('suggestGroups offers the nearest series for a zero-result typo', () => {
  const groups = [
    sequence('Raghavendra', 'SriRaghavendra Swami', ['sriragavendra', 'swami']),
    sequence('Manimanjari', 'Manimanjari', ['manimanjari', 'kannada'])
  ];
  // "raghvendra" matches nothing exactly/fuzzily above, but is a clear
  // misspelling of the Raghavendra series.
  assert.equal(searchGroups(groups, 'raghvendra').length, 0);
  assert.deepEqual(suggestGroups(groups, 'raghvendra').map((g) => g.category),
    ['SriRaghavendra Swami']);
});

test('suggestGroups stays silent for genuine nonsense', () => {
  const groups = [
    sequence('Raghavendra', 'SriRaghavendra Swami', ['sriragavendra', 'swami']),
    sequence('Manimanjari', 'Manimanjari', ['manimanjari', 'kannada'])
  ];
  assert.deepEqual(suggestGroups(groups, 'zzzqqq'), []);
  assert.deepEqual(suggestGroups(groups, 'asdfghjk'), []);
});

test('suggestGroups ignores query words too short to point anywhere', () => {
  const groups = [sequence('Raghavendra', 'SriRaghavendra Swami', ['sriragavendra'])];
  // "rag" is below SUGGEST_MIN_WORD_LENGTH, so it drives no suggestion.
  assert.deepEqual(suggestGroups(groups, 'rag'), []);
  assert.deepEqual(suggestGroups(groups, 'x'), []);
});

test('suggestGroups returns one entry per category, closest first', () => {
  const groups = [
    sequenceWithViews('Raghavendra EN', 'SriRaghavendra Swami', ['sriragavendra'], 10),
    sequenceWithViews('Raghavendra KN', 'SriRaghavendra Swami', ['sriragavendra'], 99),
    sequence('Manimanjari', 'Manimanjari', ['manimanjari'])
  ];
  const picked = suggestGroups(groups, 'raghvendra');
  // The category appears once (deduped), and the more-watched track wins the
  // tie within it.
  assert.deepEqual(picked.map((g) => g.category), ['SriRaghavendra Swami']);
  assert.equal(picked[0].label, 'Raghavendra KN');
});

test('suggestGroups requires EVERY query word to be close, not just one', () => {
  const groups = [sequence('Raghavendra', 'SriRaghavendra Swami', ['sriragavendra', 'swami'])];
  // "raghvendra" alone is close; pairing it with a word that matches nothing
  // in this group drops the group from the suggestions.
  assert.deepEqual(suggestGroups(groups, 'raghvendra qwertyuiop'), []);
});

// --- "copy all links" binge helper (seriesLinksText) ------------------------

test('seriesLinksText returns every URL in watch order, newline-separated', () => {
  const group = {
    label: 'X', category: 'X', count: 3, search_words: ['x'],
    videos: [
      { seq: 1, url: 'https://www.youtube.com/watch?v=aaa' },
      { seq: 2, url: 'https://www.youtube.com/watch?v=bbb' },
      { seq: 3, url: 'https://www.youtube.com/watch?v=ccc' }
    ]
  };
  assert.equal(seriesLinksText(group),
    'https://www.youtube.com/watch?v=aaa\n' +
    'https://www.youtube.com/watch?v=bbb\n' +
    'https://www.youtube.com/watch?v=ccc');
  // No trailing newline, so pasting adds no stray blank entry.
  assert.equal(seriesLinksText(group).endsWith('\n'), false);
});

test('seriesLinksText preserves the stored order rather than re-sorting', () => {
  // build_sequences.py owns the ordering; this copies it verbatim.
  const group = { count: 2, videos: [{ url: 'u2' }, { url: 'u1' }] };
  assert.equal(seriesLinksText(group), 'u2\nu1');
});

test('seriesLinksText skips a video with no URL instead of emitting a blank line', () => {
  const group = { count: 3, videos: [{ url: 'u1' }, { url: '' }, { url: 'u3' }] };
  assert.equal(seriesLinksText(group), 'u1\nu3');
});

test('seriesLinksText is empty (not a crash) for a group with no videos', () => {
  assert.equal(seriesLinksText({ count: 0 }), '');
  assert.equal(seriesLinksText({ count: 0, videos: [] }), '');
});

// --- watch progress (watchProgress) -----------------------------------------

const episodes = [
  { seq: 1, video_id: 'v1', title: 'Day 1' },
  { seq: 2, video_id: 'v2', title: 'Day 2' },
  { seq: 3, video_id: 'v3', title: 'Day 3' }
];

test('watchProgress counts watched and points at the first unwatched video', () => {
  const p = watchProgress(episodes, new Set(['v1', 'v2']));
  assert.equal(p.watched, 2);
  assert.equal(p.total, 3);
  assert.equal(p.nextUp.video_id, 'v3');
  assert.equal(p.complete, false);
});

test('watchProgress next-up is the FIRST unwatched, even when watched out of order', () => {
  // v1 and v3 watched, v2 not: next up is v2, not v4-or-end.
  const p = watchProgress(episodes, new Set(['v1', 'v3']));
  assert.equal(p.watched, 2);
  assert.equal(p.nextUp.video_id, 'v2');
  assert.equal(p.complete, false);
});

test('watchProgress with nothing watched points at the very first video', () => {
  const p = watchProgress(episodes, new Set());
  assert.equal(p.watched, 0);
  assert.equal(p.nextUp.video_id, 'v1');
  assert.equal(p.complete, false);
});

test('watchProgress is complete with no next-up once every video is watched', () => {
  const p = watchProgress(episodes, new Set(['v1', 'v2', 'v3']));
  assert.equal(p.watched, 3);
  assert.equal(p.nextUp, null);
  assert.equal(p.complete, true);
});

test('watchProgress handles an empty series without crashing', () => {
  const p = watchProgress([], new Set(['v1']));
  assert.deepEqual(p, { watched: 0, total: 0, nextUp: null, complete: false });
  const q = watchProgress(undefined, new Set());
  assert.equal(q.total, 0);
});

// --- theme toggle (nextTheme / effectiveTheme) ------------------------------

test('nextTheme cycles Auto -> Light -> Dark -> Auto', () => {
  assert.equal(nextTheme('auto'), 'light');
  assert.equal(nextTheme('light'), 'dark');
  assert.equal(nextTheme('dark'), 'auto');
  // An unrecognised value (indexOf -1) resolves to the first entry, 'auto'.
  assert.equal(nextTheme('nonsense'), 'auto');
});

test('effectiveTheme: explicit wins, auto follows the OS', () => {
  assert.equal(effectiveTheme('light', true), 'light');
  assert.equal(effectiveTheme('dark', false), 'dark');
  assert.equal(effectiveTheme('auto', true), 'dark');
  assert.equal(effectiveTheme('auto', false), 'light');
  // Anything unknown is treated as auto.
  assert.equal(effectiveTheme('', true), 'dark');
});

// --- session deep link (sessionQueryString) ---------------------------------

test('sessionQueryString builds a series+session deep link that round-trips', () => {
  const qs = sessionQueryString('Bhagavata Saroddhara (Kannada)', 11);
  const p = new URLSearchParams(qs);
  assert.equal(p.get('series'), 'Bhagavata Saroddhara (Kannada)');
  assert.equal(p.get('session'), '11');
});

test('sessionQueryString omits session when there is none (plain series link)', () => {
  assert.equal(new URLSearchParams(sessionQueryString('X', '')).has('session'), false);
  assert.equal(new URLSearchParams(sessionQueryString('X', null)).has('session'), false);
  assert.equal(new URLSearchParams(sessionQueryString('X', 3)).get('series'), 'X');
});

// --- series running time (seriesTime / formatMinutes) -----------------------

test('seriesTime sums total, watched and remaining minutes', () => {
  const videos = [
    { video_id: 'a', duration_min: 30 },
    { video_id: 'b', duration_min: 45 },
    { video_id: 'c', duration_min: 15 }
  ];
  const t = seriesTime(videos, new Set(['a', 'b']));
  assert.equal(t.totalMin, 90);
  assert.equal(t.watchedMin, 75);
  assert.equal(t.remainingMin, 15);
});

test('seriesTime treats a missing or non-numeric duration as zero', () => {
  const videos = [{ video_id: 'a' }, { video_id: 'b', duration_min: 'oops' }, { video_id: 'c', duration_min: 20 }];
  const t = seriesTime(videos, new Set());
  assert.equal(t.totalMin, 20);
  assert.equal(t.remainingMin, 20);
});

test('formatMinutes reads minutes under an hour, hours above', () => {
  assert.equal(formatMinutes(45), '45 min');
  assert.equal(formatMinutes(59), '59 min');
  assert.equal(formatMinutes(60), '1 h');
  assert.equal(formatMinutes(90), '1.5 h');
  assert.equal(formatMinutes(468), '7.8 h');  // one decimal under ten hours
  assert.equal(formatMinutes(5600), '93 h');  // whole hours beyond ten
  assert.equal(formatMinutes(0), '0 min');
  assert.equal(formatMinutes(-5), '0 min');
});

// --- language filter + sort (availableLanguages / applyFilterSort) ----------

function langGroup(label, language, views, durations) {
  return {
    label: label, category: label, language: language, count: durations.length, total_views: views,
    search_words: [label.toLowerCase()],
    videos: durations.map((d, i) => ({ video_id: label + i, duration_min: d }))
  };
}

test('availableLanguages lists distinct languages in first-seen order', () => {
  const groups = [langGroup('A', 'kannada', 1, [1]), langGroup('B', 'english', 1, [1]), langGroup('C', 'kannada', 1, [1])];
  assert.deepEqual(availableLanguages(groups), ['kannada', 'english']);
});

test('applyFilterSort language filter keeps only that language', () => {
  const groups = [langGroup('A', 'kannada', 5, [1]), langGroup('B', 'english', 9, [1])];
  assert.deepEqual(applyFilterSort(groups, { language: 'english' }).map((g) => g.label), ['B']);
  assert.deepEqual(applyFilterSort(groups, { language: 'all' }).map((g) => g.label), ['A', 'B']);
});

test('applyFilterSort relevance keeps the input order; other sorts reorder a copy', () => {
  const groups = [
    langGroup('Alpha', 'kannada', 10, [30]),       // views 10, 30 min
    langGroup('Beta', 'kannada', 99, [10, 10]),    // views 99, 20 min
    langGroup('Gamma', 'kannada', 50, [60, 60])    // views 50, 120 min
  ];
  assert.deepEqual(applyFilterSort(groups, { sort: 'relevance' }).map((g) => g.label), ['Alpha', 'Beta', 'Gamma']);
  assert.deepEqual(applyFilterSort(groups, { sort: 'views' }).map((g) => g.label), ['Beta', 'Gamma', 'Alpha']);
  assert.deepEqual(applyFilterSort(groups, { sort: 'duration' }).map((g) => g.label), ['Gamma', 'Alpha', 'Beta']);
  assert.deepEqual(applyFilterSort(groups, { sort: 'az' }).map((g) => g.label), ['Alpha', 'Beta', 'Gamma']);
  // The original array is not mutated.
  assert.deepEqual(groups.map((g) => g.label), ['Alpha', 'Beta', 'Gamma']);
});

// --- YouTube "play all" link (playAllUrl) -----------------------------------

test('playAllUrl builds a watch_videos URL from the video ids, in order', () => {
  const videos = [{ video_id: 'aaa' }, { video_id: 'bbb' }, { video_id: 'ccc' }];
  const r = playAllUrl(videos);
  assert.equal(r.url, 'https://www.youtube.com/watch_videos?video_ids=aaa,bbb,ccc');
  assert.equal(r.count, 3);
  assert.equal(r.truncated, false);
});

test('playAllUrl caps at the limit and flags truncation (honest "first N")', () => {
  const videos = Array.from({ length: 70 }, (_, i) => ({ video_id: 'v' + i }));
  const r = playAllUrl(videos, 50);
  assert.equal(r.count, 50);
  assert.equal(r.truncated, true);
  assert.equal(r.url.split(',').length, 50);
});

test('playAllUrl is empty for a series with no ids', () => {
  assert.deepEqual(playAllUrl([]), { url: '', count: 0, truncated: false });
});

// --- "continue watching" (continueWatching) ---------------------------------

function seriesGroup(label, ids) {
  return {
    label: label, category: label, count: ids.length, search_words: [label.toLowerCase()],
    videos: ids.map((id, i) => ({ seq: i + 1, total: ids.length, video_id: id, title: label + ' Day' + (i + 1), url: 'u-' + id }))
  };
}

test('continueWatching lists only part-way series, with next-up', () => {
  const groups = [
    seriesGroup('Alpha', ['a1', 'a2', 'a3']),  // 1 of 3 watched -> in progress
    seriesGroup('Beta', ['b1', 'b2']),          // fully watched -> excluded
    seriesGroup('Gamma', ['g1', 'g2'])          // untouched -> excluded
  ];
  const items = continueWatching(groups, ['a1', 'b1', 'b2']);
  assert.equal(items.length, 1);
  assert.equal(items[0].group.label, 'Alpha');
  assert.equal(items[0].watched, 1);
  assert.equal(items[0].total, 3);
  assert.equal(items[0].nextUp.video_id, 'a2');
});

test('continueWatching orders by most recent activity (watched-array order)', () => {
  const groups = [
    seriesGroup('Alpha', ['a1', 'a2', 'a3']),
    seriesGroup('Beta', ['b1', 'b2', 'b3'])
  ];
  // Beta's box was ticked last, so Beta comes first.
  const items = continueWatching(groups, ['a1', 'a2', 'b1']);
  assert.deepEqual(items.map((i) => i.group.label), ['Beta', 'Alpha']);
  // Tick Alpha again (most recent) and it floats to the top.
  const items2 = continueWatching(groups, ['b1', 'a1', 'a2']);
  assert.deepEqual(items2.map((i) => i.group.label), ['Alpha', 'Beta']);
});

test('continueWatching is empty when nothing is in progress', () => {
  const groups = [seriesGroup('Alpha', ['a1', 'a2'])];
  assert.deepEqual(continueWatching(groups, []), []);
  assert.deepEqual(continueWatching(groups, ['a1', 'a2']), []); // complete, not "in progress"
});

// --- match highlighting (highlightSegments) ---------------------------------

test('highlightSegments marks an exact word match and leaves the rest alone', () => {
  assert.equal(marked('Manimanjari Kannada Day2', 'kannada'), 'Manimanjari [Kannada] Day2');
});

test('highlightSegments marks every matched word of a multi-word query', () => {
  assert.equal(marked('Manimanjari Kannada Day2', 'manimanjari kannada'),
    '[Manimanjari] [Kannada] Day2');
});

test('highlightSegments marks a transliteration/folded match, not a literal substring', () => {
  // "sandyavandana" is not a substring of "Sandhyavandana" (dh vs d), yet the
  // folded forms match, so the original word is still marked.
  assert.equal(marked('Sandhyavandana Shala', 'sandyavandana'), '[Sandhyavandana] Shala');
  // Doubled vowel: "pooja" folds to match "Pooja".
  assert.equal(marked('Deva Pooja Kannada', 'pooja'), 'Deva [Pooja] Kannada');
});

test('highlightSegments marks a fuzzy (misspelled) match, showing why it matched', () => {
  assert.equal(marked('Bhagavata Saroddhara', 'bhagwat'), '[Bhagavata] Saroddhara');
});

test('highlightSegments marks nothing when no word matches', () => {
  assert.equal(marked('Narasimha Stuti', 'krishna'), 'Narasimha Stuti');
});

test('highlightSegments returns the whole string unmarked for a blank query', () => {
  assert.deepEqual(highlightSegments('Manimanjari Kannada', ''), [{ text: 'Manimanjari Kannada', matched: false }]);
  assert.deepEqual(highlightSegments('', 'kannada'), [{ text: '', matched: false }]);
});

test('highlightSegments preserves punctuation, case and spacing exactly', () => {
  const text = 'Day 1- Bhagavata Saroddhara - 8th April 2023 - Shloka 1';
  const segments = highlightSegments(text, 'bhagwat');
  assert.equal(segments.map((s) => s.text).join(''), text, 'segments rejoin to the exact input');
  assert.equal(marked(text, 'bhagwat'),
    'Day 1- [Bhagavata] Saroddhara - 8th April 2023 - Shloka 1');
});

test('highlightSegments does not mark a bare number unless the number was typed', () => {
  // A substring/fuzzy rule never applies to numbers, matching the real matcher.
  assert.equal(marked('Shloka 2023', 'bhagwat'), 'Shloka 2023');
  assert.equal(marked('Shloka 2023', '2023'), 'Shloka [2023]');
});

// --- type-ahead completions (suggestCompletions) ----------------------------

test('suggestCompletions returns empty for a blank query', () => {
  const groups = [sequence('A', 'Alpha', ['a'])];
  assert.deepEqual(suggestCompletions(groups, ''), []);
  assert.deepEqual(suggestCompletions(groups, '   '), []);
});

test('suggestCompletions completes a series name by prefix', () => {
  const groups = [
    sequence('K', 'Manimanjari', ['manimanjari'], 5),
    sequence('R', 'SriRaghavendra Swami', ['raghavendra'], 2)
  ];
  assert.deepEqual(suggestCompletions(groups, 'mani'), [{ category: 'Manimanjari', count: 5 }]);
});

test('suggestCompletions folds transliteration and diacritics like the matcher', () => {
  const groups = [sequence('R', 'SriRaghavendra Swami', ['raghavendra'], 2)];
  // gh->g folding: "ragav" sits inside the folded "sriragavendra".
  assert.deepEqual(suggestCompletions(groups, 'ragav').map((c) => c.category),
    ['SriRaghavendra Swami']);
});

test('suggestCompletions sums a category across its language groups', () => {
  const groups = [
    sequenceWithViews('EN', 'Satyatma Sandhya', ['satyatma'], 1),
    sequenceWithViews('KN', 'Satyatma Sandhya', ['satyatma'], 1)
  ];
  groups[0].count = 10; groups[1].count = 29;
  assert.deepEqual(suggestCompletions(groups, 'satya'), [{ category: 'Satyatma Sandhya', count: 39 }]);
});

test('suggestCompletions ranks a prefix match above a mid-word match', () => {
  const groups = [
    sequence('A', 'Vighnesha Sandhi', ['x'], 15),      // "sand" is mid-word here
    sequence('B', 'Sandhyavandana Online', ['y'], 13)  // ...and a prefix here
  ];
  // The prefix match comes first even though it has fewer videos.
  assert.deepEqual(suggestCompletions(groups, 'sand').map((c) => c.category),
    ['Sandhyavandana Online', 'Vighnesha Sandhi']);
});

test('suggestCompletions requires every typed word to be present', () => {
  const groups = [sequence('A', 'Deva Pooja', ['x'], 3)];
  assert.deepEqual(suggestCompletions(groups, 'deva pooja').map((c) => c.category), ['Deva Pooja']);
  assert.deepEqual(suggestCompletions(groups, 'deva krishna'), []);
});

test('suggestCompletions honours the limit', () => {
  const groups = [];
  for (let i = 0; i < 12; i += 1) groups.push(sequence('L' + i, 'Series ' + i, ['x'], i + 1));
  assert.equal(suggestCompletions(groups, 'series').length, 8); // default COMPLETION_LIMIT
  assert.equal(suggestCompletions(groups, 'series', 3).length, 3);
});

// --- against the committed catalog ------------------------------------------

const sequencesPath = join(repoRoot, 'output', 'sequences.json');

test('real searches over the committed catalog', { skip: !existsSync(sequencesPath) }, async (t) => {
  const { groups } = JSON.parse(readFileSync(sequencesPath, 'utf8'));

  await t.test('the catalog is not empty', () => {
    assert.ok(groups.length > 0);
  });

  await t.test('a language search returns only that language', () => {
    const results = searchGroups(groups, 'sandhyavandana kannada');
    assert.ok(results.length > 0, 'expected at least one Kannada sandhyavandana sequence');
    for (const group of results) {
      assert.ok(!group.label.includes('(English)'), `unexpected English track: ${group.label}`);
      assert.ok(!group.label.includes('(Marathi)'), `unexpected Marathi track: ${group.label}`);
    }
  });

  await t.test('English and Kannada tracks of one series are separate results', () => {
    const english = searchGroups(groups, 'satyatma english');
    const kannada = searchGroups(groups, 'satyatma kannada');
    assert.ok(english.length > 0 && kannada.length > 0);
    const overlap = english.filter((g) => kannada.some((k) => k.label === g.label));
    assert.deepEqual(overlap, []);
  });

  await t.test('a bare "2" matches only sequences with a literal "2"', () => {
    const expected = groups.filter((g) => g.search_words.includes('2')).length;
    assert.equal(searchGroups(groups, '2').length, expected);
  });

  await t.test('nonsense returns nothing', () => {
    assert.deepEqual(searchGroups(groups, 'zzzqqq'), []);
  });

  await t.test('a diacritic query folds to match the plain-ASCII titles', () => {
    // The titles are plain ASCII; an IAST transliteration with macrons must
    // still land on the right series rather than returning nothing.
    const accented = searchGroups(groups, 'rāghavendra').map((g) => g.label);
    const plain = searchGroups(groups, 'raghavendra').map((g) => g.label);
    assert.deepEqual(accented, plain);
    assert.ok(accented.some((label) => /Raghavendra/.test(label)),
      `expected a Raghavendra series, got ${JSON.stringify(accented)}`);
  });

  await t.test('a misspelled query finds a real sequence via the fuzzy fallback', () => {
    // "Navabrindavana Mahima (NKHK) (Kannada)" only ever spells it
    // "navabrindavana" in its search words - no "navavrindavana" substring
    // to fall back on - so typing the "navavrindavana" misspelling only
    // resolves through the new fuzzy fallback, not the existing substring
    // check.
    const exact = searchGroups(groups, 'navabrindavana kannada');
    const misspelled = searchGroups(groups, 'navavrindavana kannada');
    assert.ok(exact.length > 0, 'expected the exact spelling to match something');
    assert.deepEqual(misspelled.map((g) => g.label), exact.map((g) => g.label));
  });

  await t.test('every topic total is covered by the sequences it sums', () => {
    const totals = topicTotals(groups);
    const summed = totals.reduce((sum, topic) => sum + topic.count, 0);
    const allVideos = groups.reduce((sum, group) => sum + group.count, 0);
    assert.equal(summed, allVideos);
  });

  await t.test('a real multi-sequence query returns results ranked by total_views', () => {
    // "sandhya" matches several real sequences in the committed catalogue. If
    // this ever drops to one match (or zero) as the catalogue changes, that
    // is itself worth noticing, so it is asserted rather than silently
    // skipped.
    const results = searchGroups(groups, 'sandhya');
    assert.ok(results.length > 1, 'expected more than one matching sequence for "sandhya"');
    // Results are ranked by match tier first (exact > substring > fuzzy), then
    // by views within a tier. Recompute each result's tier the same way
    // searchGroups does (one query word here, so the tier is its match level)
    // and assert the ordering is non-increasing by (tier, then views).
    const queryWord = tokenize('sandhya')[0];  // canonicalise the query the same way searchGroups does
    const keyed = results.map((g) => [wordMatchLevel(queryWord, g.search_words), g.total_views || 0]);
    for (let i = 1; i < keyed.length; i += 1) {
      const [tierPrev, viewsPrev] = keyed[i - 1];
      const [tierCur, viewsCur] = keyed[i];
      assert.ok(tierPrev > tierCur || (tierPrev === tierCur && viewsPrev >= viewsCur),
        `not ranked by (tier, then views): ${JSON.stringify(keyed)}`);
    }
  });

  // --- ISSUE 1 / ISSUE 2 fixes, verified against the real catalog ----------
  //
  // These pin down the three issues from docs/to_review.md's 2026-10-22 entry
  // ("Fuzzy search: real-user role-play found a false negative and two false
  // positives") by exact result set, not just "got something", against the
  // real committed output/sequences.json.

  await t.test('ISSUE 1 FIX: "bhagwat saroddara" finds the real Bhagavata Saroddhara series', () => {
    const results = searchGroups(groups, 'bhagwat saroddara');
    assert.deepEqual(results.map((g) => g.label), ['Bhagavata Saroddhara (Kannada)']);
  });

  await t.test('ISSUE 2a FIX: "sripadraja" finds only the real Sripadaraja sequences', () => {
    const results = searchGroups(groups, 'sripadraja').map((g) => g.label).sort();
    assert.deepEqual(results, [
      'Sripadaraja/Satyabhinava Teertha (Kannada)',
      'Sripadaraja/Satyabhinava Teertha (Marathi)'
    ]);
  });

  await t.test('ISSUE 2b ACCEPTED: "mangalastaka" still returns its broader root-sharing set', () => {
    // Not a regression target - this is the maintainer-accepted remaining behavior (see
    // DESIGN.md section 4.4 and docs/to_review.md). The assertion exists so a future change
    // to the substring or fuzzy rule that silently alters this count gets noticed and
    // re-reviewed, not so this count is treated as something to keep narrowing.
    const results = searchGroups(groups, 'mangalastaka');
    assert.equal(results.length, 12);
    assert.ok(results.some((g) => g.label === 'Mangalashtaka (Kannada, assumed)'));
  });

  await t.test('"vighnesha" returns only the Vighnesha Sandhi tracks (aspirate folding dropped the old Ganesha false positive)', () => {
    // Before aspirate folding, the fuzzy band also pulled in "Ganesha Stotra".
    // Folding keys "vighnesha" as "vignesa" and "ganesha" as "ganesa", which are
    // far enough apart that the fuzzy match no longer fires — so this now
    // returns only the two real Vighnesha Sandhi language tracks.
    const results = searchGroups(groups, 'vighnesha').map((g) => g.label).sort();
    assert.deepEqual(results, [
      'Vighnesha Sandhi (NKHK) (Kannada)',
      'Vighnesha Sandhi (NKHK) (Marathi)'
    ]);
    // Adding the second word keeps it to the same two tracks.
    assert.deepEqual(
      searchGroups(groups, 'vighnesha sandhi').map((g) => g.label).sort(),
      ['Vighnesha Sandhi (NKHK) (Kannada)', 'Vighnesha Sandhi (NKHK) (Marathi)']
    );
  });

  await t.test('ACCEPTED TRADEOFF: new 9+/3-edit band also matches "parayana" to the unrelated "pranayama"', () => {
    // Since the 2026-12-29 scan the Sumadhwavijaya Marathi titles literally
    // carry the word "Parayana", so "parayana" now has a genuine direct match
    // (Sumadhwavijaya (Marathi)) alongside the two fuzzy pranayama tradeoffs.
    const results = searchGroups(groups, 'parayana').map((g) => g.label).sort();
    assert.deepEqual(results, [
      'Dhyana & Anusandhana (NKHK) (Marathi)',
      'SriRaghoottama Teertha (Kannada)',
      'Sumadhwavijaya (Marathi)'
    ]);
  });

  await t.test('ACCEPTED TRADEOFF: new 9+/3-edit band also matches "taratamya" to the unrelated "Mahatmya"', () => {
    const results = searchGroups(groups, 'taratamya').map((g) => g.label).sort();
    assert.deepEqual(results, [
      'Adhika Masa Mahatmya (Kannada)',
      'Adhika Masa Mahatmya (Marathi)',
      'Taratamya (NKHK) (Marathi)'
    ]);
  });

  await t.test('ACCEPTED TRADEOFF: new 9+/3-edit band also matches "panchanga" to the unrelated "Panchami"', () => {
    const results = searchGroups(groups, 'panchanga').map((g) => g.label).sort();
    assert.deepEqual(results, [
      'Panchanga Shravana (Kannada, assumed)',
      'Rushi Panchami (Kannada, assumed)'
    ]);
  });

  // The full 15-query role-play list from docs/to_review.md's 2026-10-22 entry, each
  // asserted against its real, sane result set in the real catalog - not just "any result".
  await t.test('the original 15-query role-play list resolves sanely against the real catalog', () => {
    assert.deepEqual(searchGroups(groups, 'sumadwavijay').map((g) => g.label), ['Sumadhwavijaya (Marathi)']);
    assert.deepEqual(searchGroups(groups, 'sumadhvavijaya').map((g) => g.label), ['Sumadhwavijaya (Marathi)']);
    assert.deepEqual(searchGroups(groups, 'bhagwat saroddara').map((g) => g.label), ['Bhagavata Saroddhara (Kannada)']);
    assert.deepEqual(searchGroups(groups, 'manimanjary').map((g) => g.label), ['Manimanjari (Kannada)']);
    assert.deepEqual(searchGroups(groups, 'satyatama sandhya').map((g) => g.label).sort(), [
      'Deva Pooja (NKHK) (Kannada)',
      'Satyatma Sandhya (English)',
      'Satyatma Sandhya (Kannada)',
      'Satyatma Sandhya (Marathi)'
    ]);
    // All matches are Sandhya/Sandhyavandana-rooted. Aspirate folding (dh->d)
    // keys "sandhyavandan" as "sandyavandan", which pulls in one more
    // Sandhya-rooted series than before (10, up from 9) — still a sane set.
    assert.equal(searchGroups(groups, 'sandhyavandan').length, 10);
    assert.deepEqual(searchGroups(groups, 'pratha sankalpa').map((g) => g.label), ['Pratah Sankalpa Gadya (Kannada, assumed)']);
    assert.deepEqual(searchGroups(groups, 'vignesh sandhi').map((g) => g.label).sort(), [
      'Vighnesha Sandhi (NKHK) (Kannada)',
      'Vighnesha Sandhi (NKHK) (Marathi)'
    ]);
    assert.deepEqual(searchGroups(groups, 'sri jayatirtha').map((g) => g.label), ['SriJayateertha Stuti (Kannada, assumed)']);
    assert.deepEqual(searchGroups(groups, 'sripadraja').map((g) => g.label).sort(), [
      'Sripadaraja/Satyabhinava Teertha (Kannada)',
      'Sripadaraja/Satyabhinava Teertha (Marathi)'
    ]);
    assert.deepEqual(searchGroups(groups, 'narasimha stotra').map((g) => g.label), ['Narasimha Stuti/Stotra (Marathi)']);
    assert.equal(searchGroups(groups, 'mangalastaka').length, 12); // accepted, see above
    assert.deepEqual(searchGroups(groups, 'moorti stuti').map((g) => g.label).sort(), [
      '28 Moorthi Stuti (NKHK) (Kannada)',
      '28 Moorthi Stuti (NKHK) (Marathi)',
      'NKHK Satsanga & Other Talks (Kannada)'
    ]);
    assert.deepEqual(searchGroups(groups, 'devpooja').map((g) => g.label).sort(), [
      'Deva Pooja (NKHK) (Kannada)',
      'Deva Pooja (NKHK) (Marathi)',
      'Satyatma Sandhya (Kannada)'
    ]);
    assert.deepEqual(searchGroups(groups, 'ekadasi katha').map((g) => g.label), ['Ekadashi Katha (Marathi)']);
  });

  await t.test('"did you mean?" points a zero-result typo at the real series', () => {
    // "raghvendra" matches nothing in the real catalog, but should suggest the
    // Raghavendra series; genuine nonsense suggests nothing.
    assert.equal(searchGroups(groups, 'raghvendra').length, 0);
    assert.deepEqual(suggestGroups(groups, 'raghvendra').map((g) => g.category),
      ['SriRaghavendra Swami']);
    assert.deepEqual(suggestGroups(groups, 'zzzqqq'), []);
    assert.deepEqual(suggestGroups(groups, 'asdfghjk'), []);
    // The hint offers at most three distinct categories.
    assert.ok(suggestGroups(groups, 'sandyavandna').length <= 3);
  });

  await t.test('highlighting marks the matched word in a real title, including a fuzzy hit', () => {
    const bhagavata = groups.find((g) => g.category === 'Bhagavata Saroddhara');
    const title = bhagavata.videos[0].title;
    const segs = highlightSegments(title, 'bhagwat'); // misspelled -> fuzzy
    assert.equal(segs.map((s) => s.text).join(''), title, 'segments rejoin to the real title');
    const marked = segs.filter((s) => s.matched).map((s) => s.text.toLowerCase());
    assert.ok(marked.length > 0 && marked.every((w) => w.startsWith('bhagavata')),
      'only the Bhagavata word is marked, by fuzzy match: ' + JSON.stringify(marked));
  });

  await t.test('type-ahead completes real series names as you type', () => {
    assert.deepEqual(suggestCompletions(groups, 'ragav').map((c) => c.category),
      ['SriRaghavendra Swami']);
    assert.deepEqual(suggestCompletions(groups, 'bhag').map((c) => c.category),
      ['Bhagavata Saroddhara']);
    // "pooja" folds its doubled vowel to match "Deva Pooja (NKHK)".
    assert.ok(suggestCompletions(groups, 'pooja').some((c) => /Deva Pooja/.test(c.category)));
    // Every "sand" completion really contains that folded fragment in its name.
    const sand = suggestCompletions(groups, 'sand');
    assert.ok(sand.length > 0 && sand.length <= 8);
    assert.ok(sand.every((c) => tokenize(c.category).join(' ').indexOf('sand') !== -1));
    // Nonsense completes to nothing.
    assert.deepEqual(suggestCompletions(groups, 'zzzzz'), []);
  });

  await t.test('series running time sums the real per-video durations', () => {
    const bhagavata = groups.find((g) => g.category === 'Bhagavata Saroddhara');
    const all = new Set(bhagavata.videos.map((v) => v.video_id));
    const t = seriesTime(bhagavata.videos, all);
    // A 118-session series of ~45-55 min each is tens of hours; sanity-bound it.
    assert.ok(t.totalMin > 60 * 40, 'over 40 hours total: ' + t.totalMin);
    assert.equal(t.watchedMin, t.totalMin, 'all watched => remaining 0');
    assert.equal(t.remainingMin, 0);
    assert.match(formatMinutes(t.totalMin), /^\d+ h$/);
  });

  await t.test('"copy all links" yields one real YouTube URL per video, in order', () => {
    // Pick the largest series - the binge helper's whole reason to exist.
    const biggest = groups.slice().sort((a, b) => b.count - a.count)[0];
    const text = seriesLinksText(biggest);
    const lines = text.split('\n');
    assert.equal(lines.length, biggest.videos.length);
    // Every line is a real watch URL, and the order matches the table exactly.
    assert.ok(lines.every((u) => u.startsWith('https://www.youtube.com/watch?v=')));
    assert.deepEqual(lines, biggest.videos.map((v) => v.url));
  });
});
