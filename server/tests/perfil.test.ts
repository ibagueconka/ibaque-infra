import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { db } from "../src/db/index.js";
import { admins, auditLog } from "../src/db/schema.js";
import { MANIFIESTO_VERSION } from "../src/lib/perfil.js";
import {
  BIO_PRUEBA,
  createTestAdmin,
  login,
  multipart,
  pngPrueba,
} from "./helpers.js";

type App = Awaited<ReturnType<typeof buildApp>>;

function headersDe(cookie: string) {
  return { cookie: `ibaque_session=${cookie}` };
}

interface OpcionesPerfil {
  /** undefined → biografía válida; null → sin campo. */
  bio?: string | null;
  /** null → sin campo (por defecto «true»). */
  normas?: string | null;
  manifiesto?: string | null;
  manifiestoVersion?: string | null;
  /** null → sin fichero (por defecto un PNG válido). */
  foto?: Buffer | null;
}

/** Multipart del PUT /api/auth/perfil con valores por defecto válidos. */
function perfilMultipart(opciones: OpcionesPerfil = {}) {
  const partes: Parameters<typeof multipart>[0] = [];

  const bio = opciones.bio === undefined ? BIO_PRUEBA : opciones.bio;
  if (bio !== null) partes.push({ name: "bio", value: bio });

  const normas = opciones.normas === undefined ? "true" : opciones.normas;
  if (normas !== null) partes.push({ name: "normas", value: normas });

  const manifiesto =
    opciones.manifiesto === undefined ? "Acepto el manifiesto" : opciones.manifiesto;
  if (manifiesto !== null) {
    partes.push({ name: "manifiesto", value: manifiesto });
  }

  const version =
    opciones.manifiestoVersion === undefined
      ? MANIFIESTO_VERSION
      : opciones.manifiestoVersion;
  if (version !== null) {
    partes.push({ name: "manifiestoVersion", value: version });
  }

  const foto = opciones.foto === undefined ? pngPrueba(720, 720) : opciones.foto;
  if (foto !== null) {
    partes.push({
      name: "foto",
      file: {
        filename: "autor.png",
        contentType: "image/png",
        data: foto,
      },
    });
  }

  return multipart(partes);
}

/** Cuenta verificada con sesión iniciada (perfil sin completar). */
async function cuentaVerificada(app: App) {
  const { admin, password } = await createTestAdmin("perfil");
  const cookie = await login(app, admin.email, password);
  return { admin, cookie, headers: headersDe(cookie) };
}

async function ponerPerfil(app: App, headers: Record<string, string>, opciones: OpcionesPerfil) {
  const { payload, headers: multipartHeaders } = perfilMultipart(opciones);
  return app.inject({
    method: "PUT",
    url: "/api/auth/perfil",
    headers: { ...headers, ...multipartHeaders },
    payload,
  });
}

