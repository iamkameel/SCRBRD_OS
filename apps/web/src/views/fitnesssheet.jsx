/**
 * Fitness tests, one side on one day (db/268): on Squad over the side, for the physio and the fitness coach, at a
 * school that has switched them on. A test and a day are picked; then each boy by name has one box, and is saved by
 * himself. A boy whose parent hasn't said yes, or who is out, is listed and has no box. Nobody else's figure is beside
 * his, and the boys are never in any order but their names'.
 *
 * What is saved is what the server answered. The list is asked for once for a test and a day, because each asking is
 * written down for every boy on it; a figure saved here is drawn from its own answer.
 */
import { useEffect, useId, useRef, useState } from "react";
import { D, T } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { asFitnessKind, asSheetBoy, typedAs, figureWords, fitnessRefusal, howTo, noBox, readFigure } from "../lib/fitness.js";
import { humanDay } from "../lib/format.js";
import { useLive } from "../lib/live.js";
import { isCovered } from "../lib/secondStep.js";
import { saDate } from "../lib/saTime.js";
import { Covered } from "../ui/covered.jsx";
import { Card } from "../ui/primitives.jsx";
import { teamLabel } from "@scrbrd/policy/teams";
import { DBtn, dField, dHead } from "./publicname.jsx";

const say = (bad = false) => ({ ...T.role.body, margin: 0, color: bad ? T.semantic.criticalText : T.content.secondary });
/** The quiet buttons beside a figure, in one line with the box. */
const Quiet = ({ testid, onClick, label = undefined, disabled = false, children }) => (
  <button type="button" className="pressBtn" data-testid={testid} aria-label={label} disabled={disabled} onClick={onClick}
    style={{ minHeight: "44px", padding: "0 14px", borderRadius: D.pill, background: "transparent", border: `1px solid ${T.line.strong}`, color: T.content.primary, cursor: "pointer", ...T.role.control }}>{children}</button>);
/** A box whose edge can be found in the sun: the kit's own is a hairline. */
const boxStyle = () => ({ ...dField(), border: `1px solid ${T.content.tertiary}` });
const SIDES = /** @type {const} */ ([["left", "Left"], ["right", "Right"]]);

/** @param {{ role: string, school: string, team: string }} p */
export default function FitnessSheet({ role, school, team }) {
  const [open, setOpen] = useState(false);
  return (
    <Card sx={{ padding: "16px", marginBottom: "14px" }} data-testid="fitness-sheet">
      <h3 style={{ fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary, margin: 0 }}>Fitness tests</h3>
      <p style={{ ...say(), marginTop: "4px" }}>Write down the side&apos;s results, boy by boy. Each boy and his parents see his own.</p>
      {open ? <Sheet role={role} school={school} team={team} onClose={() => setOpen(false)}/>
        : <DBtn onClick={() => setOpen(true)} testid="fitness-open">Record a test</DBtn>}
    </Card>
  );
}

