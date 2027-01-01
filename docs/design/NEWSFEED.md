# The newsfeed — one for everybody, made for each role: the design

Status: design, **decided by Kameel on 28 Dec 2026: "Yes, all as recommended"** (questions 1 to 6 of §8 and P1 to P6 of §10.7). Slices 1 to 4 are built (1 Jan 2027: `lib/feed.js`, `views/feed.jsx`, `views/family/news.jsx`, `views/dayfeed.jsx`; the walks `browser-feed`, `browser-feed-family`, `browser-feed-days`); 5 waits for its turn; photographs last, after the pilot, counsel and the information officer.
Asked for 28 Dec 2026 (Kameel): "When I log in as system admin I don't have a newsfeed." "All users should have a bespoke newsfeed."

All names in this document are invented.

---

## 0 · In one page

**The decisions, first.**

| # | Decision |
|---|---|
| **N1** | **The feed is a reading, not a store.** Every item is drawn from a read the person already makes today. No new table. No new capability. No item is written anywhere. |
| **N2** | **The feed quotes and points. It never holds, and it never asks.** Each fact keeps its one home (the match page, the fixture, Notices, To resolve, the passport). A feed item is one sentence and a door to that home. Nothing is answered, approved or corrected in the feed. |
| **N3** | **What needs you is not news.** To resolve, the parent's action list and SCRBRD's own asks stay where they are, above the feed. The feed never repeats them and never counts them. |
| **N4** | **The server decides every item's reader, because the server already decided the read behind it.** The browser arranges rows it was sent. It can hide a row. It can never add one. |
| **N5** | **A closed list of lanes** (§3). Health, conduct, safeguarding, consents and terms, reasons, and anything addressed to one person are in no lane, for anybody, ever. |
| **N6** | **Every item says who wrote it:** "SCRBRD · from the scorecard" or the desk of the person who posted. People write posts. SCRBRD writes everything else, from a fact, in fixed words. |
| **N7** | **Nothing is taken back by hand.** A derived item is worked out again at every read, so a corrected score is simply the score. A withdrawn post or notice leaves with its row, as Notices already does it. |
| **N8** | **The feed takes the room the day leaves.** On a match day it stands below the day's work. On a quiet day it leads. It never pushes the Board, To resolve or a parent's action list down. |
| **N9** | **No badge and no count.** The bell holds the one count. The feed marks an item "New" until the reader has looked, and that is all. |
| **N10** | **A quiet day says what is true:** the last thing that happened and the next thing that will. No filler, no tips, no invented story. With nothing at all, one sentence says so. |
| **N11** | **Everybody has one,** including a person with no school, a person with no `news.read`, and the platform's own people. Nobody's first screen is without it. |
| **N12** | **"Mine" comes from who you are, not from what you chose.** A parent's child, a coach's side, a person's school: the assignment is the follow. There is no follow button, and nobody can follow a child (§7). |
| **N13** | **Photographs of players are allowed on a post, under Kameel's rule of 28 Dec** (§10): one tagged person without the photograph yes, and the picture is refused whole. It is the last slice, after the pilot, and the feed is complete without it. |

**The shape in five lines.**

1. One small module arranges rows from existing reads into **lanes** (results, coming up, changed, honours, posted, the league, the ground, the road, sponsors, the platform, in the open).
2. Each first screen has a fixed **lane order** (§2); a person's reads decide which lanes arrive. There is no score, no weighting and no formula. Inside a lane the order is by time.
3. On the first screen: at most **three items**, seven days old at most, below the day's work or in its place when the day is empty.
4. Behind it: the **News section** that already exists, now with SCRBRD's own items beside the posts, sixty days deep.
5. Slice 1 gives the platform's home a feed from reads it already makes. Slices 1 to 5 need no migration. Photographs on a post (§10) are a separate last slice, after the pilot.

---

## 1 · What is news, and what is not

### 1.1 Plain words

There are four places that tell a person something. Each has one job.

| Place | Its job | The test |
|---|---|---|
| **To resolve** (staff), **the action list** (a parent) | What you must do, with its owner, deadline and next action | "If I do nothing, something goes wrong." |
| **Notices** (the bell) | What SCRBRD or a person told **you**, on your phone if it matters | "It was sent to me, and I may need to show I saw it." |
| **The coach's feed** (the drawer, SCRBRD-137) | What is true **right now** about a fixture's readiness, with its evidence | "It stops being true when someone fixes it." |
| **The newsfeed** (this design) | What **happened** and what is **coming**, that you would be glad to know and need do nothing about | "If I never open it, nothing goes wrong." |

So the newsfeed is the only one of the four that it is safe to ignore. That is what keeps it light.

### 1.2 One home for each fact

| The fact | Its home | What the newsfeed may show of it |
|---|---|---|
| A result | The match page | One sentence at team level, and the door |
| A live score | The Board and the Match Centre | "Playing now", with no score, and the door |
| A fixture, and a fixture moved or called off | The fixture, on Matches | One sentence, and the door |
| A post | News | The post itself: News is its home |
| The plan to the side | Its fixture (SCRBRD-138) | Nothing. It is not "posted" (as `views/family/cards.jsx` `NewsCard` already holds) |
| An honour, a milestone, a record | The passport and the honours board | The side's own notice of it, and the door |
| Who has answered for Saturday | The Squad screen and the readiness card | A count on the "coming up" item, for a reader who already holds the count, and the door |
| An unanswered availability, a consent to give, a lift to confirm, a result to confirm | To resolve or the action list | Nothing |
| "SCRBRD is asking you for…" (a `system` notice) | Notices and To resolve | Nothing |
| An injury, a load warning, a wellness flag | Who's out; the Injuries screen; Notices | Nothing, ever |
| A concern | The DSO's inbox | Nothing, ever |
| A school asking to join | Platform, School requests | Nothing while it waits: it needs someone. "Northridge College joined", once it has, for the platform's people |
| A school frozen, a feature switched | Platform, the control log | One sentence from the log, for the platform's people, and the door |

### 1.3 The line against the coach's feed

The coach's drawer and the newsfeed never draw the same card.

- A **signal** is a condition: "the bus is short by two". It is true until fixed, it may be dismissed, and it sits behind the cockpit's entry rule.
- A **news item** is an event or a date: "the 1st XI won by four wickets", "Saturday's match moved to 10:00". It is never dismissed. It ages out.
- The drawer's notices lane (S12) shows welfare and transport notices. The newsfeed shows none of those kinds (§3.3). The two share no kind.
- Weather is a signal for a coach (S9) and a "coming up" line for ground staff (§2). It is one read, `weather?matchId`, shown to each where his work is. A coach does not get it twice: where the drawer is offered, the newsfeed's item carries no weather.

### 1.4 The line against Notices

A post is already one row in Notices (`NOTIFICATIONS.md` D9–D11), and a fixture moved or an honour is already a notice. The newsfeed makes no second copy of any of them. It reads the same rows through the same view (`my_notifications`) and shows only the kinds in §3.3. Opening one in the feed marks it read in Notices, and the other way round: one state, as S12 already does it.

