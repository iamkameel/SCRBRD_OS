// tools/verify-parts.mjs: no section of db/99 falls between its parts.
//
// CI runs db/99 in parts and calls it proved when each passes, so what is held
// here is what nobody would otherwise see: a section in no part, a helper a
// part has lost, a part CI never starts, and a section that would pass in its
// part by finding nothing, because what it reads was left by another part's.
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { sections } from "./verify-until.mjs";
import { PARTS, SLOW, partsOf, cutPart, partNumber } from "./verify-parts.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (/** @type {string} */ f) => readFileSync(join(ROOT, f), "utf8");
let passes = 0, fails = 0;
const ok = (/** @type {string} */ label, /** @type {boolean} */ cond, detail = "") => {
  console.log(`${cond ? "✓" : "✗"} ${label}${cond || !detail ? "" : `\n    ${detail}`}`);
  if (cond) passes++; else fails++;
};
const throws = (/** @type {() => void} */ fn) => { try { fn(); return false; } catch { return true; } };

const real = read("db/99_rls_verify.sql"), lines = real.split("\n");
const all = sections(real), parts = partsOf(real);
const mark = (/** @type {string} */ n) => `  RAISE NOTICE '%', pg_temp._v_section('§${n} heading of ${n}');`;

// ── every section, once ──
ok("every section of db/99 is one part's own, once, in file order",
  parts.flatMap((p) => p.own.map((s) => s.line)).join() === all.map((s) => s.line).join());
