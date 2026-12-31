-- Rows about ONE child that no office screen shows, for a family's access request
-- (docs/pilot/ACCESS_REQUEST_RUNBOOK.md section 6). Read only. Run by SCRBRD at the school's written ask;
-- the school notes the read in the request's entry.
-- Put in the child's id, the asker's account id ('' if he or she has no account), and the id of the
-- school that was asked. Needs db/261 on the database it is run on.
-- `held`: the lines about his date of birth the information officer holds back, by the code each carries in
-- the draft: '{a1b2c3d4.2}', or '{a1b2c3d4.2,a1b2c3d4.4}'. Such a line is left out; a code that is none of
-- his stops the run.
-- It leaves out, on purpose: safeguarding, coaching notes, targets, skill scores, conduct, nets load
-- (shown only where shared), notices sent to anybody but the asker, and every recorded reason but one: the
-- reason his date of birth was corrected is in, as written (Kameel), and never who corrected it.
-- For an asker with no live, verified link: leave out 'contact', and any line dated from today on.
-- The free text it does return (an availability note, a notice, that reason) can name others: read each line.
with ask as (select '<his id>'::uuid boy, '<asker''s account id, or empty>' asker, '<the school''s id>'::uuid school, '{}'::text[] held)
select x.* from ask, lateral (
  select 'notice' part, n.published_at::date "on", n.title || coalesce(': ' || n.body, '') line from notification n
    where n.subject_person_id = boy and n.required_capability not like 'safeguarding%'
      and (n.recipient_id::text = asker or (asker <> '' and n.recipient_id is null and n.kind = 'injury'))
  union all select 'lift', m.starts_at::date, concat_ws(', ', s.leg, s.state, 'driver ' || u.name) from lift_seat s
    join lift_offer o on o.id = s.offer_id join match m on m.id = o.match_id join app_user u on u.id = o.driver_id where s.player_id = boy
  union all select 'availability', m.starts_at::date, concat_ws(', ', a.status, 'by ' || case when a.declared_by::text = asker then 'you'
      when a.declared_by in (select id from app_user where player_id = boy) then 'the pupil' when a.declared_by in (select r.person_id
      from role_assignment r join assignment_subject g on g.assignment_id = r.id where r.role = 'guardian' and g.player_id = boy)
      then case when asker = '' then 'a guardian' else 'the other guardian' end else 'the school' end, a.note)
    from (select match_id, player_id, status, note, declared_by from match_availability
          union all select match_id, player_id, status, note, declared_by from match_availability_history) a
    join match m on m.id = a.match_id where a.player_id = boy
  union all select 'team sheet', m.starts_at::date, concat_ws(', ', 'v ' || m.opponent, 'batting ' || q.batting_no, case when q.captain then 'captain' end, case when q.withdrawn then 'withdrawn' end)
    from match_squad q join match m on m.id = q.match_id where q.player_id = boy
  union all select 'contact', null::date, concat_ws(', ', p.address, p.houseatschool, p.email, p.phone) from player p where p.id = boy
  union all select 'boarding', b.valid_from, concat_ws(', ', h.name, b.kind || ' boarder', 'until ' || b.valid_until, case b.withdrawn_why when 'put_right' then 'taken off: put right'
      when 'never_there' then 'taken off: written down by mistake' when 'left_school' then 'taken off: he left first' end)
    from boarder b join boarding_house h on h.id = b.house_id where b.player_id = boy
  union all select 'training', z.starts_at::date, z.title || ', ' || a.status from training_attendance a join training_session z on z.id = a.session_id where a.player_id = boy
  union all select 'nominated', n.created_at::date, n.kind from recognition_nomination n where n.nominee_player_id = boy
  union all select 'side', t.joined_on, t.team_code || coalesce(' until ' || t.left_on, '') from team_membership t where t.player_id = boy
  union all select 'health monitoring', h.given_on, 'yes' || coalesce(', ended ' || h.ended_on, '') from health_monitoring_consent h where h.player_id = boy
  union all select 'own sign-in', p.given_at::date, p.answer from pupil_signin_consent p where p.player_id = boy
  union all select 'bowling limit passed', b.bowled_on, concat_ws(' ', b.kind, b.overs, 'of', b.allowed) from bowling_breach b where b.bowler_id = boy and b.retracted_at is null
  union all select 'kit', e.issued_on, k.label || coalesce(', returned ' || e.returned_on, '') from equipment_issue e join equipment k on k.id = e.equipment_id where e.player_id = boy
  -- db/254: when he was put down as first-aider, and the certificate the school saw. The adult beside him is a member of staff: by role.
  union all select 'first-aider', l.for_day, concat_ws(', ', 'v ' || m.opponent, case when l.day_id is not null then 'every match that day' end, 'a member of staff beside him',
      case l.taken_off_how when 'family' then 'taken off: the family said no' when 'left' then 'he could not do it' when 'moved' then 'the match moved' when 'school' then 'taken off by the school' when 'safeguarding' then 'taken off by the school' end)
    from match_first_aider l join match m on m.id = l.match_id where l.person_id in (select id from app_user where player_id = boy)
  union all select 'first-aid certificate', c.issued_on, concat_ws(', ', c.reference, 'runs out ' || c.expires_on, 'seen by the school ' || c.seen_at::date) from pupil_first_aid_certificate c where c.player_id = boy
  -- db/261: how he bats and bowls, who said so (never a name) and when.
  union all select 'how he bats and bowls', c.at::date, concat_ws(', ', case c.what when 'bat' then 'bats' when 'arm' then 'bowling arm' else 'bowls' end, coalesce(c.became, 'not known'),
      'said by ' || case c.by_kind when 'self' then 'the pupil' when 'family' then case when c.by_id::text = asker then 'you' else 'a guardian' end else 'the school' end) from player_hand_change c where c.player_id = boy
  union all select 'Corrections to his date of birth', c.on_day, c.code || ' ' || c.line from born_corrections_pack(boy, school, held) c
  union all select 'name or ID corrected', c.at::date, 'ID number, ' || c.how from player_id_number_change c where c.player_id = boy
  -- db/232: never the number, which nobody reads: its kind, its country, its first six, who gave it, and each use.
  union all select 'ID number', n.given_at::date, concat_ws(', ', case n.kind when 'sa_id' then 'South African ID' when 'none' then 'no number given' else n.kind end,
      n.country, n.shown || '•••••••', 'given by ' || n.given_by_kind, 'document seen ' || n.seen_at::date) from player_identity_number n where n.player_id = boy
  union all select 'ID number used', u.at::date, concat_ws(', ', replace(u.why, '_', ' '), u.result) from identity_number_use u where u.player_id = boy
  union all select 'name or ID corrected', c.changed_at::date, 'account name' from account_name_change c where c.player_id = boy
  union all select 'left the school', d.left_on, d.kind from player_departure d where d.player_id = boy
) x order by 1, 2, 3;
