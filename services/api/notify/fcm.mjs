/**
 * SCRBRD — the wire to Firebase Cloud Messaging, and nothing else.
 *
 * This file is deliberately the thinnest thing in the notify module. Every
 * decision about WHO receives a notice and WHAT of it travels is made in
 * push-api.mjs against the database's own policies; this takes a token and an
 * already-decided payload and posts it. If it ever grows a branch that reads a
 * notification, a capability or a person, that branch is in the wrong file.
 *
 * NO CREDENTIAL LIVES IN THIS REPOSITORY, AND NONE LEAVES THIS FILE. FCM v1
 * wants an OAuth2 access token minted from a service-account key
 * (NOTIFICATIONS.md D15): FCM_SERVICE_ACCOUNT holds that key, a secret on the
 * service; an RS256 JWT is signed with node:crypto, exchanged at Google's token
 * endpoint, and the answer kept in memory until five minutes before it expires.
 * FCM_ACCESS_TOKEN stays as the manual path. What this file reports of a
 * failure is a short code of its own (`mint_refused_400`, `fcm_503`): never the
 * provider's text, a key, a device's token or a URL, because the caller writes
 * it to the delivery log.
 *
 * ONE PROJECT, scrbrd-os. The earlier prototypes had their own Firebase
 * projects and their own rules; none of that is inherited or referenced, and
 * the project id comes from the environment so that it cannot be quietly
 * pointed at another one by an import.
 */
import { createPrivateKey, createSign } from "node:crypto";

/**
 * What a transport says about one device: sent, or not — and if not, whether
 * the device itself disowned the token (`rejected`) or it may be retried.
 * @typedef {{ ok: boolean, rejected?: boolean, detail?: string }} Verdict
 *
 * Anything that can put a message on a phone. `payload` is the FCM message
 * body buildPayload() made; `sent` is the echo transport's record.
 * @typedef {object} PushTransport
 * @property {string} name
 * @property {(msg: { token: string, platform?: string, payload: any }) => Promise<Verdict>} send
 * @property {unknown[]} [sent]
 */

/** Google's token endpoint. Fixed here: a key file's own `token_uri` is ignored. */
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
/** A minted token is replaced this long before it expires. */
const EARLY_MS = 5 * 60 * 1000;
/** No call to Google holds a run longer than this. */
const TIMEOUT_MS = 10_000;

/** The FCM v1 endpoint for a project. */
const endpoint = (/** @type {string} */ projectId) =>
  `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`;

/** An error whose message is a code of ours and nothing else. @param {string} code */
const coded = (code) => Object.assign(new Error(code), { code });

/**
 * The service account in FCM_SERVICE_ACCOUNT, as JSON or as base64 of it, or
 * null when it is absent or not a usable key. Never says why: the reason would
 * quote the secret.
 * @param {NodeJS.ProcessEnv} env
 * @returns {{ projectId: string, clientEmail: string, key: import("node:crypto").KeyObject } | null}
 */
export function serviceAccount(env = process.env) {
  const raw = String(env.FCM_SERVICE_ACCOUNT ?? "").trim();
  if (!raw) return null;
  try {
    const j = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
    if (!j.client_email || !j.private_key || !(env.FCM_PROJECT_ID || j.project_id)) return null;
    // A key for one project never signs for another.
    if (env.FCM_PROJECT_ID && j.project_id && env.FCM_PROJECT_ID !== j.project_id) return null;
    const key = createPrivateKey(String(j.private_key).replace(/\\n/g, "\n"));
    if (key.asymmetricKeyType !== "rsa") return null;
    return { projectId: String(env.FCM_PROJECT_ID || j.project_id), clientEmail: String(j.client_email), key };
  } catch { return null; }
}

/**
 * Is there a usable credential in this environment? A key that cannot be
 * read counts as none, so /api/health says "on without a key" rather than
 * every push failing.
 * @param {NodeJS.ProcessEnv} [env]
 */
export function fcmConfigured(env = process.env) {
  return Boolean((env.FCM_ACCESS_TOKEN && env.FCM_PROJECT_ID) || serviceAccount(env));
}

const b64 = (/** @type {string | Buffer} */ s) => Buffer.from(s).toString("base64url");

/**
 * The signed assertion Google exchanges for an access token (RFC 7523).
 * @param {{ clientEmail: string, key: import("node:crypto").KeyObject }} account
 * @param {number} nowMs
 */
export function assertionFor({ clientEmail, key }, nowMs) {
  const iat = Math.floor(nowMs / 1000);
  const body = `${b64(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64(JSON.stringify({
    iss: clientEmail, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 }))}`;
  return `${body}.${b64(createSign("RSA-SHA256").update(body).sign(key))}`;
}

/**
 * An `accessToken()` that mints when it must and otherwise answers from
 * memory. Callers at once share one exchange. `forget()` drops the held token:
 * FCM has just refused it.
 * @param {{ clientEmail: string, key: import("node:crypto").KeyObject }} account
 * @param {{ fetchImpl?: typeof fetch, now?: () => number }} [opts]
 */
