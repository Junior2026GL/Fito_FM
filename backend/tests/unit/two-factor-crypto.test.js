import { beforeEach, describe, expect, it, vi } from "vitest";

const env = {};
vi.mock("../../src/config/env.js", () => ({ env }));

const security = await import("../../src/shared/security/two-factor-crypto.js");

describe("criptografía del 2FA", () => {
  beforeEach(() => {
    env.JWT_SECRET = "clave-de-sesion-de-prueba-0123456789";
    env.TOTP_ENC_KEY = "clave-totp-de-prueba-abcdefghijklmnop";
  });

  it.each([
    ["falta", undefined],
    ["está vacía", ""],
    ["tiene 31 caracteres", "x".repeat(31)],
    ["es igual a JWT_SECRET", "clave-de-sesion-de-prueba-0123456789"]
  ])("se rechaza con un mensaje claro si la clave %s", (_case, key) => {
    env.TOTP_ENC_KEY = key;

    expect(security.isTwoFactorAvailable()).toBe(false);
    expect(() => security.encryptSecret(Buffer.alloc(20), 1)).toThrow(/TOTP_ENC_KEY/);
    expect(() => security.hashBackupCode("AAAAA-AAAAA", 1)).toThrow(/TOTP_ENC_KEY/);
  });

  it("cifra y descifra, con un resultado distinto cada vez", () => {
    const secret = Buffer.from("12345678901234567890");
    const first = security.encryptSecret(secret, 7);

    expect(security.decryptSecret(first, 7).equals(secret)).toBe(true);
    expect(security.encryptSecret(secret, 7)).not.toBe(first);
    expect(first).not.toContain(secret.toString("base64url"));
    expect(first.length).toBeLessThanOrEqual(255);
  });

  it("no descifra el secreto de otro usuario (AAD)", () => {
    const encrypted = security.encryptSecret(Buffer.alloc(20, 1), 7);

    expect(() => security.decryptSecret(encrypted, 8)).toThrow(/No se pudo leer/);
  });

  it("detecta un secreto alterado o una clave distinta", () => {
    const encrypted = security.encryptSecret(Buffer.alloc(20, 1), 7);
    const parts = encrypted.split(".");
    parts[3] = Buffer.alloc(20, 9).toString("base64url");

    expect(() => security.decryptSecret(parts.join("."), 7)).toThrow(/No se pudo leer/);

    env.TOTP_ENC_KEY = "otra-clave-totp-de-prueba-abcdefghijk";
    expect(() => security.decryptSecret(encrypted, 7)).toThrow(/No se pudo leer/);
  });

  it("genera 8 códigos distintos XXXXX-XXXXX sin 0, O, 1 ni I", () => {
    for (let round = 0; round < 50; round += 1) {
      const codes = security.generateBackupCodes();
      expect(new Set(codes).size).toBe(8);
      for (const code of codes) expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    }
  });

  it("normaliza lo que escribe el usuario", () => {
    expect(security.normalizeBackupCode("abcde fghjk")).toBe("ABCDE-FGHJK");
    expect(security.normalizeBackupCode("ABCDEFGHJK")).toBe("ABCDE-FGHJK");
    expect(security.normalizeBackupCode("ABCDE-FGHJ0")).toBeNull();
    expect(security.normalizeBackupCode("ABC")).toBeNull();
  });

  it("el HMAC depende del usuario y de la clave", () => {
    const hash = security.hashBackupCode("ABCDE-FGHJK", 1);

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(security.hashBackupCode("ABCDE-FGHJK", 2)).not.toBe(hash);
    env.TOTP_ENC_KEY = "otra-clave-totp-de-prueba-abcdefghijk";
    expect(security.hashBackupCode("ABCDE-FGHJK", 1)).not.toBe(hash);
  });
});
