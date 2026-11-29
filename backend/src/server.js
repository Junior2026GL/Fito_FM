import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { testDatabaseConnection } from "./infrastructure/database/connection.js";
import { isTwoFactorAvailable } from "./shared/security/two-factor-crypto.js";

const startServer = async () => {
  try {
    await testDatabaseConnection();

    if (!isTwoFactorAvailable()) {
      console.warn(
        "TOTP_ENC_KEY falta o no es válida (mínimo 32 caracteres y distinta de JWT_SECRET): " +
          "la verificación en dos pasos no estará disponible."
      );
    }

    const app = createApp();

    app.listen(env.PORT, () => {
      console.log(`Servidor fito_fm ejecutándose en http://localhost:${env.PORT}`);
    });
  } catch (error) {
    console.error("No se pudo iniciar el servidor:", error);
    process.exit(1);
  }
};

startServer();
