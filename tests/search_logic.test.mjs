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
const { tokenize, isNumeric, wordHit, searchGroups, topicTotals, levenshtein, isFuzzyEligible, fuzzyThreshold } =
  require(join(repoRoot, 'search.js'));

/** A minimal sequence, so each test only states what it cares about. */
function sequence(label, category, words, count = 1) {
  return { label, category, count, search_words: words.slice().sort() };
}

test('tokenize splits on punctuation and lowercases', () => {
  assert.deepEqual(tokenize('Sandhyavandana-ONLINE kannada, Day2!'),
    ['sandhyavandana', 'online', 'kannada', 'day2']);
  assert.deepEqual(tokenize(''), []);
  assert.deepEqual(tokenize('   '), []);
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

test('fuzzyThreshold is disabled under 5 letters, 1 at 5-6, 2 at 7+', () => {
  assert.equal(fuzzyThreshold(4), -1);
  assert.equal(fuzzyThreshold(5), 1);
  assert.equal(fuzzyThreshold(6), 1);
  assert.equal(fuzzyThreshold(7), 2);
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

test('wordHit fuzzy fallback is scoped to Latin script', () => {
  const devanagariSandhya = '\u0938\u0902\u0927\u094d\u092f\u093e';
  // A Devanagari word must not be fuzzy-compared against a Latin word, or
  // against another Devanagari word - the fallback is Latin-only on both
  // sides, so this always falls through to "no match" here.
  assert.equal(wordHit('sandhya', [devanagariSandhya]), false);
  assert.equal(wordHit(devanagariSandhya, ['sandhya']), false);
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
});
