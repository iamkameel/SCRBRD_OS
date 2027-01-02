/**
 * THE FAMILY APP — the parent's four destinations (redesign step 4, phase A;
 * docs/design/STEP4_parent_pupil.md §2.1): Home (P1), Matches (P2, opening
 * P3 and P4), Notices (P5) and Family (P6, with P7a and P7b).
 *
 * A parent's screen is about one child and is calm (DESIGN_DIRECTION §6).
 * The children come from `my_children` (G1) — her own live guardian links
 * and nothing else. Home is one section per child, with a chip per child
 * that jumps to his (STITCH_FULL_MAP Q2); Matches shows one child at a time,
 * by the switcher (§3.1). Every card is handed its child and narrows what it
 * reads to him, so no section names another child, even for a parent whose
 * staff role reads the whole side.
 *
 * NOTHING HERE DECIDES ACCESS. Every read is the server's, under the
 * reader's own policy; the screens only choose what to draw.
 */
import { Suspense, useCallback, useEffect, useState } from "react";
import { lazyAgain } from "../../lib/lazyAgain.jsx";
import { T } from "../../design/tokens.js";
import { useLive } from "../../lib/live.js";
import { useNotifications, report, reportable, answersAvailability, noticeInAddress, dropNoticeFromAddress, snapshot } from "../../lib/notifications.js";
import { signedIn } from "../../lib/api.js";
import { useNav } from "../../lib/features.js";
import { tenantWords } from "../../lib/words.js";
import { atSchool, careerDoor, chooseChild, doorTo, fixtureDoorTo, fixturesOf, forgetChild, hasLeft, homeDoorTo, jumpToSection, linkWords, noChildAtSchoolWords, peekFixtureDoor, pendingWords, recallChild, rememberChild, sectionId, stillMotion, takeHomeDoor, termsGated } from "../../lib/family.js";
import { dropJump, holdJump } from "../../lib/fixNote.js";
import { AGENDA_QUERY, byChild } from "../../lib/agenda.js";
import { useMedia } from "../../ui/useMedia.js";
import { WeekAgenda } from "../agenda/WeekAgenda.jsx";
import { agreedWords } from "../../lib/guardianLink.js";
import { Action, AvailabilityBlock, Back, Card, ChildChips, ChildSwitcher, Line, NoneOr, OpenRow, Page, RetryBtn, Title } from "./parts.jsx";
import { callName } from "../../lib/myWork.js";
import { pageName } from "../../lib/backStack.js";
import { openAgain, useBackCloses } from "../../lib/steps.js";
import { againWords, useOpenAgain } from "./openAgain.js";
import { readState } from "../../lib/readState.js";
import { InjuryLine, LastMatchCard, LiveCard, NextFixtureCard, NoticesCard, SeasonCard } from "./cards.jsx";
import { PersonalBests } from "./bests.jsx";
import { SeasonTrend } from "../seasontrend.jsx";
import { TopScores } from "../topscores.jsx";
import { ChildMatches, FixtureDetail, MatchFor, PastMatches } from "./matches.jsx";
import { ChildFileCard, ClosedChildCard } from "./childfile.jsx";
import { LiftDeclarationPanel, LiftsToday, liftGoing, useLiftDay } from "../lifts.jsx";
import { TodoCard, TodoCount, useTodoList } from "./todo.jsx";
import { leadOf } from "../../lib/homeLead.js";
import { owes } from "../../lib/todo.js";
import { AppointedCard, AppointedOnMatch } from "./scoring.jsx";
import { DsoCard } from "./dso.jsx";
import { byDay, followSubject, schoolNames, schoolOf, subjectLink, timeWords } from "../../lib/noticeList.js";
import { DayHeading, ReportButton, SchoolLine, SubjectLink, UnreadDot, UnreadWord } from "../noticeParts.jsx";
import { WaitingTerms } from "../terms.jsx";
import { TermsGate } from "./terms.jsx";
import { SigninAsk } from "./signinAsk.jsx";
import { EmailAsk } from "../emailHere.jsx";

// Each child's News (docs/design/NEWSFEED.md slice 3), after the first screen.
const ChildNews = lazyAgain(() => import("./news.jsx").then((m) => ({ default: m.ChildNews })));
const CareerPage = lazyAgain(() => import("../me/career.jsx").then((m) => ({ default: m.CareerPage })));

/**
 * A child whose terms are not agreed on her own link: what this device holds
 * of him is dropped as soon as her links say so (lib/family.js forgetChild).
 * Keyed on the ids, so it runs once per answer, not on every draw.
 * @param {any[]} kids
 */
function useForgetGated(kids) {
  const gated = (kids ?? []).filter(termsGated).map((c) => c.id).join(",");
  useEffect(() => { for (const id of gated ? gated.split(",") : []) forgetChild(id); }, [gated]);
}

