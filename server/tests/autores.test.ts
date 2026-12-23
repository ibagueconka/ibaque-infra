import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { db } from "../src/db/index.js";
import { admins, auditLog, emailTokens, emails } from "../src/db/schema.js";
import {
  ASUNTO_APROBADA,
  ASUNTO_RECHAZADA,
  ASUNTO_VERIFICACION,
} from "../src/lib/emailTemplates.js";
import { MANIFIESTO_VERSION } from "../src/lib/perfil.js";
import { crearTokenEmail } from "../src/services/emailTokens.js";
import {
  BIO_PRUEBA,
  createTestAdmin,
  login,
  multipart,
  pngPrueba,
  uniqueEmail,
  uniqueUsername,
} from "./helpers.js";

const CLAVE_AUTOR = "AutorClave#2026";

type App = Awaited<ReturnType<typeof buildApp>>;

function headersDe(cookie: string) {
  return { cookie: `ibaque_session=${cookie}` };
}

async function contarCorreos(destinatario: string): Promise<number> {
  const filas = await db
    .select({ id: emails.id })
    .from(emails)
    .where(eq(emails.destinatario, destinatario));
  return filas.length;
}

/** Multipart de un alta de autor con bio y fotografía válidas. */
function altaAutorMultipart(datos: {
  nombre: string;
  email: string;
  username: string;
  password: string;
  bio?: string;
  conFoto?: boolean;
}) {
  const partes: Parameters<typeof multipart>[0] = [
    { name: "nombre", value: datos.nombre },
    { name: "email", value: datos.email },
    { name: "username", value: datos.username },
    { name: "password", value: datos.password },
  ];
  const bio = datos.bio === undefined ? BIO_PRUEBA : datos.bio;
  partes.push({ name: "bio", value: bio });
  if (datos.conFoto !== false) {
    partes.push({
      name: "foto",
      file: {
        filename: "autor.png",
        contentType: "image/png",
        data: pngPrueba(640, 640),
      },
    });
  }
  return multipart(partes);
}

/** Completa el perfil de un autor directamente en BD (para poder aprobarlo). */
async function completarPerfil(id: number): Promise<void> {
  await db
    .update(admins)
    .set({
      emailVerificado: true,
      normasAceptadasEn: new Date(),
      manifiestoVersion: MANIFIESTO_VERSION,
      manifiestoAceptadoEn: new Date(),
    })
    .where(eq(admins.id, id));
}

/** Crea un autor de prueba vía la API (sesión de admin) y devuelve sus datos. */
async function crearAutorPorApi(app: App, adminHeaders: Record<string, string>) {
  const email = uniqueEmail("autor");
  const username = uniqueUsername("autor");
  const { payload, headers } = altaAutorMultipart({
    nombre: "Autor de prueba",
    email,
    username,
    password: CLAVE_AUTOR,
  });
  const res = await app.inject({
    method: "POST",
    url: "/api/admin/autores",
    headers: { ...adminHeaders, ...headers },
    payload,
  });
  if (res.statusCode !== 201) {
    throw new Error(`alta de autor falló: ${res.statusCode} ${res.body}`);
  }
  return { id: res.json().autor.id as number, email, username };
}

