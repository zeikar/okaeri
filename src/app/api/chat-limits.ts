/**
 * Bounds for the chat route, an unauthenticated proxy onto the user's OpenAI
 * key or a local model server (`llm-config.ts`), so the defence is shape: the
 * model comes from the server's config, never the request, and what one
 * request can carry is bounded. Only her own window reaches it, on
 * app://okaeri, and there is deliberately no rate limiting or request
 * counting.
 */

/**
 * `LLMManager` sends at most the last `maxHistoryTurns * 2` history messages,
 * whatever their kind: a cue is never stored but its reply is, so the window
 * can hold replies only. The app passes this as `maxHistoryTurns`, so the
 * manager never sends more than the route accepts.
 * `LLMManager`'s default of 40 turns (80 messages) would exceed any sane route
 * cap, and a long conversation would then be rejected mid-way.
 */
export const MAX_HISTORY_TURNS = 20;

/**
 * The app sends no tools, but the route's request contract (copied from
 * ikiru) accepts them, so the tool headroom below stays.
 *
 * One tool round is an assistant message carrying the calls plus one `tool`
 * message per call; `LLMManager` runs at most three rounds. Four calls per
 * round is generous for a caller that sets an expression and plays a motion.
 *
 * TOOL_LOOP_ROUNDS mirrors `MAX_TOOL_ROUNDS` in @charivo/llm
 * (packages/llm/src/llm-manager.ts in Charivo), which is private, so it is copied here:
 * when that changes, change this with it.
 */
export const TOOL_LOOP_ROUNDS = 3;
export const TOOL_CALLS_PER_ROUND = 4;
const TOOL_ROUNDS_TOOL_RESULTS = TOOL_LOOP_ROUNDS * TOOL_CALLS_PER_ROUND;

/**
 * System message + a full history window + the input + tool-loop headroom:
 * 1 + 20 * 2 + 1 + 3 * (1 + 4) = 57. A cue is ephemeral, so it rides on top
 * of a full window instead of taking a place in it.
 */
export const CHAT_MAX_MESSAGES =
  1 + MAX_HISTORY_TURNS * 2 + 1 + TOOL_LOOP_ROUNDS * (1 + TOOL_CALLS_PER_ROUND);

/**
 * Everything below is paid input. `content` is not the only part of it — tool
 * schemas, tool-call arguments, and ids are forwarded to the provider too, so
 * the serialized payload is what has to be bounded.
 */
export const CHAT_MAX_MESSAGE_CHARS = 8_000;
export const CHAT_MAX_TOTAL_CHARS = 60_000;
export const CHAT_MAX_TOOLS = 24;

/**
 * The route bounds every reply it returns, because a reply comes back as an
 * assistant message in the next requests, and one too long for the limits above
 * would make every following turn fail validation. The budget is what is left
 * of CHAT_MAX_TOTAL_CHARS for replies once everything else a full request
 * carries is reserved. The worst case is a window of replies only: a cue is
 * never stored but its reply is, so a run of cues leaves nothing but replies
 * in history.
 *   system message                      6 000
 *   1 input x 400                         400  (on top of the window)
 *   12 tool results x 200                2 400  (3 rounds x 4 calls)
 *   left for replies         60 000 - 8 800 = 51 200
 *   replies: 40 in the window + 3 tool-round assistant messages = 43
 *   51 200 / 43 = 1 190 characters each, below CHAT_MAX_MESSAGE_CHARS.
 * A window that alternates inputs and replies holds fewer replies, so it fits too.
 *
 * The 400 covers the app's own cues with their markers and a typed line;
 * `MAX_INPUT_CHARS` bounds the latter.
 */
export const SYSTEM_MESSAGE_RESERVE_CHARS = 6_000;
const INPUT_RESERVE_CHARS = 400;
const TOOL_RESULT_RESERVE_CHARS = 200;
const REPLIES_PER_REQUEST = MAX_HISTORY_TURNS * 2 + TOOL_LOOP_ROUNDS;
export const CHAT_REPLY_MAX_CHARS = Math.min(
  CHAT_MAX_MESSAGE_CHARS,
  Math.floor(
    (CHAT_MAX_TOTAL_CHARS -
      SYSTEM_MESSAGE_RESERVE_CHARS -
      INPUT_RESERVE_CHARS -
      TOOL_ROUNDS_TOOL_RESULTS * TOOL_RESULT_RESERVE_CHARS) /
      REPLIES_PER_REQUEST,
  ),
);
/** The route trims each reply to TOOL_CALLS_PER_ROUND calls, so history never holds more. */
export const CHAT_MAX_TOOL_CALLS_PER_MESSAGE = TOOL_CALLS_PER_ROUND;
export const CHAT_MAX_TOOLS_BYTES = 32_768;
export const CHAT_MAX_TOOL_CALLS_BYTES = 16_384;
export const CHAT_MAX_TOOL_CALL_ID_CHARS = 256;

/** What the user may type in one line, so it fits the input reserve above. */
export const MAX_INPUT_CHARS = 300;

/**
 * Pinned so the route picks the OpenAI model it pays for instead of
 * inheriting the provider default. A local server's model is the one chosen
 * in Settings, or named in `OKAERI_LLM_MODEL`.
 */
export const CHAT_OPENAI_MODEL = "gpt-5.6-terra";

/**
 * How long the browser waits for `/api/chat`. Only a hang guard: the server's
 * own LLM timeout (`OKAERI_LLM_TIMEOUT_MS`), which must be shorter, is the
 * real bound.
 */
export const CLIENT_LLM_TIMEOUT_MS = 180_000;

/**
 * The TTS route's bound on a speaking style: one short phrase, so a longer one
 * is not from this app.
 */
export const TTS_INSTRUCTIONS_MAX_CHARS = 300;
