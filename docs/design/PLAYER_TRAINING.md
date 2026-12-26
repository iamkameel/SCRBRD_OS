# Player training: one thing to work on, from his own matches

**Status:** decided by Kameel, 25 Dec 2026. Nothing built. The first slice comes after match 1.

**Kameel's seven calls (25 Dec 2026, on the board).**

1. A suggestion never reaches a boy without his coach's yes. One nobody answers lapses after 14 days, and the director sees a count.
2. A coach may write his own words on the card, up to 200 characters.
3. **A parent may pay for her own child as well** as a school, a club, a sponsor or a parents' body for a whole school. *Not as recommended below; §5.4 says how it is built.*
4. Free and paid as in §5.1 and §5.2. Nothing is paid for in the pilot.
5. **AI later, to help a coach word a card, with no name in it.** *The first version has none; §6 says what the later form may be.*
6. Eight new sentences in the parents' terms, on as part of the school's coaching, with a switch for each child.
7. One false alarm in fifty for each rule to begin with, run silently first, tightened if coaches turn down more than a third.

**Asked for:** Kameel, 25 Dec: "A training module for players based on their performances. How we can help them improve. And some of this might be put behind a paywall."
**Read for this:** `GA-I26a_assessment_history.md`, `GA-I27_coach_cards.md`, `SCRBRD-110_workload.md`, `READERS_child_data.md` (H, H2), `NOTIFICATIONS.md` (D21), `BRAND_PLACEMENTS.md` (§0), `EXPERIENCE_PASS.md` (§2.8, §3.4), `packages/scoring/src/events.mjs` and `placement.mjs`, `db/07`, `db/08` (training, skills, drill), `db/60`, `db/105`. Names are the seed's invented ones.

---

## The one page

**What it is.** After a match, a boy opens his Home and sees one card: one thing to work on, the figures of his own it stands on, a drill his coach chose, and a date to look again. A few matches later the card says whether the figure moved. That is the whole idea. Everything else here grows from it.

**Five rules hold it up.**

1. **A coach says yes first.** The app may suggest. Only a coach's yes puts anything in front of a child. No coach, no card.
2. **Only what the ball log can honestly carry.** The log knows runs, extras, how he was out, the shot and where it went. It does not know where a ball pitched, how fast it was, or who dropped a catch. So the app never says anything about line, length, pace or fielding mistakes. A coach can; the app cannot.
3. **Himself against himself.** No rank, no side average, no other boy on the card. Ever.
4. **Safety wins.** An injured boy, or one whose bowling load is high, sees "Rest comes first" and no drill.
5. **His parents see what he sees.** Same card, same words. That openness is also the safeguard on what an adult writes to a child.

**A bad day is not a pattern.** The app speaks only when the evidence comes from at least three matches. Even then, about one look in nine will point at something that is only luck. I say so plainly below, and it is the reason the coach decides and the words stay soft: "worth a look", never "weakness".

**Paying.** A school, a club or a sponsor may pay for a whole school, and a parent may pay for her own child (Kameel). No boy sees a locked door, a price or an "ask your parent", and what his coach does for him never depends on it. His record, his safety and whatever his coach gives him are free for good.

**AI.** None at run time in the first version. The figures come from the score. The sentences are written by people. No child's data goes to a model.

**First slice.** After match 1: a coach picks one thing and a drill for a boy; the boy and his parents see it; he can tap "Did it". One new table, one card. It touches nothing in scoring, the pad, the Match Centre or the public pages.

**Seven questions for you** are at the end, each with what I would do.

---

## 1 · What it can honestly say

### 1.1 What a ball records

| Capture level | What each ball carries | What it never carries |
|---|---|---|
| **Basic Scoring** (`quick`) | runs, the extra's kind, the kind of no-ball where asked, the wicket and how, who caught or ran him out, striker, bowler, over | shot, area |
| **Standard** | all of that, plus the shot and a sector of the field (one of twelve) | an exact point |
| **Full** | all of that, plus an exact point, the contact (middle, outside edge, inside edge, top edge, beaten, body), the path (ground, aerial, controlled aerial, miscued), and over or around the wicket | — |

