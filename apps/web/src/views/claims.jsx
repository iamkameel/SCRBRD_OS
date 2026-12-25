import { useState } from "react";
import { Covered } from "../ui/covered.jsx";
import { D, inkOn, textOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { couldNotRead } from "../lib/readState.js";
import { actWords } from "../lib/secondStep.js";
import { CLAIM_DONE, CLAIM_WITHHELD, describeClaim, signInWords } from "../lib/signins.js";

// ══════════════════════════════════════════════════════
//  SIGN-IN CLAIMS  (Settings → People; SCRBRD-140 §3.3)
//
//  A person signed in with Google and the address Google verified matches an
//  account the office enrolled, one that holds, or held, something. The server
//  never links that on an email alone: it answers "claim_required" and puts the
//  claim here. The office looks, as it would before issuing a code, and either
//  CONFIRMS (one tap; their next Google sign-in is that account), DECLINES, or
//  issues a code as it always could.
//
//  The row shows the account as the office enrolled it beside the address
//  Google verified, and never the Google account number. WHAT THE OFFICE IS
//  ASKED TO LOOK AT: is this the person? A different address, or an account
//  that was deactivated, is marked, because those are the cases the rule exists
//  for (a reassigned mailbox, §6).
//
//  Who sees the list is the database's: pending_claims() returns only claims on
//  accounts the caller may issue a code to, and confirm / decline refuse anyone
//  else in words (SIGN_IN_REFUSALS). The panel only asks.
//
//  A PUPIL'S CLAIM (db/122 §1d, Kameel 29 Oct 2026) is the school office's
//  and the principal's: they are shown its addresses, and they answer it. The
//  director of sport reads the row without them, and is told so instead of
//  being offered an answer she has nothing to judge by.
//
//  A LISTED PARENT (db/215, Kameel 24 Dec 2026: "Yes, principal or director of
//  sport can do it too"). The principal sees a parent's row and no other's. No
//  parent's row offers a code. Whoever listed her, and anybody who is family,
//  reads the row with a sentence in place of the answers. Each row says what
//  there is to judge by: her boys, who listed her and when, and whether Google
//  has opened the account before (lib/signins.js claimFacts()).
// ══════════════════════════════════════════════════════

const sub = () => ({ fontFamily: D.body, fontSize: "13px", lineHeight: 1.5, color: D.textSecondary });

function Act({ children, danger, disabled, ...rest }) {
  return (
    <button type="button" className="pressBtn" disabled={disabled} {...rest}
      style={{ minHeight: "44px", padding: "10px 16px", borderRadius: D.pill, boxSizing: "border-box",
        border: `1px solid ${danger ? D.border : "transparent"}`, background: danger ? "transparent" : D.indigo,
        color: danger ? D.textSecondary : inkOn(D.indigo), fontFamily: D.head, fontSize: "13px", fontWeight: 700,
        cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.5 : 1 }}>{children}</button>
  );
}

/** One claim, as drawn. Stateless, so a test can draw it. */
export function ClaimRow({ claim, busy, onConfirm, onDecline, onIssueCode }) {
  const c = describeClaim(claim);
  return (
    <li data-testid="claim" data-claim={c.id} style={{ listStyle: "none", padding: "12px 14px", borderRadius: D.md, border: `1px solid ${D.border}`, background: D.surf2 + "66" }}>
      <div style={{ fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary }}>{c.name}</div>
      {c.addressesWithheld
        // A pupil's: no addresses to judge by, so nothing to answer with here
        // (db/122 §1d). Said, not left as an empty row.
        ? !c.heldBack && <div data-testid="claim-withheld" style={{ ...sub(), marginTop: "4px", maxWidth: "62ch" }}>{CLAIM_WITHHELD}</div>
        : <>
            <div style={sub()}>The school has this account as <span data-testid="claim-enrolled" style={{ color: D.textPrimary, overflowWrap: "anywhere" }}>{c.enrolledAs}</span></div>
            <div style={sub()}>{c.provider} says the person signing in is <span data-testid="claim-google" style={{ color: D.textPrimary, overflowWrap: "anywhere" }}>{c.google}</span>
              {c.sameAddress ? " (the same address)" : " (a different address: check before you confirm)"}</div>
          </>}
      {c.facts.length > 0 && (
        <ul data-testid="claim-facts" style={{ ...sub(), margin: "4px 0", paddingLeft: "18px", color: D.textPrimary, overflowWrap: "anywhere" }}>
          {c.facts.map((f) => <li key={f}>{f}</li>)}
        </ul>
      )}
      <div style={sub()}>Asked {c.asked}{c.askedAgain ? `, and again ${c.askedAgain}` : ""}</div>
      {c.inactive && <div data-testid="claim-inactive" style={{ ...sub(), color: textOn(D.amber) }}>This account was deactivated. Look harder before you confirm.</div>}
      {c.heldBack && <div data-testid="claim-held-back" style={{ ...sub(), marginTop: "6px", maxWidth: "62ch", color: D.textPrimary }}>{c.heldBack}</div>}
      {!c.addressesWithheld && (!c.heldBack || c.otherConfirms) && (
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "10px" }}>
          {!c.otherConfirms && <Act disabled={busy} onClick={onConfirm} data-testid="claim-confirm" aria-label={`Confirm ${c.name}'s Google sign-in`}>{busy ? "Working…" : "Confirm it is them"}</Act>}
          {!c.parent && <Act danger disabled={busy} onClick={onIssueCode} data-testid="claim-code" aria-label={`Issue ${c.name} a code instead`}>Issue a code instead</Act>}
          <Act danger disabled={busy} onClick={onDecline} data-testid="claim-decline" aria-label={`Decline ${c.name}'s Google sign-in`}>Decline</Act>
        </div>
      )}
      {c.parent && !c.addressesWithheld && !c.heldBack && <div data-testid="claim-phone-first" style={{ ...sub(), marginTop: "8px", color: D.textPrimary }}>Phone her first, on the number the school already has.</div>}
    </li>
  );
}

