# DEPARTED_FAMILY — what a family's link reaches after the child has left

**For:** Kameel, to review. **From:** the design pass on ACCOUNT_LIFECYCLE's K5 (decided 3 Dec 2026, "All as
recommended"). **Builds on:** `ACCOUNT_LIFECYCLE.md` §3.5–§3.6, db/180, db/62, REACH (db/106, db/117, db/123,
db/129, db/131), SCRBRD-124, GA-I20, NOTIFICATIONS. Every name is invented (Rohan Pillay, Hilton College).

I read the documents and SQL headers the brief named, not function bodies. Where the design stands on a body
I did not read, it says **Opus confirms**.

---

## 1 · The rule

**A named link reaches a school only through a child who is at it; for a child with an open departure, the
link reaches that child's own record and the matches he was picked for, and nothing else the school holds.**

"Named link" is a guardian's link and the boy's own (`selfaccess`): they are the same branch of `app_can()`,
and `ACCOUNT_LIFECYCLE.md:451-460` already gives both the same "no longer" list. "At it" means no open
`player_departure` for that `player` row (db/180's `player_departure_open()`), and nothing else: a boy
between sides is still a pupil (Kameel, 2 Dec).

The link itself does not move. Its dates, its consents and db/62's rule (a minor's parents keep the link to
his eighteenth birthday) are untouched. What changes is what a live link answers when the school asks
"is this person one of our families?"

---

## 2 · Item by item

"At school" is how the decided documents describe a parent at the school; "after" is for a link whose child
has left, when no other child of hers is at the school.

| what | at school | after | why |
|---|---|---|---|
| **His record**: profile, contacts, injuries and reviews, load, assessment, conduct, availability he gave, honours | hers, by his id | **unchanged**, until the link's end date; nothing new is added | the school still holds it, and she is the competent person for it (`ACCOUNT_LIFECYCLE.md:425-429`) |
| **His consents** (terms, public name, health, Passport travel) | hers to read; a "no" always | **unchanged**. She may still take his name off old scorecards | consent is judged on the day a page is served (PUBLIC_DATA §5a) |
| **His Passport and career figures** | hers | **unchanged** | his record, made to outlive a school |
| **Matches he was picked for**: the fixture, scorecard, ball log, sheet names, the coach's plan for it, and a later correction's notice | hers through the sheet | **unchanged**: a plan follows the sheet (4 Dec Q1) | they are what his figures are made of; a corrected score must still reach her |
| **The rest of his old side's past**: fixtures he was not picked for and their plans, team posts, nets | hers, dated to his time on the side (db/117, db/123) | **gone** (Q1) | they are the side's, not his, and name other children |
| **The school's fixtures to come, results, competitions, grounds, seasons, standings** | hers as a parent at the school (REACH §3.7) | **gone** when signed in. The public pages are hers as anyone's | he plays in none of them |
| **School news and competition posts** | hers (REACH §3.2) | **gone**, past and future | the school's channel to its present families |
| **Team posts of any side** | his side's | **gone**: he has no side | — |
| **Lifts, as a family** | seats for him on his side's fixtures | **gone**: db/180 step 7 voided his seats; she can ask for none | no fixture is his |
| **Lifts, as a driver** | offers on fixtures of her child's side; a yearly declaration | **gone** (§5): open offers cancelled, declaration withdrawn, the lift policy no longer read; except the lifts she drove, which stay hers to read with their seats (4 Dec Q3) | 124's rule 2, "only known adults drive", means a parent of a child on the side |
| **The To-do list** | every owed answer for him | **two rows at most**: the terms (R8a) and the public name (R8b), when unanswered | they still govern his record and old scorecards; nothing else is owed |
| **Notices she holds** | her list | those **about him** stay; school-wide and side notices leave her list and her count | one view, one count (`NOTIFICATIONS.md:316`); as when a link ends today, what the reach no longer admits is not kept for her |
| **New notices** | — | ones **about him** (an honour taken back, a consent, his link ending), the doors' own (departure, link ended, role ended), and any notice **addressed to her by name** about no child at a school where her link lives, whatever its kind: the DSO's reply, a driver's notices (4 Dec Q2) | — |
| **Directory and people** | no staff list (she never held `user.read`) | unchanged: none. Her child's "Who to ring" stays. The school's name on her card comes from `my_children`, not from a table read | — |
| **Raise a concern, and the DSO's name on that door** | every family screen | **stays for as long as the link lives** | a family that has left may be the one with something to say. Never narrowed by this slice (§3, proof 9) |
| **Asking for his data** (POPIA s23), agreeing the terms, withdrawing a consent | hers | **unchanged** | rights over the record, not school life |

