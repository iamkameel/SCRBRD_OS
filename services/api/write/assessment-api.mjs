/**
 * SCRBRD — recording a coach's assessment.
 *
 * The half of a player's rating that a ball log cannot produce. A coach rates
 * footwork, composure, natural fitness and the rest; the performance index in
 * packages/scoring/src/rating.mjs handles what the log does say, and the two
 * are kept apart on purpose.
 *
 * AUTHORIZATION IS NOT HERE
 * ─────────────────────────
 * This handler checks no capability and no scope. player_skill carries an
 * INSERT policy requiring player.development.write against the player's own
 * school and CURRENT team — the anchors resolve through the player row — so a
 * coach records assessments for the side they coach and Postgres refuses
 * anything else. A check here would be a second opinion that can drift from
 * the first, and the first is the one that runs.
 *
 * What this layer does do is shape: reject a malformed body loudly rather than
 * writing a half-row, and record WHO assessed and WHEN, because an assessment
 * with no author is not a judgement anybody can stand behind.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { TREE, SCALE_MIN, SCALE_MAX, DISCIPLINES } from "@scrbrd/scoring";
/** @import { RouteDeps, ApiRequest, ApiResponse, Handler, Pool } from "../api-types.mjs" */
// A caught error is `any` to the checker (CaughtError in api-types.mjs):
// pg's carry a SQLSTATE `code`, this module's own carry an HTTP `status`.

/**
 * Groups and the attributes each may carry — TAKEN FROM THE RUBRIC, not
 * restated here.
 *
 * It used to be a copy, and a copy of a vocabulary is a vocabulary that
 * diverges: the write path would accept an attribute the rubric had renamed,
 * store it, and nothing would render it. The rubric is the one place the
 * attribute set is decided.
 */
/** @type {Record<string, readonly string[]>} */
export const ASSESSMENT_SHAPE = TREE;

const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });

/**
 * Validate before touching the database.
 *
 * A free-text metric would quietly create a new row type nobody renders, and
 * the UNIQUE key on (player, date, category, metric) would then never collide
 * with the real one — so the same assessment could be recorded twice under a
 * typo and both would show.
 * @param {any} body  the request body as sent; validated here
 */
export function validateAssessment(body) {
  const scores = body?.scores;
  if (!scores || typeof scores !== "object" || Array.isArray(scores))
    throw err("scores_required");

  const rows = [];
  for (const [category, metrics] of Object.entries(scores)) {
    const allowed = ASSESSMENT_SHAPE[category];
    if (!allowed) throw err(`unknown_category:${category}`);
    if (!metrics || typeof metrics !== "object") throw err(`bad_category:${category}`);
    for (const [metric, raw] of Object.entries(metrics)) {
      if (!allowed.includes(metric)) throw err(`unknown_metric:${category}.${metric}`);
      // 1-20, integers. Not 0: an attribute nobody has is not a thing, and
      // not fractional: a coach who cannot defend 13 against 14 certainly
      // cannot defend 13.5.
      const score = Number(raw);
      if (!Number.isInteger(score) || score < SCALE_MIN || score > SCALE_MAX)
        throw err(`bad_score:${category}.${metric}`);
      rows.push({ category, metric, score });
    }
  }
  if (!rows.length) throw err("no_scores");
  return rows;
}

/**
 * Record an assessment.
 *
 * Upserts on (player, date, category, metric) among the STANDING rows: a
 * coach revising his own rating on the same day is correcting himself, not
 * filing a second opinion. A rating on a LATER date is a new row, because the
 * history is the point of a development record — the trend is what a coach is
 * actually looking at.
 *
 * The upsert never takes the authorship (db/104, GA-I26a AH-D5). It used to
 * set `assessed_by = excluded.assessed_by`, so a colleague who rated the same
 * boy on the same day overwrote the number and became its author. Now the
 * row's assessor is fixed by player_skill_revision(), and a colleague's upsert
 * onto it is refused (45003, `not_the_assessor`): he rates on his own row,
 * dated another day, or the score is withdrawn first (skill_withdraw()). A
 * withdrawn row holds no slot in the key, so a same-day re-rating after a
 * withdrawal is a new row.
 * @param {Pool} pool
 * @param {string} secret
 * @param {string | undefined} bearer  the Authorization header, as sent
 * @param {string | undefined} playerId
 * @param {any} body  the request body as sent; validated here
 */
