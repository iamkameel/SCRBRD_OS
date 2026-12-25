/**
 * What the pad's "⋯" menu holds, as one pure function of the innings state
 * (redesign slice 22, DESIGN_DIRECTION_SLICES §7), so a test can list it.
 *
 * Same items, same labels, same hints and the same test ids as before; only
 * the groups and their order changed, ordered by what happened:
 *
 *   On the field  what the umpires or the players just did
 *   The innings   a stoppage, a break, the overs or the target, a declaration
 *   This match    the captains (a fixture), the weather and the file (a practice)
 *   This phone    how I score, Say each ball, and Display and feel
 *
 * Each item's `id` is its data-testid. The menu records nothing: the pad maps
 * each id to the handler it already had (engine.jsx), so moving an item here
 * never changes what it does or what it writes.
 *
 * `s` is plain data, read off the pad:
 *   inn            the innings now (null before the first ball is set up)
 *   superOver      this innings is a super over
 *   stopped        play is stopped (rain, bad light)
 *   practice       a practice match; `pilot` a Pilot Match
 *   fixture        a live fixture on the pen's pad (not the check book)
 *   bookFlagged    differences waived for the umpires are waiting
 *   keeper         the keeper's name, or null
 *   offStrike      the not-out batter who is off strike, by name; null unless both ends are filled
 *   overCall, oneMoreBall  the umpire may call the over now, or have one more ball in the last (Law 17.5)
 *   suspensions    how many suspensions this match has
 *   demo           the demo (/app/demo): nothing that is kept on the phone or filed
 *   say            the talking pad (SCRBRD-043): `on`, and `voice`, whether this
 *                  phone has an English voice of its own. Not in the demo
 *   basic, pro     the two ways of scoring, on or off; basicHint its words
 */
export const PAD_MENU_GROUPS = ["On the field", "The innings", "This match", "This phone"];

export function padMenuGroups(s) {
  const inn = s.inn ?? null;
  const open = !!inn && !inn.complete;
  const field = [
    // The pad's striker is the wrong boy, or the runs were not all run (Law
    // 18.3.1, Q7 of the Laws audit): the runs are keyed, then the ends changed.
    open && s.offStrike && { id: "pad-changed-ends", label: "Batters changed ends",
      hint: `Puts ${s.offStrike} on strike. Also after one short.` },
    { id: "pad-retire-hurt", label: "Batter retired hurt", hint: "Not out, and not a wicket. He may come back later. Then choose who comes in." },
    inn && { id: "pad-keeper", label: "Change keeper",
      hint: s.keeper ? `${s.keeper} is keeping. The gloves can change hands at any time.` : "Who is keeping wicket? A stumping is his alone." },
    // The Laws audit, F7 (Kameel, 28 Oct 2026): a four or a six is a boundary.
    // Four all run, or runs with overthrows, are the runs and no boundary.
    { id: "pad-not-boundary", label: "Runs, not a boundary", hint: "All run, or with overthrows: 4 to 7." },
    { id: "pad-penalty", label: "Penalty runs", hint: "Five runs the umpires award to either side" },
    { id: "pad-short-run", label: "Short run", hint: "The umpire gave five to the fielding side. The ball counts, with no runs." },
    { id: "pad-suspend", label: "Umpire suspended the bowler", hint: "He may not bowl again. Another bowler finishes the over." },
    s.suspensions > 0 && !s.demo && { id: "pad-suspend-report", label: "Umpires' report", hint: "The suspension, for the school's discipline record" },
  ];
  const innings = [
    // Law 17.5: the over as the umpire counted it stands. First here,
    // so that On the field stays whole on a small phone.
    s.overCall && { id: "pad-umpire-over", label: "The umpire called over", hint: "Fewer than six balls. It counts as a whole over." },
    s.oneMoreBall && { id: "pad-one-more", label: "One more ball in this over", hint: "The umpire is still counting. The same bowler bowls it." },
    // SCRBRD-130 R1: rain stops play; the pad waits for Resume.
    open && !s.stopped && !s.superOver && { id: "pad-play-stopped", label: "Play stopped", hint: "Rain, bad light or a wet ground. No ball until play resumes." },
    s.stopped && { id: "pad-play-resume", label: "Resume play", hint: "With the umpires' overs, and in the chase their target." },
    // SECOND_SCORER (the marker 11 Dec): Drinks marks the break in the book.
    // Not in a Pilot Match, whose closed list of events has no drinks.
    open && !inn.sealed && !s.stopped && !s.superOver && !s.pilot && { id: "pad-drinks", label: "Drinks",
      hint: s.bookFlagged ? "Marks the drinks break. The differences left for the umpires come up, to settle with them. Scoring carries on."
        : "Marks the drinks break in the book. Scoring carries on after it." },
    // SCRBRD-114 phase 3b: a super over is not shortened. It stays, with its reason.
    { id: "revise-innings", label: "Revise overs or target",
      hint: s.superOver ? "A super over is not shortened. If it cannot be finished, it is left incomplete." : "Rain, or the umpires' decision",
      disabled: !!s.superOver },
    // Law 13.4: a side that isn't eleven.
    inn && !inn.sealed && !s.superOver && { id: "pad-side", label: "Not eleven batting?", hint: `${inn.sideSize ?? 11} are batting. Say how many, and who is absent.` },
    open && !s.superOver && inn.freeHits === false && { id: "pad-declare", label: "Declare the innings",
      hint: `The captain closes the innings at ${inn.runs} for ${inn.wickets}.` },
  ];
  const match = [
    // SEASON_ROLLOVER D4 (db/194): who captains each side today. A real
    // fixture only, and the pen's pad, not the check book's.
    s.fixture && { id: "pad-captains", label: "Captains today", hint: "Who captains each side in this match. It shows on the team sheet as (c)." },
    s.practice && { id: "pad-practice-weather", label: "Weather", hint: "Your own look at the sky, with the over and ball it changed at" },
    s.practice && { id: "pad-practice-save", label: "Save the scorecard", hint: "A file with the names in it. You choose where it goes." },
  ];
  const phone = [
    { id: "pad-basic-scoring", label: "Basic Scoring", checked: !!s.basic, hint: s.basicHint },
    { id: "pad-pro-mode", label: "Pro mode — full capture", checked: !!s.pro, hint: "Approach, shot and the exact point, with the scorecards beside the pad." },
    !s.demo && { id: "pad-say", label: "Say each ball", checked: !!s.say?.on, disabled: !s.say?.voice,
      hint: s.say?.voice ? "Hear each ball and the score as it goes in the book. Never a name. Kept on this phone."
        : "This phone has no English voice of its own, so it cannot say the balls." },
    !s.demo && { id: "pad-display", label: "Display and feel", hint: "Appearance, colours and the buzz on every ball. Kept on this phone." },
  ];
  return [["On the field", field], ["The innings", innings], ["This match", match], ["This phone", phone]]
    .map(([title, items]) => ({ title, items: items.filter(Boolean) }))
    .filter((g) => g.items.length > 0);
}
