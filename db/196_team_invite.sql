-- ══════════════════════════════════════════════════════════════════
--  196 · Team invite links: a side's one link for its families, the
--        coach's one-tap confirm, and the flood pause
--        (docs/design/INVITE_LINKS.md, the back end)
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. INVITE_LINKS.md, on Kameel's answers of 11 Dec 2026, 14:09
-- SAST, on the board ("Accept all four as recommended"):
--   Q1  team.invite: the coach and the team manager for their own side, the
--       school admin and the director of sport for any side. Not the
--       assistant coach.
--   Q2  the coach confirms a parent only when the request came through his
--       own side's live link and names a boy now on that side. The office is
--       told. The coach cannot decline. And only for a boy with no guardian
--       yet (Kameel, 16 Dec 2026): a boy who already has a verified, live
--       guardian link is the office's to link, and the coach's tap is
--       refused `has_guardian`; the request waits for the office.
--   Q3  one link per side, ending at season end, on withdrawal, or when its
--       maker leaves.
--   Q4  the link pauses at 40 requests in 24 hours, and a bulk decline sends
--       one notice to the DSOs.
--   D3  holds: a link grants nothing by itself. It names a school and a side,
--       which a published fixture already shows, and opens sign-up with them
--       filled in. Linking to a child still needs db/174's full match, the
--       office's one tap, or (Q2) the coach's.
--
-- A LINK. team_invite: one row per link ever made, never deleted. Its token
-- is 16 random bytes in base64url (22 characters), drawn from two of core
-- Postgres's gen_random_uuid() (pg_strong_random), so it needs no extension
-- schema on a managed host. It is LIVE while: not withdrawn; today (SAST) is
-- on or before ends_on, the end of the current school season; its school is
-- not archived; and its maker still holds team.invite for its side, asked
-- again now (P2-D8, as db/174 asks its uploader): live, AT the school, not a
-- platform-wide key, a support hour or a suspended duty. A live link may be
-- PAUSED (Q4). Anything else reads ENDED. One row per side without a
-- withdrawal (team_invite_one_per_side): making a new one withdraws the old
-- in the same step, stamped `remade`, `paused` (it was paused) or
-- `maker_left` (its maker's right had lapsed). Stop this link stamps
-- `withdrawn`.
--
-- WHAT IT RECORDS. role_request.invite_id and pupil_claim.invite_id, the link
-- a request or a claim came through, set by team_invite_tag_request() and
-- team_invite_tag_claim() only when the link is live and unpaused and its
-- school is the request's (anything else is filed untagged, as an ordinary
-- request). role_request is the application's to INSERT (its own policy),
-- so a trigger keeps the column the tagging function's alone: written by
-- anybody but the table's owner, it is NULL on insert and unchanged on
-- update (db/84's frozen-column shape). follows is a count; it names nobody.
-- Never recorded: taps, addresses, devices, or anybody who did not sign in.
--
-- WHO MAY CALL WHAT (every function SECURITY DEFINER, search_path pinned,
-- REVOKE ALL FROM PUBLIC; the doors GRANT EXECUTE to scrbrd_app by name;
-- nothing to anon, authenticated or service_role, db/157):
--   team_invite_make(school, team)    a holder of team.invite for that side
--   team_invite_renew(invite)         the same: withdraw and make in one step
--   team_invite_withdraw(invite)      its maker, or the office (a school-wide
--                                     holder of team.invite at its school)
--   team_invite_resume(invite)        a paused link: its maker or the office
--   team_invite_list(school)          every holder, the sides he may hold
--   team_invite_open(token)           SIGNED OUT: (state, school name, side)
--                                     and nothing else; unknown and ended
--                                     read alike
--   team_invite_join(token)           signed in: the same, with the school's
--                                     id (public already, public_schools())
--                                     for the join form's prefill
--   team_invite_tag_request(request, token)   the request's own person
--   team_invite_tag_claim(token)              his own pupil claim
--   team_invite_follow(token)                 one follow counted
--   team_invite_requests(invite)      the coach of its side, or the office:
--                                     the parents waiting through it
--   team_invite_confirm(request, player)   Q2, the coach of the link's side
--   team_invite_decline_since(invite, since)   Q4, the office
--   team_invite_via(request)          the office's "via the U14A link" line
--
-- WHAT ELSE MOVES
--   + role_request.invite_id, pupil_claim.invite_id (nullable, ON DELETE SET
--     NULL), each with a partial index; trigger role_request_invite_frozen.
--   + capability team.invite and its five role rows (the four of Q1 and the
--     owner's derived bundle, which the row check refuses: a platform-wide
--     key makes no link). packages/policy holds the model; generate-rls's
--     ADDED_SINCE_01 names this file.
--   ~ role_request_declined_notice() (db/93): its first statement, the DSO
--     notice, is skipped for a request the bulk decline is declining (it
--     sends one notice for all). The cooldown rule after it runs for every
--     decline as before. md5-guarded (db/93's body, or this file's).
--   ~ role_request_player_declined_notice() (db/174): the same skip.
--     md5-guarded.
--   ~ the one grant door's callers (db/92 §8, db/174 §11): five by name now,
--     team_invite_confirm() the fifth. Asserted in §6.
--   + team_invite_made(assignment, player)   internal: was this child's link
--     on this assignment confirmed by the side's coach through a link?
--   + table team_invite_confirmation, the record it reads: written by
--     team_invite_confirm() alone, closed to the application.
--   ~ role_assignment_end() (db/77) and guardian_link_revoke() (db/109), as
--     db/174 left them: their last-link test leaves out a coach-confirmed
--     link (§5c). md5-guarded (db/174's body, or this file's).
-- No row is inserted, changed or deleted but the capability's. Nothing is
-- dropped.
--
-- WHAT IT DOES NOT DO. The coach never declines (Q2): he has no decline
-- door, and decide_role_request() refuses him (no user.role.assign). He
-- never touches a pupil's claim or a `player` request: his confirm is for a
-- parent's `guardian` request alone. The team manager makes links (Q1) and
-- does not confirm: Q2 names the coach. It requeues no request when a
-- coach-confirmed link is ended.
--
-- THE LAST-LINK RULE (Kameel, 11 Dec 2026, 15:41 SAST: "Coach only; and lift
-- the last-link rule for coach-confirmed links"). db/08's rule refuses ending
-- a minor's last verified guardian link; db/174 lifted it for list-made
-- links. §5c lifts it the same way for a link the coach confirmed through a
-- team link, so the office can always end one (the design's §9).
--
-- TO PASTE: after db/174 (the guard refuses without it), as the schema owner
-- (the file refuses any other role), as one run (the SQL Editor's single
-- run, or psql -1 -v ON_ERROR_STOP=1 -f). It adds a nullable column to
-- role_request and pupil_claim, which takes each table's lock for a moment;
-- a paste that waits longer than ten seconds stops with lock_timeout,
-- changes nothing, and is run again. Safe at any time. Safe to paste twice.
-- SCHEMA FIRST: the API of the same PR calls these functions, and its
-- start-up check on services/api/expected-migrations.json, which lists 196,
-- refuses to run ahead of it. Its proof is db/99 §176; its walk is
-- tools/smoke-invite.mjs. Every name in either is invented.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
DECLARE
  h text;
  f text;
  -- each function: the md5 of the body it replaces (whitespace folded), and of its own
  want CONSTANT jsonb := '{
    "role_request_declined_notice()":        ["17c70a0ade4c45c646965e3c06657f9b", "a88b6251e735628a7d9551d7ad883eff"],
    "role_request_player_declined_notice()": ["465916547e0e01765a94d78368940567", "f1139f3bb742c03d80b9d4657c4208e4"]
  }';
BEGIN
  IF to_regprocedure('role_request_grant_as(uuid,uuid,text,uuid,text)') IS NULL
     OR to_regprocedure('family_register_claim(uuid,date)') IS NULL OR to_regprocedure('family_link_ended_on(uuid,uuid)') IS NULL
     OR to_regprocedure('family_link_live(uuid,uuid)') IS NULL OR to_regprocedure('family_register_notice(uuid,text,text)') IS NULL
     OR to_regprocedure('family_register_child_words(uuid)') IS NULL
     OR to_regprocedure('declined_claim_notice(uuid,text,text,uuid)') IS NULL OR to_regprocedure('request_cooldown_open(uuid)') IS NULL
     OR to_regprocedure('pupil_claim_office(uuid)') IS NULL OR to_regprocedure('pupil_claim_log(text,uuid,uuid[])') IS NULL
     OR to_regprocedure('pupil_account_opened(uuid)') IS NULL
     OR to_regprocedure('person_is_pupil(uuid)') IS NULL OR to_regprocedure('sa_today()') IS NULL
     OR to_regprocedure('sa_date(timestamptz)') IS NULL OR to_regprocedure('app_may_grant_at(text,uuid)') IS NULL
     OR to_regprocedure('app_can(text,uuid,text,uuid,uuid)') IS NULL
     OR to_regclass('pupil_claim') IS NULL OR to_regclass('support_access') IS NULL OR to_regclass('player_departure') IS NULL
     OR to_regclass('duty_suspension') IS NULL OR to_regclass('auth_identity') IS NULL THEN
    RAISE EXCEPTION 'db/196 needs db/174 (the family list), db/180 (a boy who left), db/168 (the pupil claim), db/93, db/92, db/81 and db/22: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'role_request'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/196: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  FOR f IN SELECT key FROM jsonb_each(want) LOOP
    SELECT md5(regexp_replace(btrim(x.prosrc), '\s+', ' ', 'g')) INTO h FROM pg_proc x WHERE x.oid = to_regprocedure(f);
    IF h IS NULL OR h NOT IN (want->f->>0, want->f->>1) THEN
      RAISE EXCEPTION 'db/196: % is neither the body this file replaces nor its own (md5 of its folded source %); read what changed it before pasting', f, h;
    END IF;
  END LOOP;
END $guard$;


-- ══════════════════════════════════════════════════════════════════
--  1 · The capability (Q1)
-- ══════════════════════════════════════════════════════════════════
-- The catalogue row and one role_capability row per holder in roles.mjs
-- (generate-rls.mjs ADDED_SINCE_01; rls.test.mjs holds the list to the
-- model). superadmin's bundle is derived from every capability: it holds the
-- name, and team_invite_may_for() refuses a platform-wide assignment, so it
-- makes no link.
INSERT INTO capability (name) VALUES ('team.invite') ON CONFLICT (name) DO NOTHING;
INSERT INTO role_capability (role, capability) VALUES
  ('coach',           'team.invite'),
  ('teammanager',     'team.invite'),
  ('schooladmin',     'team.invite'),
  ('directorofsport', 'team.invite'),
  ('superadmin',      'team.invite')
ON CONFLICT DO NOTHING;


-- ══════════════════════════════════════════════════════════════════
--  2 · The table, and the two columns
-- ══════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS team_invite (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id      uuid NOT NULL REFERENCES school(id) ON DELETE CASCADE,
  team_code      text NOT NULL CHECK (team_code ~ '^[A-Z0-9]{2,8}$'),
  -- 16 random bytes, base64url, no padding. The URL carries nothing else.
  token          text NOT NULL UNIQUE CHECK (token ~ '^[A-Za-z0-9_-]{22}$'),
  -- Who made it stays on the record (no ON DELETE): an account is ended and
  -- tombstoned, never deleted from under its acts.
  made_by        uuid NOT NULL REFERENCES app_user(id),
  made_at        timestamptz NOT NULL DEFAULT now(),
  -- The current school season's last day when it was made (Q3).
  ends_on        date NOT NULL,
  withdrawn_at   timestamptz,
  withdrawn_by   uuid REFERENCES app_user(id),
  withdrawn_why  text CHECK (withdrawn_why IN ('withdrawn', 'remade', 'maker_left', 'paused')),
  -- Q4: paused by a flood; the window counts again from resumed_at.
  paused_at      timestamptz,
  resumed_at     timestamptz,
  follows        integer NOT NULL DEFAULT 0 CHECK (follows >= 0),
  CONSTRAINT team_invite_withdrawn_whole CHECK ((withdrawn_at IS NULL) = (withdrawn_by IS NULL)
                                                AND (withdrawn_at IS NULL) = (withdrawn_why IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS team_invite_one_per_side ON team_invite (school_id, team_code) WHERE withdrawn_at IS NULL;
CREATE INDEX IF NOT EXISTS team_invite_school_idx ON team_invite (school_id, made_at DESC);

COMMENT ON TABLE team_invite IS
  'db/196 (INVITE_LINKS.md, Kameel 11 Dec 2026): a side''s join link for its families. Grants nothing by itself; names the school and the side. One row per link ever made, never deleted. Functions only.';

ALTER TABLE team_invite ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON team_invite FROM PUBLIC;
REVOKE ALL ON team_invite FROM scrbrd_app;

ALTER TABLE role_request ADD COLUMN IF NOT EXISTS invite_id uuid REFERENCES team_invite(id) ON DELETE SET NULL;
ALTER TABLE pupil_claim  ADD COLUMN IF NOT EXISTS invite_id uuid REFERENCES team_invite(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS role_request_invite_idx ON role_request (invite_id, requested_at) WHERE invite_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS pupil_claim_invite_idx ON pupil_claim (invite_id, last_claim_at) WHERE invite_id IS NOT NULL;
COMMENT ON COLUMN role_request.invite_id IS
  'db/196: the team invite link this request came through, written by team_invite_tag_request() alone (the trigger role_request_invite_frozen keeps it from any other writer). NULL: an ordinary request.';
COMMENT ON COLUMN pupil_claim.invite_id IS
  'db/196: the team invite link this claim came through, written by team_invite_tag_claim() alone. NULL: an ordinary claim.';

-- The column is the tagging function's. role_request is the application's
-- to INSERT (role_request_insert) and the requester's to withdraw: written
-- by anybody but a member of the table's owner (the definers are), it is
-- NULL on insert and unchanged on update. Not a definer, on purpose: it
-- reads who is writing.
CREATE OR REPLACE FUNCTION role_request_invite_frozen() RETURNS trigger AS $$
BEGIN
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = TG_RELID), 'MEMBER') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.invite_id := NULL;
    ELSE
      NEW.invite_id := OLD.invite_id;
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION role_request_invite_frozen() FROM PUBLIC;

DROP TRIGGER IF EXISTS role_request_invite_frozen ON role_request;
CREATE TRIGGER role_request_invite_frozen
  BEFORE INSERT OR UPDATE ON role_request
  FOR EACH ROW EXECUTE FUNCTION role_request_invite_frozen();

-- The requests a bulk decline is declining, in this transaction: db/93's
-- and db/174's per-request DSO notices skip them (§5b), and one notice goes
-- for all. Nobody but the owner writes it; it is emptied by the function
-- that fills it, before it returns.
CREATE TABLE IF NOT EXISTS team_invite_quiet (
  request_id uuid NOT NULL,
  txid       bigint NOT NULL,
  PRIMARY KEY (request_id, txid)
);
COMMENT ON TABLE team_invite_quiet IS
  'db/196: the requests one bulk decline is declining, for the length of its transaction, so the per-request DSO notice is one notice. Emptied before the function returns.';
ALTER TABLE team_invite_quiet ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON team_invite_quiet FROM PUBLIC;
REVOKE ALL ON team_invite_quiet FROM scrbrd_app;

-- §5c's record of the coach's tap: one row per child and assignment that
-- team_invite_confirm() granted, written by it alone, in the grant's own
-- transaction. team_invite_made() reads nothing else: an access_log row the
-- application can write (log_restricted_read()) never lifts db/08's rule.
CREATE TABLE IF NOT EXISTS team_invite_confirmation (
  assignment_id uuid NOT NULL,
  player_id     uuid NOT NULL,
  request_id    uuid NOT NULL,
  invite_id     uuid NOT NULL,
  confirmed_by  uuid NOT NULL,
  confirmed_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (assignment_id, player_id)
);
COMMENT ON TABLE team_invite_confirmation IS
  'db/196 §5c: a guardian link the side''s coach confirmed through a team link (team_invite_confirm() writes it, nobody else). team_invite_made() reads it. Never updated or deleted.';
ALTER TABLE team_invite_confirmation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON team_invite_confirmation FROM PUBLIC;
REVOKE ALL ON team_invite_confirmation FROM scrbrd_app;


-- ══════════════════════════════════════════════════════════════════
--  3 · The questions the doors ask
-- ══════════════════════════════════════════════════════════════════
-- 16 random bytes: 14 from one v4 uuid (every byte but the version's and the
-- variant's) and 2 from another, base64url without padding.
CREATE OR REPLACE FUNCTION team_invite_new_token() RETURNS text AS $$
DECLARE a bytea := uuid_send(gen_random_uuid()); b bytea := uuid_send(gen_random_uuid());
BEGIN
  RETURN translate(rtrim(encode(substring(a FROM 1 FOR 6) || substring(a FROM 8 FOR 1) || substring(a FROM 10 FOR 7)
                                || substring(b FROM 1 FOR 2), 'base64'), '='), '+/', '-_');
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_new_token() FROM PUBLIC;

-- Q1, asked of a person now: an active account; a live assignment AT the
-- school (never a platform-wide one) whose role holds team.invite, for the
-- whole school or for this side; in its dates; not a support hour (an
-- assignment with an hour hand, or one support_access_begin() issued); not
-- suspended; about nobody in particular.
CREATE OR REPLACE FUNCTION team_invite_may_for(p_person uuid, p_school uuid, p_team text) RETURNS boolean AS $$
  SELECT p_person IS NOT NULL AND p_school IS NOT NULL AND p_team IS NOT NULL
     AND EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_person AND u.active)
     AND EXISTS (
       SELECT 1
         FROM role_assignment a
         JOIN role_capability rc ON rc.role = a.role AND rc.capability = 'team.invite'
        WHERE a.person_id = p_person AND a.school_id = p_school
          AND (a.team_code IS NULL OR a.team_code = p_team)
          AND a.active
          AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
          AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
          AND a.expires_at IS NULL
          AND a.fixture_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM support_access s WHERE s.assignment_id = a.id)
          AND NOT EXISTS (SELECT 1 FROM assignment_subject g WHERE g.assignment_id = a.id)
          AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_may_for(uuid,uuid,text) FROM PUBLIC;

-- The office, for links (Q1's "any side"): a school-wide holder of
-- team.invite at the school, as team_invite_may_for() asks it.
CREATE OR REPLACE FUNCTION team_invite_office_for(p_person uuid, p_school uuid) RETURNS boolean AS $$
  SELECT p_person IS NOT NULL AND p_school IS NOT NULL
     AND EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_person AND u.active)
     AND EXISTS (
       SELECT 1
         FROM role_assignment a
         JOIN role_capability rc ON rc.role = a.role AND rc.capability = 'team.invite'
        WHERE a.person_id = p_person AND a.school_id = p_school AND a.team_code IS NULL
          AND a.active
          AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
          AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
          AND a.expires_at IS NULL AND a.fixture_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM support_access s WHERE s.assignment_id = a.id)
          AND NOT EXISTS (SELECT 1 FROM assignment_subject g WHERE g.assignment_id = a.id)
          AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_office_for(uuid,uuid) FROM PUBLIC;

-- Q2's confirmer: the COACH of this side (a `coach` assignment at the school
-- naming this side, live as above). Not the team manager, not the office,
-- not a coach of another side.
CREATE OR REPLACE FUNCTION team_invite_coach_of(p_person uuid, p_school uuid, p_team text) RETURNS boolean AS $$
  SELECT p_person IS NOT NULL AND p_school IS NOT NULL AND p_team IS NOT NULL
     AND EXISTS (SELECT 1 FROM app_user u WHERE u.id = p_person AND u.active)
     AND EXISTS (
       SELECT 1
         FROM role_assignment a
         JOIN role_capability rc ON rc.role = a.role AND rc.capability = 'team.invite'
        WHERE a.person_id = p_person AND a.role = 'coach' AND a.school_id = p_school AND a.team_code = p_team
          AND a.active
          AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
          AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
          AND a.expires_at IS NULL AND a.fixture_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM support_access s WHERE s.assignment_id = a.id)
          AND NOT EXISTS (SELECT 1 FROM assignment_subject g WHERE g.assignment_id = a.id)
          AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_coach_of(uuid,uuid,text) FROM PUBLIC;

-- A link's state now: withdrawn · ended (its season over, its school
-- archived, or its maker's right lapsed: Q3) · paused (Q4) · live.
CREATE OR REPLACE FUNCTION team_invite_state(p_invite uuid) RETURNS text AS $$
  SELECT CASE WHEN i.withdrawn_at IS NOT NULL THEN 'withdrawn'
              WHEN i.ends_on < sa_today()
                OR NOT EXISTS (SELECT 1 FROM school s WHERE s.id = i.school_id AND s.archived_at IS NULL)
                OR NOT team_invite_may_for(i.made_by, i.school_id, i.team_code) THEN 'ended'
              WHEN i.paused_at IS NOT NULL THEN 'paused'
              ELSE 'live' END
    FROM team_invite i WHERE i.id = p_invite
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_state(uuid) FROM PUBLIC;

-- A token as typed in a URL: 22 base64url characters, or it is no link.
CREATE OR REPLACE FUNCTION team_invite_by_token(p_token text) RETURNS uuid AS $$
  SELECT i.id FROM team_invite i
   WHERE p_token ~ '^[A-Za-z0-9_-]{22}$' AND i.token = p_token
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_by_token(text) FROM PUBLIC;

-- Q4's count: requests and claims through this link in the last 24 hours,
-- or since it was last resumed, whichever is later.
CREATE OR REPLACE FUNCTION team_invite_window_count(p_invite uuid) RETURNS integer AS $$
  WITH w AS (SELECT greatest(now() - interval '24 hours', coalesce(i.resumed_at, '-infinity'::timestamptz)) AS since
               FROM team_invite i WHERE i.id = p_invite)
  SELECT ((SELECT count(*) FROM role_request q, w WHERE q.invite_id = p_invite AND q.requested_at > w.since)
        + (SELECT count(*) FROM pupil_claim c, w WHERE c.invite_id = p_invite AND c.last_claim_at > w.since))::integer
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_window_count(uuid) FROM PUBLIC;

-- The record of an act on a link: the link's id and the rows it touched,
-- never a token or an address.
CREATE OR REPLACE FUNCTION team_invite_log(p_resource text, p_school uuid, p_ids uuid[]) RETURNS void AS $$
  INSERT INTO access_log (school_id, person_id, resource, record_ids, record_count, device_id)
  VALUES (p_school, app_user_id(), p_resource, coalesce(p_ids, '{}'), coalesce(cardinality(p_ids), 0), app_device_id())
$$ LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_log(text,uuid,uuid[]) FROM PUBLIC;

-- A notice about a link: to the office (guardian.link.manage, the Requests
-- desk, as db/174's), and to the link's maker by name when p_maker is given.
-- Never public; it names no child and no asker.
CREATE OR REPLACE FUNCTION team_invite_notice(p_invite uuid, p_title text, p_body text, p_maker boolean) RETURNS void AS $$
DECLARE i team_invite%ROWTYPE;
BEGIN
  SELECT * INTO i FROM team_invite WHERE id = p_invite;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM family_register_notice(i.school_id, p_title, p_body);
  IF p_maker THEN
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, recipient_id)
    VALUES (i.school_id, i.team_code, 'team', 'system', 'medium', p_title, p_body, 'team.invite', false, 'system', i.made_by);
  END IF;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_notice(uuid,text,text,boolean) FROM PUBLIC;

-- Is this request being declined by a bulk decline, in this transaction?
CREATE OR REPLACE FUNCTION team_invite_quiet_for(p_request uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM team_invite_quiet q WHERE q.request_id = p_request AND q.txid = txid_current())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_quiet_for(uuid) FROM PUBLIC;

-- The side, as the office's words name it: "the U14A link, made 3 Dec 2026".
CREATE OR REPLACE FUNCTION team_invite_words(p_invite uuid) RETURNS text AS $$
  SELECT 'the ' || i.team_code || ' link, made ' || to_char(sa_date(i.made_at), 'FMDD FMMon YYYY')
    FROM team_invite i WHERE i.id = p_invite
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_words(uuid) FROM PUBLIC;


-- ══════════════════════════════════════════════════════════════════
--  4 · Make, renew, withdraw, resume, list
-- ══════════════════════════════════════════════════════════════════
-- Internal: withdraw the side's row that has no withdrawal (whatever its
-- state), stamped with why: `paused` if it was paused, `maker_left` if its
-- maker's right had lapsed, else p_why.
CREATE OR REPLACE FUNCTION team_invite_retire(p_school uuid, p_team text, p_why text) RETURNS uuid AS $$
DECLARE i team_invite%ROWTYPE;
BEGIN
  SELECT * INTO i FROM team_invite x WHERE x.school_id = p_school AND x.team_code = p_team AND x.withdrawn_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  UPDATE team_invite SET withdrawn_at = now(), withdrawn_by = app_user_id(),
         withdrawn_why = CASE WHEN p_why = 'withdrawn' THEN 'withdrawn'
                              WHEN NOT team_invite_may_for(i.made_by, i.school_id, i.team_code) THEN 'maker_left'
                              WHEN i.paused_at IS NOT NULL THEN 'paused'
                              ELSE p_why END
   WHERE id = i.id;
  RETURN i.id;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_retire(uuid,text,text) FROM PUBLIC;

-- Internal: the new row for a side, after the old one is retired.
CREATE OR REPLACE FUNCTION team_invite_issue(p_school uuid, p_team text) RETURNS team_invite AS $$
DECLARE i team_invite%ROWTYPE; v_ends date;
BEGIN
  SELECT s.ends_on INTO v_ends FROM season s
   WHERE s.level = 'school' AND sa_today() BETWEEN s.starts_on AND s.ends_on
   ORDER BY s.ends_on LIMIT 1;
  IF v_ends IS NULL THEN RETURN NULL; END IF;
  INSERT INTO team_invite (school_id, team_code, token, made_by, ends_on)
  VALUES (p_school, p_team, team_invite_new_token(), app_user_id(), v_ends)
  RETURNING * INTO i;
  RETURN i;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_issue(uuid,text) FROM PUBLIC;

/**
 * Make a side's link (Q1). (ok, reason, invite_id, token, ends_on):
 *   not_signed_in · not_permitted (also for a school that is no school, and
 *   a side of another school) · team_invalid (not a code the roster takes,
 *   db/09's player_team_code_known) · no_such_side (no boy and no
 *   staff of that side at the school) · no_season (no current school season
 *   to end it on) · already_live (the side has a live or paused link: its id
 *   comes back, and Make a new link is team_invite_renew()).
 * A side whose link has ended (its season, its maker) gets a new one here,
 * the old one stamped `maker_left` or `remade`.
 */
CREATE OR REPLACE FUNCTION team_invite_make(p_school uuid, p_team text)
RETURNS TABLE (ok boolean, reason text, invite_id uuid, token text, ends_on date) AS $$
DECLARE v_me uuid := app_user_id(); v_team text := upper(btrim(coalesce(p_team, ''))); i team_invite%ROWTYPE; v_old uuid;
BEGIN
  IF v_me IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in'::text, NULL::uuid, NULL::text, NULL::date; RETURN; END IF;
  -- A side's code as the roster knows it (db/09's player_team_code_known).
  IF v_team !~ '^(U(9|10|11|12|13|14|15|16|17|18|19)[A-F]?|([1-9]|1[0-9]|20)XI)$' THEN RETURN QUERY SELECT false, 'team_invalid'::text, NULL::uuid, NULL::text, NULL::date; RETURN; END IF;
  IF app_pad_scoped() OR p_school IS NULL
     OR NOT app_can('team.invite', p_school, v_team, '00000000-0000-0000-0000-000000000000'::uuid, NULL::uuid)
     OR NOT team_invite_may_for(v_me, p_school, v_team)
     OR NOT EXISTS (SELECT 1 FROM school s WHERE s.id = p_school AND s.archived_at IS NULL) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::uuid, NULL::text, NULL::date; RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM player p WHERE p.school_id = p_school AND p.team_code = v_team)
     AND NOT EXISTS (SELECT 1 FROM role_assignment a WHERE a.school_id = p_school AND a.team_code = v_team AND a.active) THEN
    RETURN QUERY SELECT false, 'no_such_side'::text, NULL::uuid, NULL::text, NULL::date; RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('team_invite:' || p_school::text || ':' || v_team, 196));
  SELECT x.id INTO v_old FROM team_invite x WHERE x.school_id = p_school AND x.team_code = v_team AND x.withdrawn_at IS NULL;
  IF v_old IS NOT NULL AND team_invite_state(v_old) IN ('live', 'paused') THEN
    RETURN QUERY SELECT false, 'already_live'::text, v_old, NULL::text, NULL::date; RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM season s WHERE s.level = 'school' AND sa_today() BETWEEN s.starts_on AND s.ends_on) THEN
    RETURN QUERY SELECT false, 'no_season'::text, NULL::uuid, NULL::text, NULL::date; RETURN;
  END IF;
  v_old := team_invite_retire(p_school, v_team, 'remade');
  i := team_invite_issue(p_school, v_team);
  PERFORM team_invite_log('team_invite.make', p_school, array_remove(ARRAY[i.id, v_old], NULL));
  RETURN QUERY SELECT true, NULL::text, i.id, i.token, i.ends_on;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_make(uuid,text) FROM PUBLIC;

