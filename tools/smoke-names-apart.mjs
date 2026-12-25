/**
 * Walk: two boys of one name at one school (Kameel, 24 Dec 2026; db/223).
 * The import, the reads and the notices keep them apart; one boy is not
 * entered twice. The form's own question is smoke-roster-add's.
 */
import { spawn } from "node:child_process";
import pg from "pg";
import { ownerUrl, appUrl, port } from "./db-url.mjs";
const PORT = port(8974), BASE = `http://127.0.0.1:${PORT}`;
const DB = ownerUrl();
const HIL = "11111111-1111-1111-1111-111111111111";
let pass = 0, fail = 0;
const ok = (n, c, saw) => { if (c) pass++; else { fail++; console.log("  ✗", n, saw ?? ""); } };
const group = (t) => console.log("\n" + t);
const server = spawn(process.execPath, ["services/api/server.mjs"], { env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "smoke-roster-add" }, stdio: ["ignore", "pipe", "pipe"] });
const serverErr = []; server.stderr.on("data", (d) => serverErr.push(d.toString()));
const api = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(BASE + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const login = async (email) => (await api("/api/auth/dev-login", { method: "POST", body: { email, deviceId: "device-names-apart" } })).body?.token;
const rows = async (path, tok) => (await api(path, { token: tok })).body?.rows ?? [];
const pool = new pg.Pool({ connectionString: DB });
const q = async (t, p) => (await pool.query(t, p)).rows;

try {
  for (let i = 0; i < 60; i++) { try { const r = await api("/api/health"); if (r.body?.db === "ok") break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  const office = await login("registrar@example.invalid");    // schooladmin, Hilton: the school office
  const head = await login("sarah@example.invalid");          // directorofsport, Hilton
  const coach = await login("coach@example.invalid");         // coach, Hilton 1XI
  const NAME = "Lwazi Twinname";
  const clean = () => q(`delete from player where school_id = $1 and full_name ilike 'lwazi twinname'`, [HIL]);
  const load = (tok, lines) => api("/api/import/players", { method: "POST", token: tok, body: { schoolId: HIL, commit: true,
    csv: ["full_name,team_code,squad_no,born,different_boy", ...lines].join("\r\n") } });
  const boys = () => q(`select id, team_code, squad_no, to_char(born, 'YYYY-MM-DD') as born from player where school_id = $1 and full_name = $2 order by born`, [HIL, NAME]);
  await clean();
  try {
    group("The import keeps two boys of one name apart");
    await load(office, [`${NAME},1XI,71,2009-02-03,`]);
    ok("the first boy is loaded", (await boys()).length === 1);
    const alone = await load(office, [`${NAME},2XI,,,`]);
    ok("one boy of the name, and the name alone: held, with his side, asking for a date of birth or the same boy",
       /already at the school \(1XI, no\. 71\)/.test(JSON.stringify(alone.body)) && /no in different_boy/.test(JSON.stringify(alone.body)) && (await boys())[0].team_code === "1XI", JSON.stringify(alone.body).slice(0, 300));
    const undated = await q(`update player set born = null where school_id = $1 and full_name = $2 returning id`, [HIL, NAME]).catch(() => []);
    if (undated.length) {
      const dated = await load(office, [`${NAME},U15A,72,2011-05-06,`]);
      ok("a boy with no date of birth on record is not given another boy's by the name alone",
         /no date of birth on record/.test(JSON.stringify(dated.body)) && (await boys())[0].born === null, JSON.stringify(dated.body).slice(0, 300));
      await q(`update player set born = '2009-02-03' where id = $1`, [undated[0].id]);
    }
    const typo = await load(office, [`${NAME},U15A,72,2011-05-06,`]);
    ok("a second date of birth is not written over the first, and the line says how to add a different boy",
       /different_boy/.test(JSON.stringify(typo.body)) && (await boys()).length === 1 && (await boys())[0].born === "2009-02-03", JSON.stringify(typo.body).slice(0, 300));
    await load(office, [`${NAME},U15A,72,2011-05-06,yes`]);
    const [older, younger] = await boys();
    ok("yes in different_boy gives him his own record", (await boys()).length === 2 && younger?.team_code === "U15A" && older.team_code === "1XI");
    const which = await load(office, [`${NAME},2XI,,,`]);
    ok("a line with the name alone asks which, naming both sides",
       /1XI, no\. 71; U15A, no\. 72/.test(JSON.stringify(which.body)) && (await boys()).every((b) => b.team_code !== "2XI"), JSON.stringify(which.body).slice(0, 300));
    await load(office, [`${NAME},,73,2011-05-06,`]);
    ok("his date of birth says which, and only his record moves", (await boys())[1].squad_no === 73 && (await boys())[0].squad_no === 71);

    group("One boy is not entered twice, whichever door");
    const twice = await q(`insert into player (school_id, full_name, team_code, born) values ($1, 'LWAZI  twinname', 'U15A', '2011-05-06') returning id`, [HIL]).then(() => null, (e) => e);
    ok("the database refuses the same name and date of birth", twice?.constraint === "player_same_boy_twice");

    group("A list says which");
    const seen = (await rows("/api/read/players", head)).filter((p) => p.full_name === NAME);
    ok("the roster read marks each by his side", seen.length === 2 && seen.map((p) => p.name_mark).sort().join() === "1XI,U15A", JSON.stringify(seen.map((p) => p.name_mark)));
    ok("...and nobody else on it", (await rows("/api/read/players", head)).filter((p) => p.name_mark).length === 2);
    await q(`update player set team_code = '1XI' where id = $1`, [younger.id]);
    const together = (await rows("/api/read/players", coach)).filter((p) => p.full_name === NAME).map((p) => p.name_mark).sort();
    ok("on one side, the squad number tells them apart", together.join("|") === "1XI, no. 71|1XI, no. 73", JSON.stringify(together));
    const members = (await rows("/api/read/memberships", head)).filter((m) => [older.id, younger.id].includes(m.player_id)).map((m) => m.full_name);
    ok("a read that only names a boy carries the mark in his name", members.length > 0 && members.every((n) => /^Lwazi Twinname\s\(1XI,\sno\.\s7[13]\)$/.test(n)), JSON.stringify(members));

    group("A notice says which");
    await q(`insert into injury (player_id, school_id, injury_type, date_injured) values ($1, $2, 'Walk strain', current_date)`, [younger.id, HIL]);
    const [n] = await q(`select title || ' ' || body as t from notification where school_id = $1 and body like '%Walk strain%' order by published_at desc limit 1`, [HIL]);
    ok("an injury notice names him with his mark, and no date of birth", /Lwazi Twinname \(1XI, no\. 73\)/.test(n?.t ?? "") && !/2011/.test(n?.t ?? ""), n?.t);
    await q(`delete from injury where player_id = $1`, [younger.id]);
  } finally { await clean().catch((e) => console.log("  (left behind:", e.message, ")")); }
} catch (e) {
  fail++;
  console.log("  ✗ threw:", e.message, serverErr.join("").slice(-600));
} finally {
  server.kill();
  await pool.end();
}
console.log(`\n${"─".repeat(52)}\nNAMES-APART SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
