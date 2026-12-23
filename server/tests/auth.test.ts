import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import {
  createTestAdmin,
  login,
  sessionCookieFrom,
  uniqueEmail,
} from "./helpers.js";

describe("autenticación de administrador", () => {
  it("rechaza un correo inexistente con 401", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identificador: uniqueEmail("intruso"), password: "clave-mala-123" },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "credenciales_invalidas" });
    await app.close();
  });

  it("rechaza contraseña incorrecta de un admin existente con 401", async () => {
    const app = await buildApp();
    const { admin } = await createTestAdmin();

    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identificador: admin.email, password: "clave-tambien-mala" },
    });

    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it("login → me → logout con sesión real", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin();

    const loginRes = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identificador: admin.email, password },
    });
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.json().ok).toBe(true);
    expect(loginRes.json().admin.email).toBe(admin.email);
    const cookie = sessionCookieFrom(loginRes);

    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: `ibaque_session=${cookie}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().admin).toMatchObject({
      id: admin.id,
      email: admin.email,
      nombre: admin.nombre,
    });

    const logout = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie: `ibaque_session=${cookie}` },
    });
    expect(logout.statusCode).toBe(200);

    const meAfter = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: `ibaque_session=${cookie}` },
    });
    expect(meAfter.statusCode).toBe(401);
    await app.close();
  });

  it("la cookie de sesión es httpOnly", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin();
    const cookie = await login(app, admin.email, password);

    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identificador: admin.email, password },
    });
    const setCookie = res.headers["set-cookie"];
    const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    expect(raw).toMatch(/HttpOnly/i);
    expect(cookie).toBeTruthy();
    await app.close();
  });

  it("valida que el identificador de login no venga vacío", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identificador: "", password: "x" },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("validacion_fallida");
    await app.close();
  });
});
