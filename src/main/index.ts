import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { app, BrowserWindow, Menu, safeStorage, session, Tray } from "electron";

import trayIcon from "../../resources/trayTemplate.png?asset";
import { endCurrentVisit } from "../server/app";
import { errorKind } from "../server/error-kind";
import { host, setHost } from "../server/host";
import { createSettingsStore, settingsEnv } from "../server/settings";
import { handleScheme, registerScheme } from "./protocol";
import { isCameraAlone, isOwnPage, PAGE_URL } from "./renderer-trust";
import { watchForUpdates } from "./updates";

// She greets aloud before anyone has clicked.
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

if (!app.isPackaged) {
  // Dev keeps its own data, so it never opens the installed app's memory.
  app.setPath("userData", resolve(process.env.OKAERI_USER_DATA_DIR || ".data"));
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
} else {
  // The SDK reads some of these itself, such as another base URL for the key.
  for (const name of Object.keys(process.env)) {
    if (name.startsWith("OPENAI_")) delete process.env[name];
  }
}

// One database, one of her: a second launch shows the first one's window. The
// lock is per `userData`, so it is taken once that is set. `exit`, since after
// a `quit` the rest of this file would still run.
if (!app.requestSingleInstanceLock()) app.exit();

setHost({
  resourcesDir: app.isPackaged ? process.resourcesPath : process.cwd(),
  databasePath: join(app.getPath("userData"), "okaeri.db"),
  // An installed app isn't set up by whatever shell opened it.
  env: () => (app.isPackaged ? {} : process.env),
});

registerScheme();

/**
 * Reads what Settings saved and has the host go by it. After `ready`:
 * `safeStorage` can't decrypt before.
 */
async function applySettings(): Promise<void> {
  const settings = await createSettingsStore({
    file: join(app.getPath("userData"), "settings.json"),
    cipher: {
      encrypt: (text) => safeStorage.encryptStringAsync(text),
      decrypt: async (encrypted) =>
        (await safeStorage.decryptStringAsync(encrypted)).result,
    },
  });
  const env = settingsEnv(settings.stored, host().env());
  setHost({ ...host(), env: () => env, settings, restart });
}

/** Long enough for the save's answer to be shown, not only to arrive. */
const RESTART_DELAY_MS = 1_000;

function restart(): void {
  setTimeout(() => {
    // The new process starts once this one is gone, and its lock with it.
    if (app.isPackaged) app.relaunch();
    // A relaunch would lose electron-vite's dev server.
    else console.log("Settings saved: start her again to use them.");
    app.quit();
  }, RESTART_DELAY_MS);
}

function openWindow(): void {
  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: { sandbox: true },
  });
  // Nothing in the UI leads anywhere else, so nothing is handed to the OS
  // either. A reload stays on her page.
  window.webContents.on("will-frame-navigate", (event) => {
    if (!isOwnPage(event.url)) event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.on("closed", leave);
  void window.loadURL(PAGE_URL);
}

function showWindow(): void {
  const [window] = BrowserWindow.getAllWindows();
  if (!window) return openWindow();
  if (window.isMinimized()) window.restore();
  window.show();
}

/**
 * Ends the visit from here too, so a session's close never depends on the
 * page's own report arriving. One that did has left no visit to end.
 */
function leave(): void {
  try {
    endCurrentVisit();
  } catch (error) {
    // The idle timer or the next entry closes that session (docs/design.md
    // 4.1).
    console.error(`Failed to end the visit: ${errorKind(error)}`);
  }
}

// Kept for the app's life: a collected tray takes its icon with it.
let tray: Tray | undefined;

function addTray(): void {
  tray = new Tray(trayIcon);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Open ${app.name}`, click: showWindow },
      { label: `Quit ${app.name}`, click: () => app.quit() },
    ]),
  );
}

/**
 * The camera is all her page is granted. Electron asks in two places, a check
 * and then a request, and each grants on its own what it isn't told to refuse.
 */
function guardPermissions(): void {
  session.defaultSession.setPermissionRequestHandler(
    (_contents, permission, callback, details) => {
      const media = "mediaTypes" in details ? details.mediaTypes : undefined;
      callback(isCameraAlone(permission, media, details));
    },
  );
  session.defaultSession.setPermissionCheckHandler(
    (_contents, permission, _origin, details) =>
      isCameraAlone(
        permission,
        details.mediaType && [details.mediaType],
        details,
      ),
  );
}

// Without a listener Electron quits here. She stays in the tray: closing the
// window ends the visit, and the conversation's close still has to run.
app.on("window-all-closed", () => {});
// A memory step in progress isn't waited for; the next entry retries it.
app.on("before-quit", leave);

void app.whenReady().then(async () => {
  await applySettings();
  handleScheme();
  guardPermissions();
  addTray();
  openWindow();
  watchForUpdates();
  app.on("activate", showWindow);
  app.on("second-instance", showWindow);
});
