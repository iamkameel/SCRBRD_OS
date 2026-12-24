-- ══════════════════════════════════════════════════════════════════
--  202 · Push to phones: the outbox the worker sends from
--        (docs/design/NOTIFICATIONS.md S3: D8, D13, D15, D19, D22), and
--        the bowling limit a ball is judged by, on the fixture's day
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel, 21 Dec 2026: "Yes" to push to phones.
--
-- A NOTICE IS PUSHED AFTER COMMIT, BY A WORKER, AS EACH RECIPIENT (D13).
-- notification_enqueue() writes one job beside a medium or high notice in the
-- same transaction; services/api/notify/worker.mjs claims it, asks the
-- notice's own policy once per person AS THAT PERSON, and sends a fixed
-- pointer. Nothing here decides who may read a notice, and nothing here
-- returns a notice's title or body: the worker never holds a word of one.
--
-- OFF UNTIL THE SERVER SAYS ON. push_delivery_switch holds one row, off when
-- this file is pasted. The API sets it at boot from PUSH_DELIVERY
-- (push_delivery(true or false)). While it is off no job is written, turning
-- it off drops what was queued, and a job is only ever claimed when it was
-- queued at or after the moment the switch last went on: turning it on never
-- releases an older notice. A notice written before this paste has no job and
-- never gets one (the trigger is on INSERT). A restart while on changes
-- nothing: what was queued is still sent.
--
-- THE JOB. (notification_id, what): 'push', and 'recall' for a notice taken
-- back after its push (D19: a data-only message that closes it on the phone).
--   due_at      when it may next be claimed: now; the next retry (1 min, 5
--               min, 30 min, 2 h, 8 h: the worker's arithmetic); or 06:00 for
--               a pupil's quiet hours.
--   claimed_*   a lease of five minutes, renewed before every person, so two
--               instances never work one job at once and a crash frees it.
--   dropped     expired, or retracted, before anything was sent (or since).
-- A recall waits while its push is being sent, so it can never be overtaken
-- by the push it takes back. A notice returned (notification_unretract(),
-- db/113) drops a recall not yet sent, and sends nothing new to anybody (D19);
-- one nobody had been sent is queued again.
--
-- PUSHING NEVER STOPS ANYTHING. A notice, the ball that raised one and the
-- disabling of an account are saved whatever happens to the push beside them:
-- this file's triggers catch their own failures and warn with a SQLSTATE.
--
-- THE ADDRESS BOOK (D8). push_candidates_for(notice): when the notice names a
-- recipient, that person's own live phones (so "your role has ended" reaches
-- somebody whose last assignment just went); otherwise push_candidates() of
-- the notice's school (db/08), unchanged. Without the phones already told,
-- which a person's signing out and in again does not make new.
-- push_candidates() itself was the application's to call, and so a signed-in
-- session's; nothing calls it but the function above, as the owner, and now
-- nothing else can.
--
-- TOKENS. Disabling an account retires its live tokens, 'signed_out' (§9: the
-- words are "every device was signed out"); accounts already disabled when
-- this is pasted likewise. push_tokens_retire_stale() retires, as 'stale', a
-- token not seen for 90 days (D15), and one is not enumerated meanwhile.
--
-- THE BOWLING LIMIT (unrelated to push; one file, one paste).
-- bowling_directive_for() reads the boy's age band today. The per-ball breach
-- watch asked it for a match that may be weeks old: a December ball synced or
-- corrected in January was judged by the band he moved into on 1 January, a
-- looser limit. bowling_directive_for(player, day) reads the band on a day,
-- and bowling_breach_watch() passes the fixture's day in Johannesburg. The
-- one-argument form is the same function on today, for the screens. A band
-- held by a correction of his date of birth (born_limits_band(), db/190)
-- still wins, as it did.
--
-- WHAT MOVES
--   + push_delivery_switch            one row: is the server sending
--   + notification_push_job           the outbox
--   + notification_enqueue()          trigger function: AFTER INSERT, and
--                                     AFTER UPDATE OF retracted_at, on notification
--   + push_delivery(boolean)          the server's setting, at boot
--   + push_job_claim(uuid, boolean)   one due job, leased
--   + push_job_renew(uuid, text, uuid)   the lease kept, or lost
--   + push_job_settle(uuid, text, uuid, timestamptz, text)   done, or again at
--   + push_candidates_for(uuid)       D8
--   + push_recall_candidates(uuid)    the phones a recall goes to
--   + push_tokens_retire_stale()      D15
--   + push_tokens_account_disabled()  trigger function, on app_user
--   + bowling_directive_for(uuid, date)
--   ~ bowling_directive_for(uuid)     db/190's, through the one above; md5-guarded
--   ~ bowling_breach_watch()          db/113's, one statement changed; md5-guarded
--   - push_candidates(uuid)           db/08's: no longer scrbrd_app's to call
-- No policy, capability, role or column of an existing table changes. Its
-- proof is db/99 §181.
--
-- WHO MAY CALL WHAT
--   scrbrd_app   push_delivery(), push_job_claim(), push_job_renew(),
--                push_job_settle(), push_candidates_for(),
--                push_recall_candidates(), push_tokens_retire_stale(): the
--                worker's, asked with nobody signed in (each refuses a session
--                that is somebody's, so no request can reach them); and
--                bowling_directive_for() in both forms, which runs as its
--                caller over player.
--   the owner    everything else, push_candidates() among it, and the two
--                tables: RLS on, no policy, no privilege for the application
--                (db/201's ledgers are the shape).
--   nobody else  never PUBLIC, nor a managed host's anon, authenticated or
--                service_role (db/157).
--
-- TO PASTE: after db/201, and after db/190, db/120, db/113, db/89 and db/85
-- (the guard refuses without them), as the schema owner (the file refuses any
-- other role), as one run (the SQL Editor's single run, or psql -1 -v
-- ON_ERROR_STOP=1 -f). It takes notification's and app_user's locks for a
-- moment to add its triggers; a paste that waits longer than ten seconds stops
-- with lock_timeout, changes nothing, and is simply run again. Safe at any
-- time, match day included. Safe to paste twice: the two replaced bodies are
-- checked by the md5 of their source, whitespace folded, and must be db/190's
-- and db/113's or this file's own, as written or without their comment lines
-- (the live databases hold them that way); the switch's row is kept as it
-- stands, and nothing a live request is reading is dropped or locked against
-- it. db/128 is not pasted again after this: its check expects the application
-- to hold push_candidates(). SCHEMA FIRST: the API of the same PR calls push_delivery() at boot;
-- its start-up check on services/api/expected-migrations.json, which lists
-- 202, refuses to run ahead of it.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
DECLARE
  h text; f text;
  -- Each as written, then without its comment lines: the earlier file's, this file's.
  want_directive CONSTANT text[] := ARRAY['f4c64d3f5f3ae452a251735798fca1f7', '283f4acc7ac375c98c19770fbe8001f5',
                                          'cf17439ecff2f8524aa4e9ed24ebccaf', 'cf17439ecff2f8524aa4e9ed24ebccaf'];
  want_watch     CONSTANT text[] := ARRAY['49c6647ef5c51be5a018f4a662a4b007', 'a578b467799e54c232c0210d7d956b9e',
                                          'cc55698178bc7a49625e0264ac751ed1', '77bd9f918b160155eabab389387ed1c2'];
BEGIN
  IF to_regclass('notification') IS NULL OR to_regclass('device_push_token') IS NULL OR to_regclass('notification_delivery') IS NULL
     OR to_regclass('notification_pref') IS NULL OR to_regclass('availability_reminder') IS NULL
     OR to_regprocedure('push_candidates(uuid)') IS NULL OR to_regprocedure('my_push_quiet_hours()') IS NULL
     OR to_regprocedure('notification_retract(uuid,text,boolean)') IS NULL OR to_regprocedure('notification_unretract(uuid)') IS NULL
     OR to_regprocedure('auth_account_disabled()') IS NULL
     OR to_regprocedure('bowling_directive_for(uuid)') IS NULL OR to_regprocedure('bowling_breach_watch()') IS NULL
     OR to_regprocedure('born_limits_band(uuid)') IS NULL OR to_regprocedure('age_band(date,date)') IS NULL
     OR to_regprocedure('sa_today()') IS NULL THEN
    RAISE EXCEPTION 'db/202 needs db/201, db/190 (the held bowling band), db/120 (the push preferences), db/113, db/89 and db/85: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'notification'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/202: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  FOREACH f IN ARRAY ARRAY['bowling_directive_for(uuid)', 'bowling_breach_watch()'] LOOP
    SELECT md5(regexp_replace(btrim(x.prosrc), '\s+', ' ', 'g')) INTO h FROM pg_proc x WHERE x.oid = f::regprocedure;
    IF h IS NULL OR NOT (h = ANY (CASE WHEN f = 'bowling_breach_watch()' THEN want_watch ELSE want_directive END)) THEN
      RAISE EXCEPTION 'db/202: % is neither the earlier file''s body nor this file''s own (md5 of its folded source %); read what changed it before pasting', f, h;
    END IF;
  END LOOP;
END $guard$;


-- ══════════════════════════════════════════════════════════════════
--  1 · The switch and the outbox
-- ══════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS push_delivery_switch (
  one        boolean     PRIMARY KEY DEFAULT true CHECK (one),
  is_on      boolean     NOT NULL DEFAULT false,
  -- When it last went on or off. A job queued before it is never claimed.
  changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO push_delivery_switch (one) VALUES (true) ON CONFLICT DO NOTHING;
COMMENT ON TABLE push_delivery_switch IS
  'db/202: whether the server sends pushes (PUSH_DELIVERY, set at boot by push_delivery()). Off: no job is written, so none is ever released later.';

CREATE TABLE IF NOT EXISTS notification_push_job (
  notification_id uuid        NOT NULL REFERENCES notification(id) ON DELETE CASCADE,
  what            text        NOT NULL DEFAULT 'push' CHECK (what IN ('push', 'recall')),
  state           text        NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'done', 'dropped')),
  queued_at       timestamptz NOT NULL DEFAULT now(),
  due_at          timestamptz NOT NULL DEFAULT now(),
  -- Runs that ended with something to try again.
  attempts        smallint    NOT NULL DEFAULT 0,
  claimed_at      timestamptz,
  claimed_by      uuid,
  -- A short code of ours, never a provider's words, a token or a person.
  last_error      text        CHECK (last_error IS NULL OR last_error ~ '^[A-Za-z0-9_]{1,60}$'),
  done_at         timestamptz,
  PRIMARY KEY (notification_id, what),
  CONSTRAINT notification_push_job_done CHECK ((state = 'queued') = (done_at IS NULL)),
  CONSTRAINT notification_push_job_claim CHECK ((claimed_at IS NULL) = (claimed_by IS NULL))
);
COMMENT ON TABLE notification_push_job IS
  'db/202: the push outbox, one row per notice to push and one per push to recall (NOTIFICATIONS.md D13, D19). Worked by services/api/notify/worker.mjs.';

