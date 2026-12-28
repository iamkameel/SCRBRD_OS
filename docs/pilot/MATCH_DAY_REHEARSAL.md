# Match-day rehearsal on the demo copy

One person plays one whole school match day, every role, on the demo copy (`scrbrd-demo`, `DEMO_COPY.md`): Westville 1XI v Kearsney 1XI at Westville Main. Kameel's date: [date of the match]. Everyone is invented and every address ends `@example.invalid`.

Two files do the work:

| File | Where it goes | What it does |
|---|---|---|
| `tools/demo/matchday.mjs` | the **demo** only | makes today's fixture, with every role ready |
| `tools/demo/matchday-check.mjs` | the demo **or production** | reads whether a school is ready, step by step; writes nothing |

## 1. Make today's match (the demo)

On a computer with the repository and Node, on the morning of the day:

```sh
node tools/demo/matchday.mjs matchday.sql                 # today, the next whole hour at least 30 minutes away, 20 overs
node tools/demo/matchday.mjs matchday.sql --at 15:00 --overs 5
node tools/demo/matchday.mjs matchday.sql --date 2026-12-16 --at 14:00
```

Check that the dashboard says `scrbrd-demo`, then paste `matchday.sql` into the SQL Editor and run it. One transaction: it all goes in, or nothing does. It can be pasted every day; each paste makes a new fixture. Five overs a side plays in about an hour.

It needs the demo cast first (`SOLO_TEST.md`, "Before you start": `demo-players-330.sql`, then `demo-cast.sql`). It refuses, changing nothing:

- on a database that holds any account outside `@example.invalid` (Kameel's marker of 7 October: the demo holds no real person; production does);
- without the 330 invented players or the demo cast, which are only ever pasted on the demo;
- before db/85 or db/183;
- for a start that is past or under 20 minutes away;
- when Westville Main is booked then (the error names the fixture in the way; give another `--at`).

The paste makes one lasting change as the owner, outside the fixture: `GRANT scrbrd_app TO current_user` (matchday.mjs, about lines 172 to 178; cast-extra.mjs, about lines 108 to 114, for the standalone paste). It is needed because every write then runs under `SET LOCAL ROLE scrbrd_app`, and the owner may only drop to that role once it holds the grant. It is skipped if already held, and it is not rolled back with the fixture.

`tools/demo/local-330.mjs` is for a database on your own machine only: it writes a stand-in for `demo-players-330.sql`. The match-day kit needs two files first: `demo-players-330.sql` (file 10 on the demo copy kit, not in the repository; on a local database, `node tools/demo/local-330.mjs <out.sql>` stands in for it) and `demo-cast.sql` (file 11 on the kit, or `node tools/demo-cast.mjs demo-cast.sql`).

The last table it prints is the summary: the fixture's id and start, the match page's address, and each role's sign-in. Keep it open on the day.

What one paste makes, each act signed in as the person whose job it is, through the app's own function or statement:

- the five sign-ins the cast lacks (ground staff, sports admin, fitness, media, analyst), only if missing;
- the fixture (dos.wes), the weather (dos.wes), the check book switched on at Westville (the platform account);
- Westville Main's condition and today's pitch report (groundstaff.wes);
- five parents agreed under the current terms (popia-2026-01): the parents of WES numbers 1, 2 and 3 and KEA numbers 1 and 2;
- the captain's own sign-in opened by his parent's yes, where db/169 held it closed;
- every boy of both 1XIs answered but the last by squad number: numbers 1 to 11 yes, then no, unsure, no; the five parents answer for their own sons, each team manager for the rest;
- both XIs named, numbers 1 to 11, by each side's coach; a captain (number 1) and keeper (number 5) only once db/192's sheet columns exist;
- an umpire (official.wes) and two scorers (scorer1.wes holds the pen, scorer1.kea keeps the check book), appointed by dos.wes; the office links the umpire's and the home scorer's duties;
- two lifts driven by WES number 2's parent, there and home, each with a confirmed seat for numbers 1 and 3;
- the minibus WES DEMO 1 with driver.wes;
- each side published by its own director of sport, so the public page shows.

## 2. Is a school ready? (the demo and production)

```sh
node tools/demo/matchday-check.mjs check.sql --school WES
```

Paste `check.sql` on either database. It is one SELECT: it writes nothing and shows only counts and yes or no, never a name. It answers the sixteen steps below as ready or NOT READY, with the reason (a switch off, a migration not in the ledger, nobody holding a role). It cannot see the service's settings: `/api/health` says whether `PUBLIC_PAGES` is on.

## 3. Who signs in as what

Sign in with the address, the code left blank. Use a private window, or another browser profile, for each person you keep open at once.

| Role | Address |
|---|---|
| Director of sport, Westville | `dos.wes` |
| Director of sport, Kearsney | `dos.kea` |
| Ground staff, Westville | `groundstaff.wes` |
| Coach, WES 1XI / KEA 1XI | `coach.wes.1xi`, `coach.kea.1xi` |
| Team manager, WES 1XI / KEA 1XI | `manager.wes.1xi`, `manager.kea.1xi` |
| Captain (pupil, WES number 1) | `pupil.wes.1xi` |
| Parents, WES numbers 1, 2 (drives), 3 | `parent.001`, `parent.002`, `parent.003` (the summary prints the addresses) |
| Parents, KEA numbers 1 and 2 | `parent.166`, `parent.167` |
| Transport coordinator, minibus driver | `transport.wes`, `driver.wes` |
| Scorers: the pen, the check book | `scorer1.wes`, `scorer1.kea` |
| Umpire | `official.wes` |
| Office, principal, DSO, physio | `registrar.wes`, `principal.wes`, `dso.wes`, `medical.wes` |
| Sports admin, fitness, media, analyst | `sportsadmin.wes`, `fitness.wes`, `media.wes`, `analyst.wes` (and `.kea`) |
| Spectator | nobody: `/live/<fixture id>` signed out |

## 4. The day, step by step

"Walked" means `tools/smoke-browser-matchday-kit.mjs` drove that line in a browser on 11 December.

Checked in CI since 16 December, by `tools/smoke-browser-matchday-kit.mjs` (the Browser walks check), on one fixture the kit makes, every role in a browser of its own. It does each role's act in the order of `MATCH_DAY_SCRIPTS.md` rows 0 to 36, thinly, one or two checks an act. What the kit has already made is read, not redone: the ground's condition and pitch report, the umpire named, Ready for the day, the lifts and the minibus. Where the scripts' row 29 gives the umpire Confirm result, the walk has the coach confirm the result first (the app offers that to the home side's coach, director of sport or sports administrator), and the umpire then confirms the official result. After 23:33 South African time the fixture is the next day's, and the walk skips the check book, which is a fixture's only on its own day. By hand, `--out <dir>` keeps a screenshot a step.

