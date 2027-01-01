#!/usr/bin/env node
/**
 * SCRBRD-083. What a signed-out page may show about a pupil, proved without a
 * database: docs/policy/PUBLIC_DATA.md, §6 step 1.
 *
 * Four things are held here, and the second is the one that makes the rule
 * stick rather than merely exist:
 *
 *   §2  every surface the document decides is decided here, and nothing else;
 *   §3  every column tables.mjs masks on a table about a pupil is on the
 *       never-public list, or on the allow-list with the surface that permits
 *       it — so a column masked tomorrow fails this suite until somebody
 *       places it — and every entry on either list is a real column in db/;
 *   §1.4 the "D Erasmus" formatter, on South African names;
 *   §4  the name rule, branch by branch, including the two that are easy to
 *       get subtly wrong: a withdrawal reaching old scorecards (C3) and a boy
 *       turning eighteen (C6).
 *
 * Falsified by: dropping `player.hometown` from NEVER_PUBLIC (the coverage
 * group names it); dropping `public_name_consent.giver_link_id`, or the whole
 * of `player_never_public` (the db/47 group names them); misspelling an
 * entry (the schema group names it); letting
 * a never-public boy through publicName() (the C5 group fails); and judging
 * consent on the match day instead of the serving day (the C3 group fails).
 * The checker's own ability to fail is also asserted below, against lists
 * built to be wrong, so a coverage check that loops over nothing cannot pass.
 *
 *   node packages/policy/test/public.test.mjs
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  DECISIONS, SURFACES, surface, ROBOTS,
  NEVER_PUBLIC_RULES, NEVER_PUBLIC, PUBLIC_DESPITE_MASK, neverPublicRule, assertPublicSelect,
  POSITION_LABELS, publicName, initialAndSurname, STREAM_CAPTION, initialAndDots, NAME_DOTS,
} from "../src/public.mjs";
import { READ_QUERIES } from "../../../services/api/read/read-api.mjs";
import { TABLES, maskedColumns } from "../src/tables.mjs";
import { migrationFiles, migrationNumber } from "../../../services/api/migration-names.mjs";
/** @import { NameFacts, NameConsent } from "../src/public.mjs" */
/** @import { TableDef } from "../src/tables.mjs" */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
// SCRBRD_DB_DIR, as in invariants.test.mjs: the migrations are frozen, so a
// falsification against the schema runs on a scratch copy.
const DB = process.env.SCRBRD_DB_DIR ?? join(ROOT, "db");

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, d = "") => {
  console.log(`${c ? "✓" : "✗"} ${n}${c || !d ? "" : `\n    ${d}`}`);
  if (c) pass++; else fail++;
};
const group = (/** @type {string} */ t) => console.log("\n" + t);
/** @param {() => unknown} f */
const throws = (f) => { try { f(); return false; } catch { return true; } };

const DOC = readFileSync(join(ROOT, "docs", "policy", "PUBLIC_DATA.md"), "utf8");

// ═══════════════════════════════════════════════════════════════════
group("§2 — every surface the document decides, and nothing it does not");
// ═══════════════════════════════════════════════════════════════════
{
  const inDoc = [...DOC.matchAll(/^\| ([LAD]\d) \|/gm)].map((m) => m[1]);
  const inCode = Object.keys(SURFACES);
  ok(`the document's table decides ${inDoc.length} surfaces`, inDoc.length === 19, inDoc.join(" "));
  ok("every one of them is decided here",
     inDoc.every((id) => inCode.includes(id)), inDoc.filter((id) => !inCode.includes(id)).join(" "));
  ok("and nothing here that the document did not decide",
     inCode.every((id) => inDoc.includes(id)), inCode.filter((id) => !inDoc.includes(id)).join(" "));

  const all = Object.values(SURFACES);
  ok("each surface knows its own id", Object.entries(SURFACES).every(([k, s]) => s.id === k));
  ok("each decision is one of the five", all.every((s) => DECISIONS.includes(s.decision)));
  ok("`public` is the decision, not a second opinion",
     all.every((s) => s.public === ["public", "name_rule", "team_level"].includes(s.decision)));
  ok("each carries the document's words", all.every((s) => s.what.length > 5 && s.rule.length > 4));
  ok("the table is frozen, surface by surface",
     Object.isFrozen(SURFACES) && all.every((s) => Object.isFrozen(s) && Object.isFrozen(s.needs)));

  const d = (/** @type {string} */ id) => surface(id).decision;
  ok("A3 leaderboards: not public", d("A3") === "signed_in" && surface("A3").public === false);
  ok("A4 a page per player: never", d("A4") === "never" && !surface("A4").public);
  ok("A7 team sheets before the match: not public", d("A7") === "signed_in");
  ok("A8 photographs: never", d("A8") === "never");
  ok("D4 news naming pupils: signed in", d("D4") === "signed_in");
  ok("D1 search engines: never", d("D1") === "never");
  ok("L6 a typed name: never", d("L6") === "never");
  ok("L7 shot maps and wagon wheels: team level", d("L7") === "team_level" && surface("L7").public);
  ok("L2, L4, L5, A2, A5 and A6 name pupils only by the name rule",
     ["L2", "L4", "L5", "A2", "A5", "A6"].every((id) => d(id) === "name_rule"));
  // db/149, Kameel 11 Nov 2026 (PUBLIC_BY_TERMS Q1(e)): role words for every child.
  ok("D2 the stream overlay names no child: role words until a stream consent",
     d("D2") === "team_level" && surface("D2").public && /no child is named/i.test(surface("D2").rule));
  ok("L1, L3, A1 and D3 are public", ["L1", "L3", "A1", "D3"].every((id) => d(id) === "public"));
  ok("off until switched on: L1 and A1 need publishing (§1.1)",
     surface("L1").needs.includes("published") && surface("A1").needs.includes("published"));
  ok("A5: only an honour marked public", surface("A5").needs.includes("honour.is_public"));
  ok("public pages ask not to be indexed (D1)", ROBOTS === "noindex");

  ok("an undecided id is refused, not answered", throws(() => surface("Z9")));
  ok("...and so is a near miss", throws(() => surface("a3")));
  ok("...and a prototype key", throws(() => surface("constructor")));
}

// ═══════════════════════════════════════════════════════════════════
//  The schema, read from db/ — the source of truth for "does this exist".
//
//  tables.mjs names only the columns it masks, and not every table (the
//  disciplinary record's policies are hand-written in db/25), so an existence
//  check against it alone could not see most of the never-public list. This
//  reads CREATE TABLE and ALTER TABLE ... ADD/DROP/RENAME COLUMN across the
//  migrations in the order the migrator runs them.
// ═══════════════════════════════════════════════════════════════════

/** Comments out, strings kept: `--` and block comments can hold "CREATE TABLE x (" in prose. @param {string} sql */
function stripComments(sql) {
  let out = "", i = 0;
  while (i < sql.length) {
    const c = sql[i], n = sql[i + 1];
    if (c === "'") {
      const end = sql.indexOf("'", i + 1);
      const stop = end < 0 ? sql.length : end + 1;
      out += sql.slice(i, stop); i = stop;              // '' re-enters here, harmlessly
    } else if (c === "-" && n === "-") {
      const end = sql.indexOf("\n", i); i = end < 0 ? sql.length : end;
    } else if (c === "/" && n === "*") {
      const end = sql.indexOf("*/", i + 2); i = end < 0 ? sql.length : end + 2;
    } else { out += c; i++; }
  }
  return out;
}

/** The text inside the parenthesis that opens at `open`. @param {string} sql @param {number} open */
function inside(sql, open) {
  let depth = 0;
  for (let i = open; i < sql.length; i++) {
    if (sql[i] === "'") { i = sql.indexOf("'", i + 1); if (i < 0) break; continue; }
    if (sql[i] === "(") depth++;
    else if (sql[i] === ")" && --depth === 0) return sql.slice(open + 1, i);
  }
  return "";
}

