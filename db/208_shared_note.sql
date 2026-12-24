-- ══════════════════════════════════════════════════════════════════
--  208 · A coach shares one note with a boy and his parents
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. One table, its policies, one trigger on development_note, one
-- RESTRICTIVE policy on notification and ten functions. No role gains a
-- capability, and no policy on development_note changes.
--
-- Kameel, 24 Dec 2026: "The coach's notes remain the coach's notes. Parents and
-- kids do not see those notes unless the coach marks that this is a note that
-- should be seen by the parent and the kid. Otherwise, all other notes will be
-- confidential and just be used for algorithmic purposes." The design, and his
-- five answers, are docs/design/SHARED_NOTE_AND_TERMS.md.
--
-- WHAT A SHARE IS
--   Its own row, holding the words, the subject and the date AS SHARED. An edit
--   to the note afterwards changes nothing the family reads. One live share per
--   note; sharing again replaces it, and both rows are kept. The application
--   writes none of it: note_share() and note_share_take_back() are the doors.
--   Withdrawing the note, by any door, takes its share back in the same
--   transaction (a trigger).
--
-- WHO READS WHAT
--   Staff read the row under player.note.read, with every cut a note has
--   (support, platform-wide, the pad, a boy who has left).
--   The family reads no row at all. shared_notes() gives the boy, and a parent
--   whose link reads him, seven named columns: never the adjustment, the note's
--   id, the reason, or who took it back. A share taken back is a line with two
--   dates and no words (Q3). A boy under 18 reads nothing until a parent can
--   (Q2). With his school's Skills module off, nobody in the family does.
--
-- THE WORDS ARE CHECKED ONCE (Q1), on the copy being shared: db/104's words and
-- db/122's boys' names, his own aside. The answer is allow or refuse. Nothing
-- is stored, and no rating and no unshared note is touched by it.
--
-- WHAT IS NOT HERE. Deleting: a share goes with its note (ON DELETE CASCADE),
-- so ACCOUNT_LIFECYCLE §6.2's row for notes covers both. The register of data
-- events (INCIDENTS A1) isn't built, so a share taken back because it named
-- another child, or was not for a family, tells the principal, who is the
-- school's information officer, with a notice that carries none of its words.
--
-- TO PASTE: after db/207, as the schema owner, as one run. Safe to paste twice.
-- SCHEMA FIRST: services/api/expected-migrations.json lists 208. Its proof is
-- db/99 §189.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regprocedure('reads_only_as_parent(text,uuid,text,uuid)') IS NULL OR to_regprocedure('is_family_of(uuid)') IS NULL
     OR to_regprocedure('coaching_point_never(text)') IS NULL OR to_regprocedure('note_withdraw(uuid)') IS NULL
     OR to_regprocedure('lift_is_minor(uuid)') IS NULL OR to_regprocedure('player_departed_reader_kept(uuid,uuid)') IS NULL
     OR to_regprocedure('feature_enabled(text,uuid,uuid)') IS NULL OR to_regprocedure('sa_date(timestamptz)') IS NULL THEN
    RAISE EXCEPTION 'db/208 needs db/207, db/187, db/180, db/175 and db/104: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'development_note'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/208: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;


