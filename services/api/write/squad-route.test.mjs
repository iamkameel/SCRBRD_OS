/**
 * The squad route's plain parts (events-api.mjs checkSquadBody, squadRefusal):
 * what it refuses before the database, and how a database refusal is answered,
 * db/192's captain and keeper among them. No database: the errors are made
 * here in pg's own shape (code, constraint, message). Invented ids only.
 */
import { CAPTAIN_STATUS, checkCaptainBody, checkSquadBody, squadRefusal, whyNot } from "./events-api.mjs";
import { CANT_WORDS, cannotPick } from "../../../apps/web/src/lib/pickSide.js";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = "") => {
  if (c) pass++; else { fail++; console.log("  ✗", n, d === "" ? "" : `— ${JSON.stringify(d)}`); }
};
const group = (/** @type {string} */ t) => console.log("\n" + t);
const is = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);

const sheet = [
  { playerId: "p1", battingNo: 1, captain: true },
  { playerId: "p2", battingNo: 2, keeper: true },
  { playerId: "p3", battingNo: 3 },
  { playerId: "p4", twelfth: true },
];

group("checkSquadBody: what is refused before the database");
ok("a good sheet, with a captain and a keeper, passes", checkSquadBody("home", sheet) === null);
ok("one boy may captain and keep", checkSquadBody("away", [{ playerId: "p1", battingNo: 1, captain: true, keeper: true }]) === null);
ok("captain and keeper false, or absent, pass", checkSquadBody("home", [{ playerId: "p1", battingNo: 1, captain: false, keeper: false }, { playerId: "p2" }]) === null);
for (const [what, side, players, code] of /** @type {[string, unknown, unknown, string][]} */ ([
  ["a side neither home nor away", "sideways", sheet, "side_must_be_home_or_away"],
  ["no players", "home", [], "players_required"],
  ["a line with no boy", "home", [{ battingNo: 1 }], "player_id_required"],
  ["the same boy twice", "home", [sheet[2], sheet[2]], "duplicate_player"],
  ["a number outside 1 to 11", "home", [{ playerId: "p1", battingNo: 12 }], "batting_no_must_be_1_to_11"],
  ["two boys at one number", "home", [{ playerId: "p1", battingNo: 1 }, { playerId: "p2", battingNo: 1 }], "duplicate_batting_no"],
  ["a twelfth man with a number", "home", [{ playerId: "p1", battingNo: 1, twelfth: true }], "twelfth_man_has_no_batting_no"],
  ["two captains", "home", [sheet[0], { ...sheet[2], captain: true }], "one_captain"],
  ["two keepers", "home", [sheet[1], { ...sheet[2], keeper: true }], "one_keeper"],
  ["the twelfth man as captain", "home", [{ ...sheet[3], captain: true }], "twelfth_man_cannot_captain_or_keep"],
  ["the twelfth man as keeper", "home", [{ ...sheet[3], keeper: true }], "twelfth_man_cannot_captain_or_keep"],
  ["captain as a string", "home", [{ playerId: "p1", battingNo: 1, captain: "true" }], "captain_must_be_true_or_false"],
  ["captain as 1", "home", [{ playerId: "p1", battingNo: 1, captain: 1 }], "captain_must_be_true_or_false"],
  ["captain as null", "home", [{ playerId: "p1", battingNo: 1, captain: null }], "captain_must_be_true_or_false"],
  ["keeper as \"yes\"", "home", [{ playerId: "p1", battingNo: 1, keeper: "yes" }], "keeper_must_be_true_or_false"],
  ["keeper as 0", "home", [{ playerId: "p1", battingNo: 1, keeper: 0 }], "keeper_must_be_true_or_false"],
])) ok(`${what} is ${code}`, checkSquadBody(side, players) === code, checkSquadBody(side, players));

