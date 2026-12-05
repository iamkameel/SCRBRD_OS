-- ══════════════════════════════════════════════════════════════════
--  187 · What a family's link reaches after the child has left
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/DEPARTED_FAMILY.md (decided 3 Dec 2026, "All as
-- recommended"; Q1 "No, only his matches", Q2 "No, show it at once"), on
-- ACCOUNT_LIFECYCLE.md §3.5-§3.6 and db/180. Its proof is db/99 §163. Every
-- name in this file is invented (the design's Rohan Pillay).
--
-- THE RULE (§1). A named link (a guardian's, the boy's own `selfaccess`, a
-- named `enquiry`) reaches a school only through a child who is at it; for a
-- child with an open departure (db/180's player_departure, returned_on NULL,
-- left_on today or before), the link reaches that child's own record and the
-- matches he was picked for, and nothing else the school holds. The link
-- itself does not move: its dates, its consents and db/62's rule (a minor's
-- parents keep the link to his eighteenth birthday) are untouched. What
-- changes is what a live link answers when the school asks "is this person
-- one of our families?", which app_can() spells as the all-zeros person.
--
-- ── WHAT IT CHANGES ────────────────────────────────────────────────
--   + player_departed_now(player)   one bit: an open departure in force
--                                   today. Internal (the definers below).
--   + notification_named_to_me(school) and the permissive policy of that
--                                   name on notification (Kameel, 4 Dec
--                                   2026, "One wide door"): a notice
--                                   addressed to her by name, about no
--                                   child, at a school where she holds a
--                                   live assignment, reaches her whatever
--                                   its kind. §6.
--   + my_child_left_on(player)      the day he left, to his own live
--                                   guardian or self link (db/116's
--                                   reader_linked_to()), NULL to anybody
--                                   else and for a boy at school. For
--                                   my_children's `standing` and `left_on`
--                                   and the workspace's leftSubjects
--                                   (services/api). scrbrd_app.
--   ~ app_can() and its two twins, app_can_but_player() (db/129) and
--     app_can_but_scorer() (db/171), each word for word bar its one role
--     line: the named branch's first EXISTS gains one condition,
--     used only for the zeros question: a subject row counts there only when
--     its boy is a pupil of the school asked about (player.school_id) and
--     has no open departure. Asked about the boy himself, as before.
--     No role name and no capability name (ADR 0003); no policy text moves.
--     Every school-reference table, school post and school notice already
--     asks the zeros question (REACH §3.2, §3.7) and answers differently
--     because app_can() does. app_enrolled() (db/81, the platform's
--     catalogues) is not touched.
--   ~ app_enrolled_at(school) (db/107; the read of a school's feature grants,
--     REACH O2): the same condition, the one other "is this person at this
--     school" test a named assignment passes through its subjects.
--   Each change in a body sits between `-- db/187 {` and `-- db/187 }`, or
--   is one line marked db/187: db/99 §163 takes them out again and holds
--   what is left to the md5 this file's guard replaces.
--   ~ Q1, the side's past. A named reader reached his old side's dated rows
--     "through a child on that side that day" in seven functions, not one:
--     side_reach_on() (db/117, and through it db/123's notice_follows_side()
--     and notice_side_read()), my_fixture_ends() and my_sides() (db/106,
--     db/117: the fixture, its satellites, training, posts), the boy's own
--     my_own_side_fixtures() (db/117), news_own_old_side() (db/117, the
--     side's old notices to the boy) and news_plan_reach() (db/96, db/129:
--     a fixture's plan), and my_child_fixtures() (db/100, db/117: the ball
--     log of a child's side's matches). Each dated-side branch through a named link, or
--     through the boy's own account (my_own_boy()), gains the same test as
--     app_can()'s, written inline (no open departure in force for p.id), so
--     the planner joins it as it joins the rest: a child who has left is on
--     no side, on any day. The sheet branches (a boy named on the fixture's
--     sheet, not withdrawn: fixture_end_reach() (3) and (4),
--     my_fixture_ends() (3) and (4), my_own_sheet_fixtures()) are left
--     alone: they are what keep the matches he was picked for, their log,
--     their satellites and a correction's notice.
--   ~ lift_at_school() (db/70, the lift policy's read): a named assignment
--     with a child who has left counts only through a live, verified child
--     at this school who has not left.
--     lift_family_at() (db/70, which lift_driver_standing() and so
--     lift_driver_eligible(), lift_driver_declare() and lift_offer_create()
--     ask): a child who has left is not "a child at the school".
--   ~ lift_is_driver() and lift_my_offers() (db/70): the driver of a lift
--     already on the road (lift_on_the_road(): left, or a boy marked in the
--     car) whose own child has left keeps it, its marks, its passengers and
--     its numbers, as §5 step 2 says ("a boy in the car is never put out").
--     Both asked the zeros question, which a family whose child has left no
--     longer passes. Through lift_driver_family_left(): she still holds the
--     capability about her own boy who has left, by a live link; or, for a
--     lift not ended and met today, her link to him ended today by its date
--     (db/62: he left at eighteen, or it is his eighteenth birthday; Kameel,
--     4 Dec 2026: "Yes, that day only"). A driver whose link was revoked or
--     suspended is refused the marks, as db/76 decided. The lifts she set
--     off on stay hers to read, with their seats, while her link is live
--     (Kameel, 4 Dec 2026: "Yes").
--   ~ player_leave() (db/180): the guardians' notice in its bodies (§6:
--     no other child at the school; another child there; eighteen or older,
--     whose link db/62 ends that day, or ended on his birthday when the
--     leaving is recorded late), and step (11): for each guardian
--     with no other child at the school, her driver's declaration there
--     withdrawn (withdrawn_at, kept as any other). Everything else
--     word for word.
-- Her open lift offers on his old side are NOT a step here: db/70's
-- deferred lift_team_changed trigger already settles them when his
-- membership closes (lift_links_settle(): cancel_kind 'link_ended', each
-- family told "no longer available" and never why, a lift under way
-- untouched). §163 (lifts) holds it.
--
--   ~ A departure already recorded (db/180 to this file): §7 withdraws those
--     guardians' declarations as step (11) would have.
--
-- WHAT IT DOES NOT CHANGE: any table, column, capability or existing
-- policy or grant (one policy is added, §6); the link's dates; consent competence; the public pages; the
-- doors that ask about the boy himself or about her own rows
-- (is_family_of(), my_links, the consent doors, the terms, the concern
-- door and the DSO's name, which ask person_live_at(): her guardian
-- assignment stays live; the three notice doors, which read
-- recipient_id). A staff, spectator or platform reader's answer is the
-- same: the new condition is inside the named branch alone. The plan of a
-- match he was picked for follows the sheet (news_sheet_reach(), db/101,
-- unchanged; Kameel, 4 Dec 2026: "Yes, keep it").
--
-- COST. One probe of player_departure_one_open (player_id, partial on
-- returned_on IS NULL) and one of player's key per named subject row, only
-- for the zeros question.
--
-- WHO MAY CALL WHAT: player_departed_now(uuid), player_leave_other_child(),
-- lift_driver_family_left(): nobody but the definers;
-- my_child_left_on(uuid), notification_named_to_me(uuid): scrbrd_app. Every re-emitted function keeps its
-- signature, SECURITY DEFINER, STABLE or VOLATILE, its pinned search_path,
-- its owner and its grants (CREATE OR REPLACE); none to PUBLIC, nor to a
-- managed host's anon, authenticated or service_role (db/157).
--
-- TO PASTE: after db/180 (the guard refuses without it), as the schema owner
-- (the file refuses any other role), as one run (the SQL Editor's single run,
-- or psql -1 -v ON_ERROR_STOP=1 -f). Safe to paste
-- twice: each body it replaces is checked by the md5 of its source,
-- whitespace folded, and must be the one this file was written against
-- (main at db/186) or this file's own. A body moved by another file since
-- stops the paste and names it. The API it ships with reads
-- my_child_left_on() in every signed-in session (the workspace's
-- leftSubjects), so the schema goes first; the API's start-up check on
-- services/api/expected-migrations.json, which lists 187, refuses to run
-- ahead of it.


-- ── 0 · What this file stands on ───────────────────────────────────
DO $guard$
DECLARE
  f   text;
  h   text;
  -- each function: the md5 of the body it replaces, and of its own
  want CONSTANT jsonb := '{
    "app_can(text,uuid,text,uuid,uuid)":                      ["7ecd1c9fc7c38bafbcad24f8ff6216bc", "0816f4969edfc643c1af5046d6e5f857"],
    "app_can_but_player(text,uuid,text,uuid,uuid)":           ["23e4fb25a4a33d2eb288fb411cea811d", "4862befa39447bd6376f087a9f225334"],
    "app_can_but_scorer(text,uuid,text,uuid,uuid)":           ["62125ecbca9e593df5d71bcda1f149c4", "89a8459f70cfe262bfab1ffe459b8c84"],
    "app_enrolled_at(uuid)":                                  ["8a6731ec3ff3815e1074a45477ef994f", "2f7e37c728dd35b9e442d0a4ab92faba"],
    "side_reach_on(text,uuid,text,uuid,date)":                ["81d5c93a5cc9e61ce1d3b506045da6b7", "92c97754535f862f1fb8b10810788516"],
    "my_fixture_ends(text)":                                  ["20e1d4e3c4c93d3c423586a97e9542f8", "491d99f873b4dd0c79826a20657ae692"],
    "my_own_side_fixtures()":                                 ["3d403c41fe04705cc002c3886b12d073", "c00595f283313ef56a64fc3b8ecb18f3"],
    "my_child_fixtures()":                                    ["34e08f011b45fabf0873be78f107a42b", "c3e4f5bb4fd98c9966f7593dfb45b6e5"],
    "my_sides(text)":                                         ["5ef53bb8be32516980daad2a1f22e5ec", "cc329158babd067da5930c90c4b0b3ca"],
    "news_own_old_side(uuid,text,date)":                      ["8190c60ef6510cefa2954623242d6749", "424fc15fa6981003eb11a6c4dd2b4e8c"],
    "news_plan_reach(uuid,text,date)":                        ["2da22ae8c9bad2100509e99225d2b4c1", "436b2e86c1decb059c549ecad92c2225"],
    "lift_at_school(uuid)":                                   ["8f5524e99181f7daad9810aafe3445e8", "c499100d89c75edf2daf8757f5a17729"],
    "lift_family_at(uuid,uuid,text)":                         ["4951f14ccbd1885c48bb239f789474f7", "f92611ea53315896eccfa7986097f3c5"],
    "lift_is_driver(lift_offer)":                             ["765b8065246f744a0e2710bc622189e9", "62ca505e8c218965448259a25fb1842f"],
    "lift_my_offers()":                                       ["683cfb9a47428efb49f587ebc2b894fb", "d7fd26126f6e6e35a75849497a730ec8"],
    "player_leave(uuid,date,text,uuid,text,boolean,boolean)": ["f10e85d0e4a89699782050ad643410f3", "2849b1bc5dff9e0efd95c4a3cd6179a9"]
  }';