-- The owner's: RLS on, no policy, no privilege (db/06's default grant revoked).
-- Only where it is not so already: both statements lock the table before they
-- look, and on a second paste a notice being written holds one lock this file
-- wants next (the trigger's) while it waits for the other.
DO $once$
BEGIN
  IF to_regclass('notification_push_job_due') IS NULL THEN
    CREATE INDEX notification_push_job_due ON notification_push_job (due_at) WHERE state = 'queued';
  END IF;
  IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'push_delivery_switch'::regclass) THEN
    ALTER TABLE push_delivery_switch ENABLE ROW LEVEL SECURITY;
  END IF;
  IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'notification_push_job'::regclass) THEN
    ALTER TABLE notification_push_job ENABLE ROW LEVEL SECURITY;
  END IF;
END $once$;
REVOKE ALL ON push_delivery_switch, notification_push_job FROM PUBLIC;
REVOKE ALL ON push_delivery_switch, notification_push_job FROM scrbrd_app;


-- ══════════════════════════════════════════════════════════════════
--  2 · A notice is queued with it; a retraction queues its recall
-- ══════════════════════════════════════════════════════════════════
-- In the notice's own transaction, so a notice rolled back is never pushed.
-- pg_notify() reaches the worker at commit and carries the id and nothing else.
-- Whatever goes wrong here, the notice (and the ball that raised it) is saved:
-- the push is given up, with a warning that says the SQLSTATE and no more. A
-- lock is waited for two seconds at most.
CREATE OR REPLACE FUNCTION notification_enqueue() RETURNS trigger AS $$
BEGIN
  IF NOT coalesce((SELECT s.is_on FROM push_delivery_switch s), false) THEN RETURN NULL; END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.urgency = 'low' OR NEW.retracted_at IS NOT NULL THEN RETURN NULL; END IF;
    INSERT INTO notification_push_job (notification_id, what) VALUES (NEW.id, 'push') ON CONFLICT DO NOTHING;
  ELSIF NEW.retracted_at IS NOT NULL AND OLD.retracted_at IS NULL THEN
    -- Only a notice that was queued can have reached a phone.
    IF NOT EXISTS (SELECT 1 FROM notification_push_job j WHERE j.notification_id = NEW.id AND j.what = 'push') THEN RETURN NULL; END IF;
    INSERT INTO notification_push_job (notification_id, what) VALUES (NEW.id, 'recall')
    ON CONFLICT (notification_id, what) DO UPDATE
      SET state = 'queued', queued_at = now(), due_at = now(), attempts = 0,
          claimed_at = NULL, claimed_by = NULL, last_error = NULL, done_at = NULL;
  ELSIF NEW.retracted_at IS NULL AND OLD.retracted_at IS NOT NULL THEN
    UPDATE notification_push_job j SET state = 'dropped', done_at = now(), last_error = 'returned', claimed_at = NULL, claimed_by = NULL
     WHERE j.notification_id = NEW.id AND j.what = 'recall' AND j.state = 'queued';
    -- Its push was dropped for the retraction, or its run ended during it, and
    -- no phone was sent it: it is still to go.
    UPDATE notification_push_job j SET state = 'queued', queued_at = now(), due_at = now(), attempts = 0, last_error = NULL, done_at = NULL
     WHERE j.notification_id = NEW.id AND j.what = 'push'
       AND ((j.state = 'dropped' AND j.last_error = 'retracted') OR (j.state = 'done' AND j.done_at >= OLD.retracted_at))
       AND NOT EXISTS (SELECT 1 FROM notification_delivery d WHERE d.notification_id = NEW.id AND d.state = 'sent');
    IF NOT FOUND THEN RETURN NULL; END IF;
  ELSE
    RETURN NULL;
  END IF;
  PERFORM pg_notify('notification_push', NEW.id::text);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'push: a notice was saved without its push (%)', SQLSTATE;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET lock_timeout = '2s';