/**
 * Make a new link (§2): the old one withdrawn and a new token issued in one
 * step, for anybody who may make the side's link. The old URL reads ended.
 * (ok, reason, invite_id, token, ends_on): not_signed_in · not_permitted
 * (also for an id that is no link) · already_withdrawn (a link already
 * replaced or stopped: make one instead) · no_season.
 */
CREATE OR REPLACE FUNCTION team_invite_renew(p_invite uuid)
RETURNS TABLE (ok boolean, reason text, invite_id uuid, token text, ends_on date) AS $$
DECLARE v_me uuid := app_user_id(); o team_invite%ROWTYPE; i team_invite%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in'::text, NULL::uuid, NULL::text, NULL::date; RETURN; END IF;
  SELECT * INTO o FROM team_invite x WHERE x.id = p_invite;
  IF NOT FOUND OR app_pad_scoped()
     OR NOT app_can('team.invite', o.school_id, o.team_code, '00000000-0000-0000-0000-000000000000'::uuid, NULL::uuid)
     OR NOT team_invite_may_for(v_me, o.school_id, o.team_code)
     OR NOT EXISTS (SELECT 1 FROM school s WHERE s.id = o.school_id AND s.archived_at IS NULL) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::uuid, NULL::text, NULL::date; RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('team_invite:' || o.school_id::text || ':' || o.team_code, 196));
  SELECT * INTO o FROM team_invite x WHERE x.id = p_invite FOR UPDATE;
  IF o.withdrawn_at IS NOT NULL THEN RETURN QUERY SELECT false, 'already_withdrawn'::text, NULL::uuid, NULL::text, NULL::date; RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM season s WHERE s.level = 'school' AND sa_today() BETWEEN s.starts_on AND s.ends_on) THEN
    RETURN QUERY SELECT false, 'no_season'::text, NULL::uuid, NULL::text, NULL::date; RETURN;
  END IF;
  PERFORM team_invite_retire(o.school_id, o.team_code, 'remade');
  i := team_invite_issue(o.school_id, o.team_code);
  PERFORM team_invite_log('team_invite.renew', o.school_id, ARRAY[i.id, o.id]);
  RETURN QUERY SELECT true, NULL::text, i.id, i.token, i.ends_on;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_renew(uuid) FROM PUBLIC;

