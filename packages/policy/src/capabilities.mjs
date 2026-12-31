/**
 * SCRBRD — capabilities.
 *
 * A capability is a verb on a resource: "may this person read a player's
 * performance record". It says nothing about WHERE that applies. Where is the
 * assignment's job (see authorize.mjs), and keeping the two apart is the whole
 * point of this model.
 *
 * Why not role names
 * ──────────────────
 * The previous model asked `role === "coach"` and answered with a scope
 * *category* ("team"), never a scope *anchor* (which team). It could not
 * express a person who coaches one team, parents a child in another, and
 * scores a third — and it could not express a guardian with children at two
 * schools at all, because the session carried a single school.
 *
 * Roles still exist, and people still speak in them. They are now names for
 * bundles of capabilities (roles.mjs), and the authorization decision is made
 * on capabilities, so adding a role never silently widens access and renaming
 * one never changes it.
 *
 * Naming: `<domain>.<subject>.<action>`, action last. Where a domain has a
 * safe summary and a sensitive detail, they are separate capabilities —
 * `medical.status.read` (available / unavailable) is not
 * `medical.nature.read` (a hamstring strain) is not `medical.details.read`
 * (the physio's clinical notes). A pupil gets none of them about a team
 * mate (K3, db/55: not in general view to other children, CSA p52) and all
 * three about himself; a head of sport the first two; the coach of that child's own side, the
 * child's parent, the child themselves and medical staff get all three.
 *
 * The tiers are what make that expressible. Getting the boundary wrong once —
 * the diagnosis living in the availability tier, so a pupil read it — is what
 * added the middle one, and being able to move a role between tiers without
 * moving a column is what the split buys.
 */

