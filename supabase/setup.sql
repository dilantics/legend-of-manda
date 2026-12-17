-- Legend of Manda: leaderboard table for the GitHub Pages site.
-- Paste all of this into Supabase: SQL Editor -> New query -> Run. Running it twice is safe.
--
-- One row per finished run. Anyone can read the boards and add a run; nobody can edit or delete one.
-- The checks below refuse obviously broken entries (bad names, impossible numbers, unknown boards).

create table if not exists public.scores (
  id          bigint generated always as identity primary key,
  run_id      text not null unique check (char_length(run_id) between 4 and 40),
  name        text not null check (char_length(name) between 1 and 10 and name ~ '^[A-Z0-9 ]+$'),
  board       text not null check (board ~ '^(a([0-9]|10)|rush|endless|daily-[0-9]{8})$'),
  score       integer not null check (score between 0 and 10000000),
  hits        integer not null check (hits between 0 and 10000),
  stage       integer not null default 0 check (stage between 0 and 1000),
  win         boolean not null default false,
  created_at  timestamptz not null default now()
);

-- fast "top scores on this board" and "this name's runs on this board"
create index if not exists scores_board_rank on public.scores (board, score desc, hits asc, created_at asc);
create index if not exists scores_board_name on public.scores (board, name);

-- row level security: read and insert only
alter table public.scores enable row level security;

drop policy if exists "anyone can read scores" on public.scores;
create policy "anyone can read scores" on public.scores
  for select to anon, authenticated using (true);

drop policy if exists "anyone can add a score" on public.scores;
create policy "anyone can add a score" on public.scores
  for insert to anon, authenticated with check (true);

-- no update or delete policies: with row level security on, nobody can change or remove a run from the game.
-- (you can still tidy rows yourself in the Supabase dashboard, which bypasses these rules)

grant select, insert on public.scores to anon, authenticated;
