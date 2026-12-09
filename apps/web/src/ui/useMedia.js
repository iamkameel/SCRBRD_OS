import { useEffect, useState } from "react";

/**
 * Does the screen match `query` now? Answered again as it changes (a phone
 * turned, a window narrowed). Without matchMedia (a test, a server) it is
 * false: the wide layout, which draws every column.
 * @param {string} query  a CSS media query
 */
export function useMedia(query) {
  const [on, setOn] = useState(() => typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mq = window.matchMedia(query);
    const fn = () => setOn(mq.matches);
    fn();
    mq.addEventListener?.("change", fn);
    return () => mq.removeEventListener?.("change", fn);
  }, [query]);
  return on;
}