-- Replaced in place, never dropped first: a DROP locks notification against
-- its readers too, and can deadlock with a request on a second paste.
CREATE OR REPLACE TRIGGER notification_enqueue_new AFTER INSERT ON notification
  FOR EACH ROW EXECUTE FUNCTION notification_enqueue();
CREATE OR REPLACE TRIGGER notification_enqueue_retracted AFTER UPDATE OF retracted_at ON notification
  FOR EACH ROW WHEN (OLD.retracted_at IS DISTINCT FROM NEW.retracted_at)
  EXECUTE FUNCTION notification_enqueue();


-- ══════════════════════════════════════════════════════════════════
--  3 · The worker's doors
-- ══════════════════════════════════════════════════════════════════
-- The worker asks these with nobody signed in. A request always runs as
-- somebody (withPrincipal()), so none of them answers a request.
CREATE OR REPLACE FUNCTION push_worker_only() RETURNS void AS $$
BEGIN
  IF app_user_id() IS NOT NULL THEN
    RAISE EXCEPTION 'the push outbox is the worker''s, not a person''s' USING ERRCODE = 'insufficient_privilege';
  END IF;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- What the server was started with. No change: nothing moves, so a restart
-- while on keeps its queue. Any change drops whatever is queued.
CREATE OR REPLACE FUNCTION push_delivery(p_on boolean) RETURNS boolean AS $$
BEGIN
  PERFORM push_worker_only();
  UPDATE push_delivery_switch s SET is_on = p_on, changed_at = now() WHERE s.is_on <> p_on;
  IF FOUND THEN
    UPDATE notification_push_job j SET state = 'dropped', done_at = now(), last_error = 'delivery_off', claimed_at = NULL, claimed_by = NULL
     WHERE j.state = 'queued';
  END IF;
  RETURN p_on;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The next due job, leased to p_by; high first. p_high: only a high notice,