---

## 3 · How it is decided in the database

**One predicate, in one place.** `app_can()`'s named-assignment branch counts a subject row that is verified,
started and not ended. It gains one condition, used only when the question is about **nobody in particular**
(the all-zeros person, which REACH §1.2 defines as "the whole school" for a guardian):

```
-- a subject row counts when … (as before) …
AND ( p_person = s.subject_person_id                       -- asked about this boy: as before
      OR NOT player_departure_open(s.subject_person_id,    -- asked about nobody: only a child
                                   <the child's own school>) )   -- who is at the school
```

- **No role name, no capability name** (ADR 0003). The line reads a departure row, not who the caller is.
- **No policy text changes.** Every school-reference table, school post and school notice already asks the
  zeros question (REACH §3.2, §3.7); they answer differently because `app_can()` does.
- **The school is the child's own** (`player.school_id`, which a departure never moves, D8), not the
  assignment's, so a guardian assignment with no school of its own (REACH §5 item 4's shape) is judged per
  child too.
- `app_can_but_player()` (db/129) is `app_can()` word for word bar one line; it is re-emitted with the same
  condition, and db/99 §106's equality check keeps holding the two together.
- `app_enrolled()` (db/81) is **not** touched: she is still a person on the platform, signs in, and reads the
  platform's catalogues. It names no school's data.
- The policy package's `can()` carries the same line, so a route guard and RLS agree. **Opus confirms** where
  the API asks the zeros question itself.

