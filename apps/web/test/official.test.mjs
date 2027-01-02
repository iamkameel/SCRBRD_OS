/**
 * The official result's words (OFFICIAL_RESULT D11, D12, D13; lib/official.js,
 * views/matchcentre/official.jsx, lib/queue.js resultRows()).
 *
 * Held here:
 *   - the public and a family read "Provisional" or "Official result ·
 *     confirmed …": the time only, never a role, never "under review" (Q3)
 *   - staff read the role word, the dispute's side and time, what a
 *     provisional result waits on, and "was official … reopened … needs
 *     confirming again"
 *   - every refusal the doors can answer (db/114) has words, and none of them
 *     is a code
 *   - the To-resolve rows: one per match, a door to the fixture, no person, no
 *     note; a league organiser appointed with no school is a reader
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/official.test.mjs
 */
import { readFileSync } from "node:fs";
import { publicOfficial, officialWords, whenWords, ROLE_WORDS, BLOCK_WORDS, WAITING_WORDS } from "../src/lib/official.js";
import { OFFICIAL_REFUSALS } from "../src/views/matchcentre/official.jsx";
import { isQueueReader, resultRows, resultsReader } from "../src/lib/queue.js";
import { asMatch } from "../src/lib/live.js";
import { competitionOf } from "../src/lib/matchCentre.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(d).slice(0, 240)}`); } };
const group = (t) => console.log("\n" + t);

// 11 Oct 2026, 20:15 SAST = 18:15Z; "now" the same evening, and two days on.
const AT = "2026-10-11T18:15:00Z";
const SAME = Date.parse("2026-10-11T19:00:00Z");
const LATER = Date.parse("2026-10-13T08:00:00Z");

group("The clock: SAST, the date once it is not today");
ok("same day: the time", whenWords(AT, SAME) === "20:15", whenWords(AT, SAME));
ok("another day: the time and the date", whenWords(AT, LATER) === "20:15, 11 Oct", whenWords(AT, LATER));
ok("nothing to say for no time", whenWords(null, SAME) === null);

group("The public page: provisional or official, the time only (Q3)");
ok("not decided: no label", publicOfficial({ outcome: "in_progress" }, "live", SAME) === null && publicOfficial(null, "complete") === null);
ok("official, and when", JSON.stringify(publicOfficial({ outcome: "home_win", official: true, officialAt: AT }, "complete", LATER))
   === JSON.stringify({ kind: "official", why: "confirmed 20:15, 11 Oct" }));
ok("not official: Provisional, with nothing after it", JSON.stringify(publicOfficial({ outcome: "home_win", official: false }, "complete", LATER))
   === JSON.stringify({ kind: "provisional", why: null }));

group("A family reads the public's words, whatever the state");
const fam = (o) => officialWords({ staff: false, ...o }, { home: "Hilton College 1XI", away: "Westville Boys' High 1XI" }, LATER);
ok("official: the time, never the role", JSON.stringify(fam({ state: "official", confirmedAt: AT })) === JSON.stringify({ kind: "official", why: "confirmed 20:15, 11 Oct" }));
ok("a dispute reaches him as provisional (the server already says so)", fam({ state: "under_review" })?.kind === "provisional");
ok("reopened by a correction: Provisional · corrected …", fam({ state: "provisional", lapsedAt: AT })?.why === "corrected 20:15, 11 Oct");
ok("not finished: no label", fam({ state: "not_finished" }) === null);

group("Staff read the role words (D11)");
const st = (o) => officialWords({ staff: true, ...o }, { home: "Hilton College 1XI", away: "Westville Boys' High 1XI" }, LATER);
ok("confirmed by the organiser, and when", st({ state: "official", confirmedAs: "organiser", confirmedAt: AT })?.why === "confirmed by the organiser, 20:15, 11 Oct");
ok("under review, disputed by the away side", JSON.stringify(st({ state: "under_review", disputedAs: "away_school", disputedAt: AT }))
   === JSON.stringify({ kind: "review", why: "disputed by Westville Boys' High 1XI, 20:15, 11 Oct" }));
