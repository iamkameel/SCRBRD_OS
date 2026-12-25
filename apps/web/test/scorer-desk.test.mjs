/**
 * Stitch slice 27: the scorer's desk (lib/scorerDesk.js, and its three blocks in lib/matchInspector.js). Who
 * sees each block, for five readers: the appointed scorer, another school's scorer, the home side's coach, a
 * parent and a spectator. Reach is the policy's own roleGrants() and authorize() (lib/enterScoring.js, the list
 * row's check), never a list of roles typed here. Then the desk's filters and the words each block says.
 * The browser half is tools/walk-matches-inspector.mjs.
 *
 *   node apps/web/test/scorer-desk.test.mjs
 */
import { readFileSync } from "node:fs";
import { ROLES, roleGrants } from "@scrbrd/policy/roles";
import { inspectorAction, inspectorBlocks } from "../src/lib/matchInspector.js";
import { mayEnterScoring } from "../src/lib/enterScoring.js";
import { appointmentOf } from "../src/lib/scorerHome.js";
import { DESK_FILTERS, LIST_FILTERS, OFFICIAL_DUTIES, emptyWords, filtersFor, inFilter, isDeskReader, officialLines, phoneWords,
  provisionalWords, sentWords } from "../src/lib/scorerDesk.js";
import { pendingWords } from "../src/lib/scorerHome.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(typeof d === "string" ? d : JSON.stringify(d)).slice(0, 300)}`); } };
const group = (t) => console.log("\n" + t);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";
const LIVE = { id: "m-live", status: "live", schoolId: HIL, homeTeam: "1XI", awayTeam: "Westville 1XI", venue: "Main Oval", competitionId: "c1" };
const UPCOMING = { ...LIVE, id: "m-next", status: "upcoming" };
const DONE = { ...LIVE, id: "m-done", status: "complete" };

/** The five readers: each a role and the assignments his session holds. */
const READERS = {
  "the appointed scorer": { role: "scorer", assignments: [{ role: "scorer", school: HIL, team: "1XI", fixture: null }] },
  "another school's scorer": { role: "scorer", assignments: [{ role: "scorer", school: WES, team: "1XI", fixture: null }] },
  "the home side's coach": { role: "coach", assignments: [{ role: "coach", school: HIL, team: "1XI", fixture: null }] },
  "a parent": { role: "guardian", assignments: [{ role: "guardian", school: HIL, team: null, fixture: null, subjects: ["p1"] }] },
  "a spectator": { role: "spectator", assignments: [{ role: "spectator", school: HIL, team: null, fixture: null }] },
};
const holdsOf = (/** @type {string} */ role) => (/** @type {string} */ cap) => roleGrants(role, cap);
const blocksOf = (/** @type {string} */ who, match = LIVE, decided = false) => {
  const r = READERS[who];
  return inspectorBlocks({ holds: holdsOf(r.role), match, scores: mayEnterScoring(r.assignments, match), decided });
};
const DESK = ["phone", "provisional", "officials"];
const desk = (/** @type {string[]} */ bs) => bs.filter((b) => DESK.includes(b));

group("Who may score the live fixture (the list row's own check, lib/enterScoring.js)");
ok("the appointed scorer may", mayEnterScoring(READERS["the appointed scorer"].assignments, LIVE));
ok("another school's scorer may not", !mayEnterScoring(READERS["another school's scorer"].assignments, LIVE));
ok("the home side's coach may (every coach may score his own side)", mayEnterScoring(READERS["the home side's coach"].assignments, LIVE));
ok("a parent and a spectator may not", !mayEnterScoring(READERS["a parent"].assignments, LIVE) && !mayEnterScoring(READERS["a spectator"].assignments, LIVE));

group("The desk's blocks on a live fixture, not yet decided");
{
  const want = {
    "the appointed scorer": ["phone", "officials"],
    "another school's scorer": ["officials"],
    "the home side's coach": ["phone"],
    "a parent": [],
    "a spectator": [],
  };
  for (const [who, w] of Object.entries(want)) ok(`${who}: ${w.join(", ") || "none"}`, eq(desk(blocksOf(who)), w), blocksOf(who));
  ok("the phone block comes first, before the competition and the ground", blocksOf("the appointed scorer")[0] === "phone");
  ok("the officials follow the ground", blocksOf("the appointed scorer").indexOf("officials") === blocksOf("the appointed scorer").indexOf("ground") + 1);
}

