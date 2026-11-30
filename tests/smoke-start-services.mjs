// Explicit local build smoke; synthetic credentials, no migrations or background jobs.
import { startServices } from "../scripts/start-services.mjs";
import { spawn } from "node:child_process";
let serverOutput = "";
const services = startServices({
  ...process.env, PORT: "4181", APP_JOBS_DISABLED: "true", NODE_ENV: "production",
  SHOPIFY_API_KEY: "fixture-key", SHOPIFY_API_SECRET: "fixture-secret-only",
  SHOPIFY_APP_URL: "https://example.test", DATABASE_URL: "postgresql://fixture:fixture@127.0.0.1:5432/fixture",
}, (command, args, options) => {
  const child = spawn(command, args, { ...options, stdio: ["ignore", "pipe", "pipe"] });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { serverOutput += chunk; process.stdout.write(chunk); });
  return child;
});
services.web.on("error", error => console.error("Web process could not start:", error.code));
services.web.on("exit", code => console.log("Web process exit:", code));
try {
  let ready = false;
  for (let i = 0; i < 120; i++) {
    try {
      const response = await fetch("http://127.0.0.1:4181/auth/login");
      if (response.ok) {
        console.log(`Production login smoke: HTTP ${response.status}`);
        const head = await fetch("http://127.0.0.1:4181/auth/login", { method: "HEAD" });
        if (!head.ok) throw new Error(`Login HEAD returned ${head.status}`);
        console.log(`Production login HEAD smoke: HTTP ${head.status}`);
        for (const provider of ["google", "pinterest", "meta", "tiktok"]) {
          const invalidCallback = await fetch(`http://127.0.0.1:4181/oauth/advertising/${provider}/callback?code=synthetic-log-redaction-check`);
          if (invalidCallback.status !== 400 || invalidCallback.headers.get("Referrer-Policy") !== "no-referrer") throw new Error("OAuth callback did not fail safely");
          console.log(`Production invalid ${provider} callback smoke: HTTP ${invalidCallback.status}`);
          await new Promise(resolve => setTimeout(resolve, 50));
          if (serverOutput.includes("synthetic-log-redaction-check") || !serverOutput.includes(`GET /oauth/advertising/${provider}/callback 400`)) throw new Error("Production request logs did not redact the OAuth query");
        }
        ready = true; break;
      }
    } catch { /* The spawned server may still be starting. */ }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!ready) { console.error("Production server did not become ready within 30 seconds."); process.exitCode = 1; }
} finally { services.stop(); }
