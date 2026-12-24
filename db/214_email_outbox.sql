-- ══════════════════════════════════════════════════════════════════
--  214 · Notices by email: who is sent one, once, and how it is stopped
--        (docs/design/NOTIFICATIONS.md §5.3; docs/pilot/PILOT_PLAN.md)
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Beside db/202's outbox, not in it: a push goes to a phone the
-- moment it can, an email goes to a person and carries everything she has
-- waiting. The two share the question they ask (the notice's own policy, as
-- that person, and services/api/notify/push-decision.mjs), not the queue.
--
-- OFF UNTIL THE SERVER SAYS ON. email_delivery_switch is off when this is
-- pasted; the API sets it at boot, on only when Postmark's settings are all
-- there. Off, nothing is queued, and turning it off drops what was waiting.
--
-- WHO. The people push_candidates() would name for the notice's school, or the
-- one person it names; then only those with an address that is PROVEN theirs:
-- the one Google vouched for when they signed in with it (auth_identity), or
-- the account's own once they confirmed it (below). email_address_of() is the
-- one place that is asked. An address an office typed is otherwise written to
-- for one thing: the link that confirms it, when its owner asks. Never a pupil,
-- unless he is known to be eighteen (email_may_have()). Never about a
-- safeguarding notice, whoever would read it.
--
-- WHEN. An ordinary notice waits 15 minutes, so that one read in the app, or
-- taken back, is not sent at all and a burst is one email. After an email, the
-- next ordinary one is 12 hours away at the soonest. A high notice goes at
-- once. So does one about a match soon (Kameel, 24 Dec: "never late for a
-- match"), after five minutes, so that three changes in a row are one email:
-- the match starts within 36 hours and has not begun, or did until it was moved
-- (email_match_soon()). The match is asked, not the urgency: db/133's notices of
-- a postponement are "medium". A result, or a match under way, is ordinary.
-- Whatever goes takes everything that person has waiting with it. Nothing older
-- than three days is ever sent.
--
-- CONFIRMING. A person with no proven address asks for a link to her account's
-- own (my_email_link()): 32 random bytes the API makes and this keeps as a
-- hash, for an hour, once, for that account at that address as it was. Three a
-- day, to one account or to one address. Opening it changes nothing; the button
-- on its page does (email_confirm()): the address is proven for that account
-- alone, its emails are on, and nobody is signed in. An address that bounced
-- or complained cannot be confirmed.
--
-- ONCE. A notice is marked sent for a person BEFORE the email leaves
-- (email_take()) and given back only when it certainly did not. A server that
-- dies in between has sent one email or none, never two.
--
-- STOPPING. email_person.stop_token is the link at the foot of her email: it
-- stops one person's email and answers yes or no. An address that bounces or
-- complains is remembered by its hash, is never used again, and she is told
-- by a notice in the app.
--
-- WHAT MOVES
--   + email_delivery_switch, notification_email_job, email_outbox,
--     email_person, email_bad_address,
--     email_link, email_confirmed         the owner's: RLS on, no policy, no privilege
--   + notification_email_queue()          trigger function, AFTER INSERT on notification
--   + email_address_hash(text), email_address_of(uuid), email_candidates_for(uuid),
--     email_match_soon(uuid), email_may_have(uuid)
--   + email_delivery(boolean), email_fan_out(), email_claim(uuid),
--     email_waiting(uuid,uuid), email_forget(uuid,uuid,uuid[]),
--     email_hold(uuid,uuid,uuid[],timestamptz), email_take(uuid,uuid,uuid[]),
--     email_settle(uuid,uuid,text,text,timestamptz),
--     email_address_failed(text,text), email_stop(uuid), email_confirm(bytea),
--     email_link_unsent(bytea)
--                                         the server's, refused to anybody signed in
--   + my_email(), my_email_set(boolean), my_email_link(bytea)
--                                         a person's own, for Settings and Home
-- No existing table, function, policy or capability changes. Its proof is
-- db/99 §193.
--
-- TO PASTE: after db/213, as the schema owner, as one run. It locks
-- notification for a moment to add its trigger. Safe to paste twice.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regprocedure('push_worker_only()') IS NULL OR to_regprocedure('notice_may_reach(uuid,uuid)') IS NULL
     OR to_regprocedure('person_pupil_of_age(uuid)') IS NULL OR to_regprocedure('adult_by(uuid,date)') IS NULL OR to_regclass('auth_identity') IS NULL OR to_regclass('lift_offer') IS NULL THEN
    RAISE EXCEPTION 'db/214 needs db/202 and db/211: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'notification'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/214: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;


-- ── 1 · The tables ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS email_delivery_switch (
  one        boolean     PRIMARY KEY DEFAULT true CHECK (one),
  is_on      boolean     NOT NULL DEFAULT false,
  changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO email_delivery_switch (one) VALUES (true) ON CONFLICT DO NOTHING;

-- One row per notice that may be emailed, until its people are written out.
CREATE TABLE IF NOT EXISTS notification_email_job (
  notification_id uuid        PRIMARY KEY REFERENCES notification(id) ON DELETE CASCADE,
  queued_at       timestamptz NOT NULL DEFAULT now(),
  done_at         timestamptz
);
CREATE INDEX IF NOT EXISTS notification_email_job_waiting ON notification_email_job (queued_at) WHERE done_at IS NULL;

-- A person and her email: the link that stops it, and the lease of whoever is
-- writing to her now.
CREATE TABLE IF NOT EXISTS email_person (
  person_id  uuid        PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
  stop_token uuid        NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  stopped_at timestamptz,
  claimed_at timestamptz,
  claimed_by uuid,
  attempts   smallint    NOT NULL DEFAULT 0,
  retry_at   timestamptz,
  -- A code of ours, never a provider's words or an address.
  last_error text        CHECK (last_error IS NULL OR last_error ~ '^[A-Za-z0-9_]{1,60}$'),
  CONSTRAINT email_person_claim CHECK ((claimed_at IS NULL) = (claimed_by IS NULL))
);

-- One notice for one person: waiting, or sent (sent_at, in the run that took it).
CREATE TABLE IF NOT EXISTS email_outbox (
  notification_id uuid        NOT NULL REFERENCES notification(id) ON DELETE CASCADE,
  person_id       uuid        NOT NULL REFERENCES email_person(person_id) ON DELETE CASCADE,
  queued_at       timestamptz NOT NULL DEFAULT now(),
  due_at          timestamptz NOT NULL,
  sent_at         timestamptz,
  run             uuid,
  PRIMARY KEY (notification_id, person_id),
  CONSTRAINT email_outbox_sent CHECK ((sent_at IS NULL) = (run IS NULL))
);
CREATE INDEX IF NOT EXISTS email_outbox_waiting ON email_outbox (person_id) WHERE sent_at IS NULL;
CREATE INDEX IF NOT EXISTS email_outbox_last ON email_outbox (person_id, sent_at) WHERE sent_at IS NOT NULL;

-- An address that came back or complained, by its hash.
CREATE TABLE IF NOT EXISTS email_bad_address (
  person_id    uuid        NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  address_hash bytea       NOT NULL,
  reason       text        NOT NULL CHECK (reason IN ('bounced', 'complained')),
  found_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (person_id, address_hash)
);

-- A link that was sent to confirm an address: the token's hash and the
-- address's, never either of them.
CREATE TABLE IF NOT EXISTS email_link (
  token_hash   bytea       PRIMARY KEY CHECK (length(token_hash) = 32),
  person_id    uuid        NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  address_hash bytea       NOT NULL,
  asked_at     timestamptz NOT NULL DEFAULT now(),
  used_at      timestamptz
);
CREATE INDEX IF NOT EXISTS email_link_person ON email_link (person_id, asked_at);
CREATE INDEX IF NOT EXISTS email_link_address ON email_link (address_hash, asked_at);

-- The address a person has confirmed, by its hash: proven while it is still her account's.
CREATE TABLE IF NOT EXISTS email_confirmed (
  person_id    uuid        PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
  address_hash bytea       NOT NULL,
  confirmed_at timestamptz NOT NULL DEFAULT now()
);

DO $rls$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['email_delivery_switch', 'notification_email_job', 'email_person', 'email_outbox', 'email_bad_address', 'email_link', 'email_confirmed'] LOOP
    IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = t::regclass) THEN
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    END IF;
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC, scrbrd_app', t);
  END LOOP;
END $rls$;


-- ── 2 · A notice is queued with it ─────────────────────────────────
-- In the notice's own transaction. Whatever goes wrong, the notice is saved.
-- A retraction needs no trigger: every step below asks whether it stands.
CREATE OR REPLACE FUNCTION notification_email_queue() RETURNS trigger AS $$
BEGIN
  IF NEW.urgency = 'low' OR NEW.kind = 'safeguarding' OR NEW.retracted_at IS NOT NULL
     OR NOT coalesce((SELECT s.is_on FROM email_delivery_switch s), false) THEN RETURN NULL; END IF;
  INSERT INTO notification_email_job (notification_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'email: a notice was saved without its email (%)', SQLSTATE;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET lock_timeout = '2s';

CREATE OR REPLACE TRIGGER notification_email_new AFTER INSERT ON notification
  FOR EACH ROW EXECUTE FUNCTION notification_email_queue();


-- ── 3 · Whose address, and who is asked about a notice ─────────────
CREATE OR REPLACE FUNCTION email_address_hash(p_address text) RETURNS bytea AS $$
  SELECT sha256(convert_to(lower(btrim(p_address)), 'UTF8'))
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;

-- Anybody but a pupil; a pupil only when he is eighteen by a date his school
-- goes by (db/188: some count only a confirmed one).
CREATE OR REPLACE FUNCTION email_may_have(p_person uuid) RETURNS boolean AS $$
  SELECT NOT person_is_pupil(p_person)
      OR (person_pupil_of_age(p_person)
          AND NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_person AND u.player_id IS NOT NULL AND NOT adult_by(u.player_id, sa_today())))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The address to write to, or null: one Google vouched for, or the account's
-- own once she confirmed it. The account's own first, then the latest proven.
CREATE OR REPLACE FUNCTION email_address_of(p_person uuid) RETURNS text AS $$
  SELECT a.address
    FROM app_user u CROSS JOIN LATERAL (
         SELECT i.email_at_link AS address, coalesce(i.last_sign_in_at, i.linked_at) AS proven_at
           FROM auth_identity i WHERE i.user_id = u.id AND i.provider = 'google.com' AND i.revoked_at IS NULL
         UNION ALL
         SELECT u.email, c.confirmed_at FROM email_confirmed c WHERE c.person_id = u.id AND c.address_hash = email_address_hash(u.email)) a
   WHERE u.id = p_person AND u.active
     AND email_may_have(u.id)
     AND NOT EXISTS (SELECT 1 FROM email_bad_address b WHERE b.person_id = u.id AND b.address_hash = email_address_hash(a.address))
   ORDER BY lower(a.address) = lower(u.email) DESC, a.proven_at DESC, a.address
   LIMIT 1
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Whether a notice is about a match soon: it starts within 36 hours and has not
-- begun. One moved away from such a start counts too, for the people whose
-- answer (db/65) or lift (db/70) was for the old one: they are who is told.
CREATE OR REPLACE FUNCTION email_match_soon(p_notice uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM notification n JOIN match m ON m.id = n.subject_id
      CROSS JOIN LATERAL (
           SELECT m.starts_at AS at
           UNION ALL
           SELECT a.fixture_starts_at FROM match_availability a WHERE a.match_id = m.id AND a.player_id = n.subject_person_id
           UNION ALL
           SELECT o.fixture_starts_at FROM lift_offer o WHERE o.match_id = m.id AND o.driver_id = n.recipient_id AND o.state IN ('open', 'closed')) s
     WHERE n.id = p_notice AND n.subject_kind = 'match' AND m.status IN ('scheduled', 'postponed', 'abandoned')
       AND s.at > now() AND s.at <= now() + interval '36 hours')
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- An address book, as push_candidates_for() is one: whether each of them may
-- read the notice is asked as them, when the email is about to be written.
CREATE OR REPLACE FUNCTION email_candidates_for(p_notice uuid) RETURNS SETOF uuid AS $$
  SELECT u.id FROM notification n JOIN app_user u ON u.active
   WHERE n.id = p_notice AND n.kind <> 'safeguarding' AND n.urgency <> 'low'
     AND (n.recipient_id = u.id
          OR (n.recipient_id IS NULL AND EXISTS (
                SELECT 1 FROM role_assignment a
                 WHERE a.person_id = u.id AND a.active AND (a.school_id IS NULL OR a.school_id = n.school_id)
                   AND (a.valid_from IS NULL OR a.valid_from <= sa_today()) AND (a.valid_until IS NULL OR a.valid_until > sa_today()))))
     AND email_address_of(u.id) IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM email_person p WHERE p.person_id = u.id AND p.stopped_at IS NOT NULL)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 4 · The server's doors: asked with nobody signed in ────────────
