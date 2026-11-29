import { api } from "../../../services/api.js";

// Devuelve { token, user }, o { twoFactorRequired, challenge } si falta el segundo paso
export const login = async (credentials) => {
  const response = await api.post("/auth/login", credentials);
  return response.data.data;
};

// Devuelve { token, user }
export const loginSecondStep = async ({ challenge, code }) => {
  const response = await api.post("/auth/login/2fa", { challenge, code });
  return response.data.data;
};

// Devuelve { token }: un token nuevo para esta sesión (las demás quedan cerradas)
export const changePassword = async ({ currentPassword, newPassword }) => {
  const response = await api.post("/auth/change-password", { currentPassword, newPassword });
  return response.data.data;
};

// Devuelve { available, enabled, enabledAt, backupCodesRemaining }
export const getTwoFactorStatus = async () => {
  const response = await api.get("/auth/2fa");
  return response.data.data;
};

// Devuelve { secret, otpauthUri }
export const setupTwoFactor = async ({ password }) => {
  const response = await api.post("/auth/2fa/setup", { password });
  return response.data.data;
};

// Devuelve { token, backupCodes }
export const enableTwoFactor = async ({ code }) => {
  const response = await api.post("/auth/2fa/enable", { code });
  return response.data.data;
};

// Devuelve { token }
export const disableTwoFactor = async ({ password, code }) => {
  const response = await api.post("/auth/2fa/disable", { password, code });
  return response.data.data;
};
