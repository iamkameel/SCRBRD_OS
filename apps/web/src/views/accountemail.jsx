/**
 * A mistyped email address put right, from People (db/230; Kameel, 25 Dec 2026),
 * on an account nobody has signed in to yet. account_address_correct() decides
 * who may and does the rest; every refusal comes with its sentence in `detail`,
 * shown as it comes, and an account that has signed in is told what to do
 * instead. The address the form was opened on goes with the new one: if somebody
 * else has corrected it since, nothing is written and the form reads it again.
 */
import { useEffect, useId, useState } from "react";
import { D, T, textOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { actWords, stepNeeded } from "../lib/secondStep.js";
import { Covered } from "../ui/covered.jsx";
import { FormBtn } from "./enrol.jsx";

const words = (e, otherwise) => e?.detail || (e?.status === 401 ? "You were signed out. Sign in again." : otherwise);
const UNREAD = "The address on record could not be read just now. Close this and try again.";
const UNSAVED = "The server did not answer. Read the list again before trying: the address may or may not have changed.";

/** What the list says afterwards, and what comes next. */
export function correctedWords(name, { email, was, parent, lines, unchecked, unread }) {
  return [`${name}'s email address is now ${email}. ${was} no longer works.`,
    parent ? "They sign in with Google at the new address, and somebody other than you confirms that first sign-in."
      : "A sign-in code given before this no longer works: give a new one, or they sign in with Google at the new address.",
    unchecked > 0 ? "The check of this parent's link no longer stands: it waits, on the child's Edit Profile, for somebody who neither made the link nor corrected the address."
      : unread > 0 ? "This parent's link is unread again: somebody other than you reads it, under Parent links." : "",
    lines > 0 ? `${lines === 1 ? "One line" : `${lines} lines`} with the old address came off the school's lists. Add ${lines === 1 ? "it" : "them"} again with the right one if it is still needed.` : "",
  ].filter(Boolean).join(" ");
}

/** The button for one account, and its form. @param {{ person: { id: string, name: string }, onCorrected?: (out: any) => void }} p */
export function CorrectEmailButton({ person, onCorrected }) {
  const [open, setOpen] = useState(false);
  const [record, setRecord] = useState(null);   // { loading } | { email, parent, checked } | { words } | { step }
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState("");
  const id = useId();
  const url = `/api/auth/users/${encodeURIComponent(person.id)}/email`;
  const failed = (e) => (stepNeeded(e) ? { step: stepNeeded(e) } : { words: words(e, UNREAD) });

  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    api(url).then((r) => { if (live) { setRecord(r); setTyped(r.email); } }, (e) => { if (live) setRecord(failed(e)); });
    return () => { live = false; };
  }, [open, url]);

  if (!open) {
    return <FormBtn variant="ghost" data-testid={`account-email-${person.id}`} aria-label={`Correct the email of ${person.name}`}
                    onClick={() => { setRecord({ loading: true }); setRefusal(""); setOpen(true); }}>Correct email</FormBtn>;
  }
  const next = typed.trim().toLowerCase();
  const ready = !!record?.email && next !== record.email.trim().toLowerCase() && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(next);
  const save = async () => {
    setRefusal(""); setBusy(true);
    try {
      const out = await api(url, { method: "POST", body: { email: next, from: record.email } });
      setOpen(false);
      onCorrected?.(out);
    } catch (e) {
      setRefusal(actWords(e, words(e, UNSAVED)));
      if (e?.code === "address_changed") setRecord(await api(url).catch(failed));
    } finally { setBusy(false); }
  };
  const say = { ...T.role.body, color: D.textSecondary, margin: 0, overflowWrap: "anywhere" };
  return (
    <form data-testid="account-email-form" aria-label={`Correct the email of ${person.name}`} noValidate
          onSubmit={(e) => { e.preventDefault(); if (ready && !busy) save(); }}
          style={{ display: "grid", gap: "8px", padding: "12px", borderRadius: D.md, boxSizing: "border-box",
                   border: `1px solid ${D.border}`, background: D.surf2, maxWidth: "560px", width: "100%" }}>
      {record?.loading && <p role="status" style={say}>Reading the address on record…</p>}
      {record?.step && <Covered step={record.step} compact testId="account-email-covered"/>}
      {record?.words && <p role="alert" data-testid="account-email-refused" style={{ ...say, color: textOn(D.amber) }}>{record.words}</p>}
      {record?.email && (
        <>
          <p data-testid="account-email-current" style={say}>On record: <strong style={{ color: D.textPrimary }}>{record.email}</strong></p>
          <div style={{ display: "grid", gap: "4px" }}>
            <label htmlFor={id} style={{ ...T.role.label, color: D.textSecondary }}>Correct email address</label>
            <input id={id} data-testid="account-email-input" type="email" value={typed} maxLength={200} autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={busy}
                   onChange={(e) => { setTyped(e.target.value); setRefusal(""); }}
                   style={{ minHeight: "44px", boxSizing: "border-box", width: "100%", padding: "10px 12px", background: D.surf1, border: `1px solid ${D.border}`,
                            borderRadius: D.md, color: D.textPrimary, fontFamily: D.body, fontSize: T.role.control.fontSize }}/>
          </div>
          {ready && (
            <ul data-testid="account-email-changes" aria-label="What will change" style={{ ...say, color: D.textPrimary, paddingLeft: "18px", display: "grid", gap: "4px" }}>
              <li>The old address stops working at once, with any code given for this account.</li>
              {record.parent && <li>Somebody else confirms their first sign-in.</li>}
              {record.checked > 0 && <li>The check of their link to a child is undone. It waits until somebody checks it again: not you, and not whoever made the link.</li>}
              <li>They are not told, because the address was wrong. Tell them yourself. The change goes on the school's audit log.</li>
            </ul>
          )}
        </>
      )}
      {refusal && <p role="alert" data-testid="account-email-refused" style={{ ...say, color: textOn(D.rose) }}>{refusal}</p>}
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        {record?.email && <FormBtn type="submit" data-testid="account-email-save" disabled={busy || !ready}>{busy ? "Saving…" : "Save address"}</FormBtn>}
        <FormBtn type="button" variant="ghost" data-testid="account-email-cancel" disabled={busy} onClick={() => setOpen(false)}>{record?.email ? "Cancel" : "Close"}</FormBtn>
      </div>
    </form>
  );
}
