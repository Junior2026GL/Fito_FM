// Levanta un MySQL propio en una carpeta temporal y en otro puerto, le aplica las migraciones
// del repositorio y lo borra al terminar. Nunca usa el servidor ni la base configurados en .env.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import mysql from "mysql2/promise";

const DB_NAME = "fito_fm_test";
const migrationsDirectory = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../src/infrastructure/database/migrations"
);

const findMysqld = () => {
  const found = [
    process.env.MYSQLD_PATH,
    "C:/Program Files/MySQL/MySQL Server 8.4/bin/mysqld.exe",
    "C:/Program Files/MySQL/MySQL Server 8.0/bin/mysqld.exe",
    "/usr/sbin/mysqld",
    "/usr/local/mysql/bin/mysqld",
    "/opt/homebrew/bin/mysqld"
  ].find((candidate) => candidate && fs.existsSync(candidate));

  if (!found) {
    throw new Error("No se encontró mysqld. Indica su ruta en la variable MYSQLD_PATH.");
  }

  return found;
};

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const connect = async (options, child) => {
  const deadline = Date.now() + 60_000;

  for (;;) {
    try {
      return await mysql.createConnection(options);
    } catch (error) {
      if (child.exitCode !== null || Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
};

export default async function setup({ provide }) {
  const mysqld = findMysqld();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fito-test-db-"));
  const datadir = path.join(root, "data");

  execFileSync(mysqld, ["--no-defaults", "--initialize-insecure", `--datadir=${datadir}`], {
    stdio: "pipe"
  });

  const port = await freePort();
  const child = spawn(
    mysqld,
    [
      "--no-defaults",
      `--datadir=${datadir}`,
      `--port=${port}`,
      "--bind-address=127.0.0.1",
      "--mysqlx=OFF",
      "--skip-log-bin",
      `--log-error=${path.join(root, "mysqld.log")}`,
      ...(process.platform === "win32" ? ["--no-monitor"] : [`--socket=${path.join(root, "mysql.sock")}`])
    ],
    { stdio: "ignore" }
  );
  const exited = new Promise((resolve) => child.once("exit", resolve));

  const server = { host: "127.0.0.1", port, user: "root" };
  const connection = await connect({ ...server, multipleStatements: true }, child);

  await connection.query(`CREATE DATABASE ${DB_NAME}; USE ${DB_NAME};`);

  for (const file of fs.readdirSync(migrationsDirectory).filter((name) => name.endsWith(".sql")).sort()) {
    const sql = fs.readFileSync(path.join(migrationsDirectory, file), "utf8");
    await connection.query(sql.replace(/^USE\s+\w+;\s*$/gim, ""));
  }

  await connection.end();
  provide("testDb", { ...server, database: DB_NAME, root });

  return async () => {
    try {
      const admin = await mysql.createConnection(server);
      await admin.query("SHUTDOWN");
      await admin.end().catch(() => {});
      // unref: si MySQL cierra antes, el temporizador no retiene el proceso de pruebas
      await Promise.race([
        exited,
        new Promise((resolve) => setTimeout(resolve, 20_000).unref())
      ]);
    } finally {
      if (child.exitCode === null) child.kill("SIGKILL");
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
    }
  };
}
