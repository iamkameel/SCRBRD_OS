#!/usr/bin/env node
/**
 * A side's page, and the list of a school's sides (Stitch slice 30).
 *
 *   1. The coach opens his side's page by its address at 390 and 1366, in Floodlit and in Daylight. Its sections are
 *      in order; its record, results, season run rate, phases, place, records and next opponent are the database's;
 *      the match being played is said as every match card says it. The floors: 12px, 44px, no sideways scroll.
 *   2. The ordered list of the side's boys is the staff's: the coach is sent it. No answer a parent's or a pupil's
 *      browser receives holds it, neither of them has a team page at the side's address, and the read refuses it to
 *      both when asked outright. The office, whose account reads no board, is told so.
 *   3. A read that failed is named in its own section, with the rest standing, and "Retry" brings it back.
 *   4. The list at the head of the Team home: the coach's own side first on a phone and the rest behind one button;
 *      the director's every side, the one she holds first; each row's record the database's; a row opens that side's page.
 *   5. Squad at a desk: when the skills read fails, the panel beside the list offers a second try.
 *
 *   node tools/migrate.mjs --reset --seed        (it writes: reseed before another walk)
 *   pnpm build && node tools/smoke-browser-team-page.mjs
 */
import { hoursAgoThisSeason } from "./walk-fixture.mjs";
import { chromium } from "playwright-core";
import { launchOptions } from "./chromium.mjs";
import { offline } from "./offline-browser.mjs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { afterReads, watchReads } from "./walk-wait.mjs";
import { destLocator } from "./walk-nav.mjs";

const WEB_PORT = port(4436);
const API_PORT = port(8996);
const API = `http://127.0.0.1:${API_PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111";
const SHOTS = process.env.SHOTS || null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".map": "application/json" };

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${typeof d === "string" ? d : JSON.stringify(d)}` : ""); } };
const group = (t) => console.log("\n" + t);

const apiProc = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(API_PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "browser-team-page-secret", WEB_ORIGIN: `http://localhost:${WEB_PORT}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const apiErr = [];
apiProc.stderr.on("data", (d) => apiErr.push(d.toString()));

const web = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  let body, type;
  try {
    const f = join("apps/web/dist", url === "/" ? "index.html" : url);
    body = await readFile(f);
    type = TYPES[extname(f)] ?? "application/octet-stream";
  } catch {
    body = await readFile("apps/web/dist/index.html");
    type = "text/html";
  }
  res.writeHead(200, { "content-type": type });
  res.end(body);
});
await new Promise((r) => web.listen(WEB_PORT, r));

const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (text, params) => (await pool.query(text, params)).rows;
for (let i = 0; i < 40; i++) { try { if ((await fetch(`${API}/api/health`)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }

const browser = await chromium.launch({ ...launchOptions() });
const all = [];
async function open({ width = 390, height = 844, theme = null, path = "/" } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, ...(width < 600 ? { isMobile: true, hasTouch: true } : {}) });
  all.push(ctx);
  await offline(ctx);
  const page = await ctx.newPage();
  watchReads(page);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console.error: ${m.text()}`); });
  await page.addInitScript(`window.__SCRBRD_API_BASE__ = ${JSON.stringify(API)};`);
  if (theme) await page.addInitScript(`try { localStorage.setItem("scrbrd:theme", ${JSON.stringify(theme)}); } catch {}`);
  await page.goto(`http://localhost:${WEB_PORT}${path}`, { waitUntil: "networkidle" });
  return { ctx, page, errors };
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
const inner = (page, id) => tid(page, id).first().innerText({ timeout: 4000 }).catch(() => "");
const pageNow = (page) => tid(page, "os-main").getAttribute("data-page").catch(() => null);
const pathOf = (page) => new URL(page.url()).pathname;
const click = async (page, re, ms = 4000) => {
  const l = page.locator("button:not([disabled])", { hasText: re }).first();
  if (!(await l.count())) return false;
  try { await l.click({ timeout: ms }); } catch { return false; }
  await page.waitForTimeout(300);
  return true;
};
async function signIn(page, email) {
  await click(page, /Get Started|Log In/, 5000);
  await page.waitForTimeout(500);
  const re = new RegExp(email.replace(/[.]/g, "\\."));
  if (!(await click(page, re, 3000))) await page.fill("#login-email", email);
  await click(page, /^Sign In$/, 5000);
  await afterReads(page, 2000);
  return (await page.locator('[data-testid="os-main"]').count()) > 0;
}
async function go(page, key) {
  const l = await destLocator(page, key);
  if (!(await l.count())) return false;
  try { await l.click({ timeout: 6000 }); } catch { return false; }
  await afterReads(page, 1500);
  return true;
}
/** The floors inside a root: type under 12px; a control under 44 × 44. */
const floors = (page, root) => page.evaluate((root) => {
  const el = document.querySelector(root);
  if (!el) return { small: ["(not drawn)"], tiny: [] };
  const small = [], tiny = [];
  const isCtl = (n) => /^(BUTTON|SELECT|TEXTAREA|SUMMARY)$/.test(n.tagName) || (n.tagName === "INPUT" && !["checkbox", "radio", "hidden"].includes(n.type));
  for (const n of [el, ...el.querySelectorAll("*")]) {
    const cs = getComputedStyle(n);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    if (own && parseFloat(cs.fontSize) < 12 && !n.closest(".sr-only")) small.push(`${n.tagName} ${cs.fontSize} "${n.textContent.trim().slice(0, 30)}"`);
    if (isCtl(n)) {
      const r = n.getBoundingClientRect();
      if (r.height && (r.height < 43.99 || r.width < 43.99)) tiny.push(`${n.tagName} ${Math.round(r.width)}×${Math.round(r.height)} "${(n.textContent || n.id).trim().slice(0, 30)}"`);
    }
  }
  return { small, tiny };
}, root);
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Every JSON answer the page's own requests received from the API, by its read's name. */
function watchAnswers(page) {
  const all = [];
  page.on("response", async (r) => {
    if (!r.url().startsWith(`${API}/api/`)) return;
    const body = await r.json().catch(() => null);
    all.push({ name: new URL(r.url()).pathname.split("/").pop(), body });
  });
  return { all, of: (name) => all.filter((a) => a.name === name).map((a) => a.body ?? {}) };
}

