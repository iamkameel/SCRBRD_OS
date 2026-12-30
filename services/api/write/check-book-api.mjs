/**
 * The check book: a second scorer's book of every ball, kept beside the pen's.
 * docs/design/SECOND_SCORER.md §6.2, with Kameel's answers of 2 Dec 2026
 * (Q1–Q4, and 23:25: "At the end of every over, scorers should settle
 * differences. If differences are waived and unsettled, scoring shall continue
 * but should be flagged with umpires at the next drinks break, dismissal or
 * length stoppage in play to be resolved.").
 *
 * The pen's book is the match's log (`ball_event`), written as it always was.
 * The check book's balls are held in `ball_event_quarantine` as kind 'check'
 * (db/183) and never enter the log but by a decision of the appointed umpire
 * (or, with none, an approver) who kept neither book. Everything the database
 * decides it decides itself (db/183's functions and policies); this module
 * carries the requests and lines the two books up over by over.
 *
 *   POST /api/matches/:id/events  {events: [...]} with every event `book: "check"`
 *        → appendCheckEvents (the events route's one branch, before anything of
 *          the pen's path runs)
 *   GET  /api/matches/:id/check-book                   what the pad says
 *   POST /api/matches/:id/check-book/open              keep it, from this device
 *   POST /api/matches/:id/check-book/close
 *   GET  /api/matches/:id/check-book/sides             both elevens (Q2), logged
 *   GET  /api/matches/:id/check-book/overs             each over: agree | differ, the confer rows, and
 *                                                      how many drinks breaks each book holds
 *   POST /api/matches/:id/check-book/settle            {innings, over, outcome, trigger}
 *   GET  /api/matches/:id/scorers                      the "Scorers" line (SCORER_MISSING, db/195)
 *
 * The comparison folds each book with the same fold the server judges by
 * (second-account.mjs slotted(), over foldSteps()), so a void in either book
 * takes its ball out (SECOND_SCORER §9 A1). Folds run here, as the Laws do;
 * SQL never folds. Nothing about a difference is stored: agree and differ are
 * derived each time, so a correction is read at the next look.
 */
import { fromRow, voidedIds, KIND } from "@scrbrd/scoring";
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { checkBatch, columnsFor, vocabularyRefusal, valueRefusal, FINGERPRINT_OF, EVENT_COLUMNS, matchFoldContext, heldColumns } from "./events-api.mjs";
import { slotted, facts, deliveryWords } from "./second-account.mjs";
import { refuseWhileShut, padNotOpenBody, withOpening } from "./pad-opens.mjs";
/** @import { Pool, IdHandler, IdRequest, RouteDeps, DressedError } from "../api-types.mjs" */

const BPO = 6;

/** Does this batch belong to the check book? Every event marked, or none. @param {any} events */
export function checkBookBatch(events) {
  if (!Array.isArray(events) || !events.length) return false;
  const marked = events.filter((ev) => ev && ev.book === "check").length;
  if (marked === 0) return false;
  if (marked !== events.length) {
    const e = /** @type {DressedError} */ (new Error("mixed_books")); e.status = 400; throw e;
  }
  return true;
}

/**
 * Hold one device's check-book batch. Not judged by the Laws (a check book is
 * folded only when compared); refused whole, writing nothing, when the caller
 * may not hold a check ball now (db/183 check_book_send_refusal: the switch,
 * the capability, his open book on this device, one_book_each, a day after the
 * finish). Each event lands in one bucket: `checkBook` (held now, or held
 * before under the same key with the same content), `conflicts` (the key names
 * another event) or `refused` (a value the record cannot hold).
 * @param {Pool} pool @param {string} secret @param {any} bearer @param {string} matchId @param {any[]} events
 */
