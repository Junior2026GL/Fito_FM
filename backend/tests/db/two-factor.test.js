import jwt from "jsonwebtoken";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildClient, KEYS, startTestApp } from "./helpers.js";

let ctx;
let api;

beforeAll(async () => {
  ctx = await startTestApp();
  api = buildClient(ctx);
});

afterAll(async () => {
  await ctx.pool.end();
});

describe("login sin 2FA", () => {
  it("entrega la sesión como antes", async () => {
    const user = await api.createUser();
    const response = await api.login(user);

    expect(response.status).toBe(200);
    expect(response.body.data.user.username).toBe(user.username);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(jwt.decode(response.body.data.token).typ).toBe("access");
    expect((await api.get("/auth/2fa", { token: response.body.data.token })).body.data).toEqual({
      available: true,
      enabled: false,
      enabledAt: null,
      backupCodesRemaining: 0
    });
  });
});

describe("activación", () => {
  it("pide la contraseña y responde 400 (no 401) si es incorrecta", async () => {
    const user = await api.createUser();
    const { token } = (await api.login(user)).body.data;

    const response = await api.post("/auth/2fa/setup", { password: "otra-clave-mala" }, { token });

    expect(response.status).toBe(400);
    expect((await api.get("/auth/2fa", { token })).status).toBe(200);
  });

  it("no activa nada hasta confirmar un código correcto", async () => {
    const user = await api.createUser();
    const { token } = (await api.login(user)).body.data;
    const setup = await api.startSetup(user, token);

    expect(setup.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(setup.otpauthUri).toContain(`otpauth://totp/FITO:${user.username}?secret=${setup.secret}`);

    const wrong = await api.post("/auth/2fa/enable", { code: await api.wrongCode(setup.secret) }, { token });
    expect(wrong.status).toBe(400);
    expect((await api.login(user)).body.data.token).toBeDefined();
    expect(await api.actions(user.id)).toContain("2fa_failed");
  });

  it("guarda el secreto cifrado y solo el HMAC de los códigos de respaldo", async () => {
    const user = await api.createUser();
    const { secret, backupCodes } = await api.enrol(user);

    const record = await api.row("SELECT * FROM user_two_factor WHERE user_id = ?", [user.id]);
    expect(record.is_enabled).toBe(1);
    expect(record.enabled_at).toBeTruthy();
    expect(record.secret_encrypted.startsWith("v1.")).toBe(true);
    expect(record.secret_encrypted).not.toContain(secret);

    const [rows] = await ctx.pool.execute(
      "SELECT code_hash FROM user_two_factor_backup_codes WHERE user_id = ?",
      [user.id]
    );
    expect(backupCodes).toHaveLength(8);
    expect(rows).toHaveLength(8);
    for (const { code_hash: hash } of rows) {
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
      expect(backupCodes).not.toContain(hash);
    }
  });

  it("cierra al instante las demás sesiones y entrega una nueva a la actual", async () => {
    const user = await api.createUser();
    const otherDevice = (await api.login(user)).body.data.token;
    const { token, oldToken } = await api.enrol(user);

    expect((await api.get("/auth/2fa", { token: otherDevice })).status).toBe(401);
    expect((await api.get("/auth/2fa", { token: oldToken })).status).toBe(401);
    const status = await api.get("/auth/2fa", { token });
    expect(status.status).toBe(200);
    expect(status.body.data).toMatchObject({ enabled: true, backupCodesRemaining: 8 });
    expect(await api.actions(user.id)).toContain("2fa_enable");
  });

  it("rechaza confirmar una activación vencida", async () => {
    const user = await api.createUser();
    const { token } = (await api.login(user)).body.data;
    const { secret } = await api.startSetup(user, token);
    await ctx.pool.execute(
      "UPDATE user_two_factor SET setup_expires_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 SECOND) WHERE user_id = ?",
      [user.id]
    );

    const response = await api.post("/auth/2fa/enable", { code: await api.codeFor(secret) }, { token });

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/venció/);
  });

  it("dos confirmaciones simultáneas activan una sola vez", async () => {
    const user = await api.createUser();
    const { token } = (await api.login(user)).body.data;
    const { secret } = await api.startSetup(user, token);
    const code = await api.codeFor(secret);

    const responses = await Promise.all(
      [1, 2].map(() => api.post("/auth/2fa/enable", { code }, { token }))
    );
    responses.forEach((r) => api.remember(r.body.data?.token, ...(r.body.data?.backupCodes ?? [])));

    expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
    const { total } = await api.row(
      "SELECT COUNT(*) AS total FROM user_two_factor_backup_codes WHERE user_id = ?",
      [user.id]
    );
    expect(total).toBe(8);
  });

  it("no permite repetir la activación cuando ya está activa", async () => {
    const user = await api.createUser();
    const { token } = await api.enrol(user);

    const response = await api.post("/auth/2fa/setup", { password: user.password }, { token });

    expect(response.status).toBe(409);
  });
});

