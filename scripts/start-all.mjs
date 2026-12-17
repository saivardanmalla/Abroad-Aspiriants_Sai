#!/usr/bin/env node
/**
 * Unified workspace launcher for `npm start`.
 * Starts the consolidated Express 5 backend and the Vite + TanStack Start frontend,
 * forwarding shutdown signals cleanly to both child processes.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mergeAppEnv, readAppEnv } from "./with-app-env.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const baseEnv = mergeAppEnv(readAppEnv(root), process.env);
// Constrain worker thread pools on Windows so Rolldown/Vite dependency bundling
// does not exhaust file handles (os error 1450) or V8 semi-space commit memory.
const env = {
  RAYON_NUM_THREADS: "2",
  TOKIO_WORKER_THREADS: "2",
  UV_THREADPOOL_SIZE: "4",
  ...baseEnv,
};

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once("error", () => resolve(false))
      .once("listening", () => {
        tester.close(() => resolve(true));
      })
      .listen(port, "0.0.0.0");
  });
}

const backendPort = Number(env.PORT || 5000);
if (!(await isPortAvailable(backendPort))) {
  console.error(
    `[start-all] Port ${backendPort} is already in use. Stop the existing backend process first.`,
  );
  process.exit(1);
}
if (!(await isPortAvailable(8080))) {
  console.error(
    `[start-all] Port 8080 is already in use. Stop the existing Vite server (or open http://localhost:8080 if it is already running).`,
  );
  process.exit(1);
}

const distEntry = join(root, "backend", "dist", "server.js");
const tsxCli = join(root, "backend", "node_modules", "tsx", "dist", "cli.mjs");
const backendArgs = existsSync(distEntry)
  ? [distEntry]
  : [tsxCli, join(root, "backend", "src", "server.ts")];

const backend = spawn(process.execPath, backendArgs, {
  cwd: join(root, "backend"),
  stdio: "inherit",
  env,
});

const viteBin = join(root, "node_modules", "vite", "bin", "vite.js");
const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
const frontend = existsSync(viteBin)
  ? spawn(process.execPath, [viteBin, "dev", "--host", "0.0.0.0", "--port", "8080"], {
      cwd: root,
      stdio: "inherit",
      env,
    })
  : spawn(npmBin, ["run", "dev"], {
      cwd: root,
      stdio: "inherit",
      env,
      shell: process.platform === "win32",
    });

let shuttingDown = false;

function terminateChild(child) {
  if (!child || child.killed || child.exitCode !== null) return;
  try {
    child.kill("SIGTERM");
  } catch {
    // ignore already-exited processes
  }
}

function stopAll(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  terminateChild(backend);
  terminateChild(frontend);
  setTimeout(() => process.exit(exitCode), 300).unref();
}

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => stopAll(0));
}

backend.on("exit", (code) => {
  if (!shuttingDown) {
    console.error(`[start-all] Backend exited unexpectedly with code ${code ?? 1}`);
    stopAll(code ?? 1);
  }
});

frontend.on("exit", (code) => {
  if (!shuttingDown) {
    console.error(`[start-all] Frontend (Vite) exited unexpectedly with code ${code ?? 1}`);
    stopAll(code ?? 1);
  }
});
