/**
 * SCRBRD — a notice by email: the settings, the words, and the wire to
 * Postmark (docs/design/NOTIFICATIONS.md §5.3; db/214).
 *
 * WHAT AN EMAIL SAYS IS FIXED, as a push's two lines are: that there is a
 * notice, or how many, at which school, whether one is urgent or about a match
 * soon, and where to open it. Never its title, its kind, which match or a
 * child's name. emailFor() is given a count, a school's name and those two
 * yeses, so it could not. confirmEmail() is the link that confirms an address,
 * and it is given the link alone. firstAiderEmail() is the one that names a
 * match, to the adult who is its first-aider and nobody else (db/243): the
 * sides, the ground, the time and an adult to report to. No child, nothing medical.
 *
 * OFF UNTIL EVERY SETTING IS THERE. POSTMARK_SERVER_TOKEN unset is off. With
 * it but without EMAIL_FROM, POSTMARK_WEBHOOK_SECRET or an https WEB_ORIGIN it
 * is "incomplete" and sends nothing: an address that bounces must be heard of.
 *
 * NEVER POSTMARK FROM A MACHINE THAT IS NOT PRODUCTION. There, email is on only
 * with POSTMARK_URL naming a stand-in on this machine; in production
 * POSTMARK_URL is ignored.
 *
 * No address, body or token is ever logged or stored from here: a failure is
 * a short code of ours.
 */
const POSTMARK_URL = "https://api.postmarkapp.com/email";
const TIMEOUT_MS = 10_000;
const ADDRESS = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/**
 * What came of one email.
 *   sent         Postmark has it
 *   unknown      it may have it (no answer in time): never sent again
 *   bad_address  Postmark will not write to this address any more
 *   refused      certainly not sent, and the fault may be this email's own
 *   unavailable  certainly not sent, and nobody's would be: the key, Postmark or the network
 * @typedef {{ outcome: "sent" | "unknown" | "bad_address" | "refused" | "unavailable", code?: string }} EmailVerdict
 * @typedef {{ to: string, subject: string, text: string, html: string, stopUrl?: string }} Email  stopUrl: its one-tap stop, where there is something to stop
 * @typedef {{ send: (m: Email) => Promise<EmailVerdict> }} EmailTransport
 * @typedef {{ state: "off" | "incomplete" | "on", origin: string, webhookSecret: string, transport: EmailTransport | null }} EmailSettings
 */

/** An http address of this machine, or null. @param {string} raw */
function standIn(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname) ? u.href : null;
  } catch { return null; }
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @param {{ origin: string, production: boolean, fetchImpl?: typeof fetch }} o  origin: where the app is served (WEB_ORIGIN)
 * @returns {EmailSettings}
 */
export function emailFromEnv(env, { origin, production, fetchImpl = fetch }) {
  const token = String(env.POSTMARK_SERVER_TOKEN ?? "").trim();
  const from = String(env.EMAIL_FROM ?? "").trim();
  const webhookSecret = String(env.POSTMARK_WEBHOOK_SECRET ?? "").trim();
  const url = production ? POSTMARK_URL : standIn(String(env.POSTMARK_URL ?? ""));
  let at = "";
  try { const u = new URL(origin); if (u.protocol === "https:" || !production) at = u.origin; } catch { /* incomplete, below */ }
  const none = { origin: at, webhookSecret, transport: null };
  if (!token || !url) return { state: "off", ...none };
  if (!ADDRESS.test(from) || webhookSecret.length < 16 || !at) return { state: "incomplete", ...none };
  return { state: "on", origin: at, webhookSecret, transport: postmark({ url, token, from, fetchImpl }) };
}

/**
 * Postmark's codes, all of them 422, for a fault that is the account's and would stop every email. Not 412: an account still
 * waiting for approval may write to its own domain alone, so that is a refusal of the one address, and nobody waits behind it.
 */
const ACCOUNT_CODES = new Set([10, 100, 400, 401, 405, 413]);
/** The connection was never made, so nothing can have been sent. */
const NEVER_LEFT = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);