/** Column names in a CREATE TABLE body, constraints skipped. @param {string} body */
function columnsOf(body) {
  /** @type {string[]} */
  const parts = [];
  let depth = 0, from = 0;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "'") { i = body.indexOf("'", i + 1); if (i < 0) break; continue; }
    if (body[i] === "(") depth++;
    else if (body[i] === ")") depth--;
    else if (body[i] === "," && depth === 0) { parts.push(body.slice(from, i)); from = i + 1; }
  }
  parts.push(body.slice(from));
  return parts.map((p) => p.trim().match(/^("[^"]+"|\w+)/)?.[1] ?? "")
    .filter((w) => w && !/^(constraint|primary|unique|check|foreign|exclude|like)$/i.test(w))
    .map((w) => (w.startsWith('"') ? w.slice(1, -1) : w.toLowerCase()));
}

/** @param {string} dir @returns {Map<string, Set<string>>} */
function readSchema(dir) {
  /** @type {Map<string, Set<string>>} */
  const tables = new Map();
  const files = migrationFiles(dir);
  const re = new RegExp(String.raw`\bCREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?(\w+)\s*\(`
    + String.raw`|\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?(\w+)\s([^;]*);`
    + String.raw`|\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:public\.)?(\w+)`, "gi");
  for (const f of files) {
    const sql = stripComments(readFileSync(join(dir, f), "utf8"));
    for (const m of sql.matchAll(re)) {
      const at = m.index ?? 0;
      if (m[1]) { tables.set(m[1].toLowerCase(), new Set(columnsOf(inside(sql, at + m[0].length - 1)))); continue; }
      if (m[4]) { tables.delete(m[4].toLowerCase()); continue; }
      const t = m[2].toLowerCase(), stmt = m[3];
      const cols = tables.get(t) ?? new Set();
      for (const a of stmt.matchAll(/\bADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?"?(\w+)"?/gi)) cols.add(a[1].toLowerCase());
      for (const a of stmt.matchAll(/\bDROP\s+COLUMN\s+(?:IF\s+EXISTS\s+)?"?(\w+)"?/gi)) cols.delete(a[1].toLowerCase());
      for (const a of stmt.matchAll(/\bRENAME\s+COLUMN\s+"?(\w+)"?\s+TO\s+"?(\w+)"?/gi)) {
        cols.delete(a[1].toLowerCase()); cols.add(a[2].toLowerCase());
      }
      const renamed = stmt.match(/^\s*RENAME\s+TO\s+"?(\w+)"?/i);
      if (renamed) { tables.delete(t); tables.set(renamed[1].toLowerCase(), cols); } else tables.set(t, cols);
    }
  }
  return tables;
}

const SCHEMA = readSchema(DB);
/** @param {string} ref  "table" or "table.column" */
const exists = (ref) => {
  const [t, c] = ref.split(".");
  return SCHEMA.has(t) && (c === undefined || /** @type {Set<string>} */ (SCHEMA.get(t)).has(c));
};

group("The schema reader reads the schema (so the existence checks below can fail)");
{
  ok(`it finds the tables (${SCHEMA.size})`, SCHEMA.size >= 60);
  ok("a CREATE TABLE column: player.full_name", exists("player.full_name"));
  ok("an unquoted mixed-case column folds as Postgres folds it: player.houseatschool",
     exists("player.houseatschool") && !exists("player.houseAtSchool"));
  ok("a column from a later file: disciplinary_record.body (db/25)", exists("disciplinary_record.body"));
  ok("a column added by ALTER TABLE: ball_event.fingerprint (db/36)", exists("ball_event.fingerprint"));
  ok("...and one of a multi-line ADD: ball_event.capture_profile (db/07)", exists("ball_event.capture_profile"));
  ok("a constraint is not a column", !exists("development_note.constraint") && !exists("honour.constraint"));
  ok("a typo is not a column: player.bron", !exists("player.bron"));
  ok("a typo is not a table: injuries", !exists("injuries"));
}

// ═══════════════════════════════════════════════════════════════════
group("§3 — the never-public list");
// ═══════════════════════════════════════════════════════════════════
{
  const refs = Object.keys(NEVER_PUBLIC);
  const rules = Object.keys(NEVER_PUBLIC_RULES);
  const section3 = DOC.slice(DOC.indexOf("## 3."), DOC.indexOf("## 4."));
  const bullets = (section3.match(/^- \*\*/gm) ?? []).length;
  ok(`§3 has ${bullets} bullets, and there are as many rules (N1–N5)`, bullets === 5 && rules.length === 5);
  ok("every entry names one of them", Object.values(NEVER_PUBLIC).every((r) => rules.includes(r)));
  ok("each of the five keeps something off the page",
     rules.every((r) => Object.values(NEVER_PUBLIC).includes(/** @type {any} */ (r))),
     rules.filter((r) => !Object.values(NEVER_PUBLIC).includes(/** @type {any} */ (r))).join(" "));

  const missing = refs.filter((r) => !exists(r));
  ok(`every one of the ${refs.length} entries is a real table or column in db/ — a typo protects nothing`,
     missing.length === 0, missing.join(", "));
  ok("entries are spelled as Postgres holds them, lower case", refs.every((r) => r === r.toLowerCase()));
  const redundant = refs.filter((r) => r.includes(".") && Object.hasOwn(NEVER_PUBLIC, r.split(".")[0]));
  ok("no column is listed on a table already listed whole", redundant.length === 0, redundant.join(", "));

  // The six the brief names by kind, found by their real names.
  for (const t of ["injury", "disciplinary_record", "development_note", "player_skill",
                   "player_scouting_consent", "emergency_contact"])
    ok(`${t}: the whole table`, Object.hasOwn(NEVER_PUBLIC, t));
  ok("a date of birth: N1", NEVER_PUBLIC["player.born"] === "N1");
  ok("the bare word \"unavailable\" (player.fitness): N2", NEVER_PUBLIC["player.fitness"] === "N2");
  ok("why a boy is not playing (match_availability): N2", NEVER_PUBLIC.match_availability === "N2");
  ok("every contact, home and identity column on player: N4",
     ["id_number", "email", "phone", "address", "guardian", "hometown", "houseatschool", "height", "weight"]
       .every((c) => NEVER_PUBLIC[`player.${c}`] === "N4"));

  // The list must not grow over what a public page is FOR.
  const needed = ["player.id", "player.full_name", "player.surname", "player.known_as",
                  "player.team_code", "player.playing_role",
                  "player.squad_no", "honour.kind", "honour.is_public", "match.id"];
  ok("what a public page needs stays selectable", needed.every((r) => {
    const [t, c] = r.split("."); return exists(r) && neverPublicRule(t, c) === null;
  }), needed.filter((r) => neverPublicRule(r.split(".")[0], r.split(".")[1]) !== null).join(", "));

  ok("neverPublicRule: a column", neverPublicRule("player", "born") === "N1");
  ok("...a column of a table listed whole", neverPublicRule("injury", "rtw_date") === "N2");
  ok("...the table itself", neverPublicRule("disciplinary_record") === "N3");
  ok("...spelled as the DDL spells it", neverPublicRule("player", "houseAtSchool") === "N4");
  ok("...a prototype key is not an entry",
     neverPublicRule("constructor") === null && neverPublicRule("player", "constructor") === null);

  ok("assertPublicSelect lets a public read select a player's name and side",
     !throws(() => assertPublicSelect("player", ["id", "full_name", "team_code", "playing_role"])));
  ok("...refuses his date of birth among them",
     throws(() => assertPublicSelect("player", ["full_name", "born"])));
  ok("...refuses \"unavailable\"", throws(() => assertPublicSelect("player", ["fitness"])));
  ok("...refuses any column of a whole-table entry", throws(() => assertPublicSelect("injury", ["rtw_date"])));
  ok("...refuses * — a public read names its columns", throws(() => assertPublicSelect("match", ["*"])));
  let message = "";
  try { assertPublicSelect("player", ["full_name", "born", "phone"]); } catch (e) { message = String(e); }
  ok("...and names every refusal with its rule",
     message.includes("player.born (N1)") && message.includes("player.phone (N4)") && !message.includes("full_name"),
     message);
}

// ═══════════════════════════════════════════════════════════════════
//  §3 against tables.mjs — the test that makes the list stick.
// ═══════════════════════════════════════════════════════════════════

/**
 * Tables that mask columns but are not about a pupil, and why. Adults doing a
 * public job are outside the rule by the document's own first paragraph; a
 * contract is nobody's personal information.
 */
const OUTSIDE_THE_RULE = {
  coach: "adults: a coach's own contact details, born and hometown",
  staff: "adults: the school's staff directory",
  sponsorship: "commercial terms, about no person",
};

/**
 * Masks written by hand in db/ rather than generated from tables.mjs, and why
 * they are outside the rule.
 */
const HAND_MASKED = {
  official: "adults: the union's umpire panel (db/08 official_masked)",
};

/** A table is about a pupil when it is the player table or its person anchor is a player. @param {string} t */
const aboutAPupil = (t) => t === "player" || TABLES[t]?.anchors.person === "player_id";

/**
 * Every masked column, from every mask form a TableDef has — any key that
 * begins "masked", so a third form added tomorrow is covered without anybody
 * remembering to add it here.
 * @param {TableDef} def
 */
const everyMask = (def) => Object.entries(def)
  .filter(([k]) => k.startsWith("masked"))
  .flatMap(([, v]) => Object.values(/** @type {Record<string, string[]>} */ (v)).flat());

/**
 * The coverage check, parameterised so its own ability to fail can be shown.
 * @param {Readonly<Record<string, string>>} never
 * @param {Readonly<Record<string, string>>} allowed
 * @returns {string[]}  every masked pupil column placed on neither list, and every bad allow-list entry
 */
function unplaced(never, allowed) {
  const out = [];
  for (const [t, def] of Object.entries(TABLES)) {
    if (!aboutAPupil(t)) continue;
    for (const c of everyMask(def)) {
      const ref = `${t}.${c}`;
      if (!Object.hasOwn(never, t) && !Object.hasOwn(never, ref) && !Object.hasOwn(allowed, ref)) out.push(ref);
    }
  }
  for (const [ref, id] of Object.entries(allowed)) {
    const [t, c] = ref.split(".");
    if (!Object.hasOwn(SURFACES, id) || !SURFACES[id].public) out.push(`${ref} → ${id} (not a public surface)`);
    else if (!aboutAPupil(t) || !TABLES[t] || !everyMask(TABLES[t]).includes(c)) out.push(`${ref} (not masked on a pupil's table: stale)`);
    else if (Object.hasOwn(never, t) || Object.hasOwn(never, ref)) out.push(`${ref} (also never public)`);
  }
  return out;
}

group("§3 against tables.mjs — every column masked about a pupil is placed");
{
  const masking = Object.entries(TABLES).filter(([, def]) => everyMask(def).length).map(([t]) => t);
  ok(`${masking.length} tables mask columns`, masking.length >= 5, masking.join(" "));
  ok("maskedColumns() sees every mask form a TableDef has",
     Object.values(TABLES).every((def) => {
       const a = everyMask(def).sort().join(), b = Object.values(maskedColumns(def)).flat().sort().join();
       return a === b;
     }));
  const pupil = masking.filter(aboutAPupil);
  ok(`of them, ${pupil.length} are about a pupil`, pupil.includes("player") && pupil.includes("injury"), pupil.join(" "));
  const unclassified = masking.filter((t) => !aboutAPupil(t) && !Object.hasOwn(OUTSIDE_THE_RULE, t));
  ok("every other masking table says why it is outside the rule", unclassified.length === 0,
     `${unclassified.join(", ")} — a pupil's table, or add it to OUTSIDE_THE_RULE with the reason`);
  ok("...and none of those is a pupil's table in disguise",
     Object.keys(OUTSIDE_THE_RULE).every((t) => t in TABLES && !aboutAPupil(t)));

  const gaps = unplaced(NEVER_PUBLIC, PUBLIC_DESPITE_MASK);
  ok("every masked pupil column is never public, or allowed by a named surface", gaps.length === 0,
     `place each on NEVER_PUBLIC or PUBLIC_DESPITE_MASK: ${gaps.join(", ")}`);
  ok(`the allow-list is short (${Object.keys(PUBLIC_DESPITE_MASK).length} today)`,
     Object.keys(PUBLIC_DESPITE_MASK).length <= 5);

  // Masks in db/ that tables.mjs did not generate.
  const dbSql = migrationFiles(DB)
    .map((f) => stripComments(readFileSync(join(DB, f), "utf8"))).join("\n");
  const views = [...new Set([...dbSql.matchAll(/VIEW\s+(\w+)_masked\b/g)].map((m) => m[1]))];
  const handWritten = views.filter((t) => !masking.includes(t));
  ok(`db/ builds ${views.length} *_masked views`, views.length >= 5, views.join(" "));
  ok("every one not generated from tables.mjs is classified by hand",
     handWritten.every((t) => Object.hasOwn(HAND_MASKED, t)),
     handWritten.filter((t) => !Object.hasOwn(HAND_MASKED, t)).join(", "));
  ok("...and a hand-written mask on a pupil's own table would need placing column by column",
     handWritten.every((t) => !aboutAPupil(t)));
}

group("...and the check can fail");
{
  const without = /** @type {Record<string, string>} */ ({ ...NEVER_PUBLIC });
  delete without["player.born"];
  ok("a masked column dropped from the list is named", unplaced(without, {}).join() === "player.born");
  ok("...and placed by an allow-list entry naming a public surface",
     unplaced(without, { "player.born": "A5" }).length === 0);
  ok("an allow-list entry naming no surface is refused",
     unplaced(without, { "player.born": "Z9" }).some((g) => g.includes("not a public surface")));
  ok("...or naming a surface that is not public",
     unplaced(without, { "player.born": "A3" }).some((g) => g.includes("not a public surface")));
  ok("an allow-list entry for a column nobody masks is stale",
     unplaced(NEVER_PUBLIC, { "player.full_name": "L2" }).some((g) => g.includes("stale")));
  ok("an allow-list entry that is also never public is a contradiction",
     unplaced(NEVER_PUBLIC, { "player.born": "L2" }).some((g) => g.includes("also never public")));
  const wholeGone = /** @type {Record<string, string>} */ ({ ...NEVER_PUBLIC });
  delete wholeGone.injury;
  ok("a whole table dropped names every masked column on it",
     unplaced(wholeGone, {}).sort().join() === "injury.dso_notified_at,injury.emergency_services,injury.injury_type,injury.next_review_on,injury.notes,injury.phase,injury.physio,injury.recorded_by,injury.severity");
}

// ═══════════════════════════════════════════════════════════════════
//  §3 against the tables db/47 wrote by hand — the rule's own records.
// ═══════════════════════════════════════════════════════════════════

/**
 * Tables about a pupil whose policies are hand-written from db/47 on, and so
 * outside tables.mjs and the coverage check above. Every column of each is
 * placed here: on NEVER_PUBLIC (the table whole, or the column), or named
 * below as harmless with the reason. A column added to one of these tables,
 * or a table about a pupil added by hand in db/47 or later, fails this suite
 * until somebody places it.
 *
 * None of them is read by a public page directly: the signed-out read calls
 * public_name_facts(), which returns three facts and nothing else (db/47,
 * asserted live in db/99 §25). The list is the second wall, for the day a
 * read reaches for the table.
 *
 * @type {Record<string, Record<string, string>>}
 */
const HAND_WRITTEN_SINCE_47 = {
  public_name_consent: {
    id: "a surrogate key",
    seq: "the order records were made in",
    player_id: "whom the record is about, which the page already knows",
    given_by: "\"guardian\" or \"pupil\": the fact the rule reads, and no person",
    version: "the wording agreed to",
    given_on: "a date the rule reads; not a date of birth",
    ended_on: "a date the rule reads",
    end_reason: "withdrawn, superseded or refused",
    form_name: "the school's own form, not the family's",
    form_date: "the day the form was signed, not a date of birth",
    recorded_at: "when it was recorded",
    ended_at: "when it was ended",
    // db/155 (PUBLIC_BY_TERMS §6.1).
    surface: "the surface its wording named (card, live, board; none for the old wording): a fact the rule reads",
  },
  player_never_public: {},
  // db/60: the health-monitoring consent is never public as a whole (N2).
  health_monitoring_consent: {},
  // db/70: a boy's seat on a parent's lift is never public as a whole (N4).
  lift_seat: {},
  // db/105: a coach's target for a boy is never public as a whole (N5).
  development_target: {},
  // db/208: the words a coach chose to show one boy and his parents. Refused
  // whole (N5), beside the note it is a copy of.
  development_note_share: {},
  // db/109: how and why a guardian's link ended is never public as a whole (N4).
  guardian_link_ending: {},
  // db/124: which union opened a boy's passport is never public as a whole (N5).
  passport_union_read: {},
  // db/140: which guardian was told of which sealed mark is never public as a whole (N4).
  milestone_family_notice: {},
  // db/142: who awarded and withdrew a boy's honour is never public as a whole (N3).
  recognition_audit: {},
  // db/148: a decider's review of an award a correction moved is never public as a whole (N5).
  recognition_review: {},
  // db/168: a pupil's claim (what he typed, his roster row once known) is never public as a whole (N4).
  pupil_claim: {},
  // db/169: the yes and the no for a boy's own sign-in is never public as a whole (N4).
  pupil_signin_consent: {},
  // db/172: every change to a boy's date of birth is never public as a whole (N1).
  player_born_change: {},
  // db/174: the family list (which address the office listed for which child) is never public as a whole (N4).
  family_register: {},
  // db/216: the office-only mark on a boy is never public as a whole (N4).
  guardian_link_mark: {},
  // db/175: which guardian agreed or withdrew which terms for which boy is never public as a whole (N4).
  guardian_terms_record: {},
  // db/173: who wrote a boy's ID number, and when, is never public as a whole (N1).
  player_id_number_change: {},
  // db/232: a child's number, sealed, and who used it. Nothing of either is public, that there is one included.
  player_identity_number: {},
  identity_number_use: {},
  // db/176: who tried to record a boy's date of birth and was refused, and when, is never public as a whole.
  player_born_refusal: {},
  // db/180: that a boy left the school, when, why and the office's note, is never public as a whole (N4).
  player_departure: {},
  // db/188: what followed a corrected date of birth, and how the office settled it, is never public as a whole (N1).
  player_born_change_item: {},
  // db/190: which notices a corrected date of birth wrote, and to whom, is never public as a whole (N1).
  player_born_notice: {},
  // db/233: which house a boy boards in is never public as a whole (N4).
  boarder: {},
  // db/238: every column is never public, by table.
  ask_item: {},
  contact_check: {},
  // db/254: a pupil's first-aid certificate is never public as a whole (N4).
  pupil_first_aid_certificate: {},
  // db/261: who said how a boy bats and bowls, and when, is never public as a whole (N4).
  player_hand_change: {},
  // db/196: which guardian link the side's coach confirmed, for which boy, is never public as a whole (N4).
  team_invite_confirmation: {},
  // db/226: that a boy came off hurt in a match, when, and how it ended, is never public as a whole (N2).
  hurt_off: {},
  // db/201: which guardian was reminded about which boy's unanswered fixture is never public as a whole (N4).
  availability_reminder: {},
  // db/201: which guardian was told the boy's answer given by someone else, and the answer, is never public as a whole (N2).
  availability_answer_told: {},
  // db/203: the name on a boy's sign-in before and after his record was corrected is never public as a whole (N4).
  account_name_change: {},
  // db/252: an account added by hand as a boy's own, waiting for a yes to it, is never public as a whole (N4).
  pupil_added: {},
  // db/265: his new PIN at the office, and the phones added to his sign-in. Never public, whole (N4).
  pupil_pin_reset: {},
  pupil_phone_added: {},
  // db/266: a parent asking from home. Never public, whole (N4).
  parent_asking: {},
  // db/267: a Google account a boy asked to add to his own sign-in. Never public, whole (N4).
  pupil_google: {},
  // db/266: a side's link may be one boy's letter home. Never public as a whole (N4).
  team_invite: {},
  // db/255: what each match was worked out to, a line for each player. Figures a scorecard shows, and none of N1 to N5;
  // nothing is granted on it, and a public page reads the match's own score as before, under its own consent.
  career_kept: {
    ...Object.fromEntries(["match_id", "innings", "player_id"].map((c) => [c, "which innings of which match, and whose line"])),
    ...Object.fromEntries(["card", "booked", "last_at"].map((c) => [c, "where the line came from, and his last ball"])),
    ...Object.fromEntries(["bat", "runs", "balls", "fours", "sixes", "outs", "how_out"].map((c) => [c, "his batting, as the scorecard has it"])),
    ...Object.fromEntries(["bowl", "bowled", "conceded", "legal_balls", "wides", "no_balls", "wickets", "wicket_how", "hat_trick_seq"].map((c) => [c, "his bowling, as the scorecard has it"])),
    ...Object.fromEntries(["fielded", "catches", "run_outs", "keeping_catches", "stumpings", "kept"].map((c) => [c, "his fielding, as the scorecard has it"])),
  },
};

/** The db/NN files from 47 on, which is where hand-written pupil tables are held to this. */
const since47 = migrationFiles(DB).filter((f) => migrationNumber(f) >= 47);

/**
 * Every column of a hand-written pupil table that is placed on neither list.
 * @param {Readonly<Record<string, string>>} never
 * @param {Record<string, Record<string, string>>} harmless
 */
function unplacedSince47(never, harmless) {
  const out = [];
  for (const [t, ok] of Object.entries(harmless)) {
    for (const c of SCHEMA.get(t) ?? []) {
      if (!Object.hasOwn(never, t) && !Object.hasOwn(never, `${t}.${c}`) && !Object.hasOwn(ok, c)) out.push(`${t}.${c}`);
    }
  }
  return out.sort();
}

group("§3 against db/47 — the rule's own records are placed column by column");
{
  const created = since47.flatMap((f) => [...stripComments(readFileSync(join(DB, f), "utf8"))
    .matchAll(/\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?(\w+)/gi)].map((m) => m[1].toLowerCase()));
  ok(`db/47 on creates ${created.length} tables`, created.length >= 5, created.join(" "));
  const aboutAPupilByHand = created.filter((t) => !(t in TABLES) && SCHEMA.get(t)?.has("player_id"));
  ok("every one about a pupil and written by hand is listed here",
     aboutAPupilByHand.every((t) => Object.hasOwn(HAND_WRITTEN_SINCE_47, t)),
     aboutAPupilByHand.filter((t) => !Object.hasOwn(HAND_WRITTEN_SINCE_47, t)).join(", "));
  ok("...and everything listed is a real table, about a pupil, not generated from tables.mjs",
     Object.keys(HAND_WRITTEN_SINCE_47).every((t) => SCHEMA.has(t) && !(t in TABLES) && SCHEMA.get(t)?.has("player_id")));
  const stale = Object.entries(HAND_WRITTEN_SINCE_47)
    .flatMap(([t, cols]) => Object.keys(cols).filter((c) => !SCHEMA.get(t)?.has(c)).map((c) => `${t}.${c}`));
  ok("every column named harmless is a real column", stale.length === 0, stale.join(", "));
  const both = Object.entries(HAND_WRITTEN_SINCE_47)
    .flatMap(([t, cols]) => Object.keys(cols).filter((c) => neverPublicRule(t, c)).map((c) => `${t}.${c}`));
  ok("...and none of them is also never public", both.length === 0, both.join(", "));

  const gaps = unplacedSince47(NEVER_PUBLIC, HAND_WRITTEN_SINCE_47);
  ok("every column is never public, or named harmless with the reason", gaps.length === 0,
     `place each on NEVER_PUBLIC or HAND_WRITTEN_SINCE_47: ${gaps.join(", ")}`);

  ok("the never-public mark, reason and all, is off every page: N4, the whole table",
     neverPublicRule("player_never_public") === "N4" && neverPublicRule("player_never_public", "reason") === "N4");
  ok("the consent's giver is never public: who a child's guardian is (N4)",
     ["giver_assignment_id", "giver_link_id", "recorded_by", "ended_by"]
       .every((c) => neverPublicRule("public_name_consent", c) === "N4"));
  ok("...and a public read asking for the giver is refused, naming it",
     throws(() => assertPublicSelect("public_name_consent", ["given_on", "giver_link_id"]))
     && !throws(() => assertPublicSelect("public_name_consent", ["given_by", "given_on", "ended_on"])));
  ok("...and one asking for the reason is refused", throws(() => assertPublicSelect("player_never_public", ["reason"])));
  ok("the stored surname and known-as follow full_name: selectable",
     neverPublicRule("player", "surname") === null && neverPublicRule("player", "known_as") === null
     && exists("player.surname") && exists("player.known_as"));
}

group("...and it can fail");
{
  const noLink = /** @type {Record<string, string>} */ ({ ...NEVER_PUBLIC });
  delete noLink["public_name_consent.giver_link_id"];
  ok("a giver column dropped from the list is named",
     unplacedSince47(noLink, HAND_WRITTEN_SINCE_47).join() === "public_name_consent.giver_link_id");
  const noMark = /** @type {Record<string, string>} */ ({ ...NEVER_PUBLIC });
  delete noMark.player_never_public;
  const named = unplacedSince47(noMark, HAND_WRITTEN_SINCE_47);
  ok("the mark's table dropped names every column on it, the reason among them",
     named.includes("player_never_public.reason") && named.includes("player_never_public.set_by")
     && named.every((r) => r.startsWith("player_never_public.")), named.join(", "));
}

// ═══════════════════════════════════════════════════════════════════
group("§1.4 — initial and surname");
// ═══════════════════════════════════════════════════════════════════
{
  /** @type {[string|null|undefined, string, string][]} */
  const cases = [
    ["Dewald Erasmus", "D Erasmus", "the document's own example"],
    ["Thabo Mahlangu", "T Mahlangu", "two words"],
    ["Sipho Andile Khumalo", "S Khumalo", "a second given name is not shown"],
    ["Jan-Hendrik van der Merwe", "J van der Merwe", "hyphenated given name, compound particle"],
    ["Mary-Anne du Plessis", "M du Plessis", "the first letter of a hyphenated given name"],
    ["Pieter de la Rey", "P de la Rey", "French compound particle"],
    ["Johannes van den Berg", "J van den Berg", "van den"],
    ["Anna von Wielligh", "A von Wielligh", "von"],
    ["Jacques le Roux", "J le Roux", "le"],
    ["Ricardo dos Santos", "R dos Santos", "Portuguese particle"],
    ["Jan vd Merwe", "J vd Merwe", "a register's short van der"],
    ["Jan Van der Merwe", "J Van der Merwe", "a capitalised particle heading a run"],
    ["Sipho", "S", "one word: the initial alone, never a first name alone"],
    ["  Thabo \t  Mahlangu  ", "T Mahlangu", "odd spacing"],
    ["Thabo Mahlangu", "T Mahlangu", "a non-breaking space"],
    ["van der Merwe", "van der Merwe", "all surname: the surname alone"],
    ["Khumalo, Sipho Andile", "S Khumalo", "a register's surname-first form"],
    ["van der Merwe, Jan-Hendrik", "J van der Merwe", "...with particles"],
    ['Botha, A "Andy"', "A Botha", "a known-as in quotes is set aside (the CSV suite's own example)"],
    ["Johannes Botha (Hannes)", "J Botha", "a trailing known-as in brackets is not the surname"],
    ["Pieter Botha Jnr", "P Botha", "a suffix is not the surname"],
    ["A.B. de Villiers", "A de Villiers", "initials already"],
    ["T Bekker", "T Bekker", "already in the public form (the seed's names)"],
    ["sipho khumalo", "S khumalo", "the initial is capitalised; the surname is kept as stored"],
    ["Émile Rousseau", "É Rousseau", "an accented initial"],
    ["", "", "empty"],
    ["   ", "", "blank"],
    [null, "", "null"],
    [undefined, "", "undefined"],
  ];
  for (const [input, want, why] of cases) {
    const got = initialAndSurname(input);
    ok(`${JSON.stringify(input)} → ${JSON.stringify(want)} — ${why}`, got === want, `got ${JSON.stringify(got)}`);
  }

  // Pinned, not endorsed: a stored surname (§6 step 2) is what fixes these,
  // and a fix should show up here as a deliberate change.
  /** @type {[string, string, string][]} */
  const knownWrong = [
    ["Pieter De Villiers", "P Villiers", "capitalised particle with no run after it"],
    ["Maria Santos Silva", "M Silva", "a two-word surname with no particle"],
    ["Khumalo Sipho", "K Sipho", "surname first with no comma: a first name shown"],
    ["Jan VAN DER MERWE", "J MERWE", "particles in capitals"],
  ];
  for (const [input, got, why] of knownWrong)
    ok(`KNOWN WRONG, pinned: ${JSON.stringify(input)} → ${JSON.stringify(got)} — ${why}`, initialAndSurname(input) === got);

  // A stored surname (db/47): nothing guessed, and the pinned wrongs above
  // put right by it. [full name, {surname, knownAs}, want, why]
  /** @type {[string|null|undefined, {surname?: string|null, knownAs?: string|null}|undefined, string, string][]} */
  const storedCases = [
    ["Pieter De Villiers", { surname: "De Villiers" }, "P De Villiers", "a capitalised particle, stored"],
    ["Maria Santos Silva", { surname: "Santos Silva" }, "M Santos Silva", "a two-word surname, stored"],
    ["Khumalo Sipho", { surname: "Khumalo" }, "S Khumalo", "surname first, no comma: the given name found around it"],
    ["Jan VAN DER MERWE", { surname: "van der Merwe" }, "J van der Merwe", "shown as stored, found whatever its capitals"],
    ["Khumalo, Sipho Andile", { surname: "Khumalo" }, "S Khumalo", "a register's form, with a stored surname"],
    ["Sipho Andile Khumalo", { surname: "Andile Khumalo" }, "S Andile Khumalo", "the office says the surname is two words"],
    ["Johannes Botha", { surname: "Botha", knownAs: "Hannes" }, "H Botha", "the known-as gives the initial"],
    ["Johannes Botha", { surname: "Botha", knownAs: "Hannes Pieter" }, "H Botha", "...one letter of it, never more"],
    ["Johannes Botha (Hannes)", { knownAs: "Hannes" }, "H Botha", "a known-as with the surname guessed"],
    ["Botha, Johannes", { knownAs: "Hannes" }, "H Botha", "...and with a register's form"],
    ["Dewald Erasmus", { surname: "  " }, "D Erasmus", "a blank surname is not one: the heuristic"],
    ["Dewald Erasmus", { surname: null, knownAs: null }, "D Erasmus", "nothing stored: the heuristic"],
    ["Dewald Erasmus", undefined, "D Erasmus", "no second argument: the heuristic"],
    ["van der Merwe", { surname: "van der Merwe" }, "van der Merwe", "all surname: the surname alone"],
    [null, { surname: "Botha" }, "Botha", "no full name: the surname alone, never a guess"],
    [null, { surname: "Botha", knownAs: "Hannes" }, "H Botha", "...or with the known-as's initial"],
    ["Sipho", { knownAs: "Andile" }, "S", "one word and no stored surname: still the initial alone"],
    ["  Thabo  Mahlangu ", { surname: "  Mahlangu  " }, "T Mahlangu", "stored with odd spacing"],
  ];
  for (const [input, stored, want, why] of storedCases) {
    const got = initialAndSurname(input, stored);
    ok(`${JSON.stringify(input)} + ${JSON.stringify(stored)} → ${JSON.stringify(want)} — ${why}`, got === want, `got ${JSON.stringify(got)}`);
  }
  ok("a non-object second argument is ignored",
     initialAndSurname("Dewald Erasmus", /** @type {any} */ ("Smith")) === "D Erasmus"
     && initialAndSurname("Dewald Erasmus", /** @type {any} */ (null)) === "D Erasmus");

  // Never more: nothing of a second given name — not the name, not its
  // initial ("S A Khumalo", which is what db/08's broadcast_name() shows).
  const multi = ["Sipho Andile Khumalo", "Jan-Hendrik Pieter van der Merwe", "Mary-Anne Louise du Plessis",
                 "Khumalo, Sipho Andile", "Thabo Sipho Andile Mahlangu"];
  ok("no second given name, nor its initial, ever reaches the output",
     multi.every((n) => {
       const out = initialAndSurname(n);
       return !/Andile|Pieter|Louise|Hendrik|Anne|Sipho/.test(out.slice(1)) && !/^\S+ \p{Lu}\b(?! *$)/u.test(out);
     }), multi.map((n) => initialAndSurname(n)).join(" | "));
}

// ═══════════════════════════════════════════════════════════════════
//  §4 — the name rule
// ═══════════════════════════════════════════════════════════════════

const TODAY = "2026-09-25";
/** @param {Partial<NameConsent>} [c] @returns {NameConsent} */
const guardian = (c = {}) => ({ by: "guardian", competent: true, givenOn: "2026-01-15", endedOn: null, ...c });
/** @param {Partial<NameConsent>} [c] @returns {NameConsent} */
const pupil = (c = {}) => ({ by: "pupil", competent: true, givenOn: "2026-08-01", endedOn: null, ...c });

/** Every fact in favour: the one case that names him. @type {NameFacts} */
const NAMED = Object.freeze({
  on: TODAY, fullName: "Dewald Erasmus", label: "Batter",
  typed: false, schoolOnPlatform: true, schoolPublished: true, neverPublic: false, namesOff: false,
  consents: [guardian()],
});
/** @param {Partial<NameFacts>} change */
const name = (change) => publicName({ ...NAMED, ...change });

group("§4 — the name rule, branch by branch");
{
  ok("with every fact in favour he is named, initial and surname", publicName(NAMED) === "D Erasmus");
  ok("C5: a never-public mark → his position", name({ neverPublic: true }) === "Batter");
  ok("C5 overrides his own consent at eighteen as well as his guardian's",
     name({ neverPublic: true, consents: [guardian(), pupil()] }) === "Batter");
  ok("L6: a name the scorer typed in → a position, consent or not", name({ typed: true }) === "Batter");
  ok("L5: a side whose school is not on the platform → never named", name({ schoolOnPlatform: false }) === "Batter");
  ok("§1.1: his school has not published → not named", name({ schoolPublished: false }) === "Batter");
  ok("C4: his school switched names off for the age group → not named", name({ namesOff: true }) === "Batter");
  ok("C2: nothing recorded → not named", name({ consents: [] }) === "Batter");
  ok("C2: consents not supplied at all → not named", name({ consents: undefined }) === "Batter");
  ok("C1: a guardian whose link was not verified → not named",
     name({ consents: [guardian({ competent: false })] }) === "Batter");
  ok("a consent from nobody the rule knows → not named",
     name({ consents: [/** @type {any} */ ({ by: "coach", competent: true, givenOn: "2026-01-01" })] }) === "Batter");
  ok("a consent that begins after the day served has not begun",
     name({ consents: [guardian({ givenOn: "2026-10-01" })] }) === "Batter");
  ok("a consent with an unreadable start does not count",
     name({ consents: [guardian({ givenOn: "15/01/2026" })] }) === "Batter"
     && name({ consents: [guardian({ givenOn: "2026-02-30" })] }) === "Batter");
  ok("a consent that runs to a future end still counts today",
     name({ consents: [guardian({ endedOn: "2026-12-31" })] }) === "D Erasmus");
  ok("an unreadable end is an end", name({ consents: [guardian({ endedOn: "soon" })] }) === "Batter");
  ok("a consenting boy with no usable name is still a position", name({ fullName: "   " }) === "Batter");
  ok("a stored surname is used: surname first with no comma is not a first name shown",
     name({ fullName: "Khumalo Sipho", surname: "Khumalo" }) === "S Khumalo");
  ok("...and a known-as gives the initial", name({ fullName: "Johannes Botha", surname: "Botha", knownAs: "Hannes" }) === "H Botha");
  ok("...but never names a boy the rule does not",
     name({ neverPublic: true, surname: "Erasmus", knownAs: "Dewi" }) === "Batter"
     && name({ consents: [], surname: "Erasmus" }) === "Batter");
  ok("the caller's label is used", name({ neverPublic: true, label: "Fielder" }) === "Fielder");
  ok("...and with none, \"Player\"", name({ neverPublic: true, label: undefined }) === POSITION_LABELS.player);
  ok("the day served is required, as a day", throws(() => name({ on: "" }))
     && throws(() => name({ on: /** @type {any} */ (new Date()) })) && throws(() => name({ on: "2026-13-01" })));
}

group("Unknown is not yes: a fact nobody established never names a child");
{
  for (const k of /** @type {(keyof NameFacts)[]} */ (["typed", "schoolOnPlatform", "schoolPublished", "neverPublic", "namesOff"])) {
    const facts = /** @type {Record<string, unknown>} */ ({ ...NAMED });
    delete facts[k];
    ok(`${k} missing → not named`, publicName(/** @type {NameFacts} */ (facts)) === "Batter");
  }
  ok("a truthy string where a boolean belongs is not a fact",
     name({ neverPublic: /** @type {any} */ ("no") }) === "Batter"
     && name({ schoolPublished: /** @type {any} */ ("yes") }) === "Batter");
  ok("competent must be true, not truthy",
     name({ consents: [guardian({ competent: /** @type {any} */ (1) })] }) === "Batter");
}

group("C5: no reason leaks — every refusal is the same string");
{
  const refusals = [
    { neverPublic: true }, { typed: true }, { schoolOnPlatform: false }, { schoolPublished: false },
    { namesOff: true }, { consents: [] }, { consents: [guardian({ endedOn: "2026-06-01" })] },
  ].map((c) => name(c));
  ok("seven different reasons, one answer: the label", refusals.every((r) => r === "Batter"), refusals.join(" | "));
  const withReason = /** @type {NameFacts} */ (/** @type {unknown} */ ({
    ...NAMED, neverPublic: true, neverPublicReason: "court order", reason: "court order",
  }));
  ok("a reason passed in by mistake does not come back out", publicName(withReason) === "Batter");
  ok("the answer is a string, with nothing attached", typeof publicName(NAMED) === "string");
}

group("C3: a \"no\" is immediate, and reaches the past");
{
  const withdrawn = [guardian({ givenOn: "2026-01-15", endedOn: "2026-06-01" })];
  ok("named while the consent stood", name({ on: "2026-05-31", consents: withdrawn }) === "D Erasmus");
  ok("not named from the day it was withdrawn — that day included",
     name({ on: "2026-06-01", consents: withdrawn }) === "Batter");
  // A scorecard from 2026-03-07, when consent stood, served today.
  const oldScorecard = /** @type {NameFacts} */ (/** @type {unknown} */ ({
    ...NAMED, consents: withdrawn, matchOn: "2026-03-07", playedOn: "2026-03-07",
  }));
  ok("a scorecard from before the withdrawal, served after it, does not name him",
     publicName(oldScorecard) === "Batter");
  ok("...and a consent recorded after the match names him on it now (§1.3: recorded, and served today)",
     publicName(/** @type {NameFacts} */ (/** @type {unknown} */ ({
       ...NAMED, consents: [guardian({ givenOn: "2026-09-01" })], matchOn: "2026-03-07",
     }))) === "D Erasmus");
  ok("the record is end-dated, not deleted, and a new version names him again",
     name({ consents: [...withdrawn, guardian({ givenOn: "2026-07-01" })] }) === "D Erasmus");
  ok("the latest record governs: a later withdrawal outweighs an earlier consent still open",
     name({ consents: [guardian({ givenOn: "2026-01-15" }), guardian({ givenOn: "2026-03-01", endedOn: "2026-05-01" })] })
       === "Batter");
  ok("...and a tie on the day goes to the one that ended",
     name({ consents: [guardian({ givenOn: "2026-03-01" }), guardian({ givenOn: "2026-03-01", endedOn: "2026-05-01" })] })
       === "Batter");
  ok("a recorded \"no\" — a record that ends the day it begins — is not a consent",
     name({ consents: [guardian({ givenOn: "2026-03-01", endedOn: "2026-03-01" })] }) === "Batter");
}

group("C6: turning eighteen");
{
  ok("his own consent at eighteen names him, with no guardian's on file",
     name({ consents: [pupil()] }) === "D Erasmus");
  ok("...and names him after his guardian's was withdrawn",
     name({ consents: [guardian({ endedOn: "2026-05-01" }), pupil()] }) === "D Erasmus");
  ok("until he gives his own, his guardian's stands (given while he was a minor)",
     name({ consents: [guardian({ givenOn: "2024-02-01" })] }) === "D Erasmus");
  ok("once he has given his own, his own governs: withdrawing it unnames him though his guardian's is open",
     name({ consents: [guardian(), pupil({ endedOn: "2026-09-01" })] }) === "Batter");
  ok("...as does his own recorded \"no\"",
     name({ consents: [guardian(), pupil({ givenOn: "2026-08-01", endedOn: "2026-08-01" })] }) === "Batter");
  // The two cases where "his own governs" is what decides, rather than "the
  // latest governs": a guardian's record dated AFTER his own. Consistent data
  // cannot hold one (a guardian link ends at his majority, db/10), which is
  // exactly why it has to be proved here — the first falsification of C6
  // passed without them.
  ok("a guardian's record dated after his own withdrawal does not name him again",
     name({ consents: [pupil({ givenOn: "2026-08-01", endedOn: "2026-08-15" }), guardian({ givenOn: "2026-09-01" })] })
       === "Batter");
  ok("...nor does a guardian's later withdrawal unname him while his own consent stands",
     name({ consents: [pupil({ givenOn: "2026-08-01" }), guardian({ givenOn: "2026-09-01", endedOn: "2026-09-10" })] })
       === "D Erasmus");
  ok("a record he made before eighteen is not a consent: it names nobody",
     name({ consents: [pupil({ competent: false })] }) === "Batter");
  ok("...and does not displace his guardian's",
     name({ consents: [guardian(), pupil({ competent: false, endedOn: "2026-08-02" })] }) === "D Erasmus");
  ok("his own consent dated after the day served has not begun, so his guardian's still stands",
     name({ consents: [guardian(), pupil({ givenOn: "2026-10-01", endedOn: "2026-10-01" })] }) === "D Erasmus");
  // READERS_child_data Q7 (PUBLIC_DATA C1, C4, Changed 21 Oct 2026): from his
  // twelfth birthday his "no" counts, and stands whatever a guardian says.
  // public_name_facts() marks that refusal competent (db/116); this is what
  // the rule then does with it.
  ok("his refusal at thirteen outweighs his guardian's yes on file",
     name({ consents: [guardian({ givenOn: "2026-01-15" }), pupil({ givenOn: "2026-08-01", endedOn: "2026-08-01" })] })
       === "Batter");
  ok("...and his guardian's yes given after it",
     name({ consents: [pupil({ givenOn: "2026-08-01", endedOn: "2026-08-01" }), guardian({ givenOn: "2026-09-01" })] })
       === "Batter");
  ok("his withdrawal at eighteen reaches his U14 scorecards too (C3 and C6 together)",
     publicName(/** @type {NameFacts} */ (/** @type {unknown} */ ({
       ...NAMED, consents: [guardian({ givenOn: "2022-02-01" }), pupil({ endedOn: "2026-09-01" })], matchOn: "2022-03-05",
     }))) === "Batter");
}

// ═══════════════════════════════════════════════════════════════════
//  §6 step 3 — the signed-out reads (db/59, SCRBRD-083 phase 1)
//
//  Every public_*() function in a migration from db/59 on is read here: its
//  FROM and JOIN clauses give each alias its table, every `alias.column` it
//  names is collected, and assertPublicSelect() is asked about them, table by
//  table. A function that selects player.born, anything from injury, a
//  `SELECT *`, an `alias.*`, or an event's payload whole fails this suite.
//  The checker is asked about text built to be wrong, too, so it cannot pass
//  by reading nothing.
// ═══════════════════════════════════════════════════════════════════

/**
 * Each `public_…` function in `sql`: its name and body.
 * @param {string} sql @returns {{name: string, body: string}[]}
 */
function publicFunctions(sql) {
  const text = stripComments(sql);
  return [...text.matchAll(/CREATE\s+OR\s+REPLACE\s+FUNCTION\s+(public_\w+)\s*\(/gi)].map((m) => {
    const from = (m.index ?? 0) + m[0].length;
    const open = text.indexOf("$$", from);
    const close = text.indexOf("$$", open + 2);
    return { name: m[1].toLowerCase(), body: text.slice(open + 2, close) };
  });
}

/** Every view db/ creates. */
const VIEWS = new Set(migrationFiles(DB)
  .flatMap((f) => [...stripComments(readFileSync(join(DB, f), "utf8")).matchAll(/\bCREATE\s+(?:OR\s+REPLACE\s+)?VIEW\s+(?:public\.)?(\w+)/gi)]
    .map((m) => m[1].toLowerCase())));
/**
 * The views a public read may use, each held to the rules of the table it is
 * a view of. A view not listed here is refused: a view can be over anything,
 * an injury included, and its name says nothing.
 */
// ball_event_career (db/71): ball_event_live less a super over's rows — the
// same columns, held to the same table's rules.
const PUBLIC_VIEW_BASE = Object.freeze({ ball_event_live: "ball_event", match_live_score: "ball_event", ball_event_career: "ball_event" });

/**
 * What one function body selects, by table: {table: [columns]}, and anything
 * the rule refuses outright.
 * @param {string} body
 */
function selectedBy(body) {
  /** @type {Map<string, string>} alias → table */
  const alias = new Map();
  /** @type {string[]} */
  const unknownViews = [];
  for (const m of body.matchAll(/\b(?:FROM|JOIN)\s+(\w+)(?:\s+(?:AS\s+)?(\w+))?/gi)) {
    let t = m[1].toLowerCase();
    if (VIEWS.has(t)) {
      if (!Object.hasOwn(PUBLIC_VIEW_BASE, t)) { unknownViews.push(`the view ${t} (no public read may use a view this suite has not placed)`); continue; }
      t = PUBLIC_VIEW_BASE[/** @type {keyof typeof PUBLIC_VIEW_BASE} */ (t)];
    } else if (!SCHEMA.has(t)) continue;          // a function, a CTE, a VALUES list
    const a = (m[2] ?? "").toLowerCase();
    alias.set(t, t);
    if (a && !/^(on|where|join|left|cross|inner|group|order|limit|using|lateral)$/.test(a)) alias.set(a, t);
  }
  /** @type {Record<string, Set<string>>} */
  const cols = {};
  const refused = [...unknownViews];
  for (const m of body.matchAll(/\b(\w+)\.(\w+|\*)/g)) {
    const t = alias.get(m[1].toLowerCase());
    if (!t) continue;
    (cols[t] ??= new Set()).add(m[2].toLowerCase());
  }
  if (/\bSELECT\s+(DISTINCT\s+)?\*/i.test(body)) refused.push("SELECT * (a public read names its columns)");
  // An event's payload may be read key by key (->, ->>, #>>), never whole.
  for (const [a, t] of alias) {
    if (t !== "ball_event") continue;
    if (new RegExp(String.raw`\b${a}\.payload\b(?!\s*(->|#>))`, "i").test(body)) refused.push(`${a}.payload whole (the payload goes key by key)`);
  }
  return { tables: Object.fromEntries(Object.entries(cols).map(([t, s]) => [t, [...s]])), refused };
}

/** Every problem the rule has with one function body. @param {string} body */
function publicReadProblems(body) {
  const { tables, refused } = selectedBy(body);
  const problems = [...refused];
  for (const [t, cols] of Object.entries(tables)) {
    try { assertPublicSelect(t, cols); } catch (/** @type {any} */ e) { problems.push(e.message); }
  }
  return problems;
}

group("§6 step 3 — the signed-out reads name their columns, and none §3 forbids (db/59)");
{
  const files = migrationFiles(DB).filter((f) => migrationNumber(f) >= 59);
  // db/47's two doors, re-emitted by db/62 for SCRBRD-083 §6.3 (option C)
  // with their bodies otherwise db/47's. They are not signed-out reads:
  // public_name_consent_set() is a signed-in write, and public_name_facts()
  // reads a date of birth to judge competence and an age group and returns
  // neither — db/99 §25 "facts-clean" holds its output live to its three
  // keys and no date of birth, and db/62's own proof to the three keys. The
  // rule here is for the reads db/59 introduced. Named one by one, and each held
  // to having been db/47's first, so nothing else passes by this door.
  const REEMITTED_FROM_47 = new Set(["public_name_consent_set", "public_name_facts"]);
  const in47 = publicFunctions(readFileSync(join(DB, "47_public_data.sql"), "utf8")).map((f) => f.name);
  ok("the only public_*() functions exempt from the read rule are db/47's own, re-emitted",
     [...REEMITTED_FROM_47].every((n) => in47.includes(n)), in47.join(" "));
  const fns = files.flatMap((f) => publicFunctions(readFileSync(join(DB, f), "utf8")).map((x) => ({ ...x, file: f })))
    .filter((f) => !REEMITTED_FROM_47.has(f.name));
  const names = fns.map((f) => f.name);
  for (const want of ["public_match_header", "public_match_log", "public_match_people", "public_shot_sectors"])
    ok(`db/59 has ${want}()`, names.includes(want), names.join(" "));
  for (const fn of fns) {
    const { tables } = selectedBy(fn.body);
    const problems = publicReadProblems(fn.body);
    ok(`${fn.name}() (${fn.file}) selects ${Object.entries(tables).map(([t, c]) => `${t}(${c.join(",")})`).join(" ") || "no table column"} — none §3 forbids`,
       problems.length === 0, problems.join(" | "));
  }
  const reads = fns.filter((f) => /^public_(match_header|match_log|match_people|shot_sectors)$/.test(f.name));
  ok("the four reads between them read the log, the fixture and the player",
     ["ball_event", "match", "player"].every((t) => reads.some((f) => Object.hasOwn(selectedBy(f.body).tables, t))));
  const people = fns.find((f) => f.name === "public_match_people");
  ok("public_match_people() reads player's three name columns and nothing else of his",
     JSON.stringify([...(selectedBy(people?.body ?? "").tables.player ?? [])].sort()) === JSON.stringify(["full_name", "id", "known_as", "school_id", "surname"]),
     String(selectedBy(people?.body ?? "").tables.player));

  // The checker fails when it should.
  const log = fns.find((f) => f.name === "public_match_log")?.body ?? "";
  const born = (people?.body ?? "").replace("p.full_name, p.surname", "p.full_name, p.born, p.surname");
  ok("a read that selects player.born is refused (N1)", publicReadProblems(born).some((p) => /player\.born/.test(p)));
  ok("a read that selects p.* is refused", publicReadProblems((people?.body ?? "").replace("p.full_name,", "p.*,")).some((p) => /\*/.test(p)));
  ok("a read with SELECT * is refused", publicReadProblems("SELECT * FROM match m WHERE m.id = p_match").length > 0);
  ok("a read that joins injury is refused whole (N2)",
     publicReadProblems(`${log} UNION SELECT i.status FROM injury i`).some((p) => /injury/.test(p)));
  ok("a read that returns the payload whole is refused", publicReadProblems(log.replace("b.idempotency_key,", "b.idempotency_key, b.payload,")).some((p) => /payload whole/.test(p)));
  ok("a read through a view this suite has not placed is refused", VIEWS.has("player_masked")
     && publicReadProblems("SELECT pm.full_name FROM player_masked pm").some((p) => /player_masked/.test(p)));
  ok("public_shot_sectors() is read through ball_event_live (db/71: ball_event_career) as ball_event",
     Object.hasOwn(selectedBy(fns.find((f) => f.name === "public_shot_sectors")?.body ?? "").tables, "ball_event"));
  ok("...and a read of the never-public mark is refused whole (C5)",
     publicReadProblems("SELECT m.set_on FROM player_never_public m").some((p) => /player_never_public/.test(p)));

  // SCRBRD-142 (db/82): the home page's strip. Held to the rule above like
  // every public_*() read, and to more: it names no child, so it reads no
  // player at all; and it says where no child is (D3), so it reads no ground.
  const liveRead = fns.find((f) => f.name === "public_live_fixtures");
  const liveTables = selectedBy(liveRead?.body ?? "").tables;
  ok("db/82 has public_live_fixtures()", !!liveRead, names.join(" "));
  ok("public_live_fixtures() reads the fixture, the schools' names and the score — and no player, no ground, no toss, no official",
     ["match", "school", "ball_event"].every((t) => Object.hasOwn(liveTables, t))
     && ["player", "ground", "match_toss", "official", "match_official"].every((t) => !Object.hasOwn(liveTables, t))
     && !/\bground_id\b|\bplayer\b/i.test(liveRead?.body ?? ""), JSON.stringify(liveTables));
  ok("...of school, only its name and id", JSON.stringify([...(liveTables.school ?? [])].sort()) === '["id","name"]', String(liveTables.school));
  const withGround = (liveRead?.body ?? "").replace("LEFT JOIN school aws", "LEFT JOIN ground g ON g.id = l.id LEFT JOIN school aws")
    .replace("l.status, l.format", "g.name, l.status, l.format");
  ok("...and the check sees a ground joined in", Object.hasOwn(selectedBy(withGround).tables, "ground"));
  const withBorn = (liveRead?.body ?? "").replace("JOIN school hs", "JOIN player p ON p.school_id = l.school_id JOIN school hs")
    .replace("l.status, l.format", "p.born, l.status, l.format");
  ok("...and the rule refuses a date of birth slipped in (N1)", publicReadProblems(withBorn).some((p) => /player\.born/.test(p)));

  // SCRBRD-142 phase 3 (db/83): the home page's news. A post's words, its
  // school's name and side, and its date — no author (§3.2, A4: a byline is
  // an adult's, outside the rule, but the home page need not carry it) and
  // no person at all. The request table is read for the approval's facts
  // only: never who asked, approved or withdrew.
  const newsRead = fns.find((f) => f.name === "public_news");
  const newsBody = newsRead?.body ?? "";
  const newsTables = selectedBy(newsBody).tables;
  ok("db/83 has public_news()", !!newsRead, names.join(" "));
  ok("public_news() reads the post's id, anchor, words and date — and not its author",
     JSON.stringify([...(newsTables.news_post ?? [])].sort())
       === JSON.stringify(["body", "id", "published_at", "school_id", "scope", "team_code", "title"]),
     String(newsTables.news_post));
  ok("...of school, only its name and id", JSON.stringify([...(newsTables.school ?? [])].sort()) === '["id","name"]', String(newsTables.school));
  ok("...of the request, whether and what was approved and whether withdrawn — never who",
     (newsTables.news_post_public ?? []).every((c) => ["post_id", "approved_at", "approved_digest", "withdrawn_at"].includes(c))
     && !/_by\b/.test(newsBody), String(newsTables.news_post_public));
  ok("...and no author, no app_user, no player anywhere in it",
     !/\bauthor_id\b|\bapp_user\b|\bplayer\b/i.test(newsBody) && !["player", "app_user"].some((t) => Object.hasOwn(newsTables, t)));
  const newsSql = readFileSync(join(DB, "83_public_news.sql"), "utf8");
  const returns = stripComments(newsSql).match(/FUNCTION\s+public_news\s*\([^)]*\)\s*RETURNS\s+TABLE\s*\(([^)]*)\)/i)?.[1] ?? "";
  ok("its columns are id, school, team_code, title, body, published_at — no author",
     JSON.stringify(returns.split(",").map((c) => c.trim().split(/\s+/)[0]))
       === JSON.stringify(["id", "school", "team_code", "title", "body", "published_at"]), returns);
  const withAuthor = newsBody.replace("SELECT n.id, s.name", "SELECT n.id, n.author_id, s.name");
  ok("...and the check sees an author_id slipped in", (selectedBy(withAuthor).tables.news_post ?? []).includes("author_id"));
}

