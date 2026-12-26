/**
 * Bulk import, which is a thousand ordinary writes and not a bypass.
 *
 * THE RULE THIS WHOLE FILE EXISTS TO KEEP: every row goes in under the
 * CALLER'S OWN PRINCIPAL, through the same row-level policy a form would meet.
 * A school administrator importing a roster that names another school's id
 * gets refused on that row, by the same predicate that refuses them on the
 * screen. There is no service account here and no elevated path, because the
 * import is exactly where somebody would reach for one.
 *
 * DRY RUN IS THE DEFAULT, and it is the difference between a usable tool and a
 * dangerous one. A four-hundred-row roster will have three typos in it. The
 * person sending it needs all three at once, with the line numbers from their
 * own spreadsheet, before anything is written — not one per attempt, and never
 * a half-imported school.
 *
 * A COMMIT IS ALL OR NOTHING. One transaction, and any refused row rolls the
 * whole file back. A partially imported roster is worse than none: nobody can
 * tell which boys made it, and running the file again duplicates the ones that
 * did.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { createHash } from "node:crypto";
import { resolveBirthDate, BIRTH_DATE_MESSAGE, BORN_REFUSED_BY_DB, isEighteenOn, majorityOn } from "@scrbrd/policy/date-of-birth";
import { ageAtCutoff, ageGroupOf, parseTeam, seasonInHand } from "@scrbrd/policy/teams";
import { IDENTITY_KINDS, IDENTITY_MESSAGE, numberTwiceWords } from "@scrbrd/policy/identity-number";
/** @import { IdentityKeeper, OtherBoy } from "../write/identity-number-api.mjs" */
/** @import { IdentityNumber } from "@scrbrd/policy/identity-number" */
import { EXCEL_SEP, parseCsv, mapRows, asText, asDate, asInt, asOneOf, asEmail, asPhone } from "./csv.mjs";
/** @import { Pool, Db, Handler, ApiRequest, RawResponse, DressedError } from "../api-types.mjs" */
/** @import { ColumnSpec, RowError } from "./csv.mjs" */
// A caught error is `any` to the checker (CaughtError in api-types.mjs).

/**
 * One kind of file a school may send. Row values are `any`: they are what the
 * column parsers returned, keyed by column.
 * @typedef {object} ImportDef
 * @property {string} table
 * @property {string} label
 * @property {boolean} [needsSchool]
 * @property {string} [shut]  asked once, before any row: a row saying `shut` refuses the file
 * @property {Record<string, ColumnSpec>} spec
 * @property {string[]} template
 * @property {string} [example]
 * @property {string} find
 * @property {string} [insert]
 * @property {string} [update]
 * @property {(school: string | undefined, v: Record<string, any>) => unknown[]} [params]
 * @property {(v: Record<string, any>, existing: any) => ({ ok: true, warning?: string, column?: undefined, message?: undefined }
 *                                                          | { ok: false, column: string, message: string, warning?: undefined })} [resolve]
 * @property {string} [joinedOn]  SQL setting app.effective_on for the row's write, from
 *                                 ($1) whether the row is already on the books and ($2) the
 *                                 file's date or null: the day db/08's trigger dates a
 *                                 membership the row opens (db/117).
 * @property {string} [mayImport]  SQL answering one boolean `ok` for the school ($1): may this
 *                                 caller import this kind at all. Asked once, before any row.
 * @property {string} [setup]      SQL run once, in the file's transaction, before any row.
 * @property {Record<string, { column: string, message: string, notOffice?: string }>} [refusals]
 *                                 A database refusal by its message, as the row's error
 *                                 (`notOffice`: the words for a caller who is not the office).
 * @property {string} [office]     SQL answering one boolean `office` for the school ($1),
 *                                 asked once: is this caller the school office (db/172).
 * @property {boolean} [identity]  db/232: the kind carries an identity number, which is sealed
 *                                 and matched by the keeper and never written by `insert` or `update`.
 * @property {string} [bornOnRecord] SQL for a boy already on the books ($1 his id): `born`, his
 *                                 date as the caller may read it (YYYY-MM-DD, or NULL), for a
 *                                 line that carries the same one (db/176, Kameel 26 Nov, Q2).
 * @property {boolean} [adults]    db/173: a line whose first date makes him 18 today is the
 *                                 office's; anyone else's is left out, with the one sentence.
 *                                 The office's lines that make him 18 today or within 60 days
 *                                 are listed, and its commit needs its tick of them
 *                                 (`adultsChecked`, the hash the dry run gave for those lines);
 *                                 only a ticked line counts as the office's checked date
 *                                 (Kameel, 26 Nov 2026, Q1).
 * @property {(client: Db, school: string | undefined, v: Record<string, any>,
 *             file: Map<string, any>, line: number, office: boolean) => Promise<RowOutcome>} [apply]
 *                                 One row, written its own way. Used instead of find/insert/update.
 *                                 `office`: the kind's own `office` answer for the file.
 */

/**
 * What one row came to. `did` is what was (or, on a dry run, would be) done.
 * @typedef {{ ok: true, did: "insert" | "update" | "unchanged", warning?: RowError }
 *         | { ok: false, column: string | null, message: string }} RowOutcome
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The link vocabulary for a guardian (assignment_subject.relationship, db/00), less 'self' and 'enquiry'. */
export const GUARDIAN_RELATIONSHIPS = Object.freeze(["parent", "guardian", "grandparent", "sibling", "other"]);

/** A name as the import compares two: trimmed, runs of spaces closed, case ignored. */
const norm = (/** @type {unknown} */ s) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** enrol_person()'s refusals (db/08, db/62), in the office's words. */
/** @type {Record<string, string>} */
export const ENROL_REFUSAL = {
  not_permitted: "not permitted at this school",
  player_is_an_adult: "he is eighteen; guardian access ends at eighteen and a new link is never made for an adult",
  player_date_of_birth_required: "his date of birth is not on his record; add it in Squad, then import this line",
  email_belongs_to_another_school: "this email is an account at another school",
  email_invalid: "does not look like an email address",
  name_required: "guardian_name is required",
  player_not_at_that_school: "no player at this school is called that",
  no_such_player: "no player at this school is called that",
  // db/197 (16 Dec 2026)
  own_request: "you cannot give yourself a role; somebody else at the school does it",
  asks_from_own_account: "this person needs to ask for this role from their own account",
};
/** @type {Record<string, string>} */
const ENROL_REFUSAL_COLUMN = {
  player_is_an_adult: "player_full_name", player_date_of_birth_required: "player_full_name",
  player_not_at_that_school: "player_full_name", no_such_player: "player_full_name",
  email_belongs_to_another_school: "guardian_email", email_invalid: "guardian_email",
  name_required: "guardian_name",
  own_request: "guardian_email", asks_from_own_account: "guardian_email",
};

