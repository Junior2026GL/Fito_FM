import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildClient, randomIp, startTestApp } from "./helpers.js";

let ctx;
let api;

beforeAll(async () => {
  ctx = await startTestApp();
  api = buildClient(ctx);
});

afterAll(async () => {
  await ctx.pool.end();
});

const bad = (user) => ({ ...user, password: "clave-incorrecta" });

describe("bloqueo por intentos", () => {
  it("al tercer fallo bloquea 15 minutos, incluso con la contraseña correcta", async () => {
    const user = await api.createUser();

    expect((await api.login(bad(user))).status).toBe(401);
    expect((await api.login(bad(user))).status).toBe(401);
    const third = await api.login(bad(user));
    expect(third.status).toBe(429);
    expect(third.body.message).toMatch(/bloqueada.*15 minutos/);

    expect((await api.login(user)).status).toBe(429);
    expect(await api.actions(user.id)).toEqual([
      "login_failed",
      "login_failed",
      "login_failed",
      "account_locked",
      "login_blocked"
    ]);

    await api.expireLock(user.id);
    expect((await api.login(user)).status).toBe(200);
    expect(await api.failures(user.id)).toEqual({ attempts: 0, locked_until: null });
  });

  it("al vencer el bloqueo el contador empieza de nuevo", async () => {
    const user = await api.createUser();
    for (let i = 0; i < 3; i += 1) await api.login(bad(user));
    await api.expireLock(user.id);

    expect((await api.login(bad(user))).status).toBe(401);
    expect((await api.failures(user.id)).attempts).toBe(1);
  });

  it("sin 2FA, la contraseña correcta reinicia el contador", async () => {
    const user = await api.createUser();
    await api.login(bad(user));
    await api.login(bad(user));

    expect((await api.login(user)).status).toBe(200);
    expect((await api.failures(user.id)).attempts).toBe(0);
  });

  it("con peticiones simultáneas solo se comprueban 3 contraseñas", async () => {
    const user = await api.createUser();

    const responses = await Promise.all(Array.from({ length: 10 }, () => api.login(bad(user))));

    const checked = (await api.actions(user.id)).filter((action) => action === "login_failed");
    expect(checked).toHaveLength(3);
    expect(responses.filter((r) => r.status === 401)).toHaveLength(2);
    expect(responses.filter((r) => r.status === 429)).toHaveLength(8);
  });

  it("con 2FA, la contraseña correcta no reinicia el contador", async () => {
    const user = await api.createUser();
    const { secret } = await api.enrol(user);
    const { challenge } = (await api.login(user)).body.data;
    const code = await api.wrongCode(secret);

    expect((await api.secondStep(challenge, code)).status).toBe(400);
    expect((await api.secondStep(challenge, code)).status).toBe(400);

    const again = await api.login(user);
    expect(again.status).toBe(200);
    expect(await api.failures(user.id)).toEqual({ attempts: 2, locked_until: null });

    const third = await api.secondStep(again.body.data.challenge, code);
    expect(third.status).toBe(429);

    // Bloqueada: ni el código correcto ni un reto nuevo
    expect((await api.secondStep(again.body.data.challenge, await api.codeFor(secret))).status).toBe(401);
    expect((await api.login(user)).status).toBe(429);
    expect(await api.actions(user.id)).toContain("account_locked");
  });

  it("entrar con 2FA muchas veces seguidas no bloquea la cuenta", async () => {
    const user = await api.createUser();
    await api.enrol(user);

    for (let i = 0; i < 5; i += 1) expect((await api.login(user)).status).toBe(200);
    expect((await api.failures(user.id)).attempts).toBe(0);
  });

  it("con códigos incorrectos simultáneos solo se comprueban 3", async () => {
    const user = await api.createUser();
    const { secret } = await api.enrol(user);
    const { challenge } = (await api.login(user)).body.data;
    const code = await api.wrongCode(secret);

    await Promise.all(Array.from({ length: 10 }, () => api.secondStep(challenge, code)));

    const checked = (await api.actions(user.id)).filter((action) => action === "2fa_failed");
    expect(checked).toHaveLength(3);
    expect((await api.failures(user.id)).locked_until).not.toBeNull();
  });

  it("también cuenta en la gestión del 2FA y no cierra la sesión abierta", async () => {
    const user = await api.createUser();
    const { token } = (await api.login(user)).body.data;
    const attempt = () => api.post("/auth/2fa/setup", { password: "mala" }, { token });

    expect((await attempt()).status).toBe(400);
    expect((await attempt()).status).toBe(400);
    expect((await attempt()).status).toBe(429);
    expect((await api.get("/auth/2fa", { token })).status).toBe(200);
  });

  it("un usuario inexistente no deja en la auditoría lo que se escribió", async () => {
    const typed = "MiClaveEnElCampoEquivocado";

    const response = await api.post("/auth/login", { username: typed, password: "loquesea123" });

    expect(response.status).toBe(401);
    expect(await api.row("SELECT 1 FROM audit_logs WHERE user_name = ?", [typed])).toBeUndefined();
  });
});

describe("límites de solicitudes", () => {
  it("login: 50 por IP cada 15 minutos", async () => {
    const ip = randomIp();
    const body = { username: "nadie_en_particular", password: "clave-cualquiera" };
    const statuses = [];

    for (let i = 0; i < 51; i += 1) statuses.push((await api.post("/auth/login", body, { ip })).status);

    expect(statuses.slice(0, 50).every((status) => status === 401)).toBe(true);
    expect(statuses[50]).toBe(429);
    // Otra IP no se ve afectada: el proxy está bien configurado
    expect((await api.post("/auth/login", body)).status).toBe(401);
  });

  it("segundo paso: 30 por IP cada 15 minutos", async () => {
    const ip = randomIp();
    const statuses = [];

    for (let i = 0; i < 31; i += 1) {
      statuses.push((await api.secondStep("x".repeat(43), "123456", { ip })).status);
    }

    expect(statuses.slice(0, 30).every((status) => status === 401)).toBe(true);
    expect(statuses[30]).toBe(429);
  });

  afterAll(() => {
    // express-rate-limit avisa en consola cuando detecta una mala configuración
    expect(ctx.logs.join("")).not.toContain("ERR_ERL");
  });

  it("gestión: 20 por usuario cada 15 minutos, aunque cambie de IP", async () => {
    const user = await api.createUser();
    const other = await api.createUser();
    const { token } = (await api.login(user)).body.data;
    const otherToken = (await api.login(other)).body.data.token;
    const statuses = [];

    for (let i = 0; i < 21; i += 1) {
      statuses.push((await api.post("/auth/2fa/enable", { code: "123456" }, { token })).status);
    }

    expect(statuses.slice(0, 20).every((status) => status === 400)).toBe(true);
    expect(statuses[20]).toBe(429);
    expect((await api.post("/auth/2fa/enable", { code: "123456" }, { token: otherToken })).status).toBe(400);
  });
});
