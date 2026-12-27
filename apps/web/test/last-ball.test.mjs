/**
 * The last ball put right (scorer/lastBall.js): the ball taken back and the
 * same ball again, in one step, with another stroke and nothing else.
 *
 *   A  every ball the pad makes, changed to everything it may be: the fold is
 *      the same before and after but for that ball's stroke; and what may be
 *      chosen keeps the ball's type and its runs
 *   B  THE LOG NEVER STANDS WITHOUT THE BALL, AND NEVER WITH TWO OF IT: sent,
 *      waiting, offline, in a request, held, no outbox at all, and on a phone
 *      whose storage refuses a delete; on the pad and, event by event, on the
 *      server
 *   C  only the last thing in the book, and by itself; and the words that say why not
 *   D  what is read off a ball is what the pad records again
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/last-ball.test.mjs
 */
import { ball, batters, bowler, deriveInnings, inningsStart, lawsRefusal, placementFromTap, standing } from "@scrbrd/scoring";
import { SyncEngine, memoryStorage, undoOnPad } from "@scrbrd/sync";
import { deliveryEvents, padPlace } from "../src/scorer/delivery.js";
import { STROKE, ballSaid, mayBe, putRight, sameStroke, saidOf, sayOfBall, strokeOf, ballsThisOver, whyOnlyShown } from "../src/scorer/lastBall.js";
import { ALL_SHOTS_FLAT, CONTACTS, PAD_SHOTS } from "../src/scorer/shots.js";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {any} */ c, /** @type {any} */ d = undefined) => { if (c) pass++; else { fail++; console.log("  ✗", n, d !== undefined ? `— ${JSON.stringify(d).slice(-260)}` : ""); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);

let n = 0;
const mint = () => `dev:m:${++n}`;
const w = (/** @type {any} */ ev) => ({ ...ev, innings: 0, id: mint() });
const SQUAD = [1, 2, 3, 4].map((k) => ({ id: `p${k}`, name: `Batter ${k}` })), BOWL = [{ id: "q1", name: "Bowler 1" }, { id: "q2", name: "Bowler 2" }];
const OPEN = [w(inningsStart({ innings: 0, battingTeam: "A", bowlingTeam: "B", squad: SQUAD, bowlingSquad: BOWL, overs: 20 })), w(batters({ striker: "p1", nonStriker: "p2" })), w(bowler({ bowler: "q1" }))];
const fold = (/** @type {any[]} */ log) => deriveInnings(log, {});
/** A ball as the pad records it, after `log`. */
const bowled = (/** @type {any[]} */ log, /** @type {any} */ d) => deliveryEvents({ curIn: 0, before: fold(log), freeHit: false, approach: null, seg: null, zone: null, ...d }).map(w);
const tapAt = (/** @type {number} */ angle, radius = 0.7) => placementFromTap({ angle, radius, batHand: "R" });
/** The fold with that ball's stroke and its id left out: all that must not move. `voided` is how many were taken back, which no score reads. */
const but = (/** @type {any[]} */ log) => { const f = fold(log); return JSON.stringify(f, (k, v) => (STROKE.includes(k) || k === "id" || k === "voided" ? undefined : v)); };

/** What the Laws check says of the ball again, over the log with the first taken back. */
const legal = (/** @type {any[]} */ now) => lawsRefusal({ innings: [fold(now.slice(0, -1))] }, now.at(-1));

group("A. Every ball the pad makes, put right every way it may be");
{
  const P = tapAt(250), Q = tapAt(40, 0.95);
  /** @type {any[]} */
  const made = [];
  for (const shot of [null, "drive", "leave"]) for (const met of [null, ...CONTACTS.map((c) => c.id)]) for (const a of [{}, { point: P }, { nowhere: true }, { through: true }])
    for (const v of [0, 1, 3, 4]) for (const dot of v ? [false] : [true, false]) {
      const gone = met === "beat" || shot === "leave", type = !v ? "run" : met === "body" ? "LB" : gone ? "B" : "run";
      made.push({ type, value: v, shot, placement: padPlace(shot, met, { ...a, dot: !v && dot, none: !v && !dot }) ?? undefined });
    }
  made.push({ type: "B", value: 2, shot: null }, { type: "LB", value: 1, shot: null }, { type: "run", value: 2, shot: null }, { type: "run", value: 4, shot: "pull", placement: P, notBoundary: true });
  let tries = 0, moved = 0;
  for (const warm of [0, 5]) for (const d of made) {
    let log = [...OPEN];
    for (let k = 0; k < warm; k++) log = [...log, ...bowled(log, { type: "run", value: k % 2, shot: "cut", placement: Q })];
    const last = bowled(log, d); log = [...log, ...last];
    const b = /** @type {any} */ (ballsThisOver(fold(log)).at(-1)), may = /** @type {any} */ (mayBe(b));
    ok("the last ball may be put right", may && whyOnlyShown(log, ballsThisOver(fold(log)), ballsThisOver(fold(log)).length - 1) === null, d);
    const was = saidOf(b);
    const steps = [...["drive", "leave", "pull", "sweep", "fwd_def"].map((shot) => ({ shot })), ...CONTACTS.map((c) => ({ met: c.id })), { point: Q }, { nowhere: true }];
    for (const s1 of steps) for (const s2 of [null, { point: Q }, { met: "beat" }, { met: "top_edge" }, { shot: "leave" }, { shot: "pull" }]) {
      const said = s2 ? sayOfBall(b, sayOfBall(b, was, s1), s2) : sayOfBall(b, was, s1), stroke = strokeOf(b, said);
      const right = putRight([log], 0, b.id, stroke, null, mint); tries++;
      if (!right) { ok("putRight did it", false, [d, s1, s2]); continue; }
      const now = right.log[0], nb = /** @type {any} */ (ballsThisOver(fold(now)).at(-1));
      const met = stroke.contact, off = !met || ["middle", "outside_edge", "inside_edge", "top_edge"].includes(/** @type {string} */ (met));
      const kind = b.type === "run" ? !b.value || (off && stroke.shot !== "leave") : b.type === "B" ? !met || met === "beat" : !met || met === "body";
      if (but(now) !== but(log) || !sameStroke(nb, stroke) || !kind || legal(now) != null) ok("only the stroke moved, and it still fits its runs", false, [d, s1, s2, stroke, legal(now), kind]);
      else if (!sameStroke(stroke, b)) moved++;
    }
  }
  ok(`${made.length * 2} balls, ${tries} changes, ${moved} of them another stroke: the score, the striker and the over stood in every one`, tries > 10000 && moved > tries / 2, [tries, moved]);
  ok("a place drawn for a ball with byes is not taken", !sayOfBall({ type: "B", value: 1 }, { shot: null, met: "beat", point: null, nowhere: false }, { point: P }).point);
  ok("...nor Missed for one with runs off the bat", sayOfBall({ type: "run", value: 1 }, { shot: "drive", met: null, point: P, nowhere: false }, { met: "beat" }).met === null);
  ok("...nor Left", sayOfBall({ type: "run", value: 1 }, { shot: "drive", met: null, point: P, nowhere: false }, { shot: "leave" }).shot === "drive");
}

/** A server that folds what it is sent, one event at a time, and keeps the most and the fewest balls that ever stood once the first was in. */
function server() {
  /** @type {any[]} */ const log = []; const refuse = new Set();
  return { log, refuse, transport: async (/** @type {any} */ _m, /** @type {any[]} */ batch) => {
    const accepted = [], refused = [];
    for (const e of batch) {
      if (refuse.has(e.idempotencyKey)) { refused.push({ idempotencyKey: e.idempotencyKey, reason: "refused" }); continue; }
      log.push(e.payload ?? e.event ?? e); accepted.push({ idempotencyKey: e.idempotencyKey, seq: log.length });
    }
    return { accepted, duplicates: [], refused };
  } };
}
const stands = (/** @type {any[]} */ log) => standing(log).filter(({ ev }) => ev.kind === "ball").length;

group("B. Never without the ball, never with two of it");
{
  const phone = (/** @type {any} */ srv, storage = memoryStorage()) => {
    const net = { online: false };
    return { net, storage, engine: new SyncEngine({ matchId: "m", deviceId: "dev", scorerId: "u", epoch: 1, storage, transport: srv.transport, isOnline: () => net.online }) };
  };
  const first = () => { let log = [...OPEN]; log = [...log, ...bowled(log, { type: "run", value: 1, shot: "cut", placement: tapAt(100) })]; return [...log, ...bowled(log, { type: "run", value: 1, shot: "drive", placement: padPlace("drive", null, { point: tapAt(250) }) })]; };
  const stroke = (/** @type {any[]} */ log) => { const b = /** @type {any} */ (ballsThisOver(fold(log)).at(-1)); return { id: b.id, stroke: strokeOf(b, sayOfBall(b, saidOf(b), { point: tapAt(60) })) }; };
  /** What the pad does with it (engine.jsx putLastRight): the log at once, the outbox after. */
  const put = async (/** @type {any} */ p, /** @type {any[]} */ log) => {
    const { id, stroke: s } = stroke(log), right = /** @type {any} */ (putRight([log], 0, id, s, p?.engine ?? null, mint));
    if (right.discard) await p.engine.discardHeld(right.discard);
    for (const ev of right.log[0]) if (p && !log.some((x) => x.id === ev.id)) await p.engine.record(ev);
    return { now: right.log[0], action: right.discard ? "let go" : "void", s };
  };
  const same = (/** @type {string} */ name, /** @type {any[]} */ log, /** @type {any[]} */ now, /** @type {any} */ s) =>
    ok(`${name}: on the pad two balls stood and two stand, the last with its new place`, stands(log) === 2 && stands(now) === 2 && but(now) === but(log) && sameStroke(ballsThisOver(fold(now)).at(-1), s), [stands(now)]);
  /** The server's own book, one event at a time: from the second ball on, never fewer than one and never more than two. */
  const book = (/** @type {string} */ name, /** @type {any} */ srv, /** @type {any} */ s) => {
    const at = srv.log.map((/** @type {any} */ _, /** @type {number} */ k) => stands(srv.log.slice(0, k + 1)));
    ok(`${name}: on the server two stand, never three, and the last has the new place`, at.at(-1) === 2 && Math.max(...at) === 2 && sameStroke(ballsThisOver(fold(srv.log)).at(-1), s), at);
  };

  for (const [name, sent] of /** @type {const} */ ([["sent", true], ["waiting, with no signal", false]])) {
    const srv = server(), p = phone(srv), log = first(); await p.engine.init();
    p.net.online = sent; for (const e of log) await p.engine.record(e); await p.engine.sync();
    p.net.online = false;
    const { now, s } = await put(p, log); same(name, log, now, s);
    p.net.online = true; await p.engine.sync(); book(name, srv, s);
    ok(`${name}: nothing is left waiting or held`, p.engine.pendingCount === 0 && p.engine.held.length === 0);
    // Put right again, and then taken back: the ball goes, and only that ball.
    const twice = await put(p, now); await p.engine.sync(); same(`${name}, twice`, log, twice.now, twice.s); book(`${name}, twice`, srv, twice.s);
    ok(`${name}: Undo after it takes that one ball back`, stands(undoOnPad([twice.now], 0, p.engine, mint).log[0]) === 1);
  }
  {
    // The storage that refuses a delete is why a withdrawal can fail. Nothing here asks for one.
    const srv = server(), storage = memoryStorage(), p = phone(srv, storage), log = first(); await p.engine.init();
    for (const e of log) await p.engine.record(e);
    let asked = 0; const withdraw = p.engine.withdraw.bind(p.engine), del = storage.delete;
    p.engine.withdraw = (/** @type {string} */ k) => { asked++; return withdraw(k); };
    storage.delete = async () => { throw new Error("the disk said no"); };
    const { now, s } = await put(p, log); same("a phone whose storage refuses", log, now, s);
    ok("...and nothing was asked to be withdrawn", asked === 0 && await withdraw(log[log.length - 1].id).then(() => false, () => true));
    storage.delete = del; p.net.online = true; await p.engine.sync(); book("...with signal again", srv, s);
  }
  {
    // Refused by the server: never there, so it is let go, and the ball again is the only one.
    const srv = server(), p = phone(srv), log = first(); await p.engine.init();
    srv.refuse.add(log[log.length - 1].id);
    p.net.online = true; for (const e of log) await p.engine.record(e); await p.engine.sync();
    ok("held: the server refused the last ball", p.engine.isHeld(log[log.length - 1].id), p.engine.held.length);
    const { now, action, s } = await put(p, log); await p.engine.sync();
    ok("held: let go, with no void for a ball the server never had", action === "let go" && !now.some((e) => e.kind === "void") && p.engine.held.length === 0);
    same("held", log, now, s); book("held", srv, s);
  }
  { const log = first(), { now, s } = await put(null, log); same("no outbox yet", log, now, s); }
}

group("C. Only the last thing in the book");
{
  let log = [...OPEN];
  const why = (/** @type {any[]} */ l, k = -1) => { const o = ballsThisOver(fold(l)); return whyOnlyShown(l, o, k < 0 ? o.length + k : k); };
  log = [...log, ...bowled(log, { type: "run", value: 1, shot: "drive" })]; const one = log[log.length - 1];
  log = [...log, ...bowled(log, { type: "run", value: 0, shot: "cut" })];
  ok("the ball before it is only shown, with the way to a correction", /^Only the last ball.*Ask for a correction/.test(why(log, 0) ?? ""));
  const st = strokeOf(one, saidOf(one));
  ok("...and is not put right", putRight([log], 0, one.id, st, null, mint) === null);
  const swapped = [...log, w(batters({ striker: "p1", nonStriker: "p2" }))];
  ok("not once something else is recorded", /^Something has been recorded since/.test(why(swapped) ?? "") && putRight([swapped], 0, log[log.length - 1].id, st, null, mint) === null);
  const short = [...log, ...bowled(log, { type: "run", value: 2, shot: "drive", shortRun: true })];
  ok("not a short run and its five", why(short) !== null && putRight([short], 0, ballsThisOver(fold(short)).at(-1)?.id ?? "", st, null, mint) === null, why(short));
  for (const [t, say2] of /** @type {const} */ ([["Wd", /wide/], ["Nb", /no ball/]])) { const l = [...log, w(ball({ type: t, value: 0, striker: "p1", nonStriker: "p2", bowler: "q1" }))]; ok(`${t}: no shot is asked of it`, say2.test(why(l) ?? ""), why(l)); }
  const out = [...log, w(ball({ type: "W", value: 0, dismissal: "bowled", striker: "p1", nonStriker: "p2", bowler: "q1" }))];
  ok("a wicket is scored again, not put right here", /^To change a wicket/.test(why(out) ?? ""), why(out));
  let six = [...OPEN]; for (let k = 0; k < 6; k++) six = [...six, ...bowled(six, { type: "run", value: 0, shot: "drive" })];
  ok("the sixth ball, until the next bowler is named", why(six) === null && ballsThisOver(fold(six)).length === 6);
  ok("...and not after", why([...six, w(bowler({ bowler: "q2" }))]) !== null);
}

group("D. What a ball says");
{
  const said = (/** @type {any} */ d) => { const l = [...OPEN, ...bowled(OPEN, d)], b = /** @type {any} */ (ballsThisOver(fold(l)).at(-1)); const s = ballSaid(b, "R"); return [s.shot, s.met, s.place].filter(Boolean).join(", "); };
  const P = tapAt(250, 0.95);
  for (const [d, words] of /** @type {[any, RegExp][]} */ ([
    [{ type: "run", value: 1, shot: "drive", placement: padPlace("drive", null, { point: P }) }, /^Drive, [A-Z][a-z -]+$/],
    [{ type: "run", value: 0, shot: "drive", placement: padPlace("drive", "top_edge", { point: P }) }, /^Drive, Top edge, [A-Z]/],
    [{ type: "run", value: 0, shot: "drive", placement: padPlace("drive", null, { dot: true }) }, /^Drive, Missed$/],
    [{ type: "run", value: 0, shot: "leave", placement: padPlace("leave", null, { dot: true }) }, /^Left, To the keeper$/],
    [{ type: "run", value: 0, shot: null, placement: padPlace(null, null, { dot: true }) }, /^Missed or left$/],
    [{ type: "run", value: 0, shot: null, placement: padPlace(null, null, { none: true }) }, /^No place said$/],
    [{ type: "run", value: 0, shot: "fwd_def", placement: padPlace("fwd_def", null, { nowhere: true, none: true }) }, /Didn’t travel$/],
    [{ type: "Wd", value: 0 }, /^Wide$/], [{ type: "B", value: 1, shot: null }, /^Bye$/], [{ type: "run", value: 2, shot: null }, /^No place said$/],
  ])) ok(`${words}`, words.test(said(d)), said(d));
  ok("every shot has its word", PAD_SHOTS.every((s) => ALL_SHOTS_FLAT.some((x) => x.id === s.id)));
}

console.log(`\nLAST BALL: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
