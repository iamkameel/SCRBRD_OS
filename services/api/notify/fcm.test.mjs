#!/usr/bin/env node
/**
 * The wire to FCM (NOTIFICATIONS.md D15): a token minted from the service
 * account, kept until five minutes before it expires, and shared; which
 * refusals are the device's own; and that nothing secret comes back in a
 * verdict. The key is made here, for this run. No network: fetch is a fake.
 *
 *   node services/api/notify/fcm.test.mjs
 */
import { createVerify, generateKeyPairSync } from "node:crypto";
import { fcmConfigured, fcmVerdict, serviceAccount, transportFromEnv } from "./fcm.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : JSON.stringify(d)); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = String(privateKey.export({ type: "pkcs8", format: "pem" }));
const ACCOUNT = { type: "service_account", project_id: "walk-project", client_email: "push@walk-project.invalid",
                  private_key: PEM, token_uri: "https://elsewhere.invalid/token" };
const env = (/** @type {Record<string, unknown>} */ over = {}) =>
  /** @type {any} */ ({ FCM_SERVICE_ACCOUNT: JSON.stringify({ ...ACCOUNT, ...over }) });
const PHONE = "phone-registration-token-0001";
const T0 = Date.parse("2026-12-23T08:00:00Z");
/** @param {number} status @param {unknown} body */
const answer = (status, body) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

/** A Google that mints and sends, and remembers. @param {{ mint?: () => Response, send?: () => Response }} [o] */
function google({ mint, send } = {}) {
  /** @type {{ url: string, headers: any, body: string }[]} */
  const calls = [];
  let n = 0;
  const fetchImpl = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ init) => {
    calls.push({ url, headers: init.headers, body: init.body });
    if (url.includes("oauth2")) return mint ? mint() : answer(200, { access_token: `minted-${++n}`, expires_in: 3600 });
    return send ? send() : answer(200, { name: "sent" });
  });
  return { fetchImpl, calls, mints: () => calls.filter((c) => c.url.includes("oauth2")), sends: () => calls.filter((c) => !c.url.includes("oauth2")) };
}
const send = (/** @type {any} */ t) => t.send({ token: PHONE, platform: "web", payload: { data: { notificationId: "n1" } } });

