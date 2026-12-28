# The pilot school's load

**What this is.** One numbered order that turns the pilot school's lists into a working
SCRBRD. Follow it from 1 to the end: each step stands on the one before it.
`PILOT_PLAN.md` holds the dates.

**The rule behind every step.** Each row goes in through the app's own screen or
route, signed in as a named person, so row-level security applies and the record
shows who did it. SQL is used only where no screen or route exists, and only for
rows that hold no child's data (the school, the union, the grounds). Those gaps are
listed at the end.

**The people:**

- **Kameel** holds the owner's key (`superadmin`).
- **The principal** appoints the DSO.
- **The school office** (`schooladmin`) does the day-to-day enrolment.
- **The DSO** checks the result.

## Where the lists live

The school's real files never go into this repository, an email thread, a chat or an
AI tool. They stay in one folder on Kameel's machine, outside the repo. Delete them
once the last step has passed. The templates in `templates/` use invented names only.

## Before the load (Kameel)

| | What | How | Check |
|---|---|---|---|
| P1 | Production is a real-data deployment | Use DEPLOYING.md, "A demonstration is not a pilot": migrations only, no `98_seed_pilot.sql`, `NODE_ENV=production`, no `ALLOW_DEV_LOGIN` | `POST /api/auth/dev-login` is refused |
| P2 | The owner's key and the school | `SESSION_SECRET=… node tools/bootstrap.mjs --owner --email <Kameel> --name "<Kameel>" --school <CODE> "<School name>" KwaZulu-Natal`. Running it again mints a fresh code and changes nothing else. SQL as the schema owner. Since db/241 a school that asked is made on Platform instead, from its request, by Kameel, after phoning it | `GET /api/schools` lists the school |
| P3 | The KZN union tenant, which the DSO's go-live needs (SAFEGUARDING_DSO §9.1) | `select code from school where kind = 'union' and province = 'KwaZulu-Natal'`. If no row comes back, insert one row with `kind = 'union'` (gap 1) | `school_union(<school id>)` returns it |
| P4 | Google sign-in, if staff and parents will use it | DEPLOYING.md, SCRBRD-140: the provider is on in Firebase and the privacy paragraph is signed | The sign-in screen shows "Continue with Google" |
| P5 | The lists are clean | The office fills `players.csv` and `staff.csv` (below). Kameel runs `node tools/pilot-load-check.mjs --dir <folder> --on <the day of the load> --db` and sends back every `✗` line until there are none | `0 errors` |

## What is NOT loaded, and why

| Not loaded | Why |
|---|---|
| **Any medical detail.** No injuries, illnesses, allergies, medication or fitness notes from the school's medical forms | A child's health is special personal information under POPIA. SCRBRD takes it through two consented paths only. The first is the medical role's own record, appointed by the principal or the director of sport. The office cannot appoint it (`roles.mjs`, GRANTABLE_ROLES). The second is health-monitoring consent, which only a verified parent, or the boy himself from eighteen, can give (db/60). A spreadsheet has neither person behind it. |
| **ID numbers.** Leave `id_number` blank | `born` is enough to load a boy. The importer takes an ID number, or a passport with `id_kind` and `id_country`, only once the server's three keys are set (`DEPLOYING.md`, db/232), and only from the office; it is then sealed, and one boy can't be on the roster twice under it. It is the most damaging field to leak. The checker warns on every one. Once the keys are set, SCRBRD asks for each missing number (the office, and a parent linked to him who has agreed the terms), due 30 days from the latest of: the keys being set, the boy being added, or his number being removed. |
| **A pupil's email, phone, hometown or address** | No step on day one needs them. All are masked, and all are on the never-public list (PUBLIC_DATA §3). The importer does not take an address at all. |
| **Health-monitoring consent** | The parent gives it in the app (Settings → Me, or the one-time prompt). The office cannot record it, by design. |
| **Public-name consent and the never-public mark** | Not part of the load. The parent answers in the app, or the office records it on the boy's profile (`OFFICE_HELP.md`). Until a family says yes, he shows as "Batter" or "Bowler" (PUBLIC_DATA C2). Do not write these with SQL. |
| **Emergency contacts** | Parents add them in Family → the child's file, after they sign in. |
| **Pupil accounts** | Not part of this load. The office enrols a pupil one at a time later, after his guardian is linked (Settings → People, role `player`). |
| **Discipline, notes, ratings, scouting** | Nothing from a previous system. These start empty. |

