# What the public may see about a child (SCRBRD-083)

Status: **decided** by Kameel, 2026-09-25, scenario by scenario on the decision sheet
(https://claude.ai/artifact/UvkiCMwk8hDZ9xXAh5Zs2o, 31 of 31 answered). This is the
rule every public page is built against. Nothing public exists yet.

"Public" means **signed out**: anyone with the link, including people who are nobody
the platform knows. Everything here is about pupils. Adults doing a public job (umpires,
scorers, coaches named on a fixture) are outside this rule.

**Before any public page goes live**, the school's information officer confirms this
rule against POPIA. The Act treats a child's personal information as special, and the
ground for publishing it on these pages is the prior consent of a competent person.

**Signed off (2026-09-28).** Kameel, as information officer, confirmed in writing (a reply to the POPIA sign-off brief, https://claude.ai/code/artifact/4e924a72-6306-4666-8897-5065f9f3201a): this rule, and public pages may be switched on (`PUBLIC_PAGES=on` with `PUBLIC_PSEUDONYM_SECRET` set; DEPLOYING.md). He also confirmed the link past 18 (SCRBRD-083 §6.4, SCRBRD-110 §7.4).

---

## 1. The rule

1. **Off until switched on.** A fixture, a competition page or an overlay is private
   until its school publishes it (L1, A1).
2. **Each school speaks for its own children.** A child appears in public only under
   his own school's settings and his own consent. A side whose school is not on the
   platform is never named, and nor is a name the scorer typed in (L5, L6).
3. **No name without consent.** A child is named in public only when consent is
   recorded for him (C1), and never while he carries a never-public mark (C5).
   Before consent is recorded he is a position: "Batter", "Bowler" (C2).
4. **Initial and surname, never more.** A consenting child is shown as "D Erasmus".
   A full name, a first name alone, a photo or a date of birth is never shown (L2, A8, N1).
5. **Some things are never public**, whatever the consent (§3).
6. **A "no" is immediate and reaches the past.** Withdrawn consent or a never-public
   mark changes every public page at once, finished scorecards included (C3).
7. **Findable by link, not by search — except the front door.** Every public page about a match,
   a competition or a school tells search engines not to index it (D1). The home page at `/` may be
   indexed: it names no child and shows only team-level facts — school names, team codes, scores,
   status — of fixtures whose school has chosen to list them. A school's fixtures and news appear on
   the home page only when that school has switched listing on (one setting per school, under
   `broadcast.publish`, off until switched on) **and** has published that fixture or approved that
   post. A fixture a school has published but not listed stays findable by its link alone. The home
   page links to match pages with `nofollow`, and those pages stay unindexed (D1a, 2026-10-02).
   *Amended by Kameel, information officer, 2026-10-02 (SCRBRD-142 D4, accepted on the Build Board).*

## 2. Surface by surface

| Id | Surface | Decision |
|---|---|---|
| L1 | Team names, score, result on the live page | Public once the school publishes the fixture |
| L2 | Batters' and bowler's names on the live board | Initial and surname, only for a child with consent; otherwise "Batter" / "Bowler" |
| L3 | Ground and time while the match is on | Shown; names follow L2 |
| L4 | Ball-by-ball commentary and dismissals | Same rule as L2 |
| L5 | The other school's players | Each side named only by its own school's rule; a side not on the platform is never named |
| L6 | A name the scorer typed in | Never named publicly: shown as a position. *Note: "limited information about a player is available to a stranger."* |
| L7 | Shot maps and wagon wheels; a ball's shot and where it went | Drawings team-level only on public pages. **Amended 2026-10-01 (§5b): the commentary may name a ball's shot and where it went, as words** |
| A1 | Results and standings | Public |
| A2 | Full scorecards after the match | Same name rule as L2 |
| A3 | Leaderboards across a competition | Not public |
| A4 | A public page per player | Never |
| A5 | The honours board | Only honours marked public (`honour.is_public`), names by the L2 rule |
| A6 | Milestones (fifty, five-for) | **Automatically on the live page, under the L2 rule** (the one answer that differs from the recommendation, which was news posts only) |
| A7 | Team sheets before the match | Not public; the school's own channels. *Note: "Opposing schools will have access to each other's team squads 5 days prior to their head-to-head fixtures."* The signed-in dossier now opens 5 days before (§5). |
| A8 | Photographs of pupils | None on public pages. *Note: photo and video sharing will come later, for registered users only.* |
| D1 | Search engines | Public pages are not indexed |
| D1a | The home page lists live matches and news | Team-level only; per-school listing switch plus the existing per-fixture publication; indexed itself, its match pages not (2026-10-02) |
| D2 | The stream overlay (built) | No child is named: "Batter" / "Non-striker" / "Bowler" for every child, whatever the fixture's name display, until a stream consent exists; officials as before. *Changed 11 Nov 2026 (Kameel, PUBLIC_BY_TERMS Q1(e): "the stream caption: role words ('Batter') until its own consent"); built in `db/149_overlay_name_gate.sql`.* |
| D3 | A live link shared on WhatsApp | Expected; the page shows only what this rule allows |
| D4 | News posts naming pupils | News stays signed-in for now |

*Decisions recorded 18 Nov 2026 (Kameel), under A8 and C2, L2 and D2. The rules above are unchanged.*

- *18 Nov 2026:* a boy without public consent will be shown as his initial and fixed-length dots ("R ••••••") on every public surface, never-public boys alike. Decided, not built; production after counsel.
- *18 Nov 2026:* a photo may show where a family sets the profile public. Not built; Fable designs it; counsel reads it; A8 stands until then.
- *20 Nov 2026:* Kameel decided Fable's photo design (`docs/design/PUBLIC_PHOTO.md`), all ten as recommended. A8 ("no child's photo on a public page") stands unchanged for the pilot; it changes only after the pilot, after counsel answers that design's §13, and after the information officer re-signs this document.
- *28 Dec 2026:* Kameel, on photographs in the newsfeed: "allow photos of players. reject photo's tagged with anyone that doesn't have public privacy settings". Designed in `docs/design/NEWSFEED.md` §10: its own yes from the family, never read from the public-name yes; signed-in readers first. A8 stands unchanged for the pilot; nothing is built before the pilot ends, counsel answers and the information officer re-signs. Profiles: drawn pictures to choose from before the pilot, real photographs after it.
- *20 Nov 2026 (the demo's names):* Kameel decided "Switch it on (the demo holds test players only)". `PUBLIC_NAME_INITIALS=on` is set on the demo service only, on 20 Nov. Production ignores it until counsel has read the 18 Nov rule.

## 3. Never public (N1–N5)

No setting and no consent makes these public:

- **Date of birth and exact age.** The age group ("U15") stays.
- **Health:** injury, illness, and why a boy is not playing, including the bare word
  "unavailable".
- **Discipline:** any reference to a conduct matter.
- **Contact, home and identity:** address, phone, email, guardian, ID number,
  hometown, boarding house, height, weight.
- **Judgements:** coaches' notes, skill ratings, scouting interest.

In the policy package this is a list of table columns, checked by a test against every
column the tables mask (`packages/policy/src/tables.mjs`). A newly masked column has to
be placed on the list, or the test fails.

## 4. Consent (C1–C7)

- **C1 Who:** a verified guardian, recorded per child. The school may record it from
  its own admission forms, naming the form and the date. This is a consent of its own,
  separate from the guardian-link consent that governs processing at all.
  *Changed 21 Oct 2026 (Kameel, READERS_child_data Q7):* From his twelfth birthday a pupil may refuse his own name on public pages; his refusal stands whatever a guardian says. His 'yes' counts from eighteen.
- **C2 Before anyone decides:** not named.
- **C3 Withdrawal:** takes effect everywhere at once, past pages included. The record
  of the consent is end-dated, never deleted.
- **C4 Age groups:** the same rule at every age. A school can also switch names off for
  any age group it chooses (the overlay's `name_display = 'none'` already does this for
  one fixture).
  *Changed 21 Oct 2026 (Kameel, READERS_child_data Q7):* From his twelfth birthday a pupil may refuse his own name on public pages; his refusal stands whatever a guardian says. His 'yes' counts from eighteen.
- **C5 A child who must never appear:** a never-public mark that authorised staff can
  set. It overrides every consent, and no page shows or records the reason.
- **C6 Turning 18:** his own consent counts from his birthday. Until he gives it, his
  guardian's stands.
- **C7 Clubs:** the same rules as schools.

## 5. Open

Nothing. The one item this section held is decided:

- **The opposition window (A7 note) — decided 2026-09-25, built (SCRBRD-091).** The note
  says opposing schools see each other's squads 5 days before their fixture; the
  opposition dossier (signed-in, cross-school: squad and figures) opened 14 days before.
  Kameel: "14 days seems excessive; 5-7 days would be more than appropriate for an
  opposition to do their due diligence and homework." **Five days, for everything the
  dossier opens — squad and figures alike.** `db/46_opposition_window.sql` sets
  `opposition_window_days()` to 5. It was never a public-page question: the dossier is
  signed-in, and nothing about it is public under §1–§4.

## 5b. L7 amended: the commentary names the shot and where it went (2026-10-01)

Kameel, 2026-10-01: *"I want the public page to name the shot and where it went
('driven through the covers for four')."* Recorded as SCRBRD-139. L7 now reads:

- **A ball's shot and where it went may be named in public commentary, as words**:
  "D Erasmus, driven through cover for four". The words are the signed-in Match
  Centre's, made by the same code (`packages/scoring` commentary), so the public
  line and the signed-in line for one ball are one string. From db/246 (27 Dec 2026),
  when the pad began to keep the shot and how the bat met it apart, the public line
  keeps the word it always had for a miss, an edge or the body ("beaten", "off the top
  edge") and does not add the stroke he missed it with; signed in, the line says both.
- **A ball he hit for no run is told from a dot**, as 0 in the over: that he hit it, and nothing of how.
- **Drawings stay team-level.** Wagon wheels and shot maps on a public page are the
  side's scoring sectors (`public_shot_sectors()`), never a boy's.
- **No coordinate ever reaches a browser or the public cache**: no theta, radius,
  seg, zone or other placement field (its source, its null reason, the close
  position, the capture profile), and no contact, trajectory or bowler's approach.
  The server turns where a ball went into its word and drops the rest
  (`db/78_public_shot_words.sql`, `services/api/public/redact.mjs`).
- **While the match is live** (db/262, from Kameel's decision of 27 Dec 2026 that one boy's shots are his own once it is over): after it, the
  line says the runs and the dismissal, and no shot or place; the side's sectors are drawn by how many scoring shots, not runs, and not at
  all where they would be nearly one boy's.
- **Names are unchanged**: the line names a boy only by L2 ("D Erasmus" with
  consent, otherwise "the striker"), and a name the scorer typed is never said (L6).
  "Driven through cover" says nothing about who unless the rule already named him.

## 5a. How the rule reads in code (`packages/policy/src/public.mjs`)

Encoded 2026-09-25. Where the decisions above left a gap, the code takes the reading
below. Kameel confirmed all of them the same day.

- **Consent is judged on the day a page is served, not the match day.** That is what
  makes a withdrawal reach past scorecards (C3). It also means a consent recorded
  today names a boy on his old scorecards, and that pages carrying names cannot be
  cached past the day.
- **The latest record governs.** If two guardians disagree, the later one decides, and
  a "no" is never outvoted by an earlier "yes".
- **At 18 (C6):** once he has given his own record, only his records count, so his
  "no" beats a guardian's standing "yes". A record he made before 18 counts for
  nothing. No date of birth reaches the public read: the database works out
  "he was 18 that day" and passes only yes or no (keeping N1 true).
- **A boy playing up an age group (C4):** if either his own age group or the side's
  has names switched off, he is not named.
- **Never public, beyond §3's words:** bowling-workload breaches (a record about a
  boy's body), the reason colours were withdrawn (can be a conduct matter), and a
  pupil's login email and a guardian's list of linked children.
- **Names:** the formatter guesses the surname from the full name. It is wrong for a
  two-word surname with no particle ("Maria Santos Silva" → "M Silva") and for a
  name stored surname-first without a comma ("Khumalo Sipho" → "K Sipho", which
  shows a first name). The step 2 migration adds a stored surname so nothing is
  guessed.
- **The public news scan** (db/83, db/118) refuses a post sent for public
  approval when any word of it names a boy of the post's school, or of a school
  it has a fixture with in the twelve months before or the three after: his
  full name, known-as or stored surname, or any word of his full name of two
  letters or more (Kameel, 28 Oct 2026: "Catch two-letter names too"),
  whole-word and case-blind, so "Jo" is caught and "Johannesburg" is not. It
  over-blocks by design: a boy whose name is a common word ("Will", "May",
  "Brown") makes every post using that word refuse, and the author and the
  school's publishers are told the word. That cost is the price of rule 4 and
  is accepted; nobody "fixes" it by raising the floor, dropping a column or
  narrowing the schools scanned.
- **Not covered by this rule yet:** a pupil who scores (the rule treats scorers as
  adults) — his name as an official needs the same consent.

## 6. What has to be built before the first public page

1. **The rule in code:** `packages/policy/src/public.mjs`, pure, with tests (the
   never-public list against `tables.mjs`, the name rule's every branch). Every public
   read calls it; no screen decides.
2. **The records it reads (a migration, Opus):** per-child public-name consent (C1,
   versioned and end-dated, with the guardian or the pupil at 18 as the giver); the
   never-public mark (C5, reason held away from every page); a school's per-age-group
   switch (C4); a publish flag per fixture and competition (L1, A1).
   **Built: `db/47_public_data.sql`**, proved live in `db/99` §25. Consent is written
   only through `public_name_consent_set()` (a verified guardian; the pupil from his
   eighteenth birthday; the office under `guardian.link.manage`, naming the form and
   its date). The mark is `player_never_public`, set, ended and read only under a new
   capability, `player.public.withhold` (principal, school office, director of sport).
   Names-off (`public_names_off`) and each side of a fixture (`fixture_publication`,
   home and away published separately, L5) are under `broadcast.publish`; a
   competition page (`competition_publication`) under `competition.manage`. A stored
   `player.surname` and `known_as` feed the formatter. `public_name_facts(player,
   side)` returns the three facts `publicName()` needs — `consents`, `neverPublic`,
   `namesOff` — and nothing else: no date of birth, no reason, no guardian.
   Two readings it takes: every revoked guardian link counts as "revoked as untrue"
   (the schema records no reason for a revocation), and a guardian's consent given on
   or after the boy's eighteenth birthday is refused and does not count.
   **Routes and screens (2026-10-03):** `services/api/write/public-name-api.mjs` calls
   those doors as the caller and drops the public cache on commit:
   `GET/POST /api/players/:id/public-name`, `POST …/never-public` and `…/never-public/end`,
   `GET/POST /api/schools/:id/public-names`. The parent's switch is on the child's file
   (Family → Consents); the office's answers and the mark are on Squad → Edit Profile; the
   names-off switches on Settings → School (`apps/web/src/views/publicname.jsx`). Proved by
   `tools/smoke-public-name.mjs` and `tools/smoke-browser-public-name.mjs`.
3. **Signed-out reads** that apply the rule on the server, never in the browser, and a
   `noindex` on every public page.
   **Built for the live page and the scorecard (2026-09-28), and switched off**:
   `db/59_public_read_path.sql` and `services/api/public/`, as
   `docs/design/SCRBRD-083_public_pages.md` §8 phase 1 records. No deployment serves
   them until it sets `PUBLIC_PAGES=on`, which waits on item 5.
4. **The overlay brought under the rule** (D2). **Done (db/149, 11 Nov 2026):** the overlay
   names no child at all, role words for every child until a stream consent exists
   (Kameel, PUBLIC_BY_TERMS Q1(e)). Proved by db/99 §127 and `tools/smoke-broadcast.mjs`.
5. **The information officer's confirmation** of this document.
