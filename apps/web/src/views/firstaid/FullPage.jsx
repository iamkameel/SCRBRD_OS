import { useEffect, useRef } from "react";
import { T } from "../../design/tokens.js";
import { useBackCloses } from "../../lib/steps.js";

/** His big buttons: 56px tall, one to a row. */
export const bigBtn = () => ({ minHeight: "56px", width: "100%", padding: `${T.space.sm} ${T.space.lg}`, background: T.surface.base, color: T.content.primary, border: `2px solid ${T.line.strong}`, borderRadius: T.radius.md,
  cursor: "pointer", fontFamily: T.type.body, fontSize: "17px", fontWeight: 700, textAlign: /** @type {const} */ ("left"), boxSizing: /** @type {const} */ ("border-box") });
/** The one that does it: the app's lime, as every main button is. */
export const mainBtn = () => ({ ...bigBtn(), border: "2px solid transparent", background: T.light.action, color: T.light.actionInk, boxShadow: `inset 0 0 0 1px ${T.light.actionEdge}`, textAlign: /** @type {const} */ ("center") });

/**
 * A page of its own over the app, on a phone at a ground (db/239, db/254): what is behind it is not reached, and each view
 * starts at its top, on its heading. The heading is the caller's: `<h1 id={titleId} tabIndex={-1}>`.
 * @param {{ titleId: string, testid: string, view: string, back: string, onBack: () => void, backId: string, deep?: number, children: React.ReactNode }} props  `view`: what is shown, so a new one starts at its top; `deep`: how many steps back out of it
 */
export function FullPage({ titleId, testid, view, back, onBack, backId, deep = 1, children }) {
  const box = useRef(/** @type {HTMLElement | null} */ (null));
  useBackCloses(deep, onBack);
  const title = () => /** @type {HTMLElement | null} */ (box.current?.querySelector(`#${titleId}`) ?? null);
  useEffect(() => {
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const opener = /** @type {HTMLElement | null} */ (document.activeElement);
    return () => { document.body.style.overflow = was; opener?.focus?.(); };
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `title` reads the page as it stands
  useEffect(() => { title()?.focus({ preventScroll: true }); if (box.current) box.current.scrollTop = 0; }, [view]);
  const keys = (/** @type {React.KeyboardEvent} */ e) => {
    if (e.key === "Escape") { onBack(); return; }
    if (e.key !== "Tab" || !box.current) return;
    const all = [...box.current.querySelectorAll("button:not([disabled]), select, input")];
    const first = /** @type {HTMLElement} */ (all[0]), last = /** @type {HTMLElement} */ (all.at(-1));
    if (e.shiftKey && (document.activeElement === first || document.activeElement === title())) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  };
  return (
    <section ref={box} role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid={testid} onKeyDown={keys}
      style={{ position: "fixed", inset: 0, zIndex: 1000, overflowY: "auto", overscrollBehavior: "contain", background: T.surface.canvas, padding: `calc(${T.space.lg} + env(safe-area-inset-top)) 16px calc(${T.space.xl} + env(safe-area-inset-bottom))`, boxSizing: "border-box" }}>
      <div style={{ maxWidth: "520px", margin: "0 auto", display: "grid", gap: T.space.lg }}>
        <button type="button" className="os-state" data-testid={backId} onClick={onBack} style={{ ...bigBtn(), width: "auto", justifySelf: "start", minHeight: "48px", fontSize: "16px" }}>{back}</button>
        {children}
      </div>
    </section>
  );
}