-- ── 1 · The share ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS development_note_share (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  note_id           uuid NOT NULL REFERENCES development_note(id) ON DELETE CASCADE,
  -- Denormalised, as development_note's are: the row states its own tenant.
  player_id         uuid NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  school_id         uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  body              text NOT NULL CHECK (length(btrim(body)) > 0),
  about_discipline  text CHECK (about_discipline IN ('batting', 'bowling', 'fielding', 'keeping')),
  observed_on       date NOT NULL,
  shared_by         uuid NOT NULL REFERENCES app_user(id),
  shared_at         timestamptz NOT NULL DEFAULT now(),
  taken_back_at     timestamptz,
  taken_back_by     uuid REFERENCES app_user(id),
  -- The first four are a coach's choice; 'replaced' and 'note_withdrawn' are written here.
  taken_back_reason text CHECK (taken_back_reason IN ('wrong_words', 'names_another_child', 'not_for_family', 'other',
                                                      'replaced', 'note_withdrawn')),
  CONSTRAINT development_note_share_taken_back_whole
    CHECK ((taken_back_at IS NULL) = (taken_back_by IS NULL) AND (taken_back_at IS NULL) = (taken_back_reason IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS development_note_share_live ON development_note_share (note_id) WHERE taken_back_at IS NULL;
CREATE INDEX IF NOT EXISTS development_note_share_player ON development_note_share (player_id, shared_at DESC);

ALTER TABLE development_note_share ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS development_note_share_read ON development_note_share;
CREATE POLICY development_note_share_read ON development_note_share FOR SELECT
  USING (app_can('player.note.read', development_note_share.school_id, player_team(development_note_share.player_id),
                 development_note_share.player_id, '00000000-0000-0000-0000-000000000000'::uuid));
DROP POLICY IF EXISTS development_note_share_not_support ON development_note_share;
CREATE POLICY development_note_share_not_support ON development_note_share AS RESTRICTIVE FOR ALL
  USING ((SELECT app_support_access_id()) IS NULL OR app_support_access_id(development_note_share.school_id) IS NULL)
  WITH CHECK ((SELECT app_support_access_id()) IS NULL OR app_support_access_id(development_note_share.school_id) IS NULL);
DROP POLICY IF EXISTS development_note_share_not_platform ON development_note_share;
CREATE POLICY development_note_share_not_platform ON development_note_share AS RESTRICTIVE FOR ALL
  USING (NOT (SELECT app_is_platform_wide())) WITH CHECK (NOT (SELECT app_is_platform_wide()));
DROP POLICY IF EXISTS pad_scope_select ON development_note_share;
CREATE POLICY pad_scope_select ON development_note_share AS RESTRICTIVE FOR SELECT USING (NOT app_pad_scoped());
DROP POLICY IF EXISTS development_note_share_departed_cut ON development_note_share;
CREATE POLICY development_note_share_departed_cut ON development_note_share AS RESTRICTIVE FOR SELECT
  USING (NOT player_departure_open(development_note_share.player_id, development_note_share.school_id)
         OR player_departed_reader_kept(development_note_share.player_id, development_note_share.school_id));

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON development_note_share FROM scrbrd_app;
GRANT SELECT ON development_note_share TO scrbrd_app;


-- ── 2 · Who may, and what the words may not say ────────────────────
-- Does this person, by a staff role held today, write notes for that side?
-- Asked about the author, who may not be the one asking. Internal.
CREATE OR REPLACE FUNCTION note_writer_holds(p_person uuid, p_school uuid, p_team text) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM role_assignment a
      JOIN role_capability c ON c.role = a.role AND c.capability = 'player.note.write'
      JOIN app_user u ON u.id = a.person_id AND u.active
     WHERE a.person_id = p_person AND a.active
       AND (a.school_id   IS NULL OR a.school_id = p_school)
       AND (a.team_code   IS NULL OR p_team = '*' OR a.team_code = p_team)
       AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
       AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
       AND (a.expires_at  IS NULL OR a.expires_at  >  now())
       AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM assignment_subject g WHERE g.assignment_id = a.id))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Q2: is there a parent whose link reads him today? is_family_of()'s link rule,
-- asked about anybody. Internal.
CREATE OR REPLACE FUNCTION note_share_parent_reads(p_player uuid, p_school uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM role_assignment a
      JOIN assignment_subject g ON g.assignment_id = a.id
      JOIN app_user u ON u.id = a.person_id AND u.active
     WHERE a.role = 'guardian' AND a.active
       AND (a.school_id   IS NULL OR a.school_id = p_school)
       AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
       AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
       AND (a.expires_at  IS NULL OR a.expires_at  >  now())
       AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
       AND g.player_id = p_player AND g.relationship IS DISTINCT FROM 'self' AND g.verification_state = 'verified'
       AND (g.consent_state = 'granted' OR (g.consent_state = 'withdrawn' AND g.consent_at IS NOT NULL))
       AND g.valid_from <= sa_today()
       AND (g.valid_until IS NULL OR g.valid_until > sa_today()))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- May the caller, as the boy or his parent, read what is shared about him?
-- Internal: the two readers below ask it.
CREATE OR REPLACE FUNCTION note_share_family_reads(p_player uuid, p_school uuid) RETURNS boolean AS $$
  SELECT is_family_of(p_player)
     AND app_can('player.development.read', p_school, player_team(p_player), p_player, '00000000-0000-0000-0000-000000000000'::uuid)
     AND app_support_access_id(p_school) IS NULL AND NOT app_is_platform_wide()
     AND feature_enabled('skills', p_school, app_user_id())
     AND (NOT lift_is_minor(p_player) OR note_share_parent_reads(p_player, p_school))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The first word that names another boy, as the coach wrote it, or NULL. The
-- names and the matching are news_public_hits()'s (db/122): his school's boys
-- and those of the schools it plays. A word of his own name is his. Internal.
CREATE OR REPLACE FUNCTION note_share_other_name(p_player uuid, p_school uuid, p_body text) RETURNS text AS $$
  WITH schools AS (
    SELECT p_school AS school_id
    UNION
    SELECT CASE WHEN m.school_id = p_school THEN m.away_school_id ELSE m.school_id END
      FROM match m
     WHERE (m.school_id = p_school OR m.away_school_id = p_school) AND m.away_school_id IS NOT NULL
       AND m.starts_at BETWEEN now() - interval '12 months' AND now() + interval '3 months'
  ), names AS (
    SELECT DISTINCT p.id = p_player AS his, lower(c.name) AS name
      FROM player p JOIN schools sc ON sc.school_id = p.school_id
      CROSS JOIN LATERAL (
        SELECT btrim(x) AS name FROM unnest(ARRAY[p.full_name, p.known_as, p.surname]) AS x WHERE length(btrim(coalesce(x, ''))) >= 2
        UNION
        SELECT t FROM regexp_split_to_table(btrim(coalesce(p.full_name, '')), '[^[:alpha:]]+') AS t
         WHERE length(t) >= 2
           AND lower(t) NOT IN ('van', 'von', 'der', 'den', 'des', 'del', 'dos', 'das', 'ten', 'ter', 'de', 'du', 'le', 'la', 'da', 'di')) AS c
  ), hits AS (
    SELECT regexp_match(p_body, '(?:^|[^[:alnum:]])('
             || regexp_replace(regexp_replace(n.name, '([.^$*+?()\[\]{}|\\])', '\\\1', 'g'), '\s+', '\\s+', 'g')
             || ')(?:$|[^[:alnum:]])', 'i') AS m
      FROM names n WHERE NOT n.his AND NOT EXISTS (SELECT 1 FROM names o WHERE o.his AND o.name = n.name)
  )
  SELECT h.m[1] FROM hits h WHERE h.m IS NOT NULL ORDER BY strpos(p_body, h.m[1]), h.m[1] LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 3 · Sharing, and taking it back ────────────────────────────────
/**
 * Share a note, as its author. `p_shown` is the words the share step showed
 * him: a note edited since is refused, so what is shared is what he read.
 *
 * Refuses: no_such_note (none, a colleague's, a coaching point, withdrawn, a
 * side he no longer coaches, a boy who has left; not told apart), module_off,
 * words_changed, forbidden_word, names_another_boy (with the word, and never
 * whose name it is), already_shared (the same words are shared now).
 */
CREATE OR REPLACE FUNCTION note_share(p_note uuid, p_shown text)
RETURNS TABLE (ok boolean, reason text, id uuid, word text) AS $$
#variable_conflict use_column
DECLARE
  v_me   uuid := app_user_id();
  n      development_note%ROWTYPE;
  v_team text;
  v_word text;
  v_id   uuid;
BEGIN
  SELECT * INTO n FROM development_note WHERE development_note.id = p_note FOR UPDATE;
  IF n.id IS NOT NULL THEN v_team := player_team(n.player_id); END IF;
  IF v_me IS NULL OR n.id IS NULL OR n.author_id IS DISTINCT FROM v_me
     OR n.withdrawn_at IS NOT NULL OR n.evidence_read IS NOT NULL
     OR app_pad_scoped() OR app_support_access_id(n.school_id) IS NOT NULL OR app_is_platform_wide()
     OR player_departure_open(n.player_id, n.school_id)
     OR NOT app_can('player.note.write', n.school_id, v_team, n.player_id, '00000000-0000-0000-0000-000000000000'::uuid) THEN
    RETURN QUERY SELECT false, 'no_such_note'::text, NULL::uuid, NULL::text; RETURN;
  END IF;
  IF NOT feature_enabled('skills', n.school_id, v_me) THEN
    RETURN QUERY SELECT false, 'module_off'::text, NULL::uuid, NULL::text; RETURN;
  END IF;
  IF p_shown IS DISTINCT FROM n.body THEN
    RETURN QUERY SELECT false, 'words_changed'::text, NULL::uuid, NULL::text; RETURN;
  END IF;
  IF coaching_point_never(n.body) THEN
    RETURN QUERY SELECT false, 'forbidden_word'::text, NULL::uuid, NULL::text; RETURN;
  END IF;
  v_word := note_share_other_name(n.player_id, n.school_id, n.body);
  IF v_word IS NOT NULL THEN
    RETURN QUERY SELECT false, 'names_another_boy'::text, NULL::uuid, v_word; RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM development_note_share s WHERE s.note_id = n.id AND s.taken_back_at IS NULL
                AND (s.body, s.about_discipline, s.observed_on) IS NOT DISTINCT FROM (n.body, n.about_discipline, n.observed_on)) THEN
    RETURN QUERY SELECT false, 'already_shared'::text, NULL::uuid, NULL::text; RETURN;
  END IF;

  UPDATE development_note_share SET taken_back_at = now(), taken_back_by = v_me, taken_back_reason = 'replaced'
   WHERE note_id = n.id AND taken_back_at IS NULL;
  INSERT INTO development_note_share (note_id, player_id, school_id, body, about_discipline, observed_on, shared_by)
  VALUES (n.id, n.player_id, n.school_id, n.body, n.about_discipline, n.observed_on, v_me)
  RETURNING development_note_share.id INTO v_id;

  -- One row, no words of the note, no name. Who reads it is asked each time
  -- (notification_shared_note below), so Q2 holds it with the share.
  INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability,
                            subject_kind, subject_id, subject_person_id)
  VALUES (n.school_id, v_team, CASE WHEN v_team IS NULL THEN 'school' ELSE 'team' END, 'system', 'medium',
          'A coach has shared a note', 'It is with the skill scores.', 'player.development.read', 'skills', v_id, n.player_id);

  PERFORM log_restricted_read('note.share', ARRAY[n.player_id], ARRAY['shared'], n.school_id);
  RETURN QUERY SELECT true, NULL::text, v_id, NULL::text;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Is a live share the caller's to take back? The author's; once he no longer
 * writes notes for the boy's side, any coach's who does.
 */
