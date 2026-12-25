#!/usr/bin/env node
/**
 * Team invite links, over HTTP (docs/design/INVITE_LINKS.md, db/196).
 *
 * The server is started with FIREBASE_TEST_KEYS (smoke-signup.mjs's
 * arrangement), so a fixture Google account signs in without Google. Every
 * person and boy is the walk's own, invented. What it proves:
 *
 *   1. the coach makes his side's link; the assistant coach and another
 *      side's coach may not; a second link for the side is refused with the
 *      live one's id
 *   2. signed out, the link reads the school's name and the side and nothing
 *      else, noindex, no-store, no referrer, behind its limiter; an unknown
 *      token reads as an ended one
 *   3. a parent signs in, the form is prefilled, her request is tagged; the
 *      office's Requests line names the link
 *   4. the coach sees her waiting, cannot decline, cannot confirm a boy of
 *      another side or a request that came through no link; his tap links
 *      her, verified by him, consent pending
 *   5. the 40th request in a day pauses the link, the 41st is filed untagged;
 *      the office resumes it, then declines everything through it, one DSO
 *      notice for all
 *   6. stopped, or its maker gone, the link reads ended and tags nothing
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-invite.mjs
 */
import { spawn } from "node:child_process";
import { generateKeyPairSync, createSign } from "node:crypto";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";

const PORT = port(9196);
const BASE = `http://127.0.0.1:${PORT}`;
const HIL = "11111111-1111-1111-1111-111111111111";
const PROJECT = "scrbrd-os-test";
const RUN = Date.now().toString(36);
const SIDE = "U16E", OTHER_SIDE = "U16F";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== undefined ? `— ${JSON.stringify(d).slice(0, 400)}` : ""); } };
const group = (t) => console.log("\n" + t);

const dir = mkdtempSync(join(tmpdir(), "scrbrd-invite-"));
const keyFile = join(dir, "keys.json");
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
writeFileSync(keyFile, JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "walk-1", alg: "RS256", use: "sig" }] }));
const b64 = (s) => Buffer.from(s).toString("base64url");
const idToken = (uid, email) => {
  const t = Math.floor(Date.now() / 1000);
  const payload = { iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, email, email_verified: true,
                    name: "Walk Parent", iat: t - 5, exp: t + 3600, auth_time: t - 5, firebase: { sign_in_provider: "google.com" } };
  const input = `${b64(JSON.stringify({ alg: "RS256", kid: "walk-1", typ: "JWT" }))}.${b64(JSON.stringify(payload))}`;
  const s = createSign("RSA-SHA256"); s.update(input);
  return `${input}.${s.sign(privateKey).toString("base64url")}`;
};

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development",
         ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "smoke-invite-secret", FIREBASE_TEST_KEYS: keyFile,
         PUBLIC_TRUST_PROXY_HOPS: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
const serverErr = [];
server.stderr.on("data", (d) => serverErr.push(d.toString()));

let addr = 0;
const api = async (path, { method = "GET", token, body, from } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": from ?? `10.196.0.${(addr++ % 250) + 1}`,
               ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
};
const login = async (email) => (await api("/api/auth/dev-login", { method: "POST", body: { email, deviceId: "device-invite" } })).body?.token;
const google = async (tag) => {
  const r = await api("/api/auth/firebase", { method: "POST",
    body: { idToken: idToken(`walk-invite-${tag}-${RUN}`, `walk.invite.${tag}.${RUN}@example.invalid`), deviceId: "device-invite" } });
  return r.status === 200 ? r.body.token : null;
};
const ask = (token, invite) => api("/api/requests", { method: "POST", token,
  body: { role: "guardian", schoolId: HIL, note: "Child: Walk Oneninesix · Relationship: Mother", ...(invite ? { invite } : {}) } });

