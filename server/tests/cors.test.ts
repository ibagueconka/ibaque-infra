import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";

const ORIGEN_BLOG = "https://bitacora.ibaque.org";

const payloadValido = {
  nombre: "Lector CORS",
  email: "cors@example.com",
  mensaje: "Mensaje de prueba para verificar las cabeceras CORS.",
  origen: "blog" as const,
};

afterEach(() => {
  delete process.env.ALLOWED_ORIGINS;
});

describe("CORS (integración blog↔API)", () => {
  it("responde al preflight con cabeceras cuando el origen está permitido", async () => {
    process.env.ALLOWED_ORIGINS = `${ORIGEN_BLOG}, http://localhost:4321`;
    const app = await buildApp();
    const res = await app.inject({
      method: "OPTIONS",
      url: "/api/contact",
      headers: {
        origin: ORIGEN_BLOG,
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type",
      },
    });

    expect(res.statusCode).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(ORIGEN_BLOG);
    expect(String(res.headers["access-control-allow-methods"])).toContain("POST");
    expect(String(res.headers["access-control-allow-headers"])).toContain("Content-Type");
    await app.close();
  });

  it("incluye ACAO en el POST cuando el origen está permitido", async () => {
    process.env.ALLOWED_ORIGINS = "http://localhost:4321";
    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/contact",
      headers: { origin: "http://localhost:4321" },
      payload: payloadValido,
    });

    expect(res.statusCode).toBe(201);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:4321");
    await app.close();
  });

  it("no concede CORS a orígenes que no están listados", async () => {
    process.env.ALLOWED_ORIGINS = ORIGEN_BLOG;
    const app = await buildApp();
    const res = await app.inject({
      method: "OPTIONS",
      url: "/api/contact",
      headers: { origin: "https://atacante.ejemplo" },
    });

    expect(res.statusCode).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    await app.close();
  });

  it("por defecto solo admite los orígenes locales del blog", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "OPTIONS",
      url: "/api/subscribe",
      headers: { origin: "http://localhost:4321" },
    });

    expect(res.statusCode).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:4321");

    const resLejano = await app.inject({
      method: "OPTIONS",
      url: "/api/subscribe",
      headers: { origin: ORIGEN_BLOG },
    });
    expect(resLejano.headers["access-control-allow-origin"]).toBeUndefined();
    await app.close();
  });

  it("las peticiones sin Origin (servidor a servidor) siguen intactas", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/contact",
      payload: payloadValido,
    });

    expect(res.statusCode).toBe(201);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    await app.close();
  });
});
