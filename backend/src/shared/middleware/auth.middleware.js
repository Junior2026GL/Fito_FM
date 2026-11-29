import { pool } from "../../infrastructure/database/connection.js";
import { verifyAccessToken } from "../security/token.js";

const unauthorized = (res, message) =>
  res.status(401).json({ success: false, message });

export const requireAuth = async (req, res, next) => {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    return unauthorized(res, "Token de autenticación requerido");
  }

  let payload;

  try {
    payload = verifyAccessToken(authorization.slice(7));
  } catch {
    return unauthorized(res, "Token inválido o vencido");
  }

  let account;

  try {
    // La sesión solo es válida si la cuenta sigue activa y la versión del token coincide con la
    // actual (cambia con la contraseña, el 2FA, la desactivación o los permisos).
    const [rows] = await pool.execute(
      "SELECT is_active, token_version, role FROM users WHERE id = ? LIMIT 1",
      [payload.sub]
    );
    account = rows[0];
  } catch (error) {
    return next(error);
  }

  if (!account || !account.is_active || account.token_version !== payload.ver) {
    return unauthorized(res, "Tu sesión ya no es válida. Inicia sesión nuevamente");
  }

  // El rol que vale es el de la base de datos, no el que viaja en el token
  req.user = { ...payload, role: account.role };
  next();
};
