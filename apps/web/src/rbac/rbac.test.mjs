/**
 * Proves the client choke point enforces the scoped model against the demo
 * data — the same guarantees db/99_rls_verify.sql proves in Postgres, checked
 * here on the surface the 19 views actually call.
 *
 * The point of testing both is that they are generated from one policy. If
 * these two ever disagree, the policy has been forked somewhere.
 */
import { canScore, demoReady, loadDemo, principalForRole, assignmentsForRole, scoped, scopedSkills, demoSummary } from "./index.js";
import { assignmentsOf, can, filterRecord, grantedBy, maskRow } from "./records.js";
// This suite is the one place outside rbac/ that may read the raw constants:
// it needs the unscoped totals to prove that scoped reads are smaller.
import { PLAYERS, INJURIES } from "../data/mock.js";
import { teamCodeIn } from "@scrbrd/policy/teams";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

let pass = 0, fail = 0;
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };
const group = (t) => console.log("\n" + t);

const P = (role) => principalForRole(role);

// ── The demonstration is a chunk of its own ──────────────
group("The demonstration's people are fetched, never carried");
{
  ok("before it is asked for there are none",
     !demoReady() && scoped("players", "coach").length === 0 && Object.keys(scopedSkills("coach")).length === 0 && demoSummary("coach") === null);
  ok("asked for, they are here", await loadDemo() && demoReady() && scoped("players", "coach").length > 0);
  // A static import anywhere else would put them back in every visitor's first download.
  const index = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  ok("rbac/index.js reaches them, and the mask tables, only by import()",
     !/^import .*(demo\.js|records\.js|data\/mock\.js|policy\/tables)"/m.test(index) && index.includes('import("./demo.js")'));
}
const { getData } = await import("./demo.js");

// ── A. Row scoping ───────────────────────────────────────
group("A. Row scoping");
{
  const coachRows = getData("players", P("coach"));
  const dosRows = getData("players", P("directorofsport"));
  ok("coach sees only their own team",
     coachRows.length > 0 && coachRows.every((p) => p.team === "1XI"));
  ok("director of sport sees the whole school",
     dosRows.length > coachRows.length && dosRows.every((p) => p.school === "HIL"));
  ok("neither reaches the other school",
     [...coachRows, ...dosRows].every((p) => p.school !== "WES"));
  ok("a player sees only themselves",
     getData("players", P("player")).every((p) => p.id === "p1"));
  ok("a guardian sees only their child",
     getData("players", P("guardian")).every((p) => p.id === "p5"));
  ok("a spectator reaches no player records at all",
     getData("players", P("spectator")).length === 0);
  ok("an unknown role gets nothing (default deny)",
     getData("players", P("nonsense-role")).length === 0);
}

// ── A1. Demo scopes SCRBRD-027 had to carry over by hand ──
// rbac/legacy-roles.js used to give these four roles a scope the generic
// branch of assignmentsForRole() would not compute on its own — retiring
// that file (SCRBRD-027) moved each override into assignmentsForRole()
// itself. Pinned directly, not just through the row counts elsewhere in this
// suite, because a wrong scope here is a wrong scope for every demo screen at
// once: the owner's key losing its platform-wide reach, or a pupil suddenly
// able to browse the whole school.
group("A1. The demo scopes the alias table used to carry");
{
  ok("the owner's key is platform-wide, not scoped to the demo school",
     assignmentsForRole("superadmin")[0].school === null);
  ok("the platform account is platform-wide too — it operates every tenant",
     assignmentsForRole("platformadmin")[0].school === null);
  ok("the demo's own pupil is scoped to himself, not left unscoped",
     assignmentsForRole("player")[0].person === "p1");
  ok("a scorer is scoped to the team they are assigned to score",
     assignmentsForRole("scorer")[0].team === "1XI");
}

// ── A2. Everyone who needs a fixture can see one ─────────
group("A2. Fixtures reach the people who need them");
{
  // Regression: the demo rows name the side in `homeTeam` rather than carrying
  // a team code, so the team anchor came out null — and a null on the resource
  // narrows. That left a team coach, and a SCORER whose whole job is scoring a
  // match, seeing no fixtures at all.
  ok("coach sees their team's fixtures",   getData("matches", P("coach")).length > 0);
  ok("scorer sees fixtures to score",      getData("matches", P("scorer")).length > 0);
  ok("coach sees a live fixture",          getData("matches", P("coach")).some((m) => m.status === "live"));
  ok("guardian sees their child's school fixtures", getData("matches", P("guardian")).length > 0);
  ok("director sees more than a team coach",
     getData("matches", P("directorofsport")).length > getData("matches", P("coach")).length);
  // Asserted on the PARSED code, not on the display string. A fixture names
  // its side in prose — "Hilton 1st XI" — and the anchor is the code inside
  // it, so a regex over the raw name tests the wrong thing and breaks the
  // moment the convention changes, which is exactly what just happened.
  ok("coach's fixtures are their own team's",
     getData("matches", P("coach")).every((m) => teamCodeIn(m.homeTeam ?? "") === "1XI"));
}

// ── B. Aggregates use the same scope ─────────────────────
group("B. Aggregates cannot exceed row scope");
{
  // A count is the length of the scoped read — there is no second path that
  // could count wider than the rows a viewer may read.
  const coachCount = getData("players", P("coach")).length;
  ok("a team coach's count is below the school total",
     coachCount < PLAYERS.filter((p) => p.school === "HIL").length);
  ok("injury count is scoped too",
     getData("injuries", P("coach")).length <= INJURIES.length);
}

// ── C. Column masking ────────────────────────────────────
group("C. Column masking");
{
  const asCoach = getData("players", P("coach"));
  const asAdmin = getData("players", P("schooladmin"));
  const asGuardian = getData("players", P("guardian"));

  // A coach picking a U13 side who cannot see an age cannot avoid putting a
  // fifteen-year-old in it, so date of birth has its own capability and they
  // hold it. The tier above — contact details, address, ID number — is still
  // shut.
  ok("coach CAN read a date of birth, to check eligibility",
     asCoach.some((p) => p.born != null));
  // ...of his own side, and no other (Kameel, 30 Dec 2026; db/260). The mock rows' own age goes with it.
  const other = maskRow("players", { id: "x", school: "HIL", team: "U14A", born: "2012-03-04", age: 14, name: "V Other" }, assignmentsOf(P("coach")));
  ok("...and not of a boy of another side, nor his age", asCoach.every((p) => p.team === "1XI") && other.born === null && other.age === null && other.name === "V Other", JSON.stringify(other));
  ok("coach cannot read guardian details",      asCoach.every((p) => p.height === null && p.weight === null));
  ok("coach cannot read a home address",        asCoach.every((p) => p.address == null));
  ok("coach CAN read the sporting profile",     asCoach.every((p) => p.name && p.team));
  ok("school admin can read PII",               asAdmin.some((p) => p.born !== null));
  ok("guardian can read their own child's PII", asGuardian.every((p) => p.born !== null));
  ok("analyst is PII-stripped",                 getData("players", P("analyst")).every((p) => p.born === null));
}
{
  const coachInj = getData("injuries", P("coach"));
  const medInj = getData("injuries", P("medical"));
  ok("coach sees that a player is unavailable", coachInj.length > 0);
  // ADR 0002: a coach holds an overview for the side he coaches — the
  // nature tier, not the physio's clinical write-up. The scope half (their
  // OWN squad, nobody else's) is asserted against the real database in
  // db/99_rls_verify.sql, which is the only place it can be proved.
  ok("coach does NOT read the clinical notes — those stay with the physio",
     coachInj.every((i) => i.notes === null));
  ok("coach CAN read return-to-play",           coachInj.every((i) => i.rtw));
  ok("medical staff read clinical notes",       medInj.some((i) => i.notes !== null));
  ok("guardian reads their own child's clinical notes",
     getData("injuries", P("guardian")).every((i) => i.notes !== null));
  ok("driver reaches no injuries at all",       getData("injuries", P("driver")).length === 0);
  ok("scorer reaches no injuries at all",       getData("injuries", P("scorer")).length === 0);
}

// ── D. The platform-admin change ─────────────────────────
group("D. Operating the platform is not a licence to browse");
{
  // The most visible behaviour change from the migration, and it is intended.
  //
  // These two named `superadmin`, which WAS an alias for platformadmin — so
  // they read as assertions about the platform account while actually testing
  // an alias. `superadmin` is its own role now, holding every capability, and
  // the alias stopped meaning platformadmin the moment that landed. Pointed at
  // the role they were always about.
  ok("platform admin reaches no clinical records", getData("injuries", P("platformadmin")).length === 0);
  ok("platform admin reaches no player PII",
     getData("players", P("platformadmin")).every((p) => p.born === null || p.born === undefined));

  // And the converse, which is the whole point of the owner's key: it is the
  // one principal that DOES browse. Asserted here rather than left implied,
  // because "platform admin cannot" means nothing unless something can — and
  // if this ever goes quiet, the masterkey has stopped being one.
  ok("the owner's key reaches clinical records", getData("injuries", P("superadmin")).length > 0);
  ok("...and player PII",
     getData("players", P("superadmin")).some((p) => p.born !== null && p.born !== undefined));
}

// ── E. can() / canScore() ────────────────────────────────
group("E. Legacy surface still answers correctly");
{
  ok("coach may update injuries? no",     can("coach", "injuries", "update").allowed === false);
  ok("medical may update injuries",       can("medical", "injuries", "update").allowed === true);
  ok("coach reads players at team scope", can("coach", "players", "r").scope === "team");
  ok("director reads at school scope",    can("directorofsport", "players", "r").scope === "school");
  ok("player reads at own scope",         can("player", "players", "r").scope === "own");
  // `born` moved out of the coach's deny list when it moved tiers; height is
  // still behind player.pii.read, which they do not hold.
  ok("deny lists the masked fields",      can("coach", "players", "r").deny.includes("height"));
  ok("...and no longer lists date of birth",
     !can("coach", "players", "r").deny.includes("born"));
  ok("no deny where nothing is masked",   can("schooladmin", "players", "r").deny.length === 0);
  ok("unknown resource denies",           can("coach", "nonsense", "r").allowed === false);

  ok("coach may score",       canScore("coach") === true);
  ok("scorer may score",      canScore("scorer") === true);
  ok("guardian may NOT score", canScore("guardian") === false);
  ok("driver may NOT score",  canScore("driver") === false);
  ok("spectator may NOT score", canScore("spectator") === false);
  ok("unknown role may NOT score", canScore("nonsense-role") === false);
}

// ── F. filterRecord and provenance ───────────────────────
group("F. Single records and provenance");
{
  const own = PLAYERS.find((p) => p.team === "1XI");
  const other = PLAYERS.find((p) => p.school === "WES");
  ok("coach reads a row in their team",       filterRecord("coach", "players", own) !== null);
  ok("coach cannot read a row in another school", filterRecord("coach", "players", other) === null);
  ok("filterRecord masks as getData does",    filterRecord("coach", "players", own).height === null);
  ok("null in, null out",                     filterRecord("coach", "players", null) === null);

  const via = grantedBy("players", own, P("coach"));
  ok("provenance names the granting assignment", via?.role === "coach" && via?.team === "1XI");
  ok("provenance is null when denied",           grantedBy("players", other, P("coach")) === null);
}

// ── G. The choke point stays the only door ───────────────
group("G. No module reaches around the choke point");
{
  // handover §8.1 item 3: eighteen views imported the mock constants directly,
  // so every list, count and search result was computed over the whole dataset
  // regardless of who was looking. This fails the build if that returns.
  const root = new URL("../", import.meta.url).pathname;
  const offenders = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) { walk(full); continue; }
      if (!/\.(js|jsx|mjs)$/.test(e.name)) continue;
      const rel = full.slice(root.length);
      if (rel.startsWith("rbac/")) continue;           // the one legitimate importer
      const src = readFileSync(full, "utf8");
      // The previous pattern was /from "(\.\.\/)*data\/mock\.js"/ — which does
      // not match "./data/mock.js", the form a module in the same directory
      // level uses. App.jsx imported the mock that way and this assertion
      // passed for months: the unread badge in the top bar was counting every
      // notification in the dataset, for everyone, and the user directory was
      // seeded from the whole mock list. A guard with a hole in it is worse
      // than none, because it is cited as evidence.
      if (/^import .*from "(\.{1,2}\/)+data\/mock\.js"/m.test(src)) offenders.push(rel);
    }
  };
  walk(root);
  ok(`no module outside rbac/ imports the mock data${offenders.length ? " — " + offenders.join(", ") : ""}`,
     offenders.length === 0);
}

