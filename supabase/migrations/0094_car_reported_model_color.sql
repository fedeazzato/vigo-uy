-- The car reports its model and its paint color in the heartbeat (specs/car-model-color.md, #82).
--
-- Four optional facts per connected screen, stored on car_devices (one set per screen, not per vehicle):
--   reported_model        'E2' | 'E2+'   the site's model, sent only when the car knows it
--   reported_trim         0..15          the trim number the car reports, kept so a trim the site does not know yet can be
--                                        named later with no car update
--   reported_color        one of the six names the site offers (Blanco, Verde, Gris, Beige, Negro, Naranja)
--   reported_color_index  0..99          the paint index the car reports, kept for the same reason
--   reported_at           when the screen last sent any of them (server clock)
-- Nothing identifies the owner or the car: a trim and a paint color. Members of the vehicle read them like the other
-- non-secret columns of the table; nobody else can (the existing row policy of 0045).
--
-- car_heartbeat takes a fourth argument, p_profile jsonb, and is LENIENT about it: a value that is not valid (wrong type,
-- unknown name, out of range) becomes null for that field and the heartbeat still succeeds. A refused heartbeat leaves the
-- link's «last sync» unchanged, so these facts must never decide whether the link works. Fields travel in pairs that go
-- together: when a call carries a trim, the model it carries (or none) replaces the stored one; when it carries a color index,
-- the color name it carries (or none) replaces the stored one. A call that carries neither keeps what is stored.
--
-- Safe order: the site reads the columns with a fallback when they are missing, and the Edge Function ignores unknown keys
-- today, so any order of «apply this, deploy car-device, deploy the site» works.
--
-- Apply with `npx supabase db push`, deploy `car-device`, then `npm run gen:types`.

-- 1. Columns ---------------------------------------------------------------------------------------------------------------

alter table public.car_devices
  add column if not exists reported_model text check (reported_model in ('E2', 'E2+')),
  add column if not exists reported_trim smallint check (reported_trim between 0 and 15),
  add column if not exists reported_color text check (reported_color in ('Blanco', 'Verde', 'Gris', 'Beige', 'Negro', 'Naranja')),
  add column if not exists reported_color_index smallint check (reported_color_index between 0 and 99),
  add column if not exists reported_at timestamptz;

comment on column public.car_devices.reported_at is
  'When this screen last reported its model or color (server clock); null = never (specs/car-model-color.md).';

-- Members read them like the other non-secret columns; the public key and the counters stay out of the grant list.
grant select (reported_model, reported_trim, reported_color, reported_color_index, reported_at)
  on public.car_devices to authenticated;

-- 2. car_heartbeat with the optional profile --------------------------------------------------------------------------------

-- As in 0045 (section 8): the guard, then the app version, and the same reply. One function, not an overload: two overloads
-- with defaults would make a named-argument call ambiguous, so the three-argument one is dropped. The deployed Edge Function
-- calls with three named arguments and resolves to this one (p_profile defaults to null).
drop function public.car_heartbeat(uuid, bigint, text);

create function public.car_heartbeat(
  p_device_id uuid,
  p_ts bigint,
  p_app_version text default null,
  p_profile jsonb default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  g record;
  v_name text;
  v_obj boolean := p_profile is not null and jsonb_typeof(p_profile) = 'object';
  v_model text;
  v_trim smallint;
  v_color text;
  v_color_index smallint;
begin
  select * into g from public.car_device_accept(p_device_id, p_ts);
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;

  -- Lenient: anything that is not exactly valid is null. The regexes keep the casts from ever raising.
  if v_obj then
    if jsonb_typeof(p_profile -> 'model') = 'string' and (p_profile ->> 'model') in ('E2', 'E2+') then
      v_model := p_profile ->> 'model';
    end if;
    if jsonb_typeof(p_profile -> 'trim') = 'number' and (p_profile ->> 'trim') ~ '^[0-9]{1,2}$'
       and (p_profile ->> 'trim')::integer <= 15 then
      v_trim := (p_profile ->> 'trim')::smallint;
    end if;
    if jsonb_typeof(p_profile -> 'color') = 'string'
       and (p_profile ->> 'color') in ('Blanco', 'Verde', 'Gris', 'Beige', 'Negro', 'Naranja') then
      v_color := p_profile ->> 'color';
    end if;
    if jsonb_typeof(p_profile -> 'color_index') = 'number' and (p_profile ->> 'color_index') ~ '^[0-9]{1,2}$' then
      v_color_index := (p_profile ->> 'color_index')::smallint;
    end if;
  end if;

  update public.car_devices d
  set app_version = coalesce(nullif(public.car_clean_text(p_app_version, 20), ''), d.app_version),
      -- A trim that has no site model (the model is null in the same call) clears the stored model; a call without a trim
      -- keeps it. The same for the color name and its index.
      reported_model = case when v_trim is not null then v_model else coalesce(v_model, d.reported_model) end,
      reported_trim = coalesce(v_trim, d.reported_trim),
      reported_color = case when v_color_index is not null then v_color else coalesce(v_color, d.reported_color) end,
      reported_color_index = coalesce(v_color_index, d.reported_color_index),
      reported_at = case
        when v_model is not null or v_trim is not null or v_color is not null or v_color_index is not null then now()
        else d.reported_at
      end
  where d.id = p_device_id
  returning d.name into v_name;

  return jsonb_build_object(
    'device_id', p_device_id,
    'device_name', v_name,
    'members', public.car_vehicle_member_names(g.accepted_vehicle)
  );
end;
$$;

-- As in 0045 (section 9): the Edge Function (service role) only.
revoke execute on function public.car_heartbeat(uuid, bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.car_heartbeat(uuid, bigint, text, jsonb) to service_role;
