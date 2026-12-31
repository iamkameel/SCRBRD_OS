# Age groups, a team's rule and a team's name

Decided, 26 December 2026 (§8). **Built since:** slice 1, the age rule (#587, commit 7447829c, db/240), and a school's list of the sides it fields, without names (#588, commit 91bafbe5, db/242). Team names and the other slices are not built yet.

Kameel, 26 Dec: "be able to track every age group under 16, under 17, under 18, under 19, and under 21 … we'd be able to create an alias or assign an alias to those teams", because SCRBRD will one day go "beyond schools to club". On the rule: "A child that is 14 years old plays in the under 15 division." And: "when the new season starts … they must be moved to the next division that's appropriate for their age, but they can play in the same division for that particular term."

## 0 · In one page

**Three separate facts.** Today they are squeezed into one team code.

1. **The boy's own age group.** It comes from his birthday and nothing else. Always tracked: U9 to U19, then U21, then senior.
2. **The team's rule.** "Under 15", or "no limit", or later "under 19" for a 1st XI. A gifted 14-year-old in the 1st XI is still U15.
3. **The team's name.** What the school or club calls the side: "1st XI", "Colts", "U17A". A label, never a key.

**The age rule, in a coach's words:** *how old was he on the day the season began? He is "under" the next number, and he stays there until the next season begins.* 14 on 1 January 2027: U15 for all of 2027, though he turns 15 in March. For a school that is simply the age he turns that year: born in 2012, U15 in 2027.

**SCRBRD is a year too generous today.** It reads his age on the right day, 1 January, and then lets a 14-year-old play U14. "Under 14" means not yet 14. Slice 1 fixes it before match 1.

**Decided (Kameel, 26 Dec: "January for ages"):** for schools his age is read on 1 January, "under N" is strict, and it holds for the whole calendar year. The July-to-June season is a way of reading a school's records, after the pilot (§1.3).

**The one thing slice 1 must not do by accident is loosen a child's bowling limit.** The limits read the same age. Slice 1 leaves the bowling sum exactly as it is, and proves it. Changing limits is a separate decision by a person (§1.5, Q2).

**The same care for names hidden on public pages** (§1.6): no name hidden today is shown tomorrow because its group was renamed.

**The team code stays the key** (`U14A`, `1XI`). Every permission check compares it for equality; a name people can type and change cannot do that job. The name sits beside it (§3).

**SCRBRD never moves a boy.** Ahead of each new season it tells the coach and the office who is moving and to what. A person moves him (SEASON_ROLLOVER §3).

**Slices.** 1: the age rule, small, before match 1. 2: own group past U16 and team names, after the pilot. 3: a school's own U17 to U19 side. 4: representative sides. 5: clubs, their own design.

The six questions at the end are answered.

## 1 · Slice 1: the age rule

### 1.1 The definition

> **His age group for a season is "under" one more than his age on the day the season began.** A U14 side takes a boy who was 13 or younger that day. It is read once, and holds until the next season begins. **A boy whose birthday is the day itself counts as still a day short of it,** so the whole of one birth year is one group: for a school, the season's year less his year of birth.

For a school the day is 1 January (decided, §1.3). A coach may always play a boy up.

The change from today is one comparison: the sheet lets through "14 or under" for U14 and must let through "under 14".

### 1.2 Worked table, season 2027, read on 1 January

| Born | Age on 1 Jan 2027 | Today: may he play U14? | New: own group for 2027 | New: may he play U14? | Considered, not chosen: read again on 1 July 2027 |
|---|---|---|---|---|---|
| 1 Jan 2012 | 15, that day | no | U15 | no | U16 in Term 4 |
| 2 Jan 2012 | 14 | **yes** | U15 | **no** | U16 in Term 4 (15 by July) |
| 29 Feb 2012 | 14 | **yes** | U15 | **no** | U16 in Term 4 |
| 15 Jun 2012 | 14 | **yes** | U15 | **no** | U16 in Term 4 |
| 15 Aug 2012 | 14 | **yes** | U15 | **no** | U15 (still 14 in July) |
| 31 Dec 2012 | 14 | **yes** | U15 | **no** | U15 |
| 1 Jan 2013 | 14, that day | yes | U14 | yes | U15 in Term 4 |
| 2 Jan 2013 | 13 | yes | U14 | yes | U15 in Term 4 |
| 31 Dec 2013 | 13 | yes | U14 | yes | U14 |
| 2 Jan 2014 | 12 | yes | U13 | yes, playing up | U14 in Term 4 |

What the table shows:
- Every boy's group is one number higher than the one SCRBRD names today, but for a boy born on 1 January. The boys who lose a side are those who were already its number when the year began.
- **The boy born on 1 January** turns 15 on the day the season begins. He stays with his birth year: U15 in 2027, like every other boy born in 2012. Read to the letter he would be U16, a group above boys a day younger, and SA Rugby's school rule goes by the age he turns in the year. 1 January is also the date offices type when they don't know the day (corrected by the lead, 26 Dec; Q1).
- 29 February needs no special case: the age is read on 1 January as db/177 already reads it.

### 1.3 The day the age is read, and what a season is called

**(a) The day a boy's age group is read. Decided: 1 January for schools, whatever the season is called.** Why, with one Grade 8 class in 2026, boys born in 2012:

| Read on | Born January to June 2012 | Born July to December 2012 | The class |
|---|---|---|---|
| 1 January 2026 | 13, so U14 all year | 13, so U14 all year | together, Terms 1 and 4 |
| 1 July 2026 (a July-to-June season) | 14, so **U15** in Term 4 | 13, so **U14** in Term 4 | split down the middle |

Read on 1 January, a grade plays together and sides re-form once, in the week the school re-forms them anyway. Considered and not chosen: moving a boy on his birthday except inside a term, or reading again for Term 4. Both split a grade, or change a side, in the middle of a school year.

**One place.** A single function answers "on which day is the age read, for this fixture's day and this kind of tenant": 1 January of the match's year for a school. Bowling limits do **not** read it (§1.5).

**For clubs: 1 January inside the season** (for 2026/27, 1 January 2027), as `teams.mjs` already reads it. Why: a club season runs July to June, and a read on 1 July would split school classes at the club exactly as above. Read on the 1 January inside it, a boy is in the same group at his club as at school in Term 1, and one birth year stays together. It is also the stricter day (boys read older), the right direction for a line that exists to stop an older child playing down. It is known before the season starts, so nobody changes side during it. **Not confirmed by any club union**; a competition that measures otherwise states its own day (§1.8).

**(b) What a season is called, and what its records cover.** Kameel: "seasons are usually marked from the 1st of July to … 30th June. So it'll be the 2005-2006 season". `teams.mjs` already runs club, provincial and national seasons that way; only school is the calendar year. A school's figures become readable as 2026/27 (Term 4 of 2026 with Term 1 of 2027) **as a second way of looking at the same matches, not a new key, after the pilot** (slice 2b).

- *What would change:* a boy's own career, averages and personal records gain a "cricket year" view, so his school summer lines up with his club summer and with how cricket people speak.
- *What would not:* the school season stays "2027" wherever it is a key (roles, honours, captaincy, competitions). Sides re-form and matrics leave in January (SEASON_ROLLOVER), so "the U14A of 2026/27" is two different groups of boys. Team tables and a side's records stay by calendar year, or by the competition's own season.
- *His age group* is not touched by the view (see (a)).

### 1.4 Everywhere the old answer is read

| Place | Today | After slice 1 | For the boy |
|---|---|---|---|
| **Team sheet** (`match_squad_age_eligible()`, db/08 as db/177 left it) | refuses if his age on 1 Jan is over the side's number | refuses if he had reached the side's number before the season's day. Message: "*name* is U15 for 2027 and cannot play U14A" (db/260; until then it gave his age on 31 December): the same words for every boy of his group, and no birthday in them. Each end is judged by its own side | a boy a year too old is no longer picked. Taking a boy off is always allowed. An unknown date is still refused. An open side has no limit. U17 and above still refused (§4) |
| **The check after a corrected date** (`born_over_age()`, db/188) | the old comparison | the new one, so a correction and a sheet never disagree | — |
| **Squad screen** (`SquadView.jsx` 273–302) | "too old (turns 14)" beside a side he is over | "too old: U15 this year"; in December, "too old next year: U15 from 1 January, though he may still play for it this December". The option is still named, never hidden | the office sees it when adding him, not on match day |
| **`teams.mjs`** | `isEligible()` is `age <= number`; the header argues "U14 means fourteen and under" | he had not reached the number before the season's day; one function gives his own group; the header rewritten. The day comes from the one place in §1.3 | — |
| **Moving-up notice** (`player_band_change_due`, `bandChangeAhead()`) | 30 days before each boy's birthday | his birthday no longer matters: every boy whose own group is his side's number moves when the season begins. One notice per side from 2 December ("9 boys in the U14A are U15 next year"), the Season screen's first list (SEASON_ROLLOVER §3 step 0) | told ahead; a person moves him. The notice's timing says nothing about his birthday |
| **Next side suggested** (`nextBandUp()`) | one group up, same letter | his own group for the coming season, same letter. This once, some boys move two groups (§6) | suggested only |
| **Bowling limits** (`age_band()` → `bowling_directive`) | band from age on 1 Jan | **unchanged, byte for byte** (§1.5) | his limit does not move |
| **A held limit after a corrected date** (`born_limits_held()`, db/190) | band of the earlier date | unchanged, because `age_band()` is | none |
| **Public names off by age group** (`birth_age_group()`, db/47; the condition at :833) | his birth group, his side's group or the fixture side's | birth group one number higher, and each switch carried up (§1.6) | no hidden name is shown |
| **Telling two boys apart** (`player_name_mark()`, db/223) | may print his birth group between two boys of one name in one side | prints the new number | staff only (§2) |
| **Matches already played** | — | not re-judged (§1.7) | his caps and figures stand |
| **db/202's check** (a boy born June 2012 reads U13 in December 2026, U14 in January 2027) | pins `age_band()` | still true: it is the bowling band, which does not move | — |

Before the build, a map lists every caller of `age_band()`, `season_cutoff()`, `birth_age_group()`, `ageAtCutoff()` and `isEligible()`, and every hand-written `<=` against a side's number. Each is sorted into "team eligibility and naming" (moves) or "bowling limit" (stays).

### 1.5 Bowling limits: a health matter

**Two traps.** Rename the bands to match the new groups and every boy steps up a band. Or let the limits read the day from §1.3's one place, and a later move of that day (Term 4, clubs) loosens them with no line of the limits touched. So:

- Slice 1 does not change `season_for()`, `season_cutoff()`, `age_band()`, `bowling_directive`, `bowling_directive_for()`, `born_limits()` or the held-limit functions. The limits keep their own read of 1 January.
- The migration takes every boy's limits before and after, and refuses to finish if any differ.

**What today's table gives each child:**

| Age on 1 Jan | New own group | Limit today (spell / day) | If the table were re-read by the new names |
|---|---|---|---|
| 13 or less | U14 or younger | 5 / 10 | U14: 6 / 12, **looser** |
| 14 | U15 | 6 / 12 | 6 / 12 |
| 15 | U16 | 6 / 12 | 7 / 18, **looser** |
| 16 | U17 | 7 / 18 | none, **looser** |
| 17 and over | U18 … | none, or the school's own open ceiling | the same |

**Which mapping is right.** The figures follow the ECB's fast-bowling bands, which the ECB names by its own cut-off: a boy is in its U13 band if he was under 13 a few months before its season began. That is the same stage of growth as a boy under 13 on the day ours begins. So the like-for-like mapping is **new U-N to ECB U-N**, and today SCRBRD is one band stricter than the ECB for the boys who are 13, 15 and 16 on 1 January.

**What is not certain**, and a person settles: the ECB's figures above U16 (our table's note puts U16 in "the ECB's U17" band; its U18 and U19 bands must be read from the published directive, not from this document); whether KZN schools follow the ECB's bands, CSA's (none published in what we hold) or their own (SCRBRD-114's A3 is unconfirmed); and the rulebook clauses beside a limit, which name bands in words written with the old meaning.

**Until a person decides, the stricter one stands.** No child's limit moves in slice 1. A later migration (slice 1b) names each band it changes and is its own decision.

**On screens:** a boy called U14 is on the 5 / 10 limit, which the table files under "U13". No screen prints the bowling band's name beside a boy. It prints the overs.

### 1.6 Names switched off by age group

A school that switched names off for "U13" meant its youngest boys. Every boy in birth group U13 today becomes U14, so the "U13" switch would stop reaching him.

The migration **carries each switch up one group**: where names are off for U-N, they are also off for U-(N+1). It proves it: the names-off answer for every boy before and after, and none goes from hidden to shown. The office gets one notice naming the groups now off and may switch the upper one back on, logged as the switch already is.

### 1.7 Matches already played, and when the rule starts

**The rule starts with the 2027 season.** A fixture dated 1 January 2027 or later is judged the new way; an earlier one is read as it was judged. Otherwise the correction check would report boys "over age" on last year's sheets. A played match's sheet, result, caps and figures stand.

A boy already on a sheet for a **coming** 2027 fixture who is now over age is not removed by the migration. He is listed for the office and the coach, and a person takes him off.

### 1.8 A union that says otherwise

The cut-off is already a setting: `eligibility.age_on` in SCRBRD-114 (§1.2, §6.2), a date per competition, defaulting to the season's day. A union that says "14 and under on 1 January" is saying "under 14 on 1 January a year earlier", so a date is enough.

- **Who may set it:** the competition's organiser (`competition.conditions.manage`), naming the source. For a friendly, the home school before play (`fixture.update`), as 114 §7.1.
- **No per-school setting.** A sheet is judged for a competition; a school-wide switch would misjudge that school's fixtures in a league that measures the other way.
- **What stays the platform's:** the boy's own group and the bowling limits (114 §6.2 says the same).
- Until 114's phase 4 is built, the default is the only rule. That is right for the pilot.

## 2 · The boy's own age group

**The ladder,** by his age on the season's day: 8 or younger is U9; then U10 to U19; 19 and 20 are U21; 21 and over is senior. There is no U20: cricket does not field one. Unknown date: no group, said plainly.

**It is his private data.** His date sits behind `player.age.read`. His own group names a twelve-month window his birthday falls in.

| Who | Sees his own group? |
|---|---|
| Anyone who may already read his date of birth (`player.age.read`) | yes |
| A coach, an assistant coach or a team manager of another side at his school | yes, and not his date (Kameel, 30 Dec 2026: "Yes, own side only"; db/260) |
| The boy, and his guardians, on his own profile | yes |
| A reader of his row who may not read his date | only the mark that tells two boys apart, only when two in one side share a name and squad numbers do not separate them |
| Team-mates, the captain's view, another family, the scorer's pad | no. They see the team's name |
| A notification, a lock screen | no |
| The public | never |

**The team's name is not his group.** "U15A" beside a boy says only "under 15 when the season began, or younger". It is shown wherever the side is (STEP4 §7 holds this line for families).

**Never public:** his own group; a "playing up" or "over age" mark; the tell-apart mark by group; the moving-up list; any "youngest to …" record. An honour may say "U14A, 2027": that is the side. Past 18 the group is his own to show, not ours.

## 3 · The team: rule, rank, name

### 3.1 The key stays the code

**`team_code` stays the key, with the name beside it.** The lead's instinct is right:

1. `app_can()` compares it for equality on every decision. A typed name brings case, spaces, accents and look-alike letters into a permission check, and renaming a side would re-scope every assignment, honour, notice and membership pointing at it.
2. Seven tables hold it under one closed list (db/09, a file that never moves). The list already admits U17 to U19 and twenty open sides; this design needs nothing wider.
3. The code carries what software needs (the default rule, the rank). The name carries what people say.

A new table, one row per side a tenant fields: **(tenant, team code) → rule, name**. No row means today's behaviour.

### 3.2 The rule

- **Default, from the code:** `U14A` is "under 14". An open code (`1XI`) is "no limit".
- **Stated on the row** when the school wants otherwise: a 1st XI "under 19"; a development side coded `3XI` "under 17".
- **With a competition's condition** (`eligibility.max_age_open`, 114): the stricter applies on the sheet.
- **A minimum, later,** for clubs (an adult league that takes nobody under 13). Read by nothing until then.
- A rule is never looser than its code: `U14A` cannot be set to "under 15".

So Kameel's picture works both ways. A school that thinks of its top side as "the U19s" names the `1XI` row "U19A" with the rule "under 19". A school with a true U17A beside its 1st XI uses the `U17A` code (§4).

### 3.3 The rank

Already in the code: the number of an open side, the letter of an age side. It orders lists and keeps "same letter" in the moving-up suggestion. No new field; a name never changes the order.

### 3.4 The name (alias)

| Question | Answer |
|---|---|
| May contain | 2 to 24 characters: letters, digits, spaces, apostrophe, hyphen, full stop. No emoji, no links |
| May not be | a child's name (refused when it holds the full name of a player at that tenant); a sponsor's name (BRAND_PLACEMENTS decides those); **another side's code or its printed form** ("1st XI" on the `2XI`): a name that reads as a code must read as its own |
| Who sets it | a school-wide holder (the office or the director), checked with no team named, as the names-off switch is. Not a one-side coach |
| Where it shows | everywhere the side's label is drawn (`teamLabel()`), the code's label as fallback; with the school's name wherever two schools appear |
| Search | finds the side by its name and by its code's label |
| Tables | the name; the order stays the code's |
| Public page | the name beside the school's. Public text the school wrote, under the rules above |
| Scorer's pad | the name in the header; 24 characters fit at 390 wide |
| Exports | two columns: code and name |
| Two sides, one name | refused within a tenant, compared without case or spaces. Two schools may both have "Colts" |
| Changed mid-season | allowed, logged (who, when, before, after). A played match shows the name of its day; lists show today's |
| A visiting school on SCRBRD | its side shows under its own name |
| A visiting school not on SCRBRD | the home school may type what the visitors call their side, for that fixture only. It names no team row and scopes nothing |

**The code is never read out of a name.** Permissions, scopes and eligibility read the code.

## 4 · Representative sides, and a real U17 school side

**Refused today:** the sheet refuses any side above U16 because the fixture "does not say what level it is" (db/08); `isValidTeam('U17A', 'school')` is false and the picker does not offer it. The code list and the names-off switch already admit U17 to U19.

**What opens a school's own U17 to U19 side (slice 3).** The trigger's worry was the calendar. Every fixture belongs to a tenant, and a tenant has a kind. For a tenant of kind school, the day is §1.3's and the rule answers for any number up to 19. `AGE_GROUPS.school` gains 17, 18, 19.

**What opens a provincial side (slice 4),** none of it designed here: a union as a tenant fielding sides; a season across New Year with its competition's own day (unconfirmed); and a boy in his school's 1st XI and a province's U19 at once, with what the province may read of him (UNION_SELECTOR_FIND, consent). Until then it stays refused, in plain words.

## 5 · Clubs, later: only what slices 1 and 2 must not block

| Later need | Why slices 1 and 2 are not in its way |
|---|---|
| **Adults** | own group "senior"; a rule of "no limit"; no guardian (STEP4 §7) |
| **U21** | the ladder has it. A club's U21 side needs no new code: an open code, the rule "under 21", the name "U21s" |
| **A season across New Year** | the day is in one place per kind of tenant (§1.3) |
| **A boy at school and at a club** | with the recommended days he is in the same group at both from January to June; in Term 4 his club has already moved him up. A group is always shown with its season |
| **Bowling limits between the two** | the limit is on the child, not the team, and slice 1 keeps it there. Counting one day's overs across two tenants needs his records joined (JOINING_TWO_RECORDS) and the family's yes (SCRBRD-110). Its own design |
| **A child in an adult side** | the rule's minimum; his guardian's yes for that side; his junior limit follows him. **The changing room:** `docs/policy/CSA_SAFEGUARDING_CHECK.md` covers clearances for adults who meet children and holds no rule on changing rooms. That must be read from CSA's policy first. Its own design, on Kameel's say |

Slices 1 and 2 put no age into a key, no rule into a name and no limit onto a team.

## 6 · What moves

**A school already on SCRBRD.**
- From 2027, a boy who was his side's number on 1 January is refused on its sheets and listed on the Season screen. January is when the office moves boys anyway.
- **This once, some boys move two groups.** A boy placed at the generous edge (14 on 1 January 2026, in a U14 side) is 15 on 1 January 2027: U16, not U15. The suggestion comes from his age, never "one up from where he is".
- A school that already places boys this way (the pilot school's practice) sees nothing move. Production had 11 boys with a date on 26 November (db/177's count); the migration reports counts per side, no names.
- Bowling limits: none move. Names: none shown that were hidden.

**The demo's invented boys.** Some become over age for their sides. Re-date them a year younger; do not move them, because the walks know them by side and name. If the seed file may not be edited under the frozen-file rules, a new seed patch does it. Walk text expecting "too old (turns N)" changes with it.

**Next year's side lists.** The Season screen and the December notice read the new rule. A boy with no date is listed first: he cannot be picked at all.

## 7 · Slices, smallest first

| # | Slice | When | Tier |
|---|---|---|---|
| 1 | The age rule (§1): one migration, `teams.mjs`, the squad screen's words, the Season read. Bowling untouched; names-off carried; starts with 2027 | **before match 1** | Opus, after a map |
| 1b | Bowling limits re-mapped, if a person confirms (Q2). **Set aside (Kameel, 26 Dec):** "I'm not too concerned about bowling limits situation right now. I'd like to see all the other things that are more important being completed." What is live stays as it is; nobody is asked for figures before the pilot | after the pilot, on his word | Opus |
| 2 | Own group past U16, and the team row: rule and name | after the pilot | Opus |
| 2b | A boy's figures read by cricket year (§1.3 b) | after the pilot | Opus |
| 3 | A school's own U17 to U19 sides | on a school's ask | Opus |
| 4, 5 | Representative sides; clubs | later | design first |

**Is slice 2 worth doing before the pilot? Honestly, no.** The pilot school calls its sides "U14A" and "1st XI", which the codes already print; a name table would touch every label for no visible change. Nothing a pilot user reads depends on a group past U16. The one piece that may be wanted sooner, a top age for the 1st XI, is 114's `eligibility.max_age_open`, waiting on KZN's answer (A3).

**Proofs, slice 1.**
- §1.2's rows, each against U13, U14 and U15 sides for 2027.
- Every day of birth 2005 to 2020 against seasons 2027 to 2030: SQL and `teams.mjs` give the same group, and for a school it is the year less his birth year (the F2 group, rewritten to pin the new rule).
- A boy born on 29 February goes on a sheet in a year without one.
- Every boy's bowling limits before and after: identical, checked inside the migration.
- Every boy's names-off answer before and after: none from hidden to shown.
- A 2026 sheet with a boy now "over" is not reported; a 2027 sheet is.
- Unknown date refused; open side takes anyone; U17 side still refused; taking a boy off always allowed.
- Falsification: put `<=` back and §1.2 goes red; move the day in §1.3's one place and the bowling comparison stays green, because it does not read it.

**Walk, slice 1, at 390 wide.**
- *The office:* Squad → add a boy born 14 June 2012 → the list names "U14A · too old: U15 this year"; she picks U15A. Settings → School → Season: boys over their side's group, each with a suggested side, none moved without a tap.
- *The coach:* adds a boy born 2012 to his U14A sheet and reads "*name* is U15 for 2027 and cannot play U14A", with the way to the office. He removes a boy; it works.
- *The scorer:* the pad shows a bowler's limit as overs, unchanged from the day before.

**Proofs and walk, slice 2.** A name is refused when it reads as another side's code, repeats another's name or holds a player's name; a one-side coach is refused; a played match keeps the name of its day; search finds a side by either; no public response carries a boy's own group. Walk: the director names the `1XI` "First XI", sees it on the fixture list, the pad and the public page, renames it, and last week's scorecard still reads the old name.

## 8 · Decided (Kameel, 26 Dec 2026)

"Yes to all four": Q1, Q2, Q3 and the timing in Q6, as he was asked them. Q4, Q5 and the club's day in Q6 are the lead's, technical, and he may overrule them.

| # | Question | Recommendation |
|---|---|---|
| Q1 | A boy born on 1 January stays with his birth year (born in 2012: U15 in 2027); and the rule starts with the 2027 season, earlier sheets standing as judged? | Yes |
| Q2 | No child's bowling limit changes in slice 1; limits are re-mapped only after a named person (the pilot school's director of cricket, or the union) confirms the bands? | Yes |
| Q3 | Where names are switched off for an age group, the switch is carried up one group so no hidden name appears, and the office is told? | Yes |
| Q4 | No per-school cut-off; a union that measures otherwise sets the day on its own competition? | Yes |
| Q5 | `team_code` stays the key; a side's name sits beside it and is never used in a permission check? | Yes |
| Q6 | Team names and own groups past U16 wait until after the pilot; and for clubs the age is read on the 1 January inside the season, until a union says otherwise? | Yes |

**Not reopened:** the closed list of team codes (db/09); the office alone correcting a date, and the held limit after it (REDATING); nothing moving by the clock (SEASON_ROLLOVER §3); the bowling limits being the platform's.