At every level the log holds **no line, no length, no pace, no dropped catch, no misfield, no stop**. "Line and length" exists only as a skill a coach rates by eye (`rubric.mjs`). Assumption for the builder to confirm: contact and path are asked at full only.

### 1.2 The findings, and what each needs

A finding is a fixed rule over his own balls. It has a code, a floor of evidence and a sentence. The list is closed; a new one is a design change.

**Basic Scoring and up**

| Code | For | It says (the boy's words) | Floor before it may be said |
|---|---|---|---|
| `bowl_wides` | bowling | "Wides: 12 in your last 10 overs." | 60 balls bowled, over 3 matches |
| `bowl_noballs` | bowling | "No-balls: 6 in your last 10 overs, 5 of them front foot." | 60 balls, 3 matches |
| `bowl_first_over` | bowling | "Your first over of a spell has cost 31 of your 58 runs." | 6 spells, 3 matches |
| `bat_how_out` | batting | "Bowled or LBW 6 of the last 8 times you were out." | 8 dismissals |
| `bat_early` | batting | "Out inside your first 10 balls in 5 of your last 7 innings." | 7 innings |
| `bat_dots` | batting | "Dot balls: 41 of your last 60." | 60 balls faced, 3 matches |
| `bat_runouts` | batting | "A run-out, yours or your partner's, in 4 of your last 8 innings." | 8 innings |
| `keep_byes` | keeping | "Byes while you kept: 14 in the last 40 overs." | 240 balls kept, 4 matches |

**Standard adds**

| Code | It says | Floor |
|---|---|---|
| `bat_shot_out` | "Out playing the pull 4 of the last 6 times." | 6 dismissals with a shot recorded |
| `bat_one_side` | "47 of your last 52 runs came on the leg side." | 60 balls with a sector, 3 matches |
| `bowl_runs_side` | "Batters scored 38 of 50 runs off you on the leg side." | 60 balls with a sector, 3 matches |

`bowl_runs_side` is where the ball **went**, not where it pitched. The sentence must never become "you bowl down leg". The coach may draw that; the app may not.

**Full adds**

| Code | It says | Floor |
|---|---|---|
| `bat_edges_off` | "Outside edges: 9 in your last 60 balls." | 60 balls with contact |
| `bat_in_air` | "In the air and not controlled: 11 of your last 40 scoring shots." | 40 shots with a path |
| `bowl_beat` (a strength) | "You beat the bat 14 times in your last 10 overs." | 60 balls with contact |

**Fielding.** The log names the fielder for a catch, a stumping and a run-out, and nothing else. So the app can only ever say good things about fielding ("3 catches this term"), and it must not turn "no catches" into a finding: no catches mostly means no chances. A fielding or keeping work-on comes from the coach, in his words.

**A strength on every card.** Each card carries one "Going well" line, held to the same floors. A boy should not open his app to a list of faults.

### 1.3 What is never said

- Anything about line, length, pace, swing, footwork, grip or technique. The log cannot see them.
- Any fielding or keeping mistake.
- Anything about another boy, the side's average, an age group's average, a rank, a percentile or a "level".
- A verdict word: weak, poor, worse, declining, struggling, problem. And no colour that scores.
- A cause. "Out bowled 6 of 8" is a fact. "You play across the line" is a coach's judgement.
- A prediction, a "potential", or anything about selection.
- Anything about his body, weight, height, tiredness or mood.
- Anything from one match alone as if it were a habit.
- Anything from a scorebook import or a match with no ball-by-ball log, beyond how he was out.

### 1.4 A bad day is not a pattern: the gate, and its false-alarm rate

A finding is offered to the coach only when all four hold:

1. **The floor** in the table is met.
2. **Spread.** The evidence comes from at least three matches, and no one match supplies more than half of it.
3. **It is unusual.** The count is higher than chance would give, tested against **his own earlier window** where he has one (the 60 balls before these 60). Where he has none, against a quiet baseline for his age band taken from the school's pooled figures. That baseline decides whether the app speaks. It is never shown, and never named in the sentence.
4. **One at a time.** Of everything that passes, only the strongest is offered. A boy has one live thing.

**The rate, plainly.** Each rule's threshold is set so that a boy with nothing unusual trips it about **1 time in 50**. Two worked examples (the baselines are illustrative until the pilot's data sets them):

