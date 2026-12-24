import { actWords, stepNeeded } from "../lib/secondStep.js";
import { Covered } from "../ui/covered.jsx";
import { useEffect, useId, useState } from "react";
import { PERSON_NAME_MAX, cleanPersonName, tidyPersonName } from "@scrbrd/policy/person-name";
import { D, T, textOn } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { FormBtn } from "./enrol.jsx";

/**
 * Correcting an adult's name, from People (db/203). A pupil's name is his
 * player record's (Squad, Edit Profile); lib/people.js mayRename() draws no
 * button beside one, and the server refuses one all the same.
 *
 * `GET /api/auth/users/:id/name` gives the name on record and how many match
 * sheets a new one would change; `POST` it corrects it. account_rename()
 * decides who may, keeps the record and tells the person; every refusal comes
 * with its sentence in `detail`, shown as it comes. The name the form was
 * opened on goes with the new one: if somebody else has corrected it since,
 * nothing is written and the sheet reads the record again. Another adult's
 * exact name at the school is saved only with a reason. The sheet says the current
 * name first, then what will change, then offers Save. No motion.
 */

const WORDS = {
  name_too_long: `Keep the name to ${PERSON_NAME_MAX} characters.`,
  name_letters: "Use letters, spaces, hyphens and apostrophes only. A full stop goes after a word or an initial, with a space after it. Write a click as !, straight before a letter.",
  signed_out: "You were signed out. Sign in again.",
  unread: "The name on record could not be read just now. Close this and try again.",
  unreachable: "The server did not answer. Read the list again before trying: the name may or may not have changed.",
};

/** What is wrong with a typed name, in words; null while there is nothing to say (empty, or as it was). */
export function nameProblem(typed) {
  const c = cleanPersonName(typed);
  return c.ok || c.reason === "name_required" ? null : WORDS[c.reason];
}

/** Whether Save is offered: a name that will do and is not the one on record. */
export const renameReady = (typed, current) => !!current && cleanPersonName(typed).ok && tidyPersonName(typed) !== current;

/** A refusal in words: the server's own sentence, or what we know without it. */
export const renameRefusalWords = (e, otherwise = WORDS.unreachable) =>
  e?.detail || (e?.status === 401 ? WORDS.signed_out : e?.status ? "The name was not changed. Read the list again and try once more." : otherwise);

/** What saving will do, line by line. */
export function renameLines({ was, name, sheets }) {
  const lines = [`Lists and screens show “${name}” in place of “${was}”.`];
  if (sheets > 0) lines.push(`${sheets === 1 ? "One match sheet" : `${sheets} match sheets`} still to be played ${sheets === 1 ? "changes" : "change"} too.`);
  lines.push("Matches already started or finished, signed forms and past records keep the old name.");
  lines.push("They are told their name was corrected, and the change goes on the school's audit log.");
  return lines;
}

/** What the list says afterwards. */
export const renamedWords = ({ name, was, told }) =>
  `Changed ${was} to ${name}. ${told === false ? "They could not be told: the account belongs to no school. Let them know yourself." : "They have been told."}`;

const SUB = () => ({ fontFamily: D.body, fontSize: "13px", lineHeight: 1.45, color: D.textSecondary });
const LABEL = () => ({ fontFamily: D.body, fontSize: "12px", fontWeight: 700, color: D.textSecondary });
const FIELD = () => ({ minHeight: "44px", boxSizing: "border-box", width: "100%", padding: "10px 12px", background: D.surf1,
  border: `1px solid ${D.border}`, borderRadius: D.md, color: D.textPrimary, fontFamily: D.body, fontSize: T.role.control.fontSize });

/**
 * The sheet, as drawn; stateless, so a test can draw each state.
 * `record`: { loading } | { name, sheets } | { words } (refused or unread, and
 * then there is nothing to type into). `needsWhy`: the name typed is another
 * adult's here, so Save waits for a reason.
 */
