# Two scorers, two books: the check book

**Status:** design for Kameel's review. Written 2 Dec 2026, at Kameel's ask of the same day: "Each team, home and away should have a scorer, however it is possible at times that only one scorer may only be available. Having two scorers ensures auditing and scoring remain consistent with less room for error or cheating." "There will be a paper scoring book, but both teams scorers should be scoring on scrbrd." "All users and their assigned user roles should have accounts."
**Builds on:** `docs/design/TWO_PHONES.md` (approved 5 Nov; slices 1 and 2 built), `docs/SCORING_HANDOVER_SPEC.md` §2 and §8, `docs/design/OFFICIAL_RESULT.md` D1–D7 and D11, `docs/design/SCRBRD-136-137_away_visibility.md` (AV-D1 to AV-D5), `docs/design/PILOT_MATCH_PHASE2.md` (guest scorers, typed names), `docs/policy/PUBLIC_DATA.md`.
**Reader:** Kameel on a phone first (§0, §8); then the lead; then the builder on Thursday 3 Dec.
**Names:** none. "The home scorer", "the away scorer", "the home school", "the away school". No child appears.

---

## 0 · In one page

TWO_PHONES already made the rule: one phone holds the pen and its book is the match's record; any other phone's balls are set aside whole, compared ball by ball, and never merged. What it handles is an accident (a second phone that scored because the first lost signal). What Kameel asks for is the same thing done on purpose, from ball one, by the other team's scorer.

**The model.** The home scorer holds the pen. The away scorer keeps a **check book**: he scores every ball on his own pad, and his balls go straight to the set-aside table, marked as a check book. They never enter the match's log, so they never reach a figure, a career, a public page or the result. At the end of each over each pad says, in one line, whether the two books agree. Where they differ the scorers confer, as the Laws ask, and whichever of them was wrong corrects his own book with the pad's ordinary correction. A difference still standing after the match is decided by a person who kept neither book (TWO_PHONES R5 and R6, unchanged), and the result cannot be confirmed until it is.

**The right to keep it.** No new role and no new capability. The away scorer has an account and a scorer assignment **at his own school**, given by his own school's office, as every scorer has. The home school named the away school on the fixture. Those two acts together are the grant: a person who may score for either side of a shared fixture may keep its check book. He may not hold the pen, correct the match's book, or read anything of the home school except the eleven names he needs to score, for that match, on that day.

**One scorer.** Still a valid match. The record says "one book", and nothing is blocked.

**The paper book.** It is not a third book on SCRBRD. It is what the scorers, the umpires and the decider read when the two books differ, and it is the fallback if the platform is down.

**By Friday 12:00 (demo):** the check book from ball one, the away scorer's right, the over-by-over line and confer sheet, and the built comparison screen closing the match: about 12 hours for one builder (§7). **Waits:** both scorers' stored confirmation of each innings and the automatic closing of agreeing balls; a scorer from a school that is not on SCRBRD; the away scorer holding the pen; the umpire as decider.

---

## 1 · The model

### 1.1 Pen and check book

| | the pen (home scorer) | the check book (away scorer) |
|---|---|---|
| what it is | the match's book: `ball_event`, append-only | a second scorer's book: rows in `ball_event_quarantine` marked `kind = 'check'` |
| token | the leased pen, as built | none. It never claims, never takes over, never hands over |
| judged by the Laws on arrival | yes | no. It is folded only when compared |
| feeds the score, careers, records, honours, standings, the public page | yes | **never**. None of those reads names the set-aside table; that is TWO_PHONES' proof and it is reused |
| corrected by | the pad's correction while live; an amendment after | the check scorer's own correction (a void in his own book) at any time |
| blocks the official result | — | yes, while any of its rows is undecided (`ball_held`, built) |

**Why the home scorer holds the pen.** The fixture, the log and every write policy belong to the host school (AV-D4). Giving the pen to whichever scorer arrives first would make the match's record depend on a race. A fixed rule is one both scorers accept before the toss.

**Why the set-aside table and not a new one.** The comparison, the three decisions, the audit row, the separation of duties and the block on confirmation are built over that table and proved by walks. A check book is a second account that started at ball one.

### 1.2 Rules

