/**
 * SCRBRD — what a signed-out page may show about a pupil (SCRBRD-083).
 *
 * docs/policy/PUBLIC_DATA.md is the decision, made by the product owner
 * scenario by scenario. This file is that decision in code, and the only
 * place it is made: every public read asks here, and no screen decides for
 * itself. It is §6 step 1 of that document, and nothing else — no table, no
 * route, no screen.
 *
 *   SURFACES, surface(id)    §2. What each public surface may carry, as data,
 *                            so a read asks surface("A3") and is told "not
 *                            public" rather than restating the decision.
 *   STREAM_CAPTION           D2's own rule: the role words the stream
 *                            caption carries for every child, and the
 *                            by-terms route closed to it (PUBLIC_BY_TERMS §1.3).
 *   NEVER_PUBLIC            §3. Table columns, and whole tables, that no
 *                            public read may select, whatever the consent.
 *   publicName(facts)        §1.2–1.4 and §4. What a public page shows for one
 *                            player: "D Erasmus", or his position.
 *   initialAndSurname(name, stored)
 *                            §1.4. The "D Erasmus" formatter: the stored
 *                            surname and known-as when the office recorded
 *                            them (db/47), a heuristic over the full name
 *                            when it did not.
 *   initialAndDots(name, stored), NAME_DOTS
 *                            the 18 Nov rule: "R ••••••" for a boy the rule
 *                            does not name, where the caller passes
 *                            `initials: true`.
 *   NAME_SURFACES            PUBLIC_BY_TERMS §1.1: card, live, board — the
 *                            surfaces publicName() judges one by one.
 *   TERMS_VERSIONS, termsAtLeast(v, floor)
 *                            PUBLIC_BY_TERMS §4.1: the guardian's terms
 *                            versions, in order, compared through the list.
 *
 * PURE. No database, no network, no clock. The facts a decision needs are
 * gathered on the server by the read that serves the page (§6 step 3) and
 * passed in; the only date is the one the caller passes. That is what lets
 * every branch of the rule be proved by a unit suite rather than by a walk.
 *
 * "Public" means signed out: anyone with the link, including people the
 * platform does not know. Adults doing a public job — umpires, scorers,
 * coaches named on a fixture — are outside this rule.
 */

// ═══════════════════════════════════════════════════════════════════
//  §2 — Surface by surface
// ═══════════════════════════════════════════════════════════════════

/**
 * How a surface is decided.
 *
 *   public      shown to anyone with the link, once its `needs` hold
 *   name_rule   shown, and every pupil on it is named by publicName()
 *   team_level  shown, aggregated to the team: no pupil is picked out
 *   signed_in   not public; signed-in users, under their own capabilities
 *   never       on no public page
 *
 * @typedef {"public"|"name_rule"|"team_level"|"signed_in"|"never"} Decision
 */

/** @type {readonly Decision[]} */
export const DECISIONS = Object.freeze(["public", "name_rule", "team_level", "signed_in", "never"]);

/** The decisions under which a surface appears on a signed-out page at all. */
const SHOWN = new Set(["public", "name_rule", "team_level"]);

/**
 * @typedef {object} Surface
 * @property {string}   id        L1…L7, A1…A8, D1…D4
 * @property {string}   what      the surface, in the document's words
 * @property {Decision} decision
 * @property {boolean}  public    whether it may appear on a signed-out page at all
 * @property {readonly string[]} needs
 *   what must hold before it shows. "published": the fixture, competition page
 *   or overlay it belongs to has been published by its school (§1.1 — off
 *   until switched on). "honour.is_public": the honour is marked public (A5).
 * @property {string}   rule      the decision, in the document's words
 */

/** @type {Record<string, [what: string, decision: Decision, rule: string, needs?: string[]]>} */
const DECIDED = {
  L1: ["Team names, score, result on the live page", "public",
       "Public once the school publishes the fixture", ["published"]],
  L2: ["Batters' and bowler's names on the live board", "name_rule",
       "Initial and surname, only for a child with consent; otherwise \"Batter\" / \"Bowler\"", ["published"]],
  L3: ["Ground and time while the match is on", "public", "Shown; names follow L2", ["published"]],
  L4: ["Ball-by-ball commentary and dismissals", "name_rule", "Same rule as L2", ["published"]],
  L5: ["The other school's players", "name_rule",
       "Each side named only by its own school's rule; a side not on the platform is never named", ["published"]],
  // The NAME is never shown; the player still appears, as a position.
  // publicName() answers that for a typed name whatever else is true.
  L6: ["A name the scorer typed in", "never", "Never named publicly: shown as a position"],
  L7: ["Shot maps and wagon wheels", "team_level", "Team-level only on public pages", ["published"]],
  A1: ["Results and standings", "public", "Public", ["published"]],
  A2: ["Full scorecards after the match", "name_rule", "Same name rule as L2", ["published"]],
  A3: ["Leaderboards across a competition", "signed_in", "Not public"],
  A4: ["A public page per player", "never", "Never"],
  A5: ["The honours board", "name_rule",
       "Only honours marked public (honour.is_public), names by the L2 rule", ["honour.is_public"]],
  A6: ["Milestones (fifty, five-for)", "name_rule",
       "Automatically on the live page, under the L2 rule", ["published"]],
  A7: ["Team sheets before the match", "signed_in", "Not public; the school's own channels"],
  // "Photo and video sharing will come later, for registered users only" —
  // later, and signed in. On a public page: none.
  A8: ["Photographs of pupils", "never", "None on public pages"],
  D1: ["Search engines", "never", "Public pages are not indexed"],
  // No child is named on the overlay (db/149; Kameel, 11 Nov 2026, PUBLIC_BY_TERMS
  // Q1(e)): every child is a role word until a stream consent exists, so no
  // pupil is picked out by name. Officials, adults doing a public job, as before.
  D2: ["The stream overlay", "team_level",
       "No child is named: \"Batter\" / \"Non-striker\" / \"Bowler\" for every child until a stream consent exists; officials as before",
       ["published"]],
  // The link travelling is expected. What it opens is whatever the other
  // surfaces allow, and nothing more.
  D3: ["A live link shared on WhatsApp", "public", "Expected; the page shows only what this rule allows"],
  D4: ["News posts naming pupils", "signed_in", "News stays signed-in for now"],
};

/** @type {Readonly<Record<string, Readonly<Surface>>>} */
export const SURFACES = Object.freeze(Object.fromEntries(
  Object.entries(DECIDED).map(([id, [what, decision, rule, needs = []]]) => [id, Object.freeze({
    id, what, decision, public: SHOWN.has(decision), needs: Object.freeze([...needs]), rule,
  })])));

/**
 * The decision for one surface.
 *
 * An id the document does not decide is refused, loudly, rather than answered:
 * a typo'd id must not come back as anything a page could show.
 *
 * @param {string} id  "L1" … "D4", exactly
 * @returns {Readonly<Surface>}
 */
export function surface(id) {
  if (typeof id !== "string" || !Object.hasOwn(SURFACES, id)) {
    throw new RangeError(`no public surface "${String(id)}" is decided — PUBLIC_DATA.md §2 decides L1–L7, A1–A8 and D1–D4`);
  }
  return SURFACES[id];
}

