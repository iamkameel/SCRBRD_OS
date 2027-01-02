#!/usr/bin/env node
/**
 * The API walks, each against a freshly seeded database.
 *
 * This replaces a single 1,400-character `smoke:api` line in package.json that
 * repeated `migrate --reset --seed && node tools/smoke-X.mjs` sixteen times.
 * Nobody could read it, and the predictable thing happened: smoke-squad.mjs
 * was written, passed, committed — and never added, so the walk proving that a
 * fifteen-year-old cannot be named for a U13 fixture had never once run in a
 * verify. A check that exists and never runs is the shape of failure this
 * whole feature was written to close, and it had reappeared in the tooling.
 *
 * So the list is a list, and UNLISTED() below fails the run if a smoke walk
 * exists on disk that neither this file nor `smoke` in package.json names. You
 * cannot quietly add a walk that nobody runs any more.
 *
 *   node tools/run-smoke-api.mjs            all of them
 *   node tools/run-smoke-api.mjs toss squad  just these
 *   node tools/run-smoke-api.mjs --browser --shard 2/4
 *                                           the second of four fixed slices of
 *                                           the set (CI runs one job per slice)
 *   node tools/run-smoke-api.mjs --browser --shard 2/4 --list
 *                                           print that slice, run nothing: no
 *                                           database needed
 *   node tools/run-smoke-api.mjs --shard 3/4
 *                                           the API set is sliced the same way
 *   node tools/run-smoke-api.mjs --shard 3/4 --no-rls-verify
 *                                           skip the live RLS verifier
 *                                           preamble. CI only, where the
 *                                           "RLS verifier" job runs it once,
 *                                           side by side with every shard
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

// Every walk here gets a reset first: they assert against seeded rows and a
// previous walk's writes would make them pass or fail for the wrong reason.
const WALKS = [
  "read", "sync", "handover", "handover-crash", "fold",
  // Pilot Match phase 2 (db/151): the write path, the grant, the one not-found.
  "pilot-sync",
  // A handover verifies against THIS innings, penalty runs included (SCRBRD-088, db/45).
  "handover-innings",
  "assess", "access", "eligibility", "roster", "audit", "guardian",
  // Pilot item 7: "who read my child's record", the office's five-minute answer.
  "who-read",
  // A list's match cards in one read (demo, 4 Dec 2026): the key's read on each fixture school's record (review B1).
  "match-cards",
  "rating", "notes", "amend", "login",
  // GA-I26a (db/104, db/105): a score keeps its assessor and is withdrawn, the
  // coaching point on the note tier, the target, the side's plan and register
  // (never `injured`), "since the last look", and the export refusals.
  "assessment-history",
  // The database connection encrypted and its certificate checked: a pool, both
  // LISTEN connections and the server against four fronts to the local Postgres.
  "db-tls",
  // The owner's key, minted from outside the platform, and redeemed.
  "bootstrap",
  // The way out of quarantine: who may open it, and what a released ball is.
  "quarantine",
  // Corrections everywhere (GA-I36 N1, N2): who may list a correction, and
  // an approval or a release reaching the public log on its next read.
  "corrections",
  // A retry writes once: the Idempotency-Key layer over every write route.
  "idempotency",
  // The managed-host reset drops only what db/ creates (GA-I02): somebody
  // else's table, view, function, enum and sequence survive it, in a
  // scratch database of the walk's own, and through the rebuild bundle too.
  "reset-objects",
  // What a scoring command may be, decided by the server at commit: one key
  // one event (db/36), last-in-first-out undo, and the Laws.
  "laws",
  // The owner's own way back in, off by default, gated on its own secret.
  "owner-recovery",
  // Pre-match: who can play, naming the side, calling the toss, and the
  // conditions both sides play in.
  "availability", "squad", "toss", "conditions", "ground-log", "ground-strips",
  // A parent who hasn't answered (PARENT_UNANSWERED step 2, db/201): the 72-
  // and 24-hour reminders to verified, agreed guardians and never the boy, an
  // answer stopping them, a move re-arming them, a fixture called off sending
  // none; the notice when the boy or the coach answers, and "Change it".
  "availability-remind",
  // A competition's playing conditions (SCRBRD-114, db/61): versions,
  // citations, the fixture's competition, the document fixed on the first
  // event (live and on the pad's credential), the handover's hash.
  "playing-conditions",
  // ── SCRBRD-114 phase 3a (db/69): match results and the league table ──
  // Two matches scored on the real write path, the result in words, the
  // table computed under the league's figures, a walkover, adjustments, a
  // re-fix, an amendment that flips a result, and the signed-out reads.
  "results",
  // ── end SCRBRD-114 phase 3a ──
  // ── OFFICIAL_RESULT S1 (db/114): when a result becomes official — the
  // organiser confirms a league result, a correction pending blocks it, the
  // public page says it at once (and a second process within the TTL), a
  // dispute and its clearing, a reopening by amendment and a re-confirmation,
  // a withdrawal, and a friendly's confirmer who was a hand on its log. ──
  "official",
  // ── db/130: finishing the match — scoring.finalise at the home side; the
  // signed out, a parent, the office and the away coach refused; an undecided
  // match refused; the scorer finishes; a second call a no-op; after it the
  // result is provisional and the pen cannot be claimed. ──
  "finalise",
  // ── SCRBRD-114 phase 3b (db/71): the super over ──
  // A cup tie and a friendly's, scored on the real write path; the cup tie
  // waits for its super over; the Laws and the document at the door; the
  // pair scored; the result, the live score, careers and the bowler's day;
  // completion once settled; the signed-out log and header.
  "superover",
  // ── The Laws audit (28 Oct 2026, F2): a Two-Day scored live ──
  // All four innings on the real write path: the third is not match_decided,
  // the fourth chases, the result by wickets; a follow-on innings win
  // refuses a fourth innings.
  "two-day",
  // 24 Dec 2026 (db/218): the umpire's over (Law 17.5) and a side that isn't
  // eleven (Law 13.4) on the real write path, the fold and SQL held to one
  // answer on one whole match and six random ones; the door's refusals.
  "umpires-over",
  "older-ball",   // db/224: an older ball put right, in its own place
  // ── SCRBRD-114 phase 3c (db/72): knockout progression ──
  // A cup drawn by the planner and published; the semi-finals played; the
  // final made from their winners with a row for each side; a correction
  // re-resolves the unplayed final and flags the played one; the organiser
  // clears the flag with a note.
  "progression",
  // ── SCRBRD-130 R1/R3 (db/73, db/74): rain on the real write path — the
  // server refusing play while stopped, a revision behind the balls, a par
  // without a target; a chase decided on the umpires' par; venue par at a
  // ground and at a point in a live innings. ──
  "rain",
  // The scorebook importer (SCRBRD-120, db/63): photos stripped and read on
  // the log, a card ticked and checked, two people, the commit's Laws and
  // seal, the match complete, the amendment path, the purge.
  "scorebook",
  // The fixture planner, phase 2 (SCRBRD-123, db/67): the ground owner's
  // windows and closures, blackouts, a draft computed on the server from the
  // database, a lock kept by regenerating, and publishing through the
  // fixture route — twice, making each match once.
  "planner",
  // Making a league (SCRBRD-123, db/67 §8a–8c): created by the league, four
  // teams invited and answered by their schools, conditions from the
  // platform's defaults and published, and the planner over the three that
  // accepted.
  "competition",
  // Getting the side there: three capabilities that had nothing to act on.
  "transport",
  // The dashboard's figures, and the scope they are counted over.
  "summary",
  // An innings in three parts, and the scope the parts inherit.
  "phases",
  // The scouting consent primitive: accreditation, consent, evidence.
  "scouting",
  // The scorecard a viewer opens from Match Centre: the real replay, not a
  // seeded reconstruction of the final score.
  "scorecard",
  // Appointing the officials: officiating.assign, which had nothing to act on.
  "officials",
  // A duty and the authority it rests on: the office links, suspends and
  // lifts, each with a reason; withdrawing the duty revokes it (SCRBRD-034).
  "duties",
  // The head-to-head against a rival, derived from the fixtures rather than
  // stored beside them.
  "derby",
  // Batter against bowler, and how much of the log a matchup can speak for.
  "matchups",
  // The coach's cockpit over HTTP (SCRBRD-136/137 phase B §5, §1.7): the
  // directive beside a spell only to player.workload.read for that boy, a
  // voided ball off the wheel, the team manager's empty workload, and a
  // boy's overs today across two matches (bowler_day, db/94) by reader.
  "cockpit",
  // DRS, and the platform switch that holds it off until there is
  // ball-tracking to feed it.
  "drs",
  // The public overlay, and the names that do not go on it.
  "broadcast",
  // Stats-Magic's own context: real career figures from /read/career, and no
  // child's name in the request that would have gone to the model provider.
  "statsmagic",
  // Sponsorship: which brands may be on a child's scoreboard, and what stays
  // between the school and the sponsor.
  "commercial",
  // Module access: three levels, one direction each, and the assertion that
  // switching everything on grants nobody a single row.
  "modules",
  // The two ways an authorization model dies: nobody appoints themselves
  // upward, and nobody gets locked out.
  "escalation",
  // Getting four hundred boys in, and the data back out.
  "csv",
  // The intersection three people own: the family's answer, the physio's
  // restriction and the coach's XI, which nothing joined until now.
  "readiness",
  // The notification system's missing half: publishing a notice, and getting
  // it onto a phone without re-deciding who may have it.
  "push",
  "email",
  // NOTIFICATIONS S4 (db/120): push switched off for a kind, or a kind about
  // one child, by its owner alone; locked kinds refused; nothing hidden.
  "notification-prefs",
  // The coach's unsent plan (db/110, Kameel 15 Oct): a draft changed and
  // deleted by its author alone; a plan out with the side kept and not
  // changed; a withdrawn one changed and sent again, never deleted.
  "plan-drafts",
  // The rewards algorithm's coefficients, and the fact that nobody can read
  // them — including the people whose boys the figure is about.
  "rewards",
  // School sport rather than cricket: a sport is a dimension, most of the
  // product turns out to be sport-agnostic, and cricket's machinery is
  // cricket's.
  "sport",
  // One fixture, two schools — and a route to arrange one, which the product
  // had never had.
  "fixture",
  // Moving a boy between sides WITH A DATE, and reading a side as it stood on
  // one. The history table itself is smoke-membership's.
  "moves",
  // Who to ring when something happens to a child, and whether the bus is
  // insured to carry him.
  "contacts",
  "clearance",
  "workload",
  // SCRBRD-110 phase 1 (db/60): the nets band and the health consent, over HTTP.
  "load",
  // GA-I19 slice A (db/111): the physio records and reviews an injury, her
  // worklist, each reader's tier, the refusals in words, and SG-12.
  "injury",
  // Hurt, off the field (db/226): the coach's word, who reads it, his parents, and how it ends.
  "hurt",
  // What SCRBRD asks by itself (db/238): on the server's own clock, each reader's list, and the numbers on file locked.
  "asks",
  // SCRBRD-110 phase 0 (db/62): the guardian link past eighteen — open while
  // he is at school, ended when he leaves — and option C for the public name.
  "link18",
  "recognition",
  // RECOGNITION R5 (db/141): personal bests, who reads them, which matches count.
  "bests",
  // RECOGNITION R9 (db/143): record boards, who reads them, which matches count, the notice.
  "records",
  // RECOGNITION R8 (db/146): Colours — the side's coach nominates with a
  // rationale the side's list passes, the staff and deciders read it, the
  // principal decides, a guardian who directs sport decides neither way, and
  // the office's ordinary route answers the nomination.
  "colours",
  "season",
  // GA-I23 slice 2, B1: the season trend's two reads. A boy's innings by
  // innings to himself, his family on a live link and his side's staff, no
  // team-mate (the captain included), no other school, no public; a side's
  // completed matches, team-level; the sums and a voided ball.
  "trend",
  "requests",
  "enrol",
  // The pilot's load (PILOT_LOAD.md gaps 3 and 4): parents in bulk, each row
  // enrol_person() under the office's own identity; and a ground made by
  // route rather than by SQL on the owner's key.
  "guardian-import",
  "grounds",
  // Ending a role (SCRBRD-132 C1, db/77): the other half of enrolling —
  // ended with a reason, holding nothing on the next request, on the record,
  // told without the reason; the guardian link's rules and nobody's last key.
  "end-role",
  // Disabling and enabling an account (account lifecycle slice 1, db/85 and
  // db/81, no migration): the `accounts` read with disabled ones on it and
  // its log; the coach's token dead on its next request and every role kept;
  // enabled, he signs in again; the principal and the DSO refused; nobody
  // acts on their own account.
  "accounts",
  // The second sign-in step on the wire (db/209): every GET route as every role
  // it is asked of, with the step off, not passed and passed, against the list of
  // what it keeps shut (tools/second-step-covered.json).
  "second-step",
  // Its keys over the wire (db/212, auth/second-step-api.mjs), signed as a phone signs:
  // set up, confirmed by digits, passed, locked, printed codes, lost, the owner's secret
  // once, wrong tries counted across requests, and the step turned on.
  "second-step-keys",
  // Two boys of one name (db/223): the import, the rename, the reads, the notices and a match,
  // each keeping the two apart; each boy's runs on his own record, each parent her own son's.
  "names-apart",
  // Staying signed in (db/220, auth/stay.mjs): a phone's own key over the wire, and what ends it.
  "stay",
  // A child's links, and the reason for an ending (account lifecycle slice 3,
  // db/109): the office's child_links read and who reads nothing; the revoke
  // route's refusals; a revocation with its kind and reason, the parent's
  // no-name notice, his name off public pages; the last verified link kept.
  "family-links",
  // The audit log, read (SCRBRD-132 B2, db/79): under audit.read, one school
  // at a time, a child in initials, never a safeguarding row or a reason,
  // and every read of it on the record. (smoke-audit is access_log's own.)
  "audit-log",
  // Signing in with Google (SCRBRD-140 phase 1, db/81): the exchange and its
  // refusals, an account with no school reading nothing, a request granted
  // and seen on the next read, a claim the office confirms, the code path,
  // a second Google account, revocation, and the rate limits — against the
  // walk's own signing key, which a production server refuses to start with.
  "signup",
  // The school staff register (SCRBRD-140 phase 2, db/92) and the request
  // cooldown (db/93): check then import, a Google account's claim granted
  // with no role chosen, ended and claimed again, a departed uploader's row
  // granting nothing, the register the office's alone, and a declined parent
  // claim telling the DSO and pausing the asker until the DSO lifts it.
  "staff-register",
  // The family list (SCRBRD-140 Migration C, db/174): the office's check and
  // upload, a parent linked at once on her verified address and his date of
  // birth, a wrong date answered as no match and marked for the office, the
  // switch off linking nothing, a departed uploader's row linking nobody.
  "family-register",
  // Team invite links (db/196): make, the signed-out read, the coach's tap, the flood.
  "invite",
  "kit",
  "passport",
  "web",
  "roster-add",
  // Where a boy has played: derived from team_code writes, forgeable by
  // nobody, and the end of a promotion overwriting a season.
  "membership",
  // Reading the other side ahead of a fixture: the one deliberate crossing of
  // the tenant line, bounded by a fixture, a window and a column list.
  "opposition",
  // The officials register: a panel that belongs to no school, read
  // through official_panel() so a name is public and a person is not
  // (db/107 closed the table itself to all but its keeper).
  "register",
  // db/108 and tools/sql/fix-player-without-team.sql, pasted in the order
  // DEPLOYING.md gives, on a database holding a team-less pupil role.
  "player-team",
  // db/112 over HTTP: the office moves a pupil and his `player` role follows
  // him (ended on the old side, made on the new, never on no side); he reads
  // his new side's fixtures, nets, plan and balls and none of his old side's,
  // bar the one match he plays up into, every ball of it; his mother agrees.
  "player-move",
  // The gaps db/10 and db/11 could only warn about, and the one write route
  // that closes the first of them.
  "dob-gaps",
  "support",
  // The disciplinary record: two capabilities that were in six role bundles
  // and gated nothing, and the only policy in the schema whose fixture anchor
  // is allowed to be NULL.
  "discipline",
  // Safeguarding, phase 1 (db/57): anybody raises a concern and keeps only a
  // reference; the DSO, and nobody else, reads it — and the log says so to
  // nobody else either.
  "safeguarding",
  // The officer stops an adult (db/251): the scorer mid-match, the coach, the driver and a teacher with a child there, each
  // on the phone already signed in; what everybody else sees of it, which is nothing; and everything back when it is lifted.
  "dso-stop",
  // How a boy is out, and how a bowler takes wickets, by method rather than
  // as a single count.
  "dismissals",
  // A wicket the free hit saved: the fold and every SQL reader agree, over
  // generated logs (db/42).
  "free-hit",
  // Every batting and bowling figure SQL keeps is the fold's — who is out at
  // either end, the opposition's figures, a ball with no type, a wicket with
  // no method — and the doors that refuse the last two (db/43).
  "fold-figures",
  "commit",
  // The pad's resume credential (SCRBRD-078 option B, db/50): issued on a
  // claim, good for five routes on one match, refused on every other route,
  // and ended by every path that ends it. SCRBRD-087 with an ordinary token.
  "pad-resume",
  // The API refuses to start on a database missing a migration it was built
  // against, and starts on one that is ahead of it (SCRBRD-066).
  "schema-guard",
  // The API refuses to start as the owner, a superuser or a BYPASSRLS role,
  // starts as scrbrd_app, and /api/health names the commit it was built from
  // (gap analysis I14–I16, claims 12 and 14).
  "owner-refusal",
  "public",
  // A child's name on the public pages over HTTP (SCRBRD-083 C1–C5, PILOT_LOAD
  // gap 5): a guardian's consent for his own child and no other, the office's
  // "no" on the family's word, the never-public mark over a consent, names
  // off per age group — each on the public log's very next request.
  "public-name",
  // Public by terms slice 3 (db/155): the naming decision with the
  // per-surface switch on, over the database's own facts: live or card by
  // status, a yes through a revoked link names nobody, and on names nobody
  // off does not.
  "public-surfaces",
  // Parent lift clubs, phase 1 (SCRBRD-124, db/70): the school's two keys, a
  // driver's declaration, a round trip made as one act, consent per boy per
  // lift by version, the fixture moving under it, names and numbers through
  // the logged doors only, and a family's "no" never switched off.
  "lifts",
  // The match-day queue (GA-I09–I11 slice A1): the reads its rows are derived
  // from answer the director, the office, the principal, a coach of two sides,
  // and nobody who is not a reader; the lift exceptions are logged once for
  // each call the office makes.
  "queue",
  // The parent's action list, A1 (GA-I20): every read it makes, per child and
  // per reader — the version and time of her own terms, a count of numbers
  // that is never a contact (N2), the public-name answer's version and time
  // (N5), the requests on the lifts she drives as counts with no name (N3),
  // two children at two schools kept apart, a pending request and an ended
  // link that read no child.
  "family-todo",
  // db/232: the command that seals the numbers on file and rotates their keys
  // (tools/identity-numbers.mjs), run as the lead runs it with keys made then.
  "identity-keys",
  // Two records of one boy (db/236): every refusal over HTTP, and the one way through.
  "record-joins",
];

// Walks that drive a real browser AND need a database. They need two things
// the API walks do not — a built client in apps/web/dist and a Chromium — so
// they run under `--browser` rather than in the default set. Splitting them
// out is not tidiness: CI's first run put them in the API job, which had
// neither, and both jobs failed on a missing dist/index.html.
// browser-held provokes a refusal on the pad and resolves it (SCRBRD-070):
// discard, the cascade, record again, and the handover warning.
// browser-pad-laws asks the pad the 2026-09-24 questions (SCRBRD-081, 080,
// 068, 069) and holds the board to the server's fold of what it wrote.
// browser-innings-end scores an innings to its end, which nothing else does:
// browser-sync taps four deliveries of twenty overs, so the review gate between
// the last ball and a closed innings was never exercised end to end.
// The role tour takes an hour and a half, so it is cut into parts of about 400 s.
const ROLE_TOUR = Array.from({ length: 14 }, (_, i) => `browser-role-tour:${i + 1}/14`);
const BROWSER_WALKS = ["browser-sync", "browser-read", "browser-deck", "browser-dossier", "browser-handover", "browser-handover-offline", "browser-innings-end", "browser-quarantine", "browser-drs", "browser-dismissals", "browser-discipline", "browser-support", "browser-seasons", "browser-rulebook", "browser-duties", "browser-fixture-create", "browser-put-right", "browser-match-officials", "browser-held", "browser-toss", "browser-offline-undo", "browser-dayof",
  // SCRBRD-082 / SCRBRD-084: the Post-Match Report and the Season Awards tab.
  "browser-report", "browser-awards", "browser-grounds",
  // The groundsman's word (GROUND_STAFF.md slice 1, db/221): said on his phone, read by everybody, decided by the director.
  "browser-word",
  // The ground staff's log (GROUND_STAFF.md slice 2, db/231): ten things with no signal, undone, corrected, read by the director by name.
  "browser-ground-log",
  // The strips of the square (GROUND_STAFF.md slice 3, db/234): added, chosen, an over counted on one, put right, retired.
  "browser-ground-strips",
  // Work on one strip, and his own routine (GROUND_STAFF.md slice 4, db/247): offered, taken, done in one tap, stopped by the pump, read by the director.
  "browser-ground-routine",
  // Every role's Saturday on a phone: sixteen people, one fixture, each job done from the first screen and proved by its outcome.
  "browser-saturday",
  // The thin roles' other jobs that day (the assistant coach, the pupil, the scorer, the office, the director, the principal,
  // the DSO, the physio): a boy hurt, a wrong innings put right, a late change of time that everybody reads.
  "browser-saturday-more",
  // A Saturday on a bad signal (27 Dec 2026): 412 x 682, three taps a ball, no signal mid-ball, a reload, a wicket, the
  // phone's Back, the standby taking over, a server that hangs, drops and loses its answers, to the umpire's word.
  "browser-saturday-signal",
  // A first screen that leads somewhere, for the people whose work is not a side's: the media officer, the league's
  // organiser, the sponsorship lead, a union's selector, somebody shown one boy, the physio.
  "browser-first-screen",
  // What a coach needs on the day (db/225): a correction asked for, his friendly called off, whom to ring.
  "browser-coach-day",
  // Hurt, off the field (db/226): kept with no signal and sent, the manager, his mother, the physio, the director.
  "browser-hurt",
  // The assistant coach's strips and his word, and "retired hurt" told at once: one tap, undone, said (db/235).
  "browser-hurt-told",
  // A first-aider for one match (db/239): the officer's page, the keeper's part, his own screen with and without signal, the end of his hours.
  "browser-first-aid",
  // Who stands where on a match day (db/254): a pupil with the bag, the adult beside him, and who looks after the side while its coach umpires.
  "browser-matchday-people",
  // The same on a phone at 390: the parent, the office, the physio, the director and the owner.
  "browser-asks",
  // A school asked for becomes a school (db/241): the owner adds it, its first office person signs in with the code.
  "browser-new-school",
  // The owner's own phone, from the button that was refused to the thing done, in one sitting (views/phoneFirst.jsx).
  "browser-own-phone",
  // The officer stops an adult (db/251), on the phones it happens on: hers, the scorer's mid-match, the coach's with names
  // open, a mother's who works there, and the school's, which finds somebody else without being told why.
  "browser-dso-stop",
  // The school's own sides (db/242): added several at once, a coach named, an empty side picked, one retired and brought back.
  "browser-sides",
  // The age rule (db/240): the office moves a boy over his side's group, the coach is refused one in words, the pad says nothing.
  "browser-ages",
  // Team invite links (INVITE_LINKS.md): the share screen, the join page, the coach's confirm, the office's decline.
  "browser-invite",
  // The boys' poster (db/249): the wall, his request and his thanks, his parent's phone, that evening, and the switch off.
  "browser-boys-poster",
  // A boy with no email (db/264): his mother's phone and his own, from her Family page to his, the PIN and its lock, and the phone removed.
  "browser-boys-phone",
  // A boy with no email, later (db/267): two brothers on one phone, each his own page with his own PIN.
  "browser-boys-later",
  "browser-parent-home",
  // A parent who hasn't answered (db/201): the pushed reminder's address opens its notice, one tap answers it, at
  // 390; "Change it" on the coach's answer at 1366 in dark; an answered reminder's address said in one sentence.
  "browser-availability-remind",
  // Alerts on a phone (NOTIFICATIONS.md S3, part B): switched on, registered again on every open, the bar, the tap to
  // the notice, nothing over the pad, the pad reopening with no signal, a sign-out that ends them, and each reason
  // they cannot be on. Firebase is stubbed at the network's edge; the push is given to the real worker.
  "browser-push",
  // Stitch slice 34: the Newsfeed's masthead and its filters (All, My school, My team), each showing only the
  // reader's own posts, for a coach, a pupil, a parent and a director; publishing and the deep link unchanged;
  // no button for a reader who may not post; and signed out, the home page's news naming no pupil. 390 and 1366, both themes.
  "browser-news",
  // RECOGNITION R6 (db/142): Player of the Match on the staff sheet — the
  // suggestions with their figures, none chosen; a guardian's own boy cannot
  // be chosen; the confirm sheet's words; the side told, nobody alone; a
  // withdrawal after a correction naming nobody; 12px, 44px, 56px at 390.
  "browser-potm",
  // RECOGNITION R8 (db/146): Colours — the coach nominates on his Squad page
  // from his own side's boys, a refused word named before he can send; a
  // director who is the boy's guardian is offered no button; the principal
  // awards through one confirm sheet (56px) and records no award; 12px and
  // 44px at 390.
  "browser-colours",
  // Redesign step 3c / SCRBRD-098: the Match Centre's six tabs, the
  // scorecard's layout and the shared commentary, on a real scored match.
  "browser-matchcentre",
  // GA-I36: a correction approved from the sheet reaches two watchers on their next poll.
  "browser-corrections",
  // The match-day audit's B1, P4, P5 (db/126): the heartbeat keeps the lease,
  // another phone's lapsed lease is a confirmed take-over with the server's
  // last ball shown, and the first phone's balls reach the lead.
  "browser-takeover",
  // TWO_PHONES slice 1 (db/135): two phones score the same overs; the second
  // phone's balls are set aside, never merged, both scorers are told in a
  // sheet, and the notices name the fixture by its sides alone.
  "browser-two-phones",
  // TWO_PHONES slice 2 (db/136): a second phone's account of an over the pen
  // also scored, set aside; the director who scored is refused; the server
  // refuses releasing a ball the pen has; the principal, who kept neither
  // book, closes the five that agree in one tap, decides the one that differs
  // as "pen stands" (totals unchanged), and releases the one the pen missed.
  "browser-second-account",
  // SECOND_SCORER (db/183): the check book from two browsers, two schools —
  // the away scorer keeps it from the match page, the lines at each over's
  // end, the confer card, settled, carried to the umpires and settled at a
  // wicket, offline and caught up, and the appointed umpire (also a coach)
  // decides what is left; the record is the pen's alone.
  "browser-check-book",
  // SCORER_MISSING (db/195; Kameel, 11 Dec 2026): one scorer from the start to
  // the result with the Scorers line, a late second scorer from the next over,
  // no scorer then a stand-in (no live score on the public page and the
  // family's), the away pen, and the floors at 390 and 1366.
  "browser-scorer-missing",
  // SCRBRD-133 G1: the ground display, signed out, at 1920×1080, 1024×768
  // and 390×844 — names only under the rule (and a withdrawal reaching an
  // open display), no token, the 12px floor, the 404, the rotation's skip and
  // its resume after a wicket, the holds, the sleep, Daylight, nothing pressed.
  "browser-display",
  // TV_GRAPHICS §7 (27 Dec 2026): somebody watching on a phone, at 390 and
  // 360, from signing in: a wicket arrives (the score at once, his card, he
  // greyed in his place), the next batter takes that place, a new bowler's
  // card, and the smart line answers a four without repeating the board.
  "browser-tv-graphics",
  // SCRBRD-124 phase 1 (db/70): the principal's lift policy, a parent's
  // declaration, a round trip offered, a seat asked for and accepted, the
  // office's counts, and no lifts block where the module is not live.
  "browser-lifts",
  // Redesign slice 20: Squad, answers first, at 390 and 1366: the lead in the
  // first screen, "Chase n" the queue's number, the boys grouped, an injured
  // boy's status line, offline, "Pick the side", and the floors.
  "browser-squad-lead",
  // Wave A of the prototype clean-up (1 October 2026): the kit register
  // alone on Logistics, no dead injury controls, the Skills axis, school
  // search from the platform's list, Profiles' school name from the read,
  // Squad's Set Availability and Edit Profile, and a still pitch drawing.
  "browser-cleanup",
  // Search that finds the right thing (Kameel, 17 Dec 2026): each result opens
  // the boy, the fixture itself; surname first, accents, Enter and the arrow
  // keys; Show all; and the reads' scope unchanged (a Westville coach finds no
  // Hilton boy, a guardian her own child only, a spectator nobody).
  "browser-search",
  // SCRBRD-068/069/080/081: the pad's four new Laws questions.
  "browser-pad-laws",
  // db/87 (Law 22.9, 21.17): a run out off a no-ball and a stumping off a
  // wide through the pad; the board, the server's fold, match_live_score,
  // the scorecard, the career read and the public page say the same score.
  "browser-wicket-on-extra",
  // 11 Nov 2026 (Kameel, on his phone): a tap on the Area step's field opened
  // the wicket sheet or recorded runs, through the same tap's click landing on
  // the Outcome key drawn where the field was. Touch-emulated on nine phones:
  // every point of the field places the ball and records nothing.
  "browser-field-tap",
  // Recognition R2: the pad's moments are the facts' (deriveFacts): every
  // milestone a ball earns (a fifty and the side's 50 on one six), a run out
  // breaking a hat-trick, a wicket ball's ALL OUT queued behind it; every
  // ball stored as tapped.
  "browser-pad-moments",
  // A first-time scorer's whole match, by taps, from signing in to a confirmed
  // result: the umpire's five and seven-ball overs, one short, a double tap,
  // a side of ten, "No more batters", a chase cut by rain and won off a wide;
  // the pad, SQL, the Match Centre and the public page agree after each.
  "browser-whole-match",
  // Two boys of one name, on a phone (db/223): the office adds the second, the coach picks both, both bat and one bowls on
  // the pad, each parent sees her own son, and a scorebook asks which.
  "browser-names-apart",
  // SCRBRD-078/075/079: a scorer's day with poor signal — the pad loads and
  // reloads with none, says "sign in to send", retries its claim, sends the
  // toss first, matches the server id for id, and clears its outbox at the end.
  "browser-offline-day",
  // SCRBRD-078 option B: a reloaded pad re-attaches with its resume
  // credential and sends by itself, nobody signed in; force-released, it
  // stops in words; signed in again, it goes on.
  "browser-pad-resume",
  // CRI-0.4: the signal drops after ball 2 of an over; six deliveries (a
  // wide, a wicket, the over's end) are held and counted on the pill, then
  // drain by themselves: none lost, none twice, the board, the server's fold
  // and match_live_score agree. Again across a reload with no signal.
  "browser-sync-drop",
  // GA-I13: the scorer's home — appointed first, a fixture another device
  // holds, a match resumed after a reload with its unsent events counted,
  // the empty state, and a coach kept on the day sheet.
  "browser-scorer-home",
  // Balls send themselves: keyed with no signal, the pad closed, sent from
  // Today when it returns; two matches, a moved pen, a signed-out phone, two tabs.
  "browser-self-send",
  // The pad opens 30 minutes before the match (db/253): the words, the button by itself, no signal, and a fast phone clock.
  "browser-pad-opens",
  // Kameel's Today and Matches of 17 Dec: Start scoring opens the fixture, Needs an outcome, To confirm, one of
  // each on Today, Unfinished on this phone with a Discard that asks, the DSO card's links; demo and signed in.
  "browser-scorer-today",
  // SCRBRD-094 item 1: the pad's penalty runs sheet — five to either side,
  // a short run, a credit the next innings opens on, a target raised
  // mid-chase, a refusal said in place — held to the API's live score.
  "browser-penalty",
  // ── SCRBRD-130 R1 (db/73): rain on the pad — play stopped and the keys
  // off, resumed at fewer overs, the first innings cut short and the
  // umpires' figures for the chase, the chase cut short with their par and
  // the server's result decided on it. ──
  "browser-rain",
  // The pad on a fixture called off in the database: the claim tells it the
  // match is closed, so the keys are off, Undo is gone, the closed words are
  // said and there is one way out (padClosed.jsx, 27 Nov 2026).
  "browser-pad-closed",
  // SCRBRD-094 item 2: a bowler suspended mid-over — the reason in words,
  // the replacement only from the bowlers the Laws take, the suspended man
  // and the replacement refused after, split-over figures on the scorecard,
  // the API and SQL, a reload, and the umpires' report.
  "browser-suspension",
  // SCRBRD-113: the Laws' 4th Edition on a fixture dated 3 October 2026 —
  // the bouncer over head height, how long each suspension is for, the
  // fielding captain's choice of striker after short running and an
  // obstructed catch, and a delivery that does not count in the over.
  "browser-laws4",
  // SCRBRD-100 "Left, on the pad": dot and 1 the biggest keys, every extra in
  // two taps stored as the event it always was, undo in words, the likely
  // bowler and the next batter first, a refusal's likely cause, the haptic
  // tick — held to the API's live score at 390 × 844.
  "browser-padfeel",
  // SCRBRD-043: the talking pad — nothing said until the switch is on; an
  // over with an undo and a wicket, word for word, from the book; a broken or
  // a network voice records the ball in silence; a reload, no signal, a
  // corrected ball and a handover, none of which make it say what is not so.
  "browser-talking-pad",
  // SCRBRD-101: the wagon wheel — a point from the pad's Area step, OFF and
  // LEG by the batter's hand, the hub's event for the same tap, the Match
  // Centre's mixed-hand wheel and a left-hander's sector-era ball re-worded.
  "browser-wagonwheel",
  // SCRBRD-071: a batter retired hurt from the pad's menu, mid-over — not a
  // wicket; the next batter at once, the over finished, the scorecard's
  // "retired hurt", and his return with his line going on — held to the
  // API's live score and SQL's player_innings at 390 × 844.
  "browser-retire",
  // Redesign slice 22 (b): the reshaped sheets write the log main's sheets wrote (tools/golden/pad-sheets.json).
  "browser-sheets-golden",
  // Safeguarding, phase 1 (db/57): a parent raises a concern and keeps a
  // reference; the DSO finds it in her inbox; a coach sees nothing of it.
  "browser-safeguarding",
  // Redesign step 4, phase A: the pupil's app — his Home, his own answer, his
  // passport and his own file; no team-mate's injury, fitness or return date
  // (K3, db/55); 12px and 44px at phone width.
  "browser-pupil",
  // GA-I24-I25 S1: Compare on Analytics — the picker holds only readable
  // players (a coach's side, an analyst's school, never a boy who has left),
  // the thirty-ball floor and the counts, no forbidden field or read, nothing
  // kept; a pupil against one team-mate only; a parent with no Compare.
  "browser-compare",
  // UNION_SELECTOR_FIND S3 (db/125): the union selector's Selection screen —
  // a school or an age group first, only the boys whose families named his
  // union, a row of name, school and side, the open by id, the family's log
  // of both, a stale open said in words, and nothing kept on the device.
  "browser-passport-union",
  // The public pages, phase 1 (db/59): signed out, names by the rule, noindex.
  "browser-public",
  // SCRBRD-083 C1–C5: the parent's switch on her child's file, the office's
  // never-public mark and its reason (never on her screen), the director of
  // sport's names off per age group — each held to the public log; 12px, 44px.
  "browser-public-name",
  // SCRBRD-142 phases 1–2 (db/82): the home page at /, signed out at phone
  // width — no app, no token, no robots meta, Log in to /app, no child's
  // name; the analytics switch starts nothing there; a listed fixture's card
  // with no ground, nofollow, landing on /live/:id.
  "browser-home",
  // What analytics sends about the page (lib/analyticsScrub.js): said yes, a player's, a match's and a team's
  // address and moves inside the app reach Google's hosts (caught and aborted) as /app/players/:id and the like,
  // with no UUID, id or email in any URL or body, and a page_view for each; never said yes, no request at all.
  "browser-analytics-scrub",
  // CRI-0.3: the seed's own fixture, scored live, reached signed out from the
  // home page; every response the browser receives (shells, bundles, every
  // /api/public/ body) scanned for a seeded pupil's name, date of birth,
  // contact or home, a typed name, a mark's reason, health words, coordinates.
  "browser-public-live",
  // CRI-2.4: Low data on the public match page — on by itself with Save-Data
  // and always switched off by the reader, remembered on the device; no chart,
  // no chart chunk, no /par or /shots; the score still updates from ?since=
  // reads at a quarter of the pace; on 3G, never blank and the score in 3 s.
  "browser-public-lowdata",
  // SCRBRD-142 phase 2's switch and Fields → Add ground: the director of sport lists
  // the school and the public list carries (then drops) a published fixture, the
  // panel's line follows; a one-side publisher's switch is disabled with its
  // reason; the office adds a field and a pitch on it, a duplicate is refused in
  // words; a coach has neither; 12px and 44px at 390 wide in Daylight.
  "browser-listing",
  // SCRBRD-110 phase 1 (db/60): the health-monitoring consent on Settings → Me,
  // the eighteen card, and the sign-up row — both themes, 12px and 44px; since
// Q16 (Slice 4) on the child's file under Family and the pupil's own Me.
  "browser-consent",
  // EXPERIENCE_PASS Slice 4: a pupil who scores keeps his four items and sees
  // "Appointed to score"; three balls are a guide, not a figure; two schools,
  // two sections; a waiting parent reads the terms and cannot agree, and the
  // office's answer is one notice (db/161); the DSO card last on both Homes;
  // the live card leads; the eleven on her child's fixture (Q10).
  "browser-slice4",
  // Stitch wave 5, the XP-4 follow-up (STITCH_FULL_MAP Q2: the chip jumps to his
  // section): two children, two chips and two sections, a tap scrolls and
  // focuses his; one child, no chips; never another family's child; Family's
  // count opens Home at his section; reduced motion is not smooth.
  "browser-family-chips",
  // EXPERIENCE_PASS Slice 5: each persona's menu is its homes (Today, Matches,
  // Team, Logistics), no More on a phone; the header; To resolve only for who can
  // act (Q17); the coach's next fixture first with its chips; the DSO card last
  // on Today (Q7); the team, player and ground addresses (Q11); the director's
  // first Needs you row lands on the fix.
  "browser-homes",
  // The phone's Menu (Kameel, 26 Dec 2026): the owner, a coach who is a parent, a pupil who scores, a scorer and a
  // parent at 393 with text at 100 and 130 per cent and at 320: a place the dock does not show, light and dark, shown
  // as one role and back with what waits under the others counted, Raise a concern in two taps, and signing out.
  "browser-menu",
  // Going back (Kameel, 31 Dec 2026): a coach, a parent and a pupil on a phone, five pages deep and home by the phone's
  // Back and by the header's button; a match, its tabs, a boy, a sheet, words not sent, a link, a refresh, somebody
  // else on the same phone, the pad, and the header at 390, 360, 320 and 200%.
  "browser-back",
  // Redesign slice 24c: a player's page. The 320 panel beside the list at 1366 and the page alone at 390, both
  // themes and the floors; his answer, his form linking to its match; another school's coach and an id that names
  // nobody draw the same "You can't see this page"; a parent's reads hold his own child and no other.
  "browser-profile",
  // My profile, for everybody, and a player's whole career on one page (Kameel, 30 Dec 2026).
  "browser-my-profile",
  // A boy says how he bats and bowls, his coach reads it, the office corrects it, a parent where he has no sign-in (db/261).
  "browser-own-hand",
  // Fitness tests (db/268): off, nothing says a word of them; on, a side taken through a test on a phone, and each reader of a boy's and nobody else.
  "browser-fitness",
  // A sponsor's placement ended early (db/269): up on the overlay, ended with a reason, gone on the next look; called off before it begins; off the module too.
  "browser-sponsor-end",
  // After the match, one boy's shots are his own: what the server sends each reader, live, over, corrected and back on (db/262).
  "browser-hold-back",
  // Where he hits it and how he meets it: his own chart, his parent's, his coach's and the side's, from signing in at 390, live and over;
  // what the server sent is read before what the screen drew (docs/design/PLAYING_AREAS.md).
  "browser-areas",
  // Stitch slice 28: Squad at a desk. The list beside the chosen boy's page panel at 1366 in both themes, the phone
  // unchanged at 390, each panel action only where the reader may already do it, "Left the school" the office's
  // alone and under the list, and a parent never reaching Squad.
  "browser-squad-desk",
  // Stitch slice 30: a side's page and the list of a school's sides. The record, the results, the phases, the place,
  // the records and the next opponent against the database at 390 and 1366 in both themes; the ordered list of boys
  // sent to staff alone, in no answer a parent's or a pupil's browser receives; a read that failed named in its own
  // section with the rest of the page standing; Squad's desk panel offering a second try at the skills.
  "browser-team-page",
  // EXPERIENCE_PASS Slice 6: the office's and the director's five homes (School),
  // the platform's (Platform); Settings taken apart, a parent's name opening only
  // her own; "A parent is waiting" first, landing on her request; a new school's
  // set-up list, each line going as it becomes true; the DSO's route (Q7).
  "browser-office",
  // GA-I19 slice B (db/111): the Injuries screens. The physio's Reviews due, the
  // Record and Review forms (next review required, +7 and +14, clearing asks
  // first), the left-the-school mark; the coach and the director read it with
  // no review word, note or count and never ask for the worklist; the
  // principal reads status only; the parent's and the boy's Health history;
  // 12px, 44px, Daylight, reduced motion.
  "browser-injuries",
  // Stitch slice 33: Training as Schedule, Drills and Register, with the DD-19 load chip.
  "browser-training",
  // Put right where the person stands (db/230): a training session, by its coach at 390.
  "browser-put-right-here",
  // Identity numbers (db/232): the office at 390 adds a boy with one, is refused a second record under it, and
  // without the keys still adds a boy.
  "browser-identity-number",
  // Two records of one boy (db/236): one of the office asks, another decides, both undo it and one sorts, at 390.
  "browser-join-records",
  // Which boys board, and where (BOARDING_HOUSE.md slice 1, db/233): the office at 390, his parent, not his coach, and off.
  "browser-boarding",
  // Playing conditions, phase 1 (db/61, SCRBRD-114): a fixture arranged in a
  // league pre-filled from its conditions; the pad's words; the bowled after
  // a no-ball standing where the league says no free hit.
  "browser-playing-conditions",
  // ── SCRBRD-114 phase 3a (db/69): the table, the decision and adjustment
  // sheets as the organiser uses them, the participant's read, the Match
  // Centre's and the public page's result line; 12px, 44px, 390, Daylight.
  "browser-results",
  // ── end SCRBRD-114 phase 3a ──
  // ── SCRBRD-114 phase 3b, the screens: a tied cup match scored on the pad,
  // the Super over button and its sheet, the board's block (target, balls
  // left, wickets left of two), two wickets ending an innings, a second
  // super over with the eligibility words, the result as the engine words
  // it, the scorecard block below the match's innings, and a league tie with
  // no button and the words why; 390, the 12px and 44px floors. ──
  "browser-superover",
  // ── end SCRBRD-114 phase 3b screens ──
  // The playing-conditions screen (SCRBRD-114, Leagues → the competition →
  // Playing conditions): an organiser drafts, cites, is refused in words,
  // publishes for tomorrow, versions and withdraws; the version in force with
  // its count and sources; a reader sees it read-only with no draft; phone,
  // both themes, the 12px and 44px floors.
  "browser-playing-conditions-screen",
  // The scorebook importer's three screens (SCRBRD-120, Match Centre → a played
  // fixture): a scorer adds pages (a text file and a huge photo refused in
  // words), types the card beside them and submits it; she cannot confirm; the
  // director of sport returns it with a note, then confirms; the scorecard says
  // "From the scorebook"; a book that is out is acknowledged; a person who
  // worked on the card is told why she cannot confirm; a parent sees no entry
  // point; phone, Daylight, the 12px and 44px floors.
  "browser-scorebook",
  // Making a league and planning its fixtures (SCRBRD-127 the wizard, SCRBRD-123
  // the planner screen): a league administrator makes a league and invites four
  // teams, told in words she cannot accept for a school; two schools answer from
  // "Invitations to leagues" (three accept, one declines); conditions start from
  // the Laws and the platform's defaults, are ticked and entered (points 4/2/2/0,
  // a super over) and published from tomorrow; a ground owner offers slots,
  // closes the ground and names its ends; the planner draws a bracket and a
  // round robin, shows a fixture's reasons, locks, regenerates and publishes with
  // a per-fixture report; phone, Daylight, the 12px and 44px floors.
  "browser-league",
  // A knockout's bracket (SCRBRD-060): a cup of three drawn and published by
  // the planner (a bye, a semi-final, the final held); an entrant school reads
  // a bracket and no table, "To be decided" for the side not yet known, then
  // the semi-final's winner Through and the final named; Leagues opens on the
  // Bracket tab; columns at 1366, stacked at 390, 12px, 44px, Daylight, reduced motion.
  "browser-bracket",
  // Management → Users on the real directory: each person with every role they
  // hold (ended ones muted and worded), Add user / Add role saved for real, a
  // role the caller may not grant not offered and a forced post refused in
  // words, the fake actions gone, tabs by capability, no invented audit or
  // ground tasks, nothing offered signed out; 12px, 44px, phone.
  "browser-management",
  // Account lifecycle slice 1 (no migration): Disable account and Enable
  // account on Management → Users, offered only where db/81's rule allows —
  // the confirmation's words, the coach signed out and still listed as
  // "Disabled" with his roles, the filter, enabled and signed in again; a
  // role at another school refused in the server's words; 12px, 44px, 390,
  // reduced motion.
  "browser-accounts",
  // The coach's match-day cockpit and the intelligence feed (SCRBRD-136/137
  // phase A): the Coach tab, the Dashboard's match-day card and the feed's
  // drawer, by capability — the coach, the assistant coach, the team manager,
  // the physio and the director of sport each see the panels the policy grants
  // them, a scorer, a parent and a pupil see nothing; no injury nature and no
  // reason for an absence anywhere; every card's evidence equal to the reads;
  // Seen per person and per evidence; the live tab's cap sentences are the
  // pad's; 12px, 44px, both themes, reduced motion.
  "browser-cockpit",
  // Pick the side (Match Centre → Match Details, and the Coach tab's side
  // panel): a coach names an XI with a batting order and a twelfth and the Coach
  // tab shows it with no reload; a boy too old for the age group is refused in
  // the trigger's words beside him and the old side stands; duplicate numbers
  // are refused before anything is sent; a coach of another team and a parent
  // are offered nothing and a forced post is a 403; 12px, 44px, 390, Daylight.
  "browser-pick-side",
  // The narrow-screen, keyboard and daylight pass (gap analysis I32): the parent, the pupil, the scorer and the coach
  // on the real stack at 320, 375 and 414 in Daylight, 320 under lights and 200% zoom, every screen held to
  // tools/a11y-narrow.mjs's lists (nothing sideways, clipped or overlapped; 12px; 44px; contrast), the live fixture's
  // tabs, and Tab from the top of each Home. The mock-driven screens are smoke-a11y's.
  "browser-narrow",
  // The week agenda (redesign slice 24a): the coach's Calendar at 390 opens on today as the agenda, at 1366 the month
  // grid with a Week / Month switch; a parent of two at 390, each child under his own heading; both themes.
  "browser-agenda",
  // The live scorer scores the side the coach named: a fixture with a named
  // side opens the pad with exactly those eleven in that batting order and
  // says so; the twelfth and a withdrawn boy are not offered; a fixture with
  // none opens with the U14A roster as before and says that; the away side
  // batting first is typed, with the named eleven bowling.
  "browser-scorer-side",
  // Signing in with Google, from a browser (SCRBRD-140 phase 1, the screens):
  // the button and the signed privacy paragraph, the SDK fetched only when
  // pressed, a new account on the no-school screen, a parent's request as free
  // text with nothing looked up and nothing linked, the office's answer, Me's
  // ways to sign in (add, refuse, remove), and the office's Claims list; 12px
  // and 44px, both themes.
  "browser-signup",
  // db/215: the principal lets one listed parent in, the director of sport another, on a phone.
  "browser-let-in",
  // The honesty model's Migration A (db/168): a boy under 18 says "I am a
  // pupil here"; §3.3's left column is on his screen and its right is not,
  // with the office and once it has recognised him; Raise a concern (Q8),
  // Remove this account (Q9), and the claim_required screen's public pages.
  "browser-under18",
  // The scorer's first run (EXPERIENCE_PASS slice 1; Q3, Q5, Q25): a new
  // account with no school reaches the first ball of a Practice Match with no
  // name typed, sees the Board move, finds it under Now after a reload and a
  // sign-in, and at the result is offered the school, never during play.
  "browser-first-score",
  // A scorer slips, and puts it right where he stands (25 Dec 2026): the
  // likeliest slips in all three ways of scoring at 390, each with its way back on
  // the screen, saying what it takes back, and the book as it was after one tap.
  "browser-slips",
  // The toss confirmed wrong, and the 2nd innings started too soon (25 Dec 2026): a fixture, a Pilot Match and the demonstrations.
  "browser-opening-back",
  // The first run, slice 3a (EXPERIENCE_PASS §2.2–§2.8; Q6, Q13): the home
  // page's first screen in each state of the public read (the live board and its
  // sentence first, one tap to the match; Today; a result; the film), its three
  // doors; one door to sign in, a new Google account on the no-school home with no
  // role asked; a coach on the register to Today.
  "browser-first-run",
  // Practice Match, phase 1: a scorer starts one from the start screen with
  // typed teams and pasted squads, scores an over, reloads mid-over and
  // resumes with undo intact, changes the weather at an over and ball; every
  // request the page made is held to the names typed (none carries one, and
  // no write reaches the API); the scorecard saved as a file; one deleted and
  // all deleted from the page's own confirmation, and nothing left in
  // IndexedDB or localStorage; 390 wide.
  "browser-practice",
  // /app/demo (Kameel, 23 Dec 2026): the pad on a match under way, for anyone, on
  // the phone and nowhere else; fresh each time; with no signal, or a server
  // asleep; and a scorer signed in on the phone is left on the same ball.
  "browser-demo-link",
  // The pad's three steps (26 Dec 2026): Shot, Field, Runs in one space that moves
  // on by itself. Nothing scrolls, nothing at the foot moves on any frame, a
  // double tap counts once, and Undo, Escape and Back go back one step.
  "browser-pad-steps",
  // Kameel, 30 Dec 2026: when the keeper bowls, who has the gloves; back behind the stumps; both boys' figures.
  "browser-keeper-bowls",
  // Swipes on the pad with real touches: back and on a step, drawing the shot, and the tap straight after each one counted once.
  "browser-pad-swipes",
  // The last ball on the board: seen, opened, walked through the over; its shot and place put right on the pad, signal or none, and read in the Match Centre.
  "browser-last-ball",
  // A side put in order by holding and dragging, with a finger, a tap and the
  // keyboard; and the set-up's screens, where nothing covers anything.
  "browser-drag-order",
  // Pilot Match phase 2, slice 3 (db/151): the phone sends a granted account's
  // match with no name in a ball; an ungranted one stays on the phone, in words.
  "browser-pilot",
  // R0 solo walkthroughs (ROLE_DASHBOARDS_v1.1 section 9, 10): a Pilot Match from
  // the scorer's home to a finished result, scored offline and back with no
  // doubles, a ball undone, called off part-way, left out of every stat,
  // standing and season figure and off every public read, signed out; says
  // what is not built (promotion, the public live page) as a finding.
  "browser-pilot-r0",
  // Settings → Import and the Staff screen: the office has the tab and a coach
  // does not; the template downloads; a file with one bad line shows that line
  // in the route's words and keeps Import disabled; a clean file is checked,
  // imported and on Squad, and Import is offered only after a clean Check of
  // that same file; Staff is the school's role assignments, checked against
  // role_assignment; 12px, 44px, 390 wide.
  "browser-import",
  // The three screens the solo test could not reach (7 October 2026), each over
  // a route that already existed: the office verifying a parent's link and
  // recording the family's agreement (Squad → Edit Profile → Guardian links),
  // booking a vehicle and a trip (Logistics → transport), and Sign out
  // everywhere (Settings → Me). The rows each writes, the refusal and the
  // failure in words with the form kept, who is not offered it, 12px and 44px.
  "browser-solo",
  // Re-dating, slice 3 (db/190; REDATING.md §5): the office's correction sheet
  // says what the save will do before it is saved, worked out by the database,
  // and the save does it; "His limits follow the corrected date"; his own
  // guardian at the office reads that another person corrects it; his mother's
  // card and his Me read the day of the correction, never the dates; a boy
  // whose sign-in it closed reads that it waits for a parent's yes; 12px,
  // 44px, 1366 and 390, both themes.
  "browser-redating",
  // GA-I09–I11 slice A1: the match-day queue on the "To resolve" screen —
  // the director's grouped counts with owner, clock and door, the office
  // list, the lifts on a tap, a coach of two sides, a failed read said as a
  // failed read, the Later fold, the empty and the clear screen; 12px, 44px.
  "browser-queue",
  // #133: signing out on a shared tablet ends the family fold cache, and a
  // read answered late for the last session is neither cached for the next
  // person nor shown on their screen.
  "browser-signout",
  // GA-I26a A3: the Skills history and the Training plan and register, from a
  // browser — the strip (two dots, 44px each, a hairline, 12px type), a dot's
  // sheet, Set target with its staff-only Why (a refused wording leaves
  // nothing behind), "Since the last look" from the sessions, plan and
  // register entered on Training, a wrong score withdrawn and struck, none of
  // the design's never-words, the hairline still under reduced motion, a
  // director refused by the server in words, four register states and no fifth.
  "browser-skills-history",
  // The second sign-in step on the screens (db/209 to db/212): on, with nobody
  // passed, each screen it keeps something shut on says so and never says
  // there is nothing; passed, each opens; a coach, a parent and a pupil see
  // none of it. Turns the step off at the end.
  "browser-second-step",
  // ...and passed: each person's phone (Chromium's virtual authenticator) set up,
  // confirmed on a call, touched, locked, lost; printed codes; the owner's secret
  // and turning it on. Leaves the step off and no key behind.
  "browser-second-step-phone",
  // Staying signed in, on the screens: a refresh, four hours, no signal, two tabs, the owner's switch.
  "browser-stay",
  // News on the first screen (docs/design/NEWSFEED.md slices 1 and 2): the platform's people and staff, at 390.
  "browser-feed",
  // News in each child's section and on a pupil's Home (slice 3): two children kept apart, a link that waits or ended.
  "browser-feed-family",
  // News under the scorer's, the driver's and the ground staff's day, and with no school (slice 4).
  "browser-feed-days",
  // A sign-in that ends (lib/standing.js): a refresh is the sign-in page and never the demo; the time runs out over a
  // half-typed form, the same person carries on and anybody else never sees it; ended from another phone, the page
  // goes; no signal ends nothing; the pad scores through all of it; and Demo is Demo only when pressed.
  "browser-signed-out",
  // GA-I27 slice 2 (C4): coaching points from a browser — "Make a coaching
  // point of this" from S5 in the drawer and from a dot on the strip, the
  // field refusing a never-word and another boy's name, S13 in the drawer,
  // stood on / now after a voided ball ("corrected"), withdrawn and struck;
  // read by the coach, the assistant and the director; never the team
  // manager, the boy himself or his parent, by screen or by the read.
  "browser-coaching-points",
  // db/250: a coach looks up a boy of another side at his school, his figures and his ratings on one page, from the
  // search and from Squad; and every other reader gets no row, over the API.
  "browser-coach-lookup",
  // The pilot's whole journey, end to end, the walk a founder's demo is
  // recorded from (RECORD_VIDEO=<dir>): the office schedules a fixture and
  // moves it, a parent answers for his son, the scorer scores on a phone with
  // the wagon wheel on every scoring shot (a wide, a no-ball, leg byes, a
  // boundary, a wicket, an undo), the reply on Basic Scoring, an amendment
  // approved, the result confirmed and published, the coach's figures and
  // wheel, the parent's result, and the public page's names. It prints the
  // scorer's time per ball with and without the wheel, and says on a line of
  // its own whatever the app cannot do yet.
  "browser-pilot-flow",
  // db/165 (18 Nov 2026): a fixture goes live from the pad's first ball, with
  // no status written in SQL (the walk's source is held to that by
  // run-smoke-shard.test.mjs); a four reaches the signed-out public page on
  // its own refresh, naming no child beyond PUBLIC_DATA.md's L2; the scorer's
  // phone reloads mid-innings, finishes through "Sign in to finish this
  // match", and Today says Complete.
  "browser-live-from-pad",
  // /try-your-lock.html: the phone's own lock (WebAuthn) against Chromium's virtual authenticator. No API, no database.
  "browser-try-your-lock",
  // The page a phone shows while the server wakes, and what it keeps for when the signal goes. No API, no database.
  "browser-waking",
  // The Plan, t09: the whole match day, end to end, on one fixture the
  // match-day kit makes (docs/pilot/MATCH_DAY_REHEARSAL.md §4, rows 0 to 36
  // of MATCH_DAY_SCRIPTS.md): every role in a browser of its own, each act's
  // outcome and its effect where the next role reads it, the public page and
  // every view agreeing on the result, and matchday-check ready at the end.
  "browser-matchday-kit",
  // The demonstration copy: three seasons of history pasted, a career read, and a match at one tap.
  "browser-demo-start"];
/** THE TOUR, a set of its own (`--tour`): CI runs it at night and by hand, never on a pull request, where its fourteen
 *  parts added about twenty minutes to each browser group. tools/check-doors.mjs still runs on every one. */
