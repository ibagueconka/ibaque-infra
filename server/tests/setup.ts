/**
 * Aislamiento de pruebas: modo outbox forzado.
 *
 * Ningún test debe tocar un relay SMTP real: los tests de correo verifican que
 * los mensajes queden encolados en la bandeja (`emails`), no que se entreguen.
 * `src/db/index.ts` hace `import "dotenv/config"`, de modo que al importar la
 * BD en un test se cargaría el `.env` local (que en desarrollo trae el relay
 * real) y los envíos colgarían hasta agotar el `connectionTimeout`.
 *
 * Al fijar estas variables aquí —antes de que el archivo de test importe la
 * BD— el `.env` queda anulado: dotenv no pisa variables ya definidas. Así las
 * pruebas quedan herméticas sin importar quién ni dónde se ejecuten.
 */
process.env.SMTP_HOST = "";
process.env.SMTP_USER = "";
process.env.SMTP_PASS = "";
process.env.SMTP_FROM = "";
