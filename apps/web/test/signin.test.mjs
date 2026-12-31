/**
 * Signing in with Google and joining a school: the screens' state handling
 * (SCRBRD-140 phase 1; docs/design/SCRBRD-140_signup_and_school_linking.md).
 *
 *   - THE EXCHANGE: every answer POST /api/auth/firebase gives (a token for a
 *     signed-in, new and linked account; claim_required; a revoked or inactive
 *     account; the verifier's refusals; 429; 503 with the office-code fallback;
 *     no answer at all) becomes the one state the sign-in screen draws, and
 *     every refusal has a sentence. claim_required says nothing about what the
 *     account holds.
 *   - GOOGLE'S SIDE: the config comes from the environment only, a build
 *     without it has no Google; Firebase's errors have our words; the SDK is a
 *     dynamic import, never a static one; no key is written in the file.
 *   - THE PRIVACY PARAGRAPH on the sign-in screen is the one Kameel signed.
 *   - JOINING A SCHOOL: every kind ends in a request and never a role, or in
 *     something that opens nothing (a follow, Q10; a pupil's claim, Q3); a
 *     parent's child is free text that is never looked up; nothing on the
 *     screen says "found" or "not found"; a pupil under eighteen asks for no
 *     role, and his claim (db/168) promises nothing; the staff roles are ones
 *     the policy lets an office grant.
 *   - THE BASIC VIEW (db/168): his state in one true sentence, how long the
 *     account is kept, and none of the asking.
 *   - THE WAYS TO SIGN IN and THE CLAIMS LIST: what a row says, what a refusal
 *     is called, the screens as drawn.
 *
 *   node --import ./tools/register-jsx.mjs apps/web/test/signin.test.mjs
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { GRANTABLE_ROLES, SUBJECT_SCOPED_ROLES, SELF_REGISTRABLE_ROLES, SELF_REGISTRABLE_STAFF_ROLES } from "@scrbrd/policy/roles";
import { exchangeGoogle, exchangeState, EXCHANGE_WORDS, CLAIM_STEPS, CLAIM_MEANWHILE } from "../src/lib/signin.js";
import { googleConfig, signInConfig, googleFailure, GOOGLE_FAILURE_WORDS, addSignIn, authReady } from "../src/lib/google.js";
import { SIGNIN_NOTICE, SIGNIN_NOTICE_HOW, SIGNIN_NOTICE_SHORT, SIGNIN_NOTICE_TITLE } from "../src/lib/signinNotice.js";
import { ADDED_WAITS, FORM_ON_FILE, OFFICE_WITHDRAW, OWN_SIGNIN_REFUSALS, accountWords, formReady, heldWords, officeSigninWords, ownSigninWords, SIGNIN_ASK, signinAsked } from "../src/lib/ownSignin.js";
import {
  KINDS, STAFF_ROLES, WORK_ROLES, RELATIONSHIPS, JOIN_WORDS, NOTE_MAX, BORN_FIELD, buildRequest, bornField, familyWords, joinWords, parentNote, sentWords, spectatorAsk,
} from "../src/lib/joinSchool.js";
import {
  CLAIM_FORM, CLAIM_WORDS, OFFICE_INTRO, OFFICE_STATE_WORDS, OFFICE_WORDS, REMOVE_WORDS, buildClaim, claimWords, clearWords,
  dayWords, keepWords, officeWords, rosterMatches, stateWords,
} from "../src/lib/pupilClaim.js";
import { SigninNotice } from "../src/ui/signinNotice.jsx";
import { PupilBasic } from "../src/auth/PupilBasic.jsx";
import { PupilClaimRow } from "../src/views/pupilClaims.jsx";
import { describeSignIn, describeClaim, claimsToAnswer, isLastLive, ordered, signInWords, HOW_WORDS, CLAIM_DONE, CLAIM_WITHHELD } from "../src/lib/signins.js";
import { JoinSchool } from "../src/auth/NoSchool.jsx";
import { SignInRow } from "../src/views/signins.jsx";
import { ClaimRow, ClaimsPanel } from "../src/views/claims.jsx";
import { SignInsSheet } from "../src/views/accountsignins.jsx";
import { SIGN_IN_REFUSALS, OWN_PAGE_WAITING } from "../../../services/api/auth/signin-api.mjs";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 260)}` : ""); } };
const group = (t) => console.log("\n" + t);
const apiError = (status, code, detail) => Object.assign(new Error(code), { status, code, detail });
const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const FOUND = /\bnot found\b|\bfound\b|couldn.t find|could not find|no such (child|pupil|player|learner)|not on (the|our|a) (list|roll|register)|doesn.t exist|does not exist|isn.t on|is not on/i;

group("The exchange: each answer is one state");
{
  let a = exchangeState({ ok: true, body: { token: "t.k.n", outcome: "signed_in" } });
  ok("a signed-in account is a token", a.state === "token" && a.token === "t.k.n" && a.outcome === "signed_in", a);
  a = exchangeState({ ok: true, body: { token: "t.k.n", outcome: "new_account" } });
  ok("a new account is a token, and says so", a.state === "token" && a.outcome === "new_account", a);
  a = exchangeState({ ok: true, body: { token: "t.k.n", outcome: "linked" } });
  ok("an auto-linked stub is a token, and says so", a.state === "token" && a.outcome === "linked", a);
  a = exchangeState({ ok: true, body: { token: "t.k.n", outcome: "something else" } });
  ok("an outcome it does not know is read as a plain sign-in", a.state === "token" && a.outcome === "signed_in", a);
  a = exchangeState({ ok: true, body: { outcome: "signed_in" } });
  ok("a 200 with no token is not a sign-in", a.state === "refused", a);
  a = exchangeState({ ok: true, body: null });
  ok("...nor is an empty one", a.state === "refused", a);

  a = exchangeState({ ok: false, error: apiError(409, "claim_required") });
  ok("claim_required is its own state, with no token", a.state === "claim_required" && !("token" in a), a);
  ok("...whose words say who checks, and nothing of what the account holds",
     /the office, the principal or the director of sport/.test(EXCHANGE_WORDS.claim_required) && !/parent|child|pupil|player|guardian|coach|account of|belongs to/i.test(EXCHANGE_WORDS.claim_required + CLAIM_STEPS.join(" ")), EXCHANGE_WORDS.claim_required);
  ok("...and offers the code as the other way", CLAIM_STEPS.some((s) => /code/.test(s)), CLAIM_STEPS);

  a = exchangeState({ ok: false, error: apiError(401, "identity_revoked") });
  ok("a revoked Google account is refused in words", a.state === "refused" && a.code === "identity_revoked" && /removed/.test(a.words) && /code/.test(a.words), a);
  a = exchangeState({ ok: false, error: apiError(403, "account_inactive") });
  ok("an inactive account is refused in words", a.state === "refused" && a.code === "account_inactive" && /not active/.test(a.words), a);
  a = exchangeState({ ok: false, error: apiError(401, "email_unverified") });
  ok("an unverified email is refused in words", a.state === "refused" && /verified/.test(a.words), a);
  a = exchangeState({ ok: false, error: apiError(401, "missing_device") });
  ok("a missing device is refused in words", a.state === "refused" && /Reload/.test(a.words), a);
  for (const code of ["bad_signature", "bad_issuer", "bad_audience", "token_expired", "malformed_token", "bad_algorithm", "unknown_kid", "provider_not_allowed", "stale_sign_in"]) {
    const r = exchangeState({ ok: false, error: apiError(401, code) });
    ok(`the verifier's ${code} is a refusal with a sentence, not a code`, r.state === "refused" && /\s/.test(r.words) && !r.words.includes(code), r);
  }
  a = exchangeState({ ok: false, error: apiError(429, "rate_limited") });
  ok("429 is 'slow down', and offers the code", a.state === "slow_down" && /minute/.test(a.words) && /code/.test(a.words), a);
  a = exchangeState({ ok: false, error: apiError(503, "keys_unavailable") });
  ok("503 is 'use the code', in words", a.state === "use_code" && /code/.test(a.words) && /not available/.test(a.words), a);
  a = exchangeState({ ok: false, error: apiError(500, "internal_error") });
  ok("a 500 is the server being unreachable, not a refusal", a.state === "unreachable", a);
  a = exchangeState({ ok: false, error: new TypeError("Failed to fetch") });
  ok("no answer at all is unreachable", a.state === "unreachable" && /Check your connection/.test(a.words), a);
  a = exchangeState({ ok: false, error: apiError(400, "refused") });
  ok("a code nobody has words for still says something", a.state === "refused" && /\s/.test(a.words) && !a.words.includes("refused:"), a);
}

group("The exchange posts the token and the device, and returns the state");
{
  const calls = [];
  const post = async (path, opts) => { calls.push({ path, opts }); return { token: "x.y.z", outcome: "new_account" }; };
  const a = await exchangeGoogle("ID.TOKEN.HERE", { post, device: () => "dev-1" });
  ok("it posts to /api/auth/firebase", calls.length === 1 && calls[0].path === "/api/auth/firebase" && calls[0].opts.method === "POST", calls);
  ok("...with the ID token and this device, and nothing else", JSON.stringify(calls[0].opts.body) === JSON.stringify({ idToken: "ID.TOKEN.HERE", deviceId: "dev-1" }), calls[0].opts.body);
  ok("...and answers the state", a.state === "token" && a.outcome === "new_account", a);
  const b = await exchangeGoogle("t", { post: async () => { throw apiError(409, "claim_required"); }, device: () => "d" });
  ok("a thrown claim_required is the claim state", b.state === "claim_required", b);
  const c = await exchangeGoogle("t", { post: async () => { throw apiError(503, "keys_unavailable"); }, device: () => "d" });
  ok("a thrown 503 is use_code", c.state === "use_code", c);
}

group("Google's side: config from the environment, failures in words");
{
  ok("no environment, no Google", googleConfig(undefined) === null);
  ok("a build without its own config signs in with the project's, scrbrd-os", signInConfig({})?.projectId === "scrbrd-os" && signInConfig({})?.authDomain === "scrbrd-os.firebaseapp.com");
  ok("...a build given its own (a walk's) uses that", signInConfig({ VITE_FIREBASE_API_KEY: "k", VITE_FIREBASE_AUTH_DOMAIN: "d", VITE_FIREBASE_PROJECT_ID: "scrbrd-os-test" })?.projectId === "scrbrd-os-test");
  ok("...and outside a build there is none", signInConfig(undefined) === null);
  ok("an empty one, no Google", googleConfig({}) === null);
  ok("a key without a domain is no Google", googleConfig({ VITE_FIREBASE_API_KEY: "k", VITE_FIREBASE_PROJECT_ID: "p" }) === null);
  const cfg = googleConfig({ VITE_FIREBASE_API_KEY: " k ", VITE_FIREBASE_AUTH_DOMAIN: "d.example", VITE_FIREBASE_PROJECT_ID: "p" });
  ok("the three it needs are enough, trimmed", cfg?.apiKey === "k" && cfg.authDomain === "d.example" && cfg.projectId === "p" && !("appId" in cfg), cfg);
  ok("an app id rides along when given", googleConfig({ VITE_FIREBASE_API_KEY: "k", VITE_FIREBASE_AUTH_DOMAIN: "d", VITE_FIREBASE_PROJECT_ID: "p", VITE_FIREBASE_APP_ID: "a" })?.appId === "a");
  let e = await authReady().catch((x) => x);
  ok("with no config the SDK is never asked for", e?.message === "not_configured");
  const map = { "auth/popup-closed-by-user": "cancelled", "auth/cancelled-popup-request": "cancelled", "auth/popup-blocked": "popup_blocked",
    "auth/network-request-failed": "network", "auth/unauthorized-domain": "not_set_up", "auth/operation-not-allowed": "not_set_up",
    "auth/too-many-requests": "too_many", "auth/user-disabled": "google_disabled", "auth/internal-error": "google_failed" };
  for (const [code, want] of Object.entries(map)) ok(`${code} is ${want}`, googleFailure({ code }) === want, googleFailure({ code }));
  ok("anything else is google_failed", googleFailure(new Error("x")) === "google_failed");
  ok("every failure has a sentence and none is a Firebase code",
     Object.values(GOOGLE_FAILURE_WORDS).every((w) => /\s/.test(w) && !/auth\//.test(w)), GOOGLE_FAILURE_WORDS);
  ok("a popup that was blocked tells the person what to do", /pop-ups/.test(GOOGLE_FAILURE_WORDS.popup_blocked));
  const calls = [];
  await addSignIn("ID", async (p, o) => { calls.push({ p, o }); return { ok: true }; });
  ok("adding a way to sign in posts the ID token to /api/auth/sign-ins", calls[0]?.p === "/api/auth/sign-ins" && calls[0].o.body.idToken === "ID", calls);

  const g = src("../src/lib/google.js");
  const code = g.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  ok("the SDK is a dynamic import and never a static one", /import\(\s*"firebase\/auth"\s*\)/.test(code) && !/^\s*import\s[^;]*from\s+"firebase/m.test(code));
  ok("no key is written in the file", !/AIza|apiKey:\s*"/.test(g));
  ok("the Firebase session is held in memory only", /inMemoryPersistence/.test(code) && !/browserLocalPersistence|indexedDBLocalPersistence/.test(code));
  ok("...and ended once the token is in hand", /signOut\(auth\)/.test(code));
  ok("the account chooser is always asked", /select_account/.test(code));
  ok("the test hook is gated on the build-time constant", /typeof __SCRBRD_TEST_HOOKS__ !== "undefined" && __SCRBRD_TEST_HOOKS__\) \{\s*if \(typeof window\.__SCRBRD_TEST_GOOGLE__/.test(code));
}

group("The privacy paragraph is the one Kameel signed, and the line before it the one he approved");
{
  const md = readFileSync(new URL("../../../docs/policy/SIGNIN_PRIVACY_NOTICE.md", import.meta.url), "utf8");
  const under = (/** @type {string} */ heading) => (md.split(heading)[1] ?? "").split("\n## ")[0]
    .split("\n").filter((l) => l.startsWith(">")).map((l) => l.replace(/^>\s?/, "")).join(" ").trim();
  const quoted = under("## The paragraph (goes into the privacy notice as written)"), first = under("## The line shown first");
  ok("title and body are the signed words, exactly", quoted === `**${SIGNIN_NOTICE_TITLE}** ${SIGNIN_NOTICE}`, quoted.slice(0, 80));
  ok("it still says under 13 sign in with a code", /Pupils under 13 sign in with a code/.test(SIGNIN_NOTICE));
  ok("the line shown first is the approved words, exactly, then How it works", first === `${SIGNIN_NOTICE_SHORT} ${SIGNIN_NOTICE_HOW}`, first);
  const login = src("../src/auth/LoginPage.jsx");
  ok("the sign-in screen draws the line, with the paragraph behind it", /<SigninNotice /.test(login) && !/SIGNIN_NOTICE/.test(login));
  ok("...and so does Me", /<SigninNotice /.test(src("../src/views/signins.jsx")));
  const drawn = renderToStaticMarkup(h(SigninNotice, { testid: "n", style: {} }));
  ok("nothing of the paragraph shows until it is tapped, and the control says it is shut", drawn.replace(/<[^>]+>/g, "") === first && /<button[^>]*aria-expanded="false"/.test(drawn), drawn);
  ok("...but the Google button is drawn only against a live server with Google configured", /googleOn\s*=\s*live\s*===\s*true\s*&&\s*googleAvailable\(\)/.test(login));
}

