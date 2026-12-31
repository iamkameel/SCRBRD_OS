/**
 * SCRBRD — roles as capability bundles.
 *
 * A role is a human-readable name for a set of capabilities. It carries no
 * scope: `coach` says what a coach may do, never which team. Scope lives on
 * the assignment, and the two are only ever evaluated together
 * (authorize.mjs).
 *
 * Two consequences worth keeping in mind when editing this file:
 *
 *   - Adding a role cannot widen anyone's access, because access is decided on
 *     capabilities and assignments, not on names.
 *   - Adding a capability to a role widens it for EVERY assignment of that
 *     role, at every school. That is the change to review carefully — in
 *     particular anything in SENSITIVE.
 *
 * The scoring capabilities are opt-in and fail closed. A role that does not
 * name `scoring.edit` cannot score, so a new role can never accidentally
 * acquire live scoring rights; the failure mode is a role that cannot score
 * (visible immediately, reported at once) rather than one that silently can.
 */

import { ALL_CAPABILITIES, isCapability, CAPABILITIES, SENSITIVE, PLATFORM_ONLY } from "./capabilities.mjs";

/**
 * Roles whose assignment MUST name a team.
 *
 * A NULL team_code widens to every team in the school. That is correct for a
 * head of sport and wrong for a coach: a coach reaches a player's medical
 * information because they coach that player's current side — the injury
 * policy derives its team anchor from player.team_code — so a coach assignment
 * with no team is a coach who reads every child at the school.
 *
 * Emitted as a CHECK constraint on role_assignment, so it is enforced by the
 * database rather than by whoever is creating assignments that day.
 *
 * `player` joined on 14 October 2026 (REACH-D4, Kameel): a pupil's `player`
 * row with no team is the same hole for a child — he reads every side at the
 * school, every sheet, post and bus. The office gives every pupil a side; a
 * boy not yet selected is on his age-group squad. db/01 is frozen, so its
 * CHECK still lists the first three, and db/108 adds the player's own
 * (TEAM_SCOPED_SINCE_01 in services/api/rls/generate-rls.mjs).
 */
export const TEAM_SCOPED_ROLES = Object.freeze(["coach", "assistantcoach", "teammanager", "player"]);

/**
 * Roles whose assignment MUST name at least one person.
 *
 * The mirror image of the rule above, and it closes a hole that was open for
 * as long as assignment_subject has existed. An assignment naming nobody is
 * "about nobody in particular", which is correct for a coach — that is how
 * they reach a squad — and catastrophic for a guardian: a guardian row with no
 * subject rows is a parent who reads every child at the school.
 *
 * Not a CHECK constraint, because the fact lives in another table and a row
 * has to exist before its subjects can. It is enforced where it cannot be
 * skipped instead — inside app_can(), which refuses these roles outright when
 * the assignment names nobody. A half-written guardian link therefore grants
 * nothing rather than granting everything.
 */
export const SUBJECT_SCOPED_ROLES = Object.freeze(["guardian", "selfaccess", "enquiry"]);

/**
 * The roles whose holder signs in with her own Google account and is never
 * issued a sign-in code (db/198; Kameel, 17 Dec 2026: "a guardian always signs
 * in with her own Google account"). login_code_issue() refuses an account
 * holding one, or with a request for one waiting; the enrol route refuses a
 * code with one; the enrol form does not offer it.
 */
export const NO_CODE_ROLES = Object.freeze(["guardian"]);

/**
 * The roles the second sign-in step (SECOND_STEP, db/209) never asks: coaches
 * and side staff at the ground, families and pupils, and an umpire, who holds
 * discipline.write only to file his report. Any other role holding a guarded
 * capability is asked, a role added later included. Borrowed for a support
 * hour, none of them is exempt. second_step_exempt() (db/209) names the same
 * list.
 */
export const SECOND_STEP_EXEMPT = Object.freeze([
  "coach", "assistantcoach", "teammanager", "fitness", "official",
  "player", "selfaccess", "enquiry", "guardian",
]);

// The floor for anyone attached to a team. facility.read is here because
// knowing WHERE a fixture is played is not sensitive — it is on the team
// sheet — and withholding it left coaches, managers and assistants unable to
// open the Fields view at all.
/**
 * The recognition capabilities kept from the owner's key (RECOGNITION D7):
 * every `recognition.*`, as `safeguarding.*` is kept. db/142 carved
 * recognition.match.award; db/145 (R5c) carves the rest, recognition.manage
 * with it (the one db/01 granted the key, withdrawn there: WITHDRAWN_SINCE_01).
 * Derived, never typed, so a recognition capability written later is carved
 * the day it is written. Exported so the tests that hold the key to
 * "everything but the carve-outs" read the same list.
 */
export const SUPERADMIN_RECOGNITION_CARVE = Object.freeze(ALL_CAPABILITIES.filter((c) => c.startsWith("recognition.")));

/**
 * Everything the owner's key goes without, beside `safeguarding.*`: the
 * recognition carve, player.lookup.read (db/250), which is a school's own
 * coach looking up a boy there and nobody else's, and player.shots.read
 * (db/262), which is a boy's own side's staff's.
 */
export const SUPERADMIN_CARVE = Object.freeze([...SUPERADMIN_RECOGNITION_CARVE, "player.lookup.read", "player.shots.read"]);

const READ_TEAM = ["team.read", "fixture.read", "player.profile.read", "news.read", "facility.read", "competition.read"];

