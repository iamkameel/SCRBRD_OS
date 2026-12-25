/**
 * What the talking pad says (SCRBRD-043): one pure function from the innings
 * before, the innings after and what was recorded, to words.
 *
 *   ballTalk(before, after, events)   "Four. Sixty-two for two."
 *   logTalk(was, now)                 the same, from two whole pads: which
 *                                     events came and went between them
 *
 * It reads the fold and the log, never the key that was tapped, so it cannot
 * say something the book does not hold.
 *
 * It is a loudspeaker at a children's match, so it says NO NAME: not a
 * batter, not a bowler, not how anybody got out beyond "Wicket", not that
 * anyone is hurt, and nothing at all about a bowler the umpires suspended.
 * Nothing here reads a name or an id into the words.
 */
import { INNINGS_END_REASON, KIND, OVER_CALL, RUNS_DISALLOWED, isUmpiresBall, isWicketBall } from "@scrbrd/scoring";

const ONES = ["nought", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/** A figure as it is said: 104 is "one hundred and four". In words, so no voice reads 0 as "oh". */
export function numberWords(n) {
  const v = Math.max(0, Math.trunc(Number(n) || 0));
  if (v < 20) return ONES[v];
  if (v < 100) return TENS[Math.floor(v / 10)] + (v % 10 ? `-${ONES[v % 10]}` : "");
  if (v < 1000) return `${ONES[Math.floor(v / 100)]} hundred${v % 100 ? ` and ${numberWords(v % 100)}` : ""}`;
  const rest = v % 1000;
  return `${numberWords(Math.floor(v / 1000))} thousand${rest ? `${rest < 100 ? " and" : ""} ${numberWords(rest)}` : ""}`;
}
const some = (n, one) => `${numberWords(n)} ${one}${n === 1 ? "" : "s"}`;
/** A sentence, to be said. */
export const asSentence = (s) => `${s[0].toUpperCase()}${s.slice(1)}.`;

/** The score as a South African scorer says it, runs first: "sixty-two for two", "sixty-two all out". */
export const scoreWords = (inn) => (inn.complete && inn.endReason === INNINGS_END_REASON.ALL_OUT
  ? `${numberWords(inn.runs)} all out` : `${numberWords(inn.runs)} for ${numberWords(inn.wickets)}`);

/** The runs on a wide, a no-ball or a wicket ball: "and four", "and two byes". */
const andRuns = (ev) => {
  const v = Number(ev.value ?? 0);
  if (!v) return "";
  if (ev.nbRuns === "byes") return `, and ${some(v, "bye")}`;
  if (ev.nbRuns === "leg_byes") return `, and ${some(v, "leg bye")}`;
  return `, and ${some(v, "run")}`;
};

/** One delivery, as a list of sentences. `saved`: the free hit kept him in; `disallowed`: the umpire took the runs away. */
function deliveryTalk(ev, { saved, disallowed }) {
  const v = Number(ev.value ?? 0);
  const out = [];
  const wicket = isWicketBall(ev) ? (saved ? "not out, free hit" : "wicket") : null;
  switch (ev.type ?? "run") {
    case "W": out.push(`${wicket}${andRuns(ev)}`); break;
    case "Wd": out.push(`wide${andRuns(ev)}`); if (wicket) out.push(wicket); break;
    case "Nb": out.push(`no-ball${andRuns(ev)}`); if (wicket) out.push(wicket); break;
    case "B": out.push(v ? some(v, "bye") : "no runs"); break;
    case "LB": out.push(v ? some(v, "leg bye") : "no runs"); break;
    default:
      if (!v) out.push(disallowed ? "no runs" : "dot ball");
      // A four or a six is the boundary; run in the field, it is runs, and says so.
      else if (v === 4 || v === 6) out.push(ev.boundary === false ? `${numberWords(v)} runs, not a boundary` : numberWords(v));
      else out.push(some(v, "run"));
  }
  // The ball the umpire added (Law 17.5) ends the over: it is no offence, and nothing is said of it.
  if (ev.notInOver && !isUmpiresBall(ev)) out.push("not one of the over");
  return out;
}

/**
 * The kinds that say nothing of their own: who bats, bowls or keeps is a
 * name; a suspension is the umpires' business and a child's; an innings
 * opening has no ball in it. Where one of them moves the score all the same
 * (a batter back with the captain's consent takes his wicket back), the
 * score is said.
 */
export const SILENT_KINDS = new Set([KIND.INNINGS_START, KIND.BATTERS, KIND.BOWLER, KIND.KEEPER, KIND.BOWLER_SUSPENDED,
  KIND.INNINGS_SUMMARY, KIND.VOID]);

/** What one event says, as a list of sentences; none for a silent kind. */
function eventTalk(ev, before, after, events) {
  switch (ev.kind) {
    case KIND.BALL: return deliveryTalk(ev, {
      saved: !!after.ballLog?.some((b) => b.id === ev.id && b.freeHitSaved),
      disallowed: events.some((e) => e.kind === KIND.PENALTY && RUNS_DISALLOWED.has(e.reason)),
    });
    case KIND.PENALTY: return [`${some(Number(ev.runs ?? 5), "penalty run")} to the ${ev.toBattingTeam === false ? "fielding" : "batting"} side`];
    case KIND.RETIRE: return [ev.type === "W" ? "wicket" : "batter retired"];
    case KIND.REVISION: return [
      ...(ev.overs != null ? [`now ${some(ev.overs, "over")}`] : []),
      ...(ev.target != null ? [`target ${numberWords(ev.target)}`] : []),
      ...(ev.par != null ? [`par ${numberWords(ev.par)}`] : []),
    ];
    case KIND.PLAY_STOPPED: return ["play stopped"];
    case KIND.PLAY_RESUMED: return ["play resumed"];
    case KIND.DRINKS: return ["drinks"];
    case KIND.INNINGS_END: return [ev.reason === INNINGS_END_REASON.DECLARED ? "innings declared" : "innings closed"];
    case KIND.OVER_CALL: return [ev.call === OVER_CALL.ONE_MORE ? "one more ball in this over" : "the umpire called over"];
    // How many are batting moves no score, so it is said only where it ends the
    // innings or opens it again. Never who is absent, nor that anyone is.
    case KIND.BATTING_SIDE:
      if (ev.last === true) return ["no more batters"];
      return before?.complete && !after.complete ? ["the innings goes on"] : [];
    default: return [];
  }
}

/**
 * What to say when `events` have just been appended to an innings, or null
 * for nothing. `before` and `after` are its fold without and with them.
 * @param {any} before  @param {any} after  @param {any[]} events
 * @returns {string | null}
 */
export function ballTalk(before, after, events) {
  if (!after) return null;
  const said = events.flatMap((ev) => eventTalk(ev, before, after, events));
  const moved = !!before && (before.runs !== after.runs || before.wickets !== after.wickets);
  const ended = after.complete && !before?.complete;
  if (!said.length && !moved && !ended) return null;
  const sealing = events.some((ev) => ev.kind === KIND.INNINGS_END);
  // An over ends on its sixth ball, or on the one the umpire added, which moves
  // no count. Where he called it, his word has already said so.
  const overDone = events.some(isUmpiresBall)
    || (after.balls > (before?.balls ?? 0) && after.balls % 6 === 0 && !events.some((ev) => ev.kind === KIND.OVER_CALL));
  if (ended && !sealing) said.push("end of innings");
  else if (!after.complete && overDone) said.push("end of over");
  // The next ball, from the fold: only where the match's conditions give one.
  if (after.freeHit && !after.complete && events.some((ev) => ev.kind === KIND.BALL)) said.push("free hit");
  return [...said, scoreWords(after)].map(asSentence).join(" ");
}

/** The events that count in one innings' log: no void, and nothing a void took back. */
const counting = (log = []) => {
  const gone = new Set(log.filter((e) => e.kind === KIND.VOID).map((e) => e.target));
  return log.filter((e) => e.kind !== KIND.VOID && !gone.has(e.id));
};

/**
 * What to say when the scorer's own act took the pad from `was` to `now`
 * ({events, innings}: the log and its fold), or null for nothing.
 *
 *   appended                       ballTalk()
 *   the last event gone            "Undone. Fifty-eight for two."
 *   an earlier one gone, or
 *   recorded again                 "Corrected. Sixty-one for two."
 *   `how: "back"`                  an undo that did not hold: the ball is in
 *                                  the book again, and the pad says so
 * @param {{events: any[][], innings: any[]}} was
 * @param {{events: any[][], innings: any[]}} now
 * @param {"act" | "back"} [how]
 * @returns {string | null}
 */
export function logTalk(was, now, how = "act") {
  const changed = [];
  for (let i = 0; i < Math.max(was.events.length, now.events.length); i++) {
    const a = counting(was.events[i]), b = counting(now.events[i]);
    const had = new Set(a.map((e) => e.id)), has = new Set(b.map((e) => e.id));
    const gone = a.filter((e) => !has.has(e.id)), came = b.filter((e) => !had.has(e.id));
    if (gone.length || came.length) changed.push({ i, a, b, gone, came });
  }
  if (!changed.length) return null;
  const { i, a, b, gone, came } = changed[changed.length - 1];
  const after = now.innings[i];
  if (!after) return null;
  const lead = (w) => `${asSentence(w)} ${asSentence(scoreWords(after))}`;
  if (how === "back") return lead("the undo did not hold, the ball is back");
  const only = changed.length === 1;
  if (only && !gone.length && b.slice(-came.length).every((e, k) => e.id === came[k].id)) return ballTalk(was.innings[i], after, came);
  if (only && !came.length && gone.length === 1 && a[a.length - 1].id === gone[0].id) return lead("undone");
  return lead("corrected");
}
