/**
 * Bring something into view on a page still being drawn, and keep it there
 * until the person takes over. One scroll is not enough: the header and the
 * reads above it keep arriving, and each pushes it back under the fold. So the
 * scroll repeats whenever a watched part changes height, for `ms` at most, and
 * lets go the moment the person scrolls, touches, presses a key or moves focus.
 * Instant, never smooth: a correction that animates is a second movement, and
 * that keeps prefers-reduced-motion honoured without asking.
 *
 * The caller lets go too, when what it asked for is no longer on show.
 *
 * @param {() => Element | null} find  what to bring into view, looked up each time (it may be drawn later)
 * @param {Iterable<Element>} watched  the parts of the page whose growth moves it
 * @param {number} [ms]
 * @returns {() => void} let go (safe to call twice)
 */
export function holdInView(find, watched, ms = 8000) {
  const bring = () => find()?.scrollIntoView({ block: "start", behavior: "instant" });
  bring();
  const watch = typeof ResizeObserver === "function" ? new ResizeObserver(bring) : null;
  for (const el of watched) watch?.observe(el);
  const stop = () => {
    watch?.disconnect();
    clearTimeout(timer);
    for (const e of HAND) window.removeEventListener(e, stop, true);
    document.removeEventListener("focusin", moved, true);
  };
  // A screen reader moves focus with no key or touch the page can hear. Focus on what holds the thing (the page
  // itself, focused by the shell on arriving) is not the person going elsewhere.
  const moved = (/** @type {FocusEvent} */ e) => {
    const on = /** @type {Element} */ (e.target);
    if (on.id !== "os-content" && !on.contains(find() ?? document.body)) stop();
  };
  document.addEventListener("focusin", moved, true);
  const timer = setTimeout(stop, ms);
  for (const e of HAND) window.addEventListener(e, stop, { capture: true, passive: true });
  return stop;
}

// A hand on the page: any of these means the person is steering.
const HAND = ["wheel", "touchstart", "pointerdown", "keydown"];
