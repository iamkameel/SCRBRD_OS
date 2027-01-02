// Where the content policy's reports go (policy-report.mjs): what a log line
// may say, and everything it never says. The browser's own report, sent by a
// real page, is in tools/smoke-browser-live-from-pad.mjs, part 7.
import { createServer } from "node:http";
import { connect } from "node:net";
import { pageShape, blockedWord, reportsIn, policyReports, REPORT_MAX, REPORT_KINDS, REPORT_RATE } from "./policy-report.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c @param {unknown} [d] */
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${String(d).slice(0, 300)}`); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

const ID = "77777777-0000-0000-0000-000000000002";
const SITE = "https://scrbrd-os.web.app";

group("A. The page's shape: a word on the list, or :x");
for (const [address, want] of [
  ["/", "/"], ["/app", "/app"], ["/app/", "/app"], ["/privacy", "/privacy"], ["/recover.html", "/recover.html"],
  [`/app/matches/${ID}`, "/app/matches/:x"],
  [`/app/matches/${ID}/scorecard`, "/app/matches/:x/:x"],
  [`/app/players/${ID}?from=list#note-4`, "/app/players/:x"],
  [`/app/teams/${ID}.U15A`, "/app/teams/:x"],
  [`/live/${ID}`, "/live/:x"], [`/display/${ID}?key=abc`, "/display/:x"],
  ["/j/Abcdefghijklmnopqrstuv", "/j/:x"],
  ["/j/abcdefghijklmnopqrstuv", "/j/:x"],        // a token that is all letters
  ["/j/app", "/j/:x"], ["/live/matches", "/live/:x"],   // a word on the list, where it isn't one
  ["/app/Thabo", "/app/:x"], ["/thabo-nkosi/matches", "/:x/:x"],
  ["/app/thabo.nkosi@example.com/0821234567", "/app/:x/:x"],
  ["/thabo.nkosi%40example.com/+27821234567", "/:x/:x"],
  ["/app/demo/p1", "/app/demo/:x"],
  ["/phone", "/phone"], ["/api/email/stop/Abcdefghijklmnop", "/api/:x/:x/:x"],
  ["/app/constructor", "/app/:x"], ["/__proto__", "/:x"],
  [`/live/${"a/".repeat(500)}`, "/live/:x/:x/:x"],
]) ok(`${address.slice(0, 60)} → ${want}`, pageShape(SITE + address) === want, pageShape(SITE + address));
for (const bad of ["", "about:srcdoc", "data", "not an address", "data:text/html,Thabo", null, 7, {}])
  ok(`${JSON.stringify(bad)} → :x`, pageShape(bad) === ":x", pageShape(bad));

group("B. What was refused: an origin or a browser's own word, never an address");
for (const [blocked, want] of [
  ["inline", "inline"], ["eval", "eval"], ["wasm-eval", "wasm-eval"], ["data", "data"], ["blob", "blob"],
  ["data:image/png;base64,AAAA", "data"], [`blob:${SITE}/${ID}`, "blob"],
  ["https://cdn.example.com/a/Thabo?email=x@y.z#h", "https://cdn.example.com"],
  ["https://user:secret@cdn.example.com:8443/x", "https://cdn.example.com:8443"],
  ["wss://live.example.com/socket?t=1", "wss://live.example.com"],
  [`${SITE}/assets/a.js`, "self"], ["self", "self"],
  ["http://196.25.1.1/x", "an address by number"], ["http://[2001:db8::1]/x", "an address by number"], ["http://0821234567/", "other"],
  [`https://${"a".repeat(60)}.${"b".repeat(60)}.example.com/`, "other"],
  ["Thabo Nkosi", "other"], ["", "other"], [undefined, "other"], ["gsa://x", "other"], ["inline\nforged line", "other"],
]) ok(`${JSON.stringify(blocked)} → ${want}`, blockedWord(blocked, `${SITE}/app`) === want, blockedWord(blocked, `${SITE}/app`));

const csp = (/** @type {Record<string, unknown>} */ more = {}) => ({ "csp-report": {
  "document-uri": `${SITE}/app/matches/${ID}?code=SECRET1#frag2`, referrer: `${SITE}/j/SECRET3`, "violated-directive": "script-src-elem",
  "effective-directive": "script-src-elem", "original-policy": "default-src 'self'", disposition: "report", "blocked-uri": "https://cdn.example.com/SECRET4.js?a=SECRET5",
  "source-file": `${SITE}/assets/SECRET6.js`, "line-number": 3, "status-code": 200, "script-sample": "SECRET7 Thabo", ...more } });
