import { backWords } from "../../lib/injury.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { T, inkOn } from "../../design/tokens.js";
import { api, signedIn } from "../../lib/api.js";
import { readLive } from "../../lib/live.js";
import { profile } from "../../lib/session.js";
import { cockpitGate, saTime, shortDate } from "../../lib/cockpit.js";
import { sidesOf, tossWords } from "../../lib/matchCentre.js";
import { takenOffWords } from "@scrbrd/policy/date-of-birth";
import { LOAD_NEEDS_STATUS, mayReadStatus, restrictedWords, sideLoadMarks, statusOfRows } from "../../lib/loadChip.js";
import { humanDay } from "../../lib/format.js";
import { DragHandle, MoveButtons, dragCss, useDragOrder } from "../../ui/dragOrder.jsx";
import { LoadChip, LoadSentence } from "../../ui/loadChip.jsx";
import { SAVE_IS_PUBLISH_WORDS, SIDE_SIZE, CHECK_LIMIT, balanceWords, bowlingBalance, candidates, cannotPick, checkDraft, draftFrom, drop, emptyDraft, findOthers,
  move, moveBy, payload, pick, pickedWords, refusalWords, REFUSAL_WORDS, reserveGroups, setCaptain, setKeeper, setTwelfth, earlierMatches, fillSide, filledWords } from "../../lib/pickSide.js";
import { useBackCloses } from "../../lib/steps.js";

/**
 * PICK THE SIDE (Stitch slice 29): the coach picks eleven from those who said
 * yes, sets the batting order, names the day's captain and wicketkeeper and a
 * twelfth man if he wants one, and saves the team sheet. Saving is publishing
 * (Kameel, 4 Nov): the saved sheet is what stands, and it reaches whoever the
 * sheet reaches today and nobody new. Offered, on a fixture still to be
 * played, to the one assignment that holds `team.select` for that side
 * (cockpitGate's `panels.select`: by capability, never by title) from the
 * Match Centre's Match Details and from the Coach tab's side panel.
 *
 * WHAT IT DRAWS: the fixture and "11 of 11 picked"; the toss, once the scorer
 * has recorded it (the fixture read's own toss: this screen records none);
 * the order, where a boy's batting number is his place, moved by holding
 * and dragging him, or by a tap on him and the buttons it opens (the
 * single-pointer way, and the keyboard's); the captain and keeper, chosen from the XI; the twelfth man;
 * the bowling as counts ("4 pace · 2 spin", from the roster's style and role,
 * nothing guessed); the reserves, grouped by the answer given for this
 * fixture; and one filled button, "Save the team sheet". No rating, no win
 * chance, no injury: a restricted boy shows the status word and the day he is
 * back, never why (D4).
 *
 * IT DECIDES NOTHING. One call, POST /api/matches/:id/squad, and the database
 * answers for age and registration (two triggers) and for one captain, one
 * keeper and never the twelfth (db/192). A trigger's refusal names the boy and
 * the reason in its own words and is drawn beside him; the route is one
 * transaction, so the side as it stood is untouched.
 *
 * It shows what the app already reads: the team (`players`), the sheet that
 * stands (`match_squad`) and this fixture's answers (`readiness`, where the
 * reader's grant reaches it: the status tier only, never a reason, D4).
 *
 * THE LOAD CHIP (redesign slice 19): where the same assignment grants
 * player.workload.read (`panels.load`), each pace bowler's week is one chip
 * beside his name (ui/loadChip.jsx), from the `workload` read the Coach tab
 * already makes, narrowed to the fixture's team; the decided sentence sits once
 * under the lists. A boy with an open injury has no chip, restricted or cleared
 * to play: his status line stands there (Kameel, 23 Dec: "Hide it everywhere
 * until his injury is closed"). Until it is known who is injured nobody has one.
 * A reader without the load read makes no such request and sees no chip.
 *
 * PLAYING UP: "Add a boy from other sides" (question 16, Kameel, 19 Nov) finds
 * any other boy of the SAME SCHOOL in the `players` read the list already uses
 * (lib/pickSide.js findOthers; no new read) and puts him in the order marked
 * "from U13A". Whether he may play up is the database's answer.
 *
 * EITHER SIDE: `readiness` answers for each side's own boys (as `availability`
 * does, db/191), so an away coach's picker draws his own boys' answers as the
 * home coach's does, and never the other side's.
 *
 * A dialog, drawn on the page's body: Escape closes it, focus moves in and Tab
 * stays inside, and focus returns to the button that opened it. Nothing
 * animates: a dragged row takes its new place as the pointer passes, with no
 * transition.
 *
 * @param {{match: any, gate: {end: "home" | "away", school: string, teamCode: string | null, panels: {status: boolean, side: boolean, load?: boolean}}, onClose: () => void, onSaved?: () => void}} p
 */
