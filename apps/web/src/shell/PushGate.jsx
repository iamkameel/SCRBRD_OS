/**
 * Alerts, while the app is open (NOTIFICATIONS.md D15, D16). Two jobs:
 *
 *   - a person who switched alerts on here is registered again each time he
 *     opens the app signed in (lib/push.js openPush: silent, never a question);
 *   - a push that arrives refreshes his notices and draws one bar, "New
 *     notice", which opens it.
 *
 * Loaded after the app is up, and never awaited by it: a phone that cannot
 * fetch this has no bar, and everything else as before. On the pad it answers
 * the worker and draws nothing; the bar comes when the pad closes.
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { T } from "../design/tokens.js";
import { signedIn } from "../lib/api.js";
import { refresh, useNotifications } from "../lib/notifications.js";
import { openPush } from "../lib/push.js";
import { dismissWaiting, onWaiting, receive, take, waitingNotice } from "../lib/pushInbox.js";

const css = () => `
.push-bar{position:fixed;z-index:410;right:16px;bottom:calc(16px + env(safe-area-inset-bottom));display:flex;align-items:center;gap:4px;
  max-width:calc(100vw - 32px);box-sizing:border-box;padding:4px 4px 4px 16px;border-radius:${T.radius.md}}
@media(max-width:880px){.push-bar{left:8px;right:8px;max-width:none;bottom:calc(72px + env(safe-area-inset-bottom))}}
@media(prefers-reduced-motion:no-preference){.push-bar{animation:fadeUp .18s ease-out}}
.push-bar button{min-height:44px;min-width:44px;padding:0 14px;border:0;background:transparent;cursor:pointer;font-family:${T.type.body};font-size:14px}`;

/** @param {{ role: string, onPad: boolean, onOpen: (id: string) => void }} p */
export function PushGate({ role, onPad, onOpen }) {
  const now = useRef({ role, onPad, onOpen });
  now.current = { role, onPad, onOpen };
  const live = signedIn();

  useEffect(() => { if (live) void openPush(); }, [live]);

  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return undefined;
    const hear = (/** @type {MessageEvent} */ e) => {
      if (!e.data?.scrbrdPush) return;
      const r = receive(e.data, { signedIn: signedIn(), onPad: now.current.onPad });
      e.ports[0]?.postMessage(r.answer);
      take(r);
      if (r.act && signedIn()) void refresh(now.current.role, { force: true });
      if (r.act === "open" && r.id) now.current.onOpen(r.id);
    };
    sw.addEventListener("message", hear);
    return () => sw.removeEventListener("message", hear);
  }, []);

  const id = useSyncExternalStore(onWaiting, waitingNotice, waitingNotice);
  const { rows } = useNotifications(role);
  // Read already, on this screen or another phone: nothing left to say. Signed out: it was the last person's.
  const read = !!id && rows.some((n) => n.id === id && n.read);
  useEffect(() => { if (id && (read || (!live && !onPad))) dismissWaiting(); }, [id, read, live, onPad]);

  if (onPad) return null;
  const drawn = id && live && !read;
  return (
    // The live region is always here, so a screen reader hears the words arrive in it.
    <div role="status" data-testid="push-live">
      {drawn && <>
        <style>{css()}</style>
        <div className="push-bar" data-testid="push-bar"
          style={{ background: T.surface.raised, border: `1px solid ${T.line.strong}`, boxShadow: "0 6px 20px rgba(0,0,0,.28)" }}>
          <span style={{ flex: 1, fontFamily: T.type.body, fontSize: "14px", fontWeight: 600, color: T.content.primary }}>New notice</span>
          <button type="button" className="pressBtn" data-testid="push-bar-open" style={{ color: T.content.primary, fontWeight: 700 }}
            onClick={() => { dismissWaiting(); onOpen(id); }}>Open <span aria-hidden="true">›</span></button>
          <button type="button" className="pressBtn" data-testid="push-bar-dismiss" aria-label="Dismiss" style={{ color: T.content.secondary }}
            onClick={dismissWaiting}><span aria-hidden="true">✕</span></button>
        </div>
      </>}
    </div>
  );
}
