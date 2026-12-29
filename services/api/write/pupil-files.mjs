/**
 * SCRBRD — may a pupil under 18 send his own request at a school (db/249)?
 *
 * One switch, asked of feature_enabled() for the school he names. Off, a parent
 * starts it: the claim route refuses before anything is written
 * (pupil-claim-api.mjs), and a list of schools or a team's link says
 * `parentStarts: true` so his screen shows a code for his parent instead. On,
 * they say nothing of it.
 */
/** The switch. */
export const PUPIL_FILES = "pupil_files_himself";

/** Off at this school? @param {{ query: (t: string, p: unknown[]) => Promise<{ rows: any[] }> }} client @param {string} school */
export async function parentStarts(client, school) {
  const { rows } = await client.query(`select feature_enabled($1, $2::uuid, null) as on`, [PUPIL_FILES, school]);
  return rows[0]?.on !== true;
}
/** As an answer carries it: only where a parent starts. @param {boolean} off */
export const starts = (off) => (off ? { parentStarts: true } : {});