/** enrol_person()'s refusals about the boy or the guardian's name, not the address: their own words to anyone. */
const ABOUT_THE_LINE = new Set(["player_is_an_adult", "player_date_of_birth_required", "player_not_at_that_school",
                                "no_such_player", "player_required", "name_required"]);

/**
 * The guardians import's one sentence, to anyone but the office, for an
 * address it cannot use (R4, Kameel, 28 Oct 2026): it says nothing of whose.
 * @param {string} email
 */
export const unusableAddress = (email) =>
  `${email} cannot be used for this guardian. Leave this line out, or ask the school office.`;

/** How many groups under a side's a boy may be before the date is worth a second look: playing up two is ordinary. */
const YOUNG_BY = 3;
/** The ages an open side (1XI) is drawn from, a prep school's included. */
const OPEN_AGES = Object.freeze({ min: 10, max: 19 });

/**
 * A date of birth that does not fit the side on the same line, as a sentence;
 * null when it does, or when either is not there. A second look and never a
 * refusal: whether he may play is asked when he is picked.
 * @param {unknown} born YYYY-MM-DD @param {unknown} team @param {string} today YYYY-MM-DD, the school's day
 */
export function sideAgeWarning(born, team, today) {
  const t = parseTeam(team);
  // The season in hand: from 2 December the one about to begin, as the Season list has it.
  const year = seasonInHand(today).season;
  const age = t && born ? ageAtCutoff(String(born), `${year}-01-01`, "school") : null;
  if (!t || age === null) return null;
  const group = ageGroupOf(String(born), `${year}-01-01`, "school") ?? age;
  const [is, { min, max }] = t.kind === "open" ? [age, OPEN_AGES] : [group, { min: t.age - YOUNG_BY + 1, max: t.age }];
  if (is >= min && is <= max) return null;
  return `${born} makes him ${age < 1 ? "under 1" : age} on 1 January ${year}, which is ${is > max ? "old" : "young"} for the ${team}. `
    + "Check the year and the side. It is not refused.";
}

/**
 * A date of birth in the players import for a boy already on the roster,
 * from anyone but the school office: one sentence whatever is on his record.
 */
export const BORN_ON_ROSTER_IS_THE_OFFICE =
  "A date of birth for a boy already on the roster is the school office's to record. Leave born blank on this line, and put no in different_boy.";

/**
 * A line's identity number (db/232): read and checked, or why not; and who at
 * the school has it already, whatever his name there.
 * @typedef {{ id?: IdentityNumber, refused?: string, has?: OtherBoy }} LineNumber
 */

/** The boys of one name, by side and squad number: "1XI, no. 7; U15A". @param {any[]} rows */
const sidesOf = (rows) => rows.map((r) => [r.team_code ?? "no side", r.squad_no != null ? `no. ${r.squad_no}` : null].filter(Boolean).join(", ")).join("; ");

/**
 * Which boy of this name a line means (Kameel, 24 Dec 2026: two boys of one
 * name never have one joint record). `rows` comes back with the one he is, or
 * empty for a new boy. A date of birth decides between two; the name never
 * does. A caller who is not the office is compared with the date only as he
 * may read it (`bornOnRecord`), so an answer tells him nothing new.
 *
 * A NUMBER SAYS IT FIRST (db/232). The boy who has the line's number is him. A
 * boy of the name whose own number is another is not, when their birthdays differ
 * or the line says yes in different_boy; `apart` then says the two share both.
 * @param {Db} client @param {ImportDef} def @param {any[]} rows @param {Record<string, any>} v @param {boolean} office @param {LineNumber} [n]
 * @returns {Promise<{ rows: any[], apart?: boolean, refused?: undefined } | { rows?: undefined, refused: { column: string, message: string } }>}
 */
async function whichBoy(client, def, rows, v, office, n) {
  if (n?.has) {
    const him = rows.filter((r) => r.id === n.has?.playerId);
    return him.length ? { rows: him } : { refused: { column: "id_number", message: numberTwiceWords(n.has) } };
  }
  if (!rows.length || !def.bornOnRecord) return { rows };
  const different = v.different_boy === "yes";
  if (n?.id) {
    const known = new Set((await client.query(`select identity_numbers_known($1::uuid[], $2, $3) as p`,
      [rows.map((r) => r.id), n.id.kind, n.id.country])).rows.map((r) => r.p));
    const born = n.id.carriesBorn ?? v.born ?? null;
    const others = rows.filter((r) => known.has(r.id) && (different || (born && r.born && r.born !== String(born))));
    const left = rows.filter((r) => !others.includes(r));
    if (others.length && !left.length) return { rows: [], apart: others.some((r) => r.born === String(born)) };
    rows = left;
  }
  // SCRBRD's own id, from an exported roster sent back: the one certain match.
  const exact = v.id ? rows.filter((r) => r.id === v.id) : [];
  if (exact.length) return { rows: exact };
  const dob = resolveBirthDate({ born: v.born, idNumber: v.id_kind == null || v.id_kind === "sa_id" ? v.id_number : null });
  // A date the line has wrong is its own refusal (`resolve`), not a question about him.
  if (rows.length === 1 && !different && !dob.ok && dob.reason !== "date_of_birth_required") return { rows };
  const his = dob.ok ? dob.born : null;
  if (rows.length === 1 && !different) {
    // One boy of the name, and the name alone never says it is him: a date of
    // birth does, or "no" in different_boy, the office's word that it is the
    // same boy. A date that is not his is refused further on, by its own rule.
    if (v.different_boy === "no" || (his && (!office || rows[0].born))) return { rows };
    return { refused: { column: his ? "different_boy" : "born",
      message: `${v.full_name} is already at the school (${sidesOf(rows)})` + (his ? ", with no date of birth on record. " : ". The name alone does not say this line is him. ")
        + (his ? "If this is the same boy, put no in different_boy. If it is another boy of the same name, record the first boy's date of birth before adding him."
               : "Put his date of birth on this line, or put no in different_boy if it is the same boy. For another boy of the same name, put his own date of birth and yes in different_boy.") } };
  }
  const same = [];
  for (const r of rows) {
    const known = office ? r.born : (await client.query(def.bornOnRecord, [r.id])).rows[0]?.born ?? null;
    if (his && known === his) same.push(r);
  }
  if (same.length === 1) return { rows: same };
  const sides = sidesOf(rows);
  if (same.length || !different) {
    return { refused: { column: his ? "full_name" : "born",
      message: `more than one player at this school is called ${v.full_name} (${sides}). ` + (same.length
        ? "Two of them have this date of birth, so change him on his own page."
        : "By name alone the import cannot tell them apart. Put the date of birth of the one you mean on this line. For a new boy of the same name, also put yes in different_boy.") } };
  }
  if (!his) return { refused: { column: "born", message: `A different boy called ${v.full_name} needs his own date of birth on this line.` } };
  if (rows.some((r) => !r.born)) {
    return { refused: { column: "full_name",
      message: `The ${v.full_name} already here (${sides}) has no date of birth on record. Record his first, so the two can be told apart.` } };
  }
  return { rows: [] };
}

