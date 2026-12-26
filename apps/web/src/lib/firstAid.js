import { saClock, saDate } from "./saTime.js";

/**
 * What a first-aider, and the coach on the record he already sees, taps about a boy who came off hurt (db/239;
 * docs/design/FIRST_AIDER.md): the words, and what stands of it with what this phone has not sent laid over it.
 * What was seen and done, never what is wrong with him.
 */

/** The buttons, in the order things happen. `asks`: asked first, because the answer tells people at once. */
export const TAPS = /** @type {const} */ ([
  { word: "head", label: "Knock to the head" },
  { word: "aid_given", label: "First aid given" },
  { word: "parent_rung", label: "Rang his parent" },
  { word: "ambulance", label: "Ambulance called", asks: "Record that an ambulance was called? His parents, his coach and the school are told.", yes: "Yes, record it" },
  { word: "hospital", label: "Gone to hospital", asks: "Record that he has gone to hospital? His parents, his coach and the school are told.", yes: "Yes, record it" },
  { word: "with_parent", label: "Left with his parent" },
  { word: "back_on", label: "Back on" },
]);

const NAMES = /** @type {Record<string, string>} */ ({ off: "Came off hurt", head: "A knock to the head", aid_given: "First aid given", parent_rung: "His parent was rung", ambulance: "An ambulance was called",
  hospital: "Gone to hospital", with_parent: "Left with his parent", back_on: "Went back on" });

/** One step as his family and the physio read it. @param {any} s */
export const stepWords = (s) => `${saClock(s.at)} ${NAMES[s.kind] ?? s.kind}. ${s.firstAider ? `The first-aider, ${s.who}` : s.who}.${s.undoneAt ? ` Recorded by mistake, and taken back at ${saClock(s.undoneAt)}.` : ""}`;

const REFUSED = /** @type {Record<string, string>} */ ({
  not_permitted: "The server says this can't be recorded now.",
  not_yours: "Somebody else recorded what happened, so you can't take this back. The school's medical staff or the director of sport can.",
  nothing_standing: "There is nothing recorded for him now. Tap \"Hurt, off\" first.",
  not_that_day: "That time isn't on the day of the match.",
  too_late: "It can only be taken back on the same day. The school's medical staff and the director of sport can take back a knock to the head, an ambulance or a hospital until the end of the next day.",
  closed: "The school has closed this record, so it stays as it is.",
  enough: "This is on his record three times already.",
  module_off: "The school has switched Injuries off.",
});
/** @param {string | undefined} code */
export const tapRefusal = (code) => REFUSED[code ?? ""] ?? "That didn't save. Try again.";

/** What one tap kept on the phone was. @param {{ word: string }} e */
export const tapWords = (e) => TAPS.find((t) => t.word === e.word)?.label ?? (e.word === "undo" ? "Taking something back" : "Hurt, off");
/** What a first-aider tapped here and the server refused. @param {import("./hurtKept.js").HurtEntry[]} kept @param {string | null} [matchId] */
export const notSaved = (kept, matchId = null) => kept.filter((e) => e.duty && e.refused && (!matchId || e.matchId === matchId));

const SERIOUS = /** @type {Record<string, string>} */ ({ head: "a knock to the head", ambulance: "an ambulance", hospital: "that he went to hospital" });
/**
 * Why whoever picks the side can't take a record back, and whom to ask: another adult's knock to the head, ambulance or
 * hospital stands on it (db/239 hurt_off_held()). @param {any[]} steps
 */
export function heldWords(steps) {
  const by = (steps ?? []).filter((s) => SERIOUS[s.kind] && !s.undoneAt && !s.mayUndo);
  const who = [...new Set(by.map((s) => s.who))].join(" and ") || "Another adult";
  const what = [...new Set(by.map((s) => SERIOUS[s.kind]))].join(" and ") || "what happened";
  return `${who} recorded ${what}, so you can't take this back. If it is wrong, ask ${by.length ? who : "whoever recorded it"}, the school's medical staff or the director of sport.`;
}

/** @typedef {{ id: string, kind: string, at: string, mayUndo: boolean, waiting: boolean }} Step */

/**
 * The steps of one boy that stand: the server's, with what waits on this phone after them, in the order they happened.
 * @param {any[]} steps  the server's  @param {import("./hurtKept.js").HurtEntry[]} kept
 * @param {string} matchId @param {string} playerId @returns {Step[]}
 */
