# Sripad K — Video Catalogue

**A free, simple way to watch the 512 recorded classes on the
[Sripad K](https://www.youtube.com/@sripadk8492) YouTube channel in the right order.**

### ▶ [Open the page](https://balaji4aws.github.io/sripad-streams-catalog/search.html)

![The search page, showing a search box and every series listed as a topic you can pick](docs/img/landing.png)

---

## Why this exists

The channel has 512 classes recorded since 2015, taught in Kannada, Marathi and English. Most of
them are part of a *series* — one topic taught over many weekly sessions.

The trouble is that YouTube just lists everything newest-first, with no playlists. So the sessions
of a single series end up scattered among hundreds of other videos, and nothing tells you which one
comes first or what to watch next. When a series was taught in two languages, those sessions get
mixed together too.

Even searching on YouTube doesn't really help — one search brings back dozens of unrelated videos,
in three languages, in no useful order.

## What it does

This page sorts all that out. Type a topic, and it shows you the matching series as a clean,
numbered list, in the order the classes were taught — each row linking straight to the video:

![Searching "bhagavata" returns the whole series as a numbered list, 1 to 118, each with its date and a link to the video](docs/img/results.png)

Now you always know where to begin and what comes next. Each language is listed on its own, so a
Kannada series and its English version don't get tangled together. Every item links straight to the
video on YouTube.

## How to use it

[Open the page](https://balaji4aws.github.io/sripad-streams-catalog/search.html) and start typing
the name of a topic or a series. That's it — nothing to download, nothing to sign in to, and it's
free.

## A note on accuracy

The only information available is the title of each video, and those were typed by hand, so they are
not always consistent. The rule followed here is simple: **never guess.** If a title doesn't give a
full date, only what it does give is shown. If a title has a typo, it is left as written rather than
quietly changed. And where a video doesn't say which language it is in, it is marked "assumed" — so
you can tell an educated guess from a fact.

A few small things to be aware of:

- A handful of videos show a date that looks slightly out of order. That's a typo in the original
  title; the watch order itself is still correct.
- About a hundred videos don't state their language, so they are labelled "Kannada, assumed".
- One video doesn't belong to any series and sits on its own.

## Author and licence

Built by **Balaji Venkatesh** (balaji4aws@gmail.com), and free to use under the
[MIT licence](LICENSE).

The classes themselves belong to the Sripad K channel. This is an independent, unofficial index,
made with appreciation for the teaching it points to.

---

*Curious how the catalogue is generated and kept up to date? The technical details and the design
decisions behind them are in [docs/DESIGN.md](docs/DESIGN.md) and [docs/REFRESH.md](docs/REFRESH.md).*