**The side's past (Q1).** db/117's dated side reach admits a named reader "through a child on that side that
day". Its named branches gain the same predicate: a child who has left is on no side, on any day. The sheet
branch (a boy named on the fixture's sheet, not withdrawn) is left alone, which is what keeps the matches he
played. **Opus confirms** that the dated branch is one function (`side_reach_on()`), and that db/123's
`notice_follows_side()` and db/101's post rule answer through it; if they do not, this half is a second slice.

**Three lift tests** that do not go through `app_can()` take the predicate directly (§5):
`lift_at_school()`, `lift_driver_eligible()`, and through it `lift_driver_declare()`.

**Doors that must not close.** Any function that asks "does she hold a live link here" to open something
about her child or her rights must keep answering yes: `is_family_of()`, `my_children`, `my_links`, the
consent doors, the concern door, the access request, the three notice doors. **Opus lists** each one that
asks the zeros question and re-points it at the child's id; proof 9 holds the list.

**Dates.** `player_leave()` refuses a future `left_on` (Q4), so an open departure is always in force: the
reach changes on the statement after the leaving commits, including when the office back-dates it by up to
thirty days. The predicate still compares `left_on <= sa_today()`, so a future date, if Q4 is ever reopened,
would narrow nothing until the day.

**Cost.** One probe of `player_departure`'s open-row index, only for a named assignment asked the zeros
question; measured on the forty-fixture season before it merges, as db/106 was.

---

## 4 · The family cases

| case | what happens |
|---|---|
| **A sibling still at the school** | Her assignment names both. The zeros question is answered by the sibling, so the school reads as before. Rohan's row answers only about Rohan. Family shows Rohan's closed card and the sibling's card as it was; the switcher drops Rohan from Home and Matches (`ACCOUNT_LIFECYCLE.md:440-443`). |
| **He moved to another SCRBRD school** | Westville has its own `player` row and her own link there (D9). The Hilton row has the open departure; the Westville row has none. Two cards under two school names, nothing summed; the Hilton card says nothing of where he went. |
| **He comes back** | `player_return()` closes the departure: the predicate is false on the next statement and her reach is a present parent's again, school notices from his absence included, as for any family that joins. db/62 reopens the link. **Not restored:** cancelled offers, the withdrawn declaration (she declares again), voided seats. |
| **His 18th birthday** | The link ends by its date, as built. The card closes with STEP4 §3.3's words; the thirty-day line and the day's notice are `ACCOUNT_LIFECYCLE.md` §4.5's. Nothing new. |
| **He leaves at eighteen or older** | db/62 ends her link on the day he left. There is no closed card with doors: only the ended line (§6). |
| **She is also staff, or a school driver** | Those assignments name nobody and are a different branch. Untouched. Her staff reads never pass through his row. |
| **The boy himself** | The same rule through his `selfaccess`: Me, his record, his Passport, his past matches; no school news, no fixtures to come. |
| **She wants to keep following the school** | The public pages; the office may admit her as a spectator, as anyone. |

---

## 5 · Lifts, and anything pending

When a departure is recorded, in `player_leave()`'s own transaction, for each of his guardians who has **no
other child on that side**:

1. **Her open offers on that side's fixtures that have not started are cancelled**, `cancel_kind =
   'link_ended'` (the list is a CHECK, and adding a kind would mean dropping a constraint; the passengers'
   words are the same for every kind). Each family on it reads "This lift is no longer available", never why
   (`SCRBRD-124_lift_clubs.md:190`), and the lone-passenger fallback is asked, as db/180 already asks it for
   his own seats. **Opus confirms** whether 124 §6.5's trigger on `team_membership` already does this when his
   membership closes; if it does, this step is a proof case and no code.
2. **A lift already under way today is not touched.** The marks still work; a boy in the car is never put out
   (db/76).
3. **Requests waiting on her offers** go with the offer. Her To-do row R5 goes with them.

And for each guardian with **no other child at the school**:

4. **Her driver's declaration is withdrawn** (`withdrawn_at`), kept a year as any other (D9).
   `lift_driver_eligible()` is false for her from then on, so `lift_driver_declare()` and
   `lift_offer_create()` refuse; the second already asks for "her own child on the fixture's side"
   (`SCRBRD-124_lift_clubs.md:212`).

Everything else pending:

| pending | what happens |
|---|---|
| a seat she asked for, for him | voided by db/180 step 7 (built) |
| an availability answer she gave | stands as a fact (D7 step 5) |
| the public name unanswered; the terms not agreed | each stays a To-do row: they govern his old scorecards and her reading of his record |
| health monitoring, unanswered | no row: collection has stopped. She may still say no |
| "Confirm collected" from a lift before he left | stands until answered or the office resolves it |

---

## 6 · What she is told

**The departure notice** (db/180 §5 step 8; one row per guardian, about him, through
`notification_departure`). Title unchanged: "Recorded as having left Hilton College". Body:

| she has | body |
|---|---|
| no other child at the school | "The school office recorded that Rohan left Hilton College on 30 November 2026. His record there stays yours to read, in Family. Hilton College's fixtures, news and lifts are no longer shown to you." |
| another child at the school | "The school office recorded that Rohan left Hilton College on 30 November 2026. His record there stays yours to read, in Family." |
| he was eighteen or older | "The school office recorded that Rohan left Hilton College on 30 November 2026. Your link to him ended that day: his record is his own." |

"In Family" goes into the notice in the same release as the closed card, not before. The push names nobody.

**The closed card on Family**, drawn from `my_children`, which gains `standing` (`enrolled` or `left`) and
`left_on` for her own live links:

> **Rohan · left Hilton College**
> Left on 30 Nov 2026. His record there stays yours to read until his 18th birthday, 14 Mar 2029. Nothing new
> is added to it.
> His matches and figures › · Passport › · Consents › · Who to ring ›
> *(when a consent is unanswered)* 1 to answer ›

Under it, only when no other child of hers is at the school, once: "Hilton College's fixtures, news and
lifts are no longer shown to you. Its public page still shows its matches."

Thirty days before the end: "Your link to Rohan ends on 14 Mar 2029. After that his record is his own."
(built words). On the day the card becomes the ended line.

**Home and Matches** for a parent with no child at any school: "No child of yours is at a school on SCRBRD
now. Rohan's record is in Family." Matches lists his past matches only.

**Never on the card or the notice:** the kind of leaving, the office's note, the school he went to, who
recorded it, any other child, any reason. The card is the same whether or not the office ticked "we tell his
parents ourselves" (Q2).

---

## 7 · The audit

- **The narrowing writes no row of its own.** It is derived from `player_departure` (who, when, the day),
  which the office alone reads (db/180, READERS Q2).
- **Cancelled offers** carry `cancel_kind` and the time; **the declaration** carries `withdrawn_at`. Read by
  lift oversight in counts, the office on a logged tap, and the DSO through `lift_history()`, logged.
- Her reads of his record are logged as before. Nothing is deleted, and no reason is stored.

---

## 8 · The slice

**One migration, `db/NN_departed_family.sql`, hand-written, Opus.** Re-emits `app_can()` and
`app_can_but_player()` (md5-guarded against db/128's and db/129's bodies), `side_reach_on()` if Q1 is yes,
the three lift tests, `player_leave()`'s notice words and lift step, and `my_children`.

**Proof, a new section of db/99, with Rohan (13), his mother, a sibling case and a two-school case:**

1. **(before)** With no departure, every reader's rows on every table are the same set as on main.
2. **(school)** After `player_leave()`, his mother reads no row of any school-reference table, school or
   competition post, or school notice at Hilton. The table list is the REACH inventory's class G and B.
3. **(record)** She reads exactly the rows about him she read before: profile, contacts, injury, load,
   assessment, conduct, consents, Passport, career.
4. **(matches)** She reads every fixture whose sheet names him, its log and satellites, its plan (a plan
   follows the sheet, 4 Dec Q1), and a correction's notice for it; and no fixture of his old side he was not picked
   for, nor its plan, no team post or nets session.
5. **(sibling)** With a sibling at Hilton she reads the school as before, the sibling's side, and of Rohan
   only (3) and (4).
6. **(two schools)** With Rohan now at Westville, Hilton is (2)–(4) and Westville is a present parent's; no
   Hilton row is reached through the Westville link, or the reverse.
7. **(return)** After `player_return()`, (1) holds again. Cancelled offers stay cancelled.
8. **(lifts)** Her open offers on his side are cancelled and each family told without a reason; one under way
   stands and takes its marks; her declaration is withdrawn; `lift_driver_declare()` and
   `lift_offer_create()` refuse; she reads no lift table at Hilton except the lifts she drove, with their
   seats (4 Dec Q3). With a sibling on the same side, nothing is cancelled. A man of eighteen who leaves while his
   mother is driving: her link ends that day, and she keeps that lift and its marks until the day ends (4 Dec Q4).
9. **(doors)** She can still raise a concern and read the DSO's name on that door and the DSO's reply, agree
   the terms, say no to his public name, read the departure notice, read a driver's notices for the lift she
   is driving, and ask for his data (4 Dec Q2).
10. **(notices)** Her unread count equals the rows her list shows. A notice about him written after he left
    reaches her; a school notice does not.
11. **(himself)** His `selfaccess` gives (2)–(4) for him.
12. **(others)** Every staff reader, a parent who is also staff, a spectator and the office read the same
    rows as before. A platform-wide holder and a support session gain nothing.
13. **(words)** The three notice bodies; no kind, note or other child in any column she can read.
14. **(eighteen)** On his birthday her link reaches nothing, as built (but a lift she is driving that day,
    4 Dec Q4).

**Walks.** The leaving walk that drives `/api/players/:id/leave` gains a parent's leg: Family shows the closed
card, Home and Matches their empty states, the notice opens. The family-links walk
(`tools/smoke-family-links.mjs`) gains the sibling case. The a11y and browser walks cover the closed card at
390 and 1366, both themes.

**Screens** (Opus: a child's data): Family (the closed card), Home (empty state; To-do with R8a and R8b
only), Matches (past matches), the switcher, Settings → Me (the declaration reads "withdrawn").

**Documents corrected after the merge** (Sonnet): READERS §2 (Parent and Pupil scope: "while a child is at
the school"), and rows B, K3, N (parent), O and P; REACH §2.1 (a fourth bullet, "a child who has left") and
§3.7's plain words; `GA-I20_parent_action_list.md:151` (the list for a boy who has left is the two consent
rows, not "the list until the date"); 124 §1.4 and §6.5; `ACCOUNT_LIFECYCLE.md` §3.3 step 8 and §3.5.

**Out:** ending the link early; any change to db/62's dates or to consent competence; the public pages; a
self-serve "follow this school" door; the staff side of a departure (Q9, built); retention and minimising
(D22–D24); the new school's reads (D9).

---

## 9 · Questions for Kameel

**Q1 · The side's past.** After he leaves, should his parents and he keep his old side's posts, plans, nets
and the fixtures he was not picked for, from his time on it?
*Recommend: no. Keep the matches he was picked for, and nothing else of the side.*
**Kameel's answer (3 Dec 2026): "No, only his matches" — as recommended.** On 29 Oct you kept a
moved boy's old-side notices "from when he was in that side"; a mover is still at the school, a leaver is
not, and team posts name other children. *Cost of "keep them":* nothing to build, and a family that left at
thirteen reads five years of the side's old posts and plans. *Cost of "no":* one more function re-emitted
and three proof sections re-run (db/99 §83, §100, §106).

**Q2 · When the office ticks "we tell his parents ourselves".** The app writes no notice, but her reach
changes at once and the closed card appears. Should the card wait?
*Recommend: no. The card shows at once, with the same words.*
**Kameel's answer (3 Dec 2026): "No, show it at once" — as recommended.** *Cost of waiting:* either she keeps the
school's fixtures and news until someone records that she was told (a new state and a new door), or they
vanish with nothing on the screen to say why.

**Asked on 4 Dec 2026, after the review of db/187.** Kameel's answers are recorded word for word.

**4 Dec Q1 · The plan of a match he was picked for.** The coach's plan for a fixture reaches the families of the
boys on its sheet. Should his parents keep the plans of the matches he was picked for?
**Kameel's answer (4 Dec 2026): "Yes, keep it".** A plan follows the sheet: §2's matches row and proof 4 say
so, and db/99 §163 stages a plan on a match he played and holds that she keeps it.

**4 Dec Q2 · Notices written to her by name, about no child.** The DSO's reply to a concern she raised, and the
notices to the driver of a lift she is driving, name no child and are filed under the school. Should there be
one door for every such notice, or one per kind?
**Kameel's answer (4 Dec 2026): "One wide door".** One permissive read on `notification`: a notice addressed
to her by name, about no child, at a school where her link lives (`person_live_at()`), reaches her whatever
its kind. Proof 9 holds the DSO's reply, a driver's notice and a third kind.

**4 Dec Q3 · A lift she drove.** Should she still see a lift she drove, with its seats, after he has left?
**Kameel's answer (4 Dec 2026): "Yes".** She reads no lift table at Hilton except the lifts she drove; proof 8
holds today's lift on the road and last week's, each with its seat.

**4 Dec Q4 · The adult leaver's mother at the wheel.** A man of eighteen leaves while his mother is driving; db/62
ends her link that day. Should she keep the marks to the end of that lift?
**Kameel's answer (4 Dec 2026): "Yes, that day only".** She keeps a lift under way, met that day, and its
marks until the day ends; the next day it is no longer hers. Proof 8 holds both days.
