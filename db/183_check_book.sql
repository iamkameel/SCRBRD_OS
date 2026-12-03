-- ══════════════════════════════════════════════════════════════════
--  183 · Two scorers, two books: the check book
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. The design is docs/design/SECOND_SCORER.md (Fable, 2 Dec
-- 2026), §6.1, with Kameel's answers of 2 Dec: Q1 and Q2 as recommended; Q3
-- "The umpire settles"; Q4 as recommended; and (23:25) "At the end of every
-- over, scorers should settle differences. If differences are waived and
-- unsettled, scoring shall continue but should be flagged with umpires at the
-- next drinks break, dismissal or length stoppage in play to be resolved."
-- Its proof is db/99 §183; its walk is tools/smoke-browser-check-book.mjs.
--
-- THE MODEL. The home scorer holds the pen and his book is the match's log
-- (ball_event), as built. A second scorer — the away side's, or the home
-- side's standby — keeps a CHECK BOOK: every ball on his own pad, each held
-- in ball_event_quarantine marked kind = 'check'. A check ball never enters
-- the log, so it never reaches a figure, a career, a public page or the
-- result (TWO_PHONES' proof, reused: none of those reads the set-aside table).
-- While a check row is undecided the result cannot be confirmed (db/114's
-- ball_held, unchanged).
--
-- ── WHAT IS ADDED ──────────────────────────────────────────────────
--   ball_event_quarantine.kind  'late' (every row so far, and every row the
--       write path sets aside: the default) or 'check'.
--   feature_flag 'check_book'   OFF. The platform grants it per school
--       (feature_grant); it is read at the HOST school of the match. Off,
--       nothing below answers and no check ball can be held.
--   match_check_book            who keeps the check book of a match, for which
--       side, on which device; one open row a match. RLS on, read by its keeper
--       alone (scoring_audit records who, under audit.read); written by the
--       functions alone.
--   check_book_may(m)           'home' | 'away' | NULL (§2.2): scoring.start at
--       the host, or at the away school over the fixture (Kameel Q1: his own
--       school's scorer appointment plus the shared fixture). A capability,
--       never a role. The fixture is today's (sa_today()) or live, and the
--       switch is on. scoring.start itself is not widened: scoring_claim(),
--       ball_event's insert and every correction still test the host alone.
--   check_book_open(m, device)  C1 one_book_each (the pen-holder may not), C2 one
--       book a match (an away opening replaces a home-side one; nothing else
--       replaces anything: check_book_kept). Writes scoring_audit.
--   check_book_close(m)         the keeper closes his own.
--   check_book_state(m)         what the pads say: may I, is one open, mine,
--       its side, and the pen-holder's "One scorer · no check book".
--   scoring_sides(m)            Kameel Q2: both elevens, id, name and batting
--       hand, for the pen-holder and the keeper only, today or live, never a
--       finished match; every call writes access_log.
--   check_book_send_refusal(m, device)  why this caller may not hold a check
--       ball now, or NULL. Read by the two policies below and by the route.
--   Two policies on ball_event_quarantine, beside the existing ones, which do
--       not move: a permissive INSERT of kind 'check' by the keeper, his own
--       device, and a RESTRICTIVE one so that no other insert policy can ever
--       hold a 'check' row. The keeper's own rows he reads already (db/17
--       quarantine_read_own). The appointed umpire reads the check rows of his
--       match (quarantine_read_umpire), to decide them.
--   check_book_settle(m, innings, over, outcome, trigger, note)  Kameel 23:25:
--       either scorer records how a difference in an over was left —
--       'settled' or 'waived' (carry on, take it to the umpires) — and at which
--       moment: over_end, drinks, dismissal, stoppage. A scoring_audit row,
--       event 'check_book_settlement', with who, when, where and the note.
--   check_book_flags(m)         the last word on each over, for both pads.
--
-- ── THE UMPIRE SETTLES (Kameel, Q3) ────────────────────────────────
-- A difference left after the match is decided by the umpire appointed to the
-- fixture: match_umpire_is(match, user) (db/182). Where no umpire with an
-- account is appointed (check_book_umpired(m) false), the built rule stands:
-- an approver over the match (scoring.amend.approve). check_book_decider()
-- says which, and quarantine_resolve() and second_account_amend() (db/136)
-- ask it in place of their approval test: two lines, patched in place, every
-- other check (not the sender, not a scorer of a live ball, not the pen-holder,
-- not a third phone's open rows) unchanged. A person who kept a check book of
-- the match decides nothing in it. For a 'late' row nothing changes.
--
-- "THE OTHER PHONE WAS RIGHT" STAYS TWO HANDS. The decider (the umpire) opens
-- the amendment (second_account_amend(), db/136) and another approver approves
-- it (scoring_amendment_decide(), db/69: cannot_approve_your_own). The built
-- path did NOT ask that approver to have kept neither book; for an amendment
-- opened from a check row it now does (you_kept_a_book): one line patched into
-- scoring_amendment_decide(), before its own-request test. An amendment asked
-- any other way is decided exactly as before.
--
-- ── THE NOTICES (§3.1) ─────────────────────────────────────────────
-- A check book is expected and must not page the office every over: the
-- triggers second_account_notice (db/135) and late_ball_notice (db/132) gain
-- WHEN (NEW.kind <> 'check'); their functions do not move.
-- second_account_waiting() (db/135) counts no 'check' row (re-created, one
-- line added).
--
-- WHO MAY CALL WHAT. Every function here is SECURITY DEFINER with its
-- search_path pinned, executable by scrbrd_app alone (none to PUBLIC, nor to a
-- managed host's anon, authenticated or service_role). check_book_umpired,
-- check_book_decider, check_book_send_refusal and check_book_party are read
-- inside policies and functions as well.
--
-- WHAT IT CHANGES ON A LIVE DATABASE (production holds test data only)
--   column ball_event_quarantine.kind (default 'late'; existing rows 'late')
--   table match_check_book (new), feature_flag row check_book (off)
--   functions: nine new; second_account_waiting() re-created;
--   quarantine_resolve(), second_account_amend(), scoring_amendment_decide():
--   one test each patched in place; two triggers re-created with a WHEN.
--   Policies: three added on ball_event_quarantine; two on the new table.
-- Safe to run twice: guarded, IF NOT EXISTS, CREATE OR REPLACE, and each patch
-- leaves a body already this file's as it is.
--
-- NEEDS db/182 (match_umpire_is). The guard refuses without it.
-- SCHEMA FIRST: the API built with it (the events route's check-book branch,
-- services/api/write/check-book-api.mjs) asks these functions; this file goes
-- before it and is in services/api/expected-migrations.json.


-- ── 0 · What this file was written against ─────────────────────────
-- A short wait for the set-aside table's lock (its new column): a paste that
-- times out on it changes nothing and is simply run again.
SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'ball_event_quarantine'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/183: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  IF to_regclass('ball_event_quarantine') IS NULL OR to_regclass('scoring_audit') IS NULL
     OR to_regclass('scoring_session') IS NULL OR to_regclass('ball_event_live') IS NULL
     OR to_regclass('match_official') IS NULL OR to_regclass('match_squad') IS NULL
     OR to_regclass('access_log') IS NULL OR to_regclass('feature_flag') IS NULL
     OR to_regprocedure('feature_enabled(text,uuid,uuid)') IS NULL
     OR to_regprocedure('app_can(text,uuid,text,uuid,uuid)') IS NULL
     OR to_regprocedure('app_pad_scoped()') IS NULL OR to_regprocedure('app_device_id()') IS NULL
     OR to_regprocedure('sa_today()') IS NULL
     OR to_regprocedure('pad_scope_guard_install(regclass)') IS NULL
     OR to_regprocedure('second_account_waiting(uuid)') IS NULL
     OR to_regprocedure('second_account_notice()') IS NULL OR to_regprocedure('late_ball_notice()') IS NULL
     OR to_regprocedure('quarantine_resolve(bigint,boolean,jsonb,text,text)') IS NULL
     OR to_regprocedure('second_account_amend(bigint,text,text)') IS NULL
     OR to_regprocedure('scoring_amendment_decide(uuid,boolean,text)') IS NULL THEN
    RAISE EXCEPTION 'db/183: the set-aside table (db/02), the second account (db/135, db/136), the officials (db/08), the switches (db/08), the pad scope (db/50) or the amendment (db/69) is missing; apply them first';
  END IF;
  -- Kameel, Q3: the umpire settles. db/182 brings the test; nothing here
  -- stands without it.
  IF to_regprocedure('match_umpire_is(uuid,uuid)') IS NULL OR to_regprocedure('match_umpire_also(uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/183: match_umpire_is(uuid, uuid) or match_umpire_also(uuid, uuid) (db/182) is missing; apply db/182 first';
  END IF;
END $guard$;

-- One body, one change: `needle` must stand in it exactly once, and becomes
-- `repl`. Re-emitted through pg_get_functiondef(), so the signature, options
-- and grants stand; a body already holding `repl` is left as it is.
CREATE OR REPLACE FUNCTION pg_temp._v183_patch(p_fn text, p_needle text, p_repl text) RETURNS void AS $$
DECLARE v_src text; v_n integer;
BEGIN
  SELECT p.prosrc INTO v_src FROM pg_proc p WHERE p.oid = p_fn::regprocedure;
  IF position(p_repl IN v_src) > 0 THEN RETURN; END IF;
  v_n := (length(v_src) - length(replace(v_src, p_needle, ''))) / length(p_needle);
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'db/183: % holds its needle % times, not once: look before replacing it', p_fn, v_n;
  END IF;
  EXECUTE replace(pg_get_functiondef(p_fn::regprocedure), p_needle, p_repl);
END $$ LANGUAGE plpgsql;


-- ══════════════════════════════════════════════════════════════════
-- §1 · The kind of a set-aside row, and the switch
-- ══════════════════════════════════════════════════════════════════
ALTER TABLE ball_event_quarantine ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'late';
ALTER TABLE ball_event_quarantine DROP CONSTRAINT IF EXISTS ball_event_quarantine_kind_check;
ALTER TABLE ball_event_quarantine ADD CONSTRAINT ball_event_quarantine_kind_check CHECK (kind IN ('late', 'check'));
COMMENT ON COLUMN ball_event_quarantine.kind IS
  'db/183: late — a ball set aside by the write path (another phone, a lapsed pen, a finished match); check — a ball of the check book kept by a second scorer (SECOND_SCORER.md). A check row never enters the log but by a decision of the umpire or an approver who kept neither book.';
CREATE INDEX IF NOT EXISTS ball_event_quarantine_check_idx
  ON ball_event_quarantine (match_id, scorer_user_id) WHERE kind = 'check';

INSERT INTO feature_flag (key, kind, label, enabled, reason) VALUES
  ('check_book', 'feature', 'The check book', false,
   'SECOND_SCORER.md (db/183): the second scorer keeps a check book of every ball. Off until the platform grants it per school; read at the host school of the match.')
ON CONFLICT (key) DO NOTHING;


-- ══════════════════════════════════════════════════════════════════
-- §2 · Who keeps the check book
-- ══════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS match_check_book (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id    uuid NOT NULL REFERENCES match(id) ON DELETE CASCADE,
  -- The match's (host) school, derived by check_book_open(), never asserted.
  school_id   uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  keeper_id   uuid NOT NULL REFERENCES app_user(id),
  side        text NOT NULL CHECK (side IN ('home', 'away')),
  device_id   text NOT NULL CHECK (length(btrim(device_id)) > 0),
  opened_at   timestamptz NOT NULL DEFAULT now(),
  closed_at   timestamptz,
  closed_why  text CHECK (closed_why IN ('closed', 'replaced', 'took_the_pen')),
  CONSTRAINT match_check_book_closed_whole CHECK ((closed_at IS NULL) = (closed_why IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS match_check_book_one_open ON match_check_book (match_id) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS match_check_book_keeper_idx ON match_check_book (keeper_id, match_id);
COMMENT ON TABLE match_check_book IS
  'SECOND_SCORER.md C2 (db/183): who keeps a match''s check book, for which side, on which device. One open row a match. Written by check_book_open() and check_book_close() alone; read by the keeper alone (who kept it is in scoring_audit, under audit.read). The keeper''s name is shown nowhere else (C5).';

ALTER TABLE match_check_book ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON match_check_book FROM scrbrd_app;
GRANT SELECT ON match_check_book TO scrbrd_app;
DROP POLICY IF EXISTS match_check_book_read ON match_check_book;
CREATE POLICY match_check_book_read ON match_check_book
  FOR SELECT USING (keeper_id = app_user_id());
SELECT pad_scope_guard_install('match_check_book'::regclass);


-- ══════════════════════════════════════════════════════════════════
-- §3 · The rule, and the parties
-- ══════════════════════════════════════════════════════════════════

-- Which side's scorer the caller may keep the check book as, over this match,
-- ignoring the day: the capability half of the rule, shared by the opening
-- (today or live) and the sending (until a day after the finish).
CREATE OR REPLACE FUNCTION check_book_side_of(p_match uuid) RETURNS text AS $$
  SELECT CASE
    WHEN app_user_id() IS NULL OR app_pad_scoped() THEN NULL
    WHEN NOT feature_enabled('check_book', m.school_id, NULL) THEN NULL
    WHEN app_can('scoring.start', m.school_id, m.team_code, NULL, m.id) THEN 'home'
    WHEN m.away_school_id IS NOT NULL
         AND app_can('scoring.start', m.away_school_id, m.away_team_code, NULL, m.id) THEN 'away'
  END
  FROM match m WHERE m.id = p_match
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- §2.2: the side the caller may keep it as now, or NULL — the fixture is
-- today's where it is played, or live, and not finished or called off.
CREATE OR REPLACE FUNCTION check_book_may(p_match uuid) RETURNS text AS $$
  SELECT CASE
    WHEN m.status IN ('complete', 'abandoned') THEN NULL
    WHEN m.status <> 'live' AND (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date <> sa_today() THEN NULL
    ELSE check_book_side_of(m.id)
  END
  FROM match m WHERE m.id = p_match
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- 'pen' when the caller holds the pen of this match now, 'check' when he keeps
-- its open check book, else NULL. The two pads' own question.
CREATE OR REPLACE FUNCTION check_book_party(p_match uuid) RETURNS text AS $$
  SELECT CASE
    WHEN app_user_id() IS NULL THEN NULL
    -- The switch off, no party at all: the pen's pad says nothing of a check book.
    WHEN NOT feature_enabled('check_book', match_school(p_match), NULL) THEN NULL
    WHEN EXISTS (SELECT 1 FROM scoring_session s WHERE s.match_id = p_match AND s.state <> 'idle'
                    AND s.holder_user_id = app_user_id()) THEN 'pen'
    WHEN EXISTS (SELECT 1 FROM match_check_book b WHERE b.match_id = p_match AND b.closed_at IS NULL
                    AND b.keeper_id = app_user_id()) AND check_book_side_of(p_match) IS NOT NULL THEN 'check'
  END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Is an umpire with an account appointed to this match, by db/182's own test?
CREATE OR REPLACE FUNCTION check_book_umpired(p_match uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM match_official o
                  WHERE o.match_id = p_match AND o.duty = 'umpire' AND NOT o.withdrawn
                    AND o.person_id IS NOT NULL AND coalesce(match_umpire_is(p_match, o.person_id), false))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Kameel, Q3: who decides a set-aside row of this kind in this match. A
-- check row of a match with an appointed umpire: that umpire. Otherwise, the
-- built rule: an approver over the match. Never a person who kept a check
-- book of it.
CREATE OR REPLACE FUNCTION check_book_decider(p_match uuid, p_kind text) RETURNS boolean AS $$
  SELECT CASE
    WHEN app_user_id() IS NULL THEN false
    WHEN EXISTS (SELECT 1 FROM match_check_book b WHERE b.match_id = p_match AND b.keeper_id = app_user_id()) THEN false
    WHEN p_kind = 'check' AND check_book_umpired(p_match) THEN coalesce(match_umpire_is(p_match, app_user_id()), false)
    ELSE coalesce(app_can('scoring.amend.approve', match_school(p_match), match_team(p_match), NULL, p_match), false)
  END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Why the caller may not hold a check ball of this match from this device now,
-- or NULL. §2.5: the book is his, on this device, open (or closed by him or
-- replaced within the last day, so a pad that was offline still delivers);
-- he does not hold the pen (C1); the capability and the switch still stand;
-- and the match finished less than a day ago.
CREATE OR REPLACE FUNCTION check_book_send_refusal(p_match uuid, p_device text) RETURNS text AS $$
DECLARE
  b   match_check_book%ROWTYPE;
  m   match%ROWTYPE;
  v_last timestamptz;
BEGIN
  IF app_user_id() IS NULL OR app_pad_scoped() THEN RETURN 'not_permitted'; END IF;
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  IF NOT FOUND THEN RETURN 'not_permitted'; END IF;
  IF check_book_side_of(p_match) IS NULL THEN RETURN 'not_permitted'; END IF;
  IF EXISTS (SELECT 1 FROM scoring_session s WHERE s.match_id = p_match AND s.state <> 'idle'
                AND s.holder_user_id = app_user_id()) THEN RETURN 'one_book_each'; END IF;
  SELECT * INTO b FROM match_check_book x
   WHERE x.match_id = p_match AND x.keeper_id = app_user_id()
   ORDER BY (x.closed_at IS NULL) DESC, x.opened_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN 'no_check_book'; END IF;
  IF b.closed_why = 'took_the_pen' THEN RETURN 'one_book_each'; END IF;
  IF b.closed_at IS NOT NULL AND b.closed_at < now() - interval '24 hours' THEN RETURN 'check_book_closed'; END IF;
  IF b.device_id IS DISTINCT FROM p_device OR p_device IS DISTINCT FROM app_device_id() THEN RETURN 'other_device'; END IF;
  IF m.status IN ('complete', 'abandoned') THEN
    SELECT max(e.server_ts) INTO v_last FROM ball_event e WHERE e.match_id = p_match;
    IF coalesce(v_last, b.opened_at) < now() - interval '24 hours' THEN RETURN 'check_book_closed'; END IF;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
-- §4 · Opening and closing (C1, C2)
-- ══════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION check_book_open(p_match uuid, p_device text)
RETURNS TABLE (ok boolean, reason text, side text) AS $$
DECLARE
  v_me    uuid := app_user_id();
  v_side  text;
  v_school uuid;
  o       match_check_book%ROWTYPE;
BEGIN
  IF p_device IS NULL OR btrim(p_device) = '' OR p_device IS DISTINCT FROM app_device_id() THEN
    RETURN QUERY SELECT false, 'no_device', NULL::text; RETURN; END IF;
  v_side := check_book_may(p_match);
  IF v_side IS NULL THEN RETURN QUERY SELECT false, 'not_permitted', NULL::text; RETURN; END IF;
  -- C1: the pen-holder keeps the match's book, not its check.
  IF EXISTS (SELECT 1 FROM scoring_session s WHERE s.match_id = p_match AND s.state <> 'idle'
                AND s.holder_user_id = v_me) THEN
    RETURN QUERY SELECT false, 'one_book_each', NULL::text; RETURN;
  END IF;
  v_school := match_school(p_match);
  SELECT * INTO o FROM match_check_book b WHERE b.match_id = p_match AND b.closed_at IS NULL FOR UPDATE;
  IF FOUND THEN
    IF o.keeper_id = v_me THEN
      -- The same person, carrying on: from this device now.
      IF o.device_id IS DISTINCT FROM p_device THEN
        UPDATE match_check_book SET device_id = p_device WHERE id = o.id;
        INSERT INTO scoring_audit (match_id, school_id, event, actor_id, from_user, detail)
        VALUES (p_match, v_school, 'check_book_moved', v_me, v_me, jsonb_build_object('side', o.side));
      END IF;
      RETURN QUERY SELECT true, NULL::text, o.side; RETURN;
    END IF;
    -- C2: the away side's scorer replaces a home-side keeper; nothing else
    -- replaces anything. The first keeper's balls stay.
    IF NOT (o.side = 'home' AND v_side = 'away') THEN
      RETURN QUERY SELECT false, 'check_book_kept', o.side; RETURN;
    END IF;
    UPDATE match_check_book SET closed_at = now(), closed_why = 'replaced' WHERE id = o.id;
  END IF;
  INSERT INTO match_check_book (match_id, school_id, keeper_id, side, device_id)
  VALUES (p_match, v_school, v_me, v_side, p_device);
  INSERT INTO scoring_audit (match_id, school_id, event, actor_id, from_user, to_user, detail)
  VALUES (p_match, v_school, 'check_book_opened', v_me, CASE WHEN o.id IS NOT NULL THEN o.keeper_id END, v_me,
          jsonb_strip_nulls(jsonb_build_object('side', v_side, 'replaced', CASE WHEN o.id IS NOT NULL THEN o.side END)));
  RETURN QUERY SELECT true, NULL::text, v_side;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION check_book_close(p_match uuid) RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE o match_check_book%ROWTYPE;
BEGIN
  SELECT * INTO o FROM match_check_book b WHERE b.match_id = p_match AND b.closed_at IS NULL FOR UPDATE;
  IF NOT FOUND OR o.keeper_id IS DISTINCT FROM app_user_id() OR app_pad_scoped() THEN
    RETURN QUERY SELECT false, 'not_yours'; RETURN; END IF;
  UPDATE match_check_book SET closed_at = now(), closed_why = 'closed' WHERE id = o.id;
  INSERT INTO scoring_audit (match_id, school_id, event, actor_id, from_user, detail)
  VALUES (p_match, o.school_id, 'check_book_closed', app_user_id(), app_user_id(), jsonb_build_object('side', o.side));
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- What a pad says. `may`: the side the caller may keep it as now (NULL: he
-- may not). `party`: pen | check | NULL. `open`/`side`: whether a check book
-- is open, and for which side — told only to a party or to one who may keep
-- it; never who keeps it (C5). `mine`: the open one is the caller's.
CREATE OR REPLACE FUNCTION check_book_state(p_match uuid)
RETURNS TABLE (may text, party text, open boolean, side text, mine boolean, device text, umpired boolean) AS $$
DECLARE
  v_may   text := check_book_may(p_match);
  v_party text := check_book_party(p_match);
  o       match_check_book%ROWTYPE;
BEGIN
  IF v_may IS NULL AND v_party IS NULL THEN
    RETURN QUERY SELECT NULL::text, NULL::text, false, NULL::text, false, NULL::text, false; RETURN;
  END IF;
  SELECT * INTO o FROM match_check_book b WHERE b.match_id = p_match AND b.closed_at IS NULL;
  RETURN QUERY SELECT v_may, v_party, o.id IS NOT NULL, o.side, coalesce(o.keeper_id = app_user_id(), false),
                      CASE WHEN o.keeper_id = app_user_id() THEN o.device_id END, check_book_umpired(p_match);
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
-- §5 · The sides (Kameel, Q2)
-- ══════════════════════════════════════════════════════════════════
-- Both elevens of this match, as their coaches named them (not withdrawn, not
-- the twelfth man, in batting order): player id, the name on the team sheet,
-- the batting hand. Nothing else of either squad: no reason for an absence,
-- no age, no date of birth. For the pen-holder, the keeper of the open check
-- book, and a host scorer who may take the pen (A3: the pen's pad reads the
-- away eleven from here, so both pads pick from one list), while the match is
-- today's or live and the switch is on; refused once it is over.
-- Every call writes access_log at the host, with the ids it returned.
CREATE OR REPLACE FUNCTION scoring_sides(p_match uuid)
RETURNS TABLE (side text, player_id uuid, name text, bat_hand text, batting_no smallint) AS $$
DECLARE
  m     match%ROWTYPE;
  v_ids uuid[];
BEGIN
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  -- The pen-holder, the keeper, or a host scorer about to take the pen (his
  -- pad reads the sides as it opens, before its claim): both pads score from
  -- one list (§2.3, §9 A3). Each asks the capability now: the keeper and the
  -- host scorer through check_book_side_of(); the pen-holder as the lease
  -- check asks it (scoring.edit at the match), so a session row that still
  -- names a person whose role or account has since closed reads nothing.
  IF NOT FOUND OR app_user_id() IS NULL OR app_pad_scoped()
     OR NOT coalesce(check_book_may(p_match) = 'home'
                     OR check_book_party(p_match) = 'check'
                     OR (check_book_party(p_match) = 'pen'
                         AND app_can('scoring.edit', match_school(p_match), match_team(p_match), NULL, p_match)), false) THEN
    RAISE EXCEPTION 'not_permitted' USING ERRCODE = '42501';
  END IF;
  IF m.status IN ('complete', 'abandoned')
     OR (m.status <> 'live' AND (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date <> sa_today()) THEN
    RAISE EXCEPTION 'match_not_today' USING ERRCODE = '42501';
  END IF;
  -- Only once the switch is on at the host: off, the pen's pad reads as before.
  IF NOT feature_enabled('check_book', m.school_id, NULL) THEN
    RAISE EXCEPTION 'not_permitted' USING ERRCODE = '42501';
  END IF;
  SELECT array_agg(q.player_id) INTO v_ids FROM match_squad q
   WHERE q.match_id = p_match AND NOT q.withdrawn AND NOT q.twelfth;
  INSERT INTO access_log (school_id, person_id, resource, record_ids, record_count, device_id)
  VALUES (m.school_id, app_user_id(), 'scoring_sides', coalesce(v_ids, '{}'), coalesce(cardinality(v_ids), 0), app_device_id());
  RETURN QUERY
    SELECT q.side, q.player_id, p.full_name, CASE WHEN p.batting_style ~* '^l' THEN 'L' ELSE 'R' END, q.batting_no
      FROM match_squad q JOIN player p ON p.id = q.player_id
     WHERE q.match_id = p_match AND NOT q.withdrawn AND NOT q.twelfth
     ORDER BY q.side, q.batting_no NULLS LAST, p.full_name;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
-- §6 · Holding a check ball: the policies
-- ══════════════════════════════════════════════════════════════════
DROP POLICY IF EXISTS quarantine_insert_check ON ball_event_quarantine;
CREATE POLICY quarantine_insert_check ON ball_event_quarantine
  FOR INSERT WITH CHECK (
    kind = 'check'
    AND scorer_user_id = app_user_id()
    AND device_id = app_device_id()
    AND submitted_epoch = 0
    AND school_id = match_school(match_id)
    AND check_book_send_refusal(match_id, device_id) IS NULL
  );
-- No other insert policy may hold a check row: the existing quarantine_insert
-- (db/02, any scorer at the host) is permissive, and a permissive OR would let
-- it.
DROP POLICY IF EXISTS quarantine_check_only_by_keeper ON ball_event_quarantine;
CREATE POLICY quarantine_check_only_by_keeper ON ball_event_quarantine AS RESTRICTIVE
  FOR INSERT WITH CHECK (kind <> 'check' OR check_book_send_refusal(match_id, device_id) IS NULL);
-- The umpire who decides them reads the check rows of his match.
DROP POLICY IF EXISTS quarantine_read_umpire ON ball_event_quarantine;
CREATE POLICY quarantine_read_umpire ON ball_event_quarantine
  FOR SELECT USING (kind = 'check' AND check_book_decider(match_id, 'check'));


-- ══════════════════════════════════════════════════════════════════
-- §7 · Settling at the table (Kameel, 2 Dec, 23:25)
-- ══════════════════════════════════════════════════════════════════
-- Either scorer records how a difference in one over was left. The books
-- themselves say whether they agree (derived each time, never stored); this
-- is the scorers' word on it and when: settled at the over's end, or waived
-- to be taken to the umpires at the next drinks, dismissal or stoppage, and
-- then settled there. One scoring_audit row each, event
-- 'check_book_settlement': who (actor), when (at), which over, the outcome,
-- the trigger and the note. Corrections are made in the books themselves by
-- the built paths; nothing here touches a ball.
CREATE OR REPLACE FUNCTION check_book_settle(p_match uuid, p_innings integer, p_over integer,
                                             p_outcome text, p_trigger text, p_note text DEFAULT NULL)
RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE
  v_party text := check_book_party(p_match);
  v_note  text := nullif(btrim(left(p_note, 1000)), '');
BEGIN
  IF v_party IS NULL OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_permitted'; RETURN; END IF;
  IF p_outcome NOT IN ('settled', 'waived') THEN RETURN QUERY SELECT false, 'bad_outcome'; RETURN; END IF;
  IF p_trigger NOT IN ('over_end', 'drinks', 'dismissal', 'stoppage') THEN RETURN QUERY SELECT false, 'bad_trigger'; RETURN; END IF;
  IF p_innings IS NULL OR p_innings < 0 OR p_innings > 9 OR p_over IS NULL OR p_over < 0 OR p_over > 999 THEN
    RETURN QUERY SELECT false, 'bad_over'; RETURN; END IF;
  INSERT INTO scoring_audit (match_id, school_id, event, actor_id, from_user, detail)
  VALUES (p_match, match_school(p_match), 'check_book_settlement', app_user_id(), app_user_id(),
          jsonb_strip_nulls(jsonb_build_object('innings', p_innings, 'over', p_over, 'outcome', p_outcome,
                                               'trigger', p_trigger, 'party', v_party, 'note', v_note)));
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The last word on each over, for the two pads (and the decider): which
-- outcome, at which moment, and which pad said it. No person named.
CREATE OR REPLACE FUNCTION check_book_flags(p_match uuid)
RETURNS TABLE (innings integer, over_no integer, outcome text, trigger text, party text, at timestamptz) AS $$
BEGIN
  IF check_book_party(p_match) IS NULL AND NOT check_book_decider(p_match, 'check') THEN RETURN; END IF;
  RETURN QUERY
    SELECT DISTINCT ON ((s.detail->>'innings')::int, (s.detail->>'over')::int)
           (s.detail->>'innings')::int, (s.detail->>'over')::int, s.detail->>'outcome', s.detail->>'trigger',
           s.detail->>'party', s.at
      FROM scoring_audit s
     WHERE s.match_id = p_match AND s.event = 'check_book_settlement'
     ORDER BY (s.detail->>'innings')::int, (s.detail->>'over')::int, s.at DESC, s.id DESC;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- Who decided each check row of this match, for staff (Kameel, 2 Dec, 23:35:
-- the umpire who settles may coach one of the sides; the record shows "also
-- coach of <side>" beside his name, to staff, never public). For the host's
-- audit.read, an approver over the match, or the deciding umpire himself.
CREATE OR REPLACE FUNCTION check_book_decisions(p_match uuid)
RETURNS TABLE (quarantine_id bigint, resolution text, decided_at timestamptz, decider text, decider_also text,
               as_umpire boolean, note text) AS $$
BEGIN
  IF app_user_id() IS NULL OR app_pad_scoped()
     OR NOT (app_can('audit.read', match_school(p_match), match_team(p_match), NULL, p_match)
             OR app_can('scoring.amend.approve', match_school(p_match), match_team(p_match), NULL, p_match)
             OR check_book_decider(p_match, 'check')) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT q.id, q.resolution, q.resolved_at, u.name, match_umpire_also(p_match, q.resolved_by),
           coalesce(match_umpire_is(p_match, q.resolved_by), false),
           (SELECT s.detail->>'note' FROM scoring_audit s WHERE s.match_id = p_match AND s.event = 'second_account_resolved'
               AND s.detail->>'quarantine_id' = q.id::text ORDER BY s.at DESC LIMIT 1)
      FROM ball_event_quarantine q LEFT JOIN app_user u ON u.id = q.resolved_by
     WHERE q.match_id = p_match AND q.kind = 'check' AND q.resolved_at IS NOT NULL
     ORDER BY q.resolved_at, q.id;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
-- §8 · The notices skip a check book; the pen's count skips it too
-- ══════════════════════════════════════════════════════════════════
CREATE OR REPLACE TRIGGER second_account_notice AFTER INSERT ON ball_event_quarantine
  FOR EACH ROW WHEN (NEW.kind <> 'check') EXECUTE FUNCTION second_account_notice();
CREATE OR REPLACE TRIGGER late_ball_notice AFTER INSERT ON ball_event_quarantine
  FOR EACH ROW WHEN (NEW.kind <> 'check') EXECUTE FUNCTION late_ball_notice();

CREATE OR REPLACE FUNCTION second_account_waiting(p_match uuid) RETURNS integer AS $$
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM scoring_session s
                                WHERE s.match_id = p_match AND s.state = 'active'
                                  AND app_device_id() IS NOT NULL AND s.holder_device = app_device_id()
                                  AND s.holder_user_id = app_user_id())
              THEN 0
              ELSE (SELECT count(*)::int FROM ball_event_quarantine q
                     WHERE q.match_id = p_match AND q.resolved_at IS NULL AND q.current_epoch IS NOT NULL
                       AND q.kind <> 'check'   -- db/183: a check book is expected, not another phone
                       AND q.device_id IS DISTINCT FROM app_device_id()
                       AND coalesce(q.body->'payload'->>'kind', 'ball') = 'ball')
         END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
-- §9 · The umpire settles (Q3): the deciders' tests, patched in place
-- ══════════════════════════════════════════════════════════════════
SELECT pg_temp._v183_patch('quarantine_resolve(bigint,boolean,jsonb,text,text)',
'  IF app_pad_scoped()
     OR NOT app_can(''scoring.amend.approve'', q.school_id, match_team(q.match_id), NULL, q.match_id) THEN',
'  IF app_pad_scoped()
     OR NOT check_book_decider(q.match_id, q.kind) THEN   -- db/183: the umpire, for a check row');
SELECT pg_temp._v183_patch('second_account_amend(bigint,text,text)',
'  IF v_me IS NULL OR app_pad_scoped()
     OR NOT app_can(''scoring.amend.approve'', q.school_id, match_team(q.match_id), NULL, q.match_id) THEN',
'  IF v_me IS NULL OR app_pad_scoped()
     OR NOT check_book_decider(q.match_id, q.kind) THEN   -- db/183: the umpire, for a check row');
-- An amendment opened from a check row is approved by an approver who kept
-- neither book: not a scorer of a live ball, not the pen-holder, not a keeper.
SELECT pg_temp._v183_patch('scoring_amendment_decide(uuid,boolean,text)',
'  -- (2) not your own
  IF a.requested_by = app_user_id() THEN',
'  -- (2a) db/183: an amendment asked from a check book is approved by one who kept neither book
  IF EXISTS (SELECT 1 FROM scoring_audit s JOIN ball_event_quarantine q ON q.id = (s.detail->>''quarantine_id'')::bigint
              WHERE s.match_id = a.match_id AND s.event = ''second_account_resolved''
                AND s.detail->>''amendment'' = a.id::text AND q.kind = ''check'')
     AND (EXISTS (SELECT 1 FROM ball_event_live b WHERE b.match_id = a.match_id AND b.scorer_user_id = app_user_id())
          OR EXISTS (SELECT 1 FROM scoring_session s2 WHERE s2.match_id = a.match_id AND s2.state <> ''idle''
                        AND s2.holder_user_id = app_user_id())
          OR EXISTS (SELECT 1 FROM match_check_book k WHERE k.match_id = a.match_id AND k.keeper_id = app_user_id())) THEN
    RETURN QUERY SELECT false, ''you_kept_a_book'', NULL::text; RETURN;
  END IF;
  -- (2) not your own
  IF a.requested_by = app_user_id() THEN');


-- ══════════════════════════════════════════════════════════════════
-- §10 · Grants: the application's alone
-- ══════════════════════════════════════════════════════════════════
DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['check_book_side_of(uuid)', 'check_book_may(uuid)', 'check_book_party(uuid)',
                           'check_book_umpired(uuid)', 'check_book_decider(uuid,text)',
                           'check_book_send_refusal(uuid,text)', 'check_book_open(uuid,text)',
                           'check_book_close(uuid)', 'check_book_state(uuid)', 'scoring_sides(uuid)',
                           'check_book_settle(uuid,integer,integer,text,text,text)', 'check_book_flags(uuid)',
                           'check_book_decisions(uuid)', 'second_account_waiting(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r);
      END IF;
    END LOOP;
  END LOOP;
END $grants$;


-- ── Refuse to commit a file that did not do what it says ───────────
DO $check$
DECLARE f text; src text;
BEGIN
  FOREACH f IN ARRAY ARRAY['check_book_side_of(uuid)', 'check_book_may(uuid)', 'check_book_party(uuid)',
                           'check_book_umpired(uuid)', 'check_book_decider(uuid,text)',
                           'check_book_send_refusal(uuid,text)', 'check_book_open(uuid,text)',
                           'check_book_close(uuid)', 'check_book_state(uuid)', 'scoring_sides(uuid)',
                           'check_book_settle(uuid,integer,integer,text,text,text)', 'check_book_flags(uuid)',
                           'check_book_decisions(uuid)', 'second_account_waiting(uuid)'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = f::regprocedure AND p.prosecdef
                      AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(p.proconfig, '{}'))) THEN
      RAISE EXCEPTION 'db/183: % is not a SECURITY DEFINER with a pinned search_path', f;
    END IF;
    IF NOT has_function_privilege('scrbrd_app', f::regprocedure, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) x
                   WHERE p.oid = f::regprocedure AND x.privilege_type = 'EXECUTE' AND x.grantee <> p.proowner
                     AND x.grantee <> (SELECT oid FROM pg_roles WHERE rolname = 'scrbrd_app')) THEN
      RAISE EXCEPTION 'db/183: % is executable by someone other than its owner and scrbrd_app', f;
    END IF;
    SELECT prosrc INTO src FROM pg_proc WHERE oid = f::regprocedure;
    IF src ~* '\mcurrent_date\M' THEN RAISE EXCEPTION 'db/183: % reads the database''s day (db/128)', f; END IF;
  END LOOP;
  IF position('check_book_decider(q.match_id, q.kind)' IN
       (SELECT prosrc FROM pg_proc WHERE oid = 'quarantine_resolve(bigint,boolean,jsonb,text,text)'::regprocedure)) = 0
     OR position('check_book_decider(q.match_id, q.kind)' IN
       (SELECT prosrc FROM pg_proc WHERE oid = 'second_account_amend(bigint,text,text)'::regprocedure)) = 0
     OR position('you_kept_a_book' IN
       (SELECT prosrc FROM pg_proc WHERE oid = 'scoring_amendment_decide(uuid,boolean,text)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'db/183: a decider''s test was not patched';
  END IF;
  IF (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = 'ball_event_quarantine'::regclass AND NOT t.tgisinternal
         AND t.tgenabled <> 'D' AND t.tgname IN ('second_account_notice', 'late_ball_notice')
         AND pg_get_triggerdef(t.oid) LIKE '%kind <> ''check''%') <> 2 THEN
    RAISE EXCEPTION 'db/183: the two notices do not skip a check book';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'ball_event_quarantine'::regclass
                    AND polname = 'quarantine_check_only_by_keeper' AND NOT polpermissive) THEN
    RAISE EXCEPTION 'db/183: the restrictive check-row policy is missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM feature_flag WHERE key = 'check_book') THEN
    RAISE EXCEPTION 'db/183: the check_book switch is missing';
  END IF;
END $check$;

DROP FUNCTION pg_temp._v183_patch(text, text, text);
RESET lock_timeout;
