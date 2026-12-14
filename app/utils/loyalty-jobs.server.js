import db from "../db.server";
import { expireInactiveMembers, loyaltyProgram } from "./loyalty.server";

const BATCH = 200;

// Daily loyalty upkeep for one store, run by the scheduled worker through /internal/jobs.
// Expires points of members inactive for longer than the store's expiry window. A full
// batch leaves the run time unchanged, so the worker returns on its next 30-second cycle.
export async function runLoyaltyExpiry(shop, now = new Date()) {
  const program = loyaltyProgram(await db.loyaltyProgram.findUnique({ where: { shop } }));
  if (!program.enabled || !program.pointsExpiryMonths) return { expired: 0 };
  const expired = await expireInactiveMembers(db, shop, program, now, BATCH);
  if (expired < BATCH) await db.loyaltyProgram.update({ where: { shop }, data: { lastExpiryRunAt: now } });
  return { expired };
}
