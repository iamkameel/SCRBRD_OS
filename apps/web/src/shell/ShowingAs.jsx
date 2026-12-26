import { useMemo } from "react";
import { T } from "../design/tokens.js";
import { useLive } from "../lib/live.js";
import { profile } from "../lib/session.js";
import { shownAssignments, useShownAs } from "../lib/showAs.js";
import { useQueue } from "../views/cockpit/useQueue.js";
import { needsYouRows } from "../views/needsyou.jsx";

/**
 * Said at the top of Today (or Home) while SCRBRD is shown as one of a person's roles (lib/showAs.js): which one, the
 * way back to everything, and how much waits for him under the others, so that choosing one never hides what he owes.
 * The count is To resolve's own, over everything he holds, less what this Today lists.
 * @param {{ role: string, onShow: (as: string | null) => void }} props
 */
export function ShowingAs({ role, onShow }) {
  const as = useShownAs();
  if (!as) return null;
  return (
    <div className="os-page" data-testid="showing-as" style={{ marginBottom: "12px" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0 12px", padding: "4px 14px", border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md, background: T.surface.raised }}>
        <span style={{ fontFamily: T.type.body, fontSize: "14px", lineHeight: 1.4, color: T.content.primary, overflowWrap: "anywhere", minWidth: 0 }}>
          Showing as {as.words}<Elsewhere role={role}/>
        </span>
        <button type="button" onClick={() => onShow(null)} className="pressBtn os-state" data-testid="show-everything"
          style={{ minHeight: "44px", padding: "0 4px", background: "transparent", border: "none", cursor: "pointer", fontFamily: T.type.body, fontSize: "14px", fontWeight: 600, color: T.content.primary, textDecoration: "underline" }}>
          Show everything
        </button>
      </div>
    </div>
  );
}

/** "3 more under Everything", once both have been counted; nothing where there is none. */
function Elsewhere({ role }) {
  const { rows: matches } = useLive("matches", role);
  const now = useMemo(() => Date.now(), []);
  const all = profile()?.assignments ?? [], his = shownAssignments();
  const every = useQueue({ matches, assignments: all, now, onOpen: true });
  const mine = useQueue({ matches, assignments: his, now, onOpen: true });
  if (!every.reader || every.header.loading || (mine.reader && mine.header.loading)) return null;
  const listed = new Set(mine.reader ? needsYouRows(mine, his).map((r) => r.id) : []);
  const more = needsYouRows(every, all).filter((r) => !listed.has(r.id)).length;
  return more > 0 ? <span data-testid="showing-more">. {more} more under Everything</span> : null;
}