/**
 * D2, THE STREAM CAPTION: ITS OWN RULE, NEVER publicName()'s
 * (docs/design/PUBLIC_BY_TERMS.md §1.3 and slice 1; Kameel, 11 Nov 2026,
 * Q1(e): "the stream caption: role words ('Batter') until its own consent").
 *
 * The caption sits beside a moving image of a boy's face, so no answer a
 * family has given to the public-name question, and no default by terms,
 * reaches it. It carries these words for every child, whoever he is,
 * whatever the fixture's name_display, until a stream consent (SAFEGUARDING
 * K1, `media_consent` purpose `stream_name`) is designed and built in its own
 * migration. broadcast_state() (db/149) is where the words are served; this
 * is the same decision in code, and packages/policy/test/public.test.mjs
 * holds the latest SQL body that defines broadcast_state() to these words.
 *
 * THE SEAM FOR SLICE 2. When publicName() learns `byTermsAllowed`, the
 * stream's caption never takes the by-terms route: whatever reads a caption
 * name through publicName() passes STREAM_CAPTION.byTermsAllowed, which is
 * the literal `false`, and the suite fails if it is ever anything else.
 */
export const STREAM_CAPTION = Object.freeze({
  surface: "D2",
  words: Object.freeze({ striker: "Batter", nonStriker: "Non-striker", bowler: "Bowler" }),
  byTermsAllowed: /** @type {false} */ (false),
});

/**
 * D1, as the value a public page sends: the X-Robots-Tag header and the
 * robots meta tag. Findable by link, not by search (§1.7).
 */
export const ROBOTS = "noindex";

// ═══════════════════════════════════════════════════════════════════
//  §3 — Never public (N1–N5)
// ═══════════════════════════════════════════════════════════════════

/**
 * §3's five, in the document's order. The document numbers them only as a
 * range, "N1–N5"; the numbers here are the bullets' order, which §1.4's
 * "(L2, A8, N1)" — N1 for a date of birth — agrees with.
 */
export const NEVER_PUBLIC_RULES = Object.freeze({
  N1: "Date of birth and exact age. The age group (\"U15\") stays.",
  N2: "Health: injury, illness, and why a boy is not playing, including the bare word \"unavailable\".",
  N3: "Discipline: any reference to a conduct matter.",
  N4: "Contact, home and identity: address, phone, email, guardian, ID number, hometown, boarding house, height, weight.",
  N5: "Judgements: coaches' notes, skill ratings, scouting interest.",
});

/** @typedef {keyof typeof NEVER_PUBLIC_RULES} NeverRule */

/**
 * What no public read may select, whatever the consent: `table` for a whole
 * table, `table.column` for one column. Column names as Postgres holds them,
 * lower case (player.houseAtSchool is `houseatschool`).
 *
 * A WHOLE TABLE where the row's existence is itself the disclosure. That an
 * injury row exists for a boy says he is hurt, whichever of its columns are
 * left out; so does a disciplinary row, a coach's note, a scouting consent.
 * For those there is no safe column to select.
 *
 * packages/policy/test/public.test.mjs holds this against tables.mjs: every
 * column masked on a table about a pupil is here, or on PUBLIC_DESPITE_MASK
 * with the surface that permits it, or the suite fails. It also holds every
 * entry to the schema in db/, because a typo'd column protects nothing.
 *
 * @type {Readonly<Record<string, NeverRule>>}
 */
