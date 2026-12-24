/**
 * Email's settings, words, wire and doors, with no database and no network
 * (NOTIFICATIONS.md §5.3). The rest is tools/smoke-email.mjs and db/99 §193.
 */
import { emailFromEnv, emailFor, postmark } from "./email.mjs";
import { hookMay, hookSays } from "./email-api.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : JSON.stringify(d)); } };

const full = { POSTMARK_SERVER_TOKEN: "not-a-token", EMAIL_FROM: "notices@example.invalid", POSTMARK_WEBHOOK_SECRET: "walk-not-a-key-at-all" };
const live = { origin: "https://app.example.invalid", production: true };
const state = (/** @type {any} */ env, /** @type {any} */ o = live) => emailFromEnv(env, o).state;
ok("no key: off", state({ ...full, POSTMARK_SERVER_TOKEN: " " }) === "off" && state({}) === "off");
ok("every setting: on", state(full) === "on");
for (const k of ["EMAIL_FROM", "POSTMARK_WEBHOOK_SECRET"]) ok(`without ${k}: incomplete, and nothing to send with`, state({ ...full, [k]: "" }) === "incomplete" && emailFromEnv({ ...full, [k]: "" }, live).transport === null);
ok("a from-address that could carry a header: incomplete", state({ ...full, EMAIL_FROM: "a@b.co>\r\nBcc: <c@d.co" }) === "incomplete");
ok("an http app address in production: incomplete", state(full, { ...live, origin: "http://app.example.invalid" }) === "incomplete");
ok("outside production, never without a stand-in", state(full, { origin: "http://localhost:1", production: false }) === "off");
ok("nor with one that is another machine's", state({ ...full, POSTMARK_URL: "http://api.example.invalid/" }, { origin: "http://localhost:1", production: false }) === "off");
ok("a stand-in on this machine: on", state({ ...full, POSTMARK_URL: "http://127.0.0.1:9/email" }, { origin: "http://localhost:1", production: false }) === "on");

/** @type {any[]} */
const calls = [];
const wire = (/** @type {any} */ answer) => postmark({ url: "http://127.0.0.1:9/email", token: "not-a-token", from: "notices@example.invalid",
  fetchImpl: /** @type {any} */ (async (/** @type {any} */ url, /** @type {any} */ init) => { calls.push({ url, init }); if (answer instanceof Error) throw answer; return answer; }) });
const mail = { to: "a@example.invalid", subject: "s", text: "t", html: "h", stopUrl: "https://app.example.invalid/api/email/stop/x" };
const said = async (/** @type {any} */ a) => (await wire(a).send(mail)).outcome;
const res = (/** @type {number} */ status, /** @type {any} */ body) => new Response(JSON.stringify(body), { status });
ok("200: sent", await said(res(200, { ErrorCode: 0 })) === "sent");
{
  const b = JSON.parse(calls[0].init.body);
  ok("the mail app is offered a one-tap stop", b.Headers.some((/** @type {any} */ h) => h.Name === "List-Unsubscribe" && h.Value === `<${mail.stopUrl}>`)
    && b.Headers.some((/** @type {any} */ h) => h.Name === "List-Unsubscribe-Post" && h.Value === "List-Unsubscribe=One-Click"));
  ok("from SCRBRD, watched by nobody", b.From === "SCRBRD <notices@example.invalid>" && b.TrackOpens === false && b.TrackLinks === "None");
}
ok("406: the address is no good", await said(res(422, { ErrorCode: 406, Message: "a@example.invalid is inactive" })) === "bad_address");
ok("another 422: this email's own", await said(res(422, { ErrorCode: 300 })) === "refused");
for (const [s, c] of [[401, 10], [422, 412], [422, 405], [429, undefined], [500, 500], [503, undefined]]) ok(`${s}/${c}: everybody's`, await said(res(Number(s), { ErrorCode: c })) === "unavailable");
ok("never connected: tried again", await said(Object.assign(new Error("x"), { cause: { code: "ECONNREFUSED" } })) === "unavailable");
ok("no answer in time: never twice", await said(Object.assign(new Error("x"), { name: "TimeoutError" })) === "unknown");
ok("a verdict says nothing of the address", !JSON.stringify(await wire(res(422, { ErrorCode: 406, Message: mail.to })).send(mail)).includes(mail.to));

const NOTICE = "0c0c0c0c-0000-4000-8000-000000000001", STOP = "0d0d0d0d-0000-4000-8000-000000000002";
const make = (/** @type {any} */ schools, urgent = false) => emailFor({ origin: "https://app.example.invalid", schools, urgent, latest: NOTICE, stop: STOP });
{
  const m = make([{ name: "Hill College", notices: 1 }]);
  ok("one notice", m.subject === "You have a new notice in SCRBRD" && m.text.startsWith("You have a new notice in SCRBRD, from Hill College."), m.text);
  ok("it opens the notice, and the stop link is hers", m.text.includes(`https://app.example.invalid/app?notice=${NOTICE}`) && m.text.includes(`/api/email/stop/${STOP}`) && m.html.includes(`/api/email/stop/${STOP}`));
  const two = make([{ name: "Hill College", notices: 2 }, { name: "Dale & <b>Sons</b>", notices: 1 }]);
  ok("three at two schools, counted", two.subject === "You have 3 new notices in SCRBRD" && two.text.includes("2 from Hill College, 1 from Dale"), two.text);
  ok("a school's name is text in the page", !two.html.includes("<b>Sons") && two.html.includes("Dale"));
  ok("urgent, as a phone says it", make([{ name: "Hill College", notices: 1 }], true).subject === "You have a notice in SCRBRD that needs you now");
  ok("no dash for a pause, in any of them", ![m, two].some((x) => /[–—]/.test(x.text + x.html)));
}

const basic = (/** @type {string} */ s) => `Basic ${Buffer.from(s).toString("base64")}`;
const S = full.POSTMARK_WEBHOOK_SECRET;
ok("Postmark's own password opens the door", hookMay(basic(`postmark:${S}`), S));
ok("nothing else does", ![undefined, "", `Bearer ${S}`, basic(`postmark:${S}x`), basic("postmark:"), basic(S.slice(1))].some((h) => hookMay(h, S)));
ok("with no secret set, nobody", !hookMay(basic("postmark:"), "") && !hookMay(undefined, ""));
const E = { Email: "a@example.invalid" };
ok("a dead address is stopped", hookSays({ ...E, RecordType: "Bounce", Type: "HardBounce" })?.reason === "bounced" && hookSays({ ...E, RecordType: "Bounce", Type: "Transient", Inactive: true })?.reason === "bounced");
ok("a full mailbox is not", hookSays({ ...E, RecordType: "Bounce", Type: "Transient", Inactive: false }) === null && hookSays({ ...E, RecordType: "Bounce", Type: "SoftBounce" }) === null);
ok("a complaint is", hookSays({ ...E, RecordType: "SpamComplaint" })?.reason === "complained");
ok("a delivery, an empty body and none say nothing", [{ ...E, RecordType: "Delivery" }, {}, null, [], "x"].every((b) => hookSays(b) === null));

console.log(`\nemail: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
