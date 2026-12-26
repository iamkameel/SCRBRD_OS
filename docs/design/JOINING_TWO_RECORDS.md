# Joining two records of one boy

Design for Kameel's review, 26 Dec 2026. Status: **proposed; nothing is built.** Asked for by Kameel on 26 Dec 2026.

**Kameel, 25 Dec 2026:** "Two boys with the same name should never have one joint record… governed by the identity number." So a join exists for one case only: one boy who was entered twice. It must never be able to make one record of two boys.

**Read for this:** `IDENTITY_NUMBERS.md`, `db/223`, `db/232`, `ACCOUNT_LIFECYCLE.md` §3, §4, §6, `REDATING.md`, `GA-I36_corrections_everywhere.md`, `PUBLIC_DATA.md`, `SAFEGUARDING_DSO.md` §1 to §4, the definition of a data event in `INCIDENTS_AND_BREACHES.md` §2 and §3.1, and every `REFERENCES player(id)` in `db/`. Nothing else was read; §11 lists what the builder's map must confirm.

**This is not legal advice.** Every child, parent and school in this document is invented.

---

## 0 · In one page

**The problem.** Sipho Dlamini is on Riverside High's roster twice: once as "S. Dlamini", added in 2025, and once as "Sipho Dhlamini", added this year. Since db/223 and db/232 a new second record under one number is refused, but nothing joins the two already there. His runs are split. His mother sees half of him. A restriction on one record does not hold on the other.

**What a join does.**

1. **It says, once, that two records at one school are one boy.** One is kept. The other is closed: nothing new can land on it.
2. **Nothing that was recorded moves.** Every ball, team sheet, note, consent and log line stays on the record it was written on, under the id it was written with. A finished match's book replays to the same result and the same signed record, because no row of it is touched.
3. **Everything read about him is read across both.** His totals, his file, his honours and his mother's view are one boy's from the next page load.
4. **Whatever protects him holds on both at once.** A name kept off public pages, an open injury, a parent who was removed, a bowling limit: the stricter of the two stands, on both records, from the moment of the join.
5. **Two people.** One of the office asks; a second person decides. Each sees the two records side by side.
6. **The proof is his identity number**, seen on his document and found by the system on both records. A name, a birthday and a face are never enough.
7. **It can be undone exactly,** because nothing moved. What happened after the join is listed for a person to sort (§5).

**What a join never does.**

- Never joins on a name, a birthday, or both. No number, no join.
- Never joins records at two schools. Matching between schools stays off (IDENTITY_NUMBERS Q11).
- Never moves, copies, edits or deletes a ball, a team sheet, a consent or a log line. Never deletes the old record.
- Never makes a public page show more than it showed before. A join can only take a name off.
- Never tells anyone but the safeguarding officer that a concern exists, by a refusal, a delay or a different screen (§6).
- Never proposes itself. No list of "boys who look alike" is drawn from names.
- Never runs on more than one pair at a time.

**Questions for Kameel** (each with my recommendation, in §10): Q1 no number, no join, ever? · Q2 the second person: another of the office or sport staff, never the asker, never his own parent? · Q3 a linked parent must say yes first? · Q4 nothing moves, the old record is closed and read through? · Q5 both records in one match: always refused until the book is corrected? · Q6 first slice: only "these two are one boy", close the old one, protections on both, and undo? · Q7 the kept side's coach may read notes written on the old record?

---

## 1 · Who asks, who decides, what they see

**Where it starts.** Only from a number. Two doors, both built by db/232:

- the office's list "Numbers to check with the family", where the sealing found one number on two boys (`check_state = 'duplicate'`, `same_as`);
- the refusal at Add a player, the import and the profile: "A boy with this number is already on the roster: S. Dlamini, U15A" (`number_twice`). Today that is a dead end. It gains one button: "Is this the same boy? Ask to join them."

**Who asks.** An office person at the school (`player_born_office(school)`, as for a date of birth). She picks which record is kept. If exactly one of the two is enrolled, that one is kept; the screen does not offer the other.

