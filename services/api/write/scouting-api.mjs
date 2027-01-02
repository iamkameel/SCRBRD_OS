/**
 * Scouting, over HTTP.
 *
 * Three routes for the three functions in db/08_schema_programme.sql. Every
 * one of them does what every write path here does: nothing. Whether a
 * caller may act is decided inside the function, under their own identity —
 * this layer only shapes the request and reports the refusal.
 *
 * `err` and the `call`/`handle` pair mirror guardianLinkRoutes() in
 * assessment-api.mjs exactly, because the shape is the same: a SECURITY
 * DEFINER function returns { ok, reason }, and a false ok is a 403 naming
 * the reason rather than a generic failure.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
/** @import { RouteDeps, ApiRequest, ApiResponse, Handler } from "../api-types.mjs" */
// A caught error is `any` to the checker (CaughtError in api-types.mjs):
// pg's carry a SQLSTATE `code`, this module's own carry an HTTP `status`.

/** @param {string} code @param {number} [status] */
function err(code, status = 400) {
  return Object.assign(new Error(code), { status });
}

/**
 * The words for every refusal the two switch routes give (PLATFORM_CONTROLS
 * §4.1 and D3, db/178): code → [status, words]. The screen shows `detail` as
 * it comes, so these are the only copy. Plain words, no role's name, never
 * the reason somebody else gave.
 */
export const FEATURE_REFUSALS = Object.freeze({
  enabled_must_be_boolean:  [400, "Say whether it is on or off."],
  granted_must_be_boolean:  [400, "Say whether this school is granted it or not."],
  feature_key_required:     [400, "Say which feature."],
  module_key_required:      [400, "Say which module."],
  school_required:          [400, "Choose a school first."],
  reason_required:          [400, "Say why, in ten characters or more. It is kept with the change."],
  reason_too_long:          [400, "Keep the reason under 1,000 characters."],
  reason_same_as_last:      [409, "Say why again: this change needs a reason of its own, not the last change's."],
  until_not_a_date:         [400, "The end date is not a date. Choose one, or no end."],
  until_in_the_past:        [400, "Choose an end date after today, or no end."],
  until_needs_a_grant:      [400, "Only a grant has an end date. Revoking takes the module away now."],
  no_such_module:           [404, "That module is not on the list."],
  no_such_module_or_school: [404, "That module or school is not on the list."],
  feature_locked:           [409, "That feature is locked by the platform and cannot be granted."],
  not_permitted:            [403, "You cannot change that switch."],
});

/** A refusal's JSON body: its code, and its words where it has them. */
const refusal = (/** @type {string} */ code) =>
  ({ error: code, ...(FEATURE_REFUSALS[/** @type {keyof typeof FEATURE_REFUSALS} */ (code)]
    ? { detail: FEATURE_REFUSALS[/** @type {keyof typeof FEATURE_REFUSALS} */ (code)][1] } : {}) });

/** The reason every change carries (D3, db/90's rule): trimmed, 10 to 1,000. */
export const REASON_MIN = 10;
/**
 * Every kind of space a reason may be padded with: spaces, tabs, line breaks,
 * the non-breaking and the zero-width ones. db/181's control_reason_ok()
 * takes out the same set before it counts.
 */
export const REASON_SPACES = /[\s\u00A0\u1680\u2000-\u200D\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF]/g;
/** How many letters a reason has once its spaces are out (db/181). @param {string} s */
export const reasonLetters = (s) => s.replace(REASON_SPACES, "").length;
/** @param {unknown} raw @returns {string} the trimmed reason, or a thrown 400 */
function reasonOf(raw) {
  const reason = raw == null ? "" : String(raw).trim();
  if (reasonLetters(reason) < REASON_MIN) throw err("reason_required");
  if (reason.length > 1000) throw err("reason_too_long");
  return reason;
}

