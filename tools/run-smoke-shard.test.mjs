/**
 * The walks' shards: every walk runs, and runs once.
 *
 * CI cuts both sets of walks, the API set and the browser set, into parallel
 * shards (`--shard i/n`). A split that dropped a walk would leave a check that
 * exists and never runs, the failure this runner was written to close; one
 * that doubled a walk would only cost minutes, but is just as wrong. So this
 * holds the real CLI to it, for every n from 1 to 6, without a database:
 * `--list` prints the slice and runs nothing.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
/** @type {(name: string, ok: boolean, detail?: string) => void} */
const check = (name, ok, detail = "") => {
  if (ok) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}${detail ? `  (${detail})` : ""}`); }
};

/** @param {string[]} flags */
const cli = (...flags) => {
  const r = spawnSync("node", ["tools/run-smoke-api.mjs", ...flags, "--list"], { cwd: ROOT, encoding: "utf8" });
  return { status: r.status, walks: r.stdout.split("\n").filter(Boolean), err: r.stderr };
};

// Every smoke walk on disk, by the name the runner uses.
const onDisk = readdirSync(join(ROOT, "tools"))
  .filter((f) => /^smoke.*\.mjs$/.test(f))
  .map((f) => f.replace(/^smoke-?/, "").replace(/\.mjs$/, ""));
// The walks the runner accounts for but never runs: NO_DB ("" is smoke.mjs)
// and BY_HAND in tools/run-smoke-api.mjs. Anything else on disk must be in
// exactly one of the three sets below.
const NOT_HERE = ["", "scorer", "persist", "a11y", "demo-cast", "browser-panel-sweep"];

/** The files a set runs: a walk split in parts ("walk:1/4") is one file. @param {string[]} walks */
const files = (walks) => [...new Set(walks.map((w) => w.split(":")[0]))];

/** @type {{ api: string[], browser: string[], tour: string[] }} */
const sets = { api: [], browser: [], tour: [] };
/** @type {["api" | "browser" | "tour", string[]][]} */
const setFlags = [["api", []], ["browser", ["--browser"]], ["tour", ["--tour"]]];
for (const [label, base] of setFlags) {
  console.log(`\n${label} walks`);
  /** @param {string[]} flags */
  const list = (...flags) => cli(...base, ...flags);

  const whole = list();
  sets[label] = whole.walks;
  check(`${label}: --list prints the whole set`, whole.status === 0 && whole.walks.length > 0, `${whole.walks.length} walks`);
  check(`${label}: the set has no walk twice`, new Set(whole.walks).size === whole.walks.length);

  const one = list("--shard", "1/1");
  check(`${label}: --shard 1/1 is today's list, in today's order`, one.status === 0 && JSON.stringify(one.walks) === JSON.stringify(whole.walks));
  check(`${label}: --shard=1/1 reads the same as --shard 1/1`, JSON.stringify(list("--shard=1/1").walks) === JSON.stringify(whole.walks));
  // CI passes --no-rls-verify to every shard: it must not change the slice.
  check(`${label}: --no-rls-verify leaves the slice as it is`,
    JSON.stringify(list("--shard", "2/4", "--no-rls-verify").walks) === JSON.stringify(list("--shard", "2/4").walks));

  for (let n = 1; n <= 6; n++) {
    const shards = [];
    for (let i = 1; i <= n; i++) shards.push(list("--shard", `${i}/${n}`));
    const all = shards.flatMap((s) => s.walks);
    const times = new Map();
    for (const w of all) times.set(w, (times.get(w) ?? 0) + 1);
    const missing = whole.walks.filter((w) => !times.has(w));
    const doubled = [...times].filter(([, c]) => c > 1).map(([w]) => w);
    const unknown = [...times.keys()].filter((w) => !whole.walks.includes(w));
    check(`${label} n=${n}: every walk is in exactly one shard`,
      shards.every((s) => s.status === 0) && !missing.length && !doubled.length && !unknown.length && all.length === whole.walks.length,
      `missing ${missing.join(",") || "none"}; doubled ${doubled.join(",") || "none"}; unknown ${unknown.join(",") || "none"}`);
    check(`${label} n=${n}: every shard has something to run`, shards.every((s) => s.walks.length > 0));
    check(`${label} n=${n}: a shard keeps the list's order`, shards.every((s) => {
      const at = s.walks.map((w) => whole.walks.indexOf(w));
      return at.every((x, k) => k === 0 || at[k - 1] < x);
    }));
    const again = shards.map((_, k) => list("--shard", `${k + 1}/${n}`).walks);
    check(`${label} n=${n}: the split is the same every time`, JSON.stringify(again) === JSON.stringify(shards.map((s) => s.walks)));
  }

  for (const bad of ["0/4", "5/4", "1/0", "x", "1-4", ""]) {
    const r = list("--shard", bad);
    check(`${label}: --shard "${bad}" is refused`, r.status === 1 && r.walks.length === 0);
  }

  // A walk name the set does not carry is refused, never silently skipped:
  // an invented name, and a real walk from the other set.
  const stranger = label === "api" ? "browser-read" : "read";
  for (const name of ["no-such-walk", stranger]) {
    const r = list("--shard", "1/4", name);
    check(`${label}: unknown walk "${name}" is refused`, r.status === 1 && r.walks.length === 0 && /unknown walk/.test(r.err));
  }
}

