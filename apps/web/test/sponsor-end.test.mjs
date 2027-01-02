/** A sponsor taken down early, in words (lib/sponsorEnd.js, db/269): what a row says, what is about to happen, and each refusal. */
import { doneWords, endLabel, endRefusal, endedWords, isPast, notBegun, standing, whatHappens } from "../src/lib/sponsorEnd.js";
import { boardsOf } from "../src/lib/firstDoors.js";
import { humanDay } from "../src/lib/format.js";

let pass = 0, fail = 0;
/** @param {string} name @param {unknown} cond @param {unknown} [extra] */
const ok = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log(`  ${cond ? "✓" : "✗"} ${name}${cond ? "" : ` ${JSON.stringify(extra)}`}`); };
/** @param {any} p */
const d = (p) => ({ id: "x", sponsorName: "Kestrel Outfitters", placement: "broadcast_overlay", matchId: null, exclusive: false, startsOn: "2026-12-01", endsOn: "2027-03-01", running: true, over: false, ended: null, ...p });
const end = (/** @type {string} */ on) => ({ on, by: "Karen Louw", reason: "Their name was spelt wrongly." });

const up = d({}), ahead = d({ running: false, startsOn: "2027-02-01" }), over = d({ running: false, over: true });
const ended = d({ running: false, ended: end("2027-01-02") }), off = d({ running: false, startsOn: "2027-02-01", ended: end("2027-01-02") });
ok("one that runs, one to come, one that is over, one ended and one called off", [up, ahead, over, ended, off].map(standing).join("|") === "Running|Not begun|Over|Ended early|Called off");
ok("what is past goes under what is past", [up, ahead, over, ended, off].map(isPast).join() === "false,false,true,true,true" && notBegun(ahead) && !notBegun(off) && !notBegun(over));
ok("one ended on its first day had begun", standing(d({ startsOn: "2027-01-02", running: false, ended: end("2027-01-02") })) === "Ended early");
ok("one ended that has since passed its last day is still one that was ended", standing(d({ running: false, over: true, ended: end("2027-01-02") })) === "Ended early");
ok("who ended it, and when", endedWords(ended) === `Ended early on ${humanDay("2027-01-02")} by Karen Louw` && endedWords(off).startsWith("Called off on "), endedWords(ended));
ok("the button says which", endLabel(up) === "End it now" && endLabel(ahead) === "Call it off");
ok("a board ended is a board open to sell", boardsOf([up]).sold === 1 && boardsOf([ended]).sold === 0);

const said = (/** @type {any} */ p) => whatHappens(d(p)).join(" ");
ok("what comes down, and where", said({}).startsWith("Kestrel Outfitters comes down from the broadcast overlay, straight away. Nothing goes up in its place."), said({}));
ok("...at one fixture, where it is one", /the scorecard footer at one fixture, straight away/.test(said({ matchId: "m", placement: "scorecard_footer" })));
ok("...and one to come won't go up", /was to go up on the fixture list on .*\. It won't\./.test(said({ running: false, startsOn: "2027-02-01", placement: "fixture_list" })));
ok("a board at the ground needs somebody to take it down", /take it down/.test(said({ placement: "ground_board" })) && !/take it down/.test(said({})));
ok("a promise to be the only one ends, where there was one", /promise ends too/.test(said({ exclusive: true })) && !/promise/.test(said({})));
ok("it can't be undone, and the sponsor isn't told by us", /can't undo/.test(said({})) && /doesn't tell the sponsor/.test(said({})));

ok("what was done, and where; or that somebody was first", doneWords(up, false) === "Kestrel Outfitters is down from the broadcast overlay." && doneWords(ahead, false) === "Kestrel Outfitters won't go up on the broadcast overlay." && /already/.test(doneWords(up, true)));

const code = (/** @type {string} */ c, /** @type {any} */ data = {}) => endRefusal({ status: 422, code: c, data });
ok("each refusal is a sentence, and none is a code", ["reason_too_short", "reason_too_long", "names_pupils", "already_over", "not_under_support", "not_permitted", "something_new"].every((c) => /^["A-Z].*\.$/.test(code(c)) && !code(c).includes("_")));
ok("a boy's name is said back as she wrote it", code("names_pupils", { word: "Pillay" }).startsWith('"Pillay" is a boy\'s name.'));
ok("no answer at all is not the same as no", /isn't done twice/.test(endRefusal(new TypeError("fetch failed"))));

console.log(`\nSPONSOR END: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
