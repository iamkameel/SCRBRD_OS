# The first-aider, for one match

**Status:** design for Kameel's review, 26 Dec 2026. Nothing here is built. **Decided (Kameel, 24 Dec):** a
first-aider, for one match, before match 2, and only after the school's safeguarding officer (DSO) agrees.
**26 Dec:** "our own system should be prompting for these things": SCRBRD asks whoever owes something, and keeps asking.
**Stands on:** `db/226`, `GA-I19_medical_review.md`, `SAFEGUARDING_DSO.md` §2 to 4 and K5, `READERS_child_data.md`
F and L, ADR 0001 and 0003, `db/222`, `trip_contacts()` (`db/116` §8), `NOTIFICATIONS.md` D14 and D21,
`docs/pilot/PILOT_PLAN.md:42`. Every table, function and migration name below is a proposal.

## 0 · In one page

**Today.** A parent, a teacher or a hired volunteer stands at the boundary with a bag. A boy goes down.
SCRBRD gives him no name, no number and nowhere to write. Only the coach can record "hurt, off" (`db/226`).

**What this adds.** A school puts one named adult down as **first-aider for one match**. On his own phone,
for that match and a few hours either side, he gets one screen:

1. **The two team sheets**, names only: what the scorer already sees.
2. **Tap a boy, tap "Hurt, off".** That writes the *same* record the coach's tap writes. One hurt boy, one
   record, whoever tapped first.
3. **Then, for that boy only:** what SCRBRD holds about his health (in the pilot: nothing, and the screen
   says so in words), and his parent's number to ring. Each look at a number is logged and the family can see it.
4. **Big buttons for what happened**, each stamped with the time: *Knock to the head · First aid given ·
   Rang his parent · Ambulance called · Gone to hospital · Left with his parent · Back on.* No typing, no
   diagnosis. It works with no signal and sends when the signal returns.

**SCRBRD then tells, at once:** his coach, his parents, the school's physio; and the DSO, with no name, if
an ambulance was called, he went to hospital, or he went back on after a knock to the head.

**He is not a role.** No capability, no place in the permission table: a line on the match, like an
umpire, read by closed functions that ask "is this caller that line, inside its hours?". After them, nothing.

**The DSO agrees twice, never on a Saturday:** once a season to the page in §10, and once a season for each
person who is not already checked staff. Without the DSO's yes for him, a first-aider can still record;
he is not shown a phone number, and the coach rings.

**No first-aider down for a match?** SCRBRD asks the director of sport at seven days, three days, the day
before and that morning, and tells the coach that morning. **Nothing stops.** The coach records, as now.

**Smallest first:** slice 1 alone (the line, the screen, the buttons, the notices) is useful at match 2.
The number, the prompts and the visiting side follow. **Seven questions** are in §9; each can be answered yes.

## 1 · Who may be one, and who says so

| | decision |
|---|---|
| **Who** | An adult. Whoever puts him on says so, and that person's name and the time are kept (the `db/222` rule). A pupil's account, a disabled account or a suspended adult (`safeguarding_suspension`) is refused, in the same words for all three. |
| **Not** | Anyone playing, scoring or umpiring that match (he would be busy when it matters); the parent of the hurt boy *may* be the first-aider, see §4. |
| **Who asks** | SCRBRD asks the school's keeper (below) for every fixture that has none (§7). A coach or team manager may also ask from the match page: "We need a first-aider"; that goes to the keeper. |
| **Who puts him on** | The keeper of `db/222`: the director of sport or the sports administrator **of the school he acts for** (`match_officials_keeper()`), from the same "People at this match" sheet. Not a coach, not a league, not the platform. |
| **Which school** | The line names one school: the one that put him on. He acts for that school's boys. Each school in the match may put on its own (at most two a side). The home school is asked first; an away side with a parent travelling may put her on for its own boys. |
| **Certificate** | Recorded, shown, **not required** (Q3): "First-aid certificate seen by {keeper}, valid until {date}" or "No certificate recorded". For staff it is the `first_aid` line already in the clearance register (`clearance-api.mjs` KINDS); for an outsider it is two fields on his line. SCRBRD keeps no copy of the document. |
| **Role or not** | Not a role (Q1). ADR 0003 says a first-aid volunteer is "a fixture-scoped assignment of an existing role, and if … no existing role fits, it passes test one". None fits: a fixture-scoped `medical` could write a clinical record; a fixture-scoped `coach` picks the side. A new role would cost the matrix, `db/99` and a paste, and still could not say "only the boy who is down, only for these hours": `role_assignment` is boxed by date, not by hour, and a capability opens every row in its scope. So he is ADR 0003's second shape, **a record of its own**: `match_first_aider`, read by closed functions. |

