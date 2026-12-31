# The first-aider, for one match

**Status:** decided, 26 Dec 2026 (§9). Slice 1 is built and live (#587, commit 7447829c, db/239), off at a school
until its safeguarding officer agrees. A first-aider is reminded the day before and that morning (#588, commit
91bafbe5, db/243), and the screen stays on past midnight with a limited-overs match (#590, commit c750753b,
db/245). One first-aider for the school's whole match day: db/254. The rest of §8 is not built yet. Corrected on 26 Dec after a fresh-eyes
review. Kameel answered question 3 with **"should be required"**: a first-aider holds a first-aid certificate
that is valid on the day, and nobody goes on without one. He corrected no other answer. **Decided (Kameel, 24 Dec):** a first-aider, for one match, before match 2, and only
after the school's safeguarding officer (DSO) agrees. **26 Dec:** "our own system should be prompting for
these things": SCRBRD asks whoever owes something, and keeps asking.
**Stands on:** `db/226`, `GA-I19_medical_review.md`, `SAFEGUARDING_DSO.md` §2 to 4 and K5, `READERS_child_data.md`
F and L, ADR 0001 and 0003, `db/222`, `trip_contacts()` (`db/116` §8), `NOTIFICATIONS.md` D14 and D21,
`ACCOUNT_LIFECYCLE.md:495`, `docs/pilot/PILOT_PLAN.md:42`. Every table and function name is a proposal.

## 0 · In one page

**Today.** A parent, a teacher or a hired volunteer stands at the boundary with a bag. A boy goes down.
SCRBRD gives him nowhere to write what he did. Only the coach can record "hurt, off" (`db/226`).

**For match 2.** A school puts one named adult down as **first-aider for one match**. On his own phone,
from two hours before to two hours after, he gets one screen. **He goes on only with a first-aid certificate on
record that is valid on the day of the match.**

1. **His school's team sheet and the visitors'**, names only: what the scorer already sees.
2. **Tap one of his school's boys, tap "Hurt, off".** That writes the *same* record the coach's tap writes.
   One hurt boy, one record, whoever tapped first.
3. **Big buttons for what happened**, each stamped with the time: *Knock to the head · First aid given ·
   Rang his parent · Ambulance called · Gone to hospital · Left with his parent · Back on.* No typing, no
   diagnosis. It works with no signal and sends when the signal returns.
4. **A visiting boy:** the screen says "Tell his coach: {name}". Nothing is written.

**SCRBRD then tells, at once:** his parents, his coach, the school's physio; and the DSO, with no name, if
an ambulance was called, he went to hospital, or he went back on after a knock to the head.

**He reads no health detail and no phone number at match 2.** SCRBRD holds no medical details for any boy,
and the card says so in words. The coach has the parents' numbers, as now. The number on the first-aider's
own phone is a later slice, with its own page for the DSO.

**He is not a role.** No capability, no place in the permission table: a line on the match, like an
umpire, read by closed functions that ask "is this caller that line, inside its hours?". After them, nothing.

**The DSO agrees once a season to one page (§10), and gives the school's own sentence on a knock to the
head with it.** No page, no first-aider. When SCRBRD later does more, it is a new page and a new yes.

**No first-aider down for a match? An ordinary day** (Kameel, 30 Dec 2026: "It isn't a priority to always have a
first aider assigned at every match. There might just be one for the school for the match day covering all
fields."). Nobody is asked, told or marked for it. The coach records, as now.

**One for the school's match day** (db/254): the keeper puts him on for every match of the school's that starts that
day, or for one match. His screen lists that day's matches with their fields, the one in play first, and a tap records
at the match he opened. His hours run from two hours before the first to two hours after the last. A match added that
day, or moved to it, is his. He is reminded, says "I understand" and is taken off once. Each coach of the school's
sides that day reads his name.

**A pupil may be one** (db/254; Kameel, 30 Dec 2026: "I did it when I was at school after getting my St John's first aid
certificate"). Put on by the same keeper, from the school's list, with a certificate the school has seen, kept on his
own record and not as an adult's clearance, and his own sign-in open (the school's yes and a parent's). Under eighteen:
"Yes, name an adult off the field." That adult is one of the school's own staff, not stopped, and neither umpiring nor
scoring at any of those matches, asked again every time: with nobody beside him he is not first-aider, and the school is
told. He is never one at a match he umpires or scores, and never records himself.

He may be playing: "The team coach is the umpire and one of the boys playing is the first aider." A boy batting or in the
field has no phone on him, so the adult beside him has it: told of every reminder and every hurt boy when he is, and able
to record all he can. When he is himself the one hurt, his screen rests until he is back on and all of it is the adult's.
A boy of eighteen or more who plays is asked for an adult too, for the same reason; "Somebody who isn't on SCRBRD" is an
answer there, and he is not kept off for want of one.

He
reads what an adult first-aider reads, less: only a boy who is off now or whom he recorded, and nothing of who has been
told. His parents are told, and may say no: he is off every match, and nobody puts him on again that season until the
parent who said it says yes.

**The adult off the field** (`match_adult`, db/254) is one person named either beside a pupil first-aider, for all his
day, or to look after a side. Everybody who runs a side is down to umpire or score: SCRBRD asks them, and whoever fills
the duties, the day before and again that morning, "Who looks after the side?", answered with one tap on a name, or
"Somebody who isn't on SCRBRD". From two hours before to twelve after, that adult records "hurt, off" and what followed
for that side, as an assistant coach does, on a screen of their own. They are told of a hurt boy with no name in it, ring
nobody from it, and close no record.

**The officer's page is version 2** with this, and needs a new yes at every school: she is asked when db/254 is pasted.

**The seven answers** are in §9.

## 1 · Who may be one, and who says so

| | decision |
|---|---|
| **Who** | An adult. Whoever puts him on says so, and that person's name and the time are kept (the `db/222` rule). |
| **Refused, all in the same words** ("{Name} can't be put on as first-aider for this match.") | a pupil's account put on as an adult (db/254 has a way of its own for a pupil); a disabled account; a suspended adult (`safeguarding_suspension`); anyone playing, scoring or umpiring that match; **anyone whose link to a boy on either sheet has ended, is pending or is marked** (a removed parent must not come back through the bag). The keeper is not told which. A parent with a live, verified link may be one. |
| **Never alone with a boy** | CSA's principle (`CSA_SAFEGUARDING_CHECK.md` p34 rule 6, p35): he treats a boy in sight of another adult. SCRBRD cannot see the boundary, so it says it: on his first screen, on the DSO's page, and to the coach when a boy is recorded ("stay in sight, or send an adult"). |
| **Who puts him on** | The keeper of `db/222`: the director of sport or the sports administrator **of the school he acts for**, from the same "People at this match" sheet. Not a coach, a league or the platform. **Nobody adds himself** (`db/222` refuses it): a director who will carry the bag is added by the sports administrator, or by the principal where the school has no second keeper (the one case the principal may). |
| **Which school** | The line names one school, the one that put him on, and he records that school's boys. Each school in the match may put on its own, at most two. |
| **Certificate** | **Required** (Q3, Kameel: "should be required"). See "The certificate" below. |
| **The DSO hears** | Each time anyone is put on: "{Adult} is down as first-aider for {match}." She can take him off with one tap. |
| **Role or not** | Not a role (Q1). ADR 0003: a first-aid volunteer is "a fixture-scoped assignment of an existing role, and if … no existing role fits, it passes test one". None fits: a fixture-scoped `medical` could write a clinical record; a fixture-scoped `coach` picks the side. A new role costs the matrix, `db/99` and a paste, and still cannot say "only these hours" (`role_assignment` is boxed by date) or "only the boy who is down" (a capability opens every row in its scope). So he is ADR 0003's second shape, **a record of its own**: `match_first_aider`, read by closed functions. |

**The certificate.** The record the school already keeps for a coach: `adult_clearance`, kind `first_aid`,
with its number, the day it was issued, the day it runs out, and who saw it.

- **No certificate that covers every day of the match, no first-aider.** The keeper is told this one reason
  plainly, because it is his to fix: "{Name} has no first-aid certificate on record that is valid on
  Saturday. Record it, or choose someone else." The other refusals above keep their one sentence.
- **Whoever records it has seen it.** The keeper does so on the same sheet: number, issued, runs out, "I have
  seen it". **Nobody records his own.** SCRBRD keeps no copy or photograph, and cannot tell a true
  certificate from a false one; the screens say "seen by {keeper}", never "checked by SCRBRD".
- **Asked once.** It stands for every match until it runs out. A volunteer with no account yet has it held on
  his line, and it joins his record at his first sign-in. A check one school made is not one another school
  may lean on (`db/08`), so each school sees it for itself.
- **It is looked at again each time he opens the screen.** Run out, withdrawn, or a match moved past its last
  day: he is not first-aider, and the keeper and the coach are told at once.
- **What counts as one** (the level, the issuer, how long it lasts) is the school's to say; SCRBRD
  uses the dates printed on it and sets no level of its own. **Marked:** whether the law or CSA asks for a certain level at a school match
  has not been checked by this design.

**What the DSO agrees to.** One page, once per school per season, and again whenever the page's version
changes: a `safeguarding_register` line, kind `first_aider_page`, by `safeguarding.authorise` (the K5
pattern), carrying **the school's own head-knock sentence** (§5). The page cannot be agreed with that box
empty. Without the line nobody at the school can be put on; the keeper is told why and the DSO is asked
(§7). She can take it back at any time, at once. A school with **no DSO** cannot switch this on.

**How he gets in (match 2).** The keeper types his name and email. SCRBRD emails him the day before and
that morning: "You are down as first-aider for {side} v {side}, Saturday 09:00. Open this on the phone you
will carry." He signs in with Google or the emailed link, and the line links to him at that first sign-in,
proved by his sign-in provider (`school_official_signs_in()`, `db/222` §3). Until then no account exists.
His first screen, once: "Record what you see and do. Type nothing about what you think is wrong. Stay in
sight of another adult." and **"I understand"**; the time is kept.

**Out after.** When his hours end the screen reads "Your first-aid duty for this match has ended. Thank
you. Anything not yet sent will still be sent." He keeps an account with no school (SCRBRD-140), which
reads nothing.

## 2 · From when to when

Worked out from the match each time he asks, never stored.

| | rule |
|---|---|
| **Opens** | 2 hours before the start. |
| **Closes** | `fixture_ends_at()` plus 2 hours (what `db/226` measures a match day by), whether or not a result is in. A match of more than one day opens and closes **each day** by that day's start and end; nothing is open overnight. |
| **A match that moves** | His line does not travel silently. He is asked: "The match is now Sunday 09:00. Can you still do it? Yes / No", and the keeper sees "not yet answered" until he does. No answer by the new start: he is off, and §7 applies. |
| **Ends early** | The keeper or the DSO takes him off; the match is called off; the DSO takes back the page; his account is disabled or he is suspended; his certificate runs out or is withdrawn; a link of his to a boy on either sheet ends or is marked; he taps **"I'm leaving"** (the keeper and the coach are told there is now no first-aider). |
| **After it closes** | He reads nothing. A tap kept on his phone with no signal is still accepted for 7 days if the moment it was made falls inside his hours (`db/226`'s `p_held_ms` rule): writes arrive, reads don't. |

## 3 · What he reads

**At match 2 (slice 1).**

| what | of whom | how |
|---|---|---|
| Names and shirt numbers on the match sheet | both sides | `first_aid_sheet(match)`. What the scorer and the umpire read. Kept on his phone for no-signal use and cleared when his hours end, as far as a browser can promise (§6). |
| The record he or the coach made, and its buttons | his school's boys with a "hurt, off" standing in this match | so he sees what has been tapped |
| The health sentence | the same boys | fixed words, below |
| The coach's name | each side | "His coach has his parents' number: {name}." / "Tell his coach: {name}." |

**Allergies, asthma, medicines.** SCRBRD holds none for any child: there is no column for them, and the
pilot leaves boys' medical details out of both matches (`PILOT_PLAN.md:42`, `PILOT_LOAD.md:40`). An empty
space would read as "none", so the card says, in full:

> **This page cannot show you medical details.** That does not mean he has none. Ask him, his coach or
> his parent.

**A visiting boy.** Tapping him writes nothing and tells nobody through SCRBRD. The card says: **"Tell his
coach: {name on the sheet}."** His own coach records him, as `db/226` lets him today.

**Later, not match 2: the number (slice 3).** A new page and a new yes from the DSO, and then:

- **Only the boy who is down, only after the tap**, only his school's boy, only while the record stands.
  `trip_contacts()` opens a whole bus to a driver because he may ring for any child; a first-aider rings for
  the one in front of him. He rings from his own phone; SCRBRD has no telephony.
- **Per person.** The DSO's yes for him, once a season, unless he is **checked staff: every check the
  clearance register requires of him is recorded and live today** (`clearance_requirement`, `db/56`).
  Holding a staff role is not being checked.
- **A contact that may be a removed parent's.** `ACCOUNT_LIFECYCLE.md:495` keeps her typed number on the
  boy's list when her link ends. So when a link ends, SCRBRD asks the office to check that boy's contacts
  and keeps asking (§7); until it has, **no number of his is shown to a first-aider**, and the card says
  "His coach has the number".
- **Harvesting.** The DSO is told, with the first-aider's name and no boy's, when one first-aider records a
  **third boy in one match**, or is shown a number and the "Hurt, off" is then taken back.
- **No signal.** The number is the one thing the phone cannot give: none is kept on it. The card says so
  and names the way: "No signal. The coach's printed contact list has it: {coach}." The keeper's daily list
  (§7) reminds the coach to print it.
- Each number shown is one `access_log` row naming the boy, and the family sees who was shown it and when.

## 4 · What he writes

**The screen at 390 wide, one thumb, in the sun.** High contrast, both themes; nothing under 12px; every
button at least 56px tall (the floor is 44) and one to a row; no typing, no dropdown, no swipe.

```
┌ First aid · 1st XI v Visitors ┐   ┌ ‹ S. Dlamini · Hurt, off 10:42 ┐
│ HURT NOW                      │   │ This page cannot show you med…  │
│  S. Dlamini    off 10:42    › │   │ His coach has his parents'      │
│ 1st XI          Visitors      │   │ number: Mr Pillay               │
│  7 S. Dlamini    …            │   │ [ Knock to the head           ] │
│ Tap a boy who is hurt         │   │ [ First aid given             ] │
│ 2 not sent yet · no signal    │   │ [ Rang his parent ]  … 4 more   │
└───────────────────────────────┘   └─────────────────────────────────┘
```

| button | kept as | asks first? |
|---|---|---|
| Hurt, off | the `hurt_off` row and a step `off` | yes: "Tell his parents and coach that {Boy} is hurt?" |
| Knock to the head | step `head`: what was seen, not "concussion" | no; the school's sentence shows at once (§5) |
| First aid given · Rang his parent | steps `aid_given`, `parent_rung` | no; nobody is told |
| **Ambulance called · Gone to hospital** | steps `ambulance`, `hospital` | **yes, once each:** "Tell his parents an ambulance was called?" Nothing is sent before the yes. |
| Left with his parent | step `with_parent` | no |
| Back on | step `back_on`, and `hurt_off.back_at` as built | after a head knock: the school's sentence again, then "He went back on?" (§5) |

**No diagnosis, no body part but the head, no words.** The head is the one place that changes what must
happen next; the rest is the physio's to write. There is no column for text (`db/226`'s rule).

**One hurt boy, not two records.** `db/226` holds one standing record of a boy in a match
(`hurt_off_standing`). The first-aider's door, `first_aid_say()`, writes that same table: nobody has
recorded him, it inserts the row; the coach got there first, it answers `already` with the same row and
the buttons attach; the coach taps after him, `hurt_off_say()` answers `already`, as built. No body of
`db/226` changes.

**Every tap is a step kept.** `hurt_off_step`: phone-made id (a resend is one row), the `hurt_off` row, the
kind, **who tapped**, the time (ours less how long the phone held it, `db/221`'s way), and "taken back"
with who and when. Closed like `hurt_off`: functions only. `db/226`'s "Off again" blanks `back_at`, so the
table alone forgets that he went back; here **each going off and each return is its own step**, and
`back_at` stays what `db/226` makes it. The coach and team manager get the same buttons on the record they
already see, so a match with no first-aider still has "Ambulance called".

**No signal.** Taps queue on the phone in order and send themselves; the foot of the screen counts what is
unsent. Because taps can land late and out of order, the server **compares times whenever any step
arrives**: a head knock that reaches it an hour after the "Back on" it preceded still raises §5's alert.

**Taking back.** A tapped button shows its time and "Undo" for the rest of that day. A wrong step: whoever
tapped it. A wrong "Hurt, off": whoever recorded it (as built) **and whoever picks that boy's side**,
through a new door `first_aid_take_back()`; today a coach who tries gets `not_yours` from `hurt_off_say()`
and a volunteer who has gone home leaves a mother with a false notice. **Anything already told is
corrected:** an undo sends each person who was told a notice of its own (§5). Both versions are kept. After
that day nobody edits, but that the medical staff or the director of sport may take back a knock to the
head, an ambulance or a hospital until the end of the next: the physio ends the record with *injury* or *nothing*, and hers is the clinical
truth. A first-aider can never end one.

**Who reads what he wrote.** The readers `hurt_off_list()` already has and no new one: the school's medical
staff, the boy's family, whoever picks that side, and the head who closes it where there is no physio. They
see each step with its time and **who really tapped it**. The DSO reads nothing of the record. Team-mates,
the captain, other families, the scorer, the other school and the public read nothing (K3, N2). Kept as
long as the `hurt_off` row, which follows the injury record's retention (GA-I19 D11). **Marked:** `db/226`
names no period of its own; the information officer's answer for `injury` should name it.

## 5 · Whom SCRBRD tells, and in what words

Every push is the pointer (`NOTIFICATIONS.md` D14): "You have a notice that needs you now." **No name, no
side, no school, no "hurt", no "hospital" on any lock screen.** The words below are inside the app, behind
`medical.status.read` over the boy; parents each get their own (`hurt_off_tell()`). All are `high`; none
is held by quiet hours; none goes to a pupil (D21, SG-9).

| when | to | words inside the app |
|---|---|---|
| Hurt, off (by the first-aider) | parents | the built notice, unchanged |
| | those who pick his side | "{Boy} came off hurt at 10:42. The first-aider, {adult}, is with him. Stay in sight, or send an adult." |
| | the school's medical staff | on their list at once (built), and "{Boy} came off hurt at 10:42. {sides}." |
| Knock to the head | parents, pickers, medical staff | "{Boy} had a knock to the head at 10:42. {The school's sentence.}" |
| Ambulance called (after the yes) | parents | "An ambulance was called for {Boy} at 10:50. Ring {coach} at the ground." |
| Gone to hospital (after the yes) | parents | "{Boy} left the ground for hospital at 11:05. Ring {coach}." No hospital is named: there is no field, and a wrong one is worse than none. |
| Ambulance · hospital | pickers, medical staff, director of sport | the same, to staff |
| | **DSO** | "A boy was taken to hospital from a school match today. Open SCRBRD." No name, no match, no link to the record (SG-12's notice, GA-I19 piece 3; built here if that slice is not). |
| Left with his parent | pickers, medical staff | "{Boy} left the ground with his parent at 11:20." |
| Back on | parents, as built | the built notice |
| **Back on after a knock to the head** | **his coach and manager**, medical staff, director of sport | "{Boy} went back on at 10:55 after a knock to the head at 10:42. {The school's sentence.}" |
| | parents | the built "back on" notice, and the school's sentence |
| | DSO | "A boy went back on the field after a knock to the head was recorded." No name. |
| **Any undo of something told** | everyone who was told it | "The message that {an ambulance was called for} {Boy} at 10:50 was a mistake, and has been taken back." (`db/226`'s own words for "hurt, off".) The DSO's: "The notice about a boy taken to hospital today was a mistake." |

**If nobody can be told** (`parents_told` is false: his parents are not on SCRBRD), the card says so in
red: "His parents have not been told by SCRBRD. His coach must ring them."

### A knock to the head: what is certain and what is not

| | |
|---|---|
| **What SCRBRD does today** (certain, `db/226`) | While the record stands he can't be picked for another match until medical staff have looked (or, with no physio, the director has spoken to his parents). "Back on" is what happened on the field and clears nothing. |
| **The Laws of Cricket** (**not certain**) | As far as this design knows, the Laws let a fielder be substituted and a batter retire hurt and resume (Law 24, Law 25.4, as `laws.mjs` applies), and do not forbid a return after a head knock; a concussion replacement exists only where a competition's playing conditions give one (SCRBRD-114 has no such field). The builder checks the Laws text before any wording ships. |
| **CSA's concussion protocol** (**not certain**) | Not read by this design; none of it is quoted. "The boy may not go back on" is the school's and CSA's rule to state. |
| **So SCRBRD** | shows **the school's own sentence**, typed by the DSO with the page and required before she can agree, at three moments: the head-knock tap, the "Back on" tap for that boy (first-aider's and coach's screens alike), and every notice above. It records the return if it happens, tells his coach and the people above, and **never blocks the pad, the scorer or the game**. It invents no medical rule and gives no advice of its own. |

## 6 · What he can never do, what is logged, what families are told

**Never:** read any injury record, note, load, wellness or skill; a date of birth, address, ID number or
photograph; a phone number (until slice 3, and then only §3's); anything after his hours. Never type words,
attach a photograph, end or close a record, clear a boy to play, record an injury, write the other school's
record, put anyone on a match, or message a family through SCRBRD. He holds no capability, so no other
screen opens. Under an office support session his doors are shut, as `db/226`'s are.

**Logged** (who, when, which match; the boy where there is one): put on, taken off and why; the DSO's page
and its taking back; his sign-in and "I understand"; every tap with its time and held time, and who really
tapped; every "asked first" answered yes or no; every undo and who made it; his answer when a match moves;
his hours ending.

**What a family is told.** In the "hurt, off" thread: who recorded it, by name and as "first-aider", and
each step with its time. The guardian's terms gain one sentence at their next version; counsel words it.

**POPIA, marked for counsel.** A child's health information written by a volunteer. Not assumed:
1. **The ground.** The one the information officer names for `injury` (GA-I19 D6, Q2): the school's
   processing for the child's care under the guardian's terms. If counsel will not stand on it, the fallback
   is a consent per family, and a first-aider records only boys whose family has given it.
2. **The volunteer** acts under the school's authority and in confidence; "I understand" is his undertaking.
   Is that enough for a parent, and does a **hired** organisation need a written operator agreement? Does
   CSA's "service providers" rule (p35) cover a hired crew person by person or as an organisation?
3. **Names on his phone.** Both sheets sit on a personal phone for the day. SCRBRD clears them when his
   hours end, but cannot reach a phone that never comes back online.

## 7 · A match with no first-aider, and what else SCRBRD asks for

The certificate rule decides who may be first-aider; it stops no match. **Nothing stops** (Q7): not the fixture, not selection, not the pad. SCRBRD cannot see who is standing at
the ground, schools play today with a teacher and a bag, and a block would be answered with a false tick.

| who owes it | asked | words | until |
|---|---|---|---|
| **Coach and team manager** | on the day, at once, only if the first-aider who was down leaves or is taken off | "No first-aider is down for {match} now. If a boy is hurt, you record it on the match page, as now." | told once |
| **DSO** | when the keeper first tries and the page is not agreed; then every 3 days | "The school wants a first-aider on SCRBRD. One page to read, one sentence to give." | agreed, or refused with one tap (the keeper is told) |
| **The first-aider** | the day before and that morning; and when the match moves (§2) | "Open this on the phone you will carry on Saturday." | signed in; answered |
| **Keeper, and the first-aider** | 30 and 7 days before his certificate runs out, then weekly; at once if a match he is down for falls after its last day | "{Name}'s first-aid certificate runs out on {date}. He is down for {n} matches after it." | a new one is recorded, or he is taken off |
| **Medical staff**; with no physio, the director | as `db/226` and the worklist already do | | the record is ended |
| **Office** (with slice 3) | when a parent's link ends: weekly | "Check whom to ring for {Boy}: a link has ended." | checked |

No reminder names a boy on a lock screen.

> **Built (db/243): the first-aider, the day before and that morning.** Kameel, 26 Dec 2026: "Yes, by email the day
> before and that morning, once the mail account exists." From 06:00 to 21:00 and before the start: the match, the
> ground, the time, who to report to and the way in; no child, nothing medical. Worked out from the match and the line
> each time, so moved to another day, called off, taken off or not certified sends nothing; a new time or ground is told
> again. Until SCRBRD can email, a notice inside it for whoever has an account; and whoever put them on reads on the same
> sheet that SCRBRD can't email yet, and is asked to tell them. The rest of this table is not built.

## 8 · Slices

Each touches a child's health data and carries a migration, so each goes to the top building tier, and ends
with a `db/99` section, a smoke of the routes and a browser walk at 390 in both themes. The paper scorebook
and the coach's own tap stay as the fallback.

| # | what | proofs |
|---|---|---|
| **0** | The DSO reads §10, gives the head-knock sentence and agrees, for the pilot school. | the register line |
| **1 · match 2** | One `db/NN`: `match_first_aider`, `hurt_off_step`, the register kind `first_aider_page` with its sentence, `first_aider_put_on/take_off()`, `first_aid_sheet()`, `first_aid_say()`, `first_aid_take_back()`, the certificate rule (§1) with its place on the sheet, §2's hours, §5's notices and corrections. The row in "People at this match". Email sign-in. The screen, the buttons, the two "ask first" sheets, the offline queue; the coach gets the same buttons. A visiting boy: "Tell his coach". **No number.** | `db/99`: refused outside his hours, on another match, taken off, suspended, a pupil's account, under support, **with an ended, pending or marked link to a boy on either sheet**, adding himself, the page or its sentence missing: each in the same words. **No certificate, one that runs out the day before the match or mid-match, one withdrawn, one another school saw, one he recorded himself: refused, with the certificate's own sentence;** one recorded before he has an account joins him at sign-in. One standing record whoever taps first, both orders; a resend is one row; off, on, off again leaves three steps; a head step arriving after the "back on" it preceded raises the alert once; ambulance tells nobody before the yes; an undo sends one correction to each person told; the coach takes back the first-aider's "hurt, off" that day; a visiting boy writes nothing; no push names a boy. **Walk A**, signal on, 390: email, "I understand", tap boy, Hurt off, Knock to the head (sentence shown), Back on (sentence shown again); read each notice as parent, coach, physio; as DSO, a notice with no name; as a team-mate, nothing. **Walk B**, network off before the first tap: times and "not sent"; network on: one record, right times, each notice once. |
| **2** | §7: the DSO's and first-aider's askings; a moved match asks him again. | a clock-driven test of each asking and each stop; the walk as director, DSO, coach |
| **3** | The number (§3): a new DSO page and yes; the person's yes or recorded live checks; the contact check after a link ends; the harvesting notices; "who was shown my number"; the printed-list words. | `db/99`: no number before the tap, after the record ends, after his hours, without the yes, for the other school's boy, for a boy whose contacts await checking, with a queued tap; each number shown is one log row; the third boy and the read-then-undo each tell the DSO once. Walk at 390, once with no signal. |
| **Later, each on its own say** | a volunteer who turns up on the day (a code the coach confirms); a visiting boy recorded on his own coach's yes; "where is he now?" asked of the first-aider; the principal told when a keeper's list goes unanswered; a health line a parent writes | — |

**Needs before slice 1:** a DSO on SCRBRD at the pilot school and Injuries switched on (`db/226` answers
`module_off` otherwise); the lead's map of the "People at this match" sheet and the coach's offline queue.

## 9 · Decided (Kameel, 26 Dec 2026)

Seven questions, each recommended. He changed the third and corrected no other.

1. **A line on the match, not a role:** no capability, no row in the permission table; two hours either side of each day's play.
2. **The DSO agrees once a season to one page; a new page and a new yes each time SCRBRD does more.** She hears of each person put on and can take him off.
3. **A first-aid certificate is required.** "Should be required." It was recommended as recorded and shown
   only; he decided otherwise. The rule is in §1.
4. **No phone number at match 2: the coach rings.** The number comes in slice 3, only after the tap, with the DSO's yes for the person.
5. **A knock to the head: the school's own sentence first, before the DSO can agree; shown at the tap and at "Back on"; a return is recorded, never blocked, and his coach, the physio, the director and (no name) the DSO are told.**
6. **Every step names who really tapped it**, so a record the coach agreed to still shows the first-aider saw it; and at match 2 a visiting boy is only "Tell his coach".
7. **A match with no first-aider: nothing stops.** The daily list to the director and the coach's morning notice were taken away by Kameel on 30 Dec 2026, before either was built (§0).

## 10 · The page the DSO reads and agrees to

> **First-aiders on SCRBRD: what you are agreeing to** (version 1. Version 2, in force since db/254, adds the pupil, the
> adult beside him and the adult who looks after a side: `apps/web/src/views/firstaid/PageCard.jsx`)
>
> The director of sport or sports administrator may name an adult (a teacher, a parent, a hired volunteer)
> as first-aider for one match. You are told each time, and can take that person off. Nobody
> can be named without a first-aid certificate that the school has seen and that is valid on the day.
>
> **From two hours before play to two hours after, on their own phone, they can:**
> - see the names on both team sheets;
> - record that one of our boys is hurt and has come off, and tap what happened: a knock to the head,
>   first aid given, rang his parent, ambulance called, gone to hospital, left with his parent, back on.
>
> **They cannot** type anything or record a diagnosis. They see no phone number, no health detail, no
> injury record, no address, date of birth or ID number, and nothing once the hours end.
>
> **They are told** to stay in sight of another adult whenever they are with a boy. SCRBRD cannot check this.
>
> **When they record something, SCRBRD at once tells** the boy's parents, his coach and the school's medical
> staff. You are told, with no name, when a boy goes to hospital, or goes back on the field after a knock
> to the head. SCRBRD does not stop a boy going back on.
>
> **The school's rule on a knock to the head.** Write it here in one sentence, from the school's own
> policy. The first-aider and the coach see it when a knock is recorded and again if the boy is put back on.
> [ ______________________________________________ ]
>
> You agree once for the {year} season and can take it back at any time; it takes effect at once. If
> SCRBRD later does more, such as showing a first-aider a parent's number, you will be asked again.
>
> [ I agree ]     [ I do not agree ]