describe("login con identificador (correo o username)", () => {
  it("acepta login por correo y por username", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("login");

    const porCorreo = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identificador: admin.email, password },
    });
    expect(porCorreo.statusCode).toBe(200);
    expect(porCorreo.json().admin).toMatchObject({
      id: admin.id,
      rol: "admin",
      estado: "activo",
      emailVerificado: true,
      credencialesProvisionales: false,
    });

    const porUsername = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identificador: admin.username!, password },
    });
    expect(porUsername.statusCode).toBe(200);
    expect(porUsername.json().admin.username).toBe(admin.username);
    await app.close();
  });

  it("cuenta pendiente → 200 con sesión (para completar su perfil)", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("pendiente");
    await db
      .update(admins)
      .set({ estado: "pendiente" })
      .where(eq(admins.id, admin.id));

    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identificador: admin.email, password },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().ok).toBe(true);
    expect(res.json().admin).toMatchObject({
      id: admin.id,
      estado: "pendiente",
    });
    expect(
      res.cookies.find((c) => c.name === "ibaque_session"),
    ).toBeTruthy();

    const auditoria = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.adminId, admin.id));
    expect(auditoria.some((a) => a.accion === "login_ok")).toBe(true);
    await app.close();
  });

  it("cuenta rechazada → 403 cuenta_rechazada sin crear sesión", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("rechazado");
    await db
      .update(admins)
      .set({ estado: "rechazado" })
      .where(eq(admins.id, admin.id));

    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identificador: admin.email, password },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "cuenta_rechazada" });
    expect(
      res.cookies.find((c) => c.name === "ibaque_session"),
    ).toBeUndefined();
    await app.close();
  });
});

describe("registro público de autor", () => {
  it("crea la cuenta pendiente y encola el correo de verificación", async () => {
    const app = await buildApp();
    const email = uniqueEmail("registro");

    const res = await app.inject({
      method: "POST",
      url: "/api/auth/registro",
      payload: {
        nombre: "Autor Registro",
        email,
        password: "ClaveLarga#2026",
        normas: true,
      },
    });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ ok: true });

    const filas = await db.select().from(admins).where(eq(admins.email, email));
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      rol: "autor",
      estado: "pendiente",
      credencialesProvisionales: false,
      emailVerificado: false,
    });
    // Las normas aceptadas quedan registradas con su fecha.
    expect(filas[0]!.normasAceptadasEn).toBeInstanceOf(Date);
    // Username por defecto: parte local del correo en minúsculas.
    expect(filas[0]!.username).toBe(email.split("@")[0]!.toLowerCase());

    const correos = await db
      .select()
      .from(emails)
      .where(eq(emails.destinatario, email));
    expect(correos).toHaveLength(1);
    expect(correos[0]).toMatchObject({
      asunto: ASUNTO_VERIFICACION,
      estado: "pendiente",
    });
    expect(correos[0]!.cuerpoHtml).toContain("/verificar?token=");

    const tokens = await db
      .select()
      .from(emailTokens)
      .where(eq(emailTokens.adminId, filas[0]!.id));
    expect(tokens).toHaveLength(1);
    await app.close();
  });

  it("el cebo relleno devuelve 202 sin crear nada", async () => {
    const app = await buildApp();
    const email = uniqueEmail("cebo");

    // Sin normas: el cebo se comprueba antes que el schema.
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/registro",
      payload: {
        nombre: "Bot Registrado",
        email,
        password: "ClaveLarga#2026",
        sitio: "http://spam.example.com",
      },
    });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ ok: true });

    const filas = await db.select().from(admins).where(eq(admins.email, email));
    expect(filas).toHaveLength(0);
    expect(await contarCorreos(email)).toBe(0);
    await app.close();
  });

  it("un email ya registrado responde 202 sin filas nuevas", async () => {
    const app = await buildApp();
    const email = uniqueEmail("dup-registro");
    const payload = {
      nombre: "Autor Duplicado",
      email,
      password: "ClaveLarga#2026",
      normas: true,
    };

    const primero = await app.inject({
      method: "POST",
      url: "/api/auth/registro",
      payload,
    });
    expect(primero.statusCode).toBe(202);
    expect(await contarCorreos(email)).toBe(1);

    const segundo = await app.inject({
      method: "POST",
      url: "/api/auth/registro",
      payload,
    });
    expect(segundo.statusCode).toBe(202);

    const filas = await db.select().from(admins).where(eq(admins.email, email));
    expect(filas).toHaveLength(1);
    expect(await contarCorreos(email)).toBe(1);
    await app.close();
  });

  it("sin normas aceptadas → 400 y no crea la cuenta", async () => {
    const app = await buildApp();
    const email = uniqueEmail("sin-normas");

    const res = await app.inject({
      method: "POST",
      url: "/api/auth/registro",
      payload: {
        nombre: "Autor Sin Normas",
        email,
        password: "ClaveLarga#2026",
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("validacion_fallida");
    expect(
      res.json().issues.some(
        (i: { campo: string }) => i.campo === "normas",
      ),
    ).toBe(true);

    const filas = await db.select().from(admins).where(eq(admins.email, email));
    expect(filas).toHaveLength(0);
    await app.close();
  });
});

describe("verificación de correo", () => {
  it("token válido verifica la cuenta y solo sirve una vez", async () => {
    const app = await buildApp();
    const { admin } = await createTestAdmin("verificar");
    await db
      .update(admins)
      .set({ emailVerificado: false })
      .where(eq(admins.id, admin.id));

    const token = await crearTokenEmail(admin.id, "verificacion");
    const ok = await app.inject({
      method: "POST",
      url: "/api/auth/verificar",
      payload: { token },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ ok: true });

    const [fila] = await db
      .select()
      .from(admins)
      .where(eq(admins.id, admin.id));
    expect(fila!.emailVerificado).toBe(true);

    const repetido = await app.inject({
      method: "POST",
      url: "/api/auth/verificar",
      payload: { token },
    });
    expect(repetido.statusCode).toBe(400);
    expect(repetido.json()).toEqual({ error: "token_invalido" });
    await app.close();
  });

  it("token basura → 400 token_invalido", async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/verificar",
      payload: { token: `basura-${randomUUID()}` },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "token_invalido" });
    await app.close();
  });

  it("token expirado → 400 token_invalido", async () => {
    const app = await buildApp();
    const { admin } = await createTestAdmin("expirado");
    await db
      .update(admins)
      .set({ emailVerificado: false })
      .where(eq(admins.id, admin.id));

    const token = await crearTokenEmail(admin.id, "verificacion");
    await db
      .update(emailTokens)
      .set({ expiraEn: new Date(Date.now() - 60_000) })
      .where(eq(emailTokens.adminId, admin.id));

    const res = await app.inject({
      method: "POST",
      url: "/api/auth/verificar",
      payload: { token },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "token_invalido" });

    const [fila] = await db
      .select()
      .from(admins)
      .where(eq(admins.id, admin.id));
    expect(fila!.emailVerificado).toBe(false);
    await app.close();
  });
});