- **C1 · One book each.** The person holding the pen cannot open the check book of the same match, and the check scorer cannot send a ball as the pen. Refusal: `one_book_each`.
- **C2 · One check book a match.** It is opened by a deliberate tap, **Keep the check book**, which writes one row saying who keeps it and for which side. The same person may carry on from another phone. If a home-side second scorer opened it and the away scorer then arrives, the away scorer's opening replaces it: the first one's balls are kept and compared up to that point, and he is told "The away side's scorer is keeping the check book now. Your balls are kept." The home school cannot keep the away scorer out by opening first.
- **C3 · The check book is never the record.** No route copies a check ball into the log except the existing release, "the pen missed this ball" (R5.2), taken by a person who kept neither book. If the pen's phone dies and nobody takes the pen over for three overs, the check book is how those overs are recovered.
- **C4 · The pen's take-over is unchanged.** A home-side check scorer may take the pen by the ordinary doors if the pen's phone lapses; his check book closes at that ball. The away scorer cannot take the pen (§2.4).
- **C5 · No name for the keeper.** Every screen says "the check book" or "the away side's scorer". The keeper may be a pupil of another school; his name is in the audit and nowhere else.

### 1.3 One scorer

Nothing is required. A match with no check book opens, scores, finishes and is confirmed exactly as today. The pen's pad says "One scorer · no check book" in the session line until someone opens one. A check book that stops at over 14 covers 14 overs; the rest is one book. Staff read which it was: "Two books · 40 overs compared" or "One book". The public reads neither (§5).

### 1.4 The paper book