-- What the server was started with. Any change drops what is waiting.
CREATE OR REPLACE FUNCTION email_delivery(p_on boolean) RETURNS boolean AS $$
BEGIN
  PERFORM push_worker_only();
  UPDATE email_delivery_switch s SET is_on = p_on, changed_at = now() WHERE s.is_on <> p_on;
  IF FOUND THEN
    DELETE FROM notification_email_job j WHERE j.done_at IS NULL;
    DELETE FROM email_outbox o WHERE o.sent_at IS NULL;
  END IF;
  RETURN p_on;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Each queued notice written out to its people. One taken back is left where
-- it is: returned within three days, it goes.
CREATE OR REPLACE FUNCTION email_fan_out() RETURNS integer AS $$
DECLARE j record; n integer := 0;
BEGIN
  PERFORM push_worker_only();
  IF NOT EXISTS (SELECT 1 FROM email_delivery_switch s WHERE s.is_on) THEN RETURN 0; END IF;
  DELETE FROM email_outbox o WHERE o.sent_at IS NULL AND o.queued_at < now() - interval '3 days';
  UPDATE notification_email_job q SET done_at = now() WHERE q.done_at IS NULL AND q.queued_at < now() - interval '3 days';
  FOR j IN
    SELECT q.notification_id AS id, x.urgency, coalesce(x.expires_at <= now(), false) AS over
      FROM notification_email_job q JOIN notification x ON x.id = q.notification_id
     WHERE q.done_at IS NULL AND x.retracted_at IS NULL
     ORDER BY x.urgency = 'high' DESC, q.queued_at LIMIT 50 FOR UPDATE OF q SKIP LOCKED
  LOOP
    IF NOT j.over THEN
      INSERT INTO email_person (person_id) SELECT c FROM email_candidates_for(j.id) c ON CONFLICT DO NOTHING;
      INSERT INTO email_outbox (notification_id, person_id, due_at)
      SELECT j.id, c, now() + CASE WHEN j.urgency = 'high' THEN interval '0' WHEN email_match_soon(j.id) THEN interval '5 minutes' ELSE interval '15 minutes' END
        FROM email_candidates_for(j.id) c ON CONFLICT DO NOTHING;
    END IF;
    UPDATE notification_email_job q SET done_at = now() WHERE q.notification_id = j.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The next person with an email due, leased to this run for five minutes; one
