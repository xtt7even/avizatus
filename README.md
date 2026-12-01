<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/avizatus-wordmark-on-dark.svg">
    <img src="brand/avizatus-wordmark-on-light.svg" alt="Avizatus" height="40">
  </picture>
</h1>

Avizatus keeps a record of every third-party file in a project (photos, scans, fonts, music, sound effects, video): its
licence, who made it, where and when it came from, and what was changed. Agents add each file as they bring it in.
Months later, you look it up here instead of in old tabs and chats.

> **What it isn't.** Avizatus is a record, not legal advice. Whether you may use a file depends on the licence's own
> text, on how you use the file, and sometimes on things no tool knows. Its summaries point you to what to check; the
> licence decides. A failing `check` means a record is incomplete or breaks the project's own rules; a passing one
> doesn't mean you may use every file. When in doubt, ask the rights holder or a lawyer.

The record is a `licenses.json` in the project, one entry per file: licence, author, source page, date, a hash and any
changes. From it, Avizatus shows:

- **What the licence asks**: almost nothing (public domain, CC0, own work), conditions (a credit, an AI generator's
  plan, a bought licence), limits on use (share-alike, non-commercial, no edits), or unknown.
- **Obligations**: what you have to do for each file, like crediting the author or stating changes.
- **Fit**: which files suit the project's `level`. A commercial project, for example, can't use non-commercial files.
- **Services**: a file from a known site or AI generator gets that service's terms, from `services.json`.

## Which projects it's for

Any project that often works with media from different sources:

- blogs and news sites: photos, illustrations, embedded video;
- games and apps: 3D models, textures, sprites, sound effects, music, fonts;
- websites and landing pages: stock photos, icons, fonts;
- videos and courses: footage, music, voices, generated images.

From a handful of files to hundreds. It fits best when:

- the files live in the project's own folders, so it can notice new, changed or removed ones;
- agents bring files in, and each one should be recorded as it arrives;
- the project has rules about what it may use (commercial, no credits on screen), and a file that breaks them should
  be caught before release: `check` exits 1, so CI can stop on it.

It covers the project's own media files. Code dependencies (npm packages and the like) have licence tools of their
own, and files your users upload stay outside it.

## Demo

[`demo/`](demo/) is a small space-themed project: ten real files (NASA photos and a video from Commons, an Unsplash
photo, a Freesound recording, ElevenLabs audio) and placeholders from fictional services, several broken on purpose.
Its README explains each one. **[See it live](https://xtt7even.github.io/avizatus/)** (a read-only snapshot made with
`export`) or run it yourself:

```bash
cd demo && node ../src/cli.ts open      # the page in your browser
```

![The demo in the page: every file, a prompt for the ones that need attention, the level, licences and services](demo/screenshots/overview.png)

## Use it in a project

Needs Node ≥ 22.18. ImageMagick and ffmpeg, if installed, read metadata inside files and make thumbnails.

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
2. **Wikimedia Commons**: from a page or image URL. Without a URL, it finds the exact original by its SHA-1; crops and
   thumbnails don't match, so those need the URL.
3. **`services.json`**: a source URL on a site with one licence for everything (Pixabay, Unsplash …) gets that
   licence. For an AI generator, the plan named in the source ("ElevenLabs, Starter plan") decides commercial use and
   credit.
4. **The file itself**: author, copyright and licence fields in image metadata (EXIF, XMP) and in audio and video
   tags. The author is sometimes there; a licence rarely is.

## Levels and conditions

Some licences don't suit some projects: a non-commercial photo can't go in an ad, a no-edits one can't be cropped. A
project sets its **level**, and files that don't fit it are flagged:

| Level | For | Rules out |
|---|---|---|
| `noncommercial` | a non-commercial project | nothing (an unknown licence is a problem at every level) |
| `commercial` | a commercial project that edits its files | `non-commercial`, `no-edits` |
| `strict` | a commercial product that shows no credits, shares nothing alike and needs confirmed rights | `non-commercial`, `no-edits`, `needs-credit`, `share-alike`, `commercial-unclear` |

