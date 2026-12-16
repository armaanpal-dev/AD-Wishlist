import db from "../db.server";
import { unauthenticated } from "../shopify.server";
import { expireInactiveMembers, loyaltyProgram, recoverPendingRewards } from "./loyalty.server";
import { hasIntegrationAccess } from "./planLimit.server";
import { withWishlistLock } from "./wishlist-store.server";

const BATCH = 200;

// Loyalty upkeep for one store, run by the scheduled worker through /internal/jobs. Finishes
// rewards left half-made by a restart, then, once a day, expires points of members inactive
// for longer than the store's expiry window. A full batch leaves the run time unchanged, so
// the worker returns on its next 30-second cycle.
export async function runLoyaltyExpiry(shop, now = new Date()) {
  const row = await db.loyaltyProgram.findUnique({ where: { shop } });
  const program = loyaltyProgram(row);
  let recovered = 0;
  if (await db.loyaltyReward.findFirst({ where: { shop, status: "pending", createdAt: { lte: new Date(now.getTime() - 600000) } }, select: { id: true } })) {
    const { admin } = await unauthenticated.admin(shop);
    recovered = await recoverPendingRewards({ client: db, lock: withWishlistLock, admin, shop, now });
  }
  const ranToday = row?.lastExpiryRunAt && new Date(row.lastExpiryRunAt) > new Date(now.getTime() - 86400000);
  if (!program.enabled || !program.pointsExpiryMonths || ranToday) return { expired: 0, recovered };
  // Shoppers cannot use points while the store's plan has lapsed, so nothing expires then.
  const open = await hasIntegrationAccess(shop);
  const expired = open ? await expireInactiveMembers(db, shop, program, now, BATCH) : 0;
  if (expired < BATCH) await db.loyaltyProgram.update({ where: { shop }, data: { lastExpiryRunAt: now } });
  return { expired, recovered };
}