export async function appendCheckEvents(pool, secret, bearer, matchId, events) {
  checkBatch(events);
  return runAsPrincipal(pool, secret, bearer, async (client, principal) => {
    const device = principal.deviceId;
    const other = events.findIndex((ev) => ev.deviceId !== device);
    if (!device || other !== -1 || principal.scope === "pad") {
      const e = /** @type {DressedError} */ (new Error("device_mismatch")); e.status = 403; e.detail = { index: Math.max(other, 0) };
      throw e;
    }
    await refuseWhileShut(client, matchId);   // db/253, as the pen's own batch
    const { rows: why } = await client.query(`select check_book_send_refusal($1, $2) as why`, [matchId, device]);
    if (why[0]?.why) {
      const e = /** @type {DressedError} */ (new Error(why[0].why)); e.status = 409; throw e;
    }
    /** @type {{checkBook: {idempotencyKey: string}[], conflicts: {idempotencyKey: string, seq: null, reason: string}[], refused: any[]}} */
    const result = { checkBook: [], conflicts: [], refused: [] };
    for (const ev of events) {
      // db/183 F4: the check book's keys are its own space. The pad's key
      // (device:match:time:counter) must be this device's, and is held as
      // 'check:' + it, so no check row can ever hold a key the pen's book
      // sends, nor, released, block one in the log.
      if (typeof ev.idempotencyKey !== "string" || !ev.idempotencyKey.startsWith(`${device}:`)) {
        result.refused.push({ idempotencyKey: ev.idempotencyKey, reason: "bad_key" }); continue;
      }
      const key = `check:${ev.idempotencyKey}`;
      const cols = columnsFor(matchId, ev);
      const bad = vocabularyRefusal(cols);
      if (bad) { result.refused.push({ idempotencyKey: ev.idempotencyKey, ...bad }); continue; }
      const colsJson = JSON.stringify(cols);
      await client.query("savepoint check_write");
      try {
        const { rows: inLog } = await client.query(`select 1 from ball_event where idempotency_key = $1`, [key]);
        const { rows: held } = await client.query(
          `select kind, scorer_user_id = app_user_id() as mine, fingerprint is not null and fingerprint = ${FINGERPRINT_OF} as same
             from ball_event_quarantine where idempotency_key = $1`, [key, colsJson]);
        if (inLog.length || (held[0] && !(held[0].kind === "check" && held[0].mine && held[0].same))) {
          result.conflicts.push({ idempotencyKey: ev.idempotencyKey, seq: null, reason: "idempotency_conflict" });
        } else if (!held[0]) {
          await client.query(
            `insert into ball_event_quarantine
               (match_id, school_id, submitted_epoch, current_epoch, scorer_user_id, device_id, idempotency_key, body, fingerprint, kind)
             values ($1, match_school($1), 0, null, app_user_id(), $3, $4, $5,
                     ball_event_fingerprint(jsonb_populate_record(null::ball_event, $2::jsonb)), 'check')`,
            [matchId, colsJson, device, key, JSON.stringify(ev)]);
          result.checkBook.push({ idempotencyKey: ev.idempotencyKey });
        } else {
          result.checkBook.push({ idempotencyKey: ev.idempotencyKey });
        }
        await client.query("release savepoint check_write");
      } catch (/** @type {any} */ e) {
        const w = valueRefusal(e);
        if (!w) throw e;
        await client.query("rollback to savepoint check_write");
        result.refused.push({ idempotencyKey: ev.idempotencyKey, ...w });
      }
    }
    return result;
  });
}

// ── The comparison, over by over ───────────────────────────────────

/**
 * One book's deliveries, over by over, innings by innings: each live delivery
 * at its place, in the over the fold files it in (an over is as the umpire
 * counted it, Law 17.5), and how many overs
 * of each innings the book has completed (every over of an innings the book
 * has closed).
 * @param {any[]} events @param {any} ctx
 * @returns {Map<number, {overs: Map<number, {ball: string, ev: any}[]>, done: number}>}
 */
export function oversOf(events, ctx) {
  const out = new Map();
  for (const [inningsNo, inn] of slotted(events, ctx)) {
    /** @type {Map<number, {ball: string, ev: any}[]>} */
    const overs = new Map();
    const put = (/** @type {number} */ o, /** @type {{ball: string, ev: any}} */ d) => {
      if (!overs.has(o)) overs.set(o, []);
      /** @type {any[]} */ (overs.get(o)).push(d);
    };
    for (const [, s] of [...inn.slots.entries()].sort((a, b) => a[0] - b[0])) {
      for (const ev of s.live) {
        const at = /** @type {{over: number, ball: string}} */ (inn.where.get(ev));
        put(at.over, { ball: at.ball, ev });
      }
    }
    const balls = inn.totals.balls;
    const done = inn.complete ? Math.max(Math.ceil(balls / BPO), overs.size ? Math.max(...overs.keys()) + 1 : 0) : Math.floor(balls / BPO) - (inn.open ? 1 : 0);
    out.set(inningsNo, { overs, done });
  }
  return out;
}