// A bundle is written as a list because that reads well, but it MEANS a set:
// spreading READ_TEAM and then naming one of its capabilities again is a
// harmless authorial redundancy. It is deduplicated below rather than policed,
// because the alternative is a duplicate-key error at migration time — the
// failure is loud, but it is a long way from the line that caused it.
const BUNDLES = {
  // ── The owner's key ──
  //
  // EVERY capability, platform-wide. This is the operator's own account, and
  // it is the one role in the model that is not least-privilege: it exists so
  // whoever runs SCRBRD can always reach in, including on the day the model
  // itself is what is broken.
  //
  // Derived from ALL_CAPABILITIES rather than typed out, which is the only
  // part of this that is not a judgement call: a hand-written list of eighty
  // capabilities silently stops being "everything" the first time somebody
  // adds the eighty-second, and a masterkey that quietly lost a key is worse
  // than no masterkey, because nobody finds out until they need it.
  //
  // WHAT THIS COSTS, said plainly rather than left for someone to discover:
  // this role reads every child's medical, disciplinary and PII record at
  // every school on the platform. Every such read is on the record (db/20;
  // Kameel, 5 Nov 2026, the guardian's terms Q6: logged like every other
  // read of a child's record): read-api.mjs files it under the child's
  // school, naming him, and db/139 stamps every row the key writes
  // platform-wide, so the school's office sees the platform reading. But
  // logged is not limited, and that is the deliberate difference from
  // `platformadmin` below, which stops at the
  // schoolhouse door and reaches a school's confidential records only through
  // platform.support.impersonate — time-boxed and audited, and since db/22
  // real: support_access_begin() issues one role at one school for an hour,
  // and every read under it is stamped in that school's log. That path is
  // built; this key is what it replaces, and the reason to stop using it.
  //
  // THE ONE CARVE-OUT: `safeguarding.*`. A key that reads every concern at
  // every school, and records nothing, is exactly the reader CSA's
  // Safeguarding Policy forbids (p63: the DSO keeps the records, and nobody
  // else reads them by standing; SAFEGUARDING_DSO §2.2, decided Q9). Where
  // access from outside a school is ever needed, the route is the provincial
  // or national DSO — people with assignments — not the operator. db/57 also
  // cuts every safeguarding table with a RESTRICTIVE policy that is false for
  // any platform-wide assignment, so granting the row back would still read
  // nothing. Still derived, never typed: a new capability outside that
  // domain reaches this key the day it is written.
  //
  // `passport.union.read` (db/124) reaches this key the same way, and opens
  // nothing through it. It is held here only so this derived bundle and the
  // database's role_capability rows agree. A superadmin assignment names no
  // school (db/86's check), and db/124's reader test refuses anyone holding a
  // platform-wide assignment, so the union's door never opens on this key.
  // The owner's key still reads a passport through its own office arm, as
  // before db/124, and that read is not a union read.
  //
  // AND `recognition.*` (RECOGNITION D7, decided 7 Oct 2026:
  // "recognition.* joins safeguarding.* in the carve-out"): an honour about a
  // child is his school's decision, and the owner's key reaching every
  // school's honours is the reader D7 refuses. db/142 carved
  // recognition.match.award; db/145 (R5c) the rest, recognition.manage and
  // recognition.decide with it, and cuts the honour table with a RESTRICTIVE
  // policy false for any platform-wide assignment, as db/57 cuts the
  // safeguarding tables. Support reaches a school as one of its roles for an
  // hour (db/22), audited, which is enough to fix a wrong row.
  superadmin: ALL_CAPABILITIES.filter((c) => !c.startsWith("safeguarding.") && !SUPERADMIN_CARVE.includes(c)),

  // ── Platform ──
  // Operating the platform is not a licence to read a school's confidential
  // records. Support access to those goes through
  // platform.support.impersonate: support_access_begin() (db/22), one role
  // at one school, sixty minutes by default, four hours at most, ended by
  // the school if it wants, every read under it on the school's record.
  platformadmin: [
    "platform.health.read", "platform.tenant.manage", "platform.support.impersonate",
    "platform.feature.manage",
    "platform.reward.manage",
    // SCRBRD-130 R2 (db/75): the DLS resource table, from the official source.
    "platform.reference.manage",
    // The recovery path needs a key. Without user.role.assign the platform
    // account can see a school that has locked itself out and do nothing about
    // it — see GRANTABLE_ROLES at the foot of this file for why that matters
    // more than the extra surface it adds.
    "user.role.assign",
    // Also the school-side one, which sounds like a widening and is the
    // opposite: school.feature.manage can only HIDE, and somebody who may
    // grant a school a module can certainly hide one. Without it the platform
    // account cannot reach the modules screen at all, since that destination
    // is gated on the wider of the two capabilities.
    "school.feature.manage",
    "scouting.accredit",
    // The officials register is union data, not school data, so it is held
    // platform-wide by construction: app_can() has no wildcard for school, so
    // a school-scoped assignment can never satisfy an untenanted row. The
    // platform holds it for the same reason it holds user.role.assign — a
    // recovery path when a union has nobody able to act.
    "officiating.registry.manage",
    "school.read", "user.read", "audit.read", "competition.read", "news.read",
  ],

  // ── Institution leadership ──
  principal: ["recognition.manage",
    // D10's last step (db/142): she decides Player of the Match when the
    // director of sport is the boy's guardian.
    "recognition.match.award",
    // A5 (db/145, R5c): she decides honours, as the director does; and when
    // he is the boy's guardian, she is the one who may (D10).
    "recognition.decide", "player.workload.manage", "clearance.read", "clearance.manage",
    "school.feature.manage",
    // The waiver, and nobody else at a school holds it — see the capability's
    // own note for why it is kept away from the people who place the boards.
    //
    // With sponsorship.manage beside it, because a waiver attaches to the
    // placement it permits: without the ability to write one, the head could
    // authorise a conflicting board and have nowhere to record it. That does
    // put both halves in one pair of hands, and deliberately — the control is
    // not that the signer is powerless, it is that the signature is theirs,
    // in prose, on the row. The office and the director of sport, who are the
    // ones under commercial pressure to place the board, still cannot.
    "sponsorship.exclusivity.waive", "sponsorship.read", "sponsorship.manage",
    // Appointments. A head who cannot appoint a physiotherapist has to ask the
    // platform to do it, which is a support ticket for a routine hire — and
    // GRANTABLE_ROLES below deliberately keeps the clinical and commercial
    // appointments away from the school office, so somebody at the school has
    // to be able to make them. Which roles this reaches is that list's answer,
    // not this line's.
    "user.role.assign",
    ...READ_TEAM, "school.read", "user.read", "analytics.read",
    "competition.read", "discipline.read", "facility.read", "invoice.read",
    // Injuries at the status and nature tiers: that a boy is out, until when,
    // and what is wrong (READERS_child_data Q9, Kameel, 21 Oct 2026: "the code
    // stands: the principal reads status and nature", later than GA-I19 D3).
    // db/111 withdrew the nature tier; db/116 restores it. Never the clinical
    // details tier.
    "player.performance.read", "medical.status.read", "medical.nature.read", "audit.read",
    "player.age.read", "player.roster.read", "guardian.link.manage",
    // Lets a listed parent in (db/215); never one she linked, nor her own family.
    "guardian.signin.confirm",
    "player.note.read", "scoring.amend.approve",
    // OFFICIAL_RESULT D3 (db/114): she confirms a friendly at her school, if
    // her hand is not on its log, and disputes a result within its window.
    "result.confirm",
    // A child who must never appear on a public page (db/47, C5).
    "player.public.withhold",
    // SCRBRD-124 (db/70): the school's lift policy, signed or withdrawn — the
    // second of the two keys (D17). No other lift capability: the head reads
    // the lift log through audit.read, never the arrangements.
    "transport.lift.policy",
  ],
  directorofsport: ["recognition.manage",
    // RECOGNITION D9 (db/142): Player of the Match for any side at his school.
    "recognition.match.award",
    // A5 (db/145, R5c): he decides Colours, half colours and the season's
    // honours; the office records his decision by naming him (D5).
    "recognition.decide", "player.workload.read", "player.workload.manage", "clearance.read", "clearance.manage",
    "availability.read", "availability.declare",
    // Same reasoning as the principal above: the person who runs a school's
    // sport appoints its coaching and medical staff. Bounded by
    // GRANTABLE_ROLES, which does not include schooladmin or principal — a
    // director of sport cannot appoint their own supervisor.
    "user.role.assign",
    ...READ_TEAM, "school.read", "user.read", "user.invite",
    // Lets a listed parent in (db/215). He may not grant a parent's role.
    "guardian.signin.confirm",
    // INVITE_LINKS Q1 (db/196): any side's link at his school.
    "team.invite",
    "team.manage", "team.training.run", "team.select", "fixture.create", "fixture.update", "fixture.cancel",
    "player.profile.manage", "player.performance.read", "player.development.read",
    "player.note.read", "player.note.write",
    "medical.status.read", "medical.nature.read", "player.age.read", "player.roster.read", "player.emergency.read", "player.emergency.manage",
    "discipline.read", "discipline.write",
    "analytics.read", "competition.read", "facility.read", "facility.manage",
    "transport.read", "officiating.assign", "broadcast.publish",
    "sponsorship.read",
    "scoring.start", "scoring.edit", "scoring.finalise", "scoring.correct",
    "scoring.amend.approve",
    // OFFICIAL_RESULT D3 (db/114): he confirms a friendly at his school —
    // never one whose log he scored (D5, the row check) — and disputes.
    "result.confirm",
    // SCRBRD-120: he signs a scorebook import for a match in no competition
    // (a league's is its administrator's: db/63), and never types one.
    "scoring.import.read", "scoring.import.confirm",
    "news.publish.team", "news.publish.school", "audit.read",
    "opposition.read",
    // The one most often told "this boy must not appear" (db/47, C5).
    "player.public.withhold",
    // SCRBRD-110 (decided Q2): he may open a bowler's check-ins and flags when
    // he asks, on the access log. NOT wellness.alert (phase 2): he is not paged.
    "wellness.read",
  ],
  schooladmin: ["recognition.manage", "player.workload.manage", "clearance.read", "clearance.manage",
    "availability.read", "availability.declare",
    // school.feature.manage: hiding a module from this school or from one of
    // its people. It sits beside school.manage because it is the same job —
    // configuring the institution — and it can only ever take something away.
    "school.feature.manage",
    ...READ_TEAM, "school.read", "school.manage", "user.read", "user.invite", "user.role.assign",
    // INVITE_LINKS Q1 (db/196): any side's link at the school.
    "team.invite",
    "team.manage", "team.training.run", "fixture.create", "fixture.update", "fixture.cancel",
    "sponsorship.read", "sponsorship.manage",
    "player.profile.manage", "player.pii.read", "player.biometric.read",
    "player.age.read", "player.identity.read", "guardian.link.manage",
    "guardian.signin.confirm",
    // Which boys board, and in which house (BOARDING_HOUSE.md Q1, db/233): the office's alone.
    "boarding.house.manage",
    "player.roster.read", "player.emergency.read", "player.emergency.manage",
    "medical.status.read", "medical.nature.read",
    "discipline.read", "facility.read", "facility.manage",
    "transport.read", "transport.manage", "invoice.read",
    // SCRBRD-124: the school's lift counts, its exceptions, a cancel (db/70).
    "transport.lift.oversee",
    "competition.read", "news.publish.school", "audit.read",
    // The office holds the family file a safeguarding order arrives in (db/47, C5).
    "player.public.withhold",
  ],
  sportsadmin: ["clearance.read",
    "availability.read", "availability.declare",
    ...READ_TEAM, "user.read", "team.manage", "team.training.run", "team.select",
    "fixture.create", "fixture.update", "fixture.cancel", "officiating.assign",
    "broadcast.publish",
    "player.profile.manage", "medical.status.read", "medical.nature.read", "player.age.read",
    "player.roster.read", "facility.read", "facility.manage", "transport.read", "transport.manage",
    // SCRBRD-124: as the office, because it holds transport.manage (db/70).
    "transport.lift.oversee",
    "competition.read", "news.publish.team", "news.publish.school",
    "scoring.start", "scoring.edit", "scoring.finalise",
  ],

  // ── Coaching ──
  //
  // ADR 0002 (decided): a coach gets an OVERVIEW, not the full record. He
  // needs to know what the injury is and when the boy is expected back — the
  // nature tier, `injury_type` / `severity` / `phase`, plus `rtw_date` and
  // `restricted` which sit under the status tier below it — because that is
  // what picking a side week to week actually requires. The physio's clinical
  // notes and who is treating the boy (`notes`, `physio` — medical.details.read)
  // do not travel to the touchline; a coach without them still phones the
  // physio for the write-up, which is the safe side to be on. This replaces
  // an earlier, wider grant that held medical.details.read too — see ADR 0002
  // for why it was narrowed and what a coach lost.
  //
  // What keeps the nature tier itself safe is scope, not tier on its own. A
  // coach assignment must name a team (assignment_team_scoped), and the
  // injury policy anchors on the player's CURRENT side — so this is the
  // children they actually coach, this term, and nobody else's. It is not
  // school-wide, and it stops the moment a player changes side.
  coach: ["player.workload.read",
    // SCRBRD-110: the nets band for his side, and (phase 2) their check-ins.
    "player.workload.write", "wellness.read",
    "availability.read", "availability.declare",
    ...READ_TEAM, "team.select",
    // The kit and the drill library, for his own school. Not the roster or
    // the fixture list — those stay under the capabilities above; this is
    // narrowly what the club calls "running the equipment room and nets".
    "team.manage", "team.training.run",
    "player.performance.read", "player.performance.write",
    "player.development.read", "player.development.write",
    // db/250 (Kameel, 29 Dec 2026: "A coach from the same school can see
    // ratings"): any boy at his school, his figures and ratings alone, through
    // coach_lookup(). The assistant coach and the managers do not hold it.
    "player.lookup.read",
    "player.shots.read",
    "player.note.read", "player.note.write",
    "medical.status.read", "medical.nature.read",
    "player.age.read", "player.roster.read", "player.emergency.read",
    // READERS_child_data Q5 (Kameel, 21 Oct 2026: "own side, logged";
    // db/116). NOT discipline.read: side_discipline_records() reads the
    // records of the boys on his own side (his assignment's team against each
    // boy's current side), every read on the access log. The parent's read
    // waits for the information officer (Q15).
    "discipline.side.read",
    "player.access.request", "player.access.grant",
    "analytics.read", "transport.read",
    // SCRBRD-124: the side's boys arriving by lift, and "with us" (db/70, §1.6).
    "transport.lift.receive",
    "scoring.start", "scoring.edit", "scoring.finalise",
    // db/225 (Kameel, 24 Dec 2026): a finished match he scored himself, and no
    // other (scoring_amend_asks()); somebody else decides it.
    "scoring.amend.request",
    // db/225 (Kameel, 24 Dec 2026): his own side's friendly, on the day, until the
    // toss, and nothing else (fixture_day_decide()); the calendar stays the office's.
    "fixture.cancel",
    // SCRBRD-120: the lower side's match went into the paper book; he types
    // it in from the photos, and somebody else confirms it.
    "scoring.import.read", "scoring.import.write",
    "news.publish.team", "opposition.read",
    // RECOGNITION D9 (db/142): Player of the Match for his own side, never
    // for a boy he is guardian of (D10, the row check in match_award()).
    "recognition.match.award",
    // RECOGNITION A17 (db/146, R8): he nominates a boy of his side for
    // Colours; the director of sport or the principal decides (D9).
    "recognition.colours.nominate",
    // INVITE_LINKS Q1 and Q2 (db/196): his own side's link, and the one-tap
    // confirm of a parent who came through it and named a boy now on it.
    "team.invite",
  ],
  assistantcoach: ["player.workload.read",
    "player.workload.write", "wellness.read",
    "availability.read", "availability.declare",
    ...READ_TEAM, "player.performance.read", "player.development.read",
    "player.note.read", "player.note.write",
    "medical.status.read", "medical.nature.read",
    "player.age.read", "player.roster.read", "player.emergency.read",
    "player.access.request", "player.access.grant", "player.shots.read",
    "transport.read", "scoring.start", "scoring.edit", "opposition.read",
    "scoring.import.read", "scoring.import.write",
    // SCRBRD-124 (db/70, §1.6).
    "transport.lift.receive",
  ],
  teammanager: [
    "availability.read", "availability.declare",
    ...READ_TEAM, "team.select", "player.shots.read",
    // INVITE_LINKS Q1 (db/196): his own side's link. Not Q2's confirm, which
    // is the coach's (the database's row check).
    "team.invite",
    // GA-I26a (Kameel, 15 Oct): he runs the session — its plan and its
    // register — and not the library, the kit or the calendar (team.manage).
    "team.training.run", "medical.status.read", "medical.nature.read",
    "player.age.read", "player.roster.read", "player.emergency.read",
    "transport.read", "news.publish.team",
    // SCRBRD-124 (db/70, §1.6).
    "transport.lift.receive",
  ],

  // ── Matchday ──
  // A scorer's assignment is normally narrowed to a single fixture, so
  // scoring one match never becomes standing access to a squad.
  // player.profile.read is not incidental here: match_squad is governed by it,
  // and a scorer who cannot read the squad cannot name a striker. A scorer
  // still holds none of the sensitive splits — no PII, no medical, no
  // discipline — so they see the team sheet and the sporting profile behind it
  // and nothing else about the child.
  // scoring.amend.request and not scoring.amend.approve: the scorer files the
  // correction to a locked match and somebody else signs it (db/24).
  scorer: ["fixture.read", "team.read", "news.read", "player.profile.read",
           "scoring.start", "scoring.edit", "scoring.finalise", "scoring.correct",
           "scoring.amend.request",
           // SCRBRD-120: the match he scored on paper, typed in from its
           // photos; confirmed by somebody else (scoring.import.confirm).
           "scoring.import.read", "scoring.import.write"],
  // Kameel, 30 Dec 2026 (db/254): every umpire the school said yes to holds
  // this for the whole school and sees its matches, live scores and
  // scorecards, as a spectator does. The last two are MATCH_ONLY, below. No
  // team.read: training, a side's own posts, drills, kit and caps are nothing
  // a match needs.
  official: ["fixture.read", "news.read", "officiating.report", "discipline.write"],

  // ── The people the data is about ──
  // NO medical.status.read — not even WHO is out and until when (K3, db/55).
  // This role is held across a side, so that capability here meant every
  // pupil read every team-mate's date_injured, rtw_date and restricted. CSA's
  // Safeguarding Policy (p52 item 6): children's medical needs are for "staff
  // and coaches who need it, but not in general view to other
  // parents/caregivers or children"; and PUBLIC_DATA N2 already treats even
  // the bare word "unavailable" as health. A pupil learns the side from the
  // team sheet. His OWN injury, at every tier, still reaches him through
  // `selfaccess` below, which names him and nobody else.
  //
  // THE THINGS ABOUT THE TEAM. Not player.development.read: this role is
  // held across a side, and a boy does not read a team-mate's attribute
  // scores for playing in the same XI. His own come through selfaccess,
  // which names him and nobody else — every pupil holds both, and the
  // client draws his menu from both.
  //
  // NOR availability.declare (db/197): this role names nobody, so held here
  // it reached every team-mate's row at the database, and only the route's
  // statement shape kept it from a write. His own answer goes through
  // `selfaccess`, which names him alone. Every write this role could make is
  // gone with it: it holds reads only (policy test, "player writes nothing").
  player: [
    "fixture.read", "team.read", "news.read", "facility.read", "competition.read",
    "player.profile.read", "player.performance.read",
    "transport.read",
  ],
  // WHAT A GRANTED REQUEST BUYS.
  //
  // When a coach asks another coach about a player and is told yes, the answer
  // is not a note in a workflow table — it is an ASSIGNMENT, with this role, a
  // single named player in assignment_subject, and a valid_until. Everything
  // the model already does then applies: the scope is enforced by the same
  // app_can() as everything else, revocation is immediate, and it expires on
  // its own without anybody remembering to tidy up.
  //
  // The bundle is deliberately two capabilities. The question being answered
  // is "is this boy available on Saturday" — availability and a name — and NOT
  // what is wrong with him, which stays with the coach who actually coaches
  // him. A granted enquiry can never carry medical.nature.read, because the
  // role does not name it and a grant cannot exceed the role it grants.
  //
  // It KEEPS medical.status.read through K3 (Kameel, 2026-09-28): a grant is
  // coach to coach, for one named player, time-boxed, and both ends are staff
  // — CSA p52's "staff and coaches who need it". Only `player`, held across a
  // side by children, loses it (db/55).
  enquiry: ["player.profile.read", "medical.status.read"],

  // YOUR OWN FILE.
  //
  // A pupil holds `player` for the things that are about the team — the
  // fixture list, the squad, who is available on Saturday — and that
  // assignment is school- and team-scoped, so it reaches every team mate. It
  // therefore cannot also carry the capabilities that read a medical record,
  // or every pupil would read every other pupil's.
  //
  // So self-access is its OWN assignment, named in assignment_subject as being
  // about exactly one person: the holder. The model's central rule does the
  // rest — a capability held through one assignment is only ever applied
  // within that same assignment's scope — so these capabilities reach that one
  // player row and stop.
  //
  // It carries the clinical notes as well as the nature. A person reading
  // their own health record is not a disclosure; under POPIA it is a data
  // subject exercising a right of access, and a platform that holds a child's
  // physiotherapy notes and will not show them to the child is on the wrong
  // side of that.
  selfaccess: ["player.workload.read",
    // SCRBRD-110: his own nets band — his figure is the one that counts for a
    // session (§1.3) — and his own check-ins (phase 2).
    "player.workload.write", "wellness.read",
    "availability.read", "availability.declare",
    "player.profile.read", "player.pii.read", "player.biometric.read",
    "player.performance.read", "player.development.read",
    "medical.status.read", "medical.nature.read", "medical.details.read",
    // NOT player.identity.read (READERS_child_data Q16, Kameel, 21 Oct 2026;
    // db/116 withdraws it). His ID number is level 4, the most dangerous
    // field about him, and a thirteen-year-old's phone is left on tables: it
    // is never drawn on a screen of his. His right of access to it is met by
    // the office, on request. (His guardian's player.identity.read below is
    // a separate question, held for Kameel.)
    "player.age.read",
    "discipline.read",
  ],

  // A guardian's assignment carries `children`, so every capability here
  // reaches only their own children — including at a different school, which
  // the previous single-school session could not express at all.
  guardian: [
    "availability.read", "availability.declare",
    "fixture.read", "team.read", "news.read", "facility.read", "competition.read",
    "player.profile.read", "player.pii.read", "player.emergency.read", "player.emergency.manage", "player.biometric.read",
    "player.performance.read",
    // Kameel, 24 Dec 2026: "Parents must be able to see what a child can see
    // ... if a child can see their own skills matrix, a parent should be able
    // to see that" (db/207). The same three reads `selfaccess` holds above,
    // about her own children only: his skills and targets, his load and
    // breaches, the disciplinary records about him. NOT wellness.read (he
    // shares a check-in himself), NOT player.workload.write (the nets band is
    // his own answer) and NOT player.note.read (the coaches' notes and points,
    // which neither of them reads).
    "player.development.read", "player.workload.read", "discipline.read",
    // Their own children only — the assignment names them. A parent reading
    // their child's physiotherapy report is the ordinary case, not an
    // exception; the school would hand them the same letter.
    "medical.status.read", "medical.nature.read", "medical.details.read",
    "player.age.read", "player.identity.read",
    "transport.read", "invoice.read",
    // SCRBRD-124 (db/70): lifts for her own children only — the assignment
    // names them. A pupil holds none of the lift capabilities: from eighteen
    // he asks for his own seat through his self link, which db/70 reads.
    "transport.lift.arrange",
  ],

  // ── Read-only observers ──
  // Not in the September 2026 architecture note, which listed neither. Both
  // are retained because the product has a surface for each: an Analytics
  // module, and a public match centre. Flagged for a decision rather than
  // dropped silently — removing them would leave those two screens with no
  // role that can open them.
  analyst: [
    "team.read", "fixture.read", "news.read", "player.profile.read",
    "player.performance.read", "analytics.read", "competition.read",
    // The performance analyst is who the opposition dossier is FOR.
    "opposition.read",
  ],
  // Deliberately the thinnest bundle in the file. No player profiles, so a
  // spectator never reaches a minor's record even in summary.
  // REACH R-G (Kameel, 4 Nov 2026: "Spectators can see all matches. Just a
  // lesser level of detail and information regarding player stats and
  // passports"): news.team.read, every side's team posts at his school,
  // scoped or not; still no plan (team.read) and no player capability (db/131).
  spectator: ["fixture.read", "news.read", "news.team.read", "competition.read"],

  // ── Specialists ──
  medical: ["player.workload.read",
    "team.read", "fixture.read", "news.read", "player.profile.read", "player.age.read", "player.emergency.read",
    // Height and weight are clinical inputs — a rehabilitation load is
    // calculated from them.
    "player.biometric.read",
    "medical.status.read", "medical.nature.read", "medical.details.read", "medical.write",
    // SCRBRD-110: the load, the check-ins (phase 2) and the capacity tests (phase 4).
    "player.workload.write", "wellness.read", "fitness.test.write",
  ],
  // THE STRENGTH-AND-CONDITIONING COACH (SCRBRD-110 §5, decided Q3 and Q13).
  // A role because it passes ADR 0003's first test: he must write and read
  // capacity tests, which `coach` cannot, and must NOT read the physio's
  // clinical notes, which `medical` does — no existing role has that shape.
  // He reads the load and (phase 2) the check-ins; of an injury he reads the
  // coach's tier — status and nature, so he knows a boy is back from a
  // hamstring — and never medical.details.read or player.note.read
  // (separation.test.mjs holds both). Not player.workload.plan, not
  // wellness.alert, not wellness.share: he sets no guideline, is not paged,
  // and does not share with a parent. School-scoped, like `medical`, and
  // appointed by the director of sport. The whole list from phase 1, so the
  // appointment is made once; wellness.read and fitness.test.write gate
  // their tables from phases 2 and 4.
  fitness: [
    ...READ_TEAM, "player.age.read",
    // Height and weight are the inputs to a strength test, as they are for `medical`.
    "player.biometric.read",
    "player.workload.read", "player.workload.write",
    "wellness.read", "fitness.test.write",
    "medical.status.read", "medical.nature.read",
  ],
  // SCRBRD-030 split this in two. Widening SENSITIVE to level >= 2 pulled
  // invoice.read/invoice.manage into it, and this role held both those and
  // sponsorship.finance.read — exactly the crossing §21.10 exists to catch:
  // a commercial capability carrying a sensitive one in the same pair of
  // hands. The bundle was never examined for that on its own terms, only
  // inherited whole from the prototype's one "money" role.
  //
  // A school that wants one bursar doing both jobs still can — nothing stops
  // the same person holding both role_assignment rows. What the split adds is
  // the choice: a school that wants its billing clerk kept away from
  // commercial contract terms, or its sponsorship lead kept away from a
  // family's account balance, can now assign one without the other. The old
  // bundle could not express that at all.
  finance: ["school.read", "news.read", "invoice.read", "invoice.manage", "user.read"],
  // The commercial half of the old `finance` bundle. Not sponsorship.
  // exclusivity.waive — that stays with the principal alone, for the reason
  // given on `principal` above — but the read/manage pair and the one figure
  // that pair's own sale is measured in.
  sponsorship: ["school.read", "news.read", "user.read",
                "sponsorship.read", "sponsorship.manage", "sponsorship.finance.read"],
  // NOT player.emergency.read (READERS_child_data Q12, Kameel, 21 Oct 2026;
  // db/116 withdraws it): that was every child's numbers at the school, all
  // year, for a role that needs the boys on one bus on one day. He holds
  // transport.manifest.read instead, which opens trip_contacts() for a trip
  // he coordinates (transport.manage over its fixture) on the day it runs,
  // as the driver's own path does, every read logged. No table policy names it.
  transportcoordinator: ["clearance.read", "fixture.read", "team.read", "news.read", "transport.read", "transport.manage",
    "transport.manifest.read",
    // SCRBRD-124 (db/70): oversight of lifts, in counts. A lift is not a trip.
    "transport.lift.oversee"],
  driver: ["news.read", "transport.read", "transport.drive"],
  facilities: ["fixture.read", "news.read", "facility.read", "facility.manage"],
  media: ["fixture.read", "team.read", "news.read", "player.profile.read", "player.performance.read", "news.publish.school", "news.publish.team"],
  // NOT player.profile.read or player.performance.read. Those are scoped to a
  // role_assignment's own school/team — and a scout's assignment is typically
  // school=NULL to reach across schools at all, which is the whole point of
  // the role. Held alongside those two capabilities, a school=NULL scout would
  // read every child's full profile at every school, consent or not: the exact
  // loophole this pairing of capabilities existed to look like it prevented
  // while doing nothing of the kind. What a scout may see instead is
  // scouting_candidates() — name, team, career figures — for players who have
  // been explicitly, individually opted in by a guardian, and only once the
  // scout's OWN accreditation has been verified. See db/08_schema_programme.sql.
  scout: ["fixture.read", "team.read", "news.read", "scouting.read", "scouting.write"],
  // ── Safeguarding ──
  //
  // THE DESIGNATED SAFEGUARDING OFFICER (CSA Safeguarding Policy p15–17;
  // docs/design/SAFEGUARDING_DSO.md §2). A role and not a capability set on an
  // existing role, because it passes both of ADR 0003's tests: nobody else may
  // read a concern (every existing role is already somebody's boss, colleague
  // or parent), and the DSO signs things nobody else signs.
  //
  // The four safeguarding capabilities are held HERE AND NOWHERE ELSE —
  // separation.test.mjs fails the build on a second holder. The existing ones
  // are the DSO's job at the tenant: checking adults' clearances (p17 a–c),
  // answering "who read this child's record" (audit.read), the never-public
  // mark (a safeguarding mark, db/47), and enough of the roster, the teams,
  // the fixtures and the trips to name a child, an adult and a place.
  //
  // NOT player.pii.read, player.emergency.read or player.age.read: a DSO
  // reaches a family only through an open concern, logged under it
  // (safeguarding_family(), db/57; decided Q3). NOT medical.*, discipline.*,
  // scoring.*, user.role.assign or player.note.read.
  //
  // Tenant-scoped, always: db/57 refuses a `dso` assignment with no school
  // (there is no platform-wide DSO) or with a team (a DSO holds the whole
  // institution's concerns). A PDSO is a `dso` at a `union` tenant, the NDSO
  // a `dso` at the `federation` tenant.
  // ── Union selection ──
  //
  // THE UNION'S NAMED SELECTORS AND ITS SCHOOLS CRICKET MANAGER (db/124;
  // Kameel, 29 Oct 2026: "CSA Schools/Provincial Union will be able to access
  // a child's full passport ... Named selectors and the schools cricket
  // manager only, every read logged"). One role for both jobs: each reads the
  // same thing, a boy's passport once his family has named the union or CSA
  // Schools, and the log names the person, which is what tells a family who.
  //
  // Tenant-scoped, always: db/124 refuses an assignment that names no
  // institution, names a school (only a `union` or the `federation`), or names
  // a team or a fixture. NOT competitionadmin's bundle: running a league is
  // not picking a provincial side, and being an organiser opens nothing.
  // NOT player.profile.read, nothing of the roster, nothing medical: the
  // passport is the whole of it, through passport() and its log.
  unionselector: ["passport.union.read", "school.read"],

  dso: [
    "safeguarding.concern.read", "safeguarding.concern.manage",
    "safeguarding.suspend", "safeguarding.authorise",
    "clearance.read", "clearance.manage", "audit.read", "player.public.withhold",
    "school.read", "user.read", "team.read", "fixture.read", "news.read",
    "transport.read", "player.profile.read",
  ],

  competitionadmin: [
    "fixture.read", "fixture.update", "fixture.cancel", "team.read", "news.read",
    "competition.read", "competition.manage", "officiating.assign",
    // The league's playing conditions (SCRBRD-114, db/61). Held here alone
    // for the pilot (D8): the standings will name who adjusted what, and a
    // union that wants the ladder and the log in two hands assigns two.
    "competition.conditions.manage",
    // Whoever appoints officials across a league is the one who keeps the
    // panel: accreditation, grade and whether somebody still stands at all.
    "officiating.registry.manage",
    // NOT discipline.read (READERS_child_data Q10, Kameel, 21 Oct 2026;
    // db/116 withdraws it). A league needs the umpire's report on its own
    // match, not a school's file: held platform-wide, as the pilot's league
    // account is, discipline.read read every conduct record at every school.
    // competition.discipline.read opens competition_discipline_records()
    // instead — the records whose fixture is in a competition it organises,
    // every read logged — and no table policy names it.
    "competition.discipline.read",
    "scoring.correct", "scoring.amend.approve",
    // OFFICIAL_RESULT D2, Q1 (db/114): the organiser confirms his league's
    // results, disputes and clears.
    "result.confirm",
    // SCRBRD-120: he signs a scorebook import for a match in his league.
    "scoring.import.read", "scoring.import.confirm",
    "news.publish.competition",
  ],
};

