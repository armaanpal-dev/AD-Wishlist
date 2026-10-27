import assert from "node:assert/strict";
import test from "node:test";
import { rankRecommendations } from "../app/utils/recommendations.js";
const item = (productId, tags = []) => ({ productId, variantId: `${productId}1`, variantItem: { product_handle: `product-${productId}`, product_title: `Product ${productId}`, tags, available: true } });
test("saved-together signals deduplicate variants, exclude owned products, and hide small cohorts", () => {
  const own = [item("1", ["dress"])];
  const peers = Array.from({ length: 3 }, () => ({ items: [item("1"), item("2", ["dress"]), item("2"), item("3")] }));
  peers.push({ items: [item("9")] });
  const rows = rankRecommendations(own, peers);
  assert.equal(rows[0].productId, "2"); assert.equal(rows[0].reason, "Frequently saved together");
  assert.ok(!rows.some(row => ["1", "9"].includes(row.productId))); assert.equal(rows[0].count, undefined); assert.equal(rows[0].wishlistId, undefined);
});
test("out-of-stock suggestions are excluded and cold starts remain safe", () => {
  assert.deepEqual(rankRecommendations([], []), []);
  const peers = Array.from({ length: 3 }, () => ({ items: [{ ...item("2"), variantItem: { ...item("2").variantItem, available: false } }] }));
  assert.deepEqual(rankRecommendations([], peers), []);
});
