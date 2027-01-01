/**
 * SCRBRD — physical tables, and the capabilities that govern them.
 *
 * This is the bridge between the abstract model (capabilities.mjs,
 * roles.mjs, authorize.mjs) and the database. It says, for each table that
 * carries security weight:
 *
 *   - which capability governs reading and writing it
 *   - how a row's scope anchors resolve (school / team / person / fixture)
 *   - which columns are masked, and behind which capability
 *
 * Both surfaces are generated from here: the SQL policies in
 * db/02_rls_policies.sql, and the client read layer. They cannot drift,
 * because there is one definition.
 *
 * On masking: a masked column is gated by its OWN capability, evaluated per
 * row. That is stronger than the previous model, where masking was decided
 * once per role for the whole query. A physio sees clinical notes for players
 * their assignment covers and nothing outside it, from the same view, without
 * the application choosing which view to read.
 */

/**
 * A NOTE ON DERIVED ANCHORS, because it is load-bearing and not obvious.
 *
 * Several tables here resolve a scope anchor through a subquery — an injury's
 * team comes from `(SELECT p.team_code FROM player p WHERE p.id = …)`, and a
 * skill assessment's school likewise. Those subqueries run inside a row-level
 * policy, and they are THEMSELVES subject to row-level security on the table
 * they read.
 *
 * So when the caller cannot read the anchor's source row, the subquery yields
 * NULL — and a NULL on a resource narrows. The effect is defence in depth that
 * fails closed: a 1XI coach is kept out of a U16B player's assessment twice
 * over, once because the team anchor does not match and once because they
 * cannot read the player row the anchor is derived from, so it never resolves
 * at all.
 *
 * Worth knowing when reading a falsification that does not fail. Widening the
 * team anchor on player_skill alone leaves the refusal intact, because the
 * player policy is still making the anchor NULL; both have to be widened
 * before the write goes through. That is the correct behaviour and a confusing
 * afternoon if you do not expect it.
 *
 * THE FIXTURE ANCHORS ARE THE EXCEPTION, from db/39 on. Seven tables keyed on
 * a match (viaMatch() below) resolve school and team through match_school()
 * and match_team(), the SECURITY DEFINER helpers db/02 built for the scoring
 * tables, rather than through a subquery under the caller's own RLS. For
 * those seven the "defence" was never defence: for the six read under
 * fixture.read the capability check IS the match's own read check, so the
 * subquery added nothing, and for match_availability it hid a pupil's own
 * declaration from him whenever his team assignment could not read the
 * fixture. The anchor is metadata; app_can() still decides.
 *
 * `trip` and `match_squad` are NOT converted, deliberately: resolving their
 * anchor would widen what a driver and a granted enquiry can read beyond what
 * either role was meant to reach. docs/rls-anchor-audit.md has the whole
 * table-by-table reasoning and the narrower rules proposed instead; for
 * `trip`, db/41 is the narrower rule (see the trip entry below). The
 * player-anchored tables keep their subqueries too — no role is blind through
 * them, and the defence in depth above is real there.
 */

/**
 * A fixture's school and team, as the SECURITY DEFINER helpers answer them.
 * See the note above; db/39 is where a live database received this.
 * @param {string} table
 */
const viaMatch = (table) => ({
  school: `(match_school(${table}.match_id))`,
  team:   `(match_team(${table}.match_id))`,
});
/**
 * A fixture's school and team for the SIDE a row is about, as the SECURITY
 * DEFINER helpers db/191 adds answer them: the home side when the row's
 * school is the host, the away side when it is the visiting tenant, and
 * nothing (so app_can() refuses) for any other school. The row's school_id
 * says which side it is on; the trigger on the table holds it to the boy's
 * own school and to one of the fixture's two (db/191). A fixture between two
 * sides of ONE school anchors at the home side, as before.
 * @param {string} table
 */
const viaSide = (table) => ({
  school: `(match_side_school(${table}.match_id, ${table}.school_id))`,
  team:   `(match_side_team(${table}.match_id, ${table}.school_id))`,
});
/**
 * A row about one boy, anchored as his injury row is: his school as the row
 * states it, his CURRENT side through the player row (under the caller's own
 * RLS, so the defence in depth above holds), and the boy himself. The
 * injury entry spells the same three out by hand, as db/09 shipped them.
 * @param {string} table
 */
const viaPlayer = (table) => ({
  school: "school_id",
  team:   `(SELECT p.team_code FROM player p WHERE p.id = ${table}.player_id)`,
  person: "player_id",
});
/**
 * A scope-anchor map: resource dimension → SQL column or expression. A null
 * value declares the dimension absent on purpose.
 * @typedef {{school?: string|null, team?: string|null, person?: string|null, fixture?: string|null, season?: string|null}} Anchors
 *
 * @typedef {object} TableDef
 * @property {string}  read                 capability name, or a parenthesised SQL expression
 * @property {string}  [readAlso]           a second read capability, same convention
 * @property {string}  write                capability name, or a parenthesised SQL expression
 * @property {Anchors} anchors
 * @property {Anchors[]} [readAnchors]      further scopes a row may be READ through
 * @property {string}  [visibleWhen]        SQL: rows visible regardless of capability
 * @property {Record<string, string[]>} [masked]         capability → columns, team-anchored
 * @property {Record<string, string[]>} [maskedAnyTeam]  capability → columns, school-anchored
 */