group("squadRefusal: a database refusal, as the route answers it");
const pgErr = (/** @type {string} */ code, /** @type {string | undefined} */ constraint, message = "x") => Object.assign(new Error(message), { code, constraint });
ok("db/192's captain CHECK is the twelfth-man words, 400", is(squadRefusal(pgErr("23514", "match_squad_captain_plays")), { status: 400, body: { error: "twelfth_man_cannot_captain_or_keep" } }));
ok("db/192's keeper CHECK, the same", is(squadRefusal(pgErr("23514", "match_squad_keeper_plays")), { status: 400, body: { error: "twelfth_man_cannot_captain_or_keep" } }));
const age = "B Dummy is U14 for 2027 and cannot play U13A";
ok("a trigger's 23514 (no constraint) keeps its own sentence as not_eligible", is(squadRefusal(pgErr("23514", undefined, age)), { status: 400, body: { error: "not_eligible", detail: age } }));
ok("...and so does a 23514 naming some other constraint", squadRefusal(pgErr("23514", "match_squad_side_check", "m")).body.error === "not_eligible");
ok("the one-captain index is one_captain, 409", is(squadRefusal(pgErr("23505", "match_squad_one_captain")), { status: 409, body: { error: "one_captain" } }));
ok("the one-keeper index is one_keeper, 409", is(squadRefusal(pgErr("23505", "match_squad_one_keeper")), { status: 409, body: { error: "one_keeper" } }));
ok("the batting-order index is duplicate_batting_no, 409", is(squadRefusal(pgErr("23505", "match_squad_batting_order")), { status: 409, body: { error: "duplicate_batting_no" } }));
ok("a lock_timeout on the side's save lock is the race, 409", is(squadRefusal(pgErr("55P03", undefined, "canceling statement due to lock timeout")), { status: 409, body: { error: "squad_save_in_flight" } }));
ok("42501 is not_permitted, 403, and says nothing else", is(squadRefusal(pgErr("42501", undefined, "new row violates row-level security policy")), { status: 403, body: { error: "not_permitted" } }));
ok("the route's own refusal keeps its status and code", is(squadRefusal(Object.assign(new Error("one_captain"), { status: 400 })), { status: 400, body: { error: "one_captain" } }));
ok("anything else is a 500", squadRefusal(new Error("boom")).status === 500);

ok("db/260's other words are too_old, and so are those of a database without it", ["is over U19 for 2027 and cannot play U14A", "is too old to play U14A in 2026", "is 14 on 1 January and cannot play U13A: the limit is 13", "was 14 on 31 December 2026, so he is U15 and cannot play U14A", "was 19 on 31 December 2026, so he cannot play U14A"]
  .every((w) => whyNot(pgErr("23514", undefined, `B Dummy ${w}`)) === "too_old"));
ok("each trigger's refusal is one word for the picker", whyNot(pgErr("23514", undefined, age)) === "too_old"
  && whyNot(pgErr("23514", undefined, "cannot select B Dummy: not registered to play (unlinked). A minor needs")) === "terms"
  && whyNot(pgErr("23514", undefined, "cannot select B Dummy for a U13A match: no date of birth on record, so")) === "no_birthday"
  && whyNot(pgErr("23514", "player_departed", "B Dummy left the school on 3 May")) === "left"
  && whyNot(pgErr("23514", "player_joined", "record_joined")) === "joined"
  && whyNot(pgErr("23514", undefined, "cannot check eligibility for a U17 fixture")) === "other");
ok("...and the screen has words for each, with no code in them", Object.keys(CANT_WORDS).sort().join() === "joined,left,no_birthday,other,terms,too_old" && Object.values(CANT_WORDS).every((w) => /^Can't be picked/.test(w) && !/_/.test(w)));
ok("an answer the screen did not get marks nobody", cannotPick(null).size === 0 && cannotPick({ cannot: [{ playerId: "a", why: "new" }] }).get("a") === CANT_WORDS.other);

group("The pad's one tap (POST /matches/:id/captain, db/194): the body, before the door");
{
  const ID = "0b8e8c1e-1d3a-4c55-9a6f-2a7e3a3f0c11";
  ok("a side and a boy pass", checkCaptainBody({ side: "home", playerId: ID }) === null);
  ok("a side and null (clear the end) pass", checkCaptainBody({ side: "away", playerId: null }) === null);
  ok("no side, or a side that is neither end", checkCaptainBody({ playerId: ID }) === "side_must_be_home_or_away" && checkCaptainBody({ side: "both", playerId: ID }) === "side_must_be_home_or_away");
  ok("no playerId at all is not a clear: it must be said", checkCaptainBody({ side: "home" }) === "player_id_required");
  ok("a playerId that is not an id", ["p1", 7, "", {}, true].every((v) => checkCaptainBody({ side: "home", playerId: v }) === "player_id_must_be_an_id_or_null"));
  ok("no body", checkCaptainBody(undefined) === "side_must_be_home_or_away");
  ok("the door's refusals: who may not is 403, a match over is 409, a boy it cannot mark is 400",
     CAPTAIN_STATUS.not_permitted === 403 && CAPTAIN_STATUS.guardian_conflict === 403 && CAPTAIN_STATUS.match_complete === 409
     && ["no_such_side", "not_on_sheet", "twelfth_man", "not_eligible"].every((k) => CAPTAIN_STATUS[k] === 400));
}

console.log(`\n${"─".repeat(52)}\nSQUAD ROUTE SUITE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
