import { describe, expect, it } from "vitest";

import {
  base32Encode,
  buildOtpauthUri,
  generateSecret,
  hotp,
  timeStep,
  verifyTotp
} from "../../src/shared/security/totp.js";

// Secreto de los apéndices de las RFC: los 20 bytes ASCII "12345678901234567890"
const RFC_SECRET = Buffer.from("12345678901234567890");

describe("vectores de prueba de la RFC 4226 (HOTP)", () => {
  const expected = [
    "755224", "287082", "359152", "969429", "338314",
    "254676", "287922", "162583", "399871", "520489"
  ];

  it.each(expected.map((code, counter) => [counter, code]))("contador %i → %s", (counter, code) => {
    expect(hotp(RFC_SECRET, counter)).toBe(code);
  });
});

describe("vectores de prueba de la RFC 6238 (TOTP, SHA-1)", () => {
  const vectors = [
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
    [20000000000, "65353130"]
  ];

  it.each(vectors)("segundo %i → %s", (seconds, code) => {
    expect(hotp(RFC_SECRET, timeStep(seconds * 1000), 8)).toBe(code);
  });

  it.each(vectors)("segundo %i: los 6 dígitos que usa la app se aceptan", (seconds, code) => {
    const now = seconds * 1000;
    expect(verifyTotp(RFC_SECRET, code.slice(-6), now)).toBe(timeStep(now));
  });
});

describe("verifyTotp", () => {
  const now = 1_700_000_010_000;
  const current = timeStep(now);

  it("acepta un intervalo antes y uno después, y devuelve cuál fue", () => {
    for (const offset of [-1, 0, 1]) {
      expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, current + offset), now)).toBe(current + offset);
    }
  });

  it("rechaza dos intervalos de diferencia", () => {
    expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, current - 2), now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, current + 2), now)).toBeNull();
  });

  it.each(["", "12345", "1234567", "12345a", " 123456"])("rechaza el formato %j", (code) => {
    expect(verifyTotp(RFC_SECRET, code, now)).toBeNull();
  });
});

describe("secreto y enlace otpauth", () => {
  it("genera 160 bits aleatorios", () => {
    const first = generateSecret();
    expect(first).toHaveLength(20);
    expect(base32Encode(first)).toMatch(/^[A-Z2-7]{32}$/);
    expect(first.equals(generateSecret())).toBe(false);
  });

  it("codifica en Base32 como la RFC 4648", () => {
    expect(base32Encode(Buffer.from("foobar"))).toBe("MZXW6YTBOI");
    expect(base32Encode(RFC_SECRET)).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  });

  it("arma el enlace con los parámetros que usan las apps", () => {
    expect(buildOtpauthUri({ secret: "ABC", account: "juan_perez", issuer: "FITO" })).toBe(
      "otpauth://totp/FITO:juan_perez?secret=ABC&issuer=FITO&algorithm=SHA1&digits=6&period=30"
    );
  });
});
