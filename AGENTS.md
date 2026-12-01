# Avizatus: instructions for agents

You keep a project's licence ledger, `licenses.json` in the project root. Every third-party file the project
ships (photos, scans, fonts, music, icons) has one record there: licence, author, source page, the date it was
retrieved, a hash, and what was changed. You fill it **with the tool, never by hand**. The tool hashes the
file and looks the licence up for you.

The ledger records what the sources say, so people can look it up later. It isn't legal advice, and neither are you:
when a licence is unclear, record what you found and ask the human, rather than deciding a file is fine.

Run it from the project root. If the project has no npm script for it, call the CLI directly:

```bash
node ../avizatus/src/cli.ts <command>    # path relative to the project; `check` prints the right one
```

## When you add a file to the project

1. Save it inside one of the folders listed in `scan` in `licenses.json` (e.g. `assets/`).
2. Record it, passing the **page** you found it on (not a search result):
   ```bash
   node ../avizatus/src/cli.ts add assets/photos/x.jpg --source "https://commons.wikimedia.org/wiki/File:X.jpg"
   ```
   - **Wikimedia Commons**: the page URL or the `upload.wikimedia.org` image URL (thumbnails too) is enough.
     Licence, author and page are fetched automatically.
   - **Sites with one licence for everything** (Pixabay, Unsplash, Unsplash+, Pexels; see `services.json`): the page URL
     is enough, the licence is set for you. Read the `verify` line `add` prints: e.g. a Pixabay photo published before
     2019 is CC0, and you pass `--license CC0-1.0`.
   - **Sites with a licence per file** (Freesound, Flickr, Mixkit, Openverse): pass `--license` too. Without it,
     `add` says where the file's page shows the licence and which ones the site offers.
   - **Anywhere else**: read the licence and the author on the source page and pass them:
     `--license CC-BY-4.0 --author "Jane Doe"`. On archives (Europeana, Gallica, national archives) it is the
     "rights" statement.
   - **Made by you or the team**: `--license own --source "drawn for <project>"`. Several files at once are fine:
     `add assets/illustrations/*.svg --license own --source "drawn for <project>"`.
   - **AI-generated**: `--license generated --source "<service>, <plan>"`, e.g. `"ElevenLabs sound effects, Starter plan"`.
     For the generators in `services.json` (ElevenLabs, Suno, Udio, Midjourney, OpenAI, Adobe Firefly, Runway), the plan
     you name decides commercial use and credit, so name the plan the file was **made** on.
   - **No source URL at hand?** Run `add` with no `--source`. If the file is a byte-identical Commons original, it
     is found by its hash. Crops and thumbnails are not; for those you need the URL.
3. If you change the file (crop, shave borders, recolour, animate), say so: `--changes "cropped, border shaved"`.
   CC BY requires stating changes. Commons fills in the work's title; from anywhere else, pass the title the source
   page gives with `--title` (CC BY 2.0–3.0 ask for it in the credit).
4. Read what `add` prints: the licence, how much it asks, and every obligation (`must …`). If it ends with `!`, act on it.
5. Run `check` (it must end with `ok`), then `credits` to regenerate the credits file.

## Audio: music, sound effects, voices

Same steps; where to find the licence differs.

- **Wikimedia Commons** hosts audio too. Its page URL works exactly as for images.
- **Freesound**: every sound has its own licence (CC0, CC BY, CC BY-NC), shown on the sound's page
  (`freesound.org/people/<user>/sounds/<id>/`). Pass `--source <that page> --license <id> --author <username>`.
- **Pixabay**: the page URL is enough, as for images. **Mixkit**: music is `--license Mixkit-Music`, sound effects
  `Mixkit-SFX` (its licence link under the item says which).
- **Other stock libraries** not in `services.json`: `--license licensed --notes "<the licence's name>"`.
- **TikTok, Instagram and YouTube music libraries**: their rights only hold inside that platform. Never download those
  tracks into the project.
- **AI-generated music, effects or voices**: `--license generated --source "<service>, <plan>"`. Commercial use depends
  on the plan, so name it. A voice modelled on a real person also needs that person's consent; say so in `--notes`.
