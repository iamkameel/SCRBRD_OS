/**
 * What two walks need of a Pilot Match: phase 2 switched on in a test
 * database, and one started from the scorer's Today
 * (smoke-browser-opening-back.mjs, smoke-browser-self-send.mjs). Everyone in
 * it is invented.
 */

/**
 * The switch on, and these accounts granted. db/151's guard keeps the switch
 * off until a purge exists, so a stand-in is written, the switch turned and
 * the stand-in dropped in one transaction. Off again with pilotOff().
 * @param {(text: string, params?: any[]) => Promise<any>} q  the owner's query @param {string[]} emails
 */
export async function pilotOn(q, emails) {
  await q(`begin; create function public.pilot_purge_expired() returns void language sql as '';
    update pilot.switch set enabled = true where key = 'pilot_sync'; drop function public.pilot_purge_expired(); commit;`);
  await q(`insert into pilot.scorer (user_id) select id from app_user where email = any($1) on conflict (user_id) do update set ended_at = null`, [emails]);
}
/** @param {(text: string, params?: any[]) => Promise<any>} q */
export const pilotOff = (q) => q(`update pilot.switch set enabled = false`);

/**
 * From Today to the pad: three a side, `overs` an innings, Hilton U13B won the
 * toss and bat; Alpha One and Alpha Two open to Bravo One.
 * @param {import("playwright-core").Page} p @param {number} [overs]
 */
export async function startPilot(p, overs = 1) {
  const t = (/** @type {string} */ id) => p.locator(`[data-testid="${id}"]`).first();
  const on = async (/** @type {string} */ id) => { await t(id).click({ timeout: 8000 }); await p.waitForTimeout(400); };
  const word = async (/** @type {RegExp} */ re) => { await p.locator("button:not([disabled])", { hasText: re }).first().click({ timeout: 6000 }); await p.waitForTimeout(400); };
  await on("scorer-start-pilot");
  await on("practice-overs-custom"); await t("practice-overs-input").fill(String(overs));
  for (const i of [0, 1]) { await t(`practice-school-${i}`).fill(i ? "Kearsney" : "Hilton"); await t(`practice-division-${i}`).selectOption("U13"); await on(`practice-class-${i}-B`); }
  await on("practice-next");
  for (const [i, s] of ["Alpha", "Bravo"].entries()) { await t(`practice-paste-${i}`).fill(`${s} One\n${s} Two\n${s} Three`); await on(`practice-add-${i}`); }
  await on("practice-next");
  await word(/^\s*Hilton U13B/); await p.locator("button[role=radio]", { hasText: /^Bat$/ }).click(); await on("toss-confirm");
  await word(/Alpha One/); await word(/Alpha Two/); await on("openers-next"); await word(/Bravo One/); await on("setup-start");
  await t("pad-board").waitFor({ timeout: 8000 });
}

/** The newest match kept on this phone under `kind`. @param {import("playwright-core").Page} p @param {"pilot" | "practice"} kind @returns {Promise<any>} */
export const recordOn = (p, kind) => p.evaluate((ns) => new Promise((res) => {
  const q = indexedDB.open("scrbrd");
  q.onsuccess = () => {
    const s = q.result.transaction("kv").objectStore("kv"), k = s.getAllKeys(), v = s.getAll();
    v.onsuccess = () => {
      q.result.close();
      res(k.result.map((key, i) => /** @type {[string, any]} */ ([String(key), v.result[i]])).filter(([key]) => key.startsWith(ns))
        .map(([, x]) => (typeof x === "string" ? JSON.parse(x) : x)).sort((a, b) => b.createdAt - a.createdAt)[0] ?? null);
    };
  };
}), `${kind}:meta:`);