const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (t, p) => (await pool.query(t, p)).rows;
const staff = async (tag, role, team) => {
  const email = `walk.invite.${tag}.${RUN}@example.invalid`;
  const [u] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, $3, $4) returning id`, [HIL, email, `Walk ${tag}`, role]);
  await q(`insert into role_assignment (person_id, role, school_id, team_code, valid_from) values ($1, $2, $3, $4, sa_today() - 30)`, [u.id, role, HIL, team]);
  return { id: u.id, token: await login(email) };
};
const boy = async (tag, team) => (await q(
  `insert into player (school_id, team_code, full_name, surname, squad_no, playing_role, born)
   values ($1, $2, $3, 'Oneninesix', 196, 'batter', (sa_today() - make_interval(years => 14, days => 50))::date) returning id`,
  [HIL, team, `Walk Oneninesix ${tag} ${RUN}`]))[0].id;
const notices = async (title) => Number((await q(`select count(*) from notification where school_id = $1 and title = $2`, [HIL, title]))[0].count);

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  // A walk run before leaves its links: ended here, as the owner, so this run starts clean.
  await q(`update team_invite set withdrawn_at = now(), withdrawn_by = made_by, withdrawn_why = 'withdrawn'
            where school_id = $1 and team_code in ($2, $3) and withdrawn_at is null`, [HIL, SIDE, OTHER_SIDE]);
  const office = await login("registrar@example.invalid");     // schooladmin, Hilton
  const coach = await staff("coach", "coach", SIDE);
  const asst = await staff("asst", "assistantcoach", SIDE);
  const other = await staff("other", "coach", OTHER_SIDE);
  const B = await boy("a", SIDE);
  const B2 = await boy("b", OTHER_SIDE);

  group("1. Who makes a side's link (Q1)");
  const made = await api("/api/invites", { method: "POST", token: coach.token, body: { schoolId: HIL, teamCode: SIDE } });
  ok("the coach makes his side's link", made.status === 200 && /^[A-Za-z0-9_-]{22}$/.test(made.body?.token ?? ""), made.body);
  const INV = made.body?.id, TOK = made.body?.token;
  for (const [who, t] of [["the assistant coach", asst.token], ["another side's coach", other.token]]) {
    const r = await api("/api/invites", { method: "POST", token: t, body: { schoolId: HIL, teamCode: SIDE } });
    ok(`${who} may not`, r.status === 403 && r.body?.error === "not_permitted" && /\s/.test(r.body?.detail ?? ""), r.body);
  }
  const again = await api("/api/invites", { method: "POST", token: coach.token, body: { schoolId: HIL, teamCode: SIDE } });
  ok("one link per side: the live one's id comes back", again.status === 409 && again.body?.id === INV, again.body);
  const mine = await api(`/api/schools/${HIL}/invites`, { token: coach.token });
  ok("the coach's list holds his side's link", (mine.body?.rows ?? []).some((r) => r.id === INV && r.state === "live" && r.token === TOK), mine.body);
  const asstList = await api(`/api/schools/${HIL}/invites`, { token: asst.token });
  ok("the assistant coach's list is empty", asstList.status === 200 && asstList.body?.rows?.length === 0, asstList.body);

  group("2. Signed out: the school's name and the side, nothing else");
  const open = await api(`/api/join/${TOK}`);
  ok("three keys", open.status === 200 && JSON.stringify(Object.keys(open.body ?? {}).sort()) === '["schoolName","state","teamCode"]'
     && open.body.state === "live" && open.body.teamCode === SIDE, open.body);
  ok("noindex, no-store, no referrer", open.headers.get("x-robots-tag") === "noindex, nofollow"
     && open.headers.get("cache-control") === "no-store" && open.headers.get("referrer-policy") === "no-referrer");
  const unknown = await api(`/api/join/AAAAAAAAAAAAAAAAAAAAAA`);
  ok("an unknown token reads as an ended link", unknown.body?.state === "ended" && !("schoolName" in (unknown.body ?? {})), unknown.body);
  let limited = 0;
  for (let i = 0; i < 14; i++) if ((await api(`/api/join/${TOK}`, { from: "203.0.113.196" })).status === 429) limited++;
  ok("one address is limited", limited > 0, limited);

  group("3. A parent through the link");
  const mum = await google("mum");
  ok("she signs in with Google", !!mum);
  const pre = await api(`/api/join/${TOK}/school`, { token: mum });
  ok("the form is prefilled with the school", pre.body?.schoolId === HIL && pre.body?.teamCode === SIDE, pre.body);
  const req = await ask(mum, TOK);
  ok("her request is tagged", req.status === 200 && req.body?.invite === "tagged", req.body);
  const line = ((await api("/api/read/role_requests", { token: office })).body?.rows ?? []).find((r) => r.id === req.body?.id);
  ok("the office's line names the link", line?.via_link?.startsWith(`via the ${SIDE} link, made `), line);

  group("4. The coach's one tap (Q2)");
  const waiting = await api(`/api/invites/${INV}/requests`, { token: coach.token });
  ok("he sees her waiting through his link", (waiting.body?.rows ?? []).some((r) => r.id === req.body?.id), waiting.body);
  const decline = await api(`/api/requests/${req.body?.id}/decide`, { method: "POST", token: coach.token, body: { grant: false } });
  ok("he cannot decline", decline.status === 403, decline.body);
  const wrong = await api(`/api/requests/${req.body?.id}/confirm`, { method: "POST", token: coach.token, body: { playerId: B2 } });
  ok("a boy of another side is refused", wrong.status === 422 && wrong.body?.error === "not_on_side", wrong.body);
  const asstTap = await api(`/api/requests/${req.body?.id}/confirm`, { method: "POST", token: asst.token, body: { playerId: B } });
  ok("the assistant coach cannot confirm", asstTap.status === 403, asstTap.body);
  const tap = await api(`/api/requests/${req.body?.id}/confirm`, { method: "POST", token: coach.token, body: { playerId: B } });
  ok("his tap links her", tap.status === 200 && !!tap.body?.assignmentId, tap.body);
  const [link] = await q(`select g.verification_state, g.consent_state, g.verified_by from assignment_subject g where g.assignment_id = $1`, [tap.body?.assignmentId]);
  ok("verified by him, consent pending", link?.verification_state === "verified" && link?.consent_state === "pending" && link?.verified_by === coach.id, link);
  // Kameel, 16 Dec 2026: only for a boy with no parent linked yet.
  const dad = await ask(await google("dad"), TOK);
  const second = await api(`/api/requests/${dad.body?.id}/confirm`, { method: "POST", token: coach.token, body: { playerId: B } });
  ok("a boy who has a parent linked is the office's to link", second.status === 409 && second.body?.error === "office_finishes"
     && /school office finishes this one/.test(second.body?.detail ?? ""), second.body);
  const byHand = await api(`/api/requests/${dad.body?.id}/decide`, { method: "POST", token: office, body: { grant: true, playerId: B } });
  ok("...and the office links him by hand", byHand.status === 200, byHand.body);
  const plain = await ask(await google("plain"));
  const noLink = await api(`/api/requests/${plain.body?.id}/confirm`, { method: "POST", token: coach.token, body: { playerId: B } });
  ok("a request through no link is the office's", noLink.status === 403 && noLink.body?.error === "not_through_link", noLink.body);

  group("4b. Linked by the office only, and the week's links (db/216)");
  const head = await login("principal@example.invalid");
  const [M] = await q(`insert into player (school_id, team_code, full_name, playing_role, born) values ($1, $2, $3, 'batter', '2014-02-03') returning id`, [HIL, SIDE, `Walk Marked ${RUN}`]);
  const mark = (/** @type {string} */ token, /** @type {boolean} */ on) => api(`/api/players/${M.id}/parent-links-mark`, { method: "POST", token, body: { on } });
  const note = (/** @type {string} */ token, id = M.id) => api(`/api/players/${id}/parent-links-note`, { token });
  ok("the office marks him", (await mark(office, true)).status === 200 && (await note(office)).body?.officeOnly === true);
  ok("...once", (await mark(office, true)).body?.error === "already_marked");
  const [cMarked, cOther, cNobody] = [await note(coach.token), await note(coach.token, B), await note(coach.token, "00000000-0000-4000-8000-000000000001")];
  ok("the coach is answered the same for him, for another boy and for nobody", cMarked.status === 404
     && JSON.stringify(cMarked.body) === JSON.stringify(cOther.body) && JSON.stringify(cMarked.body) === JSON.stringify(cNobody.body), cMarked.body);
  ok("...and cannot set it", (await mark(coach.token, false)).status === 404);
  const aunt = await ask(await google("aunt"), TOK);
  const officeStop = await api(`/api/requests/${aunt.body?.id}/confirm`, { method: "POST", token: coach.token, body: { playerId: M.id } });
  ok("his Confirm goes to the office, in the words any boy's does", officeStop.status === 409 && JSON.stringify(officeStop.body) === JSON.stringify(second.body), officeStop.body);
  const checkRow = await api(`/api/family-list/${HIL}`, { method: "POST", token: office, body: { rows: [{ playerId: M.id, email: `walk.aunt.${RUN}@example.invalid`, kind: "guardian", relationship: "parent" }] } });
  ok("the family list warns of him", checkRow.body?.rows?.[0]?.warning === "office_only" && /linked by the office only/.test(checkRow.body.rows[0].warningWords), checkRow.body);
  const [{ today }] = await q(`select sa_today()::text as today`);
  const week = await api(`/api/parent-links/${HIL}?to=${today}`, { token: office });
  ok("the office reads the week, and may not sign", week.status === 200 && week.body.maySign === false && week.body.rows.some((/** @type {any} */ x) => x.door === "coach"), week.body);
  const all = (/** @type {any} */ w) => ({ made: w.rows.filter((/** @type {any} */ x) => x.what === "made").map((/** @type {any} */ x) => x.id), ended: w.rows.filter((/** @type {any} */ x) => x.what === "ended").map((/** @type {any} */ x) => x.id) });
  ok("...nor through the route", (await api(`/api/parent-links/${HIL}/read`, { method: "POST", token: office, body: all(week.body) })).status === 403);
  ok("the coach reads no week", (await api(`/api/parent-links/${HIL}?to=${today}`, { token: coach.token })).status === 404 && (await api(`/api/parent-links/${HIL}`, { token: coach.token })).status === 404);
  const hers = await api(`/api/parent-links/${HIL}`, { token: head });
  ok("the principal is shown what nobody has read, twenty-five at the most, with whole addresses", hers.body?.maySign === true && hers.body.rows.length === Math.min(25, hers.body.waiting) && hers.body.rows.length > 0
     && hers.body.rows.every((/** @type {any} */ x) => !x.readBy && /^[^•]+@/.test(x.address)), hers.body);
  ok("...signs no more than twenty-five at once", (await api(`/api/parent-links/${HIL}/read`, { method: "POST", token: head, body: { made: Array.from({ length: 26 }, () => M.id), ended: [] } })).body?.error === "too_many");
  let left = hers.body;
  for (let i = 0; left?.rows?.length && i < 20; i++) {
    if ((await api(`/api/parent-links/${HIL}/read`, { method: "POST", token: head, body: all(left) })).status !== 200) break;
    left = (await api(`/api/parent-links/${HIL}`, { token: head })).body;
  }
  ok("...and signs them all, a page at a time", left?.waiting === 0 && left.rows.length === 0, left);
  ok("...and each link says who read it", (await api(`/api/parent-links/${HIL}?to=${today}`, { token: office })).body?.rows?.filter((/** @type {any} */ x) => x.door === "coach").every((/** @type {any} */ x) => !!x.readBy));
  ok("the office answers her itself", (await api(`/api/requests/${aunt.body?.id}/decide`, { method: "POST", token: office, body: { grant: false } })).status === 200);
  await mark(office, false);
  ok("the office ends the mark", (await note(office)).body?.officeOnly === false);

  group("5. The flood (Q4)");
  for (let k = 0; k < 39; k++) {
    const [u] = await q(`insert into app_user (school_id, email, name, role) values (null, $1, 'Walk Flood', 'none') returning id`, [`walk.invite.flood${k}.${RUN}@example.invalid`]);
    await q(`insert into role_request (person_id, role, school_id, invite_id) values ($1, 'guardian', $2, $3)`, [u.id, HIL, INV]);
  }
  const forty = await ask(await google("forty"), TOK);
  ok("the 40th is tagged and pauses the link", forty.body?.invite === "tagged"
     && (await api(`/api/schools/${HIL}/invites`, { token: coach.token })).body?.rows?.find((r) => r.id === INV)?.state === "paused", forty.body);
  const fortyOne = await ask(await google("fortyone"), TOK);
  ok("the 41st is filed untagged", fortyOne.status === 200 && fortyOne.body?.invite === "paused", fortyOne.body);
  ok("signed out, a paused link names nothing", JSON.stringify((await api(`/api/join/${TOK}`)).body?.schoolName) === undefined);
  const resume = await api(`/api/invites/${INV}/resume`, { method: "POST", token: office });
  ok("the office resumes it", resume.status === 200, resume.body);
  const dso = await notices("Requests from one team link were declined");
  const bulk = await api(`/api/invites/${INV}/decline`, { method: "POST", token: office, body: { since: new Date(Date.now() - 86400000).toISOString() } });
  ok("the office declines everything through it", bulk.status === 200 && bulk.body?.requests === 40, bulk.body);
  ok("...one notice to the DSOs", (await notices("Requests from one team link were declined")) === dso + 1);
  const coachBulk = await api(`/api/invites/${INV}/decline`, { method: "POST", token: coach.token, body: { since: new Date().toISOString() } });
  ok("the coach cannot bulk-decline", coachBulk.status === 403, coachBulk.body);

  group("6. Stopped, or its maker gone");
  const stop = await api(`/api/invites/${INV}/withdraw`, { method: "POST", token: coach.token });
  ok("the coach stops his link", stop.status === 200, stop.body);
  ok("...and it reads ended", (await api(`/api/join/${TOK}`)).body?.state === "ended");
  const late = await ask(await google("late"), TOK);
  ok("...and tags nothing", late.body?.invite === "untagged", late.body);
  const remade = await api("/api/invites", { method: "POST", token: other.token, body: { schoolId: HIL, teamCode: OTHER_SIDE } });
  await q(`update role_assignment set active = false where person_id = $1`, [other.id]);
  ok("a link whose maker left reads ended", (await api(`/api/join/${remade.body?.token}`)).body?.state === "ended", remade.body);
} catch (e) {
  fail++; console.log("\n  ✗ the walk threw:", e.message);
  if (serverErr.length) console.log(serverErr.join("").slice(-1500));
} finally {
  await pool.end().catch(() => {});
  server.kill();
  rmSync(dir, { recursive: true, force: true });
  console.log("\n" + "─".repeat(52));
  console.log(`INVITE SMOKE: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
