// Pick the side's plain parts (lib/pickSide.js, Stitch slice 29): the draft
// (the order is the list; captain and keeper from the XI; the twelfth man),
// what is sent, the balance, the reserves by their answer, the route's codes
// in words, and which boy a trigger's message is about. No DOM, no network.
// Invented names only.
import { readFileSync } from "node:fs";
import {
  FIND_LIMIT, RESERVE_GROUPS, SAVE_IS_PUBLISH_WORDS, SIDE_SIZE, balanceWords, bowlingBalance, boyNamed, candidates, checkDraft, draftFrom, drop,
  earlierMatches, emptyDraft, fillSide, filledWords, findOthers, move, RACE_WORDS, moveBy, payload, pick, pickedWords, refusalWords, REFUSAL_WORDS, reserveGroups, setCaptain, setKeeper, setTwelfth,
} from "../src/lib/pickSide.js";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { console.log(`${c ? "✓" : "✗"} ${n}${c || !d ? "" : `\n    ${typeof d === "string" ? d : JSON.stringify(d)}`}`); if (c) pass++; else fail++; };
const is = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const ids = Array.from({ length: 13 }, (_, i) => `p${i + 1}`);

console.log("A. The draft: the order is the list");
let d = emptyDraft();
for (const id of ids.slice(0, 3)) d = pick(d, id);
ok("a boy picked goes to the foot of the order", is(d.xi, ["p1", "p2", "p3"]), d);
ok("picking him twice changes nothing", pick(d, "p1") === d);
d = drop(d, "p2");
ok("a boy taken out leaves the order, the rest close up", is(d.xi, ["p1", "p3"]));
let full = emptyDraft();
for (const id of ids.slice(0, 11)) full = pick(full, id);
ok("eleven fill the XI", full.xi.length === SIDE_SIZE);
ok("11 of 11 picked", pickedWords(full) === "11 of 11 picked" && pickedWords(emptyDraft()) === "0 of 11 picked" && pickedWords(d) === "2 of 11 picked");
ok("a twelfth boy is not taken into the XI", pick(full, "p12") === full);

console.log("\nB. Moving a boy, by drag or by tap");
ok("dragged from 1 to 4, the others close up", is(move(full, "p1", 3).xi.slice(0, 5), ["p2", "p3", "p4", "p1", "p5"]));
ok("dragged from 11 to the top", is(move(full, "p11", 0).xi.slice(0, 3), ["p11", "p1", "p2"]) && move(full, "p11", 0).xi.length === 11);
ok("dragged past either end, he stops at it", move(full, "p5", 99).xi.at(-1) === "p5" && move(full, "p5", -4).xi[0] === "p5");
ok("dropped where he was, nothing changes", move(full, "p5", 4) === full);
ok("a boy not in the XI cannot be moved", move(full, "p12", 0) === full);
ok("Up is one place up, Down one place down", is(moveBy(full, "p3", -1).xi.slice(0, 3), ["p1", "p3", "p2"]) && is(moveBy(full, "p3", 1).xi.slice(1, 4), ["p2", "p4", "p3"]));
ok("Up at the top and Down at the foot change nothing", moveBy(full, "p1", -1) === full && moveBy(full, "p11", 1) === full);
ok("a tap and a drag to the same place make the same order", is(moveBy(moveBy(full, "p4", -1), "p4", -1).xi, move(full, "p4", 1).xi));

console.log("\nC. The captain and the keeper: players on the sheet");
let r = setKeeper(setCaptain(full, "p1"), "p5");
ok("named from the XI", r.captain === "p1" && r.keeper === "p5");
ok("a boy not in the XI is never named captain or keeper", setCaptain(full, "p12") === full && setKeeper(full, "p12") === full);
ok("the captain may keep", (() => { const k = setKeeper(setCaptain(full, "p3"), "p3"); return k.captain === "p3" && k.keeper === "p3"; })());
ok("one of each: naming another replaces him", setCaptain(r, "p2").captain === "p2" && setKeeper(r, "p6").keeper === "p6");
ok("null unnames", setCaptain(r, null).captain === null && setKeeper(r, null).keeper === null);
const out = drop(r, "p1");
ok("taken out of the XI, he no longer captains", out.captain === null && out.keeper === "p5");
const tw = setTwelfth(r, "p5");
ok("made twelfth man, he leaves the XI and no longer keeps", tw.twelfth === "p5" && !tw.xi.includes("p5") && tw.keeper === null && tw.captain === "p1");
ok("moving him keeps his honour", move(r, "p1", 6).captain === "p1");