/** @type {Record<string, string>} capability → what it lets a person do */
export const CAPABILITIES = {
  // ── Institution & identity ──
  "school.read":                 "See the institution's profile and settings",
  "school.manage":               "Change institution settings",
  "user.read":                   "See people and their roles",
  "user.invite":                 "Invite people",
  "user.role.assign":            "Grant and revoke role assignments",
  "audit.read":                  "Read the audit log",

  // ── Squad & people ──
  "team.read":                   "See teams and squads",
  "team.manage":                 "Create and change teams",
  "team.select":                 "Pick a matchday squad",
  // TEAM INVITE LINKS (db/196; docs/design/INVITE_LINKS.md, Q1, Kameel,
  // 11 Dec 2026): a side's one link or QR for its families, which opens
  // sign-up with the school and side filled in and grants nothing by itself.
  // The coach and the team manager for their own side; the school admin and
  // the director of sport for any side. Never the assistant coach. The
  // database asks again at every use for an assignment AT the school (never
  // a platform-wide key, a support hour or a pad), so the owner's derived
  // bundle holds the name and opens nothing with it. The coach's one-tap
  // confirm (Q2) rides on it, for the coach of the link's own side alone.
  "team.invite":                 "Make your side's invite link for its families, and confirm a parent who came through it",
  // RUNNING A SESSION, and nothing else (GA-I26a; Kameel, 15 Oct): put the
  // drills from the library on a session's plan, and take its register. Not
  // team.manage, which also keeps the drill library, the kit register and the
  // calendar: the team manager runs the session the coach scheduled. Held by
  // every role that holds team.manage, and by the team manager; side-scoped
  // as they are.
  "team.training.run":           "Plan a training session and take its register",
  // AVAILABILITY, and deliberately not medical.status.read.
  //
  // Whether a boy is FIT is the physio's judgement. Whether he is AVAILABLE is
  // his family's statement, and a fit boy can be at a funeral. Reusing the
  // medical tier for it would mean either a coach writing into a clinical
  // record or a physio speaking for a family, and both are wrong.
  //
  // The read is narrower than team.read on purpose: "unavailable, family" is a
  // small window into a child's home life, and it belongs to the people
  // picking the side rather than to everyone who can see a team sheet.
  "availability.read":           "See who has said they are available",
  "availability.declare":       "Say whether a player is available for a fixture",
  "player.profile.read":         "See a player's sporting profile",
  "player.profile.manage":       "Change a player's sporting profile",
  // Personal information about a minor: date of birth, guardian, address,
  // height, weight, house. Separate from the profile on purpose.
  "player.pii.read":             "See a player's personal information",
  // NOT part of player.pii.read, and the split is the point. The people who
  // need a parent's number are the ones AROUND the child on a Saturday — the
  // coach on the bus, the team manager, the physio — and none of them holds
  // the child's file, nor should they: an address and an ID number are the
  // office's. Before this, a coach at an away fixture could not reach a
  // parent, because the only number was inside a capability he was rightly
  // refused.
  "player.emergency.read":       "Reach a player's emergency contacts",
  "player.emergency.manage":     "Keep a player's emergency contacts",
  // Whether an adult who works with children has been checked, and when the
  // check runs out. The register names adults, not children, but it states
  // which adults the school has NOT checked, which is not for a coach to read
  // about a colleague — so it is not part of the staff floor.
  // How much a boy has bowled and trained, against the directive for his
  // age, and the breaches on his name. Narrower than player.development.read
  // on purpose: that one is held by the pupil ROLE across a side, and a
  // reading of a team-mate's body is not a thing to hand a fourteen-year-old
  // because he plays in the same XI. The boy reaches his own through
  // self-access; the physio holds it because this is injury prevention.
  "player.workload.read":        "See a player's bowling and training load",
  "player.workload.manage":      "Set the school's own ceiling on an Open-band bowler's overs",
  // SCRBRD-110 phase 1 (db/60). Recording a nets or training session's load
  // for a boy: a BAND of deliveries (under 12 / 12-24 / 24-36 / 36+), an
  // effort and minutes — or, for a game scored on paper elsewhere, the
  // scorebook's count. Ordinary processing under the guardian-link consent,
  // like attendance (the design's Q5), and not a statement about his body.
  // The coach and the physio for his side; the boy for himself.
  "player.workload.write":       "Record a player's nets, training or unscored-match load",
  // SCRBRD-110 §6.1. A child's own words about his body — the daily check-in
  // and the "something doesn't feel right" flag — and a capacity test. POPIA
  // special personal information, under the separate health consent (§7).
  // Created with the `fitness` role in phase 1 so the role is whole when it is
  // appointed; the tables it gates are phase 2 and phase 4.
  "wellness.read":               "Read a player's check-ins, flags and capacity tests",
  "fitness.test.write":          "Record a capacity test: a measurement of a player's strength or movement",
  // Awarding colours and honours, and keeping the caps ledger's starting
  // point. A school decision, not a coach's: honours are read by everyone
  // who reads the roster, and written by the people who sign the board.
  "recognition.manage":          "Award honours and keep the caps ledger",
  // RECOGNITION R6 (db/142; design D9, D10): deciding Player of the Match for
  // a side's verified match — the side's coach, the director of sport, and
  // the principal when the director is the boy's guardian. Never the owner's
  // key (D7). The rows a decision may not cross (the boy himself, his
  // guardian) are db/142's match_award(), not this name.
  "recognition.match.award":     "Award Player of the Match for a side's verified match",
  // RECOGNITION R5c (db/145; design A5, D5, D9): deciding an honour —
  // Colours, half colours, a season's honours and named awards. The director
  // of sport and the principal. The office keeps recognition.manage: it
  // records a decision by naming who decided (D5), and keeps the caps
  // baseline and the public-board switch. Never the owner's key (D7).
  "recognition.decide":          "Decide a boy's honours: Colours, half colours and the season's awards",
  // RECOGNITION R8 (db/146; A17, D9): nominating a boy of one's own side for
  // Colours or half colours, with an optional rationale the staff read. The
  // side's coach. Disjoint from recognition.decide (separation.test.mjs): he
  // nominates, the director of sport or the principal decides.
  "recognition.colours.nominate": "Nominate a boy of your side for Colours",
  "clearance.read":              "See whether an adult's clearances are current",
  "clearance.manage":            "Record and revoke an adult's clearances",
  "player.performance.read":     "See a player's match figures",
  "player.performance.write":    "Record player performance",
  // Notes are player.note.* below; these are the numbers (GA-I26a §8: the
  // label said "development notes", which this capability has never read).
  "player.development.read":     "See skill ratings, their history and targets",
  "player.development.write":    "Write skill ratings and set targets",
  // Kameel, 29 Dec 2026: "A coach from the same school can see ratings." One
  // boy at a time, at the coach's own school, any side: his match figures and
  // the standing score of each skill, through coach_lookup() (db/250) and
  // nothing else, logged. No policy asks this name, so it opens no history,
  // target, note, injury or load, which stay with his own side's coaches.
  "player.lookup.read":          "Look up a boy at your school: his match figures and skill ratings",
  // Kameel, 27 Dec 2026: "once it is over, one boy's chart goes back to him, his
  // family and his side's staff." Asked by shot_detail_his() (db/262) alone.
  "player.shots.read":           "See where a boy of your side hit it, and how he met it, after the match",
  // A COACH'S OWN WRITING ABOUT A CHILD, and narrower than the ratings it sits
  // beside. player.development.read is held by the pupil and by self-access —
  // a boy may read his own attribute scores, which is right. A note is a
  // different kind of record: prose, candid, and often about things the
  // attribute set has no number for. "He has gone quiet since his father
  // started coming to matches" is a legitimate coaching observation, is the
  // reason a rating moved, and is not a sentence to hand a fourteen-year-old
  // through a phone.
  //
  // Held by the coaches of the side a child currently plays for, and by
  // leadership. Not the pupil, not the guardian.
  //
  // THAT ASYMMETRY IS A POLICY DECISION, NOT A TECHNICAL ONE, and it carries a
  // POPIA exposure worth naming: a data subject, or the competent person
  // acting for a minor, generally has a right of access to personal
  // information held about them. A note store that is structurally invisible
  // to both is a store that cannot answer a subject-access request without
  // someone deciding, case by case, to open it. Every read of one is logged
  // for exactly that reason.
  "player.note.read":            "Read a coach's development notes on a player",
  "player.note.write":           "Write development notes on a player",

  // ── Fixtures & scoring ──
  "fixture.read":                "See fixtures",
  "fixture.create":              "Create fixtures",
  "fixture.update":              "Change fixtures",
  "fixture.cancel":              "Postpone or cancel fixtures",
  "scoring.start":               "Claim the scoring token for a match",
  "scoring.edit":                "Append ball events",
  "scoring.finalise":            "Close an innings or lock a match",
  // THREE CAPABILITIES where there used to be two, because the spec asks for
  // an approval and an approval one person can give themselves is a formality.
  //
  // `scoring.correct` is OPERATIONAL RECOVERY at the ground: force-releasing
  // a scoring lease whose holder has gone (db/02 scoring_session_release),
  // reading the quarantine queue (db/02, db/14) and entering a DRS review
  // (db/09). Whoever is senior on a Saturday morning holds it, and that
  // includes the director of sport and the competition admin.
  //
  // `scoring.amend.request` is the FIRST SIGNATURE on a correction to a
  // locked match, held by the scorer — the person who noticed the mistake —
  // and `scoring.amend.approve` is the second, deliberately held by nobody who
  // holds the first. Until db/24 the request rode on `scoring.correct`, which
  // meant the two roles above held both halves and could amend a published
  // result unilaterally; withdrawing `scoring.correct` from them to close that
  // stripped session recovery instead (SCRBRD-029, SCRBRD-054). The request
  // had to be its own name before the two hands could be kept apart.
  "scoring.correct":             "Recover a scoring session: release a stuck lease, read the quarantine, enter a DRS review",
  "scoring.amend.request":       "Request a correction to a completed match",
  "scoring.amend.approve":       "Approve a correction to a completed match",
  // A MATCH SCORED ON PAPER (SCRBRD-120, db/63): photos of the scorebook, a
  // card typed and checked beside them, and a second person's confirmation
  // before the card becomes the match's log. The amendment split again (D5):
  // `write` is the person who reads the book and types the card, `confirm`
  // the person who signs it and never holds `write` in the same role, and
  // `read` opens an import — its card, and its photos, which carry the names
  // and handwriting of two schools' children (every photo read is logged).
  "scoring.import.read":         "Open a scorebook import: its card and its page photos",
  "scoring.import.write":        "Import a scorebook: add its pages, type and check the card, submit it",
  "scoring.import.confirm":      "Confirm or return a submitted scorebook import",
  "officiating.assign":          "Assign match officials",
  "officiating.report":          "File a match official's report",
  // The panel itself, not an appointment to a fixture. An umpire belongs to a
  // union and stands at several schools, so the registry is NOT school data
  // and this capability is deliberately held platform-wide: a school appoints
  // from the panel, it does not decide who is on it or what they are
  // accredited to stand. See TABLES has no entry for `official` — its policies
  // are written by hand in db/08 for exactly this reason.
  "officiating.registry.manage": "Maintain the officials register",

  // ── Health ──
  // THREE TIERS, not two. The split used to be availability vs the clinical
  // record, and it put the diagnosis in the wrong half: `injury_type` reads
  // "Grade 2 hamstring strain", and it sat behind medical.status.read, which
  // the `player` bundle holds. A pupil could read what was wrong with a
  // teammate.
  //
  //   status  — is this player available, and until when. What you need to
  //             know that someone is not playing on Saturday.
  //   nature  — WHAT the injury is and how bad. What you need to manage a
  //             squad: bowling loads, selection, return-to-play planning.
  //   details — the clinical record: the physio's notes and who is treating
  //             them. A minor's health information, POPIA-sensitive. Held by
  //             medical staff, the child, their parent, and the coach of the
  //             side that child currently plays for — the last of those by
  //             SCOPE rather than by tier: a coach assignment must name a
  //             team, so it is the notes for the children they actually
  //             coach.
  "medical.status.read":         "See whether a player is available",
  "medical.nature.read":         "See what the injury is and how severe",
  "medical.details.read":        "See diagnosis and clinical notes",
  "medical.write":               "Record injuries, rehab and clearance",

  // ── A minor's identity, split three ways ──
  // These were one capability, player.pii.read, and that was too coarse. Age
  // and identity are different facts with different reasons to be seen:
  //
  //   age      — a coach picking a U13 side MUST know how old a boy is, or
  //              they cannot avoid selecting a fifteen-year-old into it. This
  //              is operational, not administrative.
  //   pii      — contact details, address, guardian, physical measurements.
  //              What a coach does not need to pick a team.
  //   identity — the national ID number. Needed for registration and for a
  //              union's paperwork, and by nobody else. It is the single most
  //              dangerous field about a child in the schema: it is durable,
  //              unique and useful to a fraudster for the rest of their life.
  // The roster: that a child exists, which side they are in, what they play.
  // Deliberately NOT a tier of personal information — it is row visibility, so
  // a coach can find a player in another team to ask about, consider one for a
  // trial, or be told one is ageing out of the band below. What they then see
  // of that child is still decided per column, per row, by the capabilities
  // below.
  "player.roster.read":          "See every player at the school, in outline",
  "player.age.read":             "See a player's date of birth and age",
  // Height and weight. Personal information about a child's body rather than a
  // way to reach them, which is why it is not in the contact group: a strength
  // and conditioning coach needs one and has no business with the other.
  "player.biometric.read":       "See a player's height and weight",
  "player.identity.read":        "See a player's national ID number",

  // ── The link between a child and the adult responsible for them ──
  // POPIA does not let a school process a minor's information on the strength
  // of somebody asserting they are the parent. The link is a record with a
  // state: captured, then VERIFIED by the school against something — a birth
  // certificate, an ID, an admission file — and separately CONSENTED to.
  //
  // One capability, not two, and that is a decision rather than an oversight:
  // capture and verification are different acts and deserve different holders,
  // but WHO verifies is a school's own governance and not something this model
  // should invent. The states are separate, the acts are separate calls, and
  // `verified_by` names a person — so splitting the capability later changes a
  // grant and nothing else.
  "guardian.link.manage":        "Record, verify and end a child's guardian links",

  // Kameel, 24 Dec 2026: "Yes, principal or director of sport can do it too."
  // A listed parent signs in with Google, and a second person looks before that
  // account opens hers (db/198). This is that look and nothing else, and only on
  // an account whose every role is a parent's, with a boy at the holder's school
  // (guardian_signin_refusal(), db/215). Not user.invite, which issues codes and
  // makes accounts, and not guardian.link.manage above, which makes the link:
  // whoever made or checked a parent's link never confirms her.
  // Where a boy sleeps is his own private record (BOARDING_HOUSE.md slice 1,
  // db/233): the office keeps it from the school's own list, and reads it
  // back. His family reads his own through my_boarding() and holds nothing.
  "boarding.house.manage":       "Keep the school's boarding houses and which boys board in each",
  "guardian.signin.confirm":     "Let a listed parent in, or turn her away: confirm or decline her Google sign-in",

  // ── A child who must never appear in public (PUBLIC_DATA.md C5) ──
  // A mark that keeps a child off every public page whatever the consent,
  // and the reason for it — a court order, a custody dispute, a protection
  // order. Its own capability because no existing one is the right set of
  // people: guardian.link.manage leaves out the director of sport and would
  // hand safeguarding reasons to whoever verifies links; discipline.write is
  // held by a one-fixture umpire; broadcast.publish by the people under
  // pressure to name a star player. Reading the reason and setting or ending
  // the mark are one capability: the people who set it are the only people
  // who read why (db/47).
  "player.public.withhold":      "Mark a child never to appear on a public page, and read why",

  // ── Asking another coach ──
  // A coach reaches a player through the side they coach. When a player is
  // wanted for a different side — a promotion, or a fill-in on Saturday — the
  // requesting coach has no scope over them and the model correctly says no.
  // These two capabilities are the way that "no" becomes "ask", rather than
  // becoming a reason to widen everybody.
  "player.access.request":       "Ask another coach about one of their players",
  "player.access.grant":         "Decide such a request for your own side",

  // ── Conduct ──
  "discipline.read":             "See disciplinary matters",
  "discipline.write":            "Record and progress disciplinary matters",
  // READERS_child_data Q5 (Kameel, 21 Oct 2026: "own side, logged"; db/116):
  // a coach reads the conduct records of the boys on his own side, and every
  // read is logged. Not discipline.read, which is a school's whole file: this
  // opens side_discipline_records() alone, anchored on each boy's CURRENT
  // side, so a boy moved at a rollover takes his record to his new coach. No
  // table policy names it.
  "discipline.side.read":        "Read the disciplinary records of the boys on your own side",

  // ── Safeguarding (CSA Safeguarding Policy; docs/design/SAFEGUARDING_DSO.md) ──
  // Held by the `dso` role and by NOBODY else — not the principal, not the
  // office, not the owner's key (roles.mjs). A concern is the one record on
  // the platform whose readers are named by the policy itself: "the club's
  // DSOs" (p63). Anybody signed in may RAISE one; that is a function, not a
  // capability, so no bundle can forget it (db/57).
  "safeguarding.concern.read":   "Read the safeguarding concerns held at your institution",
  "safeguarding.concern.manage": "Work a safeguarding concern: notes, sharing on need to know, closing",
  "safeguarding.suspend":        "Suspend an adult's work with children while a concern is open",
  "safeguarding.authorise":      "Sign the safeguarding approvals: a stream, a trip, the emergency-contact list",

  // ── Operations ──
  "transport.read":              "See transport arrangements",
  "transport.manage":            "Plan trips, vehicles and drivers",
  "transport.drive":             "Operate an assigned trip",
  // READERS_child_data Q12 (Kameel, 21 Oct 2026; db/116): the transport
  // coordinator's reach into a family's numbers. Not player.emergency.read,
  // which is a standing read of every child's contacts at the school: this
  // opens trip_contacts() for the boys on one trip, on the day it runs, and
  // nothing else — no table policy names it.
  "transport.manifest.read":     "Read who to ring for the boys on a trip you coordinate, on the day it runs",
  // ── SCRBRD-124: parent lift clubs (db/70) ──
  // Not a trip: a family's car, arranged between families, which the school
  // facilitates and does not operate. Four capabilities, because the four
  // jobs never belong to one person: the family arranging (its own children
  // only, by the guardian link), the side's staff receiving at the ground,
  // the office overseeing in counts, and the principal signing the policy.
  "transport.lift.arrange":      "Offer lifts to and ask seats for one's own children's fixtures",
  "transport.lift.receive":      "Receive the side's boys arriving by lift, and see who is expected",
  "transport.lift.oversee":      "See the school's lift counts and exceptions, and cancel a lift",
  "transport.lift.policy":       "Sign or withdraw the school's lift policy",
  // ── end SCRBRD-124 ──
  "facility.read":               "See grounds and bookings",
  "facility.manage":             "Manage grounds and bookings",

  // ── Money ──
  "invoice.read":                "See invoices",
  "invoice.manage":              "Raise and reconcile invoices",
  // Sponsorship, split three ways because the three facts have different
  // audiences. A sponsor's name and logo are meant to be seen — that is what
  // the sponsor is paying for. What they PAID is commercially confidential,
  // and a coach who can see a boundary board has no business seeing the
  // contract behind it.
  "sponsorship.read":            "See who is sponsoring what",
  "sponsorship.manage":          "Agree and place sponsorships",
  // Overriding a category exclusivity somebody was sold.
  //
  // Deliberately NOT held by sponsorship.manage. The people who place boards
  // are the people under pressure to place this one, and a promise that the
  // person who wants to break it can also waive is not a promise. beta-2's
  // model called this a school board waiver, which is the right instinct: it
  // belongs to whoever answers for the school, not to whoever runs its
  // commercial diary.
  "sponsorship.exclusivity.waive": "Waive a sponsor's category exclusivity, in writing",
  "sponsorship.finance.read":    "See sponsorship contract values and revenue share",

  // ── Competition ──
  "competition.read":            "See competitions and standings",
  "competition.manage":          "Administer a competition",
  // A competition's playing conditions (SCRBRD-114): draft a dated version,
  // enter each figure with its source, publish it for matches to come,
  // withdraw one not yet in force, and depart from it for one fixture before
  // play. Its own capability, not competition.manage: the figures a match is
  // folded under are a different act from naming a division (db/61).
  "competition.conditions.manage": "Set a competition's playing conditions",
  // READERS_child_data Q10 (Kameel, 21 Oct 2026; db/116): a league's reach
  // into conduct. Not discipline.read, which reads a school's whole file (and,
  // held platform-wide, every school's): this opens
  // competition_discipline_records() for the records that arose from its own
  // competition's fixtures, every read logged, and no table policy names it.
  "competition.discipline.read": "Read the disciplinary records arising from your own competition's fixtures",
  // STANDING BEHIND A RESULT (OFFICIAL_RESULT, db/114): confirming a finished
  // match's result, so that it reads "Official result", disputing a
  // confirmation within its window, and clearing a dispute. One name for the
  // three acts; db/114's row checks decide which act a holder may do on which
  // match — the organiser for a competition fixture (D2), the home school's
  // director of sport or principal for a friendly (D3) — and the confirmer is
  // never a hand on the log (D5): held by nobody who files a correction.
  "result.confirm":              "Confirm a finished match's result as official, or dispute one",

  // ── Publishing ──
  "news.read":                   "Read news and headlines",
  // REACH R-G (Kameel, 4 Nov 2026): every side's team posts at the school,
  // whatever side the assignment names, and never a side's plan (team.read).
  "news.team.read":              "Read every side's team posts at the school (not its plans)",
  "news.publish.team":           "Publish to a team",
  "news.publish.school":         "Publish to an institution",
  "news.publish.competition":    "Publish to a competition",
  // Putting a fixture on a screen the public can watch. Deliberately its own
  // capability and NOT fixture.update: scheduling a match and broadcasting one
  // are different acts with different consequences, and the second one puts
  // children in front of an audience that is not at the ground.
  "broadcast.publish":           "Put a fixture on a public broadcast overlay",

  // ── Analysis ──
  "analytics.read":              "See aggregate analysis",
  // OPPOSITION, which is not scouting. Scouting is talent identification with
  // a guardian's consent and an accredited scout; this is the other thing — a
  // school reading what another school's players did, so its coaches can plan
  // a fixture. The subject never consented and never will, which is why every
  // grant of it is bounded three ways in db/08: to a HEAD-TO-HEAD FIXTURE the
  // reader's team is actually in, to a WINDOW before that fixture opens, and
  // to CRICKET COLUMNS AND AGGREGATES — a name and a record, never a person.
  "opposition.read":             "Read the opposition's playing record ahead of a fixture you are in",
  "scouting.read":               "See scouting reports and watchlists",
  "scouting.write":              "Write scouting reports",
  // THE UNION PASSPORT (db/124; Kameel, 29 Oct 2026: "Named selectors and the
  // schools cricket manager only, every read logged"). Opens passport() for a
  // boy whose family has named this union, or CSA Schools, on a consent in
  // force, and nothing else: no table policy names it, and only an assignment
  // AT the union or the federation counts (never a platform-wide one). Held by
  // `unionselector` alone in the school-side model; a competition organiser
  // does not hold it.
  "passport.union.read":         "Open the cricket passport of a boy whose family named your union",

  // ── Platform ──
  // Deliberately narrow. Operating the platform is not a licence to browse
  // a school's medical, disciplinary or family records; support access to
  // those is granted explicitly, time-boxed, and audited.
  "platform.health.read":        "See platform health and error rates",
  "platform.tenant.manage":      "Onboard and configure tenants",
  // A scout account claims an organisation on registration; this is what lets
  // that claim be checked before it means anything. Deliberately separate
  // from scouting.read/write, which the scout role holds for itself — nobody
  // should be able to verify their OWN accreditation.
  "scouting.accredit":           "Verify or suspend a scout's accreditation",
  "platform.support.impersonate":"Time-boxed, audited support access",
  // Turn a product feature on or off across the platform. Separate from
  // tenant.manage because it is not a claim about any tenant: it says what the
  // product currently offers anybody. DRS is the first of these — the review
  // panel is built, and stays off until there is ball-tracking to feed it.
  "platform.feature.manage":     "Enable or disable a product feature platform-wide",
  // The coefficients of the rewards algorithm. A PLATFORM capability and not a
  // school one, because the algorithm is the platform's and the same everywhere
  // — a school that could set its own weights could inflate its own boys'
  // standing in a comparison that spans schools, which is the one thing the
  // figure is for.
  "platform.reward.manage":      "Set the coefficients of the rewards algorithm",
  // ── SCRBRD-130 R2 (db/75) ──
  // Load, publish and withdraw a reference table the platform holds for every
  // school — the DLS Standard Edition's resources — from an official source,
  // with its provenance and the permission to use it. Reference data that must
  // NOT be a migration (no number of it may enter the repository, D5), so a
  // person loads it, and the platform's alone: a school that could load its
  // own table could set its own targets.
  "platform.reference.manage":   "Load and publish the platform's reference tables (the DLS resource table)",
  // Turn a module off for this school, or for one person at it.
  //
  // ONE DIRECTION ONLY, and the constraint is structural rather than written
  // down here: the table this capability writes (feature_suppression) has no
  // column that could mean "on". So a school administrator can hide Analytics
  // from a coach and cannot grant themselves a module the platform did not
  // grant them, whatever a future edit to a policy might allow.
  //
  // Not an authorization capability despite how it reads. Suppressing a module
  // removes information from somebody who was already entitled to it; it can
  // never hand anybody a row they could not already read.
  "school.feature.manage":       "Turn a module off for this school, or for one of its people",
};