describe("login en dos pasos", () => {
  it("el paso 1 entrega solo un reto, que se guarda como hash y no sirve para la API", async () => {
    const user = await api.createUser();
    await api.enrol(user);

    const response = await api.login(user);

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      twoFactorRequired: true,
      challenge: expect.any(String),
      expiresIn: 300
    });
    const { challenge } = response.body.data;
    expect(jwt.decode(challenge)).toBeNull();
    expect((await api.get("/auth/2fa", { token: challenge })).status).toBe(401);

    const record = await api.row(
      `SELECT challenge_hash, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), challenge_expires_at) AS ttl
       FROM user_two_factor WHERE user_id = ?`,
      [user.id]
    );
    expect(record.challenge_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(record.challenge_hash).not.toBe(challenge);
    expect(record.ttl).toBeGreaterThan(290);
    expect(record.ttl).toBeLessThanOrEqual(300);
  });

  it("con el código correcto crea la sesión; ni el reto ni el código se repiten", async () => {
    const user = await api.createUser();
    const { secret } = await api.enrol(user);
    const { challenge } = (await api.login(user)).body.data;
    const code = await api.codeFor(secret);

    const response = await api.secondStep(challenge, code);

    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect((await api.get("/auth/2fa", { token: response.body.data.token })).status).toBe(200);

    // Mismo reto
    expect((await api.secondStep(challenge, await api.codeFor(secret, 1))).status).toBe(401);
    // Mismo código con un reto nuevo
    const next = (await api.login(user)).body.data.challenge;
    expect((await api.secondStep(next, code)).status).toBe(400);
    // Un intervalo anterior al último usado tampoco
    expect((await api.secondStep(next, await api.codeFor(secret, -1))).status).toBe(400);
    expect(await api.actions(user.id)).toEqual(expect.arrayContaining(["login", "2fa_failed"]));
  });

  it("un código incorrecto no gasta el reto", async () => {
    const user = await api.createUser();
    const { secret } = await api.enrol(user);
    const { challenge } = (await api.login(user)).body.data;

    expect((await api.secondStep(challenge, await api.wrongCode(secret))).status).toBe(400);
    expect((await api.secondStep(challenge, await api.codeFor(secret))).status).toBe(200);
  });

  it.each([2, 8])("%i peticiones simultáneas con el mismo reto y código crean una sola sesión", async (count) => {
    const user = await api.createUser();
    const { secret } = await api.enrol(user);
    const { challenge } = (await api.login(user)).body.data;
    const code = await api.codeFor(secret);

    const responses = await Promise.all(
      Array.from({ length: count }, () => api.secondStep(challenge, code))
    );

    expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
    expect(responses.every((r) => [200, 401, 429].includes(r.status))).toBe(true);
    expect((await api.failures(user.id)).locked_until).toBeNull();
  });

  it("rechaza un reto vencido", async () => {
    const user = await api.createUser();
    const { secret } = await api.enrol(user);
    const { challenge } = (await api.login(user)).body.data;
    await ctx.pool.execute(
      "UPDATE user_two_factor SET challenge_expires_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 SECOND) WHERE user_id = ?",
      [user.id]
    );

    const response = await api.secondStep(challenge, await api.codeFor(secret));

    expect(response.status).toBe(401);
    expect(response.body.message).toMatch(/venció/);
  });

  it("un reto nuevo reemplaza al anterior", async () => {
    const user = await api.createUser();
    const { secret } = await api.enrol(user);
    const first = (await api.login(user)).body.data.challenge;
    const second = (await api.login(user)).body.data.challenge;

    expect((await api.secondStep(first, await api.codeFor(secret))).status).toBe(401);
    expect((await api.secondStep(second, await api.codeFor(secret))).status).toBe(200);
  });

  it("cada código de respaldo sirve una sola vez, también escrito en minúsculas y sin guion", async () => {
    const user = await api.createUser();
    const { backupCodes } = await api.enrol(user);
    const typed = backupCodes[0].toLowerCase().replace("-", "");

    const first = await api.secondStep((await api.login(user)).body.data.challenge, typed);
    expect(first.status).toBe(200);

    const again = await api.secondStep((await api.login(user)).body.data.challenge, backupCodes[0]);
    expect(again.status).toBe(400);

    const status = await api.get("/auth/2fa", { token: first.body.data.token });
    expect(status.body.data.backupCodesRemaining).toBe(7);
  });

  it("un código de respaldo usado a la vez en varias peticiones entra una sola vez", async () => {
    const user = await api.createUser();
    const { backupCodes } = await api.enrol(user);
    const { challenge } = (await api.login(user)).body.data;

    const responses = await Promise.all(
      [1, 2, 3].map(() => api.secondStep(challenge, backupCodes[1]))
    );

    expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
  });

  it("el código de respaldo de un usuario no sirve a otro", async () => {
    const owner = await api.createUser();
    const other = await api.createUser();
    const { backupCodes } = await api.enrol(owner);
    await api.enrol(other);

    const response = await api.secondStep((await api.login(other)).body.data.challenge, backupCodes[0]);

    expect(response.status).toBe(400);
  });

  it("desactivar la cuenta invalida el reto pendiente", async () => {
    const user = await api.createUser();
    const { secret } = await api.enrol(user);
    const { challenge } = (await api.login(user)).body.data;
    await ctx.pool.execute(
      "UPDATE users SET is_active = 0, token_version = token_version + 1 WHERE id = ?",
      [user.id]
    );

    expect((await api.secondStep(challenge, await api.codeFor(secret))).status).toBe(401);
  });
});