const TOUR_WALKS = [
  // Every role in packages/policy/src/roles.mjs, signed in at 390 and walked
  // through every screen, tab and first row its menu gives it, with something
  // to do; what it presses is answered by a copy of the database. "walk:i/n"
  // is the walk run for that part of its roles, so the shards can share it.
  ...ROLE_TOUR];
/** A walk's file and what it is handed: "browser-role-tour:1/14" is smoke-browser-role-tour.mjs with "1/14". */
const fileOf = (/** @type {string} */ walk) => walk.split(":")[0];

// Walks that need no database, run by `pnpm smoke` instead. Named here only so
// the completeness check below knows they are accounted for.
const NO_DB = ["", "scorer", "persist", "a11y"];

// Run by hand and never here: demo-cast needs the 330 invented players, which
// are kept out of the repository, and the demo cast loaded on top of the seed
// (docs/pilot/SOLO_TEST.md). Named so the check below knows it is not lost.
//
// browser-panel-sweep: every account, every page, tab and match, recording
// each panel that fell over (6 Nov 2026). It runs on a seeded database, but a
// sweep of every account is the better part of an hour, so it is run before a
// demo or after a big paste, not in every verify; PANEL_SWEEP_ACCOUNTS narrows it.
const BY_HAND = ["demo-cast", "browser-panel-sweep"];

