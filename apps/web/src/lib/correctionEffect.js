/**
 * WHAT A CORRECTION WOULD DO, BEFORE ANYONE DECIDES IT (GA-I36 A1, design §5
 * "the approver", §8 A1): the effect, computed here by folding the log the
 * reader already has with the change applied — the void appended, or the
 * held ball appended at the end of the log, where a release writes it (db/14,
 * Q5) — beside the fold as it stands. The server writes nothing until the
 * approver says so, and judges the change by the Laws when he does; this is
 * the preview he decides with, in the fold's own words.
 *
 * Signed-in only (the Corrections sheet and the staff correction lines): the
 * public page never imports it.
 *
 * Pure, so apps/web/test proves it under plain node.
 */
import { correctionVoids, deriveMatch, planCorrection } from "@scrbrd/scoring";
import { COMMENTARY_KIND, deriveCommentary } from "@scrbrd/scoring/commentary";
import { nameBook, oversOf, resultText, teamOf, withSides } from "./matchCentre.js";

/** The log's head: the largest seq in it, 0 for none. @param {any[]} events */
export const headOf = (events = []) => events.reduce((m, e) => Math.max(m, Number(e?.seq) || 0), 0);

/** @param {any} inn */
const figure = (inn) => `${inn.runs}/${inn.wickets} (${oversOf(inn.balls)})`;

/**
 * The change folded in, as the server would write it: a void at the next seq
 * naming the target, or the held ball at the next seq.
 * @param {any[]} events
 * @param {{kind: "void", target: string, innings: number} | {kind: "release", event: any}} change
 */
export function applied(events, change) {
  const seq = headOf(events) + 1;
  const ev = change.kind === "void"
    ? { kind: "void", innings: change.innings ?? 0, target: change.target, seq, id: `preview:${seq}`, clientTs: 0 }
    : { ...change.event, kind: change.event?.kind ?? "ball", innings: change.event?.innings ?? 0, seq, id: change.event?.id ?? `preview:${seq}`, clientTs: 0 };
  return [...events, ev];
}

/**
 * What approving this request would write (db/224), worked out here as the
 * server works it out: the ball as it should have been in the old one's place,
 * and what keeps the rest as it was bowled. A request from before says only
 * that a ball was wrong; the server decides that one.
 * @param {any[]} events @param {any} fold @param {{targetKey: string, asked?: any}} a
 * @returns {{ok: true, events: any[], voids: any[], wonEarlier: boolean} | {ok: false, text: string}}
 */
export function correctedLog(events, fold, a) {
  const plan = planCorrection(events, fold ?? {}, { target: a.targetKey, ...(a.asked ?? { neverBowled: true }) });
  if (!plan.ok) return { ok: false, text: plan.text };
  const seq = headOf(events) + 1;
  return { ok: true, voids: plan.voids, wonEarlier: plan.wonEarlier,
    events: [...events, ...correctionVoids(plan.voids, "preview:correction", "amendment").map((v, k) => ({ ...v, seq: seq + k, clientTs: 0 }))] };
}

const bat = (/** @type {any} */ b) => `${b.runs} (${b.balls})${b.status === "out" ? ", out" : ""}`;
const bowl = (/** @type {any} */ b) => `${oversOf(b.balls)}-${b.maidens ?? 0}-${b.runs}-${b.wickets}`;

/**
 * Everything approving it moves, for whoever decides: the innings and the
 * result (effectOf()), the over that is now longer or shorter than six, the
 * target, a chase won earlier, and each boy's figures.
 * @param {{match: any, events: any[], fold?: any, amendment: {targetKey: string, asked?: any}}} o
 * @returns {{ok: boolean, words: string[], changes: boolean, ball: string | null, faced: string | null}}
 */
export function correctionWords({ match, events, fold = {}, amendment }) {
  const c = correctedLog(events, fold, amendment);
  // One from before requests said it: the question is for whoever asked, not for whoever decides.
  if (!c.ok && amendment.asked == null) c.text = "The request does not say what the ball should have been. Decline it, and it can be asked for again from the Match Centre";
  if (!c.ok) return { ok: false, words: [c.text], changes: false, ball: null, faced: null };
  // The result first: it is what somebody deciding in a hurry must not miss.
  const { words: told, result } = effectOf({ match, events, fold, after: c.events });
  const words = [told[told.length - 1], ...told.slice(0, -1)];
  const a = deriveMatch(events, fold), b = deriveMatch(c.events, fold);
  const patches = Object.values(Object.assign({}, ...c.voids.map((v) => v.plan.patch)));
  const target = events.find((e) => e.id === amendment.targetKey);
  const inn = b.innings[target?.innings ?? 0];
  const over = inn?.overLog?.find((o) => o.balls.some((x) => x.id === amendment.targetKey))
    ?? a.innings[target?.innings ?? 0]?.overLog?.find((o) => o.balls.some((x) => x.id === amendment.targetKey));
  if (patches.some((p) => p.notInOver)) words.push(`Over ${(over?.over ?? 0) + 1} becomes a longer over: it stands as the umpire bowled it, and no later ball moves`);
  else if (patches.some((p) => p.overCall === "over")) words.push(`Over ${(over?.over ?? 0) + 1} becomes a shorter over: it stands as the umpire bowled it, and no later ball moves`);
  for (const [i, x] of a.innings.entries()) if (b.innings[i] && x.target !== b.innings[i].target) words.push(`The target becomes ${b.innings[i].target}, not ${x.target}`);
  if (c.wonEarlier) words.push("The chase was won earlier: the balls bowled after that count for nobody");
  for (const [i, x] of a.innings.entries()) {
    const y = b.innings[i];
    if (!y) continue;
    for (const [rows, now, said] of /** @type {[any[], any[], (r: any) => string][]} */ ([[x.batsmen, y.batsmen, bat], [x.bowlers, y.bowlers, bowl]])) {
      for (const r of rows) {
        const n = now.find((z) => z.id === r.id);
        if ((n ? said(n) : null) !== said(r)) words.push(`${r.name}: ${said(r)} → ${n ? said(n) : said === bat ? "did not bat" : "did not bowl"}`);
      }
      for (const n of now) if (!rows.some((r) => r.id === n.id)) words.push(`${n.name}: ${said(n)}, where there was nothing`);
    }
  }
  const line = amendment.asked?.replacement ? deriveCommentary(c.events, { ctx: fold, nameOf: nameBook(b.innings) }).find((l) => l.key === `e:${amendment.targetKey}`) : null;
  const faced = amendment.asked?.facedNext;
  return { ok: true, words, changes: result.changes, ball: line?.text ?? null, faced: faced ? inn?.batsmen?.find((z) => z.id === faced)?.name ?? null : null };
}

