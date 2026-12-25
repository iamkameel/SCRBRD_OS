/**
 * Everything this phone holds of its matches, and which of them somebody is part-way through: what the scorer's home
 * (views/ScorerHomeView.jsx) and the sign-in page's card (auth/HeldMatches.jsx) both draw. All local, and read only:
 * it is what there is to go on with no signal.
 *
 * A saved log says which match it is, never whose it is. On a phone two people scored on, both are here (as both
 * always were on the home with no signal); signed in, the server's fixture list decides which of them open.
 */
import { deviceMatches } from "./deviceMatches.js";
import { practiceHomeRows } from "./practice.js";
import { pilotHomeRows } from "./pilot.js";
import { resumeItems } from "./scorerHome.js";
import { nowItems } from "./scorerDay.js";

/**
 * The pad's saved fixture logs and its outbox, and the Pilot and Practice stores. The stores hand over each match's
 * board and title, never its log or a name (review S6).
 */
export async function readPhone() {
  const [d, p, q] = await Promise.all([
    deviceMatches().catch(() => ({ ok: false, saved: [], pending: new Map(), outbox: null })),
    pilotHomeRows().then((rows) => ({ ok: true, rows })).catch(() => ({ ok: false, rows: [] })),
    practiceHomeRows().then((rows) => ({ ok: true, rows })).catch(() => ({ ok: false, rows: [] })),
  ]);
  return { ...d, pilots: p.rows, practices: q.rows, storesOk: p.ok && q.ok };
}

/**
 * What this phone is part-way through, newest save first.
 * @param {Pick<Awaited<ReturnType<typeof readPhone>>, "saved" | "pending" | "outbox" | "pilots" | "practices">} phone
 * @param {any[] | null} serverMatches  the fixture read's rows, or null when it did not answer (or nobody is signed in to ask)
 */
export function phoneItems(phone, serverMatches) {
  return nowItems({ fixtures: resumeItems({ saved: phone.saved, pending: phone.pending, serverMatches }),
    pilots: phone.pilots, practices: phone.practices, pending: phone.outbox?.pending ?? null, held: phone.outbox?.held ?? null });
}