BEGIN
  IF to_regclass('player_departure') IS NULL OR to_regprocedure('player_departure_open(uuid,uuid)') IS NULL
     OR to_regprocedure('reader_linked_to(uuid)') IS NULL OR to_regprocedure('lift_links_settle(uuid)') IS NULL
     OR to_regprocedure('lift_on_the_road(uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/187 needs db/180 (a pupil leaving), db/116, db/70 and db/76: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT p.proowner FROM pg_proc p WHERE p.oid = 'app_can(text,uuid,text,uuid,uuid)'::regprocedure), 'MEMBER') THEN
    RAISE EXCEPTION 'db/187: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  FOR f IN SELECT key FROM jsonb_each(want) LOOP
    SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) INTO h FROM pg_proc p WHERE p.oid = f::regprocedure;
    IF h IS NULL OR h NOT IN (want->f->>0, want->f->>1) THEN
      RAISE EXCEPTION 'db/187: % is neither the body this file replaces nor its own (md5 of its folded source %); read what changed it before pasting', f, h;
    END IF;
  END LOOP;
END $guard$;


-- ══════════════════════════════════════════════════════════════════
--  1 · The two small readers
-- ══════════════════════════════════════════════════════════════════
-- An open departure in force today. One per boy (player_departure_one_open);
-- its school is his own (player.school_id, which a departure never moves,
-- D8). left_on is compared with today although player_leave() refuses a day
-- ahead (Q4): a future date, if that is ever reopened, narrows nothing until
-- the day.
CREATE OR REPLACE FUNCTION player_departed_now(p_player uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM player_departure d
                  WHERE d.player_id = p_player AND d.returned_on IS NULL AND d.left_on <= sa_today())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The day he left, to his own live guardian or self link alone (the family's
-- closed card, §6). Never the kind, the note, the school he went to or who
-- recorded it: a day, or NULL.
CREATE OR REPLACE FUNCTION my_child_left_on(p_player uuid) RETURNS date AS $$
  SELECT d.left_on FROM player_departure d
   WHERE d.player_id = p_player AND d.returned_on IS NULL AND d.left_on <= sa_today()
     AND reader_linked_to(p_player)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  2 · app_can() and its twin: the zeros question, through a child at school
-- ══════════════════════════════════════════════════════════════════
-- The body as db/164 and db/175 left it, with the one condition (marked
-- db/187) in the named branch's first EXISTS.
CREATE OR REPLACE FUNCTION app_can(p_capability text, p_school uuid DEFAULT NULL::uuid, p_team text DEFAULT NULL::text,
                                   p_person uuid DEFAULT NULL::uuid, p_fixture uuid DEFAULT NULL::uuid)