/**
 * Capabilities that belong to NO TENANT, and may only be held through an
 * assignment that belongs to no tenant either.
 *
 * THIS EXISTS BECAUSE OF A REAL ESCALATION, found by probing rather than by
 * reading. app_holds() answers "does this person hold this capability
 * anywhere", with the scope arms deliberately removed — which is correct for a
 * decision that has no tenant to compare against. What it did not do was ask
 * whether the ASSIGNMENT carrying the capability had a tenant. So a school
 * administrator, who holds user.role.assign at their own school, could insert
 * one row:
 *
 *     role_assignment(themselves, 'platformadmin', school_id = their school)
 *
 * and app_holds('platform.feature.manage') then returned true, because it
 * never looked at school_id. From there they could unlock a feature the
 * platform had locked, across every school on the platform.
 *
 * A platform capability held through a school-scoped assignment is a
 * contradiction: the assignment says "at this school" and the capability says
 * "there is no school". Naming them here makes app_holds() refuse that
 * combination, which closes the amplifier at its source rather than at each of
 * the eight call sites.
 *
 * scouting.write is deliberately NOT here even though it goes through
 * app_holds: a scout IS attached to a school, and requiring a tenant-less
 * assignment would stop scouting working entirely. The test is whether the
 * DECISION has a tenant, not whether the call site is convenient.
 */
