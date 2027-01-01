import { Suspense, useEffect, useMemo, useState } from "react";
import { lazyAgain } from "../lib/lazyAgain.jsx";
import { D, T } from "../design/tokens.js";
import { api } from "../lib/api.js";
import { useLive } from "../lib/live.js";
import { sideChoices } from "../lib/schoolSides.js";
import { profile, schoolsWhere } from "../lib/session.js";
import { holdsAsHeld } from "../lib/held.js";
import { Btn, Card, Select } from "../ui/primitives.jsx";
import { QrCode } from "../ui/qrCode.jsx";
import { SECOND_PERSON } from "../lib/decideWords.js";
import { PosterDay } from "./posterDay.jsx";
import { BoysToConfirm } from "./boysToConfirm.jsx";
import { STATE_WORDS, countsLine, mayConfirmAt, endsLine, inviteUrl, inviteWords, linkFor, shareMessage, sinceOf, whatsappUrl } from "../lib/invites.js";

// The letters for the boys' school bags (db/266): a chunk of its own, for the office alone.
const HomeLetters = lazyAgain(() => import("./homeLetters.jsx").then((m) => ({ default: m.HomeLetters })));

// ══════════════════════════════════════════════════════
//  INVITE PARENTS  (docs/design/INVITE_LINKS.md §7, §10)
//
//  A side's one link, for its coach and team manager, and for the office on
//  any side: make it, show it as a QR, copy it, send it to the team's
//  WhatsApp group, see how it is doing in counts, stop it, make a new one,
//  resume it when it has paused. The QR is lib/qr.js, drawn as one SVG path.
//
//  A LINK GRANTS NOTHING (D3). It opens sign-up with the school and team
//  filled in; linking a parent to a boy still needs the family list's match
//  or one tap: the coach's, on a boy now on his side (D5), listed here;
//  declines stay with the office, which may also decline everything from a
//  link since a day, with one no-name notice to the safeguarding officers.
//  This screen never shows a child's name beside a parent's, only the
//  parent's own words and the roster the coach already reads.
//
//  Lazy: SquadView and ManagementView import it on first use, so it is a
//  chunk of its own (tools/check-bundle.mjs).
// ══════════════════════════════════════════════════════

// Tokens are read when drawing, never at import (the design suite): the theme can change in place.
const lineSt = () => ({ ...T.role.body, color: T.content.secondary, margin: 0 });
const smallSt = () => ({ fontFamily: D.body, fontSize: "13px", lineHeight: 1.5, color: D.textSecondary, margin: 0 });

/** Copy text: the clipboard where there is one, else a selected text area. @param {string} text */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* the fallback */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const done = document.execCommand("copy");
    document.body.removeChild(ta);
    return done;
  } catch { return false; }
}

/** A link-styled control at 44px, for what is an address and not an action (WhatsApp). */
const linkBtn = () => ({ display: "inline-flex", alignItems: "center", justifyContent: "center", minHeight: "44px", padding: "8px 18px", borderRadius: D.pill, boxSizing: "border-box",
  border: `1px solid ${D.border}`, color: D.textPrimary, fontFamily: D.head, fontSize: "12px", fontWeight: 700, letterSpacing: "0.04em", textDecoration: "none" });

/**
 * The parents waiting on a coach's link, and the coach's one tap (D5): a boy
 * now on his side. Declines are not offered to him: they are the office's.
 * @param {{ link: any, players: { id: string, name: string, team?: string, school?: string }[], school: string, team: string, home: boolean, onChanged: () => void }} p
 */
