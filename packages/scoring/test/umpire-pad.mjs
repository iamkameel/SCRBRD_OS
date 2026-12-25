/**
 * A log built as the pad builds it, each event asked of the Laws first, for
 * the umpire's over (Law 17.5) and a side that is not eleven (Law 13.4).
 * Pure: read by umpires-over.test.mjs, batting-side.test.mjs and, over the
 * database, tools/smoke-umpires-over.mjs, which gives it real player ids.
 */
import * as S from "../src/index.mjs";

/** @type {(p: string, k: number) => {id: string, name: string}[]} */
export const squadOf = (p, k) => Array.from({ length: k }, (_, i) => ({ id: `${p}${i + 1}`, name: `${p}${i + 1}` }));

export class Pad {
  /** @param {{overs?: number, a?: any[], b?: any[], side?: any, ctx?: any, prefix?: string, t0?: number, names?: string[]}} [o] */
  constructor({ overs = 20, a = squadOf("A", 11), b = squadOf("B", 11), side = "named", ctx = {}, prefix = "u", t0 = Date.parse("2026-12-24T08:00:00Z"), names = ["A", "B"] } = {}) {
    /** @type {any[]} */ this.log = [];
    this.cur = 0; this.ctx = ctx; this.n = 0; this.prefix = prefix; this.t0 = t0; this.side = side; this.overs = overs; this.names = names;
    this.squads = [a, b];
    /** @type {any[][]} */ this.queue = [a.slice(2), b.slice(2)];
    this.open(overs, null);
  }
  /** @param {number} overs @param {number | null} target */
  open(overs, target) {
    const bat = this.squads[this.cur], bowl = this.squads[1 - this.cur], names = this.names;
    this.must(S.inningsStart({ battingTeam: names[this.cur], bowlingTeam: names[1 - this.cur], squad: bat, bowlingSquad: bowl,
                               overs, target, ...(this.side ? { side: this.side } : {}) }));
    this.must(S.batters({ striker: bat[0].id, nonStriker: bat[1].id }));
    this.must(S.bowler({ bowler: bowl[0].id }));
  }
  get m() { return S.deriveMatch(this.log, this.ctx); }
  get inn() { return /** @type {any} */ (this.m.innings[this.cur]); }
  /** What the Laws say of it, and nothing written. @param {any} ev */
  ask(ev) { return S.lawsRefusal(new S.MatchFold(this.log, this.ctx).view(), { ...ev, innings: this.cur }); }
  /** @param {any} ev @returns {string | null} the refusal, or null once written */
  push(ev) {
    const e = { ...ev, innings: this.cur, id: `${this.prefix}:${++this.n}`, clientTs: this.t0 + this.n * 20000 };
    const r = this.ask(e);
    if (r == null) this.log.push(e);
    return r;
  }
  /** @param {any} ev */
  must(ev) { const r = this.push(ev); if (r != null) throw new Error(`${ev.kind} ${JSON.stringify(ev)}: ${r}`); return this; }
  /** One delivery, stamped as the pad stamps it, then whoever is wanted next. @param {any} [o] */
  ball(o = {}) {
    const i = this.inn;
    this.must(S.ball({ striker: i.striker, nonStriker: i.nonStriker, bowler: i.bowler, freeHit: i.freeHit,
                       ...(i.overReopened && S.isLegal(o.type ?? "run") && !o.notInOver ? { notInOver: S.UMPIRES_COUNT } : {}), ...o }));
    return this;
  }
  /** @param {number[]} vs */
  runs(...vs) { for (const v of vs) { this.next(); this.ball({ value: v }); } return this; }
  /** The next batter to the empty end, and the next bowler. */
  next() {
    let i = this.inn;
    if (i.complete) return this;
    if (i.striker == null || i.nonStriker == null) {
      const who = this.queue[this.cur].shift();
      this.must(S.batters(i.striker == null ? { striker: who.id } : { nonStriker: who.id }));
    }
    i = this.inn;
    if (i.bowler == null) {
      const bowl = this.squads[1 - this.cur], last = i.ballLog.at(-1)?.bowlerId;
      this.must(S.bowler({ bowler: bowl[last === bowl[0].id ? 1 : 0].id }));
    }
    return this;
  }
  out(o = {}) { this.next(); return this.ball({ type: "W", dismissal: "bowled", ...o }); }
  over() { return this.must(S.overCall({ call: "over", bowler: this.inn.bowler })); }
  oneMore() { return this.must(S.overCall({ call: "one_more", bowler: this.inn.ballLog.at(-1).bowlerId })); }
  seal() { return this.must(S.sealInnings(this.inn)); }
  /** @param {{overs?: number, target?: number}} [o] */
  chase(o = {}) { const a = this.inn; this.cur = 1; this.open(o.overs ?? this.overs, o.target ?? a.runs + 1); return this; }
  undo() {
    const mine = this.log.filter((e) => e.innings === this.cur);
    const r = S.undoLast(mine, { voidId: `${this.prefix}:${++this.n}` });
    this.log.push(r.events.at(-1));
    return this;
  }
}

