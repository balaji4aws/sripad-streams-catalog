# Design Document: Sripad K — Streams Catalog

This document explains the problem this project solves, the approach taken, how the code is
organized, and the reasoning behind each design decision. It is written so that someone new to
the project — even a recent graduate with no prior context — can read it top to bottom and
understand the whole system.

---

## 1. Problem Statement

### 1.1 The situation

A YouTube channel has 512 recordings. These are devotional lectures, classes, and
readings, delivered across several long-running series, in three languages (Kannada, Marathi,
and English). The channel has no playlists. Every video sits in one long list on the channel's
"Streams" tab, sorted only by upload date.

### 1.2 The problem

A viewer who wants to watch a specific series faces three separate problems:

1. **Finding the videos.** The videos for one series are scattered across the full list of 512,
   mixed in with videos from every other series.
2. **Not knowing the order.** Even after finding a handful of matching videos, nothing tells the
   viewer which one comes first, second, or last. Series were recorded over months or years, with
   gaps, so upload date alone is not a reliable guide, and some videos are numbered inconsistently
   in their own titles (for example, "Day 3" appearing twice, once as a typo re-upload).
3. **Language tracks getting mixed together.** Several series were taught more than once, in
   different languages, as fully separate video sequences (for example, the same lecture series
   taught as ten English sessions and, separately, as thirteen Kannada sessions). A plain
   keyword search returns both tracks mixed together, which makes the order meaningless — video 4
   of the English track has nothing to do with video 4 of the Kannada track.
4. **Search returning too much, without order.** A plain keyword search for something like
   "sandhyavandana" returns dozens of results with no structure. The viewer is left to sort
   through a wall of text with no sense of where to start or what to click next.

### 1.3 What "solved" looks like

A viewer should be able to type a short search term and see:

- The videos grouped into their correct series (and, where relevant, split by language).
- Each group shown as a clean, ordered list — "video 1 of 12," "video 2 of 12," and so on — so
  the viewer always knows what to watch first and what comes next.
- A way to browse by topic without needing to already know what to search for.

This project builds exactly that, as a small set of scripts plus one self-contained search page.

---

## 1a. Product capabilities — what works

The full list of what the catalogue does today, grouped by area. Everything here is exercised by
the test suites (`make check` for the logic, `make test-browser` for the rendered page). Known
limitations are in section 6.

**Finding things**

- Type-to-search with AND semantics: each extra word narrows the results rather than widening them.
- Browse by topic: one button per series, each showing its video count; clicking one loads it into
  the search box.
- "Continue watching": on the empty home view, the series you are part-way through are listed
  (newest activity first), each with a progress bar and a one-click resume link to the next
  unwatched session, so you land and pick up where you left off without searching. Built from the
  same private localStorage watch state; shown only when something is in progress.
- Filter and sort results: when a search matches several series, a bar offers a language filter
  (All + whichever of Kannada/English/Marathi are present) and a sort (Relevance / Most watched /
  Longest / A–Z). It is a view over the result — applied after the match, never changing what
  matched — and only appears when it would do something.
- Type-ahead autocomplete: as you type, a dropdown offers the series whose name matches (same
  folding as the matcher, so "ragav" completes "SriRaghavendra Swami"), prefix matches first, each
  with its video count. Mouse or keyboard (↑/↓, Enter, Escape) selects; it overlays the live
  results without replacing them, and stays closed for a name that matches nothing.
- Typo-tolerant: a misspelling still finds the series, via a length-aware Levenshtein fuzzy fallback
  ("bhagwat saroddara" → Bhagavata Saroddhara).
- Accent-folding: an academic transliteration ("rāghavendra", "Śrīpāda") folds to the plain-ASCII
  titles; Devanagari section names stay searchable in Devanagari.
- Transliteration folding: w/v are interchangeable, aspirates are written with or without their h
  (bh/b, dh/d, gh/g, jh/j, kh/k, ph/p, th/t, sh/s — "ch" excepted), and a doubled vowel is optional.
  So "sumadhvavijaya" finds "Sumadhwavijaya" and "sandyavandana" finds "Sandhyavandana". Folded on
  both query and index, ASCII only (Devanagari untouched).
- Curated aliases: nicknames the titles never use (e.g. "rayaru" → Raghavendra) are mapped in
  `data/aliases.json` and applied at build time.