export function PickSide({ match, gate, onClose, onSaved }) {
  const panel = useRef(/** @type {HTMLDivElement | null} */ (null));
  const body = useRef(/** @type {HTMLDivElement | null} */ (null));
  const [read, setRead] = useState(/** @type {{players: any[] | null, squad: any[] | null, readiness: any[] | null, workload: any[] | null, injury: any[] | null} | null} */ (null));
  // The load read, asked again on "Try again" (slice 19); the rest of the sheet stands meanwhile.
  const [loadAgain, setLoadAgain] = useState(0);
  const [draft, setDraft] = useState(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [said, setSaid] = useState(/** @type {{words: string, boyId: string | null} | null} */ (null));
  // Boys the coach has added from another team this sitting, and the finder that adds them.
  const [added, setAdded] = useState(/** @type {string[]} */ ([]));
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const [focusId, setFocusId] = useState(/** @type {string | null} */ (null));
  // A control to focus once the list is drawn again: an Up that reached the top hands focus to Down.
  const [focusTo, setFocusTo] = useState(/** @type {string | null} */ (null));
  // A drag in progress: whose row, and the place in the order it would land at.
  /** Whose moves by buttons are open under his row. */
  const [moving, setMoving] = useState(/** @type {string | null} */ (null));
  const q = useMemo(() => ({ matchId: match.id }), [match.id]);
  // db/190 (the re-dating design §5.1): a boy a corrected date of birth took
  // off this sheet, still off it: "Rohan Pillay was taken off this sheet.
  // Pick again." No reason, no date; the server answers a reader of his side.
  const [takenOff, setTakenOff] = useState(/** @type {{ playerId: string, fullName: string }[]} */ ([]));
  useEffect(() => {
    let live = true;
    api(`/api/matches/${encodeURIComponent(match.id)}/taken-off`)
      .then((r) => { if (live) setTakenOff(Array.isArray(r?.rows) ? r.rows : []); })
      .catch(() => { if (live) setTakenOff([]); });
    return () => { live = false; };
  }, [match.id]);
  const sides = sidesOf(match);
  // The readiness read answers for each side's own boys (the match-day walk, 16 Dec 2026: it joined the host's
  // alone, so the away end was read for nothing and the picker said availability was the host's alone).
  const wantsReadiness = gate.panels.side;
  const wantsLoad = gate.panels.load === true;
  const teamCode = gate.teamCode ?? null;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [players, squad, readiness, workload, injury] = await Promise.all([
        readLive("players"), readLive("match_squad", q), wantsReadiness ? readLive("readiness", q) : null,
        wantsLoad ? readLive("workload", teamCode ? { teamCode } : null) : null, wantsLoad ? readLive("injury_status") : null]);
      if (cancelled) return;
      setRead({ players, squad, readiness, workload, injury });
      setDraft(draftFrom(squad, gate.end));
    })();
    return () => { cancelled = true; };
  }, [q, gate.end, wantsReadiness, wantsLoad, teamCode]);

  // "Try again" on the load and who is injured: the draft the coach has made is kept.
  useEffect(() => {
    if (!loadAgain || !wantsLoad) return undefined;
    let cancelled = false;
    Promise.all([readLive("workload", teamCode ? { teamCode } : null, { fresh: true }), readLive("injury_status", null, { fresh: true })]).then(([workload, injury]) => {
      if (!cancelled) setRead((r) => (r ? { ...r, workload, injury } : r));
    });
    return () => { cancelled = true; };
  }, [loadAgain, wantsLoad, teamCode]);

  // Who the save would refuse, and why in a few words, asked once the list is known and again for a boy added to
  // it (POST …/squad/check: the save's own rules, nothing kept). An answer that does not come marks nobody.
  const [cannot, setCannot] = useState(/** @type {Map<string, string>} */ (new Map()));
  const askCannot = async (/** @type {string[]} */ ids) => {
    if (!ids.length) return new Map();
    try {
      return cannotPick(await api(`/api/matches/${encodeURIComponent(match.id)}/squad/check`,
        { method: "POST", body: { side: gate.end, playerIds: ids.slice(0, CHECK_LIMIT) } }));
    } catch { return new Map(); }
  };
  const ask = useRef(askCannot);
  useEffect(() => { ask.current = askCannot; });
  useEffect(() => {
    if (!read?.players) return undefined;
    let live = true;
    const list = candidates(read.players, null, read.squad, { school: gate.school, teamCode: gate.teamCode, end: gate.end, may: { status: false } });
    ask.current(list.map((b) => b.id)).then((m) => { if (live) setCannot((had) => new Map([...had, ...m])); });
    return () => { live = false; };
  }, [read?.players, read?.squad, gate.school, gate.teamCode, gate.end]);

  useEffect(() => {
    if (!focusTo) return;
    /** @type {HTMLElement | null | undefined} */ (panel.current?.querySelector(`[data-testid="${focusTo}"]`))?.focus();
    setFocusTo(null);
  }, [focusTo]);

  useEffect(() => {
    if (!focusId) return;
    /** @type {HTMLElement | null | undefined} */ (panel.current?.querySelector(`[data-testid="pick-open-${focusId}"], [data-testid="pick-xi-${focusId}"]`))?.focus();
    setFocusId(null);
  }, [focusId, added]);

  // The latest onClose, read when it is needed: an effect that followed it took the focus back at every redraw.
  useBackCloses(true, onClose);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    panel.current?.focus();
    const onKey = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === "Escape") { e.stopPropagation(); close.current(); return; }
      if (e.key !== "Tab" || !panel.current) return;
      const f = [...panel.current.querySelectorAll("button:not([disabled]), select:not([disabled]), input:not([disabled])")];
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); /** @type {HTMLElement} */ (last).focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); /** @type {HTMLElement} */ (first).focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const boys = useMemo(() => read?.players == null ? []
    : candidates(read.players, read.readiness, read.squad, { school: gate.school, teamCode: gate.teamCode, end: gate.end, may: { status: gate.panels.status === true }, added }),
  [read, gate.school, gate.teamCode, gate.end, gate.panels.status, added]);
  const byId = useMemo(() => new Map(boys.map((b) => [b.id, b])), [boys]);
  // Each pace bowler's chip or status line, by his id; none unless this reader's grant asked for the load.
  const marks = useMemo(() => sideLoadMarks(wantsLoad ? read?.workload : null, read?.readiness, statusOfRows(read?.injury), (w) => mayReadStatus(profile()?.assignments, w)),
    [wantsLoad, read]);
  const anyChip = boys.some((b) => marks.get(b.id)?.restricted === false);
  const found = useMemo(() => findOthers(read?.players ?? null, query, { school: gate.school, teamCode: gate.teamCode, have: boys.map((b) => b.id) }),
    [read, query, gate.school, gate.teamCode, boys]);
  const check = checkDraft(draft);
  const full = draft.xi.length >= SIDE_SIZE;
  const reserves = reserveGroups(boys, draft);
  const twelfth = draft.twelfth ? byId.get(draft.twelfth) ?? null : null;
  const nameOf = (/** @type {string} */ id) => byId.get(id)?.name ?? "a boy";
  const edit = (/** @type {(d: typeof draft) => typeof draft} */ f) => { setSaid(null); setFilled(null); setDraft(f); };
  /** Adds a boy from another team to the list, and to the XI if there is room. The database still decides whether he may play. */
  const addOther = async (/** @type {string} */ id) => {
    setFinding(false); setQuery("");
    const no = await askCannot([id]);
    setAdded((a) => (a.includes(id) ? a : [...a, id]));
    if (no.size) setCannot((had) => new Map([...had, ...no]));
    else edit((d) => pick(d, id));
    setFocusId(id);
  };

  // Held and dragged, or taken by the handle (ui/dragOrder.jsx): within the XI, to and from twelfth man, to and from the
  // reserves. The order is written once, when he is let go. A full XI takes nobody new, as its Pick says.
  const drag = useDragOrder({
    allow: (id, zone) => zone === "reserves" || (!cannot.has(id) && (zone === "twelfth" || !full)),
    onDrop: (id, zone, at) => edit((d) => zone === "xi" ? move(pick(d, id), id, at) : zone === "twelfth" ? (d.twelfth === id ? d : setTwelfth(d, id)) : d.twelfth === id ? setTwelfth(d, null) : drop(d, id)),
    onTap: (id) => { if (draft.xi.includes(id)) setMoving((m) => (m === id ? null : id)); },
  });

  // The side filled in for him to change (Kameel, 31 Dec 2026): last match's, or from the squad. A draft; Save is his.
  const [filled, setFilled] = useState(/** @type {{words: string, was: typeof draft} | null} */ (null));
  const [filling, setFilling] = useState(false);
  async function fill() {
    if (filling) return;
    setFilling(true); setSaid(null);
    /** @type {any[]} */ let sheet = [];
    let last = /** @type {typeof draft | null} */ (null);
    const past = earlierMatches(await readLive("matches"), match, { school: gate.school, teamCode, now: Date.now() });
    for (const m of past.slice(0, 4)) {
      const rows = await readLive("match_squad", { matchId: m.id }), side = draftFrom(rows, m.end);
      if (side.xi.length) { sheet = rows ?? []; last = side; break; }
    }
    setFilling(false); setMoving(null);
    const now = fillSide(draft, boys, { cannot, last });
    setDraft(now);
    setFilled({ words: filledWords(draft, now, last, byId, (id) => sheet.find((x) => x.playerId === id)?.name ?? "a boy"), was: draft });
  }

  async function save() {
    if (saving) return;
    if (check.code) { setSaid({ words: REFUSAL_WORDS[/** @type {keyof typeof REFUSAL_WORDS} */ (check.code)], boyId: null }); return; }
    setSaving(true); setSaid(null);
    try {
      await api(`/api/matches/${match.id}/squad`, { method: "POST", body: { side: gate.end, players: payload(draft) } });
      onSaved?.();
      onClose();
    } catch (/** @type {any} */ e) {
      setSaid(refusalWords(e, boys));
      setSaving(false);
    }
  }

  const title = draftFrom(read?.squad, gate.end).xi.length ? "Change the side" : "Pick the side";
  const when = [shortDate(match.startsAt ?? match.date), saTime(match.startsAt)].filter(Boolean).join(", ");
  const toss = tossWords(match);
  const ready = read != null && read.players != null;
  // Beside the boy: the reason alone. "Nothing was saved" is said once, at the foot.
  const noteOf = (/** @type {string} */ id) => (said?.boyId === id ? said.words.replace(" Nothing was saved.", "") : null);

  /** His load chip, or his status line where an injury of his is open; a restricted boy's answer already says it. */
  const markLine = (/** @type {string} */ id) => {
    const m = marks.get(id);
    if (!m) return null;
    return m.restricted ? <span data-testid={`pick-status-${id}`} style={quiet()}>{restrictedWords(m.back, (d) => humanDay(d), m.said)}</span>
      : <LoadChip chip={m.chip} testid={`pick-load-${id}`}/>;
  };
  /** A boy's name line: his name, where he is from, his answer, his load, and the day's honours. */
  const nameLine = (/** @type {any} */ b, /** @type {string | undefined} */ lineId = undefined) => (
    <span id={lineId} style={{ display: "flex", gap: `${lineId ? "2px" : T.space.xs} ${T.space.sm}`, flexWrap: "wrap", alignItems: "baseline", minWidth: 0 }}>
      <span style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, overflowWrap: "anywhere" }}>{b.name}</span>
      {draft.captain === b.id && <span data-testid={`pick-is-captain-${b.id}`} style={tag()}>Captain</span>}
      {draft.keeper === b.id && <span data-testid={`pick-is-keeper-${b.id}`} style={tag()}>Keeper</span>}
      {b.from && <span data-testid={`pick-from-${b.id}`} style={quiet()}>from {b.from}</span>}
      {b.from && wantsReadiness && !b.words && <span data-testid={`pick-nostate-${b.id}`} style={quiet()}>availability not shown</span>}
      {b.words && <span data-testid={`pick-state-${b.id}`} style={quiet()}>{b.words}{b.back ? ` · ${backWords(b.back, shortDate)}` : ""}</span>}
      {b.state !== "restricted" && markLine(b.id)}
      {cannot.has(b.id) && <span id={`pick-cannot-${b.id}`} data-testid={`pick-cannot-${b.id}`} style={{ ...quiet(), color: T.content.primary, fontWeight: 600 }}>{cannot.get(b.id)}</span>}
    </span>
  );
  const note = (/** @type {string} */ id) => {
    const n = noteOf(id);
    return n ? <p data-testid={`pick-note-${id}`} style={{ ...T.role.body, fontSize: "14px", margin: 0, color: T.semantic.criticalText }}>{n}</p> : null;
  };
  const rowStyle = (/** @type {boolean} */ on, /** @type {boolean} */ bad) => ({ border: `1px solid ${bad ? T.semantic.criticalText : on ? T.line.strong : T.line.normal}`,
    borderRadius: T.radius.lg, background: on ? T.surface.raised : "transparent", padding: T.space.md, display: "grid", gap: T.space.sm });

  // Drawn on the page's body, so no panel it is opened from (the Match
  // Details inspector, the Coach tab) can clip it or sit above it.
  return createPortal(
    <div data-testid="pick-side-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, background: T.glass.scrim, zIndex: 1000, display: "flex", justifyContent: "flex-end" }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="pick-side-title" tabIndex={-1} data-testid="pick-side"
        style={{ background: T.surface.base, color: T.content.primary, width: "100%", maxWidth: "960px", height: "100%", boxSizing: "border-box",
          borderLeft: `1px solid ${T.line.normal}`, outline: "none", display: "flex", flexDirection: "column" }}>
        <div style={{ padding: T.space.lg, display: "grid", gap: T.space.sm, borderBottom: `1px solid ${T.line.normal}` }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: T.space.md }}>
            <h2 id="pick-side-title" style={{ ...T.role.title.md, margin: 0, color: T.content.primary }}>{title}</h2>
            <button type="button" data-testid="pick-side-close" className="os-state" onClick={onClose} style={btn()}>Close</button>
          </div>
          <p data-testid="pick-fixture" style={{ ...T.role.body, margin: 0, color: T.content.primary }}>
            {sides.home.full} v {sides.away.full}{when ? ` · ${when}` : ""}
          </p>
          <div style={{ display: "flex", gap: `${T.space.xs} ${T.space.lg}`, flexWrap: "wrap", alignItems: "baseline" }}>
            <p data-testid="pick-count" aria-live="polite" style={{ ...T.role.figure.md, margin: 0, color: T.content.primary }}>{pickedWords(draft)}</p>
            {toss && <p data-testid="pick-toss" style={quiet()}>{toss}.</p>}
          </div>
          {takenOff.map((t) => (
            <p key={t.playerId} role="status" data-testid={`pick-taken-off-${t.playerId}`}
              style={{ ...quiet(), color: T.content.primary, fontWeight: 600 }}>{takenOffWords(t.fullName)}</p>
          ))}
        </div>

        <div ref={body} style={{ flex: 1, overflowY: "auto", padding: T.space.lg, display: "grid", alignContent: "start", gap: T.space.lg }}>
          {read == null && <p data-testid="pick-side-loading" style={quiet()}>Reading the team…</p>}
          {read != null && read.players == null && <p data-testid="pick-side-unread" style={quiet()}>The team could not be read just now. Nothing has been changed.</p>}
          {ready && boys.length === 0 && <p style={quiet()}>There is nobody on this team's list to pick from.</p>}
          {ready && wantsReadiness && read.readiness == null && (
            <p style={quiet()}>Who has said they are available could not be read just now. That is not the same as everyone being free.</p>
          )}
          {ready && wantsLoad && (read.workload == null || read.injury == null) && (
            <div style={{ display: "flex", gap: T.space.sm, alignItems: "center", flexWrap: "wrap" }}>
              <p data-testid="pick-load-failed" style={quiet()}>{read.workload == null ? "The week's load did not load." : LOAD_NEEDS_STATUS}</p>
              <button type="button" data-testid="pick-load-retry" className="os-state" onClick={() => setLoadAgain((n) => n + 1)} style={btn()}>Try again</button>
            </div>
          )}

          {boys.length > 0 && (
            <div style={{ display: "grid", gap: T.space.xl, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))", alignItems: "start" }}>
              <section aria-labelledby="pick-order-title" style={{ display: "grid", gap: T.space.sm, minWidth: 0 }}>
                <h3 id="pick-order-title" style={heading()}>Batting order</h3>
                {!full && (
                  <button type="button" data-testid="pick-fill" className="os-state" disabled={filling || !ready} onClick={fill}
                    style={{ ...btn(), background: T.light.action, color: T.light.actionInk, border: "none", fontWeight: 600 }}>
                    {filling ? "Picking…" : draft.xi.length ? "Fill the other places" : "Pick the side for me"}
                  </button>
                )}
                <div role="status" data-testid="pick-filled" style={{ display: filled ? "grid" : "none", gap: T.space.xs, justifyItems: "start" }}>
                  {filled && <p style={{ ...quiet(), color: T.content.primary }}>{filled.words}</p>}
                  {filled && filled.was.xi.length < draft.xi.length && <button type="button" data-testid="pick-fill-undo" className="os-state" onClick={() => { setDraft(filled.was); setFilled(null); }} style={btn()}>Undo</button>}
                </div>
                {draft.xi.length === 0
                  ? <p data-testid="pick-order-empty" style={quiet()}>Last match&apos;s side, or the boys who said yes. You can change it before you save. Or pick them one by one below; the first picked bats at 1.</p>
                  : <p style={quiet()}>Drag a boy by his dots, or hold his name and drag. Tap him to move him to a number or take him out.</p>}
                <style>{dragCss()}</style>
                <ol data-testid="pick-order" {...drag.zoneProps("xi")} style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: T.space.xs }}>
                  {draft.xi.map((id, i) => {
                    const b = byId.get(id) ?? { id, name: nameOf(id), state: null };
                    const { style, onClick, ...row } = drag.rowProps(id, "xi", i), open = moving === id, no = drag.landing(id, "xi", i) + 1;
                    return (
                      <li key={id} {...row} data-testid={`pick-${id}`} data-picked="xi" data-no={i + 1} data-state={b.state ?? "unknown"}
                        style={{ ...rowStyle(true, !!noteOf(id)), padding: 0, gap: 0, ...style }}>
                        <div onClick={onClick} style={{ display: "flex", gap: T.space.xs, alignItems: "center", minWidth: 0, cursor: "pointer" }}>
                          <span data-testid={`pick-no-${id}`} aria-label={`Bats at ${i + 1}`}
                            style={{ ...T.role.figure.md, width: "44px", textAlign: "center", flex: "0 0 auto", color: T.content.primary }}>{no}</span>
                          <button type="button" data-testid={`pick-open-${id}`} aria-expanded={open} aria-label={`${b.name}, bats at ${i + 1}: move him or take him out`} aria-describedby={`pick-line-${id}`}
                            style={{ flex: 1, minWidth: 0, minHeight: "44px", padding: "4px 0", background: "none", border: "none", textAlign: "left", cursor: "inherit", color: T.content.primary }}>{nameLine(b, `pick-line-${id}`)}</button>
                          <DragHandle testid={`pick-drag-${id}`} {...drag.handleProps(id)}/>
                        </div>
                        {open && (
                          <div onPointerDown={(e) => e.stopPropagation()} style={{ padding: `0 ${T.space.sm} ${T.space.sm}` }}>
                            <MoveButtons place={`${b.name} bats at ${i + 1}.`} count={draft.xi.length} no={i + 1}
                              onUp={i > 0 ? () => { edit((d) => moveBy(d, id, -1)); if (i === 1) setFocusTo("move-down"); } : null}
                              onDown={i < draft.xi.length - 1 ? () => { edit((d) => moveBy(d, id, 1)); if (i === draft.xi.length - 2) setFocusTo("move-up"); } : null}
                              onPlace={(n) => edit((d) => move(d, id, n - 1))}>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: T.space.sm }}>
                                <button type="button" data-testid={`pick-twelfth-${id}`} className="os-state" aria-pressed={false} disabled={cannot.has(id)} onClick={() => { setMoving(null); edit((d) => setTwelfth(d, id)); }} style={btn()}>Twelfth man</button>
                                <button type="button" data-testid={`pick-xi-${id}`} className="os-state" aria-pressed={true} aria-label={`${b.name} is in the XI: take him out`}
                                  onClick={() => { setMoving(null); edit((d) => drop(d, id)); }} style={btn()}>Take out</button>
                              </div>
                            </MoveButtons>
                          </div>
                        )}
                        {noteOf(id) && <div style={{ padding: `0 ${T.space.md} ${T.space.sm}` }}>{note(id)}</div>}
                      </li>
                    );
                  })}
                </ol>
                {(twelfth || draft.xi.length > 0) && (
                  <ul aria-label="Twelfth man" data-testid="pick-twelfth-zone" {...drag.zoneProps("twelfth")} style={{ margin: 0, padding: 0, listStyle: "none", borderRadius: T.radius.lg,
                    outline: drag.dragging && drag.over === "twelfth" ? `2px dashed ${T.content.secondary}` : "none" }}>
                    {twelfth ? (() => {
                      const { style, onClick: _tap, ...row } = drag.rowProps(twelfth.id, "twelfth", 0);
                      return (
                        <li key={twelfth.id} {...row} data-testid={`pick-${twelfth.id}`} data-picked="twelfth" data-state={twelfth.state ?? "unknown"} style={{ ...rowStyle(true, !!noteOf(twelfth.id)), padding: T.space.sm, ...style }}>
                          <div style={{ display: "flex", gap: T.space.sm, alignItems: "center", minWidth: 0 }}>
                            <span style={{ ...T.role.figure.sm, minWidth: "36px", textAlign: "center", color: T.content.secondary }}>12th</span>
                            <div style={{ flex: 1, minWidth: 0 }}>{nameLine(twelfth)}</div>
                            <DragHandle testid={`pick-drag-${twelfth.id}`} {...drag.handleProps(twelfth.id)}/>
                          </div>
                          <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap", alignItems: "center" }}>
                            <button type="button" data-testid={`pick-xi-${twelfth.id}`} className="os-state" aria-pressed={false} disabled={full || cannot.has(twelfth.id)}
                              onClick={() => edit((d) => pick(d, twelfth.id))} style={btn()}>Pick for the XI</button>
                            <button type="button" data-testid={`pick-twelfth-${twelfth.id}`} className="os-state" aria-pressed={true}
                              onClick={() => edit((d) => setTwelfth(d, null))} style={toggle(true)}>Twelfth man</button>
                          </div>
                          {note(twelfth.id)}
                        </li>
                      );
                    })() : <li style={{ ...quiet(), minHeight: "44px", boxSizing: "border-box", display: "flex", alignItems: "center", padding: `0 ${T.space.md}`, border: `1px dashed ${T.line.strong}`, borderRadius: T.radius.lg }}>Twelfth man: none. Drag a boy here.</li>}
                  </ul>
                )}
              </section>

              <div style={{ display: "grid", gap: T.space.lg, minWidth: 0 }}>
                <section aria-labelledby="pick-reserves-title" data-testid="pick-reserves" {...drag.zoneProps("reserves")} style={{ display: "grid", gap: T.space.md, borderRadius: T.radius.lg, outline: drag.dragging && drag.over === "reserves" && drag.from !== "reserves" ? `2px dashed ${T.content.secondary}` : "none" }}>
                  <h3 id="pick-reserves-title" style={heading()}>Reserves</h3>
                  {reserves.length === 0 && <p style={quiet()}>Everyone on the list is in the side.</p>}
                  {reserves.map((g) => (
                    <div key={g.key} data-testid={`pick-group-${g.key}`} style={{ display: "grid", gap: T.space.sm }}>
                      <h4 style={{ ...T.role.body, fontSize: "14px", fontWeight: 600, margin: 0, color: T.content.secondary }}>{g.heading} · {g.boys.length}</h4>
                      <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: T.space.sm }}>
                        {g.boys.map((b) => {
                          // The reserves are grouped by their answers, not ordered: they make no room for one another.
                          const { style, onClick: _tap, ...row } = drag.rowProps(b.id, "reserves", -1);
                          return (
                          <li key={b.id} {...row} data-testid={`pick-${b.id}`} data-picked="no" data-state={b.state ?? "unknown"} style={{ ...rowStyle(false, !!noteOf(b.id)), ...(drag.dragging === b.id ? style : {}) }}>
                            <div style={{ display: "flex", alignItems: "center", gap: T.space.sm, minWidth: 0 }}>
                              <div style={{ flex: 1, minWidth: 0 }}>{nameLine(b)}</div>
                              <DragHandle testid={`pick-drag-${b.id}`} {...drag.handleProps(b.id)}/>
                            </div>
                            <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap", alignItems: "center" }}>
                              <button type="button" data-testid={`pick-xi-${b.id}`} className="os-state" aria-pressed={false} disabled={full || cannot.has(b.id)}
                                onClick={() => edit((d) => pick(d, b.id))} style={btn()}>Pick</button>
                              <button type="button" data-testid={`pick-twelfth-${b.id}`} className="os-state" aria-pressed={false} disabled={cannot.has(b.id)}
                                onClick={() => edit((d) => setTwelfth(d, b.id))} style={toggle(false)}>Twelfth man</button>
                            </div>
                            {note(b.id)}
                          </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </section>

                {ready && gate.teamCode && (
                  <div data-testid="pick-other" style={{ display: "grid", gap: T.space.sm, paddingTop: T.space.md, borderTop: `1px solid ${T.line.normal}` }}>
                    {!finding ? (
                      <button type="button" data-testid="pick-other-open" className="os-state" onClick={() => setFinding(true)} style={{ ...btn(), justifySelf: "start" }}>
                        Add a boy from other sides
                      </button>
                    ) : (
                      <>
                        <label style={{ ...quiet(), display: "grid", gap: T.space.xs }}>
                          Find a boy on your other sides
                          <input type="search" data-testid="pick-other-search" value={query} autoFocus autoComplete="off" onChange={(e) => setQuery(e.target.value)}
                            placeholder="Type part of his name" style={{ ...select(), width: "100%", minWidth: 0 }}/>
                        </label>
                        {query.trim() !== "" && found.rows.length === 0 && <p data-testid="pick-other-none" style={quiet()}>Nobody on your other sides matches that.</p>}
                        {found.rows.length > 0 && (
                          <ul data-testid="pick-other-results" style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: T.space.xs }}>
                            {found.rows.map((r) => (
                              <li key={r.id}>
                                <button type="button" data-testid={`pick-other-add-${r.id}`} className="os-state" onClick={() => addOther(r.id)}
                                  style={{ ...btn(), width: "100%", textAlign: "left", display: "flex", justifyContent: "space-between", gap: T.space.sm }}>
                                  <span>{r.name}</span><span style={{ fontWeight: 400 }}>{r.team ? `from ${r.team}` : "no team"}</span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        {found.more > 0 && <p style={quiet()}>{found.more} more match. Type more of his name to narrow the list.</p>}
                        <button type="button" data-testid="pick-other-cancel" className="os-state" onClick={() => { setFinding(false); setQuery(""); }} style={{ ...btn(), justifySelf: "start" }}>
                          Cancel
                        </button>
                      </>
                    )}
                  </div>
                )}

                <section aria-labelledby="pick-roles-title" data-testid="pick-roles"
                  style={{ display: "grid", gap: T.space.md, padding: T.space.md, borderRadius: T.radius.lg, border: `1px solid ${T.line.normal}`, background: T.surface.raised }}>
                  <h3 id="pick-roles-title" style={heading()}>On the day</h3>
                  <label style={field()}>
                    Captain
                    <select data-testid="pick-captain" value={draft.captain ?? ""} disabled={!draft.xi.length}
                      onChange={(e) => edit((d) => setCaptain(d, e.target.value || null))} style={select()}>
                      <option value="">Not named</option>
                      {draft.xi.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
                    </select>
                  </label>
                  <label style={field()}>
                    Wicketkeeper
                    <select data-testid="pick-keeper" value={draft.keeper ?? ""} disabled={!draft.xi.length}
                      onChange={(e) => edit((d) => setKeeper(d, e.target.value || null))} style={select()}>
                      <option value="">Not named</option>
                      {draft.xi.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
                    </select>
                  </label>
                  <p data-testid="pick-twelfth-name" style={{ ...T.role.body, margin: 0, color: T.content.primary }}>
                    <span style={{ color: T.content.secondary }}>Twelfth man: </span>{twelfth ? twelfth.name : "none named"}
                  </p>
                  <p data-testid="pick-balance" style={{ ...T.role.body, margin: 0, color: T.content.primary }}>
                    <span style={{ color: T.content.secondary }}>Bowling: </span>{balanceWords(bowlingBalance(draft.xi, byId))}
                  </p>
                </section>
              </div>
            </div>
          )}

          {anyChip && <LoadSentence testid="pick-load-sentence"/>}
        </div>

        <div style={{ padding: T.space.lg, display: "grid", gap: T.space.sm, borderTop: `1px solid ${T.line.normal}` }}>
          <p data-testid="pick-side-foot" style={quiet()}>
            {full ? "The XI is full. " : ""}{SAVE_IS_PUBLISH_WORDS}
          </p>
          {said && <p role="alert" data-testid="pick-side-said" style={{ ...T.role.body, fontSize: "14px", margin: 0, color: T.semantic.criticalText }}>{said.words}</p>}
          <button type="button" data-testid="pick-side-save" className="os-state" disabled={saving || read?.players == null || !!drag.dragging} onClick={save}
            style={{ ...btn(), background: T.content.primary, color: inkOn(T.content.primary), border: "none", opacity: saving ? 0.7 : 1 }}>
            {saving ? "Saving…" : "Save the team sheet"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * The way in from the Match Centre's Match Details: a button for the person
 * whose one assignment holds `team.select` for a side of this fixture, on a
 * fixture still to be played, and nothing for anyone else. Layout, not
 * authority: the route and the database decide again.
 * @param {{match: any}} p
 */
export function PickSideEntry({ match }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const opener = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const gate = useMemo(() => (signedIn() ? cockpitGate(profile()?.assignments, match) : null), [match]);
  if (!gate?.panels.select || match.status !== "upcoming") return null;
  return (
    <div style={{ display: "grid", gap: T.space.xs, marginBottom: T.space.md }}>
      <button type="button" ref={opener} data-testid="pick-side-entry" className="os-state" onClick={() => { setSaved(false); setOpen(true); }}
        style={{ ...btn(), justifySelf: "start" }}>Pick the side</button>
      {saved && <p data-testid="pick-side-entry-saved" style={quiet()}>The side was saved. It is on the fixture's Coach tab.</p>}
      {open && <PickSide match={match} gate={gate} onSaved={() => setSaved(true)} onClose={() => { setOpen(false); opener.current?.focus(); }}/>}
    </div>
  );
}

const quiet = () => ({ ...T.role.body, fontSize: "14px", color: T.content.secondary, margin: 0 });
const btn = () => ({ minHeight: "44px", padding: `0 ${T.space.lg}`, background: "transparent", color: T.content.primary,
  border: `1px solid ${T.line.normal}`, borderRadius: T.radius.pill, cursor: "pointer", fontFamily: T.type.body, fontSize: "14px", fontWeight: 600 });
// A pressed toggle is drawn with a strong edge and the raised surface, never filled: the one filled button is the save.
const toggle = (/** @type {boolean} */ on) => ({ ...btn(), minWidth: "44px", border: `${on ? 2 : 1}px solid ${on ? T.content.primary : T.line.strong}`,
  background: on ? T.surface.interactive : "transparent", color: T.content.primary });
const heading = () => ({ ...T.role.label, margin: 0, color: T.content.secondary });
const tag = () => ({ ...T.role.label, padding: "2px 8px", borderRadius: T.radius.pill, border: `1px solid ${T.line.strong}`, color: T.content.primary });
const field = () => ({ ...T.role.body, fontSize: "14px", color: T.content.secondary, display: "grid", gap: T.space.xs });
const select = () => ({ minHeight: "44px", minWidth: "72px", padding: "0 10px", boxSizing: /** @type {const} */ ("border-box"), background: T.surface.base, color: T.content.primary,
  border: `1px solid ${T.content.tertiary}`, borderRadius: T.radius.md, fontFamily: T.type.body, fontSize: T.role.control.fontSize });
