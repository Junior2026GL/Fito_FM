import { pool } from "../../infrastructure/database/connection.js";
import { withTransaction } from "../../infrastructure/database/transaction.js";
import { getPagination } from "../../shared/utils/pagination.js";

const MODULES_SUBQUERY = `
  COALESCE(
    (SELECT JSON_ARRAYAGG(m.\`key\`)
     FROM user_modules um
     JOIN modules m ON m.id = um.module_id
     WHERE um.user_id = u.id),
    JSON_ARRAY()
  ) AS modules
`;

const setUserModules = async (connection, userId, moduleKeys) => {
  await connection.execute("DELETE FROM user_modules WHERE user_id = ?", [userId]);

  if (!moduleKeys?.length) return;

  const [rows] = await connection.query(
    `SELECT id, \`key\` FROM modules WHERE \`key\` IN (?)`,
    [moduleKeys]
  );
  if (!rows.length) return;

  const values = rows.map((m) => [userId, m.id]);
  await connection.query("INSERT INTO user_modules (user_id, module_id) VALUES ?", [values]);
};

export const findAll = async ({ page, limit, search, role, active }) => {
  const { page: parsedPage, limit: parsedLimit, offset } = getPagination(page, limit);

  const conditions = [];
  const params = [];

  if (search) {
    conditions.push(
      "(u.name LIKE ? OR u.email LIKE ? OR u.username LIKE ? OR u.job_title LIKE ? OR u.city LIKE ?)"
    );
    params.push(...Array(5).fill(`%${search}%`));
  }

  if (role) {
    conditions.push("u.role = ?");
    params.push(role);
  }

  if (active === "1" || active === "0") {
    conditions.push("u.is_active = ?");
    params.push(Number(active));
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const [[{ total }]] = await pool.execute(
    `SELECT COUNT(*) AS total FROM users u ${where}`,
    params
  );

  const [rows] = await pool.query(
    `SELECT
       u.id, u.name, u.username, u.email, u.job_title, u.phone, u.city, u.role, ${MODULES_SUBQUERY},
       u.is_active, u.created_at, u.updated_at
     FROM users u
     ${where}
     ORDER BY u.created_at DESC
     LIMIT ${parsedLimit} OFFSET ${offset}`,
    params
  );

  const [[globalStats]] = await pool.execute(
    `SELECT
       COUNT(*) AS total_all,
       SUM(is_active = 1) AS active_count,
       SUM(is_active = 0) AS inactive_count,
       SUM(role = 'admin') AS admin_count
     FROM users`
  );

  return {
    data: rows,
    meta: {
      total: Number(total),
      page: parsedPage,
      limit: parsedLimit,
      totalPages: Math.ceil(Number(total) / parsedLimit),
      stats: {
        total: Number(globalStats.total_all),
        active: Number(globalStats.active_count),
        inactive: Number(globalStats.inactive_count),
        admins: Number(globalStats.admin_count)
      }
    }
  };
};

export const findById = async (id) => {
  const [rows] = await pool.execute(
    `SELECT
       u.id, u.name, u.username, u.email, u.job_title, u.phone, u.city, u.role, ${MODULES_SUBQUERY},
       u.is_active, u.created_at, u.updated_at
     FROM users u
     WHERE u.id = ?
     LIMIT 1`,
    [id]
  );
  return rows[0] || null;
};

export const findByEmail = async (email, excludeId = null) => {
  const sql = excludeId
    ? "SELECT id FROM users WHERE email = ? AND id != ? LIMIT 1"
    : "SELECT id FROM users WHERE email = ? LIMIT 1";

  const params = excludeId ? [email, excludeId] : [email];
  const [rows] = await pool.execute(sql, params);
  return rows[0] || null;
};

export const findByUsername = async (username, excludeId = null) => {
  const sql = excludeId
    ? "SELECT id FROM users WHERE username = ? AND id != ? LIMIT 1"
    : "SELECT id FROM users WHERE username = ? LIMIT 1";

  const params = excludeId ? [username, excludeId] : [username];
  const [rows] = await pool.execute(sql, params);
  return rows[0] || null;
};

export const update = async (id, { name, username, email, job_title, phone, city, role, modules }) => {
  await withTransaction(async (connection) => {
    await connection.execute(
      `UPDATE users
       SET name = ?, username = ?, email = ?, job_title = ?, phone = ?, city = ?, role = ?
       WHERE id = ?`,
      [name, username.toLowerCase(), email.toLowerCase(), job_title || null, phone || null, city || null, role, id]
    );
    await setUserModules(connection, id, modules);
  });
  return findById(id);
};

export const create = async ({ name, username, email, job_title, phone, city, passwordHash, role, modules }) => {
  const id = await withTransaction(async (connection) => {
    const [result] = await connection.execute(
      `INSERT INTO users (name, username, email, job_title, phone, city, password_hash, role)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, username.toLowerCase(), email.toLowerCase(), job_title || null, phone || null, city || null, passwordHash, role]
    );
    await setUserModules(connection, result.insertId, modules);
    return result.insertId;
  });
  return findById(id);
};

// Subir token_version cierra todas las sesiones abiertas del usuario
export const bumpTokenVersion = async (id) => {
  await pool.execute("UPDATE users SET token_version = token_version + 1 WHERE id = ?", [id]);
};

export const setActive = async (id, isActive) => {
  await pool.execute(
    `UPDATE users SET is_active = ?, token_version = token_version + 1 WHERE id = ?`,
    [isActive ? 1 : 0, id]
  );
  return findById(id);
};

// Restablecer la contraseña cierra las sesiones y desbloquea la cuenta; no toca el 2FA
export const updatePasswordHash = async (id, passwordHash) => {
  await pool.execute(
    `UPDATE users
     SET password_hash = ?, token_version = token_version + 1,
         failed_login_attempts = 0, locked_until = NULL
     WHERE id = ?`,
    [passwordHash, id]
  );
};
