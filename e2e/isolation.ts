/**
 * The environment the app is launched in: its own `userData`, and no way to a
 * paid model, whatever the shell or `.env.local` sets.
 */
export function isolatedEnv(userData: string): Record<string, string> {
  // Without the dev server's address, so the built page is the one tested.
  const { ELECTRON_RENDERER_URL: _, ...inherited } = process.env;
  const env = { ...inherited, OKAERI_USER_DATA_DIR: userData } as Record<
    string,
    string
  >;
  // Empty rather than left out: main fills in what is missing from
  // `.env.local`, and leaves what is there.
  for (const name of [
    ...Object.keys(env).filter((name) => name.startsWith("OPENAI_")),
    "OPENAI_API_KEY",
    "OKAERI_LLM_BASE_URL",
    "OKAERI_LLM_MODEL",
    "OKAERI_LLM_API_KEY",
    "OKAERI_LLM_TIMEOUT_MS",
    "OKAERI_LLM_CONTEXT_TOKENS",
    "OKAERI_CHARACTER",
    "OKAERI_LOCATION",
    "OKAERI_SPEAK_FIRST",
  ]) {
    env[name] = "";
  }
  return env;
}
