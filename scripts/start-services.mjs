import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

export function serviceEnvironment(source = process.env) {
  if (source.RECOVERY_CRON_SECRET && source.RECOVERY_CRON_SECRET.length < 32) throw new Error("RECOVERY_CRON_SECRET must contain at least 32 characters.");
  const port = String(source.PORT || "3000");
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error("Invalid server port.");
  return { ...source, PORT: port, RECOVERY_CRON_SECRET: source.RECOVERY_CRON_SECRET || randomBytes(32).toString("hex"), INTERNAL_APP_URL: `http://127.0.0.1:${port}` };
}
export function startServices(source = process.env, spawnChild = spawn) {
  const environment = serviceEnvironment(source);
  const webPath = fileURLToPath(new URL("./bin.js", import.meta.resolve("@react-router/serve/package.json")));
  const web = spawnChild(process.execPath, ["--import", new URL("./private-request-logs.mjs", import.meta.url).href, webPath, "./build/server/index.js"], { env: environment, stdio: "inherit", windowsHide: true });
  // The worker always runs: marketing emails are part of the original app for every
  // store. Roadmap-only tasks inside it stay limited to APP_ROADMAP_SHOPS.
  const jobs = source.APP_JOBS_DISABLED === "true" ? null : spawnChild(process.execPath, [fileURLToPath(new URL("./scheduled-jobs.mjs", import.meta.url))], { env: environment, stdio: "inherit", windowsHide: true });
  let stopping = false;
  const stop = () => { if (stopping) return; stopping = true; for (const child of [web, jobs]) if (child && !child.killed) child.kill("SIGTERM"); };
  return { web, jobs, stop };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes("--migrate")) for (const command of [["generate"], ["migrate", "deploy"]]) {
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.resolve("node_modules/prisma/build/index.js"), ...command], { stdio: "inherit", windowsHide: true });
      child.on("error", reject); child.on("exit", code => code === 0 ? resolve() : reject(new Error("Database setup failed.")));
    });
  }
  const services = startServices();
  let shuttingDown = false;
  for (const child of [services.web, services.jobs].filter(Boolean)) {
    child.on("exit", code => { if (!shuttingDown) process.exitCode = code || 1; shuttingDown = true; services.stop(); });
    child.on("error", () => { console.error("Application service failed to start."); shuttingDown = true; services.stop(); process.exitCode = 1; });
  }
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { shuttingDown = true; services.stop(); });
}
