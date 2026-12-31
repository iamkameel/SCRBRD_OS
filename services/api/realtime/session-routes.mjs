/**
 * SCRBRD — Session & handover routes (Step 5)
 *
 * Thin HTTP layer over the token state machine. The state transitions live in
 * the DB (SECURITY DEFINER functions in schema_scoring.sql + session_functions.sql);
 * these handlers run them under the caller's principal and broadcast the new
 * session state so the incoming scorer and every watcher see the transition live.
 *
 * The protocol (claim → arm → claim-handover → verify → active; plus heartbeat,
 * the holder's own release (db/171) and force-release) is specified in SCORING_HANDOVER_SPEC.md and proven in
 * scoring-session.test.mjs. This just exposes it and keeps the hub in sync.
 */
import { runAsPrincipal, who } from "../auth/auth-db.mjs";
import { EVENT_COLUMNS, matchFoldContext } from "../write/events-api.mjs";
import { withOpening } from "../write/pad-opens.mjs";
/** @import { Pool, IdHandler } from "../api-types.mjs" */
/** @import { MatchHub } from "./realtime.mjs" */
// A caught error is `any` to the checker (CaughtError in api-types.mjs).

/**
 * @param {Pool} pool @param {string} secret @param {string | undefined} bearer
 * @param {string} sql @param {unknown[]} params
 * @returns {Promise<any>}  the function's result row, or {}
 */
async function callFn(pool, secret, bearer, sql, params) {
  return runAsPrincipal(pool, secret, bearer, async client => {
    const { rows } = await client.query(sql, params);
    // params[0] is always the match: a refusal before the pad opens says when it does (db/253).
    return withOpening(client, String(params[0]), rows[0] || {});
  });
}

/**
 * After any successful transition, read the fresh session row and broadcast it.
 * @param {Pool} pool @param {string} secret @param {string | import("../auth/auth.mjs").Principal | undefined} bearer
 * @param {MatchHub} hub @param {string} matchId
 */
async function broadcastState(pool, secret, bearer, hub, matchId) {
  const { rows } = await runAsPrincipal(pool, secret, bearer, async client =>
    client.query(`select state, epoch, holder_user_id, holder_device from scoring_session where match_id = $1`, [matchId]));
  const s = rows?.[0];
  if (s) hub.broadcastSession(matchId, { state: s.state, epoch: s.epoch, holder: s.holder_user_id });
}

/**
 * @param {{ pool: Pool, secret: string, hub: MatchHub }} deps
 * @returns {Record<string, IdHandler>}  every route here is /matches/:id/session/…
 */