export const PLATFORM_ONLY = Object.freeze([
  "platform.health.read",
  "platform.tenant.manage",
  "platform.support.impersonate",
  "platform.feature.manage",
  // Accrediting an external scouting organisation is not a claim about any one
  // school's roster — see scout_accreditation_decide() in db/08.
  "scouting.accredit",
  // Same test applied: "what is the growth coefficient" has no tenant in it.
  "platform.reward.manage",
  // SCRBRD-130 R2: "which DLS table is in force" has no tenant in it either.
  "platform.reference.manage",
]);

export const ALL_CAPABILITIES = Object.freeze(Object.keys(CAPABILITIES));

/**
 * SCRBRD-030. `Roles&Duty.md` §2.3's five levels, on every capability:
 *
 *   0  Public                — anyone with a login, or the terrace, could see it
 *   1  Internal Operational  — the school's own running of itself; nobody's
 *                              personal life
 *   2  Restricted Personal   — a named person's own information, or an
 *                              adult's vetting status; not clinical, not candid
 *   3  Highly Sensitive      — candid, clinical, or disciplinary; the record
 *                              a subject-access request has to be able to find
 *   4  Ultra-Restricted      — durable, fraud-usable, or a full diagnosis;
 *                              the two fields with no safe fallback tier below them
 *
 * Two decisions worth stating rather than leaving implicit in a number:
 *
 * `platform.support.impersonate` carries no personal field of its own — it is
 * the capability to become anyone else's session, already time-boxed and
 * audited by its own mechanism (SCRBRD-012). Levelled here at 3 anyway: a
 * scale meant to bound risk that stopped at "does this literally read a
 * column" would call the master key less sensitive than a coach's note, which
 * is backwards. It masks no column, so it will not appear in the join below —
 * its protection is the audit trail, not this scale.
 *
 * `sponsorship.finance.read` is commercially confidential ("a coach who can
 * see a boundary board has no business seeing the contract behind it") but is
 * not personal information about anyone, minor or adult. Left at 1 rather
 * than folded into a scale whose top three levels are all named for a
 * PERSON'S data — the separation from `sponsorship.read` is already that
 * capability's own protection, and this scale should not blur what it means
 * by reaching for it to cover an unrelated kind of confidentiality.
 */
