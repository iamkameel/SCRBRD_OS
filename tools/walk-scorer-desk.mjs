/**
 * Stitch slice 27, from a browser: the scorer's desk on the Matches list (lib/scorerDesk.js), and its three
 * inspector blocks (views/matchcentre/inspector/PhoneBlock, ProvisionalBlock; the officials are the tab's rows). Called by
 * tools/smoke-browser-matchcentre.mjs, after slice 25's inspector walk, with its own session helpers.
 *
 * Two fixtures of its own at Hilton's 1XI, the seed scorer's side: one live, with an umpire and the seed scorer
 * appointed on the office's roster, and one still to come; removed again at the end.
 *
 *   1. the scorer at 1366: the desk's filters (All, Assigned, Live, Set-up, To verify) and no Upcoming or
 *      Complete; Assigned and Live list the live fixture, Set-up the one to come, To verify neither; the
 *      inspector's phone block says which phone (none has claimed it) and nothing about sending (this phone
 *      holds no log of it); the umpire named and the scorer never (he may be a pupil); "Resume scoring" the
 *      row's one action; the floors in both themes. Since the list rework (16 Dec 2026) the inspector is the
 *      match's Match details tab, which a tap on the row opens (tools/walk-tabs.mjs openDetails);
 *   2. the coach of the side: the list's own filters; the phone block (he may score his side), no officials
 *      block (he reads the duty roster);
 *   3. a spectator: the list's own filters, and neither block;
 *   4. the scorer at 390: the same blocks on the match's Match details tab, on the floors, nothing wider than the
 *      screen;
 *   5. S27_SHOTS=<dir>: the scorer at 1366 and 390, in Daylight and Floodlit.
 * A fixture decided on the pad ("To verify", "Provisional until the coach confirms") needs a scored log; its
 * reach and words are held in apps/web/test/scorer-desk.test.mjs.
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { narrowAudit } from "./a11y-narrow.mjs";
import { afterReads } from "./walk-wait.mjs";
import { openDetails } from "./walk-tabs.mjs";
import { retireMatches } from "./retire-match.mjs";

const HIL = "11111111-1111-1111-1111-111111111111";
const SCORER = "88888888-0000-0000-0000-000000000006";
const UMPIRE = "D Desk-Umpire";

/**
 * @param {{ open: Function, signIn: Function, q: Function, ok: Function, group: Function, tid: Function,
 *           PHONE: {width: number, height: number}, DESK: {width: number, height: number}, shots?: string | null }} w
 */
