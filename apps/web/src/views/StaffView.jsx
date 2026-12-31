
import { useId, useState } from "react";
import { ROLES } from "../design/roles.js";
import { D, T } from "../design/tokens.js";
import { humanDate } from "../lib/format.js";
import { rolesPresent, staffFrom } from "../lib/staff.js";
import { Icon } from "../ui/icons.jsx";
import { Avatar, Badge, Card, EmptyState, SectionHeader } from "../ui/primitives.jsx";
import { useLive, useRows } from "../lib/live.js";
import { holdsCapability } from "../rbac/index.js";
import { useMedia } from "../ui/useMedia.js";
import { PHONE_TABLE_QUERY } from "../lib/wideTable.js";
import { ClearanceRegister } from "./staff/Clearances.jsx";
import { canImport } from "./importer.jsx";
import { holdJump } from "../lib/fixNote.js";

// ══════════════════════════════════════════════════════
//  STAFF VIEW — the school's staff, from its role assignments
// ══════════════════════════════════════════════════════
/** The top of the page's way down to Import, which is under the accounts. Scrolls there and takes focus with it. */
function toImport() {
  const el = /** @type {HTMLElement | null} */ (document.querySelector('[data-testid="import-panel"]'));
  if (!el) return;
  el.setAttribute("tabindex", "-1");
  const still = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
  el.focus({ preventScroll: true });
  holdJump(el, still);
}