function Sheet({ role, school, team, onClose }) {
  const id = useId();
  const today = saDate(Date.now()) ?? "";
  const [code, setCode] = useState("");
  const [side, setSide] = useState(/** @type {"left" | "right"} */ ("left"));
  const [on, setOn] = useState(today);
  const kinds = useLive("fitness_kinds", role);
  const row = kinds.rows.find((k) => k.code === code);
  const kind = row ? asFitnessKind(row) : null;
  const dayOk = /^\d{4}-\d{2}-\d{2}$/.test(on) && on <= today;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.md, marginTop: T.space.md }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,180px),1fr))", gap: "10px" }}>
        <div>
          <label htmlFor={`${id}-kind`} style={dHead()}>Test</label>
          <select id={`${id}-kind`} data-testid="fitness-kind" value={code} onChange={(e) => setCode(e.target.value)} style={boxStyle()}>
            <option value="">{kinds.loading ? "Reading the tests…" : "Choose a test…"}</option>
            {kinds.rows.map((k) => <option key={k.code} value={k.code}>{k.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-on`} style={dHead()}>Day</label>
          <input id={`${id}-on`} data-testid="fitness-on" type="date" max={today} value={on} onChange={(e) => setOn(e.target.value)} style={boxStyle()}/>
        </div>
      </div>
      {kind?.perSide && (
        <div role="group" aria-label="Left or right" style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {SIDES.map(([v, w]) => (
            <button key={v} type="button" className="pressBtn" aria-pressed={side === v} data-testid={`fitness-side-${v}`} onClick={() => setSide(v)}
              style={{ minHeight: "44px", minWidth: "88px", padding: "0 16px", borderRadius: D.pill, cursor: "pointer", ...T.role.control,
                background: side === v ? T.content.primary : "transparent", color: side === v ? T.surface.canvas : T.content.primary,
                border: `1px solid ${side === v ? T.content.primary : T.line.strong}` }}>{w}</button>
          ))}
        </div>
      )}
      {kinds.error ? <p role="alert" style={say(true)}>The list of tests couldn&apos;t be read. Close this and open it again.</p>
        : !kind ? null
        : !dayOk ? <p role="alert" data-testid="fitness-day-wrong" style={say(true)}>Choose today or a day before it.</p>
        : <Boys key={`${code}|${side}|${on}|${team}`} role={role} school={school} team={team} kind={kind} side={kind.perSide ? side : null} on={on} today={today}/>}
      <div><DBtn quiet onClick={onClose} testid="fitness-close">Close</DBtn></div>
    </div>
  );
}

function Boys({ role, school, team, kind, side, on, today }) {
  const [nonce, setNonce] = useState(0);
  const read = useLive("fitness_sheet", role, nonce, { schoolId: school, teamCode: team, test: kind.code, on });
  const list = useRef(/** @type {HTMLUListElement | null} */ (null));
  const again = () => setNonce((n) => n + 1);
  if (isCovered(read)) return <Covered step={read.step} compact onRetry={again} testId="fitness-sheet-covered"/>;
  if (read.error) return <div><p role="alert" style={say(true)}>The side couldn&apos;t be read.</p><DBtn quiet onClick={again} testid="fitness-retry">Try again</DBtn></div>;
  if (read.loading && !read.rows.length) return <p style={say()}>Reading the side…</p>;
  if (!read.rows.length) return <p data-testid="fitness-nobody" style={say()}>There is nobody in this side for you to record.</p>;
  /** The next empty box down the list, so a side is typed in one go. */
  const next = (/** @type {HTMLElement} */ from) => {
    const boxes = [...(list.current?.querySelectorAll("input[data-box]") ?? [])];
    /** @type {HTMLElement | undefined} */ (boxes[boxes.indexOf(from) + 1])?.focus();
  };
  return (
    <section aria-label={`${kind.label}${side ? `, ${side}` : ""}, ${teamLabel(team)}`}>
      <h4 data-testid="fitness-heading" style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, margin: 0 }}>
        {kind.label}{side ? `, ${side}` : ""} · {teamLabel(team)} · {on === today ? "today" : humanDay(on)}
      </h4>
      <p id="fitness-how" style={say()}>{howTo(kind)}</p>
      <ul ref={list} style={{ listStyle: "none", margin: `${T.space.sm} 0 0`, padding: 0 }}>
        {read.rows.map(asSheetBoy).map((b) => <Boy key={b.id} boy={b} kind={kind} side={side} on={on} onNext={next}/>)}
      </ul>
    </section>
  );
}

function Boy({ boy, kind, side, on, onNext }) {
  const [done, setDone] = useState(() => boy.done.find((d) => (d.side ?? null) === side) ?? null);
  const [typed, setTyped] = useState("");
  const [fixing, setFixing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(/** @type {{ bad?: boolean, text: string } | null} */ (null));
  const box = useRef(/** @type {HTMLInputElement | null} */ (null));
  const name = useId();
  useEffect(() => { if (fixing) box.current?.select(); }, [fixing]);
  const why = noBox(boy);
  const boxed = fixing || (!done && !why);
  const send = async (/** @type {string} */ path, /** @type {any} */ body, /** @type {(r: any) => void} */ then) => {
    setBusy(true); setSaid(null);
    try { then(await api(path, { method: "POST", body })); }
    catch (/** @type {any} */ e) {
      const stands = e?.data?.stands ?? null;
      // Somebody else wrote one down first: theirs is drawn, and this one is put right from there.
      if (e?.code === "already_down" && stands) { setDone({ id: stands.id, side, value: stands.value }); setFixing(false); setSaid({ bad: true, text: `${figureWords(kind, stands.value)} was down already, so ${typed.trim()} was not saved. Put it right if it is wrong.` }); }
      else setSaid({ bad: true, text: fitnessRefusal(e) });
    } finally { setBusy(false); }
  };
  const save = async () => {
    if (busy) return;
    const f = readFigure(kind, typed);
    if ("problem" in f) { setSaid({ bad: true, text: f.problem }); box.current?.focus(); return; }
    const from = box.current;
    await send(fixing && done ? `/api/fitness-tests/${done.id}/correct` : `/api/players/${boy.id}/fitness-tests`,
      fixing && done ? { value: f.value } : { kind: kind.code, side, value: f.value, on },
      (r) => {
        if (from && !fixing) onNext(from);
        setDone({ id: r.id, side, value: r.value });
        setSaid({ text: `${fixing ? "Put right" : "Saved"}: ${figureWords(kind, r.value)}` }); setFixing(false); setTyped("");
      });
  };
  const takeBack = () => send(`/api/fitness-tests/${done?.id}/correct`, { takeBack: true }, () => { setDone(null); setFixing(false); setTyped(""); setSaid({ text: "Taken back. He and his parents don't see it." }); });
  return (
    <li data-testid={`fitness-boy-${boy.id}`} style={{ borderTop: `1px solid ${T.line.subtle}`, padding: "8px 0", display: "flex", gap: "6px 12px", alignItems: "center", flexWrap: "wrap", minHeight: "60px", boxSizing: "border-box" }}>
      <span id={name} style={{ flex: "1 1 130px", minWidth: 0, overflowWrap: "anywhere", ...T.role.body, fontWeight: 600, color: T.content.primary }}>{boy.name}</span>
      {boxed ? (
        <form onSubmit={(e) => { e.preventDefault(); save(); }} style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <input ref={box} data-box="" data-testid={`fitness-box-${boy.id}`} aria-labelledby={name} aria-describedby="fitness-how" type="text" inputMode="decimal" enterKeyHint="next" autoComplete="off" maxLength={7}
            value={typed} onChange={(e) => { setTyped(e.target.value); setSaid(null); }}
            style={{ ...boxStyle(), width: "96px", minHeight: "48px", fontSize: "20px", fontWeight: 600, textAlign: "right", fontVariantNumeric: "tabular-nums" }}/>
          <button type="submit" className="pressBtn" disabled={busy || !typed.trim()} data-testid={`fitness-save-${boy.id}`} aria-label={`Save for ${boy.name}`}
            style={{ minHeight: "48px", minWidth: "72px", padding: "0 14px", borderRadius: D.pill, ...T.role.control, fontWeight: 700, cursor: typed.trim() ? "pointer" : "default",
              ...(typed.trim() ? { background: D.gradMain, border: `1px solid ${D.actEdge}`, color: D.actInk } : { background: "transparent", border: `1px solid ${T.line.normal}`, color: T.content.secondary }) }}>{busy ? "Saving" : "Save"}</button>
          {fixing && <Quiet onClick={takeBack} disabled={busy} testid={`fitness-take-${boy.id}`}>Take it back</Quiet>}
          {fixing && <Quiet onClick={() => { setFixing(false); setTyped(""); setSaid(null); }} disabled={busy} testid={`fitness-leave-${boy.id}`}>Leave it</Quiet>}
        </form>
      ) : done ? (
        <span style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
          <b data-testid={`fitness-done-${boy.id}`} style={{ ...T.role.body, fontSize: "18px", fontWeight: 600, fontVariantNumeric: "tabular-nums", color: T.content.primary }}>{figureWords(kind, done.value)}</b>
          <Quiet testid={`fitness-fix-${boy.id}`} label={`Put right, ${boy.name}`} onClick={() => { setTyped(typedAs(kind, done.value)); setFixing(true); setSaid(null); }}>Put right</Quiet>
        </span>
      ) : null}
      {!boxed && why && <span data-testid={`fitness-why-${boy.id}`} style={say()}>{why}</span>}
      {said && <p role={said.bad ? "alert" : "status"} data-testid={`fitness-said-${boy.id}`} style={{ ...say(said.bad), flex: "1 1 100%" }}>{said.text}</p>}
    </li>
  );
}
