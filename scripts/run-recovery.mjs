const { WISHLIST_APP_URL, RECOVERY_SHOP, RECOVERY_CRON_SECRET } = process.env;
if (!WISHLIST_APP_URL || !RECOVERY_SHOP || !RECOVERY_CRON_SECRET) throw new Error("Set WISHLIST_APP_URL, RECOVERY_SHOP, and RECOVERY_CRON_SECRET in the worker environment.");
const endpoint = new URL("/internal/recovery", WISHLIST_APP_URL);
if (endpoint.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(endpoint.hostname)) throw new Error("Recovery endpoint must use HTTPS.");
const response = await fetch(endpoint, { method: "POST", headers: { Authorization: `Bearer ${RECOVERY_CRON_SECRET}`, "Content-Type": "application/json" }, body: JSON.stringify({ shop: RECOVERY_SHOP }), signal: AbortSignal.timeout(120000), redirect: "error" });
if (!response.ok) throw new Error(`Recovery worker returned HTTP ${response.status}`);
const result = await response.json();
console.log(JSON.stringify({ sent: result.sent, skipped: result.skipped, failed: result.failed, disabled: result.disabled || false }));
if (result.failed) process.exitCode = 1;
