import { asyncHandler } from "../../shared/utils/async-handler.js";
import { successResponse } from "../../shared/responses/api-response.js";
import * as authService from "./auth.service.js";
import * as twoFactorService from "./two-factor.service.js";

export const login = asyncHandler(async (req, res) => {
  const result = await authService.login(req.validated.body, { ip: req.ip });

  return successResponse(res, {
    message: result.twoFactorRequired
      ? "Falta el código de verificación"
      : "Inicio de sesión correcto",
    data: result
  });
});

export const loginSecondStep = asyncHandler(async (req, res) => {
  const result = await authService.loginSecondStep(req.validated.body, { ip: req.ip });

  return successResponse(res, {
    message: "Inicio de sesión correcto",
    data: result
  });
});

export const changePassword = asyncHandler(async (req, res) => {
  const result = await authService.changePassword(req.user.sub, req.user.ver, req.validated.body, {
    ip: req.ip
  });

  return successResponse(res, {
    message: "Contraseña actualizada correctamente",
    data: result
  });
});

export const getTwoFactorStatus = asyncHandler(async (req, res) => {
  const result = await twoFactorService.getStatus(req.user.sub);

  return successResponse(res, { data: result });
});

export const setupTwoFactor = asyncHandler(async (req, res) => {
  const result = await twoFactorService.setup(req.user.sub, req.user.ver, req.validated.body, {
    ip: req.ip
  });

  return successResponse(res, {
    message: "Escanea el código y confirma para activar",
    data: result
  });
});

export const enableTwoFactor = asyncHandler(async (req, res) => {
  const result = await twoFactorService.enable(req.user.sub, req.user.ver, req.validated.body, {
    ip: req.ip
  });

  return successResponse(res, {
    message: "Verificación en dos pasos activada",
    data: result
  });
});

export const disableTwoFactor = asyncHandler(async (req, res) => {
  const result = await twoFactorService.disable(req.user.sub, req.user.ver, req.validated.body, {
    ip: req.ip
  });

  return successResponse(res, {
    message: "Verificación en dos pasos desactivada",
    data: result
  });
});