/** What differs between two deliveries, in words that name nobody. @param {any} a @param {any} b */
function whatDiffers(a, b) {
  if (a.type !== b.type || (a.value ?? null) !== (b.value ?? null) || (a.nbRuns ?? null) !== (b.nbRuns ?? null)
      || (a.dismissal ?? null) !== (b.dismissal ?? null) || (a.notInOver ?? null) !== (b.notInOver ?? null)) return null;
  if ((a.dismissed ?? null) !== (b.dismissed ?? null)) return "who was out differs";
  if ((a.striker ?? null) !== (b.striker ?? null)) return "who faced differs";
  if ((a.bowler ?? null) !== (b.bowler ?? null)) return "who bowled differs";
  return "differs";
}

/**
 * The two books, over by over, from the side of the one asking (`mine`).
 * An over is answered only once BOTH books have completed it (or closed the
 * innings): neither scorer reads the other's ball before he has entered his
 * own (§3.2). For an over that differs, one row per place that differs, in the
 * comparison's words, naming no player; where the number of deliveries
 * differs, the place the books stop lining up.
 * @param {{mine: any[], other: any[], ctx?: any}} a
 */
export function compareOvers({ mine, other, ctx = {} }) {
  const M = oversOf(mine, ctx), O = oversOf(other, ctx);
  const overs = [];
  /** @type {{innings: number, mineDone: number, otherDone: number} | null} */
  let current = null;
  for (const [inningsNo, m] of [...M.entries()].sort((a, b) => a[0] - b[0])) {
    const o = O.get(inningsNo);
    current = { innings: inningsNo, mineDone: m.done, otherDone: o?.done ?? 0 };
    if (!o) continue;
    const both = Math.min(m.done, o.done);
    for (let n = 0; n < both; n++) {
      const a = m.overs.get(n) ?? [], b = o.overs.get(n) ?? [];
      /** @type {{ball: string, mine: string, other: string, words: string}[]} */
      const rows = [];
      let drift = null;
      const len = Math.max(a.length, b.length);
      for (let i = 0; i < len; i++) {
        const x = a[i], y = b[i];
        if (x && y && facts(x.ev) === facts(y.ev)) continue;
        const ball = (x ?? y).ball;
        if (x && y) {
          const w = whatDiffers(x.ev, y.ev);
          rows.push({ ball, mine: deliveryWords(x.ev), other: deliveryWords(y.ev),
            words: w ? `${ball} · ${w}` : `${ball} · this book: ${deliveryWords(x.ev)} · the other book: ${deliveryWords(y.ev)}` });
        } else {
          rows.push({ ball, mine: x ? deliveryWords(x.ev) : "no ball here", other: y ? deliveryWords(y.ev) : "no ball here",
            words: `${ball} · this book: ${x ? deliveryWords(x.ev) : "no ball here"} · the other book: ${y ? deliveryWords(y.ev) : "no ball here"}` });
        }
      }
      if (a.length !== b.length) {
        const i = a.findIndex((x, j) => !b[j] || facts(x.ev) !== facts(b[j].ev));
        const at = (a[i] ?? b[i] ?? a[a.length - 1] ?? b[b.length - 1])?.ball ?? null;
        if (at) drift = `From ${at} the books stop lining up. Check the number of balls in this over.`;
      }
      overs.push({ innings: inningsNo, over: n, label: `Over ${n + 1}`, state: rows.length ? "differ" : "agree",
        ...(rows.length ? { rows } : {}), ...(drift ? { drift } : {}) });
    }
  }
  return { overs, current, waiting: !!current && current.mineDone - current.otherDone > 1 };
}

/**
 * SCORER_MISSING D3: the log's seq a late check book started from, or null
 * for a book kept from ball one. Its pad stamps every event it sends with
 * `fromSeq` (lib/checkBook.js); the first row that carries one says it.
 * @param {any[]} held  check_book_rows(), in the order held
 * @returns {number | null}
 */
export function joinedFrom(held) {
  for (const h of held ?? []) {
    const n = h?.body?.fromSeq;
    if (Number.isInteger(n) && n >= 0) return n;
  }
  return null;
}

/**
 * The overs before a late book's first are "one book", not compared and not
 * "waiting for the other book": each over the log had completed when he
 * joined is marked `one`, and `from` says where the books start
 * ({innings, over}, 0-based), so the pads can say "Two books from over 14 ·
 * 26 overs compared". A book from ball one is returned as it was, `from` null.
 * @param {{overs: any[], current: any, waiting: boolean}} cmp  compareOvers()'s
 * @param {any[]} base  the log's events the late book started from
 * @param {any} ctx
 */
