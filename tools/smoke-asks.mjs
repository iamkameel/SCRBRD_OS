#!/usr/bin/env node
/**
 * What SCRBRD asks by itself, on the server's own clock (db/238; services/api/notify/asks-sweep.mjs): a server started
 * for it asks at boot with nobody calling, tells a missed lift's people without an outside caller, two at once ask once,
 * each reader's list is his own, and the numbers on file are locked only by the owner, who has just touched his phone.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-asks.mjs
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { appUrl, ownerUrl, port } from "./db-url.mjs";
import { sealedNumber, walkKeys } from "./walk-keys.mjs";

const pg = createRequire(new URL("../services/api/package.json", import.meta.url))("pg");
const PORT = port(3238), BASE = `http://localhost:${PORT}`, HIL = "11111111-1111-1111-1111-111111111111";
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d).slice(0, 400)}`); } };
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (t, p = []) => (await pool.query(t, p)).rows;
const until = async (f, ms = 15000) => { const end = Date.now() + ms; do { if (await f()) return true; await new Promise((r) => setTimeout(r, 200)); } while (Date.now() < end); return false; };

const start = (env = {}) => spawn(process.execPath, ["services/api/server.mjs"], { stdio: "ignore",
  env: { ...process.env, ...walkKeys(), DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", SESSION_SECRET: "walk-not-a-key", ALLOW_DEV_LOGIN: "1", ...env } });
const up = () => until(() => fetch(`${BASE}/api/health`).then((r) => r.ok, () => false), 25000);
const call = async (path, { method = "GET", token } = {}) => { const r = await fetch(BASE + path, { method, headers: token ? { authorization: `Bearer ${token}`, "content-type": "application/json" } : {}, ...(method === "POST" ? { body: "{}" } : {}) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const login = async (email) => { const r = await fetch(`${BASE}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, deviceId: "asks-walk" }) }); const b = await r.json(); if (!b.token) throw new Error(`no sign-in for ${email}: ${JSON.stringify(b)}`); return b.token; };
const asked = (email, kind) => q(`select a.* from ask_notice a join app_user u on u.id = a.person_id where u.email = $1 and a.kind = $2 order by a.at`, [email, kind]);

const RUN = randomUUID().slice(0, 8), began = (await q(`select clock_timestamp() as t`))[0].t;
/** @type {import("node:child_process").ChildProcess | null} */ let api = null;
try {
  const person = async (tag, role, school = HIL) => {
    const [u] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, $3, $4) returning id`, [HIL, `asks.${tag}.${RUN}@example.invalid`, `Asks ${tag}`, role]);
    const [a] = await q(`insert into role_assignment (person_id, role, school_id) values ($1, $2, $3) returning id`, [u.id, role, school]);
    return { id: u.id, assignment: a.id };
  };
  const office = await person("office", "schooladmin"), mother = await person("mother", "guardian"), owner = await person("owner", "superadmin", null), driver = await person("driver", "guardian");
  const [boy] = await q(`insert into player (school_id, team_code, full_name, born, created_at) values ($1, '1XI', 'Asks Boy', '2012-04-05', now() - interval '60 days') returning id`, [HIL]);
  const [lone] = await q(`insert into player (school_id, team_code, full_name, born, id_number) values ($1, '1XI', 'Asks Lone', '2012-04-05', null) returning id`, [HIL]);
  await q(`insert into assignment_subject (assignment_id, player_id, relationship, verification_state, verified_by, verified_at, consent_state, consent_version, consent_at) values ($1, $2, 'parent', 'verified', $3, now(), 'granted', 'popia-2026-01', now())`, [mother.assignment, boy.id, office.id]);
  await q(`insert into adult_clearance (person_id, school_id, kind, issued_on, expires_on, verified_by) values ($1, $2, 'child_protection', sa_today() - 300, sa_today() - 2, $3)`, [office.id, HIL, mother.id]);
  await q(`insert into ask_clock (key, since, is_on) values ('identity_numbers', now() - interval '40 days', true) on conflict (key) do update set since = excluded.since, is_on = true`);

  // ── The clock ──
  api = start({ SCRBRD_ASKS: "on" });
  ok("the server is up", await up());
  const [{ night }] = await q(`select extract(hour from now() at time zone 'Africa/Johannesburg') not between 6 and 20 as night`);
  if (!night) {
    ok("nobody called: his mother has been asked", await until(async () => (await asked(`asks.mother.${RUN}@example.invalid`, "identity")).length === 1), await asked(`asks.mother.${RUN}@example.invalid`, "identity"));
    ok("the office is asked about its own clearance, and somebody else to record it", (await asked(`asks.office.${RUN}@example.invalid`, "clearance_own")).length === 1
      && (await q(`select 1 from ask_item i join ask_notice a on a.id = i.ask_id where a.kind = 'clearance_keep' and a.person_id = $1 and i.item_id = (select id from adult_clearance where person_id = $1)`, [office.id])).length === 0);
  } else console.log("  (it is night in Johannesburg: the server asked nothing, as it should)");
  // Two at once, as two servers would: on a day each has something to ask.
  const at = `(sa_today() + 15 + time '10:00') at time zone 'Africa/Johannesburg'`;
  // The server's own first sweep may still hold the turn, and then neither gets it: ask the pair again once it is done.
  const pair = () => Promise.all([0, 1].map(async () => { const c = new pg.Client({ connectionString: ownerUrl() }); await c.connect(); const { rows } = await c.query(`select asks_told_at(${at}, true) as n`); await c.end(); return rows[0].n; }));
  let both = await pair();
  await until(async () => both.some((n) => n > 0) || (both = await pair()).some((n) => n > 0));
  const twice = await q(`select kind, person_id, school_id, count(*)::int n from ask_notice where at = ${at} group by 1, 2, 3 having count(*) > 1`);
  ok("two sweeps at once ask each person once", both.reduce((a, b) => a + b, 0) > 0 && twice.length === 0, { both, twice });

  // ── A lift nobody marked ──
  const told = await q(`select prosrc like '%lift_missed_told%' as moved, prosrc like '%lift_platform_caller%' as keyed from pg_proc where proname = 'lift_missed_watch'`);
  ok("the route for an outside caller keeps its key", told[0].moved && told[0].keyed);
  const app = new pg.Client({ connectionString: appUrl() }); await app.connect();
  ok("the server's own role may watch the lifts, and read none of what is kept", (await app.query("select ok from lift_missed_told()")).rows[0].ok === true
    && await app.query("select 1 from ask_item").then(() => false, (e) => e.code === "42501") && await app.query("select * from ask_open(now(), null)").then(() => false, (e) => e.code === "42501"));
  await app.end();

  // ── Each his own list ──
  const [mum, clerk, own, other] = await Promise.all(["mother", "office", "owner", "driver"].map((t) => login(`asks.${t}.${RUN}@example.invalid`)));
  const list = async (token) => (await call("/api/read/asks_mine", { token })).body.rows ?? [];
  const hers = await list(mum);
  ok("his mother: her own child, by name, and overdue", hers.length === 1 && hers[0].kind === "identity" && hers[0].overdue === true && hers[0].children.length === 1 && hers[0].children[0].name === "Asks Boy", hers);
  const theirs = await list(clerk);
  ok("the office: the boy with no parent, not hers", theirs.find((r) => r.kind === "identity")?.children.some((c) => c.id === lone.id) && !theirs.find((r) => r.kind === "identity").children.some((c) => c.id === boy.id), theirs.map((r) => r.kind));
  ok("another parent: nothing", (await list(other)).length === 0);
  ok("nobody signed in: refused", (await call("/api/read/asks_mine")).status === 401);
  ok("a parent cannot say the contacts are right", (await call(`/api/players/${boy.id}/emergency-contacts/checked`, { method: "POST", token: mum })).status === 403);
  ok("she gives it: none is on file, and it is gone from her list", (await fetch(`${BASE}/api/players/${boy.id}/identity-number`, { method: "POST", headers: { authorization: `Bearer ${clerk}`, "content-type": "application/json" }, body: JSON.stringify({ kind: "none" }) })).status === 200 && (await list(mum)).length === 0);

  // ── The numbers on file ──
  await q(`update player set id_number = '1204055000085' where id = $1`, [lone.id]);
  const plain = (await q(`select count(*)::int n from player p where p.id_number is not null and not exists (select 1 from player_identity_number n where n.player_id = p.id)`))[0].n;
  const see = await call("/api/platform/identity-numbers", { token: own }), seal = () => call("/api/platform/identity-numbers/seal", { method: "POST", token: own });
  ok("the owner is told how many", see.status === 200 && see.body.kept === true && see.body.notSealed === plain && plain > 0, [see, plain]);
  ok("nobody else is told there are any", (await call("/api/platform/identity-numbers", { token: clerk })).status === 404 && (await call("/api/platform/identity-numbers/seal", { method: "POST", token: clerk })).body.error === "not_permitted");
  let r = await seal(); ok("with no confirmed phone: refused", r.status === 403 && r.body.error === "not_confirmed", r);
  const [k] = await q(`insert into second_step_key (person_id, credential_id, public_key, sign_counter, device_name) values ($1, $2, $3, 0, 'The walk''s phone') returning id`, [owner.id, `asks-${randomUUID()}`, Buffer.alloc(64, 7)]);
  await q(`insert into second_step_confirmation (key_id, role, school_id, confirmed_by) values ($1, 'superadmin', null, $2)`, [k.id, office.id]);
  r = await seal(); ok("confirmed, and not touched just now: refused", r.status === 403 && r.body.error === "pass_first", r);
  ok("...and nothing was changed", (await call("/api/platform/identity-numbers", { token: own })).body.notSealed === plain);
  await q(`update auth_session set step_by = 'key', step_at = now() where user_id = $1`, [owner.id]);
  // What a ball's foreign key asks of each boy's row, while the numbers are being locked.
  const [sealing, ball] = await Promise.all([0, 1].map(async () => { const c = new pg.Client({ connectionString: ownerUrl() }); await c.connect(); await c.query("begin"); return c; }));
  const held = (await sealing.query("select player_id from identity_numbers_plain(null)")).rows.length;
  const row = (/** @type {string} */ lock) => ball.query(`savepoint s; select 1 from player where id = '${lone.id}' for ${lock} nowait; rollback to s`).then(() => true, async (e) => { await ball.query("rollback to s"); return e.code === "55P03" ? false : e.code; });
  const lets = [await row("key share"), await row("no key update")];
  await sealing.query("rollback"); await ball.query("rollback"); await sealing.end(); await ball.end();
  ok("while they are being locked a ball that names him goes in, and a number put right waits", held === plain && lets[0] === true && lets[1] === false, { held, lets });
  r = await seal(); ok("touched: every one is locked, and only counts come back", r.status === 200 && r.body.sealed === plain && Object.keys(r.body).sort().join() === "sealed,toCheck" && !JSON.stringify(r.body).match(/\d{6}/), r);
  ok("it opens again to what was on file", (await sealedNumber(q, lone.id)) === "1204055000085");
  ok("it is recorded: who, and that it was moved", (await q(`select 1 from player_id_number_change where player_id = $1 and how = 'migrated' and by_id = $2`, [lone.id, owner.id])).length === 1);
  ok("none is left, and a second press does nothing", (await call("/api/platform/identity-numbers", { token: own })).body.notSealed === 0 && (await seal()).body.sealed === 0);
} catch (e) { fail++; console.log("  ✗ the walk stopped:", e?.stack ?? e); }
finally {
  api?.kill();
  // The seed's own people were asked too, and its numbers locked: put back for the walks after this one.
  const c = await pool.connect();
  await c.query("set session_replication_role = replica");
  await c.query(`delete from notification where id in (select notice_id from ask_notice)`);
  for (const t of ["ask_notice", "ask_item", "ask_clock"]) await c.query(`delete from ${t}`);
  await c.query(`delete from player_identity_number where given_at >= $1`, [began]);
  await c.query(`delete from player_id_number_change where at >= $1`, [began]);
  await c.query(`update app_user set active = false where email like $1`, [`asks.%.${RUN}@example.invalid`]);
  await c.query(`update role_assignment set active = false where person_id in (select id from app_user where email like $1)`, [`asks.%.${RUN}@example.invalid`]);
  c.release(true); await pool.end();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
