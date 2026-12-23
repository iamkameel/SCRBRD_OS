/**
 * Alerts on a phone, the client's half (docs/design/NOTIFICATIONS.md D14 to
 * D16, D19): what Settings says in each state, the one address a push may
 * open, what the open app answers the push worker, and the worker itself
 * (public/firebase-messaging-sw.js), run here in a sandbox and given the
 * server's own messages, then ones it was never meant to be sent.
 *
 *   node apps/web/test/push.test.mjs
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { alertState, deviceName, enableRefusal } from "../src/lib/pushWords.js";
import { PUSH_SCOPE, asNoticeId } from "../src/lib/pushLeave.js";
import { receive, take, waitingNotice } from "../src/lib/pushInbox.js";
import { buildPayload, buildRecall } from "../../../services/api/notify/push-api.mjs";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {unknown} */ c, /** @type {unknown} */ d = undefined) => {
  if (c) pass++; else { fail++; console.log("  ✗", n, d === undefined ? "" : `— ${JSON.stringify(d).slice(0, 300)}`); }
};
const group = (/** @type {string} */ t) => console.log("\n" + t);
const read = (/** @type {string} */ p) => readFileSync(new URL(p, import.meta.url), "utf8");
const ID = "77777777-0000-4000-8000-0000000000a1", OTHER = "77777777-0000-4000-8000-0000000000a2";

group("What Settings says");
const base = { signedIn: true, server: { available: true }, keyed: true, browser: /** @type {const} */ ("ready"), ios: false, on: false };
const st = (/** @type {any} */ o) => alertState({ ...base, ...o });
ok("off: the switch turns it on", st({}).state === "off" && st({}).tap === "on" && /ask you to allow/.test(st({}).words));
ok("on: the switch turns it off, and an alert is said to hold no more than that there is a notice", st({ on: true }).state === "on" && st({ on: true }).tap === "off" && /only that you have a notice/.test(st({ on: true }).words));
ok("blocked: how to allow it, and no switch", st({ browser: "blocked" }).state === "blocked" && st({ browser: "blocked" }).tap === null && /settings for this site/.test(st({ browser: "blocked" }).words));
ok("...in an iPhone's own words on an iPhone", /Notifications, then SCRBRD/.test(st({ browser: "blocked", ios: true }).words));
ok("not possible: which browsers can, and no switch", st({ browser: "unsupported" }).tap === null && /Chrome, Edge, Firefox or Safari/.test(st({ browser: "unsupported" }).words));
const ios = st({ browser: "ios_browser", ios: true });
ok("an iPhone in Safari: three steps, and no switch", ios.steps?.length === 3 && /Share/.test(ios.steps[0]) && /Add to Home Screen/.test(ios.steps[1]) && ios.tap === null, ios);
ok("an iPhone too old for alerts: iOS 16.4", /16\.4/.test(st({ browser: "ios_old", ios: true }).words) && st({ browser: "ios_old" }).tap === null);
for (const browser of ["ready", "blocked", "unsupported", "ios_browser", "ios_old"]) {
  const s = st({ browser, server: { available: false } });
  ok(`the server is not sending: said before anything about the phone (${browser}), nothing to tap`, s.state === "not_yet" && s.tap === null && /not switched them on yet/.test(s.words) && !s.steps, s);
}
ok("...nor in a build without the key", st({ keyed: false }).state === "not_yet");
ok("...and a phone already on may still be turned off", st({ on: true, server: { available: false } }).tap === "off");
ok("still asking, and an answer that never came, promise nothing", st({ server: undefined }).tap === null && st({ server: null }).state === "unread" && st({ server: null }).tap === null);
ok("signed out, or the demonstration: never offered", st({ signedIn: false }).state === "signed_out" && st({ signedIn: false }).tap === null);
for (const s of [st({}), st({ browser: "blocked" }), st({ browser: "unsupported" }), st({ server: null }), st({ server: { available: false } })])
  ok(`${s.state}: the notices are still in the app`, /still in the app/.test(s.words));
