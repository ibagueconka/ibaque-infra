import type { APIRoute } from "astro";
import { apiFetch, redirect303 } from "../../lib/api";

/**
 * Registro público de autores. La API devuelve 202 siempre (aunque el correo
 * o el usuario ya existan) para no revelar qué cuentas hay dadas de alta.
 */
export const POST: APIRoute = async ({ request }) => {
  const form = await request.formData();
  const nombre = String(form.get("nombre") ?? "");
  const email = String(form.get("email") ?? "");
  const username = String(form.get("username") ?? "");
  const password = String(form.get("password") ?? "");
  const sitio = String(form.get("sitio") ?? ""); // honeypot
  const normas = form.get("normas") === "true"; // aceptación de normas de uso

  const cuerpo: Record<string, string | boolean> = {
    nombre,
    email,
    password,
    sitio,
    normas,
  };
  if (username) cuerpo.username = username;

  const api = await apiFetch("/api/auth/registro", request, {
    method: "POST",
    body: JSON.stringify(cuerpo),
  });

  if (api.status === 202) return redirect303("/solicitar?enviado=1");

  if (api.status === 400) {
    const mensaje = await primerMensaje(api);
    const query = mensaje
      ? `?error=1&msg=${encodeURIComponent(mensaje)}`
      : "?error=1";
    return redirect303(`/solicitar${query}`);
  }

  return redirect303("/solicitar?error=1");
};

/** Mensajes legibles para los códigos de error que devuelve la API. */
const CODIGOS: Record<string, string> = {
  normas_requeridas: "Debes leer y aceptar las normas de uso.",
};

/** Extrae el primer mensaje de validación de la respuesta 400 de la API. */
async function primerMensaje(api: Response): Promise<string | null> {
  try {
    const data: unknown = await api.json();
    if (!data || typeof data !== "object") return null;
    const cuerpo = data as Record<string, unknown>;

    const directo = cuerpo.mensaje ?? cuerpo.message;
    if (typeof directo === "string" && directo.trim()) {
      return recortar(directo);
    }

    // Códigos de validación de la API traducidos a un aviso legible.
    const codigo = cuerpo.error;
    if (typeof codigo === "string" && CODIGOS[codigo]) return CODIGOS[codigo];

    for (const clave of ["errores", "errors", "detalles", "campos"]) {
      const mensaje = primerTexto(cuerpo[clave]);
      if (mensaje) return mensaje;
    }
    return null;
  } catch {
    // Respuesta sin cuerpo JSON: el aviso genérico del formulario basta.
    return null;
  }
}

/** Primer texto legible de un objeto o lista de errores de validación. */
function primerTexto(valor: unknown): string | null {
  if (typeof valor === "string" && valor.trim()) return recortar(valor);
  if (Array.isArray(valor)) {
    const primero = valor.find((v): v is string => typeof v === "string");
    return primero ? recortar(primero) : null;
  }
  if (valor && typeof valor === "object") {
    const mensajes = Object.values(valor as Record<string, unknown>).filter(
      (v): v is string => typeof v === "string" && v.trim().length > 0,
    );
    return mensajes.length > 0 ? recortar(mensajes[0]) : null;
  }
  return null;
}

function recortar(texto: string): string {
  return texto.trim().slice(0, 160);
}
