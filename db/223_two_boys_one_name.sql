-- ══════════════════════════════════════════════════════════════════
--  223 · Two boys of one name
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Functions, one trigger and one index: no table, column, policy,
-- role or capability changes, and no row is written.
--
-- WHY. Kameel, 24 Dec 2026: "Two boys with the same name should never have one
-- joint record. They should each have their own individual record, and that would
-- be governed by the identity number." The identity numbers are a later piece;
-- until they are here a boy is his name AND his date of birth, and nothing in
-- this file reads or keeps a number.
--
-- WHAT THIS ADDS
--   + player_name_key(name)         a name as it is compared. The app's to call.
--   + player_name_mark(player)      what tells him from a boy of his name at his
--                                   school: his side; on the same side his squad
--                                   number, else his age group, else which of them
--                                   he is. NULL when nobody shares his name.
--                                   Never a date of birth. The owner's to call.
--   + player_name_apart(player)     his name, with that mark. The owner's to call.
--   + player_name_marks(players[])  the marks, for the boys this caller may read.
--   + player_namesakes(…)           the office's question before a boy is added or
--                                   renamed: who here has that name already, and
--                                   is one of them the same boy.
--   + player_named_in(his, other, text)  is another boy named in these words, his
--                                   own name aside. The owner's to call.
--   + player_twin_words(player, text)    words that name a boy of his own name, by
--                                   that boy's mark. The owner's to call.
--   + player_same_boy_twice         a trigger: one name and one date of birth at
--                                   one school is one boy, and is not entered twice.
--   + player_name_at_school         an index for the above.
--   ~ nineteen writers of notices   each names the boy by player_name_apart(), so a
--                                   notice says which of the two it means. Nothing
--                                   else in them moves: each is taken from the
--                                   version in place, pinned by md5.
--   ~ eleven more, the same way     the family list's words for a child (and so the
--                                   coach's link notice), which said an initial
--                                   alone, for no roster row keeps a surname; a concern and a share of
--                                   one, and Player of the Match, marked only for a reader
--                                   of his row; a parent's own alerts, only where
--                                   two of her own share a name; and a coach's note, which
--                                   may use the boy's own name where a team-mate
--                                   has it too, and still may not name that team-mate.
--
-- A SCHOOL WITH NO TWO BOYS OF ONE NAME READS EXACTLY AS IT DID.

SET lock_timeout = '5s';

-- A name as it is compared: case, spaces and how an accent is typed aside. The
-- app's to call, because the index asks it on every row the app writes
-- (db/203's person_name_fold() is the owner's alone).
CREATE OR REPLACE FUNCTION player_name_key(p_name text) RETURNS text AS $$
  SELECT lower(btrim(regexp_replace(normalize(p_name, NFC), '\s+', ' ', 'g')))
$$ LANGUAGE sql IMMUTABLE PARALLEL SAFE;

CREATE INDEX IF NOT EXISTS player_name_at_school ON player (school_id, player_name_key(full_name));

CREATE OR REPLACE FUNCTION player_name_mark(p_player uuid) RETURNS text AS $$
  WITH me AS (
    SELECT p.id, p.school_id, p.team_code, p.squad_no, birth_age_group(p.born) AS age, p.created_at,
           player_name_key(p.full_name) AS name
      FROM player p WHERE p.id = p_player),
  others AS (
    SELECT o.id, o.team_code, o.squad_no, birth_age_group(o.born) AS age, o.created_at
      FROM me JOIN player o ON o.school_id = me.school_id AND player_name_key(o.full_name) = me.name AND o.id <> me.id),
  beside AS (SELECT o.* FROM others o, me WHERE o.team_code IS NOT DISTINCT FROM me.team_code)
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM others) THEN NULL
    -- What separates the two comes first, where the eye lands.
    ELSE CASE
      WHEN NOT EXISTS (SELECT 1 FROM beside) THEN ''
      WHEN me.squad_no IS NOT NULL AND NOT EXISTS (SELECT 1 FROM beside b WHERE b.squad_no = me.squad_no) THEN 'no. ' || me.squad_no || ', '
      WHEN me.age IS NOT NULL AND NOT EXISTS (SELECT 1 FROM beside b WHERE b.age IS NULL OR b.age = me.age) THEN me.age || ', '
      ELSE (1 + (SELECT count(*) FROM beside b WHERE (b.created_at, b.id) < (me.created_at, me.id)))
                || ' of ' || (1 + (SELECT count(*) FROM beside)) || ', ' END || coalesce(me.team_code, 'no side') END
    FROM me
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION player_name_apart(p_player uuid) RETURNS text AS $$
  SELECT p.full_name || coalesce(' (' || player_name_mark(p.id) || ')', '') FROM player p WHERE p.id = p_player
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

