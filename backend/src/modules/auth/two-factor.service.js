import bcrypt from "bcryptjs";

import { TOTP_ISSUER } from "../../config/constants.js";
import { withTransaction } from "../../infrastructure/database/transaction.js";
import { AppError } from "../../shared/errors/app-error.js";
import { signAccessToken } from "../../shared/security/token.js";
import {
  base32Encode,
  buildOtpauthUri,
  generateSecret,
  verifyTotp
} from "../../shared/security/totp.js";
import {
  decryptSecret,
  encryptSecret,
  generateBackupCodes,
  hashBackupCode,
  isTwoFactorAvailable,
  normalizeBackupCode,
  requireTwoFactorAvailable
} from "../../shared/security/two-factor-crypto.js";
import * as auditoriaService from "../auditoria/auditoria.service.js";
import * as authRepository from "./auth.repository.js";
import { failAttempt, lockedMinutes, resetAttempts, startAttempt } from "./login-guard.js";
import * as repository from "./two-factor.repository.js";

// En rutas con sesión se responde 400 (no 401): un 401 haría que el frontend cerrara la sesión
const WRONG_SETUP_CODE = "El código es incorrecto. Revisa que la hora de tu teléfono sea automática.";
const WRONG_CREDENTIALS = "La contraseña o el código son incorrectos";
const SETUP_EXPIRED = "La activación venció o no se ha iniciado. Empieza de nuevo.";
const ALREADY_ENABLED = "La verificación en dos pasos ya está activa";
const NOT_ENABLED = "La verificación en dos pasos no está activa";

/** Dentro de una transacción: hace que se deshaga todo y que el intento cuente como fallido. */
export class InvalidCodeError extends Error {}

/** La sesión que pide el cambio debe seguir siendo válida en el momento de aplicarlo. */
export const assertCurrentSession = (account, sessionVersion) => {
  if (!account?.is_active || account.token_version !== sessionVersion) {
    throw new AppError("Tu sesión ya no es válida. Inicia sesión nuevamente", 401);
  }
};

/**
 * Comprueba un código de la app o de respaldo y lo marca como usado.
 * Devuelve el método ("app" o "respaldo") o null si no es válido o ya se usó.
 */
export const consumeCode = async (connection, record, code) => {
  const userId = record.user_id;
  const digits = code.replace(/\s/g, "");

  if (/^\d{6}$/.test(digits)) {
    const step = verifyTotp(decryptSecret(record.secret_encrypted, userId), digits);
    if (step === null) return null;

    return (await repository.consumeTotpStep(connection, userId, step)) ? "app" : null;
  }

  const backupCode = normalizeBackupCode(code);
  if (!backupCode) return null;

  const used = await repository.consumeBackupCode(connection, userId, hashBackupCode(backupCode, userId));
  return used ? "respaldo" : null;
};

const findUser = async (userId) => {
  const user = await authRepository.findActiveUserById(userId);
  if (!user) throw new AppError("Usuario no encontrado", 404);
  return user;
};

const audit = (user, action, { ip, details } = {}, executor) =>
  auditoriaService.logEvent(
    {
      action,
      entity: "auth",
      entityId: user.id,
      userId: user.id,
      userName: user.name,
      details,
      ipAddress: ip
    },
    executor
  );

export const getStatus = async (userId) => {
  const record = await repository.findByUserId(userId);
  const enabled = Boolean(record?.is_enabled);

  return {
    available: isTwoFactorAvailable(),
    enabled,
    enabledAt: enabled ? record.enabled_at : null,
    backupCodesRemaining: enabled ? await repository.countUnusedBackupCodes(userId) : 0
  };
};

/** Paso 1 de la activación: confirma la contraseña y genera un secreto pendiente. */
export const setup = async (userId, sessionVersion, { password }, { ip } = {}) => {
  requireTwoFactorAvailable();

  const user = await findUser(userId);

  if ((await repository.findByUserId(user.id))?.is_enabled) {
    throw new AppError(ALREADY_ENABLED, 409);
  }

  const attempt = await startAttempt(user, { ip });

  if (!(await bcrypt.compare(password, user.password_hash))) {
    await failAttempt(user, attempt, {
      ip,
      action: "password_failed",
      error: new AppError("La contraseña es incorrecta", 400)
    });
  }

  await resetAttempts(user.id);

  const secret = generateSecret();
  const encrypted = encryptSecret(secret, user.id);

  await withTransaction(async (connection) => {
    assertCurrentSession(await authRepository.lockUser(connection, user.id), sessionVersion);

    if ((await repository.findByUserId(user.id, connection))?.is_enabled) {
      throw new AppError(ALREADY_ENABLED, 409);
    }

    await repository.savePendingSecret(connection, user.id, encrypted);
  });

  const base32 = base32Encode(secret);

  return {
    secret: base32,
    otpauthUri: buildOtpauthUri({ secret: base32, account: user.username, issuer: TOTP_ISSUER }),
    expiresIn: repository.SETUP_SECONDS
  };
};

