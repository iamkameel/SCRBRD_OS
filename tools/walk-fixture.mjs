/**
 * How a walk names a side in Arrange a Fixture (apps/web/src/views/fixtures.jsx).
 *
 * Kameel, 8 Dec 2026: both sides are schools on SCRBRD, each picked as
 * School → Age group → Team, each select appearing once the one before is
 * chosen; the free-text opponent is gone from the dialog. A home school that
 * is the person's only one is fixed text (`fixture-home-school-fixed`), so
 * there is no select to choose it in and `school` is then only checked.
 *
 *   await pickFixtureSide(page, "home", { ageGroup: "Open", team: "1XI" });
 *   await pickFixtureSide(page, "away", { school: "Westville Boys' High", ageGroup: "U15", team: "U15A" });
 *
 * Returns true when every level took the value asked for.
 */
import pg from "pg";
import { ownerUrl } from "./db-url.mjs";

/**
 * @param {import("playwright-core").Page | import("playwright-core").Locator} scope
 * @param {"home"|"away"} which
 * @param {{school?: string, ageGroup: string, team: string}} side
 * @returns {Promise<boolean>}
 */
export async function pickFixtureSide(scope, which, { school, ageGroup, team }) {
  const tid = (/** @type {string} */ t) => scope.locator(`[data-testid="fixture-${which}-${t}"]`);
  try {
    if (school) {
      const fixed = tid("school-fixed");
      if (await fixed.count()) {
        if ((await fixed.innerText()).trim() !== school) return false;
      } else {
        // The away list is fetched: selectOption waits for the option to arrive.
        await tid("school").selectOption({ label: school }, { timeout: 8000 });
      }
    }
    await tid("age").selectOption(ageGroup, { timeout: 6000 });
    await tid("team").selectOption(team, { timeout: 6000 });
    return (await tid("team").inputValue()) === team;
  } catch {
    return false;
  }
}

/**
 * The ground is asked: nothing is chosen at first, and "Not known yet" is a choice of its own.
 * @param {import("playwright-core").Page | import("playwright-core").Locator} scope
 * @param {string} [label]
 */
export async function pickGround(scope, label = "Not known yet") {
  try { await scope.locator('[data-testid="fixture-ground"]').selectOption({ label }, { timeout: 6000 }); return true; } catch { return false; }
}

/** Today, by South Africa's day, at this time there: an instant. A walk's match is played on the day it runs, or the app says its day has passed (lib/matchDay.js). */
const saTodayAt = (/** @type {string} */ hhmm) => `${new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10)}T${hhmm}:00+02:00`;
/** With no time asked for: ten o'clock, or in the small hours soon enough for its pad to be open (30 minutes before; db/253). @param {string} [hhmm] */
export const todayAt = (hhmm) => (hhmm ? saTodayAt(hhmm) : new Date(Math.min(Date.parse(saTodayAt("10:00")), Date.now() + 20 * 60e3)).toISOString());

/**
 * A walk that runs late in the evening or just after midnight (South African time, UTC+2): "in two hours" is then
 * tomorrow and "an hour ago" yesterday, and the app treats another day's match differently. These keep the instant
 * on today: never later than 23:58, never earlier than 00:00. `sqlIn` and `sqlAgo` are for a walk's SQL, `msIn`
 * and `msAgo` for an instant in JavaScript. `capped` is the latest minute, where two fixtures must stay in order.
 * @param {string} interval  Postgres's words, "2 hours"  @param {string} [capped]
 */
export const sqlIn = (interval, capped = "23:58") => `least(now() + interval '${interval}', (sa_today() + time '${capped}') at time zone 'Africa/Johannesburg')`;
/** @param {string} interval  @param {string} [floored]  the earliest minute, where two must stay in order */
export const sqlAgo = (interval, floored = "00:00") => `greatest(now() - interval '${interval}', (sa_today() + time '${floored}') at time zone 'Africa/Johannesburg')`;
const saMidnight = (now = Date.now()) => Math.floor((now + 2 * 3600e3) / 86400e3) * 86400e3 - 2 * 3600e3;
/** @param {number} ms */
export const msIn = (ms, now = Date.now()) => Math.min(now + ms, saMidnight(now) + 86400e3 - 2 * 60e3);
/** @param {number} ms */
export const msAgo = (ms, now = Date.now()) => Math.max(now - ms, saMidnight(now));

/**
 * So many hours ago, in the school season running now: on the first days of January, nearer together in the same
 * order, so that a match played "this season" is. `span` is the farthest back the walk asks for.
 * @param {number} hours  @param {number} [span]  @returns {number} hours
 */
export function hoursAgoThisSeason(hours, span = hours) {
  const now = Date.now(), year = new Date(now + 2 * 3600e3).getUTCFullYear();
  return hours * Math.min(1, (now - (Date.UTC(year, 0, 1) - 2 * 3600e3)) / 3600e3 / (span * 1.05));
}

/**
 * A match dated in the past on purpose (an older edition of the Laws), scored from the scorer's own Today: the list
 * offers no pad for one, Today asks about it, and the app asks once more before it opens. Whether it was offered.
 * @param {any} page  on Today  @param {string} id
 */
export async function scoreOldMatch(page, id) {
  const tap = async (/** @type {string} */ t) => {
    const b = page.locator(`[data-testid="${t}"]`).first();
    try { await b.waitFor({ timeout: 8000 }); await b.click({ timeout: 4000 }); return true; } catch { return false; }
  };
  return (await tap(`scorer-past-${id}`)) && (await tap("old-match-score"));
}

/**
 * The seed's matches are days ahead (db/98), and a pad opens 30 minutes before its match (db/253): a walk that scores
 * one brings it to within them first, before it opens anything. Today still, late in the evening.
 *   await padOpensOn("77777777-0000-0000-0000-000000000002");
 * @param {...(string | null)} ids  the first keeps its ground; null first and none does
 */
export async function padOpensOn(...ids) {
  const c = new pg.Client({ connectionString: ownerUrl() });
  await c.connect();
  // Two on one ground at one hour is a clash the database refuses: the second has no ground.
  try { for (const [i, id] of ids.entries()) await c.query(`update match set starts_at = ${sqlIn("20 minutes")}, ground_id = case when $2 then null else ground_id end where id = $1`, [id, i > 0]); }
  finally { await c.end(); }
}
