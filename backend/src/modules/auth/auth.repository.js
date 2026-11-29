import { pool } from "../../infrastructure/database/connection.js";

const AUTH_USER_SELECT = `
  SELECT
    u.id,
    u.name,
    u.username,
    u.email,
    u.password_hash,
    u.role,
    u.is_active,
    u.token_version,
    COALESCE(
      (SELECT JSON_ARRAYAGG(m.\`key\`)
       FROM user_modules um
       JOIN modules m ON m.id = um.module_id
       WHERE um.user_id = u.id),
      JSON_ARRAY()
    ) AS modules
  FROM users u`;

export const findUserByUsername = async (username) => {
  const [rows] = await pool.execute(
    `${AUTH_USER_SELECT}
     WHERE u.username = ?
       AND u.is_active = 1
     LIMIT 1`,
    [username]
  );

  return rows[0] || null;
};

export const findActiveUserById = async (id, executor = pool) => {
  const [rows] = await executor.execute(
    `${AUTH_USER_SELECT}
     WHERE u.id = ?
       AND u.is_active = 1
     LIMIT 1`,
    [id]
  );

  return rows[0] || null;
};

// Para el script de recuperación: incluye las cuentas desactivadas
export const findAnyUserByUsername = async (username) => {
  const [rows] = await pool.execute(
    "SELECT id, name, username, role, is_active FROM users WHERE username = ? LIMIT 1",
    [username]
  );

  return rows[0] || null;
};

// Bloquea la fila del usuario hasta el final de la transacción. Todas las operaciones que
// cambian el 2FA o la sesión empiezan por aquí, así se ejecutan de una en una y sin interbloqueos.
export const lockUser = async (connection, id) => {
  const [rows] = await connection.execute(
    "SELECT id, is_active, token_version FROM users WHERE id = ? FOR UPDATE",
    [id]
  );

  return rows[0] || null;
};

// Subir la versión cierra todas las sesiones abiertas del usuario
export const bumpTokenVersion = async (connection, id) => {
  await connection.execute("UPDATE users SET token_version = token_version + 1 WHERE id = ?", [id]);
};

// Al cambiar la contraseña se sube la versión: las demás sesiones del usuario quedan cerradas
export const updatePasswordHash = async (connection, id, passwordHash) => {
  await connection.execute(
    "UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?",
    [passwordHash, id]
  );
};
