/** The page files under src/app and their URL paths, for the scripts that walk the app's pages. */
import * as fs from "fs";
import * as path from "path";

export const APP_DIR = "src/app";
export const DASHBOARD_DIR = path.join(APP_DIR, "(dashboard)");

/** The URL path of a page file: route groups like `(dashboard)` drop out. */
export function routeOf(pageFile: string): string {
  const segments = path
    .relative(APP_DIR, path.dirname(pageFile))
    .split(path.sep)
    .filter((s) => s && !/^\(.*\)$/.test(s));
  return "/" + segments.join("/");
}

/** The URL path of every dashboard page file (a dynamic segment keeps its `[name]`). */
export function dashboardPageRoutes(): string[] {
  return pageFiles(DASHBOARD_DIR).map(routeOf);
}

export function pageFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return pageFiles(full);
    return /^page\.(tsx|ts|jsx|js)$/.test(entry.name) ? [full] : [];
  });
}
