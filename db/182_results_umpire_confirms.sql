-- ══════════════════════════════════════════════════════════════════
--  182 · The umpire confirms the result; the director of sport
--        acknowledges it (Kameel, 2 Dec 2026)
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. It amends db/114 (docs/design/OFFICIAL_RESULT.md, "Decided
-- 2 Dec 2026 (Kameel)"). Its proof is db/99 §157; its walks are
-- tools/smoke-official.mjs (group G) and the Match Centre browser walk.
--
-- KAMEEL, 2 DEC 2026, IN HIS WORDS: "Match officials will publish, school
-- director of sport will provide a confirmation of acknowledgement.
-- Publishing is still live even without the acknowledgement, director has
-- 48 hours to confirm from the completion of a fixture rubberstamping their
-- approval or querying. After the 48 hours the result will be marked as
-- pending and the director will be sent a reminder notification to approve
-- all outstanding fixtures results." Then: "Umpires confirm the result and
-- publish. Scorers score and provide the results." For the 48 hours he chose:
-- staff see Pending; the public keeps Provisional; at 48 h the director gets
-- one notice listing every outstanding result, then one each morning at 08:00
-- (Johannesburg) until all are acknowledged or queried.
--
-- WHAT CHANGES
--   1. THE UMPIRE CONFIRMS. An account appointed to the fixture as its umpire
--      (match_official, duty 'umpire', person_id the account, not withdrawn,
--      the duty not suspended) and holding a live `official` assignment that
--      reaches the fixture (the duty's linked assignment where it has one)
--      may confirm the result when match_confirmable() allows, never as a
--      hand on the log (D5). match_umpire_is(match, person) is that fact, one
--      definition, also read by db/183 (the check book). Stored as db/114's
--      confirmation row pinned to the head and the hash (D1), confirmed_as
--      'umpire'. Nothing waits for it (D10). It writes no "official" notice:
--      the result is not official yet.
--   2. THE DIRECTOR ACKNOWLEDGES OR QUERIES. The result's confirmer as db/114
--      has it (result_confirm_as(): the home school's director of sport or
--      principal for a friendly, the organiser for a competition) stamps the
--      umpire's standing row: acknowledged_by, acknowledged_at
--      (match_result_acknowledge()), or queries it with db/114's dispute (D7).
--      "Official" is now: a standing row matching the head and the hash, no
--      dispute standing, AND acknowledged — an umpire's row by its stamp, any
--      other row by being the confirmer's own act (with no umpire on SCRBRD
--      the director's confirm is confirm and acknowledge in one, as before).
--      The official notices are written at the acknowledgement. A correction
--      lapses both (D9 unchanged); an unacknowledged row was never said to be
--      official, so the sides hear nothing of its lapse (item 5 says who does).
--   1b. THE COACH WHO UMPIRES (Kameel, 2 Dec 2026, 23:35: "A team coach will
--      more than often also be the match umpire."). Either appointed umpire
--      may confirm even when he coaches one of the sides. The confirmation
--      keeps, beside his name, what else he is at the fixture —
--      match_umpire_also(): "also coach of Westville Boys' High U15A", from a
--      live coach, assistant coach or team manager assignment at either
--      school on either side's team — read by staff on the state and the
--      director's list, never on a public page. The other school's director
--      (db/114's dispute) or the other appointed umpire (as 'umpire') may
--      query it. db/107's official_conflict() still flags such an
--      appointment and still does not block it.
--   3. 48 HOURS. match_completion keeps when a match was finished (complete
--      or abandoned), stamped by trigger. A finished match not official and
--      not under review 48 hours after its completion (and within 180 days,
--      the to-confirm list's horizon), finished after this file was pasted
--      (K2 below) and with nothing of D6 in the way (F4 below) is PENDING:
--      match_official_state()
--      answers 'pending' to staff and 'provisional' to everyone else; the
--      public result is unchanged (Provisional). The director's to-confirm
--      list gives these first.
--   4. THE REMINDER. result_ack_reminders(), called by the API at boot and
--      hourly (services/api/notify/result-ack-sweep.mjs), writes to each
--      person who may acknowledge an outstanding result one notice — kind
--      `fixture`, medium, by recipient — counting them and naming each by its
--      sides and date (never a child): at the first run of each day from
--      08:00 to 20:00 Johannesburg (F2 below), at most one per reader per
--      day, until none is outstanding. Each new
--      day's notice retracts the last (superseded, saying nothing); when none
--      is outstanding the standing one is retracted the same way.
--   5. THE LAPSE OF AN UNACKNOWLEDGED CONFIRMATION (Kameel, 3 Dec 2026: "All
--      as recommended", the builder's gap 7). When a correction (or a
--      decision, or a status change: whatever moves the head or the hash)
--      lapses an umpire's confirmation before anyone acknowledged it,
--      result_umpire_lapse_notices() tells the umpire who confirmed it and
--      each person who may acknowledge it, one notice each — kind `fixture`,
--      medium, by recipient, the fixture by its sides and date, db/114's
--      words for the reason, no child's name, no ball — once per lapse (the
--      lapse is stamped once). The row keeps them (lapse_notice_ids); a later
--      lapse on the match retracts them `superseded`, saying nothing, as
--      db/114's official notice gives way to its reopening.
--   6. THE RED-TEAM'S CALLS (Fable's red-team at 6ac4a79c; Kameel, 3 Dec 2026,
--      ~07:00: "All as recommended").
--      K1 (F1) The other side's query window runs from the acknowledgement:
--         result_window_closes() — open-ended while an umpire's confirmation
--         waits for the director (a query and his withdrawal stay open), then
--         the acknowledgement plus the row's days; any other row as frozen.
--         The query, the withdrawal, the state and the list read it.
--      K2 (F3) A result finished before the paste never turns Pending and is
--         never reminded (match_completion.finished_before_paste, set by the
--         backfill alone; finished again after the paste, it counts).
--      K3 (F5) A director may clear his own query while the umpire's
--         confirmation he queried is unacknowledged ("query answered"); a
--         query of an official result is still never cleared by its disputant.
--      K4 (F6) One query per confirmation stays; the querying side is told
--         when its query is cleared (result_query_cleared_notice(): kind
--         `fixture`, sides and date, never the note or a child).
--      F2 Reminders are written only from 08:00 to 20:00 Johannesburg.
--      F4 Pending and the reminder count only results the director can act
--         on now (result_actionable()); where a blocker stands, staff read
--         its words instead.
--      F7 The coach line is kept for every confirmer (a director who coaches
--         a side, too). F8 "was official" only of a row that was. F9 the
--         acknowledgement answers not_confirmed when the row lapsed under it,
--         and cannot_acknowledge_your_own for an umpire since made director.
--         F10 the coach line reaches the result's directors, the organiser
--         and the umpires, not every scorer. V4: service_role revoked too.
--
-- WHAT CHANGES ON A LIVE DATABASE
--   table      + match_completion (backfilled for every finished match: the
--                finish on the scoring audit, else the last ball, else the
--                start; each marked finished_before_paste), RLS on, no grant:
--                written by trigger only
--              + result_ack_reminder (empty), RLS on, no grant: the sweep's ledger
--   columns    + match_result_confirmation.acknowledged_by, acknowledged_at,
--                umpire_also, lapse_notice_ids; confirmed_as and disputed_as
--                admit 'umpire'
--   trigger    + match AFTER INSERT OR UPDATE OF status → match_completion_stamp
--   functions  + match_umpire_is, match_umpire_also, result_umpire_holds, result_confirm_role,
--                result_ack_refusal, result_pending_since, match_completion_stamp,
--                result_umpire_lapse_notices, result_window_closes, result_window_open,
--                result_actionable, result_query_cleared_notice (internal);
--                match_result_acknowledge, result_ack_reminders (the application's)
--              ~ replaced, same signature: match_result_confirmation_guard,
--                result_staff, result_official_at, match_official_core,
--                result_lapse, match_confirmable, match_result_confirm,
--                match_result_dispute, match_result_confirmation_withdraw,
--                match_result_dispute_clear (db/114's; no later file restated
--                any of these: V1)
--              ~ dropped and made again (columns added, last):
--                match_official_state, results_to_confirm
--   No existing confirmation changes meaning: none is an umpire's, so each
--   stays official exactly when it was.
--
-- TO PASTE: after db/179 (the guard refuses without it), as the schema owner
-- (the file refuses any other role), in one transaction (the SQL Editor's
-- single run, or psql -1 -v ON_ERROR_STOP=1 -f). Short locks on match and
-- match_result_confirmation (ten-second lock_timeout; a paste that timed out
-- is simply run again). Safe to paste twice. Before the API that calls it:
-- services/api/expected-migrations.json lists 182.
--
-- search_path pinned on every function (db/16). sa_today(), never current_date.


-- ── 0a · Ten seconds for a lock, or nothing ─────────────────────────
SET lock_timeout = '10s';


-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
BEGIN
  IF to_regclass('platform_control') IS NULL OR to_regprocedure('platform_control_set(text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'db/182 needs db/179 (platform_control, platform_control_set()): paste 179 first';
  END IF;
  IF to_regclass('match_result_confirmation') IS NULL OR to_regprocedure('match_official_core(uuid)') IS NULL
     OR to_regprocedure('result_confirm_as(uuid)') IS NULL OR to_regprocedure('result_official_notices(uuid,text,timestamptz)') IS NULL THEN
    RAISE EXCEPTION 'db/182 needs db/114 (the official result)';
  END IF;
  IF to_regclass('match_official') IS NULL OR to_regclass('duty_suspension') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'match_official'
                     AND column_name = 'assignment_id') THEN
    RAISE EXCEPTION 'db/182 needs db/08''s match_official and db/34''s duty link and suspension';
  END IF;
  IF to_regprocedure('sa_today()') IS NULL OR to_regprocedure('notification_retract(uuid,text,boolean)') IS NULL THEN
    RAISE EXCEPTION 'db/182 needs sa_today() and notification_retract() (db/89)';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'match_result_confirmation'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/182: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;


-- ── 1 · When a match was finished (the 48 hours run from it) ────────
CREATE TABLE IF NOT EXISTS match_completion (
  match_id     uuid PRIMARY KEY REFERENCES match(id) ON DELETE CASCADE,
  completed_at timestamptz NOT NULL
);
COMMENT ON TABLE match_completion IS
  'db/182 (Kameel, 2 Dec 2026): when each match was last finished (complete or abandoned). The director''s 48 hours run from it. Written by trigger alone.';
-- Kameel, 3 Dec 2026 (the red-team's K2, "All as recommended"): a result
-- finished before this file was pasted never turns Pending and is never
-- reminded; it stays on the director's list to confirm. The backfill marks
-- those rows; a match finished again after the paste loses the mark.
ALTER TABLE match_completion ADD COLUMN IF NOT EXISTS finished_before_paste boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN match_completion.finished_before_paste IS
  'db/182 (Kameel, 3 Dec 2026, K2): last finished before db/182 was pasted: never Pending, never reminded.';
ALTER TABLE match_completion ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON match_completion FROM PUBLIC;
REVOKE ALL ON match_completion FROM scrbrd_app;

CREATE OR REPLACE FUNCTION match_completion_stamp() RETURNS trigger AS $$
BEGIN
  IF NEW.status NOT IN ('complete', 'abandoned') THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IN ('complete', 'abandoned') THEN RETURN NULL; END IF;
  END IF;
  INSERT INTO match_completion (match_id, completed_at, finished_before_paste) VALUES (NEW.id, clock_timestamp(), false)
    ON CONFLICT (match_id) DO UPDATE SET completed_at = excluded.completed_at, finished_before_paste = false;
  RETURN NULL;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION match_completion_stamp() FROM PUBLIC;
DROP TRIGGER IF EXISTS match_completion_stamp ON match;
CREATE TRIGGER match_completion_stamp AFTER INSERT OR UPDATE OF status ON match
  FOR EACH ROW EXECUTE FUNCTION match_completion_stamp();

-- Every match already finished: its finish on the scoring audit (db/130),
-- else its last ball reaching the server, else its start; marked as finished
-- before the paste (K2), so none of them turns Pending.
INSERT INTO match_completion (match_id, completed_at, finished_before_paste)
SELECT m.id, coalesce((SELECT max(a.at) FROM scoring_audit a WHERE a.match_id = m.id AND a.event = 'match_finalised'),
                      (SELECT max(b.server_ts) FROM ball_event b WHERE b.match_id = m.id),
                      m.starts_at, now()), true
  FROM match m
 WHERE m.status IN ('complete', 'abandoned')
ON CONFLICT (match_id) DO NOTHING;


-- ── 2 · The confirmation learns the umpire and the acknowledgement ──
ALTER TABLE match_result_confirmation ADD COLUMN IF NOT EXISTS acknowledged_by uuid REFERENCES app_user(id);
ALTER TABLE match_result_confirmation ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz;
-- Kameel, 2 Dec 2026, 23:35: "A team coach will more than often also be the
-- match umpire." He may confirm; the record says so beside his name, frozen at
-- the confirmation ("also coach of Westville Boys' High U15A"), read by staff.
ALTER TABLE match_result_confirmation ADD COLUMN IF NOT EXISTS umpire_also text;
ALTER TABLE match_result_confirmation DROP CONSTRAINT IF EXISTS match_result_confirmation_umpire_also;
ALTER TABLE match_result_confirmation ADD CONSTRAINT match_result_confirmation_umpire_also
  CHECK (umpire_also IS NULL OR length(umpire_also) BETWEEN 1 AND 1000);
-- The other appointed umpire may query an umpire's confirmation (the built dispute).
ALTER TABLE match_result_confirmation DROP CONSTRAINT IF EXISTS match_result_confirmation_disputed_as_check;
ALTER TABLE match_result_confirmation DROP CONSTRAINT IF EXISTS match_result_confirmation_disputed_as;
ALTER TABLE match_result_confirmation ADD CONSTRAINT match_result_confirmation_disputed_as
  CHECK (disputed_as IN ('organiser', 'home_school', 'away_school', 'platform', 'umpire'));
ALTER TABLE match_result_confirmation DROP CONSTRAINT IF EXISTS match_result_confirmation_confirmed_as_check;
ALTER TABLE match_result_confirmation DROP CONSTRAINT IF EXISTS match_result_confirmation_confirmed_as;
ALTER TABLE match_result_confirmation ADD CONSTRAINT match_result_confirmation_confirmed_as
  CHECK (confirmed_as IN ('organiser', 'home_school', 'away_school', 'platform', 'umpire'));
ALTER TABLE match_result_confirmation DROP CONSTRAINT IF EXISTS match_result_confirmation_ack_whole;
ALTER TABLE match_result_confirmation ADD CONSTRAINT match_result_confirmation_ack_whole
  CHECK ((acknowledged_at IS NULL) = (acknowledged_by IS NULL));
-- Only an umpire's confirmation waits for one; and the acknowledger is a second person.
ALTER TABLE match_result_confirmation DROP CONSTRAINT IF EXISTS match_result_confirmation_ack_umpire;
ALTER TABLE match_result_confirmation ADD CONSTRAINT match_result_confirmation_ack_umpire
  CHECK (acknowledged_at IS NULL OR (confirmed_as = 'umpire' AND acknowledged_by <> confirmed_by
                                     AND acknowledged_at >= confirmed_at));
COMMENT ON COLUMN match_result_confirmation.acknowledged_at IS
  'db/182: the director of sport''s (or the organiser''s) acknowledgement of an umpire''s confirmation. An umpire''s row is official only once stamped; any other row is its confirmer''s own acknowledgement.';
-- Kameel, 3 Dec 2026 ("All as recommended", gap 7): an umpire's confirmation
-- that lapses before anyone acknowledged it tells the umpire and the
-- acknowledger(s), once. The notices that lapse wrote, kept with it, so the
-- next lapse's notice supersedes them.
ALTER TABLE match_result_confirmation ADD COLUMN IF NOT EXISTS lapse_notice_ids uuid[];
COMMENT ON COLUMN match_result_confirmation.lapse_notice_ids IS
  'db/182 (Kameel, 3 Dec 2026): the notices written when this umpire''s confirmation lapsed unacknowledged (to the umpire and the acknowledgers), stamped with the lapse. NULL for any other row.';

-- The guard (db/114's), with the acknowledgement: born unstamped, stamped
-- once, and the official notices written with it.
CREATE OR REPLACE FUNCTION match_result_confirmation_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM match m WHERE m.id = OLD.match_id) THEN
      RAISE EXCEPTION 'a confirmation is never deleted: it lapses, or is withdrawn, and is kept'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'match_result_confirmation_is_kept';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.lapsed_at IS NOT NULL OR NEW.disputed_at IS NOT NULL OR NEW.dispute_cleared_at IS NOT NULL
       OR NEW.withdrawn_at IS NOT NULL OR NEW.acknowledged_at IS NOT NULL OR NEW.lapse_notice_ids IS NOT NULL THEN
      RAISE EXCEPTION 'a confirmation is born standing: no lapse, dispute, withdrawal or acknowledgement'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'match_result_confirmation_is_kept';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.match_id, NEW.head_seq, NEW.result_hash, NEW.decision_id, NEW.confirmed_by, NEW.confirmed_at,
      NEW.confirmed_as, NEW.window_closes_at, NEW.umpire_also)
     IS DISTINCT FROM
     (OLD.id, OLD.match_id, OLD.head_seq, OLD.result_hash, OLD.decision_id, OLD.confirmed_by, OLD.confirmed_at,
      OLD.confirmed_as, OLD.window_closes_at, OLD.umpire_also)
     -- the notices are written once: at the confirmation, or (an umpire's) at its acknowledgement
     OR (NEW.notice_ids IS DISTINCT FROM OLD.notice_ids
         AND NOT (OLD.acknowledged_at IS NULL AND NEW.acknowledged_at IS NOT NULL))
     -- the lapse's notices are stamped with the lapse, and only then
     OR (NEW.lapse_notice_ids IS DISTINCT FROM OLD.lapse_notice_ids
         AND NOT (OLD.lapsed_at IS NULL AND NEW.lapsed_at IS NOT NULL))
     OR (OLD.acknowledged_at IS NOT NULL AND (NEW.acknowledged_at, NEW.acknowledged_by)
                                             IS DISTINCT FROM (OLD.acknowledged_at, OLD.acknowledged_by))
     OR (OLD.lapsed_at IS NOT NULL AND (NEW.lapsed_at, NEW.lapsed_seq, NEW.lapsed_reason)
                                       IS DISTINCT FROM (OLD.lapsed_at, OLD.lapsed_seq, OLD.lapsed_reason))
     OR (OLD.disputed_at IS NOT NULL AND (NEW.disputed_at, NEW.disputed_by, NEW.disputed_as, NEW.dispute_note)
                                         IS DISTINCT FROM (OLD.disputed_at, OLD.disputed_by, OLD.disputed_as, OLD.dispute_note))
     OR (OLD.dispute_cleared_at IS NOT NULL AND (NEW.dispute_cleared_at, NEW.dispute_cleared_by, NEW.dispute_cleared_note)
                                                IS DISTINCT FROM (OLD.dispute_cleared_at, OLD.dispute_cleared_by, OLD.dispute_cleared_note))
     OR (OLD.withdrawn_at IS NOT NULL AND (NEW.withdrawn_at, NEW.withdrawn_by, NEW.withdrawn_note)
                                          IS DISTINCT FROM (OLD.withdrawn_at, OLD.withdrawn_by, OLD.withdrawn_note))
     -- A lapsed or withdrawn row is history: it takes no new stamp.
     OR ((OLD.lapsed_at IS NOT NULL OR OLD.withdrawn_at IS NOT NULL)
         AND (NEW.lapsed_at, NEW.disputed_at, NEW.dispute_cleared_at, NEW.withdrawn_at, NEW.acknowledged_at)
             IS DISTINCT FROM (OLD.lapsed_at, OLD.disputed_at, OLD.dispute_cleared_at, OLD.withdrawn_at, OLD.acknowledged_at)) THEN
    RAISE EXCEPTION 'a confirmation is never changed: it is stamped once — acknowledged, lapsed, disputed, cleared or withdrawn — and kept'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'match_result_confirmation_is_kept';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION match_result_confirmation_guard() FROM PUBLIC;


-- ── 3 · Who is the fixture's umpire ─────────────────────────────────
-- ONE definition (db/183's check book reads it too): p_user holds a live
-- `official` assignment that reaches this fixture — the duty's own linked
-- assignment where the duty has one (db/34) — and is appointed to it as its
-- umpire: match_official, duty 'umpire', person_id p_user, not withdrawn, the
-- duty not suspended. Asks nothing about the caller: the doors ask that.
CREATE OR REPLACE FUNCTION match_umpire_is(p_match uuid, p_user uuid DEFAULT app_user_id()) RETURNS boolean AS $$
  SELECT p_user IS NOT NULL AND p_match IS NOT NULL AND EXISTS (
    SELECT 1
      FROM match m
      JOIN match_official o ON o.match_id = m.id AND o.duty = 'umpire' AND NOT o.withdrawn AND o.person_id = p_user
     WHERE m.id = p_match
       AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.duty_id = o.id AND d.lifted_at IS NULL)
       AND EXISTS (SELECT 1 FROM role_assignment a
                    WHERE a.person_id = p_user AND a.role = 'official' AND a.active
                      AND (a.valid_from IS NULL OR a.valid_from <= sa_today())
                      AND (a.valid_until IS NULL OR a.valid_until > sa_today())
                      AND (a.expires_at IS NULL OR a.expires_at > now())
                      AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
                      AND (a.school_id IS NULL OR a.school_id = m.school_id OR a.school_id = m.away_school_id)
                      AND (a.fixture_id IS NULL OR a.fixture_id = m.id)
                      AND (o.assignment_id IS NULL OR a.id = o.assignment_id)))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION match_umpire_is(uuid, uuid) FROM PUBLIC;
COMMENT ON FUNCTION match_umpire_is(uuid, uuid) IS
  'db/182: is this account the fixture''s appointed umpire (match_official duty umpire, not withdrawn or suspended) holding a live official assignment that reaches it? The one definition; db/183 reads it too.';

-- Its companion (Kameel, 2 Dec 2026, 23:35): what else the umpire is at this
-- fixture — "also coach of Westville Boys' High U15A" — from his live coach,
-- assistant coach or team manager assignment at either school, on either
-- side's team (or the whole school's). NULL when nothing. Staff read it beside
-- his name; it never reaches a public page. db/107's official_conflict() flags
-- the appointment and does not block it; neither does this. db/183 reads it.
CREATE OR REPLACE FUNCTION match_umpire_also(p_match uuid, p_user uuid DEFAULT app_user_id()) RETURNS text AS $$
  SELECT string_agg(DISTINCT w.words, '; ' ORDER BY w.words)
    FROM (SELECT 'also ' || CASE a.role WHEN 'coach' THEN 'coach' WHEN 'assistantcoach' THEN 'assistant coach' ELSE 'team manager' END
                 || ' of ' || coalesce(fixture_side_label(s.school, s.team), s.team) AS words
            FROM match m
           CROSS JOIN LATERAL (VALUES (m.school_id, m.team_code), (m.away_school_id, m.away_team_code)) s(school, team)
            JOIN role_assignment a ON a.person_id = p_user AND a.active
                                  AND a.role IN ('coach', 'assistantcoach', 'teammanager')
                                  AND a.school_id = s.school AND (a.team_code IS NULL OR a.team_code = s.team)
                                  AND (a.valid_from IS NULL OR a.valid_from <= sa_today())
                                  AND (a.valid_until IS NULL OR a.valid_until > sa_today())
                                  AND (a.expires_at IS NULL OR a.expires_at > now())
           WHERE m.id = p_match AND p_user IS NOT NULL AND s.school IS NOT NULL AND s.team IS NOT NULL) w
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION match_umpire_also(uuid, uuid) FROM PUBLIC;

-- The caller, as himself (never a pad's credential, never a support session), is the umpire.
CREATE OR REPLACE FUNCTION result_umpire_holds(p_match uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND app_support_access_id() IS NULL
     AND match_umpire_is(p_match, app_user_id())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION result_umpire_holds(uuid) FROM PUBLIC;

-- The role word under which the caller may confirm: db/114's (the organiser,
-- a school, the platform), else the umpire's. The director's own confirm
-- stays what it was: with no umpire on SCRBRD, confirm and acknowledge in one.
CREATE OR REPLACE FUNCTION result_confirm_role(p_match uuid) RETURNS text AS $$
  SELECT coalesce(result_confirm_as(p_match), CASE WHEN result_umpire_holds(p_match) THEN 'umpire' END)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION result_confirm_role(uuid) FROM PUBLIC;

-- The umpire reads the staff words of his fixture (db/114's result_staff, and him).
CREATE OR REPLACE FUNCTION result_staff(p_match uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND NOT app_pad_scoped()
     AND EXISTS (
       SELECT 1 FROM match m, unnest(ARRAY['result.confirm', 'scoring.amend.approve', 'scoring.amend.request', 'scoring.edit']) c(cap)
        WHERE m.id = p_match
          AND (app_can(c.cap, m.school_id, m.team_code, '00000000-0000-0000-0000-000000000000'::uuid, m.id)
               OR (m.away_school_id IS NOT NULL
                   AND app_can(c.cap, m.away_school_id, m.away_team_code, '00000000-0000-0000-0000-000000000000'::uuid, m.id))
               OR (m.competition_id IS NOT NULL AND c.cap IN ('result.confirm', 'scoring.amend.approve')
                   AND app_can(c.cap, competition_organiser(m.competition_id), '*'::text,
                               '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid))))
     OR (app_user_id() IS NOT NULL AND NOT app_pad_scoped() AND EXISTS (
       SELECT 1 FROM match m WHERE m.id = p_match AND m.competition_id IS NOT NULL
          AND app_can('competition.manage', competition_organiser(m.competition_id), '*'::text,
                      '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)))
     -- db/182: the fixture's appointed umpire.
     OR result_umpire_holds(p_match)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION result_staff(uuid) FROM PUBLIC;


-- ── 4 · Official needs the acknowledgement ──────────────────────────
-- When the query window of a confirmation closes (Kameel, 3 Dec 2026, the
-- red-team's K1, "All as recommended"): the other side's days run from when
-- the result became official. An umpire's confirmation nobody has
-- acknowledged has no close yet — open to a query and to its umpire's
-- withdrawal (NULL); once acknowledged, the acknowledgement plus the days the
-- row was given; any other row, its window as frozen. The one rule: the
-- query, the withdrawal, the state and the director's list read it.
CREATE OR REPLACE FUNCTION result_window_closes(p_confirmation uuid) RETURNS timestamptz AS $$
  SELECT CASE WHEN c.confirmed_as <> 'umpire' THEN c.window_closes_at
              WHEN c.acknowledged_at IS NULL THEN NULL
              ELSE c.acknowledged_at + (c.window_closes_at - c.confirmed_at) END
    FROM match_result_confirmation c WHERE c.id = p_confirmation
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION result_window_closes(uuid) FROM PUBLIC;
-- Is the window open now (an open-ended one is)?
CREATE OR REPLACE FUNCTION result_window_open(p_confirmation uuid) RETURNS boolean AS $$
  SELECT p_confirmation IS NOT NULL
     AND coalesce(clock_timestamp() <= result_window_closes(p_confirmation), true)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION result_window_open(uuid) FROM PUBLIC;

-- When the match, as it stands, was made official: the standing confirmation
-- naming the current head and hash, no dispute standing, and acknowledged —
-- an umpire's by its stamp (the time is the acknowledgement's), any other by
-- being its confirmer's own act. The one rule every reader of the word asks.
CREATE OR REPLACE FUNCTION result_official_at(p_match uuid, p_hash text) RETURNS timestamptz AS $$
  SELECT coalesce(c.acknowledged_at, c.confirmed_at) FROM match_result_confirmation c
   WHERE c.match_id = p_match AND c.lapsed_at IS NULL AND c.withdrawn_at IS NULL
     AND c.head_seq = match_head_seq(p_match) AND c.result_hash = p_hash
     AND (c.disputed_at IS NULL OR c.dispute_cleared_at IS NOT NULL)
     AND (c.confirmed_as <> 'umpire' OR c.acknowledged_at IS NOT NULL)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION result_official_at(uuid, text) FROM PUBLIC;

-- db/114's state, with the acknowledgement: an umpire's matching row not yet
-- acknowledged is `provisional` (its standing_id given, for the staff words
-- and the acts); a query on it (a dispute) is `under_review` as before.
CREATE OR REPLACE FUNCTION match_official_core(p_match uuid)
RETURNS TABLE (state text, standing_id uuid, confirmed_at timestamptz, confirmed_as text, head_seq integer,
               window_closes_at timestamptz, disputed_at timestamptz, disputed_as text, disputed_by uuid,
               dispute_cleared_at timestamptz, confirmed_by uuid,
               last_id uuid, last_confirmed_at timestamptz, lapsed_at timestamptz, lapsed_reason text,
               withdrawn_at timestamptz, blocked_by text) AS $$
DECLARE
  m match%ROWTYPE;
  v_hash text;
  v_head integer;
  c match_result_confirmation%ROWTYPE;
  l match_result_confirmation%ROWTYPE;
  v_state text;
  v_block text;
BEGIN
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT x.result_hash INTO v_hash FROM match_result_compute(p_match) x;
  v_head := match_head_seq(p_match);
  SELECT * INTO c FROM match_result_confirmation x
   WHERE x.match_id = p_match AND x.lapsed_at IS NULL AND x.withdrawn_at IS NULL
     AND x.head_seq = v_head AND x.result_hash = v_hash;
  SELECT * INTO l FROM match_result_confirmation x
   WHERE x.match_id = p_match AND (x.lapsed_at IS NOT NULL OR x.withdrawn_at IS NOT NULL)
   ORDER BY coalesce(x.lapsed_at, x.withdrawn_at) DESC, x.confirmed_at DESC LIMIT 1;
  IF c.id IS NOT NULL AND c.disputed_at IS NOT NULL AND c.dispute_cleared_at IS NULL THEN
    v_state := 'under_review';
  ELSIF c.id IS NOT NULL AND (c.confirmed_as <> 'umpire' OR c.acknowledged_at IS NOT NULL) THEN
    v_state := 'official';
  ELSIF m.status NOT IN ('complete', 'abandoned') THEN
    v_state := 'not_finished';
  ELSE
    v_state := 'provisional';
    v_block := result_confirm_blocker(p_match);
    IF v_block IN ('not_finished', 'already_official') THEN v_block := NULL; END IF;
  END IF;
  RETURN QUERY SELECT v_state, c.id, c.confirmed_at, c.confirmed_as, v_head, result_window_closes(c.id),
                      c.disputed_at, c.disputed_as, c.disputed_by, c.dispute_cleared_at, c.confirmed_by,
                      l.id, l.confirmed_at, l.lapsed_at, l.lapsed_reason, l.withdrawn_at, v_block;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION match_official_core(uuid) FROM PUBLIC;

-- An umpire's confirmation lapsed before anyone acknowledged it (Kameel,
-- 3 Dec 2026, "All as recommended", gap 7). The sides were never told it was
-- official, so they hear nothing; the two who were acting on it do: one
-- notice to the umpire who confirmed, and one to each person who may
-- acknowledge it (result_confirm_as(), asked as him, as the reminder asks it;
-- his hand not on the log). Kind `fixture`, medium, by recipient; the fixture
-- by its sides and date, the reason in db/114's words and its time — never a
-- child, never a ball. Filed where each reads it: the umpire under the school
-- his official assignment for the fixture names (else the home school) with
-- fixture.read, which an official holds; an acknowledger under the school he
-- acknowledges for, with result.confirm. Nobody who is a pupil is written to
-- (SG-9 refuses it, and a refusal here would refuse the scorer's
-- correction). Returns the notices written. The caller's session (app.user_id,
-- app.scope: a pad's correction reaches here) is put back, raise or not.
CREATE OR REPLACE FUNCTION result_umpire_lapse_notices(p_match uuid, p_reason text, p_at timestamptz, p_umpire uuid)
RETURNS uuid[] AS $$
DECLARE
  m match%ROWTYPE;
  v_old_user  text := current_setting('app.user_id', true);
  v_old_scope text := current_setting('app.scope', true);
  v_home text; v_away text; v_title text; v_body text; v_life timestamptz;
  v_clock text := to_char(p_at AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI');
  v_day   text := to_char(p_at AT TIME ZONE 'Africa/Johannesburg', 'FMDD Mon');
  v_ids uuid[] := '{}';
  v_id uuid; v_school uuid; v_as text;
  p record;
BEGIN
  SELECT * INTO m FROM match x WHERE x.id = p_match;
  IF NOT FOUND THEN RETURN v_ids; END IF;
  v_home := coalesce(fixture_side_label(m.school_id, m.team_code), m.team_code, 'Home');
  v_away := coalesce(fixture_side_label(m.away_school_id, m.away_team_code), m.opponent, 'Away');
  v_life := greatest(m.starts_at, p_at) + interval '7 days';
  v_title := 'Umpire''s confirmation lapsed · ' || v_home || ' v ' || v_away;
  v_body := 'The umpire''s confirmation of ' || v_home || ' v ' || v_away || ' ('
            || to_char(m.starts_at AT TIME ZONE 'Africa/Johannesburg', 'FMDD Mon') || ') lapsed before it was acknowledged: '
            || CASE p_reason WHEN 'correction' THEN 'the scorecard was corrected at '
                             WHEN 'decision'   THEN 'a decision on the result was recorded or withdrawn at '
                             ELSE 'the match''s status changed at ' END
            || v_clock || ', ' || v_day || '. The umpire confirms it again, then it is acknowledged.';
  -- The umpire who confirmed.
  IF p_umpire IS NOT NULL AND NOT person_is_pupil(p_umpire) THEN
    SELECT a.school_id INTO v_school FROM role_assignment a
     WHERE a.person_id = p_umpire AND a.role = 'official' AND a.school_id IN (m.school_id, m.away_school_id)
       AND (a.fixture_id IS NULL OR a.fixture_id = m.id)
     ORDER BY a.active DESC, (a.fixture_id IS NOT NULL) DESC, a.id
     LIMIT 1;
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id, recipient_id, expires_at)
    VALUES (coalesce(v_school, m.school_id), NULL, 'school', 'fixture', 'medium', v_title, v_body,
            'fixture.read', false, 'match', p_match, p_umpire, v_life)
    RETURNING id INTO v_id;
    v_ids := v_ids || v_id;
  END IF;
  -- Each acknowledger, asked as himself (never under the caller's pad scope).
  PERFORM set_config('app.scope', '', true);
  FOR p IN
    SELECT DISTINCT a.person_id
      FROM role_assignment a JOIN role_capability rc ON rc.role = a.role AND rc.capability = 'result.confirm'
     WHERE a.active AND a.role <> 'superadmin' AND a.person_id IS DISTINCT FROM p_umpire
       AND (a.valid_from IS NULL OR a.valid_from <= sa_today())
       AND (a.valid_until IS NULL OR a.valid_until > sa_today())
       AND (a.expires_at IS NULL OR a.expires_at > now())
       AND (a.school_id IS NULL OR a.school_id IN (m.school_id, m.away_school_id, competition_organiser(m.competition_id)))
     ORDER BY a.person_id
  LOOP
    PERFORM set_config('app.user_id', p.person_id::text, true);
    v_as := result_confirm_as(p_match);
    CONTINUE WHEN v_as IS NULL OR person_is_pupil(p.person_id) OR result_hand_on_log(p_match, p.person_id) IS NOT NULL;
    v_school := CASE WHEN v_as = 'organiser' THEN coalesce(competition_organiser(m.competition_id), m.school_id)
                     WHEN v_as = 'away_school' THEN m.away_school_id ELSE m.school_id END;
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id, recipient_id, expires_at)
    VALUES (v_school, NULL, 'school', 'fixture', 'medium', v_title, v_body,
            'result.confirm', false, 'match', p_match, p.person_id, v_life)
    RETURNING id INTO v_id;
    v_ids := v_ids || v_id;
  END LOOP;
  PERFORM set_config('app.user_id', coalesce(v_old_user, ''), true);
  PERFORM set_config('app.scope', coalesce(v_old_scope, ''), true);
  RETURN v_ids;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('app.user_id', coalesce(v_old_user, ''), true);
  PERFORM set_config('app.scope', coalesce(v_old_scope, ''), true);
  RAISE;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION result_umpire_lapse_notices(uuid, text, timestamptz, uuid) FROM PUBLIC;

-- D9 with the acknowledgement: the standing row stamped lapsed; the reopening
-- said to the sides only where the result had been said to be official. An
-- umpire's row not yet acknowledged was never official: the sides hear
-- nothing, and the umpire and the acknowledgers are told once, with the lapse
-- (above); an earlier lapse's notices on this match give way to these,
-- retracted `superseded` saying nothing, as db/114's official notice gives way
-- to its reopening.
CREATE OR REPLACE FUNCTION result_lapse(p_match uuid, p_reason text) RETURNS boolean AS $$
DECLARE c match_result_confirmation%ROWTYPE; v_at timestamptz := clock_timestamp(); v_told uuid[];
BEGIN
  SELECT * INTO c FROM match_result_confirmation x
   WHERE x.match_id = p_match AND x.lapsed_at IS NULL AND x.withdrawn_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF c.confirmed_as = 'umpire' AND c.acknowledged_at IS NULL THEN
    PERFORM result_official_unsay((SELECT array_agg(u.id) FROM match_result_confirmation x
                                     CROSS JOIN LATERAL unnest(x.lapse_notice_ids) u(id)
                                    WHERE x.match_id = p_match AND x.lapsed_at IS NOT NULL));
    v_told := result_umpire_lapse_notices(p_match, p_reason, v_at, c.confirmed_by);
  END IF;
  UPDATE match_result_confirmation SET lapsed_at = v_at, lapsed_seq = match_head_seq(p_match), lapsed_reason = p_reason,
                                       lapse_notice_ids = v_told
   WHERE id = c.id;
  PERFORM result_official_unsay(c.notice_ids);
  IF c.confirmed_as <> 'umpire' OR c.acknowledged_at IS NOT NULL THEN
    PERFORM result_official_notices(p_match, p_reason, v_at);
  END IF;
  RETURN true;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION result_lapse(uuid, text) FROM PUBLIC;


-- ── 5 · 48 hours ───────────────────────────────────────────────────
-- May the director act on it now (the red-team's F4, Kameel 3 Dec 2026)?
-- Nothing of D6 stands in the way: no unsealed innings, no correction
-- awaiting approval, no held ball. (An umpire's standing confirmation reads
-- already_official here: he may acknowledge it.) Where a blocker stands the
-- result is not Pending and not reminded; staff read the blocker's words.
CREATE OR REPLACE FUNCTION result_actionable(p_match uuid) RETURNS boolean AS $$
  SELECT coalesce(result_confirm_blocker(p_match), 'already_official') = 'already_official'
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION result_actionable(uuid) FROM PUBLIC;

-- When a result turned pending: 48 hours after its completion, while it is
-- provisional (not official, not under review), finished within the last
-- 180 days (the to-confirm list's horizon), finished after db/182 was pasted
-- (K2) and his to act on now (F4). NULL when it is not pending.
CREATE OR REPLACE FUNCTION result_pending_since(p_match uuid, p_state text) RETURNS timestamptz AS $$
  SELECT k.completed_at + interval '48 hours'
    FROM match_completion k JOIN match m ON m.id = k.match_id
   WHERE k.match_id = p_match AND p_state = 'provisional' AND m.status IN ('complete', 'abandoned')
     AND NOT k.finished_before_paste
     AND k.completed_at <= now() - interval '48 hours' AND k.completed_at > now() - interval '180 days'
     AND result_actionable(p_match)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION result_pending_since(uuid, text) FROM PUBLIC;


-- ── 6 · The doors ──────────────────────────────────────────────────
-- May the caller confirm now? db/114's, with the umpire. A standing row an
-- umpire gave and nobody has acknowledged answers already_confirmed (it is
-- not yet official: the director acknowledges or queries it).
CREATE OR REPLACE FUNCTION match_confirmable(p_match uuid)
RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE v_block text;
BEGIN
  IF result_confirm_role(p_match) IS NULL THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  v_block := result_confirm_blocker(p_match);
  IF v_block = 'already_official'
     AND EXISTS (SELECT 1 FROM match_result_confirmation x
                  WHERE x.match_id = p_match AND x.lapsed_at IS NULL AND x.withdrawn_at IS NULL
                    AND x.confirmed_as = 'umpire' AND x.acknowledged_at IS NULL) THEN
    v_block := 'already_confirmed';
  END IF;
  IF v_block IS NOT NULL THEN RETURN QUERY SELECT false, v_block; RETURN; END IF;
  IF result_hand_on_log(p_match, app_user_id()) IS NOT NULL THEN
    RETURN QUERY SELECT false, 'you_wrote_this_log'::text; RETURN;
  END IF;
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION match_confirmable(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION match_confirmable(uuid) TO scrbrd_app;

-- Confirm: db/114's, with the umpire. His row is born unacknowledged and says
-- nothing yet; anyone else's is official at once, and said, as before.
CREATE OR REPLACE FUNCTION match_result_confirm(p_match uuid)
RETURNS TABLE (ok boolean, reason text, confirmation_id uuid) AS $$
DECLARE
  v_me   uuid := app_user_id();
  v_as   text;
  v_hash text;
  v_dec  uuid;
  v_head integer;
  v_at   timestamptz;
  v_ids  uuid[] := '{}';
  v_id   uuid;
  q      record;
  s      match_result_confirmation%ROWTYPE;
BEGIN
  IF app_support_access_id() IS NOT NULL AND v_me IS NOT NULL THEN
    RETURN QUERY SELECT false, 'support_session'::text, NULL::uuid; RETURN;
  END IF;
  v_as := result_confirm_role(p_match);
  IF v_as IS NULL THEN RETURN QUERY SELECT false, 'not_permitted'::text, NULL::uuid; RETURN; END IF;
  PERFORM 1 FROM scoring_session x WHERE x.match_id = p_match FOR UPDATE;
  PERFORM match_conditions_lock(p_match);
  SELECT * INTO s FROM match_result_confirmation x
   WHERE x.match_id = p_match AND x.lapsed_at IS NULL AND x.withdrawn_at IS NULL FOR UPDATE;
  SELECT r.result_hash, (r.decision->>'id')::uuid INTO v_hash, v_dec FROM match_result_compute(p_match) r;
  v_head := match_head_seq(p_match);
  IF s.id IS NOT NULL AND (s.head_seq <> v_head OR s.result_hash <> v_hash) THEN
    PERFORM result_lapse(p_match, CASE WHEN s.head_seq <> v_head THEN 'correction'
                                       WHEN s.decision_id IS DISTINCT FROM v_dec THEN 'decision' ELSE 'status' END);
  END IF;
  SELECT * INTO q FROM match_confirmable(p_match) c;
  IF NOT q.ok THEN RETURN QUERY SELECT false, q.reason, NULL::uuid; RETURN; END IF;
  v_at := clock_timestamp();
  IF v_as <> 'umpire' THEN v_ids := result_official_notices(p_match, 'official', v_at); END IF;
  INSERT INTO match_result_confirmation (match_id, head_seq, result_hash, decision_id, confirmed_by, confirmed_at,
                                         confirmed_as, window_closes_at, notice_ids, umpire_also)
  VALUES (p_match, v_head, v_hash, v_dec, v_me, v_at, v_as,
          v_at + make_interval(days => result_dispute_days(p_match)), v_ids,
          match_umpire_also(p_match, v_me))
  RETURNING id INTO v_id;
  RETURN QUERY SELECT true, NULL::text, v_id;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION match_result_confirm(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION match_result_confirm(uuid) TO scrbrd_app;

-- Dispute, or query (D7): db/114's, and the other appointed umpire may query
-- too (Kameel, 2 Dec 2026, 23:35), as 'umpire'. The umpire who confirmed it
-- withdraws it instead (cannot_dispute_your_own).
CREATE OR REPLACE FUNCTION match_result_dispute(p_match uuid, p_note text)
RETURNS TABLE (ok boolean, reason text, confirmation_id uuid) AS $$
DECLARE
  v_me uuid := app_user_id();
  v_as text;
  v_hash text;
  c match_result_confirmation%ROWTYPE;
BEGIN
  IF app_support_access_id() IS NOT NULL AND v_me IS NOT NULL THEN
    RETURN QUERY SELECT false, 'support_session'::text, NULL::uuid; RETURN;
  END IF;
  v_as := coalesce(result_dispute_as(p_match), CASE WHEN result_umpire_holds(p_match) THEN 'umpire' END);
  IF v_as IS NULL THEN RETURN QUERY SELECT false, 'not_permitted'::text, NULL::uuid; RETURN; END IF;
  IF p_note IS NULL OR length(btrim(p_note)) < 10 THEN
    RETURN QUERY SELECT false, 'note_required'::text, NULL::uuid; RETURN;
  END IF;
  PERFORM match_conditions_lock(p_match);
  SELECT r.result_hash INTO v_hash FROM match_result_compute(p_match) r;
  SELECT * INTO c FROM match_result_confirmation x
   WHERE x.match_id = p_match AND x.lapsed_at IS NULL AND x.withdrawn_at IS NULL
     AND x.head_seq = match_head_seq(p_match) AND x.result_hash = v_hash FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT false, 'not_official'::text, NULL::uuid; RETURN; END IF;
  IF c.disputed_at IS NOT NULL THEN RETURN QUERY SELECT false, 'already_disputed'::text, c.id; RETURN; END IF;
  IF NOT result_window_open(c.id) THEN RETURN QUERY SELECT false, 'window_closed'::text, c.id; RETURN; END IF;
  IF c.confirmed_by = v_me THEN RETURN QUERY SELECT false, 'cannot_dispute_your_own'::text, c.id; RETURN; END IF;
  UPDATE match_result_confirmation
     SET disputed_by = v_me, disputed_at = clock_timestamp(), disputed_as = v_as, dispute_note = btrim(p_note)
   WHERE id = c.id;
  RETURN QUERY SELECT true, NULL::text, c.id;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION match_result_dispute(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION match_result_dispute(uuid, text) TO scrbrd_app;

-- The querying side is told its query was cleared (the red-team's K4, Kameel
-- 3 Dec 2026: one query per confirmation stays; the side that spent it learns
-- it was answered, and may ask for a correction). Kind `fixture`, medium; the
-- fixture by its sides and date and the time — never the note, never a child.
-- A school's query: to its result.confirm holders (school scope, no team).
-- An umpire's, the organiser's or the platform's: to the person who queried,
-- by recipient. Nobody is written to who cleared his own query, or is a pupil.
CREATE OR REPLACE FUNCTION result_query_cleared_notice(p_confirmation uuid, p_at timestamptz) RETURNS uuid AS $$
DECLARE
  c match_result_confirmation%ROWTYPE;
  m match%ROWTYPE;
  v_home text; v_away text; v_school uuid; v_cap text; v_to uuid; v_id uuid;
BEGIN
  SELECT * INTO c FROM match_result_confirmation x WHERE x.id = p_confirmation;
  IF NOT FOUND OR c.disputed_by IS NULL OR c.dispute_cleared_by IS NOT DISTINCT FROM c.disputed_by THEN RETURN NULL; END IF;
  SELECT * INTO m FROM match x WHERE x.id = c.match_id;
  v_home := coalesce(fixture_side_label(m.school_id, m.team_code), m.team_code, 'Home');
  v_away := coalesce(fixture_side_label(m.away_school_id, m.away_team_code), m.opponent, 'Away');
  IF c.disputed_as = 'home_school' THEN v_school := m.school_id; v_cap := 'result.confirm';
  ELSIF c.disputed_as = 'away_school' AND m.away_school_id IS NOT NULL THEN v_school := m.away_school_id; v_cap := 'result.confirm';
  ELSE
    IF person_is_pupil(c.disputed_by) THEN RETURN NULL; END IF;
    v_to := c.disputed_by;
    IF c.disputed_as = 'umpire' THEN
      v_cap := 'fixture.read';
      SELECT a.school_id INTO v_school FROM role_assignment a
       WHERE a.person_id = v_to AND a.role = 'official' AND a.school_id IN (m.school_id, m.away_school_id)
         AND (a.fixture_id IS NULL OR a.fixture_id = m.id)
       ORDER BY a.active DESC, (a.fixture_id IS NOT NULL) DESC, a.id LIMIT 1;
    ELSE
      v_cap := 'result.confirm';
      v_school := CASE WHEN c.disputed_as = 'organiser' THEN competition_organiser(m.competition_id) END;
    END IF;
    v_school := coalesce(v_school, m.school_id);
  END IF;
  INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                            required_capability, is_public, subject_kind, subject_id, recipient_id, expires_at)
  VALUES (v_school, NULL, 'school', 'fixture', 'medium',
          'Query cleared · ' || v_home || ' v ' || v_away,
          'The query on the result of ' || v_home || ' v ' || v_away || ' ('
            || to_char(m.starts_at AT TIME ZONE 'Africa/Johannesburg', 'FMDD Mon') || ') was cleared at '
            || to_char(p_at AT TIME ZONE 'Africa/Johannesburg', 'HH24:MI') || ', '
            || to_char(p_at AT TIME ZONE 'Africa/Johannesburg', 'FMDD Mon')
            || '. If the scorecard is still wrong, ask for a correction.',
          v_cap, false, 'match', c.match_id, v_to, greatest(m.starts_at, p_at) + interval '7 days')
  RETURNING id INTO v_id;
  RETURN v_id;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION result_query_cleared_notice(uuid, timestamptz) FROM PUBLIC;

-- Clear a query (D7 (b)): db/114's, with two changes (Kameel, 3 Dec 2026,
-- the red-team's K3 and K4, "All as recommended"). K3: a director may clear
-- his own query while the umpire's confirmation he queried is not yet
-- acknowledged ("query answered") — that case only; a query of an official
-- result is never cleared by its disputant. K4: the querying side is told.
--   support_session · not_permitted · note_required · not_disputed ·
--   not_standing · cannot_clear_your_own
CREATE OR REPLACE FUNCTION match_result_dispute_clear(p_confirmation uuid, p_note text)
RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE
  v_me uuid := app_user_id();
  c match_result_confirmation%ROWTYPE;
  v_comp uuid;
  v_may boolean;
  v_at timestamptz;
BEGIN
  IF app_support_access_id() IS NOT NULL AND v_me IS NOT NULL THEN
    RETURN QUERY SELECT false, 'support_session'::text; RETURN;
  END IF;
  SELECT * INTO c FROM match_result_confirmation x WHERE x.id = p_confirmation;
  IF FOUND THEN
    SELECT m.competition_id INTO v_comp FROM match m WHERE m.id = c.match_id;
    v_may := CASE WHEN v_comp IS NOT NULL THEN result_scope_holds(c.match_id, 'organiser')
                  ELSE result_scope_holds(c.match_id, 'home_school') OR result_scope_holds(c.match_id, 'away_school') END;
  END IF;
  IF c.id IS NULL OR NOT coalesce(v_may, false) THEN RETURN QUERY SELECT false, 'not_permitted'::text; RETURN; END IF;
  IF p_note IS NULL OR length(btrim(p_note)) < 10 THEN RETURN QUERY SELECT false, 'note_required'::text; RETURN; END IF;
  PERFORM match_conditions_lock(c.match_id);
  SELECT * INTO c FROM match_result_confirmation x WHERE x.id = p_confirmation FOR UPDATE;
  IF c.disputed_at IS NULL OR c.dispute_cleared_at IS NOT NULL THEN
    RETURN QUERY SELECT false, 'not_disputed'::text; RETURN;
  END IF;
  IF c.lapsed_at IS NOT NULL OR c.withdrawn_at IS NOT NULL THEN
    RETURN QUERY SELECT false, 'not_standing'::text; RETURN;
  END IF;
  IF c.disputed_by = v_me AND NOT (c.confirmed_as = 'umpire' AND c.acknowledged_at IS NULL) THEN
    RETURN QUERY SELECT false, 'cannot_clear_your_own'::text; RETURN;
  END IF;
  v_at := clock_timestamp();
  UPDATE match_result_confirmation
     SET dispute_cleared_by = v_me, dispute_cleared_at = v_at, dispute_cleared_note = btrim(p_note)
   WHERE id = c.id;
  PERFORM result_query_cleared_notice(c.id, v_at);
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION match_result_dispute_clear(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION match_result_dispute_clear(uuid, text) TO scrbrd_app;

-- Why the caller may not acknowledge now, or NULL (internal: the door, the
-- state and the list ask it). In order: not_permitted (not the result's
-- confirmer), not_confirmed (no umpire's standing confirmation at this head
-- and hash), already_official, under_review (a query stands: it is cleared,
-- or a correction reopens it), D6's blockers, you_wrote_this_log (D5).
CREATE OR REPLACE FUNCTION result_ack_refusal(p_match uuid) RETURNS text AS $$
DECLARE c match_result_confirmation%ROWTYPE; v_hash text; v_block text;
BEGIN
  IF result_confirm_as(p_match) IS NULL THEN RETURN 'not_permitted'; END IF;
  SELECT r.result_hash INTO v_hash FROM match_result_compute(p_match) r;
  SELECT * INTO c FROM match_result_confirmation x
   WHERE x.match_id = p_match AND x.lapsed_at IS NULL AND x.withdrawn_at IS NULL
     AND x.head_seq = match_head_seq(p_match) AND x.result_hash = v_hash;
  IF NOT FOUND THEN RETURN 'not_confirmed'; END IF;
  IF c.confirmed_as <> 'umpire' OR c.acknowledged_at IS NOT NULL THEN RETURN 'already_official'; END IF;
  -- F9: an umpire since made a director does not acknowledge his own.
  IF c.confirmed_by = app_user_id() THEN RETURN 'cannot_acknowledge_your_own'; END IF;
  IF c.disputed_at IS NOT NULL AND c.dispute_cleared_at IS NULL THEN RETURN 'under_review'; END IF;
  v_block := result_confirm_blocker(p_match);
  IF v_block IS NOT NULL AND v_block <> 'already_official' THEN RETURN v_block; END IF;
  IF result_hand_on_log(p_match, app_user_id()) IS NOT NULL THEN RETURN 'you_wrote_this_log'; END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION result_ack_refusal(uuid) FROM PUBLIC;

-- Acknowledge (Kameel, 2 Dec 2026): the result's confirmer stamps the
-- umpire's standing confirmation. The result is official from now, and both
-- sides are told as a confirmation tells them.
--   support_session · not_permitted · not_confirmed · already_official ·
--   cannot_acknowledge_your_own · under_review · innings_unsealed ·
--   amendment_pending · ball_held · you_wrote_this_log
CREATE OR REPLACE FUNCTION match_result_acknowledge(p_match uuid)
RETURNS TABLE (ok boolean, reason text, confirmation_id uuid) AS $$
DECLARE
  v_me  uuid := app_user_id();
  v_why text;
  v_at  timestamptz;
  v_hash text;
  c match_result_confirmation%ROWTYPE;
BEGIN
  IF app_support_access_id() IS NOT NULL AND v_me IS NOT NULL THEN
    RETURN QUERY SELECT false, 'support_session'::text, NULL::uuid; RETURN;
  END IF;
  IF v_me IS NULL OR app_pad_scoped() OR result_confirm_as(p_match) IS NULL THEN
    RETURN QUERY SELECT false, 'not_permitted'::text, NULL::uuid; RETURN;
  END IF;
  PERFORM 1 FROM scoring_session x WHERE x.match_id = p_match FOR UPDATE;
  PERFORM match_conditions_lock(p_match);
  v_why := result_ack_refusal(p_match);
  IF v_why IS NOT NULL THEN
    RETURN QUERY SELECT false, v_why, NULL::uuid; RETURN;
  END IF;
  SELECT r.result_hash INTO v_hash FROM match_result_compute(p_match) r;
  SELECT * INTO c FROM match_result_confirmation x
   WHERE x.match_id = p_match AND x.lapsed_at IS NULL AND x.withdrawn_at IS NULL
     AND x.head_seq = match_head_seq(p_match) AND x.result_hash = v_hash FOR UPDATE;
  -- F9: lapsed between the refusal and the lock (a status change takes neither).
  IF NOT FOUND OR c.acknowledged_at IS NOT NULL THEN
    RETURN QUERY SELECT false, 'not_confirmed'::text, NULL::uuid; RETURN;
  END IF;
  v_at := clock_timestamp();
  UPDATE match_result_confirmation
     SET acknowledged_by = v_me, acknowledged_at = v_at,
         notice_ids = result_official_notices(p_match, 'official', v_at)
   WHERE id = c.id;
  RETURN QUERY SELECT true, NULL::text, c.id;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION match_result_acknowledge(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION match_result_acknowledge(uuid) TO scrbrd_app;

-- Withdraw his own (D14): db/114's, with the umpire as a confirmer. Said to
-- both sides only where the result had been official.
CREATE OR REPLACE FUNCTION match_result_confirmation_withdraw(p_confirmation uuid, p_note text)
RETURNS TABLE (ok boolean, reason text) AS $$
DECLARE
  v_me uuid := app_user_id();
  c match_result_confirmation%ROWTYPE;
  v_at timestamptz;
BEGIN
  IF app_support_access_id() IS NOT NULL AND v_me IS NOT NULL THEN
    RETURN QUERY SELECT false, 'support_session'::text; RETURN;
  END IF;
  SELECT * INTO c FROM match_result_confirmation x WHERE x.id = p_confirmation;
  IF NOT FOUND OR c.confirmed_by IS DISTINCT FROM v_me OR result_confirm_role(c.match_id) IS NULL THEN
    RETURN QUERY SELECT false, 'not_permitted'::text; RETURN;
  END IF;
  IF p_note IS NULL OR length(btrim(p_note)) < 10 THEN RETURN QUERY SELECT false, 'note_required'::text; RETURN; END IF;
  PERFORM match_conditions_lock(c.match_id);
  SELECT * INTO c FROM match_result_confirmation x WHERE x.id = p_confirmation FOR UPDATE;
  IF c.lapsed_at IS NOT NULL OR c.withdrawn_at IS NOT NULL THEN
    RETURN QUERY SELECT false, 'not_standing'::text; RETURN;
  END IF;
  v_at := clock_timestamp();
  IF NOT result_window_open(c.id) THEN RETURN QUERY SELECT false, 'window_closed'::text; RETURN; END IF;
  UPDATE match_result_confirmation SET withdrawn_by = v_me, withdrawn_at = v_at, withdrawn_note = btrim(p_note)
   WHERE id = c.id;
  PERFORM result_official_unsay(c.notice_ids);
  IF c.confirmed_as <> 'umpire' OR c.acknowledged_at IS NOT NULL THEN
    PERFORM result_official_notices(c.match_id, 'withdrawn', v_at);
  END IF;
  RETURN QUERY SELECT true, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION match_result_confirmation_withdraw(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION match_result_confirmation_withdraw(uuid, text) TO scrbrd_app;


-- ── 7 · The read (db/114's, with the umpire, the acknowledgement and Pending) ──
-- New columns, last: umpire_confirmed_at (an umpire's standing confirmation
-- awaiting acknowledgement, staff only), acknowledged_at, completed_at and
-- pending_since (staff only), confirm_as (the role word the caller would
-- confirm under: 'umpire' words the sheet), can_acknowledge. State: staff read
-- 'pending' for a provisional result 48 hours past its completion; everybody
-- else reads 'provisional', and the official time is the acknowledgement's.
DROP FUNCTION IF EXISTS match_official_state(uuid);
CREATE FUNCTION match_official_state(p_match uuid)
RETURNS TABLE (state text, staff boolean, confirmation_id uuid, confirmed_at timestamptz, confirmed_as text,
               head_seq integer, window_closes_at timestamptz,
               disputed_at timestamptz, disputed_as text, dispute_note text, dispute_cleared_at timestamptz,
               was_official_at timestamptz, lapsed_at timestamptz, lapsed_reason text, withdrawn_at timestamptz,
               withdrawn_note text, blocked_by text, confirmer text,
               can_confirm boolean, confirm_refusal text, can_dispute boolean, can_clear boolean, can_withdraw boolean,
               umpire_confirmed_at timestamptz, acknowledged_at timestamptz, completed_at timestamptz,
               pending_since timestamptz, confirm_as text, can_acknowledge boolean, umpire_also text) AS $$
DECLARE
  o record;
  q record;
  v_staff boolean;
  v_note_reader boolean;
  v_comp uuid;
  v_w text;
  v_me uuid := app_user_id();
  v_open boolean;
  v_ack timestamptz;
  v_pending timestamptz;
  v_done timestamptz;
  v_awaits boolean;
  v_was timestamptz;
BEGIN
  IF NOT match_result_readable(p_match) AND NOT result_umpire_holds(p_match) THEN RETURN; END IF;
  SELECT * INTO o FROM match_official_core(p_match);
  IF NOT FOUND THEN RETURN; END IF;
  v_staff := result_staff(p_match);
  SELECT m.competition_id INTO v_comp FROM match m WHERE m.id = p_match;
  SELECT x.acknowledged_at INTO v_ack FROM match_result_confirmation x WHERE x.id = o.standing_id;
  -- an umpire's matching confirmation nobody has acknowledged yet
  v_awaits := o.standing_id IS NOT NULL AND o.confirmed_as = 'umpire' AND v_ack IS NULL;
  v_pending := result_pending_since(p_match, o.state);
  IF NOT v_staff THEN
    RETURN QUERY SELECT CASE WHEN o.state = 'under_review' THEN 'provisional' ELSE o.state END, false,
      NULL::uuid, CASE WHEN o.state = 'official' THEN coalesce(v_ack, o.confirmed_at) END, NULL::text, o.head_seq, NULL::timestamptz,
      NULL::timestamptz, NULL::text, NULL::text, NULL::timestamptz,
      NULL::timestamptz, CASE WHEN o.state IN ('provisional', 'not_finished') THEN o.lapsed_at END,
      NULL::text, NULL::timestamptz, NULL::text, NULL::text, NULL::text,
      false, NULL::text, false, false, false,
      NULL::timestamptz, NULL::timestamptz, NULL::timestamptz, NULL::timestamptz, NULL::text, false, NULL::text;
    RETURN;
  END IF;
  v_note_reader := o.disputed_by IS NOT NULL
                   AND (result_scope_holds(p_match, 'organiser')
                        OR o.disputed_by = v_me
                        OR (v_comp IS NULL AND (result_scope_holds(p_match, 'home_school') OR result_scope_holds(p_match, 'away_school')))
                        OR EXISTS (SELECT 1 FROM match m WHERE m.id = p_match
                                      AND ((o.disputed_as = 'home_school'
                                            AND app_can('audit.read', m.school_id, m.team_code, '00000000-0000-0000-0000-000000000000'::uuid, m.id))
                                           OR (o.disputed_as = 'away_school' AND m.away_school_id IS NOT NULL
                                               AND app_can('audit.read', m.away_school_id, m.away_team_code,
                                                           '00000000-0000-0000-0000-000000000000'::uuid, m.id)))));
  SELECT * INTO q FROM match_confirmable(p_match);
  v_open := result_window_open(o.standing_id);
  IF result_scope_holds(p_match, 'organiser') OR (o.last_id IS NOT NULL AND
                       (SELECT x.confirmed_by FROM match_result_confirmation x WHERE x.id = o.last_id) = v_me) THEN
    SELECT x.withdrawn_note INTO v_w FROM match_result_confirmation x WHERE x.id = o.last_id;
  END IF;
  SELECT k.completed_at INTO v_done FROM match_completion k WHERE k.match_id = p_match;
  -- F8 (Kameel, 3 Dec 2026): "was official" only of a row that was — any
  -- confirmer's but an umpire's, or an umpire's once acknowledged (its time).
  SELECT CASE WHEN x.confirmed_as <> 'umpire' THEN x.confirmed_at ELSE x.acknowledged_at END INTO v_was
    FROM match_result_confirmation x WHERE x.id = o.last_id;
  RETURN QUERY SELECT CASE WHEN v_pending IS NOT NULL THEN 'pending' ELSE o.state END, true, o.standing_id,
    o.confirmed_at, o.confirmed_as, o.head_seq, o.window_closes_at,
    o.disputed_at, o.disputed_as,
    CASE WHEN v_note_reader AND o.standing_id IS NOT NULL
         THEN (SELECT x.dispute_note FROM match_result_confirmation x WHERE x.id = o.standing_id) END,
    o.dispute_cleared_at,
    v_was, o.lapsed_at, o.lapsed_reason, o.withdrawn_at, v_w, o.blocked_by,
    CASE WHEN o.standing_id IS NOT NULL AND o.confirmed_by = v_me THEN 'you' END,
    coalesce(q.ok, false), CASE WHEN q.reason IS DISTINCT FROM 'not_permitted' THEN q.reason END,
    -- may dispute (query): a standing result — official, or an umpire's
    -- awaiting acknowledgement — the window open, a holder of either side or
    -- the organiser, not its confirmer
    ((o.state = 'official' OR (o.state = 'provisional' AND v_awaits)) AND v_open AND o.disputed_at IS NULL
     AND o.confirmed_by IS DISTINCT FROM v_me
     AND (result_dispute_as(p_match) IS NOT NULL OR result_umpire_holds(p_match))),
    (o.state = 'under_review' AND (o.disputed_by IS DISTINCT FROM v_me OR v_awaits)
     AND CASE WHEN v_comp IS NOT NULL THEN result_scope_holds(p_match, 'organiser')
              ELSE result_scope_holds(p_match, 'home_school') OR result_scope_holds(p_match, 'away_school') END),
    (o.standing_id IS NOT NULL AND o.confirmed_by = v_me AND v_open AND result_confirm_role(p_match) IS NOT NULL),
    CASE WHEN v_awaits THEN o.confirmed_at END, v_ack, v_done, v_pending,
    result_confirm_role(p_match),
    (v_awaits AND result_ack_refusal(p_match) IS NULL),
    -- F10: the coach line to the result's directors, the organiser and the umpires, not every scorer
    CASE WHEN result_dispute_as(p_match) IS NOT NULL OR result_umpire_holds(p_match)
         THEN (SELECT x.umpire_also FROM match_result_confirmation x WHERE x.id = o.standing_id) END;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION match_official_state(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION match_official_state(uuid) TO scrbrd_app;

-- The director's and the organiser's list (db/114's), with the umpire's
-- confirmations to acknowledge (kind 'acknowledge') and Pending first.
-- New columns, last: pending_since, completed_at, umpire_confirmed_at.
DROP FUNCTION IF EXISTS results_to_confirm();
CREATE FUNCTION results_to_confirm()
RETURNS TABLE (match_id uuid, starts_at timestamptz, status text, home_label text, away_label text,
               competition_id uuid, kind text, blocked_by text, window_closes_at timestamptz, disputed_at timestamptz,
               pending_since timestamptz, completed_at timestamptz, umpire_confirmed_at timestamptz, umpire_also text) AS $$
  WITH mine AS (
    SELECT m.id, m.starts_at, m.status, m.competition_id,
           coalesce(fixture_side_label(m.school_id, m.team_code), m.team_code, 'Home') AS home_label,
           coalesce(fixture_side_label(m.away_school_id, m.away_team_code), m.opponent, 'Away') AS away_label
      FROM match m
     WHERE m.status IN ('complete', 'abandoned')
       AND m.starts_at > now() - interval '180 days'
       AND app_user_id() IS NOT NULL AND NOT app_pad_scoped()
       AND result_dispute_as(m.id) IS NOT NULL),
  st AS (
    SELECT x.*, o.state, o.disputed_by, o.window_closes_at AS closes, o.disputed_at AS dat, c.ok, c.reason,
           result_confirm_as(x.id) AS conf_as,
           CASE WHEN o.standing_id IS NOT NULL AND o.confirmed_as = 'umpire' AND o.state = 'provisional'
                THEN o.confirmed_at END AS ump_at,
           result_pending_since(x.id, o.state) AS pend,
           (SELECT k.completed_at FROM match_completion k WHERE k.match_id = x.id) AS done,
           (SELECT c2.umpire_also FROM match_result_confirmation c2 WHERE c2.id = o.standing_id) AS also
      FROM mine x
     CROSS JOIN LATERAL match_official_core(x.id) o
     CROSS JOIN LATERAL match_confirmable(x.id) c),
  ack AS (
    SELECT s.*, CASE WHEN s.ump_at IS NOT NULL THEN result_ack_refusal(s.id) END AS ack_why FROM st s)
  SELECT s.id, s.starts_at, s.status, s.home_label, s.away_label, s.competition_id,
         CASE WHEN s.state = 'under_review' THEN 'review'
              WHEN s.ump_at IS NOT NULL AND s.ack_why IS NULL THEN 'acknowledge'
              WHEN s.ump_at IS NULL AND s.ok THEN 'confirm' ELSE 'blocked' END,
         CASE WHEN s.state = 'provisional' AND s.ump_at IS NOT NULL THEN s.ack_why
              WHEN s.state = 'provisional' AND NOT s.ok THEN s.reason END,
         CASE WHEN s.state = 'under_review' THEN s.closes END, s.dat,
         s.pend, s.done, s.ump_at, s.also
    FROM ack s
   WHERE (s.state = 'provisional' AND s.conf_as IS NOT NULL
          AND ((s.ump_at IS NOT NULL AND (s.ack_why IS NULL
                                          OR s.ack_why IN ('innings_unsealed', 'amendment_pending', 'ball_held', 'you_wrote_this_log')))
               OR (s.ump_at IS NULL
                   AND (s.ok OR s.reason IN ('innings_unsealed', 'amendment_pending', 'ball_held', 'you_wrote_this_log')))))
      OR (s.state = 'under_review'
          AND (s.disputed_by = app_user_id()
               OR CASE WHEN s.competition_id IS NOT NULL THEN result_scope_holds(s.id, 'organiser') ELSE true END))
   ORDER BY (s.pend IS NULL), s.starts_at, s.id
   LIMIT 200
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION results_to_confirm() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION results_to_confirm() TO scrbrd_app;


-- ── 8 · The reminder (Kameel: "a reminder notification to approve all
--        outstanding fixtures results") ─────────────────────────────
-- The sweep's ledger: one row per reader per Johannesburg day it wrote.
CREATE TABLE IF NOT EXISTS result_ack_reminder (
  person_id  uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  day        date NOT NULL,
  notice_id  uuid NOT NULL REFERENCES notification(id) ON DELETE CASCADE,
  match_ids  uuid[] NOT NULL CHECK (cardinality(match_ids) > 0),
  written_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (person_id, day)
);
COMMENT ON TABLE result_ack_reminder IS
  'db/182: the reminders result_ack_reminders() wrote, one per reader per Johannesburg day: once a day, never twice.';
ALTER TABLE result_ack_reminder ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON result_ack_reminder FROM PUBLIC;
REVOKE ALL ON result_ack_reminder FROM scrbrd_app;

-- The sweep. For every person who may stand behind results (a live
-- assignment of a role holding result.confirm, the platform's own key
-- excepted), the results outstanding for him — finished 48 hours or more
-- ago (within 180 days, and after the paste: K2), not official, not under
-- review, nothing in the way of acting on it (F4), his to acknowledge or
-- confirm (result_confirm_as(), asked as him), his hand not on the log —
-- and, where there are any, one notice a day: the first run of the day from
-- 08:00 to 20:00 Johannesburg (the red-team's F2, Kameel 3 Dec 2026: never in
-- the night, never at a deploy's boot outside those hours); never two in one
-- day. A new notice retracts his older
-- ones; none outstanding retracts them all (superseded, saying nothing).
-- Returns the notices written. Never names a child: sides and dates only.
-- result_ack_reminders_at(p_at) is the sweep as at a given moment (the
-- owner's: db/99 runs the days through it); result_ack_reminders() is the
-- application's, at now().
CREATE OR REPLACE FUNCTION result_ack_reminders_at(p_at timestamptz) RETURNS integer AS $$
DECLARE
  v_old     text := current_setting('app.user_id', true);
  v_now     timestamptz := p_at;
  v_day     date := (p_at AT TIME ZONE 'Africa/Johannesburg')::date;
  -- F2: written only from 08:00 to 20:00 Johannesburg.
  v_awake   boolean := (p_at AT TIME ZONE 'Africa/Johannesburg')::time >= time '08:00'
                       AND (p_at AT TIME ZONE 'Africa/Johannesburg')::time < time '20:00';
  v_out     uuid[];
  p         record;
  v_ids     uuid[];
  v_first   uuid;
  v_as      text;
  v_school  uuid;
  v_list    text;
  v_n       integer;
  v_id      uuid;
  n         integer := 0;
  rx        record;
BEGIN
  -- Outstanding for somebody: finished after the paste (K2), 48 hours on,
  -- provisional, and nothing in the way of acting on it (F4).
  SELECT coalesce(array_agg(k.match_id ORDER BY k.completed_at, k.match_id), '{}') INTO v_out
    FROM match_completion k JOIN match m ON m.id = k.match_id
   WHERE m.status IN ('complete', 'abandoned') AND NOT k.finished_before_paste
     AND k.completed_at <= v_now - interval '48 hours' AND k.completed_at > v_now - interval '180 days'
     AND (SELECT o.state FROM match_official_core(k.match_id) o) = 'provisional'
     AND result_actionable(k.match_id);

  FOR p IN
    SELECT DISTINCT a.person_id
      FROM role_assignment a JOIN role_capability rc ON rc.role = a.role AND rc.capability = 'result.confirm'
     WHERE a.active AND a.role <> 'superadmin'
       AND (a.valid_from IS NULL OR a.valid_from <= v_day)
       AND (a.valid_until IS NULL OR a.valid_until > v_day)
       AND (a.expires_at IS NULL OR a.expires_at > v_now)
    UNION
    SELECT r.person_id FROM result_ack_reminder r JOIN notification nt ON nt.id = r.notice_id WHERE nt.retracted_at IS NULL
  LOOP
    PERFORM set_config('app.user_id', p.person_id::text, true);
    SELECT coalesce(array_agg(o.id ORDER BY o.ord), '{}') INTO v_ids
      FROM unnest(v_out) WITH ORDINALITY o(id, ord)
     WHERE result_confirm_as(o.id) IS NOT NULL AND result_hand_on_log(o.id, p.person_id) IS NULL;
    v_n := cardinality(v_ids);
    IF v_n = 0 THEN
      FOR rx IN SELECT r.notice_id FROM result_ack_reminder r JOIN notification t ON t.id = r.notice_id
                WHERE r.person_id = p.person_id AND t.retracted_at IS NULL LOOP
        PERFORM notification_retract(rx.notice_id, 'superseded', false);
      END LOOP;
      CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM result_ack_reminder r WHERE r.person_id = p.person_id AND r.day = v_day) THEN CONTINUE; END IF;
    IF NOT v_awake THEN CONTINUE; END IF;

    v_first := v_ids[1];
    v_as := result_confirm_as(v_first);
    SELECT CASE WHEN v_as = 'organiser' THEN coalesce(competition_organiser(m.competition_id), m.school_id)
                WHEN v_as = 'away_school' THEN m.away_school_id ELSE m.school_id END
      INTO v_school FROM match m WHERE m.id = v_first;
    SELECT string_agg(coalesce(fixture_side_label(m.school_id, m.team_code), m.team_code, 'Home') || ' v '
                      || coalesce(fixture_side_label(m.away_school_id, m.away_team_code), m.opponent, 'Away')
                      || ' (' || to_char(m.starts_at AT TIME ZONE 'Africa/Johannesburg', 'FMDD Mon') || ')', '; ' ORDER BY o.ord)
      INTO v_list
      FROM unnest(v_ids[1:8]) WITH ORDINALITY o(id, ord) JOIN match m ON m.id = o.id;
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                              required_capability, is_public, subject_kind, subject_id, recipient_id, expires_at)
    VALUES (v_school, NULL, 'school', 'fixture', 'medium',
            'Results to confirm · ' || v_n || ' outstanding',
            CASE WHEN v_n = 1 THEN 'One result has waited more than 48 hours for you: ' ELSE v_n || ' results have waited more than 48 hours for you: ' END
              || v_list || CASE WHEN v_n > 8 THEN '; and ' || (v_n - 8) || ' more' ELSE '' END
              || '. Acknowledge or query each one; until then the public reads it as provisional.',
            'result.confirm', false, 'match', v_first, p.person_id, v_now + interval '7 days')
    RETURNING id INTO v_id;
    -- Yesterday's (and any older) notice gives way to today's.
    FOR rx IN SELECT r.notice_id FROM result_ack_reminder r JOIN notification t ON t.id = r.notice_id
              WHERE r.person_id = p.person_id AND t.retracted_at IS NULL AND t.id <> v_id LOOP
      PERFORM notification_retract(rx.notice_id, 'superseded', false);
    END LOOP;
    INSERT INTO result_ack_reminder (person_id, day, notice_id, match_ids, written_at) VALUES (p.person_id, v_day, v_id, v_ids, v_now);
    n := n + 1;
  END LOOP;
  PERFORM set_config('app.user_id', coalesce(v_old, ''), true);
  RETURN n;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('app.user_id', coalesce(v_old, ''), true);
  RAISE;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION result_ack_reminders_at(timestamptz) FROM PUBLIC;

CREATE OR REPLACE FUNCTION result_ack_reminders() RETURNS integer AS $$
  SELECT result_ack_reminders_at(now())
$$ LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
REVOKE ALL ON FUNCTION result_ack_reminders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION result_ack_reminders() TO scrbrd_app;


-- ── 9 · A managed host's API roles reach none of it ────────────────
DO $managed$
DECLARE r text; f text;
BEGIN
  -- service_role too (V4, the red-team's pre-paste check): Supabase's default
  -- privileges grant it EXECUTE on new functions, and the closing check
  -- refuses any grant but the application's.
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON match_completion, result_ack_reminder FROM %I', r);
      FOREACH f IN ARRAY ARRAY[
          'match_completion_stamp()', 'match_umpire_is(uuid,uuid)', 'match_umpire_also(uuid,uuid)', 'match_result_dispute(uuid,text)', 'result_umpire_holds(uuid)', 'result_confirm_role(uuid)',
          'result_ack_refusal(uuid)', 'result_pending_since(uuid,text)', 'match_result_acknowledge(uuid)',
          'result_umpire_lapse_notices(uuid,text,timestamptz,uuid)', 'result_ack_reminders()',
          'result_window_closes(uuid)', 'result_window_open(uuid)', 'result_actionable(uuid)',
          'result_query_cleared_notice(uuid,timestamptz)', 'match_result_dispute_clear(uuid,text)', 'result_ack_reminders_at(timestamptz)', 'match_official_state(uuid)', 'results_to_confirm()'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r);
      END LOOP;
    END IF;
  END LOOP;
END $managed$;


-- ── Refuse to commit a file that did not do what it says ───────────
DO $check$
DECLARE f text; v text;
BEGIN
  -- The doors: definers, pinned, the application's EXECUTE and nobody else's.
  FOREACH f IN ARRAY ARRAY['match_confirmable(uuid)', 'match_result_confirm(uuid)', 'match_result_acknowledge(uuid)', 'match_result_dispute(uuid,text)',
                           'match_result_dispute_clear(uuid,text)',
                           'match_result_confirmation_withdraw(uuid,text)', 'match_official_state(uuid)',
                           'results_to_confirm()', 'result_ack_reminders()'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = f::regprocedure AND prosecdef
                      AND 'search_path=pg_catalog, public, pg_temp' = ANY (coalesce(proconfig, '{}'))) THEN
      RAISE EXCEPTION 'db/182: % is not SECURITY DEFINER with a pinned search_path', f;
    END IF;
    IF NOT has_function_privilege('scrbrd_app', f::regprocedure, 'EXECUTE') THEN
      RAISE EXCEPTION 'db/182: the application cannot call %', f;
    END IF;
    SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') || ':' || a.privilege_type, ', ') INTO v
      FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = f::regprocedure AND a.grantee <> p.proowner
       AND NOT (a.grantee = 'scrbrd_app'::regrole AND a.privilege_type = 'EXECUTE');
    IF v IS NOT NULL THEN RAISE EXCEPTION 'db/182: % grants %', f, v; END IF;
  END LOOP;
  -- The internal ones: the owner's alone.
  FOREACH f IN ARRAY ARRAY['match_umpire_is(uuid,uuid)', 'match_umpire_also(uuid,uuid)', 'result_umpire_holds(uuid)', 'result_confirm_role(uuid)',
                           'result_ack_refusal(uuid)', 'result_pending_since(uuid,text)', 'match_completion_stamp()',
                           'result_ack_reminders_at(timestamptz)', 'result_umpire_lapse_notices(uuid,text,timestamptz,uuid)',
                           'result_window_closes(uuid)', 'result_window_open(uuid)', 'result_actionable(uuid)',
                           'result_query_cleared_notice(uuid,timestamptz)',
                           'result_staff(uuid)', 'result_official_at(uuid,text)', 'match_official_core(uuid)', 'result_lapse(uuid,text)'] LOOP
    SELECT string_agg(coalesce(nullif(a.grantee, 0)::regrole::text, 'PUBLIC') || ':' || a.privilege_type, ', ') INTO v
      FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE p.oid = f::regprocedure AND a.grantee <> p.proowner;
    IF v IS NOT NULL THEN RAISE EXCEPTION 'db/182: % grants %', f, v; END IF;
  END LOOP;
  -- The application reads neither table, and writes nothing on them.
  IF has_table_privilege('scrbrd_app', 'match_completion', 'SELECT') OR has_table_privilege('scrbrd_app', 'match_completion', 'INSERT')
     OR has_table_privilege('scrbrd_app', 'result_ack_reminder', 'SELECT') OR has_table_privilege('scrbrd_app', 'result_ack_reminder', 'INSERT')
     OR has_column_privilege('scrbrd_app', 'match_result_confirmation', 'acknowledged_by', 'SELECT')
     OR has_column_privilege('scrbrd_app', 'match_result_confirmation', 'umpire_also', 'SELECT')
     OR has_column_privilege('scrbrd_app', 'match_result_confirmation', 'lapse_notice_ids', 'SELECT') THEN
    RAISE EXCEPTION 'db/182: the application reaches match_completion, result_ack_reminder or who acknowledged';
  END IF;
  -- An unacknowledged umpire's confirmation that lapses tells the umpire and the acknowledgers.
  IF position('result_umpire_lapse_notices(' IN (SELECT prosrc FROM pg_proc WHERE oid = 'result_lapse(uuid,text)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'db/182: result_lapse() does not tell the umpire and the acknowledgers of a lapse';
  END IF;
  -- Official asks the acknowledgement.
  IF position('acknowledged_at IS NOT NULL' IN (SELECT prosrc FROM pg_proc WHERE oid = 'result_official_at(uuid,text)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'db/182: result_official_at() does not ask the acknowledgement';
  END IF;
  -- Every finished match has its completion.
  IF EXISTS (SELECT 1 FROM match m WHERE m.status IN ('complete', 'abandoned')
                AND NOT EXISTS (SELECT 1 FROM match_completion k WHERE k.match_id = m.id)) THEN
    RAISE EXCEPTION 'db/182: a finished match has no completion time';
  END IF;
END $check$;

RESET lock_timeout;