/**
 * What may be imported, and how each column is read.
 *
 * A DECLARATION RATHER THAN A HANDLER PER KIND, so adding fixtures later is a
 * spec and a template and no new code path — and so the columns a school is
 * told to send are the columns the parser actually reads. Two lists would
 * drift, and the symptom is a support conversation about a column that is
 * spelled right.
 *
 * Note what is NOT here: address, guardian, height, weight. Those
 * are on the player table and importable in principle, and they are left out
 * of the first cut deliberately — a school's first bulk load should be the
 * roster, not every sensitive field about four hundred children in one
 * unvalidated file. Adding them is a decision with a name on it.
 */
/** @type {Record<string, ImportDef>} */
export const IMPORTS = {
  players: {
    table: "player",
    label: "Players",
    // The school is NOT a column. It comes from the request, once, and the
    // policy checks it once — a per-row school would let one file write into
    // several tenants and would make the refusal message per-row noise.
    needsSchool: true,
    spec: {
      full_name:     { required: true, parse: asText(120) },
      team_code:     { parse: asText(8) },
      squad_no:      { parse: asInt({ min: 1, max: 99 }) },
      // The vocabulary the rest of the system uses, not a plausible-looking
      // one. The first version of this line said "wicketkeeper", which no
      // other file in the repository has ever said — the schema comment and
      // the seeded rows both say "keeper", and a round trip through export and
      // import reported every keeper in the school as invalid. An import is
      // the one place that reads a vocabulary back in, so it is the place that
      // discovers when the vocabulary was guessed.
      playing_role:  { parse: asOneOf(["batter", "bowler", "allrounder", "keeper"]) },
      // Closed, the same way playing_role is: R/L is what every screen that
      // renders a hand or an arm compares against, and 'RHB'/'right-handed'
      // read plausibly here and broke every one of those comparisons
      // silently once before. asOneOf fails loud on a spreadsheet's own
      // spelling rather than guessing at it.
      batting_style: { parse: asOneOf(["R", "L"]) },
      bowling_arm:   { parse: asOneOf(["R", "L"]) },
      // Pace or spin, not the arm — a left-arm quick and a left-arm spinner
      // share bowling_arm and differ only here.
      bowling_style: { parse: asOneOf(["F", "M", "S"]) },
      // A date of birth is REQUIRED for a new player, and either column can
      // supply it — an SA ID number's first six digits are the birthday, so a
      // school working from a class list that carries ID numbers does not have
      // to type it twice. Enforced per row below, not here, because the rule
      // is "one of these two", which a per-column `required` cannot say.
      born:          { parse: asDate },
      id_number:     { parse: asText(20) },
      // db/232: what the number is from. Blank is a South African ID.
      id_kind:       { parse: asOneOf(Object.keys(IDENTITY_KINDS)) },
      id_country:    { parse: asText(2) },
      email:         { parse: asEmail },
      phone:         { parse: asPhone },
      hometown:      { parse: asText(80) },
      // The day he joined the side the row names, when the school knows it.
      // Not a player column: it dates the membership db/08's trigger writes.
      // Blank, a NEW boy's first side is dated from the season's start, and a
      // boy already on the books moved by the file is dated today, as before
      // (Kameel, 22 October 2026; db/117's import_joined_on()).
      joined_on:     { parse: asDate },
      // For a line whose name is already somebody's here (Kameel, 24 Dec
      // 2026): "yes" says "A different boy", "no" says the same boy.
      different_boy: { parse: asOneOf(["yes", "no"]) },
      // SCRBRD's own id, as an exported roster carries it; not on the template.
      // Anything else in a column called id is the school's, and is not read.
      id:            { parse: (s) => (UUID.test(s) ? s.toLowerCase() : null) },
    },
    // The template a school is given. Exactly the columns above, in an order
    // that reads like a team sheet rather than like a table definition.
    template: ["full_name", "team_code", "squad_no", "playing_role",
               "batting_style", "bowling_arm", "bowling_style", "born", "id_number",
               "email", "phone", "hometown", "joined_on", "different_boy", "id_kind", "id_country"],
    // One value per template column, each one the parser accepts. The route's
    // old fallback row had ten values for twelve columns and spelled the hand
    // "right", so a school that copied it got four errors on its first line.
    // csv.test.mjs reads this row through the spec, so the two cannot drift.
    example: "A Botha,1XI,7,batter,R,R,M,2011-04-07,,,,,,,,",
    /**
     * One row, matched on the name — and refusing to guess when it cannot.
     *
     * A school's spreadsheet has no SCRBRD id in it; that is the point of an
     * import. So the only key available is the name, and re-running a file has
     * to update the boys already there rather than duplicate them.
     *
     * WHAT THIS DOES NOT DO IS ADD A UNIQUE CONSTRAINT ON THE NAME. That was
     * the first version and it is a claim about the world that is not true:
     * two boys called A Botha at one school is unusual and it happens, and a
     * schema that forbade it would make the second one unenterable by any
     * route — a bulk-import convenience deciding who may exist.
     *
     * Instead the match is explicit and ambiguity is an ERROR ON THAT ROW.
     * Nought found is an insert. One found is him only if the line's date of
     * birth is his, or the line says "no" in different_boy; the name alone is
     * held. Two or more, and the date of birth says which; without one the row
     * is refused, naming the sides they play for. `different_boy` = yes on a line whose date of
     * birth is nobody's here is a new boy of the same name (whichBoy()).
     */
    // `born` comes back too, because the birth-date rule differs between an
    // insert and an update: a file that carries only names and teams must not
    // be refused for a boy whose birthday was typed in by hand last term.
    find: `select id, to_char(born, 'YYYY-MM-DD') as born, team_code, squad_no from player
            where school_id = $1 and player_name_key(full_name) = player_name_key($2)
            order by team_code nulls last, squad_no nulls last, id`,
    insert: `insert into player (school_id, full_name, team_code, squad_no, playing_role,
                                 batting_style, bowling_arm, bowling_style, born,
                                 email, phone, hometown)
             values ($1, btrim($2), $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
             returning id`,
    // coalesce on every column, so a file that carries only names and teams
    // does not blank the birthdays somebody typed in by hand last term. A
    // blank cell in a CSV means "not in this file", never "delete this".
    //
    // A birthday the file CHANGES is a correction, not an overwrite (Kameel,
    // 20 Nov 2026: "The office corrects it; every change is audited"; 25 Nov:
    // a correction carries its reason). The statement is the same; db/172's
    // trigger on the column decides: a recorded date is not changed by a file
    // at all (it is corrected on Edit Profile, with a reason), a missing date
    // must agree with the ID number on his record, and every date the file
    // writes is recorded in player_born_change as 'import'. Each refusal is
    // that row's error (`refusals` below), and the file commits nothing.
    update: `update player
                -- full_name and school_id are both referenced deliberately.
                -- Postgres infers a parameter's type from its use, so an
                -- UPDATE that took the same eleven parameters and mentioned
                -- only nine of them failed with "could not determine data
                -- type of parameter $1" — on the SECOND run of a file, which
                -- is the run a school actually does.
                --
                -- Both earn their place. Rewriting full_name to the file's
                -- spelling is what makes the import canonical: the match is on
                -- the lowered, trimmed name, so "a botha" and "A Botha" find
                -- the same boy and the file decides how it is written. And the
                -- school_id in the WHERE is a tenancy guard on a statement
                -- that would otherwise trust an id from a lookup.
                set full_name = btrim($2),
                    team_code = coalesce($3, team_code),
                    squad_no = coalesce($4, squad_no),
                    playing_role = coalesce($5, playing_role),
                    batting_style = coalesce($6, batting_style),
                    bowling_arm = coalesce($7, bowling_arm),
                    bowling_style = coalesce($8, bowling_style),
                    born = coalesce($9, born),
                    -- No ID number: that is the keeper's to write (db/232). A
                    -- file's fills one that is missing and never replaces one.
                    email = coalesce($10, email),
                    phone = coalesce($11, phone),
                    hometown = coalesce($12, hometown)
              where id = $13 and school_id = $1 returning id`,
    // Asked before each row's write, so the membership the row opens carries
    // the day the school gives, or the season's start for a new boy. Set for
    // every row: the setting lives for the whole file's transaction, and a
    // row with no date must not inherit the previous row's.
    joinedOn: `select set_config('app.effective_on', coalesce(import_joined_on($1, $2)::text, ''), true)`,
    // How db/172's record names a date this file writes: 'import'. For the
    // whole file's transaction; a label, never an authority.
    setup: `select set_config('app.born_how', 'import', true)`,
    office: `select player_born_office($1::uuid) as office`,
    // His date on record as this caller may read it (player_masked: his age
    // to a reader of it, NULL to anyone else), for a line that carries the
    // same one (Kameel, 26 Nov 2026, Q2).
    bornOnRecord: `select to_char(m.born, 'YYYY-MM-DD') as born from player_masked m where m.id = $1`,
    identity: true,
    refusals: {
      id_number_disagrees_with_date_of_birth: { column: "born",
        message: "The ID number on his record carries a different date of birth. One of them belongs to somebody else; " +
                 "the office can check it against his documents.",
        // Review N1: nothing about an ID number on file to one who may not read it.
        notOffice: `${BIRTH_DATE_MESSAGE.born_needs_the_office} Leave born blank on this line.` },
      born_correction_is_the_office: { column: "born",
        message: `${BIRTH_DATE_MESSAGE.born_correction_is_the_office} Leave born blank on this line, or ask the office.` },
      // A recorded date is corrected from Edit Profile, with its reason (Kameel,
      // 25 Nov 2026; db/172 review B S1): a file fills a missing date only.
      born_correction_needs_a_reason: { column: "born",
        message: "A date of birth already on record is corrected from Edit Profile, with a reason. Leave born blank on this line, and put no in different_boy. " +
                 "If this is another boy of the same name, put yes in different_boy." },
      same_name_same_birth: { column: "full_name", message: "A boy of this name and this date of birth is already on the roster. That is the same boy." },
      id_number_change_is_the_office: { column: "id_number",
        message: `${BIRTH_DATE_MESSAGE.id_number_change_is_the_office} Leave id_number blank on this line.` },
      // db/173. Both are decided on the line before the database is asked
      // (below); these are the database's own words for the same, should
      // the two ever disagree on a day.
      born_needs_the_office: { column: "born", message: BIRTH_DATE_MESSAGE.born_needs_the_office },
      id_number_needs_the_office: { column: "id_number",
        message: `${BIRTH_DATE_MESSAGE.id_number_needs_the_office} Leave id_number blank on this line.` },
    },
    adults: true,
    params: (school, v) => [school, v.full_name, v.team_code, v.squad_no, v.playing_role,
                            v.batting_style, v.bowling_arm, v.bowling_style, v.born,
                            v.email, v.phone, v.hometown],

    /**
     * The one rule a per-column spec cannot express: born OR id_number, and
     * they must agree when both arrive.
     *
     * Per row rather than per file, so a load of four hundred children reports
     * "line 84: a date of birth is required" for the twelve rows missing one
     * and commits nothing — the office fixes twelve cells rather than being
     * told the file is bad.
     *
     * `existing` is the row already on the books, or null. A boy who already
     * has a birthday is not re-asked for it: the update coalesces, so a file
     * carrying only names and teams is a legitimate thing to send.
     */
    resolve: (v, existing) => {
      const dob = resolveBirthDate({ born: v.born, idNumber: v.id_kind == null || v.id_kind === "sa_id" ? v.id_number : null });
      if (!dob.ok) {
        if (dob.reason === "date_of_birth_required" && existing?.born) return { ok: true };
        return { ok: false, column: dob.field,
                 message: BIRTH_DATE_MESSAGE[dob.reason] ?? dob.reason };
      }
      v.born = dob.born;
      return { ok: true, warning: dob.warning };
    },
  },

  /**
   * Parents, against the boys already loaded (PILOT_LOAD.md gap 3). Kameel's
   * decision, 3 October 2026: the office vouches for every parent–child link
   * in the file, exactly as it vouches for one typed on Settings → People.
   *
   * SO EACH ROW IS POST /api/users, NOT A SHORTCUT ROUND IT. The write is
   * enrol_person(email, name, 'guardian', school, null, child) under the
   * importer's own identity: the same capability check (user.role.assign at
   * this school, and app_may_grant('guardian')), the same majority and
   * date-of-birth refusals, the same link — verified by the person importing,
   * consent pending, ended at eighteen where he has left school — and the
   * same record of who decided it (role_request.decided_by, the link's
   * verified_by and created_by). Consent stays the family's to give.
   *
   * THE ROLE IS NOT A COLUMN. Every row grants `guardian` and nothing else; a
   * file carrying a `role` column has it reported as a column not read.
   *
   * What the import adds to the one-at-a-time path is only what a file needs
   * and a screen does not: the child found by name with his side or his date
   * of birth (a name alone is held, and two who fit are refused), the same
   * line twice refused, one email under two names refused, an email that is
   * already somebody else's account (another name, or a pupil's own) refused,
   * and a link already in place left alone, so the file can be sent again.
   *
   * A CHILD UNDER A NEVER-PUBLIC MARK, or the subject of a safeguarding
   * concern, is linked exactly as the one-at-a-time path links him: enrolment
   * reads neither (the mark governs public pages, db/47; a concern is the
   * DSO's, db/57), and the importer, which may not read them either, does not
   * learn from a refusal that they exist.
   */
  guardians: {
    table: "assignment_subject",
    label: "Guardians",
    needsSchool: true,
    // A school that links parents from its family list (db/174) lists them there, and nowhere else:
    // there she proves herself with the child's date of birth, and here nobody would have looked.
    shut: "select links_at_once as shut from family_register_status($1)",
    spec: {
      player_full_name: { required: true, parse: asText(120) },
      // Which boy of that name: one of the two (Kameel, 24 Dec 2026: a boy is
      // never known by his name alone, and this line opens his record to her).
      player_team_code: { parse: asText(8) },
      player_born:      { parse: asDate },
      guardian_name:    { required: true, parse: asText(120) },
      guardian_email:   { required: true, parse: asEmail },
      // Required, so the office says what it is vouching for rather than the
      // import assuming it. Enrolment records every link as 'parent' today
      // (decide_role_request(), db/62), so that is the one value it can
      // write truthfully; the rest of the link vocabulary (db/00) is read,
      // and refused on its line rather than recorded as something it is not.
      relationship:     { required: true, parse: asOneOf(GUARDIAN_RELATIONSHIPS) },
    },
    template: ["player_full_name", "player_team_code", "player_born", "guardian_name", "guardian_email", "relationship"],
    example: "A Botha,1XI,2011-04-07,B Botha,b.botha@example.invalid,parent",
    // The players import's own match on the name.
    // `born` as this caller may read it (player_masked), so an answer about a
    // date tells him nothing new.
    find: `select p.id, p.team_code, p.squad_no, to_char(m.born, 'YYYY-MM-DD') as born
             from player p left join player_masked m on m.id = p.id
            where p.school_id = $1 and player_name_key(p.full_name) = player_name_key($2)
            order by p.team_code nulls last, p.squad_no nulls last, p.id`,
    // enrol_person()'s own first check, asked once for the file: a coach, or
    // another school's office, is told no once rather than on every line.
    // enrol_person() asks it again on every row and remains the authority.
    mayImport: `select (app_can('user.role.assign', $1::uuid, '*',
                                '00000000-0000-0000-0000-000000000000'::uuid,
                                '00000000-0000-0000-0000-000000000000'::uuid)
                        and app_may_grant('guardian')) as ok`,
    // Who reads a pupil's login address (Kameel, 28 Oct 2026, R4): the office
    // and the principal, guardian.link.manage at his school, as
    // app_user_email_seen() (db/118) asks it. To anyone else the import says
    // one thing for every address it cannot use.
    office: `select app_can('guardian.link.manage', $1::uuid, '*',
                            '00000000-0000-0000-0000-000000000000'::uuid,
                            '00000000-0000-0000-0000-000000000000'::uuid) as office`,
    apply: async (client, school, v, file, line, office) => {
      if (v.relationship !== "parent") {
        return { ok: false, column: "relationship",
          message: `enrolment records a parent link only, so a ${v.relationship} cannot be imported yet. ` +
                   "Leave this line out and raise it with Kameel." };
      }
      const email = /** @type {string} */ (v.guardian_email);
      const name = norm(v.guardian_name);

      // Within the file: the same line twice, and one email under two names.
      const pair = [email, norm(v.player_full_name), norm(v.player_team_code), v.player_born].filter(Boolean).join("|");
      if (file.has(pair)) {
        return { ok: false, column: null, message: `the same guardian and child is on line ${file.get(pair)}` };
      }
      const named = file.get(`email:${email}`);
      if (named && named.name !== name) {
        return { ok: false, column: "guardian_email",
          message: `${email} is ${named.as}'s on line ${named.line}; one email is one person` };
      }
      file.set(pair, line);
      if (!named) file.set(`email:${email}`, { name, as: v.guardian_name, line });

      // The child, matched as the players import matches.
      const found = await client.query(IMPORTS.guardians.find, [school, v.player_full_name]);
      if (!found.rowCount) {
        return { ok: false, column: "player_full_name",
          message: `no player at this school is called ${v.player_full_name}; ` +
                   "the name has to match his row in Squad, letter for letter" };
      }
      // His side or his date of birth says which boy; the name alone never does.
      const fits = v.player_team_code || v.player_born
        ? found.rows.filter((/** @type {any} */ r) => (!v.player_team_code || norm(r.team_code) === norm(v.player_team_code)) && (!v.player_born || r.born === v.player_born)) : [];
      if (fits.length !== 1) {
        const here = `${v.player_full_name} at this school: ${sidesOf(found.rows)}. `;
        return { ok: false, column: v.player_born ? "player_born" : "player_team_code",
          message: here + (fits.length ? "More than one is on that side. Put his date of birth in player_born, or link this one on Settings → People."
            : v.player_team_code || v.player_born ? "None of them fits the side and date of birth on this line, as you may read them."
            : "The name alone does not say which boy this guardian belongs to. Put his side in player_team_code or his date of birth in player_born.") };
      }
      const child = fits[0].id;
      const twice = file.get(`child:${email}|${child}`);
      if (twice) return { ok: false, column: null, message: `the same guardian and child is on line ${twice}` };
      file.set(`child:${email}|${child}`, line);

      // The account this email already opens, if the importer may see it
      // (People shows the same). One at another school is enrolment's own
      // refusal below.
      const acct = (await client.query(
        `select id, name, player_id from app_user where lower(email) = $1`, [email])).rows[0];
      // R4 (Kameel, 28 Oct 2026): whose an address is, a pupil's above all, is
      // the office's to be told. Anyone else reads one sentence for every
      // address the import cannot use: a pupil's own, another person's, or an
      // account at another school.
      if (acct?.player_id) {
        return { ok: false, column: "guardian_email",
          message: office ? `${email} is a pupil's own account, not a guardian's` : unusableAddress(email) };
      }
      if (acct && norm(acct.name) !== name) {
        return { ok: false, column: "guardian_email",
          message: office ? `${email} is already ${acct.name}'s account; one email is one person` : unusableAddress(email) };
      }
      if (acct) {
        // A link already in place is left as it is, so the file can be sent
        // twice. enrolment would write a second one beside it.
        const link = (await client.query(
          `select s.verification_state from assignment_subject s
             join role_assignment a on a.id = s.assignment_id
            where a.person_id = $1 and a.school_id = $2 and a.role = 'guardian' and a.active
              and s.player_id = $3 and s.verification_state in ('pending', 'verified')
              and (s.valid_until is null or s.valid_until > sa_today())
            limit 1`, [acct.id, school, child])).rows[0];
        if (link?.verification_state === "verified") return { ok: true, did: "unchanged" };
        if (link) {
          return { ok: false, column: null,
            message: `${v.guardian_name} has asked to be linked to ${v.player_full_name} and is waiting; ` +
                     "verify that request on Settings → People rather than importing a second link" };
        }
      }

      const r = (await client.query(`select * from enrol_person($1, $2, 'guardian', $3, null, $4, $5)`,
        [email, v.guardian_name, school, child, "guardians import"])).rows[0];
      if (!r?.ok) {
        const reason = r?.reason || "refused";
        // To anyone but the office, every refusal that is not about the boy or
        // the name is about the address, and reads the one sentence (R4).
        if (!office && !ABOUT_THE_LINE.has(reason)) {
          return { ok: false, column: "guardian_email", message: unusableAddress(email) };
        }
        return { ok: false, column: ENROL_REFUSAL_COLUMN[reason] ?? null,
                 message: ENROL_REFUSAL[reason] ?? reason };
      }
      return { ok: true, did: "insert" };
    },
  },
};


