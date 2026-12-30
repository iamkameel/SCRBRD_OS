/**
 * The server's clock, as this page last heard it (the Date on any answer): with a signal it is the server that says
 * whether a pad is open, so a phone whose clock is wrong is not told the wrong thing. Nothing is kept: a page opened
 * with no signal has only the phone's own clock.
 */
let skew = 0;
/** @param {Headers | null | undefined} headers  @param {number} [here] */
export function heardClock(headers, here = Date.now()) {
  const at = Date.parse(headers?.get?.("date") ?? "");
  // The header is whole seconds, and the answer took a moment: a phone within five seconds is right.
  if (Number.isFinite(at)) skew = Math.abs(at - here) < 5000 ? 0 : at - here;
}
export const clockNow = () => Date.now() + skew;
