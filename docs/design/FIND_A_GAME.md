# Find a game: a boy who wants one, and a school that finds it

**Status:** a design for Kameel to decide from (Fable, 24 Dec 2026). Nothing here is built. It comes after the pilot.
**Kameel, 24 Dec:** "…a group of bench warmers, so to say, that would be available wanting to play a game, and they can just put their name up … into the lottery or list that will allow them to get a notification if there's availabilities for games … for that game weekend." And: "We cannot guarantee game time to a player. Players' time in the middle will depend on merit, predominantly."
**Read against:** `PARENT_UNANSWERED.md`, `NOTIFICATIONS.md`, `READERS_child_data.md`, `INVITE_LINKS.md`, `SCRBRD-123_planner.md`, `SCRBRD-124_lift_clubs.md`, `docs/policy/PUBLIC_DATA.md`, `db/00` (`match`, `match_squad`), `db/08` (`match_availability`, the age rule), `apps/web/src/lib/pickSide.js`.

---

## 0 · One page

**What it is.** Two things that meet.

1. **A boy who is not picked puts his name down for a game this weekend.** He or his parent starts it, and under 18 it counts only when both have said yes. He ticks the days and "home only" or "home or away". Names close on Thursday at 12:00. He can take his name off at any time and nobody asks why.
2. **The school turns spare names into a game.** The director of sport sees "U15: 14 boys want a game on Saturday". He makes a side for the day and finds it an opponent: a second side from his own school, a school he phones, or, later, an open date other SCRBRD schools can see and take. By Friday 14:00 every boy on the list is told yes or no.

**It promises nothing.** Every screen says "We will look for a game. There may not be one." The regular sides are still picked on merit, and a regular pick always wins over this list.

**Who gets the places.** The boys who have played the least cricket in the last four weeks go first. A draw settles ties. The draw is recorded so the director or the DSO can show it was fair. A boy sees only his own answer.

**What another school sees.** Before it accepts: our school, the age group, the day, the format, home or away, and "a full side" or "two short". After: what any opponent sees on a shared fixture, the names on the scorecard. It never sees the list, and no child's name before the match.

**The smallest first version** works inside one school with no other school on SCRBRD: the name-down card, the director's count and list, the draw, and the Friday answer. The director makes the fixture the way he makes any fixture today.

**What never happens.**
- No coach, and nobody else at school, can put a boy's name down, and the app never reminds a boy to.
- No screen lists boys who did not put their names down, and nothing counts how often a boy asked, was placed or missed out.
- Boys are never ranked. The order is by cricket played, is used once, and no boy, parent or coach of a regular side reads it.
- No child's name reaches another school before the match, a lock screen, or a public page beyond the existing rule.
- No boy is lent to a different school's match (Q9).

### Questions for Kameel

| # | Question | Recommend | What it costs if wrong |
|---|---|---|---|
| Q1 | List or lottery? | **Least cricket first, a draw for ties** (§2). | A pure lottery can leave one boy out three weeks running. First come, first served goes to the boy with the fastest phone. |
| Q2 | Whose yes, under 18? | **Both: the boy's and a parent's**, for that weekend. Either may start; either may take it back. A boy with no sign-in: his parent alone, ticking "he wants to play". From 18, his own. | Boy alone: a child at an away ground his parent never agreed to. Parent alone: a boy sent to a game he did not ask for. |
| Q3 | May a coach or the office put a boy's name down? | **No.** They can tell him the list exists. | A coach's entry is the pressure this design exists to avoid. |
| Q4 | What is the one-day side called? | **"U15 Invitation XI"**. Never "extras", "spares" or a letter below the last team. | The name is on the sheet, the scorecard and perhaps a public page; a boy reads it as a label on him. |
| Q5 | Does the game count? | **His own career and game time: yes. School records, honours and the regular sides' season tables: no.** | Count everything: records set against scratch sides. Count nothing: the boys feel the game was not real. |
| Q6 | Who posts and accepts an open date? | **Director of sport and sports administrator.** A coach may ask them. | A coach accepting commits a ground, a bus and children to a day nobody above him knows of. |
| Q7 | Which schools see an open date? | **Schools the poster ticks, from those on SCRBRD in its province.** | All schools: an offer from five hours away. Too few: no game. |
| Q8 | Does the opposition dossier open for these games? | **No.** Names appear on the shared scorecard, as always. | Open: staff at another school read the figures of our least-played boys for no cricket reason. |
| Q9 | May a boy play for another school's side? | **Only in the same match, against his own school, with his own coach at the ground; a later slice, behind a school switch and the insurer's written answer** (§6). Never in a third school's match. | Allow it widely: a child with adults his school never cleared. Refuse it always: nine boys play short while two sit on the other bench. |
| Q10 | How long are the list and the draw kept? | **To the end of the season, read by the director and the DSO only, each read logged; then erased.** | Shorter: no answer for a parent who asks "why not my son?". Longer: a standing record of who was left out. |
| Q11 | Is the boy himself sent a notice? | **Yes, a pointer with no words about cricket, held from 21:00 to 06:00.** His parents get theirs at once. | No notice: he hears from his mother, or not at all. |
| Q12 | Are the times fixed? | **Fixed in the first version:** closes Thursday 12:00, answer by Friday 14:00. | School-set times before we have run one weekend is a setting nobody can choose well. |
| Q13 | May the day's coach change who is in? | **No.** He sets the order, the captain and who bowls. A safety swap goes through the director, with a reason. | An override turns the draw back into selection, and the list into a second trial. |
| Q14 | May two age groups be joined (U14 names into a U15 side)? | **Yes, upward by one group, only for boys whose parent ticked "may play one age group up".** | No: seven U14s and seven U15s get no game. Without the tick: a small boy facing older bowling his parent did not expect. |

