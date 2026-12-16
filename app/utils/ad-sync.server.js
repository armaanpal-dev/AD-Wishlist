import { createHash } from "node:crypto";
import db from "../db.server";
import * as shopify from "../shopify.server";
import { withWishlistLock } from "./wishlist-store.server";
import { hasIntegrationAccess } from "./planLimit.server";
import { segmentWishlists } from "./segments";
import { audienceHash, sendAudienceBatch } from "./ad-providers.server";
import { openCredential, sealCredential } from "./credential-vault.server";
import { adAccessToken } from "./ad-oauth.server";

export async function prepareAudiencePage(connection, admin, now = new Date()) {
  const page = await db.adConsent.findMany({ where: { shop: connection.shop, ...(connection.cursor ? { id: { gt: connection.cursor } } : {}) }, orderBy: { id: "asc" }, take: 50 });
  if (!page.length) { await db.adConnection.updateMany({ where: { id: connection.id, shop: connection.shop }, data: { cursor: "" } }); return; }
  const eligible = page.filter(row => row.granted && new Date(row.expiresAt) > now && Array.isArray(row.providers) && row.providers.includes(connection.provider));
  const owners = eligible.length ? await db.wishlist.findMany({ where: { shop: connection.shop, customerId: { in: eligible.map(row => row.customerId) } }, select: { id: true, customerId: true, _count: { select: { items: true } } } }) : [];
  const events = owners.length ? await db.analytics.findMany({ where: { shop: connection.shop, wishlistId: { in: owners.map(row => row.id) }, createdAt: { gte: new Date(now.getTime() - 90 * 86400000), lte: now } }, take: 20001, orderBy: { createdAt: "desc" }, select: { wishlistId: true, eventType: true, createdAt: true, netRevenue: true } }) : [];
  if (events.length > 20000) throw new Error("Audience source page exceeds activity limit");
  const matching = new Set(segmentWishlists(owners, events, now).filter(row => row.segments.includes(connection.segment)).map(row => row.customerId));
  const desired = eligible.filter(row => matching.has(row.customerId));
  let nodes = [];
  if (desired.length) {
    const response = await admin.graphql(`query AudienceIdentities($ids: [ID!]!) { nodes(ids: $ids) { ... on Customer { id email verifiedEmail } } }`, { variables: { ids: desired.map(row => `gid://shopify/Customer/${row.customerId}`) } });
    const json = await response.json(); if (json.errors || !Array.isArray(json.data?.nodes) || json.data.nodes.length !== desired.length || json.data.nodes.some((node, i) => node && node.id !== `gid://shopify/Customer/${desired[i].customerId}`)) throw new Error("Audience identity lookup unavailable");
    nodes = json.data.nodes;
  }
  await withWishlistLock(connection.shop, async tx => {
    const current = await tx.adConnection.findFirst({ where: { id: connection.id, shop: connection.shop, enabled: true, accountId: connection.accountId, audienceId: connection.audienceId, segment: connection.segment } });
    if (!current) return;
    const previouslyAccepted = new Set((await tx.adMembership.findMany({ where: { connectionId: connection.id, consentId: { in: page.map(row => row.id) }, desired: true, status: "accepted" }, select: { fingerprint: true }, take: 1000 })).map(row => row.fingerprint));
    await tx.adMembership.updateMany({ where: { connectionId: connection.id, consentId: { in: page.map(row => row.id) } }, data: { desired: false, status: "pending_remove" } });
    for (let i = 0; i < desired.length; i++) {
      const consent = desired[i], node = nodes[i];
      const fresh = await tx.adConsent.findFirst({ where: { id: consent.id, shop: connection.shop, granted: true, expiresAt: { gt: now }, updatedAt: consent.updatedAt } });
      const hash = node?.verifiedEmail === true ? audienceHash(node.email, connection.provider) : null;
      if (!fresh || !hash) continue;
      const fingerprint = createHash("sha256").update(hash).digest("hex");
      const where = { connectionId_fingerprint: { connectionId: connection.id, fingerprint } };
      await tx.adMembership.upsert({ where, create: { connectionId: connection.id, consentId: consent.id, fingerprint, encryptedHash: sealCredential(hash, connection.shop, "ad_member"), desired: true }, update: { consentId: consent.id, desired: true, status: previouslyAccepted.has(fingerprint) ? "accepted" : "pending_add", nextAttemptAt: now } });
    }
    await tx.adConnection.update({ where: { id: connection.id }, data: { cursor: page.length === 50 ? page.at(-1).id : "" } });
  });
}

