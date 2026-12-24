import { statSync } from "node:fs";
import { join, sep } from "node:path";

/**
 * The file under `dir`, the built page's folder, that a URL's path names
 * (`/` is index.html), or null when there is none or the path leaves the
 * folder.
 */
export function pageFile(dir: string, pathname: string): string | null {
  const path = pathname === "/" ? "/index.html" : decodeURIComponent(pathname);
  const file = join(dir, path);
  if (!file.startsWith(dir + sep)) return null;
  return statSync(file, { throwIfNoEntry: false })?.isFile() ? file : null;
}