---

## 1 · The boy's half: a name on the list

### 1.1 Who may, and whose yes

| who | may |
|---|---|
| **The boy, under 18, with his own sign-in** | Ask: "I'd like a game". His ask becomes one item on each parent's action list (GA-I20): "Rohan would like a game this weekend. Yes / No". It counts when one parent says yes. |
| **A parent** (live, verified link, terms agreed) | Start it for her son. If he has a sign-in he is shown it in the app and it counts when he taps yes. If he has none, she ticks "He has told me he wants to play" and it counts at once. |
| **The boy from 18, still at school** | His own yes is enough. His parent may take his name off, never put it on (the lift rule, SCRBRD-124 §3.3). |
| **Coach, team manager, office, director** | Never. This differs from availability, where a coach may answer for a boy (`PARENT_UNANSWERED` §1). Availability answers a question the school asked. This list is the boy's own wish. |

A "no" from the boy or from any parent takes the name off and wins over an earlier yes (READERS rule 8). From his twelfth birthday the boy's own "no" stands whatever a parent says, as for his public name (PUBLIC_DATA C1).

The parent's yes is for one weekend. It is shown with what it covers: the days, home or away, and "may play one age group up" (off unless ticked). An away game means a bus or a lift. The yes to the list is not a yes to a car: a lift still needs its own consent per lift (SCRBRD-124 rule 1).

### 1.2 When, and for which days

- **Opens** Monday 06:00 for the coming weekend. A name is for one weekend and is never carried over.
- **Days:** each day the school plays that weekend (Friday afternoon, Saturday, Sunday), ticked separately.
- **Home or away:** "home only" or "home or away".
- **Closes** Thursday 12:00. The draw (§2) runs then. A name put down later goes on a late list, used in time order only when a place opens.
- **Answer by** Friday 14:00. Every name gets one answer (§7).

### 1.3 What a boy sees when he cannot

The card appears on a boy's own weekend only, and on his parent's view of him. It never shows another boy, or how many names are down (READERS C: "a team-mate's never, not even a count").

| his state | the card says | who else learns anything |
|---|---|---|
| Not picked that day | "No match for you on Saturday yet. Want a game? We'll look for one. There may not be one." | nobody, until he asks |
| Picked for a regular side that day (the twelfth man included) | "You're playing for the U15C on Saturday." No button for that day. | nobody |
| Name down, then picked for a regular side | The regular pick wins. The name for that day lapses without a word to anyone. | nobody |
| Injured (status "out") | "You're marked as out until you're cleared. Speak to your coach or the physio." No button. | nobody: he and his parents already read his own status |
| May not play that week (a conduct matter, or a safeguarding suspension) | "You can't put your name down this weekend. Speak to your coach." One sentence for every such cause; no reason on the screen. | nobody. The director's list simply does not have him. |
| Under a bowling directive | He may put his name down. The directive follows him into the match as it does any match (SCRBRD-110), and the game's overs count in his load. | the day's coach, who reads the load of the boys on his sheet, as any coach does |
| No date of birth on file | "The school office needs to complete your details first." | the office, as today (the age rule refuses him from any sheet) |