group("Joining a school: every kind ends in a request, never a role");
{
  const S = "11111111-1111-1111-1111-111111111111";
  ok("five kinds of person", KINDS.map((k) => k.id).join() === "staff,umpire,parent,pupil,follower");
  ok("no school, no request", buildRequest("follower", null).ok === false && buildRequest("staff", "", { role: "coach" }).ok === false);
  let r = buildRequest("follower", S);
  ok("a follower asks for nothing: following is the front door's own act (Q10)", r.ok === false && /Follow/.test(r.problem), r);
  r = /** @type {any} */ ({ ok: true, body: spectatorAsk(S) });
  ok("...and the school's signed-in view is asked from a followed school's card: spectator, with no note", r.body.role === "spectator" && r.body.schoolId === S && r.body.note === null, r);
  r = buildRequest("staff", S, { role: "coach", extra: "  the U15A side  " });
  ok("a coach asks for coach, with her note trimmed", r.ok && r.body.role === "coach" && r.body.note === "the U15A side", r);
  r = buildRequest("umpire", S, { adult: "yes", extra: " Panel B " });
  ok("an umpire asks for official, saying he is 18 or older, with his note", r.ok && r.body.role === "official" && r.body.note === "Says: 18 or older · Panel B", JSON.stringify(r));
  ok("...and not without it, nor as somebody who works there", buildRequest("umpire", S, {}).ok === false && buildRequest("staff", S, { role: "official" }).ok === false);
  ok("staff must say what they do", buildRequest("staff", S, {}).ok === false && buildRequest("staff", S, { role: "principal" }).ok === false && buildRequest("staff", S, { role: "guardian" }).ok === false);
  ok("...and a staff request never carries a child or a player", !("playerId" in buildRequest("staff", S, { role: "coach" }).body));
  ok("every staff role is one an office can be asked to grant",
     STAFF_ROLES.every((x) => Object.values(GRANTABLE_ROLES).some((l) => l.includes(x))),
     STAFF_ROLES.filter((x) => !Object.values(GRANTABLE_ROLES).some((l) => l.includes(x))));
  ok("...and none is a subject-scoped role (a register or a form cannot name a child)", STAFF_ROLES.every((x) => !SUBJECT_SCOPED_ROLES.includes(x) && x !== "dso" && x !== "player"));

  r = buildRequest("parent", S, { child: "  Test   Child  ", relationship: "Mother", year: "Grade 8" });
  ok("a parent asks for guardian", r.ok && r.body.role === "guardian", r);
  ok("...with the child as free text in the note, exactly as typed (spaces tidied)", r.body.note === "Child: Test Child · Relationship: Mother · Year: Grade 8", r.body.note);
  ok("...and no player id: the office matches by hand", !("playerId" in r.body) && JSON.stringify(Object.keys(r.body).sort()) === JSON.stringify(["note", "role", "schoolId"]), Object.keys(r.body));
  ok("the year is optional", buildRequest("parent", S, { child: "Test Child", relationship: "Father" }).body.note === "Child: Test Child · Relationship: Father");
  ok("a parent must type a name and a relationship", buildRequest("parent", S, { child: "T", relationship: "Mother" }).ok === false && buildRequest("parent", S, { child: "Test Child", relationship: "Friend" }).ok === false);
  ok("the note stays under the column's 300", parentNote({ child: "x".repeat(500), relationship: "Mother", year: "y".repeat(500) }).length <= NOTE_MAX);
  ok("every relationship on offer is accepted", RELATIONSHIPS.every((x) => buildRequest("parent", S, { child: "Test Child", relationship: x }).ok));
  // db/174 (Q2): his date of birth, optional, beside the request and never in its note.
  r = buildRequest("parent", S, { child: "Test Child", relationship: "Mother", born: "2012-03-04" });
  ok("a date of birth she typed travels as born, beside the request", r.ok && r.body.born === "2012-03-04", r.body);
  ok("...and never in the note the office reads", !/2012|03-04|born|birth/i.test(r.body.note), r.body.note);
  ok("a date that is not a real day is not sent", !("born" in buildRequest("parent", S, { child: "Test Child", relationship: "Mother", born: "2012-02-30" }).body)
     && !("born" in buildRequest("parent", S, { child: "Test Child", relationship: "Mother", born: "04/03/2012" }).body));
  ok("bornField takes YYYY-MM-DD and a real day only", bornField("2012-03-04") === "2012-03-04" && bornField("2012-13-01") === null && bornField("") === null && bornField(null) === null);
  ok("the field's words are Kameel's (Q2)", BORN_FIELD.parent === "His date of birth (lets the school's list confirm you at once)" && /not kept/.test(BORN_FIELD.hint));
  ok("a pupil of 18 may send his own date too", buildRequest("pupil", S, { adult: "yes", born: "2007-01-02" }).body.born === "2007-01-02");
  ok("the list's answer is said only for a link: linked and in; anything else is the ordinary sentence",
     /Read and agree to the school's terms/.test(familyWords("linked")?.text ?? "") && familyWords("in")?.title === "You're in"
       && familyWords("sent") === null && familyWords(undefined) === null);

  ok("a pupil under 18 asks for no role, and is told what he may do instead", buildRequest("pupil", S, { adult: "no" }).ok === false && /office/.test(buildRequest("pupil", S, { adult: "no" }).problem) && /who you are/.test(buildRequest("pupil", S, { adult: "no" }).problem) && buildRequest("pupil", S, {}).ok === false);
  r = buildRequest("pupil", S, { adult: "yes", extra: "1st XI" });
  ok("an eighteen-year-old at school asks for player himself", r.ok && r.body.role === "player" && r.body.note === "1st XI", r);
  ok("...and no kind can ask for an owner's, platform or safeguarding role from here",
     ["staff", "parent", "pupil"].every((k) => { const x = buildRequest(k, S, { role: "coach", child: "Test Child", relationship: "Mother", adult: "yes" }); return x.ok && !["superadmin", "platformadmin", "dso", "selfaccess"].includes(x.body.role); })
       && !["superadmin", "platformadmin", "dso", "selfaccess"].includes(spectatorAsk(S).role));
  ok("the pupil under 18 is told the office checks, and the Google floor of 13 with its code",
     /school office/.test(CLAIM_FORM.intro) && /under 13/.test(CLAIM_FORM.under13) && /code/.test(CLAIM_FORM.under13));
}

