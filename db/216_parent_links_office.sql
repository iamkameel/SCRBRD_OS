-- ══════════════════════════════════════════════════════════════════
--  216 · Parent links and the office: which requests the office finishes,
--        "parents are linked by the office only", the week's links read by
--        a second person, and who is told when a link ends
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Two tables, their functions, one trigger, and a small edit to
-- each function section 6 names. No role or capability changes.
--
-- WHAT THIS CHANGES
--   1. THE COACH'S CONFIRM (db/196, Q2; Kameel's D5 stands). The coach confirms
--      a parent for a boy the office has listed nobody for and whose parents'
--      links have never changed. For every other boy the office finishes the
--      request: he has a verified, live guardian link (Kameel, 16 Dec 2026); a
--      guardian's row for him is on the family list, not claimed, withdrawn or
--      cleared; a guardian's link to him has ended before; or he is marked (2).
--      And for every boy, while his school links parents from its list and no
--      list of parents has ever been uploaded there.
--      One answer for all of them, `office_finishes`, and never which.
--   2. PARENTS ARE LINKED BY THE OFFICE ONLY: a mark on a boy, set and ended by
--      guardian.link.manage at his school or by its DSO. Append-only and
--      end-dated, with who and when. No reason is asked for or kept: the school
--      keeps that on paper. While it stands a family-list row for a parent of
--      his links nobody by itself and waits for the office, and the coach's
--      Confirm goes to the office. An upload that lists a parent for him warns.
--      It is read by those who set it, who are also the people who may link a
--      parent at his school; never by anybody who is or was linked to him as a
--      parent, whatever else they hold; never by a coach or the boy. The table
--      is read through functions only, and setting or ending it is filed in the
--      log as safeguarding's, so the school's DSOs alone read that row. When a
--      parent is linked to a marked boy, and when a mark ends, the DSOs and whoever
--      set the mark are each told, every time: never folded into a day's count, and
--      never a parent of his, nor the person who did it.
--   3. PARENT LINKS TO READ: every link made and every link ended at a school that
--      nobody has read, however old, oldest first, by name, with who did it and by
--      which door; and any week, to look back on. Read by the office, the principal
--      and the DSO. "I have read these" is the principal's or the DSO's, for what the
--      screen shows and twenty-five at the most, and is kept with who, when and which
--      links. A link counts as read when somebody other than the person who made or
--      ended it, and no parent of that boy, has read it. A reader who may already read
--      an account's whole address sees it whole here. A parent of the boy, whatever
--      else he holds, is not shown the other parent, the address or who did it. A
--      school with a link unread for fourteen days tells its principal and the owner,
--      each week, on the API's hourly sweep.
--   4. ENDING A LINK TELLS THE PRINCIPAL, by name, when a person ends a
--      guardian's link to a boy under eighteen; the DSO, where the principal
--      ended it or there is none; the owner, where there is neither. Each one is sent: db/210's daily count does
--      not fold these.
--   5. A LINK MADE BY HAND (db/62, db/161): whoever made a waiting link never
--      checks it, so it takes two people; and no link is made for an account that
--      is at no school and holds no role at this one.
--      And nobody checks a link to a boy of whom he is, or was, a parent.
--   6. A PARENT'S REQUEST is answered, yes or no, by nobody who is, or was, a parent
--      of the boy it is for, whatever else he holds: guardian_own_family.
--   7. LIFT CLUBS: a new policy asks drivers for clearance unless the principal
--      says otherwise. A signed policy keeps what was signed.
--
-- TO PASTE: after db/215, as the schema owner, as one run (the SQL Editor's
-- single run, or psql -1 -v ON_ERROR_STOP=1 -f). It does not need db/214.
-- Safe to paste twice. Paste it before the API that reads it is
-- deployed. services/api/expected-migrations.json lists 216. Its proof is
-- db/99 §196.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regprocedure('team_invite_confirm(uuid,uuid)') IS NULL OR to_regprocedure('guardian_link_told()') IS NULL
     OR to_regprocedure('family_link_ended_on(uuid,uuid)') IS NULL OR to_regclass('guardian_link_ending') IS NULL
     OR to_regprocedure('safeguarding_reader(uuid)') IS NULL OR to_regprocedure('principal_else_dso_else_owner(uuid,uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/216 needs db/57, db/109, db/174, db/196, db/210 and db/215: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'assignment_subject'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/216: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;


-- ── 1 · The mark ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS guardian_link_mark (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  set_on    date NOT NULL,
  set_by    uuid NOT NULL REFERENCES app_user(id),
  set_at    timestamptz NOT NULL DEFAULT now(),
  -- End-dated, never deleted.
  ended_on  date,
  ended_by  uuid REFERENCES app_user(id),
  ended_at  timestamptz,
  CONSTRAINT guardian_link_mark_dates CHECK (ended_on IS NULL OR ended_on >= set_on),
  CONSTRAINT guardian_link_mark_end_is_whole
    CHECK ((ended_on IS NULL) = (ended_by IS NULL) AND (ended_on IS NULL) = (ended_at IS NULL))
);
CREATE INDEX IF NOT EXISTS guardian_link_mark_player ON guardian_link_mark (player_id);
CREATE UNIQUE INDEX IF NOT EXISTS guardian_link_mark_one_open ON guardian_link_mark (player_id) WHERE ended_on IS NULL;
COMMENT ON TABLE guardian_link_mark IS
  'db/216: "parents are linked by the office only", a mark on a boy. End-dated, never deleted. Holds no reason. Functions only.';
ALTER TABLE guardian_link_mark ENABLE ROW LEVEL SECURITY;

-- The week's links, read: who, when, and exactly which links were on the page.
CREATE TABLE IF NOT EXISTS guardian_link_reading (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  from_on   date NOT NULL,
  to_on     date NOT NULL CHECK (to_on >= from_on),
  made      uuid[] NOT NULL,
  ended     uuid[] NOT NULL,
  read_by   uuid NOT NULL REFERENCES app_user(id),
  read_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guardian_link_reading_school ON guardian_link_reading (school_id, to_on);
COMMENT ON TABLE guardian_link_reading IS
  'db/216: "I have read these" on a week of parent links: the principal or the DSO, when, and the links shown. Never edited. Functions only.';
ALTER TABLE guardian_link_reading ENABLE ROW LEVEL SECURITY;

-- A list row for a marked boy is used up to the office's queue, and says so.
ALTER TABLE family_register DROP CONSTRAINT IF EXISTS family_register_outcome_reason_check;
ALTER TABLE family_register ADD CONSTRAINT family_register_outcome_reason_check
  CHECK (outcome_reason IN ('details_disagree', 'uploader_authority_lapsed', 'not_switched_on', 'has_account', 'refused', 'office_only'));


-- ── 2 · Who may know of the mark ───────────────────────────────────
-- Is he marked now? Internal: the doors ask it, and nobody is told the answer.
CREATE OR REPLACE FUNCTION guardian_link_marked(p_player uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM guardian_link_mark m WHERE m.player_id = p_player AND m.ended_on IS NULL)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Is, or was, this person linked to him as a parent, or the boy himself?
CREATE OR REPLACE FUNCTION guardian_link_family_ever(p_player uuid, p_person uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id
                  WHERE g.player_id = p_player AND a.person_id = p_person AND a.role IN ('guardian', 'selfaccess', 'player'))
      OR EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_person AND u.player_id = p_player)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION guardian_link_mine_ever(p_player uuid) RETURNS boolean AS $$
  SELECT guardian_link_family_ever(p_player, app_user_id())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- May the caller set, end and read the mark: guardian.link.manage at his
-- school (a platform key only inside a support session there), or its DSO.
CREATE OR REPLACE FUNCTION guardian_link_mark_keeper(p_player uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND player_school(p_player) IS NOT NULL
     AND NOT guardian_link_mine_ever(p_player)
     AND (pupil_claim_office(player_school(p_player)) OR coalesce(safeguarding_reader(player_school(p_player)), false))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Does the office finish a parent's request for him, rather than the coach?
CREATE OR REPLACE FUNCTION guardian_link_office_finishes(p_player uuid) RETURNS boolean AS $$
  SELECT guardian_link_marked(p_player)
      -- The school links parents from its list, and has never put a parent on one.
      OR (family_list_links_on(player_school(p_player))
          AND NOT EXISTS (SELECT 1 FROM family_register r WHERE r.school_id = player_school(p_player) AND r.kind = 'guardian'))
      OR family_link_ended_on(p_player, NULL) IS NOT NULL
      OR EXISTS (SELECT 1 FROM family_register r WHERE r.player_id = p_player AND r.kind = 'guardian'
                    AND r.claimed_at IS NULL AND r.withdrawn_at IS NULL AND r.redacted_at IS NULL)
      OR EXISTS (SELECT 1 FROM assignment_subject g
                   JOIN role_assignment a ON a.id = g.assignment_id AND a.role = 'guardian' AND a.active
                  WHERE g.player_id = p_player AND g.verification_state = 'verified'
                    AND g.valid_from <= sa_today() AND (g.valid_until IS NULL OR g.valid_until > sa_today()))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Filed as safeguarding's, so db/57 keeps the row to the school's DSOs.
CREATE OR REPLACE FUNCTION guardian_link_mark_log(p_player uuid, p_act text) RETURNS void AS $$
  INSERT INTO access_log (school_id, person_id, resource, record_ids, record_count, device_id)
  VALUES (player_school(p_player), app_user_id(), 'safeguarding.parent_link_mark_' || p_act, ARRAY[p_player], 1, app_device_id())
$$ LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- One notice, each time, about a marked boy: to the school's DSOs and to whoever set
-- the mark, while he may still keep one there. Never whoever did it, nor whom it is
-- about, nor a parent of his. With none of them left, a head of the school, else the owner.
CREATE OR REPLACE FUNCTION guardian_link_mark_told(p_player uuid, p_set_by uuid, p_about uuid, p_subject uuid, p_title text, p_body text) RETURNS void AS $$
DECLARE v_school uuid := player_school(p_player); v_did uuid := app_user_id(); v_to uuid[];
BEGIN
  v_to := ARRAY(SELECT DISTINCT a.person_id FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
                 WHERE a.school_id = v_school
                   AND (person_live_at(a.person_id, v_school, ARRAY['dso'])
                        OR (a.person_id = p_set_by AND person_live_at(a.person_id, v_school, ARRAY['schooladmin', 'principal'])))
                   AND a.person_id IS DISTINCT FROM v_did AND a.person_id IS DISTINCT FROM p_about
                   AND NOT guardian_link_family_ever(p_player, a.person_id));
  IF cardinality(v_to) = 0 THEN
    v_to := ARRAY(SELECT h FROM unnest(principal_else_dso_else_owner(v_school, v_did, p_about)) h WHERE NOT guardian_link_family_ever(p_player, h));
  END IF;
  IF cardinality(v_to) = 0 THEN v_to := principal_else_dso_else_owner(NULL, v_did, p_about); END IF;
  INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                            required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
  SELECT v_school, NULL, 'school', 'system', 'medium', p_title, p_body, 'news.read', false, 'system', p_subject, r, p_player FROM unnest(v_to) r;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Set the mark. (ok, reason): not_permitted (also for no such boy) · already_marked. */
CREATE OR REPLACE FUNCTION guardian_link_mark_set(p_player uuid) RETURNS TABLE (ok boolean, reason text) AS $$
BEGIN
  IF NOT coalesce(guardian_link_mark_keeper(p_player), false) THEN RETURN QUERY SELECT false, 'not_permitted'::text; RETURN; END IF;
  INSERT INTO guardian_link_mark (player_id, set_on, set_by) VALUES (p_player, sa_today(), app_user_id())
    ON CONFLICT (player_id) WHERE ended_on IS NULL DO NOTHING;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'already_marked'::text; RETURN; END IF;
  PERFORM guardian_link_mark_log(p_player, 'set');
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** End the mark. The row stays. (ok, reason): not_permitted · not_marked. */
CREATE OR REPLACE FUNCTION guardian_link_mark_end(p_player uuid) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE k guardian_link_mark%ROWTYPE;
BEGIN
  IF NOT coalesce(guardian_link_mark_keeper(p_player), false) THEN RETURN QUERY SELECT false, 'not_permitted'::text; RETURN; END IF;
  UPDATE guardian_link_mark m SET ended_on = greatest(sa_today(), m.set_on), ended_by = app_user_id(), ended_at = now()
   WHERE m.player_id = p_player AND m.ended_on IS NULL RETURNING * INTO k;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'not_marked'::text; RETURN; END IF;
  PERFORM guardian_link_mark_log(p_player, 'ended');
  PERFORM guardian_link_mark_told(p_player, k.set_by, NULL, k.id, 'Parents linked by the office only: ended for a boy',
    'His parents were linked by the office only: ' || (SELECT p.full_name FROM player p WHERE p.id = p_player) || '. That was ended on '
      || to_char(sa_today(), 'FMDD FMMonth YYYY') || ', by ' || actor_words(app_user_id())
      || '. A parent on the family list can now be linked to him at once. If the school did not expect this, set it again today, in Edit Profile, and ask them about it.');
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * What a keeper reads of him before linking a parent: the mark, who set it and
 * when, and the last day a guardian's link to him ended, never why; and which boy
 * it is, by his side, and by his year of birth where the keeper may read his age.
 * No row for anybody else, which is also the answer for no such boy.
 */
DROP FUNCTION IF EXISTS guardian_link_note(uuid);
CREATE FUNCTION guardian_link_note(p_player uuid)
RETURNS TABLE (office_only boolean, set_on date, set_by_name text, ended_on date, team_code text, born_year integer) AS $$
  SELECT m.id IS NOT NULL, m.set_on, (SELECT u.name FROM app_user u WHERE u.id = m.set_by),
         family_link_ended_on(p_player, NULL), player_team(p_player),
         (SELECT extract(year FROM p.born)::int FROM player p
           WHERE p.id = p_player AND app_can('player.age.read', p.school_id, '*'::text, p.id, NULL::uuid))
    FROM (SELECT 1) one LEFT JOIN guardian_link_mark m ON m.player_id = p_player AND m.ended_on IS NULL
   WHERE guardian_link_mark_keeper(p_player)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** The same two facts on a waiting request, for the boy its list row or its own row names. */
CREATE OR REPLACE FUNCTION guardian_link_request_note(p_request uuid)
RETURNS TABLE (office_only boolean, ended_on date) AS $$
  SELECT n.office_only, n.ended_on
    FROM role_request q
    CROSS JOIN LATERAL (
      SELECT coalesce(q.player_id, (SELECT r.player_id FROM family_register r
                                     WHERE r.claimed_request = q.id AND r.kind = 'guardian'
                                       AND r.outcome_reason IS DISTINCT FROM 'details_disagree'
                                     ORDER BY r.claimed_at DESC, r.id LIMIT 1)) AS player_id) b
    CROSS JOIN LATERAL guardian_link_note(b.player_id) n
   WHERE q.id = p_request AND q.role = 'guardian' AND q.person_id <> app_user_id()
     AND player_school(b.player_id) = q.school_id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 3 · The week's parent links ────────────────────────────────────
-- Part of an address: its first letter and where it is.
CREATE OR REPLACE FUNCTION address_part(p_email text) RETURNS text AS $$
  SELECT CASE WHEN p_email LIKE '%_@_%' THEN left(btrim(p_email), 1) || '•••@' || split_part(btrim(p_email), '@', 2) END
$$ LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION guardian_links_reader(p_school uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND (pupil_claim_office(p_school) OR coalesce(safeguarding_reader(p_school), false))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The principal or the DSO of the school, by an appointment there.
CREATE OR REPLACE FUNCTION guardian_links_signer(p_school uuid) RETURNS boolean AS $$
  SELECT guardian_links_reader(p_school) AND person_live_at(app_user_id(), p_school, ARRAY['principal', 'dso'])
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Every link made and ended from one day to another. Internal: it asks nobody
-- who they are. by_id is who made or ended it; NULL where no person did.
CREATE OR REPLACE FUNCTION guardian_links_between(p_school uuid, p_from date, p_to date)
RETURNS TABLE (what text, link_id uuid, happened_at timestamptz, player_id uuid, parent_id uuid, door text, by_id uuid) AS $$
  SELECT 'made', g.id, coalesce(g.verified_at, g.created_at), g.player_id, a.person_id,
         CASE WHEN EXISTS (SELECT 1 FROM team_invite_confirmation c WHERE c.assignment_id = a.id AND c.player_id = g.player_id) THEN 'coach'
              WHEN EXISTS (SELECT 1 FROM family_register r WHERE r.granted_assignment = a.id AND r.player_id = g.player_id AND r.kind = 'guardian') THEN 'list'
              WHEN EXISTS (SELECT 1 FROM role_request q WHERE q.assignment_id = a.id AND q.role = 'guardian' AND q.state = 'granted'
                              AND (q.player_id IS NULL OR q.player_id = g.player_id)) THEN 'request'
              ELSE 'office' END,
         coalesce(g.verified_by, g.created_by)
    FROM assignment_subject g
    JOIN role_assignment a ON a.id = g.assignment_id AND a.role = 'guardian'
    JOIN player p ON p.id = g.player_id AND p.school_id = p_school
   WHERE (g.verification_state = 'verified' OR g.verified_at IS NOT NULL)
     AND sa_date(coalesce(g.verified_at, g.created_at)) BETWEEN p_from AND p_to
  UNION ALL
  SELECT 'ended', e.link_id, e.ended_at, e.player_id, e.guardian_id, NULL, e.ended_by
    FROM guardian_link_ending e
   WHERE e.school_id = p_school AND sa_date(e.ended_at) BETWEEN p_from AND p_to
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The same links as one reader sees them. `yours`: he made or ended it. `family`:
-- he is, or was, a parent of that boy, and then neither the other parent, the
-- address nor who did it is shown. Either way somebody else reads it. The whole
-- address goes to a reader who may already read that account's (user.read, db/118);
-- part of it to any other. A boy who has moved school since is not named.
-- Internal: the two pages below ask who is reading.
CREATE OR REPLACE FUNCTION guardian_links_shown(p_school uuid, p_from date, p_to date)
RETURNS TABLE (what text, link_id uuid, happened_at timestamptz, player_id uuid, player_name text, team_code text, parent_name text, address text,
               door text, by_name text, yours boolean, family boolean, read_by_name text, read_at timestamptz) AS $$
  SELECT b.what, b.link_id, b.happened_at, p.id, p.full_name, p.team_code,
         CASE WHEN NOT f.is THEN u.name END,
         CASE WHEN NOT f.is THEN coalesce(CASE WHEN app_can('user.read', u.school_id, NULL::text, u.id, '00000000-0000-0000-0000-000000000000'::uuid)
                                               THEN app_user_email_seen(u.id, p_school, m.address) END, address_part(m.address)) END,
         b.door, CASE WHEN b.by_id IS NOT NULL AND NOT f.is THEN actor_words(b.by_id) END, coalesce(b.by_id = app_user_id(), false), f.is,
         rd.name, rd.read_at
    FROM guardian_links_between(p_school, p_from, p_to) b
    CROSS JOIN LATERAL (SELECT guardian_link_mine_ever(b.player_id) AS is) f
    LEFT JOIN player p ON p.id = b.player_id AND p.school_id = p_school
    LEFT JOIN app_user u ON u.id = b.parent_id
    LEFT JOIN LATERAL (SELECT coalesce((SELECT x.email_at_link FROM auth_identity x
                                         WHERE x.user_id = u.id AND x.provider = 'google.com' AND x.revoked_at IS NULL
                                         ORDER BY x.linked_at DESC, x.id LIMIT 1), u.email) AS address) m ON true
    LEFT JOIN LATERAL (SELECT ru.name, r.read_at FROM guardian_link_reading r JOIN app_user ru ON ru.id = r.read_by
                        WHERE r.school_id = p_school AND b.link_id = ANY (CASE b.what WHEN 'made' THEN r.made ELSE r.ended END)
                        ORDER BY r.read_at, r.id LIMIT 1) rd ON true
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** One week, to look back on: the seven days to p_to (today when not given), newest first. Its read is logged. */
DROP FUNCTION IF EXISTS guardian_links_week(uuid, date);
CREATE FUNCTION guardian_links_week(p_school uuid, p_to date DEFAULT NULL)
RETURNS TABLE (what text, link_id uuid, happened_at timestamptz, player_id uuid, player_name text, team_code text, parent_name text, address text,
               door text, by_name text, yours boolean, family boolean, read_by_name text, read_at timestamptz) AS $$
DECLARE v_to date := least(coalesce(p_to, sa_today()), sa_today());
BEGIN
  IF NOT coalesce(guardian_links_reader(p_school), false) THEN RETURN; END IF;
  INSERT INTO access_log (school_id, person_id, resource, record_ids, record_count, device_id)
  SELECT p_school, app_user_id(), 'guardian_link.week', coalesce(array_agg(DISTINCT b.player_id) FILTER (WHERE b.player_id IS NOT NULL), '{}'),
         count(DISTINCT b.player_id)::int, app_device_id()
    FROM guardian_links_between(p_school, v_to - 6, v_to) b;
  RETURN QUERY SELECT * FROM guardian_links_shown(p_school, v_to - 6, v_to) w ORDER BY w.happened_at DESC, w.link_id, w.what;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * What nobody has read, however old: the oldest twenty-five. One who may sign is
 * shown what he may sign, so neither his own nor his family's; the office is shown
 * them all. Its read is logged.
 */
CREATE OR REPLACE FUNCTION guardian_links_unread(p_school uuid)
RETURNS TABLE (what text, link_id uuid, happened_at timestamptz, player_id uuid, player_name text, team_code text, parent_name text, address text,
               door text, by_name text, yours boolean, family boolean, read_by_name text, read_at timestamptz) AS $$
DECLARE v_sign boolean := coalesce(guardian_links_signer(p_school), false); v_ids uuid[];
BEGIN
  IF NOT coalesce(guardian_links_reader(p_school), false) THEN RETURN; END IF;
  RETURN QUERY SELECT * FROM guardian_links_shown(p_school, '-infinity', sa_today()) w
                WHERE w.read_at IS NULL AND NOT (v_sign AND (w.yours OR w.family)) ORDER BY w.happened_at, w.link_id, w.what LIMIT 25;
  SELECT coalesce(array_agg(DISTINCT q.player_id) FILTER (WHERE q.player_id IS NOT NULL), '{}') INTO v_ids
    FROM (SELECT w.player_id FROM guardian_links_shown(p_school, '-infinity', sa_today()) w
           WHERE w.read_at IS NULL AND NOT (v_sign AND (w.yours OR w.family)) ORDER BY w.happened_at, w.link_id, w.what LIMIT 25) q;
  INSERT INTO access_log (school_id, person_id, resource, record_ids, record_count, device_id)
  VALUES (p_school, app_user_id(), 'guardian_link.unread', v_ids, cardinality(v_ids), app_device_id());
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * "I have read these": the links the screen showed him, twenty-five at the most,
 * less any somebody has read, his own and his family's. (ok, reason, links):
 * not_permitted · too_many · nothing_to_read.
 */
DROP FUNCTION IF EXISTS guardian_links_read(uuid, date, uuid[], uuid[]);
CREATE OR REPLACE FUNCTION guardian_links_read(p_school uuid, p_made uuid[], p_ended uuid[])
RETURNS TABLE (ok boolean, reason text, links integer) AS $$
DECLARE v_made uuid[]; v_ended uuid[]; v_from date; v_to date;
BEGIN
  IF NOT coalesce(guardian_links_signer(p_school), false) THEN RETURN QUERY SELECT false, 'not_permitted'::text, 0; RETURN; END IF;
  IF cardinality(coalesce(p_made, '{}')) + cardinality(coalesce(p_ended, '{}')) > 25 THEN RETURN QUERY SELECT false, 'too_many'::text, 0; RETURN; END IF;
  SELECT coalesce(array_agg(w.link_id) FILTER (WHERE w.what = 'made'), '{}'), coalesce(array_agg(w.link_id) FILTER (WHERE w.what = 'ended'), '{}'),
         min(sa_date(w.happened_at)), max(sa_date(w.happened_at))
    INTO v_made, v_ended, v_from, v_to
    FROM guardian_links_shown(p_school, '-infinity', sa_today()) w
   WHERE w.read_at IS NULL AND NOT w.yours AND NOT w.family AND w.link_id = ANY (coalesce(CASE w.what WHEN 'made' THEN p_made ELSE p_ended END, '{}'));
  IF cardinality(v_made) + cardinality(v_ended) = 0 THEN RETURN QUERY SELECT false, 'nothing_to_read'::text, 0; RETURN; END IF;
  INSERT INTO guardian_link_reading (school_id, from_on, to_on, made, ended, read_by) VALUES (p_school, v_from, v_to, v_made, v_ended, app_user_id());
  RETURN QUERY SELECT true, NULL::text, cardinality(v_made) + cardinality(v_ended);
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * The reader's own standing: how many wait to be read, by him where he may sign;
 * how many wait for somebody else, being his own or his family's; and is it
 * Friday? No row for anybody else.
 */
DROP FUNCTION IF EXISTS guardian_links_waiting(uuid);
CREATE FUNCTION guardian_links_waiting(p_school uuid)
RETURNS TABLE (may_sign boolean, unread boolean, friday boolean, principal boolean, waiting integer, elsewhere integer) AS $$
  SELECT s.may, n.mine > 0, extract(isodow FROM sa_today()) = 5, person_live_at(app_user_id(), p_school, ARRAY['principal']), n.mine, n.other
    FROM (SELECT coalesce(guardian_links_signer(p_school), false) AS may) s
    CROSS JOIN LATERAL (SELECT (count(*) FILTER (WHERE NOT (s.may AND (w.yours OR w.family))))::int AS mine, (count(*) FILTER (WHERE s.may AND (w.yours OR w.family)))::int AS other
                          FROM guardian_links_shown(p_school, '-infinity', sa_today()) w WHERE w.read_at IS NULL) n
   WHERE guardian_links_reader(p_school)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * The hourly sweep: a school with a link nobody has read in fourteen days tells
 * whoever should read it (principal_else_dso_else_owner(), db/215) and the owner,
 * and again each week while one is left. It says how many and since when, and
 * names no child and no parent. Answers how many notices it wrote.
 */
CREATE OR REPLACE FUNCTION guardian_links_unread_told() RETURNS integer AS $$
DECLARE c record; v_n int; v_old date; v_sent int; n integer := 0; v_title constant text := 'Parent links have waited two weeks to be read';
BEGIN
  IF NOT pg_try_advisory_xact_lock(216, 14) THEN RETURN 0; END IF;
  FOR c IN SELECT s.id, s.name FROM school s
            WHERE NOT EXISTS (SELECT 1 FROM notification x WHERE x.kind = 'system' AND x.subject_kind = 'system' AND x.subject_id = s.id
                                 AND x.title = v_title AND x.published_at > now() - interval '7 days') ORDER BY s.id LOOP
    SELECT count(*), min(sa_date(b.happened_at)) INTO v_n, v_old FROM guardian_links_between(c.id, '-infinity', sa_today() - 14) b
     WHERE NOT EXISTS (SELECT 1 FROM guardian_link_reading r WHERE r.school_id = c.id AND b.link_id = ANY (CASE b.what WHEN 'made' THEN r.made ELSE r.ended END));
    CONTINUE WHEN v_n = 0;
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id)
    SELECT DISTINCT c.id, NULL::text, 'school', 'system', 'medium', v_title,
           CASE v_n WHEN 1 THEN 'One parent link' ELSE v_n || ' parent links' END || ' at ' || c.name || ', made or ended fourteen days ago or more, '
             || CASE v_n WHEN 1 THEN 'has' ELSE 'have' END || ' not been read. The oldest is from ' || to_char(v_old, 'FMDD FMMonth YYYY')
             || '. The principal or the safeguarding officer reads them against the admissions register and signs. No one reads a link he made himself.',
           'news.read', false, 'system', c.id, h
      FROM unnest(principal_else_dso_else_owner(c.id, NULL, NULL) || principal_else_dso_else_owner(NULL, NULL, NULL)) h;
    GET DIAGNOSTICS v_sent = ROW_COUNT;
    n := n + v_sent;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 4 · A link a person ended is told ──────────────────────────────
CREATE OR REPLACE FUNCTION guardian_link_ending_told() RETURNS trigger AS $$
DECLARE v_child text; v_heads uuid[]; r uuid;
BEGIN
  IF app_user_id() IS NULL OR NEW.ended_by IS NULL OR NEW.ended_by = NEW.guardian_id
     OR EXISTS (SELECT 1 FROM notification n WHERE n.kind = 'system' AND n.subject_kind = 'system' AND n.subject_id = NEW.link_id
                   AND n.title = 'A parent or guardian''s link was ended') THEN
    RETURN NULL;
  END IF;
  -- A boy whose age is not known is told of as a boy under eighteen.
  SELECT p.full_name INTO v_child FROM player p WHERE p.id = NEW.player_id AND (p.born IS NULL OR majority_on(p.born) > sa_today());
  IF v_child IS NULL THEN RETURN NULL; END IF;
  v_heads := principal_else_dso_else_owner(NEW.school_id, NEW.ended_by, NEW.guardian_id);
  FOREACH r IN ARRAY v_heads LOOP
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
    VALUES (NEW.school_id, NULL, 'school', 'system', 'medium', 'A parent or guardian''s link was ended',
            coalesce((SELECT u.name FROM app_user u WHERE u.id = NEW.guardian_id), 'An account') || '''s link to ' || v_child
              || ' as a parent or guardian was ended on ' || to_char(sa_today(), 'FMDD FMMonth YYYY') || ', by ' || actor_words(NEW.ended_by)
              || '. If the school did not expect this, ask them about it today.',
            'news.read', false, 'system', NEW.link_id, r, NEW.player_id);
  END LOOP;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER guardian_link_ending_told AFTER INSERT OR UPDATE OF ended_by ON guardian_link_ending
  FOR EACH ROW WHEN (NEW.ended_by IS NOT NULL) EXECUTE FUNCTION guardian_link_ending_told();


-- A parent linked to a boy whose parents the office alone links: told by itself,
-- beside whatever db/210 says to the principal and counts for the day.
CREATE OR REPLACE FUNCTION guardian_link_marked_told() RETURNS trigger AS $$
DECLARE k guardian_link_mark%ROWTYPE; v_who uuid;
BEGIN
  IF app_user_id() IS NULL OR (TG_OP = 'UPDATE' AND OLD.verification_state = 'verified') OR NEW.valid_until <= sa_today() THEN RETURN NULL; END IF;
  SELECT m.* INTO k FROM guardian_link_mark m WHERE m.player_id = NEW.player_id AND m.ended_on IS NULL;
  SELECT a.person_id INTO v_who FROM role_assignment a WHERE a.id = NEW.assignment_id AND a.role = 'guardian' AND a.active;
  IF k.id IS NULL OR v_who IS NULL THEN RETURN NULL; END IF;
  PERFORM guardian_link_mark_told(NEW.player_id, k.set_by, v_who, NEW.id, 'Parents linked by the office only: a parent was linked',
    coalesce((SELECT u.name FROM app_user u WHERE u.id = v_who), 'An account') || ' was linked to ' || (SELECT p.full_name FROM player p WHERE p.id = NEW.player_id)
      || ' as a parent or guardian on ' || to_char(sa_today(), 'FMDD FMMonth YYYY') || ', by ' || actor_words(coalesce(NEW.verified_by, NEW.created_by))
      || '. His parents are linked by the office only. Check today, against the school''s own file, that this is somebody the school means to link.');
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER guardian_link_marked_told AFTER INSERT OR UPDATE OF verification_state ON assignment_subject
  FOR EACH ROW WHEN (NEW.verification_state = 'verified') EXECUTE FUNCTION guardian_link_marked_told();


-- ── 5 · Lift clubs: clearance is asked unless the principal says not ─
ALTER TABLE lift_policy ALTER COLUMN requires_clearance SET DEFAULT true;


-- ── 6 · Small edits to functions that exist ────────────────────────
-- Each found by its exact text and held by its hash before and after.
CREATE TEMP TABLE IF NOT EXISTS _db216_edits (n int, fn text, a text, b text) ON COMMIT DROP;
CREATE TEMP TABLE IF NOT EXISTS _db216_hash (fn text, was text, mine text) ON COMMIT DROP;
DELETE FROM _db216_edits; DELETE FROM _db216_hash;
INSERT INTO _db216_hash VALUES
  ('team_invite_confirm(uuid,uuid)',                 '7f1b694c41e98b82146bb881062e6c23', 'bd12be08f28b2064ea1739bd001d3901'),
  ('family_register_try(uuid,uuid,text,date,uuid)',  '6f63eda2e593aeb523d0502c4b09c060', 'd960a2d9dd1a4cfc36e243ec02136f5c'),
  ('family_register_line(uuid)',                     'db3fd4c06d140203f6ad375faafc8797', '53ada443420618b065ef567ed28d7f02'),
  ('family_register_rows(uuid,text)',                '4eeb76d07556912ace62d9ce4f1165f1', '5a3e2919fd9bdf63389c20eaf40058cc'),
  ('family_register_upload(uuid,jsonb,boolean,uuid[])', 'cc96635c30d95e045968efb1fe846159', 'c241609404bcdd32a0648210a2710abb'),
  ('lift_policy_sign(uuid,text,boolean,boolean,text)', 'a25344f07a43b8a70a1bcaec30c58b90', '0bb05efa3f1f556e3a5e3199bb0460f8'),
  ('guardian_link_establish(uuid,uuid,text)',        '7b0331bc2118ae085d25f4343b066914', '1a11923de87f1af2b12c4c2db52136b8'),
  ('guardian_link_verify(uuid,uuid,text,text)',      '7b26d44e2fa3f1a6ec32cc06cac9b3ea', 'f6a3485875d6ecf940f0bf072250e9d7'),
  ('decide_role_request(uuid,boolean,text,uuid,text)', 'b4a0c6ec707c24a96e10de9f799982d3', '5725ccde83dc2964770915e940ded903');
INSERT INTO _db216_edits VALUES
(1, 'team_invite_confirm(uuid,uuid)',
$e$     OR family_link_ended_on(p_player, r.person_id) IS NOT NULL
     OR family_link_live(p_player, r.person_id) THEN$e$,
$e$     OR (family_link_live(p_player, r.person_id) AND NOT guardian_link_office_finishes(p_player)) THEN$e$),
(2, 'team_invite_confirm(uuid,uuid)',
$e$  -- Only for a boy with no guardian yet (Kameel, 16 Dec 2026): any verified,
  -- live guardian link of his, on an active guardian role, sends the request
  -- to the office. A pending or ended link does not count.
  IF EXISTS (SELECT 1 FROM assignment_subject g
               JOIN role_assignment a ON a.id = g.assignment_id AND a.role = 'guardian' AND a.active
              WHERE g.player_id = p_player AND g.verification_state = 'verified'
                AND g.valid_from <= sa_today() AND (g.valid_until IS NULL OR g.valid_until > sa_today())) THEN
    RETURN QUERY SELECT false, 'has_guardian'::text, NULL::uuid; RETURN;
  END IF;$e$,
$e$  -- db/216: the office finishes this one, and the coach is not told why.
  IF guardian_link_office_finishes(p_player) THEN
    RETURN QUERY SELECT false, 'office_finishes'::text, NULL::uuid; RETURN;
  END IF;$e$),
(3, 'family_register_try(uuid,uuid,text,date,uuid)',
$e$  -- Q1: the school's own yes.
$e$,
$e$  -- db/216: his parents are linked by the office only.
  ELSIF p_kind = 'guardian' AND guardian_link_marked(v_player) THEN
    v_why := 'office_only';
  -- Q1: the school's own yes.
$e$),
(4, 'family_register_line(uuid)',
$e$              WHEN r.outcome_reason = 'has_account' THEN 'has_account'
$e$,
$e$              WHEN r.outcome_reason = 'has_account' THEN 'has_account'
              WHEN r.outcome_reason = 'office_only' AND guardian_link_mark_keeper(r.player_id) THEN 'office_only'
$e$),
(5, 'family_register_rows(uuid,text)',
$e$cb.name, r.outcome, r.outcome_reason,$e$,
$e$cb.name, r.outcome,
         CASE WHEN r.outcome_reason = 'office_only' AND NOT coalesce(guardian_link_mark_keeper(r.player_id), false) THEN 'refused' ELSE r.outcome_reason END,$e$),
(6, 'family_register_upload(uuid,jsonb,boolean,uuid[])',
$e$      IF v_ended IS NOT NULL THEN
        v_warn := 'link_ended';
        v_ack  := md5('family|' || p_school::text || '|' || v_player::text || '|' || v_ended::text)::uuid;$e$,
$e$      -- db/216: or his parents are linked by the office only.
      v_warn := CASE WHEN v_kind = 'guardian' AND guardian_link_marked(v_player) AND guardian_link_mark_keeper(v_player) THEN 'office_only'
                     WHEN v_ended IS NOT NULL THEN 'link_ended' END;
      IF v_warn IS NOT NULL THEN
        v_ack  := md5('family|' || p_school::text || '|' || v_player::text || '|' || coalesce(v_ended::text, '')
                      || CASE v_warn WHEN 'office_only' THEN '|office' ELSE '' END)::uuid;$e$),
(7, 'lift_policy_sign(uuid,text,boolean,boolean,text)',
$e$coalesce(p_requires_clearance, false)$e$,
$e$coalesce(p_requires_clearance, true)$e$),
(8, 'guardian_link_establish(uuid,uuid,text)',
$e$  v_team := player_team(p_player);
$e$,
$e$  -- db/216: an account at no school, with no role at this one, is not linked by hand.
  IF NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_guardian AND u.school_id IS NOT NULL)
     AND NOT person_live_at(p_guardian, v_school, NULL) THEN
    RETURN QUERY SELECT false, 'account_has_no_school', NULL::uuid; RETURN;
  END IF;

  v_team := player_team(p_player);
$e$),
(9, 'guardian_link_verify(uuid,uuid,text,text)',
$e$'self_verified'; RETURN; END IF;
$e$,
$e$'self_verified'; RETURN; END IF;
  -- db/216: two people for every parent. Whoever made the link does not check it.
  IF EXISTS (SELECT 1 FROM assignment_subject g JOIN role_assignment a ON a.id = g.assignment_id
              WHERE g.player_id = p_player AND a.person_id = p_guardian AND a.role = 'guardian'
                AND g.verification_state = 'pending' AND g.created_by = app_user_id()
                AND (g.valid_until IS NULL OR g.valid_until > sa_today())) THEN
    RETURN QUERY SELECT false, 'guardian_link_yours'; RETURN;
  END IF;
  -- db/216: nor does a parent of the same boy, now or before.
  IF guardian_link_mine_ever(p_player) THEN RETURN QUERY SELECT false, 'guardian_own_family'; RETURN; END IF;
$e$),
(10, 'decide_role_request(uuid,boolean,text,uuid,text)',
$e$  IF NOT p_grant THEN
$e$,
$e$  -- db/216: a parent's request is answered by nobody who is, or was, a parent of the
  -- boy: the one the decider names, the request does, or the list row it used does.
  IF r.role = 'guardian' AND (guardian_link_mine_ever(p_player) OR guardian_link_mine_ever(r.player_id)
      OR EXISTS (SELECT 1 FROM family_register f WHERE f.claimed_request = r.id AND f.kind = 'guardian'
                    AND f.outcome_reason IS DISTINCT FROM 'details_disagree' AND guardian_link_mine_ever(f.player_id))) THEN
    RETURN QUERY SELECT false, 'guardian_own_family', NULL::uuid; RETURN;
  END IF;
  IF NOT p_grant THEN
$e$);

DO $edits$
DECLARE h record; e record; v_src text; v_def text; v_cfg text; v_acl text; v_oid oid;
BEGIN
  FOR h IN SELECT * FROM _db216_hash LOOP
    v_oid := h.fn::regprocedure;
    SELECT p.prosrc, array_to_string(p.proconfig, ','), p.proacl::text INTO v_src, v_cfg, v_acl FROM pg_proc p WHERE p.oid = v_oid;
    CONTINUE WHEN md5(v_src) = h.mine;   -- a second paste
    IF md5(v_src) IS DISTINCT FROM h.was THEN
      RAISE EXCEPTION 'db/216: % is neither the version this file was written against nor this file''s (md5 %); factor the version now in place and move its hash', h.fn, md5(v_src);
    END IF;
    v_def := pg_get_functiondef(v_oid);
    FOR e IN SELECT * FROM _db216_edits x WHERE x.fn = h.fn ORDER BY x.n LOOP
      IF (length(v_def) - length(replace(v_def, e.a, ''))) / length(e.a) <> 1 THEN
        RAISE EXCEPTION 'db/216: % does not hold anchor % once', h.fn, e.n;
      END IF;
      v_def := replace(v_def, e.a, e.b);
    END LOOP;
    EXECUTE v_def;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid AND md5(p.prosrc) = h.mine AND p.prosecdef
                      AND array_to_string(p.proconfig, ',') IS NOT DISTINCT FROM v_cfg AND p.proacl::text IS NOT DISTINCT FROM v_acl) THEN
      RAISE EXCEPTION 'db/216: % is not this file''s body (md5 %), or lost its settings, rights or definer',
        h.fn, md5((SELECT prosrc FROM pg_proc WHERE oid = v_oid));
    END IF;
  END LOOP;
END $edits$;
DROP TABLE _db216_edits; DROP TABLE _db216_hash;


-- ── 7 · Who may call what, checked in the same paste ───────────────
DO $grants$
DECLARE
  f text; r text;
  v_app text[] := ARRAY['guardian_link_mark_set(uuid)', 'guardian_link_mark_end(uuid)', 'guardian_link_note(uuid)', 'guardian_link_request_note(uuid)',
                        'guardian_links_week(uuid,date)', 'guardian_links_unread(uuid)', 'guardian_links_read(uuid,uuid[],uuid[])', 'guardian_links_waiting(uuid)',
                        'guardian_links_unread_told()'];
  v_in  text[] := ARRAY['guardian_link_marked(uuid)', 'guardian_link_mine_ever(uuid)', 'guardian_link_mark_keeper(uuid)', 'guardian_link_family_ever(uuid,uuid)',
                        'guardian_link_mark_told(uuid,uuid,uuid,uuid,text,text)', 'guardian_link_marked_told()',
                        'guardian_link_office_finishes(uuid)', 'guardian_link_mark_log(uuid,text)', 'address_part(text)', 'guardian_links_reader(uuid)',
                        'guardian_links_signer(uuid)', 'guardian_links_between(uuid,date,date)', 'guardian_links_shown(uuid,date,date)', 'guardian_link_ending_told()'];
BEGIN
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
    CONTINUE WHEN r <> 'public' AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('REVOKE ALL ON guardian_link_mark, guardian_link_reading FROM %s', r);
    FOREACH f IN ARRAY v_app || v_in LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f, r); END LOOP;
  END LOOP;
  FOREACH f IN ARRAY v_app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
  FOREACH f IN ARRAY v_app || v_in LOOP
    IF NOT (SELECT prosecdef AND array_to_string(proconfig, ',') = 'search_path=pg_catalog, public, pg_temp'
              FROM pg_proc WHERE oid = f::regprocedure) THEN
      RAISE EXCEPTION 'db/216: % is not a definer with its search_path pinned', f;
    END IF;
    IF has_function_privilege('scrbrd_app', f, 'EXECUTE') <> (f = ANY (v_app)) THEN
      RAISE EXCEPTION 'db/216: % is not callable by exactly who it should be', f;
    END IF;
  END LOOP;
  IF has_table_privilege('scrbrd_app', 'guardian_link_mark', 'SELECT') OR has_table_privilege('scrbrd_app', 'guardian_link_reading', 'SELECT') THEN
    RAISE EXCEPTION 'db/216: the application can read a table that is read through functions only';
  END IF;
END $grants$;

RESET lock_timeout;
