-- ============================================================
-- MD WhatsApp Assistant — Schema v3
-- Safe to re-run — uses IF NOT EXISTS / ADD COLUMN IF NOT EXISTS
-- ============================================================

create extension if not exists "pgcrypto";

-- ─── contacts ────────────────────────────────────────────────
create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  number text unique not null,
  name text,
  resolved_name text,
  bio text,
  designation text,
  company text,
  region text,                          -- NEW: for VVIP search by region
  tag text check (tag in ('VVIP','Important','Normal')) default 'Normal',
  category text check (category in ('personal','official')),
  notes text,
  preferred_form text,                  -- NEW: how MD addresses them e.g. "Dear Ahmed"
  cadence_days int default 7,           -- NEW: expected reply cadence
  last_contact_at timestamptz,          -- NEW: last time MD replied
  first_contacted_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Add new columns to existing table safely
alter table contacts add column if not exists region text;
alter table contacts add column if not exists preferred_form text;
alter table contacts add column if not exists cadence_days int default 7;
alter table contacts add column if not exists last_contact_at timestamptz;

create index if not exists idx_contacts_category on contacts(category);
create index if not exists idx_contacts_tag on contacts(tag);
create index if not exists idx_contacts_region on contacts(region);

-- ─── conversations ────────────────────────────────────────────
create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid references contacts(id) on delete cascade,
  status text check (status in ('pending','sent','done')) default 'pending',
  last_message_at timestamptz,
  last_message_preview text,
  overdue boolean default false,
  unread_count int default 0
);

alter table conversations add column if not exists last_message_preview text;

create index if not exists idx_conversations_contact on conversations(contact_id);
create index if not exists idx_conversations_status on conversations(status);
create index if not exists idx_conversations_last_msg on conversations(last_message_at desc);

-- ─── messages ────────────────────────────────────────────────
create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references conversations(id) on delete cascade,
  contact_id uuid references contacts(id),
  direction text check (direction in ('incoming','outgoing')),
  body text,
  whatsapp_msg_id text,
  timestamp timestamptz default now(),
  read boolean default false
);

create index if not exists idx_messages_conv on messages(conversation_id);
create index if not exists idx_messages_contact on messages(contact_id);
create index if not exists idx_messages_ts on messages(timestamp desc);

-- Add columns added in later versions
alter table messages add column if not exists original_language text default 'English';
alter table messages add column if not exists whatsapp_msg_id text;

-- ─── ai_replies ───────────────────────────────────────────────
create table if not exists ai_replies (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references conversations(id) on delete cascade,
  message_id uuid references messages(id) on delete cascade,
  suggested_reply text,
  approved_reply text,
  draft_reply text,                     -- NEW: saved draft (not sent yet)
  status text check (status in ('pending','approved','sent','dismissed','drafted')) default 'pending',
  created_at timestamptz default now()
);

alter table ai_replies add column if not exists draft_reply text;
alter table ai_replies add column if not exists status text
  check (status in ('pending','approved','sent','dismissed','drafted')) default 'pending';

create index if not exists idx_ai_replies_status on ai_replies(status);
create index if not exists idx_ai_replies_conv on ai_replies(conversation_id);

-- ─── Auto-touch updated_at ────────────────────────────────────
create or replace function touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists trg_contacts_touch on contacts;
create trigger trg_contacts_touch before update on contacts
for each row execute function touch_updated_at();

-- ─── 90-day message cleanup function ─────────────────────────
-- Call this manually or via a cron job
create or replace function cleanup_old_messages()
returns int language plpgsql as $$
declare deleted int;
begin
  delete from messages where timestamp < now() - interval '90 days';
  get diagnostics deleted = row_count;
  return deleted;
end $$;

-- ─── Row Level Security ───────────────────────────────────────
alter table contacts enable row level security;
alter table conversations enable row level security;
alter table messages enable row level security;
alter table ai_replies enable row level security;

-- Drop all old policies
drop policy if exists "read_non_personal_contacts" on contacts;
drop policy if exists "read_non_personal_convs" on conversations;
drop policy if exists "read_non_personal_msgs" on messages;
drop policy if exists "read_non_personal_ai" on ai_replies;
drop policy if exists "read_all_contacts" on contacts;
drop policy if exists "read_all_convs" on conversations;

-- All contacts visible so EA can categorize them
create policy "read_all_contacts" on contacts
  for select to anon, authenticated using (true);

create policy "read_all_convs" on conversations
  for select to anon, authenticated using (true);

-- Messages: hide personal contact messages
create policy "read_non_personal_msgs" on messages
  for select to anon, authenticated
  using (exists (
    select 1 from contacts c
    where c.id = messages.contact_id
      and c.category is distinct from 'personal'
  ));

create policy "read_non_personal_ai" on ai_replies
  for select to anon, authenticated
  using (exists (
    select 1 from conversations cv
    join contacts c on c.id = cv.contact_id
    where cv.id = ai_replies.conversation_id
      and c.category is distinct from 'personal'
  ));

-- ============================================================
-- After running this SQL:
-- Database → Publications → supabase_realtime → enable for:
--   contacts, conversations, messages, ai_replies
-- ============================================================
