/**
 * SCRBRD — email's own doors (docs/design/NOTIFICATIONS.md §5.3; db/214).
 *
 *   GET, POST /api/email/stop/<token>       signed out: the link at the foot of an email
 *   GET, POST /api/email/confirm/<token>    signed out: the link that confirms an address
 *   POST      /api/email/postmark           Postmark's word that an address came back or complained
 *   GET, POST /api/notifications/email      Settings: a person's own, on or off
 *   POST      /api/notifications/email/link Settings and Home: send her the link that confirms her address
 *
 * THE STOP LINK. A GET shows a page with one button and changes nothing: mail
 * scanners open every link, and a parent must not lose her emails to one. The
 * button, and a mail app's own Unsubscribe (RFC 8058), POST. The token is one
 * person's and does this alone; it signs nobody in and names nobody.
 *
 * THE CONFIRM LINK. The same two steps, for the same reason. Its token is 32
 * random bytes, kept only as a hash (db/214), good once, for an hour, for the
 * account it was made for at the address it was sent to. A link that is used,
 * old, or was never one is answered alike. Asking for one is limited to three
 * a day by the person and by the address (db/214), and by where it is asked
 * from here; a refusal never says whose the three were.
 *
 * POSTMARK'S. HTTP Basic, the password POSTMARK_WEBHOOK_SECRET, compared in
 * constant time. It answers 200 to everything it understands, whether or not
 * the address is anybody's here.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { RateLimit, limitAddress } from "../public/public-api.mjs";
import { confirmEmail } from "./email.mjs";
/** @import { IncomingMessage, ServerResponse } from "node:http" */
/** @import { ApiRequest, Db, Handler, Pool } from "../api-types.mjs" */
/** @import { EmailSettings } from "./email.mjs" */

const STOP = /^\/api\/email\/stop\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const CONFIRM = /^\/api\/email\/confirm\/([A-Za-z0-9_-]{43})$/;
const HOOK = "/api/email/postmark";
const HOOK_MAX = 64 * 1024, STOP_MAX = 4 * 1024;
export const EMAIL_RATE = Object.freeze({ perMinute: 60, burst: 60 });
/** Bounces that say the address itself is no good. A full mailbox or a slow server is not one. */
const DEAD = new Set(["HardBounce", "BadEmailAddress", "ManuallyDeactivated"]);

const digest = (/** @type {string} */ s) => createHash("sha256").update(s).digest();

/** @param {string | undefined} header @param {string} secret */
export function hookMay(header, secret) {
  const m = /^Basic ([A-Za-z0-9+/=]{1,1000})$/.exec(header ?? "");
  const given = m ? Buffer.from(m[1], "base64").toString("utf8") : "";
  const same = timingSafeEqual(digest(given.slice(given.indexOf(":") + 1)), digest(secret));
  return same && secret.length >= 16 && m !== null;
}

/**
 * What Postmark's webhook says of an address, or null when it is nothing to stop for.
 * @param {any} b @returns {{ address: string, reason: "bounced" | "complained" } | null}
 */
export function hookSays(b) {
  const address = String(b?.Email ?? b?.Recipient ?? "").trim();
  if (!address || address.length > 320) return null;
  if (b.RecordType === "SpamComplaint") return { address, reason: "complained" };
  if (b.RecordType === "Bounce") {
    if (b.Type === "SpamComplaint") return { address, reason: "complained" };
    return DEAD.has(b.Type) || b.Inactive === true ? { address, reason: "bounced" } : null;
  }
  if (b.RecordType === "SubscriptionChange" && b.SuppressSending === true)
    return { address, reason: b.SuppressionReason === "SpamComplaint" ? "complained" : "bounced" };
  return null;
}