-- so one never waits behind a long school-wide send (the worker runs both).
-- What has expired or been retracted before it was sent is dropped here.
CREATE OR REPLACE FUNCTION push_job_claim(p_by uuid, p_high boolean DEFAULT false)
RETURNS TABLE (notification_id uuid, what text, attempts smallint) AS $$
#variable_conflict use_column
DECLARE v_since timestamptz;
BEGIN
  PERFORM push_worker_only();
  SELECT s.changed_at INTO v_since FROM push_delivery_switch s WHERE s.is_on;
  IF NOT FOUND THEN RETURN; END IF;

  WITH dead AS (
    SELECT j.notification_id AS id, n.retracted_at IS NOT NULL AS retracted
      FROM notification_push_job j JOIN notification n ON n.id = j.notification_id
     WHERE j.state = 'queued' AND j.what = 'push'
       AND (j.claimed_at IS NULL OR j.claimed_at < now() - interval '5 minutes')
       AND (n.retracted_at IS NOT NULL OR n.expires_at <= now())
     FOR UPDATE OF j SKIP LOCKED)
  UPDATE notification_push_job j
     SET state = 'dropped', done_at = now(), claimed_at = NULL, claimed_by = NULL,
         last_error = CASE WHEN d.retracted THEN 'retracted' ELSE 'expired' END
    FROM dead d WHERE j.notification_id = d.id AND j.what = 'push';

  RETURN QUERY
  WITH pick AS (
    SELECT j.notification_id AS id, j.what AS w
      FROM notification_push_job j JOIN notification n ON n.id = j.notification_id
     WHERE j.state = 'queued' AND j.due_at <= now() AND j.queued_at >= v_since
       AND (j.claimed_at IS NULL OR j.claimed_at < now() - interval '5 minutes')
       AND (n.urgency = 'high' OR NOT p_high)
       AND (j.what = 'push' OR NOT EXISTS (
              SELECT 1 FROM notification_push_job p
               WHERE p.notification_id = j.notification_id AND p.what = 'push' AND p.state = 'queued'
                 AND p.claimed_at >= now() - interval '5 minutes'))
     ORDER BY n.urgency = 'high' DESC, j.due_at, j.notification_id
     LIMIT 1 FOR UPDATE OF j SKIP LOCKED)
  UPDATE notification_push_job j SET claimed_at = now(), claimed_by = p_by
    FROM pick k WHERE j.notification_id = k.id AND j.what = k.w
  RETURNING j.notification_id, j.what, j.attempts;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Still mine, still wanted, still on? Asked before each person, and it
