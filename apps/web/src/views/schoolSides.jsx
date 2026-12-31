import { Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import { lazyAgain } from "../lib/lazyAgain.jsx";
import { compareTeams, teamLabel } from "@scrbrd/policy/teams";
import { ROLES } from "../design/roles.js";
import { D, T, px, textOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { humanDay } from "../lib/format.js";
import { GROUPS, OPEN_FIRST, addedSides, boysWords, byAge, coachWords, codesOf, sideRefused, standsWords } from "../lib/schoolSides.js";
import { StepButton } from "../ui/stepAsk.jsx";

const EnrolModal = lazyAgain(() => import("./enrol.jsx").then((m) => ({ default: m.EnrolModal })));
const IssuedCodeModal = lazyAgain(() => import("./enrol.jsx").then((m) => ({ default: m.IssuedCodeModal })));

const P = () => ({ margin: 0, fontFamily: D.body, fontSize: "14px", lineHeight: 1.5, color: D.textSecondary, overflowWrap: /** @type {const} */ ("anywhere") });
const H = () => ({ margin: 0, fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary });

/**
 * SCHOOL, RECORD, SIDES (db/242): one list by age, each side with how many boys and who coaches it. The office, the
 * director and the principal add several at once, name a coach, retire a side nothing stands on and bring one back. The
 * server says whose list it is: nobody else is drawn anything here but the codes, which the caller passes.
 * @param {{ live: boolean, schoolId: string, role: string, players: any[], onNav?: (page: string) => void, fallback?: import("react").ReactNode }} p
 */
export function SchoolSides({ live, schoolId, role, players, onNav, fallback = null }) {
  const id = useId(), saidRef = useRef(/** @type {HTMLParagraphElement | null} */ (null));
  const [rows, setRows] = useState(/** @type {import("../lib/schoolSides.js").Side[] | null} */ (null)), [read, setRead] = useState(/** @type {"asking" | "ok" | "stale" | "not"} */ ("asking"));
  const [adding, setAdding] = useState(false), [group, setGroup] = useState(GROUPS[0]), [ticked, setTicked] = useState(/** @type {string[]} */ ([])), [more, setMore] = useState(false);
  const [busy, setBusy] = useState(""), [said, setSaid] = useState({ ok: true, text: "" }), [inUse, setInUse] = useState(/** @type {{ code: string, lines: ReturnType<typeof standsWords> } | null} */ (null));
  const [naming, setNaming] = useState(/** @type {string | null} */ (null)), [issued, setIssued] = useState(/** @type {any} */ (null)), [open, setOpen] = useState(/** @type {string | null} */ (null));

  const ask = useCallback(() => api(`/api/schools/${schoolId}/sides`).then((r) => { setRows(r?.may === true ? r.rows ?? [] : null); setRead(r?.may === true ? "ok" : "not"); },
    (e) => setRead((was) => (e?.status ? "not" : was === "ok" || was === "stale" ? "stale" : "not"))), [schoolId]);
  useEffect(() => { if (live) void ask(); }, [live, ask]);

  const tell = (/** @type {boolean} */ ok, /** @type {string} */ text) => { setSaid({ ok, text }); setTimeout(() => saidRef.current?.scrollIntoView?.({ block: "nearest" }), 0); };
  /** @param {string} what @param {() => Promise<string>} f */
  const act = async (what, f) => {
    if (busy) return;
    setBusy(what); setSaid({ ok: true, text: "" }); setInUse(null);
    try { const w = await f(); await ask(); tell(true, w); }
    catch (/** @type {any} */ e) {
      if (e?.code === "side_in_use") setInUse({ code: what, lines: standsWords(what, e.detail, { role: (r) => ROLES[r]?.label ?? r, day: humanDay }) });
      else { tell(false, sideRefused(e)); if (e?.status == null) setRead("stale"); }
    }
    setBusy("");
  };
  const add = (/** @type {string[]} */ codes) => act("add", async () => {
    await api(`/api/schools/${schoolId}/sides`, { method: "POST", body: { codes } });
    setTicked([]); setAdding(false);
    return addedSides([...codes].sort(compareTeams));
  });
  const retire = (/** @type {string} */ code) => act(code, async () => { await api(`/api/schools/${schoolId}/sides/retire`, { method: "POST", body: { code } }); setOpen(null); return `${teamLabel(code)} is retired. Nothing it played has changed.`; });

  // Not his to keep, or never reached: what the screen drew before.
  if (!rows) return read === "not" || !live ? <>{fallback}</> : null;
  const here = rows.filter((s) => !s.retiredAt), gone = rows.filter((s) => s.retiredAt).sort((a, b) => compareTeams(a.code, b.code));
  const has = new Set(here.map((s) => s.code)), all = codesOf(group), shown = more || group !== GROUPS[0] ? all : all.slice(0, OPEN_FIRST);
  const go = (/** @type {string} */ to) => (onNav ? () => onNav(to) : undefined);

  return (
    <section aria-labelledby={id} data-testid="school-sides" style={{ display: "grid", gap: "12px", padding: "14px 0", borderTop: `1px solid ${D.border}`, marginTop: "12px" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px" }}>
        <h3 id={id} style={{ ...H(), flex: "1 1 160px" }}>Sides</h3>
        <StepButton first testId="sides-add" aria-expanded={adding} onClick={() => { setAdding((a) => !a); setSaid({ ok: true, text: "" }); }}>{adding ? "Close" : "Add sides"}</StepButton>
      </div>
      {read === "stale" && <p role="status" data-testid="sides-stale" style={P()}>SCRBRD can't be reached. This is the list as it was last read.</p>}
      {said.text && <p ref={saidRef} role={said.ok ? "status" : "alert"} data-testid="sides-said" style={{ ...P(), color: textOn(said.ok ? D.emerald : D.rose) }}>{said.text}</p>}

      {adding && (
        <div data-testid="sides-adding" style={{ display: "grid", gap: "12px", padding: "12px", border: `1px solid ${D.border}`, borderRadius: D.md }}>
          <label style={{ ...P(), display: "grid", gap: "6px" }}>Age group
            <select value={group} data-testid="sides-group" onChange={(e) => { setGroup(e.target.value); setMore(false); }}
              style={{ minHeight: px(T.floor.target), padding: "0 12px", borderRadius: D.md, border: `1px solid ${T.line.strong}`, background: D.surf1, color: D.textPrimary, font: "inherit", fontSize: "16px", width: "100%", maxWidth: "280px" }}>
              {GROUPS.map((g) => <option key={g} value={g}>{g === GROUPS[0] ? "Open sides (1st XI, 2nd XI…)" : g}</option>)}
            </select>
          </label>
          <fieldset style={{ border: "none", margin: 0, padding: 0, minWidth: 0, display: "flex", flexWrap: "wrap", gap: "8px" }}>
            <legend style={{ ...P(), padding: 0, marginBottom: "6px" }}>Tick the sides to add</legend>
            {shown.map((c) => (
              <label key={c} data-testid={`sides-tick-${c}`} style={{ display: "inline-flex", alignItems: "center", gap: "8px", minHeight: px(T.floor.target), padding: "0 12px", boxSizing: "border-box", borderRadius: D.md, border: `1px solid ${ticked.includes(c) ? T.line.strong : D.border}`, ...P(), color: has.has(c) ? D.textMuted : D.textPrimary, cursor: has.has(c) ? "default" : "pointer" }}>
                <input type="checkbox" disabled={has.has(c)} checked={has.has(c) || ticked.includes(c)} onChange={(e) => setTicked((t) => (e.target.checked ? [...t, c] : t.filter((x) => x !== c)))} style={{ width: "20px", height: "20px" }}/>
                {teamLabel(c)}{has.has(c) ? " (on the list)" : ""}
              </label>
            ))}
          </fieldset>
          {shown.length < all.length && <span><StepButton testId="sides-more" onClick={() => setMore(true)}>More open sides</StepButton></span>}
          {/* Ticks from another age group are kept, so they are said. */}
          <p style={P()} data-testid="sides-ticked">{ticked.length ? `Ticked: ${[...ticked].sort(compareTeams).map(teamLabel).join(", ")}` : "Nothing ticked yet."}</p>
          <span><StepButton first busy={busy === "add"} testId="sides-add-go" onClick={() => (ticked.length ? add(ticked) : tell(false, sideRefused({ status: 422, code: "side_required" })))}>{ticked.length > 1 ? `Add ${ticked.length} sides` : "Add the side"}</StepButton></span>
        </div>
      )}

      {here.length === 0 && !adding && <p data-testid="sides-none" style={P()}>No sides yet. Add the ones your school plays, and name a coach for each.</p>}
      {byAge(here).map((g) => (
        <div key={g.group} data-testid={`sides-group-${g.group}`}>
          <h4 style={{ ...H(), fontSize: "13px", color: D.textSecondary }}>{g.title}</h4>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {g.sides.map((s) => (
              <li key={s.code} data-testid={`side-${s.code}`} style={{ display: "grid", gap: "8px", padding: "10px 0", borderBottom: `1px solid ${D.border}` }}>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px" }}>
                  <p style={{ ...P(), flex: "1 1 160px", minWidth: 0 }}><strong style={{ color: D.textPrimary }}>{teamLabel(s.code)}</strong><br/>{boysWords(s.boys)}. {coachWords(s.coaches)}{s.nextOn ? `. Plays ${humanDay(s.nextOn)}` : ""}</p>
                  {!s.coaches.length && <StepButton first testId={`side-coach-${s.code}`} onClick={() => setNaming(s.code)}>Name a coach</StepButton>}
                  <StepButton testId={`side-more-${s.code}`} aria-expanded={open === s.code} aria-label={`More about ${teamLabel(s.code)}`} onClick={() => { setOpen(open === s.code ? null : s.code); setInUse(null); }}>{open === s.code ? "Less" : "More"}</StepButton>
                </div>
                {open === s.code && (
                  <div style={{ display: "grid", gap: "8px" }}>
                    <p style={P()}>{s.addedBy ? `Added by ${s.addedBy} on ${humanDay(s.addedAt)}.` : `On the list by itself since ${humanDay(s.addedAt)}: a boy, a coach or a fixture was on it.`}</p>
                    <span><StepButton busy={busy === s.code} testId={`side-retire-${s.code}`} onClick={() => retire(s.code)}>Retire this side</StepButton></span>
                    {inUse?.code === s.code && (
                      <div role="alert" data-testid={`side-stands-${s.code}`} style={{ display: "grid", gap: "8px" }}>
                        <p style={{ ...P(), color: textOn(D.rose) }}>{sideRefused({ status: 409, code: "side_in_use" })}</p>
                        {inUse.lines.map((l, i) => <div key={l.words} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px" }}>
                          <p style={{ ...P(), flex: "1 1 180px" }}>{l.words}</p>{go(l.to) && inUse.lines[i + 1]?.to !== l.to && <StepButton onClick={go(l.to)}>{l.door}</StepButton>}</div>)}
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}

      {gone.length > 0 && (
        <details data-testid="sides-retired">
          <summary style={{ ...P(), minHeight: px(T.floor.target), display: "flex", alignItems: "center", cursor: "pointer" }}>Retired: {gone.length}</summary>
          {gone.map((s) => <div key={s.code} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px", padding: "8px 0" }}>
            <p style={{ ...P(), flex: "1 1 160px" }}>{teamLabel(s.code)}, retired {humanDay(s.retiredAt)}{s.retiredBy ? ` by ${s.retiredBy}` : ""}</p>
            <StepButton testId={`side-back-${s.code}`} busy={busy === "add"} onClick={() => add([s.code])}>Bring it back</StepButton>
          </div>)}
        </details>
      )}
      <Suspense fallback={null}>
        {naming && <EnrolModal role={role} players={players} initial={{ role: "coach", team: naming, school: schoolId }} title={`Name a coach for the ${teamLabel(naming)}`} submitLabel="Name the coach"
          intro="They coach this side from now on. If they have no account yet, a sign-in code is made for you to hand over."
          onClose={() => setNaming(null)} onEnrolled={({ out, name }) => { setNaming(null); setIssued(out?.code ? { code: out.code, expiresAt: out.expiresAt, name } : null); void ask(); tell(true, `${name} coaches the ${teamLabel(naming)}.`); }}/>}
        {issued && <IssuedCodeModal issued={issued} onClose={() => setIssued(null)}/>}
      </Suspense>
    </section>
  );
}
