import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { teamLabel } from "@scrbrd/policy/teams";
import { D, T } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { posterDay, inviteWords } from "../lib/invites.js";
import { NO_LETTER, letterUrl, showCode } from "../lib/parentHome.js";
import { useBackCloses } from "../lib/steps.js";
import { Logo } from "../ui/logo.jsx";
import { Btn } from "../ui/primitives.jsx";
import { QrCode } from "../ui/qrCode.jsx";

// ══════════════════════════════════════════════════════
//  LETTERS HOME  (docs/design/BOY_NO_EMAIL.md section 2, db/266)
//
//  The office prints one page a boy, for his school bag. Each has a code of its
//  own, works once, for fourteen days, and only with his date of birth, which
//  is not on the page: the page says to ask at the office if it came to the
//  wrong house. No other boy is named on it. The code lets nobody in by itself:
//  a second person at the school, never the one who printed it, says yes.
//
//  FOLDED IN A BAG it still works: the square and the code sit inside a
//  quarter each, clear of the two folds, and his name is at the top, outside.
//
//  Paper is white and its ink is its own in either theme, so the colours here
//  are fixed and not tokens.
// ══════════════════════════════════════════════════════
const INK = "#0b1220", NIGHT = "#0a1a30", LIME = "#b9f227", HEAD = "'Syne',sans-serif", BODY = "'DM Sans',sans-serif";
// Shares of the page's own width, as the poster's are: the preview on a phone and the paper are one drawing. 1cqw is 2.1mm.
const CSS = `
.hl-page{container-type:inline-size;background:#fff;color:${INK};width:100%;aspect-ratio:210/297;overflow:hidden;box-sizing:border-box;position:relative}
.hl-top{position:absolute;inset:0 0 auto 0;height:36cqw;box-sizing:border-box;padding:4.6cqw 7cqw 0;background:${NIGHT};color:#f4f6f3;border-bottom:1cqw solid ${LIME};-webkit-print-color-adjust:exact;print-color-adjust:exact}
.hl-logo{position:absolute;right:7cqw;top:5cqw}.hl-logo .fb{--fb-w:17cqw!important}
.hl-school{font:600 2.7cqw/1.25 ${BODY};margin:0;max-width:58cqw;overflow-wrap:anywhere}
.hl-to{font:600 2.7cqw/1.3 ${BODY};margin:3.4cqw 0 0;color:${LIME}}
.hl-name{font:800 6.2cqw/1.08 ${HEAD};letter-spacing:-.02em;margin:.6cqw 0 0;overflow-wrap:anywhere}
.hl-name.long{font-size:4.4cqw}
.hl-side{font:600 3cqw/1.25 ${BODY};margin:1cqw 0 0}
.hl-words{position:absolute;left:7cqw;right:7cqw;top:40cqw;height:28cqw}
.hl-words h3{font:800 4.2cqw/1.12 ${HEAD};letter-spacing:-.01em;margin:0 0 1.6cqw;text-wrap:balance}
.hl-words p{font:500 2.5cqw/1.42 ${BODY};margin:0 0 1.2cqw;max-width:84cqw}
.hl-qr{position:absolute;left:7cqw;top:74.5cqw;width:37cqw;height:37cqw}
.hl-qr svg{width:100%!important;height:100%!important}
.hl-code{position:absolute;left:54cqw;right:7cqw;top:74.5cqw;height:37cqw;display:flex;flex-direction:column;justify-content:center}
.hl-code span{font:600 2.5cqw/1.35 ${BODY};text-wrap:balance}
.hl-code b{font:700 6.8cqw/1.2 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.02em;white-space:nowrap}
.hl-steps{position:absolute;left:7cqw;right:7cqw;top:114cqw;margin:0;padding:0;list-style:none;display:grid;grid-template-columns:1fr 1fr 1fr;gap:4cqw}
.hl-steps li{font:600 2.5cqw/1.35 ${BODY};display:grid;gap:.9cqw;align-content:start}
.hl-steps i{width:4.4cqw;height:4.4cqw;border-radius:50%;display:grid;place-items:center;font:700 2.5cqw/1 ${BODY};background:${LIME};-webkit-print-color-adjust:exact;print-color-adjust:exact}
.hl-foot{position:absolute;left:7cqw;right:7cqw;bottom:4.2cqw;border-top:.25cqw solid #b6bdc9;padding-top:1.5cqw}
.hl-foot p{font:500 2.05cqw/1.4 ${BODY};margin:0}
@media print{@page{size:A4 portrait;margin:0}
 html,body{background:#fff!important}
 body:has(.hl-sheet)>*:not(.hl-sheet){display:none!important}
 .hl-sheet{position:static!important;overflow:visible!important;padding:0!important;background:#fff!important;display:block!important}
 .hl-sheet .hl-page{width:210mm!important;height:296mm!important;aspect-ratio:auto;box-shadow:none!important;border-radius:0!important;max-width:none!important;margin:0!important;break-after:page}
 .hl-sheet .hl-page:last-child{break-after:auto}}
`;