describe("cambio de credenciales", () => {
  it("aplica los cambios, limpia el flag y re-verifica si cambia el correo", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("credenciales");
    await db
      .update(admins)
      .set({ credencialesProvisionales: true })
      .where(eq(admins.id, admin.id));
    const headers = headersDe(await login(app, admin.email, password));

    const nuevoEmail = uniqueEmail("credenciales-nuevo");
    const nuevoUsername = uniqueUsername("credenciales");
    const res = await app.inject({
      method: "PATCH",
      url: "/api/auth/credenciales",
      headers,
      payload: {
        username: nuevoUsername,
        email: nuevoEmail,
        password: "OtraClave#2026",
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().ok).toBe(true);
    expect(res.json().admin).toMatchObject({
      username: nuevoUsername,
      email: nuevoEmail,
      credencialesProvisionales: false,
      emailVerificado: false,
    });

    const [fila] = await db
      .select()
      .from(admins)
      .where(eq(admins.id, admin.id));
    expect(fila).toMatchObject({
      username: nuevoUsername,
      email: nuevoEmail,
      credencialesProvisionales: false,
      emailVerificado: false,
    });

    // El correo nuevo queda encolado para su verificación.
    expect(await contarCorreos(nuevoEmail)).toBe(1);

    // Auditoría de la acción.
    const registro = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.adminId, admin.id));
    expect(
      registro.some(
        (a) =>
          a.accion === "credenciales_cambiadas" &&
          (a.detalle as { emailCambiado?: boolean }).emailCambiado === true,
      ),
    ).toBe(true);

    // La contraseña y el username nuevos permiten entrar.
    const nuevoLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identificador: nuevoEmail, password: "OtraClave#2026" },
    });
    expect(nuevoLogin.statusCode).toBe(200);
    await app.close();
  });

  it("username o email ya tomados → 409", async () => {
    const app = await buildApp();
    const { admin: dueno } = await createTestAdmin("dueno");
    const { admin, password } = await createTestAdmin("cambio");
    const headers = headersDe(await login(app, admin.email, password));

    const usernameTomado = await app.inject({
      method: "PATCH",
      url: "/api/auth/credenciales",
      headers,
      payload: {
        username: dueno.username,
        email: uniqueEmail("cambio-a"),
        password: "OtraClave#2026",
      },
    });
    expect(usernameTomado.statusCode).toBe(409);
    expect(usernameTomado.json()).toEqual({ error: "username_en_uso" });

    const emailTomado = await app.inject({
      method: "PATCH",
      url: "/api/auth/credenciales",
      headers,
      payload: {
        username: uniqueUsername("cambio-b"),
        email: dueno.email,
        password: "OtraClave#2026",
      },
    });
    expect(emailTomado.statusCode).toBe(409);
    expect(emailTomado.json()).toEqual({ error: "email_en_uso" });
    await app.close();
  });
});

