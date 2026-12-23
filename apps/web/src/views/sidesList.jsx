/**
 * A SCHOOL'S SIDES, at the head of the Team home (Stitch slice 30): one row a side, his own first, each saying its
 * season's record and the match it is playing, and opening that side's own page (views/TeamPage.jsx).
 *
 * The sides are the ones the roster read holds at this school, so a reader sees no side he does not already see in
 * the switch below. Each record is `side_season`'s, the team page's own read, asked for only the rows on show and a
 * few at a time; the live match is the `matches` read's, worded as the match card words it. Team-level: no child.
 *
 * On a phone a person who holds a side sees his own, and the rest behind one button, so the next fixture's answers
 * stay near the top (slice 20). From 768px every side is drawn.
 */
import { useEffect, useMemo, useState } from "react";
import { T } from "../design/tokens.js";
import { readLive, useLive } from "../lib/live.js";
import { cardModel } from "../lib/matchCard.js";
import { sidesOf } from "../lib/matchCentre.js";
import { useLiveFolds } from "../lib/liveFolds.js";
import { seasonOptions, seasonPoints } from "../lib/sideSeason.js";
import { endOfSide, liveOfSide, sideRecord, sidesFirst } from "../lib/teamPage.js";
import { teamsOf } from "../lib/teamContext.js";
import { useMedia } from "../ui/useMedia.js";

/** How many seasons are read at once: a big school's list never fires a dozen reads together. */
const AT_ONCE = 4;

/**
 * Each side's season, by code: the rows, null for a read that failed, absent while it is on its way.
 * @param {string} school  @param {string[]} codes  @param {number} nonce  bumped to ask again for the ones that failed
 */
function useSeasons(school, codes, nonce) {
  const [got, setGot] = useState(/** @type {Record<string, any[] | null>} */ ({}));
  const key = codes.join("|");
  useEffect(() => {
    let off = false;
    const waiting = key.split("|").filter((c) => c && !got[c]);
    if (nonce) setGot((g) => Object.fromEntries(Object.entries(g).filter(([, v]) => v)));
    const next = async () => {
      const code = waiting.shift();
      if (!code) return;
      const rows = await readLive("side_season", { schoolId: school, teamCode: code }, { fresh: nonce > 0 });
      if (off) return;
      setGot((g) => ({ ...g, [code]: rows }));
      next();
    };
    for (let i = 0; i < AT_ONCE; i++) next();
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [school, key, nonce]);
  return got;
}

/** @param {{ role: string, school: string, players: any[], held: string[], onOpenTeam: (school: string, code: string) => void }} p */
export function SidesList({ role, school, players, held, onOpenTeam }) {
  const wide = useMedia("(min-width: 768px)");
  const [opened, setOpened] = useState(false);
  const [nonce, setNonce] = useState(0);
  const { rows: matches } = useLive("matches", role);
  const sides = useMemo(() => teamsOf(players.filter((p) => p.school === school)), [players, school]);
  const { first, rest } = sidesFirst(sides, held);
  const foldable = !wide && first.length > 0 && rest.length > 0;
  const shown = foldable && !opened ? first : [...first, ...rest];
  const seasons = useSeasons(school, shown, nonce);
  const live = Object.fromEntries(shown.map((c) => [c, liveOfSide(matches, school, c)[0] ?? null]));
  const folds = useLiveFolds([...new Set(shown.map((c) => live[c]?.id).filter(Boolean))]);
  const failed = shown.some((c) => seasons[c] === null);
  if (!sides.length) return null;

  const quiet = { ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: 0 };
  const said = (/** @type {string} */ c) => {
    const rows = seasons[c];
    if (rows === undefined) return "Reading its season…";
    if (rows === null) return "Couldn't load its season";
    const { open } = seasonOptions(rows);
    const r = sideRecord(seasonPoints(rows, open));
    return r.words ? `${r.words} · ${open}, from ${r.played} completed` : "No completed match that this account can read";
  };
  const playing = (/** @type {string} */ c) => {
    const m = live[c];
    if (!m) return null;
    const card = cardModel({ match: m, fold: folds[m.id] ?? null });
    const other = sidesOf(m)[endOfSide(m, school, c) === "home" ? "away" : "home"].full;
    return { kind: card.state.kind, text: `${card.state.words} v ${other}` };
  };
  const button = { minHeight: "44px", padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, border: `1px solid ${T.line.strong}`, background: "transparent",
    cursor: "pointer", ...T.role.control, fontWeight: 600, color: T.content.primary };

  return (
    <section data-testid="sides-list" aria-labelledby="sides-list-h" style={{ display: "grid", gap: T.space.sm }}>
      <h2 id="sides-list-h" style={{ ...T.role.title.md, color: T.content.primary, margin: 0 }}>Sides</h2>
      <ul id="sides-list-rows" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: T.space.sm, gridTemplateColumns: "repeat(auto-fill,minmax(min(100%,300px),1fr))" }}>
        {shown.map((c) => {
          const now = playing(c);
          return (
            <li key={c}>
              <button type="button" className="pressBtn os-state" data-testid={`sides-list-${c}`} data-held={first.includes(c) ? "true" : undefined} onClick={() => onOpenTeam(school, c)}
                style={{ width: "100%", height: "100%", minHeight: "44px", padding: `${T.space.sm} ${T.space.md}`, display: "flex", alignItems: "center", gap: T.space.sm, textAlign: "left", cursor: "pointer",
                  background: T.surface.raised, color: T.content.primary, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md, font: "inherit" }}>
                <span style={{ display: "grid", gap: "2px", flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                  <span style={{ ...T.role.body, fontWeight: 700 }}>{c}{first.includes(c) && <span style={{ fontWeight: 400, color: T.content.secondary }}> · your side</span>}</span>
                  {now && <span data-testid={`sides-list-live-${c}`} data-kind={now.kind} style={{ ...quiet, display: "flex", alignItems: "center", gap: T.space.xs, fontWeight: 600, color: now.kind === "live" ? T.brand.accentText : T.content.primary }}>
                    {now.kind === "live" && <span className="live-dot" aria-hidden="true"/>}<span style={{ minWidth: 0 }}>{now.text}</span></span>}
                  <span data-testid={`sides-list-record-${c}`} style={quiet}>{said(c)}</span>
                </span>
                <span aria-hidden="true">›</span><span className="sr-only">Open its page</span>
              </button>
            </li>
          );
        })}
      </ul>
      {(foldable || failed) && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
          {foldable && <button type="button" className="pressBtn os-state" data-testid="sides-list-all" aria-expanded={opened} aria-controls="sides-list-rows" onClick={() => setOpened((o) => !o)} style={button}>
            {opened ? "Only your side" : `All ${sides.length} sides`}</button>}
          {failed && <button type="button" className="pressBtn os-state" data-testid="sides-list-retry" onClick={() => setNonce((n) => n + 1)} style={button}>Try again</button>}
        </div>
      )}
    </section>
  );
}
