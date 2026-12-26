/**
 * Management's people list: every person with every role they hold.
 *
 * The pure half (lib/people.js) is checked over hand-built rows with the day
 * named, never the clock. The drawn half is rendered signed-out — the
 * demonstration — where the screen reads the seeded directory and must offer
 * nothing that writes; and the enrolment form is rendered for two callers to
 * show the role picker offers what GRANTABLE_ROLES gives each and no more.
 * The browser walk (tools/smoke-browser-management.mjs) proves the same
 * against a real server and database.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/people.test.mjs
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GRANTABLE_ROLES, roleGrants } from "@scrbrd/policy/roles";
import { readFileSync } from "node:fs";
import { accountAction, disableIsOneWay, liveRoles, matchesPerson, mayIssueCode, mayRename, peopleWithRoles, roleState, schoolLabel } from "../src/lib/people.js";
import { PeoplePanel } from "../src/views/people.jsx";
import { AccountButton, AccountSheet, DisableConfirm, accountRefusalWords, loadPreview, previewLines, reasonProblem, setAccountActive, ACCOUNT_WORDS } from "../src/views/accountactive.jsx";
import { RenameSheet, nameProblem, renameLines, renameReady, renameRefusalWords, renamedWords } from "../src/views/accountname.jsx";
import { ManagementView } from "../src/views/ManagementView.jsx";
import { ENROL_MESSAGE, EnrolModal, IssuedCodeModal, enrolWords, grantableFor } from "../src/views/enrol.jsx";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
const group = (t) => console.log("\n" + t);

const TODAY = "2026-10-01";

group("A role's state on a named day");
{
  const live = { active: true };
  ok("an active appointment with no dates is live", roleState(live, TODAY) === "live");
  ok("withdrawn is ended", roleState({ active: false }, TODAY) === "ended");
  ok("dated out on the day is ended (the policy's t >= until)", roleState({ active: true, validUntil: TODAY }, TODAY) === "ended");
  ok("dated out tomorrow is still live", roleState({ active: true, validUntil: "2026-10-02" }, TODAY) === "live");
  ok("dated out last term is ended", roleState({ active: true, validUntil: "2026-06-30" }, TODAY) === "ended");
  ok("not yet started is upcoming, not live", roleState({ active: true, validFrom: "2026-11-01" }, TODAY) === "upcoming");
  ok("paused by the office is paused, not live and not ended", roleState({ active: true, suspended: true }, TODAY) === "paused");
  ok("withdrawn beats paused", roleState({ active: false, suspended: true }, TODAY) === "ended");
}

const users = [
  { id: "u1", name: "Sarah Mokoena", email: "sarah@example.invalid", role: "coach", school: "s1", status: "active", player: null },
  { id: "u2", name: "T Ndlovu", email: "u14coach@example.invalid", role: "coach", school: "s1", status: "active", player: null },
  { id: "u3", name: "T Ndlovu", email: "registrar.wes@example.invalid", role: "schooladmin", school: "s2", status: "active", player: null },
  { id: "u4", name: "R Pillay", email: "pillay@example.invalid", role: "player", school: "s1", status: "active", player: "p5" },
  { id: "u5", name: "Quiet Person", email: "quiet@example.invalid", role: "spectator", school: "s1", status: "inactive", player: null },
];
const asg = (id, personId, role, extra = {}) => ({ id, personId, role, team: null, active: true, validFrom: null, validUntil: null, suspended: false, revokedAt: null, ...extra });
const assignments = [
  asg("a1", "u1", "coach", { team: "U16B" }),
  asg("a2", "u1", "directorofsport"),
  asg("a3", "u1", "guardian", { active: false, revokedAt: "2026-03-12T08:00:00Z" }),
  asg("a4", "u1", "assistantcoach", { team: "1XI", validUntil: "2026-06-30" }),
  asg("a5", "u2", "coach", { team: "U14A" }),
  asg("a6", "u3", "schooladmin"),
  asg("a7", "u4", "player", { team: "1XI" }),
  asg("a8", "u4", "selfaccess"),
];

group("Each person, with every role they hold");
{
  const people = peopleWithRoles(users, assignments, TODAY);
  const sarah = people.find((p) => p.id === "u1");
  ok("one entry per account", people.length === users.length);
  ok("Sarah holds four appointments, all shown", sarah.roles.length === 4, sarah.roles.map((r) => r.role).join(","));
  ok("...the live ones first, the ended last", sarah.roles.map((r) => r.state).join(",") === "live,live,ended,ended", sarah.roles.map((r) => r.state).join(","));
  ok("...a coach of U16B keeps her side", sarah.roles.find((r) => r.role === "coach").team === "U16B");
  ok("...the withdrawn one says the day it was withdrawn", sarah.roles.find((r) => r.role === "guardian").endedOn === "2026-03-12");
  ok("...the dated-out one says the day it was dated out", sarah.roles.find((r) => r.role === "assistantcoach").endedOn === "2026-06-30");
  ok("two accounts of one name stay two (by id, not name)", people.filter((p) => p.name === "T Ndlovu").length === 2
     && people.find((p) => p.id === "u2").roles[0].role === "coach" && people.find((p) => p.id === "u3").roles[0].role === "schooladmin");
  ok("a pupil holds the team role and his own record", people.find((p) => p.id === "u4").roles.map((r) => r.role).sort().join() === "player,selfaccess");
  ok("an account the assignments say nothing about keeps the role it was opened with, live",
     JSON.stringify(people.find((p) => p.id === "u5").roles.map((r) => [r.role, r.state])) === '[["spectator","live"]]');
  ok("with no assignments read at all, every account still shows one role",
     peopleWithRoles(users, [], TODAY).every((p) => p.roles.length === 1));
  ok("liveRoles leaves out the ended", liveRoles(sarah).length === 2);
}

group("The filters look across all of a person's roles");
{
  const people = peopleWithRoles(users, assignments, TODAY);
  const label = (r) => ({ directorofsport: "Director of Sport", assistantcoach: "Assistant Coach" }[r] ?? r);
  const who = (f) => people.filter((p) => matchesPerson(p, f, { label })).map((p) => p.id).join(",");
  ok("by a second role, not just the first", who({ role: "directorofsport" }) === "u1");
  ok("by a role that has ended", who({ role: "guardian" }) === "u1");
  ok("by status", who({ status: "inactive" }) === "u5");
  ok("search finds the words on screen, not the code", who({ q: "director of sport" }) === "u1");
  ok("search finds a side", who({ q: "u14a" }) === "u2");
  ok("search finds an email", who({ q: "pillay@" }) === "u4");
  ok("filters combine", who({ role: "coach", status: "active", q: "u16b" }) === "u1");
  ok("nothing matches nothing", who({ q: "zzzz" }) === "");
}

group("Disable or Enable is offered only where db/81's rule would allow it (account lifecycle D2)");
{
  // Two schools; the office (registrar) at s1, the director of sport at s1,
  // the owner's key and the platform account belonging to no school.
  const S1 = "s1", S2 = "s2";
  const me = (id, ...as) => ({ user: { id }, assignments: as.map(([role, school]) => ({ role, school })) });
  const office = me("off", ["schooladmin", S1]);
  const dos = me("dos", ["directorofsport", S1]);
  const coach = me("co", ["coach", S1]);
  const owner = me("own", ["superadmin", null]);
  const platform = me("plat", ["platformadmin", null]);
  const role = (r, school = S1, state = "live") => ({ key: `${r}-${school}`, role: r, school, state });
  const person = (id, roles, { school = S1, status = "active" } = {}) => ({ id, name: id, school, status, roles });

  const coachP = person("c1", [role("coach")]);
  const parent = person("g1", [role("guardian")]);
  const pupil = person("p1", [role("player"), role("selfaccess")]);
  const principal = person("pr", [role("principal")]);
  const dso = person("ds", [role("dso")]);
  const physio = person("ph", [role("medical")]);
  const twoSchools = person("x2", [role("coach"), role("guardian", S2)]);
  const plat = person("pa", [role("platformadmin", null)], { school: null });

  ok("the office may disable a coach, a parent and a pupil (selfaccess with player)",
     accountAction(coachP, office) === "disable" && accountAction(parent, office) === "disable" && accountAction(pupil, office) === "disable");
  ok("...a disabled one is offered Enable instead", accountAction({ ...coachP, status: "inactive" }, office) === "enable");
  ok("...but never its principal, its DSO or its physio", [principal, dso, physio].every((p) => accountAction(p, office) === null));
  ok("...nor somebody who holds a role at a second school", accountAction(twoSchools, office) === null);
  // Edit name (db/203): the same terms, and never on a pupil's account, now or before.
  ok("the office is offered Edit name on a coach, a parent and a disabled coach",
     [coachP, parent, { ...coachP, status: "inactive" }].every((p) => mayRename(p, office)));
  ok("...not on a pupil, a former pupil, a boy with an adult's role, or a pupil's bare account",
     [pupil, person("fp", [role("player", S1, "ended"), role("coach")]), { ...coachP, player: "pl1" }, { ...person("q", []), role: "player" }].every((p) => !mayRename(p, office)));
  ok("...nor on its principal, its DSO, its physio, somebody at a second school, or itself",
     [principal, dso, physio, twoSchools, person("off", [role("schooladmin")])].every((p) => !mayRename(p, office)));
  ok("a coach and the platform administrator are offered it on nobody; the owner's key on a principal",
     ![coachP, parent, principal].some((p) => mayRename(p, coach) || mayRename(p, platform)) && mayRename(principal, owner));
  // Kameel, 23 Dec 2026: the principal corrects his own school's senior staff.
  const head = me("head", ["principal", S1]);
  const held = (r, ...more) => person(`h-${r}`, [role(r), ...more]);
  ok("the principal is offered it on his school's DSO, director, office, finance officer and physio",
     ["dso", "directorofsport", "schooladmin", "finance", "medical", "sportsadmin"].every((r) => mayRename(held(r), head)) && mayRename(held("dso", role("coach")), head));
  ok("...not on a coach, a parent, a pupil, a pupil who holds a senior role, himself or another principal",
     [coachP, parent, pupil, held("finance", role("player", S1, "ended")), person("head", [role("principal")]), principal, held("dso", role("principal"))].every((p) => !mayRename(p, head)));
  ok("...nor on a role at a second school, a platform account, another school's staff, or one whose senior role has ended",
     [held("dso", role("coach", S2)), held("finance", role("platformadmin", null)), person("w2", [role("dso", S2)], { school: S2 }), person("e", [role("dso", S1, "ended"), role("coach")])]
       .every((p) => !mayRename(p, head)));
  ok("...nor to a support session standing in for him, or a principal who is the platform's",
     ![{ user: { id: "s" }, assignments: [{ role: "principal", school: S1, expiresAt: "2026-12-23T12:00:00Z" }] }, me("b", ["principal", S1], ["platformadmin", null])].some((m) => mayRename(dso, m)));
  // Kameel, 23 Dec 2026: "The school's principal, as well as you" (db/204).
  const off = (p) => ({ ...p, status: "inactive" });
  ok("the principal is offered Disable on his school's office and director of sport, one who also coaches here too",
     [held("schooladmin"), held("directorofsport"), held("schooladmin", role("coach"))].every((p) => accountAction(p, head) === "disable" && disableIsOneWay(p, head)));
  ok("...never Enable", [held("schooladmin"), held("directorofsport")].every((p) => accountAction(off(p), head) === null && !disableIsOneWay(off(p), head)));
  ok("...nor anything on the DSO, the physio, a coach, another principal or himself",
     [dso, physio, coachP, principal, held("schooladmin", role("dso")), held("schooladmin", role("principal")), person("head", [role("schooladmin")])].every((p) => accountAction(p, head) === null));
  ok("...nor on an office account that is also a parent or a scorer here, or holds a role at a second school or the platform's",
     [role("guardian"), role("scorer"), role("coach", S2), role("platformadmin", null)].every((r) => accountAction(held("schooladmin", r), head) === null));
  ok("...nor to a support session standing in for him, a principal who is the platform's, or another school's",
     ![{ user: { id: "s" }, assignments: [{ role: "principal", school: S1, expiresAt: "2026-12-23T12:00:00Z" }] }, me("b", ["principal", S1], ["platformadmin", null]), me("w", ["principal", S2])]
       .some((m) => accountAction(held("schooladmin"), m) !== null));
  ok("the office's own Disable is not one-way: it may enable again", !disableIsOneWay(coachP, office));
  ok("...nor an account at another school", accountAction(person("w1", [role("coach", S2)], { school: S2 }), office) === null);
  ok("...nor its own account (cannot_disable_yourself)", accountAction(person("off", [role("schooladmin")]), office) === null);
  ok("a paused role still counts; an ended or upcoming one does not",
     accountAction(person("q1", [role("coach"), role("medical", S1, "paused")]), office) === null
     && accountAction(person("q2", [role("coach"), role("medical", S1, "ended"), role("principal", S1, "upcoming")]), office) === "disable");
  ok("the director of sport may disable the physio she appoints, not a parent she cannot",
     accountAction(physio, dos) === "disable" && accountAction(parent, dos) === null);
  ok("a coach (no user.invite) is offered nothing", [coachP, parent, pupil].every((p) => accountAction(p, coach) === null));
  ok("a platform-wide account: the owner's key only", accountAction(plat, owner) === "disable" && accountAction(plat, office) === null
     && accountAction(plat, platform) === null);
  ok("the platform account (no user.invite) gains no school authority (db/86)", accountAction(coachP, platform) === null);
  ok("the owner's key reaches a school's account from no school", accountAction(principal, owner) === "disable");
  ok("signed out (no profile), nothing", accountAction(coachP, null) === null);
}

group("Disable and Enable, drawn and posted");
{
  const p = { id: "c1", name: "C Example" };
  const closed = renderToStaticMarkup(h(AccountButton, { person: p, action: "disable" }));
  ok("Disable account is a 44px button naming whose account", /Disable account/.test(closed) && /min-height:44px/.test(closed)
     && /aria-label="Disable C Example&#x27;s account"/.test(closed), closed);
  const enableBtn = renderToStaticMarkup(h(AccountButton, { person: p, action: "enable" }));
  ok("Enable account, for a disabled one, a 44px button that opens its own confirmation (slice 2: it asks why)",
     /Enable account/.test(enableBtn) && /min-height:44px/.test(enableBtn) && /data-testid="account-enable-c1"/.test(enableBtn)
     && !/account-enable-form/.test(enableBtn));
  ok("nothing for an action of null", renderToStaticMarkup(h(AccountButton, { person: p, action: null })) === "");
  const base = { name: "C Example", busy: false, refusal: "", reason: "", onReason: () => {}, onConfirm: () => {}, onCancel: () => {} };
  const form = renderToStaticMarkup(h(DisableConfirm, base));
  ok("the confirmation says every device is signed out now, and the roles stay",
     /signs C Example out of every device now and stops them signing in\. Their roles stay\./.test(form), form);
  ok("...with two 44px buttons, the safe one first and focused, the destructive one not the default",
     (form.match(/min-height:44px/g) ?? []).length === 2 && form.indexOf("Keep it active") < form.indexOf("Disable account")
     && /autofocus=""[^>]*>Keep it active|data-testid="account-disable-cancel"[^>]*autofocus/i.test(form.replace(/\n/g, "")), form);
  ok("...nothing under 12px in it", ![...form.matchAll(/font-size:(\d+)px/g)].some((m) => Number(m[1]) < 12));
  ok("...a reason field, labelled, 64px tall, 16px text, that says the person is not told",
     /data-testid="account-reason"/.test(form) && /<label[^>]*>Why\? \(the school&#x27;s record; they are not told\)<\/label>/.test(form)
     && /min-height:64px/.test(form) && /font-size:16px/.test(form));
  ok("...and Disable account waits for a reason", /data-testid="account-disable-confirm"[^>]*disabled=""|disabled=""[^>]*data-testid="account-disable-confirm"/.test(form));
  const ready = renderToStaticMarkup(h(DisableConfirm, { ...base, reason: "Phone lost at the away fixture" }));
  ok("...offered once the reason will do", !/disabled=""[^>]*data-testid="account-disable-confirm"|data-testid="account-disable-confirm"[^>]*disabled=""/.test(ready));
  const refused = renderToStaticMarkup(h(DisableConfirm, { ...base, refusal: "You cannot do this for that account. The school office that enrolled them can." }));
  ok("a refusal is said in words, as an alert", /role="alert"[^>]*>You cannot do this for that account\./.test(refused));

  // The preview, drawn: lines in words; a refused one stops the act.
  const lines = previewLines({ active: true, sessions: 2, padCredentials: 1, scoringTokens: ["Hilton College 1XI v Kearsney 1XI · 10 Oct 2026"],
                               duties: 3, lifts: 1, children: 2 });
  ok("the preview's lines: the token by its fixture, the phone, the duties, the lift, the children, the devices",
     lines.length === 6 && /^Holds the scoring token for Hilton College 1XI v Kearsney 1XI · 10 Oct 2026, live now\./.test(lines[0])
     && /^1 phone can still score without signing in; disabling ends it\.$/.test(lines[1])
     && /^3 match-day duties this fortnight/.test(lines[2]) && /^1 lift offered this fortnight; .*Nothing is cancelled by this/.test(lines[3])
     && /^Linked to 2 children at this school\. The links stay/.test(lines[4]) && /^2 devices signed in; all are signed out now\.$/.test(lines[5]), lines.join(" | "));
  const quiet = previewLines({ active: true, sessions: 0, padCredentials: 0, scoringTokens: [], duties: 0, lifts: 0, children: 0 });
  ok("...an account with nothing open says so", quiet.length === 2 && /no device/.test(quiet[0]) && /^Nothing else is open/.test(quiet[1]), quiet.join(" | "));
  // db/204: the boys nobody else could answer for, first and by name.
  const only = previewLines({ active: true, sessions: 0, padCredentials: 0, scoringTokens: [], duties: 0, lifts: 0, children: 3,
    onlyParentFor: [{ name: "K Verify", otherOff: false }, { name: "T Verify", otherOff: true }, { name: null, otherOff: false }] }, "S Parent");
  ok("an account that is a boy's only parent says so first, by name",
     only[0] === "S Parent is the only parent linked to K Verify. While this account is off, nobody can answer for him.", only[0]);
  ok("...one whose other parent is switched off already is said as that, and one the reader may not read is not named",
     /^Every other parent linked to T Verify is already switched off\. .*nobody can answer for him\.$/.test(only[1]) && /only parent linked to a pupil here\./.test(only[2]), only.join(" | "));
  ok("the principal's sheet says who switches it back on",
     /Only SCRBRD can switch this account back on\./.test(renderToStaticMarkup(h(DisableConfirm, { ...base, oneWay: true }))) && !/Only SCRBRD/.test(form));
  ok("...and never a child's name in the counts", !lines.some((l) => /Pillay|Whitfield|Dlamini/.test(l)));
  const withPreview = renderToStaticMarkup(h(DisableConfirm, { ...base, preview: { lines } }));
  ok("the sheet lists them above the reason", /data-testid="account-preview"/.test(withPreview)
     && withPreview.indexOf("account-preview") < withPreview.indexOf("account-reason") && (withPreview.match(/<li>/g) ?? []).length === 6);
  ok("...reading, it says so", /data-testid="account-preview-loading"[^>]*>Reading what this account has open/.test(
     renderToStaticMarkup(h(DisableConfirm, { ...base, preview: { loading: true } }))));
  const blocked = renderToStaticMarkup(h(DisableConfirm, { ...base, preview: { refused: true, words: "Also holds roles at another school. This account cannot be disabled from here." } }));
  ok("a refused preview is said before the tap, and the act is not offered",
     /role="alert"[^>]*>Also holds roles at another school\./.test(blocked) && !/account-disable-confirm/.test(blocked)
     && !/account-reason/.test(blocked) && /account-disable-cancel/.test(blocked));
  const unread = renderToStaticMarkup(h(DisableConfirm, { ...base, preview: { refused: false, words: ACCOUNT_WORDS.preview_unreachable } }));
  ok("an unanswered preview is said, and the act still offered", /could not be read just now/.test(unread) && /account-disable-confirm/.test(unread));
  const en = renderToStaticMarkup(h(AccountSheet, { ...base, mode: "enable" }));
  ok("the enable confirmation: signs nobody in, tells them, not why; a reason; Keep it disabled first and focused; no preview",
     /data-testid="account-enable-form"/.test(en) && /can sign in again; each device signs in afresh\. They are told the account was re-enabled, not why\./.test(en)
     && /account-reason/.test(en) && en.indexOf("Keep it disabled") < en.indexOf("Enable account") && /autofocus/i.test(en)
     && !/account-preview/.test(en) && (en.match(/min-height:44px/g) ?? []).length === 2
     && ![...en.matchAll(/font-size:(\d+)px/g)].some((m) => Number(m[1]) < 12));

  ok("a reason of nine characters is not enough; ten is", !!reasonProblem(" too short ") && reasonProblem("Phone lost") === null);
  const calls = [];
  const yes = async (url, opts) => { calls.push([url, opts?.method, opts?.body]); return { ok: true, active: url.endsWith("/enable") }; };
  const d = await setAccountActive("c1", false, "  Phone lost at the away fixture ", yes);
  const e = await setAccountActive("c1", true, "Phone recovered by the coach", yes);
  ok("disable posts { reason } to /api/auth/users/:id/disable, enable to /enable, the reason trimmed",
     calls[0][0] === "/api/auth/users/c1/disable" && calls[1][0] === "/api/auth/users/c1/enable" && calls.every((c) => c[1] === "POST")
     && calls[0][2]?.reason === "Phone lost at the away fixture" && calls[1][2]?.reason === "Phone recovered by the coach");
  ok("...and answers what the server says the account now is", d.ok && d.active === false && e.ok && e.active === true);
  const short = await setAccountActive("c1", false, "lost", yes);
  ok("a short reason is refused here, in words, and nothing is posted",
     !short.ok && short.code === "reason_required" && short.words === ACCOUNT_WORDS.reason_required && calls.length === 2);
  const no = await setAccountActive("pr", false, "Phone lost at the away fixture", async () => { throw Object.assign(new Error("x"), { status: 403, code: "not_permitted", detail: "You cannot do this for that account. The school office that enrolled them can." }); });
  ok("a refusal carries the server's sentence", !no.ok && no.code === "not_permitted" && /school office that enrolled them/.test(no.words));
  ok("cannot_disable_yourself and an unanswered post have words too",
     accountRefusalWords({ status: 403, detail: "You cannot disable or enable your own account. Ask a colleague at the office." }).startsWith("You cannot disable")
     && accountRefusalWords(new TypeError("fetch failed")) === ACCOUNT_WORDS.unreachable);
  ok("reason_required with no sentence still has words", accountRefusalWords({ status: 422, code: "reason_required" }) === ACCOUNT_WORDS.reason_required);
  ok("a dead session is told \"You were signed out. Sign in again.\" (D21)",
     accountRefusalWords({ status: 401, code: "session_revoked" }) === "You were signed out. Sign in again.");

  const got = [];
  const pv = await loadPreview("c1", async (url) => { got.push(url); return { active: true, sessions: 1 }; });
  ok("the preview reads GET /api/auth/users/:id/preview", got[0] === "/api/auth/users/c1/preview" && pv.ok && pv.preview.sessions === 1);
  const pr = await loadPreview("s7", async () => { throw Object.assign(new Error("x"), { status: 403, code: "other_school", detail: "Also holds roles at another school. This account cannot be disabled from here." }); });
  ok("...a refused preview is a refusal, in the server's words", !pr.ok && pr.refused && /another school/.test(pr.words));
  const gone = await loadPreview("c1", async () => { throw new TypeError("fetch failed"); });
  ok("...an unanswered one is not", !gone.ok && !gone.refused && gone.words === ACCOUNT_WORDS.preview_unreachable);
}

group("Signed out: the seeded directory, and nothing that writes");
{
  await (await import("../src/rbac/index.js")).loadDemo();   // its people, fetched as the sign-in page does
  const out = renderToStaticMarkup(h(PeoplePanel, { role: "superadmin", players: [], onDirectoryChanged: () => {} }));
  const rows = (out.match(/data-testid="person-row-/g) ?? []).length;
  ok("the seeded people are listed", rows >= 10, rows);
  ok("...each with a role chip", (out.match(/data-testid="role-chip"/g) ?? []).length >= rows);
  ok("no Add user", !/Add user/.test(out));
  ok("no Add role", !/Add role|Add a role/.test(out));
  ok("the 'coming' line is gone: disabling is real now", !/Suspending an account is coming/.test(out) && !/people-coming/.test(out));
  ok("no Disable or Enable signed out (db/85 is a write)", !/Disable account|Enable account|account-disable-|account-enable-/.test(out));
  ok("no Edit name signed out (db/203 is a write)", !/Edit name|data-testid="account-name-/.test(out));
  ok("no End role signed out (db/77 is a write)", !/data-testid="end-role"/.test(out));
  ok("it says it is the demonstration", /demonstration directory/.test(out));
  ok("no Edit, Promote, Suspend or Delete", !/>(Edit|Promote|Suspend|Delete|Restore)</.test(out));
}

group("Correcting an adult's name: the current name, what will change, then Save (db/203)");
{
  const draw = (p) => renderToStaticMarkup(h(RenameSheet, { person: { id: "u1", name: "P Moodly" }, typed: "", reason: "", ...p }));
  const RECORD = { name: "P Moodly", sheets: 1 };
  const same = draw({ record: RECORD, typed: "P Moodly" });
  ok("it opens on the name on record, with nothing to change and Save waiting", /Name on record: <strong[^>]*>P Moodly</.test(same)
     && !/account-name-changes/.test(same) && /data-testid="account-name-save"[^>]*disabled/.test(same));
  const next = draw({ record: RECORD, typed: " P  Moodley " });
  ok("a new name says what will change before Save", next.indexOf("P Moodly") < next.indexOf("account-name-changes")
     && next.indexOf("account-name-changes") < next.indexOf("account-name-save") && !/data-testid="account-name-save"[^>]*disabled/.test(next));
  const lines = renameLines({ was: "P Moodly", name: "P Moodley", sheets: 1 }).join(" ");
  ok("...the sheets to come, what stays as written, and that they are told", /One match sheet still to be played changes too/.test(lines)
     && /Matches already started or finished, signed forms and past records keep the old name/.test(lines) && /They are told/.test(lines) && /audit log/.test(lines));
  ok("...no sheet, no line about one", !/match sheet/.test(renameLines({ was: "a", name: "b", sheets: 0 }).join(" ")));
  const bad = draw({ record: RECORD, typed: "P Moodley 2" });
  ok("a digit is refused in words beside the field, with no Save", /role="alert"[^>]*>Use letters/.test(bad) && /aria-invalid="true"/.test(bad)
     && /data-testid="account-name-save"[^>]*disabled/.test(bad) && nameProblem("P") === null && !renameReady("P", "P Moodly"));
  const twice = (reason) => draw({ record: RECORD, typed: "P Moodley", needsWhy: true, reason, refusal: "There is already a P Moodley here. Say why, and save again." });
  ok("another adult's name: said in words, the reason asked for, and Save waits for one", /There is already a P Moodley here\. Say why/.test(twice(" "))
     && !/optional/.test(twice("")) && /data-testid="account-name-save"[^>]*disabled/.test(twice(" "))
     && !/data-testid="account-name-save"[^>]*disabled/.test(twice("His son")));
  ok("nobody is said to read the reason, only that it is kept", /Why\? \(optional; kept on record; they are not shown it\)/.test(next) && !/office reads/.test(next));
  const no = draw({ record: { words: "They also hold a role at another school." }, typed: "" });
  ok("a refusal is shown as it comes, with nothing to type and only Close", /They also hold a role at another school\./.test(no)
     && !/account-name-input|account-name-save/.test(no) && />Close</.test(no));
  ok("a refusal without words is still a sentence, never a code", [{ code: "x", status: 500 }, { status: 401 }, {}].every((e) => /[a-z] .*\.$/.test(renameRefusalWords(e))));
  ok("afterwards the list says both names, and if they could not be told", /^Changed P Moodly to P Moodley\. They have been told\.$/.test(renamedWords({ name: "P Moodley", was: "P Moodly", told: true }))
     && /could not be told/.test(renamedWords({ name: "b", was: "a", told: false })));
}

group("The role picker offers what the caller may grant, and no more");
{
  const picks = (role) => {
    const out = renderToStaticMarkup(h(EnrolModal, { role, players: [], onClose: () => {}, onEnrolled: () => {} }));
    const sel = /data-testid="enrol-role"[^>]*>(.*?)<\/select>/s.exec(out)?.[1] ?? "";
    return [...sel.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]).filter(Boolean);
  };
  const office = picks("schooladmin");
  ok("the school office is offered exactly its grant list", JSON.stringify([...office].sort()) === JSON.stringify([...GRANTABLE_ROLES.schooladmin].sort()), office.join(","));
  ok("...and not the clinical or commercial roles it is kept from",
     !office.some((r) => ["medical", "finance", "sponsorship", "principal", "directorofsport", "superadmin", "platformadmin"].includes(r)));
  const head = picks("principal");
  ok("the principal is offered the clinical ones the office is not", head.includes("medical") && head.includes("finance"));
  ok("a role with no grant list is offered nothing", picks("coach").length === 0 && grantableFor("coach").length === 0);
}

group("A pupil's account and code are the office's (db/122 §1d)");
{
  const draw = (role, extra = {}) => renderToStaticMarkup(h(EnrolModal, { role, players: [], onClose: () => {}, onEnrolled: () => {}, ...extra }));
  const dos = draw("directorofsport", { initial: { role: "player" } });
  ok("the director of sport opening a pupil's account is told the office does it",
     /data-testid="enrol-pupil-office"/.test(dos) && /school office enrols pupils/.test(dos));
  ok("...is offered no code for it, and cannot send it",
     !/data-testid="enrol-code"/.test(dos) && /data-testid="enrol-submit"[^>]*disabled/.test(dos));
  const office = draw("schooladmin", { initial: { role: "player" } });
  ok("the office is not told so, and keeps the code", !/enrol-pupil-office/.test(office) && /data-testid="enrol-code"/.test(office));
  const adult = draw("directorofsport", { initial: { role: "coach" } });
  ok("an adult's enrolment by the director keeps its code", !/enrol-pupil-office/.test(adult) && /data-testid="enrol-code"/.test(adult));
  const byId = draw("directorofsport", { fixed: { userId: "88888888-0000-0000-0000-000000000009", name: "R Pillay", email: null, school: "s" } });
  ok("a role added by id to an account whose address she was not given offers no code",
     /enrol-email-withheld/.test(byId) && !/data-testid="enrol-code"/.test(byId) && /office&#x27;s to issue|office's to issue/.test(byId));
  ok("office_only is said in words, naming the office", /school office or the principal/.test(enrolWords("office_only")));
}

group("A refusal is said in words");
{
  ok("a known code has its sentence", enrolWords("not_permitted") === ENROL_MESSAGE.not_permitted && /may not/.test(enrolWords("not_permitted")));
  const unknown = enrolWords("check_violation");
  ok("an unknown code is still a sentence, and not the code", /not saved/.test(unknown) && !/check_violation/.test(unknown), unknown);
  ok("no message is a bare code", Object.values(ENROL_MESSAGE).every((m) => /\s/.test(m) && /[.]$/.test(m)));
  // db/86: the server's refusal of a platform role at a school, in words.
  ok("a platform role at a school is refused in words", enrolWords("platform_role_needs_no_school")
     === "That role belongs to no school, so it cannot be given at one.");
  // db/198 (Kameel, 17 Dec 2026): a guardian signs in with her own Google account.
  const g = enrolWords("guardian_signs_in_with_google");
  ok("a parent's code is refused in words that say what she does instead",
     /Google/.test(g) && /family list/.test(g) && /request/.test(g) && /coach/.test(g) && !/guardian_signs_in_with_google/.test(g), g);
}

group("A parent is offered no code (db/198)");
{
  const draw = (role, extra = {}) => renderToStaticMarkup(h(EnrolModal, { role, players: [], onClose: () => {}, onEnrolled: () => {}, ...extra }));
  const parent = draw("schooladmin", { initial: { role: "guardian" } });
  ok("the office enrolling a parent is not offered a code", !/data-testid="enrol-code"/.test(parent), parent.slice(0, 300));
  ok("...and is told why, and what the parent does instead", /data-testid="enrol-guardian-no-code"/.test(parent) && /Google/.test(parent));
  const coach = draw("schooladmin", { initial: { role: "coach" } });
  ok("a coach's enrolment still offers one", /data-testid="enrol-code"/.test(coach) && !/enrol-guardian-no-code/.test(coach));
}

group("The tabs a person has are the capabilities they hold");
{
  const tabsOf = (role) => {
    const out = renderToStaticMarkup(h(ManagementView, { role, onDirectoryChanged: () => {} }));
    return { out, tabs: [...out.matchAll(/data-testid="mgmt-tab-([a-z]+)"/g)].map((m) => m[1]) };
  };
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  ok("a groundskeeper has Ground tasks and nothing else", eq(tabsOf("facilities").tabs, ["grounds"]), tabsOf("facilities").tabs);
  // The prototype's Squad and Fixtures tabs changed nothing and are gone (2 Dec 2026).
  ok("a coach has no tab here: the prototype's Squad and Fixtures tabs are gone", eq(tabsOf("coach").tabs, []), tabsOf("coach").tabs);
  ok("a principal — who may assign roles, read the audit and decide Colours — has Users, Audit log and Colours, not the coach's squad",
     eq(tabsOf("principal").tabs, ["users", "audit", "colours"]), tabsOf("principal").tabs);
  ok("a director of sport has the Users tab her capability earns, and is on it", eq(tabsOf("directorofsport").tabs, ["users", "invites", "broadcast", "audit", "grounds", "colours"]) && /data-testid="people-panel"/.test(tabsOf("directorofsport").out), tabsOf("directorofsport").tabs);
  ok("a school admin has every tab but Broadcast, which she does not hold (Colours to read: D8)", eq(tabsOf("schooladmin").tabs, ["users", "invites", "audit", "grounds", "colours"]), tabsOf("schooladmin").tabs);
  ok("reading the people (user.read) is not the audit log (audit.read): a bursar has neither tab", eq(tabsOf("finance").tabs, []), tabsOf("finance").tabs);
  ok("a role with none of these is told so, and drawn no tab", eq(tabsOf("spectator").tabs, []) && /Nothing on this screen is yours to manage/.test(tabsOf("spectator").out));
  ok("the screen opens on the first tab a person has — a groundskeeper is not shown the directory", !/people-panel/.test(tabsOf("facilities").out));
  // The audit log: holders of audit.read; signed out (as this render is), one
  // plain line asking for a sign-in and nothing else (db/79). The demo directory
  // (the Users tab) legitimately names Hendricks and Khumalo, so what is
  // checked is the invented ENTRIES, on the tab that used to carry them.
  const audit = tabsOf("dso");
  ok("a holder of audit.read and nothing else has the Audit log tab, opened on it", eq(audit.tabs, ["audit"]), audit.tabs);
  ok("...which, signed out, asks for a sign-in and lists nothing", /Sign in to see the audit log\./.test(audit.out)
     && !/data-testid="audit-row"/.test(audit.out) && !/The audit log is coming/.test(audit.out));
  const invented = /Updated fixture|Added training session|role changed|scorecard submitted|Medical clearance|New user created|Coaching Asst|Pretorius/;
  ok("none of the invented audit entries is anywhere", ["superadmin", "directorofsport", "facilities", "schooladmin", "dso"].every((r) => !invented.test(tabsOf(r).out)));
  const gk = tabsOf("facilities").out;
  ok("...nor the invented ground tasks, on the groundskeeper's own tab", !/Irrigation|Roll and mark|Outfield mowing|Mzimba|Hadebe|Prepare Main Oval/.test(gk) && /data-testid="ground-duties/.test(gk), gk.slice(0, 200));
  ok("...whose duties are the fixtures at the grounds, and no fake New Task button", /Fixtures at your grounds/.test(gk) && !/New Task/.test(gk));
}

group("One account list: Settings' People draws this list, with what its table had");
{
  const src = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
  const settings = src("../src/views/SettingsView.jsx");
  const tab = settings.slice(settings.indexOf("function PeopleTab("), settings.indexOf("//  ROLES — what each role may do"));
  ok("School → People draws PeoplePanel, the list Access → Users draws", /<PeoplePanel\b/.test(tab) && /from "\.\/people\.jsx"/.test(settings));
  ok("...without its own Add user: the screen's Enrol a person links a roster record", /showAddUser=\{false\}/.test(tab) && /data-testid="enrol-person"/.test(tab));
  ok("...and the second, one-role-each table is gone", !/<table/.test(tab) && !/Search accounts/.test(tab) && !/use Management → Users/.test(settings));
  ok("Access → Users still draws the same list", /<PeoplePanel role=\{role\}/.test(src("../src/views/ManagementView.jsx")));

  const adult = { id: "a", email: "coach@example.invalid", school: "s1" };
  const pupil = { id: "p", email: null, school: "s1" };
  const as = (/** @type {string} */ role, school = "s1", id = "me") => ({ user: { id }, assignments: [{ role, school }] });
  const office = as("schooladmin"), held = (/** @type {string} */ role, state = "live") => ({ ...adult, roles: [{ role, state, school: "s1" }] });
  ok("Sign-in code: signed in, may issue codes, and an email given", mayIssueCode(adult, { live: true, me: office }) === true);
  ok("...not on a pupil's row drawn without his email (db/118, db/122 §1d)", mayIssueCode(pupil, { live: true, me: office }) === false);
  ok("...not signed out (the demonstration)", mayIssueCode(adult, { live: false, me: office }) === false);
  ok("...not for a reader who may not issue codes", mayIssueCode(adult, { live: true, me: as("principal") }) === false);
  ok("...not on his own row (nobody issues himself a code)", mayIssueCode(adult, { live: true, me: as("schooladmin", "s1", "a") }) === false);
  ok("...not on a guardian's row: she signs in with Google (db/198)", mayIssueCode(held("guardian"), { live: true, me: office }) === false);
  const dos = as("directorofsport");
  ok("...a director: on a coach he could appoint, not on a spectator he could not (login_code_issue() asks the same)",
     mayIssueCode(held("coach"), { live: true, me: dos }) === true && mayIssueCode(held("spectator"), { live: true, me: dos }) === false
     && mayIssueCode(held("spectator"), { live: true, me: office }) === true);
  ok("...nor on an account that is switched off, nor at another school",
     mayIssueCode({ ...held("coach"), status: "inactive" }, { live: true, me: office }) === false && mayIssueCode(held("coach"), { live: true, me: as("schooladmin", "s2") }) === false);
  const box = (issued) => renderToStaticMarkup(h(IssuedCodeModal, { issued, onClose() {} })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const no = box({ code: null, refused: true, name: "Ann Parent", error: ENROL_MESSAGE.guardian_signs_in_with_google });
  ok("a refused code says it was refused, to whom and why, and never that an account was opened",
     /No sign-in code issued/.test(no) && /Ann Parent was not given a code\. A parent or guardian signs in with their own Google account/.test(no) && !/Account opened|now has an account/.test(no), no);
  ok("...an account just opened with no code still says it was opened", /Account opened/.test(box({ code: null, name: "Ann", error: "x" })));
  ok("the principal may give roles and issues no codes; the office may", !roleGrants("principal", "user.invite") && roleGrants("principal", "user.role.assign") && roleGrants("schooladmin", "user.invite"));

  const names = new Map([["s1", "Hilton"], ["s2", "Westville"]]);
  ok("the school's name is shown when the list spans two schools", schoolLabel(users[0], users, names) === "Hilton" && schoolLabel(users[2], users, names) === "Westville");
  ok("...and not when it is one school's list", schoolLabel(users[0], users.filter((u) => u.school === "s1"), names) === null);
  ok("...nor for an account with no school", schoolLabel({ school: null }, users, names) === null);

  const out = renderToStaticMarkup(h(PeoplePanel, { role: "superadmin", players: [], showAddUser: false, refresh: 3 }));
  ok("drawn with showAddUser false and a refresh, it still lists the people", (out.match(/data-testid="person-row-/g) ?? []).length >= 10);
  ok("...with no Sign-in code signed out", !/issue-code-/.test(out));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
