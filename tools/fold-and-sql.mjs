/**
 * One match's log, the fold's answers against SQL's: each innings' state, live
 * score, handover score and overs, and the result. Read by smoke-umpires-over
 * (db/218) and smoke-older-ball (db/224), which ask it of random matches.
 */
import * as S from "@scrbrd/scoring";

const COLUMNS = "seq, idempotency_key, kind, innings, client_ts, ball_type, value, striker_id, non_striker_id, bowler_id, dismissed_id, shot, contact, trajectory, seg, zone, dismissal, theta, radius, placement_source, placement_null, close_position, capture_profile, payload";
/** Every question SQL answers about this log, against the fold of the same rows. @returns {Promise<string[]>} what differs */
export async function parted(q, match, opponent, STARTS) {
  const rows = await q(`select ${COLUMNS} from ball_event where match_id = $1 order by seq`, [match]);
  const cond = (await q(`select doc->'play' as play from match_conditions where match_id = $1`, [match]))[0]?.play ?? {};
  const m = S.deriveMatch(rows.map(S.fromRow), { startsAt: STARTS, format: "T20", conditions: cond, sides: { home: "1XI", away: opponent } });
  const out = [];
  const same = (what, sql, fold) => { if (JSON.stringify(sql) !== JSON.stringify(fold)) out.push(`${what}: SQL ${JSON.stringify(sql)}, the fold ${JSON.stringify(fold)}`); };
  const bowlers = new Map();
  for (const [i, inn] of m.innings.entries()) {
    const [s] = await q(`select s.* from innings_result_state($1, $2::smallint, $3::jsonb, true) s`, [match, i, JSON.stringify(cond)]);
    same(`innings ${i} state`, [s.runs, s.wickets, s.balls, s.overs, s.target, s.complete, s.end_reason, s.sealed, s.squad_size],
      [inn.runs, inn.wickets, inn.balls, inn.overs, inn.target, inn.complete, inn.endReason, inn.sealed, inn.sideSize]);
    const [l] = await q(`select runs::int, wickets::int, legal_balls::int from match_live_score where match_id = $1 and innings = $2`, [match, i]);
    same(`innings ${i} live`, [l.runs, l.wickets, l.legal_balls], [inn.runs, inn.wickets, inn.balls]);
    const [f] = await q(`select * from innings_score_as_folded($1, $2::smallint)`, [match, i]);
    same(`innings ${i} handover`, [f.runs, f.wickets, f.legal_balls], [inn.runs, inn.wickets, inn.balls]);
    const overs = await q(`select bowler_id, over_no, legal_balls, deliveries from bowler_over where match_id = $1 and innings = $2 order by over_no, bowler_id`, [match, i]);
    const folded = inn.overLog.flatMap((o) => [...new Set(o.balls.map((b) => b.bowlerId))].sort().map((id) => {
      const his = o.balls.filter((b) => b.bowlerId === id);
      return { bowler_id: id, over_no: o.over, legal_balls: his.reduce((t, b) => t + S.placesOf(b), 0), deliveries: his.length };
    }));
    same(`innings ${i} overs`, overs, folded);
    for (const b of inn.bowlers) {
      const had = bowlers.get(b.id) ?? { balls: 0, runs: 0, wickets: 0 };
      bowlers.set(b.id, { balls: had.balls + b.balls, runs: had.runs + b.runs, wickets: had.wickets + b.wickets });
    }
  }
  const [r] = await q(`select outcome, margin_kind, margin from match_result_compute($1)`, [match]);
  same("the result", [r.outcome, r.margin_kind, r.margin], [m.result.outcome, m.result.marginKind, m.result.marginValue]);
  return Object.assign(out, { bowlers, m });
}