/** Paso 2: con un código correcto se activa, se crean los códigos de respaldo y se cierran las demás sesiones. */
export const enable = async (userId, sessionVersion, { code }, { ip } = {}) => {
  requireTwoFactorAvailable();

  const user = await findUser(userId);
  const pending = await repository.findByUserId(user.id);

  if (pending?.is_enabled) throw new AppError(ALREADY_ENABLED, 409);
  if (!pending?.setup_valid) throw new AppError(SETUP_EXPIRED, 400);

  const attempt = await startAttempt(user, { ip });

  try {
    return await withTransaction(async (connection) => {
      assertCurrentSession(await authRepository.lockUser(connection, user.id), sessionVersion);

      const record = await repository.findByUserId(user.id, connection);
      if (record?.is_enabled) throw new AppError(ALREADY_ENABLED, 409);
      if (!record?.setup_valid) throw new AppError(SETUP_EXPIRED, 400);

      const secret = decryptSecret(record.secret_encrypted, user.id);
      const step = verifyTotp(secret, code.replace(/\s/g, ""));
      if (step === null) throw new InvalidCodeError();

      if (!(await repository.enable(connection, user.id, step))) {
        throw new AppError(SETUP_EXPIRED, 400);
      }

      const backupCodes = generateBackupCodes();
      await repository.replaceBackupCodes(
        connection,
        user.id,
        backupCodes.map((backupCode) => hashBackupCode(backupCode, user.id))
      );
      await authRepository.bumpTokenVersion(connection, user.id);
      await resetAttempts(user.id, connection);
      await audit(user, "2fa_enable", { ip }, connection);

      const updated = await authRepository.findActiveUserById(user.id, connection);
      return { token: signAccessToken(updated), backupCodes };
    });
  } catch (error) {
    if (!(error instanceof InvalidCodeError)) throw error;

    return failAttempt(user, attempt, {
      ip,
      action: "2fa_failed",
      error: new AppError(WRONG_SETUP_CODE, 400)
    });
  }
};

/** Desactivar exige la contraseña y un código (de la app o de respaldo). */
export const disable = async (userId, sessionVersion, { password, code }, { ip } = {}) => {
  requireTwoFactorAvailable();

  const user = await findUser(userId);

  if (!(await repository.findByUserId(user.id))?.is_enabled) {
    throw new AppError(NOT_ENABLED, 409);
  }

  const attempt = await startAttempt(user, { ip });
  const wrong = new AppError(WRONG_CREDENTIALS, 400);

  if (!(await bcrypt.compare(password, user.password_hash))) {
    await failAttempt(user, attempt, { ip, action: "password_failed", error: wrong });
  }

  try {
    return await withTransaction(async (connection) => {
      assertCurrentSession(await authRepository.lockUser(connection, user.id), sessionVersion);

      const record = await repository.findByUserId(user.id, connection);
      if (!record?.is_enabled) throw new AppError(NOT_ENABLED, 409);

      const method = await consumeCode(connection, record, code);
      if (!method) throw new InvalidCodeError();

      await repository.remove(connection, user.id);
      await authRepository.bumpTokenVersion(connection, user.id);
      await resetAttempts(user.id, connection);
      await audit(user, "2fa_disable", { ip, details: { method } }, connection);

      const updated = await authRepository.findActiveUserById(user.id, connection);
      return { token: signAccessToken(updated) };
    });
  } catch (error) {
    if (!(error instanceof InvalidCodeError)) throw error;

    return failAttempt(user, attempt, { ip, action: "2fa_failed", error: wrong });
  }
};

/**
 * Recuperación para quien perdió el teléfono y los códigos. Solo la usa el script del servidor
 * (scripts/reset-2fa.js); no tiene ruta web. Sin `confirm` no modifica nada.
 */
export const resetByAdministrator = async (username, { confirm = false } = {}) => {
  const user = await authRepository.findAnyUserByUsername(username);
  if (!user) return null;

  const record = await repository.findByUserId(user.id);
  const summary = {
    user,
    twoFactorEnabled: Boolean(record?.is_enabled),
    lockedMinutes: await lockedMinutes(user.id),
    applied: false
  };

  if (!confirm) return summary;

  await withTransaction(async (connection) => {
    await authRepository.lockUser(connection, user.id);
    await repository.remove(connection, user.id);
    await authRepository.bumpTokenVersion(connection, user.id);
    await resetAttempts(user.id, connection);
    await auditoriaService.logEvent(
      {
        action: "2fa_reset",
        entity: "auth",
        entityId: user.id,
        userName: "Script del servidor",
        details: { name: user.name }
      },
      connection
    );
  });

  return { ...summary, applied: true };
};
