import { useCallback, useEffect, useId, useState } from "react";
import { D, T } from "../design/tokens.js";
import { ROLES } from "../design/roles.js";
import { api } from "../lib/api.js";
import { onStep, stepOf, whoIsAsked } from "../lib/secondStep.js";
import { addressSet, isOwner, saidOf, step } from "../lib/phoneStep.js";
import { StepAsk, StepButton, StepSaid, stepField } from "../ui/stepAsk.jsx";

const P = () => ({ margin: 0, fontFamily: D.body, fontSize: "13px", lineHeight: 1.55, color: D.textPrimary });
const ROW = /** @type {const} */ ({ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" });
/** What is typed for the platform, in the place of a school's name. */
const PLATFORM = "SCRBRD platform";

/**
 * The owner's second sign-in step, among his controls on the Platform page:
 * his own phone's secret, and turning the step on, for the platform and then a
 * school. The server decides both, and names who has no confirmed phone; no
 * button here or anywhere turns it off. Drawn for the owner, once the server
 * has an address set for phones.
 */
export function OwnerStep() {
  const id = useId(), owner = isOwner(/** @type {any} */ (whoIsAsked().assignments));
  const [ready, setReady] = useState(false), [mine, setMine] = useState(/** @type {any} */ (null)), [on, setOn] = useState(false);
  const read = useCallback(() => step("key").then((k) => { setMine(k); setOn(stepOf(k) !== null); }, () => {}), []);
  useEffect(() => { let off = false; if (owner) addressSet().then((yes) => { if (!off && yes) { setReady(true); read(); } }); return () => { off = true; }; }, [owner, read]);
  if (!ready || !mine) return null;
  return (
    <section aria-labelledby={id} data-testid="platform-part-second-step" data-on={on}
      style={{ background: D.surf1, border: `1px solid ${D.border}`, borderRadius: D.lg, padding: "14px 16px", minWidth: 0, display: "grid", gap: "12px" }}>
      <h3 id={id} style={{ fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary, margin: 0 }}>The touch before children's private records</h3>
      {!mine.setUp && <p style={P()} data-testid="owner-step-no-phone">Set up your own phone first: your name, Settings, Your phone.</p>}
      {mine.setUp && mine.waiting && <Secret onDone={read}/>}
      {mine.setUp && !mine.waiting && <TurnOn platformOn={on} onTurned={read}/>}
    </section>
  );
}

/** His secret, typed from paper: sent once, and dropped from the page whatever the answer. */
function Secret({ onDone }) {
  const id = useId();
  const [secret, setSecret] = useState(""), [said, setSaid] = useState(""), [busy, setBusy] = useState(false);
  const send = async (/** @type {import("react").FormEvent} */ e) => {
    e.preventDefault();
    if (busy) return;
    if (!secret.trim()) { setSaid("Type the secret from your paper."); return; }
    setBusy(true); setSaid("");
    const typed = secret;
    setSecret("");
    try { await step("owner-confirm", { secret: typed }); onDone(); }
    catch (/** @type {any} */ x) { setSaid(x?.code === "not_permitted" ? "That is not the secret. Type it again from your paper." : saidOf(x)); }
    setBusy(false);
  };
  return (
    <form onSubmit={send} autoComplete="off" data-testid="owner-secret" style={{ display: "grid", gap: "8px" }}>
      <label htmlFor={id} style={P()}>Your phone is waiting. If another owner can confirm it on a call, ask them. If you are the only one, type your phone's secret from paper. It works once: put a new one on the server after.</label>
      <div style={ROW}>
        <input id={id} type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" maxLength={400} data-testid="owner-secret-box" style={{ ...stepField(), maxWidth: "360px" }}/>
        <StepButton type="submit" first busy={busy} testId="owner-secret-go">Confirm my phone</StepButton>
      </div>
      <StepSaid testId="owner-secret-said">{said}</StepSaid>
    </form>
  );
}

function TurnOn({ platformOn, onTurned }) {
  const pick = useId(), name = useId();
  const [schools, setSchools] = useState(/** @type {{ id: string, name: string }[]} */ ([]));
  const [school, setSchool] = useState(""), [typed, setTyped] = useState(""), [busy, setBusy] = useState(false), [first, setFirst] = useState(false);
  const [said, setSaid] = useState(""), [done, setDone] = useState(""), [left, setLeft] = useState(/** @type {any[]} */ ([]));
  useEffect(() => { api("/api/schools").then((r) => setSchools(r?.rows ?? []), () => {}); }, []);
  useEffect(() => onStep((n) => { if (n === "passed") { setFirst(false); setSaid(""); } }), []);
  const target = platformOn ? schools.find((s) => s.id === school)?.name ?? "" : PLATFORM;
  const go = async (/** @type {import("react").FormEvent} */ e) => {
    e.preventDefault();
    if (busy) return;
    setDone(""); setLeft([]); setFirst(false);
    if (!target) { setSaid("Choose the school."); return; }
    if (typed.trim() !== target) { setSaid(`Type the name exactly: ${target}`); return; }
    setBusy(true); setSaid("");
    try {
      const r = await step("turn-on", { schoolId: platformOn ? school : null });
      setDone(`It is on for ${platformOn ? target : "the platform"}.`); setLeft(r.notConfirmed ?? []); setTyped(""); setSchool("");
      onTurned();
    } catch (/** @type {any} */ x) {
      setFirst(x.code === "pass_first"); setLeft(x.data?.notConfirmed ?? []);
      setSaid(x.code === "pass_first" ? "Touch your own phone first, then press it again." : `Nothing was turned on. ${saidOf(x)}`);
    }
    setBusy(false);
  };
  return (
    <form onSubmit={go} autoComplete="off" data-testid="turn-on" style={{ display: "grid", gap: "10px", minWidth: 0 }}>
      <p style={P()}>{platformOn ? "It is on for the platform. Turn it on for one school at a time." : "Turn it on for the platform first: owners and SCRBRD's own staff. Then one school at a time."}</p>
      <p style={P()}>A school needs its principal and two safeguarding officers with confirmed phones, or it is refused and nothing changes. Anybody else there without a confirmed phone is locked out of children's private records until somebody confirms them, so finish the calls first.</p>
      <p style={{ ...P(), fontWeight: 700 }} data-testid="turn-on-no-off">There is no off button.</p>
      {platformOn && <>
        <label htmlFor={pick} style={P()}>School</label>
        <select id={pick} value={school} onChange={(e) => { setSchool(e.target.value); setTyped(""); setSaid(""); setLeft([]); }} data-testid="turn-on-school" style={{ ...stepField(), fontFamily: D.body, fontSize: "14px", letterSpacing: 0, maxWidth: "360px" }}>
          <option value="">Choose a school</option>
          {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </>}
      <label htmlFor={name} style={P()}>{target ? <>To turn it on, type <strong>{target}</strong></> : "To turn it on, type the school's name"}</label>
      <div style={ROW}>
        <input id={name} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" data-testid="turn-on-name" style={{ ...stepField(), fontFamily: D.body, letterSpacing: 0, maxWidth: "360px" }}/>
        <StepButton type="submit" first busy={busy} testId="turn-on-go">Turn it on</StepButton>
      </div>
      {done && <p role="status" data-testid="turn-on-done" style={P()}>{done}</p>}
      <StepSaid testId="turn-on-said">{said}</StepSaid>
      {first && <StepAsk testId="turn-on-first"/>}
      {left.length > 0 && <div data-testid="turn-on-missing" style={{ borderTop: `1px solid ${T.line.normal}`, paddingTop: "10px" }}>
        <p style={P()}>{done ? "Locked out until their phones are confirmed:" : "No confirmed phone yet:"}</p>
        <ul style={{ ...P(), margin: "6px 0 0", paddingLeft: "20px" }}>
          {left.map((p) => <li key={`${p.personId} ${p.role}`}>{p.name}, {ROLES[/** @type {keyof typeof ROLES} */ (p.role)]?.label ?? p.role}</li>)}
        </ul>
      </div>}
    </form>
  );
}