/**
 * Stop this link (§2): its maker, or the office (a school-wide holder of
 * team.invite at its school). (ok, reason): not_signed_in · not_permitted
 * (also for an id that is no link) · already_withdrawn.
 */
CREATE OR REPLACE FUNCTION team_invite_withdraw(p_invite uuid)
RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE v_me uuid := app_user_id(); o team_invite%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  SELECT * INTO o FROM team_invite x WHERE x.id = p_invite FOR UPDATE;
  IF NOT FOUND OR app_pad_scoped()
     OR NOT (o.made_by = v_me AND EXISTS (SELECT 1 FROM app_user u WHERE u.id = v_me AND u.active)
             OR team_invite_office_for(v_me, o.school_id)) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  IF o.withdrawn_at IS NOT NULL THEN RETURN QUERY SELECT false, 'already_withdrawn'::text; RETURN; END IF;
  PERFORM team_invite_retire(o.school_id, o.team_code, 'withdrawn');
  PERFORM team_invite_log('team_invite.withdraw', o.school_id, ARRAY[o.id]);
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_withdraw(uuid) FROM PUBLIC;

/**
 * Resume a paused link (Q4's one tap): its maker, while he may still make
 * it, or the office. The window counts again from now. (ok, reason):
 * not_signed_in · not_permitted · not_paused (live, ended or withdrawn).
 */
