import { describe, expect, it } from "vitest";
import { refuseCaller } from "./caller-check";

function request(headers: Record<string, string>) {
  return new Request("app://okaeri/api/chat", {
    method: "POST",
    headers,
    // Bytes, so that no content type is filled in for it.
    body: new TextEncoder().encode("{}"),
  });
}

describe("refuseCaller", () => {
  it.each(["application/json", "Application/JSON; charset=utf-8"])(
    "lets %s through",
    (type) => {
      expect(refuseCaller(request({ "content-type": type }))).toBeNull();
    },
  );

  it.each<Record<string, string>>([
    {},
    { "content-type": "text/plain" },
    { "content-type": "application/jsonp" },
  ])("refuses %j with 415", (headers) => {
    expect(refuseCaller(request(headers))?.status).toBe(415);
  });
});
