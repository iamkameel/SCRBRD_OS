import { useEffect, useRef } from "react";
import { openAgain } from "../../lib/steps.js";

/**
 * A match or a fixture opened inside a family's or a pupil's own page has no address, so its step says which by ids
 * alone (lib/steps.js `again`), and the page opens it again when he comes back to it: from the fixtures his own read
 * holds, for a child it holds, or not at all.
 */
/** @param {string} kind @param {any} match @param {any} child */
export const againWords = (kind, match, child) => `${kind} ${match.id} ${child.id}`;

/** @param {any[]} matches @param {any[]} kids @param {(match: any, kid: any, kind: string) => void} open */
export function useOpenAgain(matches, kids, open) {
  const was = useRef(openAgain());
  useEffect(() => {
    const [kind, id, kid] = was.current?.split(" ") ?? [];
    if (kind !== "match" && kind !== "fixture") return;
    const m = matches.find((x) => String(x.id) === id), k = kids.find((x) => String(x.id) === kid);
    if (m && k) { was.current = null; open(m, k, kind); }
  });
}