describe("requireAdmin en las rutas del panel", () => {
  it("un autor autenticado recibe 403 sin_permiso; un admin, 200", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("gestor");
    const headers = headersDe(await login(app, admin.email, password));

    // Alta de un autor con credenciales conocidas.
    const email = uniqueEmail("permisos");
    const username = uniqueUsername("permisos");
    const alta = altaAutorMultipart({
      nombre: "Autor Permisos",
      email,
      username,
      password: CLAVE_AUTOR,
    });
    const crear = await app.inject({
      method: "POST",
      url: "/api/admin/autores",
      headers: { ...headers, ...alta.headers },
      payload: alta.payload,
    });
    expect(crear.statusCode).toBe(201);

    const cookieAutor = await login(app, username, CLAVE_AUTOR);
    const headersAutor = headersDe(cookieAutor);
    for (const url of [
      "/api/admin/autores",
      "/api/admin/subscribers",
      "/api/admin/emails",
    ]) {
      const res = await app.inject({ method: "GET", url, headers: headersAutor });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({ error: "sin_permiso" });
    }

    // Sin sesión → 401 como siempre.
    const sinSesion = await app.inject({
      method: "GET",
      url: "/api/admin/autores",
    });
    expect(sinSesion.statusCode).toBe(401);

    const adminRes = await app.inject({
      method: "GET",
      url: "/api/admin/autores",
      headers,
    });
    expect(adminRes.statusCode).toBe(200);
    expect(Array.isArray(adminRes.json().autores)).toBe(true);
    await app.close();
  });
});

