// Criptografía de la verificación en dos pasos: cifrado del secreto, códigos de respaldo y retos.
import crypto from "node:crypto";

import { env } from "../../config/env.js";
import { AppError } from "../errors/app-error.js";

const MIN_KEY_LENGTH = 32;
const BACKUP_CODE_COUNT = 8;
// Sin 0/O ni 1/I, que se confunden al copiarlos a mano
const BACKUP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const isTwoFactorAvailable = () => {
  const key = env.TOTP_ENC_KEY;
  return typeof key === "string" && key.length >= MIN_KEY_LENGTH && key !== env.JWT_SECRET;
};

export const requireTwoFactorAvailable = () => {
  if (!isTwoFactorAvailable()) {
    throw new AppError(
      "La verificación en dos pasos no está disponible porque el servidor no tiene configurada TOTP_ENC_KEY. Avisa al administrador.",
      503
    );
  }
};

// De la clave maestra salen claves distintas para cada uso
const deriveKey = (purpose) => {
  requireTwoFactorAvailable();
  return Buffer.from(crypto.hkdfSync("sha256", env.TOTP_ENC_KEY, "fito_fm:2fa", purpose, 32));
};

// El id del usuario va como dato autenticado: un secreto copiado a otro usuario no se descifra
const userAad = (userId) => Buffer.from(`user:${userId}`);

export const encryptSecret = (secret, userId) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey("secret"), iv);
  cipher.setAAD(userAad(userId));
  const encrypted = Buffer.concat([cipher.update(secret), cipher.final()]);

  return ["v1", iv, cipher.getAuthTag(), encrypted]
    .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
    .join(".");
};

export const decryptSecret = (payload, userId) => {
  const key = deriveKey("secret");

  try {
    const [version, ...parts] = payload.split(".");
    if (version !== "v1" || parts.length !== 3) throw new Error("formato");

    const [iv, tag, encrypted] = parts.map((part) => Buffer.from(part, "base64url"));
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
    decipher.setAAD(userAad(userId));
    decipher.setAuthTag(tag);

    return Buffer.concat([decipher.update(encrypted), decipher.final()]);
  } catch {
    // Normalmente significa que TOTP_ENC_KEY cambió desde que se activó
    throw new AppError(
      "No se pudo leer la configuración de la verificación en dos pasos. Avisa al administrador.",
      500
    );
  }
};

const randomBlock = () =>
  Array.from({ length: 5 }, () => BACKUP_ALPHABET[crypto.randomInt(BACKUP_ALPHABET.length)]).join("");

export const generateBackupCodes = () => {
  const codes = new Set();
  while (codes.size < BACKUP_CODE_COUNT) codes.add(`${randomBlock()}-${randomBlock()}`);
  return [...codes];
};

/** Acepta minúsculas, espacios y la falta del guion. Devuelve XXXXX-XXXXX o null. */
export const normalizeBackupCode = (input) => {
  const compact = String(input).toUpperCase().replace(/[\s-]/g, "");
  if (compact.length !== 10) return null;
  if ([...compact].some((char) => !BACKUP_ALPHABET.includes(char))) return null;

  return `${compact.slice(0, 5)}-${compact.slice(5)}`;
};

export const hashBackupCode = (code, userId) =>
  crypto.createHmac("sha256", deriveKey("backup-codes")).update(`${userId}:${code}`).digest("hex");

// El reto es un valor aleatorio sin significado: solo sirve para el segundo paso del login
export const generateChallenge = () => crypto.randomBytes(32).toString("base64url");

export const hashChallenge = (challenge) =>
  crypto.createHash("sha256").update(challenge).digest("hex");
