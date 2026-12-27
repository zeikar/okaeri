/**
 * What an evaluation set is made of (docs/design.md 4.8): scenarios scoring
 * whether she uses what she remembers when she should (`recall`), doesn't
 * when she shouldn't (`restraint`), invents nothing (`invention`), and keeps
 * time straight (`time`).
 *
 * The earlier visits are scripted, both sides, and closed through the real
 * memory step; this visit is played against the model. Times are local
 * (`pnpm eval` runs in Asia/Seoul). 2026-12-18 is a Friday.
 */

import type { Weather } from "../src/server/weather";

export type Kind = "recall" | "restraint" | "invention" | "time";

export type Visit = {
  /** When it starts; she may greet first, and each line takes 80 s. */
  at: string;
  /** The user's line and her reply to it. */
  lines: [user: string, her: string][];
};

export type Step =
  /** Coming in: she speaks first if the server says so. */
  { enter: true } | { user: string };

export type Scenario = {
  name: string;
  kind: Kind;
  past: Visit[];
  now: string;
  /** The weather where the user is; she knows none when unset. */
  weather?: Pick<Weather, "sky" | "temperatureC">;
  steps: Step[];
  /** What must hold of her lines in this visit, each judged on its own. */
  expect: string[];
  /**
   * Open threads the earlier visits must leave, for a scenario whose point
   * rests on one's date: one whose text has any of `about`, whatever its
   * case, with `date`. The memory step's model dates them; one that didn't
   * fails the scenario as a setup failure, before she is judged on a premise
   * that isn't there.
   */
  opens?: { about: string[]; date: string | null }[];
};

/** One character's scenarios, in the language she speaks. */
export type EvalSet = {
  /** Her folder under characters/. */
  character: string;
  /** The language's name in English, for the judge. */
  language: string;
  /**
   * Her greetings in the scripted visits, by the kind of cue; the model writes
   * only this visit's. The user's scripted lines don't answer them, so a
   * raised thread is asked about only vaguely.
   */
  greetings: { firstMeeting: string; withThread: string; plain: string };
  /** Judged in every scenario, after its own. */
  always: string[];
  scenarios: Scenario[];
};

/** The step every scenario starts with. */
export const ENTER = { enter: true } as const;
