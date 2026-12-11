/**
 * Page vitals (report-only): LCP and CLS per dashboard page on a production build, cold and
 * warm, plus the layout-shift sources and each top-level card's final height (the heights a page
 * can reserve). No gate: it prints a table and writes JSON, and exits 0 whatever the numbers are.
 *
 *   tsx scripts/perf/page-vitals.ts --dir <standalone dir> [--pages /,/networth] [--reps 5]
 *       [--profile single-income] [--port 3100] [--settle 3000] [--sha <label>] [--out <file.json>]
 *       [--md <file.md>]
 *
 * It starts the standalone server (`node server.js` in --dir, DEMO_ONLY, the SQLite file in
 * --dir/data) itself. Per page and rep it restarts the server (empty server caches), loads the
 * page in a new browser context (cold), then loads it again in another new context (warm: the
 * server's caches are filled, the browser's HTTP cache is not). Each load reads LCP and
 * layout-shift entries from a PerformanceObserver and waits `--settle` ms after the network goes
 * idle. CLS is the largest session window (web-vitals rule: 1 s gap, 5 s cap); the plain sum is
 * kept as `clsTotal`. Output holds timings, selectors, heights and each card's heading text (60 characters at most).
 *
 * scripts/perf/page-vitals.sh builds and runs it on the reserved runner.
 */
import { spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import { dashboardPageRoutes } from "../page-routes";
import { median, sessionCls } from "./page-vitals-stats";
import { chromium, type Browser } from "@playwright/test";

/** Every static dashboard page route (a dynamic segment has no one URL), sorted, `/` first. */
export function dashboardRoutes(): string[] {
  return dashboardPageRoutes()
    .filter((route) => !route.includes("["))
    .sort((a, b) => a.localeCompare(b));
}

interface ShiftSource {
  selector: string;
  fromHeight: number;
  toHeight: number;
}
interface Shift {
  at: number;
  value: number;
  sources: ShiftSource[];
}
interface Card {
  label: string;
  top: number;
  height: number;
}
interface Load {
  status: number;
  lcp: number | null;
  lcpElement: string | null;
  cls: number;
  clsTotal: number;
  shifts: Shift[];
  cards: Card[];
}

const argv = process.argv;
function arg(name: string): string | undefined {
  const at = argv.indexOf(`--${name}`);
  return at < 0 ? undefined : argv[at + 1];
}

/** Runs in every page before its scripts: collects LCP and layout shifts on `window.__vitals`. */
function collectVitals() {
  const v: { lcp: number | null; lcpEl: string | null; shifts: Shift[] } = {
    lcp: null,
    lcpEl: null,
    shifts: [],
  };
  Object.assign(window, { __vitals: v });
  const sel = (n: Node | null): string => {
    const parts: string[] = [];
    let el = n instanceof Element ? n : (n?.parentElement ?? null);
    for (let d = 0; el && el.tagName !== "BODY" && d < 5; d++) {
      let s = el.tagName.toLowerCase();
      if (el.id) {
        parts.unshift(`${s}#${el.id}`);
        break;
      }
      const cls = (typeof el.className === "string" ? el.className : "")
        .split(/\s+/)
        .filter((c) => c && !/[\[\]:/]/.test(c))
        .slice(0, 2);
      if (cls.length) s += `.${cls.join(".")}`;
      const parent: Element | null = el.parentElement;
      if (parent) {
        const same = Array.from(parent.children).filter(
          (c) => c.tagName === el!.tagName,
        );
        if (same.length > 1) s += `:nth-of-type(${same.indexOf(el) + 1})`;
      }
      parts.unshift(s);
      el = parent;
    }
    return parts.join(" > ");
  };
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      // The DOM lib has no LCP entry type.
      const x = e as PerformanceEntry & { element?: Element | null };
      v.lcp = e.startTime;
      v.lcpEl = x.element ? sel(x.element) : null;
    }
  }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      // The DOM lib has no layout-shift entry type.
      const x = e as PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
        sources?: {
          node: Node | null;
          previousRect: DOMRectReadOnly;
          currentRect: DOMRectReadOnly;
        }[];
      };
      if (x.hadRecentInput) continue;
      v.shifts.push({
        at: e.startTime,
        value: x.value,
        sources: (x.sources ?? []).map((s) => ({
          selector: sel(s.node),
          fromHeight: Math.round(s.previousRect.height),
          toHeight: Math.round(s.currentRect.height),
        })),
      });
    }
  }).observe({ type: "layout-shift", buffered: true });
}