console.log("\nD. The twelfth man");
let t = setTwelfth(full, "p12");
ok("he is named, and the XI is untouched", t.twelfth === "p12" && t.xi.length === 11);
t = setTwelfth(t, "p5");
ok("naming a boy from the XI takes him out of it, and the old twelfth is unnamed", t.twelfth === "p5" && t.xi.length === 10 && !t.xi.includes("p5"), t);
t = pick(t, "p5");
ok("picking the twelfth for the XI frees the twelfth's place", t.twelfth === null && t.xi.includes("p5"));
ok("naming the same twelfth again clears it, and so does null", setTwelfth(setTwelfth(full, "p12"), "p12").twelfth === null && setTwelfth(setTwelfth(full, "p12"), null).twelfth === null);

console.log("\nE. What is sent");
const sent = payload(setTwelfth(setKeeper(setCaptain(move(full, "p11", 0), "p2"), "p6"), "p12"));
ok("in batting order, each at his place", is(sent.slice(0, 2), [{ playerId: "p11", battingNo: 1 }, { playerId: "p1", battingNo: 2 }]) && sent[10].battingNo === 11, sent);
ok("the captain and the keeper marked, nobody else", is(sent.find((x) => x.playerId === "p2"), { playerId: "p2", battingNo: 3, captain: true })
  && is(sent.find((x) => x.playerId === "p6"), { playerId: "p6", battingNo: 7, keeper: true })
  && sent.filter((x) => x.captain).length === 1 && sent.filter((x) => x.keeper).length === 1, sent);
ok("the twelfth is last, twelfth: true, no number, never captain or keeper", is(sent.at(-1), { playerId: "p12", twelfth: true }) && sent.length === 12);
const both = payload(setKeeper(setCaptain(full, "p4"), "p4"));
ok("a captain who keeps carries both", is(both[3], { playerId: "p4", battingNo: 4, captain: true, keeper: true }));
ok("no two boys ever share a number", new Set(sent.filter((x) => x.battingNo).map((x) => x.battingNo)).size === 11);

console.log("\nF0. What is checked before anything is sent");
ok("an empty side is players_required", checkDraft(emptyDraft()).code === "players_required");
ok("a twelfth man alone is a side the route accepts", checkDraft(setTwelfth(emptyDraft(), "p1")).code === null);
ok("eleven pass", checkDraft(full).code === null);
ok("more than eleven (an old sheet) is too_many, said in words", checkDraft({ ...full, xi: [...full.xi, "p12"] }).code === "too_many" && /more than eleven/.test(REFUSAL_WORDS.too_many));

console.log("\nF1. The sheet that stands");
const squad = [
  { playerId: "p3", side: "home", battingNo: 2, twelfth: false, captain: true, keeper: false, name: "B Dummy Three" },
  { playerId: "p1", side: "home", battingNo: 1, twelfth: false, captain: false, keeper: true, name: "A Dummy One" },
  { playerId: "p4", side: "home", battingNo: null, twelfth: false, name: "C Dummy Four" },
  { playerId: "p9", side: "home", battingNo: null, twelfth: true, name: "I Dummy Nine" },
  { playerId: "p7", side: "away", battingNo: 1, twelfth: false, captain: true, name: "Their Boy" },
];
const from = draftFrom(squad, "home");
ok("our end only, in batting order (a boy at no number after the numbered), the twelfth apart, its captain and keeper",
  is(from, { xi: ["p1", "p3", "p4"], twelfth: "p9", captain: "p3", keeper: "p1" }), from);
ok("an end with no sheet is an empty draft", is(draftFrom(squad, "away"), { xi: ["p7"], twelfth: null, captain: "p7", keeper: null }) && is(draftFrom(null, "home"), emptyDraft()));
ok("saved again, the boy at no number is numbered", is(payload(from).map((x) => x.battingNo ?? null), [1, 2, 3, null]));