ok("a question closed without an answer is not called a refusal", enableRefusal("dismissed") !== enableRefusal("declined") && /try again/.test(enableRefusal("messaging/x")) && /ten devices/.test(enableRefusal("too_many_devices")));

group("What an address or a push may name");
ok("a notice's id", asNoticeId(ID.toUpperCase()) === ID);
for (const v of ["https://elsewhere.invalid/", "//elsewhere.invalid", "/api/session", `${ID}/../x`, ` ${ID}`, `${ID}&door=parent`, "", null, undefined, 7, {}, [ID]])
  ok(`refused: ${JSON.stringify(v)}`, asNoticeId(v) === null);

group("What the open app answers");
const inApp = { signedIn: true, onPad: false };
ok("a new notice: yes, and the bar waits", receive({ scrbrdPush: "new", id: ID }, inApp).answer === true && receive({ scrbrdPush: "new", id: ID }, inApp).act === "wait");
ok("on the pad, signed in or not: yes, so nothing shows over it", receive({ scrbrdPush: "new", id: ID }, { signedIn: false, onPad: true }).answer === true);
ok("signed out: no, so the phone shows it", receive({ scrbrdPush: "new", id: ID }, { signedIn: false, onPad: false }).answer === false);
ok("a tap, signed out: no, so it opens the address that asks him to sign in", receive({ scrbrdPush: "open", id: ID }, { signedIn: false, onPad: false }).answer === false);
ok("a tap naming anything but a notice opens none", receive({ scrbrdPush: "open", id: "https://elsewhere.invalid/" }, inApp).id === null);
ok("a message that is not the worker's: nothing", receive({ hello: 1 }, inApp).act === null && receive(null, inApp).answer === false);
take(receive({ scrbrdPush: "new", id: ID }, inApp));
take(receive({ scrbrdPush: "recall", id: OTHER }, inApp));
ok("another notice's recall leaves the bar", waitingNotice() === ID);
take(receive({ scrbrdPush: "recall", id: ID }, inApp));
ok("its own takes it away", waitingNotice() === null);

group("The worker");
const SOURCE = read("../public/firebase-messaging-sw.js");
const CHROME = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
/** A phone: what is on its lock screen, every notification ever drawn, its windows, and what the worker reached for. */
function phone({ ua = CHROME, windows = /** @type {any[]} */ ([]) } = {}) {
  /** @type {any[]} */ let shown = [];
  /** @type {any[]} */ const drawn = [];
  /** @type {string[]} */ const opened = [], reached = [];
  /** @type {Record<string, (e: any) => void>} */ const on = {};
  const no = (/** @type {string} */ what) => (...a) => { reached.push(what); throw new Error(`${what} ${a}`); };
  const self = {
    navigator: { userAgent: ua }, skipWaiting() {},
    addEventListener: (/** @type {string} */ t, /** @type {any} */ f) => { on[t] = f; },
    clients: { claim: async () => {}, matchAll: async () => windows, openWindow: async (/** @type {string} */ u) => { opened.push(u); } },
    registration: {
      showNotification: async (/** @type {string} */ title, /** @type {any} */ o) => {
        const n = { title, ...o, close: () => { shown = shown.filter((x) => x !== n); } };
        drawn.push(n); shown = [...shown.filter((x) => x.tag !== o.tag), n];
      },
      getNotifications: async (/** @type {any} */ f) => shown.filter((n) => !f?.tag || n.tag === f.tag),
    },
  };
  vm.runInNewContext(SOURCE, { self, MessageChannel, setTimeout, clearTimeout, fetch: no("fetch"), importScripts: no("importScripts"),
    caches: { open: no("caches"), match: no("caches") }, indexedDB: { open: no("indexedDB") },
    console: { log: no("console"), info: no("console"), warn: no("console"), error: no("console") } });
  const fire = async (/** @type {string} */ type, /** @type {any} */ e) => { /** @type {any} */ let p; on[type]({ ...e, waitUntil: (/** @type {any} */ x) => { p = x; } }); await p; };
  return { on, drawn, opened, reached, lock: () => shown,
    push: (/** @type {any} */ m) => fire("push", { data: m === undefined ? null : { json: () => JSON.parse(typeof m === "string" ? m : JSON.stringify(m)) } }),
    tap: (/** @type {any} */ n) => fire("notificationclick", { notification: n }) };
}
/** An open window whose app answers `says`, or never. */
const win = (/** @type {boolean | null} */ says, visibilityState = "visible") => {
  /** @type {any} */ const w = { visibilityState, heard: [], focused: 0, focus: async () => { w.focused++; },
    postMessage(/** @type {any} */ m, /** @type {any[]} */ ports = []) { w.heard.push(m); if (says !== null) ports[0]?.postMessage(says); } };
  return w;
};
const sent = (/** @type {string} */ id, urgency = "medium") => ({ from: "1", fcmMessageId: "m", ...buildPayload({ id, urgency, expires_at: null }).message });
const face = (/** @type {any} */ n) => [n?.title, n?.body];

