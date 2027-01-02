/**
 * SCRBRD — match results and the league table (SCRBRD-114 phase 3a).
 *
 * The design is docs/design/SCRBRD-114_phase3_results_super_over.md §2 and §6;
 * the schema and every rule are db/69_results_and_table.sql. This layer
 * validates shape, passes each write to the SECURITY DEFINER function that
 * decides it, and puts results into words with the one rule the fold uses
 * (@scrbrd/scoring resultFromRow() and resultWords()). It holds no rule of
 * its own.
 *
 *   GET  /api/matches/:id/result                        the result, in words
 *   POST /api/matches/:id/result-decision               conceded · walkover · awarded
 *   POST /api/result-decisions/:id/withdraw             with a note
 *   GET  /api/competitions/:id/standings                the table, its results,
 *                                                       its adjustments
 *   POST /api/competitions/:id/adjustments              a points adjustment
 *   POST /api/points-adjustments/:id/withdraw           with a note
 *   POST /api/matches/:id/playing-conditions/refix-table  a played match's table figures
 *
 * OFFICIAL_RESULT S1 (db/114; docs/design/OFFICIAL_RESULT.md §4):
 *   GET  /api/matches/:id/official                      provisional · under review · official,
 *                                                       as the reader may read it, and what he may do
 *   POST /api/matches/:id/confirm                       make the result official (result.confirm, D5)
 *   POST /api/matches/:id/dispute                       { note } within the window (D7)
 *   POST /api/results/disputes/:id/clear                { note } the organiser; a friendly's other hand
 *   POST /api/results/confirmations/:id/withdraw        { note } the confirmer, within the window (D14)
 *   GET  /api/results/to-confirm                        the reader's results to confirm or settle
 *
 * Decided 2 Dec 2026 (Kameel; db/182): "Umpires confirm the result and publish."
 *   POST /api/matches/:id/confirm                       also the fixture's appointed umpire (confirmed_as
 *                                                       umpire): standing, not yet official
 *   POST /api/matches/:id/acknowledge                   the director of sport (the organiser for a
 *                                                       competition) acknowledges the umpire's
 *                                                       confirmation: official from now. "Query" is
 *                                                       the dispute above.
 *   48 hours after the finish, unacknowledged: `pending` to staff (the public keeps
 *   Provisional); the reminder is services/api/notify/result-ack-sweep.mjs.
 *
 * Finishing the match (db/130; Kameel, 4 Nov 2026, option A):
 *   POST /api/matches/:id/finalise                      scoring.finalise at the home side, from the
 *                                                       pad's result screen: status complete, or
 *                                                       already_complete; refusals in FINALISE_WORDS.
 *                                                       Not as the scorer (db/171): coach_confirms, 403
 *   Each write tells the public cache once committed (onChange, I36 N2's
 *   hook; polling, no hub), and db/114's trigger tells every other instance.
 *
 * Every refusal is { error: <reason>, detail? }: 403 not_permitted (which never
 * says whether the thing exists), 422 for the rest, each named by db/69.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { resultFromRow, resultWords } from "@scrbrd/scoring";
import { bracketOf } from "./bracket.mjs";
import { safeErr } from "../log-safe.mjs";
/** @import { RouteDeps, Handler, IdHandler } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const err = (/** @type {string} */ code, status = 400, /** @type {unknown} */ detail = undefined) =>
  Object.assign(new Error(code), { status, detail });

/**
 * What finishing a match says (db/130's match_finalise()), each answer in
 * the words the pad shows. The refusals travel as `detail`.
 */
export const FINALISE_WORDS = Object.freeze({
  finished: "Finished. The result now waits for confirmation.",
  already_complete: "This match is already finished.",
  not_permitted: "You may not finish this match. A scorer, coach or director of sport of the home side can.",
  not_decided: "The match is not decided yet: score it to its end before you finish it.",
  super_over_pending: "The match is tied and its conditions provide a super over: play it, or record the organiser's decision, first.",
  match_abandoned: "This match was called off, so there is no result to finish.",
  // db/132 (Kameel, 4 Nov 2026): another phone holds the pen, its lease live.
  held_elsewhere: "Another phone is scoring this match. Finish it from that phone, or once it has sent its last ball and put the pen down.",
  // db/171 (Kameel, 20 Nov 2026, DESIGN_DIRECTION Q2 (a)): scoring.finalise held
  // only as the scorer. His part ends at the last ball; the coach confirms.
  coach_confirms: "Your part is done. The home side's coach, director of sport or sports administrator confirms the result.",
});

