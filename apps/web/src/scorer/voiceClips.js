/**
 * Which recordings say a line (SCRBRD-043). ballTalk.js is the only source of
 * the words; this reads its sentences and finds the pieces that make them:
 *
 *   "Four. Sixty-two for two."  ->  [["four."], ["sixty-two", "for two."]]
 *
 * The recordings are listed in tools/pad-voice/clips.mjs. A piece that has a
 * full stop only ever ends a sentence; a number has none and can end one too.
 * The longest piece first, so the joins are few.
 */

/** The pieces that say `rest`, or null. @param {string} rest  @param {(piece: string) => boolean} has  @returns {string[] | null} */
function pieces(rest, has) {
  if (has(rest)) return [rest];
  if (has(rest.replace(/\.$/, ""))) return [rest.slice(0, -1)];
  for (let at = rest.lastIndexOf(" "); at > 0; at = rest.lastIndexOf(" ", at - 1)) {
    if (!has(rest.slice(0, at))) continue;
    const after = pieces(rest.slice(at + 1), has);
    if (after) return [rest.slice(0, at), ...after];
  }
  return null;
}

/**
 * The clips for a line, a list for each sentence. A sentence the recordings
 * cannot say is left out whole, never said with a hole in it; the test
 * (voice-clips.test.mjs) holds that there is none.
 * @param {string} words  @param {Record<string, unknown>} table  the recordings, by their words
 * @returns {string[][]}
 */
export function clipsFor(words, table) {
  const has = (/** @type {string} */ p) => Object.hasOwn(table, p);
  return words.toLowerCase().split(/(?<=\.) +/).filter(Boolean).map((s) => pieces(s, has)).filter((p) => p !== null);
}
