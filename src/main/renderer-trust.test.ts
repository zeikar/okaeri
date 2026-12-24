import { describe, expect, it } from "vitest";

import { isCameraAlone, isOwnPage, PAGE_URL } from "./renderer-trust";

describe("isOwnPage", () => {
  it("knows her page", () => {
    expect(PAGE_URL).toBe("app://okaeri/");
    expect(isOwnPage(PAGE_URL)).toBe(true);
  });

  it.each([
    "https://example.com/",
    "file:///index.html",
    "app://other/",
    "app://okaeri.example.com/",
    "app://okaeri/api/weather",
    "blob:app://okaeri/",
    "",
  ])("refuses %j", (url) => {
    expect(isOwnPage(url)).toBe(false);
  });
});

describe("isCameraAlone", () => {
  const herPage = { isMainFrame: true, requestingUrl: PAGE_URL };

  it("allows her page the camera", () => {
    expect(isCameraAlone("media", ["video"], herPage)).toBe(true);
  });

  it.each<[string, string[] | undefined]>([
    ["audio", ["audio"]],
    ["video and audio", ["video", "audio"]],
    ["an unknown device", ["unknown"]],
    ["no device", []],
    ["no list of devices", undefined],
  ])("refuses a request for %s", (_, media) => {
    expect(isCameraAlone("media", media, herPage)).toBe(false);
  });

  it("refuses every other permission", () => {
    expect(isCameraAlone("geolocation", ["video"], herPage)).toBe(false);
  });

  it.each([
    ["a foreign URL", { isMainFrame: true, requestingUrl: "https://a.test/" }],
    ["no URL", { isMainFrame: true }],
    ["a subframe", { isMainFrame: false, requestingUrl: PAGE_URL }],
  ])("refuses the camera to %s", (_, frame) => {
    expect(isCameraAlone("media", ["video"], frame)).toBe(false);
  });
});
