create table public.guild_swex_accounts (
  wizard_id bigint primary key check (wizard_id between 1 and 9007199254740991),
  owner_id uuid not null references auth.users(id) on delete restrict,
  label text not null check (char_length(trim(label)) between 1 and 64),
  active boolean not null default true,
  last_capture_at timestamptz,
  upload_lease uuid,
  lease_expires_at timestamptz,
  check ((upload_lease is null) = (lease_expires_at is null))
);

create index guild_swex_accounts_active_owner_idx
  on public.guild_swex_accounts (owner_id) where active;

alter table public.guild_swex_accounts enable row level security;
revoke all on table public.guild_swex_accounts from public, anon, authenticated;
grant select, insert, update, delete on table public.guild_swex_accounts to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('guild-swex-inventory', 'guild-swex-inventory', false, 2097152, array['application/gzip']);

-- Only the inventory function may serve this bucket to members, even if a broader Storage policy is added later.
create policy "Guild SWEX inventory requires the inventory function"
on storage.objects as restrictive for all to anon, authenticated
using (bucket_id <> 'guild-swex-inventory')
with check (bucket_id <> 'guild-swex-inventory');

-- Storage owns the current file and its hash together. Metadata cannot point at a newer, incomplete upload.
create function public.guild_swex_inventory_status(p_owner uuid)
returns table (
  wizard_id bigint, label text, wizard_name text, content_hash text, uploaded_at timestamptz,
  captured_at timestamptz, last_capture_at timestamptz
)
language sql stable
set search_path = ''
as $$
  select account.wizard_id, account.label,
    object.user_metadata ->> 'wizardName', object.user_metadata ->> 'hash', object.updated_at,
    (object.user_metadata ->> 'capturedAt')::timestamptz, account.last_capture_at
  from public.guild_swex_accounts as account
  left join storage.objects as object
    on object.bucket_id = 'guild-swex-inventory' and object.name = account.wizard_id::text || '.json.gz'
  where account.owner_id = p_owner and account.active
  order by account.wizard_id;
$$;

-- Four minutes exceeds the Edge worker's maximum lifetime on the Free plan.
create function public.guild_swex_acquire_upload(p_owner uuid, p_wizard bigint, p_lease uuid)
returns boolean
language sql
set search_path = ''
as $$
  with acquired as (
    update public.guild_swex_accounts
    set upload_lease = p_lease, lease_expires_at = now() + interval '4 minutes'
    where owner_id = p_owner and wizard_id = p_wizard and active
      and (upload_lease is null or lease_expires_at <= now())
    returning wizard_id
  )
  select exists (select 1 from acquired);
$$;

create function public.guild_swex_release_upload(p_owner uuid, p_wizard bigint, p_lease uuid, p_captured timestamptz)
returns void
language sql
set search_path = ''
as $$
  update public.guild_swex_accounts
  set upload_lease = null, lease_expires_at = null, last_capture_at = greatest(last_capture_at, p_captured)
  where owner_id = p_owner and wizard_id = p_wizard and upload_lease = p_lease;
$$;

revoke all on function public.guild_swex_inventory_status(uuid) from public, anon, authenticated;
revoke all on function public.guild_swex_acquire_upload(uuid, bigint, uuid) from public, anon, authenticated;
revoke all on function public.guild_swex_release_upload(uuid, bigint, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.guild_swex_inventory_status(uuid) to service_role;
grant execute on function public.guild_swex_acquire_upload(uuid, bigint, uuid) to service_role;
grant execute on function public.guild_swex_release_upload(uuid, bigint, uuid, timestamptz) to service_role;
