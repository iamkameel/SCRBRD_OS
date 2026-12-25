import { useEffect, useState } from "react";
import { D, textOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { actWords, isCovered, stepIn, stepNeeded } from "../lib/secondStep.js";
import { accountSignInLine, describeSignIn, isLastLive, removeSignInWords, signInWords } from "../lib/signins.js";
import { Covered } from "../ui/covered.jsx";
import { FormBtn } from "./enrol.jsx";

/**
 * The Google accounts that open somebody's account, from People, and "Remove
 * this sign-in" (SCRBRD-140 §3.7; db/215).
 *
 * `GET /api/auth/users/:id/sign-ins` lists them with part of each address;
 * `POST /api/auth/office/sign-ins/:id/revoke` ends one. Both are decided by
 * db/81's rule for acting on somebody else's account; lib/people.js
 * mayActOn() only decides whether to draw the button. A removal signs the
 * person out everywhere and tells them, and that Google account cannot open
 * the account again, which the sheet says before the tap. No motion.
 */

const SUB = () => ({ fontFamily: D.body, fontSize: "13px", lineHeight: 1.5, color: D.textSecondary });

/**
 * The sheet, as drawn; stateless, so a test can draw each state.
 * `read`: { loading } | { rows } | { words } (refused or unread) | { step }.
 */
export function SignInsSheet({ person, read, asking, busy, said, parent = false, onAsk, onKeep, onRemove, onClose, onRetry }) {
  const rows = read?.rows ?? [];
  return (
    <div role="group" data-testid="account-sign-ins" aria-label={`How ${person.name} signs in`}
      style={{ display: "grid", gap: "10px", padding: "12px", borderRadius: D.md, boxSizing: "border-box",
               border: `1px solid ${D.border}`, background: D.surf2, maxWidth: "560px", width: "100%" }}>
      {read?.loading && <div role="status" style={SUB()}>Reading how they sign in…</div>}
      {read?.step && <Covered step={read.step} compact onRetry={onRetry} testId="account-sign-ins-covered"/>}
      {read?.words && <div role="alert" data-testid="account-sign-ins-unread" style={{ ...SUB(), color: textOn(D.rose) }}>{read.words}</div>}
      {read?.rows && rows.length === 0 && <div data-testid="account-sign-ins-none" style={SUB()}>No Google account opens this account.</div>}
      {rows.length > 0 && (
        <ul style={{ margin: 0, padding: 0, display: "grid", gap: "10px" }}>
          {rows.map((r) => {
            const d = describeSignIn(r);
            return (
              <li key={r.id} data-testid={`account-sign-in-${d.live ? "live" : "removed"}`} style={{ listStyle: "none", display: "grid", gap: "6px" }}>
                <div style={{ ...SUB(), color: D.textPrimary, overflowWrap: "anywhere" }}><strong>{d.provider}</strong>{d.email ? ` (${d.email})` : ""}</div>
                <div style={SUB()}>{accountSignInLine(d)}</div>
                {d.live && asking !== r.id && (
                  <div><FormBtn variant="ghost" data-testid="account-sign-in-remove" disabled={busy} onClick={() => onAsk?.(r.id)}>Remove this sign-in</FormBtn></div>
                )}
                {d.live && asking === r.id && (
                  <div role="group" aria-label="Remove this sign-in?" data-testid="account-sign-in-confirm" style={{ display: "grid", gap: "8px" }}>
                    <div style={{ ...SUB(), color: D.textPrimary }}>{removeSignInWords(person.name, { last: isLastLive(rows, r.id), parent })}</div>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      <FormBtn data-testid="account-sign-in-yes" disabled={busy} onClick={() => onRemove?.(r.id)}>{busy ? "Removing…" : "Remove it"}</FormBtn>
                      <FormBtn variant="ghost" data-testid="account-sign-in-no" disabled={busy} onClick={onKeep}>Keep it</FormBtn>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {said && (
        <div role={said.ok ? "status" : "alert"} data-testid={said.ok ? "account-sign-in-done" : "account-sign-in-refused"}
          style={{ ...SUB(), color: said.ok ? D.textPrimary : textOn(D.rose) }}>{said.text}</div>
      )}
      <div><FormBtn variant="ghost" data-testid="account-sign-ins-close" disabled={busy} onClick={onClose}>Close</FormBtn></div>
    </div>
  );
}

/** The button for one account, and its sheet. @param {{ person: { id: string, name: string }, parent?: boolean }} p */
export function SignInsButton({ person, parent = false }) {
  const [open, setOpen] = useState(false);
  const [read, setRead] = useState(null);
  const [nonce, setNonce] = useState(0);
  const [asking, setAsking] = useState(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(null);

  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    api(`/api/auth/users/${encodeURIComponent(person.id)}/sign-ins`).then(
      (r) => { if (live) setRead(isCovered(r) ? { step: stepIn(r) } : { rows: r?.rows ?? [] }); },
      (e) => { if (live) setRead(stepNeeded(e) ? { step: stepNeeded(e) } : { words: signInWords(e, "unread") }); });
    return () => { live = false; };
  }, [open, nonce, person.id]);

  if (!open) {
    return <FormBtn variant="ghost" data-testid={`account-sign-ins-${person.id}`} aria-label={`How ${person.name} signs in`}
                    onClick={() => { setRead({ loading: true }); setAsking(null); setSaid(null); setOpen(true); }}>Google sign-ins</FormBtn>;
  }
  const remove = async (id) => {
    setBusy(true); setSaid(null);
    try {
      await api(`/api/auth/office/sign-ins/${encodeURIComponent(id)}/revoke`, { method: "POST" });
      setSaid({ ok: true, text: `Removed. ${person.name} is signed out on every device, and a notice tells them.` });
      setAsking(null);
      setNonce((n) => n + 1);
    } catch (e) { setSaid({ ok: false, text: actWords(e, signInWords(e)) }); }
    setBusy(false);
  };
  return <SignInsSheet person={person} read={read} parent={parent} asking={asking} busy={busy} said={said}
    onAsk={(id) => { setSaid(null); setAsking(id); }} onKeep={() => setAsking(null)} onRemove={remove}
    onRetry={() => setNonce((n) => n + 1)} onClose={() => setOpen(false)}/>;
}
