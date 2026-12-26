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

/** Today, by South Africa's day, at this time there: an instant. A walk's match is played on the day it runs, or the app says its day has passed (lib/matchDay.js). */
export const todayAt = (hhmm = "10:00") => `${new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10)}T${hhmm}:00+02:00`;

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
