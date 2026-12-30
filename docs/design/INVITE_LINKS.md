# Team invite links and QR codes

**Status:** decided. Kameel accepted all four questions as recommended on 11 Dec 2026 at 14:09 SAST, on the board: "Accept all four as recommended". Written 11 Dec 2026 (Opus). The back end is built (db/196, `services/api/write/team-invite-api.mjs`), and so are the share screen, the QR code and the join page (commit 5fb7f9fc). The invite page has the front door's look (#606, commit 8b525f57). From 2 December a new link runs through the season to come (#590, commit c750753b, db/244).
**Builds on:** `SCRBRD-140_signup_and_school_linking.md` §5–§6, db/81, db/92, db/168, db/169, db/174, `docs/policy/PUBLIC_DATA.md`.

**Decided (Kameel, 11 Dec 2026):**
- **D1** A coach drops a link or QR in the team's WhatsApp group. A parent taps it, signs in with Google, and is linked at once if the school listed them; if not, the request goes to the coach or the office for one tap.
- **D2** Automatic linking is on for the pilot school after that school's yes. This is db/174's six-condition match, switched on by the platform's grant of `family_list_links` for that school only.
- **D3** **A link grants nothing by itself.** It opens sign-up with the school and team filled in. Linking to a child still needs db/174's full match, or one tap from the coach or office. A forwarded link exposes nothing.

**Decided (Kameel, 11 Dec 2026, 14:09 SAST: "Accept all four as recommended"):**
- **D4 (Q1)** `team.invite` for `coach` and `teammanager` (own side), and for `schooladmin` and `directorofsport` (any side). No assistant coach.
- **D5 (Q2)** The coach may **Confirm** a parent's request only when two things hold: it came through his own side's live link, and he picks a boy now on that side. The link is written verified by him, with consent pending as always, and the office is told, with **End link**. He cannot decline; "Send to the office" keeps declines, and their DSO notices, at one desk.
- **D6 (Q3)** One link per side. It ends at season end, when withdrawn, or when its maker leaves, and a new one may be made at any time.
- **D7 (Q4)** At 40 in 24 hours, with a bulk decline that sends one DSO notice.

§1 to §7 below are as recommended, so now as decided.

---

## 1 · Who may make a side's link

There is a new capability, `team.invite`, read by `app_can()` like every other:
- `coach` and `teammanager` may make a link for their own side only, the `team_code` on their assignment.
- `schooladmin` and `directorofsport`, the holders of `user.invite`, may make one for any side at their school.

Nobody else may: not `assistantcoach`, a pad, a support hour or a platform-wide key. The maker's right is asked again at every use (db/92's P2-D8), so a link whose maker has left stops working.

## 2 · A link's life

- **One live link per side**, keyed on (`school_id`, `team_code`) as `role_request` and `team_membership` key a side.
- **It ends** at season end, or when withdrawn, whichever comes first.
- **Stop this link** is open to the maker or the office.
- **Make a new link** withdraws the old one and issues a new token in one step. The old URL then reads "This link has ended. Ask your coach for a new one."
- **Rows are never deleted.** A withdrawn row keeps who withdrew it and why: `withdrawn`, `remade`, `maker_left` or `paused`.

## 3 · What the page shows

The link is `https://<app>/j/<token>`. The token is 16 random bytes in base64url, 22 characters long. The URL carries no school id, team code or name.

**Before sign-in** (a signed-out read), the page shows three things: the school's name, the side's code ("U14A") and **Sign in with Google**. It shows nothing else: no coach's name, no crest, no fixtures, no count of joiners, and never a child's name or a list of boys.
- An unknown token and an ended one read the same sentence.
- The page is sent with `noindex, nofollow`, `no-store` and `Referrer-Policy: no-referrer`.
- WhatsApp's preview reads a generic "Join your team on SCRBRD".

**After sign-in**, the parent sees today's join form (`NoSchool.jsx`) with the school chosen and three doors:
- **I'm a parent:** the form is db/174's, unchanged. It takes the child's name as free text, the relationship and the optional date of birth (compared, never kept). The answer is **linked** or **sent**, and nothing is ever looked up.
- **I'm a pupil:** see §5.
- **I just want to follow matches.**

Staff read "Staff? Join from the school's page". The staff register stays the only fast door for adults.

## 4 · What it records

