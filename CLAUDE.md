# CLAUDE.md

Project-level instructions for Claude Code working in this repository.

## Ownership

Kameel, 2026-11-11: "you own the code. you are responsible for accuracy." The
lead decides what is the lead's to decide (what goes into the repository, what a
fix needs, whether a claim is true) and checks it before saying it, rather than
handing Kameel a choice that only needs doing right. Kameel's calls stay his:
product, privacy and anything this file names as his.

Kameel, 2026-12-22: "we need more accuracy and less redundancy and token
wastage". So **"done" is checked at its source** (the merged PR, the live
database, the running service) before it is said or put on the Build Board, and
a brief quotes Kameel's words rather than a memory of them.

## Done means a person can do it

Kameel, 2026-12-24: "Yes, that is a great rule to add. Certainly, we should add
that rule." **Nothing is done until the person it is for can do it on their own
phone.** The groundsman, the umpire and the scorer showed why: the server could
do the thing, the tests passed, and no screen had the button.

- **A brief names the person** (a role, on a Saturday or in the week). The work
  ends with a walk of that person doing it, from signing in, at 390 wide in both
  themes. A passing API walk alone is not done.
- **A server route with no screen is a gap** until somebody writes down why it
  has none (a script, a watch, the owner's way back in).
- **What can be made can be put right:** the same work says who corrects it, who
  ends or undoes it, and on which screen.
- **Until then the roadmap, the backlog and the Build Board say "built
  underneath",** never "done" or "live".
- **A gap a document records in somebody's day** goes on the Build Board the same
  day, in front of Kameel.

- **A slip is put right where the person stands.** Kameel, 2026-12-25, scoring on
  his own phone: "I picked the wrong score on the full mode scoring tool and I'm
  unable to undo it and fix it here". The Undo was there, below everything, and no
  test had asked. So a walk also makes the likely mistake on purpose, and puts it
  right from the screen it happened on, in every way of scoring.

## Premium for everybody

Kameel, 2026-12-28: "I want us to always remember, I know a lot of kids will be
using this app, but we want it to feel premium for everybody. I never want to
ever feel like I'm giving someone something cheap. Even if it is something that
we're giving them at a freemium or affordable rate, whatever we build and
whatever we present must always work phenomenally and look beautiful."

Every brief carries this, and every review holds work to it:

- **One finish for everyone.** A free or affordable school may be given fewer
  things. It is never given rougher ones: same type, colour, pictures, movement,
  care and speed.
- **Every role, and the plain screens too.** The scorer's, the groundsman's and
  the driver's are as considered as the coach's; so are an empty page, an error,
  a wait and an invite.
- **Made for children is not childish.** No talking down, no clutter, and no
  trick to keep a child on the screen.
- **It works phenomenally on the phone they have:** quick to open on a weak
  signal, right at 320 wide, by night and in full sun.
- **"Good enough for now" is a fault.** Squashed, cut off, misaligned or
  off-colour is fixed before Kameel is shown it. Look at the real screen as the
  person it is for, and ask: would I be proud to hand them this?

## Finish what is started, and ship what is ready

Kameel, 2026-12-25: "Remember to always finish what you've started first", and
"If we have capabilities to finish things before the pilot send them to
production".

- Open work is finished, joined and in its checks before new work begins.
- A gap we can close before the pilot is closed before the pilot, not kept for
  the second match. Going early never means going unchecked: every check still
  passes first.

## Subagent routing

When building out this project, use subagents, each on the tier its task needs.
Tokens are a budget: spend the expensive tiers only where they change the
outcome. Not too frugal, though (Kameel, 2026-10-01): where spending more gets
the pilot's work across the line sooner, propose it and ask Kameel.

Tiers are named without version numbers; the newest of each is the default
(Kameel, 2026-12-21: "5.6 is now our default", of Opus). The app's own models
are named in `services/api/ai/ai-service.mjs` and change only on Kameel's say,
because a model's data-retention terms are part of the choice.

### Choosing the tier by the task

Kameel, 2026-12-11: "Design doesnt always require fable, you need to approach
this with better and great knowledge and understanding of the project and task at
hand".

1. **Tier by what a mistake would cost, not by the work's label.** When a task
   spans two tiers, or you are unsure, give it to the higher one.
2. **Fresh and small beats resumed and big.** One agent, one PR, one short
   brief. A builder over about 150k tokens of context is not resumed: a new one
   starts from its branch and its note. A builder that passes about 200k pushes,
   writes a ten-line note and stops.
3. **The lead coordinates; it does not build.** Board changes, pages and other
   build work go to Sonnet with a spec, so they do not grow the lead's context.
4. **Reviews are sized to the diff:** Opus for schema, policy, a child's data
   and complex screens; Sonnet for docs, styling and tooling. One review per PR.
   A second reads only the delta, and only where the fix touched scoring, policy
   or SQL.
5. **The Build Board is updated at each sweep,** and a merge updates its card
   the same hour.

### Fable (`model: "fable"`) — the hardest design problems, sparingly

- **Only design passes** where a wrong model is expensive to unwind and no
  existing design settles it. A new problem joins the list only with Kameel's
  say. On it so far, by date (2026):
  - 27 Sep: fast-bowler workload (SCRBRD-110), parent and pupil screens, what
    minors' data may be public (SCRBRD-083), safeguarding
  - 28–30 Sep: playing conditions (SCRBRD-114), the scorebook importer
    (SCRBRD-120), parent lift clubs (SCRBRD-124)
  - 1–2 Oct: the Match Centre and ground display (SCRBRD-133), the captain's
    view (SCRBRD-138), sign-up and school linking (SCRBRD-140), the coach's
    cockpit and feed (SCRBRD-136/137)
  - 7–14 Oct: the match-day queue and operations home (GA-I09–I11), the parent's
    action list (GA-I20), corrections everywhere (GA-I36), recognition, account
    lifecycle, notifications, compare and combine (GA-I24/I25), assessment
    history (GA-I26a)
  - 21–31 Oct: incidents and breaches, who sees a child's data, access requests,
    platform controls
  - Nov: two phones scoring one match, the guardian's terms, the experience pass
    (sections 1 and 2), the pilot-role design direction, a pupil's photo on a
    public profile (counsel reads it), what re-dating a boy changes
  - 17 Dec: identity numbers
  - 24 Dec ("Fable is free for all sorts of work"): Find a game, the ground
    staff, the boarding house
  - 25 Dec ("yes, we do need this feature, no doubt"): a player's own training
    from his own matches, and what of it may be paid for
  - 26 Dec ("Yes to all five"): joining two records of one boy, never two boys;
    the first-aider for one match (his yes of 24 Dec); and age groups with a
    team's rule and name ("U15, and design it")
  - 28 Dec ("All users should have a bespoke newsfeed", and "Yes" to Fable): a
    newsfeed for every role, from what that person may already read; from the
    reset on Wednesday 30 December
  - 28 Dec ("Let's give fable a run out in the middle"): the little details, one
    language for the app's small movements and its pictures
- **The output is a design document** for Kameel's review. Opus builds from it.
  Fable does not build, run tests, write screens or search.
- **One Fable agent at a time,** early in a usage window, with nothing else heavy
  beside it and a brief that names what to read.
- **A read-only audit when Kameel asks** (2026-10-21): code on a given reading
  list, such as a red-team of what reaches a child's data. It writes findings;
  Opus fixes from them. One at a time, on Kameel's say each time, and a read of
  the sign-in and push code before the pilot (a read-only audit, 23 Dec 2026,
  Kameel).

### Opus (`model: "opus"`) — where a mistake is expensive or silent

- **Scoring engine** — `packages/scoring/` (events, replay, the laws), the
  scorer UI's event emission, offline sync and handover (`packages/sync/`,
  `services/api/handover/`).
