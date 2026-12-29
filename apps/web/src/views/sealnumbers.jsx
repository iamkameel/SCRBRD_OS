import { useCallback, useEffect, useId, useState } from "react";
import { D } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { whoIsAsked } from "../lib/secondStep.js";
import { isOwner, saidOf } from "../lib/phoneStep.js";
import { StepButton, StepSaid } from "../ui/stepAsk.jsx";
import { PhoneFirst, PhoneReady, usePhoneFirst } from "./phoneFirst.jsx";

const P = () => ({ margin: 0, fontFamily: D.body, fontSize: "13px", lineHeight: 1.55, color: D.textPrimary });
const numbers = (/** @type {number} */ n) => (n === 1 ? "1 number" : `${n} numbers`);

/** What a refusal says, by the server's word for it. @type {Record<string, string>} */
const SAYS = {
  pass_first: "Touch your own phone first, then press it again.",
  not_confirmed: "Set up and confirm your own phone first, here. Nothing was changed.",
  numbers_not_kept_yet: "The server can't read its keys. Nothing was changed.",
  key_wrong: "The server's keys are not the ones the other numbers were locked with. Nothing was changed.",
};

/**
 * "Lock the 3 numbers on file" (db/238; IDENTITY_NUMBERS §9 step 3): the identity numbers written before there were keys,
 * sealed by the server at the owner's word. A count and never a number. Drawn only for the owner, once the server says its
 * keys are read and some are still kept plain; gone when none is. His own confirmed phone is touched first.
 */
export function SealNumbers() {
  const id = useId(), owner = isOwner(/** @type {any} */ (whoIsAsked().assignments));
  const [left, setLeft] = useState(0), [busy, setBusy] = useState(false), phone = usePhoneFirst("seal-numbers-go");
  const [said, setSaid] = useState(""), [done, setDone] = useState("");
  const read = useCallback(() => api("/api/platform/identity-numbers").then((r) => setLeft(r?.kept === true ? r.notSealed ?? 0 : 0), () => {}), []);
  useEffect(() => { if (owner) void read(); }, [owner, read]);
  useEffect(() => { if (phone.ready) setSaid(""); }, [phone.ready]);
  if (!left && !done) return null;
  const seal = async () => {
    setBusy(true); setSaid(""); phone.ask();
    try {
      const r = await api("/api/platform/identity-numbers/seal", { method: "POST" });
      setDone(`${r.sealed === 1 ? "1 number is" : `${r.sealed} numbers are`} locked.${r.toCheck ? ` ${r.toCheck} did not pass a check, and ${r.toCheck === 1 ? "is" : "are"} on the school office's list to ask the family about.` : ""}`);
      setLeft(0);
    } catch (/** @type {any} */ e) {
      phone.ask(e);
      setSaid(SAYS[e?.code] ?? `Nothing was changed. ${saidOf(e)}`);
    }
    setBusy(false);
  };
  return (
    <section aria-labelledby={id} data-testid="platform-part-seal-numbers" data-left={left}
      style={{ background: D.surf1, border: `1px solid ${D.border}`, borderRadius: D.lg, padding: "14px 16px", minWidth: 0, display: "grid", gap: "12px" }}>
      <h3 id={id} style={{ fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary, margin: 0 }}>Identity numbers not locked yet</h3>
      {done ? <p role="status" data-testid="seal-numbers-done" style={P()}>{done}</p> : <>
        <p style={P()}>{numbers(left)} {left === 1 ? "was" : "were"} written before the server had its keys, so {left === 1 ? "it is" : "they are"} kept as typed. Locking changes nothing on any screen: every one is locked or none is, and it is recorded.</p>
        <PhoneReady on={phone.ready}>Lock the {numbers(left)} on file</PhoneReady>
        <span><StepButton first busy={busy} testId="seal-numbers-go" onClick={() => { void seal(); }}>Lock the {numbers(left)} on file</StepButton></span>
        <StepSaid testId="seal-numbers-said">{said}</StepSaid>
        {phone.open && <PhoneFirst testId="seal-numbers-first" back={`Lock the ${numbers(left)} on file`}/>}
      </>}
    </section>
  );
}
