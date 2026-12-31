import { isCovered } from "../lib/secondStep.js";
import { CoveredWhere } from "../ui/covered.jsx";
import { useEffect, useState } from "react";
import { D, textOn } from "../design/tokens.js";
import { Badge, Card, EmptyState, ReadState, SectionHeader } from "../ui/primitives.jsx";
import { useNotifications, report, reportable, asksIfHurt, confirmsResult, noticeInAddress, dropNoticeFromAddress, snapshot } from "../lib/notifications.js";
import { requestHurt, requestResult } from "../lib/cockpitNav.js";
import { readState } from "../lib/readState.js";
import { Icon } from "../ui/icons.jsx";
import { liftable } from "../lib/staffRegister.js";
import { LiftPause } from "./liftPause.jsx";
import { holdsAsHeld } from "../lib/held.js";
import { requestFix } from "../lib/fixNote.js";
import { personaOf, useNav } from "../lib/features.js";
import { ownRecordId } from "../lib/family.js";
import { noticeKindWord, urgentWord } from "../lib/words.js";
import { byDay, followSubject, schoolNames, schoolOf, subjectLink, timeWords } from "../lib/noticeList.js";
import { DayHeading, ReportButton, SchoolLine, SubjectLink, UnreadDot, UnreadWord } from "./noticeParts.jsx";

/**
 * Notices (docs/design/NOTIFICATIONS.md D17): the staff's, and the pupil's (DESIGN_DIRECTION §2.1: the bell is his
 * way in, Player 5). The parent's is views/family/family.jsx FamilyNotices; both draw the list the same way
 * (redesign slice 17, Flow C, lib/noticeList.js):
 *
 *   - in day groups, "Today", "Yesterday", "Mon 23 Nov", by Johannesburg's day, each notice with its time;
 *   - an unread notice carries a dot, and its title's button says "Unread" to a screen reader;
 *   - opened, a notice links to its subject where this reader's app has the screen for it ("See the fixture");
 *     the link only navigates, and the screen it opens asks its own read. None on a withdrawn notice;
 *   - a notice names its school only when this person's notices come from more than one.
 *
 * A pupil reads here exactly what my_notifications returns to him, and nothing more: nothing on this screen
 * widens or narrows the list. His links are his own app's (his Matches, his Me), never a staff screen.
 *
 * The list and the count come from the one store every badge reads
 * (lib/notifications.js): the rows the server agreed to send this person, and
 * the server's count of the unread among them. Read state is the server's,
 * per person, on every device — this screen holds only which notice is open.
 *
 * Opening a notice marks it read. A notice behind more than news.read (an
 * injury, a welfare flag, a lift, a referral) lists its title only, and its
 * body is read when it is opened; the server logs that open. A notice taken
 * back opens as one sentence, "This notice was withdrawn on …", and one that
 * is no longer this person's as "This notice is no longer available."
 *
 * A safeguarding officer's notice that an account has been paused from asking
 * (db/93) carries "Lift the pause" (views/liftPause.jsx); only a DSO is sent it.
 *
 * A notice somebody wrote (a post's notice) carries "Report": one tap sends it
 * to the school's safeguarding officer (D11, CSA SG-9 rule 4), and the row
 * says it was reported. Who reported it is never shown to whoever posted it.
 *
 * A safeguarding notice carries "Open the inbox" for a Safeguarding Officer
 * (EXPERIENCE_PASS Q7, Slice 6): he lands on Today like everyone else, and the
 * bell's `high` notice, which names nobody, takes him to his inbox in one tap,
 * landed on it (scrolled to and focused, lib/fixNote.js), below the screen's DSO card.
 * Drawn only for a holder of safeguarding.concern.read; the inbox is the
 * server's, as it always was.
 *
 * A PUSH OPENS ITS NOTICE (NOTIFICATIONS.md D16). The app arrives on
 * /app?notice=<id>: once the list has read, that notice is opened and brought
 * into view, and the id leaves the address. One the list does not hold is asked
 * of the server by its id, which answers "This notice was withdrawn on …" or
 * the one sentence for expired, not yours and never there alike.
 *
 * A live match's "is decided. Confirm the result." notice (db/171, redesign
 * slice 4) carries "Confirm the result": one tap opens the match in the
 * Match Centre on its Confirm (mc-finish). Only those who may confirm are
 * sent one; the panel itself is drawn under its own gate, and the server
 * decides the press.
 */
