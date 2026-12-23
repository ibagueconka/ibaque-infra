import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Fuerza el modo outbox en todas las pruebas: ningún test toca un relay
    // SMTP real. Ver tests/setup.ts.
    setupFiles: ["./tests/setup.ts"],
  },
});