export function RenameSheet({ person, record, typed, onTyped, reason, onReason, busy, refusal, needsWhy, onSave, onCancel }) {
  const nameId = useId(), whyId = useId(), saysId = useId();
  const problem = nameProblem(typed);
  const fresh = renameReady(typed, record?.name);
  const ready = fresh && !(needsWhy && !reason?.trim());
  return (
    <form data-testid="account-name-form" aria-label={`Correct the name of ${person.name}`}
          onSubmit={(e) => { e.preventDefault(); if (ready && !busy) onSave?.(); }}
          style={{ display: "grid", gap: "8px", padding: "12px", borderRadius: D.md, boxSizing: "border-box",
                   border: `1px solid ${D.border}`, background: D.surf2, maxWidth: "560px", width: "100%" }}>
      {record?.loading && <div role="status" style={SUB()}>Reading the name on record…</div>}
      {record?.step && <Covered step={record.step} compact testId="account-name-covered"/>}
      {record?.words && <div role="alert" data-testid="account-name-refused" style={{ ...SUB(), color: textOn(D.rose) }}>{record.words}</div>}
      {record?.name && (
        <>
          <div data-testid="account-name-current" style={{ ...SUB(), overflowWrap: "anywhere" }}>
            Name on record: <strong style={{ color: D.textPrimary }}>{record.name}</strong>
          </div>
          <div style={{ display: "grid", gap: "4px" }}>
            <label htmlFor={nameId} style={LABEL()}>Correct name</label>
            <input id={nameId} data-testid="account-name-input" value={typed} maxLength={120} autoComplete="off" autoFocus disabled={busy}
                   aria-invalid={!!problem} aria-describedby={problem ? saysId : undefined}
                   onChange={(e) => onTyped?.(e.target.value)} style={FIELD()}/>
            {problem && <div id={saysId} role="alert" data-testid="account-name-problem" style={{ ...SUB(), color: textOn(D.rose) }}>{problem}</div>}
          </div>
          {fresh && (
            <>
              <ul data-testid="account-name-changes" aria-label="What will change"
                  style={{ margin: 0, paddingLeft: "18px", display: "grid", gap: "4px", ...SUB(), color: D.textPrimary, overflowWrap: "anywhere" }}>
                {renameLines({ was: record.name, name: tidyPersonName(typed), sheets: record.sheets }).map((l) => <li key={l}>{l}</li>)}
              </ul>
              <div style={{ display: "grid", gap: "4px" }}>
                <label htmlFor={whyId} style={LABEL()}>{needsWhy ? "Why? (kept on record; they are not shown it)" : "Why? (optional; kept on record; they are not shown it)"}</label>
                <input id={whyId} data-testid="account-name-reason" value={reason} maxLength={2000} autoComplete="off" disabled={busy} required={!!needsWhy}
                       onChange={(e) => onReason?.(e.target.value)} placeholder="e.g. Misspelt on the first list" style={FIELD()}/>
              </div>
            </>
          )}
        </>
      )}
      {refusal && <div role="alert" data-testid="account-name-refused" style={{ ...SUB(), color: textOn(D.rose) }}>{refusal}</div>}
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        {record?.name && <FormBtn type="submit" data-testid="account-name-save" disabled={busy || !ready}>{busy ? "Saving…" : "Save name"}</FormBtn>}
        <FormBtn type="button" variant="ghost" data-testid="account-name-cancel" disabled={busy} onClick={onCancel}>{record?.words || record?.step ? "Close" : "Cancel"}</FormBtn>
      </div>
    </form>
  );
}

/** The button for one account, and its sheet. @param {{ person: { id: string, name: string }, onRenamed?: (out: any) => void }} p */
export function RenameButton({ person, onRenamed }) {
  const [open, setOpen] = useState(false);
  const [record, setRecord] = useState(null);
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState("");
  const [taken, setTaken] = useState(null); // the name refused as another adult's here
  const url = `/api/auth/users/${encodeURIComponent(person.id)}/name`;

  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setRecord({ loading: true });
    api(url).then((r) => { if (live) { setRecord(r); setTyped(r.name); } },
                  (e) => { if (live) setRecord(stepNeeded(e) ? { step: stepNeeded(e), words: null } : { words: renameRefusalWords(e, WORDS.unread) }); });
    return () => { live = false; };
  }, [open, url]);

  if (!open) {
    return <FormBtn variant="ghost" data-testid={`account-name-${person.id}`} aria-label={`Edit the name of ${person.name}`}
                    onClick={() => { setRecord({ loading: true }); setReason(""); setRefusal(""); setTaken(null); setOpen(true); }}>Edit name</FormBtn>;
  }
  const save = async () => {
    setRefusal(""); setBusy(true);
    const name = tidyPersonName(typed);
    try {
      const out = await api(url, { method: "POST", body: { name, from: record.name, reason: reason.trim() || undefined } });
      setOpen(false);
      onRenamed?.(out);
    } catch (e) {
      setRefusal(actWords(e, renameRefusalWords(e)));
      if (e?.code === "name_in_use") setTaken(name);
      // The name on record is not the one shown: read it again, and keep what was typed.
      if (e?.code === "name_changed") setRecord(await api(url).catch((x) => ({ words: renameRefusalWords(x, WORDS.unread) })));
    }
    finally { setBusy(false); }
  };
  return <RenameSheet person={person} record={record} typed={typed} onTyped={(v) => { setTyped(v); setRefusal(""); }} reason={reason} onReason={setReason}
                      busy={busy} refusal={refusal} needsWhy={!!taken && taken === tidyPersonName(typed)} onSave={save} onCancel={() => setOpen(false)}/>;
}