---

## 2 · Who gets what

### 2.1 The order belongs to the first screen, not to a role

There is no list of roles in the feed's code, as there is none in `design/homes.js`. Two things decide a person's feed:

- **Which lanes arrive** is decided by his reads. A lane whose read returns nothing, or which he may not make, is not there.
- **The order** is fixed per first screen. There are ten.

| First screen (who lands on it today) | Lane order (§3.2) |
|---|---|
| **Platform** (holders of `platform.tenant.manage`) | X the platform · P posted · O in the open |
| **Today**, staff | S sponsors · R results · U coming up (with U+ and the bus time, where held) · C changed · H honours · P posted · L the league |
| **Today**, a league organiser and nothing else (`lib/firstDoors.js` `onlyOrganises`) | L the league · R · C · P |
| **Today**, the spectator's | R · U · C · P · L |
| **Home**, a parent's: one block per child | U · R · C · H · P |
| **Home**, a pupil's | R · P · U · C · H |
| **The scorer's Today** | R · C · P |
| **Your trips** (the driver's day) | T the road · P |
| **Today's grounds** (the groundskeeper's day) | G the ground · C · U · P |
| **The no-school screen** | O in the open |

Inside a lane, "mine" comes first, then by time. An item is drawn once, however many lanes or roles could show it.

### 2.2 Each of the 29 roles

"Lands on" is what the mapper found on the first screen on 28 Dec. Only a spectator has news there now, and a pupil has three titles he cannot open.

| Role | Lands on | Leads | Follows | When it is quiet |
|---|---|---|---|---|
| `superadmin` | Platform. No news today | X: a school joined; an act from the control log; "Shipped: …" | P, if the `news` read sends him any; O | "No school joined and nothing was switched since 19 Dec. Last shipped: the ground display." |
| `platformadmin` | Platform. No news today | as `superadmin`, each line under its own panel's capability | P; O | the same sentence, from the reads he holds |
| `principal` | Today | R: every side at his school | C, H, P, L | "Last time out: … · Next: …" for the school's first side, then the table line |
| `directorofsport` | Today | R: every side | U with U+ (he holds the answers), C, H, P, L | last, next, the table |
| `schooladmin` | Today | R | U, C, P | last, next |
| `sportsadmin` | Today | R | U with U+, C, P, L | last, next |
| `coach` | Today | R: his sides first | U with U+, C, H, P, L | "Last time out: 1st XI beat Northridge by 4 wickets · Next: Sat 9 Jan v Oakfield, away · Training starts again Tue 12 Jan" |
| `assistantcoach` | Today | as coach | as coach | as coach |
| `teammanager` | Today | R: his side | U with U+ and "Bus 07:15" (the `trips` read he holds), C, P | last, next, and the bus when there is one |
| `scorer` | the scorer's Today. No news today | R: "Confirmed: 1st XI v Northridge", the matches he may read | C, P | "Nothing new since Sat 19 Dec." His matches to score stay above, as they are |
| `official` | Today | U: his fixtures | C, P | "Next: Sat 9 Jan, 1st XI v Oakfield." |
| `player` | Home (pupil). Three titles, not openable | R: his side | P, U, C, H: his own honour first, then the side's | last, next, his newest honour still alive |
| `selfaccess` (never alone in practice) | with `player`: the pupil's Home. Alone: Today | P and H, if his reads send them | — | the one sentence (§5.5) |
| `guardian` | Home (family). **No news at all today** | U: her child's next match, and how he gets there (question 4) | R, C, H (the sealed notice, hers alone), P | "Last time out: U13A lost to Oakfield by 12 runs · Next: Sat 9 Jan" for that child |
| `analyst` | Today | R | U, C, P, L | last, next, the table |
| `spectator` | Today (fan). Three headlines today | R | U, C, P, L | "Nothing is on today or this week" stays; under it, last time out and the table |
| `medical` | Today | R | U, C, P. **Nothing of health, here of all places** | last, next |
| `fitness` | Today | R | U, C, P | last, next |
| `finance` | Today. One block that says there is no screen | P: the school's posts | — | the one sentence. His first screen is still thin; that is the invoices screen's gap, not the feed's |
| `sponsorship` | Today | S: "3 of 4 boards sold · Oakfield Motors ends 31 Jan" | P | S always has a line; then the one sentence |
| `transportcoordinator` | Today | R | U with the bus time, C, P | last, next |
| `driver` | Your trips. No news today | T: only what "Coming up" on his day does not already say | P | "No trips are arranged for you" stays; under it, the school's last post, or the one sentence |
| `facilities` | Today's grounds. No news today | G: "4 matches on your fields this week" · "Rain likely Sat from 14:00" · "Field 2 can't be played on since Tue", from the reads `views/grounds/keeperday.jsx` already makes | C, U, P | "Nothing after today is scheduled here" stays; under it, the next match on his fields |
| `media` | Today | R: what there is to write up | U, C, H, P with his own posts | last, next |
| `scout` | Today | R | U, C, P. Nothing about any candidate | last, next |
| `unionselector` | Today. Holds no `news.read` | O | — | the one sentence. Nothing about any boy |
| `dso` | Today | R | U, C, P. **Never a concern, a count or a hint of one** | last, next |
| `competitionadmin` | Today (league) | L: the table's leader; the next round | R of the league's matches, C, P at league level | "No round to come" stays; under it, the last round's results |
| `enquiry` | Today. Holds no `news.read` and no `fixture.read` | O | — | the one sentence. Nothing about the boy he asked about |

**Ground staff and "stopped work".** Kameel's table gave ground staff "the week's matches, rain, stopped work". All three are in lane G, from the groundskeeper's own day reads. If "stopped work" means more than a field marked "can't be played on", it needs a read this design has not seen: Opus checks, and it is left out until then.

### 2.3 More than one of something

- **Two roles** (a coach who is also the media officer). One feed. The lanes of both are merged in the screen's order, and each item appears once. Nothing says which role "earned" an item: he may read it, and that is enough.
- **A coach who is also a parent.** He lands on Today, which shows his sides. His child's block stays on Home, with the family's reads. Today's feed ends with one line, "Rohan's news is on Home ›", which is a door and shows nothing of the child. The two are kept apart because the family's reads are made as a guardian and the side's as a coach (assumption A2).
- **A pupil who scores.** The pupil's Home and its feed. "Appointed to score" stays above it.
- **Two children.** One block per child, inside each child's section. A post that both boys' sides received shows in each: each block is whole by itself.
- **Two schools.** Each item's kicker names its school ("U13A · Oakfield"), as `lib/noticeList.js` `schoolOf()` does for notices, and only then. Nothing is counted or summed across schools.
- **One child linked, one link pending or revoked.** The pending school sends nothing, so nothing of it is in the feed. The feed says nothing about the link either: the link's state is the family screen's to say plainly (GA-I20), not news.
- **Showing as another role** (`lib/showAs.js`). The feed follows the role shown, as every screen does.

