-- What a content-security policy would have blocked, so the policy can be shipped
-- in report-only mode, read, and only then enforced. Nothing here is public: the
-- table takes no rows from the browser directly, only from the report endpoint,
-- and no client role may read it.
create table if not exists public.csp_reports (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  document_uri text,
  blocked_uri text,
  violated_directive text,
  effective_directive text,
  disposition text,
  source_file text,
  line_number integer,
  raw jsonb
);

create index if not exists csp_reports_created_idx on public.csp_reports (created_at desc);
create index if not exists csp_reports_directive_idx on public.csp_reports (effective_directive, blocked_uri);

alter table public.csp_reports enable row level security;
revoke all on public.csp_reports from anon, authenticated;
revoke all on sequence public.csp_reports_id_seq from anon, authenticated;