/** @type {Record<string, TableDef>} */
export const TABLES = {
  // ── Tenancy and directory ────────────────────────────────────────────
  school: {
    // A tenant list. Nothing in here is confidential on its own — a school's
    // name and province are public — but with RLS off the table answered
    // "who else uses SCRBRD?" to anyone with a login, which is a commercial
    // disclosure the platform has no business making.
    read:  "school.read",
    write: "school.manage",
    // No team, person or fixture key: a school is not about any of them.
    anchors: { school: "id" },
    // Everyone attached to a school can see that school, whether or not they
    // hold school.read: a guardian needs their child's school to have a name.
    // Scoped to the assignments the person actually holds.
    visibleWhen: `EXISTS (SELECT 1 FROM role_assignment a
                           WHERE a.person_id = app_user_id() AND a.active
                             AND (a.school_id IS NULL OR a.school_id = school.id))`,
    masked: {},
  },

  app_user: {
    // Names and email addresses for every person on the platform, minors
    // included. With RLS off this was a cross-tenant directory: one login and
    // the whole user table, every school.
    read:  "user.read",
    write: "user.role.assign",
    anchors: { school: "school_id", team: null, person: "id" },
    // You can always read yourself. Without this the session profile route
    // could not fetch the signed-in person's own name, because user.read is a
    // leadership capability and most people do not hold it.
    visibleWhen: "id = app_user_id()",
    masked: {},
  },

  player: {
    read:  "player.profile.read",
    write: "player.profile.manage",
    anchors: { school: "school_id", team: "team_code", person: "id" },
    // The roster. A named exception that widens WHICH ROWS a coach sees, from
    // their own squad to every child at the school — and nothing about which
    // columns, which the mask groups below still decide per row.
    //
    // Without it a coach cannot find a player in another side to ask about,
    // cannot consider one for a trial, and cannot be told that a boy is about
    // to age out of the band below them. The access-request workflow in
    // particular had no starting point: you cannot request access to someone
    // you cannot see exists.
    visibleWhen: `app_can('player.roster.read', player.school_id, '*'::text,
                          '00000000-0000-0000-0000-000000000000'::uuid,
                          '00000000-0000-0000-0000-000000000000'::uuid)`,
    // A minor's personal information, in three tiers rather than one.
    //
    // `born` used to sit with the contact details, which meant a coach could
    // not see how old a boy was — and a coach picking a U13 side who cannot
    // see an age cannot avoid selecting a fifteen-year-old into it. Age is
    // operational information for anyone who selects a team, so it has its own
    // capability and the people who pick sides hold it.
    //
    // The ID number is the opposite direction. It is the most dangerous field
    // about a child anywhere in this schema — issued once, never changed, and
    // useful to a fraudster for the rest of their life — and it is needed for
    // registration and a union's paperwork by nobody but the school office. A
    // coach does not see it.
    // A ROSTER.
    //
    // Every coach at the school can see that a child exists, which team they
    // are in, what they play and which AGE GROUP he is in. That is what a coach
    // needs to find a player to ask about, to consider one for a trial, and to
    // avoid putting a fifteen-year-old in a U13 side.
    //
    // Everything else stays with the side that boy actually plays for, his date
    // of birth with it (Kameel, 30 Dec 2026: "Yes, own side only"; db/260). His
    // group for the season is player_masked.age_group, worked out from the date
    // for whoever holds player.age.read anywhere at his school: no column of
    // `player`, so it is not in these lists. It is never the date, the year or
    // an age in years.
    masked: {
      // His date of birth: whoever coaches or manages his side, and whoever
      // holds the capability for the whole school. db/09 shipped it for any
      // side (bornAnySide() in generate-rls.mjs); db/260 anchors it.
      "player.age.read": ["born"],
      // The ID number never widens, not even for the school office's own
      // coaches. It is anchored like everything else and held by almost
      // nobody.
      "player.identity.read": ["id_number"],
      // Contact and household. What a coach does not need to pick a team.
      "player.pii.read": [
        "email", "phone", "hometown", "houseatschool", "address", "guardian",
      ],
      // Height and weight, split out of the contact group. They are personal
      // information about a child's body rather than a way to reach them, and
      // the two were only ever together because one role denied them as a raw
      // list. A role that needs a bowler's height for load management does not
      // thereby need his home address.
      "player.biometric.read": ["height", "weight"],
      // SCRBRD-117. 'fit', 'injured', 'rehab', 'unavailable' is his health —
      // PUBLIC_DATA N2 treats even "unavailable" as health, and CSA p52 keeps
      // a child's medical needs out of "general view to other ... children"
      // (K3, db/55). It sat unmasked under player.profile.read, which a pupil
      // holds across his side. Behind the injury row's own tier now, anchored
      // to his team as the injury row is. db/09 shipped without it:
      // MASKED_SINCE_09 in generate-rls.mjs keeps db/09 as it shipped, and
      // db/58 rebuilds player_masked with it. A later file that rebuilds
      // player_masked must carry it too (rls.test.mjs checks db/58's list).
      "medical.status.read": ["fitness"],
    },
  },

  coach: {
    read:  "user.read",
    write: "user.role.assign",
    anchors: { school: "school_id", team: "team_code", person: "id" },
    masked: { "player.pii.read": ["email", "phone", "born", "hometown", "address"] },
  },

  staff: {
    // Staff carry no team anchor, so a team-scoped assignment reaches none of
    // them — a coach does not get a staff directory by virtue of coaching.
    read:  "user.read",
    write: "user.role.assign",
    anchors: { school: "school_id", team: null, person: "id" },
    masked: { "player.pii.read": ["email", "phone", "born", "hometown", "address"] },
  },

  adult_clearance: {
    // A school's record that it checked an adult: police clearance, the
    // Children's Act register, first aid, the driving permit. Anchored on the
    // school that did the checking, and only there — a check Hilton made is
    // not a check WES may lean on, and whether one should travel with the
    // person is the passport question, a consent decision for later. The
    // person's OWN rows are readable through a hand-written identity policy
    // in db/08; this entry is the school's side.
    read:  "clearance.read",
    write: "clearance.manage",
    anchors: { school: "school_id" },
    masked: {},
  },
  honour: {
    // Colours, captaincy, player of the season: what a school says about a
    // boy in public. Read by whoever reads the roster he is on — a team-mate
    // sees the honours board, which is the point of one — and written by the
    // people who sign it. Never edited: withdrawn with a reason, and stays.
    //
    // The reason it was withdrawn (RECOGNITION D4, db/145) may be a conduct
    // matter and may name a third party: read by the school's deciders
    // (recognition.decide) and by whoever withdrew it, and by nobody else —
    // not the boy, his parent, the side's staff, the auditor (READERS Q2) or
    // the public (NEVER_PUBLIC). The withdrawer is not a capability, so the
    // rule lives in honour_withdrawn_reason(), which honour_masked calls;
    // db/145 also takes the column out of the application's SELECT on the
    // table itself, so no read reaches it any other way. The owner's key
    // reads no honour at all (D7: a RESTRICTIVE cut on platform-wide
    // assignments, every command).
    read:  "player.profile.read",
    write: "recognition.manage",
    anchors: { school: "school_id",
               team: "(SELECT p.team_code FROM player p WHERE p.id = honour.player_id)",
               person: "player_id" },
    // So is the captain's nomination an award answered (nomination_id,
    // db/144; db/145): whether the captain picked him is the nomination's,
    // read under D8 by the nominator and the side's staff and the deciders
    // (honour_nomination_id(), db/144's own tests). The capability keyed
    // here is the deciders'; the function holds the whole rule.
    masked: { "recognition.decide": ["withdrawn_reason"], "recognition.match.award": ["nomination_id"] },
  },
  cap_baseline: {
    // Where a side's cap numbers start: the caps awarded before the platform
    // was keeping the ledger. One row per side, kept by the same people who
    // award honours, read by anyone who reads the side.
    read:  "team.read",
    write: "recognition.manage",
    anchors: { school: "school_id", team: "team_code" },
    masked: {},
  },
  bowling_ceiling_open: {
    // The platform's own directive leaves the Open band unrestricted — see
    // bowling_directive in db/08. A high school may put its own ceiling on
    // it anyway; a club or academy may not (bowling_ceiling_school_only()
    // refuses the row outright). Read by whoever reads workload; the
    // visibleWhen widens that to whoever may SET it, since the three roles
    // who hold player.workload.manage do not all hold player.workload.read.
    read:  "player.workload.read",
    write: "player.workload.manage",
    visibleWhen: `app_can('player.workload.manage', bowling_ceiling_open.school_id, '*'::text,
                          '00000000-0000-0000-0000-000000000000'::uuid,
                          '00000000-0000-0000-0000-000000000000'::uuid)`,
    anchors: { school: "school_id" },
    masked: {},
  },
  // ── SCRBRD-110, phase 1 (db/60): the load record ─────────────────────
  // Added after db/09 shipped, so the generator emits these two into db/60
  // (TABLES_ADDED_SINCE_09 in generate-rls.mjs) and leaves db/09 as it was.
  load_unit: {
    // The unit vocabulary, platform-owned like `sport`: 'delivery' for
    // cricket. Readable by anyone signed in (a screen says "deliveries"
    // rather than "units"); written only by the platform. The design wrote
    // the read as a boolean expression, but a capability slot takes a NAME
    // (or an expression computing one), so the open read is the named
    // exception instead, and the capability is the platform's. "Anyone
    // signed in" became "anyone enrolled" when sign-up opened (SCRBRD-140
    // D14, db/81); db/60's generated block keeps the text it shipped with
    // (NARROWED_SINCE in generate-rls.mjs).
    read:  "platform.feature.manage",
    write: "platform.feature.manage",
    anchors: {},
    visibleWhen: "app_enrolled()",
    masked: {},
  },
  load_entry: {
    // One recording of one session's load for one boy: a nets or training
    // BAND (never a count), or a paper-scored match's exact deliveries. Read
    // at the load tier (coach, assistant, director of sport, physio, fitness,
    // the boy himself); written by the coach and the physio for his side, the
    // fitness coach, and the boy for himself. Anchored through the player, as
    // injury is, so a team-scoped coach reaches his own side and stops, and a
    // self-access assignment reaches one boy. NOT under the health consent:
    // a nets count is ordinary processing, like attendance (the design's Q5).
    // Never updated by the application (REVOKEd in db/60): a correction is a new
    // row naming the one it replaces, and load_entry_take_back() (db/229) marks
    // one taken back.
    read:  "player.workload.read",
    write: "player.workload.write",
    anchors: {
      school: "school_id",
      team:   "(SELECT p.team_code FROM player p WHERE p.id = load_entry.player_id)",
      person: "player_id",
    },
    masked: {},
  },
  // ── SCRBRD-110 phase 4 (db/268): fitness tests ──────────────────────
  capacity_test_kind: {
    // The ten tests a school may record: a closed list, like load_unit. It is
    // added to by a migration alone (db/268 takes every write from the
    // application), and holds nothing about a boy's size or shape.
    read:  "platform.feature.manage",
    write: "platform.feature.manage",
    anchors: {},
    visibleWhen: "app_enrolled()",
    masked: {},
  },
  capacity_test: {
    // One result: a boy, a test, a side of the body and a day. Read by the
    // staff who hold wellness.read over him while a health yes stands, and by
    // the boy and his parent always; fitness_reads() is that whole question,
    // and db/268 asks it again in a RESTRICTIVE policy, so the capability alone
    // opens nothing. Never read in a support session. Written by two doors
    // alone: a correction ends the old row and adds a new one.
    read:  "wellness.read",
    write: "fitness.test.write",
    anchors: {
      school: "school_id",
      team:   "(SELECT p.team_code FROM player p WHERE p.id = capacity_test.player_id)",
      person: "player_id",
    },
    visibleWhen: "fitness_reads(capacity_test.player_id)",
    masked: {},
  },
  // ── SCRBRD-120, phase 1 (db/63): the scorebook importer ─────────────
  // Added after db/09 shipped: emitted into db/63 (TABLES_ADDED_SINCE_09).
  // All three are keyed on the fixture's school, team and match, stamped from
  // the fixture by db/63's triggers, so a scorer assigned to one fixture
  // reaches that fixture's import and no other. Written by nobody directly:
  // db/63 REVOKEs INSERT, UPDATE and DELETE from the application, and every
  // change is a SECURITY DEFINER function that decides who and writes a
  // revision. db/63 adds a RESTRICTIVE cut on each (never under a support
  // session) and db/50's pad guard.
  scorebook_import: {
    // The import and its card. Read by the two roles that work on it
    // (scoring.import.read: the typist's and the confirmer's). Not by a
    // school's auditors since db/116 (READERS_child_data Q2: audit.read opens
    // the access log and the audit screen's own reads; the card carries the
    // confirmer's returned_note and confirm_note, which are the act's): they
    // read its history through scorebook_import_revision, which audit_log()
    // draws on. db/63's generated block keeps the arm it shipped with
    // (NARROWED_SINCE in generate-rls.mjs); db/116 re-emits the policy.
    read:  "scoring.import.read",
    write: "scoring.import.write",
    anchors: { school: "school_id", team: "team_code", fixture: "match_id" },
    masked: {},
  },
  scorebook_import_page: {
    // A photo's record: its key in the store, its hash and size. The photo
    // itself is read only through scorebook_page_open() (db/63), which asks
    // this same capability and writes access_log. NOT readable under
    // audit.read: a page carries twenty-two children's names (§5.2).
    read:  "scoring.import.read",
    write: "scoring.import.write",
    anchors: { school: "school_id", team: "team_code", fixture: "match_id" },
    masked: {},
  },
  scorebook_import_revision: {
    // Every card as it stood, who and when: the audit of an import (§4.5).
    // Readable as the import is.
    read:  "scoring.import.read",
    write: "scoring.import.write",
    anchors: { school: "school_id", team: "team_code", fixture: "match_id" },
    visibleWhen: "app_can('audit.read', scorebook_import_revision.school_id, scorebook_import_revision.team_code, '00000000-0000-0000-0000-000000000000'::uuid, scorebook_import_revision.match_id)",
    masked: {},
  },
  emergency_contact: {
    // Who to ring when something happens to a child. Read by the people around
    // him on the day, kept by his family and the office. Anchored through the
    // player's CURRENT side, as the injury row is: the coach who has him now
    // is the coach who needs the number. The driver is deliberately absent —
    // see trip_contacts() in db/08, which reaches him through the trip.
    read:  "player.emergency.read",
    write: "player.emergency.manage",
    anchors: {
      school: "school_id",
      team:   "(SELECT p.team_code FROM player p WHERE p.id = emergency_contact.player_id)",
      person: "player_id",
    },
    masked: {},
  },

  injury: {
    // Reading an injury row is reading AVAILABILITY — that a player is out,
    // and until when. This split is the reason a coach can pick a side without
    // reading a child's clinical record.
    //
    // The split used to be two-way, and the boundary was in the wrong place.
    // `injury_type` reads "Grade 2 hamstring strain" — it IS the diagnosis —
    // and it sat unmasked behind medical.status.read, which the `player`
    // bundle holds. A pupil could read what was wrong with a teammate. Only
    // `notes` and `physio` were protected, so the tier that was supposed to
    // separate availability from clinical information was letting the clinical
    // fact through in a column called "type".
    //
    // Three tiers now. Unmasked here is availability alone: date_injured,
    // rtw_date and restricted — that someone is out, and until when.
    read:  "medical.status.read",
    write: "medical.write",
    anchors: {
      school: "school_id",
      team:   "(SELECT p.team_code FROM player p WHERE p.id = injury.player_id)",
      person: "player_id",
    },
    masked: {
      // WHAT the injury is and how bad. Needed to manage a squad — bowling
      // loads, selection, return-to-play — so everyone who picks or manages a
      // side holds it, and a guardian holds it for their own children. A pupil
      // does not.
      //
      // GA-I19 (db/111) adds two here: whether emergency services were
      // called (how bad, in other words), and when the physio will next see
      // him (the clinical plan's clock). Neither is availability.
      "medical.nature.read": ["injury_type", "severity", "phase", "emergency_services", "next_review_on"],
      // The clinical record itself. A minor's health information. Medical
      // staff, the child, their parent, and the coach of the side that child
      // currently plays for — the last by scope: a coach assignment must name
      // a team and the anchors below resolve through the player, so a coach
      // reads the notes for their own squad and nobody else's.
      //
      // GA-I19 (db/111): who recorded it, and when the DSO was told of a
      // serious one (SG-12). The first is the author of a clinical record;
      // the second says a safeguarding notice went out about this child.
      "medical.details.read": ["notes", "physio", "recorded_by", "dso_notified_at"],
    },
    // recurs_injury_id (db/111) is unmasked: a link from one injury row to an
    // earlier one of the same boy's, which says nothing the two rows do not.
  },

  injury_review: {
    // GA-I19 (db/111): each later look at an injury by the physio, dated, with
    // the state it left the injury in. The injury row carries the current
    // state; these are its history. Read as the injury row is read, tier for
    // tier (D3): that a review happened, on which day, and what it left the
    // boy's availability as, at the status tier; the phase and when he is
    // next seen at the nature tier; the physio's words and who wrote them at
    // the clinical tier.
    //
    // Written by nobody through a policy: db/111 takes INSERT and UPDATE
    // away from the application, and injury_review_record() is the one door.
    // The generated write policies below therefore have no privilege to grant.
    // Hidden whole from a support session (db/111, Q7).
    read:  "medical.status.read",
    write: "medical.write",
    anchors: viaPlayer("injury_review"),
    masked: {
      "medical.nature.read":  ["phase_after", "next_review_on"],
      "medical.details.read": ["note", "reviewed_by"],
    },
  },

  match: {
    read:  "fixture.read",
    write: "fixture.update",
    anchors: { school: "school_id", team: "team_code", fixture: "id" },
    // BOTH SCHOOLS READ ONE FIXTURE.
    //
    // The same capability, asked at the away side's scope. A fixture between
    // two tenants is a single row, and the away school's coaches, parents and
    // scorer need it on their fixture list exactly as the home school's do —
    // without it, the second school on the platform cannot see the match it is
    // playing, which would push everyone straight back to keeping their own
    // copy.
    //
    // The question asked of the away anchors is identical to the one asked of
    // the home anchors: does this person hold fixture.read over THAT school and
    // team? So nothing is widened for anybody — an away school whose coaches
    // hold no fixture.read still sees nothing — and the predicate stays a
    // disjunction of scoped capability checks rather than an SQL exception.
    // See readPredicate() in generate-rls.mjs.
    //
    // Only the read has a second scope. WRITE stays anchored on the home side
    // alone: whoever hosts owns the fixture record, and an away school that
    // could edit it could move the venue or the time of somebody else's
    // Saturday. Asking to change it is a conversation, not a permission.
    readAnchors: [
      { school: "away_school_id", team: "away_team_code", fixture: "id" },
    ],
    masked: {},
  },

  ground: {
    // Where a fixture is played. Not sensitive — it is on the team sheet —
    // but it was one of four tables sitting with RLS switched off, which is a
    // different thing from a table deliberately open. facility.read is in the
    // floor bundle, so everyone attached to the school still sees it.
    read:  "facility.read",
    write: "facility.manage",
    anchors: { school: "school_id" },
    masked: {},
  },

  match_squad: {
    // The team sheet: which named minors are in which match squad. Reading it
    // is reading a list of children, and it had no policy at all.
    //
    // Governed by player.profile.read rather than fixture.read, because that
    // is what it is: a roster of identified minors, not a fixture detail. The
    // difference is a spectator, who holds fixture.read and should see the
    // score without also receiving a list of children by name and school.
    //
    // Every anchor is derived from the match, because the row itself carries
    // no school or team column. Deriving them is not optional under the
    // asymmetric NULL rule — a resource that does not state its school is
    // covered by no school-scoped assignment, so leaving them NULL would deny
    // everyone rather than fail open, and the squad would simply never load.
    read:  "player.profile.read",
    write: "team.select",
    // THE ANCHOR FOLLOWS THE SIDE, which it has to now that a fixture can have
    // two tenant sides. A home squad row belongs to the home school and team; an
    // away squad row belongs to the away school and team. Anchoring both on the
    // home side would mean an away coach could not name their own XI on the
    // shared fixture — and, worse, that a home coach holding team.select could
    // name the opposition's.
    //
    // Written as a CASE inside the anchor expression rather than as two
    // policies, because the anchors are what app_can() is asked about and the
    // row itself says which side it is on. For a fixture whose away side is not
    // a tenant, away_school_id is NULL and an away row therefore anchors at a
    // NULL school — which NARROWS under the asymmetric NULL rule, so nobody can
    // write a team sheet for a school SCRBRD does not host. That is the right
    // answer: their roster is their own school's business, exactly as their
    // registration and eligibility are.
    //
    // Left on the subquery by db/39, on purpose: resolving it would let a
    // coach holding a granted `enquiry` about one boy read which of another
    // side's fixtures that boy is named for. Whether that is what an enquiry
    // should buy is the product owner's call — docs/rls-anchor-audit.md.
    anchors: {
      school:  "(SELECT CASE WHEN match_squad.side = 'away' THEN m.away_school_id ELSE m.school_id END FROM match m WHERE m.id = match_squad.match_id)",
      team:    "(SELECT CASE WHEN match_squad.side = 'away' THEN m.away_team_code ELSE m.team_code END FROM match m WHERE m.id = match_squad.match_id)",
      person:  "player_id",
      fixture: "match_id",
    },
    masked: {},
  },

  competition: {
    // Previously ungoverned: `competitions` sat in NON_TABLE, so no policy was
    // generated and the read path carried no predicate — any authenticated
    // principal could read every institution's competitions.
    //
    // The modelling limit noted here — that a competition was readable only by
    // the school that created the row, so a genuinely shared league had to be
    // created platform-scoped with school_id NULL — is closed by
    // competition_entrant below. Visibility now derives from PARTICIPATION:
    // you can read a league you have a team in, evaluated in YOUR scope, not
    // the organiser's. The exception is written as a capability check rather
    // than bare existence, so entering a competition does not hand a person
    // who holds no competition.read a competition they could not otherwise
    // see — participation decides WHICH leagues are in reach, never WHETHER
    // the person may read leagues at all.
    read:  "competition.read",
    write: "competition.manage",
    anchors: { school: "school_id" },
    visibleWhen: "competition_visible(competition.id)",
    masked: {},
  },

  competition_entrant: {
    // Who is IN a league, and their standing in it. One row per team per
    // competition; the log table the League screen's ladder is derived from.
    //
    // Read and write part company here, and that is the point of the table.
    //
    // WRITING a ladder row is a tenant act: only Westville may edit Westville's
    // record, so the capability check is anchored to the row's own school.
    // READING one is not — a log with one row in it is not a log. So the read
    // side ORs in competition_visible(), which asks whether this person can
    // reach the COMPETITION, through the organiser or through any entrant.
    //
    // Safe because a ladder row carries nothing personal: a school, a team
    // code, and a points total. The row that WOULD be sensitive — the squad
    // that played — is in match_squad behind player.profile.read.
    read:  "competition.read",
    write: "competition.manage",
    visibleWhen: "competition_visible(competition_entrant.competition_id)",
    anchors: { school: "school_id", team: "(COALESCE(competition_entrant.team_code, '*'::text))" },
    masked: {},
  },

  competition_division: {
    // A tier within a competition — Division 1, Pool B. Read by whoever can
    // reach the competition, through the organiser or through any entrant,
    // and written by whoever administers the competition: competition.manage
    // at the organiser's school, which for a shared league (organiser NULL)
    // is only a platform-wide competition administrator.
    read:  "competition.read",
    write: "competition.manage",
    visibleWhen: "competition_visible(competition_division.competition_id)",
    anchors: { school: "(SELECT c.school_id FROM competition c WHERE c.id = competition_division.competition_id)" },
    masked: {},
  },

  // ── SCRBRD-114 phase 3a (db/69): match results and the table ─────────
  // Added after db/09 shipped: emitted into db/69 (TABLES_ADDED_SINCE_09).
  // Neither is written through these policies: db/69 REVOKEs INSERT, UPDATE
  // and DELETE from the application, and the only doors are its definer
  // functions (match_result_decide(), competition_points_adjust() and their
  // withdrawals), which ask the capability named here at the organiser.
  match_result_decision: {
    // A decision taken off the field (design §2.5): a side conceded, a side
    // did not arrive, the organiser awarded a match play could not settle.
    // Read as the fixture is read — both schools, at either scope — and by
    // whoever can reach the match's competition, as its result is (A1:
    // results are public once published; the reason is not, and no public
    // read selects it). Written under competition.manage at the organiser,
    // or for a friendly the home school's fixture.update (db/69 decides).
    read:  "fixture.read",
    write: "competition.manage",
    anchors: {
      school:  "(match_school(match_result_decision.match_id))",
      team:    "(match_team(match_result_decision.match_id))",
      fixture: "match_id",
    },
    readAnchors: [
      { school:  "(SELECT m.away_school_id FROM match m WHERE m.id = match_result_decision.match_id)",
        team:    "(SELECT m.away_team_code FROM match m WHERE m.id = match_result_decision.match_id)",
        fixture: "match_id" },
    ],
    visibleWhen: "competition_visible(match_competition_of(match_result_decision.match_id))",
    masked: {},
  },
  competition_points_adjustment: {
    // Points entered, never computed (parent design §5.4): an over-rate
    // penalty the umpires calculated, a conduct deduction, a correction.
    // Read by whoever can reach the competition, as its ladder is; written
    // under competition.conditions.manage at the organiser (§7.1), through
    // db/69's functions alone. Never deleted: withdrawn with a note.
    read:  "competition.read",
    write: "competition.conditions.manage",
    anchors: { school: "(competition_organiser(competition_points_adjustment.competition_id))" },
    visibleWhen: "competition_visible(competition_points_adjustment.competition_id)",
    masked: {},
  },
  // ── end SCRBRD-114 phase 3a ──────────────────────────────────────────

  // ── SCRBRD-114 phase 3c (db/72): knockout progression ──────────────
  // Added after db/09 shipped: emitted into db/72 (TABLES_ADDED_SINCE_09).
  match_progression: {
    // Where a knockout side came from: the earlier match, the result it was
    // resolved from, and any flag a later correction raised (design §5).
    // Read as the competition's results are — by whoever can reach it, and
    // at the organiser under competition.read — because the bracket is the
    // competition's; written by db/72's definer functions alone (the
    // application has no INSERT, UPDATE or DELETE), which ask
    // competition.conditions.manage to publish and competition.manage to
    // clear a flag, at the organiser.
    read:  "competition.read",
    write: "competition.manage",
    anchors: { school: "(competition_organiser(match_progression.competition_id))" },
    visibleWhen: "competition_visible(match_progression.competition_id)",
    masked: {},
  },
  // ── end SCRBRD-114 phase 3c ──────────────────────────────────────────

  // ── OFFICIAL_RESULT S1 (db/114): a result confirmed ────────────────
  // Added after db/09 shipped: emitted into db/114 (TABLES_ADDED_SINCE_09).
  match_result_confirmation: {
    // A second person standing behind a finished match's result, pinned to
    // the log's head and the result's hash (D1). Read as the result is —
    // the fixture's readers at either side, and whoever can reach its
    // competition — as match_result_decision is. db/114 takes INSERT, UPDATE
    // and DELETE from the application and lets it SELECT only the plain
    // columns (the revision, the time, the role word, the window, the lapse):
    // who confirmed or disputed, and every note, are said through
    // match_official_state() to whom D11 allows. Written by its doors alone.
    read:  "fixture.read",
    write: "result.confirm",
    anchors: {
      school:  "(match_school(match_result_confirmation.match_id))",
      team:    "(match_team(match_result_confirmation.match_id))",
      fixture: "match_id",
    },
    readAnchors: [
      { school:  "(SELECT m.away_school_id FROM match m WHERE m.id = match_result_confirmation.match_id)",
        team:    "(SELECT m.away_team_code FROM match m WHERE m.id = match_result_confirmation.match_id)",
        fixture: "match_id" },
    ],
    visibleWhen: "competition_visible(match_competition_of(match_result_confirmation.match_id))",
    masked: {},
  },
  // ── end OFFICIAL_RESULT S1 ────────────────────────────────────────────

  equipment: {
    // The school's kit: what it has, how many, in what state. Read by
    // whoever reads a side, kept by whoever manages one.
    read:  "team.read",
    write: "team.manage",
    anchors: { school: "school_id" },
    masked: {},
  },
  equipment_issue: {
    // Who has the school's kit. A named boy holding a bat is a fact about
    // him, so it reads under his profile — his coach, his family, the office
    // — and is written by whoever manages the side.
    read:  "player.profile.read",
    write: "team.manage",
    anchors: { school: "(SELECT e.school_id FROM equipment e WHERE e.id = equipment_issue.equipment_id)",
               team: "(SELECT p.team_code FROM player p WHERE p.id = equipment_issue.player_id)",
               person: "player_id" },
    masked: {},
  },

  training_session: {
    // A scheduled session: when, where, which team, run by whom. Not personal
    // data — it is on the noticeboard — which is why it is governed by
    // team.read and separated from the attendance register below.
    //
    // The split matters. Merging the two would mean a parent could not learn
    // that training moved to 06:30 without also being handed a list of every
    // child who attended, and a coach could not see the schedule for a team
    // they cover without the same. It is the same shape as injury: the
    // AVAILABILITY fact is widely readable, the roster of named minors is not.
    read:  "team.read",
    write: "team.manage",
    anchors: { school: "school_id", team: "team_code" },
    masked: {},
  },

  training_attendance: {
    // The register: which named minors were at which session. Reading it is
    // reading a list of children, so it is governed by player.profile.read —
    // not by team.read, which a spectator-adjacent role can hold.
    //
    // Anchors are derived from the session, because the row carries no school
    // or team column of its own. Deriving them is not optional under the
    // asymmetric NULL rule: a resource that does not state its school is
    // covered by no school-scoped assignment, so leaving them NULL would deny
    // everyone rather than fail open. Same reasoning as match_squad.
    read:  "player.profile.read",
    write: "team.manage",
    anchors: {
      school: "(SELECT t.school_id FROM training_session t WHERE t.id = training_attendance.session_id)",
      team:   "(SELECT t.team_code FROM training_session t WHERE t.id = training_attendance.session_id)",
      person: "player_id",
    },
    masked: {},
  },

  development_note: {
    // A coach's own writing about a child, and narrower than the ratings it
    // sits beside. player_skill is readable by the pupil — a boy may read his
    // own attribute scores, which is right. A note is a different record:
    // prose, candid, and frequently about things the attribute set has no
    // number for. It is held by the coaches of the side that child CURRENTLY
    // plays for, and by leadership, and by nobody else.
    //
    // Anchors resolve through the player, exactly as the assessments and the
    // injury record do, so a team-scoped coach reaches their own squad's notes
    // and stops there. A coach who loses the side loses the notes with it.
    read:  "player.note.read",
    write: "player.note.write",
    anchors: {
      school: "school_id",
      team:   "(SELECT p.team_code FROM player p WHERE p.id = development_note.player_id)",
      person: "player_id",
    },
  },

  player_skill: {
    // Development assessments — a coach's numeric judgement of a named child.
    // Governed by its own capability, player.development.read, which neither
    // spectator nor guardian holds: a parent reads their child's PROFILE and
    // their availability, and a coaching assessment of their technique is not
    // a document the platform hands over without the school choosing to.
    //
    // Anchors resolve through the player, so a team-scoped coach reaches their
    // own squad's assessments and no further.
    read:  "player.development.read",
    write: "player.development.write",
    anchors: {
      school: "(SELECT p.school_id FROM player p WHERE p.id = player_skill.player_id)",
      team:   "(SELECT p.team_code FROM player p WHERE p.id = player_skill.player_id)",
      person: "player_id",
    },
    masked: {},
  },

  notification: {
    // A notice, and the single hardest table in the schema to get right.
    //
    // The rule it exists to enforce: a notification can REDUCE what someone
    // receives and must never EXPAND what they may know. A notice whose body
    // reads "Theo Pretorius cleared for light training" is a medical
    // disclosure wearing a bell icon, and news.read is a floor capability that
    // very nearly everyone holds. Governing this table by news.read alone
    // would mean the notification feed became a side channel around every
    // other policy in this file — the exact thing the architecture note
    // forbids when it says a school administrator cannot grant themselves
    // notification access to information they cannot reach through RBAC.
    //
    // So each row DECLARES the capability its subject matter requires, and the
    // read policy demands BOTH: news.read to receive notices at all, AND the
    // row's own capability, evaluated in the SAME scope. A medical notice
    // needs medical.status.read; a fixture notice needs fixture.read; a
    // general one names news.read and adds nothing. required_capability is a
    // foreign key onto the generated capability catalogue, so a typo cannot
    // silently become a notice nobody can read.
    //
    // Publishing is scope-shaped for the same reason: the write capability is
    // derived from the row's own scope_level, so news.publish.team lets a
    // coach post to their team and does not let them post to the school.
    read:  "news.read",
    readAlso: "(notification.required_capability)",
    write: "('news.publish.' || notification.scope_level)",
    // A school-wide notice carries no team, and a NULL team narrows — which
    // would hide every school notice from every team-scoped coach. It is
    // ANY_SCOPE, declared, because a school notice genuinely is not about one
    // team.
    // A school-wide notice carries no team, and a notice about nobody in
    // particular carries no person. Both are COALESCE'd to ANY_SCOPE rather
    // than passed as NULL, because a NULL on a resource NARROWS — a school
    // notice with a null team would be invisible to every team-scoped coach.
    //
    // The person anchor is what keeps an injury alert from reaching a guardian
    // scoped to a different child: with it, their subject list has something
    // to fail against.
    anchors: {
      school: "school_id",
      team:   "(COALESCE(notification.team_code, '*'::text))",
      person: "(COALESCE(notification.subject_person_id, '00000000-0000-0000-0000-000000000000'::uuid))",
    },
    masked: {},
  },

  match_toss: {
    // Who won the toss and what they chose.
    //
    // This declaration is the fix for a real bug. The toss shipped with its
    // policies HAND-WRITTEN into db/09_rls_policies.sql — a generated file
    // whose header says not to — and they survived exactly as long as nobody
    // ran `pnpm rls:generate`. The first regeneration silently dropped row
    // security from match_toss altogether. Nothing but the "every table has
    // row security on" assertion in smoke-toss would have noticed.
    //
    // Read is fixture.read because a toss is announced: everyone who can see
    // the fixture can see who won it, parents on the boundary included.
    // Writing is scoring.start — the capability held by whoever opens the
    // match, which is the person standing there when the coin lands. It is
    // deliberately NOT fixture.update: that is for rescheduling and renaming
    // fixtures, and a scorer neither holds it nor should.
    read:  "fixture.read",
    write: "scoring.start",
    anchors: {
      ...viaMatch("match_toss"),
      fixture: "match_id",
    },
    masked: {},
  },

  match_broadcast: {
    // The decision to broadcast, and what the overlay may show. Read under
    // fixture.read so a coach can see whether Saturday is going out; written
    // under broadcast.publish, which is nobody's by default.
    //
    // The OVERLAY itself does not read this table — it calls broadcast_state(),
    // which is SECURITY DEFINER and returns nothing for an unpublished
    // fixture. That is deliberate: an overlay is watched by people with no
    // account, and a screen at a ground cannot depend on somebody's row-level
    // security. The publication row is what stands in for their permission.
    read:  "fixture.read",
    write: "broadcast.publish",
    anchors: {
      ...viaMatch("match_broadcast"),
      fixture: "match_id",
    },
    masked: {},
  },

  drs_review: {
    // A review of a delivery. Read by anyone who can read the fixture — the
    // decision is announced on the ground and belongs on the scorecard beside
    // the wicket it did or did not produce.
    //
    // Written under scoring.correct, not scoring.edit: recording that a
    // decision was reviewed and overturned is an amendment to what the log
    // already says happened, and the people trusted to correct a scorecard are
    // the people who should be trusted with it. An umpire holding
    // officiating.report files a report; that is a different document.
    //
    // The feature flag is NOT in this policy, deliberately. A flag says what
    // the product offers and a policy says who may see what; putting one in
    // the other would mean turning DRS on quietly widened somebody's read.
    // The gate is a trigger in db/08 — see drs_review_feature_gate().
    read:  "fixture.read",
    write: "scoring.correct",
    anchors: {
      ...viaMatch("drs_review"),
      fixture: "match_id",
    },
    masked: {},
  },

  derby: {
    // The NAME of a rivalry, not its record — the tally is derived. Read by
    // anyone who can read a fixture, since a derby's name is the least private
    // thing a school owns: it is on the blazer. Written under fixture.update,
    // the capability of the people who schedule and manage fixtures, because
    // naming the annual match against Michaelhouse is fixture administration
    // and not a competition-wide or platform decision.
    read:  "fixture.read",
    write: "fixture.update",
    anchors: { school: "school_id" },
    masked: {},
  },

  ground_condition: {
    // The groundsman's own record. facility.manage to write — the person who
    // rolled the square is the one who can describe it, the same reasoning as
    // the pitch report — and facility.read to see it, which is in the floor
    // bundle: a captain deciding whether to bring spinners, and a parent
    // asking whether Saturday will drain in time, both legitimately want it.
    //
    // Anchored through the ground rather than on its own school_id, though
    // that column exists and is NOT NULL. The column makes a write against a
    // ground that is not there fail loudly; the subquery is what the predicate
    // uses, because a denormalised anchor can drift from the row it claims and
    // an RLS predicate must not be able to.
    read:  "facility.read",
    write: "facility.manage",
    anchors: {
      school: "(SELECT g.school_id FROM ground g WHERE g.id = ground_condition.ground_id)",
    },
    masked: {},
  },

  // ── SCRBRD-123, phase 2 (db/67): the fixture planner's ground inputs ──
  // Added after db/09 shipped: emitted into db/67 (TABLES_ADDED_SINCE_09).
  // Both are the ground owner's, kept under the capability that already
  // keeps the ground and its condition report: facility.manage at the
  // ground's school, read under facility.read (the floor bundle, as the
  // ground itself is). Anchored through the ground, as ground_condition is.
  // A competition's manager reads them only through planner_inputs() (db/67),
  // which asks competition_conditions_manager(); db/67 adds the DELETE
  // policy by hand (a withdrawn window or a reopened ground is removed).
  ground_window: {
    // A slot a ground's owner offers for fixtures: to one competition, or
    // (competition_id NULL) to any. Not a booking: the planner may use it.
    read:  "facility.read",
    write: "facility.manage",
    anchors: {
      school: "(SELECT g.school_id FROM ground g WHERE g.id = ground_window.ground_id)",
    },
    masked: {},
  },
  ground_closure: {
    // A span the ground cannot be used, with a short reason ("reseeding the
    // square"). A closed field closes every pitch on it (the engine's rule).
    read:  "facility.read",
    write: "facility.manage",
    anchors: {
      school: "(SELECT g.school_id FROM ground g WHERE g.id = ground_closure.ground_id)",
    },
    masked: {},
  },

  match_official: {
    // Who is standing. Read by anyone who can read the fixture: the umpires'
    // names are announced at the toss, printed on the scorecard and known to
    // both sides — treating them as confidential would be a fiction, and the
    // fixture scope already decides who may know the match exists at all.
    //
    // Written under officiating.assign, which three roles already hold and
    // none could exercise until this table existed. Deliberately NOT
    // fixture.update: appointing officials and rescheduling a fixture are
    // different jobs, and a competition administrator who appoints panels
    // across a league should not thereby be able to move other schools'
    // matches.
    //
    // An official cannot appoint themselves — `official` carries
    // officiating.report, not officiating.assign. Same reasoning as the pitch
    // report above: closing that gap by widening either capability would hand
    // one job to the holders of the other.
    read:  "fixture.read",
    write: "officiating.assign",
    anchors: {
      ...viaMatch("match_official"),
      fixture: "match_id",
    },
    masked: {},
  },

  match_pitch_report: {
    // The state of the square before play. Read by anyone who can read the
    // fixture — captains and coaches need it before the toss, and it discloses
    // nothing about a person. Written under facility.manage, which is the
    // grounds staff's capability: the groundsman prepared the pitch and is the
    // one who can describe it.
    //
    // An umpire cannot file one. `official` carries officiating.report, not
    // facility.manage, and widening either capability to close that gap would
    // hand grounds management to officials or officiating to groundsmen. If
    // umpires should file pitch reports, that is a third capability and a
    // deliberate decision, not a quiet edit here.
    //
    // The school anchor is the MATCH's school, not the row's own school_id,
    // even though that column exists and is NOT NULL. The column is there to
    // make a write against a non-existent match fail loudly; the match is read
    // instead because a denormalised anchor can drift from the match it claims
    // and an RLS predicate must not be able to. From db/39 it is read through
    // match_school() rather than a subquery under the caller's RLS — see
    // viaMatch() at the top of this file.
    read:  "fixture.read",
    write: "facility.manage",
    anchors: {
      ...viaMatch("match_pitch_report"),
      fixture: "match_id",
    },
    masked: {},
  },

  vehicle: {
    // The school's own fleet. Read in the floor bundle under transport.read —
    // a parent seeing which bus their son is on is the point of the screen —
    // and written under transport.manage, which three roles hold.
    read:  "transport.read",
    write: "transport.manage",
    anchors: { school: "school_id" },
    masked: {},
  },

  trip: {
    // A bus to a fixture, anchored on the fixture.
    //
    // That anchor is what finally gives transport.drive somewhere to live: a
    // driver assigned to Saturday's match reaches Saturday's trip and no
    // other. The older build reached for an extra scope dimension to express
    // this; the fixture already does.
    //
    // The driver's own marks — departed, arrived — do NOT go through this
    // write capability. transport.drive is a capability to report on a trip,
    // not to change one, so it goes through trip_mark() in db/08 and a driver
    // never holds UPDATE on the row. Otherwise the person who drives the bus
    // could re-time it, swap the vehicle, or cancel it.
    //
    // STILL A PLAIN SUBQUERY, and that is a held decision, not an oversight.
    // Resolving it through match_school() would not give the driver HIS trip —
    // his assignment is school-wide, so he would read EVERY trip at the school
    // (docs/rls-anchor-audit.md). What gives him his own is hand-written in
    // db/41_trip_driver_own.sql, next to this generated policy and not in it:
    //
    //   trip_driver_own_read  (permissive)  the NAMED driver (driver_id)
    //       reads his own trip, under transport.read, anchored on the trip's
    //       own school_id and match_team() — never a subquery on match.
    //   match_trip_driver_read  (on match)  ...and the fixture of a live trip
    //       he drives, for the day-of screen, via the SECURITY DEFINER
    //       trip_driven_matches() (a policy on match reading trip under the
    //       caller's RLS would recurse through this one).
    //   trip_driver_own_only  (RESTRICTIVE)  where he reaches a fixture only
    //       as its driver, he sees his own trips on it and not the second bus
    //       — which this subquery would otherwise resolve for, now that he
    //       can read the fixture.
    //
    // And the two definer functions that took transport.drive school-wide are
    // narrowed there too: trip_contacts() gives the manifest to the named
    // driver only, and trip_mark() accepts the named driver (still holding
    // transport.drive) or transport.manage. So a driver assigned to
    // Saturday's match reaches Saturday's trip and no other — by the trip
    // naming him, which is what this entry always meant.
    read:  "transport.read",
    write: "transport.manage",
    anchors: {
      school:  "(SELECT m.school_id FROM match m WHERE m.id = trip.match_id)",
      team:    "(SELECT m.team_code FROM match m WHERE m.id = trip.match_id)",
      fixture: "match_id",
    },
    masked: {},
  },

  match_availability: {
    // A family's statement about one Saturday.
    //
    // Read under availability.read, which is narrower than team.read on
    // purpose — "unavailable, family" is a small window into a child's home
    // life and belongs to the people picking the side, not to everyone who can
    // see a team sheet. Written under availability.declare, which the player,
    // their guardian and the coaching staff all hold: a boy tells his coach at
    // practice as often as he fills in a form, and declared_by on the row is
    // what keeps those two apart.
    //
    // FOUR ANCHORS, and the person one is load-bearing. school and team come
    // from the MATCH, so a team-scoped coach reaches their own fixtures;
    // person resolves to the player, which is what lets a guardian reach their
    // own child's declaration and no other. Without it a guardian holding
    // availability.declare at a school could answer for every boy in it.
    //
    // The team anchor deliberately comes from the match rather than from the
    // player: a U15A boy named in a 2XI fixture is answering about THAT
    // fixture, and anchoring on his usual side would put the row outside the
    // reach of the coach who is actually picking.
    //
    // Resolved through match_school()/match_team() since db/39. As a subquery
    // under the caller's RLS it hid a pupil's OWN declaration from him: his
    // selfaccess assignment carries availability.read and .declare but not
    // fixture.read, so a boy called up to a side his team assignment cannot
    // see could neither read nor make his own statement about that Saturday.
    // The person anchor is what keeps the resolved anchor from reaching
    // anybody else's row.
    //
    // THE ANCHOR FOLLOWS THE BOY'S SIDE since db/191 (viaSide()). Anchored on
    // the host alone, a visiting tenant's boy could not answer for a fixture
    // his own side plays away, and his school's staff could not read it.
    // Each school declares and reads for its own boys only: the row's school
    // is the boy's, held by the trigger to one of the fixture's two schools,
    // and it picks the side. The host never reads the visitors' answers, nor
    // the visitors the host's. db/39 and db/65 keep emitting the host anchor
    // they shipped (SIDED_SINCE_39 in generate-rls.mjs); db/191 carries these.
    read:  "availability.read",
    write: "availability.declare",
    anchors: {
      ...viaSide("match_availability"),
      person:  "player_id",
      fixture: "match_id",
    },
    masked: {},
  },
  // ── SCRBRD-122 (db/65): the answers a re-declaration replaced ────────
  // Added after db/09 shipped: emitted into db/65 (TABLES_ADDED_SINCE_09).
  // Read exactly as the live answer is — the same capability and the same
  // four anchors, so a guardian reads his own child's earlier answers and
  // nobody else's.
  // Its side follows the live row's (db/191): the history row keeps the
  // school the live row had. Written by nobody directly: db/65 REVOKEs INSERT, UPDATE
  // and DELETE from the application, and the only writer is the trigger that
  // keeps the answer an update replaces. db/50's pad guard as everywhere.
  match_availability_history: {
    read:  "availability.read",
    write: "availability.declare",
    anchors: {
      ...viaSide("match_availability_history"),
      person:  "player_id",
      fixture: "match_id",
    },
    masked: {},
  },

  sponsor: {
    // A brand the school has signed. Read under sponsorship.read, which sits
    // with the people who run the school's commercial relationships — and NOT
    // in the floor bundle, because a list of who a school is negotiating with
    // is competitive information about the school even though the logo ends up
    // on a boundary board for everyone to see.
    //
    // The board is not this table. What reaches a public overlay comes out of
    // broadcast_state(), which is SECURITY DEFINER and returns the name and
    // colours of an ACTIVE placement only. A spectator reads a sponsor's name
    // there without ever being able to select from here.
    //
    // Nothing in this policy decides whether a category may be advertised to
    // children. That is sponsor_category_permitted() in db/08, a trigger, for
    // the same reason the DRS gate is a trigger: it is a product decision
    // about what may exist, not an authorisation decision about who may see
    // what, and the two must not be able to be mistaken for each other.
    read:  "sponsorship.read",
    write: "sponsorship.manage",
    anchors: { school: "school_id" },
    masked: {},
  },

  sponsorship: {
    // The placement: which sponsor, on which surface, between which dates, on
    // what terms. Read and written with the sponsor it places.
    //
    // THE TERMS ARE MASKED, and this is the whole reason the table is split
    // from `sponsor` at all. A sponsor's name and logo are meant to be seen —
    // that is what the sponsor is paying for. What they PAID is commercially
    // confidential: a director of sport planning next season's fixtures needs
    // to know that the 1st XI scoreboard is committed to a bank until October,
    // and has no business seeing the rand value of the contract or the split
    // the school negotiated. sponsorship.finance.read is a separate capability
    // held by finance, and by nobody else in the floor bundle.
    //
    // maskedAnyTeam rather than masked: a contract is a school-level
    // agreement, so the team dimension does not apply to it. Anchoring the
    // mask to the row's team would mean the 1XI coach could read the value of
    // a placement tied to a 1XI fixture, which is exactly the disclosure the
    // mask exists to prevent.
    read:  "sponsorship.read",
    write: "sponsorship.manage",
    anchors: {
      school:  "school_id",
      // Deliberately NO fixture anchor, though match_id is here. A placement
      // scoped to one fixture is still the school's commercial arrangement;
      // anchoring on the fixture would mean anyone who may read the match may
      // read the contract behind the board at it, which is every parent.
    },
    maskedAnyTeam: {
      "sponsorship.finance.read": ["contract_value_zar", "school_share_pct"],
    },
  },

  match_weather: {
    // Conditions at a fixture. Carries nothing personal, but it is keyed to a
    // match and must not be readable by someone who cannot read the match —
    // otherwise the weather table quietly answers "does this school have a
    // fixture on Saturday?" to anyone who asks. Anchors derive from the match,
    // exactly as the fixture's own policy computes them.
    read:  "fixture.read",
    write: "fixture.update",
    anchors: {
      ...viaMatch("match_weather"),
      fixture: "match_id",
    },
    masked: {},
  },
};