export const NEVER_PUBLIC = Object.freeze({
  // ── Whole tables ──
  // N2. The injury record: availability, diagnosis and the clinical notes,
  // every tier of it (tables.mjs masks two of three; here all three). Whole,
  // so db/111's columns on it (emergency_services, next_review_on,
  // recorded_by, recurs_injury_id, dso_notified_at) are never public too.
  injury: "N2",
  // N2. A physio's review of an injury (GA-I19, db/111): that one happened
  // says a boy is hurt, and its phase, clock, note and author are the
  // clinical record. Whole, as the injury row is (GA-I19 D5).
  injury_review: "N2",
  // N2. That a boy came off hurt, when, and how it ended (db/226): the same.
  hurt_off: "N2",
  // N2. A family's statement about one Saturday — "unavailable, family" — is
  // "why a boy is not playing", and its status column is the bare word.
  match_availability: "N2",
  // N2, and the same statement: an answer a re-declaration replaced (db/65).
  match_availability_history: "N2",
  // N2, and a reading rather than a quotation: a bowler's overs against the
  // directive for his age is an injury-prevention record about his body
  // (player.workload.read, level 2). The overs themselves are on the scorecard.
  bowling_breach: "N2",
  // N3. A conduct matter, open, concluded or withdrawn.
  disciplinary_record: "N3",
  // N4. Who to ring about a child, and their numbers.
  emergency_contact: "N4",
  // N4. The guardian link: who a child's guardian is, and the processing
  // consent that sits on the link.
  assignment_subject: "N4",
  // N5. A coach's candid prose about a child.
  development_note: "N5",
  // N5. A coach's numeric judgement of a child.
  player_skill: "N5",
  // N5. That a family was asked about scouting, and what it said, is
  // scouting interest.
  player_scouting_consent: "N5",

  // ── Columns ──
  "player.born": "N1",
  // N2. fit / injured / rehab / unavailable: the bare word, and worse.
  "player.fitness": "N2",
  "player.id_number": "N4",
  "player.email": "N4",
  "player.phone": "N4",
  "player.address": "N4",
  "player.guardian": "N4",
  "player.hometown": "N4",
  "player.houseatschool": "N4",
  "player.height": "N4",
  "player.weight": "N4",
  // NOT here, on purpose: player.batting_style. A batting hand is on no list
  // in §3, and the public log keeps it (SCRBRD-083 design §9 Q7, decided:
  // keep) — it turns the team wagon wheel the right way round and is on every
  // broadcast in the game. Do not add it here by analogy with height.
  // N3. Colours are withdrawn with a reason, and the reason can be a conduct
  // matter. A public honours board (A5) shows live honours; never why one went.
  "honour.withdrawn_reason": "N3",
  // N5. Which captain's nomination an award answered (db/144; masked by
  // db/145): a team-mate's judgement of him, picked or passed over. Read by
  // the nomination's own readers (D8), never public.
  "honour.nomination_id": "N5",
  // N4. A pupil who signs in has a login address here, and a guardian's row
  // lists whose guardian they are.
  "app_user.email": "N4",
  "app_user.child_ids": "N4",

  // ── db/47, the records this rule reads (§6 step 2) ──
  // N4, and the rule's own words (C5): "no page shows or records the
  // reason". The never-public mark is a WHOLE table: its reason is a
  // safeguarding matter — a court order, a custody dispute, a protection
  // order, which is a child's home and who he must be kept from — and the
  // row's existence is itself the disclosure a stranger must not be able to
  // tell from "no consent yet". A public read learns the mark only as the
  // boolean public_name_facts() returns, and only publicName() sees that.
  player_never_public: "N4",
  // N4: who a child's guardian is. The consent's giver is a guardian's link
  // (or the pupil's own account), and whoever recorded or ended it is the
  // guardian, the pupil, or the office acting for them.
  "public_name_consent.giver_assignment_id": "N4",
  "public_name_consent.giver_link_id": "N4",
  "public_name_consent.recorded_by": "N4",
  "public_name_consent.ended_by": "N4",

  // ── db/60, SCRBRD-110 phase 1 ──
  // N2. A boy's nets load is a reading of his body's work kept for injury
  // prevention, as bowling_breach is; his match overs stay on the scorecard.
  load_entry: "N2",
  // N2. Whether a family agreed to health monitoring, and when they stopped,
  // is a fact about the child's health care — the row's existence is the
  // disclosure — and its giver is N4 besides.
  health_monitoring_consent: "N2",

  // ── db/105, GA-I26a: the development loop ──
  // N5. A target is a coach's judgement of where a named child should be,
  // and the score it stood on: the whole table.
  development_target: "N5",
  // N5. The words a coach chose to show one boy and his parents (db/208).
  development_note_share: "N5",

  // ── db/70, SCRBRD-124 phase 1: parent lift clubs ──
  // N4. Who travels with whom, when, and with which adult: a child's
  // movements and his family's arrangements. The row's existence is the
  // disclosure (that a boy is in a named parent's car on Saturday), so
  // whole tables.
  lift_seat: "N4",
  // N4. The offer names the adult and the time and place she collects
  // children; the declaration is a parent's car, its registration and which
  // of her child's contacts is hers.
  lift_offer: "N4",
  lift_driver_declaration: "N4",

  // ── db/109, account lifecycle slice 3 ──
  // N4. How and why a guardian's link to a child ended: who his guardians
  // were, and the office's words about a family (a custody order, most of
  // all). Never on a page, never to the parent (D13); the whole table.
  guardian_link_ending: "N4",

  // ── db/180, account lifecycle slice 4 ──
  // N4. That a boy left the school, on which day, why, the school he went
  // to, and the office's note about his family: the office's record. Never
  // on a page; the whole table.
  player_departure: "N4",

  // ── db/124, the union passport ──
  // N5. Which union's selectors opened a boy's passport, and when: a
  // union's interest in a named child, the scouting class. His family's to
  // see, never a page's; the whole table.
  passport_union_read: "N5",

  // ── db/140, RECOGNITION R4: the family told at the seal ──
  // N4. Which of a boy's guardians was told of which of his marks, and the
  // notice that told her: who his guardians are. The family's notice is
  // hers alone (recipient_id); the whole table.
  milestone_family_notice: "N4",
  // ── db/142, RECOGNITION R6: the honours audit ──
  // N3. Who awarded and who withdrew a boy's honour, and whether a withdrawal
  // followed a correction or something else: a withdrawal "for another
  // reason" can be a conduct matter (RECOGNITION D4, D21). Read through
  // audit_log() alone; the whole table.
  recognition_audit: "N3",
  // ── db/148, RECOGNITION R10: a correction reaches the award ──
  // N5. That a correction moved what a boy's award stood on, and what his
  // decider did about it: a judgement about a child's honour, read by the
  // decider alone (D19). Never on a page; the whole table.
  recognition_review: "N5",
  // ── db/158, EXPERIENCE_PASS Q22: asking SCRBRD to add a school ──
  // N4. Who asked, their job at a school and when: read by the asker and the
  // platform alone (Kameel, 15 Nov). Never on a page; the whole table.
  school_add_request: "N4",
  // ── db/160, EXPERIENCE_PASS Q8: the follow list ──
  // N4. Which schools an account watches says who the person is (a pupil's
  // account may follow too): its owner's alone, never a page's, whichever
  // column; the whole table.
  followed_school: "N4",
  // ── db/168, SCRBRD-140 honesty model: "I am a pupil here" ──
  // N4. That an account says it is a pupil under 18 at a school, the name and
  // year he typed, and which roster row the office matched him to: his own,
  // the office's and the principal's alone (R4). Never on a page; the whole table.
  pupil_claim: "N4",
  // ── db/169, SCRBRD-140 honesty model: "Allow his own sign-in" ──
  // N4. Who said yes or no to a boy's own sign-in, on which link, with which
  // terms version: his family's, the office's and the principal's alone.
  // Never on a page; the whole table.
  pupil_signin_consent: "N4",
  // ── db/174, SCRBRD-140 honesty model: the family list ──
  // N4. Which address the office listed for which child, as a parent's or
  // the pupil's own, and what came of its claim: the office's and the
  // principal's alone (guardian.link.manage). Never on a page; the whole table.
  family_register: "N4",
  // ── db/216: "parents are linked by the office only", and who read the week's parent links ──
  // N4. Read by the office, the principal, the DSO and whoever decides a parent's request. Never on a page.
  guardian_link_mark: "N4",
  guardian_link_reading: "N4",
  // ── db/175, redesign slice 5b: the parent's terms gate ──
  // N4. Every agreement and withdrawal of a guardian's terms for a child: her
  // link, her name as it was, the version, the time, who recorded it. The
  // owner's alone (no policy, no privilege). Never on a page; the whole table.
  guardian_terms_record: "N4",
  // ── db/172, a date of birth corrected by the office ──
  // N1. Every change to a boy's recorded date of birth: the date before and
  // after, who changed it and how. The office's alone (player_born_changes());
  // never on a page; the whole table.
  player_born_change: "N1",
  // db/173: who wrote a boy's ID number and when, and whether the office
  // (never the number). The trigger's alone; never public as a whole.
  player_id_number_change: "N1",
  // db/176 (Kameel, 26 Nov 2026, Q2): who tried to record a boy's missing date
  // of birth and was refused, and when, and whether the office (never the
  // date). Written and counted by "Record it"'s two doors; never public as a whole.
  player_born_refusal: "N1",
  // db/188 (the re-dating design §4.1): what followed a corrected date of
  // birth, one row per link, sheet or fixture it touched, and how the office
  // settled each (its reason for leaving a link ended among them). The
  // office's alone (born_followups()); never public as a whole.
  player_born_change_item: "N1",
  // db/190 (the re-dating design §5.2): which notices a corrected date of
  // birth wrote, to whom (a guardian, one whose link it ended, the boy, a
  // side's staff). Read by the notice's own door alone; never public as a whole.
  player_born_notice: "N1",
  // db/196 §5c: which guardian link the side's coach confirmed through a team
  // link, for which boy. team_invite_confirm()'s alone; never public as a whole.
  team_invite_confirmation: "N4",
  // db/201 (PARENT_UNANSWERED step 2): which guardian was reminded about which
  // boy's unanswered fixture, and when. The sweep's alone; never public as a whole.
  availability_reminder: "N4",
  // db/201 (Q6): which guardian was told that the boy or the staff answered for
  // him, and the answer, available or not. The trigger's alone; never public as a whole.
  availability_answer_told: "N2",
  // db/203: the name on an account before and after a correction, a pupil's or
  // an adult's (who a child's parent or coach is), who corrected it and why.
  // account_rename()'s and player_name_follows()'s alone; never public as a whole.
  account_name_change: "N4",
  // db/252: which account a school made a boy's own by hand, and who said so. Nobody's but the school's and the family's.
  pupil_added: "N4",
  // db/265: that a boy was let choose a new PIN, by whom and when; and the phones added to his sign-in, who added each and who says it is his.
  pupil_pin_reset: "N4",
  pupil_phone_added: "N4",
  // db/266: a parent asking from home to be let in for a child: who asked, which boy, and what agreed.
  parent_asking: "N4",
  // db/267: a Google account a boy asked to add to his own sign-in, and which parent said yes or no.
  pupil_google: "N4",
  // db/196, db/266: a side's links, and the letter home printed for one boy, with its code. Never public as a whole.
  team_invite: "N4",
  // db/230: an address put right on an account nobody had signed in to, before and after.
  account_address_change: "N4",
  // db/232: a child's identity number, sealed, with the six digits that may be
  // shown, his document's kind and its country: not even that there is one.
  player_identity_number: "N4",
  // db/232: who compared or opened a child's number, when, and what came of it.
  identity_number_use: "N1",
  // db/233: which house a boy boards in, and from when. The office's and his
  // family's, by functions alone; never public as a whole.
  boarder: "N4",
  // db/238: what SCRBRD asked a person for, about which child, and when; and that
  // the office looked at whom to ring for him. By functions alone; never public as a whole.
  ask_item: "N4",
  contact_check: "N4",
  // db/254: a pupil's first-aid certificate, its number and its days. By functions alone; never public as a whole.
  pupil_first_aid_certificate: "N4",
  // db/268: a boy's fitness test results, his own, his parent's and his staff's; and the list of tests. Never public as a whole, or in part.
  capacity_test: "N2",
  capacity_test_kind: "N4",
  // db/261: who said how a boy bats and bowls, him or a parent among them, and when. By functions alone; never public as a whole.
  player_hand_change: "N4",
});