/** @param {string} title @param {string} words @param {string} [form] */
const page = (title, words, form = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title} | SCRBRD</title><style>:root{color-scheme:light dark;--p:#fff;--i:#12161c}@media (prefers-color-scheme:dark){:root{--p:#12161c;--i:#f2f4f7}}
body{margin:0;padding:48px 16px;background:var(--p);color:var(--i);font:16px/1.5 system-ui,sans-serif}main{max-width:480px;margin:0 auto}h1{font-size:22px;line-height:1.25;margin:0 0 12px}
button{min-height:48px;padding:0 24px;border:0;border-radius:8px;background:var(--i);color:var(--p);font:700 16px system-ui,sans-serif;cursor:pointer}button:focus-visible{outline:3px solid var(--i);outline-offset:3px}</style></head>
<body><main><p><b>SCRBRD</b></p><h1>${title}</h1><p>${words}</p>${form}</main></body></html>`;

/**
 * @param {{ pool: Pool, secret: string, email: EmailSettings, readRaw: (req: IncomingMessage, cap: number) => Promise<Buffer>,
 *           trustProxyHops?: number, production?: boolean, now?: () => number, log?: (m: string) => void }} deps
 */
export function emailRoutes({ pool, secret, email, readRaw, trustProxyHops = 0, production = process.env.NODE_ENV === "production", now = Date.now, log = (m) => console.warn(m) }) {
  const limit = new RateLimit(now, EMAIL_RATE);

  /** @param {ServerResponse} res @param {number} status @param {string} body @param {Record<string, string>} [more] */
  const html = (res, status, body, more = {}) => {
    res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-robots-tag": "noindex",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", ...more });
    res.end(body);
  };
  /** @param {ServerResponse} res @param {number} status @param {unknown} body */
  const json = (res, status, body) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };

  /**
   * The signed-out doors. True when the request was one of them, and answered.
   * @param {IncomingMessage} req @param {ServerResponse} res @param {string} path
   */
  async function handle(req, res, path) {
    const stop = STOP.exec(path), confirm = CONFIRM.exec(path);
    if (!stop && !confirm && path !== HOOK) return false;
    const from = limitAddress(req, trustProxyHops, production);
    if (from && limit.take(from)) { json(res, 429, { error: "rate_limited" }); return true; }
    try {
      if (stop) await stopPage(req, res, stop[1]);
      else if (confirm) await confirmPage(req, res, confirm[1]);
      else await hook(req, res);
    } catch (/** @type {any} */ e) {
      if (e?.status === 413) res.setHeader("connection", "close");
      else log(`email: ${stop ? "the stop link" : confirm ? "the confirm link" : "Postmark's word"} could not be taken (${/^[A-Za-z0-9_]{1,60}$/.test(e?.code ?? "") ? e.code : "error"})`);
      if (!res.headersSent) (stop || confirm) && e?.status !== 413
        ? html(res, 503, page("Try again in a minute", "Nothing has changed yet. Open the link again shortly."))
        : json(res, e?.status === 413 ? 413 : 503, { error: e?.status === 413 ? "payload_too_large" : "unavailable" });
    }
    return true;
  }

  /** @param {IncomingMessage} req @param {ServerResponse} res @param {string} token */
  async function stopPage(req, res, token) {
    if (req.method === "GET" || req.method === "HEAD")
      return html(res, 200, page("Stop these emails?", "SCRBRD will stop emailing you when you have a notice. Your notices stay in the app, and you can turn emails on again in Settings.",
        `<form method="post"><button type="submit">Stop emails</button></form>`));
    if (req.method !== "POST") return json(res, 405, { error: "method_not_allowed" });
    await readRaw(req, STOP_MAX);
    const { rows: [r] } = await pool.query(`select email_stop($1) as ok`, [token]);
    return r.ok ? html(res, 200, page("Emails stopped", "SCRBRD won't email you about notices any more. They're still in the app. To get emails again, open Settings."))
                : html(res, 404, page("This link doesn't work", "Nothing has changed. Open SCRBRD and turn emails off in Settings."));
  }

  /** @param {IncomingMessage} req @param {ServerResponse} res @param {string} token */
  async function confirmPage(req, res, token) {
    if (req.method === "GET" || req.method === "HEAD")
      return html(res, 200, page("Confirm this address?", "SCRBRD will email you here when you have a notice. Every one of those emails has a link that stops them, and you can stop them in Settings.",
        `<form method="post"><button type="submit">Confirm this address</button></form>`));
    if (req.method !== "POST") return json(res, 405, { error: "method_not_allowed" });
    await readRaw(req, STOP_MAX);
    const { rows: [r] } = await pool.query(`select email_confirm($1) as ok`, [digest(token)]);
    return r.ok ? html(res, 200, page("Address confirmed", "SCRBRD will email you here when you have a notice. You can close this page."))
                : html(res, 404, page("This link doesn't work any more", "A link works once, for an hour. If you have already pressed Confirm, there is nothing more to do. If not, open Settings in SCRBRD and ask for a new one."));
  }

  /** @param {IncomingMessage} req @param {ServerResponse} res */
  async function hook(req, res) {
    if (req.method !== "POST") return json(res, 405, { error: "method_not_allowed" });
    if (!hookMay(req.headers.authorization, email.webhookSecret)) return json(res, 401, { error: "not_permitted" });
    let body;
    try { body = JSON.parse((await readRaw(req, HOOK_MAX)).toString("utf8")); }
    catch (/** @type {any} */ e) { if (e?.status === 413) throw e; return json(res, 400, { error: "invalid_json" }); }
    const said = hookSays(body);
    if (said) {
      await pool.query(`select email_address_failed($1, $2)`, [said.address, said.reason]);
      await pool.query(`select first_aid_email_failed($1)`, [said.address]);   // a first-aider's may be nobody's account (db/243)
    }
    return json(res, 200, { ok: true });
  }

  /** @param {(req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const mine = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) { res.status(e.status || 500).json({ error: e.status ? e.message : "error" }); }
  };
  const signedIn = (/** @type {ApiRequest} */ req, /** @type {(c: Db) => Promise<any>} */ fn) => runAsPrincipal(pool, secret, req.headers?.authorization, fn);
  /** What Settings and Home are told. @param {Db} client */
  const hers = async (client) => {
    const { rows: [m] } = await client.query(`select state, address, to_confirm, asked_at from my_email()`);
    return { available: email.state === "on" && Boolean(m), state: m?.state ?? null, address: m?.address ?? null, toConfirm: m?.to_confirm ?? null, askedAt: m?.asked_at ?? null };
  };

  return {
    handle,
    read: mine((req) => signedIn(req, hers)),
    set: mine(async (req) => {
      const on = req.body?.on;
      if (typeof on !== "boolean") throw Object.assign(new Error("on_must_be_true_or_false"), { status: 400 });
      return signedIn(req, async (client) => {
        if (!(await client.query(`select my_email_set($1) as ok`, [on])).rows[0].ok) throw Object.assign(new Error("no_email_to_set"), { status: 409 });
        return hers(client);
      });
    }),
    link: mine(async (req) => {
      const from = limitAddress(req, trustProxyHops, production);
      if (from && limit.take(from)) throw Object.assign(new Error("too_many_links"), { status: 429 });
      if (email.state !== "on" || !email.transport) throw Object.assign(new Error("email_off"), { status: 409 });
      const token = randomBytes(32).toString("base64url");
      const made = await signedIn(req, async (client) => (await client.query(`select outcome, address from my_email_link($1)`, [digest(token)])).rows[0]);
      if (made.outcome === "too_many") throw Object.assign(new Error("too_many_links"), { status: 429 });
      if (made.outcome !== "made") throw Object.assign(new Error("nothing_to_confirm"), { status: 409 });
      // Kept first, sent after: a link in somebody's inbox is always one that is here.
      const v = await email.transport.send({ to: made.address, ...confirmEmail({ origin: email.origin, token }) });
      if (v.outcome === "bad_address") await pool.query(`select email_address_failed($1, 'bounced')`, [made.address]);
      else if (v.outcome === "refused" || v.outcome === "unavailable") {
        await pool.query(`select email_link_unsent($1)`, [digest(token)]);
        log(`email: a confirm link was not sent (${v.code})`);
        throw Object.assign(new Error("not_sent"), { status: 503 });
      }
      return signedIn(req, hers);
    }),
  };
}
