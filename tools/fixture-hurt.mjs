/**
 * The day the hurt walks play (db/226): the seed's 1XI fixture moved to today, its sheet named, and a team manager for
 * the side, whom the seed doesn't have. As the owner: selection and appointments are other walks' business.
 * @param {(t: string, p?: any[]) => Promise<any[]>} q
 */
export const HURT = {
  match: "77777777-0000-0000-0000-000000000002", school: "11111111-1111-1111-1111-111111111111",
  whitfield: "aaaaaaaa-0000-0000-0000-000000000001", bekker: "aaaaaaaa-0000-0000-0000-000000000002",
  pillay: "aaaaaaaa-0000-0000-0000-000000000005",
  // Eighteen in the seed, so no parent's link to him is live.
  naidoo: "aaaaaaaa-0000-0000-0000-000000000003", cele: "aaaaaaaa-0000-0000-0000-000000000004", manager: "walk.manager@example.invalid",
};
export async function playToday(q) {
  await q(`update match set starts_at = sa_today()::timestamp at time zone 'Africa/Johannesburg' where id = $1`, [HURT.match]);
  for (const [i, p] of [HURT.whitfield, HURT.pillay, HURT.bekker, HURT.naidoo].entries())
    await q(`insert into match_squad (match_id, player_id, side, batting_no) values ($1, $2, 'home', $3)`, [HURT.match, p, i + 1]);
  const [{ id }] = await q(`insert into app_user (school_id, email, name, role) values ($1, $2, 'Walk Manager', 'teammanager') returning id`, [HURT.school, HURT.manager]);
  await q(`insert into role_assignment (person_id, role, school_id, team_code) values ($1, 'teammanager', $2, '1XI')`, [id, HURT.school]);
}
/** Half of today so far, and at most `mins`: a time that has been, on this day, whenever the walk runs. */
export const earlierToday = (mins) => { const s = new Date(Date.now() + 7200e3); return Math.min(mins * 60000, (s.getUTCHours() * 3600 + s.getUTCMinutes() * 60) * 500); };