/** The children this parent answers for, the one chosen, and the fixture list the cards share. */
function useChildren(role) {
  // Retry bumps this nonce: the same two reads again, same role, same params.
  const [nonce, setNonce] = useState(0);
  const { rows: all, loading, error } = useLive("my_children", role, nonce);
  // db/187 (ACCOUNT_LIFECYCLE §3.5): a child who has left his school is on Family's closed card, never on
  // the switcher, Home or Matches; with none at a school, they say so (`departed`).
  const kids = atSchool(all);
  const departed = loading || error ? null : noChildAtSchoolWords(all);
  const matchesRead = useLive("matches", role, nonce, null, { keep: true });
  const { rows: matches } = matchesRead;
  // A notice's "See the fixture" names the child it is about (lib/noticeList.js): his Matches is the one shown, for
  // this visit, without remembering him on the device.
  const [picked, setPicked] = useState(() => peekFixtureDoor()?.child ?? recallChild());
  const child = chooseChild(kids, matches, picked, Date.now());
  useForgetGated(all);
  // A child behind the terms is chosen for this visit only, never remembered on the device.
  const choose = (c) => { if (!termsGated(c)) rememberChild(c.id); setPicked(c.id); };
  // "No fixture is arranged" is said only of a fixtures read that answered.
  const matchesSaid = readState(matchesRead, { what: "the fixtures" });
  // matchesRead is the whole read: the To-do card takes { loading, error } from it, the next-fixture card the sentence.
  return { kids, all, departed, child, choose, loading, error, matches, matchesRead, matchesSaid, retry: () => setNonce((n) => n + 1) };
}

/**
 * Her own links that are not live (GA-I20 A2, D9, §4.3): one the office
 * established and has not verified, one it did not verify, one that ended.
 * Each is a sentence in words, never a colour; no child is named, because
 * the read names none on these rows. Drawn on the empty state and under her
 * children on Family. A read that failed is said, never drawn as nothing.
 */
function useLinkLines(enabled) {
  const read = useLive("my_links", "guardian");
  const lines = enabled && signedIn() && !read.loading && !read.error ? linkWords(read.rows, Date.now()) : [];
  return { lines, failed: enabled && signedIn() && !read.loading && !!read.error };
}

function LinkLines({ lines }) {
  return lines.map((l) => (
    <div key={l.id} data-testid="family-link" data-kind={l.kind} style={{ display: "grid", gap: "2px" }}>
      <Line>{l.words}</Line>
    </div>
  ));
}

/**
 * What a family screen says when there is no child to show — and why, honestly. `departed` is the
 * sentence for a parent whose children have all left their schools (db/187, §6); `after` what follows it
 * (his past matches, on Matches).
 */
