import { Router } from "express";
import {
  login,
  loginSecondStep,
  changePassword,
  getTwoFactorStatus,
  setupTwoFactor,
  enableTwoFactor,
  disableTwoFactor
} from "./auth.controller.js";
import { validate } from "../../shared/middleware/validate.middleware.js";
import {
  loginSchema,
  loginSecondStepSchema,
  changePasswordSchema,
  twoFactorStatusSchema,
  twoFactorSetupSchema,
  twoFactorEnableSchema,
  twoFactorDisableSchema
} from "./auth.schema.js";
import { requireAuth } from "../../shared/middleware/auth.middleware.js";
import { noStore } from "../../shared/middleware/no-store.middleware.js";
import {
  loginLimiter,
  secondStepLimiter,
  twoFactorManagementLimiter
} from "../../shared/middleware/rate-limit.middleware.js";

export const authRoutes = Router();

authRoutes.use(noStore);

authRoutes.post("/login", loginLimiter, validate(loginSchema), login);
authRoutes.post("/login/2fa", secondStepLimiter, validate(loginSecondStepSchema), loginSecondStep);
authRoutes.post("/change-password", requireAuth, validate(changePasswordSchema), changePassword);

authRoutes.get("/2fa", requireAuth, validate(twoFactorStatusSchema), getTwoFactorStatus);
authRoutes.post(
  "/2fa/setup",
  requireAuth,
  twoFactorManagementLimiter,
  validate(twoFactorSetupSchema),
  setupTwoFactor
);
authRoutes.post(
  "/2fa/enable",
  requireAuth,
  twoFactorManagementLimiter,
  validate(twoFactorEnableSchema),
  enableTwoFactor
);
authRoutes.post(
  "/2fa/disable",
  requireAuth,
  twoFactorManagementLimiter,
  validate(twoFactorDisableSchema),
  disableTwoFactor
);