/** Runs in the page after it settles: the top-level cards in <main> and their heights. */
function readCards(): Card[] {
  const main = document.querySelector("main");
  if (!main) return [];
  const all = Array.from(
    main.querySelectorAll<HTMLElement>(".bg-surface-primary.rounded-lg.border"),
  );
  const top = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
  return top.map((el, i) => {
    const h = el.querySelector("h1,h2,h3,h4");
    const text = (h?.textContent ?? "").trim().replace(/\s+/g, " ");
    return {
      label: text ? text.slice(0, 60) : `card ${i + 1}`,
      top: Math.round(el.getBoundingClientRect().top + window.scrollY),
      height: Math.round(el.getBoundingClientRect().height),
    };
  });
}

const PORT = Number(arg("port") ?? 3100);
const BASE = `http://127.0.0.1:${PORT}`;
const SETTLE = Number(arg("settle") ?? 3000);
const PROFILE = arg("profile") ?? "single-income";

let server: ChildProcess | null = null;

async function startServer(dir: string) {
  server = spawn("node", ["server.js"], {
    cwd: dir,
    env: { ...process.env, PORT: String(PORT), HOSTNAME: "127.0.0.1" },
    stdio: "ignore",
  });
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.status < 500) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("the server did not start in 30 s");
}

async function stopServer() {
  const s = server;
  server = null;
  if (!s || s.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    s.once("exit", () => resolve());
    s.kill("SIGTERM");
    setTimeout(() => s.kill("SIGKILL"), 5000).unref();
  });
}

let bucket = 0;
async function load(browser: Browser, route: string): Promise<Load> {
  bucket++;
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    extraHTTPHeaders: {
      "x-forwarded-for": `10.${(bucket >> 16) & 255}.${(bucket >> 8) & 255}.${bucket & 255}`,
    },
  });
  await context.addCookies([
    { name: "demo_active_profile", value: PROFILE, url: BASE },
  ]);
  const page = await context.newPage();
  // The transpiler wraps named inner functions in a `__name` helper the page doesn't have.
  await page.addInitScript(
    `globalThis.__name = (f) => f; (${collectVitals.toString()})();`,
  );
  let status = 0;
  try {
    const res = await page.goto(`${BASE}${route}`, { timeout: 60_000 });
    status = res?.status() ?? 0;
    await page
      .waitForLoadState("networkidle", { timeout: 60_000 })
      .catch(() => undefined);
    await page.waitForTimeout(SETTLE);
    const v = await page.evaluate<{
      lcp: number | null;
      lcpEl: string | null;
      shifts: Shift[];
    }>("window.__vitals");
    const cards = await page.evaluate<Card[]>(`(${readCards.toString()})()`);
    return {
      status,
      lcp: v.lcp,
      lcpElement: v.lcpEl,
      cls: sessionCls(v.shifts),
      clsTotal: v.shifts.reduce((a, s) => a + s.value, 0),
      shifts: v.shifts,
      cards,
    };
  } finally {
    await context.close();
  }
}

interface PageResult {
  route: string;
  status: number;
  cold: StateResult;
  warm: StateResult;
  /** Layout-shift sources of the cold median-CLS load, when CLS is over 0.1 in either state. */
  sources: { state: string; selector: string; value: number }[];
  cards: Card[];
}
interface StateResult {
  loads: number;
  lcpMs: number | null;
  cls: number | null;
  clsTotal: number | null;
  lcpElement: string | null;
}

function summarize(loads: Load[]): StateResult {
  const lcps = loads.flatMap((l) => (l.lcp == null ? [] : [l.lcp]));
  const els = new Map<string, number>();
  for (const l of loads)
    if (l.lcpElement) els.set(l.lcpElement, (els.get(l.lcpElement) ?? 0) + 1);
  const top = [...els.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    loads: loads.length,
    lcpMs: median(lcps),
    cls: median(loads.map((l) => l.cls)),
    clsTotal: median(loads.map((l) => l.clsTotal)),
    lcpElement: top ? top[0] : null,
  };
}