export async function recordAssessment(pool, secret, bearer, playerId, body) {
  const rows = validateAssessment(body);
  // Undated, it is the day it is in South Africa (sa_today(), db/08), not the
  // database's UTC current_date: a coach rating a boy between midnight and
  // 02:00 was filed on yesterday, which moved the "since the last look"
  // window (development_since, whose window opens at the anchor day's SA
  // midnight) back a day, and with it the sessions it counts.
  const assessedOn = body?.assessedOn || null;
  const note = body?.note ?? null;

  return runAsPrincipal(pool, secret, bearer, async (client) => {
    let written = 0;
    for (const r of rows) {
      const res = await client.query(
        `insert into player_skill
           (player_id, assessed_on, assessed_by, category, metric, score, note)
         values ($1, coalesce($2::date, sa_today()), app_user_id(), $3, $4, $5, $6)
         on conflict (player_id, assessed_on, category, metric) where withdrawn_at is null
         do update set score = excluded.score,
                       note = excluded.note
         returning id`,
        [playerId, assessedOn, r.category, r.metric, r.score, note]);
      // An INSERT's command tag always carries a count; pg's type allows null
      // only for commands that have none.
      written += /** @type {number} */ (res.rowCount);
    }
    // Zero rows written with no error means every INSERT was refused by the
    // row-level policy. Reported as a refusal rather than as a success with
    // nothing in it — a coach who is told "saved" and finds nothing there has
    // been lied to about a permission decision.
    if (written === 0) throw err("not_permitted", 403);
    return { playerId, assessedOn, recorded: written };
  });
}

/** The most a single note may move a rating. Mirrors the CHECK on the column. */
export const NOTE_ADJUSTMENT_LIMIT = 3;

/**
 * Validate a development note.
 *
 * The prose is not inspected beyond being non-empty — it is a coach's writing
 * and this is not the place to have opinions about it. The SIGNAL is inspected
 * closely, because it is the part that moves a number attached to a child's
 * name.
 * @param {any} body  the request body as sent; validated here
 */
export function validateNote(body) {
  const text = typeof body?.body === "string" ? body.body.trim() : "";
  if (!text) throw err("body_required");
  if (text.length > 4000) throw err("body_too_long");

  const discipline = body?.aboutDiscipline ?? null;
  if (discipline !== null && !Object.hasOwn(DISCIPLINES, discipline))
    throw err(`unknown_discipline:${discipline}`);

  let adjustment = body?.adjustment ?? null;
  if (adjustment !== null && adjustment !== undefined) {
    adjustment = Number(adjustment);
    if (!Number.isInteger(adjustment)) throw err("bad_adjustment");
    if (Math.abs(adjustment) > NOTE_ADJUSTMENT_LIMIT) throw err("adjustment_too_large");
    // An adjustment with nothing to adjust is a number with no subject. Refused
    // rather than stored and ignored, because stored-and-ignored is how a coach
    // comes to believe they moved a rating they did not move.
    if (!discipline) throw err("adjustment_needs_a_discipline");
    if (adjustment === 0) adjustment = null;
  } else adjustment = null;

  return { text, discipline, adjustment, observedOn: body?.observedOn || null };
}

/**
 * Write one.
 *
 * school_id is taken from the PLAYER inside the statement rather than from the
 * caller's payload. A row whose tenant the writer chooses is a row that can be
 * filed against the wrong school, and the policy anchors on it.
 * @param {Pool} pool
 * @param {string} secret
 * @param {string | undefined} bearer  the Authorization header, as sent
 * @param {string | undefined} playerId
 * @param {any} body  the request body as sent; validated here
 */
export async function recordNote(pool, secret, bearer, playerId, body) {
  const n = validateNote(body);
  return runAsPrincipal(pool, secret, bearer, async (client) => {
    const { rows } = await client.query(
      `insert into development_note
         (player_id, school_id, author_id, body, about_discipline, adjustment, observed_on)
       select $1, player_school($1), app_user_id(), $2, $3, $4,
              coalesce($5::date, sa_today())
        where player_school($1) is not null
       returning id, observed_on`,
      [playerId, n.text, n.discipline, n.adjustment, n.observedOn]);
    if (!rows.length) throw err("not_permitted", 403);
    return { playerId, id: rows[0].id, observedOn: rows[0].observed_on };
  });
}

