import assert from "node:assert/strict";
import test from "node:test";
import { segmentWishlists } from "../app/utils/segments.js";
test("audience membership distinguishes paid observations, unknown outcomes and UTC activity days", () => {
  const now = new Date("2026-10-27T12:00:00Z");
  const owners = ["a", "b"].map(id => ({ id, customerId: id === "a" ? "123" : null, _count: { items: id === "a" ? 3 : 1 } }));
  const events = [
    ...["01", "02", "03"].map(day => ({ wishlistId: "a", eventType: "PURCHASE", netRevenue: "10", createdAt: `2026-10-${day}T12:00:00Z` })),
    { wishlistId: "b", eventType: "ADD_TO_CART", createdAt: now },
    { wishlistId: "b", eventType: "PURCHASE", netRevenue: null, createdAt: now },
    { wishlistId: "b", eventType: "PURCHASE", netRevenue: "0", createdAt: now },
    { wishlistId: "b", eventType: "VIEW", createdAt: "2027-01-01T00:00:00Z" },
  ];
  const [a, b] = segmentWishlists(owners, events, now);
  assert.ok(a.segments.includes("vip")); assert.ok(a.segments.includes("multiple")); assert.ok(a.segments.includes("repeat")); assert.ok(!a.segments.includes("without-purchase"));
  assert.ok(b.segments.includes("high-intent")); assert.ok(b.segments.includes("without-purchase")); assert.ok(b.segments.includes("recent")); assert.equal(b.activeDays, 1); assert.equal(b.customerId, "");
});
