/**
 * What this phone holds sends itself (scorer/heldSend.js), and never beside an
 * open pad (lib/oneSender.js). Driven in node with a fake server behind
 * fetch-less calls; the person's walk is tools/smoke-browser-self-send.mjs.
 *
 *   node apps/web/test/held-send.test.mjs
 */
const disk = new Map();
globalThis.localStorage = /** @type {any} */ ({ getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => { disk.set(k, String(v)); }, removeItem: (k) => { disk.delete(k); } });
globalThis.fetch = async () => { throw new Error("no network in this suite"); };

const { padTakes, padIsOpen, whileFree, saidOf, whyWaits, whyWords, sendsAlone, whyOfItem } = await import("../src/lib/oneSender.js");
const { pendingWords } = await import("../src/lib/scorerHome.js");
const { p0Items, P0_WORDS } = await import("../src/lib/scorerDay.js");
const { tryAttach, SyncEngine, memoryStorage } = await import("@scrbrd/sync");

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== undefined ? `— ${JSON.stringify(d).slice(0, 300)}` : ""); } };
const group = (t) => console.log("\n" + t);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A Web Lock as the browser's, enough of it: shared, exclusive, ifAvailable, first come first served.
const held = new Map(), queue = [];
const free = (name, mode) => { const h = held.get(name) ?? []; return !h.length || (mode === "shared" && h.every((m) => m === "shared")); };
const pump = () => { for (let i = 0; i < queue.length; i++) { const q = queue[i]; if (free(q.name, q.mode)) { queue.splice(i--, 1); q.run(); } } };
const request = (name, o, fn) => new Promise((res, rej) => {
  const mode = o.mode ?? "exclusive";
  const run = () => {
    held.set(name, [...(held.get(name) ?? []), mode]);
    Promise.resolve().then(() => fn({ name })).then(res, rej).finally(() => { const h = held.get(name); h.splice(h.indexOf(mode), 1); pump(); });
  };
  if (free(name, mode) && !queue.some((q) => q.name === name)) run();
  else if (o.ifAvailable) Promise.resolve(fn(null)).then(res, rej);
  else queue.push({ name, mode, run });
});
const withLocks = (on) => Object.defineProperty(globalThis, "navigator", { value: on ? { onLine: true, locks: { request } } : { onLine: true }, configurable: true });
withLocks(true);

group("1. One sender for one match");
{
  let ran = 0;
  ok("free: it sends", (await whileFree("m1", async () => { ran++; return "x"; })) === "x" && ran === 1);
  const pad = padTakes("m1"); await pad.ready;
  ok("a pad open on it: the app does not", padIsOpen("m1") && (await whileFree("m1", async () => { ran++; return "x"; })) === null && ran === 1);
  ok("…and still sends another match", (await whileFree("m2", async () => "y")) === "y");
  const two = padTakes("m1"); await two.ready;
  ok("two pads on one match are two pads, as before", padIsOpen("m1"));
  pad.release(); two.release(); await wait(5);
  ok("both closed: it sends again", !padIsOpen("m1") && (await whileFree("m1", async () => "z")) === "z");

  /** @type {any} */ let cutBy = null; const order = [];
  const going = whileFree("m1", async (cut) => { try { await cut; } catch (e) { cutBy = e.message; } await wait(20); order.push("app let go"); return null; });
  await wait(5);
  const p2 = padTakes("m1"); await p2.ready; order.push("pad reads its queue");
  ok("a pad opening cuts the app's send, and waits for it to let go", cutBy === "pad_opened" && order.join() === "app let go,pad reads its queue", order);
  await going; 
  let after = false;
  p2.release(wait(20).then(() => { after = true; }));
  ok("closed with a request out: still the pad's until it settles", padIsOpen("m1"));
  await wait(40); ok("…then the app's", after && !padIsOpen("m1"));

  // Another tab's pad: only the lock says so.
  let shut; request("scrbrd-send:m3", { mode: "shared" }, () => new Promise((r) => { shut = r; }));
  await wait(1);
  ok("another tab's pad is open: the app does not send", (await whileFree("m3", async () => "no")) === null);
  shut(); await wait(5);
  ok("…closed: it does", (await whileFree("m3", async () => "yes")) === "yes");
  withLocks(false);
  ok("a browser without Web Locks sends from the pad only", !sendsAlone() && (await whileFree("m1", async () => "no")) === null);
  const p4 = padTakes("m1"); await p4.ready; p4.release(); await wait(5);
  ok("…and its pad opens all the same", !padIsOpen("m1"));
  withLocks(true);
}

