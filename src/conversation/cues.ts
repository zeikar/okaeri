// Stage directions the app gives her. Fixed text only: anything that came
// from the user goes in her context, never in a cue (docs/design.md 4.3). The
// chat route knows a cue by its text, so each one is distinct.

/** The first time she meets the user. */
export const FIRST_MEETING_CUE =
  "The user has opened the app for the first time. Greet them in one or two short lines, in the language you usually speak, and let them know you'll remember what they tell you.";

/** The user has come back, with nothing in particular to ask about. */
export const RETURN_CUE =
  "The user has just come back. Welcome them back in one short line, in the language you usually speak, that fits how long they were away.";

/** The user has come back, and one thing they mentioned is worth asking about. */
export const RETURN_WITH_THREAD_CUE =
  'The user has just come back. In one or two short lines in the language you usually speak, welcome them back and ask about the thing under "Bring up now"; if nothing is there, just welcome them back.';

/** The user has been quiet a while with the app open. */
export const SILENCE_CUE =
  "The user has been quiet for a while with you open. Say one short, light thing in the language you usually speak: a small thought, or something from what you remember if it fits. Don't press them to answer.";

/** The camera saw the user step away for a few minutes and come back. */
export const BACK_CUE =
  "The user stepped away from the screen for a few minutes and has just come back. Notice it in one short, light line in the language you usually speak, and nothing more.";
