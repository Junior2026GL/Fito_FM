export const APP_NAME = "fito_fm";

// Nombre que muestran las apps de autenticación (Google, Microsoft, Authy)
export const TOTP_ISSUER = "FITO";

export const HTTP_STATUS = Object.freeze({
  OK: 200,
  CREATED: 201,
  NO_CONTENT: 204,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INTERNAL_SERVER_ERROR: 500
});
