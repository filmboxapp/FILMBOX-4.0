# FILMBOX

FILMBOX is a static, responsive streaming-catalog frontend backed by Supabase (PostgreSQL). The browser calls Supabase's REST API with native `fetch` and only uses the project URL and public anon key; Row Level Security controls which records are visible. There is no viewer account system, no bundled movie catalog, and no embedded administrator panel.

## Architecture

- `index.html` contains the accessible app shell.
- `src/app.js` handles navigation, sections, details, favorites, viewing history, and playback UI.
- `src/components/` contains reusable interface elements.
- `src/data/` contains the Supabase REST adapter and catalog queries, separate from view rendering.
- `src/styles.css` contains the responsive visual system.
- `supabase/migrations/` contains the relational schema, initial categories, storage bucket, and RLS policies.
- `config.js` is the public-client configuration entry point.

The schema includes movies, series, genres, seasons, episodes, playback sources, home sections, and ordered section items. Content is created as a draft and only appears publicly after an administrator publishes it. The separate FILMBOX ADMIN project can use Supabase Auth and the same database; assign its users an `admin` or `editor` role in `admin_roles`. No service-role key belongs in either browser application.

## Supabase setup

1. Create a Supabase project.
2. Apply `supabase/migrations/202612120001_initial_schema.sql` in the Supabase SQL Editor (or with the Supabase CLI).
3. In **Project Settings → API**, copy the project URL and the `anon`/publishable key into `config.js`:

   ```js
   window.FILMBOX_CONFIG = {
     supabaseUrl: "https://YOUR_PROJECT.supabase.co",
     supabaseAnonKey: "YOUR_PUBLIC_ANON_KEY",
   };
   ```

   The anon key is designed for browser use and is not an administrative credential. Never put a `service_role` key in this file.

4. Create an administrator using Supabase Auth (for example through the dashboard). Grant the role from the SQL Editor using that account's Auth user UUID:

   ```sql
   insert into public.admin_roles (user_id, role)
   values ('AUTH_USER_UUID', 'admin')
   on conflict (user_id) do update set role = excluded.role;
   ```

   The public application does not expose sign-in or role-management screens. A future, separately deployed FILMBOX ADMIN app should authenticate those staff accounts and call Supabase with the same public anon key; RLS grants writes only to assigned roles.

5. Add content with the future admin app or authorized SQL operations. Set the movie/series `status` to `published`; publish episodes with `is_published = true`; activate movie sources with `is_active = true`. Upload images into the `filmbox-media` Storage bucket and store their public URLs. Add curated items to the `En tendencia` section using `home_section_items`; recent, movie, series, and genre sections are populated from published catalog data.

The initial migration creates the nine genre records and the 13 requested home sections. No sample titles or media links are inserted.

The storefront reads active sections and published records from PostgREST when it loads. Publishing content from the separate admin app makes it available on the next storefront load; no frontend catalog file or rebuild is needed.

## TMDB metadata and ratings

FILMBOX displays the TMDB average as `7.8/10` inside a circular score ring. The ring length visualizes that real score; the app does not invent a rating or convert it into a percent. Cards without a synchronized TMDB score show no rating badge. The availability label is separate from rating and reflects whether a playback source is active.

1. Apply `supabase/migrations/202612130003_tmdb_metadata.sql` in the SQL Editor before deploying frontend code that reads `tmdb_rating`.
2. Keep TMDB credentials on the server. Prefer the TMDB API Read Access Token, or use the v3 API key. With the Supabase CLI logged in and linked to this project, set one secret (do not enter it into `config.js`, browser tools, or source files):

   ```sh
   supabase secrets set TMDB_API_READ_ACCESS_TOKEN=YOUR_TMDB_READ_ACCESS_TOKEN --project-ref YOUR_PROJECT_REF
   supabase functions deploy sync-tmdb --project-ref YOUR_PROJECT_REF
   ```

   If you only have a v3 API key, set it as `TMDB_API_KEY` instead.

3. The protected `sync-tmdb` Edge Function requires an authenticated Supabase user with an `admin` or `editor` record in `admin_roles`. It fetches movie/TV metadata from TMDB and writes the title, synopsis, images, year, exact TMDB rating, TMDB id, and vote count through that user's RLS-authorized session.
4. A future, separately deployed FILMBOX ADMIN app can call the function with its user access token and JSON body:

   ```json
   { "contentType": "movie", "contentId": "EXISTING_FILMBOX_MOVIE_UUID", "tmdbId": 603 }
   ```

   Use `"series"` for TV records. The target movie/series must already exist in FILMBOX; the function synchronizes its metadata and never exposes the TMDB secret.

The storefront includes TMDB attribution. Consult TMDB's current API terms and branding guidance before public release; live documentation could not be reached from this environment during implementation.

## Run locally

Serve the repository over HTTP (ES modules and browser storage do not work reliably from `file://`):

```sh
python3 -m http.server 4173
```

Open `http://localhost:4173`, after configuring `config.js`. A static host such as GitHub Pages can deploy the same files. Set the real project URL/key in the deployment artifact or inject `window.FILMBOX_CONFIG` through your hosting setup.

## Playback and privacy

Movies play from active `movie_sources`; episodes play from their published `playback_url`. Use direct media URLs that you are authorized to distribute and that the browser can play (for broad browser compatibility, MP4/H.264 is a safe baseline). The player reports load/codec errors and restricts sources to HTTPS or same-origin URLs. Favorites and playback history are kept in the viewer's local browser storage; there are no viewer accounts or cross-device tracking.
