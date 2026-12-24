import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { pageFile } from "./page-file";

describe("pageFile", () => {
  let root: string;
  let dir: string;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "okaeri-page-"));
    dir = join(root, "renderer");
    mkdirSync(join(dir, "assets"), { recursive: true });
    writeFileSync(join(dir, "index.html"), "");
    writeFileSync(join(dir, "assets", "index.js"), "");
    // Outside the folder, beside it and with its name as a prefix.
    writeFileSync(join(root, "secret"), "");
    mkdirSync(join(root, "renderer-old"));
    writeFileSync(join(root, "renderer-old", "index.js"), "");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("finds the page and its assets", () => {
    expect(pageFile(dir, "/")).toBe(join(dir, "index.html"));
    expect(pageFile(dir, "/assets/index.js")).toBe(
      join(dir, "assets", "index.js"),
    );
  });

  it.each(["/missing.js", "/assets"])("has no file for %s", (path) => {
    expect(pageFile(dir, path)).toBeNull();
  });

  it.each([
    "/..%2fsecret",
    "/%2e%2e%2fsecret",
    "/assets/..%2f..%2fsecret",
    "/..%2frenderer-old/index.js",
  ])("doesn't leave the folder for %s", (path) => {
    expect(pageFile(dir, path)).toBeNull();
  });
});
