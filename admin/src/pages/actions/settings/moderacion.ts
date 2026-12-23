import type { APIRoute } from "astro";
import { apiFetch, redirect303 } from "../../../lib/api";

const MODOS = new Set(["directa", "aprobacion"]);

/** Guarda el modo de publicación de comentarios (conmutador de moderación). */
export const POST: APIRoute = async ({ request }) => {
  const form = await request.formData();
  const moderacion = String(form.get("moderacion") ?? "");
  if (!MODOS.has(moderacion)) return redirect303("/comments?err=fallo");

  const api = await apiFetch("/api/admin/settings/comments", request, {
    method: "PUT",
    body: JSON.stringify({ moderacion }),
  });

  if (api.status === 401) return redirect303("/login");
  if (!api.ok) return redirect303("/comments?err=fallo");
  return redirect303("/comments?ok=moderacion");
};
