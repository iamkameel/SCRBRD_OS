/**
 * SCRBRD — a child's identity number (db/232, docs/design/IDENTITY_NUMBERS.md).
 *
 * The number is checked, sealed and fingerprinted HERE, with keys the database
 * never holds, and is on no screen and in no answer after that. What comes back
 * is a line: the first six digits of an SA ID, and nothing of a passport.
 *
 * ONE NUMBER IS ONE BOY (Kameel, 24 Dec 2026). A number already on the school's
 * roster is refused with who has it, whatever the two names say.
 *
 * WITH NO KEYS the app runs and the doors refuse a typed number in words
 * (numbers_not_kept_yet). It is refused, not dropped and not stored plain: the
 * office still has it in front of them, and can add the boy by his date of birth.
 *
 *   GET  /api/schools/:id/identity-numbers          can numbers be kept, how many
 *        are on record, and the ones to check with the family
 *   POST /api/players/:id/identity-number           { kind, country?, number } or
 *        { kind: "none" }, with replace: true to put right the one on record
 *   POST /api/players/:id/identity-number/seen      "document seen"
 *   GET  /api/players/:id/identity-number/beside?other=   two records, side by side
 *   GET  /api/platform/identity-numbers             the owner's: are the keys read, and
 *        how many numbers written before them are still kept plain
 *   POST /api/platform/identity-numbers/seal        seals those, all or none. He has just
 *        touched his own confirmed phone, or it is refused (db/238)
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
import { PURPOSE, printOf, sealOnFile } from "../crypto/seal-on-file.mjs";
import { readIdentityNumber } from "@scrbrd/policy/identity-number";
/** @import { RouteDeps, Handler, Db } from "../api-types.mjs" */
/** @import { KeyRing, NoKeyRing } from "../crypto/key-ring.mjs" */
/** @import { IdentityNumber } from "@scrbrd/policy/identity-number" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @typedef {{ playerId: string, fullName: string, teamCode: string | null, left: boolean }} OtherBoy */
/** @typedef {Error & { status: number, other?: OtherBoy }} NumberRefused */

/** The status each refusal is answered with; any other is a 422. @type {Record<string, number>} */
const STATUS = { not_permitted: 403, id_number_needs_the_office: 403, number_twice: 409, number_on_file: 409, numbers_not_kept_yet: 503, key_wrong: 503 };

/** @param {string} reason @param {OtherBoy} [other] @returns {NumberRefused} */
export const numberRefused = (reason, other) =>
  Object.assign(new Error(reason), { status: STATUS[reason] ?? 422, ...(other ? { other } : {}) });

const boyOf = (/** @type {any} */ r) => ({ playerId: r.player_id, fullName: r.full_name, teamCode: r.team_code ?? null, left: r.has_left === true });

/**
 * The one place a number is sealed, matched or refused, for every door.
 * @param {KeyRing | NoKeyRing} ring
 */
