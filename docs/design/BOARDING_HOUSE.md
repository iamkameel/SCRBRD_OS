# The boarding house: the design

**Status:** design (Fable, 24 Dec 2026). Slice 1 is live (#584, commit 8cc4f677, db/233, pasted 26 Dec), off until it is granted to a school; the later slices are not built. Opus builds from it; Sonnet records Kameel's answers.

**Kameel's calls, 25 Dec 2026 (on the board).** Where they differ from the text below, they win.

| | decided |
|---|---|
| Q3 | As recommended: three things only (his availability, receiving him, not coming back tonight), each on the parent's own yes, taken back at once |
| Q5 | As recommended: "hurt today" at once, and a short handover from the coach or physio. Not his medical record |
| Q9 | As recommended: 30 minutes, the house; 60, the house master, the coach and the manager; his parents once the house master says "He is not here" |
| Q7 | **Not as recommended: "Always, for everybody on the house's staff."** So there is no duty window on reading the day's list. What still holds: only the staff the office has named for **his own** house, by dated rows that end when they leave it; only their own boys; every read logged; suspended by the DSO at once. A duty roster stays only for who is told first when a boy isn't back. Counsel reads this with L1: it is a standing view of where children are |
| Q10 | As recommended: a concern about a house is hidden from an officer who lives in it |
| Q12 | As recommended: two sentences in the parents' terms before the first real family agrees. Because of Q7 they say "the staff of his house", not "the house staff on duty" |

The other seven are as recommended unless he says otherwise.

**Read, and nothing else:** `READERS_child_data.md`, `SCRBRD-124_lift_clubs.md`, `GA-I20_parent_action_list.md`, `SAFEGUARDING_DSO.md` (§0–1, 3, 4.4–4.5, 6.5–6.6), `NOTIFICATIONS.md` (D7), `ACCOUNT_LIFECYCLE.md` (headings, §5), `GUARDIAN_TERMS.md` §1, `PUBLIC_DATA.md` N4, `roles.mjs` (`guardian`, `teammanager`, `dso`, `transportcoordinator`), and of what they name: `db/00` `role_assignment`, `db/08` `trip` and `trip_mark()`, `db/34` header, `db/116` §8.
**Numbers marked (assumption)** are mine, not the repository's.

---

## 0 · One page: the questions for Kameel

**What it is.** A boarder's parents may be hours away. On a match day the adults who feed him, count him and sit with him if he is hurt are his house. Today SCRBRD tells the house nothing. This gives the house on duty one list on a phone: our boys today, where each is playing, when he leaves, how he travels, when he is due back, who is hurt, and who is not back. It gives the house nothing else about a boy, and it never makes the house his parent.

**Four things I found that shape the design.**
1. The designs and the parents' terms say SCRBRD keeps a boy's "boarding house" (READERS A4; terms, "What we keep"). I found no such column in `db/`. So nothing is recorded today, and nothing has to be migrated.
2. The bus has no roll of boys. A `trip` has one driver, planned times and two marks for the whole bus (`db/08`). "On the bus" for one boy is worked out (on the sheet, no lift), and "back" for one boy is recorded nowhere. The house's own tap is the first record of it.
3. A role's dates are days, not hours (`role_assignment.valid_from/until`), and a role's scope is a school, a team or a fixture. There is no house scope and no hour hand. So duty cannot be an ordinary role; it has to be a dated row that a function reads, as a lift driver's day is.
4. The terms are still `popia-2026-01` only because no real family has agreed to them. The house is a new reader. Deciding Q9 before the first family agrees costs two sentences; after, it costs asking every family again.

| # | the question | I recommend | what it costs if wrong |
|---|---|---|---|
| **Q1** | Who says a boy is a boarder, and of which house? | **The office, from the school's own boarding list**, by the same door as the school's register (SCRBRD-140). Dated rows; a change is an act. Never typed by a coach, a parent or the house. | A house reading a day boy, or the wrong house reading a boy: a child's whereabouts to adults with no duty to him. |
| **Q2** | May others see that he boards? | **His family, the office, his own house, and his side's coach and manager on the day's travel list** ("back to Clark House"). Not team-mates, other parents, the other school, scouts or the public (N4 already). | Too narrow: a coach hands a boarder to nobody at the gate. Too wide: where a child sleeps, to people who only need his batting order. |
| **Q3** | May the house ever answer for a parent? | **Only three things, each a separate yes from her, on her own link, taken back at once:** answer availability; **receive him** off a bus or a lift; say he is not coming back tonight because he left with her. **Never** the terms, the public name, health monitoring, his sign-in, scouts, the passport, or a seat in another family's car. | Too much: the school consenting to itself about a child, which is what POPIA's "competent person" exists to stop. Too little: a boy with parents abroad is never "available" and nobody can mark him handed over. |
| **Q4** | A lift with another family, for a boarder whose mother is abroad? | **Still hers alone** (lifts rule 1: per child, per lift). She can tap from anywhere; the house may ask for the seat, she confirms. | If the house may consent: a boy in a car no parent agreed to, the first of the three failures lifts was built to stop. If not: some boarders ride the bus only. |
| **Q5** | What does the house learn about a boy hurt today? | **"Hurt today" at once, and a handover a coach, manager or physio writes for the house:** what happened, what to watch for, what he and his parents were told, who to ring. Open 72 hours (assumption), logged. **Not** the injury record, its history or the clinical words. | Too little: a concussed boy goes to bed and the matron was told nothing. Too much: every house reading the physio's file. |
| **Q6** | Is the matron medical staff or the house? | **The house.** If she is the school's nurse, the school appoints her `medical` as well, by whoever answers for clinical access (not the office). The house screen never draws what that role opens. | A title becoming a key to every boy's clinical notes at the school. |
| **Q7** | By duty or by title? | **By duty for everyone.** The house master and matron hold a standing duty the office dates by term; a tutor holds a dated shift the house master gives or hands over from his phone. Reads stop **two hours after the shift ends, or when the last boy is marked back, whichever is later** (assumption). | Standing access for every tutor who once did a weekend. Or the opposite: the list going dark while a boy is still out. |
| **Q8** | One phone passed round the house? | **Not in the first slices: each adult signs in as himself.** Later, a house phone that shows the list and takes "back" taps, each tap filed under whoever is on duty; numbers to ring, the handover and anything done for a parent ask for the person's own sign-in. Does Westville use a duty phone? | A shared phone on a common-room table showing where forty boys are and their parents' numbers. |
| **Q9** | When one isn't back, who is told, and when? | **30 minutes late: the house on duty. 60: the house master, and the side's coach and manager. Parents only after the house master taps "He is not here"**, never by the clock. The school's own missing-child procedure stays the rule; the screen says so. | Automatic: a mother abroad told at 21:00 her son is missing because someone forgot a tap. Never: a parent the last to know. |
| **Q10** | A concern about the house, and a DSO who lives in it? | **A concern about house staff is hidden from any DSO who is staff of that house**, and goes to the school's other DSOs, or the union's if there are none. **About the house master, the union's DSO is told too**, as for the principal. The house sees no concern, no count, no receipt but the reporter's own. | A boy's report about his house master read first by the house master's colleague at breakfast. |
| **Q11** | A house master who also coaches the boy? | **Two roles, read apart. He may not answer for a parent about a boy whose side he coaches or picks**; another house adult or the parent does. | One man saying "available" for a parent, to himself, and picking the boy. |
| **Q12** | The terms: new version? | **No new version if decided before the first real family agrees:** two sentences corrected in place (§6). After that, `popia-2026-02` and every family asked again. | See finding 4. |
| **Q13** | Weekly boarders | **On the house's list Monday to Friday; on a Saturday only if the house marks him "in this weekend"**, and his parents are told it did. | A house counting a boy who went home on Friday, or not counting one who stayed. |

---

## 1 · The model

### 1.1 Plain words

A school with boarding has **houses**. A **boarder** is a boy with a dated place in one house. **House staff** are adults the office has named for a house. A **duty** is a stretch of hours in which one or more of them answer for the house. On a day when a boarder is on a published team sheet, the house on duty reads **his day**: a short row worked out from the fixture, the bus, his lift and his availability. The house adds its own **marks**: left, back, not returning tonight. A parent may give the house a **standing instruction** to do three named things for her. An adult who dealt with an injury may write the house a **handover**.

A boarding house is not a sporting house (RECOGNITION Q2 deferred those) and not a side. The words "house master" and "matron" are labels on a person's place in a house; no rule reads them (ADR 0003).

### 1.2 Tables (one new migration; `db/01` and `db/09` do not move)

| table | holds | written by |
|---|---|---|
| `boarding_house` | school, name, duty phone number (the house's, never a person's own), breakfast and supper times, active | the office |
| `boarder` | player, house, `kind` (`full`, `weekly`), `valid_from`, `valid_until`, who set it | the office only; one open row per boy; an ending is an act |
| `boarder_weekend` | boarder, the date, "in this weekend", who said | the house on duty |
| `house_staff` | person, house, label, `valid_from`, `valid_until`, `may_roster` | the office |
| `house_duty` | person, house, `starts_at`, `ends_at` (times, not days), `standing` (true for a term-long duty), given by, handed over from | the office; a `may_roster` holder; the person on duty, handing over to a named colleague who accepts |
| `house_mark` | boarder, fixture, `kind` (`left`, `back`, `not_returning`, `not_here`), at, by, under whose duty, for `not_returning` who said so | the house on duty; `not_here` the house master only |
| `house_instruction` | boarder, the guardian's link, `what` (`availability`, `receive`, `not_returning`), version, given at, withdrawn at, recorded by (her, or the office from a signed form) | the guardian; the office from paper |
| `house_handover` | boarder, fixture, written by, the four answers, `open_until`, withdrawn at | a holder of `medical.nature.read` for that boy today (coach, assistant, manager, physio) |

### 1.3 The role and the doors

- **One role, `housestaff`**, school-scoped, holding what a spectator holds (`fixture.read`, `team.read`, `news.read`, `competition.read`) and **one new capability, `boarding.house.read`**, which no table's policy names. Like `transport.manifest.read`, it only lets a person knock on the functions below. A second, `boarding.house.manage`, is the office's (houses, boarders, staff).
- **Every read of a boy goes through a function** that asks, each time: is the module on at this school; does the caller hold `housestaff` there; is he `house_staff` of this boy's house today; is he inside a `house_duty` window (Q7); is he not suspended by the DSO (`safeguarding_suspension`, the same liveness check the three decision functions make); is this not a support session, a platform-wide key or a pad. Then it returns the named columns and nothing else, and logs (`log_restricted_read`).
  - `house_day(house, date)`: the list (§4).
  - `house_contacts(boarder)`: who to ring, on a day he is out, logged per boy. The pattern of `lift_contacts()` and `trip_contacts()`.
  - `house_handover_open(id)`: the handover, logged.
  - `house_mark_set(...)`, `house_duty_hand_over(...)`, `house_act_for(...)` (the three things of Q3).
- **Why functions and not a house scope on the role:** a new scope column changes `app_can()` and every generated policy for one module; and no policy can express "within two hours of a shift" from a date. The lift driver's day already solved this shape.
- **Off duty, a house adult reads what a spectator reads.** Fixtures and the live scorecard stay open to him, so a house master can follow his boys' match from home.

### 1.4 The switch

A module, `boarding`, like `lift_club`: the platform grants it, the principal switches it on (D17's two keys). Off by default. **Off means absent:** no "Boarder" field on a boy's file, no house column in any list, no `housestaff` in People's role list, no consent card, no menu entry, no notice kind, no sentence on any screen. A walk at a school with the module off searches every page for "boarder", "boarding" and "his house" and finds none.

---

## 2 · What stays a parent's, and what the house may do

**Never a guardian link.** A house adult holds no `assignment_subject` row for a boy and reads nothing a guardian reads because of it. The house is not "the other guardian" on any screen.

| | whose | the house |
|---|---|---|
| the school's terms, public name, health monitoring, his own sign-in, scouts, the passport, media | the parent's (his own from 18) | reads none of them, and is never asked |
| a seat in another family's car | the parent's, per lift (Q4) | may ask for the seat; she confirms |
| his availability for a fixture | the parent's or his own | answers **if** she gave `availability`; her own answer, whenever given, replaces the house's; the coach sees "answered by the house for Mrs Pillay" |
| receiving him off the bus or a lift's `back` leg | the parent's at the gate (lifts §1.6) | receives **if** she gave `receive`: the driver marks "handed over", the house on duty taps "with us". Without it the seat waits for her, as today |
| "he left the ground with his mother for the weekend" | the parent's to say | records `not_returning` **if** she gave that; otherwise it records it as its own note and she gets a row to confirm |
| emergency contacts | the parent's to manage | reads on the day; never edits |

**How she gives it.** A card on Family → Consents, "What his house may do for you", three separate switches, each with its date and version, as her other consents are. Any live guardian may give one; a "no" from any guardian ends it (READERS rule 8). It ends by itself when he stops boarding, changes house, or her link ends. From eighteen it is his to give; she may still say no. The office may record it from a signed paper form, as it records other consents. Every act the house does under it is one notice to her ("His house answered 'available' for Saturday. Change it.") and one line in the audit naming the person, the duty and the instruction's version.

**For counsel, not for us to decide.**
- **L1.** The Children's Act, as I understand section 32, puts on a person who cares for a child for a time, without parental responsibilities, a duty to safeguard his health and wellbeing, and lets that person do what is reasonably needed for it. Does that cover a school's house staff, and does it reach as far as answering a sports fixture, or only care and emergencies? The design assumes the narrow reading: section 32 is why the house may **read** where he is and who to ring; it is not why the house may **answer**. Answering rests on the parent's own yes.
- **L2.** Does the school's boarding contract already hand the house these three things? If so the card records what was signed, and the office may tick it from the contract; if not, the card is the only source.
- **L3.** Is a house's act under a parent's instruction ever a "consent" under POPIA section 35? The design keeps every POPIA consent with the parent so the answer does not matter; counsel should confirm none of the three is one.
- **L4.** Consent to treatment when a parent cannot be reached is the Children's Act's and the school's own procedure. SCRBRD records no medical consent and the screen never suggests it does.

---

## 3 · What the house may read: the readers' rows

Tested by the map's eight rules. Rule 2: the house reads a boy's **day**, not the boy as a person. Rule 3: health in tiers; the house stands with "the side's adults" at **status**. Rule 4: a judgement stays with its authors. Rule 7: logged, and a parent may ask who read.

**New classes**

| # | class | level | who may | condition |
|---|---|---|---|---|
| W | **Boarding status** (boarder, house, weekly or full) | 2 | his family; the boy; the office; `house_staff` of his house; his side's coach, assistant and manager, on the travel and return lists only | never team-mates, other families, the other school, scouts, the analyst, media, a scorer, the public (N4). In an access request (A4) |
| W2 | **His day and the house's marks** | 2 | the house on duty; the office; his guardians (his own rows: "left 07:10 · back 17:42"); the side's staff see "back at his house" and nothing of other marks | the DSO through `house_history()`, logged, on need |
| W3 | **The standing instruction** | 2 | the guardian who gave it and the other guardian as "a guardian"; the office; the house reads which of the three stand, not who gave them | a consent-like record (K) |
| W4 | **The handover to the house** | 3 | its writer; the house on duty while it is open; the physio; the boy's guardians (it says what they were told); the office on request | never the next term's house, never a team-mate; shown to the family in full |
| W5 | **The duty rota** | 1 | the house; the office; the DSO; the side's staff see only the house's duty number | a parent sees "the house on duty" and its number, not names by standing |

**Existing classes, the house's row**

| class | the house on duty | why |
|---|---|---|
| A roster identity | name, side, age group, for its own boys on a sheet today | the day needs a name |
| A2–A5 DOB, ID, contact, home, body | **no** | the house keeps its own file; SCRBRD's is the office's |
| B the match | as any signed-in spectator at the school | level 0 |
| B2 career figures | **no** | a dossier |
| C availability | the answer and who gave it; the reason only where the house gave it | "between the family and the coach" |
| D team sheet | its own boys' places, once published: playing or not, not the order of others | it reads a boy's day, not a side |
| E honours | the side's news, as a spectator | |
| F injury | **status only**: out, until when, and "hurt today". Nature only inside a handover (W4). Never clinical words, reviews, history, the worklist | rule 3 |
| G, G2 load, wellness | **no**, and no sign a check-in exists | under the health consent, which is not the house's |
| H, H2 skills, notes | **no**, a shared note included | rule 4; a share is to the boy and his parents |
| I conduct | **no** | the house has its own discipline; cricket's is not its file |
| J safeguarding | **nothing**; a share like any named adult, by a DSO's act | rule 5; §5 |
| K consents | **no**, but W3 | |
| L emergency contacts | yes, per boy, on a day he is out, through `house_contacts()`, logged | the DSO re-signs the K5 role list when this lands |
| N the bus, lifts | his bus's times, driver's name and marks; his own lift (driver, car, point, time); the driver's number on the day; no other passenger | what his parent reads of it, less the other families |
| O notices | a new kind, `house`, one row to each person on duty, the boy as subject; a push names nobody | a pupil never reads it |
| R–V | no | |

**In the other direction.** For a boarder, the coach's and manager's "who to ring" shows the house's duty number first, then the family's. That is new and needs nothing from the parent: it is a school phone.

**Who gains nothing.** No existing role reads anything new but W as listed. The owner's key reads the tables as it reads `lift_*`: not at all through a support session; Kameel to say whether `boarding.*` joins `safeguarding.*` outside the key (I recommend the support-session and pad cuts only, as lifts have).

---

## 4 · The house's screen

One screen, 390 wide first, both themes, floors as everywhere (12px, 44px, reduced motion).

```
Clark House · Sat 16 Jan · on duty: you until 22:00        [Hand over duty]
16 playing · 5 early breakfasts 06:15 · 3 late suppers
14 of 16 back · 2 due 18:30 · 0 late                        ← the evening's question

NOT BACK                                    (late first, then by due time)
  R Pillay   U15A v Kearsney, away   bus, left 07:12   due 18:30   [Back]
  T Mokoena  1st XI v DHS, home      walks             due 18:00   LATE 35 min  [Back] [Ring]
OUT NOW / LEAVING
  ...        U14B v Hilton, away     lift, Mrs Naidoo, silver Fortuner, 07:15 school gate
HURT TODAY
  J Smith    back 16:40 · handover from Mr Botha 16:55            [Read]
  K Dube     back 17:05 · no handover yet · ring Mr Naidoo (coach)
BACK
  ...        back 17:42
NOT PLAYING TODAY / HOME THIS WEEKEND        (counts only, closed)
```

- **Where each column comes from.** Playing where and when: the published sheet and the fixture. Leaves and due back: the trip's planned times, the lift's `meet_at`, or the fixture's start and scheduled end plus the walk for a home match (assumption: 30 minutes). Left: the bus's `departed_at`, the lift's "in the car", or the house's own tap. How: a confirmed lift, else the bus if the fixture has a trip, else "walks" or "not arranged". **Back: the house's tap only.** "Bus is back" marks every boy on that bus, then the house unticks who is not there.
- **Early and late meals** are worked out from the house's own meal times against leave and due-back. Counts on top, a small mark on the row. Nothing about diet is held.
- **Tap a boy:** his day, who to ring (logged, with the side's coach and manager first because they were with him), the handover. Nothing else exists behind the tap.
- **Not back.** At due + 30 minutes the row turns to "LATE" and the people on duty get one notice. At + 60 the house master, and the side's coach and manager ("A boarder on your side is not marked back at his house"). The house master's "He is not here" sends one notice to each live guardian with the duty number, and one to the director of sport and the principal. "Back" at any point takes the notices back (`notification_retract`, "withdrawn"). Every step is in the audit. A line under the list always reads: "This list does not replace the school's procedure for a missing boy."
- **Hurt today, no handover.** The injury form, for a boarder, asks the recorder "Tell his house" and cannot be closed without a handover or "nothing his house needs to know". Until then the house's row says who to ring. Silence shows as silence.
- **Days other than Saturday.** The screen is "today"; a midweek match draws the same list.
- **Empty.** "No boys of Clark House are playing today."
- **The house phone (later slice, Q8).** A device credential for one house, as the pad's is for one fixture: it draws the list and takes Back and Left, each filed under the duty of the hour. Ring, Read and anything of §2 ask for the person's own sign-in and return to the list after two minutes (assumption). Its lock screen shows nothing.

**The parent's side.** On her child's fixture card: "Clark House has him down as back at 17:42", and on her action list (GA-I20) at most two new rows: the instruction card not yet answered (no clock), and a `not_returning` to confirm. Two children at two schools stay apart, as there.

---

## 5 · Safeguarding

A boarder has fewer adults to tell, and the nearest ones are the house. So:

1. **The route does not pass through the house.** `safeguarding_concern_raise()` already needs only a sign-in and goes to the DSO. Nothing here adds a step, a copy or a notice to the house. The DSO card on the boy's screens names the DSOs, never "or tell your house master".
2. **The gap this cannot close in software:** a boarder whose parents have not said yes to his own sign-in has no app to raise from. For those boys the route is paper and people: the DSO card and The Guardian's details printed in every house, in the boys' part of it. Kameel to ask Westville whether it already is. A boarder's missing sign-in should show on the office's home as a blocker when the module is on.
3. **What the house must not see.** No concern, no count, no notice of kind `safeguarding`, no receipt but a reporter's own, no line in the access log (already hidden). The house phone can raise a concern only after a person signs in, and shows no receipts at all.
4. **A concern about the house (Q10).** `safeguarding_route()` gains one test: if the subject is `house_staff` of house H, any DSO who is `house_staff` of H is cut from that concern (a RESTRICTIVE condition, not a courtesy); if that leaves no DSO, the union holds it, as for "about the DSO". If the subject can roster the house (the house master), the union's DSOs are told as well, as for the principal. Appointing a DSO who is house staff warns the principal and is allowed.
5. **Suspension reaches the house.** A person the DSO suspends reads nothing through any house function from that moment, and a duty he holds shows "needs someone" to the house master and the office, with no reason.
6. **A house master who is also a coach (Q11).** Two assignments, each read alone. As coach he reads his side at nature tier, with skills and notes; as house he reads the day. The house screen never draws the coach's reads, and a handover he writes as coach is still written, because the next adult on duty is not him. `house_act_for()` refuses a person who holds `team.select` on that boy's side.
7. **The house's own driving.** A house adult driving boys is a school `trip` with him as driver, cleared as a bus is (K6), never a lift. One adult alone with one boy in a car is the question K6's clearance already asks; nothing here answers it for the DSO.
8. **What the DSO gains.** `house_history(house, from, to)`: who was on duty, the marks and who made them, the acts done for parents. Logged. It is the record of who was answerable for a boy on a given night.

---

## 6 · The parents' terms

Two sentences, in the one text, read by every family and true only where a boy boards.

> *Under "Who can see it":* **If he boards:** the house staff on duty see where he is playing, when he leaves and is due back, how he is travelling, whether he is fit to play, and the numbers to ring; if he is hurt at a match, what his coach or the physio writes for the house. They never see his health record, ratings, notes or conduct.
> *Under "Why", after the sign-in sentence:* His house answers for you (his availability, receiving him from a bus or a lift) only if you separately say so, and you can take that back at any time.

"How long" gains: "His house's marks are kept as lift records are." **Version (Q12):** corrected in place while no real family has agreed; otherwise `popia-2026-02`. The trace rows are this document's §2–§4. Nothing here is promised that slice 2 does not do, so the sentences go live with slice 2 and not before; the sign-off step in `PILOT_PLAN.md` reads them first.

**Kept how long (assumption, for the information officer):** marks, instructions and handovers as lifts are (SCRBRD-124 D9); the duty rota the same, because it is the DSO's evidence; a boarder row with the boy's record. A boy who leaves the school ends his boarder row in the same act (ACCOUNT_LIFECYCLE §3). A house adult who leaves: Off-board lists his open duties beside his match-day duties (§5.3 there).

---

## 7 · Slices, smallest first

| slice | what | who builds | proved by |
|---|---|---|---|
| **0 · Paper** | §8. No code. | the school | match 1 |
| **1 · Which boys** | The module switch; `boarding_house`, `boarder`; the office's screen and register import; W shown to the family and the office only. A **printed house day sheet** the office or sports administrator may open: it reads only what they already read. **No new reader.** | Opus (schema, policy); Sonnet (screen) | `db/99`: only `boarding.house.manage` writes; a coach, a parent of another boy, a pupil, a spectator, the other school, support and the pad read no boarder row; one open row per boy. `separation.test`: the capability's holders. Module off: the walk that finds no word of it. PUBLIC_DATA: no public function returns it. Access request includes it |
| **2 · The house reads the day** | `housestaff`, `house_staff`, `house_duty`, `house_day()`, the screen read-only, duty hand-over; the terms' sentences; the K5 list re-signed; §5 items 3, 4, 5 and 8. **Does not ship without §5.** | Opus | `db/99`: off duty, another house, after the window, suspended, support, pad, platform-wide: nothing; the columns returned are exactly §3's (a test lists them); every call logged; a concern about house staff unseen by a DSO of that house. Walks at 390 and 1366, both themes, a11y |
| **3 · Back, and not back** | `house_mark`, "bus is back", the count line, the three steps of Q9, retraction, the parent's "back at 17:42" | Opus | `db/99` marks only on duty; notices: one row per person on duty, no name in a push, none to a pupil, none to a parent before "He is not here"; "Back" retracts |
| **4 · Who to ring, and the handover** | `house_contacts()`, `house_handover`, the injury form's question, the duty number on the coach's list | Opus | logged per boy; a house off duty or of another boy opens neither; the handover closes at 72 hours; the family reads it whole |
| **5 · For a parent** | `house_instruction`, the card, `house_act_for()`, the receive leg in `lift_receive()`, GA-I20's two rows | Opus | no act without a live instruction from a live link; a guardian's "no" ends it at once; refused for a selector of his side; refused for a lift seat's consent; her answer replaces the house's |
| **6 · The house phone** | the device credential | Opus | the credential opens the list and two marks and nothing else; no contact, handover or act without a person |

Slice 1 needs Q1, Q2 and Q13. Slice 2 needs Q5–Q7, Q10 and Q12. Slice 3 needs Q9. Slice 5 needs Q3, Q4, Q11 and counsel on L1–L3. A Haiku map of `lift_receive()`, `trip_contacts()`, `safeguarding_route()` and the K5 register line goes into each brief first.

---

## 8 · Match 1, on paper

Nothing about boarders is typed into SCRBRD for match 1.

- **Friday.** The sports administrator prints each published team sheet with the bus times (he reads both today). The school's boarding office marks its boys on them from its own list and makes one sheet per house: boy, side, opponent and ground, leaves, due back, bus or car, early or late meal, a box for "back" with a time and initials.
- **The coach's sheet** carries each house's duty phone number beside its boys. A boy hurt: the coach or manager rings that number before the bus leaves and says what happened and what to watch for. The house writes it on its sheet.
- **Saturday evening.** The house ticks boys back. One not back 30 minutes after his time: the house rings the coach, then follows the school's procedure.
- **Answering for a parent.** As the school does it today, under its boarding contract and exeat forms. Availability for a boarder whose parents are not on the app is entered by the office, as it already may.
- **Afterwards** the sheets stay with the house under the school's own rules. They are what slice 3's screen is checked against: every column on the paper should be on the phone, and nothing on the phone that was not on the paper but the handover.

---

## 9 · Not in this design

Overnight tours; exeats and leave as a system of their own; house discipline; meals beyond two counts; day boys who lunch in a house; a boarder at two schools (two `player` rows, as everywhere); inter-house cricket.
