/**
 * search.js - the pure search logic behind search.html.
 *
 * This is kept separate from the page so it can be tested directly, without a
 * browser or a DOM. It holds no state and touches nothing outside its
 * arguments: search.html owns all the rendering, this file owns all the
 * matching. There is still no build step and no framework - the page loads
 * this as a plain script.
 *
 * In a browser it defines the global `CatalogSearch`. Under Node it exports
 * the same object, which is how tests/search_logic.test.mjs reaches it.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CatalogSearch = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Below this length a query word is matched exactly rather than as a
  // substring, because a one or two character fragment matches almost
  // everything and narrows nothing down.
  const MIN_SUBSTRING_LENGTH = 3;

  // A word shorter than this never goes through fuzzy matching at all, same
  // reasoning as MIN_SUBSTRING_LENGTH: too short for an edit-distance check to
  // mean anything other than "matches a lot of unrelated words."
  const FUZZY_MIN_LENGTH = 5;

  // In the bidirectional substring check, when the SEQUENCE's word is the
  // shorter side and is being looked up as a literal substring of a much
  // longer query word, it must cover at least this fraction of the query
  // word's length to count as a hit. Without this floor, any short, common
  // root word (e.g. "sri") that happens to sit as a literal prefix of an
  // unrelated long query word matches every sequence that uses that root
  // anywhere, defeating the point of typing a longer, more specific query.
  // See DESIGN.md section 4.4.
  const SUBSTRING_COVERAGE_FLOOR = 0.4;

  /**
   * Split text into lowercase words.
   *
   * Letters and digits in ANY script, so a Devanagari section name typed or
   * pasted into the search box matches the index. \p{M} keeps combining
   * marks - Devanagari matras and the virama - attached to their syllable,
   * or a word breaks into fragments.
   *
   * Latin diacritics are folded first (NFD, then drop the combining-marks
   * range U+0300-U+036F), so an academic transliteration like "rāghavendra"
   * or "Śrīpāda" matches the plain-ASCII titles. The strip is deliberately
   * limited to that range: Devanagari combining signs live in U+0900+ and are
   * left untouched. Must stay in step with normalize_words() in
   * src/build_sequences.py, which folds the index the same way.
   */
  function tokenize(text) {
    return String(text)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .match(/[\p{L}\p{N}\p{M}]+/gu) || [];
  }

  function isNumeric(text) {
    return /^[0-9]+$/.test(text);
  }

  /**
   * Plain-ASCII-letters check, used to scope fuzzy matching to Latin script.
   * See the "A word that doesn't match as a substring..." passage in
   * DESIGN.md section 4.4 for why cross-script edit distance is skipped.
   */
  function isFuzzyEligible(word) {
    return /^[a-z]+$/.test(word);
  }

  /**
   * How many single-character edits (insert, delete, substitute) turn `a`
   * into `b`. Classic Levenshtein, iterative, two rows of O(n) space - no
   * recursion, no library, nothing beyond what this file already does by
   * hand for tokenizing.
   */
  function levenshtein(a, b) {
    if (a === b) return 0;
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;
    let prevRow = [];
    for (let j = 0; j <= b.length; j++) prevRow.push(j);
    for (let i = 1; i <= a.length; i++) {
      const currentRow = [i];
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        currentRow.push(Math.min(
          prevRow[j] + 1,        // deletion
          currentRow[j - 1] + 1, // insertion
          prevRow[j - 1] + cost  // substitution
        ));
      }
      prevRow = currentRow;
    }
    return prevRow[b.length];
  }

  /**
   * How many edits are tolerated for a word of this length. Below
   * FUZZY_MIN_LENGTH fuzzy matching is off entirely (returns -1, which no
   * real distance can be less than or equal to). 5-6 letters tolerate one
   * edit; 7-8 letters tolerate two; 9 and up tolerate three. See DESIGN.md
   * section 4.4 for why these specific cutoffs.
   */
  function fuzzyThreshold(wordLength) {
    if (wordLength < FUZZY_MIN_LENGTH) return -1; // never matches: disabled
    if (wordLength <= 6) return 1;
    if (wordLength <= 8) return 2;
    return 3;
  }

  /**
   * Does `queryWord` meaningfully appear in a sequence's word list?
   *
   * Longer words use a bidirectional substring match, so "sandhyavandana"
   * finds a sequence whose titles only ever say "sandhya", and "kannada"
   * matches a title that ran it onto an adjacent word with no space
   * ("Sandhyavandanakannada"). In the direction where the sequence's word is
   * the short side being found inside a longer query word, that short word
   * must cover at least SUBSTRING_COVERAGE_FLOOR of the query word's length -
   * otherwise a short, common root (e.g. "sri") would match every sequence
   * that uses it anywhere, no matter how long and specific the typed query
   * was. The other direction (a short query found inside a longer or
   * run-together title word) has no such floor, at any ratio.
   *
   * Two kinds of word fall back to an exact match instead:
   *  - Numbers, e.g. "28" from "28 Moorthi Stuti". Substring matching would
   *    let a bare "2" match "2026", a year in nearly every title.
   *  - Words shorter than MIN_SUBSTRING_LENGTH, which are too short to narrow
   *    anything down as a substring. Matching them exactly means a genuinely
   *    short search term still finds its sequence instead of returning nothing.
   *
   * If neither the exact nor the substring check finds anything, a third
   * fallback is tried: is the query word a close Latin-letter misspelling
   * (small Levenshtein distance) of a word in the sequence? This never runs
   * for numbers or short words - those already returned above - and never
   * changes any title's spelling, only whether a sequence counts as a match.
   * The tolerance is read from whichever of the two words being compared is
   * longer, not from the query word alone, so a short misspelling of a much
   * longer word (e.g. "bhagwat" for "bhagavata") gets the tolerance that
   * longer word's real length earns.
   */
  function wordHit(queryWord, sequenceWords) {
    if (isNumeric(queryWord) || queryWord.length < MIN_SUBSTRING_LENGTH) {
      return sequenceWords.indexOf(queryWord) !== -1;
    }
    const substringHit = sequenceWords.some(function (word) {
      if (word.length < MIN_SUBSTRING_LENGTH) return false;
      if (word.indexOf(queryWord) !== -1) return true;
      if (queryWord.indexOf(word) !== -1) {
        return word.length / queryWord.length >= SUBSTRING_COVERAGE_FLOOR;
      }
      return false;
    });
    if (substringHit) return true;
    if (!isFuzzyEligible(queryWord)) return false;
    if (fuzzyThreshold(queryWord.length) < 0) return false;
    return sequenceWords.some(function (word) {
      if (!isFuzzyEligible(word)) return false;
      const threshold = fuzzyThreshold(Math.max(queryWord.length, word.length));
      return levenshtein(queryWord, word) <= threshold;
    });
  }

  /**
   * Sequences matching every word in `query`.
   *
   * The AND is the point: "sandhyavandana kannada" returns Kannada
   * sandhyavandana sequences, not every Kannada video plus every
   * sandhyavandana video. An empty query matches nothing rather than
   * everything, so the page shows its prompt instead of the whole catalog.
   */
  function searchGroups(groups, query) {
    const queryWords = tokenize(query);
    if (queryWords.length === 0) return [];
    const matches = groups.filter(function (group) {
      return queryWords.every(function (word) { return wordHit(word, group.search_words); });
    });
    // Raw total views, descending - see DESIGN.md section 4.3 for why this is
    // a plain sum with no recency weighting, and why it runs as a second,
    // separate step after filter() rather than inside it: sorting an
    // already-decided match set can only ever reorder it, never change which
    // sequences are in it, which is also why a single-match search is
    // unaffected (sorting one element is a no-op). `|| 0` covers a group
    // built before this field existed, or a hand-built test fixture that
    // omits it. Ties are left to Array.prototype.sort's stability, which
    // keeps groups.filter()'s own order - itself build_groups()'s
    // largest-count-first, then alphabetical, order - so a tie in views
    // falls back to a sensible, already-existing order rather than a new
    // tiebreaker invented for this.
    return matches.sort(function (a, b) {
      return (b.total_views || 0) - (a.total_views || 0);
    });
  }

  /**
   * Per-category video totals, largest first.
   *
   * A category's languages are summed into one entry, so "Satyatma Sandhya"
   * counts its English, Kannada and Marathi sequences together. Ties break on
   * the category name so the order does not shift between renders.
   *
   * Returns an array of `{ category, count }`.
   */
  function topicTotals(groups) {
    const totals = new Map();
    groups.forEach(function (group) {
      totals.set(group.category, (totals.get(group.category) || 0) + group.count);
    });
    return Array.from(totals, function (entry) {
      return { category: entry[0], count: entry[1] };
    }).sort(function (a, b) {
      return b.count - a.count || a.category.localeCompare(b.category);
    });
  }

  return {
    MIN_SUBSTRING_LENGTH: MIN_SUBSTRING_LENGTH,
    FUZZY_MIN_LENGTH: FUZZY_MIN_LENGTH,
    tokenize: tokenize,
    isNumeric: isNumeric,
    isFuzzyEligible: isFuzzyEligible,
    levenshtein: levenshtein,
    fuzzyThreshold: fuzzyThreshold,
    wordHit: wordHit,
    searchGroups: searchGroups,
    topicTotals: topicTotals
  };
});