export function oneBookBefore(cmp, base, ctx) {
  if (!base.length) return { ...cmp, from: null, compared: cmp.overs.length };
  const B = oversOf(base, ctx);
  const last = Math.max(...B.keys());
  const done = B.get(last)?.done ?? 0;
  const before = (/** @type {any} */ o) => o.innings < last || (o.innings === last && o.over < done);
  const overs = cmp.overs.map((o) => (before(o) ? { innings: o.innings, over: o.over, label: o.label, state: "one" } : o));
  return { ...cmp, overs, from: { innings: last, over: done }, compared: overs.filter((o) => o.state !== "one").length };
}

/**
 * SCORER_MISSING §1.1: the pen's line once the check book has stopped, from
 * the over after the last one it completed: its keeper closed it, or his pad
 * has sent nothing for two overs of this innings. Null while it keeps up.
 * @param {{current: any}} cmp  compareOvers()'s, from the pen's side
 * @param {boolean} open  a check book is open
 * @param {number} books  1 or 2
 * @returns {{over: number} | null}  the 1-based over the pen scores alone from
 */
export function checkStopped(cmp, open, books) {
  const c = cmp?.current;
  if (books !== 2 || !c) return null;
  if (!open) return { over: (c.otherDone ?? 0) + 1 };
  if ((c.mineDone ?? 0) - (c.otherDone ?? 0) >= 2) return { over: (c.otherDone ?? 0) + 1 };
  return null;
}

/**
 * How many drinks breaks a book holds (11 Dec 2026): its `drinks` events that
 * still count, an undone one not. The break is the match's, so a pad learns
 * of the other scorer's tap from this count growing and brings the waived
 * differences up then (Kameel, 2 Dec 2026, 23:25: "at the next drinks
 * break"). A count, never a place, a time or an event's key: nothing of the
 * other book's balls, nor which phone tapped.
 * @param {any[]} events
 */
export function drinksCount(events) {
  const undone = voidedIds(events);
  return events.filter((e) => e?.kind === KIND.DRINKS && !(e.id != null && undone.has(e.id))).length;
}

// ── Routes ─────────────────────────────────────────────────────────

