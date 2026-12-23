import { and, desc, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import {
  admins,
  auditLog,
  emails,
  guardianEvents,
  systemMetrics,
} from "../db/schema.js";
import { ASUNTO_GUARDIAN, plantillaGuardian } from "../lib/emailTemplates.js";
import { enviarCorreo } from "./mailer.js";

/**
 * Guardián de cuota (Fase 5): mantiene el uso del servidor dentro del tier
 * gratuito de Oracle Cloud Always Free con avisos al admin.
 *
 * `deploy/guardian.sh` (cron horario) recoge las métricas del host y se las
 * pasa a `scripts/guardian.ts`, que llama a `procesarMetricas`. La lógica de
 * umbrales vive aquí, en funciones puras, para poder testearla sin red.
 */

/** Niveles, de menor a mayor gravedad. */
export const NIVEL_ORDEN = { aviso: 1, advertencia: 2, critico: 3 } as const;
export type Nivel = keyof typeof NIVEL_ORDEN;

/**
 * Umbrales como porcentaje de la cuota de cada recurso. El guardián es por
 * estabilidad, no por dinero: la cuenta de Oracle es gratuita y un exceso no
 * se factura, pero sí puede dejar el servicio caído.
 */
export const UMBRALES = { aviso: 70, advertencia: 85, critico: 95 } as const;

/** Holgura anti-fluctuación: un evento se cierra 5 puntos por debajo. */
export const HOLGURA = 5;

/** Cuota mensual de tráfico saliente de Always Free (10 TB = 10 240 GB). */
export const CUOTA_EGRESS_GB = 10240;

/**
 * CPU media mínima (%, media móvil de 7 días) por debajo de la cual Oracle
 * puede reclamar la instancia por ociosidad (<20 % sostenido en 7 días).
 */
export const UMBRAL_OCIOSIDAD_PCT = 20;

/** Ventana de la media de CPU: 168 muestras horarias = 7 días. */
export const MUESTRA_OCIOSIDAD = 168;

/** Retención: solo se purgan datos ya caducados (nunca «vivos»). */
export const RETENCION_METRICAS_DIAS = 30;
export const RETENCION_EVENTOS_DIAS = 180;
export const RETENCION_CORREOS_DIAS = 180;
export const RETENCION_AUDITORIA_DIAS = 180;

/** Tope de respaldos por tamaño; debe casar con BACKUP_MAX_MB de backup.sh. */
export function cuotaRespaldosMb(): number {
  const valor = Number(process.env.BACKUP_MAX_MB ?? 10240);
  return Number.isFinite(valor) && valor > 0 ? valor : 10240;
}

/** Métricas que recoge `deploy/guardian.sh` en el servidor (sin la BD: el
 * tamaño de la base lo calcula la propia API al recibirlas). */
export const metricasSchema = z.object({
  discoPct: z.number().min(0).max(100),
  ramPct: z.number().min(0).max(100),
  cpuPct: z.number().min(0).max(100),
  respaldosMb: z.number().min(0),
  logsMb: z.number().min(0),
  egressGb: z.number().min(0),
});
export type Metricas = z.infer<typeof metricasSchema>;

export interface Evaluacion {
  metrica: string;
  /** null = por debajo del umbral de aviso. */
  nivel: Nivel | null;
  /** Porcentaje de la cuota, entero. */
  valor: number;
  /** Umbral aplicable al nivel actual (si no hay nivel, el de aviso). */
  umbral: number;
  mensaje: string;
}

const DESCRIPCIONES: Record<string, string> = {
  disco: "Uso del disco del servidor (volumen de arranque)",
  ram: "Uso de la memoria RAM",
  respaldos: "Tamaño de los respaldos frente a su tope",
  egress: "Tráfico saliente del mes frente a la cuota de 10 TB",
  ociosidad: "CPU media de los últimos 7 días (riesgo de reclamación)",
};

const ETIQUETAS: Record<Nivel, string> = {
  aviso: "aviso",
  advertencia: "advertencia",
  critico: "crítico",
};

/** Nivel alcanzado para un porcentaje de cuota (null si está en verde). */
export function nivelDe(porcentaje: number): Nivel | null {
  if (porcentaje >= UMBRALES.critico) return "critico";
  if (porcentaje >= UMBRALES.advertencia) return "advertencia";
  if (porcentaje >= UMBRALES.aviso) return "aviso";
  return null;
}

function mensajeDe(
  metrica: string,
  nivel: Nivel | null,
  valor: number,
  umbral: number,
): string {
  const desc = DESCRIPCIONES[metrica] ?? metrica;
  if (!nivel) return `${desc}: ${valor} % (en verde).`;
  return `${desc}: ${valor} % — umbral de ${ETIQUETAS[nivel]} alcanzado (≥ ${umbral} %).`;
}

/** Evalúa las métricas de proporción fija contra su cuota. */
export function evaluarMetricas(
  m: Metricas,
  cuotaRespaldos: number,
): Evaluacion[] {
  const entradas = [
    { metrica: "disco", pct: m.discoPct },
    { metrica: "ram", pct: m.ramPct },
    {
      metrica: "respaldos",
      pct: cuotaRespaldos > 0 ? (m.respaldosMb / cuotaRespaldos) * 100 : 0,
    },
    { metrica: "egress", pct: (m.egressGb / CUOTA_EGRESS_GB) * 100 },
  ];
  return entradas.map(({ metrica, pct }) => {
    const valor = Math.round(pct);
    const nivel = nivelDe(valor);
    const umbral = nivel ? UMBRALES[nivel] : UMBRALES.aviso;
    return { metrica, nivel, valor, umbral, mensaje: mensajeDe(metrica, nivel, valor, umbral) };
  });
}

/**
 * CPU media de la ventana o null si la ventana aún no está completa (el
 * guardián solo juzga la ociosidad con 7 días de muestras).
 */
export function mediaCpu(muestras: number[]): number | null {
  if (muestras.length < MUESTRA_OCIOSIDAD) return null;
  const suma = muestras.reduce((acc, v) => acc + v, 0);
  return Math.round(suma / muestras.length);
}

/**
 * ¿Debe cerrarse un evento abierto? Con holgura para no oscilar: los de
 * proporción se cierran 5 puntos por debajo de su umbral; la ociosidad
 * (peligro invertido: por debajo del umbral) se cierra 5 puntos por encima.
 */
export function debeCerrar(
  metrica: string,
  valor: number,
  umbralAbierto: number,
): boolean {
  if (metrica === "ociosidad") return valor >= umbralAbierto + HOLGURA;
  return valor <= umbralAbierto - HOLGURA;
}

/** Evalúa la ociosidad con las últimas instantáneas (null si falta ventana). */
async function evaluarOciosidad(): Promise<Evaluacion | null> {
  const filas = await db
    .select({ datos: systemMetrics.datos })
    .from(systemMetrics)
    .orderBy(desc(systemMetrics.tomadoEn))
    .limit(MUESTRA_OCIOSIDAD);

  const muestras = filas
    .map((f) => Number((f.datos as { cpuPct?: unknown }).cpuPct))
    .filter((v) => Number.isFinite(v));
  const media = mediaCpu(muestras);
  if (media === null) return null;

  const nivel = media < UMBRAL_OCIOSIDAD_PCT ? "aviso" : null;
  return {
    metrica: "ociosidad",
    nivel,
    valor: media,
    umbral: UMBRAL_OCIOSIDAD_PCT,
    mensaje: mensajeDe("ociosidad", nivel, media, UMBRAL_OCIOSIDAD_PCT),
  };
}

/**
 * Destinatarios de los avisos: `GUARDIAN_EMAILS` (separados por coma) si
 * está definido; en caso contrario, todos los admins activos.
 */
async function destinatariosAviso(): Promise<string[]> {
  const configurado = process.env.GUARDIAN_EMAILS;
  if (configurado) {
    return configurado
      .split(",")
      .map((d) => d.trim())
      .filter((d) => d.length > 0);
  }
  const filas = await db
    .select({ email: admins.email })
    .from(admins)
    .where(and(eq(admins.rol, "admin"), eq(admins.estado, "activo")));
  return filas.map((f) => f.email);
}

/** Envía el aviso por outbox a los destinatarios configurados. */
async function notificarAdmins(ev: Evaluacion): Promise<number> {
  if (!ev.nivel) return 0;
  const destinos = await destinatariosAviso();
  for (const email of destinos) {
    await enviarCorreo({
      destinatario: email,
      asunto: `${ASUNTO_GUARDIAN}: ${ETIQUETAS[ev.nivel]} en ${ev.metrica}`,
      cuerpoHtml: plantillaGuardian(
        ev.nivel,
        ev.metrica,
        ev.valor,
        ev.umbral,
        ev.mensaje,
      ),
    });
  }
  return destinos.length;
}

export interface Purga {
  metricas: number;
  eventos: number;
  correos: number;
  auditoria: number;
}

/**
 * Limpieza segura: solo datos ya caducados (retención 30/180 días). Se
 * ejecuta en cada pasada; lo que aún no venció jamás se toca.
 */
export async function purgarCaducados(): Promise<Purga> {
  const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000);

  const metricas = await db
    .delete(systemMetrics)
    .where(lt(systemMetrics.tomadoEn, hace(RETENCION_METRICAS_DIAS)))
    .returning({ id: systemMetrics.id });
  const eventos = await db
    .delete(guardianEvents)
    .where(
      and(
        isNotNull(guardianEvents.resueltoEn),
        lt(guardianEvents.resueltoEn, hace(RETENCION_EVENTOS_DIAS)),
      ),
    )
    .returning({ id: guardianEvents.id });
  const correos = await db
    .delete(emails)
    .where(lt(emails.creadoEn, hace(RETENCION_CORREOS_DIAS)))
    .returning({ id: emails.id });
  const auditoria = await db
    .delete(auditLog)
    .where(lt(auditLog.creadoEn, hace(RETENCION_AUDITORIA_DIAS)))
    .returning({ id: auditLog.id });

  return {
    metricas: metricas.length,
    eventos: eventos.length,
    correos: correos.length,
    auditoria: auditoria.length,
  };
}

