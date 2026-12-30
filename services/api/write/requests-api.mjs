/**
 * SCRBRD — asking for a role, and answering.
 *
 * Nobody assigns themselves anything. A signed-in person (a Google account
 * with no school, or anybody already here) asks for a role at a school with
 * POST /api/requests; somebody who may grant that role at that school answers
 * through decide_role_request(), which checks the decider's authority itself.
 * See the note above role_request in db/08.
 *
 * /api/schools is the one unauthenticated route in this service, through a
 * SECURITY DEFINER function that does one narrow thing. The stranger's
 * sign-up, POST /api/onboard, is retired (EXPERIENCE_PASS Q13, slice 3a): it
 * opened an account for a typed address, with a school and a role label,
 * and no screen calls it since the role-tile sign-up went. One door now:
 * Google or the office's code, then a request from the no-school home.
 *
 * ENROLMENT is the same machinery pointed the other way — the office opening
 * an account for somebody already in the building, instead of waiting to be
 * asked. See enrol_person() in db/08 for why it answers a request rather than
 * writing the assignment itself.
 */
import { runAsPrincipal, issueLoginCode } from "../auth/auth-db.mjs";
import { COOLDOWN_WORDS, PUPIL_WAITING_WORDS } from "./register-api.mjs";
import { formOf, pageWaits, recordFormOnFile } from "./pupil-signin-api.mjs";
import { bornOf, familyClaim } from "./family-register-api.mjs";
import { readIdentityNumber } from "@scrbrd/policy/identity-number";
/** @import { IdentityKeeper } from "./identity-number-api.mjs" */
import { inviteTag } from "./team-invite-api.mjs";
import { PUPIL_FILES, starts } from "./pupil-files.mjs";
import { NO_CODE_ROLES, TEAM_SCOPED_ROLES } from "@scrbrd/policy/roles";
/** @import { RouteDeps, ApiRequest, ApiResponse, Handler } from "../api-types.mjs" */
// A caught error is `any` to the checker (CaughtError in api-types.mjs):
// pg's carry a SQLSTATE `code`, this module's own carry an HTTP `status`.

const err = (/** @type {string} */ code, status = 400) => Object.assign(new Error(code), { status });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (/** @type {unknown} */ v, /** @type {number} */ max) => (v == null || String(v).trim() === "" ? null : String(v).trim().slice(0, max));
// The roles that belong to no school (db/86). Not asked for; assigned.
const PLATFORM_ROLES = Object.freeze(["superadmin", "platformadmin"]);
/** Who is of a side and may be given several at once: never a pupil, who has one. */
const SIDE_STAFF = TEAM_SCOPED_ROLES.filter((r) => r !== "player");
/** More sides than a school plays. */
const SIDES_MAX = 60;
// The roles that make an account a pupil's: app_user_email_seen() (db/118)
// counts an account holding either as a boy's, whose address and sign-in code
// are the office's (db/122 §1d).
const PUPIL_ROLES = Object.freeze(["player", "selfaccess"]);

// A refusal from enrol_person() that is not about authority is not a 403.
// The office is told what cannot be done — this email is another school's,
// this pupil already has an account — rather than that it lacks permission.
/** @type {Record<string, number>} */
const ENROL_STATUS = {
  not_permitted: 403,
  no_such_player: 404,
  player_already_has_an_account: 409,
  email_belongs_to_another_school: 409,
  // db/86: superadmin and platformadmin belong to no school, and an
  // enrolment is always at one. Not a permission problem: nobody may.
  platform_role_needs_no_school: 422,
  // db/197: nobody enrols himself; an account with no school asks from its own.
  own_request: 403,
  asks_from_own_account: 409,
  not_at_present: 409,   // db/251: he can't be given work here now
  answer_his_request: 409,   // db/252: his own request waits under Pupil claims
};

