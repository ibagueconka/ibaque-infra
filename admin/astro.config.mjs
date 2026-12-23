import process from "node:process";
import { defineConfig } from "astro/config";
import node from "@astrojs/node";

// Panel de administración: SSR (consumo de la API con cookies httpOnly
// desde el servidor) y adaptador Node en modo standalone.
//
// security.allowedDomains (Fase 5): detrás de Caddy la petición llega al
// contenedor por http, y sin esta lista Astro ignora X-Forwarded-Proto/Host,
// ve un origen http y `checkOrigin` rechaza los POST con 403
// («Cross-site POST form submissions are forbidden»). El dominio real llega
// del build arg DOMINIO_PANEL (docker-compose → .env); panel.localhost
// cubre el ensayo local.
const panel = process.env.DOMINIO_PANEL;

export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
  session: false,
  security: {
    allowedDomains: [
      { hostname: "panel.localhost", protocol: "https" },
      ...(panel && panel !== "panel.localhost"
        ? [{ hostname: panel, protocol: "https" }]
        : []),
    ],
  },
});