/** The refusals of a finish that are about who is asking (403); the rest are about the match (422). */
const FINALISE_FORBIDDEN = new Set(["not_permitted", "coach_confirms"]);

/** A definer function's (ok, reason, detail) row: the row when ok, else a refusal. @param {any} r */
function answer(r) {
  if (!r) throw err("no_result", 500);
  if (r.ok) return r;
  throw err(r.reason ?? "refused", r.reason === "not_permitted" ? 403 : 422, r.detail ?? undefined);
}

/**
 * A result row (match_result() or competition_results()) as the screens read
 * it, in words, each side named by its label.
 * @param {any} row  @param {{home: string, away: string}} names  @param {boolean} [reasons]
 */
export function resultOut(row, names, reasons = true) {
  const r = resultFromRow(row);
  if (!r) return null;
  const text = resultWords(r, { reasons, nameOf: (key, side) => (side === "home" || side === "away" ? names[side]
    : key != null && String(key).trim().toLowerCase() === String(row.home_key ?? "").trim().toLowerCase() ? names.home : names.away) });
  return {
    outcome: r.outcome, marginKind: r.marginKind, margin: r.marginValue, decidedBy: r.decidedBy, winnerSide: r.winnerSide,
    playOutcome: r.playOutcome, decisionApplied: r.decisionApplied,
    decision: r.decision ? { id: row.decision?.id ?? null, kind: r.decision.kind, side: r.decision.side,
                             overridesPlay: r.decision.overridesPlay === true, ...(reasons ? { reason: r.decision.reason } : {}),
                             decidedAt: row.decision?.at ?? null } : null,
    text, resultHash: row.result_hash ?? null,
    // SCRBRD-114 phase 3b (db/71): the super overs, as describeResult() lists them.
    superOvers: r.superOvers ?? [],
  };
}

/**
 * A match_official_state() row (db/114) as the screens read it. A reader who
 * is not staff gets the public words' facts only: the state (never
 * under_review), when it was confirmed or reopened (db/114 says nothing else
 * to him).
 * @param {any} r  @param {string} id
 */
export function officialOut(r, id) {
  return {
    matchId: id, state: r.state, staff: r.staff === true,
    confirmationId: r.confirmation_id ?? null, confirmedAt: r.confirmed_at ?? null, confirmedAs: r.confirmed_as ?? null,
    headSeq: r.head_seq ?? null, windowClosesAt: r.window_closes_at ?? null,
    disputedAt: r.disputed_at ?? null, disputedAs: r.disputed_as ?? null, disputeNote: r.dispute_note ?? null,
    disputeClearedAt: r.dispute_cleared_at ?? null,
    wasOfficialAt: r.was_official_at ?? null, lapsedAt: r.lapsed_at ?? null, lapsedReason: r.lapsed_reason ?? null,
    withdrawnAt: r.withdrawn_at ?? null, withdrawnNote: r.withdrawn_note ?? null,
    blockedBy: r.blocked_by ?? null, confirmer: r.confirmer ?? null,
    confirmRefusal: r.confirm_refusal ?? null,
    // db/182: the umpire's confirmation awaiting acknowledgement, Pending, and what else the umpire is (staff only).
    umpireConfirmedAt: r.umpire_confirmed_at ?? null, acknowledgedAt: r.acknowledged_at ?? null,
    completedAt: r.completed_at ?? null, pendingSince: r.pending_since ?? null, confirmAs: r.confirm_as ?? null,
    umpireAlso: r.umpire_also ?? null,
    may: { confirm: r.can_confirm === true, dispute: r.can_dispute === true, clear: r.can_clear === true,
           withdraw: r.can_withdraw === true, acknowledge: r.can_acknowledge === true },
  };
}

