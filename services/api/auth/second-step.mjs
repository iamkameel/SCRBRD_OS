/**
 * The second sign-in step, said on the wire (db/209).
 *
 * The database works the step's state out once per request and notes each
 * capability the step alone kept shut. withPrincipal() (auth.mjs) reads both
 * onto that request's own principal; runAsPrincipal() and runAsUnit()
 * (auth-db.mjs) pass them here; and the answer leaves with them:
 *
 *   scrbrd-second-step: not_set_up | waiting | stale | fresh
 *   scrbrd-covered: medical.nature.read,discipline.read   (when any was kept shut)
 *
 * So an empty list can say it was covered, whichever route it came from. A
 * refusal with something covered goes out as 403 second_step_needed: pass the
 * step and ask again. With nothing covered it is a true refusal, unchanged:
 * what is covered is only ever a capability this person holds.
 *
 * While the step is on nowhere, or not asked of this person, nothing is noted
 * and nothing here changes an answer.
 *
 * NOT YET SAID: a refusal the database raises as an error (42501: a row
 * policy's WITH CHECK, a RAISE). The error takes the transaction's settings
 * with it, the note among them, so it goes out as not_permitted, with the state
 * header and nothing covered. The database has to send that note another way.
 *
 * Kept per request in an AsyncLocalStorage, never in a module variable, so two
 * people's requests side by side cannot read each other's.
 */
import { AsyncLocalStorage } from "node:async_hooks";
/** @import { ServerResponse } from "node:http" */

export const STATE_HEADER = "scrbrd-second-step";
export const COVERED_HEADER = "scrbrd-covered";

/** @typedef {{ state: string, covered: string[] }} SecondStep */

/** @type {AsyncLocalStorage<{ step: SecondStep | null }>} */
const requests = new AsyncLocalStorage();

/**
 * One transaction's answer, added to what is already known: the capabilities
 * together, and the state that still wants something over one that does not.
 * @param {SecondStep | null | undefined} was @param {SecondStep} now @returns {SecondStep}
 */
export const addStep = (was, now) => ({
  state: was && was.state !== "fresh" ? was.state : now.state,
  covered: [...new Set([...(was?.covered ?? []), ...now.covered])],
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

/** Is this answer a refusal? @param {number} status @param {unknown} body */
export const isRefusal = (status, body) => {
  const error = /** @type {{ error?: unknown } | null | undefined} */ (body)?.error;
  return status === 403 || status === 404 || error === "not_permitted" || error === "42501";
};

/** Is the step still to be passed? @param {SecondStep | null | undefined} step */
export const stepWanted = (step) => Boolean(step && step.state !== "fresh");

/**
 * The answer as it goes out: second_step_needed where the step, and not a
 * missing right, is what refused. It names nothing else.
 * @param {number} status @param {unknown} body
 * @returns {{ status: number, body: unknown }}
 */
export function stepAnswer(status, body) {
  const step = requests.getStore()?.step;
  return stepWanted(step) && step?.covered.length && isRefusal(status, body)
    ? { status: 403, body: { error: "second_step_needed" } } : { status, body };
}

/**
 * Serve one request with its own note, its headers set as the answer starts,
 * whoever starts it: JSON, a file, a photo. An answer already started keeps the
 * headers it left with.
 * @param {ServerResponse} res @param {() => Promise<unknown>} serve
 */
export function withStepHeaders(res, serve) {
  /** @type {{ step: SecondStep | null }} */
  const store = { step: null };
  const start = /** @type {(...args: any[]) => ServerResponse} */ (res.writeHead.bind(res));
  res.writeHead = /** @type {any} */ ((/** @type {number} */ status, /** @type {any[]} */ ...rest) => {
    const { step } = store;
    if (!step || res.headersSent) return start(status, ...rest);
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