### 2.4 A person with no school

He lands on the no-school screen, which today has his requests and the join form. Under them the feed draws lane O: the same team-level cards the public home page shows to anyone, said as "From schools on SCRBRD". It names no child, because the public page names none to him.

- His request's state ("Oakfield High has your request") stays where it is, above. It is about him, so it is not news.
- With no public cards: "Nothing here yet. When a school adds you, its news will be here."
- The day he is linked, his next sign-in lands on a first screen with its own feed. Nothing is carried over.

---

## 3 · Each item: its source and its reader

### 3.1 The rule

**An item exists for a reader only if a read he already makes returned the row it is drawn from.** The newsfeed adds no route, no SQL and no policy. Row-level security, the column masks and the capability checks behind each read have already decided who reads what. The module that arranges the rows (`lib/feed.js`, a pure module tested under plain node, as `lib/signals.js` and `lib/newsFilters.js` are) is presentation only: a wrong answer in it hides or shows a row the reader already holds.

Two things follow, and each is a test (§6):

- **Nothing new about a child reaches anyone.** A sentence may name a child only where the row it came from already named him to this reader, in the same words.
- **A reader who loses a read loses its items at the next read.** Nothing is kept on the device beyond what the app's read layer already keeps.

### 3.2 The lanes

"Mine" means a side, child or school on one of the reader's own assignments, worked out as `lib/newsFilters.js` `readerOf()` already does. It narrows. It never widens.

| Lane | An item says | Source (existing read) | Gate, decided at the server | Written by | Never says |
|---|---|---|---|---|---|
| **R · Results** | "1st XI beat Northridge by 4 wickets" · "provisional" until confirmed | the `matches` read (the one `DashboardView` makes): a fixture whose status is complete, in the last 7 days | `fixture.read` in the row's scope | SCRBRD · from the scorecard | a boy's name or figure. Those are on the match page, under its own reads |
| **U · Coming up** | "Sat 9 Jan · 1st XI v Northridge · home · 09:00" · "Training Tue 15:30" · "Playing now" | the `matches` read (scheduled or live); the `training` read | `fixture.read`; the training read's own gate and module switch | SCRBRD · from the fixture list | a live score; who is picked; who is out |
| **U+ · Answers so far** (a line on a "coming up" item) | "9 yes · 2 no · 4 not yet" | `availability?matchId` | `availability.read` on that side. Not drawn without it | SCRBRD · from the answers | a name; a reason |
| **C · Changed** | "Saturday's match moved to 10:00" · "Called off" · "The semi-final draw is made" | `my_notifications`, `kind = 'fixture'` | the notice's own `required_capability` and anchors | SCRBRD · from the fixture | — |
| **H · Honours** | the notice as published: "Fifty for R Pillay" | `my_notifications`, `kind = 'recognition'` | the notice's own audience: the side's row for the side; the sealed row for his own guardians (`NOTIFICATIONS.md` D7) | SCRBRD · from the scorecard; "decided by the director of sport" for an award | anything to a reader the notice does not reach; nothing public |
| **P · Posted** | the post: headline, standfirst, desk | the `news` read (the one `NewsView`, `FanNews` and `NewsCard` make); drafts and plans left out | the policy on `news_post` (team, school, competition) | a person: the desk named on the post | — |
| **L · The league** | "1st XI are 2nd of 8 in the U15 league" · "Next round: Sat 16 Jan" | the standings and rounds reads the League door already makes (`views/firstdoors.jsx` `League`, `leadWords()`) | `competition.read` | SCRBRD · from the table | a ranking of players, of any kind |
| **G · The ground** | "4 matches on your fields this week" · "Rain likely Sat from 14:00" | the `matches` read by field; `weather?matchId`; the ground staff's own day read (§2) | `facility.read`; `fixture.read` | SCRBRD · from the fixture list and the forecast | a DLS figure |
| **T · The road** | "3 trips this week · first leaves Sat 07:15" | `trips` (the driver's and coordinator's own read) | `transport.read` | SCRBRD · from the trips | a boy's name; who is on the bus |
| **S · Sponsors** | "3 of 4 boards sold · Oakfield Motors ends 31 Jan" | the boards read the Sponsors door already makes (`firstdoors.jsx` `Boards`) | the Sponsors destination's own capability | SCRBRD · from the boards | — |
| **X · The platform** | "Northridge College joined" · "Scoring frozen at Oakfield, 14:05" · "Shipped: the ground display" | `public_schools()`; the control log (`lib/controlLog.js` `logPath`); `data/roadmap.js` `UPGRADES` with a shipped status | each panel's own destination on the platform's home (`lib/platformHome.js` `platformSections`), which is each read's own capability | SCRBRD · from the platform's record. A log line names the adult who acted, as the log already does | any school's inside: no side, no child, no count of children |
| **O · In the open** | "Northridge College 1st XI won by 12 runs", at team level | the public home page's own cards (SCRBRD-142, the `public_*()` reads) | none: it is public | SCRBRD · from the public page | a child's name. The public page's rules are the lane's rules (`docs/policy/PUBLIC_DATA.md`) |

**No lane needs a new read.** Two names are for Opus to confirm against the code before building: the standings read behind lane L and the boards read behind lane S. Both are named above by the component that already makes them.

### 3.3 Which notices the feed may show: a closed list

The feed shows a notice only if its kind is `fixture`, `recognition` or `notice` (a post). The list lives once, beside `KINDS` in `packages/policy/src/notifications.mjs`. A unit test asserts that every kind on it is one whose row shows its body in a list without a logged open (`NOTIFICATIONS.md` D17).

Never, for anybody: `injury`, `welfare`, `safeguarding`, `availability`, `lift`, `system`. They stay in Notices. One reason each:

- `injury`, `welfare`, `safeguarding`: opening one is a logged disclosure. A feed is read at a glance, in company.
- `availability`, `lift`: they ask for something. What needs you is not news (N3).
- `system`: it is about the reader's own account, to the reader alone.

### 3.4 What never appears

Said once, and tested as a list (§6, proof 2):

- **Health.** No injury, status, return date, load word, check-in or flag. Not "back on Friday". Not "8 fit of 11".
- **Conduct.** No matter, sanction or umpire's report.
- **Safeguarding.** No concern, share, suspension or clearance. Not a count. Not "the DSO was told".
- **Whose terms are missing.** No consent, terms version or link state. Not "3 families still to agree". Not as a name and not as a count.
- **Reasons.** No reason for an absence, a withdrawal, a correction or a called-off lift.
- **Judgement.** No assessment, target, coach's note or coaching point. A parent's feed is her child's feed, and neither holds a coach's note, because the feed shows no notes to anyone.
- **Another school's child.** No name of an opponent. A result names the two sides.
- **A photograph**, in slices 1 to 6. A post's cover is the drawn one (`ui/NewsCover.jsx`). Kameel decided on 28 Dec to allow photographs of players under a rule; that is §10, the last slice, and the feed is complete without it.
- **A figure across matches for a child.** No leaderboard, no "top scorer this season".
- **Money owed by a family.**

