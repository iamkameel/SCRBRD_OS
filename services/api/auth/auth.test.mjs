/**
 * Proves the auth core: token integrity, what a principal is allowed to
 * contain, and — most importantly — that DB context is transaction-local (no
 * bleed across pooled connections). Cannot exercise real Postgres; it verifies
 * the exact SQL and ordering the app will run, and simulates a shared
 * connection to prove the leak is impossible by construction.
 *
 * Several assertions here are NEGATIVE — they check that role, school, teams
 * and children are absent from the token and from the session config. That is
 * the point of ADR 0001: those are looked up by the database, and a session
 * that can state them is a session that can lie about them.
 */
import {
  signToken, verifyToken, principalFromClaims, sessionConfigStatements,
  withPrincipal, authMiddleware, ANON, AuthError, TOKEN, newMagicCode, magicHash,
} from "./auth.mjs";

let pass = 0, fail = 0;
/** @param {string} n @param {unknown} c */
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("  ✗", n); } };
const group = (/** @type {string} */ t) => console.log("\n" + t);
const SECRET = "test-secret-do-not-use-in-prod";
const SID = "5e551011-0000-4000-8000-000000000001";
const ID = { userId: "u1", deviceId: "dev-a", sessionId: SID, epoch: 3 };

// ── Token integrity ──
group("Token integrity");
{
  const t = signToken(ID, SECRET);
  const claims = verifyToken(t, SECRET);
  ok("roundtrip preserves identity", claims.sub === "u1" && claims.did === "dev-a");
  ok("...and the session it was minted in, under its epoch (db/85)", claims.sid === SID && claims.sep === 3);
  ok("carries iss/aud/exp", claims.iss === TOKEN.iss && claims.aud === TOKEN.aud && typeof claims.exp === "number");

  // tamper: re-encode the payload with an added claim
  const [h, _p, s] = t.split(".");
  const badP = Buffer.from(JSON.stringify({ ...claims, role: "superadmin" })).toString("base64url");
  let threw = false;
  try { verifyToken(`${h}.${badP}.${s}`, SECRET); } catch (/** @type {any} */ e) { threw = e.code === "bad_signature"; }
  ok("privilege-escalation tamper rejected", threw);

  // wrong secret
  let threw2 = false;
  try { verifyToken(t, "other-secret"); } catch (/** @type {any} */ e) { threw2 = e.code === "bad_signature"; }
  ok("wrong secret rejected", threw2);

  // expired
  const old = signToken(ID, SECRET, () => 0);
  let threw3 = false;
  try { verifyToken(old, SECRET, () => Date.now()); } catch (/** @type {any} */ e) { threw3 = e.code === "token_expired"; }
  ok("expired token rejected", threw3);

  // malformed
  let threw4 = false;
  try { verifyToken("not.a.jwt.at.all", SECRET); } catch (e) { threw4 = e instanceof AuthError; }
  ok("malformed token rejected", threw4);

  // @ts-expect-error — the point of the test: a call with no userId.
  ok("signToken demands a user", (() => { try { signToken({ deviceId: "d" }, SECRET); return false; } catch { return true; } })());
  // An unbound token is one that any device can score with — see auth.mjs (2).
  // @ts-expect-error — the point of the test: a call with no deviceId.
  ok("signToken demands a device", (() => { try { signToken({ userId: "u1" }, SECRET); return false; } catch { return true; } })());
  // A token the server cannot end is the defect db/85 closed (GA-I03).
  // @ts-expect-error — the point of the test: a call with no session.
  ok("signToken demands a session", (() => { try { signToken({ userId: "u1", deviceId: "d" }, SECRET); return false; } catch { return true; } })());
  ok("...and an epoch", (() => { try { signToken({ userId: "u1", deviceId: "d", sessionId: SID, epoch: /** @type {any} */ ("1") }, SECRET); return false; } catch { return true; } })());

  // A correctly signed token with no session — every token minted before
  // db/85 — is refused, and so is one whose sid is not a session id.
  const { createHmac } = await import("node:crypto");
  const forge = (/** @type {Record<string, unknown>} */ extra) => {
    const [h2, p2] = t.split(".");
    const body = { ...JSON.parse(Buffer.from(p2, "base64url").toString()), ...extra };
    const pp = Buffer.from(JSON.stringify(body)).toString("base64url");
    return `${h2}.${pp}.${createHmac("sha256", SECRET).update(`${h2}.${pp}`).digest("base64url")}`;
  };
  const code = (/** @type {string} */ tok) => { try { verifyToken(tok, SECRET); return "accepted"; } catch (/** @type {any} */ e) { return e.code; } };
  ok("a signed token with no session is incomplete_claims", code(forge({ sid: undefined, sep: undefined })) === "incomplete_claims");
  ok("...nor with a sid that is not a session id", code(forge({ sid: "x' or 1=1" })) === "incomplete_claims");
  ok("...nor with an epoch that is not a whole number", code(forge({ sep: 1.5 })) === "incomplete_claims" && code(forge({ sep: -1 })) === "incomplete_claims");
}

