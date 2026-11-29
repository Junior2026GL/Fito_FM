import jwt from "jsonwebtoken";

import { env } from "../../config/env.js";

const ACCESS_TYPE = "access";

export const signAccessToken = (user) =>
  jwt.sign(
    {
      typ: ACCESS_TYPE,
      sub: user.id,
      name: user.name,
      role: user.role,
      modules: user.modules ?? [],
      ver: user.token_version
    },
    env.JWT_SECRET,
    { algorithm: "HS256", expiresIn: env.JWT_EXPIRES_IN }
  );

/** Solo acepta tokens de sesión: uno emitido para otro propósito no sirve para la API. */
export const verifyAccessToken = (token) => {
  const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });

  if (payload.typ !== ACCESS_TYPE) {
    throw new Error("Tipo de token no válido");
  }

  return payload;
};