-- renews the lease; false and the worker stops where it is.
CREATE OR REPLACE FUNCTION push_job_renew(p_id uuid, p_what text, p_by uuid) RETURNS boolean AS $$
BEGIN
  PERFORM push_worker_only();
  UPDATE notification_push_job j SET claimed_at = now()
   WHERE j.notification_id = p_id AND j.what = p_what AND j.claimed_by = p_by AND j.state = 'queued'
     AND EXISTS (SELECT 1 FROM push_delivery_switch s WHERE s.is_on);
  RETURN FOUND;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The run is over: done (no p_due), or to be claimed again at p_due, unless
-- the notice will have expired by then. p_error counts a run that failed.
CREATE OR REPLACE FUNCTION push_job_settle(p_id uuid, p_what text, p_by uuid, p_due timestamptz, p_error text) RETURNS text AS $$
DECLARE v_state text;
BEGIN
  PERFORM push_worker_only();
  UPDATE notification_push_job j
     SET state      = CASE WHEN p_due IS NULL THEN 'done' WHEN p_what = 'push' AND n.expires_at <= p_due THEN 'dropped' ELSE 'queued' END,
         done_at    = CASE WHEN p_due IS NULL OR (p_what = 'push' AND n.expires_at <= p_due) THEN now() END,
         -- Never at once: two clocks a second apart must not spin on 06:00.
         due_at     = coalesce(greatest(p_due, now() + interval '5 seconds'), j.due_at),
         attempts   = j.attempts + CASE WHEN p_error IS NULL THEN 0 ELSE 1 END,
         last_error = CASE WHEN p_due IS NOT NULL AND p_what = 'push' AND n.expires_at <= p_due THEN 'expired' ELSE p_error END,
         claimed_at = NULL, claimed_by = NULL
    FROM notification n
   WHERE n.id = j.notification_id AND j.notification_id = p_id AND j.what = p_what AND j.claimed_by = p_by AND j.state = 'queued'
  RETURNING j.state INTO v_state;
  RETURN v_state;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- D8. An address book, not a permission: every row goes back through the
-- notice's own policy as that person before anything is sent. A phone told is
-- the token, or the device, that person was told on: signing out and in again
-- makes a new registration, not a new phone. Another person's on the same
-- phone is his own to be told on.
CREATE OR REPLACE FUNCTION push_candidates_for(p_notice uuid)
RETURNS TABLE (token_id uuid, person_id uuid, token text, platform text) AS $$
#variable_conflict use_column
DECLARE v_to uuid; v_school uuid;
BEGIN
  PERFORM push_worker_only();
  SELECT n.recipient_id, n.school_id INTO v_to, v_school FROM notification n WHERE n.id = p_notice;
  IF NOT FOUND THEN RETURN; END IF;
  RETURN QUERY
  SELECT t.id, t.person_id, t.token, t.platform
    FROM device_push_token t
   WHERE t.retired_at IS NULL AND t.last_seen_at >= now() - interval '90 days'
     AND (t.person_id = v_to
          OR (v_to IS NULL AND t.id IN (SELECT c.token_id FROM push_candidates(v_school) c)))
     AND NOT EXISTS (SELECT 1 FROM notification_delivery d JOIN device_push_token was ON was.id = d.token_id
                      WHERE d.notification_id = p_notice AND d.state = 'sent' AND d.person_id = t.person_id
                        AND (was.id = t.id OR was.token = t.token OR was.device_id = t.device_id))
   ORDER BY t.person_id, t.id;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- D19. The phones that were sent the push and are still that person's, less
