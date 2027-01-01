#!/usr/bin/env node
/**
 * NOTIFICATIONS.md D1, D2, D5: the lists in packages/policy/src/notifications.mjs
 * are the lists db/89_notification_contract.sql CHECKs (as the last migration
 * to write each re-wrote it: db/116 for the kinds and the lives), and the per-kind
 * contract (how long a notice lives, which word retracts it) is the one the
 * migration's functions enforce. Read from the file, so a kind added to one
 * and not the other fails here before a database is involved.
 *
 * Falsified by: adding a kind to KINDS alone (the kinds group fails), taking
 * `news` out of SUBJECT_KINDS (the subjects group fails), changing a kind's
 * `lives` (the life group names it), and moving `superseded` to recognition
 * (the retraction group names it). The parsers' own ability to fail is
 * asserted at the end against a migration text edited to disagree.
 *
 *   node packages/policy/test/notifications.test.mjs
 */
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { KINDS, FEED_KINDS, SUBJECT_KINDS, RETRACTION_KINDS, CONTRACT, NOTICE_URGENCY, RESULT_NOTICES, isTiered,
         MUTABLE_KINDS, PER_CHILD_KINDS, QUIET_HOURS } from "../src/notifications.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const DB = process.env.SCRBRD_DB_DIR ?? join(ROOT, "db");
const SQL = readFileSync(join(DB, "89_notification_contract.sql"), "utf8");
// A later migration may write a list again (db/116 added `compromise` to the
// kinds and its life): what runs is the LAST file, in migration order, that
// writes it. The migrations, by number (98 and 99 are not migrations).
const MIGRATIONS = readdirSync(DB).filter((f) => /^\d{2,3}_.*\.sql$/.test(f) && !/^9[89]_/.test(f))
  .sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
/** The text of the last migration that contains `marker`, and its name. */
const latest = (/** @type {string} */ marker) => {
  for (const f of [...MIGRATIONS].reverse()) {
    const text = readFileSync(join(DB, f), "utf8");
    if (text.includes(marker)) return { file: f, text };
  }
  return { file: "(none)", text: "" };
};
const KIND_SQL = latest("ADD CONSTRAINT notification_kind_known");
const LIFE_SQL = latest("CREATE OR REPLACE FUNCTION notification_life");
const RETRACT_SQL = latest("CREATE OR REPLACE FUNCTION notification_retract(");
const SUBJECT_SQL = latest("ADD CONSTRAINT notification_subject_kind_known");
const PREF_SQL = latest("CONSTRAINT notification_pref_mutable_kind");

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, d = "") => {
  console.log(`${c ? "✓" : "✗"} ${n}${c || !d ? "" : `\n    ${d}`}`);
  if (c) pass++; else fail++;
};
const group = (/** @type {string} */ t) => console.log("\n" + t);
const same = (/** @type {readonly string[]} */ a, /** @type {readonly string[]} */ b) =>
  JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/** The quoted list inside `CHECK (<column> IN (...))` for a named constraint. */
