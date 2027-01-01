/**
 * SCRBRD — team invite links (docs/design/INVITE_LINKS.md, db/196).
 *
 * A side's one link (or QR) for its families. It grants nothing by itself
 * (D3): it names the school and the side and opens sign-up with them filled
 * in. Every decision is a db/196 function's, run under the caller's identity;
 * this module turns their codes into statuses and the screens' sentences.
 *
 *   POST /api/invites { schoolId, teamCode }      make the side's link (Q1)
 *        → { id, token, endsOn } · 409 already_live { id } (renew it instead)
 *   POST /api/invites/:id/renew                   Make a new link: the old one ends, a new token
 *   POST /api/invites/:id/withdraw                Stop this link: its maker or the office
 *   POST /api/invites/:id/resume                  a paused link (Q4), its maker or the office
 *   GET  /api/schools/:id/invites                 the links each holder may hold, with counts
 *   POST /api/posters { schoolId, teamCode, day? }  the office's poster for a side and a day (db/252): its own link,
 *                                                 which ends by itself that night; withdraw and resume as a link's
 *   GET  /api/invites/:id/pupils                  the boys waiting through it: a typed name, to the side's coach alone
 *   GET  /api/invites/:id/requests                the parents waiting through it (the side's coach, the office)
 *   POST /api/requests/:id/confirm { playerId }   Q2: the coach's one tap
 *   POST /api/invites/:id/decline { since }       Q4: the office's "Decline everything since …"
 *   GET  /api/join/:token                         SIGNED OUT: { state, schoolName, teamCode } and nothing
 *                                                 else, but parentStarts where a pupil there may not
 *                                                 send his own request (db/249); behind a per-address limiter; noindex, no-store,
 *                                                 no-referrer
 *   GET  /api/join/:token/school                  signed in: the same, with schoolId (the form's prefill), and `home` where a
 *                                                 parent there asks for her child from home (db/266, parent-home-api.mjs)
 *   POST /api/join/:token/follow                  "I just want to follow matches": one follow counted
 *
 * POST /api/requests and POST /api/pupil/claim take an optional `invite`
 * (the token): inviteTag() and inviteTagClaim() below, in the same
 * transaction, the request tagged BEFORE the family list is tried.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { RateLimit, limitAddress } from "../public/public-api.mjs";
import { safeErr } from "../log-safe.mjs";
import { PUPIL_FILES, parentStarts, starts } from "./pupil-files.mjs";

const OFFICE_FINISHES = "The school office finishes this one. You do not need to do anything more.";
/** @import { RouteDeps, ApiRequest, ApiResponse, Handler } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A token as the database makes it: 22 characters of base64url. */
export const TOKEN = /^[A-Za-z0-9_-]{22}$/;
/** The signed-out read: a person taps a link a handful of times. */
export const JOIN_RATE = Object.freeze({ perMinute: 30, burst: 10 });
/** The headers on every answer to the signed-out read (design §3). */
export const JOIN_HEADERS = Object.freeze({
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow",
  "referrer-policy": "no-referrer",
});

const err = (/** @type {string} */ code, status = 400, /** @type {Record<string, unknown>} */ extra = {}) =>
  Object.assign(new Error(code), { status, extra });

/** Each refusal: its status and the sentence the screen shows. @type {Record<string, [number, string]>} */
export const INVITE_REFUSALS = {
  not_signed_in:        [401, "Sign in again."],
  not_permitted:        [403, "You cannot do that for this side."],
  team_invalid:         [422, "That is not a side's code."],
  no_such_side:         [404, "Your school has no side with that code."],
  poster_day:           [422, "Choose today, or a day in the next two weeks."],
  no_season:            [422, "There is no current school season for the link to end with."],
  already_live:         [409, "This side already has a link. Share it, or make a new link."],
  already_withdrawn:    [409, "This link has already ended. Make a new one."],
  not_paused:           [409, "This link is not paused."],
  since_required:       [422, "Say from when to decline."],
  not_through_link:     [403, "This request did not come through your side's link. The office decides it."],
  link_not_live:        [409, "Your side's link has ended or is paused, so the office decides this request."],
  not_a_parent_request: [403, "Only a parent's request is confirmed here. The office decides this one."],
  already_decided:      [409, "This request has already been decided."],
  own_request:          [403, "You cannot confirm your own request."],
  not_on_side:          [422, "Choose a boy who is on your side now."],
  // One sentence for every cause (db/216): it says who finishes it, and never why.
  // `has_guardian` is db/196's own word for one of them, until db/216 is pasted.
  office_finishes:      [409, OFFICE_FINISHES],
  has_guardian:         [409, OFFICE_FINISHES],
  refused:              [422, "This one is for the office to decide."],
  player_is_an_adult:   [422, "This boy is 18 or older. A parent is not linked to an adult."],
  player_date_of_birth_required: [422, "This boy has no date of birth on the roster. The office links him by hand."],
};

