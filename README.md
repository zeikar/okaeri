# okaeri

An AI companion who remembers yesterday. Close the app, come back three days
later, and she asks how the interview went.

Open it and she welcomes you back (おかえり) before you say a word.

Local-first: her memory is a SQLite file on your machine, and she can run on a
local model so no conversation leaves it. Built on
[Charivo](https://github.com/zeikar/charivo) (voice and conversation) and
[Iki](https://github.com/zeikar/iki) (the character).

## Status

A walking skeleton: a placeholder character you can talk to by typing. The
conversations are kept, in `.data/okaeri.db` (gitignored), and a closed one
is turned into memory items, a summary, open threads and the requests you
made of her (through the same LLM), which she is given on every line after.
When you come back she greets you and asks about something you left open,
and in a long silence she may say something; once two of her lines in a row
go unanswered, greetings included, she waits for you. The Memory button
opens what she remembers: each piece can be deleted, a memory added, a
summary that got stuck retried, and her speaking first turned off. She talks
in one tab at a time; a second tab offers to take her over. The plan is in [docs/plan.md](./docs/plan.md).

## Run

Needs Node 22.13+ and pnpm 11.

```sh
pnpm install
cp .env.example .env.local   # then set OPENAI_API_KEY, or a local model
pnpm dev                     # http://127.0.0.1:3003
```

Her lines come from OpenAI, or from a local OpenAI-compatible server (Ollama,
LM Studio, mlx-lm, llama.cpp) when `OKAERI_LLM_BASE_URL` and
`OKAERI_LLM_MODEL` are set; `.env.example` lists the settings.

Her voice is local [mlx-audio](https://github.com/Blaizzy/mlx-audio) when
`pnpm tts` is running (Apple Silicon, needs `uv`), and the browser's Web Speech
voice otherwise.

Set `OKAERI_LOCATION` (latitude,longitude) and the sky in her window follows
the weather and the sun where you are, and she knows the weather; it is read
from [Open-Meteo](https://open-meteo.com). Unset, nothing is sent.

Checks: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`,
`pnpm build`.

`pnpm eval` plays the evaluation set, 28 Korean scenarios in
[eval/scenarios.ts](./eval/scenarios.ts), with Kaeri, against the configured
model and has a model judge her lines: the same one by default, since a run then needs
nothing more, or another, which grades less leniently (`OKAERI_EVAL_JUDGE*`
in [.env.example](./.env.example)). It makes real calls, about 130 a run, so
it is not part of `pnpm test`. The report, with what she remembered and was
told for each line, goes to `.data/eval/`; `pnpm eval -t <name>` runs only
the scenarios whose name matches.

## Characters

She is a folder in [characters/](./characters/): a `character.json` with her
name, persona and voice, her model, and optionally her room, drawn behind her
with the sky at your local hour in its window. Stella (`stella`, the default) speaks
English; for Kaeri, who speaks Korean, set `OKAERI_CHARACTER=okaeri` in
`.env.local`. Edit a folder to change her, or add one of your own and set
`OKAERI_CHARACTER` to its name; each character remembers on its own. [characters/README.md](./characters/README.md)
lists the fields.

## License

MIT