// The three sets together are every walk on disk the runner is meant to run:
// nothing in two, nothing in none.
console.log("\nall three sets");
const both = [...sets.api, ...sets.browser, ...sets.tour];
check("no walk is in two sets", new Set(both).size === both.length);
check("every browser walk on disk is in the browser set or the tour's",
  JSON.stringify(onDisk.filter((w) => w.startsWith("browser-") && !NOT_HERE.includes(w)).sort()) === JSON.stringify(files([...sets.browser, ...sets.tour]).sort()));
// "walk:1/4" is a file run in four parts: every part is there, or some of its work is nobody's.
{
  const parts = new Map();
  for (const w of [...sets.browser, ...sets.tour]) { const m = /^(.+):(\d+)\/(\d+)$/.exec(w); if (m) parts.set(m[1], [...(parts.get(m[1]) ?? []), [Number(m[2]), Number(m[3])]]); }
  for (const [w, ps] of parts) check(`${w} is run in all its parts`, ps.every(([, n]) => n === ps.length) && new Set(ps.map(([i]) => i)).size === ps.length && !both.includes(w), JSON.stringify(ps));
}
const expected = onDisk.filter((w) => !NOT_HERE.includes(w)).sort();
check("the API set, the browser set and the tour are every runnable walk on disk", JSON.stringify(files(both).sort()) === JSON.stringify(expected),
  `on disk but in neither: ${expected.filter((w) => !files(both).includes(w)).join(",") || "none"}; in a set but not on disk: ${files(both).filter((w) => !expected.includes(w)).join(",") || "none"}`);

// The tour is nobody's pull request: its own set, and one CI job that runs at night and by hand.
check("the role tour is not in the browser set", files(sets.tour).join() === "browser-role-tour" && !files(sets.browser).includes("browser-role-tour"));
{
  const ci = readFileSync(join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
  const job = ci.split(/\n(?=  [a-z-]+:\n)/).filter((j) => j.includes("run-smoke-api.mjs --tour"));
  const n = Number(/--tour --shard \$\{\{ matrix\.shard \}\}\/(\d+)/.exec(job[0] ?? "")?.[1]);
  check("one CI job runs the tour, in every shard it is cut into", job.length === 1 && n > 0 && (job[0] ?? "").includes(`shard: [${Array.from({ length: n }, (_, i) => i + 1).join(", ")}]`), `${job.length} jobs, n=${n}`);
  check("...on the nightly schedule and by hand, and at no other time", /\n    if: \$\{\{ github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch' \}\}\n/.test(job[0] ?? ""));
}

// db/165 (18 Nov 2026): the walk that proves a fixture goes live from the pad
// writes no status and no fixture in SQL. Every walk before it wrote 'live'
// itself, and so hid that nothing in the app ever did.
console.log("\nlive from the pad");
{
  const src = readFileSync(join(ROOT, "tools", "smoke-browser-live-from-pad.mjs"), "utf8");
  check("smoke-browser-live-from-pad writes no match row in SQL (no update match, no insert into match)",
    !/\b(update\s+match|insert\s+into\s+match)\b/i.test(src));
  check("...and sets no status in SQL", !/\bset\s+status\b/i.test(src));
}

// The Plan, t09: the match day end to end. Every state of the fixture is a
// person's act (the kit, the coach, the scorer, the umpire, the director): the
// walk sets no status and writes no ball in SQL, or it would prove nothing
// about the day it walks.
console.log("\nthe match day, end to end");
{
  const src = readFileSync(join(ROOT, "tools", "smoke-browser-matchday-kit.mjs"), "utf8");
  // Exactly one write of its own: the cast's fixture moved forty days out of the kit's way (starts_at, nothing else).
  // The rest is the kit's, the cast's and the 330's own files, and every act after them is a person's in the app.
  const writes = [...src.matchAll(/\b(insert\s+into|update\s+\w+\s+set|delete\s+from|truncate|alter\s+table|drop\s+\w+)\b[^`]*/gi)].map((m) => m[0]);
  check("smoke-browser-matchday-kit holds exactly one write statement", writes.length === 1, writes.join(" | "));
  check("...the cast's fixture moved: update match set starts_at, and nothing else",
    /^update\s+match\s+set\s+starts_at\s*=\s*starts_at\s*\+\s*interval\s+'40 days'\s+where\s+ground_id\s*=\s*\$1\s+and\s+starts_at\s*>/i.test(writes[0] ?? ""), writes[0]);
  check("...so it sets no status in SQL", !/\bset\s+status\b/i.test(src));
  check("...and writes no ball (no insert into ball_event)", !/\binsert\s+into\s+ball_event/i.test(src));
  check("...and is in the browser set, run in CI", sets.browser.includes("browser-matchday-kit"));
  // CI builds the client with no VITE_API_BASE: a page not told the walk's own API opens as the demo (17 Dec 2026,
  // 48 failures in shard 2). Every browser context the walk opens is told it.
  check("...and tells every page its own API (window.__SCRBRD_API_BASE__), signed in or not",
    /window\.__SCRBRD_API_BASE__ = /.test(src) && (src.match(/addInitScript\([^)]*API_BASE/g) ?? []).length >= 2);
  // The kit and the readiness check it runs date a link and a role by the school's day, as app_can() does
  // (sa_today(), db/132): on a UTC database current_date is still yesterday from 00:00 to 02:00 SAST, and a link
  // made that morning would read as not yet started (16 Dec 2026, every late-night run).
  for (const f of ["tools/demo/matchday.mjs", "tools/demo/matchday-check.mjs"]) {
    const t = readFileSync(join(ROOT, f), "utf8");
    check(`${f} reads the school's day, sa_today(), never current_date`, !/\bcurrent_date\b/i.test(t) && /\bsa_today\(\)/.test(t));
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