If something that should not be readable is found readable while this is built: see the lead. It is not written here.

---

## 4 · Written by SCRBRD, or by a person

### 4.1 Said on every item

Every item carries one grey line under it, at 12px or more:

- **"SCRBRD · from the scorecard"** (or "from the fixture list", "from the table", "from the answers", "from the platform's record"). The words name the record, so a reader who doubts the item knows where to look.
- **"The 1st XI's desk · Mr Dlamini"**, as `lib/newsFeed.js` `deskOf()` already words a post. A person wrote it.

SCRBRD's sentences are fixed patterns filled from the row: a side, an opponent, a margin, a day, a time. SCRBRD writes no adjective and no opinion: not "thrilling", not "crushed", not "disappointing". No model writes a sentence. A margin is the scorecard's own result words.

### 4.2 Who corrects an item, and where

| The item | Who puts it right | On which screen | What the feed then shows |
|---|---|---|---|
| A result (R) | the scorer asks, the director of sport approves (GA-I36 D5, D6) | the match's Corrections sheet | the corrected result, at the next read, with "Updated 18:42" where the read carries the time (§7.4). Who asked and why stay on the match page |
| A fixture (U, C) | whoever may change the fixture | Matches | the new time. The older "moved" notice is superseded by the system (`NOTIFICATIONS.md` D2) and leaves |
| An honour (H) | the system, when the scorecard is corrected; the director for an award | the scorecard; Recognition | the notice is retracted and leaves. Its "withdrawn" notice reaches the same readers and shows in the same lane for the rest of its life (D18) |
| A post (P) | its author, or a holder of `news.publish.school` | News, on the post | the post leaves. A reader who follows an old link gets "This was withdrawn on 3 January" (D19) |
| A table line (L) | whoever corrects the result behind it | the match | the table as it now stands |
| A platform line (X) | whoever reverses the act | Platform | the log's newer line. The log keeps both, as it does |

**Nothing in the feed has an edit, a hide or a "report" button of its own.** To change an item, change the fact. That is why N7 needs no code: the feed stores nothing that could go stale.

### 4.3 A phone that already showed it

The feed pushes nothing, as the coach's drawer pushes nothing. What reaches a lock screen is the notice's pointer, which names nobody, and its recall is the notice design's (D19). A feed open on a screen learns of a change at its next poll, with the app's own "Updated · refresh" (GA-I36, decided 8 Oct 2026: polling stays).

---

## 5 · On the first screen

### 5.1 The rule: the feed takes the room the day leaves

A first screen has **the day's work** and **the feed**. The day's work is whatever that screen leads with today: the Board, "Needs you", the next-fixture card, the platform's frozen schools, a parent's action list, the driver's trip.

- **The day holds something:** the feed is the next block after the day's work. It is never above it.
- **The day holds nothing** (no fixture inside 48 hours, nothing to resolve, nothing live): the feed is the first block under the greeting. This is most days.
- **Neither holds anything:** one sentence (§5.5).

"Holds something" is asked of reads that have answered. A read still loading counts as holding something, so the feed never jumps up and then down.

### 5.2 At 390

- One block, titled **News**, with at most **three items**. Each item is one row: a kicker (whose it is, only when the reader has more than one side, child or school), for a match its state in a word (§7.4), one sentence of about two lines on a phone (a longer headline is shortened at a word, and nothing is cut by its box on a narrow screen or with large text), its age ("2 hours ago", then the day in words), and the "written by" line.
- The whole row is the tap target, at least 44px high, and opens the item's home.
- Under the three: **"All news ›"**, 44px, which opens the full feed (staff: Today's News section; a parent or pupil: the same feed, opened from Home, with the phone's back button returning).
- Text is 12px or more everywhere. No photograph (until §10). No motion of its own: an item does not slide, fade in or pulse. "New" is a word, not an animation. With Reduce motion on nothing changes, because nothing moved.
- The block has a fixed height while it loads (three grey rows), so nothing below it shifts when it answers.
- A parent's Home keeps its sections per child. The feed block sits **inside each child's section**, where a pupil's Home has its "Posted" card today (a parent's Home has no news at all today). Two children at two schools are two blocks that share nothing, and nothing is summed across them (`NOTIFICATIONS.md` D7, GA-I20 D10).

### 5.3 At 1366

Two columns under the home's bar. The day's work has the left two thirds. The feed has the right third, from the top, with up to **six items** and "All news". On a quiet day the left column says its one calm sentence and the feed keeps its place: nothing reflows between a quiet day and a busy one. A parent with two children sees each child's block under that child's heading, as at 390.

### 5.4 New, read, and how long an item lives

- **No count, no badge** (N9). The bell's count is the one count, from `my_notifications`.
- **Items that are notices** (C, H, P): read state is the notice's own, kept at the server per person, across devices (`notification_read`, D17). Opening the item marks it. Showing it in a list does not.
- **Derived items** (R, U, L, G, T, S, X, O): there is no row to mark. The item reads "New" if it is newer than the last time this person opened the feed **on this device**. That one time is kept as `lib/newsFeed.js` `readStore` already keeps opened posts. It is a time and holds nothing about a child. A second device may say "New" once more. That is accepted (question 3).
- **On the first screen** an item stands for **seven days**, or until its date has passed for a "coming up" item.
- **In the full feed** an item stands for **sixty days**, the life of a post's notice. After that the fact is at its home: Matches, the passport, the honours board, the control log.
- **A "coming up" item** leaves when the match starts. From then the Board is the day's work.
- Nothing can be dismissed. A feed that can be ignored needs no dismiss.

### 5.5 Quiet days

Most days have no match. The feed must still tell the truth and be worth a look. In order, it draws what is true:

1. **The last thing:** the newest result of a side that is his, even if older than seven days, once, as "Last time out: 1st XI beat Northridge by 4 wickets · Sat 19 Dec".
2. **The next thing:** "Next: Sat 9 Jan v Oakfield, away · in 12 days". With a training read: "Training starts again Tue 12 Jan".
3. **Where they stand:** the table line (L), for a reader who holds it.
4. **His own** (a pupil, and his parents in his section): the newest honour notice still alive.
5. **Anything posted** in the last sixty days that he has not opened.

If all five are empty: **"Nothing new. When there is a match, a result or a post, it will be here."** One sentence, no picture, no button. In the holidays that is the honest answer.

Slice 5 adds two more true lines, at team level: one figure, and "on this day" (§7.4).

Never, to fill room: a tip, a "did you know", a quote, a streak, an anniversary nobody recorded, a suggestion to invite people, or a made-up summary.

### 5.6 A slow or lost signal

Each lane is one read with its own state, as the day sheet's reads already are (GA-I08).

