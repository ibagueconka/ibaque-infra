// Diagnóstico de conexión a PostgreSQL (CJS a propósito, con require)
require("dotenv").config();
const { Client } = require("pg");

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("PG ERR: DATABASE_URL no definida (¿falta .env?)");
  process.exit(1);
}

const c = new Client({ connectionString: url, connectionTimeoutMillis: 5000 });
c.connect()
  .then(() => c.query("select current_database(), current_user, version()"))
  .then((r) => {
    console.log("PG OK:", JSON.stringify(r.rows[0]));
    return c.end();
  })
  .catch((e) => {
    console.error("PG ERR:", e.message);
    process.exit(1);
  });