// ── Trust boundary ──
group("Trust boundary — the token says WHO, never WHAT");
{
  const t = signToken(ID, SECRET);
  const body = JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString("utf8"));
  const keys = Object.keys(body).sort().join(",");
  ok("claims are identity only (who, which device, which session)", keys === "aud,did,exp,iat,iss,sep,sid,sub");
  for (const banned of ["role", "school_id", "teams", "child_ids", "capabilities"])
    ok(`no ${banned} claim`, !(banned in body));

  // A token that somehow carried a role would still not be believed: nothing
  // downstream reads one.
  // A cast, not a claims object: the test hands over what a forged token would.
  const forged = /** @type {Record<string, unknown>} */ (principalFromClaims(/** @type {any} */ ({ sub: "u1", did: "dev-a", role: "superadmin", school_id: "X" })));
  ok("a role in the claims is ignored", forged.role === undefined && forged.schoolId === undefined);
  ok("principal is exactly userId + deviceId + its session",
     Object.keys(forged).sort().join(",") === "deviceId,epoch,sessionId,userId");
  const fromToken = principalFromClaims(verifyToken(signToken(ID, SECRET), SECRET));
  ok("a token's principal carries its session and epoch", fromToken.sessionId === SID && fromToken.epoch === 3);
}

// ── Session config = exactly what the database reads, transaction-LOCAL ──
group("Session config statements");
{
  // Somebody: ONE statement, app_session_begin() (db/85), which checks the
  // session and then sets app.user_id and app.device_id transaction-locally
  // (db/85's own check and db/99 §64 prove the database half).
  const stmts = sessionConfigStatements({ userId: "u1", deviceId: "dev-a", sessionId: SID, epoch: 3 });
  ok("a signed-in principal is one statement: app_session_begin()", stmts.length === 1 && /^select current_setting\('app\.second_step', true\) as step, current_setting\('app\.step_by', true\) as by, second_step_kept\(\) as kept from app_session_begin\(\$1, \$2, \$3, \$4, \$5\)$/.test(stmts[0].text));
  ok("...with who, which device, which session, its epoch and no credential",
     JSON.stringify(stmts[0].params) === JSON.stringify(["u1", "dev-a", SID, 3, null]));
  // The variables the old model set. Each was a self-assertion; app_can() now
  // resolves all of them from role_assignment.
  const all = JSON.stringify(stmts);
  for (const gone of ["app.role", "app.school_id", "app.player_id", "app.child_ids", "app.teams"])
    ok(`no longer sets '${gone}'`, !all.includes(gone));
  ok("no statement uses session scope (, false)", stmts.every(s => !/, false\)/.test(s.text)));
  ok("identity is parameterised, never interpolated", stmts.every(s => /\$1/.test(s.text)) && !all.includes("'u1'"));

  // Anonymous: empty string → app_user_id() is NULL → matches no assignment.
  const anon = sessionConfigStatements(null);
  ok("null principal → empty user id", anon.find(s => s.text.includes("app.user_id"))?.params[0] === "");
  ok("...set transaction-local (, true), both", anon.length === 2 && anon.every(s => /, true\)$/.test(s.text)));
  ok("ANON carries no identity", ANON.userId === null && ANON.deviceId === null);

  // The pad: the credential, then its narrowing — all transaction-local.
  const pad = sessionConfigStatements({ userId: "u1", deviceId: "dev-a", scope: "pad", matchId: "m1", credentialId: "c1" });
  ok("a pad principal names its credential to app_session_begin()", pad[0].params[2] === null && pad[0].params[4] === "c1");
  ok("...then sets app.scope and app.match_id, transaction-local",
     pad.length === 3 && pad.slice(1).every(s => /, true\)$/.test(s.text)) && pad[1].params[0] === "pad" && pad[2].params[0] === "m1");
  ok("a pad principal with no credential is refused here", (() => { try { sessionConfigStatements({ userId: "u1", deviceId: "d", scope: "pad", matchId: "m1" }); return false; } catch (/** @type {any} */ e) { return e.code === "pad_scope_without_credential"; } })());
}

