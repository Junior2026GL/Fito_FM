// Consultas de las tablas user_two_factor y user_two_factor_backup_codes.
// Las fechas se comparan siempre con el reloj de la base de datos (UTC_TIMESTAMP).
import { pool } from "../../infrastructure/database/connection.js";

const CHALLENGE_MINUTES = 5;
const SETUP_MINUTES = 10;

export const CHALLENGE_SECONDS = CHALLENGE_MINUTES * 60;
export const SETUP_SECONDS = SETUP_MINUTES * 60;

const changedOneRow = ([result]) => result.affectedRows === 1;

export const findByUserId = async (userId, executor = pool) => {
  const [rows] = await executor.execute(
    `SELECT user_id, secret_encrypted, is_enabled, enabled_at,
            COALESCE(setup_expires_at > UTC_TIMESTAMP(), 0) AS setup_valid
     FROM user_two_factor
     WHERE user_id = ?
     LIMIT 1`,
    [userId]
  );

  return rows[0] || null;
};

// ── Retos del segundo paso ──

// Un reto nuevo reemplaza al anterior
export const saveChallenge = async (userId, challengeHash, tokenVersion) =>
  changedOneRow(
    await pool.execute(
      `UPDATE user_two_factor
       SET challenge_hash = ?,
           challenge_expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${CHALLENGE_MINUTES} MINUTE),
           challenge_token_version = ?
       WHERE user_id = ? AND is_enabled = 1`,
      [challengeHash, tokenVersion, userId]
    )
  );

// Deja de valer si venció, si la cuenta se desactivó o si cambió la versión de sesión
export const findByChallenge = async (challengeHash) => {
  const [rows] = await pool.execute(
    `SELECT t.user_id, t.challenge_token_version
     FROM user_two_factor t
     JOIN users u ON u.id = t.user_id
     WHERE t.challenge_hash = ?
       AND t.challenge_expires_at > UTC_TIMESTAMP()
       AND t.is_enabled = 1
       AND u.is_active = 1
       AND u.token_version = t.challenge_token_version
     LIMIT 1`,
    [challengeHash]
  );

  return rows[0] || null;
};

export const consumeChallenge = async (connection, userId, challengeHash) =>
  changedOneRow(
    await connection.execute(
      `UPDATE user_two_factor
       SET challenge_hash = NULL, challenge_expires_at = NULL, challenge_token_version = NULL
       WHERE user_id = ?
         AND challenge_hash = ?
         AND challenge_expires_at > UTC_TIMESTAMP()
         AND is_enabled = 1`,
      [userId, challengeHash]
    )
  );

export const clearChallenge = async (userId) => {
  await pool.execute(
    `UPDATE user_two_factor
     SET challenge_hash = NULL, challenge_expires_at = NULL, challenge_token_version = NULL
     WHERE user_id = ?`,
    [userId]
  );
};

// ── Activación ──

export const savePendingSecret = async (connection, userId, secretEncrypted) => {
  await connection.execute(
    `INSERT INTO user_two_factor (user_id, secret_encrypted, is_enabled, setup_expires_at)
     VALUES (?, ?, 0, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${SETUP_MINUTES} MINUTE))
     ON DUPLICATE KEY UPDATE
       secret_encrypted = ?,
       is_enabled = 0,
       last_used_step = NULL,
       setup_expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${SETUP_MINUTES} MINUTE),
       enabled_at = NULL`,
    [userId, secretEncrypted, secretEncrypted]
  );
};

export const enable = async (connection, userId, step) =>
  changedOneRow(
    await connection.execute(
      `UPDATE user_two_factor
       SET is_enabled = 1, enabled_at = UTC_TIMESTAMP(), last_used_step = ?, setup_expires_at = NULL
       WHERE user_id = ? AND is_enabled = 0 AND setup_expires_at > UTC_TIMESTAMP()`,
      [step, userId]
    )
  );

export const remove = async (connection, userId) => {
  await connection.execute("DELETE FROM user_two_factor_backup_codes WHERE user_id = ?", [userId]);
  await connection.execute("DELETE FROM user_two_factor WHERE user_id = ?", [userId]);
};

// ── Códigos ──

// Cada intervalo se acepta una sola vez, y nunca uno anterior al último usado
export const consumeTotpStep = async (connection, userId, step) =>
  changedOneRow(
    await connection.execute(
      `UPDATE user_two_factor
       SET last_used_step = ?
       WHERE user_id = ? AND is_enabled = 1 AND (last_used_step IS NULL OR last_used_step < ?)`,
      [step, userId, step]
    )
  );

export const consumeBackupCode = async (connection, userId, codeHash) =>
  changedOneRow(
    await connection.execute(
      `UPDATE user_two_factor_backup_codes
       SET used_at = UTC_TIMESTAMP()
       WHERE user_id = ? AND code_hash = ? AND used_at IS NULL`,
      [userId, codeHash]
    )
  );

export const replaceBackupCodes = async (connection, userId, codeHashes) => {
  await connection.execute("DELETE FROM user_two_factor_backup_codes WHERE user_id = ?", [userId]);
  await connection.query(
    "INSERT INTO user_two_factor_backup_codes (user_id, code_hash) VALUES ?",
    [codeHashes.map((hash) => [userId, hash])]
  );
};

export const countUnusedBackupCodes = async (userId) => {
  const [[row]] = await pool.execute(
    "SELECT COUNT(*) AS total FROM user_two_factor_backup_codes WHERE user_id = ? AND used_at IS NULL",
    [userId]
  );

  return Number(row.total);
};