/** @type {Readonly<Record<string, number>>} */
export const LEVEL = Object.freeze({
  // ── Institution & identity ──
  "school.read": 0, "school.manage": 1,
  "user.read": 1, "user.invite": 1, "user.role.assign": 1, "audit.read": 1,

  // ── Squad & people ──
  "team.read": 0, "team.manage": 1, "team.select": 1, "team.training.run": 1,
  // A side's join link: it names the school and the side, which a published
  // fixture already shows, and opens nothing. Level 1 for the confirm it carries.
  "team.invite": 1,
  // A small window into a child's home life — the file's own words.
  "availability.read": 2, "availability.declare": 2,
  "player.profile.read": 1, "player.profile.manage": 1,
  "player.pii.read": 2,
  "player.emergency.read": 2, "player.emergency.manage": 2,
  // Bowling/training load and the breaches on a named child's record —
  // narrower than development.read on purpose (see the capability's own
  // comment), and bodily rather than merely sporting.
  "player.workload.read": 2,
  // A school-wide ceiling, not a child's own data — the policy knob, not the load.
  "player.workload.manage": 1,
  // A band, an effort and minutes — the same level as the load it adds to.
  "player.workload.write": 2,
  // His own words about his body, and a measurement of it: health
  // information, candid, below the diagnosis tier only.
  "wellness.read": 3, "fitness.test.write": 3,
  "recognition.manage": 0, "recognition.match.award": 0, "recognition.decide": 0,
  "recognition.colours.nominate": 0,
  "clearance.read": 2, "clearance.manage": 2,
  // Match figures: a scorecard, meant to be public.
  "player.performance.read": 0, "player.performance.write": 1,
  "player.development.read": 1, "player.development.write": 1,
  "player.lookup.read": 1,
  "player.shots.read": 1,
  // Candid prose about a child, not a number — see the capability's own comment.
  "player.note.read": 3, "player.note.write": 3,

  // ── Fixtures & scoring ──
  "fixture.read": 0, "fixture.create": 1, "fixture.update": 1, "fixture.cancel": 1,
  "scoring.start": 1, "scoring.edit": 1, "scoring.finalise": 1,
  "scoring.correct": 1, "scoring.amend.request": 1, "scoring.amend.approve": 1,
  // The log and a child's name in a photo, not a medical or disciplinary
  // record (SCRBRD-120 §4.1). The photos' own protection is the capability's
  // narrow holders, the per-read access log and the thirty-day purge.
  "scoring.import.read": 1, "scoring.import.write": 1, "scoring.import.confirm": 1,
  "officiating.assign": 1, "officiating.report": 1, "officiating.registry.manage": 1,

  // ── Health — the three tiers named in the capabilities' own comment ──
  "medical.status.read": 2, "medical.nature.read": 3,
  // The clinical record: diagnosis and who is treating them. POPIA-sensitive
  // health information with no safe fallback tier below it.
  "medical.details.read": 4,
  "medical.write": 3,

  // ── A minor's identity, split three ways ──
  "player.roster.read": 0,
  "player.age.read": 2,
  "player.biometric.read": 3,
  // "The single most dangerous field about a child in the schema" — the
  // capability's own words. Durable, unique, fraud-usable for life.
  "player.identity.read": 4,

  "guardian.link.manage": 2,
  "guardian.signin.confirm": 1,
  "boarding.house.manage": 2,
  // The reason is a safeguarding matter: candid, and about a child's home.
  "player.public.withhold": 3,

  "player.access.request": 1, "player.access.grant": 1,

  // ── Conduct ──
  "discipline.read": 3, "discipline.write": 3,
  // The same record, narrower in reach, not in kind.
  "discipline.side.read": 3,

  // ── Safeguarding ──
  // A concern has no safe tier beneath it: the account, who it is about and
  // who raised it are all it is. A suspension names an adult and says a DSO
  // acted on him. A signature on a fixture or a trip names no child.
  "safeguarding.concern.read": 4, "safeguarding.concern.manage": 4,
  "safeguarding.suspend": 3, "safeguarding.authorise": 1,

  // ── Operations ──
  "transport.read": 1, "transport.manage": 1, "transport.drive": 1,
  // SCRBRD-124 (db/70): arranging reaches other children's names on the day
  // and adults' numbers, and overseeing reaches the exceptions by name — both
  // Restricted Personal. Receiving is the coach's head count; the policy is
  // the school's own text.
  "transport.lift.arrange": 2, "transport.lift.oversee": 2,
  "transport.lift.receive": 1, "transport.lift.policy": 1,
  // A family's numbers, as player.emergency.read is; narrower in reach, not in kind.
  "transport.manifest.read": 2,
  "facility.read": 0, "facility.manage": 1,

  // ── Money ──
  "invoice.read": 2, "invoice.manage": 2,
  // A sponsor's name and logo are meant to be seen — the capability's own comment.
  "sponsorship.read": 0, "sponsorship.manage": 1, "sponsorship.exclusivity.waive": 1,
  "sponsorship.finance.read": 1,

  // ── Competition ──
  "competition.read": 0, "competition.manage": 1,
  // A league's rules: no person's data in them (design §7.3).
  "competition.conditions.manage": 1,
  // A conduct record about a named child, as discipline.read is.
  "competition.discipline.read": 3,
  // A result names sides, never a boy (db/114); a dispute's note is the
  // sensitive part, and it is read through its function alone.
  "result.confirm": 1,

  // ── Publishing ──
  "news.read": 0, "news.team.read": 0, "news.publish.team": 1, "news.publish.school": 1,
  "news.publish.competition": 1, "broadcast.publish": 1,

  // ── Analysis ──
  "analytics.read": 1,
  // Bounded to cricket columns and aggregates, never a person — the
  // capability's own comment.
  "opposition.read": 1,
  // A specific child's talent evaluation, watched externally.
  "scouting.read": 2, "scouting.write": 2,
  // A named child's cricket record, read from outside his school on his
  // family's word, every read logged: the passport's own tier.
  "passport.union.read": 2,

  // ── Platform ──
  "platform.health.read": 1, "platform.tenant.manage": 1,
  "scouting.accredit": 1,
  "platform.support.impersonate": 3,
  "platform.feature.manage": 1, "platform.reward.manage": 1,
  // SCRBRD-130 R2: a published table and its provenance; no person in it.
  "platform.reference.manage": 1,
  "school.feature.manage": 1,
});

