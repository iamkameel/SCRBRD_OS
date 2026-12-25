/**
 * The second sign-in step, said on the wire (db/209).
 *
 * The database works the step's state out once per request, with what the
 * caller holds that it keeps shut (second_step_kept()), and notes each
 * capability the step alone kept shut as the request goes. withPrincipal()
 * (auth.mjs) reads them onto that request's own principal; runAsPrincipal()
 * and runAsUnit() (auth-db.mjs) pass them here; and the answer leaves with them:
 *
 *   scrbrd-second-step: not_set_up | waiting | stale | code | fresh
 *   scrbrd-covered: medical.nature.read,discipline.read   (when any was kept shut)
 *
 * `code`: passed with a printed code, which opens no act; the phone does.
 *
 * So an empty list can say it was covered, whichever route it came from.
 *
 * A READ NAMES WHAT ITS ROUTE COVERS of what the caller holds
 * (second-step-routes.mjs), and never what the records it met noted: the same
 * headers and the same answer for a child with a record and one without. A
 * write, and a refusal, name what the gates noted: a gate is asked before a
 * record is looked for.
 *
 * A refusal goes out as 403 second_step_needed, pass the step and ask again,
 * only when what the route itself asks for is among the covered. A roster row
 * read on the way notes its own fields (FIELDS), and refuses nobody. Any other
 * refusal is a true one, unchanged: what is covered is only ever a capability
 * this person holds, or a record opened to her by name.
 *
 * While the step is on nowhere, or not asked of this person, nothing is noted
 * and nothing here changes an answer.
 *
 * A refusal the database raises as an error (42501: a row policy's WITH CHECK,
 * a RAISE) takes the transaction's settings with it, the note among them. The
 * database says each one in a NOTICE as well, which is not taken back.
 *
 * Kept per request in an AsyncLocalStorage, never in a module variable, so two
 * people's requests side by side cannot read each other's.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { guardedRoute } from "./second-step-routes.mjs";
/** @import { IncomingMessage, ServerResponse } from "node:http" */

export const STATE_HEADER = "scrbrd-second-step";
export const COVERED_HEADER = "scrbrd-covered";

/** covered: noted as shut. kept: held, and shut (second_step_kept()). by: key or code, once passed. @typedef {{ state: string, covered: string[], kept?: string[], by?: string }} SecondStep */

/** A child's fields a list masks one by one: noted in passing, and no route's own question. */
const FIELDS = ["player.identity.read", "player.biometric.read", "medical.nature.read", "medical.details.read", "player.note.read", "wellness.read"];

/** @type {AsyncLocalStorage<{ step: SecondStep | null, get: boolean, path: string, route: import("./second-step-routes.mjs").Guarded | null }>} */
const requests = new AsyncLocalStorage();

/**
 * One transaction's answer, added to what is already known: the capabilities
 * together, and the state that still wants something over one that does not.
 * @param {SecondStep | null | undefined} was @param {SecondStep} now @returns {SecondStep}
 */
export const addStep = (was, now) => ({
  state: was && was.state !== "fresh" ? was.state : now.state,
  covered: [...new Set([...(was?.covered ?? []), ...now.covered])],
  kept: [...new Set([...(was?.kept ?? []), ...(now.kept ?? [])])],
  by: now.by || was?.by || "",
});

/**
 * What the caller's own transaction found, noted for the answer. Only the two
 * that verify the caller's bearer call this: the server acting for somebody
 * else inside a request must not put that person's state on this answer.
 * @param {{ step?: SecondStep }} principal
 */
export function noteStep(principal) {
  const store = requests.getStore();
  if (store && principal.step) store.step = addStep(store.step, principal.step);
}

/** Is this answer a refusal? A module switched off is no question of who asks. @param {number} status @param {unknown} body */
export const isRefusal = (status, body) => {
  const error = /** @type {{ error?: unknown } | null | undefined} */ (body)?.error;
  return error !== "module_disabled" && (status === 403 || status === 404 || error === "not_permitted" || error === "42501");
};

/** Could passing it change this answer? Not passed; or passed, and something is shut still. @param {SecondStep | null | undefined} step */
export const stepWanted = (step) => Boolean(step && (step.state !== "fresh" || step.covered.length));

/**
 * The state and the covered as this request's answer says them; null when the
 * step has nothing to say.
 * @param {boolean} [refused]
 * @returns {{ state: string, covered: string[] } | null}
 */
function said(refused = false) {
  const store = requests.getStore(), step = store?.step;
  if (!store || !step) return null;
  let covered = step.covered;
  if (store.get && !refused) {
    const shut = step.kept ?? [], covers = (store.route?.covers ?? []).filter((c) => (store.route?.byName ? step.state !== "fresh" : shut.includes(c)));
    const missed = step.covered.filter((c) => !covers.includes(c));
    // Said all the same: a list that calls a locked record "none" is the worse mistake.
    if (missed.length) console.error(`second step: GET ${store.path.replace(/[0-9a-f-]{36}/g, ":id")} kept shut ${missed.join(",")}, which second-step-routes.mjs does not name`);
    covered = [...covers, ...missed];
  }
  // Passed, and something is shut still: a printed code opens no act, and a role nobody confirmed opens nothing.
  return { state: step.state === "fresh" && covered.length ? (step.by === "code" ? "code" : "waiting") : step.state, covered };
}

/**
 * The answer as it goes out: second_step_needed where the step, and not a
 * missing right, is what refused. It names nothing else.
 * @param {number} status @param {unknown} body
 * @returns {{ status: number, body: unknown }}
 */
export function stepAnswer(status, body) {
  if (!isRefusal(status, body)) return { status, body };
  return said(true)?.covered.some((c) => !FIELDS.includes(c)) ? { status: 403, body: { error: "second_step_needed" } } : { status, body };
}

/**
 * Serve one request with its own note, its headers set as the answer starts,
 * whoever starts it: JSON, a file, a photo. An answer already started keeps the
 * headers it left with.
 * @param {IncomingMessage} req @param {ServerResponse} res @param {() => Promise<unknown>} serve
 */
export function withStepHeaders(req, res, serve) {
  const get = req.method === "GET", path = (req.url ?? "").split("?")[0];
  const store = { step: /** @type {SecondStep | null} */ (null), get, path, route: get ? guardedRoute(path) : null };
  const start = /** @type {(...args: any[]) => ServerResponse} */ (res.writeHead.bind(res));
  res.writeHead = /** @type {any} */ ((/** @type {number} */ status, /** @type {any[]} */ ...rest) => {
    const step = res.headersSent ? null : requests.run(store, () => said(status === 403 || status === 404));
    if (!step) return start(status, ...rest);
    const headers = rest.length && typeof rest[rest.length - 1] === "object" ? rest.pop() : {};
    return start(status, ...rest, {
      ...headers,
      [STATE_HEADER]: step.state,
      ...(step.covered.length ? { [COVERED_HEADER]: step.covered.join(",") } : {}),
      // A page on another origin reads a header only if it is named here.
      "access-control-expose-headers": [headers["access-control-expose-headers"], STATE_HEADER, COVERED_HEADER].filter(Boolean).join(", "),
    });
  });
  return requests.run(store, serve);
}
