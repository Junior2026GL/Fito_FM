// TOTP (RFC 6238) con SHA-1, 6 dígitos y periodos de 30 segundos: los parámetros que
// aceptan Google Authenticator, Microsoft Authenticator y Authy.
import crypto from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const SECRET_BYTES = 20; // 160 bits
const WINDOW = 1; // intervalos de tolerancia antes y después

export const TOTP_PERIOD = 30;
export const TOTP_DIGITS = 6;

export const generateSecret = () => crypto.randomBytes(SECRET_BYTES);

export const base32Encode = (buffer) => {
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;

    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }

    value &= (1 << bits) - 1;
  }

  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];

  return output;
};

// HOTP (RFC 4226): la base sobre la que se construye TOTP
export const hotp = (secret, counter, digits = TOTP_DIGITS) => {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));

  const digest = crypto.createHmac("sha1", secret).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;

  return String(binary % 10 ** digits).padStart(digits, "0");
};

export const timeStep = (now = Date.now()) => Math.floor(now / 1000 / TOTP_PERIOD);

/**
 * Devuelve el intervalo al que corresponde el código, o null si no es válido.
 * Compara los tres intervalos siempre, en tiempo constante.
 */
export const verifyTotp = (secret, code, now = Date.now()) => {
  if (!/^\d{6}$/.test(code)) return null;

  const received = Buffer.from(code);
  const current = timeStep(now);
  let matched = null;

  for (let offset = -WINDOW; offset <= WINDOW; offset += 1) {
    const step = current + offset;
    if (crypto.timingSafeEqual(Buffer.from(hotp(secret, step)), received)) matched = step;
  }

  return matched;
};

export const buildOtpauthUri = ({ secret, account, issuer }) => {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const params = [
    `secret=${secret}`,
    `issuer=${encodeURIComponent(issuer)}`,
    "algorithm=SHA1",
    `digits=${TOTP_DIGITS}`,
    `period=${TOTP_PERIOD}`
  ].join("&");

  return `otpauth://totp/${label}?${params}`;
};
