/** Recording a session's load (lib/loadEntry.js): what the form asks for, what it sends, what it says. */
import { loadAsk, loadBody, loadProblem, loadRefusal, takeBackAsk, loadWords } from "../src/lib/loadEntry.js";
import { mayReadLoad } from "../src/lib/loadChip.js";

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log(`  ${cond ? "✓" : "✗"} ${name}${cond ? "" : ` ${extra}`}`); };
const today = "2026-10-12";
const nets = { playerId: "p1", kind: "nets", onDate: today, band: "12_24", units: "", effort: "medium", minutes: "45" };
const paper = { ...nets, kind: "match_elsewhere", band: "", units: "30", effort: "", minutes: "" };

ok("a full net can go", loadProblem(nets, today) === null);
ok("no boy, no day, tomorrow, no band are each said", ["playerId", "onDate", "band"].every((k) => loadProblem({ ...nets, [k]: "" }, today)) && /hasn't come/.test(loadProblem({ ...nets, onDate: "2026-10-13" }, today) ?? ""));
ok("a paper match needs its count, not a band", /scorebook/.test(loadProblem({ ...paper, units: "", band: "12_24" }, today) ?? "") && loadProblem(paper, today) === null);
ok("minutes are a whole number or nothing", !!loadProblem({ ...nets, minutes: "1.5" }, today) && loadProblem({ ...nets, minutes: "" }, today) === null);
ok("a net sends a band and never a count", JSON.stringify(loadBody({ ...nets, units: "9" })) === JSON.stringify({ playerId: "p1", kind: "nets", onDate: today, band: "12_24", effort: "medium", minutes: 45 }));
ok("a paper match sends the count and never a band", JSON.stringify(loadBody({ ...paper, band: "12_24" }, "e1")) === JSON.stringify({ playerId: "p1", kind: "match_elsewhere", onDate: today, units: 30, supersedes: "e1" }));
ok("an entry in words", loadWords(nets) === "Nets, 12 to 24 balls, medium effort, 45 minutes" && loadWords(paper) === "A match scored on paper, 30 balls", loadWords(nets));
ok("the question names the boy and the day", /^A Boy, Mon 12 Oct.*: Nets/.test(loadAsk("A Boy", nets)), loadAsk("A Boy", nets));
ok("taking one back names the boy, the day and what it was, and says it counts in nothing", /^Take this load back from A Boy\? Mon 12 Oct.*: Nets.*counts in none of his figures/.test(takeBackAsk("A Boy", nets)), takeBackAsk("A Boy", nets));
ok("...and each refusal of it has its own words", ["already_taken_back", "already_put_right", "no_such_entry"].every((code) => /Nothing was saved/.test(loadRefusal({ status: 409, code })) && !/That was refused/.test(loadRefusal({ status: 409, code }))));
ok("no answer never says nothing was saved; a refusal does", /may not be saved/.test(loadRefusal(new Error("x"))) && /Nothing was saved/.test(loadRefusal({ status: 403, code: "not_permitted" })) && /switched off/.test(loadRefusal({ status: 403, code: "module_disabled" })));
const a = (role, team = null) => [{ role, school: "s", team, fixture: null, subjects: [] }];
ok("a fitness coach may record; a director who only reads may not; nor a parent, nor a coach of another side",
  mayReadLoad(a("fitness"), "s", "1XI", "player.workload.write") && !mayReadLoad(a("directorofsport"), "s", "1XI", "player.workload.write")
  && !mayReadLoad(a("guardian"), "s", "1XI", "player.workload.write") && !mayReadLoad(a("coach", "2XI"), "s", "1XI", "player.workload.write"));

console.log(`\nLOAD ENTRY: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