/**
 * GET /api/matches/:id/result's answer, on a connection already the caller's
 * (runAsPrincipal): the match's result in words and each innings' total by
 * side. A match the caller may not read is 403 not_permitted. One function
 * for that route and for the cards' batch read (match-cards.mjs), so a card
 * and the Match Centre can never say two results.
 * @param {{ query: Function }} client  @param {string} id
 */
export async function resultBody(client, id) {
  const { rows: m } = await client.query(
    `select m.id, m.status, m.team_code, m.opponent, m.competition_id,
            coalesce(fixture_side_label(m.school_id, m.team_code), m.team_code, 'Home') as home_label,
            coalesce(fixture_side_label(m.away_school_id, m.away_team_code), m.opponent) as away_label
       from match m where m.id = $1`, [id]);
  if (!m.length) throw err("not_permitted", 403);
  const { rows } = await client.query(`select * from match_result($1)`, [id]);
  const { rows: d } = await client.query(`select match_result_decider($1) as may`, [id]);
  const names = { home: m[0].home_label, away: m[0].away_label };
  const row = rows[0] ? { ...rows[0], home_key: m[0].team_code ?? "Home" } : null;
  return { matchId: id, status: m[0].status, competitionId: m[0].competition_id ?? null, home: names.home, away: names.away,
           result: row ? resultOut(row, names) : null,
           innings: (row?.innings ?? []).map((/** @type {any} */ i) => ({ innings: i.innings, side: i.side, runs: i.runs, wickets: i.wickets,
             balls: i.balls, overs: i.overs, endReason: i.end_reason, complete: i.complete,
             superOver: i.super_over ?? null })),
           canDecide: d[0]?.may === true };
}

