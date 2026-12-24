import { describe, expect, it } from "vitest";
import { refuseCaller } from "./caller-check";

function request(headers: Record<string, string>) {
  return new Request("http://127.0.0.1:3003/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: "{}",
  });
}

describe("refuseCaller", () => {
  it.each(["127.0.0.1:3003", "localhost:3003"])(
    "lets a request for host %s through",
    (host) => {
      expect(refuseCaller(request({ host }))).toBeNull();
    },
  );

  it("lets the app window's own page through", () => {
    expect(refuseCaller(request({ origin: "app://okaeri" }))).toBeNull();
    expect(refuseCaller(request({ origin: "app://other" }))?.status).toBe(403);
  });

  it.each(["evil.example", "evil.example:3003", "127.0.0.1:3000"])(
    "refuses host %s with 403",
    (host) => {
      expect(refuseCaller(request({ host }))?.status).toBe(403);
    },
  );
});
