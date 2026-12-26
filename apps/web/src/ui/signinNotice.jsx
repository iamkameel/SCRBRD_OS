import { useId, useRef, useState } from "react";
import { T } from "../design/tokens.js";
import { SIGNIN_NOTICE, SIGNIN_NOTICE_HOW, SIGNIN_NOTICE_SHORT, SIGNIN_NOTICE_TITLE } from "../lib/signinNotice.js";

/**
 * What signing in with Google sends, where a person chooses it: the short line, and "How it works", which opens the
 * whole signed notice in its place and closes it again (docs/policy/SIGNIN_PRIVACY_NOTICE.md; Kameel, information
 * officer, 26 Dec 2026). Both are words already on the page, so it opens with no signal. Its Close gives focus back
 * to "How it works".
 * @param {{ testid: string, style: import("react").CSSProperties }} props
 */
export function SigninNotice({ testid, style }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const how = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const link = { background: "none", border: "none", cursor: "pointer", font: "inherit", fontWeight: 600, color: T.brand.blueText, textDecoration: "underline" };
  return (
    <div data-testid={testid} style={style}>
      {SIGNIN_NOTICE_SHORT}{" "}
      {/* 44px to tap without spreading the lines: the padding is taken back by the margin. */}
      <button type="button" ref={how} onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={open ? id : undefined} data-testid={`${testid}-how`}
        style={{ ...link, display: "inline", position: "relative", padding: "15px 6px", margin: "-15px -6px", whiteSpace: "nowrap" }}>{SIGNIN_NOTICE_HOW}</button>
      {open && (
        <div id={id} data-testid={`${testid}-full`} style={{ marginTop: "12px", paddingTop: "12px", borderTop: `1px solid ${T.line.normal}` }}>
          <strong style={{ color: T.content.primary }}>{SIGNIN_NOTICE_TITLE}</strong> {SIGNIN_NOTICE}
          <button type="button" onClick={() => { setOpen(false); how.current?.focus(); }} data-testid={`${testid}-close`}
            style={{ ...link, display: "block", minHeight: "44px", padding: "0 12px 0 0" }}>Close</button>
        </div>
      )}
    </div>
  );
}