function NoChild({ loading, error, testid, onRetry = null, onRaise = null, role = "guardian", onOpenScorer = null, departed = null, after = null }) {
  // Her own requests to be linked (GA-I20 A1, §3.3): said as pending, and
  // never as approved. Her own rows only (`mine`); no child is named, because
  // the player row is not hers to read until the office verifies the link.
  const asked = useLive("role_requests", "guardian");
  const pending = signedIn() && !loading && !error ? pendingWords(asked.rows, Date.now()) : [];
  // Her links that are not live (A2): pending without a request, not verified, ended.
  const links = useLinkLines(!loading && !error);
  const said = pending.length + links.lines.length > 0;
  return (
    <Page testid={testid}>
      <Card label="Family" testid="family-none">
        {!signedIn() ? <Line>Sign in to see your family. The demonstration holds no family's records.</Line>
          : loading ? <Line quiet>Reading your family…</Line>
          : error ? <><Line quiet>Couldn't load your family just now. That doesn't mean there is nobody.</Line>{onRetry && <RetryBtn onRetry={onRetry} testid="family-retry"/>}</>
          : <>
            {pending.map((p) => (
              <div key={p.id} data-testid="family-pending" style={{ display: "grid", gap: "2px" }}>
                <Line>{p.words}</Line>
                {p.note && <Line quiet>Your note to the office: {p.note}</Line>}
              </div>
            ))}
            <LinkLines lines={links.lines}/>
            {departed && <Line testid="family-departed">{departed}</Line>}
            {!said && !departed && <><Line>No child is linked to you yet.</Line><Line quiet>Ask the school office to add your child. They check each one first.</Line></>}
            {links.failed && <Line quiet testid="family-links-failed">Couldn't load your other links just now.</Line>}
          </>}
      </Card>
      {after}
      {/* Q15: a link still waiting for the office: the terms to read now, never to agree. */}
      {signedIn() && !loading && !error && (pending.length > 0 || links.lines.some((l) => l.kind === "pending")) && <WaitingTerms/>}
      {signedIn() && testid === "family-home" && <AppointedCard role={role} onOpenScorer={onOpenScorer}/>}
      {signedIn() && testid === "family-home" && <DsoCard onRaise={onRaise}/>}
    </Page>
  );
}

/** "Hilton College · 1XI" — the school line under his name. */
const schoolLine = (c) => [c.schoolName, c.team].filter(Boolean).join(" · ");

// ── P1 · Home — each child his own section ─────────────

/**
 * Her Home: one section per child, in her links' order, each about him alone
 * (DESIGN_DIRECTION §6: two children are two sections, never one merged list).
 * With two or more, a chip per child above them (Stitch wave 5, the XP-4
 * follow-up; STITCH_FULL_MAP Q2, Kameel 9 Dec 2026: "Chip jumps to his
 * section"): a tap brings his section into view and moves focus to it, and
 * the other child's section stays where it is. The chip's count is his
 * section's own To-do count, from the reads his section makes; nothing more
 * is read for the chips. Two children at two schools are two sections, each
 * under its own school line.
 */
export function FamilyHome({ role, onNav, onOpenScorer }) {
  const { kids, departed, child, choose, loading, error, matches, matchesRead, matchesSaid, retry } = useChildren(role);
  const nav = useNav(role);
  // A fixture or a match opened from one child's section: { kind, match, child }.
  const [open, setOpen] = useState(/** @type {{ kind: string, match: any, child: any } | null} */ (null));
  // The children she has just agreed the terms for, on this visit: his section
  // then opens under the record's own words ("Agreed · time · version").
  const [agreed, setAgreed] = useState(/** @type {string[]} */ ([]));
  // Each section's To-do count, as his own list read it: the chip's number.
  const [counts, setCounts] = useState(/** @type {Record<string, number | null>} */ ({}));
  const countFor = useCallback((/** @type {string} */ id, /** @type {number | null} */ n) => setCounts((c) => (c[id] === n ? c : { ...c, [id]: n })), []);
  // A section to bring into view once it is drawn: a door from Family, or the way back from his fixture.
  // Both arrive without motion: the reader did not ask for a scroll, so none is played.
  // A match he had open when he left is open again on the way back to it (lib/steps.js).
  useOpenAgain(matches, kids, (match, kid, kind) => setOpen({ kind, match, child: kid }));
  const [jumpTo, setJumpTo] = useState(() => { const id = takeHomeDoor(); return id ? { id, still: true } : null; });
  const raise = onNav ? () => onNav("safeguarding") : null;
  const many = kids.length > 1;
  useEffect(() => {
    if (!jumpTo || open) return;
    // Only where there is more than one section: with one child his section is the page's top.
    if (!many) { if (!loading) setJumpTo(null); return; }
    const el = document.getElementById(sectionId(jumpTo.id));
    const still = jumpTo.still || stillMotion();
    const there = jumpToSection(el, still);
    if (there) holdJump(el, still);
    if (there || !loading) setJumpTo(null);
  }, [jumpTo, open, many, loading]);
  useEffect(() => dropJump, []);
  // Judged on his link as read now, not as it was when the fixture opened: a link that has ended or gone
  // behind the terms since closes what was opened under it.
  const current = open ? kids.find((c) => c.id === open.child.id) : null;
  const shown = open && current && !termsGated(current) ? { ...open, child: current } : null;
  const back = () => { if (shown && many) setJumpTo({ id: shown.child.id, still: true }); setOpen(null); };
  useBackCloses(!!shown, back, { name: pageName("children"), again: shown && againWords(shown.kind, shown.match, shown.child) });
  if (!child) return <NoChild loading={loading} error={error} testid="family-home" onRetry={retry} onRaise={raise} role={role} onOpenScorer={onOpenScorer} departed={departed}/>;
  if (shown?.kind === "match") {
    return (
      <>
        <AppointedOnMatch role={role} match={shown.match} onOpenScorer={onOpenScorer}/>
        <MatchFor match={shown.match} child={shown.child} role={role} matches={matches} backLabel={pageName("children")} onBack={back}/>
      </>
    );
  }
  if (shown?.kind === "fixture") {
    return (
      <Page testid="family-home">
        <AppointedOnMatch role={role} match={shown.match} onOpenScorer={onOpenScorer}/>
        <FixtureDetail match={shown.match} child={shown.child} role={role} backLabel={pageName("children")} onBack={back}/>
      </Page>
    );
  }
  // The chip: his section into view and focus on it. He is remembered as the chosen child, so Matches opens on him.
  const jump = (c) => {
    choose(c);
    const el = document.getElementById(sectionId(c.id)), still = stillMotion();
    jumpToSection(el, still);
    holdJump(el, still);
  };
  return (
    <Page testid="family-home">
      <ChildChips kids={kids} counts={counts} onJump={jump}/>
      {/* db/252: somebody signed in as her child, and only she can say whether it is him. */}
      <SigninAsk kids={kids}/>
      {/* Q2: her own appointment to score, if she has one: hers, not a child's, so above the sections. */}
      <AppointedCard role={role} onOpenScorer={onOpenScorer}/>
      {/* Hers too: her address confirmed, so a notice reaches her by email. Asked once (db/214). */}
      <EmailAsk/>
      {kids.map((c, i) => (termsGated(c)
        // The terms not agreed on her own link: his section is the card alone.
        ? (
          <section key={c.id} id={sectionId(c.id)} tabIndex={-1} aria-label={c.knownAs || c.name} data-testid="family-home-gated" data-child={c.id}
            style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", scrollMarginTop: T.space.md, ...apart(i) }}>
            <TermsGate child={c} w={tenantWords({ kind: c.schoolKind, relationship: c.relationship })}
              onAgreed={() => { setAgreed((a) => [...a, c.id]); retry(); }}/>
          </section>
        )
        : <FamilyHomeBody key={c.id} role={role} onNav={onNav} child={c} matches={matches} matchesRead={matchesRead} matchesSaid={matchesSaid}
            retry={retry} nav={nav} setOpen={(o) => setOpen({ ...o, child: c })} onCount={countFor} justAgreed={agreed.includes(c.id)} style={apart(i)}
            kids={kids.filter((k) => !termsGated(k))}/>
      ))}
      {/* Q7: the DSO card, last on her Home, outside every section: it is the school's, not a child's. */}
      <DsoCard onRaise={raise}/>
    </Page>
  );
}

/** Each child's section after the first starts under a hairline, so two sections never read as one list (§6). */
const apart = (/** @type {number} */ i) => (i > 0 ? { borderTop: `1px solid ${T.line.normal}`, paddingTop: T.space.xl, marginTop: T.space.sm } : null);

/**
 * One child's section of her Home: its own component, so the day's reads (a hook) are made for him alone.
 * One lead, chosen by his match day (redesign slice 8; lib/homeLead.js), then what is asked of her, then the quiet rest.
 * Every card is handed him and narrows what it reads to him, so nothing in his section names the other child.
 */
function FamilyHomeBody({ onNav, role, child, matches, matchesRead, matchesSaid, retry, nav, setOpen, onCount, justAgreed = false, style = null, kids }) {
  const now = Date.now();
  // The day's lift cards, read once and shared by the list (R7) and the day cards (GA-I20 A1, D8).
  const { day, reload: reloadDay } = useLiftDay(child, matches, now);
  // GA-I20 A0: what is owed for him, read once; the lead asks it whether the next fixture's answer is owed.
  const todo = useTodoList({ child, matches, matchesRead, now, day });
  // The chip's number is this list's own count, said once it has read: never a second read, never a sum.
  const counted = todo.t.reading ? null : todo.t.open;
  useEffect(() => { onCount?.(child.id, counted); }, [child.id, counted, onCount]);
  const next = fixturesOf(matches, child, now).upcoming[0] ?? null;
  // Slice 9: an answer given in the lead keeps the lead where it is for this visit (the row does not move), while the
  // list reads again so its count is true.
  const [answeredHere, setAnsweredHere] = useState(/** @type {string | null} */ (null));
  const owed = owes(todo.t, next?.id) || (next != null && answeredHere === next.id);
  // §1.9, §2.6: his match live leads his section; then the fixture, or a result today. A parent's Home has no captain.
  const lead = leadOf({ matches, child, now, owed });
  const onAnswered = () => { setAnsweredHere(next?.id ?? null); todo.retry(); };
  const toMatch = (m) => setOpen({ kind: "match", match: m });
  const toFixture = (m) => setOpen({ kind: "fixture", match: m });
  // His next fixture's trip, as the card's own line read it: the News under it says when the bus goes, and asks nothing.
  const [trip, setTrip] = useState(/** @type {any} */ (null));
  const nextCard = (weight) => (
    <NextFixtureCard child={child} matches={matches} role={role} now={now} onTrip={setTrip} said={matchesSaid} onRetry={retry} weight={weight} onAnswered={onAnswered}
      onOpen={toFixture} onMatches={nav.includes("fixtures") ? () => onNav?.("fixtures") : null}/>
  );
  const lastCard = (weight) => <LastMatchCard child={child} matches={matches} now={now} onOpen={toMatch} weight={weight}/>;
  // A door from the list into his card on Family: Consents, or Who to ring.
  const toFamily = (panel) => { doorTo(child.id, panel); onNav?.("family"); };
  const name = child.knownAs || child.name;
  const going = liftGoing(day, child.id);
  const lifts = <LiftsToday child={child} matches={matches} day={day ?? undefined} onReload={reloadDay}/>;
  return (
    // His section: the chip's target, so it takes focus (tabIndex -1) and is named by his name.
    <section id={sectionId(child.id)} tabIndex={-1} aria-label={name} data-testid="family-home-body" data-child={child.id}
      style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.md, scrollMarginTop: T.space.md, ...style }}>
      <header style={{ display: "grid", gap: "2px" }}>
        <Title testid="family-child">{name}</Title>
        <Line quiet testid="family-child-school">{schoolLine(child)}</Line>
        {/* Question 6 (a): his open injury, one quiet line, opening his Health on Family. */}
        <InjuryLine child={child} role={role} onOpen={onNav ? () => toFamily("health") : null}/>
      </header>
      {/* Just agreed, on this visit: the record's words, from her link as read again. */}
      {justAgreed && child.consent === "granted" && (
        <p role="status" data-testid="family-terms-agreed" style={{ ...T.role.body, margin: 0, fontWeight: 600, color: T.content.primary }}>
          {agreedWords(child.consentAt, child.consentVersion)}
        </p>
      )}
      {/* A lift still going comes before everything: two taps on the way, one hand on the car door (2 Jan 2027). */}
      {going && lifts}
      {/* The lead: exactly one block (§2.6). */}
      {lead.kind === "live" && <LiveCard child={child} matches={matches} now={now} onFollow={toMatch}/>}
      {lead.kind === "result" && lastCard("lead")}
      {(lead.kind === "next" || lead.kind === "none") && nextCard("lead")}
      {lead.kind !== "next" && lead.kind !== "none" && (next || lead.kind !== "live") && nextCard("standard")}
      {/* GA-I20 A0: what is owed for him, under the next fixture: his fixtures'
          answers, narrowed to him, and the one door of each row. The fixture's
          own answer is in its card above, and is not asked twice (§2.6). */}
      <TodoCard todo={todo} matches={matches} lead={next?.id ?? null}
        onOpen={toFixture} onDayRetry={reloadDay} onDoor={onNav ? toFamily : undefined}/>
      {/* SCRBRD-124 phase 2 (db/76): his lifts on the day — the driver's
          number and car, the marks, "confirm collected"; her own card when
          she drives. */}
      {!going && lifts}
      {/* The quiet rest: what there is to read. */}
      {lead.kind !== "result" && lastCard("quiet")}
      <SeasonCard child={child} role={role}/>
      {/* Everything he has done with a bat and a ball, on one page (Kameel, 30 Dec 2026). */}
      {onNav && child.verification === "verified" && (
        <OpenRow testid="family-home-career" onClick={() => toFamily("career")}><span style={{ fontWeight: 600 }}>{callName(child.name, child.knownAs)}&apos;s career</span>
          <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>Every season, every innings, every wicket</span></OpenRow>)}
      {/* GA-I23 slice 2 (B2, Q8): her child's season, innings by innings,
          one child at a time, read for him alone (innings_by_season's
          family arm: a verified, live link). */}
      {/* Quiet when he has no innings at all, as his Bests are below. */}
      {signedIn() && (
        <SeasonTrend role={role} playerId={child.id} who={name} bare quietWhenNone
          frame={(panel) => <Card label="Innings by innings" testid="family-trend" weight="quiet">{panel}</Card>}/>
      )}
      <TopScores role={role} playerId={child.id} testid="family-top-scores"
        frame={(title, body) => <Card label={title} testid="family-top-scores-card" weight="quiet">{body}</Card>}/>
      {/* RECOGNITION R5 (D23): her child's own bests; no board, nobody else's child. */}
      <PersonalBests role={role} playerId={child.id} who={`${name}'s`} testid="family-bests" quietWhenNone weight="quiet"/>
      <NoticesCard child={child} role={role} onOpen={nav.includes("notices") ? () => onNav?.("notices") : null}/>
      {signedIn() && onNav && (
        <Suspense fallback={null}>
          <ChildNews role={role} onNav={onNav} child={child} kids={kids} matches={matches} matchesRead={matchesRead} trip={trip} lifts={todo.lifts}
            onOpen={(kind, match) => setOpen({ kind, match })} onRetry={retry}/>
        </Suspense>
      )}
    </section>
  );
}

