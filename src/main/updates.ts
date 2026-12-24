import { autoUpdater } from "electron";

import { host, setHost } from "../server/host";

/**
 * Where the newest release is described. The release workflow alone sets it
 * at build time: a local build is signed as another app, which macOS would
 * not let an update replace.
 */
const FEED = import.meta.env.MAIN_VITE_UPDATE_FEED;
const CHECK_EVERY_MS = 6 * 60 * 60_000;

/**
 * Downloads a newer release when there is one, and then has the page offer the
 * restart that installs it. macOS takes only an update signed with the
 * certificate this app was.
 */
export function watchForUpdates(): void {
  if (!FEED) return;
  autoUpdater.setFeedURL({ url: FEED, serverType: "json" });
  // Offline is normal; the next check tries again. The message is macOS's or
  // the updater's own, so nothing of the user's is in it.
  autoUpdater.on("error", (error) => {
    console.error(`Failed to update: ${error.message}`);
  });
  const timer = setInterval(
    () => autoUpdater.checkForUpdates(),
    CHECK_EVERY_MS,
  );
  autoUpdater.on("update-downloaded", (_event, _notes, version) => {
    // Another check would download it again.
    clearInterval(timer);
    setHost({
      ...host(),
      update: { version, install: () => autoUpdater.quitAndInstall() },
    });
  });
  autoUpdater.checkForUpdates();
}