-- those already recalled (the worker writes "recalled <time>" beside it).
-- token_id is the registration that was told; the token is the one live now on
-- that phone, its person having signed out and in again or not.
CREATE OR REPLACE FUNCTION push_recall_candidates(p_notice uuid)
RETURNS TABLE (token_id uuid, person_id uuid, token text, platform text) AS $$
#variable_conflict use_column
BEGIN
  PERFORM push_worker_only();
  RETURN QUERY
  SELECT was.id, t.person_id, t.token, t.platform
    FROM notification_delivery d
    JOIN notification n ON n.id = d.notification_id AND n.retracted_at IS NOT NULL
    JOIN device_push_token was ON was.id = d.token_id
    JOIN device_push_token t ON t.person_id = d.person_id AND t.retired_at IS NULL
                            AND (t.id = was.id OR t.token = was.token OR t.device_id = was.device_id)
   WHERE d.notification_id = p_notice AND d.state = 'sent' AND d.detail IS NULL
   ORDER BY t.person_id, t.id;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- D15. A phone that opens the app registers again and is never here.
CREATE OR REPLACE FUNCTION push_tokens_retire_stale() RETURNS integer AS $$
DECLARE n integer;
BEGIN
  PERFORM push_worker_only();
  UPDATE device_push_token t SET retired_at = now(), retired_reason = 'stale'
   WHERE t.retired_at IS NULL AND t.last_seen_at < now() - interval '90 days';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  4 · A disabled account has no phones (NOTIFICATIONS.md §9)
-- ══════════════════════════════════════════════════════════════════
-- The account is disabled whatever happens here: a phone left live is told
-- nothing all the same, the worker asking as somebody db/85 refuses.
CREATE OR REPLACE FUNCTION push_tokens_account_disabled() RETURNS trigger AS $$
BEGIN
  UPDATE device_push_token t SET retired_at = now(), retired_reason = 'signed_out'
   WHERE t.person_id = NEW.id AND t.retired_at IS NULL;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'push: an account was disabled and its phones left as they were (%)', SQLSTATE;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET lock_timeout = '2s';

CREATE OR REPLACE TRIGGER push_tokens_account_disabled AFTER UPDATE OF active ON app_user
  FOR EACH ROW WHEN (OLD.active IS DISTINCT FROM NEW.active AND NEW.active IS NOT TRUE)
  EXECUTE FUNCTION push_tokens_account_disabled();

-- Accounts disabled before this paste. Nothing to do on a second.
UPDATE device_push_token t SET retired_at = now(), retired_reason = 'signed_out'
  FROM app_user u WHERE u.id = t.person_id AND u.active IS NOT TRUE AND t.retired_at IS NULL;


-- ══════════════════════════════════════════════════════════════════
--  5 · The bowling limit on the fixture's day
-- ══════════════════════════════════════════════════════════════════
-- db/190's directive, on a day. No day: today, never "no limit" (an age on no
-- date would read as Open).
CREATE OR REPLACE FUNCTION bowling_directive_for(p_player uuid, p_on date)
RETURNS TABLE (age_band text, pace boolean, max_overs_per_spell smallint, max_overs_per_day smallint) AS $$
  SELECT b.band AS age_band,
         (p.bowling_style IS NULL OR p.bowling_style IN ('F','M')) AS pace,
         CASE WHEN (p.bowling_style IS NULL OR p.bowling_style IN ('F','M'))
              THEN coalesce(c.max_overs_per_spell, d.max_overs_per_spell) END,
         CASE WHEN (p.bowling_style IS NULL OR p.bowling_style IN ('F','M'))
              THEN coalesce(c.max_overs_per_day, d.max_overs_per_day) END
    FROM player p
    CROSS JOIN LATERAL (SELECT coalesce(born_limits_band(p.id), age_band(p.born, coalesce(p_on, sa_today()))) AS band) b
    LEFT JOIN bowling_directive d ON d.age_band = b.band
    LEFT JOIN bowling_ceiling_open c ON c.school_id = p.school_id AND b.band = 'open'
   WHERE p.id = p_player;
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;

-- The screens' form: his limits today.
CREATE OR REPLACE FUNCTION bowling_directive_for(p_player uuid)
RETURNS TABLE (age_band text, pace boolean, max_overs_per_spell smallint, max_overs_per_day smallint) AS $$
  SELECT d.age_band, d.pace, d.max_overs_per_spell, d.max_overs_per_day
    FROM bowling_directive_for(p_player, sa_today()) d
$$ LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp;

-- db/113's, word for word but for the one statement marked db/202.
CREATE OR REPLACE FUNCTION bowling_breach_watch() RETURNS trigger AS $$
DECLARE
  d record; s record; p player%ROWTYPE;
  v_day date; v_day_overs int; v_b uuid; v_id uuid; v_words text;
