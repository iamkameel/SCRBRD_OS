import { useEffect, useRef, useState } from "react";
import { T } from "../design/tokens.js";
import { api, ApiError } from "../lib/api.js";
import { AFTER_WORDS, REFUSAL_WORDS, contactMessage, hurtLead, hurtMessage, relationWords, sheetLead, smsHref, telHref, whatsappHref } from "../lib/contactParent.js";
import { Modal } from "../ui/primitives.jsx";
import { useBackCloses } from "../lib/steps.js";

/**
 * "CONTACT THE PARENT": the sheet the queue's S7 row opens (lib/contactParent.js; PARENT_UNANSWERED §(c)).
 *
 * Several boys: the sheet lists them first, and nothing is read until one is chosen. One boy (or one chosen):
 * GET /api/matches/:id/contact-parent/:boy, which the server answers only for a reader who holds
 * player.emergency.read for him, on a fixture his side plays, and logs (who, which boy, which fixture, when, why).
 * Each Call, SMS, WhatsApp or copy tap is logged too, with its channel (POST, best effort: a failed log never stops
 * the call). Nothing here records the parent's answer.
 *
 * In the app only: no push, no lock screen. tel: and sms: may do nothing on a desktop, so each number is also text
 * to select and a Copy button. Nothing animates.
 *
 * Lazy-loaded by views/needsyou.jsx, so Today's bundle carries none of it until the door is tapped.
 *
 * @param {{ matchId: string, boys: {id: string, name: string}[], hurt?: boolean, onClose: () => void }} p
 *   `hurt`: he came off hurt (db/226), which is what the words are then about, and not an answer to chase.
 */
export function ContactParentSheet({ matchId, boys, hurt = false, onClose }) {
  const [boyId, setBoyId] = useState(boys.length === 1 ? boys[0].id : null);
  const boy = boys.find((b) => b.id === boyId) ?? null;
  useBackCloses(boys.length > 1 && !!boy, () => setBoyId(null));
  return (
    <Modal title={boys.length === 1 || boy ? "Contact the parent" : "Contact the parents"} onClose={onClose} width="460px">
      <div data-testid="contact-parent-sheet" style={{ display: "grid", gap: T.space.md }}>
        {boy
          ? <BoyContacts key={boy.id} matchId={matchId} boy={boy} hurt={hurt} onBack={boys.length > 1 ? () => setBoyId(null) : null}/>
          : <BoyList boys={boys} onPick={setBoyId}/>}
      </div>
    </Modal>
  );
}

const lineStyle = () => ({ ...T.role.body, color: T.content.secondary, margin: 0 });
const pillStyle = () => ({ display: "inline-flex", alignItems: "center", justifyContent: "center", minHeight: `${T.floor.target}px`, minWidth: `${T.floor.target}px`,
  padding: `0 ${T.space.lg}`, background: "transparent", color: T.content.primary, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.pill,
  cursor: "pointer", textDecoration: "none", boxSizing: /** @type {const} */ ("border-box"), ...T.role.body, fontWeight: 600 });