## The templates

The templates are in `templates/`. Fill one row per line, keep the header exactly
as it is, write dates as `YYYY-MM-DD`, and save as CSV (UTF-8).

| File | One row per | Columns | Used by |
|---|---|---|---|
| `players.csv` | boy | The importer's own sixteen columns, in its order. A second boy of a name takes `yes` in `different_boy`; a line for a boy already loaded carries his date of birth, or `no`. Fill `full_name`, `team_code`, `born`. Fill `squad_no`, `playing_role` (batter, bowler, allrounder, keeper), `batting_style` (R/L), `bowling_arm` (R/L) and `bowling_style` (F/M/S) if known. Leave `id_number`, `id_kind`, `id_country`, `email`, `phone` and `hometown` blank. `joined_on` (a date like 2026-01-15) is the day the boy joined his side: leave it blank and he is on it from the season's start, 1 January (db/117). | `POST /api/import/players`, step 6 |
| `staff.csv` | role a person holds | `name, email, role, team_code, valid_until`. `team_code` is required for coach, assistantcoach and teammanager, and blank otherwise. `valid_until` (a date like 2026-12-31) is read only by the staff register (SCRBRD-140 phase 2) and may be left blank | Settings → People, steps 3 and 5 |

Sides are `U9`–`U16` with an optional `A`–`F` (`U14A`), or `1XI`, `2XI`…. A boy's side
must be his age group by birth or older. "U14" means fourteen and under on 1 January.
The roles are the ones in `packages/policy/src/roles.mjs`. Staff usually take `coach`,
`assistantcoach`, `teammanager` or `scorer`. Leadership takes `principal`,
`directorofsport` or `schooladmin`. A DSO is never put on this list: the principal
appoints the DSO in step 4.

Parents are on no template. They are loaded through the **Family list** (step 9). The
folder also holds `guardians.csv`, for the demo and rehearsals only: at a school whose
family list links parents, the app refuses it and says where to go instead. Each of its
lines gives the child's side or his date of birth beside his name: a name alone is held.

**The checker** reads only these files and, with `--db`, the local database's
`birth_age_group()`. It sends nothing anywhere. It flags:

- duplicate boys, ID numbers and staff lines (and guardian lines, in a rehearsal);
- a bad or missing date of birth (the importer's own rule);
- a side that is not a school side, or that a boy's birthday does not fit;
- in a rehearsal, a guardian with no email, and a child in `guardians.csv` who is not in `players.csv` or is eighteen;
- one email used by two different people.

It also names the roles the office cannot grant.

## The load: the order

The times assume a dozen staff, about 60 boys and about 30 fixtures.

| # | Step | Who | Screen (route) | Time | How to check it worked |
|---|---|---|---|---|---|
| 1 | Sign in | Kameel | Sign-in screen with the code from P2 (`POST /api/auth/redeem`), or Google | 1 min | Settings shows the owner's key |
| 2 | Switch on the pilot's modules | Kameel | Modules (`POST /api/admin/modules/:key/grant`): the modules decided for the pilot. Lift clubs wait for the principal's lift policy (DEPLOYING.md) | 2 min | The Modules screen shows them on for the school |
| 3 | Principal and office accounts, and a director of sport if there is one | Kameel (`user.role.assign`). `principal`: only the owner or a platform admin grants it. `schooladmin`: those two or the principal. The office grants neither | Settings → People → Enrol a person (`POST /api/users`). Leave "issue a code" off unless the person signs in this week (codes last three days) | 3 min | People lists each person with their role |
| 4 | Appoint the DSO | The principal, signed in. Only the principal appoints a DSO (CSA p17). The office and the director of sport cannot | Settings → People → Enrol a person, role `dso` (`POST /api/users`). The principal cannot issue the DSO's code, so Kameel issues it (People → the row's Sign-in code button, `POST /api/auth/invite`), or the DSO signs in with Google and Kameel confirms the claim | 5 min | Every signed-in person's Safeguarding card names the DSO (`dso_contacts()`) |
| 5 | Staff accounts. **No code, and no team link, until step 14** | The office (`user.role.assign`; it grants coach, assistantcoach, teammanager, scorer, official and more). Kameel or the principal does the roles the checker lists as "office cannot grant" | Settings → People → Enrol a person, one per `staff.csv` line, with the role and side. Leave the code off | about 1 min a line | People lists each person with role and side. A coach who is also a parent is one account with two roles. Staff who are parents sign in with Google from their first day, not with a code |
| 6 | Players: dry run, then commit | Kameel, with the office beside him reading the report. The office signs in and uses School → People, Import from a spreadsheet: Download the template, choose the file, Check, then Import (offered only after a clean Check of that file). Where a line makes a boy 18 now or within 60 days, the office checks the date against the school's register and ticks "I have checked ... against the school's register". For a boy 18 now, Import waits for the tick. The route needs `player.profile.manage`, which the office and the owner hold | School → People, Import from a spreadsheet; the recipe below is the same two calls by hand, if the screen is not up | 5 min | The commit answers `committed: true, inserted: <rows>`. Squad shows every side. `GET /api/export/players` gives the same count in `x-scrbrd-rows` |
| 7 | The export read, and the marks | The office and the DSO, together | On paper first, then in the app: "Linking parents" below, A | an hour | Each boy the two of them named shows **Parents linked by the office only** as on, in **Edit Profile**. The DSO writes to Kameel that the reading is done |
| 8 | The school's yes to automatic linking, switched on | The principal says yes in writing. Kameel switches it on, for this school | **Modules** → **Family list links at once**, on for the school | 2 min | The office opens People and reads the **Family list**: it says "A full match links at once." If it says "Automatic linking is off here", stop: every parent who asks would wait in **Requests** |
| 9 | The parents: the family list | The office. Nobody else, and through nothing else | **Family list**, on People: "Linking parents" below, B | 30 min | Every line of the check is read. The list shows a row for each parent |
| 10 | The principal and the DSO sign in, each with a passkey | Kameel issues their codes, or they sign in with Google and Kameel confirms each. `VISIT_RUNBOOK.md` sets the passkeys up | Settings → **Your phone** | 10 min each | The principal opens People and reads **Parent links to read**; the DSO opens **Safeguarding** and reads the same. Neither is asked for anything more |
| 11 | Grounds | The office or Kameel (`facility.manage` at the school). On **Fields**, or by the route | `POST /api/grounds {schoolId, name, surface?, parentId?}`, one call per ground, the step 6 token. A pitch on a field names the field as `parentId`. The same name twice at the school is refused (409) | 2 min | `GET /api/read/grounds` lists them; Fields lists them, and the fixture form offers them |
| 12 | Fixtures | The office or the director of sport (`fixture.create`) | Calendar → Add fixture (`POST /api/fixtures`): side, date and time, opponent (typed, or the school if it is on SCRBRD), ground, format | about 1 min each | Calendar shows each fixture; an opposing school on SCRBRD sees it too |
| 13 | Check the result | The DSO | The DSO reads People and Squad as a second pair of eyes: no stranger linked to a child, no adult in a team role the school did not list | 10 min | The DSO says so in writing (an email to Kameel) |
| 14 | Ways in for coaches and scorers: codes, then the side's link for parents. **Only once steps 1 to 10 have passed** | The office: codes for coaches and scorers. Kameel: codes for the director of sport and the office, which nobody below the owner may issue (db/81) | People → issue code (`POST /api/auth/invite`), handed over in person or by phone, never by email. Or Google sign-in, with the office confirming each claim (Kameel for leadership). A coach then makes his side's link for parents, with the letter below. A parent always signs in with Google | 1 min each | The person reaches their own screen |
| 15 | Walk it and close | Kameel | One coach sees his side; one parent sees her child and the health-consent prompt; the DSO card shows. `tools/demo/matchday-check.mjs` is green. Then delete the list files | 10 min | The files are gone |

