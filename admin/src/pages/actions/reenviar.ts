import type { APIRoute } from "astro";
import { apiFetch, redirect303 } from "../../lib/api";

/** Páginas desde las que se puede pedir el reenvío del correo de verificación. */
const DESTINOS = new Set(["/", "/credenciales", "/verificar", "/perfil"]);

/** Reenvía el correo de verificación de la cuenta con sesión iniciada. */
export const POST: APIRoute = async ({ request }) => {
  let vuelta = "/";
  try {
    const form = await request.formData();
    vuelta = String(form.get("vuelta") ?? "/");
  } catch {
    // Sin formulario: volvemos al inicio.
  }
  const destino = DESTINOS.has(vuelta) ? vuelta : "/";
  const conParam = (param: string) =>
    `${destino}${destino.includes("?") ? "&" : "?"}${param}`;

  const api = await apiFetch("/api/auth/reenviar-verificacion", request, {
    method: "POST",
  });

  if (api.status === 401) return redirect303("/login");
  if (api.ok) return redirect303(conParam("ok=reenviado"));

  let error = "";
  try {
    const data = (await api.json()) as { error?: string };
    error = data.error ?? "";
  } catch {
    // Sin cuerpo legible: se responde como fallo genérico.
  }
  if (error === "ya_verificado") return redirect303(conParam("err=ya_verificado"));
  if (error === "email_provisional") {
    return redirect303(conParam("err=provisional"));
  }
  return redirect303(conParam("err=fallo"));
};
