# When a scorer is missing on match day

**Status:** decided. Written 11 Dec 2026 (Opus) at Kameel's ask of the same day; built in the same PR (#479): db/195, the API, the pad and the screens (§8).
**Decided (Kameel, 11 Dec 2026, 13:15 SAST, from the board):** "Accept all eight as recommended". Each of §6's eight questions is decided as recommended, word for word (D1 to D8 in §6), and every point marked *Recommendation* in this document stands as decided.
**Kameel's words (11 Dec 2026):** "whether or not there is an away team scorer - all data scored will be relevant for both the home and away teams. there might be for some reason that only one scorer will be available on a match day. we need to also state in the pre-match if one scorer is not available and that should not block the match from starting. Both scorers not available should have it's no set of questions and scenarios posed."
**Builds on:** `docs/design/SECOND_SCORER.md` (the check book, db/183; Kameel's answers of 2–3 Dec), `docs/design/OFFICIAL_RESULT.md` (D5, D6; "Decided 2 Dec 2026", db/182), `docs/design/SCRBRD-120_scorebook_importer.md` (§2.6, §4), `docs/design/SCRBRD-136-137_away_visibility.md` (AV-D1, AV-D4), db/34 (duty authority), `packages/policy/src/roles.mjs` (scorer, official, coach) and `packages/policy/test/separation.test.mjs`.
**Names:** none. "The home scorer", "the away scorer", "the home coach".

---

## 0 · In one page

**One book is the record for both sides, as built.** A match has one log, the host's. The away school reads every ball of it (AV-D1), and the away boys' figures, careers and stats come from it exactly as the home boys' do. Who scored it, home or away, changes nothing about whose data it is. Kameel's first sentence is already true of the model; this design keeps it true when the scorer is the away side's.

**One scorer.** The match runs on one book. Nothing waits for a second scorer, and nothing is blocked: no check book means no check rows, so the result's `ball_held` block never arises. Pre-match says plainly which side has no scorer, in the places coaches, the umpire and the director already look. A second scorer who arrives late keeps the check book from the next over.

**The one real gap:** if only the **away** scorer comes, he cannot hold the pen today (SECOND_SCORER §2.4 and §7.3; AV-D4 keeps the host's log written by the host). Kameel's brief ("only one scorer ... from either school") needs that door opened. That is Q1, and the only part of this design that needs a migration.

**No scorer at all.** In order: a stand-in appointed on the day (built, db/34); the coach scores (built); the paper book, then the importer (built, SCRBRD-120). The umpire does not score. "Result only" is not a new path. Meanwhile the public page and the families read "No live score for this match", not "Scheduled".

---

## 1 · One scorer

### 1.1 Only the home scorer (built; words only)

As SECOND_SCORER §1.3 has it, and db/183 built it:

- The pen's pad reads **"One scorer · no check book"** (`apps/web/src/lib/checkBook.js`) until someone opens one.
- **The check book with one book.** There are no `kind = 'check'` rows, so there is nothing to compare, settle or decide; `check_book_flags()` is empty; `match_confirmable()` never says `ball_held` for a check reason. The umpire's confirm screen reads **"Scorers' books: one book"** (SECOND_SCORER §4). The record says "One book"; the public reads neither (§4 there).
- **A check book that stops** (the away scorer leaves at tea): what was compared stays compared. *Recommendation:* when the keeper closes his book (`check_book_close`, built) or his pad has sent nothing for two overs, the pen's line reads **"One scorer from over 31 · check book stopped"** rather than "waiting for the other book" for the rest of the match. Derived, no storage.

### 1.2 Only the away scorer (Q1; needs a migration)

Today the away scorer may keep a check book but may not hold the pen, and "the match has no record until a home-side scorer takes the pen" (SECOND_SCORER §2.4). With no home scorer, that leaves the coach, the paper book, or nothing.

*Recommendation (Q1):* the away scorer may take the pen when **no home-side pen is held at the scheduled start**, the fixture is today's, and `check_book_may()` already answers `'away'` for him (his own school's scorer appointment plus the shared fixture: Kameel's Q1 of 2 Dec). No approval by the home school, so nothing can block the start. In detail:

- The log stays the host's (`ball_event.school_id`, the host's policies). Only who may write it widens, by one "away pen" branch in `scoring_claim()`, the `ball_event` insert and the live correction, each testing the same away condition as `check_book_may()`. `scoring.start` itself is not widened.
- He reads both elevens through `scoring_sides()` (built, Kameel's Q2 of 2 Dec). Nothing else of the home school opens to him: not the scoring audit, not the set-aside rows beyond his own, not the amendments (AV-D4 otherwise stands).
- The home coach and the home director are told in the app at once: "The away side's scorer is keeping the book" (kind `fixture`, no name: SECOND_SCORER C5).
- **The pen stays with him for the match.** A home scorer who arrives late keeps the check book under the `'home'` branch (built). Moving the pen mid-match invites a race; the ordinary handover (both agree, at an innings break) remains possible.
- **The finish** stays as built: a coach, the director of sport or the sports admin at the host (db/171: the scorer does not finish). After the finish he files nothing; corrections go through the home school's amendment path, and differences to the umpire (Kameel, Q3 of 2 Dec).
- **A pupil** away scorer may hold it, as he may already score (Kameel, 4 Nov) and keep the check book (SECOND_SCORER §2.7).

The alternative, the home coach tapping "Let the away scorer score", keeps the host in charge of its log but puts a person and a tap between the away scorer and the first ball, which is the block Kameel ruled out.

### 1.3 The second scorer joins late

*Recommendation (Q3):* yes, from the **start of the next over**, never mid-over. His check pad takes the score so far from the log he already reads (AV-D1) and scores on from there. The comparison starts at his first over: earlier overs are "one book", not "waiting for the other book". Staff read **"Two books from over 14 · 26 overs compared"**. Derived from his first check ball; no schema. An away scorer arriving replaces a home-side keeper as C2 already does.

### 1.4 What the umpires are told

At the toss, in person, as the Laws ask umpires and scorers to meet before the match: the coach or the scorer tells them "one scorer, home" (or away). On SCRBRD the umpire reads the same line as everyone (§3) in the duty roster, and **"Scorers' books: one book"** on his confirm screen. One book changes nothing in his settling: there is nothing to settle at drinks (Kameel, 23:25 on 2 Dec), and he confirms on the one book.

---

## 2 · No scorer at all: the scenarios

| | scenario | as built | *Recommendation* |
|---|---|---|---|
| A | **A stand-in, appointed on the day** (a teacher, a parent, a pupil not playing) | db/34: the office links a scorer duty for **this fixture only** to any account; the assignment is the duty's authority and nothing more, and ends with it | **First resort.** Minutes, not a new path. The stand-in is a scorer like any other: his book is the record, and he does not finish. Needs someone with `user.role.assign` reachable on the day (A3) |
| B | **The coach scores** | the coach holds `scoring.start`, `scoring.edit`, `scoring.finalise` (roles.mjs) | **Allowed.** The separation still holds where it matters: his balls make him a hand on the log, so he cannot confirm or acknowledge the result (D5's row check, `you_wrote_this_log`). He may still finish the match (db/171 tests the role, not the row): Q4 asks whether to keep that |
| C | **The umpire scores** | the `official` role holds no scoring capability; `separation.test.mjs`: "the official officiates and does not score" | **No.** The umpire is the one who confirms (2 Dec). An umpire who scored could not confirm his own match. A coach who is also the appointed umpire (Kameel, 23:35 on 2 Dec) may score only as the coach, on a day he is not standing; then the **other** umpire confirms, or the director where there is none (A4) |
| D | **The paper book, then the importer** | SCRBRD-120 phase 1 (by hand) built: a summary per innings, typed by a scorer or coach, confirmed by a second person (the director of sport for a friendly, `scoring.import.confirm`); the commit completes the match | **The fallback whenever nobody can score on a phone.** Honest about what a book holds: figures, extras, fall of wickets; no wagon wheel, no spell, no live board (§2.7 there). The bowling figures feed the workload record (§3 there). Two catches: the module `scorebook_import` is **off by default per school** (Q7), and the director who confirms the import may not then acknowledge the result (D5 lists the import's confirmer): the principal does |
| E | **Not scored, result only** | no "result only" path; `match_result_decision` is an organiser's decision (a walkover), not a score | **Not a new path.** If the book has only totals, import those (each innings' total, wickets, overs) and leave the rest empty (A5). Careers then carry nothing for that match, which is true. Q6 asks Kameel to accept that, because a boy's bowling that day is then missing from his workload: the bowling analysis is the one part worth typing in even when nothing else is |
| F | **What the public page and families see meanwhile** | the public page polls from an hour before the start to twelve hours after; with no ball it still says the match is scheduled | *Recommendation (Q5):* from one hour after the start, with no ball and no pen, the public page and the family screens read **"No live score for this match"**. It is true whether the cause is no scorer or rain. After an import: the figures, "Provisional", then the official words, as for any match. Never "no scorer", never why |

**Part-way through.** The scorer leaves at tea: the coach takes the pen by the ordinary take-over (built), or the rest goes to paper. An innings is live-scored or imported, never both (SCRBRD-120 §2.6): a half-scored innings is finished on the pad from the book; a whole later innings may be imported.

---

## 3 · Pre-match: where it is said

One derived line, **"Scorers"**, with the same words everywhere. No new screen; no new table.

| the line | when |
|---|---|
| "Scorers: home and away" | a home pen or scorer duty on record, and an away check book open |
| "Scorers: home only · one book" | home on record; no away check book by the start |
| "Scorers: away only · one book" | only if Q1 is yes: the away scorer holds the pen |
| "Scorers: home on record · away not yet" | before the start, before the away scorer opens his book |
| "No one is scoring on SCRBRD · keep the paper book" | from the start, no pen held |

It never blocks: no step waits on it, nothing is greyed out, the toss is never behind it.

Where it is shown, all existing places:

1. **The pen's pad, set-up steps** (`apps/web/src/scorer/setup.jsx`): one line above the toss, not a step to tick: "Only you are scoring today · one book. The match can start."
2. **The duty roster** (`views/duties.jsx`, the "Scoring session" slot), read on the Match Centre's duty block and the director's readiness overview (`ReadinessOverview.jsx`), and by the umpire where his signed-in reads reach it (db/166; A2).
3. **The coach's cockpit**, "The day" (`views/cockpit/CoachTab.jsx`), which already says "Umpires: … · no scorer on record". The home coach's queue keeps S8's "No scorer on record for Sat 12 Dec" days before (built); at the start with no pen held, that row reads "No one is scoring on SCRBRD · keep the paper book".
4. **The umpire's confirm screen and the director's acknowledgement**: "Scorers' books: one book" (SECOND_SCORER §4).

Who is told: the home and away coaches, the umpire and the director, each by reading their own screen. *Recommendation (Q2):* derived, not declared. Nobody has to tap "the away side has no scorer"; the line says so from what is on record, and a check book opened later corrects it by itself. A declared statement needs a stored row (a function, so a migration) and can go stale. No push for one scorer: it is a normal match.

Before the away scorer opens his book, SCRBRD cannot know he is there: his authority is his own school's assignment and no duty row exists at the host (db/08 derives `match_official.school_id` from the match). Hence "away not yet" until he taps **Keep the check book**.

---

## 4 · What changes

**Slice 1 · no schema** (a Sonnet or Opus builder; the pad and the check pad are Opus's):

- the "Scorers" line and its five wordings, in the four places of §3, derived from duties, the pen's session and `check_book_state()`;
- the late joiner: the check pad starting at an over's start from the log; the overs route and the session line comparing from his first over (§1.3);
- "check book stopped" on the pen's line (§1.1);
- "No live score for this match" on the public page and the family screens (§2 F);
- the stand-in path named on the coach's S8 row: "Ask the office to appoint a scorer for this fixture".

**Slice 2 · only if Q1 is yes** (Opus; a hand-written migration on the ball-write path, with a security review): the away-pen branch in `scoring_claim()`, the `ball_event` insert policy and the live correction; the notice to the home coach and director; db/99 proofs (an away scorer claims only with no home pen at the start; a third school, a parent, a spectator cannot; a home scorer arriving gets the check book, not the pen; nothing of AV-D4's tables opens beyond his own rows); a two-school walk where the away scorer scores the whole match and both schools' careers read it.

**Stays as built:** one log per match, the host's; AV-D1 and AV-D2; the check book and its rules C1–C5; the umpire settles and confirms; the director acknowledges or queries in 48 hours; D5's row check; db/171's finish; the importer and its two people; PUBLIC_DATA unchanged.

---

## 5 · What never happens

1. A match held back because a second scorer, or any scorer, did not come.
2. The umpire scoring; anyone who scored confirming or acknowledging the result.
3. A scorer's name, or "no scorer", on a public page or a lock screen.
4. An innings both live-scored and imported.
5. The away scorer reading anything of the home school beyond the two elevens for the match.

---

## 6 · Questions for Kameel, and his decisions

Kameel, 11 Dec 2026, 13:15 SAST, from the board: "Accept all eight as recommended". Each decision is the recommendation, word for word.

1. **May the away scorer hold the pen when no home-side scorer is there?** *Recommended: yes, when no home pen is held at the scheduled start, with no home approval; the home coach and director are told; he keeps the pen for the match, and a home scorer arriving keeps the check book.* It widens who writes another school's log, which AV-D4 kept closed, so it is asked. Without it, an away-only match goes to the coach or to paper.
   **Decided (D1):** yes, when no home pen is held at the scheduled start, with no home approval; the home coach and director are told; he keeps the pen for the match, and a home scorer arriving keeps the check book.
   *Note (D1), decided by Kameel, 11 Dec 2026, 17:37, from the board:* "His reach ends when he hands the pen back". Once the away scorer hands the pen back to a home scorer, `scoring_away_pen_mine` and every reach it grants end for that match. He cannot take the pen again, even if the home pen lapses, unless he is appointed again. (Built in db/195: `match_away_pen.handed_back_at`, set by a trigger the moment the session passes from him to anyone else; proved in db/99 §172.) Pending Kameel's call C5 (recommended yes): putting the pen down himself, with nobody taking it after him, is handing it back too; built in db/195's trigger, proved in §172 (release), in its own commit so it can be dropped.
2. **Is the pre-match "one scorer" statement derived from what is on record, or declared by someone?** *Recommended: derived.* No tap, no migration, never stale.
   **Decided (D2):** derived.
3. **May a second scorer join late?** *Recommended: yes, from the start of the next over; the comparison starts there and the record says "Two books from over 14".*
   **Decided (D3):** yes, from the start of the next over; the comparison starts there and the record says "Two books from over 14".
4. **When the coach scores, may he also finish the match?** *Recommended: yes.* The finish only ends scoring; the umpire's confirmation and the director's acknowledgement, neither of whom may be a hand on the log, are the independent checks. Requiring a second coach would leave a lower side's match unfinishable. The umpire does not score (as built).
   **Decided (D4):** yes.
5. **What do the public and families read when nobody scores live?** *Recommended: "No live score for this match", from an hour after the start; then the imported result as "Provisional", then official.*
   **Decided (D5):** "No live score for this match", from an hour after the start; then the imported result as "Provisional", then official.
6. **Is "result only" acceptable for a match nobody scored, knowing the boys' bowling that day is then missing from their workload?** *Recommended: no new path; import the book, and at the least the bowling analysis; totals only as a last resort.*
   **Decided (D6):** no new path; import the book, and at the least the bowling analysis; totals only as a last resort.
7. **Should the scorebook importer be switched on for every pilot school now?** It is off by default per school; without it, the paper fallback has no way back into SCRBRD. *Recommended: yes, the by-hand importer, before the next fixture; the photo reader stays off until the information officer signs.*
   **Decided (D7):** yes, the by-hand importer, before the next fixture; the photo reader stays off until the information officer signs.
8. **Who imports when only the away side kept the paper book?** *Recommended: the home school, as built; the home coach photographs the book at the ground before the away side leaves.* The away school importing into another school's match would send photos of children's names across schools.
   **Decided (D8):** the home school, as built; the home coach photographs the book at the ground before the away side leaves.

---

## 7 · For the builder to confirm

- **A1.** The check pad can start from a non-zero state read from the log (slice 1, §1.3); if not, the late joiner waits for the next innings.
- **A2.** The umpire's signed-in reads (db/166) reach the duty roster's scoring slot; if not, his line is the confirm screen's alone.
- **A3.** Who holds `user.role.assign` with `app_may_grant('scorer')` at a pilot school on a Saturday (the office, the director of sport); the S8 row names that role.
- **A4.** Where an appointed umpire is on SCRBRD but refused `you_wrote_this_log` and no other umpire is, the director may confirm and acknowledge in one (db/182 says so only for "no umpire on SCRBRD").
- **A5.** The importer accepts a card with totals and no batting or bowling rows.

---

## 8 · As built (PR #479, 11 Dec 2026)

Built to the decisions above, for the match-day rehearsal of Wed 16 Dec. The answers to §7:

- **A1** yes: the check pad starts from the log (D3). **A2**: the umpire reads the line through `GET /api/matches/:id/scorers` (db/195 `match_scorers()` answers the appointed umpire), not through the duty roster's reads. **A3**: the office or the director of sport (`user.role.assign` with `app_may_grant('scorer')`); the S8 row says "Ask the office to appoint a scorer for this fixture". **A4** and **A5** are unchanged and untested here: confirmed by reading db/182 and the importer only.

**db/195** (`db/195_scorer_missing.sql`). What needed schema, and why:

- D1, the away pen: `match_away_pen` (one row a match, who took the pen; "he keeps it for the match" needs it remembered), `scoring_away_pen_mine/may/take()`, `scoring_pen_can()` and `scoring_away_pen_toss()`; one test patched in each session function (`app_can()` at the host becomes `scoring_pen_can()`; not the pad resume, which the away pen does not get), and three permissive policies beside the built ones (the log's insert, the set-aside insert, his own session's read). `match_toss` is the generator's and is not widened: the toss goes through its own definer, to the away pen alone (not to one who only may take it), and never over a toss the host recorded (the review of 11 Dec). His claim takes the session row before the match row, as a home claim does, so a home claim and his at the start never deadlock: the second reads `lease_active`.
- D2, the line, is derived as decided, but who keeps the check book is readable by its keeper alone and whether a pen is held by the host's readers alone, so the line is a definer (`match_scorers()`): no tap, no table, never stale. The design said "no migration"; the read needs one function, nothing stored.
- D5, "No live score", turns on "no pen held", which neither the public nor a family may read: `match_no_live_score()` answers the one boolean.

**The API.** `GET /api/matches/:id/scorers` (the line, the books, whether the caller may take the away pen); the toss route's away-pen door; `books` on the official read; `no_live_score` on the fixture read; `noLiveScore` on the public header; the check book's overs read compares a late book from where it joined (`fromSeq` on each of its events) and says when the check book stopped.

**The screens.** The "Scorers" line above the toss on the pen's pad ("Only you are scoring today · one book. The match can start."), under the duty roster's scoring slot, and in the coach's "The day"; "Scorers' books: one book" (or two) on the umpire's confirm sheet and the director's acknowledgement; the coach's S8 row names the stand-in path and, from the start with no pen held, "No one is scoring on SCRBRD · keep the paper book"; "No live score for this match" on the match card the public page and the family screens draw; "Take the pen" for the away scorer (the one door into the pad, CRI-1.4); the late check pad waits for the over in play to end and joins from the next (it saves where it joined with its log and marks the log's events sent, so a reload never sends them as his; a keeper from ball one on a fresh phone is not late); the pen's line "One scorer from over 31 · check book stopped".

**Not built here.** D7 is a switch the platform sets in the app (the by-hand importer on for each pilot school before the next fixture; the photo reader off). The director's readiness overview shows the S8 row, not the line itself. Staff other than the two scorers read "two books", not "from over 14".

**Proof.** db/99 §172 (falsified five times, the fifth the hand-back, probe A); `packages/policy` `penRefusal()` and its separation tests (the umpire, the away scorer while a home pen is held, a parent, a pupil); `apps/web/test/scorers.test.mjs`; `services/api/write/check-book.test.mjs`; `tools/smoke-browser-scorer-missing.mjs`.
