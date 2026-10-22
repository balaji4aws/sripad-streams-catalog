# Questions for the maintainer

This is a running, dated log of data-quality or design questions surfaced during development that
need a human decision rather than an autonomous one. It exists because of this project's "never
guess" principle (see README.md's "The one rule" and DESIGN.md section 10, "Content decisions taken
with the channel") — some open questions are not the code's to resolve on its own, so they get
written down here instead of silently decided one way or the other.

Each entry has a date, a short title, the concrete question or finding, and a status (`open`, or
`decided: ...` with the resolution).

---

## 2026-10-22 — How much of the catalogue still has an assumed language?

**Finding:** `output/sequences.json` currently contains 99 videos whose language is an inference
rather than something the title states or the channel confirmed — 98 labelled "Kannada, assumed"
and 1 "Marathi, assumed" (see DESIGN.md section 10.1 for how and why that "assumed" label exists,
and the ladder `resolve_language()` works down before reaching it). That's roughly 1 in 5 of the
488 videos in the catalogue.

A plain `grep -c 'assumed' output/sequences.json` returns **137** — that command was run directly
against the current file to produce this entry. The discrepancy with the 99 figure above is not a
data problem: the raw grep counts every *line* containing the substring "assumed" in the JSON,
which includes per-sequence `assumed_count` fields and the prose sentences in sequence notes (e.g.
"5 of these 18 videos do not name a language; Kannada is assumed for them."), not just one line per
affected video. 99 is the actual video count and is the number already carried in README.md's "What
it gets wrong" section and REFRESH.md's known-good numbers table.

**Open question:** per DESIGN.md 10.1, the channel already confirmed the language for one large
unconfirmed series (Bhagavata Saroddhara, Kannada) after being asked directly, which is why those
videos carry a stated label rather than an assumed one. Is it worth going back to the channel to
confirm the language for more of its large still-unconfirmed series, the same way — shrinking the
99, maybe materially — or is leaving the remainder as a disclosed assumption acceptable
indefinitely? This is a judgment call about how much to ask of the channel, not something the
tooling can decide on its own.

**Status:** open


---

## 2026-10-22 — Fuzzy search: real-user role-play found a false negative and two false positives

**Finding:** after shipping Levenshtein fuzzy matching in `search.js` (commit `fe7a5b7`), I role-played
15 realistic queries a real person might type from memory — phonetic simplifications, dropped
aspiration ("pratha" for "pratah"), common transliteration swaps (w/v, tirtha/teertha) — against the
live `searchGroups`/`sequences.json`, not synthetic test-only pairs. 7 of 8 plausible-misspelling
queries worked as intended. Two problems surfaced that the shipped unit tests didn't catch, because
those tests checked isolated word *pairs*, not the full cross-product of long words against the
whole catalogue's actual search-word index:

- **False negative on the largest series.** `"bhagwat saroddara"` (a very plausible casual spelling of
  "Bhagavata Saroddhara," 113 videos, the channel's biggest series) returns **zero results**. "bhagwat"
  to "bhagavata" exceeds even the 7+-letter/distance-2 tolerance.
- **False positives on longer words sharing a common root/prefix.** `"sripadraja"` (meant to find one
  series) returns **10 unrelated sequences**. `"mangalastaka"` returns **12** — a quarter of the
  catalogue. Both share a common Sanskrit prefix ("sri-", "mangal-") with many unrelated series names;
  the flat distance-2 tolerance at 7+ letters is too loose once a word's distinguishing part is a
  common devotional root rather than a rare string. `"sandhyavandan"` (11 results) is a milder version
  of the same root cause, arguably more defensible since "sandhya" genuinely is shared across several
  real series.

**Resolution:** fixed in `search.js` per `.agents/tasks/fuzzy-fix-design.md` (approved design,
implemented and verified — `make check` and `make test-browser` both pass against the shipped
diff). The false negative and the two false positives split into three separately-decided parts:

- **`"bhagwat saroddara"` (false negative): fixed.** `fuzzyThreshold` gained a third band (9+
  letters tolerate 3 edits, up from 2), and the threshold is now looked up from whichever of the
  two words being compared is longer, not from the query word's own length. `"bhagwat"` saroddara`
  now returns exactly `Bhagavata Saroddhara (Kannada)` (1 result), confirmed against the real
  `output/sequences.json`.
- **`"sripadraja"` (false positive): fixed.** The bidirectional substring check gained a one-way
  coverage floor (`SUBSTRING_COVERAGE_FLOOR = 0.4`): when the sequence's word is the short side
  found as a literal substring inside a much longer query word, it must now cover at least 40% of
  the query word's length to count as a hit. This removes the 8 sequences that only matched because
  the 3-letter word "sri" sat as a prefix inside "sripadraja" (ratio 0.30). `"sripadraja"` now
  returns exactly the two real Sripadaraja/Satyabhinava Teertha sequences (Kannada and Marathi).
- **`"mangalastaka"` (false positive): decided: accepted as working-as-intended, not fixed.** The
  bare root "mangala" covers `7/12 = 0.583` of "mangalastaka" — *above* the 0.4 floor that fixed
  `"sripadraja"`, so the same mechanism cannot reject it: `"sandhya"`/`"sandhyavandana"`, a case
  that must keep matching, sits at a *lower* ratio (0.50), so any floor loose enough to keep that
  case also keeps this one. Two other mechanisms (corpus-wide document frequency; a
  remainder/suffix-shape heuristic) were considered and rejected — the first requires `wordHit` to
  see the whole word index rather than one sequence's words, a materially bigger change than this
  fix's scope; the second has no clean, testable rule that tells "mangalastaka"'s leftover
  "staka" apart from "sandhyavandana"'s leftover "vandana." `"mangalastaka"` alone continues to
  return all 12 sequences sharing the "mangala" root, pinned by a regression test
  (`tests/search_logic.test.mjs`, "ISSUE 2b ACCEPTED") so a future change that silently narrows or
  widens this set gets noticed. This matches the project's existing "typing more narrows it down"
  search philosophy: the broader result set for a single shared-root word is accepted, not a bug.
- **New, fourth part — accepted tradeoff of the `bhagwat` fix.** The new 9+-letter/3-edit band
  also introduces four new cross-sequence collisions, found by sweeping the whole catalogue rather
  than just the three named queries: `vighnesha`/`ganesha`, `parayana`/`pranayama`,
  `taratamya`/`mahatmya`, `panchanga`/`panchami`. **Decided: accepted as a tradeoff of fixing
  "bhagwat saroddara."** All four pairs are numerically identical to `bhagwat`/`bhagavata` on edit
  distance (3), shorter length, longer length, and the distance-to-longer-length ratio (0.333) —
  proven by direct calculation, not assumed — so no rule expressed purely as a function of length
  and edit distance can admit the wanted pair while rejecting these four. A common-prefix-length
  gate was also checked and rejected: `panchanga`/`panchami` shares a *longer* prefix (6 characters)
  than `bhagwat`/`bhagavata` does (4), so that gate would reject the pair the fix needs and keep
  the ones it doesn't. All four are pinned by regression tests (`tests/search_logic.test.mjs`,
  the four "ACCEPTED TRADEOFF" blocks) so a future contributor who notices one of these results
  does not reopen this investigation from zero. Typing a second, narrowing word still excludes the
  unrelated match (e.g. `"vighnesha sandhi"` returns only the two real Vighnesha Sandhi sequences).