### What the DSO agrees to, and once for what

| the DSO's yes | once per | recorded as | without it |
|---|---|---|---|
| **The page** (§10): what any first-aider reads and writes | school, season; again whenever the page's version changes | a `safeguarding_register` line, kind `first_aider_page`, by `safeguarding.authorise` (the K5 pattern) | nobody at the school can be put on. The keeper is told why, and the DSO is asked (§7). |
| **The person**, if he is not staff with live checks | person, season. Never per match | a register line, kind `first_aider_person`, naming his line | he may be put on **to record only**: no phone number, no health line. The coach rings. |

Staff "with live checks": every check the clearance register requires of the role he already holds is
current (`clearance_requirement`). For an outsider SCRBRD does not decide which checks CSA requires: the
DSO's yes is her saying she has seen what the school's policy asks. **Not certain, for the DSO:** whether
CSA's "service providers" rule (p35) covers a hired ambulance crew person by person or as an organisation.

A school with **no DSO** cannot switch this on. That is deliberate and is what Kameel asked for.

### A volunteer from outside, in a minute, on his own phone

Two ways in. Both end with an ordinary sign-in, so every tap has a real person behind it (`hurt_off.recorded_by`).

1. **Known before the day (slice 1).** The keeper types his name and email. SCRBRD emails him the day
   before and that morning: "You are down as first-aider for {side} v {side}, Saturday 09:00. Open this on
   the phone you will carry." He taps, signs in with Google or the emailed link, and the line links to him
   at that first sign-in, proved by his sign-in provider (exactly `school_official_signs_in()`, `db/222` §3).
   Until then no account exists and none is made.
2. **Turned up on the day (slice 4).** The coach or keeper opens "People at this match" and shows a code on
   his own phone. The volunteer scans it, signs in, types his name and ticks "I am 18 or older". The
   coach's phone then asks: **"Is this Thandi Mokoena, standing with you? Yes / No."** Yes links him. A
   person linked this way has no DSO yes, so he records only.

His first screen, once: three sentences from §10 and one button, **"I understand"**; the time is kept.
**Out after:** when the hours end (§2) the screen reads "Your first-aid duty for this match has ended. Thank
you. Anything not yet sent will still be sent." He keeps an account with no school (SCRBRD-140), which reads nothing.

## 2 · From when to when

Worked out from the match each time he asks, never stored, so a match that moves takes them with it.

