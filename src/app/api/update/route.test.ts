import { afterEach, describe, expect, it, vi } from "vitest";

import { host, setHost } from "../../../server/host";
import { GET, POST } from "./route";

const original = host();
afterEach(() => setHost(original));

const install = () =>
  POST(
    new Request("app://okaeri/api/update", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }),
  );

describe("/api/update", () => {
  it("has nothing to offer until an update is downloaded", async () => {
    expect(await (await GET()).json()).toEqual({ version: null });
    expect((await install()).status).toBe(409);
  });

  it("names the downloaded version, and installs it when asked", async () => {
    const update = { version: "0.2.0", install: vi.fn() };
    setHost({ ...original, update });
    expect(await (await GET()).json()).toEqual({ version: "0.2.0" });
    expect(update.install).not.toHaveBeenCalled();
    expect((await install()).status).toBe(200);
    expect(update.install).toHaveBeenCalledOnce();
  });
});
