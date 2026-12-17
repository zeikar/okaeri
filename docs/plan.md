# okaeri: an AI companion who remembers

## 1. Goal

A character app that remembers what you talked about yesterday and, when you
open it after a while, brings it up first. A character, not a chatbot: she is
the same one after a restart and after a model swap. The name is the first
thing she says when you open the app (おかえり, "welcome back").

It makes no claim of real consciousness or feelings. The character is a new
one, not ikiru's Ikumi. Until she is designed, develop with a placeholder Iki
character, and keep everything about her in one file, as ikiru's
`src/character.ts` does.

## 2. Starting point: don't build what exists

Start by copying `examples/companion` from
[charivo](https://github.com/zeikar/charivo) into this repo. Kept as is:

- `src/memory/`: the `MemoryStore` interface, `MemoryFact` (invalidation and
  supersede links), scored retrieval under a token budget, idempotent promotion
  (`promote.ts`), the 10-turn checkpoint (`trigger.ts`), `RelationshipState`
  (`lastSeenAt`, `sessionCount`, `rapport`)
- `src/app/lib/`: the invariant persona, `buildSessionInstructions`, the date
  and time block
- The memory screen: list, add, delete

Changed:

| Now                       | Becomes                              | See                                                          |
| ------------------------- | ------------------------------------ | ------------------------------------------------------------ |
| OpenAI Realtime, no brain | cascade brain (`createCascadeBrain`) | ikiru `useVtuberShow.ts`, `adapters/charivo-cascade-port.ts` |
| Live2D                    | `@charivo/render-iki`                | ikiru                                                        |
| `localStorage` store      | SQLite                               | 4.2                                                          |
| no-op extractor           | LLM extractor                        | 4.1                                                          |

The realtime session code and the webcam gaze are not brought over.

## 3. Decided

- **Cascade, typed input and TTS.** Realtime is remote-only, so it is not used.
  The LLM is a `@charivo/llm` provider (a local OpenAI-compatible one included),
  and TTS is local mlx-audio, as in ikiru. Voice input (STT) comes after the
  MVP.
- **No daemon.** Nothing runs while the app is closed. On open, her state is
  computed from the time passed since `lastSeenAt`.
- **Rules decide, the LLM talks.** Whether to speak is a pure-function policy,
  as in ikiru's `director/policy.ts`. The LLM is called only once the policy
  has decided to speak. While she sits idle, that is zero LLM calls.
- **A gap in Charivo is fixed in Charivo and released,** not worked around
  here. While developing, link the local checkout.
- **Servers bind to 127.0.0.1 only.** The database file lives in `.data/`
  (gitignored).
- **Sulking and clinging are allowed as part of her personality.** In return, a
  setting turns off speaking first.

## 4. What the MVP builds

### 4.1 Closing a session (one LLM call)

At each checkpoint and at the end of a session, one call over the transcript
returns three things.

- **Facts**: plugged in where the `FactExtractor` is. The existing filter
  (`extract-facts.ts`), which passes only candidates sourced from a user turn,
  stays.
- **Session summary**: fills `SessionRecord.summary`, which is always null
  today.
- **Open threads**: things left without an outcome ("the interview on Friday",
  "the film for the weekend"). They are what she brings up first next time. A
  thread closes once she has raised it or it is resolved.

Memory keeps only what the user actually heard (`heardText`). The rest of a
line that was cut off never happened. A closing tab can't be relied on, so a
session also ends after N minutes without a word.

### 4.2 SQLite store

Implement the existing `MemoryStore` interface on the Node side with
`node:sqlite` (no dependency, FTS5 included). It holds facts, sessions,
relationships and open threads. The existing
`local-storage-memory-store.test.ts` becomes a contract test that both
implementations pass. Retrieval uses the existing scoring, with FTS keyword
matches as the relevance term.

### 4.3 Speaking first

There are only two events.

| Event                         | Policy input                                           | Outcome                                                         |
| ----------------------------- | ------------------------------------------------------ | --------------------------------------------------------------- |
| App opened                    | time passed, open threads, time of day                 | greets and raises a thread, or stays quiet if it just closed    |
| Open and silent for N minutes | time of the last line, time of her last unprompted one | one remark if the interval limit allows, otherwise stays silent |

When the policy says speak, it goes through
`brain.submit({ kind: "event", ... })`. Silence is a normal outcome. With the
setting off, both events are ignored.

### 4.4 Interruption

User input is `brain.submit({ kind: "user" })`, and the brain cuts the line in
progress. The result of a cut turn (`cancelled`) must not overwrite state or
memory.

## 5. Done when

1. **Memory**: talk about something → quit → restart → bring it up, and she
   knows what was said.
2. **Welcome back**: quit with an open thread → open three days later (fake
   clock) → she knows how long it has been and asks about that thread first.
3. **Quiet**: left open and untouched, the app makes no LLM calls. The silence
   event never exceeds its interval limit.
4. **Interruption**: type while she is speaking → the line stops and she
   answers the new input.
5. **Control**: with speaking first turned off, she never starts. A deleted
   memory is in no later prompt.

Tests run on a fake clock and a mock LLM. None needs a paid API call.

## 6. Not building

Each is decided separately if a real need shows up.

- A shared runtime package, or changes to ikiru
- Emotion, motivation or energy variables, or activity states such as `reading`
- Real embeddings, a vector database
- Background running, notifications, a lifecycle state machine
- Realtime voice, skills and outside agents, a native app, an inference server
  of its own

## 7. How to work

Read the code named in section 2 first; where it differs from this document,
the code wins. Order: a walking skeleton (an Iki character and a cascade
conversation) → 4.2 → 4.1 → 4.3. Making the repo public and releasing a
Charivo package need approval.