/**
 * A grant's end date (D4): null for no end, else YYYY-MM-DD as a real day.
 * Whether it is after today is the database's day (sa_today()), asked in the
 * route so the server's own clock never decides it.
 * @param {unknown} raw @returns {string | null}
 */
export function untilOf(raw) {
  if (raw == null || raw === "") return null;
  const s = String(raw);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw err("until_not_a_date");
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw err("until_not_a_date");
  return s;
}

/**
 * The database's refusals, as this layer names them: 42501 (row security),
 * 23503 (no such module or school), 23514 from db/178's reason trigger or
 * its end-date CHECK (both asked about here first). Anything else keeps its
 * own status and message, as before.
 * @param {any} e @returns {[number, string]}
 */
function statusOf(e) {
  if (e.code === "42501") return [403, "not_permitted"];
  if (e.code === "23503") return [404, "no_such_module_or_school"];
  // db/181: a change that carries the last change's reason (Kameel, K5): a
  // conflict with the last change, in words. Asked first: its message also
  // says it "needs a reason", so an API from before db/181 answers it 400.
  if (e.code === "23514" && /same reason as the change before it/.test(String(e.message))) return [409, "reason_same_as_last"];
  if (e.code === "23514" && /needs a reason/.test(String(e.message))) return [400, "reason_required"];
  if (e.code === "23514" && e.constraint === "feature_grant_until_needs_grant") return [400, "until_needs_a_grant"];
  return [e.status || 500, e.message || "error"];
}

/**
 * The platform switch, and the reviews it gates.
 *
 * Both live here rather than in events-api.mjs because neither is a scoring
 * write: the flag belongs to nobody's fixture, and a DRS review is a statement
 * about a decision rather than about a delivery.
 *
 * NOTHING IN THIS FILE ENFORCES THE FLAG. The trigger on drs_review does
 * (db/08_schema_programme.sql). A check here as well would be a second answer
 * to the same question that can drift from the first, and it is the database's
 * answer that a queued offline write and a stale client both eventually meet.
 */
