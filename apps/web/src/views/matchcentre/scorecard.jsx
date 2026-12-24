import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { T } from "../../design/tokens.js";
import { didNotBat, dismissalKey, extrasOf, fowLines, keepersOfSide, oversOf, runCounts, teamOf } from "../../lib/matchCentre.js";
import { Icon } from "../../ui/iconCore.jsx";
import { SideName, Quiet } from "./bits.jsx";
import { isSuperOver, superOverTitle, superOversOf } from "../../lib/superOver.js";
import { scrollerOf } from "../../lib/toBall.js";
import { useHeadOnScreen } from "../../ui/headOnScreen.js";
import { BAT_COLUMNS, BOWL_COLUMNS, KEEP, PHONE_TABLE_QUERY, foldColumns, gridOf } from "../../lib/wideTable.js";
import { useMedia } from "../../ui/useMedia.js";

/**
 * THE SCORECARD (DESIGN_DIRECTION §10 item 7, the prototype's p7–p9): an
 * innings toggle; each batter's dismissal on a second line under the name;
 * the not-out batters shaded; "Did not bat"; the extras broken out as NB ·
 * WD · B · LB · PEN; a total bar; the bowling; the fall of wickets as
 * "43/3 · R Rickelton · 5.5". Every figure is the fold's.
 *
 * A batter's row opens (p8, item 8), for a signed-in reader: his 1s, 2s, 3s,
 * 4s and 6s, his wagon wheel, and the commentary line of his dismissal.
 *
 * NOTHING SIGNED-IN IS IMPORTED HERE (SCRBRD-083). The signed-in Match
 * Centre passes what only it has — `opens` (the row opens), `profileOf`
 * (the reader's own profile of a player, by his roster read and role) and
 * `Wheel` (a batter's wagon wheel, which needs the placement the public log
 * never carries) — and the public page (src/public/) passes none of them.
 * So the public bundle can use this tab without pulling the role model, the
 * profile screens or the scorer's charts into its entry.
 */

/**
 * Which innings the tab shows: one button per side, as the prototype has it.
 * The match's own innings only — a super over (SCRBRD-114 phase 3b) sits in
 * its own block below them and is never mixed in.
 */
export function InningsToggle({ match, innings, inningsSel, setInningsSel }) {
  const shown = innings.map((inn, i) => [inn, i]).filter(([inn]) => inn && !isSuperOver(inn));
  if (shown.length < 2) return null;
  return (
    <div role="group" aria-label="Innings" data-testid="mc-innings-toggle"
      style={{ display: "flex", gap: T.space.xs, marginBottom: T.space.md, flexWrap: "wrap" }}>
      {shown.map(([inn, i]) => {
        const on = i === inningsSel;
        return (
          <button key={i} type="button" aria-pressed={on} onClick={() => setInningsSel(i)} data-testid={`mc-innings-${i}`}
            className="pressBtn os-state"
            style={{ flex: "1 1 0", minWidth: 0, minHeight: "44px", padding: `${T.space.xs} ${T.space.md}`, cursor: "pointer",
              borderRadius: T.radius.md, border: `1px solid ${on ? T.content.primary : T.line.normal}`,
              background: on ? T.content.primary : "transparent", color: on ? T.surface.canvas : T.content.secondary,
              // The side's whole name, wrapped: a school's name is the one thing here that cannot be cut short (I32).
              fontFamily: T.type.body, fontSize: "14px", fontWeight: 600, lineHeight: 1.25, overflowWrap: "anywhere" }}>
            <SideName side={teamOf(match, inn)}/> innings
          </button>
        );
      })}
    </div>
  );
}

// Each figure column's width; the name takes the rest.
const BAT_W = { "R": "36px", "B": "32px", "4s": "30px", "6s": "28px", "SR": "62px" };
const BOWL_W = { O: "36px", M: "28px", R: "36px", W: "28px", Econ: "62px" };
// Where a figure is a button to its balls (Q9, signed in), its column is 44px, the tap floor.
const TAP_W = "44px";

/**
 * A header row: the label, and the figures' heads right-aligned. On a phone it
 * stays at the top of the screen while its table's rows scroll under it
 * (CRI-1.6, useHeadOnScreen below), so "R B 4s 6s SR" is never off screen
 * above the figures it names. Opaque, so a row never shows through it; the
 * cells keep role=columnheader wherever it sits.
 */
