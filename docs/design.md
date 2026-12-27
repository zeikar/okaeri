# okaeri: how she works

The design behind the code: what was decided and why. Comments in the code
cite its sections (for example `docs/design.md 4.3`). Where this document and
the code disagree, the code wins and this document is fixed.

## 1. Goal

A character app that remembers what you talked about yesterday and, when you
open it after a while, brings it up first. A character, not a chatbot: she is
the same one after a restart and after a model swap. The name is what she
does when you come in (おかえり, "welcome back"), in her own words.

It makes no claim of real consciousness or feelings. The character is a new
one, not ikiru's Ikumi. Kaeri's model is a placeholder Iki character until
she is designed. Everything about a character is one folder under
`characters/`, a `character.json` and its model, picked in Settings, so one can
be swapped in without touching code. Two ship: Stella (`stella`, the default),
who speaks English, and Kaeri (`okaeri`), who speaks Korean; each has an
evaluation set (4.8). The folder's name is her `characterId`: a character is
replaced in place, in its folder, so memory carries over, and another character
remembers on its own.

## 2. Where it came from: nothing built that existed

It started from [ikiru](https://github.com/zeikar/ikiru)'s app shell: a
standalone web app, on Next and published `@charivo/*` packages, with the
cascade brain (`useVtuberShow.ts`, `adapters/charivo-cascade-port.ts`),
`@charivo/render-iki`, a Start button that unlocked audio, and a loopback
caller check. It is an Electron app now, so Next is gone, and with it the
button (4.3) and the check (3). Charivo's `examples/companion` is a monorepo
example (`workspace:*` dependencies, a shared tsconfig), so it was not copied
whole.

From `examples/companion`, it took:

- `src/memory/`: `MemoryFact` (without `embedding`, `kind`, invalidation and
  supersede links, since replaced facts are deleted), scored retrieval under a
  token budget (recency and importance; the relevance term and
  `queryEmbedding` go), the user-turn filter (`extract-facts.ts`)
- `src/app/lib/`: the invariant persona and the date and time block, without
  their `@charivo/realtime` and `relationship-guidance.ts` imports
- The memory screen's UI, with its data layer rewritten over API routes

A SQLite store already existed: Charivo commit `9438a2f5` deleted
`sqlite-memory-store.ts` (on `node:sqlite`) and its tests. Its queries and
tests from `9438a2f5^` were reused, adapted to this schema, leaving out its
embeddings, relationship fields, soft deletion, supersede links and schema
migrations (there is no old database to migrate). Its `/api/memory` routes are
not restored: they depend on `embedding.ts` and the old promotion. That commit
also removed a vitest shim, since vite-node 2.1.x can't resolve `node:sqlite`;
it is back in `vitest.config.ts`. The app's build imports `node:sqlite` as it
is.

Not brought over: the realtime session code and `useRealtimeSession.ts`,
`LocalStorageMemoryStore` and `client-store.ts`,
`decide-merge.ts`, `embedding.ts` and `promote.ts` (the LLM decides merges,
4.2),
`trigger.ts` (no checkpoints, 4.1), `relationship.ts` and
`relationship-guidance.ts` (4.1), ikiru's `directionRole: "user"` override,
which was for Gemini (her lines' directions stay at the system role), and
anything that calls out of
the machine on its own (analytics, CDN fetches).

## 3. Decided

- **A character engine, not an agent.** She owns the conversation loop, her
  memory and when to speak. Work she can't do herself goes to outside agents
  over A2A, later: the call is async, and its result comes back as
  `brain.submit({ kind: "event", ... })`, which she tells in her own voice. An
  agent is never her brain: an agent harness such as OpenClaw runs for
  minutes, and whether its run stops when Charivo's provider aborts the
  request is up to the gateway, which would break interruption and latency. An agent also brings its own memory and its own
  idea of when to speak.
- **The page performs, the server decides.** The brain, TTS and rendering run
  in the window's page, as in ikiru. Sessions, memory, threads, the
  speaking-first policy and the prompt live in Electron's main process, which
  is what "the server" means here and in the code: the page reaches its routes
  with `fetch("/api/...")`, over the app's own scheme and no port ("Local only"
  below). There is no preload and no IPC, so that is the one way in. Only
  `src/main/` imports Electron; the rest also runs under the tests and
  `pnpm eval`. On every request the chat route adds her context (memory,
  summaries, open threads, standing requests) to the page's system message,
  keeping the marker text Charivo appends for directions and events, so a
  change, such as a deletion, applies from the next line. What changes every
  line (the time, how long it has been, the thread to bring up now) goes
  instead in a system message just before the input, so the prompt's start
  stays the same from line to line and a provider's prompt cache, or a local
  server's reused KV cache, covers it. A local model's chat template must
  therefore accept a system message after the first, as Charivo's directions
  already need. The route also trims history to the context size. The page
  posts through Charivo's remote client, which sends the input each request
  answers (`input: { id, type }`, `@charivo/llm` 0.19), so the route can tell a
  user line from a cue, and the page reports how that turn settled under the
  same id. The page only notices events (entry, silence, a hidden or visible
  window, leaving) and asks the server what to do.
- **Cascade, typed input and TTS.** Realtime is remote-only, so it is not used.
  TTS is Supertonic 3 on the user's Mac, on a thread of the main process
  (`src/server/voice-worker.ts`), as it holds the thread it runs on. Its files,
  400 MB, are downloaded at the first opening from a pinned revision of
  Supertone's archive, checked by their hashes; Web Speech speaks until then.
  The thread ends with the window, for the half gigabyte it holds. It is told
  to end, not terminated: in the middle of ONNX Runtime's work that aborts the
  whole app. A quit waits for it, up to three seconds. Voice input (STT) comes after the MVP.
- **The LLM is swappable: a hosted API or a local model.** Every LLM call (her
  lines, closing a session, memory extraction) uses one LLM config (provider,
  endpoint, model, context size) on the server. One setting covers all, so
  choosing a local model keeps every transcript on the machine. Local models
  are reached through an OpenAI-compatible endpoint (Ollama, LM Studio, mlx-lm,
  llama.cpp), whose context size is taken as 4096 unless set (the server must
  be set to at least that). The OpenAI key is never sent to such an endpoint.
  The config is what Settings saved (4.5). Run from source, she takes one never
  saved there from the environment (`.env.example`), and `pnpm eval` reads the
  environment alone; an installed app takes no setting from it, since it isn't
  set up by whatever shell opened it.
- **Memory is swappable.** The app talks to memory only through the `Memory`
  interface (4.2). The MVP ships one implementation, ours; another, such as an
  open-source memory library, must be addable without touching the app and
  passes the same contract tests. A backend is given the app's LLM as an
  `LLMProvider`-shaped object (scripted in tests); a library that needs an
  endpoint is given the config instead. One that can't use either can't be
  used in local mode.
- **Conversations are kept.** Every turn stays in SQLite after its session
  closes. It never goes into a later conversation's prompt as is; the close
  calls (extraction and summary) read it, through whichever LLM is configured.
  It lets a failed close be retried with nothing lost, and lets a new memory
  backend be filled from past conversations. The memory screen can delete it.
- **No daemon.** Closing the window leaves the app in the tray, so that the
  session's close can finish; only the check for a newer version is scheduled
  there. Quit, in the tray's menu, doesn't wait for a close: what is unfinished
  is retried at the next entry. On open, her state is computed from the time
  passed since `lastSeenAt`.
- **Rules decide, the LLM talks.** Whether to speak is a pure-function policy,
  as in ikiru's `director/policy.ts`. The LLM is called only once the policy
  has decided to speak.
- **A gap in Charivo is fixed in Charivo and released,** not worked around
  here.
- **She updates herself, signed by a certificate of our own.** Electron's
  `autoUpdater` (Squirrel.Mac) installs only an update that meets the running
  app's signing requirement. A self-signed certificate gives every release the
  same one, so neither an Apple account nor an updater library is needed; ad
  hoc, each build is another app. The restart is the user's to choose, since
  it ends the visit. Only a release build has a feed to check.
- **Local only.** Main serves her page, its assets and `/api/*` on a scheme of
  its own, `app://okaeri`, so no port is open for another program or a web page
  to reach. The boundary is then the window, not the caller: it loads her page
  and nothing else, opens no other window, and is granted the camera alone,
  never a microphone. The routes still check that a POST is JSON. (In dev the
  page's files come through the same scheme from Vite's loopback port, which
  serves no route.) What she keeps is in Electron's `userData` folder:
  `~/Library/Application Support/okaeri` for the installed app, `okaeri dev`
  beside it for a local build, `.data/` (gitignored) from source, so dev never
  opens the installed app's memory. The database is there, with its schema
  version in `user_version`, and
  `settings.json`, with the OpenAI key as plain text in a file only the user can
  read. The keychain would keep it from the user's other programs, but without
  an Apple team it ties an item to the very build, so macOS would ask for the
  password after each update. The page learns only that a key is saved.
- **One visit at a time.** There is one window, and one instance: a second
  launch shows the first one's window, since two would share a database. A
  visit is one page's time with her. The page makes an id when it loads, and
  its claim at the entry starts the visit, in place of any other, since the
  newest page is the one the user is looking at. The conversation routes (chat,
  settled, and the moments she might speak at) serve only that page, with 409
  otherwise. One window still needs the id: a reload's new page can claim her
  before the old one's last requests arrive, and a request can arrive after its
  visit ended; neither may open, close or write in a session. A visit ends when
  its page reports leaving, when the window closes, or when the app quits,
  whichever comes first, and always the same way: the model stops on her lines
  and the session closes. The last two are main's own to see, so a close never
  depends on the page's report arriving. The page's id rides in the chat
  request's address, since Charivo's remote client sends no headers of ours. A
  page that is refused stops her line and covers her until it is reloaded.
- **Sulking and clinging are allowed as part of her personality,** derived
  from the time passed. In return, a setting turns off speaking first.
- **One clock.** Tests run on a fake clock, injected timers and a mock LLM,
  and none needs a paid API call. Nothing reads `Date.now()` or starts a raw
  timer directly. `pnpm test:e2e` runs the app itself against a stub model.

## 4. How it works

### 4.1 Sessions and closing them

Only a user line opens a session; a cue never does, whatever role it is sent
in. Her unprompted lines in the current visit (a greeting, a silence remark)
join the session the user's reply opens, so "it went fine" is stored with the
question it answers; the ones nobody answered are dropped at the next entry.

Turns get ids and times from the app, not from Charivo. A user line is written
by the chat route before the LLM is called. Her line is the reply the route
kept for that input, written with the time it was made once the page reports
(`/api/chat/settled`) that its turn settled heard: completed, or cancelled
after playback began. A line cut after playback began counts as heard in full,
because for a plain string line Charivo can't say how much was heard. A line
cancelled before playback began (`heardText === ""`) is never written. A line
whose speech (TTS) failed is written, as Charivo keeps it in history: her
caption already showed it. Only acknowledged writes are durable: a line lost
with a closing window before the server has it is lost.

A session ends after N minutes without a user line, when the visit ends (3),
or when the app is next opened and finds a session that was never closed.
Leaving is usually the window closing with the app still in the tray. The page
sends a keepalive request on `pagehide`, which is also how a reload ends the
visit, and main ends it on the window's closing whether or not that arrived.
Closing runs in two steps:

1. **Bookkeeping, no LLM, one transaction.** `endedAt` is set to the last
   turn's time, `lastSeenAt` becomes the later of itself and that time, and
   `sessionCount` goes up. This can't fail on the model, so the time passed is
   right even when the next step fails, and an old session closed late never
   moves `lastSeenAt` back.
2. **Memory, retried until done.** `memory.ingest` gets the session's turns.
   Only once every chunk is ingested does one LLM call return:
   - **Session summary**: fills `SessionRecord.summary`.
   - **Open threads**: things left without an outcome ("the interview on
     Friday", "the film for the weekend"). They are what she brings up first
     next time. The call gets the threads opened before this session and
     returns which of them it resolved, so a thread is not opened twice.
   - **Standing requests**: what the user asked her to keep doing ("call me
     boss", "keep it short"), quoted in their own words, since a paraphrase
     loses its force. The call gets the active ones and returns which the
     user took back; at most twelve stay active, the newest.

   The reply is validated: one without a usable summary, or whose lists
   aren't lists, counts as a failure. Small models copy example values and
   invent ids, so a thread id it wasn't shown is dropped and a date that
   doesn't parse is taken as none. A request is kept only if one of the
   session's user lines contains it, and not if it is already active or was
   taken back after the session ended; a new request and a withdrawal are
   dated at their session's end, when the user said them. A request is never
   cut, since its end can turn it around: one over 100 characters is dropped. One
   transaction writes the summary, threads and requests and marks the step
   done.

   Step 2 is not one transaction: each ingested chunk stays committed, and a
   retry picks up from the chunks not yet in the ledger.

Inputs are cut to fit the configured context size: a long session is ingested
in chunks, and its summary is built from per-chunk summaries. A thread with a
date expires three days after it, one without after two weeks. A failed
summary call writes nothing. Step 2 runs for one session at a time, the
earliest ended first, so a session sees the threads the ones before it
opened. A failed step 2 is retried at the next entry and, while her window is
open, on the next silence tick; after three failures, counted in SQLite, the
session is marked stuck and the memory screen shows it with a retry button. A
model that can't be used at all doesn't count: its settings are missing, its
server is down, or it refuses the key, the model's name or the account.
Deleting a session's conversation stops its step 2: it is no longer retried, a
run in progress is aborted and its unfinished results are discarded. Memory
items it already wrote stay, as in 4.5.

Once a session's step 2 completes, the chat route stops sending its lines
from the history the page keeps; the prompt has its summary instead.
Until then they are sent, so she doesn't forget the conversation while it is
being summarized. The route counts the lines this visit still needs (every
line from its earliest session not yet summarized on, but none from before a
conversation deleted this visit; her held lines; her replies not yet
reported; a cue is never in it, only her reply) and sends
only that many of the latest,
since the page's history holds them in that order; then it drops the oldest to fit
the context size, after her context and a reply's room. Her context is capped
per part, and each item at half its part, so a big hosted context doesn't
carry thousands of tokens of memory on every line and one long item doesn't
hide the rest.

A thread holds its text, its source session, an event date if it has one, an
expiry, and when it was closed. It expires a while after its event date, or
after a default lifetime without one. It closes when resolved, when she has
raised it (4.3) in a line kept in a session (a held line counts once the
user's next line takes it in), or when it expires.

The relationship is `lastSeenAt`, `lastEntryAt` and `sessionCount` only;
`rapport`, `addressStyle` and `flags` are not used in the MVP. `lastEntryAt`
is set when a page asks for her entry greeting, so a greeting nobody answered
is not repeated with the same elapsed time, and a page that went before
asking (a reload) doesn't count. Sessions, summaries,
threads and the relationship belong to the app, not to `Memory`: the policy
reads them, and a swapped memory backend would not know about them.

### 4.2 The `Memory` interface and our implementation

The seam sits at the level open-source memory libraries work at (add a
conversation, search, list, delete), not at the fact store, so one of them can
be wrapped without adopting our fact model:

```ts
interface Memory {
  /** A session's turns so far. Turns already ingested are skipped; earlier ones may be read as context. */
  ingest(scope: MemoryScope, sessionId: string, turns: Turn[], opts?: { signal?: AbortSignal }): Promise<void>;
  /** What to put in the prompt, within an estimated token budget. */
  recall(scope: MemoryScope, opts: { now: number; budgetTokens: number }): Promise<MemoryItem[]>;
  list(scope: MemoryScope): Promise<MemoryItem[]>;
  add(scope: MemoryScope, text: string): Promise<MemoryItem>;
  /** Permanent: the text is deleted, and ingesting the same turns again doesn't restore it. */
  remove(scope: MemoryScope, id: string): Promise<void>;
}
type MemoryItem = { id: string; text: string; createdAt: number };
```

The contract tests, which every implementation passes, cover: ingesting the
same turns twice adds nothing, a removed item does not come back when the same
turns are ingested again, and `recall` stays within budget. They run against
our implementation and an in-memory fake. Saying the same thing again in a
later session may create a new item; that is remembering, not resurrection.

Token budgets are estimates from one shared estimator that counts Korean and
Japanese characters as roughly a token each; the companion example's
`Math.ceil(length / 4)` undercounted them several times over. The prompt has
separate budgets for `recall` and for summaries and threads.

Our implementation is section 2's code on the restored SQLite store:

- An ingest ledger keyed by (sessionId, turn id) records which turns have been
  processed. A pass writes its facts and its ledger rows in one transaction,
  so a crash can't apply a pass twice, and a failed or unparseable LLM reply
  writes nothing.
- The extractor is one LLM call per chunk. It sees the unprocessed turns, a
  few earlier turns as context only, and the active facts within a budget. It
  returns each candidate with its action: add, update (with the fact it
  replaces) or retract (with the fact it retracts). This replaces
  `decide-merge.ts`, its English-only retraction markers, and the hashed fake
  embedder, which can't tell Korean or Japanese facts apart. `MemoryFact`
  loses `embedding`. The reply is JSON parsed defensively, since local models
  have no guaranteed JSON mode.
- The reply is checked like the companion example's user-turn filter: a candidate must
  cite an unprocessed user turn (not a context-only one), and an update or
  retract must name a fact the extractor was shown. Anything else is dropped.
- An update or retract is also dropped when the fact it targets is newer
  than the candidate's source turn, so a stuck old session retried late can't
  overwrite a newer correction.
- Ids are random, not a hash of the text. `remove` deletes the row, and an
  update or retract deletes the fact it replaces, so no hidden text stays
  behind (`secure_delete` overwrites it in the file too).
- The prompt gives notes and lines short ids (`n1`, `t1`), mapped back after:
  a small model copies a long random id wrongly. A reply whose items all have
  the wrong shape is a failure, not a session with nothing to remember.
- Passes over one session run one at a time; a pass that finds its turns
  ingested meanwhile (another connection) writes nothing and fails, to be
  retried.
- Retrieval keeps the companion example's recency and importance scoring. No keyword or
  vector relevance in the MVP: there is no query at session start, and FTS5's
  default tokenizer fails on Korean and Japanese.

What the app itself writes there, and the cues of 4.3, is in the language she
speaks (`src/conversation/wording.ts`: Korean for Kaeri, English for the rest).
Told in English, Kaeri greeted in translated English ("다시 와서 좋다") in half
of the samples, and in none told in Korean. Charivo's own few lines stay in
English, which made no difference.

Her situation says when the last conversation ended, on every line. Once this
one has begun, it also says so: greeted back after her own greeting, she
otherwise welcomed the user a second time ("또 왔네") in half of the samples.

The prompts whose answers she doesn't say
(closing a session, the notes) are in English for everyone.

### 4.3 Speaking first

| Event                                                 | Policy input                                           | Outcome                                                            |
| ----------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------ |
| Entry: the page is opened and seen                    | time passed, last entry, open threads                  | greets and raises a thread, or stays quiet if it just closed       |
| The window is visible again after G minutes or more   | same as entry                                          | same as entry                                                      |
| The camera sees the user again after A minutes away   | as a return, and her unanswered remarks in a row       | as a return when contact was long ago, or one light line, or quiet |
| Open, visible and silent for M minutes                | time of the last line, her unanswered remarks in a row | one remark if the interval and the unanswered cap allow, or quiet  |

There is no entry screen: she comes in by herself once her stage has loaded
and the page is looked at, visible and focused (a window left behind others
waits), and that is the moment she welcomes the user back. She is heard from
that first line: main turns off Chromium's rule that a page plays no sound
before a click or a key. Silence remarks stop while the window is hidden and
after K in a row go unanswered. M is shorter than the session timeout N.

On entry, the server first does step 1 for any unclosed session (fast, no
LLM). Step 2 usually finished in the tray; if it is still running, the server
waits a bounded time while she shows as idle, then aborts it (so a local server
that runs one request at a time is free for her greeting), leaves it for a
retry and decides with what it has. If the user leaves during that wait, the
greeting is dropped and the close goes on, since nobody is waiting for the
model.

When the policy says speak, it picks at most one thread. The cue goes to the
brain as a `direction` with fixed text; the thread's text, which came from the
user, goes under "Bring up now" ("지금 꺼낼 얘기") in the system message just before the cue
(framed as information, not instructions), never into the cue. The
server remembers which thread the cue was for and closes it when her line for
that cue is written. Telling her to raise the thread first is part of the
persona. A cue is dropped if the user has spoken since the policy decided, or
while her reply to the user is in progress, so it never cuts that reply.
Silence is a normal outcome. With the setting off, no event makes her speak.

At entry the policy greets a first meeting, stays quiet when the last
conversation or her last greeting was less than ten minutes ago (a reload),
and otherwise welcomes the user back. The thread it picks is one whose day
has passed (the latest), else the newest without a day. A thread dated today
or later is not raised at entry, since raising it closes it and it may not
have happened yet, nor is one just talked about: mentioned less than three
hours ago, counted from its session's end, not from a late close. Those stay
in her context as open threads, so she can still wish the user luck. The cue tells her to ask about the thread under "Bring up
now", or just to welcome the user back when her context has none (it was
deleted or closed meanwhile). The time of day and the time passed reach
her through her context (3), not the policy, but for one thing: after a week
or more without contact the cue says so, since she otherwise greeted three
weeks like three days. The wait for a running close is ten seconds,
and only when she is going to speak; the visit route answers the entry with
the cue, and the page drops it if the user typed meanwhile. The settings
sheet has the toggle, kept in SQLite; when she runs from source,
`OKAERI_SPEAK_FIRST=off` keeps it off whatever the toggle says.

G is 30 minutes, M 10 and K 2. A window come back to is decided like an entry,
with the visit's last line counting as contact; the visit goes on, so its held
lines stay. The page sends a silence tick after M minutes visible and idle, the
user not writing to her (the wait is held while a draft is in the focused
field, and starts over when it goes); the server checks the interval itself,
from the visit's last line or cue, and counts her cued lines (the greeting too)
since the user's last line against K. She stays quiet while a close is running.
A quiet tick is when closes stopped at entry, or failed, are retried, since the
model is free then. A return doesn't raise again a thread her unanswered
greeting already raised. The page also drops a cue that arrives while the
window is hidden, including the entry's: nothing is said to an empty room.

A is 3 minutes. With the camera on (4.9), a face missing for A means the user
stepped away: silence ticks wait meanwhile, and the face coming back is a
moment. When the visit's last contact was G' (the entry's 10 minutes) ago or
more, it is a return; sooner, she notices it in one light line, under the
unanswered cap and not while a close runs, and the line counts toward K like
any other cued line.

### 4.4 Interruption

User input is `brain.submit({ kind: "user" })`, and the brain cuts the line in
progress. The result of a cut turn (`cancelled`) must not overwrite state or
memory beyond the rule in 4.1.

The model must stop on a cut line too, or it keeps a local server busy while
the next one waits. The page drops its request, but main can't see that:
Electron's `protocol.handle` doesn't abort the request's own signal. So the
page's report that the turn settled unheard (4.1) is what stops the call, and
the end of the visit stops any still running. When that report is lost, the
model finishes a reply nobody hears, and it isn't written.

### 4.5 The memory screen

It is the lower part of the settings sheet. At the top is a form for her model
(OpenAI with a key, or a local server with its base URL, model name and context
size), her character and the location; then come the speaking-first (4.3) and
camera (4.9) switches, which apply at once.

Saving the form restarts the app (run from source, it only quits, since a
relaunch would lose the dev server). The model, the character and the location
are read once, at startup, so none of them has to be swapped under a
conversation, a close or the memory's scope. A save stores the character and
the location shown even when they weren't touched, so from source the
environment's no longer count after one. A conversation whose memory step
hasn't finished is read by the model chosen last, and the form says so: it may
be a hosted one. A saved key that can't be read, or a damaged file, leaves her
without a model until one is entered again, never on another that the
environment names, so no conversation goes to a provider the user didn't
choose. Without a model, as on the first run, she doesn't come in, and the page
asks for one.

The memory screen lists, adds and deletes memory items; lists session
summaries, open threads and standing requests, each deletable; shows stuck
sessions with a retry button; and can delete the kept conversations. Deleting
removes that record from every later prompt. It doesn't chase the same
information into other records: a summary that mentions a deleted item stays
until it is deleted too, and a kept conversation can bring it back if it is
ingested into a new backend.

The settings sheet is over the stage, not a page of its own, so opening it
doesn't end the visit (3), and nothing on it is the visit's, so it also opens
while she isn't in. A conversation is deleted as its
kept lines, which ends its step 2 (4.1); its summary, threads and requests stay
until each is deleted, and the session going on can't be deleted. The session
stays listed, by its date, once both its lines and its summary are gone: the
chat route still needs it, while the visit lasts, to know which lines in the
page's history were deleted.

### 4.6 Charivo gaps

Status: the first three are fixed in `@charivo/core` 0.45 and
`@charivo/llm` 0.18, and the fourth in core 0.46 and llm 0.19, which okaeri
uses. The fifth was dropped, and the last is fixed in `@charivo/tts` 0.13,
which okaeri uses too.

- OpenAI provider: no `baseURL`, temperature 0 can't be sent
  (`temperature || 0.7`), a fixed 30-second timeout.
- `RemoteLLMClient` in the browser: its own fixed 30-second timeout, so a slow
  local reply fails even when the server allows it.
- `LLMProvider.generateResponse` takes no `AbortSignal`, so an interrupted
  reply keeps a local server busy.
- The browser's `LLMClient` is told only the messages, not which input a
  request answers, so the route can't tell a user line from a cue (3).
- Dropped: a reply whose speech failed stays in the brain's history, and that
  is right. Her caption shows the line at `performance:start`, before TTS, so
  it was read; and while TTS is down, rolling each one back would leave the
  model none of her answers.
- The Web Speech player, the fallback when her own voice isn't there, never set
  `utterance.lang`, so a browser in another language than hers read her
  lines with its own voice. Fixed in `@charivo/tts` 0.13: the page hands the
  player her language, and the browser picks a voice for it when the system
  has one.

Each fix was checked through the whole path: a local reply that takes more
than 30 seconds arrives, and an interrupt frees the server. Whether an
aborted request frees the server also depends on the local server cancelling
on disconnect.

### 4.7 Her face, the scene and the weather

Her model declares its expressions and gestures, each with a description. As
she starts a line, `@charivo/avatar`'s director asks her model which fit it
(`/api/chat/face`), about 500 tokens a line, and holds the face until the line
ends. She doesn't wait for the answer, which takes about a second and a half
on OpenAI: her voice would start that much later. One later than five seconds
is dropped, as the line is mostly said by then. Her mouth follows the sound of
her own voice; Web Speech gives no sound to follow, so with it the mouth is
only an imitation from the text.

She is in her room, not on a blank stage. The sky is drawn in code for the
local hour (dawn, day, dusk, night, stars), her room is an optional image in
her folder whose window panes are transparent, so that sky shows through, and
the same hour tints the room, lights its lamp at night and dims her a little.
A character without a room stands against the sky. With a location in Settings,
the server reads the weather there from Open-Meteo, at most every 15 minutes
while she is open, the location rounded to about a kilometre: dawn and dusk
move to the sun's real hours, clouds grey the sky and dim the room, rain, snow
and fog are drawn past the window, and her situation says the current weather,
to mention only when it fits. Unset, nothing leaves the machine and the sky is
clear.

### 4.8 The evaluation sets

A few dozen scenarios for each character, the same ones in the language she
speaks (Stella's in English, Kaeri's in Korean), run against a real model,
scoring whether she uses what she remembers when she should, doesn't when she
shouldn't, invents nothing, and keeps time straight (how long it has been, what
is past). It costs paid calls, so it runs only when asked, not with
`pnpm test`. It is `pnpm eval` (`eval/`). Each scenario scripts earlier visits,
both sides, and closes them through the real memory step on a fake clock; then the
visit itself runs on the server's own code, with Charivo's brain headless in
place of the page, and a model judges each expectation. Her model comes from
the environment (`.env.local`), not from Settings. A model grading itself is
lenient, so the judge can be another: any OpenAI-compatible server, or the
Claude Code CLI for an account without an API key. Her own model is the
default, so a run needs nothing more than she does.

### 4.9 The camera

Off by default; the settings sheet turns it on, and the setting is kept with
the page, not in her memory, since the camera is the machine's. Main grants the
page video alone: a request with audio in it is refused. While she is open and
visible, a face detector (MediaPipe's BlazeFace short range) reads frames in
the page, about 15 a second, and no frame or position leaves it. Its runtime
comes from the `@mediapipe/tasks-vision` package and its model from `vision/`,
both shipped in the app's resources and served by it (`/api/vision`), so
nothing is fetched from elsewhere. The library also sends Google usage logs on
its own (`odml.pa.googleapis.com`, with no setting to stop it); the
`connect-src` policy main answers the page with (its own scheme, and `data:`
and `blob:` within the page) blocks them, and any other fetch, XHR or WebSocket
the page would open out of the machine. The detector is made once per page and
kept; hiding the window or turning the camera off stops only the camera. Where
the face is, her eyes are, smoothed and mirrored as if she looked out of the
screen; with the camera on and no face, they wander, and while she thinks they
go where her loop takes them either way. A face gone for a second is gone; gone
for A minutes, the user is away (4.3). Denied, missing or failing, the switch
stays on and the settings sheet says why, while her eyes are held as with the
camera off. A user beyond the short range model's reach (about two metres), or
looking down at a phone for A minutes, counts as away; that costs one light
line when they look up.

## 5. Not building

Each is decided separately if a real need shows up.

- Calling outside agents (A2A), skills, tools
- A second memory backend (the interface and contract tests are what make it
  cheap later)
- Rapport, address style, emotion, motivation or energy variables, activity
  states such as `reading`
- Knowing how much of a cut line was heard (streamed lines)
- Checkpoints during a session
- A shared runtime package, or changes to ikiru
- Real embeddings, a vector database, keyword search
- Anything in the tray beyond finishing a close: notifications, remarks while
  the window is closed, a lifecycle state machine
- Realtime voice, an inference server of its own
- Notarization, Windows and Linux builds, a mobile app, the browser version