Kept at the table as now. Its three jobs: the evidence when the books differ (the scorers first, then the umpires, then the decider's note: "book says 4"); the fallback in an outage (INCIDENTS: paper, then the importer); and the proof for a director who queries a result. SCRBRD does not compare it automatically.

---

## 2 · The away scorer's right

### 2.1 The account

Every scorer has an account (Kameel, 2 Dec). The away school's office gives its scorer the existing scorer role at **its own** school and team, narrowed to the fixture as scorer assignments are today. Nothing is granted at the home school: no assignment there, no row a home office has to make on a Saturday morning.

### 2.2 The rule

`check_book_may(match)` answers `'home'`, `'away'` or nothing:

- `'home'` when the caller holds `scoring.start` over the host school, team and match (the test `scoring_claim` makes today);
- `'away'` when the caller holds `scoring.start` over `match.away_school_id`, `away_team_code` and the match (the same shape as the away branch of `match_read` and of db/97);
- nothing when `away_school_id` is null and the caller is not the host's, when the match is not today's or live, or when the feature switch is off.

It tests a capability, never a role name. `scoring.start` itself is not widened: `scoring_claim`, `ball_event_insert` and every correction still test the host alone. The check book is a new, narrower door beside them.

**Who granted it.** Both schools, each by an act it already performs: the home school by naming the away school on the fixture; the away school by assigning its scorer. Neither can do the other's part. A third step, the home school approving the away scorer by name, is not recommended: the side being checked would choose its checker.

### 2.3 What he reads

| | the away scorer | held by |
|---|---|---|
| the match and its ball log | yes, as every signed-in reader of his school does (AV-D1, built) | `fixture.read` at his school |
| **both elevens for this match:** player id, the name as the team sheet has it, batting hand | **new**: `scoring_sides(match)`, for the pen-holder and the check-book keeper only, while the match is today's or live; each call logged | `check_book_may` |
| his own check-book rows, and how each was decided | **new**: his own rows only | a read policy on his own `kind = 'check'` rows |
| the over-by-over comparison | the two versions of an over **after both books have completed it** (§3.2) | the route, over his own rows and the log he may already read |
| the home squad beyond the eleven, who was withdrawn or why, any age, date of birth, limit, load, injury, note | never | unchanged (AV §4.2) |
| the pen's session, other set-aside rows, the scoring audit | never | unchanged (AV-D4) |

`scoring_sides` returns the side each coach named (not withdrawn, in batting order), the list the pen's pad already scores from. It carries no reason for an absence, so "unavailable" never crosses (PUBLIC_DATA N2). It is the team sheet the scorers are handed before the toss, and the home eleven's names reach the away school's signed-in readers from the first ball anyway (AV-D2). What is new is the minutes before that ball, for one person. It shows another school's children to him, so it is Kameel's call (Q2).

Both pads must pick from the same lists, or the comparison cannot tell "who faced". Where an end has no named side (names typed as they come in), the comparison checks what happened on each ball and says "who faced and who bowled were not compared: names were typed".

### 2.4 What he may not do

Hold the pen; take it over; correct, void or amend the match's book; finish the match; decide any difference; read the comparison of the whole match. If the home scorer never arrives, the away scorer can still keep his check book, but the match has no record until a home-side scorer takes the pen. An away scorer holding the pen waits (§7.3).

### 2.5 When it ends

- Opening the check book and reading the sides: from the start of the fixture's day until the match is finished or called off.
- Sending balls: until 24 hours after the finish, so a pad that was offline can still deliver. After that, `check_book_closed`; the balls stay on the phone and the office is told how to ask for them.
- His own rows and their decisions: readable to him for as long as the school keeps the match.
- At once, when his scorer assignment ends or his account is disabled (the capability test fails).

### 2.6 An away school that is not on SCRBRD

There is no `away_school_id`, so there is no away branch and no account to give. Until guest accounts exist (§7.3), the choices are: the home school supplies both scorers (its second scorer keeps the check book under the `'home'` branch), or one book. The record says which. This is also the fallback for the pilot (Q4).

### 2.7 A pupil scorer

A pupil who holds his school's scorer role may keep the check book, home or away, as he may already score and finish (Kameel, 4 Nov). The rules that make it safe:

- he reads the other side's eleven for the match and nothing more (§2.3);
- he decides nothing: differences go to an adult who kept neither book;
- his name never appears to the other school (C5);
- conferring happens at the scorers' table, in person. SCRBRD opens no message channel between a pupil and another school's adult.

---

## 3 · Comparing, over by over

### 3.1 What is stored

- Each check ball: one `ball_event_quarantine` row, `kind = 'check'`, the whole envelope in `body`, `submitted_epoch = 0`, the keeper as `scorer_user_id`. Append-only in practice: a correction is a void in the same book.
- The open check book: one row in `match_check_book` (match, keeper, side, device, opened, closed and why).
- **Nothing else.** "Agrees" and "differs" are derived each time by the built alignment (`alignAccounts`, with an empty shared prefix, because the check book starts at ball one). No agreement flag is stored that a later correction could leave stale.

The server's notices for a second account (db/135) and for a late ball (db/132) skip `kind = 'check'`: a check book is expected, and it must not page the office every over. The pen-holder's count of "balls from another phone" skips them too.

### 3.2 The line on each pad

At the end of an over the pad asks once, on its ordinary sync tick (polling, no hub), for the overs since it last asked. The server answers for an over **only when both books have completed it**, or the innings has ended in both. Neither scorer can read the other's ball before he has entered his own.

| state | the session line (text and an icon, never colour alone) | tap |
|---|---|---|
| both complete, every ball agrees | "Over 12 · books agree" | none |
| both complete, something differs | "Over 12 · books differ · Confer" | opens the sheet; 44 px |
| the other book is more than one over behind | "Over 12 · waiting for the other book" | none |
| differences left behind | "2 overs differ" stays beside the current line | opens the list |
| no check book | "One scorer · no check book" (the pen's pad only) | none |
| the check pad offline | "Check book saved on this phone · 14 to send" | none |

The keys are never locked and no sheet opens by itself. The line changes only at an over's end, so nothing moves under a finger.

### 3.3 The confer sheet

Title: "Over 12: the two books differ". One row per ball that differs, in the comparison's existing words, which name no player:

> 12.3 · this book: 4 runs · the other book: 6 runs
> 12.5 · this book: wide · the other book: no ball here
> 12.6 · who bowled differs

Where one book has an extra delivery and the count has slipped, the alignment's drift line is shown: "From 12.4 the books stop lining up. Check the number of balls in this over."

Buttons: **Correct my book** (opens the pad's own correction on that ball: for the pen an ordinary live correction, for the check book a void and a re-entry in his own book) and **Leave it for now**. Whichever scorer was wrong fixes his own book; nobody edits the other's. At the next tick the line reads "books agree".

If they cannot agree they ask the umpires at the next break, as the Laws direct, and the scorer the umpire rules against corrects his own book. The umpire needs no device for this. A difference neither will correct stays open and goes to the decider after the match (§3.5).

### 3.4 The end of an innings

At the innings' end the line becomes a summary: "Innings 1 · 120 balls · books agree" or "Innings 1 · 3 balls differ · confer before the next innings starts". In the Friday build this is derived and blocks nothing.

**Both scorers confirming** (slice 2, after the pilot). Each scorer taps **Confirm innings** on a screen showing his own totals (runs, wickets, overs, extras) against the other book's. Each confirmation is a stored row pinned to the log's head, as an official confirmation is (OFFICIAL_RESULT D1), so a later correction makes it stale by itself. When both have confirmed and nothing differs, the innings' agreeing check rows close automatically as `agreed`: identical content is not a decision, so no decider is needed, no ball is written, and one audit row records the count. What differs stays open.

### 3.5 Settling a difference after the match

TWO_PHONES R5 and R6, word for word:

1. **Pen stands**: the check ball is rejected, the pen's ball named, a note kept.
2. **The pen missed this ball**: released into the log by the existing path.
3. **The check book was right**: an amendment of the pen's ball, requested and approved by two different people; never a swap.

The decider holds `scoring.amend.approve` over the match and kept neither book. In the Friday build he also closes the agreeing rows in the built one tap ("Pen stands for the 238 that agree"). Each decision writes the built audit row.

**The decider is the home school's**, because the approval capability is tested at the host.

---

## 4 · What the umpire, the director and the public see

Kameel's decision of 2 Dec stands as given (umpires confirm and publish; the director acknowledges or queries within 48 hours; staff then see Pending; the public sees Provisional until he acknowledges). This design adds one line to each screen and one block.

- **The block.** `match_confirmable` already refuses while any set-aside row is undecided (`ball_held`). A check ball is a set-aside row, so **the umpire cannot confirm while the books differ**, and in the Friday build not until the agreeing rows are closed either. No change to db/114.
- **The umpire's confirm screen:** "Scorers' books: two books · all balls agree", or "Scorers' books: 3 balls differ · to be decided before you can confirm", or "Scorers' books: one book". No ball, no player, no scorer named.
- **The home director,** acknowledging: the same line, and the audit of each decision (who decided, the note). **The away director:** the same line and the count of decisions, not the home school's audit (AV-D4); his door is the query.
- **Staff labels:** "Provisional · the scorers' books are still being compared", distinct from the built "22 balls from a second phone await review".
- **The public and parents:** "Provisional", then the official words, exactly as today. They are never told a check book exists, that the books differed, or who scored (TWO_PHONES decision 5; PUBLIC_DATA is unchanged and needs no new row).

The lines on the umpire's and directors' screens land with the build of the 2 Dec decision, not on Friday (§7.2).

---

## 5 · What never happens

1. A check ball in `ball_event`, except by a release taken by a person who kept neither book; a check ball in any figure or public response.
2. The away scorer holding the pen, or writing, voiding or amending the match's book.
3. Either scorer deciding a difference, or reading the other's version of an over he has not completed.
4. The away scorer reading anything of a home child beyond the eleven's names and batting hands for this match.
5. A keeper's name shown to the other school; a check book, a difference or a scorer on a public page or a lock screen.
6. A result confirmed while a check ball is undecided; a match held up because no second scorer came.

---

## 6 · The build

### 6.1 The migration: `db/183_check_book.sql` (hand-written; after db/181 and db/182)

- `ball_event_quarantine.kind text NOT NULL DEFAULT 'late' CHECK (kind IN ('late','check'))`. Every existing row is `'late'`.
- `match_check_book` (id, match, school of the match, keeper, side `home|away`, device, opened_at, closed_at, closed_why); one open row a match (partial unique index); RLS on, no direct write.
- `check_book_may(match)`; `check_book_open(match, device)` (C1, C2, one audit row); `check_book_close(match)`; `scoring_sides(match)` (writes `access_log`). All SECURITY DEFINER, search path pinned, executable by the application role alone (db/136's grant loop).
- Two added policies on the set-aside table, beside the existing ones, which do not move: insert of `kind = 'check'` by the open keeper, own user, own device; select of one's own `kind = 'check'` rows.
- `second_account_notice()`, `second_account_waiting()` and the late-ball notice re-created to skip `kind = 'check'`.
- The paste-kit entry in `DEPLOYING.md`. `db/SHIPPED.sha256` stays with the lead.

### 6.2 Routes

- `POST /api/matches/:id/check-book/open`, `.../close`.
- `GET /api/matches/:id/check-book/sides`.
- `GET /api/matches/:id/check-book/overs?innings=&from=`: per over `agree | differ | waiting`, and for a differing over the aligned rows in the comparison's words. It runs under the caller's own policies: the pen-holder reads the set-aside rows by the host's policy, the keeper by the new own-rows policy.
- `POST /api/matches/:id/events`, one branch **before** the lease check: an envelope marked `book: "check"` from the open keeper is held as `kind = 'check'` and answered in its own bucket, `checkBook`, never in `quarantined`. Anything else is judged exactly as today. With the switch off, the branch refuses and no line of the pen's path has changed.
- `GET /api/matches/:id/second-account`: groups by device **and** kind, and names a check book by its role words.

### 6.3 The pad and the sync engine

- `packages/sync`: a check mode. The engine never attaches or claims; it flushes its outbox with `book: "check"` and epoch 0, and treats `checkBook` answers as delivered. Everything else (outbox, idempotency, retries, offline) is the one engine.
- Entry: **Keep the check book** on the other-phone screen (beside "Take over scoring", shown when `check_book_may` answers), and on the away side's fixture page, which today has no door to a pad.
- Sides from `scoring_sides`; the session line and the confer sheet of §3; the innings summary line.
- The floors stand: 12 px, 44 px, reduced motion, no colour-only state. `interface-review` and `break-ui` before merge.

### 6.4 Proofs

**db/99, a new section:**
- an away scorer: `check_book_may` says `away`; `scoring_claim` and a direct `ball_event` insert are still refused;
- a user of a third school, a spectator, a parent: nothing;
- the pen-holder opening the check book: `one_book_each`;
- an away opening replaces a home-side one, and the first keeper's rows remain;
- the keeper selects his own check rows and none of anyone else's; an away keeper selects no `scoring_session`, `scoring_audit` or `'late'` row;
- `scoring_sides` returns only id, name and batting hand, writes its `access_log` row, and refuses when the match is finished;
- a `kind = 'check'` insert raises no notice and does not move `second_account_waiting`;
- `match_confirmable` says `ball_held` while one check row is open and not after;
- no view or function that feeds a figure names the set-aside table (the existing check, re-run);
- every new function is a pinned definer, not PUBLIC.

**Walk `tools/smoke-browser-check-book.mjs`, two phones, two schools:** the home scorer claims and scores; the away scorer opens the check book on a second phone and scores the same balls; after each over both lines read "books agree"; in over 3 the away scorer enters 6 where the pen has 4: both lines read "books differ", the sheet shows the ball with no name in it, the away scorer corrects his book, both read "agree"; in over 5 a difference is left; the check pad goes offline for an over and catches up; the match is finished; the score, the scorecard and the public page equal a run with no check book at all; confirmation is refused `ball_held`; a director who kept neither book closes the agreeing rows in one tap and decides the one difference; confirmation is then allowed; the away scorer reads that decision and its note; the public page says "Provisional" and nothing else throughout.

**Unchanged and green:** the two-phones, second-account, takeover, handover and crash walks, and the sync fixture suite.

**Seed (demo only, db/98):** make the seeded fixture a shared one (the second seed school as `away_school_id`) and add a scorer at that school, one adult and one pupil.

---

## 7 · Slices

### 7.1 By Friday 4 Dec, 12:00, on the demo site

One builder, one branch, pushed after each step. Built in this order, so a stop at any point leaves something whole.

| step | what | size | risk |
|---|---|---|---|
| F1 | db/183 and its db/99 section | 2.5 h | medium: hand-written RLS, but only added policies and new functions; nothing existing is replaced except three notice functions |
| F2 | the events branch and the engine's check mode; the existing walks green unchanged | 3 h | **high**: it is on the ball-write path. The proof is that every existing walk passes untouched and the branch is first and switch-gated |
| F3 | open/close, sides, the pad's entry and "Keep the check book" | 2 h | medium |
| F4 | the overs route, the session line, the confer sheet | 2.5 h | medium: reuses the built alignment; one fold of the match per over per pad |
| F5 | the comparison screen's grouping and words; the seed; the walk | 2 h | low |

**Cut line.** If F4 runs late, the confer sheet goes and the line alone ships ("books differ", no detail); the scorers compare at the table. F1, F2, F3 and the walk are the minimum that is honestly "two scorers on SCRBRD".

**Production on Saturday 5 Dec** only if, by Friday evening: the walk and db/99 are green on the production schema's copy, a second reviewer has reviewed the diff for security, and the feature switch is proved off-by-default (set on the demo service only, as the demo's name setting is). With the switch off, production behaves exactly as today. A known cost if it is on: until slice 2, a director who kept neither book must close the agreeing rows before the umpire can confirm.

### 7.2 Slice 2: the first week after the pilot

Both scorers' stored innings confirmations and the automatic closing of agreeing rows (§3.4); the books line on the umpire's and directors' screens (§4), with the 2 Dec decision's build; the staff label's words; a full-length proof (two innings of 50 overs) of the comparison's speed.

### 7.3 Later, each needing a decision or a design

- **A scorer from a school that is not on SCRBRD:** an account with no school and a per-match grant from the home office, on the pattern of the Pilot Match's guest scorers (PILOT_MATCH_PHASE2 R1).
- **The away scorer holding the pen** when the home side has no scorer: it widens who may write another school's log, which AV-D4 kept closed.
- **The umpire as a decider** (Q3): a capability for the match's appointed umpire.
- **Handing the check book to another person mid-match;** matching typed names between two pads.

---

## 8 · Questions for Kameel

1. **Is the away scorer's right his own school's scorer assignment plus the shared fixture, with no approval by the home school?** *Recommended: yes.* The alternative, the home school approving him by name, lets the side being checked choose its checker and adds a Saturday-morning task.

**Kameel's answer (2–3 Dec 2026):** The away scorer's right is their own school's appointment plus the shared fixture.
2. **May the away scorer, a pupil included, read the home eleven's names and batting hands for that match on the day, before the first ball?** *Recommended: yes.* It is the team sheet scorers are handed at the toss; nothing else of the home squad opens. It is asked because it shows another school's children to one more person.

**Kameel's answer (2–3 Dec 2026):** The away scorer, a pupil included, sees the home XI for that match on the day.
3. **Who settles a difference left after the match?** *Recommended: for Friday and the pilot, the home school's approver who kept neither book, as built, with the away scorer shown each decision and the away director able to query; after the pilot, the match's umpire joins the deciders.* The alternative, both schools signing each decision, stalls every weekend (OFFICIAL_RESULT D2's reasoning).

**Kameel's answer (2–3 Dec 2026):** "The umpire settles."

**Kameel's answer (2–3 Dec 2026), on coach-umpires:** "A team coach will more than often also be the match umpire". His decision: either appointed umpire may confirm and settle; staff see "also coach of…" (never public); the other school's director or the other umpire may query.
4. **On Saturday, if the switch is proved, who keeps the check book at the pilot?** *Recommended: the opponent's scorer if that school is on SCRBRD with an account by Friday; otherwise the home school's standby scorer keeps it, and the record says both books were the home side's.* A school not on SCRBRD gets a proper door after the pilot (§7.3).

**Kameel's answer (2–3 Dec 2026):** On Saturday, the opponent's scorer keeps the check book, else Westville's.

### Decisions on the build

**Kameel's answer (2–3 Dec 2026), on differences (§3.3):** "At the end of every over, scorers should settle differences. If differences are waived and unsettled, scoring shall continue but should be flagged with umpires at the next drinks break, dismissal or length stoppage in play to be resolved."

**Kameel's answer (2–3 Dec 2026), on the three calls K1–K3 put to him on db/183:** "All as recommended".

- **K1.** The director confirms when the umpire settles by adding or amending a ball.
- **K2.** The umpire is fixed at the finish, and the platform reassigns, logged.
- **K3.** The confer card opens only on a tap.

## 9 · Assumptions for the builder to confirm

- **A1.** The built alignment folds a void inside a second account, so a check scorer's correction reads as corrected. If it does not, F4 adds it to the fold of the second book only.
- **A2.** The away side's fixture page can open the pad for a match another school hosts once `check_book_may` answers; the pad's own gate today tests the host.
- **A3.** The pen's pad reads the away side's named eleven today. If it does not, it takes both sides from `scoring_sides` too, so both pads always pick from one list.
- **A4.** The check pad's correction emits the same void event when unattached as it does when attached.
- **A5.** A server feature switch exists that a route can read per request; if not, an environment setting on the service, as the demo's name setting is.