// ── H. In a live session the client decides nothing ─────
// Everything above proves the client-side copy of authorize() is CORRECT.
// This proves it is not CONSULTED once there is a server, which is the
// stronger claim and the one the architecture actually rests on: the backend
// is authoritative, and a decision reached in the browser is not a decision.
group("H. A live session does not scope in the browser");
{
  const { setToken } = await import("../lib/api.js");
  const { useLive } = await import("../lib/live.js");

  // Demo mode: mock rows, scoped client-side. This is legitimate — the app has
  // to open on a laptop with no backend — and it is the ONLY state in which
  // getData() may answer.
  ok("with no session, the demo still serves scoped mock rows",
     getData("players", principalForRole("coach")).length > 0);

  setToken("a-token-standing-in-for-a-real-session");
  // The refusal warns once per resource, which is what a developer who
  // forgot to convert a view needs to see — and not what a passing suite
  // should print. Silenced here only.
  const realWarn = console.warn;
  console.warn = () => {};
  try {
    for (const resource of ["players", "injuries", "matches", "notifications", "training", "users"]) {
      ok(`getData("${resource}") refuses once a session exists`,
         getData(resource, principalForRole("superadmin")).length === 0);
    }

    const { scopedWeather } = await import("./index.js");
    // These two read the mock constants directly rather than through the choke
    // point, so the guard on getData() does not cover them and they each need
    // their own. Missing one is how a screen keeps showing demo data in a live
    // session while every other screen is real.
    ok("scopedSkills is gated as well — it bypasses the choke point",
       Object.keys(scopedSkills("coach")).length === 0);
    ok("scopedWeather is gated as well, for the same reason",
       Object.keys(scopedWeather("coach")).length === 0);

    ok("useLive is exported for the views to read through instead",
       typeof useLive === "function");
  } finally {
    console.warn = realWarn;
    setToken(null);
  }

  ok("clearing the session restores the demo",
     getData("players", principalForRole("coach")).length > 0);
}

