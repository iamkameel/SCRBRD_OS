#!/usr/bin/env node
/**
 * The second sign-in step's keys over the wire (db/212,
 * services/api/auth/second-step-api.mjs), with test phones that sign as real
 * ones do (tools/test-passkey.mjs).
 *
 * In the order a school would do it: the owner sets his phone up and confirms it
 * with his secret, once; he confirms the principal by the six digits, the
 * principal the medic, and the two safeguarding officers follow; the step is
 * turned on for the platform and then the school. Then what each act opens and
 * closes: a pass, Lock now, a printed code, a lost phone. A wrong try is counted
 * across separate requests: five digits end the number, five codes lock them.
 *
 *   node tools/migrate.mjs --reset --seed
 *   node tools/smoke-second-step-keys.mjs
 *
 * It leaves the step off and no key behind, whatever happened.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import pg from "pg";
import { ownerUrl, appUrl, port, refuseUnlessLocal } from "./db-url.mjs";
import { testPasskey, changed } from "./test-passkey.mjs";

refuseUnlessLocal("smoke-second-step-keys");
const HIL = "11111111-1111-1111-1111-111111111111";
const RP = "localhost", ORIGIN = "http://localhost:5173";
const OWNER_SECRET = "walk-not-a-key", RECOVERY = "walk-not-a-key-either";
const hash = (/** @type {string} */ s) => createHash("sha256").update(s).digest("hex");
const SETTINGS = { SECOND_STEP_RP_ID: RP, SECOND_STEP_ORIGINS: ORIGIN, OWNER_KEY_SECRET_HASH: hash(OWNER_SECRET), OWNER_RECOVERY_SECRET: RECOVERY };

let pass = 0, fail = 0;
const ok = (n, c, detail = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, detail ? `\n      ${typeof detail === "string" ? detail.slice(0, 600) : JSON.stringify(detail).slice(0, 600)}` : ""); } };
const group = (t) => console.log("\n" + t);

const owner = new pg.Pool({ connectionString: ownerUrl() });
const q = async (t, p) => (await owner.query(t, p)).rows;

