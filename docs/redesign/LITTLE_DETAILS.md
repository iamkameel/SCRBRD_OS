# The little details: one language

Design by Fable, 28 Dec 2026. Kameel, the same day: "Yes" to building it, the invite page first; "Scrbrd little details look great." Paths are under `apps/web/src`.

Built: set 2's invite page and empty pages (#606, commit 8b525f57), set 1 (#607, commit 99606e54), and of set 5 the picture bands (#602, #608, #610) and the empty pages (#606), and set 3 (#614, commit 48a697cda). Set 4 is not built yet. Section 7: question 1 follows the recommendation, question 3 likewise, question 2 is open.

## 1. The idea

A cricket ground is still for most of the day, and when something changes, one thing tells everybody once: a flap turns on the board, the umpire raises an arm, the coin lands. SCRBRD moves the same way: **a fact that changes turns over like a flap, a tap is answered like a signal, and everything else is rolled flat and stays where it is.** The players in the pictures are caught at the top of the shot, so the picture carries the game's movement and the page need not.

Three movements, no fourth:

| Movement | From the ground | When | Token |
|---|---|---|---|
| **Flap** | the scoreboard | a figure, a status or a short line changes while you watch | `flip` 190ms, `swift` (the existing `os-board-flip`) |
| **Signal** | the umpire | the app answers your tap | `micro` 140ms, `swift` |
| **Arrival** | walking out from the pavilion | a menu, dialog or row comes from where it was called | `control` 190ms in, `micro` 140ms out, `ease`; fades and shifts 8px at most |

`punch` stays on the landing page. Nothing loops in the app but the live dot.

## 2. The moments, ranked

| # | Moment | Who, how often | What happens | Reduce motion | Where | Answers |
|---|---|---|---|---|---|---|
| 1 | **Saved, said one way** | everyone, many a day | One line beside the button, with a small lime tick, flapping over once: "Saved", or the screen's own words. "Kept on this phone" flaps to "Sent". Stays until the next edit. Flap. | the line is simply there | new `ui/said.jsx`; replaces `views/availability.jsx:165`, `tripreturn.jsx:31`, `cockpit/ThePlan.jsx:99`, `emailHere.jsx:122`, `grounds/kept.jsx:99` | motion note 1, B15 |
| 2 | **The chosen thing takes the lime** | everyone, every screen | On the phone's bottom bar the lime bar slides to the tapped slot and the slot takes the lime wash. Any other chosen pill, row or tab: the wash fades in. Signal; the bar uses `control`. | lime is there at once | `shell/Dock.jsx:40`, `tokens.js:1099`; then rule A in §5 | match §1, B6 |
| 3 | **Menu and dialog arrive** | everyone, a few a day | The header menu drops 8px as it fades in, and leaves quicker. The desktop dialog fades up 8px. Arrival. | appear and go | `shell/HeaderMenu.jsx:207`, `ui/primitives.jsx:204` | B1, B3, B4 |
| 4 | **The bell's count flaps** | everyone, a few a day | The number turns over when it changes while you watch. Not on first load. Flap. | number changes | `shell/AppHeader.jsx:113`, `Sidebar.jsx:122` | B11 |
| 5 | **A match goes live** | coaches, parents, pupils; once a match | On the match's card, the time ("Today, 14:30") flaps over to "Live". No banner. Flap. | label changes | the card's status label, `views/MatchCentreView.jsx` list | B15 |
| 6 | **The toss lands** | scorer, once a match | When both choices are made, the sentence under them ("Won the toss, will bat") flaps over once: the coin. The next button never waits for it. Flap. | sentence is there | `scorer/toss.jsx` | B15 |
| 7 | **Loading gives way** | everyone, every screen | The grey bars fade out as the content fades in. Opacity only. Signal. | cut | `ui/primitives.jsx:367` | B13 |

Housekeeping (over the 300ms limit): `os-ball-in` (.32s) and the bars that grow over .5s to .8s (`charts.jsx:306`, `scorer/ui.jsx:358`) come down to `panel`.

**Build first: 1, 2 and 3.** Everyone meets them daily, each is small, and together they show one of each movement, so the language can be judged on one sheet before more is spent.

## 3. What stays still, and why

- **The players in the pictures.** They are already mid-shot. One that slides in or bobs becomes a cartoon, on every open.
- **The pad.** Its sheets keep closing with a cut (B2, B9): a scorer's next tap must never land on a sheet that is still leaving.
- **Rows that open** (B8) **and tab and section changes** (B5). A row's body simply appears. The chosen tab takes the lime; the content swaps at once. Sliding pages make a quick habit slow.
- **An out, a duck, a dropped place, a "no" to a match, a refusal.** Shown plainly, in the same weight as a "yes".
- **A pupil's own milestones and honours.** They appear on his page; nothing counts up or bursts.
- **Injury, medical, discipline, incident, safeguarding, consent and terms.** No picture; no movement beyond the saved line.
- **Tables and lists.** Rolled flat: no hover lift, no sliding rows. A row added or removed (B15) simply appears or goes.

## 4. Pictures

One picture to a screen: big, cut by the band's edge, bat or glove breaking the top.

**Next pages**

| Page | Player from the set | Crop |
|---|---|---|
| Calendar ("Fixture Calendar") | the keeper standing, looking up at the high ball | head to knees, ball top left over the title's end |
| Competitions | the batter with arms flung wide, bat in one hand | waist up, bat out past the band's corner |
| Skills | the back-foot pull, bat high over the shoulder | full figure, bat breaking the top edge |
| Analytics | the standing drive, ball just off the bat | chest up, bat and ball only; the ball's lines point at the title |
| A parent's and pupil's matches (`views/family/matches.jsx`) | the big crouched batter, low over his front pad | full figure, feet cut by the bottom |
| Officials | the umpire, below; plain until he is drawn | |