describe("desactivación", () => {
  it("exige la contraseña y un código, y responde 400 si fallan", async () => {
    const user = await api.createUser();
    const { token, secret } = await api.enrol(user);

    const noCode = await api.post("/auth/2fa/disable", { password: user.password }, { token });
    expect(noCode.status).toBe(400);

    const badPassword = await api.post(
      "/auth/2fa/disable",
      { password: "clave-equivocada", code: await api.codeFor(secret) },
      { token }
    );
    expect(badPassword.status).toBe(400);

    const badCode = await api.post(
      "/auth/2fa/disable",
      { password: user.password, code: await api.wrongCode(secret) },
      { token }
    );
    expect(badCode.status).toBe(400);
    expect(badCode.body.message).toBe(badPassword.body.message);
    expect((await api.get("/auth/2fa", { token })).body.data.enabled).toBe(true);
  });

  it("con ambos correctos lo quita, cierra las demás sesiones y vuelve a un solo paso", async () => {
    const user = await api.createUser();
    const { token, backupCodes } = await api.enrol(user);

    const response = await api.post(
      "/auth/2fa/disable",
      { password: user.password, code: backupCodes[0] },
      { token }
    );
    api.remember(response.body.data?.token);

    expect(response.status).toBe(200);
    expect((await api.get("/auth/2fa", { token })).status).toBe(401);
    expect((await api.get("/auth/2fa", { token: response.body.data.token })).body.data.enabled).toBe(false);
    expect(await api.row("SELECT 1 FROM user_two_factor_backup_codes WHERE user_id = ?", [user.id])).toBeUndefined();
    expect((await api.login(user)).body.data.token).toBeDefined();
    expect(await api.actions(user.id)).toContain("2fa_disable");
  });
});