group("The demonstration obeys the policy's own assignment shapes");
// Two rules the DATABASE enforces — a CHECK constraint for team scope, and a
// refusal inside app_can() for subject scope — which the client's demo
// principal built by hand and therefore skipped.
//
// It mattered the moment the role switcher stopped offering the legacy
// aliases. `parent` named a child and `assistant` named a team, so the menu
// was accidentally correct; the canonical `guardian` and `assistantcoach`
// named neither, and the demo's guardian could see all eighteen pupils. Not a
// live security hole — Postgres decides a real session — but the product's
// central claim, contradicted on screen. (SCRBRD-027 retired those aliases
// entirely — `parent` is no longer a name assignmentsForRole() answers for at
// all — so this is now history rather than a live risk, and the roles below
// are asserted under their own canonical names.)
{
  const { SUBJECT_SCOPED_ROLES, TEAM_SCOPED_ROLES, ROLES: POLICY_ROLES } = await import("@scrbrd/policy/roles");
  for (const r of POLICY_ROLES) {
    for (const a of assignmentsForRole(r)) {
      if (TEAM_SCOPED_ROLES.includes(a.role))
        ok(`a demo ${r} names a team, as the database requires`, !!a.team);
      if (SUBJECT_SCOPED_ROLES.includes(a.role))
        ok(`a demo ${r} names a person, as app_can() requires`,
           !!a.person || (Array.isArray(a.children) && a.children.length > 0));
    }
  }
  // The consequence, measured rather than asserted in the abstract: the two
  // roles whose whole meaning is "one child" must see one child.
  for (const r of ["guardian", "selfaccess"]) {
    const seen = getData("players", r);
    ok(`a ${r} sees exactly one pupil, not the school`, seen.length === 1,
       `${seen.length} visible`);
  }
  // ...and a coach sees a side, not the school.
  for (const r of ["coach", "assistantcoach", "teammanager"]) {
    const seen = getData("players", r);
    ok(`a ${r} sees one side, not every pupil`, seen.length > 0 && seen.length < PLAYERS.length,
       `${seen.length} of ${PLAYERS.length}`);
  }
}