const onDisk = readdirSync("tools")
  .filter((f) => /^smoke.*\.mjs$/.test(f))
  .map((f) => f.replace(/^smoke-?/, "").replace(/\.mjs$/, ""));
const known = new Set([...WALKS, ...BROWSER_WALKS, ...TOUR_WALKS.map(fileOf), ...NO_DB, ...BY_HAND]);
const unlisted = onDisk.filter((n) => !known.has(n));
if (unlisted.length) {
  console.error(`\n✗ smoke walks exist that nothing runs: ${unlisted.map((n) => `smoke-${n}`).join(", ")}`);
  console.error("  Add them to WALKS in tools/run-smoke-api.mjs (BROWSER_WALKS if they drive a browser, NO_DB if they need no database).");
  process.exit(1);
}

// What a walk costs, in seconds on a CI runner. A shard's length is the sum
// of its walks, so the split has to know the heavy ones. These are measured,
// not guessed: the gaps between walks in the four shards of CI run on #591
// (27 Dec 2026, 148 walks, 377 minutes), rounded to 10 s. browser-read is the first
// walk of its shard, so its figure carries that shard's own setup. A walk
// within 20 s of DEFAULT_COST, about the median, is not named; nor is one
// added since. Re-measure from the CI logs when the shards drift apart (they
// had: the heaviest weights were from October, and one shard ran into its two
// hours with every check passing). A wrong weight costs balance, never
// coverage: every walk is in exactly one shard.
const DEFAULT_COST = 110;
const WEIGHTS = {
  "browser-read": 1170, "browser-field-tap": 910, "browser-matchcentre": 720, "browser-cockpit": 590,
  "browser-narrow": 510, "browser-second-step": 490, "browser-boarding": 470, "browser-pupil": 420,
  "browser-opening-back": 410, "browser-display": 490, "browser-tv-graphics": 70, "browser-homes": 390, "browser-matchday-kit": 380, "browser-demo-start": 120,
  "browser-office": 330, "browser-check-book": 290, "browser-lifts": 260, "browser-padfeel": 250,
  "browser-scorer-missing": 250, "browser-stay": 240, "browser-feed": 190, "browser-feed-family": 160, "browser-feed-days": 110, "browser-push": 230, "browser-queue": 230,
  "browser-pad-steps": 220, "browser-keeper-bowls": 200, "browser-pad-swipes": 60, "browser-last-ball": 180, "browser-pilot-flow": 220, "browser-second-step-phone": 220, "browser-self-send": 220, "browser-pad-opens": 260,
  "browser-first-aid": 200, "browser-invite": 200, "browser-boys-poster": 120, "browser-boys-phone": 450, "browser-boys-later": 300, "browser-parent-home": 300, "browser-own-phone": 40, "browser-own-hand": 70, "browser-fitness": 200, "browser-sponsor-end": 60, "browser-hold-back": 90, "browser-dso-stop": 200, "browser-scorebook": 200, "browser-team-page": 200,
  "browser-whole-match": 200, "browser-saturday-more": 190, "browser-first-run": 180, "browser-league": 180,
  "browser-menu": 180, "browser-saturday-signal": 180, "browser-deck": 170, "browser-scorer-home": 170,
  "browser-skills-history": 170, "browser-injuries": 160, "browser-management": 160, "browser-pick-side": 160,
  "browser-saturday": 160, "browser-signed-out": 160, "browser-signup": 150, "browser-slice4": 150,
  "browser-superover": 150, "browser-talking-pad": 150, "browser-pad-laws": 140, "browser-pad-resume": 140,
  "browser-pilot": 140, "browser-potm": 140, "browser-solo": 140, "browser-coaching-points": 130,
  "browser-consent": 130, "browser-discipline": 130, "browser-first-screen": 130, "browser-listing": 130,
  "browser-penalty": 130, "browser-awards": 90, "browser-fixture-create": 90, "browser-ground-strips": 90, "browser-ground-routine": 90,
  "browser-offline-day": 90, "browser-practice": 90, "browser-scorer-side": 90, "browser-scorer-today": 90,
  "browser-asks": 80, "browser-compare": 80, "browser-dayof": 80, "browser-grounds": 80, "browser-handover": 80,
  "browser-handover-offline": 80, "browser-hurt": 80, "browser-laws4": 80, "browser-let-in": 80,
  "browser-match-officials": 80, "browser-put-right": 80, "browser-suspension": 80, "browser-wicket-on-extra": 80,
  "browser-word": 80, "browser-accounts": 70, "browser-bracket": 70, "browser-coach-day": 70, "browser-colours": 70,
  "browser-corrections": 70, "browser-drs": 70, "browser-first-score": 70, "browser-import": 70,
  "browser-innings-end": 70, "browser-new-school": 70, "browser-offline-undo": 70, "browser-passport-union": 70,
  "browser-public-live": 70, "browser-redating": 70, "browser-results": 70, "browser-safeguarding": 70,
  "browser-squad-lead": 70, "browser-under18": 70, "browser-wagonwheel": 70, "browser-agenda": 60, "browser-ages": 60,
  "browser-analytics-scrub": 60, "browser-availability-remind": 60, "browser-demo-link": 60, "browser-drag-order": 60,
  "browser-playing-conditions": 60, "browser-public-lowdata": 60, "browser-sheets-golden": 60, "browser-sides": 60,
  "browser-signout": 60, "browser-sync-drop": 60, "browser-toss": 60, "browser-dismissals": 50, "browser-duties": 50,
  "browser-pad-closed": 50, "browser-quarantine": 50, "browser-rulebook": 50, "browser-seasons": 50,
  "browser-second-account": 50, "browser-sync": 50, "browser-report": 40, "browser-try-your-lock": 40, "browser-waking": 40,
  // 5,670 s locally for the 29 roles (25 Dec 2026), shared out by the walk's own SECONDS.
  ...Object.fromEntries(ROLE_TOUR.map((w) => [w, 400])),
};
/** `pnpm smoke`, which CI's first browser shard also runs after its walks: 14 minutes, most of it accessibility. */
const CLIENT_ALONE = 840;
// The same for the API set (WALKS), which CI also runs in shards. Measured
// from CI run 40890874044 (29 Oct 2026, API walks, one job): almost every
// walk is its own reset and seed (~17 s) plus a second or two of requests, so
// the default is 19 s and only the walks well above that are named.
const API_DEFAULT_COST = 19;
/** @type {Record<string, number>} */
const API_WEIGHTS = {
  // fold-figures re-measured 19 Dec 2026: about 18 minutes on CI (17m40s on #533), not 130 s. At 130 its
  // run limit (five times its weight, twenty minutes at least) stopped it just short of the end.
  "fold-figures": 1080,
  "free-hit": 170, "reset-objects": 80, "derby": 40,
  "rewards": 36, "scorebook": 25, "cockpit": 25, "recognition": 23,
  "rating": 22, "summary": 22, "workload": 22,
};
/** @type {(pool: string[]) => (w: string) => number} */
const weightIn = (pool) => (pool !== WALKS
  ? (w) => /** @type {Record<string, number>} */ (WEIGHTS)[w] ?? DEFAULT_COST
  : (w) => API_WEIGHTS[w] ?? API_DEFAULT_COST);
