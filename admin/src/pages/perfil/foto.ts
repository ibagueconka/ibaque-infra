import type { APIRoute } from "astro";
import { apiFetch } from "../../lib/api";

/**
 * Miniatura de la foto del autor con sesión: sirve los bytes de la API en el
 * mismo origen para que la imagen viaje con la cookie de sesión httpOnly.
 */
export const GET: APIRoute = async ({ request }) => {
  try {
    const api = await apiFetch("/api/auth/perfil/foto", request);
    if (api.status !== 200 || !api.body) {
      // Sin foto (o sin sesión): la API responde 404 y aquí se refleja.
      return new Response(null, { status: 404 });
    }
    return new Response(api.body, {
      status: 200,
      headers: {
        "content-type": api.headers.get("content-type") ?? "image/jpeg",
        "cache-control": "private, max-age=300",
      },
    });
  } catch {
    // API inaccesible: mismo 404 que cuando la foto no existe.
    return new Response(null, { status: 404 });
  }
};
