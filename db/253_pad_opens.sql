-- ══════════════════════════════════════════════════════════════════
--  253 · The pad opens 30 minutes before the match, never earlier
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 30 Dec 2026: "scorers should only be allowed to enter a match 30 minutes
-- before the match. never earlier!"
--
-- FOR EVERYBODY: the scorer put on, the pupil who scores, a coach, an umpire, the away side's
-- scorer, senior staff and SCRBRD's own. No setting and no way round. A match really played
-- earlier has its time changed first, by whoever may change the fixture, and its families are
-- told; the pad then opens by the new time.
--
-- ONE PLACE EACH. pad_opens_at() is the time, pad_shut() is the question, and every way in asks
-- pad_shut(): the claim, the take-over, both steps of a handover, the away side's pen and its
-- toss, the toss from a phone's own key, the check book; and, whatever wrote it, a toss, a ball or a ball set
-- aside, by the trigger pad_opens_first(). This database's clock decides, never a phone's. What a
-- person may do is asked first, so somebody who may not score the match learns nothing of it.
--
-- A MATCH THAT HAS BEGUN IS NEVER SHUT: one with a ball in its log; or a toss, or the innings set
-- up, on the day it is played. A toss made for a day that was then moved to another does not open
-- the pad early on the new one.
--
-- WHAT IT LEAVES ALONE. The away side's scorer still waits for the start itself
-- (scoring_away_pen_may(), db/195): this is a floor under that, not in place of it. A Practice
-- Match and a Pilot Match (their own schema) start when their scorer starts them. Reading a match,
-- a correction to one, and a scorebook brought in, are as they were.
--
-- TO PASTE: after db/251 (and db/252, where the release has it), as the schema owner, as ONE
-- TRANSACTION: psql -1 -v ON_ERROR_STOP=1 -f, or the SQL Editor with the whole file in one run.
-- BEFORE the API that lists it, which asks pad_opening() with every ball; the API before it goes on
-- working. Safe to paste twice. Its proof is db/99 §231.

SET lock_timeout = '10s';

-- ── 1. When it opens, and whether it is shut ──────────────────────

