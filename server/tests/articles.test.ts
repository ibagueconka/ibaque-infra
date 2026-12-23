import { randomUUID } from "node:crypto";
import { eq, like } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { db } from "../src/db/index.js";
import { articleStats, comments } from "../src/db/schema.js";
import { setModeracionComentarios } from "../src/services/settings.js";
import { createTestAdmin, login } from "./helpers.js";

const PREFIJO = "fase45";

function slugUnico(): string {
  return `${PREFIJO}-${randomUUID().slice(0, 8)}`;
}

afterAll(async () => {
  // Restablece el modo por defecto y limpia los datos de este archivo.
  await setModeracionComentarios("directa");
  await db
    .delete(articleStats)
    .where(like(articleStats.articleSlug, `${PREFIJO}-%`));
  await db
    .delete(comments)
    .where(like(comments.articleSlug, `${PREFIJO}-%`));
});

describe("métricas de artículos (Fase 4.5)", () => {
  it("stats de un artículo desconocido devuelve ceros", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "GET",
      url: `/api/articles/${slugUnico()}/stats`,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      visitas: 0,
      lecturas: 0,
      likes: 0,
      comentarios: 0,
      valoracion: 0,
      votos: 0,
    });
    await app.close();
  });

  it("view, read y like incrementan sus contadores", async () => {
    const app = await buildApp();
    const slug = slugUnico();

    const view1 = await app.inject({
      method: "POST",
      url: `/api/articles/${slug}/view`,
    });
    expect(view1.statusCode).toBe(201);
    await app.inject({ method: "POST", url: `/api/articles/${slug}/view` });
    await app.inject({ method: "POST", url: `/api/articles/${slug}/read` });

    const like1 = await app.inject({
      method: "POST",
      url: `/api/articles/${slug}/like`,
    });
    expect(like1.statusCode).toBe(201);
    expect(like1.json().likes).toBe(1);

    const like2 = await app.inject({
      method: "POST",
      url: `/api/articles/${slug}/like`,
    });
    expect(like2.json().likes).toBe(2);

    const stats = await app.inject({
      method: "GET",
      url: `/api/articles/${slug}/stats`,
    });
    expect(stats.json()).toMatchObject({
      visitas: 2,
      lecturas: 1,
      likes: 2,
      comentarios: 0,
      valoracion: 0,
      votos: 0,
    });
    await app.close();
  });

  it("rechaza un slug inválido con 400", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "GET",
      url: "/api/articles/MAYUSCULAS%20y%20espacio/stats",
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("validacion_fallida");
    await app.close();
  });
});