BEGIN
  SELECT * INTO p FROM player WHERE id = NEW.bowler_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  -- db/202: the band he was in on the fixture's day, not on the day this ball
  -- was synced or corrected. No fixture day on record: today's, as before.
  SELECT * INTO d FROM bowling_directive_for(NEW.bowler_id,
    (SELECT (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date FROM match m WHERE m.id = NEW.match_id));
  IF d.max_overs_per_spell IS NULL AND d.max_overs_per_day IS NULL THEN RETURN NEW; END IF;

  -- The spell this ball is part of.
  SELECT * INTO s FROM bowler_spell
   WHERE match_id = NEW.match_id AND innings = NEW.innings AND bowler_id = NEW.bowler_id
   ORDER BY spell_no DESC LIMIT 1;
  IF FOUND AND d.max_overs_per_spell IS NOT NULL AND s.overs > d.max_overs_per_spell THEN
    v_words := p.full_name || ' (' || d.age_band || ') is ' || s.overs || ' overs into a spell; the directive allows '
                 || d.max_overs_per_spell || '. Take him off.';
    v_b := NULL;
    INSERT INTO bowling_breach (match_id, innings, bowler_id, school_id, kind, key, overs, allowed, age_band, bowled_on)
    VALUES (NEW.match_id, NEW.innings, NEW.bowler_id, p.school_id, 'spell', s.first_over, s.overs, d.max_overs_per_spell, d.age_band, s.bowled_on)
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_b;
    IF v_b IS NOT NULL THEN
      INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                                required_capability, is_public, subject_kind, subject_id, subject_person_id)
      VALUES (p.school_id, p.team_code, 'team', 'welfare', 'high',
              'Bowling directive exceeded', v_words,
              'player.workload.read', false, 'match', NEW.match_id, NEW.bowler_id)
      RETURNING id INTO v_id;
      UPDATE bowling_breach SET notice_id = v_id WHERE id = v_b;
    ELSE
      -- Recorded before: retracted by a correction and reached again?
      UPDATE bowling_breach SET retracted_at = NULL, overs = s.overs
       WHERE match_id = NEW.match_id AND innings = NEW.innings AND bowler_id = NEW.bowler_id
         AND kind = 'spell' AND key = s.first_over AND retracted_at IS NOT NULL
      RETURNING notice_id INTO v_id;
      IF v_id IS NOT NULL AND notification_unretract(v_id) THEN
        UPDATE notification SET body = v_words WHERE id = v_id;
      END IF;
    END IF;
  END IF;

  -- The day: every over he has bowled on the fixture's date, in any match.
  SELECT o.bowled_on, count(*) INTO v_day, v_day_overs
    FROM bowler_over o
   WHERE o.bowler_id = NEW.bowler_id
     AND o.bowled_on = (SELECT (m.starts_at AT TIME ZONE 'Africa/Johannesburg')::date FROM match m WHERE m.id = NEW.match_id)
   GROUP BY o.bowled_on;
  IF FOUND AND d.max_overs_per_day IS NOT NULL AND v_day_overs > d.max_overs_per_day THEN
    v_words := p.full_name || ' (' || d.age_band || ') has bowled ' || v_day_overs || ' overs today; the directive allows '
                 || d.max_overs_per_day || ' in a day. He does not bowl again today.';
    v_b := NULL; v_id := NULL;
    INSERT INTO bowling_breach (match_id, innings, bowler_id, school_id, kind, key, overs, allowed, age_band, bowled_on)
    VALUES (NEW.match_id, NEW.innings, NEW.bowler_id, p.school_id, 'day', 0, v_day_overs, d.max_overs_per_day, d.age_band, v_day)
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_b;
    IF v_b IS NOT NULL THEN
      INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                                required_capability, is_public, subject_kind, subject_id, subject_person_id)
      VALUES (p.school_id, p.team_code, 'team', 'welfare', 'high',
              'Bowling directive exceeded', v_words,
              'player.workload.read', false, 'match', NEW.match_id, NEW.bowler_id)
      RETURNING id INTO v_id;
      UPDATE bowling_breach SET notice_id = v_id WHERE id = v_b;
    ELSE
      UPDATE bowling_breach SET retracted_at = NULL, overs = v_day_overs
       WHERE bowler_id = NEW.bowler_id AND kind = 'day' AND bowled_on = v_day AND retracted_at IS NOT NULL
      RETURNING notice_id INTO v_id;
      IF v_id IS NOT NULL AND notification_unretract(v_id) THEN
        UPDATE notification SET body = v_words WHERE id = v_id;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  6 · Grants
