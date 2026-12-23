import { randomBytes } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { newsletterIssues, subscribers } from "../db/schema.js";
import { enviarCorreo } from "./mailer.js";

/**
 * Boletín automático (Fase 4.9): la API consulta el `search-index.json` del
 * blog (variable `BLOG_URL`) y envía a los suscriptores activos cada artículo
 * que aún no esté registrado en `newsletter_issues`.
 *
 * La primera ejecución sienta base con los artículos existentes SIN enviar
 * nada: desplegar esta función jamás dispara un envío masivo. Los correos
 * salen por la bandeja de salida (`emails`): con `SMTP_HOST` se entregan en el
 * acto y si no quedan en «pendiente» hasta que se active el relay (o los
 * reenvía un admin a mano).
 */

/** Artículo tal como lo publica el `search-index.json` del blog. */
export interface PostBoletin {
  id: string;
  title: string;
  url: string;
  date?: string;
  description?: string;
  author?: string;
}

export interface ResultadoBoletin {
  /** Sin `BLOG_URL`: deshabilitado, no se hizo nada. */
  deshabilitado?: boolean;
  /** Artículos registrados en la primera pasada (sin enviar). */
  basados?: number;
  /** Artículos nuevos enviados (o encolados) en esta pasada. */
  procesados: number;
  /** Correos individuales encolados en la bandeja de salida. */
  correos: number;
}

function esPost(valor: unknown): valor is PostBoletin {
  if (typeof valor !== "object" || valor === null) return false;
  const posible = valor as Record<string, unknown>;
  return (
    typeof posible.id === "string" &&
    typeof posible.title === "string" &&
    typeof posible.url === "string"
  );
}

/** Fecha de publicación válida; si falta o es ilegible, «ahora». */
function fechaPublicacion(post: PostBoletin): Date {
  if (!post.date) return new Date();
  const fecha = new Date(post.date);
  return Number.isNaN(fecha.getTime()) ? new Date() : fecha;
}

function escapeHtml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Enlace absoluto del artículo a partir de la URL relativa del índice. */
function enlacePost(post: PostBoletin, base: string): string {
  const ruta = post.url.startsWith("/") ? post.url : `/${post.url}`;
  return `${base}${ruta}`;
}

/**
 * Token del enlace «Darte de baja»: se crea en el primer envío si no
 * existía (los suscriptores antiguos lo reciben igual que los nuevos) y
 * solo cambia si se rota a mano.
 */
async function tokenDeBaja(suscriptor: {
  id: number;
  tokenBaja: string | null;
}): Promise<string> {
  if (suscriptor.tokenBaja) return suscriptor.tokenBaja;
  const token = randomBytes(16).toString("hex");
  await db
    .update(subscribers)
    .set({ tokenBaja: token })
    .where(eq(subscribers.id, suscriptor.id));
  return token;
}

/**
 * Cuerpo HTML del correo (estilos en línea: los clientes de correo no
 * procesan hojas externas). Todo el contenido del artículo se escapa.
 */
