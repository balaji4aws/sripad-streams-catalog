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

**Open question:** the current length-scaled threshold (0 edits under 5 letters, 1 edit at 5-6, 2 edits
at 7+) was validated against isolated pairs mined from the catalogue's own titles, and passed that
validation — but real multi-syllable Sanskrit/Kannada/Marathi compound words seem to need a tighter or
differently-shaped rule (e.g. scaling tolerance by distance as a *fraction* of word length rather than
a flat step function, or requiring the first few characters to match before allowing any fuzzy
tolerance at all, which would fix the shared-prefix false positives while probably still missing
"bhagwat"). This is a real tuning tradeoff — tightening it fixes the false positives above but may
lose genuine catches like `sumadwavijay`/`sumadhvavijaya`, which do work today. Needs a decision on
which failure mode matters more (showing too much, or showing nothing) before re-tuning, rather than
an autonomous re-guess at new numbers.

**Status:** open
