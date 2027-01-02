#!/usr/bin/env node
/**
 * Runs every SCRBRD suite and reports a combined pass/fail.
 *
 * The scoring suite runs first: it proves the fold that every other layer
 * derives from, so a failure there makes the rest of the output noise.
 */
import { spawnSync } from "node:child_process";

const SUITES = [
  ["authorize","packages/policy/test/authorize.test.mjs"],
  ["scoring",  "packages/scoring/test/replay.test.mjs"],
  ["laws-spec","packages/scoring/test/laws-spec.test.mjs"],
  // The Laws audit of 28 Oct 2026: each finding's scenario, as Kameel decided it.
  ["laws-audit","packages/scoring/test/laws-audit.test.mjs"],
  // ...and F4's server half: which later balls an amendment re-judges (db/121).
  ["rejudge",  "services/api/write/rejudge.test.mjs"],
  // An idle pool connection that drops must not exit the API (Fable, db/181 review).
  ["pool-errors", "services/api/pool-errors.test.mjs"],
  // Dev login starts only on the pilot seed's database, never production's (17 Dec 2026).
  ["dev-login-guard", "services/api/dev-login-guard.test.mjs"],
  // The demo copy's invented history.
  ["build-mode", "apps/web/test/build-mode.test.mjs"],
  ["demo-history", "tools/demo/history.test.mjs"],
  ["demo-api", "services/api/write/demo-api.test.mjs"],
  // A remote database is reached encrypted and its certificate checked, whatever the string says (db-tls.mjs).
  ["db-tls", "services/api/db-tls.test.mjs"],
  // Browser protections (17 Dec 2026): HSTS, framing, nosniff, the CSP report-only, firebase.json the same.
  ["security-headers", "services/api/security-headers.test.mjs"],
  ["policy-report", "services/api/policy-report.test.mjs"],
  // TWO_PHONES R5: the pen's book and a second account lined up by legal ball.
  ["second-account", "services/api/write/second-account.test.mjs"],
  ["check-book", "services/api/write/check-book.test.mjs"],
  ["check-book-pad", "apps/web/test/check-book.test.mjs"],
  // SCORER_MISSING (Kameel, 11 Dec 2026): the Scorers line, the books, the late joiner, S8 and no live score.
  ["scorers",  "apps/web/test/scorers.test.mjs"],
  // The umpire settles the books on the match page (SECOND_SCORER §3.5, §4).
  ["settle-books", "apps/web/test/settle-books.test.mjs"],
  // The scoring proof (Kameel, 12 Nov 2026): invented matches' paper — the
  // balls and the card worked by hand — scored through the pad's event path,
  // folded, and every figure held to the card (test/scorebook/).
  ["scorebook-proof", "packages/scoring/test/scorebook-proof.test.mjs"],
  // ...and the same scorebooks through the scorer's own emission (delivery.js,
  // retire.js, penalty.js, wicketAsks.js): the identical log, so the harness
  // and the pad cannot drift; engine.jsx's inline builders pinned by text.
  ["scorebook-pad", "apps/web/test/scorebook-pad.test.mjs"],
  ["design",   "apps/web/test/design.test.mjs"],
  ["analytics","apps/web/test/analytics.test.mjs"],
  ["push-phone","apps/web/test/push.test.mjs"],
  // What analytics may see of an address: the screen, never the id (lib/analyticsScrub.js).
  ["boys-phone", "apps/web/test/boys-phone.test.mjs"],
  ["analytics-scrub","apps/web/test/analytics-scrub.test.mjs"],
  ["said",     "apps/web/test/said.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["home-routing","apps/web/test/home-routing.test.mjs"],
  // /app/demo (Kameel, 23 Dec 2026): its match, its invented names, the home side's name.
  ["demo-match","apps/web/test/demo-match.test.mjs"],
  ["human-dates","apps/web/test/human-dates.test.mjs"],
  // Search that finds the right thing (Kameel, 17 Dec 2026): lib/search.js, folding, word order, the tiers, the caps.
  ["search","apps/web/test/search.test.mjs"],
  ["first-doors", "apps/web/test/first-doors.test.mjs"],
  // Figures in the reader's voice (redesign slice 18): lib/figureWords.js.
  ["figure-words","apps/web/test/figureWords.test.mjs"],
  // Squad: answers first (redesign slice 20): the groups, the lead's counts, the chase held to the queue's S7.
  ["squad-answers","apps/web/test/squad-answers.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The top of Matches, Team and Training: its picture is decoration, and it is on those three pages alone.
  ["page-band","apps/web/test/page-band.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The logo turning over: blank first, SCRBRD last, still for less motion, and in its three places alone.
  ["flip-board","apps/web/test/flip-board.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["teams",    "packages/policy/test/teams.test.mjs"],
  ["sa-id",    "packages/policy/test/sa-id.test.mjs"],
  // db/232: identity numbers sealed. The checks before sealing, and the key ring.
  ["identity-number", "packages/policy/test/identity-number.test.mjs"],
  ["key-ring", "services/api/crypto/key-ring.test.mjs"],
  ["dob",      "packages/policy/test/date-of-birth.test.mjs"],
  // db/172: the century in SQL held to sa-id.mjs, on db/99 §147's one list.
  ["sa-id-sql-pin", "packages/policy/test/sa-id-sql-pin.test.mjs"],
  ["modules",  "packages/policy/test/modules.test.mjs"],
  ["separation","packages/policy/test/separation.test.mjs"],
  ["sensitivity","packages/policy/test/sensitivity.test.mjs"],
  ["invariants","packages/policy/test/invariants.test.mjs"],
  // What a signed-out page may show about a pupil (SCRBRD-083): the surfaces,
  // the never-public list against every masked column, the name rule.
  ["public",   "packages/policy/test/public.test.mjs"],
  // PUBLIC_BY_TERMS slice 2: §5.1 line by line on card, live and board (B1,
  // B2, must-nevers 1, 3, 5, 7); no surface is main's answer over a grid;
  // the terms versions, in order, and their drift test.
  ["public-by-terms", "packages/policy/test/public-by-terms.test.mjs"],
  // Pilot Match phase 2 (db/151): no migration but the pilot's names schema pilot.
  ["pilot-isolation", "packages/policy/test/pilot-isolation.test.mjs"],
  // The plan's word list (SCRBRD-138 phase B §3): SG-10's words in code, the
  // one copy the news route and the composer both read.
  ["words",    "packages/policy/test/words.test.mjs"],
  // What may leave as a file: the allowlist and the derived refusals, apart.
  ["exports",  "packages/policy/test/exports.test.mjs"],
  ["rating",   "packages/scoring/test/rating.test.mjs"],
  ["rubric",   "packages/scoring/test/rubric.test.mjs"],
  // GA-I26a §1.5: every attribute pinned to the drill categories that suit it.
  ["drillmap", "packages/scoring/test/drillmap.test.mjs"],
  ["readiness","packages/scoring/test/readiness.test.mjs"],
  // What a scoring command may be: the Laws the server enforces at commit.
  ["laws",     "packages/scoring/test/laws.test.mjs"],
  // The wicket-keeper (SCRBRD-126): the event, the keeper at each ball, his
  // catches and stumpings, a stumping only his (Law 39), the words.
  ["keeper",   "packages/scoring/test/keeper.test.mjs"],
  // RECOGNITION R12: who fielded the wicket (P2) — the event, the Laws, the
  // credit, the facts, old logs folding as they did — and P8's no-ball four.
  ["fielding", "packages/scoring/test/fielding.test.mjs"],
  // ── SCRBRD-114 phase 3a (db/69): a match's result ──
  // describeResult() over the design's logs (result-logs.mjs, which
  // smoke-fold-figures holds match_result() to): the abandoned seal and two
  // innings a side read right, decisions, and the words.
  ["result",   "packages/scoring/test/result.test.mjs"],
  // ── end SCRBRD-114 phase 3a ──
  // ── SCRBRD-114 phase 3b (db/71): the super over — the marker, the fold's
  // two-wicket end and pair-scoped credits, the Laws' structure ──
  ["superover", "packages/scoring/test/super-over.test.mjs"],
  // ── SCRBRD-130 R1 (db/73): rain — stops, resumptions, par, the words ──
  ["rain",     "packages/scoring/test/rain.test.mjs"],
  // SECOND_SCORER: the drinks break — a marker the fold ignores, its Laws, undo.
  ["drinks",   "packages/scoring/test/drinks.test.mjs"],
  // 24 Dec 2026: the umpire's over (Law 17.5) and a side that isn't eleven (Law 13.4).
  ["umpires-over", "packages/scoring/test/umpires-over.test.mjs"],
  ["correction", "packages/scoring/test/correction.test.mjs"],
  ["batting-side", "packages/scoring/test/batting-side.test.mjs"],
  ["umpires-over-pad", "apps/web/test/umpires-over.test.mjs"],
  ["opening-back", "apps/web/test/opening-back.test.mjs"],
  // ── end SCRBRD-130 R1 ──
  // ── SCRBRD-130 R3 (db/74): venue par — the floor pinned with SQL, par at a point ──
  ["venue",    "packages/scoring/test/venue.test.mjs"],
  // ── end SCRBRD-130 R3 ──
  // ── SCRBRD-130 R2 (db/75): the DLS Standard Edition calculator, on the
  // synthetic table only; the structural checks; the D5 grep ──
  ["dls",      "packages/scoring/test/dls.test.mjs"],
  // ── end SCRBRD-130 R2 ──
  // GA-I29 A0: scenario controls — S1–S10 and every sentence of A3 against
  // the design's hand figures, exact where a rounding could lie (132.6 v 133)
  ["scenario", "packages/scoring/test/scenario.test.mjs"],
  // The Laws' 4th Edition from 1 October 2026, by the match date (SCRBRD-113):
  // every rule that differs, asked of a match on 30 September and 1 October.
  ["edition",  "packages/scoring/test/edition.test.mjs"],
  // Playing conditions per competition (SCRBRD-114, phase 1): the catalogue
  // pinned against db/99, the readers, the fold under a document, and no
  // document folding exactly as before.
  ["conditions", "packages/scoring/test/conditions.test.mjs"],
  // An innings from a paper scorebook (SCRBRD-120, phase 1): the card's
  // arithmetic over the PARITY list db/63 answers too, the fold of a summary
  // (nothing zero-filled, no ball invented), the seal, and the three Laws.
  ["summary", "packages/scoring/test/summary.test.mjs"],
  // The fixture planner's engine (SCRBRD-123): complete round robins and
  // seeded knockouts for 2–16, placement under the required rules, locks,
  // SA-day blackouts, determinism, and an independent check at the ceiling.
  ["planner", "packages/scoring/test/planner.test.mjs"],
  // A refusal's likely cause, in words beside REFUSAL_TEXT (SCRBRD-100): names
  // from the fold and never an id, no Law clause numbers.
  ["causes",   "packages/scoring/test/causes.test.mjs"],
  // What a person does about an event the server refused (SCRBRD-070).
  ["held",     "packages/sync/test/held.test.mjs"],
  // Undo and the outbox: withdraw what never left, void what may have (SCRBRD-074/075);
  // an outbox that opens before the token, the flush gate, the toss first, the clear (SCRBRD-078/075/079).
  ["outbox",   "packages/sync/test/sync-engine.test.mjs"],
  // A live pad attaching: never split, never merged, never taking another device's match (SCRBRD-078/075).
  ["attach",   "packages/sync/test/attach.test.mjs"],
  // Two phones scoring one match: the words each scorer reads (TWO_PHONES R3).
  ["second-account", "packages/sync/test/second-account.test.mjs"],
  // Who bats first on a live fixture: the recorded toss, never a default (SCRBRD-067).
  ["toss",     "packages/scoring/test/toss.test.mjs"],
  ["phases",   "packages/scoring/test/phases.test.mjs"],
  // A declared innings by session, from the time on each ball; null where those times cannot be true.
  ["sessions", "packages/scoring/test/sessions.test.mjs"],
  // The commentary every viewer shares (SCRBRD-098): lines from the fold,
  // names only from the caller, a void has none, the same log the same words.
  ["commentary", "packages/scoring/test/commentary.test.mjs"],
  // Recognition R1: fifties, hundreds, five-fors and hat-tricks from the
  // fold, as player_milestone has them; the commentary's milestones read them.
  ["facts",    "packages/scoring/test/facts.test.mjs"],
  // Recognition R6: Player of the Match suggestions from the facts — three at
  // most, the side's sheet only, a stated weight, the board's words.
  ["potm",     "packages/scoring/test/potm.test.mjs"],
  // Where the ball went, relative to the batter (SCRBRD-101): the sectors
  // named by the fielding families, and a stored seg read through the hand.
  ["placement", "packages/scoring/test/placement.test.mjs"],
  ["spatial",  "packages/scoring/test/spatial.test.mjs"],
  ["wheel",    "apps/web/test/wheel.test.mjs"],
  // The wagon-wheel analysis panel's counting rules (SCRBRD-102): sides,
  // areas, run chips and filters, over hand-built balls.
  ["wagon-analysis", "apps/web/test/wagon-analysis.test.mjs"],
  // The pad's Area step records a point, the same event as the Pro hub's for
  // the same tap (SCRBRD-101). Imports pad.jsx, so it needs the transform.
  ["pad-point", "apps/web/test/pad-point.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["last-ball", "apps/web/test/last-ball.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // A tap on the field places the ball and presses nothing that replaces it (11 Nov 2026).
  ["follow-through", "apps/web/test/follow-through.test.mjs"],
  // Team invite links (INVITE_LINKS.md): the address, the share text, the kept token, the side's link.
  ["invite-links-ui", "apps/web/test/invites.test.mjs"],
  // The pad's half of the Laws audit (28 Oct 2026): the run out's end on every
  // run out, whose the runs were, obstruction, the free-hit note, runs not a
  // boundary, a Two-Day's four innings.
  ["name-apart", "apps/web/test/name-apart.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["wicket-asks", "apps/web/test/wicket-asks.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["roadmap",  "apps/web/test/roadmap.test.mjs"],
  // Pure derivations behind the Post-Match Report and Season Awards screens
  // (SCRBRD-082/084) — no DOM, no database, just the fold's own shapes.
  ["post-match-report", "apps/web/test/post-match-report.test.mjs"],
  // SCRBRD-114 phase 3a: the league table's words and choices (lib/standings.js).
  ["standings", "apps/web/test/standings.test.mjs"],
  // Wide tables on a phone (redesign slice 24b): what stays in the row, what opens under it.
  ["wide-table", "apps/web/test/wide-table.test.mjs"],
  // The week agenda (redesign slice 24a): a week on SA days, its headings, the empty week, a parent's children apart.
  ["agenda", "apps/web/test/agenda.test.mjs"],
  // SCRBRD-114 phase 3b, the screens: the pad's Super over offer and the
  // engine's words for why not, the pair's two innings_starts, the board's
  // block, the eligibility words, the commentary's words.
  ["super-over-screens", "apps/web/test/super-over-screens.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["season-awards",     "apps/web/test/season-awards.test.mjs"],
  // Recognition R4 (db/140): where a milestone came from, the family's sealed
  // line in §7's words, and a withdrawn honour's "withdrawn · date".
  ["recognition-words", "apps/web/test/recognition-words.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // A figure a scorebook did not record stays null on the career screens
  // (SCRBRD-120 D12): the adapter, the strike rate over recorded balls, "at least N".
  ["unrecorded-figures", "apps/web/test/unrecorded-figures.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The Match Centre's own derivations (redesign step 3c): sides named in
  // full and by code, the match line, the scorecard's parts, the break.
  ["match-centre",      "apps/web/test/match-centre.test.mjs"],
  // Kameel's screenshot, 8 Dec: a 1XI v 1XI's tabs, drawn, name each innings by
  // the side that batted it and never print an id where a name goes.
  ["mc-names",          "apps/web/test/mc-names.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // CRI-1.2: where a fixture stands, in one sentence per state — the list's
  // card and the match's header ask the one function (statusSentence).
  ["status-sentence",   "apps/web/test/status-sentence.test.mjs"],
  ["match-card",        "apps/web/test/match-card.test.mjs"],
  // Stitch slice 25: the Matches inspector's blocks by reach, its one filled button, and what each block says.
  ["match-inspector",   "apps/web/test/match-inspector.test.mjs"],
  ["scorer-desk",       "apps/web/test/scorer-desk.test.mjs"],
  // CRI-1.3: on a phone Summary, Scorecard and Commentary, the rest under More;
  // one address per tab, signed in and public, read back both ways.
  ["match-tabs",        "apps/web/test/match-tabs.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // CRI-2.5: the whole analysis under analytics.read for the fixture's side;
  // a parent, a pupil, a spectator: the worm, runs per over, the partnerships.
  ["match-analysis",    "apps/web/test/match-analysis.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // CRI-2.2: no chart without a source line — every chart in the Match Centre's, the pad's, the
  // profile's and the ground display's files inside a block that carries one.
  ["sourced",           "apps/web/test/sourced.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // CRI-1.1: the board's last-wicket and freshness rows, from the fold, held
  // to literal markup and the same on the pad, the Match Centre and the
  // public page (whose row says the fold's labels, never a name).
  ["board-rows",        "apps/web/test/board-rows.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["one-over",          "apps/web/test/one-over.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["pad-keys",          "apps/web/test/pad-keys.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // CRI-1.4: "Enter scoring" on the match page — every role in roles.mjs, a
  // role without scoring.edit never offered it, one with it only over a
  // fixture its assignment covers; the capability the scoring routes ask.
  ["enter-scoring",     "apps/web/test/enter-scoring.test.mjs"],
  // CRI-1.5: every dismissal's key is a commentary line's, and the Commentary
  // opens far enough back (past "Earlier overs") to hold the ball asked for.
  ["to-ball",           "apps/web/test/to-ball.test.mjs"],
  // EXPERIENCE_PASS Slice 2, Q9: a scorecard figure's balls, signed in only (lib/ballsOf.js).
  ["balls-of",          "apps/web/test/balls-of.test.mjs"],
  // SCRBRD-133 §5.2–5.3 (G3), EXPERIENCE_PASS Slice 2: every moment card from a built log (lib/moments.js).
  ["moments",           "apps/web/test/moments.test.mjs"],
  // GA-I36 A0/A1: a correction read off the log (the chip, the line, the
  // innings it moved), the effect folded before a decision, and 300 random
  // logs whose fold with voids equals the fold without the voided rows.
  ["corrections",       "apps/web/test/corrections.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The public page (SCRBRD-083): the redacted log made foldable, no
  // pseudonym ever shown as a name.
  ["public-page",       "apps/web/test/public-page.test.mjs"],
  // The public page's live region: each new ball in plain words, only what is
  // new, nobody named (lib/announce.js).
  ["announce",          "apps/web/test/announce.test.mjs"],
  // "At this rate" on the first innings' board: plain arithmetic, left off
  // when it would say nothing (scorer/boardData.js atThisRate).
  ["at-this-rate",      "apps/web/test/at-this-rate.test.mjs"],
  // GA-I05: the worm, runs per over and the run rate, rendered from real
  // folds — the worm ends on the total, extras and penalty runs are in, a
  // finished chase has an end and no NaN (scorer/chartData.js).
  ["charts",            "apps/web/test/charts.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // GA-I31: every chart has a "Show as table": the worm, runs per over, the
  // run rate, batsmen, bowlers, the wheel, the heat map and the spider, each
  // read back and held to what the same markup draws (ui/ChartTable.jsx).
  ["chart-tables",      "apps/web/test/chart-tables.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The ground display (SCRBRD-133 G1): the rotation with a hand-held clock —
  // the dwell, the skip, a wicket's interrupt resuming where it was, the holds
  // — and its panels over built logs (display/rotation.js, display/data.js).
  ["rotation",          "apps/web/test/rotation.test.mjs"],
  // PUBLIC_BY_TERMS §2.5 (slice 1): the big screen at the ground shows a boy
  // under a never-public mark by his position, fails closed before the
  // server answers, and leaves every other name as the log has it.
  ["ground-names",      "apps/web/test/ground-names.test.mjs"],
  // The ground staff's phone: what it keeps with no signal, and the word's sentence as its time passes (db/221).
  ["ground-kept",       "apps/web/test/ground-kept.test.mjs"],
  ["ground-log",        "apps/web/test/ground-log.test.mjs"],
  // The strips of the square, in words, and as his phone has them with no signal (db/234).
  ["ground-strips",     "apps/web/test/ground-strips.test.mjs"],
  ["ground-routine",    "apps/web/test/ground-routine.test.mjs"],
  ["hurt-kept",         "apps/web/test/hurt-kept.test.mjs"],
  ["ground-word",       "apps/web/test/ground-word.test.mjs"],
  // Redesign slice 23: the ground display's sentence is the public page's in
  // each state, the band's figures (CRR, RRR, par and its margin), before the
  // first ball, and CRI-1.8's par estimate only where par defines one.
  ["display-band",      "apps/web/test/display-band.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Par and pressure (SCRBRD-133 G2): every row of §3.3 against hand figures —
  // the server's report (@scrbrd/scoring parReport()), the Board's words, the
  // rate track and the worm's par line — and no resource computed by a page.
  ["par",               "apps/web/test/par.test.mjs"],
  // CRI-1.8: the win estimate off the par line, labelled "par estimate": hand
  // figures in both innings, nothing wherever par defines nothing, team names only.
  ["par-estimate",      "apps/web/test/par-estimate.test.mjs"],
  // The ground display's QR code (lib/qr.js) against an independent encoder.
  ["qr",                "apps/web/test/qr.test.mjs"],
  // Renders components, so it needs the .jsx transform hook.
  ["system",   "apps/web/test/system.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Renders the scorer's review sheet, so it needs the same transform.
  ["review",   "apps/web/test/innings-review.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The pitch deck's live slides: the demonstration match is a real folded log,
  // the showcase reads nothing, every frame is inert and draws the app's own ids.
  ["deck-showcase", "apps/web/test/deck-showcase.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Switched off is hidden for that user and still records (Kameel, 13 Nov
  // 2026): the feature map's one test, the sports and cockpit panels drawn,
  // the day sheet with modules off, and which write routes keep their gate.
  ["switched-off", "apps/web/test/switched-off.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Renders the pad's "can't score yet" panel from a folded innings, same transform.
  ["blocked",  "apps/web/test/scoring-blocked.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // What a live pad says about the server when it cannot send (SCRBRD-078), same transform.
  ["sync-banner", "apps/web/test/sync-banner.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The match-day audit (Kameel, 30 Oct 2026): the heartbeat, the toss under
  // the resume credential, an outbox that cannot open, a result declared with
  // balls still to send.
  ["pad-sync", "apps/web/test/pad-sync.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["held-send", "apps/web/test/held-send.test.mjs"],
  // Practice Match, phase 1: a pasted list read, the squad limits, the display
  // name, the cfg startMatch takes, a reload that loses nothing (score, wickets,
  // overs, batters, bowler, undo), no route to the sync path or to any normal
  // list, delete one and delete all, the weather record, the scorecard file.
  ["practice", "apps/web/test/practice.test.mjs"],
  // Pilot Match phase 2: no name on the wire (a property test), and phase 1's locks.
  ["pilot-wire", "apps/web/test/pilotWire.test.mjs"],
  // ...and the phone's pilot store: slots, what leaves, the refusal, the names' date.
  ["pilot-store", "apps/web/test/pilot.test.mjs"],
  // Q5 (13 Nov 2026): a Practice or Pilot Match scored by position writes
  // events of the same shape as one with typed names, and no position or
  // name leaves the phone in a Pilot Match's.
  ["positions", "apps/web/test/positions.test.mjs"],
  // One way to set up a match (redesign slice 21): the steps' words, the toss
  // never filled in, the same opening events for the same answers on every
  // path, and "Same as last match" bringing no name to a Pilot Match unasked.
  ["match-setup", "apps/web/test/match-setup.test.mjs"],
  // A panel that throws is a quiet card in its place, logs its name and the
  // message once, and resets on "Try again" (ui/ErrorBoundary.jsx); same transform.
  ["error-boundary", "apps/web/test/error-boundary.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Renders the profile's dismissal-by-method card, same transform.
  ["dismissal-card", "apps/web/test/dismissal-breakdown.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Renders the placement charts and the capture-profile picker (SCRBRD-039).
  ["capture-profile", "apps/web/test/capture-profile.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The pad's penalty runs: the match's fold, the Laws asked before an award
  // is offered, and the sheet as drawn (SCRBRD-094), same transform.
  ["penalty-sheet", "apps/web/test/penalty-sheet.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The pad's "Umpire suspended the bowler": the Laws asked before a reason or
  // a replacement is offered, why-not in words, the report (SCRBRD-094 item 2).
  ["suspension-sheet", "apps/web/test/suspension-sheet.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The pad's "Batter retired hurt": the event (not a wicket), the Laws asked
  // before a batter is offered, the fold after it and his return (SCRBRD-071).
  ["retire-sheet", "apps/web/test/retire-sheet.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["ways-out", "apps/web/test/ways-out.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Management's people list: every person with every role they hold, the
  // filters across all of them, nothing that writes signed out, the role
  // picker offering what GRANTABLE_ROLES gives the caller, refusals in words.
  ["people", "apps/web/test/people.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Settings → Import and the Staff screen: the screen's kinds held to the
  // server's IMPORTS, Import offered only after a clean Check of the same file,
  // the route's words, who is offered the tab, and who counts as staff.
  ["import-screen", "apps/web/test/import-screen.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Redesign step 4, phase A: the family and pupil apps' helpers — one child
  // per screen, a method and never a name, the tenant's words (G15) — and
  // the Match Centre's family mode (G13).
  ["family", "apps/web/test/family.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // RECOGNITION R5: personal bests on the passport and the parent's card —
  // School Records first, Friendly under the filter, a tie's dates, the
  // spec's empty states, and no rank.
  ["bests", "apps/web/test/bests.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Profiles (3 Dec 2026): a boy's Journey tab, from career_by_season and recognition.
  ["journey", "apps/web/test/journey.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // ...and the coach, the umpire and scorer, the groundsperson and the school, from the reads other screens make.
  ["person-profile", "apps/web/test/person-profile.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Redesign slice 24c: a player's page, as a page and as the 320 panel; the shared "You can't see this page".
  ["player-page", "apps/web/test/player-page.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["profile-kept", "apps/web/test/profile-kept.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // RECOGNITION R9: school record boards — holders, joint and former, the
  // spec's empty states, the staff-only season list and none for a pupil.
  ["records", "apps/web/test/records.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The coach's match-day cockpit and the intelligence feed (SCRBRD-136/137
  // phase A): the entry gate derived from roles.mjs and held to the design's
  // table, the status-tier-only health, the load word, the head count of
  // lifts (cockpit); each feed rule at its threshold and one short of it, its
  // gate, its words, and what a dismissal holds (signals).
  ["cockpit", "apps/web/test/cockpit.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Redesign slice 19 (DESIGN_DIRECTION_SLICES §4): the bowlers' load chip:
  // the seven words, the limit chips at each state, who a screen asks for it.
  ["load-chip", "apps/web/test/load-chip.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["signals", "apps/web/test/signals.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The coach's recent matches (pilot item 5): the cockpit's gate, our boys
  // only (D8), the sums and ties, the thirty-ball floor, a correction moving
  // the figures, and the never-list over the module and the card.
  ["recent-matches", "apps/web/test/recentMatches.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // A coaching point's never-words, in JavaScript and in db/104's SQL, are
  // one list (GA-I27 §6; GA-I26a §2.2).
  ["coachingpoint", "apps/web/test/coachingPoint.test.mjs"],
  // GA-I26a A3: the history strip, the target, "since the last look", the plan
  // editor and the register: figures and dates and no verdict word, 44px and
  // 12px, the register's four words and no `injured`, the plan naming nobody.
  ["skills-history", "apps/web/test/skillsHistory.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The match-day queue, phase A0 (GA-I09–I11): the chooser that gives the
  // coach's card one card per admitted fixture, one assignment each, and the
  // per-fixture count: "N to resolve" and "Couldn't load X", a failed read
  // never the same as nothing.
  ["queue", "apps/web/test/queue.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // "Contact the parent" (PARENT_UNANSWERED §(c), Kameel 16 Dec): who is offered the door, the server's gate and its
  // log rows, and the sheet's words, links and message.
  ["contact-parent", "apps/web/test/contact-parent.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The parent's action list, phase A0 (GA-I20): R1 an answer owed and R2
  // answer again, over a side's worth of rows narrowed to his own; the
  // fourteen-day fold; "N to do" and "Couldn't load X", a failed read never
  // the same as nothing; no reason, no note, no "done".
  ["todo", "apps/web/test/todo.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["parent-links", "apps/web/test/parent-links.test.mjs"],
  ["home-lead", "apps/web/test/home-lead.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Pick the side (lib/pickSide.js, Stitch slice 29): the order is the list
  // (moved by drag or by Up and Down), captain and keeper from the XI, the
  // twelfth man, what is sent, the balance as counts, the reserves by their
  // answer, the route's codes as sentences, and which boy a trigger names.
  ["pick-side", "apps/web/test/pick-side.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The side the live scorer scores (scorer/side.js): the side the coach named
  // when there is one — withdrawn rows and the twelfth left out, in batting
  // order — else the team's roster exactly as before; the away end only where
  // its own sheet is readable; and the pad's line saying which.
  ["scorer-side", "apps/web/test/scorer-side.test.mjs"],
  // Signing in with Google and joining a school (SCRBRD-140 phase 1, the screens):
  // each answer of the exchange as one state, Google's config from the
  // environment only, the signed privacy paragraph word for word, a request
  // and never a role, a parent's child as free text that is never looked up
  // and never "found", the ways to sign in and the office's Claims list.
  ["signin-screens", "apps/web/test/signin.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Ending a role (SCRBRD-132 C1, db/77): EndRoleButton asks for the reason,
  // posts, shows refusals in the route's words; every code db/77 answers has them.
  ["end-role", "apps/web/test/end-role.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // db/178 (PLATFORM_CONTROLS slice 1): a reason for every switch, a grant's end date.
  ["module-switch", "apps/web/test/module-switch.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["decide-words", "apps/web/test/decide-words.test.mjs"],
  // Q22 (db/158): "Ask SCRBRD to add my school": every refusal's status and
  // words, one job list, the note's three fields, and where the screens draw it.
  ["school-ask", "apps/web/test/school-ask.test.mjs"],
  ["answered", "apps/web/test/answered.test.mjs"],
  ["parent-home", "apps/web/test/parentHome.test.mjs"],
  ["work-stop", "apps/web/test/work-stop.test.mjs"],
  ["school-sides", "apps/web/test/school-sides.test.mjs"],
  // GA-I21: one label for demo / practice / read only — and, with the official
  // result (db/114), provisional / under review / official, the state the
  // server gives — and the bowling-ceiling refusal in words.
  ["state-label", "apps/web/test/state-label.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // OFFICIAL_RESULT (db/114): the public's words and staff's, every door's
  // refusal in words, "Looks right" still this phone's, the To-resolve rows.
  ["official", "apps/web/test/official.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // RECOGNITION R6 (db/142): Player of the Match's words — every refusal in
  // words, who decides instead of a guardian, the two withdrawal kinds, the floors.
  ["potm-words", "apps/web/test/potm.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // RECOGNITION R7 (db/144): the captain's nomination's words — his row's five
  // states, never a verdict word, the coach's line and To-resolve row, every refusal.
  ["nomination-words", "apps/web/test/nomination.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["source-line", "apps/web/test/source-line.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // GA-I24-I25 S1: two players side by side — the floor at 29 and 30, the
  // pinned columns, who may be picked, no absence, types only, nothing kept.
  ["compare", "apps/web/test/compare.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["selection", "apps/web/test/selection.test.mjs"],
  // GA-I23: the Analytics performance tab's season bars are the career_by_season
  // read, per player per season, and no invented figure is drawn signed in.
  ["season-bars", "apps/web/test/season-bars.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Stitch slice 30: a side's page and the list of a school's sides, the words and the sums.
  ["team-page", "apps/web/test/team-page.test.mjs"],
  // One look for every chart (28 Dec 2026): the kit every chart draws from, its floors, its ids and its tokens in both themes.
  ["charts-kit", "apps/web/test/charts-kit.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["side-season", "apps/web/test/side-season.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // GA-I23 slice 2 (B2): one boy's season innings by innings, from
  // innings_by_season: the rolling five, the 6-innings and 30-ball floors,
  // not-outs, did not bat, scorebook innings, the table and spoken summary.
  ["profile-charts", "apps/web/test/profile-charts.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["my-work", "apps/web/test/my-work.test.mjs"],
  ["own-hand-web", "apps/web/test/own-hand.test.mjs"],
  ["fitness-web", "apps/web/test/fitness.test.mjs"],
  ["sponsor-end-web", "apps/web/test/sponsor-end.test.mjs"],
  ["shots-held-web", "apps/web/test/shots-held.test.mjs"],
  // Where he hits it and how he meets it: a dot is not a 0, the sums, both hands, a corrected ball, a super over.
  ["playing-areas", "apps/web/test/playing-areas.test.mjs"],
  ["career-page", "apps/web/test/career-page.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["career-story", "apps/web/test/career-story.test.mjs"],
  ["season-trend", "apps/web/test/season-trend.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The three solo-test screens, over routes that already existed: the office
  // verifying a parent's link and recording the family's agreement, booking a
  // vehicle and a trip, and signing out everywhere. Who is offered, what is
  // asked, the order of the sign-out, and a refusal in words for every code.
  ["guardian-link-screen", "apps/web/test/guardian-link.test.mjs"],
  ["boarding-list", "apps/web/test/boarding.test.mjs"],
  // A child's family links for the office (account lifecycle slice 3, db/109):
  // the standing line, each kind in words, Revoke offered only where it can
  // work, D14 said before the tap, every refusal held to db/109.
  ["family-links-screen", "apps/web/test/family-links.test.mjs"],
  ["transport-book", "apps/web/test/transport-book.test.mjs"],
  // Whom a concern may be shared with: no pupil, what each is, and the sentence before Share.
  ["share-with", "apps/web/test/share-with.test.mjs"],
  // What SCRBRD asks people for by itself (db/238): the card on Today, the to-do row, the notice's door.
  ["asks", "apps/web/test/asks.test.mjs"],
  // Two records of one boy: the office's words, and db/236 shutting each function as it is made.
  ["record-join", "apps/web/test/record-join.test.mjs"],
  ["first-aid-reminder", "apps/web/test/first-aid-reminder.test.mjs"],

  ["season-moves", "apps/web/test/season-moves.test.mjs"],
  ["load-entry", "apps/web/test/load-entry.test.mjs"],
  ["sign-out-everywhere", "apps/web/test/sign-out-everywhere.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The playing-conditions screen's words (SCRBRD-114): a figure and its unit,
  // its source, "N of M confirmed", a version's standing, a refusal in words.
  ["playing-conditions-screen", "apps/web/test/playing-conditions.test.mjs"],
  // The scorebook importer's screens (SCRBRD-120): who is offered the entry
  // point, a refusal in words, a blank that is null and never nought, the ticks
  // that follow a row, an opposition name that is a typed key and never a player.
  ["scorebook-screen", "apps/web/test/scorebook.test.mjs"],
  // The league wizard's and the fixture planner's words (SCRBRD-123/127): an
  // entrant's standing (the organiser cannot accept for a school), a checklist
  // row's kind, the rules she types, a plan by round and by day and as a
  // bracket, the locks a click makes, a publishing outcome, a refusal.
  ["league-screen", "apps/web/test/league.test.mjs"],
  // No Law clause number on any scorer screen: every words table, every
  // refusal helper over every code, and the sheets' literal text (SCRBRD-094).
  ["law-clauses", "apps/web/test/law-clauses.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The pad's premium feel (SCRBRD-100): every extra's two taps build the
  // event the pad always sent, byte for byte; the likely bowler and the next
  // batter first; undo in words; dot and 1 the biggest keys; the haptic tick.
  ["pad-feel", "apps/web/test/pad-feel.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The talking pad (SCRBRD-043): the words for every kind of event, from the
  // fold; undo and a corrected ball; no name, ever; and a recorded voice that is
  // harmless when it is missing or broken.
  ["ball-talk", "apps/web/test/ball-talk.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // ...and every line it can say has its recordings, none of them a name.
  ["voice-clips", "apps/web/test/voice-clips.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The Shot step's Runs only (16 Dec 2026): two taps to the outcome, Basic
  // Scoring's ball byte for byte, no placement; and a live fixture's honest
  // opening ("Opening … v …", Try again) in place of the start screen.
  ["runs-only", "apps/web/test/runs-only.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // A side's full name on the pad, its key in the log byte for byte (scorer/sideNames.js).
  ["pad-side-names", "apps/web/test/pad-side-names.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["pro-extras-parity", "apps/web/test/pro-extras-parity.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Renders the Board — always black, figures that flip (DESIGN_DIRECTION §1).
  // The stands, the fall of wickets and a boy's five highest scores (28 Dec 2026):
  // shares add to the stand, the stands to the total, over invented hard innings.
  ["stands",   "apps/web/test/stands.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The opening, middle and last overs, or the sessions: which a match has, and the words where there are none.
  ["innings-parts", "apps/web/test/innings-parts.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["board",    "apps/web/test/board.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // No emoji in the client outside a reasoned allow-list, every icon name
  // resolves, and the glyphs sit on Lucide's grid (DESIGN_DIRECTION §3.4).
  // The client's side of the weather hint (lib/weatherHint.js): null on any
  // failure, a mocked fetch.
  ["weather-hint", "apps/web/test/weather-hint.test.mjs"],
  // GA-I18: the weather observation keeps its time, a provider hint is a hint,
  // and a reading is never another ground's.
  ["weather-stamp", "apps/web/test/weather-stamp.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // GA-I06: the skills radar's scale is an argument, 20/20 reaches the outer
  // ring, and no target exists without a saved goal.
  ["radar", "apps/web/test/radar.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // GA-I08: one read-state contract: loading, empty, unassessed, forbidden,
  // disabled, failed, stale and partial each say something different, retry
  // re-runs the same read, and useSkills no longer throws its state away.
  ["readstate", "apps/web/test/readstate.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["second-step-screens", "apps/web/test/second-step.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Who is signed in, was, or chose the demo, and the one place a sign-in is seen to end.
  ["standing", "apps/web/test/standing.test.mjs"],
  ["device-key", "apps/web/test/device-key.test.mjs"],
  // GA-I19 slice 0 (D7): the Injuries screen's phase and severity words are the
  // database's (the CHECKs read from db/00), and its counts follow phase.
  ["injuries", "apps/web/test/injuries.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // GA-I13: the scorer's home — who lands on it (the scorer's bundle alone),
  // his fixtures appointed first, each one's state for this device, what this
  // device has to resume with its unsent events, and the lines before the toss.
  ["scorer-home", "apps/web/test/scorer-home.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["scorer-day", "apps/web/test/scorer-day.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["beat", "apps/web/test/beat.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Where "Start scoring" opens the pad, for one fixture: the demonstration's sample at the toss (Kameel, 17 Dec 2026).
  ["pad-open", "apps/web/test/pad-open.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The pad opens 30 minutes before the match (db/253): the words, the clock, and nothing lost when it is refused.
  ["pad-opens", "apps/web/test/pad-opens.test.mjs"],
  // Kameel, 30 Dec 2026: when the keeper bowls, who has the gloves; and is he back behind the stumps?
  ["gloves", "apps/web/test/gloves.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Redesign slice 22: the pad's menu by what happened, one pure function of the innings state, each handler pinned.
  ["tap-sound", "apps/web/test/tap-sound.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["match-day", "apps/web/test/match-day.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["pad-menu", "apps/web/test/pad-menu.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Redesign slice 22 (b): every sheet takes one shape: the penalty family, retired hurt, the suspension's reason.
  ["pad-sheets-shape", "apps/web/test/pad-sheets-shape.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Redesign slice 13: the pad when another phone holds the match (Flow E).
  ["other-phone", "apps/web/test/other-phone.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // GA-I07: Squad and Analytics open on the person's own side, and a gate
  // answers from the roles held, as the menu does.
  ["team-context", "apps/web/test/team-context.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Arrange a Fixture's two sides (Kameel, 8 Dec 2026): School → Age group →
  // Team on both, the full list, the away side empty, no free-text opponent,
  // and the home school following the list as it loads.
  ["fixture-sides", "apps/web/test/fixture-sides.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // REACH R-B (db/115): the consent cards list and word what the reader is
  // shown — his family's, his office's, his own side's — and no team-mate's.
  ["consent-readers", "apps/web/test/consent-readers.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["union-reads", "apps/web/test/union-reads.test.mjs"],
  // CRI-3.2: a scorecard row offers a boy's passport only to a reader the
  // passport read admits (his family, himself, his side's staff, his office).
  ["passport-link", "apps/web/test/passport-link.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // GA-I30: one home per domain (Competitions, Transport, Grounds). For every
  // role, a home's sections and links are the menu's own answer for their
  // source destination, and a role that reaches none of a home's parts has no
  // entry for it; modules; the bar drawn; the 12px and 44px floors.
  ["homes", "apps/web/test/homes.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["shell-homes", "apps/web/test/shell-homes.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["dock", "apps/web/test/dock.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // "Show SCRBRD as" (Kameel, 26 Dec 2026): the roles held in words, one of them laid out alone, never a permission.
  ["show-as", "apps/web/test/show-as.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Redesign slice 12b: Back, named for where the person came from. The shell's trail (push, pop, the cut), the
  // name each Back shows, a direct link naming the fixed parent, the Match Centre's address round trip, no child's
  // name kept; the pad's key and its result screen's "Back to …".
  ["back-stack", "apps/web/test/back-stack.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["steps", "apps/web/test/steps.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Code that did not arrive on a weak signal: asked for again, and a card whose Try again works.
  ["lazy-again", "apps/web/test/lazy-again.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The staff register's template, and its file reader held to the server's (it was in no runner until 24 Dec 2026).
  ["staff-register", "apps/web/test/staff-register.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["office", "apps/web/test/office.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // PLATFORM_CONTROLS §7, slice 5: the platform's home. §7's order, each section under its destination's capability,
  // the not-yet sections as one honest grey line, the landing rule, /app/platform, the deck lazy and last, the floors.
  ["platform-home", "apps/web/test/platform-home.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["feed", "apps/web/test/feed.test.mjs"],
  ["live-adapt", "apps/web/test/live-adapt.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["icons",    "apps/web/test/icons.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The public home page's sections (SCRBRD-142 phase 1): signed out, the
  // strip and news hidden on a 404, the analytics toggle writes the pref and
  // starts nothing, the 12px and 44px floors, the copy.
  ["home-page", "apps/web/test/home-page.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // EXPERIENCE_PASS Q8 (db/160): the public page's offer at a pause, the app's
  // follow hint, and the Followed schools block.
  ["follow-screens", "apps/web/test/follow.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The home page's arena (Kameel, 6 Nov 2026): the rig's camera and ball, and which picture a device gets.
  ["home-arena", "apps/web/test/home-arena.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The newsfeed's kicker, standfirst, SA bands, per-viewer opened marks, and
  // the generated covers: deterministic, decorative, drawing only the side.
  ["news-feed", "apps/web/test/news-feed.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // SCRBRD-142 phase 2's switch on Settings → School and the line under the
  // Publish switch (the words held to the design, the line's forms), and
  // Fields → Add ground (every refusal in words, the route's limits).
  ["listing-screens", "apps/web/test/listing-screens.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["platform-public", "apps/web/test/platform-public.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  ["client",   "apps/web/src/rbac/rbac.test.mjs"],
  ["handover", "services/api/handover/scoring-session.test.mjs"],
  ["rls",      "services/api/rls/rls.test.mjs"],
  ["auth",     "services/api/auth/auth.test.mjs"],
  // A keyed write is one transaction (GA-I01): the claim, the fingerprint,
  // the handler's calls as savepoints, the receipt before the one COMMIT.
  ["replay",   "services/api/write/replay.test.mjs"],
  // Sign-up with Google (SCRBRD-140): a Firebase ID token verified with no
  // firebase-admin, every refusal by name, keys fetched by an injected fetcher.
  ["firebase-verify", "services/api/auth/firebase-verify.test.mjs"],
  // The exchange's rate limits, sized for a school behind one address, and
  // the walk's signing key never the default.
  ["signin-api", "services/api/auth/signin-api.test.mjs"],
  // The second sign-in step's passkeys: real signatures, good and bad, and its routes.
  ["second-step-api", "services/api/auth/second-step-api.test.mjs"],
  // The pad's resume credential (SCRBRD-078): the device signs, the server
  // verifies, and a signed request reaches five routes and nothing else.
  ["pad-resume", "services/api/auth/pad-resume.test.mjs"],
  ["stay", "services/api/auth/stay.test.mjs"],
  ["phone-pin", "services/api/auth/phone-pin.test.mjs"],
  ["read",     "services/api/read/read.test.mjs"],
  // The signed-out read path (SCRBRD-083): the projection, the router, the shell.
  ["public-api", "services/api/public/public.test.mjs"],
  ["public-switch", "services/api/public/public-switch.test.mjs"],
  ["csv",      "services/api/io/csv.test.mjs"],
  // Notifications S0 and S2 (docs/design/NOTIFICATIONS.md D6, D9, D11): the
  // publish and push routes closed (410), the one-tap report, every push a
  // pointer, an expired notice never sent.
  ["push-api", "services/api/notify/push-api.test.mjs"],
  // db/178 (PLATFORM_CONTROLS slice 1): the lapse notices' hourly sweep.
  ["lapse-sweep", "services/api/notify/lapse-sweep.test.mjs"],
  ["career-keeper", "services/api/read/career-keeper.test.mjs"],
  ["result-ack-sweep", "services/api/notify/result-ack-sweep.test.mjs"],
  ["availability-sweep", "services/api/notify/availability-sweep.test.mjs"],
  ["asks-sweep", "services/api/notify/asks-sweep.test.mjs"],
  // Notifications S2 (D9, D11): a post's urgency is never high; withdrawing
  // one asks news_post_withdraw() (db/91).
  ["news-api", "services/api/write/news-api.test.mjs"],
  // SCRBRD-140 phase 2 (db/92): the staff register's words for every code
  // db/92 answers, and staff.csv read as the office's spreadsheet writes it.
  ["register-api", "services/api/write/register-api.test.mjs"],
  // Correcting a player's name: the rule, and full_name the only column written.
  ["roster-rename", "services/api/write/roster-rename.test.mjs"],
  ["own-hand", "services/api/write/own-hand-api.test.mjs"],
  ["fitness-api", "services/api/write/fitness-api.test.mjs"],
  ["sponsor-end-api", "services/api/write/sponsor-end-api.test.mjs"],
  // Correcting an adult's name (db/203): the name rule and the route.
  ["account-rename", "services/api/write/account-rename.test.mjs"],
  ["player-name", "apps/web/test/player-name.test.mjs"],
  ["playing-role", "apps/web/test/playing-role.test.mjs"],
  ["words-codes", "apps/web/test/words-codes.test.mjs"],
  // A pupil leaving the school and coming back (db/180): the routes and the screen's words.
  ["roster-leave", "services/api/write/roster-leave.test.mjs"],
  ["player-leave", "apps/web/test/player-leave.test.mjs"],
  ["family-register-api", "services/api/write/family-register-api.test.mjs"],
  ["team-invite-api", "services/api/write/team-invite-api.test.mjs"],
  // EXPERIENCE_PASS Q8 (db/160): the follow list's routes, as the caller and
  // nobody else; its Today is the public list kept to his schools.
  ["follow-api", "services/api/write/follow-api.test.mjs"],
  // db/168: a typed date of birth is dropped before the database; a kept
  // account's Remove answers as any non-claim does.
  ["parent-home-api", "services/api/write/parent-home-api.test.mjs"],
  ["pupil-claim-api", "services/api/write/pupil-claim-api.test.mjs"],
  // Notifications S1 (D1, D2, D5, D17, D18): the lists and the per-kind
  // contract agree with db/89's CHECKs and functions; opening a notice and
  // "Mark all read" write the reader's own receipt and nothing else; one
  // client store holds the list and the count every badge reads.
  ["notif-contract", "packages/policy/test/notifications.test.mjs"],
  ["receipts", "services/api/notify/receipts.test.mjs"],
  // NOTIFICATIONS S4: D13 step 5 — muted, held to 06:00, sent; nothing hidden.
  ["push-decision", "services/api/notify/push-decision.test.mjs"],
  // NOTIFICATIONS S3 (db/202): minting an FCM token from the service account
  // with a key made in the test, what a refusal means for a phone, and that
  // no key, token or provider's words come back; then the worker's arithmetic
  // and its off switch. tools/smoke-push.mjs is the worker on a real database.
  ["push-fcm", "services/api/notify/fcm.test.mjs"],
  // Notices by email: its settings, its words, Postmark's answers and its webhook (db/214).
  ["email", "services/api/notify/email.test.mjs"],
  ["push-worker", "services/api/notify/worker.test.mjs"],
  // No personal value in a server log (INCIDENTS_AND_BREACHES §9.1, D24):
  // safeErr() over a duplicate email and ID number, and every console call
  // under services/ walked for a DETAIL, an email, a name or a raw message.
  ["log-hygiene", "services/api/log-safe.test.mjs"],
  // REACH R-I (§4 M4): no API route reads a masked column of `player` from
  // the table itself, only through player_masked; db/99 §110's copy of the
  // `players` read held to the API's.
  ["player-columns", "services/api/player-columns.test.mjs"],
  ["notif-store", "apps/web/test/notifications-store.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // One answer per question on a screen (demo, 4 Dec 2026): shared reads, and a list's match cards in one read.
  ["shared-reads", "apps/web/test/shared-reads.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // ...and the cards' route: the figures the homes draw, the same as the per-match reads gave them.
  ["match-cards", "apps/web/test/match-cards.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // Redesign slice 17: Notices in day groups by Johannesburg's day, the subject's link per reader, the school rule.
  ["notice-list", "apps/web/test/notice-list.test.mjs", ["--import", "./tools/register-jsx.mjs"]],
  // The pilot load's checker (docs/pilot/PILOT_LOAD.md): duplicates, a bad
  // birthday, a side his birthday does not fit, a guardian with no email, an
  // email two people share; the templates clean; and it sends nothing.
  ["pilot-load-check", "tools/pilot-load-check.test.mjs"],
  // A scorebook page's photo (SCRBRD-120): JPEG or PNG only, its metadata
  // stripped without a decoder, and the private store's two backends.
  ["page-image", "services/api/io/page-image.test.mjs"],
  ["write",    "services/api/write/write.test.mjs"],
  // After the match one boy's shots are his own (db/262): who reads a shot on the server, and what is said of what is held.
  ["shots-held", "services/api/write/shots-held.test.mjs"],
  // The officer stops an adult (db/251): the words each door answers with, his own session, and the queries that ask.
  ["dso-stop", "services/api/write/dso-stop.test.mjs"],
  // The squad route's checks before the database and its answers to a
  // database refusal (checkSquadBody, squadRefusal), db/192's among them.
  ["squad-route", "services/api/write/squad-route.test.mjs"],
  // The planner's drafts through the fixture route's own validation (SCRBRD-123).
  ["planner-drafts", "services/api/write/planner-drafts.test.mjs"],
  // SCRBRD-060: a knockout's bracket from the published draw, its fixtures and results.
  ["bracket", "services/api/write/bracket.test.mjs"],
  ["migrate",  "tools/migrate.test.mjs"],
  // db/99 run through one section and rolled back: where the cut falls, and
  // that every section marker stands where a cut compiles.
  ["verify-until", "tools/verify-until.test.mjs"],
  ["verify-parts", "tools/verify-parts.test.mjs"],
  // No file under tools/, services/ or packages/ hard-codes the database
  // address outside tools/db-url.mjs, which is what lets a worktree run
  // verification against its own database.
  ["db-url-guard", "tools/db-url-guard.test.mjs"],
  ["shipped",  "tools/shipped.test.mjs"],
  // The verifier's oracles and the midnight walks read sa_today(), the day the
  // product reads since db/128, not the UTC day (CI red 00:00-02:00 SAST, #233).
  ["sa-day",   "tools/sa-day.test.mjs"],
  ["sa-time",  "apps/web/test/sa-time.test.mjs"],
  // A boy with no career row still has a form guide (an empty one): the
  // Analytics squad table fell over on it in the played-season demo.
  ["career-merge", "apps/web/test/career-merge.test.mjs"],
  // The backup drill's tool (docs/pilot/BACKUP_RESTORE.md): which hosts are
  // this machine, the ledger and row-count comparisons, the roles a dump's
  // grants name, and a restore aimed anywhere else refused with exit 2.
  ["backup-verify", "tools/backup-verify.test.mjs"],
  // The match-day backup on a Mac (tools/pilot/matchday-backup.mjs): what it
  // refuses, which old dumps it deletes, and that a stopped run takes nothing.
  ["matchday-backup", "tools/pilot/matchday-backup.test.mjs"],
  // The uptime alert (pilot item 7): what counts as down, the retries, the issue action.
  ["uptime-check", "tools/uptime-check.test.mjs"],
  ["schema-guard", "services/api/schema-guard.test.mjs"],
  // Which commit /api/health says the process was built from (GA I14).
  ["revision", "services/api/revision.test.mjs"],
  // The owner's key off the read path (PLATFORM_CONTROLS slice 6a, db/167):
  // what each answer offers the log, and every GET route decided.
  ["platform-reads", "services/api/read/platform-reads.test.mjs"],
  ["imports",  "tools/check-imports.test.mjs"],
  // Every route the server mounts has a screen that calls it, or a line saying why not.
  ["doors",    "tools/check-doors.mjs"],
  ["guard",    "tools/hooks/guard.test.mjs"],
  // The Claude Code usage report and status line: each reply counted once, in
  // its tier and its Johannesburg day; an unfinished reply's output estimated.
  ["claude-usage", "tools/claude/usage.test.mjs"],
  // The typecheck strict list only grows, and names nothing that is not there.
  ["ts-scope", "tools/typecheck-scope.test.mjs"],
  // The API and browser walks' shards: every walk in exactly one, for n = 1 to
  // 6, --shard 1/1 is the whole list as it was, an unknown walk is refused, and
  // the two sets together are every runnable walk on disk.
  ["smoke-shard", "tools/run-smoke-shard.test.mjs"],
  ["ai",       "services/api/ai/ai.test.mjs"],
  // Sign-in and limits on the AI routes and the code redeem (assessment of 17 Dec 2026, Q3).
  ["ai-limits", "services/api/ai/ai-limits.test.mjs"],
  // The scorebook reader (SCRBRD-120 phase 4, D8): the request carries the
  // page photos and the hint and nothing else, asserted whole; an id in a
  // name cell is dropped; our boys matched on the server, after the model.
  ["scorebook-reader", "services/api/ai/scorebook-reader.test.mjs"],
  ["realtime", "services/api/realtime/realtime.test.mjs"],
  // Practice Match's weather hint (2026-10-02): Google's condition types by
  // the table, the units, the position rounded, the gate, the ten-minute
  // cache — over a stubbed fetch; nothing here calls Google.
  ["weather",  "services/api/weather/weather.test.mjs"],
];

let allPass = true;
const summary = [];
for (const [name, path, flags = []] of SUITES) {
  const r = spawnSync("node", [...flags, path], { encoding: "utf8" });
  const out = (r.stdout || "") + (r.stderr || "");
  const m = out.match(/(\d+) passed, (\d+) failed/);
  const passed = m ? Number(m[1]) : 0;
  const failed = m ? Number(m[2]) : (r.status === 0 ? 0 : "?");
  const ok = r.status === 0 && failed === 0;
  if (!ok) allPass = false;
  summary.push({ name, passed, failed, ok });
  console.log(`${ok ? "✓" : "✗"} ${name.padEnd(10)} ${m ? m[0] : "(no summary — see below)"}`);
  if (!ok) console.log(out.split("\n").filter(l => l.includes("✗") || l.includes("Error")).slice(0, 8).join("\n"));
}

const total = summary.reduce((a, s) => a + (typeof s.passed === "number" ? s.passed : 0), 0);
console.log("\n" + "─".repeat(52));
console.log(`${allPass ? "ALL SUITES PASSED" : "SOME SUITES FAILED"} · ${total} assertions across ${SUITES.length} suites`);
process.exit(allPass ? 0 : 1);