/** What the join page reads, for each state. */
export const JOIN_WORDS = Object.freeze({
  ended:  "This link has ended. Ask your coach for a new one.",
  paused: "This link is paused for now. Ask your coach.",
  early:  "This poster works on the day printed on it. Scan it again then.",
});

/**
 * A poster's code before or after its day (db/252): the day in words, and what to do now. `day` is the database's own
 * "Thursday 4 February", or null where there is none to say. @param {"early" | "ended" | "paused"} state @param {string | null | undefined} day
 * @param {boolean} [signedIn]
 */
export const joinWords = (state, day, signedIn = false) => (!day || state === "paused" ? JOIN_WORDS[state]
  : state === "early" ? `This poster works on ${day}. Scan it again on that day.`
  : `This code was for ${day}. You can still join: ${signedIn ? "" : "sign in and "}choose your school.`);
const POSTER_DAY = "to_char(team_poster_day($1), 'FMDay FMDD FMMonth') as day";

/** An (ok, reason) row as an answer, or a thrown refusal. @param {any} r @param {Record<string, unknown>} [extra] */
const answer = (r, extra = {}) => {
  if (r?.ok) return true;
  const code = r?.reason || "refused";
  const [status, words] = INVITE_REFUSALS[code] ?? [422, "That could not be done."];
  throw err(code, status, { detail: words, ...extra });
};

/** @param {ApiResponse} res @param {any} e */
const fail = (res, e) => {
  if (e.code === "22P02" || e.code === "22007" || e.code === "22008") return res.status(400).json({ error: "bad_request" });
  const own = typeof e.status === "number" && !e.severity;
  if (!own && e.code !== "42501") console.error("invite route →", safeErr(e));
  const status = e.code === "42501" ? 403 : (own ? e.status : 500);
  res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (own ? e.message : "error"), ...(own ? e.extra : {}) });
};

/**
 * After a request is filed: tag it with the link it came through, in the
 * same transaction, before the family list runs. 'tagged' · 'paused' ·
 * 'untagged'. A token of the wrong shape tries nothing.
 * @param {any} client @param {string} requestId @param {unknown} invite
 */
export async function inviteTag(client, requestId, invite) {
  if (typeof invite !== "string" || !TOKEN.test(invite)) return "untagged";
  const { rows } = await client.query(`select team_invite_tag_request($1, $2) as t`, [requestId, invite]);
  return String(rows[0]?.t ?? "untagged");
}

/** After his claim is sent: tag it. @param {any} client @param {unknown} invite */
export async function inviteTagClaim(client, invite) {
  if (typeof invite !== "string" || !TOKEN.test(invite)) return "untagged";
  const { rows } = await client.query(`select team_invite_tag_claim($1) as t`, [invite]);
  return String(rows[0]?.t ?? "untagged");
}

/** Does a parent at this school ask from home (db/266)? @param {any} client @param {string} school */
const asksHome = async (client, school) => (await client.query(`select parent_home_on($1) as on`, [school])).rows[0]?.on === true;

/** A list row, as the share screen reads it. @param {any} r */
export const inviteRow = (r) => ({
  id: r.id, teamCode: r.team_code, token: r.token ?? null, state: r.state,
  madeBy: r.made_by_name ?? null, mine: r.mine === true, madeAt: r.made_at, endsOn: r.ends_on,
  withdrawnAt: r.withdrawn_at ?? null, withdrawnWhy: r.withdrawn_why ?? null, pausedAt: r.paused_at ?? null,
  requests: r.requests, waiting: r.waiting, claims: r.claims, follows: r.follows,
});

/** A team_posters() row. @param {any} r */
export const posterRow = (r) => ({ id: r.id, teamCode: r.team_code, token: r.token ?? null, state: r.state, worksOn: r.works_on,
  requests: r.requests, waiting: r.waiting, claims: r.claims, answers: r.answers === true });

