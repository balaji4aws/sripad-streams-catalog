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