/** When a fixture's pad opens. The one place the 30 minutes is written in this database. */
CREATE OR REPLACE FUNCTION pad_opens_at(p_match uuid) RETURNS timestamptz AS $$
  SELECT m.starts_at - interval '30 minutes' FROM match m WHERE m.id = p_match
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Has nobody any business on its pad yet? Never once it has begun (above). */
CREATE OR REPLACE FUNCTION pad_shut(p_match uuid) RETURNS boolean AS $$
  SELECT coalesce((
    SELECT now() < pad_opens_at(m.id)
           AND NOT EXISTS (SELECT 1 FROM ball_event b
                            WHERE b.match_id = m.id
                              AND (b.kind = 'ball' OR (b.server_ts AT TIME ZONE 'Africa/Johannesburg')::date = d.day))
           AND NOT EXISTS (SELECT 1 FROM match_toss t
                            WHERE t.match_id = m.id AND (t.called_at AT TIME ZONE 'Africa/Johannesburg')::date = d.day)
      FROM match m, LATERAL (SELECT (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date AS day) d
     WHERE m.id = p_match), false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** Somebody the refusal may be explained to: he may score this match, or keep its check book. */
CREATE OR REPLACE FUNCTION pad_party(p_match uuid) RETURNS boolean AS $$
  SELECT coalesce(scoring_pen_can('scoring.start', p_match) OR scoring_pen_can('scoring.edit', p_match) OR check_book_may(p_match) IS NOT NULL, false)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

/** For the API's refusal: the time, and how long from now by this clock. No row for anybody else. */
CREATE OR REPLACE FUNCTION pad_opening(p_match uuid) RETURNS TABLE (shut boolean, opens_at timestamptz, opens_in_ms bigint) AS $$
  SELECT pad_shut(p_match), pad_opens_at(p_match),
         greatest(0, ceil(extract(epoch FROM pad_opens_at(p_match) - now()) * 1000))::bigint
   WHERE pad_party(p_match)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- ── 2. Nothing is written before it, whoever writes it ────────────

/** A person's toss, ball or set-aside ball before the pad opens. A row the owner writes with nobody signed in is not a person's. */
CREATE OR REPLACE FUNCTION pad_opens_first() RETURNS trigger AS $$
BEGIN
  IF app_user_id() IS NOT NULL AND pad_shut(NEW.match_id) THEN
    -- This runs before the table's own policies: a stranger is answered as they answer him, and learns nothing of the time.
    IF NOT pad_party(NEW.match_id) THEN RAISE EXCEPTION 'not_permitted' USING ERRCODE = '42501'; END IF;
    RAISE EXCEPTION 'The pad opens 30 minutes before the match.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'pad_not_open';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER a_pad_opens_first BEFORE INSERT ON ball_event
  FOR EACH ROW EXECUTE FUNCTION pad_opens_first();
CREATE OR REPLACE TRIGGER a_pad_opens_first BEFORE INSERT ON ball_event_quarantine
  FOR EACH ROW EXECUTE FUNCTION pad_opens_first();
CREATE OR REPLACE TRIGGER a_pad_opens_first BEFORE INSERT OR UPDATE ON match_toss
  FOR EACH ROW EXECUTE FUNCTION pad_opens_first();

-- ── 3. Every way in asks it ───────────────────────────────────────
-- Each body as it stands now, with one question added after what the person may do and whether
-- the match is over, and before anything is locked or written.
DO $edits$
DECLARE e record; v_def text; v_src text; v_acl text; v_n integer;
BEGIN
  FOR e IN SELECT * FROM (VALUES
    ('scoring_claim(uuid,text)',
     '  SELECT * INTO s FROM scoring_session WHERE match_id = p_match FOR UPDATE;
  IF NOT FOUND THEN',
     '  -- Never before the pad opens (db/253).
  IF pad_shut(p_match) THEN RETURN QUERY SELECT false,''pad_not_open'',NULL::int; RETURN; END IF;
'),
    ('scoring_takeover(uuid,text,integer)',
     '  SELECT * INTO s FROM scoring_session WHERE match_id = p_match FOR UPDATE;
',
     '  -- Never before the pad opens (db/253).
  IF pad_shut(p_match) THEN RETURN QUERY SELECT c.ok, c.reason, c.epoch FROM scoring_claim(p_match, p_device) c; RETURN; END IF;
'),
    ('scoring_claim_handover(uuid,text,text)',
     '  SELECT * INTO s FROM scoring_session WHERE match_id = p_match FOR UPDATE;
',
     '  -- Never before the pad opens (db/253).
  IF pad_shut(p_match) THEN RETURN QUERY SELECT false, ''pad_not_open''; RETURN; END IF;
'),
    ('scoring_verify_takeover(uuid,text,integer,integer,integer)',
     '  SELECT * INTO s FROM scoring_session WHERE match_id = p_match FOR UPDATE;
',
     '  -- Never before the pad opens (db/253).
  IF pad_shut(p_match) THEN RETURN QUERY SELECT false,''pad_not_open'',NULL::int,NULL::int,NULL::int,NULL::int; RETURN; END IF;
'),
    ('scoring_away_pen_take(uuid)',
     '  IF NOT scoring_away_pen_may(p_match) THEN RETURN false; END IF;
  INSERT INTO scoring_session',
     '  IF pad_shut(p_match) THEN RETURN false; END IF;   -- db/253: a floor under the start he waits for
'),
    ('scoring_away_pen_toss(uuid,text,text)',
     '  RETURN QUERY
  INSERT INTO match_toss AS t',
     '  IF pad_shut(p_match) THEN   -- db/253
    RAISE EXCEPTION ''The pad opens 30 minutes before the match.'' USING ERRCODE = ''check_violation'', CONSTRAINT = ''pad_not_open'';
  END IF;
'),
    ('pad_resume_toss(uuid,text,text)',
     '  SELECT * INTO s FROM scoring_session x WHERE x.match_id = p_match FOR UPDATE;
',
     '  -- Never before the pad opens (db/253).
  IF pad_shut(p_match) THEN RETURN QUERY SELECT false, ''pad_not_open'', NULL::text, NULL::text, NULL::text, NULL::timestamptz; RETURN; END IF;
'),
    ('check_book_open(uuid,text)',
     '  -- C1: the pen-holder keeps the match''s book, not its check.
',
     '  -- Never before the pad opens (db/253).
  IF pad_shut(p_match) THEN RETURN QUERY SELECT false, ''pad_not_open'', NULL::text; RETURN; END IF;
')
  ) x(fn, before, ask) LOOP
    SELECT replace(p.prosrc, E'\r', ''), p.proacl::text INTO v_src, v_acl FROM pg_proc p WHERE p.oid = to_regprocedure(e.fn);
    IF NOT FOUND THEN RAISE EXCEPTION 'db/253: there is no %', e.fn; END IF;
    CONTINUE WHEN strpos(v_src, 'pad_shut(') > 0;                                       -- a second paste
    v_n := (length(v_src) - length(replace(v_src, e.before, ''))) / length(e.before);
    IF v_n <> 1 THEN RAISE EXCEPTION 'db/253: % holds "%" % times, not once; read what changed it before pasting', e.fn, e.before, v_n; END IF;
    v_def := replace(replace(pg_get_functiondef(to_regprocedure(e.fn)), E'\r', ''), e.before, e.ask || e.before);
    EXECUTE v_def;
    IF (SELECT p.proacl::text FROM pg_proc p WHERE p.oid = to_regprocedure(e.fn)) IS DISTINCT FROM v_acl THEN RAISE EXCEPTION 'db/253: % lost its rights', e.fn; END IF;
  END LOOP;
END $edits$;

-- ── 4. Who may call what ──────────────────────────────────────────
DO $grants$
DECLARE f text; r text; p record;
BEGIN
  FOREACH f IN ARRAY ARRAY['pad_opens_at(uuid)', 'pad_shut(uuid)', 'pad_party(uuid)', 'pad_opens_first()', 'pad_opening(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
    IF f = 'pad_opening(uuid)' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END IF;
    SELECT * INTO p FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF NOT p.prosecdef OR NOT coalesce('search_path=pg_catalog, public, pg_temp' = ANY (p.proconfig), false)
       OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   WHERE a.grantee <> p.proowner AND NOT (f = 'pad_opening(uuid)' AND a.grantee = 'scrbrd_app'::regrole)) THEN
      RAISE EXCEPTION 'db/253: % is not a pinned definer for the application alone', f;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
