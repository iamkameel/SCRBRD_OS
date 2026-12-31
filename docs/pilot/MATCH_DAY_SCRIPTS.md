# Match-day scripts: one per role

For Kameel's rehearsal on [date of the rehearsal], on the demo copy (`scrbrd-demo`). Westville 1XI v Kearsney 1XI at Westville Main. Everyone is invented and every address ends `@example.invalid`.

Read `docs/pilot/MATCH_DAY_REHEARSAL.md` first. It makes today's match (section 1) and holds the sign-in table (section 3) and the sixteen steps (section 4). This file says, for each role, what to tap, what you should see, and what to tick.

## How to read a script

- **Sign in** with the address and the code left blank. Use a separate browser profile or a private window for each person you keep open. The windows are named in "The windows" below.
- A bold word is a button, tab or heading as it appears in the app. Match it letter for letter. If it is not there, write that in the log; do not guess another word.
- "See" says what you should see. If you do not, that is a finding. Note the time, the window and the step.
- Steps are numbered as in the rehearsal doc: 1 fixture, 2 ground staff, 3 pick the side, 4 captain, 5 players, 6 parents, 7 transport, 8 pre-match, 9 live scoring, 10 during play, 11 spectating, 12 results, 13 past results, 14 stats, 15 charts, 16 deep links.
- A role's script lists only the steps it takes part in.
- "Tick" names the line to tick on the Build Board, in the match-day section.
- "Four more pieces", near the end, has extra lines for grounds, drinks, a missing scorer and picking the side.

## The windows

One person plays every role, so the windows are shared and you switch between them. Sign out of one person before signing in as the next in the same window.

| Window | Where | Who is in it |
|---|---|---|
| L1 | Laptop, profile 1 | `dos.wes`, then `registrar.wes` |
| L2 | Laptop, profile 2 | `coach.wes.1xi`, then `assistant.wes.1xi` |
| L3 | Laptop, profile 3 | `manager.wes.1xi` |
| L4 | Laptop, profile 4 | `official.wes` |
| L5 | Laptop, profile 5 | `groundstaff.wes` |
| L6 | Laptop, profile 6 | `dos.kea`, then `coach.kea.1xi` |
| L7 | Laptop, profile 7 (spare) | `transport.wes`, `medical.wes`, `dso.wes`, `analyst.wes`, `fitness.wes`, one at a time |
| L8 | Laptop, private window, signed out | the spectator and the public |
| TV | The pavilion screen | the ground display, signed out |
| P1 | Phone 1 | `scorer1.wes`, the pen |
| P2 | Phone 2 | `scorer1.kea`, the check book |
| P3 | Phone 3 | `pupil.wes.1xi` |
| P4 | Phone 4 | `parent.001`, then `parent.003` and `parent.166` |
| P5 | Phone 5 | `parent.002` |
| P6 | Phone 6 | `driver.wes` |

If you have fewer phones, put P3 to P6 on one phone and sign in and out. Keep P1 and P2 apart: they must be two devices.

## The running order for the day

Times are against the first ball (T). "Window" is from the table above. Each line is one act; do them top to bottom.