function HeadRow({ cols, heads, label, icon }) {
  // Slice 24b: each short head carries its full name for a screen reader ("R" is "Runs").
  return (
    <div role="row" className="mc-head" data-testid="mc-head" style={{ display: "grid", gridTemplateColumns: cols, gap: T.space.xs, alignItems: "center",
      padding: `${T.space.sm} ${T.space.md}`, borderBottom: `1px solid ${T.line.normal}`, background: T.surface.base }}>
      <span role="columnheader" style={{ ...T.role.label, color: T.content.secondary, display: "inline-flex", gap: T.space.xs, alignItems: "center" }}>
        {icon && <Icon name={icon}/>}{label}
      </span>
      {heads.map((h) => <span key={h.key} role="columnheader" aria-label={h.full} title={h.full} style={{ ...T.role.label, color: T.content.secondary, textAlign: "right" }}>{h.short}</span>)}
    </div>
  );
}

/**
 * Figures, right-aligned and tabular. `tap` (EXPERIENCE_PASS Q9, signed in
 * only): the figure at `at` is a button to that player's balls in the
 * Commentary, inside its cell (the table keeps its cells), whose column is
 * then 44px (COLS_TAP), the tap floor. The figure is underlined, never a
 * colour alone.
 */
function Figs({ values, strong = 0, tap = null }) {
  return values.map((v, i) => (
    <span key={i} role="cell" style={{ ...T.role.figure.sm, textAlign: "right", color: i === strong ? T.content.primary : T.content.secondary,
      fontWeight: i === strong ? 500 : 400 }}>
      {tap?.at === i ? (
        <button type="button" onClick={tap.on} aria-label={tap.label} data-testid={tap.id} className="os-state"
          style={{ width: "100%", minHeight: "44px", padding: 0, border: "none", borderRadius: T.radius.sm, background: "transparent", cursor: "pointer",
            font: "inherit", color: "inherit", textAlign: "right", textDecoration: "underline dotted", textUnderlineOffset: "3px" }}>{v ?? "–"}</button>
      ) : v ?? "–"}
    </span>
  ));
}

/**
 * Slice 24b: on a phone the figures that do not stay beside the name open
 * here, under the row, each with its full name: "4 Fours", "1 Sixes",
 * "124.24 Strike rate". The same figures the wide card draws in its row.
 */