{ const p = phone();
  await p.push(sent(ID));
  ok("the server's own message shows its fixed words", p.lock().length === 1 && face(p.lock()[0]).join("|") === "SCRBRD|You have a new notice.", p.lock());
  await p.push(sent(ID));
  ok("the same notice again takes its place", p.lock().length === 1);
  await p.push(sent(OTHER, "high"));
  ok("another is its own, and an urgent one says so", p.lock().length === 2 && p.lock()[1].body === "You have a notice that needs you now.");
  ok("...and the server sent no words for either: they are this worker's", !("notification" in sent(ID)) && !("notification" in sent(OTHER, "high")));
  await p.push({ from: "1", ...buildRecall(ID) });
  ok("a recall closes that one and shows nothing", p.lock().length === 1 && p.lock()[0].tag === OTHER && p.drawn.length === 3, p.lock());
  await p.push({ notification: { title: "R Pillay" }, data: { recall: "1", notificationId: "not-an-id" } });
  ok("a recall of nothing it knows does nothing", p.lock().length === 1 && p.drawn.length === 3);
  ok("it fetched, kept and logged nothing, and loaded no script", p.reached.length === 0, p.reached);
  ok("it answers no page's requests: sw.js holds the offline pad", !("fetch" in p.on) && !/\bcaches\b|importScripts|\bfetch\(/.test(SOURCE.replace(/\/\*[\s\S]*?\*\//g, "")));
}
{ const p = phone();
  await p.push({ notification: { title: "R Pillay", body: "R Pillay has a knee injury", image: "https://elsewhere.invalid/r.jpg", click_action: "https://elsewhere.invalid/" },
    fcmOptions: { link: "https://elsewhere.invalid/" }, data: { notificationId: ID, body: "R Pillay", child: "R Pillay", url: "https://elsewhere.invalid/" } });
  ok("words and fields it was never meant to be sent are never drawn or kept", face(p.lock()[0]).join("|") === "SCRBRD|You have a new notice." && !/Pillay|elsewhere|knee/.test(JSON.stringify(p.drawn)), p.drawn);
  await p.tap(p.lock()[0]);
  ok("...and the tap goes to the notice in the app, not where it said", p.opened.join() === `/app?notice=${ID}` && p.lock().length === 0, p.opened);
}
{ const p = phone();
  for (const id of ["https://elsewhere.invalid/", "x&door=parent", { a: 1 }, null]) await p.tap({ data: { notificationId: id }, close() {} });
  ok("a tap on anything but a notice opens the app and nothing else", p.opened.every((u) => u === "/app") && p.opened.length === 4, p.opened);
}
for (const [what, m] of /** @type {[string, any][]} */ ([["empty", undefined], ["not JSON", "R Pillay"], ["null", "null"], ["a list", []], ["no id", { data: {} }], ["an address for an id", { data: { notificationId: "https://elsewhere.invalid/" } }], ["an object for an id", { data: { notificationId: { a: 1 } } }]])) {
  const p = phone();
  await p.push(m); await p.push(m);
  ok(`malformed (${what}): the plain line, once`, p.lock().length === 1 && face(p.lock()[0]).join("|") === "SCRBRD|You have a new notice." && !/Pillay|elsewhere/.test(JSON.stringify(p.drawn)), p.drawn);
  await p.tap(p.lock()[0]);
  ok("...whose tap opens the app", p.opened.join() === "/app", p.opened);
}
{ const w = win(true), p = phone({ windows: [w] });
  await p.push(sent(ID));
  ok("the app is open and answers: no system notification, and it is told an id alone", p.drawn.length === 0 && JSON.stringify(w.heard) === JSON.stringify([{ scrbrdPush: "new", id: ID }]), w.heard);
}
for (const [what, w] of /** @type {[string, any][]} */ ([["hidden", win(true, "hidden")], ["signed out", win(false)], ["a page that is not the app", win(null)]])) {
  const p = phone({ windows: [w] });
  await p.push(sent(ID));
  ok(`a window that is ${what}: shown`, p.lock().length === 1);
}
{ const away = win(null), app = win(true, "hidden"), p = phone({ windows: [away, app] });
  await p.tap({ data: { notificationId: ID }, close() {} });
  ok("a tap with the app open goes to that window", app.focused === 1 && away.focused === 0 && p.opened.length === 0 && app.heard[0].id === ID);
}
{ const p = phone({ ua: IPHONE, windows: [win(true)] });
  await p.push(sent(ID)); await p.push({ data: { recall: "1", notificationId: ID } });
  ok("on an iPhone, where a push that shows nothing loses the permission, one the open app took is drawn in the plain words, silently, and closed; a recall is not",
     p.lock().length === 0 && p.drawn.length === 1 && p.drawn.every((n) => n.silent === true && n.body === "You have a new notice."), p.drawn);
}

const AGENTS = /** @type {[string, boolean, string | null][]} */ ([
  ["Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36", false, "Android phone"],
  ["Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", false, "Android tablet"],
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15", true, "iPhone"],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", true, "iPad"],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", false, "Mac"],
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64)", false, "Windows computer"],
  ["something else", false, null]]);
ok("a device is listed by what a person calls it", AGENTS.every(([ua, ios, name]) => deviceName(ua, ios) === name), AGENTS.map(([ua, ios]) => deviceName(ua, ios)).join());

group("The two workers, and the Home Screen app");
ok("the push worker's scope is its own, and never the offline app's", PUSH_SCOPE.length > 1 && !"/app".startsWith(PUSH_SCOPE)
   && /register\("\/firebase-messaging-sw\.js", \{ scope: PUSH_SCOPE \}\)/.test(read("../src/lib/push.js")) && /register\("\/sw\.js"\)/.test(read("../src/main.jsx")));
const manifest = JSON.parse(read("../public/manifest.webmanifest"));
ok("the manifest makes it an app of its own on an iPhone: standalone, opening at /app", manifest.display === "standalone" && manifest.start_url === "/app" && manifest.scope === "/" && manifest.short_name === "SCRBRD");
const png = (/** @type {string} */ f) => { const b = readFileSync(new URL(`../public${f}`, import.meta.url)); return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`; };
ok("...its icons are the sizes it says", manifest.icons.every((/** @type {any} */ i) => png(i.src) === i.sizes) && png("/icon-180.png") === "180x180");
ok("...and the app's page names both", /rel="manifest" href="\/manifest\.webmanifest"/.test(read("../index.html")) && /rel="apple-touch-icon" href="\/icon-180\.png"/.test(read("../index.html")));

console.log(`\nPUSH, THE PHONE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
