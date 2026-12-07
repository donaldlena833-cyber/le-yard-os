create table private.church_welcome_coffee (
  account_id text primary key check (account_id ~ '^[A-Za-z0-9_:-]{1,192}$'),
  customer_id text not null unique check (customer_id ~ '^[A-Za-z0-9_:-]{1,192}$'),
  enrolled_at timestamptz not null,
  reservation_id uuid,
  reserved_by uuid,
  redeemed_at timestamptz,
  check ((reservation_id is null) = (reserved_by is null)),
  check (redeemed_at is null or reservation_id is not null)
);

alter table private.church_welcome_coffee enable row level security;
alter table private.church_welcome_coffee force row level security;
revoke all on private.church_welcome_coffee from public, anon, authenticated, service_role;
grant select, insert, update on private.church_welcome_coffee to service_role;
create policy church_welcome_coffee_server on private.church_welcome_coffee
  to service_role using (true) with check (true);

create function public.service_issue_church_welcome_coffee(
  p_account_id text, p_customer_id text, p_enrolled_at timestamptz
) returns void language sql security invoker set search_path = '' as $$
  insert into private.church_welcome_coffee (account_id, customer_id, enrolled_at)
  values (p_account_id, p_customer_id, p_enrolled_at)
  on conflict do nothing;
$$;
revoke all on function public.service_issue_church_welcome_coffee(text,text,timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.service_issue_church_welcome_coffee(text,text,timestamptz)
  to service_role;

create function public.service_manage_church_welcome_coffee(
  p_actor_id uuid, p_location_id uuid, p_account_id text, p_action text,
  p_reservation_id uuid default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  offer private.church_welcome_coffee%rowtype;
  offer_status text;
begin
  if not exists (
    select 1 from public.organizations organization
    join public.locations location on location.organization_id = organization.id
    join public.organization_memberships membership on membership.organization_id = organization.id
    where organization.slug = 'le-yard-church-street' and organization.status = 'active'
      and location.id = p_location_id and location.code = 'CHURCH' and location.is_active
      and membership.user_id = p_actor_id and membership.status = 'active'
      and membership.role in ('owner','admin')
    for share of organization, location, membership
  ) then
    raise exception 'Church Street owner or admin access required' using errcode = '42501';
  end if;

  select * into offer from private.church_welcome_coffee
  where account_id = p_account_id for update;
  if not found then return jsonb_build_object('status', 'unissued'); end if;

  if p_action = 'reserve' and offer.reservation_id is null and p_reservation_id is not null then
    update private.church_welcome_coffee
    set reservation_id = p_reservation_id, reserved_by = p_actor_id
    where account_id = p_account_id returning * into offer;
  elsif offer.redeemed_at is null and offer.reserved_by = p_actor_id
    and offer.reservation_id = p_reservation_id then
    if p_action = 'complete' then
      update private.church_welcome_coffee set redeemed_at = clock_timestamp()
      where account_id = p_account_id returning * into offer;
    elsif p_action = 'release' then
      update private.church_welcome_coffee set reservation_id = null, reserved_by = null
      where account_id = p_account_id returning * into offer;
    end if;
  end if;

  offer_status := case
    when offer.redeemed_at is not null then 'redeemed'
    when offer.reservation_id is null then 'available'
    else 'reserved'
  end;
  return jsonb_build_object('status', offer_status, 'reservationId', case
    when offer_status = 'reserved' and offer.reserved_by = p_actor_id
      and (p_action = 'read' or offer.reservation_id = p_reservation_id) then offer.reservation_id
    else null end);
end;
$$;
revoke all on function public.service_manage_church_welcome_coffee(uuid,uuid,text,text,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.service_manage_church_welcome_coffee(uuid,uuid,text,text,uuid)
  to service_role;

update private.runtime_schema_contract_expected expected
set migration_head = '20261207033306', table_fingerprint = snapshot.value->>'tableFingerprint',
function_fingerprint = snapshot.value->>'functionFingerprint', access_fingerprint = snapshot.value->>'accessFingerprint',
captured_at = clock_timestamp()
from (select private.compute_runtime_schema_fingerprints() value) snapshot
where expected.contract_version = 'runtime-schema-v2';