CREATE OR REPLACE FUNCTION note_share_may_take_back(p_share uuid) RETURNS boolean AS $$
  SELECT coalesce((
    SELECT app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND app_support_access_id(s.school_id) IS NULL AND NOT app_is_platform_wide()
       AND app_can('player.note.write', s.school_id, player_team(s.player_id), s.player_id, '00000000-0000-0000-0000-000000000000'::uuid)
       AND (s.shared_by = app_user_id() OR NOT note_writer_holds(s.shared_by, s.school_id, player_team(s.player_id)))
      FROM development_note_share s WHERE s.id = p_share), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/**
 * Take a share back, with a reason staff alone read, where it is the caller's
 * to take back (above).
 * Refuses: reason_required, no_such_share (none, or not his to take back),
 * already_taken_back.
 */
CREATE OR REPLACE FUNCTION note_share_take_back(p_share uuid, p_reason text)
RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE
  v_me   uuid := app_user_id();
  s      development_note_share%ROWTYPE;
BEGIN
  IF p_reason IS NULL OR p_reason NOT IN ('wrong_words', 'names_another_child', 'not_for_family', 'other') THEN
    RETURN QUERY SELECT false, 'reason_required'::text; RETURN;
  END IF;
  SELECT * INTO s FROM development_note_share WHERE development_note_share.id = p_share FOR UPDATE;
  IF NOT note_share_may_take_back(p_share) THEN
    RETURN QUERY SELECT false, 'no_such_share'::text; RETURN;
  END IF;
  IF s.taken_back_at IS NOT NULL THEN
    RETURN QUERY SELECT false, 'already_taken_back'::text; RETURN;
  END IF;
  UPDATE development_note_share SET taken_back_at = now(), taken_back_by = v_me, taken_back_reason = p_reason
   WHERE development_note_share.id = s.id;

  -- It cannot be unread. The principal, as the information officer, is told.
  IF p_reason IN ('names_another_child', 'not_for_family') THEN
    INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, required_capability,
                              subject_kind, subject_person_id, recipient_id)
    SELECT DISTINCT s.school_id, 'school', 'system', 'medium', 'A shared note was taken back',
           CASE p_reason WHEN 'names_another_child' THEN 'The coach says it named another child.'
                         ELSE 'The coach says it was not for a family.' END
             || ' His family may have read it. Decide whether it is a breach of a child''s data.',
           'player.note.read', 'skills', s.player_id, a.person_id
      FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
     WHERE a.role = 'principal' AND a.active AND a.school_id = s.school_id
       AND (a.valid_from IS NULL OR a.valid_from <= sa_today()) AND (a.valid_until IS NULL OR a.valid_until > sa_today())
       AND (a.expires_at IS NULL OR a.expires_at > now());
  END IF;
  PERFORM log_restricted_read('note.share', ARRAY[s.player_id], ARRAY['taken_back'], s.school_id);
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- A withdrawn note has no share, whichever door withdrew it.
CREATE OR REPLACE FUNCTION note_share_follows_note() RETURNS trigger AS $$
BEGIN
  UPDATE development_note_share SET taken_back_at = now(), taken_back_by = NEW.withdrawn_by, taken_back_reason = 'note_withdrawn'
   WHERE note_id = NEW.id AND taken_back_at IS NULL;
  IF FOUND THEN PERFORM log_restricted_read('note.share', ARRAY[NEW.player_id], ARRAY['taken_back'], NEW.school_id); END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