CREATE OR REPLACE FUNCTION team_invite_resume(p_invite uuid)
RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE v_me uuid := app_user_id(); o team_invite%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in'::text; RETURN; END IF;
  SELECT * INTO o FROM team_invite x WHERE x.id = p_invite FOR UPDATE;
  IF NOT FOUND OR app_pad_scoped()
     OR NOT (o.made_by = v_me AND team_invite_may_for(v_me, o.school_id, o.team_code)
             OR team_invite_office_for(v_me, o.school_id)) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  IF team_invite_state(o.id) <> 'paused' THEN RETURN QUERY SELECT false, 'not_paused'::text; RETURN; END IF;
  UPDATE team_invite SET paused_at = NULL, resumed_at = now() WHERE id = o.id;
  PERFORM team_invite_log('team_invite.resume', o.school_id, ARRAY[o.id]);
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_resume(uuid) FROM PUBLIC;

/**
 * The school's links, as each holder may hold them: the office every side,
 * a coach or team manager his own. The token for a row that is not
 * withdrawn (to share again); counts, never names: requests and claims
 * through it, those still waiting, and follows. Nobody else reads a row: not
 * an assistant coach, a parent, a pad or a platform-wide key.
 */
CREATE OR REPLACE FUNCTION team_invite_list(p_school uuid)
RETURNS TABLE (id uuid, team_code text, token text, state text, made_by_name text, mine boolean, made_at timestamptz,
               ends_on date, withdrawn_at timestamptz, withdrawn_why text, paused_at timestamptz,
               requests integer, waiting integer, claims integer, follows integer) AS $$
  SELECT i.id, i.team_code, CASE WHEN i.withdrawn_at IS NULL THEN i.token END, team_invite_state(i.id), u.name,
         i.made_by = app_user_id(), i.made_at, i.ends_on, i.withdrawn_at, i.withdrawn_why, i.paused_at,
         (SELECT count(*) FROM role_request q WHERE q.invite_id = i.id)::integer,
         (SELECT count(*) FROM role_request q WHERE q.invite_id = i.id AND q.state = 'pending')::integer,
         (SELECT count(*) FROM pupil_claim c WHERE c.invite_id = i.id)::integer,
         i.follows
    FROM team_invite i
    LEFT JOIN app_user u ON u.id = i.made_by
   WHERE i.school_id = p_school AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND team_invite_may_for(app_user_id(), i.school_id, i.team_code)
   ORDER BY i.team_code, i.made_at DESC
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_list(uuid) FROM PUBLIC;


-- ══════════════════════════════════════════════════════════════════
--  5 · The token read, tagging, the confirm, the flood
-- ══════════════════════════════════════════════════════════════════
/**
 * SIGNED OUT (GET /api/join/:token): live → the school's name and the side's
 * code; paused → 'paused' and nothing; anything else (an unknown token, a
 * withdrawn or ended link, a malformed one) → 'ended' and nothing. Never a
 * coach, a crest, a fixture, a count, a child, or the school's id.
 */
