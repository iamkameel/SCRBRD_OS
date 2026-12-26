import { HurtSteps } from "./firstaid/HurtSteps.jsx";
import { HurtPast } from "./firstaid/HurtPast.jsx";
import { useState } from "react";
import { T, inkOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { useLive } from "../lib/live.js";
import { readState } from "../lib/readState.js";
import { Covered } from "../ui/covered.jsx";
import { NOT_YET, hurtRefusal, lookWords } from "../lib/hurt.js";

/**
 * HURT, OFF THE FIELD, away from the match (db/226), at the top of Who's out:
 *
 *   medical staff    each boy to look at: record the injury from it, or say there is nothing to record.
 *   who closes it    where the school has nobody medical: the director of sport, once his parents have been spoken to.
 *   everybody else   who reads an injury's status here: that he can't be picked yet, and nothing more.
 *
 * The first two may take back a knock to the head, an ambulance or a hospital tapped by mistake, until the end of the next day
 * (db/239), and read what has ended.
 *
 * What each may do comes with the row (hurt_off_list()); the server refuses the rest whoever presses it.
 *
 * @param {{ role: string, nonce: number, names: (id: string) => string, onRecord: (row: any) => void, onDone: (words: string) => void, onRetry: () => void }} p
 */
export function HurtToLook({ role, nonce, names, onRecord, onDone, onRetry }) {
  const list = useLive("hurt_off", role, nonce);
  const status = useLive("injury_status", role, nonce);
  const past = useLive("hurt_off_past", role, nonce);
  const ended = past.rows.filter((r) => r.mine);
  const [sure, setSure] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(/** @type {{id: string, words: string} | null} */ (null));
  const said = readState(list, { what: "who came off hurt" });
  const mine = list.rows.filter((r) => r.mayLook || r.mayClose);
  const has = new Set(mine.map((r) => r.playerId));
  const others = [...new Set(status.rows.filter((r) => r.hurt && !has.has(r.player)).map((r) => r.player))];

  const end = async (/** @type {any} */ r, /** @type {"nothing" | "parents_spoken"} */ how) => {
    if (busy) return;
    setBusy(true); setBad(null);
    try {
      await api(`/api/hurt/${r.id}/end`, { method: "POST", body: { how } });
      setSure(null);
      onDone(`${how === "nothing" ? "Nothing to record" : "Closed"} for ${r.name}.${r.parentsTold ? " His parents have a message." : ""}`);
    } catch (e) { setBad({ id: r.id, words: hurtRefusal(/** @type {any} */ (e)?.code) }); } finally { setBusy(false); }
  };

  const failed = said.state === "failed";
  if (!mine.length && !others.length && !ended.length && !failed && said.state !== "covered") return null;
  const p = { ...T.role.body, color: T.content.primary, margin: 0 };
  const btn = { minHeight: "44px", padding: `0 ${T.space.lg}`, background: "transparent", color: T.content.primary, border: `1px solid ${T.line.strong}`,
    borderRadius: T.radius.pill, cursor: "pointer", fontFamily: T.type.body, fontSize: "15px", fontWeight: 600 };
  const main = { ...btn, border: "none", background: T.content.primary, color: inkOn(T.content.primary) };
  const row = { display: "flex", gap: T.space.sm, flexWrap: /** @type {const} */ ("wrap") };
  return (
    <section data-testid="hurt-look" aria-labelledby="hurt-look-h" style={{ display: "grid", gap: T.space.md, marginBottom: "24px", background: T.surface.raised, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg, padding: T.space.lg }}>
      <h2 id="hurt-look-h" style={{ fontFamily: T.type.body, fontSize: "18px", fontWeight: 600, color: T.content.primary, margin: 0 }}>{mine.some((r) => r.mayLook) ? "Came off hurt: to look at" : "Came off hurt"}</h2>
      {failed && <p role="alert" data-testid="hurt-look-unread" style={{ ...p, color: T.semantic.criticalText }}>{said.sentence}</p>}
      {said.state === "covered" && <Covered compact step={said.step} onRetry={onRetry} testId="hurt-look-covered"/>}
      {(mine.length > 0 || others.length > 0) && (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: T.space.lg }}>
          {mine.map((r) => (
            <li key={r.id} data-testid={`hurt-look-${r.playerId}`} style={{ display: "grid", gap: T.space.sm }}>
              <span style={{ ...p, fontWeight: 600, overflowWrap: "anywhere" }}>{r.name}</span>
              <span style={p}>{lookWords(r)}</span>
              <HurtSteps steps={r.steps} onUndone={onDone}/>
              {r.mayLook ? (
                <>
                  <div style={row}>
                    <button type="button" className="os-state" style={main} data-testid="hurt-look-record" onClick={() => onRecord(r)}>Record the injury</button>
                    {sure !== r.id && <button type="button" className="os-state" style={btn} data-testid="hurt-look-nothing" onClick={() => setSure(r.id)}>Nothing to record</button>}
                  </div>
                  {sure === r.id && (
                    <div style={{ display: "grid", gap: T.space.sm }}>
                      <p style={p}>{["You've looked at him and there is nothing to record?", r.parentsTold && "His parents will be told.", "He can be picked again."].filter(Boolean).join(" ")}</p>
                      <div style={row}>
                        <button type="button" className="os-state" style={main} disabled={busy} data-testid="hurt-look-nothing-yes" onClick={() => end(r, "nothing")}>Yes, nothing to record</button>
                        <button type="button" className="os-state" style={btn} onClick={() => setSure(null)}>Not yet</button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p style={p}>Your school has no medical staff on SCRBRD, so you close this, once his parents have been spoken to.</p>
                  {sure !== r.id
                    ? <div><button type="button" className="os-state" style={btn} data-testid="hurt-look-spoken" onClick={() => setSure(r.id)}>His parents have been spoken to</button></div>
                    : (
                      <div style={{ display: "grid", gap: T.space.sm }}>
                        <p style={p}>{["Close it?", r.parentsTold && "They'll get a message saying the school has spoken to them.", "He can be picked again. It doesn't say he is fit to play."].filter(Boolean).join(" ")}</p>
                        <div style={row}>
                          <button type="button" className="os-state" style={main} disabled={busy} data-testid="hurt-look-spoken-yes" onClick={() => end(r, "parents_spoken")}>Close it</button>
                          <button type="button" className="os-state" style={btn} onClick={() => setSure(null)}>Not yet</button>
                        </div>
                      </div>
                    )}
                </>
              )}
              {bad?.id === r.id && <p role="alert" data-testid="hurt-look-bad" style={{ ...p, color: T.semantic.criticalText }}>{bad.words}</p>}
            </li>
          ))}
          {others.map((id) => (
            <li key={id} data-testid={`hurt-status-${id}`} style={{ display: "flex", justifyContent: "space-between", gap: T.space.md, flexWrap: "wrap" }}>
              <span style={{ ...p, fontWeight: 600, overflowWrap: "anywhere" }}>{names(id)}</span><span style={p}>{NOT_YET}</span>
            </li>
          ))}
        </ul>
      )}
      <HurtPast rows={ended} names/>
    </section>
  );
}
