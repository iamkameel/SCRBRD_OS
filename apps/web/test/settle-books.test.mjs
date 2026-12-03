/**
 * The umpire settles the scorers' books on the match page (SECOND_SCORER
 * §3.5, §4; db/183; lib/settleBooks.js, views/matchcentre/settleBooks.jsx).
 *
 * Held here:
 *   - the line is the design's (§4): "two books · all balls agree", or "N
 *     balls differ · to be decided before you can confirm"; nothing once
 *     nothing is open; no ball, player or scorer named in it
 *   - the one tap closes only rows that agree and sit before any drift
 *   - every refusal the decider's doors give has words, none of them a code
 *   - the match page draws the panel where the result answers ball_held,
 *     before the official result's own panel
 *
 *   node apps/web/test/settle-books.test.mjs
 */
import { readFileSync } from "node:fs";
import { agreeWords, booksSummary, differWords, K1_WORDS, SECOND_ACCOUNT_REFUSALS, SETTLED_WORDS } from "../src/lib/settleBooks.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(d).slice(0, 240)}`); } };
const group = (t) => console.log("\n" + t);

const row = (status, heldIds, afterDrift = false) => ({ status, heldIds, afterDrift });

group("The line (§4)");
const all = booksSummary([{ kind: "check", open: 4, rows: [row("agrees", [1, 2]), row("agrees", [3]), row("agrees", [4])] }]);
ok("every ball agrees", all.line === "Scorers' books: two books · all balls agree", all.line);
ok("...and the one tap closes every held ball", JSON.stringify(all.agreeIds) === "[1,2,3,4]" && all.agree.length === 3 && all.differ.length === 0);
const some = booksSummary([{ kind: "check", open: 5, rows: [row("agrees", [1]), row("differs", [2]), row("missing", [3]), row("agrees", [4], true), row("agrees", [5])] }]);
ok("three differ (a missing ball and one after the drift count)", some.line === "Scorers' books: 3 balls differ · to be decided before you can confirm", some.line);
ok("...and the one tap closes only the two that agree before the drift", JSON.stringify(some.agreeIds) === "[1,5]", JSON.stringify(some.agreeIds));
const one = booksSummary([{ kind: "check", open: 2, rows: [row("agrees", [1]), row("differs", [2])] }]);
ok("one ball differs, in the singular", one.line === "Scorers' books: 1 ball differs · to be decided before you can confirm", one.line);
ok("nothing open: no line", booksSummary([{ kind: "check", open: 0, rows: [] }]).line === null && booksSummary([]).line === null);
ok("an account with nothing open is left out", booksSummary([{ open: 0, rows: [row("differs", [9])] }, { open: 1, rows: [row("agrees", [1])] }]).differ.length === 0);

group("The taps' words (§3.5, K1)");
ok("Pen stands for the 238 that agree", agreeWords(238) === "Pen stands for the 238 that agree");
ok("...and for one", agreeWords(1) === "Pen stands for the ball that agrees");
ok("the differences open on a tap (K3)", differWords(3) === "Decide the 3 balls that differ" && differWords(1) === "Decide the ball that differs");
ok("K1 says the director confirms after a ball is added or amended", /director of sport then confirms the result, not you/.test(K1_WORDS));
ok("settled says so", /settled/.test(SETTLED_WORDS));

group("Every refusal in words");
for (const code of ["not_permitted", "cannot_release_your_own", "you_scored_this_match", "you_hold_the_pen", "pen_has_this_ball", "not_a_ball",
  "note_required", "not_open_here", "no_counterpart", "one_ball_at_a_time", "already_rejected", "already_accepted"]) {
  const w = SECOND_ACCOUNT_REFUSALS[code];
  ok(`${code} has words`, typeof w === "string" && w.length > 12 && !/_/.test(w), w);
}

group("Where it is drawn");
const view = readFileSync(new URL("../src/views/matchcentre/MatchView.jsx", import.meta.url), "utf8");
const at = view.indexOf("<SettleBooks"), panel = view.indexOf("<OfficialPanel");
ok("the match page draws it where the result answers ball_held", /<SettleBooks match=\{match\} held=\{official\.data\?\.blockedBy === "ball_held"\}/.test(view));
ok("...before the official result's panel, which offers Confirm", at > 0 && panel > at);
ok("...and reads the official result again after each decision", /onSettled=\{official\.reload\}/.test(view));
const comp = readFileSync(new URL("../src/views/matchcentre/settleBooks.jsx", import.meta.url), "utf8");
ok("no font under 12px", ![...comp.matchAll(/fontSize:\s*"(\d+)px"/g)].some((m) => Number(m[1]) < 12));
ok("its taps are 44px", /minHeight: "44px"/.test(comp));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