The check runs when he asks and again at the draw. A boy injured on Wednesday drops out at the draw and reads the injury sentence. Nobody else is told why a name is missing.

### 1.4 Taking it back

Either of them may take the name off at any time, in one tap, with no reason asked.
- **Before the draw:** the row is end-dated. Nobody is told.
- **After he has a place:** it is an ordinary "not available" for that fixture. The director is told a place is open, and it goes to the next boy in the draw's order whose yes still stands. After Friday 18:00 the side plays one short.
- Nothing counts withdrawals, and a withdrawal changes nothing next week.

### 1.5 What his own side's coach is told

Nothing is sent to him. On his squad list for the weekend, a boy of his who has a full yes reads "wants a game on Saturday", beside the availability he already reads for his own side. He cannot act on it, and nothing shows him a boy who "has not asked". The director of sport and the sports administrator read the whole list.

---

## 2 · Who gets the places: a list, with a draw for ties

**The rule.** At the close, for each age group and day:
1. Take every name with a full yes that still passes §1.3.
2. Count each boy's matches in the last 28 days: fixtures he was in the eleven for (not twelfth, not withdrawn) that started. This is read from `match_squad` at that moment and is stored nowhere else.
3. Order by fewest matches first.
4. Within boys on the same count, order by a draw from a random seed the server makes at that moment.
5. The first eleven have places (twelve where the director wants a twelfth man). The rest are the reserve order, used only if a place opens.

So a boy left out this week has, by the rule itself, fewer matches next week and comes earlier. No "missed out" counter is needed.

**Why not a pure lottery or first come, first served.** See Q1. Fewest matches first is also what Kameel described: more game time for the boys getting least.

**This is not a ranking.** It orders by cricket played, never by ability, runs or a coach's view. It is made once per weekend and shown to no boy, no parent and no coach of a regular side.

**Showing it was fair.** One `game_draw` row per age group, day and weekend keeps: the time; each entered boy with his count; the seed; the order that came out; the places. Anyone holding the row can run the same seed over the same entries and get the same order. It is written only by the system. It is read by the director of sport and the DSO, and each read is logged.

**A parent who asks "why not my son?"** is answered by the director with her own son's line and nothing else: "He had played two matches in the last four weeks. The places went to boys who had played fewer; boys on the same number were drawn." Never another boy's name, count or place.

**No public record.** The draw is on no page, in no notice and in no export. Each boy's answer names only himself.

---

## 3 · The school's half: from names to a fixture

### 3.1 The count

On the operations home (GA-I09–I11), the director of sport and the sports administrator see one row per age group and day once any name is down: "U15: 14 boys want a game on Saturday (9 home only)". It opens the list: names, days, home or away, the age-up tick. After the close the list is in the draw's order, without the counts.

The row is a blocker with an owner (the director), a deadline (Friday 14:00) and three next actions: **Make a side**, **No game this weekend**, and, from slice 3, **Post an open date**.

### 3.2 Making a side

**Make a side** creates the day's side (§4) with the first eleven of the order on its sheet, unsaved. The director names a coach for the day and an opponent:
- **our own second side** (22 or more names: two Invitation sides play each other);
- **a school he has arranged with by phone**, on SCRBRD or not, typed in as any fixture is today;
- **an open date** another school takes (§3.3).

The fixture is made through the route every fixture uses (`insertFixture()`, the one the planner publishes through). The age rule and the registration rule on `match_squad` apply as they do to any sheet. Saving the sheet is publishing it, as for any side (Kameel, 4 Nov).

### 3.3 An open date (slice 3)

**Post an open date** says: our school; the age group; the day and a start window; the format and overs ("T20" or "25 overs"); home, away or either; the ground if home; "a full side" or "N short"; and one line on level chosen from a fixed list ("social", "development"), never free text. The poster's name is shown, as an adult doing a job. It holds no child's name, no list and no exact count of names.

