import { defineConfig } from "vitest/config";

// Pruebas contra una instancia de MySQL temporal que se crea y se borra en cada ejecución
export default defineConfig({
  test: {
    include: ["tests/db/**/*.test.js"],
    globalSetup: ["tests/db/global-setup.js"],
    fileParallelism: false,
    testTimeout: 60000,
    hookTimeout: 60000
  }
});