export const ROLE_CAPABILITIES = Object.freeze(
  Object.fromEntries(Object.entries(BUNDLES).map(([r, caps]) => [r, Object.freeze([...new Set(caps)])])),
);

export const ROLES = Object.freeze(Object.keys(ROLE_CAPABILITIES));

// Frozen index, so a decision is a Set lookup rather than a linear scan.
const INDEX = Object.freeze(
  Object.fromEntries(Object.entries(ROLE_CAPABILITIES).map(([r, caps]) => [r, new Set(caps)])),
);

/**
 * Does this role name include this capability? Scope is NOT considered here.
 * @param {string} role
 * @param {string} capability
 * @returns {boolean}
 */
export function roleGrants(role, capability) {
  return INDEX[role]?.has(capability) ?? false;
}

/** Roles that may score, derived rather than listed — canScore's successor. */
export const SCORING_ROLES = Object.freeze(ROLES.filter((r) => roleGrants(r, "scoring.edit")));

/**
 * Who confirms a result the log has decided (redesign slice 4; DESIGN_DIRECTION
 * Q2, Kameel, 20 Nov 2026, option (a): "the coach confirms the result"). The
 * act is db/130's finish, under scoring.finalise at the home side; a role that
 * holds scoring.finalise only to close an innings — the scorer — does not
 * confirm: his part ends at the last ball. db/171's match_finalise() refuses
 * the same roles (coach_confirms), through app_can_but_scorer(), and
 * separation.test.mjs holds that file to this list.
 */