/**
 * @param {RouteDeps & { trustProxyHops?: number, now?: () => number, production?: boolean }} deps
 * @returns {Record<string, Handler>}
 */
export function teamInviteRoutes({ pool, secret, trustProxyHops = 0, now = Date.now, production = process.env.NODE_ENV === "production" }) {
  const byAddress = new RateLimit(now, JOIN_RATE);
  /** @param {(client: any, req: ApiRequest) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try { res.json(await runAsPrincipal(pool, secret, req.headers?.authorization, (client) => fn(client, req))); }
    catch (/** @type {any} */ e) { fail(res, e); }
  };
  const idOf = (/** @type {ApiRequest} */ req) => {
    const id = String(req.params?.id ?? "");
    if (!UUID.test(id)) throw err("not_permitted", 403, { detail: INVITE_REFUSALS.not_permitted[1] });
    return id;
  };
  const tokenOf = (/** @type {ApiRequest} */ req) => String(req.params?.id ?? "");
  const made = (/** @type {any} */ r) => ({ id: r.invite_id, token: r.token, endsOn: r.ends_on });

  return {
    // POST /api/invites { schoolId, teamCode }
    make: handle(async (client, req) => {
      const b = req.body || {};
      if (!UUID.test(String(b.schoolId ?? ""))) throw err("school_required", 400);
      const team = String(b.teamCode ?? "").trim().toUpperCase().slice(0, 12);
      const { rows: [r] } = await client.query(
        `select ok, reason, invite_id, token, ends_on::text as ends_on from team_invite_make($1, $2)`, [b.schoolId, team]);
      answer(r, r?.reason === "already_live" ? { id: r.invite_id } : {});
      return made(r);
    }),

    // POST /api/posters { schoolId, teamCode, day? }
    poster: handle(async (client, req) => {
      const b = req.body || {};
      if (!UUID.test(String(b.schoolId ?? ""))) throw err("school_required", 400);
      const day = b.day == null || b.day === "" ? null : String(b.day);
      if (day !== null && !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw err("poster_day", 422, { detail: INVITE_REFUSALS.poster_day[1] });
      const { rows: [r] } = await client.query(`select ok, reason, invite_id from team_poster_make($1, $2, $3::date)`,
        [b.schoolId, String(b.teamCode ?? "").trim().toUpperCase().slice(0, 12), day]);
      answer(r);
      return { id: r.invite_id };
    }),

    // GET /api/invites/:id/pupils
    pupils: handle(async (client, req) => {
      const { rows } = await client.query(`select claim_id, typed_name, typed_year, sent_at, tries from pupil_claims_for_coach($1)`, [idOf(req)]);
      return { rows: rows.map((/** @type {any} */ r) => ({ id: r.claim_id, name: r.typed_name, year: r.typed_year ?? null, sentAt: r.sent_at, tries: r.tries })) };
    }),

    // POST /api/invites/:id/renew
    renew: handle(async (client, req) => {
      const { rows: [r] } = await client.query(
        `select ok, reason, invite_id, token, ends_on::text as ends_on from team_invite_renew($1)`, [idOf(req)]);
      answer(r);
      return made(r);
    }),

    // POST /api/invites/:id/withdraw
    withdraw: handle(async (client, req) => {
      const { rows: [r] } = await client.query(`select * from team_invite_withdraw($1)`, [idOf(req)]);
      answer(r);
      return { ok: true };
    }),

    // POST /api/invites/:id/resume
    resume: handle(async (client, req) => {
      const { rows: [r] } = await client.query(`select * from team_invite_resume($1)`, [idOf(req)]);
      answer(r);
      return { ok: true };
    }),

    // GET /api/schools/:id/invites
    list: handle(async (client, req) => {
      const { rows } = await client.query(
        `select id, team_code, token, state, made_by_name, mine, made_at, ends_on::text as ends_on, withdrawn_at,
                withdrawn_why, paused_at, requests, waiting, claims, follows
           from team_invite_list($1)`, [idOf(req)]);
      const { rows: posters } = await client.query(
        `select id, team_code, token, state, works_on::text as works_on, requests, waiting, claims, answers from team_posters($1)`, [idOf(req)]);
      return { rows: rows.map(inviteRow), posters: posters.map(posterRow), ...starts(await parentStarts(client, idOf(req))), ...(await asksHome(client, idOf(req)) ? { home: true } : {}) };
    }),

    // GET /api/invites/:id/requests
    requests: handle(async (client, req) => {
      const { rows } = await client.query(
        `select request_id, name, email, note, requested_at from team_invite_requests($1)`, [idOf(req)]);
      return { rows: rows.map((/** @type {any} */ r) => ({ id: r.request_id, name: r.name, email: r.email, note: r.note, requestedAt: r.requested_at })) };
    }),

    // POST /api/requests/:id/confirm { playerId }
    confirm: handle(async (client, req) => {
      const player = String(req.body?.playerId ?? "");
      if (!UUID.test(player)) throw err("not_on_side", 422, { detail: INVITE_REFUSALS.not_on_side[1] });
      const { rows: [r] } = await client.query(`select * from team_invite_confirm($1, $2)`, [idOf(req), player]);
      answer(r);
      return { id: req.params.id, state: "granted", assignmentId: r.assignment_id, waits: r.reason === "second_person" };
    }),

    // POST /api/invites/:id/decline { since }
    decline: handle(async (client, req) => {
      const since = new Date(String(req.body?.since ?? ""));
      if (Number.isNaN(since.getTime())) throw err("since_required", 422, { detail: INVITE_REFUSALS.since_required[1] });
      const { rows: [r] } = await client.query(`select * from team_invite_decline_since($1, $2)`, [idOf(req), since.toISOString()]);
      answer(r);
      return { requests: r.requests, claims: r.claims };
    }),

    // GET /api/join/:token — signed out. Name and side, or nothing. Limited
    // per address, where one can be trusted (limitAddress()).
    open: async (req, res) => {
      const address = limitAddress(req, trustProxyHops, production);
      if (address !== null && byAddress.take(address)) return res.status(429).json({ error: "rate_limited" });
      const token = tokenOf(req);
      try {
        const { rows: [r] } = TOKEN.test(token)
          // The link's school is known here by its name alone: of two of one name, both must have it on.
          ? await pool.query(`select o.state, o.school_name, o.team_code, ${POSTER_DAY},
                                     exists (select 1 from public_schools() s where s.name = o.school_name and not feature_enabled($2, s.id, null)) as parent_starts
                                from team_invite_open($1) o`, [token, PUPIL_FILES])
          : { rows: [{ state: "ended" }] };
        if (r?.state === "live") return res.json({ state: "live", schoolName: r.school_name, teamCode: r.team_code, ...starts(r.parent_starts === true) });
        // Before a poster's day: the school and the side, so the office can check it, and nothing to do.
        if (r?.state === "early") return res.json({ state: "early", schoolName: r.school_name, teamCode: r.team_code, day: r.day ?? null, words: joinWords("early", r.day) });
        const state = r?.state === "paused" ? "paused" : "ended";
        return res.json({ state, ...(r?.day && state === "ended" ? { day: r.day } : {}), words: joinWords(state, r?.day) });
      } catch (/** @type {any} */ e) { return fail(res, e); }
    },

    // GET /api/join/:token/school — signed in: the form's prefill.
    join: handle(async (client, req) => {
      const token = tokenOf(req);
      if (!TOKEN.test(token)) return { state: "ended", words: JOIN_WORDS.ended };
      const { rows: [r] } = await client.query(`select state, school_id, school_name, team_code, ${POSTER_DAY} from team_invite_join($1)`, [token]);
      if (r?.state === "live") {
        // db/266: a side's link, not a poster, at a school whose parents ask from home.
        const home = r.day == null && await asksHome(client, r.school_id);
        return { state: "live", schoolId: r.school_id, schoolName: r.school_name, teamCode: r.team_code, ...starts(await parentStarts(client, r.school_id)), ...(home ? { home: true } : {}) };
      }
      const state = r?.state === "paused" || r?.state === "early" ? /** @type {"paused" | "early"} */ (r.state) : "ended";
      return { state, words: joinWords(state, r?.day, true) };
    }),

    // POST /api/join/:token/follow
    follow: handle(async (client, req) => {
      const token = tokenOf(req);
      if (!TOKEN.test(token)) return { counted: false };
      const { rows: [r] } = await client.query(`select team_invite_follow($1) as t`, [token]);
      return { counted: r?.t === "counted" };
    }),
  };
}
