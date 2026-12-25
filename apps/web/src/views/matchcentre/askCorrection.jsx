import { useState } from "react";
import { BALL_TYPE, DISMISSAL_LABEL, NB_RUNS } from "@scrbrd/scoring";
import { T } from "../../design/tokens.js";
import { api } from "../../lib/api.js";
import { clockWords } from "../../lib/corrections.js";
import { deliveryOptions } from "../../lib/correctionEffect.js";
import { Icon } from "../../ui/icons.jsx";
import { Quiet } from "./bits.jsx";

/**
 * THE SCORER ASKS FOR A BALL TO BE PUT RIGHT (GA-I36 A3; db/224): which ball,
 * what it should have been, and why. The ball as it should have been goes in
 * the old one's place once somebody else approves it; every other ball stays as
 * it was bowled. "It was never bowled" is the only way to take one out.
 *
 * The server tries it at once and answers: what cannot be, in words; or, where
 * the change leaves it uncertain who faced the next ball, the two it could be.
 * Nobody but he can know, so he says it by name, and the approver reads it.
 */
const NEVER = "never";
/** What a scorer calls each ball, in the pad's order. */
const KINDS = [
  [BALL_TYPE.RUN, "Runs off the bat, or a dot"], [BALL_TYPE.WIDE, "A wide"], [BALL_TYPE.NO_BALL, "A no-ball"],
  [BALL_TYPE.BYE, "Byes"], [BALL_TYPE.LEG_BYE, "Leg byes"], [BALL_TYPE.WICKET, "A wicket"], [NEVER, "It was never bowled"],
];
const OUTS = ["bowled", "caught", "lbw", "run_out", "stumped", "hit_wicket"];
/** The runs each kind can carry; a wide's and a no-ball's are beside its own one. */
const RUNS = { [BALL_TYPE.RUN]: [0, 1, 2, 3, 4, 5, 6, 7], [BALL_TYPE.WIDE]: [0, 1, 2, 3, 4], [BALL_TYPE.NO_BALL]: [0, 1, 2, 3, 4, 5, 6],
  [BALL_TYPE.BYE]: [1, 2, 3, 4, 5], [BALL_TYPE.LEG_BYE]: [1, 2, 3, 4, 5], [BALL_TYPE.WICKET]: [0, 1, 2, 3] };
/** Kinds that need no runs said: the rest start unchosen, so a ball is never a dot because nobody looked. */
const OWN = new Set([BALL_TYPE.WIDE, BALL_TYPE.NO_BALL, BALL_TYPE.WICKET, NEVER]);
const REFUSED = {
  target_required: "Choose a delivery first.",
  reason_required: "Say what is wrong with it.",
  not_permitted: "You do not hold the capability to request a correction on this match.",
};

const field = () => ({
  width: "100%", minHeight: "44px", padding: `${T.space.sm} ${T.space.md}`, borderRadius: T.radius.md,
  border: `1px solid ${T.line.normal}`, background: T.surface.raised, color: T.content.primary,
  fontFamily: T.type.body, fontSize: T.role.control.fontSize, boxSizing: "border-box",
});
const label = () => ({ ...T.role.body, fontSize: "13px", color: T.content.secondary, display: "grid", gap: T.space.xs, minWidth: 0 });

