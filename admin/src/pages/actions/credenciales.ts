import type { APIRoute } from "astro";
import { apiFetch, redirect303, redirectWithApiCookies } from "../../lib/api";

/** Cambio obligatorio (o voluntario) de usuario, correo y contraseña. */
export const POST: APIRoute = async ({ request }) => {
  const form = await request.formData();
  const username = String(form.get("username") ?? "").trim();
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");

  if (!username || !email || password.length < 10) {
    return redirect303("/credenciales?err=valido");
  }

  const api = await apiFetch("/api/auth/credenciales", request, {
    method: "PATCH",
    body: JSON.stringify({ username, email, password }),
  });

  if (api.status === 401) return redirect303("/login");
  if (api.status === 200) return redirectWithApiCookies("/credenciales?ok=1", api);
  if (api.status === 409) return redirect303("/credenciales?err=conflicto");
  if (api.status === 400) return redirect303("/credenciales?err=valido");
  return redirect303("/credenciales?err=fallo");
};