- Wides. If one ball in ten is usually a wide, 60 balls give 6. The threshold is 12 or more: chance alone does that under 1 time in 50.
- How out. If about a third of dismissals are bowled or LBW, "6 of the last 8" happens by chance about 1 time in 40.

With six rules running for a boy (few boys bat, bowl and keep), the chance that **some** rule fires on luck alone is about **1 look in 9**. Over a twelve-match season, most boys would be pointed at something that is not there about once. Two honest caveats make it worse than the sum says: balls in one spell are not independent (a wet ball gives five wides in an over), and eight dismissals take most of a season.

**So three things follow.** The coach's yes is not a courtesy; it is the filter. The words stay at "worth a look". And the thresholds are **measured before any child sees them**: a silent run over the stored logs counts how often each rule would have fired, per side, with no names in the output. Kameel sees the counts. Then, in use, if coaches say "no" to more than a third of suggestions, the gate tightens to 1 in 100 (about 1 look in 17 across six rules, at the price of missing real things).

**The same honesty on the way back.** A rule fires when a boy has had a rough run, and rough runs mostly end by themselves. So the look-again will show "better" more often than any drill earns. The card therefore says **"It changed"**, never "the drill worked".

---

## 2 · The loop

### 2.1 Six steps

| Step | Who | What happens | Stored |
|---|---|---|---|
| **Finding** | the app, or the coach | The app offers the coach one suggestion with its working shown (which balls, which matches, as of which score). Or the coach starts one himself with no suggestion. | nothing yet; a suggestion is derived on read |
| **The coach's yes** | coach of his current side | **Yes**, **edit** the sentence (200 characters, his words), **swap** the finding for another that passed or for his own, or **no**. He picks a drill from the library, or "no drill, just watch it". | one row, with a pointer to the evidence |
| **The card** | boy, parents | Home shows it: the thing, his figures, the drill with its how-to, "We'll look again after 3 more matches." | — |
| **Doing it** | boy | One tap: "Did it today." A bowling drill also asks the deliveries band (under 12, 12–24, 24–36, 36+), which goes to his load record as his own entry. | one row per tap |
| **The look again** | the app | After three more matches **and** the floor met again, the same count is read over the new window. | derived |
| **The answer** | boy, parents, coach | One of three sentences (below). The coach closes it, keeps it going, or sets the next. | the close |

**The three answers.**

- **It changed.** "Wides: 12 in 10 overs before, 5 in the 10 since. That's moved." Said only when the new count is lower than luck alone would explain.
- **Not yet.** "Wides: 12 before, 11 since. These things take time. Your coach will have a look with you."
- **Too early to tell.** "Only 4 overs since. Not enough cricket yet to say."

Never "worse", even when the count rose. A rise goes to the coach as a plain figure; the boy reads "Not yet."

**What "Did it" is and is not.** A count and the dates, shown plainly: "5 times since 3 March." No streak, no flame, no calendar with empty days, no "you missed yesterday". The app never reminds him to practise.

### 2.2 When things are not tidy

