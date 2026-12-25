/**
 * SCRBRD — parent lift clubs, phases 1 and 2: the arrangement and the day (SCRBRD-124).
 *
 * The design is docs/design/SCRBRD-124_lift_clubs.md; the schema and every
 * rule of who may do what are db/70_lift_clubs.sql and db/76_lift_day.sql. Parents offer seats in
 * their own cars to their own son's fixtures; other parents ask for a seat for
 * theirs; a seat is confirmed only while the boy's guardian and the driver
 * have both said yes to the lift as it now stands.
 *
 * WHAT THIS FILE DECIDES: nothing about who. Every route calls one SECURITY
 * DEFINER function under the caller's own identity, and the function decides,
 * writes the access log where a name or a number is read, and answers with a
 * verdict — a refusal is a word the screen shows, never a sentence that says
 * whether a row the caller may not see exists. The one thing done here is the
 * round trip (D1): two offers, one form, one transaction, so a refused second
 * leg leaves no first leg behind.
 *
 * NOT A READ RESOURCE. No lift table is in read-api.mjs (§5.4): these routes
 * are the only doors. The module gate (`lift_club`) is on every route that
 * makes or reads an arrangement; the routes that END one — a family's "no", a
 * driver's or the office's cancel, a declaration or a policy withdrawn — are
 * never gated, because a school switching the module off must not be able to
 * stop anybody stopping.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
/** @import { RouteDeps, Handler, ApiResponse, CaughtError } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const err = (/** @type {string} */ code, status = 422, /** @type {unknown} */ detail = undefined) =>
  Object.assign(new Error(code), { status, detail });

/** @type {Record<string, number>} */
const STATUS = {
  not_signed_in: 401, not_permitted: 403, module_disabled: 403,
  version_conflict: 409, already_on_a_lift: 409, already_offered: 409, seats_full: 409,
  already_departed: 409, already_arrived: 409, already_marked: 409, already_received: 409,
};

/** @param {ApiResponse} res @param {CaughtError & { detail?: unknown }} e */
const fail = (res, e) => {
  if (e.code === "22P02" || e.code === "22007" || e.code === "22008") return res.status(400).json({ error: "bad_request" });
  if (e.code === "23514") return res.status(422).json({ error: "refused" });
  const status = e.code === "42501" ? 403 : (e.status || 500);
  res.status(status).json({ error: e.code === "42501" ? "not_permitted" : (e.message || "error"),
                            ...(e.detail !== undefined ? { detail: e.detail } : {}) });
};

/** @param {unknown} v */
const text = (v) => (v == null || String(v).trim() === "" ? null : String(v));
/** @param {unknown} v */
const id = (v) => { const s = text(v); if (!s || !UUID.test(s)) throw err("not_permitted", 403); return s; };
/** @param {unknown} v */
const int = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Math.trunc(Number(v)));

/** A verdict row: itself when ok, else the function's own word with its status. @param {any} r */
const verdict = (r) => {
  if (!r) throw err("no_result", 500);
  if (!r.ok) throw err(r.reason || "refused", STATUS[r.reason] ?? 422, r.other_offer ? { otherOffer: r.other_offer } : undefined);
  return r;
};

/** An offer as the screens read it. @param {any} r */
const offerOut = (r) => ({
  id: r.offer_id, schoolId: r.school_id, team: r.team_code, leg: r.leg, driverName: r.driver_name, mine: r.is_mine,
  meetKind: r.meet_kind, meetPlace: r.meet_place, meetAt: r.meet_at, seats: r.seats, confirmed: r.confirmed,
  seatsLeft: r.seats_left, note: r.note, state: r.state, version: r.version, awaitingDriver: r.awaiting_driver,
  fixtureStartsAt: r.fixture_starts_at, mySeats: r.my_seats ?? [], myChildren: r.my_children ?? [],
});

