/** The settings form's calls to `/api/settings`. */
import type { SettingsDraft, SettingsView } from "./settings-view";

export async function readSettings(): Promise<SettingsView> {
  const { settings } = await call({ op: "read" });
  if (!settings) throw new Error("The settings came back empty");
  return settings;
}

/** Once it answers, okaeri is about to restart. */
export async function saveSettings(draft: SettingsDraft): Promise<void> {
  await call({ op: "save", ...draft });
}

async function call(body: object): Promise<{ settings?: SettingsView }> {
  const response = await fetch("/api/settings", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const answer = (await response.json().catch(() => ({}))) as {
    settings?: SettingsView;
    error?: unknown;
  };
  if (!response.ok) {
    throw new Error(
      typeof answer.error === "string"
        ? answer.error
        : `The settings answered ${response.status}`,
    );
  }
  return answer;
}