/** @type {[string, Record<string, number>, string[]][]} */
const weightTables = [["WEIGHTS", WEIGHTS, [...BROWSER_WALKS, ...TOUR_WALKS]], ["API_WEIGHTS", API_WEIGHTS, WALKS]];
for (const [name, table, set] of weightTables) {
  const stale = Object.keys(table).filter((w) => !set.includes(w));
  if (stale.length) {
    console.error(`\n✗ ${name} names walks that are not in ${set === WALKS ? "WALKS" : "BROWSER_WALKS"}: ${stale.join(", ")}`);
    process.exit(1);
  }
}

// Shard i of n (1-based) of `walks`: heaviest first, each to the lightest shard
// so far, ties to the lowest shard number and to list order. Nothing random and
// nothing that depends on the machine, so every job computes the same split and
// every walk is in exactly one. A shard keeps the list's own order.
/** @param {string[]} walks @param {number} i @param {number} n @param {(w: string) => number} weightOf @param {number} [first] what the first shard carries besides */
function shardOf(walks, i, n, weightOf, first = 0) {
  const load = new Array(n).fill(0);
  load[0] = first;
  const owner = new Map();
  const heaviestFirst = walks.map((w, at) => ({ w, at }))
    .sort((a, b) => weightOf(b.w) - weightOf(a.w) || a.at - b.at);
  for (const { w } of heaviestFirst) {
    const k = load.indexOf(Math.min(...load));
    load[k] += weightOf(w);
    owner.set(w, k);
  }
  return walks.filter((w) => owner.get(w) === i - 1);
}

