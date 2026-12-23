import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { db } from "../src/db/index.js";
import { contacts } from "../src/db/schema.js";

const payloadValido = {
  nombre: "Lector de prueba",
  email: "lector@example.com",
  telefono: "3001234567",
  mensaje: "Quiero información sobre las actividades del taller.",
  origen: "blog" as const,
};

describe("POST /api/contact", () => {
  it("acepta un mensaje válido y lo persiste (201)", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/contact",
      payload: payloadValido,
    });

    expect(res.statusCode).toBe(201);
    expect(res.json().ok).toBe(true);

    const rows = await db
      .select()
      .from(contacts)
      .where(eq(contacts.id, res.json().id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      nombre: payloadValido.nombre,
      email: payloadValido.email,
      telefono: payloadValido.telefono,
      origen: "blog",
    });
    await app.close();
  });

  it("rechaza un correo inválido con 400", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/contact",
      payload: { ...payloadValido, email: "esto-no-es@correo" },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("validacion_fallida");
    await app.close();
  });

  it("rechaza un mensaje demasiado corto con 400", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/contact",
      payload: { ...payloadValido, mensaje: "hola" },
    });

    expect(res.statusCode).toBe(400);
    await app.close();
  });

  it("acepta el formulario sin teléfono (campo opcional)", async () => {
    const app = await buildApp();
    const { telefono: _omitido, ...sinTelefono } = payloadValido;
    const res = await app.inject({
      method: "POST",
      url: "/api/contact",
      payload: sinTelefono,
    });

    expect(res.statusCode).toBe(201);
    await app.close();
  });
});
