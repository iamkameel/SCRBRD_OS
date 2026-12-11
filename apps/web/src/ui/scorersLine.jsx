/**
 * The "Scorers" line (docs/design/SCORER_MISSING.md §3, D2): one derived line,
 * the same words everywhere, never a step to tick and never blocking anything.
 * Text with an icon, never colour alone. The server says the line
 * (readScorers() below); a reader it gives none sees nothing here.
 */
import { useEffect, useState } from "react";
import { T } from "../design/tokens.js";
import { Icon } from "./icons.jsx";
import { api, signedIn } from "../lib/api.js";
import { scorersWords } from "../lib/scorers.js";

/**
 * The line read for one fixture (GET /api/matches/:id/scorers), or null where the server gives this reader
 * none (403) or cannot be reached: a screen without the line is the screen as it was. @param {string} matchId
 */
export async function readScorers(matchId) {
  if (!matchId || !signedIn()) return null;
  try { return await api(`/api/matches/${matchId}/scorers`, { timeoutMs: 8000 }); }
  catch { return null; }
}

/**
 * The line for one fixture, read once when `on`, and again each minute while
 * the screen is open (it changes at the start, and when a book opens).
 * @param {string | null | undefined} matchId @param {boolean} on
 */
export function useScorers(matchId, on) {
  const [data, setData] = useState(/** @type {any} */ (null));
  useEffect(() => {
    if (!on || !matchId) { setData(null); return undefined; }
    let gone = false;
    const read = () => readScorers(matchId).then((r) => { if (!gone) setData(r); });
    read();
    const t = setInterval(read, 60_000);
    return () => { gone = true; clearInterval(t); };
  }, [matchId, on]);
  return data;
}

/**
 * @param {{words?: string | null, line?: string | null, testid?: string, quiet?: boolean}} p
 *   `words` wins over `line` (a screen with its own wording, the pad's)
 */
export function ScorersLine({ words = null, line = null, testid = "scorers-line", quiet = true }) {
  const said = words ?? scorersWords(line);
  if (!said) return null;
  const paper = line === "nobody";
  return (
    <p data-testid={testid} data-line={line ?? ""} role="status"
      style={{ ...T.role.body, fontSize: "13px", lineHeight: 1.45, margin: 0, display: "flex", gap: T.space.xs, alignItems: "flex-start",
        color: quiet && !paper ? T.content.secondary : T.content.primary, overflowWrap: "anywhere" }}>
      <span aria-hidden="true" style={{ flex: "0 0 auto", display: "inline-flex", paddingTop: "1px" }}><Icon name={paper ? "scorebook" : "users"}/></span>
      <span>{said}</span>
    </p>
  );
}