describe("gestión de autores por el panel", () => {
  it("crear autor → 201 pendiente con correo de verificación; duplicados → 409", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("gestor-alta");
    const headers = headersDe(await login(app, admin.email, password));

    const email = uniqueEmail("alta");
    const username = uniqueUsername("alta");
    const alta = altaAutorMultipart({
      nombre: "Autor Alta",
      email,
      username,
      password: CLAVE_AUTOR,
    });
    const crear = await app.inject({
      method: "POST",
      url: "/api/admin/autores",
      headers: { ...headers, ...alta.headers },
      payload: alta.payload,
    });
    expect(crear.statusCode).toBe(201);
    expect(crear.json().autor).toMatchObject({
      email,
      username,
      rol: "autor",
      // El alta no puede nacer activa: faltan normas, manifiesto y la
      // verificación del correo, que son del autor.
      estado: "pendiente",
      emailVerificado: false,
      credencialesProvisionales: false,
      bio: BIO_PRUEBA,
      tieneFoto: true,
    });
    expect(crear.json().autor).not.toHaveProperty("passwordHash");
    // Los bytes de la foto nunca salen en JSON.
    expect(crear.json().autor).not.toHaveProperty("foto");

    expect(await contarCorreos(email)).toBe(1);

    // Correo duplicado → 409.
    const dupEmailParts = altaAutorMultipart({
      nombre: "Autor Dup Email",
      email,
      username: uniqueUsername("alta-dup"),
      password: CLAVE_AUTOR,
    });
    const dupEmail = await app.inject({
      method: "POST",
      url: "/api/admin/autores",
      headers: { ...headers, ...dupEmailParts.headers },
      payload: dupEmailParts.payload,
    });
    expect(dupEmail.statusCode).toBe(409);
    expect(dupEmail.json()).toEqual({ error: "email_en_uso" });

    // Username duplicado → 409.
    const dupUsernameParts = altaAutorMultipart({
      nombre: "Autor Dup Username",
      email: uniqueEmail("alta-dup"),
      username,
      password: CLAVE_AUTOR,
    });
    const dupUsername = await app.inject({
      method: "POST",
      url: "/api/admin/autores",
      headers: { ...headers, ...dupUsernameParts.headers },
      payload: dupUsernameParts.payload,
    });
    expect(dupUsername.statusCode).toBe(409);
    expect(dupUsername.json()).toEqual({ error: "username_en_uso" });
    await app.close();
  });

  it("alta sin bio → 400 bio_requerida; sin foto → 400 foto_requerida", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("gestor-alta-inc");
    const headers = headersDe(await login(app, admin.email, password));

    const sinBio = altaAutorMultipart({
      nombre: "Autor Sin Bio",
      email: uniqueEmail("alta-sin-bio"),
      username: uniqueUsername("alta-sin-bio"),
      password: CLAVE_AUTOR,
      bio: "",
    });
    const resBio = await app.inject({
      method: "POST",
      url: "/api/admin/autores",
      headers: { ...headers, ...sinBio.headers },
      payload: sinBio.payload,
    });
    expect(resBio.statusCode).toBe(400);
    expect(resBio.json()).toEqual({ error: "bio_requerida" });

    const sinFoto = altaAutorMultipart({
      nombre: "Autor Sin Foto",
      email: uniqueEmail("alta-sin-foto"),
      username: uniqueUsername("alta-sin-foto"),
      password: CLAVE_AUTOR,
      conFoto: false,
    });
    const resFoto = await app.inject({
      method: "POST",
      url: "/api/admin/autores",
      headers: { ...headers, ...sinFoto.headers },
      payload: sinFoto.payload,
    });
    expect(resFoto.statusCode).toBe(400);
    expect(resFoto.json()).toEqual({ error: "foto_requerida" });
    await app.close();
  });

  it("el listado filtra por estado", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("gestor-lista");
    const headers = headersDe(await login(app, admin.email, password));

    // El alta nace pendiente: uno se activa a mano para poder filtrarlo.
    const activo = await crearAutorPorApi(app, headers);
    const pendiente = await crearAutorPorApi(app, headers);
    await db
      .update(admins)
      .set({ estado: "activo" })
      .where(eq(admins.id, activo.id));
    await db
      .update(admins)
      .set({ estado: "pendiente" })
      .where(eq(admins.id, pendiente.id));

    const todos = await app.inject({
      method: "GET",
      url: "/api/admin/autores",
      headers,
    });
    expect(todos.statusCode).toBe(200);
    const ids = todos.json().autores.map((a: { id: number }) => a.id);
    expect(ids).toContain(activo.id);
    expect(ids).toContain(pendiente.id);

    const soloPendientes = await app.inject({
      method: "GET",
      url: "/api/admin/autores?estado=pendiente",
      headers,
    });
    const idsPendientes = soloPendientes
      .json()
      .autores.map((a: { id: number }) => a.id);
    expect(idsPendientes).toContain(pendiente.id);
    expect(idsPendientes).not.toContain(activo.id);

    const soloActivos = await app.inject({
      method: "GET",
      url: "/api/admin/autores?estado=activo",
      headers,
    });
    const idsActivos = soloActivos
      .json()
      .autores.map((a: { id: number }) => a.id);
    expect(idsActivos).toContain(activo.id);
    expect(idsActivos).not.toContain(pendiente.id);
    await app.close();
  });

  it("aprobar envía el correo de aprobación y rechazar bloquea el login", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("gestor-estado");
    const headers = headersDe(await login(app, admin.email, password));

    const autor = await crearAutorPorApi(app, headers);
    await db
      .update(admins)
      .set({ estado: "pendiente" })
      .where(eq(admins.id, autor.id));

    // Sin perfil completo no se aprueba ni se envía el correo.
    const incompleto = await app.inject({
      method: "PATCH",
      url: `/api/admin/autores/${autor.id}/estado`,
      headers,
      payload: { estado: "activo" },
    });
    expect(incompleto.statusCode).toBe(409);
    expect(incompleto.json()).toEqual({ error: "perfil_incompleto" });
    expect(await contarCorreos(autor.email)).toBe(1); // solo la de creación
    const siguePendiente = await db
      .select()
      .from(admins)
      .where(eq(admins.id, autor.id));
    expect(siguePendiente[0]!.estado).toBe("pendiente");

    // Con el perfil completo (correo verificado, bio, foto, normas y
    // manifiesto), la aprobación sale adelante.
    await completarPerfil(autor.id);

    // Aprobar → estado activo + correo de aprobación (con el username).
    const aprobar = await app.inject({
      method: "PATCH",
      url: `/api/admin/autores/${autor.id}/estado`,
      headers,
      payload: { estado: "activo" },
    });
    expect(aprobar.statusCode).toBe(200);
    expect(aprobar.json().autor).toMatchObject({
      id: autor.id,
      estado: "activo",
    });

    const aprobados = await db
      .select()
      .from(emails)
      .where(eq(emails.destinatario, autor.email));
    expect(aprobados).toHaveLength(2); // creación + aprobación
    const aviso = aprobados.find((c) => c.asunto === ASUNTO_APROBADA);
    expect(aviso).toBeTruthy();
    expect(aviso!.cuerpoHtml).toContain(autor.username);
    expect(aviso!.cuerpoHtml).not.toContain(CLAVE_AUTOR); // nunca la contraseña

    // Rechazar → estado rechazado + correo de rechazo y login bloqueado.
    const rechazar = await app.inject({
      method: "PATCH",
      url: `/api/admin/autores/${autor.id}/estado`,
      headers,
      payload: { estado: "rechazado" },
    });
    expect(rechazar.statusCode).toBe(200);
    expect(rechazar.json().autor.estado).toBe("rechazado");

    const trasRechazo = await db
      .select()
      .from(emails)
      .where(eq(emails.destinatario, autor.email));
    expect(trasRechazo).toHaveLength(3);
    expect(trasRechazo.some((c) => c.asunto === ASUNTO_RECHAZADA)).toBe(true);

    const loginRechazado = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { identificador: autor.username, password: CLAVE_AUTOR },
    });
    expect(loginRechazado.statusCode).toBe(403);
    expect(loginRechazado.json()).toEqual({ error: "cuenta_rechazada" });
    await app.close();
  });

  it("estado inexistente → 404 no_encontrado", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("gestor-404");
    const headers = headersDe(await login(app, admin.email, password));

    const res = await app.inject({
      method: "PATCH",
      url: "/api/admin/autores/99999999/estado",
      headers,
      payload: { estado: "activo" },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "no_encontrado" });
    await app.close();
  });

  it("reset: nueva contraseña, flag provisional y sesiones revocadas", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("gestor-reset");
    const headers = headersDe(await login(app, admin.email, password));

    const autor = await crearAutorPorApi(app, headers);
    const cookieVieja = await login(app, autor.username, CLAVE_AUTOR);
    const claveNueva = "ClaveReset#2026";

    // Sin correos del reset (la contraseña no se envía por correo).
    const correosAntes = await contarCorreos(autor.email);

    const reset = await app.inject({
      method: "POST",
      url: `/api/admin/autores/${autor.id}/reset`,
      headers,
      payload: { password: claveNueva },
    });
    expect(reset.statusCode).toBe(200);
    expect(reset.json()).toEqual({ ok: true });
    expect(await contarCorreos(autor.email)).toBe(correosAntes);

    // La sesión anterior queda revocada.
    const meVieja = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: headersDe(cookieVieja),
    });
    expect(meVieja.statusCode).toBe(401);

    // La clave nueva entra y la cuenta queda como provisional.
    const cookieNueva = await login(app, autor.username, claveNueva);
    const me = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: headersDe(cookieNueva),
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().admin.credencialesProvisionales).toBe(true);

    const registro = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.adminId, admin.id));
    expect(registro.some((a) => a.accion === "autor_reset")).toBe(true);
    await app.close();
  });

  it("reenviar verificación encola un correo nuevo; ya verificado → 400", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("gestor-reenvio");
    const headers = headersDe(await login(app, admin.email, password));

    const autor = await crearAutorPorApi(app, headers);
    const antes = await contarCorreos(autor.email);
    expect(antes).toBe(1);

    const reenvio = await app.inject({
      method: "POST",
      url: `/api/admin/autores/${autor.id}/reenviar-verificacion`,
      headers,
    });
    expect(reenvio.statusCode).toBe(200);
    expect(reenvio.json()).toEqual({ ok: true });
    expect(await contarCorreos(autor.email)).toBe(antes + 1);

    const auditoria = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.adminId, admin.id));
    expect(auditoria.some((a) => a.accion === "verificacion_reenviada")).toBe(
      true,
    );

    await db
      .update(admins)
      .set({ emailVerificado: true })
      .where(eq(admins.id, autor.id));
    const yaVerificado = await app.inject({
      method: "POST",
      url: `/api/admin/autores/${autor.id}/reenviar-verificacion`,
      headers,
    });
    expect(yaVerificado.statusCode).toBe(400);
    expect(yaVerificado.json()).toEqual({ error: "ya_verificado" });
    await app.close();
  });
});