export function sessionRoutes({ pool, secret, hub }) {
  /** @param {string} matchId @param {string | import("../auth/auth.mjs").Principal | undefined} bearer @param {any} result */
  const withBroadcast = async (matchId, bearer, result) => {
    if (result.ok) await broadcastState(pool, secret, bearer, hub, matchId);
    return result;
  };

  return {
    // POST /matches/:id/session/claim { device, takeover?, epoch? }
    //
    // Also reached with a pad resume credential (SCRBRD-078, db/50), whose one
    // claim is its own device's token taken back — pad_resume_reclaim(), which
    // refuses anything else — never a claim of a match another device holds.
    //
    // A device the principal is not bound to is refused by name, as the
    // events route refuses a batch naming one (SCRBRD-087): the claim would
    // set a holder this token cannot write as. An absent or blank device is
    // still the database's to refuse (no_device).
    claim: async (req, res) => {
      const { id } = req.params, b = who(req);
      try {
        const r = await runAsPrincipal(pool, secret, b, async (client, principal) => {
          if (principal.scope === "pad")
            return withOpening(client, id, (await client.query(`select * from pad_resume_reclaim($1)`, [id])).rows[0] || {});
          const named = typeof req.body?.device === "string" ? req.body.device.trim() : "";
          if (named && named !== principal.deviceId) {
            // Capability first, as scoring_claim() asks it (db/33): a caller
            // with no standing over the match learns nothing more.
            const can = (await client.query(
              `select app_can('scoring.start', match_school($1), match_team($1), NULL, $1) as can`, [id])).rows[0]?.can;
            return { ok: false, reason: can ? "device_mismatch" : "no_capability", epoch: null };
          }
          // A confirmed take-over (db/126, Kameel 30 Oct 2026): a person who
          // was shown the server's last ball pressed "Take over" over another
          // device's lapsed lease. Only over the generation they were shown;
          // anything else is answered as a plain claim would be.
          if (req.body?.takeover === true)
            return withOpening(client, id, (await client.query(`select * from scoring_takeover($1,$2,$3)`,
                                       [id, req.body?.device, Number.isInteger(req.body?.epoch) ? req.body.epoch : null])).rows[0] || {});
          return withOpening(client, id, (await client.query(`select * from scoring_claim($1,$2)`, [id, req.body?.device])).rows[0] || {});
        });
        res.json(await withBroadcast(id, b, r));
      } catch (/** @type {any} */ e) { res.status(e.status || 500).json({ error: e.code || e.message }); }
    },

    // POST /matches/:id/session/heartbeat { device, epoch }
    // Heartbeat is high-frequency and does NOT broadcast (no state change).
    //
    // It is also how a pad asks, without changing anything, where the token
    // stands (SCRBRD-078): scoring_lease_check extends only a live lease the
    // caller already holds, and otherwise just reports. So the answer carries
    // the session's `state` as well as its epoch: a device whose lease has
    // lapsed takes the token back only while the state is `active` and the
    // epoch is the one it held — never while a handover it armed is pending,
    // where its own claim would be the protocol's cancel.
    //
    // The lease asked about is the PRINCIPAL's device — the token's, or a pad
    // resume credential's — never one the body names (SCRBRD-087: the same
    // person on a second device could otherwise keep the first device's lease
    // alive). A body naming another device is refused by name.
    heartbeat: async (req, res) => {
      const { id } = req.params, b = who(req);
      try {
        // Through scoring_lease_check, not a direct UPDATE: scoring_session
        // has no UPDATE policy by design, so the old statement matched nothing
        // and every heartbeat reported "not_token_holder" while the scorer was
        // holding the token perfectly well.
        const r = await runAsPrincipal(pool, secret, b, async (client, principal) => {
          const named = req.body?.device;
          if (named != null && named !== principal.deviceId) return { mismatch: true };
          const lease = (await client.query(`select * from scoring_lease_check($1,$2,$3)`,
                                            [id, principal.deviceId, req.body?.epoch])).rows[0] || {};
          // The pen-holder's line (TWO_PHONES R3, db/135): balls from another
          // phone set aside here, undecided. Only the pen's device is told.
          if (lease.holds) {
            lease.second_account = (await client.query(`select second_account_waiting($1) as n`, [id])).rows[0]?.n ?? 0;
          }
          return lease;
        });
        if (r.mismatch) { res.json({ ok: false, epoch: null, state: null, reason: "device_mismatch" }); return; }
        // db/33: on a complete match the lease is never extended and the
        // function says so in `state` (its shape cannot grow a reason).
        // db/132: a called-off match likewise, as match_abandoned.
        const over = r.state === "match_complete" || r.state === "match_abandoned";
        res.json({ ok: !!r.holds, epoch: r.epoch ?? null,
                   state: over ? null : (r.state ?? null),
                   ...(r.holds ? { secondAccount: r.second_account ?? 0 } : {}),
                   reason: r.holds ? null
                         : over ? r.state
                         : (r.found ? "not_token_holder" : "no_session") });
      } catch (/** @type {any} */ e) {
        // scoring_lease_check raises insufficient_privilege for a caller who
        // may not score this match: an answer, like the claim's no_capability,
        // not a server error.
        if (e.code === "42501") { res.json({ ok: false, epoch: null, state: null, reason: "no_capability" }); return; }
        res.status(e.status || 500).json({ error: e.code || e.message });
      }
    },

    // POST /matches/:id/session/handover/arm { device, pending, ballInFlight, to? }
    armHandover: async (req, res) => {
      const { id } = req.params, b = req.headers?.authorization;
      try {
        const r = await callFn(pool, secret, b,
          `select * from scoring_arm_handover($1,$2,$3,$4,$5)`,
          [id, req.body.device, req.body.pending ?? 0, !!req.body.ballInFlight, req.body.to || null]);
        res.json(await withBroadcast(id, b, r));
      } catch (/** @type {any} */ e) { res.status(e.status || 500).json({ error: e.code || e.message }); }
    },

    // POST /matches/:id/session/handover/claim { device, code }  → VERIFYING
    claimHandover: async (req, res) => {
      const { id } = req.params, b = req.headers?.authorization;
      try {
        const r = await callFn(pool, secret, b,
          `select * from scoring_claim_handover($1,$2,$3)`, [id, req.body.device, req.body.code]);
        // On success, also return the event log so the incoming device rebuilds state.
        if (r.ok) {
          // The SAME columns the sync path returns, not a shorter list. The
          // incoming device rebuilds the innings from this and then states the
          // score back for verification — hand it four columns and fromRow()
          // produces events with no kind, no runs and no batter, so its replay
          // says 0/0 and the handover fails verification every time.
          const evs = await runAsPrincipal(pool, secret, b, async client =>
            client.query(`select ${EVENT_COLUMNS} from ball_event where match_id = $1 order by seq`, [id]));
          r.events = evs.rows;
          // ...and how to fold it (SCRBRD-113/114): the fixture's start and
          // format and the match's playing conditions with their hash, which
          // the verify step below asks back.
          r.fold = await runAsPrincipal(pool, secret, b, (client) => matchFoldContext(client, id));
          await broadcastState(pool, secret, b, hub, id);
        }
        res.json(r);
      } catch (/** @type {any} */ e) { res.status(e.status || 500).json({ error: e.code || e.message }); }
    },

    // POST /matches/:id/session/handover/verify { device, runs, wickets, balls, conditionsHash? }
    //
    // THE CONDITIONS FIRST (SCRBRD-114, design §3.5). The incoming pad sends
    // the hash of the playing conditions it folded the log under (the one
    // the events read gave it, inn.conditionsHash). If the match's frozen
    // document says otherwise, the pad's figures were folded under other
    // rules — a free hit where the match has none — and comparing them with
    // the board would refuse or pass for the wrong reason. So it is refused
    // first, in words, nothing changes (the session stays verifying), and the
    // pad reopens the match to read them again. db/61 makes this a case for
    // the proof, not a scorer: a version is settled before its day, and a
    // fixed document never changes. A pad that sends no hash (a build from
    // before this) is not asked.
    verifyTakeover: async (req, res) => {
      const { id } = req.params, b = req.headers?.authorization;
      try {
        const sent = req.body?.conditionsHash;
        if (typeof sent === "string" || sent === null) {
          const fixed = await runAsPrincipal(pool, secret, b, async (client) =>
            (await client.query(`select doc_hash, fixed from match_playing_conditions($1)`, [id])).rows[0] ?? null);
          if (fixed?.fixed && fixed.doc_hash !== sent) {
            res.json({ ok: false, reason: "conditions_changed", epoch: null, state: null,
                       text: "This match's playing conditions changed since the pad opened it. Reopen the match to read them, then check the scoreboard again." });
            return;
          }
        }
        const r = await callFn(pool, secret, b,
          `select * from scoring_verify_takeover($1,$2,$3,$4,$5)`,
          [id, req.body.device, req.body.runs, req.body.wickets, req.body.balls]);
        res.json(await withBroadcast(id, b, r));
      } catch (/** @type {any} */ e) { res.status(e.status || 500).json({ error: e.code || e.message }); }
    },

    // POST /matches/:id/session/release { epoch, pending, device? }
    //
    // The holder puts the pen down (db/171, redesign slice 4): the scorer's
    // end screen, once everything is sent, so the coach's Confirm does not
    // wait out the 90 s lease. scoring_release() decides — this person, this
    // device, this generation, and nothing left on the phone (`pending`, the
    // outbox's own count, as the handover's arm asks it) — and bumps the
    // epoch, so a ball still in flight is quarantined, never lost.
    //
    // The device is the PRINCIPAL's (SCRBRD-087), as the heartbeat's: a body
    // naming another is refused by name. Also reached with a pad resume
    // credential (pad-resume.mjs PAD_ROUTES): the release is the credential's
    // own match's, and db/50's trigger ends the credential with it. The idle
    // state is broadcast from what the function answered, not re-read: under
    // a credential the re-read would run as a credential just ended.
    release: async (req, res) => {
      const { id } = req.params, b = who(req);
      try {
        const r = await runAsPrincipal(pool, secret, b, async (client, principal) => {
          const named = req.body?.device;
          if (named != null && named !== principal.deviceId) return { ok: false, reason: "device_mismatch", epoch: null };
          return (await client.query(`select * from scoring_release($1,$2,$3,$4)`,
            [id, principal.deviceId, Number.isInteger(req.body?.epoch) ? req.body.epoch : null,
             Number.isInteger(req.body?.pending) ? req.body.pending : null])).rows[0] || {};
        });
        if (r.ok) hub.broadcastSession(id, { state: "idle", epoch: r.epoch, holder: null });
        res.json(r);
      } catch (/** @type {any} */ e) { res.status(e.status || 500).json({ error: e.code || e.message }); }
    },

    // POST /matches/:id/session/force-release
    forceRelease: async (req, res) => {
      const { id } = req.params, b = req.headers?.authorization;
      try {
        const r = await callFn(pool, secret, b, `select * from scoring_force_release($1)`, [id]);
        res.json(await withBroadcast(id, b, r));
      } catch (/** @type {any} */ e) { res.status(e.status || 500).json({ error: e.code || e.message }); }
    },
  };
}
