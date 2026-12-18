// Stage directions the app gives her. Fixed text only: anything that came
// from the user goes in her context, never in a cue (docs/plan.md 4.3). The
// chat route knows a cue by its text, so each one is distinct.

/** The first time she meets the user. */
export const FIRST_MEETING_CUE =
  "The user has opened the app for the first time. Greet them in one or two short lines, in the language you usually speak, and let them know you'll remember what they tell you.";

/** The user has come back, with nothing in particular to ask about. */
export const RETURN_CUE =
  "The user has just come back. Say おかえり, then add one short line, in the language you usually speak, that fits how long they were away.";

/** The user has come back, and one thing they mentioned is worth asking about. */
export const RETURN_WITH_THREAD_CUE =
  'The user has just come back. Say おかえり, then, in one short line in the language you usually speak, ask about the thing under "Bring up now" in what you remember; if nothing is there, just welcome them back.';
