# Pilot match day runbook

The pilot is two matches, on dates the school sets: read `PILOT_PLAN.md` first (Kameel, 24 Dec 2026). The staff's phones are set up before then, on one afternoon: `VISIT_RUNBOOK.md`.

Match 1 is in the second half of February 2027 or later. The date is on the day sheet. Westville Boys' High School v [opponent]. One fixture scored on the app and shown on the pavilion screen. Solo run 2, the production verify and the go/no-go come before it.

Fill in before the day: [date], [opponent], [match link from Matches]. The people to call are under Who to call.

Every button name below is written as the app shows it. The scorers' own one-page guide is `docs/pilot/SCORER_HELP.md`.

---

## Who to call

These are roles, not names. The numbers for each role are on the printed card each scorer carries. They are not in this repository.

| role | for |
|---|---|
| the match-day lead | the pill says **For review**; the server or database is down; the app shows something it should not; a phone is lost; whether to import after play |
| **the school office** | **Waiting for your school**; no scoring button on an account |
| Kameel, by phone, until stumps, or the school's named person: the office (**School Admin**) or the **Director of Sport** | a sign-in code where Google does not work: a new scorer, a dead phone, a take-over, or a sign-in that has lapsed. At the school it is **School**, **People**, then **Sign-in code** on the scorer's row |
| the second reader | a compromise decision when the lead is the subject or is busy on the field; the person the lead phones at T + 1 hour |
| the standby scorer | the handover; the paper book if the first phone dies |

---

## The day before

### Check the server

1. Open `https://app.scrbrd.co.za/api/health` in a browser. The free service sleeps when idle, so the first answer can take up to a minute; open it 30 minutes before the toss.
2. It must show `"ok":true` and `"db":"ok"`.
3. It must show `"public":"on"`. If it says `off`, the pavilion screen cannot work. Public pages stay off until the information officer has confirmed `docs/policy/PUBLIC_DATA.md` in writing. The switch is in the app: a platform account opens `/app/platform`, the **Public pages** part, and presses **Switch the public pages on** (or **Switch the public pages off**); every change asks for a reason and lands in the **Control log** on the same page. The `PUBLIC_PAGES` environment variable is only the deploy-time guard the platform team uses as a fallback (`DEPLOYING.md`, "Turning the public pages on"); both must say on.
4. `"auth":"token_only"` is right for the pilot. `"auth":"dev_login_enabled"` means a test server.

### Take the backup

The evening before, Kameel takes a backup on SCRBRD's Mac: [MATCH_DAY_BACKUP.md](MATCH_DAY_BACKUP.md). If it fails, the match goes on and the paper scorebook is the record.

### Who switches what

- A school's own switches for its modules are on its **Modules** screen; each change asks for a reason of 10 characters or more and is logged.
- The platform's switches, and its log of every change, are at `/app/platform` (the **Control log** part).
- On match day the school's own director of sport or sports admin publishes its fixtures, not the platform: "on Saturday's pilot, the school's own director of sport or sports admin publishes its fixtures, not the platform" (backlog, 2 Dec 2026, evening). A platform account, or a support session, never publishes or withdraws a school's fixtures.

### Phones and accounts

