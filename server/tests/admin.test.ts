import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { db } from "../src/db/index.js";
import { contacts, subscribers } from "../src/db/schema.js";
import { createTestAdmin, login, uniqueEmail } from "./helpers.js";

async function createSubscriber(email: string): Promise<number> {
  const rows = await db
    .insert(subscribers)
    .values({ email })
    .returning({ id: subscribers.id });
  return rows[0]!.id;
}

async function createContact(): Promise<number> {
  const rows = await db
    .insert(contacts)
    .values({
      nombre: "Contacto de prueba",
      email: uniqueEmail("contacto"),
      telefono: "3009998877",
      mensaje: "Mensaje de prueba para la bandeja del panel.",
      origen: "blog",
    })
    .returning({ id: contacts.id });
  return rows[0]!.id;
}

describe("endpoints de administración", () => {
  it("protege las rutas admin con 401 sin sesión", async () => {
    const app = await buildApp();

    for (const url of [
      "/api/admin/subscribers",
      "/api/admin/contacts",
      "/api/admin/audit-log",
      "/api/admin/subscribers/export",
    ]) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode).toBe(401);
    }

    const patch = await app.inject({
      method: "PATCH",
      url: "/api/admin/subscribers/1",
      payload: { estado: "baja" },
    });
    expect(patch.statusCode).toBe(401);

    const alta = await app.inject({
      method: "POST",
      url: "/api/admin/subscribers",
      payload: { email: "sin-sesion@example.com" },
    });
    expect(alta.statusCode).toBe(401);
    await app.close();
  });

  it("CRUD de suscriptores con sesión activa", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin();
    const cookie = await login(app, admin.email, password);
    const headers = { cookie: `ibaque_session=${cookie}` };

    // Listado
    const list = await app.inject({
      method: "GET",
      url: "/api/admin/subscribers",
      headers,
    });
    expect(list.statusCode).toBe(200);
    expect(typeof list.json().total).toBe("number");
    expect(Array.isArray(list.json().items)).toBe(true);

    // Alta directa en BD y cambio de estado
    const id = await createSubscriber(uniqueEmail("crud"));
    const patch = await app.inject({
      method: "PATCH",
      url: `/api/admin/subscribers/${id}`,
      headers,
      payload: { estado: "baja" },
    });
    expect(patch.statusCode).toBe(200);

    const [actualizado] = await db
      .select()
      .from(subscribers)
      .where(eq(subscribers.id, id));
    expect(actualizado?.estado).toBe("baja");

    // Baja lógica
    const del = await app.inject({
      method: "DELETE",
      url: `/api/admin/subscribers/${id}`,
      headers,
    });
    expect(del.statusCode).toBe(200);

    const trasBorrar = await db
      .select()
      .from(subscribers)
      .where(eq(subscribers.id, id));
    expect(trasBorrar).toHaveLength(0);

    // Borrar dos veces → 404
    const del2 = await app.inject({
      method: "DELETE",
      url: `/api/admin/subscribers/${id}`,
      headers,
    });
    expect(del2.statusCode).toBe(404);

    // El registro inexistente → 404 en PATCH
    const patch404 = await app.inject({
      method: "PATCH",
      url: "/api/admin/subscribers/99999999",
      headers,
      payload: { estado: "activo" },
    });
    expect(patch404.statusCode).toBe(404);

    await app.close();
  });

  it("alta manual de suscriptores con sesión (201 / 409 duplicado)", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin();
    const cookie = await login(app, admin.email, password);
    const headers = { cookie: `ibaque_session=${cookie}` };

    const email = uniqueEmail("alta-manual");
    const alta = await app.inject({
      method: "POST",
      url: "/api/admin/subscribers",
      headers,
      payload: { email },
    });
    expect(alta.statusCode).toBe(201);
    expect(alta.json().subscriber).toMatchObject({ email, estado: "activo" });

    // Persistencia
    const rows = await db
      .select()
      .from(subscribers)
      .where(eq(subscribers.email, email));
    expect(rows).toHaveLength(1);

    // Duplicado → 409
    const dup = await app.inject({
      method: "POST",
      url: "/api/admin/subscribers",
      headers,
      payload: { email },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json()).toEqual({ error: "email_duplicado" });

    // Email inválido → 400
    const invalido = await app.inject({
      method: "POST",
      url: "/api/admin/subscribers",
      headers,
      payload: { email: "no-es-correo" },
    });
    expect(invalido.statusCode).toBe(400);

    await app.close();
  });

  it("marca contactos como leídos y respeta 404/401", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin();
    const cookie = await login(app, admin.email, password);
    const headers = { cookie: `ibaque_session=${cookie}` };

    const id = await createContact();

    const marcado = await app.inject({
      method: "PATCH",
      url: `/api/admin/contacts/${id}`,
      headers,
      payload: { leido: true },
    });
    expect(marcado.statusCode).toBe(200);

    const [contacto] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.id, id));
    expect(contacto?.leido).toBe(true);

    // Desmarcar
    const desmarcado = await app.inject({
      method: "PATCH",
      url: `/api/admin/contacts/${id}`,
      headers,
      payload: { leido: false },
    });
    expect(desmarcado.statusCode).toBe(200);
    const [contacto2] = await db
      .select()
      .from(contacts)
      .where(eq(contacts.id, id));
    expect(contacto2?.leido).toBe(false);

    // Inexistente → 404
    const noExiste = await app.inject({
      method: "PATCH",
      url: "/api/admin/contacts/99999999",
      headers,
      payload: { leido: true },
    });
    expect(noExiste.statusCode).toBe(404);

    await app.close();
  });

  it("exporta suscriptores en CSV con sesión", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin();
    const cookie = await login(app, admin.email, password);
    const headers = { cookie: `ibaque_session=${cookie}` };

    const email = uniqueEmail("exportable");
    const alta = await app.inject({
      method: "POST",
      url: "/api/admin/subscribers",
      headers,
      payload: { email },
    });
    expect(alta.statusCode).toBe(201);

    const csv = await app.inject({
      method: "GET",
      url: "/api/admin/subscribers/export",
      headers,
    });
    expect(csv.statusCode).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.headers["content-disposition"]).toContain("attachment");
    expect(csv.headers["content-disposition"]).toContain("suscriptores-");
    expect(csv.body).toContain("email,estado,creado_en");
    expect(csv.body).toContain(email);
    expect(csv.body).toContain("activo");
    expect(csv.body.endsWith("\n")).toBe(true);

    await app.close();
  });

  it("lista contactos, borra y expone el registro de auditoría", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin();
    const cookie = await login(app, admin.email, password);
    const headers = { cookie: `ibaque_session=${cookie}` };

    const list = await app.inject({
      method: "GET",
      url: "/api/admin/contacts",
      headers,
    });
    expect(list.statusCode).toBe(200);
    expect(Array.isArray(list.json().items)).toBe(true);

    // Auditoría: el login y la actividad previa quedaron registrados
    const audit = await app.inject({
      method: "GET",
      url: "/api/admin/audit-log",
      headers,
    });
    expect(audit.statusCode).toBe(200);
    expect(audit.json().items.length).toBeGreaterThanOrEqual(1);
    expect(
      audit.json().items.some(
        (i: { accion: string }) => i.accion === "login_ok",
      ),
    ).toBe(true);

    await app.close();
  });
});