/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function featureRoutes({ pool, secret }) {
  const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
  /** @param {(req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) {
      const [status, code] = statusOf(e);
      res.status(status).json(refusal(code));
    }
  };

  return {
    // POST /admin/features/:key { enabled: boolean, reason: string }
    //
    // Upsert rather than insert: a flag is a switch with a position, not a log
    // of positions. Who last moved it and when are on the row; every change is
    // also a row in control_change, written by db/178's trigger.
    set: handle(async (req) => {
      if (typeof req.body?.enabled !== "boolean") throw err("enabled_must_be_boolean");
      // Every change says why, on and off alike (PLATFORM_CONTROLS D3): ten
      // characters or more. The database's trigger asks again.
      const reason = reasonOf(req.body?.reason);

      // `params.id` and not `params.key`: the router names the first capture
      // group `id` whatever the pattern matches (server.mjs). Reading a name
      // it never sets yields undefined, and the insert then fails on a NOT
      // NULL rather than on anything to do with the flag.
      const key = req.params?.id;
      if (!key) throw err("feature_key_required");

      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const r = await client.query(
          `insert into feature_flag (key, enabled, reason, changed_by, changed_at)
           values ($1, $2, $3, app_user_id(), now())
           on conflict (key) do update
             set enabled = excluded.enabled, reason = excluded.reason,
                 changed_by = excluded.changed_by, changed_at = now()
           returning key, enabled, reason, changed_at`,
          [key, req.body.enabled, reason]);
        // No row and no error means the policy refused it.
        if (!r.rowCount) throw err("not_permitted", 403);
        return r.rows[0];
      });
    }),
  };
}

/**
 * The two levels below the platform switch.
 *
 * Both are refusals-only from where the caller sits, and for different
 * reasons. A GRANT is written under platform.feature.manage and may go either
 * way, because deciding what a school's plan includes is the platform's own
 * business. A SUPPRESSION is written under school.feature.manage and has no
 * direction to choose: the table has no column that could mean "on", so the
 * only acts available here are hide and un-hide.
 *
 * Neither route checks a capability. The policies on feature_grant and
 * feature_suppression do, under the caller's own identity, and a second check
 * here would be a copy that can drift from the one that decides.
 */
/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function moduleAdminRoutes({ pool, secret }) {
  const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
  /** @param {(req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) {
      const [status, code] = statusOf(e);
      res.status(status).json(refusal(code));
    }
  };

  return {
    // POST /admin/modules/:key/grant { schoolId, granted, reason, until? }
    //
    // `reason` is the grant's note (D3: every grant and revoke says why, ten
    // characters or more; `note` is still read for a caller from before).
    // `until` (D4) is the day the grant lapses, at midnight Johannesburg, or
    // null for no end; only a grant has one, and it must be after today.
    grant: handle(async (req) => {
      const key = req.params?.id;                 // params.id, see featureRoutes
      if (!key) throw err("module_key_required");
      const b = req.body || {};
      if (!b.schoolId) throw err("school_required");
      if (typeof b.granted !== "boolean") throw err("granted_must_be_boolean");
      const until = untilOf(b.until);
      if (until && !b.granted) throw err("until_needs_a_grant");
      const reason = reasonOf(b.reason ?? b.note);

      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        if (until) {
          const { rows: [d] } = await client.query(`select $1::date > sa_today() as later`, [until]);
          if (!d?.later) throw err("until_in_the_past");
        }
        // A LOCKED flag refuses the grant here rather than silently accepting a
        // row the resolver will ignore. A stored grant that does nothing is
        // worse than a refusal: an administrator reads it back, sees the school
        // listed, and concludes the module is on.
        const { rows: [f] } = await client.query(
          `select locked from feature_flag where key = $1`, [key]);
        if (!f) throw err("no_such_module", 404);
        if (f.locked && b.granted) throw err("feature_locked", 409);

        const r = await client.query(
          `insert into feature_grant (key, school_id, granted, note, until, changed_by, changed_at)
           values ($1, $2, $3, $4, $5::date, app_user_id(), now())
           on conflict (key, school_id) do update
             set granted = excluded.granted, note = excluded.note, until = excluded.until,
                 changed_by = excluded.changed_by, changed_at = now()
           returning key, school_id, granted, note, until::text as until, changed_at`,
          [key, b.schoolId, b.granted, reason, until]);
        if (!r.rowCount) throw err("not_permitted", 403);
        return r.rows[0];
      });
    }),

    // POST /admin/modules/:key/suppress { schoolId, personId?, hidden, reason? }
    //
    // `hidden` says which act this is, not what to store: true writes a
    // suppression, false lifts the one in force. There is no third value and
    // no column for one — see feature_suppression in db/08 for why un-hiding
    // is a lift rather than a delete.
    suppress: handle(async (req) => {
      const key = req.params?.id;
      if (!key) throw err("module_key_required");
      const b = req.body || {};
      if (!b.schoolId) throw err("school_required");
      if (typeof b.hidden !== "boolean") throw err("hidden_must_be_boolean");
      const person = b.personId || null;

      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        if (!b.hidden) {
          const r = await client.query(
            `update feature_suppression
                set lifted_at = now(), lifted_by = app_user_id()
              where key = $1 and school_id = $2
                and person_id is not distinct from $3
                and lifted_at is null
             returning key, school_id, person_id, lifted_at`,
            [key, b.schoolId, person]);
          // Nothing updated is ambiguous — no suppression was in force, or the
          // policy refused — and it is not worth distinguishing: both mean the
          // caller changed nothing, and saying which would confirm whether a
          // suppression exists to somebody who may not manage it.
          return { key, schoolId: b.schoolId, personId: person, hidden: false,
                   // A DELETE's command tag always carries a count; pg's
                   // type allows null only for commands that have none.
                   lifted: /** @type {number} */ (r.rowCount) > 0 };
        }
        const r = await client.query(
          `insert into feature_suppression (key, school_id, person_id, reason, hidden_by)
           values ($1, $2, $3, $4, app_user_id())
           on conflict do nothing
           returning key, school_id, person_id, hidden_at`,
          [key, b.schoolId, person, b.reason == null ? null : String(b.reason).slice(0, 1000)]);
        // ON CONFLICT DO NOTHING means an existing suppression also returns no
        // row, so a re-hide has to be distinguished from a refusal by asking.
        if (!r.rowCount) {
          const { rows } = await client.query(
            `select 1 from feature_suppression
              where key = $1 and school_id = $2 and person_id is not distinct from $3
                and lifted_at is null`,
            [key, b.schoolId, person]);
          if (!rows.length) throw err("not_permitted", 403);
          return { key, schoolId: b.schoolId, personId: person, hidden: true, already: true };
        }
        return { key, schoolId: b.schoolId, personId: person, hidden: true, ...r.rows[0] };
      });
    }),
  };
}