- **Who sees it:** holders of the same capability at the schools the poster ticked (Q7). Nobody else, and never a signed-out page.
- **Taking it:** another school taps **Offer a game**, with its own home or away and ground. The poster taps **Agree**. A fixture exists only after both acts, as a lift seat does. Either may withdraw before the agreement.
- **It ends** when agreed, when withdrawn, or at Friday 14:00.
- **On agreement** the fixture is made at the school that has the ground, and four asks appear on each school's operations home, each with an owner and a deadline: **ground** (checked against closures and bookings, the planner's inputs), **umpire**, **scorer**, **transport** for the travelling side (a `trip`, or lifts under their own consents). The app assigns nobody. An ask nobody has met by Friday 14:00 is shown to both schools as "not yet arranged".
- **Conditions:** the friendly's playing conditions are read from the one model (SCRBRD-114): overs, ball, and the junior bowling limits for the age group.

### 3.4 Who may

A new capability, `game.open.manage`: director of sport and sports administrator, school-wide. It covers making a side from the list, posting, offering, agreeing and calling off. A coach or team manager has **Ask for a game**, which adds a note to the director's row. No support session and no platform role may post or agree for a school.

---

## 4 · A side made for one day

- **It is a side, not a team.** Each age group has one standing code for it (shown as "U15 Invitation XI", Q4). It has no members, no season, no table, no standings, no honours board and no invite link.
- **A boy stays where he is.** He is on the day's sheet (`match_squad`) and his `team_membership` does not move. Playing in it is not a promotion or a drop, and no history row says so.
- **The coach for the day** holds the side's staff reads for that fixture only, from the director naming him to the end of the match day, by a time-boxed assignment (the `enquiry` role is the precedent for a grant with an end). He reads the sheet, the load of the boys on it and their emergency contacts, as any coach of a side does.
- **His career:** the runs, wickets and catches are his, in his career figures and his game time, marked "Invitation XI" on the line (Q5).
- **Not counted:** school records, honours and achievements beyond his own personal bests; the regular sides' season averages and tables; any leaderboard; any competition's standings.
- **Corrections** reach it as they reach any match (GA-I36).
- **The scorecard** reads to signed-in people as any scorecard does.
- **Public:** private until the school publishes it, as any fixture (PUBLIC_DATA rule 1). Names follow L2. It is never put on the home page by this feature, and no public word says it was made from a list.

---

## 5 · What the other school sees

| when | what |
|---|---|
| Before it offers | The open date: school, age group, day, start window, format, home or away, ground, "a full side" or "N short", the level word, the poster's name. |
| Offered, not yet agreed | The same, and that its offer is waiting. |
| Agreed, before the match | The fixture, as any opponent reads a shared fixture: sides, time, ground, format. **No squad.** The dossier does not open for these fixtures (Q8). |
| From the first ball | The names on the scorecard and the log of the shared fixture, as the pad wrote them (READERS A). |
| Never | The list, the draw, who missed out, any boy's count, availability, health, age or contact. |

---

## 6 · The short side: nine boys here, extra boys there

**The Laws.** Law 1.1 lets a match be played between sides of fewer or more than eleven by agreement (no more than eleven field), and Law 1.2 has each captain nominate his players before the toss. The Laws say nothing about a player's school. A competition's own rules may forbid it; a friendly's do not.

**Insurance.** We do not know what a school's cover says about a pupil playing under another school's staff. The school's insurer must answer in writing before the switch can be turned on. That is a condition, not a detail.

**Safeguarding.** A boy playing for another school is supervised, changed and perhaps driven by adults his own school never cleared and his parents do not know, and it is unclear which school's DSO answers for him. In the app, his name and file would have to be read by another school's staff. Today a boy cannot be put on another school's sheet or availability at all (`availability_player_belongs()`).

**Recommend, in three parts.**
1. **Play short first.** Nine against nine, or nine against eleven, by agreement. It needs no new rule about children. (Opus to confirm that the pad and the fold accept a side of fewer than eleven.)
2. **A guest in the same match, later (slice 4).** Where the school with extra boys *is the opponent in that match*, two of its boys may play for the short side. His own coach is at the ground, he travels with his own school, and his own school's DSO answers for him. Conditions:
   - both schools have switched it on (two keys, as for lifts), and each has its insurer's answer on file;
   - his parent's yes names the match: "Rohan may play for Kearsney's side against his own school on Saturday"; and his own yes;
   - he stays his own school's player. The other school's staff read his name on the sheet and nothing behind it: no profile, no load, no contacts. His own coach keeps those;
   - the sheet marks him "guest"; his figures go to his own career.
3. **Never a third school's match.** A boy does not go alone to a game his own school is not playing in. The app has no way to do it.

---

## 7 · Notices