function StaffView({ role }) {
  // The school's own staff are the people who hold a staff role there: the
  // `users` and `assignments` reads Settings → People uses, through the same
  // choke point (row-scoped and column-masked for this principal). The old
  // `staff` and `coach` tables are not read: nothing writes them (lib/staff.js).
  const [nonce, setNonce] = useState(0);
  const accounts = useLive("users", role, nonce);
  const appointments = useLive("assignments", role, nonce);
  // The clearance register, for the reader's own school. Empty for anybody
  // the server did not hand it to, and the panel is not drawn: whether the
  // office may see who is unchecked is decided in clearance_register(), and
  // this screen only draws the answer.
  const [checked, setChecked] = useState(0);
  const REGISTER = useRows("clearance_register", role, checked);
  // Accounts is drawn below only for whoever may use it (Settings' People part); anybody else is told who does.
  const adds = holdsCapability(role, "user.role.assign") || holdsCapability(role, "user.invite");
  const [filter, setFilter] = useState("all");
  const [selId, setSelId]   = useState(null);
  // A phone opens on who there is something to chase, and a search: everybody else is one tap away.
  const phone = useMedia(PHONE_TABLE_QUERY);
  const [everyone, setEveryone] = useState(false);
  const [find, setFind] = useState("");
  const named = (/** @type {string} */ name) => String(name).toLowerCase().includes(find.trim().toLowerCase());
  const findId = useId();

  const today = new Date().toLocaleDateString("en-CA");
  const STAFF = staffFrom(accounts.rows, appointments.rows, today);
  const present = rolesPresent(STAFF).sort((a, b) => (ROLES[a]?.label ?? a).localeCompare(ROLES[b]?.label ?? b));
  const filtered = STAFF.filter((s) => (filter === "all" || s.roles.some((r) => r.role === filter)) && named(s.name));
  const folded = phone && !everyone && filter === "all" && !find.trim() && STAFF.length > 0;
  const sel = STAFF.find((s) => s.id === selId) ?? null;
  const loading = accounts.loading || appointments.loading;
  const failed = !!accounts.error;
  const label = (r) => ROLES[r]?.label ?? r;
  const colour = (r) => ROLES[r]?.color ?? T.content.secondary;

  const chip = (on, c) => ({
    minHeight: `${T.floor.target}px`, padding: `0 ${T.space.lg}`, borderRadius: T.radius.pill, cursor: "pointer",
    border: `1px solid ${on ? c : T.line.normal}`, background: on ? c + "22" : "transparent",
    color: on ? T.content.primary : T.content.secondary, ...T.role.body, fontWeight: on ? 700 : 500,
  });
  const roleBadge = (r) => (
    <Badge key={r.key} color={colour(r.role)} data-testid="staff-role" data-role={r.role}>
      {label(r.role)}{r.team ? ` · ${r.team}` : ""}{r.state === "paused" ? " · paused" : ""}
    </Badge>
  );

  return (
    <div className="os-page" data-testid="staff-view">
      {/* The way to Import sits on the title's line, so it costs the page no height. */}
      <div style={{ position: "relative" }}>
        <SectionHeader title="Staff" sub="Everyone at the school who holds a staff role" color={D.cyan}/>
        {canImport(role) && (
          <button type="button" onClick={toImport} data-testid="staff-to-import"
            style={{ position: "absolute", top: "-12px", right: 0, display: "inline-flex", alignItems: "center", minHeight: `${T.floor.target}px`, padding: 0,
              background: "none", border: "none", cursor: "pointer", fontFamily: T.type.body, fontSize: "14px", fontWeight: 600, color: T.brand.accentText, textDecoration: "underline" }}>
            Import from a spreadsheet
          </button>
        )}
      </div>
      <p data-testid="staff-source" style={{ ...T.role.body, color: T.content.secondary, margin: `0 0 ${T.space.lg}`, maxWidth: "72ch" }}>
        These are the jobs people hold at the school.{" "}
        {adds ? "To add someone, or to give them another role, use Accounts, below." : "The office adds people and gives them their roles."}
      </p>

      {STAFF.length > 1 && (
        <div style={{ marginBottom: T.space.xl, maxWidth: "420px" }}>
          <label htmlFor={findId} style={{ ...T.role.label, color: T.content.secondary, display: "block", marginBottom: T.space.xs }}>Find somebody on the staff</label>
          <input id={findId} type="search" value={find} onChange={(e) => { setFind(e.target.value); setSelId(null); }} autoComplete="off" data-testid="staff-find"
                 style={{ width: "100%", boxSizing: "border-box", minHeight: `${T.floor.target}px`, padding: `0 ${T.space.md}`, borderRadius: T.radius.md,
                          border: `1px solid ${T.line.normal}`, background: T.surface.raised, color: T.content.primary, ...T.role.body, fontSize: "16px" }}/>
        </div>
      )}

      {REGISTER.length > 0 && <ClearanceRegister rows={REGISTER.filter((r) => named(r.name))} role={role} fold={phone} found={!!find.trim()} onDone={() => setChecked((n) => n + 1)}/>}

      {/* Under the register: who there is something to chase comes first, and these sort the list below them. */}
      {present.length > 1 && (
        <div role="group" aria-label="Filter by role" style={{ display: "flex", gap: T.space.sm, marginBottom: T.space.xl, flexWrap: "wrap" }}>
          {["all", ...present].map((f) => (
            <button key={f} type="button" onClick={() => { setFilter(f); setSelId(null); }} className="pressBtn" aria-pressed={filter === f}
                    data-testid={`staff-filter-${f}`} style={chip(filter === f, f === "all" ? T.content.secondary : colour(f))}>
              {f === "all" ? "Everyone" : label(f)}
            </button>
          ))}
        </div>
      )}

      {failed ? (
        <Card sx={{ padding: T.space.lg }}><EmptyState error={true} what="the staff" onRetry={() => setNonce((n) => n + 1)}/></Card>
      ) : loading && STAFF.length === 0 ? (
        <Card sx={{ padding: T.space.lg }}><EmptyState loading what="the staff"/></Card>
      ) : folded ? (
        <button type="button" onClick={() => setEveryone(true)} className="pressBtn" data-testid="staff-everyone" style={chip(false, T.content.secondary)}>
          Show everybody on the staff ({STAFF.length})
        </button>
      ) : filtered.length === 0 ? (
        <Card sx={{ padding: T.space.lg }}>
          <div data-testid="staff-none" style={{ ...T.role.body, color: T.content.secondary }}>
            {STAFF.length === 0 ? (adds ? "No one holds a staff role at this school yet. Add people under Accounts, below." : "No one holds a staff role at this school yet. The office adds them.") : find.trim() ? "Nobody on the staff has that name." : "No one holds that role."}
          </div>
        </Card>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: sel ? "minmax(0,1fr) minmax(0,360px)" : "1fr", gap: T.space.lg, alignItems: "start" }}>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(250px,1fr))", gap: T.space.md }}>
            {filtered.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => setSelId(sel?.id === s.id ? null : s.id)} className="pressBtn" aria-pressed={sel?.id === s.id}
                        data-testid="staff-card" data-email={s.email ?? ""}
                        style={{ width: "100%", minHeight: `${T.floor.target}px`, textAlign: "left", cursor: "pointer", padding: T.space.lg,
                                 borderRadius: T.radius.md, background: sel?.id === s.id ? colour(s.roles[0].role) + "10" : T.surface.raised,
                                 border: `1px solid ${sel?.id === s.id ? colour(s.roles[0].role) : T.line.normal}`, color: T.content.primary }}>
                  <span style={{ display: "flex", gap: T.space.md, alignItems: "center", marginBottom: T.space.sm }}>
                    <Avatar name={s.name} size={44} color={colour(s.roles[0].role)}/>
                    <span style={{ ...T.role.body, fontWeight: 700 }} data-testid="staff-name">{s.name}</span>
                  </span>
                  <span style={{ display: "flex", gap: T.space.xs, flexWrap: "wrap" }}>{s.roles.map(roleBadge)}</span>
                  {s.stops.map((x) => <span key={x} data-testid="work-stopped-since" style={{ display: "block", marginTop: T.space.sm, ...T.role.body, fontSize: "13px", fontWeight: 700 }}>{x}</span>)}
                </button>
              </li>
            ))}
          </ul>

          {sel && (
            <Card sx={{ padding: T.space.lg }} data-testid="staff-detail">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: T.space.md, marginBottom: T.space.md }}>
                <div style={{ display: "flex", gap: T.space.md, alignItems: "center" }}>
                  <Avatar name={sel.name} size={48} color={colour(sel.roles[0].role)}/>
                  <div style={{ ...T.role.title.md, color: T.content.primary }}>{sel.name}</div>
                </div>
                <button type="button" onClick={() => setSelId(null)} className="pressBtn" data-testid="staff-close"
                        style={{ minHeight: `${T.floor.target}px`, minWidth: `${T.floor.target}px`, background: "none", border: "none", cursor: "pointer", color: T.content.secondary, ...T.role.body }}>
                  Close
                </button>
              </div>
              <div style={{ display: "flex", gap: T.space.xs, flexWrap: "wrap", marginBottom: T.space.md }}>{sel.roles.map(roleBadge)}</div>
              {sel.stops.map((x) => <p key={x} style={{ ...T.role.body, fontWeight: 700, color: T.content.primary, margin: `0 0 ${T.space.md}` }}>{x}</p>)}
              <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "auto 1fr", gap: `${T.space.xs} ${T.space.lg}`, ...T.role.body }}>
                <dt style={{ color: T.content.secondary }}>Email</dt>
                <dd style={{ margin: 0, color: T.content.primary, wordBreak: "break-all" }}>{sel.email ?? "Not shown to you"}</dd>
                {sel.teams.length > 0 && <><dt style={{ color: T.content.secondary }}>Sides</dt><dd style={{ margin: 0, color: T.content.primary }}>{sel.teams.join(", ")}</dd></>}
                <dt style={{ color: T.content.secondary }}>Signed in</dt>
                <dd style={{ margin: 0, color: T.content.primary }}>{sel.lastSeen ? humanDate(String(sel.lastSeen).slice(0, 10)) : "Never"}</dd>
              </dl>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

export { StaffView };