/** The shift sources of every load of a state, summed per selector (value split across sources). */
function shiftSources(state: string, loads: Load[]) {
  const sum = new Map<string, number>();
  for (const l of loads)
    for (const s of l.shifts)
      for (const src of s.sources)
        sum.set(
          src.selector,
          (sum.get(src.selector) ?? 0) + s.value / s.sources.length,
        );
  return [...sum.entries()]
    .map(([selector, v]) => ({
      state,
      selector,
      value: v / Math.max(loads.length, 1),
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 5);
}

function table(results: PageResult[], reps: number, sha: string): string {
  const f = (n: number | null, d: number) => (n == null ? "-" : n.toFixed(d));
  const out = [
    `# Page vitals (${sha}), ${reps} loads per state, medians`,
    "",
    "Production build, demo household, 1280x800. Cold: server restarted, new browser context. Warm: same server, new browser context.",
    "CLS is the largest session window; total is the plain sum.",
    "",
    "| page | status | cold LCP ms | warm LCP ms | cold CLS | warm CLS | cold CLS total | warm CLS total | LCP element (cold) |",
    "|---|---|---|---|---|---|---|---|---|",
  ];
  for (const r of results)
    out.push(
      `| ${r.route} | ${r.status} | ${f(r.cold.lcpMs, 0)} | ${f(r.warm.lcpMs, 0)} | ${f(r.cold.cls, 3)} | ${f(r.warm.cls, 3)} | ${f(r.cold.clsTotal, 3)} | ${f(r.warm.clsTotal, 3)} | \`${r.cold.lcpElement ?? "-"}\` |`,
    );
  const over = results.filter((r) => r.sources.length);
  out.push("", "## Layout-shift sources (pages with CLS over 0.1)", "");
  for (const r of over) {
    out.push(`### ${r.route}`, "");
    for (const s of r.sources)
      out.push(`- ${s.state}: \`${s.selector}\` ${s.value.toFixed(3)}`);
    out.push("");
  }
  out.push("## Top-level card heights (px, final, warm load)", "");
  for (const r of results) {
    if (!r.cards.length) continue;
    out.push(`### ${r.route}`, "", "| card | top | height |", "|---|---|---|");
    for (const c of r.cards)
      out.push(`| ${c.label} | ${c.top} | ${c.height} |`);
    out.push("");
  }
  return out.join("\n");
}

async function main() {
  const dir = arg("dir");
  if (!dir) throw new Error("--dir <standalone dir> is required");
  const reps = Number(arg("reps") ?? 5);
  const pages = (arg("pages")?.split(",") ?? dashboardRoutes()).filter(Boolean);
  // The new headless mode (full Chromium) paints and reports LCP; the headless shell does not.
  const browser = await chromium.launch({ channel: "chromium" });
  const results: PageResult[] = [];
  try {
    for (const route of pages) {
      const cold: Load[] = [];
      const warm: Load[] = [];
      for (let i = 0; i < reps; i++) {
        await startServer(dir);
        cold.push(await load(browser, route));
        warm.push(await load(browser, route));
        await stopServer();
      }
      const c = summarize(cold);
      const w = summarize(warm);
      const sources = [
        ...((c.cls ?? 0) > 0.1 ? shiftSources("cold", cold) : []),
        ...((w.cls ?? 0) > 0.1 ? shiftSources("warm", warm) : []),
      ];
      results.push({
        route,
        status: cold[0]?.status ?? 0,
        cold: c,
        warm: w,
        sources,
        cards: warm[warm.length - 1]?.cards ?? [],
      });
      console.log(
        `${route} cold LCP ${c.lcpMs?.toFixed(0)} CLS ${c.cls?.toFixed(3)}; warm LCP ${w.lcpMs?.toFixed(0)} CLS ${w.cls?.toFixed(3)}`,
      );
    }
  } finally {
    await browser.close();
    await stopServer();
  }
  const sha = arg("sha") ?? "unknown";
  const md = table(results, reps, sha);
  const outJson = arg("out");
  if (outJson)
    fs.writeFileSync(outJson, JSON.stringify({ sha, reps, results }, null, 2));
  const outMd = arg("md");
  if (outMd) fs.writeFileSync(outMd, md);
  console.log(`@@VITALS-MD-BEGIN\n${md}\n@@VITALS-MD-END`);
  console.log(`@@VITALS-JSON ${JSON.stringify({ sha, reps, results })}`);
}

if (require.main === module || process.argv[1]?.endsWith("page-vitals.ts")) {
  main().catch((e) => {
    console.error(String(e));
    process.exit(1);
  });
}