DROP TRIGGER IF EXISTS development_note_takes_its_share ON development_note;
CREATE TRIGGER development_note_takes_its_share AFTER UPDATE ON development_note
  FOR EACH ROW WHEN (OLD.withdrawn_at IS NULL AND NEW.withdrawn_at IS NOT NULL) EXECUTE FUNCTION note_share_follows_note();


-- ── 4 · What the family reads ──────────────────────────────────────
/**
 * The notes shared about one boy, to him and to a parent whose link reads him.
 * A live share has its words, subject, date and coach; coach is NULL once he no
 * longer writes notes at that school ("a former coach"). One taken back has two
 * dates and nothing else. One replaced is not listed: its replacement is.
 */
CREATE OR REPLACE FUNCTION shared_notes(p_player uuid)
RETURNS TABLE (player_id uuid, body text, about_discipline text, observed_on date, coach text, shared_on date, taken_back_on date) AS $$
  SELECT s.player_id,
         CASE WHEN s.taken_back_at IS NULL THEN s.body END,
         CASE WHEN s.taken_back_at IS NULL THEN s.about_discipline END,
         CASE WHEN s.taken_back_at IS NULL THEN s.observed_on END,
         CASE WHEN s.taken_back_at IS NULL AND note_writer_holds(s.shared_by, s.school_id, '*')
              THEN (SELECT u.name FROM app_user u WHERE u.id = s.shared_by) END,
         sa_date(s.shared_at), sa_date(s.taken_back_at)
    FROM development_note_share s
   WHERE s.player_id = p_player AND s.taken_back_reason IS DISTINCT FROM 'replaced'
     AND note_share_family_reads(s.player_id, s.school_id)
   ORDER BY s.shared_at DESC, s.taken_back_at DESC NULLS FIRST, s.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The share's notice: read by whoever in his family reads the share, and gone