/**
 * The identity numbers a file carries, by its line.
 * @param {Pool} pool @param {string} secret @param {string | undefined} bearer @param {string} school
 * @param {{ line: number, values: Record<string, any> }[]} rows @param {IdentityKeeper} numbers
 * @returns {Promise<Map<number, LineNumber>>}
 */
async function numbersOf(pool, secret, bearer, school, rows, numbers) {
  /** @type {Map<number, LineNumber>} */ const out = new Map();
  /** @type {Map<string, number>} */ const seen = new Map();
  for (const { line, values: v } of rows) {
    if (!v.id_number) continue;
    try {
      const id = numbers.read({ idNumber: v.id_number, idKind: v.id_kind, idCountry: v.id_country });
      if (!id) continue;
      const key = `${id.kind} ${id.country} ${id.number}`;
      if (seen.has(key)) out.set(line, { refused: `${IDENTITY_MESSAGE.number_twice_in_file} It is on line ${seen.get(key)} too.` });
      else { seen.set(key, line); out.set(line, { id }); }
    } catch (/** @type {any} */ e) {
      out.set(line, { refused: IDENTITY_MESSAGE[e.message] ?? BIRTH_DATE_MESSAGE[e.message] ?? "That ID number can't be read." });
    }
  }
  const asked = [...out.values()].filter((n) => n.id);
  if (!asked.length) return out;
  try {
    const has = await runAsPrincipal(pool, secret, bearer, (client) =>
      numbers.who(client, school, asked.map((n) => /** @type {IdentityNumber} */ (n.id)), "import"));
    asked.forEach((n, i) => { const him = has.get(i); if (him) n.has = him; });
  } catch (/** @type {any} */ e) {
    // Not the office: each line says so below. A key that doesn't match the
    // numbers on record: none can be matched, so none is kept.
    if (e?.message === "identity_key_wrong") asked.forEach((n) => { n.refused = IDENTITY_MESSAGE.key_wrong; });
    else if (e?.code !== "42501") throw e;
  }
  return out;
}