All follow `NOTIFICATIONS.md`. Every push is the pointer: "You have a new notice." No kind, child, school or side on a lock screen (D14). A boy's push is held from 21:00 to 06:00 (D21). No notice here is `high`.

| when | to whom | kind, urgency | words, in the app |
|---|---|---|---|
| The boy asks | each live guardian, one row each | `availability`, medium | "Rohan would like a game this weekend. Yes / No." Taken back when anyone answers (db/201's rule). |
| A parent starts it, and he has a sign-in | the boy | no push; shown in the app | "Your mum has put your name down for a game this weekend. Is that right? Yes / No." |
| Names reach nine for an age group and day | director, sports administrator | `fixture`, low (in the app only) | "U15: enough names for a game on Saturday." |
| A place and a fixture | each guardian; the boy (Q11) | `fixture`, medium; the boy's as `system` | "A game for Rohan: Saturday 09:00 v Glenwood, at home. Invitation XI." |
| No place, or no game | each guardian; the boy | `fixture`, medium; the boy's as `system` | "There is no game for Rohan this weekend. His name is not carried over; put it down again next week if he'd like." One sentence for both causes, with no count and no reason. |
| A place opens late | the next boy's guardians; the boy | as a place | as a place |
| An offer on our open date | the poster | `fixture`, medium | "Glenwood has offered a game for your U15 open date." |
| Agreed, or withdrawn | both schools' posters | `fixture`, medium | the fact, and the four asks |
| Called off | everyone told of the place | `fixture`, medium; it supersedes the earlier notice (D18) | "Saturday's game v Glenwood is off." |

- **The boy's own notice** has to be `system`, because SG-9 lets a notice name a pupil as its recipient only then. That widens `system` by one case: a fact about his own name on the list. Opus confirms it against db/57 before building.
- **A family's notice** is one row per live guardian with `recipient_id` (D7's fourth shape). The side has no members, so a team-scoped row would reach nobody.
- **Preferences:** a parent may mute `fixture` and `availability` pushes as today; the rows still show in Notices and on her action list.
- **Never sent:** a reminder to put a name down; a notice to a boy who did not ask; a notice that names another boy.

---

## 8 · A match called off

- **Before Friday 14:00** (the other school withdraws, or the ground is lost): the places lapse, the names go back on the list in their order, and the director's row reopens with what is left of the deadline.
- **After that, or on the morning** (weather, too few arrive): the fixture is abandoned as any fixture is. Each family is told at once. A boy's push before 06:00 waits for 06:00, so the parent's notice is the one that stops the car. The bus trip is cancelled and every lift ends by its own rule (SCRBRD-124 §1.5).
- **Who may call it off:** a `game.open.manage` holder at either school, or the day's coach on the day, as for any fixture.
- **No score is kept** of which school called off, and nothing counts it against a boy.

---

## 9 · Who reads what

| data | boy | his parents | his regular coach | the day's coach | director, sports admin | office | DSO | other school | public |
|---|---|---|---|---|---|---|---|---|---|
| His own name on the list, its state | yes | yes | "wants a game", his own boys only | his sheet only | yes | no | only inside a draw, logged | never | never |
| Another boy's name on the list | never | never | his own boys only | no | yes | no | only inside a draw, logged | never | never |
| The count for an age group | never | never | no | no | yes | no | no | "a full side" or "N short" | never |
| Why a boy could not put his name down | his own sentence | the same sentence | not shown here | not shown here | not shown; he is simply absent | no | no | never | never |
| The draw (entries, counts, seed, order) | never | her own son's line, told by the director | never | never | director only, logged | no | yes, logged | never | never |
| The day's sheet | yes | yes, once saved | no | yes | yes | as any sheet | as any sheet | from the first ball, on the scorecard | L2 rule, if published |
| An open date | no | no | no | no | yes | no | no | ticked schools' posters | never |

The principal reads none of it (he holds no `availability.read`). The physio and S&C read none of it; "wants a game" is availability, and that is not theirs (READERS C). A support session reads none of the draw.

---

## 10 · The model

New, in one or more `db/NN` files (Opus; numbered at build time). Functions only: SECURITY DEFINER, `search_path` pinned, RLS on with no policy, as `team_invite` (INVITE_LINKS §7).