function Waiting({ link, players, school, team, home, onChanged }) {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
  const [pick, setPick] = useState(/** @type {Record<string, string>} */ ({}));
  const [said, setSaid] = useState(/** @type {Record<string, {ok: boolean, text: string}>} */ ({}));
  const [busy, setBusy] = useState(null);
  const [nonce, setNonce] = useState(0);
  const boys = players.filter((p) => p.team === team && (!p.school || p.school === school));
  useEffect(() => {
    let off = false;
    api(`/api/invites/${link.id}/requests`).then((r) => { if (!off) setRows(r?.rows ?? []); })
      .catch((e) => { if (!off) { setRows([]); setSaid((m) => ({ ...m, _read: { ok: false, text: inviteWords(e) } })); } });
    return () => { off = true; };
  }, [link.id, link.waiting, nonce]);
  const confirm = async (r) => {
    if (busy || !pick[r.id]) return;
    setBusy(r.id);
    try {
      const out = await api(`/api/requests/${r.id}/confirm`, { method: "POST", body: { playerId: pick[r.id] } });
      setSaid((m) => ({ ...m, [r.id]: { ok: true, text: out?.waits ? SECOND_PERSON : "Linked. The family's consent is still to come." } }));
      onChanged();
    } catch (e) { setSaid((m) => ({ ...m, [r.id]: { ok: false, text: inviteWords(e) } })); }
    setBusy(null);
    setNonce((n) => n + 1);
  };
  if (rows === null) return <p role="status" style={smallSt()}>Reading who is waiting…</p>;
  const gone = Object.entries(said).filter(([id]) => id !== "_read" && !rows.some((r) => r.id === id));
  return (
    <div data-testid="invite-waiting" style={{ display: "grid", gap: T.space.sm }}>
      <h3 style={{ margin: 0, ...T.role.title.md, color: T.content.primary }}>Parents waiting on your link</h3>
      {said._read && <p role="alert" style={{ ...smallSt(), color: T.semantic.criticalText }}>{said._read.text}</p>}
      {rows.length === 0 && !said._read && <p data-testid="invite-waiting-none" style={smallSt()}>Nobody is waiting. {home ? "The office answers the parents who ask from home." : "A parent the school listed is linked at once."}</p>}
      {gone.map(([id, x]) => <p key={id} role="status" data-testid={`invite-confirmed-${id}`} style={{ ...smallSt(), color: D.textPrimary }}>{x.text}</p>)}
      {rows.map((r) => (
        <div key={r.id} data-testid={`invite-request-${r.id}`} style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap", alignItems: "center", padding: `${T.space.sm} 0`, borderTop: `1px solid ${D.border}` }}>
          <div style={{ flex: 1, minWidth: "200px" }}>
            <div style={{ fontFamily: D.body, fontSize: "13px", fontWeight: 600, color: D.textPrimary, overflowWrap: "anywhere" }}>{r.name} <span style={{ fontWeight: 400, color: D.textMuted }}>{r.email}</span></div>
            {r.note && <div style={{ ...smallSt(), overflowWrap: "anywhere" }}>{r.note}</div>}
          </div>
          <select aria-label={`Which boy on ${team}`} value={pick[r.id] ?? ""} data-testid={`invite-pick-${r.id}`} onChange={(e) => setPick((p) => ({ ...p, [r.id]: e.target.value }))}
            style={{ minHeight: "44px", background: D.surf2, border: `1px solid ${D.border}`, borderRadius: D.sm, padding: "4px 8px", fontFamily: D.body, fontSize: "14px", color: D.textPrimary }}>
            <option value="">Which boy?</option>
            {boys.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <Btn size="sm" data-testid={`invite-confirm-${r.id}`} disabled={!pick[r.id] || !!busy} onClick={() => confirm(r)}>Confirm</Btn>
          {said[r.id] && !said[r.id].ok && <p role="alert" style={{ ...smallSt(), width: "100%", color: T.semantic.criticalText }}>{said[r.id].text}</p>}
        </div>
      ))}
      <p style={smallSt()}>The school office finishes some boys&apos; requests itself, and the screen says so when you confirm. Not your boy, or not sure? Leave it. The school office decides it.</p>
    </div>
  );
}

/**
 * One side's link: made, shown, shared, counted, stopped or renewed.
 * @param {{ schoolId: string, schoolName: string, team: string, row: any, rowsRead: boolean, home: boolean, mayConfirm: boolean, isOffice: boolean, players: any[], onChanged: () => void }} p
 */
function SideLink({ schoolId, schoolName, team, row, rowsRead, home, mayConfirm, isOffice, players, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");        // a refusal, in the route's words
  const [copied, setCopied] = useState(false);
  const [ask, setAsk] = useState(/** @type {null | "renew" | "withdraw" | "decline"} */ (null));
  const [since, setSince] = useState("");
  const [done, setDone] = useState("");
  const live = row && (row.state === "live" || row.state === "paused");
  const url = live && row.token ? inviteUrl(window.location.origin, row.token) : null;
  const message = shareMessage(team, schoolName);

  const act = async (path, opts, after) => {
    if (busy) return;
    setBusy(true); setSaid(""); setDone("");
    try { const r = await api(path, opts); after?.(r); onChanged(); }
    catch (e) {
      // A side that already has a live link: show it (409 already_live carries its id).
      if (e?.code === "already_live") onChanged(); else setSaid(inviteWords(e));
    }
    setBusy(false); setAsk(null);
  };
  const make = () => act("/api/invites", { method: "POST", body: { schoolId, teamCode: team } });
  const copy = async () => { const ok = await copyText(url); setCopied(ok); setSaid(ok ? "" : "Could not copy. Select the link and copy it by hand."); setTimeout(() => setCopied(false), 2500); };
  const day = since || (row?.madeAt ? String(row.madeAt).slice(0, 10) : "");

  if (!rowsRead) return <p role="status" style={smallSt()}>Reading the side's link…</p>;
  return (
    <Card sx={{ padding: T.space.lg, cursor: "default" }} data-testid="invite-card" data-team={team}>
      {!live && (
        <div style={{ display: "grid", gap: T.space.sm }}>
          <h3 style={{ margin: 0, ...T.role.title.md, color: T.content.primary }}>{team} has no link</h3>
          <p data-testid="invite-none" style={lineSt()}>
            {row ? "The last link has ended. " : ""}Make a link for {team}'s parents to put in the team's group. It opens sign-up with the school and team filled in, and gives nobody access by itself.
          </p>
          <div><Btn data-testid="invite-make" disabled={busy} onClick={make}>{busy ? "Making…" : "Make a link"}</Btn></div>
        </div>
      )}
      {live && (
        <div style={{ display: "grid", gap: T.space.md }}>
          <div style={{ display: "flex", gap: T.space.sm, alignItems: "baseline", flexWrap: "wrap" }}>
            <h3 style={{ margin: 0, ...T.role.title.md, color: T.content.primary }}>{team}'s link</h3>
            <span data-testid="invite-state" data-state={row.state} style={{ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textPrimary,
              border: `1px solid ${D.borderMed}`, borderRadius: D.pill, padding: "2px 10px" }}>{STATE_WORDS[row.state]}</span>
            {endsLine(row.endsOn) && <span data-testid="invite-ends" style={smallSt()}>ends {endsLine(row.endsOn)}</span>}
          </div>
          {row.state === "paused" && <p role="status" data-testid="invite-paused" style={{ ...lineSt(), color: D.textPrimary }}>Paused: too many asked in one day. Nobody is tagged or confirmed through it until it is resumed.</p>}
          <p data-testid="invite-counts" style={smallSt()}>{countsLine(row)}</p>
          <div style={{ display: "flex", gap: T.space.lg, flexWrap: "wrap", alignItems: "flex-start" }}>
            {url && <QrCode url={url} label="QR code for the team's link" testId="invite-qr" radius={T.radius.md}/>}
            <div style={{ flex: 1, minWidth: "200px", display: "grid", gap: T.space.sm }}>
              {url && <p data-testid="invite-url" style={{ ...smallSt(), overflowWrap: "anywhere", color: D.textPrimary }}>{url}</p>}
              <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
                <Btn size="sm" data-testid="invite-copy" onClick={copy}>{copied ? "Copied" : "Copy link"}</Btn>
                {url && <a href={whatsappUrl(message, url)} target="_blank" rel="noopener noreferrer" data-testid="invite-whatsapp" style={linkBtn()}>Share to WhatsApp</a>}
              </div>
              <p role="status" style={smallSt()}>{copied ? "The link is copied." : ""}</p>
            </div>
          </div>
          <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
            {row.state === "paused" && <Btn size="sm" variant="success" data-testid="invite-resume" disabled={busy} onClick={() => act(`/api/invites/${row.id}/resume`, { method: "POST" })}>Resume</Btn>}
            <Btn size="sm" variant="ghost" data-testid="invite-renew" disabled={busy} onClick={() => setAsk("renew")}>Make a new link</Btn>
            {(row.mine || isOffice) && <Btn size="sm" variant="ghost" data-testid="invite-withdraw" disabled={busy} onClick={() => setAsk("withdraw")}>Withdraw</Btn>}
            {isOffice && row.requests + row.claims > 0 && <Btn size="sm" variant="ghost" data-testid="invite-decline-open" disabled={busy} onClick={() => setAsk("decline")}>Decline everything from this link</Btn>}
          </div>
          {ask === "renew" && (
            <div role="group" aria-label="Make a new link" data-testid="invite-renew-ask" style={{ display: "grid", gap: T.space.sm }}>
              <p style={lineSt()}>The old link stops working at once, and anyone who taps it is told to ask for a new one.</p>
              <div style={{ display: "flex", gap: T.space.sm }}>
                <Btn size="sm" data-testid="invite-renew-yes" disabled={busy} onClick={() => act(`/api/invites/${row.id}/renew`, { method: "POST" })}>Make a new link</Btn>
                <Btn size="sm" variant="ghost" onClick={() => setAsk(null)}>Keep this one</Btn>
              </div>
            </div>
          )}
          {ask === "withdraw" && (
            <div role="group" aria-label="Withdraw the link" data-testid="invite-withdraw-ask" style={{ display: "grid", gap: T.space.sm }}>
              <p style={lineSt()}>Withdraw {team}'s link? It stops working at once. You can make another at any time.</p>
              <div style={{ display: "flex", gap: T.space.sm }}>
                <Btn size="sm" variant="danger" data-testid="invite-withdraw-yes" disabled={busy} onClick={() => act(`/api/invites/${row.id}/withdraw`, { method: "POST" })}>Withdraw</Btn>
                <Btn size="sm" variant="ghost" onClick={() => setAsk(null)}>Keep it</Btn>
              </div>
            </div>
          )}
          {ask === "decline" && (
            <div role="group" aria-label="Decline everything from this link" data-testid="invite-decline-ask" style={{ display: "grid", gap: T.space.sm }}>
              <label style={{ ...smallSt(), display: "grid", gap: "4px" }}>Decline everything waiting from this link since
                <input type="date" value={day} onChange={(e) => setSince(e.target.value)} data-testid="invite-decline-since"
                  style={{ minHeight: "44px", boxSizing: "border-box", padding: "8px 12px", background: D.surf2, border: `1px solid ${D.border}`, borderRadius: D.sm, color: D.textPrimary, fontFamily: D.body, fontSize: "14px" }}/>
              </label>
              <p style={smallSt()}>Every parent's request and pupil's claim through the link since that day is declined. One notice, with no name in it, goes to the safeguarding officers.{home ? " Parents who asked from home are answered one at a time, on Today." : ""}</p>
              <div style={{ display: "flex", gap: T.space.sm }}>
                <Btn size="sm" variant="danger" data-testid="invite-decline-yes" disabled={busy || !sinceOf(day)}
                  onClick={() => act(`/api/invites/${row.id}/decline`, { method: "POST", body: { since: sinceOf(day) } }, (r) => setDone(`Declined ${r?.requests ?? 0} requests and ${r?.claims ?? 0} pupil claims.`))}>Decline them</Btn>
                <Btn size="sm" variant="ghost" onClick={() => setAsk(null)}>Cancel</Btn>
              </div>
            </div>
          )}
          {done && <p role="status" data-testid="invite-done" style={{ ...lineSt(), color: D.textPrimary }}>{done}</p>}
          {home && isOffice && row.state === "live" && url && <Suspense fallback={null}><HomeLetters key={row.id} inviteId={row.id} url={url} schoolName={schoolName} team={team}/></Suspense>}
          {mayConfirm && row.state === "live" && <Waiting link={row} home={home} players={players} school={schoolId} team={team} onChanged={onChanged}/>}
        </div>
      )}
      {said && <p role="alert" data-testid="invite-problem" style={{ ...smallSt(), color: T.semantic.criticalText, marginTop: T.space.sm }}>{said}</p>}
    </Card>
  );
}

/**
 * The share screen. `teams` are the sides to choose among (a coach's own; the office's every side); `players` the roster
 * the coach picks a boy from. Whether he may confirm is his assignment: a coach at this very side (D5).
 * @param {{ schoolId: string, schoolName?: string, teams: string[], team?: string | null, role: string, players?: any[] }} p
 */
export function InvitePanel({ schoolId, schoolName = "your school", teams, team = null, role, players = [] }) {
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
  const [failed, setFailed] = useState(""), [parentStarts, setParentStarts] = useState(false), [home, setHome] = useState(false), [posters, setPosters] = useState(/** @type {any[]} */ ([]));
  const [nonce, setNonce] = useState(0);
  const sides = useMemo(() => [...new Set((teams ?? []).filter(Boolean))], [teams]);
  const [chosen, setChosen] = useState(team && sides.includes(team) ? team : sides[0] ?? null);
  useEffect(() => { if (!chosen || !sides.includes(chosen)) setChosen(team && sides.includes(team) ? team : sides[0] ?? null); }, [sides, team, chosen]);
  useEffect(() => {
    let off = false;
    api(`/api/schools/${schoolId}/invites`).then((r) => { if (!off) { setRows(r?.rows ?? []); setPosters(r?.posters ?? []); setParentStarts(r?.parentStarts === true); setHome(r?.home === true); setFailed(""); } })
      .catch((e) => { if (!off) { setRows([]); setFailed(inviteWords(e)); } });
    return () => { off = true; };
  }, [schoolId, nonce]);
  const isOffice = holdsAsHeld(role, "user.invite");
  const mayConfirm = mayConfirmAt(profile()?.assignments ?? [], schoolId, chosen);
  // The boys who came through a poster he may still answer for (db/252). The side's own link is the parents' and the office's.
  const link = linkFor(rows ?? [], chosen), mine = posters.filter((p) => p.teamCode === chosen);
  const answersFor = mine.filter((p) => p.answers).map((p) => p.id);
  if (!sides.length) return <p data-testid="invite-no-sides" style={lineSt()}>There is no side to make a link for yet.</p>;
  return (
    <div data-testid="invite-panel" style={{ display: "grid", gap: T.space.md }}>
      {sides.length > 1 && <Select label="Side" value={chosen ?? ""} onChange={setChosen} options={sides} data-testid="invite-side"/>}
      {failed && <p role="alert" data-testid="invite-read-failed" style={{ ...smallSt(), color: T.semantic.criticalText }}>{failed}</p>}
      {chosen && <SideLink key={chosen} schoolId={schoolId} schoolName={schoolName} team={chosen} home={home} row={link} rowsRead={rows !== null}
        mayConfirm={mayConfirm} isOffice={isOffice} players={players} onChanged={() => setNonce((n) => n + 1)}/>}
      {chosen && rows !== null && !failed && <PosterDay key={`${chosen}-poster`} schoolId={schoolId} schoolName={schoolName} team={chosen} posters={mine}
        isOffice={isOffice} parentStarts={parentStarts} onChanged={() => setNonce((n) => n + 1)}/>}
      {chosen && mayConfirm && rows !== null && !failed && <BoysToConfirm key={`${chosen}-boys`} invites={answersFor} players={players} school={schoolId} team={chosen} onChanged={() => setNonce((n) => n + 1)}/>}
    </div>
  );
}

/**
 * The office's Invite parents (Management): any side of the school it holds team.invite at. One school is not a choice;
 * more than one is asked, as every form with a school in it is.
 * @param {{ role: string, players: { id: string, name: string, team?: string, school?: string }[] }} p
 */
export function InviteOffice({ role, players }) {
  const schools = schoolsWhere("team.invite");
  const [schoolId, setSchoolId] = useState(schools[0]?.id ?? null);
  const { rows: listed } = useLive("school_sides", role);
  if (!schools.length) return <p data-testid="invite-no-school" style={lineSt()}>Your account holds no school to make links for.</p>;
  const school = schools.find((s) => s.id === schoolId) ?? schools[0];
  const mine = players.filter((p) => !p.school || p.school === school.id);
  // Every side on the school's list (db/242), so a side with no boys yet can be sent its link.
  const sides = sideChoices(listed, { school: school.id, extra: mine.map((p) => p.team), base: [] }).map((c) => c.code);
  return (
    <div style={{ display: "grid", gap: T.space.md }}>
      <p style={lineSt()}>One link for each side, to put in the team's WhatsApp group. It opens sign-up with the school and team filled in, and gives nobody access by itself.</p>
      {schools.length > 1 && <Select label="School" value={school.id} onChange={setSchoolId} options={schools.map((s) => ({ value: s.id, label: s.name }))}/>}
      <InvitePanel key={school.id} schoolId={school.id} schoolName={school.name} role={role} players={mine}
        teams={sides}/>
    </div>
  );
}