export function identityKeeper(ring) {
  /** What two numbers are matched by. The school is inside it, so no two schools' can meet (§6). */
  const print = (/** @type {KeyRing} */ keys, /** @type {string} */ school, /** @type {IdentityNumber} */ id) =>
    printOf(keys, { school, kind: id.kind, country: id.country, number: id.number });

  return {
    ready: ring.ready,
    /**
     * A typed number, checked, or null when none was typed. Throws what the
     * screen says.
     * @param {any} b  the request body: idNumber, idKind, idCountry
     * @returns {IdentityNumber | null}
     */
    read(b) {
      const id = readIdentityNumber({ kind: b?.idKind, country: b?.idCountry, number: b?.idNumber });
      if (!id) return null;
      if (!ring.ready) throw numberRefused("numbers_not_kept_yet");
      if (!id.ok) throw numberRefused(id.reason);
      return id;
    },
    /** @param {string} school @param {IdentityNumber} id */
    fingerprint: (school, id) => ring.ready ? print(ring, school, id) : null,
    fingerprintKeyId: ring.ready ? ring.fingerprintKeyId : "none",

    /**
     * Who at the school has these numbers already: the place in `ids`, to him.
     * Each call is in the use log. The office's; anyone else is refused.
     * @param {Db} client @param {string} school @param {IdentityNumber[]} ids
     * @param {"add_player" | "import" | "profile"} why
     * @returns {Promise<Map<number, OtherBoy>>}
     */
    async who(client, school, ids, why) {
      /** @type {Map<number, OtherBoy>} */ const found = new Map();
      if (!ids.length || !ring.ready) return found;
      const { rows } = await client.query(`select * from identity_numbers_match($1::uuid, $2::bytea[], $3, $4)`,
        [school, ids.map((id) => print(ring, school, id)), ring.fingerprintKeyId, why]);
      for (const r of rows) found.set(r.n - 1, boyOf(r));
      // A number still in the plain column, not sealed yet: compared here, among
      // the boys the office may read, so it is not sent to the database.
      const six = [...new Set(ids.map((id) => id.shown).filter(Boolean))];
      if (six.length) {
        const plain = (await client.query(
          `select m.id as player_id, m.full_name, m.team_code, false as has_left, m.id_number
             from player_masked m where m.school_id = $1::uuid and left(m.id_number, 6) = any ($2::text[])`, [school, six])).rows;
        ids.forEach((id, i) => { const p = plain.find((r) => r.id_number === id.number); if (p && !found.has(i)) found.set(i, boyOf(p)); });
      }
      return found;
    },

    /**
     * Write one on a boy's record. Returns how it went; throws a refusal.
     * @param {Db} client @param {{ playerId: string, schoolId: string, id: IdentityNumber, replace?: boolean, given?: "office" | "import" }} o
     * @returns {Promise<string>}
     */
    async put(client, { playerId, schoolId, id, replace = false, given = "office" }) {
      if (!ring.ready) throw numberRefused("numbers_not_kept_yet");
      let mode = replace ? "replace" : "first";
      if (!replace && id.kind === "sa_id") {
        const [p] = (await client.query(`select m.id_number from player_masked m where m.id = $1::uuid`, [playerId])).rows;
        if (p?.id_number === id.number) mode = "same";
      }
      const { sealed, keyId } = ring.seal(PURPOSE, playerId, id.number);
      const [r] = (await client.query(`select * from identity_number_put($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9::date, $10, $11)`,
        [playerId, id.kind, id.country, sealed, keyId, print(ring, schoolId, id), ring.fingerprintKeyId, id.shown, id.carriesBorn, mode, given])).rows;
      if (!r?.ok) {
        throw numberRefused(r?.reason ?? "not_permitted", r?.twin_id
          ? { playerId: r.twin_id, fullName: r.twin_name, teamCode: r.twin_team ?? null, left: r.twin_left === true } : undefined);
      }
      return r.reason;
    },
  };
}
/** @typedef {ReturnType<typeof identityKeeper>} IdentityKeeper */

/** A number's refusal, answered. @param {import("../api-types.mjs").ApiResponse} res @param {any} e @returns {boolean} whether it was one */
export function saidRefused(res, e) {
  if (e?.message === "identity_key_wrong") { res.status(503).json({ error: "key_wrong" }); return true; }
  if (!e?.other && !(e?.message in STATUS)) return false;
  res.status(e.status ?? 422).json({ error: e.message, ...(e.other ? { other: e.other } : {}) });
  return true;
}

/**
 * A leaver's number goes twelve months after his leaving day (Q6): the database
 * decides whose, this asks once an hour with the other sweeps.
 * @param {{ query: (text: string) => Promise<{ rows: any[] }> }} pool
 */
export async function lapseIdentityNumbers(pool, log = (/** @type {string} */ m) => console.warn(m)) {
  try { return Number((await pool.query("select identity_numbers_lapse() as n")).rows[0]?.n ?? 0); }
  catch (/** @type {any} */ e) { log(`identity numbers: the sweep failed (${e?.code || "error"}); it runs again within the hour`); return null; }
}

/** Why the owner's seal is refused, by db/238's word. @type {Record<string, number>} */
const SEAL_STATUS = { not_permitted: 403, not_confirmed: 403, pass_first: 403, numbers_not_kept_yet: 503, key_wrong: 503 };