-- ══════════════════════════════════════════════════════════════════
DO $grants$
DECLARE f text; r text;
  app text[] := ARRAY['push_delivery(boolean)', 'push_job_claim(uuid,boolean)', 'push_job_renew(uuid,text,uuid)',
                      'push_job_settle(uuid,text,uuid,timestamptz,text)', 'push_candidates_for(uuid)',
                      'push_recall_candidates(uuid)', 'push_tokens_retire_stale()',
                      'bowling_directive_for(uuid)', 'bowling_directive_for(uuid,date)'];
  internal text[] := ARRAY['notification_enqueue()', 'push_worker_only()', 'push_tokens_account_disabled()', 'bowling_breach_watch()',
                           'push_candidates(uuid)'];
BEGIN
  FOREACH f IN ARRAY app || internal LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM scrbrd_app', f);
  END LOOP;
  FOREACH f IN ARRAY app LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f);
  END LOOP;
  -- A managed host's API roles (Supabase grants new functions and tables to them; db/157).
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      FOREACH f IN ARRAY app || internal LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r);
      END LOOP;
      EXECUTE format('REVOKE ALL ON push_delivery_switch, notification_push_job FROM %I', r);
    END IF;
  END LOOP;
END $grants$;


-- ══════════════════════════════════════════════════════════════════
--  7 · The check: what must hold the moment this file has run
-- ══════════════════════════════════════════════════════════════════
-- db/99 §181 is the proof, with principals, on every verify paste.
DO $check$
DECLARE f text; v text; app boolean;
BEGIN
  FOREACH f IN ARRAY ARRAY['push_delivery(boolean)', 'push_job_claim(uuid,boolean)', 'push_job_renew(uuid,text,uuid)',
                           'push_job_settle(uuid,text,uuid,timestamptz,text)', 'push_candidates_for(uuid)',
                           'push_recall_candidates(uuid)', 'push_tokens_retire_stale()',
                           'bowling_directive_for(uuid)', 'bowling_directive_for(uuid,date)',
                           'notification_enqueue()', 'push_worker_only()', 'push_tokens_account_disabled()', 'bowling_breach_watch()',
                           'push_candidates(uuid)'] LOOP
    app := f NOT IN ('notification_enqueue()', 'push_worker_only()', 'push_tokens_account_disabled()', 'bowling_breach_watch()', 'push_candidates(uuid)');
    IF f <> 'push_candidates(uuid)' AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = f::regprocedure AND prosecdef = (f NOT LIKE 'bowling_directive_for%')
                      AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(proconfig, '{}'))) THEN
      RAISE EXCEPTION 'db/202: % does not run as it should, or its search_path is not pinned', f;
    END IF;
    SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') || ':' || a.privilege_type, ', ') INTO v
      FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = f::regprocedure AND a.grantee <> p.proowner
       AND NOT (app AND a.grantee = 'scrbrd_app'::regrole AND a.privilege_type = 'EXECUTE');
    IF v IS NOT NULL THEN RAISE EXCEPTION 'db/202: % grants %', f, v; END IF;
    IF app AND NOT has_function_privilege('scrbrd_app', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'db/202: the application cannot call %', f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['push_delivery_switch', 'notification_push_job'] LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = f::regclass)
       OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = f::regclass AND a.grantee <> c.relowner) THEN
      RAISE EXCEPTION 'db/202: % is reachable by somebody other than its owner', f;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM push_delivery_switch) <> 1 THEN
    RAISE EXCEPTION 'db/202: the switch is not one row';
  END IF;
  IF (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgenabled = 'O'
         AND (t.tgrelid, t.tgname::text) IN (('notification'::regclass, 'notification_enqueue_new'),
                                             ('notification'::regclass, 'notification_enqueue_retracted'),
                                             ('app_user'::regclass, 'push_tokens_account_disabled'))) <> 3 THEN
    RAISE EXCEPTION 'db/202: a trigger of this file is missing or off';
  END IF;
  -- The boy the fix is about: thirteen on 1 January 2026, fourteen a year on.
  IF age_band('2012-06-01', '2026-12-05') <> 'U13' OR age_band('2012-06-01', '2027-01-10') <> 'U14' THEN
    RAISE EXCEPTION 'db/202: a band is not read on the day it is asked for';
  END IF;
  IF position('bowling_directive_for(NEW.bowler_id,' IN (SELECT prosrc FROM pg_proc WHERE oid = 'bowling_breach_watch()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'db/202: a ball is not judged by the fixture''s day';
  END IF;
END $check$;

RESET lock_timeout;
