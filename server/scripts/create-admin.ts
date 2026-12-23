import "dotenv/config";
import { createAdmin } from "../src/services/admins.js";

const [email, nombre] = process.argv.slice(2);
const password = process.env.ADMIN_PASSWORD;

if (!email || !nombre || !password) {
  console.error(
    'Uso: ADMIN_PASSWORD=... npm run admin:create -- correo@ejemplo.com "Nombre Apellido"',
  );
  process.exit(1);
}

const admin = await createAdmin(email, nombre, password);
console.log(`Admin creado: ${admin.email} (id ${admin.id})`);