const buf = (/** @type {unknown} */ x) => Buffer.from(typeof x === "string" ? x : JSON.stringify(x));

group("C. The two forms a browser sends, and rubbish");
{
  const want = JSON.stringify([{ directive: "script-src-elem", blocked: "https://cdn.example.com", page: "/app/matches/:x" }]);
  ok("application/csp-report", JSON.stringify(reportsIn(buf(csp()))) === want, JSON.stringify(reportsIn(buf(csp()))));
  const modern = [{ type: "csp-violation", age: 1, url: `${SITE}/x`, user_agent: "SECRET8", body: { documentURL: `${SITE}/app/matches/${ID}`, blockedURL: "https://cdn.example.com/x",
    effectiveDirective: "script-src-elem", sample: "SECRET9" } }, { type: "deprecation", body: { id: "x" } }];
  ok("application/reports+json, and only its policy reports", JSON.stringify(reportsIn(buf(modern))) === want, JSON.stringify(reportsIn(buf(modern))));
  ok("an older browser's whole directive is its first word", reportsIn(buf(csp({ "effective-directive": undefined, "violated-directive": "img-src 'self' data:" })))[0]?.directive === "img-src");
  for (const scheme of ["chrome-extension", "moz-extension", "safari-web-extension"]) {
    ok(`${scheme}: blocked, dropped`, reportsIn(buf(csp({ "blocked-uri": `${scheme}://abc/x.js` }))).length === 0 && reportsIn(buf(csp({ "blocked-uri": scheme }))).length === 0);
    ok(`${scheme}: the source, dropped`, reportsIn(buf(csp({ "blocked-uri": "inline", "source-file": `${scheme}://abc/x.js` }))).length === 0);
  }
  for (const bad of ["", "{", "null", "7", "\"x\"", "[]", "[null,1,\"x\",[]]", "{\"csp-report\":null}", "{\"csp-report\":[]}", "{\"csp-report\":{\"effective-directive\":{\"a\":1}}}",
    JSON.stringify(csp({ "effective-directive": "Thabo", "violated-directive": "Thabo" })), JSON.stringify([{ type: "csp-violation" }]), "[".repeat(8000)])
    ok(`rubbish is no report: ${bad.slice(0, 40)}`, reportsIn(buf(bad)).length === 0);
  ok("bytes that are not text", reportsIn(Buffer.from([0xff, 0xfe, 0, 1])).length === 0);
}

/** A server with only this route on it. @param {{ now?: () => number, hops?: number }} [o] */
async function serve({ now = () => 0, hops = 1 } = {}) {
  /** @type {string[]} */ const lines = [];
  const take = policyReports({ trustProxyHops: hops, production: true, now, log: (l) => lines.push(l) });
  const server = createServer((req, res) => void take(req, res));
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(null)));
  const port = /** @type {import("node:net").AddressInfo} */ (server.address()).port;
  let n = 0;
  return { lines, port, close: () => { server.closeAllConnections(); server.close(); },
    /** @param {unknown} body @param {Record<string, string>} [headers] */
    post: async (body, headers = {}) => (await fetch(`http://127.0.0.1:${port}/api/policy-report`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "content-type": "application/csp-report", "x-forwarded-for": `196.25.${(++n >> 8) & 255}.${n & 255}`, ...headers } })).status };
}

group("D. One line for each, then at 10, 100 and 1000");
{
  const s = await serve();
  const all = [];
  for (let i = 0; i < 1000; i++) all.push(await s.post(csp(), { "user-agent": "SECRET10", cookie: "SECRET11" }));
  ok("every answer is 204", all.every((x) => x === 204));
  ok("four lines: the 1st, 10th, 100th, 1000th", s.lines.length === 4, s.lines.join(" | "));
  const line = (/** @type {number} */ c) => `content policy: would refuse script-src-elem https://cdn.example.com on /app/matches/:x (seen ${c})`;
  ok("the whole line, and nothing more", JSON.stringify(s.lines) === JSON.stringify([1, 10, 100, 1000].map(line)), s.lines.join(" | "));
  ok("no id, query, fragment, referrer, sample, agent, cookie or address in it", !/SECRET|Thabo|7777|196\.25|frag/.test(s.lines.join("\n")));
  await s.post(csp({ "blocked-uri": "inline" }));
  ok("another thing refused is a line of its own", s.lines.length === 5 && / inline on /.test(s.lines[4]));
  s.close();
}