/**
 * Columns tables.mjs masks on a pupil's table that a public read MAY select,
 * each with the §2 surface that permits it.
 *
 * EMPTY, and that is the finding rather than an oversight: every column masked
 * about a pupil today is on NEVER_PUBLIC. An entry here is a decision that a
 * column one capability hides from signed-in staff may nonetheless reach a
 * stranger, so it names the surface that decided so, and the suite checks the
 * surface is one a public page shows.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const PUBLIC_DESPITE_MASK = Object.freeze({});

/** @param {unknown} s */
const ident = (s) => String(s).trim().replace(/^"(.*)"$/, "$1").toLowerCase();

/**
 * The §3 rule that keeps a table, or one of its columns, off every public page.
 *
 * @param {string} table
 * @param {string} [column]  omitted: asks about the table as a whole
 * @returns {NeverRule|null}  null when nothing in §3 forbids it
 */
export function neverPublicRule(table, column) {
  const t = ident(table);
  if (Object.hasOwn(NEVER_PUBLIC, t)) return NEVER_PUBLIC[t];
  if (column == null) return null;
  const tc = `${t}.${ident(column)}`;
  return Object.hasOwn(NEVER_PUBLIC, tc) ? NEVER_PUBLIC[tc] : null;
}

/**
 * Refuse a public read that would select something §3 forbids. Called by the
 * read, with the columns it is about to select, before it runs.
 *
 * `*` is refused too: a public read names its columns, so that a column added
 * to the table later does not reach a stranger by default.
 *
 * @param {string} table
 * @param {readonly string[]} columns
 * @throws {Error} naming every refused column and the rule that refuses it
 */
export function assertPublicSelect(table, columns) {
  /** @type {string[]} */
  const refused = [];
  const whole = neverPublicRule(table);
  if (whole) refused.push(`${ident(table)} (${whole}, the whole table)`);
  for (const c of columns) {
    if (ident(c) === "*") { refused.push("* (a public read names its columns)"); continue; }
    const rule = whole ? null : neverPublicRule(table, c);
    if (rule) refused.push(`${ident(table)}.${ident(c)} (${rule})`);
  }
  if (refused.length) {
    throw new Error(`a public read may not select ${refused.join(", ")} — PUBLIC_DATA.md §3`);
  }
}

// ═══════════════════════════════════════════════════════════════════
//  §1.2–1.4, §4 — The name rule
// ═══════════════════════════════════════════════════════════════════

/**
 * What a page shows instead of a name. The caller's context may supply its own
 * ("Striker", "Wicketkeeper"); "Player" is what is shown when it supplies none.
 */
export const POSITION_LABELS = Object.freeze({
  batter: "Batter", bowler: "Bowler", fielder: "Fielder", player: "Player",
});

/**
 * One recorded public-name consent (C1), as the read serving the page found
 * it. Records are end-dated, never deleted (C3), so a withdrawn one is still
 * passed, with `endedOn` set.
 *
 * @typedef {object} NameConsent
 * @property {"guardian"|"pupil"} by  who gave it
 * @property {boolean} competent
 *   Whether the giver could give it, on the day he did — the document's
 *   "competent person". For a guardian: he held a VERIFIED guardian link to
 *   this child that day, not since rejected or revoked as untrue (a link that
 *   simply ended at the child's majority still counts: C6, "his guardian's
 *   stands"). For the pupil: he was eighteen that day (C6). Computed where
 *   the date of birth lives — `majority_on(born) <= given_on` in SQL — so no
 *   date of birth reaches a public read (N1), and none reaches this module.
 *   public_name_facts() (db/47) computes it on every read. The schema records
 *   no reason for a revocation, so every revoked link counts as untrue there:
 *   it fails closed.
 * @property {string} givenOn  YYYY-MM-DD, the day it began to count
 * @property {string|null} [endedOn]
 *   YYYY-MM-DD, the day it stopped: withdrawn, or superseded by a newer
 *   version. A recorded "no" is a record that ends the day it begins.
 *
 * Read only when the page names its surface (NameFacts.surface; see
 * "BY SURFACE" at publicName()). Without one these are ignored.
 * @property {"card"|"live"|"board"|null} [surface]
 *   the surface its wording named. `null` is the old single wording
 *   (`public-names-2026-10`, "public match pages"): a yes on it names `card`
 *   and `live`, never `board`; a no on it covers all three (§5.1 line 5,
 *   B1). Anything else, a missing field included, is a wording nobody can
 *   read: its yes names nowhere and its no covers everything.
 * @property {boolean} [giverLive]
 *   whether its giver passes db/122's consent_giver_live() TODAY: active, in
 *   its dates, not suspended, verified. Only a yes needs it (B2). Under this
 *   reading `competent` is about the day the record was given and nothing
 *   later: what has happened to the giver's link since does not unmake a no.
 * @property {boolean} [adult]
 *   a pupil's record only: he was eighteen on the day he gave it. A pupil's
 *   yes counts only with it, and once he has a record with it, only his
 *   records are read (§5.1 line 4, C6).
 */

