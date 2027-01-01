import { Suspense, lazy, useCallback, useEffect, useId, useState } from "react";
import { T, px } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { dropToken, keptFor, keptToken } from "../lib/invites.js";
import { ASKED, askProblem, askWords, dropScanned, plainCode, scannedCode, showCode } from "../lib/parentHome.js";

// ══════════════════════════════════════════════════════
//  WHICH CHILD ARE YOU HERE FOR?  (docs/design/BOY_NO_EMAIL.md J1 to J3)
//
//  A parent at home has tapped the side's link, or scanned the letter in the
//  school bag. She types one child's name and his date of birth, and the school
//  is asked. The answer is one sentence whatever she typed: this page never
//  says that a boy is or isn't there. A second person at the school lets her
//  in, and until then she reads nothing of him.
//
//  Then it says how each asking stands, and looks again while it waits.
// ══════════════════════════════════════════════════════

const WaitingTerms = lazy(() => import("../views/terms.jsx").then((m) => ({ default: m.WaitingTerms })));
const HEAD = "'Syne',sans-serif", BODY = "'DM Sans',sans-serif";
const text = (/** @type {string} */ color = T.content.secondary, size = 15) => ({ margin: 0, fontFamily: BODY, fontSize: `${size}px`, lineHeight: 1.5, color, overflowWrap: /** @type {const} */ ("anywhere") });
const card = () => ({ borderRadius: "18px", border: `1px solid ${T.line.normal}`, background: T.surface.base, padding: "18px 16px", marginBottom: "16px" });
const h2 = () => ({ margin: "0 0 6px", fontFamily: HEAD, fontSize: "22px", lineHeight: 1.2, fontWeight: 800, letterSpacing: "-0.01em", color: T.content.primary, outline: "none", textWrap: /** @type {const} */ ("balance") });
const main = (/** @type {boolean} */ off) => ({ width: "100%", minHeight: "48px", padding: "12px 20px", borderRadius: "999px", border: "none", background: T.light.action, color: T.light.actionInk,
  boxShadow: `inset 0 0 0 1px ${T.light.actionEdge}`, fontFamily: HEAD, fontSize: "15px", fontWeight: 700, cursor: off ? "wait" : "pointer", opacity: off ? 0.6 : 1 });
const quiet = () => ({ minHeight: px(T.floor.target), padding: "10px 18px", borderRadius: "999px", border: `1px solid ${T.line.strong}`, background: "transparent", color: T.content.primary, fontFamily: HEAD, fontSize: "14px", fontWeight: 700, cursor: "pointer" });
const field = () => ({ width: "100%", minHeight: "48px", boxSizing: /** @type {const} */ ("border-box"), padding: "10px 12px", borderRadius: "10px", background: T.fill.field, border: `1px solid ${T.line.normal}`, color: T.content.primary, fontFamily: BODY, fontSize: "16px" });

/** @param {{ label: string, hint?: string, children: (id: string, says: string | undefined) => any }} p */
function Field({ label, hint, children }) {
  const id = useId();
  return (
    <div style={{ marginBottom: "16px" }}>
      <label htmlFor={id} style={{ display: "block", fontFamily: HEAD, fontSize: "14px", fontWeight: 700, color: T.content.primary, marginBottom: "6px" }}>{label}</label>
      {children(id, hint ? `${id}-h` : undefined)}
      {hint && <p id={`${id}-h`} style={{ ...text(T.content.secondary, 14), marginTop: "6px" }}>{hint}</p>}
    </div>
  );
}

