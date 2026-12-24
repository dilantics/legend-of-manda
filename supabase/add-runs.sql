-- Legend of Manda: run history and feeds per animal.
-- Paste all of this into Supabase: SQL Editor -> New query -> Run. Running it twice is safe.
-- It only adds new things. The leaderboard (public.scores) is not touched.

-- a run's feeds look like {"falcon": 61, "cat": 34}: animal ids and whole numbers only
create or replace function public.run_fed_ok(f jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(f) <> 'object' then false else coalesce((
    select bool_and(e.key ~ '^[a-z]{2,20}$' and jsonb_typeof(e.value) = 'number' and e.value::text ~ '^[0-9]{1,6}$') and count(*) <= 200
    from jsonb_each(f) as e), true) end
$$;

-- one row per finished run. Anyone can read runs and add one; nobody can edit or delete one from the game.
create table if not exists public.runs (
  run_id      text primary key check (char_length(run_id) between 4 and 40),
  name        text not null check (char_length(name) between 1 and 10 and name ~ '^[A-Z0-9 ]+$'),
  board       text not null check (board ~ '^(a([0-9]|10)|rush|endless|classic|daily-[0-9]{8})$'),
  score       integer not null check (score between 0 and 10000000),
  hits        integer not null check (hits between 0 and 100000),
  stage       integer not null default 0 check (stage between 0 and 10000),
  win         boolean not null default false,
  secs        integer not null default 0 check (secs between 0 and 1000000),
  bosses      integer not null default 0 check (bosses between 0 and 10000),
  sent_by     text not null default '' check (char_length(sent_by) <= 40),
  fed_total   integer not null default 0 check (fed_total between 0 and 1000000),
  fed         jsonb not null default '{}'::jsonb check (public.run_fed_ok(fed)),
  cont        text check (char_length(cont) <= 40), -- an endless run names the finished run it carried on from
  ended_at    timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create index if not exists runs_name on public.runs (name, ended_at desc);
create index if not exists runs_cont on public.runs (cont) where cont is not null;

alter table public.runs enable row level security;
drop policy if exists "anyone can read runs" on public.runs;
create policy "anyone can read runs" on public.runs for select to anon, authenticated using (true);
drop policy if exists "anyone can add a run" on public.runs;
create policy "anyone can add a run" on public.runs for insert to anon, authenticated with check (true);
grant select, insert on public.runs to anon, authenticated;

-- all-time feeds per player name and animal, for the Collection.
-- a run that carried on into endless already includes its first part, so that first part is left out
create or replace view public.run_feeds with (security_invoker = true) as
  select r.name, e.key as animal, sum(e.value::text::integer) as fed
  from public.runs r cross join lateral jsonb_each(r.fed) as e
  where not exists (select 1 from public.runs c where c.cont = r.run_id and c.name = r.name)
  group by r.name, e.key;
grant select on public.run_feeds to anon, authenticated;
