# Sripad K — Video Catalogue

**The [Sripad K](https://www.youtube.com/@sripadk8492) YouTube channel has 512 recorded classes and
no playlists. This turns them into something you can actually watch in order.**

### ▶ [Open the search page](https://balaji4aws.github.io/sripad-streams-catalog/search.html)

---

## Why this exists

The channel has 512 devotional classes going back to 2015, in Kannada, Marathi and English. They are
taught as *series* — one subject spread over dozens of weekly sessions.

But YouTube shows them as one long list in upload order, with no playlists. So:

- A single series of 118 sessions is scattered among all 512 videos.
- Nothing tells you which session is first, or what to watch next.
- Some series were taught more than once in different languages, all mixed together.

Searching on YouTube doesn't help either: type "sandhyavandana" and you get dozens of videos from
unrelated series, in three languages, in no useful order. If you just want to start at the beginning
and work through, you can't.

## What it does

Open the page, type a topic, and you get each matching series as a **numbered, in-order list**:

```
Bhagavata Saroddhara (Kannada)          118 videos, watch in order below
   1/118   2023-04-08   Day 1 - Bhagavata Saroddhara - Shloka 1
   2/118   2023-04-15   Day 2 - Bhagavata Saroddhara - Shloka 2-3
   3/118   2023-04-22   Day 3 - Bhagavata Saroddhara - Shloka 4
   ...
```

You always know where to start and what comes next. Each language is kept separate, so the Kannada
run of a series doesn't get mixed into the English one. Every link goes straight to the video on
YouTube — nothing is copied or re-hosted.

## How to use it

Just [open the page](https://balaji4aws.github.io/sripad-streams-catalog/search.html) and start
typing. There is nothing to install and nothing to sign in to.

## How it's built (for the curious)

The only thing the channel gives is each video's *title* — every description is empty, and the
titles are handwritten and inconsistent. A few small scripts read those titles, sort the videos into
series, work out each video's date and the right watch order, and save the data the search page
reads.

One rule runs through all of it: **never guess.** A date keeps only the precision the title actually
gives, a typo is shown as written rather than quietly "corrected", and where a video's language
isn't stated it is labelled **"Kannada, assumed"** — so you can always tell what was written down
from what was worked out.

The full reasoning, including the decisions that turned out wrong at first, is in
**[docs/DESIGN.md](docs/DESIGN.md)**.

## What it doesn't do perfectly

- **220 videos don't state their language.** The 118-session Bhagavata Saroddhara series is
  confirmed Kannada; the other 102 are a labelled guess ("Kannada, assumed", and one "Marathi,
  assumed").
- **A few dates look out of order**, because those titles contain typos — reproduced as written, not
  corrected. Watch order is unaffected: it comes from session numbers, not dates.
- **One video** matches no series and sits in a catch-all.

## For developers

No dependencies — the scripts use only the Python standard library, and the page is plain HTML, CSS
and JavaScript with no build step.

```bash
python3 src/fetch.py               # download the video list from the channel
python3 src/categorize.py          # sort into series, work out dates
python3 src/build_sequences.py     # work out watch order
make serve                         # then open http://localhost:8000/search.html
```

To refresh the catalogue with newly uploaded videos, follow
**[docs/REFRESH.md](docs/REFRESH.md)**.

## Author and licence

Built by **Balaji Venkatesh** (balaji4aws@gmail.com). Code is [MIT licensed](LICENSE).

The recordings remain the channel's, and the catalogue data in `data/` and `output/` is derived from
the channel's public listing. This is an independent, unofficial index, made with appreciation for
the teaching it points to.
