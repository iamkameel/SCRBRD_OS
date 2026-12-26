/**
 * SCRBRD — arranging a fixture, which until now could only be done in SQL.
 *
 * `match` has been the centre of this schema since the first commit and there
 * has never been a route that creates one. Fixtures arrived by seed or by
 * migration, which means fixture.update — a capability in five roles — has sat
 * in the model with nothing it could be exercised on, the same way the three
 * transport capabilities did before they had a module. A school-sport platform
 * whose most basic act requires a database client is not finished.
 *
 * THE AWAY SIDE IS NAMED ONE OF TWO WAYS, and the route makes you choose:
 *
 *   opponent: "Michaelhouse 1st XI"      — a school SCRBRD does not host.
 *                                          Free text, exactly as before.
 *   awaySchoolId + awayTeamCode          — a school that IS a tenant. Then the
 *                                          fixture is ONE row both schools
 *                                          read, and `opponent` is stamped from
 *                                          the away school's name by a trigger
 *                                          rather than typed.
 *
 * Supplying both is refused rather than reconciled. They are two answers to
 * one question and picking a winner here would mean the API quietly deciding
 * which school a fixture is against.
 *
 * EVERY AUTHORIZATION ANSWER COMES FROM THE POLICY. This validates vocabulary
 * and shape; whether this person may arrange a fixture for that school and
 * team is decided by match_insert in db/09, and an empty result is the
 * refusal. Notably the away school is NOT checked for permission — arranging a
 * fixture against Westville does not require anything at Westville, exactly as
 * putting "Michaelhouse" in a text box never did. What the away school gets is
 * the ability to READ it, which is the point.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { CAPTURE_PROFILE } from "@scrbrd/scoring";
/** @import { RouteDeps, ApiRequest, ApiResponse, Handler } from "../api-types.mjs" */
// A caught error is `any` to the checker (CaughtError in api-types.mjs):
// pg's carry a SQLSTATE `code`, this module's own carry an HTTP `status`.

const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });

const STATUS = ["scheduled", "live", "complete", "abandoned"];
// A fixture is arranged in one of STATUS; a change may also postpone it
// (db/133; Kameel, 4 Nov 2026). Which moves are allowed — into postponed only
// from scheduled before a ball, out of it only back on with a new date or
// called off — is the database's rule (match_fixture_rules()), answered as
// status_transition below in its own words.
const AMEND_STATUS = [...STATUS, "postponed"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// What a coach may ask the pad to declare (db/170): Pro mode, the full
// profile (db/07's vocabulary, from the scoring package so the two never part).
const PRO_MODE = CAPTURE_PROFILE.FULL;

/**
 * A refusal as the route answers it: 23514 is one of the fixture's own rules
 * — a sport the school has not been granted, an over count on a hockey match,
 * a side playing itself, a side that has not entered the competition, a
 * played fixture whose opponent somebody tried to change. Every one of those
 * messages names the thing that is wrong, so they are passed through rather
 * than flattened. Exported for the fixture planner's publish
 * (planner-api.mjs), which reports each fixture's refusal in these words.
 * @param {any} e  a caught error
 * @returns {{ status: number, body: { error: string, detail?: string } }}
 */
export function fixtureRefusal(e) {
  // SCRBRD-114 phase 3b (db/71): a cup tie is not marked complete while its
  // super over, or the organiser's award, has not settled who goes through.
  if (e.code === "23514" && e.constraint === "match_super_over_pending") {
    return { status: 422, body: { error: "super_over_pending", detail: e.message } };
  }
  // db/132 (Kameel, 4 Nov 2026): a finished match may only be called off. It
  // is never put back to live or scheduled; a correction is an amendment.
  if (e.code === "23514" && e.constraint === "match_finished_stays_finished") {
    return { status: 422, body: { error: "match_finished", detail: e.message } };
  }
  // db/133: a move the status may not make (postponing a match that was
  // scored, back on without a new date, a postponed match marked live), said
  // in full by the database.
  if (e.code === "23514" && e.constraint === "match_status_transition") {
    return { status: 422, body: { error: "status_transition", detail: e.message } };
  }
  // db/219: the side, opponent, format or overs once the pad has begun, or on
  // a fixture that is over or called off.
  if (e.code === "23514" && e.constraint === "match_put_right_before_play") {
    return { status: 422, body: { error: "put_right_before_play", detail: e.message } };
  }
  // db/230: a ground the school has retired takes nothing new.
  if (e.code === "23514" && e.constraint === "ground_retired") return { status: 422, body: { error: "ground_retired", detail: e.message } };
  if (e.code === "23514") return { status: 422, body: { error: "invalid_fixture", detail: e.message } };
  // db/133 (decision 1): two fixtures on one ground at overlapping times. The
  // words name the clash — "U15A v Kearsney College is on No.1 Ground
  // 10:00-13:00 on Sat 8 Nov" — or, for another school's booking, say only
  // that the ground is taken then. No override for the pilot.
  if (e.code === "23P01" && e.constraint === "match_ground_clash") {
    return { status: 409, body: { error: "ground_clash", detail: e.message } };
  }
  if (e.code === "23503") return { status: 404, body: { error: "no_such_school_ground_or_sport", detail: e.message } };
  const status = e.code === "42501" ? 403 : (e.status || 500);
  return { status, body: { error: e.code === "42501" ? "not_permitted" : (e.message || "error") } };
}

/** The away side, validated into the one shape the database takes. */
const awaySide = (/** @type {any} */ b) => {   // the request body, unvalidated
  const named = b.awaySchoolId != null && String(b.awaySchoolId) !== "";
  const typed = b.opponent != null && String(b.opponent).trim() !== "";
  if (named && typed) throw err("name_the_away_side_once");
  if (named) {
    if (!b.awayTeamCode || !String(b.awayTeamCode).trim()) throw err("away_team_required");
    // opponent is stamped by the trigger; a placeholder is sent only because
    // the column is NOT NULL and the trigger runs after the value arrives.
    return { school: b.awaySchoolId, team: String(b.awayTeamCode).trim(), label: "pending" };
  }
  if (!typed) throw err("opponent_required");
  return { school: null, team: null, label: String(b.opponent).trim().slice(0, 120) };
};

/**
 * The competition a fixture is played under (SCRBRD-114): a uuid, or null
 * for a friendly; undefined when the request does not say. Whether its
 * sides entered it is db/61's trigger (match_competition_entered()), whose
 * words come back as invalid_fixture.
 * @param {unknown} v
 * @returns {string | null | undefined}
 */
const competitionOf = (v) => {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (typeof v !== "string" || !UUID.test(v)) throw err("competition_invalid");
  return v;
};

/**
 * A new fixture's body, checked: every refusal the route makes before the
 * database, thrown as an Error whose message is the reason and whose
 * `status` is 400. Returns the insert's parameters in order.
 * @param {any} b  the request body, unvalidated
 * @returns {unknown[]}
 */
export function fixtureInsertParams(b) {
  if (!b.schoolId) throw err("school_required");
  if (!b.teamCode || !String(b.teamCode).trim()) throw err("team_required");
  if (!b.startsAt) throw err("starts_at_required");
  const when = new Date(b.startsAt);
  if (Number.isNaN(when.getTime())) throw err("starts_at_invalid");
  const sport = b.sport == null || b.sport === "" ? "cricket" : String(b.sport);
  const status = b.status ?? "scheduled";
  if (!STATUS.includes(status)) throw err("status_invalid");

  // Cricket's two columns, and the database's constraints behind them. The
  // shape is checked here so a sportsmaster is told which field is wrong
  // rather than reading a constraint name.
  const cricket = sport === "cricket";
  const format = b.format == null || b.format === "" ? (cricket ? "T20" : null) : String(b.format);
  if (cricket && !format) throw err("format_required_for_cricket");
  let overs = null;
  if (b.overs != null && b.overs !== "") {
    if (!cricket) throw err("overs_are_a_cricket_unit");
    overs = Number(b.overs);
    if (!Number.isInteger(overs) || overs < 1 || overs > 120) throw err("overs_invalid");
  } else if (cricket) {
    overs = 20;
  }

  const away = awaySide(b);
  const competition = competitionOf(b.competitionId);
  return [b.schoolId, b.teamCode, away.school, away.team, away.label,
          b.groundId ?? null, when.toISOString(), sport, format, overs, status, competition ?? null];
}

/**
 * THE ONE WAY A FIXTURE IS MADE: the insert, under the caller's own identity,
 * on a client already inside runAsPrincipal() — match_insert (db/09) decides
 * who, db/61's trigger whether its sides entered the competition. The route
 * below calls it; so does publishing a fixture plan (planner-api.mjs), inside
 * the transaction that records which plan fixture the match was made for.
 * No row is a refusal (not_permitted, 403).
 * @param {import("../api-types.mjs").Db} client
 * @param {unknown[]} params  fixtureInsertParams()'s
 */
export async function insertFixture(client, params) {
  const { rows } = await client.query(
    `insert into match (school_id, team_code, away_school_id, away_team_code,
                        opponent, ground_id, starts_at, sport, format, overs, status, competition_id)
     values ($1, btrim($2), $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     returning id, school_id, team_code, away_school_id, away_team_code,
               opponent, starts_at, sport, format, overs, status, competition_id`, params);
  if (!rows.length) throw err("not_permitted", 403);
  const m = rows[0];
  return { id: m.id, school: m.school_id, team: m.team_code,
           awaySchool: m.away_school_id, awayTeam: m.away_team_code,
           opponent: m.opponent, startsAt: m.starts_at, sport: m.sport,
           format: m.format, overs: m.overs, status: m.status,
           // The competition it is played under, or null: a friendly (SCRBRD-114).
           competitionId: m.competition_id ?? null,
           // Said back explicitly, because it is the thing a sportsmaster
           // arranging a derby wants to know: is the other school going
           // to see this, or am I keeping my own copy?
           sharedWithOpponent: m.away_school_id != null };
}

/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function fixtureRoutes({ pool, secret }) {
  /** @param {(req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) {
      const r = fixtureRefusal(e);
      res.status(r.status).json(r.body);
    }
  };

  return {
    // POST /api/fixtures { schoolId, teamCode, startsAt, sport?, groundId?,
    //                      format?, overs?, opponent? | awaySchoolId+awayTeamCode,
    //                      competitionId? }
    create: handle(async (req) => {
      const params = fixtureInsertParams(req.body || {});
      return runAsPrincipal(pool, secret, req.headers?.authorization, (client) => insertFixture(client, params));
    }),

    // POST /api/fixtures/:id { startsAt?, groundId?, status?, competitionId?,
    //                          teamCode?, opponent? | awaySchoolId+awayTeamCode,
    //                          format?, overs? }
    //   → { …, squadCleared }: how many boys came off the sheet with their side
    //
    // Rescheduling, postponing, putting back on and calling a match off.
    // Postponed is { status: "postponed" }; back on is { status: "scheduled",
    // startsAt } (a new date alone on a postponed fixture puts it back on
    // too, db/133). And putting right what was typed wrong, until the pad
    // begins (db/219): the side, the opponent, the format, the overs. The
    // sport stays; another sport is another fixture. Everybody who would come
    // is told of each by the database.
    amend: handle(async (req) => {
      const b = req.body || {};
      const when = b.startsAt == null ? null : new Date(b.startsAt);
      if (when && Number.isNaN(when.getTime())) throw err("starts_at_invalid");
      if (b.status != null && !AMEND_STATUS.includes(b.status)) throw err("status_invalid");
      // The competition it is played under (SCRBRD-114): a correction before
      // the first ball; db/61 refuses it once the match is scored.
      const competition = competitionOf(b.competitionId);
      const team = b.teamCode == null ? null : String(b.teamCode).trim();
      if (team === "") throw err("team_required");
      const away = b.opponent == null && b.awaySchoolId == null ? null : awaySide(b);
      if (away?.school && !UUID.test(String(away.school))) throw err("no_such_school_ground_or_sport", 404);
      const format = b.format == null ? null : String(b.format).trim();
      if (format === "") throw err("format_required_for_cricket");
      const overs = b.overs == null || b.overs === "" ? null : Number(b.overs);
      if (overs !== null && (!Number.isInteger(overs) || overs < 1 || overs > 120)) throw err("overs_invalid");
      if (when === null && b.groundId === undefined && b.status == null && competition === undefined
          && team === null && away === null && format === null && overs === null) throw err("nothing_to_change");

      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        // Counted as the caller reads the sheet, for what the screen says after.
        const picked = async () => Number((await client.query(
          `select count(*) as n from match_squad where match_id = $1 and not withdrawn`, [req.params.id])).rows[0].n);
        const before = team === null && away === null ? 0 : await picked();
        const { rows } = await client.query(
          `update match
              set starts_at = coalesce($2::timestamptz, starts_at),
                  ground_id = case when $3::boolean then $4::uuid else ground_id end,
                  status    = coalesce($5, status),
                  competition_id = case when $6::boolean then $7::uuid else competition_id end,
                  team_code = coalesce($8, team_code),
                  away_school_id = case when $9::boolean then $10::uuid else away_school_id end,
                  away_team_code = case when $9::boolean then $11 else away_team_code end,
                  opponent = case when $9::boolean then $12 else opponent end,
                  format = coalesce($13, format),
                  overs = coalesce($14::smallint, overs)
            where id = $1
           returning id, starts_at, ground_id, status, competition_id, team_code, away_school_id, away_team_code, opponent, format, overs`,
          [req.params.id, when ? when.toISOString() : null,
           b.groundId !== undefined, b.groundId ?? null, b.status ?? null,
           competition !== undefined, competition ?? null,
           team, away !== null, away?.school ?? null, away?.team ?? null, away?.label ?? null, format, overs]);
        // No row is either "no such fixture" or "not yours to move", and the
        // API must not distinguish them: telling somebody a fixture exists at a
        // school they have no assignment at is the disclosure.
        if (!rows.length) throw err("not_permitted", 403);
        const f = rows[0];
        return { id: f.id, startsAt: f.starts_at, ground: f.ground_id, status: f.status, competitionId: f.competition_id ?? null,
                 team: f.team_code, awaySchool: f.away_school_id, awayTeam: f.away_team_code, opponent: f.opponent,
                 format: f.format, overs: f.overs,
                 squadCleared: team === null && away === null ? 0 : before - await picked() };
      });
    }),

    // GET /api/fixtures/:id/on-the-day
    //   → { may, why: league | not_today | umpires | finished | null, backOn, ring: [{ name, role }] }
    //   For whoever may call off a friendly on the day (db/225: fixture.cancel at
    //   its host side, the coach). Anybody else, and an unknown fixture: 404.
    onTheDay: handle(async (req) => {
      if (!UUID.test(String(req.params.id ?? ""))) throw err("not_found", 404);
      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const r = (await client.query(`select * from fixture_day_state($1)`, [req.params.id])).rows[0];
        if (!r) throw err("not_found", 404);
        return { may: r.may, why: r.why ?? null, backOn: r.back_on, ring: r.ring };
      });
    }),

    // POST /api/fixtures/:id/on-the-day { act: "postponed" | "abandoned" | "scheduled" } → { id, state: done | already }
    //   refusals: not_permitted (403); league, not_today, umpires, finished,
    //   office_decided, back_on_needs_date (409); the fixture's own, as amend's.
    decideOnTheDay: handle(async (req) => {
      const act = req.body?.act;
      if (!["postponed", "abandoned", "scheduled"].includes(act)) throw err("act_invalid");
      if (!UUID.test(String(req.params.id ?? ""))) throw err("not_permitted", 403);
      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const code = (await client.query(`select fixture_day_decide($1, $2) as code`, [req.params.id, act])).rows[0].code;
        if (code !== "done" && code !== "already") throw err(code, code === "not_permitted" ? 403 : 409);
        return { id: req.params.id, state: code };
      });
    }),

    // POST /api/fixtures/:id/capture-profile { captureProfile: "full" | null }
    //   (anything else, or a body that is not an object: 400)
    //   → { id, captureProfile, state: set | unchanged }
    //
    // Pro mode (db/170; the redesign's question 1): the fixture's coach, or
    // the office, asks before the toss for the pad to record the shot and
    // the field on every ball. The pad declares it on the first
    // innings_start. match_capture_request() decides who (team.select or
    // fixture.update at the home side) and when (not once the log has
    // begun); this checks the word and passes its answer on.
    //   refusals: capture_profile_unknown (400), not_permitted (403),
    //             scoring_started (409)
    captureProfile: handle(async (req) => {
      const b = req.body;
      // A body that is not an object (a bare number or string) is a 400, never
      // a TypeError's 500 (review N4).
      if (b == null || typeof b !== "object" || Array.isArray(b) || !("captureProfile" in b)) throw err("capture_profile_required");
      const profile = b.captureProfile ?? null;
      // Pro mode or nothing: the coach's control is two-state (review N3).
      // The column takes the log's whole vocabulary; the route asks only full.
      if (profile !== null && profile !== PRO_MODE) throw err("capture_profile_unknown");
      if (!UUID.test(String(req.params.id ?? ""))) throw err("not_permitted", 403);
      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const r = (await client.query(`select * from match_capture_request($1, $2)`, [req.params.id, profile])).rows[0];
        if (!r?.ok) {
          const why = r?.reason ?? "not_permitted";
          throw err(why, why === "not_permitted" ? 403 : why === "scoring_started" ? 409 : 400);
        }
        return { id: req.params.id, captureProfile: profile, state: r.reason };
      });
    }),
  };
}