-- with a notice that doesn't wait the twelve hours first. p_run is new each time.
CREATE OR REPLACE FUNCTION email_claim(p_run uuid) RETURNS TABLE (person_id uuid, attempts smallint) AS $$
#variable_conflict use_column
BEGIN
  PERFORM push_worker_only();
  IF NOT EXISTS (SELECT 1 FROM email_delivery_switch s WHERE s.is_on) THEN RETURN; END IF;
  RETURN QUERY
  WITH due AS (
    SELECT o.person_id AS id, bool_or(n.urgency = 'high' OR email_match_soon(n.id)) AS at_once, min(o.due_at) AS since
      FROM email_outbox o JOIN notification n ON n.id = o.notification_id
     WHERE o.sent_at IS NULL AND o.due_at <= now() AND o.queued_at >= now() - interval '3 days'
       AND n.retracted_at IS NULL AND (n.expires_at IS NULL OR n.expires_at > now())
     GROUP BY o.person_id
  ), pick AS (
    SELECT p.person_id AS id FROM email_person p JOIN due d ON d.id = p.person_id
     WHERE p.stopped_at IS NULL AND (p.retry_at IS NULL OR p.retry_at <= now())
       AND (p.claimed_at IS NULL OR p.claimed_at < now() - interval '5 minutes')
       AND (d.at_once OR NOT EXISTS (SELECT 1 FROM email_outbox s WHERE s.person_id = p.person_id AND s.sent_at > now() - interval '12 hours'))
     ORDER BY d.at_once DESC, d.since, p.person_id LIMIT 1 FOR UPDATE OF p SKIP LOCKED)
  UPDATE email_person p SET claimed_at = now(), claimed_by = p_run FROM pick k WHERE p.person_id = k.id
  RETURNING p.person_id, p.attempts;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Everything she has waiting, due or not, to be asked about as her.
