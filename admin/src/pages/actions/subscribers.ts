import type { APIRoute } from "astro";
import { apiFetch, redirect303 } from "../../lib/api";

/** Alta manual de suscriptores desde el panel. */
export const POST: APIRoute = async ({ request }) => {
  const form = await request.formData();
  const email = String(form.get("email") ?? "");

  const api = await apiFetch("/api/admin/subscribers", request, {
    method: "POST",
    body: JSON.stringify({ email }),
  });

  if (api.status === 401) return redirect303("/login");
  if (api.status === 201) return redirect303("/subscribers?ok=alta");
  if (api.status === 409) return redirect303("/subscribers?err=duplicado");
  return redirect303("/subscribers?err=valido");
};
