/**
 * THE OFFICE'S TILES (Stitch wave 5, the XP-6 follow-up; STITCH_REVIEW item 6;
 * GA-I09-I11 §2.2 and §3.3; EXPERIENCE_PASS Slice 6).
 *
 * A short row on the office's and the director's Today: one tile for each list
 * the office works through, each a count, where the count comes from, whose it
 * is and by when, and one action that opens the place it is dealt with. Zero is
 * said as zero, and a read that failed is said as a failed read, never as zero
 * (I08): that is what the tiles add beside "Needs you", which draws only what is
 * open. The one zero not said is a list the reader is shown only part of (the
 * director's sign-ins).
 *
 * NOTHING HERE READS. Every tile but one is the queue's own rows (lib/queue.js
 * officeRows, resultRows), from the reads Today already makes in its no-tap mode
 * (views/cockpit/useQueue.js, onOpen): the requests, the sign-in claims, the
 * pupils' accounts waiting and the results to confirm. Each of those reads is
 * asked only where the reader's own capability covers it, and the database
 * decides again what comes back, so a tile can never count a request, claim or
 * child the reader could not open himself. A tile is a count: it carries no
 * name, no list and no row's detail (GA-I09 §5).
 *
 * The one that is not a queue row is the guardians' agreement to the terms
 * (Kameel, 23 Dec 2026: "Count guardians' consent to the terms now; design trip
 * consent after the pilot"): "182 of 184 boys", because a boy's record waits on
 * it. The hook reads two numbers for it on Today (`guardian_terms_count`, which
 * says who counts), for a reader who manages guardian links. Who is missing is
 * a list of named children, so it is read, and logged, only behind the door.
 *
 * Left out: the clearance register (read only on a tap, review S2, because its
 * reference is a restricted field), the lift exceptions (logged against the
 * children they name, D6), and consent to trips, which is not designed yet.
 *
 * Pure, so it is proved under plain node (apps/web/test/office.test.mjs).
 */
import { OFFICE, SOURCE } from "./queue.js";
import { keptWords, couldNotRead } from "./readState.js";

/**
 * @typedef {import("./queue.js").Row} Row
 * @typedef {{ school: string, schoolName: string | null, may: { requests: boolean, claims: boolean, pupils: boolean },
 *             loading?: boolean, rows?: Row[], unread?: Row[], terms?: TermsCount }} OfficeList
 * @typedef {{ boys: number, agreed: number } | { error: string } | { reading: true }} TermsCount  the figure, why it could not be read, or that it is on its way
 * @typedef {{ loading: boolean, rows: Row[], unread: Row[], open: number, failed: number }} ResultsList
 * @typedef {{
 *   key: string, school: string | null, label: string,
 *   state: "open" | "none" | "empty" | "reading" | "could_not_read",
 *   count: number | null, figure?: string, fact: string,
 *   source: string, owner: string, when: string | null,
 *   action: { kind: string, label: string, school?: string, matchId?: string, requestId?: string | null } | null,
 * }} Tile
 */

/** The tiles, in GA-I09 §3.3's order: the requests (a parent first), the claims, the pupils, then the results. */
const OFFICE_TILES = Object.freeze([
  { key: "parents",  may: "requests", read: "requests", suffix: "O1P", label: "Parents waiting",         kind: "requests", door: "Decide",  none: "No parent waiting" },
  { key: "requests", may: "requests", read: "requests", suffix: "O1",  label: "Requests to decide",      kind: "requests", door: "Decide",  none: "No request waiting" },
  { key: "signins",  may: "claims",   read: "claims",   suffix: "O2",  label: "Sign-ins to confirm",     kind: "claims",   door: "Confirm", none: "No sign-in waiting" },
  { key: "pupils",   may: "pupils",   read: "pupils",   suffix: "O2Y", label: "Pupil accounts to open",  kind: "pupils",   door: "Open",    none: "No account waiting" },
]);

/** The queue's sources, said as on a To resolve row ("from the requests read"). */
const fromOf = (/** @type {string} */ s) => `from ${s}`;

/** The age or the deadline a row says, with "no deadline" where the design gives none (GA-I09 §2.4: age shown). @param {Row | undefined} r */
const officeWhen = (r) => (r?.age ? `no deadline · ${r.age}` : "no deadline");

/**
 * The guardians' agreement at one school: how many of its boys under 18 have a guardian who has agreed to the terms.
 * It looks at every boy at the school, so the other tiles never wait for it: while it is read, its tile holds its place.
 * All of them is said as done; a school with no boys yet says that, never "0 of 0"; a failed read, never a 0.
 * @param {TermsCount} terms  @param {{ key: string, school: string, label: string, source: string, owner: string }} base
 * @returns {Tile}
 */
