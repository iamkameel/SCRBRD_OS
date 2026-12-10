/**
 * Stitch slice 25, from a browser: Matches as a list, and the fixture tapped
 * opened beside it, its blocks by reach (lib/matchInspector.js). Called by
 * tools/smoke-browser-matchcentre.mjs with its own session helpers.
 *
 * One fixture of its own, with an umpire, a pitch report, a bus with a driver
 * and a recorded weather reading, so every block has something true to say;
 * removed again at the end (its rows go with it, ON DELETE CASCADE).
 *
 *   1. the director of sport at 1366: the inspector beside the list, every
 *      block, "Open match" filled, the driver and the umpire named, one
 *      weather line; on the floors, nothing wider than its column; the button
 *      opens the match;
 *   2. the coach of the side at 1366: the same blocks, for his side;
 *   3. a spectator: the fixture listed, and competition, ground and the pitch
 *      only, no adult named, no weather; a pupil of the side: no roster, no
 *      weather and no driver named, on his Matches and on the fixture's page;
 *   4. a parent: his Matches is the family's, with no staff block on it;
 *   5. at 390: a tap opens the same inspector under the list, as the details
 *      panel always did, scrolls it into view and gives its heading the focus;
 *      nothing is wider than the screen. Floors are measured in both themes;
 *   6. S25_SHOTS=<dir>: the director, the coach and the parent at 1366 and 390,
 *      in Daylight and Floodlit; S26_SHOTS=<dir>: the coach's Selection and
 *      To review, the same sizes and themes.
 *
 * Slice 26 adds the coach's match day: his Selection (when it is due, naming
 * nobody, with the team sheet a tap away), the filters Selection due and To
 * review, and a played match's report and Player of the Match; none of it for
 * a spectator, a pupil or a parent.
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { narrowAudit } from "./a11y-narrow.mjs";
import { afterReads } from "./walk-wait.mjs";

const HIL = "11111111-1111-1111-1111-111111111111";
const GROUND = "ffffffff-0000-0000-0000-000000000001";
const VEHICLE = "4e111111-0000-0000-0000-000000000003";
const UMPIRE = "R Inspector";

/**
 * @param {{ open: Function, signIn: Function, q: Function, ok: Function, group: Function, tid: Function,
 *           PHONE: {width: number, height: number}, DESK: {width: number, height: number}, shots?: string | null }} w
 */