- **Slow:** the block keeps its three grey rows. The day's work above it is not held up: the feed's module loads after the first screen, as `views/firstdoors.jsx` does, so it adds nothing to the first download, which stands close under its ceiling.
- **One read failed:** the lanes that answered are drawn. Under them, one line: "The results could not be read just now · Retry" (44px). The feed never says "Nothing new" about a read that did not answer.
- **No signal at all:** "No signal. The news will be here when you are back." If the app's read layer still holds its last answer, that is drawn under "As at 14:05". This design adds no store on the device. Opus confirms what `useLive` keeps before building.
- **A role ended, or signed out elsewhere:** the reads refuse, the items go, and the app's own sign-in takes over.

---

## 6 · Slices for Opus, and the proofs

**Is a table needed at all? No**, for the feed. Slices 1 to 5 add no table, no column, no route, no SQL and no capability. Slice 6 would, and is built only if Kameel says so (questions 3 and 6). Photographs (§10) are a separate last slice with their own schema, after the pilot.

Every slice is Opus's: it is shared UI, and from slice 2 it draws children's data. A mapper lists the files first. Each slice loads the feed after the first screen, and each ends with the bundle check unchanged for the first download.

| # | Slice | Who it is for | Reads (all existing) | The walk that proves it, at 390 from signing in |
|---|---|---|---|---|
| **1** | **The platform's feed.** `lib/feed.js` (the pure arranger, lanes X, P, O) and the News block on `PlatformHome`, below the sections that hold something and above the grey lines; the right third at 1366 | the owner and a platform administrator | those `PlatformHome` already makes: `public_schools()`, the control log, `data/roadmap.js`; plus the `news` read | The owner signs in, lands on Platform, sees News with "SCRBRD · from the platform's record" under each line, taps "Northridge College joined" and is on Schools. A platform administrator sees only lines from panels he reaches. With nothing new, the quiet sentence. Health, the two switches and support sessions are where they were when they hold something |
| **2** | **Staff and spectators.** Lanes R, U, U+, C, H, P, L, S on Today, replacing `FanNews` (its test ids kept). The News section gains SCRBRD's items beside the posts. The state word and "Updated" (§7.4) | every role that lands on Today | `matches`, `training`, `availability?matchId`, `my_notifications`, `news`, the League and Boards doors' reads | A coach on a day with no match: the feed leads, "Last time out", "Next" with "9 yes · 2 no · 4 not yet", tap, and he is on the fixture. The same coach on a match day: the Board and Needs you are first and unmoved, the feed under them. A finance clerk, an enquiry and a union selector each see the one sentence and no error. A spectator's three headlines still open |
| **3** | **Families.** A block in each child's section on the parent's Home (new: she has none today) and in place of the pupil's "Posted" card, with rows that open. "All news" opens the News route; back returns Home | a parent; a pupil | as slice 2, made as the guardian or the pupil; the `trips` read and her own lifts card's read for the "how he gets there" line (question 4) | A parent with two children at two schools: two blocks, each with its school in the kicker, nothing summed. She opens a result, goes back, opens a post. A pupil opens the post he could only read the title of before. A parent whose second link is pending sees nothing from that school |
| **4** | **The days and the door.** The block under the scorer's Today, the driver's trips and the groundskeeper's grounds (lanes T and G), and lane O on the no-school screen | a scorer, a driver, ground staff, a person with no school | each day screen's own reads; the public home page's cards | Ground staff sign in on a wet Thursday: grounds first, then "Rain likely Sat from 14:00" and the week's matches. A driver with no trips sees his quiet line and the school's last post. A person with no school sees his request, the form, then "From schools on SCRBRD" |
| **5** | **Quiet days, richer** (after Kameel, question 5): gathered by match, one figure, on this day | everybody | the same reads. If `matches` does not reach back a year or carry totals, the line is not drawn; no read is added | A coach in the holidays sees "On this day last year…" with its source line, and one match's result and report as one item |
| **6** | **Only if asked:** "New" kept per person across devices, and choosing among what is already mine. A table (a person, a time; a person, a side) and so a migration | — | — | — |
| **Last** | **Photographs on a post** (§10). Not before the pilot ends, counsel's answers and the information officer's signature | — | new schema, §10.6 | §10.6 |

Opus traces two things before slice 1, because the mapper could not: what the `news` read returns to a platform role with no school, and what `useLive` keeps when the signal is lost. And before slice 3: that the family and pupil shells admit the News route, which their bars leave out.

**The proofs, each a test:**

1. **Nothing is added.** A unit test over `lib/feed.js`: for any input, every item points at a row that was in the input, and every name in an item's words is in that row's words. Run over seeded reads for each first screen.
2. **The never list.** Seed one notice of each of `injury`, `welfare`, `safeguarding`, `availability`, `lift` and `system`, an open injury, a concern and a missing consent. Walk every first screen as every seeded role. None of their words, and no count of them, is in any feed.
3. **Taken back.** A voided ball that changes a result: the item says the new result at the next read. A retracted honour: gone, and its "withdrawn" notice shows to the same reader and to no other. A withdrawn post: gone from the block and the full feed.
4. **Kept apart.** Two children at two schools: no item, kicker or line draws on both.
5. **Parents see what the child sees.** The rows behind a parent's block for a child are the rows behind that child's own block, plus her sealed honour notices, and no coach's note is in either.
6. **The day's work does not move.** With a live match, the Board's position on Today at 390 is the same with the feed as without it.
7. **Floors.** The a11y and browser walks at 390 and 1366 in both themes: nothing under 12px, no target under 44px, and with Reduce motion on, no animation runs in the block.
8. **A failed read is said.** With the `matches` read failing: the other lanes draw, the line with Retry is there, and "Nothing new" is not.

---

## 7 · Against Cricinfo's feed, and whether "follow" belongs here

Kameel asked on 28 Dec that Cricinfo's app be studied. Our own study of it is `audit/ESPNCRICINFO_LESSONS_AUDIT_2026-10-23.md`. On 23 Oct we also decided what not to borrow (`CRICINFO_GAP_PLAN.md` §8): "the news feed, video docking, editorial layers, global content breadth … and anything that puts content or an overlay between the reader and the score." This section shows the two decisions agree. The live app was not opened for this design; nothing of its look is copied.

### 7.1 How this feed differs from the one we refused

| Cricinfo's feed, refused in October | This feed |
|---|---|
| Editorial: articles, video and opinion, written to be read | The record, said in one sentence. The only written pieces are posts by the reader's own school, side or league, which News already carries |
| The world's cricket, for anyone | Only what this reader may already read, about his own child, side, school or league |
| Mixed into the scores, and sometimes over them | Below the day's work, never above the score, never an overlay (N8) |
| Its alerts carry news and promotions beside the match alerts people asked for (the repeated complaint) | It pushes nothing. The bell is separate and has its own kinds. No promotion exists |
| Ranked and refreshed to hold attention | A fixed order, no formula, no endless scroll: sixty days, then it ends |
| Leaderboards of players | None, of any kind (§3.4) |

So October's refusal stands as written. What we refused was a content product. What Kameel asked for on 28 Dec is every person's own record, read back to him.

### 7.2 What we do take from the study