Fields, Logistics, Staff, Notices and News stay plain: a batter on a bus page is decoration.

**The four the set lacks.** Same hand as the seven: flat colour, dark outline, big hands and boots, no face detail. SCRBRD kit: lime shirt, cream trousers, green cap. Skin tones mixed, as on the bands now. No crest, number or name.

| Who | Pose and view | For |
|---|---|---|
| **Bowler** | Side-on at the top of his leap: front arm high, ball hand back behind the hip, back arched, front knee up, both feet off the ground. | Training's drills; later a bowling page |
| **Umpire** | Front-on, standing square, one arm straight out to the side with the palm flat: the no-ball signal, never the raised finger. Wide-brimmed hat, cream coat to the knee, dark trousers. | Officials |
| **The toss** | Two captains in different caps, three-quarter view, facing each other and both looking up; one has just flicked, thumb still raised; the coin above them at the top of its turn. Waist up. | An empty Matches page; match set-up |
| **Scorer** | Seated three-quarter at a small table, leaning forward, pencil over an open scorebook, the other hand raised flat to acknowledge the umpire. Sunhat. Seen from slightly below, so the arm leads. | The scorer's home; the scorebook importer |

**An empty page: one pattern.** A whole page with nothing on it gets: its band's picture (no second one), one line saying what is not there, one line saying who or what puts it there, and a button only when this person can do that. A card inside a page, and anything in the never group, keeps its single line. `EmptyState` gains `title`, `sub` and `action`, which also fixes Sponsors and Officials.

| Now | Rewritten |
|---|---|
| Officials: "Nothing here yet" (the bug) | **Nobody is appointed yet.** A director of sport names the umpires and scorers from the match. *Button, for those who may: Go to Matches.* |
| Analytics: "No completed fixtures for your sides that you may see — a record is derived from them, so there is nothing to derive one from yet." | **No finished matches to count.** The figures start after the first match is scored. |
| Matches: "No fixtures yet." | **No matches arranged.** The first one shows here when the school sets it. *Button, for a coach: Practice match.* |

## 5. The mismatches, as rules

- **A. Chosen is lime, everywhere.** `D.chosen` wash, `D.chosenEdge` line, primary text. Covers the bottom bar, the sidebar row, `SegmentedControl`, the innings toggle, the set-up rows, the wagon filter pills, the new-over reasons, the Officials avatar, and the Match Centre tabs (wash added to the underline). Not the toss's two colours, charts or safeguarding's checkboxes.
- **B. One button.** The two `Btn` copies become one. The page's one filled button is lime, a pill, 48px on a phone, in Syne. So the invite page's grey Join and the green main buttons (driver's trip, invite resume) turn lime. Green stays for "live", a status.
- **C. A choice is a pill.** Picking one of up to four (toss, reasons, no-school options, the demo button) is a 48px pill in DM Sans 16. A row in a list stays a row. `SegmentedControl` rises to 44px.
- **D. One page heading.** A page opened for the cricket has the band; every other page has one plain Syne 24 title. `SectionHeader`'s bar is pitch green everywhere; its nine colours say nothing. "Fixture Calendar" is drawn once.
- **E. Cobalt goes.** The chase target and the winner's name are plain board figures; the dead `.tab-active` rule is deleted.
- **F. The invite page is a front door.** `auth/JoinLink.jsx` gets the dusk top with the turning logo, as sign-in has.

## 6. Sets for Sonnet

Sets 1 to 3 restyle some `scorer/` files, no event changed; the lead routes them.

| Set | What | Done when, on a phone |
|---|---|---|
| **1. Chosen** | Moment 2 and rule A | Tap each bottom-bar slot: the lime bar slides, the slot is lime. Squad's segments, the innings toggle and a set-up row show the same lime, night and day. |
| **2. The front door** | Rules B, C, E, F | Open an invite link: dusk top, logo turns once, Join is lime. Ten pages, one filled lime button each. No blue gradient on the target or the result. |
| **3. Flaps** | Moments 1, 4, 5, 6 | Save availability, a trip return and a plan: the same line turns over beside each button. A notice sent from a second phone flaps the bell's number. Under reduce motion, all of it simply appears. |
| **4. Arrivals** | Moments 3, 7 and the housekeeping | Open and close the menu ten times fast: it never sticks. Loading bars fade into content with no flash. |
| **5. Pictures and empty pages** | §4 and rule D | Five new bands at 320 and 1366, night and day: no figure covers the title or the button. Officials and Sponsors, empty, show their own two lines. Injury and Safeguarding are unchanged. |

## 7. Questions for Kameel

1. **Syne on the lime button.** The design direction keeps Syne for the logo and titles, yet the lime buttons you approved today are in Syne. *Recommend:* make that the rule: Syne on the one lime button, DM Sans on every other control.
2. **Who draws the four missing people?** The seven are licensed, not owned, from one hand. *Recommend:* commission one illustrator to draw the four to match, owned by SCRBRD, from the briefs in §4. Generated ones risk the stiff, mismatched look you turned down this morning.
3. **Fields and Logistics have nobody.** A groundsman behind a roller and a bus being loaded would suit them: six new drawings, not four. *Recommend:* leave both plain this round; add the two only if the first four come back right.
