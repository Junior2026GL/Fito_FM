// Quita la verificación en dos pasos a quien perdió el teléfono y los códigos de respaldo.
// Solo se ejecuta en el servidor. Sin --confirmar únicamente muestra lo que haría.
import { env } from "../src/config/env.js";
import { pool } from "../src/infrastructure/database/connection.js";
import { resetByAdministrator } from "../src/modules/auth/two-factor.service.js";

const args = process.argv.slice(2);
const confirm = args.includes("--confirmar");
const unknown = args.filter((arg) => arg.startsWith("--") && arg !== "--confirmar");
const [username, ...extra] = args.filter((arg) => !arg.startsWith("--"));

const run = async () => {
  if (!username || extra.length || unknown.length) {
    console.error("Uso: npm run reset-2fa -- <usuario> [--confirmar]");
    process.exitCode = 1;
    return;
  }

  console.log(`Base de datos: ${env.DB_NAME} en ${env.DB_HOST}:${env.DB_PORT}`);

  const result = await resetByAdministrator(username, { confirm });

  if (!result) {
    console.error(`No existe el usuario "${username}" en esta base de datos.`);
    process.exitCode = 1;
    return;
  }

  const { user, twoFactorEnabled, lockedMinutes, applied } = result;

  console.log(`Usuario: ${user.username} (${user.name}), ${user.is_active ? "activo" : "inactivo"}`);
  console.log(`Verificación en dos pasos: ${twoFactorEnabled ? "activa" : "no está activa"}`);
  console.log(`Bloqueo: ${lockedMinutes ? `bloqueado ${lockedMinutes} min más` : "sin bloqueo"}`);

  if (applied) {
    console.log("\nHecho: se quitó la verificación en dos pasos y sus códigos de respaldo,");
    console.log("se cerraron sus sesiones, se desbloqueó la cuenta y quedó en la auditoría.");
    return;
  }

  console.log("\nNo se cambió nada. Con --confirmar se hará esto:");
  console.log("  - Quitar la verificación en dos pasos y sus códigos de respaldo");
  console.log("  - Cerrar todas sus sesiones");
  console.log("  - Desbloquear la cuenta");
  console.log("  - Registrarlo en la auditoría");
};

try {
  await run();
} catch (error) {
  // Sin el mensaje completo: un error de base de datos puede incluir la consulta
  console.error(`No se pudo completar (${error.code ?? error.name}).`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