- **"Personalise the home, not the match"** (lesson 6). The feed's order is "mine first": my child, my side, my school, my league. The match page stays the same for everyone.
- **Do not break muscle memory** (lesson 7: redesigns that hid what people used daily). The lane order for a role is fixed and does not reshuffle by day. Nothing that is on a first screen today is moved or removed to make room (N8, and each slice's walk).
- **Light on any network.** Text only, no image fetched, loaded after the first screen.
- **Result first.** Their default alert is Result only. The feed's first lane for almost every role is Results.

### 7.3 Follow, and a pinned match

On Cricinfo a person follows because anyone may read anything, so choosing is the only way to say what is his. On SCRBRD the school has already said it: a parent is linked to her child, a coach is assigned his side, a pupil is on a roster.

- **Following a child: no, never as a button.** The parent's link *is* the follow, and it carries his side, school and leagues with it, which is exactly the study's "follow is the parent's first action … then auto-follows". A follow that anyone else could press would be a new reader of a child. Nobody gains one here.
- **Following a side or a school: not in this design.** "Mine" is read from assignments (N12). A spectator is "mine" for his school. A person who wants another school's results has the public page, and lane O.
- **Choosing among what is already mine** (a director of sport with eleven sides who cares most about three) is harmless, since it only reorders rows he holds. It is not needed for the pilot and it needs a store. Left out; question 5.
- **A pinned match belongs to Matches and Today, not to the feed.** It is CRI-3.1's, with the notice preferences. If it is built there, the feed's "coming up" lane puts the pinned match first and adds nothing else. The feed keeps no pin of its own: one home.

### 7.4 The three screens Kameel sent (27–28 Dec)

Kameel sent Cricinfo's desktop home page, its live scores page and its news page. Read for ideas, not for their look.

**Taken, and what each changes here:**

| Their idea | Here |
|---|---|
| **A match's state in a word, then one sentence** ("RESULT · India won by 17 runs"; "Match starts in 2 hrs 39 mins") | Every match item starts with its state in a word: PLAYING NOW, RESULT, PROVISIONAL, SAT 9 JAN, MOVED, CALLED OFF. Then the one sentence. The word is text, 12px or more, and is never colour alone |
| **A match's block changes with its state** (their finished match's block turns to the result and short lines about it) | One item per match, and it changes: before, the date and where (with the answers so far, where held); while play is on, "PLAYING NOW" and the door to the Board, with no score; over, the result, then the report and an honour under it (slice 5), and the team photograph once §10 allows one |
| **A headline and one sentence: enough without opening it** | Already the item's shape (§5.2). A reader who opens nothing has still been told |
| **Only the doors that exist** (a finished match offers Report and Scorecard; one not covered offers neither) | An item is a door only where its home exists and this reader's menu reaches it, as `lib/noticeList.js` `subjectLink()` already rules for notices. Otherwise it is a sentence and no tap |
| **"Updated 9 hrs ago" on an item that changed** | A result item whose match was corrected says "Updated 18:42": the time and nothing else, which is GA-I36 D9's rule for parents and the public. Who asked and why stay on the match page for those who may read them. Drawn only where the read carries the time; no read is added for it |
| **Everything about one match, gathered under that match** | Slice 5: items that carry the same match (its result, the report posted about it, an honour from it) are drawn as one item with up to three lines, instead of three items scattered by time. Only where the row itself carries the match. Opus confirms which rows do |
| **One figure and one sentence** ("39 · total sixes in the match") | Slice 5, a quiet-day line at team level only: "212 · the 1st XI's highest total this season". From the `matches` read if it carries innings totals, else not built. Never a child's figure (§3.4) |
| **On This Day** | Slice 5, a quiet-day line: "On this day last year: 1st XI beat Oakfield by 3 wickets." Team level, the reader's own school's sides, and only matches the `matches` read returns to him. SCRBRD's history starts the day a school joined. A match that came in through the scorebook importer says "from a paper scorebook". No child is named |
| **A feed that ends** | Sixty days, then it stops and says where older things live (§5.4). No paging without end |
| **Each item's age and its writer** | N6 and §5.2 |

**Not for us, and why, in a line each:**

- **Trending players, Most read.** A ranking of children by attention, and it would mean recording who read what.
- **Injury news about anyone.** Five of their twenty headlines were a named player's injury. Health is in no lane, and SCRBRD's own sentences name sides, not boys. A person's post is warned at the composer (`NOTIFICATIONS.md` D11).
- **A flat list by time alone.** Ours is "mine first", in lanes, so a parent's own child is never under another side's news.
- **Pictures an item depends on.** Theirs left an empty grey box where one had not loaded. Every item here is whole in words. A photograph, where §10 allows one, is an addition a post can lose without losing its meaning.
- **Opinion pieces, Editor's picks, Writers, the quote.** Editorial layers, refused in October.
- **Quick links and series chips.** The menu and the homes already do that work.

---

## 8 · Questions for Kameel

**Decided, 28 Dec 2026: all six as recommended.**

Six on the feed. Each has a recommendation and what follows from the other answer. The questions on photographs are in §10.7, apart, because nothing in slices 1 to 5 waits on them.

1. **Should what needs you also be shown inside the feed?** Your table gave the owner "what needs them" and the coach "availability". **Recommend: no.** It stays first on the screen, above the feed, where it is now, and the coach's item carries only the count of answers. *If you say yes:* the feed's first line becomes "2 things need you ›", a door with the same figure To resolve shows, and a parent's block opens with her action list's line. It costs a second place that can disagree with the first.
2. **"From SCRBRD" to every school: releases and notices from you.** Today nobody can post to all schools; the tiers are side, school and league. **Recommend: not now.** The platform's people see "Shipped" from the roadmap, and schools hear from you as they do today. *If you want it now:* one migration, for Opus, adds a platform tier to posts and a capability to publish at it, with the owner as its only holder.
3. **"New" on SCRBRD's own items is kept per phone, not per person.** A second device may say "New" once more. **Recommend: accept it.** *If no:* slice 6's small table, and a migration.
4. **A parent's "next match" item also says how her child gets there:** "Bus 07:15", or "Lift confirmed", from what her Home already reads. Your table gave parents "lifts". **Recommend: yes**, as one quoted line with the door to Lifts, naming no other child. *If no:* the item is the fixture alone, and lifts stay wholly in her action list and Notices.
5. **Quiet days: "On this day", one team figure, and a match's items gathered together (slice 5).** All at team level, from what SCRBRD has held since the school joined. **Recommend: yes, after slices 1 to 4.** *If no:* a quiet day says the last result, the next match and the table, and nothing else.
6. **Follow and pin.** **Recommend: no follow button anywhere**; "mine" is the assignment. A pinned match is built with CRI-3.1 on Matches, and the feed only obeys it. *If you want people to choose among their own sides now:* slice 6's table, and it reorders only what they already read.

## 9 · Assumptions, and what could not be settled

- **A1.** The `matches` read carries a completed fixture's result words and its status. The day sheet's last-match card suggests so; Opus confirms.
  - **Traced (slice 1):** it carries the status and not the words; the words come from `GET /api/match-cards`, the read Today already makes, and nothing read there says a completed result is still unconfirmed.