1. Charge both scorers' phones and restart them.
2. Each scorer opens `https://app.scrbrd.co.za/app` on their own phone (the home page at `https://app.scrbrd.co.za` has a **Log in** link to it). They tap **Continue with Google**. That is the way in: it is checked for both scorers at the visit, and again at the gate. If it fails, Kameel or the school's named person (see Who to call) gives a code: they type their email and the code in **Sign-in code** and tap **Sign In**. A code works once and expires.
3. If the screen says **Waiting for your school**, the office has not linked that account yet. Ask the school office.
4. Tap **Matches** (in the menu, or on the bottom bar of a phone). The fixture must be listed. The pad opens 30 minutes before the start, never earlier: until then the fixture says when, and has no button. Then its button reads **Start scoring**; once live it reads **Resume scoring**. If it says neither, that account is not offered scoring: tell the school office.
5. Rehearse on a practice match, not the real fixture: **Practice match** on Matches, then **Start practice match**. A ball is three steps, and the pad moves on by itself: **Shot**, **Field** (where it went), **Runs**. Tap a step to change it, or to skip one. Score a few balls, a **Wicket** and an **Undo**. A practice match stays on the phone and is never counted. To hear each ball read back, switch on **Say each ball** in the **Pad menu**: it says the ball and the score, never a name. The speaker button at the top of the screen is the same choice: **Off**, **Taps** (a sound for each ball), or **Taps and voice**. The voice is downloaded once, the first time it is chosen, so choose it on the school's wifi before the day; after that it needs no signal. Try it on the phone that will score: **Play a test sound** and **Say something** are there, and say why a phone is silent.
6. **Do not** score balls on the real fixture before the match.

### A first-aider for one match

Only if the school wants one. The director of sport or sports administrator puts an adult on, two at most. Where the school has only one of those two, or none, the principal may too. Injuries must be switched on, and the safeguarding officer must first agree to one page, under **Safeguarding**: **Read the page**, with the school's own sentence on a knock to the head.

On the fixture's **Match details** tab: **First-aider**, then **Put one on**. It needs a name, the email they sign in with, and a first-aid certificate the school has seen that covers the day. Their screen opens two hours before the start and shuts two hours after play. They read both team sheets and record a boy of your school who is hurt. No phone numbers, no health details.

A pupil may be one, playing or not: **A pupil with a first-aid certificate**, with their own sign-in open. While they play, the adult with them has the phone. Under eighteen, choose **The adult with them, off the field**, who can't be umpiring or scoring. The parents are told, and can say no on their Home. Without that adult the pupil's screen stays shut.

Where a side's only coach is down to umpire or score, SCRBRD asks the coach and you, the day before: who looks after the side? Tap a name on Today, or **Somebody who isn't on SCRBRD**. That adult records a boy who is hurt.

### Pavilion screen

1. Someone who may publish Westville Boys' High School's side (the director of sport or the office) taps the fixture's card on Matches, then **Match details**. Under **Public page** they tap **Publish** for the home side. If Westville Boys' High School is the away side, the home school publishes its own side.
2. A **Ground display** section appears in three steps, with **Copy the display link**, **Open it here** and a QR code. Switch on **Daylight**, **Long panels (24 seconds)** or **Reduce motion** if wanted. The choices travel in the link.
3. Open that link in the pavilion screen's browser: [match link from Matches]. Nobody signs in on it and nothing on it can be pressed.
4. Before the toss it shows **Before the toss** and "The board opens with the first ball."
5. If it says "This page is not available", the link is wrong or the match is not public (the side is not published, or public pages are off).
6. Test the Wi-Fi where the screen sits.

---

## Two hours before play

1. Agree who scores first and who stands by.
2. At the gate, where there is signal, both scorers check they are signed in: **Continue with Google** first. If it fails, get a code now, from Kameel or the school's named person, not at the toss.
3. The first scorer opens the fixture from **Matches** (**Resume scoring** or **Start scoring**). If no toss is recorded, the pad shows **The toss**. Answer it only when the umpires have told you the result: the side batting first opens the innings and that cannot be undone on the pad.
4. Open the fixture on both phones at the gate and leave it open. The standby opens it second. Their pad should open on one screen saying someone is scoring this match on another phone, with **Enter the handover code** and **Watch the score**, and no toss. Leave it. With no signal it stays as it is. If it says **Another phone was scoring this match** with **Take over scoring**, do not press it: the scoring phone is still the scoring phone unless the lead says it is dead (see "If the scoring phone dies").
5. Check the pavilion screen still shows **Before the toss**.
6. Open the health address again.

---

## During play

### First ball

