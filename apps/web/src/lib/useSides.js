import { useMemo } from "react";
import { useLive } from "./live.js";
import { sideChoices } from "./schoolSides.js";

/**
 * The choices for a place that picks a side: the school's own list first (db/242), then every code offered before. Nothing
 * read yet, or nothing reached, is the list as it always was.
 * @param {string | null | undefined} school  the school picked for; none, every school he reads
 * @param {(string | null | undefined)[]} [extra]  codes the caller knows of besides: a side on the roster, the one he is in
 */
export function useSideChoices(school, extra = []) {
  const { rows } = useLive("school_sides", "any"), key = extra.filter(Boolean).join("|");
  return useMemo(() => sideChoices(/** @type {any[]} */ (rows), { school, extra: key.split("|") }), [rows, school, key]);
}
