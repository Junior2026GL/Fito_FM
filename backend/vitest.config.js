import { configDefaults, defineConfig } from "vitest/config";

// `npm test` no necesita MySQL. Las pruebas con base de datos van aparte: `npm run test:db`
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, "tests/db/**"]
  }
});