A level only sorts which files fit; every licence's terms still apply. Adjust it with `prohibit` (rule out more) and
`allow` (accept more). The conditions:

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

`check`, `add` and the page flag every file that doesn't fit, and the page shows the level at the top of its sidebar.
`forbidden` rules out licences by name. A new ledger starts at `commercial`; an older one, from before levels existed,
has no level until you set one.

## Services

`services.json` lists services and their terms, read from each service's own pages. There are three kinds:

- **One licence for the whole site** (Pixabay, Unsplash, Pexels): one entry in `licenses`, with what it allows and
  what it restricts. A source URL on the site gets it automatically. `exceptions` lists other licences a file there
  may carry (CC0 on old Pixabay photos), and `verify` says what to look at on the page.
- **A licence per file** (Freesound, Flickr, Mixkit, Openverse): `offers` lists the licences the site's files can
  carry, and `where` says where a file's page shows it. `add` asks for `--license` and warns if the site doesn't
  offer it.
- **AI generators** (ElevenLabs, Suno, Udio, Midjourney, OpenAI, Adobe Firefly, Runway): `plans` says what each plan
  allows. The plan is found by its name in the source text; a plan with no names covers the rest.

A project can add its own services (a company's stock library, a licence it bought) under `services` in its
`licenses.json`, in the same format. They take priority over the shared ones. The [demo](demo/) defines four
fictional ones this way.

A site's licence is what the site grants. Avizatus can't check that the uploader had the right to share a file, so
even a file from a reputable site can turn out not to be theirs to give.

Terms change, so every entry has `checked`: the date someone last read them. Six months later, `add` stops applying
them to new files and asks for a re-read. A malformed entry stops the tool. Either way, no file silently gets wrong
terms. Agents can keep the file up to date: see "Keeping services.json current" in [AGENTS.md](AGENTS.md).

## The page

`open` starts a server in the background and opens the page in your browser. Run it again and it reuses that server,
which stops by itself 30 minutes after the last page closes. `serve` runs the same server in the foreground until
Ctrl+C, at http://127.0.0.1:4600 (`--port` for another).

The page lists every file as a table or gallery, with filters on the side (problems, needs credit, each condition,
licence, service, folder). Images and videos get a thumbnail, audio a play button. Click a file for its details:
preview or player, licence and what it allows, source, changes, the credit lines to copy, obligations, and any problem
with its fix. ↑ ↓ step through files, `/` searches, Esc closes the details. **Copy credits** copies the full credit of
every file in view. **Copy agent task** copies all problems as an instruction to paste to an agent.

The page can change two things in `licenses.json`:

- **the level**: **Edit** next to the level in the sidebar shows a level switch, and the ✕ / ✓ before each condition
  rules it out or accepts it, until **Done** (so a stray click changes nothing). It's the same as
  `policy --level / --prohibit / --allow`.
- **review marks**: **Mark reviewed** in the details (see below).

Everything else is read-only. The server accepts these two changes only from the page itself (its own origin, a JSON
body), so another site open in the browser can't make them, and it listens on 127.0.0.1 only. The page redraws
whenever the ledger changes, so you can watch an agent fill it.

## Reviewing

Agents fill the ledger; a person checks it. Once you've compared a record with its source (licence, author, page),
mark it reviewed: **Mark reviewed** in the page, or `review <file>` (`--clear` undoes it). **Not reviewed** in the
sidebar lists what's left. The mark is cleared when an `add` changes the record (licence, author, source, title or
changes) or when the file itself changes. Agents never set it.

## Sharing a snapshot

`export <folder>` writes a read-only copy of the page with its data, files and thumbnails. Put it on any static host
(GitHub Pages, a shared folder) or zip it for a client. Paths are relative, so the copy reveals nothing about your
machine, and the level and review marks can't be changed in it.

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