function termsTile(terms, base) {
  const { school } = base;
  if ("reading" in terms) return { ...base, state: "reading", count: null, fact: "Reading…", when: null, action: null };
  if ("error" in terms) return { ...base, state: "could_not_read", count: null, fact: keptWords("the guardians' agreements", terms.error) ?? `${couldNotRead("the guardians' agreements")} (${terms.error})`, when: null,
    action: { kind: "retry", label: "Try again", school } };
  const { boys, agreed } = terms;
  if (boys === 0) return { ...base, state: "empty", count: null, fact: "No boys under 18 at the school yet", when: null, action: null };
  const door = (/** @type {string} */ label) => ({ kind: "terms", label, school });
  const figure = `${agreed} of ${boys} ${boys === 1 ? "boy" : "boys"}`;
  if (agreed >= boys) return { ...base, state: "none", count: agreed, figure, when: null, action: door("The list"),
    fact: "Done: every boy under 18 has a guardian who has agreed to the terms" };
  return { ...base, state: "open", count: agreed, figure, when: "no deadline", action: door("See who is missing"),
    fact: "Boys under 18 with a guardian who has agreed to the terms" };
}

/**
 * Who gets the tiles: a reader one of whose school-scoped assignments works the office's own lists (the requests,
 * the claims, the pupils' accounts): the office, the director of sport, the principal. Not a coach, a parent, a
 * pupil, a sports administrator or a transport coordinator (whose office rows are read only on a tap). Layout, not
 * authority: the queue's reads decide again.
 * @param {OfficeList[] | null | undefined} offices
 */
export const tileSchools = (offices) => (offices ?? []).filter((o) => o.may.requests || o.may.claims || o.may.pupils);

/**
 * The tiles for this reader, or null when he gets none, or while a list is still being read (a tile that flickers
 * from 0 to 3 says something false for a moment).
 * @param {{ offices: OfficeList[] | null | undefined, results?: ResultsList | null }} o
 * @returns {Tile[] | null}
 */
export function officeTiles({ offices, results = null }) {
  const schools = tileSchools(offices);
  if (!schools.length) return null;
  if (schools.some((o) => o.loading) || results?.loading) return null;
  const many = schools.length > 1;
  /** @type {Tile[]} */
  const tiles = [];
  for (const o of schools) {
    const at = many && o.schoolName ? ` · ${o.schoolName}` : "";
    for (const t of OFFICE_TILES) {
      if (!o.may[/** @type {"requests" | "claims" | "pupils"} */ (t.may)]) continue;
      const base = { key: many ? `${t.key}:${o.school}` : t.key, school: o.school, label: `${t.label}${at}`, source: fromOf(SOURCE[/** @type {keyof typeof SOURCE} */ (t.read)]), owner: OFFICE };
      const failed = (o.unread ?? []).find((r) => r.read === t.read);
      if (failed) {
        tiles.push({ ...base, state: "could_not_read", count: null, fact: failed.fact, when: null, action: { kind: "retry", label: "Try again", school: o.school } });
        continue;
      }
      const row = (o.rows ?? []).find((r) => r.id === `office:${o.school}:${t.suffix}`);
      const count = row?.count ?? 0;
      // The database answers a reader only the sign-ins he may confirm (pending_claims(): accounts whose every role he
      // may grant). For the director that leaves out the parents', so his none is not "none waiting", and is not said:
      // the tile is his only when it has one of his. The office, who links the families, reads its zero.
      if (t.key === "signins" && count === 0 && !o.may.pupils) continue;
      tiles.push({ ...base, state: count > 0 ? "open" : "none", count, fact: count > 0 ? /** @type {string} */ (row?.fact) : t.none,
        when: count > 0 ? officeWhen(row) : null,
        // The row's own door where there is a row (a parent's lands on the oldest request); the list itself at zero.
        action: row?.action ?? { kind: t.kind, label: t.door, school: o.school } });
    }
    // Drawn where the hook asked (guardian.link.manage held school-wide) and the database answered.
    if (o.may.pupils && o.terms) tiles.push(termsTile(o.terms, { key: many ? `terms:${o.school}` : "terms", school: o.school,
      label: `Guardians agreed${at}`, source: fromOf("the family links"), owner: OFFICE }));
  }
  // The results this reader may confirm or settle (OFFICIAL_RESULT §3): the director's and the principal's, never the
  // office's alone. Not a school's list: one tile, however many schools.
  if (results) {
    const base = { key: "results", school: null, label: "Results to confirm", source: fromOf("the results to confirm"), owner: "you" };
    if (results.failed > 0) {
      tiles.push({ ...base, state: "could_not_read", count: null, fact: results.unread[0]?.fact ?? "Couldn't load the results to confirm", when: null,
        action: { kind: "retry", label: "Try again" } });
    } else {
      const rows = results.rows;
      // The earliest deadline any of them carries (db/182's 48 hours), else the oldest's age.
      const due = rows.filter((r) => r.deadline).sort((a, b) => /** @type {any} */ (a.deadline).at - /** @type {any} */ (b.deadline).at)[0];
      const when = due ? /** @type {any} */ (due.deadline).words : rows.length ? rows[0].age ?? null : null;
      tiles.push({ ...base, state: rows.length ? "open" : "none", count: rows.length,
        fact: rows.length === 0 ? "No result waiting" : rows.length === 1 ? "1 result to confirm or settle" : `${rows.length} results to confirm or settle`,
        when,
        // One result opens its fixture; several open To resolve, where each is its own row with its own door.
        action: rows.length === 1 ? rows[0].action : { kind: "resolve", label: rows.length ? "See them" : "To resolve" } });
    }
  }
  return tiles;
}