const COACH = "coach@example.invalid", HEAD = "sarah@example.invalid", OFFICE = "registrar@example.invalid";
const ADDRESS = `/app/teams/${HIL}.1XI`;
const flat = async (page, id) => (await inner(page, id)).replace(/\s+/g, " ").trim();
const drawn = (page, id) => tid(page, id).count().then((n) => n > 0);

// ── The matches, written as the owner: what goes in is what the page must say ──
const BOYS = ["aaaaaaaa-0000-0000-0000-000000000001", "aaaaaaaa-0000-0000-0000-000000000002", "aaaaaaaa-0000-0000-0000-000000000005"];
/** `n` balls of an innings: runs off the bat from `runs` in turn, a wicket every `out` balls. */
const spell = (n, runs, out = 0) => Array.from({ length: n }, (_, i) => (out && (i + 1) % out === 0 ? "W" : runs[i % runs.length]));
async function events(match, scorer, list) {
  const [{ seq }] = await q(`select coalesce(max(seq), 0)::int seq from ball_event where match_id = $1`, [match]);
  await q(`insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id, idempotency_key, client_seq, client_ts,
                                   kind, ball_type, value, dismissal, striker_id, payload)
           select $1::uuid, $2::uuid, $3::int + e.n, 1, e.innings, $4::uuid, 'team-page', 'team-page-' || $1::uuid::text || '-' || ($3::int + e.n), $3::int + e.n, now(),
                  e.kind, e.ball_type, e.value, e.dismissal, e.striker, coalesce(e.payload, '{}'::jsonb)
             from jsonb_to_recordset($5::jsonb) as e(n int, innings int, kind text, ball_type text, value int, dismissal text, striker uuid, payload jsonb)
            order by e.n`, [match, HIL, seq, scorer, JSON.stringify(list.map((e, i) => ({ n: i + 1, ...e })))]);
}
const ballsOf = (innings, values, hilton) => values.map((v, i) => ({ innings, kind: "ball", ball_type: v === "W" ? "W" : "run", value: v === "W" ? 0 : v,
  dismissal: v === "W" ? "bowled" : null, striker: hilton ? BOYS[Math.floor(i / 40) % 3] : null }));