// `--browser` runs the browser set instead of the API set. Both are named
// walks on the same runner, so a browser walk still gets its own reset and
// still cannot go unlisted.
// A bare "--" arrives when a package manager forwards arguments (pnpm keeps
// the separator; npm eats it). It is noise from the caller, not a walk name.
let args = process.argv.slice(2).filter((a) => a !== "--");
const wantBrowser = args.includes("--browser");
const wantTour = args.includes("--tour");
const listOnly = args.includes("--list");
const noVerify = args.includes("--no-rls-verify");
let shard = null;
{
  const at = args.findIndex((a) => a === "--shard" || a.startsWith("--shard="));
  if (at !== -1) {
    const spaced = args[at] === "--shard";
    const spec = spaced ? args[at + 1] : args[at].slice("--shard=".length);
    const m = /^(\d+)\/(\d+)$/.exec(spec ?? "");
    const [i, n] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
    if (!m || i < 1 || i > n) {
      console.error(`✗ --shard wants i/n with 1 <= i <= n, e.g. --shard 2/4 (got "${spec ?? ""}")`);
      process.exit(1);
    }
    shard = { i, n };
    args = args.filter((_, k) => k !== at && !(spaced && k === at + 1));
  }
}
const only = args.filter((a) => a !== "--browser" && a !== "--tour" && a !== "--list" && a !== "--no-rls-verify");
const pool = wantTour ? TOUR_WALKS : wantBrowser ? BROWSER_WALKS : WALKS;
const weightOf = weightIn(pool);
const named = (/** @type {string} */ o) => pool.some((w) => w === o || fileOf(w) === o);
if (only.some((o) => !named(o))) {
  console.error(`✗ unknown walk: ${only.filter((o) => !named(o)).join(", ")}`);
  process.exit(1);
}
const slice = shard ? shardOf(pool, shard.i, shard.n, weightOf, pool === BROWSER_WALKS ? CLIENT_ALONE : 0) : pool;
const run = only.length ? slice.filter((w) => only.includes(w) || only.includes(fileOf(w))) : slice;

