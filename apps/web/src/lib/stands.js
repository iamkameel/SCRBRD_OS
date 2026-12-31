/**
 * AN INNINGS' STANDS, FALL OF WICKETS AND BOWLING, READY TO DRAW (Kameel, 28 Dec 2026).
 *
 * Everything here is the fold's (packages/scoring replay.mjs): `partnerships`
 * with each batter's share, `curPartner` while a pair is in, `fow`, `extras`.
 * Nothing is counted from the balls a second time, and what a paper scorebook
 * did not record stays unknown, never nought.
 *
 * Two sums always hold, and test/stands.test.mjs holds them:
 *   a stand's two shares + its extras = the stand;
 *   the stands + the runs outside any (penalty runs) = the total.
 */

/** "1st", "2nd", "11th". @param {number} n */
export const nthOf = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

/**
 * @typedef {{ name: string, runs: number }} Share
 * @typedef {{ key: string, wicket: number, runs: number, balls: number, one: Share, two: Share, extras: number,
 *   open: boolean, unbroken: boolean, retired: string | null }} StandRow
 */

/**
 * The stands in the order they were made. On each, `one` is whichever of the
 * pair came in first, so a boy keeps his side of the card for as long as he is
 * the senior man in. A stand nobody ended is `unbroken`; it is `open` while
 * the innings goes on.
 * @param {any} inn  @returns {StandRow[]}
 */
export function standsOf(inn) {
  const bats = inn?.batsmen ?? [];
  const list = [...(inn?.partnerships ?? [])];
  const cp = inn?.curPartner;
  if (cp?.bat1 && cp.bat2 && (cp.runs > 0 || cp.balls > 0)) {
    const at = (/** @type {string} */ id) => bats.findIndex((/** @type {any} */ b) => b.id === id);
    list.push({ runs: cp.runs, balls: cp.balls, wicket: (inn.wickets ?? 0) + 1, at1: at(cp.bat1), at2: at(cp.bat2),
      runs1: cp.shares?.[cp.bat1] ?? 0, runs2: cp.shares?.[cp.bat2] ?? 0, unbroken: true });
  }
  return list.map((p, i) => {
    const share = (/** @type {1 | 2} */ k) => ({ at: p[`at${k}`], name: bats[p[`at${k}`]]?.name ?? p[`bat${k}`] ?? "Batter", runs: p[`runs${k}`] ?? 0 });
    const [one, two] = [share(1), share(2)].sort((a, b) => (a.at < 0 ? 99 : a.at) - (b.at < 0 ? 99 : b.at)).map(({ name, runs }) => ({ name, runs }));
    return { key: `${i}`, wicket: p.wicket, runs: p.runs, balls: p.balls, one, two, extras: p.runs - one.runs - two.runs,
      open: !!p.unbroken && !inn.complete, unbroken: !!p.unbroken, retired: p.retired != null ? bats[p.retired]?.name ?? null : null };
  });
}

/** What the stands do not hold: penalty runs given before the first ball, after the last, or between two pairs. @param {any} inn */
export const outsideStands = (inn) => (inn?.runs ?? 0) - standsOf(inn).reduce((n, r) => n + r.runs, 0);

/**
 * A place for each wicket the side has to lose (ten, fewer for a short side,
 * two in a super over), and what stood on the board at each that fell. A place
 * nobody filled is null. A score or an over the scorebook left out is null too.
 * @param {any} inn  @returns {({ n: number, runs: number | null, overs: string | null, who: string } | null)[]}
 */
export function fallOf(inn) {
  const fell = (inn?.fow ?? []).map((/** @type {any} */ f, /** @type {number} */ i) => ({
    n: f.wickets ?? i + 1, runs: f.runs ?? null, overs: f.overs ?? null, who: f.batsman && f.batsman !== "?" ? f.batsman : "Batter" }));
  const places = Math.max(inn?.superOver != null ? 2 : Math.min(10, Math.max(1, (inn?.sideSize ?? 11) - 1)), ...fell.map((/** @type {any} */ f) => f.n));
  return Array.from({ length: places }, (_, i) => fell.find((/** @type {any} */ f) => f.n === i + 1) ?? null);
}

/**
 * A boy's highest scores, for his own page: at most five, runs first, not out
 * before out on the same score, the later match before the earlier. The
 * innings he is playing now is always there: in its place among the five, or
 * under them until it has earned one.
 * @template {{ matchId: string, innings: number, runs: number, out: boolean, startsAt?: string | null }} R
 * @param {R[]} rows  innings_by_season's, one boy's
 * @param {Set<string>} live  the matches being played now
 * @returns {{ five: (R & { now: boolean })[], under: (R & { now: boolean }) | null }}
 */
export function topScores(rows, live) {
  const all = (rows ?? []).map((r) => ({ ...r, now: live.has(r.matchId) && !r.out }))
    .sort((a, b) => b.runs - a.runs || Number(a.out) - Number(b.out) || String(b.startsAt ?? "").localeCompare(String(a.startsAt ?? "")) || b.innings - a.innings);
  return { five: all.slice(0, 5), under: all.slice(5).find((r) => r.now) ?? null };
}