export async function inspectorWalk({ open, signIn, q, ok, group, tid, PHONE, DESK, shots = null, coachShots = null }) {
  group("Stitch slice 25: Matches, with the fixture beside it — its blocks by reach");
  const comp = (await q(`select id from competition order by created_at nulls last limit 1`).catch(() => []))[0]?.id ?? null;
  const ins = async (withComp) => (await q(
    `insert into match (school_id, team_code, opponent, ground_id, starts_at, format, overs, status${withComp ? ", competition_id" : ""})
     values ($1, '1XI', 'Inspector XI', $2, now() + interval '2 days', 'T20', 20, 'scheduled'${withComp ? ", $3" : ""}) returning id`,
    withComp ? [HIL, GROUND, comp] : [HIL, GROUND]))[0].id;
  let M = null;
  try { M = comp ? await ins(true) : await ins(false); } catch { M = await ins(false); }
  const driver = (await q(`select id from app_user where email = 'driver@example.invalid'`))[0]?.id ?? null;
  await q(`insert into match_official (match_id, school_id, duty, person_name) values ($1, $2, 'umpire', $3)`, [M, HIL, UMPIRE]);
  await q(`insert into match_pitch_report (match_id, school_id, surface, grass, bounce, pace, favours, notes)
           values ($1, $2, 'hard', 'light', 'even', 'medium', 'batting', 'Rolled this morning.')`, [M, HIL]);
  await q(`insert into trip (match_id, school_id, vehicle_id, driver_id, depart_at, return_at, pickup)
           values ($1, $2, $3, $4, now() + interval '2 days' - interval '2 hours', now() + interval '2 days' + interval '5 hours', 'Main gate')`,
          [M, HIL, VEHICLE, driver]);
  await q(`insert into match_weather (match_id, condition, temp_c, rain_chance_pct, playable) values ($1, 'Sunny', 24, 10, true)`, [M]);
  const hasComp = (await q(`select competition_id from match where id = $1`, [M]))[0]?.competition_id != null;

  const goMatches = async (page) => {
    await page.locator('[data-testid="nav-matches"], [data-testid="mnav-matches"]').first().click({ timeout: 6000 }).catch(() => {});
    await tid(page, `match-card-${M}`).waitFor({ timeout: 10000 }).catch(() => {});
    await afterReads(page, 800);
  };
  const inspect = async (page) => {
    await tid(page, `match-card-${M}`).click({ timeout: 5000, position: { x: 14, y: 14 } }).catch(() => {});
    await tid(page, "match-details").waitFor({ timeout: 6000 }).catch(() => {});
    await afterReads(page, 1500);
  };
  const blocksOf = async (page) => (await tid(page, "match-details").getAttribute("data-blocks").catch(() => "") ?? "").split(" ").filter(Boolean);
  const said = async (page) => (await tid(page, "match-details").innerText().catch(() => "")).replace(/\s+/g, " ");
  // Measured in the theme the page was opened in, and again in the other (the walk's pages open Floodlit).
  const floors = async (page, who) => {
    await floorsIn(page, `${who}, Floodlit`);
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForTimeout(300);
    await floorsIn(page, `${who}, Daylight`);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForTimeout(300);
  };
  const floorsIn = async (page, who) => {
    const a = await narrowAudit(page, { root: '[data-testid="mi-body"]' });
    ok(`${who}: the inspector is on the floors — nothing read under 12px, nothing tapped under 44px, every word legible`,
       a.found && a.tiny.length === 0 && a.small.length === 0 && a.weak.length === 0, [...a.tiny, ...a.small, ...a.weak].slice(0, 4).join(" | "));
    ok(`${who}: nothing in it wider than its column`, a.sideways.length === 0 && a.offscreen.length === 0, [...a.sideways, ...a.offscreen].slice(0, 3).join(" | "));
  };
  // One filled button by reach: where the list's own row offers this reader the scorer (lib/enterScoring.js), the
  // inspector's filled button is "Start scoring" with "Open match" beside it; otherwise it is "Open match".
  const filled = async (page, who) => {
    const scores = await tid(page, `mc-score-${M}`).count() === 1;
    const label = (await tid(page, "mi-action").innerText().catch(() => "")).trim();
    const kind = await tid(page, "mi-action").getAttribute("data-kind").catch(() => null);
    if (scores) ok(`${who}, who may score it (the row offers it): one filled button, Start scoring, Open match beside it`,
      label === "Start scoring" && kind === "score" && (await tid(page, "mi-also").innerText().catch(() => "")).trim() === "Open match", label);
    else ok(`${who}: one filled button, Open match`, label === "Open match" && kind === "open" && await tid(page, "mi-also").count() === 0, label);
  };
  // Slice 26: the director of sport names any side of his school, so Selection is his too. The other side is not
  // drawn: Opposition intelligence is off by default, and this opponent is not on SCRBRD.
  const PLAYED = "77777777-0000-0000-0000-000000000001";   // the seeded 1XI match a week ago
  const ALL = ["competition", "ground", "selection", "readiness", "pitch", "duties", "transport", "weather"].filter((k) => hasComp || k !== "competition");

  try {
    // 1. The director of sport, at a desk.
    const d = await open({ viewport: DESK });
    ok("the director of sport signs in", await signIn(d.page, /sarah@example\.invalid|Director/));
    await goMatches(d.page);
    ok("Matches opens as a list, with no fixture open beside it", await tid(d.page, "mc-list").count() === 1 && await tid(d.page, "match-details").count() === 0);
    for (const f of ["all", "live", "upcoming", "complete"]) ok(`...and the ${f} filter`, await tid(d.page, `mc-filter-${f}`).count() === 1);
    await inspect(d.page);
    const list = await tid(d.page, "mc-list").boundingBox();
    const box = await tid(d.page, "match-details").boundingBox();
    ok("a tap opens the fixture beside the list, not under it", !!list && !!box && box.x >= list.x + list.width - 1 && box.y < list.y + 40, JSON.stringify({ list, box }));
    ok("...the fixture it was", await tid(d.page, "match-details").getAttribute("data-match") === M);
    ok(`...every block, in order (${(await blocksOf(d.page)).join(", ")})`, JSON.stringify(await blocksOf(d.page)) === JSON.stringify(ALL));
    const dt = await said(d.page);
    ok("the sides and the day head it", /Inspector XI/.test(await tid(d.page, "mi-sides").innerText().catch(() => "")) && await tid(d.page, "mi-when").count() === 1);
    await filled(d.page, "the director of sport");
    if (hasComp) ok("the competition, by name", await tid(d.page, "mi-competition").count() === 1);
    ok("the ground", /Gordon Sherwood Oval/.test(await tid(d.page, "mi-ground").innerText().catch(() => "")));
    ok("the readiness chips, in words: the team sheet not on record, the officials named as missing",
       /Team sheet · nothing on record/.test(await tid(d.page, "mi-ready-squad").innerText().catch(() => ""))
       && /No .* on record/.test(await tid(d.page, "mi-ready-officials").innerText().catch(() => "")));
    ok("...the ground report on record", await tid(d.page, "mi-ready-ground").getAttribute("data-on") === "true");
    const pitch = await tid(d.page, "mi-pitch").innerText().catch(() => "");
    ok(`the pitch report, from the report filed ("${pitch.replace(/\s+/g, " ").slice(0, 120)}")`, /Hard/.test(pitch) && /Light grass/.test(pitch) && /Rolled this morning/.test(pitch));
    ok("the duty roster names the umpire on record", /R Inspector/.test(await tid(d.page, "duty-roster").innerText().catch(() => "")));
    const bus = await tid(d.page, "mi-transport").innerText().catch(() => "");
    ok(`the bus: when, the vehicle, the driver ("${bus.replace(/\s+/g, " ").slice(0, 140)}")`, /Departs/.test(bus) && /Toyota Coaster 30-seater/.test(bus) && /B Ngcobo/.test(bus));
    const wl = await tid(d.page, "mi-weather").innerText().catch(() => "");
    ok(`one weather line, the fixture's own reading ("${wl.trim()}")`, /24°/.test(wl) && /sunny/.test(wl) && await tid(d.page, "mi-weather").locator("p").count() === 1);
    ok("no humidity, wind or UV tiles: one line, not a panel", !/Humidity|UV|km\/h/.test(wl));
    ok("the fixture's tools still follow (the duties, publishing)", await tid(d.page, "duty-roster").count() === 1);
    await floors(d.page, "the director at 1366");
    ok("no stray objects in the words", !/\[object |undefined|NaN/.test(dt), dt.slice(0, 200));
    // "Open match" is the filled button, or the quiet one beside "Start scoring".
    await (await tid(d.page, "mi-action").getAttribute("data-kind") === "open" ? tid(d.page, "mi-action") : tid(d.page, "mi-also")).click({ timeout: 4000 });
    await tid(d.page, "match-view").waitFor({ timeout: 10000 }).catch(() => {});
    ok("Open match opens the fixture's page", await tid(d.page, "match-view").count() === 1);
    ok("no console errors (director)", d.errors.length === 0, d.errors.join(" | "));
    await d.ctx.close();

    // 2. The side's coach.
    const c = await open({ viewport: DESK });
    ok("the head coach signs in", await signIn(c.page, /coach@example\.invalid|Head Coach/));
    await goMatches(c.page);
    await inspect(c.page);
    const cb = await blocksOf(c.page);
    ok(`the coach: his side's readiness, the roster, the bus and the weather (${cb.join(", ")})`,
       ["ground", "readiness", "pitch", "duties", "transport", "weather"].every((k) => cb.includes(k)));
    await filled(c.page, "the coach");
    // Slice 26: the coach's match day.
    const selw = (await tid(c.page, "mi-selection-words").innerText().catch(() => "")).trim();
    ok(`the coach: Selection, as when it is due, naming nobody ("${selw}")`, /^Due /.test(selw));
    ok("...with today's team sheet a tap away (Pick the side)", await tid(c.page, "mi-selection").locator('[data-testid="pick-side-entry"]').count() === 1);
    ok("...no other-side block while Opposition intelligence is off", !cb.includes("other") && await tid(c.page, "mi-other").count() === 0);
    await floors(c.page, "the coach at 1366");
    group("Slice 26: the coach's filters, Selection due and To review");
    ok("the coach is offered both", await tid(c.page, "mc-filter-selection").count() === 1 && await tid(c.page, "mc-filter-review").count() === 1);
    await tid(c.page, "mc-filter-selection").click({ timeout: 4000 }).catch(() => {});
    await tid(c.page, `match-card-${M}`).waitFor({ timeout: 8000 }).catch(() => {});
    ok("Selection due lists his fixture with no sheet this week", await tid(c.page, `match-card-${M}`).count() === 1);
    ok("...and no match already played", await tid(c.page, `match-card-${PLAYED}`).count() === 0);
    await tid(c.page, "mc-filter-review").click({ timeout: 4000 }).catch(() => {});
    await tid(c.page, `match-card-${PLAYED}`).waitFor({ timeout: 8000 }).catch(() => {});
    ok("To review lists his side's match played last week", await tid(c.page, `match-card-${PLAYED}`).count() === 1);
    ok("...and not the fixture still to come", await tid(c.page, `match-card-${M}`).count() === 0);
    await tid(c.page, `match-card-${PLAYED}`).click({ timeout: 5000, position: { x: 14, y: 14 } }).catch(() => {});
    await tid(c.page, "mi-report").waitFor({ timeout: 6000 }).catch(() => {});
    await afterReads(c.page, 1500);
    const rb = await blocksOf(c.page);
    ok(`the played match: the report, and no Selection (${rb.join(", ")})`, rb.includes("report") && !rb.includes("selection") && !rb.includes("other"));
    ok("...the report a tap away", await tid(c.page, `report-open-${PLAYED}`).count() === 1);
    ok("...Player of the Match, his to decide, drawn as the server answers it",
       rb.includes("potm") && (await tid(c.page, "mi-potm").count() === 0 || /Player of the Match|Not decided yet/.test(await tid(c.page, "mi-potm").innerText().catch(() => ""))));
    await floors(c.page, "the coach, a played match, at 1366");
    ok("no console errors (coach)", c.errors.length === 0, c.errors.join(" | "));
    await c.ctx.close();

    // 3. A spectator, if his Matches lists it.
    const s = await open({ viewport: DESK });
    ok("a spectator signs in", await signIn(s.page, /watcher@example\.invalid|Spectator/));
    await goMatches(s.page);
    // Spectators see all matches (REACH R-G, 4 Nov 2026): the fixture must be on his list.
    ok("the spectator's Matches lists the fixture", await tid(s.page, `match-card-${M}`).count() === 1);
    await inspect(s.page);
    const sb = await blocksOf(s.page);
    ok(`the spectator: an inspector with no readiness, no roster, no bus, no weather (${sb.join(", ")})`,
       await tid(s.page, "match-details").count() === 1 && !["readiness", "duties", "transport", "weather"].some((k) => sb.includes(k)));
    const st = await said(s.page);
    ok("...and no adult on duty named", !/R Inspector|B Ngcobo/.test(st), st.slice(0, 200));
    ok("...Open match, filled", (await tid(s.page, "mi-action").innerText().catch(() => "")).trim() === "Open match");
    ok("...no Selection, no other side, and no coach's filters", !sb.includes("selection") && !sb.includes("other")
       && await tid(s.page, "mc-filter-selection").count() === 0 && await tid(s.page, "mc-filter-review").count() === 0);
    ok("no console errors (spectator)", s.errors.length === 0, s.errors.join(" | "));
    await s.ctx.close();

    // 3b. A pupil of the side (R Pillay, 1XI): his Matches is his own (redesign step 4). On it, and on the fixture's
    // page opened from it, no duty roster, no weather line and no driver named.
    const pu = await open({ viewport: DESK });
    ok("a pupil of the side signs in", await signIn(pu.page, /pillay@example\.invalid/));
    await pu.page.locator('[data-testid="nav-mymatches"], [data-testid="mnav-mymatches"], [data-testid="nav-matches"], [data-testid="mnav-matches"]').first().click({ timeout: 6000 }).catch(() => {});
    await afterReads(pu.page, 1500);
    const listed = (await pu.page.locator('[data-testid="os-main"]').innerText().catch(() => "")).includes("Inspector XI");
    ok("his Matches lists his side's fixture", listed);
    const clean = async (where) => {
      const t = (await pu.page.locator('[data-testid="os-main"]').innerText().catch(() => "")).replace(/\s+/g, " ");
      ok(`the pupil, ${where}: no duty roster, no readiness, no weather line, no Selection, no dossier, no driver named`,
         await tid(pu.page, "duty-roster").count() === 0 && await tid(pu.page, "mi-readiness").count() === 0
         && await tid(pu.page, "mi-selection").count() === 0 && await tid(pu.page, "mi-other").count() === 0
         && await tid(pu.page, "mi-weather").count() === 0 && !/B Ngcobo/.test(t), t.slice(0, 200));
    };
    await clean("on his Matches");
    if (listed) {
      await pu.page.getByText("Inspector XI").first().click({ timeout: 5000 }).catch(() => {});
      await afterReads(pu.page, 1800);
      await clean("on the fixture he opened");
    }
    ok("no console errors (pupil)", pu.errors.length === 0, pu.errors.join(" | "));
    await pu.ctx.close();

    // 4. A parent: his Matches is the family's (redesign step 4), not the staff list.
    const p = await open({ viewport: DESK });
    ok("a parent signs in", await signIn(p.page, /parent@example\.invalid|Parent/));
    await p.page.locator('[data-testid="nav-fixtures"], [data-testid="mnav-fixtures"], [data-testid="nav-matches"], [data-testid="mnav-matches"]').first().click({ timeout: 6000 }).catch(() => {});
    await afterReads(p.page, 1500);
    const pt = (await p.page.locator('[data-testid="os-main"]').innerText().catch(() => "")).replace(/\s+/g, " ");
    ok("the parent's Matches carries no staff block: no readiness, roster, weather, Selection or dossier, no adult on duty named",
       await tid(p.page, "mi-readiness").count() === 0 && await tid(p.page, "duty-roster").count() === 0
       && await tid(p.page, "mi-selection").count() === 0 && await tid(p.page, "mi-other").count() === 0
       && await tid(p.page, "mi-weather").count() === 0 && !/R Inspector|B Ngcobo/.test(pt), pt.slice(0, 200));
    ok("no console errors (parent)", p.errors.length === 0, p.errors.join(" | "));
    await p.ctx.close();

    // 5. On a phone.
    const ph = await open({ viewport: PHONE });
    ok("the director of sport signs in on a phone", await signIn(ph.page, /sarah@example\.invalid|Director/));
    await goMatches(ph.page);
    await inspect(ph.page);
    const pl = await tid(ph.page, "mc-list").boundingBox();
    const pb = await tid(ph.page, "match-details").boundingBox();
    ok("at 390 the tapped fixture opens under the list, as the details panel did", !!pl && !!pb && pb.y >= pl.y + pl.height - 1, JSON.stringify({ pl, pb }));
    ok("...with its one filled button", await tid(ph.page, "mi-action").count() === 1);
    const view = await ph.page.evaluate(() => { const r = document.querySelector('[data-testid="match-details"]')?.getBoundingClientRect(); return r ? { top: r.top, h: window.innerHeight } : null; });
    ok("...brought into view by the tap", !!view && view.top >= -1 && view.top < view.h, JSON.stringify(view));
    ok("...and its heading holds the focus", await ph.page.evaluate(() => document.activeElement?.id === "match-details-title"));
    ok("the inspector is one region, named by its heading, with no landmark per block",
       await tid(ph.page, "match-details").getAttribute("role") === "region"
       && await tid(ph.page, "match-details").getAttribute("aria-labelledby") === "match-details-title"
       && await tid(ph.page, "mi-body").locator("section").count() === 0);
    await floors(ph.page, "the director at 390");
    const wide = await ph.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    ok("nothing on the page wider than the screen", wide <= 1, `${wide}px over`);
    ok("no console errors (phone)", ph.errors.length === 0, ph.errors.join(" | "));
    await ph.ctx.close();

    // 6. The shots.
    if (shots) {
      await mkdir(shots, { recursive: true });
      const who = [["director", /sarah@example\.invalid|Director/], ["coach", /coach@example\.invalid|Head Coach/], ["parent", /parent@example\.invalid|Parent/]];
      for (const [scheme, theme] of [["light", "daylight"], ["dark", "floodlit"]]) {
        for (const [vp, wd] of [[DESK, 1366], [PHONE, 390]]) {
          for (const [name, re] of who) {
            const x = await open({ viewport: vp, scheme });
            await signIn(x.page, re);
            if (name === "parent") {
              await x.page.locator('[data-testid="nav-fixtures"], [data-testid="mnav-fixtures"], [data-testid="nav-matches"], [data-testid="mnav-matches"]').first().click({ timeout: 6000 }).catch(() => {});
              await afterReads(x.page, 1500);
            } else {
              await goMatches(x.page);
              await inspect(x.page);
            }
            await x.page.screenshot({ path: join(shots, `s25-${name}-${wd}-${theme}.png`), fullPage: wd === 390 });
            await x.ctx.close();
          }
        }
      }
      ok(`slice 25 screenshots saved to ${shots}`, true);
    }
    // Slice 26's: the coach, his fixture's Selection, and To review with last week's match open.
    if (coachShots) {
      await mkdir(coachShots, { recursive: true });
      for (const [scheme, theme] of [["light", "daylight"], ["dark", "floodlit"]]) {
        for (const [vp, wd] of [[DESK, 1366], [PHONE, 390]]) {
          const x = await open({ viewport: vp, scheme });
          await signIn(x.page, /coach@example\.invalid|Head Coach/);
          await goMatches(x.page);
          await tid(x.page, "mc-filter-selection").click({ timeout: 4000 }).catch(() => {});
          await tid(x.page, `match-card-${M}`).waitFor({ timeout: 8000 }).catch(() => {});
          await inspect(x.page);
          await x.page.screenshot({ path: join(coachShots, `s26-coach-selection-${wd}-${theme}.png`), fullPage: wd === 390 });
          await tid(x.page, "mc-filter-review").click({ timeout: 4000 }).catch(() => {});
          await tid(x.page, `match-card-${PLAYED}`).click({ timeout: 6000, position: { x: 14, y: 14 } }).catch(() => {});
          await tid(x.page, "mi-report").waitFor({ timeout: 6000 }).catch(() => {});
          await afterReads(x.page, 1500);
          await x.page.screenshot({ path: join(coachShots, `s26-coach-review-${wd}-${theme}.png`), fullPage: wd === 390 });
          await x.ctx.close();
        }
      }
      ok(`slice 26 coach screenshots saved to ${coachShots}`, true);
    }
  } finally {
    await q(`delete from match where id = $1`, [M]).catch(() => {});
  }
}
