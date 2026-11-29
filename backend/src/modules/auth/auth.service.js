import bcrypt from "bcryptjs";

import { withTransaction } from "../../infrastructure/database/transaction.js";
import { AppError } from "../../shared/errors/app-error.js";
import { signAccessToken } from "../../shared/security/token.js";
import {
  generateChallenge,
  hashChallenge,
  requireTwoFactorAvailable
} from "../../shared/security/two-factor-crypto.js";
import * as auditoriaService from "../auditoria/auditoria.service.js";
import * as authRepository from "./auth.repository.js";
import { failAttempt, releaseAttempt, resetAttempts, startAttempt } from "./login-guard.js";
import * as twoFactorRepository from "./two-factor.repository.js";
import { assertCurrentSession, consumeCode, InvalidCodeError } from "./two-factor.service.js";

// Se compara contra este hash cuando el usuario no existe, para tardar lo mismo que con uno real
const DUMMY_HASH = bcrypt.hashSync("usuario-inexistente", 12);

const wrongCredentials = () => new AppError("Credenciales incorrectas", 401);

const challengeExpired = () =>
  new AppError("La verificación venció o ya no es válida. Inicia sesión de nuevo.", 401);

const buildSession = (user) => ({
  token: signAccessToken(user),
  user: {
    id: user.id,
    name: user.name,
    username: user.username,
    email: user.email,
    role: user.role,
    modules: user.modules ?? []
  }
});

const loginEvent = (user, ip, details) => ({
  action: "login",
  entity: "auth",
  userId: user.id,
  userName: user.name,
  details,
  ipAddress: ip
});

/**
 * Paso 1. Sin 2FA devuelve la sesión; con 2FA devuelve solo un reto para el paso 2.
 */
export const login = async ({ username, password }, { ip } = {}) => {
  const user = await authRepository.findUserByUsername(username);

  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH);
    // No se guarda lo escrito: podría ser una contraseña puesta en el campo equivocado
    await auditoriaService.logEvent({
      action: "login_failed",
      entity: "auth",
      userName: "(usuario desconocido)",
      ipAddress: ip
    });
    throw wrongCredentials();
  }

  const attempt = await startAttempt(user, { ip });

  if (!(await bcrypt.compare(password, user.password_hash))) {
    await failAttempt(user, attempt, { ip, action: "login_failed", error: wrongCredentials() });
  }

  const twoFactor = await twoFactorRepository.findByUserId(user.id);

  if (twoFactor?.is_enabled) {
    // La contraseña correcta no reinicia el contador: falta el segundo factor
    await releaseAttempt(user.id);
    requireTwoFactorAvailable();

    const challenge = generateChallenge();
    const saved = await twoFactorRepository.saveChallenge(
      user.id,
      hashChallenge(challenge),
      user.token_version
    );
    if (!saved) throw challengeExpired();

    return {
      twoFactorRequired: true,
      challenge,
      expiresIn: twoFactorRepository.CHALLENGE_SECONDS
    };
  }

  await resetAttempts(user.id);
  await auditoriaService.logEvent(loginEvent(user, ip));

  return buildSession(user);
};

/** Paso 2: reto + código de la app o de respaldo. */
export const loginSecondStep = async ({ challenge, code }, { ip } = {}) => {
  requireTwoFactorAvailable();

  const challengeHash = hashChallenge(challenge);
  const pending = await twoFactorRepository.findByChallenge(challengeHash);
  if (!pending) throw challengeExpired();

  const user = await authRepository.findActiveUserById(pending.user_id);
  if (!user) throw challengeExpired();

  const attempt = await startAttempt(user, { ip });
  let session;

  try {
    session = await withTransaction(async (connection) => {
      const account = await authRepository.lockUser(connection, user.id);

      const stillValid =
        account?.is_active && account.token_version === pending.challenge_token_version;

      // Si otra petición consumió el reto primero, aquí no se actualiza ninguna fila
      if (!stillValid || !(await twoFactorRepository.consumeChallenge(connection, user.id, challengeHash))) {
        return null;
      }

      const record = await twoFactorRepository.findByUserId(user.id, connection);
      const method = await consumeCode(connection, record, code);
      // Al deshacer la transacción, el reto vuelve a quedar disponible
      if (!method) throw new InvalidCodeError();

      await resetAttempts(user.id, connection);
      await auditoriaService.logEvent(loginEvent(user, ip, { method }), connection);

      return buildSession(await authRepository.findActiveUserById(user.id, connection));
    });
  } catch (error) {
    if (!(error instanceof InvalidCodeError)) throw error;

    return failAttempt(user, attempt, {
      ip,
      action: "2fa_failed",
      error: new AppError("El código es incorrecto o ya se usó", 400)
    });
  }

  if (!session) {
    await releaseAttempt(user.id);
    throw challengeExpired();
  }

  return session;
};

export const changePassword = async (
  userId,
  sessionVersion,
  { currentPassword, newPassword },
  { ip } = {}
) => {
  const user = await authRepository.findActiveUserById(userId);

  if (!user) {
    throw new AppError("Usuario no encontrado", 404);
  }

  const attempt = await startAttempt(user, { ip });

  if (!(await bcrypt.compare(currentPassword, user.password_hash))) {
    await failAttempt(user, attempt, {
      ip,
      action: "password_failed",
      error: new AppError("La contraseña actual es incorrecta", 400)
    });
  }

  const twoFactor = await twoFactorRepository.findByUserId(user.id);
  await (twoFactor?.is_enabled ? releaseAttempt(user.id) : resetAttempts(user.id));

  if (currentPassword === newPassword) {
    throw new AppError("La nueva contraseña debe ser diferente a la actual", 400);
  }

  const newHash = await bcrypt.hash(newPassword, 12);

  // Cambiar la contraseña no toca el 2FA; sí cierra las demás sesiones y anula retos pendientes
  const updated = await withTransaction(async (connection) => {
    assertCurrentSession(await authRepository.lockUser(connection, user.id), sessionVersion);
    await authRepository.updatePasswordHash(connection, user.id, newHash);
    await auditoriaService.logEvent(
      {
        action: "password_change",
        entity: "user",
        entityId: user.id,
        userId: user.id,
        userName: user.name,
        ipAddress: ip
      },
      connection
    );

    return authRepository.findActiveUserById(user.id, connection);
  });

  // Las demás sesiones quedaron cerradas; se entrega un token nuevo para esta sesión
  return { token: signAccessToken(updated) };
};
