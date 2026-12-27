import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";

import type { MemoryView } from "../src/app/lib/memory-view";
import type { SettingsView } from "../src/app/lib/settings-view";
import { isolatedEnv } from "./isolation";
import { replyTo, startStub, SUMMARY } from "./stub-llm";

// One story, each spec going on from the last.
test.describe.configure({ mode: "serial" });

let userData: string;
let stub: Awaited<ReturnType<typeof startStub>>;
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  userData = mkdtempSync(join(tmpdir(), "okaeri-e2e-"));
  stub = await startStub();
});

test.afterAll(async () => {
  await app?.close();
  stub.close();
  rmSync(userData, { recursive: true, force: true });
});

function launch(): Promise<ElectronApplication> {
  return electron.launch({
    args: ["--mute-audio", join(__dirname, "../out/main/index.js")],
    env: isolatedEnv(userData),
  });
}

/**
 * Keeps her from being heard, as Web Speech speaks through the OS, past
 * `--mute-audio`, and from downloading her own voice.
 */
function silenceHer(): void {
  const { fetch } = window;
  window.fetch = (input, init) =>
    input === "/api/tts"
      ? Promise.resolve(new Response(null, { status: 502 }))
      : fetch(input, init);
  speechSynthesis.speak = (utterance) => {
    utterance.dispatchEvent(new Event("end"));
  };
}

/** The window's page, reloaded so that it certainly runs `silenceHer`. */
async function silenced(window: Page): Promise<Page> {
  await window.reload();
  return window;
}

async function say(line: string): Promise<void> {
  // Filling waits until she is in and the input is enabled.
  await page.getByLabel("Message").fill(line);
  await page.getByRole("button", { name: "Send" }).click();
}

/** What the page is told by one of its `read` calls. */
function read<T>(path: string): Promise<T> {
  return page.evaluate(async (path) => {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "read" }),
    });
    return response.json();
  }, path);
}

test("first run: she asks for a model and keeps the one she is given", async () => {
  app = await launch();
  page = await app.firstWindow();
  await page.getByRole("button", { name: "Choose a model" }).click();
  await page.getByLabel("Local server").check();
  await page.getByLabel("Base URL").fill(`${stub.origin}/v1`);
  await page.getByLabel("Model name").fill("stub");

  // Unpackaged, she exits without starting again.
  const exited = app.waitForEvent("close");
  await page.getByRole("button", { name: "Save" }).click();
  await exited;

  const saved = JSON.parse(
    readFileSync(join(userData, "settings.json"), "utf8"),
  );
  expect(saved.llm).toMatchObject({
    provider: "local",
    baseURL: `${stub.origin}/v1`,
    model: "stub",
  });
});

test.describe("with a model", () => {
  test.beforeAll(async () => {
    app = await launch();
    await app.context().addInitScript(silenceHer);
    page = await silenced(await app.firstWindow());
  });

  test("talking: a line reaches the model and its reply shows", async () => {
    const line = "I planted tomatoes today.";
    await say(line);
    await expect(page.getByText(replyTo(line))).toBeVisible();
    expect(stub.asked("line").at(-1)?.messages.at(-1)).toEqual({
      role: "user",
      content: line,
    });
    await expect
      .poll(() => stub.asked("face").at(-1)?.messages.at(-1)?.content)
      .toBe(replyTo(line));
  });

  test("interrupting: a new line stops the model on the last one", async () => {
    const held = stub.hold("Tell me a long story.");
    await say("Tell me a long story.");
    await expect.poll(() => held.received).toBe(true);
    await say("Never mind.");
    await expect.poll(() => held.closed).toBe(true);
  });

  test("remembering: a closed window's conversation is there next time", async () => {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].close(),
    );
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()),
      )
      .toHaveLength(0);
    await expect
      .poll(() =>
        stub.requests
          .map(({ kind }) => kind)
          .filter((kind) => kind !== "line" && kind !== "face"),
      )
      .toEqual(["extractor", "summary"]);

    const opened = app.waitForEvent("window");
    await app.evaluate(({ app }) => app.emit("activate"));
    page = await silenced(await opened);
    // The model is asked for the summary before it is written.
    await expect
      .poll(async () => {
        const { memory } = await read<{ memory: MemoryView }>("/api/memory");
        return memory.sessions.map(({ summary }) => summary);
      })
      .toEqual([SUMMARY]);

    const line = "Do you remember what I planted?";
    await say(line);
    await expect(page.getByText(replyTo(line))).toBeVisible();
    expect(stub.asked("line").at(-1)?.messages[0].content).toContain(SUMMARY);
    expect(existsSync(join(userData, "okaeri.db"))).toBe(true);
  });

  test("the boundary: her page reaches this app and nothing else", async () => {
    const reached = await page.evaluate(
      (url) =>
        fetch(url).then(
          () => true,
          () => false,
        ),
      `${stub.origin}/probe`,
    );
    expect(reached).toBe(false);
    expect(stub.requests.map(({ path }) => path)).not.toContain("/probe");

    const microphone = await page.evaluate(() =>
      navigator.mediaDevices.getUserMedia({ audio: true }).then(
        () => "granted",
        (error: Error) => error.name,
      ),
    );
    expect(microphone).toBe("NotAllowedError");
    expect(await page.evaluate(() => "require" in window)).toBe(false);

    const { settings } = await read<{ settings: SettingsView }>(
      "/api/settings",
    );
    // Whether there is one is all it says of a key.
    expect(
      Object.keys(settings.llm).filter((name) => /key/i.test(name)),
    ).toEqual(["keyStored"]);
  });
});