const SQUAD = Array.from({ length: 11 }, (_, i) => ({ id: `tp-${i + 1}`, name: `TP ${i + 1}` }));
/** A match of the 1XI. `status` "live": the first innings only, and no seal. */
async function play(scorer, competition, { opponent, hoursAgo, hiltonFirst, hilton, them, status = "complete", team = "1XI" }) {
  const [{ id }] = await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status, competition_id)
    values ($1, $5, $2, case when $6 then greatest(now() - ($3 || ' hours')::interval, sa_today()::timestamp at time zone 'Africa/Johannesburg') else now() - ($3 || ' hours')::interval end,
            'cricket', 'T20', 20, 'live', $4) returning id`, [HIL, opponent, String(hoursAgoThisSeason(hoursAgo, 14)), competition, team, status === "live"]);
  const inns = hiltonFirst ? [[team, opponent, hilton, true], [opponent, team, them, false]] : [[opponent, team, them, false], [team, opponent, hilton, true]];
  for (const [i, [bat, bowl, values, ours]] of inns.entries()) {
    if (status === "live" && i > 0) break;
    await events(id, scorer, [{ innings: i + 1, kind: "innings_start", payload: { battingTeam: bat, bowlingTeam: bowl, teamKey: bat, squad: SQUAD, overs: 20 } }, ...ballsOf(i + 1, values, ours)]);
    if (status === "live") break;
    const confirmed = { runs: values.reduce((t, v) => t + (v === "W" ? 0 : v), 0), wickets: values.filter((v) => v === "W").length, balls: values.length };
    await events(id, scorer, [{ innings: i + 1, kind: "innings_end", payload: { reason: "declared", confirmed } }]);
  }
  await q(`update match set status = $2 where id = $1`, [id, status]);
  return id;
}

/**
 * The side's completed limited-overs matches of its latest season, newest first, each with its result worked out here
 * from the balls (no extras are written, and nobody chases): both sides batted, or there is no result.
 */
const matchesOf = async (team, latest = true) => (await q(`select m.id, m.opponent, t.ours, t.theirs from match m left join lateral (
       select sum(b.value) filter (where b.bat = '1XI') as ours, sum(b.value) filter (where b.bat <> '1XI') as theirs from (
         select e.value, (select s.payload->>'battingTeam' from ball_event_live s where s.match_id = m.id and s.innings = e.innings and s.kind = 'innings_start' limit 1) as bat
           from ball_event_live e where e.match_id = m.id and e.kind = 'ball') b) t on true
   where m.school_id = $1 and m.team_code = $2 and m.status = 'complete' and m.sport = 'cricket' and m.overs is not null
     and (not $3::boolean or school_season_of(m.starts_at) = (select max(school_season_of(x.starts_at)) from match x where x.school_id = $1 and x.team_code = $2 and x.status = 'complete'))
   order by m.starts_at desc`, [HIL, team, latest])).map((r) => ({ ...r, result: r.ours == null || r.theirs == null ? "no_result" : +r.ours > +r.theirs ? "won" : +r.ours < +r.theirs ? "lost" : "tied" }));
const wordOf = (r) => r.result;
function recordWords(rows) {
  const n = (w) => rows.filter((r) => wordOf(r) === w).length;
  return [`Won ${n("won")}`, `lost ${n("lost")}`, n("tied") && `tied ${n("tied")}`, n("no_result") && `no result ${n("no_result")}`].filter(Boolean).join(", ");
}
/** The phases of these matches, counted from the balls: overs 1 to 6, 7 to 16 and 17 to 20 of a 20-over match. No extras are written here. */
const phasesOf = (ids, hilton) => q(`with b as (
    select e.match_id, e.innings, e.value, e.ball_type, row_number() over (partition by e.match_id, e.innings order by e.seq) as n,
           (select s.payload->>'battingTeam' from ball_event_live s where s.match_id = e.match_id and s.innings = e.innings and s.kind = 'innings_start' limit 1) as bat
      from ball_event_live e where e.match_id = any($1::uuid[]) and e.kind = 'ball')
  select case when n <= 36 then 'powerplay' when n <= 96 then 'middle' else 'death' end as phase,
         count(*)::int balls, coalesce(sum(value), 0)::int runs, (count(*) filter (where ball_type = 'W'))::int wickets
    from b where (bat = '1XI') = $2 group by 1`, [ids, hilton]);

try {
  const [{ id: scorer }] = await q(`select id from app_user where email = 'scorer@example.invalid'`);
  const [{ id: league }] = await q(`insert into competition (school_id, name, comp_type, format, level) values ($1, 'Walk Team League', 'league', 'T20', 'school') returning id`, [HIL]);
  for (const [team, name] of [["1XI", "Walk Hilton 1XI"], ["U16B", "Walk Hilton U16B"]]) {
    await q(`insert into competition_entrant (competition_id, school_id, team_code, display_name) values ($1, $2, $3, $4)`, [league, HIL, team, name]);
  }
  // The seed's own two are at the season's start; these are today's and yesterday's. Won, lost, won, lost, won, and one tied.
  const HIGH = [1, 2, 0, 4, 1, 1], LOW = [0, 1, 0, 2, 0, 1];
  const MADE = [];
  for (const [i, m] of [
    { opponent: "Michaelhouse", hiltonFirst: true, hilton: spell(120, HIGH, 30), them: spell(120, LOW, 20) },
    { opponent: "Glenwood", hiltonFirst: false, hilton: spell(120, LOW, 25), them: spell(120, HIGH, 40) },
    { opponent: "Northwood", hiltonFirst: true, hilton: spell(120, HIGH, 24), them: spell(120, LOW, 15) },
    { opponent: "St Charles", hiltonFirst: false, hilton: spell(120, LOW), them: spell(120, HIGH, 50) },
    { opponent: "Clifton", hiltonFirst: true, hilton: spell(120, LOW, 60), them: spell(120, LOW, 60) },
    { opponent: "Kearsney College", hiltonFirst: true, hilton: spell(120, HIGH, 12), them: spell(30, LOW, 3) },
  ].entries()) MADE.push(await play(scorer, league, { ...m, hoursAgo: 14 - 2 * i }));
  const LIVE = await play(scorer, null, { opponent: "Durban High", hoursAgo: 1, hiltonFirst: true, hilton: spell(33, HIGH, 11), status: "live" });

  const season = await matchesOf("1XI");
  const everySeason = await matchesOf("1XI", false);
  const [{ year }] = await q(`select school_season_of(starts_at) as year from match where id = $1`, [season[0].id]);
  const counted = season;
  const last5 = season.slice(0, 5);
  ok(`the season is written: ${MADE.length} matches of the walk's, ${season.length} in all`, MADE.every((id) => season.some((r) => r.id === id)) || new Date().getUTCMonth() === 0, season.length);
  const [next] = await q(`select id, opponent from match where school_id = $1 and team_code = '1XI' and status = 'scheduled' and starts_at > now() order by starts_at limit 1`, [HIL]);

  group("1 · The coach's side, by its address: every section, against the database");
  for (const width of [390, 1366]) {
    for (const theme of ["floodlit", "daylight"]) {
      const at = `${width} ${theme}`;
      const c = await open({ width, height: width === 390 ? 844 : 900, theme, path: ADDRESS });
      const sent = watchAnswers(c.page);
      ok(`${at}: the coach signs in at the side's address`, await signIn(c.page, COACH) && await pageNow(c.page) === "squad" && pathOf(c.page) === ADDRESS, pathOf(c.page));
      await tid(c.page, "team-phases-basis").waitFor({ timeout: 15000 }).catch(() => {});
      await tid(c.page, "team-records-holder").first().waitFor({ timeout: 15000 }).catch(() => {});
      await afterReads(c.page, 1200);
      const order = await c.page.evaluate(() => [...document.querySelectorAll('[data-testid="team-page"] [data-testid]')].map((e) => e.getAttribute("data-testid"))
        .filter((t) => ["team-now", "team-record", "team-place", "team-results", "side-season-panel", "team-phases", "team-records", "team-next"].includes(t)));
      ok(`${at}: its sections, in the design's order`, order.join() === "team-now,team-record,team-place,team-results,side-season-panel,team-phases,team-records,team-next", order.join());
      const live = await flat(c.page, "team-now");
      const [score] = await q(`select sum(value)::int runs, (count(*) filter (where ball_type = 'W'))::int wickets from ball_event_live where match_id = $1 and kind = 'ball'`, [LIVE]);
      ok(`${at}: the match it is playing, live, at the log's score`, /live/i.test(live) && live.includes("Durban High") && live.includes(`${score.runs}/${score.wickets}`), live.slice(0, 200));
      ok(`${at}: its record is the database's`, (await inner(c.page, "team-record-words")).trim() === recordWords(counted), `${await inner(c.page, "team-record-words")} · ${recordWords(counted)}`);
      ok(`${at}: ...with how many matches it is from`, (await inner(c.page, "team-record-basis")).startsWith(`From ${counted.length} completed limited-overs matches`), await inner(c.page, "team-record-basis"));
      const ids = await c.page.$$eval('[data-testid^="team-result-"]', (els) => els.map((e) => e.getAttribute("data-testid").slice(12)));
      ok(`${at}: its results, the last five, newest first`, ids.join() === last5.map((r) => r.id).join(), ids);
      ok(`${at}: the season panel counts the same matches`, await tid(c.page, "side-season-match").count() === season.length, await tid(c.page, "side-season-match").count());

      // The seed's second completed match has no balls at all, so where it is among the five it is left out, and said.
      const whole = (await q(`select match_id from ball_event_live where match_id = any($1::uuid[]) and kind = 'ball' group by 1`, [last5.map((r) => r.id)])).map((r) => r.match_id);
      for (const [end, hilton] of [["for", true], ["against", false]]) {
        for (const p of await phasesOf(whole, hilton)) {
          const row = tid(c.page, `team-phase-${end}-${p.phase}`);
          const words = (await row.innerText().catch(() => "")).replace(/\s+/g, " ");
          const right = p.balls >= 30 ? words.includes(`${((6 * p.runs) / p.balls).toFixed(2)} an over`) && words.includes(`${p.runs}/${p.wickets} · ${p.balls} balls`)
            : words.includes(`${p.runs}/${p.wickets} · ${p.balls} balls: a guide, not a figure`) && !/an over/.test(words);
          ok(`${at}: ${end} in the ${p.phase}: ${p.runs}/${p.wickets} from ${p.balls} balls`, right, words);
        }
      }
      const balls = (await q(`select count(*)::int n from ball_event_live where match_id = any($1::uuid[]) and kind = 'ball'`, [whole]))[0].n;
      const basis = await inner(c.page, "team-phases-basis");
      ok(`${at}: ...and the matches and balls they rest on`, basis.replace(/,(?=\d{3})/g, "").includes(`${balls} legal balls`) && basis.includes(`last ${last5.length} completed matches in ${year},`), basis);

      const [mine] = await q(`select e.played, e.won, e.lost, e.points::int, c.name,
               (select 1 + count(*)::int from competition_entrant x where x.competition_id = e.competition_id and x.division_id is not distinct from e.division_id and x.points > e.points) as rank,
               (select count(*)::int from competition_entrant x where x.competition_id = e.competition_id and x.division_id is not distinct from e.division_id) as field
          from competition_entrant e join competition c on c.id = e.competition_id where e.school_id = $1 and e.team_code = '1XI' and e.played > 0 order by c.name limit 1`, [HIL]);
      const place = await flat(c.page, "team-place");
      ok(`${at}: its place in the table is the competition's, with what it was worked out from`, place.includes(mine.name) && new RegExp(`${mine.rank}(st|nd|rd|th) of ${mine.field}`).test(place)
        && place.includes(`Played ${mine.played}: won ${mine.won}, lost ${mine.lost}. ${mine.points} points`) && place.includes("As the schools entered it"), `${place} ${JSON.stringify(mine)}`);
      ok(`${at}: ...and a table with nothing in it gives no place`, place.includes("Walk Team League") && place.includes("entered no result in its table yet, so no place"), place);
      const holder = (sent.of("record_boards").flatMap((b) => b.rows ?? [])).find((r) => r.line === "holder" && r.metric === "highest_innings");
      const records = await flat(c.page, "team-records");
      ok(`${at}: its records, their holder and their coverage`, !!holder && records.includes(holder.player_name) && records.includes(`${holder.runs}`) && /In verified SCRBRD matches/.test(records), records.slice(0, 200));
      const coming = await flat(c.page, "team-next");
      const met = everySeason.filter((r) => r.opponent === next.opponent);
      ok(`${at}: its next opponent, and how they have done against each other`, coming.includes(next.opponent) && coming.includes(`Met ${met.length === 1 ? "once" : `${met.length} times`}`)
        && coming.includes(recordWords(met).toLowerCase()), coming);
      const f = await floors(c.page, '[data-testid="os-main"]');
      ok(`${at}: nothing under 12px, nothing under 44 (${f.small.length}/${f.tiny.length})`, !f.small.length && !f.tiny.length, [...f.small, ...f.tiny].slice(0, 4).join(" · "));
      ok(`${at}: no sideways scroll`, (await sideways(c.page)) <= 1, await sideways(c.page));
      ok(`${at}: the theme is the one asked for`, await c.page.evaluate(() => document.documentElement.getAttribute("data-theme")) === theme);
      ok(`${at}: no page errors`, c.errors.length === 0, c.errors.slice(0, 3).join(" | "));
      if (SHOTS) await c.page.screenshot({ path: `${SHOTS}/team-page-${width}-${theme}.png`, fullPage: true });
      if (width === 390 && theme === "floodlit") {
        ok("the ordered list of this season's boys is the staff's: the coach is sent it, and it is drawn", sent.of("record_boards").some((b) => (b.rows ?? []).some((r) => r.line === "season"))
          && await drawn(c.page, "team-records-season-line"));
        await tid(c.page, "team-next-open").click({ timeout: 5000 });
        await afterReads(c.page, 1500);
        ok("the next fixture opens on its own page", pathOf(c.page) === `/app/matches/${next.id}`, pathOf(c.page));
      }
      await c.ctx.close();
    }
  }

  group("2 · The ordered list goes to the staff alone: not hidden from a family, never sent");
  for (const [who, email] of [["a parent", "parent@example.invalid"], ["a pupil of the side", "pillay@example.invalid"]]) {
    for (const width of [390, 1366]) {
      const p = await open({ width, height: 844, path: ADDRESS });
      const sent = watchAnswers(p.page);
      ok(`${who} at ${width} signs in at the side's address`, await signIn(p.page, email));
      await afterReads(p.page, 2000);
      ok(`...and stays in his own app: no team page, no list of sides`, pathOf(p.page) === "/app" && !(await drawn(p.page, "team-page")) && !(await drawn(p.page, "sides-list")), pathOf(p.page));
      const listed = sent.all.filter((a) => (a.body?.rows ?? []).some((r) => r?.line === "season" || r?.reader_view === "full"));
      ok(`...and of the ${sent.all.length} answers his browser received, none holds the ordered list`, sent.all.length > 3 && listed.length === 0, listed.map((a) => a.name));
      ok("...with no page errors", p.errors.length === 0, p.errors.slice(0, 3).join(" | "));
      await p.ctx.close();
    }
    const login = await (await fetch(`${API}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, deviceId: "team-page" }) })).json();
    const asked = await (await fetch(`${API}/api/read/record_boards?schoolId=${HIL}&teamCode=1XI`, { headers: { authorization: `Bearer ${login.token}` } })).json();
    ok(`${who} asking the read outright is sent no ordered list (${asked.rows?.length} rows)`, Array.isArray(asked.rows) && asked.rows.every((r) => r.line !== "season" && r.reader_view !== "full")
      && (email.startsWith("parent") ? asked.rows.length === 0 : true));
  }
  {
    const o = await open({ width: 1366, height: 900, path: ADDRESS });
    await signIn(o.page, OFFICE);
    await tid(o.page, "team-records-none").waitFor({ timeout: 15000 }).catch(() => {});
    ok("the office, whose account reads no board, is told so and shown no boy", /that you can see/.test(await inner(o.page, "team-records-none")) && !(await drawn(o.page, "team-records-holder")), await flat(o.page, "team-records"));
    await o.ctx.close();
  }

  group("3 · A read that failed is named in its own section, and the rest stands");
  {
    const c = await open({ width: 390, path: ADDRESS });
    const broken = new Set(["record_boards", "league"]);
    const half = last5[0].id;
    await c.page.route(/\/api\/read\//, (route) => {
      const u = new URL(route.request().url()), name = u.pathname.split("/").pop();
      return route.request().method() === "GET" && (broken.has(name) || (name === "phases" && broken.size && u.searchParams.get("matchId") === half))
        ? route.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ error: "boom" }) }) : route.continue();
    });
    await signIn(c.page, COACH);
    await tid(c.page, "team-phases-basis").waitFor({ timeout: 15000 }).catch(() => {});
    await afterReads(c.page, 1500);
    ok("the records say they did not load", /Couldn't load the record boards/.test(await flat(c.page, "team-records")), await flat(c.page, "team-records"));
    ok("the table says it did not load", /Couldn't load the competition tables/.test(await flat(c.page, "team-place")), await flat(c.page, "team-place"));
    ok("one match's phases missing: said, and the others drawn", /Couldn't load 1 of the 5 matches/.test(await inner(c.page, "team-phases-part")) && await drawn(c.page, "team-phase-for-powerplay"), await flat(c.page, "team-phases"));
    ok("...and the rest of the page stands", (await inner(c.page, "team-record-words")).trim() === recordWords(counted) && await drawn(c.page, "team-next-name") && await tid(c.page, "side-season-match").count() === season.length);
    if (SHOTS) await c.page.screenshot({ path: `${SHOTS}/team-page-390-failed.png`, fullPage: true });
    broken.clear();
    await tid(c.page, "team-place-read-retry").click({ timeout: 5000 });
    await tid(c.page, "team-phases-part-retry").click({ timeout: 5000 });
    await afterReads(c.page, 1500);
    ok("Retry brings each back, and only its own", (await flat(c.page, "team-place")).includes("Walk Team League") && !(await drawn(c.page, "team-phases-part"))
      && /Couldn't load the record boards/.test(await flat(c.page, "team-records")), await flat(c.page, "team-place"));
    await c.ctx.close();
  }

  {
    const [{ id: unmet }] = await q(`insert into match (school_id, team_code, opponent, starts_at, sport, format, overs, status)
      values ($1, '1XI', 'Walk Unmet College', now() + interval '5 minutes', 'cricket', 'T20', 20, 'scheduled') returning id`, [HIL]);
    const c = await open({ width: 390, path: ADDRESS });
    await signIn(c.page, COACH);
    await tid(c.page, "team-next-met").waitFor({ timeout: 15000 }).catch(() => {});
    ok("an opponent with no meeting it can read: said as that, not as never met", (await inner(c.page, "team-next-name")).includes("Walk Unmet College")
      && (await inner(c.page, "team-next-met")).trim() === "No completed limited-overs match between the two that you can see.", await flat(c.page, "team-next"));
    await c.ctx.close();
    await q(`delete from match where id = $1`, [unmet]);
  }

  // A completed match of a side the coach does not hold: it is there, and his account reads none of it.
  await play(scorer, null, { opponent: "Maritzburg College", hoursAgo: 20, hiltonFirst: true, hilton: spell(120, HIGH, 30), them: spell(120, LOW, 20), team: "U16B" });
  const UNREAD = "No completed match that you can see";

  group("4 · The list of the school's sides, at the head of the Team home");
  const sides = (await q(`select distinct team_code from player where school_id = $1`, [HIL])).map((r) => r.team_code);
  const rowsOn = (page) => page.$$eval('#sides-list-rows > li > button', (els) => els.map((e) => e.getAttribute("data-testid").slice(11)));
  for (const theme of ["floodlit", "daylight"]) {
    const c = await open({ theme });
    ok(`390 ${theme}: the coach opens Team`, await signIn(c.page, COACH) && await go(c.page, "squad"));
    await afterReads(c.page, 1500);
    ok(`390 ${theme}: his own side leads, the rest behind one button`, (await rowsOn(c.page)).join() === "1XI" && (await inner(c.page, "sides-list-all")).trim() === `All ${sides.length} sides`, await flat(c.page, "sides-list"));
    ok(`390 ${theme}: ...with its season's record, and the match it is playing`, (await inner(c.page, "sides-list-record-1XI")).startsWith(`${recordWords(counted)} · `)
      && (await inner(c.page, "sides-list-record-1XI")).endsWith(`from ${counted.length} completed`) && /^Live v Durban High$/.test((await inner(c.page, "sides-list-live-1XI")).trim()), await flat(c.page, "sides-list"));
    if (SHOTS) await c.page.screenshot({ path: `${SHOTS}/sides-list-390-${theme}.png` });
    await tid(c.page, "sides-list-all").click({ timeout: 5000 });
    await afterReads(c.page, 1200);
    const all = await rowsOn(c.page);
    ok(`390 ${theme}: ...which draws every side, his still first`, all[0] === "1XI" && [...all].sort().join() === [...sides].sort().join(), all);
    const f = await floors(c.page, '[data-testid="sides-list"]');
    ok(`390 ${theme}: the floors, and no sideways scroll`, !f.small.length && !f.tiny.length && (await sideways(c.page)) <= 1, [...f.small, ...f.tiny].slice(0, 4).join(" · "));
    ok(`390 ${theme}: a side he cannot read is not said to have played nothing`, (await inner(c.page, "sides-list-record-U16B")).trim() === UNREAD, await inner(c.page, "sides-list-record-U16B"));
    await tid(c.page, "sides-list-U16B").click({ timeout: 5000 });
    await afterReads(c.page, 1500);
    ok(`390 ${theme}: ...and nor does its page`, await flat(c.page, "team-now-none") === "No match of this side that you can see is being played now."
      && await flat(c.page, "team-record-none") === `${UNREAD} to count yet.` && (await flat(c.page, "team-results-none")).startsWith("No completed match of this side's that you can see. "),
      await flat(c.page, "team-page"));
    await c.page.goBack();
    await afterReads(c.page, 1200);
    if (await drawn(c.page, "sides-list-all")) await tid(c.page, "sides-list-all").click({ timeout: 5000 });
    await tid(c.page, "sides-list-1XI").click({ timeout: 5000 });
    await afterReads(c.page, 1200);
    ok(`390 ${theme}: a row opens that side's page, by its address`, pathOf(c.page) === ADDRESS && await drawn(c.page, "team-page"), pathOf(c.page));
    ok(`390 ${theme}: no page errors`, c.errors.length === 0, c.errors.slice(0, 3).join(" | "));
    await c.ctx.close();
  }
  const hers = (await q(`select a.team_code from role_assignment a join app_user u on u.id = a.person_id where u.email = $1 and a.school_id = $2 and a.team_code is not null`, [HEAD, HIL])).map((r) => r.team_code);
  for (const theme of ["floodlit", "daylight"]) {
    const d = await open({ width: 1366, height: 900, theme });
    let broken = true;
    await d.page.route(/\/api\/read\/side_season\?.*teamCode=U13A/, (route) => (broken
      ? route.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ error: "boom" }) }) : route.continue()));
    ok(`1366 ${theme}: the director opens Team`, await signIn(d.page, HEAD) && await go(d.page, "squad"));
    await afterReads(d.page, 1500);
    const all = await rowsOn(d.page);
    ok(`1366 ${theme}: every side of the school, with no button to open them`, [...all].sort().join() === [...sides].sort().join() && !(await drawn(d.page, "sides-list-all")), all);
    ok(`1366 ${theme}: ...the side she holds herself first (${hers.join() || "none"}), then the rest in sheet order`, all.join() === [...hers, ...["1XI", "U16B", "U13A"].filter((t) => !hers.includes(t))].join(), all);
    ok(`1366 ${theme}: a side whose season did not load says so, and the others stand`, /Couldn't load its season/.test(await inner(d.page, "sides-list-record-U13A"))
      && (await inner(d.page, "sides-list-record-1XI")).startsWith(recordWords(counted)), await flat(d.page, "sides-list"));
    broken = false;
    await tid(d.page, "sides-list-retry").click({ timeout: 5000 });
    await afterReads(d.page, 1200);
    ok(`1366 ${theme}: ...and Try again reads it`, (await inner(d.page, "sides-list-record-U13A")).trim() === UNREAD && !(await drawn(d.page, "sides-list-retry")), await inner(d.page, "sides-list-record-U13A"));
    ok(`1366 ${theme}: ...she reads the match of the side the coach cannot`, (await inner(d.page, "sides-list-record-U16B")).startsWith("Won 1, lost 0"), await inner(d.page, "sides-list-record-U16B"));
    const f = await floors(d.page, '[data-testid="os-main"]');
    ok(`1366 ${theme}: the floors, and no sideways scroll`, !f.small.length && !f.tiny.length && (await sideways(d.page)) <= 1, [...f.small, ...f.tiny].slice(0, 4).join(" · "));
    ok(`1366 ${theme}: no page errors`, d.errors.length === 0, d.errors.slice(0, 3).join(" | "));
    if (SHOTS) await d.page.screenshot({ path: `${SHOTS}/sides-list-1366-${theme}.png` });
    await d.ctx.close();
  }

  group("5 · Squad at a desk: the panel offers a second try at the skills");
  {
    const c = await open({ width: 1366, height: 900 });
    let broken = true;
    await c.page.route(/\/api\/read\/skills(\?|$)/, (route) => (broken
      ? route.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ error: "boom" }) }) : route.continue()));
    await signIn(c.page, COACH);
    await go(c.page, "squad");
    await c.page.locator('[data-testid^="squad-open-"]').first().click({ timeout: 6000 });
    await tid(c.page, "player-page-skills-read-state").waitFor({ timeout: 8000 }).catch(() => {});
    ok("the skills read failed: the panel says so, with a way to ask again", /Couldn't load skills assessments/.test(await inner(c.page, "player-page-skills-read-state")) && await drawn(c.page, "player-page-skills-read-state-retry"));
    broken = false;
    await tid(c.page, "player-page-skills-read-state-retry").click({ timeout: 5000 });
    await afterReads(c.page, 1500);
    ok("...and it works: his panel still open, the failure gone", await drawn(c.page, "player-page") && !/Couldn't load/.test(await inner(c.page, "player-page-skills")), await flat(c.page, "player-page-skills"));
    ok("...with no page errors", c.errors.length === 0, c.errors.slice(0, 3).join(" | "));
    await c.ctx.close();
  }
} catch (e) {
  fail++;
  console.log("  ✗ the walk stopped:", e?.stack || e);
} finally {
  for (const x of all) await x.close().catch(() => {});
  await browser.close().catch(() => {});
  await pool.end().catch(() => {});
  web.close();
  apiProc.kill();
}
if (apiErr.length && fail) console.log(apiErr.join("").slice(-1500));
console.log(`\n${"─".repeat(52)}\nBROWSER TEAM PAGE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
