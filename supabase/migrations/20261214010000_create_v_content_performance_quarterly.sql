-- Quarterly content performance analysis (SOCIAL project: oeraqcuithvmeyljuzbd).
-- Buckets posts by post_date quarter, using the latest snapshot per post
-- (post_snapshots holds growing snapshots keyed by post_url).
-- Backs the Asana task "Build quarterly content performance analysis tool."
--
-- NOTE on data: reach/video_views/engagement are only as complete as the social pull.
-- LinkedIn/TikTok/YouTube currently report no reach, and YouTube no per-post engagement,
-- so those columns read 0/null for them until the pull is fixed (known broken social pull).

create or replace view v_content_performance_quarterly as
with latest as (
  select distinct on (network, post_url) *
  from post_snapshots
  where post_url is not null and post_date is not null
  order by network, post_url, snapshot_date desc
)
select
  extract(year from post_date)::int as year,
  extract(quarter from post_date)::int as quarter,
  extract(year from post_date)::int::text || '-Q' || extract(quarter from post_date)::int::text as quarter_label,
  network,
  count(*) as posts,
  coalesce(sum(impressions),0) as impressions,
  coalesce(sum(reach),0) as reach,
  coalesce(sum(coalesce(likes,0)+coalesce(comments,0)+coalesce(shares,0)+coalesce(saves,0)),0) as engagement_actions,
  coalesce(sum(video_views),0) as video_views,
  round(avg(nullif(engagement_pct,0)),2) as avg_engagement_pct
from latest
group by 1,2,3,network
order by year desc, quarter desc, network;

create or replace view v_content_performance_quarterly_by_format as
with latest as (
  select distinct on (network, post_url) *
  from post_snapshots
  where post_url is not null and post_date is not null
  order by network, post_url, snapshot_date desc
)
select
  extract(year from post_date)::int as year,
  extract(quarter from post_date)::int as quarter,
  extract(year from post_date)::int::text || '-Q' || extract(quarter from post_date)::int::text as quarter_label,
  network,
  coalesce(nullif(format_type,''), content_type, 'unknown') as format,
  count(*) as posts,
  coalesce(sum(reach),0) as reach,
  coalesce(sum(impressions),0) as impressions,
  coalesce(sum(coalesce(likes,0)+coalesce(comments,0)+coalesce(shares,0)+coalesce(saves,0)),0) as engagement_actions,
  coalesce(sum(video_views),0) as video_views,
  round(avg(nullif(engagement_pct,0)),2) as avg_engagement_pct
from latest
group by 1,2,3,network,5
order by year desc, quarter desc, network, posts desc;