export const RESULT_CONFIRM_EXCLUDED_ROLES = Object.freeze(["scorer"]);

/**
 * Does this role name confirm a decided result? Scope is NOT considered here
 * (couldConfirmResult() in apps/web asks it per assignment, at the home side).
 * @param {string} role
 * @returns {boolean}
 */
export function roleConfirmsResult(role) {
  return roleGrants(role, "scoring.finalise") && !RESULT_CONFIRM_EXCLUDED_ROLES.includes(role);
}

/** The roles that confirm a decided result, derived. */
export const RESULT_CONFIRMING_ROLES = Object.freeze(ROLES.filter(roleConfirmsResult));

/**
 * Who may hold the pen of a match (docs/design/SCORER_MISSING.md; Kameel,
 * 11 Dec 2026, "Accept all eight as recommended"). The pen is the match's one
 * log, the host's. A home-side scorer holds it under scoring.start at the
 * host, as built. D1: the away side's scorer may hold it too, under his own
 * school's scoring.start, when no home-side pen is held at the scheduled
 * start, and keeps it for the match; a home scorer who arrives keeps the
 * check book. The umpire never scores (the official role holds no scoring
 * capability), nor does a parent or a pupil without a scorer's appointment.
 *
 * The rule in one place for the client and the tests; db/195's
 * scoring_away_pen_may() and scoring_claim() decide it in the database, and
 * db/99 §172 proves the two agree on each refusal named here.
 *
 * @param {object} a
 * @param {string} a.role  the role of the assignment the caller acts under
 * @param {"home" | "away"} a.side  the school that assignment is at, of the fixture's two
 * @param {boolean} [a.started]  the scheduled start has come
 * @param {boolean} [a.homePenHeld]  somebody else holds the pen (a session not idle)
 * @param {boolean} [a.logBegun]  a ball is in the log
 * @param {"mine" | "other" | "handed_back" | null} [a.awayPen]  the away pen of this match, where one was taken;
 *   "handed_back": it passed from him to anyone else. Kameel, 11 Dec 2026, 17:37: "His reach ends when he
 *   hands the pen back": he never takes it again, a lapsed home pen included, unless appointed again (at the
 *   host, a home-side assignment, which this rule answers as side "home").
 * @returns {null | "no_capability" | "umpire_does_not_score" | "not_started" | "home_pen_held" | "log_begun" | "away_pen_taken" | "away_pen_handed_back"}
 *   null: he may hold it (subject to the lease, as built)
 */
