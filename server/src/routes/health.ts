import type { FastifyPluginAsync } from "fastify";
import { sql } from "drizzle-orm";
import { db } from "../db/index.js";

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get("/health", async (_request, reply) => {
    try {
      await db.execute(sql`select 1`);
      return reply.status(200).send({
        status: "ok",
        database: "up",
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      app.log.error(err, "health: base de datos no disponible");
      return reply.status(503).send({
        status: "degraded",
        database: "down",
        timestamp: new Date().toISOString(),
      });
    }
  });
};
