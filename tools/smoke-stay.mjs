#!/usr/bin/env node
/**
 * Staying signed in, over HTTP (db/220, services/api/auth/stay.mjs), with real keys:
 * off, nothing changes; on, a phone's key renews its own session and opens another
 * after a refresh; and what ends it. The pad's key is made here too, and outlives a
 * new code from the office: a scorer never loses a match by signing in elsewhere.
 *
 *   node tools/migrate.mjs --reset --seed && node tools/smoke-stay.mjs
 */
import { spawn } from "node:child_process";
import pg from "pg";
import { newPadKeyPair, padAuthorization, padProof, padPublicJwk } from "@scrbrd/sync/pad-proof";
import { appUrl, ownerUrl, port, refuseUnlessLocal } from "./db-url.mjs";
import { padOpensOn } from "./walk-fixture.mjs";

refuseUnlessLocal("smoke-stay");
const PORT = port(8961), API = `http://127.0.0.1:${PORT}`;
const PARENT = "parent@example.invalid", OFFICE = "registrar@example.invalid", OWNER = "owner@example.invalid", SCORER = "scorer@example.invalid";
let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {any} */ c, /** @type {any} */ d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, "—", JSON.stringify(d)?.slice(0, 400)); } };
const pool = new pg.Pool({ connectionString: ownerUrl() });
let said = "";
const srv = spawn(process.execPath, ["services/api/server.mjs"], { env: { ...process.env, DATABASE_URL: appUrl(), PORT: String(PORT), NODE_ENV: "development", ALLOW_DEV_LOGIN: "1", SESSION_SECRET: "stay-walk" }, stdio: ["ignore", "pipe", "pipe"] });
for (const s of [srv.stdout, srv.stderr]) s.on("data", (d) => { said += d; });

/** @param {string} path @param {any} [body] @param {string | null} [token] @param {Record<string, string>} [more] @returns {Promise<any>} */
const call = async (path, body, token, more = {}) => {
  const r = await fetch(API + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...more }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
const sid = (/** @type {string} */ t) => JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString()).sid;
const pair = await newPadKeyPair(), jwk = await padPublicJwk(pair), other = await newPadKeyPair();
const login = (/** @type {string} */ deviceId, email = PARENT, keep = true) => call("/api/auth/dev-login", { email, deviceId, stay: { jwk, keep } });
/** @param {string} key @param {string | null} [session] @param {{ by?: CryptoKeyPair, says?: string, challenge?: string }} [o] */
const renew = async (key, session = null, { by = pair, says, challenge } = {}) => {
  if (!challenge) { const c = await call("/api/auth/stay/challenge", { key }); if (!c.challenge) return c; challenge = c.challenge; }
  const text = `scrbrd-stay-1.${says ?? key}.${challenge}.${session ?? "-"}`;
  const sig = Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, by.privateKey, new TextEncoder().encode(text))).toString("base64url");
  return { ...await call("/api/auth/stay/renew", { key, challenge, session, sig }), challenge };
};
const works = async (/** @type {string} */ token) => (await call("/api/session", null, token)).status === 200;

