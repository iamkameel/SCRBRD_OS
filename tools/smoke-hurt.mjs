#!/usr/bin/env node
/**
 * Hurt, off the field, over HTTP (db/226). db/99 §206 proves the database; this walks the routes the screens use, as
 * the seed's people, and asks what only the API can answer.
 *
 *   1. THE COACH'S WORD, kept on his phone and sent twice: one record, at the time it happened; and who is refused.
 *   2. WHO READS IT: "can't be picked yet" in injury_status, availability and readiness for who reads an injury's
 *      status, and nothing at all for a team-mate, another family or another side's coach; when, for those who act on it.
 *   3. HIS PARENTS: one notice each time, with no name in its title and no word of what is wrong.
 *   4. HOW IT ENDS: an injury recorded from it; nothing to record; taken back; and with nobody medical, the director.
 *
 *   node tools/migrate.mjs --reset --seed && node tools/smoke-hurt.mjs
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
import { HURT, earlierToday, playToday } from "./fixture-hurt.mjs";

const PORT = port(8897);
const BASE = `http://127.0.0.1:${PORT}`;
const { match: M, whitfield: JAMES, pillay: PILLAY, naidoo: NAIDOO, cele: CELE, bekker: BEKKER } = HURT;
const day = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${typeof d === "string" ? d : JSON.stringify(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);

const server = spawn(process.execPath, ["services/api/server.mjs"], {
  env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "walk-not-a-key" },
  stdio: ["ignore", "pipe", "pipe"],
});
const serverErr = [];
server.stderr.on("data", (d) => serverErr.push(d.toString()));
const api = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(BASE + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const pool = new pg.Pool({ connectionString: ownerUrl() });
const q = async (t, p) => (await pool.query(t, p)).rows;

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  await playToday(q);
  const who = { coach: "coach", manager: null, coach2: "coach2", medical: "medical", principal: "principal", director: "sarah", mate: "mate", parent: "parent.whitfield", other: "parent", away: "coach.wes" };
  const t = {};
  for (const [k, v] of Object.entries(who)) t[k] = (await api("/api/auth/dev-login", { method: "POST", body: { email: v ? `${v}@example.invalid` : HURT.manager, deviceId: "device-hurt" } })).body?.token;
  ok("everybody signs in", Object.values(t).every(Boolean), Object.entries(t).filter(([, v]) => !v).map(([k]) => k).join());
  const rows = async (what, k) => (await api(`/api/read/${what}`, { token: t[k] })).body?.rows ?? [];
  const say = (k, playerId, word, heldMs = 0, key = randomUUID()) => api(`/api/matches/${M}/hurt`, { method: "POST", token: t[k], body: { key, playerId, word, heldMs } });
  const end = (k, id, how) => api(`/api/hurt/${id}/end`, { method: "POST", token: t[k], body: { how } });
  const told = async (k) => (await rows("notifications", k)).filter((n) => n.subject_kind === "injury");

  group("1. The coach's word, from the match");
  const key = randomUUID(), held = earlierToday(40), at = Date.now() - held;
  const one = await say("coach", JAMES, "off", held, key);
  ok("he records it, and hears there is somebody medical", one.status === 200 && one.body.id === key && one.body.medicalHere === true, one);
  ok("the resend is the same record", (await say("coach", JAMES, "off", held, key)).body?.id === key);
  ok("and so is the manager's own", (await say("manager", JAMES, "off")).body?.id === key);
  const [row] = await rows(`hurt_off?matchId=${M}`, "coach");
  ok("at the time he came off", Math.abs(Date.parse(row?.off_at) - at) < 10000 && row.back_at === null && row.may_take_back === true, row);
  ok("no column says what is wrong with him, or why", row && !Object.keys(row).some((k) => /note|reason|type|severity|phase|what/.test(k)), Object.keys(row ?? {}));
  for (const k of ["coach2", "medical", "principal", "mate", "parent", "away"]) { const r = await say(k, JAMES, "off"); ok(`${k} can't`, r.status === 403 && r.body.error === "not_permitted", r); }
  ok("a boy who isn't on the sheet", (await say("coach", CELE, "off")).body?.error === "not_in_side");
  ok("not another day", (await say("coach", BEKKER, "off", 26 * 3600e3)).body?.error === "not_that_day");
  ok("a word that is not one, and an id that is not one", (await say("coach", JAMES, "concussed")).body?.error === "word_invalid" && (await say("coach", "x", "off")).status === 400);

  group("2. Who reads it");
  for (const k of ["coach", "manager", "medical", "principal", "director", "parent"]) {
    const s = (await rows("injury_status", k)).filter((r) => r.hurt);
    ok(`${k}: that it stands, and whose`, s.length === 1 && s[0].player_id === JAMES && s[0].rtw_date === null && Object.keys(s[0]).sort().join() === "hurt,left_school,player_id,rtw_date,school_id", s);
  }
  for (const k of ["coach", "manager", "medical", "director", "parent"]) ok(`${k}: when`, (await rows("hurt_off", k)).length === 1);
  ok("the principal: only that it stands", (await rows("hurt_off", "principal")).length === 0);
  for (const k of ["mate", "other", "coach2", "away"]) {
    const [list, status, avail, ready, notes] = [await rows("hurt_off", k), await rows("injury_status", k), await rows(`availability?matchId=${M}`, k), await rows(`readiness?matchId=${M}`, k), await told(k)];
    ok(`${k}: nothing, anywhere`, !list.length && !status.some((r) => r.hurt || r.player_id === JAMES) && ![...avail, ...ready].some((r) => r.hurt || (r.player_id === JAMES && r.clinically_restricted != null)) && !notes.some((n) => n.subject_id === key), { list, status, notes });
  }
  const his = (await rows(`readiness?matchId=${M}`, "coach")).find((r) => r.player_id === JAMES);
  ok("on the side: can't be picked, with no date", his?.hurt === true && his.state === "restricted" && his.clinically_restricted === true && his.rtw_date === null, his);
  ok("...and on his answer", (await rows(`availability?matchId=${M}`, "manager")).find((r) => r.player_id === JAMES)?.clinically_restricted === true);
  ok("...and nobody else on it", !(await rows(`readiness?matchId=${M}`, "coach")).some((r) => r.hurt && r.player_id !== JAMES));

  group("3. His parents");
  const [n, more] = (await told("parent")).filter((x) => x.subject_id === key);
  const open = (await api(`/api/notifications/${n?.id}/read`, { method: "POST", token: t.parent, body: {} })).body;
  const words = JSON.stringify(open ?? {});
  ok("one notice, urgent, and no name in its title", n?.title === "Hurt, off the field" && n.urgency === "high" && !more, { n, more });
  ok("opened, it names him, the time and what happens next", /James Whitfield was hurt and came off the field at \d\d:\d\d/.test(words) && /medical staff have been asked to look/.test(words), words);
  ok("the manager says he is back on, and she hears", (await say("manager", JAMES, "back_on")).status === 200 && (await told("parent")).some((x) => x.title === "Back on the field"));
  ok("...which clears nobody", (await rows("injury_status", "coach")).some((r) => r.hurt) && !(await q(`select 1 from injury where player_id = $1`, [JAMES])).length);

  group("4. How it ends");
  ok("nobody else ends it", (await Promise.all(["coach", "manager", "principal", "parent", "mate"].map((k) => end(k, key, "nothing")))).every((r) => r.status === 403));
  ok("nor the director while there is somebody medical", (await end("director", key, "parents_spoken")).body?.error === "medical_ends_it");
  const injury = { playerId: JAMES, injuryType: "Invented knock", severity: "minor", dateInjured: day(0), nextReviewOn: day(3), hurtId: key };
  ok("a refused injury leaves it standing", (await api("/api/injuries", { method: "POST", token: t.medical, body: { ...injury, nextReviewOn: null } })).status === 422 && (await rows("hurt_off", "medical")).length === 1);
  const rec = await api("/api/injuries", { method: "POST", token: t.medical, body: injury });
  const [ended] = await q(`select ended_how, injury_id from hurt_off where id = $1`, [key]);
  ok("the injury recorded from it closes it", rec.status === 200 && ended.ended_how === "injury" && ended.injury_id === rec.body.id && !(await rows("hurt_off", "medical")).length, { rec, ended });
  const b = (await say("coach", PILLAY, "off")).body.id;
  ok("nothing to record: his parents hear, and he can be picked", (await end("medical", b, "nothing")).status === 200 && (await told("other")).some((x) => x.title === "Seen by the school's medical staff") && !(await rows("injury_status", "coach")).some((r) => r.hurt));
  ok("a mistake is his own to take back, and his parents hear", (await say("coach", PILLAY, "off")).status === 200 && (await say("manager", PILLAY, "mistake")).body?.error === "not_yours"
    && (await say("coach", PILLAY, "mistake")).status === 200 && (await told("other")).some((x) => x.title === "Not hurt: recorded by mistake") && !(await rows("hurt_off", "coach")).length);
  ok("the coach is told where nobody at home has been", row.parents_told === true && (await say("coach", NAIDOO, "off")).status === 200 && (await rows("hurt_off", "coach"))[0]?.parents_told === false && (await say("coach", NAIDOO, "mistake")).status === 200);
  await q(`update role_assignment set active = false where role = 'medical'`);
  const c = (await say("coach", BEKKER, "off")).body;
  const [asks] = await rows("hurt_off", "coach");
  ok("nobody medical: the coach is told, and whom to ask", c.medicalHere === false && asks.medical_here === false && /\w/.test(asks.closes ?? ""), { c, asks });
  ok("the director closes it", (await rows("hurt_off", "director"))[0]?.may_close === true && (await end("director", c.id, "parents_spoken")).status === 200 && !(await rows("hurt_off", "director")).length);
  ok("a read of when is on the access log", (await q(`select 1 from access_log where resource = 'hurt_off' and 'off_at' = any (fields)`)).length > 0);
} catch (e) {
  ok(`the hurt walk threw: ${e.message?.slice(0, 200)}`, false);
} finally {
  server.kill("SIGTERM");
  await pool.end().catch(() => {});
}
if (fail && serverErr.length) console.log("\nServer stderr:\n" + serverErr.join("").split("\n").slice(0, 12).join("\n"));
console.log(`\n${"─".repeat(52)}\nHURT SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