/** @param {RouteDeps & {onChange?: (note: {k: string, id?: string}) => void}} deps @returns {Record<string, Handler | IdHandler>} */
export function resultsRoutes({ pool, secret, onChange }) {
  /** @param {(req: any) => Promise<unknown>} fn @returns {IdHandler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) {
      if (e.code === "42501") return res.status(403).json({ error: "not_permitted" });
      // A CHECK refused it: the code, never the database's own words.
      if (e.code === "23514") return res.status(422).json({ error: "value_invalid" });
      if (e.code === "22P02") return res.status(400).json({ error: "malformed" });
      const status = e.status || 500;
      // A server error says nothing of itself to the caller: no message, no detail.
      if (status >= 500) { console.error("results →", safeErr(e)); return res.status(status).json({ error: "error" }); }
      res.status(status).json({ error: e.message || "error", ...(e.detail !== undefined ? { detail: e.detail } : {}) });
    }
  };
  /** @param {any} req */
  const as = (req) => req.headers?.authorization;
  /** @param {any} req */
  const idOf = (req) => { const id = String(req.params?.id ?? ""); if (!UUID.test(id)) throw err("not_found", 404); return id; };
  /** Committed: the fixture's public entry and the tables drop now (db/114). @param {string | null | undefined} match */
  const changed = (match) => {
    if (!match) return;
    onChange?.({ k: "match", id: String(match).toLowerCase() });
    onChange?.({ k: "competition" });
  };
  /** The match a confirmation row names, as the doors leave it (owner-free: the plain column). @param {any} client @param {string} id */
  const matchOfConfirmation = async (client, id) =>
    (await client.query(`select match_id from match_result_confirmation where id = $1`, [id])).rows[0]?.match_id ?? null;

  return {
    // GET /api/matches/:id/result
    //   → { matchId, status, home, away, result: { outcome, marginKind, margin, decidedBy, winnerSide,
    //       playOutcome, decisionApplied, decision, text, resultHash, superOvers }, innings, canDecide }
    //   For a reader of the fixture: match_result() runs as its caller.
    result: handle(async (req) => {
      const id = idOf(req);
      return runAsPrincipal(pool, secret, as(req), (client) => resultBody(client, id));
    }),

    // POST /api/matches/:id/result-decision { kind, side, reason, overridesPlay? } → { ok, id }
    //   refusals: not_permitted, support_session, kind_invalid, side_invalid, reason_required,
    //             override_not_award, needs_play, already_decided
    decide: handle(async (req) => {
      const id = idOf(req);
      const b = req.body || {};
      return runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows } = await client.query(`select * from match_result_decide($1, $2, $3, $4, $5)`,
          [id, b.kind ?? null, b.side ?? null, b.reason ?? null, b.overridesPlay === true]);
        const r = answer(rows[0]);
        return { ok: true, id: r.decision_id };
      });
    }),

    // POST /api/result-decisions/:id/withdraw { note } → { ok }
    //   refusals: not_permitted, support_session, note_required, already_withdrawn
    withdrawDecision: handle(async (req) => {
      const id = idOf(req);
      return runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows } = await client.query(`select * from match_result_decision_withdraw($1, $2)`, [id, req.body?.note ?? null]);
        answer(rows[0]);
        return { ok: true };
      });
    }),

    // ── SCRBRD-114 phase 3c (db/72): knockout progression ──
    // GET /api/competitions/:id/progression
    //   → { competitionId, canClear, sides: [{ matchId, side, fromMatchId, fixtureKey, take,
    //       resolvedSchoolId, resolvedTeamCode, resolvedAt, conflict: { at, note, awaitingWinner, played } | null }] }
    //   Where each knockout side came from, and the standing flags: the
    //   bracket's and the organiser's inbox. As the reader may see the rows
    //   (competition.read at the organiser, or reach of the competition).
    progression: handle(async (req) => {
      const id = idOf(req);
      return runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows } = await client.query(
          `select p.match_id, p.side, p.from_match_id, p.fixture_key, p.take, p.resolved_school_id, p.resolved_team_code,
                  p.resolved_at, c.conflict_at, c.conflict_note, c.awaiting_winner, c.played
             from match_progression p
             left join progression_conflict c on c.match_id = p.match_id and c.side = p.side
            where p.competition_id = $1
            order by p.match_id, p.side`, [id]);
        const { rows: m } = await client.query(
          `select app_can('competition.manage', competition_organiser($1), '*'::text,
                          '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid) as may`, [id]);
        return { competitionId: id, canClear: m[0]?.may === true,
                 sides: rows.map((r) => ({ matchId: r.match_id, side: r.side, fromMatchId: r.from_match_id, fixtureKey: r.fixture_key ?? null,
                   take: r.take, resolvedSchoolId: r.resolved_school_id ?? null, resolvedTeamCode: r.resolved_team_code ?? null,
                   resolvedAt: r.resolved_at ?? null,
                   conflict: r.conflict_at ? { at: r.conflict_at, note: r.conflict_note, awaitingWinner: r.awaiting_winner === true,
                                               played: r.played === true } : null })) };
      });
    }),

    // POST /api/matches/:id/progression/clear { side, note } → { ok }
    //   The organiser clears a flag with a note (progression_clear(), db/72).
    //   refusals: not_permitted, support_session, note_required, no_conflict
    clearProgression: handle(async (req) => {
      const id = idOf(req);
      const b = req.body || {};
      return runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows } = await client.query(`select * from progression_clear($1, $2, $3)`, [id, b.side ?? null, b.note ?? null]);
        answer(rows[0]);
        return { ok: true };
      });
    }),
    // ── end SCRBRD-114 phase 3c ──

    // ── SCRBRD-060: a knockout competition's bracket ──
    // GET /api/competitions/:id/bracket
    //   → { competitionId, name, compType, drawn, planVersion, publishedAt,
    //       rounds: [{ round, ties: [{ key, match, matchId, startsAt, plannedAt, status,
    //                 home: { known, label, from }, away: { … }, result: { text, outcome, how } | null,
    //                 through, flags: [{ side, note, awaitingWinner, played }] }] }],
    //       byes: [{ round, label }], champion, fixturesOutsideDraw }
    //   Built by bracket.mjs from the latest published knockout plan (db/67),
    //   the fixtures it made, their results (competition_results(), db/69, the
    //   league table's own read) and db/72's flags. For whoever can reach the
    //   competition (competition_visible(), as the table): a draft plan is never
    //   read here, even by its organiser. A decision's reason is not carried;
    //   the result's words are. Team names only; no boy is named.
    bracket: handle(async (req) => {
      const id = idOf(req);
      return runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows: c } = await client.query(`select id, name, comp_type from competition where id = $1`, [id]);
        if (!c.length) throw err("not_permitted", 403);
        const { rows: p } = await client.query(
          `select id, version, published_at, entrants, plan from fixture_plan
            where competition_id = $1 and state = 'published' and format = 'knockout'
            order by version desc limit 1`, [id]);
        const { rows: items } = await client.query(
          `select fixture_key, match_id from fixture_plan_item where competition_id = $1`, [id]);
        const { rows: res } = await client.query(`select * from competition_results($1)`, [id]);
        const { rows: fl } = await client.query(
          `select match_id, side, conflict_note, awaiting_winner, played from progression_conflict where competition_id = $1`, [id]);
        // A side the draw entered is called by its entered name, on the card and
        // in the result's words alike; any other by the fixture's own label.
        const entered = new Map((p[0]?.entrants ?? []).map((/** @type {any} */ e) => [`${e.schoolId}:${e.teamCode}`, e.name ?? null]));
        const named = (/** @type {any} */ s, /** @type {any} */ t, /** @type {any} */ label) => (s && t && entered.get(`${s}:${t}`)) || label || null;
        const matches = new Map(res.map((r) => {
          const names = { home: named(r.home_school_id, r.home_team_code, r.home_label), away: named(r.away_school_id, r.away_team_code, r.away_label) };
          return [r.match_id, {
            startsAt: r.starts_at ?? null, status: r.status ?? null, home: names.home, away: names.away,
            result: resultOut({ ...r, home_key: r.home_team_code ?? "Home" }, names, false),
          }];
        }));
        return bracketOf({
          competition: { id, name: c[0].name, compType: c[0].comp_type },
          plan: p.length ? { id: p[0].id, version: p[0].version, publishedAt: p[0].published_at, entrants: p[0].entrants, plan: p[0].plan } : null,
          items: items.map((i) => ({ fixtureKey: i.fixture_key, matchId: i.match_id })),
          matches,
          flags: fl.map((f) => ({ matchId: f.match_id, side: f.side, note: f.conflict_note, awaitingWinner: f.awaiting_winner === true,
                                  played: f.played === true })),
        });
      });
    }),
    // ── end SCRBRD-060 ──

    // GET /api/competitions/:id/standings
    //   → { competitionId, basis, order, headToHeadListed, overRateKind, canAdjust,
    //       rows: [{ entrantId, divisionId, division, side, schoolId, teamCode, played, won, lost, tied, drawn,
    //               noResult, points, adjustmentPoints, nrr, runsFor, ballsFor, runsAgainst, ballsAgainst, rank,
    //               conditionsAdjusted }],
    //       results: [{ matchId, startsAt, status, home, away, counted, conditionsAdjusted, canDecide, ...result }],
    //       adjustments: [{ id, entrantId, side, matchId, kind, points, reason, sourceClause, setBy, setByName, setAt,
    //                       withdrawnAt, withdrawnNote }],
    //       versions: [{ id, version, title, effectiveFrom }] }   published versions, for a re-fix
    //   For whoever can reach the competition (competition_visible(), db/08).
    standings: handle(async (req) => {
      const id = idOf(req);
      return runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows: c } = await client.query(`select id, name from competition where id = $1`, [id]);
        if (!c.length) throw err("not_permitted", 403);
        const { rows: st } = await client.query(
          `select s.*, d.name as division_name, d.rank as division_rank
             from competition_standing s left join competition_division d on d.id = s.division_id
            where s.competition_id = $1
            order by d.rank nulls last, s.rank, s.display_name`, [id]);
        const { rows: res } = await client.query(
          `select r.*, match_result_decider(r.match_id) as may_decide from competition_results($1) r`, [id]);
        const { rows: adj } = await client.query(
          `select a.*, e.display_name, u.name as set_by_name
             from competition_points_adjustment a
             join competition_entrant e on e.id = a.entrant_id
             left join app_user u on u.id = a.set_by
            where a.competition_id = $1 order by a.set_at desc, a.id`, [id]);
        const { rows: m } = await client.query(
          `select competition_conditions_manager($1) as manage, competition_over_rate_kind($1, null) as over_rate`, [id]);
        const { rows: v } = await client.query(
          `select s.id, s.version, s.title, to_char(s.effective_from, 'YYYY-MM-DD') as effective_day
             from condition_set s where s.competition_id = $1 and s.status = 'published' order by s.version desc`, [id]);
        const num = (/** @type {any} */ x) => (x == null ? null : Number(x));
        return {
          competitionId: id, name: c[0].name,
          basis: st[0]?.basis ?? null, order: st[0]?.table_order ?? ["points", "wins", "nrr"],
          headToHeadListed: st[0]?.head_to_head_listed === true,
          overRateKind: m[0]?.over_rate ?? "none", canAdjust: m[0]?.manage === true,
          // OFFICIAL_RESULT (db/114): how many of the counted results are not official.
          provisionalResults: st[0]?.provisional_results ?? 0,
          rows: st.map((s) => ({
            entrantId: s.entrant_id, divisionId: s.division_id ?? null, division: s.division_name ?? null,
            side: s.display_name, schoolId: s.school_id, teamCode: s.team_code,
            played: s.played, won: s.won, lost: s.lost, tied: s.tied, drawn: s.drawn, noResult: s.no_result,
            points: num(s.points), adjustmentPoints: num(s.adjustment_points), nrr: num(s.nrr),
            runsFor: s.runs_for, ballsFor: s.balls_for, runsAgainst: s.runs_against, ballsAgainst: s.balls_against,
            rank: s.rank, conditionsAdjusted: s.conditions_adjusted,
          })),
          results: res.map((r) => ({
            matchId: r.match_id, startsAt: r.starts_at, status: r.status, home: r.home_label, away: r.away_label,
            counted: r.counted === true, conditionsAdjusted: r.conditions_adjusted === true, canDecide: r.may_decide === true,
            played: (r.innings ?? []).length > 0, documented: r.table_doc != null,
            ...resultOut({ ...r, home_key: r.home_team_code ?? "Home" }, { home: r.home_label, away: r.away_label }),
          })),
          adjustments: adj.map((a) => ({
            id: a.id, entrantId: a.entrant_id, side: a.display_name, matchId: a.match_id ?? null, kind: a.kind,
            points: Number(a.points), reason: a.reason, sourceClause: a.source_clause ?? null,
            setBy: a.set_by, setByName: a.set_by_name ?? null, setAt: a.set_at,
            withdrawnAt: a.withdrawn_at ?? null, withdrawnNote: a.withdrawn_note ?? null,
          })),
          versions: v.map((x) => ({ id: x.id, version: x.version, title: x.title, effectiveFrom: x.effective_day })),
        };
      });
    }),

    // POST /api/competitions/:id/adjustments { entrantId, matchId?, kind, points, reason, sourceClause? } → { ok, id }
    //   refusals: not_permitted, support_session, kind_invalid, points_invalid, reason_required,
    //             entrant_invalid, match_invalid, over_rate_not_points
    adjust: handle(async (req) => {
      const id = idOf(req);
      const b = req.body || {};
      if (typeof b.entrantId !== "string" || !UUID.test(b.entrantId)) throw err("entrant_invalid", 422);
      if (b.matchId != null && (typeof b.matchId !== "string" || !UUID.test(b.matchId))) throw err("match_invalid", 422);
      const points = Number(b.points);
      if (!Number.isFinite(points)) throw err("points_invalid", 422);
      return runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows } = await client.query(`select * from competition_points_adjust($1, $2, $3, $4, $5, $6, $7)`,
          [id, b.entrantId, b.matchId ?? null, b.kind ?? null, points, b.reason ?? null, b.sourceClause ?? null]);
        const r = answer(rows[0]);
        return { ok: true, id: r.adjustment_id };
      });
    }),

    // POST /api/points-adjustments/:id/withdraw { note } → { ok }
    withdrawAdjustment: handle(async (req) => {
      const id = idOf(req);
      return runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows } = await client.query(`select * from competition_points_adjustment_withdraw($1, $2)`, [id, req.body?.note ?? null]);
        answer(rows[0]);
        return { ok: true };
      });
    }),

    // ── OFFICIAL_RESULT S1 (db/114) ──
    // GET /api/matches/:id/official
    //   → { matchId, state, staff, confirmationId, confirmedAt, confirmedAs, headSeq, windowClosesAt,
    //       disputedAt, disputedAs, disputeNote, disputeClearedAt, wasOfficialAt, lapsedAt, lapsedReason,
    //       withdrawnAt, withdrawnNote, blockedBy, confirmer, confirmedBy, confirmRefusal,
    //       may: { confirm, dispute, clear, withdraw }, home, away }
    //   state: not_finished · provisional · under_review (staff only) · official.
    //   403 not_permitted for a reader of neither side nor the competition.
    official: handle(async (req) => {
      const id = idOf(req);
      return runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows } = await client.query(`select * from match_official_state($1)`, [id]);
        if (!rows.length) throw err("not_permitted", 403);
        const { rows: m } = await client.query(
          `select coalesce(fixture_side_label(m.school_id, m.team_code), m.team_code, 'Home') as home,
                  coalesce(fixture_side_label(m.away_school_id, m.away_team_code), m.opponent) as away
             from match m where m.id = $1`, [id]);
        // SCORER_MISSING §1.1, §1.4 (db/195): "Scorers' books: one book" or two, on the umpire's confirm
        // screen and the director's acknowledgement. Staff of the fixture and its umpire only; null otherwise.
        const { rows: sc } = await client.query(`select books from match_scorers($1)`, [id]);
        // OFFICIAL_RESULT D4: whom the competition's rules say confirms, as fixed for this fixture (the document
        // result_confirmer_of() decides by, passed on as it stands: null where it says nothing). Staff only (D11).
        const { rows: by } = rows[0].staff !== true ? { rows: [] } : await client.query(
          `select c.doc->'table'->>'results.confirmed_by' as confirmed_by from match_conditions c where c.match_id = $1`, [id]);
        return { ...officialOut(rows[0], id), confirmedBy: by[0]?.confirmed_by ?? null, home: m[0]?.home ?? null, away: m[0]?.away ?? null, books: sc[0]?.books ?? null };
      });
    }),

    // POST /api/matches/:id/confirm → { ok, id }
    //   refusals: not_permitted (403), support_session, not_finished, innings_unsealed, amendment_pending,
    //             ball_held, already_official, you_wrote_this_log
    confirm: handle(async (req) => {
      const id = idOf(req);
      const out = await runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows } = await client.query(`select * from match_result_confirm($1)`, [id]);
        const r = answer(rows[0]);
        return { ok: true, id: r.confirmation_id };
      });
      changed(id);
      return out;
    }),

    // POST /api/matches/:id/acknowledge → { ok, id }   (db/182: the director's acknowledgement of the umpire's confirmation)
    //   refusals: not_permitted (403), support_session, not_confirmed, already_official,
    //             cannot_acknowledge_your_own, under_review, innings_unsealed, amendment_pending, ball_held,
    //             you_wrote_this_log
    acknowledge: handle(async (req) => {
      const id = idOf(req);
      const out = await runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows } = await client.query(`select * from match_result_acknowledge($1)`, [id]);
        const r = answer(rows[0]);
        return { ok: true, id: r.confirmation_id };
      });
      changed(id);
      return out;
    }),

    // POST /api/matches/:id/finalise → { ok, state: finished | already_complete, message }
    //   db/130 (Kameel, 4 Nov 2026, option A): whoever holds scoring.finalise
    //   at the home side finishes a match the log has decided; a second call
    //   is a no-op. refusals: not_permitted (403), not_decided, super_over_pending,
    //   match_abandoned, held_elsewhere (db/132: another phone's lease is
    //   live), coach_confirms (403, db/171: scoring.finalise held only as the
    //   scorer) — each with its words (FINALISE_WORDS).
    finalise: handle(async (req) => {
      const id = idOf(req);
      const r = await runAsPrincipal(pool, secret, as(req), async (client) =>
        (await client.query(`select * from match_finalise($1)`, [id])).rows[0]);
      if (!r) throw err("no_result", 500);
      if (!r.ok) {
        throw err(r.reason ?? "refused", FINALISE_FORBIDDEN.has(r.reason) ? 403 : 422,
                  FINALISE_WORDS[/** @type {keyof typeof FINALISE_WORDS} */ (r.reason)] ?? undefined);
      }
      if (r.reason === "finished") changed(id);
      return { ok: true, state: r.reason, message: FINALISE_WORDS[/** @type {keyof typeof FINALISE_WORDS} */ (r.reason)] };
    }),

    // POST /api/matches/:id/dispute { note } → { ok, id }
    //   refusals: not_permitted (403), support_session, note_required, not_official, already_disputed,
    //             window_closed, cannot_dispute_your_own
    dispute: handle(async (req) => {
      const id = idOf(req);
      const out = await runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows } = await client.query(`select * from match_result_dispute($1, $2)`, [id, req.body?.note ?? null]);
        const r = answer(rows[0]);
        return { ok: true, id: r.confirmation_id };
      });
      changed(id);
      return out;
    }),

    // POST /api/results/disputes/:id/clear { note } → { ok }   (:id is the confirmation the dispute stands on)
    //   refusals: not_permitted (403), support_session, note_required, not_disputed, not_standing,
    //             cannot_clear_your_own
    clearDispute: handle(async (req) => {
      const id = idOf(req);
      let match = null;
      const out = await runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows } = await client.query(`select * from match_result_dispute_clear($1, $2)`, [id, req.body?.note ?? null]);
        answer(rows[0]);
        match = await matchOfConfirmation(client, id);
        return { ok: true };
      });
      changed(match);
      return out;
    }),

    // POST /api/results/confirmations/:id/withdraw { note } → { ok }
    //   refusals: not_permitted (403), support_session, note_required, not_standing, window_closed
    withdrawConfirmation: handle(async (req) => {
      const id = idOf(req);
      let match = null;
      const out = await runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows } = await client.query(`select * from match_result_confirmation_withdraw($1, $2)`, [id, req.body?.note ?? null]);
        answer(rows[0]);
        match = await matchOfConfirmation(client, id);
        return { ok: true };
      });
      changed(match);
      return out;
    }),

    // GET /api/results/to-confirm
    //   → { rows: [{ matchId, startsAt, status, home, away, competitionId, kind, blockedBy, windowClosesAt, disputedAt,
    //               pendingSince, completedAt, umpireConfirmedAt, umpireAlso }] }   pending first (db/182)
    //   kind: confirm (he may, now) · acknowledge (the umpire confirmed it; his to acknowledge or query, db/182) ·
    //         blocked (he would but for blockedBy) · review (a dispute he may settle, or his).
    //   umpireSettles: the balls held are the scorers' books, and the umpire settles them, not the reader (db/183).
    //         A held ball the reader may decide himself is one he can see.
    toConfirm: handle(async (req) =>
      runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows } = await client.query(`select r.*, r.blocked_by = 'ball_held' and check_book_umpired(r.match_id)
                 and not check_book_decider(r.match_id, 'check')
                 and not exists (select 1 from ball_event_quarantine q where q.match_id = r.match_id and q.resolved_at is null) as umpire_settles
            from results_to_confirm() r`);
        return { rows: rows.map((r) => ({
          matchId: r.match_id, startsAt: r.starts_at, status: r.status, home: r.home_label, away: r.away_label,
          competitionId: r.competition_id ?? null, kind: r.kind, blockedBy: r.blocked_by ?? null,
          windowClosesAt: r.window_closes_at ?? null, disputedAt: r.disputed_at ?? null,
          pendingSince: r.pending_since ?? null, completedAt: r.completed_at ?? null,
          umpireConfirmedAt: r.umpire_confirmed_at ?? null, umpireAlso: r.umpire_also ?? null,
          umpireSettles: r.umpire_settles === true })) };
      })),
    // ── end OFFICIAL_RESULT S1 ──

    // POST /api/matches/:id/playing-conditions/refix-table { setId, reason } → { ok }
    //   refusals: not_permitted, support_session, reason_required, no_document, set_invalid
    refixTable: handle(async (req) => {
      const id = idOf(req);
      const b = req.body || {};
      if (typeof b.setId !== "string" || !UUID.test(b.setId)) throw err("set_invalid", 422);
      return runAsPrincipal(pool, secret, as(req), async (client) => {
        const { rows } = await client.query(`select * from match_conditions_refix_table($1, $2, $3)`, [id, b.setId, b.reason ?? null]);
        answer(rows[0]);
        return { ok: true };
      });
    }),
  };
}
