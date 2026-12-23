import type { APIRoute } from "astro";
import { apiFetch, redirect303 } from "../../../../lib/api";

/** Activa o da de baja un suscriptor. */
export const POST: APIRoute = async ({ params, request }) => {
  const id = params.id;
  if (!id || !/^\d+$/.test(id)) return redirect303("/subscribers?err=fallo");

  const form = await request.formData();
  const estado = form.get("estado") === "baja" ? "baja" : "activo";

  const api = await apiFetch(`/api/admin/subscribers/${id}`, request, {
    method: "PATCH",
    body: JSON.stringify({ estado }),
  });

  if (api.status === 401) return redirect303("/login");
  if (!api.ok) return redirect303("/subscribers?err=fallo");
  return redirect303("/subscribers?ok=estado");
};
