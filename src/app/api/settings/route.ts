import { errorKind } from "../../../server/error-kind";
import { host } from "../../../server/host";
import { SettingsError, settingsView } from "../../../server/settings";
import { refuseCaller } from "../caller-check";

/**
 * What the user chose in Settings: her model, her character and the location.
 *
 * - `{op: "read"}`: what the form shows, never the key
 * - `{op: "save", ...}`: a `SettingsDraft`; it applies from the next start, so
 *   a written one restarts her
 */
export async function POST(request: Request) {
  const refusal = refuseCaller(request);
  if (refusal) return refusal;
  const { settings, env, restart } = host();
  if (!settings) return Response.json({ error: "Not found" }, { status: 404 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const { op, ...draft } = (body ?? {}) as Record<string, unknown>;
  if (op === "read") {
    return Response.json({
      success: true,
      settings: settingsView(settings.stored, env()),
    });
  }
  if (op !== "save") {
    return Response.json({ error: "op is read or save" }, { status: 400 });
  }

  try {
    await settings.save(draft);
  } catch (error) {
    if (error instanceof SettingsError) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    console.error(`Failed to write the settings: ${errorKind(error)}`);
    return Response.json(
      { error: "The settings couldn't be written, so nothing has changed." },
      { status: 500 },
    );
  }
  // It leaves this answer the time to go out.
  restart?.();
  return Response.json({ success: true });
}
