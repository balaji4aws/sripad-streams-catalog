# Sripad K — Video Catalogue

**A free, simple way to watch the 512 recorded classes on the
[Sripad K](https://www.youtube.com/@sripadk8492) YouTube channel in the right order.**

### ▶ [Open the catalogue](https://balaji4aws.github.io/sripad-streams-catalog/search.html)

![Animated demo: typing a topic into the search box and getting the whole series back as a numbered, watch-in-order list](docs/img/demo.gif)

---

## What did I build?

A simple web page that turns the Sripad K YouTube channel into something you can actually watch in
order. It:

- takes every class on the channel and sorts it into clean, series-by-series lists;
- lets you type a topic and get the whole series back, numbered from the first session to the last;
- links each video straight to YouTube, so you just click and watch.

## Why I built it?

The channel has 512 classes recorded since 2015, taught in Kannada, Marathi and English. Most of
them are part of a *series* — one topic taught over many weekly sessions.

The trouble is that YouTube just lists everything newest-first, with no playlists. So the sessions
of a single series end up scattered among hundreds of other videos, and nothing tells you which one
comes first or what to watch next. When a series was taught in two languages, those sessions get
mixed together too. Even searching on YouTube brings back dozens of unrelated videos, in no useful
order.

I wanted to be able to pick a topic, start at session 1, and simply work through it — so I built
this.

## How to use it?

[Open the catalogue](https://balaji4aws.github.io/sripad-streams-catalog/search.html) and start typing
the name of a topic or a series — or pick one from the list of topics. That's it: nothing to
download, nothing to sign in to, and it's free. Every result links straight to the video on YouTube.

## Product Features

- **Watch-in-order lists.** Each series is numbered from the first session to the last, so you
  always know where to begin and what comes next.
- **Browse by topic.** Not sure what to search for? Pick from the list of topics, each showing how
  many videos it has.
- **Forgiving search.** Typos and misspellings still find the series — "bhagwat saroddara" lands on
  Bhagavata Saroddhara.
- **Narrow as you type.** Add a word — a language, or a second keyword — and the results filter
  down to what you meant.
- **Most-watched first.** When several series match, the most-viewed ones are listed first.
- **Languages kept apart.** The Kannada run of a series never gets mixed into the English or
  Marathi one.
- **Full details at a glance.** Every video shows its date, its length, and its view count.
- **"New" markers** on the videos added since the last update, so you can spot what's fresh.
- **Honest about gaps.** Where a session was never posted, or the same one was uploaded twice, the
  series says so instead of quietly renumbering.
- **Tells you how current it is.** It shows when the channel was last scanned and when the next one
  is due — and warns you when a refresh is overdue, so you know if anything recent is missing.
- **Shareable links.** "Copy link to this search" gives you a link that reopens the very same
  results for someone else.
- **Private, no tracking.** The page loads only its own data — no analytics, no third-party calls —
  and every video link goes straight to YouTube, nothing copied or re-hosted.
- **Accessible everywhere.** Works on a phone, is fully keyboard-navigable, and meets WCAG-AA
  colour contrast.

## Repo structure

| Path | What's in it |
|------|--------------|
| `search.html` | The page you open — the search interface itself |
| `search.js` | The search and matching logic behind the page |
| `src/` | The scripts that build the catalogue from the channel's video list |
| `data/` | The raw list of videos pulled from the channel |
| `output/` | The generated catalogue the page reads, including a plain browsable list — [CATALOG.md](output/CATALOG.md) |
| `docs/` | How it works and how it's kept up to date — [DESIGN.md](docs/DESIGN.md), [REFRESH.md](docs/REFRESH.md) |
| `tests/` | Automated checks for the catalogue and the page |

## Caution Notes

The only information available is the title of each video, and those were typed by hand, so they are
not always consistent. The rule followed here is simple: **never guess.**

- If a title doesn't give a full date, only what it does give is shown.
- If a title has a typo, it is left as written rather than quietly changed — so a few videos may
  show a date that looks slightly out of order. The watch order itself is still correct, because it
  comes from the session numbers, not the dates.
- About a hundred videos don't say which language they are in, so they are labelled "Kannada,
  assumed" — an educated guess, clearly marked as one.
- One video doesn't belong to any series and sits on its own.

Why each of these choices was made — and the bugs that shaped them — is spelled out in full in
[docs/DESIGN.md](docs/DESIGN.md).

Built by **Balaji Venkatesh** (balaji4aws@gmail.com), and free to use under the
[MIT licence](LICENSE). The classes themselves belong to the Sripad K channel — this is an
independent, unofficial index, made with appreciation for the teaching it points to.
