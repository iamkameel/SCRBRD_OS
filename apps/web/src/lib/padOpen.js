/**
 * Where "Start scoring", "Resume scoring" and "Open the pad" open the pad,
 * for one fixture (App.jsx openScorer). Pure, so the rule is held by a test
 * (apps/web/test/pad-open.test.mjs) and not only by a walk.
 *
 *   fixture   a fixture from the server (`live`): its id, both sides and its
 *             overs. The pad reads its log and its toss; with neither, it
 *             asks the toss. Queued and sent, as every fixture is
 *   seeded    the demonstration's live sample, which carries a stored score:
 *             the pad is seeded from it (App.jsx, Scorer.seedLiveResume)
 *   sample    the demonstration's fixture still to be played (Kameel, 17 Dec
 *             2026: "Start scoring" opened the pad's practice setup, not the
 *             fixture). Its id, both sides and its overs, with no `live`:
 *             the pad opens on it at the toss, keeps it on this phone and
 *             sends nothing, as nothing in the demonstration is sent
 *   start     no fixture: the pad's own start screen
 *
 * NOTHING HERE DECIDES WHO MAY SCORE. canScore() and the server do.
 */

/** A competition's format in overs: "T20" → 20, "50-over" → 50; null where it does not say. @param {string | null | undefined} f */
export function oversOfFormat(f) {
  const s = String(f ?? "").trim();
  const t = /^T(\d{1,2})$/i.exec(s);
  if (t) return Number(t[1]);
  const o = /^(\d{1,2})[\s-]*overs?$/i.exec(s);
  return o ? Number(o[1]) : null;
}

/**
 * The pad's config for a fixture from the server (cfg.live: there is a server behind it).
 * @param {any} m  @param {{restored?: boolean}} [o]
 */
export function fixtureCfg(m, { restored = false } = {}) {
  return {
    matchId: m.id, team1: m.homeTeam, team2: m.awayTeam,
    teamCode: m.homeTeam, overs: m.overs ?? 20, live: true,
    // The home school, for the result screen's "Finish the match" offer (db/130).
    ...(m.schoolId ? { schoolId: m.schoolId } : {}),
    // The fixture's start dates the match for the Laws, and its format
    // says whether a no-ball gives a free hit (SCRBRD-113).
    ...(m.startsAt ? { startsAt: m.startsAt } : {}),
    ...(m.format ? { format: m.format } : {}),
    // Pro mode (db/170): the fixture's coach asked for the shot and the
    // field, so the first innings is declared full at the toss.
    ...(m.captureProfile ? { captureProfile: m.captureProfile } : {}),
    // Each side named in full ("Hilton College 1XI"), where the read gives it: the other-phone screen's title (slice 13).
    ...(m.homeLabel ? { homeLabel: m.homeLabel } : {}),
    ...(m.awayLabel ? { awayLabel: m.awayLabel } : {}),
    // ...and each side's code, for where a full name has no room (the pad's title bar on a narrow phone).
    ...(m.homeCode ? { homeCode: m.homeCode } : {}),
    ...(m.awayCode ? { awayCode: m.awayCode } : {}),
    ...(m.awayTeamCode ? { awayTeamCode: m.awayTeamCode } : {}),
    ...(restored ? { restored: true } : {}),
    // SECOND_SCORER (db/183): this pad keeps the check book, not the pen.
    ...(m.checkBook ? { checkBook: true } : {}),
  };
}

/**
 * How the pad opens for `m`.
 * @param {any} m  a fixture (lib/live.js asMatch, or a demonstration fixture), or null
 * @param {{restored?: boolean, competitionFormat?: string | null}} [o]  `competitionFormat`: a demonstration fixture's competition's format, for its overs
 * @returns {{kind: "fixture" | "sample", cfg: any} | {kind: "seeded"} | {kind: "start", matchId: string | null}}
 */
export function padOpenOf(m, { restored = false, competitionFormat = null } = {}) {
  if (m && m.live && m.id) return { kind: "fixture", cfg: fixtureCfg(m, { restored }) };
  if (m && m.id && m.status === "live" && m.scorecard?.home) return { kind: "seeded" };
  if (m && m.id && m.status === "upcoming" && m.homeTeam && m.awayTeam) {
    const overs = m.overs ?? oversOfFormat(m.format) ?? oversOfFormat(competitionFormat) ?? 20;
    return { kind: "sample", cfg: { matchId: m.id, team1: m.homeTeam, team2: m.awayTeam, teamCode: m.homeTeam, overs } };
  }
  return { kind: "start", matchId: m?.id ?? null };
}