/** Revise your own. The trigger refuses somebody else's. * @param {Pool} pool
 * @param {string} secret
 * @param {string | undefined} bearer  the Authorization header, as sent
 * @param {string | undefined} noteId
 * @param {any} body  the request body as sent; validated here
 */
export async function reviseNote(pool, secret, bearer, noteId, body) {
  const n = validateNote(body);
  return runAsPrincipal(pool, secret, bearer, async (client) => {
    const { rows } = await client.query(
      `update development_note
          set body = $2, about_discipline = $3, adjustment = $4
        where id = $1
       returning id`,
      [noteId, n.text, n.discipline, n.adjustment]);
    if (!rows.length) throw err("not_permitted", 403);
    return { id: rows[0].id };
  });
}

/**
 * What each of the development triggers' refusals means to a caller.
 * @type {Record<string, [number, string]>}
 */
const NOTE_REFUSALS = {
  "42501": [403, "not_permitted"],
  "45001": [403, "not_the_author"],
  "45002": [409, "withdraw_not_edit"],
  "45003": [403, "not_the_assessor"],
  "45004": [409, "withdrawn"],
};

/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function developmentNoteRoutes({ pool, secret }) {
  /** @param {(req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) {
      // 42501 is row-level security: this player is not yours. 45001 is the
      // note trigger: the player is yours and the note is somebody else's.
      // 45002: a coaching point is withdrawn, not edited (db/104). 45004: a
      // withdrawn note is not revised.
      const [status, msg] = NOTE_REFUSALS[e.code] ?? [e.status || 500, e.message || "error"];
      res.status(status).json({ error: msg });
    }
  };
  return {
    // POST /players/:id/notes { body, aboutDiscipline?, adjustment?, observedOn? }
    write: handle((req) => recordNote(
      pool, secret, req.headers?.authorization, req.params.id, req.body || {})),
    // PATCH /notes/:id { body, aboutDiscipline?, adjustment? }
    revise: handle((req) => reviseNote(
      pool, secret, req.headers?.authorization, req.params.id, req.body || {})),
  };
}

/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function assessmentRoutes({ pool, secret }) {
  return {
    // POST /players/:id/assessment { assessedOn?, note?, scores: { technical: { footwork: 14, … } } }
    record: async (req, res) => {
      try {
        res.json(await recordAssessment(
          pool, secret, req.headers?.authorization, req.params.id, req.body || {}));
      } catch (/** @type {any} */ e) {
        // 42501 is the policy refusing the write outright; 45003 is a
        // colleague's same-day row (rate on your own); 45004 a withdrawn one.
        const [status, msg] = NOTE_REFUSALS[e.code] ?? [e.status || 500, e.message || "error"];
        res.status(status).json({ error: msg });
      }
    },
  };
}

/**
 * Corrections and the coaching point (db/104, GA-I26a slice A1).
 *
 * Each handler calls one definer function, which decides: the coach's own
 * write for the boy's current side, a support session refused, the words. This
 * layer shapes the body and maps the function's reason to a status. A reason
 * not listed keeps 403, as guardianLinkRoutes does.
 */