// One walk per line on stdout, the slice's weight on stderr, nothing run.
if (listOnly) {
  // In one write: a line at a time fills the pipe at about 170 lines, and the exit below drops what a busy reader has not taken.
  console.log(run.join("\n"));
  console.error(`${shard ? `shard ${shard.i}/${shard.n}: ` : ""}${run.length} walks, weight ${run.reduce((a, w) => a + weightOf(w), 0)}`);
  process.exit(0);
}

const sh = (cmd, args, timeout = 0) => spawnSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024,
  ...(timeout ? { timeout, killSignal: "SIGKILL" } : {}) });
// A walk's bound: five times its measured cost, and never under twenty minutes. A walk that hangs is stopped and
// counted failed, with what it said so far, rather than holding a CI shard until the job's own six hours (19 Dec 2026:
// shard 2/4 sat in browser-matchday-kit for over an hour, the job with no timeout of its own).
const walkLimitMs = (/** @type {string} */ walk) => Math.max(20 * 60e3, weightOf(walk) * 5e3);

// ── The live RLS verifier, once, before any walk ────────────────
//
// db/99_rls_verify.sql asserts the policies against a real connection as real
// principals, and it is the only thing in the project that can catch a policy
// that is correct in the model and inert in the database. It ran only when
// somebody typed `--verify`, and so it sat red: an assertion written as a row
// COUNT had stopped matching a seed that grew, and the failure went unseen
// through several sessions of work — a verifier nothing runs is a document,
// which is the failure mode this project keeps naming in other people's repos.
//
// It runs here because this is the one entry point that already has a database
// and already refuses to start when something is missing. Hard exit rather
// than a failed line in the summary: if the policies do not hold, what the
// walks go on to prove about the routes is not worth reading.
//
// --no-rls-verify skips it, and exists for CI alone. db/99 had grown to an hour
// and a half on a runner (29 Oct 2026: 5,407 s here, 3,139–5,491 s in each
// browser shard), and CI was paying it six times a run: once ahead of the API
// walks, once more in the Verifier step, and once per browser shard. Now the
// "RLS verifier" job runs it once, beside the shards, and the "API walks" and
// "Browser walks" checks both fail when it fails, so a broken policy still
// turns both red. The difference is that the walks report too.
if (noVerify) {
  console.log("· rls-verify      skipped (--no-rls-verify): CI's RLS verifier job runs it");
} else {
  const v = sh("node", ["tools/migrate.mjs", "--reset", "--seed", "--verify"]);
  if (v.status !== 0) {
    console.error("\n✗ the live RLS verifier failed — not running the walks");
    console.error((v.stdout + v.stderr).split("\n").filter((l) => /ASSERT|ERROR|✗/.test(l)).slice(0, 8).join("\n"));
    process.exit(1);
  }
  console.log("✓ rls-verify      live policy assertions hold");
}

