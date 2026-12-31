import { useCallback, useEffect, useState } from "react";
import { T } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { dayWords } from "../lib/pupilClaim.js";
import { isCovered, stepNeeded, stepOf } from "../lib/secondStep.js";
import { Btn } from "../ui/primitives.jsx";
import { Covered } from "../ui/covered.jsx";

// ══════════════════════════════════════════════════════
//  A PARENT WHO WORKS AT THE SCHOOL  (db/252; Kameel, 30 Dec 2026)
//
//  Somebody at the school linked a coach, a teacher or a volunteer to a boy by
//  hand. The safeguarding officer says yes too, or the principal where there is
//  none or she made the link. Until then that adult reads nothing of the boy as
//  a parent. It is drawn under its own row on Today, where SCRBRD asks for it.
//
//  And a pupil's own page of which one person at the school did both halves: he
//  said the boy was there and recorded the signed form, or added his account
//  with no parent on SCRBRD to ask. It opens nothing until a second says yes.
// ══════════════════════════════════════════════════════

/** Who waits, each with a yes and a no that is asked twice. @param {{ school: string, path: string, id: string, words: any }} p */
function Waiting({ school, path, id, words }) {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null)), [step, setStep] = useState(/** @type {any} */ (null)), [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false), [sure, setSure] = useState(/** @type {string | null} */ (null));
  const [said, setSaid] = useState(/** @type {{ ok: boolean, words: string } | null} */ (null));
  const read = useCallback(() => api(path).then((r) => { setRows((r?.rows ?? []).filter((/** @type {any} */ x) => x.schoolId === school)); setStep(isCovered(r) ? stepOf(r) : null); setFailed(false); },
    (e) => { const s = stepNeeded(e); setStep(s); setFailed(!s); }), [school, path]);
  useEffect(() => { read(); }, [read]);
  const line = { ...T.role.body, color: T.content.secondary, margin: 0, overflowWrap: /** @type {const} */ ("anywhere") };
  const say = async (/** @type {any} */ r, /** @type {boolean} */ yes) => {
    if (busy) return;
    setBusy(true); setSaid(null);
    try {
      await words.say(r, yes);
      setSaid({ ok: true, words: yes ? words.yes(r) : words.no(r) });
      setSure(null); await read();
    } catch (/** @type {any} */ e) { setSaid({ ok: false, words: stepNeeded(e) ? "Touch your phone first, then say it again. Nothing was changed." : e?.detail ?? "That did not go through. Nothing was changed." }); }
    setBusy(false);
  };
  if (step) return <Covered step={step} compact onRetry={read} testId={`${id}-covered`}/>;
  return (
    <div data-testid={id} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.md }}>
      {said && <p role={said.ok ? "status" : "alert"} data-testid={`${id}-said`} style={{ ...line, color: said.ok ? T.content.primary : T.semantic.criticalText }}>{said.words}</p>}
      {failed && <div style={{ display: "grid", gap: T.space.sm, justifyItems: "start" }}><p role="alert" style={line}>Couldn&apos;t read who is waiting.</p><Btn size="sm" variant="ghost" onClick={read}>Try again</Btn></div>}
      {rows === null && !failed && <p role="status" style={line}>Reading who is waiting…</p>}
      {rows?.map((r) => (
        <div key={r.id} data-testid={`${id}-row`} style={{ display: "grid", gap: T.space.sm, padding: T.space.md, border: `1px solid ${T.line.strong}`, borderRadius: T.radius.md, background: T.surface.raised }}>
          <p style={{ ...line, ...T.role.title.md, color: T.content.primary }}>{words.title(r)}</p>
          <p style={line}>{words.facts(r)}</p>
          <p style={line}>{sure === r.id ? words.sure(r) : words.check(r)}</p>
          <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
            {sure === r.id ? <>
              <Btn data-testid={`${id}-no-yes`} disabled={busy} onClick={() => say(r, false)}>No, end it</Btn>
              <Btn variant="ghost" disabled={busy} onClick={() => setSure(null)}>Go back</Btn>
            </> : <>
              <Btn data-testid={`${id}-yes`} disabled={busy} onClick={() => say(r, true)}>{busy ? "Working…" : words.button(r)}</Btn>
              <Btn variant="ghost" data-testid={`${id}-no`} disabled={busy} onClick={() => { setSaid(null); setSure(r.id); }}>No</Btn>
            </>}
          </div>
        </div>
      ))}
    </div>
  );
}