**Who decides.** A second person who may keep a boy's record at that school (`player.profile.manage`: the school office, the sport office, the director of sport), who is not the asker. Neither may be the boy's own guardian on either record (db/173's rule). A school with only one such person cannot join until it has two (Q2).

**The proof.** All of these, checked by the system, not by eye:

| # | what must be true | how it is known |
|---|---|---|
| P1 | **One number on both records.** Either the sealing found the same number on both (`same_as`), or the decider types the number from his document on the *other* record and its fingerprint equals the kept record's | the fingerprint, compared in the database; nothing is opened; one `identity_number_use` row, why `join` |
| P2 | **The decider has the document in hand** and ticks "document seen" | the tick, with her name and the time |
| P3 | **The same kind and country** of document on both. A passport beside an ID number proves nothing (db/232) | the number's row |
| P4 | **One birthday.** The two records' dates agree, and for an SA ID both agree with the date the number carries | `carries_born`; a date that disagrees is put right first, through the office's correction (REDATING), which has its own consequences. A join never re-dates |
| P5 | **One school** | `player.school_id` |
| P6 | **Never in one match together** (§4) | the team sheets and the ball log |
| P7 | **Not two sign-ins.** If each record has its own account, the join stops until the family has said which he keeps (§3). Two boys with two phones is what a wrong join looks like | `app_user.player_id` |
| P8 | **A linked parent's yes**, where either record has a verified guardian (Q3) | her tap, or her signed form recorded by the office with its name and date |

**Without a number.** Never enough. A boy whose record says "none", or whose number has lapsed (12 months after leaving), or whose record has been minimised, cannot be joined. The office first gets his number onto one record by the ordinary door; the second door above then opens. The price: a duplicate of a boy with no number stays two records. That is the side of the mistake Kameel chose (Q1).

**P1 alone is not proof that the other record is him.** It proves the document is the kept record's. That the *other* record is the same child is still a person's word. P4, P6, P7 and P8 are there for that: each is a fact about the other record that a second boy would break.

**What the two people are shown** (the read db/232 built, `identity_number_holds()`, for each record, side by side):

- name as written, side, squad number, date of birth, the day he was added, whether he has left;
- how many matches, balls faced and bowled, practices; whether he has a sign-in; how many linked parents;
- the six digits of the number, where it is an SA ID;
- **what differs and what will happen to each difference** (§3), and anything to settle first;
- days on which both records played, in different matches: a warning in amber, "Both played on 14 Mar";
- one sentence: "Nothing is moved. The U14B record will be closed and read as part of the U15A one. This can be undone."

They are **not** shown: a clinical note, a coach's note, a discipline entry, a never-public mark or its absence, or anything about a concern.

**What the parent is asked (P8).** Her question is about her own child only: "The school has two records for Sipho. Did Sipho play for the U14B in 2025?" The side and the year are team facts. She is shown no name, score or detail from the record she is not linked to. Yes, No, or "I am not sure, phone me". A No ends the request.

**What a refusal says.** One sentence for every reason that turns on proof, so the words give nothing away: "These two records cannot be joined. A join needs the same identity number on both, seen on his document." Three reasons get their own words because the office must act on them: "Their dates of birth differ. Correct the date first." · "Both records are in the U15A v U15B match on 14 March. One boy cannot be both. Correct the book first." · "There is something to settle first", with the list (§3).

**Another school is never mentioned.** The fingerprint is made per school, so the system does not know whether a number is held elsewhere and has nothing to say. No refusal, count or list at one school changes because of a record at another.

---

## 2 · Move, point or copy: point

**Chosen: point.** A join is one row, `player_join (kept_id, joined_id, …)`. Nothing else about the past is written.

| | move (rewrite the old id to the kept one) | copy (write his rows again on the kept one) | **point (one row; reads go through it)** |
|---|---|---|---|
| the ball log | **breaks it.** The log is append-only and each match's record is pinned by hash; rewriting `striker_id` changes what a finished book replays to | doubles every ball | untouched. The book replays to the same result and the same signed record |
| a wrong join | cannot be undone: after the rewrite nobody knows which balls were whose | undone by deleting, where deleting is allowed, which is nowhere in the match record | undone exactly: the pointer is withdrawn and every read splits again |
| a safeguarding concern | someone other than the DSO would have to rewrite a concern's row | the same | no concern row is read or written by the join (§6) |
| the logs | rewritten, which they never are | a second, false history | stay as written |
| cost | — | — | every read that totals a boy must ask "which ids are this boy" in one place |

**The one place.** Two functions, the owner's:

- `player_kept(id)`: the id of the record that stands for him. Himself, if he was never joined.
- `player_ids(id)`: every id that is him. One id for nearly every boy.

Career totals, the Passport, his file and the protective checks ask these and nothing else asks the join table. A chain is not allowed: a record that is already kept for another, or already joined to another, may only be joined by first choosing the same kept record. One kept record may stand for several old ones.

**The old record is closed, not ended.** It is not a leaving: no departure row, no leaving notice, no retention clock. A guard refuses any new row that names a closed record, at the doors that write (§9, slice 1). The doors that must still work on a closed record are the ones that take something away: a consent withdrawn, a link revoked, a mark set.

**What is in force is said again, not moved.** A few things are not history but standing permissions: a parent's link, his own sign-in's link. The join makes a **new** link on the kept record through the ordinary door, marked with the join, and leaves the old one as it is. ACCOUNT_LIFECYCLE already says a re-established link is a new row. So an undo ends exactly the rows the join made and nothing else.

**The match record, in words.**

- **Finished matches:** nothing changes on the scorecard. His totals across matches now add both ids (`career`, `career_by_season`, the Passport, the form guide: views over `ball_event_live`, GA-I36 §3). No "corrected" mark: a sum has no one correction time (GA-I36 D10). A file exported after the join says the time it was computed (D11).
- **A match in play:** a join waits. While either record is on the sheet of a match that has started and not finished, the decision is held with the words "U15A are playing. Decide after stumps." No ball is ever refused because of a join.
- **Coming sheets that name the old record:** that row is withdrawn and the coach and team manager are told to pick again, as REDATING does for a boy too old for a side. The join does not write him onto a sheet.
- **Public pages:** per-match scorecards are as they were. The cached entries for his matches are dropped after the join commits (`publicSite.changed`, GA-I36 D3), so the stricter name rule (§3) shows on the next load.

---

## 3 · When the two disagree

Three kinds of answer: **the kept record's stands**; **the stricter stands**, at once, by the system; **a person settles it first**, and the join cannot be decided until they have.

| the two differ on | what wins, or who is asked |
|---|---|
| **name, spelling, known-as** | the kept record's. The other spelling stays on the closed record, read by the office. The join renames nobody |
| **date of birth** | settled first (P4). The office corrects the wrong one; REDATING's rules follow that correction, not the join |
| **school** | no join |
| **side, squad number** | the kept record's. The closed record is taken off its side and off coming sheets (§2); its past sides are history and stay |
| **public name** (`public_name_consent`) | stricter. A no on either is a no for him. A yes on one and no answer on the other: not named on the unanswered record's matches until a competent person answers once, for the whole boy. Her action list carries the one item |
| **never-public mark** | on either means on both. Never shown as a difference, to anyone |
| **scouting, Passport sharing, sign-in consent** | stricter, the same way; she is asked once |
| **health monitoring** | stricter: collection goes on only if it was allowed on both, until she answers. A no always stands (REDATING rule 5) |
| **terms a parent agreed** | per link. The link the join makes carries her exact version and the time she gave it, marked "carried by the join". It is never upgraded: if the version is old she is asked as anyone is |
| **a parent linked on one, never linked on the other** | carried: she gets a link on the kept record (P8 has her yes) |
| **a parent linked on one, removed or refused on the other** | **settled first.** A removal protects him and holds on both. The office ends her remaining link by the ordinary door, with its reason, or records why the removal was a mistake and links her again. The join does neither for them |
| **an injury open on one, a clearance missing on one** | stricter: he is not cleared until each open one is closed by the person who may close it. Selection and the pad read both records |
| **bowling load and limits** | added together across both from the join. If the sum is over a limit, the breach is raised then, as any breach is |
| **a discipline suspension in force on one** | holds for him |
| **he has left on one, is enrolled on the other** | the enrolled record is kept, so he is at the school. The departure row on the closed record stays as written |
| **left on both** | the later leaving day counts, for his parents' links and for every retention date |
| **a sign-in on one** | it now opens the kept record. `app_user.player_id` is re-pointed; this is the one column a join changes, and the join row keeps what it was |
| **a sign-in on each** | **settled first** (P7). The family says which he keeps; the office switches the other off (ACCOUNT_LIFECYCLE D1). Sign-ins are never merged |
| **honours, caps, milestones** | each stays where it was given. One given on both (a first cap) is shown once, the earlier. A career mark reached only by the sum is shown with the date of the ball that reached it; the join sends no congratulation. A school record that changes hands is treated as a corrected score is |
| **coach's notes, ratings, targets** | stay where written. Shared notes stay shared with the same people; unshared stay unshared. Whether the kept side's coach reads them is Q7 |
| **boarding house, kit issued, emergency contacts** | the kept record's stand. Emergency contacts on the closed record are listed for the office to check, as at a revoked link; the system removes none |
| **the identity number** | one, on the kept record: checked, fingerprinted, "document seen". The closed record's row stays as it was and leaves the office's "to check" list |

---

## 4 · Both in one match

**Refused, always** (Q5). If both records are on the sheet of one match, or both appear in one match's balls (as striker, non-striker, bowler or dismissed), on one side or on both sides, the join cannot be asked for. A house match within the school is the likely case.

Why refuse and not reason about it: one boy cannot bat twice in an innings or play for both sides. Either they are two boys, or the book is wrong. If the book is wrong, that is a scoring correction with its own two people (GA-I36 K2 and K3), and it comes first. The refusal says which match, and nothing else.

After a join the same rule guards the future: a closed record cannot be put on a sheet at all.

---

## 5 · Undo, and a join of two different boys

**Undo is a second row**, by the same rule of two people. No time limit, until either record is minimised.

| | on undo |
|---|---|
| **taken back exactly** | every total, file, Passport and honour reads as two again at once; the links the join made are revoked as untrue, so nothing a parent did through one counts; the sign-in points where it did; the closed record opens; the "to check" list shows the pair again |
| **stands** | every no, withdrawal, mark or removal given since the join stays on both records. A no always stands; each family may give a new yes for its own child |
| **falls** | a yes given since the join through a link the join made |
| **cannot be taken back exactly** | balls scored since the join. They all sit on the kept record, because the closed one could not be picked. If the two were different boys, some of those may be the other boy's. The office gets one list, "Matches since the join", and says for each who played. Putting a ball on the right boy is a scoring correction, by that door, never by the undo |
| **cannot be taken back at all** | what was already read or sent: a parent's view of the other record, notices, a file downloaded. These are said, not hidden (below) |

**A join of two different boys is the worst thing this can do.** For the days it stands, one family reads another child's file.

*Prevented by:* the number on both (P1 to P3); two people; one birthday (P4); never in one match (P6); not two sign-ins (P7); the parent's own yes (P8); one pair at a time; no join ever proposed from a name.

*Noticed by:*

- **each linked parent and the boy are told the same minute:** "The school joined two records of Sipho into one. If something here is not Sipho's, tell us." with one button, **"This is not my son's"**. Her tap **suspends the join at once**: every read splits again, before anyone at the office has looked. Narrowing follows a family's word; widening again waits for the two people;
- his file, to the office and his coach, carries "Two records joined on 3 Jan" for 30 days;
- the system re-checks P6 on every new sheet.

*What follows a wrong join.* An undo whose reason is "two different boys" writes a **data event** in the register by itself (INCIDENTS_AND_BREACHES §3.1, a confidentiality event): the two records, the days it stood, and from the access log exactly what each wrongly linked person opened. Whether it is a compromise under section 22, and who is told when, is that design's chain to decide. This design fixes only that the entry is written without anyone choosing to, and what each family's notice must contain: what of their child's record could be read, for how long, by how many people outside the school staff, that it has been stopped, and who to phone. It never names the other family or the other child.

**A public page cannot leak through a wrong join**, because a join only ever takes a name off.

---

## 6 · A safeguarding concern on either record

Nobody but the DSO reads a concern or learns that one exists (SAFEGUARDING §1). So:

- **The join does not look.** No step of asking, checking, deciding or undoing reads a safeguarding table. There is therefore no refusal, hold, extra question, slower answer or different screen that could depend on one.
- **Nothing is written to a concern.** Under the point model the concern keeps the id it was raised with.
- **The DSO's own read goes through the pointer.** Opening a concern about either record shows the DSO that the boy has two records, and a search of concerns by boy finds both. That change is inside the DSO's functions, read by nobody else.
- **The DSO is told of every join at the school,** with no name: "Two roster records were joined today. Open your inbox." The notice goes whether or not any concern exists, so its arrival says nothing. Only the DSO's screen shows whether it touches a concern.
- **A share the DSO made to a parent** is tied to her link and is not carried by the join. The DSO sees that on the concern and shares again if she chooses.
- **The never-public mark** holds on both and is never drawn as a difference (§3).
- **A wrong join's data event** (§5) lists what was opened from the ordinary access log. Safeguarding rows are hidden in that log from everyone but the DSO already (§4.3 there), and stay so.

---

## 7 · Two schools

**No join across schools, and no telling.** Each school keeps its own record of him (ACCOUNT_LIFECYCLE D9: "one row moved" and "copying the record" were both rejected there). A boy who changes school is two records joined only by what his family lets travel (`passport_consent`). That is not this design, and this design does not change it.

After a join at Riverside:

| | what another school may read |
|---|---|
| before the join | the Passport lines of the record his family named, if they named that school |
| after | the same consent now reads his whole Riverside record, **only if it was given on both records or given again**. Where it was given on one, the stricter stands: the other school reads what it read before, no more, until his parent answers once |
| never | his file, injuries, notes, ratings, discipline, contacts, the join itself, or that there were ever two records |

**A visitor's boy.** The brief names a boy "entered once as a visitor's boy and once at his own school". I was not given the file that says which school a visitor's row belongs to (§11). If it is his own school's row, it is an ordinary join there. If it is the host's row, it is a record at another school: it is not joined, the host is told nothing, and it has no number to join on.

---

## 8 · The minute after

| who | sees |
|---|---|
| **his mother** | one Sipho, not two cards. A notice with the button "This is not my son's". His matches from both. Her action list: one item for each choice where the two differed ("Sipho's name on match pages: please answer once"). If she was linked on one only, her old terms and their date, carried |
| **Sipho** | one record under his sign-in, his 2025 runs with this year's. The same notice, without the button's office wording: "Tell your parent or the office if something is not yours." Never his number |
| **his coach** | one boy on Squad, under the kept name and squad number. Career figures summed. "Two records joined on 3 Jan" for 30 days. If a coming sheet named the closed record: "Pick again." An injury or a limit that was open on the other record now stops selection, with the ordinary words and no mention of the join |
| **the office** | the pair gone from "Numbers to check"; the join on his profile with both people's names, the day, and "Undo"; a list of anything left for a person: contacts to check, a second parent to phone |
| **the DSO** | the notice of §6 |
| **the director, the audit reader** | one audit line: a join, the two records, who asked, who decided. Never the number |
| **the public page** | every scorecard as it was. His name where it was allowed on both, and "Batter" where the two differed, until his parent answers |
| **another school** | nothing new (§7) |

---

## 9 · Slices

Smallest first, each useful alone. **Yes: the first slice should be only "these two are the same boy, and stop new things landing on the old one"**, with the protections on both and the undo. It stops the split growing, closes the hole where a restriction held on half a boy, and moves nothing, so it cannot damage anything it is later found wrong about. The single totals wait for slice 2.

### Slice 1 · Say they are one; close the old one; protect both; undo

- **Migration** (next free number, hand-written): `player_join` and `player_join_event` (asked, settled, decided, refused, withdrawn, suspended, undone), append-only with the guard db/232 uses for its use log, RLS on, functions only. `player_kept()`, `player_ids()`. `player_join_ask()`, `player_join_decide()`, `player_join_undo()`, `player_join_holds()` (the side-by-side read, over `identity_number_holds()`). The closed-record guard on the doors that write. `identity_number_use.why` gains `join`. The protective reads ask `player_ids()`: the public name and the never-public mark, selection's injury and clearance test, the bowling limits, a removed parent.
- **Not in it:** totals, the parent's carried link, the sign-in, any notice to a family. P8 is recorded from a signed form by the office in this slice.
- **Proofs, each rule broken once:** a join asked with no number; with a number that differs; with a passport beside an ID; with two birthdays; across two schools; by one person as both asker and decider; by the boy's own parent in the office; with both in one match; with two sign-ins; during a match in play; on a record already joined; a second pair in one call. After a join: a row written to the closed record by each guarded door; a public page naming him where one record said no; a selection of a boy injured on the other record; an over bowled past the summed limit. **A finished match's replay hash and result hash are equal before the join, after it and after the undo.** An undo that leaves any read different from before the join. A safeguarding table read by any join function (asserted from the function bodies). The application calling an owner's function.
- **The walk, on a phone (390 wide):** the office opens "Numbers to check", taps the pair, reads the two records side by side, picks the kept one, taps "Ask to join". A second person signs in, opens "To decide", reads the same sheet, types the number from the birth certificate, ticks "document seen", taps "Join". The pair leaves the list. She opens his profile, taps "Undo", gives a reason; the second person confirms; the pair is back. Then the same walk refused once for each reason, reading the words of §1.

### Slice 2 · One boy on every screen

- **Migration:** the career views, the Passport, the form guide, milestones and honours read `player_ids()`; the kept side's coach's reads (after Q7); exports carry "as at".
- **Proofs:** his summed totals equal the two records' totals added, for each figure; a voided ball on the closed record leaves the sum as GA-I36 says; a milestone reached only by the sum is shown and no notice is sent; an unshared note is not read by a parent after the join; the public cache for his matches is dropped.
- **Walk:** the coach opens Sipho on Squad and reads one career; the director opens the season table and a 2025 scorecard, which is unchanged.

### Slice 3 · His family and his sign-in

- **Migration:** the carried link with its exact terms version and time; the parent's question (P8) and her answer; the notice and "This is not my son's" (`player_join_suspend()`); her action-list items for each differing choice; the sign-in re-pointed; the two-sign-ins stop.
- **Proofs:** a carried link with a newer terms version than she agreed; a yes shown to a parent with a name from the record she is not linked to; a suspend that leaves any read joined; a suspend lifted by one person; a removed parent carried.
- **Walk:** Mrs Dlamini gets the question, answers yes; after the join opens Family, sees one Sipho, answers the one item about his name. Then a second mother, of a different boy, taps "This is not my son's" and sees her own child's record alone again at once.

### Slice 4 · After a wrong join, and the long tail

- **Migration:** "Matches since the join" for the office; the data event written by an undo for "two different boys"; the DSO's reads and notice (§6); retention, minimising and the number's 12-month lapse read the kept record's standing; the access-request pack lists the join and both records.
- **Proofs:** an undo for that reason with no register entry; a family notice that names the other child; a minimise run on one of a joined pair alone; a number lapsed on the closed record while he is enrolled on the kept one.
- **Walk:** the office undoes a join a week old, reads the list of four matches since, marks each; the officer opens the register entry.

---

## 10 · Questions for Kameel

Each can be answered with yes.

| # | the question | recommendation |
|---|---|---|
| **Q1** | No number, no join, ever, even when a name, a birthday and both parents agree? A duplicate of a boy with no number stays two records | **Yes.** It is the only rule that cannot join two boys who share a name and a birthday |
| **Q2** | The second person is anyone else who may keep a boy's record at the school (office, sport office, director of sport); never the asker, never his own parent; a school with one such person waits? | **Yes** |
| **Q3** | Where a parent is linked to either record, her yes is needed first, by her tap or a signed form the office records? She is asked only about her own child | **Yes.** She is the one person who knows |
| **Q4** | Nothing moves: one row says the two are one boy, the old record is closed, and reads go through it? | **Yes.** It is the only model that keeps a finished book's signed record and can be undone |
| **Q5** | Both records in one match: always refused until the book is corrected? | **Yes** |
| **Q6** | The first slice is only: say they are one, close the old one, protections on both, undo? His single totals come in the second | **Yes** |
| **Q7** | After a join, may the kept side's coach read the notes, ratings and targets a coach wrote on the old record? They are the same boy's, at the same school | **Yes, from slice 2**; unshared notes stay unshared to the family |

---

## 11 · Every table that points at a boy

All 56 `REFERENCES player(id)` in `db/`, in 52 tables. **The old row in `player` is never deleted:** 43 of these delete their rows with it. "Read across" means the read asks `player_ids()`. "Closed" means the guard refuses a new row naming the closed record.

| table (file) | after a join |
|---|---|
| `ball_event` striker, non-striker, bowler, dismissed (02); `ball_event_rejudged` (121) | never written. Totals read across. Closed to new balls by closing selection, never at the ball |
| `match_squad` (00) | past sheets stay. Coming rows naming the closed record are withdrawn. Closed. Both in one match refuses the join |
| `team_membership` (08) | history stays. The closed record's open membership is closed on the join day as a join, not a leaving |
| `match_availability` (08), `match_availability_history` (65), `availability_reminder`, `availability_answer_told` (201) | answers stay as facts. Coming fixtures ask the kept record. Closed |
| `training_attendance` (08), `equipment_issue` (08), `boarder` (233) | history read across; the kept record's stands for now. Closed |
| `assignment_subject` (00) | old links untouched. A verified parent missing on the kept record gets a new link there, marked with the join. A removed parent is settled first |
| `guardian_link_ending` (109), `guardian_link_mark` (216) | stay as written; an ending on either is read for the boy |
| `guardian_terms_record` (175) | stays. The carried link records her version and time again, marked |
| `public_name_consent`, `player_never_public` (47) | stay. Read across; stricter stands. Taking away still works on the closed record |
| `player_scouting_consent`, `passport_consent` (08), `passport_union_read` (124) | stay. Stricter stands; she is asked once. Reads already made stay in the log |
| `pupil_signin_consent` (169), `pupil_claim` (168) | stay. The consent is read for the record his sign-in opens; an open claim on the closed record is answered against the kept one |
| `health_monitoring_consent`, `load_entry` (60), `bowling_breach` (08) | stay. Consent: stricter. Loads summed; a breach by the sum is raised at the join. Closed |
| `injury` (00), `injury_review` (111), `hurt_off` (226) | stay. An open one on either stops selection for him. Closed |
| `disciplinary_record` (25) | stays. A suspension in force holds for him. Closed |
| `safeguarding_concern` (57) | not read, not written. The DSO's own read goes through the pointer (§6) |
| `development_note` (08), `development_note_share` (208), `player_skill` (08), `development_target` (105) | stay where written; shares unchanged; the kept side's coach after Q7. Closed |
| `honour`, `milestone_notice` (08) | stay. Shown once where given twice. No notice from the join |
| `recognition_nomination` nominee, nominated-by (144) | stay. An open nomination naming the closed record is decided for the boy |
| `emergency_contact` (08) | stay. The kept record's are used; the closed record's are listed for the office to check |
| `notification.subject_person_id` (08) | stay as sent. Never re-sent or re-pointed |
| `notification_pref` (120) | the kept record's choices stand; where a parent had none there, her choices on the closed record are read |
| `app_user.player_id` (00) | re-pointed to the kept record; the join row keeps the old value. Two sign-ins are settled first |
| `role_request`, `access_request` (08), `family_register` (174) | closed ones stay. An open one naming the closed record is answered against the kept one. The family list's match reads the kept record |
| `player_identity_number` (232) | the kept record's is checked and fingerprinted. The closed record's row stays and leaves the "to check" list |
| `player_id_number_change` (173), `player_born_change` (172), `player_born_change_item` (188), `player_born_notice` (190), `player_born_refusal` (176) | logs. Never rewritten. Read by the office for both |
| `player_departure` (180) | stays. His standing is the kept record's; where both have left, the later day counts |
| `lift_seat` (70) | past seats stay. A coming seat on the closed record waits on his parent's one-tap yes for the kept one, as REDATING does; a seat within 24 hours goes first on the office's list |

**For the builder's map to confirm before slice 1**, because they were outside what I was given:

- which school a visitor's boy's row belongs to (§7);
- every place that names a boy **without** a declared reference: `identity_number_use.player_id`, the access log, the audit tables, a fielder or a new batter inside a ball's `payload`, notices' bodies;
- whether closing the last membership of the closed record fires db/62's rule on his parents' links, and so whether "closed by a join" needs its own path beside `player_leave()`;
- the pad's and the sync package's own copy of a squad, so a closed record cannot be scored on from a device that was offline during the join;
- the recognition review's door for a school record that changes hands.
