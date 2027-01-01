/**
 * SCRBRD — a parent asking from home to be let in (docs/design/BOY_NO_EMAIL.md section 2, db/266).
 *
 * Every decision is a db/266 function's, run under the caller's identity; this
 * module turns their codes into statuses and the screens' sentences.
 *
 *   POST /api/join/:token/child { name, born, code? }   the side's link: which child she is here for → { ok: true }, whatever
 *                                         was found. Three a day. It always takes HOME_MS.
 *   GET  /api/parent-askings/mine         the children she has asked for, each asked, in or no
 *   GET  /api/parent-askings              those that wait for the caller, a second person at the school
 *   POST /api/parent-askings/:id { yes }  that person's yes or no
 *   GET  /api/invites/:id/letters         the boys of the side, and who gets no letter
 *   POST /api/invites/:id/letters         the letters, one a boy, each with its own code
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { safeErr } from "../log-safe.mjs";
import { TOKEN } from "./team-invite-api.mjs";
/** @import { RouteDeps, ApiRequest, ApiResponse, Handler } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** How long an asking takes, as a boy's does (pupil-claim-api.mjs CLAIM_MS). */
export const HOME_MS = 700;

/** Each refusal: its status and the sentence the screen shows. @type {Record<string, [number, string]>} */
export const HOME_REFUSALS = {
  not_signed_in:     [401, "Sign in again."],
  not_permitted:     [403, "You can't do that here."],
  // Hers, of the link or her own account: never of the child she typed.
  pupil_account:     [403, "This is a pupil's account. Your parent asks with their own."],
  request_cooldown:  [429, "You can't ask for now. Go to the school office with your ID."],
  name_required:     [422, "Type his name and surname."],
  born_required:     [422, "Choose his date of birth."],
  link_ended:        [409, "This link has ended. Ask his coach for the new one."],
  link_paused:       [409, "This link is paused for now. Ask his coach."],
  try_tomorrow:      [429, "You have asked three times today. Try again tomorrow."],
  // The second person's.
  already_answered:  [409, "Somebody has answered this one already."],
  own_request:       [403, "This one is yours. Somebody else at the school answers it."],
  own_family:        [403, "He is your family. Somebody else at the school answers this one."],
  you_listed:        [403, "You put them on the school's list. Somebody else at the school answers this one."],
  you_printed:       [403, "You printed the letter. Somebody else at the school answers this one."],
  no_record:         [409, "No boy at the school has that name."],
  no_born:           [409, "The school has no date of birth for him. Put it on his record first."],
  born_wrong:        [409, "The date of birth they gave isn't his."],
  adult:             [409, "He is 18 or older. He gives a parent his own yes."],
  in_person:         [409, "The office links his parents itself. Ask them to come in with an ID."],
  link_ended_before: [409, "They were his parent here before, and it was ended. The office links them again on his own page."],
  from_tomorrow:     [409, "They were put on the school's list today. You can say yes from tomorrow."],
  nothing_ties:      [409, "Nothing ties them to him yet: no line on the school's list, and no letter."],
  not_here:          [409, "The office finishes this one. Ask them to come in with an ID."],
  // The office's letters.
  home_off:          [409, "Parents don't ask from home at your school yet."],
  letters_need_link: [409, "Make this side's link first. The letters work while it does."],
  no_letters:        [409, "No boy on this side can have a letter."],
};
/** The database's word for a parent whose link was ended, which is also a screen's for a side's link. @param {string} code */
const second = (code) => (code === "link_ended" ? "link_ended_before" : code);

const err = (/** @type {string} */ code, status = 400, /** @type {Record<string, unknown>} */ extra = {}) => Object.assign(new Error(code), { status, extra });
/** @param {string | null | undefined} code */
const refuse = (code) => {
  const c = code || "not_permitted", [status, words] = HOME_REFUSALS[c] ?? [422, "That could not be done."];
  return err(c, status, { detail: words });
};

/** A parent_home_cards() row, as the second person reads it. @param {any} r */
export const cardRow = (r) => {
  const no = r.refusal == null ? null : second(r.refusal);
  return {
    id: r.id, schoolId: r.school_id, school: r.school_name, asks: r.asks_name ?? null, address: r.address ?? null, typed: r.typed_name,
    boy: r.player_name ?? null, team: r.team_code ?? null, worksAs: r.works_as ?? [], askedOn: r.asked_on,
    bornRight: r.born_right ?? null, listedOn: r.listed_on ?? null, listedBy: r.listed_by ?? null, listedToday: r.listed_today === true,
    letter: r.letter_said ?? null, letterOn: r.letter_on ?? null, letterBy: r.letter_by ?? null,
    mayYes: no === null, ...(no ? { why: no, detail: HOME_REFUSALS[no]?.[1] ?? HOME_REFUSALS.not_here[1] } : {}),
    // Whoever put her there, printed it, or is family has no no either.
    mayNo: !["own_request", "own_family", "you_listed", "you_printed"].includes(no ?? ""),
  };
};

