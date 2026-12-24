import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { app, BrowserWindow } from "electron";

import { setHost } from "../server/host";
import { handleScheme, PAGE_URL, registerScheme } from "./protocol";

// She greets aloud before anyone has clicked.
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

if (!app.isPackaged) {
  // Dev keeps its own data, so it never opens the installed app's memory.
  app.setPath("userData", resolve(process.env.OKAERI_USER_DATA_DIR || ".data"));
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
}

setHost({
  resourcesDir: app.isPackaged ? process.resourcesPath : process.cwd(),
  databasePath: join(app.getPath("userData"), "okaeri.db"),
  // An installed app isn't set up by whatever shell opened it.
  env: () => (app.isPackaged ? {} : process.env),
});

registerScheme();

function openWindow(): void {
  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: { sandbox: true },
  });
  void window.loadURL(PAGE_URL);
}

// Without a listener Electron quits here. She stays: closing the window ends
// the visit, and the conversation's close still has to run.
app.on("window-all-closed", () => {});

void app.whenReady().then(() => {
  handleScheme();
  openWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) openWindow();
  });
});