export async function runAudienceSync(shop, now = new Date(), { cleanupOnly = false } = {}) {
  const connections = await db.adConnection.findMany({ where: { shop, ...(cleanupOnly ? { enabled: false, eraseRequestedAt: { not: null } } : {}) }, take: 4, orderBy: { provider: "asc" } }), result = { accepted: 0, failed: 0, skipped: 0 };
  const access = await hasIntegrationAccess(shop), deadline = Date.now() + 60000;
  for (const connection of connections) {
    const failedBefore = result.failed;
    if (Date.now() >= deadline) break;
    const lease = await db.adConnection.updateMany({ where: { id: connection.id, shop, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] }, data: { lockedUntil: new Date(now.getTime() + 300000) } });
    if (!lease.count) { result.skipped++; continue; }
    try {
      const expired = await db.adMembership.deleteMany({ where: { connectionId: connection.id, eraseAfter: { lte: now } } });
      if (expired.count) console.warn("Advertising erasure deadline reached; provider-side removal needs operator review.");
      // Withdrawals/removals continue when a paid plan expires or syncing is paused.
      await db.adMembership.updateMany({ where: { connectionId: connection.id, OR: [{ desired: false }, { consentId: null }, { consent: { granted: false } }, { consent: { expiresAt: { lte: now } } }] }, data: { desired: false, status: "pending_remove" } });
      const token = await adAccessToken(connection, now);
      for (const operation of ["remove", ...(!cleanupOnly && connection.enabled && access ? ["add"] : [])]) {
        if (Date.now() >= deadline) break;
        if (operation === "add") { const { admin } = await shopify.unauthenticated.admin(shop); await prepareAudiencePage(connection, admin, now); }
        const members = await db.adMembership.findMany({ where: { connectionId: connection.id, desired: operation === "add", status: operation === "add" ? "pending_add" : "pending_remove", nextAttemptAt: { lte: now } }, orderBy: { id: "asc" }, take: 100, include: { consent: true } });
        const valid = members.filter(row => operation === "remove" || row.consent?.granted && new Date(row.consent.expiresAt) > now && Array.isArray(row.consent.providers) && row.consent.providers.includes(connection.provider));
        if (!valid.length) continue;
        const hashes = valid.map(row => openCredential(row.encryptedHash, shop, "ad_member"));
        const response = await sendAudienceBatch(connection, token, operation, hashes);
        await withWishlistLock(shop, async tx => {
          for (const member of valid) {
            const row = await tx.adMembership.findFirst({ where: { id: member.id, connection: { shop, id: connection.id } } });
            if (!row) continue;
            if (response.accepted) {
              if (operation === "remove" && !row.desired) await tx.adMembership.delete({ where: { id: row.id } });
              else await tx.adMembership.update({ where: { id: row.id }, data: { status: operation === "add" && row.desired ? "accepted" : row.desired ? "pending_add" : "pending_remove", attempts: 0, nextAttemptAt: new Date(now.getTime() + 3600000) } });
            } else await tx.adMembership.update({ where: { id: row.id }, data: { attempts: { increment: 1 }, nextAttemptAt: new Date(now.getTime() + 3600000) } });
          }
        });
        result[response.accepted ? "accepted" : "failed"] += valid.length;
        if (!response.accepted) break;
      }
      await db.adConnection.updateMany({ where: { id: connection.id, shop }, data: { lastStatus: result.failed > failedBefore ? "provider_request_failed" : "requests_processed_not_delivery_confirmed", lastRunAt: now } });
    } catch {
      result.failed++;
      await db.adConnection.updateMany({ where: { id: connection.id, shop }, data: { lastStatus: "source_or_credentials_unavailable", lastRunAt: now } });
      // Due members are what selects this store, so leave them an hour instead of retrying every cycle.
      await db.adMembership.updateMany({ where: { connectionId: connection.id, nextAttemptAt: { lte: now } }, data: { nextAttemptAt: new Date(now.getTime() + 3600000) } });
    }
    finally {
      if (connection.eraseRequestedAt && (new Date(connection.eraseRequestedAt).getTime() + 48 * 3600000 <= now.getTime() || !await db.adMembership.count({ where: { connectionId: connection.id } }))) await db.adConnection.deleteMany({ where: { id: connection.id, shop } });
      else await db.adConnection.updateMany({ where: { id: connection.id, shop }, data: { lockedUntil: null } });
    }
  }
  return result;
}