CREATE OR REPLACE FUNCTION email_waiting(p_person uuid, p_run uuid) RETURNS SETOF uuid AS $$
BEGIN
  PERFORM push_worker_only();
  RETURN QUERY
  SELECT o.notification_id FROM email_outbox o JOIN notification n ON n.id = o.notification_id
   WHERE o.person_id = p_person AND o.sent_at IS NULL AND n.retracted_at IS NULL AND (n.expires_at IS NULL OR n.expires_at > now())
     AND EXISTS (SELECT 1 FROM email_person p WHERE p.person_id = p_person AND p.claimed_by = p_run)
   ORDER BY n.published_at, n.id;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Not hers to read, already read, or switched off: gone, and no trace.
CREATE OR REPLACE FUNCTION email_forget(p_person uuid, p_run uuid, p_notices uuid[]) RETURNS void AS $$
BEGIN
  PERFORM push_worker_only();
  DELETE FROM email_outbox o WHERE o.person_id = p_person AND o.notification_id = ANY (p_notices) AND o.sent_at IS NULL
     AND EXISTS (SELECT 1 FROM email_person p WHERE p.person_id = p_person AND p.claimed_by = p_run);
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Quiet hours: not before p_until.
CREATE OR REPLACE FUNCTION email_hold(p_person uuid, p_run uuid, p_notices uuid[], p_until timestamptz) RETURNS void AS $$
BEGIN
  PERFORM push_worker_only();
  UPDATE email_outbox o SET due_at = greatest(p_until, now() + interval '5 seconds')
   WHERE o.person_id = p_person AND o.notification_id = ANY (p_notices) AND o.sent_at IS NULL
     AND EXISTS (SELECT 1 FROM email_person p WHERE p.person_id = p_person AND p.claimed_by = p_run);
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The moment before the wire. Marks what still stands as sent, and answers
-- what the email needs: no title, no kind, no child, only how many at which
-- school, and whether one is urgent or about a match soon. No row: stopped,
-- bounced, switched off, taken back, no longer this run's, or what did not wait
-- the twelve hours was not hers to be told after all and the rest still must.
CREATE OR REPLACE FUNCTION email_take(p_person uuid, p_run uuid, p_notices uuid[])
RETURNS TABLE (address text, stop_token uuid, urgent boolean, soon boolean, latest uuid, schools jsonb) AS $$
#variable_conflict use_column
DECLARE v_address text; v_stop uuid; v_ids uuid[];
BEGIN
  PERFORM push_worker_only();
  SELECT p.stop_token, email_address_of(p.person_id) INTO v_stop, v_address FROM email_person p
   WHERE p.person_id = p_person AND p.claimed_by = p_run AND p.stopped_at IS NULL
     AND EXISTS (SELECT 1 FROM email_delivery_switch s WHERE s.is_on)
     FOR UPDATE OF p;
  IF v_address IS NULL THEN
    -- No address of hers any more: nothing of this will ever go.
    DELETE FROM email_outbox o WHERE o.person_id = p_person AND o.sent_at IS NULL AND v_stop IS NOT NULL;
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM email_outbox o WHERE o.person_id = p_person AND o.sent_at > now() - interval '12 hours')
     AND NOT EXISTS (SELECT 1 FROM notification n WHERE n.id = ANY (p_notices) AND (n.urgency = 'high' OR email_match_soon(n.id))) THEN RETURN; END IF;
  WITH took AS (
    UPDATE email_outbox o SET sent_at = now(), run = p_run
      FROM notification n
     WHERE n.id = o.notification_id AND o.person_id = p_person AND o.notification_id = ANY (p_notices) AND o.sent_at IS NULL
       AND n.kind <> 'safeguarding' AND n.retracted_at IS NULL AND (n.expires_at IS NULL OR n.expires_at > now())
    RETURNING o.notification_id AS id)
  SELECT array_agg(t.id) INTO v_ids FROM took t;
  IF v_ids IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT v_address, v_stop, (SELECT bool_or(n.urgency = 'high') FROM notification n WHERE n.id = ANY (v_ids)),
         (SELECT bool_or(email_match_soon(i)) FROM unnest(v_ids) i),
         (SELECT n.id FROM notification n WHERE n.id = ANY (v_ids) ORDER BY n.published_at DESC, n.id LIMIT 1),
         (SELECT jsonb_agg(jsonb_build_object('name', g.name, 'notices', g.n) ORDER BY g.name)
            FROM (SELECT s.name, count(*) AS n FROM notification n JOIN school s ON s.id = n.school_id WHERE n.id = ANY (v_ids) GROUP BY s.id, s.name) g);
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The run is over.
--   sent        it went, or may have (it is not tried again)
--   none        nothing was sent
--   refused     certainly not sent, for this email's own sake: again at
--               p_again, counted; no p_again, given up
--   unavailable certainly not sent, for everybody's: again at p_again, not counted
CREATE OR REPLACE FUNCTION email_settle(p_person uuid, p_run uuid, p_outcome text, p_error text, p_again timestamptz) RETURNS boolean AS $$
BEGIN
  PERFORM push_worker_only();
  IF p_outcome NOT IN ('sent', 'none', 'refused', 'unavailable') THEN
    RAISE EXCEPTION 'email_settle(): no such outcome' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  UPDATE email_person p
     SET claimed_at = NULL, claimed_by = NULL, last_error = p_error, retry_at = p_again,
         attempts = CASE WHEN p_outcome = 'refused' AND p_again IS NOT NULL THEN p.attempts + 1
                         WHEN p_outcome = 'unavailable' THEN p.attempts ELSE 0 END
   WHERE p.person_id = p_person AND p.claimed_by = p_run;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_outcome = 'refused' AND p_again IS NULL THEN
    DELETE FROM email_outbox o WHERE o.person_id = p_person AND o.run = p_run;
  ELSIF p_outcome IN ('refused', 'unavailable') THEN
    UPDATE email_outbox o SET sent_at = NULL, run = NULL WHERE o.person_id = p_person AND o.run = p_run;
  END IF;
  RETURN true;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Postmark says an address came back, or was reported as spam. Never used