-- The reader's: a mark only for a boy whose row he may read, asked as
-- player_read (db/09) asks it, so an id alone earns nothing.
CREATE OR REPLACE FUNCTION player_name_marks(p_players uuid[]) RETURNS TABLE (player_id uuid, mark text) AS $$
  SELECT x.id, x.mark FROM (
    SELECT p.id, player_name_mark(p.id) AS mark
      FROM player p
     WHERE p.id = ANY (p_players)
       AND (app_can('player.profile.read', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid)
         OR app_can('player.roster.read', p.school_id, '*', '00000000-0000-0000-0000-000000000000'::uuid,
                    '00000000-0000-0000-0000-000000000000'::uuid))) x
   WHERE x.mark IS NOT NULL
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

-- Is another boy named in these words? His own name is not another's: where the
-- other has the same name, or one that sits inside his, his own is set aside
-- first. A name with a space in it, never a lone word.
CREATE OR REPLACE FUNCTION player_named_in(p_his text, p_other text, p_text text) RETURNS boolean AS $$
  SELECT length(k.other) >= 3 AND k.other ~ '\s'
         AND position(k.other IN CASE WHEN position(k.other IN k.his) > 0 THEN replace(k.said, k.his, '·') ELSE k.said END) > 0
    FROM (SELECT player_name_key(p_his) AS his, player_name_key(p_other) AS other, player_name_key(p_text) AS said) k
$$ LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp;

-- The words that name a boy of his own name, told by that boy's mark: "A Botha
-- (2XI)", "A Botha, no. 9". What is handed back is what the writer wrote.
CREATE OR REPLACE FUNCTION player_twin_words(p_player uuid, p_text text) RETURNS text AS $$
  WITH alike AS (
    SELECT o.id = me.id AS his, player_name_key(o.full_name) AS name, lower(player_name_mark(o.id)) AS mark
      FROM player me JOIN player o ON o.school_id = me.school_id AND player_name_key(o.full_name) = player_name_key(me.full_name)
     WHERE me.id = p_player),
  told AS (
    SELECT a.his, a.name, w.word FROM alike a
      CROSS JOIN LATERAL (VALUES (a.mark), (split_part(a.mark, ',', 1)), (btrim(substr(a.mark, strpos(a.mark, ',') + 1)))) w(word))
  SELECT h.m[1]
    FROM (SELECT regexp_match(normalize(p_text, NFC), '(?:^|[^[:alnum:]])('
                   || regexp_replace(t.name || ' ' || t.word, '[^[:alnum:]]+', '[^[:alnum:]]+', 'g') || ')(?:$|[^[:alnum:]])', 'i') AS m
            FROM told t WHERE NOT t.his AND NOT EXISTS (SELECT 1 FROM told o WHERE o.his AND o.word = t.word)) h
   WHERE h.m IS NOT NULL ORDER BY length(h.m[1]) DESC, h.m[1] LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

-- Who at the school has this name already. Asked by whoever may keep a boy's
-- record there (player.profile.manage), and nobody else: an empty answer.
-- born_year and same_birth only to one who may read his date (player_masked's
-- own answer); no_birth says a date is missing, never what one is.
CREATE OR REPLACE FUNCTION player_namesakes(p_school uuid, p_name text, p_born date, p_except uuid DEFAULT NULL)
RETURNS TABLE (player_id uuid, team_code text, squad_no integer, born_year integer, same_birth boolean, no_birth boolean, has_left boolean, his_no_birth boolean) AS $$
  SELECT p.id, p.team_code, p.squad_no::integer, extract(year FROM m.born)::integer,
         CASE WHEN m.born IS NOT NULL THEN m.born = him.born END, p.born IS NULL,
         EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p.id) AND p.team_code IS NULL,
         him.born IS NULL
    FROM player p LEFT JOIN player_masked m ON m.id = p.id
    -- On a rename the date is the boy's own, read here and never handed out.
    CROSS JOIN (SELECT coalesce(p_born, (SELECT x.born FROM player x WHERE x.id = p_except AND x.school_id = p_school)) AS born) him
   WHERE p.school_id = p_school AND player_name_key(p.full_name) = player_name_key(p_name)
     AND p.id IS DISTINCT FROM p_except
     AND app_can('player.profile.manage', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid)
   ORDER BY p.team_code NULLS LAST, p.squad_no NULLS LAST, p.id
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

