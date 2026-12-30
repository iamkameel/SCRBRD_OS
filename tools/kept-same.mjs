/**
 * Careers kept (db/255) against what they were kept from, on a walk's own log:
 * the figures the career screens read, and the player_* views that fold every
 * ball, for the players named. Asked twice, before the match is kept again
 * (worked out on the spot) and after. db/99 §234 asks it of every kind of
 * reader; a walk asks it of the log it scored.
 *
 * @param {(text: string, params?: any[]) => Promise<any[]>} q  a query as the owner
 * @param {string[]} players
 * @returns {Promise<string[]>} each difference in words; none is the pass
 */
export async function keptDiffers(q, players) {
  const PAIRS = [
    ["innings batted", `select player_id, match_id, innings, ended_at, runs, balls_faced, coalesce("out", false) from player_innings`,
     `select player_id, match_id, innings, ended_at, runs, balls_faced, "out" from kept_innings where bat`],
    ["innings bowled", `select player_id, match_id, innings, wickets, runs_conceded from bowler_innings_figures`,
     `select player_id, match_id, innings, wickets, runs_conceded from kept_innings where bowled`],
    ["batting", `select player_id, matches, runs, balls_faced, fours, sixes from player_batting_career`,
     `select player_id, bat_matches, runs, balls_faced, fours, sixes from kept_career where bat_matches > 0`],
    ["bowling", `select player_id, matches, runs_conceded, legal_balls, wides, no_balls, wickets from player_bowling_career`,
     `select player_id, bowl_matches, runs_conceded, balls_bowled, wides, no_balls, wickets from kept_career where bowl_matches > 0`],
    ["dismissals", `select player_id, dismissals from player_dismissals`, `select player_id, dismissals from kept_career where dismissals > 0`],
    ["ways out", `select player_id, 'batting', dismissal, dismissals from player_dismissal_breakdown union all select player_id, 'bowling', dismissal, wickets from player_wicket_breakdown`,
     `select player_id, side, dismissal, count from kept_dismissal`],
    ["fielding", `select player_id, season, catches, run_outs, keeping_catches, stumpings, innings_kept from player_fielding_by_season`,
     `select player_id, season, catches, run_outs, keeping_catches, stumpings, innings_kept from kept_career_season where catches + run_outs + keeping_catches + stumpings + innings_kept > 0`],
  ];
  const out = [];
  for (const when of ["worked out", "kept"]) {
    if (when === "kept") await q("select career_keep(1000)");
    for (const [what, was, now] of PAIRS) {
      // The fielding view has a row of noughts for a stumping credited by name alone: no figure, so not asked.
      const a = `(select * from (${was}) x(player_id) where player_id = any($1)${what === "fielding" ? " and catches + run_outs + keeping_catches + stumpings + innings_kept > 0" : ""})`;
      const b = `(select * from (${now}) y(player_id) where player_id = any($1))`;
      for (const r of await q(`(select 'lost' as way, l::text as line from (${a} except all ${b}) l limit 2) union all (select 'gained', g::text from (${b} except all ${a}) g limit 2)`, [players])) {
        out.push(`${when}, ${what}: ${r.way} ${r.line}`);
      }
    }
  }
  return out;
}
