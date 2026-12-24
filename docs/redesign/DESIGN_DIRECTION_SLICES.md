# Design direction: the slices still to build (16, 18–24)

Status: **decided** (2 Dec 2026). Written by Fable as a design pass; Kameel answered its four
questions on 2 Dec: "All as recommended, build 16a now" (§11). Opus builds from it and reviews
what Sonnet builds. Nothing here is built yet; 16a is building.

The schools and boys named here are invented; "T Bekker" is the consent designs' placeholder.

---

## 0. Preface

**What the 19 Nov direction was.** Five role reviews (player, coach, scorer, parent, spectator;
711 screenshots) became one direction with three rules:

1. **Each screen leads with one thing.** The first thing on it is what that person needs now.
2. **The match looks the same wherever it appears:** both sides, the score, one status sentence.
3. **Every sentence is written for the person reading it.**

It listed 24 slices and asked 17 questions; Kameel answered "All as recommended". The document
was lost in a container rebuild on 30 Nov before it was committed. This one rebuilds the direction
for the unbuilt slices from what survives: his answers, the calls he made as each slice was built,
the slice names and the code on `main`. For built slices, the code is the record.

**What is built and merged:** slices 1–15, 12b, 17 and 17b. Every slice below builds on them and
changes none of them.

**What still stands above this document:** `DESIGN_DIRECTION.md` (25 Sep), `EXPERIENCE_PASS.md`
and its 25 answers, `PUBLIC_DATA.md`, and the floors: nothing read under 12px, no control's type
under 16px, nothing tapped under 44 × 44, reduced motion honoured, no new runtime dependency, the
bundle ceilings, the existing tokens as the only style lock.

**The rule each remaining slice follows**

| Slice | Its rule |
|---|---|
| 16 The words | A date is said as a person says it. A side has one name. A screen has one filled button. |
| 18 Figures in the reader's voice | A figure is a sentence about someone, with the count behind it. Under thirty balls there is no rate. |
| 19 Bowlers' load chips | One chip, one of seven words, never a number that reads as a diagnosis, only for those who may read it. |
| 20 Squad: answers first | The squad page opens on Saturday's answers, then the boys. |
| 21 One way to set up a match | The same steps, in the same order, in the same words, wherever a match starts. What is known is not asked. |
| 22 The pad's menu and sheets | The menu is ordered by what happened on the field. A sheet asks, reads back, and has one button. |
| 23 The ground display | The crowd sees the public page's match, larger. Nothing on it is pressed. |
| 24 Phones | At 390 wide: a week is a list, a table keeps its name column, a person is a page. |

**Shared by every slice** (not repeated below): the states come from slice 7's components (an
empty block is drawn only when its emptiness is the news; loading is the shared skeleton; an error
says what did not load and offers "Try again"; offline shows the last read with its time). Each
slice lands behind `smoke-a11y`, `check-bundle`, and both themes at 390 and 1366. A walk's words
move in the same PR as its screen (experience Q4). No slice changes a read, a policy, a migration
or what is public.

---

## 1. Before or after Saturday 5 December

Today is Wednesday. A change needs a build, a fresh review, a full walk set and a day on the
demo. That leaves room for one small, mechanical slice.

| Slice | When | Why |
|---|---|---|
| **16a** dates in words on the pilot roles' screens; raw badges off the pupil's Notices | **Before, if green by Thursday night** | Display-only, one helper, no flow moves. Worth it: an ISO date on a parent's phone on match day is the most visible leftover. If it is not green by Thursday night, it waits. |
| 16b one name per side, one primary button | After | Touches many walks' words and many buttons. Wide, not deep; wrong week for wide. |
| 18, 19, 20, 24 | After | Each renders a child's data or reorders a staff screen people will have just learned. |
| 23 | After, with a **rehearsal before** | The display is public and already works. On Friday, open it on the real pavilion screen and read it from the boundary. That is a check, not a build. |
| **21, 22** | **After, and not started until the pilot's notes are read** | They change the scorer's flow. A scorer shown the pad on Thursday must find the same pad on Saturday. Experience Q24 chose pilot observation as the test; Saturday is that test. |

After the pilot, the build order: 16b → 18 → 19 → 20 → 24 → 23 → 22 → 21.

---

## 2. Slice 16 · The words

**For:** everyone, the parent and pupil first.

### What changes

**Dates in words.** `lib/format.js` already has `humanDate`. About sixty places in the views still
print an ISO date or the browser's own locale. One small family of helpers, all on South Africa's
calendar (never the UTC day of a timestamp), replaces them:

