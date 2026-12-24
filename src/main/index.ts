import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { app, BrowserWindow, session } from "electron";

import { setHost } from "../server/host";
import { handleScheme, registerScheme } from "./protocol";
import { isCameraAlone, isOwnPage, PAGE_URL } from "./renderer-trust";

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
  // Nothing in the UI leads anywhere else, so nothing is handed to the OS
  // either. A reload stays on her page.
  window.webContents.on("will-frame-navigate", (event) => {
    if (!isOwnPage(event.url)) event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  void window.loadURL(PAGE_URL);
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

// Without a listener Electron quits here. She stays: closing the window ends
// the visit, and the conversation's close still has to run.
app.on("window-all-closed", () => {});

void app.whenReady().then(() => {
  handleScheme();
  guardPermissions();
  openWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) openWindow();
  });
});
