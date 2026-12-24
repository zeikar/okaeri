import { host } from "../../../server/host";
import { refuseCaller } from "../caller-check";

/** The newer version that is downloaded and waits for a restart, or null. */
export async function GET() {
  return Response.json(
    { version: host().update?.version ?? null },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** Restarts her as that version. */
export async function POST(request: Request) {
  const refusal = refuseCaller(request);
  if (refusal) return refusal;
  const { update } = host();
  if (!update) {
    return Response.json({ error: "No update is ready" }, { status: 409 });
  }
  update.install();
  return Response.json({ success: true });
}
