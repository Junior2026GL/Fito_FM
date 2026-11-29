import path from "node:path";

import bcrypt from "bcryptjs";
import request from "supertest";
import { expect, inject, vi } from "vitest";

export const KEYS = {
  JWT_SECRET: "clave-de-sesion-solo-para-pruebas-1234567890",
  TOTP_ENC_KEY: "clave-totp-solo-para-pruebas-abcdefghijklmnop"
};

/** Prepara el entorno contra la base temporal y devuelve la aplicación. */
export const startTestApp = async () => {
  const db = inject("testDb");

  // dotenv no reemplaza variables ya definidas: el .env local no interviene
  const variables = {
    NODE_ENV: "development", // para que los errores se registren y se puedan revisar
    DB_HOST: db.host,
    DB_PORT: String(db.port),
    DB_NAME: db.database,
    DB_USER: db.user,
    DB_PASSWORD: "",
    JWT_SECRET: KEYS.JWT_SECRET,
    JWT_EXPIRES_IN: "1h",
    TOTP_ENC_KEY: KEYS.TOTP_ENC_KEY,
    FRONTEND_URL: "http://localhost:5173",
    API_RATE_LIMIT_MAX: "100000",
    TRUST_PROXY: "1"
  };
  Object.assign(process.env, variables);

  // Todo lo que la aplicación escriba en consola queda guardado para revisarlo
  const logs = [];
  const capture = (...args) => {
    logs.push(args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg))).join(" "));
  };
  for (const method of ["log", "info", "warn", "error", "debug"]) {
    vi.spyOn(console, method).mockImplementation(capture);
  }
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, "write").mockImplementation((chunk) => {
      logs.push(String(chunk));
      return true;
    });
  }

  const { createApp } = await import("../../src/app.js");
  const { pool } = await import("../../src/infrastructure/database/connection.js");
  const { env } = await import("../../src/config/env.js");
  const totp = await import("../../src/shared/security/totp.js");

  // Seguro: si algo apuntara a otra base, las pruebas se detienen antes de escribir
  const [[server]] = await pool.query("SELECT @@port AS port, @@datadir AS datadir, DATABASE() AS db");
  if (
    Number(server.port) !== db.port ||
    server.db !== db.database ||
    !path.resolve(server.datadir).includes("fito-test-db-")
  ) {
    throw new Error("Las pruebas no están conectadas a la base temporal");
  }

  return { app: createApp(), pool, env, totp, logs, variables };
};

let sequence = 0;

/** Una IP distinta por llamada, para que los límites por IP no mezclen las pruebas. */
export const randomIp = () => {
  sequence += 1;
  return `10.${process.pid % 250}.${Math.floor(sequence / 250) % 250}.${(sequence % 250) + 1}`;
};

export const buildClient = ({ app, pool, totp }) => {
  const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const decodeBase32 = (text) => {
    const bits = [...text].map((char) => BASE32.indexOf(char).toString(2).padStart(5, "0")).join("");
    return Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)));
  };

  // Todo lo sensible que aparece durante las pruebas, para buscarlo luego en los registros
  const sensitive = new Set(Object.values(KEYS));
  const remember = (...values) => values.filter(Boolean).forEach((value) => sensitive.add(value));

  const post = (url, body, { token, ip = randomIp() } = {}) => {
    const call = request(app).post(`/api${url}`).set("X-Forwarded-For", ip);
    if (token) call.set("Authorization", `Bearer ${token}`);
    return call.send(body);
  };
  const get = (url, { token, ip = randomIp() } = {}) => {
    const call = request(app).get(`/api${url}`).set("X-Forwarded-For", ip);
    if (token) call.set("Authorization", `Bearer ${token}`);
    return call;
  };
  const send = (method, url, body, token) =>
    request(app)[method](`/api${url}`)
      .set("X-Forwarded-For", randomIp())
      .set("Authorization", `Bearer ${token}`)
      .send(body);

  const createUser = async ({ role = "user" } = {}) => {
    sequence += 1;
    const username = `usuario_${process.pid}_${Date.now().toString(36)}_${sequence}`;
    const password = `Clave-secreta-${sequence}!`;
    const [result] = await pool.execute(
      "INSERT INTO users (name, username, email, password_hash, role) VALUES (?, ?, ?, ?, ?)",
      [`Prueba ${sequence}`, username, `${username}@prueba.test`, await bcrypt.hash(password, 4), role]
    );
    remember(password);
    return { id: result.insertId, username, password, name: `Prueba ${sequence}` };
  };

  const row = async (sql, params) => (await pool.execute(sql, params))[0][0];

  /** Código de la app para el intervalo actual + offset, lejos del cambio de intervalo. */
  const codeFor = async (secret, offset = 0) => {
    const remaining = 30_000 - (Date.now() % 30_000);
    if (remaining < 4000) await new Promise((resolve) => setTimeout(resolve, remaining + 200));
    const code = totp.hotp(decodeBase32(secret), totp.timeStep() + offset);
    remember(code);
    return code;
  };

  // Un código que no coincide con ningún intervalo aceptado
  const wrongCode = async (secret) => {
    const valid = await Promise.all([-1, 0, 1].map((offset) => codeFor(secret, offset)));
    return ["000000", "111111", "222222", "333333"].find((code) => !valid.includes(code));
  };

  const login = async (user, options) => {
    const response = await post("/auth/login", { username: user.username, password: user.password }, options);
    remember(response.body.data?.token, response.body.data?.challenge);
    return response;
  };

  const secondStep = async (challenge, code, options) => {
    remember(challenge);
    const response = await post("/auth/login/2fa", { challenge, code }, options);
    remember(response.body.data?.token);
    return response;
  };

  const startSetup = async (user, token) => {
    const response = await post("/auth/2fa/setup", { password: user.password }, { token });
    expect(response.status).toBe(200);
    remember(response.body.data.secret, response.body.data.otpauthUri);
    return response.body.data;
  };

  /** Activa el 2FA. Deja sin usar los códigos de los intervalos actual (0) y siguiente (+1). */
  const enrol = async (user) => {
    const oldToken = (await login(user)).body.data.token;
    const { secret } = await startSetup(user, oldToken);
    const response = await post(
      "/auth/2fa/enable",
      { code: await codeFor(secret, -1) },
      { token: oldToken }
    );
    expect(response.status).toBe(200);
    const { token, backupCodes } = response.body.data;
    remember(token, ...backupCodes, ...backupCodes.map((code) => code.replace("-", "")));
    return { secret, token, oldToken, backupCodes };
  };

  const failures = (userId) =>
    row("SELECT failed_login_attempts AS attempts, locked_until FROM users WHERE id = ?", [userId]);

  const actions = async (userId) => {
    const [rows] = await pool.execute(
      "SELECT action FROM audit_logs WHERE entity_id = ? OR user_id = ? ORDER BY id",
      [String(userId), userId]
    );
    return rows.map((r) => r.action);
  };

  const expireLock = (userId) =>
    pool.execute(
      "UPDATE users SET locked_until = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 SECOND) WHERE id = ?",
      [userId]
    );

  return {
    post,
    get,
    send,
    createUser,
    row,
    codeFor,
    wrongCode,
    login,
    secondStep,
    startSetup,
    enrol,
    failures,
    actions,
    expireLock,
    sensitive,
    remember
  };
};