/** @param {RouteDeps} deps */
export function checkBookRoutes({ pool, secret }) {
  /** @param {(req: IdRequest, client: any, principal: any) => Promise<unknown>} fn @returns {IdHandler} */
  const handle = (fn) => async (req, res) => {
    try {
      res.json(await runAsPrincipal(pool, secret, req.headers?.authorization, (c, p) => fn(req, c, p)));
    } catch (/** @type {any} */ e) {
      const early = padNotOpenBody(e);
      if (early) { res.status(409).json(early); return; }
      const status = e.code === "42501" ? 403 : e.code === "22P02" ? 404 : (e.status || 500);
      res.status(status).json({ error: e.code === "42501" ? (e.message === "match_not_today" ? "match_not_today" : "not_permitted")
        : e.code === "22P02" ? "not_found" : (e.message || "error") });
    }
  };
  /** @param {string} code @param {number} status */
  const err = (code, status) => Object.assign(new Error(code), { status });
  return {
    // GET /matches/:id/check-book → {may, party, open, side, mine, umpired}
    state: handle(async (req, client) => {
      const { rows } = await client.query(`select * from check_book_state($1)`, [req.params.id]);
      const r = rows[0] ?? {};
      return { matchId: req.params.id, may: r.may ?? null, party: r.party ?? null, open: r.open === true,
        side: r.side ?? null, mine: r.mine === true, onThisDevice: r.mine === true, umpired: r.umpired === true };
    }),
    // POST /matches/:id/check-book/open → {ok, reason?, side}
    open: handle(async (req, client, principal) => {
      if (principal.scope === "pad") throw err("not_permitted", 403);
      const { rows } = await client.query(`select * from check_book_open($1, $2)`, [req.params.id, principal.deviceId ?? null]);
      const r = await withOpening(client, req.params.id, rows[0] ?? {});
      return { ok: r.ok === true, ...(r.ok ? {} : { reason: r.reason ?? "no_result" }), side: r.side ?? null,
        ...(r.opensAt ? { opensAt: r.opensAt, opensInMs: r.opensInMs } : {}) };
    }),
    // POST /matches/:id/check-book/close → {ok, reason?}
    close: handle(async (req, client) => {
      const { rows } = await client.query(`select * from check_book_close($1)`, [req.params.id]);
      return { ok: rows[0]?.ok === true, ...(rows[0]?.ok ? {} : { reason: rows[0]?.reason ?? "no_result" }) };
    }),
    // GET /matches/:id/check-book/sides → {home: [...], away: [...]}: id, name, batting hand. Logged (access_log).
    sides: handle(async (req, client) => {
      const { rows } = await client.query(`select * from scoring_sides($1)`, [req.params.id]);
      /** @type {Record<string, {id: string, name: string, batHand: string}[]>} */
      const out = { home: [], away: [] };
      for (const r of rows) out[r.side]?.push({ id: r.player_id, name: r.name, batHand: r.bat_hand });
      return { matchId: req.params.id, home: out.home, away: out.away };
    }),
    // GET /matches/:id/check-book/overs → {party, overs, current, waiting, flags, open, drinks: {pen, check}}
    overs: handle(async (req, client) => {
      const id = req.params.id;
      const { rows: st } = await client.query(`select * from check_book_state($1)`, [id]);
      const party = st[0]?.party ?? null;
      if (party !== "pen" && party !== "check") throw err("not_permitted", 403);
      const { rows: log } = await client.query(`select ${EVENT_COLUMNS} from ball_event where match_id = $1 order by seq`, [id]);
      // The check book: the open book's rows (or the last book's), to the
      // pen-holder and to that book's keeper (db/183 check_book_rows(), F1,
      // F12). Nothing of them leaves this route but an over both books have
      // completed.
      const { rows: held } = await client.query(`select * from check_book_rows($1)`, [id]);
      const ctx = await matchFoldContext(client, id);
      const pen = log.map(fromRow);
      // SCORER_MISSING D3: a book kept from a later over starts from the log
      // as it stood at the start of that over (`fromSeq`, the log's last
      // seq the late pad took, on each of its events). Those events are the
      // log's own; the book is the log's up to there and his from there.
      const fromSeq = joinedFrom(held);
      const base = fromSeq == null ? [] : log.filter((/** @type {any} */ r) => Number(r.seq) <= fromSeq).map(fromRow);
      const check = [...base, ...held.map((/** @type {any} */ h) => fromRow({ ...heldColumns(id, h.body, { lenient: true }), idempotency_key: String(h.idempotency_key ?? h.body?.idempotencyKey ?? "").replace(/^check:/, "") }))];
      const cmp = oneBookBefore(compareOvers({ mine: party === "pen" ? pen : check, other: party === "pen" ? check : pen, ctx }), base, ctx);
      const { rows: flags } = await client.query(`select * from check_book_flags($1)`, [id]);
      // `fromSeq`: where a late book started (null from ball one), so his pad on another phone keeps it.
      return { matchId: id, party, open: st[0]?.open === true, side: st[0]?.side ?? null, books: held.length ? 2 : 1, ...cmp, fromSeq,
        drinks: { pen: drinksCount(pen), check: drinksCount(check) },
        flags: flags.map((/** @type {any} */ f) => ({ innings: f.innings, over: f.over_no, outcome: f.outcome, trigger: f.trigger, by: f.party, at: f.at,
          pen: f.pen_word ?? null, check: f.check_word ?? null })),
        stopped: party === "pen" ? checkStopped(cmp, st[0]?.open === true, held.length ? 2 : 1) : null };
    }),
    // GET /matches/:id/scorers → {line, books, mayTakePen, awayPenMine} (SCORER_MISSING D2, db/195
    // match_scorers()): the derived "Scorers" line, to the fixture's staff and its umpire; 403 to anyone else.
    scorers: handle(async (req, client) => {
      const { rows } = await client.query(`select * from match_scorers($1)`, [req.params.id]);
      if (!rows.length) throw err("not_permitted", 403);
      const r = rows[0];
      return { matchId: req.params.id, line: r.line ?? null, books: r.books ?? "one",
        mayTakePen: r.may_take_pen === true, awayPenMine: r.away_pen_mine === true };
    }),
    // POST /matches/:id/check-book/settle {innings, over, outcome: settled|waived, trigger} → {ok, reason?}
    // The note is the database's words, from the outcome and the moment
    // (db/183 F13): nothing the pad types reaches the audit.
    settle: handle(async (req, client) => {
      const b = req.body ?? {};
      const { rows } = await client.query(`select * from check_book_settle($1, $2, $3, $4, $5, NULL)`,
        [req.params.id, Number.isInteger(b.innings) ? b.innings : null, Number.isInteger(b.over) ? b.over : null,
         String(b.outcome ?? ""), String(b.trigger ?? "")]);
      return { ok: rows[0]?.ok === true, ...(rows[0]?.ok ? {} : { reason: rows[0]?.reason ?? "no_result" }) };
    }),
  };
}