- Tags inside the file (ID3 artist or copyright, Vorbis comments) are read automatically. They are a hint;
  the source page decides.

## Keeping services.json current

`services.json` (next to this file) holds each service's terms and the date someone last read them (`checked`).
Past six months, `add` stops applying them and tells you to re-read. Then, or when a site you use isn't listed:

1. Read the service's **own** licence or terms page: not a blog, not a summary site, not memory. Use the Wayback
   Machine if the page won't load, and say so.
2. Update the entry (or copy a similar one): licence, `credit`, `commercial` and `changes` (`yes`, `no`, or `check` when
   the page doesn't settle it), short `restrictions` that the page actually states, and `checked` set to today.
3. Anything you couldn't confirm stays out, or becomes `check`. A missing restriction is better than an invented one.
4. Tell the human what changed, with the page URL; they review the diff like any other change.

A service only this project uses (its company's library, a licence it bought) goes under `services` in its
`licenses.json` instead, in the same format, and only when the human asks for it.

## When `check` reports problems

Every problem line comes with its fix. Run the fix; don't edit `licenses.json` to silence it.

| Problem | Meaning | What to do |
|---|---|---|
| `no licence record` | a file in a scanned folder has no record | `add` it with its `--source` |
| `the file changed` | the hash no longer matches | `add` it again; if it came from somewhere new, pass the new `--source` |
| `recorded, but the file is gone` | record without a file | `remove` it |
| `licence unknown` | nobody has found the licence yet | find it on the source page and `add --license`; if there is no way to know, **ask the human** |
| `… is ruled out in this project` | the project rules out that licence by name (`forbidden`) | replace the file, or ask the human; never change `forbidden` yourself |
| `doesn't fit this project: needs a credit` (…) | the file's terms have a condition this kind of project can't meet (its level) | replace the file with one without that condition, or ask the human; never change the level yourself |
| `no source` / `no author` | the record can't back up its licence | `add` again with `--source` / `--author` |
| `Commons now says …` (`check --online`) | the licence on Commons changed | `add` the file again to pick it up, then tell the human |

## Rules

- **Never invent a licence or an author.** "Probably CC0" is `unknown`. A wrong licence is worse than an unknown one.
- **Never write `sha256` yourself**, and never edit records by hand; `add` again instead (flags override, the rest is kept).
- **Never change `forbidden`, `level`, `prohibit` or `allow`**: not with `policy` flags, not in the page. That is the
  human's decision. `policy` with no flags is fine: it shows the level and the files that break it.
- **Never mark a file reviewed** (`review`, or **Mark reviewed** in the page): that is a person's check that the record
  matches its source. Re-adding a file with different details clears its mark; that's expected, not a problem to fix.
- **Don't download in bulk without pauses.** Commons rate-limits image downloads; leave a few seconds between them.
  Never put anyone's personal email in a User-Agent or a request.
- Licence ids: `PD`, `CC0-1.0`, `CC-BY-<version>`, `CC-BY-SA-<version>`, `CC-BY-NC-<version>`, `CC-BY-ND-<version>`,
  `OFL-1.1`, `own`, `generated`, `licensed`, `unknown`, plus each site licence in `services.json` (`Pixabay`, `Unsplash`,
  `Unsplash+`, `Pexels`, `Mixkit-Music` …; `add` with a wrong id lists them all). Written forms like `CC BY 4.0`,
  `cc-by-4` or a creativecommons.org link are normalised; anything else is refused. `--licence` works the same as `--license`.

## Other commands

```bash
node ../avizatus/src/cli.ts init --scan assets,brand   # start a ledger in a new project
node ../avizatus/src/cli.ts check --online             # also re-ask Commons about every Commons file
node ../avizatus/src/cli.ts credits                    # write the credits list (creditsFile in licenses.json)
node ../avizatus/src/cli.ts policy                     # the project's level and the files that break it
node ../avizatus/src/cli.ts open                       # the human's view, in their browser; returns at once
```