Before match 2, once emails are on (DEPLOYING.md, db/214): ask each parent who signs in with the office's code to confirm the address on her account, from the card on Home or Settings. Until she does, she gets no email.

## Linking parents

**A. Before the family list is uploaded (step 7)**

1. The school makes one export: boys, their dates of birth, and each parent's email.
2. The office and the DSO read it against the school's own file of court orders and family instructions.
3. Take out every adult who must not be given information about a child.
4. Mark each of those boys, and each boy with no parent on the export. Open the boy in Squad, choose **Edit Profile**, and under **Parents linked by the office only** press **Link his parents by the office only**. The question names his side and his year of birth: check them, as two boys may share a name.
5. The app asks for no reason. Keep the reason on the school's own file.
6. The principal tells the office which staff may not handle which families.
7. When a boy joins from another school, the office asks that school's office whether his parents were linked by the office only. The mark does not come with him.

**B. The upload (step 9)**

1. Parents are loaded through the **Family list** only.
2. If a row warns that a boy's parents are linked by the office only, or that a link to him ended, stop and check the file before listing it.

**C. For a marked boy**

1. The parent signs in with her own Google account and asks. The office never types her address for her.
2. One person at the office links her, after seeing her, and shows the DSO the same day. The DSO is sent a notice as well.
3. Only the DSO ends a mark.

**D. The letter to parents says (step 14)**

"Sign in with your own Google account, not one the family shares and not your child's. If your family shares one, tell the office and we will link you by hand."

**E. Every Friday in the first term**

1. The principal or the DSO, not the office, opens **Parent links to read** and reads each one against the admissions register, oldest first. The principal's is in People; the DSO's is on **Safeguarding**. Each page holds twenty-five at the most: press the button under it, and the next page follows. The app keeps who read them and when.
2. A link nobody has read stays on the page. After fourteen days the principal and Kameel are both told.
3. Any request older than a week: the office checks with the family that it still stands before answering it.

**F. When the school learns that who may be told about a child has changed**

The same day, before anything else, the office withdraws that child's open rows on the **Family list** and marks him as in A4. If somebody already linked must stop, end that link too.

**G. Lift clubs**

Lift clubs are switched on only after the office has read every parent link at the school. A new lift policy asks every driver for clearance unless the principal says otherwise.

### Step 6, the import recipe

Settings → Import is the way in. If it is not up, Kameel calls the route the screen calls. The
token is the one the browser already holds. In DevTools → Network, open any `/api/`
request and copy the `Authorization` value after `Bearer `. It lasts 30 minutes. The
file goes from disk to the request through a pipe and is never written anywhere else.

```sh
API=https://app.scrbrd.co.za           # the Render service serves the API and the app
TOKEN=<pasted from the browser>
SCHOOL=$(curl -sS "$API/api/schools" | jq -r '.rows[] | select(.name=="<School name>") | .id')

# 1. Dry run: nothing is written, every error comes back with its line number.
jq -Rs --arg s "$SCHOOL" '{schoolId:$s, csv:.}' players.csv |
  curl -sS -X POST "$API/api/import/players" -H "authorization: Bearer $TOKEN" \
       -H 'content-type: application/json' --data @- | jq

# 2. Only when the dry run says "clean": true and the office has read it.
jq -Rs --arg s "$SCHOOL" '{schoolId:$s, csv:., commit:true}' players.csv |
  curl -sS -X POST "$API/api/import/players" -H "authorization: Bearer $TOKEN" \
       -H 'content-type: application/json' --data @- | jq
```

The import is all or nothing. A file with any error commits nothing, even with
`commit: true`, and running it twice updates rows instead of duplicating them
(`tools/smoke-csv.mjs`). The template the route itself serves
(`GET /api/import/players/template`) has the same header as `templates/players.csv`.

## A boy entered twice

