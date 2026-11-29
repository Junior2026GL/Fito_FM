import rateLimit from "express-rate-limit";
import { env } from "../../config/env.js";

const quarterHourLimiter = ({ limit, message, keyGenerator }) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    message: { success: false, message }
  });

export const loginLimiter = quarterHourLimiter({
  limit: 50,
  message: "Demasiados intentos de inicio de sesión. Intenta nuevamente en 15 minutos."
});

export const secondStepLimiter = quarterHourLimiter({
  limit: 30,
  message: "Demasiados intentos de verificación. Intenta nuevamente en 15 minutos."
});

// Por usuario: va siempre después de requireAuth
export const twoFactorManagementLimiter = quarterHourLimiter({
  limit: 20,
  keyGenerator: (req) => `user:${req.user.sub}`,
  message: "Demasiadas solicitudes sobre la verificación en dos pasos. Intenta nuevamente en 15 minutos."
});

// Límite general de la API por IP (el login tiene además su propio límite, más estricto).
// El endpoint de salud queda fuera para no bloquear los chequeos del hosting.
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: env.API_RATE_LIMIT_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  skip: (req) => req.path === "/health",
  message: {
    success: false,
    message: "Demasiadas peticiones. Espera un momento e inténtalo de nuevo."
  }
});
