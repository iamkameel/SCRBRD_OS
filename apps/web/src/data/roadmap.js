import { D, themed } from "../design/tokens.js";

// ══════════════════════════════════════════════════════
//  THE ROADMAP — one list, read by Settings › Roadmap and by the pitch deck
//
//   shipped  — built, drawn, and covered by the walk(s) named in `walk`
//   partial  — the DATA exists and is permission-scoped; no screen draws it
//   planned  — not started
//
// `walk` is what makes "shipped" answerable instead of asserted. Every shipped
// entry names the walks that cover it, and apps/web/test/roadmap.test.mjs
// checks each one exists on disk and is registered in tools/run-smoke-api.mjs,
// so a walk that is deleted or renamed takes the claim down with it.
//
// `undrawn` is the same idea pointing the other way. A "partial" claims the
// data exists and no screen draws it, and that claim goes stale just as easily
// — up16 sat here saying "simply not shown" while RecognitionCard had been on
// the player profile all along. So each partial names a real identifier from
// services/api, and the test checks it is real AND that no view references it.
// Naming something real is the floor: an invented testid nobody would ever use
// would pass forever.
//
// BE PRECISE ABOUT WHAT THAT PROVES. It proves the named walk exists and runs.
// It does not prove the walk would fail if the feature broke — no test can
// prove that about another test — so the screens say "names the walk that
// covers it" rather than "a walk would fail if it broke", which was the older
// and larger claim nothing was keeping.
//
// "partial" is the honest and uncomfortable category. Re-read against the
// code each time this file is touched; the grep is the source, not memory.
export const UPGRADES = [
  // ── Shipped ──────────────────────────────────────────────────
  { id: "up2",  category: "AI & Analysis", priority: "high",   status: "shipped", title: "Shot Pattern Wagon Wheel",
    desc: "A boy's scoring zones across every innings, on his own profile. Placements are stored batter-relative and mirrored at render, so a left-hander's cover drive is comparable with a right-hander's.", effort: "High", walk: ["read", "browser-read"] },
  { id: "up3",  category: "Integrations",  priority: "high",   status: "shipped", title: "Live Score Sync",
    desc: "Match Centre reads the live fold from the ball log. Offline queue, device handover, voided balls and a way out of quarantine all covered — a stale-epoch ball is reviewed and released or discarded from a panel in Match Centre, by whoever holds the approval capability, not by editing the table by hand. A delivery that completes an innings opens a review of the derived figures rather than sealing it, and confirming writes the innings_end event that records why it ended.", effort: "Medium", walk: ["sync", "browser-sync", "handover", "browser-handover", "quarantine", "browser-quarantine", "browser-innings-end"] },
  { id: "up4",  category: "Comms",         priority: "high",   status: "shipped", title: "Parent Broadcast Alerts",
    desc: "Push to a registered device when something happens to their child. Delivery is per-person and permission-scoped; the prompt itself names nobody. Built, and switched off until it has been tried on real phones.", effort: "Medium", walk: ["push", "browser-push", "broadcast"] },
  { id: "up12", category: "Fitness",       priority: "medium", status: "shipped", title: "Medical Clearance Workflow",
    desc: "Clearance requirements, adult clearances and a register a school can actually be audited against. On People, a check is recorded, put right or taken off; nobody records their own.", effort: "Medium", walk: ["clearance", "browser-put-right-here"] },
  { id: "up15", category: "Fitness",       priority: "high",   status: "shipped", title: "Bowling Workload & Welfare",
    desc: "Spells, breaches and directives against age-group limits, on the Training screen, with a school's own Open-band ceiling set from School, Record. Each limit cites the rulebook clause it enforces, by code and title, and opens its text; the Rulebook draws the platform's clauses by category with severity, ages and the directive's figures.", effort: "Low", walk: ["workload", "browser-rulebook"] },
  { id: "up19", category: "Admin",         priority: "medium", status: "shipped", title: "Officials & Kit Registers",
    desc: "The panel of umpires and scorers, with accreditation; the kit the school holds and who has it out.", effort: "Medium", walk: ["officials", "kit"] },
  { id: "up20", category: "Admin",         priority: "medium", status: "shipped", title: "Module Switches",
    desc: "A school turns a module off for itself or for one person; off at any school you belong to is off, and a write is refused as surely as a read.", effort: "Low", walk: ["modules"] },
  { id: "up21", category: "Admin",         priority: "high",   status: "shipped", title: "Who Read What",
    desc: "Every restricted read, every read from outside the school and every support session, on the school's own record under School, Record.", effort: "Low", walk: ["audit", "access"] },
  { id: "up5",  category: "AI & Analysis", priority: "high",   status: "shipped", title: "Opposition Dossier",
    desc: "The other side's squad and what the ball log says about each of them, on the fixture in Match Centre, inside the five-day window before it. Cricket columns only, figures withheld below a thirty-ball floor with the evidence named, and every read written to the other school's access log. Head-to-Head is now derived from the fixtures rather than the hand-written table it replaced, and the match-ups say how much of the log they can speak for.", effort: "Medium", walk: ["opposition", "browser-dossier"] },
  { id: "up22", category: "Integrations",  priority: "medium", status: "shipped", title: "Reduced-Overs Matches",
    desc: "A revised limit and target mid-innings, entered by the umpire, replayed by the same reducer.", effort: "Medium", walk: ["scorecard"] },
  // Was listed "partial — simply not shown" until the walk field went in and
  // somebody looked. RecognitionCard has been on the player profile since it
  // was built, and two walks assert it. See the note above about re-reading
  // this file against the code: this is what it costs when nobody does.
  { id: "up16", category: "Admin",         priority: "medium", status: "shipped", title: "Caps, Honours & Milestones on the Passport",
    desc: "Colours, half-colours, honours, captaincy, a side's cap ledger and the milestones the ball log threw up \u2014 on the boy's own profile, in the server's words, each carrying the season it belongs to and whether it may go on a public board.", effort: "Low", walk: ["recognition", "browser-read"] },
  { id: "up45", category: "AI & Analysis", priority: "medium", status: "shipped", title: "Contact Density Map",
    desc: "A continuous heat map over the ground from a batter's captured placements, smoothed by a 2D Gaussian kernel rather than drawn as forty overlapping spokes. Sector-era balls carry no distance and are excluded, with the count said aloud rather than dropped silently.", effort: "Medium", walk: ["read", "browser-read"] },
  { id: "up46", category: "AI & Analysis", priority: "medium", status: "shipped", title: "Directional Reach Chart",
    desc: "Batting power and directionality by the ground's own angular families \u2014 fine leg through third man \u2014 as a spider chart of mean reach per direction. \u201cPrecision\u201d is deliberately not drawn: the log records where a ball landed, never where a batter meant it to go, so no axis claims to measure intent.", effort: "Medium", walk: ["read", "browser-read"] },

  { id: "up24", category: "AI & Analysis", priority: "low",    status: "shipped", title: "DRS Review Panel",
    desc: "The screen is built and proven end to end — a match's reviews listed with the Law 36 components and always how the decision was known, and a form to record one for whoever holds scoring.correct — and it stays switched off for every school on the platform, on purpose, until there is ball-tracking to feed it. “Pitching in line” entered by a person today is a judgement wearing the visual language of a measurement, which is exactly what the platform switch (drs_review in packages/policy/src/modules.mjs, enforced again by a trigger in Postgres) exists to prevent. Nobody sees this panel by default; a platform administrator throwing that one switch is the only way it becomes visible anywhere, and switching it back off makes it disappear again without touching a row on record.", effort: "High", walk: ["drs", "browser-drs"] },
  // Was "partial — no screen draws it". Drawn now; the Conduct tab is staff
  // only, and a pupil reads his own on his Me screen when he asks (step 4 Q6).
  { id: "up51", category: "Admin",         priority: "high",   status: "shipped", title: "Disciplinary Record",
    desc: "A matter about a named child, filed by the umpire who stood at the match or by the school, concluded or withdrawn by the school. Drawn as a Conduct tab on the boy's profile for staff who read the record, with the school's own filing form and the way to close a matter; the umpire reports from the fixture in Match Centre and is told it landed without being shown it back. In the app the head, the office and the director of sport read it, and every read is on the school's own record; the league holds the read through the API but has no roster to open a profile from, so no screen draws it for them. A pupil reads his own on his Me screen, behind a tap and never on his Home (Kameel, 2026-09-27); the app asks for it only when he does. His parent does not read it.", effort: "Medium", walk: ["discipline", "browser-discipline"] },
  // Redesign step 4, phase A (docs/design/STEP4_parent_pupil.md §8).
  { id: "up53", category: "Comms",         priority: "high",   status: "shipped", title: "The Family App and the Pupil's App",
    desc: "A parent's app is about one child at a time: Home (his next fixture, the bus, his answer and the team sheet line; the board while he is live; his last match in words; his season), Matches (each with his answer or his line, the fixture where she answers for him, the Match Centre with his rows lit), Notices, and Family (who to ring, changed and removed; his record with the ID behind a tap; his health; where his record may travel and scouts). Several children are one switcher and one child per Home, across schools. A pupil's app is his passport and his Saturday: Home, his side's matches with his own answer, his passport on the board with the wheel, and his own file — his health with the physio's notes, his ratings, his record, and his conduct only when he asks. No team-mate's injury, fitness or return date reaches him. Four destinations each and no drawer.", effort: "High", walk: ["browser-read", "browser-pupil"] },

  // Was "partial — nothing draws the platform side". Drawn now, in
  // apps/web/src/views/support.jsx, under Settings › Support.
  { id: "up23", category: "Admin",         priority: "low",    status: "shipped", title: "Support Access Screen",
    desc: "A platform administrator chooses a school, a role and a reason, and begins a session from Platform, Support access: one school, an hour unless they say otherwise, four at most. The countdown is the server's expiry and whether it is live is the server's answer, so it stops by itself with nobody watching. The school sees who, as what and why under School, Record, and either side can end it early: the platform from Platform, Support access, or the school office from its own card — the school does not have to trust the platform to leave. Either way it reads as ended, and by whom, on both sides. Every refusal — no reason worth reading, a session already open, a role a school cannot hold — is said in words. Only a support holder is offered the section; the database refuses anyone else regardless.", effort: "Low", walk: ["support", "browser-support"] },
  { id: "up11", category: "Admin",         priority: "low",    status: "shipped", title: "Season History Archive",
    desc: "A year-on-year view over the seasons and competitions already modelled, as a tab on Leagues: every school season on record, the current one marked, and — for whichever is chosen — its competitions (with final standings, from the same read the current one uses) and its fixtures, matched to it the same way the calendar does everywhere else, through season_for() and the season a competition points at, never re-derived from a date range in the browser.", effort: "Medium", walk: ["season", "browser-seasons"] },
  { id: "up1",  category: "AI & Analysis", priority: "medium", status: "shipped", title: "Post-Match Report",
    desc: "A printable report opened from a completed fixture in Match Centre: the result, both innings' scorecards, fall of wickets and partnerships, the match's best batting and best bowling figures, the phase breakdown the scorer's own pad already computes (packages/scoring/src/phases.mjs — it sums exactly to the innings), and a key-moments timeline of every wicket, fifty, hundred and five-wicket haul, in the order they fell. Everything on it is derived — the same fold the Match Centre reads (GET /matches/:id/events, deriveMatch()) and the same composed /read/phases the pad's own breakdown uses — through apps/web/src/lib/postMatchReport.js, which invents no rule of its own beside the one the package already owns. A clean @media print stylesheet (design/tokens.js) prints exactly the report, nothing else on the page.", effort: "Medium", walk: ["browser-report"] },
  { id: "up52", category: "AI & Analysis", priority: "medium", status: "shipped", title: "Season Awards / MVP",
    desc: "A season roll-up on the Leagues screen's Awards tab, scoped to a school and a team: the leading run-scorers and wicket-takers (a plain count, no floor — a season's top scorer is a fact regardless of sample size), the best batting and bowling index for whoever clears the sample floor packages/scoring/src/rating.mjs already enforces (battingIndex/bowlingIndex return null below it, and apps/web/src/lib/seasonAwards.js drops that player from the ranked list rather than showing a rating the package refused), and an MVP ranking from those same two indices — the mean of whichever exist, never a blend with zero for the discipline nobody has enough of a sample for. A season selector opens on the current school season, offers only the seasons that have figures, and keeps \"All seasons\". A season's lists come from /read/career_by_season: the same figures as /read/career, grouped by the school season each match is in (school_season_of(), the fixture list's own rule, on the Johannesburg calendar) and read through security_invoker views, so every reader sees exactly what /read/career shows them and the seasons add up to the career (db/99 §21). The sample floors apply to each season's balls alone. \"All seasons\" is /read/career and the rating package exactly as before (SCRBRD-086).", effort: "Medium", walk: ["browser-awards"] },

  // ── Planned ──────────────────────────────────────────────────
  { id: "up17", category: "AI & Analysis", priority: "high",   status: "planned", title: "Match Insights & Intelligence Ribbon",
    desc: "An insight anchored to the delivery that caused it, typed so it can be ranked rather than cycled, and carrying whether a machine derived it or a scorer confirmed it.", effort: "Medium" },
  { id: "up18", category: "AI & Analysis", priority: "medium", status: "planned", title: "Pitch Map",
    desc: "Line and length per delivery — the bowling half of the wagon wheel. The only chart form genuinely missing.", effort: "Medium" },
  { id: "up6",  category: "Fitness",       priority: "medium", status: "planned", title: "Fitness Test Logging",
    desc: "Beep tests, speed gates, vertical jump, grip strength, tracked across a season.", effort: "Low" },
  { id: "up7",  category: "Media",         priority: "medium", status: "planned", title: "Video & Photo Clips",
    desc: "No media is modelled at all today. For a product whose users are fifteen-year-olds, that is a real absence.", effort: "High" },
  { id: "up9",  category: "Comms",         priority: "medium", status: "planned", title: "In-App Parent Messaging",
    desc: "Secure one-to-one between coach and parent, replacing the WhatsApp group. Nothing is modelled yet.", effort: "High" },
  { id: "up13", category: "Admin",         priority: "medium", status: "planned", title: "Invoicing & Subscriptions",
    desc: "invoice.read and invoice.manage are granted to schooladmin, principal and the finance role, with no table behind either. SCRBRD-030 split the old commercial `finance` bundle in two — this pair is now the entire reason the role exists — and a bursar holding it still cannot invoice anyone.", effort: "High" },
  { id: "up8",  category: "Integrations",  priority: "low",    status: "planned", title: "CricHQ / PlayCricket Import",
    desc: "Deferred to a later release (Kameel, 2026-09-26: not a priority). CSV import exists and goes through the ordinary write policies. A direct API sync does not.", effort: "High" },
  { id: "up10", category: "Admin",         priority: "low",    status: "planned", title: "PDF Scorecard Export",
    desc: "One-click export of any scorecard with the school's branding.", effort: "Low" },
  { id: "up14", category: "AI & Analysis", priority: "low",    status: "planned", title: "Training Recommendation Engine",
    desc: "Next focus per player from recent form, skill gaps and workload.", effort: "High" },
  // Inspired by a deep dive into howstat.com, the long-running cricket
  // statisticians' site — checked against this codebase's own schema and
  // read path before being written down, not carried over as marketing copy.
  // up47 is the one that matters most: it is a real, present gap in a
  // shipped feature, found by reading contextFrom() itself, not a new idea.
  { id: "up47", category: "AI & Analysis", priority: "high",   status: "shipped", title: "Stats-Magic Answers From Real Figures",
    desc: "contextFrom() now folds /read/career into the context, keyed onto the roster by player_id and written under the roster's own name — never the career row's, which is the masking guarantee. A batter never dismissed gets “no average (never dismissed)” rather than a fabricated zero, and a player with nothing in the ball log is named rather than silently omitted. Every figure was checked against the career views directly for a real seeded player.", effort: "Medium", walk: ["statsmagic"] },
  { id: "up48", category: "AI & Analysis", priority: "medium", status: "shipped", title: "Dismissal Analysis",
    desc: "How a boy gets out, and how a bowler takes his wickets, broken down by method — bowled, caught, lbw, run out, stumped and the rest, read from two new views (db/26_dismissal_breakdown.sql) grouping the same rows player_dismissals and player_bowling_career already fold into one count each. \"Caught and bowled\" is deliberately not its own line: ball_event has no fielder/catcher column, so there is nothing to distinguish the bowler taking his own catch from any other fielder taking it off him. On the player profile's Career tab now, beside the batting and bowling career cards, with a bar per method and a wicket whose method was never recorded shown as \"Method not recorded\" rather than dropped.", effort: "Medium", walk: ["dismissals", "browser-dismissals"] },
  { id: "up49", category: "AI & Analysis", priority: "low",    status: "planned", title: "Ground Records",
    desc: "Team and player figures per venue — average first-innings score at this ground, who has scored most runs here, home advantage by result. match.ground_id already links every fixture to a ground; nothing aggregates across it. howstat.com's Ground Records menu is the model to build against.", effort: "Medium" },
  { id: "up50", category: "AI & Analysis", priority: "low",    status: "planned", title: "Bowling Analysis by Batting Order",
    desc: "A bowler's wickets split by where the batter they dismissed sat in the order — top, middle or tail — instead of one blended average, so a coach can tell a new-ball wicket-taker from a tail-ender. Derivable from the event log's own batting sequence; no position is stored anywhere today. howstat.com runs this as a standing page for Test, ODI and T20 bowling.", effort: "High" },
];
export const STATUS_TONE  = themed(() => ({ shipped: D.emerald, partial: D.amber, planned: D.textMuted }));
export const STATUS_LABEL = { shipped: "Shipped", partial: "Built, not drawn", planned: "Planned" };
