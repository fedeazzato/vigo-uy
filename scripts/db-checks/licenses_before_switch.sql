-- BEFORE the switch to licenses (specs/licenses.md, «Going live», step 0): how many cars and accounts fall in each case of the conversion.
--
-- How to run it: Supabase dashboard > SQL Editor, paste the whole file, Run. It works on the database as it is TODAY, before migration 0145, and
-- also after 0145 to 0149 while licenses are switched off.
--   * One single SELECT: it changes nothing, creates nothing and takes no lock that stops anybody.
--   * Only counts: no e-mail, name, code, car or date is in the result.
-- What each case ends as is checked by scripts/db-checks/licenses_rehearsal.mjs, which compares this file's counts with a real switch on invented data.
--
-- «look» = yes and a count over 0: read «after the switch» before going on. Counts are of now; the switch counts again by itself.
with
account as (select a.user_id, a.max_cars, a.revoked_at is not null as suspended from public.installer_activation_accounts a),
-- the cars that count today: activated, and not released or released less than 30 days ago (0111)
counting as (
  select c.user_id, c.car_hash, c.released_at, c.last_issued_at, s.vehicle_id, coalesce(s.own, false) as own
    from public.installer_activation_cars c
    left join lateral (
      select d.vehicle_id,
             (exists (select 1 from public.vehicles v where v.id = d.vehicle_id and v.created_by = c.user_id)
              or exists (select 1 from public.vehicle_members m where m.vehicle_id = d.vehicle_id and m.user_id = c.user_id)) as own
        from public.car_devices d
       where d.revoked_at is null and d.act_car_hash = c.car_hash
       order by own desc, d.act_seen_at desc nulls last, d.id limit 1) s on true
   where c.released_at is null or c.released_at > now() - interval '30 days'
),
-- one account for each activated car: the family with the live screen first, then the latest code
ranked as (select c.*, row_number() over (partition by c.car_hash order by c.own desc, c.last_issued_at desc, c.user_id) as n from counting c where c.released_at is null),
placed as (
  select r.*, a.suspended, exists (select 1 from public.vehicle_members m where m.vehicle_id = r.vehicle_id and m.user_id = r.user_id) as holder_in_family
    from ranked r join account a on a.user_id = r.user_id where r.n = 1
),
per_account as (
  select a.*, greatest(a.max_cars, k.counting) as licenses, k.counting,
         greatest(a.max_cars, k.counting) - k.released - (select count(*) from placed p where p.user_id = a.user_id) as free
    from account a cross join lateral (
      select count(*) as counting, count(*) filter (where c.released_at is not null) as released from counting c where c.user_id = a.user_id) k
),
-- the screens that are linked today, and the cars they say they are in
screen as (
  select d.id, d.vehicle_id, d.act_car_hash, d.act_seen_at, d.created_by,
         exists (select 1 from public.vehicle_members m where m.vehicle_id = d.vehicle_id) as has_people
    from public.car_devices d where d.revoked_at is null
),
linked as (
  select distinct on (d.act_car_hash) d.act_car_hash as car_hash, coalesce(
           (select m.user_id from public.vehicle_members m where m.vehicle_id = d.vehicle_id and m.user_id = d.created_by),
           (select m.user_id from public.vehicle_members m join public.vehicles v on v.id = m.vehicle_id and v.created_by = m.user_id where m.vehicle_id = d.vehicle_id),
           (select m.user_id from public.vehicle_members m where m.vehicle_id = d.vehicle_id order by m.joined_at, m.user_id limit 1)) as user_id
    from screen d where d.act_car_hash is not null and d.has_people
   order by d.act_car_hash, d.act_seen_at desc nulls last, d.id
),
without as (
  select l.car_hash, l.user_id, a.user_id is not null as listed, coalesce(a.suspended, false) as suspended, coalesce(a.free, 0) as free,
         (select case when bool_or(c.released_at > now() - interval '30 days') then 'released' else 'freed' end
            from public.installer_activation_cars c where c.car_hash = l.car_hash) as history,
         exists (select 1 from public.installer_activation_cars c where c.car_hash = l.car_hash) as activated
    from linked l left join per_account a on a.user_id = l.user_id
   where not exists (select 1 from placed p where p.car_hash = l.car_hash)
),
report (n, look, what, how_many, after_the_switch) as (
  -- the accounts
  select 10, false, 'Accounts on the allow list', (select count(*) from account), 'Each one gets its licenses'
  union all select 11, false, 'Licenses that the switch makes', (select coalesce(sum(licenses), 0) from per_account), 'The number that license_codes_start() returns'
  union all select 12, true,  'Accounts that are suspended', (select count(*) from account where suspended), 'All their licenses are suspended'
  union all select 13, true,  'Accounts with more cars than their maximum', (select count(*) from per_account where counting > max_cars), 'As many licenses as cars'
  union all select 14, false, 'Accounts without any car', (select count(*) from per_account where counting = 0), 'Only free licenses'
  -- the cars that were activated
  union all select 20, false, 'Activated cars, linked by the family of the account', (select count(*) from placed where vehicle_id is not null and holder_in_family and not suspended), 'In use, with that family'
  union all select 21, true,  'Activated cars, linked by a family the account is not in', (select count(*) from placed where vehicle_id is not null and not holder_in_family and not suspended), 'In use, but the license belongs to the account that asked for the code: listed to review'
  union all select 22, true,  'Activated cars of a suspended account, linked', (select count(*) from placed where vehicle_id is not null and suspended), 'In use and suspended: not renewed until a moderator restores the account'
  union all select 23, true,  'Activated cars that no linked screen reports', (select count(*) from placed where vehicle_id is null), 'In use for 30 days from the switch; linking the car keeps it, and otherwise it is free'
  union all select 24, false, 'Cars released less than 30 days ago', (select count(*) from counting where released_at is not null), 'The license returns to its account on the day it was promised'
  union all select 25, true,  'Cars that count in more than one account', (select count(*) from (select car_hash from ranked group by car_hash having count(*) > 1) x), 'One license for the car; the other accounts keep a free one'
  -- the cars that are linked
  union all select 30, false, 'Linked cars (of screens that said which car they are in)', (select count(*) from linked), '«N autos conectados»'
  union all select 31, false, '... with a license', (select count(*) from linked l where exists (select 1 from placed p where p.car_hash = l.car_hash)), '«N con licencia»'
  union all select 32, true,  '... WITHOUT A LICENSE, all of them', (select count(*) from without), '«Autos conectados sin licencia»: the sum of 33 to 38'
  union all select 33, true,  '...... never activated; its account will have a free license', (select count(*) from without where not activated and free > 0 and not suspended), '«Darle una licencia» uses the free one'
  union all select 34, true,  '...... never activated; its account is on the list without a free one', (select count(*) from without where not activated and listed and free <= 0 and not suspended), '«Darle una licencia» gives one more'
  union all select 35, true,  '...... never activated; its account is not on the list', (select count(*) from without where not activated and not listed), 'Add the account in «Cuentas»: it gets a license for that car'
  union all select 36, true,  '...... released less than 30 days ago and linked now', (select count(*) from without where activated and history = 'released' and not suspended), 'The license is leaving to the account that released it: the car needs one'
  union all select 37, true,  '...... released more than 30 days ago and linked now', (select count(*) from without where activated and history = 'freed' and not suspended), 'The car needs a license'
  union all select 38, true,  '...... its account is suspended', (select count(*) from without where suspended), 'Nothing until a moderator restores the account'
  -- the screens and the families
  union all select 40, true,  'Linked screens that have not said which car they are in', (select count(*) from screen where act_car_hash is null and has_people), 'Not in 30 to 38: look again when they have been online'
  union all select 41, false, 'Cars with more than one linked screen', (select count(*) from (select act_car_hash from screen where act_car_hash is not null group by act_car_hash having count(*) > 1) x), 'One license for the car'
  union all select 42, true,  'Cars that two or more families have linked', (select count(*) from (select act_car_hash from screen where act_car_hash is not null group by act_car_hash having count(distinct vehicle_id) > 1) x), 'One license, with the family of its account first; the other family has none: look in «Licencias para revisar»'
  union all select 43, true,  'Families with a linked screen and no administrator', (select count(distinct s.vehicle_id) from screen s join public.vehicles v on v.id = s.vehicle_id where s.has_people and v.created_by is null), 'The license belongs to the account that asked for the code'
  union all select 44, true,  'Linked screens of a family that nobody is in', (select count(*) from screen where not has_people), 'Expected 0'
)
select n as "case", what, how_many, case when look and how_many > 0 then 'yes' else '' end as look, after_the_switch as "after the switch"
  from report order by n;
