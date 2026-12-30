/**
 * SCRBRD — keeping a child's emergency contacts.
 *
 * Two acts: add a contact at a position, and retire one. There is no edit —
 * a changed number is a new row and the old one retired, so "which number did
 * we have in March" always has an answer. Adding at a position that already
 * has a live contact retires that contact first, in the same transaction;
 * the partial unique index would refuse the insert otherwise, and a family
 * updating a number should not have to know that.
 *
 * WHO MAY: the table's policy, under player.emergency.manage — the guardian
 * for their own child through the person anchor, the office and the director
 * of sport for the school. A refused write is an empty result, not a branch
 * here. school_id and created_by are stamped by the trigger from the child
 * and the session; the request supplies neither.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { roleGrants } from "@scrbrd/policy/roles";
/** @import { RouteDeps, ApiRequest, ApiResponse, Handler } from "../api-types.mjs" */
// A caught error is `any` to the checker (CaughtError in api-types.mjs):
// pg's carry a SQLSTATE `code`, this module's own carry an HTTP `status`.

const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
const RELATIONSHIPS = ["mother", "father", "guardian", "grandparent", "sibling", "family", "other"];
/** What the app takes as a telephone number; db/08 and db/213 check the same. */
export const PHONE = /^\+?[0-9][0-9 ]{6,19}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function contactRoutes({ pool, secret }) {
  /** @param {(req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) {
      // 23514 is one of the table's own rules — the vocabulary, the number
      // shape, a reactivated retired row — and its message names which.
      if (e.code === "23514") return res.status(422).json({ error: "invalid_contact", detail: e.message });
      if (e.code === "23503") return res.status(404).json({ error: "no_such_player" });
      const status = e.code === "42501" ? 403 : (e.status || 500);
      res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
    }
  };

  return {
    // POST /api/players/:id/emergency-contacts
    //   { priority, name, relationship, phone, phoneAlt?, email?, note? }
    add: handle(async (req) => {
      const b = req.body || {};
      const priority = Number(b.priority);
      if (!Number.isInteger(priority) || priority < 1 || priority > 3) throw err("priority_must_be_1_to_3");
      const name = String(b.name ?? "").trim();
      if (name.length < 2) throw err("name_required");
      if (!RELATIONSHIPS.includes(b.relationship)) throw err("relationship_invalid");
      const phone = String(b.phone ?? "").trim();
      if (!PHONE.test(phone)) throw err("phone_invalid");
      const phoneAlt = b.phoneAlt == null || String(b.phoneAlt).trim() === "" ? null : String(b.phoneAlt).trim();
      if (phoneAlt && !PHONE.test(phoneAlt)) throw err("phone_alt_invalid");
      const email = b.email == null || String(b.email).trim() === "" ? null : String(b.email).trim();
      if (email && !EMAIL.test(email)) throw err("email_invalid");
      const note = b.note == null || String(b.note).trim() === "" ? null : String(b.note).trim().slice(0, 200);

      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        // Retire whatever holds this position for this child. Bounded by the
        // same policy as the insert, so it cannot reach a child the caller may
        // not keep contacts for — and a zero row count here is fine: the
        // position was simply free.
        await client.query(
          `update emergency_contact set active = false
            where player_id = $1 and priority = $2 and active`, [req.params.id, priority]);
        const { rows } = await client.query(
          `insert into emergency_contact (player_id, priority, name, relationship, phone, phone_alt, email, note)
           values ($1, $2, $3, $4, $5, $6, $7, $8)
           returning id, player_id, priority, name, relationship, phone, phone_alt, email, note, created_at`,
          [req.params.id, priority, name, b.relationship, phone, phoneAlt, email, note]);
        if (!rows.length) throw err("not_permitted", 403);
        const c = rows[0];
        return { id: c.id, playerId: c.player_id, priority: c.priority, name: c.name,
                 relationship: c.relationship, phone: c.phone, phoneAlt: c.phone_alt,
                 email: c.email, note: c.note, createdAt: c.created_at };
      });
    }),

    // POST /api/emergency-contacts/:id/retire
    retire: handle(async (req) =>
      runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const { rowCount } = await client.query(
          `update emergency_contact set active = false where id = $1 and active`, [req.params.id]);
        // No row is "not yours" or "already retired" and the API must not say
        // which: telling somebody a contact id exists for a child they may not
        // reach is the disclosure.
        return { retired: rowCount };
      })),

    // POST /api/players/:id/emergency-contacts/checked — a parent's link has ended, and the office has looked at his list (db/238).
    checked: handle(async (req) => {
      const id = String(req.params.id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw Object.assign(new Error("not_found"), { status: 404 });
      const r = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) =>
        (await client.query(`select ok, reason from contacts_checked($1::uuid)`, [id])).rows[0]);
      if (!r?.ok) throw Object.assign(new Error(r?.reason ?? "not_permitted"), { status: 403 });
      return { checked: true };
    }),
  };
}

// ── Contact the parent (docs/design/PARENT_UNANSWERED.md §(c), Q8) ──────────
//
// A boy of his own side has not answered for a fixture, and the coach or team
// manager rings or messages a parent. The numbers are the boy's live
// emergency contacts, read through player.emergency.read, which they already
// hold (Kameel, 16 Dec, Q8: "no new reader"). No migration: the gate is the
// one emergency_contact's own SELECT policy asks, the rows come back under
// that policy, and every opening and every tap is a row in access_log through
// log_restricted_read() (db/08, db/22), as every read of a child's contacts is.
//
// WHAT THE LOG SAYS, in access_log's own columns:
//   person_id    who opened it (the session; never sent from here)
//   record_ids   [the boy, the fixture]: "who read his record" (access_log
//                ?playerId=, record_ids @> [boy]) finds it, and the fixture
//                says which Saturday
//   resource     contact_parent              the sheet opened
//                contact_parent.<channel>    a Call, SMS, WhatsApp or copy tap
//   fields       the columns that came back (name, relationship, phone, and
//                phone_alt where one is stored) and the why:
//                availability_unanswered
//   occurred_at  when
// A column name and a fixed word, never free text and never a number itself,
// as db/79 keeps the audit tab.
//
// Nothing is recorded as the parent's answer. Option (a), a phone "yes" for a
// lift, is a later build (the design's build order, step 3).

/** The one reason this door opens, as the log says it. */
export const CONTACT_WHY = "availability_unanswered";
/** The taps the sheet logs, each as contact_parent.<channel>. */
export const CONTACT_CHANNELS = Object.freeze(["call", "sms", "whatsapp", "copy"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NIL = "00000000-0000-0000-0000-000000000000";

/**
 * The boy, the gate and the fixture, in one read as the caller. A row comes
 * back only where the player row's own RLS lets him see the boy; `may` is the
 * question emergency_contact's own policy asks (player.emergency.read for this
 * boy, at his school and team); `side_ok` is whether the fixture is one this
 * boy's own side plays, at either end (db/191's rule); `answered` is whether
 * any answer is on record for him (as the caller may read it).
 * @param {{query: (sql: string, params?: any[]) => Promise<{rows: any[]}>}} client
 * @param {string} playerId @param {string} matchId
 */
async function boyAndFixture(client, playerId, matchId) {
  const { rows: [r] } = await client.query(
    `select p.id as player_id, p.full_name, p.known_as, p.school_id, p.team_code,
            app_can('player.emergency.read', p.school_id, p.team_code, p.id, $3::uuid) as may,
            -- Not the owner's key, a platform-wide reader, a support session or a
            -- pad: db/70 lift_cuts_ok()'s own test, written out because that
            -- function is not the application role's to call (the taken-off
            -- list, db/190, refuses the same readers).
            (app_user_id() is not null and app_support_access_id(p.school_id) is null
             and not app_is_platform_wide() and not coalesce(app_pad_scoped(), false)) as cuts_ok,
            m.id as match_id, m.starts_at,
            (m.school_id = p.school_id and m.team_code is not distinct from p.team_code)
              or (m.away_school_id = p.school_id and m.away_team_code is not distinct from p.team_code) as side_ok,
            case when m.school_id = p.school_id and m.team_code is not distinct from p.team_code then m.opponent
                 else fixture_side_label(m.school_id, null) end as opponent,
            fixture_side_label(p.school_id, null) as school_name,
            exists (select 1 from match_availability a where a.match_id = m.id and a.player_id = p.id) as answered,
            -- He came off hurt in it and nobody has looked at him yet (db/226): the other reason to ring.
            exists (select 1 from hurt_off_list(m.id) h where h.player_id = p.id) as hurt
       from player p
       left join match m on m.id = $2::uuid
      where p.id = $1::uuid`,
    [playerId, matchId, NIL]);
  if (!r) return null;
  // HIS SIDE'S STAFF, EXACTLY AS THE SCREEN OFFERS IT (lib/contactParent.js
  // mayContactParents). app_can() above answers the read's own question, and a
  // guardian holds player.emergency.read for her own child, and the director,
  // the office, the physio and the owner's key hold it school- or
  // platform-wide: all true there. This door is the side's (PARENT_UNANSWERED
  // Q8): the caller must also hold a coach, assistant coach or team manager
  // assignment at the boy's school, for his team (never a null team), naming
  // no fixture and no person, live today on the SA clock, and not suspended
  // (assignment_suspended(), db/34, as app_can() asks). It only narrows:
  // app_can() must still say yes.
  const { rows: mine } = await client.query(
    `select a.role, a.school_id, a.team_code, a.fixture_id,
            (select count(*) from assignment_subject g where g.assignment_id = a.id)::int as subjects
       from role_assignment a
      where a.person_id = app_user_id() and a.active
        and (a.valid_from  is null or a.valid_from  <= sa_today())
        and (a.valid_until is null or a.valid_until >  sa_today())
        and (a.expires_at  is null or a.expires_at  >  now())
        and not assignment_suspended(a.id) and not assignment_stopped(a.id)`);
  r.staff = r.cuts_ok === true && sideStaff(mine, { school: r.school_id, team: r.team_code });
  return r;
}

/** The roles that run one side, and the only ones this door is for. */
export const SIDE_STAFF_ROLES = Object.freeze(["coach", "assistantcoach", "teammanager"]);

/**
 * Is one of these live, unsuspended assignments a side-staff role at this
 * boy's school, for his team, naming no fixture and no person? Pure: the
 * screen's test (mayContactParents), on the server's rows.
 * @param {any[]} assignments  {role, school_id, team_code, fixture_id, subjects}
 * @param {{school: string, team: string | null}} at
 */
export function sideStaff(assignments, at) {
  if (!at?.school || !at.team) return false;
  return (assignments ?? []).some((a) => !!a && SIDE_STAFF_ROLES.includes(a.role) && roleGrants(a.role, "player.emergency.read")
    && a.school_id === at.school && a.team_code != null && a.team_code === at.team
    && a.fixture_id == null && (Number(a.subjects) || 0) === 0);
}

/** One letter, with or without its full stop: "R", "R.". */
const INITIAL = /^\p{L}\.?$/u;

/**
 * The name a message calls someone by: the name he goes by where one is
 * stored; else the first word of the stored name, unless that word is only an
 * initial ("R Pillay"), when the whole stored name is used. Never a surname
 * column. Null when there is no name at all.
 * @param {unknown} knownAs @param {unknown} fullName
 */
export function callName(knownAs, fullName) {
  const known = String(knownAs ?? "").trim();
  if (known) return known;
  const full = String(fullName ?? "").trim().replace(/\s+/g, " ");
  if (!full) return null;
  const first = full.split(" ")[0];
  return INITIAL.test(first) ? full : first;
}

/** Why the numbers were opened, on the access log. @param {any} r */
const whyOf = (r) => (r.hurt === true ? "hurt_off_the_field" : CONTACT_WHY);

/**
 * Refuse unless this caller may read this boy's numbers for this fixture.
 * Not his to read, or no such boy: 403 not_permitted, one answer for both, so
 * the door does not say whether a boy exists. A fixture his side does not play,
 * or one the caller cannot see: 404 not_his_fixture.
 * @param {any} r  boyAndFixture()'s row
 */
function refuseUnlessMay(r) {
  if (!r || r.may !== true || r.staff !== true) throw err("not_permitted", 403);
  if (!r.match_id || r.side_ok !== true) throw err("not_his_fixture", 404);
}

/**
 * Open the sheet: his live numbers, and the words a message needs. Logged once
 * per opening, whether or not a number came back.
 * @param {{query: (sql: string, params?: any[]) => Promise<{rows: any[]}>}} client
 * @param {string} playerId @param {string} matchId
 */
export async function contactParentOpen(client, playerId, matchId) {
  if (!UUID.test(String(playerId)) || !UUID.test(String(matchId))) throw err("not_permitted", 403);
  const r = await boyAndFixture(client, playerId, matchId);
  refuseUnlessMay(r);
  // He has answered since the row was drawn: the reason this door opens is gone.
  // A boy who came off hurt is rung about whatever he answered (db/226).
  if (r.answered === true && r.hurt !== true) throw err("already_answered", 409);
  // emergency_contact's own policy decides again: a row comes back only if it would on his file.
  const { rows: contacts } = await client.query(
    `select c.priority, c.name, c.relationship, c.phone, c.phone_alt
       from emergency_contact c
      where c.player_id = $1::uuid and c.active
      order by c.priority`, [playerId]);
  const { rows: [me] } = await client.query(`select name from app_user where id = app_user_id()`);
  // What came back, by column: a contact's name and relationship, and each number that is stored.
  const disclosed = ["name", "relationship", "phone", "phone_alt"].filter((f) => contacts.some((c) => c[f] != null && c[f] !== ""));
  await client.query(`select log_restricted_read($1, $2::uuid[], $3::text[], $4::uuid)`,
    ["contact_parent", [playerId, matchId], [...disclosed, whyOf(r)], r.school_id]);
  return {
    boy: { id: r.player_id, name: r.full_name, firstName: callName(r.known_as, r.full_name) },
    fixture: { id: r.match_id, startsAt: r.starts_at, opponent: r.opponent ?? null, team: r.team_code ?? null, school: r.school_name ?? null },
    sender: { firstName: callName(null, me?.name) },
    contacts: contacts.map((c) => ({ priority: c.priority, name: c.name, relationship: c.relationship,
                                     phone: c.phone, phoneAlt: c.phone_alt ?? null })),
  };
}

/**
 * A Call, SMS, WhatsApp or copy tap on the sheet: one more row, with the
 * channel. The same gate as the opening; not refused once he has answered,
 * because the call may already be ringing.
 * @param {{query: (sql: string, params?: any[]) => Promise<{rows: any[]}>}} client
 * @param {string} playerId @param {string} matchId @param {unknown} channel @param {unknown} [which]
 */
export async function contactParentTap(client, playerId, matchId, channel, which) {
  if (!CONTACT_CHANNELS.includes(/** @type {string} */ (channel))) throw err("channel_invalid");
  if (!UUID.test(String(playerId)) || !UUID.test(String(matchId))) throw err("not_permitted", 403);
  const r = await boyAndFixture(client, playerId, matchId);
  refuseUnlessMay(r);
  const field = which === "phone_alt" ? "phone_alt" : "phone";
  await client.query(`select log_restricted_read($1, $2::uuid[], $3::text[], $4::uuid)`,
    [`contact_parent.${channel}`, [playerId, matchId], [field, whyOf(r)], r.school_id]);
  return { logged: true };
}

/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function contactParentRoutes({ pool, secret }) {
  /** @param {(req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) {
      const status = e.code === "42501" ? 403 : (e.status || 500);
      res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.status ? e.message : "error") });
    }
  };
  return {
    // GET /api/matches/:matchId/contact-parent/:playerId
    open: handle(async (req) => runAsPrincipal(pool, secret, req.headers?.authorization,
      (client) => contactParentOpen(client, String(req.params.sub), String(req.params.id)))),
    // POST /api/matches/:matchId/contact-parent/:playerId   { channel, which? }
    tap: handle(async (req) => runAsPrincipal(pool, secret, req.headers?.authorization,
      (client) => contactParentTap(client, String(req.params.sub), String(req.params.id), req.body?.channel, req.body?.which))),
  };
}