| # | When | Who | Window | Step | The act |
|---|---|---|---|---|---|
| 0 | Morning | You, on the computer with the repository | none | none | Make today's match (rehearsal doc, section 1). Keep the summary table open. |
| 1 | T minus 3 hours | `dos.wes` | L1 | 1 | The fixture is on his Match Centre. Check it. |
| 2 | T minus 3 hours | `dos.kea` | L6 | 1 | The same fixture, from the away end. |
| 3 | T minus 3 hours | `groundstaff.wes` | L5 | 2 | Read the pitch report. File a new one. |
| 4 | T minus 3 hours | `medical.wes` | L7 | 3 | Check who is out. |
| 5 | T minus 2 hours | `manager.wes.1xi` | L3 | 3 | **Chase** the boy who has not answered. |
| 6 | T minus 2 hours | `coach.wes.1xi` | L2 | 1, 3, 5 | The **Match day** card. **Pick the side**. |
| 7 | T minus 2 hours | `coach.kea.1xi` | L6 | 3 | Kearsney's side. |
| 8 | T minus 2 hours | `assistant.wes.1xi` | L2 | 5 | Read the side. No **Pick the side** button. |
| 9 | T minus 2 hours | `pupil.wes.1xi` | P3 | 4, 5 | His answer, his captain card, the Captain section. |
| 10 | T minus 2 hours | `parent.001` | P4 | 6, 16 | The fixture, her son's lifts, the notices. **See the fixture**. |
| 11 | T minus 2 hours | `parent.166` | P4 | 6 | Kearsney's side of the same. |
| 12 | T minus 90 minutes | `registrar.wes` | L1 | 6, 7 | Check the guardian links. Book a bus if one is missing. |
| 13 | T minus 90 minutes | `transport.wes` | L7 | 7 | Read the bus and the lifts. |
| 14 | T minus 90 minutes | `dso.wes` | L7 | 7 | Check the DSO's screen is quiet and ready. |
| 15 | T minus 60 minutes | `parent.002` | P5 | 7 | **In the car**, **We have left** on the lift there. |
| 16 | T minus 60 minutes | `coach.wes.1xi` | L2 | 7 | **With us** when the lift arrives. |
| 17 | T minus 45 minutes | `driver.wes` | P6 | 7 | The minibus trip: **We've left**, **We've arrived**. |
| 18 | T minus 30 minutes | `official.wes` | L4 | 8 | Open the fixture. See that he is named. |
| 19 | T minus 30 minutes | `scorer1.wes` | P1 | 8 | **Enter scoring**. The toss. |
| 20 | T minus 30 minutes | `scorer1.kea` | P2 | 8 | **Keep the check book**. |
| 21 | T minus 20 minutes | `dos.wes` | L1 | 11 | **Publish** and the **Ground display** link, if not already on. |
| 22 | T minus 15 minutes | Signed out | TV, L8 | 11 | Open the ground display on the TV. Open `/live/<id>` in L8. |
| 23 | T | `scorer1.wes` | P1 | 9 | Score the first ball. |
| 24 | T plus 5 minutes | `scorer1.kea` | P2 | 9 | Keep his book, ball for ball. |
| 25 | During play | `coach.wes.1xi`, parents, `pupil.wes.1xi`, `official.wes` | L2, P4, P3, L4 | 10 | The Coach tab, the live score, the settle screen. |
| 26 | During play | `medical.wes`, `dso.wes`, `fitness.wes` | L7 | 10 | Only if something happens. |
| 27 | End of each over | `scorer1.wes`, `scorer1.kea` | P1, P2 | 9 | Both pads say whether the books agree. |
| 28 | After the last ball | `scorer1.wes` | P1 | 9, 12 | **Match Complete**. Wait for **Sent**. |
| 29 | After the last ball | `coach.wes.1xi`, then `official.wes` | L2, L4 | 12 | The coach: **Confirm the result** (the match is finished). Then the umpire: **Confirm result**, which confirms and publishes it. |
| 30 | After the last ball | `dos.wes` | L1 | 12 | **Acknowledge**. It is the official result. |
| 31 | After the result | `pupil.wes.1xi` | P3 | 12 | If offered, **Player of the Match**. |
| 32 | After the result | Parents, pupil | P4, P3 | 13 | **Played**. |
| 33 | After the result | `coach.wes.1xi`, `coach.kea.1xi`, `manager.wes.1xi` | L2, L6, L3 | 13 | Matches, **Complete**. |
| 34 | After the result | `analyst.wes`, the coaches | L7, L2 | 14 | The figures from today's balls. |
| 35 | After the result | `official.wes`, then signed out | L4, L8 | 15 | Analytics: the manhattan, then the public charts. |
| 36 | After the result | Everyone with a link | L8, P4 | 16 | **Share**, and a notice's **See the fixture**. |

