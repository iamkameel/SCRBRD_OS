-- ══════════════════════════════════════════════════════════════════
--  237 · Re-dating a boy, slice 5: what answers for a correction afterwards
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. docs/design/REDATING.md §7 and §3.5, the last slice.
--
-- 1. THE FAMILY'S PACK. born_corrections_pack(player, school, held) gives the
--    lines tools/access-request-pack.sql carries under "Corrections to his date
--    of birth": for each date on record replaced by another, four lines, each
--    with its own code:
--      .1  the two dates
--      .2  the reason, as the office wrote it
--      .3  what the office saw
--      .4  what followed, in words
--    The information officer holds a line back by its code (redating-calls Q7:
--    "In, as written; the information officer may hold back a line naming another
--    person"): that line is then absent and the rest of the correction stays. A
--    code that is on none of his lines stops the pack, so a mistyped one never
--    lets a line out.
--    NOT IN IT: who at the office did it, whose link it was, any date a link ends,
--    and why a link was left ended.
--    `school` is the school that answers: only the corrections made there. A new
--    school's pack carries no old school's reasons.
--    The schema owner's alone: the application may not call it, and it is no
--    definer, so it reads nothing its caller could not.
--
-- 2. THE AUDIT LOG. audit_log() names three more things under "Dates of birth",
--    to the readers it already asks for there (audit.read for the boy):
--      Reopened a link after a correction
--      Left a link ended
--      Withdrew from a team sheet after a correction
--    Each says who, when and the boy's initials. No date of birth, no date a link
--    ends, nobody's link named, and never the reason. The two dates stay on the
--    correction's own row, as db/176 left them.
--
-- No table, column, capability, role or policy changes, and nothing on record is
-- rewritten. TO PASTE: after db/234, as the schema owner, as one run; it needs
-- nothing of db/235 or db/236. Safe to paste twice. Its proof is db/99 §217.

SET lock_timeout = '10s';

DO $guard$
BEGIN
  IF to_regclass('player_born_change_item') IS NULL OR to_regprocedure('born_item_superseded(uuid)') IS NULL
     OR to_regprocedure('born_reread(uuid)') IS NULL OR to_regprocedure('account_address_by(uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'db/237 needs db/188, db/206 and db/230: paste them first';
  END IF;
  IF NOT pg_has_role(current_user, (SELECT c.relowner FROM pg_class c WHERE c.oid = 'app_user'::regclass), 'MEMBER') THEN
    RAISE EXCEPTION 'db/237: run this as the schema owner (current_user is %), not as the application', current_user;
  END IF;
END $guard$;


-- ── 1 · The family's pack ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION born_corrections_pack(p_player uuid, p_school uuid, p_held text[] DEFAULT '{}')
RETURNS TABLE (on_day date, code text, line text) AS $$
#variable_conflict use_column
DECLARE v_unknown text;
BEGIN
  SELECT string_agg(h, ', ') INTO v_unknown FROM unnest(p_held) h
   WHERE NOT EXISTS (SELECT 1 FROM player_born_change c, generate_series(1, 4) n
                      WHERE c.player_id = p_player AND c.school_id = p_school
                        AND c.was IS NOT NULL AND c.became IS DISTINCT FROM c.was
                        AND h = left(c.id::text, 8) || '.' || n);
  IF v_unknown IS NOT NULL THEN
    RAISE EXCEPTION 'born_corrections_pack: no line of his has the code %: read the draft again', v_unknown;
  END IF;
  RETURN QUERY
  SELECT sa_date(c.at), k.code, l.line
    FROM player_born_change c
    CROSS JOIN LATERAL (VALUES
      (1, 'changed from ' || to_char(c.was, 'FMDD Mon YYYY') || ' to ' || coalesce(to_char(c.became, 'FMDD Mon YYYY'), 'no date')),
      (2, coalesce('the reason, as written: ' || c.reason, 'no reason was written down')),
      (3, 'what was seen: ' || CASE c.seen WHEN 'id_document' THEN 'an ID document' WHEN 'birth_certificate' THEN 'a birth certificate'
                                           WHEN 'passport' THEN 'a passport' ELSE 'nothing was ticked' END),
      (4, 'what followed: ' || coalesce((
            SELECT string_agg(f.said || CASE WHEN f.n > 1 THEN ' (' || f.n || ' times)' ELSE '' END, '; ' ORDER BY f.first, f.said)
              FROM (SELECT w.said, count(*) AS n, min(i.at) AS first
                      FROM player_born_change_item i
                      CROSS JOIN LATERAL (SELECT CASE i.what
                        WHEN 'link_moved'         THEN 'a parent''s link was given an earlier end'
                        WHEN 'link_waits_confirm' THEN 'a parent''s link stayed open until the office confirmed his date'
                        WHEN 'link_to_reopen'     THEN 'a parent''s link had ended by the old date' || s.said
                        WHEN 'link_ends_later'    THEN 'a parent''s link was to end by the old date' || s.said
                        WHEN 'sheet_withdrawn'    THEN 'he was taken off a team sheet, being too old for that side'
                        WHEN 'played_over_age'    THEN 'a match he had played was over that side''s age, and stands as scored'
                        WHEN 'own_stamp_pending'  THEN 'his own sign-in waited for a parent''s yes or the signed form'
                        WHEN 'seat_waits'         THEN 'a lift seat he took himself waited for a parent''s yes'
                        WHEN 'consent_fell'       THEN 'a yes given by the old date stopped counting'
                        WHEN 'limits_held'        THEN 'his bowling limits stayed those of the old date until the office said'
                        ELSE 'something else the office looked at' END AS said
                        FROM (SELECT CASE WHEN i.settled_how = 'reopened'   THEN ', and the office reopened it'
                                          WHEN i.settled_how = 'left_ended' THEN ', and the office left it ended'
                                          WHEN born_item_superseded(i.id)   THEN ', and a later change of his date overtook it'
                                          ELSE ', and waits for the office' END AS said) s) w
                     WHERE i.change_id = c.id
                     GROUP BY w.said) f), 'nothing else changed'))
    ) l(n, line)
    CROSS JOIN LATERAL (SELECT left(c.id::text, 8) || '.' || l.n AS code) k
   WHERE c.player_id = p_player AND c.school_id = p_school
     AND c.was IS NOT NULL AND c.became IS DISTINCT FROM c.was   -- a date on record replaced: no first date, no confirmation
     AND NOT k.code = ANY (coalesce(p_held, '{}'))
   ORDER BY c.at, c.id, l.n;
END $$ LANGUAGE plpgsql STABLE SET search_path = pg_catalog, public, pg_temp;
COMMENT ON FUNCTION born_corrections_pack(uuid, uuid, text[]) IS
  'db/237: the lines of a family''s access-request pack about corrections to his date of birth, made at one school, less those the information officer holds back. No staff name. The schema owner''s alone.';

DO $grants$
DECLARE r text; f constant text := 'born_corrections_pack(uuid,uuid,text[])';
BEGIN
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, scrbrd_app', f);
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r); END IF;
  END LOOP;
END $grants$;


-- ── 2 · The audit log ──────────────────────────────────────────────
DO $audit$
DECLARE
  f constant regprocedure := 'audit_log(uuid,text[],timestamptz,timestamptz,text,integer)'::regprocedure;
  was constant text := 'e39627653506a6549e0857cef4ad7c95';    -- db/230's
  mine constant text := '181c935027ed2a900a123c012059c52f';
  a constant text := $e$         WHERE 'dob' = ANY (v_kinds) AND bc.school_id = p_school
           AND app_can('audit.read', bc.school_id, bp.team_code, bc.player_id, NULL)
$e$;
  b constant text := $e$        UNION ALL
        -- player_born_change_item (db/237): what followed a corrected date. Who, when and
        -- which boy: no date of birth, no date a link ends, nobody's link, never the reason.
        SELECT CASE WHEN bi.what = 'sheet_withdrawn' THEN bi.at ELSE bi.settled_at END, 'dob',
               CASE WHEN bi.what = 'sheet_withdrawn'   THEN 'Withdrew from a team sheet after a correction'
                    WHEN bi.settled_how = 'reopened'   THEN 'Reopened a link after a correction'
                    ELSE 'Left a link ended' END,
               CASE WHEN bi.what = 'sheet_withdrawn' THEN bc.by_id ELSE bi.settled_by END,
               bi.player_id, NULL, NULL, NULL, NULL, NULL, bi.school_id, '{}'::jsonb,
               'dob:' || bi.id::text || ':followed'
          FROM player_born_change_item bi
          JOIN player_born_change bc ON bc.id = bi.change_id
          JOIN player bp ON bp.id = bi.player_id
         WHERE 'dob' = ANY (v_kinds) AND bi.school_id = p_school
           AND (bi.what = 'sheet_withdrawn' OR (bi.what IN ('link_to_reopen', 'link_ends_later') AND bi.settled_how IN ('reopened', 'left_ended')))
           AND app_can('audit.read', bi.school_id, bp.team_code, bi.player_id, NULL)
$e$;
  v_def text; v_src text; v_cfg text; v_acl text;
BEGIN
  SELECT p.prosrc, array_to_string(p.proconfig, ','), p.proacl::text INTO v_src, v_cfg, v_acl FROM pg_proc p WHERE p.oid = f;
  IF md5(v_src) = mine THEN RETURN; END IF;   -- a second paste
  IF md5(v_src) IS DISTINCT FROM was THEN
    RAISE EXCEPTION 'db/237: audit_log() is neither db/230''s nor this file''s (md5 %); look before replacing it', md5(v_src);
  END IF;
  v_def := pg_get_functiondef(f);
  IF (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 THEN
    RAISE EXCEPTION 'db/237: audit_log() does not hold its anchor once';
  END IF;
  EXECUTE replace(v_def, a, a || b);
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = f AND md5(p.prosrc) = mine AND p.prosecdef
                    AND array_to_string(p.proconfig, ',') IS NOT DISTINCT FROM v_cfg AND p.proacl::text IS NOT DISTINCT FROM v_acl) THEN
    RAISE EXCEPTION 'db/237: audit_log() is not this file''s after the paste (md5 %), or lost its settings, rights or definer',
      md5((SELECT prosrc FROM pg_proc WHERE oid = f));
  END IF;
END $audit$;

RESET lock_timeout;