group("The desk's blocks on a live fixture its log decides (waiting for the coach)");
{
  const want = {
    "the appointed scorer": ["provisional", "officials"],
    "another school's scorer": ["provisional", "officials"],
    "the home side's coach": ["provisional"],
    "a parent": ["provisional"],
    "a spectator": ["provisional"],
  };
  for (const [who, w] of Object.entries(want)) ok(`${who}: ${w.join(", ")}`, eq(desk(blocksOf(who, LIVE, true)), w), blocksOf(who, LIVE, true));
  ok("no phone block once it is decided: there is nothing left to score", Object.keys(READERS).every((who) => !blocksOf(who, LIVE, true).includes("phone")));
  ok("...and no Resume scoring (slice 25's button keeps its rule)", inspectorAction({ match: LIVE, holds: holdsOf("scorer"), scores: true, decided: true }).primary.kind === "open");
}

group("Still to come, and finished");
ok("to come: no phone block for anyone (no phone holds it before the toss; the pad's set-up says so)", Object.keys(READERS).every((who) => !blocksOf(who, UPCOMING).includes("phone")));
ok("finished: no phone and no provisional block for anyone", Object.keys(READERS).every((who) => !desk(blocksOf(who, DONE)).some((b) => b !== "officials")));
ok("called off: no phone block", !blocksOf("the appointed scorer", { ...LIVE, status: "complete", calledOff: true }).includes("phone"));

group("Resume scoring, where the reader may (slice 25's inspectorAction)");
ok("the appointed scorer: Resume scoring", inspectorAction({ match: LIVE, holds: holdsOf("scorer"), scores: true }).primary.label === "Resume scoring");
ok("another school's scorer: Open match", inspectorAction({ match: LIVE, holds: holdsOf("scorer"), scores: false }).primary.label === "Open match");
ok("a parent and a spectator: Open match", ["guardian", "spectator"].every((r) => inspectorAction({ match: LIVE, holds: holdsOf(r), scores: false }).primary.kind === "open"));

group("The desk's filters: a scorer's bundle only, decided by capability");
ok("the scorer gets All, Assigned, Live, Set-up, To verify", eq(filtersFor(holdsOf("scorer")).map((f) => f.label), ["All", "Assigned", "Live", "Set-up", "To verify"]));
ok("a coach, a parent and a spectator keep All, Live, Upcoming, Complete",
   ["coach", "guardian", "spectator"].every((r) => filtersFor(holdsOf(r)) === LIST_FILTERS));
ok("of every policy role, the scorer alone has the desk", eq(ROLES.filter((r) => isDeskReader(holdsOf(r))), ["scorer"]), ROLES.filter((r) => isDeskReader(holdsOf(r))));
ok("each filter is 44px-tappable words, never a code", DESK_FILTERS.every((f) => /^[A-Z][a-z -]+[a-z]$/.test(f.label)));
{
  const at = (key, m, o) => inFilter(key, m, o);
  ok("Assigned: an appointment to a fixture still to finish", at("assigned", LIVE, { appointed: true }) && at("assigned", UPCOMING, { appointed: true })
     && !at("assigned", DONE, { appointed: true }) && !at("assigned", LIVE, { appointed: false }));
  ok("Live: in play and not decided", at("live", LIVE, {}) && !at("live", LIVE, { decided: true }) && !at("live", UPCOMING, {}));
  ok("Set-up: still to come, and his to score", at("setup", UPCOMING, { scores: true }) && !at("setup", UPCOMING, { scores: false }) && !at("setup", LIVE, { scores: true })
     && !at("setup", { ...UPCOMING, calledOff: true }, { scores: true }));
  ok("To verify: decided on the pad, waiting for the coach, and his (appointed, or his to score)",
     at("verify", LIVE, { decided: true, appointed: true }) && at("verify", LIVE, { decided: true, scores: true })
     && !at("verify", LIVE, { decided: true }) && !at("verify", LIVE, { appointed: true }) && !at("verify", DONE, { decided: true, appointed: true }));
  ok("the list's own keys keep their meaning (a team's results open on Complete)", at("complete", DONE, {}) && !at("complete", LIVE, {}));
  ok("an empty desk filter says so in words", ["assigned", "setup", "verify"].every((k) => typeof emptyWords(k) === "string") && emptyWords("all") === null);
}
{
  const officials = [{ matchId: LIVE.id, duty: "scorer", personId: "u-scorer", name: "S Naidoo" }];
  const scorer = { assignments: [{ role: "scorer", school: HIL, team: "1XI", fixture: null }], officials, userId: "u-scorer" };
  ok("Assigned reads the office's duty (lib/scorerHome.js appointmentOf)", !!appointmentOf(LIVE, scorer) && !appointmentOf(LIVE, { ...scorer, userId: "u-other" }));
}