const cuts = PARTS.map((_, i) => cutPart(real, i + 1));
// Some of the early sections have a title and no number ("Guardianship ends at
// eighteen"): sections() counts those with the numbered one before them.
const spoken = lines.flatMap((l, i) => (/^[^-]*_v_section\('/.test(l) ? [i] : []));
ok("every marker in db/99, numbered or not, is in the text of the one part that owns it", spoken.length > all.length
  && spoken.every((at) => { const i = parts.findIndex((p) => p.own.some((s) => at >= s.line && at < s.end)); return i >= 0 && cuts[i].split("\n")[at] === lines[at]; }));
parts.forEach((p, i) => {
  const cut = cuts[i].split("\n"), open = all[0].line, close = parts[parts.length - 1].own.slice(-1)[0].end;
  ok(`part ${p.k}: as many lines as db/99, so an error's line number is db/99's`, cut.length === lines.length);
  ok(`part ${p.k}: everything before §1 is whole, every helper with it`, cut.slice(0, open).join("\n") === lines.slice(0, open).join("\n"));
  ok(`part ${p.k}: its own sections are db/99's, line for line`, p.own.every((s) => cut.slice(s.line, s.end).join("\n") === lines.slice(s.line, s.end).join("\n")));
  ok(`part ${p.k}: closes as db/99 does, but says which part passed`,
    cut.slice(close).filter((l, j) => l !== lines[close + j]).join() === `  RAISE NOTICE 'RLS LIVE ASSERTIONS PASSED: part ${p.k}/${PARTS.length}, ${p.own.length} sections, §${p.own[0].n} to §${p.own.slice(-1)[0].n}${p.first.length ? `, after ${p.first.length} earlier ones` : ""}';`);
});

// ── a section added tomorrow ──
{
  const homeless = [...all.map((s) => s.line), lines.findIndex((l) => l.startsWith("  RAISE NOTICE '%', pg_temp._v_section_summary()"))].filter((at, i) => i > 0 && partsOf([...lines.slice(0, at), mark("9999"), "  PERFORM 1;", ...lines.slice(at)].join("\n"))
    .filter((p) => p.own.some((s) => s.n === "9999")).length !== 1);
  ok("a new section, wherever it goes in, is one part's own with nothing here edited", homeless.length === 0, `not at lines ${homeless.join(", ")}`);
}
ok("a part that starts at, or a slow section that is, one db/99 no longer has is refused", throws(() => partsOf(real, ["1", "9999"])) && throws(() => partsOf(real, PARTS, ["9999"])));
ok("parts out of file order, or not from the first section, are refused",
  throws(() => partsOf(real, ["1", "126", "89"])) && throws(() => partsOf(real, ["2"])));
ok("--part k/n is refused unless n is the number of parts and k one of them",
  partNumber(`2/${PARTS.length}`) === 2 && [undefined, "2", `0/${PARTS.length}`, `${PARTS.length + 1}/${PARTS.length}`, `1/${PARTS.length + 1}`].every((s) => throws(() => partNumber(s))));

// ── the ground a part starts from ──
ok("a part runs every earlier section before its own, all but the slow ones", parts.every((p, i) => {
  const at = all.findIndex((s) => s.line === p.own[0].line), cut = cuts[i].split("\n");
  return p.first.map((s) => s.line).join() === all.slice(0, at).filter((s) => !SLOW.includes(s.n)).map((s) => s.line).join()
    && p.first.every((s) => cut.slice(s.line, s.end).join("\n") === lines.slice(s.line, s.end).join("\n"))
    && all.every((s) => (cut[s.line] === lines[s.line]) === [...p.first, ...p.own].some((o) => o.line === s.line));
}));
{
  // What a section reads must be there in its part, or it can pass by finding
  // nothing. Three ways one section hands another something: a variable of the
  // whole block, an id or address it wrote, a setting. (A table or a view it
  // made is a fourth, and a part without it stops with an error.)
  const bare = (/** @type {string} */ s) => s.replace(/--.*$/gm, "");
  const body = (/** @type {{ line: number, end: number }} */ s) => bare(lines.slice(s.line, s.end).join("\n"));
  const before = bare(lines.slice(0, all[0].line).join("\n"));
  const outer = lines.slice(lines.lastIndexOf("DO $$", all[0].line), all[0].line).join("\n");
  // n is left out: it only ever holds a count, and _assert refuses a NULL
  const vars = [...outer.matchAll(/^ {2}(\w+)\s+(?:uuid|text|int|integer|boolean|date|timestamptz);/gm)].map((m) => m[1]).filter((v) => v !== "n");
  ok("the block's own variables were found", vars.length > 10 && vars.includes("S_ID") && vars.includes("v_epoch"), vars.join(" "));
  const sql = readdirSync(join(ROOT, "db")).filter((f) => /\.sql$/.test(f) && !f.startsWith("99")).map((f) => read(`db/${f}`)).join("\n");
  const known = (before + sql).toLowerCase();
  const names = (/** @type {string} */ b) => new Set([...b.matchAll(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[\w.+-]+@[\w.-]+\.\w+/gi)].map((m) => m[0].toLowerCase()).filter((x) => !known.includes(x)));
  const sets = (/** @type {string} */ b, /** @type {string} */ fn) => new Set([...b.matchAll(new RegExp(`${fn}\\('([\\w.]+)'`, "g"))].map((m) => m[1]).filter((x) => !known.includes(`set_config('${x}'`)));
  /** @type {string[]} */ const lost = [];
  const bodies = all.map((s, i) => ({ s, i, b: body(parts.flatMap((p) => p.own)[i]) }));
  /** @type {Map<string, number>} */ const born = new Map();
  for (const { s, i, b } of bodies) {
    const part = parts.find((p) => p.own.some((o) => o.line === s.line)), here = new Set([...(part?.first ?? []), ...(part?.own ?? [])].map((o) => o.line));
    const missing = (/** @type {number | undefined} */ j) => j !== undefined && !here.has(all[j].line);
    for (const v of vars) {
      const use = new RegExp(`\\b${v}\\b`, "i").exec(b);
      if (!use || new RegExp(`(?:^|;)\\s*${v}\\s+(?:uuid|text|int|integer|boolean|date|timestamptz)\\b`, "im").test(b)) continue;
      const set = new RegExp(`\\b${v}\\s*:=|\\bINTO\\s+(?:STRICT\\s+)?(?:[\\w.]+,\\s*)*${v}\\b`, "i").exec(b);
      const j = bodies.findIndex((x) => x.i < i && new RegExp(`\\b${v}\\s*:=|\\bINTO\\s+(?:STRICT\\s+)?(?:[\\w.]+,\\s*)*${v}\\b`, "i").test(x.b));
      if ((!set || use.index < set.index) && (j < 0 || missing(j))) lost.push(`§${s.n} reads ${v} before setting it`);
    }
    for (const x of [...names(b), ...sets(b, "current_setting")]) if (missing(born.get(x))) lost.push(`§${s.n} reads ${x}, which §${all[/** @type {number} */ (born.get(x))].n} writes`);
    for (const x of [...names(b), ...sets(b, "set_config")]) if (!born.has(x)) born.set(x, i);
  }
  ok("no section reads what only a section outside its part leaves (seed it in the section itself, or take the other out of SLOW)", lost.length === 0, lost.join("\n    "));
}

// ── CI ──
{
  const ci = read(".github/workflows/ci.yml");
  const want = JSON.stringify(PARTS.map((_, i) => `${i + 1}/${PARTS.length}`));
  ok("on a pull request CI starts every part, and otherwise the whole file in one piece",
    ci.includes(`part: \${{ fromJSON(github.event_name == 'pull_request' && '${want}' || '["whole"]') }}`)
    && /if \[ "\$PART" = whole \]; then node tools\/migrate\.mjs --verify; else node tools\/migrate\.mjs --verify --part "\$PART"; fi/.test(ci), want);
  // The one check with the old name: its own script, given each result a matrix can end with.
  const job = ci.slice(ci.indexOf("\n  verifier:\n"), ci.indexOf("\n  walks:\n"));
  const script = job.slice(job.indexOf("        run: |\n") + 15, job.indexOf("\n\n", job.indexOf("        run: |\n"))).replace(/^ {10}/gm, "");
  const says = (/** @type {string} */ r) => spawnSync("bash", ["-ec", script], { env: { ...process.env, PARTS: r }, encoding: "utf8" }).status;
  ok('one job is called exactly "RLS verifier", waits for the parts, and reports whatever they did',
    (ci.match(/^ {4}name: RLS verifier$/gm) || []).length === 1 && /^ {4}name: RLS verifier$/m.test(job) && job.includes("needs: [changes, verifier-part]")
    && job.includes(`if: \${{ always() && needs.changes.outputs.verifier == 'true' }}`) && job.includes(`PARTS: \${{ needs.verifier-part.result }}`));
  ok("it is green when every part passed, and red when one failed, was cancelled, or never ran",
    says("success") === 0 && ["failure", "cancelled", "skipped", ""].every((r) => says(r) === 1), ["success", "failure", "cancelled", "skipped", ""].map((r) => `${r}: ${says(r)}`).join(", "));
  ok("a pull request that changes what cuts db/99 runs the verifier", ["tools/migrate.mjs", "tools/verify-parts.mjs", "tools/verify-until.mjs"].every((f) => new RegExp(`^ +(?:tools/[\\w./|-]*\\|)?${f.replace(/\./g, "\\.")}[|)]`, "m").test(ci)));
}

console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
