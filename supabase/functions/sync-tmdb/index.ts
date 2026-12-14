const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Usa POST para sincronizar un título." }, 405);

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const publicKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const tmdbReadToken = Deno.env.get("TMDB_API_READ_ACCESS_TOKEN");
  const tmdbApiKey = Deno.env.get("TMDB_API_KEY");
  if (!projectUrl || !publicKey || (!tmdbReadToken && !tmdbApiKey)) {
    return json({ error: "Falta configurar SUPABASE_URL, la clave pública o un secreto de acceso TMDB en Supabase." }, 500);
  }

  const authorization = request.headers.get("Authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Se requiere una sesión de administrador." }, 401);

  try {
    const userResponse = await fetch(`${projectUrl}/auth/v1/user`, {
      headers: { apikey: publicKey, Authorization: `Bearer ${token}` },
    });
    if (!userResponse.ok) return json({ error: "La sesión no es válida o expiró." }, 401);
    const user = await userResponse.json();

    const roleUrl = new URL(`${projectUrl}/rest/v1/admin_roles`);
    roleUrl.searchParams.set("user_id", `eq.${user.id}`);
    roleUrl.searchParams.set("select", "role");
    const roleResponse = await fetch(roleUrl, {
      headers: { apikey: publicKey, Authorization: `Bearer ${token}` },
    });
    if (!roleResponse.ok) return json({ error: "No se pudo verificar el rol administrativo." }, 502);
    const roles = await roleResponse.json();
    if (!roles.some((entry: { role: string }) => entry.role === "admin" || entry.role === "editor")) {
      return json({ error: "Solo los administradores y editores pueden sincronizar títulos." }, 403);
    }

    let input: { contentType?: unknown; contentId?: unknown; tmdbId?: unknown };
    try {
      input = await request.json();
    } catch {
      return json({ error: "El cuerpo de la solicitud debe ser JSON válido." }, 400);
    }
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return json({ error: "El cuerpo debe ser un objeto JSON." }, 400);
    }
    const { contentType, contentId, tmdbId } = input;
    if (contentType !== "movie" && contentType !== "series") {
      return json({ error: "contentType debe ser movie o series." }, 400);
    }
    if (!isUuid(contentId)) return json({ error: "contentId debe ser un UUID válido." }, 400);
    if (typeof tmdbId !== "number" || !Number.isSafeInteger(tmdbId) || tmdbId <= 0) {
      return json({ error: "tmdbId debe ser un identificador TMDB positivo." }, 400);
    }

    const endpoint = contentType === "movie" ? "movie" : "tv";
    const tmdbUrl = new URL(`https://api.themoviedb.org/3/${endpoint}/${tmdbId}`);
    if (!tmdbReadToken && tmdbApiKey) tmdbUrl.searchParams.set("api_key", tmdbApiKey);
    tmdbUrl.searchParams.set("language", "es-MX");
    const tmdbHeaders: Record<string, string> = { Accept: "application/json" };
    if (tmdbReadToken) tmdbHeaders.Authorization = `Bearer ${tmdbReadToken}`;
    const tmdbResponse = await fetch(tmdbUrl, { headers: tmdbHeaders });
    if (tmdbResponse.status === 404) return json({ error: "TMDB no encontró ese título con el tipo seleccionado." }, 404);
    if (!tmdbResponse.ok) return json({ error: `TMDB respondió con el estado ${tmdbResponse.status}.` }, 502);
    const metadata = await tmdbResponse.json();
    const title = contentType === "movie" ? metadata.title : metadata.name;
    if (typeof title !== "string" || !title.trim() || !Number.isFinite(metadata.vote_average)) {
      return json({ error: "La respuesta de TMDB no contiene un título y una calificación válidos." }, 502);
    }

    const date = contentType === "movie" ? metadata.release_date : metadata.first_air_date;
    const row = {
      tmdb_id: Number(tmdbId),
      tmdb_vote_count: Number.isSafeInteger(metadata.vote_count) && metadata.vote_count >= 0 ? metadata.vote_count : 0,
      title: title.trim(),
      description: typeof metadata.overview === "string" ? metadata.overview : "",
      poster_url: metadata.poster_path ? `https://image.tmdb.org/t/p/w500${metadata.poster_path}` : null,
      backdrop_url: metadata.backdrop_path ? `https://image.tmdb.org/t/p/w1280${metadata.backdrop_path}` : null,
      release_year: typeof date === "string" && /^\d{4}/.test(date) &&
          Number(date.slice(0, 4)) >= 1888 && Number(date.slice(0, 4)) <= 2200
        ? Number(date.slice(0, 4))
        : null,
      tmdb_rating: Math.max(0, Math.min(10, Number(metadata.vote_average))),
    };

    const updateUrl = new URL(`${projectUrl}/rest/v1/${contentType === "movie" ? "movies" : "series"}`);
    updateUrl.searchParams.set("id", `eq.${contentId}`);
    const updateResponse = await fetch(updateUrl, {
      method: "PATCH",
      headers: {
        apikey: publicKey,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify(row),
    });
    if (!updateResponse.ok) return json({ error: "No se pudo guardar la metadata. Revisa la migración TMDB y los permisos RLS." }, 502);
    const updated = await updateResponse.json();
    if (!Array.isArray(updated) || updated.length !== 1) {
      return json({ error: "No se encontró el contenido o tu cuenta no tiene permiso para editarlo." }, 404);
    }
    return json({ ok: true, contentType, tmdbId, rating: row.tmdb_rating, voteCount: row.tmdb_vote_count });
  } catch {
    return json({ error: "No se pudo completar la sincronización con TMDB. Revisa la conexión e inténtalo de nuevo." }, 502);
  }
});