-- again; the person is told once, in the app. Answers how many people.
CREATE OR REPLACE FUNCTION email_address_failed(p_address text, p_reason text) RETURNS integer AS $$
DECLARE r record; v_school uuid; n integer := 0;
BEGIN
  PERFORM push_worker_only();
  -- Google's, and whoever a link to confirm it was sent for.
  FOR r IN SELECT i.user_id AS id FROM auth_identity i WHERE lower(i.email_at_link) = lower(btrim(p_address)) AND i.provider = 'google.com'
           UNION SELECT l.person_id FROM email_link l WHERE l.address_hash = email_address_hash(p_address) LOOP
    INSERT INTO email_bad_address (person_id, address_hash, reason) VALUES (r.id, email_address_hash(p_address), p_reason) ON CONFLICT DO NOTHING;
    CONTINUE WHEN NOT FOUND;
    n := n + 1;
    DELETE FROM email_outbox o WHERE o.person_id = r.id AND o.sent_at IS NULL AND email_address_of(r.id) IS NULL;
    -- A notice belongs to a school: one she is at now.
    SELECT a.school_id INTO v_school FROM role_assignment a
     WHERE a.person_id = r.id AND a.active AND a.school_id IS NOT NULL
       AND (a.valid_from IS NULL OR a.valid_from <= sa_today()) AND (a.valid_until IS NULL OR a.valid_until > sa_today())
     ORDER BY a.valid_from DESC NULLS LAST, a.id LIMIT 1;
    CONTINUE WHEN v_school IS NULL;
    INSERT INTO notification (school_id, scope_level, kind, urgency, title, body, subject_kind, recipient_id)
    VALUES (v_school, 'school', 'system', 'medium', 'Emails to you have stopped',
            CASE p_reason WHEN 'bounced' THEN 'An email SCRBRD sent you came back, so no more will go to that address.'
                          ELSE 'An email SCRBRD sent you was reported as spam, so no more will go to that address.' END
            || ' Your notices are still here, under Notices. Settings says how to get emails again.', 'system', r.id);
  END LOOP;
  RETURN n;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The link at the foot of an email. It stops that person's email and nothing else.