/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function developmentCorrectionRoutes({ pool, secret }) {
  /** @type {Record<string, number>} */
  const REFUSAL_STATUS = {
    no_such_player: 404,
    no_such_match: 404,
    already_withdrawn: 409,
    reason_required: 400,
    body_length: 400,
    forbidden_word: 422,
    names_another_boy: 422,
    evidence_required: 400,
    evidence_names_another_boy: 422,
    evidence_not_his: 422,
    evidence_as_of_required: 400,
    evidence_malformed: 400,
    evidence_too_large: 413,
    // target_set() (db/105)
    unknown_metric: 400,
    already_there: 422,
    no_such_drill: 404,
    drill_retired: 422,
    note_not_his: 422,
    due_in_past: 422,
    // note_share(), note_share_take_back() (db/208)
    no_such_note: 404,
    no_such_share: 404,
    words_changed: 409,
    already_shared: 409,
    already_taken_back: 409,
  };
  /** One definer's answer, or the refusal it gave, thrown (rolls the transaction back). */
  const ask = async (/** @type {import("../api-types.mjs").Db} */ client, /** @type {string} */ sql, /** @type {unknown[]} */ params) => {
    const { rows } = await client.query(sql, params);
    const r = rows[0] ?? { ok: false, reason: "no_result" };
    if (r.ok === false) throw err(r.reason || "refused", REFUSAL_STATUS[r.reason] ?? 403);
    return r;
  };
  /** The refusal as the client reads it. @param {ApiResponse} res @param {any} e */
  const refuse = (res, e) => {
    // 23514: a CHECK on the row (evidence_text on a card whose lines are
    // not the reader's to copy; db/104's note_evidence_text_tier).
    if (e.code === "23514") return res.status(422).json({ error: "refused", detail: e.message });
    if (e.code === "22P02" || e.code === "22007" || e.code === "22008")
      return res.status(400).json({ error: "bad_value" });
    const [status, msg] = NOTE_REFUSALS[e.code] ?? [e.status || 500, e.message || "error"];
    return res.status(status).json({ error: msg });
  };
  /**
   * @param {string} sql
   * @param {(req: ApiRequest) => unknown[]} params
   * @returns {Handler}
   */
  const call = (sql, params) => async (req, res) => {
    try {
      res.json(await runAsPrincipal(pool, secret, req.headers?.authorization, (client) => ask(client, sql, params(req))));
    } catch (/** @type {any} */ e) {
      refuse(res, e);
    }
  };
  const uuidOrNull = (/** @type {unknown} */ v) =>
    typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null;
  /**
   * A target, and its "why" as a coaching point, in ONE transaction: the
   * point is written first (standing on the score `skillId`), the target
   * then points at it, and a refusal of either rolls both back. So a refused
   * target leaves no reason on the boy's record, and there is no second
   * request for a client to forget.
   * @type {Handler}
   */
  const targetSet = async (req, res) => {
    const b = req.body || {};
    const player = uuidOrNull(req.params.id) ?? "00000000-0000-0000-0000-000000000000";
    const why = typeof b.why === "string" ? b.why.trim() : "";
    try {
      res.json(await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        let noteId = uuidOrNull(b.noteId);
        if (why) {
          const point = await ask(client, `select ok, reason, id from coaching_point_write($1, $2, $3, $4::jsonb)`,
            [player, null, why, JSON.stringify({ read: "skills", params: { skillId: uuidOrNull(b.skillId) } })]);
          noteId = point.id;
        }
        return ask(client, `select ok, reason, id from target_set($1, $2, $3, $4, $5::date, $6, $7)`,
          [player, b.category, b.metric, Number(b.targetScore),
           typeof b.dueOn === "string" && b.dueOn ? b.dueOn : null, uuidOrNull(b.drillId), noteId]);
      }));
    } catch (/** @type {any} */ e) {
      refuse(res, e);
    }
  };
  return {
    // POST /players/:id/coaching-points { matchId?, body, evidence: { read, asOf?, rule?, params?, head?, text? } }
    coachingPoint: call(
      `select ok, reason, id from coaching_point_write($1, $2, $3, $4::jsonb)`,
      (req) => [uuidOrNull(req.params.id) ?? "00000000-0000-0000-0000-000000000000",
                uuidOrNull(req.body?.matchId), String(req.body?.body ?? ""),
                JSON.stringify(req.body?.evidence && typeof req.body.evidence === "object" ? req.body.evidence : {})]),
    // POST /skills/:id/withdraw { reason }
    skillWithdraw: call(
      `select ok, reason from skill_withdraw($1, $2)`,
      (req) => [uuidOrNull(req.params.id) ?? "00000000-0000-0000-0000-000000000000",
                typeof req.body?.reason === "string" ? req.body.reason : null]),
    // POST /notes/:id/withdraw
    noteWithdraw: call(
      `select ok, reason from note_withdraw($1)`,
      (req) => [uuidOrNull(req.params.id) ?? "00000000-0000-0000-0000-000000000000"]),
    // POST /notes/:id/share { words, confirmed: true }   (db/208)
    // `words` are the ones the share step showed; `confirmed` is its tick, that
    // they name and describe no other child. A refused name comes back as the
    // note writes it, never whose it is.
    noteShare: async (req, res) => {
      if (req.body?.confirmed !== true) { res.status(400).json({ error: "confirm_required" }); return; }
      try {
        const [status, body] = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          const { rows: [r] } = await client.query(`select ok, reason, id, word from note_share($1, $2)`,
            [uuidOrNull(req.params.id), String(req.body?.words ?? "")]);
          return r.ok ? [200, { ok: true, id: r.id }]
            : [REFUSAL_STATUS[r.reason] ?? 403, { error: r.reason, ...(r.word ? { detail: r.word } : {}) }];
        });
        res.status(/** @type {number} */ (status)).json(body);
      } catch (/** @type {any} */ e) {
        refuse(res, e);
      }
    },
    // POST /note-shares/:id/take-back { reason }
    noteShareTakeBack: call(
      `select ok, reason from note_share_take_back($1, $2)`,
      (req) => [uuidOrNull(req.params.id), typeof req.body?.reason === "string" ? req.body.reason : null]),
    // POST /players/:id/targets { category, metric, targetScore, dueOn?, drillId?, noteId?, why?, skillId? }
    // `why` (with the score it stands on, `skillId`) is written as a coaching
    // point in the same transaction as the target (targetSet above).
    // The attribute is checked against the rubric here, as an assessment's
    // is (validateAssessment): target_set() keeps no SQL copy of TREE.
    target: async (req, res) => {
      const b = req.body || {};
      const allowed = ASSESSMENT_SHAPE[b.category];
      if (!allowed || !allowed.includes(b.metric))
        return res.status(400).json({ error: `unknown_metric:${b.category}.${b.metric}` });
      const score = Number(b.targetScore);
      if (!Number.isInteger(score)) return res.status(400).json({ error: "bad_score" });
      const due = typeof b.dueOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.dueOn) ? b.dueOn : null;
      if (b.dueOn != null && b.dueOn !== "" && !due) return res.status(400).json({ error: "bad_due_on" });
      if (b.why != null && typeof b.why !== "string") return res.status(400).json({ error: "bad_why" });
      if (typeof b.why === "string" && b.why.trim() && !uuidOrNull(b.skillId))
        return res.status(400).json({ error: "evidence_required" });
      return targetSet(req, res);
    },
    // POST /targets/:id/withdraw { reason }
    targetWithdraw: call(
      `select ok, reason from target_withdraw($1, $2)`,
      (req) => [uuidOrNull(req.params.id) ?? "00000000-0000-0000-0000-000000000000",
                typeof req.body?.reason === "string" ? req.body.reason : null]),
  };
}