console.log("\nF2. The balance, as counts");
const kit = new Map([
  ["p1", { role: "bowler", bowl: "F" }], ["p2", { role: "allrounder", bowl: "M" }], ["p3", { role: "bowler", bowl: "S" }],
  ["p4", { role: "batter", bowl: "F" }], ["p5", { role: "keeper", bowl: null }], ["p6", { role: "allrounder", bowl: null }],
  ["p7", { role: "bowler", bowl: "F" }], ["p8", { role: "bowler", bowl: "M" }], ["p9", { role: "allrounder", bowl: "S" }],
]);
const bal = bowlingBalance(["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9"], kit);
ok("bowlers and all-rounders only: F and M are pace, S is spin; a batter who bowls a bit is not counted", is(bal, { pace: 4, spin: 2, unknown: 1 }), bal);
ok("in words: 4 pace · 2 spin, and the one whose style is not recorded", balanceWords(bal) === "4 pace · 2 spin · 1 bowler's style not recorded");
ok("4 pace · 2 spin, exactly, when every style is known", balanceWords({ pace: 4, spin: 2, unknown: 0 }) === "4 pace · 2 spin");
ok("nobody picked: 0 pace · 0 spin", balanceWords(bowlingBalance([], kit)) === "0 pace · 0 spin");
ok("a boy the list does not know is not counted", is(bowlingBalance(["zz"], kit), { pace: 0, spin: 0, unknown: 0 }));

