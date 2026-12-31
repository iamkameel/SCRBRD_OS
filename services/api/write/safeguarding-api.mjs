/**
 * SCRBRD — safeguarding, phase 1: raising a concern, and the DSO's record.
 *
 * CSA's Safeguarding Policy asks for a Designated Safeguarding Officer at
 * every school and club, a way for anybody to raise a concern with that
 * officer, and a record of it nobody else reads by standing (p15–18, p52,
 * p63). db/57 is all of that; this file only carries it over HTTP.
 *
 * WHAT THIS FILE DECIDES: nothing. Every route calls one SECURITY DEFINER
 * function under the caller's own identity, and the function checks who may
 * do what, writes the access log and answers with a verdict. A refusal is a
 * fact the screen shows in words, not a 500.
 *
 * NOT A READ RESOURCE. No safeguarding table is in read-api.mjs: the
 * functions are the only doors, so every read of the record is logged under
 * the institution that holds it (db/57 §4.2 of the design).
 *
 * NOT MODULE-GATED. A school cannot switch off a child's way to tell
 * somebody, the way it switches off Analytics.
 *
 * The Guardian's app (CSA's anonymous-reporting partner) is linked from the
 * form by a URL the platform sets: GUARDIAN_APP_URL on this server. Unset,
 * the screen says so rather than inventing one.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { PHONE } from "./contacts-api.mjs";
/** @import { RouteDeps, ApiResponse, Handler, CaughtError } from "../api-types.mjs" */

const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });

/** @type {Record<string, number>} */
const STATUS = {
  not_signed_in: 401, not_your_school: 403, not_permitted: 403,
  no_such_concern: 404, no_such_suspension: 404, no_such_share: 404, no_such_person: 404, child_not_visible: 404, subject_unknown: 404,
};

/** @param {ApiResponse} res @param {CaughtError} e */
const fail = (res, e) => {
  if (e.code === "22P02" || e.code === "22007" || e.code === "22008") return res.status(400).json({ error: "bad_request" });
  if (e.code === "23514") return res.status(422).json({ error: "refused" });
  const status = e.code === "42501" ? 403 : (e.status || 500);
  res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
};

/** @param {unknown} v */
const text = (v) => (v == null || String(v).trim() === "" ? null : String(v));
/** @param {unknown} v */
const list = (v) => (Array.isArray(v) ? v.map(String) : null);

/**
 * The anonymous-reporting link, if the platform set one. Only an https URL is
 * handed to a browser: this is a link a frightened child will press.
 * @param {NodeJS.ProcessEnv} [env]
 */
export function guardianAppUrl(env = process.env) {
  const raw = String(env.GUARDIAN_APP_URL ?? "").trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" ? u.toString() : null;
  } catch { return null; }
}