function plantillaBoletin(
  post: PostBoletin,
  base: string,
  enlaceBaja?: string,
): string {
  const enlace = enlacePost(post, base);
  const titulo = escapeHtml(post.title);
  const descripcion = post.description ? escapeHtml(post.description) : "";
  const autor = post.author ? ` · ${escapeHtml(post.author)}` : "";
  const baja = enlaceBaja
    ? ` · <a href="${enlaceBaja}" style="color:#7a6a60;">Darte de baja</a>`
    : "";
  const fechaTexto = fechaPublicacion(post).toLocaleDateString("es-CO", {
    dateStyle: "long",
    timeZone: "America/Bogota",
  });

  return `<!doctype html>
<html lang="es">
<body style="margin:0;background:#f4f1ee;font-family:Georgia,'Times New Roman',serif;color:#24130f;">
  <div style="max-width:600px;margin:0 auto;padding:24px 16px;">
    <div style="background:#ffffff;border:1px solid #d9d2cb;border-radius:8px;padding:24px 28px;">
      <p style="margin:0 0 2px;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#7a6a60;">La Bitácora · IbaQué?</p>
      <p style="margin:0 0 20px;font-size:12px;color:#7a6a60;">Nuevo artículo en el blog</p>
      <h1 style="margin:0 0 8px;font-size:22px;line-height:1.3;font-weight:normal;"><a href="${enlace}" style="color:#24130f;text-decoration:none;">${titulo}</a></h1>
      <p style="margin:0 0 10px;font-size:13px;color:#5c4a41;">${fechaTexto}${autor}</p>
      ${descripcion ? `<p style="margin:0 0 20px;font-size:15px;line-height:1.6;">${descripcion}</p>` : ""}
      <p style="margin:0 0 4px;"><a href="${enlace}" style="background:#24130f;color:#ffffff;display:inline-block;padding:10px 18px;border-radius:4px;text-decoration:none;font-size:14px;">Leer el artículo</a></p>
      <hr style="border:0;border-top:1px solid #e6e0da;margin:20px 0 16px;">
      <p style="margin:0;font-size:12px;line-height:1.6;color:#7a6a60;">Recibes este boletín porque te suscribiste en <a href="${base}" style="color:#7a6a60;">bitacora.ibaque.org</a>${baja}.<br>La Bitácora · IbaQué? · Tolima, Colombia</p>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Detecta artículos nuevos y los envía a los suscriptores activos.
 * Lanza error si el índice del blog no responde: el script lo registra y el
 * cron lo reintentará en la siguiente pasada.
 */
export async function procesarBoletin(): Promise<ResultadoBoletin> {
  const base = (process.env.BLOG_URL ?? "").replace(/\/+$/, "");
  if (!base) return { deshabilitado: true, procesados: 0, correos: 0 };

  const respuesta = await fetch(`${base}/search-index.json`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!respuesta.ok) {
    throw new Error(`search-index.json del blog: HTTP ${respuesta.status}`);
  }

  const datos = (await respuesta.json()) as { items?: unknown };
  const items = (Array.isArray(datos.items) ? datos.items : [])
    .filter(esPost)
    // De más antiguo a más reciente: varios pendientes salen en orden.
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
  if (items.length === 0) return { procesados: 0, correos: 0 };

  const existentes = await db
    .select({ slug: newsletterIssues.slug })
    .from(newsletterIssues);
  const yaRegistrados = new Set(existentes.map((fila) => fila.slug));
  const pendientes = items.filter((post) => !yaRegistrados.has(post.id));
  if (pendientes.length === 0) return { procesados: 0, correos: 0 };

  // Primera pasada: sentar base con el índice actual sin enviar nada.
  if (existentes.length === 0) {
    await db
      .insert(newsletterIssues)
      .values(
        pendientes.map((post) => ({
          slug: post.id,
          titulo: post.title,
          publicadoEn: fechaPublicacion(post),
          destinatarios: 0,
        })),
      )
      .onConflictDoNothing();
    return { basados: pendientes.length, procesados: 0, correos: 0 };
  }

  const activos = await db
    .select({
      id: subscribers.id,
      email: subscribers.email,
      tokenBaja: subscribers.tokenBaja,
    })
    .from(subscribers)
    .where(eq(subscribers.estado, "activo"))
    .orderBy(asc(subscribers.id));

  const apiBase = (process.env.API_URL ?? "").replace(/\/+$/, "");

  let procesados = 0;
  let correos = 0;

  for (const post of pendientes) {
    // Reclamar antes de enviar: un corte a mitad de tanda no repite correos.
    const reclamado = await db
      .insert(newsletterIssues)
      .values({
        slug: post.id,
        titulo: post.title,
        publicadoEn: fechaPublicacion(post),
        destinatarios: activos.length,
      })
      .onConflictDoNothing()
      .returning({ slug: newsletterIssues.slug });
    if (reclamado.length === 0) continue;

    procesados += 1;
    if (activos.length === 0) continue;

    const asunto = `Nuevo artículo del blog: ${post.title}`;
    for (const suscriptor of activos) {
      const enlaceBaja = apiBase
        ? `${apiBase}/api/subscribe/baja?token=${await tokenDeBaja(suscriptor)}`
        : undefined;
      await enviarCorreo({
        destinatario: suscriptor.email,
        asunto,
        cuerpoHtml: plantillaBoletin(post, base, enlaceBaja),
      });
      correos += 1;
    }
  }

  return { procesados, correos };
}