describe("contraseñas", () => {
  it("cambiarla cierra las sesiones y el reto pendiente, pero conserva el 2FA", async () => {
    const user = await api.createUser();
    const { token, secret } = await api.enrol(user);
    const { challenge } = (await api.login(user)).body.data;
    const newPassword = "Otra-clave-nueva-123!";
    api.remember(newPassword);

    const response = await api.post(
      "/auth/change-password",
      { currentPassword: user.password, newPassword },
      { token }
    );
    api.remember(response.body.data?.token);

    expect(response.status).toBe(200);
    expect((await api.get("/auth/2fa", { token })).status).toBe(401);
    expect((await api.get("/auth/2fa", { token: response.body.data.token })).body.data.enabled).toBe(true);
    expect((await api.secondStep(challenge, await api.codeFor(secret))).status).toBe(401);
    expect((await api.login({ ...user, password: newPassword })).body.data.twoFactorRequired).toBe(true);
  });

  it("responde 400 a la contraseña actual incorrecta", async () => {
    const user = await api.createUser();
    const { token } = (await api.login(user)).body.data;

    const response = await api.post(
      "/auth/change-password",
      { currentPassword: "no-es-esta", newPassword: "Otra-clave-nueva-123!" },
      { token }
    );

    expect(response.status).toBe(400);
  });

  it("el restablecimiento por un administrador no quita ni salta el 2FA, y desbloquea", async () => {
    const admin = await api.createUser({ role: "admin" });
    const user = await api.createUser();
    const { token, secret } = await api.enrol(user);
    const adminToken = (await api.login(admin)).body.data.token;
    await ctx.pool.execute(
      `UPDATE users SET failed_login_attempts = 3,
         locked_until = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 10 MINUTE) WHERE id = ?`,
      [user.id]
    );
    const password = "Clave-restablecida-456!";
    api.remember(password);

    const reset = await api.send("patch", `/users/${user.id}/password`, { password }, adminToken);

    expect(reset.status).toBe(200);
    expect((await api.get("/auth/2fa", { token })).status).toBe(401);
    const login = await api.login({ ...user, password });
    expect(login.body.data.twoFactorRequired).toBe(true);
    expect(login.body.data.token).toBeUndefined();
    expect((await api.secondStep(login.body.data.challenge, await api.codeFor(secret))).status).toBe(200);
  });
});

describe("permisos", () => {
  it.each([
    ["get", "/auth/2fa"],
    ["post", "/auth/2fa/setup"],
    ["post", "/auth/2fa/enable"],
    ["post", "/auth/2fa/disable"]
  ])("%s %s exige sesión", async (method, url) => {
    const response = method === "get" ? await api.get(url) : await api.post(url, {});

    expect(response.status).toBe(401);
  });

  it("el rol se valida contra la base de datos", async () => {
    const admin = await api.createUser({ role: "admin" });
    const { token } = (await api.login(admin)).body.data;
    expect((await api.get("/users", { token })).status).toBe(200);

    // Cambio directo en la base, sin subir la versión de sesión
    await ctx.pool.execute("UPDATE users SET role = 'user' WHERE id = ?", [admin.id]);

    expect((await api.get("/users", { token })).status).toBe(403);
  });

  it.each([
    ["sin tipo", {}],
    ["de otro propósito", { typ: "password_reset" }]
  ])("un token %s no sirve para la API", async (_case, extra) => {
    const user = await api.createUser();
    const token = jwt.sign({ sub: user.id, ver: 0, role: "admin", ...extra }, KEYS.JWT_SECRET);

    expect((await api.get("/auth/2fa", { token })).status).toBe(401);
  });
});

describe("sin TOTP_ENC_KEY", () => {
  const withoutKey = async (run) => {
    const key = ctx.env.TOTP_ENC_KEY;
    ctx.env.TOTP_ENC_KEY = undefined;
    try {
      await run();
    } finally {
      ctx.env.TOTP_ENC_KEY = key;
    }
  };

  it("quien no tiene 2FA entra normal y no puede activarlo", async () => {
    const user = await api.createUser();

    await withoutKey(async () => {
      const login = await api.login(user);
      expect(login.status).toBe(200);
      const { token } = login.body.data;

      expect((await api.get("/auth/2fa", { token })).body.data.available).toBe(false);
      const setup = await api.post("/auth/2fa/setup", { password: user.password }, { token });
      expect(setup.status).toBe(503);
      expect(setup.body.message).toMatch(/TOTP_ENC_KEY/);
    });
  });

  it("quien lo tiene no entra, ni se salta el segundo paso", async () => {
    const user = await api.createUser();
    const { secret } = await api.enrol(user);
    const { challenge } = (await api.login(user)).body.data;

    await withoutKey(async () => {
      const login = await api.login(user);
      expect(login.status).toBe(503);
      expect(login.body.message).toMatch(/TOTP_ENC_KEY/);
      expect(login.body.data).toBeUndefined();

      expect((await api.secondStep(challenge, await api.codeFor(secret))).status).toBe(503);
    });
  });
});
