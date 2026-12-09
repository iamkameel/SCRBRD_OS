-- ══════════════════════════════════════════════════════════════════
--  189 · A suspended umpire stops deciding; a boy's family keeps his reason
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. Kameel's decisions of 9 Dec 2026. Its proof is db/99 §164
-- (the umpire), §165 (the by-name notices) and §166 (the reason). Every
-- name in this file is invented.
--
-- 1. WHO DECIDES A FINISHED MATCH'S CHECK BOOK ACTS ONLY WHILE HE MAY
--    ("Yes, stop him"). db/183 fixes at the finish who settles what the
--    check book leaves (K2): the umpires appointed then, or whom the
--    platform reassigns it to. The list still fixes *who*: the home school
--    withdrawing him moves nothing, as K2 decided. It no longer fixes
--    *whether he may still act*: a person on that list decides only while
--    he holds a live `official` assignment reaching the fixture (active,
--    in its dates, not expired, not suspended, the duty's own linked
--    assignment where it has one) and no umpire duty of his at the match
--    is suspended. These are db/182's match_umpire_is() tests, bar its
--    `not withdrawn` (K2's). Withdrawing a linked duty revokes the
--    assignment that is its own (db/34's trigger); that revocation is the
--    withdrawal and, as K2 decided, moves nothing: the linked assignment of
--    a withdrawn duty still counts while its dates and no suspension say
--    otherwise. Revoked while the duty stands, it has ended, and counts
--    for nothing. KNOWN AND LEFT (no schema change now): the duty records
--    no withdrawal time, so a linked assignment revoked while the duty
--    stood and the duty withdrawn later reads as a withdrawal, and he
--    decides again; db/99 §164 (revoked, then withdrawn) holds today's
--    answer so a change to it is seen. A suspension is never read this
--    way: an open duty_suspension stops him whatever else happened.
--    A match whose fixed umpires all fail decides
--    nothing until the platform reassigns it (check_book_umpire_reassign(),
--    db/183); its approver does not take it over, because the match is
--    still one with an umpire (check_book_umpired(), unchanged).
--    Through check_book_decider() this reaches every door that asks it:
--    the umpire's read of the held rows, quarantine_resolve(),
--    second_account_amend(), check_book_decisions().
--
-- 2. A RETIREMENT'S REASON REACHES THE BOY'S OWN FAMILY, AND HIM ("Yes, his
--    own match"). db/118 keeps a retirement's reason (and a bowler change's)
--    for a reader who holds fixture.read at the school of the boy it is
--    about. For a retirement (its batter) and a Law 41 suspension (its
--    bowler), a reader with a live guardian or self link to that boy now
--    keeps it too (db/116's reader_linked_to(), the test db/187's
--    my_child_left_on() asks), whatever school the boy is at now: the
--    matches he played read for his family as they did
--    (DEPARTED_FAMILY.md §2). Not a bowler change mid-over: its player is
--    the boy coming on, and the reason is about the one who went off, so a
--    link to the boy coming on would hand his family a team-mate's reason.
--    Nobody else gains it: the link is to the boy the reason is about,
--    never to another boy in the match. A platform-wide caller still reads
--    none (db/118).
--
-- WHAT IT DOES NOT CHANGE: any table, column, policy or capability;
-- check_book_umpired(), check_book_decider(), the finish trigger and the
-- reassignment door; who reads the log; a dismissal's words.
--
-- WHO MAY CALL WHAT: both functions keep their signature, SECURITY
-- DEFINER, STABLE, pinned search_path, owner and grants (CREATE OR
-- REPLACE): scrbrd_app alone, never PUBLIC, nor a managed host's anon,
-- authenticated or service_role (db/157).
--
-- TO PASTE: after db/183 and db/118 (the guard refuses without them), as
-- the schema owner, as one run (the SQL Editor's single run, or
-- psql -1 -v ON_ERROR_STOP=1 -f). Safe at any time, match day included.
-- Safe to paste twice: each body it replaces is checked by the md5 of its
-- source, whitespace folded, and must be the one this file was written
-- against (main at db/187) or this file's own. It does not depend on db/188.


-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
DECLARE
  f   text;
  h   text;
  -- each function: the md5 of the body it replaces, and of its own
  want CONSTANT jsonb := '{
    "check_book_umpire_is(uuid,uuid)":                     ["1711319740253331a3472891f256bd8b", "0d93ff9a5f2bfe09d9d620b038a6f731"],
    "ball_event_payload_seen(uuid,text,text,uuid,jsonb)":  ["f9912547de386ca93e02ecf69a3cb531", "8ed1415fd136b314c175ca6c69d5f799"]
  }';
BEGIN
  IF to_regclass('check_book_umpire') IS NULL OR to_regprocedure('match_umpire_is(uuid,uuid)') IS NULL
     OR to_regclass('duty_suspension') IS NULL OR to_regprocedure('reader_linked_to(uuid)') IS NULL
     OR to_regprocedure('app_is_platform_wide()') IS NULL THEN
    RAISE EXCEPTION 'db/189 needs db/183 (the check book), db/182, db/118, db/116 and db/34: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT p.proowner FROM pg_proc p WHERE p.oid = 'check_book_umpire_is(uuid,uuid)'::regprocedure), 'MEMBER') THEN
    RAISE EXCEPTION 'db/189: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  FOR f IN SELECT key FROM jsonb_each(want) LOOP
    SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) INTO h FROM pg_proc p WHERE p.oid = f::regprocedure;
    IF h IS NULL OR h NOT IN (want->f->>0, want->f->>1) THEN
      RAISE EXCEPTION 'db/189: % is neither the body this file replaces nor its own (md5 of its folded source %); read what changed it before pasting', f, h;
    END IF;
  END LOOP;
END $guard$;


-- ══════════════════════════════════════════════════════════════════
--  1 · Who settles a finished match's check book, while he may
-- ══════════════════════════════════════════════════════════════════
-- Is this person the umpire who settles this match's check book: one of
-- those fixed at its finish (K2) who may still act, or, before it, an
-- appointed umpire now. db/183's body with one test (marked db/189) in the
-- fixed branch.
CREATE OR REPLACE FUNCTION check_book_umpire_is(p_match uuid, p_user uuid) RETURNS boolean AS $$
  SELECT p_user IS NOT NULL AND CASE
    WHEN EXISTS (SELECT 1 FROM check_book_umpire f WHERE f.match_id = p_match)
      THEN EXISTS (SELECT 1 FROM check_book_umpire f WHERE f.match_id = p_match AND p_user = ANY (f.umpires))
           -- db/189 {
           -- The list fixes who (a withdrawal moves nothing, K2); he acts
           -- only while his official assignment reaching the fixture is
           -- live and not suspended, and no umpire duty of his here is
           -- suspended: match_umpire_is()'s tests bar `not withdrawn`.
           -- Withdrawing a linked duty revokes its own assignment (db/34);
           -- that revocation is the withdrawal's, and moves nothing either.
           AND EXISTS (
             SELECT 1
               FROM match m
               JOIN match_official o ON o.match_id = m.id AND o.duty = 'umpire' AND o.person_id = p_user
              WHERE m.id = p_match
                AND EXISTS (SELECT 1 FROM role_assignment a
                             WHERE a.person_id = p_user AND a.role = 'official'
                               AND (a.active OR (o.withdrawn AND a.id = o.assignment_id))
                               AND (a.valid_from IS NULL OR a.valid_from <= sa_today())
                               AND (a.valid_until IS NULL OR a.valid_until > sa_today())
                               AND (a.expires_at IS NULL OR a.expires_at > now())
                               AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
                               AND (a.school_id IS NULL OR a.school_id = m.school_id OR a.school_id = m.away_school_id)
                               AND (a.fixture_id IS NULL OR a.fixture_id = m.id)
                               AND (o.assignment_id IS NULL OR a.id = o.assignment_id)))
           AND NOT EXISTS (
             SELECT 1 FROM match_official o JOIN duty_suspension d ON d.duty_id = o.id AND d.lifted_at IS NULL
              WHERE o.match_id = p_match AND o.duty = 'umpire' AND o.person_id = p_user)
           -- db/189 }
    ELSE coalesce(match_umpire_is(p_match, p_user), false)
  END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  2 · A retirement's reason, and a bowler change's: the boy's own family
-- ══════════════════════════════════════════════════════════════════
/**
 * A ball_event payload of match `p_match` as this reader may have it
 * (db/118 (3) and (4)). The match is asked of app_can() as the fixture, so a
 * one-fixture assignment counts for its own fixture, and a pad resume
 * credential (db/50) answers for its own match only. `p_bowler` is the row's
 * bowler_id; a bowler the pad knows only by a typed name is in the payload.
 * db/189: a live guardian or self link to the boy the reason is about keeps
 * it too, wherever he is at school now; not for a bowler change, whose
 * player is the boy coming on.
 */
CREATE OR REPLACE FUNCTION ball_event_payload_seen(p_match uuid, p_kind text, p_ball_type text, p_bowler uuid, p_payload jsonb)
RETURNS jsonb AS $$
  SELECT CASE
    WHEN p_payload IS NULL OR NOT (p_payload ? 'reason') OR p_kind IS NULL
         OR p_kind NOT IN ('retire', 'bowler', 'bowler_suspended') THEN p_payload
    -- A retirement that is a dismissal is on the scorecard, reason and all.
    WHEN p_kind = 'retire' AND p_ball_type = 'W' AND p_payload->>'reason' IN ('out', 'timed_out') THEN p_payload
    -- The reader holds fixture.read at the school of the boy the reason is
    -- about, or a live link to him (db/189), and is not platform-wide
    -- (Kameel, 28 October 2026).
    WHEN NOT app_is_platform_wide()
     AND EXISTS (SELECT 1 FROM player p
                  WHERE p.id::text = lower(CASE WHEN p_kind = 'retire' THEN p_payload->>'batter'
                                                ELSE coalesce(p_bowler::text, p_payload->>'bowler') END)
                    AND (app_can('fixture.read', p.school_id, '*'::text,
                                 '00000000-0000-0000-0000-000000000000'::uuid, p_match)
                         -- db/189: not a bowler change, whose player is the
                         -- boy coming on, not the one the reason is about.
                         OR (p_kind <> 'bowler' AND reader_linked_to(p.id)))) THEN p_payload
    WHEN p_kind = 'retire' THEN jsonb_set(p_payload, '{reason}', to_jsonb('not out'::text))
    -- A bowler change or a suspension: that it happened (and a suspension's
    -- scope), never why.
    ELSE p_payload - 'reason'
  END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  3 · Who may call them: the application alone, as before
-- ══════════════════════════════════════════════════════════════════
DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['check_book_umpire_is(uuid,uuid)', 'ball_event_payload_seen(uuid,text,text,uuid,jsonb)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f::regprocedure);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f::regprocedure);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF to_regrole(r) IS NOT NULL THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f::regprocedure, r);
      END IF;
    END LOOP;
  END LOOP;
END $grants$;


-- ══════════════════════════════════════════════════════════════════
--  4 · What this file promised, checked in the same paste
-- ══════════════════════════════════════════════════════════════════
-- The behaviour is asserted live in db/99 §164 and §166.
DO $check$
DECLARE p record;
BEGIN
  FOR p IN SELECT x.oid::regprocedure::text AS f, x.prosecdef, x.provolatile, x.proconfig, x.prosrc, x.oid
             FROM pg_proc x
            WHERE x.oid IN ('check_book_umpire_is(uuid,uuid)'::regprocedure,
                            'ball_event_payload_seen(uuid,text,text,uuid,jsonb)'::regprocedure) LOOP
    IF NOT p.prosecdef OR p.provolatile <> 's' OR NOT ('search_path=pg_catalog, public, pg_temp' = ANY (coalesce(p.proconfig, '{}'))) THEN
      RAISE EXCEPTION 'db/189: % is not a pinned STABLE definer', p.f;
    END IF;
    IF has_function_privilege('public', p.oid, 'EXECUTE') OR NOT has_function_privilege('scrbrd_app', p.oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'db/189: % is not the application''s alone', p.f;
    END IF;
    IF position('db/189' IN p.prosrc) = 0 THEN
      RAISE EXCEPTION 'db/189: % does not carry its change', p.f;
    END IF;
    IF p.prosrc ~* '\mcurrent_date\M' THEN
      RAISE EXCEPTION 'db/189: % reads the database''s day (db/128)', p.f;
    END IF;
  END LOOP;
  IF position('app_is_platform_wide()' IN (SELECT prosrc FROM pg_proc WHERE oid = 'ball_event_payload_seen(uuid,text,text,uuid,jsonb)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'db/189: ball_event_payload_seen() unmasks for a platform-wide caller';
  END IF;
  IF position('duty_suspension' IN (SELECT prosrc FROM pg_proc WHERE oid = 'check_book_umpire_is(uuid,uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'db/189: check_book_umpire_is() does not ask whether the fixed umpire is suspended';
  END IF;
END $check$;
