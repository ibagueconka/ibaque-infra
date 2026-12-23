import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.js";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL no definida (crea server/.env a partir de .env.example)");
}

export const pool = new Pool({ connectionString });

export const db = drizzle(pool, { schema });