/**
 * Capabilities classified level 2 (Restricted Personal) or higher — derived,
 * not hand-listed, so a capability cannot be sensitive in one file and not
 * the other. Widened by SCRBRD-030 from a hand-picked nine to everything the
 * ordered scale actually places there: `player.age.read`,
 * `medical.status.read`, `guardian.link.manage`, `clearance.read/manage`,
 * `invoice.read/manage`, `scouting.read/write` and `availability.*` are new
 * members, not omissions corrected — the scale is wider than the set it
 * replaces on purpose.
 */
export const SENSITIVE = Object.freeze(ALL_CAPABILITIES.filter((c) => LEVEL[c] >= 2));

/**
 * The second sign-in step (db/209): the capabilities staff pass a passkey for
 * before one opens anything. Off until the owner turns it on, school by school.
 *
 * Derived, as SENSITIVE is: everything at level 3 or more, and four acts that
 * decide who may reach a record at all. role_capability.second_step carries it
 * in the database, where a capability nobody classified counts as asked.
 */
export const SECOND_STEP = Object.freeze(ALL_CAPABILITIES.filter((c) => LEVEL[c] >= 3
  || ["user.role.assign", "user.invite", "guardian.link.manage", "guardian.signin.confirm"].includes(c)));

/**
 * The guarded capabilities that are acts rather than records: a printed code
 * opens none of them, only the passkey does. second_step_open() (db/209, and
 * db/215 for letting a parent in) names the same seven. An eighth act has no
 * capability of its own: a code reads the mark player.public.withhold guards,
 * and changing it asks for the phone (db/211).
 */
export const SECOND_STEP_ACTS = Object.freeze([
  "user.role.assign", "user.invite", "guardian.signin.confirm", "guardian.link.manage",
  "safeguarding.concern.manage", "safeguarding.suspend", "platform.support.impersonate",
]);

export const isCapability = (/** @type {string} */ c) => Object.hasOwn(CAPABILITIES, c);