1. The first scorer answers the sheets: the toss, the openers, **Opening bowler**. If an amber bar says **Can't score yet**, its button opens the sheet that is missing.
2. The sync pill at the top of the screen should say **Sent**.

### Through the innings

- The pavilion screen shows only what has been sent. If the pill says **No signal** or **On device**, the screen is behind until the balls go.
- At the end of each innings the check sheet opens. Compare it with the umpires' book, then tap **That is right — close the innings**. If it is wrong, tap **Take back the last ball**. After the first innings tap **Start 2nd Innings →**.
- A handover needs signal on both phones, because arming and claiming both call the server. The sheet will not arm while balls are unsent or a ball is half entered. Do it between balls, ideally at the end of an over. The steps are in the scorers' guide: **Hand over**, **Hand over scoring**, the six-digit code, **Enter the handover code** (**Take over** on a phone that scored this match before), **Claim this match**, then the second scorer types the physical scoreboard's figures and taps **Confirm and take over**. If the page was reloaded at the ground, **Hand over scoring** asks the scorer to **Sign in** first.
- If a thumb lands twice on a run or **Dot**, one ball is recorded and a bar asks "Tapped twice?". If it really was two balls, tap **It was another ball**.
- The phone's own Back closes the sheet that is open, then goes from **Runs** to **Field** to **Shot**, then leaves the pad. It records nothing and loses nothing: open the fixture again to carry on.

### Rain or bad light

1. The scorer taps **Pad menu**, then **Play stopped**, picks **Rain**, **Bad light**, **Wet ground** or **Other**, and taps **Stop play**. The keys grey out. The pavilion screen shows **Play stopped**.
2. To restart, the scorer taps **Resume**, types the umpires' overs (and the target in a chase), and taps the button at the bottom of the sheet.
3. If play cannot restart, the scorer taps **End innings (rain)**. In a chase the sheet asks for the umpires' par score.

---

## If something goes wrong

### Pill says Refused

The server turned some balls down. They stay on that phone and still count on its board.

1. Tap the pill. The sheet **Refused by the server** lists each ball with the reason.
2. If the sheet says what to name first (a bowler, the next batter), name them on the pad, then tap **Record again**.
3. Tap **Discard** only when the scorer and the umpires' book agree the ball was wrong.

### Pill says For review

The server held balls sent under a token the phone no longer held. They are not in the scorebook. A supervisor decides on each one. Call the match-day lead.

For the pilot (Kameel, 30 Oct 2026) the lead taps **Discard** and the scorer records the ball again on the pad, in its place, unless it is the last ball (or balls) of an innings. A released ball is written at the end of the log, after everything scored since, and counted for whoever is batting and bowling there; the review panel says so.

### Pill says N not recorded

The match was called off or finished, and balls were tapped after that. The pad has closed: the keys are off and it says so. Those balls are not in the scorebook. They are held with the match-day lead for review, the same review as **For review**: the lead taps **Discard** on each one. The scorer's only way on is the button beside the words, which takes them out of the scorer.

### No signal at the ground

1. Scoring carries on. The pill says **No signal** or **On device**, and the balls are saved on the phone.
2. If the page reloads or the phone restarts, the pad reopens with its score. If a bar says **Sign in**, tap it and sign in again. Google first; if it fails, get a new code from Kameel (the number is on the day sheet) or the school's named person.
3. When signal returns the balls send by themselves. Wait for **Sent**.
4. There is no handover without signal.

If the signal is back but the pill does not move, see 'The server or the database is down'.

### A bar says another device holds the match