A secondary, incidental effect was also found and confirmed as correct, not a regression:
`"sandhyavandan"` alone drops from 11 results to 9. The two removed matches came only from the
literal token `"and"` (tokenized from an `&` in two titles) sitting inside `"sandhyavandan"` at
ratio 0.23, below the new 0.4 floor — an accidental tokenization artifact, not a real content
match, correctly removed by the same fix.

**Status:** decided: fixed (bhagwat saroddara / sripadraja), decided: accepted as
working-as-intended (mangalastaka), decided: accepted as a tradeoff of the bhagwat fix (the four
new 9+/3-edit collisions). None of the four parts remain open.


---

## 2026-11-05 — Fuzzy search false negative/positives — resolved

**Resolution:** the three issues from the entry above are now fixed in `search.js`. `bhagwat
saroddara` (false negative) and `sripadraja` (false positive) are both corrected; `mangalastaka`
(false positive) is unchanged by deliberate decision, as explained above. The new rule looks up the
Levenshtein threshold from the longer of the two words being compared (not the query word alone)
and adds a third 9+-letter band tolerating 3 edits, and adds a one-way substring coverage floor
(`SUBSTRING_COVERAGE_FLOOR = 0.4`) so a short word found inside a much longer query word only
counts as a hit if it covers at least 40% of that word's length. Verified with `make check` and
`make test-browser` (both pass) against the real catalogue; see `.agents/tasks/before-after.md` for
the exact before/after numbers. Committed in `40f17d3`.

**Status:** decided: fixed


---

## 2026-11-05 — First-ever `data/known_video_ids.json` snapshot was reconstructed from git history, not fetch.py

**Finding:** Feature 2 ("New since last refresh" badge, see DESIGN.md section 4.1) needs
`data/known_video_ids.json` — the set of video IDs known as of the *previous* scan — to exist
before `categorize.py` can mark anything meaningfully "new." Normally only `fetch.py` ever writes
this file, at the start of a real refresh. This task's instructions explicitly said not to re-run
`fetch.py` against YouTube (no new scan was requested), so there was no live fetch run available to
produce that first snapshot honestly.

Rather than leave `data/known_video_ids.json` absent (which would mark all 488 currently-committed
videos "new" — technically correct per the design's own "no previous scan exists" rule, but not a
useful demonstration of the feature, and not representative of what a real refresh would show),
the snapshot was reconstructed by reading the *previous* commit's `data/raw_playlist.json`
(485 videos, commit `1b8fd92`) through the exact same `snapshot_known_video_ids()` function
`fetch.py` uses, writing its 485 IDs to `data/known_video_ids.json` before regenerating `output/`.
This produces exactly the 3 videos that were genuinely added between that commit and the currently
committed 488-video `raw_playlist.json`, which is what `fetch.py` would have captured had this
feature existed at the time of that refresh.

**Open question:** is reconstructing the snapshot from git history, for this one introductory
commit only, the right call — or should the first-ever commit of this feature instead have shipped
with no `known_video_ids.json` (and thus everything marked "new", per the design's own documented
convention for a from-scratch comparison), leaving the badge to only start being meaningful from
the *next* real `fetch.py`-driven refresh onward? The reconstruction gives a more useful and
realistic first demonstration of the feature, but it is a one-time, hand-built input that no future
refresh will repeat — every refresh after this one goes through the real `fetch.py` mechanism and
never needs this kind of reconstruction again.

**Status:** open
