const config = window.FILMBOX_CONFIG ?? {};

export class SupabaseRequestError extends Error {
  constructor(message, { code, status } = {}) {
    super(message);
    this.name = "SupabaseRequestError";
    this.code = code;
    this.status = status;
  }
}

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
    let code;
    try {
      const error = JSON.parse(body);
      detail = error.message || error.details || body;
      code = error.code;
    } catch {
      // Keep the server response text for non-JSON errors.
    }
    throw new SupabaseRequestError(`Supabase respondió ${response.status}: ${detail}`, {
      code,
      status: response.status,
    });
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new Error(`Supabase devolvió una respuesta inválida al consultar ${table}.`);
  }
}
