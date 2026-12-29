-- ══════════════════════════════════════════════════════════════════
--  249 · The switch for a pupil's own request
-- ══════════════════════════════════════════════════════════════════
--
-- HAND-WRITTEN. A pupil under 18 may tell his school who he is and ask for his
-- own sign-in (db/168, pupil_claim_send()). This is the switch for that: one
-- row in feature_flag, a feature, ON by default, so nothing changes when it is
-- pasted. Off, a parent starts it instead: the API refuses his request before
-- pupil_claim_send() is called, so nothing he typed is written, and his screen
-- shows a code for his parent to scan.
--
-- WHO TURNS IT. As every feature (db/178): the platform, for everybody or for
-- one school, with a reason; and a school may hide it for itself. A school can
-- only turn it off, never on against the platform.
--
-- A SCHOOL ADDED ON A SCREEN (db/241) starts with it off, as it does with every
-- switch school_starts_with() does not name, until the platform grants it.
--
-- WHAT IS ALREADY WITH AN OFFICE STAYS. Turning it off reads, changes and
-- removes no request that was sent before.
--
-- TO PASTE: after db/241, as the schema owner, as one transaction, BEFORE the
-- API that lists it: a key that is not there reads as off. Safe to paste twice:
-- what the switch was turned to since is kept. Its proof is db/99 §228.

SET lock_timeout = '10s';

INSERT INTO feature_flag (key, kind, label, enabled, reason) VALUES
  ('pupil_files_himself', 'feature', 'Pupils ask for their own sign-in', true,
   'On: a pupil under 18 may tell his school who he is. Off, a parent starts it instead.')
ON CONFLICT (key) DO NOTHING;

DO $check$
BEGIN
  IF (SELECT f.kind FROM feature_flag f WHERE f.key = 'pupil_files_himself') IS DISTINCT FROM 'feature' THEN
    RAISE EXCEPTION 'db/249: the switch is missing, or is not a feature';
  END IF;
END $check$;

RESET lock_timeout;