/** @param {{match: any, commentary: any[], innings: any[], onFiled?: (() => void) | null, buttonStyle: any}} p */
export function AskCorrection({ match, commentary, innings, onFiled = null, buttonStyle }) {
  const [innIdx, setInnIdx] = useState(Math.max(0, innings.length - 1));
  const [targetKey, setTargetKey] = useState("");
  const [kind, setKind] = useState("");
  const [runs, setRuns] = useState(/** @type {number | ""} */ (""));
  const [ran, setRan] = useState(false);
  const [offBat, setOffBat] = useState("bat");
  const [how, setHow] = useState("");
  const [who, setWho] = useState("");
  const [fielder, setFielder] = useState("");
  const [reason, setReason] = useState("");
  const [next, setNext] = useState(/** @type {{id: string, name: string}[] | null} */ (null));
  const [faced, setFaced] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(/** @type {{ok: boolean, text: string} | null} */ (null));

  const options = deliveryOptions(commentary ?? [], innIdx);
  const inn = innings[innIdx];
  const ball = inn?.ballLog?.find((b) => b.id === targetKey);
  const nameOf = (id) => inn?.batsmen?.find((b) => b.id === id)?.name ?? id;
  // A penalty or a retirement put in by mistake: there is no ball to put in its place.
  const kinds = !targetKey || ball ? KINDS : [[NEVER, "It did not happen"]];
  const wicket = kind === BALL_TYPE.WICKET;
  // The two who were in: whoever faced it, and the other of the pair the pad wrote.
  const pair = ball ? [ball.strikerId, [ball.striker, ball.nonStriker].find((x) => x != null && x !== ball.strikerId)].filter(Boolean) : [];
  // Anything changed asks the question of who faced next afresh.
  const change = (set) => (e) => { set(e?.target ? (e.target.type === "checkbox" ? e.target.checked : e.target.value) : e); setNext(null); setFaced(""); setSaid(null); };
  const pick = (e) => { change(setTargetKey)(e); choose(""); };
  const choose = (k) => { change(setKind)(k); setRuns(OWN.has(k) ? 0 : ""); setRan(false); setOffBat("bat"); setHow(""); setWho(""); };
  const ready = targetKey && kind && runs !== "" && reason.trim() && (!wicket || (how && (how !== "run_out" || who))) && (!next || faced);

  // Read back before it is sent: the one he picked, as the book has it, and what he is asking for.
  const chosen = options.find((o) => o.targetKey === targetKey);
  const plus = (/** @type {string} */ name) => (runs ? `${name}, and ${runs} more` : name);
  const asksFor = !kind || runs === "" ? null
    : kind === NEVER ? (ball ? "taken out: it was never bowled" : "taken out: it did not happen")
      : kind === BALL_TYPE.RUN ? (runs === 0 ? "a dot" : `${runs} off the bat${ran && Number(runs) >= 4 ? ", all run" : ""}`)
        : kind === BALL_TYPE.WIDE ? plus("a wide") : kind === BALL_TYPE.NO_BALL ? plus("a no-ball")
          : wicket ? (how ? `${how === "run_out" && who ? `${nameOf(who)} ` : "a wicket, "}${DISMISSAL_LABEL[how]}${runs ? `, after ${runs}` : ""}` : null)
            : `${runs} ${kind === BALL_TYPE.BYE ? (runs === 1 ? "bye" : "byes") : runs === 1 ? "leg bye" : "leg byes"}`;

  const submit = async () => {
    setBusy(true); setSaid(null);
    const what = kind === NEVER ? { neverBowled: true } : { ball: {
      type: kind, value: Number(runs),
      ...(wicket ? { dismissal: how, ...(how === "run_out" ? { dismissed: who } : {}), ...(fielder.trim() && how !== "bowled" && how !== "lbw" && how !== "hit_wicket" ? { fielder: fielder.trim() } : {}) } : {}),
      ...(kind === BALL_TYPE.RUN && ran && runs >= 4 ? { boundary: false } : {}),
      ...(kind === BALL_TYPE.NO_BALL && runs > 0 && offBat !== "bat" ? { nbRuns: offBat } : {}),
    } };
    try {
      const res = await api(`/api/matches/${match.id}/amendments`, { method: "POST", body: { targetKey, reason: reason.trim(), ...what, ...(faced ? { facedNext: faced } : {}) } });
      if (res?.ok === false && res.choices) { setNext(res.choices); setFaced(""); return; }
      if (res?.ok === false) { setSaid({ ok: false, text: `${res.text}. Nothing was asked for.` }); return; }
      // GA-I36 §5, the scorer's words: pending is not approved.
      setSaid({ ok: true, text: `Your request is with the director of sport · asked ${clockWords(Date.now())} · this does not change the score until it is approved.` });
      setTargetKey(""); setKind(""); setReason(""); setNext(null); setFaced(""); setFielder(""); setWho("");
      onFiled?.();
    } catch (e) {
      setSaid({ ok: false, text: REFUSED[e.code] ?? "It could not be sent. Nothing was asked for: try again in a moment." });
    } finally { setBusy(false); }
  };

  return (
    <div data-testid="mc-confirm-form" style={{ display: "grid", gap: T.space.md, borderTop: `1px solid ${T.line.subtle}`, paddingTop: T.space.md }}>
      {innings.length > 1 && (
        <label style={label()}>Innings
          <select data-testid="mc-confirm-innings" value={innIdx} onChange={(e) => { setInnIdx(Number(e.target.value)); setTargetKey(""); setNext(null); }} style={field()}>
            {innings.map((x, i) => <option key={i} value={i}>{`${i + 1} · ${x?.battingTeam ?? "Innings"}`}</option>)}
          </select>
        </label>
      )}
      {options.length ? (
        <label style={label()}>The ball the book has wrong
          <select data-testid="mc-confirm-delivery" value={targetKey} onChange={pick} style={field()}>
            <option value="">Which delivery?</option>
            {options.map((o) => <option key={o.key} value={o.targetKey}>{o.over}.{o.ball} — {o.text}</option>)}
          </select>
        </label>
      ) : <Quiet testid="mc-confirm-none">Nothing on the log for this innings to name.</Quiet>}
      {targetKey && (
        <label style={label()}>What it should have been
          <select data-testid="mc-confirm-kind" value={kind} onChange={(e) => choose(e.target.value)} style={field()}>
            <option value="">Choose</option>
            {kinds.map(([k, words]) => <option key={k} value={k}>{words}</option>)}
          </select>
        </label>
      )}
      {targetKey && RUNS[kind] && (
        <label style={label()}>{kind === BALL_TYPE.WIDE || kind === BALL_TYPE.NO_BALL ? "Runs besides the one for it" : wicket ? "Runs completed first" : "Runs"}
          <select data-testid="mc-confirm-runs" value={runs} onChange={(e) => change(setRuns)(e.target.value === "" ? "" : Number(e.target.value))} style={field()}>
            {!OWN.has(kind) && <option value="">Choose</option>}
            {RUNS[kind].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      )}
      {targetKey && kind === BALL_TYPE.RUN && (runs === 4 || runs === 6) && (
        <label style={{ ...label(), display: "flex", alignItems: "center", gap: T.space.sm, minHeight: "44px" }}>
          <input type="checkbox" data-testid="mc-confirm-ran" checked={ran} onChange={change(setRan)} style={{ width: "22px", height: "22px" }}/>
          Run, not a boundary
        </label>
      )}
      {targetKey && kind === BALL_TYPE.NO_BALL && runs > 0 && (
        <label style={label()}>How the runs came
          <select data-testid="mc-confirm-nbruns" value={offBat} onChange={change(setOffBat)} style={field()}>
            <option value="bat">Off the bat</option><option value={NB_RUNS.BYES}>Byes</option><option value={NB_RUNS.LEG_BYES}>Leg byes</option>
          </select>
        </label>
      )}
      {targetKey && wicket && (
        <label style={label()}>How out
          <select data-testid="mc-confirm-how" value={how} onChange={change(setHow)} style={field()}>
            <option value="">Choose</option>
            {OUTS.map((d) => <option key={d} value={d}>{DISMISSAL_LABEL[d]}</option>)}
          </select>
        </label>
      )}
      {targetKey && wicket && how === "run_out" && (
        <label style={label()}>Who was out
          <select data-testid="mc-confirm-who" value={who} onChange={change(setWho)} style={field()}>
            <option value="">Choose</option>
            {pair.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
          </select>
        </label>
      )}
      {targetKey && wicket && ["caught", "run_out", "stumped"].includes(how) && (
        <label style={label()}>Fielder (if you know)
          <input data-testid="mc-confirm-fielder" value={fielder} maxLength={80} onChange={change(setFielder)} style={field()}/>
        </label>
      )}
      <label style={label()}>Why
        <textarea data-testid="mc-confirm-reason" value={reason} onChange={(e) => setReason(e.target.value)}
          placeholder="What is wrong with it?" style={{ ...field(), minHeight: "72px", resize: "vertical" }}/>
      </label>
      {next && (
        <fieldset data-testid="mc-confirm-faced" style={{ border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md, padding: T.space.md, margin: 0, display: "grid", gap: T.space.xs, minWidth: 0 }}>
          <legend style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, padding: `0 ${T.space.xs}` }}>Who faced the next ball?</legend>
          <p style={{ ...T.role.body, fontSize: "13px", color: T.content.secondary, margin: 0 }}>
            This change can turn the strike round, and only somebody who was there knows. Every ball after it follows your answer.
          </p>
          {next.map((c) => (
            <label key={c.id} style={{ ...T.role.body, color: T.content.primary, display: "flex", alignItems: "center", gap: T.space.sm, minHeight: "44px" }}>
              <input type="radio" name="faced-next" data-testid={`mc-confirm-faced-${c.id}`} checked={faced === c.id} onChange={() => setFaced(c.id)} style={{ width: "22px", height: "22px" }}/>
              {c.name}
            </label>
          ))}
        </fieldset>
      )}
      {chosen && asksFor && (
        <p data-testid="mc-confirm-readback" style={{ ...T.role.body, margin: 0, color: T.content.primary, borderLeft: `3px solid ${T.line.normal}`, paddingLeft: T.space.sm, display: "grid", gap: "2px" }}>
          <span>In the book: {chosen.over}.{chosen.ball} · {chosen.text}</span>
          <strong>You are asking for: {asksFor}</strong>
        </p>
      )}
      <button type="button" data-testid="mc-confirm-submit" disabled={busy || !ready} onClick={submit}
        className="pressBtn os-state" style={{ ...buttonStyle, opacity: busy || !ready ? 0.5 : 1, cursor: busy || !ready ? "not-allowed" : "pointer" }}>
        <Icon name="pencil"/> {next ? "Ask, with that answer" : "Ask for a correction"}
      </button>
      {said && (
        <p role="alert" data-testid="mc-confirm-said" style={{ ...T.role.body, fontSize: "13px", margin: 0,
          color: said.ok ? T.semantic.positive : T.semantic.criticalText ?? T.semantic.critical }}>{said.text}</p>
      )}
    </div>
  );
}