/**
 * A ten-a-side match with both kinds of umpire's over and the side that is
 * not eleven, played out: the first innings five balls in the first over,
 * seven in the second with the wicket off the seventh, a wide and a wicket in
 * a reopened over, and closed with nobody left to bat; the chase won off a wide.
 * @param {ConstructorParameters<typeof Pad>[0]} [o]
 */
export function umpiresMatch(o = {}) {
  const p = new Pad({ overs: 6, ...o });
  p.runs(1, 0, 4, 0, 0).over();                                   // over 1: five balls, 5
  p.runs(0, 0, 0, 0, 0, 0).oneMore().out();                       // over 2: seven, a wicket off the seventh
  p.runs(0, 0, 0, 0, 0).over();                                   // over 3: five dots, a maiden
  p.runs(2, 0, 0, 0, 0, 0).oneMore().ball({ type: "Wd", value: 0 }).ball({ value: 1 });  // over 4: seven and a wide
  const away = p.queue[0].pop();                                  // the last on the list never came
  while (p.queue[0].length) p.out();                              // everyone else has been in, and is out but one
  p.must(S.battingSide({ absent: [away.id], last: true }));
  p.seal();
  p.chase({ overs: 6 });
  p.runs(4, 0, 0, 1, 0).over();
  p.out().runs(0, 0, 0, 0, 0).oneMore();
  p.ball({ value: 1 });
  while (p.inn.target - p.inn.runs > 1) p.runs(1);
  p.next();
  p.ball({ type: "Wd", value: 0 });
  p.seal();
  return p;
}

/**
 * A match scored by a hand that does everything at random, the umpire's calls,
 * a side put right and the undo key among it, seeded: what the fold and SQL are
 * held to beyond the one match somebody thought of.
 * @param {number} seed  @param {ConstructorParameters<typeof Pad>[0]} [o]
 */
export function randomMatch(seed, o = {}) {
  let x = seed * 7919 + 17;
  const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  const p = new Pad({ overs: 5, side: rnd() < 0.7 ? "named" : "listed", ...o });
  const play = () => {
    for (let k = 0; k < 90 && !p.inn.complete; k++) {
      const i = p.inn;
      if ((i.striker == null || i.nonStriker == null) && !p.queue[p.cur].length) { p.must(S.battingSide({ last: true })); break; }
      p.next();
      const r = rnd();
      if (r < 0.12) p.ball({ type: "W", dismissal: rnd() < 0.5 ? "bowled" : "run_out" });
      else if (r < 0.2) p.ball({ type: "Wd", value: rnd() < 0.3 ? 1 : 0 });
      else if (r < 0.26) p.ball({ type: "Nb", value: rnd() < 0.5 ? 4 : 0, nbType: "front_foot" });
      else if (r < 0.32) p.ball({ type: "LB", value: 1 });
      else p.ball({ value: [0, 0, 0, 1, 1, 2, 4][Math.floor(rnd() * 7)] });
      const call = rnd();
      if (call < 0.07) p.push(S.overCall({ call: "over", bowler: p.inn.bowler }));
      else if (call < 0.4) p.push(S.overCall({ call: "one_more", bowler: p.inn.ballLog.at(-1).bowlerId }));
      else if (call < 0.43) p.push(S.battingSide({ size: 6 + Math.floor(rnd() * 5) }));
      else if (call < 0.5) p.undo();
    }
    if (p.inn.complete) p.seal();
  };
  play();
  if (p.inn.sealed) { p.chase({ overs: 5 }); play(); }
  return p;
}