/**
 * Everything the name rule needs about one player, gathered by the read that
 * serves the page. All of it about HIS OWN side's school — the away school's
 * settings and consents for an away player, never the host's (L5: each school
 * speaks for its own children).
 *
 * Every yes/no fact must be exactly `true` or `false`. One that is missing, or
 * anything else, is a fact nobody established, and an unestablished fact never
 * names a child: a read that forgets to look up the never-public mark gets a
 * position back, not a name.
 *
 * @typedef {object} NameFacts
 * @property {string} on
 *   YYYY-MM-DD: the day the page is SERVED (sa_today() on the server), never
 *   the day the match was played. See "C3" below.
 * @property {string|null} [fullName]  player.full_name, or the name the scorer typed
 * @property {boolean} [typed]
 *   L6: a name typed in with no player record behind it. Never named.
 * @property {boolean} [schoolOnPlatform]
 *   L5: his side's school is on the platform. A side that is not is never named.
 * @property {boolean} [schoolPublished]
 *   §1.1: his side's school has published this fixture, competition page or overlay.
 * @property {boolean} [neverPublic]
 *   C5: he carries a never-public mark. The mark only — its reason is never
 *   passed here, so it cannot come back out.
 * @property {boolean} [namesOff]
 *   C4: his school has switched names off for this age group — or, for the
 *   overlay, set this fixture's name_display to 'none'. When a boy plays up,
 *   true if the switch is off for either the side's age group or his own
 *   (§5a). public_name_facts(player, side) (db/47) answers it, asking his
 *   age group by birth, the side he is registered in, and the side passed.
 * @property {readonly NameConsent[]} [consents]
 *   his consent records, current and ended. public_name_facts() passes each
 *   giver's most recent act: one person's own acts are ordered, and a
 *   same-day withdrawal and re-consent must not tie with each other.
 * @property {string|null} [surname]  player.surname, when the office recorded one (db/47)
 * @property {string|null} [knownAs]  player.known_as: the name he goes by, which gives the initial
 * @property {string} [label]  shown instead of a name: "Batter", "Bowler", "Fielder" …
 * @property {"card"|"live"|"board"} [surface]
 *   PUBLIC_BY_TERMS §1.1: which surface the name is for — the scorecard once
 *   the match has ended, the live page while play is on, the honours board.
 *   Given, the rule is §5.1's, line by line; omitted, it is the rule as it
 *   stood before that design, unchanged (see "BY SURFACE" below).
 * @property {boolean} [byTerms]
 *   §5.1 line 6, entire, as the database worked it out for this surface and
 *   the day served: the platform setting, the school's basis, a by-terms
 *   record from a guardian live today, its stored choice, and the seven days.
 *   No date, giver or choice comes with it.
 * @property {boolean} [ownAdult]
 *   §5.1 line 4, on the surface path only: he has a competent record of his
 *   own, given at eighteen or later, on ANY wording by the day served, as
 *   public_name_facts() works it out over every wording (db/155). Exactly
 *   `true` hands this surface to his records alone, even where none of them
 *   reaches it (then he is not named). No date or wording comes with it.
 * @property {boolean} [byTermsAllowed]
 *   the caller's literal: whether this read may name a child by terms at all.
 *   `false` at the stream overlay (STREAM_CAPTION, §1.3), an access pack and
 *   a shared card (§9.6); only an exact `true` opens line 6.
 * @property {boolean} [initials]
 *   the caller's literal: the 18 Nov rule (initialAndDots() below). Only an
 *   exact `true` shows a boy the rule does not name as "R ••••••"; anything
 *   else, his position, as before.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** @param {unknown} s @returns {s is string} */