/** @param {RouteDeps & { numbers: IdentityKeeper, ring: KeyRing | NoKeyRing }} deps @returns {Record<string, Handler>} */
export function identityNumberRoutes({ pool, secret, numbers, ring }) {
  const fail = (/** @type {any} */ res, /** @type {any} */ e) => {
    if (saidRefused(res, e)) return;
    const status = e.code === "42501" ? 403 : (e.status || 500);
    res.status(status).json({ error: e.code === "42501" ? "not_permitted" : status >= 500 ? "error" : (e.message || "error") });
  };
  const uuid = (/** @type {unknown} */ v) => {
    const s = String(v ?? "");
    if (!UUID.test(s)) throw Object.assign(new Error("not_found"), { status: 404 });
    return s;
  };
  return {
    onFile: async (req, res) => {
      try {
        const n = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => (await client.query(`select identity_numbers_plain_count() as n`)).rows[0]?.n);
        if (n == null) return res.status(404).json({ error: "not_found" });
        res.json({ kept: ring.ready, notSealed: n });
      } catch (/** @type {any} */ e) { fail(res, e); }
    },

    seal: async (req, res) => {
      const no = (/** @type {string} */ why) => res.status(SEAL_STATUS[why] ?? 403).json({ error: why });
      try {
        if (!ring.ready) return no("numbers_not_kept_yet");
        const keys = ring;
        const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client, principal) => {
          const session = String(principal.sessionId);
          const [{ why }] = (await client.query(`select identity_seal_refusal($1::uuid) as why`, [session])).rows;
          if (why) return { why };
          return { n: await sealOnFile(async (text, params) => (await client.query(text, params)).rows, keys, session) };
        });
        if (out.why || !out.n) return no(out.why ?? "not_permitted");
        // Counts, never a number: how many were sealed, and how many of them the office must ask a family about.
        res.json({ sealed: out.n.sealed, toCheck: out.n.checkDigit + out.n.birthday + out.n.twoBoys });
      } catch (/** @type {any} */ e) {
        // sealOnFile()'s own words are counts and a sentence; everything it did is undone.
        if (e?.said) return no("key_wrong");
        fail(res, e);
      }
    },

    school: async (req, res) => {
      try {
        const school = uuid(req.params.id);
        const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          const [c] = (await client.query(`select * from identity_number_counts($1::uuid)`, [school])).rows;
          if (!c) return null;
          const { rows } = await client.query(`select * from identity_numbers_to_check($1::uuid)`, [school]);
          return { kept: numbers.ready, boys: c.boys, onRecord: c.on_record, noneGiven: c.none_given, noNumber: c.no_number,
                   toCheck: rows.map((r) => ({ ...boyOf(r), shown: r.shown ?? null, why: r.why, sameAs: r.same_as ?? [] })) };
        });
        if (!out) throw numberRefused("not_permitted");
        res.json(out);
      } catch (/** @type {any} */ e) { fail(res, e); }
    },

    put: async (req, res) => {
      try {
        const player = uuid(req.params.id);
        const b = req.body || {}, replace = b.replace === true;
        const none = b.kind === "none";
        const id = none ? null : numbers.read({ idKind: b.kind, idCountry: b.country, idNumber: b.number });
        if (!none && !id) throw numberRefused("id_number_unreadable");
        // A number another boy has is answered after the transaction, not thrown
        // in it, so the comparison stays in the use log.
        /** @type {{ how?: string, other?: OtherBoy, refused?: NumberRefused }} */
        const out = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => {
          const [p] = (await client.query(`select m.school_id, player_born_office(m.school_id) as office from player_masked m where m.id = $1::uuid`, [player])).rows;
          if (p?.office !== true) throw numberRefused("id_number_needs_the_office");
          if (!id) {
            const [r] = (await client.query(`select ok, reason from identity_number_put($1::uuid, 'none', null, null, null, null, null, null, null, $2, 'office')`,
              [player, replace ? "replace" : "first"])).rows;
            if (!r?.ok) throw numberRefused(r?.reason ?? "not_permitted");
            return { how: r.reason };
          }
          const other = (await numbers.who(client, p.school_id, [id], "profile")).get(0);
          if (other && other.playerId !== player) return { other };
          try { return { how: await numbers.put(client, { playerId: player, schoolId: p.school_id, id, replace }) }; }
          catch (/** @type {any} */ e) { if (e.code) throw e; return { refused: e }; }
        });
        if (out.refused) throw out.refused;
        if (out.other) throw numberRefused("number_twice", out.other);
        res.json({ playerId: player, how: out.how });
      } catch (/** @type {any} */ e) { fail(res, e); }
    },

    seen: async (req, res) => {
      try {
        const player = uuid(req.params.id);
        const [r] = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) =>
          (await client.query(`select * from identity_number_seen($1::uuid)`, [player])).rows);
        if (!r?.ok) throw numberRefused(r?.reason ?? "not_permitted");
        res.json({ playerId: player, seen: true });
      } catch (/** @type {any} */ e) { fail(res, e); }
    },

    beside: async (req, res) => {
      try {
        // Without `other`, his alone.
        const ids = [uuid(req.params.id), ...(req.query?.other ? [uuid(req.query.other)] : [])];
        const rows = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) =>
          (await client.query(`select identity_number_holds(u.id) as holds from unnest($1::uuid[]) with ordinality u(id, n) order by u.n`, [ids])).rows);
        if (rows.some((r) => !r.holds)) throw numberRefused("not_permitted");
        res.json({ records: rows.map((r) => r.holds) });
      } catch (/** @type {any} */ e) { fail(res, e); }
    },
  };
}
