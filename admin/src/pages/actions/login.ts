import type { APIRoute } from "astro";
import { apiFetch, redirect303, redirectWithApiCookies } from "../../lib/api";
import type { Usuario } from "../../lib/types";

/** Acceso al panel con identificador único (correo o nombre de usuario). */
export const POST: APIRoute = async ({ request }) => {
  const form = await request.formData();
  const identificador = String(form.get("identificador") ?? "");
  const password = String(form.get("password") ?? "");

  const api = await apiFetch("/api/auth/login", request, {
    method: "POST",
    body: JSON.stringify({ identificador, password }),
  });

  if (api.ok) {
    // Con credenciales provisionales, directo al cambio obligatorio.
    let destino = "/";
    try {
      const data = (await api.json()) as { admin?: Usuario };
      if (data.admin?.credencialesProvisionales) destino = "/credenciales";
    } catch {
      // Sin cuerpo legible: seguimos al panel y que decida el middleware.
    }
    return redirectWithApiCookies(destino, api);
  }

  if (api.status === 403) {
    let error = "";
    try {
      const data = (await api.json()) as { error?: string };
      error = data.error ?? "";
    } catch {
      // Sin cuerpo legible: abajo se responde como credenciales inválidas.
    }
    if (error === "cuenta_rechazada") {
      return redirect303("/login?error=rechazado");
    }
    return redirect303("/login?error=1");
  }

  return redirect303("/login?error=1");
};