- A screen saying who is scoring this match on another phone, with **Enter the handover code**, **Watch the score** and **Check again**: another phone holds it, and this one has nothing of the match. Do not score on both. A scorer's phone says **Someone else** where it is not given the other scorer's name.
- **Someone else is scoring this match** with a **Try again** button: another phone holds it, and this phone has balls of its own (listed). Do not score on both.
- **Another phone was scoring this match** with **Take over scoring**: the scoring phone has gone quiet for over a minute and a half. The bar shows when the server's last ball came in. Press it only when the lead has said the scoring phone is dead. Nothing is taken until it is pressed, and the take-over is recorded.
- **Another device has taken over scoring this match**: the match is on another phone now. This phone sends nothing more, and the bar lists the balls it kept. Show them to the lead. **Score on this device** works only after the other phone has stopped.
- **This match was scored on another device while this one was not sending**: the two phones both scored. The bar lists this phone's balls the server lacks, and they are already saved aside on the phone. Tap **Send them to the lead**: they go **For review**, never straight into the scorebook, and this phone then shows the server's log.
- **Score on this device**: another device scored since this one last held the match, and the pad is showing the server's log.

The scoring phone keeps its screen awake while it holds the match, where the phone allows it. Keep it on charge anyway.

### The pavilion screen

- **Last updated** followed by a time and "reconnecting", bottom right: the screen has lost its connection. Check the pavilion Wi-Fi.
- The screen says **This display is no longer available.** The side has been withdrawn from the public page.

### The server or the database is down

Signs: the pill stays **No signal** or **On device** although the phone has signal; the health address does not answer, or shows `"db":"unreachable"`; the pavilion screen says "reconnecting".

1. Keep scoring on the pad. Every ball is saved on the phone before it counts. Nothing is lost while the phone works. Do not reload, clear the match or sign out.
2. The paper scorebook is kept as always, ball by ball. Today it is the second record: check it against the pad at the end of every over, not only at the innings.
3. No handover while the server is down. If the scoring phone dies, the standby does not claim the match. From that ball the paper book is the only record; the standby writes the time and the over on it and scores on paper. When the server is back, follow "If the scoring phone dies" below: the paper balls are typed into the pad, in order, before play moves on.
4. Tell the match-day lead. The lead decides nothing during play except whether to suspend the service deliberately (see "The app shows something it should not"). Play goes on.
5. When the server returns the balls send by themselves. Wait for **Sent**. The pavilion screen catches up on its own.
6. After the match the lead opens the scorecard and compares it with the book. If every ball is there, nothing more is done. If balls are missing from an innings that was scored live, they are typed into the pad from the book, in order (as below); the scorebook importer refuses any innings with a live ball in it. The importer is only for an innings that has no live ball at all (the whole innings on paper), typed by hand (the reader stays off), and the imported balls carry their source. Either way the lead writes a register entry.

### If the scoring phone dies

Decided by Kameel, 30 Oct 2026, for the pilot. There is no import into the middle of a live innings.

1. The lead decides the scoring phone is dead (flat, broken, lost). Until then nobody takes over.
2. The standby opens the fixture. If their phone is signed out, they tap **Continue with Google**. If that fails, Kameel (by phone until stumps, decided 30 Oct 2026; the number is on the day sheet) or the school's named person gives them a sign-in code. After a minute and a half without the scoring phone (if the pad still says who is scoring on another phone, tap **Check again**), the bar says **Another phone was scoring this match** and when the server's last ball came in. The standby taps **Take over scoring**. (If the lead has force-released the match, the pad takes it at once.)
3. The standby's pad says **You are scoring this match now** and the time of the server's last ball, with the board as the server has it. Compare that ball with the paper book.
4. Any balls in the book after it are typed into the pad, one by one, in order, before the next ball is bowled. Then tap **Checked**.
5. If the dead phone comes back later, it says **Another device has taken over scoring this match** and lists the balls it kept. The lead compares them with the book; they are already typed in from the book, so nothing more is sent from it.

### The app shows something it should not

Another school's boy's details, a name on the pavilion screen where a position should be, a date of birth, anything that is not yours to see.

1. Do not photograph it, screenshot it or forward it. Note the time and which screen.
2. Tell the match-day lead at once. The lead can take the public page down (**Withdraw**) in a minute and every public page off in a few. The match goes on on the pad.
3. The lead writes a register entry; the information officer and the second reader decide within 24 hours whether families are told.