group("2. With nobody at the pad, only this phone's own continuation goes (tryAttach, \"send\")");
{
  const ev = (id) => ({ id, kind: "ball" });
  const run = async ({ heldEpoch = 5, probe, server = [], log, pending = ["b"], intent = "send" }) => {
    const storage = memoryStorage();
    if (heldEpoch != null) await storage.put("meta:epoch", String(heldEpoch));
    const engine = new SyncEngine({ matchId: "m", deviceId: "d", scorerId: "u", epoch: null, storage, transport: async () => ({}) });
    await engine.init();
    for (const id of pending) await engine.record(ev(id));
    const did = [];
    const r = await tryAttach({ engine, intent, padLog: () => [log ?? [ev("a"), ev("b")]],
      server: { probe: async () => probe, log: async () => server, claim: async () => { did.push("claim"); return { ok: true, epoch: 6 }; } },
      adopt: () => { did.push("adopt"); return true; }, restore: () => { did.push("restore"); } });
    return { r, did, waiting: engine.pendingCount, attached: engine.attached };
  };
  const lapsed = { ok: false, epoch: 5, state: "active", reason: "lapsed" };
  let x = await run({ probe: lapsed, server: [ev("a")] });
  ok("his own lapsed pen, his own balls: claimed and attached", x.r.ok && x.did.join() === "claim" && x.attached, x);
  x = await run({ heldEpoch: null, probe: { ok: false, epoch: null, state: null, reason: "no_session" }, log: [ev("b")] });
  ok("a match keyed with no signal from the first ball: claimed", x.r.ok, x);
  x = await run({ probe: { ok: false, epoch: 6, state: "active", reason: "stale" }, server: [ev("a")] });
  ok("the pen moved on: not claimed, all still here", x.r.reason === "moved_on" && !x.did.length && x.waiting === 1, x);
  x = await run({ probe: { ok: false, epoch: 6, state: "idle", reason: "idle" }, server: [ev("a")] });
  ok("the office took the pen off this phone: not claimed back", x.r.reason === "moved_on" && !x.did.length, x);
  x = await run({ probe: { ok: false, epoch: 6, state: "idle", reason: "idle" }, server: [ev("a")], intent: "restore" });
  ok("…where a pad that reopens still asks, as before", x.r.ok, x);
  x = await run({ probe: lapsed, server: [ev("a"), ev("z")] });
  ok("a forked log: said, nothing claimed", x.r.reason === "fork" && !x.did.length && x.waiting === 1, x);
  x = await run({ probe: lapsed, server: [ev("a"), ev("b"), ev("z")] });
  ok("the server is ahead: the saved log is not replaced behind his back", x.r.reason === "behind" && !x.did.length, x);
  x = await run({ probe: lapsed, server: [ev("a")], log: [ev("a")] });
  ok("a queued ball the saved log lost: the pad puts it back, not the app", x.r.reason === "behind" && !x.did.length, x);
  x = await run({ probe: { ok: false, epoch: 5, state: "active", reason: "match_complete" }, server: [ev("a")] });
  ok("a closed match: said, nothing claimed", x.r.reason === "match_complete" && !x.did.length && x.waiting === 1, x);
}

group("3. What he reads");
{
  ok("they go by themselves", pendingWords(3, true, { alone: true }) === "3 to send · they go by themselves while SCRBRD is open. They're safe on this phone."
    && pendingWords(1, true, { alone: true }) === "1 to send · it goes by itself while SCRBRD is open. They're safe on this phone.");
  ok("no signal is still no signal", pendingWords(3, false, { alone: true }) === "No signal · 3 to send. They're safe on this phone.");
  ok("all sent", pendingWords(0, true, { alone: true }) === "Scoring on this phone · all sent");
  saidOf("m9", "moved_on");
  ok("a pen that moved on names the pad, signal or none", /Another phone has the scoring now.*Open the pad/.test(pendingWords(3, true, { alone: true, why: whyOfItem({ matchId: "m9" }) })), whyOfItem({ matchId: "m9" }));
  const it = { key: "m9", kind: "fixture", matchId: "m9", title: "A v B", pending: 3, held: 0, openable: true };
  ok("the first card says the same", p0Items([it], { alone: true, whyOf: whyOfItem })[0].note === whyOfItem(it));
  ok("…and with nothing in the way, that it goes by itself", p0Items([{ ...it, key: "x", matchId: "x" }], { alone: true, whyOf: whyOfItem })[0].note === P0_WORDS.queueAlone);
  saidOf("m9", null);
  ok("sent: nothing in the way", whyWaits("m9") === null);
  ok("a check book has its own answer", (saidOf("m9#check", "not_permitted"), whyOfItem({ matchId: "m9" }) === null && /no longer down/.test(whyOfItem({ matchId: "m9", checkBook: true }) ?? "")));
  ok("another person's balls: his sign-in sends them, not this one's pad", /when that person signs in/.test(whyWords("theirs")) && !/Open the pad/.test(whyWords("theirs")));
  ok("a word nobody wrote still says where to go", /Open the pad/.test(whyWords("something_new")));
  saidOf("m9", "fork"); const p = padTakes("m9"); await p.ready; p.release(); await wait(5);
  ok("he has been in the pad: asked again", whyWaits("m9") === null);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
