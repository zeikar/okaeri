import { getApp } from "../../../server/app";

/**
 * The weather where the user is, for the sky in her window: null unless
 * `OKAERI_LOCATION` is set, or while it can't be read.
 */
export async function GET() {
  const weather = (await getApp().weather?.current()) ?? null;
  return Response.json(
    { weather },
    { headers: { "Cache-Control": "no-store" } },
  );
}