| Use | Reads |
|---|---|
| A day | "Sat 5 Dec" |
| A day outside this year | "Sat 5 Dec 2027" (slice 17's rule) |
| A day and time | "Sat 5 Dec, 09:30" |
| Today and tomorrow, on a match card or agenda | "Today 09:30", "Tomorrow 09:30" |
| A stamp on something sent or agreed | "Sent to the coach · Wed 25 Nov" (slice 9's words) |
| A deadline already past | "before the toss (Thu 09:00)", never "overdue" (Q8) |

A date field keeps the device's own picker. A date of birth, where a reader may see one, reads
"4 Mar 2012".

**One name per side.** A side has two forms and no others: the full form ("Northfield College
U15A") and the short form (the school's code and the team, "NFC U15A"). Width chooses, never the
screen: the full form where it fits, the short form on the board at 390 and in a table cell. Both
come from the function the match card already uses (`sidesOf`). "Team 1", "Home" and "Away" are
not names and appear only when no name exists. The other school's boys stay "Away
No. 1 to 11" until names are added (Q10).

**One primary button.** On each screen, and in each sheet or dialog, exactly one button is filled.
It is what most people came to do, named as verb and object in sentence case ("Arrange a
fixture", not "+ Schedule Match"; no arrows). Every other action is a quiet button or a link. A
destructive act is the filled button only in the dialog that confirms it. A reading screen may
have none.

**Raw badges go.** The pupil's Notices lose "LOW" and "FIXTURE" (slice 17, call 5). A kind is said
in the notice's own sentence or not at all.

### What it must not change

The pad's words, set-up's words and their test ids (they belong to 21 and 22); every decided
wording (the terms, safeguarding, "a guide, not a figure", "balls not recorded", the eleven
flagged rows of the copy pass, which stay as they are); the refusal sentences; what a date field
submits.

### Tests

- Unit: the helpers at the day's edges (23:30 UTC is the next day in Johannesburg), the year rule,
  today and tomorrow.
- A ratchet in `smoke-a11y`: no rendered text matching an ISO date on the screens it visits; at
  most one filled button visible per screen and per open dialog.
- Unit: `sidesOf` gives the same two forms for every match shape.
- Haiku lists each walk's file and line whose words change, first.

### Risk, size, who, when

Low risk, wide reach. Two PRs. **16a** (dates, badges; pilot roles' screens; Sonnet builds, Opus
reviews): small, before Saturday if green by Thursday night. **16b** (names, buttons, the ratchet):
medium, after.

---

## 3. Slice 18 · Figures in the reader's voice

**For:** the parent and the pupil first; then the coach and the spectator.

### What changes

A figure on a card or a Home is a sentence the reader would say. A table keeps scorebook form,
because that is cricket's own notation.

| Reader | A batting line | A bowling line |
|---|---|---|
| The pupil, about himself | "You made 17 off 12, run out" | "You took 2 for 21 in 4 overs" |
| A parent, about her child | "He made 17 off 12, run out" | "He took 2 for 21 in 4 overs" |
| A coach, on a card | "T Bekker 17 off 12, run out" | "T Bekker 2 for 21 (4)" |
| Anyone, in a scorecard table | `17 (12)` | `4–0–21–2` |
| The public | by `PUBLIC_DATA` L2 only, or the "R ••••••" form | the same |

The rules, each already decided and gathered here into one place:

- **The floor, everywhere** (experience Q12). An average, strike rate or economy is drawn only
  from thirty legal balls. Under that: "8 balls: a guide, not a figure". The count is always
  shown; nothing is hidden.
- **The denominator travels with the rate.** "Average 31.2 · from 14 innings, 212 balls".
- **Names spelled on a family's screen.** "Average", "Strike rate", "Economy" (the copy pass).
  Staff tables keep "Avg", "SR", "Econ" as column heads, each with its full name for a screen
  reader.
- **Missing is not zero.** A figure that could not be read is "—" with its reason beside it. An
  innings from a paper scorebook says "balls not recorded".
- **Provisional is said.** A figure from a match the coach has not confirmed reads "provisional"
  beside it (Q2). After he confirms, the official line is "Official result: waiting for the
  director of sport", or the organiser.
- **Corrected is said once,** beside the innings line that moved (experience C14, corrected).
- **A team-mate's failure is not a highlight on a family's screen** (Q11; experience Q10). A
  pupil's or parent's screen keeps lines about nobody or about him. "The stand needs 6 for a
  fifty partnership" stays; another boy's duck goes.
- **Overs are `14.2`,** never "14.2 ov" beside a label that says overs. Rates to two places. A
  target is a sentence: "Need 45 off 34".
- **"His" for every child,** as slice 17 words it.

One pure module holds the sentences, on top of the floor `lib/compare.js` already keeps. It is
used by the family cards and the child file, the pupil's passport, the coach's cards and the match
list rows. Squad's rows take it in slice 20.

**States.** No innings yet: "No innings yet this season". Read failed: "His figures did not load"
with "Try again". Offline: the last read, "As of Sat 5 Dec, 14:32".

### What it must not change

Any read or mask; who sees which figure; the scorecard table's layout; the public name rule; the
decided wordings above.

### Tests

- Unit, as a table: 0, 1, 29 and 30 balls; not out; did not bat; a scorebook innings; each voice.
- Unit: a line about another boy is dropped for a family's screen and kept for staff.
- Walks: `browser-read`'s guardian and pupil steps assert the sentence and the floor's words.

### Risk, size, who, when

Medium: every line is about a child, so Opus builds and a second Opus reviews. Medium size. After.

---

## 4. Slice 19 · Bowlers' load chips

**For:** the coach of that side and staff who already hold the workload read. Nobody else.

### What is there

The coach's fixture lists "Our bowlers this week" as text: "14 ov · steady (estimate)", then
"6 a spell, 12 a day · U15". Squad draws a coloured fitness dot and a badge.

### What changes

One component, `LoadChip`, used wherever a pace bowler's load is shown, so it reads the same on
the coach's fixture, the team sheet's picker and Squad.

- **The chip is a word and a count:** "Steady · 14 overs this week". The word is one of the seven
  the database gives (no load, rested, too little to say, light, steady, rising, spike) and
  nothing else. Never the ratio behind the word, never why a guideline applies, never whether a
  boy is monitored.
- **"(estimate)" stays a word** when overs came from a scorebook.
- **Tone, not alarm.** Five words are neutral. "Rising" and "spike" take the warning tone and a
  small mark, so the signal is never colour alone and follows the colour-vision palettes. No chip
  is red: red on this product means refused or out, and a red word beside a boy's name reads as a
  diagnosis (question 2).
- **The limit is a second chip, in the match:** "Spell 4 of 6", "2 overs left today". At the
  limit: "At his limit for today". Past it: "Past his limit · 13 of 12", which is also the signal
  Q9 sends to that side's coach only, with no diagnosis.
- **A restricted boy** shows his status line in place of the load chip, "Restricted · back Fri
  4 Dec", from the status tier only. His own side's rows may name him; school-wide and office
  rows stay counts (slice 11, call 3).
- **Training too** (Kameel, 21 Dec 2026, asked whether Training should hide a bowler's load word
  while he is injured: "Hide it while he's injured, as Squad does (one small change, using the
  check Squad already uses)"). Its load panel shows an injured boy's status line, "Injured · back
  Fri 4 Dec", with no word, count or breach line. The panel lists every side the reader has, with
  or without a next fixture, so it reads the injury status Squad already reads, not one fixture's
  answers. Until that has answered, or if it fails or is switched off, nobody has a load there and
  the panel says why.
- **Until his injury is closed** (Kameel, 23 Dec 2026, asked what Training and Squad should show of
  a boy who may play again while his injury is still open, in rehab: "Hide on both screens until
  his injury is closed"). One rule for Squad, his page and Training: an open injury hides the
  load, whatever his return says, and no load word sits beside "Injured". He was told, and
  accepted, that Squad then shows no load when a school switches Injuries off, because it cannot
  tell who is injured; the same holds while the injury status is loading, or if it fails or is
  refused, and Squad says why. No list places a hidden boy by his load.
- **Everywhere** (Kameel, 23 Dec 2026, asked whether the Coach tab and the team sheet should do the
  same: "Hide it everywhere until his injury is closed"). The Coach tab's "Our bowlers this week",
  its weekly signal (S11) and the team sheet's picker follow the same rule, from the same function
  (`loadMarks`). S11 had also shown a boy the physio has restricted; it no longer does. His bowling
  limits, and the cards that speak as he nears them (S2b, S2c), stay: they protect him.
- **Where it is never drawn:** a pupil's view of a team-mate, the public pages, the ground
  display, the pad. The pad's conditions line (the bowler against the competition's cap) is a
  playing condition, not health, and stays as it is.
- The decided sentence, "A guide to a conversation, not a diagnosis.", sits once under any list
  of chips.

**States.** Read failed: "The week's load did not load". No pace bowler: "No pace bowler to
show". Offline: the last read with its time.

### What it must not change

The seven words; the workload read and who holds it; the status-tier rule (never the nature of an
injury); SCRBRD-110's decisions. Q9 was answered "checked against the workload design first":
Opus does that check before building and stops if the two disagree.

### Tests

- Unit: every word maps to its label, tone and mark; an unknown word draws nothing.
- Render test: a role without the workload read draws no chip and makes no request.
- `browser-cockpit` asserts the chip's words for a seeded bowler at each limit state.
- a11y: a chip that opens nothing is not a button.

### Risk, size, who, when

Medium (health-adjacent). Small to medium. Opus. After.

---

## 5. Slice 20 · Squad: answers first

**For:** the coach and the team manager, on a phone, in the week before a fixture.

### What is there

"Squad Management": an "+ Add Player" button, a row of team pills, the availability panel, two
lift panels, then a grid of cards (avatar, "14y · RHB · RAF", role and fitness badges, two figure
tiles) with a 320px detail panel beside it, on the old tokens. A coach's Thursday question, "who
is in for Saturday?", is not what the page opens on.

### What changes, top to bottom

1. **The side.** His side first; others under "Other sides" (Q16). No switch when he has one.
2. **The lead: Saturday's answers.** One block: "Sat 5 Dec v Riverside High U15A", then
   "9 in · 2 out · 4 not answered". The primary button is the next thing that moves the fixture
   on: "Chase 4" while anyone asked has not answered, then "Pick the side". The count is everyone
   asked who has not answered, the same number his queue shows (slice 11, call 2), from one
   shared function.
3. **The boys, as rows.** Not answered first, then out, then in. Each row: his name with (c) or
   (vc); his role in words ("Opening bat", "Right-arm fast"), not "RHB · RAF"; his answer for the
   next fixture; for a pace bowler, his load chip (19); one figure in his role's voice with its
   floor (18). An injured boy shows "Injured · back Fri 4 Dec" in place of the answer buttons,
   never the injury (slice 9, call 3). A row opens his page (24).
4. **Lifts** and **Colours**, each under its own heading, after the boys.
5. **"Add a player"** is a quiet button at the head of the list for those who may. It is the
   filled button only when the side is empty.

The page's title is "Squad"; it lives under the Team home (experience Q21).

**States.** No next fixture: "No fixture arranged yet", and the boys lead. Nobody asked yet:
"Nobody has been asked yet" with "Ask the squad". Empty side: "No players in this side yet".
Roster read failed: the existing read-state card. Career read failed beside a roster that
arrived: figures read "—" with the reason once above the list. Offline: the last read with its
time; answering for a boy is disabled and says "Answers can't be sent without signal".

### What it must not change

The reads and their masks (fitness and load only for a role that holds the read); the
availability routes and what they write; the server never recording "Injured" unasked (slice 9,
call 1); the add-player form's age rules; a guardian's rows being his own child's.

### Tests

- Unit: the grouping and the counts, and that the count equals the queue's for the same fixture.
- A phone walk: the lead block is in the first screen at 390; no sideways scroll; every control
  44px.
- Render tests: a pupil's and a parent's view draw no fitness and no load.
- The walks that use the `squad-card-*` ids move to the rows in the same PR.

### Risk, size, who, when

Medium risk, large. Opus. After, once 18 and 19 are in.

---

## 6. Slice 21 · One way to set up a match

**For:** the scorer, and anyone starting a Practice or Pilot Match.

### What is there

Three set-ups with three looks:

- The demonstration's (five steps: Match, Team 1, Team 2, Toss, Opening) on the old tokens, with
  the toss already filled in.
- The Practice and Pilot Match set-up (six steps: where it goes and the overs, the teams, each
  squad, the toss, the openers).
- A school fixture: the pad opens with the toss sheet over it, then asks for the openers.

Arranging a fixture in the calendar is a different job and stays separate: "Arrange a fixture"
plans a day; "Start scoring" begins one.

### What changes

One flow, `MatchSetup`, with four steps in one order. A step whose answer is already known is
shown as a line to read, not asked.

| Step | Practice or Pilot Match | A school fixture |
|---|---|---|
| 1 The match | The two sides, the overs, and for a granted account where it goes ("Send live to SCRBRD" or "Keep on this phone only") | Read, not asked: "Northfield College U15A v Riverside High U15A · T20 · Sat 5 Dec, 09:30" |
| 2 The sides | By position by default ("Home No. 1 to 11"); names optional and addable later (experience Q5) | Ours from the team sheet, by name; theirs "Away No. 1 to 11" until their names exist (Q10) |
| 3 The toss | Unanswered. Who won, what they chose, read back on the button: "Northfield bat first" | The same sheet, the same words |
| 4 The openers | Two batters and the opening bowler | The same |

- **Nothing about the toss is ever filled in** (Q12). The innings does not open until both halves
  are chosen, because that event is the one undo will not walk past.
- **How much to record leaves set-up for a fixture.** A school fixture scores runs first at one
  tap (Q1); Pro mode is the fixture's own switch, set by the coach. A Practice or Pilot Match
  keeps one quiet row, "What to record".
- **"Same as last match"** (the UI/UX glossary's item 8): one tap fills steps 1 and 2 from the
  last match on this phone. Never the toss, never the openers (question 4 covers names).
- **Back** names the step it returns to; a draft survives a reload and reopens on its step.
- **One primary per step,** named for what it does next ("Next: the sides", "Start the match").
  The words the walks assert stay: "Start pilot match", "Start practice match" (sentence case
  since 17 Dec 2026, on Kameel's word), "stays on this phone", "Resume scoring".
- **Another phone holds the match:** slice 13's screen comes first, never this flow. Unchanged.

**States.** Offline: a Practice Match always starts. A fixture starts if this phone read the
fixture and its sheet earlier: "Read at 08:10. Balls send when there's signal." Never read: "This
phone hasn't loaded today's match. Find signal once; after that it works without." The team sheet
not out: said plainly, with who publishes it; what the pad requires today before a fixture can
start is not loosened here. A refusal is a sentence, in place.

### What it must not change

The events a match opens with. `openingEvents(cfg)` must return the same events for the same
answers as today, for all three paths. Also: who may start which match (experience Q3), the
lease, the handover, the sync, the toss sheet's test ids, the Practice and Pilot words and labels.

### Tests

- Unit, golden: for a fixed set of answers, the opening events from the new flow equal today's,
  for a demonstration, a Practice Match by position, one with typed names, a Pilot Match and a
  fixture.
- Walks: `first-score`, `pilot`, `pilot-flow`, `practice`, `solo`, `pad-resume`, `offline-day`,
  `handover`, each green before and after. New assertions: a fixture shows two asked steps; the
  toss starts unanswered on every path.

### Risk, size, who, when

**High.** It is the door to the pad. Large, in three PRs: (a) the demonstration moves onto the
Practice set-up's components, (b) a fixture uses the same step components, (c) "Same as last
match". Opus builds, a second Opus reviews fresh. **After the pilot**, and only once Saturday's
notes on where scorers hesitated have been read against this section.

---

## 7. Slice 22 · The pad's menu and sheets

**For:** the scorer, mid-over, with one hand.

### What is there

The "⋯" menu opens one scrolling panel: Scoring (two switches), This innings (up to eleven items
in the order they were built), Practice match, Appearance, Colours, Feel. The rare and the urgent
are mixed, and the last items need a scroll. The sheets it opens were each built to their own
design and differ in where the button is and how they are left. The sync line sits under the
board and scrolls away with the page; slice 12b left "sync words in the bar" to this slice.

### What changes

**The menu, ordered by what happened.** Same items, same labels, same hints, same test ids; new
groups and order.

| Group | Items, most frequent first |
|---|---|
| **On the field** | Batter retired hurt · Change keeper · Runs, not a boundary · Penalty runs · Short run · Umpire suspended the bowler · Umpires' report (when there is one) |
| **The innings** | Play stopped, or Resume play · Revise overs or target · Declare the innings (where the format allows) |
| **This match** (Practice only) | Weather · Save the scorecard |
| **This phone** | How I score (Basic Scoring, Pro mode) · Display and feel |

"Display and feel" is one row that opens a sheet holding Appearance, Colours and "Buzz on every
ball". With that, the menu fits a 390 × 667 phone without scrolling in every innings state. The
menu's contents become one pure function of the innings state, so a test can list them.

**The bar** stays one row: Back, the two sides, "Hand over" (or "Take over"), the menu.

**The sync line** stays under the board, in its words, and is pinned with the board, so it is on
screen while the scorer scrolls (question 1). The bar gets no sync words: at 390 it has no room,
and the words are decided where they are.

**Kameel, 21 Dec 2026, on the sync line:** "Yes pin it on the board". **On the menu, the board the
same day:** the pad's menu may scroll; "On the field" stays fully visible. This replaces "without
scrolling" above and "the menu does not scroll" under Tests.

**22c is built.** The line is one row 28 tall in the pinned block, whatever it says; the refused
one, which opens its list, is tapped at 44. Where the room is short:

- **A phone held sideways, or a desktop at 200%:** the line sits beside the board and takes no
  height; the refused line's 44 starts under the title bar, not behind it.
- **Upright,** it is pinned unless that leaves no room for the tallest key above the docked strip,
  for the smallest field on the Area step, or for an extra's runs, which open upward from the
  strip. Then the board is pinned alone and the line scrolls
  with the page, as before; nothing moves on the page. It is pinned at 390 × 667, and not at
  320 × 568 under a tall board.
- **Upright and up to 700 high,** the pad's rows stand 4 apart, not 8, and the title bar and the
  page's foot give up their spare, so at 390 × 667, scrolled to the end, every key is whole under
  the line with the sides on one line or two. No key and no text is smaller. Sides that take three
  lines, or a chase's target that takes two on the board, still cover part of Wicket there.
- **"Your scoring stands"** (the line about another phone's balls) is not pinned: it comes, goes
  and wraps, and it does not say whether these balls are safe.

**Every sheet takes one shape:**

1. A title that says what happened ("Penalty runs").
2. One question per block, each a row of choices 56 tall.
3. A read-back line of what will be recorded: "Five runs to Northfield, added to this innings."
4. **One primary button** at the foot, named for the act ("Award five runs", "Stop play"). Until
   the answers are complete it is disabled and the line above says what is missing.
5. Leaving is the ✕ in the title and Escape. There is no second "Cancel" beside the primary.
6. Inside a sheet with more than one view, Back names the view: "‹ Penalty runs".
7. Nothing is chosen in advance where the event cannot be undone.
8. Where the phone's height allows, the sheet stops short of the board, so the score stays in
   sight.

A sheet opens only when the scorer asks or at a natural pause (`DESIGN_DIRECTION` §1a, binding).

The end-of-match screen, the other-phone screen and the closed-pad panel keep their words.

**States.** Every sheet works offline; its event queues like a ball. A sheet that asks the server
for a figure (the rain proposal) says "No signal: enter the umpires' figures". A refusal is a
sentence in the sheet.

### What it must not change

The events and their order; the Laws check; the sync, the lease and the handover; every
`data-testid`, label and hint on the menu and in the sheets; the keys; the board; §1a.

### Tests

- Unit: the menu's contents for each innings state (first innings, chase, super over, stopped,
  a declaration format, Practice).
- Golden log: a scripted match that uses every sheet writes the same event log before and after.
- Every pad walk green before and after: `pad-laws`, `laws4`, `innings-end`, `pad-moments`,
  `pad-resume`, `pad-closed`, `held`, `handover`, `handover-offline`, `offline-day`,
  `offline-undo`, `field-tap`, `dismissals`, `drs`, `live-from-pad`.
- a11y: the menu does not scroll at 390 × 667; every row 48 or more; focus returns to "⋯"; each
  sheet has one filled button; `smoke-scorer`'s rule (nothing over the keys after a four) stands.

### Risk, size, who, when

**High.** Large, in three PRs: (a) the menu's model, groups and "Display and feel"; (b) the
sheets' shape, one family per PR; (c) the pinned line, if Kameel says so. Opus builds, a second
Opus reviews. **After the pilot**, read against Saturday's notes first. (c) is built, on Kameel's
answer of 21 Dec 2026 above.

---

## 8. Slice 23 · The ground display

**For:** the crowd at the ground, signed in as nothing; and the member of staff who puts it on
the screen.

### What is there

Built to SCRBRD-133: the black board as a fixed band, one panel at a time beneath it, holds for
the toss, the break, a stoppage and the result, "Last updated 14:32 · reconnecting" when the read
is late, and a sleep ten minutes after the result. It reads only what the public page reads, and
always names the other school (Q13). Its link is on the public page and the Match Centre
(experience Q19). This slice is small: it brings the display under the three rules and adds no
panel.

### What changes

- **The same match.** The display's two sides and its status sentence are the public page's, from
  the same functions, so the three places a spectator can look say one thing. A test holds the
  strings equal.
- **Names.** Exactly the public page's: a consenting boy as "D Naidoo"; otherwise the form in
  force ("R ••••••" where that rule is switched on, a position word where it is not). The display
  has no way to ask for more, and that stays true.
- **Before the first ball:** both sides large, then "Starts 09:30 · Main Oval" in slice 16's
  words, and "The board opens with the first ball."
- **The states' words** stay as built, with one addition. Could not read: "The display could not
  reach the match. It keeps trying."
- **A stoppage says only that play has stopped** and when. Never why a boy left the field.
- **The staff's set-up card** (on the fixture's publication panel) becomes three plain steps and
  one primary:
  1. "Publish the fixture."
  2. "Open this link on the screen." Primary: **Copy the display link**. Quiet: "Open it here".
  3. "Leave it. It runs itself, updates every 15 seconds, and sleeps ten minutes after the
     result." (Q14: never a claim of faster.)

  Under them, three switches, each with one line: Daylight, Long panels (24 seconds), Reduce
  motion. And one sentence: "No sign-in. It shows only what the public page shows."

### What it must not change

The public read and its redaction; who is named; no photograph, no sponsor, no reason for a
retirement; the pages stay unindexed; nothing on the public display is focusable or pressed; the
rotation's rules.

### Tests

- `rotation.test`, `ground-names.test` and `smoke-browser-display` green.
- Unit: the display's sentence equals the public page's for the same read, in each state.
- The walk seeds one boy without public consent and asserts his name is nowhere in the page's
  text, at 16:9, 4:3 and portrait.
- Reduced motion: every transition is a cut.

### Risk, size, who, when

Low to medium (small, but public). Small. Opus (it renders children's data in public). **After**;
before Saturday, the rehearsal in §1.

---

## 9. Slice 24 · Phones: the week agenda, wide tables, a profile

**For:** everyone at 390 wide; the parent and the coach most.

### 24a · The week agenda

The calendar is a month grid, which at 390 is seven columns of dots. Under 600 wide it opens as an
agenda instead; the grid stays above that, with a "Week / Month" switch.

- It opens on today. Only days with something are drawn, each under its day in words: "Today · Wed
  2 Dec", "Sat 5 Dec".
- A match is the match card's short line (both sides, the time, the ground, its status sentence).
  Training is one line with its time and place.
- "Earlier" and "Later" each bring one more week.
- An empty week: "Nothing this week", then the next thing with its date.
- It is a reading screen: no filled button. "Arrange a fixture" is a quiet button for those who
  may.
- A parent's agenda keeps each child under his own heading, never merged.

### 24b · Wide tables

One rule for any table with more than four columns at 390:

- The page never scrolls sideways.
- The name column stays put. The two or three figures that matter most follow; the rest open in
  place when the row is tapped. The scorecard keeps R and B beside the name; 4s, 6s and strike
  rate open in the row.
- The header stays in view. Figures are right-aligned and tabular. Each short column head has its
  full name for a screen reader.
- A row with a control in it is 44 tall; a row without one may stay 36 (slice 6, call 3).

Applied first to the scorecard (signed in and public), the standings and Squad's rows; then the
office's lists as each is touched.

### 24c · A profile

A player is a page at his own address, by id and never by name (experience Q11), opened only for a
reader the server allows. On a phone it replaces the 320px side panel; at 1366 the panel may stay
beside the list.

Top to bottom: his name, side and role in words; his answer for the next fixture; his figures in
the reader's voice with their counts (18); his form, last innings first, each a link to its match;
for those who may read them, his load chip (19) and his skills snapshot; last, the actions for
those who can do them ("Edit profile", "Set availability").

The pupil's own page is his Passport and a parent's is her child's file; both exist. This slice
gives staff the phone layout and the address. It shows no reader anything new: the page draws what
its read returns.

### 24d · What slice 12 left for later (question 3)

A parent's lift club moves from Settings to Family; a pupil's Passport tab moves to his Me; staff
Settings becomes a list of rows, each opening its own page.

**States.** As shared. An address the reader may not open draws the shared "You can't see this
page" screen, the same whether the player exists or not.

### What it must not change

Any read or mask; the scorecard's columns at 1366; the calendar's month grid at desktop; the
public name rule in the public scorecard.

### Tests

- `smoke-browser-narrow`: no sideways page scroll at 390 on each screen touched; the name column
  holds.
- Unit: the agenda's grouping on South Africa's days (a 00:30 start lands on its own day); the
  empty week.
- A walk: a pupil opening a team-mate's address sees only what the read gives him; an id he may
  not read and an id that does not exist draw the same screen.
- a11y floors on each; both themes.

### Risk, size, who, when

Low to medium. Four small PRs. The agenda is a simple screen over reads that exist (Sonnet
builds, Opus reviews); the tables and the profile render children's data (Opus). After.

---

## 10. Kameel's answers, and the slice that honours each

| Ask | His words | Honoured in |
|---|---|---|
| `design-direction-qs` | "All as recommended" (all 17) | Every slice; the rows below name the ones that bear on unbuilt work |
| … Q1 | The pad at one tap a ball; "Pro mode" per fixture | 21 (what to record leaves a fixture's set-up); 22 ("How I score") |
| … Q2 | The coach confirms; the score reads "provisional" until then | 18 |
| … Q8 | A past deadline shows "before the toss" | 16 |
| … Q9 | A restricted-bowler signal to his own coach only, no diagnosis, checked against the workload design first | 19 |
| … Q10 | The other school's boys as "Away No. 1 to 11" | 16, 21 |
| … Q11 | Highlights under the insight rule | 18 |
| … Q12 | Practice and Pilot tosses start unanswered | 21 |
| … Q13 | The ground display always names the other school | 23 |
| … Q14 | "Updates every 15 seconds" (not faster) | 23 |
| … Q16 | A coach sees his side first, others under "Other sides" | 20 |
| `slice12-calls` 4, 5 | "Move them later: the lift club to Family, the Passport to his Me"; "The rows in a later slice" | 24d |
| `slice12b-calls` 2, 4 | "The menu word everywhere"; "Keep the pill under the board; revisit in slice 22" | 21 and 22 (Back names the step or view); 22 (the pinned line) |
| `slice17-calls` 1, 5 | Day headings with the year outside this year; "his" for every child; raw badges "off in slice 16" | 16, 18 |
| `s6-floor-calls` | "No control's type below 16px"; 44 for any control, rows without one may stay 36 | Every slice; 24b |
| `s9-answer-calls` 1, 3 | The family taps, the server never records "Injured" unasked; the coach's list shows an injured boy's status line, never the injury | 20 |
| `s11-queue-calls` 2, 3 | "Everyone asked who hasn't answered; both say the same number"; his own side's rows may name the boy, never a diagnosis | 20, 19 |
| `official-line-wording` | "Reword the line; keep the separation" | 18 |
| `copy-pass-approve` | "Approve the unflagged rows" (the flagged eleven stay) | 16, 18 |
| `uiux-glossary-build` | "Five small fixes now, then the copy pass"; item 8, "Same as last match", later | 21 |
| `xp-q04` | Walks' words move in the same PR | Every slice |
| `xp-q05` | Practice and Pilot may start by position, never a school fixture | 21 |
| `xp-q10` | A family's screen keeps lines about nobody or about him | 18 |
| `xp-q11` | An address by id, never a name | 24c |
| `xp-q12` | "8 balls: a guide, not a figure", everywhere | 18, 20 |
| `xp-q19` | A "Ground display" link for published fixtures | 23 |
| `xp-q24` | Stopwatch checks on the demo, then pilot observation; no timing event | §1; 21, 22 |
| `xp-c14-corrected` | One mark, beside the innings line that moved | 18 |
| `frontend-opus-1029` | "Complex frontend code goes to Opus" | Who builds, in each slice |

---

## 11. Questions for Kameel

**Answered 2 Dec 2026 (Kameel, on the Build Board and in chat): "All as recommended, build 16a now".**
Each question below is settled as its **Recommend** line says, and 16a is built before the pilot
only if it is green by Thursday night.

1. **The pad's sync line (slice 22).** Slice 12b left this for now. Either the line stays under
   the board in its words and is pinned with the board, or its words move into the title bar.
   **Recommend: pin it under the board.** The bar has no room at 390, and the 25 Sep direction
   and the walks both place the line under the board.
   **Answered 21 Dec 2026 (Kameel):** "Yes pin it on the board". Built as 22c. The same day, on the
   board: the pad's menu may scroll; "On the field" stays fully visible.
2. **The load chip's colour (slice 19).** "Rising" and "spike" in the warning tone with a mark,
   and no chip ever red. Or "spike" in red. **Recommend: no red.** Red means refused or out
   everywhere else, and beside a boy's name it reads as a diagnosis, which the chip's own sentence
   says it is not.
3. **Slice 12's "later" moves** (the lift club to Family, the Passport to his Me, staff Settings
   as rows). They have no slice of their own. **Recommend: they are 24d,** built with the other
   phone work.
4. **"Same as last match" and typed names (slice 21).** For a Practice Match, which never leaves
   the phone, it may bring back last time's names. For a Pilot Match, which is sent to SCRBRD, it
   could send children's names nobody typed today. **Recommend: a Pilot Match comes back by
   position, with "Add last time's names" as its own tap,** so a name reaches the server only when
   a scorer chooses it (experience Q5's reason).