const PARENT = Object.freeze({
  say: (/** @type {any} */ r, /** @type {boolean} */ yes) => api(`/api/parent-links-second/${r.id}`, { method: "POST", body: { yes } }),
  title: (/** @type {any} */ r) => `Is ${r.parent} a parent of ${r.player}?`,
  facts: (/** @type {any} */ r) => `${r.player}${r.team ? `, ${r.team}` : ""}. ${r.parent} signs in as ${r.address}${r.worksAs.length ? ` and is here as ${r.worksAs.join(", ")}` : ""}. Linked by ${r.madeBy} on ${dayWords(r.madeOn)}.`,
  check: () => "Check it against the school's own file. A yes opens what any parent reads: his health details, whom to ring, his matches.",
  sure: () => "The link ends, and the office is told that you did not confirm it.",
  button: () => "Yes, a parent",
  yes: (/** @type {any} */ r) => `Confirmed. ${r.parent} is ${r.player}'s parent on SCRBRD, and his other parents are told.`,
  no: (/** @type {any} */ r) => `Not confirmed. ${r.parent} is not linked to ${r.player}, and the office is told.`,
});
/** db/264: his phone and a PIN, with no address to read. */
const NO_EMAIL = /with a PIN and no email$/;
/** A page, or (`pin`, db/265) a new PIN that a boy with no parent on SCRBRD chose at the office. */
const PAGE = Object.freeze({
  say: (/** @type {any} */ r, /** @type {boolean} */ yes) => api(`/api/pupil-seconds/${r.id}`, { method: "POST", body: { yes, ...(r.pin ? { pin: true } : {}) } }),
  title: (/** @type {any} */ r) => (r.pin ? `Did ${r.player} choose a new PIN himself?` : NO_EMAIL.test(r.address ?? "") ? `Is this ${r.player}'s own phone?` : `Is ${r.address} ${r.player}'s own account?`),
  facts: (/** @type {any} */ r) => (r.pin
    ? `${r.player}${r.team ? `, ${r.team}` : ""}. ${r.firstBy} said that he was at the office, and let him choose a new PIN on his phone. He saved it on ${dayWords(r.askedOn)} at ${r.askedTime}. No parent of his on SCRBRD can be told of it.`
    : `${r.player}${r.team ? `, ${r.team}` : ""}. ${r.firstBy} ${r.inPerson ? "said that he was there in person" : "added the account"} and recorded the signed form${r.signedBy ? `, signed by ${r.signedBy}` : ""}${r.signedOn ? ` on ${dayWords(r.signedOn)}` : ""}.`),
  check: (/** @type {any} */ r) => (r.pin ? "Ask him yourself, with his phone in his hand. Never ask what the PIN is. A yes makes it open his page."
    : `See him and his phone yourself, and the form. A yes opens his own page to ${NO_EMAIL.test(r.address ?? "") ? "that phone" : "that account"}: his team, his matches, his record.`),
  sure: (/** @type {any} */ r) => (r.pin ? "His phone stays locked, and the office is told that you did not confirm it." : "The account opens nothing, and the office is told that you did not confirm it."),
  button: (/** @type {any} */ r) => (r.pin ? "Yes, he did" : "Yes, it is his"),
  yes: (/** @type {any} */ r) => (r.pin ? `Confirmed. ${r.player}'s phone opens with his new PIN.` : NO_EMAIL.test(r.address ?? "") ? `Confirmed. ${r.player}'s own page opens with his PIN.` : `Confirmed. ${r.player}'s own page is open.`),
  no: (/** @type {any} */ r) => (r.pin ? `Not confirmed. ${r.player}'s phone is locked, and the office is told.` : `Not confirmed. Nothing of ${r.player}'s opened, and the office is told.`),
});

/** @param {{ school: string }} p */
export function SecondPerson({ school }) { return <Waiting school={school} path="/api/parent-links-second" id="second-person" words={PARENT}/>; }

/** @param {{ school: string }} p */
export function SecondPage({ school }) { return <Waiting school={school} path="/api/pupil-seconds" id="second-page" words={PAGE}/>; }