/**
 * Recording a review.
 *
 * Every field the caller may set is validated here for the same reason the
 * pitch report validates its own: the database's CHECK constraint names a
 * constraint, and an umpire needs to be told which box was wrong.
 *
 * `evidenceSource` is required and has no default anywhere in the stack. A
 * review that does not say how it was known is the one thing this feature must
 * never record — see drs_review in db/08 for why.
 */
/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function drsRoutes({ pool, secret }) {
  const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
  /**
   * @param {any} v  a body field as sent; returned only once it is on the list
   * @param {readonly string[]} allowed
   * @param {string} field
   * @param {boolean} [required]
   */
  const oneOf = (v, allowed, field, required = false) => {
    if (v == null || v === "") {
      if (required) throw err(`${field}_required`);
      return null;
    }
    if (!allowed.includes(v)) throw err(`${field}_invalid`);
    return v;
  };

  return {
    // POST /matches/:id/drs { ballSeq, calledBy, onField, outcome, evidenceSource, ... }
    record: async (req, res) => {
      try {
        const b = req.body || {};
        const ballSeq = Number(b.ballSeq);
        if (!Number.isInteger(ballSeq) || ballSeq < 1) throw err("ball_seq_required");

        const v = {
          calledBy: oneOf(b.calledBy, ["batting", "fielding", "umpire"], "called_by", true),
          onField:  oneOf(b.onField, ["out", "not_out"], "on_field", true),
          outcome:  oneOf(b.outcome, ["upheld", "overturned", "umpires_call"], "outcome", true),
          pitching: oneOf(b.pitching, ["in_line", "outside_off", "outside_leg"], "pitching"),
          impact:   oneOf(b.impact, ["in_line", "outside_off"], "impact"),
          wickets:  oneOf(b.wickets, ["hitting", "missing", "umpires_call"], "wickets"),
          shotOffered: b.shotOffered == null ? null : b.shotOffered === true,
          // The one that cannot be omitted.
          evidenceSource: oneOf(b.evidenceSource,
            ["umpire_eye", "video_replay", "ball_tracking"], "evidence_source", true),
          notes: b.notes == null ? null : String(b.notes).slice(0, 2000),
        };

        const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          const r = await client.query(
            `insert into drs_review
               (match_id, school_id, ball_seq, called_by, on_field, outcome,
                pitching, impact, wickets, shot_offered, evidence_source, notes,
                reviewed_by, reviewed_at)
             values ($1, match_school($1), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
                     app_user_id(), now())
             on conflict (match_id, ball_seq) do update
               set called_by = excluded.called_by, on_field = excluded.on_field,
                   outcome = excluded.outcome, pitching = excluded.pitching,
                   impact = excluded.impact, wickets = excluded.wickets,
                   shot_offered = excluded.shot_offered,
                   evidence_source = excluded.evidence_source, notes = excluded.notes,
                   reviewed_by = excluded.reviewed_by, reviewed_at = now()
             returning id, ball_seq, outcome, evidence_source, reviewed_at`,
            [req.params.id, ballSeq, v.calledBy, v.onField, v.outcome, v.pitching,
             v.impact, v.wickets, v.shotOffered, v.evidenceSource, v.notes]);
          if (!r.rowCount) throw err("not_permitted", 403);
          return { matchId: req.params.id, ...r.rows[0] };
        });
        res.json(out);
      } catch (/** @type {any} */ e) {
        // Since db/154 the database no longer raises the feature gate (a review
        // stores while DRS is off); the 409 below answers only a database the
        // file has not reached yet, and goes when every database has it.
        // 23514 is either a CHECK or the feature gate. The gate's message names
        // the flag and who can move it, so it is passed through rather than
        // flattened — a scorer told only "invalid" would go looking for a bug
        // in a feature that is working exactly as intended.
        if (e.code === "23514") {
          // Matched on the flag NAME rather than on a phrase from the
          // sentence. The message changed once — "switched off platform-wide"
          // became "switched off", once a school could hide the feature too —
          // and the old pattern silently stopped matching, so a scorer was
          // told "invalid_value" about a feature working exactly as intended.
          // The flag name is the part of that message that cannot drift.
          const gated = /feature_flag\.drs_review/.test(e.message || "");
          return res.status(gated ? 409 : 400)
                    .json({ error: gated ? "feature_disabled" : "invalid_value", detail: e.message });
        }
        // 23503: the (match_id, ball_seq) foreign key found no such delivery.
        if (e.code === "23503") return res.status(404).json({ error: "no_such_delivery" });
        if (e.code === "23502") return res.status(404).json({ error: "no_such_match" });
        const status = e.code === "42501" ? 403 : (e.status || 500);
        res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
      }
    },
  };
}