RETURNS boolean AS $$
  SELECT coalesce(NOT app_pad_scoped()
                  OR (p_capability IN ('fixture.read', 'scoring.edit') AND p_fixture = app_pad_match()), false)
     AND EXISTS (
    SELECT 1
      FROM role_assignment a
      JOIN role_capability rc
        ON rc.role = a.role
       AND rc.capability = p_capability
     WHERE a.person_id = app_user_id()
       -- db/164: a pupil's own account counts only while his own sign-in is in force.
       AND pupil_signin_open(a.person_id)
       AND a.active
       AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
       AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
       AND (a.expires_at IS NULL OR a.expires_at > now())
       AND NOT EXISTS (SELECT 1 FROM duty_suspension s
                        WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
       -- institution. There is no ANY_SCOPE for school: every governed row
       -- belongs to a tenant, and one that does not state its tenant is one
       -- nobody should reach.
       AND (a.school_id IS NULL OR (p_school IS NOT NULL AND a.school_id = p_school))
       -- team
       AND (a.team_code IS NULL OR p_team = '*'::text
            OR (p_team IS NOT NULL AND a.team_code = p_team))
       -- single fixture (scorers, match officials)
       AND (a.fixture_id IS NULL OR p_fixture = '00000000-0000-0000-0000-000000000000'::uuid
            OR (p_fixture IS NOT NULL AND a.fixture_id = p_fixture))
       -- WHO the assignment is about. An assignment naming people reaches ONLY
       -- those people: a guardian's children, and a pupil's own record. An
       -- assignment naming nobody is about nobody in particular and is scoped
       -- by school and team alone, which is how a coach reaches their squad —
       -- EXCEPT for the roles that only make sense about a person, which are
       -- refused outright rather than widened (SUBJECT_SCOPED_ROLES).
       --
       -- A LIVE link is verified, started and not ended. Verification is what
       -- turns a claimed relationship into a permission, and 'pending' is the
       -- column default, so nothing reaches a child until somebody at the
       -- school put their name to the link.
       AND CASE WHEN a.role = ANY (ARRAY['guardian', 'selfaccess', 'enquiry']::text[]) THEN
             -- A role that only means anything ABOUT SOMEBODY. It must name a
             -- live person, and then reaches that person and rows with no
             -- person dimension (a fixture: which is how a parent sees when
             -- their child is playing). Name nobody live and it reaches
             -- nothing at all — not the school, not a fixture.
             EXISTS (SELECT 1 FROM assignment_subject g
                      WHERE g.assignment_id = a.id
                        AND g.verification_state = 'verified'
                        -- db/187 {
                        -- Asked about nobody in particular, a link counts only through a
                        -- child at the school asked about (his own, player.school_id) who
                        -- has not left it (no open departure).
                        AND (p_person IS DISTINCT FROM '00000000-0000-0000-0000-000000000000'::uuid
                             OR (NOT EXISTS (SELECT 1 FROM player_departure d
                                              WHERE d.player_id = g.player_id AND d.returned_on IS NULL
                                                AND d.left_on <= sa_today())
                                 AND (p_school IS NULL
                                      OR EXISTS (SELECT 1 FROM player pl WHERE pl.id = g.player_id AND pl.school_id = p_school))))
                        -- db/187 }
                        -- db/175: a guardian's link counts once she has agreed the terms.
                        AND (a.role <> 'guardian' OR g.consent_state = 'granted' OR (g.consent_state = 'withdrawn' AND g.consent_at IS NOT NULL) OR g.relationship IN ('self', 'enquiry'))
                        AND g.valid_from <= sa_today()
                        AND (g.valid_until IS NULL OR g.valid_until > sa_today()))
             AND (p_person = '00000000-0000-0000-0000-000000000000'::uuid
                  OR (p_person IS NOT NULL AND EXISTS (
                        SELECT 1 FROM assignment_subject g
                         WHERE g.assignment_id = a.id AND g.player_id = p_person
                           AND g.verification_state = 'verified'
                           AND (a.role <> 'guardian' OR g.consent_state = 'granted' OR (g.consent_state = 'withdrawn' AND g.consent_at IS NOT NULL) OR g.relationship IN ('self', 'enquiry'))
                           AND g.valid_from <= sa_today()
                           AND (g.valid_until IS NULL OR g.valid_until > sa_today()))))
           ELSE
             -- Everyone else. Naming nobody means "about nobody in
             -- particular", scoped by school and team, which is how a coach
             -- reaches their squad. The NOT EXISTS counts EVERY row, live or
             -- not: filtering it to live links would mean that revoking the
             -- last link turns a person-scoped assignment into a school-wide
             -- one, so revocation would WIDEN access.
             NOT EXISTS (SELECT 1 FROM assignment_subject g WHERE g.assignment_id = a.id)
             OR p_person = '00000000-0000-0000-0000-000000000000'::uuid
             OR (p_person IS NOT NULL AND EXISTS (
                   SELECT 1 FROM assignment_subject g
                    WHERE g.assignment_id = a.id AND g.player_id = p_person
                      AND g.verification_state = 'verified'
                      AND g.valid_from <= sa_today()
                      AND (g.valid_until IS NULL OR g.valid_until > sa_today())))
           END
  )
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/171's twin: app_can() word for word bar `a.role <> 'scorer'`.
CREATE OR REPLACE FUNCTION app_can_but_scorer(p_capability text, p_school uuid DEFAULT NULL::uuid, p_team text DEFAULT NULL::text,
                                              p_person uuid DEFAULT NULL::uuid, p_fixture uuid DEFAULT NULL::uuid)
RETURNS boolean AS $$
  SELECT coalesce(NOT app_pad_scoped()
                  OR (p_capability IN ('fixture.read', 'scoring.edit') AND p_fixture = app_pad_match()), false)
     AND EXISTS (
    SELECT 1
      FROM role_assignment a
      JOIN role_capability rc
        ON rc.role = a.role
       AND rc.capability = p_capability
     WHERE a.person_id = app_user_id()
       AND a.role <> 'scorer'
       -- db/164: a pupil's own account counts only while his own sign-in is in force.
       AND pupil_signin_open(a.person_id)
       AND a.active
       AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
       AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
       AND (a.expires_at IS NULL OR a.expires_at > now())
       AND NOT EXISTS (SELECT 1 FROM duty_suspension s
                        WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
       -- institution. There is no ANY_SCOPE for school: every governed row
       -- belongs to a tenant, and one that does not state its tenant is one
       -- nobody should reach.
       AND (a.school_id IS NULL OR (p_school IS NOT NULL AND a.school_id = p_school))
       -- team
       AND (a.team_code IS NULL OR p_team = '*'::text
            OR (p_team IS NOT NULL AND a.team_code = p_team))
       -- single fixture (scorers, match officials)
       AND (a.fixture_id IS NULL OR p_fixture = '00000000-0000-0000-0000-000000000000'::uuid
            OR (p_fixture IS NOT NULL AND a.fixture_id = p_fixture))
       -- WHO the assignment is about. An assignment naming people reaches ONLY
       -- those people: a guardian's children, and a pupil's own record. An
       -- assignment naming nobody is about nobody in particular and is scoped
       -- by school and team alone, which is how a coach reaches their squad —
       -- EXCEPT for the roles that only make sense about a person, which are
       -- refused outright rather than widened (SUBJECT_SCOPED_ROLES).
       --
       -- A LIVE link is verified, started and not ended. Verification is what
       -- turns a claimed relationship into a permission, and 'pending' is the
       -- column default, so nothing reaches a child until somebody at the
       -- school put their name to the link.
       AND CASE WHEN a.role = ANY (ARRAY['guardian', 'selfaccess', 'enquiry']::text[]) THEN
             -- A role that only means anything ABOUT SOMEBODY. It must name a
             -- live person, and then reaches that person and rows with no
             -- person dimension (a fixture: which is how a parent sees when
             -- their child is playing). Name nobody live and it reaches
             -- nothing at all — not the school, not a fixture.
             EXISTS (SELECT 1 FROM assignment_subject g
                      WHERE g.assignment_id = a.id
                        AND g.verification_state = 'verified'
                        -- db/187 {
                        -- Asked about nobody in particular, a link counts only through a
                        -- child at the school asked about (his own, player.school_id) who
                        -- has not left it (no open departure).
                        AND (p_person IS DISTINCT FROM '00000000-0000-0000-0000-000000000000'::uuid
                             OR (NOT EXISTS (SELECT 1 FROM player_departure d
                                              WHERE d.player_id = g.player_id AND d.returned_on IS NULL
                                                AND d.left_on <= sa_today())
                                 AND (p_school IS NULL
                                      OR EXISTS (SELECT 1 FROM player pl WHERE pl.id = g.player_id AND pl.school_id = p_school))))
                        -- db/187 }
                        -- db/175: a guardian's link counts once she has agreed the terms.
                        AND (a.role <> 'guardian' OR g.consent_state = 'granted' OR (g.consent_state = 'withdrawn' AND g.consent_at IS NOT NULL) OR g.relationship IN ('self', 'enquiry'))
                        AND g.valid_from <= sa_today()
                        AND (g.valid_until IS NULL OR g.valid_until > sa_today()))
             AND (p_person = '00000000-0000-0000-0000-000000000000'::uuid
                  OR (p_person IS NOT NULL AND EXISTS (
                        SELECT 1 FROM assignment_subject g
                         WHERE g.assignment_id = a.id AND g.player_id = p_person
                           AND g.verification_state = 'verified'
                           AND (a.role <> 'guardian' OR g.consent_state = 'granted' OR (g.consent_state = 'withdrawn' AND g.consent_at IS NOT NULL) OR g.relationship IN ('self', 'enquiry'))
                           AND g.valid_from <= sa_today()
                           AND (g.valid_until IS NULL OR g.valid_until > sa_today()))))
           ELSE
             -- Everyone else. Naming nobody means "about nobody in
             -- particular", scoped by school and team, which is how a coach
             -- reaches their squad. The NOT EXISTS counts EVERY row, live or
             -- not: filtering it to live links would mean that revoking the
             -- last link turns a person-scoped assignment into a school-wide
             -- one, so revocation would WIDEN access.
             NOT EXISTS (SELECT 1 FROM assignment_subject g WHERE g.assignment_id = a.id)
             OR p_person = '00000000-0000-0000-0000-000000000000'::uuid
             OR (p_person IS NOT NULL AND EXISTS (
                   SELECT 1 FROM assignment_subject g
                    WHERE g.assignment_id = a.id AND g.player_id = p_person
                      AND g.verification_state = 'verified'
                      AND g.valid_from <= sa_today()
                      AND (g.valid_until IS NULL OR g.valid_until > sa_today())))
           END
  )
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/129's twin: app_can() word for word bar `a.role <> 'player'`.
CREATE OR REPLACE FUNCTION app_can_but_player(p_capability text, p_school uuid DEFAULT NULL::uuid, p_team text DEFAULT NULL::text,
                                              p_person uuid DEFAULT NULL::uuid, p_fixture uuid DEFAULT NULL::uuid)
RETURNS boolean AS $$
  SELECT coalesce(NOT app_pad_scoped()
                  OR (p_capability IN ('fixture.read', 'scoring.edit') AND p_fixture = app_pad_match()), false)
     AND EXISTS (
    SELECT 1
      FROM role_assignment a
      JOIN role_capability rc
        ON rc.role = a.role
       AND rc.capability = p_capability
     WHERE a.person_id = app_user_id()
       -- db/164: a pupil's own account counts only while his own sign-in is in force.
       AND pupil_signin_open(a.person_id)
       AND a.role <> 'player'
       AND a.active
       AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
       AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
       AND (a.expires_at IS NULL OR a.expires_at > now())
       AND NOT EXISTS (SELECT 1 FROM duty_suspension s
                        WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
       -- institution. There is no ANY_SCOPE for school: every governed row
       -- belongs to a tenant, and one that does not state its tenant is one
       -- nobody should reach.
       AND (a.school_id IS NULL OR (p_school IS NOT NULL AND a.school_id = p_school))
       -- team
       AND (a.team_code IS NULL OR p_team = '*'::text
            OR (p_team IS NOT NULL AND a.team_code = p_team))
       -- single fixture (scorers, match officials)
       AND (a.fixture_id IS NULL OR p_fixture = '00000000-0000-0000-0000-000000000000'::uuid
            OR (p_fixture IS NOT NULL AND a.fixture_id = p_fixture))
       -- WHO the assignment is about. An assignment naming people reaches ONLY
       -- those people: a guardian's children, and a pupil's own record. An
       -- assignment naming nobody is about nobody in particular and is scoped
       -- by school and team alone, which is how a coach reaches their squad —
       -- EXCEPT for the roles that only make sense about a person, which are
       -- refused outright rather than widened (SUBJECT_SCOPED_ROLES).
       --
       -- A LIVE link is verified, started and not ended. Verification is what
       -- turns a claimed relationship into a permission, and 'pending' is the
       -- column default, so nothing reaches a child until somebody at the
       -- school put their name to the link.
       AND CASE WHEN a.role = ANY (ARRAY['guardian', 'selfaccess', 'enquiry']::text[]) THEN
             -- A role that only means anything ABOUT SOMEBODY. It must name a
             -- live person, and then reaches that person and rows with no
             -- person dimension (a fixture: which is how a parent sees when
             -- their child is playing). Name nobody live and it reaches
             -- nothing at all — not the school, not a fixture.
             EXISTS (SELECT 1 FROM assignment_subject g
                      WHERE g.assignment_id = a.id
                        AND g.verification_state = 'verified'
                        -- db/187 {
                        -- Asked about nobody in particular, a link counts only through a
                        -- child at the school asked about (his own, player.school_id) who
                        -- has not left it (no open departure).
                        AND (p_person IS DISTINCT FROM '00000000-0000-0000-0000-000000000000'::uuid
                             OR (NOT EXISTS (SELECT 1 FROM player_departure d
                                              WHERE d.player_id = g.player_id AND d.returned_on IS NULL
                                                AND d.left_on <= sa_today())
                                 AND (p_school IS NULL
                                      OR EXISTS (SELECT 1 FROM player pl WHERE pl.id = g.player_id AND pl.school_id = p_school))))
                        -- db/187 }
                        -- db/175: a guardian's link counts once she has agreed the terms.
                        AND (a.role <> 'guardian' OR g.consent_state = 'granted' OR (g.consent_state = 'withdrawn' AND g.consent_at IS NOT NULL) OR g.relationship IN ('self', 'enquiry'))
                        AND g.valid_from <= sa_today()
                        AND (g.valid_until IS NULL OR g.valid_until > sa_today()))
             AND (p_person = '00000000-0000-0000-0000-000000000000'::uuid
                  OR (p_person IS NOT NULL AND EXISTS (
                        SELECT 1 FROM assignment_subject g
                         WHERE g.assignment_id = a.id AND g.player_id = p_person
                           AND g.verification_state = 'verified'
                           AND (a.role <> 'guardian' OR g.consent_state = 'granted' OR (g.consent_state = 'withdrawn' AND g.consent_at IS NOT NULL) OR g.relationship IN ('self', 'enquiry'))
                           AND g.valid_from <= sa_today()
                           AND (g.valid_until IS NULL OR g.valid_until > sa_today()))))
           ELSE
             -- Everyone else. Naming nobody means "about nobody in
             -- particular", scoped by school and team, which is how a coach
             -- reaches their squad. The NOT EXISTS counts EVERY row, live or
             -- not: filtering it to live links would mean that revoking the
             -- last link turns a person-scoped assignment into a school-wide
             -- one, so revocation would WIDEN access.
             NOT EXISTS (SELECT 1 FROM assignment_subject g WHERE g.assignment_id = a.id)
             OR p_person = '00000000-0000-0000-0000-000000000000'::uuid
             OR (p_person IS NOT NULL AND EXISTS (
                   SELECT 1 FROM assignment_subject g
                    WHERE g.assignment_id = a.id AND g.player_id = p_person
                      AND g.verification_state = 'verified'
                      AND g.valid_from <= sa_today()
                      AND (g.valid_until IS NULL OR g.valid_until > sa_today())))
           END
  )
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- db/107 (db/128, db/164): enrolled at this school. A named assignment
-- counts through a live subject of this school who has not left (db/187).
CREATE OR REPLACE FUNCTION app_enrolled_at(p_school uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND p_school IS NOT NULL AND EXISTS (
    SELECT 1
      FROM role_assignment a
     WHERE a.person_id = app_user_id()
       -- db/164: a pupil's own account counts only while his own sign-in is in force.
       AND pupil_signin_open(a.person_id)
       AND a.school_id = p_school
       AND a.active
       AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
       AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
       AND (a.expires_at IS NULL OR a.expires_at > now())
       AND NOT EXISTS (SELECT 1 FROM duty_suspension s
                        WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
       AND (a.role <> ALL (ARRAY['guardian', 'selfaccess', 'enquiry']::text[])
            OR EXISTS (SELECT 1 FROM assignment_subject g
                        WHERE g.assignment_id = a.id
                          AND g.verification_state = 'verified'
                          AND g.valid_from <= sa_today()
                          -- db/187 {
                          AND NOT EXISTS (SELECT 1 FROM player_departure d
                                           WHERE d.player_id = g.player_id AND d.returned_on IS NULL AND d.left_on <= sa_today())
                          AND EXISTS (SELECT 1 FROM player pl WHERE pl.id = g.player_id AND pl.school_id = p_school)
                          -- db/187 }
                          AND (g.valid_until IS NULL OR g.valid_until > sa_today())))
  )
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  3 · Q1: the side's past, through a child who is still on no side
-- ══════════════════════════════════════════════════════════════════
-- Each body as db/117, db/123, db/129 and db/131 left it; the lines marked
-- db/187 are the change.

-- db/117's dated side reach. Branch (1) names nobody (staff, the pupil's
-- `player` row): unchanged. Branches (2) and (3), a named link and the boy's
-- own account, count only a boy who has not left.
CREATE OR REPLACE FUNCTION side_reach_on(p_capability text, p_school uuid, p_team text, p_fixture uuid, p_on date)
RETURNS boolean AS $$
  SELECT
    (app_can(p_capability, p_school, p_team, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, p_fixture)
     AND pupil_side_on(p_capability, p_school, p_team, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, p_fixture, p_on))
    OR EXISTS (SELECT 1
                 FROM role_assignment a
                 JOIN assignment_subject g ON g.assignment_id = a.id
                 JOIN player p ON p.id = g.player_id
                WHERE a.person_id = app_user_id()
                  AND p.school_id = p_school
                  AND p_team IN (SELECT side_on(p.id, p_school, p_on))
                  -- db/187 {
                  AND NOT EXISTS (SELECT 1 FROM player_departure d
                                   WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
                  -- db/187 }
                  AND app_can(p_capability, p_school, p_team, p.id, p_fixture))
    OR EXISTS (SELECT 1
                 FROM player p
                WHERE p.id = ANY (my_own_boy())
                  AND p.school_id = p_school
                  AND p_team IN (SELECT side_on(p.id, p_school, p_on))
                  -- db/187 {
                  AND NOT EXISTS (SELECT 1 FROM player_departure d
                                   WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
                  -- db/187 }
                  AND app_can(p_capability, p.school_id, p.team_code, p.id, p_fixture))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/117's fixture ends: the side on the fixture's day ((2) home, (2) away,
-- (5) the boy himself) only through a boy who has not left; the sheet ((3),
-- (4)) as it was.
CREATE OR REPLACE FUNCTION my_fixture_ends(p_capability text)
RETURNS TABLE(match_id uuid, school_id uuid, team_code text) AS $$
  SELECT DISTINCT x.match_id, x.school_id, x.team_code
    FROM (-- (2) home: a boy his links name, on the home side on the fixture's day
          SELECT m.id, m.school_id, m.team_code
            FROM role_assignment a
            JOIN assignment_subject g ON g.assignment_id = a.id
            JOIN player p ON p.id = g.player_id
            JOIN team_membership tm ON tm.player_id = p.id AND tm.school_id = p.school_id AND tm.sport = 'cricket'
            JOIN match m ON m.school_id = tm.school_id AND m.team_code = tm.team_code
                        AND tm.joined_on <= sa_date(m.starts_at)
                        AND (tm.left_on IS NULL OR tm.left_on >= sa_date(m.starts_at))
           WHERE a.person_id = app_user_id()
             -- db/187 {
             AND NOT EXISTS (SELECT 1 FROM player_departure d
                              WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
             -- db/187 }
             AND app_can(p_capability, m.school_id, m.team_code, p.id, m.id)
          UNION ALL
          -- (3) home: a boy his links name, on the home sheet, not withdrawn
          SELECT m.id, m.school_id, m.team_code
            FROM role_assignment a
            JOIN assignment_subject g ON g.assignment_id = a.id
            JOIN player p ON p.id = g.player_id
            JOIN match m ON m.school_id = p.school_id
           WHERE a.person_id = app_user_id()
             AND EXISTS (SELECT 1 FROM match_squad s
                          WHERE s.match_id = m.id AND s.player_id = p.id
                            AND s.side = 'home' AND NOT s.withdrawn)
             AND app_can(p_capability, m.school_id, m.team_code, p.id, m.id)
          UNION ALL
          -- (2) away
          SELECT m.id, m.away_school_id, m.away_team_code
            FROM role_assignment a
            JOIN assignment_subject g ON g.assignment_id = a.id
            JOIN player p ON p.id = g.player_id
            JOIN team_membership tm ON tm.player_id = p.id AND tm.school_id = p.school_id AND tm.sport = 'cricket'
            JOIN match m ON m.away_school_id = tm.school_id AND m.away_team_code = tm.team_code
                        AND tm.joined_on <= sa_date(m.starts_at)
                        AND (tm.left_on IS NULL OR tm.left_on >= sa_date(m.starts_at))
           WHERE a.person_id = app_user_id()
             -- db/187 {
             AND NOT EXISTS (SELECT 1 FROM player_departure d
                              WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
             -- db/187 }
             AND app_can(p_capability, m.away_school_id, m.away_team_code, p.id, m.id)
          UNION ALL
          -- (3) away
          SELECT m.id, m.away_school_id, m.away_team_code
            FROM role_assignment a
            JOIN assignment_subject g ON g.assignment_id = a.id
            JOIN player p ON p.id = g.player_id
            JOIN match m ON m.away_school_id = p.school_id
           WHERE a.person_id = app_user_id()
             AND EXISTS (SELECT 1 FROM match_squad s
                          WHERE s.match_id = m.id AND s.player_id = p.id
                            AND s.side = 'away' AND NOT s.withdrawn)
             AND app_can(p_capability, m.away_school_id, m.away_team_code, p.id, m.id)
          UNION ALL
          -- (4) the boy himself on this end's sheet, asked at his own side (db/106 (e))
          SELECT m.id, CASE WHEN s.side = 'home' THEN m.school_id ELSE m.away_school_id END,
                       CASE WHEN s.side = 'home' THEN m.team_code ELSE m.away_team_code END
            FROM player p
            JOIN match_squad s ON s.player_id = p.id AND NOT s.withdrawn
            JOIN match m ON m.id = s.match_id
                        AND p.school_id = CASE WHEN s.side = 'home' THEN m.school_id ELSE m.away_school_id END
           WHERE p.id = ANY (my_own_boy())
             AND app_can(p_capability, p.school_id, p.team_code, p.id, m.id)
          UNION ALL
          -- (5) the boy himself, his side on the fixture's day, at either end,
          --     asked at his own side (header §4)
          SELECT m.id, tm.school_id, tm.team_code
            FROM player p
            JOIN team_membership tm ON tm.player_id = p.id AND tm.school_id = p.school_id AND tm.sport = 'cricket'
            JOIN match m ON ((m.school_id = tm.school_id AND m.team_code = tm.team_code)
                          OR (m.away_school_id = tm.school_id AND m.away_team_code = tm.team_code))
                        AND tm.joined_on <= sa_date(m.starts_at)
                        AND (tm.left_on IS NULL OR tm.left_on >= sa_date(m.starts_at))
           WHERE p.id = ANY (my_own_boy())
             -- db/187 {
             AND NOT EXISTS (SELECT 1 FROM player_departure d
                              WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
             -- db/187 }
             AND app_can(p_capability, p.school_id, p.team_code, p.id, m.id)) x(match_id, school_id, team_code)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/100, db/117: the fixtures whose ball log a parent reads, her child's
-- side's on the day (only through a boy who has not left) or his sheet.
CREATE OR REPLACE FUNCTION my_child_fixtures() RETURNS uuid[] AS $$
  SELECT coalesce(array_agg(DISTINCT x.id), '{}'::uuid[])
    FROM (SELECT m.id
            FROM role_assignment a
            JOIN assignment_subject g ON g.assignment_id = a.id
            JOIN player p ON p.id = g.player_id
            JOIN match m ON m.school_id = p.school_id
           WHERE a.person_id = app_user_id() AND a.active
             AND g.verification_state = 'verified'
             AND (EXISTS (SELECT 1 FROM team_membership tm
                           WHERE tm.player_id = p.id AND tm.school_id = m.school_id AND tm.sport = 'cricket'
                             -- db/187 {
                             AND NOT EXISTS (SELECT 1 FROM player_departure d
                                              WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
                             -- db/187 }
                             AND tm.team_code = m.team_code
                             AND tm.joined_on <= sa_date(m.starts_at)
                             AND (tm.left_on IS NULL OR tm.left_on >= sa_date(m.starts_at)))
                  OR EXISTS (SELECT 1 FROM match_squad s
                              WHERE s.match_id = m.id AND s.player_id = p.id
                                AND s.side = 'home' AND NOT s.withdrawn))
             AND app_can('fixture.read', m.school_id, m.team_code, p.id, m.id)
          UNION ALL
          SELECT m.id
            FROM role_assignment a
            JOIN assignment_subject g ON g.assignment_id = a.id
            JOIN player p ON p.id = g.player_id
            JOIN match m ON m.away_school_id = p.school_id
           WHERE a.person_id = app_user_id() AND a.active
             AND g.verification_state = 'verified'
             AND (EXISTS (SELECT 1 FROM team_membership tm
                           WHERE tm.player_id = p.id AND tm.school_id = m.away_school_id AND tm.sport = 'cricket'
                             -- db/187 {
                             AND NOT EXISTS (SELECT 1 FROM player_departure d
                                              WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
                             -- db/187 }
                             AND tm.team_code = m.away_team_code
                             AND tm.joined_on <= sa_date(m.starts_at)
                             AND (tm.left_on IS NULL OR tm.left_on >= sa_date(m.starts_at)))
                  OR EXISTS (SELECT 1 FROM match_squad s
                              WHERE s.match_id = m.id AND s.player_id = p.id
                                AND s.side = 'away' AND NOT s.withdrawn))
             AND app_can('fixture.read', m.away_school_id, m.away_team_code, p.id, m.id)) x
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/117: the boy's own side's fixtures, on their days.
CREATE OR REPLACE FUNCTION my_own_side_fixtures() RETURNS uuid[] AS $$
  SELECT coalesce(array_agg(DISTINCT m.id), '{}'::uuid[])
    FROM player p
    JOIN team_membership tm ON tm.player_id = p.id AND tm.school_id = p.school_id AND tm.sport = 'cricket'
    JOIN match m ON ((m.school_id = tm.school_id AND m.team_code = tm.team_code)
                  OR (m.away_school_id = tm.school_id AND m.away_team_code = tm.team_code))
                AND tm.joined_on <= sa_date(m.starts_at)
                AND (tm.left_on IS NULL OR tm.left_on >= sa_date(m.starts_at))
   WHERE p.id = ANY (my_own_boy())
     -- db/187 {
     AND NOT EXISTS (SELECT 1 FROM player_departure d
                      WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
     -- db/187 }
     AND app_can('fixture.read', p.school_id, p.team_code, p.id, m.id)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/117: the sides, with their dates, the caller's links and own account
-- name a boy on.
CREATE OR REPLACE FUNCTION my_sides(p_capability text)
RETURNS TABLE(school_id uuid, team_code text, joined_on date, left_on date) AS $$
  SELECT DISTINCT x.school_id, x.team_code, x.joined_on, x.left_on
    FROM (SELECT tm.school_id, tm.team_code, tm.joined_on, tm.left_on
            FROM role_assignment a
            JOIN assignment_subject g ON g.assignment_id = a.id
            JOIN player p ON p.id = g.player_id
            JOIN team_membership tm ON tm.player_id = p.id AND tm.school_id = p.school_id AND tm.sport = 'cricket'
           WHERE a.person_id = app_user_id()
             -- db/187 {
             AND NOT EXISTS (SELECT 1 FROM player_departure d
                              WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
             -- db/187 }
             AND app_can(p_capability, tm.school_id, tm.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid)
          UNION ALL
          -- (5) the boy himself, asked at his own side
          SELECT tm.school_id, tm.team_code, tm.joined_on, tm.left_on
            FROM player p
            JOIN team_membership tm ON tm.player_id = p.id AND tm.school_id = p.school_id AND tm.sport = 'cricket'
           WHERE p.id = ANY (my_own_boy())
             -- db/187 {
             AND NOT EXISTS (SELECT 1 FROM player_departure d
                              WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
             -- db/187 }
             AND app_can(p_capability, p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid)) x
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/117 (decision 2 of db/123): the boy's notices from a side he has since
-- moved off. A boy who has left the school has no old side.
CREATE OR REPLACE FUNCTION news_own_old_side(p_school uuid, p_team text, p_on date) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1
      FROM player p
      JOIN team_membership tm ON tm.player_id = p.id AND tm.school_id = p.school_id AND tm.sport = 'cricket'
     WHERE p.id = ANY (my_own_boy())
       AND p.school_id = p_school
       AND tm.team_code = p_team
       AND tm.left_on IS NOT NULL
       AND tm.joined_on <= p_on AND tm.left_on >= p_on
       -- db/187 {
       AND NOT EXISTS (SELECT 1 FROM player_departure d
                        WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
       -- db/187 }
       AND app_can('news.read', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid)
       AND app_can('team.read', p.school_id, p.team_code, p.id, '00000000-0000-0000-0000-000000000000'::uuid))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/96, db/129: a plan's side on its day, through a boy on it who has not left.
CREATE OR REPLACE FUNCTION news_plan_reach(p_school uuid, p_team text, p_on date) RETURNS boolean AS $$
  SELECT app_can('news.read', p_school, p_team,
                 '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
     AND ((app_can('team.read', p_school, p_team,
                   'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND pupil_side_on('team.read', p_school, p_team,
                             'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid, '00000000-0000-0000-0000-000000000000'::uuid, p_on))
          OR EXISTS (SELECT 1 FROM team_membership tm
                       JOIN player p ON p.id = tm.player_id AND p.school_id = p_school
                      WHERE tm.school_id = p_school AND tm.team_code = p_team AND tm.sport = 'cricket'
                        AND tm.joined_on <= p_on AND (tm.left_on IS NULL OR tm.left_on >= p_on)
                        -- db/187 {
                        AND NOT EXISTS (SELECT 1 FROM player_departure d
                                         WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
                        -- db/187 }
                        AND (app_can('team.read', p_school, p_team, p.id, '00000000-0000-0000-0000-000000000000'::uuid)
                             AND pupil_side_on('team.read', p_school, p_team, p.id, '00000000-0000-0000-0000-000000000000'::uuid, p_on))))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  4 · Lifts: the two tests that do not ask app_can()
-- ══════════════════════════════════════════════════════════════════
-- db/70 (db/128's day, db/164's sign-in gate): a live assignment of any kind
-- at the school; a named one (guardian, selfaccess, enquiry) with a child
-- who has left only through a live, verified child at this school who has
-- not left (a pending claim or an ended link is not one). A named
-- assignment with no child who has left answers as before.
CREATE OR REPLACE FUNCTION lift_at_school(p_school uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM role_assignment a
     WHERE a.person_id = app_user_id() AND a.school_id = p_school AND a.active
       -- db/164: a pupil's own account counts only while his own sign-in is in force.
       AND pupil_signin_open(a.person_id)
       -- db/187 {
       -- A named assignment (guardian, selfaccess, enquiry) with a child who has left
       -- counts only through a live, verified child at this school who has not left.
       AND (a.role <> ALL (ARRAY['guardian', 'selfaccess', 'enquiry']::text[])
            OR NOT EXISTS (SELECT 1 FROM assignment_subject g
                            WHERE g.assignment_id = a.id AND player_departed_now(g.player_id))
            OR EXISTS (SELECT 1 FROM assignment_subject g JOIN player pl ON pl.id = g.player_id
                        WHERE g.assignment_id = a.id AND g.verification_state = 'verified'
                          AND g.valid_from <= sa_today() AND (g.valid_until IS NULL OR g.valid_until > sa_today())
                          AND pl.school_id = p_school AND NOT player_departed_now(pl.id)))
       -- db/187 }
       AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
       AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
       AND (a.expires_at  IS NULL OR a.expires_at  >  now()))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/70 (db/128's day): her family at the school, for lifts: a child who
-- has left is not one (§5 step 4: lift_driver_standing() reads 'none', so
-- lift_driver_eligible(), lift_driver_declare() and lift_offer_create()
-- refuse her).
CREATE OR REPLACE FUNCTION lift_family_at(p_person uuid, p_school uuid, p_team text DEFAULT NULL::text) RETURNS text AS $$
  SELECT CASE WHEN coalesce(bool_or(g.consent_state = 'granted'), false) THEN 'granted'
              WHEN count(*) > 0 THEN 'pending' ELSE 'none' END
    FROM role_assignment a
    JOIN assignment_subject g ON g.assignment_id = a.id AND g.relationship IS DISTINCT FROM 'self'
    JOIN player p ON p.id = g.player_id
   WHERE a.person_id = p_person AND a.role = 'guardian'
     AND p.school_id = p_school AND (p_team IS NULL OR p.team_code = p_team)
     -- db/187 {
     AND NOT EXISTS (SELECT 1 FROM player_departure d
                      WHERE d.player_id = p.id AND d.returned_on IS NULL AND d.left_on <= sa_today())
     -- db/187 }
     AND a.active
     AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
     AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
     AND (a.expires_at IS NULL OR a.expires_at > now())
     AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
     AND g.verification_state = 'verified'
     AND g.valid_from <= sa_today()
     AND (g.valid_until IS NULL OR g.valid_until > sa_today())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- db/187: the caller drives this offer as the family of a boy who has left
-- its school: a live link of hers, holding the lift capability about him, or
-- a link that ended today because he left at eighteen. A revoked or
-- suspended link holds nothing.
CREATE OR REPLACE FUNCTION lift_driver_family_left(o lift_offer) RETURNS boolean AS $$
  SELECT o.driver_id = app_user_id() AND (
    -- her live link to her own boy who has left (a minor's runs to his birthday)
    EXISTS (
      SELECT 1 FROM role_assignment a
        JOIN assignment_subject g ON g.assignment_id = a.id
        JOIN player p ON p.id = g.player_id AND p.school_id = o.school_id
       WHERE a.person_id = app_user_id() AND a.role = 'guardian'
         AND player_departed_now(p.id)
         AND app_can('transport.lift.arrange', o.school_id, o.team_code, p.id, o.match_id))
    -- Kameel, 4 Dec 2026 ("Yes, that day only"): her link to a boy who left at
    -- eighteen ends that day (db/62); she keeps the lift under way that day,
    -- not ended and met that day, until the day ends. Verified, not revoked,
    -- her assignment live and not suspended.
    OR (o.state IN ('open', 'closed') AND (o.meet_at AT TIME ZONE 'Africa/Johannesburg')::date = sa_today()
        AND EXISTS (
      SELECT 1 FROM role_assignment a
        JOIN assignment_subject g ON g.assignment_id = a.id
        JOIN player p ON p.id = g.player_id AND p.school_id = o.school_id
       WHERE a.person_id = app_user_id() AND a.role = 'guardian' AND a.active
         AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
         AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
         AND NOT EXISTS (SELECT 1 FROM duty_suspension s WHERE s.assignment_id = a.id AND s.lifted_at IS NULL)
         AND g.verification_state = 'verified' AND g.valid_until = sa_today()
         AND player_departed_now(p.id))))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/70: the driver of this offer. db/187: a lift on the road stays the
-- driver's whose own child has left (a boy in the car is never put out).
CREATE OR REPLACE FUNCTION lift_is_driver(o lift_offer) RETURNS boolean AS $$
  SELECT o.driver_id = app_user_id() AND lift_uncut(o.school_id)
     AND (app_can('transport.lift.arrange', o.school_id, o.team_code, '00000000-0000-0000-0000-000000000000'::uuid, o.match_id)
          OR (lift_on_the_road(o.id) AND lift_driver_family_left(o)))  -- db/187
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/70: the offers the caller drives, for lift_offer's read; db/187: and one
-- of hers already on the road, as lift_is_driver() above.
CREATE OR REPLACE FUNCTION lift_my_offers() RETURNS SETOF uuid AS $$
  SELECT o.id FROM lift_offer o
   WHERE o.driver_id = app_user_id()
     AND (app_can('transport.lift.arrange', o.school_id, o.team_code,
                  '00000000-0000-0000-0000-000000000000'::uuid, o.match_id)
          OR (lift_on_the_road(o.id) AND lift_driver_family_left(o)))  -- db/187
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  5 · player_leave(): her notice in three bodies, and her declaration
-- ══════════════════════════════════════════════════════════════════
-- Has this guardian a live, verified link to another boy at this school who
-- has not left? Read at the leaving, after his departure row is written.
CREATE OR REPLACE FUNCTION player_leave_other_child(p_guardian uuid, p_player uuid, p_school uuid) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1 FROM role_assignment a
      JOIN assignment_subject g ON g.assignment_id = a.id
      JOIN player p ON p.id = g.player_id
     WHERE a.person_id = p_guardian AND a.role = 'guardian' AND a.active
       AND (a.valid_from  IS NULL OR a.valid_from  <= sa_today())
       AND (a.valid_until IS NULL OR a.valid_until >  sa_today())
       AND (a.expires_at  IS NULL OR a.expires_at  >  now())
       AND g.verification_state = 'verified'
       AND g.valid_from <= sa_today() AND (g.valid_until IS NULL OR g.valid_until > sa_today())
       AND p.id <> p_player AND p.school_id = p_school
       AND NOT player_departed_now(p.id))
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- db/180's body, word for word but for (8)'s words and step (11).
CREATE OR REPLACE FUNCTION player_leave(
  p_player          uuid,
  p_left_on         date,
  p_kind            text,
  p_to_school       uuid,
  p_note            text,
  p_public_name_off boolean DEFAULT false,
  p_tell_parents    boolean DEFAULT true
) RETURNS TABLE (ok boolean, reason text, departure_id uuid, detail text) AS $$
#variable_conflict use_column
DECLARE
  v_me       uuid := app_user_id();
  v_today    date := sa_today();
  p          player%ROWTYPE;
  v_school   text;
  v_note     text := nullif(btrim(coalesce(p_note, '')), '');
  v_kind     text := lower(btrim(coalesce(p_kind, '')));
  v_id       uuid := gen_random_uuid();
  v_guards   uuid[];
  v_ended    uuid[] := '{}';
  v_notices  uuid[] := '{}';
  v_notice   uuid;
  v_eff      text;
  v_day      text;
  v_words    text;
  v_sheets   text;
  v_off      boolean := coalesce(p_public_name_off, false);
  v_tell     boolean := coalesce(p_tell_parents, true);
  v_msg      text;
  v_adult    boolean;
  v_lede     text;
  g          uuid;
  a          role_assignment%ROWTYPE;
  s          record;
  r          record;
BEGIN
  IF v_me IS NULL THEN RETURN QUERY SELECT false, 'not_signed_in', NULL::uuid, NULL::text; RETURN; END IF;

  -- Authority FIRST: a stranger, or an id that is nobody's, learns nothing.
  SELECT * INTO p FROM player x WHERE x.id = p_player FOR UPDATE;
  IF NOT FOUND OR NOT player_departure_office(p.school_id) THEN
    RETURN QUERY SELECT false, 'not_permitted', NULL::uuid, NULL::text; RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM player_departure d WHERE d.player_id = p.id AND d.returned_on IS NULL) THEN
    RETURN QUERY SELECT false, 'already_left', NULL::uuid, NULL::text; RETURN;
  END IF;
  -- Q4: up to 30 days back (Monday's record of Friday), never ahead.
  IF p_left_on IS NULL THEN RETURN QUERY SELECT false, 'left_on_required', NULL::uuid, NULL::text; RETURN; END IF;
  IF p_left_on > v_today THEN RETURN QUERY SELECT false, 'left_on_in_future', NULL::uuid, NULL::text; RETURN; END IF;
  IF p_left_on < v_today - 30 THEN RETURN QUERY SELECT false, 'left_on_too_early', NULL::uuid, NULL::text; RETURN; END IF;
  IF v_kind NOT IN ('finished', 'moved', 'withdrawn', 'transferred', 'other') THEN
    RETURN QUERY SELECT false, 'kind_not_allowed', NULL::uuid, NULL::text; RETURN;
  END IF;
  IF v_kind = 'transferred' AND p_to_school IS NULL THEN
    RETURN QUERY SELECT false, 'to_school_required', NULL::uuid, NULL::text; RETURN;
  END IF;
  IF v_kind <> 'transferred' AND p_to_school IS NOT NULL THEN
    RETURN QUERY SELECT false, 'to_school_not_for_kind', NULL::uuid, NULL::text; RETURN;
  END IF;
  IF p_to_school IS NOT NULL
     AND (p_to_school = p.school_id
          OR NOT EXISTS (SELECT 1 FROM school sc WHERE sc.id = p_to_school AND sc.kind = 'school')) THEN
    RETURN QUERY SELECT false, 'to_school_unknown', NULL::uuid, NULL::text; RETURN;
  END IF;
  IF length(coalesce(v_note, '')) > 300 THEN RETURN QUERY SELECT false, 'note_too_long', NULL::uuid, NULL::text; RETURN; END IF;
  -- A side he joined after that day cannot be closed on it.
  IF EXISTS (SELECT 1 FROM team_membership m
              WHERE m.player_id = p.id AND m.school_id = p.school_id AND m.left_on IS NULL
                AND m.joined_on > p_left_on) THEN
    RETURN QUERY SELECT false, 'left_before_joining', NULL::uuid, NULL::text; RETURN;
  END IF;
  -- His guardians whose link is live now, before anything moves.
  v_guards := player_leave_guardians(p.id);
  -- §7: the "no" is the office's link-manager's (db/47's office path).
  IF v_off AND NOT app_can('guardian.link.manage', p.school_id, '*'::text,
                           '00000000-0000-0000-0000-000000000000'::uuid,
                           '00000000-0000-0000-0000-000000000000'::uuid) THEN
    RETURN QUERY SELECT false, 'public_name_not_permitted', NULL::uuid, NULL::text; RETURN;
  END IF;
  -- From eighteen his name on public pages is his own to change (C6), and
  -- with no live guardian there is no "no" to record: nothing would come off.
  IF v_off AND (p.born IS NULL OR majority_on(p.born) <= v_today OR cardinality(v_guards) = 0) THEN
    RETURN QUERY SELECT false, 'public_name_off_not_possible', NULL::uuid, NULL::text; RETURN;
  END IF;
  -- Never mid-match: he is scoring a live match.
  IF player_scoring_now(p.id) THEN
    RETURN QUERY SELECT false, 'scoring_now', NULL::uuid, NULL::text; RETURN;
  END IF;

  SELECT sc.name INTO v_school FROM school sc WHERE sc.id = p.school_id;
  v_school := coalesce(nullif(btrim(v_school), ''), 'the school');
  v_day := to_char(p_left_on, 'FMDD FMMonth YYYY');

  BEGIN
    -- (10) The tick: the office's "no" for each live guardian, while he is
    -- still at school. Wording 'public-names-2026-10' (apps/web/src/views/
    -- publicname.jsx PUBLIC_NAME_VERSION); a "no" needs no signature.
    IF v_off THEN
      FOREACH g IN ARRAY v_guards LOOP
        SELECT * INTO r FROM public_name_consent_set(p.id, false, 'public-names-2026-10', g,
                                                     'departure', p_left_on, NULL::text) c;
        IF NOT coalesce(r.ok, false) THEN
          RAISE EXCEPTION 'public_name_%', coalesce(r.reason, 'refused') USING ERRCODE = 'P0001';
        END IF;
      END LOOP;
    END IF;

    -- (6) Off the sheets of fixtures on or after that day, still to come;
    -- the fixtures named for his side's staff.
    WITH w AS (
      UPDATE match_squad q SET withdrawn = true
        FROM match m
       WHERE m.id = q.match_id AND q.player_id = p.id AND NOT q.withdrawn
         AND sa_date(m.starts_at) >= p_left_on AND m.starts_at > now()
      RETURNING m.opponent, m.starts_at)
    SELECT string_agg(coalesce(nullif(btrim(w.opponent), ''), 'a fixture') || ' on '
                      || to_char(sa_date(w.starts_at), 'FMDD FMMonth'), '; ' ORDER BY w.starts_at)
      INTO v_sheets FROM w;

    -- (7) His seats on those fixtures: void, the driver and the asker told
    -- (db/117's words for the driver; the family's say why in one fact,
    -- never the kind or the note, and not even that when the office tells
    -- his parents itself).
    FOR s IN SELECT ls.id, ls.offer_id
               FROM lift_seat ls
               JOIN match m ON m.id = ls.match_id
              WHERE ls.player_id = p.id AND ls.school_id = p.school_id
                AND ls.state IN ('requested', 'invited', 'confirmed')
                AND ls.boarded_at IS NULL
                AND sa_date(m.starts_at) >= p_left_on
                AND m.starts_at > now()
              ORDER BY m.starts_at, ls.id
              FOR UPDATE OF ls LOOP
      UPDATE lift_seat SET state = 'void', ended_at = now(), ended_by = v_me WHERE id = s.id;
      PERFORM lift_notify(s.offer_id, (SELECT x.driver_id FROM lift_offer x WHERE x.id = s.offer_id), NULL,
        'A seat was withdrawn', lift_offer_words(s.offer_id) || ': a seat is no longer confirmed and has been withdrawn.');
      PERFORM lift_notify_family(s.offer_id, p.id, 'A seat on a lift was withdrawn',
        lift_offer_words(s.offer_id) || CASE WHEN v_tell
          THEN ': his seat has been withdrawn, because he is no longer at the school.'
          ELSE ': his seat has been withdrawn.' END);
      PERFORM lift_lone_fallback(s.offer_id);
    END LOOP;

    -- (9) A school's yes for his own sign-in, where one stands: closed, as
    -- db/169 closes it when his account ends. Before (2) and (1), while he
    -- is still at school and the yes still stands to be closed.
    INSERT INTO pupil_signin_consent (player_id, answer, how, given_by_name)
    SELECT p.id, 'no', 'lapsed', 'He left the school'
     WHERE player_school_signin_yes(p.id);

    -- (4) Every role of his accounts at the school but his own record and a
    -- family's link, ended with db/77's row and notice.
    FOR a IN SELECT x.* FROM role_assignment x
              WHERE x.id IN (SELECT y.id FROM player_leave_roles(p.id) y)
              ORDER BY x.created_at, x.id
              FOR UPDATE OF x LOOP
      UPDATE role_assignment SET active = false WHERE id = a.id;
      INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                                required_capability, is_public, subject_kind, subject_id, recipient_id)
      VALUES (p.school_id, NULL, 'school', 'system', 'medium', 'A role of yours has ended',
              'Your ' || role_words(a.role) || ' role'
                || CASE WHEN a.team_code IS NOT NULL THEN ' (' || a.team_code || ')' ELSE '' END
                || ' at ' || v_school
                || ' ended on ' || to_char(v_today, 'FMDD FMMonth YYYY')
                || '. If you did not expect this, ask the school office.',
              'news.read', false, 'system', a.id, a.person_id)
      RETURNING id INTO v_notice;
      -- The reason names the day and not the kind: the kind is the office's.
      INSERT INTO role_assignment_ending (assignment_id, person_id, role, school_id, team_code,
                                          reason, ended_by, notice_id)
      VALUES (a.id, a.person_id, a.role, a.school_id, a.team_code,
              'left the school on ' || v_day, v_me, v_notice);
      v_ended := v_ended || a.id;
    END LOOP;

    -- (2) No side, dated the day he left (db/08's trigger closes the
    -- membership on it). The setting is put back as it was found.
    v_eff := current_setting('app.effective_on', true);
    PERFORM set_config('app.effective_on', p_left_on::text, true);
    UPDATE player SET team_code = NULL WHERE id = p.id;
    PERFORM set_config('app.effective_on', coalesce(v_eff, ''), true);

    -- (1) Every other open membership at the school, closed on that day.
    -- db/62's deferred CLOSE trigger dates his guardian links at commit.
    UPDATE team_membership SET left_on = p_left_on
     WHERE player_id = p.id AND school_id = p.school_id AND left_on IS NULL;

    -- (3) The record.
    INSERT INTO player_departure (id, player_id, school_id, left_on, kind, to_school_id, note,
                                  recorded_by, ended_assignments, public_name_off, parents_told)
    VALUES (v_id, p.id, p.school_id, p_left_on, v_kind, p_to_school, v_note, v_me, v_ended,
            v_off AND cardinality(v_guards) > 0, v_tell);

    -- (8) The notices: no reason, never the note.
    -- About him (subject_person_id), so db/176's terms gate holds it from a
    -- guardian who has not agreed to the terms, as every notice about him is.
    -- db/187 (DEPARTED_FAMILY §6): one of three bodies for each guardian.
    -- Eighteen or older the day he left (or no date of birth), db/62 ends her
    -- link that day; eighteen since, recorded late, it ended on his birthday:
    -- his record is his own. Otherwise his record stays hers, in
    -- Family; and with no other child of hers at the school, the school's
    -- fixtures, news and lifts are no longer shown to her. Never the kind,
    -- the note, the school he went to, who recorded it, or another child.
    v_adult := p.born IS NULL OR majority_on(p.born) <= p_left_on;
    v_lede := 'The school office recorded that ' || p.full_name || ' left ' || v_school || ' on ' || v_day || '. ';
    IF v_tell THEN
      FOREACH g IN ARRAY v_guards LOOP
        v_words := v_lede || CASE
          WHEN v_adult THEN 'Your link to him ended that day: his record is his own.'
          WHEN majority_on(p.born) <= v_today THEN 'Your link to him ended on his eighteenth birthday: his record is his own.'
          WHEN player_leave_other_child(g, p.id, p.school_id) THEN 'His record there stays yours to read, in Family.'
          ELSE 'His record there stays yours to read, in Family. ' || v_school
               || '''s fixtures, news and lifts are no longer shown to you.' END;
        INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                                  required_capability, is_public, subject_kind, subject_id, recipient_id,
                                  subject_person_id)
        VALUES (p.school_id, NULL, 'school', 'system', 'medium', 'Recorded as having left ' || v_school, v_words,
                'news.read', false, 'system', v_id, g, p.id)
        RETURNING id INTO v_notice;
        v_notices := v_notices || v_notice;
      END LOOP;
    END IF;
    IF p.team_code IS NOT NULL THEN
      INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                                required_capability, is_public, subject_kind, subject_id)
      VALUES (p.school_id, p.team_code, 'team', 'system', 'medium', 'Off the ' || p.team_code || ' list',
              p.full_name || ' has left the school; he is off the ' || p.team_code || ' list.'
                || CASE WHEN v_sheets IS NOT NULL THEN ' He was taken off the team sheet for: ' || v_sheets || '.' ELSE '' END,
              'player.roster.read', false, 'system', v_id)
      RETURNING id INTO v_notice;
      v_notices := v_notices || v_notice;
    END IF;
    UPDATE player_departure SET notice_ids = v_notices WHERE id = v_id;

    -- (11) db/187 (DEPARTED_FAMILY §5 step 4): a guardian with no other child
    -- at the school drives no lift there. Her declaration is withdrawn, kept
    -- as any withdrawn one is (D9); lift_driver_standing() reads no child at
    -- the school from now on. Her open offers on his side are cancelled when
    -- his membership closes, by db/70's deferred trigger (lift_links_settle()),
    -- at the end of this transaction: a lift already on the road is not.
    FOREACH g IN ARRAY v_guards LOOP
      CONTINUE WHEN player_leave_other_child(g, p.id, p.school_id);
      UPDATE lift_driver_declaration SET withdrawn_at = now()
       WHERE person_id = g AND school_id = p.school_id AND withdrawn_at IS NULL;
    END LOOP;
  EXCEPTION
    WHEN SQLSTATE 'P0001' THEN
      RETURN QUERY SELECT false, SQLERRM, NULL::uuid, NULL::text; RETURN;
    WHEN check_violation THEN
      -- The office reads everything a check here could name.
      GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
      RETURN QUERY SELECT false, 'refused', NULL::uuid, v_msg; RETURN;
  END;

  RETURN QUERY SELECT true, NULL::text, v_id, NULL::text;
END $$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ══════════════════════════════════════════════════════════════════
--  6 · A notice written to her by name (Kameel, 4 Dec 2026: "One wide door")
-- ══════════════════════════════════════════════════════════════════
-- A notice addressed to a person by name, about no child, at a school where
-- she holds a live assignment (person_live_at(): the test the concern door
-- itself asks), reaches her whatever its kind: the DSO's reply to a family
-- whose child has left, the driver's notices of a lift on the road, and any
-- other. The restrictive cuts on notification (recipient only, the
-- safeguarding cut, the sign-in gate, the side) still apply.
CREATE OR REPLACE FUNCTION notification_named_to_me(p_school uuid) RETURNS boolean AS $$
  SELECT app_user_id() IS NOT NULL AND p_school IS NOT NULL AND person_live_at(app_user_id(), p_school)
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DO $door$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notification'
                    AND policyname = 'notification_named_to_me') THEN
    CREATE POLICY notification_named_to_me ON notification
      FOR SELECT USING (recipient_id = app_user_id() AND subject_person_id IS NULL AND notification_named_to_me(school_id));
  END IF;
END $door$;


-- ══════════════════════════════════════════════════════════════════
--  7 · A departure recorded before this file: her declaration, as step (11)
-- ══════════════════════════════════════════════════════════════════
-- A guardian of a boy with an open departure who has no other child at that
-- school drives no lift there: her declaration withdrawn, as player_leave()
-- now does at the leaving. A second paste finds none.
UPDATE lift_driver_declaration x SET withdrawn_at = now()
 WHERE x.withdrawn_at IS NULL
   AND EXISTS (SELECT 1 FROM player_departure d
                 JOIN assignment_subject g ON g.player_id = d.player_id
                 JOIN role_assignment a ON a.id = g.assignment_id AND a.role = 'guardian'
                WHERE d.returned_on IS NULL AND d.school_id = x.school_id AND a.person_id = x.person_id)
   AND NOT player_leave_other_child(x.person_id, '00000000-0000-0000-0000-000000000000'::uuid, x.school_id);


-- ══════════════════════════════════════════════════════════════════
--  8 · Who may call what
-- ══════════════════════════════════════════════════════════════════
DO $grants$
DECLARE
  f text; r text;
  v_app      text[] := ARRAY['my_child_left_on(uuid)', 'notification_named_to_me(uuid)'];
  v_internal text[] := ARRAY['player_departed_now(uuid)', 'player_leave_other_child(uuid,uuid,uuid)',
                             'lift_driver_family_left(lift_offer)'];
BEGIN
  FOREACH f IN ARRAY v_app LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f::regprocedure);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO scrbrd_app', f::regprocedure);
  END LOOP;
  FOREACH f IN ARRAY v_internal LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f::regprocedure);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM scrbrd_app', f::regprocedure);
  END LOOP;
  -- A managed host's API roles (db/157).
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN
      FOREACH f IN ARRAY v_app || v_internal LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f::regprocedure, r);
      END LOOP;
    END IF;
  END LOOP;
END $grants$;


-- ══════════════════════════════════════════════════════════════════
--  9 · What this file promised, checked in the same paste
-- ══════════════════════════════════════════════════════════════════
-- The behaviour is asserted live in db/99 §163.
DO $check$
DECLARE f text; p record;
BEGIN
  FOR p IN SELECT x.oid::regprocedure::text AS f, x.prosecdef, x.provolatile, x.proconfig, x.prosrc
             FROM pg_proc x
            WHERE x.oid IN ('app_can(text,uuid,text,uuid,uuid)'::regprocedure, 'app_can_but_player(text,uuid,text,uuid,uuid)'::regprocedure,
                            'app_can_but_scorer(text,uuid,text,uuid,uuid)'::regprocedure,
                            'app_enrolled_at(uuid)'::regprocedure,
                            'side_reach_on(text,uuid,text,uuid,date)'::regprocedure, 'my_fixture_ends(text)'::regprocedure,
                            'my_own_side_fixtures()'::regprocedure, 'my_sides(text)'::regprocedure, 'my_child_fixtures()'::regprocedure,
                            'news_own_old_side(uuid,text,date)'::regprocedure, 'news_plan_reach(uuid,text,date)'::regprocedure,
                            'lift_at_school(uuid)'::regprocedure, 'lift_family_at(uuid,uuid,text)'::regprocedure,
                            'lift_is_driver(lift_offer)'::regprocedure, 'lift_my_offers()'::regprocedure,
                            'player_leave(uuid,date,text,uuid,text,boolean,boolean)'::regprocedure,
                            'player_departed_now(uuid)'::regprocedure, 'my_child_left_on(uuid)'::regprocedure,
                            'player_leave_other_child(uuid,uuid,uuid)'::regprocedure,
                            'lift_driver_family_left(lift_offer)'::regprocedure, 'notification_named_to_me(uuid)'::regprocedure) LOOP
    IF NOT p.prosecdef OR NOT ('search_path=pg_catalog, public, pg_temp' = ANY (coalesce(p.proconfig, '{}')))
       OR p.provolatile <> (CASE WHEN p.f LIKE 'player_leave(%' THEN 'v' ELSE 's' END) THEN
      RAISE EXCEPTION 'db/187: % is not a pinned definer of its own volatility', p.f;
    END IF;
    IF has_function_privilege('public', p.f, 'EXECUTE') THEN
      RAISE EXCEPTION 'db/187: PUBLIC may call %', p.f;
    END IF;
    IF p.f NOT IN ('player_departed_now(uuid)', 'my_child_left_on(uuid)', 'player_leave_other_child(uuid,uuid,uuid)',
                   'lift_driver_family_left(lift_offer)', 'notification_named_to_me(uuid)')
       AND position('db/187' IN p.prosrc) = 0 AND p.f NOT LIKE 'player_leave(%' THEN
      RAISE EXCEPTION 'db/187: % does not carry its change', p.f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['app_can(text,uuid,text,uuid,uuid)', 'my_child_left_on(uuid)', 'notification_named_to_me(uuid)',
                           'player_leave(uuid,date,text,uuid,text,boolean,boolean)'] LOOP
    IF NOT has_function_privilege('scrbrd_app', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'db/187: the application cannot call %', f;
    END IF;
  END LOOP;
  IF has_function_privilege('scrbrd_app', 'player_departed_now(uuid)', 'EXECUTE')
     OR has_function_privilege('scrbrd_app', 'player_leave_other_child(uuid,uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('scrbrd_app', 'lift_driver_family_left(lift_offer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'db/187: the application may call an internal helper';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy pol WHERE pol.polrelid = 'notification'::regclass AND pol.polname = 'notification_named_to_me'
                    AND pol.polpermissive AND pol.polcmd = 'r') THEN
    RAISE EXCEPTION 'db/187: notification_named_to_me is not a permissive read on notification';
  END IF;
  -- The twins stay twins: each is app_can() bar its one line.
  IF (SELECT replace(prosrc, E'       AND a.role <> ''player''\n', '') FROM pg_proc WHERE oid = 'app_can_but_player(text,uuid,text,uuid,uuid)'::regprocedure)
     IS DISTINCT FROM (SELECT prosrc FROM pg_proc WHERE oid = 'app_can(text,uuid,text,uuid,uuid)'::regprocedure) THEN
    RAISE EXCEPTION 'db/187: app_can_but_player() is no longer app_can() bar its `player` line';
  END IF;
  IF (SELECT replace(prosrc, E'       AND a.role <> ''scorer''\n', '') FROM pg_proc WHERE oid = 'app_can_but_scorer(text,uuid,text,uuid,uuid)'::regprocedure)
     IS DISTINCT FROM (SELECT prosrc FROM pg_proc WHERE oid = 'app_can(text,uuid,text,uuid,uuid)'::regprocedure) THEN
    RAISE EXCEPTION 'db/187: app_can_but_scorer() is no longer app_can() bar its `scorer` line';
  END IF;
END $check$;
