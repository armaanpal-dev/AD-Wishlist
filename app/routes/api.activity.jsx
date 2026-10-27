import { data } from "react-router";
import db from "../db.server";
import { authenticateStorefront, privateHeaders } from "../utils/storefront.server";
import { normalizeId } from "../utils/wishlist-rules";

export async function action({ request }) {
  const { shop, admin } = await authenticateStorefront(request);
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) return new Response("JSON required", { status: 415 });
  let productId, variantId;
  try { const body = await request.json(); productId = normalizeId(body.productId); variantId = normalizeId(body.variantId); } catch { return data({ error: "Invalid product or variant" }, { status: 400, headers: privateHeaders }); }
  const response = await admin.graphql(`query ViewVariant($id: ID!) { productVariant(id: $id) { product { id } } }`, { variables: { id: `gid://shopify/ProductVariant/${variantId}` } });
  const json = await response.json();
  if (json.errors || json.data?.productVariant?.product?.id !== `gid://shopify/Product/${productId}`) return data({ error: "Product not found" }, { status: 404, headers: privateHeaders });
  await db.analytics.create({ data: { shop, eventType: "VIEW", productId, variantId } });
  return data({ success: true }, { headers: privateHeaders });
}