Two different people join the two records: one asks, the other decides with his
identity document in hand. It needs identity numbers to be switched on (`DEPLOYING.md`,
db/232). Where exactly one person holds the office's job, the principal is the second
person (db/243). SCRBRD asks him, and he answers from **Today**, under "SCRBRD is
asking you". With two in the office, or none, he can't. The director of sport can't be
the second person.

## The gaps, for the lead

These steps have no screen or route today. Nothing here builds one.

1. **Creating a school or a union.** A school that asked is made on Platform, from its
   request (db/241). Otherwise, and for a union, it is `tools/bootstrap.mjs --school` or SQL.
2. **An import screen.** Built: Settings → Import, over the existing
   `POST /api/import/:kind`. It shows the dry-run report by line and offers
   Import only after a clean Check of the same file. The screen keeps its own short
   list of kinds (`apps/web/src/lib/importScreen.js`, held to `IMPORTS` by a test),
   because no read lists the registry; a read that did would let a new kind appear
   with no screen change.
3. **Built 3 Oct for guardians** (`IMPORTS.guardians`, `tools/smoke-guardian-import.mjs`),
   offered on Settings → Import. Still open: enrolment writes every link as `parent`, so
   recording a grandparent or a court-appointed guardian needs `enrol_person()` to take a
   relationship (a migration): after the pilot (Kameel, 3 October 2026). The proposal as it stood: **Bulk guardian (and staff) enrolment.** Proposed shape: an `IMPORTS.guardians`
   kind, each row calling `enrol_person()` under the office's own identity, with dry
   run as the default and the child matched by name as the players import does it.
   Linking adults to children in bulk is a safeguarding decision (SCRBRD-140 D5), so
   it is Kameel's call. Staff could instead wait for the SCRBRD-140 phase 2 register,
   which `staff.csv`'s columns already match.
4. **Built 3 Oct as a route** (`POST /api/grounds`, `tools/smoke-grounds.mjs`); and Add ground is
   on Fields. The proposal as it stood: **Creating a ground.** Proposed shape: `POST /api/grounds {schoolId, name, surface?,
   parentId?}` under `facility.manage`, with Add ground on Fields. The table's policy
   is already there.
5. **Built 3 Oct** (`services/api/write/public-name-api.mjs`, `views/publicname.jsx`, `tools/smoke-public-name.mjs`): the parent's switch under Family → Consents, the office's record and the never-public mark on the player's profile, and the names-off switches on Settings → School. The proposal as it stood: **Public-name consent and the never-public mark.** `public_name_consent_set()` and
   `player_never_public_set()`/`_end()` exist in db/47, but no route or screen calls
   them. Proposed shape: `POST /api/players/:id/public-name-consent {yes, version,
   formName?, formDate?}` and `POST /api/players/:id/never-public {reason}` / `…/end`.
   The mark has to ship with or before the consent entry.
6. **Recording clearances.** `POST /api/clearances` exists but has no screen. The CSA
   checks for coaches and the DSO therefore start out shown as missing.
7. **Built 3 Oct:** Staff now reads the role assignments, as People does (`apps/web/src/lib/staff.js`). The problem as it stood: **The Staff screen** reads the old `staff` and `coach` tables, which nothing writes,
   so it will be empty for the pilot school. People shows everyone. Proposed shape:
   point Staff at the role assignments, or retire it in favour of People.

## Decisions of 11 December 2026 (Kameel)

- **Do we set the pilot school up for them:** "Yes, we set it up for them", with the note "but also ensure we have a self-serve screen."
- **Automatic linking:** on for the pilot school, after its yes. Kameel answered "1 yes" to "Should automatic linking be on for the pilot school? It still needs their yes, and I'd ask the office for the one export."
- **Email:** Postmark, with no child's name in any email.
- **The opponent:** both schools on SCRBRD. Kameel's note: "whether or not there is an away team scorer - all data scored will be relevant for both the home and away teams. there might be for some reason that only one scorer will be available on a match day. we need to also state in the pre-match if one scorer is not available and that should not block the match from starting. Both scorers not available should have it's no set of questions and scenarios posed."