CREATE OR REPLACE FUNCTION team_invite_open(p_token text)
RETURNS TABLE (state text, school_name text, team_code text) AS $$
DECLARE v_id uuid := team_invite_by_token(p_token); v_state text;
BEGIN
  v_state := coalesce(team_invite_state(v_id), 'ended');
  IF v_state = 'live' THEN
    RETURN QUERY SELECT 'live'::text, s.name, i.team_code FROM team_invite i JOIN school s ON s.id = i.school_id WHERE i.id = v_id;
    RETURN;
  END IF;
  RETURN QUERY SELECT CASE WHEN v_state = 'paused' THEN 'paused' ELSE 'ended' END, NULL::text, NULL::text;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_open(text) FROM PUBLIC;

-- Signed in (the join form's prefill): the same answer, with the school's
-- id, which public_schools() already lists beside its name.
CREATE OR REPLACE FUNCTION team_invite_join(p_token text)
RETURNS TABLE (state text, school_id uuid, school_name text, team_code text) AS $$
  SELECT o.state, CASE WHEN o.state = 'live' THEN i.school_id END, o.school_name, o.team_code
    FROM team_invite_open(p_token) o
    LEFT JOIN team_invite i ON i.id = team_invite_by_token(p_token)
   WHERE app_user_id() IS NOT NULL AND NOT app_pad_scoped()
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_join(text) FROM PUBLIC;

-- Internal, under the link's row lock, after a tag: the 40th in the window
-- pauses it, and the maker and the office are told (Q4).
CREATE OR REPLACE FUNCTION team_invite_after_tag(p_invite uuid) RETURNS void AS $$
DECLARE i team_invite%ROWTYPE;
BEGIN
  IF team_invite_window_count(p_invite) < 40 THEN RETURN; END IF;
  UPDATE team_invite SET paused_at = now() WHERE id = p_invite AND paused_at IS NULL RETURNING * INTO i;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM team_invite_notice(p_invite, 'A team link was paused',
    format('The %s link had 40 requests in a day, so it is paused. Nobody new is filed through it until it is resumed. Resume it, or make a new link, from the side''s Invite families; decline everything from it in Requests if it was shared beyond the team.',
           i.team_code), true);
  PERFORM team_invite_log('team_invite.paused', i.school_id, ARRAY[i.id]);
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_after_tag(uuid) FROM PUBLIC;

/**
 * POST /api/requests { invite }: the request just filed, tagged with the
 * link BEFORE the family list is tried, so the list's notice and the
 * office's line can name it. 'tagged' · 'paused' (the link is paused: filed
 * untagged) · 'untagged' (anything else: not the caller's own waiting
 * guardian or `player` request, already tagged, no such link, an ended one,
 * another school's). Never refuses the request itself.
 */
CREATE OR REPLACE FUNCTION team_invite_tag_request(p_request uuid, p_token text) RETURNS text AS $$
DECLARE v_me uuid := app_user_id(); v_id uuid; i team_invite%ROWTYPE; r role_request%ROWTYPE; v_state text;
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN 'untagged'; END IF;
  v_id := team_invite_by_token(p_token);
  IF v_id IS NULL THEN RETURN 'untagged'; END IF;
  SELECT * INTO i FROM team_invite x WHERE x.id = v_id FOR UPDATE;
  SELECT * INTO r FROM role_request q
   WHERE q.id = p_request AND q.person_id = v_me AND q.state = 'pending' AND q.role IN ('guardian', 'player')
     AND q.invite_id IS NULL
     FOR UPDATE;
  IF NOT FOUND OR r.school_id <> i.school_id THEN RETURN 'untagged'; END IF;
  v_state := team_invite_state(i.id);
  IF v_state = 'paused' THEN RETURN 'paused'; END IF;
  IF v_state <> 'live' THEN RETURN 'untagged'; END IF;
  UPDATE role_request SET invite_id = i.id WHERE id = r.id;
  PERFORM team_invite_log('team_invite.tag', i.school_id, ARRAY[i.id, r.id]);
  PERFORM team_invite_after_tag(i.id);
  RETURN 'tagged';
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_tag_request(uuid,text) FROM PUBLIC;

/**
 * POST /api/pupil/claim { invite }: his own claim, just sent, tagged with
 * the link. The same answers. It opens nothing: db/168 and db/169 hold
 * unchanged, and the coach's confirm never reaches a claim.
 */
CREATE OR REPLACE FUNCTION team_invite_tag_claim(p_token text) RETURNS text AS $$
DECLARE v_me uuid := app_user_id(); v_id uuid; i team_invite%ROWTYPE; c pupil_claim%ROWTYPE; v_state text;
BEGIN
  IF v_me IS NULL OR app_pad_scoped() THEN RETURN 'untagged'; END IF;
  v_id := team_invite_by_token(p_token);
  IF v_id IS NULL THEN RETURN 'untagged'; END IF;
  SELECT * INTO i FROM team_invite x WHERE x.id = v_id FOR UPDATE;
  SELECT * INTO c FROM pupil_claim x
   WHERE x.user_id = v_me AND x.state IN ('with_office', 'recognised') AND x.invite_id IS NULL
     FOR UPDATE;
  IF NOT FOUND OR c.school_id <> i.school_id THEN RETURN 'untagged'; END IF;
  v_state := team_invite_state(i.id);
  IF v_state = 'paused' THEN RETURN 'paused'; END IF;
  IF v_state <> 'live' THEN RETURN 'untagged'; END IF;
  UPDATE pupil_claim SET invite_id = i.id WHERE id = c.id;
  PERFORM team_invite_log('team_invite.tag', i.school_id, ARRAY[i.id, c.id]);
  PERFORM team_invite_after_tag(i.id);
  RETURN 'tagged';
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_tag_claim(text) FROM PUBLIC;

-- "I just want to follow matches": one follow counted on a live link. It
-- names nobody and is no request (Q4 counts requests and claims).
CREATE OR REPLACE FUNCTION team_invite_follow(p_token text) RETURNS text AS $$
DECLARE v_id uuid := team_invite_by_token(p_token);
BEGIN
  IF app_user_id() IS NULL OR app_pad_scoped() OR v_id IS NULL OR team_invite_state(v_id) <> 'live' THEN RETURN 'untagged'; END IF;
  UPDATE team_invite SET follows = follows + 1 WHERE id = v_id;
  RETURN 'counted';
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_follow(text) FROM PUBLIC;

/**
 * The parents waiting through a link: what the coach of its side (Q2) and
 * the office read beside Confirm. Each waiting `guardian` request through it:
 * who asked, the address Google verified for them (or the account's), what
 * they typed, and when. Never a pupil's claim or a `player` request. Nobody
 * else: not the team manager, another side's coach, a pad or a platform key.
 */
CREATE OR REPLACE FUNCTION team_invite_requests(p_invite uuid)
RETURNS TABLE (request_id uuid, name text, email text, note text, requested_at timestamptz) AS $$
  SELECT q.id, u.name,
         coalesce((SELECT x.email_at_link FROM auth_identity x
                    WHERE x.user_id = q.person_id AND x.provider = 'google.com' AND x.revoked_at IS NULL
                    ORDER BY x.linked_at DESC, x.id LIMIT 1), u.email),
         q.note, q.requested_at
    FROM team_invite i
    JOIN role_request q ON q.invite_id = i.id AND q.state = 'pending' AND q.role = 'guardian'
    JOIN app_user u ON u.id = q.person_id
   WHERE i.id = p_invite AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND q.person_id <> app_user_id()
     AND (team_invite_coach_of(app_user_id(), i.school_id, i.team_code) OR team_invite_office_for(app_user_id(), i.school_id))
   ORDER BY q.requested_at
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_requests(uuid) FROM PUBLIC;

/**
 * Q2: the coach's one tap. He confirms a parent's waiting `guardian`
 * request only when it came through HIS OWN SIDE'S LIVE LINK (unpaused, its
 * maker still entitled) and he picks a boy NOW ON THAT SIDE (the link's
 * school and side on the roster, not departed). The link is written through
 * the one grant door, verified by him, consent pending as always; the office
 * is told. He cannot decline: there is no such door here.
 * (ok, reason, assignment_id):
 *   not_signed_in · not_permitted (not the coach of the link's side; also
 *   for an id that is no request, and a request that is not his link's) ·
 *   not_through_link (the request came through no link, or another) ·
 *   link_not_live (withdrawn, ended, paused, or its maker gone) ·
 *   not_a_parent_request (a pupil's claim or a `player` request) ·
 *   already_decided · own_request · not_on_side (the boy is not on the
 *   link's side now) · refused (the asker is paused from asking or at the
 *   school, is a pupil's account, holds or held a link to him) ·
 *   has_guardian (Kameel, 16 Dec 2026: the boy already has a verified, live
 *   guardian link, so the office decides; the request stays pending) ·
 *   and the door's own: player_is_an_adult · player_date_of_birth_required.
 */
CREATE OR REPLACE FUNCTION team_invite_confirm(p_request uuid, p_player uuid)
RETURNS TABLE (ok boolean, reason text, assignment_id uuid) AS $$
DECLARE
  v_me  uuid := app_user_id();
  r     role_request%ROWTYPE;
  i     team_invite%ROWTYPE;
  v_ok  boolean; v_why text; v_asg uuid;
  v_who text; v_coach text;
BEGIN
  IF v_me IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in'::text, NULL::uuid; RETURN; END IF;
  SELECT * INTO r FROM role_request q WHERE q.id = p_request FOR UPDATE;
  IF NOT FOUND OR app_pad_scoped() THEN RETURN QUERY SELECT false, 'not_permitted'::text, NULL::uuid; RETURN; END IF;
  IF r.invite_id IS NULL THEN
    -- Said only to somebody who could have confirmed one at this school.
    IF EXISTS (SELECT 1 FROM team_invite x WHERE x.school_id = r.school_id AND team_invite_coach_of(v_me, x.school_id, x.team_code)) THEN
      RETURN QUERY SELECT false, 'not_through_link'::text, NULL::uuid; RETURN;
    END IF;
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::uuid; RETURN;
  END IF;
  SELECT * INTO i FROM team_invite x WHERE x.id = r.invite_id FOR UPDATE;
  IF NOT team_invite_coach_of(v_me, i.school_id, i.team_code)
     OR NOT app_can('team.invite', i.school_id, i.team_code, '00000000-0000-0000-0000-000000000000'::uuid, NULL::uuid) THEN
    IF EXISTS (SELECT 1 FROM team_invite x WHERE x.school_id = r.school_id AND team_invite_coach_of(v_me, x.school_id, x.team_code)) THEN
      RETURN QUERY SELECT false, 'not_through_link'::text, NULL::uuid; RETURN;
    END IF;
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::uuid; RETURN;
  END IF;
  IF team_invite_state(i.id) <> 'live' THEN RETURN QUERY SELECT false, 'link_not_live'::text, NULL::uuid; RETURN; END IF;
  IF r.role <> 'guardian' THEN RETURN QUERY SELECT false, 'not_a_parent_request'::text, NULL::uuid; RETURN; END IF;
  IF r.state <> 'pending' THEN RETURN QUERY SELECT false, 'already_decided'::text, NULL::uuid; RETURN; END IF;
  IF r.person_id = v_me THEN RETURN QUERY SELECT false, 'own_request'::text, NULL::uuid; RETURN; END IF;
  IF p_player IS NULL
     OR NOT EXISTS (SELECT 1 FROM player p WHERE p.id = p_player AND p.school_id = i.school_id AND p.team_code = i.team_code)
     OR EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p_player AND d.returned_on IS NULL AND d.left_on <= sa_today()) THEN
    RETURN QUERY SELECT false, 'not_on_side'::text, NULL::uuid; RETURN;
  END IF;
  -- The asker, as db/174 asks a claimant: not paused from asking, nor at the
  -- school; never a pupil's account; her own link to him not ended; not his already.
  IF request_cooldown_open(r.person_id)
     OR NOT EXISTS (SELECT 1 FROM app_user u WHERE u.id = r.person_id AND u.active)
     OR EXISTS (SELECT 1 FROM role_assignment a JOIN duty_suspension s ON s.assignment_id = a.id AND s.lifted_at IS NULL
                 WHERE a.person_id = r.person_id AND a.school_id = r.school_id AND a.active)
     OR person_is_pupil(r.person_id)
     OR family_link_ended_on(p_player, r.person_id) IS NOT NULL
     OR family_link_live(p_player, r.person_id) THEN
    RETURN QUERY SELECT false, 'refused'::text, NULL::uuid; RETURN;
  END IF;
  -- Only for a boy with no guardian yet (Kameel, 16 Dec 2026): any verified,
  -- live guardian link of his, on an active guardian role, sends the request
  -- to the office. A pending or ended link does not count.
  IF EXISTS (SELECT 1 FROM assignment_subject g
               JOIN role_assignment a ON a.id = g.assignment_id AND a.role = 'guardian' AND a.active
              WHERE g.player_id = p_player AND g.verification_state = 'verified'
                AND g.valid_from <= sa_today() AND (g.valid_until IS NULL OR g.valid_until > sa_today())) THEN
    RETURN QUERY SELECT false, 'has_guardian'::text, NULL::uuid; RETURN;
  END IF;
  SELECT d.ok, d.reason, d.assignment_id INTO v_ok, v_why, v_asg
    FROM role_request_grant_as(p_request, v_me,
           format('Confirmed by the side''s coach through %s', team_invite_words(i.id)), p_player, NULL) d;
  IF v_ok IS NOT TRUE THEN RETURN QUERY SELECT false, coalesce(v_why, 'refused'), NULL::uuid; RETURN; END IF;
  INSERT INTO team_invite_confirmation (assignment_id, player_id, request_id, invite_id, confirmed_by)
  VALUES (v_asg, p_player, r.id, i.id, v_me);
  PERFORM team_invite_log('team_invite.confirm', i.school_id, ARRAY[p_player, i.id, r.id]);
  SELECT u.name INTO v_who FROM app_user u WHERE u.id = r.person_id;
  SELECT u.name INTO v_coach FROM app_user u WHERE u.id = v_me;
  PERFORM family_register_notice(i.school_id, 'Linked by a coach through a team link',
    format('%s was linked to %s today by %s, the %s coach, through %s. Their consent waits on the terms, as always. If this is wrong, end the link on People.',
           coalesce(v_who, 'A parent'), family_register_child_words(p_player), coalesce(v_coach, 'the coach'), i.team_code,
           team_invite_words(i.id)));
  RETURN QUERY SELECT true, NULL::text, v_asg;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_confirm(uuid,uuid) FROM PUBLIC;