/** Everything any server said, to be searched for what may never be there. */
let said = "";
const servers = [];
async function serve(base, env) {
  const PORT = port(base);
  const child = spawn(process.execPath, ["services/api/server.mjs"], {
    env: { ...process.env, SECOND_STEP_RP_ID: "", SECOND_STEP_ORIGINS: "", OWNER_KEY_SECRET_HASH: "", OWNER_RECOVERY_SECRET: "",
           DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "smoke-second-step-keys-walk", ...env },
    stdio: ["ignore", "pipe", "pipe"] });
  servers.push(child);
  for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { said += d; });
  const api = async (path, { method = "POST", token, body = {}, headers = {} } = {}) => {
    const res = await fetch(`http://127.0.0.1:${PORT}${path}`, {
      method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
      body: method === "GET" ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: JSON.parse(text), text, cache: res.headers.get("cache-control"),
             state: res.headers.get("scrbrd-second-step"), covered: res.headers.get("scrbrd-covered") };
  };
  for (let i = 0; i < 80; i++) {
    try { if ((await api("/api/health", { method: "GET" })).body.db === "ok") return api; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("the server did not start");
}

/** The step off, and no key, code or try left: a confirmation is never deleted but here. */
async function clean() {
  const c = await owner.connect();
  try {
    await c.query("begin");
    await c.query("delete from second_step_switch");
    await c.query("alter table second_step_confirmation disable trigger second_step_confirmation_kept");
    for (const t of ["second_step_confirmation", "second_step_key", "second_step_code", "second_step_challenge", "second_step_try"]) await c.query(`delete from ${t}`);
    await c.query("alter table second_step_confirmation enable trigger second_step_confirmation_kept");
    await c.query("update auth_session set step_at = null, step_by = null where step_at is not null");
    await c.query("update role_assignment set active = false where person_id in (select id from app_user where email = 'dso2.walk@example.invalid')");
    await c.query("update app_user set active = false where email = 'dso2.walk@example.invalid'");
    await c.query("commit");
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}

try {
  const api = await serve(8872, SETTINGS);
  const step = (route, token, body, more = {}) => api(`/api/second-step/${route}`, { token, body, ...more });
  const get = (route, token) => api(`/api/second-step/${route}`, { method: "GET", token });
  const id = Object.fromEntries((await q("select email, id from app_user")).map((r) => [r.email, r.id]));
  const [{ id: SECOND }] = await q("insert into app_user (name, email, role, school_id) values ('Walk Second Officer', 'dso2.walk@example.invalid', 'dso', $1) returning id", [HIL]);
  await q("insert into role_assignment (person_id, role, school_id) values ($1, 'dso', $2)", [SECOND, HIL]);
  id["dso2.walk@example.invalid"] = SECOND;

  let device = 0;
  /** A person on one device: her token, her phone, and what she does with it. */
  const person = async (email, kind = "ec") => {
    const me = { email, id: id[email], kind, phone: null, token: "", signIn: null, setUp: null, pass: null };
    me.signIn = async () => (me.token = (await api("/api/auth/dev-login", { body: { email, deviceId: `walk-keys-${++device}` } })).body.token);
    me.challenge = async (what) => (await step("challenge", me.token, { for: what })).body.challenge;
    me.setUp = async () => { me.phone = testPasskey({ rpId: RP, origin: ORIGIN, kind }); return step("set-up", me.token, { ...me.phone.create(await me.challenge("set_up")), deviceName: "Walk phone" }); };
    me.pass = async (c = {}) => step("pass", me.token, me.phone.get(await me.challenge("pass"), c));
    await me.signIn();
    return me;
  };
  const boss = await person("owner@example.invalid", "rsa"), head = await person("principal@example.invalid"), medic = await person("medical@example.invalid", "rsa");
  const dso = await person("dso@example.invalid"), dso2 = await person("dso2.walk@example.invalid"), coach = await person("coach@example.invalid");
  const office = await person("registrar@example.invalid");
  const waitingFor = async (who, whom) => (await get("waiting", who.token)).body.rows.find((w) => w.personId === whom.id);
  const confirm = (who, w, digits) => step("confirm", who.token, { keyId: w?.keyId, role: w?.role, schoolId: w?.schoolId ?? null, digits });
  /** Set up, and confirmed by the six digits on a call. */
  const throughCall = async (who, by) => {
    const up = await who.setUp();
    return confirm(by, await waitingFor(by, who), up.body.digits);
  };

  group("The address, and who may begin");
  {
    ok("the server says the address is set", (await api("/api/health", { method: "GET" })).body.second_step === "configured");
    const c = await step("challenge", medic.token, { for: "set_up" });
    ok("a challenge: 32 bytes, this address, kept nowhere", c.status === 200 && Buffer.from(c.body.challenge, "base64url").length === 32 && c.body.rpId === RP && c.cache === "no-store", c);
    const [kept] = await q("select hash, session_id from second_step_challenge");
    ok("the database has only its hash", kept.hash !== c.body.challenge && !JSON.stringify(kept).includes(c.body.challenge));
    ok("nobody signed in: 401", (await step("challenge", undefined, { for: "pass" })).status === 401);
    const not = await coach.setUp();
    ok("a coach is not asked for this", not.status === 403 && not.body.error === "not_asked", not);
    ok("a coach has nobody to confirm", (await get("waiting", coach.token)).body.rows.length === 0);
    const pad = await api("/api/second-step/lock", { headers: { authorization: "ScrbrdPad walk" } });
    ok("a pad's credential reaches none of it", pad.status === 403 && pad.body.error === "pad_scope", pad);
  }

  group("The owner sets up, and his secret confirms it: once");
  {
    const early = await step("owner-confirm", boss.token, { secret: OWNER_SECRET });
    ok("before a phone is set up, the right secret does nothing", early.status === 409 && early.body.error === "set_up_first", early);
    const up = await boss.setUp();
    ok("set up, with six digits", up.status === 200 && /^[0-9]{6}$/.test(up.body.digits) && up.cache === "no-store", up);
    const mine = await get("key", boss.token);
    ok("his key waits", mine.body.setUp === true && mine.body.waiting === true && mine.body.credentialId === boss.phone.credentialId, mine);
    ok("it passes already", (await boss.pass()).status === 200);
    const on = await step("turn-on", boss.token, { schoolId: null });
    ok("...but turns nothing on until it is confirmed", on.status === 409 && on.body.error === "not_confirmed", on);
    const wrong = await step("owner-confirm", boss.token, { secret: "walk-wrong" }), recovery = await step("owner-confirm", boss.token, { secret: RECOVERY });
    ok("a wrong secret is refused, and so is the recovery one", [wrong, recovery].every((r) => r.status === 403 && r.body.error === "not_permitted"), [wrong.text, recovery.text]);
    const notHis = await step("owner-confirm", head.token, { secret: OWNER_SECRET });
    ok("anybody else with the right one is told the same", notHis.status === 403 && notHis.text === wrong.text, notHis);
    ok("the right one confirms it", (await step("owner-confirm", boss.token, { secret: OWNER_SECRET })).body.confirmed === true);
    ok("his key stands", (await get("key", boss.token)).body.waiting === false);
    const twice = await step("owner-confirm", boss.token, { secret: OWNER_SECRET });
    ok("the same secret is not good twice", twice.status === 409 && twice.body.error === "secret_used", twice);
  }

  group("A support hour's borrowed role is not one to confirm");
  {
    const support = await person("platform@example.invalid");
    const began = await api("/api/support/access", { token: support.token, body: { schoolId: HIL, role: "schooladmin", reason: "An invented reason, for this walk alone" } });
    ok("a support hour as the office", began.status === 200, began);
    const up = await support.setUp();
    const rows = (await get("waiting", boss.token)).body.rows.filter((w) => w.personId === support.id);
    ok("only the role that is his own waits", rows.map((w) => w.role).join() === "platformadmin", rows);
    const borrowed = await confirm(boss, { keyId: rows[0]?.keyId, role: "schooladmin", schoolId: HIL }, up.body.digits);
    ok("the borrowed one is not confirmed", borrowed.status === 403 && borrowed.body.error === "not_yours_to_confirm", borrowed);
    await api(`/api/support/access/${began.body.id}/end`, { token: support.token });
  }

  group("The principal, confirmed by six digits on a call; five wrong end them");
  {
    const up = await head.setUp();
    const w = await waitingFor(boss, head);
    ok("the owner sees who waits, for what, and when", w?.role === "principal" && w.schoolId === HIL && w.deviceName === "Walk phone" && Boolean(w.keyMadeAt), w);
    ok("...and nobody else does", !(await waitingFor(medic, head)) && !(await waitingFor(head, head)));
    const hers = (await get("key", head.token)).body;
    ok("she is told whose call it is, by role", hers.roles.map((r) => `${r.role} ${r.confirmer} ${r.confirmed}`).join() === "principal superadmin false" && hers.digitsUntil === up.body.digitsUntil, hers);
    const wrong = String((Number(up.body.digits) + 1) % 1_000_000).padStart(6, "0");
    const tries = [];
    for (let i = 0; i < 5; i++) tries.push(await confirm(boss, w, wrong));
    ok("each wrong try is counted, one request at a time", tries.map((t) => `${t.status} ${t.body.error} ${t.body.triesLeft}`).join() === "422 wrong_digits 4,422 wrong_digits 3,422 wrong_digits 2,422 wrong_digits 1,409 number_ended 0", tries.map((t) => t.text).join());
    const late = await confirm(boss, w, up.body.digits);
    ok("the fifth ended the number: the right one is refused", late.status === 409 && late.body.error === "number_ended", late);
    const no = await step("digits", head.token);
    ok("a new number asks her to pass first", no.status === 403 && no.body.error === "pass_first", no);
    await head.pass();
    const again = await step("digits", head.token);
    ok("...and is then shown", again.status === 200 && /^[0-9]{6}$/.test(again.body.digits) && again.cache === "no-store", again);
    await step("lock", boss.token);
    const locked = await confirm(boss, w, again.body.digits);
    ok("a confirmer who has not passed is asked to", locked.status === 403 && locked.body.error === "pass_first", locked);
    await boss.pass();
    ok("confirmed, typed with a space in it", (await confirm(boss, w, `${again.body.digits.slice(0, 3)} ${again.body.digits.slice(3)}`)).body.confirmed === true);
    const done = await confirm(boss, w, again.body.digits);
    ok("once", done.status === 409 && done.body.error === "already_confirmed", done);
    const after = (await get("key", head.token)).body;
    ok("her own screen hears it, and that the number is used up", after.roles[0].confirmed === true && after.digitsUntil === null, after);
  }

  group("The medic, by the principal; who else is told nothing");
  {
    const first = await medic.setUp();
    const w = await waitingFor(head, medic);
    ok("the principal sees her", w?.role === "medical", w);
    const none = "00000000-0000-0000-0000-000000000000";
    const notHers = await confirm(boss, w, first.body.digits);
    ok("the owner is told the principal confirms her", notHers.status === 403 && notHers.body.error === "the_principal_confirms", notHers);
    ok("the medic, who has not passed, is asked to first", (await confirm(medic, w, first.body.digits)).body.error === "pass_first");
    await medic.pass();
    const herself = await confirm(medic, w, first.body.digits), ghost = await confirm(medic, { ...w, keyId: none }, first.body.digits), other = await confirm(medic, { ...w, role: "principal" }, first.body.digits);
    ok("somebody who could not confirm it is told one thing, there or not", new Set([herself, ghost, other].map((r) => r.text)).size === 1 && ghost.status === 403 && ghost.body.error === "not_yours_to_confirm", [herself.text, ghost.text, other.text]);
    await head.pass();
    const refused = await step("refuse", head.token, { keyId: w.keyId, role: w.role, schoolId: w.schoolId });
    ok("refused on the call: the key goes, and her sessions with it", refused.body.refused === true && (await get("key", medic.token)).status === 401, refused);
    await medic.signIn();
    ok("...and nothing is set up", (await get("key", medic.token)).body.setUp === false);
    ok("set up again and confirmed", (await throughCall(medic, head)).body.confirmed === true);
  }

  group("A passkey's answers, refused one by one");
  {
    const c = await medic.challenge("pass"), signed = medic.phone.get(c);
    const bent = await step("pass", medic.token, { ...signed, signature: changed(signed.signature) });
    const elsewhere = await step("pass", medic.token, medic.phone.get(c, { origin: "https://evil.invalid" }));
    const unseen = await step("pass", medic.token, medic.phone.get(c, { flags: 1 }));
    ok("a changed byte, another origin, nobody verified: one word for all", [bent, elsewhere, unseen].every((r) => r.status === 422 && r.text === bent.text && r.body.error === "pass_refused"), [bent.text, elsewhere.text, unseen.text]);
    ok("the good one passes", (await step("pass", medic.token, medic.phone.get(c))).status === 200);
    const used = await step("pass", medic.token, medic.phone.get(c));
    ok("its challenge is not good twice", used.status === 409 && used.body.error === "challenge_ended", used);
    const theirs = await step("pass", medic.token, medic.phone.get(await head.challenge("pass")));
    ok("another session's challenge is refused", theirs.body.error === "challenge_ended", theirs);
    const old = await medic.challenge("pass");
    await q("update second_step_challenge set expires_at = now() - interval '1 second'");
    ok("an expired one is refused", (await step("pass", medic.token, medic.phone.get(old))).body.error === "challenge_ended");
    const back = await medic.pass({ counter: 1 });
    ok("a counter that went back is refused", back.status === 422 && back.body.error === "pass_refused", back);
    const hers = await step("pass", medic.token, head.phone.get(await medic.challenge("pass")));
    ok("somebody else's phone is refused", hers.body.error === "pass_refused", hers);
    const big = await step("pass", medic.token, { ...signed, clientData: "A".repeat(200_000) });
    ok("oversized input is refused", big.status === 422, big.status);
    const taken = await step("set-up", office.token, medic.phone.create(await office.challenge("set_up")));
    ok("a phone's key already here is refused, not explained", taken.status === 422 && taken.body.error === "key_refused", taken);
  }

  group("Turning it on: the platform, then a school that is ready");
  const INJURIES = "/api/read/injuries";
  const read = (who) => api(INJURIES, { method: "GET", token: who.token });
  {
    await boss.pass();
    ok("off: the medic's records say nothing of a step", (await read(medic)).state === null);
    const early = await step("turn-on", boss.token, { schoolId: HIL });
    ok("a school before the platform is refused", early.status === 409 && early.body.error === "platform_first", early);
    ok("...and who has no confirmed phone is listed with the no", early.body.notConfirmed.some((n) => n.personId === office.id && n.role === "schooladmin") && !early.body.notConfirmed.some((n) => n.personId === medic.id), early.body.notConfirmed);
    ok("left out, a school is not the platform", (await step("turn-on", boss.token, {})).status === 400);
    const notHis = await step("turn-on", head.token, { schoolId: null });
    ok("the principal cannot", notHis.status === 403 && notHis.body.error === "not_permitted", notHis);
    const logged = async () => (await q("select count(*)::int as n from access_log where resource = 'second_step' and 'turned_on' = any(fields)"))[0].n;
    const before = await logged(), look = await step("turn-on", boss.token, { schoolId: null, look: true });
    ok("a look says it could be turned on, and who would be shut out", look.status === 200 && look.body.ready === true && look.body.on === undefined && Array.isArray(look.body.notConfirmed), look);
    ok("...and turns nothing on, and logs nothing", !(await q("select 1 from second_step_switch")).length && (await logged()) === before);
    ok("a look is for the owner alone", (await step("turn-on", head.token, { schoolId: null, look: true })).status === 403);
    ok("...and is yes or no", (await step("turn-on", boss.token, { schoolId: null, look: "yes" })).status === 400);
    ok("the platform is on", (await step("turn-on", boss.token, { schoolId: null })).body.on === true);
    ok("...and the school is not yet", (await read(medic)).state === null);
    const officers = await step("turn-on", boss.token, { schoolId: HIL });
    ok("the school needs two confirmed officers", officers.status === 409 && officers.body.error === "two_confirmed_officers", officers);
    ok("the first officer, by the owner", (await throughCall(dso, boss)).body.confirmed === true);
    await dso.pass();
    ok("the second, by the first", (await throughCall(dso2, dso)).body.confirmed === true);
    await medic.pass();
    const ready = await step("turn-on", boss.token, { schoolId: HIL, look: true });
    ok("a look at a ready school names who would be shut out, and it is still off", ready.body.ready === true && ready.body.notConfirmed.some((n) => n.personId === office.id)
      && !(await q("select 1 from second_step_switch where school_id = $1", [HIL])).length, ready);
    const on = await step("turn-on", boss.token, { schoolId: HIL });
    ok("the school is on, with who is shut out until confirmed", on.body.on === true && on.body.notConfirmed.some((n) => n.personId === office.id), on);
    ok("once", (await step("turn-on", boss.token, { schoolId: HIL })).body.error === "already_on");
  }

  group("What opens, and what closes");
  const open = async (who) => { const r = await read(who); return `${r.state} ${r.covered ?? "-"}`; };
  const SHUT = "medical.details.read,medical.nature.read";
  const sorted = (s) => s.replace(/ (.+)$/, (_, c) => ` ${c.split(",").sort().join()}`);
  let codes = [];
  {
    ok("passed: open", await open(medic) === "fresh -", await open(medic));
    const elsewhere = await person("medical@example.invalid");
    ok("...in that session alone", sorted(await open(elsewhere)) === `stale ${SHUT}`, await open(elsewhere));
    ok("not set up: shut", sorted(await open(office)).startsWith("not_set_up "), await open(office));
    await office.setUp();
    ok("set up and not confirmed: shut", sorted(await open(office)).startsWith("waiting "), await open(office));
    ok("a coach is asked nothing", (await read(coach)).state === null);
    ok("Lock now: shut", (await step("lock", medic.token)).body.locked === true && sorted(await open(medic)) === `stale ${SHUT}`, await open(medic));
    const no = await step("codes", medic.token);
    ok("locked, she cannot print codes", no.status === 403 && no.body.error === "pass_first", no);
    await medic.pass();
    const printed = await step("codes", medic.token, {}, { headers: { "idempotency-key": "walk-codes-once" } });
    codes = printed.body.codes ?? [];
    ok("passed, she prints eight, shown once", codes.length === 8 && new Set(codes).size === 8 && codes.every((c) => /^\w{4}-\w{4}-\w{4}$/.test(c)) && printed.cache === "no-store", printed);
    ok("...and no receipt keeps them, though a key was sent", (await q("select count(*)::int as n from request_replay where body::text like '%' || $1 || '%'", [codes[0]]))[0].n === 0);
    await step("lock", medic.token);
    const used = await step("code", medic.token, { code: ` ${codes[0].toLowerCase().replaceAll("-", " ")}` });
    ok("a printed code opens them, typed as she likes", used.status === 200 && await open(medic) === "fresh -", used);
    const add = await step("set-up", medic.token, testPasskey({ rpId: RP, origin: ORIGIN }).create(await medic.challenge("set_up")));
    ok("...but adds no phone, and prints no codes", add.body.error === "pass_first" && (await step("codes", medic.token)).body.error === "pass_first", add);
    const notices = await q("select title from notification where recipient_id = $1", [head.id]);
    ok("the principal, who confirmed her, is told", notices.some((n) => n.title === "A spare code was used"), notices);
  }

  group("What a printed code reads and does not do: a concern, and the never-public mark");
  {
    const raised = await api("/api/safeguarding/concerns", { token: coach.token, body: { schoolId: HIL, aboutKind: "unknown", nature: ["other"], certainty: "suspicion", howLearned: "told", account: "An invented concern, raised for this walk alone, long enough to be taken." } });
    const [{ id: CONCERN }] = await q("select id from safeguarding_concern where reference = $1", [raised.body.reference]);
    const [{ id: BOY }] = await q("select p.id from player p where p.school_id = $1 and not exists (select 1 from player_never_public m where m.player_id = p.id) order by p.id limit 1", [HIL]);
    const at = async (who, path, body) => {
      const r = await fetch(`http://127.0.0.1:${port(8872)}${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${who.token}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: r.status, body: await r.json(), state: r.headers.get("scrbrd-second-step"), covered: r.headers.get("scrbrd-covered") };
    };
    const byCode = async (who) => { const eight = (await step("codes", who.token)).body.codes; await step("lock", who.token); return (await step("code", who.token, { code: eight[0] })).status; };
    await dso.pass(); await head.pass();
    ok("both pass with a code", await byCode(dso) === 200 && await byCode(head) === 200);
    const read = await at(dso, `/api/safeguarding/concerns/${CONCERN}`);
    ok("the officer reads the concern, and is told what the phone is for", read.status === 200 && /invented concern/.test(read.body.account) && read.body.canManage === false && read.state === "code" && read.covered === "safeguarding.concern.manage", read);
    const CLOSE = { outcome: "no_action", positionOfTrust: false };
    for (const [what, path, body] of [["close it", "close", CLOSE], ["share it", "shares", { withPersonId: head.id, what: ["summary"], reason: "An invented reason", openUntil: new Date(Date.now() + 864e5).toISOString() }]]) {
      const no = await at(dso, `/api/safeguarding/concerns/${CONCERN}/${path}`, body);
      ok(`...and may not ${what}`, no.status === 403 && no.body.error === "second_step_needed" && no.state === "code", no);
    }
    const mark = await at(head, `/api/players/${BOY}/never-public`, { reason: "An invented reason" });
    ok("the principal may not set the mark", mark.status === 403 && mark.body.error === "second_step_needed" && mark.state === "code", mark);
    await head.pass();
    ok("...and with the phone may", (await at(head, `/api/players/${BOY}/never-public`, { reason: "An invented reason" })).status === 200);
    await step("lock", head.token); await step("code", head.token, { code: (await (async () => { await head.pass(); return step("codes", head.token); })()).body.codes[0] });
    const seen = await at(head, `/api/players/${BOY}/public-name`);
    ok("a code reads the mark", seen.status === 200 && Boolean(seen.body.mark), seen);
    const off = await at(head, `/api/players/${BOY}/never-public/end`, {});
    ok("...and does not take it off", off.status === 403 && off.body.error === "second_step_needed" && (await q("select 1 from player_never_public where player_id = $1 and ended_on is null", [BOY])).length === 1, off);
    await head.pass(); await at(head, `/api/players/${BOY}/never-public/end`, {});
    await dso.pass();
    ok("the phone closes the concern", (await at(dso, `/api/safeguarding/concerns/${CONCERN}/close`, CLOSE)).status === 200);
    ok("nothing answers how many notices wait", (await get("notices", dso.token)).status === 404);
  }

  group("Five wrong codes, in five requests");
  {
    await step("lock", medic.token);
    const tries = [await step("code", medic.token, { code: codes[0] })];
    ok("a used code is a wrong one", tries[0].status === 422 && tries[0].body.error === "wrong_code", tries[0]);
    for (let i = 0; i < 4; i++) tries.push(await step("code", medic.token, { code: "0000-0000-0000" }));
    ok("the fifth locks them", tries.map((t) => t.body.error).join() === "wrong_code,wrong_code,wrong_code,wrong_code,codes_locked" && tries[4].status === 423, tries.map((t) => t.text).join());
    ok("a right one is then refused", (await step("code", medic.token, { code: codes[1] })).body.error === "codes_locked" && (await step("lost", medic.token, { code: codes[1] })).body.error === "codes_locked");
    ok("...and stays shut", sorted(await open(medic)) === `stale ${SHUT}`);
    ok("her phone still passes", (await medic.pass()).status === 200 && await open(medic) === "fresh -");
    await q("update second_step_try set locked_until = now() - interval '1 second' where person_id = $1", [medic.id]);
  }

  group("A lost phone");
  {
    const lost = await step("lost", medic.token, { code: codes[1] });
    ok("said with a code: the key ends", lost.status === 200 && lost.body.ended === true, lost);
    const out = await read(medic);
    ok("...and every session of hers", out.status === 401 && out.body.error === "session_revoked", out);
    await medic.signIn();
    ok("signed in again, all is shut", (await open(medic)).startsWith("not_set_up "), await open(medic));
    ok("her codes went with it", (await step("code", medic.token, { code: codes[2] })).body.error === "not_set_up");
    const same = await step("set-up", medic.token, medic.phone.create(await medic.challenge("set_up")));
    ok("the lost phone's key does not come back", same.status === 422 && same.body.error === "key_refused", same);
    await head.pass();
    ok("a new phone, confirmed as before", (await throughCall(medic, head)).body.confirmed === true && (await medic.pass()).status === 200 && await open(medic) === "fresh -");
    const notHers = await step("lost-for", dso.token, { personId: medic.id }), nobody = await step("lost-for", dso.token, { personId: "00000000-0000-0000-0000-000000000000" });
    ok("only who confirms her may end it for her, and nobody learns whether it is there", notHers.status === 403 && notHers.body.error === "not_yours_to_end" && notHers.text === nobody.text, [notHers.text, nobody.text]);
    ok("the principal does, on a call", (await step("lost-for", head.token, { personId: medic.id })).body.ended === true && (await read(medic)).status === 401);
  }

  group("With the settings unset, or wrong");
  {
    await clean();
    const bare = await serve(8873, {});
    const token = (await bare("/api/auth/dev-login", { body: { email: "medical@example.invalid", deviceId: "walk-keys-bare" } })).body.token;
    ok("the server says so", (await bare("/api/health", { method: "GET" })).body.second_step === "not_configured");
    const asked = [];
    for (const [r, body] of [["challenge", { for: "pass" }], ["set-up", {}], ["pass", {}]]) asked.push(await bare(`/api/second-step/${r}`, { token, body }));
    ok("set-up and pass answer second_step_not_configured", asked.every((r) => r.status === 501 && r.body.error === "second_step_not_configured"), asked.map((r) => r.text).join());
    const own = await bare("/api/second-step/owner-confirm", { token, body: { secret: OWNER_SECRET } });
    ok("...and the owner's route is not open", own.status === 501 && own.body.error === "owner_key_not_configured", own);
    // The recovery secret's own hash, given as the owner's key secret's.
    const same = await serve(8874, { ...SETTINGS, SECOND_STEP_ORIGINS: "https://evil.invalid", OWNER_KEY_SECRET_HASH: hash(RECOVERY) });
    ok("an origin that is not under the name is malformed", (await same("/api/health", { method: "GET" })).body.second_step === "malformed");
    const both = await same("/api/second-step/owner-confirm", { token, body: { secret: RECOVERY } });
    ok("one secret for both doors: the route does not open", both.status === 501 && said.includes("same_as_recovery"), both);
  }

  group("The servers' logs");
  ok("no code, no secret and nobody's address", codes.length === 8 && ![...codes, OWNER_SECRET, RECOVERY, "example.invalid", "walk-wrong"].some((s) => said.includes(s)));
  ok("nothing went wrong that a route did not mean", !/second-step route →|internal_error/.test(said), said.split("\n").filter((l) => /→/.test(l)).join("\n"));
} catch (e) {
  ok(`the walk threw: ${e.stack?.slice(0, 400)}`, false);
} finally {
  try {
    await clean();
    const [left] = await q("select (select count(*) from second_step_switch)::int as switch, (select count(*) from second_step_key)::int as keys");
    ok("the step is off and no key is left", left.switch === 0 && left.keys === 0, left);
  } catch (e) { ok(`it did not clean up: ${e.message}`, false); }
  for (const s of servers) s.kill("SIGTERM");
  await owner.end();
  console.log(`\n${"─".repeat(52)}\nSECOND STEP KEYS SMOKE: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
