-- SOCIAL-analytics project (oeraqcuithvmeyljuzbd) ONLY. Apply with the SOCIAL
-- project's service role, NOT the Main/Contact-Matching project. Lives alongside
-- youtube_channel_daily and meta_account_daily. This is standalone social metrics
-- not keyed to a contact (SOP-supabase-table-creation §1 -> Social project).
--
-- First-party LinkedIn Company Page stats pulled daily by api/sync-linkedin.js via
-- the LinkedIn Community Management API (read-only). Replaces the Metricool feed
-- for LinkedIn. One row per (date, org_id); upsert on that key makes the rolling
-- re-pull idempotent and corrects late data in place.
--
-- Two kinds of data, upserted in SEPARATE requests with DISJOINT column sets so
-- each merge only updates its own columns and never nulls the other's:
--   1. SNAPSHOT (current total), written onto today's row only:
--        followers  (networkSizes firstDegreeSize)
--   2. DAILY MOVEMENT (that calendar day), from the time-bounded statistics finders:
--        follower gains, page views, and post impressions/engagement.
create table if not exists public.linkedin_org_daily (
  date date not null,
  org_id text not null,                 -- LinkedIn organization id, e.g. 3763836
  org_name text,
  -- Snapshot (current total as of the pull), onto today's row only:
  followers bigint,
  -- Daily movement (that calendar day):
  follower_gains_organic integer,
  follower_gains_paid integer,
  page_views bigint,                    -- organizationPageStatistics allPageViews.pageViews
  unique_page_views bigint,             -- allPageViews.uniquePageViews
  impressions bigint,                   -- organizationalEntityShareStatistics impressionCount
  clicks bigint,
  likes integer,
  comments integer,
  shares integer,
  engagement numeric,                   -- LinkedIn's engagement rate for the bucket
  updated_at timestamptz default now(),
  created_at timestamptz default now(),
  primary key (date, org_id)
);

-- Service-role writes (the Vercel cron) and service-role reads (the dashboard
-- endpoint) bypass RLS; enable it with no policies so the security advisor is
-- satisfied and anon/public cannot read.
alter table public.linkedin_org_daily enable row level security;

create index if not exists linkedin_org_daily_date_idx
  on public.linkedin_org_daily (date);