- **Authorization and privacy** — `packages/policy/` (capabilities, roles,
  sensitivity, separation of duties), RLS and the generator
  (`services/api/rls/`), anything touching minors' medical, PII or
  disciplinary data.
- **Schema changes** — every new `db/NN_*.sql`, hand-written RLS, and the
  frozen-file rules in `DEPLOYING.md` (`db/01`/`db/09` never move once
  shipped; `db/SHIPPED.sha256` is the record).
- **Complex frontend code** (Kameel, 2026-10-29) — new screens or components
  with real logic, shared UI that many screens draw, and anything that renders a
  child's data.
- **Security review** of a diff before it merges, and **reviewing another
  subagent's output** before it lands on the branch.
- **Design and architecture** — ADRs, designs that compose rules already
  decided, cross-cutting refactors, and debugging a failure whose cause is not
  yet known.

### Sonnet (`model: "sonnet"`) — well-specified, lower-risk work

- Simple screens over an API that already exists, styling, copy, design-system
  tweaks, demo tooling, scripts and the Build Board.
- Smoke walks and unit tests for behaviour already designed.
- **Records** (Kameel, 2026-11-14: "Records go to Sonnet; Haiku only maps"). The
  lead reviews them before they land on a branch that goes to `main`:
  - **After Kameel decides:** the decision in the design doc, the backlog, the
    roadmap and the gap analysis plan, word for word as decided.
  - **After a merge:** the status rows it closes (roadmap, gap analysis plan, the
    backlog `audit/SCRBRD_IMPLEMENTATION_BACKLOG.md`, `DEPLOYING.md`'s paste list
    where a migration shipped). A closed backlog entry is struck through with the
    PR and commit that closed it, never deleted; a slice is marked partly done.
    `db/SHIPPED.sha256` stays with the lead.

### Haiku (`model: "haiku"`) — read-only maps

- **Before a build,** where the ground is unknown to the lead: the files, routes,
  tables, tests and walks the task will touch, with `file:line`, and the design
  doc and decisions that govern it. The map goes into the builder's brief.
- **Gap lists** and codebase searches. Opus decides what to build from them.
- It writes no file on a branch that goes to `main`, and no code, tests, SQL or
  policy, even when the change is one line.