/**
 * @param {RouteDeps & { homeMs?: number }} deps
 * @returns {Record<string, Handler>}
 */
export function parentHomeRoutes({ pool, secret, homeMs = HOME_MS }) {
  /** @param {(client: any, req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await runAsPrincipal(pool, secret, req.headers?.authorization, (client) => fn(client, req))); }
    catch (/** @type {any} */ e) {
      if (e.code === "22P02" || e.code === "22007" || e.code === "22008") return res.status(400).json({ error: "bad_request" });
      const own = typeof e.status === "number" && !e.severity;
      if (!own && e.code !== "42501") console.error("parent from home →", safeErr(e));
      res.status(e.code === "42501" ? 403 : own ? e.status : 500).json({ error: e.code === "42501" ? "not_permitted" : own ? e.message : "error", ...(own ? e.extra : {}) });
    }
  };
  /**
   * The answer waits until HOME_MS is up, the same for a child the school has and one it hasn't: how long the
   * look-up took is not in it. After the transaction, so nothing waits on a lock for it.
   * @param {Handler} route @returns {Handler}
   */
  const evenly = (route) => async (req, res) => {
    const until = new Promise((done) => { setTimeout(done, homeMs); });
    let status = 200, /** @type {unknown} */ body;
    const held = { status: (/** @type {number} */ s) => { status = s; return held; }, json: (/** @type {unknown} */ b) => { body = b; } };
    await route(req, /** @type {any} */ (held));
    await until;
    res.status(status).json(body);
  };
  const idOf = (/** @type {ApiRequest} */ req) => {
    const id = String(req.params?.id ?? "");
    if (!UUID.test(id)) throw refuse("not_permitted");
    return id;
  };

  return {
    // POST /api/join/:token/child { name, born, code? }
    ask: evenly(handle(async (client, req) => {
      const b = req.body || {}, token = String(req.params?.id ?? "");
      if (!TOKEN.test(token)) throw refuse("link_ended");
      const name = typeof b.name === "string" ? b.name.slice(0, 200) : "", born = typeof b.born === "string" ? b.born : "";
      if (born && !/^\d{4}-\d{2}-\d{2}$/.test(born)) throw refuse("born_required");
      const code = typeof b.code === "string" ? b.code.slice(0, 20) : "";
      const { rows: [r] } = await client.query(`select ok, reason from parent_home_send($1, $2, $3::date, $4)`, [token, name, born || null, code || null]);
      if (!r?.ok) throw refuse(r?.reason);
      return { ok: true };
    })),

    // GET /api/parent-askings/mine
    mine: handle(async (client) => {
      const { rows } = await client.query(`select id, school_id, school_name, typed_name, state, asked_on::text from parent_home_mine()`);
      return { rows: rows.map((/** @type {any} */ r) => ({ id: r.id, schoolId: r.school_id, school: r.school_name, name: r.typed_name, state: r.state, askedOn: r.asked_on })) };
    }),

    // GET /api/parent-askings
    cards: handle(async (client) => {
      const { rows } = await client.query(`select id, school_id, school_name, asks_name, address, typed_name, player_name, team_code, works_as, asked_on::text, born_right,
          listed_on::text, listed_by, listed_today, letter_said, letter_on::text, letter_by, refusal from parent_home_cards()`);
      return { rows: rows.map(cardRow) };
    }),

    // POST /api/parent-askings/:id { yes }
    say: handle(async (client, req) => {
      if (typeof req.body?.yes !== "boolean") throw err("yes_required", 400);
      const { rows: [r] } = await client.query(`select ok, reason, waits from parent_home_say($1, $2)`, [idOf(req), req.body.yes]);
      if (!r?.ok) throw refuse(r?.reason == null ? null : second(r.reason));
      return { ok: true, waits: r.waits === true };
    }),

    // GET /api/invites/:id/letters
    letters: handle(async (client, req) => {
      const { rows } = await client.query(`select refusal, player_id, player_name, why from home_letters($1)`, [idOf(req)]);
      if (rows[0]?.refusal) throw refuse(rows[0].refusal);
      return { rows: rows.map((/** @type {any} */ r) => ({ id: r.player_id, name: r.player_name, why: r.why ?? null })) };
    }),

    // POST /api/invites/:id/letters
    print: handle(async (client, req) => {
      const { rows } = await client.query(`select refusal, player_id, player_name, code, ends_on::text from home_letters_make($1)`, [idOf(req)]);
      if (rows[0]?.refusal) throw refuse(rows[0].refusal);
      return { rows: rows.map((/** @type {any} */ r) => ({ id: r.player_id, name: r.player_name, code: r.code, endsOn: r.ends_on })) };
    }),
  };
}
