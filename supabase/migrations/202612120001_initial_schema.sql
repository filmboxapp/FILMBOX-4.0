-- FILMBOX catalog and independent-administration foundation.
create extension if not exists pgcrypto;

create type public.content_status as enum ('draft', 'published', 'archived');

create table public.admin_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'editor')),
  created_at timestamptz not null default now()
);

create or replace function public.is_filmbox_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select exists (
    select 1
    from public.admin_roles
    where user_id = auth.uid()
      and role in ('admin', 'editor')
  );
$$;

revoke all on function public.is_filmbox_admin() from public;
grant execute on function public.is_filmbox_admin() to anon, authenticated;

create or replace function public.is_filmbox_owner()
returns boolean
language sql
stable
security definer
set search_path = public, auth, pg_temp
as $$
  select exists (
    select 1
    from public.admin_roles
    where user_id = auth.uid()
      and role = 'admin'
  );
$$;

revoke all on function public.is_filmbox_owner() from public;
grant execute on function public.is_filmbox_owner() to authenticated;

create table public.movies (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  slug text not null unique,
  description text not null default '',
  poster_url text,
  backdrop_url text,
  release_year smallint check (release_year between 1888 and 2200),
  rating numeric(3,1) check (rating between 0 and 10),
  quality text,
  duration integer check (duration is null or duration > 0),
  status public.content_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.series (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  slug text not null unique,
  description text not null default '',
  poster_url text,
  backdrop_url text,
  release_year smallint check (release_year between 1888 and 2200),
  rating numeric(3,1) check (rating between 0 and 10),
  status public.content_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.genres (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique
);

create table public.movie_genres (
  movie_id uuid not null references public.movies (id) on delete cascade,
  genre_id uuid not null references public.genres (id) on delete cascade,
  primary key (movie_id, genre_id)
);

create table public.series_genres (
  series_id uuid not null references public.series (id) on delete cascade,
  genre_id uuid not null references public.genres (id) on delete cascade,
  primary key (series_id, genre_id)
);

create table public.seasons (
  id uuid primary key default gen_random_uuid(),
  series_id uuid not null references public.series (id) on delete cascade,
  season_number integer not null check (season_number >= 0),
  title text,
  unique (series_id, season_number)
);

create table public.episodes (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons (id) on delete cascade,
  title text not null,
  episode_number integer not null check (episode_number > 0),
  description text not null default '',
  duration integer check (duration is null or duration > 0),
  playback_url text,
  thumbnail_url text,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  unique (season_id, episode_number)
);

create table public.movie_sources (
  id uuid primary key default gen_random_uuid(),
  movie_id uuid not null references public.movies (id) on delete cascade,
  playback_url text not null,
  quality text,
  source_name text,
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.home_sections (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  slug text not null unique,
  section_type text not null check (section_type in ('latest', 'trending', 'movies', 'series', 'genre', 'manual')),
  filter_value text references public.genres (slug) on update cascade on delete set null,
  display_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check ((section_type = 'genre' and filter_value is not null) or (section_type <> 'genre' and filter_value is null))
);

create table public.home_section_items (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.home_sections (id) on delete cascade,
  movie_id uuid references public.movies (id) on delete cascade,
  series_id uuid references public.series (id) on delete cascade,
  display_order integer not null default 0,
  check (num_nonnulls(movie_id, series_id) = 1),
  unique (section_id, display_order)
);

create index movies_published_created_idx on public.movies (created_at desc) where status = 'published';
create index series_published_created_idx on public.series (created_at desc) where status = 'published';
create index episodes_season_order_idx on public.episodes (season_id, episode_number);
create index movie_sources_active_idx on public.movie_sources (movie_id) where is_active;
create index home_sections_active_order_idx on public.home_sections (display_order) where is_active;
create index home_section_items_order_idx on public.home_section_items (section_id, display_order);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger movies_set_updated_at before update on public.movies
for each row execute function public.set_updated_at();
create trigger series_set_updated_at before update on public.series
for each row execute function public.set_updated_at();

alter table public.admin_roles enable row level security;
alter table public.movies enable row level security;
alter table public.series enable row level security;
alter table public.genres enable row level security;
alter table public.movie_genres enable row level security;
alter table public.series_genres enable row level security;
alter table public.seasons enable row level security;
alter table public.episodes enable row level security;
alter table public.movie_sources enable row level security;
alter table public.home_sections enable row level security;
alter table public.home_section_items enable row level security;

grant select on public.movies, public.series, public.genres, public.movie_genres,
  public.series_genres, public.seasons, public.episodes, public.movie_sources,
  public.home_sections, public.home_section_items to anon, authenticated;
grant select on public.admin_roles to authenticated;
grant insert, update, delete on public.admin_roles to authenticated;
grant insert, update, delete on public.movies, public.series, public.genres,
  public.movie_genres, public.series_genres, public.seasons, public.episodes,
  public.movie_sources, public.home_sections, public.home_section_items to authenticated;

create policy "Admins can read role assignments"
on public.admin_roles for select to authenticated
using (user_id = auth.uid() or public.is_filmbox_owner());
create policy "Administrators can manage role assignments"
on public.admin_roles for all to authenticated
using (public.is_filmbox_owner()) with check (public.is_filmbox_owner());

create policy "Public can read published movies"
on public.movies for select to anon, authenticated using (status = 'published');
create policy "Admins can manage movies"
on public.movies for all to authenticated
using (public.is_filmbox_admin()) with check (public.is_filmbox_admin());

create policy "Public can read published series"
on public.series for select to anon, authenticated using (status = 'published');
create policy "Admins can manage series"
on public.series for all to authenticated
using (public.is_filmbox_admin()) with check (public.is_filmbox_admin());

create policy "Public can read genres"
on public.genres for select to anon, authenticated using (true);
create policy "Admins can manage genres"
on public.genres for all to authenticated
using (public.is_filmbox_admin()) with check (public.is_filmbox_admin());

create policy "Public can read genres of published movies"
on public.movie_genres for select to anon, authenticated
using (exists (select 1 from public.movies m where m.id = movie_id and m.status = 'published'));
create policy "Admins can manage movie genres"
on public.movie_genres for all to authenticated
using (public.is_filmbox_admin()) with check (public.is_filmbox_admin());

create policy "Public can read genres of published series"
on public.series_genres for select to anon, authenticated
using (exists (select 1 from public.series s where s.id = series_id and s.status = 'published'));
create policy "Admins can manage series genres"
on public.series_genres for all to authenticated
using (public.is_filmbox_admin()) with check (public.is_filmbox_admin());

create policy "Public can read seasons of published series"
on public.seasons for select to anon, authenticated
using (exists (select 1 from public.series s where s.id = series_id and s.status = 'published'));
create policy "Admins can manage seasons"
on public.seasons for all to authenticated
using (public.is_filmbox_admin()) with check (public.is_filmbox_admin());

create policy "Public can read published episodes"
on public.episodes for select to anon, authenticated
using (
  is_published
  and exists (
    select 1 from public.seasons se
    join public.series s on s.id = se.series_id
    where se.id = season_id and s.status = 'published'
  )
);
create policy "Admins can manage episodes"
on public.episodes for all to authenticated
using (public.is_filmbox_admin()) with check (public.is_filmbox_admin());

create policy "Public can read active sources of published movies"
on public.movie_sources for select to anon, authenticated
using (
  is_active and exists (
    select 1 from public.movies m where m.id = movie_id and m.status = 'published'
  )
);
create policy "Admins can manage movie sources"
on public.movie_sources for all to authenticated
using (public.is_filmbox_admin()) with check (public.is_filmbox_admin());

create policy "Public can read active home sections"
on public.home_sections for select to anon, authenticated using (is_active);
create policy "Admins can manage home sections"
on public.home_sections for all to authenticated
using (public.is_filmbox_admin()) with check (public.is_filmbox_admin());

create policy "Public can read visible items in active sections"
on public.home_section_items for select to anon, authenticated
using (
  exists (select 1 from public.home_sections hs where hs.id = section_id and hs.is_active)
  and (
    (movie_id is not null and exists (select 1 from public.movies m where m.id = movie_id and m.status = 'published'))
    or (series_id is not null and exists (select 1 from public.series s where s.id = series_id and s.status = 'published'))
  )
);
create policy "Admins can manage home section items"
on public.home_section_items for all to authenticated
using (public.is_filmbox_admin()) with check (public.is_filmbox_admin());

insert into public.genres (name, slug) values
  ('Acción', 'accion'),
  ('Terror', 'terror'),
  ('Comedia', 'comedia'),
  ('Drama', 'drama'),
  ('Ciencia ficción', 'ciencia-ficcion'),
  ('Suspenso', 'suspenso'),
  ('Animación', 'animacion'),
  ('Romance', 'romance'),
  ('Documentales', 'documentales')
on conflict (slug) do update set name = excluded.name;

insert into public.home_sections (title, slug, section_type, filter_value, display_order, is_active) values
  ('Recién agregadas', 'recien-agregadas', 'latest', null, 1, true),
  ('En tendencia', 'en-tendencia', 'trending', null, 2, true),
  ('Películas', 'peliculas', 'movies', null, 3, true),
  ('Series', 'series', 'series', null, 4, true),
  ('Acción', 'accion', 'genre', 'accion', 5, true),
  ('Terror', 'terror', 'genre', 'terror', 6, true),
  ('Comedia', 'comedia', 'genre', 'comedia', 7, true),
  ('Drama', 'drama', 'genre', 'drama', 8, true),
  ('Ciencia ficción', 'ciencia-ficcion', 'genre', 'ciencia-ficcion', 9, true),
  ('Suspenso', 'suspenso', 'genre', 'suspenso', 10, true),
  ('Animación', 'animacion', 'genre', 'animacion', 11, true),
  ('Romance', 'romance', 'genre', 'romance', 12, true),
  ('Documentales', 'documentales', 'genre', 'documentales', 13, true)
on conflict (slug) do update set
  title = excluded.title,
  section_type = excluded.section_type,
  filter_value = excluded.filter_value,
  display_order = excluded.display_order,
  is_active = excluded.is_active;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('filmbox-media', 'filmbox-media', true, 10485760, array['image/jpeg','image/png','image/webp','image/avif'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Public can read FILMBOX media"
on storage.objects for select to anon, authenticated
using (bucket_id = 'filmbox-media');
create policy "Admins can upload FILMBOX media"
on storage.objects for insert to authenticated
with check (bucket_id = 'filmbox-media' and public.is_filmbox_admin());
create policy "Admins can update FILMBOX media"
on storage.objects for update to authenticated
using (bucket_id = 'filmbox-media' and public.is_filmbox_admin())
with check (bucket_id = 'filmbox-media' and public.is_filmbox_admin());
create policy "Admins can delete FILMBOX media"
on storage.objects for delete to authenticated
using (bucket_id = 'filmbox-media' and public.is_filmbox_admin());