## Saving progress

Kameel, 2026-10-14: always save our progress before we hit session limits. A
limit or a container restart stops work without warning, and nothing left only on
the container's disk outlives the session.

- **Every builder** commits and pushes its own branch (`claude/wip-*`) after each
  step that passes its checks, and at least every 30 minutes. A step half done
  goes up as a `WIP:` commit. It stages its own files by name and checks
  `git diff --stat origin/main...HEAD` before every push.
- **The lead** pushes a branch as soon as it changes it and commits before any
  long run. The Build Board is the record of where each thread stands and what
  its next step is, so a fresh session can pick up from it.
- **The hourly sweep** checks every running agent's branch for unpushed work.
- **After a stop:** start the local Postgres if it is down
  (`pg_ctlcluster 16 main start`), re-read the board, then start at most two
  agents in the first hour, by rule 2 above.

## Pacing to the usage window

Kameel, 2026-10-22: manage the spend so a limit is not hit, rather than
recovering after it. The plan has a five-hour window and a weekly window, and
subagents draw on the same allowance as the lead.

**Where the tokens went, 16–22 December:** 85% of cache writes were agents and
the lead reloading a whole context after a wait, typically ten minutes on tests;
three quarters of cache reads were in contexts over 200k. So:

- **Nobody waits.** An agent pushes and stops rather than watch CI, idle on a
  lock or sit through a long run. CI is checked at the sweep.
- **Fix once.** Collect every failure of a CI run first, then make one fix pass.
- **Default load: three builders at once** (two Opus and one Sonnet), plus Haiku
  for maps. More only on Kameel's say, for a named window. Until 4 January 2027
  the plan's allowance is doubled: up to five builders at once (Kameel,
  23 Dec 2026).
- **Measure at every sweep** and before starting any agent:
  `node tools/claude/usage.mjs --plan`, which reads what the status line saved
  (switch it on in `.claude/settings.local.json`: a `statusLine` running
  `node tools/claude/statusline.mjs`, `refreshInterval` 60). With no figure
  recorded, pace by tokens (`usage.mjs --since <window start>`) and ask Kameel for
  a screenshot of the plan's usage. Put both percentages on the board.
- **Five-hour window at 50%:** start nothing new.
- **At 75%, at Claude Code's own 85% warning, or in a window's last hour:** every
  agent pushes; the lowest-priority ones stop with a three-line note. One Opus at
  most keeps going. Say so to Kameel in one line.
- **Weekly window at 80%:** tell Kameel, and run at most two builders until it
  resets.
- **A weekly receipt to Kameel:** tokens per merged PR, the share spent
  reloading, and the faults the reviews found.

## Design skills

Installed 2026-10-07 (Kameel) to raise SCRBRD's design, UI and UX, in
`.claude/skills/`: Emil Kowalski's (animate, review-animations,
improve-animations, find-animation-opportunities, emil-design-eng,
apple-design, mobile-native, break-ui, prototype, …), Jakub Krehel's
(better-interface and the `better-*` set, interface-review, break, variant,
state-machine, build-design), Elaya's landing-page-design, tastemaker (with
ideagram) and, since 2026-11-11, Benji Taylor's stageshow, for mock product
screens on marketing pages. Each keeps its upstream MIT licence beside it
(`LICENSE.upstream`); the source commits are in `.claude/skills/SOURCES.md`.

Use them on screens and the public pages: interface-review or better-interface
on a UI diff before it merges, review-animations on motion, break-ui on a new
screen. They advise; this repository's rules win where they differ:

- **No photograph of a child, and no child's name, on a public page**
  (`docs/policy/PUBLIC_DATA.md`). Skip the skills' stock-photo and
  illustration fetches for any page a child could appear on.
- **No new runtime dependency** (Tailwind, shadcn, GSAP, Sonner, a component
  registry) without Kameel's say. The bundle ceilings in
  `tools/check-bundle.mjs` stand.
- **The floors stand:** nothing under 12px, nothing tapped under 44px,
  `prefers-reduced-motion` honoured, and the a11y and browser walks green.
- The existing tokens (`apps/web/src` theme) are the style lock. Do not write a
  second one (`.tastemaker/style-lock.md`) beside them.

### Images: Magnific

Kameel, 2026-11-13: "You can use the Magnific mcp to generate images for the app
if and when required. There is also a stock library." The rules above still win:

- **Generated children are fine** (Kameel, 13 Nov: "we can generate images of
  children. that's not an issue."). A **real** child's photograph still never goes
  on a public page, and a generated child must not look like a particular real
  pupil or wear a real school's crest or kit.
- **No real person, brand or school** imitated, and nothing that reads as a
  photograph of a real match.
- **Check the price first** (`simulate_cost`); credits are Kameel's.
- Images ship as static assets inside the bundle ceilings, with `alt` text
  (or `alt=""` when decorative), sized for 390 and 1366 and both themes.
- Opus or Sonnet asks for an image in its brief; the lead reviews it before it
  lands. Haiku never generates.