1. **Fixture.** dos.wes: the fixture is on his Match Centre (the kit made it). dos.kea: the same fixture, from the away end. Coach.wes.1xi: his Match day card on Today (walked).
2. **Ground staff.** groundstaff.wes: the ground's condition and today's pitch report, already filed; change either to rehearse.
3. **Pick the side.** coach.wes.1xi: the side is named; **Pick the side** again to rehearse. coach.kea.1xi: Kearsney's. manager.wes.1xi: the one boy who has not answered, under **Chase**.
4. **Captain.** pupil.wes.1xi: his captain card on Home, and the Captain section on the fixture before the start: the side and the pitch (walked).
5. **Players.** pupil.wes.1xi: his answer (**Available**), the team sheet and his batting place, on the fixture.
6. **Parents.** parent.001: the fixture in Matches, her son's two lifts on Home, the notices (walked). parent.166: Kearsney's side of the same.
7. **Transport.** parent.002: her two lifts; on the day **In the car**, **We have left**, **Handed over** (walked). parent.001: **Confirm collected** when the lift home hands him over (walked). coach.wes.1xi: **With us** for the lift there. driver.wes: the minibus trip on his day screen (walked). transport.wes: the bus.
8. **Pre-match.** official.wes: the fixture on his match page, named as umpire (walked). scorer1.wes: **Enter scoring**, the toss on the pad (walked). scorer1.kea: **Keep the check book** on the match page.
9. **Live scoring.** scorer1.wes scores (walked: an over). scorer1.kea keeps his book; at each over's end both pads say whether the books agree.
10. **During play.** coach.wes.1xi: the Coach tab. parents: the live score. official.wes: settles any difference between the books on the match page. medical.wes, dso.wes, fitness.wes: their own screens if something happens.
11. **Spectating.** Anybody signed out: `/live/<id>` (walked), `/scorecard/<id>`, and **Ground display** for the pavilion screen.
12. **Results.** coach.wes.1xi: **Confirm the result** first. Then official.wes: **Confirm result**. dos.wes: **Acknowledge**; it is the official result.
13. **Past results.** Parents and the pupil: under Played. Coaches: the Match Centre. Anybody: `/scorecard/<id>`.
14. **Stats.** analyst.wes and the coaches: the figures from today's balls.
15. **Charts.** The signed-in Match Centre's Analytics: the manhattan (walked). The public Analytics tab: the side's run rate, dot balls, boundaries and extras, and no manhattan (walked; see 5c).
16. **Deep links.** A parent's lift notice: **See the fixture** opens the fixture before the start and the match once it is live (walked). The public page's **Share** gives `/live/<id>`.

## 5. What the walk found (11 December, local database)

- **(a) The collection handover works end to end.** On the lift home the driver taps **In the car**, **We have left**, **Handed over**; the parent's Home then shows **Confirm collected**, and her tap marks the seat received ("In the car · Handed over · Received"). `apps/web/src/views/lifts.jsx:918` (Handed over), `:984` (Confirm collected, the way home only), `:1026` (With us, the coach, the way there); `db/76_lift_day.sql:644` (`lift_seat_mark`), `:711` (`lift_receive`).
- **(b) A notice's link opens the right page.** The parent's "A seat on a lift is confirmed" → **See the fixture** opened this fixture's page before the start, and its match page once live. `apps/web/src/lib/noticeList.js:146` (a parent's match notice goes to her Matches), `:169` (`followSubject`); `apps/web/src/views/family/family.jsx:426`; `apps/web/src/lib/family.js:315` (a fixture to come opens its detail, a live one its match).
- **(c) The public match page has no manhattan.** Its Analytics tab draws the side's run rate, dot balls, boundaries and extras and a sector wheel, by design ("Analytics is the team's only"): `apps/web/src/public/PublicMatch.jsx:53`, `:182`. The manhattan is drawn only in the signed-in Match Centre: `apps/web/src/views/matchcentre/tabs.jsx:8`, `:148`.
- **(d) The captain's view works before the start, and the captain needs his parent's yes to sign in.** Before the kit opened it, the captain's Home said "Your own page is closed until a parent or guardian says yes" (db/169's gate; `db/169_pupil_signin_gate.sql:645`, `pupil_signin_consent_set`). The kit now has his parent say yes. Then his captain card and the Captain section (11 named, the pitch report) show. Once the match is live, his fixture opens its match page, which has no Captain section: `apps/web/src/views/family/matches.jsx:256` draws it on the fixture page only, and `:98` sends a live fixture to its match.

## 6. Telling the demo from production

The kit's guard is real data, not a setting: no account outside `@example.invalid` (production holds Kameel's own), and the 330 invented players and the demo cast present (pasted on the demo only). Neither database carries a positive "I am the demo" mark. Proposed, for Kameel's say: one mark written once on the demo by hand, which every demo tool then requires. A comment on the demo's database is the lightest carrier; a one-row table would be a schema change and goes through `db/`.
