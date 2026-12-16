/**
 * SCRBRD — a fixture's team sheet, names and order (REACH R-H, db/131).
 *
 *   GET /api/matches/:id/sheet      { matchId, rows: [{ side, battingNo, twelfth, name, captain, keeper }] }
 *   GET /api/matches/:id/captaincy  { matchId, captaincy: { side, kind } | null }
 *
 * Kameel, 27 Sep 2026 (STEP4 Q10): a parent sees the team sheet before the
 * match — "signed in, her own child's side and fixture only, the named
 * players and their order — names only, no profiles, ages or photos". The
 * database decides who: fixture_sheet() (db/131), as the caller, answers each
 * end of the fixture only to a reader who may read some boy on that end's
 * sheet (match_squad_read's own question), and returns six columns. This
 * route passes them on and adds nothing: no player id, no school, no age.
 *
 * Nothing is public here. A signed-out request is refused before anything is
 * read (runAsPrincipal), and a reader the function does not admit — a
 * spectator, a parent of another side — gets an empty list, the same answer
 * as a fixture whose sheet is not out yet: the route does not say which.
 */
import { runAsPrincipal } from "../auth/auth-db.mjs";
/** @import { RouteDeps, IdHandler } from "../api-types.mjs" */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @param {RouteDeps} deps @returns {Record<string, IdHandler>} */
export function sheetRoutes({ pool, secret }) {
  return {
    read: async (req, res) => {
      const id = String(req.params.id ?? "");
      if (!UUID.test(id)) return res.status(404).json({ error: "no_such_fixture" });
      try {
        const rows = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => (await client.query(
          `select side, batting_no, twelfth, name, captain, keeper from fixture_sheet($1)`, [id])).rows);
        res.json({
          matchId: id,
          // captain and keeper (db/192; Kameel, 11 Dec 2026): the family's "(c)" and "(wk)", on rows the function already gave.
          rows: rows.map((/** @type {any} */ r) => ({ side: r.side, battingNo: r.batting_no, twelfth: r.twelfth, name: r.name,
                                                      captain: r.captain === true, keeper: r.keeper === true })),
        });
      } catch (/** @type {any} */ e) {
        res.status(e.status || 500).json({ error: e.code || e.message });
      }
    },

    // Am I the captain of this match? (db/194; SEASON_ROLLOVER §6.3, SR-6;
    // Kameel, 11 Dec 2026: "now"). The pupil app draws the captain's view of
    // ONE fixture (SCRBRD-138 C2, the fixture's Captain section; C3–C5, the
    // Match Centre's Captain tab) on this answer and nothing else:
    // sheet_captaincy_mine() answers for the caller as himself (a live,
    // school-verified self link; never a pad's credential or a support hour)
    // whether that match's captain's view is his — the marked boy alone where
    // his end's sheet holds a mark, else the season's captain or
    // vice-captain of his side (138's gate) — and as what.
    // It says nothing about any other boy, and nothing to a parent, a coach or
    // a team-mate: null, the same as "not you".
    captaincy: async (req, res) => {
      const id = String(req.params.id ?? "");
      if (!UUID.test(id)) return res.status(404).json({ error: "no_such_fixture" });
      try {
        const rows = await runAsPrincipal(pool, secret, req.headers?.authorization, async (client) => (await client.query(
          `select side, kind from sheet_captaincy_mine($1)`, [id])).rows);
        const r = rows[0];
        res.json({ matchId: id, captaincy: r ? { side: r.side, kind: r.kind } : null });
      } catch (/** @type {any} */ e) {
        res.status(e.status || 500).json({ error: e.code || e.message });
      }
    },
  };
}
