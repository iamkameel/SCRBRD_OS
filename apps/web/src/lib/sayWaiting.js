import { useEffect } from "react";

/**
 * What a card says to the screen round it, drawn as nothing: whether it holds something for him (true), nothing
 * (false), or is still being read (undefined). Today asks it of "Needs you" and of what SCRBRD asks him, to know
 * whether the day has work in it (docs/design/NEWSFEED.md §5.1).
 * @param {{ waiting: boolean | undefined, to?: ((waiting: boolean | undefined) => void) | null }} p
 */
export function SayWaiting({ waiting, to = null }) {
  useEffect(() => { to?.(waiting); }, [waiting, to]);
  return null;
}
