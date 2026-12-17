-- ══════════════════════════════════════════════════════════════════
--  200 · The two audit logs are write-once
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. `access_log` (db/08: who read which child's record) and
-- `scoring_audit` (db/02: who held the pen, each claim and handover) had no
-- guard on UPDATE, DELETE or TRUNCATE. The application role held UPDATE on
-- both (db/06's blanket grant; only the missing policy stopped it), and
-- anyone holding the schema owner's connection could rewrite or erase the
-- rows that answer a parent or the Information Regulator. This file makes
-- both append-only, as ball_event (db/02) and recognition_audit (db/142) are,
-- and makes all four logs' guards hold where they did not:
--
--   + audit_log_write_once()          one trigger function: refuses every
--                                     UPDATE, DELETE and TRUNCATE of either
--                                     table, with one named exception below.
--   + triggers, on each of the two:   <table>_no_update   BEFORE UPDATE, per row
--                                     <table>_no_delete   BEFORE DELETE, per row
--                                     <table>_no_truncate BEFORE TRUNCATE
--                                     each ENABLE ALWAYS, so a session in
--                                     session_replication_role = replica
--                                     (which skips an ordinary trigger) is
--                                     refused too
--   ~ ball_event_no_update, ball_event_no_delete (db/02) and
--     recognition_audit_append_only (db/142): ENABLE ALWAYS, for the same
--     reason. Their bodies are unchanged.
--   - UPDATE, DELETE and TRUNCATE on access_log, scoring_audit, ball_event and
--     recognition_audit, revoked from every role but the table's owner:
--     scrbrd_app (which held UPDATE on the first three), PUBLIC, and a
--     managed host's anon, authenticated and service_role. Nothing but the
--     owner can ask to change a row, so no function another role writes, in
--     any schema, can reach the purge's exception below.
--   + access_log_purge_expired(by)    the retention purge INCIDENTS_AND_BREACHES
--                                     D19 decided (Kameel, 21 Oct 2026):
--                                     access_log rows go 5 years after
--                                     occurred_at, never minimised, and the
--                                     purge writes one row to the log saying how
--                                     many it removed. The row's own time says
--                                     up to which date: everything before
--                                     occurred_at - 5 years.
--
-- THE ONE WAY A ROW LEAVES. The trigger lets a DELETE of an access_log row
-- through only when all three hold:
--   1. the transaction-local setting scrbrd.audit_purge reads
--      'access_log_purge_expired' (only that function sets it, and clears it
--      straight after its DELETE);
--   2. the call stack (PG_CONTEXT) has access_log_purge_expired(uuid) running
--      the statement, and the only function of that name in the database is
--      public's (a frame's name is printed unqualified under its own
--      search_path, so a same-named function in another schema would read
--      the same);
--   3. the row is older than 5 years (the purge's own cut-off).
-- Nothing ever deletes a scoring_audit row: the match record is kept forever
-- (ACCOUNT_LIFECYCLE §6.2), and scoring_audit is its pen's history. A match
-- that has a scoring_audit row can therefore no longer be deleted (its ON
-- DELETE CASCADE now meets the trigger), as one with a ball already could not.
--
-- WHAT THIS IS NOT. The owner can still DISABLE TRIGGER or drop it: no
-- trigger and no grant stops the role that owns the table. This turns a quiet edit into a
-- deliberate, visible act of DDL, and closes the accident. D19's other
-- condition ("nothing is purged while an open data event names that period")
-- waits for the register (D13), which is not built; until then the lead runs
-- the purge by hand, and runs nothing while an incident is open.
--
-- WHAT DOES NOT CHANGE. No column, policy, INSERT or SELECT grant, or
-- function body that exists today. log_restricted_read() and every INSERT
-- path write as before; nothing in the application updates or deletes any of
-- the four. Its proof is db/99 §179.
--
-- TO PASTE: after db/199 (or any time after db/139, which the guard asks
-- for), as the schema owner, as one run (psql -1 -v ON_ERROR_STOP=1 -f, or
-- the SQL Editor's single run). Each lock is brief; a paste that waits longer
-- than ten seconds stops with lock_timeout, changes nothing, and is run again.
-- Safe at any time. Safe to paste twice: the second run changes nothing.
-- SCHEMA FIRST: services/api/expected-migrations.json lists 200.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regclass('access_log') IS NULL
     OR to_regclass('scoring_audit') IS NULL
     OR to_regclass('app_user') IS NULL
     OR to_regprocedure('access_log_platform_stamp()') IS NULL THEN
    RAISE EXCEPTION 'db/200 needs db/02, db/08 and db/139: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'access_log'::regclass), 'MEMBER')
     OR NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'scoring_audit'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/200: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;


-- ── 1 · The refusal, and its one exception ─────────────────────────
CREATE OR REPLACE FUNCTION audit_log_write_once() RETURNS trigger AS $$
DECLARE v_ctx text;
BEGIN
  IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'access_log'
     AND current_setting('scrbrd.audit_purge', true) = 'access_log_purge_expired' THEN
    GET DIAGNOSTICS v_ctx = PG_CONTEXT;
    IF v_ctx ~ '(^|\n)PL/pgSQL function access_log_purge_expired\(uuid\) line [0-9]+ at SQL statement'
       AND (SELECT count(*) = 1 AND bool_and(p.pronamespace = 'public'::regnamespace)
              FROM pg_proc p WHERE p.proname = 'access_log_purge_expired')
       AND OLD.occurred_at < now() - interval '5 years' THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION '% is write-once: a row is never %d (db/200)', TG_TABLE_NAME, lower(TG_OP)
    USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE TRIGGER access_log_no_update BEFORE UPDATE ON access_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_write_once();
CREATE OR REPLACE TRIGGER access_log_no_delete BEFORE DELETE ON access_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_write_once();
CREATE OR REPLACE TRIGGER access_log_no_truncate BEFORE TRUNCATE ON access_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_write_once();

CREATE OR REPLACE TRIGGER scoring_audit_no_update BEFORE UPDATE ON scoring_audit
  FOR EACH ROW EXECUTE FUNCTION audit_log_write_once();
CREATE OR REPLACE TRIGGER scoring_audit_no_delete BEFORE DELETE ON scoring_audit
  FOR EACH ROW EXECUTE FUNCTION audit_log_write_once();
CREATE OR REPLACE TRIGGER scoring_audit_no_truncate BEFORE TRUNCATE ON scoring_audit
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_write_once();

-- Fired always: an ordinary trigger is skipped by a session in
-- session_replication_role = replica, the owner's included. The four logs'
-- older guards too (their bodies untouched).
ALTER TABLE access_log    ENABLE ALWAYS TRIGGER access_log_no_update;
ALTER TABLE access_log    ENABLE ALWAYS TRIGGER access_log_no_delete;
ALTER TABLE access_log    ENABLE ALWAYS TRIGGER access_log_no_truncate;
ALTER TABLE scoring_audit ENABLE ALWAYS TRIGGER scoring_audit_no_update;
ALTER TABLE scoring_audit ENABLE ALWAYS TRIGGER scoring_audit_no_delete;
ALTER TABLE scoring_audit ENABLE ALWAYS TRIGGER scoring_audit_no_truncate;
ALTER TABLE ball_event    ENABLE ALWAYS TRIGGER ball_event_no_update;
ALTER TABLE ball_event    ENABLE ALWAYS TRIGGER ball_event_no_delete;
ALTER TABLE recognition_audit ENABLE ALWAYS TRIGGER recognition_audit_append_only;


-- ── 2 · The retention purge (D19) ──────────────────────────────────
/**
 * Delete the access_log rows older than five years, and say so in the log.
 *
 * p_by is the account running it (the owner's account, when the lead runs it
 * by hand): access_log.person_id is NOT NULL, and a purge nobody ran is not a
 * row the log can hold. Returns how many rows went. The row it writes reads
 * resource 'access_log.purged', record_count n; everything before its own
 * occurred_at - 5 years is gone.
 *
 * Executable by the schema owner alone.
 */
CREATE OR REPLACE FUNCTION access_log_purge_expired(p_by uuid) RETURNS integer AS $$
DECLARE n integer;
BEGIN
  IF p_by IS NULL OR NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_by) THEN
    RAISE EXCEPTION 'access_log_purge_expired: name the account running the purge (an app_user id)'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;
  PERFORM set_config('scrbrd.audit_purge', 'access_log_purge_expired', true);
  DELETE FROM access_log WHERE occurred_at < now() - interval '5 years';
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('scrbrd.audit_purge', '', true);
  INSERT INTO access_log (school_id, person_id, resource, record_ids, record_count, fields, device_id)
  VALUES (NULL, p_by, 'access_log.purged', '{}', n, '{}', NULL);
  RETURN n;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 3 · Grants: nobody's ───────────────────────────────────────────
-- A trigger function is never called by name; the purge is the owner's. And
-- no role but each log's owner may ask to change a row of it: whatever any
-- role holds of UPDATE, DELETE or TRUNCATE (db/06 gave scrbrd_app UPDATE on
-- every table; a managed host's API roles get ALL) is revoked, PUBLIC's too.
DO $grants$
DECLARE f text; r text; g record;
BEGIN
  FOR g IN
    SELECT DISTINCT c.oid::regclass AS tbl,
           CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END AS who
      FROM pg_class c, aclexplode(c.relacl) a
     WHERE c.oid IN ('access_log'::regclass, 'scoring_audit'::regclass, 'ball_event'::regclass, 'recognition_audit'::regclass)
       AND a.grantee <> c.relowner AND a.privilege_type IN ('UPDATE', 'DELETE', 'TRUNCATE')
  LOOP
    EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON %s FROM %s', g.tbl, g.who);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['audit_log_write_once()', 'access_log_purge_expired(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM scrbrd_app', f);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF to_regrole(r) IS NOT NULL THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r);
      END IF;
    END LOOP;
  END LOOP;
END $grants$;


-- ── 4 · Refuse to commit a file that did not do what it says ───────
DO $check$
DECLARE t text; op text; v_n int; v text;
BEGIN
  FOREACH t IN ARRAY ARRAY['access_log', 'scoring_audit'] LOOP
    FOREACH op IN ARRAY ARRAY['update', 'delete', 'truncate'] LOOP
      SELECT count(*) INTO v_n FROM pg_trigger g
       WHERE g.tgrelid = t::regclass AND g.tgname = t || '_no_' || op AND NOT g.tgisinternal
         AND g.tgenabled = 'A'
         AND g.tgfoid = 'audit_log_write_once()'::regprocedure
         AND (g.tgtype & 2) = 2                                         -- BEFORE
         AND (g.tgtype & CASE op WHEN 'update' THEN 16 WHEN 'delete' THEN 8 ELSE 32 END) <> 0
         AND (g.tgtype & 1) = CASE op WHEN 'truncate' THEN 0 ELSE 1 END; -- per row, but TRUNCATE
      IF v_n <> 1 THEN
        RAISE EXCEPTION 'db/200: %_no_% is not an always-enabled BEFORE % trigger running audit_log_write_once()', t, op, upper(op);
      END IF;
    END LOOP;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_trigger g
   WHERE (g.tgrelid, g.tgname) IN (('ball_event'::regclass, 'ball_event_no_update'), ('ball_event'::regclass, 'ball_event_no_delete'),
                                   ('recognition_audit'::regclass, 'recognition_audit_append_only'))
     AND g.tgenabled = 'A';
  IF v_n <> 3 THEN
    RAISE EXCEPTION 'db/200: ball_event''s and recognition_audit''s guards are not all ENABLE ALWAYS (% of 3)', v_n;
  END IF;
  SELECT string_agg(DISTINCT c.relname || ':' || CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END || ':' || a.privilege_type, ', ')
    INTO v
    FROM pg_class c, aclexplode(c.relacl) a
   WHERE c.oid IN ('access_log'::regclass, 'scoring_audit'::regclass, 'ball_event'::regclass, 'recognition_audit'::regclass)
     AND a.grantee <> c.relowner AND a.privilege_type IN ('UPDATE', 'DELETE', 'TRUNCATE');
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'db/200: a role but the owner may still change a log: %', v;
  END IF;
  IF NOT (SELECT p.prosecdef AND array_to_string(p.proconfig, ',') = 'search_path=pg_catalog, public, pg_temp'
            FROM pg_proc p WHERE p.oid = 'access_log_purge_expired(uuid)'::regprocedure) THEN
    RAISE EXCEPTION 'db/200: access_log_purge_expired() is not a definer with its search_path pinned';
  END IF;
  IF has_function_privilege('scrbrd_app', 'access_log_purge_expired(uuid)', 'EXECUTE')
     OR has_function_privilege('scrbrd_app', 'audit_log_write_once()', 'EXECUTE') THEN
    RAISE EXCEPTION 'db/200: the application may call a function of this file';
  END IF;
END $check$;

RESET lock_timeout;
