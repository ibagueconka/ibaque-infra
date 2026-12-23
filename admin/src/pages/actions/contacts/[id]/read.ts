import type { APIRoute } from "astro";
import { apiFetch, redirect303 } from "../../../../lib/api";

/** Marca un contacto como leído / no leído. */
export const POST: APIRoute = async ({ params, request }) => {
  const id = params.id;
  if (!id || !/^\d+$/.test(id)) return redirect303("/contacts?err=fallo");

  const form = await request.formData();
  const leido = form.get("leido") !== "true"; // conmuta el valor actual

  const api = await apiFetch(`/api/admin/contacts/${id}`, request, {
    method: "PATCH",
    body: JSON.stringify({ leido }),
  });

  if (api.status === 401) return redirect303("/login");
  if (!api.ok) return redirect303("/contacts?err=fallo");
  return redirect303("/contacts?ok=leido");
};
