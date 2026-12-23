import { and, eq, isNull, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db/index.js";
import {
  auditLog,
  emails,
  guardianEvents,
  systemMetrics,
} from "../src/db/schema.js";
import {
  CUOTA_EGRESS_GB,
  HOLGURA,
  MUESTRA_OCIOSIDAD,
  UMBRALES,
  debeCerrar,
  evaluarMetricas,
  mediaCpu,
  metricasSchema,
  nivelDe,
  procesarMetricas,
  purgarCaducados,
} from "../src/services/guardian.js";
import { buildApp } from "../src/app.js";
import { createTestAdmin, login } from "./helpers.js";

const sanas = {
  discoPct: 30,
  ramPct: 40,
  cpuPct: 10,
  respaldosMb: 100,
  logsMb: 5,
  bdMb: 20,
  egressGb: 1,
};

const eventosAbiertos = () =>
  db
    .select()
    .from(guardianEvents)
    .where(isNull(guardianEvents.resueltoEn));

const cuentaCorreos = (destinatario: string) =>
  db
    .select({ n: sql<number>`count(*)::int` })
    .from(emails)
    .where(eq(emails.destinatario, destinatario))
    .then((r) => r[0]!.n);

describe("umbrales del guardián (funciones puras)", () => {
  it("clasifica 70/85/95 como aviso/advertencia/crítico", () => {
    expect(nivelDe(0)).toBeNull();
    expect(nivelDe(69)).toBeNull();
    expect(nivelDe(70)).toBe("aviso");
    expect(nivelDe(84)).toBe("aviso");
    expect(nivelDe(85)).toBe("advertencia");
    expect(nivelDe(94)).toBe("advertencia");
    expect(nivelDe(95)).toBe("critico");
    expect(nivelDe(100)).toBe("critico");
  });

  it("evalúa cada métrica contra su propia cuota", () => {
    const [disco, ram, respaldos, egress] = evaluarMetricas(
      { ...sanas, discoPct: 96, respaldosMb: 9000, egressGb: 7500 },
      10000,
    );

    expect(disco).toMatchObject({ metrica: "disco", nivel: "critico", valor: 96 });
    expect(ram!.nivel).toBeNull();
    // 9000 MB de 10 000 → 90 % → advertencia.
    expect(respaldos).toMatchObject({ nivel: "advertencia", valor: 90 });
    // 7500 GB de 10 240 → 73 % → aviso.
    expect(egress).toMatchObject({ nivel: "aviso", valor: 73 });
    expect(CUOTA_EGRESS_GB).toBe(10240);
  });

  it("redondea al entero antes de juzgar el umbral", () => {
    const [, , respaldos] = evaluarMetricas(
      { ...sanas, respaldosMb: 8460 },
      10000,
    );
    // 84,6 % → 85 % → ya es advertencia.
    expect(respaldos).toMatchObject({ valor: 85, nivel: "advertencia" });
  });

  it("la media de CPU exige la ventana completa de 168 muestras", () => {
    expect(mediaCpu(Array(167).fill(5))).toBeNull();
    expect(mediaCpu(Array(MUESTRA_OCIOSIDAD).fill(5))).toBe(5);
    expect(mediaCpu([...Array(MUESTRA_OCIOSIDAD - 1).fill(10), 30])).toBe(10);
    expect(MUESTRA_OCIOSIDAD).toBe(168);
  });

  it("cierra con holgura: 5 puntos por debajo (y 5 por encima en ociosidad)", () => {
    expect(debeCerrar("disco", UMBRALES.aviso - HOLGURA, UMBRALES.aviso)).toBe(
      true,
    );
    expect(debeCerrar("disco", UMBRALES.aviso - HOLGURA + 1, UMBRALES.aviso)).toBe(
      false,
    );
    expect(debeCerrar("ociosidad", 25, 20)).toBe(true);
    expect(debeCerrar("ociosidad", 24, 20)).toBe(false);
  });

  it("rechaza métricas fuera de rango o ausentes", () => {
    expect(metricasSchema.safeParse({ ...sanas, discoPct: 101 }).success).toBe(
      false,
    );
    expect(metricasSchema.safeParse({ discoPct: 10 }).success).toBe(false);
  });
});

describe("procesarMetricas (base de datos)", () => {
  let admin: { email: string };

  beforeEach(async () => {
    await db.delete(guardianEvents);
    await db.delete(systemMetrics);
    admin = (await createTestAdmin("guardian")).admin;
    // Los avisos se dirigen solo a este admin: la BD de desarrollo acumula
    // admins de pruebas de otros archivos que no deben recibir nada.
    process.env.GUARDIAN_EMAILS = admin.email;
  });

  afterEach(() => {
    delete process.env.GUARDIAN_EMAILS;
  });

  it("abre evento crítico, notifica a los admins y no repite en la siguiente pasada", async () => {
    const r1 = await procesarMetricas({ ...sanas, discoPct: 96 });
    expect(r1.acciones).toContainEqual({
      metrica: "disco",
      accion: "abierto",
      nivel: "critico",
      correo: true,
    });
    expect(r1.correos).toBe(1);
    expect(await cuentaCorreos(admin.email)).toBe(1);

    const r2 = await procesarMetricas({ ...sanas, discoPct: 96 });
    expect(r2.acciones).toContainEqual({
      metrica: "disco",
      accion: "sin_cambio",
      nivel: "critico",
      correo: false,
    });
    expect(r2.correos).toBe(0);
    expect((await eventosAbiertos()).length).toBe(1);
    expect(await cuentaCorreos(admin.email)).toBe(1);
  });

  it("un aviso (70 %) abre evento pero no manda correo; escalar a advertencia sí", async () => {
    const r1 = await procesarMetricas({ ...sanas, discoPct: 72 });
    expect(r1.acciones).toContainEqual({
      metrica: "disco",
      accion: "abierto",
      nivel: "aviso",
      correo: false,
    });
    expect(r1.correos).toBe(0);
    expect(await cuentaCorreos(admin.email)).toBe(0);

    const r2 = await procesarMetricas({ ...sanas, discoPct: 90 });
    expect(r2.acciones).toContainEqual({
      metrica: "disco",
      accion: "actualizado",
      nivel: "advertencia",
      correo: true,
    });
    expect(r2.correos).toBe(1);
    expect(await cuentaCorreos(admin.email)).toBe(1);
    expect((await eventosAbiertos()).length).toBe(1);
  });

  it("mantiene el evento en el margen de seguridad y lo cierra al bajar de holgura", async () => {
    await procesarMetricas({ ...sanas, discoPct: 72 }); // aviso abierto

    const enMargen = await procesarMetricas({ ...sanas, discoPct: 68 });
    expect(enMargen.acciones).toContainEqual({
      metrica: "disco",
      accion: "sin_cambio",
      nivel: "aviso",
      correo: false,
    });
    expect((await eventosAbiertos()).length).toBe(1);

    const cerrado = await procesarMetricas({ ...sanas, discoPct: 64 });
    expect(cerrado.acciones).toContainEqual({
      metrica: "disco",
      accion: "resuelto",
      nivel: null,
      correo: false,
    });
    expect((await eventosAbiertos()).length).toBe(0);
  });

  it("las métricas sanas no generan acciones ni eventos", async () => {
    const r = await procesarMetricas(sanas);
    expect(r.acciones).toEqual([]);
    expect(r.correos).toBe(0);
    expect((await eventosAbiertos()).length).toBe(0);
  });

  it("abre el evento de ociosidad con la ventana completa y lo cierra al faltar muestras", async () => {
    for (let i = 0; i < MUESTRA_OCIOSIDAD; i++) {
      await db.insert(systemMetrics).values({
        datos: { ...sanas, cpuPct: 5 },
        tomadoEn: new Date(Date.now() - (MUESTRA_OCIOSIDAD - i) * 3_600_000),
      });
    }

    const r = await procesarMetricas(sanas);
    expect(r.acciones).toContainEqual({
      metrica: "ociosidad",
      accion: "abierto",
      nivel: "aviso",
      correo: false,
    });

    // La ventana se pierde (purga u otro motivo): el evento no queda huérfano.
    await db.delete(systemMetrics);
    const r2 = await procesarMetricas(sanas);
    expect(r2.acciones).toContainEqual({
      metrica: "ociosidad",
      accion: "resuelto",
      nivel: null,
      correo: false,
    });
    expect((await eventosAbiertos()).length).toBe(0);
  });

  it("purga solo lo caducado (métricas 30 d, eventos/correos/auditoría 180 d)", async () => {
    await db.insert(systemMetrics).values([
      { datos: sanas, tomadoEn: new Date(Date.now() - 40 * 86_400_000) },
      { datos: sanas },
    ]);
    await db.insert(guardianEvents).values([
      {
        metrica: "disco",
        nivel: "aviso",
        valor: 75,
        umbral: 70,
        mensaje: "viejo",
        creadoEn: new Date(Date.now() - 400 * 86_400_000),
        resueltoEn: new Date(Date.now() - 300 * 86_400_000),
      },
      {
        metrica: "ram",
        nivel: "aviso",
        valor: 75,
        umbral: 70,
        mensaje: "abierto",
        creadoEn: new Date(Date.now() - 400 * 86_400_000),
      },
    ]);
    await db.insert(emails).values({
      destinatario: "viejo@example.com",
      asunto: "Viejo",
      cuerpoHtml: "<p>Viejo</p>",
      creadoEn: new Date(Date.now() - 200 * 86_400_000),
    });
    await db.insert(auditLog).values({
      adminId: null,
      accion: "prueba",
      creadoEn: new Date(Date.now() - 200 * 86_400_000),
    });

    const purga = await purgarCaducados();
    expect(purga).toEqual({ metricas: 1, eventos: 1, correos: 1, auditoria: 1 });

    const restantes = await db
      .select()
      .from(guardianEvents)
      .where(eq(guardianEvents.metrica, "ram"));
    expect(restantes.length).toBe(1); // el evento abierto jamás se purga

    const metricasRestantes = await db
      .select()
      .from(systemMetrics)
      .where(sql`tomado_en > now() - interval '1 day'`);
    expect(metricasRestantes.length).toBeGreaterThan(0);
  });
});

describe("GET /api/admin/sistema", () => {
  it("exige sesión de administrador", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/admin/sistema" });
    expect(res.statusCode).toBe(401);
  });

  it("devuelve instantánea, eventos, umbrales y cuotas", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("sistema");
    const cookie = await login(app, admin.email, password);
    // Limpieza propia del bloque: pruebas anteriores dejan eventos abiertos.
    await db.delete(guardianEvents);
    await db.delete(systemMetrics);
    process.env.GUARDIAN_EMAILS = admin.email;
    await procesarMetricas({ ...sanas, discoPct: 88 });

    const res = await app.inject({
      method: "GET",
      url: "/api/admin/sistema",
      headers: { cookie: `ibaque_session=${cookie}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ultima?.datos).toMatchObject({ discoPct: 88 });
    expect(body.obsoleto).toBe(false);
    expect(body.abiertos).toHaveLength(1);
    expect(body.abiertos[0]).toMatchObject({
      metrica: "disco",
      nivel: "advertencia",
    });
    expect(body.umbrales).toEqual(UMBRALES);
    expect(body.cuotas.egressGb).toBe(CUOTA_EGRESS_GB);

    await db
      .delete(guardianEvents)
      .where(and(eq(guardianEvents.metrica, "disco")));
    await db.delete(systemMetrics);
    delete process.env.GUARDIAN_EMAILS;
  });
});