// ── P2 · Matches — his fixtures ────────────────────────

/**
 * Her week on a phone (redesign slice 24a): each child under his own heading, never merged (lib/agenda.js byChild:
 * a child behind the terms or who has left is not in it). Its own component, so the training read is asked only
 * where the week is drawn. Nothing to draw, nothing drawn.
 */
function FamilyWeek({ role, kids, matches, onOpenMatch }) {
  const { rows: training } = useLive("training", role);
  const groups = byChild(kids, matches, training).map((g) => ({ key: g.child.id, name: g.name, matches: g.matches, training: g.training }));
  if (!groups.length) return null;
  return <WeekAgenda groups={groups} testid="family-agenda" title="This week" onOpenMatch={onOpenMatch}/>;
}

export function FamilyMatches({ role }) {
  const { kids, all, departed, child, choose, loading, error, retry, matches } = useChildren(role);
  // Redesign slice 24a: on a phone her week comes first, each child under his own heading, never merged
  // (lib/agenda.js byChild: a child behind the terms or who has left is not in it). A match opens as his row would.
  // The training read is asked only on a phone, where the week is drawn (FamilyWeek).
  const phone = useMedia(AGENDA_QUERY);
  const [opened, setOpened] = useState(0);
  const agenda = phone ? (
    <FamilyWeek role={role} kids={kids} matches={matches}
      onOpenMatch={(m, key) => {
        const c = kids.find((k) => k.id === key);
        if (!c) return;
        fixtureDoorTo(m.id, c.id);
        choose(c);
        setOpened((n) => n + 1);
      }}/>
  ) : null;
  // db/187 (§6): with no child at a school, Matches lists the past matches of each who has left, his own sheets.
  if (!child) return <NoChild loading={loading} error={error} onRetry={retry} testid="family-matches" departed={departed}
    after={departed ? all.filter((c) => hasLeft(c) && !termsGated(c)).map((c) => (
      <PastMatches key={c.id} child={c} role={role} heading={`${c.knownAs || c.name}'s matches`} testid={`family-past-${c.id}`}/>
    )) : null}/>;
  // His fixtures open with his section, once the terms are agreed on her own link.
  if (termsGated(child)) {
    return (
      <Page testid="family-matches">
        {/* The agreed sibling's week stays: only this child's section waits for the terms. */}
        {agenda}
        <ChildSwitcher kids={kids} chosen={child} onChoose={choose}/>
        <TermsGate key={child.id} child={child} w={tenantWords({ kind: child.schoolKind, relationship: child.relationship })} onAgreed={retry}/>
      </Page>
    );
  }
  return (
    <Page testid="family-matches">
      <ChildMatches key={`${child.id}:${opened}`} child={child} role={role}
        head={<>{agenda}<ChildSwitcher kids={kids} chosen={child} onChoose={choose}/></>}/>
    </Page>
  );
}

