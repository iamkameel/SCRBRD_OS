import { Suspense, useEffect, useState } from "react";
import { lazyAgain } from "../lib/lazyAgain.jsx";
import { T } from "../design/tokens.js";
import { useNav } from "../lib/features.js";
import { askRows } from "../lib/asks.js";
import { fixFor, requestFix } from "../lib/fixNote.js";
import { readLive } from "../lib/live.js";
import { SayWaiting } from "../lib/sayWaiting.js";
import { BentoCard } from "../ui/surfaces.jsx";

// Two records of one boy, for whoever is the second person (db/243): fetched when it is opened.
const JoinsForMe = lazyAgain(() => import("./recordjoin.jsx").then((m) => ({ default: m.JoinsForMe })));

// A parent who works at the school, for the second person (db/252): the same.
const SecondPerson = lazyAgain(() => import("./secondPerson.jsx").then((m) => ({ default: m.SecondPerson })));
const HomeParent = lazyAgain(() => import("./secondPerson.jsx").then((m) => ({ default: m.HomeParent })));
const SecondPage = lazyAgain(() => import("./secondPerson.jsx").then((m) => ({ default: m.SecondPage })));

/** How many boys a row shows before "Show all". */
const SHOWN = 6;

/**
 * "SCRBRD IS ASKING YOU" (db/238): what the person signed in is owed to do, as
 * the server works it out now (lib/asks.js). Nothing asked draws nothing. A row
 * opens to what to do and the boys it is about; a boy opens his profile, where
 * it is done. A join of two records is answered under its own row. No number is here, and nothing medical.
 * @param {{ role: string, onNav: (page: string) => void, onOpenPlayer?: ((id: string) => void) | null, onHolds?: ((waiting: boolean | undefined) => void) | null }} p
 */
export function AsksMine({ role, onNav, onOpenPlayer = null, onHolds = null }) {
  const [asks, setAsks] = useState(/** @type {any[] | null | undefined} */ (undefined));
  const [open, setOpen] = useState(/** @type {string | null} */ (null));
  const [all, setAll] = useState(false);
  const reach = useNav(role);
  useEffect(() => { let off = false; readLive("asks_mine").then((r) => { if (!off) setAsks(r); }); return () => { off = true; }; }, []);
  const line = { ...T.role.body, color: T.content.secondary, margin: 0, overflowWrap: /** @type {const} */ ("anywhere") };
  const box = { width: "100%", minHeight: `${T.floor.target}px`, padding: `${T.space.sm} ${T.space.md}`, margin: 0, textAlign: /** @type {const} */ ("left"), cursor: "pointer",
    background: "transparent", color: "inherit", font: "inherit", border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md };
  // A read that failed says so: an empty card would say nothing is asked.
  if (asks === null) return <BentoCard level="a" title="SCRBRD is asking you" data-testid="asks-mine" data-state="unread"><SayWaiting waiting to={onHolds}/><p style={line}>Couldn&apos;t load what is asked of you. It is on Notices too.</p></BentoCard>;
  const rows = askRows(asks ?? []);
  if (!rows.length) return <SayWaiting waiting={asks === undefined ? undefined : false} to={onHolds}/>;
  return (
    <BentoCard level="a" title="SCRBRD is asking you" data-testid="asks-mine">
      <SayWaiting waiting to={onHolds}/>
      <ul style={{ margin: 0, padding: 0, display: "grid", gap: T.space.xs }}>
        {rows.map((r) => {
          const on = open === r.key;
          const door = r.door && reach.includes(r.door.page) ? r.door : null;
          const go = door
            ? () => { const f = door.fix ? fixFor(door.fix) : null; if (f) requestFix(f); onNav(door.page); }
            : () => { setOpen(on ? null : r.key); setAll(false); };
          const boys = all ? r.boys : r.boys.slice(0, SHOWN);
          return (
            <li key={r.key} data-testid="ask-row" data-kind={r.kind} style={{ listStyle: "none", display: "grid", gap: T.space.xs }}>
              <button type="button" className="os-state" data-testid={`ask-open-${r.kind}`} onClick={go} aria-expanded={door ? undefined : on}
                style={{ ...box, display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "center", gap: `0 ${T.space.md}` }}>
                <span style={{ minWidth: 0 }}>
                  <span data-testid="ask-fact" style={{ ...line, display: "block", fontWeight: 600, color: T.content.primary }}>{r.fact}</span>
                  {r.under && <span style={{ ...line, display: "block" }}>{r.under}</span>}
                </span>
                <span style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, whiteSpace: "nowrap" }}>{door ? <>{door.label} <span aria-hidden="true">›</span></> : on ? "Close" : r.here ? "Open" : r.boys.length ? "See who" : "What to do"}</span>
              </button>
              {on && !door && (
                <div data-testid="ask-detail" style={{ display: "grid", gap: T.space.xs, padding: `0 0 ${T.space.sm}` }}>
                  <p style={line}>{r.how}</p>
                  {r.here && <Suspense fallback={null}>{r.kind === "link_second" ? <SecondPerson school={r.school}/> : r.kind === "page_second" ? <SecondPage school={r.school}/> : r.kind === "parent_home" ? <HomeParent school={r.school}/> : <JoinsForMe school={r.school}/>}</Suspense>}
                  {boys.map((b) => (onOpenPlayer
                    ? <button key={b.id} type="button" className="os-state" data-testid={`ask-boy-${b.id}`} onClick={() => onOpenPlayer(b.id)} style={{ ...box, ...T.role.body, color: T.content.primary }}>
                        {b.name}{b.team ? ` · ${b.team}` : ""} <span aria-hidden="true">›</span>
                      </button>
                    : <p key={b.id} data-testid={`ask-boy-${b.id}`} style={{ ...line, color: T.content.primary }}>{b.name}{b.team ? ` · ${b.team}` : ""}</p>))}
                  {!all && r.boys.length > SHOWN && <button type="button" className="os-state" data-testid="ask-all" onClick={() => setAll(true)} style={{ ...box, ...T.role.body, textAlign: "center" }}>Show all {r.boys.length}</button>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </BentoCard>
  );
}
