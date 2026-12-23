import nodemailer from "nodemailer";
import { and, asc, eq, gt, inArray, lt } from "drizzle-orm";
import { db } from "../db/index.js";
import { emails } from "../db/schema.js";

export interface CorreoEntrada {
  destinatario: string;
  asunto: string;
  cuerpoHtml: string;
}

type FilaCorreo = typeof emails.$inferSelect;

/**
 * Ventana del reintento automático: ni inmediato (evita ráfagas contra el
 * relay) ni eterno (una verificación de hace días ya no sirve; para eso
 * sigue estando el reenvío manual del panel).
 */
const REINTENTO_DESDE_MS = 10 * 60 * 1000; // 10 minutos
const REINTENTO_HASTA_MS = 24 * 60 * 60 * 1000; // 24 horas
const REINTENTO_TOPE = 50;

let transporte: ReturnType<typeof nodemailer.createTransport> | undefined;

function obtieneTransporte(): ReturnType<typeof nodemailer.createTransport> {
  transporte ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" }
      : undefined,
    // Un relay caído o lento no debe alargar la respuesta HTTP.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return transporte;
}

/** Intenta enviar una fila concreta y deja el resultado en la bandeja. */
async function intentarEnvio(fila: FilaCorreo): Promise<"enviado" | "error"> {
  try {
    await obtieneTransporte().sendMail({
      from: process.env.SMTP_FROM ?? process.env.SMTP_USER,
      to: fila.destinatario,
      subject: fila.asunto,
      html: fila.cuerpoHtml,
    });
    await db
      .update(emails)
      .set({ estado: "enviado", enviadoEn: new Date(), error: null })
      .where(eq(emails.id, fila.id));
    return "enviado";
  } catch (err) {
    const motivo = (err instanceof Error ? err.message : String(err)).slice(
      0,
      500,
    );
    await db
      .update(emails)
      .set({ estado: "error", error: motivo })
      .where(eq(emails.id, fila.id));
    return "error";
  }
}

/**
 * Registra SIEMPRE el correo en la bandeja de salida (`emails`) y, si hay
 * `SMTP_HOST` en el entorno, intenta enviarlo con nodemailer:
 * 'enviado' en éxito, 'error' con el motivo en fallo. Sin `SMTP_HOST` la fila
 * queda 'pendiente' (modo outbox: un admin lo reenviará a mano).
 *
 * Un fallo de envío jamás propaga: la respuesta HTTP de la ruta no se toca.
 */
export async function enviarCorreo(correo: CorreoEntrada): Promise<void> {
  const filas = await db
    .insert(emails)
    .values({ ...correo, estado: "pendiente" })
    .returning();

  if (!process.env.SMTP_HOST) return; // modo outbox

  await intentarEnvio(filas[0]!);
}

/**
 * Filas aún no entregadas dentro de la ventana de reintento: estado
 * «pendiente» o «error», con antigüedad entre 10 minutos y 24 horas, de las
 * más antiguas a las más recientes.
 */
export async function seleccionarReintentables(
  tope: number = REINTENTO_TOPE,
): Promise<FilaCorreo[]> {
  const ahora = Date.now();
  return db
    .select()
    .from(emails)
    .where(
      and(
        inArray(emails.estado, ["pendiente", "error"]),
        lt(emails.creadoEn, new Date(ahora - REINTENTO_DESDE_MS)),
        gt(emails.creadoEn, new Date(ahora - REINTENTO_HASTA_MS)),
      ),
    )
    .orderBy(asc(emails.creadoEn))
    .limit(tope);
}

export interface ResultadoReintento {
  revisados: number;
  enviados: number;
  fallos: number;
}

/**
 * Reintenta una tanda de correos pendientes o fallidos (lo usa
 * `npm run emails:retry`, programado en el servidor). Sin `SMTP_HOST` no hace
 * nada: es el modo outbox.
 */
export async function reintentarCorreos(): Promise<ResultadoReintento> {
  if (!process.env.SMTP_HOST) return { revisados: 0, enviados: 0, fallos: 0 };

  const filas = await seleccionarReintentables();
  let enviados = 0;
  let fallos = 0;
  for (const fila of filas) {
    const resultado = await intentarEnvio(fila);
    if (resultado === "enviado") enviados += 1;
    else fallos += 1;
  }
  return { revisados: filas.length, enviados, fallos };
}