| Case | What happens |
|---|---|
| **No coach on his side** | No suggestion is made and nothing appears. He still has the library, his own practice log and his goals (§3). |
| **A coach who never answers** | The suggestion waits 14 days, then lapses. The boy never knew it existed. The director of sport sees one count per side ("9 suggestions unanswered, Under 14 A"), never per boy. The app does not go round the coach. |
| **A boy in two sides** | One live thing per boy per school, not per side. His balls from both sides count together. The suggestion goes to the coach of his current side; the other side's coach reads the live card and cannot start a second. At two schools, or a school and a club, each keeps its own, apart, labelled by where. |
| **Injured, returning, or load high** | If he has an open injury, a return-to-play in progress, a load word above normal, or an over-limit breach in the window, the card shows no drill: "Rest comes first. Your one thing will wait." The look-again clock stops. The coach sees "paused" and already knows why at his own tier; nothing about health is written into the training row. A bowling drill is never offered to a boy the age directive says has bowled enough this week. |
| **A corrected score** | The card stands on a pointer (rule, window, the match's head, as-of), as coach cards do. When a correction moves the figures: a suggestion not yet answered simply recomputes or vanishes. A live card that no longer passes its gate is **taken off the boy's Home at once**, with: "Saturday's score was corrected, and this no longer shows in your figures. Your coach has taken it off." The coach is told and may set his own thing in its place. Both versions stay in the record. Any notice sent is taken back the same way other corrected notices are. |
| **He leaves the side or school** | The card closes without an answer. §4.4 says what is kept. |
| **A parent switches it off** | The card and suggestions stop for that boy. His coach can still coach him. |

### 2.3 Where it is stored

One new table, `work_on`: the boy, the school, the discipline, the finding code (or none for a coach's own), the sentence as approved, the drill, the evidence pointer, who said yes and when, the look-again rule, and append-only close or withdraw fields. A second small table, `practice_log`, holds his taps. Suggestions and answers are derived on read and stored nowhere.

Its readers are exactly those of a development target today: the boy, his linked parents, the coach and assistant of his current side, the director of sport. That match is deliberate, and it is why this could instead be two more columns on `development_target`. I recommend a separate table, because a target means "reach this rating" and the reads built on that meaning are already proven. This is the lead's call. GA-I26a declined a per-boy drill table because the side's plan and the register already say who did what at training. This is different ground: practice he does alone, which no register sees.

---

## 3 · The module around it

Ranked by how much it helps a boy for how little building.

| # | Piece | What the boy gets | Building | Notes |
|---|---|---|---|---|
| 1 | **One thing, set by his coach** | A clear, small aim after a match | small | Slice 1. No data rules needed. |
| 2 | **Drill how-tos** | Each drill opens to 3–5 short steps, what he needs, alone or with a partner, safe at home or not | small | The `drill` table exists with a 500-character description. Add steps and three flags. Words and simple line drawings only. No video or photo of any child. |
| 3 | **Practice he logs** | "Did it", and "I practised" for anything else: a discipline and a length of time from a short list | small | No free text from a child. Bowling asks the band and feeds his load. |
| 4 | **Suggestions from his matches** | The coach's one thing arrives with evidence | medium | Needs the silent run first, and matches in the bank. |
| 5 | **The look again** | "It changed" / "Not yet" | small once 4 exists | |
| 6 | **His week** | One list: the side's sessions and their drills (already stored), his one thing, his match | small | A read over what exists. No new plan to keep in step. |
| 7 | **What I've worked on** | A plain list across seasons on his Passport: each thing, its dates, how it ended | small | Derived. No chart that scores. |
| 8 | **A goal he sets** | One goal at a time, chosen from a list with a number ("Bat 30 balls in an innings", "No wides in a spell") | small | A list, not free text. His coach and parents read it. No goal about selection, body or beating a team-mate. |
| 9 | **The coach's squad view** | Indirect: a coach who can see "6 of 14 are working on wides" runs a better Tuesday | medium | Themes and who has a live thing. Never boys ordered by progress. |
| 10 | **Off-season plan** | Four to eight weeks from a template the coach picks, with rest weeks drawn in | medium | Bowling weeks must stand on SCRBRD-110's preseason ramp, which is not built. |
| 11 | **Bowling and fitness work by age** | Safe amounts, said simply | large | Only inside SCRBRD-110: the age directive is the ceiling, nets are a band, any test of his body needs the separate health consent. Fitness here means movement and skill, never weights, weight or body shape. |

### What not to build

- Video upload or analysis of children.
- A chat between a coach and a boy, or between a boy and an AI.
- Leaderboards, streaks, badges, points, levels, or "most improved".
- Any side-by-side of two boys' training or progress.
- A "talent" or "potential" score.
- Speed readings as a game.
- A marketplace of private coaches. It puts unknown adults near children.
- Anything sold inside the boy's app.
- Push reminders to practise.
- Free-text boxes for children.
- A second training plan beside the side's plan.

---

## 4 · Children first

### 4.1 Who reads what

| Reader | His card, drill, look-again | His practice log and goal | The suggestion before a yes | The coach's private notes |
|---|---|---|---|---|
| The boy | yes | yes | never | never (unless shared, as today) |
| His linked parents | the same as he sees | the same | never | never (unless shared) |
| Coach, assistant coach (current side) | yes | yes | coach only | as today |
| Director of sport | yes | yes | counts per side | as today |
| Principal | yes | yes | counts per side | as today |
| Team manager, office, analyst, scorer | no | no | no | no |
| A team-mate, a pupil captain | no | no | no | no |
| Another school, the public, a sponsor | never | never | never | never |
| Safeguarding Officer | on request, logged (§4.5) | on request | no | no |

Nothing here is exported, shared as a card, posted to the side or drawn on a public page. It joins no comparison and no analyst workspace.

### 4.2 No nagging

- One notice when a new card arrives, and one when the look-again answers. Nothing else.
- The lock screen says "Something new from your coach." No finding, no name.
- The fixed quiet hours for pupils hold: nothing pushed between 21:00 and 06:00.
- Not opening the app has no consequence and is shown to nobody. A coach sees "Did it" taps, not "has not looked".
- Home shows the card calmly. No red dot that stays until he acts.

### 4.3 Nothing about his body

No weight, height, body shape, diet, sleep or mood is asked, stored or inferred by this module. Tiredness and soreness belong to the workload design's check-in, under its own health consent, and are read by this module only as a yes-or-no "rest comes first".

### 4.4 How long, and what goes when he leaves

- `work_on` and `practice_log` follow the rule already decided for ratings and targets: kept by the school for **2 years after he leaves, then deleted**.
- On leaving, he and his parents may take a plain copy of "What I've worked on" through an access request. His record is his.
- A new school starts clean. Nothing follows him unless his family brings it.
- At eighteen and at the end of a parent's link, the existing rules apply unchanged.
- If a paid plan ends (§5), nothing is deleted and nothing he had goes dark.

### 4.5 The Safeguarding Officer

This is a one-way line from an adult to a child, so it needs watching without being read by default. Three protections: every word a coach writes to a boy is also read by his parents, and may be read by the director and the principal (Kameel, 24 Dec: anybody senior to a coach may read what he writes); there is no reply box; and the edit is 200 characters on a card about cricket. The Safeguarding Officer does not browse cards. On a concern, the Officer may read what a named coach has written to a named child, and the reading is logged. A boy's "something doesn't feel right" stays where the workload design put it, one tap away on the same Home.

### 4.6 Consent, and the sentences the terms would need

Using match figures to coach a boy is the school's ordinary coaching. What is new is that software points at a pattern in a child's figures, and that a child records his own practice. That deserves saying to a parent in plain words, in the next version of the guardian's terms, with a switch per child. Draft sentences:

1. "After matches, the app may notice a pattern in your child's own match figures and show it to his coach. Only if the coach agrees does your child see it."
2. "No computer decides anything about your child. A coach always does."
3. "Your child is compared only with himself. He is never ranked against other children."
4. "You see everything your child sees here, word for word."
5. "Your child can note the practice he does. We do not remind him or keep count of days he misses."
6. "We ask nothing about his body or weight. If he is injured or has bowled a lot, the app tells him to rest."
7. "The school keeps this for two years after he leaves, then deletes it. You can ask for a copy or switch it off at any time."
8. "Nothing is advertised or sold to your child. If the school pays for extras, every child at the school gets them."

Each must be made true by a proof before the terms carry it.

---

## 5 · What may be paid for, and what never may

### 5.1 Free for good

- Everything about safety: load limits, rest, injury, safeguarding.
- His own record: scores, Passport, corrections, "What I've worked on", and a copy when he leaves.
- Whatever his coach gives him: the one thing, the drill, the look-again on a coach's own thing.
- His practice log and his goal.
- The school's own drills, and a starter library.
- His parents seeing what he sees.

### 5.2 What could be paid for

The parts that cost the most to make and that a school can do without: suggestions from the ball log (#4), the coach's squad view (#9), off-season plans (#10), and a larger curated drill library.

### 5.3 Three models

| | A · The school pays | B · A parent pays for her child | C · A sponsor or fund pays for a school |
|---|---|---|---|
| Who is equal | every boy in the school | boys in one side are not | every boy in the school |
| What the boy sees | nothing about money | sooner or later, that a team-mate has more | nothing about money |
| Selling | to adults, by invoice, outside the boy's app | to a parent, most likely through the app stores' own purchase systems, with their rules for children's apps | as A; the sponsor is named to adults at school level only |
| If payment stops | extras end for all at the season's end | one child loses his extras in front of his friends | as A |
| Risk | a poorer school goes without | a two-class side; marketing near minors | depends on a funder |

### 5.4 Decided: A and C for a whole school, and B for a parent

Fable recommended A with C and advised against B. Kameel chose to allow B as well (25 Dec 2026). It is built so that the harm described under B below does not reach the side:

- **What a parent may buy is only what needs nothing from the coach:** the larger drill library, an off-season plan to follow at home, and a fuller report on her own child, on her own phone.
- **What needs the coach is the school's alone:** suggestions from the ball log and the squad view. A coach is never asked to do more for the boys whose parents pay, and never told which they are.
- **Nobody at the school, and no team-mate, can see who has paid.**
- **She buys in her own app, never in his.** The boy's Home shows a drill or a plan like any other, with no mark on it.
- **When she stops,** nothing he had is taken from his record; a plan under way runs to its end.
- **Safety is not for sale:** a home plan obeys the same rest, injury and age limits as everything else.
- App stores' purchase rules, consumer law and cancellation rights (§5.5) apply to B and go to counsel before it is sold.

What follows is the original recommendation, whose rules on A and C stand.


- **For the whole-school parts, only an organisation pays**: a school, a club, or a sponsor or parents' body on a school's behalf.
- **One switch, whole school.** Paid features are on for every boy and coach there, or for none. If a parents' body wants to fund it, it funds the school.
- **No locked door.** A boy's app simply does not draw what his school has not got. No padlock, no greyed-out card, no price, no "upgrade", no "ask your parent". The same holds for the parent's view of her child. Selling happens on the office's and director's screens.
- **A sponsor is never on a child's screen.** The brand rules already say no signed-in screen carries a brand and no brand attaches to a child. A fund is thanked on the school's adult pages.
- **Stopping is gentle.** A plan ends at a season's end, never mid-season. Live cards run to their look-again. Nothing is deleted. The free list never changes.
- **Not during the pilot.** The pilot is free and whole; you cannot learn what helps a boy from half a module.

The harm B must be kept from is not the price, it is one boy in a side of eleven seeing less than the boy next to him, by his parents' means, in an app his school gave him.

### 5.5 What the law and the app stores ask (for counsel, not settled here)

- A child cannot be the buyer. Agreements with minors are open to challenge, and marketing to children is tightly limited under consumer law.
- A parent's consent to her child's data cannot be made a condition of buying, or bundled with marketing. Direct marketing needs its own opt-in.
- Fixed-term and renewing plans carry cancellation rights.
- The app stores expect digital features sold to consumers inside an app to use their purchase systems, and set extra rules for apps children use: no purchase prompts or adverts aimed at a child, and a gate before any buying screen. A licence invoiced to a school outside the app is usually treated differently. Counsel confirms both against the rules as they stand on the day.

Model A is chosen partly because it keeps every one of these away from a child's screen.

---

## 6 · Whether AI has a place

**At run time, in the first version: no.**

- **The finding** is arithmetic over the log. A model would add doubt, not truth.
- **The words** are fixed sentences with his numbers dropped in, written and reviewed by people.
- **The drill** comes from a fixed map of finding to drill category (`drillCategoriesFor` already does this for skills), and then the coach's choice.

**Where it may help, away from children's data.** Drafting drill how-tos and sentence templates, offline, with a coach reviewing every one before it ships. That is authoring, and no child's data is involved.

**Where it must not go, now or later without a new decision and new terms.**

- It reads no coach's private note, no coaching point, no safeguarding, health or conduct record.
- It writes nothing a child reads without a person approving that exact text.
- It never talks with a child.
- It is sent no child's name, school or figures.
- It makes no guess about a boy's body, mood, potential or selection.

If, later, coaches ask for help wording an edit, the smallest safe form is a suggestion made from the finding's code and numbers alone, no name, shown to the coach only. **Kameel, 25 Dec 2026: yes, later, in that form.**

---

## 7 · Slices, smallest first

| # | Who can do something new on a phone | What is built | Proof | Match data needed first |
|---|---|---|---|---|
| **1** | **A coach** gives a boy one thing and a drill after a match. **The boy** sees it on Home and taps "Did it". **His parent** sees the same card. | `work_on`, `practice_log`, one card on the pupil's Home and the child file, one sheet on the coach's player page. Coach's own words or a fixed sentence; no rules engine. | Database proof as each persona: the boy and his parents read it; a team-mate, captain, analyst, office, other school and the public read nothing. A phone-width walk. A grep of the rendered card for the never-words. Injured boy shows "Rest comes first". | **One match.** Touches nothing in scoring, the pad, the fold, the Match Centre, public pages or notices' existing kinds. |
| 2 | **The boy** opens a drill and reads how to do it; logs "I practised". | How-to steps and three flags on `drill`; a starter library; the band on bowling drills feeding the load record. | Walk; a bowling log appears in his load as his own entry; no free-text field exists. | None. |
| — | *(nobody; a check)* | The silent run over stored logs: how often each Basic rule would fire, per side, no names. | Kameel reads the counts and sets the gate. | About six scored matches per side. |
| 3 | **The coach** receives a suggestion with its working shown, and says yes, edit, swap or no. | The eight Basic rules, the gate, the evidence pointer, the 14-day lapse. | Unit tests per rule on built logs; a one-match fluke never fires; a corrected ball takes a live card off the boy's Home. | Six matches per side, and the silent run passed. |
| 4 | **The boy** sees "It changed", "Not yet" or "Too early to tell". | The look-again read and the three sentences. | Tests for each answer; a rise reads "Not yet". | Three more matches after the first yeses. |
| 5 | **The boy** sees his week, and "What I've worked on". He sets one goal. | Two reads, one small table of goals from a list. | Walk; goals list has no body, selection or rival item. | None beyond slice 1. |
| 6 | **The coach** gets suggestions about shots and areas. | The Standard and Full rules. | As slice 3. | Six innings per boy scored at Standard or Full. Not worth building while most matches use Basic Scoring. |
| 7 | **The coach** sees themes across his squad. | One read: live things by finding, per side. | No ordering of boys by progress in the output. | Slice 3 in use for a term. |
| 8 | **The coach** picks an off-season plan for the side. | Templates; bowling weeks only once the workload ramp exists. | Age ceiling proof. | A season finished. |
| 9 | **The office** switches the paid parts on for the school. | One school-level switch. | A boy's app at a school without it shows no trace of what is missing. | After the pilot, and after counsel. |

Slice 1 is useful by itself for ever: a coach's one thing needs no data rules. Everything from slice 3 on is only worth building if scorers are capturing matches ball by ball, and at Standard or better for slice 6.

---

## 8 · Questions for Kameel (answered 25 Dec 2026: see the top)

1. **May a suggestion ever reach a boy without his coach's yes?**
   I would say never. Unanswered ones lapse quietly after 14 days; the director sees a count.

2. **May a coach write his own words on the card, or only pick from fixed sentences?**
   I would let him edit, up to 200 characters, because his parents and the director read every word and there is no reply box.

3. **Who may pay?**
   I would say only a school, club, sponsor or parents' body, for a whole school. Never one parent for one child.

4. **What is paid and what is free?**
   I would keep free: safety, his record, the coach's one thing, his practice log and goal, the school's drills and a starter library. Paid could be: suggestions from the ball log, the squad view, off-season plans, the larger library. Nothing paid during the pilot.

5. **AI at run time?**
   I would say none in the first version, and no child's data to any model.

6. **New sentences in the guardian's terms, and a switch per child?**
   I would add the eight sentences in §4.6 to the next version, on by default as part of the school's coaching, with a parent's switch to turn it off.

7. **One in fifty per rule (about one look in nine by luck) to begin with?**
   I would start there, run it silently first, and tighten to one in a hundred if coaches turn down more than a third.

---

## Assumptions, for the lead to check

- Contact and path are asked only at Full; Standard asks shot and sector; Basic Scoring asks neither. Read from `placement.mjs` and `extras.js`, not from the pad end to end.
- No event records a dropped catch or a misfield. Read from the `ball` event's fields only.
- A parent reads her child's scores and targets as he does, and a coach may share a note (decisions of 24 Dec 2026, as recorded in the readers' map). This design leans on both.
- The workload design's later phases (check-ins, tests, the preseason ramp) are not built; "Rest comes first" in slice 1 reads only what exists: injury status and the over-limit breach.
- The baselines in §1.4 are illustrative. The silent run sets the real ones.