/**
 * The panel. `rows` is the sign_in_claims read; `onChanged` is the cue to read
 * it again; `onIssueCode({ id, name })` is the People tab's own code issue
 * (POST /api/auth/invite, naming the account by its id), whose card shows the
 * code once. `codes`: may this reader issue one at all (user.invite).
 * `locked`: the second sign-in step keeps the list shut (its `step`), and
 * `error`: it could not be read. Neither is "Nothing is waiting".
 */
export function ClaimsPanel({ rows, loading, locked = false, step = null, error = null, onChanged, onIssueCode, codes = true, post = api }) {
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const act = async (c, what) => {
    setBusy(c.id); setNote(null);
    try {
      await post(`/api/auth/claims/${encodeURIComponent(c.id)}/${what}`, { method: "POST" });
      setNote({ tone: "ok", text: CLAIM_DONE[what === "confirm" ? "confirmed" : "declined"] });
      onChanged?.();
    } catch (e) { setNote({ tone: "error", text: actWords(e, signInWords(e)) }); }
    setBusy(null);
  };
  const list = rows ?? [];
  return (
    <div data-testid="claims" style={{ marginBottom: "16px", padding: "16px", borderRadius: D.lg, border: `1px solid ${list.length ? D.amber + "55" : D.border}`, background: D.surf1 }}>
      <div style={{ fontFamily: D.head, fontSize: "14px", fontWeight: 700, color: D.textPrimary }}>
        Google sign-ins waiting for you{list.length > 0 && <span data-testid="claims-count"> ({list.length})</span>}
      </div>
      <div style={{ ...sub(), margin: "3px 0 10px", maxWidth: "62ch" }}>
        {codes
          ? "Somebody signed in with a Google account whose address is one you enrolled. It is never linked without a person looking. If it is them, confirm; if you are not sure, issue a member of staff a code and hand it over. A parent or guardian is never given a code. Whoever listed them doesn't let them in: the principal, the director of sport or a colleague at the office does."
          : "A parent the school listed has signed in with Google. Somebody who did not list them looks before it opens anything. If it is them, confirm."}
      </div>
      {loading && list.length === 0 && <div style={sub()}>Reading the list…</div>}
      {!loading && locked && <Covered step={step} compact onRetry={onChanged} testId="claims-covered"/>}
      {!loading && !locked && error && <div role="alert" data-testid="claims-unread" style={{ ...sub(), color: D.textPrimary }}>{couldNotRead("the list")}.</div>}
      {!loading && !locked && !error && list.length === 0 && <div data-testid="claims-none" style={sub()}>Nothing is waiting.</div>}
      {list.length > 0 && (
        <ul style={{ margin: 0, padding: 0, display: "grid", gap: "8px" }}>
          {list.map((c) => (
            <ClaimRow key={c.id} claim={c} busy={busy === c.id}
              onConfirm={() => act(c, "confirm")} onDecline={() => act(c, "decline")}
              onIssueCode={() => onIssueCode?.({ id: c.user_id, name: c.account_name })}/>
          ))}
        </ul>
      )}
      {note && (
        <div role={note.tone === "error" ? "alert" : "status"} data-testid={note.tone === "error" ? "claims-error" : "claims-done"}
          style={{ ...sub(), marginTop: "10px", color: note.tone === "error" ? textOn(D.rose) : D.textPrimary }}>{note.text}</div>
      )}
    </div>
  );
}
