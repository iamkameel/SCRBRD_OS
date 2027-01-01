import { useEffect, useState } from "react";
import { D, T } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { coachSaid } from "../lib/invites.js";
import { bothWords } from "../lib/twoWords.js";
import { TwoWords } from "../ui/twoWords.jsx";
import { Btn, Card } from "../ui/primitives.jsx";

// ══════════════════════════════════════════════════════
//  THE BOYS A COACH MAY CONFIRM  (db/252)
//
//  A boy signed in from the side's poster on its day and typed his name. His
//  coach asks what his phone says, and picks him on the side: SCRBRD checks the
//  two words, then that name and the birthday the boy typed against the school's
//  record, and takes the coach's yes only where both are the one boy's. Three
//  goes at the words, one at who he is. Nothing here says which birthday was
//  typed, and whatever does not match is told to him in one sentence, whatever
//  the reason: the office's.
//
//  A boy with no email whose parent set up his phone (db/265) is here too, by the
//  side he is on now and with no poster: her code said which boy it is, so there
//  is nothing to pick, and his two words are all that is asked.
//
//  A yes here opens nothing by itself: his parent says yes too.
// ══════════════════════════════════════════════════════

const smallSt = () => ({ fontFamily: D.body, fontSize: "14px", lineHeight: 1.5, color: D.textSecondary, margin: 0 });

/**
 * @param {{ invites: string[], players: { id: string, name: string, team?: string, school?: string }[], school: string, team: string, onChanged: () => void }} p
 *   `invites`: the side's posters he may still answer for
 */