export function stepsNow(steps, kept, matchId, playerId) {
  const mine = kept.filter((e) => e.matchId === matchId && e.playerId === playerId && !e.refused);
  const undone = new Set(mine.filter((e) => e.word === "undo").map((e) => e.step));
  const have = new Set((steps ?? []).map((s) => s.id));
  return [
    ...(steps ?? []).filter((s) => !s.undoneAt).map((s) => ({ id: s.id, kind: s.kind, at: s.at, mayUndo: s.mayUndo === true, waiting: false })),
    ...mine.filter((e) => e.word !== "undo" && e.word !== "mistake" && !e.word.startsWith("not_") && !have.has(e.key)).map((e) => ({ id: e.key, kind: e.word, at: new Date(e.at).toISOString(), mayUndo: true, waiting: true })),
  ].filter((s) => !undone.has(s.id)).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** Since he last came off: what stands of each button, and when that was. @param {Step[]} steps */
export function sinceOff(steps) {
  const off = steps.findLastIndex((s) => s.kind === "off");
  const now = steps.slice(Math.max(off, 0));
  return { off: off < 0 ? null : steps[off], of: (/** @type {string} */ kind) => now.find((s) => s.kind === kind) ?? null };
}

/**
 * His screen's boys who are hurt now, the server's with this phone's own laid over them. A boy whose "off" has not gone
 * is here at once; one whose whole record is being taken back is not.
 * @param {any} sheet @param {import("./hurtKept.js").HurtEntry[]} kept @param {string} matchId
 * @returns {{ playerId: string, name: string, steps: Step[], parentsTold: boolean | null, held: boolean }[]}
 */
export function hurtOnSheet(sheet, kept, matchId) {
  const boys = (sheet?.sides ?? []).filter((/** @type {any} */ s) => s.mine).flatMap((/** @type {any} */ s) => s.boys);
  const held = (sheet?.hurt ?? []);
  const ids = new Set([...held.map((/** @type {any} */ h) => h.playerId), ...kept.filter((e) => e.matchId === matchId && e.word === "off" && e.aid && !e.refused).map((e) => e.playerId)]);
  return [...ids].map((playerId) => {
    const h = held.find((/** @type {any} */ x) => x.playerId === playerId);
    return { playerId, name: boys.find((/** @type {any} */ b) => b.id === playerId)?.name ?? "A boy on this side", steps: stepsNow(h?.steps ?? [], kept, matchId, playerId), parentsTold: h ? h.parentsTold : null, held: h?.held === true };
  }).filter((b) => b.steps.some((s) => s.kind === "off")).sort((a, b) => Date.parse(a.steps[0].at) - Date.parse(b.steps[0].at));
}

/** How many taps wait on this phone for a match: not the noes, which tell nobody anything. @param {import("./hurtKept.js").HurtEntry[]} kept @param {string} matchId */
export const unsentCount = (kept, matchId) => kept.filter((e) => e.matchId === matchId && !e.refused && !e.word.startsWith("not_")).length;

/** "09:00", or with its day where that is not today. @param {string} iso */
export const hourWords = (iso) => (saDate(Date.parse(iso)) === saDate(Date.now()) ? saClock(iso)
  : `${saClock(iso)} on ${new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Johannesburg" })}`);

/** An email can't be taken back: to whoever takes them off, or sees the match called off. @param {{ name: string, reminder?: any }} d */
export const emailedWords = (d) => (d.reminder?.toldWay === "email" ? ` SCRBRD had emailed ${d.name}, and doesn't email that it is off: tell ${d.name}.` : "");

/**
 * How SCRBRD reminds one of them, the day before and that morning (db/243), and what is left for whoever put them on. Until the
 * mail account is there it emails nobody, and says so. @param {{ name: string, email: string, signedIn: boolean, reminder: any }} d
 */
export function reminderWords(d) {
  const r = d.reminder;
  if (!r) return null;
  const tell = `Tell ${d.name} yourself: the time, the ground and who to report to.`;
  const by = r.toldWay === "email" ? "by email" : "inside SCRBRD";
  const last = r.toldAt ? ` Last reminded ${new Date(r.toldAt).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" })}, ${by}.` : "";
  if (r.way === "email") return { alert: false, text: `SCRBRD emails ${d.name} the day before, and again that morning.${last}` };
  const why = r.why === "came_back" ? `SCRBRD's email to ${d.email} came back. Check the address.` : r.why === "failed" ? `SCRBRD could not email ${d.name}.` : r.why === "not_yet" ? "SCRBRD can't send email yet." : `SCRBRD can't email ${d.name}.`;
  return { alert: true, text: r.way === "notice" ? `${why} ${d.name} gets a notice inside SCRBRD the day before and that morning, and may not open it. ${tell}${last}` : `${why} ${tell}` };
}

// ── The sheet kept on his phone, for a ground with no signal ───────
const KEY = (/** @type {string} */ who) => `scrbrd:first-aid:${who}`;

/** Keep the sheet as last read. @param {string} who @param {string} matchId @param {any} sheet */
export function keepSheet(who, matchId, sheet) {
  try { localStorage.setItem(KEY(who), JSON.stringify({ matchId, sheet })); } catch { /* no store: the page still has it */ }
}
/** Let it go: his hours have ended, or he is not first-aider any more. @param {string} who */
export function dropSheet(who) { try { localStorage.removeItem(KEY(who)); } catch { /* no store */ } }
/** Let it go unless his screen is open for that match now: he was taken off, or the school's page was. @param {string} who @param {string[]} open  the matches it is open for */
export function dropUnless(who, open) {
  try { const k = JSON.parse(localStorage.getItem(KEY(who)) ?? "null"); if (k && !open.includes(k.matchId)) dropSheet(who); } catch { dropSheet(who); }
}
/** What was kept for this match, or null; whatever is past its hours goes, whichever match it was. @param {string} who @param {string | null} matchId */
export function keptSheet(who, matchId) {
  try {
    const k = JSON.parse(localStorage.getItem(KEY(who)) ?? "null");
    if (!k) return null;
    if (!(Date.parse(k.sheet?.closesAt) > Date.now())) { dropSheet(who); return null; }
    return k.matchId === matchId ? k.sheet : null;
  } catch { return null; }
}
/** Every sheet on this phone past its hours, whoever's it was. */
export function sweepSheets() {
  try {
    for (const k of Object.keys(localStorage).filter((x) => x.startsWith("scrbrd:first-aid:"))) keptSheet(k.slice("scrbrd:first-aid:".length), null);
  } catch { /* no store */ }
}
