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

- **Remembers.** When a conversation ends, half an hour after your last
  line, the model she talks with turns it into memory items, a summary, open
  threads (the interview on Friday) and the things you asked of her ("call me
  boss"). On every line after, she is given the most relevant of them, and
  brings one up only when it fits.
- **Speaks first.** When you come back she greets you, in a way that fits how
  long you were away, and if you left something open, asks about it. In a
  long silence she may say something; once two of her lines in a row go
  unanswered, greetings included, she waits for you.
- **Sees you, if you let her.** With the camera turned on in Settings, her
  eyes follow you, and when you step away for a few minutes and come back,
  she notices. The face detection runs in your browser and the
  video never leaves it. Off by default.
- **Keeps time.** She knows the hour and how long it has been, and doesn't
  talk as if a night has passed when it hasn't.
- **Shows you what she remembers.** It is all in Settings: each piece can be
  deleted, a memory added, a conversation's kept lines deleted, and a summary
  that got stuck retried.
- **Is swappable.** A character is a folder (see [Characters](#characters)).

![The same room by day, at dusk, in the rain and in the snow](./docs/media/weather.webp)

Her window follows your local hour, from the afternoon to the lamp coming on
at night. With `OKAERI_LOCATION` set it follows the weather and the sun where
you are too, and she knows the weather.

![Her room going from afternoon to night, the lamp coming on](./docs/media/timelapse.webp)

## Run

Needs Node 22.13+ and pnpm 11.

```sh
pnpm install
cp .env.example .env.local   # then set OPENAI_API_KEY, or a local model
pnpm dev                     # http://127.0.0.1:3003
```

The server listens on 127.0.0.1 only. [.env.example](./.env.example) lists
every setting; the main ones:

| Setting                                    | What it does                                                                                                                                                         |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OPENAI_API_KEY`                           | Her lines come from OpenAI.                                                                                                                                          |
| `OKAERI_LLM_BASE_URL`, `OKAERI_LLM_MODEL`  | Or from a local OpenAI-compatible server (Ollama, LM Studio, mlx-lm, llama.cpp), so no conversation leaves your machine.                                             |
| `OKAERI_CHARACTER`                         | Which folder in [characters/](./characters/) she is: `stella` (the default, English) or `okaeri` (Kaeri, Korean).                                                     |
| `OKAERI_LOCATION`                          | Your latitude,longitude, for the weather in her window and for her to know it. Rounded to about a kilometre and sent to [Open-Meteo](https://open-meteo.com); unset, nothing is sent. |
| `OKAERI_SPEAK_FIRST`                       | `off` keeps her from speaking first, whatever Settings says.                                                                                                         |

Her voice is local [mlx-audio](https://github.com/Blaizzy/mlx-audio) when
`pnpm tts` is running (Apple Silicon, needs `uv`), and the browser's Web Speech
voice otherwise (which, depending on the browser, may not be local). Your
conversations and her memory are kept in `.data/okaeri.db` (gitignored).

## Characters

She is a folder in [characters/](./characters/): a `character.json` with her
name, persona and voice, her model, and optionally her room, drawn behind her
with the sky at your local hour in its window. Stella (`stella`, the default)
speaks English; for Kaeri, who speaks Korean, set `OKAERI_CHARACTER=okaeri` in
`.env.local`. Edit a folder to change her, or add one of your own and set
`OKAERI_CHARACTER` to its name; each character remembers on its own.
[characters/README.md](./characters/README.md) lists the fields.

## Develop

Checks: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`,
`pnpm build`.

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

Early, and for one person on one machine. There is no voice input yet. She
talks in one tab at a time, and a second tab offers to take her over. Kaeri's
model is a placeholder until she is designed.

## License

MIT. The characters' models are under Iki's MIT license; see
[characters/README.md](./characters/README.md). The camera's face detector
is Google's MediaPipe, under Apache 2.0; see [vision/README.md](./vision/README.md).