const isDay = (s) => {
  if (typeof s !== "string" || !DAY.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  // Round-tripped, so 2026-02-30 is not a day.
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
};

/**
 * What a public page shows for one player: his initial and surname, or the
 * label for where he is on the field. Nothing else, ever — in particular never
 * a reason. "Batter" for a boy with no consent yet and "Batter" for a boy the
 * school has marked never-public are the same string, so a stranger cannot
 * tell which is which.
 *
 * The order is the document's, and it does not change the answer — every
 * branch but one ends at the same label:
 *
 *   C5  a never-public mark overrides everything, consent included
 *   L6  a typed name, with no record behind it: never named
 *   L5  his school is not on the platform: never named
 *   §1.1 his school has not published: nothing of his is public yet
 *   C4  his school has switched names off for his age group
 *   C1–C3, C6  a consent that counts, live on the day the page is served
 *   C2  and with nothing recorded, no name
 *
 * C3 — A "NO" REACHES THE PAST, WHICH IS WHY THERE IS NO MATCH DATE HERE.
 * Consent is judged on `on`, the day the page is served, for every page,
 * finished scorecards included. Judged on the day the match was played, a
 * consent withdrawn since would go on naming him on every scorecard from
 * before the withdrawal, which is exactly what C3 and §1.6 forbid. The same
 * reading names him on an old scorecard once consent is recorded now; that is
 * §1.3 as written ("named in public only when consent is recorded for him"),
 * because a scorecard served today is published today. A match date passed in
 * by mistake is ignored.
 *
 * It follows that a page carrying names cannot be cached past the day, nor for
 * long within it: a withdrawal has to reach it "at once" (§1.6).
 *
 * BY SURFACE (docs/design/PUBLIC_BY_TERMS.md §5.1, slice 2). A read that
 * passes `surface` — "card", "live" or "board" — is judged by §5.1, line by
 * line, the first line that applies deciding, a missing fact a no
 * (surfaceStands() below). A read that passes none is judged exactly as
 * above, whatever else it passes: `byTerms` and the new consent fields are
 * not read, so nothing can be named by terms on that path. Every public read
 * today passes none, so every public page says what it said before this
 * design; slice 3 moves the reads onto a surface together with the facts
 * (db/149's four-argument public_name_facts()) the surface path needs.
 *
 * @param {NameFacts} facts
 * @returns {string}  "D Erasmus", or the label
 * @throws {TypeError} when `on` is not a YYYY-MM-DD day — there is no default,
 *   because a default "today" is a clock, and the wrong day is a wrong answer
 * @throws {RangeError} when `surface` is given and is not card, live or
 *   board: a typo'd surface is refused loudly, never answered
 */
export function publicName(facts) {
  const { on } = facts;
  if (!isDay(on)) throw new TypeError(`publicName needs the day the page is served as YYYY-MM-DD, not ${JSON.stringify(on)}`);
  const label = typeof facts.label === "string" && facts.label.trim() ? facts.label.trim() : POSITION_LABELS.player;
  const by = facts.surface;
  if (by !== undefined && !NAME_SURFACES.includes(/** @type {any} */ (by))) {
    throw new RangeError(`publicName judges the surfaces ${NAME_SURFACES.join(", ")}, not ${JSON.stringify(by)} — PUBLIC_BY_TERMS §1.1`);
  }

  const named = by === undefined
    ? facts.neverPublic === false                   // C5
      && facts.typed === false                      // L6
      && facts.schoolOnPlatform === true            // L5
      && facts.schoolPublished === true             // §1.1
      && facts.namesOff === false                   // C4
      && consentStands(facts.consents, on)          // C1, C2, C3, C6
    : surfaceStands(facts, on, by);                 // PUBLIC_BY_TERMS §5.1

  // A consenting boy whose record has no usable name is still a position.
  if (named) return initialAndSurname(facts.fullName, { surname: facts.surname, knownAs: facts.knownAs }) || label;
  // The 18 Nov rule (PUBLIC_DATA, after D4): a boy not named shows his initial
  // and the dots, never-public boys alike, wherever a surface exists for him.
  if (facts.initials === true && initialsStand(facts)) {
    return initialAndDots(facts.fullName, { surname: facts.surname, knownAs: facts.knownAs }) || label;
  }
  return label;
}

// ═══════════════════════════════════════════════════════════════════
//  The 18 Nov rule: an initial and fixed-length dots ("R ••••••")
// ═══════════════════════════════════════════════════════════════════

/**
 * Kameel, 18 Nov 2026 (PUBLIC_DATA, the dated notes after D4): "a boy without
 * public consent will be shown as his initial and fixed-length dots
 * ('R ••••••') on every public surface, never-public boys alike. Decided, not
 * built; production after counsel."
 *
 * The dots are always six, whatever the surname's length, so they say nothing
 * about it. The initial is the one "R Pillay" would show (the known-as's, or
 * the first given name's): one letter, never two, never the surname's.
 *
 * WHO GETS IT. Every boy the rule does not name, for whatever reason — no
 * consent, a no, a never-public mark, names off for his age group — so a
 * stranger still cannot tell those apart ("R ••••••" is one string for all of
 * them, as "Batter" was). Only where a surface exists for him at all: a player
 * record (a name the scorer typed is never said, L6), his school on the
 * platform (L5) and his side published (§1.1). Outside those he stays a
 * position, as before.
 *
 * SWITCHED BY THE CALLER, as `byTermsAllowed` is: only an exact
 * `initials: true` opens it. Every read passes false until its deployment says
 * otherwise (services/api/server.mjs PUBLIC_NAME_INITIALS: on in the demo,
 * off in production until Kameel says counsel has read it).
 */
export const NAME_DOTS = "••••••";

/** Where the dots may stand in for a name: the surface exists for him (L6, L5, §1.1). @param {NameFacts} facts */
const initialsStand = (facts) =>
  facts.typed === false && facts.schoolOnPlatform === true && facts.schoolPublished === true;

/**
 * "R ••••••": the initial initialAndSurname() would show, and the six dots.
 * "" when the name gives no given-name initial (an empty record, or one that
 * is all surname: "van der Merwe"), and the caller shows the position.
 * @param {string|null|undefined} fullName
 * @param {{surname?: string|null, knownAs?: string|null}} [names]
 * @returns {string}
 */
export function initialAndDots(fullName, names = {}) {
  const shown = initialAndSurname(fullName, names);
  // The formatter's answer is "D Erasmus", a lone "S" (a one-word name), or a
  // surname alone; only the first two carry a given-name initial.
  const first = shown.split(" ")[0] ?? "";
  const initial = /^\p{L}$/u.test(first) ? first : "";
  return initial ? `${initial} ${NAME_DOTS}` : "";
}

// ═══════════════════════════════════════════════════════════════════
//  PUBLIC_BY_TERMS §5.1 — the rule in order, one surface at a time
// ═══════════════════════════════════════════════════════════════════

/**
 * §1.1's three surfaces: the scorecard after the match, the live page while
 * play is on, the school's honours board. The only surfaces a public-name
 * consent or a by-terms record can reach; the stream caption is D2's own rule
 * (STREAM_CAPTION) and is never one of these.
 * @type {readonly ("card"|"live"|"board")[]}
 */
export const NAME_SURFACES = Object.freeze(/** @type {const} */ (["card", "live", "board"]));

/**
 * The surfaces a yes to the old single wording (`public-names-2026-10`,
 * "public match pages") names: the match pages, live and after. Never the
 * board. Its no covers all three (B1: wording narrows a yes, never a no).
 */
const OLD_WORDING_YES = Object.freeze(["card", "live"]);

/**
 * §5.1 for one child, one surface and the day served. Lines 1–7, in order.
 *
 *   1  the surface exists for him: not a typed name (L6), his side's school
 *      on the platform (L5), and the surface published for him
 *      (`schoolPublished`: his side of the fixture for card and live; for
 *      board, the read serving the board passes it only for an honour that
 *      is public, not withdrawn, and awarded at the school being read)
 *   2  a never-public mark → not named
 *   3  names off for his age group or the side's, or no date of birth on
 *      file (the database folds that into `namesOff`) → not named
 *   4  his own standing no, from twelve → not named. Once he has a record
 *      given at eighteen or later, only his records are read: line 5 over his
 *      own, and line 6 is not reached (a by-terms record is a guardian's)
 *   5  the latest explicit answer for this surface, by the day it was given;
 *      a no wins a tie on the day:
 *        B2  a no counts if its giver was competent the day it was given;
 *            a yes only if its giver is also live today (`giverLive`)
 *        B1  a no covers every surface its wording could reach (the old
 *            wording: all three); a yes only the surfaces its wording named
 *            (the old wording: card and live)
 *   6  no explicit answer counts: named only if the caller allows by terms
 *      (`byTermsAllowed === true`) and the database found line 6 to hold
 *      (`byTerms === true`) — and nobody, guardian or pupil, has a no for
 *      this surface that line 5 does not count (Reading 3, below)
 *   7  otherwise not named
 *
 * @param {NameFacts} facts
 * @param {string} on  YYYY-MM-DD
 * @param {"card"|"live"|"board"} at
 * @returns {boolean}
 */
function surfaceStands(facts, on, at) {
  if (!(facts.typed === false && facts.schoolOnPlatform === true && facts.schoolPublished === true)) return false; // 1
  if (facts.neverPublic !== false) return false;                                                                 // 2
  if (facts.namesOff !== false) return false;                                                                    // 3

  const known = (Array.isArray(facts.consents) ? facts.consents : []).filter((c) =>
    c != null && (c.by === "guardian" || c.by === "pupil"));
  const counting = known.filter((c) => c.competent === true);

  // 4. His own.
  const his = counting.filter((c) => c.by === "pupil");
  const hisAnswers = his.flatMap((c) => answersOf(c, on, at));
  // "Any record of his own": on any wording, which the database answers as
  // `ownAdult` over every wording (db/155), since the records passed are
  // only the wordings that reach this surface.
  if (facts.ownAdult === true || his.some((c) => c.adult === true && isDay(c.givenOn) && c.givenOn <= on)) {
    return latestAnswer(hisAnswers) === true;
  }
  if (hisAnswers.some((a) => !a.yes)) return false;

  // 5. The latest explicit answer from a guardian.
  const theirs = latestAnswer(counting.filter((c) => c.by === "guardian").flatMap((c) => answersOf(c, on, at)));
  if (theirs !== null) return theirs;

  // Reading 3 (13 Nov 2026, Kameel: "As recommended: an uncounted no still
  // stops the default"). A no line 5 does not count — its giver was not
  // competent the day it was given, say a guardian whose link was not yet
  // verified — still stops line 6 (§0.4, must-never 3: no default outvotes a
  // no, whoever gave it). It is read only here, once no counted answer
  // decided, so it never overrides a counted yes, earlier or later; and past
  // the adult switch (line 4) it is never reached.
  if (known.some((c) => c.competent !== true && answersOf(c, on, at).some((a) => !a.yes))) return false;

  // 6. Public by terms; 7, otherwise not named.
  return facts.byTermsAllowed === true && facts.byTerms === true;
}

/**
 * The explicit answers one record gives for surface `at`, by the day each was
 * given. A record is one giver's latest act on one wording, as
 * public_name_facts() passes it (DISTINCT ON the giver, db/116), so its end
 * is that giver's own no — a withdrawal — never another record's start:
 *
 *   a refusal, a record ending the day it begins → a no that day
 *   any other record                              → a yes the day it began,
 *                                                   and a no the day it ended
 *
 * A record that begins after `on` has not begun. A day that cannot be read
 * fails closed: an unreadable start or end, or an end before the start, is a
 * no on `on`, the latest it could be.
 *
 * @param {NameConsent} c  competent, by a guardian or the pupil
 * @param {string} on
 * @param {"card"|"live"|"board"} at
 * @returns {{day: string, yes: boolean}[]}
 */
function answersOf(c, on, at) {
  const wording = c.surface;
  const noHere = !NAME_SURFACES.includes(/** @type {any} */ (wording)) || wording === at;
  const yesHere = wording === null ? OLD_WORDING_YES.includes(at) : wording === at;
  /** @type {{day: string, yes: boolean}[]} */
  const out = [];
  if (!isDay(c.givenOn)) return noHere ? [{ day: on, yes: false }] : out;
  if (c.givenOn > on) return out;
  if (c.endedOn === c.givenOn) return noHere ? [{ day: c.givenOn, yes: false }] : out;
  // An end before its start is a record nobody can read (db/47's CHECK keeps
  // it out of SQL, but the rule does not lean on that): a no on `on`.
  if (isDay(c.endedOn) && c.endedOn < c.givenOn) return noHere ? [{ day: on, yes: false }] : out;
  if (yesHere && c.giverLive === true && (c.by === "guardian" || c.adult === true)) out.push({ day: c.givenOn, yes: true });
  if (c.endedOn != null && noHere) {
    if (!isDay(c.endedOn)) out.push({ day: on, yes: false });
    else if (c.endedOn <= on) out.push({ day: c.endedOn, yes: false });
  }
  return out;
}

/**
 * The latest answer: true for a yes, false for a no, null when there is none.
 * A tie on the day goes to the no (§5a: a no is never outvoted by a yes).
 * @param {{day: string, yes: boolean}[]} answers
 * @returns {boolean|null}
 */
function latestAnswer(answers) {
  if (!answers.length) return null;
  const day = answers.reduce((d, a) => (a.day > d ? a.day : d), "");
  return answers.filter((a) => a.day === day).every((a) => a.yes);
}

// ═══════════════════════════════════════════════════════════════════
//  PUBLIC_BY_TERMS §4.1 — the terms versions
// ═══════════════════════════════════════════════════════════════════

/**
 * The guardian's terms, by version. Compared through TERMS_VERSIONS, never by
 * string order (§4.1).
 *
 *   ISSUED     the terms in force today (GUARDIAN_TERMS; the web's
 *              GUARDIAN_TERMS_VERSION and every `self` link's literal)
 *   OPT_IN     CONSENT_V2's, approved 6 Nov 2026 and never issued: reserved
 *              for tier C
 *   BY_TERMS   this design's tier A: agreeing to it, on a screen that showed
 *              the public notice, is the act that can make a child public by
 *              terms. The first version guardian_terms_agree() alone records
 *              (§6.1, slice 4)
 *
 *   FORCED_CHOICE  tier B's words (§4.6): the parent chooses each detail
 *              before she agrees. Held beside tier A's from the start, so a
 *              fall to tier B is a setting; its hash lands in slice 5
 */
export const TERMS = Object.freeze({
  ISSUED: "popia-2026-01",
  OPT_IN: "popia-2026-02",
  BY_TERMS: "popia-2026-03",
  FORCED_CHOICE: "popia-2026-04",
});

/**
 * Every terms version, oldest first. The SQL copy (slice 4) is held to this
 * one, in order, by packages/policy/test/public-by-terms.test.mjs, as
 * notifications.mjs KINDS is held to its migration.
 * @type {readonly string[]}
 */
export const TERMS_VERSIONS = Object.freeze([TERMS.ISSUED, TERMS.OPT_IN, TERMS.BY_TERMS, TERMS.FORCED_CHOICE]);

/**
 * A version's place in TERMS_VERSIONS.
 * @param {unknown} version
 * @returns {number}
 * @throws {RangeError} for a version the list does not hold: an unknown
 *   version is refused, never ordered by its spelling
 */
export function termsRank(version) {
  const i = TERMS_VERSIONS.indexOf(/** @type {any} */ (version));
  if (i < 0) throw new RangeError(`no terms version ${JSON.stringify(version)} — PUBLIC_BY_TERMS §4.1 lists ${TERMS_VERSIONS.join(", ")}`);
  return i;
}

/**
 * Whether `version` is `floor` or later, by the list: termsAtLeast(v,
 * TERMS.BY_TERMS) is "-03 or later", which the two old writers refuse
 * (§6.1).
 * @param {unknown} version @param {unknown} floor
 * @throws {RangeError} when either is not on the list
 */
export const termsAtLeast = (version, floor) => termsRank(version) >= termsRank(floor);

/**
 * Whether a consent that counts is live on the day `on`.
 *
 * C6 — TURNING EIGHTEEN. From his eighteenth birthday his own consent counts;
 * until he gives it, his guardian's stands. So: once there is a record from
 * him that counts, his records alone govern and his guardian's are set aside —
 * his own "no" outweighs a guardian's "yes" still on file. Until then his
 * guardian's records govern, including the one given while he was a minor,
 * which carries on past his birthday. A record he made before eighteen is not
 * a competent consent: it names nobody, and it does not displace his
 * guardian's either — EXCEPT his "no" from his twelfth birthday (PUBLIC_DATA
 * C1, C4, Changed 21 Oct 2026; READERS_child_data Q7), which
 * public_name_facts() marks competent (db/116), so his records govern and his
 * refusal stands whatever a guardian says, until his own "yes" at eighteen. (A child who must never appear, at any age, is C5's
 * business, not a consent record's.)
 *
 * THE LATEST RECORD GOVERNS. Consent is versioned: a new version starts as the
 * last one ends. When two records disagree — one guardian's consent still
 * open, the other's since withdrawn — the later one decides, so a "no" given
 * after a "yes" is never outvoted by it. A tie on the day goes to the one that
 * has ended. A record that begins after `on` has not begun.
 *
 * @param {readonly NameConsent[]|undefined} consents
 * @param {string} on  YYYY-MM-DD
 */
function consentStands(consents, on) {
  const counting = (Array.isArray(consents) ? consents : []).filter((c) =>
    c != null && c.competent === true && (c.by === "guardian" || c.by === "pupil")
    && isDay(c.givenOn) && c.givenOn <= on);

  const his = counting.filter((c) => c.by === "pupil");
  const governing = his.length ? his : counting.filter((c) => c.by === "guardian");
  if (!governing.length) return false;                                  // C2

  const latest = governing.reduce((d, c) => (c.givenOn > d ? c.givenOn : d), "");
  return governing.filter((c) => c.givenOn === latest).every((c) => liveOn(c, on));
}

/**
 * Live on `on`: begun (checked above) and not yet ended. An end on the day
 * itself is an end — a withdrawal takes effect the day it is made (C3). An end
 * that is not a readable day is an end too.
 *
 * @param {NameConsent} c
 * @param {string} on
 */
const liveOn = (c, on) => c.endedOn == null || (isDay(c.endedOn) && on < c.endedOn);

// ═══════════════════════════════════════════════════════════════════
//  §1.4 — Initial and surname
// ═══════════════════════════════════════════════════════════════════

/**
 * Lower-case particles that belong to the surname they precede: Afrikaans,
 * Dutch and French, and the Portuguese ones common in South Africa. Compounds
 * ("van der", "van den", "de la") are runs of these. "vd" is a register's
 * short "van der".
 */
const PARTICLES = new Set([
  "van", "der", "den", "de", "du", "le", "la", "von", "te", "ter", "ten", "'t", "vd",
  "da", "das", "dos", "des",
]);

/** Generational suffixes, which are not the surname. */
const SUFFIX = /^(jnr|jr|snr|sr|ii|iii|iv)\.?$/i;

/** @param {string} s */
const words = (s) => s.split(/[\s,]+/u).filter(Boolean);

/** Brackets and quotes set aside: a known-as written into the full name. @param {string} s */
const unbracket = (s) => s.normalize("NFC").replace(/\([^)]*\)|\[[^\]]*\]|"[^"]*"|“[^”]*”/gu, " ");

