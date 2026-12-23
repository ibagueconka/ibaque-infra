import type { APIRoute } from "astro";
import { apiFetch, redirect303 } from "../../lib/api";

/**
 * Foto de un autor cualquiera (solo administración): sirve los bytes de la
 * API en el mismo origen; el middleware ya exige sesión y el rol admin.
 */
export const GET: APIRoute = async ({ params, request }) => {
  const id = params.id;
  if (!id || !/^\d+$/.test(id)) return redirect303("/autores");

  try {
    const api = await apiFetch(`/api/admin/autores/${id}/foto`, request);
    if (api.status === 401) return redirect303("/login");
    if (api.status !== 200 || !api.body) {
      // Foto inexistente: se refleja el 404 de la API.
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