console.log("\nF3. The reserves, by their answer");
const pool = [
  { id: "a", name: "A", state: "available" }, { id: "b", name: "B", state: "unavailable" }, { id: "c", name: "C", state: "unanswered" },
  { id: "e", name: "E", state: "doubtful" }, { id: "f", name: "F", state: "restricted" }, { id: "g", name: "G", state: null },
  { id: "h", name: "H", state: "needs_reconfirming" }, { id: "i", name: "I", state: "available" }, { id: "x", name: "X", state: "available" },
];
const grouped = reserveGroups(pool, { xi: ["x"], twelfth: "i", captain: null, keeper: null });
ok("said yes first, then doubtful, asked again, no answer, said no, restricted, not shown", is(grouped.map((g) => g.heading), ["Said yes", "Doubtful", "Asked again", "No answer yet", "Said no", "Restricted", "Availability not shown"]), grouped);
ok("the XI and the twelfth are not reserves", is(grouped.flatMap((g) => g.boys.map((b) => b.id)).sort(), ["a", "b", "c", "e", "f", "g", "h"]));
ok("a group with nobody in it is not drawn", reserveGroups([{ id: "a", name: "A", state: "available" }], emptyDraft()).length === 1);
ok("seven groups, each with a heading in words", RESERVE_GROUPS.length === 7 && RESERVE_GROUPS.every((g) => /^[A-Z][a-z ]+$/.test(g.heading)));
ok("the save says it publishes, and to whom", /^Saving publishes the sheet: the boys on it, their families and the side's staff see the names and the order\.$/.test(SAVE_IS_PUBLISH_WORDS));

console.log("\nF. Who can be picked");
const players = [
  { id: "p3", name: "B Dummy Three", school: "S", team: "U14A", role: "bowler", bowlStyle: "S" }, { id: "p1", name: "A Dummy One", school: "S", team: "U14A" },
  { id: "p2", name: "Z Other Team", school: "S", team: "1XI" }, { id: "p5", name: "Y Other School", school: "T", team: "U14A" },
];
const readiness = [
  { playerId: "p1", declaredStatus: "unavailable", clinicallyRestricted: false },
  { playerId: "p3", declaredStatus: "available", clinicallyRestricted: true, returnDate: "2026-10-20" },
];
const who = candidates(players, readiness, squad, { school: "S", teamCode: "U14A", end: "home", may: { status: true } });
ok("the team's boys, by name, and a boy picked from elsewhere stays", is(who.map((w) => w.id), ["p1", "p3", "p4", "p9"]), who);
ok("each with this fixture's word; restricted, and back, to a reader of the status tier",
  who[0].words === "unavailable" && who[1].words === "restricted" && who[1].back === "2026-10-20" && who[3].words === null, who);
ok("each carries his role and bowling style for the balance, and null where the roster has none", who[1].role === "bowler" && who[1].bowl === "S" && who[0].role === null && who[0].bowl === null);
const blind = candidates(players, readiness, squad, { school: "S", teamCode: "U14A", end: "home", may: { status: false } });
ok("a reader without the tier gets the family's word and no date", blind[1].words === "available" && blind[1].back === null, blind);
ok("with no readiness read there are no words, and still the boys", candidates(players, null, null, { school: "S", teamCode: "U14A", end: "home", may: { status: true } }).every((w) => w.words === null));

console.log("\nG. A refusal in the route's own words");
const boys = [{ id: "p1", name: "T Bekker" }, { id: "p2", name: "T Bekkers" }, { id: "p3", name: "B Khumalo" }];
ok("db/260's words: his group and no age, beside him, with the way to the office", (() => { const r = refusalWords({ status: 400, code: "not_eligible", detail: "B Khumalo is U15 for 2027 and cannot play U14A" }, [{ id: "p9", name: "B Khumalo" }]);
  return r.boyId === "p9" && r.words === "B Khumalo is U15 for 2027 and cannot play U14A. Nothing was saved. The school office can move him, or correct his date of birth."; })());
ok("db/240's words: beside him, with the way to the office", (() => { const r = refusalWords({ status: 400, code: "not_eligible", detail: "B Khumalo was 14 on 31 December 2026, so he is U15 and cannot play U14A" }, [{ id: "p9", name: "B Khumalo" }]);
  return r.boyId === "p9" && r.words === "B Khumalo was 14 on 31 December 2026, so he is U15 and cannot play U14A. Nothing was saved. The school office can move him, or correct his date of birth."; })());
const age = "B Khumalo is U14 for 2027 and cannot play U13A";
ok("the age trigger names him", boyNamed(age, boys) === "p3");
{
  const said = refusalWords({ status: 400, code: "not_eligible", detail: "cannot select B Khumalo: not registered to play (pending_consent). A minor needs a verified guardian link and consent before he is selected" }, boys);
  ok("a boy whose family has not agreed: the coach is told why and who can put it right, with no code word", said.boyId === "p3" && /^B Khumalo can't be picked yet: no parent or guardian has agreed/.test(said.words) && /Nothing was saved\.$/.test(said.words) && !/pending_consent/.test(said.words));
}
ok("the registration trigger names him", boyNamed("cannot select B Khumalo: not registered to play (unlinked). A minor needs a verified guardian link and consent before he is selected", boys) === "p3");
ok("the dob trigger names him", boyNamed("cannot select B Khumalo for a U13A match: no date of birth on record, so eligibility cannot be checked", boys) === "p3");
ok("the longest name wins", boyNamed("T Bekkers is U15 for 2027", boys) === "p2");
ok("a message that names nobody names nobody", boyNamed("cannot check eligibility for a U17 fixture: bands above U16 are representative cricket", boys) === null);
const rw = refusalWords({ status: 400, code: "not_eligible", detail: age }, boys);
ok("the trigger's words are kept whole, beside the boy, and say nothing was saved", rw.boyId === "p3" && rw.words === `${age}. Nothing was saved. The school office can move him, or correct his date of birth.`, rw);
ok("a sentence that starts lower case is capitalised", refusalWords({ status: 400, code: "not_eligible", detail: "cannot select B Khumalo: not registered" }, boys).words.startsWith("Cannot select B Khumalo"));
for (const code of ["side_must_be_home_or_away", "players_required", "duplicate_player", "batting_no_must_be_1_to_11", "duplicate_batting_no", "twelfth_man_has_no_batting_no", "not_permitted",
  "one_captain", "one_keeper", "twelfth_man_cannot_captain_or_keep", "captain_must_be_true_or_false", "keeper_must_be_true_or_false"]) {
  const w = refusalWords({ status: code === "not_permitted" ? 403 : 400, code }, boys);
  ok(`${code} is a sentence, not the code`, w.words === REFUSAL_WORDS[code] && !w.words.includes("_") && /\.$/.test(w.words) && w.boyId === null, w);
}
for (const code of ["duplicate_batting_no", "one_captain", "one_keeper"]) {
  ok(`a race (409 ${code}) is said as a race, not as a fault in his sheet`, refusalWords({ status: 409, code }, boys).words === RACE_WORDS
    && RACE_WORDS === "Someone else saved this side at the same moment. Nothing of yours was saved; open it again to see what stands.");
}
ok("two captains in one sheet (400) is the one-captain sentence", refusalWords({ status: 400, code: "one_captain" }, boys).words === "A side has one captain. Nothing was saved.");
ok("an unnamed code says what the server said", /The server said teapot/.test(refusalWords({ status: 418, code: "teapot" }, boys).words));
ok("no answer is not 'nothing was saved'", !/Nothing was saved/.test(refusalWords(null, boys).words) && /may not have been saved/.test(refusalWords(null, boys).words));

console.log("\nH. Playing a boy up");
const school = [
  { id: "a1", name: "A Dummy One", school: "S", team: "U14A" },
  { id: "y1", name: "Young Dummy One", school: "S", team: "U13A" },
  { id: "y2", name: "Young Dummy Two", school: "S", team: "U13B" },
  { id: "e1", name: "Elder Dummy", school: "S", team: "1XI" },
  { id: "n1", name: "Young Nameless", school: "S", team: null },
  { id: "x1", name: "Young Stranger", school: "T", team: "U13A" },
];
const find = (query, have = ["a1"]) => findOthers(school, query, { school: "S", teamCode: "U14A", have });
ok("nothing is offered until something is typed", find("").rows.length === 0 && find("   ").rows.length === 0);
ok("a typed name finds the school's boys on other teams, by team then name", is(find("young").rows.map((r) => r.id), ["y1", "y2", "n1"]), find("young"));
ok("another school's boy is never offered", !find("young").rows.some((r) => r.id === "x1") && !find("stranger").rows.length, find("stranger"));
ok("the fixture team's own boys are not offered (they are already listed)", !find("dummy one").rows.some((r) => r.id === "a1"));
ok("every word typed must be in the name, in any case", is(find("DUMMY two").rows.map((r) => r.id), ["y2"]) && find("dummy zzz").rows.length === 0);
ok("a boy already in the list is not offered again", !find("young", ["a1", "y1"]).rows.some((r) => r.id === "y1"));
ok("a boy with no team is offered, with no team named", find("nameless").rows[0]?.team === null);
ok("no school or no fixture team offers nobody", findOthers(school, "young", { school: null, teamCode: "U14A", have: [] }).rows.length === 0 && findOthers(school, "young", { school: "S", teamCode: null, have: [] }).rows.length === 0);
const many = Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, name: `Many Dummy ${String(i).padStart(2, "0")}`, school: "S", team: "U13A" }));
const lim = findOthers(many, "many", { school: "S", teamCode: "U14A", have: [] });
ok("the finder lists at most FIND_LIMIT and says how many it left out", lim.rows.length === FIND_LIMIT && lim.more === 12 - FIND_LIMIT, lim);
const up = candidates(school, null, null, { school: "S", teamCode: "U14A", end: "home", may: { status: true }, added: ["y1", "x1", "ghost"] });
ok("an added boy joins the list marked with his own team; the team's own boys carry none", is(up.map((u) => [u.id, u.from]), [["a1", null], ["y1", "U13A"]]), up);
ok("an added boy from another school, or unknown, is dropped", !up.some((u) => u.id === "x1" || u.id === "ghost"));
ok("a boy on the sheet from another team is marked too, and his name stays", is(candidates(school, null, [{ playerId: "e1", side: "home", name: "Elder Dummy" }], { school: "S", teamCode: "U14A", end: "home", may: { status: true } }).find((u) => u.id === "e1")?.from, "1XI"));
ok("a sheet boy the roster read does not know is kept, with no team", is(candidates(school, null, [{ playerId: "zz", side: "home", name: "Z Unknown" }], { school: "S", teamCode: "U14A", end: "home", may: { status: true } }).find((u) => u.id === "zz")?.from, null));
ok("the refusal for an added boy is found by his name, in the list the screen uses", boyNamed("Young Dummy One is U14 for 2027 and cannot play U13A", up) === "y1");
// The match-day walk, 16 Dec 2026: the readiness read answers for each side's own boys, so the picker reads it at
// either end and no longer says "Availability shows for the home side only for now".
{
  const src = readFileSync(new URL("../src/views/cockpit/PickSide.jsx", import.meta.url), "utf8");
  ok("the picker asks for the readiness at either end, under the side panel", /const wantsReadiness = gate\.panels\.side;/.test(src));
  ok("...and says nothing of the home side only", !/home side only|pick-side-away-note/.test(src));
}

