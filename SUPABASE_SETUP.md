# Supabase setup

## Active submissions (reports + suggestions)

Every new report or suggestion is upserted into this table as soon as it is submitted (and again when status changes).

```sql
create table if not exists public.gwrc_submissions (
  report_id text primary key,
  type text not null,
  park text null,
  status text not null default 'New',
  resolved_at timestamptz null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists gwrc_submissions_status_idx
  on public.gwrc_submissions (status);

create index if not exists gwrc_submissions_created_at_idx
  on public.gwrc_submissions (created_at desc);
```

When a record is scrubbed and moved to the archive table, the app removes its row from `gwrc_submissions` so the active queue stays clean.

## Archived resolved records

Use this table so archived resolved records are shared across admins.

```sql
create table if not exists public.gwrc_archived_reports (
  report_id text primary key,
  type text not null,
  park text null,
  status text null,
  resolved_at timestamptz null,
  archived_at timestamptz null,
  privacy_scrubbed_at timestamptz null,
  payload jsonb not null
);

create index if not exists gwrc_archived_reports_archived_at_idx
  on public.gwrc_archived_reports (archived_at desc);
```

## RLS policy (admin-only read/write)

If you use Supabase Auth, enable RLS and add policies for your admin users only.

If you are not using auth yet, keep the table private and use restricted keys on a server-side endpoint.

For `gwrc_submissions`, the browser client needs **insert** (and **update** for status changes, **delete** when archiving). Without policies, enable RLS only after adding matching policies for your chosen roles (`anon`, `authenticated`, etc.).

## Client config

Before loading `js/app.js`, set:

- `window.GWRC_SUPABASE_URL`
- `window.GWRC_SUPABASE_ANON_KEY`

Example:

```html
<script>
  window.GWRC_SUPABASE_URL = 'https://YOUR-PROJECT.supabase.co';
  window.GWRC_SUPABASE_ANON_KEY = 'YOUR-ANON-KEY';
</script>
```