- "Did you mean?": when a search matches nothing but is a near-miss for a real series, the page
  offers the closest one or two as clickable hints ("raghvendra" → "Did you mean SriRaghavendra
  Swami?"). This runs only on an empty result and on a separate, looser fuzzy-substring path, so it
  never loosens the matcher itself; genuine nonsense still suggests nothing.
- Match highlighting: the matched word is bolded and lightly highlighted in each result's title and
  series heading, so it is obvious why a result showed up. It marks the real word even when the
  match was fuzzy or folded ("bhagwat" bolds "Bhagavata", "sandyavandana" bolds "Sandhyavandana"),
  which is exactly where "why did this match?" is least obvious.
- Predictable edges: a bare number matches only a literal number; an empty query shows the prompt;
  nonsense returns nothing (no noise).

**Showing a series**

- Watch-progress tracking: mark each video watched with its "Seen" checkbox; a per-series bar and
  line show how far through you are ("5 of 118 watched · Next up: #6 …") with a one-click resume
  link to the first unwatched session, and a Reset. It also shows the running time left ("~93 h left
  of ~101 h", summed from the per-video durations). Watched rows are tinted. A "Catching up? Mark
  watched through …" session picker marks every video up to and including a chosen one in one go,
  for onboarding an already-part-watched series without ticking every box. For a long series (10+
  videos) two more controls keep the list manageable: "Jump to next unwatched" scrolls to and
  briefly flashes the next session, and "Hide/Show N watched" folds the done rows away so the table
  shows only what is left. State is kept privately
  in the browser's own localStorage (keyed by video id), so it survives reloads and never leaves the
  machine; it is per-browser/per-device, not synced, and clearing site data clears it. With
  localStorage unavailable (a private window) it still works for the session but does not persist.
- Watch-in-order: videos numbered first→last, ordered by the stated session number, falling back to
  the channel's listing position when a title states none.
- Languages kept apart: the Kannada, English and Marathi runs of a series are separate results.
- Per-video detail: date, length (minutes) and view count in every row.
- "New" markers on videos found since the previous scan.
- Honest notes under a series when a session was never posted or was uploaded more than once.
- Multi-match ranking by match quality first — exact above substring above fuzzy — then by total
  view count within a tier, so an exact match on a small series beats a loose fuzzy match on a
  popular one.

**Links and sharing**

- Every video links straight to YouTube (new tab, `rel="noopener noreferrer"`); nothing is copied or
  re-hosted.
- "Copy link to this search" produces a `?q=` link that reopens the same results.
- Deep link to a session: the session number in each row is a button that copies a
  `?series=<label>&session=<n>` link; opening it pre-fills the search with that series and scrolls
  to (and briefly flashes) that session, so "start at session 47" is shareable.
- "Copy all N links" (binge helper): one click copies every video URL of a series, in watch order,
  newline-separated, to paste into a browser or a text file and work through a long series in one
  sitting. Shown only on a multi-video series; falls back to a "select and copy yourself" message if
  the browser blocks programmatic clipboard access.
- "Play all in order": opens the series as a temporary YouTube playlist (watch_videos endpoint).
  That endpoint caps around 50 videos, so a longer series is labelled honestly ("Play first 50 in
  order") rather than silently truncated — the copy-all links cover the rest. It depends on YouTube
  keeping the endpoint working, which is outside this project's control.

**Installable / offline**

- Shareable previews and appearance: Open Graph + Twitter Card tags and a 1200×630 `og-image.png`
  give a rich card when the link is shared (WhatsApp, Telegram, social) — the absolute URLs point at
  the current GitHub Pages home and need updating if the page moves. A saffron ॐ favicon (inline
  SVG, matching the app icon). A top-right **theme toggle** cycles Auto → Light → Dark: Auto (the
  default) follows the OS, an explicit choice is remembered in localStorage. It is applied via a
  `data-theme` attribute set before first paint (a tiny head script) so there is no flash, and the
  dark palette lives in `[data-theme="dark"]` rules rather than an OS-only media query.
- The page is a small PWA: a web manifest makes it installable ("Add to Home Screen" / "Install"),
  and a service worker caches the app shell and catalogue so browsing, search and watch-progress
  work with no network (YouTube playback still needs one). The worker is network-first, so an update
  is picked up as soon as you are back online — the cache is only an offline safety net, never a
  version pin.

**Freshness**

- The page shows when the channel was last scanned and when the next scan is due, and changes its
  wording to warn when a refresh is overdue.

**Quality and privacy**

- Responsive: no horizontal overflow at phone width; topic buttons meet the 44px tap-target minimum.
- Accessible: real `<button>` controls (keyboard-navigable) and text that meets WCAG-AA contrast.
- Private: the page loads only its own data file — no analytics, no third-party requests.
- Correctable: a "report a correction" link opens a prefilled GitHub issue, so a viewer can flag a
  mis-filed or mis-dated video — the one input rule-based grouping can't produce on its own.
- Reproducible: the published output is a pure function of the saved input (verified by
  `make verify-catalog`).

## 2. Approach

The problem breaks into four separate steps, and the project has one file for each step:

1. **Get the raw list of videos** from the channel (title, video ID, duration, view count).
2. **Sort each video into a named series** ("category"), and work out a date for it.
3. **Work out the watch order within each series** — and, importantly, keep different-language
   versions of the same series as separate ordered lists.
4. **Let a person search all of this** through a simple web page, with topic-browsing built in.

Each step reads the previous step's output and writes its own output file. Nothing is done in one
giant script — this makes each part easy to test, re-run, and understand on its own.

### 2.1 Why keyword matching on the video title, instead of something smarter

The channel's videos do not have descriptions (every single one is empty — this was checked, not
assumed). The video title is the only piece of text available to work with. Titles are informal,
inconsistently spelled, and inconsistently punctuated (see section 4 for real examples), but they
do reliably contain the name of the series and, often, the language and a date. So the approach
is: **read the title text carefully, and build rules from what is actually there**, rather than
guessing or using a heavier machine-learning approach that would be overkill for a few hundred
short strings with a fairly small, discoverable set of patterns.

### 2.2 Why the project is split into small files instead of one script

Each step in section 2 depends only on the file the previous step wrote, not on any of that
step's internal code. This means:

- Any one step can be re-run on its own without re-running the others (for example, if the
  category rules need a small tweak, only `categorize.py` needs to run again).
- Each step's logic is short enough to read and check by hand.
- If YouTube ever changes something and step 1 needs fixing, steps 2 through 4 are unaffected.

---

## 3. Tech Stack

This project deliberately uses the smallest possible set of tools:

| Layer | Tool | Why |
|---|---|---|
| Getting data from YouTube | [`yt-dlp`](https://github.com/yt-dlp/yt-dlp) (a free command-line tool) | Standard, well-maintained tool for reading YouTube video lists without needing an official API key. |
| Processing the data | Python 3.10 or newer, standard library only (no third-party packages) | The processing here is straightforward text and list handling — no need for extra libraries. Keeping the dependency list at zero means anyone can run this without a package install step. |
| The search page | Plain HTML, CSS, and JavaScript — no framework, no build step | The page does one job (search a small list and show it back nicely). A framework would add complexity without adding capability here. |
| Tests | `unittest` (Python standard library) and `node --test` (built into Node) | Both ship with their runtime, so the tests run with nothing installed — which keeps the promise that a reader can clone this and run it immediately. |
| Linting | [`ruff`](https://docs.astral.sh/ruff/), configured in `pyproject.toml` | The one development dependency. Config lives in the repository so every run flags the same things. |
| Data storage between steps | Plain JSON files | No database needed for ~500 rows of data. Files are easy to inspect, easy to version, and easy to hand to someone else. |

There is no server, no database, and no build pipeline. Every part of this project can be run and
understood by reading it directly.

---

## 4. Repository Structure — what each file does

```
sripad-streams-catalog/
├── README.md                  what this is and how to run it
├── LICENSE                     MIT, covering the code
├── Makefile                    the development commands (`make check` runs them all)
├── pyproject.toml              lint and type-checker configuration (not an installable package)
├── requirements.txt            notes that no Python packages are needed; yt-dlp is required
├── requirements-dev.txt        the development dependencies (ruff, mypy), pinned
├── .gitignore
├── search.html                 the search page — this is what a person actually opens
├── search.js                   the page's matching logic, separated so it can be tested
├── docs/
│   ├── DESIGN.md                this file — every decision and why
│   └── REFRESH.md               runbook for re-scanning the channel, and the checks that matter
├── tests/                      the test suite (see section 7)
├── src/
│   ├── fetch.py                 STEP 1 — downloads the raw video list
│   ├── categorize.py            STEP 2 — sorts videos into series, works out dates
│   ├── fill_unknown_dates.py    STEP 2b — fetches a real date for videos with no date in the title
│   ├── build_sequences.py       STEP 3 — works out watch order, writes the file search.html reads
│   └── catalog_paths.py         shared default file locations, resolved from the repository root
│                                 so every script runs the same from any directory
├── data/
│   ├── raw_playlist.json       the exact output of Step 1 (kept so Steps 2–4 can be re-run without
│   │                            re-downloading from YouTube every time)
│   ├── known_upload_dates.json real per-video dates fetched by Step 2b, for titles with no date
│   └── known_video_ids.json    the previous scan's video IDs, so the page can mark what's "new"
└── output/                      everything Steps 2 and 3 produce
    ├── streams_master.json       every video, one row each, with its series and date; the working
    │                              file build_sequences.py reads next
    ├── catalog_meta.json         when the channel was scanned, when the next scan is due, counts
    ├── sequences.json             the final file — series split by language, with watch order.
    │                              This is the ONE file search.html actually loads.
    └── CATALOG.md                 a single, browsable Markdown version of the whole catalog
```

### 4.1 `src/fetch.py` — Step 1: getting the raw list

**What it does:** Calls `yt-dlp` once, asking for every video's title, video ID, duration, and
view count from the channel's Streams tab. Saves the result to `data/raw_playlist.json`.

**Key decisions and why:**

- **It does not fetch video descriptions.** A spot-check across a sample of videos on this
  channel found every description empty. There is nothing to gain from fetching them, so the
  fetch step skips it entirely — this keeps the download fast (one request, not 512).
- **It does not use `yt-dlp`'s "approximate date" feature**, even though that feature sounds like
  exactly what is needed. It was tried and rejected: on this channel, it returned a small number
  of made-up placeholder dates, each one reused across dozens of unrelated videos (one single
  fake date was attached to 67 different videos). A genuine upload date for every video would
  require opening each video's page individually, which takes several seconds per video with the
  login step this channel requires — for 512 videos that is well over half an hour. Given titles
  already carry real, useful date information most of the time (see Step 2), that trade-off was
  not worth it for this project's goal.
- **It reads login cookies from a local Chrome browser.** YouTube blocks plain, un-authenticated
  requests to this channel's page as suspected bot traffic. Borrowing the browser's existing
  YouTube login, entirely on the local machine, avoids that block. Nothing is uploaded or sent
  anywhere beyond the normal request to YouTube itself.
- **It snapshots "what was already known" before overwriting the playlist with this run's
  result.** `snapshot_known_video_ids()` reads whatever `data/raw_playlist.json` currently
  exists on disk — the *previous* scan's output, still sitting there because nothing has
  overwritten it yet — and writes its video IDs to `data/known_video_ids.json`, before the new
  fetch replaces that file. This is what makes the "new since last refresh" badge on the search
  page (section 4.4) reproducible: `categorize.py` reads that file as an ordinary, fixed input,
  never as a reference to "whatever commit happened to be previous" at the moment the pipeline
  runs. A `git show`-based comparison would work on the day of a refresh but silently drift the
  next time the pipeline is rebuilt after some unrelated commit lands — exactly the kind of
  hidden, non-reproducible input section 8 already warns against for `datetime.now()`. Captured
  here, by the one step already allowed to touch the network and the filesystem's previous
  state, `data/known_video_ids.json` becomes a static file for every step after it: re-running
  `categorize.py` and `build_sequences.py` any number of times against the same
  `raw_playlist.json` and the same `known_video_ids.json` always marks the same videos "new."
  On a first-ever run, with no previous `raw_playlist.json` to read, it writes an empty array —
  correctly marking every video "new," since there is genuinely nothing to compare against yet.

### 4.2 `src/categorize.py` — Step 2: sorting videos into series, working out dates

This is the largest and most important file, because it does the two hardest jobs: figuring out
**what series each video belongs to**, and **what date it was recorded**.

#### 4.2.1 Sorting into series (the `categorize()` function)

**The challenge:** Video titles are informal and inconsistent. Real examples from this channel:

- `"Sumadhwavijaya Marathi - 3rd Sep2026"`
- `"Sumadhwavijay-Marathi-Day4-15thJan26"` (missing a letter, no spaces)
- `"Sumadhawavijaya Marathi Day1-11th Jan26"` (extra letter)
- `"SuMadhwavijaya Day7-21st Jan 2026"` (unusual capitalization, no language stated)

All four of these belong to the same series. There is no structured tag anywhere that says so —
the only signal is that they all contain some close spelling of the word "Sumadhwavijaya."

**The approach:** A single function, `categorize()`, checks a video's title (converted to
lowercase) against an ordered list of rules. Each rule is a series name paired with a list of
possible spellings/fragments to look for. The list is ordered from *most specific* to *most
general*, and the **first matching rule wins**. For example:

- `"sandhya shala"` is checked before the more general `"sandhyavandana"` — otherwise, every
  "Sandhya Shala" class (a specific onboarding series) would get lumped into the much bigger,
  more general "Sandhyavandana" bucket.
- A generic fallback like `"nkhk"` (an abbreviation this channel reuses across many unrelated
  one-off talks) is checked only after every more specific series name has already been ruled
  out, so it only catches videos that truly don't belong to a bigger, named series.
- If nothing matches at all, the video is placed in `"Uncategorized / Other"` rather than being
  forced into the wrong bucket. Out of 512 videos, exactly one landed here.

This produces **40 series** in total.

Two small extra rules handle cases where a single keyword is ambiguous by itself:

- The word "Krishna" alone appears in many unrelated titles. It's only treated as the
  "SriKrishna Stotra/Stuti" series if the title *also* contains a word like "stotra" or "stuti"
  (a type of devotional recitation).
- The word "dhyana" (meditation) and "anusandhana" (reflection) sometimes appear together in one
  title, describing a combined session — that combination gets its own series name rather than
  being forced into either the "Dhyana" or "Anusandhana" series alone.

#### 4.2.2 Working out a date for each video (`resolve_dates()` and `parse_title_date()`)

Since Step 1 deliberately does not fetch a real upload date (see 4.1), this step has to work out
a date from the title text itself.

**The approach, in four passes:**

1. **Look for an explicit date in the title.** Titles write dates in two different orders —
   "4th June 2026" (day, then month) or "Oct 2nd 2023" (month, then day) — and sometimes squash
   the month and year together with no space at all ("3rd Sep2026"). Two separate patterns are
   checked, one for each order, so both styles are caught.

   Three things make this harder than a single pattern match, and each one caused a genuine
   wrong date before it was handled:

   - **A month abbreviation can hide inside an ordinary word.** "Mar" sits inside "Marathi,"
     which appears in a large share of these titles. `"NKHK Dhyana Day1 Marathi 16th May 2021"`
     was read as *1 March* — it matched the "1" of "Day1" against the "Mar" of "Marathi" — rather
     than 16 May. A month name is therefore only accepted when it is not followed by another
     letter.
   - **A session number looks exactly like a calendar day.** Titles number sessions as "Day N,"
     and that number sits right next to the month often enough to be mistaken for the date.
     `"Sri Gopaladasara Charitre Day 2 Feb 3rd."` was read as *2 February* instead of the 3rd.
     The ordinal suffix is what separates the two cases: "Day 24th June" means the 24th of June,
     while "Day 2 Feb 3rd" means session 2, streamed on February 3rd. So a bare number directly
     after a "Day" label is treated as a session number, and the scan moves on to the next
     candidate in the same title. (The check is careful not to fire on "Saturday 17th Sept,"
     where the 17 really is the date.)
   - **A four-digit year can be sliced into a false day.** `"Sandhyavandana Online Oct 2024"`
     names no day at all, but a pattern that accepts any one-or-two-digit number read "2024" as
     *day 20 of the year 24*. Day and year numbers are now required to stand alone, so this title
     resolves to the month only — see pass 4.

   When a candidate is rejected for any of these reasons, the scan continues through the rest of
   the title rather than giving up, so a title carrying both a decoy and a real date still
   resolves correctly.
2. **If the year is missing, work it out from neighboring videos.** Many older titles give a day
   and month but no year (for example, "Dec 24th - Day13"). Because the channel lists videos
   *newest first*, walking down that list is the same as walking backward through time. The code
   remembers the most recently seen year and carries it forward — until it notices the month
   sequence has wrapped around (for example, a title says "21st Jan" right after several titles
   said "Dec" and "Nov" — that January must be *before* that December, so it belongs to the
   previous year, not the same one). This one small rule correctly handles every year boundary in
   the whole channel history (checked by hand for all six year transitions from 2021 to 2026).

   The month sequence is allowed to step forward by one month without being read as a year
   rollover. A few titles carry a typo'd date, and a few videos sit slightly out of order in the
   channel's own listing, so a single month of forward movement is ordinary noise rather than
   evidence of a new year. On the current catalog this tolerance changes no dates either way; it
   is there to keep one stray typo in a future refresh from shifting a whole run of videos back
   by a year.
3. **If no date can be worked out from the title at all, fall back to the video's real YouTube
   upload date** — but only for the small number of videos that need it (see section 4.2.4
   below for why this is kept as a separate, later step rather than something Step 1 does for
   every video up front).
4. **Report only what is actually known — never invent a missing piece.** A title that names a
   month and year but no day is recorded to the month (`2024-10`), not padded out to a
   made-up day; two videos in the current catalog fall into this category. A day that cannot
   exist in its month (a 30th of February, or a February 29th in a non-leap year) is dropped back
   to month precision in the same way. And if neither the title nor the fallback lookup yields
   anything at all, the video is marked `"Unknown"`. In the current run every video ended up with
   a date from one source or the other, so nothing is marked `"Unknown"` — but the rule stays in
   place for any future video that genuinely has neither.

#### 4.2.4 `src/fill_unknown_dates.py` — filling in the gaps the title can't answer

A small, separate script exists just for the handful of videos that pass 4.2.2 with no date at
all. Rather than teach `categorize.py` to fetch real dates from YouTube itself, this is a
one-purpose script that:

1. Reads `streams_master.json` and finds every video currently marked `"Unknown"`.
2. Fetches that video's own page individually and reads its real, YouTube-recorded upload date.
3. Saves the result to `data/known_upload_dates.json`, a simple `{video_id: date}` lookup.

`categorize.py` then reads that lookup file as a fallback source — used only when the title
itself has nothing (see pass 3 above). A title-parsed date is always trusted over this fallback
when the title does state one, because the two can differ by roughly a day: this project checked
a real sample and found that in most cases, a video's actual YouTube upload date landed one
calendar day *after* the date its own title stated, most likely because the stream ran late at
night and technically crossed over into the next day by the time YouTube recorded it — a
mismatch between "the date someone wrote down" and "the exact timestamp a system recorded," not
an error in either one. Because of that, the title's stated date is kept as the primary source
of truth everywhere it exists; the real upload date is used only to fill a genuine gap, not to
"correct" a title that already gives an answer.

**Why this is its own separate script, run only for a handful of videos, instead of just having
`fetch.py` grab every video's real date up front:** opening one video's page individually — the
only way to get its real upload date — takes several seconds with the login this channel
requires. Doing that for all 512 videos would take well over half an hour, which is not worth it when
the vast majority of titles already state a usable date on their own (see 4.2.2). Doing it only
for the small remainder that truly need it keeps this extra step fast, while still giving every
video in the catalog a real date.

#### 4.2.5 What this step writes out

- `streams_master.json` — the full list of videos, each with its series, resolved
  date, video link, duration, and view count. Each row also carries `is_new`: whether this
  video's ID was absent from `data/known_video_ids.json`, the snapshot `fetch.py` wrote of the
  previous scan (see section 4.1) — "new" here means newly found by this tool, not newly
  uploaded by the channel, and it says nothing about upload date or view-count growth. This is a
  working file: `build_sequences.py` reads it in Step 3 to produce `sequences.json`.
- `CATALOG.md` — a single Markdown document listing every series and its videos, viewable
  directly on any site that renders Markdown, with no extra tooling needed.

  (Earlier versions also wrote `streams_master.csv`, `streams_by_category.json`, and a
  `by_category/` folder of per-series CSVs. Nothing read them except the tests, so they were
  dropped to keep `output/` small; the same data lives in `streams_master.json`.)

### 4.3 `src/build_sequences.py` — Step 3: working out watch order

This step solves the "language tracks getting mixed together" problem described in section
1.2.3. It reads `streams_master.json` (from Step 2) and produces `output/sequences.json` — the
one file the search page actually uses.

**The core idea:** the right *unit* for a watch-in-order sequence is not "series" — it is
**"series plus language."** A series like "Satyatma Sandhya" was taught three separate times, in
English, Kannada, and Marathi, each as its own independently numbered set of sessions. Grouping
by series alone would interleave English session 3 with Kannada session 7 with no relationship
between them. Splitting further by language keeps each taught sequence intact.

**How the language is detected:** a simple check for whether a known language name (Kannada,
English, Marathi, and a few others in case the channel ever uses them) appears anywhere in the
video's title text. This deliberately does not require the language name to stand alone as a
separate word — some titles jam it directly onto the next word with no space at all (for
example, "Sandhyavandanakannada"), and a plain word-by-word check would miss those.

**When the title names no language, it is left unknown — and said out loud.** 78 videos, in 24
sequences, have titles that never state a language. Guessing one would be inventing information, so
they are grouped separately. But a bare "Satyatma Sandhya" sitting directly beside "Satyatma Sandhya
(Kannada)" reads as though the language were missing from *this tool* rather than from the source
title, so where a category also produced language-specific sequences the unknown one is labelled
"(Language not stated)". Where a whole category names no language anywhere — "Pratah Sankalpa
Gadya", for instance — the marker would be noise on every one of its sequences, so it is left off.
That is 18 sequences labelled and 6 left plain.

One extra rule avoids a subtle duplicate: some series names *already* state their language in
the series name itself (for example, "Manimanjari (Kannada)"). For those, the language check is
skipped, and the whole series is treated as one sequence — otherwise, a video in that series
whose *title* also happened to say "Kannada" would incorrectly split off into a second,
identically-named group.

**How the order is worked out:** every video keeps track of its original position in the
channel's own newest-first list (position 1 = the newest video on the whole channel). Within a
sequence, sorting by that position — from *largest* number to *smallest* — puts the oldest video
in that sequence first, which is watch order for a lecture series. Each video in a sequence is
then labeled "video X of Y" using that order.

**What this step writes out:** one JSON file, `sequences.json`, containing every sequence. Each
sequence carries its display label (for example, "Satyatma Sandhya (Kannada)"), its ordered list
of videos, and a pre-built list of searchable words drawn from its own title text and series
name — this pre-built word list is what makes the search page's search instant, with no work
needed at search time beyond comparing words that are already sitting in the file.

Each sequence also carries `total_views`: the sum of `view_count` across its own videos, computed
once here from the same `ordered` list the `videos` array is built from, so the two can never
drift apart. This is the same per-category summation pattern `topicTotals()` in `search.js` uses
for video counts, just applied to one sequence's views instead of a whole category's count. It is
a plain integer sitting beside `count` in the file the page already downloads — `search.js` reads
it directly to rank multi-sequence results (section 4.4); nothing needs to re-sum per-video view
counts at search time. Each video object also carries `view_count` itself (used to render the
column in every row) and `is_new` (copied straight through from `streams_master.json`, unchanged,
exactly the way `view_count` already was — see section 4.4 for how the page uses it).

### 4.4 `search.html` and `search.js` — Step 4: the search page

Two plain static files — no server, no build step, no framework. The page loads
`sequences.json` once when it opens, then does all searching and filtering directly in the browser
as the person types.

**Why two files rather than one.** The page was originally a single self-contained HTML file, which
read well but left the matching rules untestable: they were closure-local functions inside an
inline `<script>`, unreachable from anything outside the browser. `search.js` now holds the pure
matching logic and nothing else — it has no state and never touches the DOM — while `search.html`
holds all the rendering. That keeps the "no build step, no framework" property intact (it's still
just a `<script src>` tag) and makes both halves testable: the matching rules directly, and the
rendering against a small stub DOM. See section 7.

**How searching works:** the search box is split into individual words as the person types (for
example, "sandhyavandana kannada" becomes two words: "sandhyavandana" and "kannada"). A sequence
is shown as a result only if it matches **every** word typed — this is why searching
"sandhyavandana kannada" returns only Kannada-language sandhyavandana sequences, not every
Kannada video on the channel and not every sandhyavandana video in every language.

Matching a single word against a sequence uses a flexible check in both directions — the typed
word can be a piece of a word in the sequence's title, or a word in the sequence's title can be a
piece of the typed word. This is what lets a search for the full word "sandhyavandana" find
sequences whose titles only ever wrote the shorter "sandhya," and what lets "kannada" match a
title that squashed it directly onto another word with no space.

Two kinds of word fall back to an exact match instead:

- **Numbers.** A plain number (like "28," from the series "28 Moorthi Stuti") must match a number
  in the sequence's title *exactly*, not as a partial piece. Without this, a search containing the
  number "2" would match "2026," which appears somewhere in nearly every title on the channel
  (it's the current year).
- **Words of one or two letters,** which are too short to narrow anything down as a partial
  match. They still match a word of the same length exactly, so a genuinely short search term
  finds its sequence rather than silently returning nothing.

The substring check above is deliberately loose in the direction of a short, specific *query*
finding itself inside a longer or run-together *title* word — "kannada" matching
"sandhyavandanakannada" is exactly the intended behavior, and a short query word is never made
stricter here, by design: typing a short query and getting back many loosely related results is
fine, because typing more narrows it down. The other direction needs one limit, though: when a
long, specific-looking *query* word turns out to contain a much shorter sequence word as a
literal substring, that short word must cover at least 40% of the query word's length to count as
a match. Without this, a short, common devotional root that happens to sit as a literal prefix of
an unrelated long word — "sri" inside "sripadraja," which is really a misspelling of
"sripadaraja" and should be found through the fuzzy check below, not the substring check — would
match every sequence that uses that root anywhere in its title, no matter how long or specific the
typed query was. The floor only ever removes a match in this one direction; it never affects a
query word matching as a substring of a longer title word, and it never affects a short query
matching loosely, which stays exactly as loose as it always was.

A word that doesn't match as a substring gets one more try: a close spelling. Titles on this
channel are handwritten and transliterated inconsistently — the same series title shows up as
"Mangala" and "Managala," or "Moorthi" and "Moorti" — so after the substring check above fails,
`wordHit` tries one more thing: is the typed word within a small number of single-character edits
(insertions, deletions, substitutions — a count known as Levenshtein distance) of a word in the
sequence's title? This is a fallback, not a replacement — it only runs when the substring check
already found nothing, and it changes nothing about the substring or exact-match rules above it.

How many edits are "close enough" depends on length, for the same reason short words are excluded
from substring matching: a short word has too few characters for a loose tolerance to mean
anything. Words under five letters get no fuzzy tolerance at all — the exact and substring rules
above are still the only way to match them. Five- and six-letter words tolerate one edit; seven
and eight letters tolerate two; nine letters and up tolerate three. The threshold is read from
whichever of the two words being compared is longer, not from the typed query word alone — a
short misspelling of a long word (for example, the seven-letter "bhagwat" for the nine-letter
"bhagavata," missing a whole syllable) needs the tolerance that word's real length earns, not the
tolerance its shorter, misspelled form would get on its own. This keeps the common single-typo
cases (an extra or missing letter, a swapped pair) working, extends the same idea to longer
compound words that are missing more than a couple of letters, and still keeps unrelated short
words — "karta" and "katha," both five letters, two edits apart — from matching each other, since
neither reaches the length a looser band requires.

This check only runs on plain Latin-letter words, on both sides of the comparison. A word
containing Devanagari (or anything outside `a-z`) skips straight past the fuzzy check — exactly as
it did before this fallback existed — because edit distance between different scripts, or between
a word and its own transliteration, doesn't measure the thing this check is for. Devanagari titles
still match exactly as they always have, through the exact and substring rules above; they simply
don't get this additional fallback, since every real misspelling driving this rule has been an
inconsistent Latin transliteration, not a Devanagari typo.

Two tradeoffs of this design are accepted rather than fixed, and are pinned down by regression
tests so a future change to these rules doesn't alter them unnoticed. First, a long query that
shares only a common root word with several unrelated titles — "mangalastaka" and the bare root
"mangala," which appears standalone in eleven unrelated sequences — still returns that broader set,
because no coverage-floor value can separate it from "sandhyavandana"/"sandhya," a case that must
keep matching: "mangala" covers a *larger* fraction of "mangalastaka" (58%) than "sandhya" covers
of "sandhyavandana" (50%). Second, the new nine-letter-and-up fuzzy band that fixes
"bhagwat"/"bhagavata" necessarily also matches four unrelated-word pairs at the same distance and
length ("vighnesha"/"ganesha," "parayana"/"pranayama," "taratamya"/"mahatmya," and
"panchanga"/"panchami") — proven unavoidable, not merely untuned, since all five pairs are
numerically identical on edit distance, word length, and shared prefix. Both tradeoffs follow the
same philosophy as the rest of this section: a broader single-word result set is acceptable,
because typing more narrows it down (for example, "vighnesha sandhi" still returns only the two
real Vighnesha Sandhi sequences).

This changes what becomes *findable* as a search result. It does not change the result itself:
`output/sequences.json` and every title in it are exactly what they always were, and this rule
never writes to them, infers a spelling, or displays anything other than the sequence's actual
recorded title. It is a second way to decide "does this typed word match this sequence," sitting
next to the substring and exact rules, not a change to the data those rules are matching against.

**"Did you mean?" — a suggestion on a dead end.** When a search matches nothing, the page offers
the closest real series as a clickable hint rather than leaving the searcher at a bare "no results"
("raghvendra" → *Did you mean SriRaghavendra Swami?*). This is a deliberately separate path from the
matcher above: `suggestGroups()` runs only after `searchGroups()` has already returned an empty set,
so loosening it cannot add a single false positive to any search that *did* match. It uses a looser
fuzzy-substring distance (`fuzzySubstringDistance()`): it slides a window of about the query word's
length across each sequence word and takes the smallest Levenshtein distance, so a correctly spelled
fragment sitting inside a longer compound word ("ragvendra" inside "sriragavendra") scores well
without the leading "sri" counting against it. A sequence is suggested only when every typed word is
within `SUGGEST_MAX_DISTANCE` (0.34 of the word's length — roughly one edit per three letters) of
some word in it, scored on the *worst* query word so a single on-target word can't drag an unrelated
series into the hint. At most three distinct categories are offered, closest first, deduplicated so
the same series name doesn't appear once per language. The bound is what keeps genuine nonsense
("zzzqqq") silent: nothing is close enough, so nothing is suggested, and the plain "no results"
message stands. Like the fuzzy fallback, this only changes what is *suggested*, never the data or
the actual match set. The page renders each suggestion as a real `<button>` styled as an inline
link (keyboard-operable, announced as a control) that loads the series name into the search box and
re-runs the search — the same interaction as a topic box.

**Accessibility.** The topic boxes are real buttons rather than clickable boxes, so they can be
reached and activated from the keyboard and are announced as controls by a screen reader. The
search field has a visible label, the result count is announced as it changes, each result table
carries a description naming its sequence, and the greys used throughout are dark enough to meet
the WCAG AA contrast ratio for small text. Full WCAG conformance would still need hands-on testing
with assistive technology and an accessibility review — this covers the issues that can be
verified from the markup alone.

**The topic boxes:** below the search bar, one small box is shown per series, labeled with its
name and its total video count across all of that series' languages (for example, "Sumadhwavijaya
(Marathi) (84)"). Boxes are sorted largest-first. Clicking a box fills the search bar with that
series' name and runs the search immediately — the searcher can then type more into the box (for
example, adding "kannada") to narrow the results further, without starting from scratch.

**View counts, and ranking multi-sequence results by them.** Every row in a result table shows its
video's view count, right-aligned next to the duration, formatted with thousands separators
(`12,500` rather than `12500`) so it reads at a glance the same way the duration column already
does. When a search matches more than one sequence, the sequences are sorted by `total_views`
(section 4.3), descending, before rendering — `searchGroups()` runs this sort as a second, separate
step strictly after the existing AND-across-words `.filter()` has already decided the match set, so
sorting can only reorder an already-settled set of results, never change which sequences are in it.
That is also why a single-match search is unaffected: sorting a one-element array is a no-op by
definition, not a special case that needed its own guard. The maintainer chose raw total views over
a recency-weighted score explicitly, so there is no decay formula, upload date, or "views per day"
anywhere in this — just the plain sum from section 4.3 and a plain descending sort. Ties are left to
`Array.prototype.sort`'s stability, which keeps `build_groups()`'s own largest-count-first,
then-alphabetical order for anything that ties on views, rather than inventing a new tiebreaker.

**The "New" badge.** A video is "new" if the current scan found it and the previous scan didn't —
not if the channel uploaded it recently, and not based on today's date. This distinction matters
because the tool is sometimes run against a backlog of videos the channel posted long ago but this
catalogue hadn't indexed yet; "new to this tool" and "new on the channel" are different facts, and
only the first one is knowable from the data this project has. The badge itself is a small,
bordered "New" span appended to the title cell of just that video's row — not a new column (most
rows will never carry it, so a whole column would waste width on every row for one that is usually
blank, which cuts directly against the mobile-width constraints below) and not a mark on the whole
sequence (an old, 100-session series that just gained one new session should flag that one row, not
relabel years of old sessions as new). See section 4.1 for how `is_new` is computed in a way that
stays reproducible — the harder design problem this feature actually posed.

**A shareable `?q=` link.** Opening `search.html?q=sumadhwavijaya` pre-fills the search box with
"sumadhwavijaya" and runs that search immediately on load, rendering the same full page (search
box, topic buttons, results) a person would see typing it by hand — never a stripped-down,
single-result view. A query-string parameter was chosen over a hash-based route
(`#/search/<term>`) because there is nothing else on this page to route to besides one search box;
a hash scheme would add `history.pushState` machinery for no capability this page needs, which cuts
against this project's explicit "no framework, no build step" goal (section 2.2). Reading it costs
one `URLSearchParams(window.location.search).get('q')` call before the existing load-then-render
flow runs, which already re-renders once the catalogue arrives — so the only change is *what*
pre-fills the box, not how loading or rendering work. A "Copy link to this search" button, styled
like a topic box and hidden until there is a query with at least one match, builds the equivalent
link back out of whatever is currently in the search box and writes it to the clipboard, announcing
success or failure through the same `role="status" aria-live="polite"` idiom the result count
already uses — so a screen reader user gets the same kind of feedback for this action as for every
other state change on the page. The link is built from the live search box value, not captured at
some earlier point, so a link shared today and opened after the catalogue's next refresh shows that
refresh's current, correctly-ranked results for the same query, rather than a frozen snapshot of
what the sharer originally saw.

**Mobile-first layout.** The page's default styling — a fluid-width body, a full-width search
box, a 16px input font (the minimum that avoids an unwanted auto-zoom on focus in mobile Safari
and Chrome) — already worked reasonably at phone widths, but three concrete problems showed up on
inspection at 375/390/414px:

- **Topic buttons were under the 44px tap-target minimum.** `6px 10px` padding at 13px font came
  to roughly 31px tall. The fix raises the padding to `12px 14px` and adds an explicit
  `min-height: 44px` with `display: inline-flex; align-items: center` to keep the now-taller
  button's text centered — a CSS-only change to the existing rule, with the font size itself left
  untouched so the contrast measurement in section 7.4 for `.topic-box .n` stays valid.
- **The results table had too little room for `Title`.** Five columns of mostly-fixed width
  (`#`, `Date`, `Min`, and now `Views`) left a real title like "Sumadhwavijaya Marathi 21st Oct
  2026" almost no space at 375px. Rather than hide a column — which would contradict the view-count
  requirement that it show "on every video row," not conditionally by screen width — a `@media
  (max-width: 480px)` rule restacks each row into a small two-line card: the title on its own line,
  and `Date`/`Min`/`Views` each on their own line below it, labeled via a `data-label` attribute
  (CSS cannot otherwise read a column's own header text to reuse it). The on-screen `<thead>` is
  hidden at this width since the labels now say the same thing per-row, but the table's existing
  visually-hidden `<caption>` still names the sequence for a screen reader, so nothing describing
  the table is actually lost. 480px, not one of the three tested widths exactly, is a conventional,
  slightly-generous phone breakpoint that covers all three with margin while leaving the existing
  table layout at tablet width and up completely untouched.
- **Forty-plus topic buttons pushed real results below the fold on a narrow screen.** Below a
  480px-wide viewport, `renderTopics()` now shows only the top `TOPIC_PREVIEW_COUNT` (8) topics —
  already in `topicTotals()`'s existing largest-first order, so this is a `slice()`, not a new sort
  — plus a "Show all N topics" toggle button, styled identically to a topic box. `window.matchMedia`
  is read fresh on every call rather than cached once, so resizing the window is picked up on the
  next render with no separate `resize` listener needed, since `renderTopics()` already re-runs on
  every search. The expanded state is a plain in-memory flag: it persists while typing (so "Show
  all" does not need re-pressing after every keystroke) but resets on reload, since persisting a UI
  preference across sessions is a different feature with its own storage questions this task did
  not ask for. On a normal (non-narrow) screen, or a catalogue small enough that every topic
  already fits under the preview count, this changes nothing — every topic renders directly, no
  toggle appears, exactly as before this feature.

Link text ("Copy link to this search"), the badge's `aria-label` ("New since the last refresh"),
and the toggle's own visible label ("Show all N topics") all follow this page's existing
accessibility pattern: real `<button>` elements, reachable and operable by keyboard, with either a
sufficiently descriptive visible label or an explicit `aria-label` where the visible text alone
would not say enough.

---

## 5. Architecture — how the pieces fit together

```
                     ┌─────────────────────────┐
  YouTube's channel  │                         │
  "Streams" page  →  │      src/fetch.py       │  → data/raw_playlist.json
                     │  (asks yt-dlp for the   │      (title, video ID,
                     │   video list, once)     │       duration, views)
                     └─────────────────────────┘
                                  │
                                  ▼
                     ┌─────────────────────────┐
                     │    src/categorize.py    │  → output/streams_master.json
                     │  (sorts each video into │  → output/catalog_meta.json
                     │   a series; works out   │  → output/CATALOG.md
                     │   a date from the title)│
                     └─────────────────────────┘
                                  │
                                  ▼ (for any video still missing a date)
                     ┌─────────────────────────┐
                     │ src/fill_unknown_       │  → data/known_upload_dates.json
                     │        dates.py         │      (fed back into categorize.py
                     │ (fetches a REAL date    │       on its next run)
                     │  for just those videos) │
                     └─────────────────────────┘
                                  │
                                  ▼
                     ┌─────────────────────────┐
                     │ src/build_sequences.py  │  → output/sequences.json
                     │ (splits each series by  │      (the file search.html
                     │  language; works out    │       actually reads)
                     │  watch order)           │
                     └─────────────────────────┘
                                  │
                                  ▼
                     ┌─────────────────────────┐
                     │      search.html        │  → what a person opens in a
                     │ (loads sequences.json,  │     browser and interacts with
                     │  searches + displays    │
                     │  it live in the browser)│
                     └─────────────────────────┘
```

Everything runs on the local machine. There is no server component and no external service
involved beyond the one-time download from YouTube in Step 1. Steps 2 through 4 can be re-run
entirely offline, as many times as needed, using the saved `raw_playlist.json` from Step 1.

---

## 6. Limitations and Possible Future Work

These are documented honestly rather than glossed over, since knowing a limitation exists is
often as useful as fixing it:

- **No video descriptions to draw on.** If the channel ever starts writing descriptions, this
  project's series-matching and date-parsing logic could be extended to use them as an extra,
  more reliable signal — today there is nothing there to use.
- **A title's stated date and a video's real YouTube upload date are not always identical.** A
  spot-check across a sample of videos found most of them one calendar day apart, almost
  certainly because a late-night stream can technically finish after midnight even though the
  title still names the day it started. The title is kept as the source of truth wherever it
  states a date; the real upload date is used only as a fallback when the title has nothing.
- **Some titles contain their own typos, and the catalog repeats them faithfully.** There are
  eight points in the catalog where a stated date disagrees with where its video sits in the
  channel's own listing. Seven of them trace to a mistyped title: `Sumadhwavijaya Marathi 4th
  June 2026` sits between videos dated the 5th and the 2nd of July, and `Manimanjari kannada
  Day24 !9th June 2026` writes "!9th" where it plainly means "19th". (The eighth is a video with
  no date in its title at all, using its real fetched upload date, which can legitimately differ
  by a day — see the point above.) These are mistakes in the source titles, not in the parsing,
  and they are left as written rather than silently rewritten: a rule that "corrected" a stated date based on
  neighboring videos would be guessing, and would quietly overwrite correct dates whenever the
  channel's listing order and the recording order genuinely differ. The watch order is unaffected,
  since sequences are ordered by listing position rather than by date (see section 4.3).
- **New videos with no date in their title will show as `"Unknown"` until `fill_unknown_dates.py`
  is re-run.** That script only fetches real dates for videos it hasn't already resolved, so it
  needs to be run again any time the catalog is refreshed with newly uploaded videos, to pick up
  any brand-new video that also happens to have no date in its title.
- **Series-matching is rule-based, not manually checked video by video.** It was validated by
  checking that only one video (out of 512) failed to match any rule, but an unusually worded
  title for an existing series could theoretically still be missed or mis-matched. Adding a new
  series, or fixing a mismatch, means adding or adjusting one line in the rule list in
  `categorize.py`.
- **Within a match tier, sequences are ranked by total view count, raw and unweighted by recency**
  (see section 4.4). Results are tiered by match quality first — exact above substring above fuzzy
  — and view count only orders sequences inside the same tier. The plain-sum, no-recency choice is
  deliberate: a sequence about to become popular but still low on views ranks below an older,
  already-popular one in the same tier until its count catches up — an accepted tradeoff, not a bug.
- **Typo tolerance is tuned for precision, so it is not exhaustive.** It catches most realistic
  misspellings but deliberately misses some — a single dropped letter in "raghvendra" returns
  nothing — and it occasionally over-matches (searching "parayana" also pulls in unrelated
  "pranayama"-adjacent results). Loosening the threshold would trade those misses for more false
  positives.
- **Accent-folding covers Latin diacritics only** (the U+0300–U+036F range). Devanagari is left
  intact on purpose, so a Devanagari term matches only when typed in Devanagari, not via its
  Latin romanisation.

---

## 8. Keeping it current

The channel keeps streaming, so a catalogue built once is wrong soon after. Two things address that.

**The page says how current it is.** `output/catalog_meta.json` records the date the channel was
scanned and the date the next scan is due, and `search.html` shows both under the heading — "512
recordings · channel last scanned 29 December 2026 · next scan due 12 January 2027". Once that due
date passes, the wording changes to say the scan is overdue and that anything newer is missing, so a
reader can tell a stale catalogue from a complete one without having to check the commit history.

The scan date is deliberately read from the timestamp `yt-dlp` records **inside** the saved playlist
at fetch time, not from the clock when the build runs. That keeps every output file a pure function
of its input, which is what lets `make verify-catalog` rebuild the catalogue and assert the committed files still
match — a `datetime.now()` anywhere in the output would make that check fail on every run and it
would have to be abandoned.

**The refresh has a runbook.** [REFRESH.md](REFRESH.md) (in `docs/`) lists the steps and, more usefully, the five
things to check afterwards that no test can judge: whether a new video failed to match any series
rule, whether a new title defeated the date parser, whether the scan date actually moved, whether a
sequence lost its order, and whether the diff is the size it should be. It also records the
known-good numbers from the last scan as a baseline, so "more changed than I expected" is a question
that can actually be answered.

---

## 7. Testing

### 7.1 What is tested, and why it is tested that way

The tests are shaped by where this project actually got things wrong. Four videos in an earlier
version of this catalog carried dates that were simply incorrect — not missing, not approximate,
but wrong — and all four came from the same file: the title-parsing rules in `categorize.py`. So
that is where the tests are densest.

`tests/test_categorize.py` opens with a class called `RegressionTests` holding one named test per
date this catalog once reported incorrectly, each asserting the correct value and explaining in its
docstring what went wrong. If any other test in this project were ever deleted, these are the ones
to keep. The rest of the file covers the parsing rules more broadly: every way the channel writes a
date, every month name and abbreviation, the "Day N" session-label rule and the cases it must *not*
fire on, the year-carry-backward walk including its year-boundary and jitter behavior, and the
series-matching rules where one keyword has to beat another.

`tests/test_build_sequences.py` covers the language split — the thing that makes a sequence a
sequence. Its central case is a single category taught in three languages, which must come out as
three separately numbered tracks, plus the inverse: a category that already names its own language
must *not* be split into two identically labelled groups.

`tests/test_pipeline.py` runs the real `categorize` and `build_sequences` steps over the real saved
`data/raw_playlist.json`, writing into a temporary directory so nothing committed is disturbed. It
asserts the properties a reader of the catalog would care about rather than exact contents: every
raw entry becomes exactly one row, video IDs are unique, no date is left as a guess, no date sits
in the future relative to the newest video, every video appears in exactly one sequence, sequence
numbering is contiguous, and no two sequences share a label. It also pins the four corrected dates
a second time, this time end to end.

`tests/search_logic.test.mjs` tests `search.js` directly, including the cases that motivated its
odd-looking rules: a bare `"2"` must not match `"2026"`, and a one or two letter word must not
match by substring. The second half of the file runs real searches against the committed
`sequences.json`, so a change to the catalog that breaks a search a person would actually type is
caught.

`tests/page_render.test.mjs` covers the page's own script. It runs the real inline script against a
small stub DOM implementing only the handful of methods that script uses, then asserts on the
structure produced — that topic controls are real `<button>` elements with accessible labels and
click handlers, that result rows come out in watch order, that links carry
`rel="noopener noreferrer"`, that each table has a screen-reader description and `scope="col"`
headers, that a hostile title is written as text rather than markup, and that a failed load explains
how to fix it. The stub is deliberately dumb: if the page starts using a DOM method it does not
implement, the test fails loudly rather than passing on a silent no-op. It also stubs
`window.location` (for the `?q=` deep link), `window.matchMedia` (for the narrow-viewport topic
truncation), and `globalThis.navigator.clipboard` directly (the copy-link handler reads the real
Node global, not the `window` stub, since `navigator` is never one of the parameters the inline
script is run with) — each stub exists only because a corresponding feature now reads that global.

`tests/browser_check.mjs`, the one suite that drives a real browser, is where the things a stub DOM
cannot prove get checked: that the search box is actually pre-filled and a search actually runs when
Chrome navigates straight to a `?q=...` URL, and that every `.topic-box` and the copy-link button
measure at least 44×44px by real `getBoundingClientRect()` layout at 375px — a stylesheet can be
read and still be wrong about what it produces once the cascade and box model are both involved,
which is the same reasoning section 7.4 already gives for measuring contrast from computed styles
rather than from the CSS source.

`tests/browser_check.mjs` then loads the page into a real Chrome, which is the only way to check the
things a stub cannot represent. It types into the search box and confirms the rendered results are
all one language; tabs from the search field and confirms focus lands on a topic button that
announces itself, presses Enter and confirms the search runs and focus returns to the box so the
query can be narrowed; confirms the screen-reader table caption really does measure as visually
hidden rather than merely carrying the class that should hide it; confirms the focus ring is actually
visible in computed styles; checks for horizontal overflow at 1200, 768 and 375 pixels wide; watches
the console and network for errors; and measures contrast from computed styles (section 7.4). It
also writes a screenshot, which is how the page was eyeballed rather than assumed.

### 7.2 Choices worth explaining

**No test framework.** The Python tests use the standard library's `unittest` and the JavaScript
tests use Node's built-in `node --test`. Both ship with their runtime, so the whole suite runs on a
fresh clone with nothing installed. That is a deliberate match to this project's zero-dependency
stance (section 3) — adding `pytest` would be more idiomatic in isolation, but it would make the
README's "no package install step" claim untrue for a small gain.

**Two layers for the page, and no browser library for either.** The page is checked twice, at
different costs. `tests/page_render.test.mjs` runs its script against a stub DOM of around 120
lines — fast, dependency-free, part of every `make check`, and enough to catch a broken selector or
a missing accessibility attribute. What it cannot do is prove a real browser paints the result
correctly, because it has no CSS engine and no layout.

So `tests/browser_check.mjs` covers that, also without a dependency. Instead of pulling in
Playwright or `jsdom` — by a wide margin the heaviest thing in the project, for one file — it drives
Chrome over the DevTools Protocol using Node's built-in `WebSocket`, and serves the folder from a
small built-in HTTP server. That buys a real CSS engine and real layout, which is what makes
section 7.4 possible.

**A separate `make test-browser`, outside `make check`.** The browser check needs Chrome installed,
which the other checks do not need, so it is its own target (`make test-browser`), kept out of `make check`. Keeping
it out of `make check` means the everyday command still runs anywhere with no browser.

**A freshness check instead of golden files.** Rather than committing expected output files and
diffing against them, `make verify-catalog` regenerates `output/` from the saved playlist and fails if the result
differs from what is committed. This catches the two failure modes that matter — a code change that
silently alters the published catalog, and committed output that has drifted from the code that
produced it — without a second copy of the data to keep in sync.

### 7.3 Running them

```bash
make check          # lint, type-check, both suites, catalog freshness — the everyday command
make test-browser   # the real-browser check, including contrast (needs Chrome)
make typecheck      # mypy --strict
make lint           # ruff
```

### 7.4 Contrast, measured rather than calculated

The greys on this page were originally chosen by computing WCAG ratios by hand, which is both
error-prone and unverifiable — and it cannot account for the cascade, since what a reader sees is the
*computed* colour after inheritance, not the value written in the stylesheet.

The browser check now measures it properly. It walks every element that renders its own visible text,
reads back the computed `color`, resolves the effective background by walking up ancestors until it
finds something opaque, reads the computed font size and weight to decide whether WCAG's "large
text" allowance applies (3:1 rather than 4.5:1), and computes the ratio from relative luminance.
Elements that are visually hidden — the screen-reader table captions — are skipped by their measured
box size rather than by name, so a future hidden element is handled without touching the check.

At the time of writing this measures 449 text-bearing elements, collapsing to 19 distinct
colour/size/weight pairs, and every one clears its AA threshold. The tightest is the video count
inside a topic button at 5.05:1 against the button's own `#f7f7f7` fill, comfortably above the 4.5:1
it needs. Fifteen of the nineteen also clear the stricter AAA threshold. The check fails the build if
any pair drops below AA, so a future colour change cannot quietly regress this.

### 7.5 What is still not covered

- **`fetch.py` and `fill_unknown_dates.py` against YouTube.** Both shell out to `yt-dlp` and need
  network access and browser cookies, so neither is exercised by the test suite. Their argument
  handling and error paths are simple and readable; their happy paths are verified by the fact that
  `data/raw_playlist.json` and `data/known_upload_dates.json` exist and are consumed by everything
  downstream.
- **Screen readers.** The markup is checked for the attributes assistive technology depends on -
  accessible names, table descriptions, header scopes, focus order - but nothing drives an actual
  screen reader. Confirming the page is genuinely pleasant to use with one still needs a person and
  the real software.
- **Browsers other than Chrome.** The browser check drives Chrome or Chromium. The page uses no
  Chrome-specific APIs, but Firefox and Safari are not exercised.

---

## 9. Reading the whole channel, not one tab

The catalogue originally covered only the channel's Streams tab, 342 recordings. That turned out to
be a real gap rather than a scoping choice: YouTube splits this channel's recordings across
`/streams` (live sessions, 379) and `/videos` (regular uploads, 133), and the second tab is not
incidental.

### 9.1 What was missing

- **Bhagavata Saroddhara — 118 videos, sessions 1 to 112, no gaps, about 101 hours.** The channel's longest
  and most complete series, larger than anything on the Streams tab, and entirely absent from the
  catalogue.
- **Eleven more Pratah Sankalpa Gadya sessions.** This is the worse of the two problems, because it
  was not merely missing — it was actively misleading. That series is split across both tabs:
  sessions 1, 2, 3, 4, 7, 9-14, 17, 18 and 23 are live streams, while 6, 8, 15, 16, 19-22 and 24-26
  are regular uploads. The catalogue presented the 14 it could see as a complete numbered sequence,
  so a viewer following it hit a wall after session 4 with no indication that session 6 existed
  somewhere else.
- **Three videos from 2015**, which pushed the catalogue's earliest recording back from February 2021.

### 9.2 Two lists, one ordering

The tabs are separate lists. Each is newest-first within itself, but position 5 of one has no
relationship to position 5 of the other, so there is no single channel-wide position to sort by — and
because one series spans both tabs, its videos genuinely need ordering against each other.

`categorize.py` handles this with a **stable merge on date**, in `merge_sources()`. Two properties
follow, and both are deliberate:

- **Within a tab, the relative order is exactly what the channel listed.** That is kept because a
  handful of titles state a date contradicting their position, and the position is usually the more
  trustworthy of the two. Sorting everything by date outright would reorder those wrongly.
- **Across tabs, the date decides**, because it is the only signal the two lists share.

A video with no usable date inherits the date of the last dated video above it in its own tab, so it
stays beside its neighbours rather than collapsing to one end of the catalogue. The year-carry-backward
pass (section 4.2.2) also runs per tab, since carrying a year from the end of one list into the start
of another would compare unrelated positions.

### 9.3 A third ordering signal: the session number

Merging exposed something the Streams-only catalogue never had to face. Bhagavata Saroddhara is
listed by the channel in an order that **contradicts its own session numbers in ten places**, and
several of its dates carry typos — one reads `3oth Nov` with a letter *o*, and a `15th Feb 2024` sits
between December 2024 and February 2025 and plainly means 2025. Neither the listing order nor the
dates can be trusted for this series.

But its titles number every session, 1 to 112, with no gaps. That is the teacher's own statement of
the order, which beats anything this project could infer from position or date. So `order_videos()`
in `build_sequences.py` uses the session number **when every video in a sequence states one**, and
falls back to merged channel position otherwise.

Requiring it on *every* video, rather than most, is the safe choice: a sequence mixing numbered and
unnumbered videos would be sorting on two incomparable keys. In practice five sequences qualify —
including the two that needed it most, Bhagavata Saroddhara and the reassembled Pratah Sankalpa
Gadya — and the other seventy are unaffected, so the change is narrow by construction.

Parsing the number needs the same care as parsing dates, for the same reason: `Day 6` is session six,
but `Final Day 24th June` is a date that happens to follow the word "Day". The ordinal suffix tells
them apart. The first version of that pattern had a subtle bug worth recording — the regex engine
backtracked to a shorter digit run to satisfy the ordinal guard, matching just the `2` of `24th` and
reporting session 2. Requiring the number not to be followed by another digit fixes it, and
`SessionNumberTests` pins the case.

### 9.4 Two things the wider catalogue exposed

**Non-Latin text was silently dropped from the search index.** The /videos titles carry Devanagari
section names — `अध्यात्मप्रकरण`, `ब्रह्मोपदेशप्रकरण` — and the tokenizer matched `[a-z0-9]+`, so
those words never reached the index and could not be searched for at all. Widening it to letters and
digits in any script was the obvious fix, and it was wrong on its own: Devanagari builds a syllable
from a consonant plus combining marks, and matras and the virama are not alphanumeric, so
`अध्यात्मप्रकरण` shattered into `अध य त मप रकरण` — five fragments that match nothing a reader would
type, while polluting the index. Combining marks have to count as part of a word. Python's `re` has
no `\p{M}`, so `normalize_words()` checks the Unicode category directly; `search.js` uses
`[\p{L}\p{N}\p{M}]`. The two must stay in step, since one builds the index and the other parses
the query, and `NormalizeWordsTests` pins the behaviour on both sides.

**A video listed on both tabs would have been counted twice.** It does not happen on this channel
today — checked, zero overlap — but the tabs are YouTube's data, not ours, and a duplicate would show
up as an inflated count and the same video twice inside its series, which is easy to publish and hard
to notice. `merge_tabs()` now keeps the first occurrence and renumbers positions so no gap appears.

### 9.5 What the merge did NOT change

Verified rather than assumed:

- **No existing video changed category.** The four new rules matched only new content.
- **Uncategorized stayed at one video** — the same `Marathi saturday 10th April` as before.
- **Neither tab was reshuffled internally** by the merge; a test asserts each tab's relative order
  survives.
- **The repository was not renamed.** The published URL is in circulation, so the name stays even
  though the catalogue now covers more than streams. Only the page heading and generated document
  titles were reworded.

---

## 10. Content decisions taken with the channel

Some problems in the catalogue are not code problems. They were put to the channel and settled by it,
and this section records what was decided and why, so nobody quietly reverses it later.

### 10.1 An assumed language, stated as assumed

220 videos name no language anywhere in their titles - 118 of them the whole Bhagavata Saroddhara
series. Leaving them in a separate "Language not stated" group was accurate but not much use to a
reader trying to find Kannada teaching.

The channel confirmed Bhagavata Saroddhara is Kannada, and that Kannada is the right assumption
elsewhere. So `resolve_language()` now works down a ladder, from what the source states to what the
catalogue infers:

1. the category name states it, e.g. "Manimanjari (Kannada)";
2. the title states it, including known misspellings;
3. the channel has confirmed it for the whole series;
4. the title carries Marathi grammar without naming the language;
5. nothing identifies it, so Kannada is assumed.

Only the first three are read from the source. Steps 4 and 5 are inferences, and the label says so -
"Pratah Sankalpa Gadya (Kannada, assumed)". This is a real change to the project's "never guess"
rule, made deliberately and at the channel's direction, and the way it is kept honest is that the
guess is never hidden.

Getting the grouping right took a second attempt worth recording. The first version treated "assumed"
as part of a sequence's identity, so an assumed-Kannada run stayed separate from a stated-Kannada one
— the intent being that a guess should not quietly swell a run the channel had actually named. The
effect on a reader was worse than the problem it solved: **thirteen** categories came out as two
groups of the same language, "Deva Pooja (NKHK) (Kannada)" sitting directly above "Deva Pooja (NKHK)
(Kannada, assumed)", which reads as two different series. It also defeated the `swamincha` marker
entirely: that marker exists to reunite two videos of one series, and it correctly identified the
language, only for the assumed flag to split the pair straight back apart.

So the flag is now recorded per video and never used to group. A sequence is labelled
"(Kannada, assumed)" only when *nothing* in it names a language; where some videos state it and
others do not, the label reads plainly and a note carries the detail — "5 of these 18 videos do not
name a language; Kannada is assumed for them." That took 73 sequences down to 55, with no series
split by an assumption, and the disclosure is still there for anyone who wants it.

Step 4 deserves a note on restraint. It would be easy to build a long list of Marathi word endings
and infer a language from grammar across the whole catalogue. There is exactly one marker,
`swamincha`, a Marathi possessive, and it is there because two videos of one series carry it while
only one of them also says "Marathi" - so without it that pair splits in half. Candidates like
`ancha` were tested and rejected for matching "Panchanga" and "Panchami". The list is evidence-driven,
not a general-purpose language detector.

### 10.2 Notes instead of hiding things

Four oddities came out of the content audit: a session the channel never posted, a session uploaded
twice, two different recordings sharing one number, and one class uploaded as five short parts. The
channel's answer in each case was the same - show everything, and explain it.

So `sequence_notes()` derives a short note per sequence from the data itself rather than from a
hand-written list, which means the notes stay true as the channel grows. It distinguishes cases that
look alike but are not: two uploads with the same date and length are a duplicate upload ("either
copy will do"), two with different dates are different recordings ("one of them may be numbered
wrongly"), and consecutive part numbers are one class in several files ("uploaded in 3 parts, listed
here in order"). Notes appear below the video list, where they are read after the thing they explain.

A sequence needs at least four numbered sessions, and most of its videos numbered, before notes are
generated at all: below that a "gap" is far more likely to be an unnumbered title than a missing
video, and a confident note about a missing session would be wrong.

### 10.3 Short videos are kept

Nine videos run under three minutes and sit inside real series - almost certainly streams that failed
on starting. The channel chose to keep them in sequence rather than hide them, on the grounds that a
catalogue should show what is there. They are left in place and not flagged.

### 10.4 Categories merged

Four buckets were split by wording rather than by subject, which made the topic list harder to read
than the data warranted:

- "Dhyana", "Anusandhana" and "Anusandhana + Dhyana" - one, four and two videos - became
  **Dhyana & Anusandhana (NKHK)**. One strand of teaching, three near-empty categories.
- "SriJayateertha (Teekacharya) Charitra" and "SriJayateertha Swamiji (Charitra/Mahima)" became
  **SriJayateertha (Teekacharya) Charitra & Mahima**. Teekacharya is Jayateertha's title, not a
  different person, so these were the same subject under two names. The *stuti* stays separate: a
  hymn is not a life story.
- "NKHK (Other)" and "NKHK Satsanga (Other)" - eight videos each - became **NKHK Satsanga & Other
  Talks**. Two catch-alls distinguishable only by whether a title used the word "satsanga".

That took 44 categories to 40, and exactly the intended 33 videos moved.
