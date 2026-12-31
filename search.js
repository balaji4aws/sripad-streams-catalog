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
  function canon(word) {
    // Indic romanisation equivalences, folded on both the query and the index
    // so variant spellings collide. ASCII words only — Devanagari is untouched.
    //   - w and v are interchangeable (Sumadhwa / Sumadhva)
    //   - an aspirate is written with or without its h: bh/b, dh/d, gh/g,
    //     jh/j, kh/k, ph/p, th/t, sh/s — so "sandhyavandana" and
    //     "sandyavandana" both reduce to the same key. "ch" is left alone
    //     (dropping it to "c" would merge unrelated words).
    //   - a doubled vowel marks a length people write either way (raama / rama)
    // Must stay in step with normalize_words() in src/build_sequences.py.
    if (/[^\u0000-\u007f]/.test(word)) return word;
    return word
      .replace(/w/g, 'v')
      .replace(/([bdgjkpts])h/g, '$1')
      .replace(/([aeiou])\1+/g, '$1');
  }

  function tokenize(text) {
    return (String(text)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .match(/[\p{L}\p{N}\p{M}]+/gu) || []).map(canon);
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
  function wordMatchLevel(queryWord, sequenceWords) {
    // How well a query word matches a sequence's words: 3 = exact token,
    // 2 = substring, 1 = fuzzy, 0 = no match. searchGroups() uses the level
    // to rank exact matches above fuzzy ones.
    if (sequenceWords.indexOf(queryWord) !== -1) return 3;
    if (isNumeric(queryWord) || queryWord.length < MIN_SUBSTRING_LENGTH) {
      return 0;  // numbers and short words only ever match exactly (handled above)
    }
    const substringHit = sequenceWords.some(function (word) {
      if (word.length < MIN_SUBSTRING_LENGTH) return false;
      if (word.indexOf(queryWord) !== -1) return true;
      if (queryWord.indexOf(word) !== -1) {
        return word.length / queryWord.length >= SUBSTRING_COVERAGE_FLOOR;
      }
      return false;
    });
    if (substringHit) return 2;
    if (!isFuzzyEligible(queryWord) || fuzzyThreshold(queryWord.length) < 0) {
      return crossScriptHit(queryWord, sequenceWords) ? 1 : 0;
    }
    const fuzzyHit = sequenceWords.some(function (word) {
      if (!isFuzzyEligible(word)) return false;
      const threshold = fuzzyThreshold(Math.max(queryWord.length, word.length));
      return levenshtein(queryWord, word) <= threshold;
    });
    return (fuzzyHit || crossScriptHit(queryWord, sequenceWords)) ? 1 : 0;
  }

  // Cross-script search key: Kannada, Telugu, Tamil, Devanagari (and the other Indic blocks) and
  // English all reduce to the same consonant skeleton, so "ಪುರಂದರ", "పురందర", "புரந்தர", "पुरंदर",
  // "purandara" and "purandhara" all become "prtr". Indic blocks share one layout, so a letter is
  // found by its offset in the block. Voicing and aspiration are merged (Tamil writes k/g, t/d with
  // one letter), vowels are dropped, a nasal before a consonant is dropped, doubles collapse.
  const SKEL=(function(){
    const C="kkkknssssnttttnttttnnppppmyrrlllvsssh"; // offsets 0x15..0x39 (क..ह)
    function indic(o){
      if(o>=0x15&&o<=0x39) return C[o-0x15];
      if(o===0x0B||o===0x43||o===0x44||o===0x60) return "r";   // vocalic r (ऋ, ृ)
      if(o===0x0C||o===0x62) return "l";
      if((o>=0x05&&o<=0x14)||(o>=0x3E&&o<=0x4C)||o===0x55||o===0x56||o===0x57) return "a"; // vowels and vowel signs
      if(o===0x01||o===0x02) return "n";                       // candrabindu, anusvara
      if(o>=0x58&&o<=0x5F) return "kkktttpy".charAt(o-0x58);   // Devanagari nukta letters
      if(o>=0x66&&o<=0x6F) return String(o-0x66);
      if(o>=0x7A&&o<=0x7F) return "nnrllk".charAt(o-0x7A);     // Malayalam chillu letters
      return "";                                                // virama, visarga, nukta, marks
    }
    return function(s){
      s=(s||"").normalize("NFD").toLowerCase();
      let out="";
      for(const ch of s){
        const cp=ch.codePointAt(0);
        if(cp>=0x0900&&cp<=0x0D7F){ const o=cp&0x7F;
          if(o===0x4D){ if(out.endsWith("a")) out=out.slice(0,-1); continue; }   // virama: no inherent vowel
          const v=indic(o); out+=v; if((o>=0x15&&o<=0x39)||(o>=0x58&&o<=0x5F)) out+="a"; }  // consonant + inherent a
        else if(cp>=0x0300&&cp<=0x036F) continue;              // Latin diacritics (ā ṛ ś ṇ ...)
        else if(cp===0x200C||cp===0x200D) continue;
        else out+=ch;
      }
      out=out.replace(/chh|ch|sh|jh|zh/g,"s").replace(/kh|gh/g,"k").replace(/th|dh/g,"t").replace(/ph|bh/g,"p")
        .replace(/[gqc]/g,"k").replace(/[jz]/g,"s").replace(/x/g,"ks").replace(/d/g,"t").replace(/[bf]/g,"p").replace(/w/g,"v")
        .replace(/y(?![aeiou])/g,"")                              // English y used as a vowel ("murthy")
        .replace(/[nm](?=[bcdfghjklmnpqrstvwxyz])/g,"")
        .replace(/([a-z])\1+/g,"$1").replace(/[aeiou]/g,"").replace(/([a-z])\1+/g,"$1");
      return out;
    };
  })();
  
  // Does query key qk (SKEL of one query word) hit any word key in ks? Short keys must start a
  // word (so "rm" for "ರಾಮ" does not hit "dharma"); keys of 4+ letters may sit inside a word
  // (compounds like "ಪುರಂದರದಾಸರು").
  function skelHit(qk,ks){ if(!qk||qk.length<2) return false; return ks.some(k=>qk.length>=4?k.includes(qk):k.startsWith(qk)); }

  /**
   * Cross-script match: the query word and a sequence word are the same name in
   * another script (Kannada, Telugu, Tamil, Devanagari or English), e.g.
   * "ಸಂಧ್ಯಾವಂದನೆ" / "సంధ్యావందనె" / "சந்தியாவந்தனை" / "संध्यावंदने" / "sandhyavandane".
   * At least one side must be in an Indic script: Latin-to-Latin matching stays
   * exactly as tuned above (substring + edit distance). A Latin query word needs a
   * key of 4+ letters. Word keys are computed once per sequence's word list.
   */
  const INDIC = /[\u0900-\u0D7F]/;
  const skelCache = new WeakMap();
  function crossScriptHit(queryWord, sequenceWords) {
    const indicQuery = INDIC.test(queryWord);
    const key = SKEL(queryWord);
    if (!indicQuery && key.length < 4) return false;
    let keys = skelCache.get(sequenceWords);
    if (!keys) {
      const all = new Set(), indic = new Set();
      sequenceWords.forEach(function (w) {
        const k = SKEL(w);
        if (k.length < 2) return;
        all.add(k);
        if (INDIC.test(w)) indic.add(k);
      });
      keys = { all: Array.from(all), indic: Array.from(indic) };
      skelCache.set(sequenceWords, keys);
    }
    return skelHit(key, indicQuery ? keys.all : keys.indic);
  }

  function wordHit(queryWord, sequenceWords) {
    return wordMatchLevel(queryWord, sequenceWords) > 0;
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
    const scored = [];
    groups.forEach(function (group) {
      // A group's tier is the WEAKEST match among the query words: with AND
      // semantics every word must match, so the least-confident word decides
      // how good the overall match is (3 exact, 2 substring, 1 fuzzy).
      let tier = 3;
      for (let i = 0; i < queryWords.length; i += 1) {
        const level = wordMatchLevel(queryWords[i], group.search_words);
        if (level === 0) { tier = 0; break; }
        if (level < tier) tier = level;
      }
      if (tier > 0) scored.push({ group: group, tier: tier });
    });
    // Rank by match quality first, then raw total views within a tier, so an
    // exact match on a small series beats a loose fuzzy match on a popular one
    // (see DESIGN.md section 4.4 for why views, not recency, is the secondary
    // key). Array.prototype.sort is stable, so groups tied on both fall back to
    // build_groups()'s largest-first, alphabetical order rather than a new
    // tiebreaker invented here. `|| 0` covers a fixture with no total_views.
    scored.sort(function (a, b) {
      return (b.tier - a.tier) || ((b.group.total_views || 0) - (a.group.total_views || 0));
    });
    return scored.map(function (s) { return s.group; });
  }

  // The YouTube watch_videos endpoint builds a temporary anonymous playlist
  // from a comma-separated id list, but caps in practice around this many; a
  // longer series is honestly labelled "first N" rather than silently cut.
  const PLAY_ALL_CAP = 50;

  /**
   * The distinct languages present in a set of groups, in first-seen order.
   * Used to decide whether a language filter is worth showing (only when more
   * than one language is present) and which options to offer.
   */
  function availableLanguages(groups) {
    const seen = [];
    (groups || []).forEach(function (group) {
      if (group.language && seen.indexOf(group.language) === -1) seen.push(group.language);
    });
    return seen;
  }

  /**
   * Narrow and reorder an already-matched set of groups for display. This runs
   * AFTER searchGroups() and never changes the match logic: `relevance` keeps
   * searchGroups()'s own ranking, the others are plain reorders of a copy.
   *  - language: keep only that language ('all' keeps everything)
   *  - sort: 'relevance' (input order) | 'views' (most-watched first) |
   *    'duration' (longest total running time first) | 'az' (label A-Z)
   * Ties in a reorder fall back to the label so the order is stable.
   */
  function applyFilterSort(groups, options) {
    const opts = options || {};
    let list = (groups || []).slice();
    if (opts.language && opts.language !== 'all') {
      list = list.filter(function (group) { return group.language === opts.language; });
    }
    const byLabel = function (a, b) { return String(a.label).localeCompare(String(b.label)); };
    const duration = function (group) {
      return (group.videos || []).reduce(function (sum, video) {
        return sum + (Number(video.duration_min) || 0);
      }, 0);
    };
    if (opts.sort === 'views') {
      list.sort(function (a, b) { return ((b.total_views || 0) - (a.total_views || 0)) || byLabel(a, b); });
    } else if (opts.sort === 'duration') {
      list.sort(function (a, b) { return (duration(b) - duration(a)) || byLabel(a, b); });
    } else if (opts.sort === 'az') {
      list.sort(byLabel);
    }
    return list;
  }

  /**
   * A YouTube "play all in order" URL for a series: its watch_videos temporary
   * playlist, capped at `cap` ids (default PLAY_ALL_CAP). Returns { url, count,
   * truncated } so the page can label it honestly - "Play all N" when it fits,
   * "Play first N" when the series is longer than the cap. url is '' for an
   * empty series.
   */
  function playAllUrl(videos, cap) {
    const limit = cap || PLAY_ALL_CAP;
    const all = (videos || []).map(function (video) { return video.video_id; })
      .filter(function (id) { return typeof id === 'string' && id.length > 0; });
    const ids = all.slice(0, limit);
    return {
      url: ids.length ? 'https://www.youtube.com/watch_videos?video_ids=' + ids.join(',') : '',
      count: ids.length,
      truncated: all.length > ids.length
    };
  }

  // "Did you mean?" lives on a separate, more forgiving code path from the
  // real matcher above. searchGroups() stays strict on purpose - loosening it
  // would add false positives to every normal search. suggestGroups() only
  // ever runs AFTER searchGroups() has returned nothing, so its looseness
  // costs nothing except turning a dead end into a hint.
  //
  // SUGGEST_MAX_DISTANCE is the fraction of a query word's length that may
  // differ from the nearest sequence word for the sequence to be suggested.
  // At 0.34 a 9-letter word tolerates 3 edits and a 6-letter one tolerates 2,
  // enough to catch a real misspelling ("raghvendra" -> "SriRaghavendra
  // Swami") while leaving genuine nonsense ("zzzqqq") with no suggestion.
  const SUGGEST_MAX_DISTANCE = 0.34;

  // A query word must be at least this long to drive a suggestion. Shorter
  // fragments sit within an edit or two of too many unrelated words to point
  // anywhere useful.
  const SUGGEST_MIN_WORD_LENGTH = 4;

  // How many distinct categories a single "did you mean?" offers at most.
  const SUGGEST_MAX_RESULTS = 3;

  /**
   * Smallest normalised edit distance between `queryWord` and any run of
   * `targetWord` about the query's length. Sliding the window (lengths
   * |q|-1, |q|, |q|+1) lets a short, correctly spelled fragment sit inside a
   * longer word - "ragvendra" aligns against the "ragavendra" buried in
   * "sriragavendra" - without the leading "sri" counting against it. When the
   * query is the longer side there is nothing to slide over, so it falls back
   * to a plain whole-word distance. The result is divided by the query length
   * so the threshold means the same thing at every word length.
   */
  function fuzzySubstringDistance(queryWord, targetWord) {
    const q = queryWord.length;
    const t = targetWord.length;
    if (q === 0) return 1;
    if (t <= q) return levenshtein(queryWord, targetWord) / q;
    let best = Infinity;
    for (let len = Math.max(1, q - 1); len <= q + 1; len += 1) {
      for (let start = 0; start + len <= t; start += 1) {
        const d = levenshtein(queryWord, targetWord.substr(start, len));
        if (d < best) best = d;
        if (best === 0) return 0;
      }
    }
    return best / q;
  }

  /**
   * Nearest sequences to a query that matched nothing, as a "did you mean?"
   * hint. Returns at most SUGGEST_MAX_RESULTS groups, one per category, best
   * (closest) first; an empty array when nothing is close enough, so the page
   * can stay silent rather than suggest noise.
   *
   * This is NOT a second matcher. It runs only when searchGroups() returned
   * nothing, uses a looser fuzzy-substring distance, and scores a group by its
   * WORST query word - every typed word must be plausibly close, so a single
   * on-target word cannot drag an otherwise unrelated category into the hint.
   */
  function suggestGroups(groups, query) {
    const queryWords = tokenize(query).filter(function (word) {
      return isFuzzyEligible(word) && word.length >= SUGGEST_MIN_WORD_LENGTH;
    });
    if (queryWords.length === 0) return [];

    const scored = [];
    groups.forEach(function (group) {
      let worst = 0;
      for (let i = 0; i < queryWords.length; i += 1) {
        let bestForWord = Infinity;
        const words = group.search_words;
        for (let j = 0; j < words.length; j += 1) {
          if (!isFuzzyEligible(words[j])) continue;
          const d = fuzzySubstringDistance(queryWords[i], words[j]);
          if (d < bestForWord) bestForWord = d;
          if (bestForWord === 0) break;
        }
        if (bestForWord > worst) worst = bestForWord;
        if (worst > SUGGEST_MAX_DISTANCE) return; // this group is out
      }
      scored.push({ group: group, distance: worst });
    });

    // Closest first; within equal distance, the more-watched series. Then keep
    // the best-scoring group of each category so the hint never offers the
    // same series name twice (once per language).
    scored.sort(function (a, b) {
      return (a.distance - b.distance) ||
        ((b.group.total_views || 0) - (a.group.total_views || 0));
    });
    const seen = new Set();
    const picked = [];
    for (let i = 0; i < scored.length && picked.length < SUGGEST_MAX_RESULTS; i += 1) {
      const category = scored[i].group.category;
      if (seen.has(category)) continue;
      seen.add(category);
      picked.push(scored[i].group);
    }
    return picked;
  }

  // Most type-ahead completions shown under the search box at once.
  const COMPLETION_LIMIT = 8;

  /**
   * Type-ahead completions for the search box: the series (categories) whose
   * NAME matches what has been typed so far, closest first.
   *
   * Scoped to the category name only - the same set the topic buttons offer -
   * not to every title word, so typing "day" or "2023" (which appear in
   * hundreds of titles) does not list every series. The query and each name
   * are folded through the same tokenize()/canon() the matcher uses (w/v,
   * aspirates, doubled vowels, Latin diacritics), so "ragav" completes
   * "SriRaghavendra Swami" and "pooja" completes "Deva Pooja (NKHK)". Every
   * typed word must appear in the folded name; a name whose first word the
   * query begins ("starts with") ranks above a mid-word match, and within a
   * rank the more-watched series comes first.
   *
   * Returns an array of { category, count } - count being the videos across
   * all of that category's languages, summed exactly as topicTotals() does -
   * capped at `limit` (default COMPLETION_LIMIT). A blank query returns [].
   */
  function suggestCompletions(groups, query, limit) {
    const words = tokenize(query);
    if (words.length === 0) return [];
    const cap = limit || COMPLETION_LIMIT;
    const scored = [];
    topicTotals(groups).forEach(function (entry) {
      const nameWords = tokenize(entry.category);
      const nameText = nameWords.join(' ');
      const allPresent = words.every(function (word) {
        return nameText.indexOf(word) !== -1;
      });
      if (!allPresent) return;
      // Rank 2 = the name's first word begins with the query's first word (a
      // real prefix, e.g. "sand" -> "Sandhya ..."); rank 1 = any other match.
      const prefix = nameWords.length > 0 && nameWords[0].indexOf(words[0]) === 0;
      scored.push({ category: entry.category, count: entry.count, rank: prefix ? 2 : 1 });
    });
    scored.sort(function (a, b) {
      return (b.rank - a.rank) || (b.count - a.count) || a.category.localeCompare(b.category);
    });
    return scored.slice(0, cap).map(function (s) {
      return { category: s.category, count: s.count };
    });
  }

  /**
   * Watch progress for one series, given the set of video ids already watched.
   *
   * The page keeps the watched set in the browser's localStorage (nothing
   * leaves the machine); this is the pure arithmetic over it, kept here so it
   * is tested without a browser. `watchedSet` is anything with a `.has(id)` -
   * a real Set in the page, a Set in the tests.
   *
   * "Next up" is the FIRST video in watch order that has not been watched, not
   * simply watched+1, so it stays correct when someone watches out of order or
   * re-watches an earlier session. It is null once every video is watched
   * (complete) and is the first video when none are.
   *
   * Returns { watched, total, nextUp, complete }.
   */
  function watchProgress(videos, watchedSet) {
    const list = videos || [];
    let watched = 0;
    let nextUp = null;
    for (let i = 0; i < list.length; i += 1) {
      const id = list[i].video_id;
      if (watchedSet && watchedSet.has(id)) {
        watched += 1;
      } else if (nextUp === null) {
        nextUp = list[i];
      }
    }
    return {
      watched: watched,
      total: list.length,
      nextUp: nextUp,
      complete: list.length > 0 && watched === list.length
    };
  }

  // Theme preference cycle for the light/dark toggle: Auto (follow the OS) ->
  // Light -> Dark -> Auto. "Auto" is the default so the page matches the
  // system appearance until the reader overrides it.
  const THEME_ORDER = ['auto', 'light', 'dark'];

  /** The next preference when the toggle is clicked. */
  function nextTheme(pref) {
    const index = THEME_ORDER.indexOf(pref);
    return THEME_ORDER[(index + 1) % THEME_ORDER.length];
  }

  /**
   * The theme actually applied ('light' or 'dark') for a preference and the
   * current OS setting: an explicit light/dark wins; 'auto' (or anything
   * unrecognised) follows the OS.
   */
  function effectiveTheme(pref, prefersDark) {
    if (pref === 'light' || pref === 'dark') return pref;
    return prefersDark ? 'dark' : 'light';
  }

  /**
   * The query string for a deep link to one session of a series:
   * "series=<label>&session=<seq>", URL-encoded. The page prefixes the page
   * URL; opening it pre-fills the search with the series and scrolls to that
   * session. `seq` is omitted when absent, giving a plain series link.
   */
  function sessionQueryString(seriesLabel, seq) {
    const params = new URLSearchParams();
    params.set('series', String(seriesLabel == null ? '' : seriesLabel));
    if (seq != null && String(seq) !== '') params.set('session', String(seq));
    return params.toString();
  }

  /**
   * Total, watched and remaining running time of a series, in minutes, from
   * each video's duration_min. Watched time sums only the videos in
   * `watchedSet`, so remaining = total - watched tells a reader how much
   * viewing is left. A missing or non-numeric duration counts as 0 rather
   * than breaking the sum.
   *
   * Returns { totalMin, watchedMin, remainingMin }.
   */
  function seriesTime(videos, watchedSet) {
    let total = 0;
    let watchedMin = 0;
    (videos || []).forEach(function (video) {
      const minutes = Number(video.duration_min) || 0;
      total += minutes;
      if (watchedSet && watchedSet.has(video.video_id)) watchedMin += minutes;
    });
    return { totalMin: total, watchedMin: watchedMin, remainingMin: total - watchedMin };
  }

  /**
   * A minutes count as a short human string: "45 min" under an hour, "1.5 h"
   * up to ten hours (one decimal), "93 h" beyond (whole hours). Rounded, so
   * the page prefixes "~" when it shows one. Negative or missing reads as
   * "0 min".
   */
  function formatMinutes(minutes) {
    const total = Math.max(0, Math.round(Number(minutes) || 0));
    if (total < 60) return total + ' min';
    const hours = total / 60;
    return (hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours)) + ' h';
  }

  /**
   * The series a reader is part-way through, newest activity first, for a
   * "Continue watching" home section.
   *
   * A group qualifies when some but not all of its videos are watched (a
   * finished series has nothing to continue; an untouched one was never
   * started). `watchedIds` is the watched set as an ARRAY in the order ids
   * were added - exactly what the page stores - so "newest activity" is read
   * from that order for free, with no separate timestamp store: a group ranks
   * by the latest position any of its watched videos holds in the array, so
   * the series you last ticked a box in floats to the top. Ties break on the
   * label so the order is stable.
   *
   * Returns an array of { group, watched, total, nextUp }.
   */
  function continueWatching(groups, watchedIds) {
    const list = groups || [];
    const ids = watchedIds || [];
    const order = new Map();
    ids.forEach(function (id, index) { order.set(id, index); });
    const watchedSet = new Set(ids);
    const items = [];
    list.forEach(function (group) {
      const progress = watchProgress(group.videos, watchedSet);
      if (progress.watched === 0 || progress.complete) return;
      let recency = -1;
      (group.videos || []).forEach(function (video) {
        if (order.has(video.video_id)) {
          recency = Math.max(recency, order.get(video.video_id));
        }
      });
      items.push({
        group: group,
        watched: progress.watched,
        total: progress.total,
        nextUp: progress.nextUp,
        recency: recency
      });
    });
    items.sort(function (a, b) {
      return (b.recency - a.recency) || String(a.group.label).localeCompare(String(b.group.label));
    });
    return items.map(function (item) {
      return { group: item.group, watched: item.watched, total: item.total, nextUp: item.nextUp };
    });
  }

  /**
   * Split display text into segments, marking which ones matched the query, so
   * the page can bold the part of a title (or series name) that caused the
   * result to show - including a fuzzy or transliteration match, where the
   * bolded word is NOT a literal substring of what was typed.
   *
   * Works at the WORD level, not by string search, which is the only way to be
   * honest about folded and fuzzy hits. Each word of `text` is tokenized and
   * folded exactly as the index is (tokenize/canon), then tested against every
   * query word with the SAME wordMatchLevel() the matcher uses. A word counts
   * as matched when any query word matches it (exact, substring or fuzzy), so
   * "sandyavandana" bolds "Sandhyavandana" (dh->d folding) and "bhagwat" bolds
   * "Bhagavata" (fuzzy). The ORIGINAL characters are returned untouched - only
   * whether each run is matched - so punctuation, case and spacing are kept and
   * the segments rejoin into the exact input text.
   *
   * Returns an array of { text, matched }. A blank query (or text that is all
   * separators) yields a single unmatched segment covering the whole string.
   */
  function highlightSegments(text, query) {
    const str = String(text);
    const queryWords = tokenize(query);
    if (queryWords.length === 0 || str.length === 0) {
      return [{ text: str, matched: false }];
    }
    const segments = [];
    const wordPattern = /[\p{L}\p{N}\p{M}]+/gu;
    let lastIndex = 0;
    let match;
    while ((match = wordPattern.exec(str)) !== null) {
      const token = match[0];
      const start = match.index;
      if (start > lastIndex) {
        segments.push({ text: str.slice(lastIndex, start), matched: false });
      }
      // Fold the token the same way the index is folded. tokenize() of a single
      // regex-extracted token yields exactly its one folded key (or none, for a
      // token that folds away to nothing), so the comparison keys line up.
      const key = tokenize(token)[0];
      const matched = typeof key === 'string' && queryWords.some(function (queryWord) {
        return wordMatchLevel(queryWord, [key]) > 0;
      });
      segments.push({ text: token, matched: matched });
      lastIndex = start + token.length;
    }
    if (lastIndex < str.length) {
      segments.push({ text: str.slice(lastIndex), matched: false });
    }
    return segments;
  }

  /**
   * Every video URL in a series, in watch order, as one newline-separated
   * string ready to paste into a text file, a browser, or a playlist builder.
   *
   * build_sequences.py already emits group.videos in watch order (seq
   * ascending), and this preserves that order rather than re-sorting, so the
   * copied list reads top-to-bottom exactly like the on-screen table. A video
   * with no URL is skipped rather than copied as a blank line. The text has no
   * trailing newline, so pasting it adds no stray empty entry.
   */
  function seriesLinksText(group) {
    return ((group && group.videos) || [])
      .map(function (video) { return video && video.url; })
      .filter(function (url) { return typeof url === 'string' && url.length > 0; })
      .join('\n');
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
    wordMatchLevel: wordMatchLevel,
    SKEL: SKEL,
    crossScriptHit: crossScriptHit,
    searchGroups: searchGroups,
    PLAY_ALL_CAP: PLAY_ALL_CAP,
    availableLanguages: availableLanguages,
    applyFilterSort: applyFilterSort,
    playAllUrl: playAllUrl,
    fuzzySubstringDistance: fuzzySubstringDistance,
    suggestGroups: suggestGroups,
    seriesLinksText: seriesLinksText,
    watchProgress: watchProgress,
    THEME_ORDER: THEME_ORDER,
    nextTheme: nextTheme,
    effectiveTheme: effectiveTheme,
    sessionQueryString: sessionQueryString,
    seriesTime: seriesTime,
    formatMinutes: formatMinutes,
    continueWatching: continueWatching,
    highlightSegments: highlightSegments,
    COMPLETION_LIMIT: COMPLETION_LIMIT,
    suggestCompletions: suggestCompletions,
    topicTotals: topicTotals
  };
});