/** @param {RouteDeps} deps @returns {Record<string, Handler>} */
export function liftRoutes({ pool, secret }) {
  /** @param {(client: any, req: any) => Promise<unknown>} fn @returns {Handler} */
  const handle = (fn) => async (req, res) => {
    try {
      res.json(await runAsPrincipal(pool, secret, req.headers?.authorization, (client) => fn(client, req)));
    } catch (/** @type {any} */ e) { fail(res, e); }
  };
  /** One verdict function by name, with its arguments. @param {any} client @param {string} sql @param {unknown[]} args */
  const call = async (client, sql, args) => verdict((await client.query(sql, args)).rows[0]);
  /**
   * A family's yes to a seat. The answer is judged after the transaction has
   * committed: a yes refused by the one-adult-one-child rule also ends the
   * seat (db/206), and a rollback would leave it standing.
   * @param {"lift_seat_reconfirm" | "lift_seat_guardian_yes"} fn @returns {Handler}
   */
  const seatYes = (fn) => async (req, res) => {
    try {
      const seat = id(req.params.id);
      const r = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
        // Read as she may read it (db/70's lift_seat_read), before and after.
        const stateNow = async () => (await client.query(`select state from lift_seat where id = $1`, [seat])).rows[0]?.state;
        const before = await stateNow();
        const answer = (await client.query(`select * from ${fn}($1)`, [seat])).rows[0];
        return { answer, askedAgain: before === "confirmed" && (await stateNow()) === "requested" };
      });
      verdict(r.answer);
      // askedAgain: her yes is kept, and the driver is asked again to take him with another child.
      res.json({ ok: true, askedAgain: r.askedAgain });
    } catch (/** @type {any} */ e) { fail(res, e); }
  };

  /**
   * The seats on a fixture a boy under eighteen took himself, which wait for
   * the caller's yes (db/206; REDATING §6.1). A plain read as the caller:
   * lift_seat_live is security invoker, so a guardian reads her own boys'
   * seats and nobody else's, and lift_offers_for() says how she acts for each.
   * An adult's own seat that only needs confirming again is not one of these.
   * @param {any} client @param {string} match @param {any[]} [offers] lift_offers_for()'s rows, where they are already read
   * @returns {Promise<Set<string>>}
   */
  const waitingSeats = async (client, match, offers) => {
    const { rows } = await client.query(
      `select id, player_id from lift_seat_live where match_id = $1 and consent_by = 'self' and status = 'awaiting_guardian'`, [match]);
    if (!rows.length) return new Set();
    const of = offers ?? (await client.query(`select * from lift_offers_for($1)`, [match])).rows;
    const hers = new Set(of.flatMap((/** @type {any} */ o) => o.my_children ?? [])
      .filter((/** @type {any} */ c) => c.how === "guardian").map((/** @type {any} */ c) => c.playerId));
    return new Set(rows.filter((/** @type {any} */ r) => hers.has(r.player_id)).map((/** @type {any} */ r) => r.id));
  };
  /** Each seat, marked where it waits for her yes. @param {any[]} seats @param {Set<string>} waits */
  const marked = (seats, waits) => (seats ?? []).map((s) => (waits.has(s.seatId) ? { ...s, needsYes: true } : s));

  return {
    // GET /api/lifts/standing?schoolId= — may I drive here, and if not why, in
    // the school's words; my declaration; whether the module is live.
    standing: handle(async (client, req) => {
      const { rows: [r] } = await client.query(`select * from my_lift_standing($1)`, [id(req.query?.schoolId)]);
      if (!r) return { moduleLive: false, mayDrive: false, reason: "not_permitted", words: null, declaration: null };
      // db/187 (DEPARTED_FAMILY §5): with no declaration standing, the day her last one was withdrawn,
      // read under the declaration's own policy (the declarant reads her own), so Settings → Me can say so.
      const { rows: [w] } = r.declaration_id ? { rows: [] } : await client.query(
        `select sa_date(withdrawn_at) as withdrawn_on from lift_driver_declaration
          where person_id = app_user_id() and school_id = $1 and withdrawn_at is not null
          order by withdrawn_at desc limit 1`, [id(req.query?.schoolId)]);
      return {
        moduleLive: r.module_live, mayDrive: r.may_drive, reason: r.reason, words: r.words, policyVersion: r.policy_version,
        withdrawnOn: w?.withdrawn_on ?? null,
        declaration: r.declaration_id ? {
          id: r.declaration_id, vehicle: r.vehicle_description, registration: r.registration, seats: r.seats,
          expiresOn: r.expires_on, policyVersion: r.declared_policy_version, contactId: r.reach_contact_id,
          policyCurrent: r.declared_policy_version === r.policy_version,
        } : null,
      };
    }),

    // GET /api/lifts/policy?schoolId= — the school's text, as it stands. Read
    // under lift_policy's own policy: anyone with an assignment at the school.
    policy: handle(async (client, req) => {
      const { rows: [p] } = await client.query(
        `select p.id, p.version, p.body, p.requires_clearance, p.allow_one_to_one, p.meet_note, p.signed_at,
                (select u.name from app_user u where u.id = p.signed_by) as signed_by_name,
                lift_module_live(p.school_id) as live
           from lift_policy p where p.school_id = $1 and p.withdrawn_at is null`, [id(req.query?.schoolId)]);
      return { policy: p ? { id: p.id, version: p.version, body: p.body, requiresClearance: p.requires_clearance,
                             allowOneToOne: p.allow_one_to_one, meetNote: p.meet_note, signedAt: p.signed_at,
                             signedBy: p.signed_by_name, live: p.live } : null };
    }),

    // POST /api/lifts/policy { schoolId, body, requiresClearance, allowOneToOne, meetNote } — the principal signs.
    signPolicy: handle(async (client, req) => {
      const b = req.body || {};
      const r = await call(client, `select * from lift_policy_sign($1, $2, $3, $4, $5)`,
        [id(b.schoolId), text(b.body), b.requiresClearance !== false, b.allowOneToOne !== false, text(b.meetNote)]);
      return { id: r.policy_id, version: r.version };
    }),

    // POST /api/lifts/policy/withdraw { schoolId } — every open lift at the school is cancelled.
    withdrawPolicy: handle(async (client, req) => {
      const r = await call(client, `select * from lift_policy_withdraw($1)`, [id(req.body?.schoolId)]);
      return { cancelled: r.cancelled };
    }),

    // POST /api/lifts/declaration { schoolId, vehicle, registration, seats, licenceHeld, insured, roadworthy, belts, codeAcknowledged, contactId }
    declare: handle(async (client, req) => {
      const b = req.body || {};
      const r = await call(client, `select * from lift_driver_declare($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [id(b.schoolId), text(b.vehicle), text(b.registration), int(b.seats), b.licenceHeld === true, b.insured === true,
         b.roadworthy === true, b.belts === true, b.codeAcknowledged === true, text(b.contactId)]);
      return { id: r.declaration_id, expiresOn: r.expires_on };
    }),

    // POST /api/lifts/declaration/withdraw { schoolId } — her open lifts are cancelled.
    withdrawDeclaration: handle(async (client, req) => {
      const r = await call(client, `select * from lift_driver_declaration_withdraw($1)`, [id(req.body?.schoolId)]);
      return { cancelled: r.cancelled };
    }),

    // GET /api/matches/:id/lifts — the offers on a fixture, as this family reads them.
    offers: handle(async (client, req) => {
      const match = id(req.params.id);
      const { rows } = await client.query(`select * from lift_offers_for($1)`, [match]);
      const waits = await waitingSeats(client, match, rows);
      return { rows: rows.map(offerOut).map((/** @type {any} */ o) => ({ ...o, mySeats: marked(o.mySeats, waits) })) };
    }),

    // POST /api/matches/:id/lifts { legs: [{ leg, seats, meetKind, meetAt, note }] } — one leg, or a round
    // trip as two (D1), in one transaction: a refused leg leaves neither.
    offer: handle(async (client, req) => {
      const legs = Array.isArray(req.body?.legs) ? req.body.legs : [req.body ?? {}];
      if (legs.length < 1 || legs.length > 2) throw err("legs", 422);
      if (legs.length === 2 && legs[0]?.leg === legs[1]?.leg) throw err("legs", 422);
      const match = id(req.params.id);
      const made = [];
      for (const l of legs) {
        const r = await call(client, `select * from lift_offer_create($1, $2, $3, $4, $5, $6)`,
          [match, text(l?.leg), int(l?.seats), text(l?.meetKind), text(l?.meetAt), text(l?.note)]);
        made.push({ leg: l.leg, id: r.offer_id });
      }
      return { offers: made };
    }),

    // GET /api/matches/:id/lifts/summary — the office's counts (no name).
    summary: handle(async (client, req) => {
      const { rows } = await client.query(`select * from lift_summary($1)`, [id(req.params.id)]);
      return { rows: rows.map((/** @type {any} */ r) => ({ schoolId: r.school_id, leg: r.leg, offers: r.offers,
        seatsOffered: r.seats_offered, confirmed: r.confirmed, requested: r.requested, awaiting: r.awaiting })) };
    }),

    // POST /api/lifts/:id { seats, meetKind, meetAt, note, version } — the driver edits; every family is asked again.
    update: handle(async (client, req) => {
      const b = req.body || {};
      const r = await call(client, `select * from lift_offer_update($1, $2, $3, $4, $5, $6)`,
        [id(req.params.id), int(b.seats), text(b.meetKind), text(b.meetAt), text(b.note), int(b.version)]);
      return { version: r.version };
    }),

    // POST /api/lifts/:id/reaffirm { version } — after the fixture moved, she still offers it.
    reaffirm: handle(async (client, req) => {
      const r = await call(client, `select * from lift_offer_reaffirm($1, $2)`, [id(req.params.id), int(req.body?.version)]);
      return { version: r.version };
    }),

    // POST /api/lifts/:id/close — no more requests.
    close: handle(async (client, req) => {
      await call(client, `select * from lift_offer_close($1)`, [id(req.params.id)]);
      return { ok: true };
    }),

    // POST /api/lifts/:id/cancel — the driver, or the office.
    cancel: handle(async (client, req) => {
      await call(client, `select * from lift_offer_cancel($1)`, [id(req.params.id)]);
      return { ok: true };
    }),

    // GET /api/lifts/:id/passengers — names, to whoever db/70 allows; logged.
    passengers: handle(async (client, req) => {
      const { rows } = await client.query(`select * from lift_passengers($1)`, [id(req.params.id)]);
      return { rows: rows.map((/** @type {any} */ r) => ({ seatId: r.seat_id, playerId: r.player_id, name: r.full_name,
                                                            status: r.status })) };
    }),

    // GET /api/lifts/:id/contacts — numbers, on the day only; logged. null outside.
    contacts: handle(async (client, req) => {
      const { rows: [r] } = await client.query(`select lift_contacts($1) as c`, [id(req.params.id)]);
      return { contacts: r?.c ?? null };
    }),

    // POST /api/lifts/:id/seats { playerId } — a family asks for a seat.
    request: handle(async (client, req) => {
      const r = await call(client, `select * from lift_seat_request($1, $2)`, [id(req.params.id), id(req.body?.playerId)]);
      return { seatId: r.seat_id };
    }),

    // POST /api/lifts/:id/accept { seatIds } — the driver accepts one or more, together (D5).
    accept: handle(async (client, req) => {
      const seats = Array.isArray(req.body?.seatIds) ? req.body.seatIds.map(id) : [];
      if (!seats.length) throw err("no_seats", 422);
      const r = await call(client, `select * from lift_seat_accept($1::uuid[])`, [seats]);
      // The seats must be this offer's: the function checks they share one
      // offer and that the caller drives it; this checks it is the one named.
      const { rows: [o] } = await client.query(`select offer_id from lift_seat where id = $1`, [seats[0]]);
      if (o && o.offer_id !== req.params.id) throw err("not_permitted", 403);
      return { confirmed: r.confirmed };
    }),

    // POST /api/lift-seats/:id/decline — the driver says no to a request.
    decline: handle(async (client, req) => {
      await call(client, `select * from lift_seat_decline($1)`, [id(req.params.id)]);
      return { ok: true };
    }),

    // POST /api/lift-seats/:id/withdraw — a family's "no". Never gated.
    withdraw: handle(async (client, req) => {
      await call(client, `select * from lift_seat_withdraw($1)`, [id(req.params.id)]);
      return { ok: true };
    }),

    // POST /api/lift-seats/:id/reconfirm — a family says yes to the lift as it now stands.
    // A seat he took himself that now waits (db/206) is answered by the same tap.
    reconfirm: seatYes("lift_seat_reconfirm"),

    // POST /api/lift-seats/:id/guardian-yes — his guardian keeps the seat he took himself (REDATING §6.1).
    guardianYes: seatYes("lift_seat_guardian_yes"),

    // ── Phase 2: the day (db/76) ──────────────────────────────────────
    // None of these is module-gated: a lift on the road is seen through,
    // whatever the switch says (db/76's header).

    // POST /api/lifts/:id/mark { event: departed | arrived } — the driver.
    mark: handle(async (client, req) => {
      await call(client, `select * from lift_mark($1, $2)`, [id(req.params.id), text(req.body?.event)]);
      return { ok: true };
    }),

    // POST /api/lift-seats/:id/mark { event: boarded | handed_over | not_collected } — the driver.
    seatMark: handle(async (client, req) => {
      await call(client, `select * from lift_seat_mark($1, $2)`, [id(req.params.id), text(req.body?.event)]);
      return { ok: true };
    }),

    // POST /api/lift-seats/:id/receive — "with us" (the side's staff, the way
    // there) or "collected" (his guardian, or he at eighteen, the way home).
    receive: handle(async (client, req) => {
      await call(client, `select * from lift_receive($1)`, [id(req.params.id)]);
      return { ok: true };
    }),

    // POST /api/lift-seats/:id/resolve { resolution } — the office closes a seat in exception.
    resolve: handle(async (client, req) => {
      await call(client, `select * from lift_resolve($1, $2)`, [id(req.params.id), text(req.body?.resolution)]);
      return { ok: true };
    }),

    // GET /api/matches/:id/lifts/day — the caller's day cards on a fixture
    // (the driver's, with names, logged; the family's own). [] off the day.
    day: handle(async (client, req) => {
      const match = id(req.params.id);
      const { rows: [r] } = await client.query(`select lift_my_day($1) as d`, [match]);
      const cards = r?.d ?? [];
      const waits = await waitingSeats(client, match);
      return { rows: cards.map((/** @type {any} */ c) => (c.as === "family" ? { ...c, seats: marked(c.seats, waits) } : c)) };
    }),

    // GET /api/matches/:id/lifts/expected — the coach's head count for the way there; logged.
    expected: handle(async (client, req) => {
      const { rows } = await client.query(`select * from lift_expected($1)`, [id(req.params.id)]);
      return { rows: rows.map((/** @type {any} */ r) => ({
        seatId: r.seat_id, offerId: r.offer_id, playerId: r.player_id, name: r.full_name, driverName: r.driver_name,
        meetAt: r.meet_at, departedAt: r.departed_at, arrivedAt: r.arrived_at, boardedAt: r.boarded_at,
        handedOverAt: r.handed_over_at, handoverKind: r.handover_kind, acknowledgedAt: r.acknowledged_at,
        resolvedAt: r.resolved_at, status: r.status, notLeft: r.not_left })) };
    }),

    // GET /api/lifts/exceptions?schoolId=[&matchId=] — the office's exceptions, by name; logged.
    exceptions: handle(async (client, req) => {
      const match = text(req.query?.matchId);
      const { rows } = await client.query(`select * from lift_exceptions($1, $2)`, [id(req.query?.schoolId), match ? id(match) : null]);
      return { rows: rows.map((/** @type {any} */ r) => ({
        offerId: r.offer_id, seatId: r.seat_id, matchId: r.match_id, leg: r.leg, kind: r.kind, playerId: r.player_id,
        name: r.full_name, driverName: r.driver_name, meetAt: r.meet_at, since: r.since })) };
    }),

    // GET /api/lifts/requests-mine — the driver's own open lifts with seats
    // still only asked for, as COUNTS (GA-I20 A1, N3; the parent's list, R5).
    // Not a function: a plain read as the caller, under db/70's own policies.
    // lift_offer_read and lift_seat_read admit the offer's driver
    // (lift_my_offers()), the RESTRICTIVE cuts (support, platform, pupil)
    // stand, and `o.id in (select lift_my_offers())` keeps it to the lifts
    // she DRIVES — not the offers on her son's side that a guardian also
    // reads. No player_id, no name leaves: nothing to log, so it is safe on
    // a glance at Home. The names stay behind /passengers, read on the tap.
    requestsMine: handle(async (client) => {
      const { rows } = await client.query(
        `select o.id as offer_id, o.match_id, o.school_id, o.team_code, o.leg, o.meet_at,
                count(*)::int as requested_count
           from lift_offer o
           join lift_seat s on s.offer_id = o.id
          where o.id in (select lift_my_offers())
            and o.state = 'open'
            and s.state = 'requested'
          group by o.id, o.match_id, o.school_id, o.team_code, o.leg, o.meet_at
          order by o.meet_at, o.id`);
      return { rows: rows.map((/** @type {any} */ r) => ({ offerId: r.offer_id, matchId: r.match_id, schoolId: r.school_id,
        team: r.team_code, leg: r.leg, meetAt: r.meet_at, requested: r.requested_count })) };
    }),

    // GET /api/lifts/mine — the boy of eighteen at school: his own lifts, no number.
    mine: handle(async (client) => {
      const { rows } = await client.query(`select * from my_lifts()`);
      return { rows: rows.map((/** @type {any} */ r) => ({
        seatId: r.seat_id, offerId: r.offer_id, matchId: r.match_id, leg: r.leg, driverName: r.driver_name,
        meetPlace: r.meet_place, meetAt: r.meet_at, vehicle: r.vehicle, status: r.status, departedAt: r.departed_at,
        handedOverAt: r.handed_over_at, mayReceive: r.may_receive })) };
    }),

    // POST /api/lifts/watch — the platform's key, on a schedule: §6.1 and §6.2's alerts, once per seat.
    watch: handle(async (client) => {
      const r = await call(client, `select * from lift_missed_watch()`, []);
      return { notLeft: r.not_left, notReceived: r.not_received };
    }),

    // GET /api/lifts/purge?schoolId= — the office's due list (§5.3): ids, days, counts; no name.
    purgeDue: handle(async (client, req) => {
      const { rows } = await client.query(`select * from lift_purge_due($1)`, [id(req.query?.schoolId)]);
      return { rows: rows.map((/** @type {any} */ r) => ({ kind: r.kind, id: r.id, matchId: r.match_id, day: r.day,
                                                            leg: r.leg, seats: r.seats })) };
    }),

    // POST /api/lifts/:id/purge — one lift that is due, and its seats; a row of counts remains.
    purge: handle(async (client, req) => {
      await call(client, `select * from lift_purge($1)`, [id(req.params.id)]);
      return { ok: true };
    }),

    // POST /api/lift-declarations/:id/purge — one declaration that is due.
    purgeDeclaration: handle(async (client, req) => {
      await call(client, `select * from lift_purge_declaration($1)`, [id(req.params.id)]);
      return { ok: true };
    }),
  };
}
