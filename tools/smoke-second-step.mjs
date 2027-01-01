#!/usr/bin/env node
/**
 * The second sign-in step on the wire (db/209, services/api/auth/second-step.mjs):
 * every answer says the state, and what the step kept shut.
 *
 * Each GET route the server mounts (tools/mounted-routes.mjs, and every read
 * and export by name) is asked by each role the step is asked of, three times:
 * with the step on nowhere, on but not passed, and passed.
 *
 *   on nowhere   no header, no new word anywhere.
 *   not passed   the state on every answer that ran as the caller. Where the
 *                step kept something shut, the route is on the list in
 *                tools/second-step-covered.json, which names each capability;
 *                the browser walk reads it for the component that draws it. A
 *                refusal says second_step_needed only where something was kept
 *                shut, and any other refusal is the one given with the step off.
 *   the same for a child with a record and one without: the routes that guard
 *                something are asked about two boys before either has a record,
 *                and again when one has one of every kind. Not passed, the
 *                headers, the status and the answer are the same both times.
 *   passed       nothing kept shut, and each route on the list answers as it did at first.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-second-step.mjs            compare with the list
 *   node tools/smoke-second-step.mjs --write    write the list again (components kept)
 */
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { mountedRoutes } from "./mounted-routes.mjs";
import { runAsPrincipal, mintToken } from "../services/api/auth/auth-db.mjs";
import { GUARDED } from "../services/api/auth/second-step-routes.mjs";
import { verifyToken, principalFromClaims, withPrincipal, ANON } from "../services/api/auth/auth.mjs";

const PORT = port(8871);
const BASE = `http://127.0.0.1:${PORT}`;
const SECRET = "smoke-second-step-walk";
const LIST = new URL("./second-step-covered.json", import.meta.url);
const HIL = "11111111-1111-1111-1111-111111111111";
const NOBODY = "00000000-0000-0000-0000-000000000000";
const PILLAY = "aaaaaaaa-0000-0000-0000-000000000005";
const STATE = "scrbrd-second-step", COVERED = "scrbrd-covered";

/** The GET routes that answer without asking the database as the caller. The demo's is the login page's own: nobody is signed in. */
const UNASKED = ["/api/demo/match", "/api/schools", "/api/join/:id", "/api/import/:id/template"];

let pass = 0, fail = 0;
const ok = (n, c, detail = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, detail ? `\n      ${String(detail).slice(0, 1500)}` : ""); } };
const group = (t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: SECRET },
  stdio: ["ignore", "ignore", "pipe"],
});
const serverErr = [];
server.stderr.on("data", (d) => serverErr.push(d.toString()));

const api = async (path, { method = "GET", token, body, key } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(key ? { "idempotency-key": key } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* a file */ }
  return { status: res.status, body: parsed, text, headers: res.headers,
           state: res.headers.get(STATE), covered: (res.headers.get(COVERED) ?? "").split(",").filter(Boolean) };
};
const login = async (email) => (await api("/api/auth/dev-login", { method: "POST", body: { email, deviceId: "device-second-step" } })).body?.token;

const owner = new pg.Pool({ connectionString: ownerUrl() });
const q = async (t, p) => (await owner.query(t, p)).rows;
const app = new pg.Pool({ connectionString: appUrl(), max: 1 });

const switchOn = async () => { await q(`insert into second_step_switch (school_id) values ($1), (null)`, [HIL]); };
const switchOff = async () => { await q(`delete from second_step_switch`); };
/** Every session of the people walked: passed now, by key, or not passed. */
const step = async (users, passed) => {
  await q(`update auth_session set step_at = ${passed ? "now()" : "null"}, step_by = ${passed ? "'key'" : "null"} where user_id = any($1::uuid[])`, [users]);
};