/** One boy's page. @param {{ schoolName: string, side: string, url: string, row: { name: string, code: string, endsOn: string } }} p */
export function Letter({ schoolName, side, url, row }) {
  return (
    <article className="hl-page os-print-area" data-testid="letter-page" aria-label={`Letter for ${row.name}`} style={{ maxWidth: "560px", margin: "0 auto 18px", borderRadius: "10px", boxShadow: "0 8px 30px rgba(0,0,0,.25)" }}>
      <div className="hl-top">
        <div className="hl-logo"><Logo height={22} alt="SCRBRD"/></div>
        <p className="hl-school">{schoolName}</p>
        <p className="hl-to">For the parent or guardian of</p>
        <p className={`hl-name${row.name.length > 26 ? " long" : ""}`} data-testid="letter-name">{row.name}</p>
        <p className="hl-side">{side}</p>
      </div>
      <div className="hl-words">
        <h3>His cricket, on your phone</h3>
        <p>See his matches and his team, say when he can play, and give him his own sign-in. SCRBRD is the app his school uses for cricket.</p>
        <p>The school checks that you are his parent, usually by the end of the next school day. Nobody will phone you, and it costs nothing.</p>
      </div>
      <div className="hl-qr"><QrCode url={letterUrl(url, row.code)} label="Code to scan" testId="letter-qr" size="100%" radius="0"/></div>
      <div className="hl-code">
        <span>His letter&apos;s code</span>
        <b data-testid="letter-code">{showCode(row.code)}</b>
        <span data-testid="letter-ends">Works once, until {posterDay(row.endsOn)}.</span>
      </div>
      <ol className="hl-steps">
        {["Scan the square with your phone's camera.", "Sign in with your own Google account.", "Type his name and his date of birth."].map((s, i) => <li key={s}><i aria-hidden="true">{i + 1}</i><span>{s}</span></li>)}
      </ol>
      <div className="hl-foot">
        <p>No camera? Open the link in the team&apos;s group, and type the code there. Not your child? Give this page back to the school office.</p>
      </div>
    </article>
  );
}

/** The pages on the screen, and Print. @param {{ schoolName: string, team: string, url: string, rows: any[], onClose: () => void }} p */
function LetterSheet({ schoolName, team, url, rows, onClose }) {
  const sheet = useRef(/** @type {HTMLDivElement | null} */ (null)), from = useRef(document.activeElement), side = teamLabel(team);
  useBackCloses(1, onClose);
  useEffect(() => { sheet.current?.focus(); const was = from.current; return () => { if (was instanceof HTMLElement && was.isConnected) was.focus(); }; }, []);
  return createPortal(
    <div ref={sheet} tabIndex={-1} className="hl-sheet" role="dialog" aria-modal="true" aria-label={`Letters home, ${side}`} data-testid="letters-sheet" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 410, background: D.bg, overflowY: "auto", padding: "16px", boxSizing: "border-box", outline: "none" }}>
      <style>{CSS}</style>
      <div className="os-print-hide" style={{ maxWidth: "560px", margin: "0 auto 14px", display: "grid", gap: "10px" }}>
        <h2 style={{ margin: 0, fontFamily: D.head, fontSize: "20px", color: D.textPrimary }}>Letters home, {side}</h2>
        <p style={{ margin: 0, fontFamily: D.body, fontSize: "14px", lineHeight: 1.5, color: D.textSecondary }}>{rows.length === 1 ? "One page." : `${rows.length} pages, one a boy.`} Hand each boy his own. Somebody else at the school answers the parents who use them: whoever prints a letter doesn&apos;t.</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          <Btn data-testid="letters-print" onClick={() => window.print()}>Print</Btn>
          <Btn variant="ghost" data-testid="letters-close" onClick={onClose}>Close</Btn>
        </div>
      </div>
      {rows.map((r) => <Letter key={r.id} schoolName={schoolName} side={side} url={url} row={r}/>)}
    </div>, document.body);
}

