import { KIND, battingFirst, firstInningsSides, inningsStart, openingToTakeBack, standing } from "@scrbrd/scoring";

/**
 * An innings' opening taken back where the scorer stands (Kameel, 25 Dec 2026):
 * the toss confirmed wrong, or the next innings started too soon. The rule is
 * undo.mjs openingToTakeBack(): only while nothing but the choosing stands.
 */

/** The pad's own note of who bats next (opening.js), never sent: no opening. @param {any} e */
const isNote = (e) => e?.kind === KIND.INNINGS_START && e.id == null;

/**
 * How many undos take innings `at` back, or 0. A later innings with anything
 * in it holds it; the pad's own note of who bats next is neither counted nor taken.
 * @param {any[][]} events @param {number} at
 */
export function openingSteps(events, at) {
  for (let j = at + 1; j < events.length; j++) if (standing(events[j] ?? []).some(({ ev }) => !isNote(ev))) return 0;
  const log = at > 0 ? (events[at] ?? []).filter((e) => !isNote(e)) : events[at] ?? [];
  // One with no id (a match started on this phone before they had them) cannot be undone.
  return standing(log).every(({ ev }) => ev.id != null) ? openingToTakeBack(log) : 0;
}

/** A match set up on this phone whose toss was taken back and is not answered yet: its first innings has no opening. @param {any[][]} events */
export const tossToAsk = (events) => (events ?? []).every((log) => standing(log ?? []).every(({ ev }) => isNote(ev)));

/** What its key names. @param {number} at @param {{superOver?: boolean}} [o] */
export const openingName = (at, { superOver = false } = {}) =>
  superOver ? "starting the super over" : at === 0 ? "the toss" : `starting the ${["", "2nd", "3rd", "4th"][at] ?? "next"} innings`;

/** The toss again, on the log as it stands: the undos it goes out behind, and the answers it is given in place of. */
export function answeredAgain(toss, log0, replaces) {
  const undos = standing(log0 ?? []).length ? [] : (log0 ?? []).filter((e) => e.kind === KIND.VOID && e.id != null);
  const after = undos[undos.length - 1]?.id;
  return { wonBy: toss.wonBy, decision: toss.decision, ...(after ? { after } : {}), ...(replaces?.length ? { replaces } : {}) };
}

/**
 * The first innings opened again from the opening taken back: its sides,
 * squads and lists, the other way round where the other side now bats.
 * @param {any} was   the innings_start taken back
 * @param {any} o  `fixture`, the pad's; `batsFirst`, the new answer's; `homeIn`, whether the home end batted in `was`
 */
export function openingAgain(was, { fixture, batsFirst, homeIn, side }) {
  const same = homeIn === (batsFirst === "home");
  return inningsStart({
    ...firstInningsSides({ batsFirst, fixture, homeSquad: homeIn ? was.squad : was.bowlingSquad, awaySquad: homeIn ? was.bowlingSquad : was.squad }),
    ...(same && was.twelfthMan != null ? { twelfthMan: was.twelfthMan } : {}),
    side, overs: was.overs ?? fixture.overs ?? 20, captureProfile: was.captureProfile ?? undefined,
  });
}

/** A match set up on this phone: its two opening notes, the other way round where the other side now bats. */
export function swapOpenings(first, note) {
  const { id: _a, clientTs: _b, seq: _c, ...f } = first, { id: _d, clientTs: _e, seq: _g, ...n } = note;
  return [{ ...n, innings: 0 }, { ...f, innings: 1 }];
}

/** The other innings of a note: the same two sides, the other one batting. */
export const mirrorOf = (note) => inningsStart({
  battingTeam: note.bowlingTeam, bowlingTeam: note.battingTeam, teamKey: note.bowlingTeamKey, bowlingTeamKey: note.teamKey,
  squad: note.bowlingSquad, bowlingSquad: note.squad, side: note.side, overs: note.overs, captureProfile: note.captureProfile,
});

/** The answer a match set up on this phone was started with. @param {any} record */
export const practiceToss = (record) => {
  const t = record?.match?.toss, toss = t && { wonBy: t.won_by, decision: t.decision };
  return battingFirst(toss) ? toss : null;
};
