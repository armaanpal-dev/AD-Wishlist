import db from "../db.server";

// Returns the store's saved plan row, creating a Free one on its first visit.
// The app layout loader (app.jsx) and the page loader (for example app._index.jsx) run at
// the same time, so both can find no row and try to create one. `createMany` with
// `skipDuplicates` becomes `INSERT ... ON CONFLICT DO NOTHING` in Postgres, so the slower
// caller skips the insert instead of failing on the unique `shop` column (Prisma P2002,
// which crashed the first admin load on 2026-12-10).
export async function ensurePlanRecord(shop) {
  const existing = await db.plan.findUnique({ where: { shop } });
  if (existing) return existing;
  await db.plan.createMany({ data: [{ shop, planName: "Free", status: "ACTIVE" }], skipDuplicates: true });
  return db.plan.findUnique({ where: { shop } });
}