- **`game_wish`** `(id, player_id, school_id, weekend, days, away_ok, age_up_ok, started_by, started_at, pupil_yes_at, guardian_yes_by, guardian_yes_at, state, ended_at, ended_by)`. One live row per boy and weekend. `state`: `asked`, `ready` (every yes needed), `placed`, `not_placed`, `lapsed` (picked elsewhere or no longer eligible), `withdrawn`. Rows are end-dated, never edited by a person; erased at the season's end (Q10).
- **`game_wish_eligible(player, day)`** returns one fixed word: `ok`, `picked`, `out`, `not_this_week`, `no_birth_date`. The screen turns the word into §1.3's sentence. It never returns a reason.
- **`game_draw`** `(id, school_id, age_group, day, weekend, closed_at, entries jsonb, seed, result jsonb)`. Written by the close job only. Never updated.
- **`open_date`** and **`open_date_offer`**: the post, the schools it is shown to, the offers, the two acts, and the match they made.
- **The fixture's origin:** a small side table from `match` to its draw and open date, so reports and records know to leave it out (§4). No column is added to a frozen file.
- **Capabilities:** `game.wish.declare` (a pupil's `selfaccess` for himself; a guardian for her child); `game.wish.read` (coach, assistant and team manager for their own boys; director and sports administrator school-wide); `game.open.manage` (§3.4); `game.draw.read` (director, DSO).
- **Jobs:** the close and draw on Thursday 12:00; the answer on Friday 14:00. Each is a scheduled watch like `lift_missed_watch()`.
- **Log:** an `access_log` row for each read of the list by name and each read of a draw.
- **The guardian's terms** (`popia-2026-01`): the list is availability inside the boy's own school, and the weekly yes carries its own sentence. The information officer confirms no new version is needed for slices 1 to 3. Slice 4 needs a new sentence and a new version.

---

## 11 · Slices, and how each is proved

| slice | what | builder | proved by |
|---|---|---|---|
| **1 · The list, inside one school** | The card, both yeses, eligibility, the director's count and list, the close and the draw, the Friday answer. The director makes the fixture by hand, as today. | Opus (schema, policy, the card renders a child's data). Fable red-teams the migration before it is pasted: it is a new consent about a child. | A `db/99` section: both yeses needed; a coach's write refused; an injured and a suspended boy each get their one word; a regular pick lapses the name; the same seed gives the same order; no row readable by a boy, a parent of another boy, the office or a support session. `tools/smoke-find-game.mjs`. A browser walk at 390 and 1366: a boy sees only himself, and no count. |
| **2 · The one-day side** | The Invitation code per age group, the coach for the day, **Make a side** filling the sheet in the draw's order, the family's notices, the career line and the records left out, the late place. | Opus | `db/99`: membership unchanged after the match; the day coach's reads end with the day; a record and a season table ignore the match; his career includes it. A walk from fourteen names to a saved sheet to a scored match. The notices walk: no name in any push payload; a boy's push held overnight. |
| **3 · Open dates between schools** | Post, see, offer, agree, the fixture, the four asks, calling off. | Opus (API, policy), Sonnet (the simple list screens) | `db/99`: an open date carries no player id; an unticked school reads nothing; no fixture without both acts; the dossier refuses for this fixture. A two-school smoke walk, and a call-off that returns names to the list. |
| **4 · A guest in the same match** | §6 part 2. | Opus, after a Fable red-team, the insurer's answer and the terms' new version | `db/99`: refused unless both switches are on, both yeses name the match, and his school is the opponent; the other school's staff read his name and nothing else. |

Slice 1 is useful alone. Each later slice needs Kameel's say.

---

## 12 · For Opus to confirm in the code before building

1. `match` and `match_squad` accept two sides from one school in one fixture (the internal game, §3.2).
2. The team-code check admits one new code per age group, or the side needs another key (§4).
3. Picking a boy onto a sheet does not need his `team_membership` on that code (playing up suggests not).
4. The pad and the fold accept a side of fewer than eleven (§6 part 1).
5. The bowling directive and the load count follow a boy into a match for a side he is not a member of (§1.3).
6. A pupil's `selfaccess` reads his own injury status and his own bowling limit, so §1.3's sentences show him nothing new.
7. Lift offers key on the fixture's sheet and not on team membership, so a parent of a boy in the day's side may offer (SCRBRD-124 D2).
8. A `system` notice to a pupil about his own list entry passes db/57's SG-9 trigger (§7).
9. "May not play that week": where a conduct suspension and a safeguarding suspension are each held, and that one definer can answer yes or no without returning which.
