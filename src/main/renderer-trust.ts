/**
 * What counts as her own page, and what it may ask for. No port is open for
 * another page to reach, so this is the boundary: what the one window may load
 * and be granted. No `electron` import, so vitest can run it.
 */

export const SCHEME = "app";
export const HOST = "okaeri";
export const PAGE_URL = `${SCHEME}://${HOST}/`;

/**
 * The one address the window shows, in dev too. Not the whole origin: an
 * answer from `/api` shown in her place would leave her gone.
 */
export function isOwnPage(url: string): boolean {
  return url === PAGE_URL;
}

/**
 * Whether what is asked for is the camera and nothing with it, by the main
 * frame of her page: her eyes, never a microphone.
 */
export function isCameraAlone(
  permission: string,
  media: readonly string[] | undefined,
  frame: { isMainFrame: boolean; requestingUrl?: string },
): boolean {
  return (
    permission === "media" &&
    media?.length === 1 &&
    media[0] === "video" &&
    frame.isMainFrame &&
    isOwnPage(frame.requestingUrl ?? "")
  );
}