function FoldedFigs({ folded, values, testid }) {
  if (!folded.length) return null;
  return (
    <dl data-testid={testid} style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap", margin: 0 }}>
      {folded.map((c) => (
        <div key={c.key} data-testid={`${testid}-${c.key}`} style={{ display: "grid", justifyItems: "center", minWidth: "64px", padding: `${T.space.xs} ${T.space.sm}`,
          border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md, background: T.surface.raised }}>
          <dt style={{ ...T.role.label, color: T.content.secondary, textTransform: "none", order: 2 }}>{c.full}</dt>
          <dd style={{ ...T.role.figure.md, color: T.content.primary, margin: 0, order: 1 }}>{values[c.at] ?? "–"}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Does this box hold more than it shows, to its right? Measured, not guessed:
 * a scorecard fits a phone, and scrolls sideways only where the screen is
 * narrower than its six columns (`.mc-table` under 300px: a phone at 200%
 * zoom). Answered again as it is resized or scrolled.
 * @param {{current: HTMLElement | null}} ref
 */
function useMoreToTheRight(ref) {
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const check = () => setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 1);
    check();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
    ro?.observe(el);
    el.addEventListener("scroll", check, { passive: true });
    return () => { ro?.disconnect(); el.removeEventListener("scroll", check); };
  }, [ref]);
  return more;
}

/**
 * A scorecard table, and its scroll cue (CRI-1.6): where the table is wider
 * than the screen, a line above it says so and its right edge fades, until
 * the reader has scrolled to its last column. Seen, not said: a screen reader
 * reads every cell wherever the box is scrolled, so the cue is aria-hidden.
 */
function CardTable({ label, testid = undefined, style, outer = undefined, children }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  const more = useMoreToTheRight(ref);
  useHeadOnScreen(ref);
  return (
    <div style={outer}>
      {more && (
        <p data-testid="mc-scroll-cue" aria-hidden="true" style={{ margin: `0 0 ${T.space.xs}`, fontFamily: T.type.body, fontSize: "13px",
          lineHeight: 1.35, color: T.content.secondary, textAlign: "right" }}>
          Scroll sideways for every figure <span>›</span>
        </p>
      )}
      <div style={{ position: "relative" }}>
        <div ref={ref} role="table" aria-label={label} data-testid={testid} className="mc-table" style={style}>{children}</div>
        {more && <div data-testid="mc-scroll-fade" aria-hidden="true" style={{ position: "absolute", top: 0, right: 0, bottom: 0, width: "28px",
          pointerEvents: "none", background: `linear-gradient(to right, transparent, ${T.surface.canvas})` }}/>}
      </div>
    </div>
  );
}

const sr = (r, b) => (b ? ((r / b) * 100).toFixed(2) : "—");
const econ = (r, b) => (b ? (r / (b / 6)).toFixed(2) : "—");

/** The line under a batter's name. */
function howOut(b) {
  if (b.status === "out") return b.dismissal ?? "out";
  if (b.status === "retired") return "retired, not out";
  return "not out";
}

/** The wicket-keeper's mark beside his name (SCRBRD-126), as a printed card has it. */
function KeeperMark() {
  return <span data-testid="mc-keeper-mark" aria-label="wicket-keeper" title="Wicket-keeper" style={{ color: T.content.secondary }}>†</span>;
}

/**
 * Family mode (step 4 G13): the reader's own child's row — or the pupil's own
 * — is lit, with a rule down its edge and a word beside the name, never a
 * colour alone (§3.7). Nothing about any other row changes.
 */
function FocusTag({ label }) {
  return (
    <span data-testid="mc-focus-tag" style={{ ...T.role.label, fontSize: "12px", color: T.content.primary, border: `1px solid ${T.line.strong}`,
      borderRadius: T.radius.pill, padding: "1px 8px", whiteSpace: "nowrap" }}>{label}</span>
  );
}
const focusEdge = (lit) => (lit ? { borderLeft: `4px solid ${T.brand.accentText}` } : {});

/**
 * A batter's row, which opens for a signed-in reader. CRI-3.2: `passport` is
 * the link to his passport, drawn by MatchView's passportOf (lib/passportLink.js)
 * where the passport read would admit this reader; the public page passes none.
 */
function BatterRow({ b, inn, open, onToggle, full = true, commentaryLine, onBall = null, onFigs = null, cols, fold, profile, passport = null, Wheel, kept = false, lit = false, litLabel = null }) {
  const notOut = b.status !== "out";
  // `full`: the row opens to his run counts, wheel and line (signed in). Otherwise it opens, on a phone, to his folded figures alone.
  const counts = open && full ? runCounts(inn, b.id) : null;
  const opens = !!onToggle;
  const all = [b.runs, b.balls, b.fours, b.sixes, sr(b.runs, b.balls)];
  const values = fold.shown.map((c) => all[c.at]);
  const runsAt = fold.shown.findIndex((c) => c.key === "R");
  const nameCell = (
    <span style={{ minWidth: 0, width: "100%", display: "grid", gap: "2px", textAlign: "left" }}>
      <span style={{ ...T.role.body, fontSize: "15px", fontWeight: 600, color: T.content.primary, display: "flex", alignItems: "center", gap: T.space.xs, flexWrap: "wrap", overflowWrap: "anywhere", minWidth: 0 }}>
        {b.name}{kept && <KeeperMark/>}{b.status === "batting" && <span aria-label="not out" style={{ color: T.content.secondary }}>*</span>}
        {lit && litLabel && <FocusTag label={litLabel}/>}
        {opens && <Icon name="chevron-down" style={{ marginLeft: "auto", color: T.content.tertiary, transform: open ? "rotate(180deg)" : "none" }}/>}
      </span>
      <span data-testid="mc-dismissal" style={{ fontFamily: T.type.body, fontSize: "13px", lineHeight: 1.35, color: T.content.secondary }}>{howOut(b)}</span>
    </span>
  );
  return (
    <div role="rowgroup" data-testid="mc-bat-row" data-not-out={notOut ? "true" : undefined} data-focus={lit ? "true" : undefined}
      style={{ borderBottom: `1px solid ${T.line.subtle}`, background: notOut || lit ? T.surface.interactive : "transparent", ...focusEdge(lit) }}>
      <div role="row" style={{ display: "grid", gridTemplateColumns: cols, gap: T.space.xs, alignItems: "center",
        padding: `${T.space.sm} ${T.space.md}`, minHeight: "44px" }}>
        {opens ? (
          <span role="rowheader" style={{ minWidth: 0, display: "block" }}>
            <button type="button" onClick={onToggle} aria-expanded={open} data-testid="mc-bat-open" className="os-state"
              style={{ cursor: "pointer", minWidth: 0, minHeight: "44px", width: "100%", display: "flex", alignItems: "center", padding: 0,
                background: "transparent", border: "none", borderRadius: T.radius.sm, color: "inherit", font: "inherit", textAlign: "left" }}>
              {nameCell}
            </button>
          </span>
        ) : <span role="rowheader">{nameCell}</span>}
        <Figs values={values}
          tap={onFigs && runsAt >= 0 && { at: runsAt, on: onFigs, id: "mc-bat-balls", label: `Balls faced by ${b.name}, ${b.runs} off ${b.balls}, in the commentary` }}/>
      </div>
      {open && (
        <div data-testid="mc-player-row" style={{ padding: `0 ${T.space.md} ${T.space.md}`, display: "grid", gap: T.space.md }}>
          <FoldedFigs folded={fold.folded} values={all} testid="mc-bat-folded"/>
          {full && <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }} data-testid="mc-run-counts">
            {["1", "2", "3", "4", "6"].map((k) => (
              <span key={k} style={{ display: "grid", justifyItems: "center", minWidth: "48px", padding: `${T.space.xs} ${T.space.sm}`,
                border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md, background: T.surface.raised }}>
                <span style={{ ...T.role.figure.md, color: T.content.primary }}>{counts[k]}</span>
                <span style={{ ...T.role.label, color: T.content.secondary, textTransform: "none" }}>{k}s</span>
              </span>
            ))}
          </div>}
          {full && Wheel && <Wheel inn={inn} playerId={b.id} title={`${b.name}: wagon wheel`}/>}
          {/* CRI-1.5: the dismissal's line opens the Commentary at that very ball, where the page has one to open. */}
          {full && commentaryLine && (onBall ? (
            <button type="button" onClick={onBall} data-testid="mc-dismissal-link" className="pressBtn os-state"
              style={{ justifySelf: "stretch", minHeight: "44px", display: "flex", alignItems: "center", gap: T.space.sm, cursor: "pointer",
                textAlign: "left", background: "transparent", border: "none", borderLeft: `3px solid ${T.line.strong}`, borderRadius: 0,
                padding: `${T.space.xs} 0 ${T.space.xs} ${T.space.md}`, color: T.content.primary, font: "inherit" }}>
              <span data-testid="mc-dismissal-line" style={{ ...T.role.body, color: T.content.primary, flex: 1, minWidth: 0 }}>{commentaryLine}</span>
              <span style={{ ...T.role.body, fontSize: "13px", color: T.content.secondary, display: "inline-flex", alignItems: "center", gap: "2px", whiteSpace: "nowrap" }}>
                In commentary <span aria-hidden="true">›</span>
              </span>
            </button>
          ) : (
            <p data-testid="mc-dismissal-line" style={{ ...T.role.body, color: T.content.primary, margin: 0,
              borderLeft: `3px solid ${T.line.strong}`, paddingLeft: T.space.md }}>
              {commentaryLine}
            </p>
          ))}
          {full && (profile || passport) && (
            <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>
              {profile && (
                <button type="button" onClick={profile} className="pressBtn os-state"
                  style={{ minHeight: "44px", padding: `0 ${T.space.lg}`, cursor: "pointer",
                    background: "transparent", border: `1px solid ${T.line.normal}`, borderRadius: T.radius.pill,
                    color: T.content.primary, fontFamily: T.type.body, fontSize: "14px", fontWeight: 500 }}>
                  Open profile
                </button>
              )}
              {passport}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * One innings' card: its head, batting, extras, total, bowling and fall of
 * wickets. `idx` is its place in the match's list of innings (the log's
 * innings number): the scorecard of a match innings, or of a super over's.
 */
function InningsBody({ match, innings, idx, commentary, events, opens, profileOf, passportOf, Wheel, focus, focusLabel, toBall = null, restore = null, figureTap = null }) {
  // CRI-1.5: back from the Commentary, the row the reader had open is open again.
  const [openId, setOpenId] = useState(() => (restore?.innings === idx ? restore.openId ?? null : null));
  // Slice 24b: a bowler's row open on a phone (his maidens and economy), one at a time.
  const [openBowl, setOpenBowl] = useState(/** @type {string | null} */ (null));
  // Slice 24b: on a phone the name and the figures that matter stay in the row; the rest open in it, for every reader.
  const narrow = useMedia(PHONE_TABLE_QUERY);
  const batFold = foldColumns(BAT_COLUMNS, KEEP.bat, narrow);
  const bowlFold = foldColumns(BOWL_COLUMNS, KEEP.bowl, narrow);
  const inningsSel = idx;
  const inn = innings[idx];
  const side = teamOf(match, inn);
  const ex = extrasOf(inn);
  const fow = fowLines(inn);
  const dnb = didNotBat(inn);
  // Who kept wicket for this side when it fielded, and in this innings (SCRBRD-126).
  const kept = keepersOfSide(innings, inningsSel);
  const keepers = inn.keepers ?? [];
  const innEvents = (events ?? []).filter((e) => (e.innings ?? 0) === inningsSel);
  const byKey = new Map((commentary ?? []).map((c) => [c.key, c]));
  // Q9: the figures' columns widen to the tap floor only where some figure here is a button.
  const tapsBat = !!figureTap && inn.batsmen.some((b) => figureTap("bat", b, idx));
  const tapsBowl = !!figureTap && inn.bowlers.some((bw) => figureTap("bowl", bw, idx));
  const cols = gridOf(batFold.shown, tapsBat ? { ...BAT_W, R: TAP_W } : BAT_W);
  const bowlCols = gridOf(bowlFold.shown, tapsBowl ? { ...BOWL_W, R: TAP_W } : BOWL_W);
  const rowOpens = opens || batFold.folded.length > 0;
  return (
    <div>
      <div data-testid="mc-innings-head" data-from-scorebook={inn.summarised ? "true" : undefined} style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: T.space.md,
        padding: `${T.space.md} ${T.space.lg}`, background: T.board.face, color: T.board.figure, borderRadius: `${T.radius.lg} ${T.radius.lg} 0 0` }}>
        <span style={{ ...T.role.title.md, color: T.board.figure, minWidth: 0 }}>
          <SideName side={side}/>
          {/* SCRBRD-120: an innings known by its figures, typed from a paper scorebook
              and confirmed by a second person, has no deliveries to show. A label, no more. */}
          {inn.summarised && (
            <span data-testid="mc-from-scorebook" style={{ display: "block", fontFamily: T.type.body, fontSize: "13px", fontWeight: 400, color: T.board.dim }}>
              From the scorebook
            </span>
          )}
          {/* D4: a book whose batting figures differ from its total says so, in a footnote. */}
          {inn.summarised?.unreconciled && Number.isInteger(inn.summarised.unreconciled.runs) && (
            <span data-testid="mc-scorebook-footnote" style={{ display: "block", fontFamily: T.type.body, fontSize: "13px", fontWeight: 400, color: T.board.dim }}>
              The book's batting figures differ from its total by {Math.abs(inn.summarised.unreconciled.runs)}.
            </span>
          )}
        </span>
        <span style={{ textAlign: "right", whiteSpace: "nowrap" }}>
          <span style={{ ...T.role.figure.lg, color: T.board.figure }}>{inn.runs}/{inn.wickets}</span>
          <span style={{ display: "block", fontFamily: T.type.body, fontSize: "13px", color: T.board.dim }}>
            ({oversOf(inn.balls)} overs){inn.balls ? ` · CRR ${econ(inn.runs, inn.balls)}` : ""}
          </span>
        </span>
      </div>

      <CardTable label="Batting" style={{ border: `1px solid ${T.line.normal}`, borderTop: "none" }}>
        <HeadRow cols={cols} label="Batting" icon="bat" heads={batFold.shown}/>
        {inn.batsmen.map((b) => {
          const key = b.status === "out" ? dismissalKey(inn, b.id, innEvents) : null;
          const line = key ? byKey.get(key)?.text ?? null : null;
          const figs = figureTap?.("bat", b, idx);
          return (
            <BatterRow key={b.id} b={b} inn={inn} open={openId === b.id}
              onToggle={rowOpens ? () => setOpenId(openId === b.id ? null : b.id) : null} full={opens}
              commentaryLine={line}
              onBall={line && toBall ? (e) => toBall({ key, innings: idx, openId: b.id, from: e.currentTarget }) : null}
              onFigs={figs ? (e) => figs(e, openId) : null}
              cols={cols} fold={batFold} profile={profileOf(b.id)} passport={passportOf(b.id, b.name)} Wheel={Wheel} kept={kept.has(b.id)} lit={!!focus?.has(b.id)} litLabel={focusLabel}/>
          );
        })}
        {dnb.map((p) => (
          <div key={p.id} role="row" data-testid="mc-dnb" style={{ display: "grid", gridTemplateColumns: cols, gap: T.space.xs, alignItems: "center",
            padding: `${T.space.sm} ${T.space.md}`, minHeight: "44px", borderBottom: `1px solid ${T.line.subtle}` }}>
            <span role="rowheader" style={{ display: "grid", gap: "2px" }}>
              <span style={{ ...T.role.body, fontSize: "15px", fontWeight: 600, color: T.content.primary }}>{p.name}{kept.has(p.id) && <KeeperMark/>}</span>
              <span style={{ fontFamily: T.type.body, fontSize: "13px", color: T.content.secondary }}>{inn.absent?.some((a) => a.id === p.id) ? "Absent" : "Did not bat"}</span>
            </span>
            <Figs values={batFold.shown.map(() => "–")} strong={-1}/>
          </div>
        ))}
        <div data-testid="mc-extras" style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: T.space.sm,
          padding: `${T.space.sm} ${T.space.md}`, background: T.surface.base, borderBottom: `1px solid ${T.line.normal}` }}>
          <span style={{ ...T.role.body, fontWeight: 600, color: T.content.primary }}>Extras <span style={{ ...T.role.figure.sm }}>{ex.total ?? "–"}</span></span>
          <span style={{ ...T.role.figure.sm, color: T.content.secondary }}>
            {Object.entries(ex.parts).map(([k, v]) => `${k} ${v ?? "–"}`).join(" · ")}
          </span>
        </div>
        <div data-testid="mc-total" style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: T.space.md,
          padding: `${T.space.md} ${T.space.md}`, background: T.surface.interactive }}>
          <span style={{ ...T.role.label, fontSize: "14px", color: T.content.primary }}>Total</span>
          <span style={{ whiteSpace: "nowrap" }}>
            <span style={{ fontFamily: T.type.body, fontSize: "14px", color: T.content.secondary, marginRight: T.space.sm }}>({oversOf(inn.balls)} overs)</span>
            <span style={{ ...T.role.figure.md, color: T.content.primary }}>{inn.runs}/{inn.wickets}</span>
          </span>
        </div>
      </CardTable>

      {inn.bowlers.length > 0 && (
        <CardTable label="Bowling" testid="mc-bowling" outer={{ marginTop: T.space.lg }}
          style={{ border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg, overflow: "hidden" }}>
          <HeadRow cols={bowlCols} label="Bowling" icon="ball" heads={bowlFold.shown}/>
          {inn.bowlers.map((bw) => {
            const nm = <>{bw.name}{focus?.has(bw.id) && focusLabel && <FocusTag label={focusLabel}/>}</>;
            const figs = figureTap?.("bowl", bw, idx);
            const all = [oversOf(bw.balls), bw.maidens, bw.runs, bw.wickets, econ(bw.runs, bw.balls)];
            const at = (k) => bowlFold.shown.findIndex((c) => c.key === k);
            const lit = focus?.has(bw.id);
            const rowStyle = { display: "grid", gridTemplateColumns: bowlCols, gap: T.space.xs, alignItems: "center",
              padding: `${T.space.sm} ${T.space.md}`, minHeight: "44px" };
            const figures = <Figs values={bowlFold.shown.map((c) => all[c.at])} strong={at("W")}
              tap={figs && at("R") >= 0 && { at: at("R"), on: (e) => figs(e, openId), id: "mc-bowl-balls", label: `Balls bowled by ${bw.name}, ${bw.wickets} for ${bw.runs}, in the commentary` }}/>;
            const nameStyle = { ...T.role.body, fontSize: "15px", fontWeight: 600, color: T.content.primary, minWidth: 0,
              display: "flex", alignItems: "center", gap: T.space.xs, flexWrap: "wrap" };
            if (!bowlFold.folded.length) return (
            <div key={bw.id} role="row" data-testid="mc-bowl-row" data-focus={lit ? "true" : undefined}
              style={{ ...rowStyle, borderBottom: `1px solid ${T.line.subtle}`,
              ...(lit ? { background: T.surface.interactive, ...focusEdge(true) } : {}) }}>
              <span role="rowheader" style={nameStyle}>
                {/* CRI-3.2: his passport in one tap, where this reader may read it. */}
                {passportOf(bw.id, bw.name, nm) ?? nm}
              </span>
              {figures}
            </div>
            );
            // Slice 24b, on a phone: his name opens the row to his maidens and economy, and his passport where this reader may read it.
            const open = openBowl === bw.id;
            const passport = passportOf(bw.id, bw.name);
            return (
            <div key={bw.id} role="rowgroup" data-testid="mc-bowl-row" data-focus={lit ? "true" : undefined}
              style={{ borderBottom: `1px solid ${T.line.subtle}`, ...(lit ? { background: T.surface.interactive, ...focusEdge(true) } : {}) }}>
              <div role="row" style={rowStyle}>
                <span role="rowheader" style={{ minWidth: 0, display: "block" }}>
                  <button type="button" onClick={() => setOpenBowl(open ? null : bw.id)} aria-expanded={open} data-testid="mc-bowl-open" className="os-state"
                    style={{ cursor: "pointer", minWidth: 0, minHeight: "44px", width: "100%", display: "flex", alignItems: "center", padding: 0,
                      background: "transparent", border: "none", borderRadius: T.radius.sm, color: "inherit", font: "inherit", textAlign: "left" }}>
                    <span style={{ ...nameStyle, width: "100%" }}>
                      {nm}
                      <Icon name="chevron-down" style={{ marginLeft: "auto", color: T.content.tertiary, transform: open ? "rotate(180deg)" : "none" }}/>
                    </span>
                  </button>
                </span>
                {figures}
              </div>
              {open && (
                <div data-testid="mc-bowl-detail" style={{ padding: `0 ${T.space.md} ${T.space.md}`, display: "grid", gap: T.space.md }}>
                  <FoldedFigs folded={bowlFold.folded} values={all} testid="mc-bowl-folded"/>
                  {passport && <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap" }}>{passport}</div>}
                </div>
              )}
            </div>
            );
          })}
          {(inn.bowlerChanges ?? []).map((c, i) => {
            const nm = (id) => inn.bowlers.find((b) => b.id === id)?.name ?? "another bowler";
            return (
              <p key={i} style={{ fontFamily: T.type.body, fontSize: "13px", color: T.content.secondary, margin: 0, padding: `${T.space.xs} ${T.space.md}` }}>
                Over {c.over + 1}.{c.ballInOver}: {nm(c.to)} finished the over for {nm(c.from)}.
              </p>
            );
          })}
          {/* Who kept wicket in this innings (SCRBRD-126), in the order each took the gloves. */}
          {keepers.length > 0 && (
            <p data-testid="mc-keepers" style={{ fontFamily: T.type.body, fontSize: "13px", color: T.content.secondary, margin: 0, padding: `${T.space.xs} ${T.space.md}` }}>
              {keepers.length === 1 ? "Wicket-keeper" : "Wicket-keepers"}: {keepers.map((k, i) => (
                <span key={k.id}>{i > 0 && ", "}{k.name} <KeeperMark/></span>
              ))}
            </p>
          )}
        </CardTable>
      )}

      {fow.length > 0 && (
        <div data-testid="mc-fow" style={{ marginTop: T.space.lg, border: `1px solid ${T.line.normal}`, borderRadius: T.radius.lg, overflow: "hidden" }}>
          <div style={{ ...T.role.label, color: T.content.secondary, padding: `${T.space.sm} ${T.space.md}`, borderBottom: `1px solid ${T.line.normal}`,
            display: "flex", gap: T.space.xs, alignItems: "center" }}>
            <Icon name="bails-off"/>Fall of wickets
          </div>
          <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {fow.map((f, i) => (
              <li key={i} data-testid="mc-fow-line" style={{ ...T.role.figure.sm, color: T.content.primary, padding: `${T.space.sm} ${T.space.md}`,
                borderBottom: i < fow.length - 1 ? `1px solid ${T.line.subtle}` : "none" }}>{f}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

/** How a super over stands, in words: who won it, that it was level, or that it is not finished. */
function pairWords(match, p) {
  if (p.state === "won") return `${teamOf(match, p.winner).full} won`;
  if (p.state === "tied") return "Level";
  return p.innings.some((x) => x.endReason === "abandoned") ? "Not completed" : "In progress";
}

/**
 * A super over (SCRBRD-114 phase 3b, §4), below the match's innings and
 * never mixed into their figures: its two lines at a glance, who won it, and
 * the card of either innings of the pair.
 */
function SuperOverBlock({ pair, ...rest }) {
  const { match, innings } = rest;
  const [which, setWhich] = useState(0);
  const at = pair.at[Math.min(which, pair.at.length - 1)];
  return (
    <section data-testid={`mc-superover-${pair.n}`} aria-label={superOverTitle(pair.n)} style={{ marginTop: T.space.xl }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: T.space.md, flexWrap: "wrap",
        padding: `${T.space.md} ${T.space.lg}`, background: T.board.face, color: T.board.figure, borderRadius: `${T.radius.lg} ${T.radius.lg} 0 0` }}>
        <h3 data-testid="mc-superover-title" style={{ ...T.role.title.md, color: T.board.figure, margin: 0 }}>{superOverTitle(pair.n)}</h3>
        <span data-testid="mc-superover-state" style={{ fontFamily: T.type.body, fontSize: "14px", fontWeight: 600, color: T.board.figure }}>{pairWords(match, pair)}</span>
      </div>
      <div role="group" aria-label={`${superOverTitle(pair.n)}: innings`} style={{ display: "grid", gap: T.space.xs, padding: T.space.sm,
        border: `1px solid ${T.line.normal}`, borderTop: "none" }}>
        {pair.at.map((i, k) => {
          const x = innings[i];
          const on = k === which;
          return (
            <button key={i} type="button" aria-pressed={on} onClick={() => setWhich(k)} data-testid={`mc-superover-${pair.n}-innings-${k}`}
              className="pressBtn os-state"
              style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: T.space.md, minHeight: "44px",
                padding: `${T.space.xs} ${T.space.md}`, cursor: "pointer", borderRadius: T.radius.md, textAlign: "left",
                border: `${on ? 2 : 1}px solid ${on ? T.content.primary : T.line.normal}`, background: on ? T.surface.raised : "transparent",
                color: T.content.primary, fontFamily: T.type.body, fontSize: "15px", fontWeight: on ? 600 : 500 }}>
              <span style={{ minWidth: 0 }}><SideName side={teamOf(match, x)}/> · {k === 0 ? "bat first" : "chase"}</span>
              <span style={{ ...T.role.figure.sm, whiteSpace: "nowrap" }}>{x.runs}/{x.wickets} <span style={{ color: T.content.secondary }}>({oversOf(x.balls)})</span></span>
            </button>
          );
        })}
      </div>
      <InningsBody {...rest} idx={at} key={at}/>
    </section>
  );
}

/**
 * `toBall` (CRI-1.5): where the page can open the Commentary at a ball, a
 * dismissal's line does, saying which innings and row it left; `restore` is
 * that place again, coming back — the row reopened and the page where it was
 * — and `onRestored` says it has been put back. The public page passes none.
 *
 * `figureTap` (EXPERIENCE_PASS Q9): `(kind, row, innings) => ((e, openId) => void) | null`,
 * MatchView's, signed in only — a batter's runs or a bowler's figures open the
 * Commentary at his balls alone. The public page passes none: a per-boy list
 * of balls is a player page in all but name (PUBLIC_DATA A4, L7).
 */
export function ScorecardTab({ match, innings, commentary, events, inningsSel, setInningsSel, opens = false, profileOf = () => null, passportOf = () => null, Wheel = null, focus = null, focusLabel = null,
                               toBall = null, restore = null, onRestored = null, figureTap = null }) {
  const at = useRef(/** @type {HTMLElement | null} */ (null));
  // Once, as the tab is drawn again: the page back where the reader left it.
  useLayoutEffect(() => {
    if (!restore) return;
    const sc = scrollerOf(at.current);
    if (sc) sc.scrollTop = restore.scrollTop ?? 0;
    onRestored?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The innings the toggle is on is one of the match's own, always: a super
  // over has its block below.
  const sel = innings[inningsSel] && !isSuperOver(innings[inningsSel]) ? inningsSel : Math.max(0, innings.findIndex((x) => x && !isSuperOver(x)));
  const inn = innings[sel];
  if (!inn) return <Quiet testid="mc-scorecard-empty">Nothing has been scored yet.</Quiet>;
  const body = { match, innings, commentary, events, opens, profileOf, passportOf, Wheel, focus, focusLabel, toBall, restore, figureTap };
  return (
    <section ref={at} data-testid="mc-scorecard" aria-label="Scorecard">
      <InningsToggle match={match} innings={innings} inningsSel={sel} setInningsSel={setInningsSel}/>
      <InningsBody {...body} idx={sel} key={sel}/>
      {superOversOf(innings).map((p) => <SuperOverBlock key={p.n} pair={p} {...body}/>)}
    </section>
  );
}