/**
 * Q4: "Decline everything from this link since …", the office's: every
 * waiting request through the link since p_since that the caller could
 * decline by hand (user.role.assign at the school and the right to grant its
 * role), and every pupil claim through it still with the office (with
 * guardian.link.manage). ONE no-name notice to the school's DSOs for all of
 * them; the per-request notices are skipped (§5b), and db/93's cooldown rule
 * runs for each declined parent as before. (ok, reason, requests, claims):
 * not_signed_in · not_permitted · since_required.
 */
CREATE OR REPLACE FUNCTION team_invite_decline_since(p_invite uuid, p_since timestamptz)
RETURNS TABLE (ok boolean, reason text, requests integer, claims integer) AS $$
DECLARE
  v_me uuid := app_user_id();
  NIL  uuid := '00000000-0000-0000-0000-000000000000';
  i    team_invite%ROWTYPE;
  q    record;
  v_reqs uuid[] := '{}'; v_claims uuid[] := '{}';
  v_note text;
BEGIN
  IF v_me IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in'::text, 0, 0; RETURN; END IF;
  SELECT * INTO i FROM team_invite x WHERE x.id = p_invite FOR UPDATE;
  IF NOT FOUND OR app_pad_scoped() OR NOT app_can('user.role.assign', i.school_id, '*'::text, NIL, NIL) THEN
    RETURN QUERY SELECT false, 'not_permitted'::text, 0, 0; RETURN;
  END IF;
  IF p_since IS NULL THEN RETURN QUERY SELECT false, 'since_required'::text, 0, 0; RETURN; END IF;
  v_note := left(format('Declined with everything from %s since %s', team_invite_words(i.id),
                        to_char(p_since AT TIME ZONE 'Africa/Johannesburg', 'FMDD FMMon YYYY HH24:MI')), 300);
  FOR q IN SELECT x.id, x.role FROM role_request x
            WHERE x.invite_id = i.id AND x.state = 'pending' AND x.requested_at >= p_since
            ORDER BY x.requested_at FOR UPDATE LOOP
    CONTINUE WHEN NOT app_may_grant_at(q.role, i.school_id);
    INSERT INTO team_invite_quiet (request_id, txid) VALUES (q.id, txid_current()) ON CONFLICT DO NOTHING;
    UPDATE role_request SET state = 'declined', decided_by = v_me, decided_at = now(), decided_note = v_note WHERE id = q.id;
    v_reqs := v_reqs || q.id;
  END LOOP;
  DELETE FROM team_invite_quiet WHERE txid = txid_current();
  IF pupil_claim_office(i.school_id) THEN
    FOR q IN SELECT c.id, c.user_id FROM pupil_claim c
              WHERE c.invite_id = i.id AND c.state = 'with_office' AND c.last_claim_at >= p_since
              ORDER BY c.last_claim_at LOOP
      PERFORM pg_advisory_xact_lock(hashtextextended('pupil_claim:' || q.user_id::text, 163));
      CONTINUE WHEN pupil_account_opened(q.user_id);
      UPDATE pupil_claim SET state = 'declined', decided_at = now(), decided_by = v_me
       WHERE id = q.id AND state = 'with_office';
      IF FOUND THEN v_claims := v_claims || q.id; END IF;
    END LOOP;
    IF cardinality(v_claims) > 0 THEN PERFORM pupil_claim_log('pupil_claim.declined', i.school_id, v_claims); END IF;
  END IF;
  IF cardinality(v_reqs) + cardinality(v_claims) > 0 THEN
    PERFORM declined_claim_notice(i.school_id, 'Requests from one team link were declined',
      format('%s request%s that came through one team link %s declined together by the office on %s. The office can tell you which link and who asked. If anything about it concerns you, raise a concern.',
             cardinality(v_reqs) + cardinality(v_claims),
             CASE WHEN cardinality(v_reqs) + cardinality(v_claims) = 1 THEN '' ELSE 's' END,
             CASE WHEN cardinality(v_reqs) + cardinality(v_claims) = 1 THEN 'was' ELSE 'were' END,
             to_char(sa_today(), 'FMDD FMMonth YYYY')));
  END IF;
  PERFORM team_invite_log('team_invite.decline_bulk', i.school_id, ARRAY[i.id] || v_reqs || v_claims);
  RETURN QUERY SELECT true, NULL::text, cardinality(v_reqs), cardinality(v_claims);
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_decline_since(uuid,timestamptz) FROM PUBLIC;