export function penRefusal({ role, side, started = false, homePenHeld = false, logBegun = false, awayPen = null }) {
  if (!roleGrants(role, "scoring.start")) return role === "official" ? "umpire_does_not_score" : "no_capability";
  if (side === "home") return null;
  if (awayPen === "handed_back") return "away_pen_handed_back";
  if (awayPen === "mine") return null;
  if (awayPen === "other") return "away_pen_taken";
  if (!started) return "not_started";
  if (homePenHeld) return "home_pen_held";
  if (logBegun) return "log_begun";
  return null;
}

/**
 * What a role may do only at a match it is appointed to (db/254, app_can()'s
 * umpire_acts()). "Umpires should see all matches but only be able to score or
 * umpire matches they're assigned to" (Kameel, 30 Dec 2026). The database also
 * ends it when the result is official, which an assignment does not say.
 */
export const MATCH_ONLY = Object.freeze({ official: Object.freeze(["officiating.report", "discipline.write"]) });

/** Is this capability this role's only at a match of its own? @param {string} role @param {string} capability */
export const matchOnly = (role, capability) => (/** @type {Record<string, readonly string[]>} */ (MATCH_ONLY)[role] ?? []).includes(capability);

/** Every capability named by some role but not defined. Guards typos. */
export function unknownCapabilities() {
  const bad = [];
  for (const [role, caps] of Object.entries(ROLE_CAPABILITIES))
    for (const c of caps) if (!isCapability(c)) bad.push(`${role}: ${c}`);
  return bad;
}