/**
 * Putting a fixture on a public screen.
 *
 * The route does nothing clever. Whether the caller may publish is the INSERT
 * policy's decision (broadcast.publish), and what the overlay then shows is
 * broadcast_state()'s — this only shapes the request.
 */
/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function broadcastRoutes({ pool, secret }) {
  const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
  return {
    // POST /matches/:id/broadcast { published, nameDisplay?, showOfficials?, strapline? }
    publish: async (req, res) => {
      try {
        const b = req.body || {};
        if (typeof b.published !== "boolean") throw err("published_must_be_boolean");
        const nameDisplay = b.nameDisplay ?? "initials";
        if (!["initials", "full", "none"].includes(nameDisplay)) throw err("name_display_invalid");
        // Naming children in full on a public stream is a decision, so it is
        // made explicitly or not at all. The default is initials and stays
        // initials unless somebody says otherwise in the request.
        const showOfficials = b.showOfficials === false ? false : true;
        const strapline = b.strapline == null ? null : String(b.strapline).slice(0, 200);

        const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          // SWITCHED OFF RECORDS, IT DOES NOT PUBLISH (Kameel, 13 Nov 2026).
          // The route is no longer module-gated, so the overlay's settings
          // are stored while the feature is off. Putting the fixture ON a
          // public screen is the outward act, and that stays refused while
          // it is off, asked of the same function the read gate asks. Taking
          // a fixture off a screen is never refused.
          if (b.published === true) {
            const { rows: [gate] } = await client.query(`select my_feature_enabled('broadcast') as on`);
            if (!gate?.on) throw Object.assign(new Error("module_disabled"), { status: 403 });
          }
          const r = await client.query(
            `insert into match_broadcast
               (match_id, school_id, published, name_display, show_officials, strapline,
                published_by, published_at)
             values ($1, match_school($1), $2, $3, $4, $5, app_user_id(), now())
             on conflict (match_id) do update
               set published = excluded.published, name_display = excluded.name_display,
                   show_officials = excluded.show_officials, strapline = excluded.strapline,
                   published_by = excluded.published_by, published_at = now()
             returning match_id, published, name_display, show_officials, strapline, published_at`,
            [req.params.id, b.published, nameDisplay, showOfficials, strapline]);
          if (!r.rowCount) throw err("not_permitted", 403);
          return r.rows[0];
        });
        res.json(out);
      } catch (/** @type {any} */ e) {
        if (e.message === "module_disabled") return res.status(403).json({ error: "module_disabled", module: "broadcast" });
        if (e.code === "23514") return res.status(400).json({ error: "invalid_value", detail: e.message });
        if (e.code === "23502" || e.code === "23503") return res.status(404).json({ error: "no_such_match" });
        const status = e.code === "42501" ? 403 : (e.status || 500);
        res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
      }
    },
  };
}

