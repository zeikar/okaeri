# okaeri

An AI companion who remembers yesterday. Close the app, come back three days
later, and she asks how the interview went.

![Stella in her room at night, asking "Welcome back! How did the interview go?"](./docs/media/hero.webp)

Open it and she welcomes you back (おかえり) before you say a word. You type;
she answers and reads her lines aloud. She lives in her room, and the sky in
her window follows your hour and, if you tell it where you are, your sunset
and your rain.

Local-first: her memory is a SQLite file on your machine, and she can run on a
local model and a local voice so no conversation leaves it. Built on
[Charivo](https://github.com/zeikar/charivo) (voice and conversation) and
[Iki](https://github.com/zeikar/iki) (the character).

## What she does

- **Remembers.** When a conversation ends, as you close the window or half an
  hour after your last line, the model she talks with turns it into memory
  items, a summary, open threads (the interview on Friday) and the things you
  asked of her ("call me boss"). On every line after, she is given the most
  relevant of them, and brings one up only when it fits.
- **Speaks first.** When you come back she greets you, in a way that fits how
  long you were away, and if you left something open, asks about it. In a
  long silence she may say something; once two of her lines in a row go
  unanswered, greetings included, she waits for you.
- **Sees you, if you let her.** With the camera turned on in Settings, her
  eyes follow you, and when you step away for a few minutes and come back,
  she notices. The face detection runs in the app and the video never leaves
  it. Off by default.
- **Keeps time.** She knows the hour and how long it has been, and doesn't
  talk as if a night has passed when it hasn't.
- **Shows you what she remembers.** It is all in Settings: each piece can be
  deleted, a memory added, a conversation's kept lines deleted, and a summary
  that got stuck retried.
- **Is swappable.** A character is a folder (see [Characters](#characters)).

![The same room by day, at dusk, in the rain and in the snow](./docs/media/weather.webp)

Her window follows your local hour, from the afternoon to the lamp coming on
at night. With your location in Settings it follows the weather and the sun
where you are too, and she knows the weather.

![Her room going from afternoon to night, the lamp coming on](./docs/media/timelapse.webp)

## Run

For Macs with Apple silicon. There is no release yet; when there is, its `.dmg`
will be on the [releases page](https://github.com/zeikar/okaeri/releases).
Until then, run her from source (see [Develop](#develop)).

1. Open the `.dmg` and drag okaeri to Applications.
2. If you have talked to her in the browser version,
   [bring her memory over](#from-the-browser-version) now, before you open the
   app.
3. Open okaeri. Builds are ad-hoc signed (not notarized), so Gatekeeper blocks
   the first launch. Allow it once in **System Settings → Privacy & Security →
   Open Anyway**, or clear the quarantine flag:

   ```sh
   xattr -dr com.apple.quarantine /Applications/okaeri.app
   ```

4. She asks for a model. Choose one in Settings and save; okaeri restarts and
   she comes in.

After an update macOS may ask for your keychain again, or she may ask for your
OpenAI key again: an ad-hoc signature is a new one with every build.

Closing the window ends the conversation and leaves her in the menu bar, where
she finishes remembering it. "Quit okaeri" there stops her at once, and what
was unfinished is picked up the next time you open her.

What Settings holds:

| Setting       | What it does                                                                                                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model         | OpenAI, with your key, or a local OpenAI-compatible server (Ollama, LM Studio, mlx-lm, llama.cpp), so no conversation leaves your machine.                                            |
| Character     | Stella, who speaks English (the default), or Kaeri, who speaks Korean.                                                                                                                |
| Location      | Your latitude,longitude, for the weather in her window and for her to know it. Rounded to about a kilometre and sent to [Open-Meteo](https://open-meteo.com); empty, nothing is sent. |
| Speaks first  | Whether she greets you and may say something in a long silence. On by default.                                                                                                        |
| Sees you      | The camera. Off by default.                                                                                                                                                           |

Saving the first three restarts okaeri; the last two apply at once.

Her voice is local [mlx-audio](https://github.com/Blaizzy/mlx-audio) when
`pnpm tts`, from a clone of this repository, is running as you open her (it
needs `uv`), and one of macOS's own voices otherwise.

Your conversations and her memory are kept in
`~/Library/Application Support/okaeri/okaeri.db`. Your settings are in
`settings.json` beside it, the OpenAI key encrypted.

### From the browser version

Its memory is in `.data/okaeri.db`, in your clone. The app makes a database of
its own the first time it opens, and nothing merges the two, so this is for an
app that was never opened. Stop the old `pnpm dev`, then run this in the clone:

```sh
new="$HOME/Library/Application Support/okaeri"
if [ ! -f .data/okaeri.db ]; then
  echo "No .data/okaeri.db here."
elif [ -e "$new/okaeri.db" ] || [ -e "$new/okaeri.db-wal" ] || [ -e "$new/okaeri.db-shm" ]; then
  echo "The app already has a memory of its own; nothing was copied."
else
  mkdir -p "$new"
  sqlite3 .data/okaeri.db ".backup '$new/okaeri.db'"
fi
```

Don't copy the files by hand: the newest lines can still be in
`okaeri.db-wal`, and the backup folds them in.

## Characters

She is a folder in [characters/](./characters/): a `character.json` with her
name, persona and voice, her model, and optionally her room, drawn behind her
with the sky at your local hour in its window. Settings picks who she is:
Stella (`stella`, the default), who speaks English, or Kaeri (`okaeri`), who
speaks Korean. Each character remembers on its own. To change one or add your
own, run from source (below): the installed app has only the ones it ships
with. [characters/README.md](./characters/README.md) lists the fields.

## Develop

Needs Node 22.13+ and pnpm 11.

```sh
pnpm install
pnpm exec install-electron   # Electron no longer fetches its binary on install
cp .env.example .env.local   # then set OPENAI_API_KEY, or a local model
pnpm dev
```

`.env.local` configures `pnpm dev` and `pnpm eval`, and
[.env.example](./.env.example) lists what it can hold. Settings works in dev
too, and what is saved there wins. A save stores the character and location
shown, so changing those two in `.env.local` has no effect after one. It also
quits the app instead of restarting it: run `pnpm dev` again. Dev keeps its
data in `.data/` (gitignored), apart from the installed app's, or in the
folder `OKAERI_USER_DATA_DIR` names in your shell.

Checks: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`,
`pnpm build`. `pnpm test:e2e` builds the app and runs it with Playwright
against a stub model.

`pnpm build:mac` packages the app into `dist/`. To release, set `version` in
`package.json`, which names the files, then push it with a matching `v*` tag:
GitHub builds the app and publishes it.

`pnpm eval` plays the evaluation sets, 28 scenarios for each character, in
the language she speaks: Stella's in English
([eval/stella.ts](./eval/stella.ts)) and Kaeri's in Korean
([eval/kaeri.ts](./eval/kaeri.ts)). It plays them against the configured
model and has a model judge her lines: the same one by default, since a run
then needs nothing more, or another, which grades less leniently
(`OKAERI_EVAL_JUDGE*` in [.env.example](./.env.example)). It makes real calls,
about 130 a set, so it is not part of `pnpm test`. The report, with what she
remembered and was told for each line, goes to `.data/eval/`.
`pnpm eval stella` or `pnpm eval kaeri` runs one set, and adding `-t <name>`
only its scenarios whose name matches.

The design, and why it is so, is in [docs/design.md](./docs/design.md).

## Status

Early, and for one person on one Mac. There is no voice input yet, and the app
doesn't update itself. Kaeri's model is a placeholder until she is designed.

## License

MIT. The characters' models are under Iki's MIT license; see
[characters/README.md](./characters/README.md). The camera's face detector
is Google's MediaPipe, under Apache 2.0; see [vision/README.md](./vision/README.md).