/** Capabilities no role grants — dead weight, or a role still to be written. */
export function ungrantedCapabilities() {
  const granted = new Set(Object.values(ROLE_CAPABILITIES).flat());
  return ALL_CAPABILITIES.filter((c) => !granted.has(c));
}

/**
 * WHICH ROLES EACH GRANTER MAY HAND OUT.
 *
 * user.role.assign says a person may make appointments. It never said WHICH
 * appointments, and that gap was a privilege escalation: a school
 * administrator could appoint themselves `medical` and read their pupils'
 * physiotherapy notes, or appoint themselves `platformadmin` and — because
 * app_holds() did not look at the assignment's tenant — move a platform-wide
 * feature switch. Both were reachable with one INSERT that the policy allowed,
 * because the policy asked only whether they could appoint anybody at all.
 *
 * WHY A LIST AND NOT A RULE. The obvious rule is "a granter cannot grant a
 * capability they do not themselves hold". It was measured before being
 * written, and it is unusable: under it a school administrator could not
 * appoint a COACH, which is the single most common thing they do. A safeguard
 * that stops the platform working is not a safeguard — it is the other half of
 * the failure this is guarding against, where the check is permanently false
 * and the person who could fix it is locked out behind the same check.
 *
 * So the answer is a declaration: explicit, reviewable in one place, and
 * impossible to widen by accident. "Who can appoint a physiotherapist?" is
 * answered by reading this, and changing the answer is a diff somebody sees.
 *
 * THE FLOOR, AND WHY IT IS NOT EMPTY. Nobody may grant a role carrying a
 * platform capability except from a platform-scoped assignment — that is
 * enforced separately, by PLATFORM_ONLY in capabilities.mjs. This list is the
 * tenant-level question sitting on top of it.
 */