/** @param {{ url: string, token: string, from: string, fetchImpl: typeof fetch }} o @returns {EmailTransport} */
export function postmark({ url, token, from, fetchImpl }) {
  return {
    async send({ to, subject, text, html, stopUrl }) {
      let res;
      try {
        res = await fetchImpl(url, {
          method: "POST",
          redirect: "error",
          headers: { accept: "application/json", "content-type": "application/json", "x-postmark-server-token": token },
          body: JSON.stringify({
            From: `SCRBRD <${from}>`, To: to, Subject: subject, TextBody: text, HtmlBody: html, MessageStream: "outbound",
            // Nobody is watched opening it, and no link is rewritten.
            TrackOpens: false, TrackLinks: "None",
            Headers: stopUrl ? [{ Name: "List-Unsubscribe", Value: `<${stopUrl}>` }, { Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" }] : [],
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (/** @type {any} */ e) {
        return NEVER_LEFT.has(e?.cause?.code) ? { outcome: "unavailable", code: "postmark_unreachable" } : { outcome: "unknown", code: "postmark_no_answer" };
      }
      if (res.ok) { await res.body?.cancel().catch(() => {}); return { outcome: "sent" }; }
      const said = /** @type {any} */ (await res.json().catch(() => null));
      const n = Number.isInteger(said?.ErrorCode) ? said.ErrorCode : null;
      const code = `postmark_${res.status}${n === null ? "" : `_${n}`}`;
      if (res.status === 413) return { outcome: "refused", code };              // too large: this email's own
      if (res.status !== 422) return { outcome: "unavailable", code };
      if (n === 406) return { outcome: "bad_address", code };
      return { outcome: ACCOUNT_CODES.has(n) ? "unavailable" : "refused", code };
    },
  };
}

const esc = (/** @type {string} */ s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * An email's page: its words, one button, and the small print.
 * @param {{ subject: string, line: string, href: string, button: string, small: string[] }} o  small: already HTML
 */
const pageOf = ({ subject, line, href, button, small }) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${esc(subject)}</title>
<style>:root{color-scheme:light dark}@media (prefers-color-scheme:dark){.p{background:#12161c!important;color:#f2f4f7!important}.q{color:#b6bec9!important}.b{background:#f2f4f7!important;color:#12161c!important}.l{color:#f2f4f7!important}}</style></head>
<body class="p" style="margin:0;padding:24px 16px;background:#ffffff;color:#12161c;font:16px/1.5 -apple-system,'Segoe UI',Roboto,Arial,sans-serif">
<div style="max-width:480px;margin:0 auto"><p style="margin:0 0 20px;font-weight:700">SCRBRD</p><p style="margin:0 0 20px">${esc(line)}</p>
<p style="margin:0 0 28px"><a class="b" href="${esc(href)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#12161c;color:#ffffff;font-weight:700;text-decoration:none">${esc(button)}</a></p>
${small.map((p, i) => `<p class="q" style="margin:0${i < small.length - 1 ? " 0 12px" : ""};font-size:13px;color:#4a5361">${p}</p>`).join("\n")}</div></body></html>`;

/**
 * The email, from how many notices wait at which school. It opens Notices at
 * the latest of them. soon: one is about a match that starts within 36 hours.
 * @param {{ origin: string, schools: { name: string, notices: number }[], urgent: boolean, soon: boolean, latest: string, stop: string }} o
 */
export function emailFor({ origin, schools, urgent, soon, latest, stop }) {
  const at = schools.map((s) => ({ name: String(s.name).replace(/\s+/g, " ").trim(), notices: Number(s.notices) }));
  const n = at.reduce((sum, s) => sum + s.notices, 0);
  const names = at.map((s) => s.name).join(" and ");
  // About no school yet (db/248): it is from SCRBRD, which the line has said.
  const own = at.length === 1 && names === "SCRBRD";
  const what = n === 1 ? "a new notice" : `${n} new notices`;
  const have = !urgent ? `You have ${what} in SCRBRD` : n === 1 ? "You have a notice in SCRBRD that needs you now" : `You have ${n} notices in SCRBRD, and one needs you now`;
  // Which match is never said. Urgent says enough by itself.
  const match = urgent || !soon ? "" : n === 1 ? "It is about a match soon" : "One is about a match soon";
  const subject = match ? `${have}. ${match}` : have;
  const line = (own ? `${have}.` : at.length === 1 ? `${have}, from ${names}.` : `${have}: ${at.map((s) => `${s.notices} from ${s.name}`).join(", ")}.`) + (match && ` ${match}.`);
  const open = `${origin}/app?notice=${latest}`;
  const stopUrl = `${origin}/api/email/stop/${stop}`;
  const why = `You get this because you have a SCRBRD account${own ? "" : ` at ${names}`}. An email never names a child or a match.`;
  const text = `${line}\n\nOpen SCRBRD to read ${n === 1 ? "it" : "them"}:\n${open}\n\n${why}\n\nStop these emails: ${stopUrl}\nYour notices stay in the app.\n`;
  const html = pageOf({ subject, line, href: open, button: "Open SCRBRD",
    small: [esc(why), `<a class="l" href="${esc(stopUrl)}" style="color:#12161c">Stop these emails</a>. Your notices stay in the app.`] });
  return { subject, text, html, stopUrl };
}

/**
 * The email that confirms an address: one button, which opens a page with one
 * button. It names nobody, because until it is pressed we don't know whose
 * address this is.
 * @param {{ origin: string, token: string }} o
 */
export function confirmEmail({ origin, token }) {
  const url = `${origin}/api/email/confirm/${token}`;
  const subject = "Confirm this address for SCRBRD";
  const line = "Somebody with a SCRBRD account asked us to confirm that this is their email address. If that was you, press the button. It works once, within the hour.";
  const on = "Confirming turns emails on: we email you here when you have a notice, at most twice a day unless one is urgent or about a match soon. To stop them, use the link in any of those emails, or Settings.";
  const not = "If it wasn't you, do nothing, and we won't email you about notices.";
  return { subject, text: `${line}\n\nConfirm this address:\n${url}\n\n${on}\n\n${not}\n`,
           html: pageOf({ subject, line, href: url, button: "Confirm this address", small: [esc(on), esc(not)] }) };
}

/**
 * The day before a match and that morning, to its first-aider (db/243, Kameel 26 Dec 2026): which match, where, when, who
 * to report to and the way in. It is written to the address the school wrote down, so it says whose word that is.
 * @param {{ origin: string, address: string, facts: { sides: string, day: string, clock: string, ground: string | null, report_to: string,
 *           opens: string | null, school: string, today: boolean, changed: boolean, signsIn: boolean, putOnBy: string } }} o
 */
export function firstAiderEmail({ origin, address, facts: f }) {
  const subject = `${f.changed ? "Changed: you are" : "You are"} the first-aider ${f.today ? "today" : "tomorrow"}, ${f.clock}`;
  const line = `${f.sides}, ${f.day} at ${f.clock}${f.ground ? `, at ${f.ground}` : ""}. Report to ${f.report_to}.`;
  const open = `${origin}/app`;
  const how = `Open SCRBRD on the phone you will carry${f.signsIn ? "" : `, and sign in as ${address} with Google or an emailed link`}. Your first-aid screen ${f.opens ? `opens at ${f.opens}` : "is open now"}.`;
  const cannot = f.signsIn ? `If you can't do it, open SCRBRD and say so there, or tell ${f.putOnBy}.` : `If you can't do it, tell ${f.putOnBy}.`;
  const why = `You get this because ${f.putOnBy} at ${f.school} put you down as first-aider for this match. If that isn't you, do nothing.`;
  return { subject, text: `${line}\n\n${how}\n${open}\n\n${cannot}\n\n${why}\n`,
           html: pageOf({ subject, line: `${line} ${how}`, href: open, button: "Open SCRBRD", small: [esc(cannot), esc(why)] }) };
}