## Director of sport

Westville: `dos.wes`, window L1. Kearsney: `dos.kea`, window L6. The two are alike; the away director sees his own side's end.

- *Step 1, the fixture.* Tap **Matches**. The page is headed "Match Centre". See Westville 1XI v Kearsney 1XI at Westville Main, with its start time. Tap the fixture's card. The match opens. Tap **Match details** (under **More** on a phone).
- *Step 2, ground staff.* In **Match details**, find **Ground**, **Weather** and **Pitch report**. See Westville Main's condition and today's pitch report, as the ground staff filed them.
- *Step 3, pick the side.* In **Match details**, find **Selection**. See the side that the coach saved. You do not pick it.
- *Step 7, transport.* In **Match details**, find **Transport**. See the minibus. If it says "No bus is arranged for this fixture.", log it.
- *Step 8, pre-match.* In **Match details**, find the **Umpires** row. See the umpire named. Find **Ready for the day**. See what is still open.
- *Step 11, spectating.* Under **Public page** you see **Publish** and **Withdraw**. See the page already published. To rehearse, tap **Withdraw**, check `/live/<id>` signed out, then tap **Publish** again. Tap **Ground display** and copy the link to the TV.
- *Step 12, results.* After the umpire confirms, the fixture shows a result to acknowledge. Tap **Acknowledge**. See that the result is official.
- *Step 13, past results.* Tap **Matches**. Tap **Complete** to filter. See today's match with its result.
- *Step 16, deep links.* On the public page tap **Share**. See "Link copied".

Tick: Director, steps 1, 2, 3, 7, 8, 11, 12, 13, 16 (and the away director, steps 1 and 13).

## Office

`registrar.wes`, window L1. Use it after the director signs out.

- *Step 6, parents.* Tap **Team**, then the 1XI, then a boy, then **Edit Profile**. Under **Guardian links** find the parent under **Parent or guardian**. See the link verified. If a link is not, tap **Verify the link**, then **Yes, verify**. The person who made a link can't check it: `principal.wes` does.
- *Step 6, the public name.* Still on **Edit Profile**, under **Public match pages**, see each guardian's answer. No family has said yes in the kit: the page shows boys by position.
- *Step 7, transport.* Tap **Logistics**. See the minibus. Under **Book a bus** you can tap **Add a vehicle** and **Book a trip** to rehearse. A booked trip cannot be changed here yet.
- *Step 11, spectating.* Tap **Matches**, the fixture's card, then **Match details**. Under **Public page** tap **Publish** beside Westville's side if it is not on. Tap **Withdraw** to take it down.
- Any day: tap **Today**, then **To resolve**. See what still needs the office.

Tick: Office, steps 6, 7, 11.

## Coach (Westville and Kearsney)

Westville: `coach.wes.1xi`, window L2. Kearsney: `coach.kea.1xi`, window L6. Each coach sees his own side.

- *Step 1, the fixture.* Tap **Today**. The **Match day** card shows your next fixture: the opponent, the time, how many are named, the bus. See "Match day". Tap **Open the Coach tab**, or **See the signals**.
- *Step 3, pick the side.* On the **Coach** tab tap **Pick the side**. See the boys who said yes, the batting order, and one button, **Save the team sheet**. Tap **Close** to leave it as it is, or **Save the team sheet** to rehearse the save. Save before you leave the screen. Saving is publishing: the family's sheet shows at once.
- *Step 5, players.* Tap **Team**, then your side. See how many are in, out and not answered. Each boy's row shows **Available**, **Doubtful**, **Unavailable**, **Needs reconfirming**, or no answer. Tap a word on a row to answer for a boy.
- *Step 7, transport.* When the lift there arrives, tap **With us** on the lift. The coach holds this one.
- *Step 9, live scoring.* Tap **Matches**, then the fixture. A live match refreshes by itself. Read **Summary**, **Scorecard** and **Commentary**.
- *Step 10, during play.* Open the **Coach** tab. See the board and **Our bowlers this week**. Tap **Signals**. Tap **Seen** on a card to hide it for yourself only.
- *Step 12, results.* After the scorer's last ball the fixture reads Provisional. Open it from **Matches**. Under **Result to confirm** tap **Confirm the result**. See "Confirmed. The match is finished." The umpire then confirms the official result, and the director of sport acknowledges it.
- *Step 13, past results.* Tap **Matches**, then **Complete**. See today's result.
- *Step 14, stats.* Tap **Team**, then **Stats**, then **Phases**. Tap today's fixture. See both innings, from today's balls.
- *Step 15, charts.* On the fixture tap **Analytics**. See the manhattan.
- *Step 16, deep links.* Open a notice from the bell, **Notices**, and follow its link.