group("Minting");
{
  const g = google();
  let now = T0;
  const t = transportFromEnv(env(), { fetchImpl: g.fetchImpl, now: () => now });
  ok("the service account is a transport", t?.name === "fcm");
  const both = await Promise.all([send(t), send(t), send(t)]);
  ok("three sends at once go", both.every((v) => v.ok));
  ok("...on one exchange", g.mints().length === 1);
  ok("...at Google's endpoint, not the key file's own", g.mints()[0].url === "https://oauth2.googleapis.com/token");
  const form = new URLSearchParams(g.mints()[0].body);
  ok("the grant is the JWT bearer's", form.get("grant_type") === "urn:ietf:params:oauth:grant-type:jwt-bearer");
  const [h, c, s] = String(form.get("assertion")).split(".");
  const read = (/** @type {string} */ x) => JSON.parse(Buffer.from(x, "base64url").toString());
  ok("RS256", read(h).alg === "RS256" && read(h).typ === "JWT");
  ok("signed by the account's key", createVerify("RSA-SHA256").update(`${h}.${c}`).verify(publicKey, Buffer.from(s, "base64url")));
  ok("the claims: who, for what, to whom, for an hour", JSON.stringify(read(c)) === JSON.stringify({
    iss: ACCOUNT.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token", iat: T0 / 1000, exp: T0 / 1000 + 3600 }), read(c));
  ok("sent to the account's project, with the minted token",
     g.sends()[0].url === "https://fcm.googleapis.com/v1/projects/walk-project/messages:send"
     && g.sends()[0].headers.authorization === "Bearer minted-1");
  ok("the message is the phone and the payload, nothing else",
     g.sends()[0].body === JSON.stringify({ message: { token: PHONE, data: { notificationId: "n1" } } }));
  now = T0 + 55 * 60_000 - 1;
  await send(t);
  ok("kept until five minutes before it expires", g.mints().length === 1);
  now = T0 + 55 * 60_000;
  await send(t);
  ok("...then minted again", g.mints().length === 2 && g.sends().at(-1)?.headers.authorization === "Bearer minted-2");
}

group("Which environments can send");
{
  ok("nothing set: none", !fcmConfigured({}) && transportFromEnv({}) === null);
  ok("the key alone is enough", fcmConfigured(env()));
  ok("...in base64 too", fcmConfigured(/** @type {any} */ ({ FCM_SERVICE_ACCOUNT: Buffer.from(JSON.stringify(ACCOUNT)).toString("base64") })));
  ok("...with its newlines escaped twice", fcmConfigured(env({ private_key: PEM.replace(/\n/g, "\\n") })));
  ok("a key for another project than the one named: none", !fcmConfigured({ ...env(), FCM_PROJECT_ID: "scrbrd-os" }));
  ok("the same project named: fine", serviceAccount({ ...env(), FCM_PROJECT_ID: "walk-project" })?.projectId === "walk-project");
  for (const [what, e] of /** @type {[string, any][]} */ ([["not JSON", { FCM_SERVICE_ACCOUNT: "oops" }], ["no private key", env({ private_key: "" })],
      ["a private key that is none", env({ private_key: "-----BEGIN PRIVATE KEY-----\nxx\n-----END PRIVATE KEY-----" })], ["no email", env({ client_email: "" })]])) {
    ok(`${what}: none, and it does not throw`, !fcmConfigured(e) && transportFromEnv(e) === null);
  }
  const g = google();
  await send(transportFromEnv(/** @type {any} */ ({ FCM_PROJECT_ID: "p", FCM_ACCESS_TOKEN: "by-hand" }), { fetchImpl: g.fetchImpl }));
  ok("the manual token is used as it is, and nothing is minted", g.mints().length === 0 && g.sends()[0].headers.authorization === "Bearer by-hand");
}

group("Whose fault a refusal is");
{
  /** @type {string | null} */
  let said = null;
  const saying = (/** @type {string} */ words, /** @type {() => string} */ f) => { said = words; try { return f(); } finally { said = null; } };
  const fcm = (/** @type {string} */ status, /** @type {any[]} */ ...details) => JSON.stringify({ error: { status, message: said ?? `about ${PHONE}`, details } });
  const cases = /** @type {[string, number, string, boolean, string][]} */ ([
    ["a phone wiped", 404, fcm("NOT_FOUND", { errorCode: "UNREGISTERED" }), true, "fcm_404_UNREGISTERED"],
    ["a token that is no token", 400, saying("The registration token is not a valid FCM registration token",
      () => fcm("INVALID_ARGUMENT", { errorCode: "INVALID_ARGUMENT" })), true, "fcm_400_INVALID_ARGUMENT"],
    ["a message too big", 400, saying("Message is too big", () => fcm("INVALID_ARGUMENT", { errorCode: "INVALID_ARGUMENT" })), false, "fcm_400_INVALID_ARGUMENT"],
    ["a 400 that names nothing", 400, fcm("INVALID_ARGUMENT", { errorCode: "INVALID_ARGUMENT" }), false, "fcm_400_INVALID_ARGUMENT"],
    ["the token named among other faults", 400, fcm("INVALID_ARGUMENT", { fieldViolations: [{ field: "message.token" }, { field: "message.data" }] }), false, "fcm_400_INVALID_ARGUMENT"],
    ["...with the field named", 400, fcm("INVALID_ARGUMENT", { fieldViolations: [{ field: "message.token" }] }), true, "fcm_400_INVALID_ARGUMENT"],
    ["our message at fault", 400, fcm("INVALID_ARGUMENT", { fieldViolations: [{ field: "message.data" }] }), false, "fcm_400_INVALID_ARGUMENT"],
    ["a wrong project", 404, fcm("NOT_FOUND"), false, "fcm_404_NOT_FOUND"],
    ["our key refused", 401, fcm("UNAUTHENTICATED"), false, "fcm_401_UNAUTHENTICATED"],
    ["our key not allowed", 403, fcm("PERMISSION_DENIED"), false, "fcm_403_PERMISSION_DENIED"],
    ["Google down, in HTML", 503, "<html>", false, "fcm_503"],
    ["words where a code should be", 500, fcm(`about ${PHONE}`), false, "fcm_500"],
  ]);
  for (const [what, status, text, rejected, detail] of cases) {
    const v = fcmVerdict(status, text);
    ok(`${what}: ${rejected ? "the phone is retired" : "the phone is kept"}`, v.rejected === rejected && v.detail === detail, v);
  }
}

group("What a failure says");
{
  const quoting = () => answer(400, `{"error":"invalid_grant","error_description":"${ACCOUNT.client_email} ${PHONE}"}`);
  const bad = await send(transportFromEnv(env(), google({ mint: quoting })));
  ok("Google refuses the key: failed, not rejected, by a code", bad.ok === false && bad.rejected === false && bad.detail === "mint_refused_400", bad);
  const none = await send(transportFromEnv(env(), google({ mint: () => answer(200, {}) })));
  ok("no token in the answer", none.detail === "mint_no_token" && !none.rejected);
  const down = await send(transportFromEnv(env(), { fetchImpl: async () => { throw new Error(`connect ${PHONE}`); } }));
  ok("Google unreachable", down.detail === "mint_unreachable" && !down.rejected);
  const wire = google({ send: () => { throw new Error(`socket ${PHONE}`); } });
  ok("FCM unreachable", (await send(transportFromEnv(env(), wire))).detail === "fcm_unreachable");
  let first = true;
  const stale = google({ send: () => { const r = first ? answer(401, {}) : answer(200, {}); first = false; return r; } });
  const t = transportFromEnv(env(), stale);
  const refused = await send(t), again = await send(t);
  ok("a token FCM has just refused is not used again", refused.ok === false && !refused.rejected && again.ok && stale.mints().length === 2);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