/** "Print letters home for U15A?" @param {{ inviteId: string, url: string, schoolName: string, team: string }} p */
export function HomeLetters({ inviteId, url, schoolName, team }) {
  const [boys, setBoys] = useState(/** @type {any[] | null} */ (null)), [pages, setPages] = useState(/** @type {any[] | null} */ (null));
  const [busy, setBusy] = useState(false), [said, setSaid] = useState("");
  const line = { ...T.role.body, color: T.content.secondary, margin: 0 };
  const go = async (/** @type {() => Promise<void>} */ f) => { if (busy) return; setBusy(true); setSaid(""); try { await f(); } catch (e) { setSaid(inviteWords(e)); } setBusy(false); };
  const ask = () => go(async () => { setBoys((await api(`/api/invites/${inviteId}/letters`))?.rows ?? []); });
  const print = () => go(async () => { setPages((await api(`/api/invites/${inviteId}/letters`, { method: "POST" }))?.rows ?? []); });
  const some = (boys ?? []).filter((b) => !b.why), none = (boys ?? []).filter((b) => b.why);
  return (
    <div data-testid="home-letters" style={{ display: "grid", gap: T.space.sm, paddingTop: T.space.md, borderTop: `1px solid ${D.border}` }}>
      <h3 style={{ margin: 0, ...T.role.title.md, color: T.content.primary }}>{boys ? `Print letters home for ${team}?` : "Letters home"}</h3>
      {boys === null && <>
        <p style={line}>For parents who aren&apos;t in the team&apos;s group: a page for each boy&apos;s school bag, with a code of its own.</p>
        <div><Btn size="sm" variant="ghost" data-testid="letters-ask" disabled={busy} onClick={ask}>{busy ? "Reading the side…" : "Letters for his bag"}</Btn></div>
      </>}
      {boys && <>
        <p style={line}>{some.length === 0 ? "No boy on this side can have a letter yet." : `${some.length === 1 ? "One boy gets a page" : `${some.length} boys get a page each`}. A code works once, for 14 days, and only with his date of birth, which isn't on the page. Withdrawing the side's link ends them.`}</p>
        {none.length > 0 && <div data-testid="letters-none" style={{ display: "grid", gap: T.space.xs }}>
          <p style={{ ...line, color: T.content.primary, fontWeight: 600 }}>{none.length === 1 ? "One boy gets no letter" : `${none.length} boys get no letter`}</p>
          {none.map((b) => <p key={b.id} data-why={b.why} style={line}>{b.name}: {NO_LETTER[b.why] ?? "The office links his parents itself."}</p>)}
        </div>}
        <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
          {some.length > 0 && <Btn data-testid="letters-make" disabled={busy} onClick={print}>{busy ? "Making them…" : some.length === 1 ? "Print 1 letter" : `Print ${some.length} letters`}</Btn>}
          <Btn variant="ghost" data-testid="letters-not-now" disabled={busy} onClick={() => setBoys(null)}>Not now</Btn>
        </div>
      </>}
      {said && <p role="alert" data-testid="letters-problem" style={{ ...line, color: T.semantic.criticalText }}>{said}</p>}
      {pages && <LetterSheet schoolName={schoolName} team={team} url={url} rows={pages} onClose={() => setPages(null)}/>}
    </div>
  );
}