CREATE OR REPLACE FUNCTION email_stop(p_token uuid) RETURNS boolean AS $$
DECLARE v_person uuid;
BEGIN
  PERFORM push_worker_only();
  UPDATE email_person p SET stopped_at = coalesce(p.stopped_at, now()) WHERE p.stop_token = p_token RETURNING p.person_id INTO v_person;
  IF v_person IS NULL THEN RETURN false; END IF;
  DELETE FROM email_outbox o WHERE o.person_id = v_person AND o.sent_at IS NULL;
  RETURN true;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The button on the page a link opens. The address is proven for the account
-- the link was made for, if it is still that account's, and its emails are on:
-- the email that held the link said so. Nobody is signed in.
CREATE OR REPLACE FUNCTION email_confirm(p_token_hash bytea) RETURNS boolean AS $$
DECLARE v_person uuid; v_hash bytea;
BEGIN
  PERFORM push_worker_only();
  UPDATE email_link l SET used_at = now() FROM app_user u
   WHERE l.token_hash = p_token_hash AND l.used_at IS NULL AND l.asked_at > now() - interval '1 hour'
     AND u.id = l.person_id AND u.active AND l.address_hash = email_address_hash(u.email)
     AND email_may_have(u.id)
     AND NOT EXISTS (SELECT 1 FROM email_bad_address b WHERE b.person_id = u.id AND b.address_hash = l.address_hash)
  RETURNING l.person_id, l.address_hash INTO v_person, v_hash;
  IF v_person IS NULL THEN RETURN false; END IF;
  -- Her other links with it.
  UPDATE email_link l SET used_at = now() WHERE l.person_id = v_person AND l.used_at IS NULL;
  INSERT INTO email_confirmed (person_id, address_hash) VALUES (v_person, v_hash)
  ON CONFLICT (person_id) DO UPDATE SET address_hash = v_hash, confirmed_at = now();
  INSERT INTO email_person (person_id) VALUES (v_person) ON CONFLICT (person_id) DO UPDATE SET stopped_at = NULL;
  RETURN true;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Its email certainly did not go: the link is no link, and is not one of her three.
