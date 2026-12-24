# Brand placements: selling a space without selling a child

**Status:** design (Fable, 23 Dec 2026), answered by Kameel the same day: §13.1 is what he decided, and it wins wherever another section says otherwise. Nothing built. The build comes after the pilot.
**Asked for by:** Kameel, 23 Dec 2026: "we are going to sell advertising or brand placement within our app … We don't have a management tool for this particular thing where we would be managing ads or brand placements for different matches, events, leagues."
**Reader:** Kameel first (§0, §1, then §13); then counsel (§14); then Opus, who builds from §12.
**Read for it:** `db/08_schema_programme.sql` 3066–3600 (`sponsor_category`, `sponsor`, `sponsorship`, the exclusivity trigger, `broadcast_state()`); `db/156` (the module switch); `packages/policy` (`sponsorship.*`, the `sponsorship` and `finance` roles, §11.6 of `separation.test.mjs`); `SponsorsView.jsx` and `sponsorRoutes`; `docs/policy/PUBLIC_DATA.md`; `SCRBRD-083_public_pages.md` §0, §1, §3, §5; `SCRBRD-133_immersive_match_centre.md` §0, §2, D13; `PLATFORM_CONTROLS.md` §0, §1; `GUARDIAN_TERMS.md` §1 and its "left out" line; `RECOGNITION_design.md` §0; backlog SCRBRD-036; the Antigravity assessment §1.3. Everything else is an assumption, listed in §15.
**Public repository:** this document holds no price, no brand's name and nobody being approached. "Kestrel Motors" and every other name in a sketch is invented.

---

## 0 · In one page

SCRBRD already has the start of this: a school can record a sponsor, place it on one of four surfaces, sell category exclusivity, and the database refuses alcohol, gambling, tobacco and party politics. Three things are missing. **Nobody but a school can sell**, so a league or SCRBRD itself has no row to write. **Nothing is approved, ended early or taken down**: a placement is live the moment it is typed. And **no screen draws a sponsor**, so today's tool is a diary of deals that appear nowhere. Production holds no sponsor, so the model can change freely.

The design is a **booking desk** with five nouns. An **advertiser** is the brand: one row for the whole platform, with its category, so a category is decided once and a brand in the news can be stopped everywhere in one act. A **campaign** is one seller's deal with that advertiser: the dates, the money (masked), the exclusivity. A **booking** puts the campaign on one **spot** (a named place on a page) in one context (a school, a league, an event, a match). **Artwork** is what is drawn: in the first version a name in type, a colour and one optional line of words, approved by a second person before it shows.

**Three rules carry the weight.**

1. **Every spot has one owner, by rule.** A school owns the spots on its own pages. A league or an event belongs to whoever organises it, and its organiser owns the one line that names it. SCRBRD owns its own front page and nothing else. SCRBRD may sell a league's line only where the organiser has said so in writing, and that grant is a row in the database. Nobody's deal can silence another owner's spot unless that owner has signed up to it.
2. **A brand attaches to a team-level thing and never to a child.** A match, a table, a fixture list, an innings break, a result. Never a boy, his fifty, his honour, his record, or a card that can be shared with his name on it. No signed-in screen carries a brand at all in the first version, so nothing SCRBRD knows about the person looking can ever choose what is shown. Everybody who opens a page sees the same thing.
3. **A page about a school's children shows a brand only after that school has said yes,** has told its parents, and has not refused that brand. Either school in a match can take a brand off that match's page at once. Taking down needs one person; putting up needs two.

**What a brand gets back** is a report made from the fixture list and the ball log: fixtures carried, balls bowled, minutes the match was live while the spot was booked. Not views, reach or clicks, because nothing counts them. A brand never signs in; it is sent a page that prints to PDF.

**Switches.** Off everywhere by default. One hold table stops everything, or one school, one league, one spot, one advertiser or one booking, on the next request. A school on a free pilot has no grant, so nothing shows there.

**Order of building.** The first slice finishes the school's desk and draws a sponsor on the two public surfaces that name no child at all: the school's fixtures page and the stream. The match page, where consenting boys are named, waits for counsel (§14 C1).

---

## 1 · Where this differs from the lead's proposal

The lead's outline is mostly right: the booking desk, approval before showing, the school's "no", no ad network, no tracking, nothing in the pilot. Six points in it are wrong or need tightening.

1. **"SCRBRD sells leagues and events."** SCRBRD does not own them. A league belongs to its organiser (a union, an association, a host school), and running the software is not a right to sell its name. SCRBRD sells a league's line only under a recorded grant from the organiser (D3). Without one the line stays empty.
2. **"Each school sells its own matches" and "SCRBRD sells leagues" meet on every league match page,** so the meeting is the normal case, not the edge. The answer is two different spots on that page with two owners (the league's title line, the home school's partner row), not a rule about who wins (D2, D5).
3. **League-wide exclusivity as built is a promise nobody could make.** `sponsorship_covers()` resolves a competition scope to every entrant school, so one school's row can silence the others, and the trigger lets the *new* placement's own school sign the waiver over somebody else's exclusive deal. Exclusivity must stop at the seller's own spots, reach another owner only by that owner's recorded acceptance, and be waived only by the party that sold it (D6, D7).
4. **"Moments such as a fifty or a hat-trick."** No. A fifty is a child's act and its card carries his name where he has consent. "Fifty, presented by a bank" is a brand beside a child's name, which the same proposal forbids two lines later, and it is the first step towards the sponsor-linked rewards the Antigravity assessment already refused. Team moments only: the innings closing and the result (D12). The same reason rules out a sponsor's name on an award.
5. **"The ground display between overs."** Thirty or more interruptions a match, each over a line that names the bowler. The display gets one panel in its rotation and a line on two team cards instead (D14).
6. **"Time on screen."** Nothing can measure it without a viewer's device reporting back, which is the tracking the proposal rules out. What can be said truthfully is how long the match was live while the spot was booked. The report says "minutes available", never "minutes seen" (D27).

Two "never" lines are widened: the scorer's pad carries no brand at all (not only during play; the pad's other screens list the squad), and no signed-in screen does in the first version (D10).

---

## 2 · Decisions