/** @type {Readonly<Record<string, string[]>>} */
export const GRANTABLE_ROLES = Object.freeze({
  // The school office. Appointments that run a school's cricket: coaching
  // staff, team management, the people who score and officiate, pupils and
  // their families.
  //
  // NOT `medical` — a physiotherapist's appointment reaches a child's clinical
  // notes, and the person who signs that off should be the one accountable for
  // clinical access, not the office that manages logins. NOT `finance`, which
  // reaches billing and invoice records, and NOT `sponsorship`, which reaches
  // contract values — SCRBRD-030 split the old commercial `finance` bundle in
  // two, and the office was kept from both halves, not just the one that kept
  // the name. NOT `principal` or `directorofsport`, which are appointments a
  // school makes rather than a system administrator. And never `platformadmin`.
  schooladmin: [
    "coach", "assistantcoach", "teammanager", "scorer", "official",
    "player", "guardian", "selfaccess", "spectator", "enquiry",
    "transportcoordinator", "driver", "facilities", "media", "analyst",
  ],

  // Leadership appoints leadership, and the clinical and commercial roles the
  // school office deliberately cannot. A director of sport hiring a
  // physiotherapist is a real appointment made by a real person; a school
  // administrator quietly adding it to their own account is not.
  //
  // `dso`: the chairperson appoints the DSO (CSA p17). Not the office and not
  // the director of sport — the director of sport is exactly the person a
  // concern about staff may name. A union's or the federation's principal
  // appoints the PDSO or NDSO the same way. Ending the appointment while a
  // concern naming the principal is open is refused by db/57's
  // dso_appointment_guard().
  //
  // `unionselector` (db/124): a union's or the federation's principal
  // appoints its named selectors and its schools cricket manager, as it
  // appoints the PDSO. A school's principal may hold the same row, and db/124
  // refuses the appointment at a school: there is no selector of a school's
  // passports.
  principal: [
    "directorofsport", "sportsadmin", "schooladmin", "medical", "finance", "sponsorship",
    "coach", "assistantcoach", "teammanager", "facilities", "dso", "unionselector",
  ],
  directorofsport: [
    "coach", "assistantcoach", "teammanager", "scorer", "official",
    "medical", "player", "analyst", "facilities", "media",
    // SCRBRD-110 §5: he appoints the strength-and-conditioning coach, as he
    // appoints the physio.
    "fitness",
  ],

  // THE RECOVERY PATH, and the reason it exists at all.
  //
  // A platform with no way back in is one bad appointment away from being
  // unreachable — which is exactly how the previous build was lost: its
  // permission check compared role LABELS against stored role CODES, so the
  // check was permanently false, and the only account that could have repaired
  // it was gated behind the same check. Somebody has to be able to reach in
  // from outside a school and fix it, and that somebody is the platform
  // account, holding a tenant-less assignment nobody inside a school can
  // create.
  //
  // AT A SCHOOL, ONLY ITS PRINCIPAL AND ITS OFFICE (Kameel, 16 Dec 2026).
  // Recovering a school that locked itself out needs exactly those two;
  // anything else the platform does inside a school is a support hour (db/22),
  // time-boxed and on the record. Whatever belongs to no school (another
  // platform account, a competition's administrator) is the owner's key's to
  // appoint. db/197 narrows role_grantable and app_may_grant_at() to match;
  // GRANTS_WITHDRAWN_SINCE_01 keeps db/01 emitting what it shipped.
  platformadmin: ["principal", "schooladmin"],

  // The owner's key appoints anything, including another owner's key. It is
  // excluded from platformadmin's list above on purpose: a platform account
  // that may grant `superadmin` IS a superadmin, one assignment away, and the
  // distinction between the two roles would be decorative. The first one is
  // seeded directly against the database by whoever owns the deployment.
  superadmin: Object.keys(ROLE_CAPABILITIES),
});