// ── P5 · Notices ───────────────────────────────────────

/**
 * One list of notices, newest first, in day groups by Johannesburg's day
 * ("Today", "Yesterday", "Mon 23 Nov"; redesign slice 17, Flow C), an unread
 * one with its dot, each saying which child it is about when it names one,
 * and which school it is from when her notices come from two. Opened, a
 * notice links to its subject in her app, "See the fixture" or "See his
 * health history" (lib/noticeList.js). What arrives is what RLS delivered
 * (§2.1 P5): nothing is filtered here, because for a parent nothing needs to
 * be — a medical notice about another child cannot reach her, and since
 * db/123 (REACH R-E) a side's notice with no child ("team sheet published",
 * "training moved") reaches only the parents of boys on that side. Do not add
 * a side filter here: the server also gives a boy playing up, and his
 * parents, the plan's notice of the side he plays for (db/101), which a
 * filter on the child's own team would hide. Each child's Home card narrows
 * to that child's side for its own list (lib/family.js noticesFor()).
 *
 * ONE STREAM (NOTIFICATIONS.md D10, S2): a post the side or the school sends
 * is a notice of its own now, written by the post's trigger (db/91), so this
 * list reads the notices alone; the newsfeed is News's. A post's notice has
 * read state like any other, and carries "Report" (D11): one tap sends it to
 * the school's safeguarding officer.
 *
 * The notices come from the one store every badge reads (lib/notifications.js,
 * NOTIFICATIONS.md D17): read state is the server's, on every device. Opening
 * a notice marks it read; a notice behind more than news.read lists its title
 * and is read on open. "Mark all read" marks every notice.
 *
 * AN AVAILABILITY NOTICE IS ANSWERED HERE (db/201; PARENT_UNANSWERED Q5, Q6).
 * The reminder ("Availability: please answer") and "answered for your child"
 * open with the child's answer keys under them: the same block as his fixture
 * (AvailabilityBlock), so one tap is her answer, as her, through the ordinary
 * route, and the line under the keys says who said what. The push only
 * pointed here (D14); nothing is answered from a lock screen.
 *
 * A PUSH OPENS ITS NOTICE (D16). The app arrives on /app?notice=<id>: once the
 * list has read, that notice is opened and brought into view, and the id
 * leaves the address. A notice no longer in her list (taken back, expired, or
 * never hers) is said in one sentence.
 */