- **A2.** A coach who is also a parent keeps two feeds (§2.3). Kameel may prefer one.
- **A3.** The side's `recognition` notice reaches the readers `NOTIFICATIONS.md` D7 lists, and no others. The feed leans on that and checks nothing itself.
- **A4.** `selfaccess` alone, `enquiry` and `unionselector` get lane O and the quiet sentence. Their thin first screens are older gaps the mapper listed; this design does not close them.
- **Traced (slice 1), `news` for a platform role with no school:** it returns posts, a league's and a school's, so lane P has rows on Platform.
- **Traced (slice 1), `useLive` when the signal is lost:** a screen opened without signal keeps nothing of an earlier answer, so there is no "As at" line; the feed says there is no signal and asks again when it is back.
- **Traced (slice 3), the News page from a family's and a pupil's shell:** it opens, though neither's bar lists it (the page map asks no menu), and both the phone's Back and the header's return to Home. One step back from a match, a fixture or a post opened in the block; News, then Home, from All news. Walked at 390 from signing in.
- **As built (slice 3):**
  - On Home the block does not repeat a match the cards above it show (the live one, the last, the next). The next match is there when there is something to say of how he gets there. "Last time out" and "Next" are in All news.
  - How he gets there is "Bus 07:15", from his side's own trip at his own school, and "Lift confirmed", from the lifts the list above already read. Never who drives, and nothing while a driver has still to agree to a fixture that moved. A pupil is told of the bus alone: he is sent no lift.
  - A pupil's own training is on its card, so his block does not say it.
  - A pupil's block has his side's marks as his side was told of them. A parent is sent her own child's alone, so a team-mate's fifty is in his block and not in hers.
  - A coach who is also a parent has nothing on Today from a school he knows only through his child.
- **As built (slice 4):**
  - A finished match is one the school has finished, so the scorer's line says "Confirmed"; a result decided on the pad and not finished says "Provisional".
  - The rain is "Rain likely Sat, 70 in 100", above 50 in 100. The reading has no hour, so the "from 14:00" above is not said. It is the one read the ground staff's screen did not make; it is made only in a week with a match on his fields.
  - On the grounds the block is drawn at that screen's own floor: 14px to read, 64px to tap (`GROUND_STAFF.md`).
  - A driver's line is there from two trips: one trip is on his day already.
  - With no school, the block is today's matches from the public page. The public page's posts are not drawn there: they can carry a name under the public rule, and this block carries none. A pupil waiting for his school has his own screen, and it has no block.
- **Not settled:** what "stopped work" is beyond a field that can't be played on (§2.2); whether posts and honour notices carry their match (slice 5 depends on it); whether the `matches` read reaches back a year.
- **Outside this design, for the lead:** the mapper found that a reader who reaches To resolve loses Today's doors (the report door, the boards door) though he holds what they need. That is why a director of sport has no "Write today's report". It is not the feed's to fix, and lane R makes the gap easier to see.

---

## 10 · Photographs on a post (the last slice; the feed is complete without it)

### 10.0 The decision, and when

Kameel, 28 Dec 2026, word for word: **"allow photos of players. reject photo's tagged with anyone that doesn't have public privacy settings"**.

This overrides this design's "no photograph" for posts. It does not change the timing already decided on 20 Nov (`docs/design/PUBLIC_PHOTO.md`; `docs/policy/PUBLIC_DATA.md` A8 and its 20 Nov note): **nothing is built before the pilot ends, counsel answers, and the information officer re-signs.** That stands unless Kameel says otherwise (question P1). Until then every post keeps its drawn cover.

A news photograph is a new thing. The picture decided on 20 Nov is one posed portrait of one boy, never with another person, never a team photo, never on a news post. A news photograph is several boys, taken in play. So it has its own rule, its own yes and its own check, and it borrows the portrait design's machinery wherever that fits.

### 10.1 The rule, decided at the server

- A picture is attached to a post with a **tag for every person in it**.
- The server asks one question, in one function, of every tag: does this person hold the photograph yes (§10.3) for this reader's surface, today?
- **One tagged person without it, and the picture is refused, whole.** Nothing is cropped, blurred or covered to make it pass. A covered face singles out the one boy the rule exists to protect.
- The question is asked when the picture is attached **and again every time it is served**. So the rule is judged on the day served, as the public name is.
- **The uploader is told one sentence:** "This picture can't be used. Not everyone in it has agreed to photographs." Not who. Not how many. The same sentence whether the cause is a parent's no, a question nobody has answered yet, the boy's own no, a yes that ran out, or a safeguarding mark.
- **Nobody can find the boy by trying again.** A refused file is remembered by its hash and stays refused whatever tags it comes back with. Refusals are counted per uploader and shown to the second checker and the DSO, so someone removing a tag at a time is seen. A person can still re-take a picture without one boy. §10.4 closes that for a team photograph, and the checker's list closes it elsewhere.

### 10.2 The hole: a child who is in the picture and not tagged

The rule as given checks tags. A child nobody tagged passes it. Three locks close this, and all three are people, not software:

1. **The uploader says so.** He enters how many people can be seen, and the tags must add up to that number. He ticks "Everyone who can be recognised in this picture is tagged." Without both, nothing is sent.
2. **A second member of staff looks before it shows.** Never the uploader. He holds `player.photo.review`, the capability the portrait design already names. His list is fixed: the count is right; everyone recognisable is tagged; nobody recognisable is in the background (a sibling on the boundary, a spectator); no name on clothing; nothing that says where a child lives; nobody was moved out of the picture to make it pass. Any "no" rejects, with a fixed reason and no free text.
3. **Anyone signed in who sees it can stop it.** "Someone in this picture isn't tagged" hides the picture at once, for everyone, until the checker looks again. A concern hides before anyone decides.

**No face recognition, ever,** to find an untagged face or for any other purpose. No picture goes to a model or an outside processor. A person looks.

### 10.3 Which yes

Not the public-name yes. Families who gave it were promised "never a photo", so it cannot be read as a yes to one. Not the portrait's yes either: that is a yes to one exact picture.

A news photograph needs **its own question, in its own words**, as a standing setting, because nobody can ask twelve families about every picture:

> "Photographs of Rohan playing cricket may appear with his school's news on SCRBRD. Each time, you will be shown the picture before it appears, and you can stop it."

- **Two switches, never one:** for people signed in at his school; and for the public page. The second cannot be on without the first.
- **Every guardian linked to him**, and **his own agreement from twelve**, as the portrait design decided. One no from any of them wins.
- It ends on 31 December each year, and SCRBRD asks again by itself.
- A guardian's terms must first be at a version that no longer says "never a photo" (the portrait design's §3.2).
- **Shown before it appears.** Each guardian of each tagged boy, and the boy from twelve, gets a notice to them alone: "A picture with Rohan in it is due to appear on Thursday · See it". One tap stops that picture. Signed in, the wait is 48 hours. For the public page it is the portrait design's seven days, with the DSO's list (question P2).
- A standing yes to pictures not yet taken is weaker than a yes to one picture. Whether it is consent in law for a child is counsel's (C1).

