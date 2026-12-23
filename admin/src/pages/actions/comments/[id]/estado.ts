import type { APIRoute } from "astro";
import { apiFetch, redirect303 } from "../../../../lib/api";

const ESTADOS = new Set(["aprobado", "pendiente", "rechazado"]);

/** Cambia el estado de un comentario (moderación). */
export const POST: APIRoute = async ({ params, request }) => {
  const id = params.id;
  if (!id || !/^\d+$/.test(id)) return redirect303("/comments?err=fallo");

  const form = await request.formData();
  const estado = String(form.get("estado") ?? "");
  if (!ESTADOS.has(estado)) return redirect303("/comments?err=fallo");

  const api = await apiFetch(`/api/admin/comments/${id}`, request, {
    method: "PATCH",
    body: JSON.stringify({ estado }),
  });

  if (api.status === 401) return redirect303("/login");
  if (!api.ok) return redirect303("/comments?err=fallo");
  return redirect303("/comments?ok=estado");
};
