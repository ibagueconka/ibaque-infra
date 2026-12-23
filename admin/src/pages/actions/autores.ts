import type { APIRoute } from "astro";
import { apiFetch, redirect303 } from "../../lib/api";

const VERBOS = new Set(["crear", "estado", "reset", "reenviar"]);
const ESTADOS = new Set(["pendiente", "activo", "rechazado"]);

/** Longitud de la biografía que exige la API (100-500 caracteres). */
const BIO_MIN = 100;
const BIO_MAX = 500;

/** Códigos de error que se traducen a un aviso propio del listado. */
const ERRORES = new Set([
  "bio_requerida",
  "bio_invalida",
  "foto_requerida",
  "perfil_incompleto",
]);

/** Lee el campo `error` de la respuesta de la API (vacío si no hay cuerpo). */
async function leerError(api: Response): Promise<string> {
  try {
    const data = (await api.json()) as { error?: string };
    return data.error ?? "";
  } catch {
    // Sin cuerpo legible: se responde como fallo genérico abajo.
    return "";
  }
}

/** Respuesta estándar para las operaciones sobre autores. */
async function redirigir(api: Response, ok: string): Promise<Response> {
  if (api.status === 401) return redirect303("/login");
  if (api.status === 403) return redirect303("/");
  if (api.status === 404) return redirect303("/autores?err=no_encontrado");
  if (api.ok) return redirect303(`/autores?ok=${ok}`);
  if (api.status === 409 || api.status === 400) {
    // 409: correo/usuario duplicado en el alta o perfil incompleto al
    // aprobar; 400: bio o foto inválidas en el alta.
    const error = await leerError(api);
    if (ERRORES.has(error)) return redirect303(`/autores?err=${error}`);
    if (api.status === 409) return redirect303("/autores?err=duplicado");
    return redirect303("/autores?err=valido");
  }
  return redirect303("/autores?err=fallo");
}

/**
 * Alta, cambio de estado, reset de contraseña y reenvío de verificación.
 * El alta viaja como FormData: la API la recibe en multipart con bio y foto.
 */
export const POST: APIRoute = async ({ request }) => {
  const form = await request.formData();
  const verb = String(form.get("verb") ?? "");
  if (!VERBOS.has(verb)) return redirect303("/autores?err=fallo");

  if (verb === "crear") {
    const nombre = String(form.get("nombre") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    const username = String(form.get("username") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const bio = String(form.get("bio") ?? "").trim();
    const foto = form.get("foto");
    const conFoto =
      foto !== null && typeof foto !== "string" && foto.size > 0;

    if (
      !nombre ||
      !email ||
      !username ||
      password.length < 10 ||
      bio.length < BIO_MIN ||
      bio.length > BIO_MAX ||
      !conFoto
    ) {
      return redirect303("/autores?err=valido");
    }

    const cuerpo = new FormData();
    cuerpo.set("nombre", nombre);
    cuerpo.set("email", email);
    cuerpo.set("username", username);
    cuerpo.set("password", password);
    cuerpo.set("bio", bio);
    if (foto !== null && typeof foto !== "string") cuerpo.set("foto", foto);

    const api = await apiFetch("/api/admin/autores", request, {
      method: "POST",
      body: cuerpo,
    });
    return redirigir(api, "creado");
  }

  const id = String(form.get("id") ?? "");
  if (!/^\d+$/.test(id)) return redirect303("/autores?err=fallo");

  if (verb === "estado") {
    const estado = String(form.get("estado") ?? "");
    if (!ESTADOS.has(estado)) return redirect303("/autores?err=valido");
    const api = await apiFetch(`/api/admin/autores/${id}/estado`, request, {
      method: "PATCH",
      body: JSON.stringify({ estado }),
    });
    // 409 aquí significa perfil_incompleto (bio, foto, manifiesto o normas).
    return redirigir(api, "estado");
  }

  if (verb === "reset") {
    const password = String(form.get("password") ?? "");
    if (password.length < 10) return redirect303("/autores?err=valido");
    const api = await apiFetch(`/api/admin/autores/${id}/reset`, request, {
      method: "POST",
      body: JSON.stringify({ password }),
    });
    return redirigir(api, "reset");
  }

  // verb === "reenviar"
  const api = await apiFetch(
    `/api/admin/autores/${id}/reenviar-verificacion`,
    request,
    { method: "POST" },
  );
  if (api.status === 400) {
    const error = await leerError(api);
    if (error === "ya_verificado") {
      return redirect303("/autores?err=ya_verificado");
    }
    return redirect303("/autores?err=valido");
  }
  return redirigir(api, "reenviar");
};
