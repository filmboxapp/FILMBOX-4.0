const config = window.FILMBOX_CONFIG ?? {};

function getApiBase() {
  if (!config.supabaseUrl || !config.supabaseAnonKey) {
    throw new Error("Falta configurar supabaseUrl y supabaseAnonKey en config.js.");
  }
  const projectUrl = new URL(config.supabaseUrl);
  if (projectUrl.protocol !== "https:" && projectUrl.hostname !== "localhost" && projectUrl.hostname !== "127.0.0.1") {
    throw new Error("La URL de Supabase debe usar HTTPS.");
  }
  return `${projectUrl.origin}/rest/v1`;
}

export async function selectRows(table, filters) {
  const url = new URL(`${getApiBase()}/${table}`);
  Object.entries(filters).forEach(([key, value]) => url.searchParams.set(key, String(value)));
  const response = await fetch(url, {
    headers: {
      apikey: config.supabaseAnonKey,
      Authorization: `Bearer ${config.supabaseAnonKey}`,
      Accept: "application/json",
    },
  });
  const body = await response.text();
  if (!response.ok) {
    let detail = body;
    try {
      const error = JSON.parse(body);
      detail = error.message || error.details || body;
    } catch {
      // Keep the server response text for non-JSON errors.
    }
    throw new Error(`Supabase respondió ${response.status}: ${detail}`);
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new Error(`Supabase devolvió una respuesta inválida al consultar ${table}.`);
  }
}