// ═══════════════════════════════════════════════════════════════════
group("D2 — the stream caption's own rule: role words for every child (PUBLIC_BY_TERMS §1.3, slice 1)");
// ═══════════════════════════════════════════════════════════════════
{
  ok("the caption's words are Batter, Non-striker and Bowler",
     JSON.stringify(STREAM_CAPTION.words) === JSON.stringify({ striker: "Batter", nonStriker: "Non-striker", bowler: "Bowler" }));
  ok("...for surface D2, frozen", STREAM_CAPTION.surface === "D2" && Object.isFrozen(STREAM_CAPTION) && Object.isFrozen(STREAM_CAPTION.words));
  ok("the by-terms route is closed to it: byTermsAllowed is the literal false", STREAM_CAPTION.byTermsAllowed === false);
  ok("...and D2 is never decided by the name rule, so publicName() does not reach it",
     surface("D2").decision !== "name_rule" && surface("D2").decision === "team_level");
  ok("no word of the caption is a name or an initial: each is a role word the public pages use",
     Object.values(STREAM_CAPTION.words).every((w) => /^(Batter|Non-striker|Bowler)$/.test(w))
     && [POSITION_LABELS.batter, POSITION_LABELS.bowler].every((w) => Object.values(STREAM_CAPTION.words).includes(w)));

  // The SQL that serves the caption says the same words, and reads no name.
  /** @param {string} sql  @returns {string | null} broadcast_state()'s body in this file */
  const bodyIn = (sql) => /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+broadcast_state\s*\(\s*p_match\s+uuid\s*\)[\s\S]*?AS\s+\$\$([\s\S]*?)\$\$\s*LANGUAGE/i.exec(stripComments(sql))?.[1] ?? null;
  /** @param {string} body @returns {string[]} what is wrong with a caption body */
  const captionProblems = (body) => {
    const out = [];
    const words = [...body.matchAll(/THEN\s+'([^']*)'\s+END\s*,/gi)].map((m) => m[1]);
    const want = [STREAM_CAPTION.words.striker, STREAM_CAPTION.words.nonStriker, STREAM_CAPTION.words.bowler];
    if (JSON.stringify(words) !== JSON.stringify(want)) out.push(`caption words ${JSON.stringify(words)}, not ${JSON.stringify(want)}`);
    for (const t of ["broadcast_name", "full_name", "surname", "known_as", "player", "striker_id", "non_striker_id", "bowler_id"]) {
      if (new RegExp(`\\b${t}\\b`, "i").test(body)) out.push(`reads ${t}`);
    }
    return out;
  };
  const defining = migrationFiles(DB).filter((f) => bodyIn(readFileSync(join(DB, f), "utf8")) != null);
  const latest = defining[defining.length - 1];
  const body = latest ? bodyIn(readFileSync(join(DB, latest), "utf8")) ?? "" : "";
  ok(`the latest broadcast_state() (${latest}) serves the caption's words, in its order, and reads no player or name`,
     !!latest && migrationNumber(latest) >= 149 && captionProblems(body).length === 0, captionProblems(body).join(" | "));
  const before = defining.filter((f) => migrationNumber(f) < 149).pop();
  const old = before ? bodyIn(readFileSync(join(DB, before), "utf8")) ?? "" : "";
  ok(`...and the check fails on the body before db/149 (${before}), which named the boys`,
     !!before && captionProblems(old).some((p) => /broadcast_name|caption words/.test(p)), captionProblems(old).join(" | "));
  ok("...and on a body with a name slipped back in",
     captionProblems(body.replace(/THEN\s+'Batter'\s+END/i, "THEN broadcast_name(p.full_name, b.name_display) END")).length > 0);
  // The read the overlay calls serves the function's row as it is: no name is
  // put back between the database and the screen.
  ok("the overlay's read is broadcast_state() itself, with nothing layered on it",
     READ_QUERIES.broadcast_state?.text === "select * from broadcast_state($1)", READ_QUERIES.broadcast_state?.text);
}

