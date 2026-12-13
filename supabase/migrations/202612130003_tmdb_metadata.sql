-- TMDB scores are populated by the protected sync-tmdb Edge Function.
alter table public.movies
  add column if not exists tmdb_id bigint,
  add column if not exists tmdb_rating numeric(4,2),
  add column if not exists tmdb_vote_count integer;

alter table public.series
  add column if not exists tmdb_id bigint,
  add column if not exists tmdb_rating numeric(4,2),
  add column if not exists tmdb_vote_count integer;

create unique index if not exists movies_tmdb_id_unique
  on public.movies (tmdb_id) where tmdb_id is not null;
create unique index if not exists series_tmdb_id_unique
  on public.series (tmdb_id) where tmdb_id is not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'movies_tmdb_rating_range'
      and conrelid = 'public.movies'::regclass
  ) then
    alter table public.movies add constraint movies_tmdb_rating_range
      check (tmdb_rating is null or tmdb_rating between 0 and 10);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'movies_tmdb_vote_count_nonnegative'
      and conrelid = 'public.movies'::regclass
  ) then
    alter table public.movies add constraint movies_tmdb_vote_count_nonnegative
      check (tmdb_vote_count is null or tmdb_vote_count >= 0);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'series_tmdb_rating_range'
      and conrelid = 'public.series'::regclass
  ) then
    alter table public.series add constraint series_tmdb_rating_range
      check (tmdb_rating is null or tmdb_rating between 0 and 10);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'series_tmdb_vote_count_nonnegative'
      and conrelid = 'public.series'::regclass
  ) then
    alter table public.series add constraint series_tmdb_vote_count_nonnegative
      check (tmdb_vote_count is null or tmdb_vote_count >= 0);
  end if;
end $$;
