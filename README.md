# okaeri

An AI companion who remembers yesterday. Close the app, come back three days
later, and she asks how the interview went.

おかえり, "welcome back", is the first thing she says when you open it.

Local-first: her memory is a SQLite file on your machine, and she can run on a
local model so no conversation leaves it. Built on
[Charivo](https://github.com/zeikar/charivo) (voice and conversation) and
[Iki](https://github.com/zeikar/iki) (the character).

## Status

A walking skeleton: a placeholder character you can talk to by typing. She
doesn't remember anything yet, and her lines come from OpenAI for now: a local
model needs a Charivo change first. The plan is in [docs/plan.md](./docs/plan.md).

## Run

Needs Node 22.13+ and pnpm 11.

```sh
pnpm install
cp .env.example .env.local   # then set OPENAI_API_KEY
pnpm dev                     # http://127.0.0.1:3003
```

Her voice is local [mlx-audio](https://github.com/Blaizzy/mlx-audio) when
`pnpm tts` is running (Apple Silicon, needs `uv`), and the browser's Web Speech
voice otherwise.

Checks: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`,
`pnpm build`.

## License

MIT
