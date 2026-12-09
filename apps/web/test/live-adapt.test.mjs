/**
 * Every read the web asks for by name has an adapter in lib/live.js's ADAPT.
 *
 * readOnce() maps the rows through ADAPT[resource]; a resource with no entry
 * makes that rows.map(undefined), which throws on a good answer, and the
 * screen says the read failed ("unreachable"). That is how the office's queue
 * said "Couldn't load the pupil claims" on 4 Dec 2026 while the server
 * answered 200. This walks the source for ask("x"), readOnce("x") and
 * useLive("x") and checks each x is wired.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { liveResources, readOnce } from "../src/lib/live.js";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c */
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };

const SRC = join(dirname(fileURLToPath(import.meta.url)), "../src");
/** @param {string} d @returns {string[]} */
const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p) : /\.(js|jsx)$/.test(f) ? [p] : [];
});

const wired = new Set(liveResources());
const asked = new Set();
for (const f of walk(SRC)) {
  for (const m of readFileSync(f, "utf8").matchAll(/\b(?:ask|readOnce|useLive)\(\s*"([a-z_0-9]+)"/g)) asked.add(m[1]);
}

console.log("\nA. every read asked for by name has an adapter");
ok("finds the reads the screens ask for", asked.size > 50 && asked.has("pupil_accounts_waiting") && asked.has("sign_in_claims"));
for (const r of [...asked].sort()) ok(`ADAPT has ${r}`, wired.has(r));

console.log("\nB. readOnce on a good answer for the office's pupil count");
{
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ resource: "pupil_accounts_waiting", rows: [{ n: 2 }] }),
    { status: 200, headers: { "content-type": "application/json" } });
  try {
    const r = await readOnce("pupil_accounts_waiting", "?schoolId=22222222-2222-2222-2222-222222222222");
    ok("no error", r.error === null);
    ok("the count comes through", r.rows?.[0]?.n === 2);
  } finally { globalThis.fetch = realFetch; }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
