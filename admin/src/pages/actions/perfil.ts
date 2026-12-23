import type { APIRoute } from "astro";
import { apiFetch, redirect303 } from "../../lib/api";

/** Longitud de la biografía que exige la API (100-500 caracteres). */
const BIO_MIN = 100;
const BIO_MAX = 500;

/** Códigos de validación del PUT /api/auth/perfil que se reenvían tal cual. */
const ERRORES = new Set([
  "bio_invalida",
  "foto_requerida",
  "foto_tipo",
  "foto_tamano",
  "foto_dimensiones",
  "manifiesto_requerido",
  "manifiesto_version",
  "normas_requeridas",
]);

/**
 * Guarda el perfil del autor: bio, foto y aceptaciones de las normas de uso y
 * del manifiesto. El formulario se reenvía como FormData (multipart) para que
 * la foto viaje como fichero, no como cadena.
 */
export const POST: APIRoute = async ({ request }) => {
  const form = await request.formData();
  const bio = String(form.get("bio") ?? "").trim();
  const normas = form.get("normas") === "true";
  const manifiesto = form.get("manifiesto") === "true";
  const manifiestoVersion = String(form.get("manifiestoVersion") ?? "");
  const foto = form.get("foto");

  if (bio.length < BIO_MIN || bio.length > BIO_MAX) {
    return redirect303("/perfil?err=valido");
  }
  if (manifiesto && !manifiestoVersion) {
    return redirect303("/perfil?err=manifiesto_version");
  }

  // Se monta el multipart a mano: la foto solo entra si es un fichero real
  // (un input vacío llega como cadena vacía).
  const cuerpo = new FormData();
  cuerpo.set("bio", bio);
  if (foto && typeof foto !== "string" && foto.size > 0) {
    cuerpo.set("foto", foto);
  }
  if (normas) cuerpo.set("normas", "true");
  if (manifiesto) {
    cuerpo.set("manifiesto", "true");
    cuerpo.set("manifiestoVersion", manifiestoVersion);
  }

  const api = await apiFetch("/api/auth/perfil", request, {
    method: "PUT",
    body: cuerpo,
  });

  if (api.status === 401) return redirect303("/login");
  if (api.ok) return redirect303("/?ok=perfil");

  if (api.status === 400) {
    const error = await leerError(api);
    if (ERRORES.has(error)) return redirect303(`/perfil?err=${error}`);
    return redirect303("/perfil?err=valido");
  }

  if (api.status === 403) {
    const error = await leerError(api);
    if (error === "email_no_verificado") {
      return redirect303("/perfil?err=no_verificado");
    }
    return redirect303("/perfil?err=fallo");
  }

  return redirect303("/perfil?err=fallo");
};

/** Lee el campo `error` de la respuesta de la API (vacío si no hay cuerpo). */
async function leerError(api: Response): Promise<string> {
  try {
    const data = (await api.json()) as { error?: string };
    return data.error ?? "";
  } catch {
    // Sin cuerpo legible: se responde como fallo genérico.
    return "";
  }
}
