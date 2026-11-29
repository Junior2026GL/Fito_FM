import { z } from "zod";

const password = z.string().min(1).max(200);
// Código de la app (6 dígitos) o de respaldo (XXXXX-XXXXX)
const code = z.string().trim().min(6).max(20);

const bodyOnly = (shape) =>
  z.object({
    body: z.object(shape),
    params: z.object({}),
    query: z.object({})
  });

export const loginSchema = bodyOnly({
  username: z.string().min(3).max(80),
  password: z.string().min(8).max(200)
});

export const loginSecondStepSchema = bodyOnly({
  challenge: z.string().min(20).max(100),
  code
});

export const changePasswordSchema = bodyOnly({
  currentPassword: z.string().min(1).max(100),
  newPassword: z.string().min(8).max(100)
});

export const twoFactorStatusSchema = bodyOnly({});
export const twoFactorSetupSchema = bodyOnly({ password });
export const twoFactorEnableSchema = bodyOnly({ code });
export const twoFactorDisableSchema = bodyOnly({ password, code });