describe("perfil del autor en el listado del panel", () => {
  it("expone bio, tieneFoto y aceptaciones, pero nunca los bytes de la foto", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("gestor-listado-perfil");
    const headers = headersDe(await login(app, admin.email, password));

    const autor = await crearAutorPorApi(app, headers);
    const antes = await app.inject({
      method: "GET",
      url: "/api/admin/autores",
      headers,
    });
    const filaAntes = antes
      .json()
      .autores.find((a: { id: number }) => a.id === autor.id);
    expect(filaAntes).toMatchObject({ bio: BIO_PRUEBA, tieneFoto: true });
    expect(filaAntes.normasAceptadasEn).toBeNull();
    expect(filaAntes.manifiestoAceptadoEn).toBeNull();
    expect(filaAntes).not.toHaveProperty("passwordHash");
    expect(filaAntes).not.toHaveProperty("foto");

    await completarPerfil(autor.id);
    const despues = await app.inject({
      method: "GET",
      url: "/api/admin/autores",
      headers,
    });
    const fila = despues
      .json()
      .autores.find((a: { id: number }) => a.id === autor.id);
    expect(fila).toMatchObject({
      tieneFoto: true,
      manifiestoVersion: MANIFIESTO_VERSION,
    });
    expect(fila.normasAceptadasEn).toBeTruthy();
    expect(fila.manifiestoAceptadoEn).toBeTruthy();
    expect(fila).not.toHaveProperty("foto");

    // Ni el hash ni los bytes de la foto aparecen serializados en la lista.
    expect(despues.body).not.toContain("passwordHash");
    expect(despues.body).not.toContain('"type":"Buffer"');
    await app.close();
  });

  it("GET /api/admin/autores/:id/foto devuelve los bytes o 404", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("gestor-foto");
    const headers = headersDe(await login(app, admin.email, password));

    const autor = await crearAutorPorApi(app, headers);
    const conFoto = await app.inject({
      method: "GET",
      url: `/api/admin/autores/${autor.id}/foto`,
      headers,
    });
    expect(conFoto.statusCode).toBe(200);
    expect(conFoto.headers["content-type"]).toContain("image/png");
    expect(conFoto.rawPayload.subarray(0, 4)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    );

    // Sin fotografía → 404 foto_ausente.
    await db
      .update(admins)
      .set({ foto: null, fotoMime: null })
      .where(eq(admins.id, autor.id));

    const sinFoto = await app.inject({
      method: "GET",
      url: `/api/admin/autores/${autor.id}/foto`,
      headers,
    });
    expect(sinFoto.statusCode).toBe(404);
    expect(sinFoto.json()).toEqual({ error: "foto_ausente" });
    await app.close();
  });
});