/** J1. @param {{ invite: { token: string, schoolName: string, teamCode: string }, onSent: () => void, onOther: (() => void) | null, other: string }} p */
function Ask({ invite, onSent, onOther, other }) {
  const [scanned] = useState(scannedCode);
  const [f, setF] = useState({ name: "", born: "", code: showCode(scanned) });
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const set = (/** @type {string} */ k, /** @type {string} */ v) => { setF((x) => ({ ...x, [k]: v })); setProblem(""); };
  const send = async (/** @type {any} */ e) => {
    e.preventDefault();
    if (busy) return;
    const p = askProblem(f);
    if (p) { setProblem(p); return; }
    setBusy(true); setProblem("");
    try {
      await api(`/api/join/${invite.token}/child`, { method: "POST", body: { name: f.name.trim(), born: f.born, ...(plainCode(f.code) ? { code: plainCode(f.code) } : {}) } });
      dropScanned(); onSent();
    } catch (x) { setProblem(askWords(x)); }
    setBusy(false);
  };
  return (
    <form data-testid="parent-home-ask" noValidate onSubmit={send} style={{ ...card(), borderTop: `3px solid ${T.brand.accentText}` }}>
      <h2 id="parent-home-h" tabIndex={-1} style={h2()}>Which child are you here for?</h2>
      <p style={{ ...text(), marginBottom: "18px" }}>{invite.schoolName}, {invite.teamCode}. One child at a time: you can ask for another after this.</p>
      <Field label="His name and surname" hint="As the school writes it.">
        {(id, says) => <input id={id} aria-describedby={says} value={f.name} onChange={(e) => set("name", e.target.value)} autoComplete="off" autoCapitalize="words" spellCheck={false} maxLength={120} style={field()} data-testid="parent-home-name"/>}
      </Field>
      <Field label="His date of birth">
        {(id) => <input id={id} type="date" value={f.born} onChange={(e) => set("born", e.target.value)} autoComplete="off" style={field()} data-testid="parent-home-born"/>}
      </Field>
      <Field label="The code on his letter" hint={scanned ? "From the letter you scanned." : "If the school sent a letter home. Leave it empty if you have none."}>
        {(id, says) => <input id={id} aria-describedby={says} value={f.code} onChange={(e) => set("code", e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={12} placeholder="" style={{ ...field(), letterSpacing: "0.08em", textTransform: "uppercase" }} data-testid="parent-home-code"/>}
      </Field>
      {problem && <p role="alert" data-testid="parent-home-problem" style={{ ...text(T.semantic.criticalText), marginBottom: "12px" }}>{problem}</p>}
      <button type="submit" className="pressBtn" disabled={busy} data-testid="parent-home-send" style={main(busy)}>{busy ? "Asking…" : "Ask the school"}</button>
      {onOther && <button type="button" className="pressBtn" data-testid="parent-home-other" onClick={onOther} style={{ ...quiet(), width: "100%", marginTop: "10px" }}>{other}</button>}
    </form>
  );
}

/**
 * @param {{ invite?: any, onOther?: (() => void) | null, onJoined?: (() => Promise<void> | void) | null, onRows?: ((n: number) => void) | null, member?: boolean }} p
 *   `invite`: the side's live link at a school whose parents ask from home, or null: then only what she has asked already is drawn.
 *   `member`: on the Today of somebody who is at a school already, a coach or an older boy's mother. It reads the kept link itself.
 */
export function ParentHome({ invite = null, onOther = null, onJoined = null, onRows = null, member = false }) {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null)), [again, setAgain] = useState(false), [own, setOwn] = useState(/** @type {any} */ (null));
  const [opening, setOpening] = useState(false), [problem, setProblem] = useState("");
  const link = invite ?? own;
  const read = useCallback(() => api("/api/parent-askings/mine").then((r) => {
    const now = r?.rows ?? [];
    setRows((was) => (JSON.stringify(was) === JSON.stringify(now) ? was : now)); onRows?.(now.length);
  }, () => { setRows((was) => was ?? []); }), [onRows]);
  useEffect(() => { read(); }, [read]);
  useEffect(() => {
    const t = member && keptFor() !== "pupil" ? keptToken() : null;
    if (!t) return undefined;
    let off = false;
    api(`/api/join/${t}/school`).then((r) => { if (!off && r?.state === "live" && r.home) setOwn({ token: t, schoolName: r.schoolName, teamCode: r.teamCode }); }, () => { /* nothing of the link is drawn */ });
    return () => { off = true; };
  }, [member]);
  const waits = (rows ?? []).some((r) => r.state === "waiting");
  useEffect(() => {
    if (!waits) return undefined;
    const look = () => { if (document.visibilityState === "visible") read(); };
    const every = setInterval(look, 30_000);
    document.addEventListener("visibilitychange", look); window.addEventListener("online", look);
    return () => { clearInterval(every); document.removeEventListener("visibilitychange", look); window.removeEventListener("online", look); };
  }, [waits, read]);
  const sent = async () => { setAgain(false); await read(); setTimeout(() => document.getElementById("parent-home-h")?.focus(), 0); };
  const open = async () => {
    setOpening(true); setProblem("");
    try { await onJoined?.(); } catch { setProblem("The school's page would not open. Sign out, then sign in again."); }
    setOpening(false);
  };
  if (rows === null) return link ? <p role="status" style={{ ...text(), marginBottom: "16px" }}>Opening…</p> : null;
  if (member && !link) return null;
  if (!rows.length && !link) return null;
  if (link && (again || !rows.length)) return <Ask invite={link} onSent={sent} onOther={again ? () => setAgain(false) : member ? () => { dropToken(); setOwn(null); } : onOther} other={again ? "Go back" : "I'm not a parent"}/>;
  const schools = [...new Set(rows.filter((r) => r.state === "waiting").map((r) => r.school))];
  return (
    <section data-testid="parent-home-asked" aria-label="The children you asked for">
      {rows.map((r, i) => {
        const w = ASKED[/** @type {keyof typeof ASKED} */ (r.state)] ?? ASKED.waiting;
        return (
          <div key={r.id} data-testid="parent-home-row" data-state={r.state} role="status" style={{ ...card(), borderTop: `3px solid ${r.state === "no" ? T.line.strong : T.brand.accentText}` }}>
            <h2 id={i === 0 ? "parent-home-h" : undefined} tabIndex={-1} style={h2()}>{w.title}</h2>
            <p style={{ ...text(T.content.primary), fontWeight: 600, marginBottom: "4px" }}>{r.name}, {r.school}</p>
            <p style={text()}>{r.state === "in" && member ? "He is under Family, once you have agreed the school's terms. If Family isn't in your menu yet, sign out and sign in again." : w.text}</p>
            {r.state === "in" && onJoined && <button type="button" className="pressBtn" disabled={opening} data-testid="parent-home-open" onClick={open} style={{ ...main(opening), marginTop: "14px" }}>{opening ? "Opening the school…" : "Read the terms"}</button>}
          </div>
        );
      })}
      {problem && <p role="alert" style={{ ...text(T.semantic.criticalText), marginBottom: "12px" }}>{problem}</p>}
      {link && <button type="button" className="pressBtn" data-testid="parent-home-again" onClick={() => setAgain(true)} style={{ ...quiet(), width: "100%", marginBottom: "16px" }}>Ask for another child</button>}
      {schools.map((s) => <div key={s} style={{ marginBottom: "16px" }}><Suspense fallback={null}><WaitingTerms schoolName={s}/></Suspense></div>)}
    </section>
  );
}