| # | decision | reason |
|---|---|---|
| **D1** | Five nouns: advertiser, campaign, booking, artwork, spot. `sponsor` and `sponsorship` are replaced; `sponsor_category`, the masked money and the waiver idea are kept (§4) | today's `sponsorship` row is the deal, the placement and the approval in one, and can only belong to a school |
| **D2** | Every spot has exactly one owner, derived from the surface and the fixture, never chosen on the booking | "who may sell this" is then a lookup, not a negotiation, and two sellers never want the same pixel |
| **D3** | A competition's or event's title line belongs to its organiser. Another seller (SCRBRD included) books it only under a `rights_grant` row: who granted, to whom, for what, until when, the document's reference | SCRBRD is the operator of the software, not the owner of the league |
| **D4** | SCRBRD's own inventory is the front page `/` only | every other public page is about some school's children |
| **D5** | On a match page: the title line is the organiser's, the partner row is the home school's. The away school's sponsor is not drawn there in v1 | one host, one partner row; two schools' banks side by side is a conflict the page would have to referee |
| **D6** | Exclusivity covers the seller's own spots. It reaches another owner's spots only by that owner's **accession**: a signed row, by the holder of the waiver capability there | a promise about somebody else's page is not the seller's to make |
| **D7** | A waiver is signed by the party that **sold** the exclusivity, not by the newcomer | today's trigger checks the new placement's school, so the school that wants to break the promise is the one that waives it |
| **D8** | The `province` exclusivity scope is removed | nobody owns a province; a provincial body can sell its own competitions under D3 |
| **D9** | A brand is drawn only on **signed-out** surfaces: the public pages, the ground display's public feed, the stream overlay | they already go through one server path with the names rule applied; and see D10 |
| **D10** *(changed, §13.1: adults' screens may, after their own design)* | No signed-in screen carries a brand in v1: not the pad, a pupil's app, Family, the coach's screens, notices, emails or push | with no brand where SCRBRD knows the reader, nothing known about a person can select an advert, by construction rather than by promise (Q2) |
| **D11** | A brand attaches to a team-level thing. Mechanically: the brand's component takes no player label and is never inside a component that does; no sentence, `aria-label`, share card or link preview holds both a brand and a player's label | "beside a child's name" needs a test a walk can run (§5.2) |
| **D12** *(changed, §13.1: they may be sold)* | No individual moment is ever presented by anyone: no four, six, wicket, fifty, five-for or hat-trick card. Team moments only: innings closed, and the result | §1 point 4 |
| **D13** *(changed, §13.1: awards may be sold)* | No honour, award, achievement or record ever carries a brand, signed in or public | Recognition is "school-issued, unmonetised"; a sponsor's name on Player of the Match is a brand on a child |
| **D14** | The ground display: one **partner panel** per cycle, 12 s, last in the order, and a line on the innings-closed and result cards. Not between overs. It yields at once to any moment card, and is absent from the Stopped hold | §1 point 5; and a brand vanishing only when play stops for an injury would announce the injury |
| **D15** | The brand's data rides in the public header read through one definer function, `public_brand_slots()`. `broadcast_state()` stops carrying a sponsor | SCRBRD-133 D13: the display must never read `broadcast_state()`; one resolver means one place for every check |
| **D16** | v1 artwork is type: the name (24 characters), an accent colour, one optional line (40 characters). No image, no animation, no sound, no script, no third-party request, ever for the last four | no image pipeline, no photograph of anybody, about 100 bytes on the wire, and it fits under the bundle ceiling (Q10) |
| **D17** | The brand's colour is an accent bar; the name is drawn in the theme's own ink on the theme's own surface | readable in both themes and at ten metres without trusting a brand's colour for contrast |
| **D18** | No link in v1. A spot is a name, like a boundary board | a tap from a child's phone hands the brand an address and, unless stripped, the page he came from (Q5) |
| **D19** | A category has three standings: permitted, **second look**, refused. A brand that shares its name with a refused product is in the refused category | "nutrition", "health" and "banking" are permitted today and each hides things that should not be shown to children (§6.2) |
| **D20** | The advertiser's category is set on the platform's one row and confirmed by a platform person who did not create it | a school must not be able to file an energy drink under "retail" |
| **D21** | A booking goes live only when: the advertiser is confirmed, the artwork is approved by a second person, the school's "yes" is in force for every school with children on the page, no hold or refusal applies, and today is inside its dates | each is a separate fact with a name and a time on it |
| **D22** | New capability `sponsorship.approve` (principal at a school; a second platform person for platform campaigns). The approver is never the row's author; a trigger refuses it | the people who place boards are the people under pressure to place this one |
| **D23** | Taking down needs one person and a reason; it takes effect on the next request. Putting back needs the full approval again | removing is the safe direction (PLATFORM_CONTROLS D17's shape) |
| **D24** | A taken-down or absent brand leaves nothing: the row closes up, with no "advertisement removed" and no house advert | an empty frame is itself a message about a brand or a school |
| **D25** | Money is masked per party. A seller reads its own campaign's value. Every other party reads only its own `campaign_share` row | a school hosting a league deal needs its share, not the league's contract |
| **D26** | SCRBRD does not read the value of a school's own campaign. If a share is owed to SCRBRD, the school's share row says so | the platform stops at the schoolhouse door (PLATFORM_CONTROLS D20) (Q8) |
| **D27** | The report's figures come from the fixture list and the ball log only: fixtures, balls, live minutes, days. No view, reach, impression, click or audience figure exists | "it does not know its audience" (db/08) |
| **D28** | A brand never signs in. The seller prints a report page to PDF and sends it. SCRBRD-036 stays unbuilt | an external account in a system full of children's records is the back door §11.6 names; a PDF cannot be escalated |
| **D29** | The school's "yes" is a row: the principal, the authority he acts on, the date parents were told, in force 14 days after that date | parents hear before the first spot, not from it |
| **D30** | A school may be stricter than the platform (refuse a category, a campaign, one fixture), never looser | each school speaks for its own children (PUBLIC_DATA §1.2) |
| **D31** | Either school with children on a page may refuse a brand there. A league campaign shows on a school's fixture pages 7 days after that school was told, unless it refused; it may still refuse later | silence is acceptable only inside a standing "yes", and only with a window |
| **D32** | One `brand_hold` table, seven scopes (§11), shaped like `freeze`. A match or school freeze, or a suspended school, also stops every brand on its pages | one place to stop everything; and no brand sits on a page during an incident |
| **D33** | Off by default at every layer. The `sponsors` module needs a platform grant per school, with a reason and an end date | PLATFORM_CONTROLS D3, D4; a pilot school simply has no grant |
| **D34** | A page that has had no fresh read for five minutes drops its brands | a brand taken down must not live on in a phone that lost signal |
| **D35** | The role names of anything commercial contain `sponsor` or `partner` | §11.6's test already holds every such role to nothing sensitive |

---

## 3 · Who owns which space

### 3.1 The rule

| spot | owner | who may book it |
|---|---|---|
| a school's fixtures page; the partner row on a match it hosts; its ground display; its stream; the team-moment line on its home matches | the **school** (the home school for a match) | the school; nobody else, ever |
| the title line of a competition or an event, on its table page and on the header of each of its match pages | the **organiser** | the organiser; or another seller under a `rights_grant` (D3) |
| the front page `/` | **SCRBRD** | SCRBRD |

The owner is computed from the fixture and the surface. A booking that names a spot its seller does not own, and has no grant for, is refused by a trigger.

### 3.2 Where they meet

| case | what happens | who may refuse, and by when | what the brand is told |
|---|---|---|---|
| **A league deal at a school with its own bank** | Both show: the league's bank on the title line, the school's bank on its partner row. Neither deal's exclusivity reaches the other's spot (D6). If the league wants "the only bank on any page of this league", each school must accede, and a school with a standing bank cannot accede until that deal ends or its seller waives | The school refuses the title line on its fixture pages within 7 days of being told, or at any time after | Before signing: "exclusive on the league's own line; on the pages of N of M schools that have acceded". After: the fixtures it ran on. Never a school's reason |
| **The away side's sponsor** | Not on the match page (D5). It shows on the away school's own fixtures page. The away school may still take the home school's partner off this match's page | The away school's publisher, up to and during the match, one tap | The fixture is dropped from the report with the mark "not carried" |
| **A neutral ground** | "Home" is whatever the fixture records. The partner row is that school's; if it is not on the platform, the row is empty. Whoever opens the display at the ground may tick "no partners on this screen" | The person setting up the screen; either school | as above |
| **A festival** (an event that is not a competition) | An `event` row: a name, an organiser, dates, its fixtures. The organiser owns the event's title line. Each fixture's partner row stays with its home school; a festival that wants every row asks each school to accede | Each school, 7 days from the day it is told or enters | N of M, as for a league |
| **A union's competition** | The union is the organiser. If the union has no account, its title line is empty until a `rights_grant` is recorded; the person recording it names the union's signatory and the document | The union, by ending the grant; each school as above | That the booking rests on the organiser's grant, and ends with it |
| **A school that joins mid-season** | It was in nobody's count when the deal was signed. The title line reaches its fixture pages 7 days after it is told, if its own "yes" is in force and it has not refused. Its own deals are untouched. Nothing is back-dated | The school, from the day it joins | The count rises from the date it took effect; the report dates it |
| **A school with advertising off, or on a pilot** | No brand on any page of its fixtures, home or away, title line included | Nothing to refuse | Told before signing which schools are not carrying brands at all |
| **Two exclusive deals collide** | The second is refused by the trigger, naming the standing deal, its scope and its end date, as today | The party that sold the first may waive in writing (D7) | Nothing, unless the seller chooses to tell it |

A school's refusal is a dated row with a name on it and is ended, never deleted. A refusal may name one campaign, one advertiser, one category, or one fixture ("no partners on this fixture": a memorial match, a hard week at the school).

---

## 4 · The model

### 4.1 Kept, changed, replaced

| today | becomes | why |
|---|---|---|
| `sponsor_category` (`permitted` true/false, written only by migration) | **kept**; `permitted` becomes `standing` (`permitted`, `second_look`, `refused`), with new rows (§6.2) | the present-and-refused idea is right; two standings are too few |
| `sponsor` (one school's, name, category, `logo_text`, `logo_bg`) | **replaced** by `advertiser`: platform-wide, name, category, `standing` (`proposed`, `confirmed`, `held`), who proposed, who confirmed | one row per brand so a category is argued once and a hold reaches every seller's bookings; a brand's name and category are public by nature |
| `sponsorship` (school, placement, optional match, dates, value, share, exclusivity, waiver) | **replaced** by `campaign` (the deal) and `booking` (the placement) | one deal buys several spots; approval and take-down are per placement |
| `sponsorship_masked` | **kept in shape**: `campaign_masked`, and `campaign_share` read row by row (§8) | |
| the exclusivity trigger and `sponsorship_covers()` | **changed**: on `campaign`; scopes `own` (all the seller's spots), `competition`, `event`; plus acceded schools (D6); `province` and `platform` removed; waiver checked at the exclusive campaign's seller (D7) | |
| `broadcast_state()`'s sponsor CTE and three columns | **removed**; the overlay reads `public_brand_slots()` | D15 |
| placements `broadcast_overlay`, `scorecard_footer`, `fixture_list`, `ground_board` | **spots** `stream_plate`, `match_partner`, `fixtures_partner`, `ground_board` (§5) | `ground_board` is a painted board at the boundary: recorded for the diary and for exclusivity, drawn by nobody |
| `sponsorship.read`, `.manage`, `.exclusivity.waive`, `.finance.read`; the `sponsorship` role | **kept**; `sponsorship.approve` added (D22); platform capabilities `platform.partner.manage` and `platform.partner.approve`, never in one role | |
| the `sponsors` module flag (db/156) | **kept** as the per-school layer of §11 | |

### 4.2 The tables, in words

- **`advertiser`**: `name`, `category`, `standing`, `proposed_by`, `confirmed_by` (never the proposer), `held_reason`. Unique on the normalised name. No contact, no money.
- **`campaign`**: `seller_kind` (`school`, `organiser`, `platform`) and the seller's id; `advertiser_id`; `starts_on`, `ends_on`; `contract_value` and `contract_ref` (masked); the brand's contact person (masked, adult, business details only); `exclusive`, `exclusive_scope`, the competition or event it names; `waiver_note`, `waived_by`, `waived_at` as today; `status` (`draft`, `agreed`, `ended`, `cancelled`); `agreed_by`. Ending early sets `ends_on` and a reason; nothing is deleted.
- **`campaign_share`**: `campaign_id`, the party (a school, an organiser, the platform), a percentage or a fixed sum, a note. Each party reads its own row.
- **`campaign_accession`**: `campaign_id`, `school_id`, `accepted_by`, `accepted_at`, `ended_at`. The trigger adds an acceded school's spots to the campaign's exclusivity.
- **`artwork`**: `campaign_id`, `wordmark` (24), `accent` (a hex colour), `line` (40, optional), `status` (`submitted`, `approved`, `withdrawn`), `submitted_by`, `approved_by` (never the submitter). Never edited once approved; a change is a new row and a new approval. The `line` passes the public news scan (PUBLIC_DATA §5a) so it cannot name a boy.
- **`spot`**: the vocabulary, written only by migration like `sponsor_category`: `key`, `surface`, `owner_rule`, `drawn` (false for `ground_board`).
- **`booking`**: `campaign_id`, `spot`, the context (exactly one of: a school, a competition, an event, a match, the platform), `artwork_id`, `starts_on`, `ends_on`, `approved_by`, `approved_at`, `taken_down_at`, `taken_down_by`, `taken_down_reason`. Where two bookings want one spot, the more specific context wins (a match's over its school's season), as `broadcast_state()` orders them today.
- **`rights_grant`**: grantor (organiser), grantee (seller), the competition or event, dates, `document_ref`, the grantor's signatory by name and office, `recorded_by`, `ended_at`.
- **`event`** and **`event_fixture`**: only if no table for a festival exists (§15 A3).
- **`school_advertising`**: the school's "yes" (D29): `agreed_by`, `authority_note`, `parents_told_on`, `ended_at`; and **`brand_refusal`**: a school's "no" (§3.2).
- **`brand_hold`**: §11. **`campaign_report`**: the figures as issued, so a later correction never silently changes a report already sent (§9).

### 4.3 The one public read

`public_brand_slots(p_surface, p_match | p_competition | p_school)` is SECURITY DEFINER, named-column, and returns at most one row per spot: `spot`, `wordmark`, `accent`, `line`. No id, no date, no seller, no money: the allowlist rule of SCRBRD-083 §1.4. It returns nothing unless every test of D21 passes for **every school with children on that page**, the fixture or competition is published, and the fixture is not marked "no partners". A missing fact returns nothing (fail closed). A hold, a refusal, a take-down, an ended "yes" and a withdrawn artwork each drop the public cache through the same notify path a withdrawn consent uses.

What it returns depends on the page and the date and on nothing else. It takes no argument about the reader and reads no header, cookie or session, and a test asserts the function's signature and body hold none.

---

## 5 · The spots

### 5.1 One row each

Every spot is type and one accent bar (D16, D17), carries a visible label saying what it is, is not a link and cannot be tapped (D18), and adds no request: its three strings arrive in the public header the page already fetches.

| spot | surface | what is drawn | at 390 | at 1366 | ground display | shows when | never |
|---|---|---|---|---|---|---|---|
| `fixtures_partner` | the school's public fixtures page | "Fixtures partner · **Kestrel Motors**" and the line | one row under the school's name, full width inside the 16px gutters, 48px high; label 12px, name 16px | the same row at the right of the header, 320px at most | none | the page is served and D21 passes | on a school with nothing published |
| `match_partner` | the public live page and scorecard | "Match partner · **Kestrel Motors**" | one 40px row between the page header and the Board; on a finished scorecard, a footer row under the result | in the header row, right-aligned, 280px at most | none (see `display_panel`) | the fixture is published by both sides shown, and D21 passes for both schools | inside the Board, the scorecard table, the commentary or any card; on a "no partners" fixture; **not built until C1 is answered** |
| `title` | the table page; the competition or event line of each of its match pages | "U15 League, presented by **Kestrel Motors**" | on the table page a 48px header row; on a match page the words follow the competition's name at 12px and wrap to a second line | the same, on one line | on the pre-toss and result holds, after the competition's name | the competition is published; on a match page also D21 for both schools | beside a standings row; on a leaderboard (there is none in public) |
| `team_moment` | the innings-closed card and the result card, public page and display | a second line on the card: "with **Kestrel Motors**" | the card's own small size, never under 12px | the same | the corner card's second line, 6 s with the card | the card arrives while the page is open | on a four, six, wicket, milestone, hat-trick, penalty, free hit, revision or stoppage; on the innings-break panel that lists top scorers |
| `display_panel` | the ground display's public feed | a whole panel: the label "Match partner", the name as the panel's headline, the line under it | n/a | n/a | one turn of 12 s, last in the cycle (one turn in seven), at the panel title and headline sizes of SCRBRD-133 §2.6, Daylight and Floodlit | the cycle is running | with a moment card on screen (it yields to the next panel at once); in the Stopped, innings-break and result holds; in the first cycle after a wicket; where the person who set the screen up ticked "no partners" |
| `stream_plate` | the stream overlay | a plate at the end of the score bar: the name, 24 characters | n/a | on a 1920×1080 canvas, 360×64 at most | n/a | the broadcast is published and D21 passes | the overlay names no child at all today (role words), so nothing else applies |
| `home_partner` | the front page `/` | "SCRBRD is supported by **Kestrel Motors**" in the footer band | 48px, full width | 48px, centred, 480px at most | none | SCRBRD's own campaign is live | beside a listed fixture's row |
| `ground_board` | none: a painted board | nothing | | | | | recorded only, so the diary and the exclusivity rule know of it |

**Both themes.** The name is in the theme's ink on the theme's surface; the accent is a 4px bar. A brand's own colour never sits behind text, so contrast is the theme's and already passes.

**No signal.** The strings arrive with the header and are held no longer than the header. A page whose last good read is over five minutes old drops every brand and keeps the score (D34). A brand can therefore be missing when it should show; it cannot show when it should not.

**Low-data mode.** Drawn as usual: there is nothing to fetch. If image artwork is ever added (Q10), low-data mode shows the type version and fetches no image.

**Motion.** None. The partner panel enters with the panel cross-fade every panel has and nothing in it moves. Reduced motion: a cut.

**The bundle.** The public pages are at 466 KB of 470. The component is a label, a bar and two strings: the budget is **1.5 KB**, with no new dependency and no image code. If the first slice cannot fit, the builder stops and reports; raising a ceiling is Kameel's act, not a builder's.

### 5.2 "Presented by", on a page where names appear by consent

A public match page names a boy as "D Erasmus" where consent is recorded. The partner row and the title line are on the same page. The rule (D11) is about **attachment**, and it is checked by a browser walk:

- the brand component accepts `{spot, wordmark, accent, line}` and no `{label}`; it is never a descendant of a component that takes `{label}` (the Board's batter rows, the scorecard, the commentary, the moment cards, the graphics pack);
- no rendered sentence and no `aria-label` contains both a brand and a player's label;
- a moment card, a share card and a link preview never contain a brand, so the thing that gets forwarded to a family group has a child or a brand on it, never both;
- on the display, the partner panel and a moment card are never on screen together (D14).

This is the rule a newspaper's scorecard and a boundary board already live by: the brand is on the page; it is not on the boy. It is also **co-visible**, and a screenshot of the whole page shows both. Whether that is acceptable for a child whose parent agreed only to "his name on a public scorecard" is the first question for counsel (C1), and it is why `match_partner` is not in the first slice. The stricter alternative, brands only on surfaces that carry no label at all, is Q3.

The brand's presence never depends on the children: the same row shows whether every boy is named or none is, so it can never reveal who has consent (SCRBRD-083 §1.3).

---

## 6 · Children

### 6.1 What a spot may say, link to and look like

- **Say:** the brand's name and one line of 40 characters. The line may describe the brand or its support ("Proud partner of school cricket"). It may not: address the reader as a child or tell him to ask a parent; make an offer, name a price or a discount; invite an entry, a download, a sign-up or a "scan here"; claim anything about health, performance, growth or results at sport or school; name or allude to a pupil, a coach or a team's selection; use urgency ("today only").
- **Link to:** nothing (D18). No QR code on the display. If links are allowed later (Q5): one fixed address per advertiser, approved with the artwork, opened with no referrer and no parameter of any kind, and never counted, so no click carries who clicked.
- **Look like:** type and an accent bar. No photograph or drawing of any person, so the question of a child in an advert does not arise. No mascot or character aimed at children. Nothing that imitates the score, a card, a notice or the app's own controls. Always under a visible label ("Match partner", "presented by"), so nobody mistakes it for the school's words.
- **No targeting.** One page, one date, one answer (§4.3). Nothing is selected by age, age group, school, sex, race, language, place, device or anything known about a child or a family, and age group is not a booking context: a campaign cannot be bought "on the U13s". No cookie, no identifier, no pixel, no third-party request, no ad network, no auction.
- **No direct marketing.** No notice, push, email or message carries a brand, and no list of parents, pupils or staff is ever given, sold or matched to a brand (D10).
- **Never placed:** on the pad; on any pupil's screen; on a parent's screens; on a team sheet, a profile, a passport, an honour, a record or a board; on anything about health, load, availability, conduct, safeguarding, lifts or consent; on a sign-in or sign-up screen; on a notice of any kind.

### 6.2 Categories

Refused today: alcohol, gambling, tobacco and vaping, political. Proposed (Q7 asks Kameel to confirm the line between the two lists):

| standing | categories | why |
|---|---|---|
| **refused** (added) | energy and high-caffeine drinks; sports and "performance" supplements; credit and lending (loans, store credit, buy-now-pay-later); crypto, forex and trading platforms; dating; weight loss and cosmetic procedures; age-restricted films and games; weapons | each is either unsafe for children, unlawful to sell to them, or a product sold on a promise a child cannot weigh |
| **second look** | fast food, confectionery and sugary drinks; health and medical services; pharmacies; religious bodies; other schools, academies and paid coaching; competitions and prize draws by any brand; recruitment agencies and sports agents | a local takeaway on a first-team board is ordinary school life; the second look is so that somebody decides it, name only, with no product, offer or mascot |
| **permitted** | as today, with `nutrition` and `health` narrowed by the rows above, and `banking` meaning accounts and savings, never credit | |

A **second look** means: the platform's second person confirms the advertiser (D20) with a written note of what was considered, the artwork may carry the name only (no line), and the principal's approval note is required, not optional. **Brand-sharing:** a soft drink, a clothing line or a "zero" product that carries a refused product's name is in the refused category (D19). A brand's parent company in a refused category is noted on the advertiser's row and is a second look.

### 6.3 Where the law sits

These are questions, not answers, and they are in §14: the Advertising Regulatory Board's code and its section on children; the Consumer Protection Act on marketing and promotional competitions; POPIA on a child's information, on further processing for a new purpose, and on who the responsible party is when the operator earns from a school's pages; draft food-labelling rules that restrict marketing foods to children; the schools' own governance of sponsorship money. The design is built so that most of them have an easy answer: no child's information is used for, given to or measured by any advert.

---

## 7 · Approval, and taking one down

### 7.1 Who signs

| step | a school's own campaign | an organiser's | SCRBRD's |
|---|---|---|---|
| propose the advertiser | `sponsorship.manage` | the organiser's manager | `platform.partner.manage` |
| confirm the advertiser and its category (once per brand) | `platform.partner.approve`, never the proposer (D20) | the same | the same |
| agree the campaign (dates, money, exclusivity) | `sponsorship.manage` | the organiser's manager | `platform.partner.manage` |
| waive an exclusivity, or accede to another's | `sponsorship.exclusivity.waive` (the principal) | the organiser's head | two platform people |
| approve artwork and each booking | `sponsorship.approve` (the principal), never the author (D22) | the organiser's approver | `platform.partner.approve`, never the author |
| the school's "yes" to brands on its pages | the principal, naming his authority (D29) | n/a | n/a |

The office and the sponsorship lead place; the principal approves. That is the split the waiver already has, for the same reason. The platform's seller and the platform's approver are two roles (`partnersales`, `partnerapproval`), neither holds anything sensitive, and §11.6's test covers both by name (D35). A principal who is also the only person in the office cannot approve his own row: the booking waits for a second holder, and the desk says so in words.

### 7.2 Taking one down at once

| who | what he can stop | how |
|---|---|---|
| either school with children on the page: `broadcast.publish` for one fixture, `sponsorship.approve` for a campaign or a category | that brand on that school's fixture pages, home or away | one tap, a reason of ten characters or more |
| the spot's owner (school, organiser) | the booking or the whole campaign | the same |
| the platform: any holder of `platform.partner.approve` or `platform.tenant.manage` | an advertiser everywhere, a spot everywhere, a school, a league, or everything | a `brand_hold` row (§11) |

One person is enough, at any hour (D23). The public cache is dropped on commit, so the brand is gone on the next request, and from a phone without signal within five minutes (D34). The reason is free text and is refused if it names a boy (the news scan again).

**The three cases.** *A brand in the news:* the platform holds the advertiser; every seller's bookings for it stop, and each seller's desk shows "held by SCRBRD on 14 March" with no reason beyond the platform's own words. *A complaint:* the "About partners" page (§10.3) gives the school's and SCRBRD's contact; whoever receives it takes the brand off that school's pages first and asks afterwards. *A mistake* (wrong name, wrong fixture, a line that should not have passed): the approver withdraws the artwork, which stops every booking that uses it; a corrected artwork is a new row and a new approval.

**In its place:** nothing (D24). The row closes; the title line reads "U15 League" and stops. **The brand is told** by the seller, outside the app: that it was taken down, from when, on how many fixtures. Never who asked or why, unless the seller chooses to say.

**Putting it back** is a new approval by the second person, and for a platform hold a lift by a platform person who did not place it. Every one of these acts is a row in the control log (PLATFORM_CONTROLS D19): who, what, from and to, why, when, who seconded.

---

## 8 · Who sees the money

| reader | sees |
|---|---|
| a school's `sponsorship.finance.read` (the sponsorship lead, the bursar where assigned) | its own campaigns: value, contract reference, every share row of that campaign, the brand's contact |
| a school's `sponsorship.read` (office, director of sport, coaches as today) | who sponsors what, where and until when; no value, no share, no contact |
| a school hosting an organiser's or SCRBRD's campaign | the brand, the spots on its pages, the dates, its count of fixtures carried, and **its own share row**. Not the campaign's value, not another school's share, not how many schools share |
| the organiser | its own campaigns in full; each school's share row it wrote |
| SCRBRD's `platform.partner.manage` | SCRBRD's own campaigns in full; for anybody else's campaign, only a share row that names SCRBRD (D26) |
| SCRBRD's other platform roles, support sessions included | no money. A support session into a school reads what the hour's role reads, as today |
| the public, the brand, everybody else | nothing. `public_brand_slots()` selects no money column, as `broadcast_state()` selects none today |

**What the tool records, and no more:** the agreed value, a contract reference (a string: the document lives in the seller's own files), the share rows, and the dates. It raises no invoice, records no payment, holds no bank detail and does not chase. It prints a **statement of shares** per party per period, so a school can check what a league says it is owed. Invoices stay in each party's own books.

**Sensitivity.** These figures are commercially confidential and are not personal information about anybody, so they stay at level 1 on the policy scale, protected by their own capability, as the scale's note already says. The brand's contact person is an adult's business details and is masked with the money.

---

## 9 · What a brand gets back

### 9.1 The figures, and how each is made

| figure | made from | says | must not be read as |
|---|---|---|---|
| **Fixtures carried** | published fixtures in the booking's context and dates where D21 passed at the first ball | the spot was up for this match | that anybody opened the page |
| **Fixtures not carried** | the same list, where a refusal, a hold, a "no partners" mark or an unpublished side stopped it | counted, with the one word "not carried" | a reason; none is given |
| **Results** | match status: completed, abandoned, no result | how the fixtures ended | |
| **Balls bowled** | non-void `ball` events of the carried fixtures | how much cricket was played under the name | attention, or deliveries "seen" |
| **Live minutes available** | first ball's time to the last ball's, less recorded stoppages, for carried fixtures scored live. A backfilled or imported match has no true clock and counts for fixtures and balls only | how long the match was live while the spot was booked | time on screen, time viewed (§1 point 6) |
| **Days on a page** | calendar days the booking was live on a table, fixtures or front page | availability | visits |
| **Display and stream** | fixtures for which the school issued a display link; fixtures whose broadcast was published | the school set it up | that a screen was on, or a stream was watched |
| **Days taken down** | `taken_down_at` to restoration or the end | the gap, plainly | |

The fixture list in a report is team-level: date, teams by code, competition, result, the figures above. No player's label, no top scorer, no "match in which D Erasmus made a hundred", no photograph, no school the brand's spot did not run on.

**It never claims** views, visits, reach, impressions, an audience, clicks, engagement, demographics, ages, places, devices or "seen by". The report's first paragraph says so in a sentence, so that a brand's own agency does not invent the figure: *"SCRBRD does not count or identify who looks at a page. These figures describe the cricket your name stood beside."*

**As issued.** A report is stored when it is made (`campaign_report`), with its date. A ball corrected afterwards changes the next report, not the one already sent; a reissue is marked "reissued" with the date.

### 9.2 No sign-in

The seller opens the report page at the desk, prints it to PDF with the browser, and sends it himself (D28). There is no brand account, no shared link and no email from the app in v1. SCRBRD-036 (an external sponsor viewer) stays unbuilt: its own entry names the trap, "sponsor entitlement must never become a back door into protected participant data", and the cheapest way not to build a back door is not to build the door. §11.6 keeps asserting that no such role exists.

---

## 10 · Consent, and the words

### 10.1 The school

A school switches brands on with one act by the principal (D29). The screen says:

> **Partners on your public pages.** When this is on, your public fixtures page, the public pages of your matches, your ground display and your stream may show a partner's name. You approve each one before it shows, and you can take any of them down at once. A league you play in may show its own partner on your match pages; you will be told seven days before, and you may say no. No partner is ever told anything about a pupil or a family, nothing known about a reader chooses what is shown, and no partner's name is ever placed on a pupil, an award or a record. Nothing shows until fourteen days after the date you tell your parents.
> *On whose authority are you agreeing this?* (for example a governing body resolution and its date) · *Date parents were told*

Switching off is one tap and immediate. It ends nothing in the diary; it stops everything on the school's pages.

### 10.2 A parent

**For the guardian's terms** (their "left out" line says no sentence on advertising could be traced; after this design is built one can be). Drafted, each clause traced to a decision:

> **Sponsors**
> A public page of the school's matches, a league table or the ground's screen may show a sponsor's name, chosen or accepted by the school. No sponsor is given anything about your child, nothing about him is used to choose what is shown, and no sponsor's name is placed on him, his awards or his record. No sponsor is told who looked.

Trace: "may show … name" D9, D16; "chosen or accepted by the school" D21, D29, D31; "given anything" D27, D28, §6.1; "used to choose" §4.3, D10; "placed on him" D11, D12, D13; "told who looked" D27. It goes into the **next** version of the terms when one is cut; whether a new version must be re-agreed by every parent before a school's first spot is C2.

**For the privacy notice**, the same paragraph, with one sentence more: *"SCRBRD may show its own supporter's name on its front page."*

**The notice a school sends** before its first spot, in the app's ordinary notice (which carries no brand) and by the school's own channels: *"From 14 March, the public pages of our fixtures may show a sponsor's name. Nothing about your son is shared with a sponsor or used to choose what is shown. If you would rather his name were not on a public page at all, you can change that in Family → Consents at any time."* A parent has no switch for brands themselves, because no spot is about her child; what she controls is whether his name is public, and that switch already exists and is immediate.

### 10.3 A spectator

Each public page that carries a brand has one footer link, "About partners", to a static page:

> **About partners on SCRBRD.** A partner's name on this page was approved by the school or the competition it supports. Partners pay to be named; they do not choose what you see, and nobody is shown anything different because of who they are. SCRBRD does not tell a partner who looked at a page. Some kinds of business are never shown here, among them alcohol, betting and tobacco. If something here should not be, tell the school ({school contact}) or SCRBRD ({SCRBRD contact}).

It is on the public router, `noindex` like every public page, and holds no form.

---

## 11 · SCRBRD's own switches

Nothing shows unless **every** layer says yes; any one "no" is enough.

| layer | default | who | where it lives |
|---|---|---|---|
| the `sponsors` module, platform default | **off** | `platform.feature.manage` | the feature flags as built |
| the module's grant to one school | **none**; required; with a reason and an end date | `platform.feature.manage` | `feature_grant` with PLATFORM_CONTROLS D3 and D4 |
| the school's "yes" | **off** | the principal | `school_advertising` (D29) |
| the school's refusals | none | §7.2 | `brand_refusal` |
| the holds | none | §7.2 | `brand_hold` |
| a freeze on the match or school; a suspended or archived school | n/a | PLATFORM_CONTROLS | read by `public_brand_slots()` (D32) |

**`brand_hold`** is shaped like `freeze`: a new hold is a new row, a lift is an update, a reason is required, each is in the control log. Its scopes: `platform` (everything, everywhere), `school`, `competition`, `event`, `spot` (one kind of spot everywhere, for the day a component misbehaves), `advertiser`, `booking`.

**One home.** The SuperAdmin home of PLATFORM_CONTROLS §7 gains a **Partners** block: the live holds first, then advertisers waiting to be confirmed, second-look confirmations with their notes, bookings live today by owner, and the log. A red **Stop all partners** button writes the platform-scope hold. No money is on it, and no child's name.

**The pilot.** The first school has no grant, so three layers are off before a hold is needed. Granting the module to a school is a deliberate act with a reason in the log; a school on a free pilot is not granted it, and the Partners block lists every grant so one made by mistake is seen.

**What never switches off:** a school's power to take a brand off its pages; the refused categories (changing one is a reviewed migration, as today, never a form); the rule that no signed-in screen carries a brand.

---

## 12 · Slices, in build order

All after the pilot. Each slice begins with Haiku's map and ends with Sonnet's records. Migration numbers are the next free ones when built.

| # | slice | tier | migration | screens | the test that proves it |
|---|---|---|---|---|---|
| **B1** | **The school's desk, finished, and two spots that name no child.** `advertiser`, `campaign`, `booking`, `artwork`, `spot`, `school_advertising`, `brand_refusal`, `brand_hold`; category standings and the new rows; `sponsorship.approve`; the exclusivity trigger on `campaign` with D7's waiver; `public_brand_slots()`; `broadcast_state()` loses its sponsor. Draws `fixtures_partner` and `stream_plate`; records `ground_board`. Useful alone: a school signs a sponsor, the principal approves, it shows on the school's fixtures page and stream, and anyone entitled takes it down | Opus (schema, policy, the resolver, the public component); Sonnet (the desk's forms) | yes | `SponsorsView` reworked: propose, agree, approve, end early, take down; Settings → School: the "yes"; the public fixtures page; the overlay | a db/99 section: every D21 test alone turns the row off; the author cannot approve; a refused and a brand-sharing category are refused; the waiver is checked at the seller. `separation.test` §11.6 extended. A browser walk: no `[data-brand]` on any signed-in route. The take-down walk: hold, then the next public read is empty. `check-bundle` under the ceiling |
| **B2** | **Other sellers, and the title line.** Seller kinds, `rights_grant`, `campaign_share`, `campaign_accession`, the 7-day window and its notices, the platform's roles, the Partners block and Stop all. Draws `title` on the table page and `home_partner` | Opus | yes | the platform's desk; the organiser's desk; the school's "campaigns on your pages" list with refuse; SuperAdmin → Partners | db/99: a seller cannot book a spot it does not own without a live grant; a competition's exclusivity leaves a non-acceded school's bank standing; a school reads only its own share row; a mid-season entrant is not carried before its window ends |
| **B3** | **The match page.** `match_partner`, `title` on match pages, the "no partners on this fixture" switch. **Starts only after C1 and C2 are answered and Q3 is decided** | Opus | no | the public live page and scorecard; Publication: the switch | the attachment walk of §5.2 at 390 and 1366 in both themes: no brand inside a label-taking component, no sentence or `aria-label` with both, no brand in a card or a link preview; the same row with every boy named and with none; either school's refusal empties it; stale after five minutes drops it |
| **B4** | **The ground display and team moments.** `display_panel`, `team_moment`, the title on the holds, the set-up tick. After SCRBRD-133's own phases | Opus | no | the display; Publication → Ground display | the display walk: the panel takes one turn in seven, yields to a moment card at once, is absent from Stopped, innings-break and result; no moment card of an individual ever carries a line; reduced motion |
| **B5** | **The report.** The figures of §9.1 as one function, `campaign_report`, the print page, the statement of shares | Opus (the function); Sonnet (the page) | yes | desk → Report; desk → Statement | each figure against a seeded season by hand; a "not carried" fixture is counted and unexplained; no player label anywhere in the output; a corrected ball changes the next report and not the stored one |
| **B6** | **Events.** `event`, `event_fixture`, the event's title line and accession | Opus | yes (unless A3 finds a table) | the organiser's desk | db/99: a festival's title reaches only its fixtures; each school's window runs from its own date |
| **B7** | **The words.** The terms' paragraph in the next version, the privacy notice, "About partners", the school's notice. After counsel | Sonnet, reviewed by the lead | no | the terms screen; the notice | the terms' trace table gains its rows; the notice walk: no brand in any notice or push |

Not planned: image artwork (Q10), links (Q5), audience counts (Q6), any signed-in spot (Q2), a brand's sign-in (D28).

---

## 13 · Questions for Kameel

Each can be answered "as recommended". Most consequential first.

1. **Who may sell a league?** *Recommended:* its organiser; SCRBRD only under the organiser's recorded grant, and no league deal reaches a school's own spots unless that school signs up to it (D3, D6). The other way, SCRBRD sells every league on the platform as its own inventory, is simpler to sell and is a promise about pages and schools SCRBRD does not speak for.
2. **Does any signed-in screen carry a brand?** *Recommended:* none in v1 (D10). Brands then reach spectators and parents on the public page, the display and the stream, and never a pupil in his own app. The other way reaches more adults and means deciding, screen by screen and role by role, where a brand may sit beside full names; if it is ever wanted, adults' screens only, as its own design.
3. **A brand on a public match page where consenting boys are named?** *Recommended:* yes under the attachment rule of §5.2, built third and only after counsel answers C1. The strict alternative is brands only where no player's label appears at all (fixtures page, table, front page, stream, the display's holds): less to sell, nothing to argue.
4. **Sponsored moments and awards?** *Recommended:* team moments only, and no award or honour ever (D12, D13). The other way, "fifty presented by", is the most saleable thing in the outline and puts a brand on a child's act.
5. **Links?** *Recommended:* none in v1 (D18). If later: one approved address, no referrer, no parameters, never counted.
6. **Any audience figure for a brand?** *Recommended:* none (D27). The alternative is a daily count of pages served with no identifier kept, never shown below a floor and never per match for a small fixture, where a count of nine is the nine families. It is the first thing a brand will ask for, and "we do not count who looks" is worth more to a school than the figure is to a brand.
7. **The category lists of §6.2.** *Recommended:* as drawn: energy drinks, supplements, credit, crypto and trading, dating, weight loss and cosmetic, age-restricted media and weapons refused; fast food and sugary drinks, health services, religious bodies, other schools and academies, prize draws and agents on second look. The fork that matters is fast food and sugary drinks: refuse outright (cleaner, and it turns away the local sponsors schools have today) or second look, name only.
8. **Does SCRBRD read what a school's own sponsor paid?** *Recommended:* no; only a share row that names SCRBRD (D26). A percentage of a school's deals would need that read, and would make every platform commercial role a reader of each school's contracts.
9. **A school's "yes".** *Recommended:* the principal's act naming his authority, in force 14 days after parents are told; a league's partner shows after a 7-day window unless refused; either school in a match can remove a brand from that match (D29, D31). The other way, a league's partner needs each school's explicit yes each time, is safer still and makes a league deal slow to start.
10. **Type or logos?** *Recommended:* type and an accent bar in v1 (D16). Logos mean an upload and review pipeline, images sized for each spot and theme, a low-data fallback, and raising the public bundle's ceiling or serving images outside it; brands will want them, and it is a second version once the rules have held for a season.

### 13.1 Kameel's answers (23 Dec 2026, on the Build Board)

| question | his answer | against the recommendation? |
|---|---|---|
| 1 · Who may sell a league's name | The league's organiser; SCRBRD sells it where they have agreed in writing | as recommended |
| 2 · Brands once people are signed in | **Adults' screens too** | **yes: D10 changes** |
| 3 · A brand on a public match page where some boys are named | Yes, kept apart from any name, and only after counsel agrees | as recommended |
| 4 · Sponsored fifties, hat-tricks and awards | **Yes, sell them** | **yes: D12 and D13 change** |
| 7 · Fast food and sugary drinks | Allowed after a second look, name only | as recommended |
| 5, 6, 8, 9, 10 | All five as recommended | as recommended |

**What changes.**

- **Adults' screens (D10).** A signed-in adult's screen may carry a brand. Which screens, and for which roles, is its own design, screen by screen, before any of it is built. Unchanged: never a pupil's screen, never the pad, never beside health, conduct, safeguarding, lifts or consent, never in a notice, push or email, and never chosen by anything known about the reader or a child (§6.1).
- **Individual moments and awards (D12, D13).** A four, a fifty, a five-for, a hat-trick, an award may be presented by a brand. This is the part that touches a child most directly, so it has its own design and its own answer from counsel (C11) before it is built.

**Where answers 3 and 4 meet.** Today the card for a fifty carries the boy's name where he has consent, and answer 3 keeps a brand apart from any name. Both hold if the sponsored card names the side and the moment ("A fifty for the 1st XI, presented by …") and the boy's own card, with his name, stays without a brand. That is the lead's reading, for Kameel to confirm when that design comes to him. An award is given to a named boy, so it has no such form and waits on C11.

**The order of §12 stands.** B1 and B2 are as drawn. Two slices are added after B6, each starting with a design: **B8**, adults' screens; **B9**, sponsored moments and awards.

---

## 14 · Questions for counsel

Asked, not answered. C1 and C2 gate slice B3; C3 gates any SCRBRD-sold campaign.

- **C1 · A name and a brand on one page.** A parent consented to her son's initial and surname on a public match page. Is showing a sponsor's name elsewhere on that page a further processing of his information for a new, commercial purpose, needing its own consent, or is it outside POPIA because nothing of his is used for it?
- **C2 · The terms.** Must the guardian's terms carry the sponsors paragraph and be re-agreed before a school's first spot, or is the privacy notice and the school's 14-day notice enough?
- **C3 · Who is responsible.** The school is the responsible party and SCRBRD its operator. When SCRBRD sells a spot for its own account on pages built from the school's records, does it act outside the operator's mandate, and what must the agreement with a school say?
- **C4 · The advertising code.** Which provisions of the Advertising Regulatory Board's code on children apply to a name and one line shown to an audience that includes children, and is the label "Match partner" or "presented by" enough to identify it as advertising?
- **C5 · Categories.** Are any of §6.2's permitted or second-look categories restricted by law or code for an audience of minors (food and drink under the draft labelling and advertising rules, financial products, medicines and health services), and is the brand-sharing rule (D19) what the alcohol and gambling codes expect?
- **C6 · Who may agree for a school.** For a public school, does sponsorship on a school's pages need the governing body's resolution, and do provincial rules limit advertising to learners? Is the `authority_note` (D29) the right record?
- **C7 · Competitions.** §6.1 refuses every invitation to enter anything, and §6.2 puts prize draws on second look. Is there any form of promotional competition that could be allowed to an audience including minors, or is refusal the only safe line?
- **C8 · The report.** Is a team-level list of fixtures, results and ball counts free of personal information when given to a brand, including for a small school where a team is eleven known boys?
- **C9 · A complaint.** If a parent objects to a brand on a page naming her son, is taking it off that school's pages (and her existing power to take his name off) a sufficient answer to an objection under POPIA?
- **C11 · Sponsored moments and awards** (from answer 4; gates B9). May a brand present a moment that is a child's own act, or an award given to a named child? Does it differ if the card does not name him, and does it need its own consent from a guardian, apart from the terms, that can be refused without losing anything else? Does a paid award affect a pupil's standing under any schools' or union rules on amateur sport?
- **C10 · The stream.** A stream is permanent and copyable. Does a sponsor's plate on a recording of children playing, where no child is named, raise anything the pages do not?

---

## 15 · Assumptions

Each is to be confirmed by Haiku's map or by Kameel before the slice that leans on it.

- **A1** No client screen draws a sponsor today, and production holds no sponsor, placement or category change, so `sponsor` and `sponsorship` can be replaced rather than migrated (the brief).
- **A2** A competition records who organises it, as a school or a body with an account. If it does not, B2 adds an organiser to the competition, and a union without an account is represented only by `rights_grant` rows.
- **A3** No table for a festival or a one-off event exists apart from `competition`. If `competition` already has a kind that fits, B6 uses it and adds nothing.
- **A4** The public header read of SCRBRD-083 can carry four more strings per page, and its cache is dropped by the notify triggers db/59 already has; the public pages can tell how old their last good read is.
- **A5** "Home" on a fixture is recorded and is one school. Where it is not, the partner row is empty.
- **A6** The public news scan (db/83, db/118) can be called on a short string from a trigger.
- **A7** `feature_grant` gained its reason and end date as PLATFORM_CONTROLS D3 and D4 decided, and the control log of its D19 exists or is built first.
- **A8** A principal exists at every school that switches brands on. A school with no second person cannot approve its own bookings, and the desk says so.
- **A9** First-ball and last-ball times in the log are the server's for a match scored live, and a backfilled or imported match is marked as such.
- **A10** The public bundle's 4 KB of headroom is still there when B1 is built; if not, the ceiling question goes to Kameel before any code.
- **A11** The away school's sponsor staying off the match page (D5), the 7-day and 14-day windows (D29, D31), the five-minute stale rule (D34) and the one-turn-in-seven panel (D14) are this design's own choices and can each be changed by Kameel without disturbing the rest.
- **A12** Organisers' own roles (manager, approver, head) do not exist yet; B2 defines them, and PLATFORM_CONTROLS D23 left unions for a later design, which B2 should follow rather than pre-empt.
