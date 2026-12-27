/**
 * What the ground staff say from a phone, kept on the phone until it is sent (docs/design/GROUND_STAFF.md, slice 0).
 *
 * TWO JOBS.
 *
 * 1. A WHOLE ROW, NEVER A PIECE OF ONE. POST /api/matches/:id/pitch and POST /api/grounds/:id/condition replace the
 *    row they write: a field left out is blanked. So a form here holds only what the person CHANGED, and the row is
 *    read again just before it is sent, with the changes laid over it (wholeRow, laidOver). A quick report from a
 *    phone then keeps the bounce and the ratings of a fuller desk report, and the desk form keeps his.
 *
 * 2. ONE UNSENT COPY OF EACH. A tap at the far end of a field, with no signal, is kept in this browser's own store
 *    (localStorage, under the person's id, so the next person to sign in on a shared phone neither sees nor sends
 *    it) and sent when there is signal. Not lib/sync.js, which is the scorer's and tied to a match's lease.
 *    A closure is an insert, so before one is sent again the ground's closures are read and one already made is not
 *    made twice. An entry in the log (db/231), a word (db/221), a strip or the choice of one (db/234), and what is said of
 *    the routine or of what stops the work (db/247) carry a key made here, so a resend is one row, and they are sent in the order he tapped.
 *
 * Nothing here is about a child: grounds, fixtures' ids, and what a person says of a square.
 */

/** The pitch report's fields, as the read names them and the route takes them. */
export const PITCH_KEYS = Object.freeze(["surface", "grass", "bounce", "pace", "favours", "outfield", "coversOn", "bounceRating", "paceRating", "notes"]);
/** The ground's standing record's, the same. When it was last rolled, by which roller, and last mown are the log's to say (db/231), so they are not here. */
export const GROUND_KEYS = Object.freeze(["moisturePct", "grassMm", "outfield", "drainageMin", "notes"]);

const has = (/** @type {any} */ o, /** @type {string} */ k) => Object.prototype.hasOwnProperty.call(o ?? {}, k);
const said = (/** @type {any} */ v) => (v === undefined || v === "" ? null : v);

/**
 * The whole row to send: what is held, with the changes over it. A field changed to null is cleared on purpose.
 * @param {readonly string[]} keys @param {any} held the row as last read, or null @param {Record<string, any>} changes
 * @returns {Record<string, any>}
 */
export function wholeRow(keys, held, changes) {
  return Object.fromEntries(keys.map((k) => [k, said(has(changes, k) ? changes[k] : held?.[k])]));
}

/** The changes a form holds after one more tap: back to what is held is no change at all. @param {any} held @param {Record<string, any>} changes @param {string} k @param {any} v */
export function tapped(held, changes, k, v) {
  const next = { ...changes };
  if (said(v) === said(held?.[k])) delete next[k]; else next[k] = said(v);
  return next;
}

/**
 * A kept entry over the row as it is now. Where somebody else has changed the same field since he looked, and filed
 * after he said this, theirs is the later word and stands; `stood` names those fields. His own earlier taps (`prior`),
 * which may have landed with their answer lost, are not somebody else's word.
 * @param {readonly string[]} keys @param {any} fresh @param {{ at: number, changes: Record<string, any>, base?: Record<string, any>, prior?: Record<string, any>[] }} entry
 * @returns {{ body: Record<string, any>, stood: string[] }}
 */
export function laidOver(keys, fresh, entry) {
  const later = fresh?.reportedAt ? Date.parse(fresh.reportedAt) > entry.at : false;
  const stood = !later ? [] : Object.keys(entry.changes).filter((k) =>
    said(fresh[k]) !== said(entry.base?.[k]) && said(fresh[k]) !== said(entry.changes[k])
    && !(entry.prior ?? []).some((p) => has(p, k) && said(p[k]) === said(fresh[k])));
  const mine = Object.fromEntries(Object.entries(entry.changes).filter(([k]) => !stood.includes(k)));
  return { body: wholeRow(keys, fresh, mine), stood };
}

// ── The store ─────────────────────────────────────────────────────

/** @typedef {{ v: number, at: number, changes?: Record<string, any>, base?: Record<string, any>, prior?: Record<string, any>[], from?: string, to?: string, reason?: string, refused?: string, tried?: boolean, groundId?: string, entry?: Record<string, any>, undo?: string, strip?: Record<string, any>, matchId?: string, stripId?: string | null, routine?: Record<string, any>, skip?: Record<string, any>, limit?: Record<string, any>, end?: string }} Entry */
/** @typedef {{ pitch: Record<string, Entry>, ground: Record<string, Entry>, closure: Record<string, Entry>, word: Record<string, Entry>, work: Record<string, Entry>, strip: Record<string, Entry>, routine: Record<string, Entry> }} Kept */
/** @typedef {"pitch" | "ground" | "closure" | "word" | "work" | "strip" | "routine"} Kind */
/** Every kind, in the order they are sent: a strip before the work on it, and the rain before what he said of it. */
const KINDS = /** @type {Kind[]} */ (["word", "strip", "work", "routine", "closure", "ground", "pitch"]);