try {
  for (let i = 0; i < 120; i++) { try { if ((await call("/api/health")).db === "ok") break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 250)); }
  await pool.query("delete from stay_switch");

  console.log("Off");
  let a = await login("stay-a");
  ok("a sign-in is as it was: a token and no key", a.token && !a.stay && await works(a.token), a);
  ok("and the sign-in page is told so", (await call("/api/health")).stay === "off");

  console.log("The owner's switch");
  const owner = (await call("/api/auth/dev-login", { email: OWNER, deviceId: "stay-owner" })).token;
  ok("a parent neither reads nor turns it", (await call("/api/stay-signed-in", null, a.token)).status === 403 && (await call("/api/stay-signed-in", { on: true }, a.token)).error === "not_owner");
  const before = await call("/api/stay-signed-in", null, owner), turned = await call("/api/stay-signed-in", { on: true }, owner);
  ok("he reads that it is off, and turns it on", before.on === false && turned.on === true, { before, turned });
  ok("twice is said", (await call("/api/stay-signed-in", { on: true }, owner)).error === "already_on");
  ok("the sign-in page is told", (await call("/api/health")).stay === "on");

  console.log("Renewing");
  a = await login("stay-a"); const b = await login("stay-b");
  ok("each phone has its own key", a.stay?.key && b.stay?.key && a.stay.key !== b.stay.key, a);
  const same = await renew(a.stay.key, sid(a.token));
  ok("in the session it names", same.token && same.resumed === false && sid(same.token) === sid(a.token) && await works(same.token), same);
  const fresh = await renew(a.stay.key);
  ok("after a refresh, in a new one", fresh.resumed === true && sid(fresh.token) !== sid(a.token) && await works(fresh.token), fresh);
  ok("a challenge is good once", (await renew(a.stay.key, null, { challenge: same.challenge })).error === "stay_proof");
  ok("another phone's signature is not this one's", (await renew(a.stay.key, null, { by: other })).error === "stay_proof");
  ok("words for another key are not these", (await renew(a.stay.key, null, { says: b.stay.key })).error === "stay_proof");
  ok("a key nobody made is over", (await renew("00000000-0000-4000-8000-000000000000")).error === "stay_over");
  ok("and none of it ended the phone's", (await renew(a.stay.key)).token);
  const add = await call("/api/auth/sign-ins", { idToken: "x" }, fresh.token);
  ok("a refreshed session adds no way to sign in", add.status === 403 && add.error === "sign_in_lately" && /sign in again/.test(add.detail ?? ""), add);
  ok("a sign-in of the last half hour is asked for Google's word as ever", (await call("/api/auth/sign-ins", { idToken: "x" }, a.token)).error !== "sign_in_lately");

  console.log("A device not kept");
  const c = await login("stay-c", PARENT, false);
  ok("renews in its own session", (await renew(c.stay.key, sid(c.token))).token);
  ok("and a refresh asks for a sign-in", (await renew(c.stay.key)).error === "stay_over");

  console.log("What ends it");
  await call("/api/auth/sign-out", {}, fresh.token);
  const gone = await renew(a.stay.key);
  ok("signed out: that phone's is over, by name", gone.status === 401 && gone.error === "session_revoked" && !(await works(a.token)), gone);
  ok("the other phone's is not", (await renew(b.stay.key)).token);
  await pool.query("update auth_device_key set used_at = now() - interval '31 days', made_at = now() - interval '31 days' where id = $1", [b.stay.key]);
  ok("thirty-one days unopened: over, and the page may be kept", (await renew(b.stay.key)).error === "stay_over");

  console.log("A new code, and the pad");
  const s = await login("stay-pad", SCORER), sUser = (await call("/api/session", null, s.token)).user;
  const m = (await call("/api/read/matches", null, s.token)).rows.find((/** @type {any} */ r) => !["complete", "abandoned", "cancelled"].includes(r.status));
  await padOpensOn(m?.id);   // a pad opens 30 minutes before its match (db/253)
  const claim = await call(`/api/matches/${m?.id}/session/claim`, { device: "stay-pad" }, s.token);
  const padPair = await newPadKeyPair();
  const pad = await call(`/api/matches/${m?.id}/session/pad-credential`, { jwk: await padPublicJwk(padPair) }, s.token);
  ok("the scorer's pad has its own key", claim.status === 200 && pad.credential, { m: m?.id, claim, pad });
  const office = (await call("/api/auth/dev-login", { email: OFFICE, deviceId: "stay-office" })).token;
  const code = await call("/api/auth/invite", { userId: sUser.id }, office);
  const again = await call("/api/auth/redeem", { email: SCORER, code: code.code, deviceId: "stay-new", stay: { jwk, keep: true } });
  ok("she signs in with a code on another phone", again.token && again.stay?.key, { code: Object.keys(code), again });
  ok("the first phone is out at once", !(await works(s.token)) && (await renew(s.stay.key)).error === "session_revoked");
  const path = `/api/matches/${m?.id}/session/heartbeat`, body = { device: "stay-pad", epoch: claim.epoch };
  const beat = await call(path, body, null, { authorization: padAuthorization(await padProof({ credentialId: pad.credential, privateKey: padPair.privateKey, method: "POST", path, bodyText: JSON.stringify(body) })) });
  ok("and her pad still sends", beat.status === 200, beat);

  console.log("Off again");
  ok("he turns it off", (await call("/api/stay-signed-in", { on: false }, owner)).on === false);
  ok("no phone renews, and the tokens out run to their end", (await renew(again.stay.key)).error === "stay_over" && await works(again.token));
} catch (/** @type {any} */ e) { fail++; console.log("  ✗ stopped:", e.stack); }
finally {
  await pool.query("delete from stay_switch"); await pool.end(); srv.kill();
}
if (fail) console.log(said.slice(-1500));
console.log(`\nsmoke-stay: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