Tick: Coach, steps 1, 3, 5, 7, 9, 10, 12, 13, 14, 15, 16 (Kearsney's coach: 1, 3, 5, 10, 13).

## Team manager

`manager.wes.1xi`, window L3.

- *Step 1, the fixture.* Tap **Today**. See the **Match day** card.
- *Step 3, pick the side.* Tap **Team**, then your side. See one boy who has not answered. Tap **Chase**. See his row. When he has answered, the button reads **Pick the side**.
- *Step 5, players.* On each boy's row tap a word: **Available**, **Doubtful**, **Unavailable**. The manager may answer for a boy. The boy's row keeps the answer.
- *Step 7, transport.* When the lift arrives, **With us** is for the coach and the manager. See the lift mark.
- *Step 13, past results.* Tap **Matches**, then **Complete**.

Tick: Team manager, steps 1, 3, 5, 7, 13.

## Assistant coach

`assistant.wes.1xi`, window L2, after the coach signs out. The kit's cast creates him (`tools/demo-cast.mjs`).

- *Step 1, the fixture.* Tap **Today**. See the fixture.
- *Step 3, pick the side.* Open the **Coach** tab. See **The side**. See that there is no **Pick the side** button: this role cannot pick the side. If it shows, log it.
- *Step 5, players.* Tap **Team**, then your side. See each boy's answer.
- *Step 7, transport.* If you are at the car, tap **With us**.
- *Step 9 and 10, live scoring and play.* Open the **Coach** tab. See the board and **Our bowlers this week**. This role may be appointed to score as a standby. He is not appointed in the kit.

Tick: Assistant coach, steps 1, 3, 5, 7, 10.

## Captain (the pupil)

`pupil.wes.1xi`, window P3, WES number 1. His own sign-in is open because his parent said yes in the kit. If it says "Your own page is closed until a parent or guardian says yes", log it.

- *Step 4, captain.* On **Home** see the captain's card: **Match day**, **The side**, **The pitch**. Tap **Open the match**. See the **Captain** section before the start: the side and the pitch. Once the match is live there is no **Captain** section; his fixture opens the match.
- *Step 5, players.* On **Matches**, tap the fixture. See **Your answer**: **Available**. See the team sheet in batting order, and your place.
- *Step 6, parents.* Open **Notices**. See the notices his parent sees about the lifts.
- *Step 9 and 10, live scoring and play.* Tap **Matches**. A live fixture opens its match page. Read **Summary**.
- *Step 12, results.* Open the match. If the page offers **Player of the Match**, tap it. See the choice. Tap **Award it** or **Not now**. If it does not, write down what the page said.
- *Step 13, past results.* Tap **Matches**. Under **Played**, see today's match.
- *Step 14, stats.* Tap **Passport**. See **Batting**, **Bowling** and **Season**.
- *Step 16, deep links.* From **Notices**, tap **See the fixture**. See the fixture before the start, and the match once it is live.

Tick: Captain, steps 4, 5, 6, 9, 12, 13, 14, 16.

## A player

Use `pupil.wes.1xi` as well: the kit holds one pupil sign-in on the 1XI. This script is the player's, without the captain's card.

- *Step 5, players.* Tap **Matches**, the fixture. See **Your answer**. Tap **Doubtful**, then **Available** again. See **Sent to the coach**.
- *Step 6, parents.* See in **Notices** that a lift for him is confirmed.
- *Step 10, during play.* Open the match. Read **Summary**.
- *Step 13, past results.* **Matches**, then **Played**.
- *Step 14, stats.* **Passport**. See **My record** and **Honours**. No team-mate's health or notes show.

Tick: Player, steps 5, 6, 10, 13, 14.

## Parent

Five parents are agreed in the kit: `parent.001` (WES 1), `parent.002` (WES 2, drives), `parent.003` (WES 3), `parent.166` and `parent.167` (KEA 1 and 2). The summary table prints each address.

- *Step 6, parents.* `parent.001`, window P4. Open **Home**. See her son's two lifts and the **Next fixture** card. Tap **Matches**. See the fixture under **Coming up**. Tap it. See the **Team sheet**. Open **Notices**. See "A seat on a lift is confirmed". Then `parent.166`: see Kearsney's side of the same.
- *Step 7, transport (the lift).* `parent.002`, window P5. On **Home** open the lift there. Tap **In the car**, **We have left**, **Handed over**. On the lift home do the same. Then `parent.001` on P4: when the lift home hands him over, tap **Confirm collected**. See "In the car · Handed over · Received".
- *Step 10, during play.* `parent.001`. Open **Home**. A **Live** card shows both scores. Tap **Open v** and the other side.
- *Step 11, spectating.* Signed in or not, `/live/<id>` shows the page.
- *Step 12, results.* Open **Home**. See **Last match** with the result.
- *Step 13, past results.* Tap **Matches**. See **Played**.
- *Step 16, deep links.* From **Notices** tap **See the fixture**. See the fixture before the start, and the match page once it is live. Tap **Mark all read**.

Tick: Parent, steps 6, 7, 10, 11, 12, 13, 16.

## Transport coordinator

`transport.wes`, window L7.

- *Step 7, transport.* Tap **Logistics**. See **Transport**. See the minibus WES DEMO 1, its driver and the seats. Open **Lifts**: see the two lifts and **Lifts, in counts**. On the day, watch the lift marks change: **In the car**, **We have left**, **Handed over**. If a lift is stuck, **Lift exceptions** lists it.
- If the bus is missing, **Book a bus**, **Add a vehicle**, **Book a trip**, **Book this trip**, **Yes, book it**.

Tick: Transport coordinator, step 7.

## Driver (the minibus)

`driver.wes`, window P6.

- *Step 7, transport.* Tap **Today**. See the trip: **Departure**, the vehicle, **Not yet departed**. When the bus leaves, tap **We've left**. See **On the road**. At the ground tap **We've arrived**. See **Arrived**.

Tick: Driver, step 7.

## Umpire

`official.wes`, window L4.

- *Step 8, pre-match.* Tap **Matches**, the fixture, then **Match details**. See yourself named in the **Umpires** row. Find the duty roster's **Scoring session** to see who is scoring.
- *Step 9 and 10, live scoring and play.* On the match page see **Scorers' books**. At an over's end, if the books differ, settle it: read the over, then tap **Pen stands**. **The check book was right** asks for a correction, which somebody else must approve. **The pen missed this ball** puts the ball in the over now being bowled, so use it only before the next over has started. In the pilot, use **Pen stands** and write the rest down. See "Both accounts agree" when they match.
- *Step 12, results.* After the coach has confirmed the result (the match is finished; that act is the coach's, not yours), open the match. If the scorers' books hold anything, settle it first. Then tap **Confirm result**, then **Confirm the result**. See "Confirmed and published." The director of sport then acknowledges it. If something is wrong, the same screen offers **Dispute** and **Query**: do not use them in the rehearsal, only look.
- *Step 13, past results.* Tap **Matches**, then **Complete**.
- *Step 15, charts.* Open **Analytics**. See the manhattan, the wagon wheel and **Run rate**.
- *Step 16, deep links.* Tap **Share**. See "Link copied".

Tick: Umpire, steps 8, 9, 10, 12, 13, 15, 16.

## Home scorer

`scorer1.wes`, window P1. He holds the pen.

- *Step 8, pre-match.* With signal, close SCRBRD and open it again, so the phone has the newest one. If the pad ever says **Update SCRBRD**, tap it; nothing saved is lost. Open the fixture on both phones at the gate, yours first and then the standby's, and leave it open. Tap **Matches**, the fixture. Tap **Enter scoring**. See the pad. At **The toss** tap the winner, then **Bat** or **Bowl**. Name the openers and the **Opening bowler**. If a bar says **Can't score yet**, tap its button.
- *Step 9, live scoring.* The pad has three steps and moves on by itself: **Shot**, **Field** (where it went), **Runs**. Or open **Pad menu**, tap **Basic Scoring**, and score one tap a ball. Tap **Dot**, **Wide**, **No ball**, **Bye**, **Leg bye** as the ball needs. For a **Wicket**, tap how out, then **Confirm out**. Pick the next batter on **Batting order**, or type a name and tap **Go**. **Undo** takes back the last thing you recorded, and the key says what: a ball, a bowler, the umpire's call. See the pill at the top of the screen read **Sent**.
- *When something odd happens.*
  - *Tapped twice:* one ball is recorded, and a bar asks "Tapped twice?". If it really was two balls, tap **It was another ball**. A shot already chosen for the next ball stays chosen.
  - *The phone's own Back:* it closes the sheet that is open, then goes from **Runs** to **Field** to **Shot**, then leaves the pad. It records nothing. Open the fixture again to carry on.
  - *The wrong batter is on strike, or the umpire signals one short:* key the runs that count, then **Pad menu**, **Batters changed ends**.
  - *You missed a ball:* key it now, before the next one, as what it was. Don't use **The umpire called over** to get past it.
  - *The umpire called over after five balls:* **Pad menu**, **The umpire called over**. Read the question, then tap **Yes, he called over**.
  - *He allows a seventh ball:* tap **One more ball in this over**, under the bowlers on the sheet that asks for the next one, then **Yes, one more ball**. If you have already picked the next bowler, it is in **Pad menu**. A line above the keys names who bowls it. Key the ball.
  - *The last over of an innings:* wait for the umpire to call over before you tap **That is right — close the innings**. If he has another ball, tap **One more ball in this over** first. If you have closed it already, tap **Undo: closing the innings**; it is there until the next innings starts or the result is confirmed.
  - *Fewer turned up than were named:* **Pad menu**, **Not eleven batting?**, tap who is not here. If your side has no list, set the number with minus and plus. When nobody is left to come in, tap **No more batters** on **Batting order**.
  - *Somebody not on the list bats:* type his name on **Batting order**. If you have said how many are batting, he is one of them. If not, and your coach named the side, he is one more.
  - The phone restarts with no signal: open SCRBRD. If it asks you to sign in, tap **Carry on scoring** on your match. When the signal returns, tap **Sign in** on the pad and see **Sent**.
- *Step 10, during play.* At each over's end see whether the books agree. If the pill reads **No signal**, keep scoring. See it fall to **Sent** when the signal returns.
- *Step 12, results.* After the last ball wait for the umpire to call over. Check the score, then tap **That is right — close the innings**. See **Match Complete**. Wait until it says every ball is sent.

Tick: Home scorer, steps 8, 9, 10, 12.

## Away scorer

`scorer1.kea`, window P2. He keeps the check book.

- *Step 8, pre-match.* Tap **Matches**, the fixture. Tap **Keep the check book**. See the check book open.
- *Step 9, live scoring.* Keep his own book of every ball. At each over's end see whether the books agree.
- *Step 10, during play.* If the pad cannot open the check book, it says "The check book could not be opened here." Tap **Check again**.
- *Step 12, results.* The check book never holds the result.

Tick: Away scorer, steps 8, 9, 10.

## Ground staff

`groundstaff.wes`, window L5. The role is the groundskeeper.

- *Step 2, ground staff.* Tap **Today**. See the day screen: today's fixtures, grouped by ground. Tap **File pitch report**. Set **Surface**, **Pace**, **Favours** and **Covers on**. Tap **File pitch report** again to save. See it saved. Tap **Fields**. Open Westville Main. See **Condition**, and **Report the pitch**. Tap **Save pitch report** to rehearse.
- *Step 8, pre-match.* On the match page, see **Pitch report** under **Match details** with your filing.
- *The rain, or a ground that is not fit.* On **Today**, a ground with a fixture today or tomorrow, not yet tossed, asks **Is it ready?**: **Ready**, **Not yet** (when he looks again) or **Can't play** (why). The screen says who is told. Any other ground has **Can't be played on**: one tap and a reason closes it until tonight, and **Open again** opens it. None of this calls a match off; the school does that.
- *His work.* Under **Your work today**, one tap on a job from his routine records it as done. **Your routine** sets or changes it. Open **The strips** and see **Which strip each match is on**.

Tick: Ground staff, steps 2, 8.

## Medical

`medical.wes`, window L7.

- *Step 3, pick the side.* Tap **Team**, then **Who's out**. See each boy as **Restricted** or **Not restricted**, with a return date. Where you may not see the injury, the page says "Availability only. The injury is not shown to you."
- *Step 10, during play.* If a boy is hurt, tap **Team**, **Who's out**, then **Record an injury**.

Tick: Medical, steps 3, 10.

## Designated Safeguarding Officer

`dso.wes`, window L7. Nothing is raised in the kit. Do not raise a real concern.

- *Step 7, transport.* On a lift, **Other (the DSO knows)** is the reason that sends a lift concern to you. Tap **Menu**, then **Raise a concern**. See **Inbox** is empty: "Nothing yet."
- *Step 10, during play.* Rehearse the route as `parent.001`: tap **Menu** (three lines, top right), **Raise a concern**, pick a kind, and send it with **Send to the DSO**, using only an invented example. Then sign in as `dso.wes` and see it in **Inbox**. Close it with **Close the concern**.
- *If a real concern is about an adult.* Open it in **Inbox**. **Stop an adult's work** says what stops and what doesn't before you press, and says plainly whether he is stopped. **Lift the stop** is on the same card, and on your own page. Nobody is told why.

Tick: DSO, steps 7, 10.

## Spectator

Nobody signs in. Window L8, a private window, and the TV.

- *Step 11, spectating.* Open `/live/<id>` (the summary table prints the address). See the match page with **Summary**, **Scorecard**, **Commentary** and **Analytics**. It follows the ball as the pen scores it. Open `/scorecard/<id>`. Open the TV's ground display (**Ground display** on the match; switch **Daylight** on or leave it off). See **This over** and **Batting**.
- *Step 12, results.* After the umpire confirms, see **Result** on the page.
- *Step 13, past results.* `/scorecard/<id>` still opens after the match.
- *Step 15, charts.* Tap **Analytics**. See **Run rate**, **Dot balls**, **Boundaries** and **Extras**, and a **Runs by sector for the side**. There is no manhattan here; that is by design.
- *Step 16, deep links.* Tap **Share**. See "Link copied". Paste the link into a new private window. See the same page.

Tick: Spectator, steps 11, 12, 13, 15, 16.

## The public

The public is not a person; it is what `/live/<id>` may show to anyone. Check it once as the spectator, and once as a stranger with no account, with the director's **Withdraw** and **Publish** in between.

- No boy is named. Boys show by position: "Batter" or "Bowler". Until a family has said yes on **Show [name] on public match pages**, no one is named.
- No photograph, no date of birth, no captain or keeper mark. "(c)" and "(wk)" show on the family's sheet and nowhere public: check.
- No manhattan; the sector wheel and the side's run rate are there.
- After **Withdraw** the page says it is not available. After **Publish** it is back.
- Low data: a slow connection turns the charts off and says so.

Tick: Public, steps 11, 15, 16.

## Four more pieces

### Grounds

- Tap **Fields**. Each ground in the list now carries a status word: "Closed", "In use today" or "Free". The old badge always said Open.
- Open a ground. Its page, `/app/grounds/<id>`, shows SCHEDULE, LAST PITCH REPORT and CLOSURES. Anyone who may read grounds sees it. Only the people who may manage the ground see controls to change it.
- Ground staff: **Today** is grouped by ground: the status word, any closure, a clash (a fixture inside a closure, or two starts under four hours apart), today's fixtures with the pitch-report form, the next fixture after today, and a link to the ground's page.
- No child's name shows. Fixtures show sides and time only.
- Roles to run it: ground staff (step 2), director (step 2), office (step 2).
- Tick: Grounds, ground staff, director.

### The drinks marker

On the pad.

- Home scorer, mid-innings: open **Pad menu**. Under "This innings", "Drinks" is in the menu. It is hidden in a super over, in a practice match and in a pilot match.
- Tap "Drinks". The score does not move. A drinks event goes into the log.
- With two scorers, when differences were waived and are still open, the flag reads "Drinks: take to the umpires" on both pads. The scorer's tap opens "Take these to the umpires".
- Tap **Undo**. It reads "Undo: drinks" and takes the break back first.
- Away scorer, with no signal: tap "Drinks". It waits on his phone ("1 to send") and goes to his check book, never to the log.
- The public page does not show the break.
- Roles to run it: home scorer, away scorer, umpire (step 10).
- Tick: Drinks, home scorer, away scorer, umpire.

### When a scorer is missing

One book is the record for both sides.

- Before the match, a line reads "Scorers: home and away", "Scorers: home · two books", "Scorers: home only · one book", "Scorers: away only · one book", "Scorers: home on record · away not yet" or "Scorers: none on record yet". It shows on the pad's set-up, the duty roster, the coach's Coach tab and the umpire's confirm screen.
- One scorer does not stop the start. The pad says "Only you are scoring today · one book. The match can start."
- With one scorer, the check book has nothing to settle and never holds the result.
- With no scorer: "Ask the office to appoint a scorer for this fixture". The coach and the paper scorebook follow. On the public page: "No live score for this match".
- Rehearse: ask the office to unlink `scorer1.kea`, then open the fixture. See "Scorers: home only · one book". Re-link and see "Scorers: home and away".
- Roles to run it: office, umpire, coach, home scorer (steps 8, 9, 12).
- Tick: Scorer missing, office, umpire, home scorer.

### Pick the side with (c) and (wk)

- Coach: **Pick the side**. See the fixture and "11 of 11 picked". The batting order is a list; move a boy by dragging the handle or tapping Up or Down. Choose the captain and the wicketkeeper from the eleven. A captain may also keep. Add a twelfth man. The twelfth man cannot be captain or keeper.
- Reserves are grouped by their answer: Said yes, Doubtful, Asked again, No answer yet, Said no, Restricted. The bowling shows as counts ("4 pace · 2 spin").
- The button now reads "Save the team sheet". Saving is publishing.
- Parent: the fixture's team sheet reads "(c)" after the captain and "(wk)" after the keeper, in batting order. Only the families of that side see it.
- Public: nothing carries the marks.
- Roles to run it: coach (step 3), parent (step 6), captain (step 4).
- Tick: Pick the side, coach, parent, captain.

## After the day

Fill the log in the rehearsal doc. For each role write what you did not see, the time, the window and the step. Then tick the Build Board's match-day section, one line per role as above.
