/**
 * A double tap is one ball. Basic Scoring keeps the run keys up between balls,
 * so a thumb that lands twice on "1" used to be two singles (the three-phase
 * pad's second tap lands on the Shot step and records nothing).
 *
 * A run key pressed within TAP_GAP_MS of a recorded ball is held, not
 * recorded. It is never thrown away in silence: the pad says one ball was
 * recorded and offers "It was another ball", so a scorer catching up, who
 * really did key two in that time, adds it with one tap (pad.jsx HeldTap).
 *
 * A finger is timed. A mouse is not: the browser counts a mouse's double click
 * itself (`detail` 2 and up), and two single clicks are two clicks. Anything
 * that does not say what it was is timed.
 */
export const TAP_GAP_MS = 400;

/**
 * @param {number | null} lastAt  when the last ball was recorded, ms (null: none yet)
 * @param {number} now
 * @param {{pointerType?: string, detail?: number} | null} [press]  the click event
 * @returns {boolean} true: hold it
 */
export function isSecondTap(lastAt, now, press = null) {
  if (lastAt == null) return false;
  const gap = now - lastAt;
  if (gap < 0 || gap >= TAP_GAP_MS) return false;   // a clock put back is no double tap
  if (press?.pointerType === "mouse") return (press.detail ?? 1) > 1;
  return true;
}

/**
 * A tap that lands on a sheet as it opens was meant for the keys it covered:
 * the second half of a double tap on the over's last ball would name a bowler.
 * Ignored for TAP_GAP_MS. A finger is timed, as above; a keyboard's press
 * (`detail` 0) and a mouse's own click are answers.
 * @param {number} openedAt @param {number} now
 * @param {{pointerType?: string, detail?: number} | null} [press]
 * @returns {boolean} true: ignore it
 */
export function landsTooSoon(openedAt, now, press = null) {
  if (press?.detail === 0 && !press.pointerType) return false;
  return isSecondTap(openedAt, now, press);
}
