// Explicit local build smoke; synthetic credentials, no migrations or background jobs.
import { startServices } from "../scripts/start-services.mjs";
const services = startServices({
  ...process.env, PORT: "4181", APP_JOBS_DISABLED: "true", NODE_ENV: "production",
  SHOPIFY_API_KEY: "fixture-key", SHOPIFY_API_SECRET: "fixture-secret-only",
  SHOPIFY_APP_URL: "https://example.test", DATABASE_URL: "postgresql://fixture:fixture@127.0.0.1:5432/fixture",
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
        ready = true; break;
      }
    } catch { /* The spawned server may still be starting. */ }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!ready) { console.error("Production server did not become ready within 30 seconds."); process.exitCode = 1; }
} finally { services.stop(); }
