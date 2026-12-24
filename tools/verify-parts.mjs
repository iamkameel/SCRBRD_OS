#!/usr/bin/env node
/**
 * db/99_rls_verify.sql in parts, so CI can run it side by side (24 Dec 2026:
 * one run of the whole file took 3 h 05 min on a runner and held every merge).
 *
 *   node tools/migrate.mjs --verify --part 3/6    run one part (needs a migrated, seeded database)
 *   node tools/verify-parts.mjs                   which sections are in which part
 *   node tools/verify-parts.mjs --print 3/6       one part's SQL, to stdout
 *
 * A part is a run of neighbours: from the section named in PARTS up to the
 * next part's first. So a section is always in exactly one part, the one its
 * neighbours are in, and a section added tomorrow is in one with nothing here
 * edited; at the end of the file that is the last part.
 *
 * What a part runs is db/99's own text: everything before §1 (every helper
 * and fixture), its sections, and the close. The lines it leaves out are left
 * blank, not removed, so a line number in an error is db/99's own.
 *
 * A part starts from the seed, not from what the sections before it left, so
 * a section must seed what it reads. Two things hold that:
 *   * a statement in db/99 that changes the ground for every section after it
 *     ends in `-- @every-later-part`, and each later part runs it first;
 *   * tools/verify-parts.test.mjs refuses a section that reads a variable, an
 *     id or a setting only an earlier part sets, which could pass by finding nothing.
 * What the sections prove TOGETHER (§126 asks over every match and ball the
 * file has seeded by then) only the whole file proves: main's nightly run
 * keeps running it in one piece.
 *
 * PARTS was cut from CI's section times of 24 Dec 2026, so that none of the
 * six slowest (§83 §89 §126 §142 §163 §186) waits for another. Cut it again
 * when a part passes 50 minutes; the number of parts is also in ci.yml, and
 * the test holds the two together.
 */
import { readFileSync, writeSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { sections } from "./verify-until.mjs";

/**
 * The section each part starts at. `after` runs earlier sections first, for
 * what they leave: every one of them but those named.
 * @type {{ from: string, after?: { allBut: string[] } }[]}
 */
export const PARTS = [
  { from: "1" },
  { from: "89" },
  // §126 reads the log and the cast the file has built up, and refuses a cast
  // without every kind of reader. The earlier sections give it both; the ones
  // left out are the slow ones, which other parts are running at the time.
  { from: "126", after: { allBut: ["42", "47", "50", "52", "78", "83", "89", "91", "94", "100", "104", "106", "107", "118", "119", "121", "125"] } },
  { from: "127" },
  { from: "163" },
  { from: "184" },
];

const CLOSE = "  RAISE NOTICE '%', pg_temp._v_section_summary();";
const PASSED = "  RAISE NOTICE 'ALL RLS LIVE ASSERTIONS PASSED';";
const CARRY = /-- @every-later-part\s*$/;

/**
 * The parts in order. `own` is the sections that are this part's; `first` the
 * earlier ones it runs before them. Lines are 0-based.
 */
export function partsOf(text, spec = PARTS) {
  const all = sections(text), lines = text.split("\n");
  const close = lines.indexOf(CLOSE);
  if (!all.length || close < all[all.length - 1].line || lines.indexOf(CLOSE, close + 1) >= 0) throw new Error("db/99 does not close with one section summary after its last section");
  const secs = all.map((s, i) => ({ ...s, end: all[i + 1]?.line ?? close }));
  const find = (n, why) => {
    const hits = secs.flatMap((s, i) => (s.n === n ? [i] : []));
    if (hits.length !== 1) throw new Error(`${why} §${n}, which opens ${hits.length} times in db/99`);
    return hits[0];
  };
  const at = spec.map((p) => find(p.from, "a part starts at"));
  if (at[0] !== 0 || at.some((x, i) => i > 0 && x <= at[i - 1])) throw new Error(`the parts do not start at db/99's first section and run in file order: ${spec.map((p) => p.from).join(" ")}`);
  return at.map((x, i) => {
    const but = spec[i].after?.allBut.map((n) => find(n, `part ${i + 1} leaves out`));
    if (but?.some((b) => b >= x)) throw new Error(`part ${i + 1} leaves out a section that is not before it`);
    return { k: i + 1, own: secs.slice(x, at[i + 1] ?? secs.length), first: but ? secs.slice(0, x).filter((_, j) => !but.includes(j)) : [] };
  });
}

/** db/99's text for part k: the same number of lines, those it does not run blank. */
export function cutPart(text, k, spec = PARTS) {
  const parts = partsOf(text, spec), part = parts[k - 1];
  if (!part) throw new Error(`no part ${k} of ${parts.length}`);
  const { own, first } = part, runs = [...first, ...own];
  const open = sections(text)[0].line, close = parts[parts.length - 1].own.slice(-1)[0].end;
  const out = text.split("\n").map((l, i) => {
    if (i < open || i >= close || runs.some((s) => i >= s.line && i < s.end)) return l;
    if (!CARRY.test(l) || i > own[0].line) return "";
    if (!/^ {2}PERFORM [^;]*;\s*-- @every-later-part\s*$/.test(l)) throw new Error(`line ${i + 1}: @every-later-part is for one whole PERFORM at the block's top level:\n  ${l}`);
    return l;
  });
  const said = out.indexOf(PASSED, close);
  if (said < 0) throw new Error("db/99 does not end by saying ALL RLS LIVE ASSERTIONS PASSED");
  out[said] = `  RAISE NOTICE 'RLS LIVE ASSERTIONS PASSED: part ${k}/${parts.length}, ${own.length} sections, §${own[0].n} to §${own[own.length - 1].n}${first.length ? `, after ${first.length} earlier ones` : ""}';`;
  return out.join("\n");
}

/** "3/6" to 3, or a sentence saying what is wrong with it. */
export function partNumber(spec, n = PARTS.length) {
  const m = /^(\d+)\/(\d+)$/.exec(spec ?? "");
  if (!m || Number(m[2]) !== n || Number(m[1]) < 1 || Number(m[1]) > n) throw new Error(`--part wants k/${n} with 1 <= k <= ${n} (got "${spec ?? ""}")`);
  return Number(m[1]);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "db", "99_rls_verify.sql"), "utf8");
  const i = process.argv.indexOf("--print");
  if (i >= 0) writeSync(1, cutPart(text, partNumber(process.argv[i + 1])));
  else for (const p of partsOf(text)) console.log(`${p.k}/${PARTS.length}  ${p.own.length} sections: ${p.own.map((s) => `§${s.n}`).join(" ")}${p.first.length ? ` (after ${p.first.length} earlier ones)` : ""}`);
}