export function FamilyNotices({ role, onNav = null }) {
  const [nonce, setNonce] = useState(0);
  const { list: notesRead, rows: notes, unread: counted, opened, open, markAll } = useNotifications(role, nonce, { fresh: true });
  const { rows: kids } = useLive("my_children", role);
  const nav = useNav(role);
  const [openKey, setOpenKey] = useState(/** @type {string | null} */ (null));
  const [got, setGot] = useState(/** @type {Record<string, any>} */ ({}));
  const [reported, setReported] = useState(/** @type {Record<string, { done: boolean, words: string }>} */ ({}));
  const [reporting, setReporting] = useState(/** @type {string | null} */ (null));
  // D16: the notice a push opened the app on, until it is open (or said to be gone).
  const [pushed, setPushed] = useState(() => noticeInAddress());
  const [pushedGone, setPushedGone] = useState(false);
  // Flow C (3): with two schools, each notice names its own; with one, none does. Never a sum across them (D7).
  const schoolFor = schoolOf(notes, schoolNames(kids));
  const items = notes.map((n) => ({ key: `n-${n.id}`, id: n.id, at: n.time, title: n.title, body: n.body, unread: !n.read, tiered: n.tiered,
    about: kids.find((k) => k.id === n.subjectPerson) ?? null, reportable: reportable(n), school: schoolFor(n), n }))
    .sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")));
  const days = byDay(items, Date.now(), (i) => i.at);
  // "Nothing unread" is a count; it is said of notices the server counted.
  const answered = ["ok", "empty"].includes(readState(notesRead, { what: "the notices" }).state) && counted != null;
  const toggle = async (/** @type {any} */ i) => {
    if (openKey === i.key) { setOpenKey(null); return; }
    setOpenKey(i.key);
    if ((opened[i.id] && !opened[i.id].failed) || (!i.unread && !i.tiered)) return;
    const r = await open(i.id);
    setGot((m) => ({ ...m, [i.id]: r }));
  };
  useEffect(() => {
    // The list being read again is not yet the list: a notice that has just arrived is not "gone" from an old one.
    if (!pushed || snapshot().list.loading) return;
    const i = items.find((x) => x.id === pushed);
    if (i) {
      setPushed(null); dropNoticeFromAddress();
      if (openKey !== i.key) void toggle(i);
      requestAnimationFrame(() => document.querySelector(`[data-notice-id="${i.id}"]`)?.scrollIntoView?.({ block: "nearest" }));
    } else if (answered) {
      setPushed(null); dropNoticeFromAddress(); setPushedGone(true);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pushed, items.length, answered, notesRead.loading]);
  const sendReport = async (/** @type {string} */ id) => {
    setReporting(id);
    const r = await report(id);
    setReporting(null);
    setReported((m) => ({ ...m, [id]: r }));
  };
  return (
    <Page testid="family-notices">
      <Title>Notices</Title>
      {answered && <Line quiet>{counted ? `${counted} unread` : "Nothing unread"}</Line>}
      {pushedGone && <p role="status" data-testid="notice-pushed-gone" style={{ ...T.role.body, color: T.content.secondary, margin: 0 }}>
        That notice is no longer here: it was answered, taken back or its fixture has started.</p>}
      {answered && counted > 0 && <div><Action onClick={() => { void markAll(); }} testid="family-notices-mark-all">Mark all read</Action></div>}
      {!items.length && <Card label="Notices"><NoneOr read={notesRead} what="notices" none="No notices yet. The school and coaches post them here." onRetry={() => setNonce((n) => n + 1)} testid="notices-none"/></Card>}
      {/* Day groups (Flow C): Today, Yesterday, then the weekday and the date, by Johannesburg's day. */}
      {days.map((g) => (
        <section key={g.day ?? "undated"} data-testid="notice-day" data-day={g.day ?? undefined} style={{ display: "grid", gap: T.space.sm }}>
          <DayHeading words={g.words} as="h2"/>
          {g.rows.map((i) => {
            const isOpen = openKey === i.key;
            const o = got[i.id] ?? opened[i.id];
            const body = i.body ?? (o && !o.gone && !o.withdrawn && !o.failed ? o.body : null);
            const sentence = o && (o.gone || o.withdrawn || o.failed) ? o.sentence : null;
            // Flow C (2): opened, the notice links to its subject in her app ("See the fixture", "See his health
            // history"), once its open answered with the notice itself; never on a withdrawn one.
            const settled = o ? !(o.gone || o.withdrawn || o.failed) : (!i.unread && !i.tiered);
            const link = onNav && isOpen && settled ? subjectLink(i.n, { persona: "family", nav, kids }) : null;
            // db/201: the reminder and "answered for your child" open on his answer keys, once opened and only for her own child.
            const ask = isOpen && settled && i.about ? answersAvailability(i.n) : null;
            return (
              <article key={i.key} data-testid="notice" data-notice-id={i.id} data-unread={i.unread ? "true" : undefined}
                style={{ background: T.surface.raised, border: `1px solid ${i.unread ? T.line.strong : T.line.normal}`,
                  borderRadius: T.radius.lg, padding: `${T.space.md} ${T.space.lg}`, display: "grid", gap: T.space.xs, justifyItems: "start" }}>
                <div style={{ display: "flex", gap: T.space.sm, flexWrap: "wrap", alignItems: "center" }}>
                  {i.unread && <UnreadDot/>}
                  <span data-testid="notice-time" style={{ ...T.role.label, color: T.content.secondary, fontVariantNumeric: "tabular-nums" }}>{timeWords(i.at)}</span>
                  {i.about && <span data-testid="notice-about" style={{ ...T.role.label, color: T.content.secondary }}>About {i.about.knownAs || i.about.name}</span>}
                </div>
                <SchoolLine name={i.school}/>
                {/* The title is the control: opening the notice reads it and marks it read. */}
                <button type="button" onClick={() => { void toggle(i); }} aria-expanded={isOpen} data-testid="notice-open"
                  style={{ ...T.role.body, fontWeight: i.unread ? 700 : 600, color: T.content.primary, margin: 0, padding: 0, minHeight: "44px",
                    background: "none", border: "none", textAlign: "left", cursor: "pointer", justifySelf: "stretch" }}>
                  {i.title}{i.unread && <UnreadWord/>}
                </button>
                {body && (isOpen || !i.tiered) && <p data-testid="notice-body" style={{ ...T.role.body, color: T.content.secondary, margin: 0 }}>{body}</p>}
                {!body && i.tiered && !isOpen && <p style={{ ...T.role.body, color: T.content.secondary, margin: 0 }}>Open to read.</p>}
                {isOpen && sentence && <p data-testid="notice-sentence" style={{ ...T.role.body, color: T.content.secondary, margin: 0 }}>{sentence}</p>}
                {ask && (
                  <div data-testid="notice-answer" data-mode={ask.mode} style={{ justifySelf: "stretch", display: "grid", gap: T.space.xs }}>
                    {ask.mode === "change" && <p data-testid="notice-change-it" style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, margin: 0 }}>Change it: tap another answer.</p>}
                    <AvailabilityBlock match={{ id: ask.matchId, date: null }} child={i.about} role={role}/>
                  </div>
                )}
                {link && <SubjectLink link={link} onFollow={() => followSubject(link, onNav)}/>}
                {/* Flow C (4): Report stays one tap (D11), a quiet text button at the notice's foot. */}
                {i.reportable && !reported[i.id]?.done && (
                  <ReportButton title={i.title} busy={reporting === i.id} onReport={() => { void sendReport(i.id); }}/>
                )}
                {reported[i.id] && <p role="status" data-testid="notice-reported" style={{ ...T.role.body, color: T.content.secondary, margin: 0 }}>{reported[i.id].words}</p>}
              </article>
            );
          })}
        </section>
      ))}
    </Page>
  );
}