/**
 * Every masked column on a table, whichever group it is in.
 *
 * Two groups exist because the TEAM anchor differs — `masked` compares the
 * row's team to the reader's assignment, `maskedAnyTeam` does not — and that
 * distinction matters only to whoever is building the app_can() call. To
 * everybody else, "which columns are masked and behind what" is one question
 * with one answer, and asking it in two places is how the client and the
 * database came to disagree about `born` the moment the second group appeared.
 *
 * @param {TableDef|null|undefined} def
 * @returns {Record<string, string[]>}
 */
export function maskedColumns(def) {
  /** @type {Record<string, string[]>} */
  const out = {};
  for (const src of [def?.masked ?? {}, def?.maskedAnyTeam ?? {}])
    for (const [cap, cols] of Object.entries(src)) out[cap] = [...(out[cap] ?? []), ...cols];
  return out;
}

/** Tables whose rows a given capability can mask columns on. */
export const MASKED_TABLES = Object.entries(TABLES)
  .filter(([, def]) => Object.keys(def.masked ?? {}).length
                    || Object.keys(def.maskedAnyTeam ?? {}).length)
  .map(([t]) => t);

/** Every capability referenced here, for cross-checking against roles.mjs. */
/**
 * A capability slot is either a literal name or a SQL expression computing one
 * at row level (written parenthesised, the same convention the anchors use).
 * Only literals can be cross-checked against roles.mjs — an expression names
 * whatever the row says, which is the point of it.
 */
export const isCapabilityExpression = (/** @type {unknown} */ c) => typeof c === "string" && c.startsWith("(");

/** Every capability NAMED here, for cross-checking against roles.mjs. */
export function referencedCapabilities() {
  /** @type {Set<string>} */
  const out = new Set();
  const add = (/** @type {string|undefined} */ c) => { if (c && !isCapabilityExpression(c)) out.add(c); };
  for (const def of Object.values(TABLES)) {
    add(def.read);
    add(def.readAlso);
    add(def.write);
    for (const c of Object.keys(def.masked ?? {})) out.add(c);
    for (const c of Object.keys(def.maskedAnyTeam ?? {})) out.add(c);
  }
  return [...out].sort();
}