- `role_request.invite_id` and `pupil_claim.invite_id` (nullable) record the link a request came through. They are set only if the link is live and its school is the request's school. Otherwise the request is filed untagged, as an ordinary one.
- `team_invite.follows` is a count of follows. It names nobody.
- The office's Requests list shows "via the U14A link, made 3 Dec", and can be filtered by link.
- **Never recorded:** taps, IP addresses, devices, or anyone who did not sign in.

## 5 · A pupil tapping it

db/168 and db/169 hold unchanged. The link fills in his school and puts the side's code in his "year or team" list, which he may change (db/252). His claim goes through `pupil_claim_send()` and opens nothing:
- the office or the family list recognises him;
- his own sign-in waits for a guardian's yes to that request, or the office's form on file, with a second person at the school where one person gave both halves (db/252).

The coach's tap (Q2) never touches a pupil's claim, or a `player` request from an 18-year-old.

## 6 · Abuse

Suppose the link is posted publicly. Since it grants nothing, the worst case is:
1. **A flood of requests** to the office and the coach, with a DSO notice for each declined parent claim (db/93).
2. **A stranger names a real boy**, hoping someone confirms it carelessly.
3. Strangers see the school's name and the side's code, which any published fixture already shows.

A stranger cannot meet db/174's match: it needs the address Google verified for him on the school's own list, and each address gets one go.

**Mitigations:**
- **Pause:** 40 requests and claims through one link in 24 hours pauses it. The maker and the office are told, and one tap resumes the link or makes a new one.
- **Bulk decline:** "Decline everything from this link since …" sends **one** no-name notice to the DSOs.
- **Existing limits stand:** three pending requests per account, the cooldown after three declines, and the public per-IP limiter on the signed-out read.
- **The decide screen** shows the Google address, the free text and "via the U14A link" together.
- **Token guessing** is not feasible against 128 bits.

## 7 · Building it

**Schema (Opus):** `db/NNN_team_invite.sql`, numbered at build time.
- **The table:** `team_invite(id, school_id, team_code, token UNIQUE, made_by, made_at, ends_on, withdrawn_at, withdrawn_by, withdrawn_why, paused_at, follows)`, with a partial unique index allowing one live row per side.
- **Access:** RLS on, with no policy and no privilege, like `school_register` and `family_register`. Functions only: `SECURITY DEFINER`, `search_path` pinned, `REVOKE ALL FROM PUBLIC`, `GRANT EXECUTE` to `scrbrd_app`.
- **The functions:** `team_invite_make`, `_withdraw`, `_list` (with counts), `_open(token)` (name, side, state), and `_tag_request` and `_tag_claim`. The tagging functions are separate doors, so `pupil_claim_send()` is not re-emitted.
- **With Q2 yes:** `team_invite_confirm(request, player)` goes through the one grant door, and db/174's assertion grows to five named callers.
- **Proof:** an `access_log` row for each act, a `db/99` section and `tools/smoke-team-invite.mjs`.

**API (Opus):** `services/api/write/team-invite-api.mjs`.
- `POST /api/invites`, `POST /api/invites/:id/withdraw` and `GET /api/schools/:id/invites`.
- `GET /api/join/:token` is signed out and behind the public limiter.
- `POST /api/requests` and `POST /api/pupil/claim` take an optional `invite`. They tag the request **before** `family_register_claim()` runs, so the list's notice names the link.

**Client (Sonnet):**
- **The share screen:** "Invite families" on the side's page, with Copy, Share (`navigator.share`), WhatsApp (`wa.me/?text=`), the QR, Download, Make a new link and Stop this link.
- **No QR encoder to write:** `apps/web/src/lib/qr.js` (`qrMatrix`, `qrPath`) is already in the app. It is pure, has no dependency, is about 10 KB of source, is tested and is drawn as SVG by `views/publication.jsx`. A link of about 55 characters is version 4 at level M (33×33 modules).
- **Bundle:** the screen is a lazy chunk with a marker in `tools/check-bundle.mjs`'s `OUTSIDE_ENTRY`, leaving the 500 KB entry ceiling untouched.
- **The `/j/:token` page and the form's prefill:** the token is kept in `sessionStorage` across the Google redirect.

**Opus:** the coach's confirm screen, which renders a boy of his side, and the review of the whole diff.

## 8 · Questions for Kameel (answered 11 Dec 2026: all four accepted as recommended; D4 to D7 above)