/**
 * May `granter` appoint somebody to `role`? Default deny, as everywhere.
 * @param {string} granter
 * @param {string} role
 * @returns {boolean}
 */
export function mayGrantRole(granter, role) {
  return (GRANTABLE_ROLES[granter] ?? []).includes(role);
}

// ── What a stranger may ask for ─────────────────────────────────
//
// The roles the join screen offers a person with no school (NoSchool.jsx's
// staff list, and the parent, pupil and follower kinds; E1, 2026-10-07). The
// unauthenticated POST /api/onboard that was also held to this list is
// retired (EXPERIENCE_PASS Q13, slice 3a); the list stays as the join
// screen's contract (apps/web/test/signin.test.mjs).
//
// A signed-in person asking through POST /api/requests is not held to this
// list: the database decides what may be requested there.

/** Staff roles a person may ask for at a school (the join screen's staff list). */
export const SELF_REGISTRABLE_STAFF_ROLES = Object.freeze([
  "coach", "assistantcoach", "teammanager", "scorer", "medical", "facilities", "directorofsport", "schooladmin",
  // "I umpire". A yes gives no role across the school: it puts him on its umpires' list, and he reads the matches he is put on (db/248).
  "official",
]);

/** Every role a stranger may register himself for: staff, a pupil, a parent, a follower. */
export const SELF_REGISTRABLE_ROLES = Object.freeze([
  ...SELF_REGISTRABLE_STAFF_ROLES, "player", "guardian", "spectator",
]);

// ── What a role may NOT do, and who decides instead ──────────────
//
// SCRBRD-033. Every screen in this product tells a person what they can do.
// Nothing told them where their authority stops, or who to go to when it does,
// and both of those are answerable from the policy without anybody writing
// prose per role.
//
// THE LIST IS DELIBERATELY NOT THE COMPLEMENT. A role holds between two and
// eighty-one capabilities, so "everything you cannot do" runs to seventy-odd
// lines for a scorer and tells them nothing. Two candidate narrowings were
// measured against the real roster before this was written:
//
//   sensitive-not-held      3 to 9 items per role   ← this one
//   held-by-few-roles      11 to 13 items per role, mostly irrelevant
//                          (a coach does not need telling he cannot drive a
//                          minibus or manage an invoice)
//
// The first is small, and it is the boundary that actually matters: the
// capabilities that reach a child's contact details, identity, body, notes or
// clinical record. A coach learning from this screen that the clinical record
// is the medical officer's, the boy's parent's and the boy's own is ADR 0002
// rendered as help rather than as a refusal at the moment he needed it.
//
// The hand-off is derived the same way. Whoever holds the capability IS the
// answer to "then who", so there is no protocol to maintain: change the
// policy and this changes with it.
const HANDOFF_EXCLUDED = new Set(["superadmin", "platformadmin"]);

/**
 * The sensitive capabilities `role` does not hold, each naming who does.
 *
 * @param {string} role
 * @returns {{capability: string, what: string, askInstead: string[]}[]}
 */
export function boundaries(role) {
  const held = new Set(ROLE_CAPABILITIES[role] ?? []);
  return SENSITIVE
    // SCRBRD-030 widened SENSITIVE onto the same 0-4 scale as PLATFORM_ONLY
    // capabilities like platform.support.impersonate, and that combination
    // has no honest answer here: no school-scoped role holds a platform-only
    // capability, ever, by construction — so "who else at your school can do
    // this" is not a boundary a school person has, it is a question with no
    // school-side answer at all. Telling a coach he cannot impersonate other
    // users platform-wide, then naming nobody to ask, is not a boundary — it
    // is a capability that was never his school's to reach in the first
    // place. PLATFORM_ONLY capabilities are excluded here for that reason,
    // not carried as a boundary with an empty hand-off.
    .filter((c) => !held.has(c) && !PLATFORM_ONLY.includes(c))
    .map((capability) => ({
      capability,
      what: CAPABILITIES[capability],
      // The break-glass accounts are left out on purpose. "Ask the platform
      // owner" is not advice a coach can act on, and naming them here would
      // make an escalation path out of an account that exists so that nothing
      // is ever truly locked out.
      askInstead: ROLES.filter((r) => !HANDOFF_EXCLUDED.has(r) && r !== role
                                   && ROLE_CAPABILITIES[r].includes(capability)),
    }));
}
