import { eq, like } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import { db } from "../src/db/index.js";
import { emails, newsletterIssues, subscribers } from "../src/db/schema.js";
import { procesarBoletin } from "../src/services/newsletter.js";
import { uniqueEmail } from "./helpers.js";

const BLOG = "https://blog.prueba.test";
const PREFIJO_ASUNTO = "Nuevo artículo del blog:%";

interface PostPrueba {
  id: string;
  title: string;
  url: string;
  date: string;
  description?: string;
  author?: string;
}

const post = (id: string, extra: Partial<PostPrueba> = {}): PostPrueba => ({
  id,
  title: `Artículo ${id}`,
  url: `/${id}/`,
  date: "2026-10-01T12:00:00.000Z",
  description: `Descripción de ${id}`,
  ...extra,
});

/** Índice simulado con la misma forma que search-index.json. */
function indice(posts: PostPrueba[]): Response {
  return new Response(JSON.stringify({ version: 1, items: posts }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

/** Reemplaza el fetch global: índice dado o estado HTTP error. */
function reemplazarFetch(posts: PostPrueba[] | number) {
  const espia = vi.fn(
    typeof posts === "number"
      ? async () => new Response("", { status: posts })
      : async () => indice(posts),
  );
  vi.stubGlobal("fetch", espia);
  return espia;
}

async function suscriptor(estado: "activo" | "baja"): Promise<string> {
  const email = uniqueEmail("boletin");
  await db.insert(subscribers).values({ email, estado });
  return email;
}

const correosDelBoletin = () =>
  db
    .select()
    .from(emails)
    .where(like(emails.asunto, PREFIJO_ASUNTO));

let blogUrlOriginal: string | undefined;
let apiUrlOriginal: string | undefined;

describe("boletín automático", () => {
  beforeEach(async () => {
    blogUrlOriginal = process.env.BLOG_URL;
    apiUrlOriginal = process.env.API_URL;
    await db.delete(emails).where(like(emails.asunto, PREFIJO_ASUNTO));
    // La tabla es estado del proceso: se limpia para aislar cada prueba.
    await db.delete(newsletterIssues);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    if (blogUrlOriginal === undefined) delete process.env.BLOG_URL;
    else process.env.BLOG_URL = blogUrlOriginal;
    if (apiUrlOriginal === undefined) delete process.env.API_URL;
    else process.env.API_URL = apiUrlOriginal;
    await db.delete(emails).where(like(emails.asunto, PREFIJO_ASUNTO));
    await db.delete(newsletterIssues);
  });

  it("sin BLOG_URL no hace nada (deshabilitado)", async () => {
    delete process.env.BLOG_URL;

    const resultado = await procesarBoletin();

    expect(resultado.deshabilitado).toBe(true);
    expect(resultado.procesados).toBe(0);
    expect(resultado.correos).toBe(0);
  });

  it("la primera pasada sienta base con los artículos sin enviar nada", async () => {
    process.env.BLOG_URL = BLOG;
    const espia = reemplazarFetch([post("alfa"), post("beta")]);
    const suscrito = await suscriptor("activo");

    const resultado = await procesarBoletin();

    expect(resultado.basados).toBe(2);
    expect(resultado.procesados).toBe(0);
    expect(resultado.correos).toBe(0);
    expect(espia).toHaveBeenCalledWith(
      `${BLOG}/search-index.json`,
      expect.anything(),
    );

    const filas = await db.select().from(newsletterIssues);
    expect(filas.map((f) => f.slug).sort()).toEqual(["alfa", "beta"]);
    expect(filas.every((f) => f.destinatarios === 0)).toBe(true);
    // Ni siquiera al suscriptor activo le llega nada en la base inicial.
    expect(
      (await correosDelBoletin()).filter((c) => c.destinatario === suscrito),
    ).toHaveLength(0);
  });

  it("envía los artículos nuevos solo a los suscriptores activos", async () => {
    process.env.BLOG_URL = BLOG;
    process.env.API_URL = "https://api.prueba.test";
    reemplazarFetch([post("alfa")]);
    await procesarBoletin(); // base inicial

    const activo = await suscriptor("activo");
    const baja = await suscriptor("baja");
    reemplazarFetch([
      post("alfa"),
      post("beta", {
        title: "Cultura & <b>Territorio</b>",
        description: "Resumen con <script>vecino</script>",
        author: "Redacción",
      }),
    ]);

    const resultado = await procesarBoletin();

    expect(resultado.procesados).toBe(1);
    // El total depende de los suscriptores activos de la BD en cada corrida;
    // lo que se asegura aquí es el destino exacto.
    expect(resultado.correos).toBeGreaterThan(0);

    const correos = await correosDelBoletin();
    const suyos = correos.filter((c) => c.destinatario === activo);
    expect(suyos).toHaveLength(1);
    expect(correos.some((c) => c.destinatario === baja)).toBe(false);
    // El asunto es texto plano; el cuerpo escapa cualquier HTML del artículo.
    expect(suyos[0]!.asunto).toContain("Cultura & <b>Territorio</b>");
    expect(suyos[0]!.cuerpoHtml).toContain(
      "Cultura &amp; &lt;b&gt;Territorio&lt;/b&gt;",
    );
    expect(suyos[0]!.cuerpoHtml).not.toContain("<b>Territorio</b>");
    expect(suyos[0]!.cuerpoHtml).toContain(`${BLOG}/beta/`);
    // Enlace «Darte de baja» con el token de32 hex del suscriptor.
    expect(suyos[0]!.cuerpoHtml).toContain(
      "https://api.prueba.test/api/subscribe/baja?token=",
    );
    expect(suyos[0]!.cuerpoHtml).toMatch(/baja\?token=[0-9a-f]{32}/);

    const [fila] = await db
      .select()
      .from(newsletterIssues)
      .where(eq(newsletterIssues.slug, "beta"));
    expect(fila!.destinatarios).toBe(resultado.correos);
  });

  it("no vuelve a enviar artículos ya registrados", async () => {
    process.env.BLOG_URL = BLOG;
    reemplazarFetch([post("alfa")]);
    await procesarBoletin(); // base inicial
    await suscriptor("activo");

    reemplazarFetch([post("alfa")]);
    const segunda = await procesarBoletin();

    expect(segunda.procesados).toBe(0);
    expect(segunda.correos).toBe(0);
    expect(await correosDelBoletin()).toHaveLength(0);
  });

  it("propaga el fallo del índice para que el cron lo reintente", async () => {
    process.env.BLOG_URL = BLOG;
    reemplazarFetch(500);

    await expect(procesarBoletin()).rejects.toThrow("HTTP 500");
  });

  it("el enlace de baja excluye al suscriptor del siguiente envío", async () => {
    process.env.BLOG_URL = BLOG;
    process.env.API_URL = "https://api.prueba.test";
    reemplazarFetch([post("alfa")]);
    await procesarBoletin(); // base inicial
    const activo = await suscriptor("activo");

    reemplazarFetch([post("alfa"), post("beta")]);
    await procesarBoletin();

    const [correo] = (await correosDelBoletin()).filter(
      (c) => c.destinatario === activo,
    );
    const token = /baja\?token=([0-9a-f]{32})/.exec(correo!.cuerpoHtml)?.[1];
    expect(token).toBeTruthy();

    // Quien pulsa el enlace del correo recibe la página de confirmación.
    const app = await buildApp();
    const res = await app.inject({
      method: "GET",
      url: `/api/subscribe/baja?token=${token}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("Baja confirmada");
    await app.close();

    // Siguiente publicación: ya no está activo y no recibe nada más.
    reemplazarFetch([post("alfa"), post("beta"), post("gamma")]);
    const tercera = await procesarBoletin();
    expect(tercera.procesados).toBe(1);
    expect(
      (await correosDelBoletin()).filter((c) => c.destinatario === activo),
    ).toHaveLength(1); // solo los del envío anterior
  });

  it("sin API_URL el pie del correo sale sin enlace de baja", async () => {
    process.env.BLOG_URL = BLOG;
    delete process.env.API_URL;
    reemplazarFetch([post("alfa")]);
    await procesarBoletin(); // base inicial
    const suscrito = await suscriptor("activo");

    reemplazarFetch([post("alfa"), post("beta")]);
    await procesarBoletin();

    const suyos = (await correosDelBoletin()).filter(
      (c) => c.destinatario === suscrito,
    );
    expect(suyos).toHaveLength(1);
    expect(suyos[0]!.cuerpoHtml).not.toContain("baja?token=");
  });
});
