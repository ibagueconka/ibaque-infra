import type { APIRoute } from "astro";
import { apiFetch, redirect303 } from "../../../../lib/api";

/** Elimina un suscriptor. */
export const POST: APIRoute = async ({ params, request }) => {
  const id = params.id;
  if (!id || !/^\d+$/.test(id)) return redirect303("/subscribers?err=fallo");

  const api = await apiFetch(`/api/admin/subscribers/${id}`, request, {
    method: "DELETE",
  });

  if (api.status === 401) return redirect303("/login");
  if (!api.ok) return redirect303("/subscribers?err=fallo");
  return redirect303("/subscribers?ok=borrado");
};