group("E. Two hundred kinds, then others");
{
  const s = await serve();
  for (let i = 0; i < REPORT_KINDS + 15; i++) await s.post(csp({ "blocked-uri": `https://h${i}.example.com/` }));
  const others = s.lines.filter((l) => /others/.test(l));
  ok(`${REPORT_KINDS} lines and no more`, REPORT_KINDS === 200 && s.lines.length - others.length === 200, s.lines.length);
  ok("the rest are counted together, at 1 and 10", JSON.stringify(others) === JSON.stringify([1, 10].map((c) => `content policy: would refuse others, past ${REPORT_KINDS} kinds (seen ${c})`)), others.join(" | "));
  s.close();
}

group("F. 204 whatever is sent, and nothing kept from it");
{
  const s = await serve();
  for (const bad of ["{", "", "null", "[1,2]", "Thabo Nkosi 0821234567"]) ok(`204 for ${JSON.stringify(bad)}`, await s.post(bad) === 204);
  ok("204 for another kind of body, which is not read", await s.post(csp(), { "content-type": "text/plain" }) === 204);
  ok("204 for one too large", await s.post(csp({ "script-sample": "x".repeat(REPORT_MAX) })) === 204);
  ok("...and no line from any of them", s.lines.length === 0, s.lines.join(" | "));
  // Too large with no length said, and never finished: answered at the cap, without waiting for the rest.
  const said = await new Promise((done) => {
    const c = connect(s.port, "127.0.0.1", () => {
      c.write("POST /api/policy-report HTTP/1.1\r\nhost: x\r\ncontent-type: application/json\r\ntransfer-encoding: chunked\r\n\r\n");
      c.write(`${(REPORT_MAX + 1).toString(16)}\r\n${"x".repeat(REPORT_MAX + 1)}\r\n`);
    });
    c.once("data", (d) => { done(d.toString()); c.destroy(); });
    c.once("error", () => done("error"));
    setTimeout(() => done("no answer"), 3000).unref();
  });
  ok("too large with no length said: 204 at the cap", /^HTTP\/1\.1 204/.test(said), said);
  // A phone that goes away half way through.
  await new Promise((done) => {
    const c = connect(s.port, "127.0.0.1", () => { c.write("POST / HTTP/1.1\r\nhost: x\r\ncontent-type: application/json\r\ncontent-length: 500\r\n\r\n{"); setTimeout(() => { c.destroy(); done(null); }, 50); });
  });
  ok("plain JSON is taken, and the server is still there after all that", await s.post(csp(), { "content-type": "application/json; charset=utf-8" }) === 204 && s.lines.length === 1, s.lines.join(" | "));
  s.close();
}

group("G. Over the limit: 204, and nothing done");
{
  let t = 0;
  const s = await serve({ now: () => t });
  const from = { "x-forwarded-for": "196.25.9.9" };
  for (let i = 0; i < REPORT_RATE.burst; i++) await s.post(csp(), from);
  const before = s.lines.length;
  ok("over it: 204", await s.post(csp({ "blocked-uri": "https://late.example.com/" }), from) === 204);
  ok("...and no line", s.lines.length === before);
  ok("another address is not held up", await s.post(csp({ "blocked-uri": "https://other.example.com/" })) === 204 && s.lines.length === before + 1);
  t = 60_000;
  await s.post(csp({ "blocked-uri": "https://late.example.com/" }), from);
  ok("a minute later it is taken again", s.lines.length === before + 2);
  s.close();
  // No proxy count set: nobody's address can be trusted, so everyone shares one limit (a refused report locks nobody out).
  const one = await serve({ hops: 0 });
  for (let i = 0; i < REPORT_RATE.burst; i++) await one.post(csp());
  const n = one.lines.length;
  await one.post(csp({ "blocked-uri": "https://late.example.com/" }));
  ok("no proxy count set: one limit for everyone", one.lines.length === n);
  one.close();
}

console.log(`\nPOLICY REPORT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