group("What the blocks say");
ok("this phone", phoneWords("held_here") === "Scoring on this phone");
ok("another phone, never a name", phoneWords("held_other") === "Scoring on another phone" && !/[A-Z] [A-Z][a-z]/.test(phoneWords("held_other") ?? ""));
ok("your other phone, a handover, a phone gone quiet, not started", ["held_you", "handover", "lapsed", "not_started", "live"].every((s) => typeof phoneWords(s) === "string"));
ok("nothing to say once complete or decided (the provisional block says it)", phoneWords("complete") === null && phoneWords("provisional") === null);
ok("All sent: this phone holds the log and nothing waits", eq(sentWords({ pending: 0, onPhone: true }), { words: "All sent", waiting: false }));
ok("N waiting: the scorer's home's own words, open the pad to send them", sentWords({ pending: 3, onPhone: true })?.words === pendingWords(3, true)
   && /open the pad to send them/.test(sentWords({ pending: 3, onPhone: true })?.words ?? "") && sentWords({ pending: 3, onPhone: false })?.waiting === true);
ok("...No signal, offline", /^No signal · 3 to send/.test(sentWords({ pending: 3, onPhone: true, online: false })?.words ?? ""));
ok("...and never that the pad sends them while another phone holds the scoring",
   !/send them|sends them/.test(sentWords({ pending: 3, onPhone: true, elsewhere: true })?.words ?? "x") && /Another phone holds the scoring/.test(sentWords({ pending: 3, onPhone: true, elsewhere: true })?.words ?? ""));
ok("held events are counted, and never 'All sent' while any is held",
   /2 held for you to check/.test(sentWords({ pending: 0, held: 2, onPhone: true })?.words ?? "") && sentWords({ pending: 0, held: 2, onPhone: true })?.waiting === true
   && sentWords({ pending: 0, held: 1, onPhone: false })?.words !== "All sent");
ok("nothing said for a phone that holds no log of it", sentWords({ pending: 0, onPhone: false }) === null);
ok("an outbox nobody could read is never 'All sent'", sentWords({ pending: null, onPhone: true })?.words === "Could not count what is still to send" && sentWords({ pending: null, onPhone: false }) === null);
ok("the scorer who scored it: XP-1's words", provisionalWords({ scores: true }).lead === "Your part is done. The coach confirms the result.");
ok("the umpire: nothing for him to confirm, the coach and then the director do", provisionalWords({ scores: false, officiates: true }).note
   === "There is nothing for you to confirm: the home side's coach confirms the result, and then the director of sport.");
ok("everyone else: Provisional until the coach confirms", provisionalWords({ scores: false }).lead === "Provisional until the coach confirms.");
ok("the home side's coach, who may score AND confirms: never 'Your part is done'; it waits on him",
   provisionalWords({ scores: true, confirms: true }).lead === "Provisional until you confirm the result." && !/part is done/.test(JSON.stringify(provisionalWords({ scores: true, confirms: true }))));
{
  const ins = readFileSync(new URL("../src/views/matchcentre/inspector/Inspector.jsx", import.meta.url), "utf8");
  ok("...the inspector asks couldConfirmResult for the fixture's home side", /confirms=\{signedIn\(\) && couldConfirmResult\(match\.schoolId, match\.homeTeam\)\}/.test(ins));
}
{
  const rows = [
    { matchId: LIVE.id, duty: "scorer", name: "S Naidoo" },
    { matchId: LIVE.id, duty: "umpire", name: "G Vance" },
    { matchId: LIVE.id, duty: "umpire", name: "R Abrahams", suspended: true },
    { matchId: "other", duty: "umpire", name: "Not This One" },
  ];
  ok("the officials: umpires first, a paused duty said so, another fixture's left out, the scorer never",
     eq(officialLines(rows, LIVE.id), [["Umpires", "G Vance, R Abrahams (paused)"]]), officialLines(rows, LIVE.id));
  const every = [...rows, { matchId: LIVE.id, duty: "referee", name: "M Ref" }, { matchId: LIVE.id, duty: "third_umpire", name: "T Third" },
    { matchId: LIVE.id, duty: "scorer", name: "P Pupil-Scorer", suspended: true }];
  ok("no scorer's name for any reader, whatever the read returns: the lines hold no scorer duty and no scorer's name",
     !OFFICIAL_DUTIES.some(([d]) => d === "scorer") && !/Naidoo|Pupil-Scorer|Scorer/.test(JSON.stringify(officialLines(every, LIVE.id))), officialLines(every, LIVE.id));
  ok("a duty nobody holds is left out, never a dash", officialLines([], LIVE.id).length === 0);
}

console.log(`\nSCORER DESK: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
