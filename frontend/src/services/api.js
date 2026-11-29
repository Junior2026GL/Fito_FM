import axios from "axios";
import { env } from "../config/env.js";

export const api = axios.create({
  baseURL: env.API_URL,
  timeout: 15000
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("fito_fm_token");

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    // Si el token expiró o es inválido y NO es el endpoint de login,
    // limpiamos la sesión y redirigimos al login.
    const isLoginRequest = error.config?.url?.includes("/auth/login");

    // Si la petición salió con un token que ya se reemplazó (cambio de contraseña o de la
    // verificación en dos pasos), su rechazo no significa que la sesión actual terminó.
    const sentWith = error.config?.headers?.Authorization;
    const currentToken = localStorage.getItem("fito_fm_token");
    const isStaleRequest = Boolean(currentToken && sentWith && sentWith !== `Bearer ${currentToken}`);

    if (error.response?.status === 401 && !isLoginRequest && !isStaleRequest) {
      localStorage.removeItem("fito_fm_token");
      localStorage.removeItem("fito_fm_user");
      window.location.replace("/login?expired=1");
    }

    return Promise.reject(error);
  }
);
