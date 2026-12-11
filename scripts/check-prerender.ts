/**
 * After `pnpm build`: fail if the build prerendered /login or any page under
 * src/app/(dashboard). Those depend on the running server (its Authentik
 * issuer, the signed-in user, the database), so a prerendered copy would
 * show every visitor what the build machine saw.
 *
 * Usage: pnpm tsx scripts/check-prerender.ts
 */
import * as fs from "fs";
import { DASHBOARD_DIR, dashboardPageRoutes } from "./page-routes";

const MANIFEST = ".next/prerender-manifest.json";

function fail(message: string): never {
  console.error(`::error::${message}`);
  process.exit(1);
}

if (!fs.existsSync(MANIFEST))
  fail(`${MANIFEST} not found: run this after \`pnpm build\`.`);

const manifest: unknown = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
const routes =
  manifest &&
  typeof manifest === "object" &&
  "routes" in manifest &&
  manifest.routes &&
  typeof manifest.routes === "object"
    ? Object.keys(manifest.routes)
    : null;
// Next always prerenders its own /_not-found; without it the format changed
// and this check would pass by reading nothing.
if (!routes || !routes.includes("/_not-found"))
  fail(
    `${MANIFEST} has no "routes" listing /_not-found; its format changed, update this check.`,
  );

const dashboardRoutes = dashboardPageRoutes();
if (dashboardRoutes.length === 0)
  fail(`No pages found under ${DASHBOARD_DIR}; update this check.`);

const mustBeDynamic = new Set(["/login", ...dashboardRoutes]);
const prerendered = routes.filter((r) => mustBeDynamic.has(r));
if (prerendered.length > 0)
  fail(
    `Prerendered at build time, but these must render per request: ${prerendered.join(", ")}. ` +
      "Read request-time state (await connection(), cookies(), headers()) before anything else.",
  );

console.log(
  `No prerendered sign-in or dashboard page (${mustBeDynamic.size} checked; prerendered: ${routes.join(", ")}).`,
);