/** A stored name as a display string, or "" when nothing usable is stored. @param {unknown} s */
const stored = (s) => (typeof s === "string" ? s.normalize("NFC").replace(/\s+/gu, " ").trim() : "");

/** @param {string[]} ws */
const dropSuffix = (ws) => {
  while (ws.length > 1 && SUFFIX.test(ws[ws.length - 1])) ws.pop();
  return ws;
};

/** The first letter of a word, capitalised: "Mary-Anne" → "M", "A.B." → "A". @param {string} w */
const initialOf = (w) => (w.match(/\p{L}/u)?.[0] ?? "").toUpperCase();

/** @param {string[]} given @param {string[]} surname */
const compose = (given, surname) =>
  [given.length ? initialOf(given[0]) : "", surname.join(" ")].filter(Boolean).join(" ");

/**
 * "D Erasmus": the first given name's initial and the surname. Never more —
 * not a second initial, not a first name.
 *
 * THE STORED SURNAME FIRST. db/47 gave player a `surname` and a `known_as`,
 * filled by the office. When the surname is there it is used as stored, and
 * nothing about it is guessed: "Maria Santos Silva" with surname "Santos
 * Silva" is "M Santos Silva", "Khumalo Sipho" with surname "Khumalo" is
 * "S Khumalo". The initial is then the known-as's, when there is one (a boy
 * registered "Johannes" and known as "Hannes" is "H Botha" — still one
 * letter), or else the first word of the full name once the surname is taken
 * out of it, wherever it stood.
 *
 * THE HEURISTIC, when no surname is stored. `full_name` has no split between
 * given names and surname, so the surname is guessed:
 *
 *   - the last word, with any lower-case particles before it ("van der
 *     Merwe", "de la Rey", "du Plessis"), and a capitalised particle heading
 *     such a run ("Van der Merwe");
 *   - "Surname, Given names" — a register's form — read the other way round;
 *   - a known-as in brackets or quotes, and a Jnr/Snr/II, set aside;
 *   - a name of one word shows its initial alone: "Sipho" → "S", because it
 *     cannot tell a first name from a surname, and a first name alone is
 *     never shown (§1.4);
 *   - a name that is all surname ("van der Merwe") shows the surname alone.
 *
 * A stored known-as gives the initial here too, once a surname has been
 * found. The heuristic cannot know that "Andile" in "Sipho Andile Khumalo" is
 * a second given name rather than part of the surname — it guesses,
 * correctly there, that the surname is one word — and without a stored
 * surname it gets these wrong:
 *
 *   "Pieter De Villiers"   → "P Villiers"   capitalised particle, no run after it
 *   "Maria Santos Silva"   → "M Silva"      a two-word surname with no particle
 *   "Khumalo Sipho"        → "K Sipho"      surname first with no comma: a first
 *                                           name shown, the one real leak
 *   "Jan VAN DER MERWE"    → "J MERWE"      particles in capitals
 *
 * @param {string|null|undefined} fullName
 * @param {{surname?: string|null, knownAs?: string|null}} [names]
 *   player.surname and player.known_as, as stored; either may be absent
 * @returns {string}  "" when there is no name to show
 */