try {
  for (let i = 0; i < 80; i++) {
    try { if ((await api("/api/health")).body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }

  // ── One of each role the step is asked of, and three it is not ──
  const id = Object.fromEntries((await q(`select email, id from app_user`)).map((r) => [r.email, r.id]));
  const [{ id: SPORTS }] = await q(`insert into app_user (name, email, role, school_id) values ('Walk Sportsadmin', 'sportsadmin.walk@example.invalid', 'sportsadmin', '${HIL}') returning id`);
  await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'sportsadmin', $2)`, [SPORTS, HIL]);
  const ROLES = {
    dso: "dso@example.invalid", principal: "principal@example.invalid", schooladmin: "registrar@example.invalid",
    directorofsport: "sarah@example.invalid", medical: "medical@example.invalid", sportsadmin: "sportsadmin.walk@example.invalid",
    competitionadmin: "league@example.invalid", platformadmin: "platform@example.invalid", superadmin: "owner@example.invalid",
  };
  const NOT_ASKED = { coach: "coach@example.invalid", guardian: "parent@example.invalid", player: "pillay@example.invalid" };
  id["sportsadmin.walk@example.invalid"] = SPORTS;
  const token = {};
  for (const [k, email] of Object.entries({ ...ROLES, ...NOT_ASKED })) token[k] = await login(email);
  ok("everybody signs in", Object.values(token).every(Boolean));
  // Asked of, less the exempt: the roles above are the whole of that list.
  const asked = (await q(`select distinct role from role_capability where second_step and not second_step_exempt(role) order by role`)).map((r) => r.role);
  ok("the roles walked are every role the step is asked of", asked.join() === Object.keys(ROLES).sort().join(), asked.join());
  const people = Object.values(ROLES).map((e) => id[e]);

  // ── Two boys in one side, each with a parent, and no record of either ──
  const boys = (await q(`insert into player (school_id, team_code, full_name, playing_role, born) values ($1, '1XI', 'Walk Hasone', 'batter', '2010-03-01'), ($1, '1XI', 'Walk Hasnone', 'batter', '2010-03-01') returning id`, [HIL])).map((r) => r.id);
  const [HAS, HASNOT] = boys;
  /** @type {{ assignment: string, link: string, person: string }[]} */
  const parents = [];
  for (const boy of boys) {
    const [{ id: person }] = await q(`insert into app_user (name, email, role, school_id) values ('Walk Parent', $1, 'guardian', $2) returning id`, [`walk-parent-${boy}@example.invalid`, HIL]);
    const [{ id: assignment }] = await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'guardian', $2) returning id`, [person, HIL]);
    const [{ id: link }] = await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at)
                                    values ($1, $2, 'parent', 'verified', $3, now(), 'granted', 'popia-2026-01', now()) returning id`, [assignment, boy, id[ROLES.schooladmin]]);
    parents.push({ assignment, link, person });
  }
  const passkeys = () => q(`with k as (insert into second_step_key (person_id) select unnest($1::uuid[]) returning id, person_id)
           insert into second_step_confirmation (key_id, role, school_id)
           select k.id, a.role, a.school_id from k join role_assignment a on a.person_id = k.person_id and a.active`, [people]);
  /** @type {Record<string, { role: string, route: string, path: string, status: number, covered: string[], state: string | null, text: string }>} */
  const bare = {};
  /** The routes that guard something and need no record's own id, about each boy, as each role. @param {Record<string, any>} into */
  const askAboutBoys = async (into) => {
    const paths = Object.keys(GUARDED).filter((r) => !/concerns|shares\/|export/.test(r)).flatMap((route) => {
      const at = route.startsWith("/api/players/") ? boys : route.startsWith("/api/auth/users/") ? [parents[0].person] : [HIL];
      const urls = route.includes(":id") ? at.map((v) => route.replace(":id", v)) : [route, ...boys.map((b) => `${route}?playerId=${b}&schoolId=${HIL}`)];
      return urls.map((path) => ({ route, path }));
    });
    await Promise.all(Object.keys(ROLES).map(async (role) => { for (const p of paths) into[`${role} ${p.path}`] = { role, ...p, ...(await api(p.path, { token: token[role] })) }; }));
  };
  await passkeys();
  await switchOn();
  await askAboutBoys(bare);
  await switchOff();
  await q(`update second_step_confirmation set ended_at = now()`);
  await q(`update second_step_key set ended_at = now()`);

  // ── Something behind each door ──
  {
    const by = id[ROLES.schooladmin], p = parents[0];
    const [{ id: injury }] = await q(`insert into injury (school_id, player_id, injury_type, severity, date_injured, phase, restricted, notes) values ($1, $2, 'Invented strain', 'moderate', sa_today(), 'cleared', false, 'An invented note.') returning id`, [HIL, HAS]);
    await q(`insert into injury_review (school_id, player_id, injury_id, reviewed_by, phase_after, restricted_after, note) values ($1, $2, $3, $4, 'cleared', false, 'An invented review.')`, [HIL, HAS, injury, id[ROLES.medical]]);
    await q(`insert into development_note (player_id, school_id, author_id, body) values ($1, $2, $3, 'An invented note.')`, [HAS, HIL, id[NOT_ASKED.coach]]);
    await q(`insert into disciplinary_record (player_id, school_id, body, recorded_by) values ($1, $2, 'An invented matter.', $3)`, [HAS, HIL, id[ROLES.directorofsport]]);
    await q(`insert into player_never_public (player_id, reason, set_on, set_by) values ($1, 'An invented reason.', sa_today(), $2)`, [HAS, id[ROLES.dso]]);
    await q(`insert into player_scouting_consent (player_id, consent_state, decided_by) values ($1, 'withdrawn', $2)`, [HAS, by]);
    await q(`insert into passport_consent (player_id, to_school_id, granted_by) select $1, id, $2 from school where id <> $3 and kind = 'school' limit 1`, [HAS, p.person, HIL]);
    for (const t of ["health_monitoring_consent", "public_name_consent"])
      await q(`insert into ${t} (player_id, given_by, giver_assignment_id, giver_link_id, version, given_on, recorded_by) values ($1, 'guardian', $2, $3, 'walk-1', sa_today(), $4)`, [HAS, p.assignment, p.link, by]);
    await q(`insert into guardian_link_ending (link_id, assignment_id, player_id, school_id, guardian_id, kind, reason, ended_by, ends_on) values ($1, $2, $3, $4, $5, 'office', 'An invented reason, for this walk.', $6, sa_today() + 30)`, [p.link, p.assignment, HAS, HIL, p.person, by]);
    const raised = await api("/api/safeguarding/concerns", { method: "POST", token: token.dso, body: { schoolId: HIL, aboutKind: "child", nature: ["other"], certainty: "suspicion", howLearned: "told", subjectPlayerId: HAS,
      account: "An invented concern about the one boy, for this walk alone, long enough to be taken." } });
    ok("the one boy has a record of every kind", raised.status === 200, raised.text);
  }
  const concern = await api("/api/safeguarding/concerns", { method: "POST", token: token.guardian, body: {
    schoolId: HIL, aboutKind: "child", nature: ["other"], certainty: "suspicion", howLearned: "told", subjectPlayerId: PILLAY,
    account: "An invented concern, raised for this walk alone, long enough to be taken." } });
  ok("a concern is raised", concern.status === 200, concern.text);
  const [{ id: CONCERN }] = await q(`select id from safeguarding_concern limit 1`);
  const share = await api(`/api/safeguarding/concerns/${CONCERN}/shares`, { method: "POST", token: token.dso, body: {
    withPersonId: id[ROLES.directorofsport], what: ["summary"], openUntil: new Date(Date.now() + 86400000).toISOString(), reason: "An invented reason, for this walk alone" } });
  ok("...and shared", share.status === 200, share.text);
  // Somebody the officer has stopped (db/251), so that her list of them has a row to keep shut.
  await q(`insert into safeguarding_suspension (person_id, school_id, held_at, set_by, notice_id) select u.id, $1, $1, $2, gen_random_uuid() from app_user u where u.email = 'watcher@example.invalid'`, [HIL, id[ROLES.dso]]);
  const [{ id: MATCH }] = await q(`select id from match order by id limit 1`);
  // Hilton organises the competition, the league's administrator runs it, and the matter is filed at a match in it.
  await q(`update role_assignment set active = false where person_id = $1`, [id[ROLES.competitionadmin]]);
  await q(`insert into role_assignment (person_id, role, school_id) values ($1, 'competitionadmin', $2)`, [id[ROLES.competitionadmin], HIL]);
  await q(`update competition set school_id = $1`, [HIL]);
  await q(`update match set competition_id = (select id from competition order by id limit 1) where id = $1`, [MATCH]);
  // An innings opened there, so the ground's names are looked for.
  await q(`insert into ball_event (match_id, school_id, seq, epoch, innings, scorer_user_id, device_id, idempotency_key, client_seq, client_ts, kind, payload)
           values ($1, $2, 1, 1, 0, $3, 'device-second-step', 'walk-innings', 1, now(), 'innings_start', $4)`,
          [MATCH, HIL, id["scorer@example.invalid"], { battingTeam: "Walk XI", bowlingTeam: "Other XI", overs: 20, squad: [PILLAY] }]);
  for (const key of ["workload_monitoring", "opposition"])
    await q(`insert into feature_grant (key, school_id, granted, note) values ($1, $2, true, 'granted for this walk alone') on conflict do nothing`, [key, HIL]);
  const filed = await api(`/api/players/${PILLAY}/discipline`, { method: "POST", token: token.directorofsport, body: { body: "An invented matter, for this walk alone.", matchId: MATCH } });
  ok("a matter is filed", filed.status === 200, filed.text);
  await q(`update injury set next_review_on = sa_today() - 1`);
  await q(`insert into injury_review (school_id, player_id, injury_id, reviewed_by, phase_after, restricted_after, rtw_date_after, next_review_on, note)
           select school_id, player_id, id, $1, coalesce(phase, 'rehab'), true, coalesce(rtw_date, sa_today() + 20), sa_today() + 7, 'An invented review.' from injury limit 1`, [id[ROLES.medical]]);
  await q(`insert into pupil_claim (user_id, school_id, typed_name, said_under_18_on) values ($1, $2, 'Walk Pupil', sa_today())`, [id["mate@example.invalid"], HIL]);
  await q(`insert into role_request (person_id, role, school_id) values ($1, 'coach', $2)`, [id["mate@example.invalid"], HIL]);
  await q(`insert into player_never_public (player_id, reason, set_on, set_by) values ($1, 'An invented reason.', sa_today(), $2)`, [PILLAY, id[ROLES.dso]]);

  const some = async (t, n = 3) => (await q(`select id from ${t} order by id limit ${n}`)).map((r) => r.id);
  /** What stands in a route's :id, by the segment before it. */
  const IDS = {
    matches: await some("match", 4), schools: [HIL], competitions: await some("competition"), grounds: await some("ground", 1),
    players: (await q(`select distinct player_id as id from injury order by 1`)).map((r) => r.id),
    users: [id["mate@example.invalid"], id[NOT_ASKED.guardian], id[NOT_ASKED.coach]], register: [HIL], "family-list": [HIL], "parent-links": [HIL],
    concerns: [CONCERN], shares: [share.body?.id ?? NOBODY], "contact-parent": [PILLAY], pages: ["1"],
  };
  const resources = (await api("/api/health")).body?.read ?? [];
  const QUERIES = (() => {
    const all = new URLSearchParams({ matchId: MATCH, playerId: PILLAY, schoolId: HIL, competitionId: IDS.competitions[0], teamCode: "1XI", test: "beep", on: "2026-10-10", date: "2026-10-10", from: "2026-10-01", to: "2026-10-31", ids: IDS.matches.join(), org: HIL,
                                      personId: id[NOT_ASKED.coach], tripId: NOBODY, injuryId: "cccccccc-0000-0000-0000-000000000001" });
    return ["", `?${all}`];
  })();
  /** @type {{ route: string, paths: string[] }[]} */
  const routes = [];
  for (const r of mountedRoutes({ id: ":id", resources: [] })) {
    if (r.method !== "GET" || r.path === "/api/health") continue;
    const route = r.path.replace(/\(\?*:?[^()]*\)/g, ":id").replace(/^\/api\/import\/players\/template$/, "/api/import/:id/template");
    if (routes.some((x) => x.route === route)) continue;
    let paths = [route];
    while (paths[0].includes(":id")) paths = paths.flatMap((p) => {
      const before = p.slice(0, p.indexOf("/:id")).split("/").pop() ?? "";
      return (IDS[before] ?? [NOBODY]).map((v) => p.replace(":id", v));
    });
    routes.push({ route, paths: [...paths, paths[0] + QUERIES[1]] });
  }
  for (const r of resources) for (const door of ["read", "export"])
    routes.push({ route: `/api/${door}/${r}`, paths: (door === "read" ? QUERIES : QUERIES.slice(1)).map((s) => `/api/${door}/${r}${s}`) });
  ok("the routes are read out of the server", routes.length > 200, routes.length);

  /** Every route, as every role. "role route path" → what came back. */
  const walk = async (only = routes) => {
    const got = new Map();
    await Promise.all(Object.keys(ROLES).map(async (role) => {
      for (const { route, paths } of only) for (const path of paths) got.set(`${role} ${path}`, { role, route, path, ...(await api(path, { token: token[role] })) });
    }));
    return got;
  };
  const say = (rows) => rows.slice(0, 12).map((r) => `${r.role} ${r.path} → ${r.status} ${r.state ?? "-"} [${r.covered}] ${r.text.slice(0, 80)}`).join("\n      ");

  group("On nowhere: not a header, not a word");
  const off = await walk();
  {
    const all = [...off.values()];
    ok("no answer carries either header, nor names it", !all.some((r) => r.state || r.covered.length || /second/.test(r.headers.get("access-control-expose-headers") ?? "")),
       say(all.filter((r) => r.state)));
    ok("nobody is told second_step_needed", !all.some((r) => /second_step/.test(r.text)));
    ok("some routes answer and some refuse, so the walk is one", all.filter((r) => r.status === 200).length > 500 && all.filter((r) => r.status === 403 || r.status === 404).length > 50);
  }

  group("On, and not passed: the state, and what was kept shut");
  await passkeys();
  await switchOn();
  const stale = [...(await walk()).values()];
  /** @type {Record<string, { covered: Set<string>, roles: Set<string> }>} */
  const found = {};
  for (const r of stale) if (r.covered.length) {
    found[r.route] ??= { covered: new Set(), roles: new Set() };
    r.covered.forEach((c) => found[r.route].covered.add(c));
    found[r.route].roles.add(r.role);
  }
  {
    const silent = routes.map((r) => r.route).filter((route) => !stale.some((r) => r.route === route && r.state));
    console.log(`  ${stale.length} answers from ${routes.length} routes; ${Object.keys(found).length} kept something shut`);
    ok("the state is never anything but stale", stale.every((r) => r.state === null || r.state === "stale"));
    // A route that never runs as the caller has nothing to say, and is named here.
    const unasked = silent.filter((s) => !s.startsWith("/api/export/"));
    ok("every other route that this walk reaches says it", unasked.join() === UNASKED.join(), unasked.join(", "));
    // A file refused before anything ran as the caller: the name alone is what refused it.
    ok("...but the files nobody may take", silent.filter((s) => s.startsWith("/api/export/")).every((s) => stale.filter((r) => r.route === s).every((r) => r.status !== 200)));
    ok("both headers are named for another origin's page", stale.filter((r) => r.state).every((r) =>
      [STATE, COVERED, "content-disposition", "x-scrbrd-rows"].every((h) => (r.headers.get("access-control-expose-headers") ?? "").includes(h))));
    const caps = new Set((await q(`select distinct capability from role_capability where second_step`)).map((r) => r.capability));
    ok("only a capability the step is asked for is named", stale.every((r) => r.covered.every((c) => caps.has(c))));
    const refused = stale.filter((r) => r.status === 403 || r.status === 404);
    const needed = stale.filter((r) => r.body?.error === "second_step_needed");
    ok("a refusal with something kept shut says second_step_needed, 403, and nothing else",
       refused.filter((r) => r.covered.length).every((r) => r.status === 403 && r.text === `{"error":"second_step_needed"}`), say(refused.filter((r) => r.covered.length && r.body?.error !== "second_step_needed")));
    ok("...and some were", needed.length > 0);
    ok("second_step_needed is said only with something kept shut", needed.every((r) => r.covered.length));
    const changed = stale.filter((r) => { const was = off.get(`${r.role} ${r.path}`); return !r.covered.length && (r.status !== was.status || (r.status >= 400 && r.text !== was.text)); });
    ok("with nothing kept shut, every route answers as it did, refusals to the letter", changed.length === 0, say(changed));
    console.log("  told second_step_needed:", [...new Set(needed.map((r) => r.route))].join(", "));
  }

  group("A child with a record, and one without: one answer");
  {
    /** @type {typeof bare} */
    const now = {};
    await askAboutBoys(now);
    const pairs = Object.keys(bare).map((k) => [bare[k], now[k]]);
    ok("asked of enough", pairs.length > 300, pairs.length);
    const heads = pairs.filter(([a, b]) => a.status !== b.status || a.state !== b.state || a.covered.join() !== b.covered.join());
    ok("before he had one and after: the same status, state and covered, on every route", heads.length === 0, say(heads.map(([, b]) => b)));
    const twins = Object.keys(now).filter((k) => k.includes(HAS)).map((k) => [now[k], now[k.replaceAll(HAS, HASNOT)]]);
    ok("he and the other boy: the same status, state and covered, on every route", twins.length > 100 && twins.every(([a, b]) => a.status === b.status && a.state === b.state && a.covered.join() === b.covered.join()));
    const words = pairs.filter(([a, b]) => a.text !== b.text);
    // What the step never asks for may differ: how fit a boy is (medical.status.read), which is what an injury's
    // bare row, a roster's fitness and the counts are; a family's scouting decision, to staff who hold scouting; and the
    // log of what this walk itself did.
    const OPEN = ["/api/read/access_log", "/api/read/injuries", "/api/read/players", "/api/read/notifications", "/api/read/summary", "/api/read/scouting_consent"];
    ok("...and the same answer, but for what the step does not ask for", words.every(([, b]) => OPEN.includes(b.route)), say(words.map(([, b]) => b).filter((b) => !OPEN.includes(b.route))));
    // Every guarded table a policy or a masking view reads has a row, so a route that covers one would have been seen to.
    ok("nothing was kept shut that a route is not listed for", !/does not name/.test(serverErr.join("")), [...new Set(serverErr.join("").match(/second step: GET .*/g) ?? [])].join("\n      "));
    ok("every route that is listed kept something shut", Object.keys(GUARDED).sort().join() === Object.keys(found).sort().join(), Object.keys(GUARDED).filter((r) => !found[r]).join());
  }

  group("The list the covered screens are drawn from");
  {
    const had = (() => { try { return JSON.parse(readFileSync(LIST, "utf8")); } catch { return { routes: [] }; } })();
    const now = Object.keys(found).sort().map((route) => ({
      route, covered: [...found[route].covered].sort(), roles: [...found[route].roles].sort(),
      component: had.routes.find((/** @type {any} */ r) => r.route === route)?.component ?? null }));
    if (process.argv.includes("--write")) {
      writeFileSync(LIST, `{\n  "about": ${JSON.stringify("Each GET route that kept something shut for a person who has not passed the second sign-in step (db/209): the capabilities, the roles it happened to, and the component that says so on the screen (null until one does). Written by tools/smoke-second-step.mjs --write; the walk fails when it differs.")},\n  "routes": [\n${now.map((r) => `    ${JSON.stringify(r)}`).join(",\n")}\n  ]\n}\n`);
      console.log(`  written: ${now.length} routes`);
    }
    const line = (/** @type {any} */ r) => `${r.route} [${r.covered}] (${r.roles})`;
    const want = process.argv.includes("--write") ? now.map(line) : had.routes.map(line);
    const got = now.map(line);
    ok("every route that kept something shut is on the list, with what", got.every((l) => want.includes(l)), got.filter((l) => !want.includes(l)).join("\n      "));
    ok("...and nothing on the list has stopped", want.every((/** @type {string} */ l) => got.includes(l)), want.filter((/** @type {string} */ l) => !got.includes(l)).join("\n      "));
  }

  group("Not asked: a coach, a parent and a pupil at the same school");
  for (const k of Object.keys(NOT_ASKED)) for (const path of ["/api/session", "/api/read/injuries", "/api/read/players", "/api/safeguarding/inbox"]) {
    const r = await api(path, { token: token[k] });
    ok(`the ${k}'s ${path} says nothing of it`, r.state === null && !r.covered.length && !/second_step/.test(r.text), r.text.slice(0, 200));
  }

  group("Two people in turn on one connection, an error mid-way, a refusal, and nobody");
  {
    const bearer = async (email) => `Bearer ${await mintToken(app, SECRET, { userId: id[email], deviceId: "device-second-step" })}`;
    const asks = `select app_can('discipline.read', $1) as ok, pg_backend_pid() as pid`;
    /** Run as the bearer, and hand back the principal the request ran as. */
    const run = async (b, fn) => {
      /** @type {any} */ let who = null, out = null, err = null;
      try { out = await runAsPrincipal(app, SECRET, b, async (c, p) => { who = p; return fn(c); }); } catch (e) { err = e; }
      return { step: who?.step, out, err };
    };
    const office = await bearer(ROLES.schooladmin), coach = await bearer(NOT_ASKED.coach);
    const one = async (c) => (await c.query(asks, [HIL])).rows[0];
    const a = await run(office, one), b = await run(coach, one), c = await run(office, async (cl) => cl.query("select 1"));
    ok("all on one connection", a.out.pid === b.out.pid);
    ok("the first: stale, discipline.read kept shut", a.out.ok === false && a.step?.state === "stale" && a.step.covered.join() === "discipline.read", JSON.stringify(a.step));
    ok("the second, on the same connection: nothing at all", b.step === undefined && b.out.ok === false, JSON.stringify(b.step));
    ok("the first again, asking nothing: stale, and nothing left over", c.step?.state === "stale" && c.step.covered.length === 0);
    const thrown = await run(office, async (cl) => { await one(cl); throw Object.assign(new Error("no_such_thing"), { status: 404 }); });
    ok("an error thrown by the route after it asked keeps the note", thrown.err?.message === "no_such_thing" && thrown.step.covered.join() === "discipline.read", JSON.stringify(thrown.step));
    const sql = await run(office, async (cl) => { await one(cl); await cl.query("select 1/0"); });
    ok("an error raised by the database is still itself, with the state", sql.err?.code === "22012" && sql.step.state === "stale");
    ok("...and what was kept shut, though the transaction is gone", sql.step.covered.join() === "discipline.read", JSON.stringify(sql.step));
    const swallowed = await run(office, async (cl) => { try { await cl.query("select 1/0"); } catch { /* the route's own business */ } return "answered"; });
    ok("a route that answers over a database error answers as before", swallowed.out === "answered" && !swallowed.err, swallowed.err?.message);
    const clean = await run(coach, one);
    ok("...and the connection is clean after all of it", clean.step === undefined && !clean.err);
    const cl = await app.connect();
    try {
      await withPrincipal(cl, ANON, async (x) => x.query(asks, [HIL]));
      ok("nobody: nothing is put on the shared principal", Object.keys(ANON).sort().join() === "deviceId,userId" && Object.isFrozen(ANON));
      const p = principalFromClaims(verifyToken(office.slice(7), SECRET));
      await withPrincipal(cl, p, async (x) => x.query(asks, [HIL]));
      const later = (await cl.query(`select current_setting('app.step_covered', true) as c, current_setting('app.second_step', true) as s`)).rows[0];
      ok("nothing is left on the connection", !later.c && !later.s, JSON.stringify(later));
    } finally { cl.release(); }
    const both = await Promise.all(Array.from({ length: 40 }, (_, i) => api("/api/read/disciplinary_records", { token: i % 2 ? token.schooladmin : token.coach })));
    ok("forty at once, two people: each answer its own", both.every((r, i) => (i % 2 ? r.state === "stale" : r.state === null && !r.covered.length)));
  }

  group("A refusal the database raises (a row policy) says it was the step");
  {
    const post = () => api(`/api/players/${PILLAY}/discipline`, { method: "POST", token: token.directorofsport, body: { body: "An invented matter, for this walk alone." } });
    const no = await post();
    ok("a matter filed without the step: second_step_needed, and what for", no.status === 403 && no.text === `{"error":"second_step_needed"}` && no.covered.some((c) => c.startsWith("discipline.")), `${no.status} ${no.text} [${no.covered}]`);
    const never = await api(`/api/players/${PILLAY}/discipline`, { method: "POST", token: token.coach, body: { body: "An invented matter, for this walk alone." } });
    ok("one the step is not asked of is refused as before, or files", never.state === null && !/second_step/.test(never.text), never.text);
    await step(people, true);
    const yes = await post();
    ok("passed: it is filed", yes.status === 200 || yes.status === 201, `${yes.status} ${yes.text}`);
    await step(people, false);
  }

  group("A keyed write refused by the step is asked afresh once it is passed");
  {
    const path = `/api/auth/users/${id["mate@example.invalid"]}/disable`, body = { reason: "An invented reason, for this walk." }, key = "walk-second-step-1";
    const no = await api(path, { method: "POST", token: token.schooladmin, body, key });
    ok("not passed: second_step_needed", no.status === 403 && no.text === `{"error":"second_step_needed"}` && no.covered.length > 0, `${no.status} ${no.text} [${no.covered}]`);
    ok("...with no receipt kept", (await q(`select 1 from request_replay where key = $1`, [key])).length === 0);
    await step(people, true);
    const yes = await api(path, { method: "POST", token: token.schooladmin, body, key });
    ok("passed: the same key does it", yes.status === 200 && yes.state === "fresh" && !yes.headers.get("idempotent-replayed"), `${yes.status} ${yes.text}`);
    await q(`update app_user set active = true where id = $1`, [id["mate@example.invalid"]]);
  }

  group("Passed: nothing is kept shut, and each of those routes answers as with the step off");
  {
    const fresh = [...(await walk(routes.filter((r) => found[r.route]))).values()];
    ok("the state is fresh, and nothing kept shut", fresh.every((r) => (r.state === null || r.state === "fresh") && !r.covered.length), say(fresh.filter((r) => r.covered.length || (r.state && r.state !== "fresh"))));
    const changed = fresh.filter((r) => r.status !== off.get(`${r.role} ${r.path}`).status);
    ok("every status is what it was", changed.length === 0, say(changed));
    const was = new Map(stale.map((r) => [`${r.role} ${r.path}`, r]));
    // Asked for the step first, she may still be refused for something else; but never for what another part of the request met.
    const twice = fresh.map((r) => was.get(`${r.role} ${r.path}`)).filter((r) => r?.body?.error === "second_step_needed");
    ok("a refusal says the step only for what that route itself asks", twice.length > 0 && twice.every((r) => r.covered.every((c) => GUARDED[r.route].covers.includes(c))), say(twice));
  }

  group("Off again");
  await switchOff();
  const last = await api("/api/read/injuries", { token: token.schooladmin });
  ok("no header", last.status === 200 && last.state === null && last.headers.get("access-control-expose-headers") === "content-disposition, x-scrbrd-rows");
} catch (e) {
  fail++;
  console.error("walk failed:", e, serverErr.join("").slice(-1500));
} finally {
  server.kill("SIGTERM");
  await owner.end();
  await app.end();
}
console.log(`\n${"─".repeat(52)}\nSECOND STEP: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
