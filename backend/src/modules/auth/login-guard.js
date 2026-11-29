// Bloqueo por intentos fallidos. Cada intento se reserva en la base ANTES de comprobar la
// contraseña o el código, así varias peticiones simultáneas no pueden pasar del máximo.
import { pool } from "../../infrastructure/database/connection.js";
import { AppError } from "../../shared/errors/app-error.js";
import * as auditoriaService from "../auditoria/auditoria.service.js";
import * as twoFactorRepository from "./two-factor.repository.js";

export const MAX_ATTEMPTS = 3;
export const LOCK_MINUTES = 15;

/** Devuelve el número de intento reservado (1 a MAX_ATTEMPTS) o null si la cuenta está bloqueada. */
const reserveAttempt = async (userId) => {
  // MySQL asigna de izquierda a derecha: locked_until ya ve el contador nuevo.
  // LAST_INSERT_ID(x) devuelve ese contador en la misma operación.
  const [result] = await pool.execute(
    `UPDATE users
     SET failed_login_attempts = LAST_INSERT_ID(IF(locked_until IS NULL, failed_login_attempts + 1, 1)),
         locked_until = IF(failed_login_attempts >= ${MAX_ATTEMPTS},
                           DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${LOCK_MINUTES} MINUTE),
                           NULL),
         updated_at = updated_at
     WHERE id = ? AND (locked_until IS NULL OR locked_until <= UTC_TIMESTAMP())`,
    [userId]
  );

  return result.affectedRows === 1 ? Number(result.insertId) : null;
};

/** Devuelve solo la reserva propia, sin borrar los fallos anteriores. */
export const releaseAttempt = async (userId) => {
  await pool.execute(
    `UPDATE users
     SET failed_login_attempts = IF(failed_login_attempts > 0, failed_login_attempts - 1, 0),
         locked_until = IF(failed_login_attempts >= ${MAX_ATTEMPTS}, locked_until, NULL),
         updated_at = updated_at
     WHERE id = ?`,
    [userId]
  );
};

export const resetAttempts = async (userId, executor = pool) => {
  await executor.execute(
    `UPDATE users
     SET failed_login_attempts = 0, locked_until = NULL, updated_at = updated_at
     WHERE id = ?`,
    [userId]
  );
};

/** Minutos que faltan para que termine el bloqueo (0 si no está bloqueada). */
export const lockedMinutes = async (userId) => {
  const [rows] = await pool.execute(
    `SELECT CEIL(GREATEST(TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), locked_until), 0) / 60) AS minutes
     FROM users WHERE id = ?`,
    [userId]
  );

  return Number(rows[0]?.minutes ?? 0);
};

const lockedError = (minutes) =>
  new AppError(
    `Cuenta bloqueada por demasiados intentos fallidos. Inténtalo de nuevo en ${minutes} ${
      minutes === 1 ? "minuto" : "minutos"
    }.`,
    429
  );

const audit = (user, action, ip) =>
  auditoriaService.logEvent({
    action,
    entity: "auth",
    entityId: user.id,
    userId: user.id,
    userName: user.name,
    ipAddress: ip
  });

export const startAttempt = async (user, { ip } = {}) => {
  const attempt = await reserveAttempt(user.id);

  if (attempt === null) {
    await audit(user, "login_blocked", ip);
    throw lockedError(Math.max(await lockedMinutes(user.id), 1));
  }

  return attempt;
};

/** Registra el fallo y lanza el error que corresponde: el indicado o el de cuenta bloqueada. */
export const failAttempt = async (user, attempt, { ip, action, error }) => {
  await audit(user, action, ip);

  if (attempt >= MAX_ATTEMPTS) {
    const minutes = await lockedMinutes(user.id);

    if (minutes > 0) {
      await twoFactorRepository.clearChallenge(user.id);
      await audit(user, "account_locked", ip);
      throw lockedError(minutes);
    }
  }

  throw error;
};