group("Joining a school never says found or not found, and never looks a child up");
{
  const all = [
    ...Object.values(JOIN_WORDS), ...Object.values(CLAIM_FORM), ...Object.values(CLAIM_WORDS),
    ...["parent", "pupil", "staff", "follower"].map((k) => sentWords(k, "Test School")),
    ...KINDS.flatMap((k) => [k.label, k.hint]),
    joinWords(apiError(422, "already_pending")), joinWords(apiError(500, "x")), joinWords(new TypeError("x")),
  ];
  ok("none of the words is an oracle", all.every((w) => !FOUND.test(w)), all.filter((w) => FOUND.test(w)));
  ok("a parent hears the same sentence whoever the child is", sentWords("parent", "Test School") === sentWords("parent", "Test School")
     && !/Test Child|Child:/.test(sentWords("parent", "Test School")));
  ok("...which says nothing about a child is shown until the school has checked", /Nothing about any child is shown to you until the school has checked/.test(sentWords("parent", "Test School")));
  ok("a request the server refused is told in words", joinWords(apiError(422, "already_pending")) === JOIN_WORDS.already_pending);
  ok("a request that never arrived says nothing was sent", /Nothing was sent/.test(joinWords(new TypeError("x"))));
  // db/86: the server refuses a platform role when it is filed, with the
  // enrol path's code. Its own words, not the fallback.
  ok("a platform role refused at filing is told in its own words",
     joinWords(apiError(422, "platform_role_needs_no_school")) === JOIN_WORDS.platform_role_needs_no_school
     && /school/.test(JOIN_WORDS.platform_role_needs_no_school));
  ok("a code nobody wrote words for still says something", /\s/.test(joinWords(apiError(422, "weird_code"))) && !joinWords(apiError(422, "weird_code")).includes("weird_code"));

  const screen = src("../src/auth/NoSchool.jsx");
  const code = screen.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  ok("the screen reads no list of pupils, children or players", !/\/api\/read\/(players|children|pupils|squad|roster|users|guardians)/.test(code) && !/useRows|useLive\("players/.test(code));
  ok("...and asks only for schools, its own requests and the help link (and the school a kept team link names: INVITE_LINKS.md)",
     [...code.matchAll(/api\(\s*[`"]([^`"]+)[`"]/g)].every((m) => /^\/api\/(schools|safeguarding\/contacts|requests\/\$\{id\}\/withdraw|requests|pupil\/state|join\/\$\{t\}\/school)$/.test(m[1])),
     [...code.matchAll(/api\(\s*[`"]([^`"]+)[`"]/g)].map((m) => m[1]));
  ok("...and the request goes to /api/requests, the ordinary door", /"\/api\/requests"/.test(code));
  ok("the parent's field is a plain input, not a datalist or a picker", !/datalist|autocomplete=|role="combobox"|listbox/.test(code.replace(/autoComplete="off"/g, "")));
  ok("no 'Child's name' suggestions: the input is autoComplete off", /data-testid="join-child"/.test(code) && /autoComplete="off"[^>]*data-testid="join-child"/.test(code));
}

group("A pupil under 18 says who he is (db/168, Q3): it asks for nothing and opens nothing");
{
  const S = "11111111-1111-1111-1111-111111111111";
  let c = buildClaim(S, { name: "  Test   Pupil ", year: " Grade 9 " });
  ok("his claim is his school, the name he typed and his year, tidied", c.ok && JSON.stringify(c.body) === JSON.stringify({ schoolId: S, name: "Test Pupil", year: "Grade 9" }), JSON.stringify(c));
  ok("...and no date of birth unless he typed one", c.ok && !("born" in c.body));
  ok("a date of birth he typed travels as born (db/174), a real day only",
     buildClaim(S, { name: "Test Pupil", born: "2011-05-06" }).body.born === "2011-05-06" && !("born" in buildClaim(S, { name: "Test Pupil", born: "2011-02-31" }).body));
  ok("the year is optional", buildClaim(S, { name: "Test Pupil" }).ok && buildClaim(S, { name: "Test Pupil" }).body.year === null);
  ok("no school, no name, or a year past 20, sends nothing", !buildClaim(null, { name: "Test Pupil" }).ok && !buildClaim(S, { name: "T" }).ok && !buildClaim(S, { name: "12" }).ok && !buildClaim(S, { name: "Test Pupil", year: "y".repeat(21) }).ok);
  ok("the form says what sending does: a pupil's, under 18, kept 30 days, removed with his follows",
     /pupil under 18/.test(CLAIM_FORM.keep) && /30 days/.test(CLAIM_FORM.keep) && /removed/.test(CLAIM_FORM.keep) && /schools you follow/.test(CLAIM_FORM.keep));
  ok("...and promises nothing: nothing about him is opened by it", /Nothing about you is opened/.test(CLAIM_FORM.intro));
  ok("every refusal has words, and an unknown one still says something", Object.keys(CLAIM_WORDS).every((k) => claimWords(apiError(422, k)) === CLAIM_WORDS[k]) && /\s/.test(claimWords(apiError(422, "weird"))) && /nothing was sent/.test(claimWords(new TypeError("x"))));

  // §3.3's sentences, word for word.
  let w = stateWords({ state: "recognised", schoolName: "Test School" });
  ok("recognised: the design's sentence", w.title === "Your school knows this is you." && w.line === "A parent or guardian needs to say yes before your own page opens.", JSON.stringify(w));
  ok("...and how a yes comes: a parent's yes under Family, or the signed form, through the office (db/169)", /signed consent form/.test(w.how) && /office/.test(w.how) && /Family/.test(w.how), w.how);
  w = stateWords({ state: "with_office", schoolName: "Test School" });
  ok("with the office: §2.4's sentence for everyone not matched", w.title === "Sent to the school" && w.line === "Somebody at Test School will answer.", JSON.stringify(w));
  w = stateWords({ state: "declined", schoolName: "Test School" });
  ok("declined: the school has answered, never why", w.title === "The school has answered" && !/because|not on|list|record|known/i.test(w.line), JSON.stringify(w));
  const said = ["with_office", "recognised", "declined", "open"].flatMap((st) => Object.values(stateWords({ state: st, schoolName: "Test School" }))).filter(Boolean);
  ok("no state's words is an oracle, or names a team, a figure or a record", said.every((x) => !FOUND.test(x) && !/\bteam\b|figure|\brecord\b|availability|team-mate/i.test(x)), said.join(" | "));
  ok("Q9 from the first day: the date, the 30 days, and what then", keepWords({ state: "with_office", keepUntil: "2026-12-18" }) === "This account is kept until 18 December 2026, 30 days from your last claim, while the school office decides. Your own page opens only once a parent or guardian says yes, in SCRBRD or on the school's signed consent form. If it has not opened by then, the account is removed, with the schools you follow.");
  ok("...and promises nobody asks a parent: in Migration A the office decides (review S6)",
     !/is asked|we ask|will ask/i.test(keepWords({ state: "with_office", keepUntil: "2026-12-18" }) + CLAIM_FORM.keep) && /office decides/.test(CLAIM_FORM.keep));
  ok("...declined, 30 days from the school's answer, and what then", /until 18 December 2026, 30 days from the school's answer\. Then it is removed, with the schools you follow\./.test(keepWords({ state: "declined", keepUntil: "2026-12-18" })));
  ok("an account that can't be removed (a kept one among them) is told so neutrally: nothing of a concern (re-review S3(a))",
     REMOVE_WORDS.not_a_claim === "This account can't be removed from here. Ask a teacher you trust."
       && !Object.values(REMOVE_WORDS).some((w) => /safeguard|concern|raised|officer/i.test(w)) && !("kept" in REMOVE_WORDS));
  ok("...and nothing once he is opened", keepWords({ state: "open", keepUntil: null }) === null);
  ok("the database's day, as written", dayWords("2027-01-01") === "1 January 2027" && dayWords("x") === "");
  ok("removing the account says what goes before it goes", /sign-in and the schools you follow/.test(REMOVE_WORDS.ask));

  // db/169: a yes taken back. §3.4's sentence, word for word; how a yes comes again; no oracle.
  w = stateWords({ state: "closed", schoolName: "Test School" });
  // N8: no "again": a boy enrolled without the form reads this too, and was never open.
  ok("closed: §3.4's sentence, without 'again'", w.title === "Your own page is closed" && w.line === "Your own page is closed until a parent or guardian says yes.", JSON.stringify(w));
  ok("...and how a yes comes again: Family, or the office", /Family/.test(w.how) && /office at Test School/.test(w.how), w.how);
  ok("...naming no team, figure or record, and no reason", !FOUND.test(w.line + w.how) && !/\bteam\b|figure|\brecord\b|because|withdrew|revoked/i.test(w.line + w.how));
  ok("...and no last day: an account holding a pupil's role is never removed", keepWords({ state: "closed", keepUntil: null }) === null);
  ok("the office names the closed state", typeof OFFICE_STATE_WORDS.closed === "string" && /taken back/.test(OFFICE_STATE_WORDS.closed));
  {
    const base = { inForce: false, adult: false, bornKnown: true, yesHow: null, yesBy: null, yesAt: null, yours: false, canAllow: true, canStop: false };
    // Q3 (db/173): before her yes, what the recognised account typed and the day.
    ok("Q3: the account's name, year and the day it was recognised",
       accountWords({ typedName: "R Pillay", typedYear: "Grade 10", recognisedOn: "2026-11-03" })
         === "The school recognised an account as him on 3 November 2026. It gave the name \u201cR Pillay\u201d, Grade 10. To say yes to it, use the card at the top of Family: it asks for the two words on his phone.");
    ok("Q3: no year typed, none said", !/,\s*\./.test(accountWords({ typedName: "R Pillay", typedYear: null, recognisedOn: "2026-11-03" }) ?? "")
       && /the name \u201cR Pillay\u201d\. To say yes/.test(accountWords({ typedName: "R Pillay", typedYear: null, recognisedOn: "2026-11-03" }) ?? ""));
    ok("Q3: no account, no line", accountWords(null) === null && accountWords({ typedName: "", typedYear: null, recognisedOn: null }) === null);
    ok("own sign-in, closed: he sees what the public sees", /cannot sign in to his own page/.test(ownSigninWords(base, "Sipho")) && /public sees/.test(ownSigninWords(base, "Sipho")));
    ok("...hers: allowed by you, with the day, and she can stop it",
       ownSigninWords({ ...base, inForce: true, yesHow: "guardian", yours: true, yesAt: "2026-11-18T08:00:00Z" }, "Sipho") === "You allowed Sipho's own sign-in on 18 November 2026. You can stop it at any time.",
       ownSigninWords({ ...base, inForce: true, yesHow: "guardian", yours: true, yesAt: "2026-11-18T08:00:00Z" }, "Sipho"));
    ok("...the other guardian's: named only as the other guardian, and not hers to stop (Q6)",
       /other guardian allowed/.test(ownSigninWords({ ...base, inForce: true, yesHow: "guardian", yesBy: "the guardian" }, "Sipho"))
       && /Only they, or the school office/.test(ownSigninWords({ ...base, inForce: true, yesHow: "guardian" }, "Sipho")));
    // S3: each says only what was attested.
    ok("...the school's form: on file, signed on its day, never by whom; ask the office",
       ownSigninWords({ ...base, inForce: true, yesHow: "office", formSignedOn: "2026-11-02", yesAt: "2026-11-18T08:00:00Z" }, "Sipho")
         === "The school office recorded that it has a consent form for Sipho, signed on 2 November 2026, on file, so his own sign-in is allowed. Ask the office to stop it.");
    const carried = ownSigninWords({ ...base, inForce: true, yesHow: "enrolled", yesAt: "2026-03-03T08:00:00Z", canStop: true }, "Sipho");
    ok("...the stamp carried over: no form is claimed, and it is hers to stop (B)",
       carried === "The school office opened Sipho's own sign-in when it enrolled him on 3 March 2026. No signed consent form was recorded with it. You can stop it at any time."
         && !/has .*form on file/.test(carried), carried);
    ok("...not hers until she has agreed the terms (N11)", /Agree to the school's terms first/.test(ownSigninWords({ ...base, agreed: false }, "Sipho")));
    ok("S5: a yes that could not open him says why", /no side for him/.test(heldWords("team_required", "Sipho")) && /The school is next: its office has one thing left to do before Sipho.s own page opens/.test(heldWords("weird", "Sipho")) && heldWords(null, "Sipho") === null);
    // db/252: "Is this him?": what he typed, the school and the day, and never how it was matched.
    const q = signinAsked({ typedName: "Sipho Test", typedYear: null, sentOn: "2027-02-04" }, "Sipho", "Test School");
    ok("she is asked whether it is him, in words that say nothing was matched", q.title === "Somebody signed in as Sipho Test at Test School on 4 February 2027. Is this him?" && !/match|list|birth/i.test(q.title + q.line), q.title);
    const how = (/** @type {string} */ h) => signinAsked({ typedName: "Sipho Test", schoolHow: h, sentOn: "2027-02-04" }, "Sipho", "Test School").line;
    ok("...and whether the school saw him", /not in person/.test(how("coach")) && /not in person/.test(how("office")) && /saw him in person/.test(how("in_person")) && !/The school has said/.test(q.line));
    const by = signinAsked({ typedName: null, schoolHow: "added", address: "sipho.t@example.invalid", addedBy: "T Office", sentOn: "2027-02-04" }, "Sipho", "Test School");
    ok("an account the school added by hand: its address, who added it, and no words asked for", by.title === "Is sipho.t@example.invalid Sipho's own account?" && /T Office at Test School added it/.test(by.line) && !/words/.test(by.line));
    ok("...and what it waits for, in words", ["parent", "form", "second", "office"].every((k) => /Sipho/.test(ADDED_WAITS(k, "Sipho") ?? "")) && ADDED_WAITS(null, "Sipho") === null && heldWords("added_parent", "Sipho") === ADDED_WAITS("parent", "Sipho") && /a second says yes/.test(heldWords("second_person", "Sipho") ?? ""));
    ok("\"Not him\" said again says that nothing was shut", /Nothing was shut/.test(SIGNIN_ASK.again("Sipho")) && /within the last 90 days/.test(SIGNIN_ASK.again("Sipho")));
    ok("...her yes says whose turn it is: the school's, nobody's, or the office's last thing", /once the school has said yes too/.test(SIGNIN_ASK.yesSaid("Sipho", false, null)) && /is open on his phone/.test(SIGNIN_ASK.yesSaid("Sipho", true, null)) && /The school is next/.test(SIGNIN_ASK.yesSaid("Sipho", true, "waits")));
    // db/176: the recogniser no longer holds the right; the office finishes it.
    ok("db/176: a yes the office must finish says her answer is kept, naming nobody at the office",
       /Your answer is kept/.test(heldWords("recogniser_lapsed", "Sipho")) && /school office must finish/.test(heldWords("recogniser_lapsed", "Sipho"))
         && !/recogniser|lapsed/.test(heldWords("recogniser_lapsed", "Sipho")));
    // db/176 (Kameel, 26 Nov 2026, Q7): an office person who is his own
    // guardian; another person at the office opens him.
    ok("db/176: his own guardian at the office is told another person there opens him, and the yes is kept",
       /^He is your own child: another person at the school office opens Sipho's account from its list\. The yes is kept\.$/.test(heldWords("own_child", "Sipho") ?? ""));
    ok("D: who signed the form and its day are optional, and checked when given", formReady({ signedBy: "N Mother", signedOn: "2026-11-02" }) && formReady({}) && formReady({ signedBy: "", signedOn: "" })
       && !formReady({ signedBy: "N", signedOn: "" }) && !formReady({ signedBy: "", signedOn: "2 Nov" }));
    ok("...and the office is told when neither was recorded", /were not recorded/.test(officeSigninWords({ ...base, inForce: true, yesHow: "office", yesBy: "N Office" }, "Sipho")));
    ok("E: the office is told its withdrawal does not hold against a later yes", /does not hold against a yes given afterwards/.test(OFFICE_WITHDRAW.says) && /end his roles or disable his account/.test(OFFICE_WITHDRAW.says));
    {
      const view = readFileSync(new URL("../src/views/ownsignin.jsx", import.meta.url), "utf8");
      const ask = view.slice(view.indexOf('data-testid="office-own-signin-withdraw-ask"'), view.indexOf('data-testid="office-own-signin-withdraw-confirm"'));
      ok("D1: and, in a line of its own before the tap, to end the other parent's link too",
         OFFICE_WITHDRAW.otherParent === "Also end the other parent's link, or their yes reopens it."
         && /data-testid="office-own-signin-withdraw-other">\{OFFICE_WITHDRAW\.otherParent\}/.test(ask));
    }
    ok("the office reads who signed the form, and when", officeSigninWords({ ...base, inForce: true, yesHow: "office", yesBy: "N Office", formSignedBy: "N Mother", formSignedOn: "2026-11-02" }, "Sipho")
       === "A consent form signed by N Mother on 2 November 2026 is on file, recorded by N Office.");
    ok("...no date of birth: closed, and the office records it", /no date of birth/.test(ownSigninWords({ ...base, bornKnown: false }, "Sipho")));
    ok("...eighteen: his own", ownSigninWords({ ...base, adult: true, inForce: true }, "Sipho") === "Sipho is 18. His own sign-in is his.");
    ok("every refusal of the tap has words", ["not_permitted", "player_is_an_adult", "terms_not_agreed", "no_date_of_birth", "not_yours_to_stop", "fallback"].every((k) => typeof OWN_SIGNIN_REFUSALS[k] === "string"));
    ok("the office's tick says what it attests, in the design's words (Q12)", FORM_ON_FILE.label === "The signed consent form is on file" && /still waits for their yes to this account/.test(FORM_ON_FILE.hint) && /a second person/.test(FORM_ON_FILE.hint));
  }

  // The basic view, as drawn: his state first; none of the asking; none of his record.
  const claim = { state: "recognised", schoolId: S, schoolName: "Test School", name: "Test Pupil", year: "Grade 9", saidOn: "2026-11-18", sentOn: "2026-11-18", keepUntil: "2026-12-18", safeguarding: true };
  const html = renderToStaticMarkup(h(PupilBasic, { name: "Test Pupil", claim, onSignOut() {}, onRemoved() {} }));
  const txt = html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
  ok("the basic view leads with his state, its sentence and how", html.includes('data-testid="pupil-state"') && txt.includes("Your school knows this is you.") && txt.includes("A parent or guardian needs to say yes before your own page opens."));
  ok("...says how long it is kept", html.includes('data-testid="pupil-keep"') && txt.includes("kept until 18 December 2026"));
  ok("...shows the name he typed, never the roster's", html.includes('data-testid="pupil-typed-name"') && txt.includes("Test Pupil"));
  ok("...has his account: sign out and remove it", ["no-school-sign-out", "pupil-remove", "pupil-sign-ins"].every((t) => html.includes(`data-testid="${t}"`)));
  ok("...and none of the asking: no join form, no requests, no 'ask SCRBRD to add a school', no signed-in view to ask for",
     !["join-school", "join-kind", "join-send", "no-school-requests", "request-withdraw", "join-school-missing", "ask-view-"].some((t) => html.includes(`data-testid="${t}`)), html.slice(0, 300));
  ok("...and none of his record: no team, no fixtures as his, no figures, no availability, no sponsor",
     !/U1\dA|1st XI|availability|Passport|batting|bowling|\bruns\b|sponsor/i.test(txt), txt.slice(0, 400));
  const none = renderToStaticMarkup(h(PupilBasic, { name: "Test Pupil", claim: { ...claim, state: "with_office", safeguarding: false }, onSignOut() {}, onRemoved() {} }));
  ok("with the office only: The Guardian's line, not his school's card (Q8: recognised only)", none.includes('data-testid="no-school-help"') && !none.includes('data-testid="pupil-safeguarding"'));
  ok("recognised: his school's safeguarding card, with Raise a concern (Q8)", html.includes('data-testid="pupil-safeguarding"') && html.includes('data-testid="pupil-raise"'));
  const basic = src("../src/auth/PupilBasic.jsx").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  ok("the basic view reads only its own: its follows, the safeguarding card, its own removal, the day his own date was corrected (db/190)",
     [...basic.matchAll(/api\(\s*[`"]([^`"]+)[`"]/g)].every((m) => /^\/api\/(follows|safeguarding\/contacts|pupil\/remove|date-of-birth\/corrected)$/.test(m[1])), [...basic.matchAll(/api\(\s*[`"]([^`"]+)[`"]/g)].map((m) => m[1]));
  ok("...and never a read resource", !/\/api\/read\/|useLive|useRows/.test(basic));
  ok("the no-school home turns into it when the account has a claim", /api\("\/api\/pupil\/state"\)/.test(src("../src/auth/NoSchool.jsx")) && /<PupilBasic /.test(src("../src/auth/NoSchool.jsx")));

  // The office's side.
  ok("the office is told recognising opens nothing, and a decline tells the DSOs without his name",
     /opens nothing/.test(OFFICE_INTRO) && /without his name/.test(OFFICE_INTRO));
  ok("every office refusal has words", Object.keys(OFFICE_WORDS).every((k) => officeWords(apiError(409, k)) === OFFICE_WORDS[k]));
  ok("each state is named", ["with_office", "recognised", "declined", "open", "yes_waits"].every((k) => typeof OFFICE_STATE_WORDS[k] === "string"));
  ok("the clear button counts", clearWords(1) === "Remove 1 account past its 30 days" && clearWords(3) === "Remove 3 accounts past their 30 days");
  const roster = [{ id: "p2", name: "Zed Boy", school: S }, { id: "p1", name: "Abe Boy", school: S }, { id: "p3", name: "Abe Other", school: "other" }];
  ok("the picker is the office's own school's roster, searched, in name order",
     rosterMatches(roster, S, "").map((p) => p.id).join() === "p1,p2" && rosterMatches(roster, S, "zed").map((p) => p.id).join() === "p2");
  const row = renderToStaticMarkup(h(PupilClaimRow, { c: { id: "c1", name: "Test Pupil", year: "Grade 9", address: "test.pupil@example.invalid", state: "with_office", keepUntil: "2026-12-18" },
    players: roster, school: S, busy: false, onRecognise() {}, onDecline() {} }));
  ok("a waiting claim: his address, what he typed, the date, a picker, Recognise and Decline",
     ["pupil-claim-address", "pupil-claim-keep", "pupil-claim-pick", "pupil-claim-recognise", "pupil-claim-decline"].every((t) => row.includes(`data-testid="${t}"`)) && row.includes("test.pupil@example.invalid"));

  // The changed words: claim_required offers the public pages, and still says nothing of the account.
  ok("claim_required now offers the public pages while the office looks", /public matches/.test(CLAIM_MEANWHILE.words) && CLAIM_MEANWHILE.href === "/"
     && !/parent|child|pupil|player|guardian|coach/i.test(CLAIM_MEANWHILE.words + CLAIM_MEANWHILE.link));
  ok("pupil_consent_required, said to the boy on his own account, is the honest sentence, not the office's",
     OWN_PAGE_WAITING !== SIGN_IN_REFUSALS.pupil_consent_required[1] && /Your school knows this account is yours/.test(OWN_PAGE_WAITING) && /parent or guardian/.test(OWN_PAGE_WAITING));
}

group("The join screen as drawn");
{
  const two = [{ id: "s1", name: "Test School One" }, { id: "s2", name: "Test School Two" }];
  let html = renderToStaticMarkup(h(JoinSchool, { schools: two, onSent() {} }));
  ok("with two schools, both are offered", html.includes("Test School One") && html.includes("Test School Two") && html.includes('data-testid="join-school-s1"'));
  ok("...and who you are is not asked until a school is chosen", !html.includes('data-testid="join-kind-staff"'));
  html = renderToStaticMarkup(h(JoinSchool, { schools: [two[0]], onSent() {} }));
  ok("with one school it is not a choice: it is named, and the kinds follow", html.includes('data-testid="join-only-school"') && html.includes('data-testid="join-kind-parent"') && !html.includes('data-testid="join-school-s1"'), html.slice(0, 200));
  ok("all five kinds are offered, as buttons", ["staff", "umpire", "parent", "pupil", "follower"].every((k) => html.includes(`data-testid="join-kind-${k}"`)));
  ok("nothing is sent from here until a kind is chosen", !html.includes('data-testid="join-send"'));
  ok("no list of pupils is drawn", !/pupil-list|child-list|Whitfield|Pillay/.test(html));
  ok("none of the screen's words is an oracle", !FOUND.test(html.replace(/<[^>]+>/g, " ")), html.replace(/<[^>]+>/g, " ").match(FOUND)?.[0]);
  html = renderToStaticMarkup(h(JoinSchool, { schools: [], onSent() {} }));
  ok("with no schools it says so", /No schools are on SCRBRD yet/.test(html));
}

group("The ways to sign in");
{
  const base = { id: "i1", provider: "google.com", email_at_link: "a.person@example.invalid", linked_at: "2026-10-01T08:00:00Z", linked_how: "self_added", last_sign_in_at: null, revoked_at: null };
  let d = describeSignIn(base, "a.person@example.invalid");
  ok("a Google row is Google, live, and not used yet", d.provider === "Google" && d.live && d.lastUsed === null && d.how === HOW_WORDS.self_added, d);
  ok("...with Google's address equal to the school's, nothing is said of a difference", d.differs === false);
  d = describeSignIn(base, "Old.Address@example.invalid");
  ok("...with a different one, it is flagged (§3.5)", d.differs === true);
  d = describeSignIn({ ...base, revoked_at: "2026-10-02T08:00:00Z" });
  ok("a removed row is not live, and says when", d.live === false && !!d.removed, d);
  ok("every way a row can come to be has words", ["new_account", "office_confirmed", "code", "self_added", "register"].every((k) => /\s|\w{5,}/.test(HOW_WORDS[k] ?? "")));
  const rows = [{ ...base, id: "a", linked_at: "2026-09-01T00:00:00Z", revoked_at: "2026-09-05T00:00:00Z" }, { ...base, id: "b", linked_at: "2026-08-01T00:00:00Z" }, { ...base, id: "c", linked_at: "2026-10-01T00:00:00Z" }];
  ok("live ones come first, newest first", ordered(rows).map((r) => r.id).join() === "c,b,a", ordered(rows).map((r) => r.id));
  ok("the last live one is known", isLastLive([rows[0], rows[1]], "b") === true && isLastLive(rows, "b") === false);
  ok("no uid is read or drawn anywhere", !/provider_uid|\buid\b/i.test(src("../src/lib/signins.js").replace(/\/\*[\s\S]*?\*\//g, "")) && !/provider_uid/.test(src("../src/views/signins.jsx")));

  ok("a refusal shows the server's own sentence", signInWords(apiError(409, "identity_in_use", SIGN_IN_REFUSALS.identity_in_use[1])) === SIGN_IN_REFUSALS.identity_in_use[1]);
  ok("...for every code the signed-in routes can give", Object.entries(SIGN_IN_REFUSALS).every(([c, [, w]]) => signInWords(apiError(409, c, w)) === w && /\s/.test(w)));
  ok("an old session's stale Google sign-in is told in words", /sign in with Google again/.test(SIGN_IN_REFUSALS.stale_sign_in[1]));
  ok("no answer says nothing was changed", /nothing was changed/.test(signInWords(new TypeError("x"))));

  let html = renderToStaticMarkup(h(SignInRow, { row: base, accountEmail: "a.person@example.invalid", confirming: false, last: true, busy: false }));
  ok("a live row has a Remove button, named for what it removes", html.includes('data-testid="sign-in-remove"') && /aria-label="Remove Google a\.person@example\.invalid"/.test(html), html);
  ok("...and shows the address and when it was added", html.includes("a.person@example.invalid") && /since/.test(html));
  html = renderToStaticMarkup(h(SignInRow, { row: base, accountEmail: "x@example.invalid", confirming: true, last: true, busy: false }));
  ok("asked to remove, it says the session stays, that a code always works, and asks again", html.includes('data-testid="sign-in-remove-confirm"') && /stay signed in/.test(html) && /only Google sign-in/.test(html) && html.includes("sign-in-remove-yes") && html.includes("sign-in-remove-no"), html);
  ok("...and says the school holds another address", html.includes('data-testid="sign-in-differs"') && html.includes("x@example.invalid"));
  html = renderToStaticMarkup(h(SignInRow, { row: { ...base, revoked_at: "2026-10-02T08:00:00Z" }, accountEmail: "a.person@example.invalid", confirming: false, last: false, busy: false }));
  ok("a removed row offers nothing to press", html.includes('data-testid="sign-in-removed"') && !html.includes("sign-in-remove\""), html);
}

group("The office's Claims list");
{
  const claim = { id: "c1", user_id: "u1", account_name: "Test Teacher", account_email: "teacher@example.invalid", account_active: true, school_id: "s1",
    presented_email: "teacher@example.invalid", provider: "google.com", requested_at: "2026-10-01T08:00:00Z", last_requested_at: "2026-10-01T08:00:00Z" };
  let d = describeClaim(claim);
  ok("a claim reads as the enrolled account beside Google's address", d.name === "Test Teacher" && d.enrolledAs === "teacher@example.invalid" && d.google === "teacher@example.invalid" && d.sameAddress, d);
  ok("a second ask is shown", describeClaim({ ...claim, last_requested_at: "2026-10-02T09:00:00Z" }).askedAgain !== null && d.askedAgain === null);
  ok("a different address is marked", describeClaim({ ...claim, presented_email: "someone.else@example.invalid" }).sameAddress === false);
  let html = renderToStaticMarkup(h(ClaimRow, { claim, busy: false }));
  ok("the row has the three actions, each named for the person", ["claim-confirm", "claim-code", "claim-decline"].every((t) => html.includes(`data-testid="${t}"`)) && /aria-label="Confirm Test Teacher/.test(html), html);
  ok("...and shows both addresses and no uid", html.includes("claim-enrolled") && html.includes("claim-google") && !/provider_uid|uid/i.test(html));
  html = renderToStaticMarkup(h(ClaimRow, { claim: { ...claim, presented_email: "someone.else@example.invalid", account_active: false }, busy: false }));
  ok("a different address and a deactivated account are both marked for a second look", /check before you confirm/.test(html) && html.includes('data-testid="claim-inactive"'), html);
  html = renderToStaticMarkup(h(ClaimRow, { claim, busy: true }));
  ok("while it works the buttons are off (one tap, once)", (html.match(/disabled=""/g) ?? []).length === 3, html);
  ok("the office is told what happened", /Confirmed/.test(CLAIM_DONE.confirmed) && /Declined/.test(CLAIM_DONE.declined));
  // db/122 §1d (Kameel, 29 Oct 2026): a pupil's claim is the office's alone.
  // The director of sport reads it with both addresses withheld (db/118).
  const pupils = { ...claim, account_name: "A Pupil", account_email: null, presented_email: null };
  d = describeClaim(pupils);
  ok("two withheld addresses are not 'the same address'", d.addressesWithheld === true && d.sameAddress === false, d);
  ok("...and one withheld address is withheld too", describeClaim({ ...claim, presented_email: null }).addressesWithheld === true);
  ok("...while a claim with both addresses is not", describeClaim(claim).addressesWithheld === false);
  html = renderToStaticMarkup(h(ClaimRow, { claim: pupils, busy: false }));
  ok("a pupil's claim, addresses withheld: no Confirm, no Decline, no code to issue",
     ["claim-confirm", "claim-code", "claim-decline"].every((t) => !html.includes(`data-testid="${t}"`)), html);
  ok("...and it says whose it is, in words", html.includes('data-testid="claim-withheld"') && html.includes(CLAIM_WITHHELD.replace(/'/g, "&#x27;")), html);
  ok("...and draws no 'same address' line", !/the same address|different address/.test(html), html);
  // db/215 (Kameel, 24 Dec 2026): a listed parent's row.
  const mum = { ...claim, account_name: "A Parent", parent: true, withheld: null };
  html = renderToStaticMarkup(h(ClaimRow, { claim: mum, busy: false }));
  ok("a parent's row: Confirm, Decline, phone her first, and never a code", html.includes("claim-confirm") && html.includes("claim-decline")
     && !html.includes("claim-code") && /Phone her first, on the number the school already has\./.test(html), html);
  for (const [why, held] of /** @type {[string, any][]} */ ([["guardian_link_yours", { ...mum, withheld: "guardian_link_yours" }],
    ["guardian_own_family", { ...mum, withheld: "guardian_own_family", account_email: null, presented_email: null }]])) {
    html = renderToStaticMarkup(h(ClaimRow, { claim: held, busy: false }));
    ok(`${why}: a sentence in place of the answers, and not the pupil's`, html.includes("claim-held-back") && /somebody else lets her in|your own child/.test(html)
       && !/claim-confirm|claim-decline|claim-code|claim-withheld|claim-phone-first/.test(html), html);
  }
  // What there is to judge by (Kameel's brief, 25 Dec 2026), on every reader's row.
  const judged = { ...mum, boys: [{ name: "Test Boy", side: "U14A" }, { name: "Test Brother", side: null }], asking: false, listed_by: "Test Office", listed_on: "2026-12-03", google: "first" };
  html = renderToStaticMarkup(h(ClaimRow, { claim: judged, busy: false }));
  ok("a row says whose parent, who listed her and when, and that this is her first", html.includes("Linked to Test Boy (U14A) and Test Brother")
     && html.includes("Listed by Test Office on 03 Dec 2026") && html.includes("This would be her first sign-in"), html);
  ok("...one she has already, or one removed, is not called her first", !/first sign-in/.test(describeClaim({ ...judged, google: "has" }).facts.join()) && /removed/.test(describeClaim({ ...judged, google: "removed" }).facts.join()));
  ok("...and a parent with no link yet only asks", describeClaim({ ...judged, asking: true, listed_by: null }).facts[0].startsWith("Asks to be linked to"));
  const panel = (/** @type {any} */ p) => renderToStaticMarkup(h(ClaimsPanel, { rows: [], loading: false, ...p }));
  ok("an empty list says so", panel({}).includes("Nothing is waiting"));
  ok("a locked list never does, and nor does one that could not be read", panel({ locked: true, step: { state: "not_set_up", covered: ["user.invite"] } }).includes("claims-covered")
     && !/Nothing is waiting/.test(panel({ locked: true, step: { state: "not_set_up", covered: ["user.invite"] } }) + panel({ error: "unreachable" })) && panel({ error: "unreachable" }).includes("claims-unread"));
  ok("the People tab counts what this reader can answer", claimsToAnswer([mum, { ...mum, withheld: "guardian_link_yours" }]).length === 1);
  ok("the claims panel issues a code by the account, not an address",
     /onIssueCode\?\.\(\{ id: c\.user_id, name: c\.account_name \}\)/.test(src("../src/views/claims.jsx")));
  ok("...and so does Settings: the invite names the account by its id",
     /\/api\/auth\/invite", \{ method: "POST", body: \{ userId: u\.id \} \}/.test(src("../src/views/SettingsView.jsx")));
}

group("Somebody's sign-ins, on People");
{
  const row = { id: "i1", provider: "google.com", email_at_link: "n...@example.invalid", linked_at: "2026-12-03T08:00:00Z", linked_how: "office_confirmed", last_sign_in_at: null, revoked_at: null };
  const sheet = (/** @type {any} */ p) => renderToStaticMarkup(h(SignInsSheet, { person: { id: "u1", name: "Test Parent" }, asking: null, busy: false, said: null, ...p }));
  let html = sheet({ read: { rows: [row] } });
  ok("it says the part of the address, since when, and offers to remove it", html.includes("n...@example.invalid") && html.includes("Since 03 Dec 2026") && html.includes("Remove this sign-in"), html);
  html = sheet({ read: { rows: [row] }, asking: "i1", parent: true });
  ok("before the tap: signed out everywhere, told, and a parent's way back is the family list, never a code", /signs Test Parent out everywhere/.test(html) && /they are told/.test(html) && /family list/.test(html) && !/sign-in code/.test(html), html);
  ok("...a member of staff's is a code", /sign-in code/.test(sheet({ read: { rows: [row] }, asking: "i1" })));
  ok("a removed one offers nothing to press", !/Remove this sign-in/.test(sheet({ read: { rows: [{ ...row, revoked_at: "2026-12-04T08:00:00Z" }] } })));
  ok("locked never reads as none", !/No Google account/.test(sheet({ read: { step: { state: "not_set_up", covered: ["user.invite"] } } })) && /No Google account/.test(sheet({ read: { rows: [] } })));
}

group("Where it sits in the app");
{
  const settings = src("../src/views/SettingsView.jsx");
  // Slice 24d: a staff Me is a list of rows; Ways to sign in is a row, drawn only when signed in for real.
  ok("Me carries the ways to sign in only when signed in for real",
     /live && \{ id: "sign-in", title: "Ways to sign in",[^}]*page: <Panel><WaysToSignIn\/><\/Panel> \}/.test(settings));
  ok("People carries the Claims list only for those who may issue a code or let a listed parent in (db/215)", /canCode = holdsCapability\(role, "user\.invite"\), canClaims = canCode \|\| holdsCapability\(role, "guardian\.signin\.confirm"\)/.test(settings) && /\{canClaims && signedIn\(\) && \(\s*<ClaimsPanel/.test(settings) && /function PeoplePart\(/.test(settings));  // Slice 6: People is School, People's part
  ok("...and counts it on the People tab", /\(canClaims \? claimsToAnswer\(claims\.rows\)\.length : 0\)/.test(settings));
  const app = src("../src/App.jsx");
  ok("a signed-in account with no assignment goes to the no-school screen", /assignments\.length === 0/.test(app) && /<NoSchool /.test(app) && !/PendingRequests/.test(app));
}

group("What a person with no school may ask for is one list, the join screen's (E1)");
{
  // SELF_REGISTRABLE_ROLES is the join screen's contract. The unauthenticated
  // POST /api/onboard that was also held to it is retired (EXPERIENCE_PASS
  // Q13, slice 3a); the join screen offers exactly the list, no more, no less.
  ok("the join screen's staff list is the policy's", STAFF_ROLES === SELF_REGISTRABLE_STAFF_ROLES);
  const joinOffers = new Set([
    ...WORK_ROLES,
    ...["umpire", "parent", "pupil", "follower"].map((k) => buildRequest(k, "s", { child: "A Child", relationship: "Mother", adult: "yes" }))
      .map((r) => r.ok ? r.body.role : null).filter(Boolean),
    // Q10: the spectator request is offered from a followed school's card.
    spectatorAsk("s").role,
  ]);
  // One door (EXPERIENCE_PASS Q13, 13 Nov 2026): the role-tile sign-up is
  // retired, so the join screen is the only screen that offers a role.
  const gone = (() => { try { src("../src/auth/OnboardingFlow.jsx"); return false; } catch { return true; } })();
  ok("the role-tile sign-up is retired: its screen is gone", gone);
  ok("...nothing in the app opens it, and the sign-in screen has no door to it",
     !/auth\/OnboardingFlow|appState === "onboarding"\) return/.test(src("../src/App.jsx")) && !/Create an account|onSignUp/.test(src("../src/auth/LoginPage.jsx")));
  const offered = joinOffers;
  ok("every role a screen offers is self-registrable",
     [...offered].every((r) => SELF_REGISTRABLE_ROLES.includes(r)), [...offered].filter((r) => !SELF_REGISTRABLE_ROLES.includes(r)));
  ok("...and every self-registrable role is offered by a screen",
     SELF_REGISTRABLE_ROLES.every((r) => offered.has(r)), SELF_REGISTRABLE_ROLES.filter((r) => !offered.has(r)));
  ok("parent or guardian, pupil and follower are on it",
     ["guardian", "player", "spectator"].every((r) => SELF_REGISTRABLE_ROLES.includes(r)));
  ok("no platform role, principal or DSO is on it",
     !["superadmin", "platformadmin", "principal", "dso"].some((r) => SELF_REGISTRABLE_ROLES.includes(r)));
  ok("every one is a role somebody at a school may grant",
     SELF_REGISTRABLE_ROLES.every((r) => ["schooladmin", "principal", "directorofsport"].some((g) => GRANTABLE_ROLES[g].includes(r))));
  ok("the route's refusal has its words",
     joinWords(apiError(422, "role_not_self_registrable")) === JOIN_WORDS.role_not_self_registrable
     && !FOUND.test(JOIN_WORDS.role_not_self_registrable));
}

console.log(`\n${"─".repeat(52)}\nSIGN-IN SCREENS: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