/**
 * Signing a sponsor, and placing them.
 *
 * Two routes because they are two decisions a school makes at different times:
 * agreeing that a brand may appear at all, and then selling a surface to them
 * for a season or a fixture.
 *
 * NEITHER ROUTE DECIDES WHETHER A CATEGORY IS ALLOWED. sponsor_category_gate
 * in db/08 does, and it raises with the category's own note. Validating the
 * list here as well would be a second copy of a safeguarding decision that can
 * drift from the first — and it is the database's copy that a direct SQL
 * insert, a future import script and a queued offline write all still meet.
 *
 * `schoolId` comes from the caller and is not resolved here. That looks
 * permissive and is not: the INSERT policy evaluates sponsorship.manage
 * against the school on the row, so naming somebody else's school produces a
 * refusal rather than a sponsor on their scoreboard.
 */
/** What sponsorship_end() (db/269) refuses with, as a status; the reason's own faults are a box to put right: 422. @type {Record<string, number>} */
const END_STATUS = { not_signed_in: 401, not_permitted: 403, not_under_support: 403, already_over: 409 };

/**
 * `onChange` is told of a placement that came down, so that no public answer made before it is served again.
 * @param {RouteDeps & { onChange?: (note: { k: string, id?: string }) => void }} deps @returns {Record<string, Handler>}
 */