ok("provisional, and what it waits on", st({ state: "provisional", blockedBy: "amendment_pending" })?.why === BLOCK_WORDS.amendment_pending);
ok("provisional, waiting for nobody but the confirmer", st({ state: "provisional" })?.why === "awaiting confirmation");
ok("was official, reopened by a correction, needs confirming again",
   st({ state: "provisional", wasOfficialAt: AT, lapsedAt: "2026-10-13T06:00:00Z", lapsedReason: "correction" })?.why
     === "was official 20:15, 11 Oct · reopened by a correction 08:00 · needs confirming again");
ok("...or the confirmation withdrawn", /the confirmation was withdrawn/.test(st({ state: "provisional", wasOfficialAt: AT, withdrawnAt: AT })?.why ?? ""));
ok("every role word is a phrase", Object.values(ROLE_WORDS).every((w) => /^the /.test(w)));

group("After the coach's confirm: who the official result waits on (Kameel, 25 Nov: reword the line, keep the separation)");
{
  const names = { home: "Hilton College 1XI", away: "Westville Boys' High 1XI" };
  const at = (o, fixture) => officialWords({ staff: true, ...o }, names, LATER, fixture);
  const friendly = at({ state: "provisional" }, { finished: true, competition: false });
  ok("a finished friendly: \"Official result: waiting for the director of sport\", no Provisional",
     friendly?.words === "Official result: waiting for the director of sport" && friendly.kind === "provisional" && friendly.why === null, friendly);
  ok("a finished competition fixture: \"Official result: waiting for the organiser\"",
     at({ state: "provisional" }, { finished: true, competition: true })?.words === WAITING_WORDS.organiser);
  // OFFICIAL_RESULT D4: the competition's own rules may name the home school, or either school. The server's word, never this screen's.
  const by = (confirmedBy, o = {}, f = {}) => at({ state: "provisional", confirmedBy, ...o }, { finished: true, competition: true, ...f });
  ok("a competition whose rules let the home school confirm names its director of sport, not the organiser",
     by("home_school")?.words === "Official result: waiting for the home school's director of sport", by("home_school")?.words);
  ok("...either school's where they say either", by("either_school")?.words === "Official result: waiting for either school's director of sport");
  ok("...and the organiser where they say so, or say nothing", by("organiser")?.words === WAITING_WORDS.organiser && by(null)?.words === WAITING_WORDS.organiser);
  ok("...the same once the umpire has confirmed it, and when it is Pending",
     / · awaiting the home school's director of sport$/.test(by("home_school", { umpireConfirmedAt: AT })?.why ?? "")
     && / · awaiting confirmation by the home school's director of sport$/.test(by("home_school", { state: "pending", umpireConfirmedAt: AT })?.why ?? ""));
  ok("...he who may confirm it still reads that it is his", by("home_school", { may: { confirm: true } })?.words === WAITING_WORDS.yours);
  ok("...a family reads none of it", officialWords({ staff: false, state: "provisional" }, names, LATER, { finished: true, competition: true })?.words === undefined);
  ok("before he confirms, the line is as it was", at({ state: "provisional" }, { finished: false })?.why === "awaiting confirmation"
     && at({ state: "provisional" }, { finished: false })?.words === undefined);
  ok("...and with no fixture said, as it was", at({ state: "provisional" })?.why === "awaiting confirmation");
  ok("a blocker still says what it waits on, finished or not", at({ state: "provisional", blockedBy: "innings_unsealed" }, { finished: true })?.why === BLOCK_WORDS.innings_unsealed
     && at({ state: "provisional", blockedBy: "innings_unsealed" }, { finished: true })?.words === undefined);
  ok("a reopened result keeps its own words", /needs confirming again/.test(at({ state: "provisional", wasOfficialAt: AT, lapsedAt: AT, lapsedReason: "correction" }, { finished: true })?.why ?? ""));
  ok("official and under review are untouched", at({ state: "official", confirmedAs: "home_school", confirmedAt: AT }, { finished: true })?.kind === "official"
     && at({ state: "under_review", disputedAs: "away_school", disputedAt: AT }, { finished: true })?.kind === "review");
  ok("whoever may confirm it reads \"Official result: yours to confirm\", friendly or competition",
     at({ state: "provisional", may: { confirm: true } }, { finished: true, competition: false })?.words === "Official result: yours to confirm"
     && at({ state: "provisional", may: { confirm: true } }, { finished: true, competition: true })?.words === WAITING_WORDS.yours);
  ok("...one who may not still reads who it waits on", at({ state: "provisional", may: { confirm: false } }, { finished: true })?.words === WAITING_WORDS.director);
  ok("...and before the match is finished, or with a blocker, his line is as it was",
     at({ state: "provisional", may: { confirm: true } }, { finished: false })?.why === "awaiting confirmation"
     && at({ state: "provisional", blockedBy: "ball_held", may: { confirm: true } }, { finished: true })?.why === BLOCK_WORDS.ball_held);
  ok("a family or the public never reads who it waits on (D11: never who)", officialWords({ staff: false, state: "provisional" }, names, LATER, { finished: true })?.words === undefined);
}

group("Every door's refusal has words (db/114)");
{
  const sql = readFileSync(new URL("../../../db/114_official_result.sql", import.meta.url), "utf8")
    + readFileSync(new URL("../../../db/182_results_umpire_confirms.sql", import.meta.url), "utf8");
  const codes = new Set([...sql.matchAll(/SELECT false, '([a-z_]+)'::text/g)].map((m) => m[1]));
  for (const c of ["not_permitted", "not_finished", "innings_unsealed", "amendment_pending", "ball_held", "already_official", "you_wrote_this_log"])
    codes.add(c);
  const missing = [...codes].filter((c) => !OFFICIAL_REFUSALS[c]);
  ok(`each of the ${codes.size} codes the doors answer has words`, codes.size >= 15 && missing.length === 0, missing.join(" "));
  ok("...and none of the words is a code", Object.entries(OFFICIAL_REFUSALS).every(([c, w]) => !w.includes(c) && /\s/.test(w)));
  ok("you_wrote_this_log says why, and who confirms instead", /somebody else confirms it/.test(OFFICIAL_REFUSALS.you_wrote_this_log));
}

group("A live league fixture's line names the organiser (PR #492: the match page read match.competition, always null live)");
{
  const names = { home: "Hilton College 1XI", away: "Westville Boys' High 1XI" };
  const row = { id: "m1", school_id: "s1", team_code: "1XI", opponent: "Westville Boys' High", status: "complete",
                starts_at: "2026-10-11T12:00:00Z", competition_id: "c1" };
  const league = asMatch(row), friendly = asMatch({ ...row, competition_id: null });
  ok("the live fixture carries its competition as competitionId, not competition", league.competitionId === "c1" && league.competition == null, JSON.stringify({ id: league.competitionId, c: league.competition }));
  ok("competitionOf reads it, and a friendly has none", competitionOf(league) === "c1" && competitionOf(friendly) === null);
  ok("...and still reads the demonstration's competition", competitionOf({ competition: "c9" }) === "c9");
  // What MatchView hands OfficialLine for this fixture, finished.
  const line = (m) => officialWords({ staff: true, state: "provisional" }, names, LATER, { finished: true, competition: competitionOf(m) != null });
  ok("its official line waits on the organiser", line(league)?.words === WAITING_WORDS.organiser, line(league)?.words);
  ok("...and a live friendly's on the director of sport", line(friendly)?.words === WAITING_WORDS.director, line(friendly)?.words);
  // The match page and the full-time prompt ask by competitionOf, never by match.competition.
  const mv = readFileSync(new URL("../src/views/matchcentre/MatchView.jsx", import.meta.url), "utf8");
  const ft = readFileSync(new URL("../src/views/matchcentre/fulltime.jsx", import.meta.url), "utf8");
  ok("MatchView tells OfficialLine the fixture's competition by competitionOf", /<OfficialLine[^>]*competition: competitionOf\(match\) != null/.test(mv));
  ok("...and no view of the match page reads match.competition as code", !/match\.competition\b(?!Id)/.test(mv.replace(/\/\/.*$/gm, "")) && !/match\.competition\b(?!Id)/.test(ft.replace(/\/\/.*$/gm, "")));
}

group("D13: Looks right stays this phone's, and says so");
{
  const ft = readFileSync(new URL("../src/views/matchcentre/fulltime.jsx", import.meta.url), "utf8");
  ok("the device-only words", /it does not make the result official/.test(ft) && /data-testid="mc-confirm-device"/.test(ft));
  ok("a confirmer sees Confirm result in its place, opening the sheet that writes", /official\?\.may\?\.confirm && onConfirm/.test(ft) && /data-testid="mc-confirm-result"/.test(ft));
  ok("Looks right still writes nothing: localStorage only", /dismiss\(match\.id\)/.test(ft) && !/api\(`\/api\/matches\/\$\{match\.id\}\/confirm`/.test(ft));
}

group("The To-resolve rows (§3, GA-I09)");
{
  const NOW = Date.parse("2026-10-14T08:00:00Z");
  const r = resultRows({ now: NOW, rows: [
    { matchId: "m1", startsAt: "2026-10-11T08:00:00Z", home: "Hilton College 1XI", away: "Westville Boys' High 1XI", competitionId: "c1", kind: "confirm" },
    { matchId: "m2", startsAt: "2026-10-12T08:00:00Z", home: "Hilton College 2XI", away: "Kearsney College", competitionId: null, kind: "blocked", blockedBy: "amendment_pending" },
    { matchId: "m3", startsAt: "2026-10-10T08:00:00Z", home: "A", away: "B", competitionId: "c1", kind: "review", windowClosesAt: "2026-10-17T08:00:00Z" },
  ] });
  ok("one row each: to confirm, blocked with its reason, under review with its window",
     r.rows.length === 3 && r.rows[0].rule === "R1" && r.rows[0].fact === "Result to confirm · Hilton College 1XI v Westville Boys' High 1XI"
     && r.rows[1].rule === "R2" && /a correction is awaiting approval/.test(r.rows[1].fact)
     && r.rows[2].rule === "R3" && /window closes/.test(r.rows[2].deadline?.words ?? ""), JSON.stringify(r.rows.map((x) => x.fact)));
  // The practice match day, 2 Jan 2027: the director's row said "you" of a book only the umpire settles.
  {
    const held = (umpireSettles) => resultRows({ now: NOW, rows: [{ matchId: "m4", startsAt: "2026-10-12T08:00:00Z", home: "A", away: "B", competitionId: null, kind: "blocked", blockedBy: "ball_held", umpireSettles }] }).rows[0];
    ok("the scorers' books held for the umpire: the row says whose turn it is", held(true).owner === "the umpire" && /the umpire settles the scorers' books first/.test(held(true).fact), held(true));
    ok("...and with no umpire to settle them, they are the reader's", held(false).owner === "you" && /the scorers' books are still to be settled/.test(held(false).fact), held(false));
  }
  ok("each opens its fixture", r.rows.every((x) => x.action?.kind === "result" && typeof x.action.matchId === "string"));
  ok("played … ago, from the fixture's start", r.rows[0].age === "played 3 days ago", r.rows[0].age);
  const failed = resultRows({ rows: null, now: NOW, error: "unreachable" });
  ok("a read that failed is a row that says so", failed.failed === 1 && failed.unread[0].state === "could_not_read");
  ok("nothing names a person or a note", !/@|note|reason/i.test(JSON.stringify(r.rows.map((x) => x.fact))));
  const A = (role, school = null) => ({ role, school, team: null });
  ok("a league organiser appointed with no school reads it; a scorer and a coach do not",
     resultsReader([A("competitionadmin")]) && isQueueReader([A("competitionadmin")])
     && !resultsReader([A("scorer", "s1")]) && !resultsReader([A("coach", "s1")]) && resultsReader([A("principal", "s1")]));
}

group("The umpire confirms, the director acknowledges (Kameel, 2 Dec 2026; db/182)");
{
  const NOW = Date.parse("2026-10-14T08:00:00Z");
  const ump = st({ state: "provisional", confirmedAs: "umpire", umpireConfirmedAt: AT });
  ok("the umpire's confirmation: Provisional, by the umpire, awaiting the director of sport",
     ump?.kind === "provisional" && ump.why === "confirmed by the umpire, 20:15, 11 Oct · awaiting the director of sport", JSON.stringify(ump));
  ok("...the organiser for a competition", /awaiting the organiser$/.test(officialWords({ staff: true, state: "provisional", umpireConfirmedAt: AT }, {}, LATER, { competition: true })?.why ?? ""));
  ok("...and what else the umpire is, to staff", /confirmed by the umpire \(also coach of Westville Boys' High U15A\)/.test(
     st({ state: "provisional", umpireConfirmedAt: AT, umpireAlso: "also coach of Westville Boys' High U15A" })?.why ?? ""));
  ok("acknowledged: Official result, by the umpire, acknowledged when",
     st({ state: "official", confirmedAs: "umpire", confirmedAt: AT, acknowledgedAt: AT })?.why === "confirmed by the umpire, acknowledged 20:15, 11 Oct");
  const pend = st({ state: "pending", umpireConfirmedAt: AT });
  ok("48 hours on: Pending, awaiting the director's confirmation (staff)", pend?.kind === "pending"
     && pend.why === "confirmed by the umpire, 20:15, 11 Oct · awaiting the director's confirmation", JSON.stringify(pend));
  ok("...with no umpire: Pending, awaiting the director's confirmation", st({ state: "pending" })?.why === "awaiting the director's confirmation");
  ok("a family never reads Pending, nor the umpire (the server gives them neither)",
     fam({ state: "provisional" })?.kind === "provisional" && !/umpire|director/.test(JSON.stringify(fam({ state: "provisional" }))));
  ok("the umpire is a role word", ROLE_WORDS.umpire === "the umpire");
  const r = resultRows({ now: NOW, rows: [
    { matchId: "m1", startsAt: "2026-10-11T08:00:00Z", home: "Hilton College U15A", away: "Westville Boys' High U15A", competitionId: null,
      kind: "acknowledge", umpireConfirmedAt: AT, umpireAlso: "also coach of Westville Boys' High U15A", pendingSince: "2026-10-13T16:00:00Z" },
    { matchId: "m2", startsAt: "2026-10-12T08:00:00Z", home: "Hilton College U15B", away: "Westville Boys' High U15B", competitionId: null, kind: "confirm" },
  ] });
  ok("the director's row: Pending first, to acknowledge or query, by the umpire and what else he is",
     r.rows[0].fact === "Pending · Result to acknowledge · Hilton College U15A v Westville Boys' High U15A · confirmed by the umpire (also coach of Westville Boys' High U15A)"
     && r.rows[0].action?.label === "Acknowledge or query" && r.rows[0].deadline?.due === true, JSON.stringify(r.rows[0]));
  ok("...a result within its 48 hours is not pending", r.rows[1].fact === "Result to confirm · Hilton College U15B v Westville Boys' High U15B" && r.rows[1].deadline === null);
}

group("The red-team's calls (Kameel, 3 Dec 2026, \"All as recommended\"; db/182)");
{
  // F4: where a blocker stands the words say it, never Pending.
  const held = st({ state: "pending", blockedBy: "innings_unsealed" });
  ok("F4: a blocker's words, not Pending", held?.kind === "provisional" && held.why === "the scorer has not closed an innings yet", JSON.stringify(held));
  const umpHeld = st({ state: "provisional", umpireConfirmedAt: AT, blockedBy: "amendment_pending" });
  ok("F4: the umpire's confirmation with a correction awaiting approval says so",
     umpHeld?.why === "confirmed by the umpire, 20:15, 11 Oct · a correction is awaiting approval", JSON.stringify(umpHeld));
  // F7: a director who coaches a side confirms; staff read what else he is.
  ok("F7: the director's own confirmation carries his coach line",
     /^confirmed by .+ \(also coach of Hilton College 1st XI\), 20:15, 11 Oct$/.test(
       st({ state: "official", confirmedAs: "home_school", confirmedAt: AT, umpireAlso: "also coach of Hilton College 1st XI" })?.why ?? ""),
     JSON.stringify(st({ state: "official", confirmedAs: "home_school", confirmedAt: AT, umpireAlso: "also coach of Hilton College 1st XI" })));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
