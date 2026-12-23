import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { db } from "../src/db/index.js";
import { subscribers } from "../src/db/schema.js";
import { uniqueEmail } from "./helpers.js";

describe("POST /api/subscribe", () => {
  it("da de alta una suscripción válida (201)", async () => {
    const app = await buildApp();
    const email = uniqueEmail("suscriptor");

    const res = await app.inject({
      method: "POST",
      url: "/api/subscribe",
      payload: { email },
    });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ ok: true });

    const rows = await db
      .select()
      .from(subscribers)
      .where(eq(subscribers.email, email));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.estado).toBe("activo");
    await app.close();
  });

  it("es idempotente ante el mismo correo (duplicado → 200)", async () => {
    const app = await buildApp();
    const email = uniqueEmail("duplicado");

    const primera = await app.inject({
      method: "POST",
      url: "/api/subscribe",
      payload: { email },
    });
    expect(primera.statusCode).toBe(201);

    const segunda = await app.inject({
      method: "POST",
      url: "/api/subscribe",
      payload: { email },
    });
    expect(segunda.statusCode).toBe(200);
    expect(segunda.json()).toMatchObject({ ok: true, duplicado: true });

    const rows = await db
      .select()
      .from(subscribers)
      .where(eq(subscribers.email, email));
    expect(rows).toHaveLength(1);
    await app.close();
  });

  it("el cebo anti-bots devuelve éxito simulado sin persistir", async () => {
    const app = await buildApp();
    const email = uniqueEmail("bot");

    const res = await app.inject({
      method: "POST",
      url: "/api/subscribe",
      payload: { email, website: "http://spam.example.com" },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });

    const rows = await db
      .select()
      .from(subscribers)
      .where(eq(subscribers.email, email));
    expect(rows).toHaveLength(0);
    await app.close();
  });

  it("rechaza un correo inválido con 400", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/subscribe",
      payload: { email: "correo-falso" },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("validacion_fallida");
    await app.close();
  });
});

describe("GET /api/subscribe/baja", () => {
  /** Suscriptor nuevo con token de baja (32 hex, como el servicio). */
  async function suscriptorConToken(): Promise<string> {
    const token = randomUUID().replace(/-/g, "");
    const email = uniqueEmail("baja");
    await db.insert(subscribers).values({ email, tokenBaja: token });
    return token;
  }

  it("marca la baja y responde una página HTML (200)", async () => {
    const app = await buildApp();
    const token = await suscriptorConToken();

    const res = await app.inject({
      method: "GET",
      url: `/api/subscribe/baja?token=${token}`,
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/html");
    expect(res.body).toContain("Baja confirmada");
    const rows = await db
      .select()
      .from(subscribers)
      .where(eq(subscribers.tokenBaja, token));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.estado).toBe("baja");
    await app.close();
  });

  it("token desconocido o mal formado → 404 sin tocar al suscriptor", async () => {
    const app = await buildApp();
    const token = await suscriptorConToken();

    const ajeno = await app.inject({
      method: "GET",
      url: `/api/subscribe/baja?token=${"0".repeat(32)}`,
    });
    expect(ajeno.statusCode).toBe(404);
    expect(ajeno.body).toContain("no válido");

    const basura = await app.inject({
      method: "GET",
      url: "/api/subscribe/baja?token=xyz",
    });
    expect(basura.statusCode).toBe(404);

    const rows = await db
      .select()
      .from(subscribers)
      .where(eq(subscribers.tokenBaja, token));
    expect(rows[0]?.estado).toBe("activo");
    await app.close();
  });

  it("es idempotente: repetir la baja vuelve a responder 200", async () => {
    const app = await buildApp();
    const token = await suscriptorConToken();

    const primera = await app.inject({
      method: "GET",
      url: `/api/subscribe/baja?token=${token}`,
    });
    const segunda = await app.inject({
      method: "GET",
      url: `/api/subscribe/baja?token=${token}`,
    });

    expect(primera.statusCode).toBe(200);
    expect(segunda.statusCode).toBe(200);
    await app.close();
  });
});
