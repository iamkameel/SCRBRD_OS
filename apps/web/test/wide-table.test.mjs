/**
 * Wide tables on a phone (redesign slice 24b; lib/wideTable.js): the name and
 * the figures that matter stay in the row, the rest open under it, and nothing
 * folds at 1366 or in a table of four columns. Pure: no DOM.
 */
import { BAT_COLUMNS, BOWL_COLUMNS, KEEP, PHONE_TABLE_PX, PHONE_TABLE_QUERY, STANDINGS_COLUMNS, foldColumns, foldedWords, gridOf } from "../src/lib/wideTable.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d)}`); } };
const group = (t) => console.log("\n" + t);
const keys = (cs) => cs.map((c) => c.key).join(" ");

group("The scorecard keeps R and B beside the name on a phone; 4s, 6s and SR open in the row");
{
  const f = foldColumns(BAT_COLUMNS, KEEP.bat, true);
  ok("shown: R B", keys(f.shown) === "R B", keys(f.shown));
  ok("folded: 4s 6s SR", keys(f.folded) === "4s 6s SR", keys(f.folded));
  ok("each keeps its place in the full row", f.folded.map((c) => c.at).join() === "2,3,4");
  ok("the words: full names with their figures", foldedWords(f.folded, [41, 33, 4, 1, "124.24"]) === "Fours 4 · Sixes 1 · Strike rate 124.24",
    foldedWords(f.folded, [41, 33, 4, 1, "124.24"]));
  ok("a missing figure reads a dash", foldedWords(f.folded, [1, 2, null]).startsWith("Fours –"));
}

group("The bowling keeps O, R and W; M and Econ open in the row");
{
  const f = foldColumns(BOWL_COLUMNS, KEEP.bowl, true);
  ok("shown: O R W", keys(f.shown) === "O R W", keys(f.shown));
  ok("folded: M Econ", keys(f.folded) === "M Econ", keys(f.folded));
}

group("The standings keep P, Pts and NRR; the results open in the row");
{
  const f = foldColumns(STANDINGS_COLUMNS, KEEP.standings, true);
  ok("shown: P Pts NRR", keys(f.shown) === "P Pts NRR", keys(f.shown));
  ok("folded: W L T D NR", keys(f.folded) === "W L T D NR", keys(f.folded));
  const noDraw = STANDINGS_COLUMNS.filter((c) => c.key !== "D");
  ok("with no draw, D is not folded either", keys(foldColumns(noDraw, KEEP.standings, true).folded) === "W L T NR");
}

group("Nothing folds wide, or in a table of four columns");
{
  const wide = foldColumns(BAT_COLUMNS, KEEP.bat, false);
  ok("wide: every column in the row, in order", keys(wide.shown) === "R B 4s 6s SR" && wide.folded.length === 0);
  const small = foldColumns(BAT_COLUMNS.slice(0, 3), ["R"], true);
  ok("name + three figures: nothing folds on a phone", small.folded.length === 0 && small.shown.length === 3);
  ok("no columns: nothing", foldColumns([], [], true).shown.length === 0);
}

group("Every short head has a full name");
for (const c of [...BAT_COLUMNS, ...BOWL_COLUMNS, ...STANDINGS_COLUMNS]) ok(`${c.short}: ${c.full}`, c.full.length > c.short.length);

group("The grid and the width");
ok("the name then each width", gridOf([{ key: "R" }, { key: "B" }], { R: "44px", B: "32px" }) === "minmax(0,1fr) 44px 32px");
ok("a key with no width takes the fallback", gridOf([{ key: "X" }], {}) === "minmax(0,1fr) 36px");
ok("under 600", PHONE_TABLE_PX === 600 && PHONE_TABLE_QUERY.startsWith("(max-width: 599"));

console.log(`\n${"─".repeat(40)}\nwide-table: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
