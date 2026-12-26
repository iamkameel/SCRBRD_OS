# What re-dating a boy changes: the design (slices 2 to 5)

**Status:** decided. Written by Fable, 2 Dec 2026; Kameel answered the five questions in §9 on 2 Dec 2026: "All as recommended". It replaces the design of 25 Nov, its slice 2 addendum and its slice 4 audit, which were lost with a container on 30 Nov. Kameel's answers were kept on the Build Board; this document is rebuilt to agree with every one (§8) and with what is live (db/172, db/173, db/176, db/177). **Live:** slices 1 to 4 (db/172, db/173, db/176, db/177, db/188, db/190, db/206), on production. **Built, waiting to be pasted:** slice 5 (§7, db/237), the last. Where the rebuilt text could not be made certain from the answers and the code, it is a question in §9 and nothing is chosen.

**Section numbers the code cites are kept:** §3.2 (guardian links) and §3.5 (the log), and the question numbers Q2 to Q10 of the 25 Nov card.

**Read for this:** the board's asks and answers listed in §8; `db/172`, `db/173`, `db/176`, `db/177`; `db/62`, `db/109`, `db/117` (the age and link rules only); `SEASON_ROLLOVER.md` §3, §5; `SCRBRD-140` §3.3, §3.7, §3.8, §7; `ACCOUNT_LIFECYCLE.md` §3, §4.5; `PUBLIC_DATA.md`; `SCRBRD-083` §6; `GUARDIAN_TERMS.md`; `SCRBRD-124` §6.4.

---

## 0 · In one page

A date of birth decides five things about a boy: whether he signs in on his own word or a parent's, whose yes counts for him, what a public page may show, which age-group sides he may be named for, and when his parents' links end. So a corrected date is not a typo fixed. It can move each of those.

**The rule (Kameel, 25 Nov):**