/**
 * Read a file and say what would happen, or make it happen.
 *
 * Returns the same shape either way — counts, per-row errors, unknown columns —
 * so a client renders one report and the only difference is a word.
 * @param {Pool} pool @param {string} secret
 * @param {string | undefined} bearer  the Authorization header, as sent
 * @param {string | undefined} kind
 * @param {{ csv?: unknown, schoolId?: string, commit?: unknown, adultsChecked?: unknown }} body  the request body as sent;
 *   `adultsChecked`: the office's tick, the hash of the lines it has checked (db/173)
 * @param {IdentityKeeper} numbers
 */
export async function runImport(pool, secret, bearer, kind, { csv, schoolId, commit, adultsChecked }, numbers) {
  const def = Object.hasOwn(IMPORTS, /** @type {string} */ (kind)) ? IMPORTS[/** @type {string} */ (kind)] : undefined;   // an absent kind finds nothing, as "undefined"
  if (!def) { const e = /** @type {DressedError} */ (new Error("unknown_import")); e.status = 404; throw e; }
  if (def.needsSchool && !(typeof schoolId === "string" && UUID.test(schoolId))) {
    const e = /** @type {DressedError} */ (new Error("school_required")); e.status = 400; throw e;
  }
  if (typeof csv !== "string" || !csv.trim()) {
    const e = /** @type {DressedError} */ (new Error("csv_required")); e.status = 400; throw e;
  }

  const parsed = parseCsv(csv);
  const { rows, errors, unknown } = mapRows(parsed, def.spec);

  // Every number in the file is read and matched once, before the file's own
  // transaction and in one that commits: a dry run writes nothing, and that the
  // numbers were compared stays in the use log. The office's; from anyone else
  // the lines are refused below, unread.
  /** @type {Map<number, LineNumber>} */
  const lineNumber = def.identity ? await numbersOf(pool, secret, bearer, String(schoolId), rows, numbers) : new Map();

  // A FILE WITH ANY ERROR IS NEVER COMMITTED, even when asked. The caller
  // cannot opt into a partial load — that is the whole safety property, and
  // making it a flag would mean somebody sets the flag.

  return runAsPrincipal(pool, secret, bearer, async (client) => {
    // A kind that says who may import it asks once, before any row: a caller
    // with no authority at this school is refused the file, not every line.
    if (def.mayImport) {
      const may = (await client.query(def.mayImport, [schoolId])).rows[0];
      if (!may?.ok) { const e = /** @type {DressedError} */ (new Error("not_permitted")); e.status = 403; throw e; }
    }
    if (def.shut && (await client.query(def.shut, [schoolId])).rows[0]?.shut === true) {
      const e = /** @type {DressedError} */ (new Error("use_the_family_list")); e.status = 409; throw e;
    }
    if (def.setup) await client.query(def.setup);
    const office = def.office ? (await client.query(def.office, [schoolId])).rows[0]?.office === true : false;
    // The school's day, as the database's trigger reads it (sa_today()).
    const days = def.adults ? (await client.query(
      `select to_char(sa_today(), 'YYYY-MM-DD') as d, to_char(sa_today() + 60, 'YYYY-MM-DD') as soon`)).rows[0] : null;
    const today = days?.d ?? null, soon = days?.soon ?? null;
    // The office's tick, sent with the commit: the hash of the lines it was
    // shown. A ticked line is written as checked (app.born_ticked); if the
    // file's lines turn out to hash otherwise, nothing is committed.
    const tickSent = office && typeof adultsChecked === "string" && adultsChecked.length > 0;
    let inserted = 0, updated = 0, unchanged = 0;
    // db/173: the lines whose first date makes a boy 18 today, and, for a
    // caller who is not the office, the lines left out for that reason.
    /** @type {{ line: number, fullName: string, born: string, ofAgeOn: string, now: boolean }[]} */
    const adults = [];
    /** @type {RowError[]} */
    const leftOut = [];
    // What a kind's apply() remembers across the file's rows.
    /** @type {Map<string, any>} */
    const file = new Map();
    /** @type {RowError[]} */
    const refused = [];
    // Not refusals: a row that went in and is worth a second look. Kept apart
    // from `refused` so a warning can never be mistaken for a rejected row.
    /** @type {RowError[]} */
    const warnings = [];

    await client.query("SAVEPOINT bulk");
    for (const { line, values } of rows) {
      try {
        if (def.apply) {
          const out = await def.apply(client, schoolId, values, file, line, office);
          if (!out.ok) refused.push({ line, column: out.column, message: out.message });
          else {
            if (out.warning) warnings.push(out.warning);
            if (out.did === "insert") inserted += 1;
            else if (out.did === "update") updated += 1;
            else unchanged += 1;
          }
          await client.query("RELEASE SAVEPOINT bulk");
          await client.query("SAVEPOINT bulk");
          continue;
        }
        // The lookup runs under the caller's own row-level security too, so a
        // name they may not read comes back as "none found" and they attempt
        // an insert — which the INSERT policy then refuses. That is the right
        // order: the refusal comes from the policy, and this path never learns
        // whether the row it could not see exists.
        const called = (await client.query(def.find, [schoolId, values.full_name])).rows;
        const number = lineNumber.get(line);
        const which = await whichBoy(client, def, called, values, office, office && !number?.refused ? number : undefined);
        if (which.refused) { refused.push({ line, ...which.refused }); continue; }
        const found = { rows: which.rows, rowCount: which.rows.length };
        // The per-row rule runs HERE rather than at parse time, because it
        // needs to know whether this boy is already on the books: an update
        // coalesces, so a file carrying only names must not be refused for a
        // birthday that was typed in last term.
        //
        // It mutates `values`, so def.params() runs only afterwards — a copy
        // taken before the birthday was resolved from an ID number would
        // write the row without one.
        // An ID number in the file for a boy already on the books (db/172
        // review S1, N1): the office's alone, and only where his record has
        // none or the same one. Anyone else is told so whatever is on file,
        // so the answer says nothing about it.
        // A new boy's ID number is the office's too (db/173; Kameel, 25 Nov
        // 2026: an ID number, first or not, is the office's to write), in the
        // same words.
        if (def.identity && found.rowCount === 0 && values.id_number && !office) {
          refused.push({ line, column: "id_number",
            message: "An ID number is the school office's to record. Leave id_number blank on this line." });
          continue;
        }
        // A date of birth for a boy already on the roster, from anyone but
        // the office: refused on its line before the database is asked, in one
        // sentence whatever is on his record (a date or none, an ID number or
        // none). The ID number on file is the office's alone to read (the map,
        // A3; Kameel, 25 Nov 2026: an ID number is the office's to write), and
        // a recorded date is the office's to change (Kameel, 20 Nov 2026), so
        // the answer to anyone else may depend on neither. Except (Kameel,
        // 26 Nov 2026, Q2) a line whose date is the one on his record, as this
        // caller may read it, so a roster file can be sent again: it passes,
        // and writes nothing to his date. To one who may not read his age the
        // record reads no date, and every line is refused alike.
        if (def.adults && def.bornOnRecord && found.rowCount === 1 && values.born && !office) {
          const onRecord = (await client.query(def.bornOnRecord, [found.rows[0].id])).rows[0]?.born ?? null;
          if (onRecord === null || onRecord !== String(values.born)) {
            refused.push({ line, column: "born", message: BORN_ON_ROSTER_IS_THE_OFFICE });
            continue;
          }
          values.born = null;
        }
        if (def.identity && found.rowCount === 1 && values.id_number && !office) {
          refused.push({ line, column: "id_number",
            message: "An ID number for a boy already on the roster is the school office's to record. Leave id_number blank on this line." });
          continue;
        }
        if (number?.refused) { refused.push({ line, column: "id_number", message: number.refused }); continue; }
        const checked = def.resolve ? def.resolve(values, found.rows[0] ?? null) : /** @type {{ ok: true, warning?: undefined }} */ ({ ok: true });
        if (!checked.ok) {
          refused.push({ line, column: checked.column, message: checked.message });
          continue;
        }
        // db/173: a first date (a new boy, or one with no date on record)
        // that makes him 18 today, or within 60 days. Decided here, before the
        // database is asked, so the answer is the same whatever is on file.
        // 18 today: the office's on its tick, anyone else's left out of the
        // file. Within 60 days: the office's tick makes it its checked date;
        // anyone else's goes in, for "Coming of age".
        let ticked = false;
        if (def.adults && today && soon && values.born && !found.rows[0]?.born && isEighteenOn(String(values.born), String(soon))) {
          const now = isEighteenOn(String(values.born), String(today));
          if (office) {
            adults.push({ line, fullName: String(values.full_name), born: String(values.born), ofAgeOn: majorityOn(String(values.born)), now });
            ticked = tickSent;
          } else if (now) {
            leftOut.push({ line, column: "born", message: BIRTH_DATE_MESSAGE.born_needs_the_office });
            continue;
          } else {
            warnings.push({ line, column: "born",
              message: `He turns 18 on ${majorityOn(String(values.born))}. The school office will be asked to confirm this date.` });
          }
        }
        const odd = def.adults && today ? sideAgeWarning(values.born, values.team_code, today) : null;
        if (odd) warnings.push({ line, column: "born", message: odd });
        if (def.adults) await client.query(`select set_config('app.born_ticked', $1, true)`, [ticked ? "on" : ""]);
        if (checked.warning) {
          warnings.push({ line, column: "id_number",
                          message: BIRTH_DATE_MESSAGE[checked.warning] ?? checked.warning });
        }
        const resolved = /** @type {NonNullable<ImportDef["params"]>} */ (def.params)(schoolId, values);
        if (def.joinedOn) await client.query(def.joinedOn, [found.rowCount === 1, values.joined_on ?? null]);
        if (def.identity) await client.query(`select set_config('app.new_boy_number', $1, true)`,
          [which.apart && number?.id ? `${number.id.kind} ${number.id.country}` : ""]);
        const r = found.rowCount === 1
          ? await client.query(/** @type {string} */ (def.update), [...resolved, found.rows[0].id])
          : await client.query(/** @type {string} */ (def.insert), resolved);
        if (!r.rowCount) {
          // No row and no error is the policy declining silently.
          refused.push({ line, column: null, message: "not permitted at this school" });
        } else {
          if (number?.id) await numbers.put(client, { playerId: r.rows[0].id, schoolId: String(schoolId), id: number.id, given: "import" });
          if (found.rowCount === 1) updated += 1;
          else inserted += 1;
        }
      } catch (/** @type {any} */ e) {
        // 42501 is the policy; everything else is a constraint the CSV could
        // not know about. Both are reported against the line in their file.
        // A refusal the kind names (db/172's, on a birthday) is read first:
        // its own words, on its own column.
        const named = BORN_REFUSED_BY_DB.includes(e.message) ? def.refusals?.[e.message]
          // The keeper's own refusals (db/232), which carry a status and no SQLSTATE.
          : e.message === "number_on_file" ? { column: "id_number", message: "His record already carries a different ID number. A file does not replace it; check it against his documents. "
              + "If this is another boy of the same name, put yes in different_boy." }
          : !e.code && typeof e.status === "number" ? { column: "id_number", message: e.other ? numberTwiceWords(e.other) : IDENTITY_MESSAGE[e.message] ?? BIRTH_DATE_MESSAGE[e.message] ?? "That ID number was not kept." }
          : undefined;
        // Never a Postgres `detail`, which for a constraint can list the
        // failing row's columns: the message alone (a constraint's name, or
        // the database's own sentence for the line).
        refused.push(named ? { line, column: named.column, message: (!office && "notOffice" in named && named.notOffice) || named.message } : { line, column: null,
          message: e.code === "42501" ? "not permitted at this school"
                 : (e.message || `refused by the database (${typeof e.code === "string" ? e.code : "error"})`) });
        // The savepoint has to be rolled back before the transaction will
        // accept another statement — without this, one bad row aborts the rest
        // and every subsequent line reports the same useless error.
        await client.query("ROLLBACK TO SAVEPOINT bulk");
      }
      await client.query("RELEASE SAVEPOINT bulk").catch(() => {});
      await client.query("SAVEPOINT bulk");
    }

    const allErrors = [...errors, ...refused];
    // The office's one tick for the lines making a boy 18: the count it was
    // shown, so a file changed since the dry run is not committed on it.
    // The tick is tied to the lines themselves, not their count (RT N3).
    const hash = adults.length ? createHash("sha256").update(JSON.stringify(adults.map((a) => [a.line, a.fullName, a.born]))).digest("hex") : null;
    const tickOk = adults.length > 0 && adultsChecked === hash;
    // Required while a line makes him 18 today; for lines within 60 days it
    // is the office's choice, and without it those dates stay unconfirmed.
    const needsTick = office && adults.some((a) => a.now) && !tickOk;
    // A tick sent for other lines than these commits nothing.
    const tickStale = tickSent && !tickOk;
    const committed = commit === true && allErrors.length === 0 && !needsTick && !tickStale;
    const adultReport = { count: adults.length, hash,
                          lines: adults.map((a) => ({ line: a.line, fullName: a.fullName, ofAgeOn: a.ofAgeOn, now: a.now })),
                          checked: office && tickOk, tickable: office && adults.length > 0 };
    // The dry run and a failed commit both unwind. runAsPrincipal owns the
    // outer transaction, so raising is how this refuses to keep the writes —
    // and a report has to come back either way, so the error carries it.
    if (!committed) {
      const e = /** @type {Error & { report?: unknown, rollback?: boolean }} */ (new Error("dry_run"));
      e.report = { kind, committed: false, rows: rows.length, wouldInsert: inserted,
                   wouldUpdate: updated, unchanged, errors: allErrors, unknownColumns: unknown,
                   warnings, clean: allErrors.length === 0,
                   ...(def.adults ? { adults: adultReport, needsTick, tickStale, leftOut } : {}) };
      e.rollback = true;
      throw e;
    }
    return { kind, committed: true, rows: rows.length, inserted, updated, unchanged,
             errors: [], unknownColumns: unknown, warnings, clean: true,
             ...(def.adults ? { adults: adultReport, needsTick: false, tickStale: false, leftOut } : {}) };
  }).catch((e) => {
    if (e?.rollback && e.report) return e.report;
    throw e;
  });
}