describe("PUT /api/auth/perfil", () => {
  it("sin sesión → 401 no_autenticado", async () => {
    const app = await buildApp();
    const { payload, headers } = perfilMultipart();
    const res = await app.inject({
      method: "PUT",
      url: "/api/auth/perfil",
      headers,
      payload,
    });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "no_autenticado" });
    await app.close();
  });

  it("correo sin verificar → 403 email_no_verificado sin recolectar nada", async () => {
    const app = await buildApp();
    const { admin, headers } = await cuentaVerificada(app);
    await db
      .update(admins)
      .set({ emailVerificado: false })
      .where(eq(admins.id, admin.id));

    const res = await ponerPerfil(app, headers, {});
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "email_no_verificado" });

    const [fila] = await db
      .select()
      .from(admins)
      .where(eq(admins.id, admin.id));
    expect(fila!.bio).toBeNull();
    expect(fila!.foto).toBeNull();
    await app.close();
  });

  it("bio corta, larga o con etiquetas HTML → 400 bio_invalida", async () => {
    const app = await buildApp();
    const { headers } = await cuentaVerificada(app);

    // La tercera tiene la longitud válida pero con etiquetas HTML.
    const casos = [
      "corta",
      "x".repeat(501),
      `${BIO_PRUEBA} <b>etiqueta</b>`,
    ];
    for (const bio of casos) {
      const res = await ponerPerfil(app, headers, { bio });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: "bio_invalida" });
    }

    const sinBio = await ponerPerfil(app, headers, { bio: null });
    expect(sinBio.statusCode).toBe(400);
    expect(sinBio.json()).toEqual({ error: "bio_requerida" });
    await app.close();
  });

  it("sin normas aceptadas → 400 normas_requeridas", async () => {
    const app = await buildApp();
    const { headers } = await cuentaVerificada(app);

    const res = await ponerPerfil(app, headers, { normas: null });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "normas_requeridas" });
    await app.close();
  });

  it("manifiesto sin aceptar y con versión equivocada → 400", async () => {
    const app = await buildApp();
    const { headers } = await cuentaVerificada(app);

    const sinManifiesto = await ponerPerfil(app, headers, { manifiesto: null });
    expect(sinManifiesto.statusCode).toBe(400);
    expect(sinManifiesto.json()).toEqual({ error: "manifiesto_requerido" });

    const versionMala = await ponerPerfil(app, headers, {
      // La versión anterior (1.0) ya no cuenta como vigente.
      manifiestoVersion: "1.0",
    });
    expect(versionMala.statusCode).toBe(400);
    expect(versionMala.json()).toEqual({ error: "manifiesto_version" });
    await app.close();
  });

  it("fichero de tipo no admitido → 400 foto_tipo; sin fichero → foto_requerida", async () => {
    const app = await buildApp();
    const { headers } = await cuentaVerificada(app);

    const gif = await ponerPerfil(app, headers, {
      foto: Buffer.from("GIF89a-no-es-una-foto-valida"),
    });
    expect(gif.statusCode).toBe(400);
    expect(gif.json()).toEqual({ error: "foto_tipo" });

    const sinFoto = await ponerPerfil(app, headers, { foto: null });
    expect(sinFoto.statusCode).toBe(400);
    expect(sinFoto.json()).toEqual({ error: "foto_requerida" });
    await app.close();
  });

  it("happy path: guarda bio, foto, normas y manifiesto", async () => {
    const app = await buildApp();
    const { admin, headers } = await cuentaVerificada(app);

    const res = await ponerPerfil(app, headers, {});
    expect(res.statusCode).toBe(200);
    expect(res.json().ok).toBe(true);
    expect(res.json().admin).toMatchObject({
      id: admin.id,
      perfilCompleto: true,
      emailVerificado: true,
    });
    expect(res.json().admin).not.toHaveProperty("foto");

    const [fila] = await db
      .select()
      .from(admins)
      .where(eq(admins.id, admin.id));
    expect(fila!.bio).toBe(BIO_PRUEBA);
    expect(Buffer.isBuffer(fila!.foto)).toBe(true);
    expect(fila!.foto!.length).toBeGreaterThan(0);
    expect(fila!.fotoMime).toBe("image/png");
    expect(fila!.normasAceptadasEn).toBeInstanceOf(Date);
    expect(fila!.manifiestoVersion).toBe(MANIFIESTO_VERSION);
    expect(fila!.manifiestoAceptadoEn).toBeInstanceOf(Date);

    // Auditoría de la actualización.
    const auditoria = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.adminId, admin.id));
    expect(
      auditoria.some((a) => a.accion === "perfil_actualizado"),
    ).toBe(true);

    // Ya con foto, un segundo guardado no exige fichero ni manifiesto.
    const segundo = await ponerPerfil(app, headers, {
      bio: `${BIO_PRUEBA} Y una ampliación corta.`,
      normas: null,
      manifiesto: null,
      manifiestoVersion: null,
      foto: null,
    });
    expect(segundo.statusCode).toBe(200);
    expect(segundo.json().admin.perfilCompleto).toBe(true);
    await app.close();
  });
});

describe("GET /api/auth/perfil y su fotografía", () => {
  it("devuelve el perfil, la versión del manifiesto y los bytes de la foto", async () => {
    const app = await buildApp();
    const { admin, headers } = await cuentaVerificada(app);

    // Sin completar: sin bio, sin foto y con la versión vigente.
    const antes = await app.inject({
      method: "GET",
      url: "/api/auth/perfil",
      headers,
    });
    expect(antes.statusCode).toBe(200);
    expect(antes.json().manifiestoVersionActual).toBe(MANIFIESTO_VERSION);
    expect(antes.json().admin).toMatchObject({
      id: admin.id,
      bio: null,
      tieneFoto: false,
      perfilCompleto: false,
      normasAceptadasEn: null,
      manifiestoAceptadoEn: null,
    });
    const fotoAntes = await app.inject({
      method: "GET",
      url: "/api/auth/perfil/foto",
      headers,
    });
    expect(fotoAntes.statusCode).toBe(404);
    expect(fotoAntes.json()).toEqual({ error: "foto_ausente" });

    // Tras completar el perfil, sale la foto con su content-type.
    const guardado = await ponerPerfil(app, headers, {});
    expect(guardado.statusCode).toBe(200);

    const despues = await app.inject({
      method: "GET",
      url: "/api/auth/perfil",
      headers,
    });
    expect(despues.json().admin).toMatchObject({
      bio: BIO_PRUEBA,
      tieneFoto: true,
      perfilCompleto: true,
      manifiestoVersion: MANIFIESTO_VERSION,
    });
    expect(despues.json().admin.normasAceptadasEn).toBeTruthy();
    expect(despues.json().admin.manifiestoAceptadoEn).toBeTruthy();
    expect(despues.json().admin).not.toHaveProperty("foto");

    const foto = await app.inject({
      method: "GET",
      url: "/api/auth/perfil/foto",
      headers,
    });
    expect(foto.statusCode).toBe(200);
    expect(foto.headers["content-type"]).toContain("image/png");
    expect(foto.rawPayload.subarray(0, 4)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    );
    await app.close();
  });

  it("sin sesión → 401 en GET /api/auth/perfil", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/auth/perfil" });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "no_autenticado" });
    await app.close();
  });
});