CREATE OR REPLACE FUNCTION email_link_unsent(p_token_hash bytea) RETURNS void AS $$
BEGIN
  PERFORM push_worker_only();
  DELETE FROM email_link l WHERE l.token_hash = p_token_hash AND l.used_at IS NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 5 · A person's own, for Settings ───────────────────────────────
-- on, off (she stopped it), no_address (none is proven hers), bounced or
-- complained. to_confirm: her account's own address, when none of hers is
-- proven and that one may be; asked_at, when a link last went to it. No row for
-- a pupil under eighteen, or on a pad.
CREATE OR REPLACE FUNCTION my_email() RETURNS TABLE (state text, address text, to_confirm text, asked_at timestamptz) AS $$
  WITH me AS (SELECT u.id, email_address_of(u.id) AS address, btrim(u.email) AS own, email_address_hash(u.email) AS own_hash
                FROM app_user u WHERE u.id = app_user_id() AND u.active),
  bad AS (SELECT b.address_hash, b.reason, b.found_at FROM me JOIN email_bad_address b ON b.person_id = me.id),
  mine AS (SELECT me.*, CASE WHEN me.address IS NULL AND me.own ~ '^[^[:space:]@<>"]+@[^[:space:]@<>"]+[.][^[:space:]@<>"]+$'
                              AND NOT EXISTS (SELECT 1 FROM bad WHERE bad.address_hash = me.own_hash) THEN me.own END AS to_confirm FROM me)
  SELECT CASE WHEN mine.address IS NOT NULL THEN CASE WHEN EXISTS (SELECT 1 FROM email_person p WHERE p.person_id = mine.id AND p.stopped_at IS NOT NULL) THEN 'off' ELSE 'on' END
              ELSE coalesce((SELECT bad.reason FROM bad
                              WHERE bad.address_hash = mine.own_hash
                                 OR EXISTS (SELECT 1 FROM auth_identity i WHERE i.user_id = mine.id AND i.revoked_at IS NULL AND email_address_hash(i.email_at_link) = bad.address_hash)
                              ORDER BY bad.found_at DESC LIMIT 1), 'no_address') END,
         mine.address, mine.to_confirm,
         (SELECT max(l.asked_at) FROM email_link l WHERE l.person_id = mine.id AND l.address_hash = mine.own_hash AND mine.to_confirm IS NOT NULL)
    FROM mine
   WHERE NOT app_pad_scoped() AND email_may_have(mine.id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- A link to confirm her account's address, by the hash of its token. made, with
-- the address to send it to; nothing (she has none to confirm); or too_many,
-- which says nothing of whose three they were.
CREATE OR REPLACE FUNCTION my_email_link(p_token_hash bytea) RETURNS TABLE (outcome text, address text) AS $$
DECLARE v_address text;
BEGIN
  -- One at a time, so that two taps at once cannot both be the third.
  PERFORM pg_advisory_xact_lock(hashtextextended('db214:email_link', 0));
  SELECT m.to_confirm INTO v_address FROM my_email() m;
  IF v_address IS NULL THEN RETURN QUERY SELECT 'nothing', NULL::text; RETURN; END IF;
  IF (SELECT count(*) FROM email_link l WHERE l.asked_at > now() - interval '1 day' AND l.person_id = app_user_id()) >= 3
     OR (SELECT count(*) FROM email_link l WHERE l.asked_at > now() - interval '1 day' AND l.address_hash = email_address_hash(v_address)) >= 3 THEN
    RETURN QUERY SELECT 'too_many', NULL::text; RETURN;
  END IF;
  INSERT INTO email_link (token_hash, person_id, address_hash) VALUES (p_token_hash, app_user_id(), email_address_hash(v_address));
  RETURN QUERY SELECT 'made', v_address;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION my_email_set(p_on boolean) RETURNS boolean AS $$
BEGIN
  IF p_on IS NULL OR NOT EXISTS (SELECT 1 FROM my_email() m WHERE m.state IN ('on', 'off')) THEN RETURN false; END IF;
  INSERT INTO email_person AS p (person_id, stopped_at) VALUES (app_user_id(), CASE WHEN NOT p_on THEN now() END)
  ON CONFLICT (person_id) DO UPDATE SET stopped_at = CASE WHEN NOT p_on THEN coalesce(p.stopped_at, now()) END;
  IF NOT p_on THEN DELETE FROM email_outbox o WHERE o.person_id = app_user_id() AND o.sent_at IS NULL; END IF;
  RETURN true;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 6 · Grants, and the check ──────────────────────────────────────
DO $grants$
DECLARE f text; r text; t text; v text;
  app text[] := ARRAY['email_delivery(boolean)', 'email_fan_out()', 'email_claim(uuid)', 'email_waiting(uuid,uuid)', 'email_forget(uuid,uuid,uuid[])',
                      'email_hold(uuid,uuid,uuid[],timestamptz)', 'email_take(uuid,uuid,uuid[])', 'email_settle(uuid,uuid,text,text,timestamptz)',
                      'email_address_failed(text,text)', 'email_stop(uuid)', 'email_confirm(bytea)', 'email_link_unsent(bytea)',
                      'my_email()', 'my_email_set(boolean)', 'my_email_link(bytea)'];
  internal text[] := ARRAY['notification_email_queue()', 'email_address_hash(text)', 'email_address_of(uuid)', 'email_candidates_for(uuid)', 'email_match_soon(uuid)', 'email_may_have(uuid)'];
  tables text[] := ARRAY['email_delivery_switch', 'notification_email_job', 'email_person', 'email_outbox', 'email_bad_address', 'email_link', 'email_confirmed'];
BEGIN
  FOREACH f IN ARRAY app || internal LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
  END LOOP;
  FOREACH f IN ARRAY app LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f); END LOOP;
  -- A managed host's API roles (db/157).
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    FOREACH f IN ARRAY app || internal LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END LOOP;
    FOREACH t IN ARRAY tables LOOP EXECUTE format('REVOKE ALL ON %I FROM %I', t, r); END LOOP;
  END LOOP;

  FOREACH f IN ARRAY app || internal LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = f::regprocedure AND prosecdef = (f <> 'email_address_hash(text)')
                      AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(proconfig, '{}'))) THEN
      RAISE EXCEPTION 'db/214: % does not run as it should, or its search_path is not pinned', f;
    END IF;
    SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC'), ', ') INTO v
      FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = f::regprocedure AND a.grantee <> p.proowner AND NOT (f = ANY (app) AND a.grantee = 'scrbrd_app'::regrole);
    IF v IS NOT NULL THEN RAISE EXCEPTION 'db/214: % may be called by %', f, v; END IF;
  END LOOP;
  FOREACH t IN ARRAY tables LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = t::regclass)
       OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = t::regclass AND a.grantee <> c.relowner) THEN
      RAISE EXCEPTION 'db/214: % is reachable by somebody other than its owner', t;
    END IF;
  END LOOP;
END $grants$;

RESET lock_timeout;
