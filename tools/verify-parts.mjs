#!/usr/bin/env node
/**
 * db/99_rls_verify.sql in parts, so CI can run it side by side (24 Dec 2026:
 * one run of the whole file took 3 h 05 min on a runner and held every merge).
 *
 *   node tools/migrate.mjs --verify --part 3/6    run one part (needs a migrated, seeded database)
 *   node tools/verify-parts.mjs                   which sections are in which part
 *   node tools/verify-parts.mjs --print 3/6       one part's SQL, to stdout
 *
 * A part's own sections are neighbours: from the one named in PARTS up to the
 * next part's first. So a section is always one part's own, its neighbours',
 * and a section added tomorrow is too with nothing here edited; at the end of
 * the file that is the last part.
 *
 * db/99 is one transaction and its sections read what the earlier ones leave
 * (§126 asks as every kind of reader the file has made, §165 scans every
 * notice it has written). So a part first runs every earlier section too, all
 * but SLOW: the few that take nearly all the time, each of which runs in its
 * own part alone. A section must therefore not read what a SLOW one leaves,
 * which tools/verify-parts.test.mjs refuses where it could pass by finding
 * nothing. What all of them prove together only the whole file does: main's
 * nightly run keeps running it in one piece.
 *
 * What a part runs is db/99's own text: everything before §1 (every helper
 * and fixture), its sections, and the close. The lines it leaves out are left
 * blank, not removed, so a line number in an error is db/99's own.
 *
 * Cut again (from a CI log's `[verify …]` lines) when a part passes 50
 * minutes. The number of parts is also in ci.yml; the test holds the two together.
 */
import { readFileSync, writeSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { sections } from "./verify-until.mjs";

/** The section each part starts at. */
export const PARTS = ["1", "89", "126", "127", "163", "187"];
/**
 * Run in their own part, never again ahead of a later one: the slow, and §166,
 * §168 and §169, quick but standing on what §163 and its neighbours leave.
 * (§157 takes its minutes and is not here: §165 scans what it writes.)
 */
export const SLOW = ["42", "47", "50", "52", "78", "83", "89", "91", "94", "100", "104", "106", "107", "118", "119", "121", "125", "126",
  "127", "130", "131", "134", "141", "142", "161", "162", "163", "166", "168", "169", "184"];

const CLOSE = "  RAISE NOTICE '%', pg_temp._v_section_summary();";
const PASSED = "  RAISE NOTICE 'ALL RLS LIVE ASSERTIONS PASSED';";

/**
 * The parts in order: `own`, the sections that are this part's, and `first`,
 * the earlier ones it runs before them. Lines are 0-based, `end` not included.
 */
export function partsOf(text, starts = PARTS, slow = SLOW) {
  const all = sections(text), lines = text.split("\n");
  const close = lines.indexOf(CLOSE);
  if (!all.length || close < all[all.length - 1].line || lines.indexOf(CLOSE, close + 1) >= 0) throw new Error("db/99 does not close with one section summary after its last section");
  const secs = all.map((s, i) => ({ ...s, end: all[i + 1]?.line ?? close }));
  const find = (/** @type {string} */ n) => {
    const hits = secs.flatMap((s, i) => (s.n === n ? [i] : []));
    if (hits.length !== 1) throw new Error(`verify-parts names §${n}, which opens ${hits.length} times in db/99`);
    return hits[0];
  };
  const at = starts.map(find), skip = slow.map(find);
  if (at[0] !== 0 || at.some((x, i) => i > 0 && x <= at[i - 1])) throw new Error(`the parts do not start at db/99's first section and run in file order: ${starts.join(" ")}`);
  return at.map((x, i) => ({ k: i + 1, own: secs.slice(x, at[i + 1] ?? secs.length), first: secs.slice(0, x).filter((_, j) => !skip.includes(j)) }));
}

/** db/99's text for part k: the same number of lines, those it does not run blank. */
export function cutPart(text, k, starts = PARTS, slow = SLOW) {
  const parts = partsOf(text, starts, slow), part = parts[k - 1];
  if (!part) throw new Error(`no part ${k} of ${parts.length}`);
  const { own, first } = part, runs = [...first, ...own];
  const open = parts[0].own[0].line, close = parts[parts.length - 1].own.slice(-1)[0].end;
  const out = text.split("\n").map((l, i) => (i < open || i >= close || runs.some((s) => i >= s.line && i < s.end) ? l : ""));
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
