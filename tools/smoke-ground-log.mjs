#!/usr/bin/env node
/**
 * The ground staff's log at the API (docs/design/GROUND_STAFF.md slice 2; db/231): written by him, read by the
 * director by name, entered for him by the office, undone until midnight and corrected after it, and refused to a
 * parent, a pupil and the visiting school. The screens are tools/smoke-browser-ground-log.mjs.
 *
 *   node tools/run-smoke-api.mjs ground-log
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";

const PORT = port(8897);
const BASE = `http://127.0.0.1:${PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111", WES = "22222222-2222-2222-2222-222222222222";
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${d}` : ""); } };
const group = (t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key" },
  stdio: ["ignore", "pipe", "pipe"],
});
const serverErr = [];
server.stderr.on("data", (d) => serverErr.push(d.toString()));
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (text, params) => (await pool.query(text, params)).rows;
async function api(path, token, body) {
  const r = await fetch(BASE + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const signIn = async (email) => (await api("/api/auth/dev-login", null, { email, deviceId: "ground-log" })).body?.token;

try {
  for (let i = 0; i < 60; i++) {
    try { if ((await (await fetch(`${BASE}/api/health`)).json()).db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  const [{ id: ground }] = await q(`insert into ground (school_id, name) values ($1, 'Log API Oval') returning id`, [HIL]);
  const person = async (school, email, name, role) => {
    const [{ id }] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, $3, $4) returning id`, [school, email, name, role]);
    await q(`insert into role_assignment (person_id, role, school_id) values ($1, $2, $3)`, [id, role, school]);
    return id;
  };
  const hisId = await person(HIL, "log.ground@example.invalid", "Log API Groundsman", "facilities");
  await person(HIL, "log.office@example.invalid", "Log API Office", "sportsadmin");
  await person(WES, "log.visitor@example.invalid", "Log API Visiting Director", "directorofsport");
  const him = await signIn("log.ground@example.invalid"), office = await signIn("log.office@example.invalid"), director = await signIn("sarah@example.invalid");
  const outside = { "a parent": await signIn("parent@example.invalid"), "a pupil": await signIn("pillay@example.invalid"), "the home coach": await signIn("coach@example.invalid"),
    "the visiting coach": await signIn("coach.wes@example.invalid"), "the visiting director": await signIn("log.visitor@example.invalid") };
  ok("everybody signs in", [him, office, director, ...Object.values(outside)].every(Boolean));
  const log = (token, body, g = ground) => api(`/api/grounds/${g}/work`, token, { key: randomUUID(), heldMs: 0, ...body });
  const reads = async (token) => (await api(`/api/ground-work?groundId=${ground}`, token)).body?.entries ?? [];
  const record = async () => (await q(`select roller, last_rolled::text, last_mown::text from ground_condition where ground_id = $1`, [ground]))[0] ?? null;
  const [{ today }] = await q(`select sa_today()::text as today`);

  group("He records what he did, and a resend is one row");
  const roll = randomUUID();
  const first = await log(him, { key: roll, kind: "roll", method: "heavy", minutes: 20, heldMs: 90 * 60000 });
  ok("recorded, with the time it was done and not the time it arrived", first.status === 200 && Math.abs(Date.now() - 90 * 60000 - Date.parse(first.body.doneAt)) < 20000, JSON.stringify(first));
  const again = await log(him, { key: roll, kind: "roll", method: "heavy", minutes: 20, heldMs: 95 * 60000 });
  ok("sent again, one row and the same time", again.status === 200 && again.body.doneAt === first.body.doneAt && (await q(`select count(*)::int as n from ground_work where ground_id = $1`, [ground]))[0].n === 1);
  const rolledOn = (await q(`select (done_at at time zone 'Africa/Johannesburg')::date::text as d from ground_work where id = $1`, [roll]))[0].d;
  ok("the ground's own record says so", (await record())?.roller === "heavy" && (await record())?.last_rolled === rolledOn, JSON.stringify(await record()));

  group("The director reads what was done, when and by whom");
  const seen = await reads(director);
  ok("by name, with the time", seen.length === 1 && seen[0].doneBy === "Log API Groundsman" && seen[0].doneAt === first.body.doneAt && seen[0].enteredBy === null, JSON.stringify(seen));
  ok("no place he was, and no count of what he missed", !/lat|lng|location|position|accuracy|missed|count/i.test(Object.keys(seen[0]).join()), Object.keys(seen[0]).join());

  group("Nobody else reads it or writes it");
  for (const [who, token] of Object.entries(outside)) {
    const r = await api(`/api/ground-work?groundId=${ground}`, token);
    ok(`${who} is refused this ground's log`, r.status === 403 && !r.body?.entries, JSON.stringify(r));
    ok(`...and writes nothing in it`, (await log(token, { kind: "water" })).status === 403);
    ok(`...and undoes nothing`, (await api(`/api/ground-work/${roll}/undo`, token, { heldMs: 0 })).status === 404);
    ok(`...and is given no ground staff's name`, ((await api(`/api/grounds/${ground}/ground-staff`, token)).body?.staff ?? []).length === 0);
  }
  ok("signed out, refused", (await api(`/api/ground-work?groundId=${ground}`, null)).status === 401);
  ok("nothing was written by any of them", (await q(`select count(*)::int as n from ground_work where ground_id = $1`, [ground]))[0].n === 1);

  group("The office enters it for him, and the row shows both names");
  const staff = (await api(`/api/grounds/${ground}/ground-staff`, office)).body.staff;
  ok("she chooses from the school's ground staff", staff.some((s) => s.id === hisId && s.name === "Log API Groundsman"), JSON.stringify(staff));
  const forHim = randomUUID();
  ok("entered", (await log(office, { key: forHim, kind: "mark", part: "creases", byId: hisId, agoMs: 3600000 })).status === 200);
  const row = (await reads(director)).find((e) => e.id === forHim);
  ok("both names, and when it was done", row?.doneBy === "Log API Groundsman" && row.enteredBy === "Log API Office" && Date.parse(row.saidAt) - Date.parse(row.doneAt) === 3600000, JSON.stringify(row));
  ok("he can't undo what she entered; she can", (await api(`/api/ground-work/${forHim}/undo`, him, {})).status === 403 && (await api(`/api/ground-work/${forHim}/undo`, office, {})).status === 200);
  ok("a coach can't be named as the one who did it", (await log(office, { kind: "mark", byId: "88888888-0000-0000-0000-000000000004" })).body?.error === "who_invalid");

  group("Undone until midnight, corrected after it, never erased");
  const mow = randomUUID();
  await log(him, { key: mow, kind: "mow", part: "pitch" });
  ok("mown", (await record()).last_mown === today);
  ok("undone, and the ground's record is put back", (await api(`/api/ground-work/${mow}/undo`, him, { heldMs: 0 })).status === 200 && (await record()).last_mown === null);
  ok("...the entry is kept, and says so", (await reads(director)).find((e) => e.id === mow)?.undoneAt != null);
  const old = randomUUID(), fixed = randomUUID();
  await log(him, { key: old, kind: "water", method: "sprinkler", minutes: 30, heldMs: 26 * 3600000 });
  const late = await api(`/api/ground-work/${old}/undo`, him, { heldMs: 0 });
  ok("yesterday's can't be undone", late.status === 422 && late.body.error === "day_over", JSON.stringify(late));
  ok("...it is corrected", (await log(him, { key: fixed, kind: "water", method: "by_hand", minutes: 45, corrects: old })).status === 200);
  const both = await reads(director);
  ok("...both kept, the old one naming the new", both.find((e) => e.id === old)?.correctedBy === fixed && both.find((e) => e.id === fixed)?.corrects === old
     && both.find((e) => e.id === old).doneAt === both.find((e) => e.id === fixed).doneAt);
  ok("...and only once", (await log(him, { kind: "water", corrects: old })).body?.error === "already_corrected");
  ok("what doesn't fit is refused", (await log(him, { kind: "water", method: "heavy" })).body?.error === "entry_invalid" && (await log(him, { kind: "dig" })).status === 422 && (await log(him, { kind: "rain", mm: "lots" })).status === 400);

  group("Keep off until: the home school's people read the sentence, and nothing else of the log");
  const keepOff = async (token) => ((await api("/api/read/ground_keep_off", token)).body?.rows ?? []).filter((r) => r.groundId === ground).map((r) => r.sentence);
  const spray = randomUUID();
  await log(him, { key: spray, kind: "feed_spray", method: "sprayed", note: "Log API mixture" });
  ok("no time given: ask him", /^Sprayed \w{3} \d\d:\d\d\. Ask the groundsman before using this field\.$/.test((await keepOff(outside["a parent"]))[0]), JSON.stringify(await keepOff(outside["a parent"])));
  const until = new Date(Math.ceil(Date.now() / 3600000) * 3600000 + 24 * 3600000);
  await log(him, { kind: "feed_spray", method: "sprayed", keepOffUntil: until.toISOString(), corrects: spray });
  const hm = until.toLocaleTimeString("en-GB", { timeZone: "Africa/Johannesburg", hour: "2-digit", minute: "2-digit" });
  for (const who of ["a parent", "a pupil", "the home coach"]) {
    const s = await keepOff(outside[who]);
    ok(`${who} reads the time he set`, s.length === 1 && new RegExp(`: keep off until \\w{3} ${hm}\\.$`).test(s[0]), JSON.stringify(s));
    ok("...with no name and no product", !/Log API/.test(s.join()));
  }
  for (const who of ["the visiting coach", "the visiting director"]) ok(`${who} reads nothing from the log`, (await keepOff(outside[who])).length === 0);
} catch (e) {
  fail++; console.log("\n  ✗ threw:", e.message);
  if (serverErr.length) console.log(serverErr.join("").slice(-1500));
} finally {
  await pool.end().catch(() => {});
  server.kill();
  console.log("\n" + "─".repeat(52));
  console.log(`GROUND LOG: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