export function BoysToConfirm({ invites, players, school, team, onChanged }) {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null)), [failed, setFailed] = useState(false);
  const [pick, setPick] = useState(/** @type {Record<string, string>} */ ({})), [typed, setTyped] = useState(/** @type {Record<string, string>} */ ({}));
  const [said, setSaid] = useState(/** @type {{ id: string, name: string, words: string, over: boolean }[]} */ ([]));
  const [busy, setBusy] = useState(/** @type {string | null} */ (null)), [nonce, setNonce] = useState(0);
  const boys = players.filter((p) => p.team === team && (!p.school || p.school === school)).sort((a, b) => a.name.localeCompare(b.name));
  const from = invites.join();
  useEffect(() => {
    let off = false;
    const read = (/** @type {boolean} */ again) => Promise.all([api(`/api/schools/${school}/sides/${team}/phones`).then((r) => ({ rows: (r?.rows ?? []).map((x) => ({ ...x, phone: true })) })),
      ...from.split(",").filter(Boolean).map((id) => api(`/api/invites/${id}/pupils`))])
      .then((all) => { if (!off) { setRows(all.flatMap((r) => r?.rows ?? [])); setFailed(false); } }, () => { if (!off && !again) setFailed(true); });
    read(false);
    // He stands beside the poster: each boy who has just sent his name comes up by himself. What the coach has typed stays.
    const every = setInterval(() => { if (document.visibilityState === "visible") read(true); }, from ? 10_000 : 30_000);
    return () => { off = true; clearInterval(every); };
  }, [from, nonce, school, team]);
  const confirm = async (r) => {
    const two = bothWords(typed[r.id]);
    if (busy || !(r.phone || pick[r.id]) || !two) return;
    setBusy(r.id);
    let code = "", tries = null;
    try { const x = await api(`/api/pupil-claims/${r.id}/coach`, { method: "POST", body: r.phone ? { words: two } : { playerId: pick[r.id], words: two } }); code = x?.ok === false ? x.reason : "ok"; tries = x?.tries ?? null; }
    catch (e) { code = /** @type {any} */ (e)?.code ?? "failed"; }
    // His one go is used, or somebody else has answered: the boy leaves the list, and what was said of him stays.
    const over = ["ok", "office_answers", "already_answered"].includes(code);
    setSaid((m) => [...m.filter((x) => x.id !== r.id), { id: r.id, name: r.name, words: code === "ok" && r.phone ? "Confirmed. If his parent has said yes too, his page is open now." : coachSaid(code, tries), over }]);
    if (code === "words_wrong") setTyped((m) => ({ ...m, [r.id]: "" }));
    setBusy(null);
    if (over) { setRows((m) => (m ?? []).filter((x) => x.id !== r.id)); onChanged(); }
  };
  return (
    <Card sx={{ padding: T.space.lg, cursor: "default" }} data-testid="boys-to-confirm" data-team={team}>
      <div style={{ display: "grid", gap: T.space.md }}>
        <div style={{ display: "grid", gap: T.space.xs }}>
          <h3 style={{ margin: 0, ...T.role.title.md, color: T.content.primary }}>Boys to confirm</h3>
          <p style={smallSt()}>Each set himself up from your poster, or a parent did it with him. Ask to see his phone, type its two words, and choose who he is where you are asked. His page opens when his parent says yes too.</p>
        </div>
        {failed && <div style={{ display: "grid", gap: T.space.sm, justifyItems: "start" }}><p role="alert" style={{ ...smallSt(), color: T.semantic.criticalText }}>Couldn&apos;t read who is waiting just now.</p><Btn size="sm" variant="ghost" onClick={() => setNonce((n) => n + 1)}>Try again</Btn></div>}
        {!failed && rows === null && <p role="status" style={smallSt()}>Reading who is waiting…</p>}
        <div role="status" style={{ display: "grid", gap: T.space.sm }}>
          {said.filter((x) => x.over).map((x) => <p key={x.id} data-testid="boy-confirm-said" style={{ ...smallSt(), color: D.textPrimary, overflowWrap: "anywhere" }}><strong>{x.name}</strong>: {x.words}</p>)}
        </div>
        {!failed && rows?.length === 0 && <p data-testid="boys-to-confirm-none" style={smallSt()}>{said.some((x) => x.over) ? "Nobody else is waiting." : "Nobody is waiting. A boy who signs in from your side's poster, or whose parent sets up his phone, is listed here."}</p>}
        {(rows ?? []).map((r) => {
          const bad = said.find((x) => x.id === r.id && !x.over);
          return (
            <div key={r.id} data-testid={`boy-to-confirm-${r.id}`} style={{ display: "grid", gap: T.space.sm, paddingTop: T.space.md, borderTop: `1px solid ${D.border}` }}>
              <div style={{ fontFamily: D.body, fontSize: "16px", fontWeight: 600, color: D.textPrimary, overflowWrap: "anywhere" }}>{r.name}{r.phone && <span style={{ display: "block", fontSize: "14px", fontWeight: 400, color: D.textSecondary }}>A parent of his set up his phone.</span>}{r.year && <span style={{ fontWeight: 400, color: D.textSecondary }}> · {r.year}</span>}</div>
              <TwoWords value={typed[r.id] ?? ""} disabled={!!busy} invalid={!!bad} testid={`boy-words-${r.id}`}
                onChange={(v) => { setTyped((m) => ({ ...m, [r.id]: v })); if (bad) setSaid((m) => m.filter((x) => x.id !== r.id)); }}/>
              <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap", alignItems: "center" }}>
                {!r.phone && <select aria-label={`Who is ${r.name} on ${team}?`} value={pick[r.id] ?? ""} data-testid={`boy-pick-${r.id}`} onChange={(e) => setPick((p) => ({ ...p, [r.id]: e.target.value }))}
                  style={{ flex: "1 1 180px", minWidth: 0, maxWidth: "320px", minHeight: "44px", background: D.surf2, border: `1px solid ${D.border}`, borderRadius: D.sm, padding: "4px 10px", fontFamily: D.body, fontSize: "16px", color: D.textPrimary }}>
                  <option value="">Which boy?</option>
                  {boys.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>}
                <Btn data-testid={`boy-confirm-${r.id}`} disabled={!(r.phone || pick[r.id]) || !bothWords(typed[r.id]) || !!busy} onClick={() => confirm(r)}>{busy === r.id ? "Checking…" : "Yes, it is him"}</Btn>
              </div>
              {bad && <p role="alert" style={{ ...smallSt(), color: T.semantic.criticalText }}>{bad.words}</p>}
            </div>
          );
        })}
        <p style={smallSt()}>Don&apos;t know him, or not sure? Leave him. The school office answers.</p>
      </div>
    </Card>
  );
}