/** @param {{ boys: {id: string, name: string}[], onPick: (id: string) => void }} p */
function BoyList({ boys, onPick }) {
  return (
    <>
      <p style={{ ...lineStyle(), color: T.content.primary }}>These boys haven't answered. Choose one to see who to contact:</p>
      <ul style={{ margin: 0, padding: 0, display: "grid", gap: T.space.xs }}>
        {boys.map((b) => (
          <li key={b.id} style={{ listStyle: "none" }}>
            <button type="button" className="os-state" data-testid="contact-parent-boy" data-player={b.id} onClick={() => onPick(b.id)}
              style={{ ...pillStyle(), width: "100%", justifyContent: "space-between", borderRadius: T.radius.md, overflowWrap: "anywhere", textAlign: "left" }}>
              <span>{b.name}</span><span aria-hidden="true">›</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** @param {{ matchId: string, boy: {id: string, name: string}, hurt: boolean, onBack: (() => void) | null }} p */
function BoyContacts({ matchId, boy, hurt, onBack }) {
  const [read, setRead] = useState(/** @type {{state: "reading"} | {state: "error", words: string} | {state: "ok", data: any}} */ ({ state: "reading" }));
  const path = `/api/matches/${encodeURIComponent(matchId)}/contact-parent/${encodeURIComponent(boy.id)}`;
  useEffect(() => {
    let live = true;
    api(path).then((data) => { if (live) setRead({ state: "ok", data }); })
      .catch((/** @type {any} */ e) => {
        if (!live) return;
        const code = e instanceof ApiError ? e.code : null;
        setRead({ state: "error", words: (code && REFUSAL_WORDS[code]) || "His contacts could not be read. Try again in a moment." });
      });
    return () => { live = false; };
  }, [path]);
  /** Logs one tap, best effort: the call goes ahead whatever the log answers. @param {string} channel @param {string} which */
  const logTap = (channel, which) => { api(path, { method: "POST", body: { channel, which }, keepalive: true }).catch(() => {}); };
  // Focus follows the choice: once his contacts are drawn, the lead line is where a keyboard or screen reader is.
  const leadRef = useRef(/** @type {HTMLParagraphElement | null} */ (null));
  useEffect(() => { if (read.state === "ok") leadRef.current?.focus(); }, [read.state]);

  const back = onBack && (
    <button type="button" className="os-state" data-testid="contact-parent-back" onClick={onBack} style={{ ...pillStyle(), justifySelf: "start" }}>
      <span aria-hidden="true">‹</span>&nbsp;Another boy
    </button>
  );
  if (read.state === "reading") return <>{back}<p role="status" style={lineStyle()}>Reading {boy.name}'s contacts…</p></>;
  if (read.state === "error") return <>{back}<p role="alert" data-testid="contact-parent-error" style={{ ...lineStyle(), color: T.content.primary }}>{read.words}</p></>;

  const d = read.data;
  const name = d?.boy?.name || boy.name;
  const message = (hurt ? hurtMessage : contactMessage)({ sender: d?.sender?.firstName, team: d?.fixture?.team, school: d?.fixture?.school, boyFirst: d?.boy?.firstName, fixture: d?.fixture ?? {} });
  const contacts = Array.isArray(d?.contacts) ? d.contacts : [];
  return (
    <>
      {back}
      <p ref={leadRef} tabIndex={-1} data-testid="contact-parent-lead" style={{ outline: "none", ...lineStyle(), color: T.content.primary, fontWeight: 600, overflowWrap: "anywhere" }}>{(hurt ? hurtLead : sheetLead)(name, d?.fixture ?? {})}</p>
      {contacts.length === 0
        ? <p data-testid="contact-parent-none" style={lineStyle()}>No number is on record for {name}. The office keeps his emergency contacts.</p>
        : (
          <ul style={{ margin: 0, padding: 0, display: "grid", gap: T.space.sm }}>
            {contacts.map((/** @type {any} */ c) => (
              <li key={c.priority} data-testid="contact-parent-contact" style={{ listStyle: "none", display: "grid", gap: T.space.xs, padding: T.space.md, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md }}>
                <span style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, overflowWrap: "anywhere" }}>
                  {c.name} <span style={{ fontWeight: 400, color: T.content.secondary }}>· {relationWords(c.relationship)}</span>
                </span>
                <NumberLine phone={c.phone} which="phone" message={message} onTap={logTap}/>
                {c.phoneAlt && <NumberLine phone={c.phoneAlt} which="phone_alt" message={message} onTap={logTap}/>}
              </li>
            ))}
          </ul>
        )}
      {contacts.length > 0 && (
        <p data-testid="contact-parent-message" style={{ ...lineStyle(), overflowWrap: "anywhere" }}>
          SMS and WhatsApp open with this message, which you can change before you send it: “{message}”
        </p>
      )}
      {!hurt && <p data-testid="contact-parent-after" style={lineStyle()}>{AFTER_WORDS}</p>}
    </>
  );
}

/** One number: the number as text, and Call, SMS, WhatsApp and Copy. @param {{ phone: string, which: string, message: string, onTap: (channel: string, which: string) => void }} p */
function NumberLine({ phone, which, message, onTap }) {
  const [copied, setCopied] = useState(false);
  const tel = telHref(phone), sms = smsHref(phone, message), wa = whatsappHref(phone, message);
  const copy = async () => {
    onTap("copy", which);
    try { await navigator.clipboard.writeText(phone); setCopied(true); }
    catch { setCopied(false); }
  };
  const pill = pillStyle();
  return (
    <div style={{ display: "grid", gap: T.space.xs }}>
      <span data-testid="contact-parent-number" style={{ ...T.role.figure.sm, color: T.content.primary, userSelect: "all", overflowWrap: "anywhere" }}>{phone}</span>
      <div style={{ display: "flex", flexWrap: "wrap", gap: T.space.xs }}>
        {tel && <a href={tel} data-testid="contact-parent-call" onClick={() => onTap("call", which)} style={pill}>Call</a>}
        {sms && <a href={sms} data-testid="contact-parent-sms" onClick={() => onTap("sms", which)} style={pill}>SMS</a>}
        {wa && <a href={wa} target="_blank" rel="noopener noreferrer" data-testid="contact-parent-whatsapp" onClick={() => onTap("whatsapp", which)} style={pill}>WhatsApp</a>}
        <button type="button" className="os-state" data-testid="contact-parent-copy" onClick={copy} style={pill}>Copy number</button>
        {copied && <span role="status" data-testid="contact-parent-copied" style={{ ...T.role.body, color: T.content.secondary, alignSelf: "center" }}>Copied</span>}
      </div>
    </div>
  );
}