/**
 * The effect, in words: each innings whose figure moves, "Hilton 164/7 (20)
 * → 160/7 (20)", and the result: unchanged, or the words before and after.
 * @param {{match: any, events: any[], fold?: any, change?: Parameters<typeof applied>[1], after?: any[]}} o  `after`: the log with the change already in it
 * @returns {{innings: {team: string, before: string, after: string}[], same: boolean,
 *            result: {before: string | null, after: string | null, changes: boolean}, words: string[]}}
 */
export function effectOf({ match, events, fold = {}, change, after }) {
  const a = deriveMatch(events, fold);
  const b = deriveMatch(after ?? applied(events, /** @type {any} */ (change)), fold);
  // Each innings by the side that batted it, even where both sides share a name ("1XI" v "1XI").
  withSides(match, a.innings);
  withSides(match, b.innings);
  const innings = [];
  for (let i = 0; i < Math.max(a.innings.length, b.innings.length); i++) {
    const x = a.innings[i], y = b.innings[i];
    if (!x && !y) continue;
    const before = x ? figure(x) : "no innings", after = y ? figure(y) : "no innings";
    if (before !== after) innings.push({ team: teamOf(match, y ?? x).full, before, after });
  }
  const rb = resultText(match, a.result, { innings: a.innings }), ra = resultText(match, b.result, { innings: b.innings });
  const result = { before: rb, after: ra, changes: rb !== ra };
  const words = [
    ...(innings.length ? innings.map((r) => `${r.team} ${r.before} → ${r.after}`) : ["No figure moves"]),
    result.changes ? `Result changes: ${rb ?? "no result yet"} → ${ra ?? "no result yet"}` : "Result unchanged",
  ];
  return { innings, same: innings.length === 0, result, words };
}

/**
 * A ball as the commentary tells it, with its place: "12.4 · Visser to D
 * Erasmus, FOUR…". Told from the log with any void of it taken out, so a ball
 * already corrected can still be named in the line that says so.
 * @param {{events: any[], fold?: any, target: string, nameOf?: (ref: string) => string | null | undefined, teamName?: (key: any, name: string) => string}} o
 * @returns {{over: number, ball: number, text: string, words: string} | null}
 */
export function ballLine({ events, fold = {}, target, nameOf, teamName }) {
  const log = events.filter((e) => !(e?.kind === "void" && e.target === target)).map((e) => (e?.plan ? { ...e, plan: undefined } : e));
  const line = deriveCommentary(log, { ctx: fold, nameOf, teamName }).find((c) => c.key === `e:${target}`);
  return line ? { over: line.over, ball: line.ball, text: line.text, words: `${line.over}.${line.ball} · ${line.text}` } : null;
}

const K = COMMENTARY_KIND;
/** The balls, and what else a scorer can have put in the book by mistake. Who came in, who bowled and how the innings opened are not his to take out alone. */
const NAMED = new Set([K.BALL, K.FOUR, K.SIX, K.WICKET, K.PENALTY, K.SHORT_RUNNING, K.RETIRE]);

/**
 * What whoever scored one innings may name in a correction request (SCRBRD-100
 * item 5): each commentary line that is an event of its own (its key is the
 * event's id, `e:<id>`; a milestone told for the same ball carries `#n` and is
 * not a second one to pick), oldest first, so a form reads the over as it was
 * bowled. `targetKey` is what `POST /matches/:id/amendments` wants.
 * @param {{innings: number, over: number, ball: number, kind: string, key: string, text: string}[]} commentary
 * @param {number} inningsIndex
 */
export function deliveryOptions(commentary = [], inningsIndex) {
  return commentary
    .filter((c) => c.innings === inningsIndex && NAMED.has(/** @type {any} */ (c.kind)) && /^e:[^#]+$/.test(c.key))
    .map((c) => ({ key: c.key, over: c.over, ball: c.ball, text: c.text, targetKey: c.key.slice(2) }))
    .sort((a, b) => a.over - b.over || a.ball - b.ball);
}