/**
 * Asking another coach about one of their players, and answering.
 *
 * Both handlers do the same thing every other write path here does: nothing.
 * The INSERT policy on access_request decides who may ask, and
 * access_request_decide() checks the decider's authority over that player's
 * current side before it creates anything. A check in JavaScript would be a
 * second opinion that can drift from the one that actually runs.
 */
/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function accessRequestRoutes({ pool, secret }) {
  const REASONS = new Set(["promotion", "fill_in", "selection", "other"]);
  return {
    // POST /players/:id/access-request { forTeam, reason, note? }
    ask: async (req, res) => {
      try {
        const { forTeam, reason, note } = req.body || {};
        if (!forTeam) throw err("for_team_required");
        if (!REASONS.has(reason)) throw err("bad_reason");
        const out = await runAsPrincipal(pool, secret, req.headers?.authorization,
          async (client) => {
            const { rows } = await client.query(
              // player_school() rather than a join, because the requester
              // cannot read the player row — that is the entire reason they
              // are asking. A join here returns no rows and the request is
              // refused for a reason that has nothing to do with permission.
              `insert into access_request
                 (player_id, school_id, for_team, requested_by, reason, note)
               values ($1, player_school($1), $2, app_user_id(), $3, $4)
               returning id, state`,
              [req.params.id, forTeam, reason, note ?? null]);
            // No row and no error means the policy refused, or the player is
            // one this caller cannot even see. Either way it is a refusal, and
            // reporting it as a successful no-op would leave a coach waiting
            // for an answer to a question nobody was asked.
            if (!rows[0]) throw err("not_permitted", 403);
            return rows[0];
          });
        res.json(out);
      } catch (/** @type {any} */ e) {
        const status = e.code === "23505" ? 409 : e.code === "42501" ? 403 : (e.status || 500);
        res.status(status).json({
          error: e.code === "23505" ? "already_asked"
               : e.code === "42501" ? "not_permitted" : (e.message || "error") });
      }
    },

    // POST /access-requests/:id/decide { grant: true|false, note?, days? }
    decide: async (req, res) => {
      try {
        const { grant, note, days } = req.body || {};
        if (typeof grant !== "boolean") throw err("grant_required");
        const out = await runAsPrincipal(pool, secret, req.headers?.authorization,
          async (client) => {
            const { rows } = await client.query(
              `select * from access_request_decide($1, $2, $3, $4)`,
              [req.params.id, grant, note ?? null, Number.isInteger(days) ? days : 14]);
            return rows[0] || { ok: false, reason: "no_result" };
          });
        res.status(out.ok ? 200 : 403).json(out);
      } catch (/** @type {any} */ e) {
        res.status(e.status || 500).json({ error: e.message || "error" });
      }
    },
  };
}


