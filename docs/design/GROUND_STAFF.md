# The ground staff's own part of SCRBRD: the design

Fable, 24 Dec 2026, for Kameel to decide from. **Status, 27 Dec 2026:** slice 0 is live (#577, commit 6010dd85, no migration); slice 1, the word, is built (#580, commit a9e47a10, db/221); slice 2, the log, is live (#584, commit 8cc4f677, db/231); slice 3, the strips, is live (#584, db/234); work on one strip alone (§2.3) and slice 4, the routine, are live (#593, commit 432f2ea2, db/247, pasted 27 Dec); slices 5 to 7 are not built. **Slice 4 holds no starter figures:** no named groundsman has signed any, so a line is only what was logged before the last matches, or what he set. A limit shows on the ground's own page, not yet as a blocker on the director's home (§2.4), and the office enters work for him on the whole square only, not on one strip. Read: `DayOfView.jsx` (`GroundskeeperDayView`, `QuickPitchForm`), `grounds/groundday.jsx`, `lib/groundsDay.js`, `FieldsView.jsx`, db/00 (`ground`), db/08 (`ground_condition`, `match_pitch_report`, `match_weather`), db/67 (parent, ends, closures, windows), `conditionsRoutes` in `events-api.mjs`, the planner, queue and notifications designs, `venue.mjs`, `SCREEN_MAP.md:165-171`.

## Kameel's five calls (25 Dec 2026)

These win wherever the text below was first written otherwise; §0's Q3 and Q4, §3 and §6 have been changed to follow them.

1. **Who says a match is off:** the school decides, and the umpires once they take the ground. (Q1, as recommended.)
2. **"In doubt":** his word alone may say it to families. (Q2, as recommended.)
3. **The visiting school** reads the pitch report before the toss, never his notes. (Q6, as recommended.)
4. **English only for now.** (Q4; the design recommended three languages.)
5. **The director may see what was done and when, by name.** (Q3; the design recommended no.) Still no location is taken, and nobody is shown a count of what he "missed". So he is told plainly, on the screen he records on: **"The school sees what you record here, with your name."**

## 0 · One page: what I found, and the questions

**What stands today.** The groundsman holds a sign-in (`facilities`: `fixture.read`, `news.read`, `facility.read`, `facility.manage`) and has a phone screen, `GroundskeeperDayView` ("Today's grounds", `DayOfView.jsx:282`). `SCREEN_MAP.md:171` calls it missing; that row is out of date. Three writes exist for him: the pitch report for one fixture (on that screen and on the desk form), the ground's standing record (`POST /api/grounds/:id/condition`, on no screen), and closures and windows (desk only). There is no log of work, no strip (the strips `FieldsView` draws are demo data; no table holds them), no schedule, no word "ready", and nothing he says reaches a fixture's page, a family or the operations home. db/08 says on purpose that the pitch report carries no "playable" flag, because whether play happens is the umpires' call (Law 2.7). This design keeps that.

**What the phone screen already does right, and this design keeps:** it is one narrow column; a fixture shows its sides and time and never a child (`groundsDay.js:8`); each ground has one status word (Closed, In use today, Free); it says a closure's reason, what is next on the ground, and near misses in words (a fixture inside a closure, two within four hours); fixtures are tied to grounds by id, with a careful fallback; the pitch report asks only three things and requires none; buttons are large. **What it lacks for the man in the brief:** it shows today only, not the week; it reads and cannot act on the ground (no closure, no condition); its form is four drop-downs and a keyboard; it needs signal; and what he files goes nowhere he can see.

**Five things in the code the design must not trip on:**

1. All three writes replace the whole row. `QuickPitchForm` sends only what he picked, so a quick report from the phone blanks the bounce, grass and ratings of a fuller desk report for that match. Its "saving again replaces it" is truer than intended. Any screen must load the row and send all of it back, or the routes must merge.
2. `match_weather.playable` is written under `fixture.update`, which he does not hold. He cannot say a ground is unplayable except by closing it.
3. db/106:507 lists `match_away_school(match_id)` among the pitch report's readers. If that reads as it looks, the visiting school already sees his report, notes included, once he files it. Confirm before building; question 6 turns on it.
4. `facility.read` is in the floor every team member holds (`roles.mjs:100`), so his notes on `ground_condition` are read widely, possibly by pupils and parents. I did not check every role.
5. The planner closes a whole field when a pitch on it is closed (planner §2). So a strip must not be a `ground` row: resting strip 3 would close the field.

**Questions for Kameel, each with my recommendation.**

| # | Question | Recommendation |
|---|---|---|
| 1 | Who says a match is off? | **He says what the ground is; he never says "off".** Before the umpires take the ground, the home school decides (whoever holds `fixture.update`: director, office). From the handover the umpires decide (Law 2.7) and the scorer records it. His "can't be played on" puts the fixture "In doubt" at once and puts one row at the top of the decider's home with three buttons: call it off, move it, wait. |
| 2 | May his word alone tell families "In doubt"? | **Yes.** It is true the moment he says it, and a family about to drive 60 km needs it. "Off" waits for the decider. "Ready" is also his alone. |
| 3 | Is his log ever used to check on him? | **Decided 25 Dec (call 5): the director may see what was done and when, by name.** No location is taken, and nobody sees a count of tasks he "missed". He is told on the screen he records on, not only on first run: "The school sees what you record here, with your name." The log is also his personal information as a worker; keep it to what the ground needs. *(Recommended: no, the state of a ground and never of a man.)* |
| 4 | Languages. | **Decided 25 Dec (call 4): English only for now**, with the pictures. The rest of this row is what was recommended, kept for when it is taken up again. *English, isiZulu and Afrikaans for this part only, about 90 short strings, pictures first, each translation checked by a speaker who works a ground. The app has no translation layer that I found; this would be its first and smallest. If that is too much before Westville, slice 0 ships in English with pictures and the languages come with slice 2.* |
| 5 | Photographs of the pitch. | **Not yet.** A photo of a field on a school day catches children. Pictures in this design are drawings he taps. Revisit after the pilot. |
| 6 | May opponents read the pitch note before the toss? | **The report, yes, both sides at the same moment; his history, no.** A visiting captain can walk out and look at the strip; hiding four words from him is no edge. The edge is how the strip has played over a season, and that stays home. Free-text notes go to the home side only, and the form says who reads what. |
| 7 | Is any of it public? | **The ground's facts and the fixture's status only**: name, surface, ends, parking, toilets, shade, water, the way in, and "Ready / In doubt / Off" for a published fixture. Never the log, a note, a rating, his name, or a reason beyond one closed word ("wet"). SCRBRD-083 §9 Q5 already keeps the pitch report off public pages. |
| 8 | Lightning. | **He may raise "lightning near" for the whole site**; every scorer and coach there sees it. What follows is the umpires' and the school's rule. I have invented no waiting time: the school enters its own. |
| 9 | Load shedding. | **He taps "no power", or the office enters it by hand.** No outside feed: that is a new dependency and a new failure. |
| 10 | Who checks the agronomy? | **A named groundsman, before slice 4 ships.** Every figure in the schedule is marked with where it came from. The only one in this document is the brief's "five to seven days" for a turf pitch, marked unconfirmed. The schedule's suggestions come from his own log, not from a book. |
| 11 | A strip being rested: refuse the fixture, or warn? | **Warn.** He knows whether strip 4 can take one more. A closure refuses; rest advises. |

## 1 · The person, and the rules the screens keep

He is standing, in sun, with gloves on, possibly at the far end with one bar of signal. So:

- **One thumb.** Every target at least 64px high (the floor is 44; gloves need more). No drop-down, no date picker, no keyboard unless he chooses to add a note.
- **A picture and a word together**: never a picture alone, never a sentence where two words do. Dark text on a light ground for sun.
- **Numbers by stepper**: big minus and plus, starting at his last value.
- **Nothing is required.** db/08 already says a form that demands eight boxes gets abandoned or invented. One tap is a complete entry.
- **Saved on the phone first.** Every entry shows "Kept on this phone", then "Sent". The time on an entry is when he did it, not when it arrived.
- **No child anywhere.** The screens read grounds, fixtures (sides, times, grounds), his own records and facilities. No player list, no pupil's name, no team sheet. This is tested in every slice (§6).

## 2 · The screens, in words

### 2.1 Today on my grounds (his first screen; `GroundskeeperDayView` grown)

The screen keeps its column, its status word, its closure and clash lines and its "Next here". It gains a strip of seven days to swipe, grounds with a match later this week (today it lists only grounds with something on today), and, on each ground, today's work and the one question:

```
MAIN OVAL                       In use today      Sat 09:00  U15A v Kearsney
[picture of the square, strip 3 marked]                       2 days to go
Today:  Roll (heavy)   Water   Covers on tonight
Is it ready?   [ READY ]   [ NOT YET ]   [ CAN'T PLAY ]
```

- "Today" is at most three things from his own routine (§2.4). Tapping one logs it done with his usual amount; holding it opens the stepper.
- **Ready** is one tap when the match is today or tomorrow; earlier it reads "On track". **Not yet** asks one thing, "When will you look again?", with four big times (in 1 hour, 06:00, 07:30, noon). **Can't play** asks why, as pictures: standing water, soft, unsafe surface, no water, other. It shows who will be told before he confirms.
- A ground with nothing this week collapses to one line: "Nets: nothing booked. Last cut Tue."
- Rugby and hockey fixtures on his fields are listed the same way; a field is a field to him.
- The pitch report stays on the fixture's card, as now, with its drop-downs replaced by rows of picture buttons.

### 2.2 The log

A grid of eight picture buttons, the same on every ground:

| Button | One tap records | Hold for |
|---|---|---|
| Water | watered, his last method and minutes | by hand, sprinkler, borehole, tanker; minutes; which strips |
| Roll | rolled, his last roller and minutes | light or heavy; the roller's weight if he knows it; minutes |
| Mow | mown, pitch or outfield as last time | pitch height in mm; outfield height |
| Covers | on, or off (it flips) | which covers; "wet underneath" |
| Mark | creases and boundary marked | which |
| Repair | repaired | foot-holes, ends, outfield patch, sprinkler, sightscreen |
| Feed / spray | fed or sprayed | what it was; **children may walk on it again at**: a time he sets |
| Rain | rain in his gauge | mm; from when to when |

Above the grid, **"Same as yesterday"**: one tap shows yesterday's entries for this ground and logs the ones he leaves ticked. Below it, today's entries, newest first, each with who and when.

**Undo, correct, never erase.** An entry can be undone by the person who made it until midnight; it stays in the record, struck through, with who undid it. After midnight it is corrected: a new entry that names the old one, both kept, the newer one read. Nobody deletes.

**Feed and spray** is the one entry that speaks to others: until the time he sets, the ground's card, the fixture's page and the coach's queue say "Sprayed Tue 15:00: keep off until Wed 15:00". The app gives no re-entry time of its own. If he sets none, it says "Ask the groundsman before using this field".

### 2.3 Strips

The square is drawn from above: numbered strips side by side, the two ends named as db/67 holds them. Each strip is one colour and one line:

- green: "Fresh: 21 days rested, 0 overs this term"
- amber: "Used Sat: 40 overs. Resting 6 days"
- blue: "Being prepared for Sat, U15A"
- grey: "Under repair" or "Relaid Sep, not before Feb"

He taps a strip to choose it for a match, to log work on that strip alone, or to change its state. Overs and matches are counted from the scoring log once a match names its strip; nobody types them. Nets are the same picture with lanes for strips. An artificial or matting pitch is one strip with its own short list (§2.4) and no rest clock.

### 2.4 The schedule (his routine)

For each ground, a line of days counted back from the next match on that strip:

```
Strip 3 · Sat U15A     D-6    D-5   D-4    D-3   D-2    D-1    Match
                       water   -    water  mow   roll   roll   mow, mark
                                                 heavy  light  covers off 07:00
```

- **Where a line comes from is written on it**: "your last three matches here", "you set this", or "starter, not checked". The starter is deliberately thin: the count of days (the brief's five to seven for turf, unconfirmed) and empty slots. He fills them by doing his week; after two or three matches the app offers "This is what you did before the last three matches on this strip. Use it as your routine?" He decides.
- **Rain moves it**: when he logs rain, the line asks "Rain 12 mm Wed: skip Thursday's water?" with yes and no. It never skips by itself.
- **What stops the work is logged like work**: "pump off", "no power", "water restriction: no sprinklers", "roller broken", each from a time to a time. While one stands, the tasks it stops show as "can't: pump off", never as missed, and the director's home shows the limit as a blocker with its owner.
- **Artificial and matting**: brush, clear, check seams and pegs, lay and lift the mat. No watering or rolling lines unless he adds them.
- It is his to change, strip by strip. The director reads it and cannot edit it.

### 2.5 Match ready

Twelve pictures, each ok, not ok, or not here: pitch, outfield, boundary marked, stumps and bails, sightscreens, covers to hand, changing rooms, toilets, drinking water, shade, first-aid point, the way in for an ambulance. Yesterday's answers are filled in; he changes what has changed and taps **Ready**. The list is his school's: the office may add or drop a line, and each line may name whose job it is ("toilets: estate office").

| His word | Fixture's page, Match Centre | Operations home | Visiting school, umpires | Families |
|---|---|---|---|---|
| Ready | "The ground is ready", with the time | the fixture's ground row clears | the same sentence | the same sentence (low, no push) |
| Not yet, next look 07:30 | "In doubt: next word at 07:30" | a row: source him, owner him, deadline 07:30 | the same | the same (pushed) |
| Can't be played on | "In doubt: the ground can't be played on. The school is deciding." | top row, owner the decider: **Call off · Move · Wait** | the same | the same (pushed) |
| (the decider) Off | "Off", and one closed reason word | the queue design's O5 row | "Off" | "Off" (pushed) |

A line not ok that is not about the surface (no water in the changing rooms) does not put the match in doubt; it makes a row for its owner. A blocked ambulance way does. If 07:30 passes with no new word, the page says "No word yet from the ground" and the decider's row turns red; nothing flips to ready or off by itself.

### 2.6 On the day

- **Handover.** When the umpires arrive he taps "Handed to the umpires" (or the scorer's toss does it for him). The three buttons become "Tell the umpires": ready, wet patches, needs 30 minutes. What he says is advice shown on the pad and the fixture's page; the state of play is the scorer's log.
- **What he may still record.** Everything: covers, rolling between innings, mowing, re-marking, sawdust in the foot-holes, rain. The app reminds and does not refuse, because he acts on the umpires' word. The reminders are the Laws as I recall them, to be checked against the text and against the competition's own conditions (SCRBRD-114), which win: the pitch is the ground authority's before the match and the umpires control its use from the toss (Law 6.3); rolling during a match is at the batting captain's request, up to 7 minutes, before an innings other than the first and before a later day's play (Law 9.1); the pitch is not watered during a match (Law 9.4); covering is Law 10; fitness is Laws 2.7 and 2.8.
- **Rain.** He taps Covers on. If a scorer holds that match, the pad's Play stopped sheet (SCRBRD-130) offers "Covers went on at 14:31 (ground staff)" as its time and reason; the scorer accepts or changes it. Covers off and "fit again" offer the same to Resume. His gauge reading joins the fixture's weather. The stop, the resume and any revision stay the scorer's events; he writes nothing into the scoring log.

### 2.7 What others get from him

- **The home coach before the toss**: "Strip 3. Last match 14 Nov, 40 overs. Rolled heavy yesterday, 20 min. Watered Wed. Covers on overnight. Groundsman: firm, light grass, even. Par at this ground 128, from 7 innings." Par is `venue_par()` as built, floor of five. Per-strip figures come only once matches name their strip, under the same floor; below it: "Not enough matches on this strip yet (2 of 5)".
- **The planner**: closures as today; a strip's rest as a warning on a drafted fixture; "can't be played on" as a closure until he lifts it.
- **The director**: per ground and term, matches called off, minutes lost to a wet ground (`play_stopped`, reason `wet_ground`), days closed, limits that stood: "which ground costs matches".
- **The school**: a mend-first list, from lines not ok more than once, limits that recur, and his drainage time.
- **Visitors**: the ground's public page (§3).

## 3 · Who sees what

**He is told who reads him.** Every screen he records on says "The school sees what you record here, with your name." (call 5). It is on slice 0's screen already, though no screen shows the director his name until the log (slice 2).

**He needs no child's record, and gets none.** `facilities` holds no `team.read`, no `player.*`, no `availability.*`, and this design adds none. A new read written for him returns team codes and opponents' school names only. If words written by someone else are ever shown to him (a coach's "please prepare strip 2"), they pass the same no-names check the notifications design sets for person-written words (D11).

| Reader | The word, status | Facilities | Pitch report (the words, covers) | Notes (free text) | The log, routine, limits | Strip history, figures |
|---|---|---|---|---|---|---|
| Ground staff, and holders of `facility.manage` at the school | writes | writes | writes | writes | writes, reads all | reads |
| Home coach, manager | reads | reads | reads | reads | a summary: last watered, rolled, mown, covers, keep-off time | reads (the coach's card) |
| Director, office | reads; decides off or moved | reads; owns some lines | reads | reads | reads what was done and when, **with the name of who did it** (call 5); never a location, never a count of what was missed | reads |
| Scorer of that match | reads | reads | reads | no | covers and rain times, offered to the rain sheet | no |
| Umpires appointed | reads | reads | reads | no | no | no |
| Visiting school's staff on that fixture | reads | reads | reads, when the home side does (Q6) | **no** (today, possibly yes: finding 3) | no | no |
| Parents and pupils of either side | reads | reads | as today | no | the keep-off time only | no |
| The public, signed out | for a published fixture | the public subset | no | no | no | no |

*Strip history, 26 Dec 2026 (Kameel): the home assistant coach reads the strips and their overs too, as the coach does (db/235).*

Two changes to what stands follow and need Opus and a migration; Kameel said yes to the first (call 3), and the second is still to be asked: notes held back from the away school's read of the pitch report, and `ground_condition.notes` no longer read under the bare floor.

**The ground's public page** (no sign-in, no child): name, school, surface, the two ends, parking and the gate to use, toilets, shade, drinking water, changing rooms, first-aid point, the status of a published fixture. Which facilities are public is fixed by the platform, so nobody can publish a note by mistake.

## 4 · The harder cases

- **Several schools on one ground.** A ground has one owning school (`ground.school_id`); its staff keep the log and say the word. Another school's fixture there reads the word, facilities and pitch report through the fixture, as an away side does. The owner offers slots with `ground_window`, as built. Schools that truly co-own a field pick one keeper; the app does not hold two logs for one field.
- **A municipal or club ground.** A ground row whose keeper is not the school. No routine and no log: the school does not maintain it. The match-ready list still runs, done on arrival by whoever the school sends, and the word reads "Checked by the school on arrival".
- **A groundsman with no phone.** The sports administrator enters for him: each entry holds who did the work (his name, as words if he has no account) and who typed it, and the page says "Rolled by Mr Dlamini, entered by the office". A weekly paper sheet of the same eight pictures and seven days can be printed for him to mark; entries typed from it are marked "from paper". His "ready" entered this way carries the same weight and shows both names.
- **Rugby and hockey in winter.** A field is one ground row; the cricket square on it is its set of strips, not a ground of its own, so putting the square to bed for winter is a state on the strips and closes nothing. A rugby pitch over the outfield is a second ground row under the same parent field, and the planner already refuses two fixtures at once on related ground. The log's buttons are the same; "Mark" offers the lines for the sport in season; the routine is per sport. Only cricket has strips.
- **Two ground staff, one ground.** Both log; entries carry who. The word is the latest one, with its author.

## 5 · The model

**What stays.** `ground` (name, parent, ends), `ground_closure`, `ground_window`, `match_pitch_report`, `match_weather`, the planner, `venue_par()`, `lib/groundsDay.js`. `ground_condition` stays as "the ground now": his measured facts (moisture, grass height, drainage time, outfield, notes). Once the log exists, its `last_rolled`, `last_mown` and `roller` are filled from the log in the same transaction, so the two cannot disagree.

**What is new.** Names are suggestions; Opus writes the migrations and the policies come from the generator.

| Table | Holds | Notes |
|---|---|---|
| `ground` (two columns) | `surface_kind` (turf, artificial, matting, concrete, other) beside the free-text `surface`; `keeper` (school, another school, municipality, club) | the planner design names free-text surface as a gap |
| `ground_strip` | ground, number, kind (strip, net lane), surface kind, state (in use, being prepared, resting, under repair, winter rest, retired), state since, relaid on | not a `ground` row (finding 5) |
| `match_strip` | match, strip, set by, set at; one live row a match, changes kept | its own table, so he never writes the `match` row, which he may not |
| `ground_work` | the log: ground, strip or none, kind (the eight, a closed list), done at, minutes, method, mm, weight, height, note, keep off until, done by (a person, or a name as words), entered by, source (phone, office, paper), a key made on the phone so a resend is one row, undone at and by, corrects (the entry it replaces) | insert, and one update that sets undone; nothing deletes |
| `ground_word` | his assessment: ground, match or none, word (ready, not yet, can't), next word at, reason (closed list), the twelve lines, said by, entered by, at | append only; the latest stands. Not a "playable" flag: `match.status` stays with the decider and the umpires |
| `ground_facility` | ground, facility (closed list), state (yes, no, broken), whose job, note | the public subset is a constant in `packages/policy`, pinned by a test |
| `ground_routine` | ground or strip, sport, task, days before the match or every so many days, amount, source (his log, his own, starter not checked), confirmed by and at | |
| `ground_limit` | school or ground, kind (pump off, no power, water restriction, machine broken), from, to, note | like a closure, but it stops work, not play |

All written under `facility.manage` at the ground's school. No new role. One question for Opus: whether "say the word" needs its own capability so a director cannot say "ready" for him. I would not split it: the office must be able to enter in his name (§4), and the record shows who typed it.

**The two existing routes** (`/matches/:id/pitch`, `/grounds/:id/condition`) should merge what is sent into what is held, or take an explicit "clear" for a field; that ends finding 1 for every caller. A route change, no migration.

**Notices.** The notifications design lets only the system write a `fixture` notice (D9). The word fits: a trigger on `ground_word` writes one `fixture` notice to the side, and to the visiting side where it is hosted, low for ready, medium for in doubt; the existing cancel path writes "Off". A later word takes the earlier notice back (D18), so no family reads "in doubt" under "ready". No child is named; a lock screen may show the whole sentence.

**Offline.** `lib/sync.js` is the scorer's queue, tied to a match's lease; it is not reused. The log needs something far smaller: entries kept in the browser's store with their key and time done, sent in order when there is signal, each accepted once by its key. The log only grows, so it cannot conflict. For the word, the later time said wins and both are kept.

## 6 · Slices, smallest first, and how each is proved

**Slice 0: useful by match 1, no migration.** `GroundskeeperDayView` grown, on the reads it already holds (`matches`, `grounds`, closures) plus `ground_conditions` and `pitch_report`, and the three routes that exist. Exactly:

1. **The week.** A seven-day strip above the list; a ground appears when it has a fixture or a closure on the chosen day. `fixturesAt`, `closuresOn`, `clashesOn` and `nextAfter` already take a day.
2. **Can't be played on.** On each ground, one button that posts a closure (`POST /api/grounds/:id/closures`) from now to tonight with a picked reason ("Standing water"), and "Open again", which removes it. The status word, `FieldsView` and the planner already read closures, so the clash line "U15A 09:00 is inside a closure" appears for everyone who looks.
3. **The ground now.** Big buttons for `POST /api/grounds/:id/condition`, the route with no screen: roller (none, light, heavy), "rolled today", "mown today", grass height by stepper, outfield (fast, medium, slow), "after rain, playable in" by stepper, a note. It loads the current record and sends all of it back.
4. **The pitch report in taps.** `QuickPitchForm`'s three selects and covers become rows of picture buttons, and it sends the filed report's other fields back with his changes, so a phone report no longer blanks a desk report (finding 1).
5. **Kept on the phone.** The condition and the pitch report replace a whole row, so holding one unsent copy of each and sending it when signal returns is safe. A closure is an insert: before resending, the screen reads closures and skips one it already made.
6. **Targets and sun.** 64px targets on this screen; its 12 and 13px grey lines raised to 14px in the primary colour.

**What slice 0 does not do, said to Kameel and, in a line, on the screen:** it tells nobody. No "ready", no "in doubt", no notice; he still phones the office. No log, no strips, no routine. English only. The screen also says who reads him (call 5). Also correct `SCREEN_MAP.md:171` (Sonnet).

**Routing:** Opus (a screen that later slices stand on). **Proved by:** the existing ground-day walk extended at 390px as `facilities`: he swipes to Saturday and sees the fixture; saves the ground in under eight taps; files a pitch report in under seven; closes the ground and sees "Closed" on his screen, in `FieldsView` and in the planner's inputs; opens it again. A unit test that saving one field keeps the others, for both forms. A test that the screen makes only those five reads and that no payload holds a person's name. One walk with the network off, then on. The a11y walk.

| Slice | What | Migration | Proved by |
|---|---|---|---|
| 1 · The word | `ground_word`, `ground_facility`; the three buttons and twelve lines; the sentence on the fixture's page; the decider's row; `fixture` notices and their taking back | yes | SQL proofs: the latest word stands, nothing deletes, a word never changes `match.status`. A walk: "not yet, 07:30"; a parent of each side, the visiting coach and the director read the same sentence; the director calls it off; all read "Off" and the earlier notice is gone. The no-child test on each new read |
| 2 · The log | `ground_work`, the phone's small store, same as yesterday, undo and correct, keep-off time; the routes merge; the director's view of what was done, when and by whom (call 5). English only (call 4) | yes | proofs: a resend with the same key is one row; an undo after midnight is refused; a correction keeps both. A walk offline for ten entries, then online: ten rows, in order, with the times done. The director reads each entry with its name and time, and no location and no count of what was missed is in the read; the line that tells him so is on the screen he records on |
| 3 · Strips | `ground_strip`, `match_strip`, the picture, rest counted from the scoring log, nets | yes | a proof that overs on a strip equal the log's legal balls in matches naming it; a walk: choose strip 3, score an over in a test match, see "1 over"; a resting strip closes nothing |
| 4 · The routine (built 27 Dec 2026, db/247, with no starter values) | `ground_routine`, `ground_limit`, today's three tasks, rain moves it, "use what you did" | yes | **a named groundsman reads every starter value and signs the list** (there are none until he does); tests that a limit turns a task to "can't", never "missed", and that nothing skips without his yes |
| 5 · On the day | handover, "tell the umpires", covers and rain offered to the pad's rain sheet, lightning near | small | a walk with a scorer: covers on at 14:31 is offered on Play stopped and taken in one tap; the scoring log holds the scorer's event only. Opus checks each Law reminder against the text |
| 6 · What others get | the coach's card, planner warnings, the director's ground costs, the mend-first list, the public ground page, §3's read changes | yes (policies) | §3's table as one test a cell that says "no"; the public page holds no name; a red-team pass, since this widens and narrows reads |
| 7 · The rest | paper sheet, entering in his name, municipal and shared grounds, winter sports on the log | small | a walk as the office entering for him, the page showing both names |

Slices 1 and 2 can swap if the pilot school wants the record before the word. Everything from slice 1 touches schema or policy and goes to Opus. Q6 is answered (call 3): slice 6 holds the notes back from the visiting school.

## 7 · Assumptions, and what I did not check

- The Law numbers in §2.6 are from memory of the 2017 Code and must be checked before any reminder ships.
- I read db/106 and db/129 only where they name the pitch report; findings 3 and 4 need confirming by a reader.
- I assumed rugby and hockey fixtures are rows in `match` with a sport, as the planner's inputs suggest.
- I did not read the Match Centre, the status sentence or the public pages' code; §2.5's sentences must be fitted to them in slice 1.
- No agronomy figure here is mine. Where a number appears it is the brief's, or his.