export function sponsorRoutes({ pool, secret, onChange }) {
  const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
  /** @param {(req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) {
      // 23514 here is the category gate almost every time, and its message is
      // the reason a school office needs to read. Passed through rather than
      // flattened to "invalid": "you may not advertise betting to children"
      // and "that hex colour is malformed" are not the same conversation.
      if (e.code === "23514") {
        // Two different conversations behind one SQLSTATE. A category refusal
        // is "this brand may not be advertised to children"; an exclusivity
        // refusal is "somebody else has already bought this slot, here is
        // who". Flattening them into one message sends a school office to the
        // wrong person.
        const m = e.message || "";
        if (/category exclusivity|waiver of category exclusivity/.test(m)) {
          return res.status(409).json({ error: "exclusivity_conflict", detail: m });
        }
        return res.status(422).json({ error: "category_refused", detail: m });
      }
      if (e.code === "23503") return res.status(404).json({ error: "no_such_row", detail: e.message });
      const status = e.code === "42501" ? 403 : (e.status || 500);
      res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error"), ...(e.word ? { word: e.word } : {}) });
    }
  };

  return {
    // POST /sponsors { schoolId, name, category, logoText?, logoBg?, active? }
    create: handle(async (req) => {
      const b = req.body || {};
      if (!b.schoolId) throw err("school_required");
      if (!b.name || !String(b.name).trim()) throw err("name_required");
      if (!b.category || !String(b.category).trim()) throw err("category_required");
      if (b.logoBg != null && !/^#[0-9a-fA-F]{6}$/.test(String(b.logoBg))) throw err("logo_bg_invalid");

      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const r = await client.query(
          `insert into sponsor (school_id, name, category, logo_text, logo_bg, active, created_by)
           values ($1, btrim($2), $3, $4, $5, $6, app_user_id())
           on conflict (school_id, lower(btrim(name))) do update
             set category = excluded.category, logo_text = excluded.logo_text,
                 logo_bg = excluded.logo_bg, active = excluded.active
           returning id, name, category, logo_text, logo_bg, active`,
          [b.schoolId, String(b.name), String(b.category),
           b.logoText == null ? null : String(b.logoText).slice(0, 24),
           b.logoBg == null ? null : String(b.logoBg),
           b.active === false ? false : true]);
        if (!r.rowCount) throw err("not_permitted", 403);
        return r.rows[0];
      });
    }),

    // POST /sponsorships { sponsorId, placement, startsOn, endsOn, matchId?,
    //                      contractValueZar?, schoolSharePct? }
    //
    // The school is taken from the SPONSOR, not from the request. A placement
    // that claimed a different school than the brand it places would be a row
    // whose two halves disagree about whose board it is, and the masking view
    // anchors on exactly that column.
    place: handle(async (req) => {
      const b = req.body || {};
      const PLACEMENTS = ["broadcast_overlay", "scorecard_footer", "fixture_list", "ground_board"];
      if (!b.sponsorId) throw err("sponsor_required");
      if (!PLACEMENTS.includes(b.placement)) throw err("placement_invalid");
      const date = (/** @type {unknown} */ v, /** @type {string} */ f) => {
        if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw err(`${f}_required`);
        return String(v);
      };
      const starts = date(b.startsOn, "starts_on");
      const ends   = date(b.endsOn, "ends_on");
      if (ends < starts) throw err("ends_before_starts");
      const money = (/** @type {unknown} */ v, /** @type {string} */ f) => {
        if (v == null || v === "") return null;
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0) throw err(`${f}_invalid`);
        return n;
      };
      // Exclusivity: a shape and, for a competition, the one it names. The
      // trigger decides whether the placement may proceed; this only shapes
      // the request, as everywhere.
      const SCOPES = ["school", "province", "competition", "platform"];
      const exclusive = b.exclusive === true;
      const scope = exclusive ? (b.exclusiveScope ?? "school") : null;
      if (exclusive && !SCOPES.includes(scope)) throw err("exclusive_scope_invalid");
      if (exclusive && scope === "competition" && !b.competitionId) {
        throw err("competition_required_for_competition_scope");
      }
      const competitionId = scope === "competition" ? b.competitionId : null;
      // A waiver has a length floor in the database too. Checked here as well
      // so the caller is told "say more" rather than being handed a constraint
      // name, and because a one-word waiver is the shape of a box being ticked.
      const waiver = b.waiverNote == null || String(b.waiverNote).trim() === ""
        ? null : String(b.waiverNote).trim().slice(0, 1000);
      if (waiver && waiver.length < 20) throw err("waiver_note_too_short");

      const value = money(b.contractValueZar, "contract_value_zar");
      const share = b.schoolSharePct == null || b.schoolSharePct === "" ? null : Number(b.schoolSharePct);
      if (share != null && (!Number.isInteger(share) || share < 0 || share > 100)) {
        throw err("school_share_pct_invalid");
      }

      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const r = await client.query(
          `insert into sponsorship
             (school_id, sponsor_id, placement, match_id, starts_on, ends_on,
              contract_value_zar, school_share_pct, agreed_by, agreed_at,
              exclusive, exclusive_scope, competition_id, waiver_note)
           select sp.school_id, sp.id, $2, $3, $4::date, $5::date, $6, $7, app_user_id(), now(),
                  $8, $9, $10, $11
             from sponsor sp where sp.id = $1
           returning id, sponsor_id, placement, match_id, starts_on, ends_on, agreed_at,
                     exclusive, exclusive_scope, competition_id, waived_by`,
          [b.sponsorId, b.placement, b.matchId || null, starts, ends, value, share,
           exclusive, scope, competitionId, waiver]);
        // No row means one of two things and both are the same answer: either
        // the sponsor is not visible to this caller, or the policy refused the
        // insert. Neither is worth distinguishing to the caller — telling them
        // WHICH would confirm the sponsor exists.
        if (!r.rowCount) throw err("not_permitted", 403);
        return r.rows[0];
      });
    }),

    // POST /sponsorships/:id/end { reason }
    //
    // Down now, by one person, before its last day (or called off before its
    // first). Who may, and what the reason must be, is sponsorship_end()'s
    // answer (db/269). Sent twice it is done once, and the answer says so.
    end: handle(async (req) => {
      const id = String(req.params?.id ?? "").toLowerCase();
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw err("not_permitted", 403);
      const reason = typeof req.body?.reason === "string" ? req.body.reason : null;
      const r = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) =>
        (await client.query("select ok, reason, already, word, match_id from sponsorship_end($1, $2)", [id, reason])).rows[0]);
      if (!r?.ok) throw Object.assign(err(r?.reason ?? "error", r?.reason ? END_STATUS[r.reason] ?? 422 : 500), { word: r?.word });
      // Committed. One fixture's pages, or every page where it was the school's in general.
      onChange?.(r.match_id ? { k: "match", id: r.match_id } : { k: "sponsorship" });
      return { ok: true, already: r.already === true };
    }),
  };
}