// Ending a role (db/77, role_assignment_end()). Each refusal, its status and
// the sentence the office reads. The words are the screen's: EndRoleButton
// (apps/web/src/views/endrole.jsx) shows `detail` as it comes. None of them
// repeats the reason the office gave.
/** @type {Record<string, [number, string]>} */
export const END_ROLE_REFUSALS = {
  not_signed_in:      [401, "Sign in again to end a role."],
  reason_required:    [422, "Say why this role is ending, in at least ten characters. It goes on the school's record, not to the person."],
  reason_too_long:    [422, "Keep the reason under 2,000 characters."],
  no_such_assignment: [404, "That role is not on the record."],
  not_permitted:      [403, "You cannot end this role. Only somebody who may appoint it at this school can end it — and a parent's role, only somebody who manages guardian links."],
  already_ended:      [409, "This role has already ended."],
  owners_key:         [403, "The owner's key is not ended from a screen."],
  superadmin_only:    [403, "This person holds the owner's key. Only another holder of it may end their roles."],
  last_admin:         [409, "This is your last role that can appoint people here. Ask someone else to end it, so the school is never left without anyone who can."],
  own_dso:            [403, "You cannot end your own safeguarding appointment. The principal or the provincial DSO ends it."],
  dso_blocked:        [409, "This appointment cannot be ended from here. Ask the provincial DSO."],
  support_session:    [409, "This is a support session. End it from the support screen, which closes its record too."],
  last_verified_link: [409, "This is the last verified parent or guardian of a child under eighteen. Link and verify the new guardian first, then end this role."],
  refused:            [409, "The database refused to end this role."],
};

// "Ask SCRBRD to add my school" (db/158, EXPERIENCE_PASS Q22). Each refusal
// of the two doors and its status; the words are the screens'
// (apps/web/src/lib/schoolAsk.js), keyed on the same codes.
/** @type {Record<string, number>} */
export const SCHOOL_ASK_STATUS = {
  not_signed_in: 401,
  ask_a_teacher: 403,
  name_required: 422,
  town_required: 422,
  job_invalid:   422,
  already_asked: 409,
  too_many_open: 409,
};
/** @type {Record<string, number>} */
export const SCHOOL_DECIDE_STATUS = {
  not_permitted:   403,
  state_invalid:   422,
  no_such_request: 404,
  own_request:     403,
  already_decided: 409,
  lapsed:          409,
};
/**
 * Accept, which makes the school (db/241): what cannot be done yet, and its
 * status. Everything else it says is a field to fix, 422. `seems_here` carries
 * the schools of much the same name, so the owner can say it is another.
 * @type {Record<string, number>}
 */
export const SCHOOL_ACCEPT_STATUS = {
  not_permitted: 403, not_confirmed: 403, pass_first: 403, own_request: 403, not_yourself: 403,
  no_such_request: 404,
  already_decided: 409, lapsed: 409, seems_here: 409, account_here: 409, account_barred: 409, email_belongs_to_another_school: 409,
};
// The job list, as db/158's CHECK has it. Refused here too, so a typo is a
// 422 before the database is asked.
export const SCHOOL_ASK_JOBS = Object.freeze(["coach", "teacher", "sport", "office", "head", "parent", "other"]);