-- One name and one date of birth at one school is one boy. On a new row and on
-- a rename; never on a corrected date, which must be free to become the truth
-- where a boy was entered twice before this file.
CREATE OR REPLACE FUNCTION player_same_boy_twice() RETURNS trigger AS $$
BEGIN
  IF NEW.born IS NULL OR (TG_OP = 'UPDATE' AND player_name_key(NEW.full_name) = player_name_key(OLD.full_name)) THEN
    RETURN NEW;
  END IF;
  -- Two people adding him at once: the second waits, then sees the first.
  PERFORM pg_advisory_xact_lock(hashtextextended('player-name|' || NEW.school_id::text || '|' || player_name_key(NEW.full_name), 0));
  IF EXISTS (SELECT 1 FROM player o WHERE o.school_id = NEW.school_id AND o.id <> NEW.id
                AND player_name_key(o.full_name) = player_name_key(NEW.full_name) AND o.born = NEW.born) THEN
    RAISE EXCEPTION 'same_name_same_birth' USING ERRCODE = 'check_violation',
      SCHEMA = 'public', TABLE = 'player', CONSTRAINT = 'player_same_boy_twice';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS player_same_boy_twice ON player;
CREATE TRIGGER player_same_boy_twice BEFORE INSERT OR UPDATE OF full_name ON player
  FOR EACH ROW EXECUTE FUNCTION player_same_boy_twice();

DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['player_name_key(text)', 'player_name_mark(uuid)', 'player_name_apart(uuid)', 'player_name_marks(uuid[])',
                           'player_namesakes(uuid,text,date,uuid)', 'player_same_boy_twice()',
                           'player_named_in(text,text,text)', 'player_twin_words(uuid,text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'scrbrd_app'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
  END LOOP;
  GRANT EXECUTE ON FUNCTION player_name_key(text) TO scrbrd_app;
  GRANT EXECUTE ON FUNCTION player_name_marks(uuid[]) TO scrbrd_app;
  GRANT EXECUTE ON FUNCTION player_namesakes(uuid,text,date,uuid) TO scrbrd_app;
END $grants$;

-- ── The writers, and the words about a boy ────────────────────────────────────────────────────
-- Each writer as it stands (its md5), with the words that name the boy put
-- through player_name_apart(), or, where the reader may not be one who reads his
-- row, through player_name_marks(), which asks. A second paste finds the new words and leaves
-- them; anything else in place stops the file.
DO $notices$
DECLARE h record; v_oid oid; v_src text; v_def text;
BEGIN
  -- Two hashes where a comment in the body differs between a database built from
  -- the files and the ones that are live.
  FOR h IN SELECT * FROM (VALUES
    ('availability_answer_told',   '4562dfeb447696c8195b168d679417d4', 'SELECT full_name INTO v_name', 'SELECT player_name_apart(id) INTO v_name'),
    ('availability_ask_again',     '80f6cc9aa09785f0f539ee2e39706e92', 'SELECT full_name INTO v_name', 'SELECT player_name_apart(id) INTO v_name'),
    ('availability_reminders_at',  'c33fff546d0a7b316a7f0ca8ca05e75e', '''Can '' || r.full_name', '''Can '' || player_name_apart(r.player_id)'),
    ('born_change_followthrough',  'd127c0901cf737334caf54bc6d7e7d77', 'SELECT x.id, x.full_name, x.school_id INTO p', 'SELECT x.id, player_name_apart(x.id) AS full_name, x.school_id INTO p'),
    ('born_confirm_followthrough', '3f0bf710501e0ce67894cfbb0f54837e', 'SELECT p.full_name, p.school_id INTO v_name', 'SELECT player_name_apart(p.id), p.school_id INTO v_name'),
    ('born_reread',                '53ad5f9dbdd3e7508f10dd509f0e1d5c', 'a.active, p.full_name, p.school_id', 'a.active, player_name_apart(p.id) AS full_name, p.school_id'),
    ('bowling_breach_watch',       'fda1477d71b9537903dd329fd7025a52 2928dccbd00fd8757d555c6a63c3b0d5', 'v_words := p.full_name', 'v_words := player_name_apart(p.id)'),
    ('guardian_claim_notice',      'd70837a5003647ba4afb54c099ea9725', 'SELECT p.id, p.full_name, p.school_id', 'SELECT p.id, player_name_apart(p.id) AS full_name, p.school_id'),
    ('guardian_link_ending_told',  'a18b886e04608c848ab7fe6fe2eff492', 'SELECT p.full_name INTO v_child', 'SELECT player_name_apart(p.id) INTO v_child'),
    ('guardian_link_mark_end',     '2b31cf519f40697c9bb0e97d5ddeccdd', '(SELECT p.full_name FROM player p WHERE p.id = p_player)', 'player_name_apart(p_player)'),
    ('guardian_link_marked_told',  '509d6c1d3991cef9dc8e47f61ff48ddf', '(SELECT p.full_name FROM player p WHERE p.id = NEW.player_id)', 'player_name_apart(NEW.player_id)'),
    ('guardian_links_shown',       '8bff51e7797a285ed8ab496b562676e9', 'b.happened_at, p.id, p.full_name, p.team_code', 'b.happened_at, p.id, player_name_apart(p.id), p.team_code'),
    ('guardian_link_told',         'c346c46e6869601a307571b6c3bdfcb1', 'SELECT a.person_id, p.full_name, p.school_id', 'SELECT a.person_id, player_name_apart(p.id), p.school_id'),
    ('honour_tell_decider',        '698cf8fc9915de8e5561b3ae244cb8f9', 'SELECT match_award_short(p.full_name) INTO v_boy', 'SELECT match_award_short(p.full_name) || coalesce('' ('' || player_name_mark(p.id) || '')'', '''') INTO v_boy'),
    ('honour_tell_side',           '5d3f57cfaf97242b41b267cc515775ee', 'SELECT match_award_short(p.full_name) INTO v_name', 'SELECT match_award_short(p.full_name) || coalesce('' ('' || player_name_mark(p.id) || '')'', '''') INTO v_name'),
    ('milestone_notify_as',        '3a5d113f205905cfeb6a1652f3fef190', 'p.full_name', 'player_name_apart(p.id)'),
    ('notify_injury',              '2c017c1d44da8f2f650939ee6ad6fb4a', 'v_body  := p.full_name', 'v_body  := player_name_apart(p.id)'),
    ('player_leave',               'b032f24ad78e7a28594c3039de460864', '''The school office recorded that '' || p.full_name', '''The school office recorded that '' || p.full_name || CASE WHEN player_name_mark(p.id) IS NULL THEN '''' ELSE coalesce('' ('' || p.team_code || '')'', '''') END'),
    ('recognition_review_tell',    '26a7ee85d85f8edeec8a0db72b52318e', 'SELECT match_award_short(p.full_name) INTO v_boy', 'SELECT match_award_short(p.full_name) || coalesce('' ('' || player_name_mark(p.id) || '')'', '''') INTO v_boy'),
    ('coaching_point_write', '3deece8aa511f827378874a443501f80',
     $w$  IF EXISTS (SELECT 1 FROM match_squad s JOIN player o ON o.id = s.player_id
              WHERE s.match_id = p_match AND o.id <> p.id
                AND length(btrim(o.full_name)) >= 3 AND btrim(o.full_name) ~ '\s'
                AND position(lower(btrim(o.full_name)) IN lower(v_body)) > 0)
     OR EXISTS (SELECT 1 FROM player o
                 WHERE o.school_id = p.school_id AND o.team_code = p.team_code AND o.id <> p.id
                   AND length(btrim(o.full_name)) >= 3 AND btrim(o.full_name) ~ '\s'
                   AND position(lower(btrim(o.full_name)) IN lower(v_body)) > 0) THEN$w$,
     $w$  IF EXISTS (SELECT 1 FROM match_squad s JOIN player o ON o.id = s.player_id
              WHERE s.match_id = p_match AND o.id <> p.id AND player_named_in(p.full_name, o.full_name, v_body))
     OR EXISTS (SELECT 1 FROM player o
                 WHERE o.school_id = p.school_id AND o.team_code = p.team_code AND o.id <> p.id
                   AND player_named_in(p.full_name, o.full_name, v_body))
     OR player_twin_words(p.id, v_body) IS NOT NULL THEN$w$),
    ('family_register_child_words', '273817d764a50237f3c17bf1594f5b60',
     $w$coalesce(p.surname, '')), ''), 'a pupil')$w$,
     $w$coalesce(p.surname, regexp_replace(btrim(p.full_name), '^\S+\s*', ''))), ''), 'a pupil') || coalesce(' (' || player_name_mark(p.id) || ')', '')$w$),
    ('my_alert_choices', '94e339b669e6aa824a1f815b1f5c8ea3',
     $w$SELECT o.kind, o.player_id, p.full_name, $w$,
     $w$SELECT o.kind, o.player_id, p.full_name || CASE WHEN EXISTS (SELECT 1 FROM children c2 JOIN player q ON q.id = c2.player_id
                WHERE q.id <> p.id AND player_name_key(q.full_name) = player_name_key(p.full_name))
              THEN coalesce((SELECT ' (' || k.mark || ')' FROM player_name_marks(ARRAY[p.id]) k), '') ELSE '' END, $w$),
    ('note_share', '006361c6af909f3f9ed14571ab0398d4',
     $w$note_share_other_name(n.player_id, n.school_id, n.body)$w$,
     $w$coalesce(note_share_other_name(n.player_id, n.school_id, normalize(n.body, NFC)), player_twin_words(n.player_id, n.body))$w$),
    ('note_share_other_name', '47f417614b711507cd02dddb8991f4fe',
     $w$lower(c.name) AS name$w$,
     $w$player_name_key(c.name) AS name$w$),
    ('match_award_state', '5532a77936d8cf1452e91461d399b825',
     $w$(SELECT p.full_name FROM player p$w$,
     $w$(SELECT p.full_name || coalesce((SELECT ' (' || k.mark || ')' FROM player_name_marks(ARRAY[p.id]) k), '') FROM player p$w$),
    ('match_nomination_state', 'cffc6c15728cdd808141fa59ea66bd10',
     $w$(SELECT p.full_name FROM player p$w$,
     $w$(SELECT p.full_name || coalesce((SELECT ' (' || k.mark || ')' FROM player_name_marks(ARRAY[p.id]) k), '') FROM player p$w$),
    ('nominations_to_decide', '7367fe6916833b903cf59e739733eb99',
     $w$match_award_short(p.full_name)$w$,
     $w$match_award_short(p.full_name) || coalesce((SELECT ' (' || k.mark || ')' FROM player_name_marks(ARRAY[p.id]) k), '')$w$),
    ('recognition_reviews_open', 'ab38b554e6f023da889e4dabd5be3dec',
     $w$match_award_short(p.full_name)$w$,
     $w$match_award_short(p.full_name) || coalesce((SELECT ' (' || k.mark || ')' FROM player_name_marks(ARRAY[p.id]) k), '')$w$),
    ('safeguarding_concern_open', 'cbbce2ec8029604bb006a81c30704751',
     $w$'name', p.full_name, 'team', p.team_code)$w$,
     $w$'name', p.full_name, 'team', p.team_code,
                                                'mark', (SELECT k.mark FROM player_name_marks(ARRAY[p.id]) k))$w$),
    ('safeguarding_share_open', 'f6504a47b8fda907aaba65caaf48e734',
     $w$(SELECT p.full_name FROM player p$w$,
     $w$(SELECT p.full_name || coalesce((SELECT ' (' || k.mark || ')' FROM player_name_marks(ARRAY[p.id]) k), '') FROM player p$w$)
  ) v(fn, was, old, new) LOOP
    SELECT p.oid, p.prosrc INTO STRICT v_oid, v_src FROM pg_proc p WHERE p.proname = h.fn AND p.pronamespace = 'public'::regnamespace;
    CONTINUE WHEN md5(replace(v_src, h.new, h.old)) = ANY (string_to_array(h.was, ' ')) AND position(h.new IN v_src) > 0;   -- a second paste
    IF NOT md5(v_src) = ANY (string_to_array(h.was, ' ')) OR position(h.old IN v_src) = 0 THEN
      RAISE EXCEPTION 'db/223: % is neither the version this file was written against nor this file''s (md5 %); factor the version now in place and move its hash', h.fn, md5(v_src);
    END IF;
    v_def := replace(pg_get_functiondef(v_oid), h.old, h.new);
    EXECUTE v_def;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid AND p.prosecdef AND p.prosrc = replace(v_src, h.old, h.new)) THEN
      RAISE EXCEPTION 'db/223: % is not this file''s body after the paste', h.fn;
    END IF;
  END LOOP;
END $notices$;

-- ── What this file promised, checked in the same paste ─────────────
DO $check$
BEGIN
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['player_name_mark(uuid)', 'player_name_apart(uuid)', 'player_same_boy_twice()',
                                       'player_named_in(text,text,text)', 'player_twin_words(uuid,text)']) f(fn)
              WHERE has_function_privilege('scrbrd_app', f.fn, 'EXECUTE')) THEN
    RAISE EXCEPTION 'db/223: a function of the owner''s can be called by the app';
  END IF;
  IF EXISTS (SELECT 1 FROM player p WHERE player_name_mark(p.id) IS NOT NULL
                AND NOT EXISTS (SELECT 1 FROM player o WHERE o.school_id = p.school_id AND o.id <> p.id
                                   AND player_name_key(o.full_name) = player_name_key(p.full_name))) THEN
    RAISE EXCEPTION 'db/223: a boy nobody shares a name with is marked';
  END IF;
END $check$;

RESET lock_timeout;