// ── P6 · Family — the file ─────────────────────────────

/**
 * Every child as a section: Family is the one screen about all of them
 * (§3.1). Each child's card is its own component (childfile.jsx), so a later
 * card — lifts, consents, the account — is added beside it, not into it.
 *
 * Her lift club (slice 24d; Kameel: "Move them later: the lift club to
 * Family"): the panel Settings → Me drew, moved whole, under its own test — a
 * school where she arranges lifts and the module is live — with its routes,
 * its words and its test ids. Settings keeps a row where it was.
 */
export function FamilyFile({ role, onNav }) {
  // Agreeing the terms (N6) reads her links again, so the card says the record's words.
  const [nonce, setNonce] = useState(0);
  const { rows: kids, loading, error } = useLive("my_children", role, nonce);
  // The fixtures, for each child's count (GA-I20 A1): the same read the Home makes.
  const matchesRead = useLive("matches", role);
  const links = useLinkLines(kids.length > 0);
  useForgetGated(kids);
  // One child's career, whole, in this page's place: the same page he has (views/me/career.jsx), by her own reads of him.
  const [career, setCareer] = useState(() => careerDoor() ?? /^career (.+)$/.exec(openAgain() ?? "")?.[1] ?? null);
  const { rows: players } = useLive("players", role);
  const his = career ? kids.find((k) => k.id === career && !termsGated(k) && !hasLeft(k)) : null;
  useBackCloses(!!his, () => setCareer(null), { name: pageName("family"), again: his && `career ${his.id}` });
  if (his) {
    const row = players.find((p) => p.id === his.id), open = (/** @type {string} */ id) => { fixtureDoorTo(id, his.id); onNav?.("fixtures"); };
    return (
      <Page key={his.id} testid="family-career">
        <Back testid="family-career-back" onClick={() => setCareer(null)}>{pageName("family")}</Back>
        <Suspense fallback={<Line quiet>Opening his career…</Line>}>
          <CareerPage role={role} boy={{ ...(row ?? {}), id: his.id, name: his.name, team: his.team, school: his.school, schoolName: his.schoolName }}
            onOpenMatch={onNav ? open : null} now={<LiveCard child={his} matches={matchesRead.rows} now={Date.now()} onFollow={(m) => open(m.id)}/>}/>
        </Suspense>
      </Page>
    );
  }
  // With no child to draw, her lift club still is, as it was on Settings (a declaration withdrawn when her son left, db/187).
  if (!kids.length) return <NoChild loading={loading} error={error} onRetry={() => setNonce((n) => n + 1)} testid="family-file"
    after={signedIn() && !loading ? <LiftDeclarationPanel/> : null}/>;
  const now = Date.now();
  // His count opens his Home at his section (Q2): the child is chosen as the chip chooses him.
  const openHome = (c) => { rememberChild(c.id); homeDoorTo(c.id); onNav?.("children"); };
  return (
    <Page testid="family-file">
      <Title>Family</Title>
      <SigninAsk kids={kids}/>
      {kids.map((c) => (termsGated(c)
        // The terms not agreed on her own link: the same card as on Home, in his place.
        ? <TermsGate key={c.id} child={c} w={tenantWords({ kind: c.schoolKind, relationship: c.relationship })} onAgreed={() => setNonce((n) => n + 1)}/>
        // db/187 (§6): a child who has left his school: the closed card.
        : hasLeft(c)
        ? <ClosedChildCard key={c.id} child={c} role={role} kids={kids} w={tenantWords({ kind: c.schoolKind, relationship: c.relationship })}
            onAgreed={() => setNonce((n) => n + 1)}/>
        : <ChildFileCard key={c.id} child={c} role={role} w={tenantWords({ kind: c.schoolKind, relationship: c.relationship })}
            todo={<TodoCount child={c} matches={matchesRead.rows} matchesRead={matchesRead} now={now} onOpen={() => openHome(c)}/>}
            onAgreed={() => setNonce((n) => n + 1)} onCareer={() => setCareer(c.id)}/>
      ))}
      {/* Her other links, not live (GA-I20 A2): an ended or unverified link beside a live one is still said. */}
      {(links.lines.length > 0 || links.failed) && (
        <Card label="Other links" testid="family-other-links">
          <LinkLines lines={links.lines}/>
          {links.failed && <Line quiet testid="family-links-failed">Couldn't load your other links just now.</Line>}
        </Card>
      )}
      {/* Slice 24d: her lift club, from Settings → Me — one per school where it is live. */}
      <LiftDeclarationPanel/>
    </Page>
  );
}
