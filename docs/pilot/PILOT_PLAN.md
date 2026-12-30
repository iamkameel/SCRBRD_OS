# The pilot: two matches

Agreed with Kameel on 24 December 2026. The school is Westville Boys' High. The pilot is free. The school's yes sets every date.

**What the pilot answers:** can a real school run a match day on SCRBRD, from the fixture to the official result, with every boy's figures right?

We know the app can score a match. It was rehearsed end to end on the demo with invented people (`MATCH_DAY_REHEARSAL.md`), and the same day runs in our checks. Real people, real phones and a real ground are what is left.

## The two matches

| | Match 1: inside the school | Match 2: the full day |
|---|---|---|
| Who | Westville 1st XI v 2nd XI | Westville v another school |
| Whose yes | One school | Two, and both load their lists |
| Tests | Lists, sign-in, parents' agreement, picking both sides, scoring, a handover, the result, every boy's record | All of that, plus availability, notices, the visitors' side, umpire, captain, pavilion screen, public page, transport |
| Public page | Off | On, boys shown by position unless their family said yes |
| Overs | 20 a side | What the schools normally play |

Two to three weeks apart, so what match 1 finds is fixed before match 2.

## What goes in, and what waits

Decided by Kameel on 30 December 2026: SCRBRD declares on 15 January.

Finished before match 1:

1. The safeguarding officer's stop, the match charts, and a wide that says what it scores.
2. My profile for every role, with a player's whole career.
3. Match day and getting boys in: the pad opens 30 minutes before the start, umpires, first-aiders, sign-up day, a boy with no email address, a parent who signs up a child from home, and who can see one boy's detailed shot data after a match.
4. A full dress rehearsal: a whole match day, played by every role on a phone.

After the pilot: the newsfeed for each role, fitness tests, the playing areas' charts, and session by session.

From 15 January a new idea goes on the list for after the pilot, unless without it a match can't be scored or a child is at risk.

## What is tested, step by step

**Must** fails the pilot if it doesn't work. **Real** is used for real, with the school's usual way beside it.

| Step | Match 1 | Match 2 | If it fails on the day |
|---|---|---|---|
| Staff, boys and parents loaded and signed in | Must | Must | No match on the app until it is right |
| A parent has agreed for every boy who plays (a signed form counts) | Must | Must | That boy is not put on the app |
| The fixture made | Must | Must | The office makes it that morning |
| Availability asked and answered | – | Real | WhatsApp group; the team manager enters the answers |
| Both sides picked by their own coaches | Must | Must | The scorer types the names; the records are put right after |
| Notices | – | Real | WhatsApp group |
| School bus or minibus | – | Real, if there is a trip | The school's own list |
| Toss, every ball, both innings | Must | Must | The paper scorebook |
| One handover to a second phone | Must | Must | The paper scorebook, then the runbook |
| Second scorer's check book | Real | Real | One scorer; the match goes on |
| Coach's view, captain's view | Real | Real | Nothing: the match goes on |
| Pavilion screen and public page | – | Real | The ground's own scoreboard |
| Result confirmed by the umpire, acknowledged by the director of sport | Must | Must | It stays provisional until it is |
| Every boy's figures | Must | Must | Corrected against the paper book |

**Left out of both:** parents driving other people's children (it needs the school's own policy first), brands, the AI features, ID numbers, and boys' medical details from any list.

**The paper scorebook is kept, ball by ball, at both.** It is the backup and the measure.

## What has to be true first

Before any list is loaded:

- [ ] The principal's yes, in writing
- [x] The backup drill green (24 December 2026)
- [x] The database connection encrypted (24 December 2026)
- [x] SCRBRD on its own web address: `app.scrbrd.co.za` (24 December 2026)
- [ ] The second sign-in step live for the office, principal, director of sport, DSO and medical staff: the visit, `VISIT_RUNBOOK.md`
- [ ] The school has two DSOs
- [ ] The school's information officer has agreed, in writing, that a parent reads her child's conduct record in the app (Kameel, 21 Oct). If not, that one permission is taken off first

Before match 1:

- [ ] The export read by the office and the DSO against the school's court orders and family instructions, before it is uploaded (`PILOT_LOAD.md`, "Linking parents")
- [ ] Staff, boys and parents loaded (`PILOT_LOAD.md`), read back by the office and the DSO
- [ ] Every listed parent who has signed in with Google is let in by somebody who did not list her: the principal, the director of sport or a colleague at the office, on People, after phoning her
- [ ] Each Friday, the principal or the DSO has read the parent links nobody has read yet (**Parent links to read**)
- [ ] Every boy playing has a parent's agreement
- [ ] Two scorers have each scored a practice match and done one handover
- [ ] Two people who can confirm a result, named
- [ ] Kameel has taken one backup on his own Mac, and it restored (`BACKUP_RESTORE.md`, section 2)
- [ ] The readiness check green (`tools/demo/matchday-check.mjs`)
- [ ] Go or no-go, Kameel's, the day before

Before match 2, as well:

- [ ] Everything match 1 marked "before match 2" is fixed
- [ ] The other school's yes, its two DSOs and its lists
- [ ] The second-scorer switch on for the fixture, and the visiting coach has named the side. Without both, the scorer only has typed names and the visitors' figures don't reach their own records
- [ ] Email or phone alerts working. Today a parent sees a notice only by opening the app
- [ ] The Render plan looked at again (Kameel, 23 Dec: held on the free plan for cost)

## The timetable, from the school's yes

| When | What |
|---|---|
| Week 0 | The school's yes. The other school is asked now: it takes longest |
| Week 1 | School set up; office, principal and DSOs signed in; lists loaded |
| Week 2 | Parents sign up and agree. Scorers practise |
| Week 3 | **Match 1.** Review within two days |
| Week 4 | Fixes. The other school loaded |
| Week 5 or 6 | **Match 2.** Review within two days |

These are estimates. A yes in mid-January puts match 1 in the second half of February at the earliest, and match 2 in March. Parents agreeing is the step most likely to slip.

## The two days after each match

1. **Check every boy against the paper book:** runs, balls, fours, sixes, how out, overs, runs conceded, wickets, catches. Both sides. Somebody who did not score reads the book aloud.
2. **Ask everyone who used it three things:** what stopped you, what did you do outside the app, would you use it next Saturday?
3. **Sort every fault:** stop now (a child's details, a wrong record), before match 2, or later.

## Pass or fail

The pilot passes when, after match 2:

- every ball and every boy's figures match the paper book, or the difference is explained and corrected in the app;
- nobody saw a child's details they should not have;
- no ball was lost at a handover or without signal;
- the result went from the last ball to official without our help;
- the coach, a scorer and the office each say they would use it again.

**We stop using the app at once,** and the match goes on with paper, if a child's details show to the wrong person or the score can't be trusted. `PILOT_DAY_RUNBOOK.md` says who does what.

## Still Kameel's to decide

1. Which school for match 2.
2. Email or phone alerts first. Email is recommended: Postmark is already chosen (11 Dec), and it reaches a parent who hasn't installed anything.
3. The two people at each school who can confirm a result, with the school.