const checkList = (/** @type {string} */ sql, /** @type {string} */ name, /** @type {string} */ column) => {
  const m = sql.match(new RegExp(`ADD CONSTRAINT ${name}\\s+CHECK \\(${column} IN \\(([^)]*)\\)\\)`));
  return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null;
};
/** notification_life()'s CASE: kind → the interval it adds, or the expression. */
const lifeArms = (/** @type {string} */ sql) => {
  const body = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION notification_life"), sql.indexOf("REVOKE ALL ON FUNCTION notification_life"));
  /** @type {Record<string, string>} */
  const out = {};
  for (const m of body.matchAll(/WHEN '([a-z]+)'\s+THEN (.*)/g)) out[m[1]] = m[2].trim();
  return out;
};
/** The kinds notification_retract() allows for a word, from its refusals. */
const retractRules = (/** @type {string} */ sql) => {
  const body = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION notification_retract("), sql.indexOf("REVOKE ALL ON FUNCTION notification_retract("));
  const correction = body.match(/p_kind = 'correction' AND n\.kind NOT IN \(([^)]*)\)/)?.[1];
  // One kind (db/89: `<> 'fixture'`) or a list (db/201: `NOT IN ('fixture', 'availability')`).
  const superseded = body.match(/p_kind = 'superseded' AND n\.kind (?:<> '([a-z]+)'|NOT IN \(([^)]*)\))/);
  const withdrawn = body.match(/IF n\.kind <> '([a-z]+)' THEN\s+RAISE EXCEPTION 'only a notice a person wrote is withdrawn/)?.[1];
  const never = body.match(/IF n\.kind = '([a-z]+)' THEN\s+RAISE EXCEPTION 'a safeguarding notice is never retracted/)?.[1];
  return {
    correction: correction ? [...correction.matchAll(/'([^']+)'/g)].map((x) => x[1]) : null,
    superseded: superseded ? (superseded[1] ? [superseded[1]] : [...superseded[2].matchAll(/'([^']+)'/g)].map((x) => x[1])) : null,
    withdrawn: withdrawn ? [withdrawn] : null,
    never,
  };
};

// ═══════════════════════════════════════════════════════════════════
group("D1 — the kinds: one list, here and in the CHECK");
// ═══════════════════════════════════════════════════════════════════
const kinds = checkList(KIND_SQL.text, "notification_kind_known", "kind");
ok(`the last migration to write notification_kind_known (${KIND_SQL.file}) carries it`, Array.isArray(kinds));
ok("...and it is KINDS exactly", kinds && same(kinds, KINDS), `${kinds} vs ${KINDS}`);
ok("ten kinds, with notice and compromise among them",
   KINDS.length === 10 && KINDS.includes("notice") && KINDS.includes("compromise"));
ok("db/89's own list was the first nine, so no stored row fails the wider one",
   (checkList(SQL, "notification_kind_known", "kind") ?? []).every((k) => KINDS.includes(k)));
// The count of rows outside it names the same list (the DO block repeats them).
const kindBlock = KIND_SQL.text.slice(KIND_SQL.text.indexOf("DO $kind$"), KIND_SQL.text.indexOf("END $kind$"));
const notIn = kindBlock.match(/WHERE kind NOT IN \(([^)]*)\)/)?.[1];
ok("...and the paste's count of rows outside it reads the same list",
   !!notIn && same([...notIn.matchAll(/'([^']+)'/g)].map((x) => x[1]), KINDS));

// ═══════════════════════════════════════════════════════════════════
group("D5 — the subjects: welfare and news joined the list");
// ═══════════════════════════════════════════════════════════════════
const subjects = checkList(SUBJECT_SQL.text, "notification_subject_kind_known", "subject_kind");
ok("db/89 carries notification_subject_kind_known", Array.isArray(subjects));
ok("...and it is SUBJECT_KINDS exactly", subjects && same(subjects, SUBJECT_KINDS), `${subjects} vs ${SUBJECT_KINDS}`);
ok("welfare and news are subjects", SUBJECT_KINDS.includes("welfare") && SUBJECT_KINDS.includes("news"));
// db/08's nine are all still there: the CHECK only grows, so no stored row fails it.
const db08 = readFileSync(join(DB, "08_schema_programme.sql"), "utf8");
const old = db08.match(/subject_kind text CHECK \(subject_kind IN \(([^)]*)\)\)/)?.[1];
ok("every subject db/08 allowed is still allowed",
   !!old && [...old.matchAll(/'([^']+)'/g)].every((x) => SUBJECT_KINDS.includes(x[1])));

// ═══════════════════════════════════════════════════════════════════
group("D18 — the retraction words");
// ═══════════════════════════════════════════════════════════════════
const words = checkList(SQL, "notification_retraction_kind", "retraction_kind");
ok("db/89's CHECK names the three words, as RETRACTION_KINDS", words && same(words, RETRACTION_KINDS));
const rules = retractRules(RETRACT_SQL.text);
const byWord = (/** @type {string} */ w) => Object.keys(CONTRACT).filter((k) => CONTRACT[k].retract.includes(w));
ok("a correction is for recognition and welfare, in both places",
   same(rules.correction ?? [], byWord("correction")), `${rules.correction} vs ${byWord("correction")}`);
ok("superseded is for a fixture or an availability notice, in both places", same(rules.superseded ?? [], byWord("superseded")),
   `${rules.superseded} vs ${byWord("superseded")}`);
ok("withdrawn is for a person's notice, in both places", same(rules.withdrawn ?? [], byWord("withdrawn")));
ok("a safeguarding notice is never retracted, in both places",
   rules.never === "safeguarding" && CONTRACT.safeguarding.retract.length === 0);

// ═══════════════════════════════════════════════════════════════════
group("D2 — how long each kind lives");
// ═══════════════════════════════════════════════════════════════════
ok("CONTRACT has exactly the ten kinds", same(Object.keys(CONTRACT), KINDS));
const arms = lifeArms(LIFE_SQL.text);
for (const [kind, { lives }] of Object.entries(CONTRACT)) {
  const arm = arms[kind] ?? "";
  const want = typeof lives === "number"
    ? new RegExp(`^p_from \\+ interval '${lives} days'$`)
    : { start: /^coalesce\(fx\.starts_at, /, "start+7": /^coalesce\(fx\.starts_at \+ interval '7 days', /,
        "meet+1": /^coalesce\(greatest\(lf\.meet_at, fx\.starts_at\) \+ interval '1 day', / }[lives];
  ok(`${kind} lives ${lives}${typeof lives === "number" ? " days" : ""}`, !!want && want.test(arm), arm);
}

// ═══════════════════════════════════════════════════════════════════
group("D4, D17 — the shape of a person's notice; what is tiered");
// ═══════════════════════════════════════════════════════════════════
ok("a person's notice is low or medium", same(NOTICE_URGENCY, ["low", "medium"]));
ok("the trigger refuses high for a notice", /IF NEW\.urgency = 'high' THEN/.test(SQL));
ok("news.read is not tiered; anything else is",
   !isTiered({ required_capability: "news.read" }) && isTiered({ required_capability: "medical.nature.read" })
   && isTiered({ tiered: true }) && !isTiered({ tiered: false, required_capability: "x" }));
ok("the view holds a tiered row's body back",
   /CASE WHEN n\.required_capability = 'news\.read' THEN n\.body END AS body/.test(SQL));

// ═══════════════════════════════════════════════════════════════════
group("OFFICIAL_RESULT: the fixture kind's words for a result (db/114)");
// ═══════════════════════════════════════════════════════════════════
{
  const R = readFileSync(join(DB, "114_official_result.sql"), "utf8");
  const body = R.slice(R.indexOf("CREATE OR REPLACE FUNCTION result_official_notices"),
                       R.indexOf("REVOKE ALL ON FUNCTION result_official_notices"));
  ok("the result notices are a fixture kind's, retracted superseded as D2 says", body.length > 0
     && /'fixture', v_urg/.test(body) && CONTRACT.fixture.retract.includes("superseded")
     && /notification_retract\(v, 'superseded', false\)/.test(R));
  for (const [what, w] of Object.entries(RESULT_NOTICES)) {
    ok(`${what}: "${w.title}…" at ${w.urgency}, in db/114's words`,
       body.includes(`'${w.title}'`) && body.includes(w.says) && (!("ends" in w) || body.includes(String(w.ends)))
       && new RegExp(`v_urg := '${w.urgency}'`).test(body));
  }
  ok("...to each side's team scope under fixture.read, naming no child",
     /'team', 'fixture', v_urg, v_title, v_body, 'fixture\.read'/.test(body) && !/subject_person_id/.test(body));
}


// ═══════════════════════════════════════════════════════════════════
group("D20, D21 — what may be muted, per kind and per child (db/120)");
// ═══════════════════════════════════════════════════════════════════
/** A named table CHECK's quoted list, as written inside CREATE TABLE. */
const prefList = (/** @type {string} */ sql, /** @type {string} */ name) => {
  const m = sql.match(new RegExp(`CONSTRAINT ${name} CHECK \\([^']*IN \\(([^)]*)\\)\\)`));
  return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : null;
};
const mutable = prefList(PREF_SQL.text, "notification_pref_mutable_kind");
const perChild = prefList(PREF_SQL.text, "notification_pref_child_kind");
ok(`the last migration to write the preference CHECKs (${PREF_SQL.file}) carries both`, Array.isArray(mutable) && Array.isArray(perChild));
ok("...the kinds a row may name are MUTABLE_KINDS exactly", mutable && same(mutable, MUTABLE_KINDS), `${mutable} vs ${MUTABLE_KINDS}`);
ok("...the kinds a row about one child may name are PER_CHILD_KINDS exactly", perChild && same(perChild, PER_CHILD_KINDS), `${perChild} vs ${PER_CHILD_KINDS}`);
ok("safeguarding, welfare and system can never have a row (D20)",
   ["safeguarding", "welfare", "system"].every((k) => KINDS.includes(k) && !MUTABLE_KINDS.includes(k)));
ok("every mutable kind is a kind, and every per-child kind is mutable",
   MUTABLE_KINDS.every((k) => KINDS.includes(k)) && PER_CHILD_KINDS.every((k) => MUTABLE_KINDS.includes(k)));
ok("a person's notice and a fixture notice are never about one child, so never per child",
   !PER_CHILD_KINDS.includes("notice") && !PER_CHILD_KINDS.includes("fixture"));
ok("quiet hours are 21:00 to 06:00 on the Johannesburg clock (D21)",
   QUIET_HOURS.from === 21 && QUIET_HOURS.to === 6 && QUIET_HOURS.timeZone === "Africa/Johannesburg");
{
  const wider = PREF_SQL.text.replace("CHECK (kind IN ('notice',", "CHECK (kind IN ('welfare', 'notice',");
  ok("a locked kind let into the migration's CHECK is seen",
     wider !== PREF_SQL.text && !same(prefList(wider, "notification_pref_mutable_kind") ?? [], MUTABLE_KINDS));
}

// ═══════════════════════════════════════════════════════════════════
group("The checks can fail");
// ═══════════════════════════════════════════════════════════════════
const wrong = KIND_SQL.text.replace("'notice', 'compromise')) NOT VALID", "'notice', 'compromise', 'gossip')) NOT VALID");
ok("an eleventh kind in the migration is seen", wrong !== KIND_SQL.text && !same(checkList(wrong, "notification_kind_known", "kind") ?? [], KINDS));
const wrongLife = LIFE_SQL.text.replace("WHEN 'recognition'  THEN p_from + interval '180 days'", "WHEN 'recognition'  THEN p_from + interval '18 days'");
ok("a changed life is seen", wrongLife !== LIFE_SQL.text && lifeArms(wrongLife).recognition !== arms.recognition);
const wrongRetract = RETRACT_SQL.text.replace("n.kind NOT IN ('recognition', 'welfare')", "n.kind NOT IN ('recognition', 'welfare', 'injury')");
ok("a wider correction is seen", wrongRetract !== RETRACT_SQL.text && !same(retractRules(wrongRetract).correction ?? [], byWord("correction")));
group("── The newsfeed's closed list (NEWSFEED.md §3.3) ──");
ok("three kinds, each a kind", same(FEED_KINDS, ["fixture", "recognition", "notice"]) && FEED_KINDS.every((k) => KINDS.includes(k)));
ok("none of health, a concern, an account, or an answer asked of somebody", !["injury", "welfare", "safeguarding", "compromise", "system", "availability", "lift"].some((k) => FEED_KINDS.includes(k)));
// The latest file is the one read: an older text that disagrees is not.
ok("the kinds are read from db/116, which wrote them last", KIND_SQL.file === "116_readers_privacy.sql");

console.log("\n" + "─".repeat(52));
console.log(`NOTIFICATIONS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