// ── The pooling-leak guard: prove context cannot bleed ──
group("No context bleed across a shared (pooled) connection");
{
  // Fake client recording every statement; simulates one physical connection
  // reused by two requests, as a pool would.
  /** @type {{ text: string, params: any[] | undefined }[]} */
  const log = [];
  /** @type {import("../api-types.mjs").Db} */
  const client = { query: async (text, params) => { log.push({ text: text.trim(), params }); return { rows: [] }; } };

  const A = { userId: "uA", deviceId: "dev-a", sessionId: SID, epoch: 0 };
  const B = { userId: "uB", deviceId: "dev-b", sessionId: SID, epoch: 0 };

  await withPrincipal(client, A, async c => { await c.query("select * from player"); });
  await withPrincipal(client, B, async c => { await c.query("select * from player"); });

  const begins = log.filter(l => l.text === "BEGIN").length;
  const commits = log.filter(l => l.text === "COMMIT").length;
  ok("each request has its own transaction", begins === 2 && commits === 2);

  const aId = log.find(l => l.text.includes("app_session_begin") && l.params?.[0] === "uA");
  const bId = log.find(l => l.text.includes("app_session_begin") && l.params?.[0] === "uB");
  ok("A sets uA, B sets uB (context re-established per txn)", !!aId && !!bId);
  ok("all config is LOCAL so it dies at COMMIT (no leak)", log.filter(l => l.text.includes("set_config")).every(l => /, true\)/.test(l.text)));

  // ordering: BEGIN before the identity before the query before COMMIT
  const idx = (/** @type {string} */ t) => log.findIndex(l => l.text === t || l.text.includes(t));
  ok("ordering BEGIN → app_session_begin → query → COMMIT",
     idx("BEGIN") < idx("app_session_begin") && idx("app_session_begin") < idx("select * from player") && idx("select * from player") < idx("COMMIT"));
}

// ── A refused session is a 401, and nothing runs ──
group("A session the database refuses (db/85)");
{
  /** @type {string[]} */
  const log = [];
  const client = { query: async (/** @type {string} */ t) => {
    log.push(t.trim());
    if (t.includes("app_session_begin")) throw Object.assign(new Error("session_revoked"), { code: "28000" });
    return { rows: [] };
  } };
  let caught = null, ran = false;
  try { await withPrincipal(client, { userId: "uA", deviceId: "dev-a", sessionId: SID, epoch: 0 }, async () => { ran = true; }); }
  catch (/** @type {any} */ e) { caught = e; }
  ok("it is an AuthError, 401 session_revoked", caught instanceof AuthError && caught.code === "session_revoked" && caught.status === 401);
  ok("...the handler never ran", !ran);
  ok("...and the transaction is rolled back", log.includes("ROLLBACK") && !log.includes("COMMIT"));
  // Any other failure there is not dressed up as a sign-out.
  const other = { query: async (/** @type {string} */ t) => { if (t.includes("app_session_begin")) throw Object.assign(new Error("x"), { code: "42883" }); return { rows: [] }; } };
  let e2 = null;
  try { await withPrincipal(other, { userId: "uA", deviceId: "dev-a", sessionId: SID, epoch: 0 }, async () => {}); } catch (/** @type {any} */ e) { e2 = e; }
  ok("another database error stays itself", e2 && !(e2 instanceof AuthError) && /** @type {any} */ (e2).code === "42883");
}

