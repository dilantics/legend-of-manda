-- Legend of Manda: run this ONCE in the Supabase SQL Editor if you set up the leaderboard before endless runs.
-- It lets the table accept the new ENDLESS board, and the bigger scores and stage numbers endless runs reach.
-- Safe to run more than once.

alter table public.scores drop constraint if exists scores_board_check;
alter table public.scores add constraint scores_board_check
  check (board ~ '^(a([0-9]|10)|rush|endless|daily-[0-9]{8})$');

alter table public.scores drop constraint if exists scores_score_check;
alter table public.scores add constraint scores_score_check
  check (score between 0 and 10000000);

alter table public.scores drop constraint if exists scores_stage_check;
alter table public.scores add constraint scores_stage_check
  check (stage between 0 and 1000);