function NotificationsView({ role, onNav = null }) {
  const dso = !!onNav && holdsAsHeld(role, "safeguarding.concern.read");
  // Retry bumps the read's own nonce: the same reads, the same role, nothing wider.
  const [nonce, setNonce] = useState(0);
  const { list, rows, unread, opened, open, markAll } = useNotifications(role, nonce, { fresh: true });
  // Who is reading, for the subject's link: the menu he holds (useNav), and, for a pupil, his own record.
  const nav = useNav(role);
  const persona = personaOf(role);
  const reader = { persona, nav, self: persona === "pupil" ? ownRecordId() : null };
  const schoolFor = schoolOf(rows, schoolNames());
  // "0 unread" over a read that failed, or one that is still coming, is
  // a figure nobody counted. The count is said only of an answer (GA-I08).
  const said = readState(list, { what: "the notices" });
  const counted = (said.state === "ok" || said.state === "empty") && unread != null && !isCovered(list);
  const [openId, setOpenId] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(/** @type {string | null} */ (null));
  const [result, setResult] = useState(/** @type {Record<string, any>} */ ({}));
  const [reported, setReported] = useState(/** @type {Record<string, { done: boolean, words: string }>} */ ({}));
  const [reporting, setReporting] = useState(/** @type {string | null} */ (null));
  const sendReport = async (/** @type {string} */ id) => {
    setReporting(id);
    const r = await report(id);
    setReporting(null);
    setReported((m) => ({ ...m, [id]: r }));
  };

  const toggle = async (/** @type {any} */ n) => {
    if (openId === n.id) { setOpenId(null); return; }
    setOpenId(n.id);
    // Opening is what marks it read, and how a tiered body is fetched. Opened
    // already in this session: nothing to ask again. A news.read notice that
    // is already read has nothing more to give.
    if ((opened[n.id] && !opened[n.id].failed) || (n.read && !n.tiered)) return;
    setBusy(n.id);
    const r = await open(n.id);
    setBusy(null);
    setResult((m) => ({ ...m, [n.id]: r }));
  };

  const [pushed, setPushed] = useState(() => noticeInAddress());
  const [pushedSays, setPushedSays] = useState("");
  useEffect(() => {
    // The list being read again is not yet the list: a notice that has just arrived is not missing from an old one.
    if (!pushed || said.state === "loading" || snapshot().list.loading) return;
    const n = rows.find((r) => r.id === pushed);
    setPushed(null); dropNoticeFromAddress();
    if (n) {
      if (openId !== n.id) void toggle(n);
      requestAnimationFrame(() => document.querySelector(`[data-notice-id="${n.id}"]`)?.scrollIntoView?.({ block: "nearest" }));
    } else {
      void open(pushed).then((r) => setPushedSays(r.sentence ?? [r.title, r.body].filter(Boolean).join(". ")));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pushed, rows.length, said.state, list.loading]);

  const ic = (/** @type {string} */ t) => t==="fixture"?"stumps":t==="injury"?"bandage":t==="lift"?"bus":t==="recognition"?"medal":t==="availability"?"calendar":"megaphone";
  const uc = (/** @type {string} */ u) => u==="high"?D.rose:u==="medium"?D.amber:D.textMuted;
  const days = byDay(rows);
  return (
    <div className="os-page">
      <SectionHeader title="Notices" sub={counted ? (unread > 0 ? `${unread} unread` : "Nothing unread") : isCovered(list) ? "Some notices are locked" : "Unread notices not counted"} color={D.rose}
        actions={counted && unread>0 && (
          <button type="button" className="pressBtn" onClick={() => { void markAll(); }} data-testid="notifications-mark-all"
            style={{minHeight:"44px",padding:"0 16px",borderRadius:D.pill,border:`1px solid ${D.border}`,background:"transparent",color:D.textSecondary,cursor:"pointer",fontFamily:D.head,fontSize:"12px",fontWeight:700,letterSpacing:"0.04em"}}>
            Mark all read
          </button>
        )}/>
      {pushedSays && <p role="status" data-testid="notice-pushed-gone" style={{fontFamily:D.body,fontSize:"13px",color:D.textSecondary,margin:"0 0 12px"}}>{pushedSays}</p>}
      {said.state==="ok"&&isCovered(list)&&<Card><CoveredWhere from={list} compact onRetry={()=>setNonce(n=>n+1)} testId="notifications-covered"/></Card>}
      {said.state==="empty"&&<Card><EmptyState title="No notices yet." sub="Notices from the school, your coaches and your leagues show here."/></Card>}
      {said.state!=="ok"&&said.state!=="empty"&&<Card><ReadState read={said} onRetry={()=>setNonce(n=>n+1)} icon="bell" testId="notifications-read-state"/></Card>}
      {/* Day groups (Flow C): Today, Yesterday, then the weekday and the date, by Johannesburg's day. */}
      {days.map((g) => (
      <section key={g.day ?? "undated"} data-testid="notice-day" data-day={g.day ?? undefined} style={{display:"flex",flexDirection:"column",gap:"8px",marginBottom:"8px"}}>
        <DayHeading words={g.words}/>
        {g.rows.map((n) => {
          const isOpen = openId === n.id;
          const got = result[n.id] ?? opened[n.id];
          // The body: in the list for a news.read notice; on open for a tiered one.
          const body = n.body ?? (got && !got.gone && !got.withdrawn && !got.failed ? got.body : null);
          const sentence = got && (got.gone || got.withdrawn || got.failed) ? got.sentence : null;
          // The subject's link, once the notice is open and its open answered with the notice itself (never a
          // withdrawn stub, nor "no longer available"); a read notice with nothing more to fetch is open at once.
          const settled = got ? !(got.gone || got.withdrawn || got.failed) : (n.read && !n.tiered);
          const link = isOpen && settled && busy !== n.id ? subjectLink(n, reader) : null;
          const school = schoolFor(n);
          return (
            <Card key={n.id} data-testid="notice-row" data-notice-id={n.id} data-unread={n.read ? undefined : "true"} data-tiered={n.tiered ? "true" : undefined}
              sx={{padding:0,background:n.read?"transparent":D.indigo+"08",border:`1px solid ${n.read?D.border:D.indigo+"22"}`}}>
              <div style={{display:"flex",gap:"12px",alignItems:"flex-start",padding:"6px 16px 8px"}}>
                <div aria-hidden="true" style={{width:"36px",height:"36px",marginTop:"8px",borderRadius:D.md,background:uc(n.urgency)+"18",border:`1px solid ${uc(n.urgency)}22`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:"16px",flexShrink:0,color:textOn(uc(n.urgency))}}>
                  <Icon name={ic(n.type)}/>
                </div>
                <div style={{flex:1,minWidth:0,display:"flex",flexDirection:"column",alignItems:"stretch"}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:"8px"}}>
                    {/* The title is the control: opening the notice reads it and marks it read. */}
                    <button type="button" onClick={() => { void toggle(n); }} aria-expanded={isOpen} data-testid="notice-open"
                      style={{flex:1,minWidth:0,minHeight:"44px",padding:0,margin:0,background:"none",border:"none",textAlign:"left",cursor:"pointer",
                        fontFamily:D.body,fontSize:"13px",fontWeight:n.read?400:700,color:D.textPrimary}}>
                      {n.title}{!n.read && <UnreadWord/>}
                    </button>
                    <div style={{display:"flex",alignItems:"center",gap:"8px",flexShrink:0}}>
                      <span data-testid="notice-time" style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,fontVariantNumeric:"tabular-nums"}}>{timeWords(n.time)}</span>
                      {!n.read && <UnreadDot/>}
                    </div>
                  </div>
                  <SchoolLine name={school}/>
                  {body && (isOpen || !n.tiered) && <p data-testid="notice-body" style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,lineHeight:1.5,margin:0}}>{body}</p>}
                  {!body && n.tiered && !isOpen && <p style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,lineHeight:1.5,margin:0}}>Open to read.</p>}
                  {isOpen && busy === n.id && <p role="status" style={{fontFamily:D.body,fontSize:"12px",color:D.textMuted,margin:0}}>Opening…</p>}
                  {liftable(n) && (isOpen || !n.tiered) && <LiftPause id={n.subjectId}/>}
                  {dso && n.type === "safeguarding" && (
                    <button type="button" className="pressBtn" data-testid="notice-open-inbox"
                      onClick={() => { if (!n.read) void open(n.id); requestFix({ page: "safeguarding", find: ['[data-testid="sg-inbox"]'] }); onNav("safeguarding"); }}
                      style={{alignSelf:"flex-start",marginTop:"6px",minHeight:"44px",padding:"0 16px",borderRadius:D.pill,border:`1px solid ${D.border}`,background:"transparent",
                        color:D.textPrimary,cursor:"pointer",fontFamily:D.head,fontSize:"12px",fontWeight:700}}>
                      Open the inbox <span aria-hidden="true">›</span>
                    </button>
                  )}
                  {onNav && confirmsResult(n) && (
                    <button type="button" className="pressBtn" data-testid="notice-confirm-result"
                      onClick={() => {
                        if (!n.read) void open(n.id);
                        requestResult(/** @type {string} */ (n.subjectId));
                        requestFix({ page: "matches", find: ['[data-testid="mc-finish"]'], fallback: ['[data-testid="mc-confirm-result-panel"]', '[data-testid="mc-official"]'] });
                        onNav("matches");
                      }}
                      style={{alignSelf:"flex-start",marginTop:"6px",minHeight:"44px",padding:"0 16px",borderRadius:D.pill,border:`1px solid ${D.border}`,background:"transparent",
                        color:D.textPrimary,cursor:"pointer",fontFamily:D.head,fontSize:"12px",fontWeight:700}}>
                      Confirm the result <span aria-hidden="true">›</span>
                    </button>
                  )}
                  {/* db/235: one tap to "Hurt, off the field" with him already chosen. Not once it has been taken back. */}
                  {onNav && asksIfHurt(n) && !sentence && (
                    <button type="button" className="pressBtn" data-testid="notice-say-hurt"
                      onClick={() => { const a = /** @type {{ matchId: string, playerId: string }} */ (asksIfHurt(n)); if (!n.read) void open(n.id); requestHurt(a.matchId, a.playerId); onNav("matches"); }}
                      style={{alignSelf:"flex-start",marginTop:"6px",minHeight:"44px",padding:"0 16px",borderRadius:D.pill,border:`1px solid ${D.border}`,background:"transparent",
                        color:D.textPrimary,cursor:"pointer",fontFamily:D.head,fontSize:"12px",fontWeight:700}}>
                      Say he is hurt <span aria-hidden="true">›</span>
                    </button>
                  )}
                  {isOpen && sentence && <p data-testid="notice-sentence" style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,margin:0}}>{sentence}</p>}
                  {onNav && link && <SubjectLink link={link} onFollow={() => followSubject(link, onNav)}/>}
                  {/* A pupil reads a notice's own sentence; its priority and kind are not drawn as chips (redesign slice 16a). */}
                  {persona !== "pupil" && (urgentWord(n) || noticeKindWord(n.type)) && (
                    <div style={{display:"flex",gap:"5px",marginTop:"6px",alignItems:"center",flexWrap:"wrap"}}>
                      {urgentWord(n) && <Badge color={D.rose}>{urgentWord(n)}</Badge>}
                      {noticeKindWord(n.type) && <Badge color={D.textMuted}>{noticeKindWord(n.type)}</Badge>}
                    </div>
                  )}
                  {/* Report (D11): a quiet text button at the notice's foot, one tap. */}
                  {reportable(n) && !reported[n.id]?.done && (
                    <ReportButton title={n.title} busy={reporting === n.id} onReport={() => { void sendReport(n.id); }}/>
                  )}
                  {reported[n.id] && <p role="status" data-testid="notice-reported" style={{fontFamily:D.body,fontSize:"12px",color:D.textSecondary,lineHeight:1.5,margin:"6px 0"}}>{reported[n.id].words}</p>}
                </div>
              </div>
            </Card>
          );
        })}
      </section>
      ))}
    </div>
  );
}

export { NotificationsView };