group("The 18 Nov rule: an initial and fixed-length dots, only where the caller switches it on");
{
  const D = "\u2022".repeat(6);
  ok("the dots are six, fixed", NAME_DOTS === D && [...NAME_DOTS].length === 6);
  ok("\"R ••••••\": the initial \"R Pillay\" would show, then the dots", initialAndDots("Rohan Pillay") === `R ${D}`);
  ok("...whatever the surname's length", initialAndDots("Rohan van der Merwe-Smithsonian") === `R ${D}`
     && initialAndDots("Rohan Ng") === `R ${D}`);
  ok("...the known-as's initial, as the name would show", initialAndDots("Johannes Botha", { surname: "Botha", knownAs: "Hannes" }) === `H ${D}`);
  ok("...a stored surname is never the initial", initialAndDots("Khumalo Sipho", { surname: "Khumalo" }) === `S ${D}`);
  ok("...a one-word name, its one letter", initialAndDots("Sipho") === `S ${D}`);
  ok("...nothing for no name, or a name that is all surname", initialAndDots("   ") === "" && initialAndDots(null) === ""
     && initialAndDots("van der Merwe") === "");

  const on = (/** @type {Partial<NameFacts>} */ f) => name({ ...f, initials: true });
  ok("switched on: a boy with no consent is \"D ••••••\"", on({ consents: [] }) === `D ${D}`);
  ok("...a never-public boy alike, and a boy of an age group with names off, and a withdrawn consent",
     on({ neverPublic: true }) === `D ${D}` && on({ namesOff: true }) === `D ${D}`
     && on({ consents: [guardian({ endedOn: "2026-06-01" })] }) === `D ${D}`);
  ok("...so four reasons are still one string", new Set([{ neverPublic: true }, { namesOff: true }, { consents: [] },
     { consents: [guardian({ competent: false })] }].map(on)).size === 1);
  ok("...a consenting boy is still named in full: initial and surname", on({}) === "D Erasmus");
  ok("...a name the scorer typed is never said: his position (L6)", on({ typed: true }) === "Batter");
  ok("...nor a side whose school is not on the platform (L5), nor a side not published (§1.1)",
     on({ schoolOnPlatform: false }) === "Batter" && on({ schoolPublished: false }) === "Batter");
  ok("...a fact nobody established is no surface: his position",
     publicName(/** @type {NameFacts} */ ({ ...NAMED, typed: undefined, consents: [], initials: true })) === "Batter");
  ok("...a record with no usable initial: his position", on({ consents: [], fullName: "van der Merwe" }) === "Batter");
  ok("...on the per-surface path too", publicName({ ...NAMED, consents: [], surface: "live", initials: true }) === `D ${D}`);
  ok("switched off, or anything but an exact true: today's answer, the position",
     name({ consents: [] }) === "Batter" && name({ consents: [], initials: false }) === "Batter"
     && name({ consents: [], initials: /** @type {any} */ ("on") }) === "Batter" && name({ neverPublic: true, initials: /** @type {any} */ (1) }) === "Batter");
  ok("the stream caption's rule does not read it: role words whatever is passed", STREAM_CAPTION.byTermsAllowed === false);
}

console.log("\n" + "─".repeat(52));
console.log(`PUBLIC: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
