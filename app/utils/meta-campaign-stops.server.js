import db from "../db.server";
import { openCredential } from "./credential-vault.server";
import { adOAuthConfig } from "./ad-oauth.server";
import { metaCampaignApi } from "./meta-campaign-api.server.js";
import { prepareMetaCampaignStops } from "./meta-campaign-stop-records.server.js";
import { withWishlistLock } from "./wishlist-store.server";

// Stop-only task: survives uninstall/rollout rollback; never sends ACTIVE.
export async function runMetaCampaignStops(shop, now = new Date(), transport) {
  await withWishlistLock(shop, tx => prepareMetaCampaignStops(tx, shop, now, false));
  const jobs = await db.metaCampaignStop.findMany({ where: { shop, nextAttemptAt: { lte: now } }, orderBy: { requestedAt: "asc" }, take: 3 });
  const result = { paused: 0, failed: 0, expired: 0 };
  for (const job of jobs) {
    if (new Date(job.requestedAt).getTime() + 48 * 3600000 <= now.getTime()) {
      await db.metaCampaignStop.deleteMany({ where: { id: job.id, shop } });
      await db.adCampaignDraft.updateMany({ where: { shop, accountId: job.accountId, remote: { path: ["campaign"], equals: job.campaignId } }, data: { status: "stop_unverified", message: "Automatic stop could not be verified before cleanup credentials expired. Check Meta directly." } });
      console.warn("Meta campaign stop deadline reached; provider-side delivery requires operator review."); result.expired++; continue;
    }
    const lease = new Date(now.getTime() + 60000);
    if (!(await db.metaCampaignStop.updateMany({ where: { id: job.id, shop, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] }, data: { lockedUntil: lease } })).count) continue;
    try {
      const config = adOAuthConfig("meta"); if (!config) throw new Error();
      const api = metaCampaignApi({ ...config, apiVersion: job.apiVersion }, openCredential(job.tokenEncrypted, shop, "ad_token"), transport);
      const current = await api(job.campaignId, { fields: "id,account_id,status" });
      if (String(current.id) !== job.campaignId || String(current.account_id) !== job.accountId) throw new Error();
      const stopped = await api(job.campaignId, { status: "PAUSED" }, true);
      const verified = await api(job.campaignId, { fields: "id,account_id,status" });
      if (stopped.success !== true || String(verified.id) !== job.campaignId || String(verified.account_id) !== job.accountId || verified.status !== "PAUSED") throw new Error();
      await db.adCampaignDraft.updateMany({ where: { shop, accountId: job.accountId, remote: { path: ["campaign"], equals: job.campaignId } }, data: { status: "paused", control: {}, lockToken: null, lockedUntil: null, controlRevision: { increment: 1 }, message: "Stop-only cleanup verified the Meta parent campaign paused." } });
      if (job.confirmations >= 2) await db.metaCampaignStop.deleteMany({ where: { id: job.id, shop, lockedUntil: lease } });
      else await db.metaCampaignStop.updateMany({ where: { id: job.id, shop, lockedUntil: lease }, data: { confirmations: { increment: 1 }, nextAttemptAt: new Date(now.getTime() + 60000), lockedUntil: null } });
      result.paused++;
    } catch {
      result.failed++;
      await db.metaCampaignStop.updateMany({ where: { id: job.id, shop, lockedUntil: lease }, data: { nextAttemptAt: new Date(now.getTime() + 60000), lockedUntil: null } });
    }
  }
  return result;
}