export function initialAndSurname(fullName, names = {}) {
  const surname = stored(names?.surname);
  const knownAs = stored(names?.knownAs);
  const alias = knownAs ? initialOf(words(unbracket(knownAs))[0] ?? "") : "";

  if (surname) {
    return [alias || initialOf(givenOutside(fullName, surname)), surname].filter(Boolean).join(" ");
  }

  if (typeof fullName !== "string") return "";
  const s = unbracket(fullName);

  const comma = s.indexOf(",");
  if (comma >= 0) {
    const sur = dropSuffix(words(s.slice(0, comma)));
    if (sur.length) return alias ? compose([alias], sur) : compose(words(s.slice(comma + 1)), sur);
  }

  const ws = dropSuffix(words(s));
  if (!ws.length) return "";
  if (ws.length === 1) return initialOf(ws[0]);

  const isParticle = (/** @type {string} */ w) => PARTICLES.has(w.toLowerCase());
  let i = ws.length - 1;
  while (i > 0 && isParticle(ws[i - 1]) && ws[i - 1] === ws[i - 1].toLowerCase()) i--;
  // "Van der Merwe": a capitalised particle that heads a lower-case run.
  if (i > 0 && i < ws.length - 1 && isParticle(ws[i - 1])) i--;
  return compose(alias ? [alias] : ws.slice(0, i), ws.slice(i));
}

/**
 * The first given name in a full name, once a stored surname is taken out of
 * it — wherever it stands, and whatever its capitals. "" when nothing is left.
 *
 * @param {string|null|undefined} fullName
 * @param {string} surname  as stored, non-empty
 */
function givenOutside(fullName, surname) {
  if (typeof fullName !== "string") return "";
  const s = unbracket(fullName);
  const comma = s.indexOf(",");
  // "Surname, Given names": the given names are after the comma.
  const ws = dropSuffix(words(comma >= 0 ? s.slice(comma + 1) : s));
  const sur = words(surname).map((w) => w.toLowerCase());
  if (comma < 0 && sur.length) {
    for (let at = 0; at + sur.length <= ws.length; at++) {
      if (sur.every((w, k) => ws[at + k].toLowerCase() === w)) {
        ws.splice(at, sur.length);
        break;
      }
    }
  }
  return ws[0] ?? "";
}