- **Q1 · Who makes links?** *Recommendation:* `team.invite` for `coach` and `teammanager` (own side), and for `schooladmin` and `directorofsport` (any side). No assistant coach.
- **Q2 · What is the coach's one tap?** Today only the office verifies a guardian link. *Recommendation:* the coach may **Confirm** a parent's request only when two things hold: it came through his own side's live link, and he picks a boy now on that side. The link is written verified by him, with consent pending as always, and the office is told, with **End link**. He cannot decline; "Send to the office" keeps declines, and their DSO notices, at one desk.
- **Q3 · How long does a link live?** *Recommendation:* one link per side. It ends at season end, when withdrawn, or when its maker leaves, and a new one may be made at any time.
- **Q4 · When does a flood pause a link?** *Recommendation:* at 40 in 24 hours, with a bulk decline that sends one DSO notice.

## 9 · As built, and what waits

The back end is db/196 and `services/api/write/team-invite-api.mjs` (proof: db/99 §176, `tools/smoke-invite.mjs`). Where the build had to choose:
- **The confirmer is the coach** (D5 names him): a `coach` assignment at the link's side. The team manager makes and shares links (D4) and does not confirm. The office decides in Requests as before.
- **A paused link** reads "paused" to the signed-out page, with no school or side. It tags nothing, and nothing is confirmed through it. The 40th request in the window pauses it; the 41st is filed untagged. Resuming starts the window again.
- **The bulk decline** covers every waiting `guardian` or `player` request through the link since the time given, and every pupil claim through it still with the office. One no-name DSO notice goes for all of them. db/93's cooldown still runs for each parent declined.
- **Tagging a pupil's claim** happens after `pupil_claim_send()`, so a family-list recognition's notice does not name the link. A parent's request is tagged before the list runs, as §7 says.
- **Decided (Kameel, 11 Dec 2026, 15:41 SAST, on the board):** "Coach only; and lift the last-link rule for coach-confirmed links". The coach-only confirm is as built above. db/08's last-link rule refuses ending a guardian link that is a minor's **last** verified link. db/174 lifted that rule for list-made links (25 Nov). db/196 §5c lifts it the same way for a link the side's coach confirmed through a team link, so the office can always end such a link, by End role or by the revoke. A link the office verified itself, even on a request that came through a link, keeps db/08's rule. Nobody but the office ends either. Proof: db/99 §176 (lastlink).
- **Since db/216 (24 Dec 2026)** the office also finishes the request for a boy with a guardian's row open on the family list, one whose link to a guardian has ended before, and one marked "linked by the office only". The coach is answered `office_finishes`, one sentence for every cause.
- **Decided (Kameel, 16 Dec 2026, on the board):** the coach confirms only for a boy with no guardian yet. If the boy already has a verified, live guardian link, the coach's tap is refused (`has_guardian`, "This boy already has a parent linked, so the school office decides this request.") and the request waits for the office, which links by hand as for any other request. A pending or ended link does not count. Proof: db/99 §176 (hasguardian).

## 10 · API, for the share screen (Sonnet)

Every route answers `{ error, detail }` on a refusal, and `detail` is the sentence to show.
- `POST /api/invites { schoolId, teamCode }` → `{ id, token, endsOn }`. 409 `already_live` carries `id`: show that link, with **Make a new link**.
- `POST /api/invites/:id/renew` → `{ id, token, endsOn }` (Make a new link). `POST /api/invites/:id/withdraw` (Stop this link). `POST /api/invites/:id/resume` (a paused link).
- `GET /api/schools/:schoolId/invites` → `{ rows: [{ id, teamCode, token, state: live|paused|ended|withdrawn, madeBy, mine, madeAt, endsOn, withdrawnWhy, pausedAt, requests, waiting, claims, follows }] }`: each side the caller may hold. `token` is null once withdrawn. The URL is `https://<app>/j/<token>`; the QR is `qrPath()` of that URL.
- `GET /api/invites/:id/requests` → the parents waiting (`{ id, name, email, note, requestedAt }`). Then `POST /api/requests/:id/confirm { playerId }` (the coach's tap, a boy now on his side). `POST /api/invites/:id/decline { since }` (the office's bulk decline) → `{ requests, claims }`.
- `GET /api/join/:token` (signed out) → `{ state: "live", schoolName, teamCode }`, or `{ state: "ended" | "paused", words }`. `GET /api/join/:token/school` (signed in) adds `schoolId` for the form's prefill. `POST /api/join/:token/follow` counts "I just want to follow matches". `POST /api/requests` and `POST /api/pupil/claim` take `invite: <token>` and answer `invite: tagged|paused|untagged`. The Requests read (`role_requests`) gains `invite_id` and `via_link` ("via the U14A link, made 3 Dec 2026").