-- The office's line on a request (§4): "via the U14A link, made 3 Dec 2026",
-- for whoever may decide it (role_requester()'s test) or its own asker.
CREATE OR REPLACE FUNCTION team_invite_via(p_request uuid) RETURNS text AS $$
  SELECT 'via ' || team_invite_words(q.invite_id)
    FROM role_request q
   WHERE q.id = p_request AND q.invite_id IS NOT NULL AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND (q.person_id = app_user_id()
          OR (app_can('user.role.assign', q.school_id, '*'::text, '00000000-0000-0000-0000-000000000000'::uuid,
                      '00000000-0000-0000-0000-000000000000'::uuid)
              AND app_may_grant_at(q.role, q.school_id)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_via(uuid) FROM PUBLIC;


-- ══════════════════════════════════════════════════════════════════
--  5b · One DSO notice for a bulk decline (Q4)
-- ══════════════════════════════════════════════════════════════════
-- db/93's role_request_declined_notice() and db/174's
-- role_request_player_declined_notice(), each re-emitted from its body in
-- place with one edit: the first statement, the per-request DSO notice, is
-- skipped for a request team_invite_decline_since() is declining in this
-- transaction (team_invite_quiet_for()). db/93's cooldown rule, after it,
-- runs for every decline as before. Guarded in §0 by md5; checked in §6 to
-- differ by this edit alone.
DROP TABLE IF EXISTS _db196_edits;
CREATE TEMP TABLE _db196_edits (fn text, a text, a2 text, b text, b2 text);
INSERT INTO _db196_edits VALUES
  ('role_request_declined_notice()',
   '  PERFORM declined_claim_notice(NEW.school_id, ''A parent claim was declined'',',
   '  -- db/196: one notice for a bulk decline from a team link, sent by it.' || chr(10)
     || '  IF NOT team_invite_quiet_for(NEW.id) THEN' || chr(10)
     || '  PERFORM declined_claim_notice(NEW.school_id, ''A parent claim was declined'',',
   '      || ''. The office can tell you who asked. If anything about it concerns you, raise a concern.'');' || chr(10)
     || chr(10) || '  -- One writer per person',
   '      || ''. The office can tell you who asked. If anything about it concerns you, raise a concern.'');' || chr(10)
     || '  END IF;' || chr(10)
     || chr(10) || '  -- One writer per person'),
  ('role_request_player_declined_notice()',
   '  PERFORM declined_claim_notice(NEW.school_id, ''A pupil claim was declined'',',
   '  -- db/196: one notice for a bulk decline from a team link, sent by it.' || chr(10)
     || '  IF NOT team_invite_quiet_for(NEW.id) THEN' || chr(10)
     || '  PERFORM declined_claim_notice(NEW.school_id, ''A pupil claim was declined'',',
   '      || ''. The office can tell you who asked. If anything about it concerns you, raise a concern.'');' || chr(10)
     || '  RETURN NULL;',
   '      || ''. The office can tell you who asked. If anything about it concerns you, raise a concern.'');' || chr(10)
     || '  END IF;' || chr(10)
     || '  RETURN NULL;');
DO $edits$
DECLARE e record; v_src text; v_def text;
BEGIN
  FOR e IN SELECT * FROM _db196_edits LOOP
    v_src := (SELECT prosrc FROM pg_proc WHERE oid = e.fn::regprocedure);
    CONTINUE WHEN position('team_invite_quiet_for(' IN v_src) > 0;   -- a second paste
    IF position(e.a IN v_src) = 0 OR position(e.b IN v_src) = 0 THEN
      RAISE EXCEPTION 'db/196: % does not read as the body this file edits', e.fn;
    END IF;
    v_def := replace(replace(pg_get_functiondef(e.fn::regprocedure), e.a, e.a2), e.b, e.b2);
    EXECUTE v_def;
  END LOOP;
END $edits$;


-- ══════════════════════════════════════════════════════════════════
--  5c · Ending a link the coach confirmed (Kameel, 11 Dec 2026)
-- ══════════════════════════════════════════════════════════════════
-- "Coach only; and lift the last-link rule for coach-confirmed links"
-- (Kameel, 11 Dec 2026, 15:41 SAST, on the board). db/08's last-link rule
-- refuses ending a guardian link that is a minor's only verified link;
-- db/174 §8b lifted it for a link the family list made. A link the side's
-- coach confirmed through a team link (team_invite_confirm()) may now always
-- be ended by the office too, the same way: the last-link test of each door
-- that ends a link leaves it out. Every other link keeps db/08's rule,
-- including one the office granted by hand on a request that came through a
-- link. Nothing else about ending moves: no request is requeued.
--
-- "Coach-confirmed" is asked per child, as db/174 asks "list-made": the
-- coach's tap is recorded in team_invite_confirmation (§2), which only
-- team_invite_confirm() writes, in the same transaction as the grant. An
-- access_log row proves nothing here: the application can write one
-- (log_restricted_read()) in the transaction of an office's hand grant.
CREATE OR REPLACE FUNCTION team_invite_made(p_assignment uuid, p_player uuid) RETURNS boolean AS $$
  SELECT p_assignment IS NOT NULL AND p_player IS NOT NULL AND EXISTS (
    SELECT 1 FROM team_invite_confirmation c
     WHERE c.assignment_id = p_assignment AND c.player_id = p_player)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION team_invite_made(uuid,uuid) FROM PUBLIC;

-- The two doors that end a link, re-emitted from their bodies in place as
-- db/174 left them (md5-guarded: db/174's body, or this file's), each with
-- one edit to its last-link test, and checked in §6 to differ by it alone.
-- role_assignment_end() (db/77) and guardian_link_revoke() (db/109).
DROP TABLE IF EXISTS _db196_ends;
CREATE TEMP TABLE _db196_ends (fn text, was_md5 text, mine_md5 text, a text, a2 text);
INSERT INTO _db196_ends VALUES
  ('role_assignment_end(uuid,text)', 'd168ec7fe5d37f81a751673c7fa83075', 'a2a6d33d2d4aee9ef8f0fd23ef6f4f01',
   '       AND NOT family_register_made(a.id, g.player_id)' || chr(10) || '     LIMIT 1;',
   '       AND NOT family_register_made(a.id, g.player_id)' || chr(10)
     || '       -- db/196: a link the side''s coach confirmed through a team link may always be ended (Kameel, 11 Dec 2026).' || chr(10)
     || '       AND NOT team_invite_made(a.id, g.player_id)' || chr(10) || '     LIMIT 1;'),
  ('guardian_link_revoke(uuid,text,text)', 'aa238fc2a451a4ad36e36a6c17c87c69', 'bde180f6573ffa3e451f4a80f6ddf661',
   '     AND NOT family_register_made(g.assignment_id, g.player_id) THEN',
   '     AND NOT family_register_made(g.assignment_id, g.player_id)' || chr(10)
     || '     -- db/196: a link the side''s coach confirmed through a team link may always be ended (Kameel, 11 Dec 2026).' || chr(10)
     || '     AND NOT team_invite_made(g.assignment_id, g.player_id) THEN');
DO $ends$
DECLARE e record; v_src text;
BEGIN
  FOR e IN SELECT * FROM _db196_ends LOOP
    v_src := (SELECT prosrc FROM pg_proc WHERE oid = e.fn::regprocedure);
    CONTINUE WHEN md5(v_src) = e.mine_md5;   -- a second paste
    IF md5(v_src) IS DISTINCT FROM e.was_md5 THEN
      RAISE EXCEPTION 'db/196: % is neither the body db/174 left nor this file''s (md5 %); read what changed it before pasting', e.fn, md5(v_src);
    END IF;
    IF (length(v_src) - length(replace(v_src, e.a, ''))) / length(e.a) <> 1 THEN
      RAISE EXCEPTION 'db/196: % does not hold db/174''s last-link test once', e.fn;
    END IF;
    EXECUTE replace(pg_get_functiondef(e.fn::regprocedure), e.a, e.a2);
  END LOOP;
END $ends$;


-- ══════════════════════════════════════════════════════════════════
--  6 · Who may call what, and what this file promised
-- ══════════════════════════════════════════════════════════════════
DO $grants$
DECLARE
  f text; r text;
  v_app text[] := ARRAY['team_invite_make(uuid,text)', 'team_invite_renew(uuid)', 'team_invite_withdraw(uuid)',
                        'team_invite_resume(uuid)', 'team_invite_list(uuid)', 'team_invite_open(text)',
                        'team_invite_join(text)', 'team_invite_tag_request(uuid,text)', 'team_invite_tag_claim(text)',
                        'team_invite_follow(text)', 'team_invite_requests(uuid)', 'team_invite_confirm(uuid,uuid)',
                        'team_invite_decline_since(uuid,timestamptz)', 'team_invite_via(uuid)'];
  v_all text[];
BEGIN
  v_all := v_app || ARRAY['team_invite_new_token()', 'team_invite_may_for(uuid,uuid,text)', 'team_invite_office_for(uuid,uuid)',
                          'team_invite_coach_of(uuid,uuid,text)', 'team_invite_state(uuid)', 'team_invite_by_token(text)',
                          'team_invite_window_count(uuid)', 'team_invite_log(text,uuid,uuid[])',
                          'team_invite_notice(uuid,text,text,boolean)', 'team_invite_quiet_for(uuid)', 'team_invite_words(uuid)',
                          'team_invite_retire(uuid,text,text)', 'team_invite_issue(uuid,text)', 'team_invite_after_tag(uuid)',
                          'role_request_invite_frozen()', 'team_invite_made(uuid,uuid)'];
  FOREACH f IN ARRAY v_all LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f::regprocedure);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF to_regrole(r) IS NOT NULL THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f::regprocedure, r); END IF;
    END LOOP;
  END LOOP;
  FOREACH f IN ARRAY v_app LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f::regprocedure);
  END LOOP;