const KEY = (/** @type {string} */ who) => `scrbrd:ground-unsent:${who}`;
const none = () => /** @type {Kept} */ ({ pitch: {}, ground: {}, closure: {}, word: {}, work: {}, strip: {}, routine: {} });
/** @type {Map<string, Kept>} */
const inHand = new Map();
/** @type {Set<() => void>} */
const listeners = new Set();
let seq = 0;

/** What this person has not sent yet. @param {string} who @returns {Kept} */
export function keptFor(who) {
  const held = inHand.get(who);
  if (held) return held;
  let k = none();
  try {
    const r = JSON.parse(localStorage.getItem(KEY(who)) ?? "null");
    if (r && typeof r === "object") k = { ...k, ...r };
  } catch { /* no store, or not ours: nothing is kept */ }
  for (const kind of KINDS) for (const e of Object.values(k[kind])) seq = Math.max(seq, e.v ?? 0);
  inHand.set(who, k);
  return k;
}

/** @param {string} who @param {Kind} kind @param {string} id @param {Entry | null} entry */
function put(who, kind, id, entry) {
  const now = keptFor(who);
  const part = { ...now[kind] };
  if (entry) part[id] = entry; else delete part[id];
  const next = { ...now, [kind]: part };
  inHand.set(who, next);
  try {
    if (KINDS.some((k) => Object.keys(next[k]).length)) localStorage.setItem(KEY(who), JSON.stringify(next));
    else localStorage.removeItem(KEY(who));
  } catch { /* the page still has it; it is lost if the page closes */ }
  for (const f of [...listeners]) f();
}

/** Be told when what is kept changes. @param {() => void} f @returns {() => void} to stop */
export function onKept(f) { listeners.add(f); return () => { listeners.delete(f); }; }

/** The log's entries, and what was said of the strips, that have gone while this page was open, so one is never off the screen between leaving the phone and being read back. @type {Map<string, Record<string, Entry>>} */
const landed = new Map();
const NOTHING = Object.freeze({});
/** @param {string} who @param {"work" | "strip" | "routine"} [kind] @returns {Record<string, Entry>} */
export const landedFor = (who, kind = "work") => landed.get(`${kind}:${who}`) ?? NOTHING;
/** The strips, or the routine, have been read again since these went: the read is the later word. @param {string} who @param {string[]} ids @param {"strip" | "routine"} [kind] */
export function readBack(who, ids, kind = "strip") {
  if (ids.length) landed.set(`${kind}:${who}`, Object.fromEntries(Object.entries(landedFor(who, kind)).filter(([id]) => !ids.includes(id))));
}

/** For the tests: forget what is in hand, as a closed page does. */
export function forgetInHand() { inHand.clear(); landed.clear(); }

/**
 * Keep the changes to a pitch report or a ground's record. Said twice before it is sent, it is still one entry: the
 * later taps over the earlier, and the row he first looked at as its base.
 * @param {string} who @param {"pitch" | "ground"} kind @param {string} id @param {Record<string, any>} changes @param {any} held @param {number} at
 */
export function keepChanges(who, kind, id, changes, held, at) {
  const old = keptFor(who)[kind][id];
  const base = Object.fromEntries(Object.keys(changes).map((k) => [k, said(held?.[k])]));
  put(who, kind, id, { v: ++seq, at, changes: { ...old?.changes, ...changes }, base: { ...base, ...old?.base },
    ...(old?.changes ? { prior: [...(old.prior ?? []), old.changes] } : {}) });
}

/** Keep a closure to make. @param {string} who @param {string} groundId @param {{ from: string, to: string, reason: string }} c @param {number} at */
export function keepClosure(who, groundId, c, at) { put(who, "closure", groundId, { v: ++seq, at, ...c }); }

/** A word (db/221), each kept as its own entry under the key it is sent with: a later one never replaces it, and a resend is one word.
 * @param {string} who @param {{groundId: string, day: string, word: string, nextAt?: string | null, reason?: string | null}} w @param {number} at */
export function keepWord(who, w, at) { put(who, "word", crypto.randomUUID(), { v: ++seq, at, ...w }); }

