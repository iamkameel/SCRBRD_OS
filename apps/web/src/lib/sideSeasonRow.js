/**
 * One row of the `side_season` read, in the shape its panel reads. On its own,
 * apart from lib/sideSeason.js, because lib/live.js adapts every read and is in
 * the app's first download: that module's figures and words come with the panel
 * (tools/check-bundle.mjs, the entry ceiling).
 */
const num = (v) => (v == null || v === "" ? null : (Number.isFinite(Number(v)) ? Number(v) : null));

/**
 * One row of the read, in the shape the panel reads.
 * @param {Record<string, any>} r  a `side_season` row
 */
export function asSideSeason(r) {
  return {
    matchId: r.match_id, startsAt: r.starts_at ?? null, season: r.season ?? null, currentSeason: r.current_season === true,
    side: r.side ?? null, opponent: r.opponent ?? null, scheduledOvers: num(r.scheduled_overs),
    forInnings: num(r.for_innings), againstInnings: num(r.against_innings),
    forRuns: num(r.for_runs), forWickets: num(r.for_wickets), forBalls: num(r.for_balls), forOvers: num(r.for_overs), forRevised: r.for_revised === true,
    againstRuns: num(r.against_runs), againstWickets: num(r.against_wickets), againstBalls: num(r.against_balls), againstOvers: num(r.against_overs), againstRevised: r.against_revised === true,
    result: r.result ?? null, marginKind: r.margin_kind ?? null, margin: num(r.margin),
    live: true,
  };
}
