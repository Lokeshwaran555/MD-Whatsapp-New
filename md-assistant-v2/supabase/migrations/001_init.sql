-- ============================================================
-- MD WhatsApp Assistant — Schema v2
-- Run this in your Supabase SQL editor.
-- Safe to re-run — uses IF NOT EXISTS everywhere.
-- ============================================================

create extension if not exists "pgcrypto";

create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  number text unique not null,
  name text,
  resolved_name text,
  bio text,
  designation text,
  company text,
  tag text check (tag in ('VVIP','Important','Normal')) default 'Normal',
  category text check (category in ('personal','official')),
  notes text,
  first_contacted_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists idx_contacts_category on contacts(category);
create index if not exists idx_contacts_tag on contacts(tag);

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid references contacts(id) on delete cascade,
  status text check (status in ('pending','sent','done')) default 'pending',
  last_message_at timestamptz,
  last_message_preview text,        -- NEW: last message text for list display
  overdue boolean default false,
  unread_count int default 0
);

-- Add last_message_preview to existing tables if already created
alter table conversations add column if not exists last_message_preview text;

create index if not exists idx_conversations_contact on conversations(contact_id);
create index if not exists idx_conversations_status on conversations(status);
create index if not exists idx_conversations_last_msg on conversations(last_message_at desc);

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

create table if not exists ai_replies (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references conversations(id) on delete cascade,
  message_id uuid references messages(id) on delete cascade,
  suggested_reply text,
  approved_reply text,
  status text check (status in ('pending','approved','sent','dismissed')) default 'pending',
  created_at timestamptz default now()
);

create index if not exists idx_ai_replies_status on ai_replies(status);
create index if not exists idx_ai_replies_conv on ai_replies(conversation_id);

-- Auto-touch updated_at on contacts
create or replace function touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists trg_contacts_touch on contacts;
create trigger trg_contacts_touch before update on contacts
for each row execute function touch_updated_at();

-- ─── Row Level Security ───────────────────────────────────────────────────────
alter table contacts enable row level security;
alter table conversations enable row level security;
alter table messages enable row level security;
alter table ai_replies enable row level security;

-- Drop existing policies before recreating (safe for re-runs)
drop policy if exists "read_non_personal_contacts" on contacts;
drop policy if exists "read_non_personal_convs" on conversations;
drop policy if exists "read_non_personal_msgs" on messages;
drop policy if exists "read_non_personal_ai" on ai_replies;
drop policy if exists "read_all_contacts" on contacts;
drop policy if exists "read_all_convs" on conversations;

-- Dashboard reads ALL contacts (including uncategorized) so user can categorize them.
-- Personal contacts are hidden at the APP level (frontend filters them).
-- The service_role key (backend) bypasses RLS entirely for writes.
create policy "read_all_contacts" on contacts
  for select to anon, authenticated
  using (true);

create policy "read_all_convs" on conversations
  for select to anon, authenticated
  using (true);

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
-- AFTER running this SQL:
-- Go to Database → Publications → supabase_realtime → enable for:
--   contacts, conversations, messages, ai_replies
-- ============================================================