export async function scorerDeskWalk({ open, signIn, q, ok, group, tid, PHONE, DESK, shots = null }) {
  group("Stitch slice 27: the scorer's desk — filters, which phone, the officials");
  // No ground: another walk's fixture may be live on the Oval now, and db/133 refuses two at once.
  const LIVE = (await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
    values ($1, '1XI', 'Desk Live XI', now() - interval '30 minutes', 'cricket', 'T20', 20, 'live') returning id`, [HIL]))[0].id;
  const NEXT = (await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
    values ($1, '1XI', 'Desk Next XI', now() + interval '3 days', 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL]))[0].id;
  await q(`insert into match_official (match_id, school_id, duty, person_name) values ($1, $2, 'umpire', $3)`, [LIVE, HIL, UMPIRE]);
  await q(`insert into match_official (match_id, school_id, duty, person_name, person_id) values ($1, $2, 'scorer', 'A Wessels', $3)`, [LIVE, HIL, SCORER]);

  const goMatches = async (/** @type {any} */ page) => {
    await page.locator('[data-testid="nav-matches"], [data-testid="mnav-matches"]').first().click({ timeout: 6000 }).catch(() => {});
    await tid(page, "mc-list").waitFor({ timeout: 10000 }).catch(() => {});
    await afterReads(page, 800);
  };
  const filter = async (/** @type {any} */ page, /** @type {string} */ key) => {
    await tid(page, `mc-filter-${key}`).click({ timeout: 4000 }).catch(() => {});
    await afterReads(page, 600);
  };
  const listed = async (/** @type {any} */ page, /** @type {string} */ id) => (await tid(page, `match-card-${id}`).count()) === 1;
  const inspect = async (/** @type {any} */ page, /** @type {string} */ id) => {
    await openDetails(page, id);
    await afterReads(page, 1500);
  };
  const blocksOf = async (/** @type {any} */ page) => (await tid(page, "match-details").getAttribute("data-blocks").catch(() => "") ?? "").split(" ").filter(Boolean);
  const floorsIn = async (/** @type {any} */ page, /** @type {string} */ who) => {
    const a = await narrowAudit(page, { root: '[data-testid="mi-body"]' });
    ok(`${who}: the desk's inspector on the floors (12px, 44px, legible)`,
       a.found && a.tiny.length === 0 && a.small.length === 0 && a.weak.length === 0, [...a.tiny, ...a.small, ...a.weak].slice(0, 4).join(" | "));
    ok(`${who}: nothing in it wider than its column`, a.sideways.length === 0 && a.offscreen.length === 0, [...a.sideways, ...a.offscreen].slice(0, 3).join(" | "));
  };
  const floors = async (/** @type {any} */ page, /** @type {string} */ who) => {
    await floorsIn(page, `${who}, Floodlit`);
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForTimeout(300);
    await floorsIn(page, `${who}, Daylight`);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForTimeout(300);
  };

  try {
    // 1. The scorer, at a desk.
    const s = await open({ viewport: DESK });
    ok("the scorer signs in", await signIn(s.page, /scorer@example\.invalid|Scorer/));
    await goMatches(s.page);
    const words = await s.page.$$eval('[data-testid^="mc-filter-"]', (els) => els.map((e) => e.textContent?.trim()));
    ok(`the desk's filters, in order: All, Assigned, Live, Set-up, To verify (${words.join(", ")})`, words.join(",") === "All,Assigned,Live,Set-up,To verify");
    await filter(s.page, "assigned");
    ok("Assigned lists the fixture he is appointed to, and not the one he is not", await listed(s.page, LIVE) && !(await listed(s.page, NEXT)));
    ok("...the filter says it is pressed", await tid(s.page, "mc-filter-assigned").getAttribute("aria-pressed") === "true");
    await filter(s.page, "live");
    ok("Live lists the live fixture", await listed(s.page, LIVE) && !(await listed(s.page, NEXT)));
    await filter(s.page, "setup");
    ok("Set-up lists the fixture still to come, his side's", await listed(s.page, NEXT) && !(await listed(s.page, LIVE)));
    await filter(s.page, "verify");
    ok("To verify lists neither (nothing is decided on the pad)", !(await listed(s.page, NEXT)) && !(await listed(s.page, LIVE)));
    await filter(s.page, "live");
    // The row's one action is the scorer's (the list rework): no second "Open v ..." beside it, the row itself opens.
    ok("the live row's one action: Resume scoring",
       (await tid(s.page, `mc-score-${LIVE}`).innerText().catch(() => "")).trim() === "Resume scoring"
       && await tid(s.page, `match-card-${LIVE}`).locator(".os-card-content button").count() === 1);
    await inspect(s.page, LIVE);
    const b = await blocksOf(s.page);
    ok(`the inspector: the phone block first, no provisional one, and no officials block: the tab's rows say them (${b.join(", ")})`,
       b[0] === "phone" && !b.includes("officials") && !b.includes("provisional"));
    const where = (await tid(s.page, "mi-phone-where").innerText().catch(() => "")).trim();
    ok(`...which phone, in words, and no name ("${where}")`, /phone/i.test(where) && !/Wessels/.test(where));
    ok("...nothing about sending: this phone holds no log of it", await tid(s.page, "mi-phone-sent").count() === 0);
    // The whole tab: the officials are said once, in its facts, the umpire named and the scorer never (he may be a pupil).
    const tab = s.page.locator('[data-testid="mc-panel-details"]');
    const facts = (await tid(s.page, "mc-details-facts").innerText().catch(() => "")).replace(/\s+/g, " ");
    const umpRows = await tab.locator("dt", { hasText: /^Umpires$/ }).count();
    ok(`...the officials, once on the whole tab: the umpire on record, no Scorer row, no scorer's name ("${facts.slice(0, 160)}")`,
       facts.includes(UMPIRE) && umpRows === 1 && await tab.locator('[data-testid="mi-officials"]').count() === 0
       && !/Wessels|\bScorer\b/.test(facts), `${umpRows} Umpires rows`);
    ok("...and no second scorer button inside the tab: the page has its own", await tid(s.page, "mi-action").count() === 0);
    await floors(s.page, "the scorer at 1366");
    ok("no console errors (scorer)", s.errors.length === 0, s.errors.join(" | "));
    await s.ctx.close();

    // 2. The coach of the side.
    const c = await open({ viewport: DESK });
    ok("the coach signs in", await signIn(c.page, /coach@example\.invalid|Head Coach/));
    await goMatches(c.page);
    ok("the coach keeps the list's filters", await tid(c.page, "mc-filter-upcoming").count() === 1 && await tid(c.page, "mc-filter-assigned").count() === 0);
    await inspect(c.page, LIVE);
    const cb = await blocksOf(c.page);
    ok(`the coach: the phone block (he may score his side), no officials block (${cb.join(", ")})`, cb.includes("phone") && !cb.includes("officials"));
    ok("no console errors (coach)", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();

    // 3. A spectator.
    const v = await open({ viewport: DESK });
    ok("a spectator signs in", await signIn(v.page, /watcher@example\.invalid|Spectator/));
    await goMatches(v.page);
    ok("the spectator keeps the list's filters", await tid(v.page, "mc-filter-upcoming").count() === 1 && await tid(v.page, "mc-filter-assigned").count() === 0);
    if (await listed(v.page, LIVE)) {
      await inspect(v.page, LIVE);
      const vb = await blocksOf(v.page);
      ok(`the spectator: no phone and no officials block (${vb.join(", ")})`, !vb.includes("phone") && !vb.includes("officials"));
    }
    ok("no console errors (spectator)", v.errors.length === 0, v.errors.join(" | "));
    await v.ctx.close();

    // 4. The scorer on a phone.
    const ph = await open({ viewport: PHONE });
    ok("the scorer signs in on a phone", await signIn(ph.page, /scorer@example\.invalid|Scorer/));
    await goMatches(ph.page);
    await filter(ph.page, "live");
    await inspect(ph.page, LIVE);
    ok("at 390 a tap opens the match, its Match details tab with the phone block", await tid(ph.page, "match-view").count() === 1 && await tid(ph.page, "mi-phone").count() === 1);
    await floors(ph.page, "the scorer at 390");
    const wide = await ph.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok("nothing on the page wider than the screen", wide <= 1, `${wide}px over`);
    ok("no console errors (scorer's phone)", ph.errors.length === 0, ph.errors.join(" | "));
    await ph.ctx.close();

    // 5. The shots.
    if (shots) {
      await mkdir(shots, { recursive: true });
      for (const [scheme, theme] of [["light", "daylight"], ["dark", "floodlit"]]) {
        for (const [vp, wd] of [[DESK, 1366], [PHONE, 390]]) {
          const x = await open({ viewport: vp, scheme });
          await signIn(x.page, /scorer@example\.invalid|Scorer/);
          await goMatches(x.page);
          await filter(x.page, "assigned");
          await inspect(x.page, LIVE);
          await x.page.screenshot({ path: join(shots, `s27-scorer-${wd}-${theme}.png`), fullPage: wd === 390 });
          await x.ctx.close();
        }
      }
      ok(`slice 27 screenshots saved to ${shots}`, true);
    }
  } finally {
    // A fixture whose pen was claimed cannot be deleted (db/200): it is called off, never left live.
    for (const p of await retireMatches(q, [LIVE, NEXT])) ok(`teardown: ${p}`, false);
  }
}