-- with it unless he had opened it. Every other notice is untouched.
CREATE OR REPLACE FUNCTION note_share_notice_reach(p_notice uuid, p_share uuid) RETURNS boolean AS $$
  SELECT coalesce((SELECT note_share_family_reads(s.player_id, s.school_id)
                          AND (s.taken_back_at IS NULL
                               OR EXISTS (SELECT 1 FROM notification_read r WHERE r.notification_id = p_notice AND r.person_id = app_user_id()))
                     FROM development_note_share s WHERE s.id = p_share), true)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
DROP POLICY IF EXISTS notification_shared_note ON notification;
CREATE POLICY notification_shared_note ON notification AS RESTRICTIVE FOR SELECT
  USING (subject_kind IS DISTINCT FROM 'skills' OR subject_id IS NULL OR note_share_notice_reach(id, subject_id));


-- ── 5 · Who may call them ──────────────────────────────────────────
DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON development_note_share FROM %I', r); END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['note_writer_holds(uuid,uuid,text)', 'note_share_parent_reads(uuid,uuid)', 'note_share_family_reads(uuid,uuid)',
                           'note_share_other_name(uuid,uuid,text)', 'note_share_follows_note()', 'note_share(uuid,text)',
                           'note_share_take_back(uuid,text)', 'note_share_may_take_back(uuid)', 'shared_notes(uuid)', 'note_share_notice_reach(uuid,uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
  END LOOP;
  GRANT EXECUTE ON FUNCTION note_share(uuid, text), note_share_take_back(uuid, text), shared_notes(uuid),
                            note_share_may_take_back(uuid), note_share_notice_reach(uuid, uuid) TO scrbrd_app;
