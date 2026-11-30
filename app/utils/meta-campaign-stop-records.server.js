// Capture business-account stop credentials before shop erasure deletes drafts
// and sessions. Never retain customer identity or association in this queue.
export async function prepareMetaCampaignStops(tx, shop, now = new Date(), includePaused = true) {
  const connection = await tx.adConnection.findUnique({ where: { shop_provider: { shop, provider: "meta" } } });
  if (!connection?.tokenEncrypted) return;
  const drafts = await tx.adCampaignDraft.findMany({ where: { shop, provider: "meta", accountId: connection.accountId, ...(includePaused ? {} : { status: { in: ["active", "controlling", "control_uncertain"] } }) }, take: 100 });
  for (const row of drafts) {
    const campaignId = row.remote?.campaign;
    if (!/^[1-9]\d{0,31}$/.test(campaignId || "")) continue;
    await tx.metaCampaignStop.upsert({ where: { shop_campaignId: { shop, campaignId } }, create: { shop, campaignId, accountId: row.accountId, apiVersion: row.apiVersion, tokenEncrypted: connection.tokenEncrypted, requestedAt: now, nextAttemptAt: now }, update: { tokenEncrypted: connection.tokenEncrypted } });
  }
}