/** One thing done to a ground (db/231), kept under the id it will have. @param {string} who @param {string} groundId @param {Record<string, any>} entry @param {number} at @returns {string} the id */
export function keepWork(who, groundId, entry, at) { const id = crypto.randomUUID(); put(who, "work", id, { v: ++seq, at, groundId, entry }); return id; }
/**
 * Take an entry of the log back. One that never left the phone just goes, with any correction of it still here; one
 * that was tried may have landed with its answer lost, so it is sent and then undone, as one already sent is.
 * @param {string} who @param {string} groundId @param {string} id @param {number} at
 */
export function undoWork(who, groundId, id, at) {
  const work = keptFor(who).work, e = work[id];
  if (!e || e.tried) { put(who, "work", crypto.randomUUID(), { v: ++seq, at, groundId, undo: id }); return; }
  for (const [k, c] of Object.entries(work)) if (c.entry?.corrects === id) dropKept(who, "work", k);
  dropKept(who, "work", id);
}

/** A strip added or changed, or taken out of use (db/234). @param {string} who @param {string} groundId @param {{ stripId: string, [k: string]: any }} strip @param {number} at */
export function keepStrip(who, groundId, strip, at) { put(who, "strip", crypto.randomUUID(), { v: ++seq, at, groundId, strip }); }
/** Which strip a match is on; none takes the last choice back. @param {string} who @param {string} groundId @param {string} matchId @param {string | null} stripId @param {number} at */
export function keepChoice(who, groundId, matchId, stripId, at) { put(who, "strip", crypto.randomUUID(), { v: ++seq, at, groundId, matchId, stripId }); }

/**
 * One thing said of the routine (db/247): the whole of it for a place, his answer to the rain, what stops the work, or
 * that it is working again. A limit tapped by mistake that never left the phone just goes, as an entry of the log does.
 * @param {string} who @param {string} groundId @param {{ routine?: any, skip?: any, limit?: any, end?: string, undo?: string }} act @param {number} at
 */
export function keepRoutine(who, groundId, act, at) {
  const e = act.undo ? keptFor(who).routine[act.undo] : null;
  if (act.undo && e && !e.tried) {
    for (const [k, x] of Object.entries(keptFor(who).routine)) if (x.end === act.undo) dropKept(who, "routine", k);
    dropKept(who, "routine", act.undo);
    return;
  }
  put(who, "routine", crypto.randomUUID(), { v: ++seq, at, groundId, ...act });
}

/** Let an entry go, unsent. @param {string} who @param {Kind} kind @param {string} id */
export function dropKept(who, kind, id) { put(who, kind, id, null); }

/** Try a refused entry again. @param {string} who @param {Kind} kind @param {string} id */
export function unrefuse(who, kind, id) {
  const e = keptFor(who)[kind][id];
  if (e) put(who, kind, id, { ...e, v: ++seq, refused: undefined });
}

/** Anything still to be sent that nobody has refused? @param {Kept} k */
export const stillToSend = (k) => KINDS.some((kind) => Object.values(k[kind]).some((e) => !e.refused));

// ── Sending ───────────────────────────────────────────────────────

/**
 * @typedef {{
 *   pitch: (matchId: string) => Promise<any>,          the report as it is now, or null; throws when it cannot be read
 *   ground: (groundId: string) => Promise<any>,        the ground's record, the same
 *   closures: (groundId: string) => Promise<any[]>,
 *   post: (path: string, body?: any) => Promise<any>,
 * }} Wire
 */
/** @typedef {{ kind: Kind, id: string, row: any, stood: string[] }} Sent */

// The server's own no: sending the same thing again gets the same answer. Not a lapsed sign-in, a timeout or "too many".
const isNo = (/** @type {any} */ e) => e?.status >= 400 && e.status < 500 && ![401, 408, 425, 429].includes(e.status);

const PATH = { pitch: (/** @type {string} */ id) => `/api/matches/${id}/pitch`, ground: (/** @type {string} */ id) => `/api/grounds/${id}/condition`,
  closure: (/** @type {string} */ id) => `/api/grounds/${id}/closures` };