// ── Rollback releases context even on error ──
group("Rollback on error");
{
  /** @type {string[]} */
  const log = [];
  const client = { query: async (/** @type {string} */ t) => { log.push(t.trim()); if (t.includes("boom")) throw new Error("boom"); return { rows: [] }; } };
  let caught = false;
  try { await withPrincipal(client, { userId: "uA", deviceId: "dev-a", sessionId: SID, epoch: 0 }, async c => c.query("boom")); }
  catch { caught = true; }
  ok("error propagates", caught);
  ok("ROLLBACK issued (context discarded)", log.includes("ROLLBACK"));
  ok("no COMMIT after failure", !log.includes("COMMIT"));
}

// ── The second sign-in step, said on the wire (db/209) ──
// The live proof is tools/smoke-second-step.mjs; this pins the statements and
// the answer's shape.
group("The second sign-in step");
{
  const { withStepHeaders, noteStep, stepAnswer } = await import("./second-step.mjs");
  /**
   * One connection as Postgres keeps it: `states` is what each person's
   * request begins as, and what is covered lasts for its transaction alone.
   * @param {Record<string, string>} states
   */
  const connection = (states) => {
    /** @type {string[]} */
    const log = [];
    let covered = "", aborted = false;
    /** @type {Set<(n: { message: string }) => void>} */
    const ears = new Set();
    const query = async (/** @type {string} */ text, /** @type {any[]} */ params = []) => {
      const t = text.trim();
      log.push(t);
      if (t.startsWith("select current_setting('app.step_covered'")) {
        if (aborted) throw Object.assign(new Error("aborted"), { code: "25P02" });
        const rows = [{ covered }];
        covered = "";
        return [{ rows }, { rows: [] }];
      }
      if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(t)) { covered = ""; aborted = false; return { rows: [] }; }
      if (t.includes("app_session_begin")) return { rows: [{ step: states[params[0]] ?? null, by: "", kept: "discipline.read" }] };
      if (t === "covers") { covered = "discipline.read"; return { rows: [] }; }
      if (t === "raises") { for (const hear of ears) { hear({ message: "step_covered:discipline.record" }); hear({ message: "something else" }); } aborted = true; covered = ""; throw Object.assign(new Error("refused"), { code: "42501" }); }
      return { rows: [] };
    };
    return { log, ears, client: /** @type {any} */ ({ query, on: (/** @type {string} */ _, /** @type {any} */ f) => ears.add(f), removeListener: (/** @type {string} */ _, /** @type {any} */ f) => ears.delete(f) }) };
  };
  const person = (/** @type {string} */ userId) => /** @type {import("./auth.mjs").Principal} */ ({ userId, deviceId: "d", sessionId: SID, epoch: 0 });
  const one = connection({ stale: "stale", other: "not_needed" });

  const first = person("stale"), second = person("other"), third = person("stale");
  await withPrincipal(one.client, first, (c) => c.query("covers"));
  await withPrincipal(one.client, second, (c) => c.query("covers"));
  await withPrincipal(one.client, third, async () => {});
  ok("two people in turn on one connection: the first's is his", first.step?.state === "stale" && first.step.covered.join() === "discipline.read");
  ok("...the second, not asked, has nothing", !("step" in second));
  ok("...and the first again starts with nothing covered", third.step?.covered.length === 0);
  ok("read in the COMMIT's own trip; for a person not asked, the COMMIT is as it was",
     one.log.filter((t) => t === "COMMIT").length === 1 && one.log.filter((t) => /step_covered', true\) as covered; COMMIT$/.test(t)).length === 2);

  const thrown = person("stale");
  const e1 = await withPrincipal(one.client, thrown, async (c) => { await c.query("covers"); throw new Error("no_such_thing"); }).catch((e) => e);
  ok("an error thrown mid-route: the note is kept, the error is itself", e1.message === "no_such_thing" && thrown.step?.covered.join() === "discipline.read");
  const raised = person("stale");
  one.log.length = 0;
  const e2 = await withPrincipal(one.client, raised, (c) => c.query("raises")).catch((e) => e);
  ok("an error the database raised: still itself, rolled back, the state known", e2.code === "42501" && one.log.at(-1) === "ROLLBACK" && raised.step?.state === "stale");
  ok("...and what was kept shut is heard from the database's notice", raised.step?.covered.join() === "discipline.record");
  ok("nobody is left listening on the connection", one.ears.size === 0);

  await withPrincipal(connection({ "": "stale" }).client, ANON, (c) => c.query("covers"));
  ok("nobody: the shared principal is never written on", !("step" in ANON));

  /** Serve one answer, as the server does. @param {import("./auth.mjs").Principal | null} p @param {number} status @param {unknown} body @param {string} [url] @param {string} [method] */
  const serve = async (p, status, body, url = "/api/some-act", method = "POST") => {
    /** @type {any} */
    let sent = null;
    const res = /** @type {any} */ ({ headersSent: false, writeHead(/** @type {number} */ s, /** @type {any} */ h) { sent = { status: s, headers: h }; return res; } });
    await withStepHeaders(/** @type {any} */ ({ method, url }), res, async () => {
      if (p) noteStep(p);
      const a = stepAnswer(status, body);
      res.writeHead(a.status, { "content-type": "application/json", "access-control-expose-headers": "x-scrbrd-rows" });
      sent.body = a.body;
    });
    return sent;
  };
  const plain = { "content-type": "application/json", "access-control-expose-headers": "x-scrbrd-rows" };
  let r = await serve(second, 404, { error: "no_such_share" });
  ok("not asked: the answer and its headers are untouched", r.status === 404 && r.body.error === "no_such_share" && JSON.stringify(r.headers) === JSON.stringify(plain));
  r = await serve(first, 200, { rows: [] });
  ok("covered, and answered: the rows stay, the headers say it", r.status === 200 && r.headers["scrbrd-second-step"] === "stale" && r.headers["scrbrd-covered"] === "discipline.read"
     && r.headers["access-control-expose-headers"] === "x-scrbrd-rows, scrbrd-second-step, scrbrd-covered");
  for (const [status, error] of /** @type {[number, string][]} */ ([[404, "no_such_share"], [403, "office_only"], [422, "not_permitted"], [500, "42501"]])) {
    r = await serve(first, status, { error, detail: "what it was" });
    ok(`covered, and refused (${status} ${error}): 403 second_step_needed, and nothing else`, r.status === 403 && JSON.stringify(r.body) === '{"error":"second_step_needed"}');
    r = await serve(third, status, { error, detail: "what it was" });
    ok("...with nothing covered, the refusal it was", r.status === status && r.body.error === error && r.body.detail === "what it was" && !("scrbrd-covered" in r.headers));
  }
  r = await serve(first, 409, { error: "changed_since" });
  ok("an answer that is no refusal is left alone", r.status === 409 && r.body.error === "changed_since");
  r = await serve({ ...person("x"), step: { state: "fresh", covered: [], by: "key" } }, 403, { error: "office_only" });
  ok("passed: a refusal is a refusal", r.status === 403 && r.body.error === "office_only" && r.headers["scrbrd-second-step"] === "fresh");
  r = await serve({ ...person("x"), step: { state: "fresh", covered: ["user.invite"], by: "code" } }, 403, { error: "office_only" });
  ok("passed with a printed code, and the act wants the phone: said, and why", r.status === 403 && r.body.error === "second_step_needed" && r.headers["scrbrd-second-step"] === "code");
  r = await serve({ ...person("x"), step: { state: "fresh", covered: ["discipline.write"], by: "key" } }, 403, { error: "office_only" });
  ok("passed, for a role nobody has confirmed: it waits", r.body.error === "second_step_needed" && r.headers["scrbrd-second-step"] === "waiting");
  r = await serve({ ...person("x"), step: { state: "stale", covered: ["player.identity.read"] } }, 403, { error: "office_only" });
  ok("a roster row masked on the way refuses nobody: the refusal is a true one", r.status === 403 && r.body.error === "office_only");
  r = await serve({ ...person("x"), step: { state: "stale", covered: ["discipline.read"] } }, 403, { error: "module_disabled" });
  ok("a module switched off is not the step's", r.body.error === "module_disabled");

  // A read says what its route covers of what she holds, and nothing the records said.
  const reader = (/** @type {string[]} */ covered) => ({ ...person("x"), step: { state: "stale", covered, kept: ["discipline.read", "guardian.link.manage"], by: "" } });
  for (const url of ["/api/read/disciplinary_records?playerId=1", "/api/players/abc/own-signin"]) {
    const none = await serve(reader([]), 200, { rows: [] }, url, "GET"), had = await serve(reader([url.includes("read") ? "discipline.read" : "guardian.link.manage"]), 200, { rows: [] }, url, "GET");
    ok(`${url}: the same headers with a record behind it and without`, JSON.stringify(none) === JSON.stringify(had) && Boolean(none.headers["scrbrd-covered"]));
  }
  r = await serve(reader(["guardian.link.manage"]), 404, { error: "no_such_player" }, "/api/players/abc/own-signin", "GET");
  ok("a read its gate refused for the step alone says so", r.status === 403 && r.body.error === "second_step_needed" && r.headers["scrbrd-covered"] === "guardian.link.manage");
  r = await serve(reader([]), 403, { error: "not_permitted" }, "/api/players/abc/own-signin", "GET");
  ok("...and one refused for want of something else is refused as it was", r.body.error === "not_permitted" && !("scrbrd-covered" in r.headers));
  r = await serve(reader([]), 200, { rows: [] }, "/api/read/fixtures", "GET");
  ok("a route that covers nothing says the state alone", r.headers["scrbrd-second-step"] === "stale" && !("scrbrd-covered" in r.headers));
  r = await serve({ ...person("x"), step: { state: "stale", covered: [], kept: [], by: "" } }, 200, { rows: [] }, "/api/safeguarding/shares", "GET");
  ok("shares: asked of everybody who has not passed, holding nothing", r.headers["scrbrd-covered"] === "safeguarding.concern.read");
  {
    const was = console.error; const said = /** @type {string[]} */ ([]);
    console.error = (/** @type {any[]} */ ...a) => { said.push(a.join(" ")); };
    try { r = await serve(reader(["discipline.read"]), 200, { rows: [] }, "/api/players/11111111-1111-1111-1111-111111111111/new-thing", "GET"); } finally { console.error = was; }
    ok("something a route is not listed for is said, and logged without the id", r.headers["scrbrd-covered"] === "discipline.read" && said.length > 0 && /new-thing kept shut discipline\.read/.test(said[0]) && !/1111/.test(said[0]));
  }
  const [x, y] = await Promise.all([serve(first, 200, {}), serve(second, 200, {})]);
  ok("two requests side by side keep to their own", x.headers["scrbrd-second-step"] === "stale" && !("scrbrd-second-step" in y.headers));
}

// ── Middleware ──
group("Auth middleware");
{
  const mw = authMiddleware({ secret: SECRET });
  /** @param {Record<string, string>} headers */
  const run = async (headers) => {
    /** @type {{ headers: Record<string, string>, principal?: any }} */
    const req = { headers }; let status = 200, nexted = false;
    /** @type {any} */
    let body = null;
    /** @type {import("../api-types.mjs").ApiResponse} */
    const res = { status: c => (status = c, res), json: b => (body = b, res) };
    await mw(req, res, () => { nexted = true; });
    return { req, status, body, nexted };
  };
  const good = signToken({ userId: "uCoach", deviceId: "dev-a", sessionId: SID, epoch: 0 }, SECRET);
  let r = await run({ authorization: `Bearer ${good}` });
  ok("valid token → principal attached + next()",
     r.nexted && r.req.principal.userId === "uCoach" && r.req.principal.deviceId === "dev-a");

  r = await run({});
  ok("missing token → 401 (requireAuth default)", r.status === 401 && r.body.error === "missing_token");

  r = await run({ authorization: "Bearer garbage.token.here" });
  ok("bad token → 401 with code", r.status === 401 && typeof r.body.error === "string");

  // A device named in a header is NOT identity — only the signed one counts.
  r = await run({ authorization: `Bearer ${good}`, "x-device-id": "dev-stolen" });
  ok("a header cannot restate the device", r.req.principal.deviceId === "dev-a");

  const mwOpen = authMiddleware({ secret: SECRET, requireAuth: false });
  /** @type {{ headers: {}, principal?: import("./auth.mjs").Principal }} */
  let req2 = { headers: {} }, ok2 = false;
  // A response that must never be used: optional auth never answers.
  await mwOpen(req2, /** @type {any} */ ({ status: () => ({ json: () => {} }) }), () => { ok2 = req2.principal === ANON; });
  ok("optional-auth route → ANON principal", ok2);
}

// ── Magic link ──
group("Magic-link login");
{
  const SECRET = "a-server-secret";
  const { raw, hash, expiresInSec } = newMagicCode(SECRET);
  ok("raw code is opaque + long", typeof raw === "string" && raw.length >= 24);
  ok("stored hash ≠ raw code", hash !== raw);
  ok("hash verifies the raw code", magicHash(raw, SECRET) === hash);
  ok("wrong code fails", magicHash("wrong", SECRET) !== hash);

  // KEYED WITH THE SERVER SECRET, not a constant in the source. It used to be
  // HMAC'd with the literal "scrbrd-magic-link" — a public value in a public
  // function, so the "hash" was a pure function anybody could compute. With
  // 192-bit codes that was not exploitable and it was still the wrong shape.
  ok("a different server produces a different hash for the same code",
     magicHash(raw, "another-server-secret") !== hash);
  ok("hashing without a secret is refused, not silently unkeyed", (() => {
    try { magicHash(raw, ""); return false; } catch { return true; }
  })());

  // An office-issued code outlives an emailed one on purpose: it is written on
  // an enrolment letter and set up that evening, not clicked within a minute.
  ok("an office code lasts days, not minutes", expiresInSec >= 24 * 60 * 60);
  ok("...and the caller can still ask for a short one",
     newMagicCode(SECRET, 900).expiresInSec === 900);

  // Two codes are never the same code.
  ok("codes do not repeat",
     new Set(Array.from({ length: 50 }, () => newMagicCode(SECRET).raw)).size === 50);
}

// ── Issue a code by the account (db/122 §1d) ──
// The screens name the account by its id; the address is read server-side
// under the caller's own row security, and login_code_issue() decides.
group("Issue a code by the account");
{
  const { issueLoginCode } = await import("./auth-db.mjs");
  const UID = "88888888-0000-0000-0000-000000000006";
  /** @param {(t: string, p: any) => any[]} answer */
  const fakeDb = (answer) => {
    /** @type {{ text: string, params: any }[]} */
    const log = [];
    return { log, db: /** @type {any} */ ({ query: async (/** @type {string} */ text, /** @type {any} */ params) => { log.push({ text, params }); return { rows: answer(text, params) ?? [] }; } }) };
  };
  let f = fakeDb((t) => t.includes("from app_user") ? [{ email: "pupil@example.invalid" }]
                     : t.includes("login_code_issue") ? [{ ok: true, reason: null, expires_at: "2026-11-01T00:00:00Z" }] : []);
  let out = await issueLoginCode(f.db, SECRET, { userId: UID });
  ok("by id: the account's address is read under the caller's identity, then the door is asked with it",
     f.log[0]?.text.includes("from app_user where id = $1") && f.log[0]?.params?.[0] === UID
     && f.log[1]?.text.includes("login_code_issue($1, $2, $3)") && f.log[1]?.params?.[0] === "pupil@example.invalid");
  ok("...and the answer carries the code, not the address", out.ok === true && typeof out.code === "string" && !JSON.stringify(out).includes("@"));
  f = fakeDb((t) => t.includes("login_code_issue") ? [{ ok: false, reason: "office_only" }] : t.includes("from app_user") ? [{ email: "pupil@example.invalid" }] : []);
  const refused = await issueLoginCode(f.db, SECRET, { userId: UID }).then(() => null, (e) => e);
  ok("a pupil's code for someone who is not the office: office_only, from the database", refused instanceof AuthError && refused.code === "office_only");
  f = fakeDb(() => []);
  const unseen = await issueLoginCode(f.db, SECRET, { userId: UID }).then(() => null, (e) => e);
  ok("an account the caller cannot read: not_permitted, and the door is never asked",
     unseen?.code === "not_permitted" && !f.log.some((l) => l.text.includes("login_code_issue")));
  f = fakeDb(() => []);
  const bad = await issueLoginCode(f.db, SECRET, { userId: "not-an-id" }).then(() => null, (e) => e);
  ok("an id that is not one: not_permitted, nothing asked", bad?.code === "not_permitted" && f.log.length === 0);
  f = fakeDb((t) => t.includes("login_code_issue") ? [{ ok: true, reason: null, expires_at: "2026-11-01T00:00:00Z" }] : []);
  await issueLoginCode(f.db, SECRET, { email: "coach@example.invalid" });
  ok("by email, as before: the door is asked with the address given", f.log.length === 1 && f.log[0].params[0] === "coach@example.invalid");
}

console.log(`\n${"─".repeat(52)}\nAUTH SUITE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