export type AccionEvento =
  | "abierto"
  | "actualizado"
  | "resuelto"
  | "sin_cambio";

export interface Accion {
  metrica: string;
  accion: AccionEvento;
  nivel: Nivel | null;
  correo: boolean;
}

export interface ResultadoGuardian {
  instantaneaId: number;
  acciones: Accion[];
  correos: number;
  purga: Purga;
}

/**
 * Guarda la instantánea, evalúa los umbrales, mantiene un único evento
 * abierto por métrica (con histéresis), notifica al abrir/escalar niveles
 * altos y purga lo caducado.
 */
export async function procesarMetricas(crudo: unknown): Promise<ResultadoGuardian> {
  const m = metricasSchema.parse(crudo);
  // La BD la mide la API (tiene la conexión): el recolector solo mide host.
  const filasBd = await db.execute(
    sql`select pg_database_size(current_database()) as bytes`,
  );
  const bdMb = Math.round(Number(filasBd.rows[0]?.bytes ?? 0) / 1_048_576);

  const [instantanea] = await db
    .insert(systemMetrics)
    .values({ datos: { ...m, bdMb } })
    .returning({ id: systemMetrics.id });

  const evaluaciones = evaluarMetricas(m, cuotaRespaldosMb());
  const ociosidad = await evaluarOciosidad();
  if (ociosidad) evaluaciones.push(ociosidad);

  const abiertos = await db
    .select()
    .from(guardianEvents)
    .where(isNull(guardianEvents.resueltoEn));
  const porMetrica = new Map(abiertos.map((e) => [e.metrica, e]));

  const acciones: Accion[] = [];
  let correos = 0;

  for (const ev of evaluaciones) {
    const abierto = porMetrica.get(ev.metrica);

    // En verde: cerrar con holgura (o mantener en el margen de seguridad).
    if (ev.nivel === null) {
      if (!abierto) continue;
      if (!debeCerrar(ev.metrica, ev.valor, abierto.umbral)) {
        acciones.push({
          metrica: ev.metrica,
          accion: "sin_cambio",
          nivel: abierto.nivel as Nivel,
          correo: false,
        });
        continue;
      }
      await db
        .update(guardianEvents)
        .set({ resueltoEn: new Date() })
        .where(eq(guardianEvents.id, abierto.id));
      acciones.push({
        metrica: ev.metrica,
        accion: "resuelto",
        nivel: null,
        correo: false,
      });
      continue;
    }

    if (!abierto) {
      await db.insert(guardianEvents).values({
        metrica: ev.metrica,
        nivel: ev.nivel,
        valor: ev.valor,
        umbral: ev.umbral,
        mensaje: ev.mensaje,
      });
      const alto = NIVEL_ORDEN[ev.nivel] >= NIVEL_ORDEN.advertencia;
      if (alto) correos += await notificarAdmins(ev);
      acciones.push({
        metrica: ev.metrica,
        accion: "abierto",
        nivel: ev.nivel,
        correo: alto,
      });
      continue;
    }

    if (abierto.nivel !== ev.nivel) {
      // El nivel cambia en el sitio: no se pierde la fecha de primera detección.
      await db
        .update(guardianEvents)
        .set({
          nivel: ev.nivel,
          valor: ev.valor,
          umbral: ev.umbral,
          mensaje: ev.mensaje,
        })
        .where(eq(guardianEvents.id, abierto.id));
      const escala =
        NIVEL_ORDEN[ev.nivel] > NIVEL_ORDEN[abierto.nivel as Nivel] &&
        NIVEL_ORDEN[ev.nivel] >= NIVEL_ORDEN.advertencia;
      if (escala) correos += await notificarAdmins(ev);
      acciones.push({
        metrica: ev.metrica,
        accion: "actualizado",
        nivel: ev.nivel,
        correo: escala,
      });
      continue;
    }

    // Mismo nivel: solo se refresca el valor y el mensaje.
    await db
      .update(guardianEvents)
      .set({ valor: ev.valor, mensaje: ev.mensaje })
      .where(eq(guardianEvents.id, abierto.id));
    acciones.push({
      metrica: ev.metrica,
      accion: "sin_cambio",
      nivel: ev.nivel,
      correo: false,
    });
  }

  // Eventos abiertos de métricas ya no evaluadas (p. ej. la ventana de
  // ociosidad quedó incompleta tras una purga): se cierran, no se dejan
  // huérfanos.
  for (const [metrica, abierto] of porMetrica) {
    if (evaluaciones.some((e) => e.metrica === metrica)) continue;
    await db
      .update(guardianEvents)
      .set({ resueltoEn: new Date() })
      .where(eq(guardianEvents.id, abierto.id));
    acciones.push({ metrica, accion: "resuelto", nivel: null, correo: false });
  }

  const purga = await purgarCaducados();

  return {
    instantaneaId: instantanea!.id,
    acciones,
    correos,
    purga,
  };
}
