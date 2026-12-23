import "dotenv/config";
import argon2 from "argon2";
import { eq } from "drizzle-orm";
import { db } from "../src/db/index.js";
import { admins, sessions } from "../src/db/schema.js";
import { normalizeEmail } from "../src/lib/validation.js";

const email = process.argv[2];
const password = process.env.ADMIN_PASSWORD;

if (!email || !password) {
  console.error(
    'Uso: $env:ADMIN_PASSWORD="..."; npm run admin:password -- correo@ejemplo.com',
  );
  process.exit(1);
}

const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
const actualizados = await db
  .update(admins)
  .set({ passwordHash })
  .where(eq(admins.email, normalizeEmail(email)))
  .returning({ id: admins.id });

if (actualizados.length === 0) {
  console.error(`No existe ningún administrador con correo ${email}`);
  process.exit(1);
}

// Revoca las sesiones abiertas al rotar la credencial.
const revocadas = await db
  .delete(sessions)
  .where(eq(sessions.adminId, actualizados[0]!.id))
  .returning({ id: sessions.id });

// Verificación: releer el hash almacenado y comprobarlo contra la nueva clave.
const filas = await db
  .select()
  .from(admins)
  .where(eq(admins.email, normalizeEmail(email)));
const ok = await argon2.verify(filas[0]!.passwordHash, password);
if (!ok) {
  console.error("La verificación del hash almacenado falló.");
  process.exit(1);
}

console.log(
  `Contraseña actualizada y verificada: ${email} (id ${filas[0]!.id}, sesiones revocadas: ${revocadas.length})`,
);
process.exit(0);
