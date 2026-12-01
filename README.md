<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/avizatus-wordmark-on-dark.svg">
    <img src="brand/avizatus-wordmark-on-light.svg" alt="Avizatus" height="40">
  </picture>
</h1>

Avizatus keeps the licences of a project's third-party files (photos, scans, fonts, music, sound effects, video) in
one place: what each licence is, who made the file, where it came from, when, and what was changed. Agents fill it in
as they bring files in; months later you look it up here instead of digging through old tabs and chats.

> **What it isn't.** Avizatus is a record, not legal advice. It can't tell you whether you may use a file: that
> depends on the licence's own text, on how you use the file, and sometimes on things no tool knows. Its summaries
> (what a licence asks, which files fit your project) point you to what to check; the licence decides. When in doubt,
> ask the rights holder or a lawyer.

Each project keeps a `licenses.json`: per file, the licence, author, source page, retrieval date, a hash and any
changes. From that the tool works out:

- **What the licence asks**: few conditions (public domain, CC0, own work), conditions to meet (a credit for CC BY, a
  generator's plan, a bought licence), limits on use (BY-SA, NC, ND), or terms unknown.
- **Obligations**: what each licence makes you do, e.g. credit the author, state changes.
- **Fit**: which files suit this kind of project (its `level`), e.g. a commercial project can't use "no commercial use" files.
- **Services**: a file from a known site or generator gets that service's terms (`services.json`).

No runtime dependencies: Node ≥ 22.18 runs the TypeScript directly. If installed, ImageMagick (`magick`) reads
metadata embedded in images and makes the page's thumbnails (without it, the page loads the originals); `ffprobe`
reads tags in audio and video, and `ffmpeg` makes video thumbnails.

## Demo

[`demo/`](demo/) is a small space-themed project: ten real files (NASA photos and a video from Commons, an Unsplash
photo, a Freesound recording, ElevenLabs audio) and placeholders from fictional services, several broken on purpose.
Its README walks through what each one shows. **[See it live](https://xtt7even.github.io/avizatus/)**, as a
read-only snapshot made with `export`, or run it yourself:

```bash
cd demo && node ../src/cli.ts open      # the page in your browser
```

![The demo in the page: every file, a prompt for the ones that need attention, the level, licences and services](demo/screenshots/overview.png)

## Use it in a project

```bash
cd my-project
node ../avizatus/src/cli.ts init --scan assets,brand
node ../avizatus/src/cli.ts add assets/photo.jpg --source "https://commons.wikimedia.org/wiki/File:…"
node ../avizatus/src/cli.ts check        # exit 1 on any problem; --online re-asks Commons
node ../avizatus/src/cli.ts credits      # regenerates the credits Markdown
node ../avizatus/src/cli.ts policy --level commercial   # see "Levels and conditions"
node ../avizatus/src/cli.ts open         # the page in your browser, no terminal to keep open
node ../avizatus/src/cli.ts review assets/photo.jpg   # a person's mark: checked against its source
```

To make agents use it, add one line to the project's `CLAUDE.md` / `AGENTS.md`:

```markdown
Third-party files (assets/, brand/) are tracked in licenses.json. Follow ../avizatus/AGENTS.md whenever you add, replace or remove one.
```

## Where the data comes from

1. **Flags** you or the agent pass (`--license`, `--author`, `--source`, `--changes`, `--notes`). These always win.
2. **Wikimedia Commons**: from a page or image URL, or, with no URL, by finding the byte-identical original by
   its SHA-1. Crops and thumbnails don't match, so those need the URL.
3. **The services database** (`services.json`): a source URL on a site with one licence for everything
   (Pixabay, Unsplash …) gets that licence. For a generator, the plan named in the source ("ElevenLabs, Starter plan")
   decides commercial use and credit.
4. **The file itself**: EXIF `Artist` / `Copyright` and XMP `dc:creator`, `dc:rights`, `cc:license` in images;
   artist, composer, copyright, licence and comment tags in audio and video. In practice the author is sometimes
   there; a licence rarely is.

## Levels and conditions

Some licences don't suit some projects: a "no commercial use" photo can't go in an ad, a "no edits" one can't be
cropped. A project says what kind of project it is with a **level**, and files whose licences don't fit it are flagged:

| Level | For | Rules out |
|---|---|---|
| `noncommercial` | a non-commercial project | nothing (an unknown licence is a problem at every level) |
| `commercial` | a commercial project that edits its files | `non-commercial`, `no-edits` |
| `strict` | a commercial product that shows no credits, shares nothing alike and needs confirmed rights | `non-commercial`, `no-edits`, `needs-credit`, `share-alike`, `commercial-unclear` |

Every licence's terms still apply at every level; a level only sorts which files fit. Fine-tune it with `prohibit`
(rule out more) and `allow` (accept more). The conditions:

| Condition | A file has it when |
|---|---|
| `needs-credit` | its licence or plan asks for a credit (CC BY and its variants, some free AI plans) |
| `non-commercial` | it may not be used commercially (CC BY-NC, free AI plans) |
| `commercial-unclear` | commercial use isn't confirmed (a bought licence, a generator with no plan named) |
| `no-edits` | it may not be changed (CC BY-ND) |
| `share-alike` | what you make from it must take the same licence (CC BY-SA) |
| `ai-generated` | it was generated |

```bash
node ../avizatus/src/cli.ts policy                              # the level, each condition, how many files have it
node ../avizatus/src/cli.ts policy --level strict
node ../avizatus/src/cli.ts policy --allow needs-credit          # strict, but credits are fine here
node ../avizatus/src/cli.ts policy --prohibit ai-generated       # and no AI-generated files
```

`check`, `add` and the page then flag every file that doesn't fit; the page shows the level at the top of its sidebar.
`forbidden` rules out licences by name. A new ledger starts at `commercial`; one from before levels existed has none
set until you choose.

## Services

`services.json` lists services and their terms, read from each service's own pages. There are three kinds:

- **One licence for the whole site** (Pixabay, Unsplash, Pexels): a single entry in `licenses`, with what it allows and
  its restrictions. A source URL on the site gets it automatically. `exceptions` names the other licences a file
  there may legitimately carry (CC0 on old Pixabay photos), and `verify` says what to look at on the page.
- **A licence per file** (Freesound, Flickr, Mixkit, Openverse): `offers` lists what the site's files can carry, and
  `where` says where a file's page shows it. `add` asks for `--license` and warns if it isn't one the site offers.
- **Generators** (ElevenLabs, Suno, Udio, Midjourney, OpenAI, Adobe Firefly, Runway): `plans` says what each plan allows.
  The plan is recognised by name in the source text; a plan without names covers the rest.

A project can add services of its own, in the same format, under `services` in its `licenses.json`: a company's stock
library, a licence it bought. They come before the shared ones. The [demo](demo/) defines four fictional ones that way.

A site's licence is what the site grants. Avizatus can't check that whoever uploaded a file had the right to share it,
so a file from a reputable source can still turn out not to be theirs to give.

Terms change, so every entry has `checked`, the date someone last read them. Six months after that, `add` stops
applying them to newly fetched files and asks for a re-read instead, and a malformed entry stops the tool. Neither
ever gives a file wrong terms silently. Agents can keep the file current: see "Keeping services.json current" in
[AGENTS.md](AGENTS.md).

## The page

`open` starts the page's server in the background and opens the page in your browser; run again, it reuses the
server. The server stops by itself 30 minutes after the last page is closed. `serve` runs the same server in the
foreground until Ctrl+C, at http://127.0.0.1:4600 (`--port` for another).

The page shows a sidebar of filters (problems, needs credit, each condition, licence, service and folder) next to a
table or gallery of every file. Images and videos get a thumbnail, audio a play button. Selecting a file opens a
details panel: preview or player, licence and what it allows, source, changes, both credit lines to copy, the obligations, and
any problem with its fix. ↑ ↓ step through the files, `/` searches, Esc closes the panel.
**Copy credits** copies the full credit of every file in view; **Copy agent task** puts all problems on the
clipboard as a ready-to-paste instruction for an agent.

**Edit** next to the sidebar's level shows a switch for the level and makes the ✕ / ✓ in front of each condition
rule it out or accept it (until **Done**, so a stray click changes nothing): the same as `policy --level / --prohibit /
--allow`, written to `licenses.json`. **Mark reviewed** in the details panel is the other write (see below). The server
accepts both only from the page itself (its own origin, a JSON body), so another site open in the browser can't make
them. Records stay read-only otherwise. The server listens on 127.0.0.1 only, and the page redraws whenever the ledger
changes, so you can watch an agent fill it.

## Reviewing

Agents fill the ledger; a person checks it. Once you've compared a record with its source (the licence, the author,
the page), mark it reviewed: **Mark reviewed** in the page, or `review <file>` (`--clear` takes it back). The sidebar's
**Not reviewed** lists what's left. A mark holds only while the record stays as it was: if an `add` changes its
licence, author, source, title or changes, or the file itself changes, the mark is cleared. Agents never set it.

## Sharing a snapshot

`export <folder>` writes a static, read-only copy of the page: the page itself, the ledger's data, the files and their
thumbnails. Put it on any static host (GitHub Pages, a shared folder) or zip it for a client. Paths are made relative,
so the snapshot says nothing about your machine, and the level and review marks can't be changed in it.

```bash
node ../avizatus/src/cli.ts export ../my-project-licences
```

## `licenses.json`

```jsonc
{
  "scan": ["assets", "brand"],               // every file in here needs a record (dotfiles and *.md excepted)
  "ignore": [],                              // paths or folders inside them that don't
  "forbidden": ["CC-BY-SA"],                 // licences by name; "CC-BY-SA" covers every version
  "level": "strict",                         // see "Levels and conditions"
  "prohibit": ["ai-generated"],              // ruled out on top of the level
  "allow": ["needs-credit"],                 // accepted although the level rules it out
  "creditsFile": "assets/CREDITS.md",
  "creditsNotes": ["Font: Inter (OFL)"],     // lines for things that aren't files
  "services": [],                            // the project's own services, as in services.json
  "assets": [
    {
      "file": "assets/photos/harbour.jpg",
      "license": "CC-BY-4.0",
      "author": "Jane Doe",
      "source": "https://commons.wikimedia.org/wiki/File:…",
      "retrieved": "2026-11-27",
      "sha256": "…",
      "changes": "cropped"
    }
  ]
}
```

## Licence

- **The code** is under the [Mozilla Public License 2.0](LICENSE): use it, change it, ship it, also commercially;
  if you ship changes to its files, those stay open under the same licence.
- **[`services.json`](services.json)** is dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/legalcode): the summaries
  are free to reuse anywhere, without credit. They describe each service's terms; the terms themselves belong to the
  services, and each entry links to them. Avizatus isn't affiliated with or endorsed by any service listed.
- **Files in [`demo/assets/`](demo/assets/)** aren't covered by either: each keeps the terms recorded in
  [`demo/licenses.json`](demo/licenses.json).