describe("valoraciones en estrellas (Fase 4.6)", () => {
  it("acumula votos y devuelve el promedio en rate y stats", async () => {
    const app = await buildApp();
    const slug = slugUnico();

    const r1 = await app.inject({
      method: "POST",
      url: `/api/articles/${slug}/rate`,
      payload: { rating: 5 },
    });
    expect(r1.statusCode).toBe(201);
    expect(r1.json()).toEqual({ ok: true, valoracion: 5, votos: 1 });

    const r2 = await app.inject({
      method: "POST",
      url: `/api/articles/${slug}/rate`,
      payload: { rating: 4 },
    });
    expect(r2.json()).toEqual({ ok: true, valoracion: 4.5, votos: 2 });

    const r3 = await app.inject({
      method: "POST",
      url: `/api/articles/${slug}/rate`,
      payload: { rating: 3 },
    });
    expect(r3.json()).toEqual({ ok: true, valoracion: 4, votos: 3 });

    const stats = await app.inject({
      method: "GET",
      url: `/api/articles/${slug}/stats`,
    });
    expect(stats.json()).toMatchObject({ valoracion: 4, votos: 3 });
    await app.close();
  });

  it("rechaza valores fuera de 1–5 o no enteros con 400", async () => {
    const app = await buildApp();
    const slug = slugUnico();

    for (const rating of [0, 6, 3.5, "cuatro", null]) {
      const res = await app.inject({
        method: "POST",
        url: `/api/articles/${slug}/rate`,
        payload: { rating },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe("validacion_fallida");
    }

    // Nada de lo anterior debe haberse contabilizado.
    const stats = await app.inject({
      method: "GET",
      url: `/api/articles/${slug}/stats`,
    });
    expect(stats.json()).toMatchObject({ valoracion: 0, votos: 0 });
    await app.close();
  });

  it("un artículo desconocido rateado crea la fila con promedio inicial", async () => {
    const app = await buildApp();
    const slug = slugUnico();

    const res = await app.inject({
      method: "POST",
      url: `/api/articles/${slug}/rate`,
      payload: { rating: 1 },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ valoracion: 1, votos: 1 });

    const filas = await db
      .select()
      .from(articleStats)
      .where(eq(articleStats.articleSlug, slug));
    expect(filas).toHaveLength(1);
    expect(filas[0]?.estrellasSuma).toBe(1);
    expect(filas[0]?.estrellasVotos).toBe(1);
    await app.close();
  });
});

describe("comentarios públicos (modo directa por defecto)", () => {
  it("publica al instante y aparece en el listado sin exponer el correo", async () => {
    const app = await buildApp();
    const slug = slugUnico();
    await setModeracionComentarios("directa");

    const crear = await app.inject({
      method: "POST",
      url: `/api/articles/${slug}/comments`,
      payload: {
        nombre: "Lectora de Prueba",
        email: "LECTORA@Example.com",
        mensaje: "Un comentario de prueba bien largo.",
      },
    });
    expect(crear.statusCode).toBe(201);
    expect(crear.json()).toMatchObject({ ok: true, estado: "aprobado" });

    const lista = await app.inject({
      method: "GET",
      url: `/api/articles/${slug}/comments`,
    });
    expect(lista.statusCode).toBe(200);
    const body = lista.json();
    expect(body.total).toBe(1);
    expect(body.items[0]).toMatchObject({
      nombre: "Lectora de Prueba",
      mensaje: "Un comentario de prueba bien largo.",
    });
    expect(body.items[0]).not.toHaveProperty("email");

    const filas = await db
      .select()
      .from(comments)
      .where(eq(comments.articleSlug, slug));
    expect(filas).toHaveLength(1);
    expect(filas[0]?.email).toBe("lectora@example.com");
    await app.close();
  });

  it("el cebo anti-bots devuelve éxito simulado sin persistir", async () => {
    const app = await buildApp();
    const slug = slugUnico();

    const res = await app.inject({
      method: "POST",
      url: `/api/articles/${slug}/comments`,
      payload: {
        nombre: "Bot",
        email: "bot@example.com",
        mensaje: "spam spam spam",
        website: "http://spam.example.com",
      },
    });

    expect(res.statusCode).toBe(200);
    const filas = await db
      .select()
      .from(comments)
      .where(eq(comments.articleSlug, slug));
    expect(filas).toHaveLength(0);
    await app.close();
  });

  it("valida los campos del formulario con 400", async () => {
    const app = await buildApp();
    const slug = slugUnico();

    const sinCorreo = await app.inject({
      method: "POST",
      url: `/api/articles/${slug}/comments`,
      payload: { nombre: "Persona Válida", email: "no-es-correo" },
    });
    expect(sinCorreo.statusCode).toBe(400);

    const mensajeCorto = await app.inject({
      method: "POST",
      url: `/api/articles/${slug}/comments`,
      payload: {
        nombre: "Persona Válida",
        email: "valida@example.com",
        mensaje: "hi",
      },
    });
    expect(mensajeCorto.statusCode).toBe(400);
    await app.close();
  });
});

describe("conmutador de moderación (aprobación previa)", () => {
  it("con modo aprobación el comentario espera al admin (aprobar/borrar)", async () => {
    const app = await buildApp();
    const slug = slugUnico();
    const { admin, password } = await createTestAdmin("moderador");
    const cookie = await login(app, admin.email, password);
    const headers = { cookie: `ibaque_session=${cookie}` };

    // Activar el modo aprobación desde el panel (API admin).
    const put = await app.inject({
      method: "PUT",
      url: "/api/admin/settings/comments",
      headers,
      payload: { moderacion: "aprobacion" },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toEqual({ ok: true, moderacion: "aprobacion" });

    // El lector publica: queda pendiente y NO se ve en la API pública.
    const crear = await app.inject({
      method: "POST",
      url: `/api/articles/${slug}/comments`,
      payload: {
        nombre: "Lector Pendiente",
        email: "pendiente@example.com",
        mensaje: "Comentario bajo revisión.",
      },
    });
    expect(crear.statusCode).toBe(201);
    expect(crear.json().estado).toBe("pendiente");

    const publica = await app.inject({
      method: "GET",
      url: `/api/articles/${slug}/comments`,
    });
    expect(publica.json().total).toBe(0);

    // El admin lo ve en la cola de pendientes y lo aprueba.
    const lista = await app.inject({
      method: "GET",
      url: "/api/admin/comments?estado=pendiente",
      headers,
    });
    expect(lista.statusCode).toBe(200);
    const mio = lista
      .json()
      .items.find((c: { articleSlug: string }) => c.articleSlug === slug);
    expect(mio).toBeTruthy();

    const aprobar = await app.inject({
      method: "PATCH",
      url: `/api/admin/comments/${mio.id}`,
      headers,
      payload: { estado: "aprobado" },
    });
    expect(aprobar.statusCode).toBe(200);

    const ahora = await app.inject({
      method: "GET",
      url: `/api/articles/${slug}/comments`,
    });
    expect(ahora.json().total).toBe(1);

    const stats = await app.inject({
      method: "GET",
      url: `/api/articles/${slug}/stats`,
    });
    expect(stats.json().comentarios).toBe(1);

    // Borrarlo lo saca del listado público.
    const borrar = await app.inject({
      method: "DELETE",
      url: `/api/admin/comments/${mio.id}`,
      headers,
    });
    expect(borrar.statusCode).toBe(200);
    const trasBorrar = await app.inject({
      method: "GET",
      url: `/api/articles/${slug}/comments`,
    });
    expect(trasBorrar.json().total).toBe(0);

    // El ajuste persiste.
    const get = await app.inject({
      method: "GET",
      url: "/api/admin/settings/comments",
      headers,
    });
    expect(get.json()).toEqual({ moderacion: "aprobacion" });
    await app.close();
  });

  it("los endpoints admin nuevos exigen sesión (401)", async () => {
    const app = await buildApp();

    for (const url of [
      "/api/admin/comments",
      "/api/admin/articles-stats",
      "/api/admin/settings/comments",
    ]) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode).toBe(401);
    }

    const put = await app.inject({
      method: "PUT",
      url: "/api/admin/settings/comments",
      payload: { moderacion: "directa" },
    });
    expect(put.statusCode).toBe(401);
    await app.close();
  });

  it("articles-stats con sesión lista los artículos", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("stats");
    const cookie = await login(app, admin.email, password);

    const res = await app.inject({
      method: "GET",
      url: "/api/admin/articles-stats",
      headers: { cookie: `ibaque_session=${cookie}` },
    });
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.json().items)).toBe(true);
    await app.close();
  });
});
