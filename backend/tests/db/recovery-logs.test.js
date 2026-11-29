import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildClient, startTestApp } from "./helpers.js";

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

let ctx;
let api;

beforeAll(async () => {
  ctx = await startTestApp();
  api = buildClient(ctx);
});

afterAll(async () => {
  await ctx.pool.end();
});

// Ejecuta el script real, con las variables de la base temporal
const runScript = async (...args) => {
  try {
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      ["scripts/reset-2fa.js", ...args],
      { cwd: backendRoot, env: { ...process.env, ...ctx.variables } }
    );
    return { code: 0, output: stdout + stderr };
  } catch (error) {
    return { code: error.code, output: error.stdout + error.stderr };
  }
};

describe("script de recuperación", () => {
  it("sin --confirmar solo muestra la base y lo que haría", async () => {
    const user = await api.createUser();
    const { token } = await api.enrol(user);

    const { code, output } = await runScript(user.username);

    expect(code).toBe(0);
    expect(output).toContain(`Base de datos: ${ctx.env.DB_NAME} en ${ctx.env.DB_HOST}:${ctx.env.DB_PORT}`);
    expect(output).toContain("Verificación en dos pasos: activa");
    expect(output).toContain("No se cambió nada");
    expect((await api.get("/auth/2fa", { token })).body.data.enabled).toBe(true);
    expect(await api.actions(user.id)).not.toContain("2fa_reset");
  });

  it("con --confirmar quita el 2FA, cierra sesiones, desbloquea y audita", async () => {
    const user = await api.createUser();
    const { token } = await api.enrol(user);
    for (let i = 0; i < 3; i += 1) await api.login({ ...user, password: "incorrecta-123" });
    expect((await api.login(user)).status).toBe(429);

    const { code, output } = await runScript(user.username, "--confirmar");

    expect(code).toBe(0);
    expect(output).toContain("Hecho");
    expect((await api.get("/auth/2fa", { token })).status).toBe(401);
    expect(await api.row("SELECT 1 FROM user_two_factor WHERE user_id = ?", [user.id])).toBeUndefined();
    expect(await api.row("SELECT 1 FROM user_two_factor_backup_codes WHERE user_id = ?", [user.id])).toBeUndefined();
    expect(await api.failures(user.id)).toEqual({ attempts: 0, locked_until: null });
    expect(await api.actions(user.id)).toContain("2fa_reset");
    expect((await api.login(user)).body.data.token).toBeDefined();
  });

  it("avisa si el usuario no existe o faltan datos", async () => {
    expect((await runScript("no_existe", "--confirmar")).code).toBe(1);
    expect((await runScript()).output).toContain("Uso:");
    expect((await runScript("alguien", "--confirmr")).code).toBe(1);
  });

  it("no tiene ruta web", async () => {
    expect((await api.post("/auth/2fa/reset", {})).status).toBe(404);
  });
});

describe("registros", () => {
  it("ni la consola ni la auditoría contienen secretos, códigos, tokens, contraseñas ni SQL", async () => {
    const user = await api.createUser();
    const { token, secret, backupCodes } = await api.enrol(user);
    const first = (await api.login(user)).body.data.challenge;
    await api.secondStep(first, await api.wrongCode(secret));
    await api.secondStep(first, await api.codeFor(secret));
    await api.secondStep((await api.login(user)).body.data.challenge, backupCodes[0]);

    // JSON mal formado: el error original incluye el cuerpo enviado
    const password = "Clave-en-un-json-roto-789";
    api.remember(password);
    const broken = await api
      .post("/auth/login", {})
      .set("Content-Type", "application/json")
      .send(`{"password": ${password}`);
    expect(broken.status).toBe(400);
    expect(JSON.stringify(broken.body)).not.toContain(password.slice(0, 8));

    // Error de base de datos en mitad de una petición
    await ctx.pool.query("RENAME TABLE user_two_factor TO user_two_factor_oculta");
    try {
      const failed = await api.get("/auth/2fa", { token });
      expect(failed.status).toBe(500);
      expect(failed.body).toEqual({ success: false, message: "Error interno del servidor" });
    } finally {
      await ctx.pool.query("RENAME TABLE user_two_factor_oculta TO user_two_factor");
    }

    const console = ctx.logs.join("\n");
    const [audit] = await ctx.pool.query("SELECT user_name, action, entity_id, details FROM audit_logs");
    const auditText = JSON.stringify(audit);

    expect(console).toContain("ER_NO_SUCH_TABLE");
    for (const text of [console, auditText]) {
      expect(text).not.toMatch(/SELECT |INSERT INTO|UPDATE users/);
      for (const value of api.sensitive) {
        // Los códigos de 6 dígitos se buscan como número completo
        const found = /^\d{6}$/.test(value)
          ? new RegExp(`(?<![\\d.])${value}(?![\\d.])`).test(text)
          : text.includes(value);
        expect(found, "apareció un dato sensible en los registros").toBe(false);
      }
    }
  });
});
