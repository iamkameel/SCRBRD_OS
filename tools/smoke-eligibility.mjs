#!/usr/bin/env node
/**
 * A fifteen-year-old cannot be selected for a U13 match.
 *
 * "U13" means thirteen AND UNDER. Getting it wrong is a safeguarding failure
 * before it is a competitive one — it is a fifteen-year-old bowling at
 * thirteen-year-olds — and it is the kind of thing a school is answerable for.
 *
 * Enforced by a trigger rather than by a selection screen, because there are
 * already three ways a squad row gets written and "remember to check the age"
 * survives exactly as long as the person who knew about it. This walk drives
 * the real database and checks the boundaries, which are where an age rule
 * actually goes wrong.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-eligibility.mjs
 */
import pg from "pg";
import { ageGroupOf, isEligible, cutoffFor } from "@scrbrd/policy/teams";
import { ownerUrl } from "./db-url.mjs";

const DB = ownerUrl();
const HIL = "11111111-1111-1111-1111-111111111111";

let pass = 0, fail = 0;
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };
const group = (t) => console.log("\n" + t);

const pool = new pg.Pool({ connectionString: DB });
const q = async (t, p) => (await pool.query(t, p)).rows;

/** Try to select a player of this birth date into a team; did it stick? */
async function select(born, team, matchYear = 2026, matchMonth = 6) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    // A null birthday is the whole point of one case below — "an unknown age is
    // not a pass" — and db/11 now refuses to write one. Dropped inside this
    // transaction, which always rolls back, so the constraint is never actually
    // gone: it models the legacy row db/11's NOT VALID deliberately leaves
    // behind, which is the row the eligibility check has to keep refusing.
    await c.query("alter table player drop constraint if exists player_born_required");
    const [m] = (await c.query(
      `insert into match (school_id, team_code, opponent, starts_at, format, overs, status)
       values ($1,$2,'Michaelhouse', make_date($3,$4,1), 'T20', 20, 'scheduled') returning id`,
      [HIL, team, matchYear, matchMonth])).rows;
    const [p] = (await c.query(
      `insert into player (school_id, team_code, full_name, born)
       values ($1,$2,'Test Player',$3::date) returning id`,
      [HIL, team, born])).rows;
    // A verified, consented guardian link, because a squad row is also refused
    // for a child who has none. That rule is the subject of smoke-guardian;
    // here it is scaffolding, and it has to be real scaffolding — the first run
    // of this walk after the registration trigger landed failed eleven
    // assertions, every one of them because a synthetic child had no parent.
    const [g] = (await c.query(
      `insert into role_assignment (person_id, role, school_id)
       values ('88888888-0000-0000-0000-000000000005','guardian',$1) returning id`,
      [HIL])).rows;
    await c.query(
      `insert into assignment_subject
         (assignment_id, player_id, relationship, verification_state, verified_by,
          verified_at, consent_state, consent_version, consent_at)
       values ($1,$2,'parent','verified','88888888-0000-0000-0000-000000000007',
               now(),'granted','popia-2026-01',now())`,
      [g.id, p.id]);
    await c.query(`insert into match_squad (match_id, player_id, side) values ($1,$2,'home')`,
                  [m.id, p.id]);
    await c.query("rollback");
    return { accepted: true, error: null };
  } catch (e) {
    await c.query("rollback").catch(() => {});
    return { accepted: false, error: e.message };
  } finally { c.release(); }
}

