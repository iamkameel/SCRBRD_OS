-- ══════════════════════════════════════════════════════════════════
--  215 · The principal or the director of sport lets a listed parent in
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. One capability, its functions, and seven bodies edited: no table,
-- column, policy, role or trigger changes, and no row about a person is written.
--
-- Kameel, 24 Dec 2026: "Yes, principal or director of sport can do it too." A
-- parent the school listed signs in with Google, and somebody who did not list
-- her looks before that account opens hers (db/198). A school with one person at
-- the office had nobody else to look. Still two people for every parent.
--
-- WHAT THIS CHANGES
--   1. ONE CAPABILITY.  + guardian.signin.confirm: the office, the principal, the
--      director of sport (and the owner's key, which holds every one). It issues no
--      code, makes no account, no link and no role. Neither the principal nor the
--      director gains user.invite, guardian.link.manage or the grant of a guardian.
--   2. A NARROW DOOR.
--        + guardian_signin_boys(user)      the boys a guardian's account is linked
--                                          to, or a waiting request of hers names
--        + guardian_signin_refusal(user)   who may answer an account's claims:
--          auth_office_refusal() first, and its yes stands; where it said
--          not_permitted, a holder of the capability by his own appointment at the
--          account's school, for an account that is live, is no pupil's, holds no
--          role but a parent's at that school, and whose every live link is to a
--          boy there (a waiting request is not a link). Not a platform account, a
--          borrowed role or a pad. A parent's account is answered by nobody on
--          user.invite alone: whoever may grant a parent's role, or this door.
--        ~ pending_claims(), pending_claim_confirm(), pending_claim_decline() ask it.
--          Every other door goes on asking auth_office_refusal(), untouched: a code,
--          an account's sign-ins, removing one, a rename, an enable.
--   3. WHO, OF THOSE, DOES NOT ANSWER HER.
--        + guardian_signin_withheld(user)
--          guardian_link_yours   made or checked her link, or filed or decided her
--                                request (db/198), whatever role she holds. Decline
--                                asks it now as Confirm does: the answer, yes or no,
--                                is somebody else's.
--          guardian_own_family   anybody who is, or was, a parent of the same boy,
--                                whatever role he holds: the office too. The
--                                addresses are kept from him as well.
--        + pending_claim_about(user)   what the list says of a row beside its
--          addresses: is it a parent's (so no code), which of the two above holds
--          the caller back, and what there is to judge by: the boys she is linked
--          to (or, with no link yet, asks for) by id, so that the read names only
--          those the caller may read; who listed her and on what day; and whether
--          a Google account has opened the account before. Nothing to anybody who
--          may not answer it.
--        ~ pending_claim_confirm()   a parent's FIRST sign-in only, whoever asks:
--          guardian_has_sign_in where her account has one that works. She adds a
--          second herself (Me); one she has lost, the office removes first.
--   4. SOMEBODY ELSE ALWAYS HEARS.  ~ guardian_claim_notice(): the boy's other
--      guardians, else his principal, as before; else whoever made the link (at the
--      office, the director of sport, or the owner), else the office, else the director of sport, else the
--      owner. Never the person who confirmed, at any step. And SHE is told, of her
--      own account. Each of these is sent by itself, however many there are in a
--      day: db/210's daily count is of links and codes, and never of these.
--        ~ pending_claim_decline()   the third decline of one account's claims, and
--          every one after, tells the principal, or the director of sport where the
--          principal declined it: one notice a day, with the count
--        ~ auth_identity_revoke()    the person whose sign-in the office removed is told,
--          and where she is a parent a head of the school is: the principal, the DSO
--          where the principal removed it or there is none, or the owner
--        ~ pending_claim_confirm()   whoever removed a sign-in from an account, a
--          parent's or anybody's, never confirms the next one: sign_in_removed_by_you
--        + account_told(user, title, body)   one notice to one person of his own account
--        + sign_in_part(address)     n...@gmail.com
--        + sign_in_shown(user, own)  the same, of the account's newest Google sign-in
--        ~ guardian_link_told()      a name Google gave (the account made itself) is
--          said to staff with part of its address, and so is the name in the notice
--          above. The copy to the boy's other parents has the name alone.
--   5. THE SECOND STEP (db/209). The office's confirm is an act behind it
--      (user.invite), so this is too: asked for, and a printed code does not open it.
--        ~ second_step_open()   the act is on its list
--
-- An earlier file that writes one of these seven, pasted again after this, puts back
-- its own body: paste this file again after it. db/198's own check refuses to be
-- pasted after this.
--
-- TO PASTE: after db/213, as the schema owner, as one run (the SQL Editor's single
-- run, or psql -1 -v ON_ERROR_STOP=1 -f). It takes no lock on any table a person
-- waits on. Safe to paste twice: the second run changes nothing. SCHEMA FIRST:
-- services/api/expected-migrations.json lists 215. Its proof is db/99 §194.

SET lock_timeout = '10s';

-- ── 0 · What this file stands on ───────────────────────────────────
CREATE OR REPLACE FUNCTION pg_temp._v215_fold(p_fn text) RETURNS text AS $$
  SELECT md5(regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g')) FROM pg_proc p WHERE p.oid = to_regprocedure(p_fn)
$$ LANGUAGE sql STABLE;

DROP TABLE IF EXISTS pg_temp._v215_edits;
CREATE TEMP TABLE _v215_edits (fn text, was text, old_ text, new_ text);
INSERT INTO _v215_edits VALUES
  ('pending_claims()', 'd76db45e4ce4a1781888a98915076fa7',
   'SELECT c.id, u.id, u.name, app_user_email_seen(u.id, u.school_id, u.email), u.active, u.school_id,
         app_user_email_seen(u.id, u.school_id, c.email),',
   'SELECT c.id, u.id, u.name,
         CASE WHEN guardian_signin_withheld(u.id) IS DISTINCT FROM ''guardian_own_family'' THEN app_user_email_seen(u.id, u.school_id, u.email) END,
         u.active, u.school_id,
         CASE WHEN guardian_signin_withheld(u.id) IS DISTINCT FROM ''guardian_own_family'' THEN app_user_email_seen(u.id, u.school_id, c.email) END,'),
  ('pending_claims()', NULL, 'auth_office_refusal(c.user_id) IS NULL', 'guardian_signin_refusal(c.user_id) IS NULL'),
  ('pending_claim_confirm(uuid)', '9f417865f947c35ada11d7de91ead163', 'v_why := auth_office_refusal(c.user_id);', 'v_why := guardian_signin_refusal(c.user_id);'),
  ('pending_claim_confirm(uuid)', NULL,
   'IF auth_guardian_account(c.user_id) AND guardian_link_made_by(c.user_id, v_me) THEN
    RETURN QUERY SELECT false, ''guardian_link_yours''; RETURN;
  END IF;',
   '-- db/215: nor does anybody who is a parent of the same boy, whatever role he holds.
  v_why := guardian_signin_withheld(c.user_id);
  IF v_why IS NOT NULL THEN RETURN QUERY SELECT false, v_why; RETURN; END IF;
  -- db/215: whoever removed a sign-in from an account, anybody''s, does not say who opens it next.
  IF sign_in_removed_by_me(c.user_id) THEN RETURN QUERY SELECT false, ''sign_in_removed_by_you''; RETURN; END IF;
  -- db/215: her first sign-in, and no other.
  IF auth_guardian_account(c.user_id) AND EXISTS (SELECT 1 FROM auth_identity x WHERE x.user_id = c.user_id AND x.revoked_at IS NULL) THEN
    RETURN QUERY SELECT false, ''guardian_has_sign_in''; RETURN;
  END IF;'),
  ('pending_claim_decline(uuid)', '110d4d904c38ab2f4addd95a9033b4c4', 'v_why := auth_office_refusal(c.user_id);', 'v_why := guardian_signin_refusal(c.user_id);'),
  ('pending_claim_decline(uuid)', NULL,
   'IF c.resolved_at IS NOT NULL THEN RETURN QUERY SELECT false, ''already_resolved''; RETURN; END IF;',
   'IF c.resolved_at IS NOT NULL THEN RETURN QUERY SELECT false, ''already_resolved''; RETURN; END IF;
  -- db/215: whoever may not confirm a parent does not turn her away either.
  v_why := coalesce(guardian_signin_withheld(c.user_id),
                    CASE WHEN auth_guardian_account(c.user_id) AND sign_in_removed_by_me(c.user_id) THEN ''sign_in_removed_by_you'' END);
  IF v_why IS NOT NULL THEN RETURN QUERY SELECT false, v_why; RETURN; END IF;'),
  ('pending_claim_decline(uuid)', NULL,
   'PERFORM auth_identity_log(''auth.claim_declined'', c.user_id);',
   'PERFORM auth_identity_log(''auth.claim_declined'', c.user_id);
  -- db/215: from the third time one account''s claims are turned away, a head of the school hears.
  PERFORM claims_declined_told(c.user_id);'),
  ('auth_identity_revoke(uuid)', '28235bbf1445b3b390094ae3dc5b00a2',
   'PERFORM auth_identity_log(''auth.identity_revoked'', i.user_id);',
   'PERFORM auth_identity_log(''auth.identity_revoked'', i.user_id);
  -- db/215: and the person whose it was is told.
  PERFORM account_told(i.user_id, ''A sign-in was removed from your account'',
    ''The school removed a Google sign-in ('' || sign_in_part(i.email_at_link) || '') from your SCRBRD account on '' || to_char(sa_today(), ''FMDD FMMonth YYYY'')
      || '', and every device was signed out. If you did not expect this, ask the school office.'');
  PERFORM guardian_signin_removed_told(i.user_id);'),
  ('guardian_link_told()', 'a2e83cedc58c27b10dd680d0f8c823dd',
   'v_said || ''If that is wrong, ring the school office.''', 'replace(v_said, '' was linked to '', sign_in_shown(v_who, true) || '' was linked to '') || ''If that is wrong, ring the school office.'''),
  ('second_step_open(uuid,text,uuid,timestamptz,text)', '75a4b0d82a778e569cbc9e5c006f6156',
   'ARRAY[''user.role.assign'', ''user.invite'', ''guardian.link.manage'',', 'ARRAY[''user.role.assign'', ''user.invite'', ''guardian.signin.confirm'', ''guardian.link.manage'',');

DO $guard$
DECLARE r record; v text; v_mine boolean;
BEGIN
  IF to_regprocedure('second_step_open(uuid,text,uuid,timestamptz,text)') IS NULL OR to_regprocedure('guardian_claim_notice(uuid)') IS NULL
     OR to_regprocedure('player_departure_open(uuid,uuid)') IS NULL OR to_regprocedure('app_user_email_seen(uuid,uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'db/215 needs db/209, db/198, db/187 and db/118: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'role_capability'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/215: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
  -- Each body is the earlier file's, or this file's own.
  FOR r IN SELECT * FROM pg_temp._v215_edits WHERE was IS NOT NULL LOOP
    SELECT p.prosrc INTO v FROM pg_proc p WHERE p.oid = to_regprocedure(r.fn);
    v_mine := (SELECT bool_and(position(e.new_ IN v) > 0) FROM pg_temp._v215_edits e WHERE e.fn = r.fn);
    IF NOT v_mine AND pg_temp._v215_fold(r.fn) IS DISTINCT FROM r.was THEN
      RAISE EXCEPTION 'db/215: % is neither the earlier file''s body nor this file''s own (%); read what changed it before pasting', r.fn, pg_temp._v215_fold(r.fn);
    END IF;
  END LOOP;
  IF pg_temp._v215_fold('guardian_claim_notice(uuid)') IS DISTINCT FROM '3a96044b3ef5abe6df6a2a9f4037e85c'
     AND position('db/215' IN (SELECT p.prosrc FROM pg_proc p WHERE p.oid = 'guardian_claim_notice(uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'db/215: guardian_claim_notice() is not db/198''s; read what changed it before pasting';
  END IF;
END $guard$;


-- ── 1 · The capability ─────────────────────────────────────────────
-- Asked for by the second step (db/209): the column's own default, said aloud.
INSERT INTO capability (name) VALUES ('guardian.signin.confirm') ON CONFLICT (name) DO NOTHING;
INSERT INTO role_capability (role, capability) VALUES
  ('superadmin',      'guardian.signin.confirm'),
  ('principal',       'guardian.signin.confirm'),
  ('directorofsport', 'guardian.signin.confirm'),
  ('schooladmin',     'guardian.signin.confirm')
ON CONFLICT DO NOTHING;


-- ── 2 · Who may answer, and who does not ───────────────────────────
CREATE OR REPLACE FUNCTION guardian_signin_boys(p_user uuid) RETURNS SETOF uuid AS $$
  SELECT l.player_id FROM assignment_subject l JOIN role_assignment a ON a.id = l.assignment_id
   WHERE a.person_id = p_user AND a.role = 'guardian' AND a.active
     AND (a.valid_until IS NULL OR a.valid_until > sa_today()) AND (a.expires_at IS NULL OR a.expires_at > now())
     AND l.verification_state IN ('pending', 'verified') AND (l.valid_until IS NULL OR l.valid_until > sa_today())
  UNION
  SELECT q.player_id FROM role_request q
   WHERE q.person_id = p_user AND q.role = 'guardian' AND q.state = 'pending' AND q.player_id IS NOT NULL
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION guardian_signin_boys(uuid) IS
  'The boys a guardian''s account is linked to, checked or waiting, or a waiting request of hers names (db/215). The owner''s own bodies'' alone.';

CREATE OR REPLACE FUNCTION guardian_signin_refusal(p_user uuid) RETURNS text AS $$
DECLARE v_no text := auth_office_refusal(p_user); v_school uuid;
BEGIN
  -- user.invite alone (the director of sport's) does not answer a parent's.
  IF v_no IS NULL AND auth_guardian_account(p_user)
     AND NOT app_may_grant_at('guardian', (SELECT u.school_id FROM app_user u WHERE u.id = p_user)) THEN v_no := 'not_permitted'; END IF;
  -- The office's yes stands, and so does every no but the plain one.
  IF v_no IS DISTINCT FROM 'not_permitted' OR p_user = app_user_id() OR app_pad_scoped() THEN RETURN v_no; END IF;
  SELECT u.school_id INTO v_school FROM app_user u WHERE u.id = p_user AND u.active AND u.player_id IS NULL;
  -- A parent's account and nothing else, every live link of it to a boy at the account's own school.
  -- A staff role that has yet to start counts against it.
  IF v_school IS NULL
     OR EXISTS (SELECT 1 FROM role_assignment a
                 WHERE a.person_id = p_user AND a.active AND (a.role <> 'guardian' OR a.school_id IS DISTINCT FROM v_school)
                   AND (a.valid_until IS NULL OR a.valid_until > sa_today()) AND (a.expires_at IS NULL OR a.expires_at > now()))
     OR (SELECT bool_and(p.school_id = v_school AND NOT player_departure_open(p.id, v_school))
           FROM assignment_subject l JOIN role_assignment a ON a.id = l.assignment_id JOIN player p ON p.id = l.player_id
          WHERE a.person_id = p_user AND a.role = 'guardian' AND a.active AND l.verification_state IN ('pending', 'verified')
            AND (l.valid_until IS NULL OR l.valid_until > sa_today()) AND (a.valid_until IS NULL OR a.valid_until > sa_today())) IS NOT TRUE THEN
    RETURN v_no;
  END IF;
  -- Held by his own appointment there: not a support hour, and not the platform's account.
  IF NOT EXISTS (SELECT 1 FROM role_assignment a JOIN role_capability c ON c.role = a.role AND c.capability = 'guardian.signin.confirm'
                  WHERE a.person_id = app_user_id() AND a.active AND a.school_id = v_school AND a.expires_at IS NULL
                    AND (a.valid_from IS NULL OR a.valid_from <= sa_today()) AND (a.valid_until IS NULL OR a.valid_until > sa_today())
                    AND NOT EXISTS (SELECT 1 FROM duty_suspension d WHERE d.assignment_id = a.id AND d.lifted_at IS NULL))
     OR EXISTS (SELECT 1 FROM role_assignment a
                 WHERE a.person_id = app_user_id() AND a.active AND a.school_id IS NULL
                   AND (a.valid_until IS NULL OR a.valid_until > sa_today()) AND (a.expires_at IS NULL OR a.expires_at > now()))
     OR NOT app_can('guardian.signin.confirm', v_school, '*'::text,
                    '00000000-0000-0000-0000-000000000000'::uuid, '00000000-0000-0000-0000-000000000000'::uuid) THEN
    RETURN v_no;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION guardian_signin_refusal(uuid) IS
  'Who may answer an account''s Google sign-in claims: NULL, or why not (db/215). auth_office_refusal(), and for a parent''s account alone a holder of guardian.signin.confirm at its school.';

-- A name Google gave is anybody's to choose: part of the address goes with it.
CREATE OR REPLACE FUNCTION sign_in_part(p_address text) RETURNS text AS $$
  SELECT left(p_address, 1) || '...@' || split_part(p_address, '@', 2)
$$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION sign_in_part(text) IS 'Part of an address, enough to know one''s own by: n...@gmail.com (db/215).';

-- p_own: only where the account made itself with Google, so its name is Google's.
CREATE OR REPLACE FUNCTION sign_in_shown(p_user uuid, p_own boolean) RETURNS text AS $$
  SELECT coalesce((SELECT ' (' || sign_in_part(x.email_at_link) || ')' FROM auth_identity x
                    WHERE x.user_id = p_user AND x.revoked_at IS NULL AND (NOT p_own OR x.linked_how = 'new_account')
                    ORDER BY x.linked_at DESC, x.id LIMIT 1), '')
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- One person, of his own account, at his own school. An account with no school has nobody to tell it.
CREATE OR REPLACE FUNCTION account_told(p_user uuid, p_title text, p_body text) RETURNS void AS $$
  INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                            required_capability, is_public, subject_kind, subject_id, recipient_id)
  SELECT u.school_id, NULL, 'school', 'system', 'medium', p_title, p_body, 'news.read', false, 'system', u.id, u.id
    FROM app_user u WHERE u.id = p_user AND u.school_id IS NOT NULL
$$ LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- Who of a school hears what one person did alone: its principals, unless one of them did it;
-- else its DSOs; else the owner. Never the person who did it, nor the one it is about.
CREATE OR REPLACE FUNCTION principal_else_dso_else_owner(p_school uuid, p_did uuid, p_about uuid) RETURNS uuid[] AS $$
DECLARE v uuid[]; k text;
BEGIN
  FOREACH k IN ARRAY ARRAY['principal', 'dso', 'superadmin'] LOOP
    CONTINUE WHEN k = 'principal' AND person_live_at(p_did, p_school, ARRAY['principal']);
    SELECT array_agg(DISTINCT a.person_id) INTO v FROM role_assignment a JOIN app_user u ON u.id = a.person_id AND u.active
     WHERE a.role = k AND a.active AND a.person_id IS DISTINCT FROM p_did AND a.person_id IS DISTINCT FROM p_about
       AND CASE k WHEN 'superadmin' THEN a.school_id IS NULL AND (a.valid_until IS NULL OR a.valid_until > sa_today()) AND (a.expires_at IS NULL OR a.expires_at > now())
                  ELSE a.school_id = p_school AND person_live_at(a.person_id, p_school, ARRAY[k]) END;
    IF v IS NOT NULL THEN RETURN v; END IF;
  END LOOP;
  RETURN '{}';
END $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION principal_else_dso_else_owner(uuid,uuid,uuid) IS
  'Who hears what one person did alone at a school (db/215): its principals, else its DSOs, else the owner; never whoever did it or whom it is about.';

CREATE OR REPLACE FUNCTION guardian_signin_withheld(p_user uuid) RETURNS text AS $$
  SELECT CASE
    WHEN NOT auth_guardian_account(p_user) THEN NULL
    -- A parent of the same boy, now or before: a link that was refused is not one.
    -- Whatever else he holds at the school, or on the platform.
    WHEN EXISTS (SELECT 1 FROM guardian_signin_boys(p_user) b
                  WHERE b IN (SELECT l.player_id FROM assignment_subject l JOIN role_assignment a ON a.id = l.assignment_id
                               WHERE a.person_id = app_user_id() AND a.role = 'guardian' AND l.verification_state <> 'rejected'
                              UNION SELECT guardian_signin_boys(app_user_id())))
      THEN 'guardian_own_family'
    WHEN guardian_link_made_by(p_user, app_user_id()) THEN 'guardian_link_yours' END
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION guardian_signin_withheld(uuid) IS
  'Why the caller, who may answer a school''s claims, does not answer this parent''s: guardian_link_yours or guardian_own_family, or NULL (db/215).';

-- Did the caller remove a sign-in from this account? The person whose it is may.
CREATE OR REPLACE FUNCTION sign_in_removed_by_me(p_user uuid) RETURNS boolean AS $$
  SELECT EXISTS (SELECT 1 FROM auth_identity x WHERE x.user_id = p_user AND x.revoked_by = app_user_id() AND p_user <> app_user_id())
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- A head of the school hears that a parent's sign-in was removed: his principal; the DSO
-- where the principal removed it or there is none; the owner where there is neither.
CREATE OR REPLACE FUNCTION guardian_signin_removed_told(p_user uuid) RETURNS void AS $$
DECLARE v_school uuid; v_name text; v_to uuid[];
BEGIN
  IF NOT auth_guardian_account(p_user) THEN RETURN; END IF;
  SELECT u.school_id, u.name INTO v_school, v_name FROM app_user u WHERE u.id = p_user;
  IF v_school IS NULL THEN RETURN; END IF;
  v_to := principal_else_dso_else_owner(v_school, app_user_id(), p_user);
  INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                            required_capability, is_public, subject_kind, subject_id, recipient_id)
  SELECT v_school, NULL, 'school', 'system', 'medium', 'A parent''s sign-in was removed',
         v_name || '''s Google sign-in was removed on ' || to_char(sa_today(), 'FMDD FMMonth YYYY') || ' by ' || actor_words(app_user_id())
           || '. They cannot sign in until somebody else at the school lets a new one in. If the school did not expect this, ring them today.',
         'news.read', false, 'system', p_user, h
    FROM unnest(v_to) h;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- The third decline of one account's claims, and every one after it: the principal, or the
-- director of sport where the principal declined it. One notice a day, its count kept current.
CREATE OR REPLACE FUNCTION claims_declined_told(p_user uuid) RETURNS void AS $$
DECLARE v_title constant text := 'Google sign-ins to one account keep being declined'; v_n int; v_body text; u record; h uuid;
BEGIN
  SELECT count(*) INTO v_n FROM pending_claim x WHERE x.user_id = p_user AND x.resolved_how = 'declined';
  IF v_n < 3 THEN RETURN; END IF;
  SELECT x.id, x.school_id, x.player_id, x.name INTO u FROM app_user x WHERE x.id = p_user;
  v_body := v_n || ' requests to open ' || CASE WHEN person_is_pupil(u.id) AND u.player_id IS NULL THEN 'a pupil''s account' ELSE u.name || '''s account' END
    || ' with a Google account have been declined, the last on ' || to_char(sa_today(), 'FMDD FMMonth YYYY') || ' by ' || actor_words(app_user_id())
    || '. The address on record may be wrong, or somebody else may be trying to get in. Ask the school office which.';
  FOREACH h IN ARRAY school_head_told(u.school_id, 'principal', ARRAY[u.id, app_user_id()]) LOOP
    UPDATE notification n SET body = v_body
     WHERE n.recipient_id = h AND n.kind = 'system' AND n.subject_id = u.id AND n.title = v_title AND sa_date(n.published_at) = sa_today();
    CONTINUE WHEN FOUND;
    INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body, required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
    VALUES (u.school_id, NULL, 'school', 'system', 'medium', v_title, v_body, 'news.read', false, 'system', u.id, h, u.player_id);
  END LOOP;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

DROP FUNCTION IF EXISTS pending_claim_about(uuid);
CREATE FUNCTION pending_claim_about(p_user uuid)
RETURNS TABLE (parent boolean, withheld text, boys uuid[], asking boolean, listed_by text, listed_on date, google text, removed_by text, removed_on date) AS $$
  WITH link AS (
    SELECT l.player_id, coalesce(nullif(l.created_by, p_user), l.verified_by) AS by_, sa_date(l.created_at) AS on_
      FROM assignment_subject l JOIN role_assignment a ON a.id = l.assignment_id
     WHERE a.person_id = p_user AND a.role = 'guardian' AND a.active AND l.verification_state IN ('pending', 'verified')
       AND (l.valid_until IS NULL OR l.valid_until > sa_today()))
  SELECT auth_guardian_account(p_user),
         coalesce(guardian_signin_withheld(p_user), CASE WHEN sign_in_removed_by_me(p_user) THEN 'sign_in_removed_by_you' END),
         ARRAY(SELECT b FROM guardian_signin_boys(p_user) b ORDER BY b), NOT EXISTS (SELECT 1 FROM link),
         (SELECT string_agg(DISTINCT actor_words(k.by_), ' and ') FROM link k), (SELECT max(k.on_) FROM link k),
         CASE WHEN NOT EXISTS (SELECT 1 FROM auth_identity x WHERE x.user_id = p_user) THEN 'first'
              WHEN EXISTS (SELECT 1 FROM auth_identity x WHERE x.user_id = p_user AND x.revoked_at IS NULL) THEN 'has'
              ELSE 'removed' END,
         gone.by_, gone.on_
    FROM (SELECT 1) one
    LEFT JOIN LATERAL (SELECT actor_words(x.revoked_by) AS by_, sa_date(x.revoked_at) AS on_ FROM auth_identity x
                        WHERE x.user_id = p_user AND x.revoked_at IS NOT NULL ORDER BY x.revoked_at DESC, x.id LIMIT 1) gone ON true
   WHERE guardian_signin_refusal(p_user) IS NULL
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION pending_claim_about(uuid) IS
  'Beside a row of pending_claims(): is the account a parent''s, is the caller held back from answering it, and what there is to judge by: her boys by id, who listed her and when, and whether Google has opened the account before (db/215). No row to anybody who may not read the claim.';


-- ── 3 · Somebody else always hears ─────────────────────────────────
-- db/198's, with three more steps after the principal, the one who confirmed left
-- out of every one of them, and "the school" where it said the office confirmed.
CREATE OR REPLACE FUNCTION guardian_claim_notice(p_user uuid) RETURNS integer AS $$
DECLARE
  b record; r uuid; v_to uuid[]; v_family boolean; v_step int; n integer := 0;
  v_who text := coalesce((SELECT u.name FROM app_user u WHERE u.id = p_user), 'An account');
  v_day text := to_char(sa_today(), 'FMDD FMMonth YYYY');
BEGIN
  FOR b IN
    SELECT p.id, p.full_name, p.school_id, coalesce(s.name, 'the school') AS school
      FROM player p LEFT JOIN school s ON s.id = p.school_id
     WHERE p.id IN (SELECT guardian_signin_boys(p_user)) ORDER BY p.id
  LOOP
    v_to := ARRAY(SELECT g FROM unnest(player_leave_guardians(b.id)) g
                   WHERE g <> p_user AND g IS DISTINCT FROM app_user_id() ORDER BY g);
    v_family := cardinality(v_to) > 0;
    -- db/215: his principal; whoever made her link; the office; the director of
    -- sport; the owner. The first of them with anybody in it.
    FOR v_step IN 1..5 LOOP
      EXIT WHEN cardinality(v_to) > 0;
      v_to := ARRAY(SELECT DISTINCT x.person_id FROM role_assignment x JOIN app_user u ON u.id = x.person_id AND u.active
                     WHERE x.active AND x.person_id <> p_user AND x.person_id IS DISTINCT FROM app_user_id()
                       AND CASE v_step
                             WHEN 1 THEN x.school_id = b.school_id AND x.role = 'principal'
                             WHEN 2 THEN ((x.school_id = b.school_id AND x.role IN ('schooladmin', 'directorofsport'))
                                          OR (x.school_id IS NULL AND x.role = 'superadmin'))
                                         AND guardian_link_made_by(p_user, x.person_id)
                             WHEN 3 THEN x.school_id = b.school_id AND x.role = 'schooladmin'
                             WHEN 4 THEN x.school_id = b.school_id AND x.role = 'directorofsport'
                             ELSE x.school_id IS NULL AND x.role = 'superadmin' END
                       AND (x.valid_from  IS NULL OR x.valid_from  <= sa_today())
                       AND (x.valid_until IS NULL OR x.valid_until >  sa_today())
                       AND (x.expires_at  IS NULL OR x.expires_at  >  now())
                     ORDER BY 1);
    END LOOP;
    FOREACH r IN ARRAY v_to LOOP
      INSERT INTO notification (school_id, team_code, scope_level, kind, urgency, title, body,
                                required_capability, is_public, subject_kind, subject_id, recipient_id, subject_person_id)
      VALUES (b.school_id, NULL, 'school', 'system', 'medium', 'A sign-in added to a parent''s account',
              v_who || CASE WHEN v_family THEN '' ELSE sign_in_shown(p_user, false) END || ', linked to ' || b.full_name || ' at ' || b.school || ' as a parent or guardian, can now sign in'
                || ' with a Google account the school confirmed on ' || v_day || '. '
                || CASE WHEN v_family THEN 'If you do not know of this, tell the school office.'
                        ELSE 'He has no other guardian on record to tell. If the school did not expect this, the office removes the sign-in on People.' END,
              'news.read', false, 'system', p_user, r, CASE WHEN v_family THEN b.id END);
      n := n + 1;
    END LOOP;
  END LOOP;
  -- And she is: her own account, whoever else heard.
  PERFORM account_told(p_user, 'A Google sign-in was added to your account',
    'The school let a Google account' || sign_in_shown(p_user, false) || ' open your SCRBRD account on ' || v_day || '. If that was not you, tell the school office.');
  RETURN n;
END $$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;


-- ── 4 · The doors, edited in place ─────────────────────────────────
DO $edits$
DECLARE r record; v text; v_src text;
BEGIN
  FOR r IN SELECT e.fn FROM pg_temp._v215_edits e GROUP BY e.fn LOOP
    SELECT p.prosrc INTO v_src FROM pg_proc p WHERE p.oid = r.fn::regprocedure;
    CONTINUE WHEN (SELECT bool_and(position(e.new_ IN v_src) > 0) FROM pg_temp._v215_edits e WHERE e.fn = r.fn);   -- a second paste
    v := pg_get_functiondef(r.fn::regprocedure);
    DECLARE e record; BEGIN
      FOR e IN SELECT * FROM pg_temp._v215_edits x WHERE x.fn = r.fn LOOP
        IF (length(v) - length(replace(v, e.old_, ''))) / length(e.old_) <> 1 THEN
          RAISE EXCEPTION 'db/215: % does not hold what this file changes once: %', r.fn, left(e.old_, 60);
        END IF;
        v := replace(v, e.old_, e.new_);
      END LOOP;
    END;
    EXECUTE v;
  END LOOP;
END $edits$;


-- ── 5 · Who may call them, and what this file promised ─────────────
DO $grants$
DECLARE f text; r text;
BEGIN
  FOREACH f IN ARRAY ARRAY['guardian_signin_boys(uuid)', 'guardian_signin_refusal(uuid)', 'guardian_signin_withheld(uuid)',
                           'pending_claim_about(uuid)', 'guardian_claim_notice(uuid)', 'sign_in_part(text)', 'sign_in_shown(uuid,boolean)',
                           'account_told(uuid,text,text)', 'sign_in_removed_by_me(uuid)', 'guardian_signin_removed_told(uuid)', 'claims_declined_told(uuid)',
                           'principal_else_dso_else_owner(uuid,uuid,uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    FOREACH r IN ARRAY ARRAY['scrbrd_app', 'anon', 'authenticated', 'service_role'] LOOP
      IF to_regrole(r) IS NOT NULL THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
    END LOOP;
  END LOOP;
END $grants$;
GRANT EXECUTE ON FUNCTION pending_claim_about(uuid), sign_in_part(text) TO scrbrd_app;

DO $check$
DECLARE r record; got text;
BEGIN
  FOR r IN SELECT p.*, x.app FROM (VALUES ('guardian_signin_boys(uuid)', false), ('guardian_signin_refusal(uuid)', false), ('guardian_signin_withheld(uuid)', false),
                                          ('guardian_claim_notice(uuid)', false), ('second_step_open(uuid,text,uuid,timestamptz,text)', false),
                                          ('sign_in_shown(uuid,boolean)', false), ('account_told(uuid,text,text)', false), ('guardian_link_told()', false),
                                          ('sign_in_removed_by_me(uuid)', false), ('guardian_signin_removed_told(uuid)', false), ('claims_declined_told(uuid)', false), ('principal_else_dso_else_owner(uuid,uuid,uuid)', false),
                                          ('auth_identity_revoke(uuid)', true), ('pending_claim_about(uuid)', true), ('pending_claims()', true), ('pending_claim_confirm(uuid)', true),
                                          ('pending_claim_decline(uuid)', true)) x (fn, app) JOIN pg_proc p ON p.oid = x.fn::regprocedure LOOP
    IF NOT r.prosecdef OR r.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public, pg_temp'] THEN
      RAISE EXCEPTION 'db/215: % is not a definer with its search_path pinned', r.proname;
    END IF;
    IF has_function_privilege('scrbrd_app', r.oid, 'EXECUTE') <> r.app OR has_function_privilege('public', r.oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'db/215: % is executable by the wrong roles', r.proname;
    END IF;
  END LOOP;
  SELECT string_agg(c.role, ',' ORDER BY c.role) INTO got FROM role_capability c WHERE c.capability = 'guardian.signin.confirm' AND c.second_step;
  IF got IS DISTINCT FROM 'directorofsport,principal,schooladmin,superadmin' THEN
    RAISE EXCEPTION 'db/215: guardian.signin.confirm is held, and asked for by the second step, by %', got;
  END IF;
  -- A narrow door: the wider keys stay where they were.
  IF EXISTS (SELECT 1 FROM role_capability c WHERE (c.role, c.capability) IN (('principal', 'user.invite'), ('directorofsport', 'guardian.link.manage')))
     OR EXISTS (SELECT 1 FROM role_grantable g WHERE g.granter = 'directorofsport' AND g.role = 'guardian') THEN
    RAISE EXCEPTION 'db/215: the principal or the director of sport holds more than this door';
  END IF;
END $check$;

RESET lock_timeout;
