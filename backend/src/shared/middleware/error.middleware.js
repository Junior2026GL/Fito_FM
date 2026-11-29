import { env } from "../../config/env.js";

// Mensajes para errores que no generó la aplicación (su texto original puede traer datos enviados
// por el usuario o detalles de la base de datos)
const GENERIC_MESSAGES = {
  400: "No se pudo leer la petición",
  413: "La petición es demasiado grande"
};

// Solo se registra lo que sirve para diagnosticar: nunca el mensaje, el SQL ni el cuerpo
const logError = (error, req, statusCode) => {
  const summary = [
    `[error] ${req.method} ${req.baseUrl}${req.path}`,
    `estado=${statusCode}`,
    `tipo=${error.name ?? "Error"}`,
    error.code ? `codigo=${error.code}` : null
  ]
    .filter(Boolean)
    .join(" ");

  const frames =
    statusCode >= 500
      ? String(error.stack ?? "")
          .split("\n")
          .filter((line) => /^\s+at /.test(line))
      : [];

  console.error([summary, ...frames].join("\n"));
};

export const errorHandler = (error, req, res, _next) => {
  const statusCode = error.statusCode || 500;
  const isOperational = Boolean(error.isOperational);

  if (env.NODE_ENV !== "test" && (!isOperational || statusCode >= 500)) {
    logError(error, req, statusCode);
  }

  res.status(statusCode).json({
    success: false,
    message: isOperational
      ? error.message
      : GENERIC_MESSAGES[statusCode] ?? "Error interno del servidor",
    ...(isOperational && error.details ? { errors: error.details } : {})
  });
};
