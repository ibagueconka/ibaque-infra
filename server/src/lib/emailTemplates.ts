/**
 * Plantillas HTML de los correos del panel: texto plano de marca, estilos en
 * línea y sin imágenes ni recursos externos (funcionan en cualquier cliente).
 */

const ASUNTO_BASE = "La Bitácora · IbaQué?";

export const ASUNTO_VERIFICACION = `Verifica tu correo — ${ASUNTO_BASE}`;
export const ASUNTO_APROBADA = `Tu cuenta de autor está activa — ${ASUNTO_BASE}`;
export const ASUNTO_RECHAZADA = `Tu cuenta de autor no fue aprobada — ${ASUNTO_BASE}`;
export const ASUNTO_GUARDIAN = `Aviso del sistema — ${ASUNTO_BASE}`;

function escaparHtml(texto: string): string {
  return texto
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Envoltorio común de todos los correos. */
function plantilla(titulo: string, cuerpo: string): string {
  return `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:24px;background:#f4f4f2;font-family:Arial,Helvetica,sans-serif;color:#1c1c1a;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #dcdcd6;padding:24px;">
      <p style="margin:0 0 4px;font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#6b6b64;">${ASUNTO_BASE}</p>
      <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;">${titulo}</h1>
      ${cuerpo}
      <p style="margin:24px 0 0;font-size:12px;color:#6b6b64;">Este correo se envió automáticamente; no respondas a este mensaje.</p>
    </div>
  </body>
</html>`;
}

const parrafo = (texto: string) =>
  `<p style="margin:0 0 12px;font-size:15px;line-height:1.5;">${texto}</p>`;

/** Correo de verificación de cuenta (enlace de un solo uso, 24 h). */
export function plantillaVerificacion(token: string): string {
  const base = process.env.PANEL_URL ?? "http://localhost:4321";
  const enlace = `${base}/verificar?token=${encodeURIComponent(token)}`;
  return plantilla(
    "Verifica tu correo",
    parrafo(
      "Hemos recibido el alta de tu cuenta. Para activarla, confirma que este correo es tuyo:",
    ) +
      `<p style="margin:0 0 16px;"><a href="${enlace}" style="display:inline-block;padding:10px 18px;background:#1c1c1a;color:#ffffff;text-decoration:none;font-size:15px;">Verificar mi correo</a></p>` +
      parrafo(`Si el botón no funciona, copia este enlace en el navegador:<br>${escaparHtml(enlace)}`) +
      parrafo("El enlace caduca en 24 horas y solo puede usarse una vez."),
  );
}

/** Cuenta aprobada por un admin (incluye el username; NUNCA la contraseña). */
export function plantillaCuentaAprobada(username: string): string {
  return plantilla(
    "Tu cuenta está activa",
    parrafo(
      "Un administrador aprobó tu cuenta. Ya puedes iniciar sesión en el panel con tus credenciales:",
    ) +
      `<p style="margin:0 0 12px;font-size:15px;"><strong>Usuario:</strong> ${escaparHtml(username)}</p>` +
      parrafo(
        "Si olvidaste la contraseña, pide un restablecimiento a la persona administradora.",
      ),
  );
}

/** Cuenta rechazada por un admin. */
export function plantillaCuentaRechazada(): string {
  return plantilla(
    "Tu cuenta no fue aprobada",
    parrafo(
      "Revisamos tu solicitud y, por ahora, no se aprobó el alta de tu cuenta. Si crees que se trata de un error, responde a la persona administradora de La Bitácora.",
    ),
  );
}

const ETIQUETA_NIVEL: Record<string, string> = {
  aviso: "Aviso",
  advertencia: "Advertencia",
  critico: "Crítico",
};

/**
 * Aviso del guardián de cuota (Fase 5): un recurso se acerca al límite del
 * tier gratuito de Oracle o de la estabilidad del servidor. Se envía solo al
 * abrirse o escalar un evento (no en cada medición).
 */
export function plantillaGuardian(
  nivel: "aviso" | "advertencia" | "critico",
  metrica: string,
  valor: number,
  umbral: number,
  mensaje: string,
): string {
  const etiqueta = ETIQUETA_NIVEL[nivel] ?? nivel;
  const base = process.env.PANEL_URL ?? "http://localhost:4321";
  const enlace = `${base}/sistema`;
  return plantilla(
    `${etiqueta}: ${escaparHtml(metrica)}`,
    parrafo(escaparHtml(mensaje)) +
      parrafo(
        `<strong>Valor actual:</strong> ${valor} % · <strong>Umbral:</strong> ${umbral} %`,
      ) +
      parrafo(
        `Revisa el estado del servidor en el panel: <a href="${enlace}">${escaparHtml(enlace)}</a>`,
      ),
  );
}