/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function scoutingRoutes({ pool, secret }) {
  /**
   * @param {string} sql
   * @param {(req: ApiRequest) => unknown[]} params
   * @returns {(req: ApiRequest) => Promise<any>}  the function's result row
   */
  const call = (sql, params) => (req) => runAsPrincipal(
    pool, secret, req.headers?.authorization,
    async (client) => {
      const { rows } = await client.query(sql, params(req));
      const r = rows[0] ?? { ok: false, reason: "no_result" };
      if (r.ok === false) { throw err(r.reason || "refused", 403); }
      return r;
    });
  /** @param {(req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) {
      const status = e.code === "42501" ? 403 : (e.status || 500);
      res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
    }
  };

  return {
    // POST /players/:id/scouting-consent { granted: boolean }
    //
    // The check inside scouting_consent_set() is the boy's guardian, or the
    // boy himself once he is eighteen (db/122, Kameel 29 Oct 2026), with no
    // administrative override — see that function for why. A boy under
    // eighteen is refused not_yet_eighteen. This handler adds
    // one thing the function cannot: rejecting a missing or non-boolean
    // `granted` before it reaches the database, so "withdraw" typed as a
    // string does not silently become truthy.
    consent: handle(async (req) => {
      if (typeof req.body?.granted !== "boolean") throw err("granted_must_be_boolean");
      return call(
        `select * from scouting_consent_set($1, $2)`,
        (r) => [r.params.id, r.body.granted])(req);
    }),

    // POST /scouts/accreditation { organisation, scoutRole? }
    //
    // Self-service, and always lands 'pending' — the function will not let
    // this call verify itself. Re-registering under a different organisation
    // re-opens the gate: see scout_accreditation_register().
    registerAccreditation: handle(async (req) => {
      if (!req.body?.organisation || typeof req.body.organisation !== "string") {
        throw err("organisation_required");
      }
      return call(
        `select * from scout_accreditation_register($1, $2)`,
        (r) => [r.body.organisation, r.body.scoutRole ?? null])(req);
    }),

    // POST /scouts/:id/accreditation/decide { verified: boolean, note? }
    //
    // Platform-only — scouting.accredit, checked inside the function against
    // the caller's own role_assignment, never against the scout being decided.
    decideAccreditation: handle(async (req) => {
      if (typeof req.body?.verified !== "boolean") throw err("verified_must_be_boolean");
      return call(
        `select * from scout_accreditation_decide($1, $2, $3)`,
        (r) => [r.params.id, r.body.verified, r.body.note ?? null])(req);
    }),
  };
}