### A phone with the app signed in is lost

1. Tell the match-day lead at once. The lead or the school office disables that account and signs it out everywhere.
2. If it was the scoring phone, the lead force-releases the match so the standby can claim it. Balls that had not been sent are on paper only; the standby types them into the pad from the book, in order, before carrying on (see "If the scoring phone dies").
3. The register entry says whether the phone was locked, when the account was disabled, and what was on it.

---

## After the match

1. After the second innings the scorer's screen says **Match Complete**. The scorer stays until the pill says **Sent**, moving to where there is signal if needed.
2. During play only the pad's own end of the second innings marks the match complete (Kameel, 30 Oct 2026). Nobody records the result anywhere else (**Match details**, the office) until both phones say **Sent**. A pad that still had balls when a result was recorded sends them **For review** when it next has signal, and lists them; they never go into the finished scorebook.
3. In the Match Centre tap the fixture's card, then **Scorecard**, and compare with the umpires' book.
4. The public page is at the link in the **Public page** panel: [match link from Matches]. Only players whose family has consented are named; everyone else is shown by position.
5. To take the public page down, tap **Withdraw** in the same panel.
   Once every phone says **Sent**, Kameel takes the second backup ([MATCH_DAY_BACKUP.md](MATCH_DAY_BACKUP.md)).
6. The result is made official in two steps (Kameel, 2–3 Dec 2026). The match's appointed umpire confirms it in the Match Centre, and it is published as **Provisional**: the public keeps that word until the school's director of sport acknowledges it. The director then has 48 hours from the end of the match to acknowledge it or query it. After 48 hours staff read **Pending**, the public still reads **Provisional**, and the director gets one reminder a day, sent between 08:00 and 20:00, until nothing is outstanding. A scorer never confirms; a scorer scores.

---

## Checklist for match day

- [ ] Health address shows `"ok":true`, `"db":"ok"`, `"public":"on"`
- [ ] Both scorers signed in with Google, and the fixture and its button are there
- [ ] The school's person who gives sign-in codes named on the day sheet
- [ ] The team sheet saved: the coach taps **Save the team sheet** before leaving the screen
- [ ] Both scorers rehearsed on a practice match
- [ ] Home side published and the pavilion screen shows **Before the toss**
- [ ] Pavilion Wi-Fi tested
- [ ] Phones charged
- [ ] The roles under Who to call known to both scorers, and the numbers on the printed card

### For solo run 2 and the production verify (before the go/no-go)

- [ ] With the API stopped (or suspended on Render), score six balls on a practice match: the pill says **No signal** with the count, not **Refused**; on resume they go to **Sent**.
- [ ] With the API up and the database string wrong (a test server), the same: the server's 5xx leaves balls waiting on the phone, never **Refused**.
- [ ] The public pages switched off and on again from `/app/platform` (**Switch the public pages off**, then **Switch the public pages on**, each with a reason; `PUBLIC_PAGES` is the platform team's fallback): the pavilion page 404s, then returns, within a few minutes; note the time it took.
- [ ] `account_set_active(false)` on a test scorer mid-practice: the pad stops sending and holds; enabled again and signed in, it sends.
- [ ] A parent's question "who read my child's record" can be answered from "On the record: who read what" by the office in under five minutes.
- [ ] The register template is on the lead's encrypted disk; both scorers hold the card; the second reader knows they are it.

---

## Open for Kameel

- Who publishes at each pilot school, and who acknowledges results: Open, not decided. On the day, the director of sport or the sports admin publishes the school's fixtures (the platform does not). Which of the two does it at each pilot school is for Kameel to name.
- Two holders of `result.confirm` at each pilot school: Open, not decided. Each pilot school needs two holders of `result.confirm` (for example the director of sport and the principal). Kameel is to say who the two are at each school.
