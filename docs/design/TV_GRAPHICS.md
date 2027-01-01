# What television's cricket graphics teach SCRBRD

**Status, 30 Dec 2026:** built in part. The pad asks the shot, the bat and the runs apart, and every scoreboard draws
the over and the state of the match one way (#592, commit 870c6be6, db/246); the last ball is put right on the pad
(#593, commit 432f2ea2); the cards, the innings break and the after-result screens are built (#594, commit f29502e0).
What §7 names as not built stays not built.

Kameel, 27 December 2026, with thirteen photographs of one Test on television: "I want you to understand some of the
different tv graphics that appear in cricket. How the ui works. Smart dynamic areas that change info. This is meant for
the betterment of scrbrd." Stills only: how a thing moves is guessed from two frames of it. No broadcaster's or
sponsor's look is copied; the ideas are. It stands on `SCRBRD-133_immersive_match_centre.md`, which built the big screen.

## 1 · Five layers, one home for each fact

| layer | what it is | when it shows |
|---|---|---|
| **The bar** | score and wickets largest, overs under it; the two batters side by side; the bowler, his figures and the over | always |
| **The whisper** | one line under the batters, one fact at a time | always there, sometimes empty |
| **The card** | a small table standing on the bar, at the left: one person, four to six figures | a person arrives, leaves, or begins an over |
| **The takeover** | the bar itself becomes one word | a wicket |
| **The page** | the whole batting card, then the whole bowling card | a natural pause |

- **Nothing in the bar moves.** The eye learns where the score is once. Only the whisper changes its subject.
- **The striker's box is filled, the other is an outline.** They keep their sides and the fill crosses over.
- **Size is importance.** Runs large and bold, balls faced small beside them. No labels: position and size say which is which.
- **The over is six places, not a list.** Empty rings are the balls to come, so how far the over has gone is seen, not read.
- **The takeover is short and gives the score back.** The bar returns with the wicket already counted.

## 2 · The whisper answers the ball just gone

It did not turn on a clock. In the photographs it read, in order:

| the match | the whisper |
|---|---|
| late in a fast bowler's over | the speed of each ball in it |
| the over ends | the run rate |
| a four | fours and sixes in the innings |
| a wicket, and a new batter in | the run rate |
| the next over begins | the new batter's record on this ground |
| a card is standing above | nothing: two things never talk at once |

## 3 · The card's three moments

1. **He is out:** how, runs and balls, then minutes, fours, sixes, strike rate. His box in the bar stays until the next batter is in.
2. **The next batter walks in:** his record.
3. **A bowler begins an over:** overs, maidens, runs, wickets, economy, this innings.

## 4 · The page

- **Batting:** all eleven in order. The two at the crease are filled rows with a mark, "not out"; those to come are there by
  name with nothing beside them, so the length of the tail is seen. Extras, overs and the total at the foot.
- **Bowling:** a row for each bowler, and under it the fall of wickets as **ten places**, the ones to come a dash.

## 5 · Beside what SCRBRD has

| the idea | today | gap |
|---|---|---|
| the bar never moves | the Board, on every surface | none |
| the striker lit | yes, and the other end dim | none |
| the takeover | the WICKET card in the Board's corner | none; ours never hides the total |
| the over as places | chips for the balls bowled | **no places for the balls to come** |
| the whisper | the insight line, built | **it turns every 8 seconds, whatever just happened** |
| out | the big screen's Fall of wicket panel | **no fours, sixes, strike rate or minutes; nothing on the phone** |
| a new batter | nothing, by design (133 §5.2) | **a card, of this match and nothing more in public** |
| a bowler begins an over | nothing | **his figures, for a few seconds** |
| the batting and bowling pages | in the Scorecard tab; not in the big screen's turn | **the full card at drinks and between innings** |
| the fall of wickets as ten places | a list | **ten places** |

## 6 · What we do not take

- **Ball speed.** Nothing at a school ground measures it, and we never show a figure nobody recorded.
- **A child's career on a public screen.** Television shows a professional's age and record. A boy's age is never shown, and
  his record only to whoever may read it signed in (`docs/policy/PUBLIC_DATA.md`). In public his card is this match alone,
  by the label his family agreed to.
- **Several cards at once,** or a card over the total.
- **Nothing on the pad moves for show.** The pad may take the six places and the filled striker; cards and takeovers are for whoever is watching.

## 7 · In what order

1. **The whisper that answers the ball,** and **six places for the over.** Small, and both on every surface that has the Board. One pure function chooses the line from what just happened; the 8-second turn is what it does when nothing has.
2. **The three cards:** out, in, and a new over, on the Match Centre and the big screen.
3. **The two pages** at drinks and between innings on the big screen, with the ten places.

An eight-ball or shortened over, a run-out of the other batter, retiring, and a super over are each designed before step 1 is
built. Wides and no-balls are answered in section 8.

**Built 27 December 2026** (after the six decisions of section 10; no migration, no new server route):

| | what | where |
|---|---|---|
| the wicket | the score at once; the batter out greyed in the place he had for that ball, the other not moving though the ends change; the next name in that place | `walkingOff()` in `scorer/boardData.js`; Board, the pad's board, the big screen |
| the smart line | what is about to matter first, then the ball just bowled (fours and sixes; "Six, then out next ball"; how he was out), then the 8-second turns. It goes back to its first line when a ball changes it, and is silent under a card | `boardInsights()` in `scorer/signals.js`, `useTurn()` in `ui/board.jsx` |
| one home for a fact | under a Board the line no longer repeats the last-wicket row or "At this rate" | `beside` |
| three cards, one layout | a batter out (how; runs, balls, fours, sixes, strike rate), a new batter (his place in the order), a new bowler (overs, maidens, runs, wickets, economy once he has bowled). Read from the fold being drawn; never on the pad; the stripe neutral | `personOf()` in `lib/moments.js`, `MomentMark` |
| the bowlers | one table in the order they came on, the one bowling now lit | `bowlingPanel()`, big screen |
| the innings break | pages a dwell each: opening, middle and last overs above the top scorers; how the wickets fell, in ten places; the summary | `builtRows()`, `fellRows()`, `holdPages()` in `display/data.js` |
| the match summary | both innings, four batters beside four bowlers, one line; at the break and after the result | `summaryPanel()` |
| the side's runs by area | one wheel a side after the result, from the public page's own `/shots` read; signed in, the same sum over the fold | `areasPanel()`, `sideSectors()` |

Not built, and why:
- **Batters keeping their sides.** The board still puts the striker first, so the pair swap on every change of strike as before. While a batter is greyed nobody moves; after the over's last ball the next name can come in the other place. Keeping sides for good is a change to every board.
- **Minutes at the crease:** the fold keeps no time a batter came in. **A new batter's record signed in:** it needs a read the Match Centre does not make.
- **OFF SIDE and LEG SIDE on the side's wheel:** the public sectors are the field as it was drawn for whoever faced, so a side of both hands has no one off side.
- **A retirement** empties its place and says nothing (SCRBRD-133 D8). **Timed out:** nobody was in the place to grey. **A super over** has no card of its own yet.
- "Openers", the partnerships page at the break, the bowler's card in two steps with his end, and the full batting card in the big screen's turn.
- A school's colour on the stripe waits for a school to approve one: no screen or table for colours exists.

**Where a person's card stands.** On the Match Centre, in the Board's corner. On the big screen, in the panel under the Board and as large as it allows, so it never covers the
overs, the rates or the batters; at a wicket his card comes first and the fall of the wicket follows it for its own eight seconds. Never both at once.

## 8 · A second match, by another broadcaster

Kameel, 27 December 2026, with eight photographs of a different Test, "to collect the knowledge and understanding of how
information that's displayed on the screen works dynamically depending on what is happening in the game". Several are of the
same over, so what changed between two balls can be read and not guessed.

**The same in both, so it is cricket's grammar and not one channel's taste:** the bar that never moves; runs large with balls
small beside them; the batters side by side and the bowler at the right; one line under the batters with one fact on it; rings
for the over with the balls to come left empty; the whole batting card at a pause.

**What this one adds**

| the match | what the screen did |
|---|---|
| a wide that ran to the boundary | **a seventh ring appeared**, and the wide's own ring reads 4 over WD. The total, the deficit, the run rate and the bowler's figures all moved; the overs and the batter's figures did not |
| the over ends | the rings give way to **"Last over 7 runs"** in the same place, the bowler's name dims, and the mark is already with the batter who faces next |
| the next over begins | the new bowler's name at full strength, his figures, and six empty rings |
| a wicket, then the balls after it | the line reads the last wicket in the scorecard's words (who, runs, balls, how out), then goes back to the run rate |
| a quiet morning | the line says the day and the session |
| at every moment | **how far behind they are, beside the total.** It is a figure of its own, never one of the line's turns |

**The batting card:** the two at the crease are gold rows and everybody else's are white; how he was out is in two columns, the
catcher and the bowler; names still to come stand with nothing beside them; overs, extras and the total at the foot.

**What it changes for us**

- **The over is as many places as the over will have.** Six to begin with; a wide or a no-ball adds one, and says what it was and
  what it cost. This settles the open question in section 7.
- **One place, two jobs:** the rings during the over, the over's total between overs. Nothing new is added to the screen.
- **The state of the match is always beside the total:** behind or ahead by, and in a chase, runs needed from balls left. The
  smart line is then free for what has just happened.
- **After a wicket the line says how he was out** before it says anything else, so whoever looked away for a minute has it.

## 9 · One language: the scoreboard, the pad, the Match Centre, the big screen

Built 27 December 2026: the over and the state of the match, on the board, the pad and the big screen (`Over` in `ui/board.jsx`,
`overOnBoard()` in `scorer/boardData.js`; the test is `apps/web/test/one-over.test.mjs`). The public page's log carries no word of
how the bat met the ball, so there a 0 is still a dot.

Kameel, 27 December 2026: "Whilst we're considering this for TV graphics, we must also consider how this affects the scoreboard
in general, as well as the scoring tools. We need to have consistency within the entire environment of design, UI, and UX."

So nothing in this document is built for one screen. It is a rule for the score, and every screen that shows the score keeps it.

**What is one already:** the figures (`scorer/boardData.js`, one fold for all), the ball colours (`T.chip`, on the board and the
wagon wheel, with the two colour-vision palettes), the striker's mark, "Need 42 off 30".

**What is not**

- **The score is drawn three times:** `Board` (ui/board.jsx, seven screens), the pad's `PadScore` (scorer/pad.jsx) and the big
  screen's own (display/). They agree because three hands kept them so.
- **The over is a list on all three,** and its row is empty between overs.
- **The pad's keys are all one colour,** though the ball they make has one.
- **"Need" is the quietest line on the board,** and shares it with the rates.

**The rules**

| | everywhere |
|---|---|
| **A ball** | one colour and one shape: the 4 key, the 4 in the over, the 4 on the wagon wheel. Runs and wickets are round, extras square; a ball he hit for no run is a ring with 0, a ball missed, left or not said a ring with a dot. The figure or word is always there, so colour is never alone |
| **The over** | one drawing, `Over`, at three sizes: places for the balls to come, one more for a wide or a no-ball, "Last over 7 runs" between overs |
| **The striker** | lit, with his mark; the other end dim |
| **Runs and balls** | runs large, balls small beside them, in that order |
| **The state of the match** | behind, ahead or needed, beside the total, at full strength; the rates are the quiet line |
| **A place on the field** | one name for one place, on the pad, the wheel and the commentary (`field.js`) |
| **A dismissal** | the scorecard's words, wherever it is said |
| **Movement** | for whoever is watching. On the pad a thing changes in place, at once, and nothing covers or moves a key |

**What differs, and why:** size, for the distance it is read from, and how much is said. The scorer needs the next ball; the
spectator the story; the pavilion the total from thirty metres. None of the three needs a different word or colour for the same thing.

**How it stays so:** a test draws one innings on all three and compares the over, the need line, the striker and each ball's
colour. A screen that wants to differ changes the rule here first.

**What it changes in section 7:** step 1 is the shared drawing of the over and the state of the match beside the total, on every
screen in one release, together with the pad's colours. The smart line, the cards and the pages then stand on it.

## 10 · More of the second match, filmed, and Kameel's six decisions

Twenty photographs and seven short films, 27 December 2026.

**The match summary**, a new page: both innings on one screen, one under the other. For each: the side, which innings and its total; then the four best batters beside the four best bowlers. One line at the foot says the state of the match ("trail by 15 runs").
- Batters by runs; a star for not out; balls small beside. Bowlers by wickets, then by fewest runs; overs small beside.
- Four and four, whatever happened: it is the story, not the scorecard, and it is read in five seconds.
- When: a break in play (the end of an over at which something paused), beside the full batting card.

**A maiden** read "Last over 0 runs". Cricket's own word is shorter: ours says "Maiden".

**The bar was out of step with itself for a moment:** the overs already said 53 and the batter had his sixth ball, while the bowler still read 0.5 with a ring empty. Ours draws from one fold at once, so every figure moves together. Keep it so: no part of the board is ever updated on its own.

**Five dots in that over look the same,** though some were surely hit. Ours tells the two apart (0 and dot).

**A wicket, the ball before it and the ball itself** (two photographs, one ball apart: 53.3 and 53.4)
| | before | after |
|---|---|---|
| total, overs, bowler | 233-7, 53.3, 2-61 | 233-8, 53.4, 3-61, together |
| the over | dot, 1, dot, three empty | the next ring becomes W |
| the batter who is out | in his box, on strike | **still in his box, greyed, with his final figures (25 off 32) and the mark**; nothing closes up, nobody else moves |
| the line | **the stand: 49 from 58 balls**, one short of fifty | the run rate |
| behind by | 14 | 14 |
- The line had chosen the stand because it was about to matter. So the smart line looks forward as well as back: a stand or a batter within a few of fifty or a hundred comes first.
- Ours: scorer/boardData.js draws only who is in, so the box empties at the wicket and the board changes shape until the next batter is named. Keep him, greyed, until then (Board, PadScore, big screen). To check on the build that is running, then a small slice of the cards lane.
- A plain gold tab stood above the bowler's name in the first of the two, on its way in or out. What it carries is not known.

**Six more pages** (27 Dec, about 15:20)
| page | what is on it | for us |
|---|---|---|
| **Fall of wickets** | one row a wicket: which wicket, who, his runs, day and time, the score then. Overs, extras, total at the foot | the over it fell in, not the time of day; the big screen's panel lists only the last |
| **The bowlers, small** | every bowler in the order he came on, wickets-runs, overs; **the one bowling now in gold**. It stands on the bar, and the bar gives up everything but the total while it is there | at the start of an over |
| **One batter's field chart** | his scoring shots this innings: 1s white, 2s and 3s yellow, 4s blue; OFF-SIDE and LEG-SIDE written on the grass; his name and the key at the foot | **television leaves out every ball he hit for no run.** Ours keeps them (Kameel, 27 Dec), and that is what a coach needs. CORRECTED: one pupil's chart is never public (PUBLIC_DATA.md: the whole side's areas only). In public, the SIDE's; a pupil's own, with a switch "Scoring shots / Every ball he hit", only for those who may already read it signed in |
| **A new batter's record** | photograph, age, hand, matches, runs, 50s and 100s, average, best | never in public for a child (section 6): his name as his family agreed, and this match alone |
| **Session by session** | overs, runs, wickets and rate for each session, side by side | the parts of a limited-overs innings: opening, middle, last overs. The figures are already worked out (packages/scoring phases.mjs). BUILT 2027-01-01: a limited-overs innings in its parts, and an innings over more than one session by the time on every ball (packages/scoring sessions.mjs) |
| **The batting card after a wicket** | one gold row, not two: only the man still in | as section 8 |
- One gold means "now" on every page: the two in, the one bowling. Ours needs the same one mark: the striker's lime.
- When a card stands up, the bar steps back. Two things never ask to be read at once.

**Kameel's own review of both broadcasters** (his document "Fox vs SuperSport: broadcast graphics review for SCRBRD", 27 Dec). It worked from video as well, so it settles what stills could not:
- Ball speed: a gold tab above the bowler (that is the plain gold tab in the photograph). Not for us.
- A wicket: the score changes first, then he greys in his place, the bowler gains it and the W fills, all within about five seconds. No hold on our board.
- The line loads early: at 43 his record at the ground, at 49 the fifties. Ours already writes "needs 4 for fifty": show it as soon as it is true.
- At the change of innings the sides swap ends: the batting side is always at the left.
- New from him: one table for the bowlers on the ground display (ours splits them); the innings break shows how it was built (opening, middle, last overs) and how it fell (ten places); OFF SIDE and LEG SIDE written on the field; one stripe for the school's approved colour, on the cards only; sponsors in their own corner, never on a card with a pupil's name.
- Six decisions are his to sign off, in the document. All six recommendations agree with this note.
- To add to his: seven places when there is a wide; "Last over 7 runs" and "Maiden" between overs; 0 apart from a dot; what is needed beside the total.
- **SIGNED OFF, Kameel, 27 Dec, about 15:35 SAST: "Yes" to all six as recommended:** (1) a new batter gets a card, with this match's facts only in public; (2) one layout for the three cards: name, one line of context, up to five rows; (3) the innings break gains a table by phase above the top scorers, limited-overs matches first; (4) a school's colour is one stripe on cards, once the school approves it, neutral until then; (5) the board changes at once on a wicket, no hold; (6) the ground display gains the full list of wickets at the innings break, by over, and the whole side's runs by area, never one pupil's. Decision 1 replaces SCRBRD-133 section 5.2, which said no card for a new batter: amend it there too.

**A wicket from start to finish, timed** (two short films of the second match, 27 Dec, read at five frames a second)
| step | what the screen did | how long |
|---|---|---|
| 1 | the word REVIEW wipes across and clears | 0.8 s |
| 2 | the ground's own screen: "Decision pending", then "OUT", then his whole innings with a small field chart | the word alone first, the figures about 2 s later |
| 3 | the bar shows the total and nothing else, while the crowd and the man walking off are watched | until the card |
| 4 | the card slides out of the bar's edge: name, 75 (85), c and b, minutes 117 | in 0.8 s, up 6.3 s, gone in 0.3 s |
| 5 | the full bar comes back at once: **he is still in his box, greyed, 75 (85), with the mark**; the over reads 6, W, four to come | about 0.3 s to build |
| 6 | **the next man's name replaces his in the same box**: 0 (0), the mark stays; the other batter never moves | about 2 s after the bar is back; the change itself 0.3 s |
- "Trail by" had become "Lead by 20" in the same place.
- For us (slice "the wicket"): the score at once; his card about six seconds on the Match Centre and the big screen, never on the pad; then greyed in his place until the scorer names the next batter, however long that takes; then the new name in the same place. Our movements 0.2 to 0.3 s, none with reduced motion. The crowd's screen: OUT first, his figures second.

**One ball counted, and a duel** (a third film, 27 Dec)
- **One ball, two moments:** the overs went to 59.5 about a second before the batter's balls (2 to 3), the bowler's overs (12.4 to 12.5) and the ring. Two people or two feeds. Ours moves at once; a test holds it so.
- The gold tab read "Speed 150.7 kph", and the line listed every ball's speed this over with (w) beside the one that took the wicket. The IDEA without a speed gun: the line can tell the over's story, "6, W, dot, dot".
- **"(Batter) v (Bowler), wicket over":** two balls drawn one on the other, blue for the six, red for the wicket next ball. It is a story of two people in two balls. We have no cameras, but we have the balls: the smart line may say "Six, then out next ball". A batter against a bowler over the innings is already worked out for staff (the matchups read): it stays with staff and the two boys, signed in.
- Between live play and a replay a full-screen wipe (the side's slogan) covers the cut in under a second, and the bar leaves during the replay. We show no replays, so nothing to take.

**The end of an innings, in order** (four films and a photograph, 27 Dec)
1. The last wicket: the bar says 267 with no wickets beside it (all out needs none), the last man greyed in his place, everything else as it was. Then the replays.
2. **The batting card**: the one not out in gold, about ten seconds.
3. **The partnerships** (new to us): a row for each stand. One batter's runs at the left, the other's at the right, the stand in gold between them with its balls; a grey bar behind as wide as the stand. The big ones are seen before a figure is read.
4. **The bowling card**: overs, maidens, runs, wickets (heavy), economy; under it the fall of wickets in ten places.
5. **The match summary**, now "(Side) lead by 20 runs".
- For our innings break: the innings in parts, the wickets, and the stands, in that order; then the summary. The stands are already in the fold.

**The start of an innings, in order** (two films, 27 Dec)
1. **"Openers"**: both batters side by side, the side's crest between them, a name under each.
2. Each opener's card in turn, about fourteen seconds: his record.
3. **The new bowler's card, in two steps in one place**: first who he is (right arm medium fast) and **the end he bowls from**; after about three seconds the same card turns to his figures, about five more. This is the card Kameel's own review still had to catch.
- For us: "Openers" on the Match Centre and the big screen while the first over is waited for: two names as their families agreed, the side, "Need 142 to win" in a chase. No photograph, age or record. The bowler: opening the bowling, from which end where the scorer or the ground has named the ends (not asked for otherwise); once he has bowled, his figures today.
- One card, two steps in one place, is better than two cards: use it for the bowler starting a new spell (who, then his figures today).
