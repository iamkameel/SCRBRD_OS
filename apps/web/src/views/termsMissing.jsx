import { NEEDED, isCovered } from "../lib/secondStep.js";
import { Covered } from "../ui/covered.jsx";
import { useState } from "react";
import { D, T } from "../design/tokens.js";
import { requestFix } from "../lib/fixNote.js";
import { useLive } from "../lib/live.js";
import { schoolsWhere } from "../lib/session.js";
import { couldNotRead } from "../lib/readState.js";
import { TERMS_SHOWN, termsGroups } from "../lib/termsMissing.js";

// Read at render, never at import: the tokens follow the theme.
const sub = () => ({ ...T.role.body, color: T.content.secondary, margin: 0 });

/** @param {{ children: any, onClick: () => void } & Record<string, any>} p */
function Act({ children, ...rest }) {
  return (
    <button type="button" className="pressBtn os-state" {...rest}
      style={{ minHeight: `${T.floor.target}px`, padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, cursor: "pointer",
        border: `1px solid ${T.line.strong}`, background: "transparent", color: T.content.primary, ...T.role.control, fontWeight: 600 }}>{children}</button>
  );
}

/** One group: what is missing, what to do, and the boys, each with the door to where it is done. */
function Group({ g, onDoor }) {
  const [all, setAll] = useState(false);
  const shown = all ? g.boys : g.boys.slice(0, TERMS_SHOWN);
  return (
    <section data-testid={`terms-missing-${g.id}`} data-count={g.boys.length} aria-labelledby={`terms-missing-${g.id}-h`} style={{ display: "grid", gap: T.space.xs, marginTop: T.space.md }}>
      <h3 id={`terms-missing-${g.id}-h`} style={{ ...T.role.body, fontWeight: 700, color: T.content.primary, margin: 0 }}>{g.title} · {g.boys.length}</h3>
      <p style={sub()}>{g.next}</p>
      <ul style={{ margin: 0, padding: 0, display: "grid", gap: T.space.xs }}>
        {shown.map((b) => (
          <li key={b.id} data-testid="terms-missing-boy" data-player={b.id} style={{ listStyle: "none", display: "flex", gap: T.space.sm, alignItems: "center",
            justifyContent: "space-between", flexWrap: "wrap", padding: `${T.space.xs} 0`, borderTop: `1px solid ${T.line.subtle}` }}>
            <span style={{ ...T.role.body, color: T.content.primary, flex: "1 1 160px", minWidth: 0, overflowWrap: "anywhere" }}>
              {b.name}{b.team ? <span style={{ color: T.content.secondary }}> · {b.team}</span> : null}
              {b.tookBack ? <span style={{ color: T.content.secondary }}> · agreed, then withdrew</span> : null}
            </span>
            {onDoor && <Act data-testid="terms-missing-door" aria-label={`${g.door}: ${b.name}`} onClick={() => onDoor(b)}>{g.door}</Act>}
          </li>
        ))}
      </ul>
      {shown.length < g.boys.length && <div><Act data-testid={`terms-missing-${g.id}-all`} onClick={() => setAll(true)}>Show all {g.boys.length}</Act></div>}
    </section>
  );
}

/** One school's list. Nothing is asked until it is opened: the read names children, and is logged. */
function SchoolMissing({ role, school, named, onOpenPlayer, onList }) {
  const [open, setOpen] = useState(false);
  const [nonce, setNonce] = useState(0);
  const read = useLive(open ? "guardian_terms_missing" : null, role, nonce, { schoolId: school.id });
  const groups = termsGroups(read.rows);
  const openLinks = (b) => {
    requestFix({ page: "profiles", find: ['[data-testid="player-page-edit-profile"]'], click: true, then: ['[data-testid="guardian-links"]'] });
    onOpenPlayer(b.id);
  };
  const doorOf = (id) => (id === "link" ? (b) => onList({ school: school.id, playerId: b.id, name: b.name }) : onOpenPlayer ? openLinks : null);
  return (
    <div data-testid="terms-missing-school" data-school={school.id} style={{ marginTop: T.space.sm }}>
      <Act data-testid="terms-missing-open" data-school={school.id} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? "Hide the list" : "Show who is missing"}{named ? ` · ${school.name}` : ""}
      </Act>
      {open && read.loading && <p role="status" style={{ ...sub(), marginTop: T.space.sm }}>Reading the list…</p>}
      {open && !read.loading && (read.error === NEEDED || isCovered(read)) && <Covered step={read.step} compact onRetry={() => setNonce((n) => n + 1)} testId="terms-missing-covered"/>}
      {open && !read.loading && read.error && read.error !== NEEDED && (
        <div data-testid="terms-missing-unread" style={{ marginTop: T.space.sm, display: "grid", gap: T.space.sm }}>
          <p role="alert" style={{ ...sub(), color: T.content.primary }}>{couldNotRead("the list")}.</p>
          <div><Act data-testid="terms-missing-retry" onClick={() => setNonce((n) => n + 1)}>Try again</Act></div>
        </div>
      )}
      {open && !read.loading && !read.error && !isCovered(read) && groups.length === 0 && (
        <p role="status" data-testid="terms-missing-none" style={{ ...sub(), marginTop: T.space.sm }}>Nobody is missing: no boy under 18 at the school is without a guardian who has agreed to the terms.</p>
      )}
      {open && !read.loading && !read.error && groups.map((g) => <Group key={g.id} g={g} onDoor={doorOf(g.id)}/>)}
    </div>
  );
}

/**
 * THE BOYS WHOSE GUARDIAN HAS NOT AGREED (Kameel, 23 Dec 2026), above the
 * family list, where the office already links parents. Today's "Guardians
 * agreed" tile lands here and opens it. By what the office does next: a boy
 * with nobody linked goes into the family list's first empty row; one with a
 * link opens his page at his guardian links, where it is verified or a signed
 * form recorded. Nothing here decides or writes.
 *
 * @param {{ role: string, onOpenPlayer: ((id: string) => void) | null, onList: (boy: { school: string, playerId: string, name: string }) => void }} p
 */
export function TermsMissingPanel({ role, onOpenPlayer, onList }) {
  const schools = schoolsWhere("guardian.link.manage");
  if (schools.length === 0) return null;
  return (
    <section data-testid="terms-missing" aria-labelledby="terms-missing-h"
      style={{ marginBottom: T.space.lg, padding: T.space.lg, borderRadius: T.radius.lg, border: `1px solid ${T.line.normal}`, background: D.surf1 }}>
      <h2 id="terms-missing-h" style={{ margin: 0, fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: T.content.primary }}>Guardians still to agree</h2>
      <p style={{ ...sub(), margin: `${T.space.xs} 0 0`, maxWidth: "62ch" }}>
        Every boy under 18 needs a guardian who has agreed to the school&apos;s terms. This lists the boys without one, by what to do next. Each time it is opened, the access log says so.
      </p>
      {schools.map((s) => <SchoolMissing key={s.id} role={role} school={s} named={schools.length > 1} onOpenPlayer={onOpenPlayer} onList={onList}/>)}
    </section>
  );
}
