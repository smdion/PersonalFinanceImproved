/**
 * The per-page call timer's manifest (scripts/perf/page-manifest.ts) stays equal to the code:
 * each dashboard page lists every query its client code reaches (following imports, shell
 * excluded) once, as an on-load call or in `notOnLoad` with a reason; every page.tsx is listed,
 * with its own prefetch; SHELL is the layout's prefetch.
 */
import { describe, expect, it } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { PAGES, SHELL } from "../../scripts/perf/page-manifest";

const SRC = path.resolve(__dirname, "../../src");
const DASHBOARD = path.join(SRC, "app/(dashboard)");
const SHELL_ROOTS = ["layout.tsx", "dashboard-shell.tsx"].map((f) =>
  path.join(DASHBOARD, f),
);

function resolve(from: string, spec: string): string | null {
  const base = spec.startsWith("@/")
    ? path.join(SRC, spec.slice(2))
    : spec.startsWith(".")
      ? path.resolve(path.dirname(from), spec)
      : null;
  if (!base) return null;
  for (const c of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ])
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  return null;
}

/** The client files reachable from `roots` (not following into the server). */
function reachableFiles(roots: string[]): Set<string> {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = fs.readFileSync(file, "utf8");
    for (const m of text.matchAll(/(?:from|import\()\s*"([^"]+)"/g)) {
      const next = resolve(file, m[1]!);
      if (next && !next.includes(`${path.sep}server${path.sep}`)) visit(next);
    }
  };
  roots.forEach(visit);
  return seen;
}

function queriesMatching(roots: string[], pattern: RegExp): Set<string> {
  const queries = new Set<string>();
  for (const file of reachableFiles(roots))
    for (const m of fs.readFileSync(file, "utf8").matchAll(pattern))
      queries.add(m[1]!);
  return queries;
}

/** The queries the client files reachable from `roots` call. */
const reachableQueries = (roots: string[]) =>
  queriesMatching(roots, /trpc\.([\w.]+)\.use(?:Suspense)?Query\(/g);

/** The queries they call with no input: the key a no-input prefetch fills. */
const noInputQueries = (roots: string[]) =>
  queriesMatching(
    roots,
    /trpc\.([\w.]+)\.use(?:Suspense)?Query\(\s*(?:\)|undefined\b)/g,
  );

function pageFiles(dir = DASHBOARD): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return pageFiles(full);
    return e.name === "page.tsx" ? [path.relative(DASHBOARD, full)] : [];
  });
}

const shellQueries = reachableQueries(SHELL_ROOTS);

describe("the page manifest", () => {
  it("lists every dashboard page once", () => {
    const listed = PAGES.map((p) => p.file);
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual(pageFiles().sort());
  });

  it("SHELL is the layout's prefetch", () => {
    const helper = fs.readFileSync(
      path.join(SRC, "server/trpc-server.ts"),
      "utf8",
    );
    const body = helper.slice(
      helper.indexOf("function prefetchShellQueries"),
      helper.indexOf("export async function prefetchForPage"),
    );
    const prefetched = [...body.matchAll(/h\.([\w.]+)\.prefetch\(\)/g)].map(
      (m) => m[1]!,
    );
    expect(SHELL.map((c) => c.path).sort()).toEqual(prefetched.sort());
  });

  it.each(PAGES.map((p) => [p.route, p] as const))(
    "%s lists its page.tsx prefetch, each a key its client sends and the shell doesn't",
    (_route, page) => {
      const source = fs.readFileSync(path.join(DASHBOARD, page.file), "utf8");
      const inPage = [
        ...source.matchAll(/helpers\.([\w.]+)\s*\.prefetch\((\)?)/g),
      ].map((m) => `${m[1]!}${m[2] ? "" : " (input)"}`);
      const listed = (page.prefetch ?? []).map(
        (p) => `${p.path}${p.input ? " (input)" : ""}`,
      );
      expect(listed.sort()).toEqual(inPage.sort());

      const noInput = noInputQueries([path.join(DASHBOARD, page.file)]);
      // An input-taking prefetch misses the client's key; a shell query here runs twice.
      for (const p of page.prefetch ?? []) {
        expect(p.input, p.path).toBeUndefined();
        expect(noInput, p.path).toContain(p.path);
        expect(shellQueries, p.path).not.toContain(p.path);
      }
    },
  );

  it.each(PAGES.map((p) => [p.route, p] as const))(
    "%s lists exactly the queries its client code reaches",
    (_route, page) => {
      const reached = [
        ...reachableQueries([path.join(DASHBOARD, page.file)]),
      ].filter((q) => !shellQueries.has(q));
      const onLoad = new Set(page.calls.map((c) => c.path));
      const skipped = Object.keys(page.notOnLoad ?? {});
      expect(skipped.filter((q) => onLoad.has(q))).toEqual([]);
      expect([...onLoad, ...skipped].sort()).toEqual(reached.sort());
    },
  );
});