/**
 * Guardian links, over HTTP.
 *
 * The five functions behind these were built, falsified and covered by 55
 * assertions — and had NO ROUTE. A registrar could not establish, verify or end
 * a guardian link from the application at all, which made the POPIA obligation
 * they satisfy unreachable by the only people who need it.
 *
 * Each handler does what every write path here does: nothing. Authority,
 * self-creation, the coach-of-this-player rule and the last-verified-link rule
 * are all checked inside the functions, under the caller's identity.
 */
/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function guardianLinkRoutes({ pool, secret }) {
  // Not every refusal is a refusal of AUTHORITY. These functions answer with a
  // reason, and a caller that is told 403 for all of them cannot tell "you may
  // not do this" from "this cannot be done" — which matters most for the two
  // age refusals, where the office needs to be told to capture a date of birth
  // or that the person is no longer a child, not that they lack permission.
  //
  // Anything not listed keeps the original 403. Reasons are only moved off it
  // here once their meaning has actually been checked, rather than by flipping
  // the default and hoping.
  /** @type {Record<string, number>} */
  const REFUSAL_STATUS = {
    no_such_player: 404,
    player_date_of_birth_required: 422,
    player_is_an_adult: 422,
    already_linked: 409,
    account_has_no_school: 422,
    guardian_own_family: 403,
  };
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
      if (r.ok === false) {
        const e = err(r.reason || "refused", REFUSAL_STATUS[r.reason] ?? 403);
        throw e;
      }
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
    // POST /players/:id/guardians { guardianId, relationship? }
    establish: handle(call(
      `select * from guardian_link_establish($1, $2, $3)`,
      (req) => [req.body?.guardianId, req.params.id, req.body?.relationship || "parent"])),
    // POST /players/:id/guardians/verify { guardianId, consentVersion?, note? }
    verify: handle(call(
      `select * from guardian_link_verify($1, $2, $3, $4)`,
      (req) => [req.body?.guardianId, req.params.id,
                req.body?.consentVersion || null, req.body?.note || null])),
    // POST /players/:id/guardians/revoke { guardianId, kind?, reason? (or note) }
    // db/109: the link is found under RLS and ended through the door that
    // takes a kind and a reason (kind 'office' unless one is given).
    revoke: handle(call(
      `select * from guardian_link_revoke(
         (select g.id from assignment_subject g join role_assignment a on a.id = g.assignment_id
           where a.person_id = $1::uuid and a.role = 'guardian' and g.player_id = $2::uuid
             and g.verification_state in ('pending', 'verified')
             and (g.valid_until is null or g.valid_until > sa_today())
           order by g.created_at desc limit 1), $3::text, $4::text)`,
      (req) => [req.body?.guardianId, req.params.id, req.body?.kind || "office",
                req.body?.reason ?? req.body?.note ?? null])),
    // POST /players/:id/guardians/consent { guardianId, consentVersion }
    consent: handle(call(
      `select * from guardian_consent_record($1, $2, $3)`,
      (req) => [req.body?.guardianId, req.params.id, req.body?.consentVersion])),
    // POST /players/:id/guardians/withdraw { guardianId }
    withdraw: handle(call(
      `select * from guardian_consent_withdraw($1, $2)`,
      (req) => [req.body?.guardianId, req.params.id])),
  };
}