try {
  group("The case this exists to prevent");
  const tooOld = await select("2011-03-14", "U13A");
  ok("a fourteen-year-old is refused a U13 match", tooOld.accepted === false);
  ok("...and the message names the player, the age and the limit",
     /is 14 on 1 January and cannot play U13A: the limit is 13/.test(tooOld.error ?? ""));

  // The rule starts with the 2027 season (db/240): a sheet before it is judged,
  // and refused, as it was.
  group("From 2027, under 14 is not yet 14 when the year began");
  {
    const B = "2012-06-14";   // 14 on 1 January 2027: U15 all that year
    const on = async (/** @type {string} */ team, /** @type {number} */ month) => (await select(B, team, 2027, month));
    const t1 = await on("U14A", 2), t4 = await on("U14A", 10);
    ok("Term 1 of 2027: refused for U14, in the design's words", / was 14 on 31 December 2026, so he is U15 and cannot play U14A$/.test(t1.error ?? ""), t1.error);
    ok("Term 4, after his birthday: the same answer", t4.accepted === false && t4.error === t1.error, t4.error);
    ok("U15 takes him in both", (await on("U15A", 2)).accepted === true && (await on("U15A", 10)).accepted === true);
    ok("in 2026 he played U14, and U13 all that year", (await select(B, "U14A", 2026, 10)).accepted === true && (await select("2012-03-15", "U13A", 2026, 10)).accepted === true);
    ok("born on 1 January 2012 he is U15 with his year, in the same words: his birthday is not in them", / was 14 on 31 December 2026, so he is U15 and cannot play U14A$/.test((await select("2012-01-01", "U14A", 2027, 2)).error ?? "")
      && (await select("2012-01-01", "U15A", 2027, 2)).accepted === true);
    ok("born on 29 February, the same as the boy born the next day", (await select("2012-02-29", "U15A", 2027, 2)).accepted === true && (await select("2012-02-29", "U14A", 2027, 2)).accepted === false);
  }

  // ── A level this fixture cannot speak for ────────────────────
  //
  // The team-code CHECK admits U17–U19, because one constraint cannot know
  // whether a row belongs to a school or a province. So a representative
  // fixture is insertable today — and representative cricket runs the southern
  // summer, a 2025/26 season straddling 1 January, whose cut-off is the January
  // in its SECOND year. The trigger's calendar is the school one.
  //
  // Answering anyway would compute every player a year young from September to
  // December. It refuses instead, which is the difference between a check that
  // is right and a check that is merely quiet.
  group("A band the school calendar cannot speak for");
  {
    const rep = await select("2007-05-01", "U19A", 2026);
    ok("a U19 fixture is refused, not answered", rep.accepted === false);
    ok("...and says the level is what is missing, not the age",
       /does not say what level it is/.test(rep.error ?? ""));
    // The bands a school does field are unaffected.
    ok("U16 still answers normally", (await select("2011-05-01", "U16A", 2027)).accepted === true);
  }

  group("The boundaries, which is where an age rule goes wrong");
  // Age is measured at 1 JANUARY of the season, not on match day: otherwise a
  // side is legal in February and illegal in April, and a player changes age
  // group mid-season.
  ok("exactly 13 on the cut-off is eligible for U13",
     (await select("2013-01-01", "U13A")).accepted === true);
  ok("a birthday one day AFTER the cut-off is still eligible",
     (await select("2013-01-02", "U13A")).accepted === true);
  // Born 31 December 2012: they turned 13 on 31 Dec 2025, so they are 13 on the
  // cut-off and eligible. The first draft of this assertion expected a refusal
  // and was simply wrong about the arithmetic.
  ok("a birthday the day before the cut-off leaves them 13, so eligible",
     (await select("2012-12-31", "U13A")).accepted === true);
  // A year earlier: 14 on the cut-off, and refused.
  ok("...and a year earlier they are 14, so refused",
     (await select("2011-12-31", "U13A")).accepted === false);

  // The whole point of the 1 January rule. Both of these boys turn 14 during
  // the 2026 season and both stay eligible for the side they started it in —
  // otherwise a squad is legal in February and illegal in April.
  //
  // The first draft asserted a REFUSAL here while the assertion's own name said
  // "does not make a player ineligible". The name was right.
  ok("turning 14 in March does not make a U13 player ineligible mid-season",
     (await select("2012-03-14", "U13A")).accepted === true);
  ok("...nor turning 14 in June", (await select("2012-06-14", "U13A")).accepted === true);

  group("Playing up is normal; playing down is not");
  ok("a twelve-year-old may play U15", (await select("2013-06-01", "U15A")).accepted === true);
  ok("a sixteen-year-old may not play U15", (await select("2009-06-01", "U15A")).accepted === false);
  ok("an open side has no age limit at all", (await select("2007-06-01", "1XI")).accepted === true);
  ok("...and a young player may be picked for it",
     (await select("2013-06-01", "1XI")).accepted === true);

  // db/177: the trigger built his birthday in the match's year with
  // make_date(), which raised for 29 February in a year without one.
  group("Born on 29 February, in a year without one and in a leap year");
  ok("13 on 1 January 2026, he may play U13", (await select("2012-02-29", "U13A", 2026)).accepted === true);
  {
    const old = await select("2012-02-29", "U15A", 2028);
    ok("15 on 1 January 2028, he is U16 and may not play U15",
       old.accepted === false && /was 15 on 31 December 2027, so he is U16 and cannot play U15A/.test(old.error ?? ""));
  }

  group("An unknown age is not a pass");
  const noDob = await select(null, "U13A");
  ok("a player with no date of birth cannot be selected", noDob.accepted === false);
  ok("...and is told why, rather than silently allowed",
     /no date of birth on record/.test(noDob.error ?? ""));

  group("The client agrees with the database");
  // Two implementations of one age rule, which is one more than anybody wants
  // and unavoidable: the selection screen has to grey out an ineligible player
  // before the write, and the database has to refuse it regardless.
  for (const [born, team] of [
    ["2012-01-01", "U14A"], ["2012-01-02", "U14A"], ["2012-12-31", "U14A"], ["2013-01-01", "U14A"], ["2013-01-02", "U13A"],
    ["2014-01-02", "U13A"], ["2010-06-01", "U16A"], ["2011-06-01", "U16A"], ["2007-06-01", "1XI"], ["2012-02-29", "U14A"], ["2012-02-29", "U15A"],
  ]) {
    const client = isEligible(ageGroupOf(born, "2027-06-01"), team);
    const db = (await select(born, team, 2027)).accepted;
    ok(`${born} for ${team} in 2027: client says ${client}, database says ${db}`, client === db);
  }
  ok("the cut-off is 1 January", cutoffFor(2026).toISOString().startsWith("2026-01-01"));
} catch (e) {
  ok(`the eligibility walk threw: ${e.message?.slice(0, 160)}`, false);
} finally {
  await pool.end().catch(() => {});
}

console.log(`\n${"─".repeat(52)}\nELIGIBILITY SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