/**
 * @param {{ pool: Pool, secret: string, numbers: IdentityKeeper }} deps
 * @returns {{ run: Handler, template: (req: ApiRequest, res: RawResponse) => unknown }}
 */
export function importRoutes({ pool, secret, numbers }) {
  return {
    // POST /import/:kind { csv, schoolId, commit }
    run: async (req, res) => {
      try {
        const out = await runImport(pool, secret, req.headers?.authorization,
                                    req.params.id, req.body || {}, numbers);
        // 200 for a dry run as well as a commit: a report is a successful
        // answer to "what would this do", and a 4xx would make a client treat
        // a perfectly good validation pass as a failure.
        res.json(out);
      } catch (/** @type {any} */ e) {
        const status = e.code === "42501" ? 403 : (e.status || 500);
        res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
      }
    },

    // GET /import/:kind/template — the columns to fill in, as a file.
    //
    // Given rather than documented. A school that is told to send
    // "full_name, team_code, born" will send "Name, Team, DOB", and the
    // support conversation that follows costs more than this route.
    template: async (req, res) => {
      const id = String(req.params.id);
      const def = Object.hasOwn(IMPORTS, id) ? IMPORTS[id] : undefined;   // an absent id finds nothing, as "undefined"
      if (!def) return res.status(404).json({ error: "unknown_import" });
      const name = `scrbrd-${req.params.id}-template.csv`;
      res.writeHead(200, {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${name}"`,
      });
      // A header and one example row. An empty template teaches nothing about
      // the date format, which is the field schools get wrong.
      // Which mark the file uses comes first, so it opens in columns in an Excel
      // set to South Africa too.
      res.end(EXCEL_SEP + def.template.join(",") + "\r\n" +
              (def.example ?? "") + "\r\n");
    },
  };
}