/** @param {RouteDeps & { numbers: IdentityKeeper }} deps @returns {Record<string, Handler>} */
export function requestRoutes({ pool, secret, numbers }) {
  /** @param {(req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (/** @type {any} */ e) {
      // db/86's constraint is named for its refusal code; say it as the
      // functions do, whichever door reached it.
      if (e.code === "23514" && e.constraint === "platform_role_needs_no_school") return res.status(422).json({ error: e.constraint });
      // db/93: this person is paused from asking after repeated declined
      // parent claims. Their own account's state, so saying so tells them
      // nothing about anybody else; a DSO lifts it, or it ends by itself.
      if (e.code === "23514" && e.constraint === "request_cooldown") return res.status(409).json({ error: "request_cooldown", detail: COOLDOWN_WORDS });
      // db/168: an account that said it is a pupil under 18, its claim still
      // waiting, asks for nothing. His own account's state, said as that.
      if (e.code === "23514" && e.constraint === "pupil_claim_waiting") return res.status(403).json({ error: "ask_your_school_office", detail: PUPIL_WAITING_WORDS });
      if (e.code === "23514") return res.status(422).json({ error: "not_requestable", detail: e.message });
      if (e.code === "23505") return res.status(422).json({ error: "already_pending" });
      if (e.code === "23503") return res.status(404).json({ error: "no_such_school" });
      const status = e.code === "42501" ? 403 : (e.status || 500);
      res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
    }
  };
  const fields = (/** @type {any} */ b) => {   // the request body, unvalidated
    const role = String(b.role ?? "").trim();
    if (!/^[a-z]{3,30}$/.test(role)) throw err("role_invalid");
    if (!UUID.test(String(b.schoolId ?? ""))) throw err("school_required");
    const team = clean(b.teamCode, 8);
    if (team && !/^[A-Z0-9]{2,8}$/.test(team)) throw err("team_code_invalid");
    return { role, school: b.schoolId, team, note: clean(b.note, 300) };
  };
  // db/86: superadmin and platformadmin belong to no school, and a request is
  // always at one, so granting one never works (decide_role_request refuses).
  // Refused when it is FILED, not left pending for an answer that cannot
  // come. The same code the enrol
  // path's refusal uses (ENROL_STATUS), so the screens say it one way.
  const refusePlatformRole = (/** @type {string} */ role) => {
    if (PLATFORM_ROLES.includes(role)) throw err("platform_role_needs_no_school", 422);
  };

  return {
    // GET /api/schools — id and name, for choosing one; and `parentStarts` where a pupil under 18 may not send his own request (db/249).
    schools: handle(async () => ({ rows: (await pool.query(`select s.id, s.name, feature_enabled($1, s.id, null) as own from public_schools() s`, [PUPIL_FILES])).rows
      .map((r) => ({ id: r.id, name: r.name, ...starts(r.own !== true) })) })),

    // POST /api/requests { role, schoolId, teamCode?, playerId?, note?, born?, idNumber?, idKind?, idCountry?, invite? } — a signed-in person asks for another role
    //
    // A TEAM LINK (db/196, INVITE_LINKS §4): `invite`, the token of the link
    // the asker came through, tags the request before the family list is
    // tried, so the list's notice and the office's line can name the link.
    // `invite` in the answer is 'tagged', 'paused' or 'untagged'; the request
    // is filed whatever it says.
    //
    // THE FAMILY LIST (db/174, SCRBRD-140 Q1, Q2). A parent's guardian request,
    // or a pupil's own `player` request, may carry `born`: the child's date of
    // birth as she typed it. Right after the request is filed it is tried
    // against the school's family list, in the same transaction, and dropped:
    // it is never stored, never logged and never in the note. `family` is
    // 'linked' (her link is written, consent pending: she reads and agrees to
    // the terms next), 'in' (a pupil of 18 given `player`), or 'sent' for
    // everything else, whatever the reason, so the answer says nothing about
    // whether a child is on a list.
    request: handle(async (req) => {
      const b = req.body || {};
      const f = fields(b);
      refusePlatformRole(f.role);
      const player = b.playerId == null ? null : String(b.playerId);
      if (player && !UUID.test(player)) throw err("player_invalid");
      const born = bornOf(b.born);
      // db/232, the seventh condition: a parent may type the child's ID number.
      // One that can't be a number is said at once, which tells her nothing of
      // any child. What goes on is its fingerprint, compared and dropped.
      const typed = f.role === "guardian" ? readIdentityNumber({ kind: b.idKind, country: b.idCountry, number: b.idNumber }) : null;
      if (typed && !typed.ok) throw err(typed.reason, 422);
      const number = typed?.ok ? { fingerprint: numbers.fingerprint(f.school, typed), keyId: numbers.fingerprintKeyId } : null;
      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const { rows } = await client.query(
          `insert into role_request (person_id, role, school_id, team_code, player_id, note)
           values (app_user_id(), $1, $2, $3, $4, $5) returning id, state`, [f.role, f.school, f.team, player, f.note]);
        if (!rows.length) throw err("not_permitted", 403);
        const invite = await inviteTag(client, rows[0].id, b.invite);
        const family = await familyClaim(client, rows[0].id, f.role, born, number);
        return { id: rows[0].id, state: family === "sent" ? rows[0].state : "granted", family, invite };
      });
    }),

    // POST /api/requests/:id/withdraw
    withdraw: handle(async (req) =>
      runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const { rowCount } = await client.query(
          `update role_request set state = 'withdrawn' where id = $1 and state = 'pending'`, [req.params.id]);
        return { withdrawn: rowCount };
      })),

    // POST /api/users { email, name, role, schoolId, teamCode?, playerId?, note?, withCode?,
    //                   formOnFile?, formSignedBy?, formSignedOn? }
    //                 | { userId, role, schoolId, teamCode?, playerId?, note?, withCode? }
    //
    // ADD A ROLE BY THE ACCOUNT (db/122, Kameel 29 Oct 2026: "Close both
    // doors, and add-role uses the account id"). With `userId` the account is
    // the one named, read under the caller's own row security (app_user_read,
    // db/09: the rows People lists him), and its address and name are taken
    // from it here: a pupil's login email is the office's alone (db/118), so
    // the director of sport adds a role to his account without being given
    // it. The address never leaves the server; the answer carries ids only.
    //
    // The office enrolling somebody already on the roster. With `withCode` the
    // login code is issued in the same breath and returned ONCE — there is no
    // email channel yet, so the office reads it off the screen and hands it
    // over on paper, which is exactly how the existing invite route works.
    //
    // A failure to issue the code does NOT fail the enrolment: the account is
    // real either way, and the office can ask for a code again. Saying the
    // account was not created because the code could not be printed would be
    // a lie about what is in the database.
    enrol: handle(async (req) => {
      const b = req.body || {};
      const f = fields(b);
      const account = b.userId == null || b.userId === "" ? null : String(b.userId);
      if (account && !UUID.test(account)) throw err("user_invalid");
      let email = String(b.email ?? "").trim();
      let name = String(b.name ?? "").trim();
      if (!account && name.length < 2) throw err("name_required");
      const player = b.playerId == null ? null : String(b.playerId);
      if (player && !UUID.test(player)) throw err("player_invalid");
      // db/169 (Kameel, 20 Nov, A): a pupil's role names the boy it is. The
      // database refuses one that does not (enrol_person(), the grant door);
      // said here first, before anything is asked of it.
      if (PUPIL_ROLES.includes(f.role) && !player) throw err("player_required");
      // db/198 (Kameel, 17 Dec 2026): a guardian always signs in with her own
      // Google account, so no code goes with a guardian's enrolment. Refused
      // here, before anything is written; login_code_issue() refuses it too.
      if (NO_CODE_ROLES.includes(f.role) && b.withCode === true) throw err("guardian_signs_in_with_google", 422);
      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        if (account) {
          const { rows: [u] } = await client.query(`select email, name from app_user where id = $1`, [account]);
          // An account this caller cannot read is one he cannot add a role to.
          if (!u) throw err("not_permitted", 403);
          email = u.email; name = u.name;
        }
        // A PUPIL'S ACCOUNT AND HIS CODE ARE THE OFFICE'S (db/122 §1d; Kameel,
        // 29 Oct 2026: "issuing a pupil's sign-in code belongs to the office
        // alone ... The director of sport still adds roles by account id").
        // Asked here, before enrol_person() writes anything, by the same two
        // tests the database's doors use: app_user_email_seen() for an account
        // that exists (login_code_issue()'s own rule), and guardian.link.manage
        // at this school (who app_user_email_seen() shows a pupil's address
        // to) for a pupil's account being opened. Asked after the code would
        // be too late: enrol_person() has opened the account by then, and the
        // refused code would leave it half made. A role added by the account's
        // id with no code goes on as before.
        const pupilRole = PUPIL_ROLES.includes(f.role);
        const withCode = b.withCode === true;
        if ((pupilRole && (!account || withCode)) || (account && withCode)) {
          const { rows: [g] } = await client.query(
            `select app_user_email_seen($1::uuid, $2::uuid, '@') is null as withheld,
                    app_can('guardian.link.manage', $2::uuid, '*'::text,
                            '00000000-0000-0000-0000-000000000000'::uuid,
                            '00000000-0000-0000-0000-000000000000'::uuid) as office`,
            [account, f.school]);
          if ((pupilRole && !g?.office) || (account && withCode && g?.withheld !== false)) {
            throw err("office_only", 403);
          }
        }
        const { rows } = await client.query(
          `select * from enrol_person($1, $2, $3, $4, $5, $6, $7)`,
          [email, name, f.role, f.school, f.team, player, f.note]);
        const r = rows[0] ?? { ok: false, reason: "no_result" };
        if (r.ok === false) throw err(r.reason || "refused", ENROL_STATUS[r.reason] ?? 422);
        // db/169 (Q12): "The signed consent form is on file", ticked by the office
        // for a pupil under 18, recorded under its name in this transaction,
        // AFTER the grant door has written his roles (his own link 'pending'):
        // the yes then stamps it 'granted' and opens him. Not before: a yes
        // recorded first opens a boy whose claim the office recognised
        // through the grant door by itself, and enrol_person() then refuses
        // the boy as player_already_has_an_account. A refusal here rolls the
        // grant back with it.
        if (b.formOnFile === true && player && PUPIL_ROLES.includes(f.role)) await recordFormOnFile(client, player, formOf(b));
        const out = { userId: r.user_id, assignmentId: r.assignment_id, ...(r.reason === "second_person" ? { waits: true } : {}), ...(player && PUPIL_ROLES.includes(f.role) ? await pageWaits(client, player) : {}) };
        if (b.withCode !== true) return out;
        try {
          const { code, expiresAt } = await issueLoginCode(client, secret, { email });
          return { ...out, code, expiresAt };
        } catch (/** @type {any} */ e) {
          return { ...out, code: null, codeError: e.message || "code_not_issued" };
        }
      });
    }),

    // POST /api/assignments/:id/end { reason }
    //
    // Ending one role: role_assignment_end() (db/77) decides everything —
    // who may (whoever may grant it there), who may not (the owner's key, a
    // superadmin's roles from below, your own last key, your own DSO
    // appointment, a minor's last verified guardian) — and answers with a
    // code, which this turns into a status and the office's words. The row
    // is withdrawn, never deleted; the person is told, without the reason.
    endAssignment: async (req, res) => {
      const id = String(req.params?.id ?? "");
      if (!UUID.test(id)) return res.status(404).json({ error: "no_such_assignment", detail: END_ROLE_REFUSALS.no_such_assignment[1] });
      const reason = typeof req.body?.reason === "string" ? req.body.reason : "";
      try {
        const r = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) =>
          (await client.query(`select * from role_assignment_end($1, $2)`, [id, reason])).rows[0]);
        if (r?.ok) return res.json({ id, ended: true });
        const code = r?.reason || "refused";
        const [status, words] = END_ROLE_REFUSALS[code] ?? END_ROLE_REFUSALS.refused;
        return res.status(status).json({ error: code, detail: words });
      } catch (/** @type {any} */ e) {
        const status = e.code === "42501" ? 403 : (e.status || 500);
        return res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error"),
                                          ...(status === 403 ? { detail: END_ROLE_REFUSALS.not_permitted[1] } : {}) });
      }
    },

    // POST /api/school-requests { schoolName, town, job }
    //
    // ASK SCRBRD TO ADD MY SCHOOL (db/158, Q22). The account with no school
    // whose school is not in the join list. school_add_request_ask() decides
    // everything (who may, the cap, the duplicate) and answers with a code;
    // this turns the code into a status. It creates no school and links
    // nobody: a person on the platform reads it and answers.
    schoolAsk: async (req, res) => {
      const b = req.body || {};
      const name = typeof b.schoolName === "string" ? b.schoolName.slice(0, 200) : "";
      const town = typeof b.town === "string" ? b.town.slice(0, 200) : "";
      const job = typeof b.job === "string" ? b.job : "";
      if (!SCHOOL_ASK_JOBS.includes(job)) return res.status(422).json({ error: "job_invalid" });
      try {
        const r = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) =>
          (await client.query(`select * from school_add_request_ask($1, $2, $3)`, [name, town, job])).rows[0]);
        if (r?.ok) return res.json({ id: r.request_id, state: "open" });
        const code = r?.reason || "refused";
        return res.status(SCHOOL_ASK_STATUS[code] ?? 422).json({ error: code });
      } catch (/** @type {any} */ e) {
        // db/168: a pupil's claim waiting is "Ask a teacher", as a pupil's account is (db/158).
        if (e.code === "23514" && e.constraint === "pupil_claim_waiting") return res.status(403).json({ error: "ask_a_teacher" });
        const status = e.code === "42501" ? 403 : (e.status || 500);
        return res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
      }
    },

    // POST /api/school-requests/:id/decide { state: "added" | "declined" }
    //
    // The platform's answer (platform.tenant.manage), once. It writes the
    // answer, who gave it and when, and makes no school: "added" here says the
    // school is on SCRBRD already. Making one is schoolAccept, below.
    schoolDecide: async (req, res) => {
      const id = String(req.params?.id ?? "");
      if (!UUID.test(id)) return res.status(404).json({ error: "no_such_request" });
      const state = req.body?.state;
      if (state !== "added" && state !== "declined") return res.status(422).json({ error: "state_invalid" });
      try {
        const r = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) =>
          (await client.query(`select * from school_add_request_decide($1, $2)`, [id, state])).rows[0]);
        if (r?.ok) return res.json({ id, state });
        const code = r?.reason || "refused";
        return res.status(SCHOOL_DECIDE_STATUS[code] ?? 422).json({ error: code });
      } catch (/** @type {any} */ e) {
        const status = e.code === "42501" ? 403 : (e.status || 500);
        return res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error") });
      }
    },

    // POST /api/school-requests/:id/accept
    //   { name, province, phoned: true, number, officeName, officeEmail, notThese?: uuid[], person?: uuid }
    //
    // THE SCHOOL, MADE (db/241; Kameel, 26 Dec 2026). The owner alone, his
    // phone touched just now. school_request_accept() makes the school, names
    // its first office person through enrol_person(), answers the request and
    // keeps who phoned; the code is issued here as the enrol route issues one,
    // in the same transaction, and shown once. A code refused undoes all of it.
    // An address with an account already is answered `account_here` with the
    // name on it, and nothing else of it; `person` is his yes, by its id.
    // A person with a sign-in of his own is given none: he signs in as he does.
    // The same request again answers `already`, with no code: a new one is
    // given from GET /api/platform/school-starts' list.
    schoolAccept: async (req, res) => {
      const id = String(req.params?.id ?? "");
      if (!UUID.test(id)) return res.status(404).json({ error: "no_such_request" });
      const b = req.body || {};
      const text = (/** @type {unknown} */ v) => (typeof v === "string" ? v.slice(0, 300) : "");
      const not = Array.isArray(b.notThese) ? b.notThese.map(String).filter((/** @type {string} */ x) => UUID.test(x)).slice(0, 50) : [];
      try {
        const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client, principal) => {
          const { rows: [r] } = await client.query(`select * from school_request_accept($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9::uuid[], $10::uuid)`,
            [String(principal.sessionId), id, text(b.name), text(b.province), b.phoned === true, text(b.number), text(b.officeName), text(b.officeEmail), not, UUID.test(String(b.person ?? "")) ? b.person : null]);
          if (!r?.ok) return { no: r?.reason ?? "refused", here: r?.here ?? (r?.reason === "account_here" ? { id: r.office_id, name: r.office_name } : null) };
          const made = { schoolId: r.school_id, schoolName: r.school_name, officeId: r.office_id, officeName: r.office_name };
          if (r.reason === "already") return { ...made, already: true };
          if (r.own_signin) return { ...made, ownSignin: true };
          const { code, expiresAt } = await issueLoginCode(client, secret, { userId: r.office_id });
          return { ...made, code, expiresAt };
        });
        if ("no" in out) return res.status(SCHOOL_ACCEPT_STATUS[out.no] ?? 422).json({ error: out.no, ...(out.here ? { detail: out.here } : {}) });
        res.json(out);
      } catch (/** @type {any} */ e) {
        const status = e.code === "42501" ? 403 : (e.status || 500);
        res.status(status).json({ error: e.code === "42501" ? "not_permitted" : status >= 500 ? "error" : (e.message || "error") });
      }
    },

    // GET /api/platform/school-starts: the schools added, whose office has not signed in yet. The owner's; empty to anybody else.
    schoolStarts: handle(async (req) => runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => ({
      rows: (await client.query(`select * from school_starts()`)).rows.map((r) => ({ schoolId: r.school_id, schoolName: r.school_name, officeId: r.office_id, officeName: r.office_name,
        officeEmail: r.office_email, addedAt: r.added_at, number: r.phone_number, codeUntil: r.code_until, ownSignin: r.own_signin, noDso: r.no_dso })) }))),

    // POST /api/requests/:id/decide { grant: boolean, note?, playerId?, teamCode?, teamCodes?, formOnFile?, formSignedBy?, formSignedOn? }
    //
    // A COACH'S SIDES. A coach, an assistant or a team manager is of a side:
    // where the request names none, the office names it, or it is refused
    // (team_required, role_request_grant_as()). `teamCodes` names several, the
    // whole school's only by naming each: the first answers the request, and
    // each other is an appointment of its own through enrol_person(), with its
    // own granted request, so each is on the record and is ended by itself. All
    // or none: one refused rolls back the rest.
    decide: handle(async (req) => {
      const b = req.body || {};
      if (typeof b.grant !== "boolean") throw err("grant_required");
      const player = b.playerId == null ? null : String(b.playerId);
      if (player && !UUID.test(player)) throw err("player_invalid");
      const team = clean(b.teamCode, 8);
      if (b.teamCodes != null && !Array.isArray(b.teamCodes)) throw err("team_code_invalid");
      /** @type {(string | null)[]} */
      const teams = b.teamCodes == null ? [team] : [...new Set(/** @type {unknown[]} */ (b.teamCodes).map((t) => clean(t, 8)))];
      if (b.teamCodes != null && !teams.length && b.grant) throw err("team_required");
      if (teams.length > SIDES_MAX || teams.some((t) => (t || b.teamCodes != null) && !/^[A-Z0-9]{2,8}$/.test(t ?? ""))) throw err("team_code_invalid");
      return runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        const more = b.grant ? teams.slice(1) : [];
        // Who asked, read before the answer: only somebody who may grant it is told.
        const asked = more.length ? (await client.query(
          `select r.role, r.school_id, q.name, q.email from role_request r cross join lateral role_requester(r.id) q where r.id = $1`,
          [req.params.id])).rows[0] : null;
        if (asked && (!SIDE_STAFF.includes(asked.role) || !asked.email)) throw err("one_side_only");
        const { rows } = await client.query(`select * from decide_role_request($1, $2, $3, $4, $5)`,
                                            [req.params.id, b.grant, clean(b.note, 300), player, teams[0] ?? null]);
        const r = rows[0] ?? { ok: false, reason: "no_result" };
        if (r.ok === false) throw err(r.reason || "refused",
          r.reason === "no_such_request" ? 404 : ["not_permitted", "own_request", "guardian_own_family"].includes(r.reason) ? 403 : r.reason === "not_at_present" ? 409 : 422);
        for (const t of more) {
          const { rows: [e] } = await client.query(`select * from enrol_person($1, $2, $3, $4, $5, null, $6)`,
                                                   [asked?.email, asked?.name, asked?.role, asked?.school_id, t, clean(b.note, 300)]);
          if (!e?.ok) throw err(e?.reason || "refused", e?.reason === "not_permitted" ? 403 : 422);
        }
        // db/169 (Q12): the office's tick, recorded after the grant, in this
        // transaction (as the enrol route above, and for the same reason). A
        // refusal of the tick rolls the grant back with it. N12: for a
        // pupil's role only, and for the boy the grant itself recorded on the
        // request (the grant door writes the player it used), not the one sent.
        const { rows: [q] } = b.grant === true ? await client.query(
          `select r.player_id as player, r.role from role_request r where r.id = $1`, [req.params.id]) : { rows: [] };
        const boy = q?.player && PUPIL_ROLES.includes(q.role) ? q.player : null;
        if (boy && b.formOnFile === true) await recordFormOnFile(client, boy, formOf(b));
        return { id: req.params.id, state: b.grant ? "granted" : "declined", assignmentId: r.assignment_id, ...(r.reason === "second_person" ? { waits: true } : {}), ...(boy ? await pageWaits(client, boy) : {}) };
      });
    }),
  };
}