// ── The disciplinary record: staff only, by product decision ──
//
// The database lets a pupil read his own record (selfaccess holds
// discipline.read). The product owner decided the app does not draw it for
// him yet, so the Conduct tab is gated on the PERSONA — the role the shell was
// laid out for plus the roles it always comes with (ROLE_IDENTITY.also) — and
// the pupil clause is what keeps him out. Asserted over every role the shell
// can be laid out for, so a new role cannot slip past by not being listed.
group("The Conduct tab is drawn for staff readers only");
{
  const { readsConduct, filesConduct } = await import("./conduct.js");
  const { ROLES: SHELL } = await import("../design/roles.js");
  const { roleGrants } = await import("@scrbrd/policy/roles");
  const readers = Object.keys(SHELL).filter(readsConduct).map((r) => SHELL[r].aliasOf ?? r);
  const writers = Object.keys(SHELL).filter(filesConduct).map((r) => SHELL[r].aliasOf ?? r);
  // Not competitionadmin since READERS_child_data Q10 (db/116): a league reads
  // its own fixtures' records through competition_discipline_records(), not a
  // school's Conduct tab.
  const STAFF_READERS = ["superadmin", "principal", "directorofsport", "schooladmin"];
  const WRITERS = ["superadmin", "directorofsport", "official"];
  ok(`exactly the staff readers are drawn it (${[...new Set(readers)].sort().join(",")})`,
     [...new Set(readers)].sort().join() === [...STAFF_READERS].sort().join());
  ok(`exactly the writers are offered the form (${[...new Set(writers)].sort().join(",")})`,
     [...new Set(writers)].sort().join() === [...WRITERS].sort().join());
  // Not vacuous: the pupil persona DOES hold the read, through selfaccess, so
  // it is the own-record clause and nothing else that hides the tab from him.
  ok("the pupil persona holds discipline.read through selfaccess",
     (SHELL.player.also ?? []).some((r) => roleGrants(r, "discipline.read")));
  // So does a parent since 24 Dec 2026 (db/207): the same clause keeps the staff's tab from her.
  ok("a guardian holds discipline.read too, for her own child", roleGrants("guardian", "discipline.read"));
  for (const r of ["player", "selfaccess", "guardian"])
    ok(`a ${r} is not drawn the Conduct tab`, !readsConduct(r));
  for (const r of ["coach", "assistantcoach", "scorer", "medical", "official", "spectator", "competitionadmin"])
    ok(`a ${r} is not drawn the Conduct tab`, !readsConduct(r));
  // The umpire files and cannot read back — the asymmetry db/25 is built on.
  ok("an official may file but is not drawn the record", filesConduct("official") && !readsConduct("official"));
  ok("a school administrator reads it but is not offered the form",
     readsConduct("schooladmin") && !filesConduct("schooladmin"));
}

console.log(`\n${"─".repeat(52)}\nCLIENT RBAC SUITE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