describe("bandeja de salida de correos", () => {
  it("lista y detalla los correos con admin; el autor no pasa del 403", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("gestor-bandeja");
    const headers = headersDe(await login(app, admin.email, password));

    // Genera al menos un correo con su autor de turno.
    const autor = await crearAutorPorApi(app, headers);

    const lista = await app.inject({
      method: "GET",
      url: "/api/admin/emails?limit=5",
      headers,
    });
    expect(lista.statusCode).toBe(200);
    const correos = lista.json().correos as Array<Record<string, unknown>>;
    expect(Array.isArray(correos)).toBe(true);
    expect(correos.length).toBeGreaterThan(0);
    expect(correos.length).toBeLessThanOrEqual(5);
    expect(correos[0]).toHaveProperty("destinatario");
    expect(correos[0]).toHaveProperty("asunto");
    expect(correos[0]).toHaveProperty("estado");
    expect(correos[0]).toHaveProperty("creadoEn");
    expect(correos[0]).not.toHaveProperty("cuerpoHtml");

    const propio = correos.find((c) => c.destinatario === autor.email);
    expect(propio).toBeTruthy();

    const detalle = await app.inject({
      method: "GET",
      url: `/api/admin/emails/${propio!.id}`,
      headers,
    });
    expect(detalle.statusCode).toBe(200);
    expect(detalle.json().correo.cuerpoHtml).toContain("<html");

    const noExiste = await app.inject({
      method: "GET",
      url: "/api/admin/emails/99999999",
      headers,
    });
    expect(noExiste.statusCode).toBe(404);
    expect(noExiste.json()).toEqual({ error: "no_encontrado" });

    // Un autor autenticado no ve la bandeja.
    const cookieAutor = await login(app, autor.username, CLAVE_AUTOR);
    const bandejaAutor = await app.inject({
      method: "GET",
      url: "/api/admin/emails",
      headers: headersDe(cookieAutor),
    });
    expect(bandejaAutor.statusCode).toBe(403);
    expect(bandejaAutor.json()).toEqual({ error: "sin_permiso" });
    await app.close();
  });
});