let allPass = true;
const summary = [];
// On GitHub Actions a failing walk is also written as an annotation, which
// the check-runs API returns: a job's log is served from another host, and
// without this the only thing readable about a red shard is "exit code 1".
// Newlines become %0A, the workflow command's own escape.
const annotate = (title, lines) => {
  if (!process.env.GITHUB_ACTIONS) return;
  const esc = (t) => String(t).replace(/%/g, "%25").replace(/\r/g, "").replace(/\n/g, "%0A");
  console.log(`::error title=${esc(title).replace(/[:,]/g, " ")}::${esc(lines.join("\n").slice(0, 3000))}`);
};

for (const walk of run) {
  const reset = sh("node", ["tools/migrate.mjs", "--reset", "--seed"]);
  if (reset.status !== 0) {
    console.log(`✗ ${walk.padEnd(14)} could not reset the database`);
    console.log((reset.stdout + reset.stderr).split("\n").slice(-6).join("\n"));
    annotate(`${walk}: could not reset the database`, (reset.stdout + reset.stderr).split("\n").slice(-6));
    allPass = false; summary.push({ walk, ok: false, passed: 0 });
    continue;
  }
  const r = sh("node", [`tools/smoke-${fileOf(walk)}.mjs`, ...walk.split(":").slice(1)], walkLimitMs(walk));
  const hung = r.error?.code === "ETIMEDOUT" || (r.status === null && r.signal === "SIGKILL");
  const out = (r.stdout || "") + (r.stderr || "") + (hung ? `\n✗ ${walk} did not finish in ${walkLimitMs(walk) / 60e3} minutes, and was stopped\n` : "");
  const m = out.match(/(\d+) passed, (\d+) failed/);
  const passed = m ? Number(m[1]) : 0;
  const failed = m ? Number(m[2]) : (r.status === 0 ? 0 : "?");
  const ok = r.status === 0 && failed === 0;
  if (!ok) allPass = false;
  summary.push({ walk, ok, passed });
  console.log(`${ok ? "✓" : "✗"} ${walk.padEnd(14)} ${m ? m[0] : "(no summary — see below)"}`);
  // On failure show the failing assertions, not the whole walk: the group
  // headings are context and the ✗ lines are the finding.
  if (!ok) console.log(out.split("\n").filter((l) => l.includes("✗") || l.includes("Error")).slice(0, 10).join("\n"));
  if (!ok) annotate(`${walk}: ${m ? m[0] : "no summary"}`, out.split("\n").filter((l) => l.includes("✗") || l.includes("Error")).slice(0, 10));
}

const total = summary.reduce((a, s) => a + s.passed, 0);
console.log("\n" + "─".repeat(52));
console.log(`${allPass ? "ALL WALKS PASSED" : "SOME WALKS FAILED"} · ${total} assertions across ${run.length} walks`);
process.exit(allPass ? 0 : 1);