// The side filled in for the coach to change (Kameel, 31 Dec 2026).
{
  const B = (/** @type {string} */ id, state = "available", role = /** @type {string | null} */ ("batter"), from = /** @type {string | null} */ (null)) => ({ id, name: `Boy ${id}`, state, role, from });
  const none = new Set(), list = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k"].map((id) => B(id));
  const last = { xi: ["k", "j", "i", "h", "g", "f", "e", "d", "c", "b", "a"], twelfth: null, captain: "j", keeper: "c" };
  ok("last match's side, in its order, with its captain and keeper", is(fillSide(emptyDraft(), list, { cannot: none, last }), last));
  ok("...said as that", filledWords(emptyDraft(), last, last, new Map(list.map((b) => [b.id, b])), () => "?") === "The same side and order as last match.");
  const more = [...list.map((b) => (b.id === "i" ? { ...b, state: "unavailable" } : b.id === "j" ? { ...b, state: "restricted" } : b)), B("x", "unanswered"), B("y"), B("z", "available", "batter", "U13A")];
  const swapped = fillSide(emptyDraft(), more, { cannot: none, last });
  ok("a no and a restricted boy are out, and those in for them take their places", swapped.xi.join("") === "kyxhgfedcba" && swapped.captain === null && swapped.keeper === "c", swapped);
  ok("...a boy from another side is never brought in by it", !swapped.xi.includes("z"));
  const w = filledWords(emptyDraft(), swapped, last, new Map(more.map((b) => [b.id, b])), () => "?");
  ok("...said: who is out, who is in, who has not said yes, and never why", w === "Last match's side and order, with changes. Out: Boy j, Boy i. In: Boy y, Boy x. 1 has not said yes yet.", w);
  ok("a boy the save would refuse is never put in", !fillSide(emptyDraft(), list, { cannot: new Set(["a"]), last }).xi.includes("a"));
  ok("a doubtful boy is left to the coach", !fillSide(emptyDraft(), list.map((b) => (b.id === "a" ? { ...b, state: "doubtful" } : b)), { cannot: none }).xi.includes("a"));
  const squad16 = [B("k1", "available", "keeper"), B("k2", "available", "keeper"), ...["1", "2", "3", "4", "5", "6"].map((n) => B(`w${n}`, "available", "bowler")), ...["1", "2", "3", "4", "5", "6", "7"].map((n) => B(`b${n}`))];
  const fresh = fillSide(emptyDraft(), squad16, { cannot: none });
  const roleOf = (/** @type {string} */ id) => id[0];
  ok("with no side before it: eleven, one keeper, five who bowl, the batters first and the bowlers last", fresh.xi.length === 11 && fresh.xi.map(roleOf).join("") === "bbbbbkwwwww" && fresh.keeper === "k1" && fresh.captain === null, fresh);
  const thin = fillSide(emptyDraft(), [...squad16.slice(0, 9).map((b) => ({ ...b, state: "unanswered" })), B("s1"), B("s2")], { cannot: none });
  ok("those who said yes are all in before anyone who has not answered", thin.xi.includes("s1") && thin.xi.includes("s2") && thin.xi.length === 11);
  const mine = { ...emptyDraft(), xi: ["c", "a"], twelfth: "k", captain: "a" };
  const rest = fillSide(mine, list, { cannot: none, last });
  ok("the boys he picked stay where he put them, and his captain and twelfth man too", rest.xi.slice(0, 2).join("") === "ca" && rest.captain === "a" && rest.twelfth === "k" && !rest.xi.includes("k") && new Set(rest.xi).size === rest.xi.length);
  ok("a full side is left alone", is(fillSide(last, more, { cannot: none, last: null }).xi, last.xi));
  ok("nobody to add is said", /Nobody else on the list/.test(filledWords(mine, mine, null, new Map(), () => "?")));
  const at = Date.parse("2027-02-10T10:00:00Z");
  const M = (/** @type {string} */ id, /** @type {string} */ startsAt, more = {}) => ({ id, startsAt, schoolId: "S", homeTeam: "U14A", ...more });
  const past = earlierMatches([M("this", "2027-02-13T08:00:00Z"), M("old", "2027-01-30T08:00:00Z"), M("away", "2027-02-06T08:00:00Z", { schoolId: "X", homeTeam: "U14A", awaySchoolId: "S", awayTeamCode: "U14A" }),
    M("off", "2027-02-07T08:00:00Z", { calledOff: true }), M("other", "2027-02-07T08:00:00Z", { homeTeam: "U14B" }), M("theirs", "2027-02-07T08:00:00Z", { schoolId: "X" }), M("next", "2027-02-11T08:00:00Z")],
  { id: "this", startsAt: "2027-02-13T08:00:00Z" }, { school: "S", teamCode: "U14A", now: at });
  ok("earlier matches: this side's own, played already, newest first, each at its end", is(past, [{ id: "away", end: "away" }, { id: "old", end: "home" }]), past);
  ok("...and none for a side with no team", earlierMatches([M("old", "2027-01-30T08:00:00Z")], { id: "this" }, { school: "S", teamCode: null, now: at }).length === 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