/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function safeguardingRoutes({ pool, secret }) {
  /**
   * @param {(client: any, req: any) => Promise<unknown>} fn
   * @returns {Handler}
   */
  const handle = (fn) => async (req, res) => {
    try {
      const out = await runAsPrincipal(pool, secret, req.headers?.authorization, (client) => fn(client, req));
      res.json(out);
    } catch (/** @type {any} */ e) { fail(res, e); }
  };
  /** A verdict row: ok, or the function's own reason with its status. @param {any} r */
  const verdict = (r) => {
    if (!r) throw err("no_result", 500);
    if (!r.ok) throw err(r.reason || "refused", STATUS[r.reason] ?? 422);
    return r;
  };

  return {
    // GET /api/safeguarding/contacts — the DSO card: who the DSOs are at my
    // institutions (or, with none, above them), and the anonymous link. Each
    // row also carries the number that school's union publishes for
    // safeguarding (db/213), or nulls.
    contacts: handle(async (client) => {
      const { rows } = await client.query(
        `select c.*, u.union_name, u.phone as union_phone
           from dso_contacts(null) with ordinality as c(school_id, school_name, person_id, name, held_at, ord)
           left join safeguarding_union_phone(null) u on u.school_id = c.school_id
          order by c.ord`);
      return {
        rows: rows.map((/** @type {any} */ r) => ({ schoolId: r.school_id, schoolName: r.school_name, personId: r.person_id,
                                 name: r.name, heldAt: r.held_at, unionName: r.union_name ?? null, unionPhone: r.union_phone ?? null })),
        guardianAppUrl: guardianAppUrl(),
      };
    }),

    // POST /api/schools/:id/safeguarding-phone { phone } — the number a union
    // publishes for safeguarding; blank takes it down. Whoever may change that
    // union's details may set it: the policy on `school` decides, and an id
    // that is no union's answers as one that is not the caller's to change.
    setPhone: handle(async (client, req) => {
      const phone = text(req.body?.phone)?.trim() ?? null;
      if (phone && !PHONE.test(phone)) throw err("phone_invalid");
      const { rows: [r] } = await client.query(
        `update school set safeguarding_phone = $2 where id = $1 and kind in ('union', 'federation')
         returning id, name, safeguarding_phone`, [req.params.id, phone]);
      if (!r) throw err("not_permitted", 403);
      return { schoolId: r.id, name: r.name, phone: r.safeguarding_phone };
    }),

    // POST /api/safeguarding/concerns — anybody signed in. The answer is a
    // reference and a time, and nothing else, ever.
    raise: handle(async (client, req) => {
      const b = req.body || {};
      const { rows } = await client.query(
        `select * from safeguarding_concern_raise(
           p_school => $1, p_about_kind => $2, p_nature => $3, p_certainty => $4, p_account => $5,
           p_how_learned => $6, p_subject_player => $7, p_subject_person => $8, p_subject_text => $9,
           p_occurred_on => $10, p_occurred_where => $11, p_authorities_told => $12, p_named_ok => $13,
           p_preferred_dso => $14)`,
        [text(b.schoolId), text(b.aboutKind), list(b.nature), text(b.certainty), text(b.account),
         text(b.howLearned), text(b.subjectPlayerId), text(b.subjectPersonId), text(b.subjectText),
         text(b.occurredOn), text(b.occurredWhere), text(b.authoritiesTold), b.namedOk === true,
         text(b.preferredDsoId)]);
      const r = verdict(rows[0]);
      return { reference: r.reference, raisedAt: r.raised_at, unheld: r.unheld === true };
    }),

    // GET /api/safeguarding/receipts — my own references and when.
    receipts: handle(async (client) => {
      const { rows } = await client.query(`select reference, raised_at from my_concern_receipts()`);
      return { rows: rows.map((/** @type {any} */ r) => ({ reference: r.reference, raisedAt: r.raised_at })) };
    }),

    // GET /api/safeguarding/inbox — a DSO's concerns, with the clocks. Empty
    // for anybody else, which is the same answer as a DSO with none.
    inbox: handle(async (client) => {
      const { rows } = await client.query(`select * from safeguarding_inbox(null)`);
      return {
        rows: rows.map((/** @type {any} */ r) => ({
          id: r.id, reference: r.reference, tenantId: r.tenant_id, tenantName: r.tenant_name,
          schoolId: r.school_id, schoolName: r.school_name, raisedAt: r.raised_at, aboutKind: r.about_kind,
          nature: r.nature, certainty: r.certainty, state: r.state, assignedTo: r.assigned_to,
          assignedName: r.assigned_name, unheld: r.unheld, clockHours: r.clock_hours,
          hoursOpen: r.hours_open == null ? null : Number(r.hours_open), clockStopped: r.clock_stopped,
          overdue: r.overdue,
        })),
      };
    }),

    // GET /api/safeguarding/concerns/:id — the record, to a DSO who holds it.
    open: handle(async (client, req) => {
      const { rows: [r] } = await client.query(`select safeguarding_concern_open($1) as c`, [req.params.id]);
      if (!r?.c) throw err("no_such_concern", 404);
      return r.c;
    }),

    // GET /api/safeguarding/concerns/:id/family — the named child's guardians
    // and emergency contacts, while the concern is open; logged.
    family: handle(async (client, req) => {
      const { rows: [r] } = await client.query(`select safeguarding_family($1) as f`, [req.params.id]);
      if (!r?.f) throw err("no_such_concern", 404);
      return r.f;
    }),

    // POST /api/safeguarding/concerns/:id/notes { kind, body }
    note: handle(async (client, req) => {
      const b = req.body || {};
      const { rows } = await client.query(`select * from safeguarding_note($1, $2, $3)`,
        [req.params.id, text(b.kind) ?? "note", text(b.body)]);
      return { id: verdict(rows[0]).note_id };
    }),

    // POST /api/safeguarding/concerns/:id/assign { dsoId }
    assign: handle(async (client, req) => {
      const { rows } = await client.query(`select * from safeguarding_assign($1, $2)`,
        [req.params.id, text(req.body?.dsoId)]);
      verdict(rows[0]);
      return { ok: true };
    }),

    // POST /api/safeguarding/concerns/:id/shares { withPersonId, what, openUntil, reason, withLinkId? }
    share: handle(async (client, req) => {
      const b = req.body || {};
      const { rows } = await client.query(`select * from safeguarding_share($1, $2, $3, $4, $5, $6)`,
        [req.params.id, text(b.withPersonId), list(b.what), text(b.openUntil), text(b.reason), text(b.withLinkId)]);
      return { id: verdict(rows[0]).share_id };
    }),

    // POST /api/safeguarding/concerns/:id/close { outcome, positionOfTrust, note? }
    close: handle(async (client, req) => {
      const b = req.body || {};
      if (typeof b.positionOfTrust !== "boolean") throw err("position_of_trust_required", 422);
      const { rows } = await client.query(`select * from safeguarding_close($1, $2, $3, $4)`,
        [req.params.id, text(b.outcome), b.positionOfTrust, text(b.note)]);
      return { retainUntil: verdict(rows[0]).retain_until };
    }),

    // GET /api/safeguarding/concerns/:id/stops — db/251. The adult the concern
    // names, the other adults who work at the school, and who is or was
    // stopped from it. Only to the DSO who may stop somebody from it; to
    // anybody else there is no such concern.
    stopCard: handle(async (client, req) => {
      const { rows: [r] } = await client.query(`select safeguarding_stop_card($1) as c`, [req.params.id]);
      if (!r?.c) throw err("no_such_concern", 404);
      return r.c;
    }),

    // POST /api/safeguarding/concerns/:id/stops { personId, schoolId } — he
    // stops working at that school at once.
    stop: handle(async (client, req) => {
      const { rows } = await client.query(`select * from safeguarding_suspend($1, $2, $3)`,
        [text(req.body?.personId), text(req.body?.schoolId), req.params.id]);
      return { id: verdict(rows[0]).suspension_id };
    }),

    // GET /api/safeguarding/stops — everybody stopped now whom the caller may
    // lift, whether or not the concern is still open. Empty for anybody else.
    stops: handle(async (client) => {
      const { rows } = await client.query(`select * from safeguarding_stops_open()`);
      const row = (/** @type {any} */ r) => ({ id: r.id, personId: r.person_id, name: r.name, schoolId: r.school_id,
                                 schoolName: r.school_name, since: r.since, by: r.set_by_name });
      // The parent links he holds by hand (db/252), for whoever may lift his stop.
      const { rows: links } = await client.query(`select z.id, stop_links(z.id) as links from unnest($1::uuid[]) z(id)`, [rows.map((/** @type {any} */ r) => r.id)]);
      // The province's officer: every stop at the schools under her, open and
      // lifted, with the lift's note. Never the concern. Empty for anybody else.
      const { rows: under } = await client.query(`select * from safeguarding_stops_under()`);
      return { rows: rows.map((/** @type {any} */ r) => ({ ...row(r), links: links.find((/** @type {any} */ l) => l.id === r.id)?.links ?? [] })), under: under.map((/** @type {any} */ r) => ({ ...row(r), liftedAt: r.lifted_at, liftedBy: r.lifted_by_name, note: r.note })) };
    }),

    // POST /api/safeguarding/stops/:id/lift { note } — everything he held counts again.
    stopLift: handle(async (client, req) => {
      const { rows } = await client.query(`select * from safeguarding_suspension_lift($1, $2)`, [req.params.id, text(req.body?.note)]);
      verdict(rows[0]);
      return { ok: true };
    }),

    // POST /api/safeguarding/parent-links/:id { stands } — db/252: a parent's link somebody made by hand, of an
    // adult she has stopped: paused, or let stand. The stop itself leaves it as it is.
    linkSay: handle(async (client, req) => {
      if (typeof req.body?.stands !== "boolean") throw err("answer_required", 422);
      const { rows } = await client.query(`select * from guardian_link_officer_say($1, $2)`, [req.params.id, req.body.stands]);
      verdict(rows[0]);
      return { ok: true };
    }),

    // GET /api/safeguarding/shares — what a DSO has shared with me, live.
    shares: handle(async (client) => {
      const { rows } = await client.query(`select * from my_safeguarding_shares()`);
      return { rows: rows.map((/** @type {any} */ r) => ({ id: r.id, sharedAt: r.shared_at, openUntil: r.open_until, what: r.what })) };
    }),

    // GET /api/safeguarding/shares/:id — open one; only the parts named; logged.
    shareOpen: handle(async (client, req) => {
      const { rows: [r] } = await client.query(`select safeguarding_share_open($1) as s`, [req.params.id]);
      if (!r?.s) throw err("no_such_share", 404);
      return r.s;
    }),

    // POST /api/safeguarding/shares/:id/revoke
    shareRevoke: handle(async (client, req) => {
      const { rows } = await client.query(`select * from safeguarding_share_revoke($1)`, [req.params.id]);
      const r = verdict(rows[0]);
      return { ok: true, ...(r.reason ? { note: r.reason } : {}) };
    }),

    // POST /api/safeguarding/appointments/:id/end — the provincial or
    // national DSO ends a school DSO's appointment (db/57's guard lets
    // nobody at the school do it while a concern naming them is open).
    endAppointment: handle(async (client, req) => {
      const { rows } = await client.query(`select * from safeguarding_dso_end($1)`, [req.params.id]);
      const r = verdict(rows[0]);
      return { ok: true, ...(r.reason ? { note: r.reason } : {}) };
    }),
  };
}
