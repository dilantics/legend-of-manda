-- Legend of Manda: save the player's items with every run.
-- Run supabase/add-runs.sql first (already done if run history works online).
-- Paste all of this into Supabase: SQL Editor -> New query -> Run. Running it twice is safe.
-- It only adds one column to public.runs. Runs already saved stay as they are, with no items.

-- a run's items look like ["feather", "sushi"]: a list of item ids, in the order they were found
create or replace function public.run_items_ok(i jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(i) <> 'array' then false else coalesce((
    select bool_and(jsonb_typeof(e.value) = 'string' and e.value #>> '{}' ~ '^[a-z0-9]{2,30}$') and count(*) <= 200
    from jsonb_array_elements(i) as e), true) end
$$;

-- empty (null) means the run was played before items were saved
alter table public.runs add column if not exists items jsonb;
alter table public.runs drop constraint if exists runs_items_ok;
alter table public.runs add constraint runs_items_ok check (items is null or public.run_items_ok(items));

-- tell the online API about the new column right away
notify pgrst, 'reload schema';