END $grants$;

DO $check$
DECLARE f text; v text;
BEGIN
  -- The capability: Q1's four and the owner's derived bundle, nobody else.
  IF (SELECT string_agg(role, ',' ORDER BY role) FROM role_capability WHERE capability = 'team.invite')
       IS DISTINCT FROM 'coach,directorofsport,schooladmin,superadmin,teammanager' THEN
    RAISE EXCEPTION 'db/196: team.invite is held by %, not Q1''s four (and the owner''s bundle)',
      (SELECT string_agg(role, ',' ORDER BY role) FROM role_capability WHERE capability = 'team.invite');
  END IF;
  -- The table: functions only.
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'team_invite'::regclass)
     OR has_table_privilege('scrbrd_app', 'team_invite', 'SELECT') OR has_table_privilege('scrbrd_app', 'team_invite', 'INSERT')
     OR has_table_privilege('scrbrd_app', 'team_invite', 'UPDATE')
     OR has_table_privilege('scrbrd_app', 'team_invite_quiet', 'SELECT') OR has_table_privilege('scrbrd_app', 'team_invite_quiet', 'INSERT')
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'team_invite_confirmation'::regclass)
     OR has_table_privilege('scrbrd_app', 'team_invite_confirmation', 'SELECT,INSERT,UPDATE,DELETE')
     OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('team_invite', 'team_invite_quiet', 'team_invite_confirmation')) THEN
    RAISE EXCEPTION 'db/196: team_invite, team_invite_quiet or team_invite_confirmation is readable or writable by the application, or carries a policy';
  END IF;
  -- Every function: a pinned definer closed to PUBLIC (the frozen-column
  -- trigger alone is not a definer: it reads who is writing).
  FOR f IN SELECT unnest(ARRAY['team_invite_make(uuid,text)', 'team_invite_renew(uuid)', 'team_invite_withdraw(uuid)',
                               'team_invite_resume(uuid)', 'team_invite_list(uuid)', 'team_invite_open(text)',
                               'team_invite_join(text)', 'team_invite_tag_request(uuid,text)', 'team_invite_tag_claim(text)',
                               'team_invite_follow(text)', 'team_invite_requests(uuid)', 'team_invite_confirm(uuid,uuid)',
                               'team_invite_decline_since(uuid,timestamptz)', 'team_invite_via(uuid)',
                               'team_invite_new_token()', 'team_invite_may_for(uuid,uuid,text)', 'team_invite_office_for(uuid,uuid)',
                               'team_invite_coach_of(uuid,uuid,text)', 'team_invite_state(uuid)', 'team_invite_by_token(text)',
                               'team_invite_window_count(uuid)', 'team_invite_log(text,uuid,uuid[])',
                               'team_invite_notice(uuid,text,text,boolean)', 'team_invite_quiet_for(uuid)', 'team_invite_words(uuid)',
                               'team_invite_retire(uuid,text,text)', 'team_invite_issue(uuid,text)', 'team_invite_after_tag(uuid)',
                               'role_request_declined_notice()', 'role_request_player_declined_notice()',
                               'team_invite_made(uuid,uuid)']) LOOP
    IF NOT coalesce((SELECT x.prosecdef AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(x.proconfig, '{}'))
                       FROM pg_proc x WHERE x.oid = f::regprocedure), false) THEN
      RAISE EXCEPTION 'db/196: % is missing, not a definer, or does not pin its search_path', f;
    END IF;
    IF has_function_privilege('public', f::regprocedure, 'EXECUTE') THEN
      RAISE EXCEPTION 'db/196: PUBLIC may execute %', f;
    END IF;
  END LOOP;
  IF (SELECT x.prosecdef FROM pg_proc x WHERE x.oid = 'role_request_invite_frozen()'::regprocedure)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'role_request'::regclass AND tgname = 'role_request_invite_frozen' AND tgenabled = 'O') THEN
    RAISE EXCEPTION 'db/196: role_request_invite_frozen() is a definer, or its trigger is missing or disabled';
  END IF;
  -- The internal functions are not the application's.
  FOR f IN SELECT unnest(ARRAY['team_invite_may_for(uuid,uuid,text)', 'team_invite_state(uuid)', 'team_invite_retire(uuid,text,text)',
                               'team_invite_issue(uuid,text)', 'team_invite_notice(uuid,text,text,boolean)', 'team_invite_log(text,uuid,uuid[])',
                               'team_invite_made(uuid,uuid)']) LOOP
    IF has_function_privilege('scrbrd_app', f::regprocedure, 'EXECUTE') THEN
      RAISE EXCEPTION 'db/196: the application may call %', f;
    END IF;
  END LOOP;
  -- §5b: each trigger function, with the one edit taken back out, is the
  -- body it replaced.
  FOR f, v IN SELECT e.fn, md5(regexp_replace(btrim(replace(replace((SELECT prosrc FROM pg_proc WHERE oid = e.fn::regprocedure),
                                                                     e.a2, e.a), e.b2, e.b)), '\s+', ' ', 'g'))
                FROM _db196_edits e LOOP
    IF v IS DISTINCT FROM (CASE f WHEN 'role_request_declined_notice()' THEN '17c70a0ade4c45c646965e3c06657f9b'
                                  ELSE '465916547e0e01765a94d78368940567' END) THEN
      RAISE EXCEPTION 'db/196: % is not the body it replaced with the one edit (md5 %)', f, v;
    END IF;
  END LOOP;
  -- §5c: role_assignment_end() and guardian_link_revoke(), each with the
  -- one edit taken back out, are the bodies db/174 left.
  FOR f, v IN SELECT e.fn, md5(replace((SELECT prosrc FROM pg_proc WHERE oid = e.fn::regprocedure), e.a2, e.a)) = e.was_md5
                FROM _db196_ends e LOOP
    IF v IS DISTINCT FROM 'true' THEN
      RAISE EXCEPTION 'db/196: % is not the body db/174 left with §5c''s one edit', f;
    END IF;
  END LOOP;
  -- ONE DOOR (db/92 §8, db/174 §11, as it stands now): five callers by name.
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text) INTO v
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname = 'public' AND p.proname <> 'role_request_grant_as' AND p.proname NOT LIKE '\_%'
     AND regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~ 'role_request_grant_as\s*\(';
  IF v IS DISTINCT FROM 'decide_role_request(uuid,boolean,text,uuid,text), family_register_claim(uuid,date), '
                        'pupil_signin_after_yes(uuid,text), register_claim(uuid), team_invite_confirm(uuid,uuid)' THEN
    RAISE EXCEPTION 'db/196: role_request_grant_as() is called by %, not by the five named callers alone', v;
  END IF;
  IF has_function_privilege('scrbrd_app', 'role_request_grant_as(uuid,uuid,text,uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'db/196: the application may call role_request_grant_as()';
  END IF;
  -- The two triggers keep their names and stay enabled.
  IF (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'role_request'::regclass AND tgenabled = 'O'
         AND tgname IN ('role_request_declined_notice', 'role_request_player_declined_notice')) <> 2 THEN
    RAISE EXCEPTION 'db/196: a declined-notice trigger on role_request is missing or disabled';
  END IF;
  -- A token is 22 characters of base64url.
  IF team_invite_new_token() !~ '^[A-Za-z0-9_-]{22}$' THEN
    RAISE EXCEPTION 'db/196: team_invite_new_token() does not make a 22-character base64url token';
  END IF;
END $check$;

DROP TABLE IF EXISTS _db196_edits;
DROP TABLE IF EXISTS _db196_ends;
RESET lock_timeout;