describe("cuentas que ya no pueden usar la API", () => {
  it("una sesión vigente con estado rechazado recibe 403 cuenta_suspendida", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("suspendido");
    const cookie = await login(app, admin.email, password);

    const antes = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: headersDe(cookie),
    });
    expect(antes.statusCode).toBe(200);

    await db
      .update(admins)
      .set({ estado: "rechazado" })
      .where(eq(admins.id, admin.id));

    const despues = await app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: headersDe(cookie),
    });
    expect(despues.statusCode).toBe(403);
    expect(despues.json()).toEqual({ error: "cuenta_suspendida" });
    await app.close();
  });

  it("requireAdmin exige además estado activo (403 cuenta_suspendida)", async () => {
    const app = await buildApp();
    const { admin, password } = await createTestAdmin("gestor-inactivo");
    const cookie = await login(app, admin.email, password);
    expect(admin.rol).toBe("admin");

    await db
      .update(admins)
      .set({ estado: "pendiente" })
      .where(eq(admins.id, admin.id));

    const panel = await app.inject({
      method: "GET",
      url: "/api/admin/autores",
      headers: headersDe(cookie),
    });
    expect(panel.statusCode).toBe(403);
    expect(panel.json()).toEqual({ error: "cuenta_suspendida" });
    await app.close();
  });
});