END $grants$;


-- ── 6 · What this file promised, checked in the same paste ─────────
DO $check$
DECLARE got text;
BEGIN
  SELECT string_agg(p.privilege, ',') INTO got FROM unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) AS p(privilege)
   WHERE has_table_privilege('scrbrd_app', 'development_note_share', p.privilege);
  IF got IS NOT NULL THEN RAISE EXCEPTION 'db/208: the application may % a share past its doors', got; END IF;
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY 1) INTO got FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND (p.proname ~ '^note_(share|writer)' OR p.proname = 'shared_notes')
     AND (NOT p.prosecdef OR array_to_string(p.proconfig, ',') <> 'search_path=pg_catalog, public, pg_temp'
          OR has_function_privilege('scrbrd_app', p.oid, 'EXECUTE')
             <> (p.proname IN ('note_share', 'note_share_take_back', 'note_share_may_take_back', 'shared_notes', 'note_share_notice_reach'))
          OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) x WHERE x.grantee = 0));
  IF got IS NOT NULL THEN RAISE EXCEPTION 'db/208: not a pinned definer with the caller it should have: %', got; END IF;
  SELECT string_agg(role, ', ') INTO got FROM role_capability
   WHERE capability = 'player.note.read' AND role NOT IN ('superadmin', 'principal', 'directorofsport', 'coach', 'assistantcoach');
  IF got IS NOT NULL THEN RAISE EXCEPTION 'db/208: % reads the coaches'' notes', got; END IF;
END $check$;

RESET lock_timeout;
