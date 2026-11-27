# Avizatus demo

A small space-themed project to try Avizatus on: 22 files (photos, a video, illustrations, sounds), some fine, some
deliberately broken, with a licence ledger (`licenses.json`) that Avizatus keeps. Start with
[`assets/about/avizatus-intro.mp3`](assets/about/avizatus-intro.mp3): 23 seconds on what Avizatus does. Or open the
[live, read-only snapshot](https://xtt7even.github.io/avizatus/) made from this folder with `export`.

> **What's real and what's invented.** Ten files are real, with real licences and authors: the voice line and a sound
> effect made with ElevenLabs for this demo, five NASA photos and a video made from one of them (public domain, via
> Wikimedia Commons), a photo from Unsplash, and a recording from Freesound. Everything else is a placeholder with an
> invented licence. Invented files come from **fictional services** on `.example` domains (reserved, so they can't
> belong to anyone) or from `example.org`, and their authors are marked "fictional". No real company is credited with
> a file it didn't make.

## Run it

```bash
cd demo
node ../src/cli.ts serve      # the page: http://127.0.0.1:4600
node ../src/cli.ts check      # every problem, each with its fix
node ../src/cli.ts policy     # the project's level and what doesn't fit it
```

Node ≥ 22.18. ImageMagick and ffmpeg, if installed, make the thumbnails.

![The page on opening: every file, a prompt for the seven that need attention, and the project's level in the sidebar](screenshots/overview.png)

## The real files

| File | Licence | What it shows |
|---|---|---|
| `about/avizatus-intro.mp3`, `audio/whoosh.mp3` | ElevenLabs, Starter plan | Made for this demo. Starter is a paid plan, so commercial use is confirmed and the files can ship here. The voice is Matilda, one of ElevenLabs' own |
| `photos/earthrise.jpg`, `blue-marble.jpg`, `aldrin-moon.jpg`, `saturn-equinox.jpg`, `iss.jpg` | Public domain, Commons | Licence, author and title fetched from Commons. Resized for the demo, so recorded with `--changes` |
| `video/earthrise-zoom.mp4` | Public domain, Commons | A video, with a thumbnail and a player in the page; made from Earthrise, so the record names the original and the change |
| `photos/milky-way-lake.jpg` | Unsplash | A site with one licence for everything: the licence and its restrictions come from `services.json`, and the record notes that the site grants it on the uploader's word |
| `audio/launch-rumble.mp3` | CC0, Freesound | A site where each file has its own licence. A night launch at Cape Canaveral, recorded by felix.blume |

## The fictional services

A project can add its own services to the database, under `services` in its `licenses.json`: a company's stock
library, a licence it bought. The demo uses that for four invented ones:

| Service | Kind | Files |
|---|---|---|
| **Lumenstock** (`lumenstock.example`) | one licence for the whole site | `photos/nebula-poster.jpg`: the URL alone sets the licence |
| **Hertzbank** (`hertzbank.example`) | a licence per file | `audio/radio-static.mp3`, `audio/airlock-hiss.mp3` |
| **Voxwave** | AI audio, free and studio plans | `audio/orbit-loop.mp3` (studio: fits), `audio/launch-anthem.mp3` (free: doesn't fit) |
| **Pictomat** | AI images | `illustrations/rocket-poster.png`, Pro plan |

`photos/astronaut-sketch.jpg` (CC BY) and `photos/observatory-dome.jpg` (CC BY-SA) are invented too, from
`example.org`, and `illustrations/orbit-diagram.svg` is own work, drawn for the demo.

## Broken on purpose

| File | Problem |
|---|---|
| `audio/radio-static.mp3` | CC BY-NC: no commercial use, which doesn't fit a commercial project |
| `audio/launch-anthem.mp3` | Voxwave's **free** plan: no commercial use, and it must say "made with Voxwave" |
| `photos/observatory-dome.jpg` | CC BY-SA: the project rules out share-alike on top of its level |
| `photos/old-star-chart.jpg` | Licence unknown |
| `audio/airlock-hiss.mp3` | Edited after it was recorded: the hash no longer matches |
| `illustrations/old-logo.png` | Recorded, then deleted |
| `photos/untracked-snapshot.jpg` | In `assets/`, but never recorded |

![The details panel for astronaut-sketch.jpg: what the licence allows, the record, and both credit lines](screenshots/details.png)

## The level

The demo is a **Commercial** project, so files that can't be used commercially or edited don't fit, and it also rules
out share-alike. Every licence's terms still apply either way; the level only sorts which files fit.

```console
$ node ../src/cli.ts policy
this project: Commercial, also ruling out share-alike   (levels: noncommercial, commercial, strict)
  ✕ doesn't fit, ✓ fits                                files
  ✓ needs-credit         needs a credit                 4
  ✕ non-commercial       no commercial use              2
  ✓ commercial-unclear   commercial use unclear         0
  ✕ no-edits             no edits allowed               0
  ✕ share-alike          share-alike                    1
  ✓ ai-generated         AI-generated                   5
3 files don't fit:
  assets/audio/launch-anthem.mp3: no commercial use
  assets/audio/radio-static.mp3: no commercial use
  assets/photos/observatory-dome.jpg: share-alike
```

In the page, click **Edit** next to the level, then **Strict** (or run `policy --level strict`), and
`astronaut-sketch.jpg` turns red too, because it needs a credit. Click the ✓ in front of *AI-generated*, and the five
generated files join it.

## What an agent sees

`add` prints everything the licence asks for. For a site with one licence, the URL is enough:

```console
$ node ../src/cli.ts add assets/photos/nebula-poster.jpg --source "https://lumenstock.example/pictures/nebula-poster-2207"
assets/photos/nebula-poster.jpg
  licence   Lumenstock Licence (Lumenstock), few conditions, the site's own licence
  service   Lumenstock (terms checked 2026-11-27)
  note      Lumenstock grants this licence on the uploader's word; it can't prove the uploader owned the work
  must      Don't resell it unchanged (prints, stock)
  verify    a picture marked Archive on its page is CC0 instead: re-run with --license CC0-1.0
```

For a generator, the plan named in the source decides:

```console
$ node ../src/cli.ts add assets/audio/launch-anthem.mp3 --license generated --source "Voxwave, free plan"
assets/audio/launch-anthem.mp3
  licence   AI-generated (generated), limits use
  service   Voxwave (terms checked 2026-11-27)
  must      Say "made with Voxwave" wherever it plays
  ! doesn't fit this project (no commercial use): don't use the file here; tell a human
```

`check` lists every problem with the command that fixes it, and the page's **Copy agent task** button turns them
into one instruction to paste to an agent. [CREDITS.md](CREDITS.md) is what `credits` generated from the ledger.

![The gallery: the intro, NASA photos, the video, placeholders and sounds, with a red dot on each file that needs attention](screenshots/gallery.png)

## Try fixing it

Run the fixes from `check`, or paste the agent task to an agent, and watch the page update. Nothing in the demo is
marked reviewed: that's a person's check, so try **Mark reviewed** on a real file once you've compared it with its
page. To start over:

```bash
git checkout -- . && git clean -fd .   # from demo/: restores the demo as committed
```