1. **What narrows or protects a child follows a correction at once, whoever made it.**
2. **What widens waits for the office's tap.**
3. **What was done stands, and is listed.**
4. **A yes counts only if its giver could give it by the date now on record.**
5. **A no always stands.** (One exception, by Kameel's own call: health monitoring, §3.3.)

**What changes when Rohan Pillay's date moves:**

| for | re-dated younger (the record said 18; he is 16) | re-dated older (the record said 16; he is 18) |
|---|---|---|
| **Rohan** | His own sign-in closes until a guardian's yes or the office's signed form is in force. His own "adult" yeses stop counting. An earlier no of his stands. | His sign-in opens on his own. His consents are his: he is asked for each. A yes his parent gave after his real 18th birthday falls. |
| **his parents** | They are told a correction was made, with no date in it. A link that had ended is not reopened by the correction: the office reopens it by one tap. Their yeses count again. | They are told. A link dated to his 18th birthday is dated to the corrected one. While he is at school the link stays; they may still say no, never a new yes. |
| **his coach** | Told only if a team sheet changes. He may now be named for a younger side; nothing moves him. | He is taken off coming sheets of sides he is too old for, and the coach is told to pick again. |
| **the office** | One list, "After a correction": every link, seat, sheet and consent the change touched, each with its one next act. Nothing widens without a tap there. | The correction itself asks more: the reason, and a tick for what was seen. |
| **the public** | Nothing is announced. A page reads his consent and his age group on the day it is served, so his name comes off, or his age group's switch applies, from the next page load. | The same. His name may come off until he answers for himself. |

Matches he played stand as scored. Nothing is deleted. Both dates stay on the change record, read by the office.

---

## 1 · Terms

- **A correction:** a recorded date replaced by another (`player_born_change.how = 'correction'`, or the owner's write, `'owner'`). A first date and a confirmation are slice 1's.
- **18:** `majority_on(born) <= sa_today()` (db/08), Johannesburg's day. A boy born on 29 February is 18 on 28 February (db/08's note; db/177 leaves it). Every test in slices 2 to 5 uses `majority_on()`, never a second spelling.
- **An age-group line:** his age on 1 January of the match's year against the finer groups, U9 to U16, as `match_squad_age_eligible()` reads it (db/08, db/177). Not `age_band()`'s four bands. (Addendum, decision 4.)
- **The office:** `player_born_office(school)` (db/172), and never the boy's own guardian (`player_born_own_child()`, db/173).

## 2 · What slice 1 already does (live)

- **db/172:** the office alone corrects a recorded date, through `player_born_correct(player, born, reason)`; the reason is required; a date that disagrees with the ID number on file is refused on the server; every change is one row of `player_born_change` (before, after, who, when, how); the history joins the audit log for audit readers, without the reason.
- **db/173:** a first date that makes a boy 18 is the office's; so is a first ID number, recorded in `player_id_number_change` (never the number). The roster import holds such lines for the office's tick, which also covers boys turning 18 within 60 days; only ticked lines count as the office's. `player_born_confirm()` is "Confirm his date"; `born_unconfirmed(school)` is "Coming of age", each boy 60 days ahead. An office person who is the boy's own guardian writes no first adult date, corrects none and confirms none. The sign-in carry-over takes only stamps older than db/169's first paste, which closes the case the 25 Nov card named (a boy enrolled while recorded 18, then re-dated younger).
- **db/176:** `born_links_to_review(school, player)` lists each guardian link whose end date came from a date since corrected. It changes nothing; the screen says the office re-links the ordinary way until slice 2. The audit log shows a change's two dates only while he is at the school of the change and has not left it. "Record it" is capped at three refused tries a day per boy. An office mother's yes for her son's sign-in counts as a guardian's; another office person decides.
- **db/177:** a boy born on 29 February can be put on a sheet; his age and next birthday are read as `age()` reads them.

Answered and **not yet built**, so carried into slice 2: the tick for what was seen (Q5); "18 counts only on an office-confirmed date" before a second school (Q2); link end dates following a correction (db/172 call 4); the reopen tap (Q4).

---

## 3 · The rule, area by area

### 3.1 His own sign-in

The gate (db/169, as db/176 left it) reads `born` on each call, so it follows a correction on the next statement.

- **Younger, under 18:** his account closes unless a guardian's yes or the office's form is in force. Rule 1. His session's token runs out within thirty minutes; authority does not wait for it (SCRBRD-140 §3.7).
- **Older, 18:** it opens on his own. This widens, and the tap it waits on is the correction itself: made by the office, with the reason and what was seen (Q5). A date nobody at the office wrote or confirmed is listed on "Coming of age"; once his school is confirm-only (§4.2) it makes nobody 18.
- **A yes from a link that has ended counts for nothing at the gate, and that stays** (addendum, decision 1). When a correction shortens a link (§3.2), the gate's "no" for that link bites only once he is 18, when he no longer needs her yes. If the correction is then undone, he is under 18 again with her link still ended, and his sign-in stays closed until the office reopens it. No exemption for shortened links is built.

### 3.2 His guardians' links

db/62 dates a link at the later of his 18th birthday and the day he leaves the school system; at school it is open. So only a link with a date can move: a club member's, or a boy's who has left.

| the corrected date makes the link's end | what happens | by |
|---|---|---|
| **earlier** (he is older) | `valid_until` becomes what db/62's rule gives for the date now on record: `majority_on(born)`, or `greatest(left_on, majority_on(born))` once he has left. Its `guardian_link_ending` row, if it has one, is re-dated and keeps its kind. | the correction, at once (rule 1; db/172 call 4). **§9 Q1 asks Kameel to confirm.** |
| **later, the old end still ahead** | nothing moves; listed "ends {date} by the old date" | the office's tap |
| **later, the old end already passed** (the link ended; by the corrected date it should be open) | nothing moves; listed "ended {date} by the old date" | the office's tap (Q4) |
| **no date** (he is at school) | nothing to move; what she may do is re-read by each door (§3.3) | — |

**The office's tap** reopens a link to what db/62's rule gives today, and never touches what db/62 never reopens: a revoked or rejected link, one whose guardian's role has ended, a second open link to the same child. A custody change may lie between the ending and the tap, which is why a person looks. The other choice on the row is "Leave it ended", with a reason, through db/109's door.

**The record** (addendum, decisions 2 and 3): each link the correction moved, or would move, is one item written against the change row (§4.1). No new kind of ending and no new `how`. `born_links_to_review()` reads those items, so a link whose date has moved stays listed until an office person settles it.

**A new link** for a boy the record now says is under 18 can be made again (`guardian_link_establish()` refused it while he read as an adult). That follows at once: the door asks his age on the day.

### 3.3 Consents

Every consent door re-reads his age from `born` on the day (the slice 4 audit). What that gives, by rule 4:

| | re-dated younger | re-dated older |
|---|---|---|
| **public name** | his own yes counts for nothing; a guardian's earlier yes counts again; his no (from twelve) stands; a guardian may now give the yes she was refused | a guardian's yes on or after the corrected 18th birthday falls (Q9); his name may come off until he answers; her no still counts while he is at school |
| **Passport, scouting** | his own yes stops opening anything; a guardian gives it (29 Oct) | a guardian's yes after the corrected birthday falls; he is asked |
| **health monitoring** | his own answer no longer governs. **A guardian's yes given after the correction counts, as for any 16-year-old, and he is told** (26 Nov, b). This is the one place a no gives way | a guardian's yes after the corrected birthday falls; collection stops until he says yes |
| **lift seats** | a seat he took himself is not void: it waits on his guardian's one-tap yes, and goes only if she has not answered by the meeting time; a seat within 24 hours goes first on the office's list, "Phone his guardian" (26 Nov, c) | his guardian's seats stand while her link is live (SCRBRD-124 §6.4); he may take his own |
| **his own link's stamp** | a stamp he gave as an adult returns to pending | — |
| **a new no** | his page is closed, so a new no is his guardian's to give until it opens; his earlier no stands (26 Nov, a) | his own |

### 3.4 Sides and age groups

- His roster side never moves by itself (SEASON_ROLLOVER §3.1). No membership row is written or re-dated, so what a family reads of a side, by the day he was on it, does not change.
- **Too old for a side whose coming sheet names him:** his row on each coming fixture's sheet is withdrawn at once and the coach and team manager are told (rule 1; taking a boy out is always allowed, db/08). **§9 Q5.**
- **Matches already played** stand as scored. They are listed for the office and the director: "played for U14A on 14 Nov; by the date now on record he was over that side's age". What a competition does about it is people's.
- **Now young enough for a younger side:** nothing moves. A coach may pick him.
- **Playing up** is untouched: a boy named on an older side's sheet, and his parents, keep that match's fixture, bus, plan, notices and ball-by-ball as decided. A boy withdrawn from a sheet keeps the notices he had already received.
- **Bowling limits** read his band on the day. **§9 Q3** asks about a looser limit.

### 3.5 The log, and who reads a change

- The change row holds both dates, who, when, how, the reason, what was seen, and what followed. The office of his school reads it (`player_born_changes()`).
- The audit log shows the event to audit readers, with the two dates only to a reader of his age, only while he is at the school of the change and has not left it. Never the reason (db/172, db/176).
- The office person's name stays on the change for its life, read by the office alone, after that person's own account is erased (Q6; for counsel). The row goes with the boy's own row.
- The family's access-request pack carries each correction, with its reason as written; the information officer may hold back a line naming another person (Q7).
- No notice, list or screen outside the office carries the reason.

### 3.6 Public pages

Nothing is written for the public. `public_name_facts()` works out "was he 18 that day" and his age group from `born` on the day a page is served and passes only yes or no, so no date reaches a page (PUBLIC_DATA §5a). A correction that takes a name off is treated as a withdrawal: at once, past scorecards too (C3). No page says why a name changed.

---

## 4 · Slice 2: what follows a change

**Scope.** The database part: the tick for what was seen; one after-step on every change of a recorded date that applies what narrows, and writes one item per thing that waits; the office's reopen and settle doors; confirm-only eighteen, per school. No screen.

### 4.1 The database

- **`player_born_change.seen`**: `id_document`, `birth_certificate` or `passport`; NULL otherwise.
- **`player_born_correct(player, born, reason, seen)`** replaces the three-argument door (kept, uncallable, as db/109 keeps an old signature). One refusal more: `seen_required` when the corrected date makes him 18 today or within 60 days and the old one did not. The owner's write stays exempt and recorded as `owner` (db/172 call 1).
- **`player_born_change_item`**: one row per thing a change touched, keyed to the change row. `what` is one of `link_moved`, `link_to_reopen`, `link_ends_later`, `sheet_withdrawn`, `played_over_age`, `own_stamp_pending`, `seat_waits`, `consent_fell`, `limits_held`; the thing's id; before and after; `settled_at`, `settled_by`, `settled_how`. RLS on, no policy, no privilege; written by the after-step and the two doors alone. It goes with the boy.
- **The after-step** (in db/173's `player_born_record()`, same transaction, for every writer, the owner included): shortens links (§3.2), re-dating their ending rows; withdraws over-age sheet rows (§3.4); writes the items. It never lengthens a link, reopens one, opens an account or restores a consent. Slice 4 adds the consent items to the same step.
- **`born_links_to_review(school, player)`** re-emitted over db/176's body: it reads unsettled link items.
- **`born_followups(school)`**: the office's list across all items, soonest first (a seat within 24 hours, then links, then the rest). The office's alone.
- **`born_link_reopen(item)`**: the office's tap. Refuses, one answer each: `not_permitted` (not the office, or no such item); `own_child` (she is his guardian: another office person, or SCRBRD for a one-person office); `superseded` (a later change made the item moot); `not_reopenable` (revoked, rejected, role ended, or a second open link); `nothing_to_open` (db/62's rule gives a date already passed). Writes `valid_until`, takes back the ending row as db/62's reopen does, settles the item.
- **`born_item_settle(item, how, reason)`**: "Leave it ended" (calls db/109's `guardian_link_revoke()` when the link is still live; a reason of ten characters) or "Seen" for an item that needs no act. The same `own_child` refusal.
- **Confirm-only eighteen (Q2).** `adult_on(player)`: `majority_on(born)`, or nothing when his school asks for a confirmed date and `player_born_confirmed(player)` is false. A flag on the school, on for every school created from this migration, off for the pilot school until Kameel switches it. Slice 2 moves the sign-in gate onto it; slice 4 moves the consent doors. **§9 Q4** asks how far it reaches.

Every function is a definer with a pinned search path, nothing granted to PUBLIC, the doors granted to the application by name; replaced bodies are guarded by folded md5, as db/173 and db/176 do.

### 4.2 Notices

Slice 2 writes the notice rows; slice 3 owns the words (§5.2). The migration is not pasted on production before slice 3 has merged, so no link moves with nobody told.

### 4.3 Proofs (db/99, one new section)

1. The four-argument door refuses `seen_required` for a 16-to-18 correction with no tick, takes it with one, and asks no tick for 14 to 15.
2. Older, having left: the link's `valid_until` is the corrected `greatest(left_on, majority_on())`, its ending row keeps its kind, one `link_moved` item exists.
3. Younger, link already ended: the link is unchanged after the correction; one `link_to_reopen` item; the mother reads nothing of him until the tap; after the tap she does.
4. The tap refuses each of its five refusals; an office mother is refused for her own son and allowed for another boy.
5. Undo: older then back. The link stays ended, his sign-in stays closed, the item reads `link_to_reopen`.
6. `born_links_to_review()` still lists a link whose date the correction moved, until settled.
7. A sheet row for a coming U14A fixture is withdrawn when he becomes too old; a played fixture's row is untouched and listed.
8. A boy born on 29 February: each test above on 28 February and 1 March.
9. Confirm-only school: an unconfirmed adult date opens no sign-in; the pilot school's does.
10. The owner's write produces the same items, recorded as `owner`.
11. No parent, pupil, coach, pad or platform-wide key reads an item.

### 4.4 Order

The column and table; the door; the after-step for links; the two office doors; sheets; `adult_on()` and the gate; db/99. Opus. After db/180 (account lifecycle slice 4), whose `player_leave()` writes the link dates this step re-dates.

---

## 5 · Slice 3: screens and notices

**Scope.** The office's correction sheet and its list; the words each person reads. Complex frontend that renders a child's data: Opus.

### 5.1 Screens

- **The correction sheet** (Squad, pupil, "Correct his date of birth"): the date, the reason, and, when the door would ask, "What did you see?" with three choices. Before saving, a preview from a read-only `player_born_correct_preview(player, born)` (the office's alone): "This will end Mrs Pillay's link, close his own sign-in and take him off 2 team sheets. 1 link will wait for you." An office person who is his guardian sees: "Another person in the office corrects your own child's record."
- **"After a correction"** (the office's queue, and on the pupil): one row per item, with its source, date and one next act: "Reopen her link", "Leave it ended", "Phone his guardian", "Seen". db/176's sentence ("Nothing here changes a link…") is replaced.
- **Family** (a parent): "The school office corrected the date of birth on Rohan's record on 2 Dec. If the date on his record is wrong, tell the office." Her consent cards re-read as §3.3 gives.
- **Me** (the boy): the same sentence about himself. When his sign-in closes: "Your sign-in waits for a parent's yes. Ask a parent, or the school office."
- **The coach's sheet:** "Rohan Pillay was taken off this sheet. Pick again." No reason.
- **The duty screen** (office): a fixture duty held by a pupil's account that is closed reads "His own sign-in is closed" (26 Nov, Q5 of the db/176 card).

### 5.2 Notices

One model (NOTIFICATIONS): kind `system`; a lock screen never carries his name; a child's quiet hours hold.

| to | when | words | never |
|---|---|---|---|
| each guardian with a live link at the moment of the change | every correction (Q10) | the Family sentence above | the dates, the reason, who |
| a guardian whose link the correction ended | with it | "…By the corrected date he is 18, and your link to him has ended. If the date is wrong, tell the office." Read through a door of its own, as db/109's ending notice is | the dates, the reason |
| the boy | every correction (Q10) | the Me sentence | the dates, the reason |
| the boy | a guardian's health yes restarts collection | "Your parent has said yes to health monitoring. Check-ins start again." | — |
| his coach and team manager | only when a sheet row was withdrawn | the sheet sentence | that a date was corrected |
| a lift's driver | only if a seat goes | "A seat was withdrawn." (SCRBRD-124 §6.3) | any reason |
| his guardian | a seat he took himself now waits | "Rohan has a seat on a lift to Saturday's fixture. Say yes to keep it." | — |
| the office | every item | the list; a count on its queue | — |

A guardian who has not agreed the terms has notices about him held, as db/176 holds every other. A guardian whose account also plays is told as a guardian, by her link; this changes nothing in the account rule for other notices (18 Nov).

### 5.3 Proofs

db/99: each notice reaches exactly its reader; none carries a date or the reason; the ended link's notice is readable after the link has ended and names no other child. Walks: the correction sheet at 390 and 1366 in both themes; the preview equals what the save does; the a11y floor.

### 5.4 Order

Notice rows and doors (Opus); the list; the sheet and preview; the parent's and boy's words (Sonnet over the existing cards, Opus reviews).

---

## 6 · Slice 4: consents re-read

**Scope.** The three things the audit found do not follow on their own, the stamp, and the public cache; then the consent doors onto `adult_on()`.

**Merged 24 Dec 2026:** #568 (merge bd6b35f1, db/206, pasted on the demo and production that day) and #573 (merge 0464e643, the parent's, driver's and office's screens).

### 6.1 The database

- **The lift seat he took himself** (`consent_by = 'self'`, a coming fixture, he is now under 18): the after-step sets it waiting and writes `seat_waits`. `lift_seat_guardian_yes(seat)`: a live verified guardian, one tap; the seat then names her link. Unanswered at the meeting time, it is void by db/70's void path. If seating a child would break the one-adult-one-child rule on that offer, her yes is refused with that reason in words and the seat goes. Built (24 Dec): a waiting seat is never the second child, so the boy beside it is unseated and his family and the driver told when the wait begins; where another child asks for a seat there, or waits too, her yes is kept and the driver accepts the two together.
- **Health monitoring:** `health_monitoring_consent_set()` takes a guardian's yes for a boy now under 18 over his own earlier no, only when given after the correction; it writes his notice.
- **A new no from a closed boy:** nothing built; the guardian's doors already take it.
- **His own link's stamp:** a `granted` stamp he gave himself while the record read 18 returns to `pending` in the after-step, with an `own_stamp_pending` item. The office's "signed consent form is on file" tick, or a guardian's yes, stamps it again; if his date is put right to 18, the step gives it back itself, since no door takes that yes for an adult. An office mother may tick the form for her own son; she is still never the decider for his sign-in (26 Nov, read narrowly).
- **A yes that fell (Q9):** nothing is rewritten; each door already refuses to count it. The after-step writes one `consent_fell` item per record so the office can see what he will be asked.
- **Public pages:** a correction that takes his name off clears the public cache for his matches, as a withdrawal does (SCRBRD-083 §2.6). The builder names the function; this design did not read it.
- **The consent doors** (public name, Passport, scouting, health, lift) read `adult_on()`.

### 6.2 Proofs (db/99)

The nine counts of 26 Nov as assertions over a seeded Rohan, 18 to 16: each of his own yeses opens nothing; his public no stands; his self seat waits, is kept on her tap, is void at the meeting time without it; a guardian's health yes given before the correction counts for nothing and one after it counts, and he has a notice; his stamp is pending; his sign-in is closed. 16 to 18: her later public-name yes does not name him; her no does; his own yes does.

### 6.3 Order

Stamp; seat; health; cache; `adult_on()` into the doors; db/99. Opus.

---

## 7 · Slice 5: records

**Scope.** What answers for a correction afterwards.

**24 Dec 2026:** the records of slices 2 to 4 (backlog, this document) are up to date, and DEPLOYING carries the paste notes for db/206.

**26 Dec 2026: built (db/237).** The pack's section is `born_corrections_pack()`, read by `tools/access-request-pack.sql`: each correction is four lines with a code each (the two dates, the reason, what was seen, what followed), and the information officer holds back a line by its code. It carries the corrections made at the school that answers. The three events are in `audit_log()`, under "Dates of birth". db/99 §217 proves both.

- **Minimising** is not built, so its line is in ACCOUNT_LIFECYCLE §6.5.
- **GUARDIAN_TERMS, checked, not edited.** Its trace row 36 ("the record through the office, with evidence") is what db/172 and db/188 do. Row 35 (a copy of his record, asked for in writing) now takes in the corrections and their reasons. No sentence is untrue, and no new version is needed.

- **Access-request pack:** a section "Corrections to his date of birth": when, both dates, the reason as written, what was seen, what followed. The information officer's hold-back applies per line. The office person's name is not in the pack.
- **Audit log:** names the new events ("Reopened a link after a correction", "Left a link ended", "Withdrew from a team sheet after a correction"), under §3.5's readers. Never the reason.
- **The office person's name** kept on the change row (Q6), and the guardian's name on the agreement record (26 Nov, Q8): both on the one list for counsel. No code until counsel answers.
- **The family list** (db/174): a used row's 90 days run from the link's end as now on record. A reopen needs no list row.
- **Retention:** the change rows and items go with the boy's row. Minimising his record (ACCOUNT_LIFECYCLE §6.5) empties `born`; it should empty the two dates on his change rows in the same act, which that slice does not yet say.
- **Documents:** the readers' map gains the item table; DEPLOYING gains the paste notes and the read-only counts to run first; GUARDIAN_TERMS needs no new version (it already says "the record through the office, with evidence"), which the build checks against the trace.
- **Proofs:** db/99: the pack holds the reason and no staff name; a held-back line is absent; a new school's office reads no old school's reasons.

Opus for the pack and the log; Sonnet for the records.

---

## 8 · Kameel's answers, and where each is honoured

| ask | his answer | where |
|---|---|---|
| redating-calls Q2 | "Yes for the pilot: a Coming of age list… 60 days ahead; before a second school loads, 18 counts only on a date the office wrote or confirmed" | §2 (db/173); §4.1 `adult_on()`; §9 Q4 |
| redating-calls Q4 | "The office, one tap each, from a list" | §3.2, §4.1 |
| redating-calls Q5 | "The reason, and a tick naming what was seen" | §4.1 `seen` |
| redating-calls Q6 | "Kept on the change for its life, read by the office alone; for counsel to confirm" | §3.5, §7 |
| redating-calls Q7 | "In, as written; the information officer may hold back a line naming another person" | §3.5, §7 |
| redating-calls Q8 | "Refused; another office person does it, or SCRBRD for a one-person office" | §2 (db/173); §4.1 both doors |
| redating-calls Q9 | "Let it fall; he is asked himself" | §3.3, §6.1 |
| redating-calls Q10 | "Every correction: each guardian and the boy get a plain notice, with no date in it" | §5.2 |
| redating-s4 1 | "Run them now" | done 26 Nov, all 0; §6.2 keeps them as proofs |
| redating-s4 2 | "Yes: a guardian's yes given after the correction counts… and he is told" | §3.3, §6.1 |
| redating-s4 3 | "Don't void it: it waits on his guardian's yes… Phone his guardian" | §3.3, §6.1, §5.2 |
| redating-s4 4 | "As built: his earlier no stands, and a new one is his guardian's" | §3.3, §6.1 |
| dob172 1 | "Keep it" (the owner's writes) | §4.1 |
| dob172 2 | "The office only" | §1, §4.1 |
| dob172 3 | "By hand on request for the pilot" (a wrong ID number) | unchanged; the owner's write gets the same after-step |
| dob172 4 | "Yes, in a small follow-up" (link end dates move) | §3.2; §9 Q1 |
| dob172 5 | "Yes" (history in the audit log) | §3.5, §7 |
| dob172 6 | "Yes, required" (a reason) | §2, §4.1 |
| hm-q2-dob | "Add the optional field, compared and never kept" | untouched: the join form compares with the date on record that day; nothing kept means nothing to re-run |
| hmb-dob-correct | "The office corrects it; every change is audited"; "Date of birth should be match with an ID No." | §2; every slice 2 write passes db/172's check |
| passport-own-consent-age | "Under eighteen, only his guardian; at eighteen, he does it himself" | §3.3, §6.1 |
| db176-q7-reading | "narrow" (she may tick the form for her own son) | §6.1 |
| feb29-sheet | "count and fix" | §1; §4.3 proof 8 |
| rollover-boy-history | "The boy too, as decided" | §3.4: no membership row moves |
| rollover-date-floor | "No earlier than this season's start" | §3.4: nothing is backdated |
| rollover-leaving-day | "Keep them different" | §3.2 uses db/62's own reading of the leaving day; db/116 and db/117 untouched |
| re-playing-up | "Yes: he and his parents get that match's notices too" | §3.4 |
| reach-playing-up | "Yes: he sees the fixture he's picked for, and its bus" | §3.4 |
| playing-up-plan | "Yes: the team sheet counts too" | §3.4 |
| playing-up-balls | "Yes: he follows the match he plays in" | §3.4 |
| re-which-day | "Keep the ones from when he was in that side" | §3.4 |
| redteam-173-174 1 | "The tick also covers boys turning 18 within 60 days, and only ticked lines count as the office's" | §2; §4.1 uses the same 60 days |
| redteam-173-174 2 | "Yes, the same refusal for all three" | §2; §4.1 extends it to the two new doors |
| redteam-173-174 3 | "cleared 90 days after… decided; …90 days after it ends" | §7 |
| redteam-173-174 4 | "No… until the office has done Confirm his date" | §2 (db/174); §4.1 |
| redteam-173-174 5 | "The list refuses an address listed both for a parent and for the pupil" | untouched by re-dating |
| redteam-175-176 1 | "No. She stays behind the gate" | §3.2: a reopen makes no agreement; §9 Q2 |
| redteam-175-176 2 | "cap refused tries at three a day per boy" | §2 |
| redteam-175-176 3 | "until slice 2 the office re-links her the ordinary way… the list's screen says so" | §5.1 replaces the sentence; §9 Q2 |
| redteam-175-176 4 | "Confirm, and add 'and has not left'" | §3.5 |
| redteam-175-176 5 | "Accept for this paste; the duty screen gets the words in the next file" | §5.1 |
| redteam-175-176 6 | "Yes to all three" | built (db/176); untouched |
| redteam-175-176 7 | "Her yes counts as a guardian's; the decider must be another office person" | §2; §4.1 `own_child`; §6.1 |
| redteam-175-176 8 | "No change now; ask counsel" | §7 |
| db161-adult-player-parent | "Keep the account rule for now; revisit with account lifecycle" | §5.2 |
| redating-s2 1 (4 Dec) | "Hold for slice 3" | §9, answers of 4 Dec |
| redating-s2 2 (4 Dec) | "Yes, in slice 4" | §9, answers of 4 Dec |
| redating-s2 3 (4 Dec) | "Yes, it counts again" | §9, answers of 4 Dec |
| redating-s2 4 (4 Dec) | "Slice 3, with the notices" | §9, answers of 4 Dec |

---

## 9 · Questions for Kameel

**Answered 2 Dec 2026 (Kameel, on the Build Board): "All as recommended".** Each question below is settled as its **Recommend** line says, and so is the reading of the slice 2 addendum's first decision in §3.1 (a yes from an ended link counts for nothing at his sign-in, with no exemption for a shortened link).

Five. The first two are where the rebuilt text and the live words differ; the last three are gaps the answers leave.

**Q1 · Does a correction itself move a link's end earlier?** db/172 call 4 says the end dates move with a correction, and the rule's first line says what narrows follows at once. db/176's header and its screen sentence say a correction changes no link and the office "reopens or ends it by its own act". db/176 was written as the step before slice 2, so the two may not disagree, but the lost text cannot be checked. **Recommend:** earlier follows at once, later waits for the tap, as §3.2 has it. The other reading: the office also ends each one by a tap.

**Q2 · When the office reopens a link, do her agreement to the terms and her yes for his sign-in stand?** Until slice 2 the office links her afresh and she agrees again (26 Nov). A reopened link is the same link: she gave both while, by the date now on record, they were hers to give. **Recommend:** they stand, if the terms version is still the current one; otherwise the terms are due as for any link. The other reading: she agrees again every time.

**Q3 · Re-dated older across a bowling band, do his looser limits apply at once?** The limits read his band on the day, so today they would. A looser limit takes away a protection, which the rule says waits. **Recommend:** the tighter limit holds until the office taps "His limits follow the corrected date" on the list (`limits_held`). Tighter limits, for a boy re-dated younger, apply at once either way.

**Q4 · How far does "18 counts only on a confirmed date" reach?** **Recommend:** every door that reads 18, through one function: his sign-in, his own yeses, and a leaver's link ending. Until the office confirms, he reads as under 18 everywhere, which protects. Switched per school, on for every school after the pilot's. The other reading: his sign-in and the family list only.

**Q5 · Too old for a side whose coming sheet names him: taken off, or flagged?** **Recommend:** taken off at once, the coach and team manager told, the item listed; a wrong correction is put right by picking him again. The other way: the row stays, marked, and the sheet cannot be published until the coach acts.

**Answered 4 Dec 2026 (Kameel), on the questions slice 2's build left (db/188):**

- "Hold for slice 3": db/188 is not pasted until slice 3 (the notices and their screens) is built and merged.
- "Yes, in slice 4": the guardian's 'Allow his own sign-in' offer and db/62's leaver link rule move to the confirmed-date rule (adult_on) in slice 4.
- "Yes, it counts again": once she re-agrees under a new terms version, her earlier sign-in yes stands (rule F).
- "Slice 3, with the notices": §9 Q3's limits_held is built in slice 3.

---

## 10 · What this does not reopen

db/62's dating of a link; the public-name rule; the dated side and the leaving day; who corrects a date and how an ID number is corrected; the account rule for notices; erasure (with counsel). Nothing here runs on a clock: every change is a person's write, and what follows it happens in that write's transaction or waits on a list.