### 10.4 The hard cases

**The team photograph.** Twelve boys, and one family's no refuses the picture.

- The school is told the one sentence and nothing more: "The 1st XI's team photograph can't be used. Not everyone in it has agreed to photographs."
- **No boy is left out of a photograph to make it pass.** A picture attached as a team photograph is checked against that match's team sheet: it must tag everyone on the sheet. A "team photograph" of eleven from a sheet of twelve is refused as incomplete. The checker's list asks it again in words.
- **Nobody works out which boy it was**, as far as software can help: one sentence for every cause; no count; the refused file cannot be re-tried; the boy's own no is told to nobody at the school; and the DSO can switch photographs off for a whole side or age group with no reason given, so a side with a child who must not be found never has a picture refused "because of" anyone.
- What software cannot stop: families talking. If eleven families say they agreed, the twelfth is known. That is said to Kameel plainly, and it is the strongest reason for the 48 hours in which a family stops a picture quietly, before anyone has seen it appear.
- At first most team photographs will be refused, because most sides will have a family that has not answered yet. That is the rule working. SCRBRD asks those families by itself; nobody at the school is given a list to chase.

**Boys of the other school.** We hold no yes from their families, and our staff may not look up their names to tag them. So: no boy of another school who can be recognised. The checker rejects it. If both schools are on SCRBRD, a later version could let each school's office tag its own boys; not now (question P4; counsel C4).

**Staff and adults.** Tagged like anyone, each with his own yes in his own Settings. An umpire and a scorer too. An adult under a safeguarding suspension is refused with the same one sentence.

**A boy who objects himself.** From twelve: "No pictures of me" on Me → Privacy. It wins over every guardian. Nobody at the school is told he did it. Under twelve, he tells a parent, a teacher or the office, and the office records it on his word.

**A yes withdrawn later.** The picture goes from every place it stood, signed in and public, on old posts too, at the next request. The post stays, whole in words, with its drawn cover back. There is no "picture removed" mark, so a post that lost its picture looks like one that never had one. The file is hidden at once and deleted after 30 days. A copy someone saved is beyond reach, and the question says so before the yes.

**A boy who turns 18.** His parents' yes for him ends on his birthday; only his own counts from then. SCRBRD asks him 30 days before, so pictures do not vanish for want of asking. This sits with the design of what re-dating a boy changes.

**A boy who leaves.** His yes ends. A picture with him in it goes. Because of this and the yearly end, **a picture lives sixty days with its post and is then deleted** (question P5). The feed is not an album.

**A child whose face must never appear.** The never-public mark and the DSO's photo hold refuse every picture he is tagged in, in the same words as any refusal. The greater danger is this child untagged: that is why a second person looks, why the DSO sees every picture due on the public page, and why the DSO can switch a side's photographs off.

### 10.5 Two readers, and where a picture never goes

| | Signed in | The public page |
|---|---|---|
| Who sees it | only readers the post's own policy admits (the side, the school) | anyone, and it can be copied for ever |
| The yes it needs | the first switch, from everyone tagged | both switches, from everyone tagged |
| Before it shows | 48 hours; the second checker | seven days; the second checker; the DSO's list; and the post's own approval for the home page (SCRBRD-142) |
| How it is served | by the API, under the post's policy, never cached, at an address that changes each day | the same, and never as a link preview, never indexed |

- **Only side and school posts** carry a picture. A league post reaches other schools, so it carries none.
- **Never on a live surface:** not the Board, the Match Centre while play is on, the ground display, the stream, or the first-screen News block, which stays words. A match's picture cannot show until that match is complete.
- **Tags are never shown.** They exist for the check. A caption is the author's words, and on the public page it may name a boy only as the public name rule already allows.
- **The file is cleaned.** The browser re-draws it, the server strips it again: no place, no time, no device, no owner.

### 10.6 The slice, and its walk

Opus, after the dates in §10.0, with a red-team of its migration before it ships. New: a table of post photographs (file hash, state, uploader, checker, the number declared), a table of tags, a table of photograph settings (who gave it, for whom, which switch, which wording, when it ends), one function that answers "may this picture be served to this surface today", and one route that serves it. `player.photo.review` is reused. Nothing in slices 1 to 6 changes.

The walk, at 390 from signing in: a media officer attaches a picture to a report, tags eleven, enters eleven, ticks the box, and reads "Waiting for a second person". The office checks it. A parent gets the notice, sees the picture, and stops it. The picture never appears. The media officer reads the one sentence and learns nothing more. Then: a team photograph one short of the sheet is refused as incomplete; a withdrawn yes takes a picture off an old post on the public page at the next request; and a boy under a mark, tagged, is refused in the same words as a boy whose family has not answered.

### 10.7 Questions on photographs

**For Kameel** (decided, 28 Dec 2026: all six as recommended):

| # | Question | Recommendation | If you say otherwise |
|---|---|---|---|
| **P1** | Does the 20 Nov timing stand for news photographs: after the pilot, after counsel, after the information officer re-signs? | **Yes.** The pilot gains little from pictures and carries all their risk | Built dark during the pilot, signed-in only, switched on by you. Still nothing public before counsel |
| **P2** | A standing yes with "shown before it appears, and you can stop it", 48 hours signed in and seven days public? | **Yes.** A yes per picture from twelve families would mean no pictures at all | A yes per picture: honest, and in practice only solo pictures ever pass |
| **P3** | A team photograph is refused whole on one no, and a team photograph must hold the whole sheet. Most will be refused at first. | **Yes.** Any other way points at the boy | There is no honest middle: covering a face, or leaving him out, is what the rule is there to prevent |
| **P4** | No recognisable boy of another school, for now? | **Yes** | Each school tags its own boys: a second design, and counsel first |
| **P5** | A picture lives sixty days with its post, then is deleted? | **Yes.** It ends the questions about leavers and old yeses | Kept to 31 December, when every yes ends anyway |
| **P6** | Signed-in first, the public page later with the portrait? | **Yes** | Both at once, and the public route waits for counsel regardless |

**For counsel** (marked; not Kameel's to answer alone):

- **C1.** Is a standing yes to photographs not yet taken consent for a child under sections 11 and 35, when each picture is shown first and can be stopped?
- **C2.** A recognisable person in the background who is not tagged: who answers for it, and is "a second person looked" enough?
- **C3.** The earlier promise, "never a photo, whatever anyone agrees": the portrait design's question 5, now for news photographs too.
- **C4.** Children of another school, whose families have no agreement with this school.
- **C5.** Special personal information in a face, and whether an action photograph can show health (a boy hurt on the field). Until answered: no picture of a boy who is hurt or being treated, on the checker's list.
- **C6.** CSA's Annexure C: does it ask a signed form from the child for a match photograph?
- **C7.** Keeping the hash of a refused picture so it cannot be re-tried: for how long?
