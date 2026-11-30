export async function requireNoLiveMetaCampaigns(client, shop) {
  const live = await client.adCampaignDraft.findFirst({ where: { shop, provider: "meta", status: { in: ["active", "controlling", "control_uncertain", "publishing", "uncertain"] } }, select: { id: true } });
  if (live) throw new Response("Pause and verify Meta campaigns, and resolve pending operations, before removing or replacing this connection.", { status: 409 });
}