/** One entry. @param {Kind} kind @param {string} id @param {Entry} e @param {Wire} wire @returns {Promise<Sent>} */
async function sendOne(kind, id, e, wire) {
  // Sent with how long it waited here, not with this phone's clock: the server works out when he said it.
  if (kind === "word") {
    const row = await wire.post(`/api/grounds/${e.groundId}/word`, { key: id, day: e.day, word: e.word, nextAt: e.nextAt ?? null, reason: e.reason ?? null, heldMs: Math.max(0, Date.now() - e.at) });
    return { kind, id, row, stood: [] };
  }
  if (kind === "work") {
    const heldMs = Math.max(0, Date.now() - e.at);
    if (!e.undo) return { kind, id, row: await wire.post(`/api/grounds/${e.groundId}/work`, { key: id, ...e.entry, heldMs }), stood: [] };
    // Taken back before it ever landed: there is nothing to undo, which is what he asked for.
    const row = await wire.post(`/api/ground-work/${e.undo}/undo`, { heldMs }).catch((err) => { if (err?.code === "no_such_entry") return null; throw err; });
    return { kind, id, row, stood: [] };
  }
  if (kind === "strip") {
    const heldMs = Math.max(0, Date.now() - e.at);
    const row = e.matchId ? await wire.post(`/api/matches/${e.matchId}/strip`, { key: id, stripId: e.stripId ?? null, heldMs }) : await wire.post(`/api/grounds/${e.groundId}/strips`, { ...e.strip, heldMs });
    return { kind, id, row, stood: [] };
  }
  if (kind === "routine") {
    const heldMs = Math.max(0, Date.now() - e.at);
    if (e.routine) await wire.post(`/api/grounds/${e.groundId}/routine`, { key: id, ...e.routine, heldMs });
    else if (e.skip) await wire.post(`/api/grounds/${e.groundId}/routine-skip`, { key: id, ...e.skip, heldMs });
    else if (e.limit) await wire.post(`/api/grounds/${e.groundId}/limits`, { key: id, ...e.limit, heldMs });
    // Taken back, or over, before it ever landed: there is nothing to end.
    else await wire.post(`/api/ground-limits/${e.end ?? e.undo}/end`, { undo: !!e.undo, heldMs }).catch((err) => { if (err?.code !== "no_such_limit") throw err; });
    return { kind, id, row: null, stood: [] };
  }
  if (kind === "closure") {
    const there = (await wire.closures(id)).find((c) => c.reason === e.reason && Date.parse(c.from) === Date.parse(e.from ?? ""));
    const row = there ?? await wire.post(PATH.closure(id), { from: e.from, to: e.to, reason: e.reason });
    return { kind, id, row, stood: [] };
  }
  const { body, stood } = laidOver(kind === "pitch" ? PITCH_KEYS : GROUND_KEYS, await wire[kind](id), /** @type {any} */ (e));
  const answer = await wire.post(PATH[kind](id), body);
  return { kind, id, row: { ...body, reportedAt: answer?.reported_at ?? null }, stood };
}

/** @param {string} who @param {Wire} wire @returns {Promise<Sent[]>} */
async function sendAll(who, wire) {
  /** @type {Sent[]} */ const out = [];
  for (const kind of KINDS) {
    for (const id of Object.keys(keptFor(who)[kind])) {
      const e = keptFor(who)[kind][id];
      if (!e || e.refused) continue;
      try {
        const sent = await sendOne(kind, id, e, wire);
        const now = keptFor(who)[kind][id];
        if (now && (kind === "work" || kind === "strip" || kind === "routine")) landed.set(`${kind}:${who}`, { ...landedFor(who, kind), [id]: e });
        if (now?.v === e.v) dropKept(who, kind, id);
        // He opened the ground again while its closure was on its way: take back what landed.
        else if (!now && kind === "closure" && sent.row?.id) { await wire.post(`/api/ground-closures/${sent.row.id}/remove`).catch(() => out.push(sent)); continue; }
        // Undone here while it was on its way: undone there too.
        else if (!now && kind === "work" && !e.undo) await wire.post(`/api/ground-work/${id}/undo`, { heldMs: 0 }).catch(() => put(who, "work", crypto.randomUUID(), { v: ++seq, at: Date.now(), groundId: e.groundId, undo: id }));
        else if (!now && e.limit) keepRoutine(who, e.groundId ?? "", { undo: id }, Date.now());
        out.push(sent);
      } catch (/** @type {any} */ err) {
        const now = keptFor(who)[kind][id];
        if (isNo(err)) { if (now?.v === e.v) put(who, kind, id, { ...e, refused: err.code || `http_${err.status}` }); continue; }
        if (now?.v === e.v && !e.tried) put(who, kind, id, { ...e, tried: true });
        return out;   // no signal: the rest would wait as long for the same answer
      }
    }
  }
  return out;
}

/** @type {Promise<Sent[]> | null} */ let running = null;
let again = false;

/**
 * Send what is kept, one at a time, and answer with what went. Asked while it is running, it goes round once more:
 * two sends at once could make one closure twice.
 * @param {string} who @param {Wire} wire @returns {Promise<Sent[]>}
 */
export function sendKept(who, wire) {
  if (running) { again = true; return running; }
  running = (async () => {
    /** @type {Sent[]} */ const out = [];
    do { again = false; out.push(...await sendAll(who, wire)); } while (again);
    return out;
  })().finally(() => { running = null; });
  return running;
}
