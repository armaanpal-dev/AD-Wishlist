// Retain only encrypted provider removal identifiers, without customer association,
// for at most 48 hours. The worker removes them earlier when the provider accepts.
export async function prepareAdErasure(tx, shop, customerIds = null, now = new Date()) {
  const scope = { connection: { shop }, ...(customerIds ? { consent: { shop, customerId: { in: customerIds } } } : {}) };
  await tx.adMembership.updateMany({ where: scope, data: { desired: false, status: "pending_remove", consentId: null, nextAttemptAt: now, eraseAfter: new Date(now.getTime() + 48 * 3600000) } });
  await tx.adConsent.deleteMany({ where: { shop, ...(customerIds ? { customerId: { in: customerIds } } : {}) } });
  if (!customerIds) await tx.adConnection.updateMany({ where: { shop }, data: { enabled: false, eraseRequestedAt: now } });
}