| | rule |
|---|---|
| **Opens** | 2 hours before the match's start time. |
| **Closes** | 2 hours after the match ends: the result or stumps if recorded, else `fixture_ends_at()` (what `db/226` uses). While the match is live and running over, it stays open. Hard stop: the end of the day after the start, by the clock in Johannesburg. |
| **A match that moves** | New time, new hours. He is emailed the new time as the umpire is (`db/219`'s way). |
| **Ends early** | The keeper takes him off; the match is called off; the DSO takes back her yes (page or person); his account is disabled or he is suspended; he taps **"I'm leaving"** (then the keeper and the coach are told there is no first-aider, §7). |
| **After it closes** | He reads nothing. A tap kept on his phone with no signal is still accepted for 7 days if the moment it was made falls inside the hours (`db/226`'s `p_held_ms` rule): writes arrive, reads don't. |

## 3 · What he reads

| what | of whom | when | how |
|---|---|---|---|
| **Names and shirt numbers** on the match sheet | both sides | all his hours | `first_aid_sheet(match)`. What the scorer and the umpire read. Kept on his phone for no-signal use; cleared when his hours end (as far as a browser can promise; said plainly in §6). |
| **The health line** | one boy of *his* school, while that boy's "hurt, off" stands in this match | from the tap until the record ends or his hours do | `first_aid_card(hurt)`, logged |
| **Whom to ring**: the boy's emergency contacts in their order (name, relationship, number, the short note: "works nights") | the same boy, the same condition, **and the DSO's yes for him** (or checked staff) | the same | the same function, logged per number shown; a tap rings from his own phone |
| **His own entries** for this match | boys he recorded | his hours | so he can see what he has already tapped |

**Only the boy who is down, and only after the tap.** `trip_contacts()` opens a whole bus to one driver for
a day because he may have to ring for any child; a first-aider rings for the one in front of him. The tap
is on the record before anything is shown, and it tells the boy's coach, parents and physio: nobody can tap
a boy quietly to see a number.

**Allergies, asthma, medicines.** SCRBRD holds none for any child: there is no column for them, and the
pilot leaves boys' medical details out of both matches (`PILOT_PLAN.md:42`, `PILOT_LOAD.md:40`). An empty
space would read as "none". So the card says, in full:

> **SCRBRD holds no medical details for this boy.** That does not mean he has none. Ask him, his coach or
> his parent.

If the physio has an open injury record for him, the card adds one line: "The school's medical staff have
an open record for him. Ask them: {name}." No nature, no note. A line a parent writes for a first-aider
("carries an inhaler") is a later design with its own consent.

**The number: he rings, from his own phone.** Not through the school (SCRBRD has no telephony, and a relay
that fails with a boy on the ground is worse than none). Without the DSO's yes for him, or with no signal,
the card says instead: "His coach has the number: {coach's name}." Numbers are never kept on his phone.

**The other school's boys: their own coach's yes, there and then (Q6).** He can tap a visiting boy "Hurt,
off", because he may be the only first-aider at the ground. That tap is **held**, not written to the
visiting school's record: SCRBRD tells that side's coach and manager at once ("The first-aider at the ground
says one of your boys is hurt. Open the match."), and the coach's screen asks **"{Boy}: record it? Yes /
Not hurt"**. Yes writes the record under the coach's name with the first-aider's times and buttons attached.
He never reads a visiting boy's health line or number; the card says "Tell his coach: {name on the sheet}."
If the visiting school is not on SCRBRD, nothing is kept and the screen says so.

## 4 · What he writes

**The screen at 390 wide, one thumb, in the sun.** High contrast, both themes; nothing under 12px; every
button at least 56px tall (the floor is 44); no typing, no dropdown, no swipe.

```
┌ First aid · 1st XI v Visitors ┐   ┌ ‹ S. Dlamini · Hurt, off 10:42 ┐
│ HURT NOW                      │   │ SCRBRD holds no medical details…│
│  S. Dlamini    off 10:42    › │   │ [ Ring his mother   082 …     ] │
│ 1st XI          Visitors      │   │ [ Knock to the head ] [ First  ]│
│  7 S. Dlamini    …            │   │ [ aid given ] [ Rang his parent]│
│ Tap a boy who is hurt         │   │ [ Ambulance called ] [ Gone to ]│
│ 2 not sent yet · no signal    │   │ [ hospital ] [ Left with his   ]│
└───────────────────────────────┘   │ [ parent ]   [ Back on ]        │
                                    └─────────────────────────────────┘
```
(The buttons are one to a row, full width; the sketch folds them to save lines.)

Two taps to record a boy: his name, then **Hurt, off** (a confirm sheet, so a slip of the thumb is not a
notice to his mother). Then one tap per button. A tapped button shows its time and "Undo" for the rest of
the day.

| button | kept as | note |
|---|---|---|
| Hurt, off | `hurt_off` row, `off_at` (as `db/226`) | the door to everything else |
| Back on | `hurt_off.back_at` (as `db/226`) | what happened, never a clearance |
| Knock to the head | step `head` | what was seen, not "concussion" (§5) |
| First aid given | step `aid_given` | ice, a plaster, a strap: SCRBRD does not ask which |
| Rang his parent | step `parent_rung` | he rang; not what was said |
| Ambulance called · Gone to hospital · Left with his parent | steps `ambulance`, `hospital`, `with_parent` | where the boy is now |

**No diagnosis, no body part but the head, no words.** The head is the one place that changes what must
happen next; everything else is the physio's to write. There is no column for text, so none can be typed
(`db/226`'s rule: "there is no column for either").

**One hurt boy, not two records.** `db/226` already holds one standing record of a boy in a match
(`hurt_off_standing`). The first-aider's door, `first_aid_say()`, writes that same table:

- nobody has recorded him: it inserts the `hurt_off` row, `recorded_by` = the first-aider;
- the coach got there first: the answer is `already`, the same row comes back, and the buttons attach to it;
- the coach taps after him: `hurt_off_say()` answers `already`, as built. No body of `db/226` changes.

The buttons are a new table beside it, `hurt_off_step`: phone-made id (a resend is one row), the `hurt_off`
row, the kind from the closed list, the time (ours less how long the phone held it), who, and "taken back"
with who and when. Closed like `hurt_off`: no privilege, no policy, functions only. The coach and the team
manager get the same buttons on the record they already see, so a match with no first-aider still has
"Ambulance called".

**No signal.** Taps queue on the phone with how long they were held, in order, and send themselves; the
foot of the screen counts what is unsent. A queued "Hurt, off" shows no number (§3) and says why. Times are
the server's less the held time (`db/221`'s way), so a wrong phone clock does not matter.

**Who reads what he wrote.** The readers `hurt_off_list()` already has and no new one: the school's medical
staff, the boy's family, whoever picks that side, and the head who closes it where there is no physio. They
see each button with its time and who tapped. The first-aider sees his own match during his hours. The DSO
reads nothing of the record. Team-mates, the captain, other families, the scorer, the other school and the
public read nothing (K3, N2).

Kept as long as the `hurt_off` row it hangs from, which follows the injury record's retention (GA-I19 D11).
**Marked:** `db/226` names no period of its own; the information officer's answer for `injury` should name it.

**Who corrects it.** He takes back his own button the same day (kept, struck through, both versions in the
record). "Hurt, off" by mistake: whoever recorded it, the same day, as built (`mistake`), and the parents
get the built "recorded by mistake" notice. After that, nobody edits: the physio ends the record with
*injury* or *nothing*, and her record is the clinical truth. He can never end one.

**A first-aider who is the boy's parent** may record: it is first aid, not the clinical record GA-I19 D4 bars her from.

## 5 · Whom SCRBRD tells, and in what words

Every push is the pointer (`NOTIFICATIONS.md` D14): "You have a notice that needs you now." **No name, no
side, no school, no "hurt", no "hospital" on any lock screen.** The words below are inside the app, behind
`medical.status.read` over the boy (parents: their own notice each, as `hurt_off_tell()`). All are `high`;
none is held by quiet hours; none goes to a pupil (D21, SG-9).

| when | to | words inside the app |
|---|---|---|
| Hurt, off (by the first-aider) | parents | the built notice, unchanged: "{Boy} was hurt and came off the field at 10:42. …" |
| | those who pick his side | "{Boy} came off hurt at 10:42. The first-aider, {adult}, is with him." |
| | the school's medical staff | it is on their list at once (built); plus a notice: "{Boy} came off hurt at 10:42. {sides}." |
| Knock to the head | parents, his side's pickers, medical staff | "{Boy} had a knock to the head at 10:42. The first-aider recorded it. {the school's own sentence, if it has given one}" |
| Rang his parent | nobody | it is on the record |
| Ambulance called | parents | "An ambulance was called for {Boy} at 10:50. Ring {coach's name} at the ground." |
| Gone to hospital | parents | "{Boy} left the ground for hospital at 11:05. Ring {coach's name}." SCRBRD does not name the hospital: no field, and a wrong one is worse than none. |
| Ambulance · hospital | pickers, medical staff, director of sport | the same, to staff |
| | **DSO** | "A boy was taken to hospital from a school match today. Open SCRBRD." No name, no match, no link to the record (SG-12's notice, `GA-I19` piece 3; if that slice is not yet built, this builds its notice). |
| Left with his parent | pickers, medical staff | "{Boy} left the ground with his parent at 11:20." |
| Back on | parents, as built | "{Boy} went back on at 10:55. …" |
| Back on **after** a knock to the head (Q5) | medical staff, director of sport; DSO with no name | "A boy went back on the field after a knock to the head was recorded." |

**If nobody can be told** (his parents are not on SCRBRD: `parents_told` is false), the first-aider's and
coach's card says so in red: "His parents have not been told by SCRBRD. Ring them."

### A knock to the head: what is certain and what is not

| | |
|---|---|
| **What SCRBRD does today** (certain, `db/226`) | While the record stands he can't be picked for another match, until medical staff have looked (or, with no physio, the director has spoken to his parents). "Back on" is what happened on the field and clears nothing. |
| **The Laws of Cricket** (**not certain**) | As far as this design knows, the Laws let a fielder be substituted and a batter retire hurt and resume (Law 24, Law 25.4, as `laws.mjs` already applies), and say nothing that forbids a return after a head knock. A like-for-like concussion replacement exists only where a competition's playing conditions give one (SCRBRD-114's model has no such field). The builder confirms against the Laws text before any wording ships. |
| **CSA's concussion protocol** (**not certain**) | This design has not read it and quotes none of it. The brief's "the boy may not go back on" is taken as the school's and CSA's rule to state, not SCRBRD's. |
| **So SCRBRD** | records the knock; tells the people above; shows **the school's own sentence** on the card and in the notice (one line the DSO or physio types once in Settings, from the school's policy, for example its return-to-play rule); shows nothing if the school has given none; **never blocks the pad, the scorer or the game**; and reports a return after a head knock upward. It invents no medical rule and gives no advice of its own. |

## 6 · What he can never do, what is logged, what families are told

**Never:** read any boy who is not down; any injury record, note, load, wellness or skill; a date of birth,
address, ID number or photograph; a number before the tap, or of the other school's boy; anything after his
hours. Never type words, attach a photograph, end or close a record, clear a boy to play, record an injury,
put anyone on a match, or message a family through SCRBRD. He holds no capability, so no other screen opens.
Under an office support session his doors are shut, as `db/226`'s are.

**Logged** (who, when, which match; the boy where there is one): put on, taken off and why; each DSO yes and
its taking back; his first sign-in and "I understand"; every card opened and **every number shown**
(`access_log`, naming the boy, as `trip_contacts` reads are); every tap with its time and held time; every
undo; a held visiting-side tap and the coach's answer; his hours ending.

**What a family is told.**
- Where a parent sees "who else can see these numbers" (STEP4 P7a): "A first-aider at a match, only after
  he has recorded that your son is hurt, only for that match. Approved by the safeguarding officer on {date}."
- In the "hurt, off" thread: who recorded it (the first-aider's name) and each button with its time.
- In "who read my child's record": "{Adult}, first-aider, was shown your number at 10:43 on Saturday."
- The guardian's terms gain one sentence at their next version; counsel words it (below).

**POPIA, marked for counsel.** A child's health information in a volunteer's hands, for hours. Not assumed:
1. **The ground.** The one the information officer names for `injury` (GA-I19 D6, Q2): the school's
   processing for the child's care under the guardian's terms. If counsel will not stand on it, the fallback
   is a consent per family, and a first-aider then records only.
2. **The volunteer** acts under the school's authority and in confidence; "I understand" is his undertaking.
   Is that enough for a parent, and does a **hired** organisation need a written operator agreement?
3. **The other school's boy.** A held tap gives a host volunteer a name off the sheet and a time before his
   coach says yes. Is that within the fixture's purpose?
4. **Names on his phone.** The sheets sit on a personal phone for the day. SCRBRD clears them when his hours
   end, but cannot reach a phone that never comes back online.

## 7 · A match with no first-aider, and everything else SCRBRD asks for

**Nothing stops** (Q7): not the fixture, not selection, not the pad. SCRBRD has no knowledge of who is
standing at the ground, schools play today with a teacher and a bag, and a block would be SCRBRD inventing a
rule and would be answered with a false tick. What SCRBRD does is ask, by itself, until answered:

| who owes it | asked | words | until |
|---|---|---|---|
| **Keeper** (director of sport, sports administrator) | 7 days, 3 days, 1 day before, and 06:30 on the day; a row in the operations home's blockers (GA-I09–I11), by date and team | "No first-aider is down for 1st XI v Visitors, Saturday. Put one on, or say one will be there without SCRBRD." | one is on, or he answers **"There will be one, not on SCRBRD"** (kept, with his name), or the match is off |
| **Principal** | once, the evening before, if the keeper has not answered | the same, "and nobody has answered" | the same |
| **Coach and team manager** | 06:30 on the day, and at once if the first-aider leaves or is taken off | "No first-aider is down for today. If a boy is hurt, you record it on the match page, as now." | told once |
| **DSO** | when the keeper first tries and the page is not agreed; then every 3 days. When a person waits for her yes: at once, at 3 days and 1 day before his first match | "The school wants a first-aider on SCRBRD. One page to read and agree." / "{Adult} is waiting for your yes to act as first-aider this season." | agreed, or refused with one tap (the keeper is told) |
| **The first-aider** | the day before and that morning | "Open this on the phone you will carry on Saturday." | he has signed in |
| | 20 minutes after "Hurt, off" with no later button, then every 20 minutes during his hours | "S. Dlamini: where is he now? Back on · Left with his parent · Gone to hospital · Still with me" | answered; when his hours end, the question passes to the coach |
| **Medical staff**; or with no physio, the director | as `db/226` and the worklist already do | | the record is ended |

No reminder names a boy on a lock screen. The away school's keeper is asked once, three days before: "The
home school has no first-aider on SCRBRD for Saturday", with the same two answers.

## 8 · Slices

Each touches a child's health data and carries a migration, so each goes to the top building tier. Each ends with a `db/99` section, a smoke of the routes,
and a browser walk at 390 in both themes. The paper scorebook and the coach's own tap stay as the fallback.

| # | what | useful alone? | proofs |
|---|---|---|---|
| **0** | The DSO reads §10 and agrees, on paper, for the pilot school. Recorded in the register by hand. No code. | it is the gate | the signed page |
| **1** | One `db/NN`: `match_first_aider`, `hurt_off_step`, the register kind `first_aider_page`, `first_aider_put_on/take_off()`, `first_aid_sheet()`, `first_aid_say()`, the hours, the notices of §5. The sheet row in "People at this match". Sign-in by email (way 1). The screen, the buttons, the offline queue. The coach gets the same buttons. **No number, no health card beyond the fixed sentence.** | **yes: match 2.** He records; everyone is told | `db/99`: a first-aider outside his hours, of another match, taken off, suspended, a pupil's account, under support: each refused; one standing record whoever taps first, in both orders; a resend is one row; no step without a standing record; the table is unreachable but through its functions; the DSO page missing refuses the put-on; a notice names no boy in its push. **Walk A:** signal on, 390: sign in from the email, "I understand", tap boy, Hurt off, Knock to the head, First aid given, Back on; as the parent, the coach and the physio, read each notice; as a team-mate and the DSO, find nothing. **Walk B:** the same with the network off from before the first tap: buttons show times and "not sent"; network on: one record, the right times, notices sent once. |
| **2** | The card: the health sentence, the physio line, the number after the tap; `first_aider_person`; `access_log`; the P7a sentence and "who read my record" | yes | `db/99`: no number before the tap, after the record ends, after his hours, without the DSO's yes, for the other school's boy, with a queued tap; each number shown is one log row naming the boy. Walk: ring from the card at 390; with no signal the card names the coach. |
| **3** | The prompts of §7: the blocker row, the four askings, the DSO's askings, "where is he now?" | yes | a clock-driven test of each asking and each stop; the walk as director, DSO and coach |
| **4** | The visiting boy (held tap, his coach's yes); the on-the-day code (way 2); the DSO's no-name notices; the school's own head-knock sentence | yes | `db/99`: a held tap writes nothing to the visiting school until the yes; "Not hurt" leaves nothing; the DSO's notice carries no id of a child. Walk with two schools, once offline. |

For match 2: slices 0 and 1. Without slice 2 the first-aider records and the coach rings.

**Needs before slice 1:** a DSO on SCRBRD at the pilot school and Injuries switched on (`db/226` answers
`module_off` otherwise); the lead's map of the "People at this match" sheet and the coach's offline queue.

## 9 · Questions for Kameel

Each is recommended, and each can be answered yes.

1. **A line on the match, not a role:** no capability, no row in the permission table; 2 hours before to 2 after. It is the only shape that can say "only the boy who is down".
2. **The DSO agrees once a season to the page, and once a season per person who is not checked staff; never per match.** A yes needed every Saturday would be given without reading.
3. **A first-aid certificate is recorded and shown, not required.** Requiring one is the school's rule to make; SCRBRD would be refusing the teacher with the bag.
4. **He sees the parent's number only after recording that boy as hurt, rings from his own phone, and the family can see that he was shown it.**
5. **A knock to the head: SCRBRD records, tells, shows the school's own sentence and never stops play; a return to the field after one goes to the physio, the director and (no name) the DSO.**
6. **A visiting boy is recorded only when his own coach taps yes; the first-aider never sees his number.** Nothing need be signed between two schools before match 2.
7. **A match with no first-aider: SCRBRD asks four times and tells the coach; nothing stops.**

## 10 · The page the DSO reads and agrees to

> **First-aiders on SCRBRD: what you are agreeing to** (version 1)
>
> The director of sport or sports administrator may name an adult (a teacher, a parent, a hired volunteer)
> as first-aider for one match. SCRBRD shows whether the school has seen a first-aid certificate; it does not require one.
>
> **From two hours before the match to two hours after, on their own phone, they can:**
> - see the names on both team sheets;
> - record that a boy is hurt and has come off, and tap what happened: a knock to the head, first aid
>   given, rang his parent, ambulance called, gone to hospital, left with his parent, back on. They cannot
>   type anything, and they cannot record a diagnosis.
>
> **Only after they record that one of our boys is hurt, and only for that boy, they can:**
> - see whatever SCRBRD holds about his health. Today that is nothing, and the screen says so;
> - see his parents' phone numbers, to ring them. Each time a number is shown it is logged, and his family
>   can see who was shown it and when.
>
> **They can never** see any other boy's details, any injury record or note, an address, a date of birth or
> an ID number; and nothing at all once the match hours end.
>
> **When they record something, SCRBRD at once tells** the boy's parents, his coach and the school's medical
> staff. You are told, with no name, when an ambulance is called, a boy goes to hospital, or a boy goes
> back on the field after a knock to the head.
>
> **Your part.**
> 1. You agree to this page once for the season. Without it, no first-aider can be named.
> 2. For anyone who is not a member of staff with their checks up to date, you agree to that person once
>    for the season, having seen what the school's policy asks of them. Until you do, they can record but
>    cannot see a phone number.
> 3. You can take back either agreement at any time. It takes effect at once.
>
> [ I agree, for the {year} season ]     [ I do not agree ]
