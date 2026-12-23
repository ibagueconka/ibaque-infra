import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { SECURITY_HEADERS } from "../src/lib/headers.js";

describe("cabeceras de seguridad (Fase 4)", () => {
  it("las respuestas 200 llevan todas las cabeceras", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/health" });

    expect(res.statusCode).toBe(200);
    for (const [clave, valor] of Object.entries(SECURITY_HEADERS)) {
      expect(res.headers[clave]).toBe(valor);
    }
    await app.close();
  });

  it("también las respuestas de error (400)", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/contact",
      payload: { nombre: "x" },
    });

    expect(res.statusCode).toBe(400);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["cache-control"]).toBe("no-store");
    await app.close();
  });

  it("y las de preflight 204, sin romper las cabeceras CORS", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "OPTIONS",
      url: "/api/contact",
      headers: { origin: "http://localhost:4321" },
    });

    expect(res.statusCode).toBe(204);
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:4321");
    await app.close();
  });

  it("no envuelve en doble cabecera el cache-control cuando la ruta lo cambia", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.headers["cache-control"]).toBe("no-store");
    await app.close();
  });
});