export function mintedToken(account, { fetchImpl = fetch, now = Date.now } = {}) {
  /** @type {{ token: string, until: number } | null} */
  let held = null;
  /** @type {Promise<string> | null} */
  let minting = null;
  const mint = async () => {
    let res;
    try {
      res = await fetchImpl(TOKEN_URL, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
                                    assertion: assertionFor(account, now()) }).toString(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch { throw coded("mint_unreachable"); }
    if (!res.ok) throw coded(`mint_refused_${res.status}`);
    const body = /** @type {any} */ (await res.json().catch(() => null));
    if (typeof body?.access_token !== "string" || !body.access_token) throw coded("mint_no_token");
    held = { token: body.access_token, until: now() + (Number(body.expires_in) || 0) * 1000 - EARLY_MS };
    return held.token;
  };
  const accessToken = () => {
    if (held && now() < held.until) return Promise.resolve(held.token);
    minting ??= mint().finally(() => { minting = null; });
    return minting;
  };
  return Object.assign(accessToken, { forget: () => { held = null; } });
}

/**
 * What an FCM refusal says, as codes of its own vocabulary, and whether it is
 * the DEVICE's verdict on itself.
 *
 * UNREGISTERED is: a browser cleared, a phone wiped. INVALID_ARGUMENT is only
 * when it says so of the token, by the field or in Google's own sentence:
 * without either ("Message is too big") the fault is in our message, and would
 * be the same for every phone in the school. A bare 404 is a wrong project,
 * and 401/403 our credential: none of them may retire a parent's phone.
 * @param {number} status @param {string} text
 */
export function fcmVerdict(status, text) {
  let error;
  try { error = JSON.parse(text)?.error; } catch { error = null; }
  const details = Array.isArray(error?.details) ? error.details : [];
  const said = [error?.status, ...details.map((/** @type {any} */ d) => d?.errorCode)];
  const fields = details.flatMap((/** @type {any} */ d) => Array.isArray(d?.fieldViolations) ? d.fieldViolations : [])
                        .map((/** @type {any} */ v) => v?.field);
  const badToken = fields.length ? fields.every((/** @type {any} */ f) => f === "message.token")
    : /^The registration token is not a valid FCM registration token\b/i.test(String(error?.message ?? ""));
  const rejected = said.includes("UNREGISTERED") || (status === 400 && said.includes("INVALID_ARGUMENT") && badToken);
  const code = said.findLast((/** @type {any} */ s) => typeof s === "string" && /^[A-Z_]{1,40}$/.test(s));
  return { rejected, detail: `fcm_${status}${code ? `_${code}` : ""}` };
}

/**
 * The real transport.
 *
 * `send` returns a plain verdict rather than throwing, because the caller has
 * to record something for every device either way — and because one dead token
 * among forty must not abandon the other thirty-nine.
 *
 * `rejected` is the verdict that matters operationally: the caller retires the
 * row on the strength of it (fcmVerdict() above). Anything else is `failed` and
 * the row stays live to be retried, because a 503 from Google is not a
 * statement about the device.
 * @param {{ projectId: string, accessToken: (() => Promise<string> | string) & { forget?: () => void }, fetchImpl?: typeof fetch }} opts
 * @returns {PushTransport}
 */
export function fcmTransport({ projectId, accessToken, fetchImpl = fetch }) {
  return {
    name: "fcm",
    async send({ token, payload }) {
      let bearer;
      try { bearer = await accessToken(); }
      catch (/** @type {any} */ e) { return { ok: false, rejected: false, detail: e?.code ?? "no_access_token" }; }

      let res;
      try {
        res = await fetchImpl(endpoint(projectId), {
          method: "POST",
          headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
          body: JSON.stringify({ message: { token, ...payload } }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch { return { ok: false, rejected: false, detail: "fcm_unreachable" }; }

      if (res.ok) { await res.body?.cancel().catch(() => {}); return { ok: true }; }
      if (res.status === 401) accessToken.forget?.();
      return { ok: false, ...fcmVerdict(res.status, await res.text().catch(() => "")) };
    },
  };
}

/**
 * The transport a deployment gets by default, or null when nothing is wired.
 *
 * FCM_ACCESS_TOKEN is the simple path — an operator or a sidecar refreshes it
 * — and is read at call time rather than captured, so a rotated token is
 * picked up without a restart. Otherwise the service account mints.
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ fetchImpl?: typeof fetch, now?: () => number }} [opts]
 * @returns {PushTransport | null}
 */
export function transportFromEnv(env = process.env, opts = {}) {
  const { fetchImpl } = opts;
  if (env.FCM_ACCESS_TOKEN && env.FCM_PROJECT_ID) {
    return fcmTransport({ projectId: env.FCM_PROJECT_ID, accessToken: () => String(env.FCM_ACCESS_TOKEN), fetchImpl });
  }
  const account = serviceAccount(env);
  return account ? fcmTransport({ projectId: account.projectId, accessToken: mintedToken(account, opts), fetchImpl }) : null;
}
